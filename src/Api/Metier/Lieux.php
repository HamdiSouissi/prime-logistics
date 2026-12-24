<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Services\Forfaits\ForfaitService;
use PrimeLogistics\Services\Forfaits\Limites;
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
 * API métier — lieux (carnet de points de l’entreprise).
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// ---------------------------------------------------------------- lieux ---

$router->register('places.list', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic): void {
    $session = $sessionOuRefusee();
    $lieux = new LieuxRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    Response::success(['places' => array_map($lieuPublic, $lieux->list())]);
});

$router->register('places.save', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic, $contactDe): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $raw = $payload['place'] ?? null;
    if (!is_array($raw) || !is_string($raw['nom'] ?? null) || trim((string) $raw['nom']) === '') {
        Response::error('INVALID_PLACE', 'Le lieu doit avoir un nom.', 400);
    }
    try {
        $nom = Validator::text($raw['nom'], 'Le nom', 60);
        $lat = Validator::latitude($raw['lat'] ?? null, 'Latitude');
        $lng = Validator::longitude($raw['lng'] ?? null, 'Longitude');
        $contact = $contactDe($raw);
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_PLACE', $error->getMessage(), 400);
    }
    $lieux = new LieuxRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $requestedId = is_string($raw['id'] ?? null) ? $raw['id'] : null;
    if ($requestedId !== null && $requestedId !== '') {
        $existing = $lieux->find($requestedId);
        if ($existing !== null && !empty($existing['archive'])) {
            Response::error('PLACE_ARCHIVED', 'Impossible de modifier un point archivé. Réactivez-le d’abord.', 409);
        }
    }
    $numeroRaw = is_string($raw['numero'] ?? null) ? mb_substr(trim((string) $raw['numero']), 0, 30) : '';
    // V1.7 : un nouveau point respecte la limite du forfait (verrou et écriture ensemble).
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    $nouveau = $requestedId === null || $requestedId === '' || $lieux->find($requestedId) === null;
    $champs = [
        'id' => $requestedId,
        'nom' => $nom,
        'numero' => $numeroRaw !== '' ? $numeroRaw : null,
        ...$contact,
        'adresse' => is_string($raw['adresse'] ?? null) ? trim((string) $raw['adresse']) : null,
        'lat' => $lat,
        'lng' => $lng,
        'type' => (($raw['type'] ?? null) === 'boutique') ? 'boutique' : 'magasin',
        'enseigne' => is_string($raw['enseigne'] ?? null) ? $raw['enseigne'] : null,
        'creneau_debut' => is_string($raw['creneau_debut'] ?? null) ? $raw['creneau_debut'] : null,
        'creneau_fin' => is_string($raw['creneau_fin'] ?? null) ? $raw['creneau_fin'] : null,
        'favori' => !empty($raw['favori']),
    ];
    $id = Limites::sousVerrou($pdo, $entrepriseId, static function (array $ligne) use ($pdo, $entrepriseId, $lieux, $champs, $nouveau): string {
        if ($nouveau) {
            Limites::verifierPoints($pdo, $entrepriseId, $ligne, 1);
        }

        return $lieux->save($champs);
    });
    $saved = $lieux->find($id);
    Response::success(['place' => $saved === null ? null : $lieuPublic($saved)]);
});

$router->register('places.usage', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? trim((string) $payload['id']) : '';
    if ($id === '') {
        Response::error('INVALID_PLACE', 'Lieu inconnu.', 400);
    }
    $lieux = new LieuxRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $lieu = $lieux->find($id);
    if ($lieu === null) {
        Response::error('PLACE_NOT_FOUND', 'Lieu inconnu.', 404);
    }
    $estArchive = !empty($lieu['archive']);
    $tourtypes = $lieux->tourneesTypesPourLieu($id, $estArchive);
    Response::success([
        'id' => $id,
        'archive' => $estArchive,
        'tourtypes' => array_map(static fn (array $r): array => [
            'id' => (string) $r['id'],
            'nom' => (string) $r['nom'],
            'position' => (int) $r['position'],
        ], $tourtypes),
    ]);
});

$router->register('places.archive', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession, $lieuPublic): void {
    $session = $sessionOuRefusee();
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? (string) $payload['id'] : '';
    if ($id === '') {
        Response::error('INVALID_PLACE', 'Lieu inconnu.', 400);
    }
    $lieux = new LieuxRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    if ($lieux->find($id) === null) {
        Response::error('PLACE_NOT_FOUND', 'Lieu inconnu.', 404);
    }
    $archive = !array_key_exists('archive', $payload) || !empty($payload['archive']);
    $restoreTourtypes = !$archive && !empty($payload['restore_tourtypes']);
    $pdo = $pdoDeSession($session);
    $entrepriseId = (string) $session['entreprise_id'];
    // V1.7 : réactiver un point compte comme en ajouter un.
    if (!$archive && !empty($lieux->find($id)['archive'])) {
        Limites::sousVerrou($pdo, $entrepriseId, static function (array $ligne) use ($pdo, $entrepriseId): void {
            Limites::verifierPoints($pdo, $entrepriseId, $ligne, 1);
        });
    }
    $lieux->archive($id, $archive, $restoreTourtypes);
    $updated = $lieux->find($id);
    Response::success([
        'archived' => $archive,
        'restored_tourtypes' => $restoreTourtypes,
        'place' => $updated === null ? null : $lieuPublic($updated),
    ]);
});

// Change le type d'une sélection de points (action « Changer le type »).
$router->register('places.type', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $type = is_string($payload['type'] ?? null) ? (string) $payload['type'] : '';
    $ids = is_array($payload['ids'] ?? null)
        ? array_values(array_unique(array_filter($payload['ids'], static fn ($id): bool => is_string($id) && $id !== '')))
        : [];
    if (!in_array($type, ['magasin', 'boutique'], true) || $ids === [] || count($ids) > 1000) {
        Response::error('INVALID_PLACE', 'Sélection de points invalide.', 400);
    }
    $lieux = new LieuxRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $lieux->changerType($ids, $type);
    Response::success(['type' => $type, 'ids' => $ids]);
});

$router->register('places.delete', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee(['admin', 'dispatcher']);
    $payload = $request->json();
    $id = is_string($payload['id'] ?? null) ? trim((string) $payload['id']) : '';
    if ($id === '') {
        Response::error('INVALID_PLACE', 'Lieu inconnu.', 400);
    }
    $lieux = new LieuxRepository($pdoDeSession($session), (string) $session['entreprise_id']);
    $lieu = $lieux->find($id);
    if ($lieu === null) {
        Response::error('PLACE_NOT_FOUND', 'Lieu inconnu.', 404);
    }
    if (empty($lieu['archive'])) {
        Response::error('PLACE_NOT_ARCHIVED', 'Archivez le point avant de le supprimer', 409);
    }
    $lieux->deleteDefinitif($id);
    Response::success(['deleted' => true, 'id' => $id]);
});
