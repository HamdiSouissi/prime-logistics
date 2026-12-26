<?php
declare(strict_types=1);

use PrimeLogistics\Services\Livraison\ConfigurationLivraison;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Config;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Http\Router;
use PrimeLogistics\Security\LoginThrottle;
use PrimeLogistics\Security\OriginGuard;
use PrimeLogistics\Security\RateLimiter;
use PrimeLogistics\Security\Roles;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Services\AuthService;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Services\AddressScanService;
use PrimeLogistics\Services\ScheduleFileService;
use PrimeLogistics\Services\AddressSearchService;
use PrimeLogistics\Services\AiServiceFactory;
use PrimeLogistics\Services\ExplicitAddressResolver;
use PrimeLogistics\Services\GeminiClient;
use PrimeLogistics\Services\LocalisationImportService;
use PrimeLogistics\Services\NominatimClient;
use PrimeLogistics\Services\PhotonClient;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\OptimizationService;
use PrimeLogistics\Services\Prediction\LegTimer;
use PrimeLogistics\Services\Prediction\PredictionService;
use PrimeLogistics\Services\TextSanitizer;
use PrimeLogistics\Services\TomTomClient;
use PrimeLogistics\Services\TrafficQuota;
use PrimeLogistics\Services\TrafficUnavailableException;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Services\UnreachableStopException;
use PrimeLogistics\Support\AiRequestJournal;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClient;
use PrimeLogistics\Support\HttpMultiClient;
use PrimeLogistics\Support\Logger;

/**
 * API — import, modèle et export de fichiers de tournées.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// V1.1 L6 : lecture d'un fichier de tournées (CSV ou XLSX), lignes normalisées ;
// la localisation (carnet puis IGN/Photon) reste côté téléphone, ligne par ligne.
$router->register('import', static function (Request $request): void {
    $payload = $request->json();
    $filename = is_string($payload['filename'] ?? null) ? basename($payload['filename']) : 'fichier.csv';
    $data = $payload['data'] ?? null;
    if (!is_string($data) || $data === '') {
        Response::error('INVALID_FILE', 'Choisissez un fichier Excel ou CSV.', 400);
    }
    $bytes = base64_decode($data, true);
    if ($bytes === false) {
        Response::error('INVALID_FILE', 'Fichier illisible.', 400);
    }
    if (strlen($bytes) > ScheduleFileService::MAX_BYTES) {
        Response::error('FILE_TOO_LARGE', 'Le fichier dépasse 2 Mo.', 413);
    }
    $service = new ScheduleFileService();
    try {
        $parsed = $service->parse($filename, $bytes, activiteEntreprise(), zonesEntreprise(), definitionActiviteEntreprise());
    } catch (RuntimeException $error) {
        Response::error('EXCEL_UNAVAILABLE', $error->getMessage(), 422);
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_IMPORT', $error->getMessage(), 400);
    }
    Response::success([
        'filename' => $filename,
        'count' => $parsed['count'],
        'rows' => $parsed['rows'],
    ]);
});

// V1.6.1 : recherche stricte des adresses du fichier, 10 lignes par appel.
$router->register('import.localiser', static function (Request $request): void {
    $payload = $request->json();
    $brutes = $payload['lignes'] ?? null;
    if (!is_array($brutes) || $brutes === [] || count($brutes) > LocalisationImportService::LOT_MAX) {
        Response::error('INVALID_LINES', 'Envoyez de 1 à 10 adresses à la fois.', 400);
    }
    $lignes = [];
    foreach (array_values($brutes) as $ligne) {
        $adresse = is_array($ligne) && is_string($ligne['adresse'] ?? null) ? mb_substr(trim($ligne['adresse']), 0, 200) : '';
        if (mb_strlen($adresse) < 3) {
            Response::error('INVALID_QUERY', 'Saisissez au moins 3 caractères.', 400);
        }
        // Coordonnées du fichier : gardées seulement si elles sont plausibles (France métropolitaine).
        $lat = filter_var($ligne['lat'] ?? null, FILTER_VALIDATE_FLOAT);
        $lng = filter_var($ligne['lng'] ?? null, FILTER_VALIDATE_FLOAT);
        $valides = $lat !== false && $lng !== false && $lat >= 35 && $lat <= 52 && $lng >= -6 && $lng <= 19;
        $lignes[] = [
            'cle' => mb_substr((string) (is_scalar($ligne['cle'] ?? null) ? $ligne['cle'] : ''), 0, 20),
            'adresse' => $adresse,
            'lat' => $valides ? (float) $lat : null,
            'lng' => $valides ? (float) $lng : null,
        ];
    }
    $service = new LocalisationImportService(
        new HttpMultiClient(),
        new HttpClient(),
        new FileCache(__DIR__ . '/../../storage/cache/localisation'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        [
            'ign' => (array) Config::get('ign', []),
            'photon' => (array) Config::get('photon', []),
            'nominatim' => (array) Config::get('nominatim', []),
            'search' => (array) Config::get('search', []),
        ]
    );
    Response::success(['lignes' => $service->localiser($lignes, !empty($payload['approfondie']))]);
});

// V1.1 L6 : modèle téléchargeable (CSV toujours ; XLSX si ZipArchive est actif).
$router->register('model', static function (Request $request): void {
    $format = $request->query('format') === 'xlsx' ? 'xlsx' : 'csv';
    $service = new ScheduleFileService();
    if ($format === 'xlsx') {
        try {
            $lignes = ScheduleFileService::modelRows(activiteEntreprise(), zonesEntreprise(), definitionActiviteEntreprise());
            // Palettes : la colonne « Code » doit être au format Texte.
            $code = array_search('Code', $lignes[0], true);
            $bytes = $service->buildXlsx($lignes, $code === false ? [] : [$code]);
        } catch (RuntimeException $error) {
            Response::error('EXCEL_UNAVAILABLE', $error->getMessage(), 422);
        }
        selfSendFile($bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'modele-tournees.xlsx');
    }
    selfSendFile($service->buildCsv(ScheduleFileService::modelRows(activiteEntreprise(), zonesEntreprise(), definitionActiviteEntreprise())), 'text/csv; charset=UTF-8', 'modele-tournees.csv');
});

// V1.1 L6 : export CSV/XLSX — les données viennent du téléphone, le serveur met en forme.
$router->register('export', static function (Request $request): void {
    $payload = $request->json();
    $format = ($payload['format'] ?? 'csv') === 'xlsx' ? 'xlsx' : 'csv';
    $table = $payload['table'] ?? null;
    if (!is_array($table) || count($table) < 1) {
        Response::error('INVALID_EXPORT', 'Rien à exporter.', 400);
    }
    if (count($table) > ScheduleFileService::MAX_ROWS + 1) {
        Response::error('INVALID_EXPORT', 'Trop de lignes à exporter.', 400);
    }
    // Audit SEC-15 : chaque ligne doit être une liste de valeurs simples (sinon TypeError → 500).
    $propre = [];
    foreach (array_values($table) as $row) {
        if (!is_array($row) || count($row) > 50) {
            Response::error('INVALID_EXPORT', 'Format d’export invalide.', 400);
        }
        $cellules = [];
        foreach (array_values($row) as $cell) {
            if ($cell !== null && !is_scalar($cell)) {
                Response::error('INVALID_EXPORT', 'Format d’export invalide.', 400);
            }
            $cellules[] = mb_substr((string) ($cell ?? ''), 0, 2000);
        }
        $propre[] = $cellules;
    }
    $table = $propre;
    $service = new ScheduleFileService();
    if ($format === 'xlsx') {
        try {
            $bytes = $service->buildXlsx($table);
        } catch (RuntimeException $error) {
            Response::error('EXCEL_UNAVAILABLE', $error->getMessage(), 422);
        }
        selfSendFile($bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', (string) ($payload['filename'] ?? 'export.xlsx'));
    }
    selfSendFile($service->buildCsv($table), 'text/csv; charset=UTF-8', (string) ($payload['filename'] ?? 'export.csv'));
});

/** V1.7.0.1 : activité de l'entreprise connectée (null sans compte). */
function activiteEntreprise(): ?string
{
    global $sessionCourante;
    if (!is_array($sessionCourante) || empty($sessionCourante['entreprise_id'])) {
        return null;
    }
    $repo = new EntreprisesRepository(Database::get(Config::all()), (string) $sessionCourante['entreprise_id']);
    $activite = $repo->find()['activite'] ?? null;

    return is_string($activite) && $activite !== '' ? $activite : null;
}

