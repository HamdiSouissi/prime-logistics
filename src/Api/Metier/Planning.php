<?php
declare(strict_types=1);

use PrimeLogistics\Services\Livraison\ConfigurationLivraison;
use PrimeLogistics\Config;
use PrimeLogistics\Services\Forfaits\ForfaitService;
use PrimeLogistics\Services\Forfaits\Limites;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Support\Logger;
use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\EvenementsRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\NotificationsRepository;
use PrimeLogistics\Repositories\PausesRepository;
use PrimeLogistics\Repositories\PlanningExclusionsRepository;
use PrimeLogistics\Repositories\PreparationsRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\ConflitHoraireService;
use PrimeLogistics\Services\DureesApprises;
use PrimeLogistics\Services\NotificationService;
use PrimeLogistics\Services\RepartitionService;
use PrimeLogistics\Services\StatutTourneeService;
use PrimeLogistics\Services\SyncService;
use PrimeLogistics\Services\TourTypeStatsService;
use PrimeLogistics\Services\TspSolver;

/**
 * API métier — planning de la semaine et affectations.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// ---------------------------------------------------------------- planning ---

/** Lundi de la semaine contenant la date passée (ou d'aujourd'hui). */
// Audit QUA-02 : calculs en jours calendaires (DateTimeImmutable), jamais
// « ± N × 86 400 s » qui dérive d'une heure au changement d'heure (Europe/Paris).
$lundiDe = static function (string $date): string {
    try {
        $jour = new DateTimeImmutable($date);
    } catch (Exception) {
        $jour = new DateTimeImmutable('today');
    }

    return $jour->modify('monday this week')->format('Y-m-d');
};
$plusJours = static fn (string $date, int $jours): string => (new DateTimeImmutable($date))
    ->modify(($jours >= 0 ? '+' : '') . $jours . ' days')->format('Y-m-d');
$ecartJours = static fn (string $de, string $a): int => (int) (new DateTimeImmutable(substr($de, 0, 10)))
    ->diff(new DateTimeImmutable(substr($a, 0, 10)))->format('%r%a');

/** Passe à « non_faite » toute affectation passée jamais démarrée (M3), au plus 1 fois/jour/entreprise. */
// Audit SEC-09 : jamais d'écriture en mode « Voir en tant que » (lecture seule).
// La même mise à jour tourne aussi chaque nuit via scripts/purge.php.
$marquerNonFaites = static function (array $session) use ($pdoDeSession): void {
    if (!empty($session['apercu'])) {
        return;
    }
    $entrepriseId = (string) $session['entreprise_id'];
    $aujourdHui = date('Y-m-d');
    $cacheDir = dirname(__DIR__, 3) . '/storage/cache';
    $dbCle = (string) Config::get('db.host', '') . '|' . (string) Config::get('db.name', '');
    $markerFile = $cacheDir . '/non-faites-' . hash('sha256', $dbCle . '|' . $entrepriseId) . '.txt';
    if (is_file($markerFile) && trim((string) @file_get_contents($markerFile)) === $aujourdHui) {
        return;
    }
    $affectations = new AffectationsRepository($pdoDeSession($session), $entrepriseId);
    $affectations->marquerNonFaites($aujourdHui);
    if (is_dir($cacheDir) || (@mkdir($cacheDir, 0775, true) || is_dir($cacheDir))) {
        @file_put_contents($markerFile, $aujourdHui, LOCK_EX);
    }
};

