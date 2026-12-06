<?php
declare(strict_types=1);

use PrimeLogistics\Config;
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
 * API — géocodage, autocomplétion, recherche et scan d’adresse.
 * Inclus par public/api/index.php (même portée : $router, $request, $buildAuth,
 * $buildRouting et les fonctions de garde sont disponibles). Audit ARC-02 :
 * routes regroupées par domaine, sans framework ; jamais servi par le web (src/).
 */

// Géocodage réel : les contrôles d'origine et de quota s'appliquent avant ce gestionnaire.
$router->register('geocode', static function (Request $request): void {
    $payload = $request->json();

    try {
        $query = Validator::text($payload['query'] ?? null, 'Adresse', 200, 3);
    } catch (InvalidArgumentException) {
        Response::error('INVALID_QUERY', 'Saisissez une adresse d’au moins 3 caractères.', 400);
    }

    $depot = null;
    if (isset($payload['depot']) && is_array($payload['depot'])) {
        try {
            $depot = [
                'lat' => Validator::latitude($payload['depot']['lat'] ?? null, 'Latitude du dépôt'),
                'lng' => Validator::longitude($payload['depot']['lng'] ?? null, 'Longitude du dépôt'),
            ];
        } catch (InvalidArgumentException) {
            Response::error('INVALID_DEPOT', 'La position du dépôt est invalide.', 400);
        }
    }

    $client = new NominatimClient(
        new HttpClient(),
        new FileCache(__DIR__ . '/../../storage/cache/geocode'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        (array) Config::get('nominatim', [])
    );

    try {
        $result = $client->search($query, $depot);
    } catch (RuntimeException) {
        Response::error(
            'GEOCODE_UNAVAILABLE',
            'Le service de géocodage est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    if (count($result['results']) === 0) {
        Response::error(
            'ADDRESS_NOT_FOUND',
            'Adresse introuvable. Ajoutez le code postal ou la ville, puis réessayez.',
            404
        );
    }

    Response::success([
        'results' => $result['results'],
        'cached' => $result['cached'],
        'count' => count($result['results']),
    ]);
});

// Géocodage inverse : transforme la position du téléphone en adresse de dépôt.
$router->register('reverse-geocode', static function (Request $request): void {
    $payload = $request->json();

    try {
        $lat = Validator::latitude($payload['lat'] ?? null, 'Latitude');
        $lng = Validator::longitude($payload['lng'] ?? null, 'Longitude');
    } catch (InvalidArgumentException) {
        Response::error('INVALID_POSITION', 'La position transmise est invalide.', 400);
    }

    $client = new NominatimClient(
        new HttpClient(),
        new FileCache(__DIR__ . '/../../storage/cache/geocode'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        (array) Config::get('nominatim', [])
    );

    try {
        $place = $client->reverse($lat, $lng);
    } catch (RuntimeException) {
        Response::error(
            'REVERSE_UNAVAILABLE',
            'Le service de géocodage est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    if ($place === null) {
        Response::error('ADDRESS_NOT_FOUND', 'Aucune adresse ne correspond à cette position.', 404);
    }

    Response::success($place);
});

// Autocomplétion pendant la frappe : Photon derrière le proxy, jamais Nominatim.
$router->register('autocomplete', static function (Request $request): void {
    $payload = $request->json();

    try {
        $query = Validator::text($payload['query'] ?? null, 'Adresse', 200, 3);
    } catch (InvalidArgumentException) {
        Response::error('INVALID_QUERY', 'Saisissez au moins 3 caractères.', 400);
    }

    $depot = null;
    if (isset($payload['depot']) && is_array($payload['depot'])) {
        try {
            $depot = [
                'lat' => Validator::latitude($payload['depot']['lat'] ?? null, 'Latitude du dépôt'),
                'lng' => Validator::longitude($payload['depot']['lng'] ?? null, 'Longitude du dépôt'),
            ];
        } catch (InvalidArgumentException) {
            Response::error('INVALID_DEPOT', 'La position du dépôt est invalide.', 400);
        }
    }

    $client = new PhotonClient(
        new HttpClient(),
        new FileCache(__DIR__ . '/../../storage/cache/autocomplete'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        (array) Config::get('photon', [])
    );

    try {
        $result = $client->search($query, $depot);
    } catch (RuntimeException) {
        Response::error(
            'AUTOCOMPLETE_UNAVAILABLE',
            'Les suggestions sont momentanément indisponibles. La saisie libre reste possible.',
            503
        );
    }

    Response::success([
        'results' => $result['results'],
        'cached' => $result['cached'],
        'count' => count($result['results']),
    ]);
});

// Recherche fusionnée IGN + Photon : le carnet local est interrogé côté téléphone avant cet appel.
$router->register('search_addresses', static function (Request $request): void {
    $payload = $request->json();

    try {
        $query = Validator::text($payload['query'] ?? null, 'Adresse', 200, 3);
    } catch (InvalidArgumentException) {
        Response::error('INVALID_QUERY', 'Saisissez au moins 3 caractères.', 400);
    }

    $depot = null;
    if (isset($payload['depot']) && is_array($payload['depot'])) {
        try {
            $depot = [
                'lat' => Validator::latitude($payload['depot']['lat'] ?? null, 'Latitude du dépôt'),
                'lng' => Validator::longitude($payload['depot']['lng'] ?? null, 'Longitude du dépôt'),
            ];
        } catch (InvalidArgumentException) {
            Response::error('INVALID_DEPOT', 'La position du dépôt est invalide.', 400);
        }
    }

    $service = new AddressSearchService(
        new HttpMultiClient(),
        new FileCache(__DIR__ . '/../../storage/cache/search'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        [
            'ign' => (array) Config::get('ign', []),
            'photon' => (array) Config::get('photon', []),
            'search' => (array) Config::get('search', []),
        ]
    );

    try {
        $result = $service->search($query, $depot);
    } catch (RuntimeException) {
        Response::error(
            'SEARCH_UNAVAILABLE',
            'Les suggestions sont momentanément indisponibles. La saisie libre reste possible.',
            503
        );
    }

    Response::success([
        'results' => $result['results'],
        'cached' => $result['cached'],
        'count' => count($result['results']),
    ]);
});

// Validation explicite (Entrée ou « Utiliser « … » ») : Photon d'abord, Nominatim seulement en secours.
$router->register('resolve_address', static function (Request $request): void {
    $payload = $request->json();

    try {
        $query = Validator::text($payload['query'] ?? null, 'Adresse', 200, 3);
    } catch (InvalidArgumentException) {
        Response::error('INVALID_QUERY', 'Saisissez au moins 3 caractères.', 400);
    }

    $depot = null;
    if (isset($payload['depot']) && is_array($payload['depot'])) {
        try {
            $depot = [
                'lat' => Validator::latitude($payload['depot']['lat'] ?? null, 'Latitude du dépôt'),
                'lng' => Validator::longitude($payload['depot']['lng'] ?? null, 'Longitude du dépôt'),
            ];
        } catch (InvalidArgumentException) {
            Response::error('INVALID_DEPOT', 'La position du dépôt est invalide.', 400);
        }
    }

    $resolver = new ExplicitAddressResolver(
        new HttpClient(),
        new FileCache(__DIR__ . '/../../storage/cache/explicit'),
        new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
        [
            'photon' => (array) Config::get('photon', []),
            'nominatim' => (array) Config::get('nominatim', []),
            'search' => (array) Config::get('search', []),
        ]
    );

    try {
        $result = $resolver->resolve($query, $depot);
    } catch (RuntimeException) {
        Response::error(
            'RESOLVE_UNAVAILABLE',
            'Adresse introuvable pour le moment. Vous pouvez poser le point sur la carte.',
            503
        );
    }

    Response::success([
        'results' => $result['results'],
        'source' => $result['source'],
        'cached' => $result['cached'],
        'count' => count($result['results']),
    ]);
});

// Lecture d'adresse sur une étiquette : photo traitée en mémoire, jamais stockée.
$router->register('scan_address', static function (Request $request): void {
    $payload = $request->json();
    $image = $payload['image'] ?? null;
    if (!is_string($image)
        || preg_match('#^data:image/(jpeg|png|webp|heic|heif);base64,([A-Za-z0-9+/=]+)$#s', $image, $match) !== 1
    ) {
        Response::error('INVALID_IMAGE', 'Choisissez une photo lisible au format JPEG, PNG ou WebP.', 400);
    }

    $bytes = base64_decode($match[2], true);
    if ($bytes === false || strlen($bytes) > AddressScanService::MAX_IMAGE_BYTES) {
        Response::error('IMAGE_TOO_LARGE', 'La photo est trop lourde. Reprenez-la avec moins de détails.', 413);
    }

    $vision = new GeminiClient(
        new HttpClient(),
        new AiRequestJournal(__DIR__ . '/../../storage/logs', Config::get('app.env') === 'dev'),
        array_merge(
            [
                'temperature' => Config::get('ai.temperature', 0.1),
                'max_tokens' => Config::get('ai.max_tokens', 800),
            ],
            (array) Config::get('ai.gemini', [])
        ),
        (int) Config::get('ai.timeout', 15)
    );
    $service = new AddressScanService($vision, new TextSanitizer());
    $result = $service->scan($bytes, 'image/' . $match[1]);

    Response::success($result);
});
