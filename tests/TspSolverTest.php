<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\OptimizationService;
use PrimeLogistics\Services\RoutingProvider;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Services\UnreachableStopException;

/** Fournisseur de routage déterministe : aucun appel réseau dans les tests. */
final class FakeRoutingProvider implements RoutingProvider
{
    public int $matrixCalls = 0;
    public int $routeCalls = 0;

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

/** Matrice euclidienne synthétique, en mètres et en secondes (50 km/h). */
$buildMatrices = static function (int $stopCount, int $seed): array {
    mt_srand($seed);
    $points = [[0.0, 0.0]];
    for ($index = 0; $index < $stopCount; $index++) {
        $points[] = [mt_rand(-50_000, 50_000) / 1000, mt_rand(-50_000, 50_000) / 1000];
    }
    $durations = [];
    $distances = [];
    foreach ($points as $from) {
        $durationRow = [];
        $distanceRow = [];
        foreach ($points as $to) {
            $metres = sqrt(($from[0] - $to[0]) ** 2 + ($from[1] - $to[1]) ** 2) * 1000;
            $distanceRow[] = $metres;
            $durationRow[] = $metres / 13.9;
        }
        $durations[] = $durationRow;
        $distances[] = $distanceRow;
    }
    return [$durations, $distances];
};

/** Coût brut d'un ordre de passage, pour servir de référence indépendante. */
$cycleCost = static function (array $matrix, array $order): float {
    $points = array_merge([0], array_map(static fn (int $stop): int => $stop + 1, $order));
    $total = 0.0;
    $count = count($points);
    for ($index = 0; $index < $count; $index++) {
        $total += $matrix[$points[$index]][$points[($index + 1) % $count]];
    }
    return $total;
};

// 1. Held-Karp comparé à une énumération complète.
[$durations, $distances] = $buildMatrices(6, 41);
$solution = (new TspSolver(12))->solve($durations, $distances);
$stops = [0, 1, 2, 3, 4, 5];
$best = INF;
$permutations = static function (array $items) use (&$permutations): array {
    if (count($items) <= 1) {
        return [$items];
    }
    $result = [];
    foreach ($items as $index => $item) {
        $rest = $items;
        array_splice($rest, $index, 1);
        foreach ($permutations($rest) as $tail) {
            $result[] = array_merge([$item], $tail);
        }
    }
    return $result;
};
foreach ($permutations($stops) as $candidate) {
    $best = min($best, $cycleCost($durations, $candidate));
}
$check(
    'Held-Karp optimal (6 arrêts)',
    abs($solution['cost'] - $best) < 1e-6,
    sprintf('obtenu %.3f / référence %.3f', $solution['cost'], $best)
);
$check(
    'Tous les arrêts sont présents une seule fois',
    count($solution['order']) === 6 && count(array_unique($solution['order'])) === 6
);

// 2. Un seul arrêt : aller-retour direct, sans optimisation.
[$singleDurations, $singleDistances] = $buildMatrices(1, 7);
$provider = new FakeRoutingProvider($singleDurations, $singleDistances);
$service = new OptimizationService($provider, new TspSolver(12));
$depot = ['label' => 'Dépôt', 'lat' => 45.76, 'lng' => 4.83];
$oneStop = [['id' => 's1', 'label' => 'Unique', 'lat' => 45.75, 'lng' => 4.84]];
$single = $service->optimize($depot, $oneStop);
$check('Un seul arrêt sans optimisation', $single['method'] === 'single' && $single['order'] === [0]);
$check(
    'Dépôt premier et dernier avec un arrêt',
    $single['sequence'][0] === 'depot'
        && $single['sequence'][count($single['sequence']) - 1] === 'depot'
        && $single['sequence'][1] === 's1',
    implode(' → ', $single['sequence'])
);
$check('Deux appels OSRM (table puis route)', $provider->matrixCalls === 1 && $provider->routeCalls === 1);

// 3. Coordonnées en double et égales au dépôt.
$zeroDurations = [
    [0.0, 0.0, 0.0, 10.0],
    [0.0, 0.0, 0.0, 10.0],
    [0.0, 0.0, 0.0, 10.0],
    [10.0, 10.0, 10.0, 0.0],
];
$zeroSolver = (new TspSolver(12))->solve($zeroDurations, $zeroDurations);
$check(
    'Doublons et arrêt sur le dépôt',
    count($zeroSolver['order']) === 3
        && count(array_unique($zeroSolver['order'])) === 3
        && is_finite($zeroSolver['cost']),
    'ordre ' . implode(',', $zeroSolver['order'])
);

// 4. Matrice avec des valeurs nulles : nommer l'adresse concernée.
$nullDurations = [
    [0.0, 5.0, null, 4.0],
    [5.0, 0.0, 3.0, 2.0],
    [null, 3.0, 0.0, 6.0],
    [4.0, 2.0, 6.0, 0.0],
];
$nullProvider = new FakeRoutingProvider($nullDurations, $zeroDurations);
$nullService = new OptimizationService($nullProvider, new TspSolver(12));
$nullStops = [
    ['id' => 's1', 'label' => 'Rue des Halles', 'lat' => 45.75, 'lng' => 4.83],
    ['id' => 's2', 'label' => 'Rue inaccessible', 'lat' => 45.76, 'lng' => 4.84],
    ['id' => 's3', 'label' => 'Place Bellecour', 'lat' => 45.757, 'lng' => 4.832],
];
$caught = null;
try {
    $nullService->optimize($depot, $nullStops);
} catch (UnreachableStopException $error) {
    $caught = $error;
}
$check(
    'Matrice avec null : adresse nommée',
    $caught instanceof UnreachableStopException
        && $caught->stopLabel() === 'Rue inaccessible'
        && $caught->stopIndex() === 1
        && str_contains($caught->getMessage(), 'Rue inaccessible'),
    $caught?->getMessage() ?? 'aucune exception'
);

// 5. Ordre complet et dépôt aux deux extrémités sur une tournée synthétique.
[$manyDurations, $manyDistances] = $buildMatrices(8, 91);
$provider = new FakeRoutingProvider($manyDurations, $manyDistances);
$service = new OptimizationService($provider, new TspSolver(12));
$eightStops = [];
for ($index = 0; $index < 8; $index++) {
    $eightStops[] = [
        'id' => 's' . ($index + 1),
        'label' => 'Arrêt ' . ($index + 1),
        'lat' => 45.74 + $index * 0.002,
        'lng' => 4.82 + $index * 0.003,
    ];
}
$tour = $service->optimize($depot, $eightStops);
$check(
    'Tournée : dépôt en premier et en dernier',
    $tour['sequence'][0] === 'depot'
        && $tour['sequence'][count($tour['sequence']) - 1] === 'depot'
        && count($tour['sequence']) === 10
);
$check(
    'Tournée : huit arrêts uniques',
    count($tour['order']) === 8 && count(array_unique($tour['order'])) === 8
);
$check('Tournée : géométrie et totaux présents', $tour['geometry'] !== [] && $tour['distance'] > 0 && $tour['duration'] > 0);
$legsValid = count($tour['legs']) === 9;
foreach ($tour['legs'] as $leg) {
    $legsValid = $legsValid
        && isset($leg['from'], $leg['to'], $leg['duration_s'], $leg['distance_m'])
        && $leg['duration_s'] > 0
        && $leg['distance_m'] > 0
        && isset($leg['geometry'])
        && $leg['geometry'] !== [];
}
$check(
    'Contrat : un tronçon avec durée et distance par déplacement',
    $legsValid
        && $tour['legs'][0]['from'] === 'depot'
        && $tour['legs'][count($tour['legs']) - 1]['to'] === 'depot',
    count($tour['legs']) . ' tronçons'
);

// 6. Tableau de mesures : temps, mémoire et method attendue.
printf(
    "\n%-8s %-11s %-12s %-11s %-13s %-11s\n",
    'Arrêts', 'Méthode', 'Temps (ms)', 'Seuil (ms)', 'Mémoire (Mo)', 'Limite (Mo)'
);
$benchmarks = [
    [8, 'exact', 500.0, 128.0],
    [10, 'exact', 500.0, 128.0],
    [12, 'exact', 500.0, 128.0],
    [13, 'exact', 500.0, 128.0],
    [14, 'exact', 500.0, 128.0],
    [15, 'heuristic', 2000.0, 128.0],
    [25, 'heuristic', 2000.0, 128.0],
];
foreach ($benchmarks as [$count, $expectedMethod, $limitMs, $limitMemory]) {
    [$matrixDurations, $matrixDistances] = $buildMatrices($count, 2026 + $count);
    gc_collect_cycles();
    $before = memory_get_usage(true);
    memory_reset_peak_usage();
    $result = (new TspSolver(14, 12, 10))->solve($matrixDurations, $matrixDistances);
    $peakMemory = (memory_get_peak_usage(true) - $before) / 1_048_576;
    printf(
        "%-8d %-11s %-12.2f %-11.0f %-13.2f %-11.0f\n",
        $count,
        $result['method'],
        $result['computation_ms'],
        $limitMs,
        $peakMemory,
        $limitMemory
    );
    $check(
        sprintf('%d arrêts : %s sous les seuils', $count, $expectedMethod),
        $result['method'] === $expectedMethod
            && $result['computation_ms'] < $limitMs
            && $peakMemory < $limitMemory,
        sprintf('%.2f ms / %.2f Mo', $result['computation_ms'], $peakMemory)
    );
}

// 7. Qualité de l'heuristique face à l'optimum sur 20 instances de 12 arrêts.
$gaps = [];
for ($instance = 0; $instance < 20; $instance++) {
    [$matrixDurations, $matrixDistances] = $buildMatrices(12, 9000 + $instance);
    $exact = (new TspSolver(14))->solve($matrixDurations, $matrixDistances);
    $heuristic = (new TspSolver(1, 12, 10))->solve($matrixDurations, $matrixDistances);
    $gaps[] = ($heuristic['cost'] - $exact['cost']) / $exact['cost'] * 100;
}
$meanGap = array_sum($gaps) / count($gaps);
$maxGap = max($gaps);
printf(
    "\n20 instances de 12 arrêts : écart moyen %.3f %%, écart maximal %.3f %%\n",
    $meanGap,
    $maxGap
);
$check(
    'Écart moyen heuristique / exact < 1 %',
    count($gaps) === 20 && $meanGap < 1.0,
    sprintf('moyenne %.3f %%, maximum %.3f %%', $meanGap, $maxGap)
);

printf("\n%d assertions, %d échec(s)\n", $assertions, count($failures));
if ($failures !== []) {
    foreach ($failures as $failure) {
        fwrite(STDERR, 'ÉCHEC : ' . $failure . PHP_EOL);
    }
    exit(1);
}
echo "Tous les tests TspSolver sont verts.\n";
