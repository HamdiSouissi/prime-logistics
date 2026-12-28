<?php
declare(strict_types=1);

/**
 * V1.2 M3 — PermissionsTest : table action → rôles, CSRF, visibilité du
 * chauffeur, isolation entre entreprises, règles métier du M3.
 *
 * Base de test `prime_logistics_test` (créée et vidée par la suite). Serveur
 * HTTP de test sur le port 8014 via tests/support/test-server.php — la
 * configuration de test passe par la variable d'environnement
 * PRIME_LOGISTICS_CONFIG : config/config.php n'est jamais modifié.
 * MySQL absent : la suite s'arrête avec « MySQL indisponible ».
 * Exécution : php tests/PermissionsTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Security\Roles;

const APP_PORT = 8014;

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

// MySQL présent ? Sinon : suite ignorée.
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

// Config de test : base prime_logistics_test, serveur sur le port 8014.
$testConfig = <<<'PHP'
<?php
return [
    'app' => [
        'env' => 'dev',
        'allowed_origins' => ['http://127.0.0.1:8014'],
        'allow_test_tunnels' => false,
        'public_url' => '',
        'timezone' => 'Europe/Paris',
    ],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    // Limites hautes : la suite envoie plusieurs dizaines d'appels par action
    // (matrice × 3 rôles + sections), toutes depuis 127.0.0.1. Clés imbriquées
    // car Config::get lit « rate_limit.places.list » par segments.
    'rate_limit' => [
        'auth' => ['login' => 100],
        'places' => ['list' => 100, 'usage' => 100, 'save' => 100, 'archive' => 100, 'delete' => 100],
        'tourtypes' => ['list' => 100, 'stats' => 100, 'save' => 100, 'delete' => 100],
        'planning' => ['week' => 100, 'assign' => 100, 'unassign' => 100, 'exclure' => 100, 'retablir' => 100, 'copy_previous_week' => 100],
        'tours' => ['today' => 100, 'sync' => 100],
        'history' => ['list' => 100],
        'users' => ['list' => 100, 'create' => 100, 'update' => 100, 'reset_password' => 100, 'deactivate' => 100],
        'settings' => ['company' => ['save' => 100]],
        'optimize' => 100,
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

$pdo = new PDO('mysql:dbname=' . $testDb . ';charset=utf8mb4',
    (string) ($rootConfig['db']['user'] ?? 'root'),
    (string) ($rootConfig['db']['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
foreach (glob(__DIR__ . '/../database/migrations/*.sql') ?: [] as $file) {
    $pdo->exec(file_get_contents($file));
}

// ------------------------------------------------------------ données de test.

$ENT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
$ENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
$ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111';
$DISP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-222222222222';
$KARIM_A = 'aaaaaaaa-aaaa-4aaa-8aaa-333333333333';
$KARIM2_A = 'aaaaaaaa-aaaa-4aaa-8aaa-444444444444';
$C3_A = 'aaaaaaaa-aaaa-4aaa-8aaa-555555555555';
$ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-111111111111';
$ADMIN_B2 = 'bbbbbbbb-bbbb-4bbb-8bbb-222222222222';
$L1 = 'dddddddd-dddd-4ddd-8ddd-111111111111';
$L2 = 'dddddddd-dddd-4ddd-8ddd-222222222222';
$L3 = 'dddddddd-dddd-4ddd-8ddd-333333333333';
$L_ARCH = 'dddddddd-dddd-4ddd-8ddd-444444444441';
$L_DA = 'dddddddd-dddd-4ddd-8ddd-444444444442';
$L_DB = 'dddddddd-dddd-4ddd-8ddd-444444444443';
$L_DC = 'dddddddd-dddd-4ddd-8ddd-444444444444';
$T1 = 'ffff1111-1111-4111-8111-111111111111';
$T2 = 'ffff1111-1111-4111-8111-222222222222';
$TB = 'ffff2222-2222-4222-8222-222222222222';
$AFF_TODAY = 'eeee1111-1111-4111-8111-111111111111';
$AFF_K2 = 'eeee1111-1111-4111-8111-222222222222';
$AFF_FUTURE = 'eeee1111-1111-4111-8111-333333333333';
$AFF_C3 = 'eeee1111-1111-4111-8111-444444444444';
$AFF_PAST = 'eeee1111-1111-4111-8111-555555555555';
$AFF_SRC = 'eeee1111-1111-4111-8111-666666666666';
$AFF_SRC_PASSE = 'eeee1111-1111-4111-8111-666666666667';
$TOUR_A = 'aaaa9999-9999-4999-8999-111111111111';
$TOUR_K2 = 'aaaa9999-9999-4999-8999-222222222222';

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_A, 'Entreprise A']);
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_B, 'Entreprise B']);
$insertUser = $pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
);
$insertUser->execute([$ADMIN_A, $ENT_A, 'Admin A', 'admin.a@test.fr', password_hash('MotDePasseAdminA', PASSWORD_DEFAULT), 'admin']);
$insertUser->execute([$DISP_A, $ENT_A, 'Dispatcher A', 'disp.a@test.fr', password_hash('MotDePasseDispA', PASSWORD_DEFAULT), 'dispatcher']);
$insertUser->execute([$KARIM_A, $ENT_A, 'Karim A', 'karim.a@test.fr', password_hash('MotDePasseKarimA', PASSWORD_DEFAULT), 'chauffeur']);
$insertUser->execute([$KARIM2_A, $ENT_A, 'Karim Deux', 'karim2.a@test.fr', password_hash('MotDePasseKarim2', PASSWORD_DEFAULT), 'chauffeur']);
$insertUser->execute([$C3_A, $ENT_A, 'Chauffeur Trois', 'trois.a@test.fr', password_hash('MotDePasseTrois', PASSWORD_DEFAULT), 'chauffeur']);
$insertUser->execute([$ADMIN_B, $ENT_B, 'Admin B', 'admin.b@test.fr', password_hash('MotDePasseAdminB', PASSWORD_DEFAULT), 'admin']);
$insertUser->execute([$ADMIN_B2, $ENT_B, 'Admin B Deux', 'admin.b2@test.fr', password_hash('MotDePasseAdminB2', PASSWORD_DEFAULT), 'admin']);

$insertLieu = $pdo->prepare(
    'INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)'
);
$insertLieu->execute([$L1, $ENT_A, 'Carrefour City Garibaldi', '12 Rue Garibaldi, 69007 Lyon', 45.7480, 4.8480, 'magasin']);
$insertLieu->execute([$L2, $ENT_A, 'Franprix Pont', '3 Quai, 69009 Lyon', 45.7620, 4.8100, 'boutique']);
$insertLieu->execute([$L3, $ENT_B, 'Lieu de B', '1 Rue de B', 45.7000, 4.7000, 'magasin']);
$insertLieu->execute([$L_ARCH, $ENT_A, 'Lieu Archive Test', '9 Rue Test, 69007 Lyon', 45.7400, 4.8400, 'magasin']);
$insertLieuArch = $pdo->prepare(
    'INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type, archive) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
);
$insertLieuArch->execute([$L_DA, $ENT_A, 'Jetable Lieu A', '10 Rue Test', 45.741, 4.841, 'magasin']);
$insertLieuArch->execute([$L_DB, $ENT_A, 'Jetable Lieu B', '11 Rue Test', 45.742, 4.842, 'magasin']);
$insertLieuArch->execute([$L_DC, $ENT_A, 'Jetable Lieu C', '12 Rue Test', 45.743, 4.843, 'magasin']);

$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')
    ->execute([$T1, $ENT_A, 'Tournée 1']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')
    ->execute([$T2, $ENT_A, 'Tournée 2']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')
    ->execute([$TB, $ENT_B, 'Tournée de B']);
$insertLien = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)');
$insertLien->execute([$T1, $L1, 0]);
$insertLien->execute([$T1, $L2, 1]);
$insertLien->execute([$T2, $L1, 0]);
$insertLien->execute([$TB, $L3, 0]);

$today = date('Y-m-d');
$hier = date('Y-m-d', strtotime('-1 day'));
$d5 = date('Y-m-d', strtotime('+5 day'));
$d10 = date('Y-m-d', strtotime('+10 day'));
$lundi = date('Y-m-d', strtotime($today) - ((int) date('N', strtotime($today)) - 1) * 86400);
$lundiSrc = date('Y-m-d', strtotime($lundi) - 7 * 86400);

$insertAff = $pdo->prepare(
    'INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu)
     VALUES (?, ?, ?, ?, ?, ?)'
);
$insertAff->execute([$AFF_TODAY, $ENT_A, $today, $T1, $KARIM_A, '05:00:00']);
$insertAff->execute([$AFF_K2, $ENT_A, $today, $T1, $KARIM2_A, '05:15:00']);
$insertAff->execute([$AFF_FUTURE, $ENT_A, $d10, $T1, $KARIM_A, '05:00:00']);
$insertAff->execute([$AFF_C3, $ENT_A, $d5, $T1, $C3_A, '06:00:00']);
// $AFF_PAST ($hier) est insérée juste après les tests copy_previous_week afin
// qu'un lundi ($hier = dimanche S-1) ne soit pas copié comme source S-1.
// Affectation de la semaine précédente : servira à la copie de semaine (C3_A).
// Cible = aujourd'hui + 2 jours (jamais passée, quel que soit le jour du test) :
// la source vaut cible - 7 jours, donc dans la semaine précédente.
$cibleCopie = min(date('Y-m-d', strtotime($today) + 2 * 86400), date('Y-m-d', strtotime($lundi) + 6 * 86400));
$insertAff->execute([$AFF_SRC, $ENT_A, date('Y-m-d', strtotime($cibleCopie) - 7 * 86400), $T1, $C3_A, '06:00:00']);
// Copie vers une journée passée : jamais recopiée (lecture seule du passé).
// Testable seulement si la semaine cible contient un jour passé (aujourd'hui
// n'est pas lundi) ; lundi = premier jour de la semaine cible.
$indexJour = (int) date('N') - 1;
if ($indexJour > 0) {
    $insertAff->execute([$AFF_SRC_PASSE, $ENT_A, $lundi, $T2, $C3_A, '07:00:00']);
}
// Cibles jetables pour planning.unassign, une par rôle autorisé (KARIM2_A, loin dans le futur).
$AFF_UA = 'eeee1111-1111-4111-8111-777777777771';
$AFF_UB = 'eeee1111-1111-4111-8111-777777777772';
$AFF_UC = 'eeee1111-1111-4111-8111-777777777773';
$insertAff->execute([$AFF_UA, $ENT_A, date('Y-m-d', strtotime($today) + 20 * 86400), $T2, $KARIM2_A, '05:00:00']);
$insertAff->execute([$AFF_UB, $ENT_A, date('Y-m-d', strtotime($today) + 21 * 86400), $T2, $KARIM2_A, '05:00:00']);
$insertAff->execute([$AFF_UC, $ENT_A, date('Y-m-d', strtotime($today) + 22 * 86400), $T2, $KARIM2_A, '05:00:00']);
// Tournées types jetables pour tourtypes.delete, une par rôle autorisé (sans affectation).
$TT_DA = 'ffff3333-3333-4333-8333-333333333331';
$TT_DB = 'ffff3333-3333-4333-8333-333333333332';
$TT_DC = 'ffff3333-3333-4333-8333-333333333333';
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TT_DA, $ENT_A, 'Jetable A']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TT_DB, $ENT_A, 'Jetable B']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TT_DC, $ENT_A, 'Jetable C']);

$insertTournee = $pdo->prepare(
    'INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
);
$insertTournee->execute([$TOUR_A, $ENT_A, $KARIM_A, $T1, 'Tournée 1', $today, date('Y-m-d 05:02:00'), date('Y-m-d 09:48:00')]);
$insertTournee->execute([$TOUR_K2, $ENT_A, $KARIM2_A, $T1, 'Tournée 1', $today, date('Y-m-d 05:10:00'), null]);

// --------------------------------------------------------- serveur de test.

$testConfigPath = testConfigFile('permissions', $testConfig);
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

if (!$ready) {
    echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
    exit(1);
}

/** Appel HTTP ; $cookie / $csrf facultatifs, $withCsrf=false pour les tests CSRF. */
$post = static function (string $action, array $body, ?array $session = null, bool $withCsrf = true): array {
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        if ($withCsrf) {
            $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
        }
    }
    $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=' . $action);
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $raw = curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    curl_close($handle);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : []];
};

