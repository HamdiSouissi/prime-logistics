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
        $avecLieux = ['lieux' => $lieuxParTournee[(string) $row['tournee_type_id']] ?? []];
        // Tournée déjà démarrée ce jour-là pour cette affectation ?
        $tourneeId = $tourneeParAffectation[(string) $row['id']] ?? false;
        $result[] = [
            'affectation_id' => (string) $row['id'],
            'date' => (string) $row['date'],
            'tourtype_id' => (string) $row['tournee_type_id'],
            'tourtype_nom' => (string) $row['tournee_type_nom'],
            'depart_prevu' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
            'statut' => (string) $row['statut'],
            'tournee_id' => $tourneeId !== false ? (string) $tourneeId : null,
            'places' => array_map($lieuPublic, $avecLieux['lieux'] ?? []),
        ];
    }
    Response::success(['today' => $aujourdhui, 'tours' => $result]);
});

// V1.3.2 : calendrier du chauffeur — SES affectations de la semaine (lecture seule).
$router->register('planning.mine', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lundiDe, $plusJours): void {
    $session = $sessionOuRefusee(['chauffeur']);
    $payload = $request->json();
    $date = is_string($payload['date'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $payload['date']) === 1
        ? (string) $payload['date']
        : date('Y-m-d');
    $lundi = $lundiDe($date);
    $dimanche = $plusJours($lundi, 6);
    $pdo = $pdoDeSession($session);
    $statement = $pdo->prepare(
        'SELECT a.id, a.date, a.depart_prevu, a.statut, tt.nom AS tournee_nom,
                (SELECT COUNT(*) FROM tournees_types_lieux ttl
                 WHERE ttl.tournee_type_id = a.tournee_type_id AND ttl.archive = 0) AS points
         FROM affectations a
         JOIN tournees_types tt ON tt.id = a.tournee_type_id AND tt.entreprise_id = a.entreprise_id
         WHERE a.entreprise_id = ? AND a.chauffeur_id = ? AND a.date BETWEEN ? AND ?
         ORDER BY a.date, a.depart_prevu'
    );
    $statement->execute([(string) $session['entreprise_id'], (string) $session['utilisateur']['id'], $lundi, $dimanche]);
    $affectations = [];
    foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
        $affectations[] = [
            'id' => (string) $row['id'],
            'date' => (string) $row['date'],
            'tournee_nom' => (string) $row['tournee_nom'],
            'depart_prevu' => $row['depart_prevu'] !== null ? substr((string) $row['depart_prevu'], 0, 5) : null,
            'statut' => (string) $row['statut'],
            'points' => (int) $row['points'],
        ];
    }
    Response::success(['lundi' => $lundi, 'affectations' => $affectations]);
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