/** V1.7.0.6 : définition complète de l'activité de l'entreprise connectée. @return array<string, mixed> */
function definitionActiviteEntreprise(): array
{
    global $sessionCourante;
    $activite = activiteEntreprise();
    if (!is_array($sessionCourante) || empty($sessionCourante['entreprise_id'])) {
        return ConfigurationLivraison::definition($activite);
    }

    return ConfigurationLivraison::definitionPour(Database::get(Config::all()), (string) $sessionCourante['entreprise_id'], $activite);
}

/** V1.7.0.3 — Zones de température réglées par l'entreprise (vide sans activité à zones). @return list<array<string, mixed>> */
function zonesEntreprise(): array
{
    global $sessionCourante;
    $definition = definitionActiviteEntreprise();
    if (empty($definition['modules']['signalements']) || !is_array($sessionCourante) || empty($sessionCourante['entreprise_id'])) {
        return [];
    }

    return ConfigurationLivraison::zones(new LivraisonsRepository(Database::get(Config::all()), (string) $sessionCourante['entreprise_id']), $definition);
}

/** Envoie un fichier en téléchargement et arrête la requête (réponse non JSON). */
function selfSendFile(string $bytes, string $contentType, string $filename): void
{
    header('Content-Type: ' . $contentType);
    header('Content-Length: ' . strlen($bytes));
    header('Content-Disposition: attachment; filename="' . preg_replace('/[^A-Za-z0-9._-]/', '-', $filename) . '"');
    echo $bytes;
    exit;
}