/** Connexion avec capture du Set-Cookie (curl dédié). */
$sessionDe = static function (string $email, string $password) use (&$checks, &$failures, $check): array {
    $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=auth.login');
    $setCookie = null;
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json', 'X-Requested-With: PrimeLogistics',
            'Origin: http://127.0.0.1:' . APP_PORT,
        ],
        CURLOPT_HEADERFUNCTION => static function ($handle, $line) use (&$setCookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $setCookie = $m[1];
            }

            return strlen($line);
        },
    ]);
    $raw = curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    curl_close($handle);
    $body = is_string($raw) ? json_decode($raw, true) : [];
    $check('connexion ' . $email, $status === 200 && is_string($setCookie) && isset($body['data']['csrf']), 'HTTP ' . $status);

    return ['cookie' => (string) $setCookie, 'csrf' => (string) ($body['data']['csrf'] ?? '')];
};

$admin = $sessionDe('admin.a@test.fr', 'MotDePasseAdminA');
$disp = $sessionDe('disp.a@test.fr', 'MotDePasseDispA');
$karim = $sessionDe('karim.a@test.fr', 'MotDePasseKarimA');
$karim2 = $sessionDe('karim2.a@test.fr', 'MotDePasseKarim2');
$adminB = $sessionDe('admin.b@test.fr', 'MotDePasseAdminB');
$sessions = ['admin' => $admin, 'dispatcher' => $disp, 'chauffeur' => $karim];

