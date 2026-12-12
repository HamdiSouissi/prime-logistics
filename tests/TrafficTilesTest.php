<?php
declare(strict_types=1);

// V1.3.3 — Tests du proxy de tuiles Traffic Flow TomTom (C6).
// Exécution : php tests/TrafficTilesTest.php

require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Services\TrafficTileService;
use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\HttpClientInterface;

$checks = 0;
$failures = 0;
$check = static function (string $label, bool $ok, string $detail = '') use (&$checks, &$failures): void {
    $checks++;
    if (!$ok) {
        $failures++;
        echo "ÉCHEC {$label}" . ($detail !== '' ? " — {$detail}" : '') . PHP_EOL;
        return;
    }
    echo "OK {$label}" . PHP_EOL;
};

final class FauxHttpTuiles implements HttpClientInterface
{
    public int $appels = 0;
    public string $derniereUrl = '';
    /** @var callable */
    private $handler;

    public function __construct(callable $handler)
    {
        $this->handler = $handler;
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        $this->appels++;
        $this->derniereUrl = $url;
        return ($this->handler)($url, $headers, $timeout);
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        return ['status' => 405, 'body' => '', 'headers' => []];
    }
}

$tmpRoot = sys_get_temp_dir() . '/pl_tiles_test_' . bin2hex(random_bytes(4));
$cacheDir = $tmpRoot . '/cache';
$quotaDir = $tmpRoot . '/quota';
$viderTmp = static function (string $dir): void {
    if (!is_dir($dir)) {
        return;
    }
    foreach (glob($dir . '/*') ?: [] as $f) {
        @unlink($f);
    }
};

// ---------------------------------------------------------------------------
// 1. Tests unitaires TrafficTileService avec client HTTP simulé
// ---------------------------------------------------------------------------
$check('validation : zoom 9 refusé', TrafficTileService::validerCoords('9', '0', '0') === null);
$check('validation : zoom 19 refusé', TrafficTileService::validerCoords('19', '0', '0') === null);
$check('validation : x hors bornes pour zoom 10 refusé', TrafficTileService::validerCoords('10', '1024', '0') === null);
$check('validation : y négatif refusé', TrafficTileService::validerCoords('12', '10', '-1') === null);
$check('validation : z=12 x=2048 y=1450 valide', TrafficTileService::validerCoords('12', '2048', '1450') === ['z' => 12, 'x' => 2048, 'y' => 1450]);

$pngExemple = "\x89PNG\r\n\x1a\n" . str_repeat('A', 32);

// Sans clé → null et 0 appel TomTom
$httpSansCle = new FauxHttpTuiles(static fn (): array => ['status' => 200, 'body' => $pngExemple, 'headers' => []]);
$srvSansCle = new TrafficTileService($httpSansCle, new FileCache($cacheDir), $quotaDir, '');
$check('sans clé → null (204)', $srvSansCle->obtenirTuile(12, 2100, 1460) === null && $httpSansCle->appels === 0);

// 2 appels identiques → 1 seul appel TomTom + 1 seul comptabilisé au quota
$viderTmp($cacheDir);
$viderTmp($quotaDir);
$httpOk = new FauxHttpTuiles(static fn (): array => ['status' => 200, 'body' => $pngExemple, 'headers' => []]);
$srvOk = new TrafficTileService($httpOk, new FileCache($cacheDir), $quotaDir, 'cle-tomtom-test', 6000);
$tuile1 = $srvOk->obtenirTuile(12, 2101, 1461);
$tuile2 = $srvOk->obtenirTuile(12, 2101, 1461);
$check('1er appel → PNG retourné, URL relative0 avec tileSize=256', $tuile1 === $pngExemple && str_contains($httpOk->derniereUrl, '/flow/relative0/12/2101/1461.png?tileSize=256&key='));
$check('2 appels identiques → 1 seul appel TomTom (cache 60 s)', $tuile2 === $pngExemple && $httpOk->appels === 1);
$check('compteur journalier → 1 tuile comptée (pas celle du cache)', $srvOk->utiliseesAujourdhui() === 1);

// Plafond atteint → null (204) sans appel TomTom
$viderTmp($cacheDir);
$viderTmp($quotaDir);
$httpPlafond = new FauxHttpTuiles(static fn (): array => ['status' => 200, 'body' => $pngExemple, 'headers' => []]);
$srvPlafond = new TrafficTileService($httpPlafond, new FileCache($cacheDir), $quotaDir, 'cle-tomtom-test', 2);
$check('plafond=2 : 1re tuile OK', $srvPlafond->obtenirTuile(12, 1, 1) === $pngExemple);
$check('plafond=2 : 2e tuile OK', $srvPlafond->obtenirTuile(12, 1, 2) === $pngExemple);
$check('plafond=2 : 3e tuile → null (204) et aucun appel TomTom', $srvPlafond->obtenirTuile(12, 1, 3) === null && $httpPlafond->appels === 2);

// Erreur HTTP TomTom → null (204)
$viderTmp($cacheDir);
$httpErr = new FauxHttpTuiles(static fn (): array => ['status' => 502, 'body' => 'bad', 'headers' => []]);
$srvErr = new TrafficTileService($httpErr, new FileCache($cacheDir), $quotaDir, 'cle-tomtom-test', 6000);
$check('erreur TomTom 502 → null (204)', $srvErr->obtenirTuile(12, 2, 2) === null);

$viderTmp($cacheDir);
$viderTmp($quotaDir);
@rmdir($cacheDir);
@rmdir($quotaDir);
@rmdir($tmpRoot);

