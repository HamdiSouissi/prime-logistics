<?php
declare(strict_types=1);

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
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\DureesApprises;
use PrimeLogistics\Services\NotificationService;
use PrimeLogistics\Services\ConflitHoraireService;
use PrimeLogistics\Services\RepartitionService;
use PrimeLogistics\Services\SyncService;
use PrimeLogistics\Services\TourTypeStatsService;
use PrimeLogistics\Services\TspSolver;

/**
 * API métier — répartition automatique des tournées.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// ------------------------------------------------ répartition automatique ---

$creerRepartitionService = static function () use ($buildRouting): RepartitionService {
    $routing = $buildRouting();
    $tsp = new TspSolver(
        (int) Config::get('optimizer.exact_max', 14),
        (int) Config::get('optimizer.two_opt_passes', 12),
        (int) Config::get('optimizer.multi_starts', 10),
        (int) Config::get('optimizer.time_budget_ms', 1500)
    );

    return new RepartitionService(
        $routing['osrm'],
        $routing['tomtom'],
        $tsp,
        (array) Config::get('prediction', []),
        (string) Config::get('app.timezone', 'Europe/Paris'),
        (array) Config::get('optimizer', [])
    );
};

$router->register('repartition.disponibles', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $payload['date']) === 1
        ? (string) $payload['date']
        : date('Y-m-d', strtotime('+1 day'));

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $utilisateurs = (new UtilisateursRepository($pdo, $entrepriseId))->listActifs();
    $affectations = (new AffectationsRepository($pdo, $entrepriseId))->duJour($date);
    $statsService = new TourTypeStatsService($pdo);
    $dureesCache = [];

    $parChauffeur = [];
    foreach ($affectations as $aff) {
        $cid = (string) $aff['chauffeur_id'];
        $ttId = (string) $aff['tournee_type_id'];
        if (!isset($dureesCache[$ttId])) {
            $dureesCache[$ttId] = $statsService->dureeEstimeeTourneeType($entrepriseId, $ttId);
        }
        $debutStr = $aff['depart_prevu'] !== null ? substr((string) $aff['depart_prevu'], 0, 5) : '05:00';
        $finMin = ConflitHoraireService::heureEnMinutes($debutStr) + (int) round($dureesCache[$ttId] / 60);
        $finStr = '~' . ConflitHoraireService::minutesEnHeure($finMin);

        if (!isset($parChauffeur[$cid])) {
            $parChauffeur[$cid] = [
                'nom' => (string) $aff['tournee_type_nom'],
                'depart_prevu' => $aff['depart_prevu'] !== null ? $debutStr : null,
                'fin_estimee' => $finStr,
                'affectations' => [],
            ];
        }
        if ((string) ($aff['statut'] ?? 'prevue') === 'prevue' || (string) ($aff['statut'] ?? '') === 'en_cours') {
            $parChauffeur[$cid]['affectations'][] = [
                'id' => (string) $aff['id'],
                'nom' => (string) $aff['tournee_type_nom'],
                'debut' => $debutStr,
                'fin' => $finStr,
            ];
        }
    }

    $chauffeurs = [];
    foreach ($utilisateurs as $u) {
        if ((string) ($u['role'] ?? '') !== 'chauffeur') {
            continue;
        }
        $id = (string) $u['id'];
        $dejaAffecte = isset($parChauffeur[$id]);
        $chauffeurs[] = [
            'id' => $id,
            'nom' => (string) $u['nom'],
            'initiales' => RepartitionService::initiales((string) $u['nom']),
            'deja_affecte' => $dejaAffecte,
            'tournee_nom' => $dejaAffecte ? $parChauffeur[$id]['nom'] : null,
            'depart_prevu' => $dejaAffecte ? $parChauffeur[$id]['depart_prevu'] : null,
            'fin_estimee' => $dejaAffecte ? $parChauffeur[$id]['fin_estimee'] : null,
            'affectations' => $dejaAffecte ? $parChauffeur[$id]['affectations'] : [],
        ];
    }

    Response::success(['date' => $date, 'chauffeurs' => $chauffeurs]);
});

$router->register('repartition.calculer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $creerRepartitionService): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();

    $pointIdsRaw = is_array($payload['point_ids'] ?? null) ? $payload['point_ids'] : [];
    $chauffeurIdsRaw = is_array($payload['chauffeur_ids'] ?? null) ? $payload['chauffeur_ids'] : [];
    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    $heureDepart = is_string($payload['heure_depart'] ?? null) && trim((string) $payload['heure_depart']) !== ''
        ? trim((string) $payload['heure_depart'])
        : RepartitionService::DEFAULT_HEURE_DEPART;
    $dureeMax = isset($payload['duree_max']) && is_numeric($payload['duree_max'])
        ? (int) $payload['duree_max']
        : RepartitionService::DEFAULT_DUREE_MAX;
    $chargement = isset($payload['chargement_min']) && is_numeric($payload['chargement_min'])
        ? (int) $payload['chargement_min']
        : RepartitionService::DEFAULT_CHARGEMENT;

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    if ($entreprise === null || $entreprise['depot_lat'] === null || $entreprise['depot_lng'] === null) {
        Response::error('DEPOT_MISSING', 'Configurez d’abord l’adresse du dépôt dans les réglages.', 400);
    }
    $depot = ['lat' => (float) $entreprise['depot_lat'], 'lng' => (float) $entreprise['depot_lng']];

    $lieuxRepo = new LieuxRepository($pdo, $entrepriseId);
    $pointsById = [];
    foreach ($lieuxRepo->list() as $lieu) {
        $pointsById[(string) $lieu['id']] = $lieu;
    }

    $points = [];
    $vusPoints = [];
    foreach ($pointIdsRaw as $rawId) {
        $pid = is_string($rawId) ? trim($rawId) : '';
        if ($pid === '' || isset($vusPoints[$pid])) {
            continue;
        }
        if (!isset($pointsById[$pid])) {
            Response::error('POINT_NOT_FOUND', 'Un des points sélectionnés est introuvable.', 404);
        }
        if (!empty($pointsById[$pid]['archive'])) {
            Response::error('PLACE_ARCHIVED', 'Un point archivé ne peut pas être inclus dans une répartition.', 409);
        }
        $vusPoints[$pid] = true;
        $points[] = $pointsById[$pid];
    }
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) === 1) {
        $points = \PrimeLogistics\Repositories\DemandesRepository::appliquerCreneauxEffectifs($pdo, $entrepriseId, $date, $points, 'id');
    }

    $usersRepo = new UtilisateursRepository($pdo, $entrepriseId);
    $chauffeursById = [];
    foreach ($usersRepo->listActifs() as $u) {
        if ((string) ($u['role'] ?? '') === 'chauffeur') {
            $chauffeursById[(string) $u['id']] = $u;
        }
    }

    $chauffeurs = [];
    $vusChauffeurs = [];
    foreach ($chauffeurIdsRaw as $rawId) {
        $cid = is_string($rawId) ? trim($rawId) : '';
        if ($cid === '' || isset($vusChauffeurs[$cid])) {
            continue;
        }
        if (!isset($chauffeursById[$cid])) {
            Response::error('CHAUFFEUR_NOT_FOUND', 'Un chauffeur sélectionné est introuvable ou inactif.', 404);
        }
        $vusChauffeurs[$cid] = true;
        $chauffeurs[] = $chauffeursById[$cid];
    }

    try {
        $resultat = $creerRepartitionService()->calculer(
            $depot,
            $points,
            $chauffeurs,
            $entreprise,
            $date,
            $heureDepart,
            $dureeMax,
            $chargement
        );
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_REPARTITION', $error->getMessage(), 400);
    } catch (RuntimeException) {
        Response::error(
            'ROUTING_UNAVAILABLE',
            'Le service de calcul d’itinéraire est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    Response::success($resultat);
});

$router->register('repartition.evaluer', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $creerRepartitionService): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();

    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    $heureDepart = is_string($payload['heure_depart'] ?? null) && trim((string) $payload['heure_depart']) !== ''
        ? trim((string) $payload['heure_depart'])
        : RepartitionService::DEFAULT_HEURE_DEPART;
    $dureeMax = isset($payload['duree_max']) && is_numeric($payload['duree_max'])
        ? (int) $payload['duree_max']
        : RepartitionService::DEFAULT_DUREE_MAX;
    $chargement = isset($payload['chargement_min']) && is_numeric($payload['chargement_min'])
        ? (int) $payload['chargement_min']
        : RepartitionService::DEFAULT_CHARGEMENT;
    $tourneesRaw = is_array($payload['tournees'] ?? null) ? array_values($payload['tournees']) : [];
    $modifiees = is_array($payload['modifiees'] ?? null) ? array_values($payload['modifiees']) : [];

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    if ($entreprise === null || $entreprise['depot_lat'] === null || $entreprise['depot_lng'] === null) {
        Response::error('DEPOT_MISSING', 'Configurez d’abord l’adresse du dépôt dans les réglages.', 400);
    }
    $depot = ['lat' => (float) $entreprise['depot_lat'], 'lng' => (float) $entreprise['depot_lng']];

    $pointsById = [];
    foreach ((new LieuxRepository($pdo, $entrepriseId))->list() as $lieu) {
        $pointsById[(string) $lieu['id']] = $lieu;
    }
    $chauffeursById = [];
    foreach ((new UtilisateursRepository($pdo, $entrepriseId))->listActifs() as $u) {
        if ((string) ($u['role'] ?? '') === 'chauffeur') {
            $chauffeursById[(string) $u['id']] = $u;
        }
    }

    $tourneesInput = [];
    foreach ($tourneesRaw as $item) {
        if (!is_array($item)) {
            Response::error('INVALID_REPARTITION', 'Format de tournée invalide.', 400);
        }
        $pointIdsItem = is_array($item['point_ids'] ?? null) ? array_values($item['point_ids']) : [];
        foreach ($pointIdsItem as $rawPid) {
            $pid = is_string($rawPid) ? trim($rawPid) : '';
            if ($pid !== '' && isset($pointsById[$pid]) && !empty($pointsById[$pid]['archive'])) {
                Response::error('PLACE_ARCHIVED', 'Un point archivé ne peut pas être inclus dans une répartition.', 409);
            }
        }
        $tourneesInput[] = [
            'chauffeur_id' => is_string($item['chauffeur_id'] ?? null) ? (string) $item['chauffeur_id'] : '',
            'point_ids' => $pointIdsItem,
        ];
    }

    try {
        $resultat = $creerRepartitionService()->evaluer(
            $depot,
            $tourneesInput,
            $pointsById,
            $chauffeursById,
            $entreprise,
            $date,
            $heureDepart,
            $dureeMax,
            $modifiees,
            $chargement
        );
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_REPARTITION', $error->getMessage(), 400);
    } catch (RuntimeException) {
        Response::error(
            'ROUTING_UNAVAILABLE',
            'Le service de calcul d’itinéraire est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    Response::success($resultat);
});

$router->register('repartition.affecter', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();

    $date = is_string($payload['date'] ?? null) ? trim((string) $payload['date']) : '';
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1) {
        Response::error('INVALID_DATE', 'Date invalide (AAAA-MM-JJ attendu).', 400);
    }
    $dt = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
    if ($dt === false || $dt->format('Y-m-d') !== $date) {
        Response::error('INVALID_DATE', 'Date invalide.', 400);
    }
    if ($date < date('Y-m-d')) {
        Response::error('PAST_DATE', 'Impossible d’affecter une journée passée.', 400);
    }

    $heureDepart = is_string($payload['heure_depart'] ?? null) && trim((string) $payload['heure_depart']) !== ''
        ? trim((string) $payload['heure_depart'])
        : RepartitionService::DEFAULT_HEURE_DEPART;
    if (preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $heureDepart) !== 1) {
        Response::error('INVALID_REPARTITION', 'Heure de départ invalide.', 400);
    }

    $dureeMax = isset($payload['duree_max']) && is_numeric($payload['duree_max'])
        ? (int) $payload['duree_max']
        : RepartitionService::DEFAULT_DUREE_MAX;
    if ($dureeMax < RepartitionService::MIN_DUREE_MAX || $dureeMax > RepartitionService::MAX_DUREE_MAX) {
        Response::error('INVALID_REPARTITION', 'La durée maximale doit être comprise entre 2 h et 12 h.', 400);
    }

    $tourneesRaw = is_array($payload['tournees'] ?? null) ? array_values($payload['tournees']) : [];
    if (count($tourneesRaw) < 1 || count($tourneesRaw) > RepartitionService::MAX_CHAUFFEURS) {
        Response::error('INVALID_REPARTITION', 'Sélectionnez entre 1 et 10 tournées.', 400);
    }
    $enregistrerTypes = !empty($payload['enregistrer_types']);

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];

    $pointsById = [];
    foreach ((new LieuxRepository($pdo, $entrepriseId))->list() as $lieu) {
        $pointsById[(string) $lieu['id']] = $lieu;
    }
    $chauffeursById = [];
    foreach ((new UtilisateursRepository($pdo, $entrepriseId))->listActifs() as $u) {
        if ((string) ($u['role'] ?? '') === 'chauffeur') {
            $chauffeursById[(string) $u['id']] = $u;
        }
    }

    $jjmm = $dt->format('d/m');
    $tournees = [];
    $chauffeursVus = [];
    foreach ($tourneesRaw as $idx => $item) {
        if (!is_array($item)) {
            Response::error('INVALID_REPARTITION', 'Format de tournée invalide.', 400);
        }
        $chauffeurId = is_string($item['chauffeur_id'] ?? null) ? trim((string) $item['chauffeur_id']) : '';
        if ($chauffeurId === '' || !isset($chauffeursById[$chauffeurId])) {
            Response::error('CHAUFFEUR_NOT_FOUND', 'Un chauffeur sélectionné est introuvable ou inactif.', 404);
        }
        if (isset($chauffeursVus[$chauffeurId])) {
            Response::error('INVALID_REPARTITION', 'Un chauffeur ne peut pas être affecté deux fois.', 400);
        }
        $chauffeursVus[$chauffeurId] = true;

        $pointIdsRaw = is_array($item['point_ids'] ?? null) ? array_values($item['point_ids']) : [];
        $pointIds = [];
        $vusPts = [];
        foreach ($pointIdsRaw as $rawPid) {
            $pid = is_string($rawPid) ? trim($rawPid) : '';
            if ($pid === '' || isset($vusPts[$pid])) {
                continue;
            }
            if (!isset($pointsById[$pid])) {
                Response::error('POINT_NOT_FOUND', 'Un des points sélectionnés est introuvable.', 404);
            }
            if (!empty($pointsById[$pid]['archive'])) {
                Response::error('PLACE_ARCHIVED', 'Un point archivé ne peut pas être inclus dans une répartition.', 409);
            }
            $vusPts[$pid] = true;
            $pointIds[] = $pid;
        }
        if ($pointIds === []) {
            Response::error('INVALID_REPARTITION', 'Chaque tournée à affecter doit contenir au moins un point.', 400);
        }

        $nomSaisi = is_string($item['nom'] ?? null) ? trim((string) $item['nom']) : '';
        $nom = $nomSaisi !== '' ? mb_substr($nomSaisi, 0, 120) : ('Répartition ' . $jjmm . ' · ' . ($idx + 1));

        $tournees[] = [
            'chauffeur_id' => $chauffeurId,
            'chauffeur_nom' => (string) $chauffeursById[$chauffeurId]['nom'],
            'point_ids' => $pointIds,
            'nom' => $nom,
        ];
    }

    $tourtypesRepo = new TourneesTypesRepository($pdo, $entrepriseId);
    $affectationsRepo = new AffectationsRepository($pdo, $entrepriseId);

    $pdo->beginTransaction();
    try {
        // V1.7 : limites du forfait, sous verrou de l'abonnement.
        $ligne = (new ForfaitService($pdo))->ligne($entrepriseId, true);
        foreach ($tournees as $t) {
            Limites::verifierArrets($ligne, count($t['point_ids']));
        }
        Limites::consommerTournees($pdo, $entrepriseId, $ligne, count($tournees));

        // Revérifier que chaque chauffeur est toujours libre à cette date.
        $conflits = [];
        foreach ($tournees as $t) {
            $existant = $affectationsRepo->findByJourChauffeur($date, $t['chauffeur_id']);
            if ($existant !== null) {
                $typePrecedent = $tourtypesRepo->find((string) $existant['tournee_type_id']);
                $tourneeNom = $typePrecedent !== null ? (string) $typePrecedent['nom'] : 'une autre tournée';
                $conflits[] = [
                    'chauffeur_id' => $t['chauffeur_id'],
                    'chauffeur_nom' => $t['chauffeur_nom'],
                    'tournee_nom' => $tourneeNom,
                    'message' => $t['chauffeur_nom'] . ' est déjà affecté à ' . $tourneeNom . '.',
                ];
            }
        }

        if ($conflits !== []) {
            $pdo->rollBack();
            Response::error(
                'CHAUFFEUR_INDISPONIBLE',
                'Un ou plusieurs chauffeurs sont déjà affectés ce jour-là.',
                409,
                ['conflits' => $conflits]
            );
        }

        $creees = [];
        foreach ($tournees as $t) {
            $tourTypeId = Repository::uuid();
            $tourtypesRepo->create($tourTypeId, $t['nom'], !$enregistrerTypes);
            $tourtypesRepo->replaceLieux(
                $tourTypeId,
                array_map(static fn (string $pid): array => ['id' => $pid, 'archive' => false], $t['point_ids'])
            );
            $affectationId = $affectationsRepo->upsert($date, $tourTypeId, $t['chauffeur_id'], $heureDepart);
            $creees[] = [
                'affectation_id' => $affectationId,
                'tournee_type_id' => $tourTypeId,
                'chauffeur_id' => $t['chauffeur_id'],
                'nom' => $t['nom'],
            ];
        }

        $pdo->commit();
    } catch (\Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }

    try {
        $notifService = new NotificationService(new NotificationsRepository($pdo, $entrepriseId));
        foreach ($creees as $c) {
            $notifService->notifier($c['chauffeur_id'], 'planifiee', $c['affectation_id'], $date, $c['nom']);
        }
    } catch (\Throwable $e) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'repartition.affecter : échec notification post-commit', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }

    Response::success([
        'date' => $date,
        'affectees' => count($creees),
        'tournees' => $creees,
    ]);
});
