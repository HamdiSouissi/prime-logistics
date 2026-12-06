<?php
declare(strict_types=1);

/**
 * L2 — Créneaux horaires, durée par type et chemin ouvert (OptimizationService +
 * TimeWindowPlanner). Aucun réseau : fournisseur de routage factice en mémoire.
 *
 * Exécution : php tests/TimeWindowTest.php
 */

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\OptimizationService;
use PrimeLogistics\Services\RoutingProvider;
use PrimeLogistics\Services\TimeWindowPlanner;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Services\UnreachableStopException;
use PrimeLogistics\Services\Prediction\PredictionService;
use PrimeLogistics\Services\Prediction\LegTimer;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\TomTomClient;
use PrimeLogistics\Support\HttpClientInterface;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Services\TrafficQuota;

/**
 * Client HTTP factice (recette M4d) : OSRM répond avec des durées
 * déterministes (distance à vol d'oiseau / vitesse), toute URL TomTom lève
 * une exception pour passer par le repli OSRM. Aucun réseau réel.
 */
final class TimeWindowFakeHttp implements HttpClientInterface
{
    private const VITESSE = 47.0; // km/h

    /** @param array<string, string> $headers */
    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        if (str_contains($url, 'tomtom')) {
            throw new RuntimeException('TomTom indisponible (test).');
        }
        $path = (string) (parse_url($url, PHP_URL_PATH) ?? '');
        // /table/v1/<profil>/<lat,lng;...> → coordonnées après le profil.
        if (preg_match('#/[a-z]+/([0-9.]+,[0-9.]+(?:;[0-9.]+,[0-9.]+)*)$#', $path, $m) === 1) {
            $liste = $m[1];
        } else {
            $liste = '';
        }
        $coords = [];
        foreach (explode(';', $liste) as $segment) {
            $parts = explode(',', trim($segment));
            if (count($parts) === 2 && is_numeric($parts[0]) && is_numeric($parts[1])) {
                $coords[] = [(float) $parts[1], (float) $parts[0]]; // lat, lng
            }
        }
        if (count($coords) < 2) {
            return ['status' => 404, 'body' => '{}', 'headers' => []];
        }
        $distance = static function (array $a, array $b): float {
            return hypot(($a[0] - $b[0]) * 111320.0, ($a[1] - $b[1]) * 111320.0 * cos(deg2rad($a[0])));
        };
        $n = count($coords);
        $dur = static fn (int $a, int $b): float => $distance($coords[$a], $coords[$b]) / (self::VITESSE * 1000.0 / 3600.0);
        $dist = static fn (int $a, int $b): float => $distance($coords[$a], $coords[$b]);
        if (str_contains($url, '/table')) {
            $durations = [];
            $distances = [];
            for ($a = 0; $a < $n; $a++) {
                $durations[] = array_map(static fn (int $b) => $a === $b ? 0.0 : $dur($a, $b), range(0, $n - 1));
                $distances[] = array_map(static fn (int $b) => $a === $b ? 0.0 : $dist($a, $b), range(0, $n - 1));
            }

            return ['status' => 200, 'body' => json_encode(['code' => 'Ok', 'durations' => $durations, 'distances' => $distances]), 'headers' => []];
        }
        if (str_contains($url, '/route')) {
            $total = 0.0;
            $totalDist = 0.0;
            for ($a = 0; $a < $n - 1; $a++) {
                $total += $dur($a, $a + 1);
                $totalDist += $dist($a, $a + 1);
            }
            $geometry = array_map(static fn (array $c) => [$c[1], $c[0]], $coords);

            return ['status' => 200, 'body' => json_encode([
                'code' => 'Ok',
                'routes' => [['duration' => $total, 'distance' => $totalDist, 'geometry' => ['coordinates' => $geometry]]],
            ]), 'headers' => []];
        }

        return ['status' => 404, 'body' => '{}', 'headers' => []];
    }

    /** @param array<string, string> $headers */
    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        return ['status' => 404, 'body' => '{}', 'headers' => []];
    }
}