// --------------------------------------------- 1. Matrice action × rôle.

// Actions M3 enregistrées dans le routeur. `migration.import_device` (M6,
// pas encore implémentée) est exclue : elle répondrait 400 UNKNOWN_ACTION.
$matrice = [
    'places.list' => ['admin', 'dispatcher'],
    'places.usage' => ['admin', 'dispatcher'],
    'places.save' => ['admin', 'dispatcher'],
    'places.archive' => ['admin', 'dispatcher'],
    'places.delete' => ['admin', 'dispatcher'],
    'tourtypes.list' => ['admin', 'dispatcher'],
    'tourtypes.stats' => ['admin', 'dispatcher'],
    'tourtypes.save' => ['admin', 'dispatcher'],
    'tourtypes.delete' => ['admin', 'dispatcher'],
    'planning.week' => ['admin', 'dispatcher'],
    'planning.assign' => ['admin', 'dispatcher'],
    'planning.modifier' => ['admin', 'dispatcher'],
    'planning.unassign' => ['admin', 'dispatcher'],
    'planning.exclure' => ['admin', 'dispatcher'],
    'planning.retablir' => ['admin', 'dispatcher'],
    'planning.copy_previous_week' => ['admin', 'dispatcher'],
    'tours.today' => ['admin', 'dispatcher', 'chauffeur'],
    'tours.sync' => ['admin', 'dispatcher', 'chauffeur'],
    'history.list' => ['admin', 'dispatcher', 'chauffeur'],
    'users.list' => ['admin'],
    'users.create' => ['admin'],
    'users.update' => ['admin'],
    'users.reset_password' => ['admin'],
    'users.deactivate' => ['admin'],
    'settings.company.save' => ['admin', 'dispatcher'],
];

$tempId = '';
$tempPassword = '';
$copiedCount = null;
$eventSync = ['id' => Repository::uuid(), 'type' => 'depart', 'tourId' => 'aaaa7777-7777-4777-8777-777777777777', 'at' => date('Y-m-d\T05:00:00+01:00')];

/** Charge utile valide par action ; les cibles destructrices sont propres à chaque rôle. */
$tempIdRef = '';
$payloads = [
    'places.list' => static fn (): array => [],
    'places.usage' => static fn (): array => ['id' => $L1],
    'places.save' => static fn (): array => ['place' => ['nom' => 'Perm Nouveau', 'lat' => 45.75, 'lng' => 4.85]],
    'places.archive' => static fn (): array => ['id' => $L_ARCH],
    'tourtypes.list' => static fn (): array => [],
    'tourtypes.stats' => static fn (): array => [],
    'tourtypes.save' => static fn (): array => ['tourtype' => ['nom' => 'Perm Type', 'places' => []]],
    'planning.week' => static fn (): array => ['date' => $today],
    'planning.assign' => static fn (): array => ['date' => date('Y-m-d', strtotime($today) + 2 * 86400), 'tourtype_id' => $T2, 'chauffeur_id' => $KARIM2_A, 'depart_prevu' => '05:30'],
    'planning.modifier' => static function () use (&$affPermId, $today, $KARIM2_A): array {
        return ['affectation_id' => $affPermId ?? '', 'date' => date('Y-m-d', strtotime($today) + 2 * 86400), 'chauffeur_id' => $KARIM2_A, 'depart_prevu' => '05:45'];
    },
    'planning.exclure' => static fn (): array => ['tourtype_id' => $T1, 'date' => date('Y-m-d', strtotime($today) + 4 * 86400), 'repetition' => 'jour'],
    'planning.retablir' => static fn (): array => ['tourtype_id' => $T1, 'date' => date('Y-m-d', strtotime($today) + 4 * 86400), 'repetition' => 'jour'],
    'planning.copy_previous_week' => static fn (): array => ['date' => $today],
    'tours.today' => static fn (): array => [],
    'tours.sync' => static fn (): array => ['events' => [$eventSync]],
    'history.list' => static fn (): array => [],
    'users.list' => static fn (): array => [],
    'users.create' => static fn (): array => ['nom' => 'Temporaire', 'email' => 'temp.perm@test.fr', 'role' => 'chauffeur'],
    'settings.company.save' => static fn (): array => ['duree_magasin_min' => 25],
];

