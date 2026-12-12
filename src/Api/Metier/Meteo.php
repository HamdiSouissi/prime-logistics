<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Request;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Services\MeteoService;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\HttpClient;
use PrimeLogistics\Support\Logger;

/**
 * API métier — météo du dépôt (OpenWeatherMap, cache serveur 30 min).
 */
$router->register('meteo.depot', static function (Request $request) use ($sessionOuRefusee, $pdoDeSession): void {
    $session = $sessionOuRefusee();
    $cle = trim((string) Config::get('meteo.openweathermap_key', ''));
    if ($cle === '') {
        Response::success(['disponible' => false, 'raison' => 'sans_cle']);
        return;
    }

    $pdo = $pdoDeSession($session);
    $entreprise = (new EntreprisesRepository($pdo, (string) $session['entreprise_id']))->find();
    $lat = isset($entreprise['depot_lat']) && is_numeric($entreprise['depot_lat']) ? (float) $entreprise['depot_lat'] : null;
    $lng = isset($entreprise['depot_lng']) && is_numeric($entreprise['depot_lng']) ? (float) $entreprise['depot_lng'] : null;

    if ($lat === null || $lng === null) {
        Response::success(['disponible' => false, 'raison' => 'sans_depot']);
        return;
    }

    $baseStorage = dirname(__DIR__, 3) . '/storage';
    $ttl = (int) Config::get('meteo.cache_ttl_s', 1800);
    $service = new MeteoService(
        new HttpClient(),
        new FileCache($baseStorage . '/cache/meteo'),
        $cle,
        $ttl,
        new Logger($baseStorage . '/logs')
    );
    Response::success($service->pourDepot($lat, $lng));
});
