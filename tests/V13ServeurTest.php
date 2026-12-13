<?php
declare(strict_types=1);

/**
 * V1.3 — Tests serveur du suivi en direct (après la fin du développement V1.3).
 *
 * - Migration 003 colonnes du suivi en direct (tournees duree_prevue_s /
 *   distance_prevue_m / fin_prevue / derniere_lat / derniere_lng /
 *   derniere_position_le, utilisateurs telephone).
 * - tours.sync depart : data.plan (duree_s / distance_m) renseigne
 *   duree_prevue_s / distance_prevue_m sur la tournée, etaAt →
 *   arrivee_prevue sur chaque arrêt (ISO « Z » du téléphone → heure de
 *   l'appli, Europe/Paris).
 * - tours.position : propriétaire, met à jour derniere_lat / derniere_lng /
 *   derniere_position_le + fin_prevue ; plafond de requêtes 429.
 * - live.today : détail de la journée « européenne » avec compteurs,
 *   fin_planifiee = depart_reel + duree_prevue_s, ecart_min, position
 *   géographique, arrêts détaillés, nom et téléphone du chauffeur, isolement
 *   entre entreprises.
 * - users.* : champ telephone (40 caractères max, facultatif).
 *
 * Base `prime_logistics_v13_test`, serveur HTTP de test sur le port 8016.
 * MySQL absent : « MySQL indisponible : suite ignorée ».
 * Exécution : php tests/V13ServeurTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

const APP_PORT = 8016;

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

$testDb = 'prime_logistics_v13_test';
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

// ------------------------------------------------------ migration 003 : schéma.
$colonnesTournees = $pdo->query("SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = '{$testDb}' AND TABLE_NAME = 'tournees'")->fetchAll(PDO::FETCH_KEY_PAIR);
foreach (['duree_prevue_s', 'distance_prevue_m', 'fin_prevue', 'derniere_lat', 'derniere_lng', 'derniere_position_le'] as $colonne) {
    $check('migration 003 : tournees.' . $colonne . ' présente', isset($colonnesTournees[$colonne]), $colonne . ' = ' . ($colonnesTournees[$colonne] ?? 'ABSENTE'));
}
$colonnesUsers = $pdo->query("SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = '{$testDb}' AND TABLE_NAME = 'utilisateurs'")->fetchAll(PDO::FETCH_UNIQUE);
$check('migration 003 : utilisateurs.telephone VARCHAR(40)',
    ($colonnesUsers['telephone']['DATA_TYPE'] ?? '') === 'varchar' && (int) ($colonnesUsers['telephone']['CHARACTER_MAXIMUM_LENGTH'] ?? 0) === 40,
    'type=' . ($colonnesUsers['telephone']['DATA_TYPE'] ?? '') . ' len=' . ($colonnesUsers['telephone']['CHARACTER_MAXIMUM_LENGTH'] ?? 0));

// ------------------------------------------------------------------ données de base.
$ENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
$ENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
$ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111';
$KARIM = 'aaaaaaaa-aaaa-4aaa-8aaa-333333333333';
$ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-111111111111';
$L1 = 'dddddddd-dddd-4ddd-8ddd-111111111111';
$L2 = 'dddddddd-dddd-4ddd-8ddd-222222222222';
$T1 = 'ffff1111-1111-4111-8111-111111111111';
$TOUR = 'aaaa9999-9999-4999-8999-111111111111';
$S1 = 'cccc0001-0000-4000-8000-000000000001';
$S2 = 'cccc0002-0000-4000-8000-000000000002';

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT, 'Prime Transport']);
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_B, 'Autre entreprise']);
$insertUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, telephone, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)');
$insertUser->execute([$ADMIN, $ENT, 'Admin', 'admin@test.fr', password_hash('MotDePasseAdmin', PASSWORD_DEFAULT), 'admin', null]);
$insertUser->execute([$KARIM, $ENT, 'Karim B.', 'karim@test.fr', password_hash('MotDePasseKarim', PASSWORD_DEFAULT), 'chauffeur', '06 11 22 33 44']);
$insertUser->execute([$ADMIN_B, $ENT_B, 'Admin B', 'admin.b@test.fr', password_hash('MotDePasseAdminB', PASSWORD_DEFAULT), 'admin', null]);
$noms = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)');
$noms->execute([$L1, $ENT, 'Carrefour City Garibaldi', '12 Rue Garibaldi, 69007 Lyon', 45.7480, 4.8480, 'magasin']);
$noms->execute([$L2, $ENT, 'Café Bellecour', '8 Place Bellecour, 69002 Lyon', 45.7577, 4.8320, 'boutique']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$T1, $ENT, 'Tournée 1']);
$lien = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)');
$lien->execute([$T1, $L1, 0]);
$lien->execute([$T1, $L2, 1]);

$today = (new DateTimeImmutable('now', new DateTimeZone('Europe/Paris')))->format('Y-m-d');
$AFF = 'eeee1111-1111-4111-8111-111111111111';
$pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu) VALUES (?, ?, ?, ?, ?, ?)')
    ->execute([$AFF, $ENT, $today, $T1, $KARIM, '05:00:00']);
$departureAt = $today . ' 05:02:00';
$pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)')
    ->execute([$TOUR, $ENT, $KARIM, $AFF, $T1, 'Tournée 1', $today, $departureAt]);

// ------------------------------------------------------------------ serveur de test.
$testConfig = sprintf(<<<'PHP'
<?php
return [
    'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:%d'], 'allow_test_tunnels' => false, 'public_url' => '', 'timezone' => 'Europe/Paris'],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'rate_limit' => [
        'auth' => ['login' => 100],
        'tours' => ['today' => 100, 'sync' => 1000, 'position' => 2],
        'live' => ['today' => 100],
        'users' => ['list' => 100, 'create' => 100, 'update' => 100],
        'history' => ['list' => 100],
    ],
    'db' => ['host' => %s, 'port' => %d, 'name' => %s, 'user' => %s, 'password' => %s],
];
PHP, APP_PORT, var_export((string) ($db['host'] ?? '127.0.0.1'), true), (int) ($db['port'] ?? 3306),
    var_export($testDb, true), var_export((string) ($db['user'] ?? 'root'), true), var_export((string) ($db['password'] ?? ''), true));
$testConfigPath = testConfigFile('v13-serveur', $testConfig);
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

/** Appel d'une action ; renvoie le code HTTP, le corps décodé et la réponse brute. */
$post = static function (string $action, array $body, ?array $session = null): array {
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=' . $action);
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $raw = curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    curl_close($handle);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : [], 'raw' => (string) $raw];
};

