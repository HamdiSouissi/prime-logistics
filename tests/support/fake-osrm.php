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
    for ($i = 0; $i < count($points); $i++) {
        $coordinates[] = [$points[$i][0], $points[$i][1]];
        if ($i > 0) {
            $distance += fakeDistance($points[$i - 1], $points[$i]) * FAKE_FACTOR;
        }
    }
    fakeSend([
        'code' => 'Ok',
        'routes' => [[
            'distance' => round($distance, 1),
            'duration' => round($distance / FAKE_SPEED_MPS, 1),
            'geometry' => ['type' => 'LineString', 'coordinates' => $coordinates],
        ]],
    ]);
    exit;
}

fakeSend(['code' => 'NotFound', 'message' => 'Unknown route'], 404);
