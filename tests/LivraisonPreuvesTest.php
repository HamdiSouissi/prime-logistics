<?php
declare(strict_types=1);

/**
 * V1.4 — Tests serveur « Livraison & preuves » (migration 020, protocoles, médias, préparation, produits, droits).
 *
 * Base dédiée `prime_logistics_v14_livraison_test`, serveur HTTP de test sur le port 8024.
 * MySQL absent : « MySQL indisponible : suite ignorée ».
 * Exécution : php tests/LivraisonPreuvesTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

const LP_PORT = 8024;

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

$testDb = 'prime_logistics_v14_livraison_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo = new PDO(
    sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306), $testDb),
    (string) ($db['user'] ?? 'root'),
    (string) ($db['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
);

// 1. Migration 020 après 001..019 (idempotente), puis 021..032 qui dépendent de `livraisons`.
$migrations = glob(__DIR__ . '/../database/migrations/*.sql') ?: [];
sort($migrations);
$mig020 = null;
$migrationsApres = [];
foreach ($migrations as $file) {
    $norm = str_replace('\\', '/', $file);
    if (str_ends_with($norm, '020_livraison_preuves.sql')) {
        $mig020 = $file;
        continue;
    }
    if (basename($norm) > '020_livraison_preuves.sql') {
        $migrationsApres[] = $file;
        continue;
    }
    $pdo->exec((string) file_get_contents($file));
}

$sql020 = $mig020 !== null ? (string) file_get_contents($mig020) : '';
$migOk1 = false;
$migOk2 = false;
if ($sql020 !== '') {
    try {
        $pdo->exec($sql020);
        $migOk1 = true;
        $pdo->exec($sql020);
        $migOk2 = true;
        foreach ($migrationsApres as $file) {
            $pdo->exec((string) file_get_contents($file));
        }
    } catch (Throwable $e) {
        echo 'Erreur migration 020 : ' . $e->getMessage() . PHP_EOL;
    }
}
$check('migration 020 : appliquée sur base existante sans erreur', $migOk1);
$check('migration 020 : idempotente au second passage', $migOk2);

$tables020 = $pdo->query("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = '{$testDb}'")->fetchAll(PDO::FETCH_COLUMN);
foreach (['protocoles', 'protocoles_types_points', 'chargements', 'chargement_cagettes', 'livraisons', 'livraison_reponses', 'livraison_lignes', 'medias', 'produits', 'produits_imports', 'preparations', 'preparation_lignes'] as $t) {
    $check('migration 020 : table ' . $t . ' présente', in_array($t, $tables020, true));
}

// ------------------------------------------------------------------ Données de test
$ENT_A = '11111111-1111-4111-8111-111111111111';
$ENT_B = '22222222-2222-4222-8222-222222222222';
$ADMIN_A = '11111111-1111-4111-8111-000000000001';
$DISP_A = '11111111-1111-4111-8111-000000000002';
$PREP_A = '11111111-1111-4111-8111-000000000003';
$CHAUF_A1 = '11111111-1111-4111-8111-000000000004';
$CHAUF_A2 = '11111111-1111-4111-8111-000000000005';
$ADMIN_B = '22222222-2222-4222-8222-000000000001';

$LIEU_MAG = '11111111-aaaa-4111-8111-000000000001';
$LIEU_BOU = '11111111-aaaa-4111-8111-000000000002';
$TT_A = '11111111-bbbb-4111-8111-000000000001';

$tz = new DateTimeZone('Europe/Paris');
$now = new DateTimeImmutable('now', $tz);
$today = $now->format('Y-m-d');
$demain = $now->modify('+1 day')->format('Y-m-d');
$hier = $now->modify('-1 day')->format('Y-m-d');

$AFF_TODAY_NON_DEM = '11111111-cccc-4111-8111-000000000001';
$AFF_TODAY_DEM = '11111111-cccc-4111-8111-000000000002';
$AFF_HIER = '11111111-cccc-4111-8111-000000000003';
$TOUR_DEM = '11111111-dddd-4111-8111-000000000001';
$ARRET_MAG = '11111111-eeee-4111-8111-000000000001';
$ARRET_BOU = '11111111-eeee-4111-8111-000000000002';

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_A, 'Entreprise A']);
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_B, 'Entreprise B']);

$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$insUser->execute([$ADMIN_A, $ENT_A, 'Admin A', 'admin.a@test.fr', password_hash('SecretAdmin1', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$DISP_A, $ENT_A, 'Disp A', 'disp.a@test.fr', password_hash('SecretDisp1', PASSWORD_DEFAULT), 'dispatcher']);
$insUser->execute([$PREP_A, $ENT_A, 'Prep A', 'prep.a@test.fr', password_hash('SecretPrep1', PASSWORD_DEFAULT), 'preparateur']);
$insUser->execute([$CHAUF_A1, $ENT_A, 'Chauffeur 1', 'c1.a@test.fr', password_hash('SecretChauf1', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$CHAUF_A2, $ENT_A, 'Chauffeur 2', 'c2.a@test.fr', password_hash('SecretChauf2', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$ADMIN_B, $ENT_B, 'Admin B', 'admin.b@test.fr', password_hash('SecretAdminB', PASSWORD_DEFAULT), 'admin']);

$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, numero, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insLieu->execute([$LIEU_MAG, $ENT_A, 'Magasin Garibaldi', 'M-101', '12 Rue Garibaldi, 69007 Lyon', 45.7480, 4.8480, 'magasin']);
$insLieu->execute([$LIEU_BOU, $ENT_A, 'Boutique Bellecour', 'B-202', '8 Place Bellecour, 69002 Lyon', 45.7577, 4.8320, 'boutique']);

$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TT_A, $ENT_A, 'Tournée A']);
$insTtl = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)');
$insTtl->execute([$TT_A, $LIEU_MAG, 0]);
$insTtl->execute([$TT_A, $LIEU_BOU, 1]);

$insAff = $pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu) VALUES (?, ?, ?, ?, ?, ?)');
$insAff->execute([$AFF_TODAY_NON_DEM, $ENT_A, $today, $TT_A, $CHAUF_A1, '08:00:00']);
$insAff->execute([$AFF_TODAY_DEM, $ENT_A, $today, $TT_A, $CHAUF_A1, '05:00:00']);
$insAff->execute([$AFF_HIER, $ENT_A, $hier, $TT_A, $CHAUF_A1, '05:00:00']);

$pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)')
    ->execute([$TOUR_DEM, $ENT_A, $CHAUF_A1, $AFF_TODAY_DEM, $TT_A, 'Tournée A', $today, $today . ' 05:01:00']);

$insArret = $pdo->prepare('INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse) VALUES (?, ?, ?, ?, ?, ?, ?)');
$insArret->execute([$ARRET_MAG, $ENT_A, $TOUR_DEM, $LIEU_MAG, 0, 'Magasin Garibaldi', '12 Rue Garibaldi']);
$insArret->execute([$ARRET_BOU, $ENT_A, $TOUR_DEM, $LIEU_BOU, 1, 'Boutique Bellecour', '8 Place Bellecour']);

// ------------------------------------------------------------------ Serveur HTTP de test
$testConfig = sprintf(<<<'PHP'
<?php
return [
    'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:%d'], 'allow_test_tunnels' => false, 'public_url' => '', 'timezone' => 'Europe/Paris'],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'rate_limit' => ['auth' => ['login' => 100]],
    'db' => ['host' => %s, 'port' => %d, 'name' => %s, 'user' => %s, 'password' => %s],
];
PHP, LP_PORT, var_export((string) ($db['host'] ?? '127.0.0.1'), true), (int) ($db['port'] ?? 3306),
    var_export($testDb, true), var_export((string) ($db['user'] ?? 'root'), true), var_export((string) ($db['password'] ?? ''), true));
$testConfigPath = testConfigFile('livraison-preuves', $testConfig);

$rrmdir = static function (string $dir) use (&$rrmdir): void {
    if (!is_dir($dir)) {
        return;
    }
    foreach (scandir($dir) ?: [] as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $p = $dir . DIRECTORY_SEPARATOR . $entry;
        if (is_dir($p)) {
            $rrmdir($p);
        } else {
            @unlink($p);
        }
    }
    @rmdir($dir);
};

$mediaDirEntA = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'medias' . DIRECTORY_SEPARATOR . $ENT_A;
$tmpFiles = [];
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath, $mediaDirEntA, $rrmdir, &$tmpFiles): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
    $rrmdir($mediaDirEntA);
    foreach ($tmpFiles as $f) {
        @unlink($f);
    }
});

$ready = false;
try {
    $server = testServerStart(LP_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
    $ready = testServerWait($server);
} catch (RuntimeException $e) {
    echo $e->getMessage() . PHP_EOL;
}
$check('serveur de test démarré', $ready);
if (!$ready) {
    echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
    exit(1);
}

$post = static function (string $action, array $body, ?array $session = null): array {
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . LP_PORT];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $ch = curl_init('http://127.0.0.1:' . LP_PORT . '/api/?action=' . $action);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : [], 'raw' => (string) $raw];
};

$postMultipart = static function (string $action, array $fields, string $filePath, string $mime, string $filename, array $session): array {
    $headers = [
        'X-Requested-With: PrimeLogistics',
        'Origin: http://127.0.0.1:' . LP_PORT,
        'Cookie: pl_session=' . $session['cookie'],
        'X-CSRF-Token: ' . $session['csrf'],
    ];
    $postFields = $fields + ['fichier' => new CURLFile($filePath, $mime, $filename)];
    $ch = curl_init('http://127.0.0.1:' . LP_PORT . '/api/?action=' . $action);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $postFields,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : [], 'raw' => (string) $raw];
};

$get = static function (string $actionAndQuery, array $session): array {
    $headers = [
        'Sec-Fetch-Site: same-origin',
        'Cookie: pl_session=' . $session['cookie'],
    ];
    $ch = curl_init('http://127.0.0.1:' . LP_PORT . '/api/?action=' . $actionAndQuery);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    return ['status' => $status, 'raw' => (string) $raw];
};

$sessionDe = static function (string $email, string $password) use ($check): array {
    $ch = curl_init('http://127.0.0.1:' . LP_PORT . '/api/?action=auth.login');
    $cookie = null;
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . LP_PORT],
        CURLOPT_HEADERFUNCTION => static function ($ch, $line) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $cookie = $m[1];
            }

            return strlen($line);
        },
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $body = is_string($raw) ? json_decode($raw, true) : [];
    $check('connexion ' . $email, $status === 200 && $cookie !== null, 'HTTP ' . $status);

    return ['cookie' => (string) $cookie, 'csrf' => (string) ($body['data']['csrf'] ?? '')];
};

$uuid = static fn (): string => sprintf('%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x', random_int(0, 0xffff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xfff), random_int(0, 0xfff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff));

$adminA = $sessionDe('admin.a@test.fr', 'SecretAdmin1');
$dispA = $sessionDe('disp.a@test.fr', 'SecretDisp1');
$prepA = $sessionDe('prep.a@test.fr', 'SecretPrep1');
$chaufA1 = $sessionDe('c1.a@test.fr', 'SecretChauf1');
$chaufA2 = $sessionDe('c2.a@test.fr', 'SecretChauf2');
$adminB = $sessionDe('admin.b@test.fr', 'SecretAdminB');

// ------------------------------------------------------------------ 2. Préparation & rôles du Préparateur
$rPrepSem = $post('preparation.semaine', ['date' => $today], $prepA);
$check('préparateur : preparation.semaine → 200', $rPrepSem['status'] === 200, 'HTTP ' . $rPrepSem['status']);

$rPrepSaveOk = $post('preparation.point.save', [
    'cle' => $AFF_TODAY_NON_DEM,
    'lieu_id' => $LIEU_MAG,
    'date' => $today,
    'cagettes' => 4,
    'lignes' => [['libelle' => 'Yaourt Nature x4', 'quantite' => 6, 'code_barres' => '376000000001']],
], $prepA);
$check('préparateur : peut préparer une tournée planifiée du jour non démarrée', $rPrepSaveOk['status'] === 200 && ($rPrepSaveOk['body']['data']['statut'] ?? '') === 'prepare', 'HTTP ' . $rPrepSaveOk['status'] . ' ' . $rPrepSaveOk['raw']);

$rPrepDem = $post('preparation.point.save', [
    'cle' => $AFF_TODAY_DEM,
    'lieu_id' => $LIEU_MAG,
    'date' => $today,
    'lignes' => [['libelle' => 'Yaourt Nature x4', 'quantite' => 3]],
], $prepA);
$check('préparateur : tournée déjà démarrée refusée (409 TOURNEE_DEMARREE)', $rPrepDem['status'] === 409 && ($rPrepDem['body']['error']['code'] ?? '') === 'TOURNEE_DEMARREE', 'HTTP ' . $rPrepDem['status']);

$rPrepHier = $post('preparation.point.save', [
    'cle' => $AFF_HIER,
    'lieu_id' => $LIEU_MAG,
    'date' => $hier,
    'lignes' => [['libelle' => 'Yaourt Nature x4', 'quantite' => 2]],
], $prepA);
$check('préparateur : jour passé refusé (409 JOUR_NON_PREPARABLE)', $rPrepHier['status'] === 409 && ($rPrepHier['body']['error']['code'] ?? '') === 'JOUR_NON_PREPARABLE', 'HTTP ' . $rPrepHier['status']);

foreach (['users.list', 'activite.choisir', 'protocoles.parametres.save', 'tourtypes.save', 'places.save'] as $routeAdmin) {
    $rForb = $post($routeAdmin, [], $prepA);
    $check('préparateur : route admin ' . $routeAdmin . ' refusée (403)', $rForb['status'] === 403, 'HTTP ' . $rForb['status']);
}

// ------------------------------------------------------------------ 3. Activation activité & protocoles
$rAct = $post('activite.choisir', ['activite' => 'produits_frais'], $adminA);
$check('admin : activite.choisir → 200 avec 3 protocoles', $rAct['status'] === 200
    && isset($rAct['body']['data']['protocoles']['chargement']['id'])
    && isset($rAct['body']['data']['protocoles']['magasin']['id'])
    && isset($rAct['body']['data']['protocoles']['boutique']['id']));

$protoChargId = (string) ($rAct['body']['data']['protocoles']['chargement']['id'] ?? '');
$protoMagId = (string) ($rAct['body']['data']['protocoles']['magasin']['id'] ?? '');
$protoBouId = (string) ($rAct['body']['data']['protocoles']['boutique']['id'] ?? '');

// ------------------------------------------------------------------ 4. Chargement au dépôt
$chargId = $uuid();
$mCh1 = $uuid();
$mCh2 = $uuid();
$mCh3 = $uuid();
$rChEnCours = $post('chargement.enregistrer', [
    'id' => $chargId,
    'tournee_id' => $TOUR_DEM,
    'protocole_id' => $protoChargId,
    'debut' => $today . 'T05:00:00+01:00',
    'statut' => 'en_cours',
    'cagettes' => [$ARRET_MAG => 4, $ARRET_BOU => 2],
    'medias' => [
        ['id' => $mCh1, 'etape' => 'CH', 'action' => 'photo_temp_camion', 'type' => 'photo', 'temperature' => 3.5],
        ['id' => $mCh2, 'etape' => 'CH', 'action' => 'photo_cagettes', 'type' => 'photo'],
        ['id' => $mCh3, 'etape' => 'CH', 'action' => 'photo_plaque', 'type' => 'photo'],
    ],
], $chaufA1);
$check('chargement : brouillon enregistré', $rChEnCours['status'] === 200, 'HTTP ' . $rChEnCours['status'] . ' ' . $rChEnCours['raw']);

$rChVal = $post('chargement.enregistrer', [
    'id' => $chargId,
    'tournee_id' => $TOUR_DEM,
    'protocole_id' => $protoChargId,
    'debut' => $today . 'T05:00:00+01:00',
    'fin' => $today . 'T05:10:00+01:00',
    'statut' => 'valide',
    'cagettes' => [$ARRET_MAG => 4, $ARRET_BOU => 2],
    'medias' => [
        ['id' => $mCh1, 'etape' => 'CH', 'action' => 'photo_temp_camion', 'type' => 'photo', 'temperature' => 3.5],
        ['id' => $mCh2, 'etape' => 'CH', 'action' => 'photo_cagettes', 'type' => 'photo'],
        ['id' => $mCh3, 'etape' => 'CH', 'action' => 'photo_plaque', 'type' => 'photo'],
    ],
], $chaufA1);
$check('chargement : validé', $rChVal['status'] === 200 && ($rChVal['body']['data']['statut'] ?? '') === 'valide', 'HTTP ' . $rChVal['status']);

$rChReopen = $post('chargement.enregistrer', [
    'id' => $chargId,
    'tournee_id' => $TOUR_DEM,
    'protocole_id' => $protoChargId,
    'debut' => $today . 'T05:00:00+01:00',
    'statut' => 'en_cours',
], $chaufA1);
$check('chargement : impossible de repasser en_cours une fois validé (409)', $rChReopen['status'] === 409, 'HTTP ' . $rChReopen['status']);

// ------------------------------------------------------------------ 5. Protocole Magasin : verrouillage strict & gel après D
$livMagId = $uuid();
$mA1 = $uuid();
$mB1 = $uuid();
$mB2 = $uuid();
$mB3 = $uuid();
$mC1 = $uuid();
$mD1 = $uuid();

// Brouillon incomplet (sans C validée ni signature) → verrouiller refusé
$rMagPartiel = $post('livraison.enregistrer', [
    'id' => $livMagId,
    'arret_id' => $ARRET_MAG,
    'protocole_id' => $protoMagId,
    'statut' => 'en_cours',
    'etape_courante' => 'B',
    'etapes_validees' => ['A'],
    'ouverte_le' => $today . 'T06:00:00+01:00',
    'reponses' => ['A' => ['photo_temp_camion' => ['media_id' => $mA1, 'temperature' => 2.8]]],
    'medias' => [['id' => $mA1, 'etape' => 'A', 'action' => 'photo_temp_camion', 'type' => 'photo', 'temperature' => 2.8]],
], $chaufA1);
$check('magasin : enregistrement partiel accepté', $rMagPartiel['status'] === 200, 'HTTP ' . $rMagPartiel['status']);

$rVerrouRefuse = $post('livraison.verrouiller', ['id' => $livMagId], $chaufA1);
$check('magasin : verrouillage sans A/B/C complets refusé (409 OBLIGATIONS_MANQUANTES)',
    $rVerrouRefuse['status'] === 409 && ($rVerrouRefuse['body']['error']['code'] ?? '') === 'OBLIGATIONS_MANQUANTES',
    'HTTP ' . $rVerrouRefuse['status'] . ' ' . $rVerrouRefuse['raw']);

// Brouillon avec B et C validés dans l'ordre C puis B (B ⇄ C), mais A non validée → verrouiller toujours refusé
$rMagSansA = $post('livraison.enregistrer', [
    'id' => $livMagId,
    'arret_id' => $ARRET_MAG,
    'protocole_id' => $protoMagId,
    'statut' => 'en_cours',
    'etape_courante' => 'D',
    'etapes_validees' => ['C', 'B'],
    'ouverte_le' => $today . 'T06:00:00+01:00',
    'responsable_nom' => 'Mme Martin',
    'reponses' => [
        'A' => ['photo_temp_camion' => ['media_id' => $mA1, 'temperature' => 2.8]],
        'B' => [
            'photo_temp_vitrine' => ['media_id' => $mB1, 'temperature' => 4.1],
            'photo_vitrine_avant' => ['media_id' => $mB2],
            'photo_vitrine_apres_retrait' => ['media_id' => $mB3],
            'saisie_perimes' => ['aucun' => true],
        ],
        'C' => ['photo_rayon' => ['media_id' => $mC1]],
        'D' => ['responsable' => ['texte' => 'Mme Martin'], 'signature' => ['media_id' => $mD1]],
    ],
    'lignes' => [
        ['type' => 'bl', 'libelle' => 'Salade César', 'qte_initiale' => 5, 'qte_finale' => 5, 'source' => 'preparation'],
    ],
    'medias' => [
        ['id' => $mA1, 'etape' => 'A', 'action' => 'photo_temp_camion', 'type' => 'photo', 'temperature' => 2.8],
        ['id' => $mB1, 'etape' => 'B', 'action' => 'photo_temp_vitrine', 'type' => 'photo', 'temperature' => 4.1],
        ['id' => $mB2, 'etape' => 'B', 'action' => 'photo_vitrine_avant', 'type' => 'photo'],
        ['id' => $mB3, 'etape' => 'B', 'action' => 'photo_vitrine_apres_retrait', 'type' => 'photo'],
        ['id' => $mC1, 'etape' => 'C', 'action' => 'photo_rayon', 'type' => 'photo'],
        ['id' => $mD1, 'etape' => 'D', 'action' => 'signature', 'type' => 'signature'],
    ],
], $chaufA1);
$check('magasin : enregistrement avant verrouillage avec B⇄C', $rMagSansA['status'] === 200);
$rVerrouSansA = $post('livraison.verrouiller', ['id' => $livMagId], $chaufA1);
$check('magasin : verrouillage refusé si A non validée', $rVerrouSansA['status'] === 409, 'HTTP ' . $rVerrouSansA['status']);

// Ajout de A dans etapes_validees (A → C → B → D) → verrouiller réussit
$rMagComplet = $post('livraison.enregistrer', [
    'id' => $livMagId,
    'arret_id' => $ARRET_MAG,
    'protocole_id' => $protoMagId,
    'statut' => 'en_cours',
    'etape_courante' => 'D',
    'etapes_validees' => ['A', 'C', 'B'],
    'ouverte_le' => $today . 'T06:00:00+01:00',
    'responsable_nom' => 'Mme Martin',
    'reponses' => [
        'A' => ['photo_temp_camion' => ['media_id' => $mA1, 'temperature' => 2.8]],
        'B' => [
            'photo_temp_vitrine' => ['media_id' => $mB1, 'temperature' => 4.1],
            'photo_vitrine_avant' => ['media_id' => $mB2],
            'photo_vitrine_apres_retrait' => ['media_id' => $mB3],
            'saisie_perimes' => ['aucun' => true],
        ],
        'C' => ['photo_rayon' => ['media_id' => $mC1]],
        'D' => ['responsable' => ['texte' => 'Mme Martin'], 'signature' => ['media_id' => $mD1]],
    ],
    'lignes' => [
        ['type' => 'bl', 'libelle' => 'Salade César', 'qte_initiale' => 5, 'qte_finale' => 5, 'source' => 'preparation'],
    ],
    'medias' => [
        ['id' => $mA1, 'etape' => 'A', 'action' => 'photo_temp_camion', 'type' => 'photo', 'temperature' => 2.8],
        ['id' => $mB1, 'etape' => 'B', 'action' => 'photo_temp_vitrine', 'type' => 'photo', 'temperature' => 4.1],
        ['id' => $mB2, 'etape' => 'B', 'action' => 'photo_vitrine_avant', 'type' => 'photo'],
        ['id' => $mB3, 'etape' => 'B', 'action' => 'photo_vitrine_apres_retrait', 'type' => 'photo'],
        ['id' => $mC1, 'etape' => 'C', 'action' => 'photo_rayon', 'type' => 'photo'],
        ['id' => $mD1, 'etape' => 'D', 'action' => 'signature', 'type' => 'signature'],
    ],
], $chaufA1);
$check('magasin : enregistrement complet prêt pour D', $rMagComplet['status'] === 200);

$rVerrouOk = $post('livraison.verrouiller', ['id' => $livMagId], $chaufA1);
$check('magasin : verrouillage D accepté → statut verrouillee', $rVerrouOk['status'] === 200 && ($rVerrouOk['body']['data']['statut'] ?? '') === 'verrouillee', 'HTTP ' . $rVerrouOk['status'] . ' ' . $rVerrouOk['raw']);

$rModifApresD = $post('livraison.enregistrer', [
    'id' => $livMagId,
    'arret_id' => $ARRET_MAG,
    'protocole_id' => $protoMagId,
    'statut' => 'en_cours',
    'etape_courante' => 'D',
    'etapes_validees' => ['A', 'B', 'C'],
    'ouverte_le' => $today . 'T06:00:00+01:00',
], $chaufA1);
$check('magasin : modification après D refusée par le serveur (409 LIVRAISON_VERROUILLEE)',
    $rModifApresD['status'] === 409 && ($rModifApresD['body']['error']['code'] ?? '') === 'LIVRAISON_VERROUILLEE',
    'HTTP ' . $rModifApresD['status']);

// ------------------------------------------------------------------ 6. Protocole Boutique (A → B → C signature)
$livBouId = $uuid();
$bA1 = $uuid();
$bB1 = $uuid();
$bC1 = $uuid();
$rBou = $post('livraison.enregistrer', [
    'id' => $livBouId,
    'arret_id' => $ARRET_BOU,
    'protocole_id' => $protoBouId,
    'statut' => 'en_cours',
    'etape_courante' => 'C',
    'etapes_validees' => ['A', 'B'],
    'ouverte_le' => $today . 'T06:30:00+01:00',
    'responsable_nom' => 'M. Durand',
    'reponses' => [
        'A' => ['photo_temp_camion' => ['media_id' => $bA1, 'temperature' => 3.2]],
        'B' => ['photo_cartons' => ['media_id' => $bB1]],
        'C' => ['responsable' => ['texte' => 'M. Durand'], 'signature' => ['media_id' => $bC1]],
    ],
    'lignes' => [
        ['type' => 'bl', 'libelle' => 'Sandwich Poulet', 'qte_initiale' => 4, 'qte_finale' => 3, 'motif' => 'Produit manquant', 'source' => 'preparation'],
    ],
    'medias' => [
        ['id' => $bA1, 'etape' => 'A', 'action' => 'photo_temp_camion', 'type' => 'photo', 'temperature' => 3.2],
        ['id' => $bB1, 'etape' => 'B', 'action' => 'photo_cartons', 'type' => 'photo'],
        ['id' => $bC1, 'etape' => 'C', 'action' => 'signature', 'type' => 'signature'],
    ],
], $chaufA1);
$check('boutique : enregistrement A → B → C', $rBou['status'] === 200);
$rBouVerrou = $post('livraison.verrouiller', ['id' => $livBouId], $chaufA1);
$check('boutique : verrouillage C (signature) accepté', $rBouVerrou['status'] === 200 && ($rBouVerrou['body']['data']['statut'] ?? '') === 'verrouillee', 'HTTP ' . $rBouVerrou['status'] . ' ' . $rBouVerrou['raw']);

// ------------------------------------------------------------------ 7. Médias : taille, MIME, upload valide, lecture & isolation
$pngBytes = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
$tmpPng = tempnam(sys_get_temp_dir(), 'pl_png_');
file_put_contents($tmpPng, $pngBytes);
$tmpFiles[] = $tmpPng;

$tmpTxt = tempnam(sys_get_temp_dir(), 'pl_txt_');
file_put_contents($tmpTxt, 'pas une image');
$tmpFiles[] = $tmpTxt;

$tmpBig = tempnam(sys_get_temp_dir(), 'pl_big_');
file_put_contents($tmpBig, $pngBytes . str_repeat("\0", 2 * 1024 * 1024 + 100));
$tmpFiles[] = $tmpBig;

$rMedBig = $postMultipart('medias.upload', ['id' => $bC1], $tmpBig, 'image/png', 'sig.png', $chaufA1);
$check('médias : fichier > 2 Mo refusé (413 FILE_TOO_LARGE)', $rMedBig['status'] === 413 && ($rMedBig['body']['error']['code'] ?? '') === 'FILE_TOO_LARGE', 'HTTP ' . $rMedBig['status']);

$rMedTxt = $postMultipart('medias.upload', ['id' => $bC1], $tmpTxt, 'text/plain', 'sig.txt', $chaufA1);
$check('médias : fichier non-image refusé (400 INVALID_MIME)', $rMedTxt['status'] === 400 && ($rMedTxt['body']['error']['code'] ?? '') === 'INVALID_MIME', 'HTTP ' . $rMedTxt['status']);

$rMedPngOnPhoto = $postMultipart('medias.upload', ['id' => $bA1], $tmpPng, 'image/png', 'photo.png', $chaufA1);
$check('médias : PNG sur une photo JPEG refusé (400 INVALID_MIME)', $rMedPngOnPhoto['status'] === 400 && ($rMedPngOnPhoto['body']['error']['code'] ?? '') === 'INVALID_MIME', 'HTTP ' . $rMedPngOnPhoto['status']);

$rMedOk = $postMultipart('medias.upload', ['id' => $bC1], $tmpPng, 'image/png', 'sig.png', $chaufA1);
$check('médias : upload signature PNG valide accepté', $rMedOk['status'] === 200 && ($rMedOk['body']['data']['recu'] ?? false) === true, 'HTTP ' . $rMedOk['status'] . ' ' . $rMedOk['raw']);

$rMedGetAdminA = $get('medias.get&id=' . $bC1, $adminA);
$check('médias : admin A lit la signature', $rMedGetAdminA['status'] === 200 && $rMedGetAdminA['raw'] === $pngBytes, 'HTTP ' . $rMedGetAdminA['status']);

$rMedGetAdminB = $get('medias.get&id=' . $bC1, $adminB);
$check('médias : admin d’une autre entreprise (B) ne lit jamais le fichier (404)', $rMedGetAdminB['status'] === 404, 'HTTP ' . $rMedGetAdminB['status']);

$rMedGetChauf2 = $get('medias.get&id=' . $bC1, $chaufA2);
$check('médias : autre chauffeur de A ne lit pas la signature (403)', $rMedGetChauf2['status'] === 403, 'HTTP ' . $rMedGetChauf2['status']);

// ------------------------------------------------------------------ 8. Catalogue produits
$csvProd = "\xEF\xBB\xBFcode_barres;libelle;categorie\r\n"
    . "3760123450011;Salade Fraîche 250g;Salades\r\n"
    . "123;Code trop court;\r\n"
    . "3760123450028;;\r\n"
    . "3760123450011;Doublon fichier;\r\n";
$tmpCsv = tempnam(sys_get_temp_dir(), 'pl_csv_') . '.csv';
file_put_contents($tmpCsv, $csvProd);
$tmpFiles[] = $tmpCsv;

$rImpAn = $postMultipart('produits.import.analyser', [], $tmpCsv, 'text/csv', 'catalogue.csv', $prepA);
$check('produits : import analyse compte 1 nouveau et 3 erreurs',
    $rImpAn['status'] === 200
    && ($rImpAn['body']['data']['nouveaux'] ?? -1) === 1
    && count($rImpAn['body']['data']['erreurs'] ?? []) === 3,
    'HTTP ' . $rImpAn['status'] . ' ' . $rImpAn['raw']);

$jeton = (string) ($rImpAn['body']['data']['jeton'] ?? '');
$rImpVal = $post('produits.import.valider', ['jeton' => $jeton], $prepA);
$check('produits : import validé', $rImpVal['status'] === 200 && ($rImpVal['body']['data']['nouveaux'] ?? -1) === 1, 'HTTP ' . $rImpVal['status']);

$rDup = $post('produits.save', ['code_barres' => '3760123450011', 'libelle' => 'Autre libellé'], $adminA);
$check('produits : doublon de code-barres refusé (409 CODE_EXISTANT)', $rDup['status'] === 409 && ($rDup['body']['error']['code'] ?? '') === 'CODE_EXISTANT', 'HTTP ' . $rDup['status']);

$rCat1 = $post('produits.catalogue', [], $chaufA1);
$prods = $rCat1['body']['data']['produits'] ?? [];
$prodId = (string) ($prods[0]['id'] ?? '');
$check('produits : catalogue contient le produit actif', count($prods) === 1 && ($prods[0]['actif'] ?? null) === true);

$rDesact = $post('produits.desactiver', ['id' => $prodId], $adminA);
$check('produits : désactivation → actif = false', $rDesact['status'] === 200 && ($rDesact['body']['data']['actif'] ?? true) === false);

$rCat2 = $post('produits.catalogue', [], $chaufA1);
$prods2 = $rCat2['body']['data']['produits'] ?? [];
$check('produits : produit désactivé marqué actif = false (non proposé côté actif)', count($prods2) === 1 && ($prods2[0]['actif'] ?? true) === false);

// ------------------------------------------------------------------ 9. Droits & isolation inter-entreprises
$rFicheChauf1 = $post('livraison.fiche', ['arret_id' => $ARRET_MAG], $chaufA1);
$check('droits : chauffeur voit sa propre fiche de livraison', $rFicheChauf1['status'] === 200 && ($rFicheChauf1['body']['data']['livraison']['statut'] ?? '') === 'verrouillee');

$rFicheChauf2 = $post('livraison.fiche', ['arret_id' => $ARRET_MAG], $chaufA2);
$check('droits : chauffeur 2 ne voit pas la tournée de chauffeur 1 (403)', $rFicheChauf2['status'] === 403, 'HTTP ' . $rFicheChauf2['status']);

$rTodayChauf2 = $post('tours.today', [], $chaufA2);
$check('droits : tours.today de chauffeur 2 ne contient aucune tournée de chauffeur 1',
    $rTodayChauf2['status'] === 200 && ($rTodayChauf2['body']['data']['tours'] ?? []) === []);

$rFicheDisp = $post('livraison.fiche', ['arret_id' => $ARRET_MAG], $dispA);
$check('droits : dispatcher voit le résumé de livraison', $rFicheDisp['status'] === 200 && ($rFicheDisp['body']['data']['livraison']['responsable_nom'] ?? '') === 'Mme Martin');

$rFicheAdmin = $post('livraison.fiche', ['arret_id' => $ARRET_MAG], $adminA);
$check('droits : admin voit le résumé de livraison', $rFicheAdmin['status'] === 200 && count($rFicheAdmin['body']['data']['livraison']['lignes'] ?? []) === 1);

$rFicheAdminB = $post('livraison.fiche', ['arret_id' => $ARRET_MAG], $adminB);
$check('isolation UUID : admin B ne voit rien de l’entreprise A (404 STOP_NOT_FOUND)', $rFicheAdminB['status'] === 404, 'HTTP ' . $rFicheAdminB['status']);

$rPrepPointB = $post('preparation.point', ['cle' => $AFF_TODAY_NON_DEM, 'lieu_id' => $LIEU_MAG, 'date' => $today], $adminB);
$check('isolation UUID : admin B ne voit pas la préparation de A (404)', $rPrepPointB['status'] === 404, 'HTTP ' . $rPrepPointB['status']);

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
