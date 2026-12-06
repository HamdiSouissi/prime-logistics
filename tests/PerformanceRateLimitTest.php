<?php
declare(strict_types=1);

/**
 * Tests Lot A + Lot C — Limiteur par utilisateur, Server-Timing et 50 appels planning.week sans 429.
 *
 * Base `prime_logistics_perf_test`, serveur HTTP de test sur le port 8022.
 * MySQL absent : les tests RateLimiter unitaires tournent, le test HTTP est ignoré proprement.
 * Exécution : php tests/PerformanceRateLimitTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Security\RateLimiter;

const PERF_PORT = 8022;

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

// ------------------------------------------------ 1. RateLimiter unitaire
$rlDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-rl-unit-' . bin2hex(random_bytes(4));
$rl = new RateLimiter($rlDir);
$check('RL : user:1 autorisé 2 fois sur limite 2', $rl->allows('planning.week', 'user:1', 2) && $rl->allows('planning.week', 'user:1', 2));
$check('RL : user:1 bloqué au 3e appel', !$rl->allows('planning.week', 'user:1', 2));
$check('RL : Retry-After calculé >= 1 s', $rl->lastRetryAfter() >= 1 && $rl->lastRetryAfter() <= 60, (string) $rl->lastRetryAfter());
$check('RL : user:2 indépendant sur même action', $rl->allows('planning.week', 'user:2', 2));
foreach (glob($rlDir . '/*.json') ?: [] as $f) {
    @unlink($f);
}
@rmdir($rlDir);

// ------------------------------------------------ 2. Test HTTP + MySQL (50 appels planning.week)
$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    echo "MySQL indisponible : partie HTTP ignorée (config/config.php absent)\n";
    echo "Résultat : {$checks} vérifications, {$failures} échec(s).\n";
    exit($failures === 0 ? 0 : 1);
}
$rootConfig = require $configPath;
$db = $rootConfig['db'] ?? [];
try {
    $root = new PDO(
        sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306)),
        (string) ($db['user'] ?? 'root'),
        (string) ($db['password'] ?? ''),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );
} catch (Throwable $e) {
    echo 'MySQL indisponible : partie HTTP ignorée (' . $e->getMessage() . ")\n";
    echo "Résultat : {$checks} vérifications, {$failures} échec(s).\n";
    exit($failures === 0 ? 0 : 1);
}

$testDb = 'prime_logistics_perf_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo = new PDO(
    sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306), $testDb),
    (string) ($db['user'] ?? 'root'),
    (string) ($db['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
);
$migrations = glob(__DIR__ . '/../database/migrations/*.sql') ?: [];
sort($migrations);
foreach ($migrations as $file) {
    $pdo->exec((string) file_get_contents($file));
}

$entrepriseId = '11111111-1111-4111-8111-111111111199';
$admin1 = '22222222-2222-4222-8222-222222222291';
$admin2 = '22222222-2222-4222-8222-222222222292';
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$entrepriseId, 'Perf Test']);
$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$hash = password_hash('MotDePassePerf1', PASSWORD_DEFAULT);
$insUser->execute([$admin1, $entrepriseId, 'Admin Un', 'admin1@perf.test', $hash, 'admin']);
$insUser->execute([$admin2, $entrepriseId, 'Admin Deux', 'admin2@perf.test', $hash, 'admin']);

$cfgFile = testConfigFile('perf', '<?php return ' . var_export([
    'app' => [
        'env' => 'dev',
        'allowed_origins' => ['http://127.0.0.1:' . PERF_PORT],
        'allow_test_tunnels' => false,
        'timezone' => 'Europe/Paris',
    ],
    'db' => [
        'host' => $db['host'] ?? '127.0.0.1',
        'port' => (int) ($db['port'] ?? 3306),
        'name' => $testDb,
        'user' => (string) ($db['user'] ?? 'root'),
        'password' => (string) ($db['password'] ?? ''),
    ],
], true) . ';');

// Nettoyer les compteurs rate-limit avant le test.
$rlCacheDir = __DIR__ . '/../storage/cache/rate-limit';
foreach (glob($rlCacheDir . '/*.json') ?: [] as $f) {
    @unlink($f);
}

$server = testServerStart(
    PERF_PORT,
    ['-t', 'public'],
    ['PRIME_LOGISTICS_CONFIG' => $cfgFile],
    dirname(__DIR__)
);
if (!testServerWait($server)) {
    testServerStop($server);
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    fwrite(STDERR, "Serveur de test non prêt\n");
    exit(1);
}

$apiCall = static function (string $action, array $payload, ?string &$cookie): array {
    $headers = [
        'Content-Type: application/json',
        'X-Requested-With: PrimeLogistics',
        'Origin: http://127.0.0.1:' . PERF_PORT,
    ];
    if ($cookie !== null) {
        $headers[] = 'Cookie: ' . $cookie;
    }
    $ctx = stream_context_create([
        'http' => [
            'method' => 'POST',
            'header' => implode("\r\n", $headers),
            'content' => json_encode($payload),
            'ignore_errors' => true,
            'timeout' => 5.0,
        ],
    ]);
    $raw = file_get_contents('http://127.0.0.1:' . PERF_PORT . '/api/?action=' . urlencode($action), false, $ctx);
    $status = 0;
    $serverTiming = '';
    $retryAfter = null;
    foreach ($http_response_header ?? [] as $h) {
        if (preg_match('/^HTTP\/\S+\s+(\d+)/', $h, $m)) {
            $status = (int) $m[1];
        }
        if (stripos($h, 'Set-Cookie:') === 0 && preg_match('/Set-Cookie:\s*([^;]+)/i', $h, $m)) {
            $cookie = $m[1];
        }
        if (stripos($h, 'Server-Timing:') === 0) {
            $serverTiming = trim(substr($h, strlen('Server-Timing:')));
        }
        if (stripos($h, 'Retry-After:') === 0) {
            $retryAfter = (int) trim(substr($h, strlen('Retry-After:')));
        }
    }

    return [
        'status' => $status,
        'server_timing' => $serverTiming,
        'retry_after' => $retryAfter,
        'body' => json_decode((string) $raw, true) ?: [],
    ];
};

$cookie1 = null;
$login1 = $apiCall('auth.login', ['email' => 'admin1@perf.test', 'password' => 'MotDePassePerf1'], $cookie1);
$check('HTTP : connexion admin1 OK', $login1['status'] === 200 && !empty($login1['body']['ok']));

// 50 appels planning.week d'affilée sur différentes semaines
$statuses = [];
$timingsMs = [];
$hasServerTiming = true;
$baseDate = new DateTimeImmutable('today');
for ($i = 0; $i < 50; $i++) {
    $d = $baseDate->modify(($i % 10 - 5) . ' weeks')->format('Y-m-d');
    $res = $apiCall('planning.week', ['date' => $d], $cookie1);
    $statuses[] = $res['status'];
    if (preg_match('/total;dur=([\d.]+),\s*db;dur=([\d.]+),\s*auth;dur=([\d.]+)/', $res['server_timing'], $m)) {
        $timingsMs[] = (float) $m[1];
    } else {
        $hasServerTiming = false;
    }
}

$nb429 = count(array_filter($statuses, static fn (int $s): bool => $s === 429));
$nb200 = count(array_filter($statuses, static fn (int $s): bool => $s === 200));
sort($timingsMs);
$medianMs = $timingsMs !== [] ? $timingsMs[intdiv(count($timingsMs), 2)] : 9999.0;

$check('50 appels planning.week : aucun 429', $nb429 === 0 && $nb200 === 50, "200={$nb200}, 429={$nb429}");
$check('50 appels planning.week : Server-Timing présent partout', $hasServerTiming);
$check('50 appels planning.week : médiane < 100 ms', $medianMs < 100.0, sprintf('médiane=%.2f ms', $medianMs));

// Vérifie que la limite 240/min bloque bien au-delà de 240 pour user1, mais pas pour user2 (même IP)
for ($i = 50; $i < 240; $i++) {
    $apiCall('planning.week', ['date' => date('Y-m-d')], $cookie1);
}
$over = $apiCall('planning.week', ['date' => date('Y-m-d')], $cookie1);
$check('241e appel planning.week user1 → 429 + Retry-After', $over['status'] === 429 && $over['retry_after'] !== null && $over['retry_after'] >= 1, "status={$over['status']}");

$cookie2 = null;
$login2 = $apiCall('auth.login', ['email' => 'admin2@perf.test', 'password' => 'MotDePassePerf1'], $cookie2);
$res2 = $apiCall('planning.week', ['date' => date('Y-m-d')], $cookie2);
$check('admin2 sur même IP reste autorisé (clé par utilisateur)', $login2['status'] === 200 && $res2['status'] === 200, "status={$res2['status']}");

testServerStop($server);
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
@unlink($cfgFile);
foreach (glob($rlCacheDir . '/*.json') ?: [] as $f) {
    @unlink($f);
}

echo "Résultat : {$checks} vérifications, {$failures} échec(s).\n";
exit($failures === 0 ? 0 : 1);
