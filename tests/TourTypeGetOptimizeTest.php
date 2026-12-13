<?php
declare(strict_types=1);

/**
 * Tests de bout en bout pour `tourtypes.get` et l'optimisation d'ordre :
 *  - `tourtypes.get` : tournée normale (12 points), tournée ponctuelle, id inconnu → 404, autre entreprise → 404.
 *  - Scénarios (a) tournée normale 12 points, (b) tournée ponctuelle issue de `repartition.affecter`,
 *    (c) tournée créée il y a moins de 10 s : dans les 3 cas `tourtypes.get` → `optimize` → `tourtypes.save`
 *    réussit, conserve `ponctuelle = 1` et l'affectation planning sans faire apparaître la ponctuelle dans `tourtypes.list`.
 *
 * Exécution : php tests/TourTypeGetOptimizeTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

const TTGET_PORT = 8023;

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

$testDb = 'prime_logistics_ttget_test';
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

$entA = '11111111-1111-4111-8111-1111111111a1';
$entB = '11111111-1111-4111-8111-1111111111b2';
$adminA = '22222222-2222-4222-8222-2222222222a1';
$chaufA = '33333333-3333-4333-8333-3333333333a1';
$adminB = '22222222-2222-4222-8222-2222222222b2';

$pdo->prepare('INSERT INTO entreprises (id, nom, depot_label, depot_lat, depot_lng) VALUES (?, ?, ?, ?, ?)')
    ->execute([$entA, 'Entreprise A', 'Dépôt Lyon', 45.7350, 4.8420]);
$pdo->prepare('INSERT INTO entreprises (id, nom, depot_label, depot_lat, depot_lng) VALUES (?, ?, ?, ?, ?)')
    ->execute([$entB, 'Entreprise B', 'Dépôt B', 48.8566, 2.3522]);

$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$hash = password_hash('MotDePasseTest1', PASSWORD_DEFAULT);
$insUser->execute([$adminA, $entA, 'Admin A', 'admin.a@ttget.test', $hash, 'admin']);
$insUser->execute([$chaufA, $entA, 'Chauffeur A', 'chauf.a@ttget.test', $hash, 'chauffeur']);
$insUser->execute([$adminB, $entB, 'Admin B', 'admin.b@ttget.test', $hash, 'admin']);

// 12 points dans un ordre volontairement non optimal (zig-zag) pour la tournée normale.
$ttNormale = '44444444-4444-4444-8444-444444444401';
$ttAutreEnt = '44444444-4444-4444-8444-444444444402';
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0)')
    ->execute([$ttNormale, $entA, 'Tournée 12 points']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0)')
    ->execute([$ttAutreEnt, $entB, 'Tournée B']);

$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)');
$insTtl = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, ?, 0)');
$coords = [
    [45.7900, 4.8900],
    [45.7400, 4.8450],
    [45.7850, 4.8800],
    [45.7450, 4.8500],
    [45.7800, 4.8700],
    [45.7500, 4.8550],
    [45.7750, 4.8650],
    [45.7550, 4.8350],
    [45.7700, 4.8600],
    [45.7600, 4.8320],
    [45.7650, 4.8580],
    [45.7480, 4.8300],
];
$lieuxIds = [];
foreach ($coords as $idx => [$lat, $lng]) {
    $lid = sprintf('66666666-6666-4666-8666-%012d', $idx + 1);
    $lieuxIds[] = $lid;
    $insLieu->execute([$lid, $entA, 'Point ' . ($idx + 1), ($idx + 1) . ' Rue Test, Lyon', $lat, $lng, 'magasin']);
    $insTtl->execute([$ttNormale, $lid, $idx]);
}

$cfgFile = testConfigFile('ttget', '<?php return ' . var_export([
    'app' => [
        'env' => 'dev',
        'allowed_origins' => ['http://127.0.0.1:' . TTGET_PORT],
        'allow_test_tunnels' => false,
        'timezone' => 'Europe/Paris',
    ],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0, 'timeout' => 1],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'db' => [
        'host' => $db['host'] ?? '127.0.0.1',
        'port' => (int) ($db['port'] ?? 3306),
        'name' => $testDb,
        'user' => (string) ($db['user'] ?? 'root'),
        'password' => (string) ($db['password'] ?? ''),
    ],
], true) . ';');

$rlCacheDir = __DIR__ . '/../storage/cache/rate-limit';
foreach (glob($rlCacheDir . '/*.json') ?: [] as $f) {
    @unlink($f);
}

$server = testServerStart(TTGET_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $cfgFile], dirname(__DIR__));
if (!testServerWait($server)) {
    testServerStop($server);
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    fwrite(STDERR, "Serveur de test non prêt\n");
    exit(1);
}

$call = static function (string $action, array $payload, ?array $session = null): array {
    $headers = [
        'Content-Type: application/json',
        'X-Requested-With: PrimeLogistics',
        'Origin: http://127.0.0.1:' . TTGET_PORT,
    ];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $handle = curl_init('http://127.0.0.1:' . TTGET_PORT . '/api/?action=' . urlencode($action));
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $raw = (string) curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    $headerSize = (int) curl_getinfo($handle, CURLINFO_HEADER_SIZE);
    curl_close($handle);
    $headerText = substr($raw, 0, $headerSize);
    $bodyText = substr($raw, $headerSize);
    $cookie = null;
    if (preg_match('/Set-Cookie:\s*pl_session=([^;\r\n]+)/i', $headerText, $m)) {
        $cookie = $m[1];
    }

    return [
        'status' => $status,
        'cookie' => $cookie,
        'body' => json_decode($bodyText, true) ?: [],
    ];
};

$login = static function (string $email) use ($call): array {
    $r = $call('auth.login', ['email' => $email, 'password' => 'MotDePasseTest1']);

    return [
        'cookie' => (string) $r['cookie'],
        'csrf' => (string) ($r['body']['data']['csrf'] ?? ''),
    ];
};

$sessA = $login('admin.a@ttget.test');
$sessB = $login('admin.b@ttget.test');

// Helper qui reproduit exactement optimiserOrdreTourType() (tourtypes.get -> optimize -> tourtypes.save).
$optimiserEtSauver = static function (string $id) use ($call, $sessA): array {
    $get = $call('tourtypes.get', ['id' => $id], $sessA);
    if ($get['status'] !== 200) {
        return ['ok' => false, 'etape' => 'get', 'res' => $get];
    }
    $tt = $get['body']['data']['tourtype'];
    $places = $tt['places'];
    $opt = $call('optimize', [
        'depot' => ['lat' => 45.7350, 'lng' => 4.8420],
        'stops' => array_map(static fn (array $p): array => [
            'id' => $p['id'],
            'label' => $p['nom'],
            'lat' => $p['lat'],
            'lng' => $p['lng'],
            'placeId' => $p['id'],
            'serviceS' => 1200,
            'window' => null,
        ], $places),
        'depart_at' => date('Y-m-d\T05:00:00+01:00'),
        'service_s' => array_fill(0, count($places), 1200),
        'leg_factors' => [],
        'return_to_depot' => false,
    ], $sessA);
    if ($opt['status'] !== 200) {
        return ['ok' => false, 'etape' => 'optimize', 'res' => $opt];
    }
    $parId = [];
    foreach ($places as $p) {
        $parId[(string) $p['id']] = $p;
    }
    $ordre = [];
    foreach ($opt['body']['data']['stops'] ?? [] as $s) {
        if (isset($parId[(string) $s['id']])) {
            $ordre[] = $parId[(string) $s['id']] + ['archive' => false];
        }
    }
    $save = $call('tourtypes.save', ['tourtype' => ['id' => $id, 'nom' => $tt['nom'], 'places' => $ordre]], $sessA);
    if ($save['status'] !== 200) {
        return ['ok' => false, 'etape' => 'save', 'res' => $save];
    }

    return [
        'ok' => true,
        'avant' => array_map(static fn (array $p): string => (string) $p['id'], $places),
        'apres' => array_map(static fn (array $p): string => (string) $p['id'], $ordre),
        'save' => $save['body']['data']['tourtype'],
    ];
};

// 1. Tests tourtypes.get
$rNorm = $call('tourtypes.get', ['id' => $ttNormale], $sessA);
$check(
    'tourtypes.get : tournée normale 12 points → 200',
    $rNorm['status'] === 200
        && ($rNorm['body']['data']['tourtype']['ponctuelle'] ?? true) === false
        && count($rNorm['body']['data']['tourtype']['places'] ?? []) === 12
);

$rInconnu = $call('tourtypes.get', ['id' => '99999999-9999-4999-8999-999999999999'], $sessA);
$check(
    'tourtypes.get : id inconnu → 404 TOURTYPE_NOT_FOUND',
    $rInconnu['status'] === 404 && ($rInconnu['body']['error']['code'] ?? '') === 'TOURTYPE_NOT_FOUND',
    'HTTP ' . $rInconnu['status']
);

$rAutre = $call('tourtypes.get', ['id' => $ttAutreEnt], $sessA);
$check(
    'tourtypes.get : autre entreprise → 404 TOURTYPE_NOT_FOUND',
    $rAutre['status'] === 404 && ($rAutre['body']['error']['code'] ?? '') === 'TOURTYPE_NOT_FOUND',
    'HTTP ' . $rAutre['status']
);

$rChauf = $call('tourtypes.get', ['id' => $ttNormale], $login('chauf.a@ttget.test'));
$check('tourtypes.get : chauffeur refusé → 403', $rChauf['status'] === 403, 'HTTP ' . $rChauf['status']);

// 2. Scénario (a) : optimiser une tournée normale de 12 points
$resA = $optimiserEtSauver($ttNormale);
$check(
    'Scénario (a) : optimisation tournée normale 12 points change l\'ordre et enregistre',
    $resA['ok'] && count($resA['apres']) === 12 && $resA['avant'] !== $resA['apres']
);

// 3. Scénario (b) : tournée ponctuelle créée via repartition.affecter
$demain = (new DateTimeImmutable('tomorrow'))->format('Y-m-d');
$repAffect = $call('repartition.affecter', [
    'date' => $demain,
    'heure_depart' => '05:00',
    'enregistrer_types' => false,
    'tournees' => [
        [
            'chauffeur_id' => $chaufA,
            'nom' => 'Répartition ponctuelle',
            'point_ids' => array_slice($lieuxIds, 0, 5),
        ],
    ],
], $sessA);
$check('Répartition affecter OK', $repAffect['status'] === 200 && !empty($repAffect['body']['data']['tournees']), 'HTTP ' . $repAffect['status']);
$ttPonctuelleId = (string) ($repAffect['body']['data']['tournees'][0]['tournee_type_id'] ?? '');
$affId = (string) ($repAffect['body']['data']['tournees'][0]['affectation_id'] ?? '');

$rPonctGet = $call('tourtypes.get', ['id' => $ttPonctuelleId], $sessA);
$check(
    'tourtypes.get : tournée ponctuelle → 200 avec ponctuelle = true',
    $rPonctGet['status'] === 200
        && ($rPonctGet['body']['data']['tourtype']['ponctuelle'] ?? false) === true
        && count($rPonctGet['body']['data']['tourtype']['places'] ?? []) === 5
);

$resB = $optimiserEtSauver($ttPonctuelleId);
$check(
    'Scénario (b) : optimisation tournée ponctuelle change l\'ordre et enregistre',
    $resB['ok'] && count($resB['apres']) === 5 && $resB['avant'] !== $resB['apres']
);

$listApresB = $call('tourtypes.list', [], $sessA);
$listIdsB = array_map(static fn (array $t): string => (string) $t['id'], $listApresB['body']['data']['tourtypes'] ?? []);
$ponctCol = $pdo->prepare('SELECT ponctuelle FROM tournees_types WHERE id = ?');
$ponctCol->execute([$ttPonctuelleId]);
$affRow = $pdo->prepare('SELECT tournee_type_id, chauffeur_id FROM affectations WHERE id = ?');
$affRow->execute([$affId]);
$affData = $affRow->fetch();
$check(
    'Scénario (b) : la tournée ponctuelle reste ponctuelle, hors tourtypes.list, planning inchangé',
    (int) $ponctCol->fetchColumn() === 1
        && !in_array($ttPonctuelleId, $listIdsB, true)
        && is_array($affData)
        && (string) $affData['tournee_type_id'] === $ttPonctuelleId
        && (string) $affData['chauffeur_id'] === $chaufA
);

// 4. Scénario (c) : tournée créée il y a moins de 10 s puis optimisée tout de suite
$createRecent = $call('tourtypes.save', [
    'tourtype' => [
        'nom' => 'Tournée Récente',
        'places' => array_map(static fn (string $lid): array => ['id' => $lid, 'archive' => false], array_slice($lieuxIds, 0, 4)),
    ],
], $sessA);
$ttRecenteId = (string) ($createRecent['body']['data']['tourtype']['id'] ?? '');
$resC = $optimiserEtSauver($ttRecenteId);
$rRecentGet = $call('tourtypes.get', ['id' => $ttRecenteId], $sessA);
$ordreFinalC = array_map(static fn (array $p): string => (string) $p['id'], $rRecentGet['body']['data']['tourtype']['places'] ?? []);
$check(
    'Scénario (c) : tournée créée à l\'instant optimisée et enregistrée sans erreur',
    $createRecent['status'] === 200 && $resC['ok'] && $resC['avant'] !== $resC['apres'] && $ordreFinalC === $resC['apres']
);

testServerStop($server);
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
@unlink($cfgFile);
foreach (glob($rlCacheDir . '/*.json') ?: [] as $f) {
    @unlink($f);
}

echo "Résultat : {$checks} vérifications, {$failures} échec(s).\n";
exit($failures === 0 ? 0 : 1);
