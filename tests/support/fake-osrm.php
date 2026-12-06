<?php
declare(strict_types=1);

/**
 * Faux serveur OSRM local pour les tests d'intégration.
 *
 * Lancement :
 *   php -S 127.0.0.1:5005 tests/support/fake-osrm.php
 *
 * Il répond au format OSRM pour `/table/v1/...` et `/route/v1/...` avec des
 * durées et distances à vol d'oiseau (× 1,3, 30 km/h). Aucun appel réseau :
 * les tests d'intégration API (optimize, predict, route) s'appuient sur lui.
 */

const FAKE_FACTOR = 1.3;
const FAKE_SPEED_MPS = 30 * 1000 / 3600; // 30 km/h en m/s
const EARTH_RADIUS = 6371000.0;

/** Distance à vol d'oiseau entre deux points [lng, lat], en mètres. */
function fakeDistance(array $a, array $b): float
{
    $lat1 = deg2rad($a[1]);
    $lat2 = deg2rad($b[1]);
    $dLat = $lat2 - $lat1;
    $dLng = deg2rad($b[0] - $a[0]);
    $h = sin($dLat / 2) ** 2 + cos($lat1) * cos($lat2) * sin($dLng / 2) ** 2;

    return 2 * EARTH_RADIUS * asin(min(1.0, sqrt($h)));
}

/** Décode la liste `lng,lat;lng,lat;...` d'un chemin OSRM. */
function fakeParsePoints(string $segment): array
{
    $points = [];
    foreach (explode(';', $segment) as $pair) {
        $parts = explode(',', $pair);
        if (count($parts) !== 2) {
            continue;
        }
        $lng = (float) $parts[0];
        $lat = (float) $parts[1];
        if (filter_var($lng, FILTER_VALIDATE_FLOAT) !== false
            && filter_var($lat, FILTER_VALIDATE_FLOAT) !== false) {
            $points[] = [$lng, $lat];
        }
    }

    return $points;
}

function fakeSend(array $payload, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload);
}

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
// Le router `php -S` expose le chemin après le fichier router.
$path = preg_replace('#^/tests/support/fake-osrm\.php#', '', $path) ?: '/';

if (preg_match('#^/table/v1/[a-z]+/(.+)$#', $path, $match) === 1) {
    $points = fakeParsePoints($match[1]);
    $count = count($points);
    $durations = [];
    $distances = [];
    for ($i = 0; $i < $count; $i++) {
        $rowD = [];
        $rowM = [];
        for ($j = 0; $j < $count; $j++) {
            $d = $i === $j ? 0.0 : fakeDistance($points[$i], $points[$j]) * FAKE_FACTOR;
            $rowM[] = round($d, 1);
            $rowD[] = round($d / FAKE_SPEED_MPS, 1);
        }
        $distances[] = $rowM;
        $durations[] = $rowD;
    }
    fakeSend(['code' => 'Ok', 'durations' => $durations, 'distances' => $distances]);
    exit;
}

if (preg_match('#^/route/v1/[a-z]+/(.+)$#', $path, $match) === 1) {
    $points = fakeParsePoints($match[1]);
    $distance = 0.0;
    $coordinates = [];
    $legs = [];
    for ($i = 1; $i < count($points); $i++) {
        $legDistance = fakeDistance($points[$i - 1], $points[$i]) * FAKE_FACTOR;
        $distance += $legDistance;
        // D1 : chaque tronçon suit des « rues » en escalier (12 points), découpé en deux étapes
        // comme une réponse OSRM `steps=true`. Le tracé global est la concaténation des tronçons.
        $path = fakeStreetPath($points[$i - 1], $points[$i]);
        $half = intdiv(count($path), 2);
        $legs[] = [
            'distance' => round($legDistance, 1),
            'duration' => round($legDistance / FAKE_SPEED_MPS, 1),
            'steps' => [
                ['geometry' => ['type' => 'LineString', 'coordinates' => array_slice($path, 0, $half + 1)]],
                ['geometry' => ['type' => 'LineString', 'coordinates' => array_slice($path, $half)]],
            ],
        ];
        foreach ($path as $index => $pair) {
            if ($index === 0 && $coordinates !== []) {
                continue;
            }
            $coordinates[] = $pair;
        }
    }
    if ($coordinates === [] && $points !== []) {
        $coordinates[] = $points[0];
    }
    fakeSend([
        'code' => 'Ok',
        'routes' => [[
            'distance' => round($distance, 1),
            'duration' => round($distance / FAKE_SPEED_MPS, 1),
            'geometry' => ['type' => 'LineString', 'coordinates' => $coordinates],
            'legs' => $legs,
        ]],
    ]);
    exit;
}

/** Chemin en escalier entre deux points [lng, lat] : 12 points, extrémités exactes. */
function fakeStreetPath(array $from, array $to): array
{
    $path = [[$from[0], $from[1]]];
    $stairs = 5;
    for ($k = 1; $k <= $stairs; $k++) {
        $lng = $from[0] + ($to[0] - $from[0]) * $k / $stairs;
        $latPrevious = $from[1] + ($to[1] - $from[1]) * ($k - 1) / $stairs;
        $lat = $from[1] + ($to[1] - $from[1]) * $k / $stairs;
        $path[] = [round($lng, 6), round($latPrevious, 6)];
        $path[] = [round($lng, 6), round($lat, 6)];
    }
    $path[] = [$to[0], $to[1]];

    return $path;
}

fakeSend(['code' => 'NotFound', 'message' => 'Unknown route'], 404);