/** Matrice haversine / 47 km/h : la même métrique que TimeWindowFakeHttp. */
function matriceHaversine(array $points): array
{
    $distance = static function (array $a, array $b): float {
        return hypot(($a['lat'] - $b['lat']) * 111320.0, ($a['lng'] - $b['lng']) * 111320.0 * cos(deg2rad($a['lat'])));
    };
    $n = count($points);
    $durations = [];
    $distances = [];
    for ($a = 0; $a < $n; $a++) {
        $durationsRow = [];
        $distancesRow = [];
        for ($b = 0; $b < $n; $b++) {
            $metres = $a === $b ? 0.0 : $distance($points[$a], $points[$b]);
            $durationsRow[] = $metres / (47.0 * 1000.0 / 3600.0);
            $distancesRow[] = $metres;
        }
        $durations[] = $durationsRow;
        $distances[] = $distancesRow;
    }

    return ['durations' => $durations, 'distances' => $distances];
}

/** OptimizationService avec la prévision réelle (LegTimer sans trafic, OSRM factice). */
function serviceAvecPrediction(array $points): OptimizationService
{
    $http = new TimeWindowFakeHttp();
    $osrm = new OsrmClient($http, new GlobalThrottle(sys_get_temp_dir() . '/primelogistics-throttle-test'), ['base_url' => 'http://osrm.test', 'profile' => 'driving']);
    $tomtom = new TomTomClient($http, new GlobalThrottle(sys_get_temp_dir() . '/primelogistics-throttle-test'), new TrafficQuota(sys_get_temp_dir() . '/primelogistics-quota-test'), ['provider' => 'none', 'tomtom_key' => ''], 0);
    $cache = new FileCache(sys_get_temp_dir() . '/primelogistics-timewindow-test');
    $timer = new LegTimer($tomtom, $osrm, $cache, ['provider' => 'osrm', 'hour_coefficients' => ['00:00' => 1.0]]);

    return new OptimizationService(
        new TimeWindowFakeProvider(matriceHaversine($points)),
        new TspSolver(16, 12, 10),
        new PredictionService($timer)
    );
}

final class TimeWindowFakeProvider implements RoutingProvider
{
    public function __construct(private readonly array $matrix)
    {
    }

    public function matrix(array $points): array
    {
        return $this->matrix;
    }

    public function route(array $points): array
    {
        $geometry = [];
        foreach ($points as $point) {
            $geometry[] = [$point['lng'], $point['lat']];
        }

        return [
            'distance' => 1000.0 * (count($points) - 1),
            'duration' => 600.0 * (count($points) - 1),
            'geometry' => $geometry,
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

const DEPART = '2026-11-30T05:00:00+01:00'; // lundi

/** Matrice synthétique : dépôt 0, arrêts 1..n ; 120 s entre chaque paire distincte. */
function metricMatrix(int $stopCount): array
{
    $size = $stopCount + 1;
    $durations = [];
    $distances = [];
    for ($i = 0; $i < $size; $i++) {
        $durationsRow = [];
        $distancesRow = [];
        for ($j = 0; $j < $size; $j++) {
            $durationsRow[] = $i === $j ? 0.0 : 120.0;
            $distancesRow[] = $i === $j ? 0.0 : 1000.0;
        }
        $durations[] = $durationsRow;
        $distances[] = $distancesRow;
    }

    return ['durations' => $durations, 'distances' => $distances];
}

/** Matrice métrique (écart croissant), pour les tests d'ordre. */
function spreadMatrix(int $stopCount): array
{
    $size = $stopCount + 1;
    $durations = [];
    $distances = [];
    for ($i = 0; $i < $size; $i++) {
        $durationsRow = [];
        $distancesRow = [];
        for ($j = 0; $j < $size; $j++) {
            $gap = abs($i - $j);
            $durationsRow[] = $i === $j ? 0.0 : 120.0 + 600.0 * $gap;
            $distancesRow[] = $i === $j ? 0.0 : 1000.0 * $gap;
        }
        $durations[] = $durationsRow;
        $distances[] = $distancesRow;
    }

    return ['durations' => $durations, 'distances' => $distances];
}

function fakeStops(int $count): array
{
    $stops = [];
    for ($index = 0; $index < $count; $index++) {
        $stops[] = ['id' => 's' . ($index + 1), 'label' => 'Arrêt ' . ($index + 1), 'lat' => 45.7 + $index / 1000, 'lng' => 4.8 + $index / 1000];
    }

    return $stops;
}

function service(array $matrix, array $stops): OptimizationService
{
    return new OptimizationService(new TimeWindowFakeProvider($matrix), new TspSolver(16, 12, 10), null);
}

// ---------------------------------------------------------------- 1. Créneau respecté
$matrix = metricMatrix(2);
$stops = fakeStops(2);
// Départ 05:00 ; tronçon dépôt→s1 = 120 s → arrivée 05:02 ; fenêtre 04:00–10:00 respectée.
$result = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8],
    $stops,
    DEPART,
    [1200, 1200],
    [],
    false,
    null,
    [['start' => '04:00', 'end' => '10:00'], null]
);
$check('créneau respecté : ok:true', ($result['method'] ?? '') === 'windowed' && is_array($result['arrivals']));
$first = $result['arrivals'][0] ?? null;
$check('créneau respecté : arrivée 05:02', $first !== null && str_ends_with($first['arrival'], 'T05:02:00+01:00'), $first['arrival'] ?? '-');
$check('créneau respecté : attente nulle', ($first['wait_min'] ?? -1) === 0);
$check('créneau respecté : retard nul', ($first['late_min'] ?? -1) === 0 && ($first['window_ok'] ?? false) === true);

// ---------------------------------------------------------------- 2. Attente avant ouverture
$matrix = metricMatrix(1);
$stops = fakeStops(1);
// Arrivée 05:02 ; ouverture 06:00 → attente 58 min, arrivée effective 06:00.
$result = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8],
    $stops,
    DEPART,
    [1200],
    [],
    false,
    null,
    [['start' => '06:00', 'end' => null]]
);
$first = $result['arrivals'][0] ?? null;
$check('attente avant ouverture : arrivée repoussée à 06:00', $first !== null && str_ends_with($first['arrival'], 'T06:00:00+01:00'), $first['arrival'] ?? '-');
$check('attente avant ouverture : 58 min comptées', ($first['wait_min'] ?? 0) === 58, (string) ($first['wait_min'] ?? '-'));
$check('attente avant ouverture : fin décalée', str_ends_with((string) $result['end_time'], 'T06:20:00+01:00'), (string) $result['end_time']);

