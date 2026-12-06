<?php
declare(strict_types=1);

/**
 * V1.2 — Tests serveur des lots R, M5, M6 et M7 (après la fin du développement V1.2).
 *
 * - R  : migration 002 (noms repris), places.save (nom obligatoire, contact), contact renvoyé
 *        par places.list, tourtypes.list et tours.today, chauffeur sans droit d'écriture.
 * - M5 : contrat téléphone → serveur de tours.sync, avec EXACTEMENT les événements construits par
 *        live-actions.js / failure.js (départ avec les arrêts prévus, arrivée, fin sur place,
 *        échec sans arrivée, Y aller, Réorganiser, annulation, point ajouté, fin de tournée),
 *        désordre, rejeu idempotent, statut de l'affectation.
 * - M6 : migration.import_device (lieux, tournées types, historique), rapprochement, rejeu sans
 *        doublon, domicile jamais lu, chauffeur refusé.
 * - M7 : history.list filtré par chauffeur et par période ; le chauffeur ne voit que les siennes.
 *
 * Base `prime_logistics_v12_test`, serveur HTTP de test sur le port 8015.
 * MySQL absent : « MySQL indisponible : suite ignorée ».
 * Exécution : php tests/V12ServeurTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

const APP_PORT = 8015;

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

$testDb = 'prime_logistics_v12_test';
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

$ENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
$ENT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
$ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-111111111111';
$DISP = 'aaaaaaaa-aaaa-4aaa-8aaa-222222222222';
$KARIM = 'aaaaaaaa-aaaa-4aaa-8aaa-333333333333';
$SAMI = 'aaaaaaaa-aaaa-4aaa-8aaa-444444444444';
$L1 = 'dddddddd-dddd-4ddd-8ddd-111111111111';
$L2 = 'dddddddd-dddd-4ddd-8ddd-222222222222';
$L_SANS_NOM = 'dddddddd-dddd-4ddd-8ddd-333333333333';
$L_AUTRE = 'dddddddd-dddd-4ddd-8ddd-444444444444';
$L_LONG = 'dddddddd-dddd-4ddd-8ddd-555555555555';
$T1 = 'ffff1111-1111-4111-8111-111111111111';

// ------------------------------------------------- R : migration 002 sur des lieux existants.
// 001 seule, des lieux au nom vide ou trop long, puis 002 : rien ne doit être perdu.
$pdo->exec((string) file_get_contents($migrations[0]));
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT, 'Prime Transport']);
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_B, 'Autre entreprise']);
$insertLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type, enseigne) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insertLieu->execute([$L1, $ENT, 'Carrefour City Garibaldi', '12 Rue Garibaldi, 69007 Lyon', 45.7480, 4.8480, 'magasin', 'carrefour-city']);
$insertLieu->execute([$L2, $ENT, 'Café Bellecour', '8 Place Bellecour, 69002 Lyon', 45.7577, 4.8320, 'boutique', null]);
$insertLieu->execute([$L_SANS_NOM, $ENT, '', '24 Rue Garibaldi, 69003 Lyon', 45.7590, 4.8520, 'magasin', 'franprix']);
$insertLieu->execute([$L_AUTRE, $ENT, '  ', '3 Quai Pierre Scize, 69009 Lyon', 45.7650, 4.8250, 'magasin', 'autre']);
$insertLieu->execute([$L_LONG, $ENT, str_repeat('Nom très long ', 8), null, 45.7400, 4.8400, 'magasin', null]);
foreach (array_slice($migrations, 1) as $file) {
    $pdo->exec((string) file_get_contents($file));
}
$noms = $pdo->query('SELECT id, nom FROM lieux')->fetchAll(PDO::FETCH_KEY_PAIR);
$check('R migration 002 : magasin sans nom → enseigne + rue', ($noms[$L_SANS_NOM] ?? '') === 'Franprix 24 Rue Garibaldi', (string) ($noms[$L_SANS_NOM] ?? ''));
$check('R migration 002 : enseigne « Autre » → adresse seule', ($noms[$L_AUTRE] ?? '') === '3 Quai Pierre Scize', (string) ($noms[$L_AUTRE] ?? ''));
$check('R migration 002 : nom trop long ramené à 60 caractères', mb_strlen((string) ($noms[$L_LONG] ?? '')) <= 60 && ($noms[$L_LONG] ?? '') !== '');
$check('R migration 002 : noms existants intacts', ($noms[$L1] ?? '') === 'Carrefour City Garibaldi');
$colonnes = $pdo->query("SELECT COLUMN_NAME, IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = '{$testDb}' AND TABLE_NAME = 'lieux'")->fetchAll(PDO::FETCH_UNIQUE);
$check('R migration 002 : nom VARCHAR(60) NOT NULL', ($colonnes['nom']['IS_NULLABLE'] ?? '') === 'NO' && (int) ($colonnes['nom']['CHARACTER_MAXIMUM_LENGTH'] ?? 0) === 60);
$check('R migration 002 : telephone 40, email 120, informations 500 (facultatifs)',
    (int) ($colonnes['telephone']['CHARACTER_MAXIMUM_LENGTH'] ?? 0) === 40 && ($colonnes['telephone']['IS_NULLABLE'] ?? '') === 'YES'
    && (int) ($colonnes['email']['CHARACTER_MAXIMUM_LENGTH'] ?? 0) === 120
    && (int) ($colonnes['informations']['CHARACTER_MAXIMUM_LENGTH'] ?? 0) === 500);

// ------------------------------------------------------------------ données de base.
$insertUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$insertUser->execute([$ADMIN, $ENT, 'Admin', 'admin@test.fr', password_hash('MotDePasseAdmin', PASSWORD_DEFAULT), 'admin']);
$insertUser->execute([$DISP, $ENT, 'Dispatcher', 'disp@test.fr', password_hash('MotDePasseDisp', PASSWORD_DEFAULT), 'dispatcher']);
$insertUser->execute([$KARIM, $ENT, 'Karim B.', 'karim@test.fr', password_hash('MotDePasseKarim', PASSWORD_DEFAULT), 'chauffeur']);
$insertUser->execute([$SAMI, $ENT, 'Sami D.', 'sami@test.fr', password_hash('MotDePasseSami', PASSWORD_DEFAULT), 'chauffeur']);
$pdo->prepare('UPDATE lieux SET telephone = ?, email = ?, informations = ? WHERE id = ?')
    ->execute(['04 78 00 00 00', 'garibaldi@exemple.fr', 'Code porte 1234', $L1]);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$T1, $ENT, 'Tournée 1']);
$lien = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)');
$lien->execute([$T1, $L1, 0]);
$lien->execute([$T1, $L2, 1]);
$today = (new DateTimeImmutable('now', new DateTimeZone('Europe/Paris')))->format('Y-m-d');
$AFF = 'eeee1111-1111-4111-8111-111111111111';
$pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu) VALUES (?, ?, ?, ?, ?, ?)')
    ->execute([$AFF, $ENT, $today, $T1, $KARIM, '05:00:00']);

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
        'places' => ['list' => 100, 'save' => 100, 'archive' => 100],
        'tourtypes' => ['list' => 100, 'save' => 100, 'delete' => 100],
        'tours' => ['today' => 100, 'sync' => 100],
        'history' => ['list' => 100],
        'migration' => ['import_device' => 100],
    ],
    'db' => ['host' => %s, 'port' => %d, 'name' => %s, 'user' => %s, 'password' => %s],
];
PHP, APP_PORT, var_export((string) ($db['host'] ?? '127.0.0.1'), true), (int) ($db['port'] ?? 3306),
    var_export($testDb, true), var_export((string) ($db['user'] ?? 'root'), true), var_export((string) ($db['password'] ?? ''), true));
$testConfigPath = testConfigFile('v12-serveur', $testConfig);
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

/** Appel d'une action ; renvoie le code HTTP et le corps décodé. */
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
$disp = $sessionDe('disp@test.fr', 'MotDePasseDisp');
$karim = $sessionDe('karim@test.fr', 'MotDePasseKarim');
$sami = $sessionDe('sami@test.fr', 'MotDePasseSami');