/** Connexion : cookie de session et jeton CSRF. */
$sessionDe = static function (string $email, string $password) use ($check): array {
    $handle = curl_init('http://127.0.0.1:' . APP_PORT . '/api/?action=auth.login');
    $cookie = null;
    curl_setopt_array($handle, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . APP_PORT],
        CURLOPT_HEADERFUNCTION => static function ($handle, $line) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $cookie = $m[1];
            }

            return strlen($line);
        },
    ]);
    $raw = curl_exec($handle);
    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    curl_close($handle);
    $body = is_string($raw) ? json_decode($raw, true) : [];
    $check('connexion ' . $email, $status === 200 && $cookie !== null, 'HTTP ' . $status);

    return ['cookie' => (string) $cookie, 'csrf' => (string) ($body['data']['csrf'] ?? '')];
};

$admin = $sessionDe('admin@test.fr', 'MotDePasseAdmin');
$karim = $sessionDe('karim@test.fr', 'MotDePasseKarim');
$adminB = $sessionDe('admin.b@test.fr', 'MotDePasseAdminB');

// ------------------------------- tours.sync depart : data.plan et etaAt des arrêts.
$uuid = static fn (): string => sprintf('%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x', random_int(0, 0xffff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xfff), random_int(0, 0xfff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff));
$iso = static function (string $heure) use ($today): string {
    // l'ISO porte l'offset explicite de Paris pour cette date : l'appli le reçoit
    // en heure civile (« Z » donnerait un décalage d'une ou deux heures d'été).
    return (new DateTimeImmutable($today . ' ' . $heure . ':00', new DateTimeZone('Europe/Paris')))
        ->format('Y-m-d\TH:i:sP');
};
$etaS1 = $iso('06:10');
$etaS2 = $iso('06:45');
$evenementDepart = [
    'id' => $uuid(), 'seq' => 1, 'type' => 'depart', 'tourId' => $TOUR,
    'at' => $iso('05:02'), 'lat' => 45.7270, 'lng' => 4.8300,
    'data' => [
        'affectationId' => $AFF,
        'plan' => [
            'duree_s' => 5400,
            'distance_m' => 23400,
            'trafic_retard_s' => 540,
            'legs' => [
                ['from' => 'depot', 'to' => $S1, 'geometry' => [[4.8300, 45.7270], [4.8400, 45.7380], [4.8480, 45.7480]]],
                ['from' => $S1, 'to' => $S2, 'geometry' => [[4.8480, 45.7480], [4.8400, 45.7530], [4.8320, 45.7577]]],
            ],
        ],
        'stops' => [
            ['stopId' => $S1, 'place' => ['id' => $L1, 'nom' => 'Carrefour City Garibaldi'], 'position' => 0, 'etaAt' => $etaS1],
            ['stopId' => $S2, 'place' => ['id' => $L2, 'nom' => 'Café Bellecour'], 'position' => 1, 'etaAt' => $etaS2],
        ],
    ],
];
$r = $post('tours.sync', ['events' => [$evenementDepart]], $karim);
$check('tours.sync depart accepté', $r['status'] === 200, 'HTTP ' . $r['status'] . ' ' . $r['raw']);
$checkPlan = $pdo->prepare('SELECT duree_prevue_s, distance_prevue_m, depart_reel FROM tournees WHERE id = ?');
$checkPlan->execute([$TOUR]);
$plan = $checkPlan->fetch();
$check('depart : duree_prevue_s issue du plan', (int) ($plan['duree_prevue_s'] ?? -1) === 5400, 'valeur=' . ($plan['duree_prevue_s'] ?? 'NULL'));
$check('depart : distance_prevue_m issue du plan', (int) ($plan['distance_prevue_m'] ?? -1) === 23400, 'valeur=' . ($plan['distance_prevue_m'] ?? 'NULL'));
$check('depart : depart_reel enregistré en heure de l’appli', (string) ($plan['depart_reel'] ?? '') === $departureAt, (string) ($plan['depart_reel'] ?? 'NULL'));