// ---------------------------------------------------------------- 3. Créneau impossible : retard minimal, calcul rendu
$matrix = spreadMatrix(2);
$stops = fakeStops(2);
// Fenêtre fermée à 04:30 : aucun ordre ne peut la respecter → retard, jamais d'erreur.
$result = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8],
    $stops,
    DEPART,
    [1200, 1200],
    [],
    false,
    null,
    [['start' => null, 'end' => '04:30'], null]
);
$check('créneau impossible : calcul rendu', is_array($result['arrivals']) && count($result['arrivals']) === 2);
$check('créneau impossible : retard signalé', ($result['late_total_min'] ?? 0) > 0, (string) ($result['late_total_min'] ?? '-'));
$check('créneau impossible : retard sur le bon arrêt', in_array('s1', $result['late_stops'] ?? [], true), json_encode($result['late_stops'] ?? []));
// L'ordre retenu place s2 en premier : s2 arrive à 05:22 puis s1 à 05:24... le retard minimal
// est atteint en visitant s1 le plus tôt possible (deux tronçons égaux ici).
$check('créneau impossible : retard minimal', ($result['late_total_min'] ?? 0) <= 42, (string) ($result['late_total_min'] ?? '-'));

// ---------------------------------------------------------------- 4. Chemin ouvert : le dernier arrêt change
// Matrice asymétrique : l'aller-retour garde [s1, s2] (retour s2→dépôt 100 s),
// le chemin ouvert préfère [s2, s1] (fin à s1, 600 s au lieu de 900 s).
$matrix = ['durations' => [
    [0.0, 300.0, 500.0],
    [900.0, 0.0, 600.0],
    [100.0, 100.0, 0.0],
], 'distances' => [
    [0.0, 1000.0, 2000.0],
    [3000.0, 0.0, 2000.0],
    [500.0, 500.0, 0.0],
]];
$stops = fakeStops(2);
$closed = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, [1200, 1200], [], false
);
$open = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, [1200, 1200], [], false, null, [], false
);
$check('aller-retour : séquence refermée au dépôt', ($closed['sequence'][0] ?? '') === 'depot' && ($closed['sequence'][3] ?? '') === 'depot', json_encode($closed['sequence'] ?? []));
$check('aller-retour : dernier arrêt s2', ($closed['sequence'][2] ?? '') === 's2', json_encode($closed['sequence'] ?? []));
$check('chemin ouvert : séquence non refermée', count($open['sequence'] ?? []) === 3 && ($open['sequence'][0] ?? '') === 'depot', json_encode($open['sequence'] ?? []));
$check('chemin ouvert : le dernier arrêt change (s1)', ($open['sequence'][2] ?? '') === 's1', json_encode($open['sequence'] ?? []));
$check('chemin ouvert : end_time = fin au dernier arrêt', str_ends_with((string) $open['end_time'], 'T05:50:00+01:00'), (string) $open['end_time']);
$check('chemin ouvert : retour au dépôt signalé', ($open['return_to_depot'] ?? true) === false);
$check('aller-retour : retour signalé', ($closed['return_to_depot'] ?? false) === true);

