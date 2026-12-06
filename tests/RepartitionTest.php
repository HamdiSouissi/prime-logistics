<?php
declare(strict_types=1);

/**
 * Audit V1.3.1 (QUA-01) — RepartitionService, sans réseau ni MySQL.
 *
 * Un faux OSRM répond aux matrices et aux itinéraires (distance à vol d'oiseau
 * × 1,3, 40 km/h) ; TomTom est désactivé (provider « none »).
 * Contrôles : chaque point affecté une seule fois, une tournée par chauffeur,
 * bornes (1–10 chauffeurs, 1–99 points, chargement), chargement compté dans la
 * durée, niveau de charge, créneaux, évaluation sans redistribution.
 *
 * Exécution : php tests/RepartitionTest.php
 */
require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\RepartitionService;
use PrimeLogistics\Services\TomTomClient;
use PrimeLogistics\Services\TrafficQuota;
use PrimeLogistics\Services\TspSolver;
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
    echo 'OK ' . $label . PHP_EOL;
};

/** Faux OSRM : table et route à partir des coordonnées de l'URL. */
final class FauxOsrm implements HttpClientInterface
{
    public int $appels = 0;

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        $this->appels++;
        if (preg_match('#/(table|route)/v1/[a-z]+/([^?]+)#', $url, $m) !== 1) {
            return ['status' => 400, 'body' => '{}', 'headers' => []];
        }
        $points = array_map(static fn (string $p): array => array_map('floatval', explode(',', $p)), explode(';', $m[2]));
        $distance = static function (array $a, array $b): float {
            $dLat = deg2rad($b[1] - $a[1]);
            $dLng = deg2rad($b[0] - $a[0]);
            $h = sin($dLat / 2) ** 2 + cos(deg2rad($a[1])) * cos(deg2rad($b[1])) * sin($dLng / 2) ** 2;

            return 2 * 6371000 * asin(sqrt($h)) * 1.3;
        };
        $vitesse = 11.1; // m/s ≈ 40 km/h
        if ($m[1] === 'table') {
            $durees = [];
            $distances = [];
            foreach ($points as $i => $a) {
                foreach ($points as $j => $b) {
                    $distances[$i][$j] = $distance($a, $b);
                    $durees[$i][$j] = $distances[$i][$j] / $vitesse;
                }
            }

            return ['status' => 200, 'body' => json_encode(['code' => 'Ok', 'durations' => $durees, 'distances' => $distances]), 'headers' => []];
        }
        $legs = [];
        $total = 0.0;
        for ($i = 1; $i < count($points); $i++) {
            $d = $distance($points[$i - 1], $points[$i]);
            $total += $d;
            $legs[] = ['distance' => $d, 'duration' => $d / $vitesse, 'steps' => [['geometry' => ['coordinates' => [$points[$i - 1], $points[$i]]]]]];
        }

        return ['status' => 200, 'body' => json_encode(['code' => 'Ok', 'routes' => [[
            'distance' => $total, 'duration' => $total / $vitesse, 'geometry' => ['coordinates' => $points], 'legs' => $legs,
        ]]]), 'headers' => []];
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        throw new RuntimeException('POST inattendu');
    }
}

$http = new FauxOsrm();
$temp = sys_get_temp_dir() . '/prime-repartition-test-' . getmypid();
$throttle = new GlobalThrottle($temp . '/throttle');
$service = new RepartitionService(
    new OsrmClient($http, $throttle, ['base_url' => 'http://faux-osrm', 'global_min_interval_s' => 0.0]),
    new TomTomClient($http, $throttle, new TrafficQuota($temp . '/quota'), ['provider' => 'none'], 18000),
    new TspSolver(14, 12, 10),
    [],
    'Europe/Paris'
);

$depot = ['lat' => 45.7400, 'lng' => 4.8400];
$entreprise = ['duree_magasin_min' => 20, 'duree_boutique_min' => 5];
$point = static fn (int $i, float $lat, float $lng, string $type = 'magasin', ?string $debut = null, ?string $fin = null): array => [
    'id' => 'p' . $i, 'nom' => 'Point ' . $i, 'adresse' => $i . ' rue du Test, Lyon', 'lat' => $lat, 'lng' => $lng,
    'type' => $type, 'creneau_debut' => $debut, 'creneau_fin' => $fin, 'duree_apprise_min' => null,
];
$chauffeur = static fn (int $i, string $nom): array => ['id' => 'c' . $i, 'nom' => $nom];