$router->register('planning.week', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lundiDe, $marquerNonFaites, $plusJours, $ecartJours): void {
    $session = $sessionOuRefusee();
    $marquerNonFaites($session);
    // Filet de sécurité (V1.3.x) : clôture les tournées des jours précédents restées
    // ouvertes (pas de cron ; hébergement mutualisé). Idempotent.
    (new StatutTourneeService($pdoDeSession($session), (string) $session['entreprise_id']))
        ->cloturerPassees(StatutTourneeService::aujourdhuiParis());
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) && trim((string) $payload['date']) !== '' ? (string) $payload['date'] : date('Y-m-d');
    $lundi = $lundiDe($date);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $rows = $affectations->semaine($lundi);
    $statsService = new TourTypeStatsService($pdo);
    $dureesAff = $statsService->dureesEstimeesAffectations($entrepriseId, $rows);

    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    $activiteActive = !empty($entreprise['activite'])
        && !empty(ConfigurationLivraison::definitionPour($pdo, $entrepriseId, (string) $entreprise['activite'])['modules']['preparation']);
    // V1.6 : points réels par affectation (déplacements du jour compris).
    $lieuxParTourneePrep = $rows !== []
        ? (new \PrimeLogistics\Repositories\PointsAffectationRepository($pdo, $entrepriseId))->lieuxEffectifs($rows)
        : [];
    $prepsSemaine = [];
    if ($activiteActive && $rows !== []) {
        $prepsSemaine = (new PreparationsRepository($pdo, $entrepriseId))->parAffectations(
            array_map(static fn (array $r): string => (string) $r['id'], $rows)
        );
    }
    $jours = [];
    for ($i = 0; $i < 7; $i++) {
        $jourDate = $plusJours($lundi, $i);
        $jours[] = [
            'date' => $jourDate,
            'label' => ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'][$i],
            'affectations' => [],
            'exclues' => [],
        ];
    }
    $affecteesParJour = [];
    foreach ($rows as $row) {
        $index = $ecartJours($lundi, (string) $row['date']);
        if ($index < 0 || $index > 6) {
            continue;
        }
        $ttId = (string) $row['tournee_type_id'];
        $affecteesParJour[$index][$ttId] = true;
        $departStr = $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null;
        $dureeS = $dureesAff[(string) $row['id']] ?? 0;
        $finEstimee = null;
        if ($departStr !== null && $dureeS > 0) {
            $finMin = ConflitHoraireService::heureEnMinutes($departStr) + (int) round($dureeS / 60);
            $finEstimee = '~' . ConflitHoraireService::minutesEnHeure($finMin);
        }
        $prepInfo = null;
        if ($activiteActive) {
            $lieuxAff = $lieuxParTourneePrep[(string) $row['id']] ?? [];
            $prepares = 0;
            foreach ($lieuxAff as $lieu) {
                if (isset($prepsSemaine[(string) $row['id'] . '|' . (string) $lieu['id']])) {
                    $prepares++;
                }
            }
            $prepInfo = ['prepares' => $prepares, 'total' => count($lieuxAff)];
        }
        $jours[$index]['affectations'][] = [
            'id' => (string) $row['id'],
            'tourtype_id' => $ttId,
            'tourtype_nom' => (string) $row['tournee_type_nom'],
            'tourtype_couleur' => isset($row['tournee_type_couleur']) && is_string($row['tournee_type_couleur']) && $row['tournee_type_couleur'] !== '' ? (string) $row['tournee_type_couleur'] : null,
            'ponctuelle' => !empty($row['tournee_type_ponctuelle']),
            'chauffeur_id' => (string) $row['chauffeur_id'],
            'chauffeur_nom' => (string) $row['chauffeur_nom'],
            'depart_prevu' => $departStr,
            'duree_estimee_s' => $dureeS,
            'fin_estimee' => $finEstimee,
            'statut' => (string) $row['statut'],
            'ordre_modifie_par_chauffeur' => !empty($row['ordre_modifie_par_chauffeur']),
            'preparation' => $prepInfo,
            'points' => array_map(static fn (array $l): array => [
                'id' => (string) $l['id'],
                'nom' => (string) $l['nom'],
                'adresse' => (string) ($l['adresse'] ?? ''),
                'numero' => $l['numero'] ?? null,
                'type' => (string) ($l['type'] ?? 'magasin'),
            ], $lieuxParTourneePrep[(string) $row['id']] ?? []),
        ];
    }
    $exclusionsRepo = new PlanningExclusionsRepository($pdoDeSession($session), $entrepriseId);
    $exclusions = $exclusionsRepo->pourSemaine($lundi);
    for ($i = 0; $i < 7; $i++) {
        $jourDate = $jours[$i]['date'];
        $jourIso = $i + 1;
        $parType = [];
        foreach ($exclusions as $ex) {
            $ttId = (string) $ex['tournee_type_id'];
            if (!empty($affecteesParJour[$i][$ttId])) {
                continue; // L'affectation gagne : la tournée reste affichée normalement.
            }
            if ($ex['date'] !== null && (string) $ex['date'] === $jourDate) {
                if (!isset($parType[$ttId])) {
                    $parType[$ttId] = 'jour';
                }
            } elseif ($ex['jour_semaine'] !== null && (int) $ex['jour_semaine'] === $jourIso) {
                $parType[$ttId] = 'hebdo';
            }
        }
        foreach ($parType as $ttId => $repetition) {
            $jours[$i]['exclues'][] = [
                'tourtype_id' => $ttId,
                'repetition' => $repetition,
            ];
        }
    }
    Response::success(['lundi' => $lundi, 'days' => $jours]);
});

