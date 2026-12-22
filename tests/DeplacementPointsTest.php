<?php
declare(strict_types=1);

/**
 * V1.6 — Tests serveur du déplacement de points (Lot 2) :
 * - B1 : source terminée acceptée pour un point en échec ou non visité (refusée pour un livré)
 * - B2 : copie des lignes de préparation (avec id) lors du déplacement d'un point en échec
 * - B3 : échec replanifié vers B conservé quand A arrive à un autre arrêt (pas d'annulation au rejeu)
 * - B4 : depart tardif conserve un point ajouté par le chauffeur, écarte seulement les points retirés
 *
 * Base `prime_logistics_test`, serveur HTTP de test sur le port 8054.
 * Exécution : php tests/DeplacementPointsTest.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

const DP_PORT = 8054;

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

$testDb = 'prime_logistics_test';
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

$uuid = static fn (): string => sprintf(
    '%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x',
    random_int(0, 0xffff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xfff),
    random_int(0, 0xfff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xffff)
);

$ENT = $uuid();
$ADMIN = $uuid();
$CHAUF_A = $uuid();
$CHAUF_B = $uuid();
$TT_A = $uuid();
$TT_B = $uuid();
$LIEU_1 = $uuid();
$LIEU_2 = $uuid();
$LIEU_3 = $uuid();
$LIEU_EXTRA = $uuid();
$today = date('Y-m-d');

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT, 'Entreprise DP']);
$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$insUser->execute([$ADMIN, $ENT, 'Admin DP', 'admin.dp@test.fr', password_hash('SecretAdmin1', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$CHAUF_A, $ENT, 'Karim DP', 'karim.dp@test.fr', password_hash('SecretChauf1', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$CHAUF_B, $ENT, 'Sami DP', 'sami.dp@test.fr', password_hash('SecretChauf2', PASSWORD_DEFAULT), 'chauffeur']);

$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, numero, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insLieu->execute([$LIEU_1, $ENT, 'Magasin Un', 'M1', '10 Rue de la République, Lyon', 45.7640, 4.8357, 'magasin']);
$insLieu->execute([$LIEU_2, $ENT, 'Magasin Deux', 'M2', '20 Cours Lafayette, Lyon', 45.7630, 4.8550, 'magasin']);
$insLieu->execute([$LIEU_3, $ENT, 'Boutique Trois', 'B3', '30 Avenue Jean Jaurès, Lyon', 45.7450, 4.8420, 'boutique']);
$insLieu->execute([$LIEU_EXTRA, $ENT, 'Point Chauffeur', 'E1', '40 Rue Garibaldi, Lyon', 45.7510, 4.8510, 'boutique']);

$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TT_A, $ENT, 'Tournée A']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TT_B, $ENT, 'Tournée B']);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, 0), (?, ?, 1)')->execute([$TT_A, $LIEU_1, $TT_A, $LIEU_2]);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, 0)')->execute([$TT_B, $LIEU_3]);

$testConfig = sprintf(<<<'PHP'
<?php
return [
    'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:%d'], 'allow_test_tunnels' => false, 'public_url' => '', 'timezone' => 'Europe/Paris'],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'rate_limit' => ['auth' => ['login' => 200]],
    'db' => ['host' => %s, 'port' => %d, 'name' => %s, 'user' => %s, 'password' => %s],
];
PHP, DP_PORT, var_export((string) ($db['host'] ?? '127.0.0.1'), true), (int) ($db['port'] ?? 3306),
    var_export($testDb, true), var_export((string) ($db['user'] ?? 'root'), true), var_export((string) ($db['password'] ?? ''), true));
$testConfigPath = testConfigFile('deplacement-points', $testConfig);
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
});

$server = testServerStart(DP_PORT, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
$ready = testServerWait($server);
$check('serveur de test démarré', $ready);
if (!$ready) {
    exit(1);
}

$post = static function (string $action, array $body, ?array $session = null): array {
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . DP_PORT];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
    }
    $ch = curl_init('http://127.0.0.1:' . DP_PORT . '/api/?action=' . $action);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 30,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_PROXY => '',
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : [], 'raw' => (string) $raw];
};

$login = static function (string $email, string $password): array {
    $ch = curl_init('http://127.0.0.1:' . DP_PORT . '/api/?action=auth.login');
    $cookie = null;
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_PROXY => '',
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . DP_PORT],
        CURLOPT_HEADERFUNCTION => static function ($ch, $line) use (&$cookie): int {
            if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($line), $m) === 1) {
                $cookie = $m[1];
            }

            return strlen($line);
        },
    ]);
    $raw = curl_exec($ch);
    curl_close($ch);
    $body = is_string($raw) ? json_decode($raw, true) : [];

    return ['cookie' => (string) $cookie, 'csrf' => (string) ($body['data']['csrf'] ?? '')];
};

$sAdmin = $login('admin.dp@test.fr', 'SecretAdmin1');
$sChaufA = $login('karim.dp@test.fr', 'SecretChauf1');

// ---- B1 + B2 : Source terminée avec échec + préparation avec lignes ----
$affTerm = $uuid();
$tourTerm = $uuid();
$arretEchec = $uuid();
$arretFait = $uuid();
$affCible1 = $uuid();
$prepId = $uuid();
$lignePrepId = $uuid();

$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'terminee')")
    ->execute([$affTerm, $ENT, $today, $CHAUF_A, $TT_A]);
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle, statut) VALUES (?, ?, ?, ?, ?, 'Tournée A', ?, ?, ?, 'terminee')")
    ->execute([$tourTerm, $ENT, $CHAUF_A, $affTerm, $TT_A, $today, "$today 06:00:00", "$today 10:00:00"]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut, motif_echec) VALUES (?, ?, ?, ?, 0, 'Magasin Un', '10 Rue', 'echec', 'Fermé')")
    ->execute([$arretEchec, $ENT, $tourTerm, $LIEU_1]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut) VALUES (?, ?, ?, ?, 1, 'Magasin Deux', '20 Cours', 'fait')")
    ->execute([$arretFait, $ENT, $tourTerm, $LIEU_2]);
$pdo->prepare("INSERT INTO preparations (id, entreprise_id, tournee_id, affectation_id, lieu_id, date, statut, cagettes) VALUES (?, ?, ?, ?, ?, ?, 'prepare', 4)")
    ->execute([$prepId, $ENT, $tourTerm, $affTerm, $LIEU_1, $today]);
$pdo->prepare("INSERT INTO preparation_lignes (id, preparation_id, libelle, quantite, position) VALUES (?, ?, 'Carton lait', 4, 0)")
    ->execute([$lignePrepId, $prepId]);

$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue')")
    ->execute([$affCible1, $ENT, $today, $CHAUF_B, $TT_B]);

$rB1 = $post('points.deplacer', [
    'operation_id' => $uuid(),
    'lieu_ids' => [$LIEU_1],
    'source' => ['affectation_id' => $affTerm],
    'cible' => ['affectation_id' => $affCible1],
    'portee' => 'jour',
], $sAdmin);
$check('B1+B2. source terminée : échec replanifié avec préparation et lignes → 200', $rB1['status'] === 200, 'HTTP ' . $rB1['status'] . ' ' . $rB1['raw']);

$nbLignesCopie = (int) $pdo->query(
    "SELECT COUNT(*) FROM preparation_lignes pl JOIN preparations p ON p.id = pl.preparation_id WHERE p.affectation_id = '{$affCible1}' AND p.lieu_id = '{$LIEU_1}'"
)->fetchColumn();
$check('B2. lignes de préparation copiées vers la cible', $nbLignesCopie === 1, 'lignes=' . $nbLignesCopie);

$rB1Livre = $post('points.deplacer', [
    'operation_id' => $uuid(),
    'lieu_ids' => [$LIEU_2],
    'source' => ['affectation_id' => $affTerm],
    'cible' => ['affectation_id' => $affCible1],
    'portee' => 'jour',
], $sAdmin);
$check('B1. source terminée : point livré refusé → 409 POINT_LIVRE', $rB1Livre['status'] === 409 && ($rB1Livre['body']['error']['code'] ?? '') === 'POINT_LIVRE', 'HTTP ' . $rB1Livre['status'] . ' ' . $rB1Livre['raw']);

// ---- B3 : Échec replanifié vers B, puis nouvelle arrivée dans A ne doit PAS annuler B ----
$affB3A = $uuid();
$affB3B = $uuid();
$tourB3A = $uuid();
$tourB3B = $uuid();
$arretB3Echec = $uuid();
$arretB3Suiv = $uuid();
$demain = date('Y-m-d', strtotime('+1 day'));

$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'en_cours')")->execute([$affB3A, $ENT, $demain, $CHAUF_A, $TT_A]);
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'en_cours')")->execute([$affB3B, $ENT, $demain, $CHAUF_B, $TT_B]);
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, statut) VALUES (?, ?, ?, ?, ?, 'Tournée A', ?, ?, 'en_cours')")->execute([$tourB3A, $ENT, $CHAUF_A, $affB3A, $TT_A, $demain, "$demain 06:00:00"]);
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, statut) VALUES (?, ?, ?, ?, ?, 'Tournée B', ?, ?, 'en_cours')")->execute([$tourB3B, $ENT, $CHAUF_B, $affB3B, $TT_B, $demain, "$demain 06:00:00"]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut) VALUES (?, ?, ?, ?, 0, 'Magasin Un', '10 Rue', 'prevu')")->execute([$arretB3Echec, $ENT, $tourB3A, $LIEU_1]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut) VALUES (?, ?, ?, ?, 1, 'Magasin Deux', '20 Cours', 'prevu')")->execute([$arretB3Suiv, $ENT, $tourB3A, $LIEU_2]);

// Chauffeur A marque un échec sur arretB3Echec via tours.sync
$rSyncEchec = $post('tours.sync', ['events' => [[
    'id' => $uuid(), 'type' => 'echec', 'tourId' => $tourB3A, 'stopId' => $arretB3Echec,
    'at' => "{$demain}T06:30:00+01:00", 'data' => ['motif' => 'Client absent'],
]]], $sChaufA);
$check('B3. prérequis échec synchronisé', $rSyncEchec['status'] === 200);

// Bureau replanifie l'échec vers B
$rB3Move = $post('points.deplacer', [
    'operation_id' => $uuid(),
    'lieu_ids' => [$LIEU_1],
    'source' => ['affectation_id' => $affB3A],
    'cible' => ['affectation_id' => $affB3B],
    'portee' => 'jour',
], $sAdmin);
$check('B3. échec replanifié vers B → 200', $rB3Move['status'] === 200, 'HTTP ' . $rB3Move['status'] . ' ' . $rB3Move['raw']);

// Chauffeur A arrive à l'arrêt suivant (ce qui déclenche rejouer() dans SyncService)
$rSyncArr = $post('tours.sync', ['events' => [[
    'id' => $uuid(), 'type' => 'arrivee', 'tourId' => $tourB3A, 'stopId' => $arretB3Suiv,
    'at' => "{$demain}T07:00:00+01:00", 'data' => ['place' => ['id' => $LIEU_2, 'nom' => 'Magasin Deux', 'adresse' => '20 Cours']],
]]], $sChaufA);
$check('B3. arrivée arrêt suivant synchronisée', $rSyncArr['status'] === 200);

$encoreDansB = (int) $pdo->query("SELECT COUNT(*) FROM arrets WHERE tournee_id = '{$tourB3B}' AND lieu_id = '{$LIEU_1}'")->fetchColumn();
$check('B3. le point replanifié reste dans la tournée B après arrivée suivante dans A', $encoreDansB === 1, 'dans_B=' . $encoreDansB);

// ---- B4 : depart tardif conserve un point ajouté par le chauffeur, écarte seulement les points retirés ----
$apresDemain = date('Y-m-d', strtotime('+2 days'));
$affB4A = $uuid();
$affB4B = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue')")->execute([$affB4A, $ENT, $apresDemain, $CHAUF_A, $TT_A]);
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue')")->execute([$affB4B, $ENT, $apresDemain, $CHAUF_B, $TT_B]);

// Bureau retire LIEU_1 de affB4A vers affB4B avant le départ
$rB4Move = $post('points.deplacer', [
    'operation_id' => $uuid(),
    'lieu_ids' => [$LIEU_1],
    'source' => ['affectation_id' => $affB4A],
    'cible' => ['affectation_id' => $affB4B],
    'portee' => 'jour',
], $sAdmin);
$check('B4. prérequis LIEU_1 retiré avant départ', $rB4Move['status'] === 200);

// Chauffeur A démarre avec une vieille liste (LIEU_1, LIEU_2) + LIEU_EXTRA ajouté par lui-même
$tourB4 = $uuid();
$rB4Dep = $post('tours.sync', ['events' => [[
    'id' => $uuid(), 'type' => 'depart', 'tourId' => $tourB4,
    'at' => "{$apresDemain}T06:00:00+01:00",
    'data' => [
        'affectationId' => $affB4A,
        'stops' => [
            ['stopId' => $uuid(), 'position' => 0, 'place' => ['id' => $LIEU_1, 'nom' => 'Magasin Un', 'adresse' => '10 Rue']],
            ['stopId' => $uuid(), 'position' => 1, 'place' => ['id' => $LIEU_2, 'nom' => 'Magasin Deux', 'adresse' => '20 Cours']],
            ['stopId' => $uuid(), 'position' => 2, 'place' => ['id' => $LIEU_EXTRA, 'nom' => 'Point Chauffeur', 'adresse' => '40 Rue']],
        ],
    ],
]]], $sChaufA);
$check('B4. depart synchronisé', $rB4Dep['status'] === 200);

$lieuxTourB4 = $pdo->query("SELECT lieu_id FROM arrets WHERE tournee_id = '{$tourB4}'")->fetchAll(PDO::FETCH_COLUMN);
$check('B4. LIEU_1 retiré avant départ est écarté', !in_array($LIEU_1, $lieuxTourB4, true));
$check('B4. LIEU_2 conservé', in_array($LIEU_2, $lieuxTourB4, true));
$check('B4. LIEU_EXTRA ajouté par le chauffeur est conservé', in_array($LIEU_EXTRA, $lieuxTourB4, true), 'lieux=' . implode(',', $lieuxTourB4));

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