// ------------------------------------------------------- R : places.save et contact.
$r = $post('places.save', ['place' => ['nom' => 'Monoprix Vitton', 'telephone' => '04 72 00 00 00', 'email' => 'vitton@exemple.fr',
    'informations' => 'Quai à droite', 'adresse' => '51 Cours Vitton, 69006 Lyon', 'lat' => 45.7700, 'lng' => 4.8570, 'type' => 'magasin', 'enseigne' => 'monoprix']], $disp);
$nouveauLieu = (string) ($r['body']['data']['place']['id'] ?? '');
$check('R places.save (dispatcher) : lieu créé avec contact', $r['status'] === 200 && $nouveauLieu !== ''
    && ($r['body']['data']['place']['telephone'] ?? null) === '04 72 00 00 00' && ($r['body']['data']['place']['informations'] ?? null) === 'Quai à droite', 'HTTP ' . $r['status']);
$r = $post('places.save', ['place' => ['id' => $nouveauLieu, 'nom' => 'Monoprix Vitton', 'telephone' => '', 'email' => '', 'informations' => '',
    'adresse' => '51 Cours Vitton, 69006 Lyon', 'lat' => 45.7700, 'lng' => 4.8570, 'type' => 'magasin', 'enseigne' => 'monoprix']], $admin);
