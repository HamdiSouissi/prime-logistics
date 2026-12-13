<?php
declare(strict_types=1);

/**
 * Tests serveur V1.3.x — suppression d'éléments de l'Historique
 * (historique.supprimer + service SuppressionHistoriqueService).
 *
 * Exécution : php tests/HistoriqueSuppressionTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Services\StatutTourneeService;

const APP_PORT = 8036;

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
        'allowed_origins' => ['http://127.0.0.1:8036'],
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
        'historique' => ['tournees' => 200, 'detail' => 100, 'supprimer' => 100],
        'planning' => ['week' => 100],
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
$L1 = 'dddd1111-1111-4111-8111-111111111111';
$L2 = 'dddd1111-1111-4111-8111-222222222222';
$TT_NORM = 'ffff1111-1111-4111-8111-111111111111';
$TT_VERROU = 'ffff2222-2222-4222-8222-222222222222';
$TT_LIBRE = 'ffff3333-3333-4333-8333-333333333333';
$TT_MIX = 'ffff4444-4444-4444-8444-444444444444';
$TT_B = 'ffff5555-5555-4555-8555-555555555555';
$AFF_FINIE = 'eeee0001-0000-4000-8000-000000000001';
$AFF_ENCOURS = 'eeee0002-0000-4000-8000-000000000002';
$AFF_NONFAITE = 'eeee0003-0000-4000-8000-000000000003';
$AFF_PASSEE = 'eeee0004-0000-4000-8000-000000000004';
$AFF_LIBRE = 'eeee0005-0000-4000-8000-000000000005';
$AFF_MIX = 'eeee0006-0000-4000-8000-000000000006';
$AFF_MIX2 = 'eeee0007-0000-4000-8000-000000000007';
$T_FINIE = 'cccc0001-0000-4000-8000-000000000001';
$T_ENCOURS = 'cccc0002-0000-4000-8000-000000000002';
$T_PASSEE = 'cccc0004-0000-4000-8000-000000000004';
$T_LIBRE = 'cccc0005-0000-4000-8000-000000000005';
$T_MIX = 'cccc0006-0000-4000-8000-000000000006';
$T_B = 'cccc0009-0000-4000-8000-000000000009';

$aujourdhui = date('Y-m-d');
$hier = date('Y-m-d', strtotime('-1 day'));

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_A, 'Entreprise A']);
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_B, 'Entreprise B']);
$insUser = $pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
);
$insUser->execute([$ADMIN_A, $ENT_A, 'Admin A', 'admin.a@test.fr', password_hash('MotDePasseAdminA', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$DISP_A, $ENT_A, 'Disp A', 'disp.a@test.fr', password_hash('MotDePasseDispA', PASSWORD_DEFAULT), 'dispatcher']);
$insUser->execute([$CHAUF_A, $ENT_A, 'Karim Benali', 'chauf.a@test.fr', password_hash('MotDePasseChaufA', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$ADMIN_B, $ENT_B, 'Admin B', 'admin.b@test.fr', password_hash('MotDePasseAdminB', PASSWORD_DEFAULT), 'admin']);

$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?)');
$insLieu->execute([$L1, $ENT_A, 'Franprix Gambetta', '10 Rue Victor Hugo, 69002 Lyon', 45.7520, 4.8280, 'magasin']);
$insLieu->execute([$L2, $ENT_A, 'Monop Bellecour', '25 Avenue Jean Jaurès, 69007 Lyon', 45.7440, 4.8390, 'magasin']);

$insType = $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, ?)');
$insType->execute([$TT_NORM, $ENT_A, 'Tournée Normale', 0]);
$insType->execute([$TT_VERROU, $ENT_A, 'Tournée Verrou', 0]);
$insType->execute([$TT_LIBRE, $ENT_A, 'Libre Ponctuelle', 1]);
$insType->execute([$TT_MIX, $ENT_A, 'Tournée Mix', 0]);
$insType->execute([$TT_B, $ENT_B, 'Tournée B', 0]);
$insTtl = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position, archive) VALUES (?, ?, ?, 0)');
$insTtl->execute([$TT_NORM, $L1, 0]);
$insTtl->execute([$TT_VERROU, $L1, 0]);
$insTtl->execute([$TT_VERROU, $L2, 1]);
$insTtl->execute([$TT_LIBRE, $L1, 0]);
$insTtl->execute([$TT_MIX, $L1, 0]);

$insAff = $pdo->prepare(
    'INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu, statut)
     VALUES (?, ?, ?, ?, ?, ?, ?)'
);
$insAff->execute([$AFF_FINIE, $ENT_A, $hier, $TT_VERROU, $CHAUF_A, '05:30:00', 'terminee']);
$insAff->execute([$AFF_ENCOURS, $ENT_A, $aujourdhui, $TT_NORM, $CHAUF_A, '05:30:00', 'en_cours']);
$insAff->execute([$AFF_NONFAITE, $ENT_A, $hier, $TT_NORM, $CHAUF_A, '05:30:00', 'non_faite']);
$insAff->execute([$AFF_PASSEE, $ENT_A, $hier, $TT_NORM, $CHAUF_A, '05:30:00', 'prevue']);
$insAff->execute([$AFF_LIBRE, $ENT_A, $aujourdhui, $TT_LIBRE, $CHAUF_A, '05:30:00', 'terminee']);
$insAff->execute([$AFF_MIX, $ENT_A, $aujourdhui, $TT_MIX, $CHAUF_A, '05:30:00', 'en_cours']);
$insAff->execute([$AFF_MIX2, $ENT_A, $hier, $TT_NORM, $CHAUF_A, '05:30:00', 'non_faite']);

$insTour = $pdo->prepare(
    'INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, date, depart_reel, fin_reelle, statut)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
$insTour->execute([$T_FINIE, $ENT_A, $CHAUF_A, $AFF_FINIE, $TT_VERROU, $hier, $hier . ' 06:00:00', $hier . ' 09:00:00', 'terminee']);
$insTour->execute([$T_ENCOURS, $ENT_A, $CHAUF_A, $AFF_ENCOURS, $TT_NORM, $aujourdhui, $aujourdhui . ' 06:00:00', null, 'en_cours']);
$insTour->execute([$T_PASSEE, $ENT_A, $CHAUF_A, $AFF_PASSEE, $TT_NORM, $hier, $hier . ' 06:00:00', null, 'en_cours']);
$insTour->execute([$T_LIBRE, $ENT_A, $CHAUF_A, $AFF_LIBRE, $TT_LIBRE, $aujourdhui, $aujourdhui . ' 06:00:00', $aujourdhui . ' 08:00:00', 'terminee']);
$insTour->execute([$T_MIX, $ENT_A, $CHAUF_A, $AFF_MIX, $TT_MIX, $aujourdhui, $aujourdhui . ' 06:00:00', null, 'en_cours']);
$insTour->execute([$T_B, $ENT_B, null, null, $TT_B, $hier, $hier . ' 06:00:00', $hier . ' 09:00:00', 'terminee']);

$insArret = $pdo->prepare(
    'INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, statut) VALUES (?, ?, ?, ?, ?, ?)'
);
$insArret->execute(['aaaa0001-0000-4000-8000-000000000001', $ENT_A, $T_FINIE, $L1, 0, 'fait']);
$insArret->execute(['aaaa0001-0000-4000-8000-000000000002', $ENT_A, $T_FINIE, $L2, 1, 'echec']);
$insArret->execute(['aaaa0001-0000-4000-8000-000000000003', $ENT_A, $T_ENCOURS, $L1, 0, 'fait']);

$pdo->prepare(
    'INSERT INTO pauses (id, entreprise_id, tournee_id, motif, debut, fin)
     VALUES (?, ?, ?, ?, ?, ?)'
)->execute(['bbbb0001-0000-4000-8000-000000000001', $ENT_A, $T_FINIE, 'dejeuner', $hier . ' 12:00:00', $hier . ' 12:30:00']);

$insEvt = $pdo->prepare(
    'INSERT INTO evenements (id, entreprise_id, utilisateur_id, tournee_id, type, heure_telephone)
     VALUES (?, ?, ?, ?, ?, ?)'
);
$insEvt->execute(['eeee0000-0000-4000-8000-0000000000e1', $ENT_A, $CHAUF_A, $T_FINIE, 'fin_tournee', $hier . ' 09:00:00']);
$insEvt->execute(['eeee0000-0000-4000-8000-0000000000e2', $ENT_A, $CHAUF_A, $T_ENCOURS, 'depart', $aujourdhui . ' 06:00:00']);

$insNotif = $pdo->prepare(
    'INSERT INTO notifications (id, entreprise_id, user_id, type, affectation_id, date_tournee, message)
     VALUES (?, ?, ?, ?, ?, ?, ?)'
);
$insNotif->execute(['99990001-0000-4000-8000-000000000001', $ENT_A, $CHAUF_A, 'planifiee', $AFF_FINIE, $hier, 'Ancienne notification']);

$testConfigPath = testConfigFile('historique_suppression', $testConfig);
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

    $idsHistorique = static function () use ($post, $disp): array {
        $r = $post('historique.tournees', ['periode' => '7j'], $disp);

        return array_map(static fn (array $l): string => (string) $l['id'], $r['body']['data']['lignes'] ?? []);
    };
    $compte = static function (string $sql, array $params) use ($pdo): int {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);

        return (int) $stmt->fetchColumn();
    };

    // --- Validation de l'entrée.
    $r = $post('historique.supprimer', ['elements' => []], $disp);
    $check('elements vide → 422', $r['status'] === 422, 'HTTP ' . $r['status']);
    $r = $post('historique.supprimer', ['elements' => array_fill(0, 201, ['type' => 'tournee', 'id' => $T_FINIE])], $disp);
    $check('plus de 200 éléments → 422', $r['status'] === 422, 'HTTP ' . $r['status']);
    $r = $post('historique.supprimer', ['elements' => [['type' => 'inconnu', 'id' => $T_FINIE]]], $disp);
    $check('type inconnu → 422', $r['status'] === 422, 'HTTP ' . $r['status']);

    // --- 1. Une tournée PASSÉE supprimée ne revient pas en « Non faite ».
    $r = $post('historique.supprimer', ['elements' => [['type' => 'tournee', 'id' => $T_PASSEE]]], $disp);
    $check('supprimer une tournée passée → 200 et 1 supprimée', $r['status'] === 200 && ($r['body']['data']['supprimees'] ?? 0) === 1, json_encode($r['body']));
    $check('tournée passée : affectation supprimée avec la tournée', $compte('SELECT COUNT(*) FROM affectations WHERE id = ?', [$AFF_PASSEE]) === 0);
    (new StatutTourneeService($pdo, $ENT_A))->cloturerPassees(StatutTourneeService::aujourdhuiParis());
    (new AffectationsRepository($pdo, $ENT_A))->marquerNonFaites($aujourdhui);
    $ids = $idsHistorique();
    $check('après clôture, la tournée supprimée ne réapparaît pas en « Non faite »', !in_array($AFF_PASSEE, $ids, true) && !in_array($T_PASSEE, $ids, true), json_encode($ids));

    // --- 2. Tournée TERMINÉE : dépendances et affectation supprimées, aucune notification.
    $r = $post('historique.supprimer', ['elements' => [['type' => 'tournee', 'id' => $T_FINIE]]], $disp);
    $check('supprimer une tournée terminée → 200', $r['status'] === 200 && ($r['body']['data']['supprimees'] ?? 0) === 1, json_encode($r['body']));
    $check('tournée terminée : aucune notification chauffeur', ($r['body']['data']['chauffeurs_prevenus'] ?? -1) === 0, json_encode($r['body']['data'] ?? []));
    $check('tournée terminée : arrêts et pauses supprimés', $compte('SELECT COUNT(*) FROM arrets WHERE tournee_id = ?', [$T_FINIE]) === 0
        && $compte('SELECT COUNT(*) FROM pauses WHERE tournee_id = ?', [$T_FINIE]) === 0);
    $check('tournée terminée : événements supprimés', $compte('SELECT COUNT(*) FROM evenements WHERE tournee_id = ?', [$T_FINIE]) === 0);
    $check('tournée terminée : affectation et ses notifications supprimées', $compte('SELECT COUNT(*) FROM affectations WHERE id = ?', [$AFF_FINIE]) === 0
        && $compte('SELECT COUNT(*) FROM notifications WHERE affectation_id = ?', [$AFF_FINIE]) === 0);
    $check('tournée terminée absente de historique.tournees', !in_array($T_FINIE, $idsHistorique(), true));
    $check('tournée type NORMALE jamais supprimée', $compte('SELECT COUNT(*) FROM tournees_types WHERE id = ?', [$TT_VERROU]) === 1);

    // --- 3. Tournée EN COURS du jour : notification « supprimée » créée après le commit.
    $notifsAvant = $compte("SELECT COUNT(*) FROM notifications WHERE user_id = ? AND type = 'supprimee'", [$CHAUF_A]);
    $r = $post('historique.supprimer', ['elements' => [['type' => 'tournee', 'id' => $T_ENCOURS]]], $disp);
    $notifsApres = $compte("SELECT COUNT(*) FROM notifications WHERE user_id = ? AND type = 'supprimee'", [$CHAUF_A]);
    $check('supprimer une tournée en cours → 200 et chauffeur prévenu', $r['status'] === 200
        && ($r['body']['data']['supprimees'] ?? 0) === 1 && ($r['body']['data']['chauffeurs_prevenus'] ?? 0) === 1, json_encode($r['body']));
    $check('tournée en cours : notification « supprimée » créée', $notifsApres === $notifsAvant + 1);
    $notif = $pdo->query("SELECT date_tournee, message FROM notifications WHERE user_id = '$CHAUF_A' AND type = 'supprimee' ORDER BY cree_le DESC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
    $check('notification : date du jour et nom de la tournée', ($notif['date_tournee'] ?? '') === $aujourdhui && str_contains((string) ($notif['message'] ?? ''), 'Tournée Normale'), json_encode($notif));
    $check('tournée en cours : affectation supprimée', $compte('SELECT COUNT(*) FROM affectations WHERE id = ?', [$AFF_ENCOURS]) === 0);

    // --- 4. Affectation « Non faite » sans tournée.
    $check('affectation non faite présente avant suppression', in_array($AFF_NONFAITE, $idsHistorique(), true));
    $r = $post('historique.supprimer', ['elements' => [['type' => 'affectation', 'id' => $AFF_NONFAITE]]], $disp);
    $check('supprimer une affectation non faite → 200', $r['status'] === 200 && ($r['body']['data']['supprimees'] ?? 0) === 1, json_encode($r['body']));
    $check('affectation non faite absente de l\'historique', !in_array($AFF_NONFAITE, $idsHistorique(), true));

    // --- 5. Tournée libre : la tournée type ponctuelle part quand plus rien ne la référence.
    $r = $post('historique.supprimer', ['elements' => [['type' => 'tournee', 'id' => $T_LIBRE]]], $disp);
    $check('supprimer une tournée libre → 200', $r['status'] === 200 && ($r['body']['data']['supprimees'] ?? 0) === 1, json_encode($r['body']));
    $check('tournée libre : tournée type ponctuelle supprimée', $compte('SELECT COUNT(*) FROM tournees_types WHERE id = ?', [$TT_LIBRE]) === 0);
    $check('tournée type normale toujours présente', $compte('SELECT COUNT(*) FROM tournees_types WHERE id = ?', [$TT_NORM]) === 1);

    // --- 6. Lot mixte de 3 éléments dont 1 id inconnu.
    $r = $post('historique.supprimer', ['elements' => [
        ['type' => 'tournee', 'id' => $T_MIX],
        ['type' => 'affectation', 'id' => $AFF_MIX2],
        ['type' => 'tournee', 'id' => 'cccc9999-9999-4999-8999-999999999999'],
    ]], $disp);
    $check('lot mixte : 2 supprimées, 1 introuvable', $r['status'] === 200
        && ($r['body']['data']['supprimees'] ?? 0) === 2 && ($r['body']['data']['introuvables'] ?? 0) === 1, json_encode($r['body']));
    $check('lot mixte : tournée et affectation bien supprimées', $compte('SELECT COUNT(*) FROM tournees WHERE id = ?', [$T_MIX]) === 0
        && $compte('SELECT COUNT(*) FROM affectations WHERE id = ?', [$AFF_MIX2]) === 0);

    // --- 7. Isolation : une tournée d'une autre entreprise est introuvable.
    $r = $post('historique.supprimer', ['elements' => [['type' => 'tournee', 'id' => $T_B]]], $admin);
    $check('tournée d\'une autre entreprise → introuvable et intacte', $r['status'] === 200
        && ($r['body']['data']['supprimees'] ?? -1) === 0 && ($r['body']['data']['introuvables'] ?? -1) === 1
        && $compte('SELECT COUNT(*) FROM tournees WHERE id = ?', [$T_B]) === 1, json_encode($r['body']));

    // --- 8. Compatibilité : tourneelibre.supprimer passe aussi par le service.
    $TT_L2 = 'ffff6666-6666-4666-8666-666666666666';
    $T_L2 = 'cccc0007-0000-4000-8000-000000000007';
    $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 1)')->execute([$TT_L2, $ENT_A, 'Libre Compat']);
    $pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, date, statut) VALUES (?, ?, ?, ?, ?, ?)')
        ->execute([$T_L2, $ENT_A, $CHAUF_A, $TT_L2, $hier, 'planifiee']);
    $r = $post('tourneelibre.supprimer', ['tournee_id' => $T_L2], $disp);
    $check('tourneelibre.supprimer sans restriction de statut → 200', $r['status'] === 200 && !empty($r['body']['data']['removed']), json_encode($r['body']));
    $r = $post('tourneelibre.supprimer', ['tournee_id' => $T_L2], $disp);
    $check('tourneelibre.supprimer d\'un id déjà supprimé → 404', $r['status'] === 404, 'HTTP ' . $r['status']);

    // --- 9. Correctif v132 : la synchronisation du chauffeur ne recrée JAMAIS une tournée supprimée.
    // ($T_ENCOURS et $AFF_ENCOURS ont été supprimés au point 3.)
    $check('mémoire : tournée supprimée inscrite dans elements_supprimes', $compte(
        "SELECT COUNT(*) FROM elements_supprimes WHERE entreprise_id = ? AND type = 'tournee' AND element_id = ?",
        [$ENT_A, $T_ENCOURS]
    ) === 1);
    $check('mémoire : affectation supprimée inscrite dans elements_supprimes', $compte(
        "SELECT COUNT(*) FROM elements_supprimes WHERE entreprise_id = ? AND type = 'affectation' AND element_id = ?",
        [$ENT_A, $AFF_ENCOURS]
    ) === 1);
    $uuid = static fn (): string => sprintf('%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x',
        random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xfff),
        random_int(0, 0xfff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff));
    $resultatSync = static function (array $r): array {
        return is_array($r['body']['data']['results'][0] ?? null) ? $r['body']['data']['results'][0] : [];
    };

    // 9a. Événement neuf (nouvel UUID) portant le tourId supprimé → refusé, rien d'écrit.
    $EV1 = $uuid();
    $r = $post('tours.sync', ['events' => [[
        'id' => $EV1, 'type' => 'arrivee', 'tourId' => $T_ENCOURS, 'stopId' => 'stop-1',
        'at' => gmdate('Y-m-d\TH:i:s\Z'), 'data' => ['affectationId' => $AFF_ENCOURS],
    ]]], $chauf);
    $res = $resultatSync($r);
    $check('synchro tournée supprimée → refuse + motif TOUR_NOT_FOUND', ($res['status'] ?? '') === 'refuse'
        && ($res['motif'] ?? '') === 'TOUR_NOT_FOUND', json_encode($r['body']));
    $check('synchro tournée supprimée : aucune tournée recréée', $compte('SELECT COUNT(*) FROM tournees WHERE id = ?', [$T_ENCOURS]) === 0);
    $check('synchro tournée supprimée : aucun événement enregistré', $compte('SELECT COUNT(*) FROM evenements WHERE id = ?', [$EV1]) === 0);

    // 9b. tourId neuf mais affectation supprimée (data.affectationId) → refusé aussi.
    $T_NEUVE = $uuid();
    $EV2 = $uuid();
    $r = $post('tours.sync', ['events' => [[
        'id' => $EV2, 'type' => 'depart', 'tourId' => $T_NEUVE,
        'at' => gmdate('Y-m-d\TH:i:s\Z'), 'data' => ['affectationId' => $AFF_ENCOURS],
    ]]], $chauf);
    $res = $resultatSync($r);
    $check('synchro affectation supprimée → refuse + motif TOUR_NOT_FOUND', ($res['status'] ?? '') === 'refuse'
        && ($res['motif'] ?? '') === 'TOUR_NOT_FOUND', json_encode($r['body']));
    $check('synchro affectation supprimée : aucune tournée créée', $compte('SELECT COUNT(*) FROM tournees WHERE id = ?', [$T_NEUVE]) === 0
        && $compte('SELECT COUNT(*) FROM evenements WHERE id = ?', [$EV2]) === 0);

    // 9c. Une tournée jamais supprimée est toujours créée normalement (jour sans affectation).
    $T_SAINE = $uuid();
    $r = $post('tours.sync', ['events' => [[
        'id' => $uuid(), 'type' => 'depart', 'tourId' => $T_SAINE,
        'at' => gmdate('Y-m-d\T06:00:00\Z', strtotime('+2 days')), 'data' => [],
    ]]], $chauf);
    $res = $resultatSync($r);
    $check('synchro tournée jamais supprimée → recu et tournée créée', ($res['status'] ?? '') === 'recu'
        && $compte('SELECT COUNT(*) FROM tournees WHERE id = ?', [$T_SAINE]) === 1, json_encode($r['body']));

    // 9d. Rien ne réapparaît dans l'Historique.
    $ids = $idsHistorique();
    $check('après synchro, la tournée supprimée reste absente de l\'Historique', !in_array($T_ENCOURS, $ids, true)
        && !in_array($T_NEUVE, $ids, true), json_encode($ids));
} catch (Throwable $e) {
    $failures++;
    echo 'Erreur : ' . $e->getMessage() . PHP_EOL;
}

echo PHP_EOL . $checks . ' contrôles, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures > 0 ? 1 : 0);
