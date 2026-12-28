<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\EvenementsRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\NotificationsRepository;
use PrimeLogistics\Repositories\PushAbonnementsRepository;
use PrimeLogistics\Services\NotificationService;
use PrimeLogistics\Services\WebPushService;
use PrimeLogistics\Repositories\PausesRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\PointsAffectationRepository;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\DureesApprises;
use PrimeLogistics\Services\RepartitionService;
use PrimeLogistics\Services\StatutTourneeService;
use PrimeLogistics\Services\SyncService;
use PrimeLogistics\Services\TourTypeStatsService;
use PrimeLogistics\Services\TspSolver;

/**
 * API métier — tournées du chauffeur et synchronisation terrain.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// ---------------------------------------------------------------- tournées ---

$router->register('tours.today', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic, $marquerNonFaites): void {
    $session = $sessionOuRefusee();
    $marquerNonFaites($session);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    // Filet de sécurité (V1.3.x) : l'onglet Tournée chauffeur/clôture les tournées
    // des jours précédents restées ouvertes (pas de cron). Idempotent.
    (new StatutTourneeService($pdo, $entrepriseId))->cloturerPassees(StatutTourneeService::aujourdhuiParis());
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $tournees = new TourneesRepository($pdo, $entrepriseId);
    $arrets = new ArretsRepository($pdo, $entrepriseId);
    // Journée « aujourd'hui » calculée explicitement en Europe/Paris : le fuseau du
    // serveur MySQL ne doit pas décaler la frontière du jour après 23 h / avant 1 h.
    $aujourdhui = (new DateTimeImmutable('now', new DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))->format('Y-m-d');
    $result = [];
    $rows = $affectations->duJourChauffeur((string) $session['utilisateur']['id'], $aujourdhui);
    // Audit PERF-03 : lieux et tournées démarrées chargés en une requête chacun.
    // V1.6 : points réels de chaque affectation (déplacements du jour compris).
    $lieuxParAffectation = (new PointsAffectationRepository($pdo, $entrepriseId))->lieuxEffectifs($rows);
    $tourneeParAffectation = [];
    $arretsParTournee = [];
    if ($rows !== []) {
        $marques = implode(', ', array_fill(0, count($rows), '?'));
        $tournee = $pdo->prepare(
            "SELECT affectation_id, id, fin_reelle, rouverte_le, statut, incomplete, depart_reel FROM tournees WHERE entreprise_id = ? AND affectation_id IN ($marques) ORDER BY cree_le ASC"
        );
        $tournee->execute([$entrepriseId, ...array_map(static fn (array $row): string => (string) $row['id'], $rows)]);
        foreach ($tournee->fetchAll(\PDO::FETCH_ASSOC) as $ligne) {
            $tourneeParAffectation[(string) $ligne['affectation_id']] = $ligne; // la plus récente l'emporte
        }
        // Reprise sur un autre téléphone : état des arrêts des tournées en cours (non terminées).
        $enCours = array_values(array_filter(
            $tourneeParAffectation,
            static fn (array $l): bool => (string) $l['statut'] === 'en_cours' && $l['fin_reelle'] === null
        ));
        if ($enCours !== []) {
            $idsTournees = array_map(static fn (array $l): string => (string) $l['id'], $enCours);
            $marquesT = implode(', ', array_fill(0, count($idsTournees), '?'));
            $stmtArrets = $pdo->prepare(
                "SELECT id, tournee_id, lieu_id, statut, arrivee_reelle, fin_sur_place, motif_echec, note
                 FROM arrets WHERE entreprise_id = ? AND tournee_id IN ($marquesT) ORDER BY position ASC"
            );
            $stmtArrets->execute([$entrepriseId, ...$idsTournees]);
            foreach ($stmtArrets->fetchAll(\PDO::FETCH_ASSOC) as $a) {
                $arretsParTournee[(string) $a['tournee_id']][] = [
                    'id' => (string) $a['id'],
                    'lieu_id' => (string) $a['lieu_id'],
                    'statut' => (string) $a['statut'],
                    'arrivee_reelle' => $a['arrivee_reelle'],
                    'fin_sur_place' => $a['fin_sur_place'],
                    'motif_echec' => $a['motif_echec'],
                    'note' => $a['note'],
                ];
            }
        }
    }
    $prepsParAffLieu = [];
    if ($rows !== []) {
        $affIds = array_map(static fn (array $row): string => (string) $row['id'], $rows);
        $marquesAff = implode(', ', array_fill(0, count($affIds), '?'));
        $stmtPrep = $pdo->prepare(
            "SELECT p.id, p.affectation_id, p.lieu_id, p.cagettes, p.prepare_le, u.nom AS prepare_par
             FROM preparations p
             LEFT JOIN utilisateurs u ON u.id = p.prepare_par AND u.entreprise_id = p.entreprise_id
             WHERE p.entreprise_id = ? AND p.date = ? AND p.statut = 'prepare' AND p.affectation_id IN ($marquesAff)"
        );
        $stmtPrep->execute([$entrepriseId, $aujourdhui, ...$affIds]);
        $preps = $stmtPrep->fetchAll(\PDO::FETCH_ASSOC);
        $lignesParPrep = [];
        if ($preps !== []) {
            $prepIds = array_map(static fn (array $p): string => (string) $p['id'], $preps);
            $marquesPrep = implode(', ', array_fill(0, count($prepIds), '?'));
            $stmtPl = $pdo->prepare(
                "SELECT preparation_id, produit_id, code_barres, libelle, quantite
                 FROM preparation_lignes
                 WHERE preparation_id IN ($marquesPrep)
                 ORDER BY position ASC"
            );
            $stmtPl->execute($prepIds);
            foreach ($stmtPl->fetchAll(\PDO::FETCH_ASSOC) as $pl) {
                $lignesParPrep[(string) $pl['preparation_id']][] = [
                    'produit_id' => $pl['produit_id'],
                    'code_barres' => $pl['code_barres'],
                    'libelle' => (string) $pl['libelle'],
                    'quantite' => (int) $pl['quantite'],
                ];
            }
        }
        foreach ($preps as $p) {
            $pid = (string) $p['id'];
            $prepsParAffLieu[(string) $p['affectation_id'] . '|' . (string) $p['lieu_id']] = [
                'lignes' => $lignesParPrep[$pid] ?? [],
                'cagettes' => $p['cagettes'] !== null ? (int) $p['cagettes'] : null,
                'prepare_par' => $p['prepare_par'] !== null ? (string) $p['prepare_par'] : null,
                'prepare_le' => $p['prepare_le'] !== null ? (string) $p['prepare_le'] : null,
            ];
        }
    }
    foreach ($rows as $row) {
        $lieuxOrdonnes = $lieuxParAffectation[(string) $row['id']] ?? [];
        // Tournée déjà démarrée ce jour-là pour cette affectation ?
        $tourneeLigne = $tourneeParAffectation[(string) $row['id']] ?? null;
        $result[] = [
            'affectation_id' => (string) $row['id'],
            'date' => (string) $row['date'],
            'tourtype_id' => (string) $row['tournee_type_id'],
            'tourtype_nom' => (string) $row['tournee_type_nom'],
            'tourtype_couleur' => isset($row['tournee_type_couleur']) && is_string($row['tournee_type_couleur']) && $row['tournee_type_couleur'] !== '' ? (string) $row['tournee_type_couleur'] : null,
            'depart_prevu' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
            'statut' => (string) $row['statut'],
            'ordre_modifie_par_chauffeur' => !empty($row['ordre_modifie_par_chauffeur']),
            'tournee_id' => $tourneeLigne !== null ? (string) $tourneeLigne['id'] : null,
            // V1.3.x : tournée terminée (verrouillée) ou rouverte par l'encadrement.
            'tournee_fin_reelle' => $tourneeLigne['fin_reelle'] ?? null,
            'tournee_rouverte_le' => $tourneeLigne['rouverte_le'] ?? null,
            // V1.3.x cycle de vie : statut stocké sur la tournée (seule source de vérité)
            // + indicateur « Incomplète » (clôture avec des points non réglés).
            'tournee_statut' => $tourneeLigne !== null ? (string) $tourneeLigne['statut'] : null,
            'tournee_incomplete' => $tourneeLigne !== null ? (int) $tourneeLigne['incomplete'] : 0,
            // Reprise sur un autre téléphone : départ réel et état des arrêts (tournée en cours seulement).
            'tournee_depart_reel' => $tourneeLigne['depart_reel'] ?? null,
            'tournee_arrets' => $tourneeLigne !== null ? ($arretsParTournee[(string) $tourneeLigne['id']] ?? null) : null,
            'places' => array_map(static function (array $lieu) use ($lieuPublic, $prepsParAffLieu, $row): array {
                $out = $lieuPublic($lieu);
                $out['preparation'] = $prepsParAffLieu[(string) $row['id'] . '|' . (string) $lieu['id']] ?? null;

                return $out;
            }, $lieuxOrdonnes),
        ];
    }
    Response::success(['today' => $aujourdhui, 'tours' => $result]);
});

// V1.3.2 : calendrier du chauffeur — SES affectations de la semaine avec arrêts ordonnés.
$router->register('planning.mine', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lundiDe, $plusJours, $lieuPublic): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $payload['date']) === 1
        ? (string) $payload['date']
        : date('Y-m-d');
    $lundi = $lundiDe($date);
    $dimanche = $plusJours($lundi, 6);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $colCouleur = \PrimeLogistics\Support\CouleursTournees::colonnePresente($pdo) ? 'tt.couleur' : 'NULL';
    $statement = $pdo->prepare(
        "SELECT a.id, a.date, a.tournee_type_id, a.depart_prevu, a.statut,
                a.ordre_chauffeur_json, a.ordre_modifie_par_chauffeur,
                tt.nom AS tournee_nom, {$colCouleur} AS tournee_couleur
         FROM affectations a
         JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.chauffeur_id = ? AND a.date BETWEEN ? AND ?
         ORDER BY a.date, a.depart_prevu"
    );
    $statement->execute([$entrepriseId, (string) $session['utilisateur']['id'], $lundi, $dimanche]);
    $rows = $statement->fetchAll(\PDO::FETCH_ASSOC);
    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $lieuxParAffectation = (new PointsAffectationRepository($pdo, $entrepriseId))->lieuxEffectifs($rows);
    $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
    $depot = is_array($entreprise) && $entreprise['depot_lat'] !== null && $entreprise['depot_lng'] !== null
        ? [
            'label' => (string) ($entreprise['depot_label'] ?? 'Dépôt'),
            'lat' => (float) $entreprise['depot_lat'],
            'lng' => (float) $entreprise['depot_lng'],
        ]
        : null;

    $affectations = [];
    foreach ($rows as $row) {
        $lieux = $lieuxParAffectation[(string) $row['id']] ?? [];
        $affectations[] = [
            'id' => (string) $row['id'],
            'date' => (string) $row['date'],
            'tourtype_id' => (string) $row['tournee_type_id'],
            'tournee_nom' => (string) $row['tournee_nom'],
            'tournee_couleur' => isset($row['tournee_couleur']) && is_string($row['tournee_couleur']) && $row['tournee_couleur'] !== '' ? (string) $row['tournee_couleur'] : null,
            'depart_prevu' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
            'statut' => (string) $row['statut'],
            'points' => count($lieux),
            'ordre_modifie_par_chauffeur' => !empty($row['ordre_modifie_par_chauffeur']),
            'places' => array_map($lieuPublic, $lieux),
        ];
    }
    Response::success(['lundi' => $lundi, 'depot' => $depot, 'affectations' => $affectations]);
});

// V1.3.2 : réorganisation d'une affectation future par son chauffeur (sans modifier la tournée type).
$router->register('affectations.reorder', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $affectationId = is_string($payload['affectation_id'] ?? null) ? trim((string) $payload['affectation_id']) : '';
    $rawIds = $payload['place_ids'] ?? null;
    if ($affectationId === '' || !is_array($rawIds) || $rawIds === []) {
        Response::error('INVALID_ORDER', 'Affectation ou ordre invalide.', 400);
    }
    $placeIds = [];
    foreach ($rawIds as $id) {
        if (!is_string($id) || $id === '' || in_array($id, $placeIds, true)) {
            Response::error('INVALID_ORDER', 'Liste des points invalide.', 400);
        }
        $placeIds[] = $id;
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $aff = $affectations->find($affectationId);
    if ($aff === null) {
        Response::error('AFFECTATION_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    if ((string) $aff['chauffeur_id'] !== (string) $session['utilisateur']['id']) {
        Response::error('FORBIDDEN', 'Vous ne pouvez modifier que vos propres tournées.', 403);
    }
    // Une tournée terminée est en lecture seule (contrôle serveur).
    if ((string) $aff['statut'] === 'terminee') {
        Response::error('TOUR_TERMINEE', 'Cette tournée est terminée.', 409);
    }
    if ((string) $aff['statut'] !== 'prevue') {
        Response::error('TOUR_ALREADY_STARTED', 'Impossible de réorganiser une tournée déjà démarrée ou terminée.', 400);
    }

    $lieux = (new PointsAffectationRepository($pdo, $entrepriseId))->lieuxEffectifs([$aff])[(string) $aff['id']] ?? [];
    $autorises = array_map(static fn (array $l): string => (string) $l['id'], $lieux);
    foreach ($placeIds as $pid) {
        if (!in_array($pid, $autorises, true)) {
            Response::error('INVALID_ORDER', 'Un point ne fait pas partie de cette tournée.', 400);
        }
    }

    $ok = $affectations->sauvegarderOrdreChauffeur($affectationId, (string) $session['utilisateur']['id'], $placeIds);
    if (!$ok) {
        Response::error('REORDER_FAILED', 'Enregistrement impossible.', 409);
    }

    Response::success([
        'saved' => true,
        'affectation_id' => $affectationId,
        'place_ids' => $placeIds,
    ]);
});

// V1.3.x : réinitialisation de l'ordre personnalisé du chauffeur (retour à l'ordre optimisé).
$router->register('affectations.reorder.reset', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $affectationId = is_string($payload['affectation_id'] ?? null) ? trim((string) $payload['affectation_id']) : '';
    if ($affectationId === '') {
        Response::error('INVALID_ORDER', 'Affectation invalide.', 400);
    }

    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $aff = $affectations->find($affectationId);
    if ($aff === null) {
        Response::error('AFFECTATION_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    if ((string) $aff['chauffeur_id'] !== (string) $session['utilisateur']['id']) {
        Response::error('FORBIDDEN', 'Vous ne pouvez modifier que vos propres tournées.', 403);
    }
    // Une tournée terminée est en lecture seule (contrôle serveur).
    if ((string) $aff['statut'] === 'terminee') {
        Response::error('TOUR_TERMINEE', 'Cette tournée est terminée.', 409);
    }
    if ((string) $aff['statut'] !== 'prevue') {
        Response::error('TOUR_ALREADY_STARTED', 'Impossible de modifier une tournée déjà démarrée ou terminée.', 400);
    }

    $affectations->reinitialiserOrdreChauffeur($affectationId, (string) $session['utilisateur']['id']);

    Response::success([
        'reset' => true,
        'affectation_id' => $affectationId,
    ]);
});

$router->register('tours.sync', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $events = is_array($payload['events'] ?? null) ? array_values($payload['events']) : [];
    if ($events === [] || count($events) > 200) {
        Response::error('INVALID_SYNC', 'Lot d’événements invalide.', 400);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $service = new SyncService(
        $pdo,
        $entrepriseId,
        new EvenementsRepository($pdo, $entrepriseId),
        new TourneesRepository($pdo, $entrepriseId),
        new ArretsRepository($pdo, $entrepriseId),
        new PausesRepository($pdo, $entrepriseId),
        new AffectationsRepository($pdo, $entrepriseId),
        new LieuxRepository($pdo, $entrepriseId),
        new DureesApprises($pdo, new LieuxRepository($pdo, $entrepriseId), $entrepriseId)
    );
    $results = [];
    $echecsRecus = [];
    foreach ($events as $event) {
        $id = is_array($event) ? (string) ($event['id'] ?? '') : '';
        try {
            $statut = $service->process(is_array($event) ? $event : [], (string) $session['utilisateur']['id']);
            $results[] = ['id' => $id, 'status' => $statut]
                + ($statut === 'refuse' && $service->dernierMotif !== null ? ['motif' => $service->dernierMotif] : []);
            // V1.7 : un départ postérieur à la fin du forfait est accepté, et noté au journal.
            if ($statut === 'recu' && is_array($event) && ($event['type'] ?? '') === 'depart'
                && \PrimeLogistics\Services\Forfaits\ForfaitService::statut($session['forfaitLigne'] ?? []) === 'lecture_seule'
            ) {
                try {
                    $pdo->prepare(
                        'INSERT INTO administration_journal (auteur_id, auteur_nom, action, entreprise_id, utilisateur_id)
                         VALUES (?, ?, ?, ?, ?)'
                    )->execute([
                        $session['utilisateur']['id'], $session['utilisateur']['nom'], 'depart_apres_fin',
                        $entrepriseId, $session['utilisateur']['id'],
                    ]);
                } catch (Throwable) {
                    // Le journal ne doit jamais faire échouer un envoi.
                }
            }
            if ($statut === 'recu' && is_array($event) && ($event['type'] ?? '') === 'echec') {
                $echecsRecus[] = $event;
            }
        } catch (Throwable $erreur) {
            // Audit QUA-03 : erreur passagère (base, verrou) ≠ refus définitif.
            // Rien n'a été enregistré (transaction) : le téléphone garde l'événement et réessaie.
            (new \PrimeLogistics\Support\Logger(__DIR__ . '/../../storage/logs'))->log('error', 'tours.sync : événement non appliqué', [
                'evenement' => $id,
                'type' => get_class($erreur),
                'message' => $erreur->getMessage(),
            ]);
            $results[] = ['id' => $id, 'status' => 'erreur'];
        }
    }
    // Perf : le cache des statistiques n'est effacé que si un événement reçu change des chiffres.
    $statsChangent = false;
    foreach ($events as $index => $event) {
        if (is_array($event) && ($results[$index]['status'] ?? '') === 'recu'
            && \PrimeLogistics\Services\Statistiques\CacheStatistiques::evenementInvalidant((string) ($event['type'] ?? ''))) {
            $statsChangent = true;
            break;
        }
    }
    if ($statsChangent) {
        \PrimeLogistics\Services\Statistiques\CacheStatistiques::invalider($entrepriseId);
    }
    $pushConfig = (array) Config::get('push', []);
    if ($echecsRecus !== [] && !empty($pushConfig['enabled'])) {
        try {
            $auteurId = (string) ($session['reel']['id'] ?? $session['utilisateur']['id']);
            $chauffeurNom = (string) ($session['utilisateur']['nom'] ?? 'Chauffeur');
            \PrimeLogistics\Services\WebPushService::planifier(static function () use ($pdo, $entrepriseId, $pushConfig, $auteurId, $chauffeurNom, $echecsRecus): void {
                $pushService = new WebPushService(
                    new PushAbonnementsRepository($pdo, $entrepriseId),
                    $pushConfig,
                    null,
                    new \PrimeLogistics\Support\Logger(__DIR__ . '/../../storage/logs')
                );
                foreach ($echecsRecus as $ev) {
                    $tourId = (string) ($ev['tourId'] ?? '');
                    $pointNom = (string) ($ev['data']['place']['nom'] ?? $ev['data']['place']['adresse'] ?? 'Point de livraison');
                    $motif = (string) ($ev['data']['motif'] ?? 'Échec');
                    $topic = 'echec-' . substr(preg_replace('/[^a-zA-Z0-9]/', '', (string) ($ev['id'] ?? '')), 0, 12);
                    $pushService->envoyerEncadrementEchec($auteurId, [
                        'id' => (string) ($ev['id'] ?? ''),
                        'title' => 'Échec de livraison',
                        'body' => sprintf('%s · %s · %s', $chauffeurNom, $pointNom, $motif),
                        'url' => '/?ecran=endirect' . ($tourId !== '' ? '&tournee=' . rawurlencode($tourId) : ''),
                        'tag' => $topic,
                        'topic' => $topic,
                    ]);
                }
            });
        } catch (Throwable $erreurPush) {
            (new \PrimeLogistics\Support\Logger(__DIR__ . '/../../storage/logs'))->log('error', 'tours.sync : échec planification push', [
                'type' => get_class($erreurPush),
                'message' => $erreurPush->getMessage(),
            ]);
        }
    }
    Response::success(['results' => $results]);
});

// V1.3.x : réouverture d'une tournée terminée (admin / dispatcher). Le chauffeur
// reprend là où il s'était arrêté ; les arrêts déjà faits restent faits.
$router->register('tours.reopen', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $tourId = is_string($payload['id'] ?? null) ? trim((string) $payload['id']) : '';
    if ($tourId === '') {
        Response::error('TOUR_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $tournees = new TourneesRepository($pdo, $entrepriseId);
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $tournee = $tournees->find($tourId);
    if ($tournee === null) {
        Response::error('TOUR_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    if ($tournee['fin_reelle'] === null) {
        Response::error('TOUR_NOT_FINISHED', 'Cette tournée n’est pas terminée.', 409);
    }
    $maintenant = (new DateTimeImmutable('now', new DateTimeZone((string) Config::get('app.timezone', 'Europe/Paris'))))->format('Y-m-d H:i:s');
    $affectation = $tournee['affectation_id'] !== null ? $affectations->find((string) $tournee['affectation_id']) : null;
    $statuts = new StatutTourneeService($pdo, $entrepriseId);
    Repository::enTransaction($pdo, static function () use ($tournees, $statuts, $tourId, $maintenant, $session): void {
        $tournees->setStatut($tourId, [
            'fin_reelle' => null,
            'rouverte_le' => $maintenant,
            'rouverte_par' => (string) ($session['reel']['id'] ?? $session['utilisateur']['id']),
        ]);
        // Statut unique : la réouverture (encadrement) autorise terminee → en_cours ;
        // l'affectation liée suit dans la même transaction (miroir du service).
        $statuts->changerStatut($tourId, StatutTourneeService::EN_COURS, [], true);
    });
    if ($tournee['chauffeur_id'] !== null) {
        $nom = (string) ($affectation['tournee_type_nom'] ?? $tournee['tournee_type_nom'] ?? 'Tournée');
        if ($affectation !== null && empty($affectation['tournee_type_nom'])) {
            $type = (new TourneesTypesRepository($pdo, $entrepriseId))->find((string) $affectation['tournee_type_id']);
            $nom = $type !== null ? (string) $type['nom'] : $nom;
        }
        (new NotificationsRepository($pdo, $entrepriseId))->creer(
            (string) $tournee['chauffeur_id'],
            'modifiee',
            $affectation !== null ? (string) $affectation['id'] : null,
            (string) $tournee['date'],
            sprintf('Tournée rouverte : %s · %s', $nom, NotificationService::formaterDate((string) $tournee['date']))
        );
    }
    Response::success(['reopened' => true, 'id' => $tourId]);
});