// Deux grappes nettes (nord et sud du dépôt) : deux chauffeurs → deux zones.
$points = [];
mt_srand(7);
for ($i = 0; $i < 8; $i++) {
    $points[] = $point($i, 45.800 + mt_rand(0, 60) / 10000, 4.840 + mt_rand(0, 60) / 10000);
}
for ($i = 8; $i < 16; $i++) {
    $points[] = $point($i, 45.680 + mt_rand(0, 60) / 10000, 4.840 + mt_rand(0, 60) / 10000, $i % 3 === 0 ? 'boutique' : 'magasin');
}
$chauffeurs = [$chauffeur(1, 'Karim Alaoui'), $chauffeur(2, 'Nina Petit')];

$resultat = $service->calculer($depot, $points, $chauffeurs, $entreprise, '2026-12-08');
$tournees = $resultat['tournees'] ?? [];
$check('une tournée par chauffeur', count($tournees) === 2, (string) count($tournees));
$affectes = [];
foreach ($tournees as $t) {
    foreach ($t['arrets'] as $arret) {
        $affectes[] = (string) $arret['point_id'];
    }
}
sort($affectes);
$attendus = array_map(static fn (array $p): string => $p['id'], $points);
sort($attendus);
$check('chaque point affecté exactement une fois', $affectes === $attendus, count($affectes) . ' affectés');
$check('total_points cohérent', (int) ($resultat['total_points'] ?? 0) === 16);

// Zones compactes : chaque tournée reste d'un seul côté du dépôt.
$zonesNettes = true;
foreach ($tournees as $t) {
    $nord = 0;
    foreach ($t['arrets'] as $arret) {
        $nord += (float) $arret['lat'] > $depot['lat'] ? 1 : 0;
    }
    $zonesNettes = $zonesNettes && ($nord === 0 || $nord === count($t['arrets']));
}
$check('zones compactes : pas de tournée à cheval nord / sud', $zonesNettes);

// Chargement compté : départ = début + 30 min, durée ≥ conduite + sur place + chargement.
$t0 = $tournees[0];
$check('chargement 30 min : départ 05:30 après début 05:00', ($t0['debut'] ?? '') === '05:00' && ($t0['depart'] ?? '') === '05:30', ($t0['debut'] ?? '?') . ' → ' . ($t0['depart'] ?? '?'));
$check('durée = chargement + conduite + sur place (±2 min)', abs((int) $t0['duree_min'] - ((int) $t0['chargement_min'] + (int) $t0['conduite_min'] + (int) $t0['sur_place_min'])) <= 2,
    json_encode(array_intersect_key($t0, array_flip(['duree_min', 'chargement_min', 'conduite_min', 'sur_place_min']))));
$boutique = null;
foreach ($tournees as $t) {
    foreach ($t['arrets'] as $arret) {
        if ($arret['type'] === 'boutique') {
            $boutique = $arret;
        }
    }
}
$check('durée d’arrêt Boutique = 5 min', $boutique !== null && (int) $boutique['duree_arret_min'] === 5);
$check('niveau « ok » sous 7 h', ($t0['niveau'] ?? '') === 'ok' && (int) $t0['depassement_min'] === 0);

// Dépassement : un seul chauffeur, durée max 3 h → niveau alerte.
$seul = $service->calculer($depot, $points, [$chauffeurs[0]], $entreprise, '2026-12-08', '05:30', 180, 30);
$t = $seul['tournees'][0];
$check('un chauffeur, 3 h max : dépassement signalé', (int) $t['depassement_min'] > 0 && $t['niveau'] !== 'ok',
    $t['niveau'] . ' +' . $t['depassement_min'] . ' min');
