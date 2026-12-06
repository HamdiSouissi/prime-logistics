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
use PrimeLogistics\Repositories\PausesRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\SessionsRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\TourneesTypesRepository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\DureesApprises;
use PrimeLogistics\Services\RepartitionService;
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
    $affectations = new AffectationsRepository($pdo, $entrepriseId);
    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $tournees = new TourneesRepository($pdo, $entrepriseId);
    $arrets = new ArretsRepository($pdo, $entrepriseId);
    $aujourdhui = date('Y-m-d');
    $result = [];
    $rows = $affectations->deuxJours((string) $session['utilisateur']['id'], $aujourdhui);
    // Audit PERF-03 : lieux et tournées démarrées chargés en une requête chacun.
    $lieuxParTournee = $tourtypes->lieuxParTournees(array_map(static fn (array $row): string => (string) $row['tournee_type_id'], $rows));
    $tourneeParAffectation = [];
    if ($rows !== []) {
        $marques = implode(', ', array_fill(0, count($rows), '?'));
        $tournee = $pdo->prepare(
            "SELECT affectation_id, id FROM tournees WHERE entreprise_id = ? AND affectation_id IN ($marques) ORDER BY cree_le ASC"
        );
        $tournee->execute([$entrepriseId, ...array_map(static fn (array $row): string => (string) $row['id'], $rows)]);
        foreach ($tournee->fetchAll(\PDO::FETCH_ASSOC) as $ligne) {
            $tourneeParAffectation[(string) $ligne['affectation_id']] = (string) $ligne['id']; // la plus récente l'emporte
        }
    }
    foreach ($rows as $row) {
        $lieuxBruts = $lieuxParTournee[(string) $row['tournee_type_id']] ?? [];
        $lieuxOrdonnes = AffectationsRepository::appliquerOrdreChauffeur(
            $lieuxBruts,
            isset($row['ordre_chauffeur_json']) ? (string) $row['ordre_chauffeur_json'] : null
        );
        // Tournée déjà démarrée ce jour-là pour cette affectation ?
        $tourneeId = $tourneeParAffectation[(string) $row['id']] ?? false;
        $result[] = [
            'affectation_id' => (string) $row['id'],
            'date' => (string) $row['date'],
            'tourtype_id' => (string) $row['tournee_type_id'],
            'tourtype_nom' => (string) $row['tournee_type_nom'],
            'depart_prevu' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
            'statut' => (string) $row['statut'],
            'ordre_modifie_par_chauffeur' => !empty($row['ordre_modifie_par_chauffeur']),
            'tournee_id' => $tourneeId !== false ? (string) $tourneeId : null,
            'places' => array_map($lieuPublic, $lieuxOrdonnes),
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
    $statement = $pdo->prepare(
        'SELECT a.id, a.date, a.tournee_type_id, a.depart_prevu, a.statut,
                a.ordre_chauffeur_json, a.ordre_modifie_par_chauffeur,
                tt.nom AS tournee_nom
         FROM affectations a
         JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.chauffeur_id = ? AND a.date BETWEEN ? AND ?
         ORDER BY a.date, a.depart_prevu'
    );
    $statement->execute([$entrepriseId, (string) $session['utilisateur']['id'], $lundi, $dimanche]);
    $rows = $statement->fetchAll(\PDO::FETCH_ASSOC);
    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $lieuxParTournee = $tourtypes->lieuxParTournees(array_map(
        static fn (array $r): string => (string) $r['tournee_type_id'],
        $rows
    ));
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
        $lieux = AffectationsRepository::appliquerOrdreChauffeur(
            $lieuxParTournee[(string) $row['tournee_type_id']] ?? [],
            isset($row['ordre_chauffeur_json']) ? (string) $row['ordre_chauffeur_json'] : null
        );
        $affectations[] = [
            'id' => (string) $row['id'],
            'date' => (string) $row['date'],
            'tourtype_id' => (string) $row['tournee_type_id'],
            'tournee_nom' => (string) $row['tournee_nom'],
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
    if ((string) $aff['statut'] !== 'prevue') {
        Response::error('TOUR_ALREADY_STARTED', 'Impossible de réorganiser une tournée déjà démarrée ou terminée.', 400);
    }

    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $lieux = $tourtypes->lieuxParTournees([(string) $aff['tournee_type_id']])[(string) $aff['tournee_type_id']] ?? [];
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
    foreach ($events as $event) {
        $id = is_array($event) ? (string) ($event['id'] ?? '') : '';
        try {
            $results[] = ['id' => $id, 'status' => $service->process(is_array($event) ? $event : [], (string) $session['utilisateur']['id'])];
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
    Response::success(['results' => $results]);
});