$checkArrets = $pdo->prepare('SELECT arrivee_prevue FROM arrets WHERE tournee_id = ? AND id = ?');
$checkArrets->execute([$TOUR, $S1]);
$etaStockee = (string) ($checkArrets->fetchColumn() ?? '');
$check('depart : etaAt → arrivee_prevue (heure de l’appli)', $etaStockee !== '' && $etaStockee === $today . ' 06:10:00', $etaStockee);
$checkArrets->execute([$TOUR, $S2]);
$etaStockee2 = (string) ($checkArrets->fetchColumn() ?? '');
$check('depart : deuxième etaAt → arrivee_prevue', $etaStockee2 === $today . ' 06:45:00', $etaStockee2);

// ----------------------------------------- tours.position : propriétaire, RGPD, 429.
$r = $post('tours.position', ['tourId' => $TOUR, 'lat' => 45.7300, 'lng' => 4.8350, 'fin_prevue' => $iso('08:42')], $karim);
$check('tours.position : propriétaire accepté', $r['status'] === 200, 'HTTP ' . $r['status'] . ' ' . $r['raw']);
$ligne = $pdo->prepare('SELECT derniere_lat, derniere_lng, derniere_position_le, fin_prevue FROM tournees WHERE id = ?');
$ligne->execute([$TOUR]);
$pos = $ligne->fetch();
$check('position : derniere_lat / derniere_lng mis à jour', $pos !== false && (float) $pos['derniere_lat'] === 45.73 && (float) $pos['derniere_lng'] === 4.835, json_encode($pos));
$check('position : derniere_position_le renseigné', $pos !== false && $pos['derniere_position_le'] !== null);
$check('position : fin_prevue stockée en heure de l’appli', $pos !== false && (string) ($pos['fin_prevue'] ?? '') === $today . ' 08:42:00', (string) ($pos['fin_prevue'] ?? 'NULL'));

