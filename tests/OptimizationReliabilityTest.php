<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\OptimizationService;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\Prediction\LegTimer;
use PrimeLogistics\Services\Prediction\PredictionService;
use PrimeLogistics\Services\RoutingProvider;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;

$checks = 0;
$failures = 0;
$check = static function (string $label, bool $ok, string $detail = '') use (&$checks, &$failures): void {
    $checks++;
    if (!$ok) {
        $failures++;
        echo 'ÉCHEC ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;

        return;
    }
    echo 'OK ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
};

// Points réels en Île-de-France (dépôt Pantin + 12 magasins Paris / petite couronne)
$depot = ['id' => 'depot', 'label' => 'Dépôt Pantin', 'lat' => 48.8966, 'lng' => 2.4017];
$idfStops = [
    ['id' => 's1', 'label' => 'Franprix République', 'lat' => 48.8674, 'lng' => 2.3636],
    ['id' => 's2', 'label' => 'Monoprix Nation', 'lat' => 48.8483, 'lng' => 2.3958],
    ['id' => 's3', 'label' => 'Carrefour City Bastille', 'lat' => 48.8531, 'lng' => 2.3691],
    ['id' => 's4', 'label' => 'Franprix Rivoli', 'lat' => 48.8555, 'lng' => 2.3580],
    ['id' => 's5', 'label' => 'Auchan Montreuil', 'lat' => 48.8638, 'lng' => 2.4485],
    ['id' => 's6', 'label' => 'Monoprix Châtelet', 'lat' => 48.8584, 'lng' => 2.3470],
    ['id' => 's7', 'label' => 'Carrefour Auteuil', 'lat' => 48.8470, 'lng' => 2.2660],
    ['id' => 's8', 'label' => 'Franprix Ternes', 'lat' => 48.8780, 'lng' => 2.2975],
    ['id' => 's9', 'label' => 'Monoprix Clichy', 'lat' => 48.9044, 'lng' => 2.3064],
    ['id' => 's10', 'label' => 'Carrefour Saint-Ouen', 'lat' => 48.9119, 'lng' => 2.3337],
    ['id' => 's11', 'label' => 'Franprix Aubervilliers', 'lat' => 48.9132, 'lng' => 2.3832],
    ['id' => 's12', 'label' => 'Monoprix Vincennes', 'lat' => 48.8473, 'lng' => 2.4392],
];

$buildMatrix = static function (array $pts): array {
    $n = count($pts);
    $durs = array_fill(0, $n, array_fill(0, $n, 0.0));
    $dists = array_fill(0, $n, array_fill(0, $n, 0.0));
    for ($i = 0; $i < $n; $i++) {
        for ($j = 0; $j < $n; $j++) {
            if ($i === $j) {
                continue;
            }
            $dy = ($pts[$j]['lat'] - $pts[$i]['lat']) * 111320.0;
            $dx = ($pts[$j]['lng'] - $pts[$i]['lng']) * 111320.0 * cos(deg2rad(($pts[$i]['lat'] + $pts[$j]['lat']) / 2));
            $dist = hypot($dx, $dy);
            $dists[$i][$j] = round($dist, 1);
            $durs[$i][$j] = round($dist / 10.0, 1); // ~36 km/h euclidien (garantit l'inégalité triangulaire)
        }
    }

    return ['durations' => $durs, 'distances' => $dists];
};

$tourDuration = static function (array $durs, array $order, bool $returnToDepot = true): float {
    $total = 0.0;
    $cur = 0;
    foreach ($order as $s) {
        $total += $durs[$cur][$s + 1];
        $cur = $s + 1;
    }
    if ($returnToDepot) {
        $total += $durs[$cur][0];
    }

    return $total;
};