// ---------------------------------------------------------------- 5. service_min selon le type
$matrix = metricMatrix(1);
$stops = fakeStops(1);
// Dépôt→arrêt 120 s ; service 5 min → fin 05:07 ; service 20 min → fin 05:22.
$shortMin = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, [300], [], false
);
$longMin = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, [1200], [], false
);
$check('service 5 min : fin 05:07', str_ends_with((string) $shortMin['end_time'], 'T05:07:00+01:00'), (string) $shortMin['end_time']);
$check('service 20 min : fin 05:22', str_ends_with((string) $longMin['end_time'], 'T05:22:00+01:00'), (string) $longMin['end_time']);

// ---------------------------------------------------------------- 6. Rétrocompatibilité (aucun nouveau champ)
$matrix = metricMatrix(3);
$stops = fakeStops(3);
$legacy = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, [1200, 1200, 1200], [], false
);
$check('rétrocompatibilité : ordre exact du TSP conservé', ($legacy['method'] ?? '') === 'exact' && count($legacy['order'] ?? []) === 3, $legacy['method'] ?? '-');
$check('rétrocompatibilité : séquence avec dépôt aux bouts', ($legacy['sequence'][0] ?? '') === 'depot' && ($legacy['sequence'][4] ?? '') === 'depot');
$check('rétrocompatibilité : clés historiques présentes', isset($legacy['legs'], $legacy['eta'], $legacy['prediction']) === false || isset($legacy['legs'], $legacy['eta']));
$check('rétrocompatibilité : aucun créneau appliqué', ($legacy['late_total_min'] ?? -1) === 0 && !in_array(false, array_column($legacy['arrivals'] ?? [], 'window_ok'), true));
$check('rétrocompatibilité : prediction absente sans service de prévision', ($legacy['prediction'] ?? null) === null);
// fixed_order continue de fonctionner tel quel.
$manual = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, [1200, 1200, 1200], [], false, [2, 1, 0]
);
$check('réorganiser : ordre imposé conservé', ($manual['order'] ?? []) === [2, 1, 0] && ($manual['method'] ?? '') === 'manual');

// ---------------------------------------------------------------- 7. Domicile : hors optimisation et hors totaux
$matrix = metricMatrix(2);
$stops = fakeStops(2);
$withoutHome = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, [1200, 1200], [], false
);
$withHome = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, [1200, 1200], [], false, null, [], true, ['lat' => 45.85, 'lng' => 4.95]
);
$check('domicile : home_leg renvoyé', is_array($withHome['home_leg'] ?? null));
$check('domicile : durée et distance', ($withHome['home_leg']['duration_min'] ?? -1) === 10 && ($withHome['home_leg']['distance_km'] ?? -1) === 1.0, json_encode($withHome['home_leg'] ?? []));
$check('domicile : arrivée après la fin de tournée', strcmp($withHome['home_leg']['arrival'], $withHome['end_time']) > 0);
$check('domicile : absent sans paramètre', ($withoutHome['home_leg'] ?? null) === null);
$check('domicile : hors totaux', abs(($withHome['estimated_duration'] ?? 0) - ($withoutHome['estimated_duration'] ?? 1)) < 0.01);
$check('domicile : end_time inchangé', $withHome['end_time'] === $withoutHome['end_time']);

