<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\OptimizationService;
use PrimeLogistics\Services\OrdreTourneeService;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\Prediction\LegTimer;
use PrimeLogistics\Services\Prediction\PredictionService;
use PrimeLogistics\Services\RoutingProvider;
use PrimeLogistics\Services\TomTomClient;
use PrimeLogistics\Services\TrafficQuota;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;

/** Fournisseur de routage déterministe : aucun appel réseau dans les tests. */
final class QualityFakeRoutingProvider implements RoutingProvider
{
    public int $matrixCalls = 0;
    public int $routeCalls = 0;

    /**
     * @param list<list<float>> $durations
     * @param list<list<float>> $distances
     */
    public function __construct(
        private readonly array $durations,
        private readonly array $distances
    ) {
    }

    public function matrix(array $points): array
    {
        $this->matrixCalls++;
        return ['durations' => $this->durations, 'distances' => $this->distances];
    }

    public function route(array $points): array
    {
        $this->routeCalls++;
        $distance = 0.0;
        foreach ($points as $index => $point) {
            if ($index === 0) {
                continue;
            }
            $previous = $points[$index - 1];
            $distance += sqrt(
                ($point['lat'] - $previous['lat']) ** 2 + ($point['lng'] - $previous['lng']) ** 2
            ) * 111_000;
        }

        return [
            'distance' => $distance,
            'duration' => $distance / 13.9,
            'geometry' => [
                [$points[0]['lng'], $points[0]['lat']],
                [$points[count($points) - 1]['lng'], $points[count($points) - 1]['lat']],
            ],
        ];
    }
}

/** Transport HTTP factice pour le Test C : favorise les ordres non propres (zigzags) face aux ordres propres. */
final class QualityFakeTrafficHttp implements HttpClientInterface
{
    public int $tomtomCalls = 0;

    /** @var array<string, true> */
    private array $cleanLegs = [];

    /**
     * @param list<array{lat: float, lng: float}> $points Dépôt (0) + arrêts (1..n).
     * @param list<list<int>> $cleanOrders Ordres propres (indices d'arrêts 0..n-1) qui conservent 600 s par tronçon.
     */
    public function __construct(array $points, array $cleanOrders)
    {
        foreach ($cleanOrders as $order) {
            $sequence = [0];
            foreach ($order as $stopIndex) {
                $sequence[] = $stopIndex + 1;
            }
            $sequence[] = 0;
            for ($i = 0; $i < count($sequence) - 1; $i++) {
                $a = $points[$sequence[$i]];
                $b = $points[$sequence[$i + 1]];
                $this->cleanLegs[self::pairKey($a['lat'], $a['lng'], $b['lat'], $b['lng'])] = true;
                $this->cleanLegs[self::pairKey($b['lat'], $b['lng'], $a['lat'], $a['lng'])] = true;
            }
        }
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        if (!str_contains($url, '/calculateRoute/')) {
            throw new RuntimeException('Appel HTTP inattendu hors TomTom : ' . $url);
        }
        $this->tomtomCalls++;
        $travelTimeS = 100;
        if (preg_match('#/calculateRoute/([^/]+)/json#', $url, $match) === 1) {
            $parts = explode(':', $match[1]);
            if (count($parts) === 2) {
                [$lat1, $lng1] = array_map('floatval', explode(',', $parts[0], 2));
                [$lat2, $lng2] = array_map('floatval', explode(',', $parts[1], 2));
                if (isset($this->cleanLegs[self::pairKey($lat1, $lng1, $lat2, $lng2)])) {
                    $travelTimeS = 600;
                }
            }
        }

        $body = (string) json_encode([
            'routes' => [[
                'summary' => [
                    'travelTimeInSeconds' => $travelTimeS,
                    'lengthInMeters' => 2500,
                    'trafficDelayInSeconds' => 0,
                ],
                'legs' => [[
                    'summary' => [
                        'travelTimeInSeconds' => $travelTimeS,
                        'lengthInMeters' => 2500,
                    ],
                ]],
            ]],
        ]);

        return ['status' => 200, 'body' => $body, 'headers' => []];
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        throw new RuntimeException('Appel POST inattendu.');
    }