// Test d'intersection de deux segments [AB] et [CD]
$segmentsCross = static function (array $a, array $b, array $c, array $d): bool {
    $ccw = static fn (array $p1, array $p2, array $p3): float => ($p3['lat'] - $p1['lat']) * ($p2['lng'] - $p1['lng']) - ($p2['lat'] - $p1['lat']) * ($p3['lng'] - $p1['lng']);
    $d1 = $ccw($c, $d, $a);
    $d2 = $ccw($c, $d, $b);
    $d3 = $ccw($a, $b, $c);
    $d4 = $ccw($a, $b, $d);

    return (($d1 > 0 && $d2 < 0) || ($d1 < 0 && $d2 > 0))
        && (($d3 > 0 && $d4 < 0) || ($d3 < 0 && $d4 > 0));
};

$hasCrossing = static function (array $pts, array $order, bool $returnToDepot = true) use ($segmentsCross): bool {
    $seq = array_merge([0], array_map(static fn (int $i): int => $i + 1, $order));
    if ($returnToDepot) {
        $seq[] = 0;
    }
    $m = count($seq) - 1;
    for ($i = 0; $i < $m; $i++) {
        for ($j = $i + 2; $j < $m; $j++) {
            if ($i === 0 && $j === $m - 1 && $returnToDepot) {
                continue; // partagent le dépôt
            }
            if ($segmentsCross($pts[$seq[$i]], $pts[$seq[$i + 1]], $pts[$seq[$j]], $pts[$seq[$j + 1]])) {
                return true;
            }
        }
    }

    return false;
};

// 1. 8 points IDF : force brute vs solveur (fermé et ouvert)
$stops8 = array_slice($idfStops, 0, 8);
$pts8 = array_merge([$depot], $stops8);
$mat8 = $buildMatrix($pts8);
$bruteBest = INF;
$bruteBestOpen = INF;
$permute = static function (array $items) use (&$permute): \Generator {
    if (count($items) <= 1) {
        yield $items;
        return;
    }
    foreach ($items as $k => $v) {
        $rest = $items;
        unset($rest[$k]);
        foreach ($permute(array_values($rest)) as $p) {
            yield array_merge([$v], $p);
        }
    }
};
foreach ($permute(range(0, 7)) as $ord) {
    $c = $tourDuration($mat8['durations'], $ord, true);
    if ($c < $bruteBest) {
        $bruteBest = $c;
    }
    $co = $tourDuration($mat8['durations'], $ord, false);
    if ($co < $bruteBestOpen) {
        $bruteBestOpen = $co;
    }
}

$solver14 = new TspSolver(14, 12, 10);
$sol8 = $solver14->solve($mat8['durations'], $mat8['distances'], true);
$sol8Open = $solver14->solve($mat8['durations'], $mat8['distances'], false);
$check('8 points IDF circuit fermé = force brute', abs($sol8['cost'] - $bruteBest) < 1e-3);
$check('8 points IDF chemin ouvert = force brute', abs($sol8Open['cost'] - $bruteBestOpen) < 1e-3);
$check('8 points IDF : aucun croisement géométrique', !$hasCrossing($pts8, $sol8['order'], true));

// 2. 12 points IDF : heuristique (exactMax=8) vs exact (exactMax=14) → à moins de 2 % et 0 croisement
$pts12 = array_merge([$depot], $idfStops);
$mat12 = $buildMatrix($pts12);
$exact12 = $solver14->solve($mat12['durations'], $mat12['distances'], true);
$heurSolver = new TspSolver(8, 12, 10);
$heur12 = $heurSolver->solve($mat12['durations'], $mat12['distances'], true);
$ratio = $heur12['cost'] / $exact12['cost'];
$check('12 points IDF heuristique <= 2 % de l’optimal', $ratio <= 1.02, sprintf('ratio=%.4f', $ratio));
$check('12 points IDF : aucun croisement géométrique', !$hasCrossing($pts12, $heur12['order'], true));

