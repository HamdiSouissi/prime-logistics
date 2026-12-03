<?php
declare(strict_types=1);

// V1.1.2 D1 — Tracé routier réel par tronçon : étapes OSRM, points TomTom, dernier recours signalé.
// Lancement : php tests/RouteGeometryTest.php

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\OptimizationService;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\Prediction\LegTimer;
use PrimeLogistics\Services\Prediction\PredictionService;
use PrimeLogistics\Services\TomTomClient;
use PrimeLogistics\Services\TrafficQuota;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;

/**
 * Transport factice : OSRM répond avec des étapes en escalier (12 points par tronçon),
 * TomTom avec `legs[].points`. `routeDown` simule l'échec du seul appel `/route/`.
 */
final class FakeGeometryHttp implements HttpClientInterface
{
    public function __construct(private readonly bool $routeDown = false, private readonly bool $stepsMissing = false)
    {
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        if (str_contains($url, '/calculateRoute/')) {
            return ['status' => 200, 'body' => (string) json_encode($this->tomtom($url)), 'headers' => []];
        }
        $points = self::coordinates($url);
        if (str_contains($url, '/table/')) {
            $matrix = [];
            foreach ($points as $from) {
                $row = [];
                foreach ($points as $to) {
                    $row[] = round(self::meters($from, $to), 1);
                }
                $matrix[] = $row;
            }

            return ['status' => 200, 'body' => (string) json_encode(['code' => 'Ok', 'durations' => $matrix, 'distances' => $matrix]), 'headers' => []];
        }
        if ($this->routeDown) {
            throw new RuntimeException('Appel sortant impossible.');
        }
        $legs = [];
        $overview = [];
        for ($index = 1; $index < count($points); $index++) {
            $path = self::stairs($points[$index - 1], $points[$index]);
            $half = intdiv(count($path), 2);
            $legs[] = [
                'distance' => self::meters($points[$index - 1], $points[$index]),
                'duration' => self::meters($points[$index - 1], $points[$index]) / 8,
                'steps' => $this->stepsMissing ? [] : [
                    ['geometry' => ['coordinates' => array_slice($path, 0, $half + 1)]],
                    ['geometry' => ['coordinates' => array_slice($path, $half)]],
                ],
            ];
            $overview = array_merge($overview, $path);
        }

        return ['status' => 200, 'body' => (string) json_encode(['code' => 'Ok', 'routes' => [[
            'distance' => 1000.0,
            'duration' => 100.0,
            'geometry' => ['coordinates' => $overview],
            'legs' => $legs,
        ]]]), 'headers' => []];
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        throw new RuntimeException('Appel POST inattendu.');
    }

    /** Réponse TomTom : un tronçon par paire de points, 15 points chacun. */
    private function tomtom(string $url): array
    {
        $path = (string) parse_url($url, PHP_URL_PATH);
        $segment = substr($path, strpos($path, '/calculateRoute/') + strlen('/calculateRoute/'));
        $segment = substr($segment, 0, (int) strpos($segment, '/json'));
        $points = array_map(static function (string $pair): array {
            [$lat, $lng] = array_map('floatval', explode(',', $pair));

            return [$lng, $lat];
        }, explode(':', $segment));
        $legs = [];
        for ($index = 1; $index < count($points); $index++) {
            $legPoints = [];
            for ($k = 0; $k <= 14; $k++) {
                $legPoints[] = [
                    'latitude' => $points[$index - 1][1] + ($points[$index][1] - $points[$index - 1][1]) * $k / 14,
                    'longitude' => $points[$index - 1][0] + ($points[$index][0] - $points[$index - 1][0]) * ($k / 14) ** 2,
                ];
            }
            $legs[] = ['summary' => ['travelTimeInSeconds' => 300, 'lengthInMeters' => 2000], 'points' => $legPoints];
        }

        return ['routes' => [['summary' => ['travelTimeInSeconds' => 300 * count($legs), 'lengthInMeters' => 2000 * count($legs), 'trafficDelayInSeconds' => 0], 'legs' => $legs]]];
    }

    /** @return list<array{0: float, 1: float}> */
    private static function stairs(array $from, array $to): array
    {
        $path = [$from];
        for ($k = 1; $k <= 5; $k++) {
            $path[] = [$from[0] + ($to[0] - $from[0]) * $k / 5, $from[1] + ($to[1] - $from[1]) * ($k - 1) / 5];
            $path[] = [$from[0] + ($to[0] - $from[0]) * $k / 5, $from[1] + ($to[1] - $from[1]) * $k / 5];
        }
        $path[] = $to;

        return $path;
    }

    private static function meters(array $a, array $b): float
    {
        $rad = M_PI / 180;
        $h = sin(($b[1] - $a[1]) * $rad / 2) ** 2 + cos($a[1] * $rad) * cos($b[1] * $rad) * sin(($b[0] - $a[0]) * $rad / 2) ** 2;

        return 2 * 6371000 * asin(min(1.0, sqrt($h)));
    }

    /** @return list<array{0: float, 1: float}> */
    private static function coordinates(string $url): array
    {
        $path = (string) parse_url($url, PHP_URL_PATH);
        $position = strpos($path, '/driving/');
        if ($position === false) {
            return [];
        }
        $points = [];
        foreach (explode(';', substr($path, $position + strlen('/driving/'))) as $pair) {
            $parts = explode(',', $pair, 2);
            if (count($parts) === 2 && is_numeric($parts[0]) && is_numeric($parts[1])) {
                $points[] = [(float) $parts[0], (float) $parts[1]];
            }
        }

        return $points;
    }
}

