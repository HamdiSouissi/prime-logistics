<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\OptimizationService;
use PrimeLogistics\Services\OsrmClient;
use PrimeLogistics\Services\Prediction\LegTimer;
use PrimeLogistics\Services\Prediction\PredictionService;
use PrimeLogistics\Services\TomTomClient;
use PrimeLogistics\Services\TrafficQuota;
use PrimeLogistics\Services\TrafficUnavailableException;
use PrimeLogistics\Services\TspSolver;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\GlobalThrottle;
use PrimeLogistics\Support\HttpClientInterface;

/** Transport factice : les URL enregistrées ne sont jamais affichées (clé TomTom). */
final class FakeTrafficHttp implements HttpClientInterface
{
    private const TOMTOM_BODY = '{"routes":[{"summary":{"travelTimeInSeconds":600,"lengthInMeters":5000,'
        . '"trafficDelayInSeconds":60},"legs":[{"summary":{"travelTimeInSeconds":600,"lengthInMeters":5000}}]}]}';

    public int $tomtomCalls = 0;
    public int $osrmCalls = 0;
    /** @var list<string> */
    public array $urls = [];

    public function __construct(
        private readonly int $tomtomStatus = 200,
        private readonly string $tomtomBody = self::TOMTOM_BODY,
        private readonly bool $tomtomDown = false
    ) {
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        $this->urls[] = $url;
        if (str_contains($url, '/calculateRoute/')) {
            $this->tomtomCalls++;
            if ($this->tomtomDown) {
                // Panne réseau : le transport réel lève RuntimeException.
                throw new RuntimeException('Appel sortant impossible.');
            }

            return ['status' => $this->tomtomStatus, 'body' => $this->tomtomBody, 'headers' => []];
        }
        $this->osrmCalls++;

        return $this->osrmResponse($url);
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        throw new RuntimeException('Appel POST inattendu pendant un test de trafic.');
    }

    private function osrmResponse(string $url): array
    {
        $coordinates = self::coordinates($url);
        $steps = max(0, count($coordinates) - 1);
        $isTable = str_contains($url, '/table/');
        $durations = [];
        $distances = [];
        foreach ($coordinates as $from => $unusedFrom) {
            $durationRow = [];
            $distanceRow = [];
            foreach ($coordinates as $to => $unusedTo) {
                $gap = abs($from - $to);
                $durationRow[] = 100.0 * $gap;
                $distanceRow[] = 1000.0 * $gap;
            }
            $durations[] = $durationRow;
            $distances[] = $distanceRow;
        }

        $payload = $isTable
            ? ['code' => 'Ok', 'durations' => $durations, 'distances' => $distances]
            : ['code' => 'Ok', 'routes' => [[
                'distance' => 1000.0 * $steps,
                'duration' => 100.0 * $steps,
                'geometry' => ['coordinates' => $coordinates],
            ]]];

        return ['status' => 200, 'body' => (string) json_encode($payload), 'headers' => []];
    }