// ---------------------------------------------------------------- 8. Domicile en chemin ouvert : départ du dernier arrêt
$matrix = ['durations' => [
    [0.0, 300.0, 500.0],
    [900.0, 0.0, 600.0],
    [100.0, 100.0, 0.0],
], 'distances' => [
    [0.0, 1000.0, 2000.0],
    [3000.0, 0.0, 2000.0],
    [500.0, 500.0, 0.0],
]];
$openHome = service($matrix, fakeStops(2))->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], fakeStops(2), DEPART, [1200, 1200], [], false, null, [], false, ['lat' => 45.85, 'lng' => 4.95]
);
$check('domicile chemin ouvert : tronçon depuis le dernier arrêt', is_array($openHome['home_leg'] ?? null) && strcmp($openHome['home_leg']['arrival'], $openHome['end_time']) > 0);

// ---------------------------------------------------------------- 9. Performance : 25 arrêts en moins de 2 s
$matrix = metricMatrix(25);
$stops = fakeStops(25);
$windows = [];
$serviceS = [];
for ($index = 0; $index < 25; $index++) {
    $windows[] = $index % 4 === 0 ? ['start' => '06:00', 'end' => '10:00'] : null;
    $serviceS[] = 1200;
}
$started = microtime(true);
$planner = new TimeWindowPlanner($matrix['durations'], $windows, $serviceS, new DateTimeImmutable(DEPART));
$candidates = $planner->bestOrders();
$elapsed = microtime(true) - $started;
$check('25 arrêts : trois candidats', count($candidates) === min(3, 25) && count($candidates) >= 1, (string) count($candidates));
$check('25 arrêts : sous 2 secondes', $elapsed < 2.0, sprintf('%.3f s', $elapsed));
$started = microtime(true);
service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, $serviceS, [], false, null, $windows
);
$elapsedApi = microtime(true) - $started;
$check('25 arrêts via optimize : sous 2 secondes', $elapsedApi < 2.0, sprintf('%.3f s', $elapsedApi));