$check('R places.save : contact effacé quand les champs sont vidés', $r['status'] === 200 && array_key_exists('telephone', $r['body']['data']['place'] ?? []) && $r['body']['data']['place']['telephone'] === null
    && array_key_exists('email', $r['body']['data']['place']) && $r['body']['data']['place']['email'] === null, json_encode($r['body']['data']['place'] ?? []));
$r = $post('places.save', ['place' => ['nom' => '   ', 'lat' => 45.75, 'lng' => 4.85]], $admin);
$check('R places.save : nom vide refusé (400)', $r['status'] === 400, 'HTTP ' . $r['status']);
$r = $post('places.save', ['place' => ['nom' => str_repeat('x', 61), 'lat' => 45.75, 'lng' => 4.85]], $admin);
$check('R places.save : nom de 61 caractères refusé', $r['status'] === 400, 'HTTP ' . $r['status']);
$r = $post('places.save', ['place' => ['nom' => 'Mauvais e-mail', 'email' => 'pas-un-mail', 'lat' => 45.75, 'lng' => 4.85]], $admin);
$check('R places.save : e-mail invalide refusé', $r['status'] === 400, 'HTTP ' . $r['status']);
$r = $post('places.save', ['place' => ['nom' => 'Trop d’infos', 'informations' => str_repeat('a', 501), 'lat' => 45.75, 'lng' => 4.85]], $admin);
$check('R places.save : informations de 501 caractères refusées', $r['status'] === 400, 'HTTP ' . $r['status']);
$r = $post('places.save', ['place' => ['nom' => 'Par le chauffeur', 'lat' => 45.75, 'lng' => 4.85]], $karim);
$check('R places.save : refusé au chauffeur (403)', $r['status'] === 403, 'HTTP ' . $r['status']);

$r = $post('places.list', [], $disp);
$garibaldi = null;
foreach ($r['body']['data']['places'] ?? [] as $place) {
    if (($place['id'] ?? '') === $L1) {
        $garibaldi = $place;
    }
}
$check('R places.list : nom, téléphone, e-mail, informations', ($garibaldi['nom'] ?? '') === 'Carrefour City Garibaldi'
    && ($garibaldi['telephone'] ?? '') === '04 78 00 00 00' && ($garibaldi['email'] ?? '') === 'garibaldi@exemple.fr'
    && ($garibaldi['informations'] ?? '') === 'Code porte 1234');
$r = $post('tourtypes.list', [], $disp);
$lieuxT1 = [];
foreach ($r['body']['data']['tourtypes'] ?? [] as $type) {
    if (($type['id'] ?? '') === $T1) {
        $lieuxT1 = $type['places'] ?? [];
    }
}
$check('R tourtypes.list : contact des lieux de la tournée type', ($lieuxT1[0]['telephone'] ?? '') === '04 78 00 00 00');
$r = $post('tours.today', [], $karim);
$placesAujourdhui = $r['body']['data']['tours'][0]['places'] ?? [];
$check('R tours.today (chauffeur) : lieux avec nom et contact', ($placesAujourdhui[0]['nom'] ?? '') === 'Carrefour City Garibaldi'
    && ($placesAujourdhui[0]['informations'] ?? '') === 'Code porte 1234', 'HTTP ' . $r['status']);