    private static function pairKey(float $lat1, float $lng1, float $lat2, float $lng2): string
    {
        return sprintf('%.5f,%.5f->%.5f,%.5f', $lat1, $lng1, $lat2, $lng2);
    }
}

$failures = [];
$assertions = 0;

$check = static function (string $name, bool $passed, string $detail = '') use (&$failures, &$assertions): void {
    $assertions++;
    if ($passed) {
        printf("OK   %s%s\n", $name, $detail !== '' ? ' — ' . $detail : '');
        return;
    }
    $failures[] = $name . ($detail !== '' ? ' — ' . $detail : '');
    printf("ÉCHEC %s%s\n", $name, $detail !== '' ? ' — ' . $detail : '');
};

/**
 * Construit les matrices synthétiques distances/durées depuis des coordonnées GPS.
 *
 * @param list<array{lat: float, lng: float}> $points
 * @return array{durations: list<list<float>>, distances: list<list<float>>}
 */
function matriceDepuisCoordonnees(array $points, float $detour = 1.3, float $vitesseMs = 9.0): array
{
    $earthRadiusM = 6_371_000.0;
    $count = count($points);
    $durations = [];
    $distances = [];

    for ($i = 0; $i < $count; $i++) {
        $durRow = [];
        $distRow = [];
        for ($j = 0; $j < $count; $j++) {
            if ($i === $j) {
                $durRow[] = 0.0;
                $distRow[] = 0.0;
                continue;
            }
            $lat1 = deg2rad((float) $points[$i]['lat']);
            $lng1 = deg2rad((float) $points[$i]['lng']);
            $lat2 = deg2rad((float) $points[$j]['lat']);
            $lng2 = deg2rad((float) $points[$j]['lng']);
            $dLat = $lat2 - $lat1;
            $dLng = $lng2 - $lng1;
            $a = sin($dLat / 2) ** 2 + cos($lat1) * cos($lat2) * sin($dLng / 2) ** 2;
            $haversine = 2 * $earthRadiusM * asin(min(1.0, sqrt($a)));
            $distance = $haversine * $detour;
            $distRow[] = $distance;
            $durRow[] = $distance / $vitesseMs;
        }
        $durations[] = $durRow;
        $distances[] = $distRow;
    }

    return ['durations' => $durations, 'distances' => $distances];
}

/**
 * Compte les croisements stricts entre segments non consécutifs de la tournée.
 *
 * @param list<array{lat: float, lng: float}> $points Dépôt (0) + arrêts (1..n).
 * @param list<int> $order Indices d'arrêts (0..n-1).
 */
$compterCroisements = static function (array $points, array $order, bool $returnToDepot = true): int {
    $sequence = [$points[0]];
    foreach ($order as $stopIndex) {
        $sequence[] = $points[$stopIndex + 1];
    }
    if ($returnToDepot) {
        $sequence[] = $points[0];
    }
    if (count($sequence) < 4) {
        return 0;
    }

    $meanLat = array_sum(array_map(static fn (array $p): float => (float) $p['lat'], $points)) / count($points);
    $cosLat = cos(deg2rad($meanLat));
    $projected = array_map(
        static fn (array $p): array => ['x' => (float) $p['lng'] * $cosLat, 'y' => (float) $p['lat']],
        $sequence
    );

    $orient = static function (array $a, array $b, array $c): float {
        return ($b['x'] - $a['x']) * ($c['y'] - $a['y']) - ($b['y'] - $a['y']) * ($c['x'] - $a['x']);
    };

    $segmentsCount = count($projected) - 1;
    $crossings = 0;
    $eps = 1e-12;
    for ($i = 0; $i < $segmentsCount - 1; $i++) {
        for ($j = $i + 2; $j < $segmentsCount; $j++) {
            if ($returnToDepot && $i === 0 && $j === $segmentsCount - 1) {
                continue;
            }
            $a = $projected[$i];
            $b = $projected[$i + 1];
            $c = $projected[$j];
            $d = $projected[$j + 1];
            $o1 = $orient($a, $b, $c);
            $o2 = $orient($a, $b, $d);
            $o3 = $orient($c, $d, $a);
            $o4 = $orient($c, $d, $b);
            if ((($o1 > $eps && $o2 < -$eps) || ($o1 < -$eps && $o2 > $eps))
                && (($o3 > $eps && $o4 < -$eps) || ($o3 < -$eps && $o4 > $eps))) {
                $crossings++;
            }
        }
    }

    return $crossings;
};