foreach ($matrice as $action => $rolesAutorises) {
    foreach (['admin', 'dispatcher', 'chauffeur'] as $role) {
        $attendu = in_array($role, $rolesAutorises, true) ? 200 : 403;
        $body = match ($action) {
            'places.delete' => ['id' => ['admin' => $L_DA, 'dispatcher' => $L_DB, 'chauffeur' => $L_DC][$role]],
            'tourtypes.delete' => ['id' => ['admin' => $TT_DA, 'dispatcher' => $TT_DB, 'chauffeur' => $TT_DC][$role]],
            'planning.unassign' => ['id' => ['admin' => $AFF_UA, 'dispatcher' => $AFF_UB, 'chauffeur' => $AFF_UC][$role]],
            'users.update' => ['id' => $tempIdRef, 'nom' => 'Temporaire Modifié'],
            'users.reset_password' => ['id' => $tempIdRef],
            'users.deactivate' => ['id' => $tempIdRef],
            default => ($payloads[$action])(),
        };
        $r = $post($action, $body, $sessions[$role]);
        $ok = $r['status'] === $attendu;
        if ($action === 'users.create' && $ok && $role === 'admin') {
            $tempIdRef = (string) ($r['body']['data']['id'] ?? '');
            $tempId = $tempIdRef;
            $tempPassword = (string) ($r['body']['data']['temporary_password'] ?? '');
        }
        if ($action === 'tourtypes.save' && $ok && $role === 'admin' && !isset($ttPermId)) {
            $ttPermId = (string) ($r['body']['data']['tourtype']['id'] ?? '');
        }
        if ($action === 'planning.assign' && $ok && $role === 'admin' && !isset($affPermId)) {
            $affPermId = (string) ($r['body']['data']['id'] ?? '');
        }
        if ($action === 'planning.copy_previous_week' && $ok && $role === 'admin') {
            $copiedCount = $r['body']['data']['copied'] ?? null;
        }
        $check(sprintf('matrice %s × %s → %d', $action, $role, $attendu), $ok, 'HTTP ' . $r['status']);
    }
}
$check('matrice : tournée type de travail créée', isset($ttPermId) && $ttPermId !== '');
$check('matrice : affectation de travail créée puis supprimée', isset($affPermId) && $affPermId !== '');
$check('matrice : compte temporaire créé avec mot de passe affiché une fois', $tempId !== '' && strlen($tempPassword) === 12);

// -------------------------------------------------------- 2. CSRF exigé.

$ecriture = [
    'auth.password' => ['current' => 'MotDePasseAdminA', 'password' => 'AutreMotDePasse1'],
    'places.save' => ['place' => ['nom' => 'Sans CSRF', 'lat' => 45.75, 'lng' => 4.85]],
    'places.archive' => ['id' => $L_ARCH],
    'places.delete' => ['id' => $L_DC],
    'tourtypes.save' => ['tourtype' => ['nom' => 'Sans CSRF', 'places' => []]],
    'tourtypes.delete' => ['id' => $ttPermId],
    'planning.assign' => ['date' => $today, 'tourtype_id' => $T1, 'chauffeur_id' => $KARIM_A],
    'planning.modifier' => ['affectation_id' => $AFF_TODAY, 'date' => $today, 'chauffeur_id' => $KARIM_A, 'depart_prevu' => '05:30'],
    'planning.unassign' => ['id' => $AFF_TODAY],
    'planning.copy_previous_week' => ['date' => $today],
    'tours.sync' => ['events' => [$eventSync]],
    'users.create' => ['nom' => 'X', 'email' => 'x@test.fr', 'role' => 'chauffeur'],
    'users.update' => ['id' => $tempId, 'nom' => 'X'],
    'users.reset_password' => ['id' => $tempId],
    'users.deactivate' => ['id' => $tempId],
    'settings.company.save' => ['duree_magasin_min' => 30],
];
foreach ($ecriture as $action => $body) {
    $r = $post($action, $body, $admin, false);
    $check('CSRF manquant ' . $action . ' → 403', $r['status'] === 403, 'HTTP ' . $r['status']);
}

// ------------------------------------------- 3. Visibilité du chauffeur.

// history.list : le chauffeur ne voit que les siennes, même s'il demande un autre.
$r = $post('history.list', ['chauffeur_id' => $KARIM2_A], $karim);
$ids = array_map(static fn (array $t): string => (string) $t['id'], $r['body']['data']['tours'] ?? []);
$check('chauffeur : history.list limité à ses tournées', $r['status'] === 200 && $ids === [$TOUR_A], implode(',', $ids));

// tours.today : seules SES affectations d'AUJOURD'HUI (jour uniquement ; celles de
// Karim Deux restent invisibles ; AFF_FUTURE, à +10 jours, hors fenêtre).
$r = $post('tours.today', [], $karim);
$idsToday = array_map(static fn (array $t): string => (string) $t['affectation_id'], $r['body']['data']['tours'] ?? []);
$check('chauffeur : tours.today limité à ses affectations', $r['status'] === 200 && $idsToday === [$AFF_TODAY], implode(',', $idsToday));

// dispatcher : toutes les tournées de l'entreprise (y compris celle créée par tours.sync).
$r = $post('history.list', [], $disp);
$ids = array_map(static fn (array $t): string => (string) $t['id'], $r['body']['data']['tours'] ?? []);
sort($ids);
$attenduToutes = [$TOUR_A, $TOUR_K2, 'aaaa7777-7777-4777-8777-777777777777'];
sort($attenduToutes);
$check('dispatcher : history.list renvoie toutes les tournées', $r['status'] === 200 && $ids === $attenduToutes, implode(',', $ids));

// ------------------------------------------- 4. Isolation entre entreprises.

$r = $post('places.list', [], $adminB);
$noms = array_map(static fn (array $p): string => (string) $p['nom'], $r['body']['data']['places'] ?? []);
$check('isolation : places.list de B ne renvoie que ses lieux', $r['status'] === 200 && $noms === ['Lieu de B'], implode(',', $noms));