// 3. Créneaux larges (06:00-12:00 sur tous les points) : ordre identique à sans créneaux
$fixedProvider = new class($mat8) implements RoutingProvider {
    public function __construct(private readonly array $m) {}
    public function matrix(array $points): array { return $this->m + ['source' => 'osrm']; }
    public function route(array $points): array { return ['distance' => 1000.0, 'duration' => 100.0, 'geometry' => [], 'legs' => []]; }
};
$optService = new OptimizationService($fixedProvider, $solver14);
$sansCreneaux = $optService->optimize($depot, $stops8, '2026-12-07T06:00:00+01:00', array_fill(0, 8, 600), [], false, null, [], true);
$avecCreneauxLarges = $optService->optimize(
    $depot,
    $stops8,
    '2026-12-07T06:00:00+01:00',
    array_fill(0, 8, 600),
    [],
    false,
    null,
    array_fill(0, 8, ['start' => '06:00', 'end' => '12:00']),
    true
);
$check('Créneaux larges 6h-12h : ordre identique à sans créneaux', $sansCreneaux['order'] === $avecCreneauxLarges['order']);

// 3b. Départ à 05:30 avec créneaux 07:00-12:00 sur tous les points (attente devant le 1er magasin, aucun retard) : ordre identique à sans créneaux
$sansCreneaux0530 = $optService->optimize($depot, $stops8, '2026-12-07T05:30:00+01:00', array_fill(0, 8, 600), [], false, null, [], true);
$avecAttente0700 = $optService->optimize(
    $depot,
    $stops8,
    '2026-12-07T05:30:00+01:00',
    array_fill(0, 8, 600),
    [],
    false,
    null,
    array_fill(0, 8, ['start' => '07:00', 'end' => '12:00']),
    true
);
$check('Départ 05h30 + créneaux 07h-12h (attente sans retard) : ordre identique à sans créneaux', $sansCreneaux0530['order'] === $avecAttente0700['order']);

// 3c. Un seul magasin avec créneau 07h-10h, départ 05h30, où le placer en premier provoque 4 min d'attente (< 5 min) : ordre TSP gardé
// Matrice 3 arrêts : trajet dépôt -> arrêt 0 = 5160 s (86 min -> arrivée 06h56, attente 240 s = 4 min avant 07h00),
// ordre TSP optimal [0, 1, 2], alors qu'inverser vers [1, 0, 2] ou similaire supprimerait les 4 min d'attente (gain < 300 s).
$matAttente4m = [
    'durations' => [
        [0.0, 5160.0, 5280.0, 6000.0],
        [5160.0, 0.0, 300.0, 600.0],
        [5280.0, 300.0, 0.0, 300.0],
        [6000.0, 600.0, 300.0, 0.0],
    ],
    'distances' => [
        [0.0, 50000.0, 52000.0, 60000.0],
        [50000.0, 0.0, 3000.0, 6000.0],
        [52000.0, 3000.0, 0.0, 3000.0],
        [60000.0, 6000.0, 3000.0, 0.0],
    ],
];
$providerAttente4m = new class($matAttente4m) implements RoutingProvider {
    public function __construct(private readonly array $m) {}
    public function matrix(array $points): array { return $this->m + ['source' => 'osrm']; }
    public function route(array $points): array { return ['distance' => 1000.0, 'duration' => 100.0, 'geometry' => [], 'legs' => []]; }
};
$stops3 = array_slice($stops8, 0, 3);
$optAttente4m = new OptimizationService($providerAttente4m, $solver14);
$sansCreneau4m = $optAttente4m->optimize($depot, $stops3, '2026-12-07T05:30:00+01:00', [600, 600, 600], [], false, null, [], true);
$avecAttente4m = $optAttente4m->optimize(
    $depot,
    $stops3,
    '2026-12-07T05:30:00+01:00',
    [600, 600, 600],
    [],
    false,
    null,
    [['start' => '07:00', 'end' => '10:00'], null, null],
    true
);
$check('Attente 4 min (< min_gain_s 5 min) sur 1er arrêt : ordre TSP conservé', $sansCreneau4m['order'] === $avecAttente4m['order']);

