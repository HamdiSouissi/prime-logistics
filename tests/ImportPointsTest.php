<?php
declare(strict_types=1);

/** V1.6.1 — places.import et export/réimport. Base `prime_logistics_test`, port 8056. */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Services\ScheduleFileService;

const IP_PORT = 8056;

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

$testDb = 'prime_logistics_test';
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

$uuid = static fn (): string => sprintf('%08x-%04x-4%03x-8%03x-%012x', random_int(0, 0x7fffffff), random_int(0, 0xffff), random_int(0, 0xfff), random_int(0, 0xfff), random_int(0, 0x7fffffff));
$ENT = $uuid();
$ENT2 = $uuid();
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?), (?, ?)')->execute([$ENT, 'Entreprise IP', $ENT2, 'Autre']);
$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
foreach ([['admin', $ENT], ['preparateur', $ENT], ['chauffeur', $ENT]] as [$role, $ent]) {
    $insUser->execute([$uuid(), $ent, $role, $role . '@test.fr', password_hash('SecretTest1', PASSWORD_DEFAULT), $role]);
}
$insUser->execute([$uuid(), $ENT2, 'autre', 'autre@test.fr', password_hash('SecretTest1', PASSWORD_DEFAULT), 'admin']);

// Configuration avec OSRM sur un port fermé (127.0.0.1:5059) pour vérifier le repli propre
$testConfig = sprintf(<<<'PHP'
<?php
return [
    'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:%d'], 'allow_test_tunnels' => false, 'public_url' => '', 'timezone' => 'Europe/Paris'],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'rate_limit' => ['auth' => ['login' => 200]],
    'db' => ['host' => %s, 'port' => %d, 'name' => %s, 'user' => %s, 'password' => %s],
];
PHP, IP_PORT, var_export((string) ($db['host'] ?? '127.0.0.1'), true), (int) ($db['port'] ?? 3306),
    var_export($testDb, true), var_export((string) ($db['user'] ?? 'root'), true), var_export((string) ($db['password'] ?? ''), true));
$testConfigPath = testConfigFile('import-points', $testConfig);
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
});

$server = testServerStart(IP_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
if (!testServerWait($server)) {
    echo "Serveur de test non démarré\n";
    exit(1);
}

$post = static function (string $action, array $body, ?array $session = null, bool $avecCsrf = true): array {
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . IP_PORT];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        if ($avecCsrf) {
            $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
        }
    }
    $ch = curl_init('http://127.0.0.1:' . IP_PORT . '/api/?action=' . $action);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 30,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_PROXY => '',
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : [], 'raw' => (string) $raw];
};
$code = static fn (array $r): string => (string) ($r['body']['error']['code'] ?? '');

$login = static function (string $email, string $password): array {
    $ch = curl_init('http://127.0.0.1:' . IP_PORT . '/api/?action=auth.login');
    $cookie = null;
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_PROXY => '',
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . IP_PORT],
        CURLOPT_HEADERFUNCTION => static function ($ch, $line) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $cookie = $m[1];
            }

            return strlen($line);
        },
    ]);
    $raw = curl_exec($ch);
    curl_close($ch);
    $body = is_string($raw) ? json_decode($raw, true) : [];

    return ['cookie' => (string) $cookie, 'csrf' => (string) ($body['data']['csrf'] ?? '')];
};

$sAdmin = $login('admin@test.fr', 'SecretTest1');
$sPrep = $login('preparateur@test.fr', 'SecretTest1');
$sChauf = $login('chauffeur@test.fr', 'SecretTest1');
$sAutre = $login('autre@test.fr', 'SecretTest1');

$ligne = static fn (string $nom, ?string $tournee, float $lat, array $plus = []): array => $plus + [
    'tournee' => $tournee, 'nom' => $nom, 'numero' => '1040', 'adresse' => '198 Rue de Crimée, 75019 Paris',
    'lat' => $lat, 'lng' => 0.68, 'type' => 'magasin', 'enseigne' => 'franprix',
    'creneau_debut' => '07:00', 'creneau_fin' => '10:00', 'telephone' => '+33 1 23', 'email' => 'a@exemple.fr', 'informations' => 'Code 12',
];
$lot = [
    $ligne('Franprix Crimée', 'Tournée A', 48.89),
    $ligne('Franprix Crimée', 'Tournée B', 48.89),
    $ligne('Autre magasin', null, 48.89),
    $ligne('Sans tournée', null, 48.80),
];
$compte = static fn (string $sql): int => (int) $pdo->query($sql)->fetchColumn();