$r = $post('tourtypes.list', [], $adminB);
$noms = array_map(static fn (array $t): string => (string) $t['nom'], $r['body']['data']['tourtypes'] ?? []);
$check('isolation : tourtypes.list de B ne renvoie que ses tournées types', $r['status'] === 200 && $noms === ['Tournée de B'], implode(',', $noms));

$r = $post('planning.week', ['date' => $today], $adminB);
$vides = true;
foreach ($r['body']['data']['days'] ?? [] as $jour) {
    if (($jour['affectations'] ?? null) !== []) {
        $vides = false;
    }
}
$check('isolation : planning.week de B est vide', $r['status'] === 200 && $vides);

$r = $post('history.list', [], $adminB);
$check('isolation : history.list de B est vide', $r['status'] === 200 && ($r['body']['data']['tours'] ?? []) === [],
    'HTTP ' . $r['status'] . ' ' . json_encode($r['body'], JSON_UNESCAPED_UNICODE));

$r = $post('users.list', [], $adminB);
$emails = array_map(static fn (array $u): string => (string) $u['email'], $r['body']['data']['users'] ?? []);
sort($emails);
$check('isolation : users.list de B ne renvoie que ses comptes', $r['status'] === 200
    && $emails === ['admin.b2@test.fr', 'admin.b@test.fr'], implode(',', $emails));

$r = $post('places.archive', ['id' => $L1], $adminB);
$check('isolation : B ne peut pas archiver un lieu de A', $r['status'] === 404, 'HTTP ' . $r['status']);

$r = $post('tourtypes.delete', ['id' => $T1], $adminB);
$check('isolation : B ne peut pas supprimer une tournée type de A', $r['status'] === 404, 'HTTP ' . $r['status']);

// ------------------------------------------------- 5. Règles métier M3.

// Dernier administrateur : la désactivation du dernier passe par l'auto-désactivation.
$r = $post('users.deactivate', ['id' => $ADMIN_B2], $adminB);
$check('dernier admin : B peut désactiver son second admin', $r['status'] === 200, 'HTTP ' . $r['status']);
$r = $post('users.update', ['id' => $ADMIN_B, 'role' => 'chauffeur'], $adminB);
$check('dernier admin : retrait du rôle refusé (LAST_ADMIN)', $r['status'] === 409
    && ($r['body']['error']['code'] ?? '') === 'LAST_ADMIN', 'HTTP ' . $r['status']);

// Auto-désactivation refusée.
$r = $post('users.deactivate', ['id' => $ADMIN_A], $admin);
$check('auto-désactivation refusée', $r['status'] === 409
    && ($r['body']['error']['code'] ?? '') === 'SELF_DEACTIVATE', 'HTTP ' . $r['status']);

// Tournée type prévue dans le futur : refus avec le message exact.
$r = $post('tourtypes.delete', ['id' => $T1], $admin);
$messageAttendu = 'Cette tournée est prévue au planning. Retirez-la d’abord du planning.';
$check('tourtypes.delete prévue → refus + message exact', $r['status'] === 409
    && ($r['body']['error']['message'] ?? '') === $messageAttendu,
    'HTTP ' . $r['status'] . ' « ' . ($r['body']['error']['message'] ?? '') . ' »');

// Copie de semaine : ajoute seulement les absentes (jours à venir), rejouer → 0.
$check('copy_previous_week : une affectation copiée', $copiedCount === 1, 'copied=' . var_export($copiedCount, true));
$r = $post('planning.copy_previous_week', ['date' => $today], $admin);
$check('copy_previous_week rejouée : rien n’est écrasé (0 copié, 1 déjà affectée)', $r['status'] === 200
    && ($r['body']['data']['copied'] ?? -1) === 0 && ($r['body']['data']['deja_affectees'] ?? -1) === 1,
    'copied=' . var_export($r['body']['data']['copied'] ?? null, true) . ' deja=' . var_export($r['body']['data']['deja_affectees'] ?? null, true));

// Recette M4c : une affectation passée ne peut pas être créée ni retirée.
$r = $post('planning.assign', ['date' => $hier, 'tourtype_id' => $T2, 'chauffeur_id' => $KARIM2_A, 'depart_prevu' => '05:00'], $admin);
$check('planning.assign sur une date passée → refus PAST_DATE', $r['status'] === 400
    && ($r['body']['error']['code'] ?? '') === 'PAST_DATE', 'HTTP ' . $r['status']);
$r = $post('planning.unassign', ['id' => $AFF_FUTURE], $sessions['chauffeur']);
$check('planning.unassign appelé par un chauffeur → 403 FORBIDDEN', $r['status'] === 403
    && ($r['body']['error']['code'] ?? '') === 'FORBIDDEN', 'HTTP ' . $r['status']);
// V1.3.x : suppression depuis l'Historique réservée à l'encadrement (action en écriture, CSRF).
$r = $post('historique.supprimer', ['elements' => [['type' => 'tournee', 'id' => $TOUR_A]]], $karim);
$check('historique.supprimer appelé par un chauffeur → 403 FORBIDDEN', $r['status'] === 403
    && ($r['body']['error']['code'] ?? '') === 'FORBIDDEN', 'HTTP ' . $r['status']);
$check('Roles : historique.supprimer encadrement et écriture',
    Roles::permis('historique.supprimer', 'admin') && Roles::permis('historique.supprimer', 'dispatcher')
    && !Roles::permis('historique.supprimer', 'chauffeur') && Roles::ecrit('historique.supprimer'));
$r = $post('planning.copy_previous_week', ['date' => $today], $admin);
if ($indexJour > 0) {
    $check('copy_previous_week : les journées passées sont ignorées', $r['status'] === 200
        && ($r['body']['data']['copied'] ?? -1) === 0 && ($r['body']['data']['deja_affectees'] ?? -1) === 1,
        'copied=' . var_export($r['body']['data']['copied'] ?? null, true) . ' deja=' . var_export($r['body']['data']['deja_affectees'] ?? null, true));
} else {
    $check('copy_previous_week : semaine commencant aujourd’hui, rien à ignorer', $r['status'] === 200
        && ($r['body']['data']['copied'] ?? -1) === 0 && ($r['body']['data']['deja_affectees'] ?? -1) === 1,
        'copied=' . var_export($r['body']['data']['copied'] ?? null, true));
}

