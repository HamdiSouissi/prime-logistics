<?php
declare(strict_types=1);

/**
 * Tests serveur V1.3.x — Tournée libre (création, réutilisation, suppression).
 * Exécution : php tests/TourneeLibreTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

const APP_PORT = 8032;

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
    echo 'MySQL indisponible : suite ignorée (' . $e->getMessage() . ")\n";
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
        'allowed_origins' => ['http://127.0.0.1:8032'],
        'allow_test_tunnels' => false,
        'public_url' => '',
        'timezone' => 'Europe/Paris',
    ],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    'rate_limit' => [
        'default_read' => 240,
        'default_write' => 240,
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
$DISP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-222222222222';
$CHAUF_A = 'aaaaaaaa-aaaa-4aaa-8aaa-333333333333';
$CHAUF_A2 = 'aaaaaaaa-aaaa-4aaa-8aaa-444444444444';
$L1 = 'dddd1111-1111-4111-8111-111111111111';
$L2 = 'dddd1111-1111-4111-8111-222222222222';
$L_ARCHIVE = 'dddd1111-1111-4111-8111-333333333333';
$TT_EXISTANT = 'ffff1111-1111-4111-8111-111111111111';
$AFF_EXISTANTE = 'eeee1111-1111-4111-8111-111111111111';

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_A, 'Entreprise A']);
$insUser = $pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
);
$insUser->execute([$DISP_A, $ENT_A, 'Disp A', 'disp.a@test.fr', password_hash('MotDePasseDispA', PASSWORD_DEFAULT), 'dispatcher']);
$insUser->execute([$CHAUF_A, $ENT_A, 'Karim Benali', 'chauf.a@test.fr', password_hash('MotDePasseChaufA', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$CHAUF_A2, $ENT_A, 'Sara Martin', 'chauf.a2@test.fr', password_hash('MotDePasseChaufA2', PASSWORD_DEFAULT), 'chauffeur']);

$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type, archive) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insLieu->execute([$L1, $ENT_A, 'Franprix Gambetta', '10 Rue Victor Hugo, 69002 Lyon', 45.7520, 4.8280, 'magasin', 0]);
$insLieu->execute([$L2, $ENT_A, 'Monop Bellecour', '25 Avenue Jean Jaurès, 69007 Lyon', 45.7440, 4.8390, 'magasin', 0]);
$insLieu->execute([$L_ARCHIVE, $ENT_A, 'Point Archivé', '99 Rue Fermée, 69001 Lyon', 45.7600, 4.8300, 'magasin', 1]);

$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0)')->execute([$TT_EXISTANT, $ENT_A, 'Tournée Matin']);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, 0, 0)')->execute([$TT_EXISTANT, $L1]);

$aujourdhui = date('Y-m-d');
$demain = date('Y-m-d', strtotime('+1 day'));
$hier = date('Y-m-d', strtotime('-1 day'));
$pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, ?, ?)')
    ->execute([$AFF_EXISTANTE, $ENT_A, $demain, $TT_EXISTANT, $CHAUF_A, '05:30:00', 'prevue']);

$testConfigPath = testConfigFile('tournee_libre', $testConfig);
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

    $disp = $sessionDe('disp.a@test.fr', 'MotDePasseDispA');
    $chauf = $sessionDe('chauf.a@test.fr', 'MotDePasseChaufA');

    // 1. Création réussie EN PLUS de l'affectation existante du même chauffeur le même jour.
    $r = $post('tourneelibre.creer', [
        'date' => $demain,
        'heure_depart' => '09:15',
        'chauffeur_id' => $CHAUF_A,
        'point_ids' => [$L1, $L2],
    ], $disp);
    $aff = $r['body']['data']['affectation'] ?? [];
    $expectedName = 'Tournée libre ' . date('d/m', strtotime($demain));
    $check('creer : HTTP 200 et nom auto « Tournée libre JJ/MM »', $r['status'] === 200 && ($aff['tourtype_nom'] ?? '') === $expectedName, json_encode($r));

    $nbAff = (int) $pdo->query("SELECT COUNT(*) FROM affectations WHERE date = '$demain' AND chauffeur_id = '$CHAUF_A'")->fetchColumn();
    $check('creer : affectation ajoutée EN PLUS de l\'existante (2 affectations ce jour-là)', $nbAff === 2, (string) $nbAff);

    $ttList = $post('tourtypes.list', [], $disp);
    $ttIds = array_column($ttList['body']['data']['tourtypes'] ?? [], 'id');
    $check('creer : tournée type ponctuelle masquée de tourtypes.list', !in_array($aff['tourtype_id'] ?? '', $ttIds, true), json_encode($ttIds));

    $notif = $pdo->query("SELECT type, affectation_id FROM notifications WHERE user_id = '$CHAUF_A' AND affectation_id = " . $pdo->quote((string) ($aff['id'] ?? '')))->fetch(PDO::FETCH_ASSOC);
    $check('creer : notification planifiee créée', is_array($notif) && ($notif['type'] ?? '') === 'planifiee', json_encode($notif));

    // 2. Refus : chauffeur, date passée, point archivé.
    $r = $post('tourneelibre.creer', ['date' => $demain, 'heure_depart' => '09:15', 'chauffeur_id' => $CHAUF_A, 'point_ids' => [$L1]], $chauf);
    $check('creer : refusé pour un chauffeur (403)', $r['status'] === 403, 'HTTP ' . $r['status']);

    $r = $post('tourneelibre.creer', ['date' => $hier, 'heure_depart' => '09:15', 'chauffeur_id' => $CHAUF_A, 'point_ids' => [$L1]], $disp);
    $check('creer : refusé pour une date passée (400)', $r['status'] === 400, 'HTTP ' . $r['status']);

    $r = $post('tourneelibre.creer', ['date' => $demain, 'heure_depart' => '09:15', 'chauffeur_id' => $CHAUF_A, 'point_ids' => [$L_ARCHIVE]], $disp);
    $check('creer : refusé pour un point archivé (409)', $r['status'] === 409, 'HTTP ' . $r['status']);

    // 3. Préparer une tournée ponctuelle terminée et une non terminée.
    $TT_PONCT = 'ffff2222-2222-4222-8222-222222222222';
    $TOUR_FINIE = 'cccc1111-1111-4111-8111-111111111111';
    $TOUR_EN_COURS = 'cccc2222-2222-4222-8222-222222222222';
    $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 1)')->execute([$TT_PONCT, $ENT_A, 'Tournée libre ' . date('d/m', strtotime($hier))]);
    $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, 0, 0), (?, ?, 1, 0)')
        ->execute([$TT_PONCT, $L1, $TT_PONCT, $L_ARCHIVE]);
    $pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, date, depart_reel, fin_reelle) VALUES (?, ?, ?, ?, ?, ?, ?)')
        ->execute([$TOUR_FINIE, $ENT_A, $CHAUF_A, $TT_PONCT, $aujourdhui, $aujourdhui . ' 06:00:00', $aujourdhui . ' 09:00:00']);
    $pdo->prepare('INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, statut) VALUES (?, ?, ?, ?, 0, ?), (?, ?, ?, ?, 1, ?)')
        ->execute([
            'aaaa0001-0000-4000-8000-000000000001', $ENT_A, $TOUR_FINIE, $L1, 'fait',
            'aaaa0001-0000-4000-8000-000000000002', $ENT_A, $TOUR_FINIE, $L_ARCHIVE, 'fait',
        ]);
    $pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, date, depart_reel, fin_reelle) VALUES (?, ?, ?, ?, ?, ?, NULL)')
        ->execute([$TOUR_EN_COURS, $ENT_A, $CHAUF_A, $TT_PONCT, $aujourdhui, $aujourdhui . ' 10:00:00']);

    // 4. Réutiliser → nouvelle affectation avec les points actifs, points archivés ignorés.
    $r = $post('tourneelibre.reutiliser', [
        'tournee_id' => $TOUR_FINIE,
        'date' => $demain,
        'heure_depart' => '14:00',
        'chauffeur_id' => $CHAUF_A2,
    ], $disp);
    $affReutil = $r['body']['data']['affectation'] ?? [];
    $ignores = $r['body']['data']['ignores'] ?? -1;
    $check('reutiliser : HTTP 200 et point archivé ignoré (ignores = 1)', $r['status'] === 200 && $ignores === 1, json_encode($r));
    $ptsReutil = $pdo->query('SELECT lieu_id FROM tournees_types_lieux WHERE tournee_type_id = ' . $pdo->quote((string) ($affReutil['tourtype_id'] ?? '')))->fetchAll(PDO::FETCH_COLUMN);
    $check('reutiliser : nouveaux points repris (L1 uniquement)', $ptsReutil === [$L1], json_encode($ptsReutil));

    // 5. Supprimer une tournée non terminée → 200 (restriction « terminée seulement » retirée).
    $r = $post('tourneelibre.supprimer', ['tournee_id' => $TOUR_EN_COURS], $disp);
    $check('supprimer tournée non terminée → 200', $r['status'] === 200 && !empty($r['body']['data']['removed']), json_encode($r));

    // 6. Supprimer la tournée terminée → disparaît de historique.tournees.
    $r = $post('tourneelibre.supprimer', ['tournee_id' => $TOUR_FINIE], $disp);
    $check('supprimer tournée terminée → 200', $r['status'] === 200 && !empty($r['body']['data']['removed']), json_encode($r));

    $hist = $post('historique.tournees', ['periode' => '7j'], $disp);
    $histIds = array_column($hist['body']['data']['lignes'] ?? [], 'id');
    $check('supprimer : tournée absente de historique.tournees', !in_array($TOUR_FINIE, $histIds, true), json_encode($histIds));

    // 7. Lot B : Création avec nom personnalisé et renommage (prévue + historique + refus).
    $rPerso = $post('tourneelibre.creer', [
        'date' => $demain,
        'heure_depart' => '11:30',
        'chauffeur_id' => $CHAUF_A2,
        'point_ids' => [$L1],
        'nom' => '  Livraison   Express Est  ',
    ], $disp);
    $affPerso = $rPerso['body']['data']['affectation'] ?? [];
    $check('creer avec nom personnalisé : HTTP 200 et nom conservé', $rPerso['status'] === 200 && ($affPerso['tourtype_nom'] ?? '') === 'Livraison   Express Est', json_encode($rPerso));

    // Renommer une tournée libre prévue via tourtype_id (aucune notif chauffeur).
    $notifsAvant = (int) $pdo->query("SELECT COUNT(*) FROM notifications WHERE user_id = '$CHAUF_A2'")->fetchColumn();
    $rRenPrevue = $post('tourneelibre.renommer', [
        'tourtype_id' => (string) ($affPerso['tourtype_id'] ?? ''),
        'nom' => 'Tournée Express Sud',
    ], $disp);
    $notifsApres = (int) $pdo->query("SELECT COUNT(*) FROM notifications WHERE user_id = '$CHAUF_A2'")->fetchColumn();
    $nomMaj = $pdo->query('SELECT nom FROM tournees_types WHERE id = ' . $pdo->quote((string) ($affPerso['tourtype_id'] ?? '')))->fetchColumn();
    $check('renommer tournée prévue : HTTP 200 et nom mis à jour sans notification', $rRenPrevue['status'] === 200 && $nomMaj === 'Tournée Express Sud' && $notifsAvant === $notifsApres, json_encode($rRenPrevue));

    // Renommer une tournée libre de l'historique via tournee_id.
    $TT_HIST = 'ffff3333-3333-4333-8333-333333333333';
    $TOUR_HIST = 'cccc3333-3333-4333-8333-333333333333';
    $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 1)')->execute([$TT_HIST, $ENT_A, 'Ancien nom libre']);
    $pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([$TOUR_HIST, $ENT_A, $CHAUF_A, $TT_HIST, 'Ancien nom libre', $hier, $hier . ' 07:00:00', $hier . ' 10:00:00']);
    $rRenHist = $post('tourneelibre.renommer', [
        'tournee_id' => $TOUR_HIST,
        'nom' => 'Renfort Vendredi',
    ], $disp);
    $nomTourHist = $pdo->query('SELECT tournee_type_nom FROM tournees WHERE id = ' . $pdo->quote($TOUR_HIST))->fetchColumn();
    $nomTtHist = $pdo->query('SELECT nom FROM tournees_types WHERE id = ' . $pdo->quote($TT_HIST))->fetchColumn();
    $check('renommer tournée historique : met à jour tournees.tournee_type_nom et tournees_types.nom', $rRenHist['status'] === 200 && $nomTourHist === 'Renfort Vendredi' && $nomTtHist === 'Renfort Vendredi', json_encode($rRenHist));

    // Refus 409 sur tournée type normale.
    $rRenNormale = $post('tourneelibre.renommer', [
        'tourtype_id' => $TT_EXISTANT,
        'nom' => 'Nouveau nom interdit',
    ], $disp);
    $check('renommer tournée type normale → 409', $rRenNormale['status'] === 409, 'HTTP ' . $rRenNormale['status']);

    // Refus 400 si nom vide ou > 60 caractères.
    $rRenVide = $post('tourneelibre.renommer', [
        'tourtype_id' => $TT_HIST,
        'nom' => '   ',
    ], $disp);
    $rRenLong = $post('tourneelibre.renommer', [
        'tourtype_id' => $TT_HIST,
        'nom' => str_repeat('a', 61),
    ], $disp);
    $check('renommer nom vide ou > 60 car. → 400', $rRenVide['status'] === 400 && $rRenLong['status'] === 400, json_encode([$rRenVide['status'], $rRenLong['status']]));
} catch (Throwable $e) {
    $failures++;
    echo 'Erreur : ' . $e->getMessage() . PHP_EOL;
}

echo PHP_EOL . $checks . ' contrôles, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures > 0 ? 1 : 0);