// ------------------------------------------- M5 : contrat téléphone → serveur (tours.sync).
// Événements construits comme live-actions.js / failure.js / sync-queue.js (arretPourSync).
$TOUR = 'aaaa9999-9999-4999-8999-111111111111';
$S1 = 'cccc0001-0000-4000-8000-000000000001';
$S2 = 'cccc0002-0000-4000-8000-000000000002';
$S3 = 'cccc0003-0000-4000-8000-000000000003';
$S4 = 'cccc0004-0000-4000-8000-000000000004';
$S5 = 'cccc0005-0000-4000-8000-000000000005';
$uuid = static fn (): string => sprintf('%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x', random_int(0, 0xffff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xfff), random_int(0, 0xfff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff));
$at = static fn (string $heure): string => $today . 'T' . $heure . ':00.000Z';
$arret = static fn (int $position, ?string $placeId, string $nom, string $adresse, float $lat, float $lng): array => [
    'position' => $position,
    'place' => ['id' => $placeId, 'nom' => $nom, 'adresse' => $adresse, 'lat' => $lat, 'lng' => $lng, 'type' => 'magasin',
        'enseigne' => null, 'telephone' => null, 'email' => null, 'informations' => null],
];
$a1 = $arret(0, $L1, 'Carrefour City Garibaldi', '12 Rue Garibaldi, 69007 Lyon', 45.7480, 4.8480);
$a2 = $arret(1, $L2, 'Café Bellecour', '8 Place Bellecour, 69002 Lyon', 45.7577, 4.8320);
// Arrêt d'une tournée ponctuelle : lieu inconnu du serveur (identifiant local, pas un UUID).
$a3 = $arret(2, 'p-1733290000000-abc', 'Boulangerie Saxe', '40 Avenue Maréchal de Saxe, 69006 Lyon', 45.7640, 4.8450);
$evenement = static function (string $type, ?string $stopId, ?array $data, string $heure, ?array $position = null) use ($uuid, $at, $TOUR): array {
    static $seq = 1733290000000000;
    $seq++;

    return ['id' => $uuid(), 'seq' => $seq, 'type' => $type, 'tourId' => $TOUR, 'stopId' => $stopId, 'at' => $at($heure),
        'lat' => $position['lat'] ?? null, 'lng' => $position['lng'] ?? null, 'data' => $data];
};
$lot = [
    $evenement('depart', null, ['affectationId' => $AFF, 'stops' => [
        ['stopId' => $S1, ...$a1], ['stopId' => $S2, ...$a2], ['stopId' => $S3, ...$a3],
    ]], '04:02', ['lat' => 45.7270, 'lng' => 4.8300]),
    $evenement('y_aller', $S1, null, '04:03'),
    $evenement('arrivee', $S1, $a1, '04:20', ['lat' => 45.7481, 'lng' => 4.8479]),
    $evenement('fin_sur_place', $S1, [...$a1, 'duree_s' => 1200], '04:40'),
    $evenement('pause', null, ['pause_id' => 'pause-1', 'motif' => 'Déjeuner'], '05:00'),
    $evenement('reprise', null, ['pause_id' => 'pause-1'], '05:20'),
    // Échec sans « Arrivé » préalable : l'arrêt doit exister grâce au départ.
    $evenement('echec', $S2, [...$a2, 'motif' => 'Absent', 'note' => 'Rideau baissé'], '05:45'),
    $evenement('point_ajoute', $S4, ['place' => ['id' => null, 'nom' => 'Tabac Brotteaux', 'adresse' => '2 Rue Tête d’Or, 69006 Lyon',
        'lat' => 45.7680, 'lng' => 4.8540, 'type' => 'boutique', 'enseigne' => null, 'telephone' => '04 78 11 22 33', 'email' => null,
        'informations' => 'Entrée côté cour', 'creneau_debut' => null, 'creneau_fin' => null], 'position' => 3], '05:50'),
    $evenement('reorganiser', null, ['order' => [$S1, $S2, $S4, $S3]], '05:51'),
    $evenement('arrivee', $S4, [...$arret(2, null, 'Tabac Brotteaux', '2 Rue Tête d’Or, 69006 Lyon', 45.7680, 4.8540)], '06:05'),
    $evenement('fin_sur_place', $S4, ['position' => 2, 'duree_s' => 300], '06:10'),
];
$annule = $evenement('fin_sur_place', $S5, [...$a1, 'duree_s' => 1200], '04:41');
$annulation = $evenement('annulation', $S5, ['de' => 'fin_sur_place'], '04:42');
$finTournee = $evenement('fin_tournee', null, ['distance_m' => 14200, 'conduite_s' => 5400, 'sur_place_s' => 1500, 'pauses_s' => 1200, 'retour_depot' => true], '06:30', ['lat' => 45.7271, 'lng' => 4.8301]);

// Envoi dans le désordre (le dernier lot avant le premier), par lots comme sync-queue.js.
$lot1 = array_slice($lot, 0, 6);
$lot2 = array_slice($lot, 6);
$r2 = $post('tours.sync', ['events' => $lot2], $karim);
$r1 = $post('tours.sync', ['events' => $lot1], $karim);
$r3 = $post('tours.sync', ['events' => [$finTournee]], $karim);
$statuts = array_column(array_merge($r2['body']['data']['results'] ?? [], $r1['body']['data']['results'] ?? [], $r3['body']['data']['results'] ?? []), 'status');
$check('M5 tours.sync : tous les événements du téléphone acceptés (aucun « refuse »)',
    count($statuts) === count($lot) + 1 && !in_array('refuse', $statuts, true), implode(',', $statuts));