$router->register('planning.assign', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) ? (string) $payload['date'] : '';
    $tourTypeId = is_string($payload['tourtype_id'] ?? null) ? (string) $payload['tourtype_id'] : '';
    $chauffeurId = is_string($payload['chauffeur_id'] ?? null) ? (string) $payload['chauffeur_id'] : '';
    $depart = is_string($payload['depart_prevu'] ?? null) ? (string) $payload['depart_prevu'] : null;
    if ($date === '' || $tourTypeId === '' || $chauffeurId === '') {
        Response::error('INVALID_ASSIGN', 'Renseignez la date, la tournée type et le chauffeur.', 400);
    }
    // M4c : le passé est en lecture seule (Terminée / Non faite, jamais modifié).
    if ($date < date('Y-m-d')) {
        Response::error('PAST_DATE', 'Impossible de modifier une journée passée.', 400);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $utilisateurs = new UtilisateursRepository($pdo, $entrepriseId);
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $notifService = new NotificationService(new NotificationsRepository($pdo, $entrepriseId));
    $ttRow = $tourtypes->find($tourTypeId);
    if ($ttRow === null) {
        Response::error('TOURTYPE_NOT_FOUND', 'Tournée type inconnue.', 404);
    }
    $chauffeur = $utilisateurs->find($chauffeurId);
    if ($chauffeur === null || (int) $chauffeur['actif'] !== 1) {
        Response::error('CHAUFFEUR_NOT_FOUND', 'Compte inconnu ou désactivé.', 404);
    }

    // Cas modification d'une affectation existante avec éventuel changement de chauffeur.
    $affectationIdParam = is_string($payload['affectation_id'] ?? null) ? trim((string) $payload['affectation_id']) : '';
    $ancienne = $affectationIdParam !== '' ? $affectations->find($affectationIdParam) : null;
    $memeTypeExistant = $affectations->findByJourChauffeurEtType($date, $chauffeurId, $tourTypeId);
    $exclureId = $ancienne !== null
        ? (string) $ancienne['id']
        : ($memeTypeExistant !== null ? (string) $memeTypeExistant['id'] : null);

    // Une tournée terminée est en lecture seule : on ne la réaffecte pas (contrôle serveur).
    if (($ancienne !== null && (string) $ancienne['statut'] === 'terminee')
        || ($memeTypeExistant !== null && (string) $memeTypeExistant['statut'] === 'terminee')) {
        Response::error('TOUR_TERMINEE', 'Cette tournée est terminée.', 409);
    }

    $confirmerConflit = !empty($payload['confirmer_conflit']);
    $verif = (new ConflitHoraireService($pdo))->verifier(
        $entrepriseId,
        $date,
        $chauffeurId,
        $depart !== null && $depart !== '' ? $depart : '05:00',
        $tourTypeId,
        null,
        $exclureId
    );
    if (!$confirmerConflit && $verif['niveau'] === 'chevauchement') {
        Response::error('CONFLIT_HORAIRE', 'Conflit d’horaires détecté pour ce chauffeur.', 409, $verif);
    }

    $deplacement = $ancienne !== null && (string) $ancienne['chauffeur_id'] !== $chauffeurId
        && (string) $ancienne['statut'] === 'prevue';
    $conflit = null;
    $existant = $affectations->findByJourChauffeur($date, $chauffeurId);
    if ($existant !== null && (string) $existant['tournee_type_id'] !== $tourTypeId) {
        $typePrecedent = $tourtypes->find((string) $existant['tournee_type_id']);
        $nom = $typePrecedent !== null ? (string) $typePrecedent['nom'] : 'une autre tournée';
        $conflit = ['message' => $chauffeur['nom'] . ' a déjà ' . $nom . ' ce jour-là.'];
    }

    // V1.7 : limites du forfait vérifiées dans la même transaction que l'écriture.
    $id = Limites::sousVerrou($pdo, $entrepriseId, static function (array $ligne) use (
        $pdo, $entrepriseId, $affectations, $ancienne, $memeTypeExistant, $deplacement, $date, $tourTypeId, $chauffeurId, $depart
    ): string {
        Limites::verifierArrets($ligne, Limites::arretsTourneeType($pdo, $tourTypeId));
        if ($memeTypeExistant === null && !$deplacement) {
            Limites::consommerTournees($pdo, $entrepriseId, $ligne, 1);
        }
        if ($deplacement) {
            $affectations->unassign((string) $ancienne['id']);
        }

        return $memeTypeExistant !== null
            ? $affectations->upsert($date, $tourTypeId, $chauffeurId, $depart)
            : $affectations->creer($date, $tourTypeId, $chauffeurId, $depart);
    });

    if ($deplacement) {
        try {
            $affectations->reinitialiserConflitsIgnores((string) $ancienne['date'], (string) $ancienne['chauffeur_id']);
        } catch (\Throwable $e) {
            (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'planning.assign : échec réinitialisation conflits ignorés', [
                'type' => get_class($e),
                'message' => $e->getMessage(),
            ]);
        }
        try {
            $notifService->notifier(
                (string) $ancienne['chauffeur_id'],
                'supprimee',
                null,
                (string) $ancienne['date'],
                (string) ($ancienne['tournee_type_nom'] ?? $ttRow['nom'])
            );
        } catch (\Throwable $e) {
            (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'planning.assign : échec notification suppression', [
                'type' => get_class($e),
                'message' => $e->getMessage(),
            ]);
        }
    }

    try {
        $affectations->reinitialiserConflitsIgnores($date, $chauffeurId);
    } catch (\Throwable $e) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'planning.assign : échec réinitialisation conflits ignorés', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    try {
        if ($existant === null) {
            $notifService->notifier($chauffeurId, 'planifiee', $id, $date, (string) $ttRow['nom']);
        } else {
            $departAncien = $existant['depart_prevu'] !== null ? substr((string) $existant['depart_prevu'], 0, 5) : null;
            $departNouveau = $depart !== null ? substr($depart, 0, 5) : null;
            if ((string) $existant['tournee_type_id'] !== $tourTypeId || $departAncien !== $departNouveau) {
                $notifService->notifier($chauffeurId, 'modifiee', $id, $date, (string) $ttRow['nom']);
            }
        }
    } catch (\Throwable $e) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'planning.assign : échec notification post-commit', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    Response::success(['id' => $id, 'conflit' => $conflit]);
});

