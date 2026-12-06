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
require __DIR__ . '/support/test-server.php';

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

// V1.2 M2b : le changement de mot de passe supprime les AUTRES sessions.
$sessionB = $service->login('karim@test.fr', 'NouveauMotDePasse1', '10.1.1.3');
$service->changerMotDePasse(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'NouveauMotDePasse1',
    'MotDePasseKarim2',
    AuthService::hash($relogin['token'])
);
$check('autre session du même utilisateur supprimée', $service->resoudre($sessionB['token']) === null);
$check('session courante conservée', $service->resoudre($relogin['token']) !== null);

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
// Audit SEC-10 : les 5 échecs d'une autre IP ne verrouillent pas le compte ailleurs.
$autreIp = null;
try {
    $service->login('karim@test.fr', 'MauvaisMotDePasse', '10.1.1.1');
} catch (DomainException $e) {
    $autreIp = $e->getMessage();
}
$check('SEC-10 : autre IP non bloquée par les échecs d’un tiers', $autreIp === 'E-mail ou mot de passe incorrect.', (string) $autreIp);
$pdo->exec("DELETE FROM tentatives_connexion WHERE ip = '10.1.1.1'");

// --- Partie HTTP (serveur de test, CSRF et garde de session réels). ---
$testConfigPath = testConfigFile('auth', $testConfig);
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
});
$ready = false;
try {
    $server = testServerStart(APP_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
    $ready = testServerWait($server);
} catch (RuntimeException $e) {
    echo $e->getMessage() . PHP_EOL;
}
$check('serveur de test démarré', $ready);

/**
 * Appel HTTP. Cookie et CSRF explicites (deux sessions en parallèle) ;
 * $setCookie / $cookieExpiresDays capturent le Set-Cookie de la réponse.
 */
$post = static function (
    string $action,
    array $body,
    ?string $cookie = null,
    ?string $csrf = null,
    ?string &$setCookie = null,
    ?float &$cookieExpiresDays = null
): array {
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT];
    if ($cookie !== null) {
        $headers[] = 'Cookie: ' . AuthService::COOKIE . '=' . $cookie;
    }
    if ($csrf !== null) {
        $headers[] = 'X-CSRF-Token: ' . $csrf;
    }
    $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=' . $action);
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_HEADERFUNCTION => static function ($handle, $line) use (&$setCookie, &$cookieExpiresDays): int {
            if (preg_match('/^Set-Cookie: ' . AuthService::COOKIE . '=([a-f0-9]{64})(.*)$/i', trim($line), $m) === 1) {
                $setCookie = $m[1];
                $attrs = $m[2] ?? '';
                if (preg_match('/;\s*Expires=([^;]+)/i', $attrs, $exp) === 1) {
                    $expiresTs = strtotime($exp[1]);
                    if ($expiresTs !== false) {
                        $cookieExpiresDays = ($expiresTs - time()) / 86400;
                    }
                } elseif (stripos($attrs, 'Max-Age=') === false) {
                    $cookieExpiresDays = 0.0;
                }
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
    $setCookie = null;
    $r = $post('optimize', ['depot' => ['lat' => 45.75, 'lng' => 4.85], 'stops' => []]);
    $check('optimize sans session → 401', $r['status'] === 401, 'HTTP ' . $r['status']);

    // V1.2 M2b : doit_changer_mdp = 1 pour le chauffeur (compte temporaire) ;
    // les échecs de la partie unitaire sont purgés pour ne pas déclencher le throttle.
    $pdo->prepare('UPDATE utilisateurs SET doit_changer_mdp = 1 WHERE id = ?')
        ->execute(['cccccccc-cccc-4ccc-8ccc-cccccccccccc']);
    $pdo->exec("DELETE FROM tentatives_connexion WHERE email = 'karim@test.fr' AND reussie = 0");

    // Première connexion : cookie persistant (≈ 30 jours) + csrf.
    $setCookieA = null;
    $expiresDays = null;
    $r = $post('auth.login', ['email' => 'karim@test.fr', 'password' => 'MotDePasseKarim2'], null, null, $setCookieA, $expiresDays);
    $cookieA = $setCookieA;
    $csrfA = $r['body']['data']['csrf'] ?? null;
    $check('auth.login accepté (chauffeur)', $r['status'] === 200 && ($r['body']['data']['utilisateur']['role'] ?? '') === 'chauffeur'
        && is_string($csrfA), 'HTTP ' . $r['status']);
    $check('cookie persistant ≈ 30 jours', $cookieA !== null
        && $expiresDays !== null && $expiresDays > 29.0 && $expiresDays < 31.0, sprintf('%.1f j', $expiresDays));

    // Deuxième session du même utilisateur (cookie B).
    $setCookieB = null;
    $r = $post('auth.login', ['email' => 'karim@test.fr', 'password' => 'MotDePasseKarim2'], null, null, $setCookieB);
    $cookieB = $setCookieB;
    $check('deuxième session du même utilisateur', $r['status'] === 200 && $cookieB !== null && $cookieB !== $cookieA, 'HTTP ' . $r['status']);

    // Avec mot de passe temporaire : optimize → 403 PASSWORD_CHANGE_REQUIRED.
    $r = $post('optimize', ['depot' => ['lat' => 45.75, 'lng' => 4.85], 'stops' => [['id' => 's1', 'label' => 'Test', 'lat' => 45.75, 'lng' => 4.86]]], $cookieA);
    $check('optimize avec mot de passe temporaire → 403', $r['status'] === 403
        && ($r['body']['error']['code'] ?? '') === 'PASSWORD_CHANGE_REQUIRED', 'HTTP ' . $r['status']);

    // auth.me reste accessible avec le mot de passe temporaire.
    $r = $post('auth.me', [], $cookieA);
    $check('auth.me avec mot de passe temporaire → 200', $r['status'] === 200
        && ($r['body']['data']['utilisateur']['doitChangerMdp'] ?? false) === true, 'HTTP ' . $r['status']);

    // auth.password sans jeton CSRF → 403.
    $r = $post('auth.password', ['current' => 'MotDePasseKarim2', 'password' => 'FinalMotDePasse3'], $cookieA);
    $check('CSRF manquant → 403', $r['status'] === 403, 'HTTP ' . $r['status']);

    // auth.password avec jeton CSRF → 200 ; seule la session courante survit.
    $setCookieRot = null;
    $r = $post('auth.password', ['current' => 'MotDePasseKarim2', 'password' => 'FinalMotDePasse3'], $cookieA, $csrfA, $setCookieRot);
    $check('auth.password avec CSRF → 200', $r['status'] === 200 && ($r['body']['data']['changed'] ?? false) === true, 'HTTP ' . $r['status']);
    // Audit SEC-11 : le jeton de la session courante tourne (nouveau cookie + nouveau CSRF).
    $check('auth.password : nouveau cookie et nouveau CSRF', is_string($setCookieRot) && $setCookieRot !== $cookieA
        && is_string($r['body']['data']['csrf'] ?? null) && ($r['body']['data']['csrf'] ?? '') !== $csrfA);
    $r = $post('auth.me', [], $cookieA);
    $check('ancien jeton révoqué après rotation → 401', $r['status'] === 401, 'HTTP ' . $r['status']);
    $cookieA = (string) $setCookieRot;
    $r = $post('auth.me', [], $cookieA);
    $check('session courante reste valide après changement (nouveau jeton)', $r['status'] === 200, 'HTTP ' . $r['status']);
    $r = $post('optimize', ['depot' => ['lat' => 45.75, 'lng' => 4.85], 'stops' => []], $cookieB);
    $check('autre session supprimée après changement → 401', $r['status'] === 401, 'HTTP ' . $r['status']);

    // Déconnexion : la session suivante est refusée.
    $csrfA = null;
    $r = $post('auth.me', [], $cookieA);
    $csrfA = $r['body']['data']['csrf'] ?? null;
    $r = $post('auth.logout', [], $cookieA, $csrfA);
    $check('auth.logout → 200', $r['status'] === 200, 'HTTP ' . $r['status']);
    $r = $post('auth.me', [], $cookieA);
    $check('session supprimée après déconnexion → 401', $r['status'] === 401, 'HTTP ' . $r['status']);

    // V1.3 « Rester connecté » décoché (rester_connecte = false) :
    // cookie de session sans durée + session serveur limitée à 12 h.
    $setCookieCourt = null;
    $expiresCourt = null;
    $r = $post('auth.login', ['email' => 'admin@test.fr', 'password' => 'MotDePasseAdmin', 'rester_connecte' => false], null, null, $setCookieCourt, $expiresCourt);
    $check('auth.login rester_connecte=false → 200', $r['status'] === 200 && $setCookieCourt !== null, 'HTTP ' . $r['status']);
    $check('cookie de session sans Expires ni Max-Age', $expiresCourt === 0.0, var_export($expiresCourt, true));
    if ($setCookieCourt !== null) {
        $stmtExp = $pdo->prepare('SELECT TIMESTAMPDIFF(SECOND, NOW(), expire_le) FROM sessions WHERE token_hash = ?');
        $stmtExp->execute([AuthService::hash($setCookieCourt)]);
        $restantS = (int) $stmtExp->fetchColumn();
        $check('session serveur limitée à 12 h', $restantS > 41400 && $restantS < 45000, $restantS . ' s');
    }
}

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