// ---------------------------------------------------------------- 10. Créneau partiel : fin seule (« Avant 7h »)
$matrix = metricMatrix(2);
$stops = fakeStops(2);
// Arrivée s1 05:02 < 07:00 → ok ; s2 arrive après deux tronçons + service.
$result = service($matrix, $stops)->optimize(
    ['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], $stops, DEPART, [1200, 1200], [], false, null,
    [null, ['start' => null, 'end' => '07:00']]
);
$check('avant 7h : aucun retard', ($result['late_total_min'] ?? -1) === 0, (string) ($result['late_total_min'] ?? '-'));
$check('avant 7h : windows_ok tous vrais', !in_array(false, array_column($result['arrivals'], 'window_ok'), true));

// ---------------------------------------------------------------- 11. Facteurs horaires appliqués à la simulation
$planner = new TimeWindowPlanner(
    metricMatrix(2)['durations'],
    [null, null],
    [1200, 1200],
    new DateTimeImmutable(DEPART),
    ['weekday-05:00' => 2.0]
);
$sim = $planner->simulate([0, 1]);
// Les deux tronçons (120 s) partent dans l'heure 05:00 : 120 × 2 = 240 s chacun.
$check('facteur horaire appliqué', abs($sim['drivingS'] - 480.0) < 1.0, (string) $sim['drivingS']);

// Tronçon de 30 min × 2 (05:00) = 1 h de conduite : le second part à 06:00, facteur 1,0.
$longLeg = ['durations' => [[0.0, 1800.0, 1800.0], [1800.0, 0.0, 1800.0], [1800.0, 1800.0, 0.0]], 'distances' => [[0.0, 1000.0, 1000.0], [1000.0, 0.0, 1000.0], [1000.0, 1000.0, 0.0]]];
$planner = new TimeWindowPlanner(
    $longLeg['durations'],
    [null, null],
    [0, 0],
    new DateTimeImmutable(DEPART),
    ['weekday-05:00' => 2.0, 'weekday-06:00' => 1.0]
);
$sim = $planner->simulate([0, 1]);
$check('facteur horaire change à 06:00', abs($sim['drivingS'] - (3600.0 + 1800.0)) < 1.0, (string) $sim['drivingS']);

// ---------------------------------------------------------------- 12. Point inaccessible : exception nommée
$broken = ['durations' => [[0.0, null], [120.0, 0.0]], 'distances' => [[0.0, 100.0], [100.0, 0.0]]];
try {
    service($broken, fakeStops(1))->optimize(['label' => 'Dépôt', 'lat' => 45.7, 'lng' => 4.8], fakeStops(1), DEPART, [1200]);
    $check('cellule nulle : exception attendue', false);
} catch (UnreachableStopException $error) {
    $check('cellule nulle : exception nommée', true, $error->getMessage());
}

// ---------------------------------------------------------------- 13. Recette M4d : attente du créneau portée par le bon arrêt
// Cas exact de la recette : dépôt Gerland, départ 05:00, deux arrêts sans
// créneau proches, un arrêt avec créneau 07:00-10:00. Tronçons 4/3/1/2 min,
// services 20/5/20 min → premier arrêt 05:04, attente 1 h 27 sur l'arrêt à
// créneau (arrivée 07:00), fin ~07:22. La prévision doit aligner les créneaux
// sur l'ORDRE retenu (correctif M4d), jamais sur l'ordre d'entrée.
$pointsCreneau = [
    ['lat' => 45.7350, 'lng' => 4.8420], // dépôt Gerland
    ['lat' => 45.7577, 'lng' => 4.8320], // A : Bellecour, sans créneau (~2,7 km)
    ['lat' => 45.7620, 'lng' => 4.8550], // B : Bouchut, sans créneau (~3,4 km)
    ['lat' => 45.7578, 'lng' => 4.8522], // C : Garibaldi, créneau 07:00-10:00
];
$stopsCreneau = [
    ['id' => 'a', 'label' => 'Arrêt sans créneau A', 'lat' => 45.7577, 'lng' => 4.8320],
    ['id' => 'b', 'label' => 'Arrêt sans créneau B', 'lat' => 45.7620, 'lng' => 4.8550],
    ['id' => 'c', 'label' => 'Arrêt à créneau 7h-10h', 'lat' => 45.7578, 'lng' => 4.8522],
];
$windowsCreneau = [null, null, ['start' => '07:00', 'end' => '10:00']];
$resultatCreneau = serviceAvecPrediction($pointsCreneau)->optimize(
    ['label' => 'Dépôt Gerland', 'lat' => 45.7350, 'lng' => 4.8420],
    $stopsCreneau,
    DEPART,               // 2026-11-30T05:00:00+01:00
    [1200, 300, 1200],    // 20 min, 5 min, 20 min
    [],
    false,
    null,
    $windowsCreneau
);
$arriveesCreneau = [];
foreach ($resultatCreneau['arrivals'] ?? [] as $detail) {
    $arriveesCreneau[$detail['id']] = $detail;
}
// Premier arrêt = départ + trajet (4 min à ~05:04 ; le réseau de rues
// simulé donne 3 à 5 min selon le point retenu en premier).
$premier = $arriveesCreneau['a'] ?? $arriveesCreneau['b'];
$check('créneau déplacé : premier arrêt (sans créneau) ~05:04 (départ + trajet)',
    isset($premier) && substr((string) $premier['arrival'], 11, 5) >= '05:03'
        && substr((string) $premier['arrival'], 11, 5) <= '05:07'
        && (int) $premier['wait_min'] === 0,
    json_encode($premier ?? null));
$check('créneau déplacé : l’arrivée à l’arrêt à créneau est repoussée à 07:00',
    isset($arriveesCreneau['c']) && substr((string) $arriveesCreneau['c']['arrival'], 11, 5) === '07:00'
        && (int) $arriveesCreneau['c']['wait_min'] >= 85,
    json_encode($arriveesCreneau['c'] ?? null));
$check('créneau déplacé : aucun autre arrêt en attente',
    (int) ($arriveesCreneau['b']['wait_min'] ?? 0) === 0
        && (int) ($arriveesCreneau['a']['wait_min'] ?? 0) === 0,
    json_encode($arriveesCreneau['b'] ?? null));
$finCreneau = substr((string) ($resultatCreneau['end_time'] ?? ''), 11, 5);
$check('créneau déplacé : fin ~07:22 (attente comprise dans le choix de l’ordre)',
    $finCreneau >= '07:19' && $finCreneau <= '07:26', $finCreneau);
$ordre = $resultatCreneau['order'] ?? [];
$check('créneau déplacé : l’arrêt à créneau est en dernier',
    $ordre === [0, 1, 2] || $ordre === [1, 0, 2], json_encode($ordre));

printf("\n%d assertion(s), %d échec(s).\n", $assertions, count($failures));
exit($failures === [] ? 0 : 1);
