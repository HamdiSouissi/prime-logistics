<?php
declare(strict_types=1);

/**
 * V1.3.x — Tests serveur pour `planning.exclure`, `planning.retablir` et
 * `planning.week` (`exclues`).
 * Base `prime_logistics_planexcl_test`, serveur HTTP sur le port 8022.
 * Exécution : php tests/PlanningExclusionsTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Repositories\Repository;

const PLANEXCL_PORT = 8022;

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

$testDb = 'prime_logistics_planexcl_test';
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
$dispId = Repository::uuid();
$chId = Repository::uuid();
$tt1Id = Repository::uuid();
$tt2Id = Repository::uuid();
$affId = Repository::uuid();

$today = date('Y-m-d');
$demain = date('Y-m-d', strtotime('+1 day'));
$apresDemain = date('Y-m-d', strtotime('+2 days'));
$dans3Jours = date('Y-m-d', strtotime('+3 days'));
$dans10Jours = date('Y-m-d', strtotime('+10 days')); // même jour de semaine que +3 jours
$hier = date('Y-m-d', strtotime('-1 day'));

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$entId, 'Prime Excl']);
$hash = password_hash('MotDePasseAdmin1', PASSWORD_DEFAULT);
$uStmt = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif) VALUES (?, ?, ?, ?, ?, ?, 1)');
$uStmt->execute([$adminId, $entId, 'Admin Excl', 'admin.ex@test.fr', $hash, 'admin']);
$uStmt->execute([$dispId, $entId, 'Disp Excl', 'disp.ex@test.fr', $hash, 'dispatcher']);
$uStmt->execute([$chId, $entId, 'Karim Excl', 'karim.ex@test.fr', $hash, 'chauffeur']);

$ttStmt = $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0)');
$ttStmt->execute([$tt1Id, $entId, 'Tournée lundi']);
$ttStmt->execute([$tt2Id, $entId, 'Tournée mardi']);

$pdo->prepare(
    'INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut)
     VALUES (?, ?, ?, ?, ?, ?, ?)'
)->execute([$affId, $entId, $demain, $tt2Id, $chId, '05:00', 'prevue']);

$testConfig = testConfigFile('planexcl', "<?php\nreturn [\n"
    . "  'app' => ['env' => 'dev', 'public_url' => 'http://127.0.0.1:" . PLANEXCL_PORT . "'],\n"
    . "  'db' => ['host' => " . var_export((string) ($db['host'] ?? '127.0.0.1'), true)
    . ", 'port' => " . (int) ($db['port'] ?? 3306)
    . ", 'name' => '{$testDb}', 'user' => " . var_export((string) ($db['user'] ?? 'root'), true)
    . ", 'password' => " . var_export((string) ($db['password'] ?? ''), true) . "],\n"
    . "  'osrm' => ['base_url' => 'http://127.0.0.1:5999'],\n"
    . "  'rate_limits' => ['login' => 100, 'default' => 500],\n"
    . "];\n");

$server = testServerStart(PLANEXCL_PORT, ['-t', __DIR__ . '/../public'], ['PRIME_LOGISTICS_CONFIG' => $testConfig]);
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
        'Origin: http://127.0.0.1:' . PLANEXCL_PORT,
    ];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $setCookie = null;
    $ch = curl_init('http://127.0.0.1:' . PLANEXCL_PORT . '/api/?action=' . urlencode($action));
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

$login = $httpPost('auth.login', ['email' => 'disp.ex@test.fr', 'password' => 'MotDePasseAdmin1']);
$disp = [
    'cookie' => (string) $login['cookie'],
    'csrf' => (string) ($login['body']['data']['csrf'] ?? ''),
];
$check('connexion dispatcher réussie', $login['status'] === 200 && $disp['cookie'] !== '');

$jourDe = static function (array $weekBody, string $date): ?array {
    foreach (($weekBody['data']['days'] ?? []) as $day) {
        if (($day['date'] ?? '') === $date) {
            return $day;
        }
    }
    return null;
};

// 1. Date passée → 422.
$r = $httpPost('planning.exclure', [
    'tourtype_id' => $tt1Id,
    'date' => $hier,
    'repetition' => 'jour',
], $disp);
$check('date passée → 422', $r['status'] === 422, 'HTTP ' . $r['status']);

// 2. Tournée déjà affectée ce jour-là → 409 avec message exact.
$r = $httpPost('planning.exclure', [
    'tourtype_id' => $tt2Id,
    'date' => $demain,
    'repetition' => 'jour',
], $disp);
$check(
    'tournée déjà affectée → 409',
    $r['status'] === 409 && ($r['body']['error']['message'] ?? '') === 'Cette tournée a déjà un chauffeur ce jour-là',
    'HTTP ' . $r['status'] . ' ' . ($r['body']['error']['message'] ?? '')
);

// 3. Exclure jour : apparaît dans planning.week le jour ciblé, pas le lendemain, puis rétablir.
$r = $httpPost('planning.exclure', [
    'tourtype_id' => $tt1Id,
    'date' => $demain,
    'repetition' => 'jour',
], $disp);
$check('exclure jour → 200', $r['status'] === 200);

$w = $httpPost('planning.week', ['date' => $demain], $disp);
$dayDemain = $jourDe($w['body'], $demain);
$dayApres = $jourDe($w['body'], $apresDemain);
$check(
    'planning.week renvoie exclues jour pour demain uniquement',
    $dayDemain !== null
        && count($dayDemain['exclues'] ?? []) === 1
        && ($dayDemain['exclues'][0]['tourtype_id'] ?? '') === $tt1Id
        && ($dayDemain['exclues'][0]['repetition'] ?? '') === 'jour'
        && ($dayApres === null || count($dayApres['exclues'] ?? []) === 0),
    json_encode($dayDemain['exclues'] ?? [])
);

$r = $httpPost('planning.retablir', [
    'tourtype_id' => $tt1Id,
    'date' => $demain,
    'repetition' => 'jour',
], $disp);
$w = $httpPost('planning.week', ['date' => $demain], $disp);
$dayDemain = $jourDe($w['body'], $demain);
$check('retablir jour → disparaît de exclues', $r['status'] === 200 && count($dayDemain['exclues'] ?? []) === 0);

// 4. Exclure hebdo : apparaît dans la semaine courante et la semaine suivante (+7j).
$r = $httpPost('planning.exclure', [
    'tourtype_id' => $tt1Id,
    'date' => $dans3Jours,
    'repetition' => 'hebdo',
], $disp);
$check('exclure hebdo → 200', $r['status'] === 200);

$w1 = $httpPost('planning.week', ['date' => $dans3Jours], $disp);
$w2 = $httpPost('planning.week', ['date' => $dans10Jours], $disp);
$d3 = $jourDe($w1['body'], $dans3Jours);
$d10 = $jourDe($w2['body'], $dans10Jours);
$check(
    'planning.week renvoie exclues hebdo sur la semaine et la suivante',
    ($d3['exclues'][0]['tourtype_id'] ?? '') === $tt1Id
        && ($d3['exclues'][0]['repetition'] ?? '') === 'hebdo'
        && ($d10['exclues'][0]['tourtype_id'] ?? '') === $tt1Id
        && ($d10['exclues'][0]['repetition'] ?? '') === 'hebdo'
);

// 5. Une affectation sur un jour exclu reste visible et retire la tournée de exclues ce jour-là.
$assign = $httpPost('planning.assign', [
    'date' => $dans3Jours,
    'tourtype_id' => $tt1Id,
    'chauffeur_id' => $chId,
    'depart_prevu' => '05:30',
], $disp);
$check('affectation sur jour exclu → 200', $assign['status'] === 200);

$w1 = $httpPost('planning.week', ['date' => $dans3Jours], $disp);
$w2 = $httpPost('planning.week', ['date' => $dans10Jours], $disp);
$d3 = $jourDe($w1['body'], $dans3Jours);
$d10 = $jourDe($w2['body'], $dans10Jours);
$affTrouvee = false;
foreach (($d3['affectations'] ?? []) as $a) {
    if (($a['tourtype_id'] ?? '') === $tt1Id && ($a['chauffeur_id'] ?? '') === $chId) {
        $affTrouvee = true;
    }
}
$check(
    'affectation gagne sur exclusion (visible dans affectations, absente de exclues) et hebdo reste active sur +7j',
    $affTrouvee && count($d3['exclues'] ?? []) === 0 && count($d10['exclues'] ?? []) === 1
);

// 6. Rétablir hebdo → disparaît des semaines suivantes.
$r = $httpPost('planning.retablir', [
    'tourtype_id' => $tt1Id,
    'date' => $dans10Jours,
    'repetition' => 'hebdo',
], $disp);
$w2 = $httpPost('planning.week', ['date' => $dans10Jours], $disp);
$d10 = $jourDe($w2['body'], $dans10Jours);
$check('retablir hebdo → disparaît de exclues', $r['status'] === 200 && count($d10['exclues'] ?? []) === 0);

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
