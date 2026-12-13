<?php
declare(strict_types=1);

/**
 * Tests serveur V1.3.x — Réglages entreprise : mise à jour partielle sans écrasement
 * et atomicité de l'adresse du dépôt (422 VALIDATION si incomplète).
 * Base `prime_logistics_reglages_test`, serveur HTTP sur le port 8025.
 * Exécution : php tests/ReglagesEntrepriseTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Repositories\Repository;

const REGLAGES_PORT = 8035;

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

$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    echo "MySQL indisponible : suite ignorée (config/config.php absent)\n";
    exit(0);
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
    echo 'MySQL indisponible : suite ignorée (' . $e->getMessage() . ")\n";
    exit(0);
}

$testDb = 'prime_logistics_reglages_test';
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

$entId = Repository::uuid();
$adminId = Repository::uuid();
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$entId, 'Prime Réglages']);
$hash = password_hash('MotDePasseAdmin1', PASSWORD_DEFAULT);
$pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
)->execute([$adminId, $entId, 'Admin Réglages', 'admin.reglages@test.fr', $hash, 'admin']);

$testConfig = testConfigFile('reglages', "<?php\nreturn [\n"
    . "  'app' => ['env' => 'dev', 'public_url' => 'http://127.0.0.1:" . REGLAGES_PORT . "'],\n"
    . "  'db' => ['host' => " . var_export((string) ($db['host'] ?? '127.0.0.1'), true)
    . ", 'port' => " . (int) ($db['port'] ?? 3306)
    . ", 'name' => '{$testDb}', 'user' => " . var_export((string) ($db['user'] ?? 'root'), true)
    . ", 'password' => " . var_export((string) ($db['password'] ?? ''), true) . "],\n"
    . "  'osrm' => ['base_url' => 'http://127.0.0.1:5999'],\n"
    . "  'rate_limits' => ['login' => 100, 'default' => 500],\n"
    . "];\n");

$server = testServerStart(REGLAGES_PORT, ['-t', __DIR__ . '/../public'], ['PRIME_LOGISTICS_CONFIG' => $testConfig]);
register_shutdown_function(static function () use ($root, $testDb, $testConfig): void {
    @unlink($testConfig);
    try {
        $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    } catch (Throwable) {
    }
});

if (!testServerWait($server)) {
    echo "Impossible de démarrer le serveur HTTP de test.\n";
    exit(1);
}

$httpCall = static function (string $method, string $action, ?array $body = null, ?array $session = null): array {
    $headers = [
        'X-Requested-With: PrimeLogistics',
        'Origin: http://127.0.0.1:' . REGLAGES_PORT,
    ];
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
    }
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $setCookie = null;
    $ch = curl_init('http://127.0.0.1:' . REGLAGES_PORT . '/api/?action=' . urlencode($action));
    $opts = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_HEADERFUNCTION => static function ($h, $line) use (&$setCookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $setCookie = $m[1];
            }
            return strlen($line);
        },
    ];
    if ($method === 'POST') {
        $opts[CURLOPT_POST] = true;
        $opts[CURLOPT_POSTFIELDS] = json_encode($body ?? [], JSON_THROW_ON_ERROR);
    }
    curl_setopt_array($ch, $opts);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    return [
        'status' => $status,
        'body' => is_string($raw) ? (json_decode($raw, true) ?? []) : [],
        'cookie' => $setCookie,
    ];
};

$login = $httpCall('POST', 'auth.login', ['email' => 'admin.reglages@test.fr', 'password' => 'MotDePasseAdmin1']);
$admin = [
    'cookie' => (string) $login['cookie'],
    'csrf' => (string) ($login['body']['data']['csrf'] ?? ''),
];
$check('connexion admin réussie', $login['status'] === 200 && $admin['cookie'] !== '');

$assertReglages = static function (array $actual, array $expected) use ($check, &$labelSuffix): void {
    $ok = ($actual['depotLabel'] ?? null) === $expected['depotLabel']
        && abs((float) ($actual['depotLat'] ?? 0) - $expected['depotLat']) < 0.0001
        && abs((float) ($actual['depotLng'] ?? 0) - $expected['depotLng']) < 0.0001
        && ($actual['retourDepotDefaut'] ?? null) === $expected['retourDepotDefaut']
        && ($actual['dureeMagasinMin'] ?? null) === $expected['dureeMagasinMin']
        && ($actual['dureeBoutiqueMin'] ?? null) === $expected['dureeBoutiqueMin']
        && (
            $expected['heureDepartHabituelle'] === null
                ? array_key_exists('heureDepartHabituelle', $actual) && $actual['heureDepartHabituelle'] === null
                : str_starts_with((string) ($actual['heureDepartHabituelle'] ?? ''), $expected['heureDepartHabituelle'])
        );
    $check($labelSuffix, $ok, json_encode($actual, JSON_UNESCAPED_UNICODE));
};

// 1. Enregistrer le dépôt complet.
$depotLabel = '12 Rue de Gerland, 69007 Lyon';
$depotLat = 45.7364;
$depotLng = 4.8321;
$r = $httpCall('POST', 'settings.company.save', [
    'depot_label' => $depotLabel,
    'depot_lat' => $depotLat,
    'depot_lng' => $depotLng,
], $admin);
$check('1. dépôt enregistré (HTTP 200)', $r['status'] === 200 && ($r['body']['data']['saved'] ?? false) === true, 'HTTP ' . $r['status']);
$expected = [
    'depotLabel' => $depotLabel,
    'depotLat' => $depotLat,
    'depotLng' => $depotLng,
    'retourDepotDefaut' => false,
    'dureeMagasinMin' => 20,
    'dureeBoutiqueMin' => 10,
    'heureDepartHabituelle' => null,
];
$labelSuffix = '1b. réglages après dépôt';
$assertReglages($r['body']['data']['reglages'] ?? [], $expected);

// 2. Enregistrer heure_depart_habituelle seul → dépôt et défauts conservés.
$r = $httpCall('POST', 'settings.company.save', ['heure_depart_habituelle' => '06:30'], $admin);
$expected['heureDepartHabituelle'] = '06:30';
$labelSuffix = '2. heure_depart_habituelle conservant le dépôt et les autres réglages';
$check('2a. HTTP 200', $r['status'] === 200);
$assertReglages($r['body']['data']['reglages'] ?? [], $expected);

// 3. Enregistrer retour_depot_defaut seul → dépôt, heure et durées conservés.
$r = $httpCall('POST', 'settings.company.save', ['retour_depot_defaut' => true], $admin);
$expected['retourDepotDefaut'] = true;
$labelSuffix = '3. retour_depot_defaut conservant dépôt, heure et durées';
$check('3a. HTTP 200', $r['status'] === 200);
$assertReglages($r['body']['data']['reglages'] ?? [], $expected);

// 4. Enregistrer duree_magasin_min seul → tous les autres réglages conservés.
$r = $httpCall('POST', 'settings.company.save', ['duree_magasin_min' => 25], $admin);
$expected['dureeMagasinMin'] = 25;
$labelSuffix = '4. duree_magasin_min conservant tous les autres réglages';
$check('4a. HTTP 200', $r['status'] === 200);
$assertReglages($r['body']['data']['reglages'] ?? [], $expected);

// 5. Enregistrer duree_boutique_min seul → tous les autres réglages conservés.
$r = $httpCall('POST', 'settings.company.save', ['duree_boutique_min' => 15], $admin);
$expected['dureeBoutiqueMin'] = 15;
$labelSuffix = '5. duree_boutique_min conservant tous les autres réglages';
$check('5a. HTTP 200', $r['status'] === 200);
$assertReglages($r['body']['data']['reglages'] ?? [], $expected);

// 6. Vérifier auth.me : identique aux 7 valeurs attendues.
$me = $httpCall('POST', 'auth.me', [], $admin);
$labelSuffix = '6. auth.me reflète les 7 réglages complets';
$check('6a. auth.me HTTP 200', $me['status'] === 200);
$assertReglages($me['body']['data']['entreprise']['reglages'] ?? [], $expected);

// 7. Dépôt incomplet → 422 VALIDATION « Adresse du dépôt incomplète » sans modifier la base.
$incomplets = [
    'label seul' => ['depot_label' => 'Nouveau dépôt'],
    'label + lat sans lng' => ['depot_label' => 'Nouveau dépôt', 'depot_lat' => 48.85],
    'label non vide avec lat/lng null' => ['depot_label' => 'Nouveau dépôt', 'depot_lat' => null, 'depot_lng' => null],
];
foreach ($incomplets as $cas => $payload) {
    $r = $httpCall('POST', 'settings.company.save', $payload, $admin);
    $check(
        "7. dépôt incomplet ($cas) → 422 VALIDATION",
        $r['status'] === 422
            && ($r['body']['error']['code'] ?? '') === 'VALIDATION'
            && ($r['body']['error']['message'] ?? '') === 'Adresse du dépôt incomplète',
        'HTTP ' . $r['status'] . ' ' . json_encode($r['body'], JSON_UNESCAPED_UNICODE)
    );
}

// 8. Payload vide → 200 et aucun réglage écrasé.
$r = $httpCall('POST', 'settings.company.save', [], $admin);
$labelSuffix = '8. payload vide ne modifie rien';
$check('8a. HTTP 200', $r['status'] === 200);
$assertReglages($r['body']['data']['reglages'] ?? [], $expected);

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
