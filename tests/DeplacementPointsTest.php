<?php
declare(strict_types=1);

/**
 * V1.6 — Suite serveur complète du déplacement de points (Lot 2, scénarios 1 à 15 + migrations).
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
// Idempotence des migrations 023 et 024 : relancées une deuxième fois sans erreur.
$migIdempOk = true;
try {
    $pdo->exec((string) file_get_contents(__DIR__ . '/../database/migrations/023_deplacement_points.sql'));
    $pdo->exec((string) file_get_contents(__DIR__ . '/../database/migrations/024_lettre_de_voiture.sql'));
} catch (Throwable $e) {
    $migIdempOk = false;
}
$check('0. migrations 023 et 024 idempotentes (relancées 2 fois)', $migIdempOk);

$uuid = static fn (): string => sprintf(
    '%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x',
    random_int(0, 0xffff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xfff),
    random_int(0, 0xfff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xffff)
);

$ENT = $uuid();
$ENT2 = $uuid();
$ADMIN = $uuid();
$DISP = $uuid();
$PREP = $uuid();
$CHAUF_A = $uuid();
$CHAUF_B = $uuid();
$CHAUF_C = $uuid();
$ADMIN2 = $uuid();
$TT_A = $uuid();
$TT_B = $uuid();
$TT_C = $uuid();
$TT_LIBRE = $uuid();
$LIEU_1 = $uuid();
$LIEU_2 = $uuid();
$LIEU_3 = $uuid();
$LIEU_4 = $uuid();
$LIEU_EXTRA = $uuid();
$today = date('Y-m-d');
$demain = date('Y-m-d', strtotime('+1 day'));
$j2 = date('Y-m-d', strtotime('+2 days'));
$j3 = date('Y-m-d', strtotime('+3 days'));
$j4 = date('Y-m-d', strtotime('+4 days'));
$j5 = date('Y-m-d', strtotime('+5 days'));

$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?), (?, ?)')->execute([$ENT, 'Entreprise DP', $ENT2, 'Autre Ent']);
$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$insUser->execute([$ADMIN, $ENT, 'Admin DP', 'admin.dp@test.fr', password_hash('SecretAdmin1', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$DISP, $ENT, 'Disp DP', 'disp.dp@test.fr', password_hash('SecretDisp1', PASSWORD_DEFAULT), 'dispatcher']);
$insUser->execute([$PREP, $ENT, 'Prep DP', 'prep.dp@test.fr', password_hash('SecretPrep1', PASSWORD_DEFAULT), 'preparateur']);
$insUser->execute([$CHAUF_A, $ENT, 'Karim DP', 'karim.dp@test.fr', password_hash('SecretChauf1', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$CHAUF_B, $ENT, 'Sami DP', 'sami.dp@test.fr', password_hash('SecretChauf2', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$CHAUF_C, $ENT, 'Nabil DP', 'nabil.dp@test.fr', password_hash('SecretChauf3', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$ADMIN2, $ENT2, 'Admin Autre', 'admin2.dp@test.fr', password_hash('SecretAdmin2', PASSWORD_DEFAULT), 'admin']);

$insLieu = $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, numero, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
$insLieu->execute([$LIEU_1, $ENT, 'Magasin Un', 'M1', '10 Rue de la République, Lyon', 45.7640, 4.8357, 'magasin']);
$insLieu->execute([$LIEU_2, $ENT, 'Magasin Deux', 'M2', '20 Cours Lafayette, Lyon', 45.7630, 4.8550, 'magasin']);
$insLieu->execute([$LIEU_3, $ENT, 'Boutique Trois', 'B3', '30 Avenue Jean Jaurès, Lyon', 45.7450, 4.8420, 'boutique']);
$insLieu->execute([$LIEU_4, $ENT, 'Boutique Quatre', 'B4', '45 Rue Pasteur, Lyon', 45.7490, 4.8410, 'boutique']);
$insLieu->execute([$LIEU_EXTRA, $ENT, 'Point Chauffeur', 'E1', '40 Rue Garibaldi, Lyon', 45.7510, 4.8510, 'boutique']);

$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, ?, 0), (?, ?, ?, 0), (?, ?, ?, 0), (?, ?, ?, 1)')
    ->execute([$TT_A, $ENT, 'Tournée A', $TT_B, $ENT, 'Tournée B', $TT_C, $ENT, 'Tournée C', $TT_LIBRE, $ENT, 'Tournée Libre']);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, 0), (?, ?, 1), (?, ?, 2)')->execute([$TT_A, $LIEU_1, $TT_A, $LIEU_2, $TT_A, $LIEU_4]);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, 0)')->execute([$TT_B, $LIEU_3]);
$pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, 0)')->execute([$TT_LIBRE, $LIEU_1]);

// Configuration avec OSRM sur un port fermé (127.0.0.1:5059) pour vérifier le repli propre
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
$server2 = testServerStart(DP_PORT + 100, ['-t', 'public'], ['PRIME_LOGISTICS_CONFIG' => $testConfigPath], dirname(__DIR__));
$ready = testServerWait($server) && testServerWait($server2);
$check('2 serveurs PHP de test démarrés (vraie concurrence Windows)', $ready);
if (!$ready) {
    exit(1);
}

$post = static function (string $action, array $body, ?array $session = null, bool $avecCsrf = true): array {
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . DP_PORT];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        if ($avecCsrf) {
            $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
        }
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
$code = static fn (array $r): string => (string) ($r['body']['error']['code'] ?? '');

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
$sDisp = $login('disp.dp@test.fr', 'SecretDisp1');
$sPrep = $login('prep.dp@test.fr', 'SecretPrep1');
$sChaufA = $login('karim.dp@test.fr', 'SecretChauf1');
$sChaufB = $login('sami.dp@test.fr', 'SecretChauf2');
$sAdmin2 = $login('admin2.dp@test.fr', 'SecretAdmin2');

// ==== 1 + 2 + 3 + 4 + 7 : Tableau 2.1, operation_id rejoué, A->B->A, portée jour/toujours, OSRM en panne ====
$aff1A = $uuid();
$aff1B = $uuid();
$aff1Libre = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue'), (?, ?, ?, ?, ?, 'prevue'), (?, ?, ?, ?, ?, 'prevue')")
    ->execute([$aff1A, $ENT, $today, $CHAUF_A, $TT_A, $aff1B, $ENT, $today, $CHAUF_B, $TT_B, $aff1Libre, $ENT, $today, $CHAUF_C, $TT_LIBRE]);

$ttlAvant = $pdo->query("SELECT tournee_type_id, lieu_id, position FROM tournees_types_lieux ORDER BY tournee_type_id, position")->fetchAll();
$opId = $uuid();
$rMove1 = $post('points.deplacer', [
    'operation_id' => $opId, 'lieu_ids' => [$LIEU_1],
    'source' => ['affectation_id' => $aff1A], 'cible' => ['affectation_id' => $aff1B], 'portee' => 'jour',
], $sAdmin);
$check('1+7. déplacement à venir A -> B réussi (OSRM en panne => position_estimee=false)', $rMove1['status'] === 200 && ($rMove1['body']['data']['position_estimee'] ?? true) === false, $rMove1['raw']);

// 2. Rejeu même operation_id
$rRejeu = $post('points.deplacer', [
    'operation_id' => $opId, 'lieu_ids' => [$LIEU_1],
    'source' => ['affectation_id' => $aff1A], 'cible' => ['affectation_id' => $aff1B], 'portee' => 'jour',
], $sAdmin);
$nbPd = (int) $pdo->query("SELECT COUNT(*) FROM points_deplacements WHERE id = '{$opId}'")->fetchColumn();
$check('2. même operation_id rejoué : un seul déplacement', $rRejeu['status'] === 200 && $nbPd === 1, 'nb=' . $nbPd);

// 1. Déjà présent dans B -> 409 POINT_DEJA_PRESENT
$rDeja = $post('points.deplacer', [
    'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1],
    'source' => null, 'cible' => ['affectation_id' => $aff1B], 'portee' => 'jour',
], $sAdmin);
$check('1. point déjà présent dans B -> 409 POINT_DEJA_PRESENT', $rDeja['status'] === 409 && $code($rDeja) === 'POINT_DEJA_PRESENT', $rDeja['raw']);

// 4. tournees_types_lieux inchangée après déplacement jour
$ttlApres = $pdo->query("SELECT tournee_type_id, lieu_id, position FROM tournees_types_lieux ORDER BY tournee_type_id, position")->fetchAll();
$check('4. déplacement jour : tournees_types_lieux inchangée', $ttlAvant === $ttlApres);

// 3. Retour A -> B -> A : aucune ligne restante dans affectations_points
$rRetour = $post('points.deplacer', [
    'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1],
    'source' => ['affectation_id' => $aff1B], 'cible' => ['affectation_id' => $aff1A], 'portee' => 'jour',
], $sAdmin);
$nbAp = (int) $pdo->query("SELECT COUNT(*) FROM affectations_points WHERE affectation_id IN ('{$aff1A}','{$aff1B}')")->fetchColumn();
$check('3. retour A -> B -> A : aucune ligne restante dans affectations_points', $rRetour['status'] === 200 && $nbAp === 0, 'nb_ap=' . $nbAp);

// 4. Portée « toujours » refusée sur tournée libre -> 422 PORTEE_INTERDITE
$rToujoursRefus = $post('points.deplacer', [
    'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1],
    'source' => ['affectation_id' => $aff1Libre], 'cible' => ['affectation_id' => $aff1B], 'portee' => 'toujours',
], $sAdmin);
$check('4. portée toujours refusée sur tournée libre -> 422 PORTEE_INTERDITE', $rToujoursRefus['status'] === 422 && $code($rToujoursRefus) === 'PORTEE_INTERDITE', $rToujoursRefus['raw']);

// 1. Sur place (arrivee_reelle) -> 409 POINT_EN_COURS ; Livré (fait) -> 409 POINT_LIVRE ; Lot de 3 dont 1 livré -> rien modifié (5)
$affSurPlace = $uuid();
$tourSurPlace = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'en_cours')")->execute([$affSurPlace, $ENT, $today, $CHAUF_A, $TT_A]);
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, statut) VALUES (?, ?, ?, ?, ?, 'Tournée A', ?, ?, 'en_cours')")->execute([$tourSurPlace, $ENT, $CHAUF_A, $affSurPlace, $TT_A, $today, "$today 06:00:00"]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut, arrivee_reelle) VALUES (?, ?, ?, ?, 0, 'Magasin Un', '10 Rue', 'prevu', ?)")->execute([$uuid(), $ENT, $tourSurPlace, $LIEU_1, "$today 07:00:00"]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut) VALUES (?, ?, ?, ?, 1, 'Magasin Deux', '20 Cours', 'fait')")->execute([$uuid(), $ENT, $tourSurPlace, $LIEU_2]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut) VALUES (?, ?, ?, ?, 2, 'Boutique Quatre', '45 Rue', 'prevu')")->execute([$uuid(), $ENT, $tourSurPlace, $LIEU_4]);

$rEnCours = $post('points.deplacer', [
    'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1],
    'source' => ['affectation_id' => $affSurPlace], 'cible' => ['affectation_id' => $aff1B], 'portee' => 'jour',
], $sAdmin);
$check('1. chauffeur sur place -> 409 POINT_EN_COURS', $rEnCours['status'] === 409 && $code($rEnCours) === 'POINT_EN_COURS', $rEnCours['raw']);

$rLivre = $post('points.deplacer', [
    'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_2],
    'source' => ['affectation_id' => $affSurPlace], 'cible' => ['affectation_id' => $aff1B], 'portee' => 'jour',
], $sAdmin);
$check('1. point livré -> 409 POINT_LIVRE', $rLivre['status'] === 409 && $code($rLivre) === 'POINT_LIVRE', $rLivre['raw']);

// 5. Lot de 3 points dont 1 livré : tout ou rien, LIEU_4 ne doit pas avoir été déplacé
$rLot = $post('points.deplacer', [
    'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_4, $LIEU_2],
    'source' => ['affectation_id' => $affSurPlace], 'cible' => ['affectation_id' => $aff1B], 'portee' => 'jour',
], $sAdmin);
$l4DansB = (int) $pdo->query("SELECT COUNT(*) FROM affectations_points WHERE affectation_id = '{$aff1B}' AND lieu_id = '{$LIEU_4}'")->fetchColumn();
$check('5. lot avec 1 livré : tout ou rien (rien modifié)', $rLot['status'] === 409 && $l4DansB === 0, 'l4DansB=' . $l4DansB);

// ==== 6. Deux requêtes VRAIMENT simultanées (curl_multi) sur le même point vers deux tournées ====
$affSimSrc = $uuid();
$affSimB = $uuid();
$affSimC = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue'), (?, ?, ?, ?, ?, 'prevue'), (?, ?, ?, ?, ?, 'prevue')")
    ->execute([$affSimSrc, $ENT, $j3, $CHAUF_A, $TT_A, $affSimB, $ENT, $j3, $CHAUF_B, $TT_B, $affSimC, $ENT, $j3, $CHAUF_C, $TT_C]);

$mh = curl_multi_init();
$chs = [];
foreach ([[DP_PORT, $affSimB], [DP_PORT + 100, $affSimC]] as [$portSim, $cibleId]) {
    $ch = curl_init('http://127.0.0.1:' . $portSim . '/api/?action=points.deplacer');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode([
            'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1],
            'source' => ['affectation_id' => $affSimSrc], 'cible' => ['affectation_id' => $cibleId], 'portee' => 'jour',
        ]),
        CURLOPT_TIMEOUT => 30,
        CURLOPT_PROXY => '',
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json', 'X-Requested-With: PrimeLogistics',
            'Origin: http://127.0.0.1:' . DP_PORT, 'Cookie: pl_session=' . $sAdmin['cookie'], 'X-CSRF-Token: ' . $sAdmin['csrf'],
        ],
    ]);
    curl_multi_add_handle($mh, $ch);
    $chs[] = $ch;
}
do {
    $statusMh = curl_multi_exec($mh, $running);
    if ($running) {
        curl_multi_select($mh, 0.2);
    }
} while ($running && $statusMh === CURLM_OK);
$codesSim = [];
foreach ($chs as $ch) {
    $codesSim[] = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_multi_remove_handle($mh, $ch);
    curl_close($ch);
}
curl_multi_close($mh);
sort($codesSim);
$nbAjoutsSim = (int) $pdo->query("SELECT COUNT(*) FROM affectations_points WHERE lieu_id = '{$LIEU_1}' AND action = 'ajoute' AND affectation_id IN ('{$affSimB}','{$affSimC}')")->fetchColumn();
$check('6. deux déplacements simultanés : un seul réussit (200 + 409) et point unique', $codesSim === [200, 409] && $nbAjoutsSim === 1, 'codes=' . implode(',', $codesSim) . ' ajouts=' . $nbAjoutsSim);

// ==== 8 + 9 (B1 + B2) : Source terminée avec échec + préparation avec lignes ====
$affTerm = $uuid();
$tourTerm = $uuid();
$arretEchec = $uuid();
$arretFait = $uuid();
$affCible1 = $uuid();
$prepId = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'terminee')")->execute([$affTerm, $ENT, $today, $CHAUF_A, $TT_A]);
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle, statut) VALUES (?, ?, ?, ?, ?, 'Tournée A', ?, ?, ?, 'terminee')")->execute([$tourTerm, $ENT, $CHAUF_A, $affTerm, $TT_A, $today, "$today 06:00:00", "$today 10:00:00"]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut, motif_echec) VALUES (?, ?, ?, ?, 0, 'Magasin Un', '10 Rue', 'echec', 'Fermé')")->execute([$arretEchec, $ENT, $tourTerm, $LIEU_1]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut) VALUES (?, ?, ?, ?, 1, 'Magasin Deux', '20 Cours', 'fait')")->execute([$arretFait, $ENT, $tourTerm, $LIEU_2]);
$pdo->prepare("INSERT INTO preparations (id, entreprise_id, tournee_id, affectation_id, lieu_id, date, statut, cagettes) VALUES (?, ?, ?, ?, ?, ?, 'prepare', 4)")->execute([$prepId, $ENT, $tourTerm, $affTerm, $LIEU_1, $today]);
$pdo->prepare("INSERT INTO preparation_lignes (id, preparation_id, libelle, quantite, position) VALUES (?, ?, 'Carton lait', 4, 0)")->execute([$uuid(), $prepId]);
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue')")->execute([$affCible1, $ENT, $today, $CHAUF_B, $TT_B]);

$rB1 = $post('points.deplacer', [
    'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1],
    'source' => ['affectation_id' => $affTerm], 'cible' => ['affectation_id' => $affCible1], 'portee' => 'jour',
], $sAdmin);
$nbLignesCopie = (int) $pdo->query("SELECT COUNT(*) FROM preparation_lignes pl JOIN preparations p ON p.id = pl.preparation_id WHERE p.affectation_id = '{$affCible1}' AND p.lieu_id = '{$LIEU_1}'")->fetchColumn();
$check('8+9. source terminée : échec replanifié + lignes de préparation copiées', $rB1['status'] === 200 && $nbLignesCopie === 1, 'HTTP ' . $rB1['status'] . ' lignes=' . $nbLignesCopie);

$rB1Livre = $post('points.deplacer', [
    'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_2],
    'source' => ['affectation_id' => $affTerm], 'cible' => ['affectation_id' => $affCible1], 'portee' => 'jour',
], $sAdmin);
$check('9. source terminée : point livré refusé -> 409 POINT_LIVRE', $rB1Livre['status'] === 409 && $code($rB1Livre) === 'POINT_LIVRE');

// ==== 12 (B3) : Échec replanifié vers B, puis nouvelle arrivée dans A ne doit PAS annuler B ====
$affB3A = $uuid();
$affB3B = $uuid();
$tourB3A = $uuid();
$tourB3B = $uuid();
$arretB3Echec = $uuid();
$arretB3Suiv = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'en_cours'), (?, ?, ?, ?, ?, 'en_cours')")
    ->execute([$affB3A, $ENT, $demain, $CHAUF_A, $TT_A, $affB3B, $ENT, $demain, $CHAUF_B, $TT_B]);
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, statut) VALUES (?, ?, ?, ?, ?, 'Tournée A', ?, ?, 'en_cours'), (?, ?, ?, ?, ?, 'Tournée B', ?, ?, 'en_cours')")
    ->execute([$tourB3A, $ENT, $CHAUF_A, $affB3A, $TT_A, $demain, "$demain 06:00:00", $tourB3B, $ENT, $CHAUF_B, $affB3B, $TT_B, $demain, "$demain 06:00:00"]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut) VALUES (?, ?, ?, ?, 0, 'Magasin Un', '10 Rue', 'prevu'), (?, ?, ?, ?, 1, 'Magasin Deux', '20 Cours', 'prevu')")
    ->execute([$arretB3Echec, $ENT, $tourB3A, $LIEU_1, $arretB3Suiv, $ENT, $tourB3A, $LIEU_2]);

$post('tours.sync', ['events' => [['id' => $uuid(), 'type' => 'echec', 'tourId' => $tourB3A, 'stopId' => $arretB3Echec, 'at' => "{$demain}T06:30:00+01:00", 'data' => ['motif' => 'Client absent']]]], $sChaufA);
$post('points.deplacer', ['operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1], 'source' => ['affectation_id' => $affB3A], 'cible' => ['affectation_id' => $affB3B], 'portee' => 'jour'], $sAdmin);
$post('tours.sync', ['events' => [['id' => $uuid(), 'type' => 'arrivee', 'tourId' => $tourB3A, 'stopId' => $arretB3Suiv, 'at' => "{$demain}T07:00:00+01:00", 'data' => ['place' => ['id' => $LIEU_2, 'nom' => 'Magasin Deux', 'adresse' => '20 Cours']]]]], $sChaufA);
$encoreDansB = (int) $pdo->query("SELECT COUNT(*) FROM arrets WHERE tournee_id = '{$tourB3B}' AND lieu_id = '{$LIEU_1}'")->fetchColumn();
$check('12. B3 : point replanifié reste dans B après arrivée suivante dans A', $encoreDansB === 1, 'dans_B=' . $encoreDansB);

// ==== 10 (B4) : depart tardif (point retiré écarté, ajouté créé, point chauffeur conservé) ====
$affB4A = $uuid();
$affB4B = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue'), (?, ?, ?, ?, ?, 'prevue')")
    ->execute([$affB4A, $ENT, $j2, $CHAUF_A, $TT_A, $affB4B, $ENT, $j2, $CHAUF_B, $TT_B]);
$post('points.deplacer', ['operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1], 'source' => ['affectation_id' => $affB4A], 'cible' => ['affectation_id' => $affB4B], 'portee' => 'jour'], $sAdmin);
$post('points.deplacer', ['operation_id' => $uuid(), 'lieu_ids' => [$LIEU_3], 'source' => ['affectation_id' => $affB4B], 'cible' => ['affectation_id' => $affB4A], 'portee' => 'jour'], $sAdmin);
$tourB4 = $uuid();
$post('tours.sync', ['events' => [[
    'id' => $uuid(), 'type' => 'depart', 'tourId' => $tourB4, 'at' => "{$j2}T06:00:00+01:00",
    'data' => [
        'affectationId' => $affB4A,
        'stops' => [
            ['stopId' => $uuid(), 'position' => 0, 'place' => ['id' => $LIEU_1, 'nom' => 'Magasin Un', 'adresse' => '10 Rue']],
            ['stopId' => $uuid(), 'position' => 1, 'place' => ['id' => $LIEU_2, 'nom' => 'Magasin Deux', 'adresse' => '20 Cours']],
            ['stopId' => $uuid(), 'position' => 2, 'place' => ['id' => $LIEU_EXTRA, 'nom' => 'Point Chauffeur', 'adresse' => '40 Rue']],
        ],
    ],
]]], $sChaufA);
$lieuxB4 = $pdo->query("SELECT lieu_id FROM arrets WHERE tournee_id = '{$tourB4}'")->fetchAll(PDO::FETCH_COLUMN);
$check('10. B4 + point 9 : depart tardif (retiré bureau écarté, ajouté bureau créé, chauffeur conservé, retiré volontairement par chauffeur NON recréé)',
    !in_array($LIEU_1, $lieuxB4, true)
    && in_array($LIEU_2, $lieuxB4, true)
    && in_array($LIEU_3, $lieuxB4, true)
    && in_array($LIEU_EXTRA, $lieuxB4, true)
    && !in_array($LIEU_4, $lieuxB4, true),
    'lieux=' . implode(',', $lieuxB4)
);

// ==== 11 : arrivee tardive sur point déplacé (le terrain gagne -> retiré de B ; si B déjà arrivé -> les deux restent) ====
$affT1A = $uuid();
$affT1B = $uuid();
$tourT1A = $uuid();
$tourT1B = $uuid();
$arretT1Src = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'en_cours'), (?, ?, ?, ?, ?, 'en_cours')")
    ->execute([$affT1A, $ENT, $j4, $CHAUF_A, $TT_A, $affT1B, $ENT, $j4, $CHAUF_B, $TT_B]);
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, statut) VALUES (?, ?, ?, ?, ?, 'Tournée A', ?, ?, 'en_cours'), (?, ?, ?, ?, ?, 'Tournée B', ?, ?, 'en_cours')")
    ->execute([$tourT1A, $ENT, $CHAUF_A, $affT1A, $TT_A, $j4, "$j4 06:00:00", $tourT1B, $ENT, $CHAUF_B, $affT1B, $TT_B, $j4, "$j4 06:00:00"]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut) VALUES (?, ?, ?, ?, 0, 'Magasin Un', '10 Rue', 'prevu')")
    ->execute([$arretT1Src, $ENT, $tourT1A, $LIEU_1]);
$post('points.deplacer', ['operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1], 'source' => ['affectation_id' => $affT1A], 'cible' => ['affectation_id' => $affT1B], 'portee' => 'jour'], $sAdmin);

// 14. tours.points : revision, retraits explicites, préparation, autre chauffeur refusé
$rPtsA = $post('tours.points', ['tour_id' => $tourT1A, 'revision' => -1], $sChaufA);
$check('14. tours.points renvoie le retrait explicite pour A', $rPtsA['status'] === 200 && in_array($arretT1Src, $rPtsA['body']['data']['retires'] ?? [], true), $rPtsA['raw']);
$revA = (int) ($rPtsA['body']['data']['revision'] ?? 0);
$rPtsInchange = $post('tours.points', ['tour_id' => $tourT1A, 'revision' => $revA], $sChaufA);
$check('14. tours.points inchange=true à révision identique', $rPtsInchange['status'] === 200 && !empty($rPtsInchange['body']['data']['inchange']));
$rPtsAutre = $post('tours.points', ['tour_id' => $tourT1A, 'revision' => -1], $sChaufB);
$check('14. tours.points tournée d’un autre chauffeur -> 404', $rPtsAutre['status'] === 404);

// M10 : préparation renvoyée par tours.points sur B
$prepB = $uuid();
$pdo->prepare("INSERT INTO preparations (id, entreprise_id, tournee_id, affectation_id, lieu_id, date, statut, cagettes) VALUES (?, ?, ?, ?, ?, ?, 'prepare', 7)")
    ->execute([$prepB, $ENT, $tourT1B, $affT1B, $LIEU_1, $j4]);
$pdo->prepare("INSERT INTO preparation_lignes (id, preparation_id, libelle, quantite, position) VALUES (?, ?, 'Yaourts', 7, 0)")->execute([$uuid(), $prepB]);
$rPtsB = $post('tours.points', ['tour_id' => $tourT1B, 'revision' => -1], $sChaufB);
$arretBLieu1 = null;
foreach ($rPtsB['body']['data']['arrets'] ?? [] as $a) {
    if (($a['lieu_id'] ?? '') === $LIEU_1) {
        $arretBLieu1 = $a;
    }
}
$check('14+M10. tours.points renvoie la préparation du point ajouté', ($arretBLieu1['preparation']['cagettes'] ?? null) === 7 && count($arretBLieu1['preparation']['lignes'] ?? []) === 1);

// Arrivée tardive de A sur le point déplacé -> retiré de B et statut annule_terrain
$post('tours.sync', ['events' => [[
    'id' => $uuid(), 'type' => 'arrivee', 'tourId' => $tourT1A, 'stopId' => $arretT1Src, 'at' => "{$j4}T07:10:00+01:00",
    'data' => ['place' => ['id' => $LIEU_1, 'nom' => 'Magasin Un', 'adresse' => '10 Rue']],
]]], $sChaufA);
$dansBApresTerrain = (int) $pdo->query("SELECT COUNT(*) FROM arrets WHERE tournee_id = '{$tourT1B}' AND lieu_id = '{$LIEU_1}'")->fetchColumn();
$statutPd = (string) $pdo->query("SELECT statut FROM points_deplacements WHERE arret_source_id = '{$arretT1Src}'")->fetchColumn();
$check('11. arrivée tardive sur point déplacé : terrain gagne (retiré de B, annule_terrain)', $dansBApresTerrain === 0 && $statutPd === 'annule_terrain', "dansB={$dansBApresTerrain} statut={$statutPd}");

// ==== 13 : Deux affectations le même jour pour le même chauffeur ====
$affM1 = $uuid();
$affM2 = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue'), (?, ?, ?, ?, ?, 'prevue')")
    ->execute([$affM1, $ENT, $j5, $CHAUF_A, $TT_A, $affM2, $ENT, $j5, $CHAUF_A, $TT_B]);
$tM2 = $uuid();
$post('tours.sync', ['events' => [[
    'id' => $uuid(), 'type' => 'depart', 'tourId' => $tM2, 'at' => "{$j5}T14:00:00+01:00",
    'data' => ['affectationId' => $affM2, 'stops' => [['stopId' => $uuid(), 'position' => 0, 'place' => ['id' => $LIEU_3, 'nom' => 'Boutique Trois', 'adresse' => '30 Av']]]],
]]], $sChaufA);
$affLiee = (string) $pdo->query("SELECT affectation_id FROM tournees WHERE id = '{$tM2}'")->fetchColumn();
$check('13. deux affectations le même jour : liée à la bonne (data.affectationId)', $affLiee === $affM2, "liee={$affLiee}");

// ==== 15 : Droits (chauffeur, préparateur, sans CSRF, Voir en tant que, autre entreprise) ====
$payloadBase = ['operation_id' => $uuid(), 'lieu_ids' => [$LIEU_1], 'source' => ['affectation_id' => $aff1A], 'cible' => ['affectation_id' => $aff1B], 'portee' => 'jour'];
$check('15. chauffeur refusé -> 403', $post('points.deplacer', $payloadBase, $sChaufA)['status'] === 403);
$check('15. préparateur refusé -> 403', $post('points.deplacer', $payloadBase, $sPrep)['status'] === 403);
$check('15. sans CSRF -> 403', $post('points.deplacer', $payloadBase, $sAdmin, false)['status'] === 403);
$check('15. autre entreprise -> 404', $post('points.deplacer', $payloadBase, $sAdmin2)['status'] === 404);
// Voir en tant que (apercu) -> 403 APERCU_LECTURE_SEULE
$rAp = $post('auth.apercu.start', ['utilisateur_id' => $DISP], $sAdmin);
$sApercu = ['cookie' => $sAdmin['cookie'], 'csrf' => (string) ($rAp['body']['data']['csrf'] ?? $sAdmin['csrf'])];
$rApMove = $post('points.deplacer', $payloadBase, $sApercu);
$check('15. Voir en tant que -> 403 APERCU_LECTURE_SEULE', $rApMove['status'] === 403 && $code($rApMove) === 'APERCU_LECTURE_SEULE', $rApMove['raw']);
$post('auth.apercu.stop', [], $sApercu);

// ==== Point 8 : déplacement « Toutes les semaines » puis départ avec l'ancienne liste -> jamais en doublon ====
$j6 = date('Y-m-d', strtotime('+6 days'));
$affP8A = $uuid();
$affP8B = $uuid();
$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue'), (?, ?, ?, ?, ?, 'prevue')")
    ->execute([$affP8A, $ENT, $j6, $CHAUF_A, $TT_A, $affP8B, $ENT, $j6, $CHAUF_B, $TT_B]);
$rP8 = $post('points.deplacer', [
    'operation_id' => $uuid(), 'lieu_ids' => [$LIEU_2],
    'source' => ['affectation_id' => $affP8A], 'cible' => ['affectation_id' => $affP8B], 'portee' => 'toujours',
], $sAdmin);
$tourP8A = $uuid();
$tourP8B = $uuid();
// Chauffeur A part avec son ancienne liste qui contient encore LIEU_2
$post('tours.sync', ['events' => [[
    'id' => $uuid(), 'type' => 'depart', 'tourId' => $tourP8A, 'at' => "{$j6}T06:00:00+01:00",
    'data' => [
        'affectationId' => $affP8A,
        'stops' => [
            ['stopId' => $uuid(), 'position' => 0, 'place' => ['id' => $LIEU_1, 'nom' => 'Magasin Un', 'adresse' => '10 Rue']],
            ['stopId' => $uuid(), 'position' => 1, 'place' => ['id' => $LIEU_2, 'nom' => 'Magasin Deux', 'adresse' => '20 Cours']],
        ],
    ],
]]], $sChaufA);
// Chauffeur B part avec son ancienne liste qui ne contient pas encore LIEU_2
$post('tours.sync', ['events' => [[
    'id' => $uuid(), 'type' => 'depart', 'tourId' => $tourP8B, 'at' => "{$j6}T06:05:00+01:00",
    'data' => [
        'affectationId' => $affP8B,
        'stops' => [
            ['stopId' => $uuid(), 'position' => 0, 'place' => ['id' => $LIEU_3, 'nom' => 'Boutique Trois', 'adresse' => '30 Av']],
        ],
    ],
]]], $sChaufB);
$dansP8A = (int) $pdo->query("SELECT COUNT(*) FROM arrets WHERE tournee_id = '{$tourP8A}' AND lieu_id = '{$LIEU_2}'")->fetchColumn();
$dansP8B = (int) $pdo->query("SELECT COUNT(*) FROM arrets WHERE tournee_id = '{$tourP8B}' AND lieu_id = '{$LIEU_2}'")->fetchColumn();
$check('8. déplacement « toujours » puis départ avec ancienne liste : retiré de A et présent uniquement dans B',
    $rP8['status'] === 200 && $dansP8A === 0 && $dansP8B === 1,
    "status={$rP8['status']} dansA={$dansP8A} dansB={$dansP8B}"
);

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