// Insérée après copy_previous_week : même un lundi, $hier reste indépendant de la copie.
$insertAff->execute([$AFF_PAST, $ENT_A, $hier, $T1, $KARIM_A, '05:00:00']);
$r = $post('planning.unassign', ['id' => $AFF_PAST], $admin);
$check('planning.unassign sur une affectation passée → refus PAST_DATE', $r['status'] === 400
    && ($r['body']['error']['code'] ?? '') === 'PAST_DATE', 'HTTP ' . $r['status']);

// Affectation d'hier jamais démarrée → non_faite (déclenché par planning.week).
foreach (glob(__DIR__ . '/../storage/cache/non-faites-*.txt') ?: [] as $markerFile) {
    @unlink($markerFile);
}
$post('planning.week', ['date' => $today], $admin);
$statut = $pdo->prepare('SELECT statut FROM affectations WHERE id = ?');
$statut->execute([$AFF_PAST]);
$check('affectation d’hier jamais démarrée → non_faite', $statut->fetchColumn() === 'non_faite');

// Conflit d'affectation : « X a déjà Tournée N ce jour-là. »
$r = $post('planning.assign', ['date' => $d5, 'tourtype_id' => $T2, 'chauffeur_id' => $C3_A, 'depart_prevu' => '06:30', 'confirmer_conflit' => true], $admin);
$conflit = $r['body']['data']['conflit']['message'] ?? '';
$check('planning.assign : avertissement d’occupation exact', $r['status'] === 200
    && $conflit === 'Chauffeur Trois a déjà Tournée 1 ce jour-là.', $conflit);

// users.reset_password et users.deactivate suppriment les sessions du compte visé.
$r = $post('users.create', ['nom' => 'Temp Deux', 'email' => 'temp2.perm@test.fr', 'role' => 'chauffeur'], $admin);
$temp2Id = (string) ($r['body']['data']['id'] ?? '');
$temp2Password = (string) ($r['body']['data']['temporary_password'] ?? '');
$check('second compte temporaire créé', $temp2Id !== '' && strlen($temp2Password) === 12);
$s2 = $sessionDe('temp2.perm@test.fr', $temp2Password);
$r = $post('auth.me', [], $s2);
$check('session du temporaire valide avant reset', $r['status'] === 200, 'HTTP ' . $r['status']);
$r = $post('users.reset_password', ['id' => $temp2Id], $admin);
$temp2Password = (string) ($r['body']['data']['temporary_password'] ?? '');
$check('reset_password renvoie un mot de passe de 12 caractères', $r['status'] === 200 && strlen($temp2Password) === 12);
$flag = $pdo->prepare('SELECT doit_changer_mdp FROM utilisateurs WHERE id = ?');
$flag->execute([$temp2Id]);
$check('reset_password : doit_changer_mdp = 1', (int) $flag->fetchColumn() === 1);
$r = $post('auth.me', [], $s2);
$check('reset_password : session du compte visé supprimée', $r['status'] === 401, 'HTTP ' . $r['status']);

$s2 = $sessionDe('temp2.perm@test.fr', $temp2Password);
$r = $post('users.deactivate', ['id' => $temp2Id], $admin);
$check('deactivate du temporaire accepté', $r['status'] === 200, 'HTTP ' . $r['status']);
$r = $post('auth.me', [], $s2);
$check('deactivate : session du compte visé supprimée', $r['status'] === 401, 'HTTP ' . $r['status']);
$flag = $pdo->prepare('SELECT actif FROM utilisateurs WHERE id = ?');
$flag->execute([$temp2Id]);
$check('deactivate : compte inactif en base', (int) $flag->fetchColumn() === 0);

// Réglages d'entreprise : A modifiée, B intacte.
$dureeA = $pdo->prepare('SELECT duree_magasin_min FROM entreprises WHERE id = ?');
$dureeA->execute([$ENT_A]);
$dureeB = $pdo->prepare('SELECT duree_magasin_min FROM entreprises WHERE id = ?');
$dureeB->execute([$ENT_B]);
$check('settings.company.save appliqué à A seulement',
    (int) $dureeA->fetchColumn() === 25 && (int) $dureeB->fetchColumn() === 20);

// -------------------------------- 6. Action V1.0 sans session quand le bloc db existe.

$r = $post('optimize', ['depot' => ['lat' => 45.75, 'lng' => 4.85], 'stops' => []]);
$check('optimize sans session → 401', $r['status'] === 401, 'HTTP ' . $r['status']);

// --------------------------------------- 7. Suivi en direct V1.3 (tours.position, live.today).

// Tournée jamais démarrée, pour exercer TOUR_NOT_STARTED.
$TOUR_NOTSTARTED = 'aaaa9999-9999-4999-8999-333333333333';
$insertTournee->execute([$TOUR_NOTSTARTED, $ENT_A, $KARIM2_A, $T1, 'Tournée 1', $today, null, null]);

// live.today : admin + dispatcher autorisés, chauffeur refusé (rôle « encadrement »).
$r = $post('live.today', [], $admin);
$check('live.today : admin → 200', $r['status'] === 200, 'HTTP ' . $r['status']);
$r = $post('live.today', [], $disp);
$check('live.today : dispatcher → 200', $r['status'] === 200, 'HTTP ' . $r['status']);
$r = $post('live.today', [], $karim);
$check('live.today : chauffeur refusé → 403', $r['status'] === 403, 'HTTP ' . $r['status']);
$r = $post('live.today', []);
$check('live.today : sans session → 401', $r['status'] === 401, 'HTTP ' . $r['status']);