$router->register('planning.modifier', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $affectationId = is_string($payload['affectation_id'] ?? null) ? trim((string) $payload['affectation_id']) : '';
    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    $departPrevu = is_string($payload['depart_prevu'] ?? null) ? trim((string) $payload['depart_prevu']) : '';
    $chauffeurId = is_string($payload['chauffeur_id'] ?? null) ? trim((string) $payload['chauffeur_id']) : '';

    if ($affectationId === '' || $date === '' || $departPrevu === '' || $chauffeurId === '') {
        Response::error('INVALID_MODIFIER', 'Renseignez l’affectation, la date, l’heure de départ et le chauffeur.', 400);
    }
    $dateObj = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    if ($dateObj === false || $dateObj->format('Y-m-d') !== $date) {
        Response::error('INVALID_DATE', 'Date invalide (format AAAA-MM-JJ).', 400);
    }
    if ($date < date('Y-m-d')) {
        Response::error('PAST_DATE', 'Impossible de modifier une journée passée.', 400);
    }
    if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $departPrevu)) {
        Response::error('INVALID_TIME', 'Heure de départ invalide (format HH:MM).', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $utilisateurs = new UtilisateursRepository($pdo, $entrepriseId);

    $ancienne = $affectations->find($affectationId);
    if ($ancienne === null) {
        Response::error('AFFECTATION_NOT_FOUND', 'Affectation introuvable.', 404);
    }
    // Une tournée terminée est en lecture seule (contrôle serveur).
    if ((string) $ancienne['statut'] === 'terminee') {
        Response::error('TOUR_TERMINEE', 'Cette tournée est terminée.', 409);
    }
    if ((string) $ancienne['statut'] !== 'prevue') {
        Response::error('TOUR_ALREADY_STARTED', 'Tournée déjà commencée : modification impossible', 409);
    }

    $chauffeur = $utilisateurs->find($chauffeurId);
    if ($chauffeur === null || (int) $chauffeur['actif'] !== 1 || (string) $chauffeur['role'] !== 'chauffeur') {
        Response::error('CHAUFFEUR_NOT_FOUND', 'Chauffeur inconnu ou désactivé.', 404);
    }

    $ancienChauffeurId = (string) $ancienne['chauffeur_id'];
    $ancienneDate = (string) $ancienne['date'];
    $ancienDepart = $ancienne['depart_prevu'] !== null ? substr((string) $ancienne['depart_prevu'], 0, 5) : '';
    $chauffeurChange = $ancienChauffeurId !== $chauffeurId;
    $dateChange = $ancienneDate !== $date;
    $heureChange = $ancienDepart !== $departPrevu;
    $reinitialiserOrdre = $chauffeurChange || $dateChange;

    $confirmerConflit = !empty($payload['confirmer_conflit']);
    $verif = (new ConflitHoraireService($pdo))->verifier(
        $entrepriseId,
        $date,
        $chauffeurId,
        $departPrevu,
        (string) $ancienne['tournee_type_id'],
        null,
        $affectationId
    );
    if (!$confirmerConflit && $verif['niveau'] === 'chevauchement') {
        Response::error('CONFLIT_HORAIRE', 'Conflit d’horaires détecté pour ce chauffeur.', 409, $verif);
    }

    $pdo->beginTransaction();
    try {
        $affectations->modifier($affectationId, $date, $departPrevu, $chauffeurId, $reinitialiserOrdre);
        $pdo->commit();
    } catch (\Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    if ($chauffeurChange || $dateChange || $heureChange) {
        try {
            $affectations->reinitialiserConflitsIgnores($ancienneDate, $ancienChauffeurId);
            $affectations->reinitialiserConflitsIgnores($date, $chauffeurId);
        } catch (\Throwable $e) {
            (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'planning.modifier : échec réinitialisation conflits ignorés post-commit', [
                'type' => get_class($e),
                'message' => $e->getMessage(),
            ]);
        }
    }

    if ($chauffeurChange || $dateChange || $heureChange) {
        $tourneeNom = (string) ($ancienne['tournee_type_nom'] ?? 'Tournée');
        try {
            $notifService = new NotificationService(new NotificationsRepository($pdo, $entrepriseId));
            if ($chauffeurChange) {
                $notifService->notifier($ancienChauffeurId, 'supprimee', null, $ancienneDate, $tourneeNom);
                $notifService->notifier($chauffeurId, 'planifiee', $affectationId, $date, $tourneeNom);
            } else {
                $notifService->notifier($chauffeurId, 'modifiee', $affectationId, $date, $tourneeNom);
            }
        } catch (\Throwable $e) {
            (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'planning.modifier : échec notification post-commit', [
                'type' => get_class($e),
                'message' => $e->getMessage(),
            ]);
        }
    }

    $maj = $affectations->find($affectationId) ?? $ancienne;
    $autre = $affectations->autreDuJourChauffeur($date, $chauffeurId, $affectationId);
    $conflit = null;
    if ($autre !== null) {
        $heureAutre = $autre['depart_prevu'] !== null ? ' · ' . substr((string) $autre['depart_prevu'], 0, 5) : '';
        $conflit = (string) $chauffeur['nom'] . ' a déjà ' . (string) $autre['tournee_type_nom'] . $heureAutre . ' ce jour-là.';
    }

    Response::success([
        'affectation' => [
            'id' => (string) $maj['id'],
            'date' => (string) $maj['date'],
            'tourtype_id' => (string) $maj['tournee_type_id'],
            'tourtype_nom' => (string) $maj['tournee_type_nom'],
            'tourtype_couleur' => isset($maj['tournee_type_couleur']) && is_string($maj['tournee_type_couleur']) && $maj['tournee_type_couleur'] !== '' ? (string) $maj['tournee_type_couleur'] : null,
            'ponctuelle' => !empty($maj['tournee_type_ponctuelle']),
            'chauffeur_id' => (string) $maj['chauffeur_id'],
            'chauffeur_nom' => (string) $maj['chauffeur_nom'],
            'depart_prevu' => $maj['depart_prevu'] !== null ? substr((string) $maj['depart_prevu'], 0, 5) : null,
            'statut' => (string) $maj['statut'],
            'ordre_modifie_par_chauffeur' => !empty($maj['ordre_modifie_par_chauffeur']),
        ],
        'conflit' => $conflit,
    ]);
});

$router->register('planning.unassign', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    if ($id === '') {
        Response::error('INVALID_ASSIGN', 'Affectation inconnue.', 400);
    }
    // M4c : le passé est en lecture seule — une affectation passée ne peut pas
    // être retirée (son statut raconte ce qui s'est passé ou pas).
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $affStmt = $pdo->prepare(
        'SELECT a.date, a.tournee_type_id, a.chauffeur_id, a.statut, tt.nom AS tournee_nom
         FROM affectations a
         LEFT JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.id = ?'
    );
    $affStmt->execute([$entrepriseId, $id]);
    $affRow = $affStmt->fetch(\PDO::FETCH_ASSOC);
    $date = is_array($affRow) ? (string) ($affRow['date'] ?? '') : '';
    $tourneeTypeId = is_array($affRow) ? (string) ($affRow['tournee_type_id'] ?? '') : '';
    $chauffeurId = is_array($affRow) ? (string) ($affRow['chauffeur_id'] ?? '') : '';
    $tourneeNom = is_array($affRow) ? (string) ($affRow['tournee_nom'] ?? 'Tournée') : 'Tournée';
    // Une tournée terminée est en lecture seule : son affectation ne se retire pas.
    if (is_array($affRow) && (string) ($affRow['statut'] ?? '') === 'terminee') {
        Response::error('TOUR_TERMINEE', 'Cette tournée est terminée.', 409);
    }
    if ($date !== '' && $date < date('Y-m-d')) {
        Response::error('PAST_DATE', 'Impossible de modifier une journée passée.', 400);
    }

    $pdo->beginTransaction();
    try {
        (new AffectationsRepository($pdo, $entrepriseId))->unassign($id);
        if ($tourneeTypeId !== '') {
            $resteStmt = $pdo->prepare(
                'SELECT COUNT(*) FROM affectations WHERE entreprise_id = ? AND tournee_type_id = ?'
            );
            $resteStmt->execute([$entrepriseId, $tourneeTypeId]);
            if ((int) $resteStmt->fetchColumn() === 0) {
                $supprType = $pdo->prepare(
                    'DELETE FROM tournees_types WHERE entreprise_id = ? AND id = ? AND ponctuelle = 1'
                );
                $supprType->execute([$entrepriseId, $tourneeTypeId]);
            }
        }
        $pdo->commit();
    } catch (\Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    if ($chauffeurId !== '' && $date !== '') {
        try {
            (new NotificationService(new NotificationsRepository($pdo, $entrepriseId)))
                ->notifier($chauffeurId, 'supprimee', null, $date, $tourneeNom);
        } catch (\Throwable $e) {
            (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'planning.unassign : échec notification post-commit', [
                'type' => get_class($e),
                'message' => $e->getMessage(),
            ]);
        }
    }

    Response::success(['removed' => true]);
});

$router->register('planning.exclure', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $tourTypeId = is_string($payload['tourtype_id'] ?? null) ? trim((string) $payload['tourtype_id']) : '';
    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    $repetition = is_string($payload['repetition'] ?? null) ? trim((string) $payload['repetition']) : '';

    $dt = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    $dateValide = $dt !== false && $dt->format('Y-m-d') === $date;
    if ($tourTypeId === '' || !$dateValide || !in_array($repetition, ['jour', 'hebdo'], true)) {
        Response::error('INVALID_EXCLUSION', 'Renseignez la tournée type, la date et le type de répétition.', 400);
    }
    if ($date < date('Y-m-d')) {
        Response::error('PAST_DATE', 'Impossible de retirer une tournée sur une journée passée.', 422);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    if ((new TourneesTypesRepository($pdo, $entrepriseId))->find($tourTypeId) === null) {
        Response::error('TOURTYPE_NOT_FOUND', 'Tournée type inconnue.', 404);
    }
    if ((new AffectationsRepository($pdo, $entrepriseId))->findByJourType($date, $tourTypeId) !== null) {
        Response::error('ALREADY_ASSIGNED', 'Cette tournée a déjà un chauffeur ce jour-là', 409);
    }

    $exclusions = new PlanningExclusionsRepository($pdo, $entrepriseId);
    $creePar = isset($session['utilisateur']['id']) ? (string) $session['utilisateur']['id'] : null;
    if ($repetition === 'jour') {
        $exclusions->ajouter($tourTypeId, $date, null, $creePar);
    } else {
        $exclusions->ajouter($tourTypeId, null, (int) $dt->format('N'), $creePar);
    }

    Response::success([
        'excluded' => true,
        'tourtype_id' => $tourTypeId,
        'date' => $date,
        'repetition' => $repetition,
    ]);
});

$router->register('planning.retablir', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $tourTypeId = is_string($payload['tourtype_id'] ?? null) ? trim((string) $payload['tourtype_id']) : '';
    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    $repetition = is_string($payload['repetition'] ?? null) ? trim((string) $payload['repetition']) : '';

    $dt = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    $dateValide = $dt !== false && $dt->format('Y-m-d') === $date;
    if ($tourTypeId === '' || !$dateValide || !in_array($repetition, ['jour', 'hebdo'], true)) {
        Response::error('INVALID_EXCLUSION', 'Renseignez la tournée type, la date et le type de répétition.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $exclusions = new PlanningExclusionsRepository($pdo, $entrepriseId);
    if ($repetition === 'jour') {
        $exclusions->retirer($tourTypeId, $date, null);
    } else {
        $exclusions->retirer($tourTypeId, null, (int) $dt->format('N'));
    }

    Response::success([
        'restored' => true,
        'tourtype_id' => $tourTypeId,
        'date' => $date,
        'repetition' => $repetition,
    ]);
});

$router->register('planning.copy_previous_week', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lundiDe, $plusJours): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) && trim((string) $payload['date']) !== '' ? (string) $payload['date'] : date('Y-m-d');
    $lundiCible = $lundiDe($date);
    $lundiSource = $plusJours($lundiCible, -7);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $avantStmt = $pdo->prepare(
        'SELECT id FROM affectations WHERE entreprise_id = ? AND date >= ? AND date < DATE_ADD(?, INTERVAL 7 DAY)'
    );
    $avantStmt->execute([$entrepriseId, $lundiCible, $lundiCible]);
    $idsAvant = array_flip(array_map('strval', $avantStmt->fetchAll(\PDO::FETCH_COLUMN)));

    // V1.7 : copie et décompte des tournées dans la même transaction.
    [$copied, $deja] = Limites::sousVerrou($pdo, $entrepriseId, static function (array $ligne) use (
        $pdo, $entrepriseId, $affectations, $lundiSource, $lundiCible
    ): array {
        $types = $pdo->prepare(
            'SELECT DISTINCT tournee_type_id FROM affectations WHERE entreprise_id = ? AND date >= ? AND date < DATE_ADD(?, INTERVAL 7 DAY)'
        );
        $types->execute([$entrepriseId, $lundiSource, $lundiSource]);
        foreach ($types->fetchAll(\PDO::FETCH_COLUMN) as $typeId) {
            Limites::verifierArrets($ligne, Limites::arretsTourneeType($pdo, (string) $typeId));
        }
        [$copiees, $dejaAffectees] = $affectations->copySemaine($lundiSource, $lundiCible);
        Limites::consommerTournees($pdo, $entrepriseId, $ligne, $copiees);

        return [$copiees, $dejaAffectees];
    });

    if ($copied > 0) {
        try {
            $notifService = new NotificationService(new NotificationsRepository($pdo, $entrepriseId));
            foreach ($affectations->semaine($lundiCible) as $row) {
                if (!isset($idsAvant[(string) $row['id']])) {
                    $notifService->notifier(
                        (string) $row['chauffeur_id'],
                        'planifiee',
                        (string) $row['id'],
                        (string) $row['date'],
                        (string) $row['tournee_type_nom']
                    );
                }
            }
        } catch (\Throwable $e) {
            (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'planning.copy_previous_week : échec notification post-commit', [
                'type' => get_class($e),
                'message' => $e->getMessage(),
            ]);
        }
    }
    Response::success(['copied' => $copied, 'deja_affectees' => $deja]);
});

