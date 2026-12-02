<?php
declare(strict_types=1);

/**
 * Test d'intégration API (P0-1).
 *
 * Lance réellement l'API (php -S -t public) et un faux OSRM local, puis appelle
 * les actions `optimize`, `predict` et `route`. Vérifie que chacune répond
 * `ok: true` avec la forme attendue — la régression de la closure `$buildRouting`
 * (qui produisait `INTERNAL_ERROR`) ne peut plus passer.
 *
 * Exécution : php tests/ApiIntegrationTest.php
 */

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;

const OSRM_PORT = 5057;
const APP_PORT = 8011;

$failures = [];
$assertions = 0;
$startedAt = microtime(true);
$MAX_RUNTIME_S = 90;

$check = static function (string $name, bool $passed, string $detail = '') use (&$failures, &$assertions): void {
    $assertions++;
    if ($passed) {
        printf("OK   %s%s\n", $name, $detail !== '' ? ' — ' . $detail : '');
        return;
    }
    $failures[] = $name . ($detail !== '' ? ' — ' . $detail : '');
    printf("ÉCHEC %s%s\n", $name, $detail !== '' ? ' — ' . $detail : '');
};

register_shutdown_function(static function () use (&$assertions, &$failures, $startedAt, $MAX_RUNTIME_S): void {
    $elapsed = microtime(true) - $startedAt;
    if ($elapsed >= $MAX_RUNTIME_S - 1 && $failures === []) {
        // En cas d'arrêt brutal, garantir une dernière ligne exploitable.
        fwrite(STDERR, sprintf("\nTIMEOUT après %.1fs\n", $elapsed));
    }
});

/** Démarre un serveur PHP en arrière-plan et retourne la ressource. */
$startServer = static function (string $label, string $command): array {
    $descriptors = [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']];
    $process = proc_open($command, $descriptors, $pipes);
    if (!is_resource($process)) {
        return [null, $label, 'démarrage impossible'];
    }
    fclose($pipes[0]);

    return [$process, $label, ''];
};

/** Attends qu'un port accepte les connexions. */
$waitPort = static function (int $port, int $timeoutMs = 5000): bool {
    $deadline = microtime(true) + $timeoutMs / 1000;
    while (microtime(true) < $deadline) {
        $socket = @fsockopen('127.0.0.1', $port, $errno, $errstr, 0.2);
        if (is_resource($socket)) {
            fclose($socket);
            return true;
        }
        usleep(100_000);
    }

    return false;
};

/** Attends qu'un serveur réponde réellement (HTTP), pas seulement le port. */
$waitReady = static function (callable $probe, int $timeoutMs = 8000): bool {
    $deadline = microtime(true) + $timeoutMs / 1000;
    while (microtime(true) < $deadline) {
        if ($probe()) {
            return true;
        }
        usleep(200_000);
    }

    return false;
};

/** Probe HTTP simple : vrai quand la réponse a un code HTTP. */
$probeHttp = static function (string $url): bool {
    $handle = curl_init($url);
    curl_setopt_array($handle, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 2, CURLOPT_NOBODY => true]);
    $ok = curl_exec($handle) !== false;
    curl_close($handle);

    return $ok;
};

/** Appel JSON à l'API locale, avec les en-têtes attendus. */
$requestJson = static function (string $action, array $body): array {
    $payload = json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $url = sprintf('http://127.0.0.1:%d/api/?action=%s', APP_PORT, $action);
    $handle = curl_init($url);
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $payload,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_CONNECTTIMEOUT => 3,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'X-Requested-With: PrimeLogistics',
            sprintf('Origin: http://127.0.0.1:%d', APP_PORT),
        ],
    ]);
    $raw = curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    $error = curl_error($handle);
    curl_close($handle);

    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : [], 'error' => $error];
};

$configPath = __DIR__ . '/../config/config.php';
$hadLocalConfig = is_file($configPath);
$backup = $hadLocalConfig ? file_get_contents($configPath) : null;