$r = $post('places.import', ['lignes' => $lot], $sAdmin);
$d = $r['body']['data'] ?? [];
$check('import : 3 créés, 2 tournées', ($d['crees'] ?? 0) === 3 && ($d['tournees'] ?? 0) === 2, $r['raw']);
$lieu = $pdo->query("SELECT * FROM lieux WHERE nom = 'Franprix Crimée'")->fetch();
$check('nom, type, enseigne, créneau, contact, numéro conservés', $lieu['numero'] === '1040' && $lieu['enseigne'] === 'franprix'
    && str_starts_with((string) $lieu['creneau_debut'], '07:00') && $lieu['telephone'] === '+33 1 23' && $lieu['informations'] === 'Code 12'
    && $lieu['adresse'] === '198 Rue de Crimée, 75019 Paris');
$check('un point dans deux tournées, les points sans tournée dans aucune', $compte('SELECT COUNT(*) FROM tournees_types_lieux') === 2);

$d = $post('places.import', ['lignes' => $lot], $sAdmin)['body']['data'] ?? [];
$check('réimport sans doublon', ($d['crees'] ?? -1) === 0 && ($d['reutilises'] ?? 0) === 3 && $compte('SELECT COUNT(*) FROM lieux') === 3
    && $compte('SELECT COUNT(*) FROM tournees_types_lieux') === 2 && $compte('SELECT COUNT(*) FROM tournees_types') === 2);

$pdo->exec("UPDATE lieux SET archive = 1 WHERE nom = 'Sans tournée'");
$d = $post('places.import', ['lignes' => [$lot[3]]], $sAdmin)['body']['data'] ?? [];
$check('archivé : compté à part, non réactivé', ($d['archives_ignores'] ?? 0) === 1 && $compte('SELECT COUNT(*) FROM lieux WHERE archive = 1') === 1);

$r = $post('places.import', ['lignes' => [$ligne('Nouveau', 'Tournée C', 48.70), $ligne('Mauvais', null, 48.71, ['lat' => 'x'])]], $sAdmin);
$check('ligne invalide : rien d’enregistré, numéro indiqué', $r['status'] === 400 && str_contains($r['raw'], 'Ligne 2') && $compte("SELECT COUNT(*) FROM lieux WHERE nom = 'Nouveau'") === 0, $r['raw']);

$check('chauffeur refusé', $post('places.import', ['lignes' => $lot], $sChauf)['status'] === 403);
$check('préparateur refusé', $post('places.import', ['lignes' => $lot], $sPrep)['status'] === 403);
$check('sans CSRF refusé', $post('places.import', ['lignes' => $lot], $sAdmin, false)['status'] === 403);
$d = $post('places.import', ['lignes' => [$lot[0]]], $sAutre)['body']['data'] ?? [];
$check('autre entreprise isolée', ($d['crees'] ?? 0) === 1 && $compte("SELECT COUNT(*) FROM lieux WHERE entreprise_id = '{$ENT2}'") === 1);

// Export puis réimport CSV et XLSX : mêmes données.
$service = new ScheduleFileService();
$table = [ScheduleFileService::HEADERS, ['T', 'Magasin', '1040', '1 rue A, 75019 Paris', 'Magasin', 'Franprix', '07:00', '10:00', '+33 1', '', '', '48.890000', '-0.570000'],
    ['', 'Est', '100', '2 rue B, 75019 Paris', 'Boutique', '', '', '', '', '', '', '48.800000', '0.680000']];
$fichiers = ['export.csv' => $service->buildCsv($table)];
if (class_exists(ZipArchive::class)) {
    $fichiers['export.xlsx'] = $service->buildXlsx($table);
}
foreach ($fichiers as $nom => $octets) {
    $rows = $service->parse($nom, $octets)['rows'];
    $check("$nom : numéros, créneau et coordonnées intacts", $rows[0]['numero'] === '1040' && $rows[1]['numero'] === '100'
        && $rows[0]['window_start'] === '07:00' && $rows[0]['lng'] === -0.57 && $rows[1]['lng'] === 0.68 && $rows[0]['lat'] === 48.89
        && $rows[0]['telephone'] === '+33 1', json_encode($rows, JSON_UNESCAPED_UNICODE));
}
$formate = new ReflectionMethod(ScheduleFileService::class, 'formatNumeric');
$check('entier XLSX intact (1040, 0.68)', $formate->invoke($service, '1040', '') === '1040' && $formate->invoke($service, '0.68', '') === '0.68'
    && $formate->invoke($service, '3.017620422003E+12', '') === '3017620422003');

testServerStop($server);
echo "{$checks} assertion(s), {$failures} échec(s)." . PHP_EOL;
exit($failures === 0 ? 0 : 1);