$arrets = $pdo->prepare('SELECT a.id, a.statut, a.position, a.duree_s, a.motif_echec, a.arrivee_reelle, a.arrivee_lat, l.nom, l.telephone, l.informations
    FROM arrets a JOIN lieux l ON l.id = a.lieu_id WHERE a.tournee_id = ?');
$arrets->execute([$TOUR]);
$parArret = [];
foreach ($arrets->fetchAll() as $row) {
    $parArret[$row['id']] = $row;
}
$check('M5 : les 4 arrêts existent en base (dont le non visité et le point ajouté)', count($parArret) === 4, (string) count($parArret));
$check('M5 : arrêt 1 fait, arrivée et durée enregistrées', ($parArret[$S1]['statut'] ?? '') === 'fait' && (int) ($parArret[$S1]['duree_s'] ?? 0) === 1200
    && $parArret[$S1]['arrivee_reelle'] !== null && abs((float) $parArret[$S1]['arrivee_lat'] - 45.7481) < 1e-4);
$check('M5 : échec sans « Arrivé » enregistré avec son motif', ($parArret[$S2]['statut'] ?? '') === 'echec' && ($parArret[$S2]['motif_echec'] ?? '') === 'Absent');
$check('M5 : arrêt jamais visité gardé « prevu »', ($parArret[$S3]['statut'] ?? '') === 'prevu');
$check('M5 : point de tournée ponctuelle rattaché à un lieu créé avec son nom', ($parArret[$S3]['nom'] ?? '') === 'Boulangerie Saxe');
$check('M5 : point ajouté → nouveau lieu avec contact, arrêt fait', ($parArret[$S4]['nom'] ?? '') === 'Tabac Brotteaux'
    && ($parArret[$S4]['telephone'] ?? '') === '04 78 11 22 33' && ($parArret[$S4]['informations'] ?? '') === 'Entrée côté cour'
    && ($parArret[$S4]['statut'] ?? '') === 'fait');
$check('M5 : Réorganiser appliqué (ordre S1, S2, S4, S3)', (int) ($parArret[$S4]['position'] ?? -1) === 2 && (int) ($parArret[$S3]['position'] ?? -1) === 3,
    'S4=' . ($parArret[$S4]['position'] ?? '?') . ' S3=' . ($parArret[$S3]['position'] ?? '?'));
$tournee = $pdo->query("SELECT * FROM tournees WHERE id = '{$TOUR}'")->fetch();
$check('M5 : tournée rattachée au chauffeur, départ et fin enregistrés', ($tournee['chauffeur_id'] ?? '') === $KARIM
    && $tournee['depart_reel'] !== null && $tournee['fin_reelle'] !== null);
$check('M5 : totaux de fin de tournée enregistrés', (int) ($tournee['distance_m'] ?? 0) === 14200 && (int) ($tournee['conduite_s'] ?? 0) === 5400
    && (int) ($tournee['pauses_s'] ?? -1) === 1200);
$pause = $pdo->query("SELECT * FROM pauses WHERE tournee_id = '{$TOUR}'")->fetch();
$check('M5 : pause enregistrée avec sa fin', $pause !== false && $pause['fin'] !== null);
$statutAff = $pdo->query("SELECT statut FROM affectations WHERE id = '{$AFF}'")->fetchColumn();
$check('M5 : affectation passée à « terminee »', $statutAff === 'terminee', (string) $statutAff);

// Rejeu du même lot (réseau coupé pendant l'accusé) : tout est « doublon », rien ne change.
$avant = (int) $pdo->query('SELECT COUNT(*) FROM arrets')->fetchColumn();
$rejeu = $post('tours.sync', ['events' => $lot], $karim);
$statutsRejeu = array_unique(array_column($rejeu['body']['data']['results'] ?? [], 'status'));
$check('M5 rejeu : tous les événements accusés « doublon »', $statutsRejeu === ['doublon'], implode(',', $statutsRejeu));
$check('M5 rejeu : aucun arrêt dupliqué', (int) $pdo->query('SELECT COUNT(*) FROM arrets')->fetchColumn() === $avant);

// Annuler « Terminé » après envoi : le serveur ne garde pas l'arrêt terminé.
$TOUR2 = 'aaaa9999-9999-4999-8999-222222222222';
$evenement2 = static function (array $event) use ($TOUR2): array {
    $event['tourId'] = $TOUR2;

    return $event;
};
$post('tours.sync', ['events' => array_map($evenement2, [
    $evenement('depart', null, ['affectationId' => null, 'stops' => [['stopId' => $S5, ...$a1]]], '07:00'),
    $evenement('arrivee', $S5, $a1, '07:20'),
    $annule,
])], $sami);
$r = $post('tours.sync', ['events' => [$evenement2($annulation)]], $sami);
$statutAnnule = $pdo->query("SELECT statut, fin_sur_place FROM arrets WHERE tournee_id = '{$TOUR2}' AND id = '{$S5}'")->fetch();
$check('M5 annulation : « Terminé » annulé côté serveur', ($r['body']['data']['results'][0]['status'] ?? '') === 'recu'
    && ($statutAnnule['statut'] ?? '') !== 'fait', json_encode($statutAnnule));

// Un chauffeur ne peut pas écrire dans la tournée d'un autre.
$intrus = $post('tours.sync', ['events' => [$evenement('fin_sur_place', $S2, ['duree_s' => 1], '08:00')]], $sami);
$check('M5 : événement sur la tournée d’un autre chauffeur refusé', ($intrus['body']['data']['results'][0]['status'] ?? '') === 'refuse',
    (string) ($intrus['body']['data']['results'][0]['status'] ?? $intrus['status']));
$check('M5 : la tournée de Karim reste intacte', $pdo->query("SELECT statut FROM arrets WHERE id = '{$S2}' AND tournee_id = '{$TOUR}'")->fetchColumn() === 'echec');

// ------------------------------------------------ M6 : reprise des données du téléphone.
$sauvegarde = [
    'places' => [
        // Même nom et à ~10 m du lieu existant : rapproché, pas dupliqué.
        ['id' => 'local-garibaldi', 'nom' => 'Carrefour City Garibaldi', 'adresse' => '12 Rue Garibaldi, 69007 Lyon', 'lat' => 45.74808, 'lng' => 4.84805, 'type' => 'magasin', 'enseigne' => 'carrefour-city'],
        ['id' => 'local-g20', 'nom' => 'G20 Part-Dieu', 'telephone' => '04 78 99 99 99', 'adresse' => '10 Rue Servient, 69003 Lyon', 'lat' => 45.7600, 'lng' => 4.8560, 'type' => 'magasin', 'enseigne' => 'g20'],
        ['id' => 'local-cafe', 'nom' => 'Café Jacobins', 'adresse' => 'Place des Jacobins, 69002 Lyon', 'lat' => 45.7600, 'lng' => 4.8330, 'type' => 'boutique'],
    ],
    'tourTypes' => [
        ['id' => 'tt-local-3', 'name' => 'Tournée 3', 'placeIds' => ['local-g20', 'local-garibaldi', 'local-cafe'], 'archivedPlaceIds' => []],
    ],
    'tours' => [[
        'id' => 'tour-local-1', 'date' => '2026-11-28', 'tourTypeId' => 'tt-local-3', 'tourTypeName' => 'Tournée 3',
        'startedAt' => '2026-11-28T04:01:00.000Z', 'endedAt' => '2026-11-28T08:12:00.000Z',
        'totals' => ['drivingS' => 6000, 'onSiteS' => 3600, 'pauseS' => 900],
        'stops' => [
            ['id' => 'st-1', 'placeId' => 'local-g20', 'label' => '10 Rue Servient, 69003 Lyon', 'lat' => 45.7600, 'lon' => 4.8560, 'status' => 'done', 'arrivedAt' => '2026-11-28T04:20:00.000Z', 'doneAt' => '2026-11-28T04:40:00.000Z', 'serviceS' => 1200],
            ['id' => 'st-2', 'placeId' => 'local-garibaldi', 'label' => '12 Rue Garibaldi, 69007 Lyon', 'lat' => 45.7480, 'lon' => 4.8480, 'status' => 'failed', 'failReason' => 'Accès impossible'],
            ['id' => 'st-3', 'nom' => 'Pharmacie Lafayette', 'label' => '5 Cours Lafayette, 69003 Lyon', 'lat' => 45.7630, 'lon' => 4.8450, 'status' => 'done'],
        ],
        'pauses' => ['history' => [['startedAt' => '2026-11-28T06:00:00.000Z', 'endedAt' => '2026-11-28T06:15:00.000Z', 'durationS' => 900, 'reason' => 'Essence']]],
    ]],
    // Le domicile fait partie de la sauvegarde du téléphone : il ne doit jamais être lu.
    'home' => ['label' => '7 Rue du Domicile, 69100 Villeurbanne', 'lat' => 45.7700, 'lng' => 4.8800],
    'settings' => ['home' => ['label' => '7 Rue du Domicile, 69100 Villeurbanne', 'lat' => 45.7700, 'lng' => 4.8800]],
];
$r = $post('migration.import_device', $sauvegarde, $karim);
$check('M6 : reprise refusée au chauffeur (403)', $r['status'] === 403, 'HTTP ' . $r['status']);
$lieuxAvant = (int) $pdo->query("SELECT COUNT(*) FROM lieux WHERE entreprise_id = '{$ENT}'")->fetchColumn();
$r = $post('migration.import_device', $sauvegarde, $disp);
$res = $r['body']['data'] ?? [];
$check('M6 : réponse { lieux, tourneesTypes, tournees, rapproches }', $r['status'] === 200
    && isset($res['lieux'], $res['tourneesTypes'], $res['tournees'], $res['rapproches']), $r['raw']);
$check('M6 : 2 lieux créés + 1 point d’historique, 1 lieu rapproché', (int) ($res['lieux'] ?? 0) === 3 && (int) ($res['rapproches'] ?? 0) >= 1,
    json_encode($res));
$check('M6 : 1 tournée type et 1 tournée créées', (int) ($res['tourneesTypes'] ?? 0) === 1 && (int) ($res['tournees'] ?? 0) === 1);
$garibaldiDoubles = (int) $pdo->query("SELECT COUNT(*) FROM lieux WHERE nom = 'Carrefour City Garibaldi'")->fetchColumn();
$check('M6 : lieu voisin de même nom non dupliqué', $garibaldiDoubles === 1, (string) $garibaldiDoubles);
$check('M6 : contact repris sur le lieu créé', $pdo->query("SELECT telephone FROM lieux WHERE nom = 'G20 Part-Dieu'")->fetchColumn() === '04 78 99 99 99');
$check('M6 : domicile jamais enregistré', (int) $pdo->query("SELECT COUNT(*) FROM lieux WHERE adresse LIKE '%Domicile%' OR nom LIKE '%Domicile%'")->fetchColumn() === 0);
$ordreT3 = $pdo->query("SELECT l.nom FROM tournees_types t JOIN tournees_types_lieux tl ON tl.tournee_type_id = t.id JOIN lieux l ON l.id = tl.lieu_id
    WHERE t.nom = 'Tournée 3' ORDER BY tl.position")->fetchAll(PDO::FETCH_COLUMN);
$check('M6 : tournée type reprise avec l’ordre de ses lieux', $ordreT3 === ['G20 Part-Dieu', 'Carrefour City Garibaldi', 'Café Jacobins'], implode(' → ', $ordreT3));
$importee = $pdo->query("SELECT * FROM tournees WHERE date = '2026-11-28'")->fetch();
$check('M6 : tournée de l’historique rattachée à l’utilisateur connecté', ($importee['chauffeur_id'] ?? '') === $DISP
    && ($importee['tournee_type_nom'] ?? '') === 'Tournée 3' && $importee['fin_reelle'] !== null);
$arretsImportes = $pdo->query("SELECT a.statut, a.motif_echec, a.duree_s, l.nom, l.adresse FROM arrets a JOIN lieux l ON l.id = a.lieu_id
    WHERE a.tournee_id = '{$importee['id']}' ORDER BY a.position")->fetchAll();
$check('M6 : arrêts repris avec statut, motif et durée', count($arretsImportes) === 3 && $arretsImportes[0]['statut'] === 'fait'
    && (int) $arretsImportes[0]['duree_s'] === 1200 && $arretsImportes[1]['statut'] === 'echec' && $arretsImportes[1]['motif_echec'] === 'Accès impossible');
$check('M6 : point inconnu du carnet créé avec son nom et son adresse', ($arretsImportes[2]['nom'] ?? '') === 'Pharmacie Lafayette'
    && ($arretsImportes[2]['adresse'] ?? '') === '5 Cours Lafayette, 69003 Lyon', json_encode($arretsImportes[2] ?? []));
$check('M6 : pause reprise', (int) $pdo->query("SELECT COUNT(*) FROM pauses WHERE tournee_id = '{$importee['id']}'")->fetchColumn() === 1);
$compte = static fn (string $table): int => (int) $pdo->query("SELECT COUNT(*) FROM {$table}")->fetchColumn();
$avantRejeu = [$compte('lieux'), $compte('tournees_types'), $compte('tournees'), $compte('arrets')];
$r = $post('migration.import_device', $sauvegarde, $disp);
$res = $r['body']['data'] ?? [];
$check('M6 rejeu : rien de créé', $r['status'] === 200 && (int) ($res['lieux'] ?? -1) === 0 && (int) ($res['tourneesTypes'] ?? -1) === 0
    && (int) ($res['tournees'] ?? -1) === 0, json_encode($res));
$check('M6 rejeu : aucun doublon en base', [$compte('lieux'), $compte('tournees_types'), $compte('tournees'), $compte('arrets')] === $avantRejeu);
unset($lieuxAvant);

// ----------------------------------------------- M7 : historique filtré (chauffeur, période).
$paris = new DateTimeZone('Europe/Paris');
$jour = new DateTimeImmutable('today', $paris);
$debutMoisDernier = $jour->modify('first day of last month');
$dates = [
    'aujourdhui' => $jour->format('Y-m-d'),
    'mois_dernier' => $debutMoisDernier->modify('+9 days')->format('Y-m-d'),
    'ancien' => $jour->modify('-100 days')->format('Y-m-d'),
];
$insertTournee = $pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insertTournee->execute(['aaaa7777-0000-4000-8000-000000000001', $ENT, $SAMI, $T1, 'Tournée 1', $dates['aujourdhui'], $dates['aujourdhui'] . ' 05:00:00', $dates['aujourdhui'] . ' 09:00:00']);
$insertTournee->execute(['aaaa7777-0000-4000-8000-000000000002', $ENT, $KARIM, $T1, 'Tournée 1', $dates['mois_dernier'], $dates['mois_dernier'] . ' 05:00:00', $dates['mois_dernier'] . ' 09:00:00']);
$insertTournee->execute(['aaaa7777-0000-4000-8000-000000000003', $ENT, $KARIM, $T1, 'Tournée 1', $dates['ancien'], $dates['ancien'] . ' 05:00:00', $dates['ancien'] . ' 09:00:00']);
$idsDe = static fn (array $reponse): array => array_values(array_map(static fn (array $tour): string => (string) ($tour['id'] ?? ''), $reponse['body']['data']['tours'] ?? []));
$dans = static fn (array $ids, string $id): bool => in_array($id, $ids, true);

$tous = $idsDe($post('history.list', [], $disp));
$check('M7 : dispatcher sans filtre → toutes les tournées', $dans($tous, 'aaaa7777-0000-4000-8000-000000000001') && $dans($tous, 'aaaa7777-0000-4000-8000-000000000003') && $dans($tous, $TOUR));
$deKarim = $idsDe($post('history.list', ['chauffeur_id' => $KARIM], $disp));
$check('M7 : filtre chauffeur (dispatcher)', $dans($deKarim, $TOUR) && $dans($deKarim, 'aaaa7777-0000-4000-8000-000000000003') && !$dans($deKarim, 'aaaa7777-0000-4000-8000-000000000001'));
$semaine = $idsDe($post('history.list', ['periode' => 'semaine'], $admin));
$check('M7 : période « Cette semaine »', $dans($semaine, 'aaaa7777-0000-4000-8000-000000000001') && !$dans($semaine, 'aaaa7777-0000-4000-8000-000000000003')
    && !$dans($semaine, 'aaaa7777-0000-4000-8000-000000000002'));
$mois = $idsDe($post('history.list', ['periode' => 'mois'], $admin));
$check('M7 : période « Ce mois »', $dans($mois, 'aaaa7777-0000-4000-8000-000000000001') && !$dans($mois, 'aaaa7777-0000-4000-8000-000000000002'));
$moisDernier = $idsDe($post('history.list', ['periode' => 'mois_dernier', 'chauffeur_id' => $KARIM], $admin));
$check('M7 : « Mois dernier » + chauffeur', $moisDernier === ['aaaa7777-0000-4000-8000-000000000002'], implode(',', $moisDernier));
$parKarim = $idsDe($post('history.list', ['chauffeur_id' => $SAMI], $karim));
$check('M7 : le chauffeur ne voit que les siennes, même s’il demande un autre chauffeur',
    $parKarim !== [] && !$dans($parKarim, 'aaaa7777-0000-4000-8000-000000000001') && $dans($parKarim, $TOUR), implode(',', $parKarim));
$detail = $post('history.list', ['chauffeur_id' => $KARIM, 'periode' => 'semaine'], $disp)['body']['data']['tours'] ?? [];
$tourKarim = null;
foreach ($detail as $tour) {
    if (($tour['id'] ?? '') === $TOUR) {
        $tourKarim = $tour;
    }
}
$check('M7 : export — arrêts avec nom, statut et chauffeur', $tourKarim !== null && count($tourKarim['stops'] ?? []) === 4
    && (($tourKarim['chauffeur'] ?? $tourKarim['chauffeur_nom'] ?? '') === 'Karim B.'), json_encode(array_keys($tourKarim ?? [])));

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures > 0 ? 1 : 0);
