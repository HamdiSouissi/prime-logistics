<?php
declare(strict_types=1);

/**
 * V1.2 M2 — AuthTest : connexion, mauvais mot de passe, limitation, expiration,
 * déconnexion, changement obligatoire, CSRF manquant → 403.
 *
 * Base de test `prime_logistics_test` (créée et vidée par la suite).
 * MySQL absent : la suite s'arrête avec « MySQL indisponible : suite ignorée ».
 * Exécution : php tests/AuthTest.php
 */
require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\AuthService;
use PrimeLogistics\Security\LoginThrottle;

const APP_PORT = 8013;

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
$hasLocalConfig = is_file($configPath);
$backup = $hasLocalConfig ? file_get_contents($configPath) : null;
$rootConfig = $hasLocalConfig ? require $configPath : null;

// MySQL présent ? Sinon : suite ignorée.
$root = null;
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

$testDb = 'prime_logistics_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

// Config de test : base prime_logistics_test, serveur sur le port 8013.
$testConfig = <<<'PHP'
<?php
return [
    'app' => [
        'env' => 'dev',
        'allowed_origins' => ['http://127.0.0.1:8013'],
        'allow_test_tunnels' => false,
        'public_url' => '',
        'timezone' => 'Europe/Paris',
    ],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'rate_limit' => ['auth.login' => 50],
    'db' => [
        'host' => '%HOST%',
        'port' => %PORT%,
        'name' => 'prime_logistics_test',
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

// Application des migrations sur la base de test.
$pdo = new PDO('mysql:dbname=' . $testDb . ';charset=utf8mb4',
    (string) ($rootConfig['db']['user'] ?? 'root'),
    (string) ($rootConfig['db']['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
foreach (glob(__DIR__ . '/../database/migrations/*.sql') ?: [] as $file) {
    $pdo->exec(file_get_contents($file));
}

// Comptes de test : un administrateur, un chauffeur.
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')
    ->execute(['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Test Auth']);
$insertUser = $pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
);
$hashAdmin = password_hash('MotDePasseAdmin', PASSWORD_DEFAULT);
$hashKarim = password_hash('MotDePasseKarim', PASSWORD_DEFAULT);
$insertUser->execute(['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Admin Test', 'admin@test.fr', $hashAdmin, 'admin', 0]);
$insertUser->execute(['cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Karim', 'karim@test.fr', $hashKarim, 'chauffeur', 1]);

// --- Partie unitaire (AuthService direct). ---
$service = new AuthService($pdo, new LoginThrottle($pdo), 'PHPUnit');
$loginOk = $service->login('karim@test.fr', 'MotDePasseKarim', '10.1.1.1');
$check('connexion', $loginOk['utilisateur']['role'] === 'chauffeur'
    && strlen($loginOk['token']) === 64 && strlen($loginOk['csrf']) === 64);
$check('session résolue depuis le jeton', $service->resoudre($loginOk['token']) !== null
    && $service->resoudre($loginOk['token'])['utilisateur']['nom'] === 'Karim');

$bad = null;
try {
    $service->login('karim@test.fr', 'MauvaisMotDePasse', '10.1.1.1');
} catch (DomainException $e) {
    $bad = $e->getMessage();
}
$check('mauvais mot de passe', $bad === 'E-mail ou mot de passe incorrect.', (string) $bad);

// Expiration : une session datée de 31 jours ne résout plus.
$expiredToken = str_repeat('ab', 32);
$pdo->prepare('INSERT INTO sessions (id, token_hash, utilisateur_id, expire_le) VALUES (?, ?, ?, DATE_SUB(NOW(), INTERVAL 1 DAY))')
    ->execute(['dddddddd-dddd-4ddd-8ddd-dddddddddddd', AuthService::hash($expiredToken), 'cccccccc-cccc-4ccc-8ccc-cccccccccccc']);
$check('session expirée', $service->resoudre($expiredToken) === null);

// Déconnexion : la session disparaît.
$service->deconnexion($loginOk['token']);
$check('déconnexion', $service->resoudre($loginOk['token']) === null);

// Changement obligatoire : doit_changer_mdp passe à 0 après auth.password.
$service->changerMotDePasse('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'MotDePasseKarim', 'NouveauMotDePasse1');
$flag = $pdo->prepare('SELECT doit_changer_mdp FROM utilisateurs WHERE id = ?');
$flag->execute(['cccccccc-cccc-4ccc-8ccc-cccccccccccc']);
$check('changement obligatoire', (int) $flag->fetchColumn() === 0);
$relogin = $service->login('karim@test.fr', 'NouveauMotDePasse1', '10.1.1.2');
$check('reconnexion avec le nouveau mot de passe', $relogin['token'] !== '');
$wrongCurrent = null;
try {
    $service->changerMotDePasse('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Raté12345', 'Encore123456');
} catch (DomainException $e) {
    $wrongCurrent = $e->getMessage();
}
$check('mot de passe actuel vérifié', $wrongCurrent === 'Mot de passe actuel incorrect.', (string) $wrongCurrent);
$tooShort = null;
try {
    $service->changerMotDePasse('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'NouveauMotDePasse1', 'court');
} catch (InvalidArgumentException $e) {
    $tooShort = $e->getMessage();
}
$check('minimum 10 caractères', $tooShort === 'Au moins 10 caractères.', (string) $tooShort);

// Limitation : 5 échecs par e-mail en 15 minutes.
$throttle = new LoginThrottle($pdo);
for ($i = 0; $i < 5; $i++) {
    $throttle->enregistrer('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'karim@test.fr', '10.9.9.9', false);
}
$blocked = null;
try {
    $service->login('karim@test.fr', 'MotDePasseKarim', '10.9.9.9');
} catch (DomainException $e) {
    $blocked = $e->getMessage();
}
$check('limitation : 5 échecs en 15 min', $blocked === 'Trop de tentatives. Réessayez dans 15 minutes.', (string) $blocked);

// --- Partie HTTP (serveur de test, CSRF et garde de session réels). ---
file_put_contents($configPath, $testConfig);
$server = proc_open(
    sprintf('php -S 127.0.0.1:%d -t public', APP_PORT),
    [1 => ['file', 'php://temp', 'w'], 2 => ['file', 'php://temp', 'w']],
    $pipes
);
register_shutdown_function(static function () use (&$server, $configPath, $backup, $hasLocalConfig, $root, $testDb): void {
    if (is_resource($server)) {
        proc_terminate($server);
        proc_close($server);
    }
    if ($hasLocalConfig && $backup !== null) {
        file_put_contents($configPath, $backup);
    }
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
});

$ready = false;
$deadline = microtime(true) + 8;
while (microtime(true) < $deadline) {
    $socket = @fsockopen('127.0.0.1', APP_PORT, $errno, $errstr, 0.2);
    if (is_resource($socket)) {
        fclose($socket);
        $ready = true;
        break;
    }
    usleep(150_000);
}
$check('serveur de test démarré', $ready);

/** Appel HTTP avec gestion du cookie de session. */
$post = static function (string $action, array $body, ?string &$csrf = null, bool $withCookie = true, bool $withCsrf = true): array {
    static $cookie = null;
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT];
    if ($withCookie && $cookie !== null) {
        $headers[] = 'Cookie: ' . AuthService::COOKIE . '=' . $cookie;
    }
    if ($withCsrf && $csrf !== null) {
        $headers[] = 'X-CSRF-Token: ' . $csrf;
    }
    $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=' . $action);
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_HEADERFUNCTION => static function ($handle, $line) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: ' . AuthService::COOKIE . '=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $cookie = $m[1];
            }

            return strlen($line);
        },
    ]);
    $raw = curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    curl_close($handle);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : []];
};

if ($ready) {
    // Optimize sans session → 401 (compte obligatoire dès que la base existe).
    $r = $post('optimize', ['depot' => ['lat' => 45.75, 'lng' => 4.85], 'stops' => []], $csrf, withCookie: false);
    $check('optimize sans session → 401', $r['status'] === 401, 'HTTP ' . $r['status']);

    // Connexion refusée : mauvais mot de passe.
    $r = $post('auth.login', ['email' => 'admin@test.fr', 'password' => 'FauxMotDePasse'], $csrf, withCookie: false, withCsrf: false);
    $check('auth.login refusé → 401', $r['status'] === 401 && ($r['body']['error']['message'] ?? '') === 'E-mail ou mot de passe incorrect.', 'HTTP ' . $r['status']);

    // Connexion acceptée : cookie + csrf.
    $r = $post('auth.login', ['email' => 'admin@test.fr', 'password' => 'MotDePasseAdmin'], $csrf, withCookie: true, withCsrf: false);
    $check('auth.login accepté', $r['status'] === 200 && ($r['body']['data']['utilisateur']['role'] ?? '') === 'admin'
        && is_string($r['body']['data']['csrf'] ?? null) && strlen((string) ($r['body']['data']['csrf'] ?? '')) === 64, 'HTTP ' . $r['status']);
    $csrf = $r['body']['data']['csrf'] ?? null;

    // auth.me avec la session.
    $r = $post('auth.me', [], $csrf);
    $check('auth.me avec session', $r['status'] === 200 && ($r['body']['data']['entreprise']['nom'] ?? '') === 'Test Auth'
        && is_array($r['body']['data']['entreprise']['reglages'] ?? null), 'HTTP ' . $r['status']);

    // auth.password sans jeton CSRF → 403.
    $r = $post('auth.password', ['current' => 'MotDePasseAdmin', 'password' => 'AutreMotDePasse1'], $csrf, withCsrf: false);
    $check('CSRF manquant → 403', $r['status'] === 403, 'HTTP ' . $r['status']);

    // auth.password avec jeton CSRF → 200.
    $r = $post('auth.password', ['current' => 'MotDePasseAdmin', 'password' => 'AutreMotDePasse1'], $csrf);
    $check('auth.password avec CSRF → 200', $r['status'] === 200 && ($r['body']['data']['changed'] ?? false) === true, 'HTTP ' . $r['status']);

    // Déconnexion : la session suivante est refusée.
    $r = $post('auth.logout', [], $csrf);
    $check('auth.logout → 200', $r['status'] === 200, 'HTTP ' . $r['status']);
    $r = $post('auth.me', [], $csrf);
    $check('session supprimée après déconnexion → 401', $r['status'] === 401, 'HTTP ' . $r['status']);
}

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
