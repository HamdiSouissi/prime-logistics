<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Http\Router;
use PrimeLogistics\Security\OriginGuard;
use PrimeLogistics\Security\RateLimiter;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Services\AiServiceFactory;
use PrimeLogistics\Services\NominatimClient;
use PrimeLogistics\Services\PhotonClient;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\OptimizationService;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Services\UnreachableStopException;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClient;

require __DIR__ . '/../../src/bootstrap.php';

Response::applySecurityHeaders();

$request = new Request();
$router = new Router($request);

// Health-check sans secret : les vérifications d'en-têtes s'appliquent aux actions métier.
$router->register('ping', static function (Request $request): void {
    Response::success(['pong' => true]);
});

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

// Optimisation côté serveur : matrice OSRM + tournée ordonnée par le solveur.
$router->register('optimize', static function (Request $request): void {
    $payload = $request->json();

    try {
        $rawDepot = $payload['depot'] ?? null;
        if (!is_array($rawDepot)) {
            throw new InvalidArgumentException('Le dépôt est requis.');
        }
        $depot = [
            'label' => 'Dépôt',
            'lat' => Validator::latitude($rawDepot['lat'] ?? null, 'Latitude du dépôt'),
            'lng' => Validator::longitude($rawDepot['lng'] ?? null, 'Longitude du dépôt'),
        ];

        $rawStops = $payload['stops'] ?? null;
        if (!is_array($rawStops) || count($rawStops) < 1) {
            throw new InvalidArgumentException('Ajoutez au moins une adresse à livrer.');
        }
        $maxStops = max(1, (int) Config::get('optimizer.max_stops', 50));
        if (count($rawStops) > $maxStops) {
            throw new InvalidArgumentException('Le nombre d’arrêts est limité à ' . $maxStops . '.');
        }
        $rawStops = array_values($rawStops);

        $stops = [];
        $usedIds = [];
        foreach ($rawStops as $index => $raw) {
            $number = $index + 1;
            if (!is_array($raw)) {
                throw new InvalidArgumentException('L’arrêt ' . $number . ' est invalide.');
            }
            $identifier = $raw['id'] ?? null;
            $baseId = is_string($identifier) && $identifier !== '' && mb_strlen($identifier) <= 64
                ? $identifier
                : 's' . $number;
            $id = $baseId;
            $suffix = 2;
            while (isset($usedIds[$id])) {
                $id = $baseId . '_' . $suffix++;
            }
            $usedIds[$id] = true;
            $stops[] = [
                'id' => $id,
                'label' => Validator::text($raw['label'] ?? null, 'Adresse ' . $number, 200),
                'lat' => Validator::latitude($raw['lat'] ?? null, 'Latitude de l’arrêt ' . $number),
                'lng' => Validator::longitude($raw['lng'] ?? null, 'Longitude de l’arrêt ' . $number),
            ];
        }
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_TOUR', $error->getMessage(), 400);
    }

    $service = new OptimizationService(
        new OsrmClient(
            new HttpClient(),
            new GlobalThrottle(__DIR__ . '/../../storage/cache/throttle'),
            (array) Config::get('osrm', [])
        ),
        new TspSolver(
            (int) Config::get('optimizer.exact_max', 14),
            (int) Config::get('optimizer.two_opt_passes', 12),
            (int) Config::get('optimizer.multi_starts', 10)
        )
    );

    try {
        $result = $service->optimize($depot, $stops);
    } catch (UnreachableStopException $error) {
        Response::error(
            'UNREACHABLE_ADDRESS',
            $error->getMessage(),
            422,
            [
                'stop_id' => $stops[$error->stopIndex()]['id'],
                'stop_label' => $error->stopLabel(),
            ]
        );
    } catch (RuntimeException) {
        Response::error(
            'ROUTING_UNAVAILABLE',
            'Le service de calcul d’itinéraire est momentanément indisponible. Réessayez dans un instant.',
            503
        );
    }

    Response::success($result);
});

// Analyse de liste : le texte est nettoyé localement avant tout appel externe.
$router->register('parse-addresses', static function (Request $request): void {
    $payload = $request->json();

    try {
        $text = Validator::text($payload['text'] ?? null, 'Texte à analyser', 4000, 1);
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_TEXT', $error->getMessage(), 400);
    }

    $result = AiServiceFactory::create(__DIR__ . '/../../storage/logs')->parse($text);
    Response::success($result);
});

// Résumé non bloquant : seuls les libellés et les totaux sont transmis à l'IA.
$router->register('summary', static function (Request $request): void {
    $payload = $request->json();

    try {
        $rawLabels = $payload['labels'] ?? null;
        if (!is_array($rawLabels) || count($rawLabels) < 1 || count($rawLabels) > 25) {
            throw new InvalidArgumentException('La liste d’adresses est invalide.');
        }
        $labels = [];
        foreach (array_values($rawLabels) as $label) {
            $labels[] = Validator::text($label, 'Libellé d’adresse', 200, 1);
        }
    } catch (InvalidArgumentException $error) {
        Response::error('INVALID_SUMMARY', $error->getMessage(), 400);
    }

    $distance = is_numeric($payload['distance_m'] ?? null) ? max(0.0, (float) $payload['distance_m']) : 0.0;
    $duration = is_numeric($payload['duration_s'] ?? null) ? max(0.0, (float) $payload['duration_s']) : 0.0;

    $result = AiServiceFactory::create(__DIR__ . '/../../storage/logs')
        ->summary($labels, $distance, $duration);

    if ($result === null) {
        Response::error('SUMMARY_UNAVAILABLE', 'Le résumé est momentanément indisponible.', 503);
    }
    Response::success($result);
});

$action = $request->query('action');
if (!is_string($action) || !$router->has($action)) {
    Response::error('UNKNOWN_ACTION', 'Action inconnue.', 400);
}

if ($action !== 'ping') {
    $originGuard = new OriginGuard(
        (array) Config::get('app.allowed_origins', []),
        (bool) Config::get('app.allow_test_tunnels', false)
    );
    if (!$originGuard->passes($request)) {
        Response::error('FORBIDDEN', 'Requête refusée.', 403);
    }

    $rateLimiter = new RateLimiter(__DIR__ . '/../../storage/cache/rate-limit');
    $limit = (int) Config::get('rate_limit.' . $action, 10);
    if (!$rateLimiter->allows($action, $request->ip(), $limit)) {
        Response::error(
            'RATE_LIMITED',
            'Trop de requêtes. Veuillez patienter une minute avant de réessayer.',
            429
        );
    }
}

$router->dispatch();
