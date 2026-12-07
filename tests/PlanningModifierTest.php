<?php
declare(strict_types=1);

/**
 * LOT 2 — Tests serveur pour `planning.modifier` (date, heure, chauffeur).
 * Base `prime_logistics_planmod_test`, serveur HTTP sur le port 8021.
 * Exécution : php tests/PlanningModifierTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Repositories\Repository;

const PLANMOD_PORT = 8021;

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

$testDb = 'prime_logistics_planmod_test';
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
$ch1Id = Repository::uuid();
$ch2Id = Repository::uuid();
$tt1Id = Repository::uuid();
$tt2Id = Repository::uuid();
$aff1Id = Repository::uuid();
$aff2Id = Repository::uuid();
$affEnCoursId = Repository::uuid();

$today = date('Y-m-d');
$demain = date('Y-m-d', strtotime('+1 day'));
$apresDemain = date('Y-m-d', strtotime('+2 days'));
$hier = date('Y-m-d', strtotime('-1 day'));

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$entId, 'Prime PlanMod']);
$hash = password_hash('MotDePasseAdmin1', PASSWORD_DEFAULT);
$uStmt = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, mot_de_passe, role, actif) VALUES (?, ?, ?, ?, ?, ?, 1)');
$uStmt->execute([$adminId, $entId, 'Admin Plan', 'admin.pm@test.fr', $hash, 'admin']);
$uStmt->execute([$ch1Id, $entId, 'Karim Benali', 'karim.pm@test.fr', $hash, 'chauffeur']);
$uStmt->execute([$ch2Id, $entId, 'Mehdi Rossi', 'mehdi.pm@test.fr', $hash, 'chauffeur']);

$ttStmt = $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0)');
$ttStmt->execute([$tt1Id, $entId, 'Tournée Nord']);
$ttStmt->execute([$tt2Id, $entId, 'Tournée Sud']);

$affStmt = $pdo->prepare(
    'INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut, ordre_chauffeur_json, ordre_modifie_par_chauffeur)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
$affStmt->execute([$aff1Id, $entId, $today, $tt1Id, $ch1Id, '05:00', 'prevue', '["p1","p2"]', 1]);
$affStmt->execute([$aff2Id, $entId, $demain, $tt2Id, $ch1Id, '06:30', 'prevue', null, 0]);
$affStmt->execute([$affEnCoursId, $entId, $today, $tt1Id, $ch2Id, '05:00', 'en_cours', null, 0]);

$testConfig = testConfigFile('planmod', "<?php\nreturn [\n"
    . "  'app' => ['env' => 'dev', 'public_url' => 'http://127.0.0.1:" . PLANMOD_PORT . "'],\n"
    . "  'db' => ['host' => " . var_export((string) ($db['host'] ?? '127.0.0.1'), true)
    . ", 'port' => " . (int) ($db['port'] ?? 3306)
    . ", 'name' => '{$testDb}', 'user' => " . var_export((string) ($db['user'] ?? 'root'), true)
    . ", 'password' => " . var_export((string) ($db['password'] ?? ''), true) . "],\n"
    . "  'osrm' => ['base_url' => 'http://127.0.0.1:5999'],\n"
    . "  'rate_limits' => ['login' => 100, 'default' => 500],\n"
    . "];\n");

$server = testServerStart(PLANMOD_PORT, ['-t', __DIR__ . '/../public'], ['PRIME_LOGISTICS_CONFIG' => $testConfig]);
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

$httpPost = static function (string $action, array $body, ?array $session = null): array {
    $headers = [
        'Content-Type: application/json',
        'X-Requested-With: PrimeLogistics',
        'Origin: http://127.0.0.1:' . PLANMOD_PORT,
    ];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $setCookie = null;
    $ch = curl_init('http://127.0.0.1:' . PLANMOD_PORT . '/api/?action=' . urlencode($action));
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_THROW_ON_ERROR),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_HEADERFUNCTION => static function ($h, $line) use (&$setCookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $setCookie = $m[1];
            }
            return strlen($line);
        },
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    return [
        'status' => $status,
        'body' => is_string($raw) ? (json_decode($raw, true) ?? []) : [],
        'cookie' => $setCookie,
    ];
};

$login = $httpPost('auth.login', ['email' => 'admin.pm@test.fr', 'password' => 'MotDePasseAdmin1']);
$admin = [
    'cookie' => (string) $login['cookie'],
    'csrf' => (string) ($login['body']['data']['csrf'] ?? ''),
];
$check('connexion admin réussie', $login['status'] === 200 && $admin['cookie'] !== '');

// 1. Date passée → 400 PAST_DATE.
$r = $httpPost('planning.modifier', [
    'affectation_id' => $aff1Id,
    'date' => $hier,
    'depart_prevu' => '05:00',
    'chauffeur_id' => $ch1Id,
], $admin);
$check('date passée → 400 PAST_DATE', $r['status'] === 400 && ($r['body']['error']['code'] ?? '') === 'PAST_DATE', 'HTTP ' . $r['status']);

// 2. Tournée en_cours → 409.
$r = $httpPost('planning.modifier', [
    'affectation_id' => $affEnCoursId,
    'date' => $demain,
    'depart_prevu' => '06:00',
    'chauffeur_id' => $ch2Id,
], $admin);
$check('tournée en_cours → 409', $r['status'] === 409, 'HTTP ' . $r['status'] . ' ' . ($r['body']['error']['message'] ?? ''));

// 3. Changement d'heure seul → garde l'ordre personnalisé, 1 notif modifiee.
$r = $httpPost('planning.modifier', [
    'affectation_id' => $aff1Id,
    'date' => $today,
    'depart_prevu' => '05:15',
    'chauffeur_id' => $ch1Id,
], $admin);
$notifs = $pdo->query("SELECT utilisateur_id, type FROM notifications ORDER BY cree_le")->fetchAll();
$check(
    'heure seule changée : même id, ordre conservé, 1 notif modifiee',
    $r['status'] === 200
        && ($r['body']['data']['affectation']['id'] ?? '') === $aff1Id
        && ($r['body']['data']['affectation']['depart_prevu'] ?? '') === '05:15'
        && ($r['body']['data']['affectation']['ordre_modifie_par_chauffeur'] ?? false) === true
        && count($notifs) === 1
        && $notifs[0]['type'] === 'modifiee'
        && $notifs[0]['utilisateur_id'] === $ch1Id,
    json_encode($r['body'])
);

// 4. Changement de date vers demain → garde même id, aff2 intacte, conflit renvoyé, ordre réinitialisé.
$pdo->exec('DELETE FROM notifications');
$r = $httpPost('planning.modifier', [
    'affectation_id' => $aff1Id,
    'date' => $demain,
    'depart_prevu' => '05:15',
    'chauffeur_id' => $ch1Id,
], $admin);
$aff2Apres = $pdo->query("SELECT id, date, chauffeur_id FROM affectations WHERE id = '{$aff2Id}'")->fetch();
$notifs = $pdo->query("SELECT utilisateur_id, type FROM notifications ORDER BY cree_le")->fetchAll();
$check(
    'date changée : même id, aff2 intacte, conflit signalé, ordre réinitialisé',
    $r['status'] === 200
        && ($r['body']['data']['affectation']['id'] ?? '') === $aff1Id
        && ($r['body']['data']['affectation']['date'] ?? '') === $demain
        && ($r['body']['data']['affectation']['ordre_modifie_par_chauffeur'] ?? true) === false
        && is_string($r['body']['data']['conflit'] ?? null)
        && str_contains((string) $r['body']['data']['conflit'], 'Tournée Sud')
        && is_array($aff2Apres) && $aff2Apres['id'] === $aff2Id
        && count($notifs) === 1 && $notifs[0]['type'] === 'modifiee',
    json_encode($r['body'])
);

// 5. Changement de chauffeur → 2 notifications (supprimee à ch1, planifiee à ch2), ordre réinitialisé.
$pdo->exec('DELETE FROM notifications');
$r = $httpPost('planning.modifier', [
    'affectation_id' => $aff1Id,
    'date' => $apresDemain,
    'depart_prevu' => '05:30',
    'chauffeur_id' => $ch2Id,
], $admin);
$notifs = $pdo->query("SELECT utilisateur_id, type FROM notifications")->fetchAll();
$typesParUser = [];
foreach ($notifs as $n) {
    $typesParUser[$n['utilisateur_id']] = $n['type'];
}
$check(
    'chauffeur changé : 2 notifications (supprimee + planifiee)',
    $r['status'] === 200
        && ($r['body']['data']['affectation']['chauffeur_id'] ?? '') === $ch2Id
        && count($notifs) === 2
        && ($typesParUser[$ch1Id] ?? '') === 'supprimee'
        && ($typesParUser[$ch2Id] ?? '') === 'planifiee',
    json_encode($typesParUser)
);

// 6. Aucun changement → 0 notification.
$pdo->exec('DELETE FROM notifications');
$r = $httpPost('planning.modifier', [
    'affectation_id' => $aff1Id,
    'date' => $apresDemain,
    'depart_prevu' => '05:30',
    'chauffeur_id' => $ch2Id,
], $admin);
$nbNotifs = (int) $pdo->query('SELECT COUNT(*) FROM notifications')->fetchColumn();
$check('rien de changé → 0 notification', $r['status'] === 200 && $nbNotifs === 0, "notifs=$nbNotifs");

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