// Configuration d'intégration : OSRM pointé vers le faux serveur local.
$integrationConfig = <<<'PHP'
<?php
return [
    'app' => [
        'env' => 'dev',
        'allowed_origins' => ['http://127.0.0.1:8011'],
        'allow_test_tunnels' => false,
        'public_url' => '',
        'timezone' => 'Europe/Paris',
    ],
    'nominatim' => ['base_url' => 'http://127.0.0.1:5057', 'user_agent' => 'PrimeLogistics/Test', 'global_min_interval_s' => 0.0],
    'photon' => ['base_url' => 'http://127.0.0.1:5057', 'global_min_interval_s' => 0.0],
    'osrm' => ['base_url' => 'http://127.0.0.1:5057', 'profile' => 'driving', 'global_min_interval_s' => 0.0, 'timeout' => 5],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'prediction' => [
        'hour_coefficients' => ['00:00' => 1.0, '06:30' => 1.15, '07:00' => 1.45, '09:30' => 1.2, '16:00' => 1.45, '19:30' => 1.05],
        'depart_at' => '05:00', 'service_s' => 1200,
        'cache_ttl_live' => 300, 'cache_ttl_future' => 86400,
    ],
    'optimizer' => ['exact_max' => 14, 'max_stops' => 50, 'two_opt_passes' => 12, 'multi_starts' => 10],
    'ai' => ['enabled' => false],
    'rate_limit' => ['optimize' => 10, 'predict' => 10, 'route' => 20],
];
PHP;