/** Répertoires temporaires isolés pour le Test C. */
$tempDirs = [];
$makeDir = static function () use (&$tempDirs): string {
    $dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'pl-opt-quality-' . bin2hex(random_bytes(6));
    mkdir($dir, 0775, true);
    $tempDirs[] = $dir;
    return $dir;
};
register_shutdown_function(static function () use (&$tempDirs): void {
    foreach ($tempDirs as $dir) {
        if (!is_dir($dir)) {
            continue;
        }
        $it = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($it as $entry) {
            if ($entry->isDir()) {
                rmdir($entry->getPathname());
            } else {
                unlink($entry->getPathname());
            }
        }
        rmdir($dir);
    }
});

// ------------------------------------------------------------------ Test A ---
$depotA = ['id' => 'depot', 'label' => 'Dépôt', 'lat' => 48.859806, 'lng' => 2.256912];
$coordsA = [
    [48.820242, 2.275632], // 1
    [48.815517, 2.278512], // 2
    [48.814446, 2.291472], // 3
    [48.815706, 2.298192], // 4
    [48.814005, 2.302416], // 5
    [48.807894, 2.312880], // 6
    [48.808965, 2.315472], // 7
    [48.802665, 2.319120], // 8
    [48.822006, 2.330640], // 9
    [48.825030, 2.333520], // 10
    [48.813060, 2.324112], // 11
    [48.812304, 2.321808], // 12
    [48.806445, 2.337552], // 13
];
$stopsA = [];
foreach ($coordsA as $idx => $coord) {
    $num = (string) ($idx + 1);
    $stopsA[] = ['id' => $num, 'label' => 'Arrêt ' . $num, 'lat' => $coord[0], 'lng' => $coord[1]];
}
$pointsA = array_merge([$depotA], $stopsA);
$matrixA = matriceDepuisCoordonnees($pointsA);

$serviceA = new OptimizationService(
    new QualityFakeRoutingProvider($matrixA['durations'], $matrixA['distances']),
    new TspSolver(14, 12, 10)
);
$resultA = $serviceA->optimize($depotA, $stopsA, null, [], [], true, null, [], true);
$ordreNumsA = array_map(static fn (int $idx): int => $idx + 1, $resultA['order']);
$expectedA = [1, 2, 3, 4, 5, 6, 7, 8, 13, 12, 11, 9, 10];
$expectedARev = array_reverse($expectedA);
$croisementsA = $compterCroisements($pointsA, $resultA['order'], true);

$check(
    'Test A — capture du 11/12 : ordre sans zigzag et 0 croisement',
    ($ordreNumsA === $expectedA || $ordreNumsA === $expectedARev) && $croisementsA === 0,
    'ordre=' . implode(',', $ordreNumsA) . ', croisements=' . $croisementsA
);

