<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Services\TrafficTileService;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\HttpClient;

/**
 * API métier — proxy tuiles Traffic Flow TomTom (admin / dispatcher uniquement).
 */
$router->register('traffic.tile', static function (Request $request) use ($sessionOuRefusee): void {
    $sessionOuRefusee(['admin', 'dispatcher']);

    $coords = TrafficTileService::validerCoords(
        $request->query('z'),
        $request->query('x'),
        $request->query('y')
    );
    if ($coords === null) {
        Response::error('INVALID_TILE', 'Coordonnées de tuile invalides.', 400);
    }

    $cle = trim((string) Config::get('traffic.tomtom_key', ''));
    $plafond = (int) Config::get('traffic.tiles_daily_limit', TrafficTileService::DEFAULT_DAILY_LIMIT);
    $timezone = (string) Config::get('app.timezone', 'Europe/Paris');
    $baseCache = dirname(__DIR__, 3) . '/storage/cache';

    $service = new TrafficTileService(
        new HttpClient(),
        new FileCache($baseCache . '/traffic-tiles'),
        $baseCache . '/traffic',
        $cle,
        $plafond,
        $timezone
    );

    $png = $service->obtenirTuile($coords['z'], $coords['x'], $coords['y']);
    if ($png === null) {
        http_response_code(204);
        header('Cache-Control: no-store');
        exit;
    }

    http_response_code(200);
    header('Content-Type: image/png');
    header('Cache-Control: private, max-age=60');
    header('Content-Length: ' . strlen($png));
    echo $png;
    exit;
}, ['GET']);
