<?php
declare(strict_types=1);

/**
 * Tests serveur V1.3.2 — Points archivés, réactivation, suppression définitive (`places.delete`)
 * et préservation de l'historique des tournées passées.
 *
 * Exécution : php tests/PlacesArchiveDeleteTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Repositories\Repository;

const APP_PORT = 8021;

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

$testConfig = <<<'PHP'
<?php
return [
    'app' => [
        'env' => 'dev',
        'allowed_origins' => ['http://127.0.0.1:8021'],
        'allow_test_tunnels' => false,
        'public_url' => '',
        'timezone' => 'Europe/Paris',
    ],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'rate_limit' => [
        'auth' => ['login' => 100],
        'places' => ['list' => 100, 'usage' => 100, 'save' => 100, 'archive' => 100, 'delete' => 100],
        'tourtypes' => ['list' => 100, 'get' => 100, 'save' => 100, 'move_places' => 100],
        'history' => ['list' => 100],
    ],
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

$pdo = new PDO(
    'mysql:dbname=' . $testDb . ';charset=utf8mb4',
    (string) ($rootConfig['db']['user'] ?? 'root'),
    (string) ($rootConfig['db']['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);
foreach (glob(__DIR__ . '/../database/migrations/*.sql') ?: [] as $file) {
    $pdo->exec(file_get_contents($file));
}

$ENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
$ENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
$ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111';
$DISP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-222222222222';
$CHAUF_A = 'aaaaaaaa-aaaa-4aaa-8aaa-333333333333';
$ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-111111111111';

$L_ACTIF = 'dddd1111-1111-4111-8111-111111111111';
$L_SUPPR = 'dddd1111-1111-4111-8111-222222222222';
$L_TROIS = 'dddd1111-1111-4111-8111-444444444444';
$L_AUTRE_ENT = 'dddd2222-2222-4222-8222-333333333333';
$TT_A = 'ffff1111-1111-4111-8111-111111111111';
$TT_PONCT = 'ffff1111-1111-4111-8111-999999999999';
$TOUR_PASSEE = 'aaaa9999-9999-4999-8999-111111111111';
$ARRET_PASSE = 'aaaa8888-8888-4888-8888-111111111111';

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_A, 'Entreprise A']);
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_B, 'Entreprise B']);

$insUser = $pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
);
$insUser->execute([$ADMIN_A, $ENT_A, 'Admin A', 'admin.a@test.fr', password_hash('MotDePasseAdminA', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$DISP_A, $ENT_A, 'Disp A', 'disp.a@test.fr', password_hash('MotDePasseDispA', PASSWORD_DEFAULT), 'dispatcher']);
$insUser->execute([$CHAUF_A, $ENT_A, 'Chauf A', 'chauf.a@test.fr', password_hash('MotDePasseChaufA', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$ADMIN_B, $ENT_B, 'Admin B', 'admin.b@test.fr', password_hash('MotDePasseAdminB', PASSWORD_DEFAULT), 'admin']);

$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type, archive) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insLieu->execute([$L_ACTIF, $ENT_A, 'Magasin Actif', '10 Rue Victor Hugo, 69002 Lyon', 45.7520, 4.8280, 'magasin', 0]);
$insLieu->execute([$L_SUPPR, $ENT_A, 'Boutique Historique', '25 Avenue Jean Jaurès, 69007 Lyon', 45.7440, 4.8390, 'boutique', 0]);
$insLieu->execute([$L_TROIS, $ENT_A, 'Magasin Trois', '5 Rue Mercière, 69002 Lyon', 45.7640, 4.8330, 'magasin', 0]);
$insLieu->execute([$L_AUTRE_ENT, $ENT_B, 'Point B', '1 Place B', 45.7100, 4.7100, 'magasin', 1]);

$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0)')->execute([$TT_A, $ENT_A, 'Tournée A']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 1)')->execute([$TT_PONCT, $ENT_A, 'Ponctuelle X']);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, ?, 0)')
    ->execute([$TT_A, $L_ACTIF, 0]);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, ?, 0)')
    ->execute([$TT_A, $L_SUPPR, 1]);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, ?, 0)')
    ->execute([$TT_A, $L_TROIS, 2]);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, ?, 0)')
    ->execute([$TT_PONCT, $L_SUPPR, 0]);

$hier = date('Y-m-d', strtotime('-1 day'));
$pdo->prepare(
    'INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
)->execute([$TOUR_PASSEE, $ENT_A, $CHAUF_A, $TT_A, 'Tournée A', $hier, $hier . ' 06:00:00', $hier . ' 09:00:00']);

$pdo->prepare(
    "INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, lieu_nom, lieu_adresse, position, statut)
     VALUES (?, ?, ?, ?, 'Boutique Historique', '25 Avenue Jean Jaurès, 69007 Lyon', 0, 'fait')"
)->execute([$ARRET_PASSE, $ENT_A, $TOUR_PASSEE, $L_SUPPR]);

$testConfigPath = testConfigFile('places_archive_delete', $testConfig);
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
});

try {
    $server = testServerStart(APP_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
    $ready = false;
    for ($i = 0; $i < 40; $i++) {
        $probe = @fsockopen('127.0.0.1', APP_PORT);
        if ($probe !== false) {
            fclose($probe);
            $ready = true;
            break;
        }
        usleep(100_000);
    }
    if (!$ready) {
        echo "Serveur de test injoignable\n";
        exit(1);
    }

    $post = static function (string $action, array $payload, ?array $session = null): array {
        $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT];
        if ($session !== null) {
            $headers[] = 'Cookie: pl_session=' . $session['cookie'];
            $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
        }
        $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=' . $action);
        curl_setopt_array($handle, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
            CURLOPT_HTTPHEADER => $headers,
        ]);
        $raw = (string) curl_exec($handle);
        $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        curl_close($handle);

        return ['status' => $status, 'body' => json_decode($raw, true) ?? []];
    };

    $sessionDe = static function (string $email, string $password): array {
        $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=auth.login');
        curl_setopt_array($handle, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => true,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
            CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT],
        ]);
        $raw = (string) curl_exec($handle);
        $headerSize = (int) curl_getinfo($handle, CURLINFO_HEADER_SIZE);
        curl_close($handle);
        preg_match('/^Set-Cookie:\s*pl_session=([^;\r\n]+)/im', substr($raw, 0, $headerSize), $m);
        $body = json_decode(substr($raw, $headerSize), true) ?? [];

        return ['cookie' => $m[1] ?? '', 'csrf' => (string) ($body['data']['csrf'] ?? '')];
    };

    $admin = $sessionDe('admin.a@test.fr', 'MotDePasseAdminA');
    $disp = $sessionDe('disp.a@test.fr', 'MotDePasseDispA');
    $chauf = $sessionDe('chauf.a@test.fr', 'MotDePasseChaufA');
    $adminB = $sessionDe('admin.b@test.fr', 'MotDePasseAdminB');

    // 1. places.delete sur point non archivé -> 409
    $r = $post('places.delete', ['id' => $L_SUPPR], $admin);
    $check('places.delete sur point non archivé → 409', $r['status'] === 409
        && ($r['body']['error']['message'] ?? '') === 'Archivez le point avant de le supprimer',
        'HTTP ' . $r['status'] . ' ' . json_encode($r['body'], JSON_UNESCAPED_UNICODE));

    // 1b. places.usage avant archivage : liste les tournées types non ponctuelles uniquement.
    $r = $post('places.usage', ['id' => $L_SUPPR], $admin);
    $nomsUsage = array_map(static fn (array $t): string => (string) $t['nom'], $r['body']['data']['tourtypes'] ?? []);
    $check('places.usage avant archivage exclut les ponctuelles', $r['status'] === 200 && $nomsUsage === ['Tournée A'], json_encode($nomsUsage));

    // 2. Archiver le point -> places.archive { archive: true } -> archive = 1 et absent des tournées types, mais ligne ttl conservée
    $r = $post('places.archive', ['id' => $L_SUPPR, 'archive' => true], $disp);
    $check('places.archive → 200 et archive=true', $r['status'] === 200 && ($r['body']['data']['place']['archive'] ?? false) === true);

    $r = $post('tourtypes.get', ['id' => $TT_A], $admin);
    $idsTt = array_map(static fn (array $p): string => (string) $p['id'], $r['body']['data']['tourtype']['places'] ?? []);
    $check('point archivé absent de la tournée type', $idsTt === [$L_ACTIF, $L_TROIS], implode(',', $idsTt));

    $ttlArch = $pdo->prepare('SELECT position, archive FROM tournees_types_lieux WHERE tournee_type_id = ? AND lieu_id = ?');
    $ttlArch->execute([$TT_A, $L_SUPPR]);
    $ttlRow = $ttlArch->fetch(PDO::FETCH_ASSOC);
    $check('appartenance tournees_types_lieux conservée avec archive=1 et position=1', is_array($ttlRow) && (int) $ttlRow['archive'] === 1 && (int) $ttlRow['position'] === 1);

    // 3. Modifier un point archivé -> 409
    $r = $post('places.save', ['place' => ['id' => $L_SUPPR, 'nom' => 'Modif Interdite', 'lat' => 45.744, 'lng' => 4.839]], $admin);
    $check('places.save sur point archivé → 409', $r['status'] === 409, 'HTTP ' . $r['status']);

    // 4. Ajouter un point archivé à une tournée type -> refusé (409)
    $r = $post('tourtypes.save', [
        'tourtype' => [
            'id' => $TT_A,
            'nom' => 'Tournée A',
            'places' => [
                ['id' => $L_ACTIF, 'nom' => 'Magasin Actif', 'lat' => 45.752, 'lng' => 4.828],
                ['id' => $L_SUPPR, 'nom' => 'Boutique Historique', 'lat' => 45.744, 'lng' => 4.839],
            ],
        ],
    ], $admin);
    $check('tourtypes.save avec point archivé → 409', $r['status'] === 409, 'HTTP ' . $r['status']);

    $r = $post('tourtypes.move_places', ['to' => $TT_A, 'places' => [$L_SUPPR]], $admin);
    $check('tourtypes.move_places avec point archivé → 409', $r['status'] === 409, 'HTTP ' . $r['status']);

    // 5a. Réactiver avec « Remettre dans les tournées » (restore_tourtypes: true) → revient à sa position d'origine (pos 1)
    $r = $post('places.usage', ['id' => $L_SUPPR], $admin);
    $nomsArch = array_map(static fn (array $t): string => (string) $t['nom'], $r['body']['data']['tourtypes'] ?? []);
    $check('places.usage sur point archivé renvoie les tournées types archivées avec lui', $r['status'] === 200 && $nomsArch === ['Tournée A'], json_encode($nomsArch));

    $r = $post('places.archive', ['id' => $L_SUPPR, 'archive' => false, 'restore_tourtypes' => true], $admin);
    $check('réactivation avec « Remettre » → archive=false', $r['status'] === 200 && ($r['body']['data']['place']['archive'] ?? true) === false);

    $r = $post('tourtypes.get', ['id' => $TT_A], $admin);
    $idsTt = array_map(static fn (array $p): string => (string) $p['id'], $r['body']['data']['tourtype']['places'] ?? []);
    $check('réactivation avec « Remettre » restaure la position d’origine', $idsTt === [$L_ACTIF, $L_SUPPR, $L_TROIS], implode(',', $idsTt));

    $r = $post('tourtypes.get', ['id' => $TT_PONCT], $admin);
    $idsPonct = array_map(static fn (array $p): string => (string) $p['id'], $r['body']['data']['tourtype']['places'] ?? []);
    $check('tournée ponctuelle jamais proposée ni réactivée', $idsPonct === [], implode(',', $idsPonct));

    // 5b. Si la position d'origine est prise entre-temps, « Remettre » le place en fin de tournée
    $post('places.archive', ['id' => $L_SUPPR, 'archive' => true], $admin);
    $r = $post('tourtypes.save', [
        'tourtype' => [
            'id' => $TT_A,
            'nom' => 'Tournée A',
            'places' => [
                ['id' => $L_ACTIF, 'nom' => 'Magasin Actif', 'lat' => 45.752, 'lng' => 4.828],
                ['id' => $L_TROIS, 'nom' => 'Magasin Trois', 'lat' => 45.764, 'lng' => 4.833],
            ],
        ],
    ], $admin);
    $check('tourtypes.save des actifs réussit sans perdre l’appartenance archivée', $r['status'] === 200);
    $post('places.archive', ['id' => $L_SUPPR, 'archive' => false, 'restore_tourtypes' => true], $admin);
    $r = $post('tourtypes.get', ['id' => $TT_A], $admin);
    $idsTt = array_map(static fn (array $p): string => (string) $p['id'], $r['body']['data']['tourtype']['places'] ?? []);
    $check('si position d’origine occupée, « Remettre » place le point en fin de tournée', $idsTt === [$L_ACTIF, $L_TROIS, $L_SUPPR], implode(',', $idsTt));

    // 5c. Réactiver avec « Seulement réactiver » (restore_tourtypes: false) → actif mais hors tournées
    $post('places.archive', ['id' => $L_SUPPR, 'archive' => true], $admin);
    $r = $post('places.archive', ['id' => $L_SUPPR, 'archive' => false, 'restore_tourtypes' => false], $admin);
    $check('« Seulement réactiver » → archive=false', $r['status'] === 200 && ($r['body']['data']['place']['archive'] ?? true) === false);

    $r = $post('tourtypes.get', ['id' => $TT_A], $admin);
    $idsTt = array_map(static fn (array $p): string => (string) $p['id'], $r['body']['data']['tourtype']['places'] ?? []);
    $check('« Seulement réactiver » garde le point hors tournées', $idsTt === [$L_ACTIF, $L_TROIS], implode(',', $idsTt));

    // Remettre dans TT_A puis archiver pour tester que places.delete supprime bien les lignes ttl archivées
    $post('tourtypes.move_places', ['to' => $TT_A, 'places' => [$L_SUPPR]], $admin);
    $post('places.archive', ['id' => $L_SUPPR, 'archive' => true], $admin);

    // 6. Chauffeur -> 403
    $r = $post('places.delete', ['id' => $L_SUPPR], $chauf);
    $check('places.delete chauffeur → 403', $r['status'] === 403, 'HTTP ' . $r['status']);

    // 7. Autre entreprise -> 404
    $r = $post('places.delete', ['id' => $L_SUPPR], $adminB);
    $check('places.delete autre entreprise (A par B) → 404', $r['status'] === 404, 'HTTP ' . $r['status']);

    $r = $post('places.delete', ['id' => $L_AUTRE_ENT], $admin);
    $check('places.delete autre entreprise (B par A) → 404', $r['status'] === 404, 'HTTP ' . $r['status']);

    // 8. Mode « Voir en tant que » -> refusé (403 APERCU_LECTURE_SEULE)
    $r = $post('auth.apercu.start', ['utilisateur_id' => $DISP_A], $admin);
    $check('aperçu démarré (admin → disp)', $r['status'] === 200);
    $r = $post('places.delete', ['id' => $L_SUPPR], $admin);
    $check('places.delete en mode « Voir en tant que » → 403 APERCU_LECTURE_SEULE', $r['status'] === 403
        && ($r['body']['error']['code'] ?? '') === 'APERCU_LECTURE_SEULE', 'HTTP ' . $r['status']);
    $post('auth.apercu.stop', [], $admin);

    // 9. Suppression définitive d'un point archivé -> 200 + tournée passée toujours lisible
    $r = $post('places.delete', ['id' => $L_SUPPR], $disp);
    $check('places.delete sur point archivé (dispatcher) → 200', $r['status'] === 200 && ($r['body']['data']['deleted'] ?? false) === true);

    $stmtLieu = $pdo->prepare('SELECT COUNT(*) FROM lieux WHERE id = ?');
    $stmtLieu->execute([$L_SUPPR]);
    $check('lieu supprimé de la table lieux', (int) $stmtLieu->fetchColumn() === 0);

    $stmtTtl = $pdo->prepare('SELECT COUNT(*) FROM tournees_types_lieux WHERE lieu_id = ?');
    $stmtTtl->execute([$L_SUPPR]);
    $check('plus aucune ligne tournees_types_lieux pour le point supprimé', (int) $stmtTtl->fetchColumn() === 0);

    $stmtArret = $pdo->prepare('SELECT lieu_id, lieu_nom, lieu_adresse FROM arrets WHERE id = ?');
    $stmtArret->execute([$ARRET_PASSE]);
    $arretRow = $stmtArret->fetch(PDO::FETCH_ASSOC);
    $check('arrêt passé conservé avec lieu_id=NULL et instantané nom/adresse', is_array($arretRow)
        && $arretRow['lieu_id'] === null
        && $arretRow['lieu_nom'] === 'Boutique Historique'
        && $arretRow['lieu_adresse'] === '25 Avenue Jean Jaurès, 69007 Lyon');

    $r = $post('history.list', [], $admin);
    $tours = $r['body']['data']['tours'] ?? [];
    $stopHist = $tours[0]['stops'][0] ?? null;
    $check('history.list toujours lisible avec nom et adresse après suppression du point',
        $r['status'] === 200
        && count($tours) === 1
        && is_array($stopHist)
        && ($stopHist['nom'] ?? '') === 'Boutique Historique'
        && ($stopHist['label'] ?? '') === '25 Avenue Jean Jaurès, 69007 Lyon'
        && array_key_exists('placeId', $stopHist)
        && $stopHist['placeId'] === null,
        json_encode($stopHist, JSON_UNESCAPED_UNICODE));
} finally {
    if (isset($server)) {
        testServerStop($server);
    }
}

echo sprintf("%d/%d vérifications réussies\n", $checks - $failures, $checks);
exit($failures === 0 ? 0 : 1);
