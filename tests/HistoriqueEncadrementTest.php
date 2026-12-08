<?php
declare(strict_types=1);

/**
 * Tests serveur V1.3.x — tournée terminée verrouillée (tours.sync), réouverture (tours.reopen),
 * page Historique de l'encadrement (historique.tournees / historique.detail) et écart.
 *
 * Exécution : php tests/HistoriqueEncadrementTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Repositories\Repository;

const APP_PORT = 8031;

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
        'allowed_origins' => ['http://127.0.0.1:8031'],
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
        'tours' => ['sync' => 200, 'reopen' => 100, 'today' => 100],
        'historique' => ['tournees' => 200, 'detail' => 100],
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
$CHAUF_A2 = 'aaaaaaaa-aaaa-4aaa-8aaa-444444444444';
$ADMIN_B = 'bbbbbbbb-bbbb-4bbb-8bbb-111111111111';
$L1 = 'dddd1111-1111-4111-8111-111111111111';
$L2 = 'dddd1111-1111-4111-8111-222222222222';
$TT_A = 'ffff1111-1111-4111-8111-111111111111';
$TT_B = 'ffff1111-1111-4111-8111-222222222222';
$AFF_JOUR = 'eeee1111-1111-4111-8111-111111111111';
$AFF_NONFAITE = 'eeee1111-1111-4111-8111-222222222222';
$TOUR = 'cccc1111-1111-4111-8111-111111111111';
$TOUR_B = 'cccc2222-2222-4222-8222-222222222222';

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_A, 'Entreprise A']);
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_B, 'Entreprise B']);
$insUser = $pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
);
$insUser->execute([$ADMIN_A, $ENT_A, 'Admin A', 'admin.a@test.fr', password_hash('MotDePasseAdminA', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$DISP_A, $ENT_A, 'Disp A', 'disp.a@test.fr', password_hash('MotDePasseDispA', PASSWORD_DEFAULT), 'dispatcher']);
$insUser->execute([$CHAUF_A, $ENT_A, 'Karim Benali', 'chauf.a@test.fr', password_hash('MotDePasseChaufA', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$CHAUF_A2, $ENT_A, 'Sara Martin', 'chauf.a2@test.fr', password_hash('MotDePasseChaufA2', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$ADMIN_B, $ENT_B, 'Admin B', 'admin.b@test.fr', password_hash('MotDePasseAdminB', PASSWORD_DEFAULT), 'admin']);
$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)');
$insLieu->execute([$L1, $ENT_A, 'Franprix Gambetta', '10 Rue Victor Hugo, 69002 Lyon', 45.7520, 4.8280, 'magasin']);
$insLieu->execute([$L2, $ENT_A, 'Monop Bellecour', '25 Avenue Jean Jaurès, 69007 Lyon', 45.7440, 4.8390, 'magasin']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0)')->execute([$TT_A, $ENT_A, 'Tournée 1']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0)')->execute([$TT_B, $ENT_A, 'Tournée 2']);
$insTtl = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, ?, 0)');
$insTtl->execute([$TT_A, $L1, 0]);
$insTtl->execute([$TT_A, $L2, 1]);
$insTtl->execute([$TT_B, $L2, 0]);

$aujourdhui = date('Y-m-d');
$hier = date('Y-m-d', strtotime('-1 day'));
$insAff = $pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, ?, ?)');
$insAff->execute([$AFF_JOUR, $ENT_A, $aujourdhui, $TT_A, $CHAUF_A, '05:30:00', 'prevue']);
$insAff->execute([$AFF_NONFAITE, $ENT_A, $hier, $TT_B, $CHAUF_A2, '05:30:00', 'non_faite']);
// Tournée de l'entreprise B (jamais visible par A).
$pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)')
    ->execute(['dddd2222-2222-4222-8222-111111111111', $ENT_B, 'Point B', '1 Place B', 45.71, 4.71, 'magasin']);
$pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, date, depart_reel, fin_reelle) VALUES (?, ?, NULL, ?, ?, ?)')
    ->execute([$TOUR_B, $ENT_B, $hier, $hier . ' 06:00:00', $hier . ' 09:00:00']);

$testConfigPath = testConfigFile('historique_encadrement', $testConfig);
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

    $uuid = static fn (int $n): string => sprintf('9999%04d-0000-4000-8000-%012d', $n, $n);
    $iso = static fn (string $dateHeure): string => (new DateTimeImmutable($dateHeure, new DateTimeZone('Europe/Paris')))->format(DATE_ATOM);
    $sync = static function (array $events) use ($post, $chauf): array {
        $r = $post('tours.sync', ['events' => $events], $chauf);
        return $r['body']['data']['results'] ?? [];
    };

    // --- Départ : 05:30, durée TOTALE prévue 7 h (conduite + arrêts + chargement) -> fin figée 12:30.
    $res = $sync([[
        'id' => $uuid(1), 'type' => 'depart', 'tourId' => $TOUR, 'at' => $iso("$aujourdhui 05:30:00"),
        'data' => ['plan' => ['duree_s' => 7 * 3600, 'distance_m' => 80000], 'stops' => [
            ['stopId' => 'aaaa0001-0000-4000-8000-000000000001', 'place' => ['id' => $L1, 'nom' => 'Franprix Gambetta', 'lat' => 45.7520, 'lng' => 4.8280], 'position' => 0],
            ['stopId' => 'aaaa0001-0000-4000-8000-000000000002', 'place' => ['id' => $L2, 'nom' => 'Monop Bellecour', 'lat' => 45.7440, 'lng' => 4.8390], 'position' => 1],
        ]],
    ]]);
    $check('départ accepté', ($res[0]['status'] ?? '') === 'recu', json_encode($res));

    // Position : fin projetée 11:45 (en avance de 45 min) -> live.today doit dire « -45 ».
    $pdo->prepare('UPDATE tournees SET fin_prevue = ? WHERE id = ?')->execute(["$aujourdhui 11:45:00", $TOUR]);
    $r = $post('live.today', [], $disp);
    $tourLive = null;
    foreach ($r['body']['data']['tours'] ?? [] as $t) {
        if (($t['id'] ?? '') === $TOUR) {
            $tourLive = $t;
        }
    }
    $check('live.today : tournée en avance → écart négatif (-45)', ($tourLive['ecart_min'] ?? null) === -45, json_encode($tourLive['ecart_min'] ?? null));

    // Fin de tournée à 11:50.
    $res = $sync([
        ['id' => $uuid(2), 'type' => 'arrivee', 'tourId' => $TOUR, 'stopId' => 'aaaa0001-0000-4000-8000-000000000001', 'at' => $iso("$aujourdhui 07:00:00"), 'data' => ['place' => ['id' => $L1, 'nom' => 'Franprix Gambetta', 'lat' => 45.7520, 'lng' => 4.8280], 'position' => 0]],
        ['id' => $uuid(3), 'type' => 'fin_sur_place', 'tourId' => $TOUR, 'stopId' => 'aaaa0001-0000-4000-8000-000000000001', 'at' => $iso("$aujourdhui 07:20:00")],
        ['id' => $uuid(4), 'type' => 'fin_tournee', 'tourId' => $TOUR, 'at' => $iso("$aujourdhui 11:50:00"), 'data' => ['pauses_s' => 0]],
    ]);
    $check('fin de tournée acceptée', ($res[2]['status'] ?? '') === 'recu', json_encode($res));
    $statutAff = $pdo->query("SELECT statut FROM affectations WHERE id = '$AFF_JOUR'")->fetchColumn();
    $check('affectation passée à « terminee »', $statutAff === 'terminee', (string) $statutAff);

    // --- LOT 1 : verrou.
    $res = $sync([['id' => $uuid(5), 'type' => 'arrivee', 'tourId' => $TOUR, 'stopId' => 'aaaa0001-0000-4000-8000-000000000002', 'at' => $iso("$aujourdhui 12:10:00"), 'data' => ['place' => ['id' => $L2, 'nom' => 'Monop Bellecour', 'lat' => 45.7440, 'lng' => 4.8390], 'position' => 1]]]);
    $check('événement APRÈS la fin → refusé (TOUR_TERMINEE)', ($res[0]['status'] ?? '') === 'refuse' && ($res[0]['motif'] ?? '') === 'TOUR_TERMINEE', json_encode($res));
    $res = $sync([['id' => $uuid(2), 'type' => 'arrivee', 'tourId' => $TOUR, 'stopId' => 'aaaa0001-0000-4000-8000-000000000001', 'at' => $iso("$aujourdhui 07:00:00"), 'data' => ['place' => ['id' => $L1, 'nom' => 'Franprix Gambetta', 'lat' => 45.7520, 'lng' => 4.8280], 'position' => 0]]]);
    $check('doublon d\'un événement déjà reçu → accepté (doublon)', ($res[0]['status'] ?? '') === 'doublon', json_encode($res));
    $res = $sync([['id' => $uuid(6), 'type' => 'arrivee', 'tourId' => $TOUR, 'stopId' => 'aaaa0001-0000-4000-8000-000000000002', 'at' => $iso("$aujourdhui 10:00:00"), 'data' => ['place' => ['id' => $L2, 'nom' => 'Monop Bellecour', 'lat' => 45.7440, 'lng' => 4.8390], 'position' => 1]]]);
    $check('événement daté d\'AVANT la fin (file hors ligne) → accepté', ($res[0]['status'] ?? '') === 'recu', json_encode($res));
    $res = $sync([['id' => $uuid(7), 'type' => 'depart', 'tourId' => $TOUR, 'at' => $iso("$aujourdhui 12:30:00"), 'data' => ['plan' => ['duree_s' => 3600]]]]);
    $check('redémarrer la même tournée → refusé', ($res[0]['status'] ?? '') === 'refuse' && ($res[0]['motif'] ?? '') === 'TOUR_TERMINEE', json_encode($res));
    $res = $sync([['id' => $uuid(8), 'type' => 'depart', 'tourId' => 'cccc3333-3333-4333-8333-333333333333', 'at' => $iso("$aujourdhui 12:35:00"), 'data' => ['plan' => ['duree_s' => 3600]]]]);
    $check('nouvelle tournée le même jour sur une affectation terminée → refusée', ($res[0]['status'] ?? '') === 'refuse', json_encode($res));
    $nbTournees = (int) $pdo->query("SELECT COUNT(*) FROM tournees WHERE affectation_id = '$AFF_JOUR'")->fetchColumn();
    $check('aucune 2e tournée créée pour l\'affectation', $nbTournees === 1, (string) $nbTournees);
    $res = $sync([['id' => $uuid(9), 'type' => 'fin_tournee', 'tourId' => $TOUR, 'at' => $iso("$aujourdhui 13:00:00")]]);
    $finApres = $pdo->query("SELECT fin_reelle FROM tournees WHERE id = '$TOUR'")->fetchColumn();
    $check('une 2e fin ne déplace pas l\'heure de fin', str_ends_with((string) $finApres, '11:50:00'), (string) $finApres);

    $r = $post('tours.today', [], $chauf);
    $jour = null;
    foreach ($r['body']['data']['tours'] ?? [] as $t) {
        if (($t['affectation_id'] ?? '') === $AFF_JOUR) {
            $jour = $t;
        }
    }
    $check('tours.today expose tournee_fin_reelle', !empty($jour['tournee_fin_reelle']) && $jour['statut'] === 'terminee', json_encode($jour));

    // --- Historique (LOT 2) + écart (LOT 3).
    $r = $post('historique.tournees', ['periode' => '7j'], $chauf);
    $check('historique.tournees refusé au chauffeur (403)', $r['status'] === 403, 'HTTP ' . $r['status']);
    $r = $post('historique.tournees', ['periode' => '7j'], $disp);
    $data = $r['body']['data'] ?? [];
    $ids = array_column($data['lignes'] ?? [], 'id');
    $check('historique.tournees : tournée terminée + affectation non faite', $r['status'] === 200 && in_array($TOUR, $ids, true) && in_array($AFF_NONFAITE, $ids, true), json_encode($ids));
    $check('historique : aucune tournée d\'une autre entreprise', !in_array($TOUR_B, $ids, true));
    $ligneTour = array_values(array_filter($data['lignes'] ?? [], static fn (array $l): bool => $l['id'] === $TOUR))[0] ?? [];
    $check('historique : écart d\'une tournée finie en avance = -40 (11:50 vs 12:30)', ($ligneTour['ecart_min'] ?? null) === -40, json_encode($ligneTour['ecart_min'] ?? null));
    $check('historique : compteurs livrés / non visités', ($ligneTour['livres'] ?? -1) === 1 && ($ligneTour['non_visites'] ?? -1) === 1, json_encode([$ligneTour['livres'] ?? null, $ligneTour['non_visites'] ?? null]));
    $check('historique : nom de tournée via l\'affectation', ($ligneTour['tournee']['nom'] ?? '') === 'Tournée 1');
    $check('historique : totaux présents', ($data['totaux']['tournees'] ?? 0) === 1 && ($data['totaux']['non_faites'] ?? 0) === 1, json_encode($data['totaux'] ?? null));
    $r = $post('historique.tournees', ['periode' => '7j', 'chauffeur_id' => $CHAUF_A2], $disp);
    $check('filtre chauffeur', array_column($r['body']['data']['lignes'] ?? [], 'id') === [$AFF_NONFAITE]);
    $r = $post('historique.tournees', ['periode' => '7j', 'tournee_type_id' => $TT_A], $disp);
    $check('filtre tournée', array_column($r['body']['data']['lignes'] ?? [], 'id') === [$TOUR]);
    $r = $post('historique.tournees', ['periode' => '7j', 'statut' => 'non_faites'], $disp);
    $check('filtre statut « non faites »', array_column($r['body']['data']['lignes'] ?? [], 'id') === [$AFF_NONFAITE]);
    $r = $post('historique.tournees', ['periode' => '7j', 'recherche' => 'Gambetta'], $disp);
    $check('recherche par nom de point', array_column($r['body']['data']['lignes'] ?? [], 'id') === [$TOUR], json_encode(array_column($r['body']['data']['lignes'] ?? [], 'id')));
    $r = $post('historique.tournees', ['periode' => '7j', 'export' => true, 'avec_arrets' => true], $disp);
    $ligneExport = array_values(array_filter($r['body']['data']['lignes'] ?? [], static fn (array $l): bool => $l['id'] === $TOUR))[0] ?? [];
    $check('export avec le détail des arrêts', count($ligneExport['arrets'] ?? []) === 2, json_encode($ligneExport['arrets'] ?? null));

    $r = $post('historique.detail', ['id' => $TOUR, 'type' => 'tournee'], $admin);
    $detail = $r['body']['data']['detail'] ?? [];
    $check('historique.detail : arrêts dans l\'ordre réel de passage', ($detail['arrets'][0]['nom'] ?? '') === 'Franprix Gambetta' && count($detail['arrets'] ?? []) === 2, json_encode(array_column($detail['arrets'] ?? [], 'nom')));
    $check('historique.detail : écart et fin prévue', ($detail['ecart_min'] ?? null) === -40 && str_ends_with((string) ($detail['fin_prevue'] ?? ''), '12:30:00'), json_encode([$detail['ecart_min'] ?? null, $detail['fin_prevue'] ?? null]));
    $r = $post('historique.detail', ['id' => $TOUR_B, 'type' => 'tournee'], $admin);
    $check('historique.detail d\'une autre entreprise → 404', $r['status'] === 404, 'HTTP ' . $r['status']);
    $r = $post('historique.detail', ['id' => $AFF_NONFAITE, 'type' => 'affectation'], $disp);
    $check('historique.detail d\'une affectation non faite', $r['status'] === 200 && count($r['body']['data']['detail']['arrets'] ?? []) === 1);

    // --- Réouverture.
    $r = $post('tours.reopen', ['id' => $TOUR], $chauf);
    $check('tours.reopen par un chauffeur → 403', $r['status'] === 403, 'HTTP ' . $r['status']);
    $r = $post('tours.reopen', ['id' => $TOUR_B], $disp);
    $check('tours.reopen d\'une autre entreprise → 404', $r['status'] === 404, 'HTTP ' . $r['status']);
    $r = $post('tours.reopen', ['id' => $TOUR], $disp);
    $check('tours.reopen par le dispatcher → 200', $r['status'] === 200, 'HTTP ' . $r['status'] . ' ' . json_encode($r['body']));
    $ligne = $pdo->query("SELECT fin_reelle, rouverte_le, rouverte_par FROM tournees WHERE id = '$TOUR'")->fetch(PDO::FETCH_ASSOC);
    $check('tournée rouverte : fin effacée, réouverture tracée', $ligne['fin_reelle'] === null && $ligne['rouverte_le'] !== null && $ligne['rouverte_par'] === $DISP_A, json_encode($ligne));
    $statutAff = $pdo->query("SELECT statut FROM affectations WHERE id = '$AFF_JOUR'")->fetchColumn();
    $check('affectation repassée « en_cours »', $statutAff === 'en_cours', (string) $statutAff);
    $notif = $pdo->query("SELECT message FROM notifications WHERE user_id = '$CHAUF_A' ORDER BY cree_le DESC LIMIT 1")->fetchColumn();
    $check('notification « Tournée rouverte » envoyée au chauffeur', str_starts_with((string) $notif, 'Tournée rouverte : Tournée 1'), (string) $notif);
    $res = $sync([['id' => $uuid(10), 'type' => 'fin_sur_place', 'tourId' => $TOUR, 'stopId' => 'aaaa0001-0000-4000-8000-000000000002', 'at' => $iso("$aujourdhui 13:30:00")]]);
    $check('après réouverture, le chauffeur peut reprendre (événement accepté)', ($res[0]['status'] ?? '') === 'recu', json_encode($res));
    $r = $post('historique.tournees', ['periode' => '7j', 'statut' => 'rouvertes'], $disp);
    $check('filtre statut « rouvertes »', array_column($r['body']['data']['lignes'] ?? [], 'id') === [$TOUR]);
    $r = $post('tours.reopen', ['id' => $TOUR], $disp);
    $check('rouvrir une tournée non terminée → 409', $r['status'] === 409, 'HTTP ' . $r['status']);
} catch (Throwable $e) {
    $failures++;
    echo 'Erreur : ' . $e->getMessage() . PHP_EOL;
}

echo PHP_EOL . $checks . ' contrôles, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures > 0 ? 1 : 0);
