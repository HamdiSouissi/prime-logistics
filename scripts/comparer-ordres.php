<?php
declare(strict_types=1);

/**
 * Compare plusieurs ordres de tournée sur la matrice routière OSRM réelle.
 * N'écrit rien en base et n'affiche aucune adresse (uniquement les identifiants).
 *
 * Usage : php scripts/comparer-ordres.php chemin/vers/donnees.json
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;
use PrimeLogistics\Services\OrdreTourneeService;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\RouteCostMatrix;
use PrimeLogistics\Services\RoutingProvider;
use PrimeLogistics\Services\TourLegibility;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClient;

$fichier = $argv[1] ?? '';
if ($fichier === '' || !is_file($fichier)) {
    fwrite(STDERR, "Usage : php scripts/comparer-ordres.php <fichier.json>\n");
    exit(1);
}

$contenu = file_get_contents($fichier);
$data = is_string($contenu) ? json_decode($contenu, true) : null;
if (!is_array($data)
    || !is_array($data['depot'] ?? null)
    || !is_array($data['points'] ?? null)
    || !is_numeric($data['depot']['lat'] ?? null)
    || !is_numeric($data['depot']['lng'] ?? null)) {
    fwrite(STDERR, "JSON invalide : clés 'depot' et 'points' requises.\n");
    exit(1);
}

$depot = [
    'lat' => (float) $data['depot']['lat'],
    'lng' => (float) $data['depot']['lng'],
];
$points = [];
$indexParId = [];
foreach ($data['points'] as $idx => $pt) {
    if (!is_array($pt) || !isset($pt['id']) || !is_numeric($pt['lat'] ?? null) || !is_numeric($pt['lng'] ?? null)) {
        fwrite(STDERR, "Point invalide à l'index {$idx}.\n");
        exit(1);
    }
    $id = (string) $pt['id'];
    if (isset($indexParId[$id])) {
        fwrite(STDERR, "Identifiant de point dupliqué : {$id}.\n");
        exit(1);
    }
    $indexParId[$id] = count($points);
    $points[] = [
        'id' => $id,
        'lat' => (float) $pt['lat'],
        'lng' => (float) $pt['lng'],
    ];
}

if ($points === []) {
    fwrite(STDERR, "Aucun point fourni.\n");
    exit(1);
}

$allPoints = array_merge([$depot], array_map(
    static fn (array $p): array => ['lat' => $p['lat'], 'lng' => $p['lng']],
    $points
));

$throttle = new GlobalThrottle(__DIR__ . '/../storage/cache/throttle');
$http = new HttpClient();
$osrmCache = new FileCache(__DIR__ . '/../storage/cache/osrm-matrix');
$osrm = new OsrmClient($http, $throttle, (array) Config::get('osrm', []), $osrmCache);

try {
    $matrix = $osrm->matrix($allPoints);
} catch (\Throwable $error) {
    fwrite(STDERR, 'Erreur OSRM : ' . $error->getMessage() . "\n");
    exit(1);
}

$durations = $matrix['durations'] ?? [];
$distances = $matrix['distances'] ?? [];
$tuning = (array) Config::get('optimizer', []);
$weight = (float) ($tuning['distance_weight_s_per_km'] ?? 30);
$costMatrix = RouteCostMatrix::build($durations, $distances, $weight);
$legibility = new TourLegibility(
    (float) ($tuning['visual_tolerance_ratio'] ?? 0.015),
    (float) ($tuning['visual_tolerance_s'] ?? 60.0)
);

$memoryProvider = new class ($matrix) implements RoutingProvider {
    /** @param array<string, mixed> $matrix */
    public function __construct(private readonly array $matrix)
    {
    }

    public function matrix(array $points): array
    {
        return $this->matrix;
    }

    public function route(array $points): array
    {
        throw new \RuntimeException('Non utilisé dans comparer-ordres.');
    }
};

$tsp = new TspSolver(
    (int) ($tuning['exact_max'] ?? 14),
    (int) ($tuning['two_opt_passes'] ?? 12),
    (int) ($tuning['multi_starts'] ?? 10),
    (int) ($tuning['time_budget_ms'] ?? 1500)
);
$ordreService = new OrdreTourneeService($memoryProvider, $tsp, $tuning);
$nouveauIds = $ordreService->ordonner($depot, $points);

$ordres = is_array($data['ordres'] ?? null) ? $data['ordres'] : [];
$ordres['nouveau'] = $nouveauIds;

$sequenceSum = static function (array $mat, array $orderIdx): float {
    $total = 0.0;
    $prev = 0;
    foreach ($orderIdx as $stopIdx) {
        $next = $stopIdx + 1;
        $total += (float) ($mat[$prev][$next] ?? 0.0);
        $prev = $next;
    }
    $total += (float) ($mat[$prev][0] ?? 0.0);

    return $total;
};

printf("Source matrice : %s (%d arrêts, retour dépôt inclus)\n\n", (string) ($matrix['source'] ?? 'osrm'), count($points));
printf("%-10s | %-40s | %10s | %10s | %10s | %11s\n", 'Ordre', 'Séquence (IDs)', 'Durée(min)', 'Dist (km)', 'Coût (s)', 'Croisements');
printf("%s\n", str_repeat('-', 105));

$nouveauCrossings = 0;
foreach ($ordres as $nom => $ids) {
    if (!is_array($ids)) {
        continue;
    }
    $orderIdx = [];
    foreach ($ids as $id) {
        $sid = (string) $id;
        if (!isset($indexParId[$sid])) {
            fwrite(STDERR, "Ordre '{$nom}' : identifiant inconnu '{$sid}'.\n");
            exit(1);
        }
        $orderIdx[] = $indexParId[$sid];
    }
    $durS = $sequenceSum($durations, $orderIdx);
    $distM = $sequenceSum($distances, $orderIdx);
    $costS = $sequenceSum($costMatrix, $orderIdx);
    $cross = $legibility->crossings($allPoints, $orderIdx, true);
    if ($nom === 'nouveau') {
        $nouveauCrossings = $cross;
    }

    printf(
        "%-10s | %-40s | %10.2f | %10.2f | %10.1f | %11d\n",
        (string) $nom,
        implode(',', array_map('strval', $ids)),
        $durS / 60.0,
        $distM / 1000.0,
        $costS,
        $cross
    );
}

if ($nouveauCrossings > 0) {
    $tolRatio = (float) ($tuning['visual_tolerance_ratio'] ?? 0.015) * 100.0;
    $tolS = (float) ($tuning['visual_tolerance_s'] ?? 60.0);
    printf(
        "\nNote : %d croisement(s) conservé(s) sur 'nouveau' car leur suppression dépassait la tolérance (%.1f %% ou %.0f s).\n",
        $nouveauCrossings,
        $tolRatio,
        $tolS
    );
}
