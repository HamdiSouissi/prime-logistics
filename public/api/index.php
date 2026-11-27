<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Http\Router;
use PrimeLogistics\Security\OriginGuard;
use PrimeLogistics\Security\RateLimiter;
use PrimeLogistics\Security\Validator;
use PrimeLogistics\Services\NominatimClient;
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

$action = $request->query('action');
if (!is_string($action) || !$router->has($action)) {
    Response::error('UNKNOWN_ACTION', 'Action inconnue.', 400);
}

if ($action !== 'ping') {
    $originGuard = new OriginGuard((array) Config::get('app.allowed_origins', []));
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