$router->register('planning.verifier', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();

    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    $chauffeurId = is_string($payload['chauffeur_id'] ?? null) ? trim((string) $payload['chauffeur_id']) : '';
    $departPrevu = is_string($payload['depart_prevu'] ?? null) ? trim((string) $payload['depart_prevu']) : '';
    $tourTypeId = is_string($payload['tourtype_id'] ?? null) && trim((string) $payload['tourtype_id']) !== ''
        ? trim((string) $payload['tourtype_id'])
        : null;
    $affectationId = is_string($payload['affectation_id'] ?? null) && trim((string) $payload['affectation_id']) !== ''
        ? trim((string) $payload['affectation_id'])
        : null;
    $pointIds = is_array($payload['point_ids'] ?? null)
        ? array_values(array_filter(array_map(static fn (mixed $v): string => is_string($v) ? trim($v) : '', $payload['point_ids']), static fn (string $v): bool => $v !== ''))
        : null;

    if ($date === '' || $chauffeurId === '') {
        Response::error('INVALID_VERIF', 'Renseignez la date et le chauffeur.', 400);
    }
    if ($departPrevu === '' || preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $departPrevu) !== 1) {
        $departPrevu = '05:00';
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    if ($tourTypeId === null && $pointIds === null && $affectationId !== null) {
        $aff = (new AffectationsRepository($pdo, $entrepriseId))->find($affectationId);
        if ($aff !== null) {
            $tourTypeId = (string) $aff['tournee_type_id'];
        }
    }

    $resultat = (new ConflitHoraireService($pdo))->verifier(
        $entrepriseId,
        $date,
        $chauffeurId,
        $departPrevu,
        $tourTypeId,
        $pointIds,
        $affectationId
    );

    Response::success($resultat);
});