// Plafond (rate_limit.tours.position = 2/min dans la config de test).
$r2 = $post('tours.position', ['tourId' => $TOUR, 'lat' => 45.7310, 'lng' => 4.8360], $karim);
$r3 = $post('tours.position', ['tourId' => $TOUR, 'lat' => 45.7320, 'lng' => 4.8370], $karim);
$check('tours.position : plafond → 429 RATE_LIMITED', $r3['status'] === 429
    && ($r3['body']['error']['code'] ?? '') === 'RATE_LIMITED', 'HTTP ' . $r3['status'] . ' ' . $r3['raw']);
$check('tours.position : juste sous le plafond encore accepté', $r2['status'] === 200, 'HTTP ' . $r2['status']);

// -------------------------------------------------- live.today : détail de la journée.
$r = $post('live.today', [], $admin);
$check('live.today : admin → 200', $r['status'] === 200, 'HTTP ' . $r['status']);
$tours = $r['body']['data']['tours'] ?? [];
$check('live.today : une tournée du jour renvoyée', count($tours) === 1, 'nb=' . count($tours));
$t = $tours[0] ?? [];
$check('live.today : statut en_cours', ($t['statut'] ?? '') === 'en_cours', 'statut=' . ($t['statut'] ?? ''));
$check('live.today : chauffeur nom + téléphone', ($t['chauffeur']['nom'] ?? '') === 'Karim B.'
    && ($t['chauffeur']['telephone'] ?? '') === '06 11 22 33 44', json_encode($t['chauffeur'] ?? null));
$check('live.today : compteurs', ($t['compteurs']['total'] ?? -1) === 2 && ($t['compteurs']['livres'] ?? -1) === 0
    && ($t['compteurs']['echecs'] ?? -1) === 0 && ($t['compteurs']['sautes'] ?? -1) === 0, json_encode($t['compteurs'] ?? null));
$attendueFinPlanifiee = date('Y-m-d H:i:s', strtotime($departureAt) + 5400);
$check('live.today : fin_planifiee = depart_reel + duree_prevue_s', ($t['fin_planifiee'] ?? '') === $attendueFinPlanifiee,
    ($t['fin_planifiee'] ?? '') . ' ≠ ' . $attendueFinPlanifiee);
$check('live.today : fin_prevue (position envoyée) exposée', ($t['fin_prevue'] ?? '') === $today . ' 08:42:00', (string) ($t['fin_prevue'] ?? 'NULL'));
$attenduEcart = (int) round((strtotime($today . ' 08:42:00') - strtotime($attendueFinPlanifiee)) / 60);
$check('live.today : ecart_min = fin_prevue − fin_planifiee', ((int) ($t['ecart_min'] ?? 12345)) === $attenduEcart,
    'ecart_min=' . ($t['ecart_min'] ?? 'NULL') . ' attendu=' . $attenduEcart);
$check('live.today : dernière position exposée (moins de dix minutes)', isset($t['position']['lat']) && isset($t['position']['lng']),
    json_encode($t['position'] ?? null));
$check('live.today : deux arrêts détaillés avec arrivee_prevue', count($t['arrets'] ?? []) === 2
    && ($t['arrets'][0]['arrivee_prevue'] ?? '') === $today . ' 06:10:00', json_encode($t['arrets'] ?? null));
$check('live.today : géométrie de plan exposée (plan.legs)', count($t['plan']['legs'] ?? []) === 2
    && count($t['plan']['legs'][0]['geometry'] ?? []) === 3, json_encode($t['plan'] ?? null));