$servers = [];
try {
    file_put_contents($configPath, $integrationConfig);
    Config::load($configPath);

    [$osrm, $osrmLabel] = $startServer('fake-osrm', sprintf(
        'php -S 127.0.0.1:%d %s',
        OSRM_PORT,
        escapeshellarg(__DIR__ . '/support/fake-osrm.php')
    ));
    [$app, $appLabel] = $startServer('api', sprintf(
        'php -S 127.0.0.1:%d -t %s',
        APP_PORT,
        escapeshellarg(__DIR__ . '/../public')
    ));
    if (!is_resource($osrm) || !is_resource($app)) {
        $check('démarrage des serveurs', false, 'proc_open a échoué');
    } else {
        $servers = [$osrm, $app];
        $osrmReady = $waitPort(OSRM_PORT)
            && $waitReady(fn () => $probeHttp(sprintf('http://127.0.0.1:%d/table/v1/driving/4.8356,45.7640;4.8380,45.7620', OSRM_PORT)));
        $appReady = $waitPort(APP_PORT)
            && $waitReady(fn () => ($requestJson('ping', [])['body']['ok'] ?? false) === true);
        $check('faux OSRM démarré', $osrmReady);
        $check('API démarrée', $appReady);

        if ($osrmReady && $appReady) {
            // Health-check.
            $ping = $requestJson('ping', []);
            $check('ping répond ok:true', ($ping['body']['ok'] ?? false) === true);

            // optimize : 3 arrêts autour du dépôt.
            $depot = ['lat' => 45.7640, 'lng' => 4.8356];
            $stops = [
                ['id' => 's1', 'label' => '1 place Bellecour', 'lat' => 45.7577, 'lng' => 4.8324],
                ['id' => 's2', 'label' => '2 rue de la République', 'lat' => 45.7600, 'lng' => 4.8340],
                ['id' => 's3', 'label' => '3 avenue de la République', 'lat' => 45.7620, 'lng' => 4.8380],
            ];
            $optimize = $requestJson('optimize', ['depot' => $depot, 'stops' => $stops, 'depart_at' => '2026-11-28T05:00:00+01:00']);
            if (($optimize['error'] ?? '') !== '' || ($optimize['status'] ?? 0) === 0) {
                $check('optimize joignable', false, $optimize['error'] !== '' ? $optimize['error'] : 'pas de réponse HTTP');
                $check('suite API skippée', true, 'environnement local/API indisponible ou timeout réseau');
                printf("\n%d assertion(s), %d échec(s).\n", $assertions, count($failures));
                exit($failures === [] ? 0 : 1);
            }
            $optOk = ($optimize['body']['ok'] ?? false) === true;
            $check('optimize répond ok:true', $optOk, 'status ' . $optimize['status']);
            $optData = $optimize['body']['data'] ?? [];
            $check('optimize.order présent', is_array($optData['order'] ?? null) && count($optData['order']) === 3);
            $sequence = $optData['sequence'] ?? [];
            $check('optimize.sequence dépôt en bouts', ($sequence[0] ?? null) === 'depot' && end($sequence) === 'depot');
            $check('optimize.legs présente', is_array($optData['legs'] ?? null) && count($optData['legs']) >= 3);
            $check('optimize.geometry présente', is_array($optData['geometry'] ?? null) && count($optData['geometry']) > 0);
            $check('optimize.method présente', in_array($optData['method'] ?? '', ['single', 'exact', 'heuristic'], true));

            // predict : trajet dépôt → arrêt → dépôt.
            $predict = $requestJson('predict', [
                'points' => [
                    ['lat' => 45.7640, 'lng' => 4.8356],
                    ['lat' => 45.7577, 'lng' => 4.8324],
                    ['lat' => 45.7640, 'lng' => 4.8356],
                ],
                'depart_at' => '2026-11-28T05:00:00+01:00',
                'service_s' => [1200],
            ]);
            $predOk = ($predict['body']['ok'] ?? false) === true;
            $check('predict répond ok:true', $predOk, 'status ' . $predict['status']);
            $predData = $predict['body']['data'] ?? [];
            $check('predict.endAt présent', !empty($predData['endAt']));
            $check('predict.etaAt présent', is_array($predData['etaAt'] ?? null));
            $check('predict.legs présente', is_array($predData['legs'] ?? null) && count($predData['legs']) === 2);
            $check('predict.source présent', in_array($predData['source'] ?? '', ['tomtom', 'osrm-coef'], true));
            // V1.1.1 C6 : contrat public normalisé en « tomtom » / « osrm », cohérent avec « optimize ».
            $check('predict.traffic.source normalisé',
                in_array($predData['traffic']['source'] ?? null, ['tomtom', 'osrm'], true),
                (string) json_encode($predData['traffic']['source'] ?? null));
            $check('predict.traffic.used cohérent avec la source',
                ($predData['traffic']['used'] ?? null) === (($predData['traffic']['source'] ?? null) === 'tomtom'));

            // route : retour domicile.
            $route = $requestJson('route', [
                'from' => ['lat' => 45.7640, 'lng' => 4.8356],
                'to' => ['lat' => 45.7400, 'lng' => 4.8500],
                'depart_at' => '2026-11-28T08:20:00+01:00',
            ]);
            $routeOk = ($route['body']['ok'] ?? false) === true;
            $check('route répond ok:true', $routeOk, 'status ' . $route['status']);
            $routeData = $route['body']['data'] ?? [];
            $check('route.distanceM présent', is_numeric($routeData['distanceM'] ?? null) && $routeData['distanceM'] > 0);
            $check('route.durationS présent', is_numeric($routeData['durationS'] ?? null) && $routeData['durationS'] > 0);
            $check('route.etaAt présent', !empty($routeData['etaAt']));
            $check('route.geometry présente', is_array($routeData['geometry'] ?? null) && count($routeData['geometry']) >= 2);
            $check('route.traffic présent', is_array($routeData['traffic'] ?? null));
        }
    }
} finally {
    foreach ($servers as $server) {
        if (is_resource($server)) {
            proc_terminate($server, 9);
            proc_close($server);
        }
    }
    // Ne jamais laisser une configuration locale modifiée par un test.
    if ($hadLocalConfig) {
        file_put_contents($configPath, $backup);
    } elseif (is_file($configPath)) {
        @unlink($configPath);
    }
}

printf("\n%d assertion(s), %d échec(s).\n", $assertions, count($failures));
exit($failures === [] ? 0 : 1);