$router->register('planning.problemes', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $res = (new ConflitHoraireService($pdo))->listerProblemes($entrepriseId);
    Response::success($res);
});

$router->register('planning.ignorer_probleme', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $rawIds = is_array($payload['affectation_ids'] ?? null) ? $payload['affectation_ids'] : [];
    $ids = array_values(array_unique(array_filter(
        array_map(static fn (mixed $v): string => is_string($v) ? trim($v) : '', $rawIds),
        static fn (string $v): bool => $v !== ''
    )));
    if ($ids === []) {
        Response::error('INVALID_IDS', 'Précisez les affectations concernées.', 400);
    }

    $pdo = $pdoDeSession($session);
    $repo = new AffectationsRepository($pdo, (string) $session['entreprise_id']);
    $maj = $repo->ignorerConflits($ids);
    Response::success(['ignored' => true, 'updated' => $maj]);
});

$router->register('bureau.compteurs', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $logger = new Logger(__DIR__ . '/../../../storage/logs');

    $points = null;
    try {
        $stmtPts = $pdo->prepare('SELECT COUNT(*) FROM lieux WHERE entreprise_id = ? AND archive = 0');
        $stmtPts->execute([$entrepriseId]);
        $points = (int) $stmtPts->fetchColumn();
    } catch (\Throwable $e) {
        $logger->log('error', 'bureau.compteurs : échec calcul points', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    $tournees = null;
    try {
        $stmtTt = $pdo->prepare('SELECT COUNT(*) FROM tournees_types WHERE entreprise_id = ? AND ponctuelle = 0');
        $stmtTt->execute([$entrepriseId]);
        $tournees = (int) $stmtTt->fetchColumn();
    } catch (\Throwable $e) {
        $logger->log('error', 'bureau.compteurs : échec calcul tournées', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    $problemes = null;
    try {
        $problemes = (new ConflitHoraireService($pdo))->listerProblemes($entrepriseId)['total'];
    } catch (\Throwable $e) {
        $logger->log('error', 'bureau.compteurs : échec calcul problèmes', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    Response::success([
        'points' => $points,
        'tournees' => $tournees,
        'problemes' => $problemes,
    ]);
});