// ---------------------------------------------------------------------------
// 2. Tests d'intégration HTTP (session, rôles, validation, 204 sans clé)
// ---------------------------------------------------------------------------
const TILE_TEST_PORT = 8032;

try {
    $root = new PDO('mysql:host=127.0.0.1;port=3306;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
} catch (Throwable $e) {
    echo 'ÉCHEC MySQL requis pour les tests HTTP : ' . $e->getMessage() . PHP_EOL;
    exit(1);
}

$testDb = 'prime_logistics_tiles_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo = new PDO(
    "mysql:host=127.0.0.1;port=3306;dbname={$testDb};charset=utf8mb4",
    'root',
    '',
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
);
$migrations = glob(__DIR__ . '/../database/migrations/*.sql') ?: [];
sort($migrations);
foreach ($migrations as $fichierMigration) {
    $pdo->exec((string) file_get_contents($fichierMigration));
}

$entId = '11111111-1111-4111-8111-111111111111';
$adminId = '22222222-2222-4222-8222-222222222222';
$chauffeurId = '33333333-3333-4333-8333-333333333333';
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')
    ->execute([$entId, 'Test Tuiles']);
$pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif) VALUES (?, ?, ?, ?, ?, ?, 1)')
    ->execute([$adminId, $entId, 'Admin', 'admin@test.fr', password_hash('MotDePasseAdmin', PASSWORD_DEFAULT), 'admin']);
$pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif) VALUES (?, ?, ?, ?, ?, ?, 1)')
    ->execute([$chauffeurId, $entId, 'Karim', 'karim@test.fr', password_hash('MotDePasseKarim', PASSWORD_DEFAULT), 'chauffeur']);

$testConfig = sprintf(<<<'PHP'
<?php
return [
    'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:%d'], 'allow_test_tunnels' => false, 'public_url' => '', 'timezone' => 'Europe/Paris'],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000, 'tiles_daily_limit' => 6000],
    'rate_limit' => ['auth' => ['login' => 100]],
    'db' => ['host' => '127.0.0.1', 'port' => 3306, 'name' => %s, 'user' => 'root', 'password' => ''],
];
PHP, TILE_TEST_PORT, var_export($testDb, true));
$testConfigPath = testConfigFile('traffic-tiles', $testConfig);
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
});

$server = testServerStart(TILE_TEST_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
$ready = testServerWait($server);
$check('serveur HTTP tuiles démarré', $ready);

$login = static function (string $email, string $password): string {
    $h = curl_init('http://127.0.0.1:' . TILE_TEST_PORT . '/api/?action=auth.login');
    $cookie = '';
    curl_setopt_array($h, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . TILE_TEST_PORT],
        CURLOPT_HEADERFUNCTION => static function ($ch, $line) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $cookie = $m[1];
            }
            return strlen($line);
        },
    ]);
    curl_exec($h);
    curl_close($h);
    return $cookie;
};

$getTileFull = static function (int $z, int $x, int $y, ?string $cookie = null): array {
    $headers = [
        'Referer: http://127.0.0.1:' . TILE_TEST_PORT . '/',
        'Sec-Fetch-Site: same-origin',
    ];
    if ($cookie !== null && $cookie !== '') {
        $headers[] = 'Cookie: pl_session=' . $cookie;
    }
    $h = curl_init('http://127.0.0.1:' . TILE_TEST_PORT . "/api/index.php?action=traffic.tile&z={$z}&x={$x}&y={$y}");
    curl_setopt_array($h, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER => true,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $raw = (string) curl_exec($h);
    $status = (int) curl_getinfo($h, CURLINFO_RESPONSE_CODE);
    curl_close($h);
    return ['status' => $status, 'raw' => $raw];
};
$getTile = static fn (int $z, int $x, int $y, ?string $cookie = null): int => $getTileFull($z, $x, $y, $cookie)['status'];

$cookieAdmin = $login('admin@test.fr', 'MotDePasseAdmin');
$cookieChauffeur = $login('karim@test.fr', 'MotDePasseKarim');

$sNoSession = $getTile(12, 2100, 1460, null);
$check('HTTP sans session → 401 refusé', $sNoSession === 401, 'HTTP ' . $sNoSession);

$sChauffeur = $getTile(12, 2100, 1460, $cookieChauffeur);
$check('HTTP chauffeur → 403 refusé', $sChauffeur === 403, 'HTTP ' . $sChauffeur);

$sZoom9 = $getTile(9, 250, 180, $cookieAdmin);
$check('HTTP admin zoom 9 → 400', $sZoom9 === 400, 'HTTP ' . $sZoom9);

$sZoom19 = $getTile(19, 100, 100, $cookieAdmin);
$check('HTTP admin zoom 19 → 400', $sZoom19 === 400, 'HTTP ' . $sZoom19);

$sXHorsLimite = $getTile(10, 1024, 0, $cookieAdmin);
$check('HTTP admin x hors limite (z=10, x=1024) → 400', $sXHorsLimite === 400, 'HTTP ' . $sXHorsLimite);

$repSansCle = $getTileFull(12, 2100, 1460, $cookieAdmin);
$check('HTTP admin sans clé TomTom → 204', $repSansCle['status'] === 204, 'HTTP ' . $repSansCle['status']);
$check('réponse HTTP ne fuit aucune clé TomTom', !str_contains($repSansCle['raw'], 'tomtom_key') && !str_contains($repSansCle['raw'], 'cle-tomtom-test'));

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
