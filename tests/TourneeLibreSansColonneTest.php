<?php
declare(strict_types=1);

/**
 * Lot 2 — Vérifie que `tourneelibre.creer` avec `confirmer_conflit = true`
 * enregistre bien l'affectation même lorsque la colonne `affectations.conflit_ignore`
 * (migration 015) est absente, et que les erreurs serveur ne restent jamais silencieuses.
 *
 * Exécution : php tests/TourneeLibreSansColonneTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

const TL_TEST_PORT = 8024;

$checks = 0;
$failures = 0;
$check = static function (string $label, bool $ok, string $detail = '') use (&$checks, &$failures): void {
    $checks++;
    if (!$ok) {
        $failures++;
        echo 'ÉCHEC ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
        return;
    }
    echo 'OK   ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
};

$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    echo "MySQL indisponible : suite ignorée (config/config.php absent)\n";
    exit(0);
}
$rootConfig = require $configPath;

try {
    $root = new PDO(
        sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $rootConfig['db']['host'] ?? '127.0.0.1', (int) ($rootConfig['db']['port'] ?? 3306)),
        (string) ($rootConfig['db']['user'] ?? 'root'),
        (string) ($rootConfig['db']['password'] ?? ''),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );
} catch (Throwable $e) {
    echo "MySQL indisponible : suite ignorée (" . $e->getMessage() . ")\n";
    exit(0);
}

$testDb = 'prime_logistics_test_tl';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

$testConfig = <<<'PHP'
<?php
return [
    'app' => [
        'env' => 'dev',
        'allowed_origins' => ['http://127.0.0.1:8024'],
        'allow_test_tunnels' => false,
        'public_url' => '',
        'timezone' => 'Europe/Paris',
    ],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'rate_limit' => ['auth' => ['login' => 100]],
    'db' => [
        'host' => '%HOST%',
        'port' => %PORT%,
        'name' => 'prime_logistics_test_tl',
        'user' => '%USER%',
        'password' => '%PASSWORD%',
    ],
];
PHP;
$testConfig = str_replace(
    ['%HOST%', '%PORT%', '%USER%', '%PASSWORD%'],
    [
        (string) ($rootConfig['db']['host'] ?? '127.0.0.1'),
        (string) ($rootConfig['db']['port'] ?? 3306),
        (string) ($rootConfig['db']['user'] ?? 'root'),
        (string) ($rootConfig['db']['password'] ?? ''),
    ],
    $testConfig
);

$pdo = new PDO(
    sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $rootConfig['db']['host'] ?? '127.0.0.1', (int) ($rootConfig['db']['port'] ?? 3306), $testDb),
    (string) ($rootConfig['db']['user'] ?? 'root'),
    (string) ($rootConfig['db']['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);
foreach (glob(__DIR__ . '/../database/migrations/*.sql') ?: [] as $file) {
    $pdo->exec((string) file_get_contents($file));
}

$ENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
$ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111';
$CHAUFFEUR = 'aaaaaaaa-aaaa-4aaa-8aaa-222222222222';
$LIEU = 'dddddddd-dddd-4ddd-8ddd-111111111111';
$TT_EXIST = 'ffff1111-1111-4111-8111-111111111111';
$AFF_EXIST = 'eeee1111-1111-4111-8111-111111111111';
$demain = date('Y-m-d', strtotime('+1 day'));

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT, 'Test TL']);
$insUser = $pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
);
$insUser->execute([$ADMIN, $ENT, 'Admin Test', 'admin.tl@test.fr', password_hash('MotDePasseTest1!', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$CHAUFFEUR, $ENT, 'Karim Test', 'karim.tl@test.fr', password_hash('MotDePasseTest1!', PASSWORD_DEFAULT), 'chauffeur']);
$pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)')
    ->execute([$LIEU, $ENT, 'Carrefour Test', '10 Rue Test, 69007 Lyon', 45.748, 4.848, 'magasin']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TT_EXIST, $ENT, 'Tournée existante']);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, 0)')->execute([$TT_EXIST, $LIEU]);
$pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu) VALUES (?, ?, ?, ?, ?, ?)')
    ->execute([$AFF_EXIST, $ENT, $demain, $TT_EXIST, $CHAUFFEUR, '05:00:00']);

// Simule une base n'ayant pas encore appliqué la migration 015.
$pdo->exec('ALTER TABLE affectations DROP COLUMN conflit_ignore');

$testConfigPath = testConfigFile('tl-sans-colonne', $testConfig);
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
});

$server = testServerStart(TL_TEST_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
$ready = testServerWait($server);
$check('serveur de test démarré', $ready);
if (!$ready) {
    exit(1);
}

$post = static function (string $action, array $body, ?array $session = null): array {
    $headers = [
        'Content-Type: application/json',
        'X-Requested-With: PrimeLogistics',
        'Origin: http://127.0.0.1:' . TL_TEST_PORT,
    ];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $ctx = stream_context_create([
        'http' => [
            'method' => 'POST',
            'header' => implode("\r\n", $headers),
            'content' => (string) json_encode($body, JSON_UNESCAPED_UNICODE),
            'ignore_errors' => true,
            'timeout' => 5,
        ],
    ]);
    $raw = (string) file_get_contents('http://127.0.0.1:' . TL_TEST_PORT . '/api/?action=' . urlencode($action), false, $ctx);
    $status = 0;
    $cookie = null;
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('#^HTTP/\S+\s+(\d+)#', $line, $m)) {
            $status = (int) $m[1];
        }
        if (preg_match('/^Set-Cookie:\s*pl_session=([^;]+)/i', $line, $m)) {
            $cookie = $m[1];
        }
    }
    return [
        'status' => $status,
        'json' => json_decode($raw, true) ?? [],
        'cookie' => $cookie,
    ];
};

$login = $post('auth.login', ['email' => 'admin.tl@test.fr', 'password' => 'MotDePasseTest1!']);
$check('connexion admin réussie', $login['status'] === 200 && !empty($login['cookie']) && !empty($login['json']['data']['csrf']));
$session = [
    'cookie' => (string) $login['cookie'],
    'csrf' => (string) ($login['json']['data']['csrf'] ?? ''),
];

try {
    $res = $post('tourneelibre.creer', [
        'date' => $demain,
        'heure_depart' => '05:15',
        'chauffeur_id' => $CHAUFFEUR,
        'point_ids' => [$LIEU],
        'nom' => 'Libre sans colonne',
        'confirmer_conflit' => true,
    ], $session);

    $check(
        'tourneelibre.creer avec confirmer_conflit=true réussit sans conflit_ignore',
        $res['status'] === 200 && !empty($res['json']['ok']) && !empty($res['json']['data']['affectation']['id']),
        'status=' . $res['status'] . ' body=' . json_encode($res['json'], JSON_UNESCAPED_UNICODE)
    );

    $affId = (string) ($res['json']['data']['affectation']['id'] ?? '');
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM affectations WHERE id = ? AND entreprise_id = ?');
    $stmt->execute([$affId, $ENT]);
    $check('affectation enregistrée en base après commit', (int) $stmt->fetchColumn() === 1);

    // Vérifie que bureau.compteurs ne bloque pas Points, Tournées et Problèmes sans conflit_ignore.
    $compteurs = $post('bureau.compteurs', [], $session);
    $check(
        'bureau.compteurs renvoie points, tournees et problemes sans conflit_ignore',
        $compteurs['status'] === 200
        && ($compteurs['json']['data']['points'] ?? null) === 1
        && ($compteurs['json']['data']['tournees'] ?? null) === 1
        && is_int($compteurs['json']['data']['problemes'] ?? null),
        json_encode($compteurs['json'], JSON_UNESCAPED_UNICODE)
    );
} finally {
    // Rétablit la colonne de migration 015 dans la base jetable par cohérence.
    $colCheck = $pdo->query("SHOW COLUMNS FROM affectations LIKE 'conflit_ignore'")->fetchAll();
    if ($colCheck === []) {
        $pdo->exec('ALTER TABLE affectations ADD COLUMN conflit_ignore TINYINT(1) NOT NULL DEFAULT 0');
    }
}

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures > 0 ? 1 : 0);
