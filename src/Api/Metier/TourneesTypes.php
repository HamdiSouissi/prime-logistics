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
use PrimeLogistics\Services\RepartitionService;
use PrimeLogistics\Services\SyncService;
use PrimeLogistics\Services\TourTypeStatsService;
use PrimeLogistics\Services\TspSolver;

/**
 * API métier — tournées types.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

$router->register('tourtypes.list', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic): void {
    $session = $sessionOuRefusee();
    $tourtypes = new TourneesTypesRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $list = [];
    $rows = $tourtypes->list();
    // Audit PERF-03 : 2 requêtes au total au lieu de 1 + 2N.
    $lieuxParTournee = $tourtypes->lieuxParTournees(array_map(static fn (array $row): string => (string) $row['id'], $rows));
    foreach ($rows as $row) {
        $list[] = [
            'id' => (string) $row['id'],
            'nom' => (string) $row['nom'],
            'couleur' => isset($row['couleur']) && is_string($row['couleur']) && $row['couleur'] !== '' ? (string) $row['couleur'] : null,
            'places' => array_map($lieuPublic, $lieuxParTournee[(string) $row['id']] ?? []),
        ];
    }
    Response::success(['tourtypes' => $list]);
});

$router->register('tourtypes.get', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? trim((string) $payload['id']) : '';
    if ($id === '') {
        Response::error('TOURTYPE_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    $tourtypes = new TourneesTypesRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $row = $tourtypes->findAvecLieux($id);
    if ($row === null) {
        Response::error('TOURTYPE_NOT_FOUND', 'Tournée introuvable.', 404);
    }
    Response::success([
        'tourtype' => [
            'id' => (string) $row['id'],
            'nom' => (string) $row['nom'],
            'couleur' => isset($row['couleur']) && is_string($row['couleur']) && $row['couleur'] !== '' ? (string) $row['couleur'] : null,
            'ponctuelle' => !empty($row['ponctuelle']),
            'places' => array_map($lieuPublic, $row['lieux'] ?? []),
        ],
    ]);
});

$router->register('tourtypes.stats', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $service = new TourTypeStatsService($pdoDeSession($session));
    Response::success(['stats' => $service->calculer((string) $session['entreprise_id'])]);
});

$router->register('tourtypes.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic, $contactDe): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $raw = $payload['tourtype'] ?? null;
    $nom = is_string($raw['nom'] ?? null) ? trim((string) $raw['nom']) : '';
    if (!is_array($raw) || $nom === '') {
        Response::error('INVALID_TOURTYPE', 'La tournée type doit avoir un nom.', 400);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $lieux = new LieuxRepository($pdo, $entrepriseId);
    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $id = is_string($raw['id'] ?? null) ? (string) $raw['id'] : Repository::uuid();
    $avantSauvegarde = $tourtypes->findAvecLieux($id);
    $idsAvant = array_map(
        static fn (array $l): string => (string) ($l['id'] ?? ''),
        $avantSauvegarde['lieux'] ?? []
    );
    // Audit ARC-01 : création/renommage, lieux et ordre enregistrés d'un seul bloc.
    $pdo->beginTransaction();
    try {
    // V1.7 : limites du forfait (points créés et arrêts), sous verrou.
    $ligneForfait = Limites::verrou($pdo, $entrepriseId);
    $pointsAvant = Limites::nombrePoints($pdo, $entrepriseId);
    $arretsAvant = Limites::arretsTourneeType($pdo, $id);
    if ($tourtypes->find($id) === null) {
        // Audit SEC-13 : UUID déjà pris ailleurs → nouvel identifiant, sans le révéler.
        if (Repository::uuidPris($pdo, 'tournees_types', $id)) {
            $id = Repository::uuid();
        }
        $tourtypes->create($id, $nom);
    } else {
        $tourtypes->rename($id, $nom);
    }
    $ordre = [];
    foreach (is_array($raw['places'] ?? null) ? array_values($raw['places']) : [] as $index => $place) {
        if (!is_array($place)) {
            continue;
        }
        $placeId = is_string($place['id'] ?? null) ? (string) $place['id'] : null;
        $existingPlace = $placeId !== null ? $lieux->find($placeId) : null;
        if ($existingPlace !== null && !empty($existingPlace['archive'])) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            Response::error('PLACE_ARCHIVED', 'Impossible d’ajouter un point archivé à une tournée.', 409);
        }
        if ($placeId === null || $existingPlace === null) {
            // Lieu envoyé sans identifiant serveur : création ou rapprochement 50 m.
            try {
                $contact = $contactDe($place);
            } catch (InvalidArgumentException $error) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                Response::error('INVALID_PLACE', $error->getMessage(), 400);
            }
            $nomLieu = trim((string) ($place['nom'] ?? ''));
            if ($nomLieu === '') {
                $nomLieu = trim((string) ($place['adresse'] ?? '')) ?: 'Point';
            }
            $placeId = $lieux->save([
                'id' => $placeId,
                'nom' => mb_substr($nomLieu, 0, 60),
                ...$contact,
                'adresse' => $place['adresse'] ?? null,
                'lat' => (float) ($place['lat'] ?? 0),
                'lng' => (float) ($place['lng'] ?? 0),
                'type' => (($place['type'] ?? null) === 'boutique') ? 'boutique' : 'magasin',
                'enseigne' => $place['enseigne'] ?? null,
                'creneau_debut' => $place['creneau_debut'] ?? null,
                'creneau_fin' => $place['creneau_fin'] ?? null,
            ]);
        }
        $ordre[] = ['id' => $placeId, 'archive' => !empty($place['archive'])];
    }
    $tourtypes->replaceLieux($id, $ordre);
    $ajoutes = Limites::nombrePoints($pdo, $entrepriseId) - $pointsAvant;
    Limites::verifierPoints($pdo, $entrepriseId, $ligneForfait, $ajoutes, false, $pointsAvant);
    Limites::verifierAjoutArrets($ligneForfait, $arretsAvant, Limites::arretsTourneeType($pdo, $id));
    $pdo->commit();
    } catch (\Throwable $erreur) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $erreur;
    }
    $avecLieux = $tourtypes->findAvecLieux($id);
    $idsApres = array_map(
        static fn (array $l): string => (string) ($l['id'] ?? ''),
        $avecLieux['lieux'] ?? []
    );
    if ($avantSauvegarde !== null && $idsAvant !== $idsApres) {
        try {
            $affStmt = $pdo->prepare(
                "SELECT id, chauffeur_id, date FROM affectations
                 WHERE entreprise_id = ? AND tournee_type_id = ? AND statut = 'prevue' AND date >= CURDATE()"
            );
            $affStmt->execute([$entrepriseId, $id]);
            $notifService = new NotificationService(new NotificationsRepository($pdo, $entrepriseId));
            foreach ($affStmt->fetchAll(\PDO::FETCH_ASSOC) as $aff) {
                $notifService->notifier(
                    (string) $aff['chauffeur_id'],
                    'modifiee',
                    (string) $aff['id'],
                    (string) $aff['date'],
                    $nom
                );
            }
        } catch (\Throwable $e) {
            (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'tourtypes.save : échec notification post-commit', [
                'type' => get_class($e),
                'message' => $e->getMessage(),
            ]);
        }
    }
    Response::success([
        'tourtype' => [
            'id' => $id,
            'nom' => $nom,
            'couleur' => isset($avecLieux['couleur']) && is_string($avecLieux['couleur']) && $avecLieux['couleur'] !== '' ? (string) $avecLieux['couleur'] : null,
            'ponctuelle' => !empty($avecLieux['ponctuelle']),
            'places' => array_map($lieuPublic, $avecLieux['lieux'] ?? []),
        ],
    ]);
});

$router->register('tourtypes.move_places', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $to = is_string($payload['to'] ?? null) ? trim((string) $payload['to']) : '';
    $rawPlaces = $payload['places'] ?? null;
    if ($to === '' || !is_array($rawPlaces) || $rawPlaces === []) {
        Response::error('INVALID_PAYLOAD', 'Indiquez la tournée cible et au moins un point.', 400);
    }
    $placeIds = [];
    foreach ($rawPlaces as $pid) {
        if (is_string($pid) && trim($pid) !== '') {
            $placeIds[] = trim($pid);
        }
    }
    if ($placeIds === []) {
        Response::error('INVALID_PAYLOAD', 'Indiquez au moins un identifiant de point valide.', 400);
    }
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $lieux = new LieuxRepository($pdo, $entrepriseId);
    if ($lieux->findArchivesParmi($placeIds) !== []) {
        Response::error('PLACE_ARCHIVED', 'Impossible d’ajouter un point archivé à une tournée.', 409);
    }
    $tourtypes = new TourneesTypesRepository($pdo, $entrepriseId);
    $cible = $tourtypes->find($to);
    if ($cible === null) {
        Response::error('TOURTYPE_NOT_FOUND', 'Tournée type inconnue.', 404);
    }
    $result = $tourtypes->movePlaces($to, $placeIds);
    try {
        $notifService = new NotificationService(new NotificationsRepository($pdo, $entrepriseId));
        $notifierType = static function (string $ttId, string $ttNom) use ($pdo, $entrepriseId, $notifService): void {
            $stmt = $pdo->prepare(
                "SELECT id, chauffeur_id, date FROM affectations
                 WHERE entreprise_id = ? AND tournee_type_id = ? AND statut = 'prevue' AND date >= CURDATE()"
            );
            $stmt->execute([$entrepriseId, $ttId]);
            foreach ($stmt->fetchAll(\PDO::FETCH_ASSOC) as $aff) {
                $notifService->notifier((string) $aff['chauffeur_id'], 'modifiee', (string) $aff['id'], (string) $aff['date'], $ttNom);
            }
        };
        $notifierType($to, (string) ($cible['nom'] ?? 'Tournée'));
        foreach ($result['removed_from'] as $removed) {
            if ($removed['future_dates'] !== []) {
                $notifierType((string) $removed['id'], (string) $removed['nom']);
            }
        }
    } catch (\Throwable $e) {
        (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'tourtypes.move_places : échec notification post-commit', [
            'type' => get_class($e),
            'message' => $e->getMessage(),
        ]);
    }
    $joursFr = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    $warnings = [];
    foreach ($result['removed_from'] as $removed) {
        if ($removed['future_dates'] === []) {
            continue;
        }
        $ts = strtotime((string) $removed['future_dates'][0]);
        $jour = $ts !== false ? $joursFr[(int) date('w', $ts)] : (string) $removed['future_dates'][0];
        $count = (int) $removed['count'];
        $warnings[] = sprintf(
            '%s : %d %s retiré%s, déjà au planning de %s',
            (string) $removed['nom'],
            $count,
            $count > 1 ? 'points' : 'point',
            $count > 1 ? 's' : '',
            $jour
        );
    }
    Response::success([
        'tourtype' => [
            'id' => (string) $result['tourtype']['id'],
            'nom' => (string) $result['tourtype']['nom'],
            'couleur' => isset($result['tourtype']['couleur']) && is_string($result['tourtype']['couleur']) && $result['tourtype']['couleur'] !== '' ? (string) $result['tourtype']['couleur'] : null,
            'places' => array_map($lieuPublic, $result['tourtype']['lieux'] ?? []),
        ],
        'added_count' => $result['added_count'],
        'removed_from' => $result['removed_from'],
        'warnings' => $warnings,
    ]);
});

$router->register('tourtypes.delete', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    $tourtypes = new TourneesTypesRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    if ($tourtypes->find($id) === null) {
        Response::error('TOURTYPE_NOT_FOUND', 'Tournée type inconnue.', 404);
    }
    if ($tourtypes->affectationsFutures($id) > 0) {
        Response::error('TOURTYPE_PLANNED', 'Cette tournée est prévue au planning. Retirez-la d’abord du planning.', 409);
    }
    $tourtypes->delete($id);
    Response::success(['deleted' => true]);
});