// tours.position : seul le propriétaire de la tournée peut l'envoyer, quelle
// que soit son autorisation d'accès ailleurs (admin/dispatcher sans tournée).
$r = $post('tours.position', ['tourId' => $TOUR_K2, 'lat' => 45.7, 'lng' => 4.8], $karim2);
$check('tours.position : propriétaire (Karim Deux) → 200', $r['status'] === 200, 'HTTP ' . $r['status']);
$atPremier = (string) ($r['body']['data']['at'] ?? '');
$check('tours.position : horodatage renvoyé', $atPremier !== '', $atPremier);
$r = $post('tours.position', ['tourId' => $TOUR_K2, 'lat' => 45.7, 'lng' => 4.8], $admin);
$check('tours.position : admin non propriétaire → 403', $r['status'] === 403
    && ($r['body']['error']['code'] ?? '') === 'FORBIDDEN', 'HTTP ' . $r['status']);
$r = $post('tours.position', ['tourId' => $TOUR_K2, 'lat' => 45.7, 'lng' => 4.8], $disp);
$check('tours.position : dispatcher non propriétaire → 403', $r['status'] === 403, 'HTTP ' . $r['status']);
$r = $post('tours.position', ['tourId' => $TOUR_K2, 'lat' => 45.7, 'lng' => 4.8]);
$check('tours.position : sans session → 401', $r['status'] === 401, 'HTTP ' . $r['status']);
$r = $post('tours.position', ['tourId' => $TOUR_K2, 'lat' => 45.7, 'lng' => 4.8], $karim2, false);
$check('tours.position : mauvais CSRF → 403', $r['status'] === 403, 'HTTP ' . $r['status']);

// Pas de rejeu : un horodatage plus ancien ne doit pas écraser la position.
$dtPremier = new DateTimeImmutable($atPremier, new DateTimeZone('Europe/Paris'));
$atAncien = $dtPremier->modify('-10 minutes')->format('Y-m-d\TH:i:sP');
$r = $post('tours.position', ['tourId' => $TOUR_K2, 'lat' => 45.72, 'lng' => 4.82, 'at' => $atAncien], $karim2);
$check('tours.position : rejeu ignoré, horodatage conservé', $r['status'] === 200
    && (string) ($r['body']['data']['at'] ?? '') === $atPremier, 'HTTP ' . $r['status'] . ' at=' . (string) ($r['body']['data']['at'] ?? ''));

// États de tournée refusés explicitement.
$r = $post('tours.position', ['tourId' => $TOUR_NOTSTARTED, 'lat' => 45.7, 'lng' => 4.8], $karim2);
$check('tours.position : pas encore démarrée → 409 TOUR_NOT_STARTED', $r['status'] === 409
    && ($r['body']['error']['code'] ?? '') === 'TOUR_NOT_STARTED', 'HTTP ' . $r['status']);
$r = $post('tours.position', ['tourId' => $TOUR_A, 'lat' => 45.7, 'lng' => 4.8], $karim);
$check('tours.position : tournée terminée → 409 TOUR_FINISHED', $r['status'] === 409
    && ($r['body']['error']['code'] ?? '') === 'TOUR_FINISHED', 'HTTP ' . $r['status']);

// tourtypes.stats : historique sur T1 (4 h 46 = 17160 s), calcul sur T2, isolation entreprise B.
$r = $post('tourtypes.stats', [], $admin);
$statsList = $r['body']['data']['stats'] ?? [];
$statsById = [];
foreach ($statsList as $row) {
    $statsById[(string) ($row['id'] ?? '')] = $row;
}
$check('tourtypes.stats : admin → 200 et isolation entreprise B', $r['status'] === 200 && isset($statsById[$T1], $statsById[$T2]) && !isset($statsById[$TB]));
$check('tourtypes.stats : T1 source historique (17160 s)', ($statsById[$T1]['source'] ?? '') === 'historique' && (int) ($statsById[$T1]['duree_estimee_s'] ?? 0) === 17160, json_encode($statsById[$T1] ?? []));
$check('tourtypes.stats : T2 source calcul (> 0 s)', ($statsById[$T2]['source'] ?? '') === 'calcul' && (int) ($statsById[$T2]['duree_estimee_s'] ?? 0) > 0, json_encode($statsById[$T2] ?? []));
$check('tourtypes.stats : chauffeur refusé → 403', $post('tourtypes.stats', [], $karim)['status'] === 403);

// fin_tournee efface la dernière position (RGPD).
$pdo->prepare('UPDATE tournees SET derniere_lat = 45.7, derniere_lng = 4.8, derniere_position_le = NOW() WHERE id = ?')
    ->execute([$TOUR_K2]);
$eventFin = ['id' => Repository::uuid(), 'type' => 'fin_tournee', 'tourId' => $TOUR_K2, 'at' => date('Y-m-d\TH:i:s') . '.000Z'];
$r = $post('tours.sync', ['events' => [$eventFin]], $karim2);
$check('tours.sync fin_tournee acceptée', $r['status'] === 200, 'HTTP ' . $r['status']);
$reste = $pdo->prepare('SELECT COUNT(*) FROM tournees WHERE id = ? AND derniere_lat IS NULL AND derniere_lng IS NULL AND derniere_position_le IS NULL');
$reste->execute([$TOUR_K2]);
$check('fin_tournee : dernière position effacée (RGPD)', (int) $reste->fetchColumn() === 1);

// ------------------------------------------------- audit V1.3.1 (QUA-01) ---
// « Voir en tant que » : qui peut afficher qui, lecture seule stricte, retour.

$r = $post('auth.apercu.comptes', [], $karim);
$check('aperçu : chauffeur → liste refusée (403)', $r['status'] === 403, 'HTTP ' . $r['status']);
$r = $post('auth.apercu.comptes', [], $disp);
$rolesVisibles = array_unique(array_map(static fn (array $c): string => (string) ($c['role'] ?? ''), $r['body']['data']['comptes'] ?? []));
$check('aperçu : dispatcher → seulement des chauffeurs', $r['status'] === 200 && $rolesVisibles === ['chauffeur'], json_encode($rolesVisibles));
$r = $post('auth.apercu.comptes', [], $admin);
$idsVisibles = array_map(static fn (array $c): string => (string) ($c['id'] ?? ''), $r['body']['data']['comptes'] ?? []);
$check('aperçu : admin → comptes de son entreprise uniquement', $r['status'] === 200
    && in_array($DISP_A, $idsVisibles, true) && !in_array($ADMIN_B, $idsVisibles, true) && !in_array($ADMIN_A, $idsVisibles, true));

