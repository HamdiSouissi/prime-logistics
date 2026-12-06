<?php
declare(strict_types=1);

/**
 * V1.3 Lot A0 — Prépare et nettoie la base de test `prime_logistics_maquette`
 * et un fichier de configuration temporaire (via testConfigFile).
 *
 * Usage :
 *   php tests/support/maquette-fixture.php setup <port>
 *   php tests/support/maquette-fixture.php cleanup
 */

require __DIR__ . '/test-server.php';

$mode = $argv[1] ?? '';
$projectRoot = dirname(__DIR__, 2);
$dbName = 'prime_logistics_maquette';

// Identifiants MySQL lus depuis config/config.php en mémoire (jamais affichés).
$configPath = $projectRoot . '/config/config.php';
$rootConfig = is_file($configPath) ? require $configPath : [];
$db = $rootConfig['db'] ?? [];
$host = (string) ($db['host'] ?? '127.0.0.1');
$port = (int) ($db['port'] ?? 3306);
$user = (string) ($db['user'] ?? 'root');
$pass = (string) ($db['password'] ?? '');

/** Exécute un script PHP enfant et lève une erreur explicite s'il échoue. */
function runPhpScript(array $cmd, string $cwd): void
{
    $descriptors = [
        0 => PHP_OS_FAMILY === 'Windows' ? ['file', 'NUL', 'r'] : ['file', '/dev/null', 'r'],
        1 => ['pipe', 'w'],
        2 => ['pipe', 'w'],
    ];
    $proc = proc_open($cmd, $descriptors, $pipes, $cwd);
    if (!is_resource($proc)) {
        fwrite(STDERR, 'Impossible de lancer ' . basename((string) ($cmd[1] ?? 'script')) . PHP_EOL);
        exit(1);
    }
    $out = stream_get_contents($pipes[1]);
    $err = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    $code = proc_close($proc);
    if ($code !== 0) {
        fwrite(STDERR, 'Échec ' . basename((string) ($cmd[1] ?? 'script')) . " (code {$code}) : {$err}{$out}\n");
        exit(1);
    }
}

if ($mode === 'cleanup') {
    try {
        $pdo = new PDO(
            sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $host, $port),
            $user,
            $pass,
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
        );
        $pdo->exec("DROP DATABASE IF EXISTS `{$dbName}`");
    } catch (Throwable) {
        // MySQL absent ou arrêté : rien à nettoyer côté base.
    }
    $argConfig = (string) ($argv[2] ?? '');
    if ($argConfig !== '') {
        $tempDir = realpath(sys_get_temp_dir());
        $dir = realpath(dirname($argConfig));
        if ($tempDir !== false && $dir !== false && str_starts_with($dir, $tempDir)) {
            @unlink($argConfig);
        }
    } else {
        @unlink(testConfigPath('maquette'));
    }
    echo json_encode(['ok' => true]) . PHP_EOL;
    exit(0);
}

if ($mode !== 'setup') {
    fwrite(STDERR, "Usage : php tests/support/maquette-fixture.php setup <port> | cleanup [config]\n");
    exit(1);
}

$appPort = (int) ($argv[2] ?? 0);
if ($appPort <= 0 || $appPort > 65535) {
    fwrite(STDERR, "Port invalide pour setup.\n");
    exit(1);
}

try {
    $root = new PDO(
        sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $host, $port),
        $user,
        $pass,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );
} catch (Throwable $e) {
    echo json_encode(['ok' => false, 'raison' => 'MySQL indisponible : ' . $e->getMessage()]) . PHP_EOL;
    exit(0);
}

$root->exec("DROP DATABASE IF EXISTS `{$dbName}`");
$root->exec("CREATE DATABASE `{$dbName}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

runPhpScript([PHP_BINARY, $projectRoot . '/scripts/migrate.php', '--name=' . $dbName], $projectRoot);
runPhpScript([PHP_BINARY, __DIR__ . '/seed-maquette.php', $dbName], $projectRoot);

$phpConfig = sprintf(
    <<<'PHP'
<?php
return [
    'app' => [
        'env' => 'prod',
        'allowed_origins' => ['http://127.0.0.1:%d'],
        'allow_test_tunnels' => false,
        'public_url' => '',
        'timezone' => 'Europe/Paris',
    ],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'map' => [
        'tiles_url' => 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}{r}.png',
        'attribution' => '© OpenStreetMap © CARTO',
        'api_key' => 'test-maquette',
        'fallback_url' => 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    ],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'rate_limit' => [
        'auth' => ['login' => 100, 'me' => 200],
        'tourtypes' => ['list' => 200, 'stats' => 200],
        'users' => ['list' => 200],
        'planning' => ['week' => 200],
    ],
    'db' => [
        'host' => %s,
        'port' => %d,
        'name' => %s,
        'user' => %s,
        'password' => %s,
    ],
];
PHP,
    $appPort,
    var_export($host, true),
    $port,
    var_export($dbName, true),
    var_export($user, true),
    var_export($pass, true)
);

$writtenConfig = testConfigFile('maquette', $phpConfig);

echo json_encode([
    'ok' => true,
    'db' => $dbName,
    'port' => $appPort,
    'config' => $writtenConfig,
]) . PHP_EOL;