// ------------------------------------------------------------------ Test B ---
$depotB = ['id' => 'depot', 'label' => 'Dépôt', 'lat' => 48.8500, 'lng' => 2.3000];
$stopsB = [
    ['id' => 'A', 'label' => 'A', 'lat' => 48.8590, 'lng' => 2.3000],
    ['id' => 'B', 'label' => 'B', 'lat' => 48.8590, 'lng' => 2.3137],
    ['id' => 'C', 'label' => 'C', 'lat' => 48.8500, 'lng' => 2.3137],
];
$pointsB = array_merge([$depotB], $stopsB);
// Indices : 0=D, 1=A, 2=B, 3=C
$durB = [
    [0.0, 90.0, 85.0, 90.0],
    [90.0, 0.0, 90.0, 85.0],
    [85.0, 90.0, 0.0, 90.0],
    [90.0, 85.0, 90.0, 0.0],
];
$distB = [
    [0.0, 1000.0, 2260.0, 1000.0],
    [1000.0, 0.0, 1000.0, 2260.0],
    [2260.0, 1000.0, 0.0, 1000.0],
    [1000.0, 2260.0, 1000.0, 0.0],
];
$serviceB = new OptimizationService(
    new QualityFakeRoutingProvider($durB, $distB),
    new TspSolver(14, 12, 10)
);
$resultB = $serviceB->optimize($depotB, $stopsB, null, [], [], true, null, [], true);
$croisementsB = $compterCroisements($pointsB, $resultB['order'], true);
$check(
    'Test B — rocade : refuse le raccourci croisé (D-A-B-C-D ou D-C-B-A-D)',
    ($resultB['order'] === [0, 1, 2] || $resultB['order'] === [2, 1, 0]) && $croisementsB === 0,
    'ordre=' . implode(',', $resultB['order']) . ', croisements=' . $croisementsB
);

// ------------------------------------------------------------------ Test C ---
$dirC = $makeDir();
$bestOrderA = array_map(static fn (int $num): int => $num - 1, $expectedA);
$cleanNeighborA = array_map(static fn (int $num): int => $num - 1, [9, 10, 11, 12, 13, 8, 7, 6, 5, 4, 3, 2, 1]);
$httpC = new QualityFakeTrafficHttp($pointsA, [$bestOrderA, $cleanNeighborA]);
$throttleC = new GlobalThrottle($dirC . DIRECTORY_SEPARATOR . 'throttle');
$quotaC = new TrafficQuota($dirC . DIRECTORY_SEPARATOR . 'quota', 'UTC');
$osrmC = new OsrmClient($httpC, $throttleC, ['base_url' => 'https://router.project-osrm.org', 'global_min_interval_s' => 0.0, 'timeout' => 1]);
$tomtomC = new TomTomClient($httpC, $throttleC, $quotaC, [
    'provider' => 'tomtom',
    'tomtom_key' => 'test-secret-key',
    'global_min_interval_s' => 0.0,
    'timeout' => 1,
], 1000);
$timerC = new LegTimer($tomtomC, $osrmC, new FileCache($dirC . DIRECTORY_SEPARATOR . 'cache'), ['provider' => 'tomtom']);
$serviceC = new OptimizationService(
    new QualityFakeRoutingProvider($matrixA['durations'], $matrixA['distances']),
    new TspSolver(14, 12, 10),
    new PredictionService($timerC)
);
$serviceSA = array_fill(0, count($stopsA), 600);
$resultC = $serviceC->optimize($depotA, $stopsA, '2026-12-12T08:00:00+01:00', $serviceSA, [], true, null, [], true);
$ordreNumsC = array_map(static fn (int $idx): int => $idx + 1, $resultC['order']);
$check(
    'Test C — TomTom ne doit pas imposer un zigzag',
    $ordreNumsC === $expectedA || $ordreNumsC === $expectedARev,
    'ordre=' . implode(',', $ordreNumsC) . ', appelsTomTom=' . $httpC->tomtomCalls
);