$check('live.today : retard trafic exposé (plan.trafficDelayS = 540)', ($t['plan']['trafficDelayS'] ?? null) === 540,
    json_encode($t['plan'] ?? null));

// Non-doublon si affectation_id NULL mais même couple (tournee_type_id, chauffeur_id).
$pdo->prepare('UPDATE tournees SET affectation_id = NULL WHERE id = ?')->execute([$TOUR]);
$rNoDup = $post('live.today', [], $admin);
$check('live.today : pas de doublon pas_partie sans affectation_id', $rNoDup['status'] === 200
    && count($rNoDup['body']['data']['tours'] ?? []) === 1, 'nb=' . count($rNoDup['body']['data']['tours'] ?? []));

// ------------------------------------------------------------ users.* : champ telephone.
$r = $post('users.create', ['nom' => 'Nouveau Chauffeur', 'email' => 'nouveau@test.fr', 'role' => 'chauffeur', 'telephone' => '06 99 88 77 66'], $admin);
$nouvelId = (string) ($r['body']['data']['id'] ?? '');
$check('users.create : téléphone accepté', $r['status'] === 200 && $nouvelId !== '', 'HTTP ' . $r['status']);
$r = $post('users.list', [], $admin);
$parId = [];
foreach ($r['body']['data']['users'] ?? [] as $u) {
    $parId[(string) ($u['id'] ?? '')] = $u;
}
$check('users.list : téléphone conservé', ($parId[$nouvelId]['telephone'] ?? null) === '06 99 88 77 66', json_encode($parId[$nouvelId] ?? null));
$long = str_repeat('9', 60);
$r = $post('users.update', ['id' => $nouvelId, 'telephone' => $long], $admin);
$r = $post('users.list', [], $admin);
$parId = [];
foreach ($r['body']['data']['users'] ?? [] as $u) {
    $parId[(string) ($u['id'] ?? '')] = $u;
}
$check('users.update : téléphone tronqué à 40 caractères', strlen((string) ($parId[$nouvelId]['telephone'] ?? '')) === 40,
    'len=' . strlen((string) ($parId[$nouvelId]['telephone'] ?? '')));

// ---------------------------------------------------------- live.today : isolement entre entreprises.
$rB = $post('live.today', [], $adminB);
$check('live.today : admin B ne voit aucune tournée de A', $rB['status'] === 200 && ($rB['body']['data']['tours'] ?? []) === [],
    'nb=' . count($rB['body']['data']['tours'] ?? []));

// ---------------------------------------------------------- live.today : trafic_retard_s sans legs.
$tourSansLegs = $uuid();
$pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, NULL)')
    ->execute([$tourSansLegs, $ENT, $KARIM, 'Sans Legs', $today, $departureAt]);
$rDepartSansLegs = $post('tours.sync', ['events' => [[
    'id' => $uuid(), 'seq' => 1, 'type' => 'depart', 'tourId' => $tourSansLegs,
    'at' => $iso('05:05'), 'lat' => 45.7270, 'lng' => 4.8300,
    'data' => ['plan' => ['duree_s' => 3600, 'distance_m' => 12000, 'trafic_retard_s' => 540], 'stops' => []],
]]], $karim);
$check('tours.sync depart sans legs accepté', $rDepartSansLegs['status'] === 200, 'HTTP ' . $rDepartSansLegs['status']);
$rLive2 = $post('live.today', [], $admin);
$tourTrouve = null;
foreach ($rLive2['body']['data']['tours'] ?? [] as $cand) {
    if (($cand['id'] ?? '') === $tourSansLegs) {
        $tourTrouve = $cand;
        break;
    }
}
$check(
    'live.today : trafic_retard_s sans legs → plan.trafficDelayS = 540 et plan.legs = []',
    is_array($tourTrouve)
        && ($tourTrouve['plan']['trafficDelayS'] ?? null) === 540
        && ($tourTrouve['plan']['legs'] ?? null) === [],
    json_encode($tourTrouve['plan'] ?? null)
);

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);