    /** @return list<array{0: float, 1: float}> */
    private static function coordinates(string $url): array
    {
        $path = (string) parse_url($url, PHP_URL_PATH);
        $position = strpos($path, '/driving/');
        if ($position === false) {
            return [];
        }
        $coordinates = [];
        foreach (explode(';', substr($path, $position + strlen('/driving/'))) as $pair) {
            $parts = explode(',', $pair, 2);
            if (count($parts) !== 2 || !is_numeric($parts[0]) || !is_numeric($parts[1])) {
                continue;
            }
            $coordinates[] = [(float) $parts[0], (float) $parts[1]];
        }

        return $coordinates;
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

/** Répertoires isolés pour le cache, le quota et les verrous. */
$directories = [];
$makeDirectory = static function () use (&$directories): string {
    $directory = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-logistics-traffic-'
        . bin2hex(random_bytes(6));
    mkdir($directory, 0775, true);
    $directories[] = $directory;

    return $directory;
};
register_shutdown_function(static function () use (&$directories): void {
    foreach ($directories as $directory) {
        if (!is_dir($directory)) {
            continue;
        }
        foreach (glob($directory . DIRECTORY_SEPARATOR . '*') ?: [] as $entry) {
            if (is_dir($entry)) {
                foreach (glob($entry . DIRECTORY_SEPARATOR . '*') ?: [] as $file) {
                    if (is_file($file)) {
                        unlink($file);
                    }
                }
                rmdir($entry);
                continue;
            }
            if (is_file($entry)) {
                unlink($entry);
            }
        }
        rmdir($directory);
    }
});

/** @return array{osrm: OsrmClient, quota: TrafficQuota, tomtom: TomTomClient, timer: LegTimer} */
$buildServices = static function (
    string $directory,
    FakeTrafficHttp $http,
    array $traffic,
    int $monthlyQuota = 1000
): array {
    $throttle = new GlobalThrottle($directory . DIRECTORY_SEPARATOR . 'throttle');
    $osrm = new OsrmClient($http, $throttle, [
        'base_url' => 'https://router.project-osrm.org',
        'global_min_interval_s' => 0.0,
        'timeout' => 1,
    ]);
    $quota = new TrafficQuota($directory . DIRECTORY_SEPARATOR . 'quota', 'UTC');
    $tomtom = new TomTomClient(
        $http,
        $throttle,
        $quota,
        $traffic + ['global_min_interval_s' => 0.0, 'timeout' => 1],
        $monthlyQuota
    );
    $timer = new LegTimer(
        $tomtom,
        $osrm,
        new FileCache($directory . DIRECTORY_SEPARATOR . 'cache'),
        ['provider' => (string) ($traffic['provider'] ?? 'none')]
    );

    return ['osrm' => $osrm, 'quota' => $quota, 'tomtom' => $tomtom, 'timer' => $timer];
};

$from = ['lat' => 45.770, 'lng' => 4.830];
$to = ['lat' => 45.764, 'lng' => 4.835];
$depart = '2026-11-28T07:00:00+01:00';
$secret = 'cle-de-test-jamais-affichee';
$enabled = ['provider' => 'tomtom', 'tomtom_key' => $secret];
$disabled = ['provider' => 'none', 'tomtom_key' => $secret];

// Motif exact quand le fournisseur est désactivé.
$http = new FakeTrafficHttp();
$services = $buildServices($makeDirectory(), $http, $disabled);
$leg = $services['timer']->leg($from, $to, $depart);
$check('provider désactivé => reason disabled', $leg['reason'] === 'disabled');
$check('repli OSRM sans appel TomTom', $leg['source'] === 'osrm-coef'
    && $http->tomtomCalls === 0 && $http->osrmCalls === 1);

// Motif exact quand le quota de sécurité est épuisé.
$http = new FakeTrafficHttp();
$services = $buildServices($makeDirectory(), $http, $enabled, 1000);
$services['quota']->consume(950);
$leg = $services['timer']->leg($from, $to, $depart);
$check('quota épuisé => reason quota', $leg['reason'] === 'quota');
$check('quota épuisé : aucun appel HTTP TomTom', $http->tomtomCalls === 0 && $http->osrmCalls === 1);

// Motif exact sur erreur HTTP, puis repli OSRM avec coefficient horaire.
$http = new FakeTrafficHttp(500);
$services = $buildServices($makeDirectory(), $http, $enabled);
$leg = $services['timer']->leg($from, $to, $depart);
$check('erreur HTTP => reason error', $leg['reason'] === 'error');
$check('erreur HTTP : TomTom appelé puis OSRM en repli', $http->tomtomCalls === 1 && $http->osrmCalls === 1);
$check('repli OSRM applique le coefficient 07:00', abs($leg['durationS'] - 145.0) < 0.01
    && abs($leg['distanceM'] - 1000.0) < 0.01 && $leg['delayS'] === 0.0);

// V1.1.1 C6 : TomTomClient convertit la RuntimeException du transport en TrafficUnavailableException.
$http = new FakeTrafficHttp(tomtomDown: true);
$services = $buildServices($makeDirectory(), $http, $enabled);
$exception = null;
try {
    $services['tomtom']->route([$from, $to], $depart);
} catch (TrafficUnavailableException $caught) {
    $exception = $caught;
}
$check('TomTomClient lève TrafficUnavailableException quand le client HTTP lève RuntimeException',
    $exception instanceof TrafficUnavailableException && $exception->reason() === 'error'
    && $http->tomtomCalls === 1,
    $exception === null ? 'aucune exception' : $exception->reason());

// V1.1.1 C6 : TomTom injoignable (RuntimeException du transport) → repli OSRM silencieux.
$http = new FakeTrafficHttp(tomtomDown: true);
$services = $buildServices($makeDirectory(), $http, $enabled);
$leg = $services['timer']->leg($from, $to, $depart);
$check('TomTom injoignable => repli OSRM sans trafic en direct',
    $leg['source'] === 'osrm-coef' && $leg['reason'] === 'error' && $http->osrmCalls === 1,
    $leg['source'] . '/' . (string) $leg['reason']);

// Le motif est conservé dans le cache, sans nouvel appel réseau.
$http = new FakeTrafficHttp();
$services = $buildServices($makeDirectory(), $http, $disabled);
$first = $services['timer']->leg($from, $to, $depart);
$second = $services['timer']->leg($from, $to, $depart);
$check('cache avec raison', $second['cached'] === true && $second['reason'] === 'disabled'
    && $first['cached'] === false && $http->osrmCalls === 1 && $http->tomtomCalls === 0);

// Le mode OSRM seul ne touche jamais TomTom et possède sa propre clé de cache.
$http = new FakeTrafficHttp();
$services = $buildServices($makeDirectory(), $http, $enabled);
$osrmOnly = $services['timer']->leg($from, $to, $depart, false);
$osrmOnlyCalls = $http->tomtomCalls;
$live = $services['timer']->leg($from, $to, $depart, true);
$check('mode OSRM seul : aucun appel TomTom', $osrmOnly['source'] === 'osrm-coef'
    && $osrmOnly['reason'] === null && $osrmOnlyCalls === 0);
$check('clé de cache distincte selon le mode', $live['source'] === 'tomtom'
    && $live['cached'] === false && $http->tomtomCalls === 1);

// Règle d'économie PREDICTION §3.3 : > 20 arrêts ou > 70 % du quota.
$quota = new TrafficQuota($makeDirectory() . DIRECTORY_SEPARATOR . 'quota', 'UTC');
$check('20 arrêts et quota intact : trafic direct autorisé', $quota->shouldUseLive(1000, 20));
$check('21 arrêts : bascule en mode économie', !$quota->shouldUseLive(1000, 21));
$quota->consume(700);
$check('70 % exact : trafic direct autorisé', $quota->shouldUseLive(1000, 20));
$quota->consume(1);
$check('plus de 70 % : bascule en mode économie', !$quota->shouldUseLive(1000, 20));

// Optimisation économique : 3 ordres évalués sans TomTom, puis une seule prévision sur l'ordre retenu.
$http = new FakeTrafficHttp();
$services = $buildServices($makeDirectory(), $http, $enabled);
$prediction = new PredictionService($services['timer']);
$optimizer = new OptimizationService($services['osrm'], new TspSolver(14, 12, 10), $prediction);
$depot = ['id' => 'depot', 'label' => 'Dépôt', 'lat' => 45.770, 'lng' => 4.830];
$stops = [
    ['id' => 's1', 'label' => 'A', 'lat' => 45.760, 'lng' => 4.830],
    ['id' => 's2', 'label' => 'B', 'lat' => 45.765, 'lng' => 4.835],
    ['id' => 's3', 'label' => 'C', 'lat' => 45.770, 'lng' => 4.840],
];
$result = $optimizer->optimize($depot, $stops, $depart, [600, 600, 600], [], false);
$expectedCalls = count($stops) + 1;
$check('économie : aucun TomTom pour les 3 ordres, une prévision sur le retenu',
    $http->tomtomCalls === $expectedCalls, $http->tomtomCalls . ' appel(s) TomTom');
$check('économie : prévision finale bien obtenue avec TomTom',
    $result['traffic']['used'] === true && $result['prediction']['source'] === 'tomtom');
$check('mode économique sans motif d’indisponibilité', $result['traffic']['reason'] === null);
$check('optimize expose traffic.source = tomtom quand le direct fonctionne',
    $result['traffic']['source'] === 'tomtom', (string) json_encode($result['traffic']['source']));

// En mode direct, un motif d'erreur remonte jusqu'à optimize.
$http = new FakeTrafficHttp(500);
$services = $buildServices($makeDirectory(), $http, $enabled);
$optimizer = new OptimizationService(
    $services['osrm'],
    new TspSolver(14, 12, 10),
    new PredictionService($services['timer'])
);
$result = $optimizer->optimize($depot, $stops, $depart, [600, 600, 600], [], true);
$check('optimize propage le motif error', $result['traffic']['reason'] === 'error'
    && $result['traffic']['used'] === false);
// V1.1.1 C6 : contrat public « traffic.source » = osrm dès que le trafic direct manque.
$check('optimize expose traffic.source = osrm en repli', $result['traffic']['source'] === 'osrm',
    (string) json_encode($result['traffic']['source']));
$downHttp = new FakeTrafficHttp(tomtomDown: true);
$downServices = $buildServices($makeDirectory(), $downHttp, $enabled);
$downOptimizer = new OptimizationService(
    $downServices['osrm'],
    new TspSolver(14, 12, 10),
    new PredictionService($downServices['timer'])
);
$downResult = $downOptimizer->optimize($depot, $stops, $depart, [600, 600, 600], [], true);
$check('optimize reste calculé quand TomTom est injoignable',
    $downResult['traffic']['used'] === false && $downResult['traffic']['source'] === 'osrm'
    && $downResult['traffic']['reason'] === 'error');
$check('ancien motif générique supprimé', $result['traffic']['reason'] !== 'no-live-traffic');
$check('clé TomTom absente des réponses', !str_contains((string) json_encode($result), $secret));

// Contrats HTTP et libellé utilisateur.
$api = implode("\n", array_map('file_get_contents', [__DIR__ . '/../public/api/index.php', ...(glob(__DIR__ . '/../src/Api/*.php') ?: [])]));
$check('route expose traffic.reason', str_contains($api, "'reason' => \$trafficReason"));
$check('aucun motif générique dans le routeur', !str_contains($api, 'no-live-traffic'));
$check('quota lu dans la configuration', str_contains($api, "Config::get('traffic.monthly_quota'"));
$tourScreen = (string) file_get_contents(__DIR__ . '/../public/assets/js/screens/tour.js');
$check('libellé « Estimation sans trafic en direct » conservé',
    str_contains($tourScreen, 'Estimation sans trafic en direct'));

printf("\n%d assertions, %d échec(s)\n", $assertions, count($failures));
exit($failures === [] ? 0 : 1);