// ------------------------------------------------------------------ Test D ---
mt_srand(42);
$depotD = ['id' => 'depot', 'label' => 'Dépôt', 'lat' => 48.85, 'lng' => 2.325];
$stopsD = [];
for ($i = 0; $i < 35; $i++) {
    $lat = 48.80 + (mt_rand(0, 10000) / 10000.0) * 0.10;
    $lng = 2.25 + (mt_rand(0, 10000) / 10000.0) * 0.15;
    $stopsD[] = ['id' => 's' . ($i + 1), 'label' => 'S' . ($i + 1), 'lat' => $lat, 'lng' => $lng];
}
$pointsD = array_merge([$depotD], $stopsD);
$matrixD = matriceDepuisCoordonnees($pointsD);
$serviceD = new OptimizationService(
    new QualityFakeRoutingProvider($matrixD['durations'], $matrixD['distances']),
    new TspSolver(14, 12, 10)
);
$t0 = hrtime(true);
$resultD = $serviceD->optimize($depotD, $stopsD, null, [], [], true, null, [], true);
$elapsedMsD = (hrtime(true) - $t0) / 1_000_000;
$croisementsD = $compterCroisements($pointsD, $resultD['order'], true);
$check(
    'Test D — grande tournée (35 arrêts) : 0 croisement et < 2500 ms',
    $croisementsD === 0 && $elapsedMsD < 2500.0,
    sprintf('croisements=%d, temps=%.1f ms', $croisementsD, $elapsedMsD)
);

// ------------------------------------------------------------------ Test E ---
$shuffledLabels = [
    1 => 'Alpha', 2 => 'Charlie', 3 => 'Hotel', 4 => 'Lima',
    5 => 'Bravo', 6 => 'Mike', 7 => 'India', 8 => 'Delta',
    9 => 'Juliet', 10 => 'Echo', 11 => 'Kilo', 12 => 'Foxtrot',
    13 => 'Golf',
];
$shuffledStopsE = [];
foreach ($stopsA as $stop) {
    $shuffledStopsE[] = [
        'id' => $stop['id'],
        'name' => $shuffledLabels[(int) $stop['id']],
        'lat' => $stop['lat'],
        'lng' => $stop['lng'],
    ];
}
usort($shuffledStopsE, static fn (array $a, array $b): int => strcmp($a['name'], $b['name']));
$pointsE = array_merge([$depotA], $shuffledStopsE);
$matrixE = matriceDepuisCoordonnees($pointsE);
$ordreServiceE = new OrdreTourneeService(
    new QualityFakeRoutingProvider($matrixE['durations'], $matrixE['distances']),
    new TspSolver(14, 12, 10)
);
$resultIdsE = array_map('intval', $ordreServiceE->ordonner($depotA, $shuffledStopsE));
$check(
    'Test E — OrdreTourneeService sur points mélangés : retrouve l’ordre du Test A',
    $resultIdsE === $expectedA || $resultIdsE === $expectedARev,
    'ordre=' . implode(',', $resultIdsE)
);

// ------------------------------------------------------------------ Test F ---
$failingProvider = new class implements RoutingProvider {
    public function matrix(array $points): array
    {
        throw new RuntimeException('OSRM indisponible');
    }

    public function route(array $points): array
    {
        throw new RuntimeException('OSRM indisponible');
    }
};
$ordreServiceF = new OrdreTourneeService($failingProvider, new TspSolver(14, 12, 10));
$threwF = false;
try {
    $ordreServiceF->ordonner($depotA, $shuffledStopsE);
} catch (RuntimeException) {
    $threwF = true;
}
$check(
    'Test F — OrdreTourneeService lève RuntimeException si le routage échoue',
    $threwF
);

printf("\n%d assertions, %d échec(s)\n", $assertions, count($failures));
if ($failures !== []) {
    foreach ($failures as $failure) {
        fwrite(STDERR, 'ÉCHEC : ' . $failure . PHP_EOL);
    }
    exit(1);
}
echo "Tous les tests de qualité d'optimisation sont verts.\n";