// 4. Multi-OSRM : panne du 1er serveur → bascule sur le 2e + cache 2e appel + double panne -> approx
$tmpDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'pl_osrm_test_' . bin2hex(random_bytes(4));
$cacheDir = $tmpDir . DIRECTORY_SEPARATOR . 'cache';
$throttleDir = $tmpDir . DIRECTORY_SEPARATOR . 'throttle';
$mockHttp = new class implements HttpClientInterface {
    public array $calls = [];
    public bool $failFirst = true;
    public bool $failAll = false;
    public array $mat = [];
    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        return ['status' => 500, 'body' => '', 'headers' => []];
    }
    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        $this->calls[] = $url;
        if ($this->failAll) {
            return ['status' => 503, 'body' => ''];
        }
        if ($this->failFirst && str_contains($url, 'fossgis.example')) {
            return ['status' => 502, 'body' => ''];
        }
        if (str_contains($url, '/table/v1/')) {
            return ['status' => 200, 'body' => json_encode(['code' => 'Ok', 'durations' => $this->mat['durations'], 'distances' => $this->mat['distances']])];
        }
        return ['status' => 200, 'body' => json_encode([
            'code' => 'Ok',
            'routes' => [['distance' => 1000, 'duration' => 100, 'geometry' => ['coordinates' => [[2.35, 48.85], [2.36, 48.86]]], 'legs' => []]],
        ])];
    }
};
$pts3 = [$depot, $stops8[0], $stops8[1]];
$mockHttp->mat = $buildMatrix($pts3);
$osrm = new OsrmClient(
    $mockHttp,
    new GlobalThrottle($throttleDir),
    [
        'base_urls' => ['https://fossgis.example/routed-car', 'https://demo.example'],
        'global_min_interval_s' => 0.0,
        'retry_delay_ms' => 0,
    ],
    new FileCache($cacheDir)
);

$res1 = (new OptimizationService($osrm, $solver14))->optimize($depot, [$stops8[0], $stops8[1]]);
$check('Panne 1er OSRM -> 2e utilisé, matrix_source = osrm', $res1['matrix_source'] === 'osrm' && count(array_filter($mockHttp->calls, static fn ($u) => str_contains($u, 'demo.example'))) >= 1);

$callsBeforeCache = count($mockHttp->calls);
$matCached = $osrm->matrix($pts3);
$check('2e appel matrice identique -> matrix_source = cache sans appel réseau', ($matCached['source'] ?? '') === 'cache' && count($mockHttp->calls) === $callsBeforeCache);

// Double panne -> approx
$mockHttpDown = new class implements HttpClientInterface {
    public function get(string $url, array $headers = [], int $timeout = 10): array { return ['status' => 503, 'body' => '', 'headers' => []]; }
    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array { return ['status' => 503, 'body' => '', 'headers' => []]; }
};
$osrmDown = new OsrmClient(
    $mockHttpDown,
    new GlobalThrottle($throttleDir),
    ['base_urls' => ['https://s1.example', 'https://s2.example'], 'global_min_interval_s' => 0.0, 'retry_delay_ms' => 0]
);
$resDown = (new OptimizationService($osrmDown, $solver14))->optimize($depot, [$stops8[0], $stops8[1]]);
$check('Double panne OSRM -> matrix_source = approx', $resDown['matrix_source'] === 'approx');

// Nettoyage dossier temp
$cleanDir = static function (string $dir) use (&$cleanDir): void {
    if (!is_dir($dir)) return;
    foreach (scandir($dir) ?: [] as $f) {
        if ($f === '.' || $f === '..') continue;
        $p = $dir . DIRECTORY_SEPARATOR . $f;
        if (is_dir($p)) $cleanDir($p);
        else @unlink($p);
    }
    @rmdir($dir);
};
$cleanDir($tmpDir);

echo PHP_EOL . "$checks contrôle(s), $failures échec(s)" . PHP_EOL;
exit($failures > 0 ? 1 : 0);