$r = $post('auth.apercu.start', ['utilisateur_id' => $ADMIN_A], $disp);
$check('aperçu : dispatcher → admin refusé (403)', $r['status'] === 403, 'HTTP ' . $r['status']);
$r = $post('auth.apercu.start', ['utilisateur_id' => $ADMIN_B], $admin);
$check('aperçu : compte d’une autre entreprise refusé (403)', $r['status'] === 403, 'HTTP ' . $r['status']);
$r = $post('auth.apercu.start', ['utilisateur_id' => $KARIM_A], $admin, false);
$check('aperçu : démarrage sans CSRF refusé (403)', $r['status'] === 403, 'HTTP ' . $r['status']);

$r = $post('auth.apercu.start', ['utilisateur_id' => $KARIM_A], $admin);
$check('aperçu : admin → chauffeur démarré', $r['status'] === 200
    && ($r['body']['data']['utilisateur']['id'] ?? '') === $KARIM_A
    && ($r['body']['data']['apercu']['par']['id'] ?? '') === $ADMIN_A, 'HTTP ' . $r['status']);
$r = $post('auth.me', [], $admin);
$check('aperçu : auth.me affiche le chauffeur', ($r['body']['data']['utilisateur']['role'] ?? '') === 'chauffeur');
$r = $post('tours.today', [], $admin);
$check('aperçu : lecture permise (tours.today → 200)', $r['status'] === 200, 'HTTP ' . $r['status']);
foreach ([
    ['tours.sync', ['events' => [['id' => Repository::uuid(), 'type' => 'depart', 'tourId' => Repository::uuid(), 'at' => date('c')]]]],
    ['places.save', ['place' => ['nom' => 'Aperçu', 'lat' => 45.7, 'lng' => 4.8]]],
    ['places.delete', ['id' => $L_DC]],
    ['planning.modifier', ['affectation_id' => $AFF_TODAY, 'date' => $today, 'chauffeur_id' => $KARIM_A, 'depart_prevu' => '05:30']],
    ['auth.password', ['current' => 'MotDePasseAdminA', 'password' => 'NeDoitPasPasser1']],
    ['users.create', ['nom' => 'Pirate', 'email' => 'pirate@test.fr', 'role' => 'admin']],
] as [$actionEcrite, $corps]) {
    $r = $post($actionEcrite, $corps, $admin);
    $check('aperçu : ' . $actionEcrite . ' refusé (403 APERCU_LECTURE_SEULE)', $r['status'] === 403
        && ($r['body']['error']['code'] ?? '') === 'APERCU_LECTURE_SEULE', 'HTTP ' . $r['status'] . ' ' . ($r['body']['error']['code'] ?? ''));
}
$r = $post('users.list', [], $admin);
$check('aperçu : action admin refusée au rôle affiché (chauffeur)', $r['status'] === 403, 'HTTP ' . $r['status']);
$r = $post('auth.apercu.stop', [], $admin);
$check('aperçu : retour au compte réel', $r['status'] === 200 && ($r['body']['data']['utilisateur']['id'] ?? '') === $ADMIN_A, 'HTTP ' . $r['status']);
$r = $post('users.list', [], $admin);
$check('aperçu terminé : droits admin rétablis', $r['status'] === 200, 'HTTP ' . $r['status']);

// SEC-04 : fail-closed — toute route est déclarée, une action inconnue est refusée.
$check('Roles : action non déclarée refusée à tous les rôles', !Roles::permis('admin.secret', 'admin') && !Roles::permis('admin.secret', 'chauffeur'));
$routesDeclarees = [];
foreach ([__DIR__ . '/../public/api/index.php', ...(glob(__DIR__ . '/../src/Api/*.php') ?: []), ...(glob(__DIR__ . '/../src/Api/Metier/*.php') ?: [])] as $fichierApi) {
    preg_match_all("/router->register\('([^']+)'/", (string) file_get_contents($fichierApi), $m);
    $routesDeclarees = array_merge($routesDeclarees, $m[1]);
}
$nonDeclarees = array_values(array_filter($routesDeclarees, static fn (string $a): bool => !Roles::declaree($a)));
$check('Roles : chaque route de l’API est déclarée dans Roles::ACTIONS', $nonDeclarees === [], implode(', ', $nonDeclarees));

// SEC-08 : méthode HTTP imposée.
$handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=places.list');
curl_setopt_array($handle, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_HTTPHEADER => [
    'Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT,
    'Cookie: pl_session=' . $admin['cookie'],
]]);
curl_exec($handle);
$check('SEC-08 : GET sur une action → 405', (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE) === 405);
curl_close($handle);

// SEC-09 : déconnexion sans CSRF refusée tant que la session est valide.
$r = $post('auth.logout', [], $karim2, false);
$check('SEC-09 : auth.logout sans CSRF → 403', $r['status'] === 403, 'HTTP ' . $r['status']);
$r = $post('auth.logout', [], $karim2);
$check('SEC-09 : auth.logout avec CSRF → 200', $r['status'] === 200, 'HTTP ' . $r['status']);
$r = $post('auth.logout', [], $karim2);
$check('SEC-09 : auth.logout sur session expirée → 200 (cookie retiré)', $r['status'] === 200, 'HTTP ' . $r['status']);

// SEC-13 : un UUID d'événement d'une autre entreprise est refusé, jamais « doublon ».
$evenementB = Repository::uuid();
$pdo->prepare("INSERT INTO evenements (id, entreprise_id, type, contenu) VALUES (?, ?, 'pause', '{}')")->execute([$evenementB, $ENT_B]);
$r = $post('tours.sync', ['events' => [['id' => $evenementB, 'type' => 'pause', 'tourId' => Repository::uuid(), 'at' => date('c')]]], $karim);
$check('SEC-13 : UUID d’une autre entreprise → refuse', ($r['body']['data']['results'][0]['status'] ?? '') === 'refuse', json_encode($r['body']['data']['results'] ?? []));

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