$check('estimation du nombre de chauffeurs nécessaires ≥ 2', (int) ($seul['chauffeurs_min_estime'] ?? 0) >= 2, (string) ($seul['chauffeurs_min_estime'] ?? '?'));

// Créneau : un point « avant 06:00 » doit être servi tôt dans sa tournée.
$avecCreneau = $points;
$avecCreneau[3] = $point(3, 45.803, 4.843, 'magasin', null, '06:00');
$r = $service->calculer($depot, $avecCreneau, $chauffeurs, $entreprise, '2026-12-08');
$respecte = true;
foreach ($r['tournees'] as $tt) {
    foreach ($tt['arrets'] as $arret) {
        if ($arret['point_id'] === 'p3') {
            $respecte = $arret['arrivee_prevue'] <= '06:00';
        }
    }
}
$check('créneau « avant 06:00 » respecté', $respecte);

// Bornes d'entrée.
$erreur = static function (callable $appel): string {
    try {
        $appel();
    } catch (InvalidArgumentException $e) {
        return $e->getMessage();
    }

    return '';
};
$check('0 chauffeur refusé', $erreur(fn () => $service->calculer($depot, $points, [], $entreprise, '2026-12-08')) !== '');
$onze = array_map(static fn (int $i): array => ['id' => 'c' . $i, 'nom' => 'Chauffeur ' . $i], range(1, 11));
$check('11 chauffeurs refusés', $erreur(fn () => $service->calculer($depot, $points, $onze, $entreprise, '2026-12-08')) !== '');
$cent = array_map(static fn (int $i): array => ['id' => 'q' . $i, 'nom' => 'Q' . $i, 'lat' => 45.7 + $i / 10000, 'lng' => 4.8, 'type' => 'magasin', 'creneau_debut' => null, 'creneau_fin' => null, 'duree_apprise_min' => null, 'adresse' => ''], range(1, 100));
$check('100 points refusés (max 99)', $erreur(fn () => $service->calculer($depot, $cent, $chauffeurs, $entreprise, '2026-12-08')) !== '');
$check('aucun point refusé', $erreur(fn () => $service->calculer($depot, [], $chauffeurs, $entreprise, '2026-12-08')) !== '');
$check('chargement ≥ durée max refusé', $erreur(fn () => $service->calculer($depot, $points, $chauffeurs, $entreprise, '2026-12-08', '05:30', 120, 120)) !== '');
$check('date invalide refusée', $erreur(fn () => $service->calculer($depot, $points, $chauffeurs, $entreprise, '08/12/2026')) !== '');

// Évaluation : ajustement manuel, sans redistribution.
$pointsById = [];
foreach ($points as $p) {
    $pointsById[$p['id']] = $p;
}
$chauffeursById = ['c1' => $chauffeurs[0], 'c2' => $chauffeurs[1]];
$saisie = [];
foreach ($tournees as $tt) {
    $saisie[] = ['chauffeur_id' => $tt['chauffeur']['id'], 'point_ids' => array_map(static fn (array $a): string => (string) $a['point_id'], $tt['arrets'])];
}
// On déplace un point de la tournée 1 vers la tournée 2.
$deplace = array_pop($saisie[0]['point_ids']);
$saisie[1]['point_ids'][] = $deplace;
$evaluation = $service->evaluer($depot, $saisie, $pointsById, $chauffeursById, $entreprise, '2026-12-08', '05:30', 420, [0, 1]);
$ids2 = array_map(static fn (array $a): string => (string) $a['point_id'], $evaluation['tournees'][1]['arrets'] ?? []);
$check('évaluer : le point déplacé reste dans la tournée choisie', in_array($deplace, $ids2, true));
$check('évaluer : aucun point perdu', count($ids2) + count($evaluation['tournees'][0]['arrets'] ?? []) === 16);
$check('évaluer : chauffeur inconnu refusé', $erreur(fn () => $service->evaluer($depot, [['chauffeur_id' => 'zz', 'point_ids' => ['p1']]], $pointsById, $chauffeursById, $entreprise, '2026-12-08', '05:30', 420, [0])) !== '');

$check('initiales', RepartitionService::initiales('karim alaoui') === 'KA' && RepartitionService::initiales('') === '?');

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