$assertions = 0;
$failures = 0;
$check = static function (string $label, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    if (!$ok) {
        $failures++;
    }
    echo ($ok ? 'OK    ' : 'ÉCHEC ') . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
};

$directory = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-route-geometry-' . bin2hex(random_bytes(4));
mkdir($directory, 0777, true);
$throttle = new GlobalThrottle($directory . DIRECTORY_SEPARATOR . 'throttle');
$osrmConfig = ['base_url' => 'https://router.project-osrm.org', 'global_min_interval_s' => 0.0, 'timeout' => 1];

// Tournée réelle à Lyon : dépôt Gerland + 3 points.
$depot = ['label' => 'Dépôt Gerland', 'lat' => 45.7270, 'lng' => 4.8300];
$stops = [
    ['id' => 'p1', 'label' => '24 rue Garibaldi, Lyon', 'lat' => 45.7590, 'lng' => 4.8520],
    ['id' => 'p2', 'label' => '8 place Bellecour, Lyon', 'lat' => 45.7577, 'lng' => 4.8320],
    ['id' => 'p3', 'label' => '51 cours Vitton, Lyon', 'lat' => 45.7700, 'lng' => 4.8570],
];

// 1. OSRM `steps=true` : chaque tronçon reçoit la concaténation de ses étapes.
$osrm = new OsrmClient(new FakeGeometryHttp(), $throttle, $osrmConfig);
$route = $osrm->route([$depot, $stops[0], $stops[1]]);
$check('OSRM : un tronçon par paire de points', count($route['legs']) === 2, (string) count($route['legs']));
$check('OSRM : tronçon = étapes concaténées sans point répété (11 points)', count($route['legs'][0]['geometry']) === 11, (string) count($route['legs'][0]['geometry']));
$check('OSRM : source « osrm-steps »', $route['geometry_source'] === 'osrm-steps');

$optimizer = new OptimizationService($osrm, new TspSolver(14, 12, 10));
$result = $optimizer->optimize($depot, $stops, '2026-12-04T06:00:00+01:00', [600, 600, 600], [], false);
$legCounts = array_map(static fn (array $leg): int => count($leg['geometry']), $result['legs']);
$check('optimize : 4 tronçons, plus de 10 points chacun', count($legCounts) === 4 && min($legCounts) > 10, implode(',', $legCounts));
$check('optimize : aucun tronçon approximatif', !$result['geometry_approximate'] && array_filter($result['legs'], static fn (array $leg): bool => $leg['approximate']) === []);
$continuous = true;
for ($index = 1; $index < count($result['legs']); $index++) {
    $continuous = $continuous && end($result['legs'][$index - 1]['geometry']) === $result['legs'][$index]['geometry'][0];
}
$check('optimize : tronçons dans l’ordre et le sens du plan', $continuous);

// 2. TomTom `legs[].points` lu tronçon par tronçon.
$quota = new TrafficQuota($directory . DIRECTORY_SEPARATOR . 'quota', 'UTC');
$tomtom = new TomTomClient(new FakeGeometryHttp(), $throttle, $quota, [
    'provider' => 'tomtom', 'tomtom_key' => 'cle-de-test', 'global_min_interval_s' => 0.0, 'timeout' => 1,
], 1000);
$traffic = $tomtom->route([$depot, $stops[0], $stops[1]], '2026-12-04T06:00:00+01:00');
$check('TomTom : un tracé de 15 points par tronçon', count($traffic['legs']) === 2 && count($traffic['legs'][0]['geometry']) === 15,
    count($traffic['legs']) . ' / ' . count($traffic['legs'][0]['geometry'] ?? []));
$check('TomTom : source « tomtom-points »', $traffic['geometry_source'] === 'tomtom-points');

// 3. OSRM sans étapes, prévision TomTom disponible : le tracé TomTom prend le relais.
$noSteps = new OsrmClient(new FakeGeometryHttp(false, true), $throttle, $osrmConfig);
$timer = new LegTimer($tomtom, $noSteps, new FileCache($directory . DIRECTORY_SEPARATOR . 'cache'), ['provider' => 'tomtom']);
$withTraffic = new OptimizationService($noSteps, new TspSolver(14, 12, 10), new PredictionService($timer));
$result = $withTraffic->optimize($depot, $stops, '2026-12-04T06:00:00+01:00', [600, 600, 600], [], true);
$legCounts = array_map(static fn (array $leg): int => count($leg['geometry']), $result['legs']);
$check('repli TomTom : chaque tronçon garde un tracé réel', min($legCounts) > 10 && !$result['geometry_approximate'], implode(',', $legCounts));
$check('repli TomTom : source « tomtom-points »', $result['leg_geometry_source'] === 'tomtom-points', (string) $result['leg_geometry_source']);

// 4. Dernier recours : routage injoignable → droites signalées « approximate ».
$down = new OsrmClient(new FakeGeometryHttp(true), $throttle, $osrmConfig);
$result = (new OptimizationService($down, new TspSolver(14, 12, 10)))->optimize($depot, $stops, '2026-12-04T06:00:00+01:00', [600, 600, 600], [], false);
$check('routage injoignable : le calcul aboutit quand même', count($result['legs']) === 4);
$check('routage injoignable : chaque tronçon marqué approximatif', array_filter($result['legs'], static fn (array $leg): bool => $leg['approximate'] === true) === $result['legs']);
$check('routage injoignable : geometry_approximate vrai', $result['geometry_approximate'] === true);

echo PHP_EOL . $assertions . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures > 0 ? 1 : 0);
