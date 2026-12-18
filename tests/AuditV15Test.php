<?php
declare(strict_types=1);

/**
 * Audit v1.5 — tests serveur des corrections : preuves protégées, verrouillage atomique, CSRF et aperçu,
 * client.erreur (journal + limite), fuseau MySQL, cache d'échec des recommandations IA.
 *
 * Base `prime_logistics_test`, serveur HTTP de test sur le port 8052.
 * Exécution : php tests/AuditV15Test.php
 */
require __DIR__ . '/../src/bootstrap.php';
require __DIR__ . '/support/test-server.php';

use PrimeLogistics\Repositories\ChargementsRepository;
use PrimeLogistics\Repositories\ElementVerrouilleException;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Support\Database;

const AV_PORT = 8052;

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

$uuid = static fn (): string => sprintf('%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x', random_int(0, 0xffff), random_int(0, 0xffff),
    random_int(0, 0xffff), random_int(0, 0xfff), random_int(0, 0xfff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff));

// ------------------------------------------------------------------ Données de test
// Identifiants propres à cette suite (nettoyage disque limité à cette entreprise).
// Entreprise différente à chaque exécution : le cache d'échec de l'IA (10 min, sur disque) est indexé par entreprise.
$ENT_A = '5a5a5a5a-1111-4111-8111-' . bin2hex(random_bytes(6));
$ADMIN_A = '5a5a5a5a-1111-4111-8111-000000000001';
$ADMIN_A2 = '5a5a5a5a-1111-4111-8111-000000000002';
$DISP_A = '5a5a5a5a-1111-4111-8111-000000000003';
$PREP_A = '5a5a5a5a-1111-4111-8111-000000000004';
$CHAUF_A = '5a5a5a5a-1111-4111-8111-000000000005';
$CHAUF_RATE = '5a5a5a5a-1111-4111-8111-000000000006';
$TT = '5a5a5a5a-2222-4222-8222-000000000001';
$LIEU = '5a5a5a5a-3333-4333-8333-000000000001';
// Les limites de débit sont gardées sur disque par identifiant : on en change à chaque exécution.
$RATE_USER = $uuid();
$pdo->prepare('INSERT INTO entreprises (id, nom) VALUES (?, ?)')->execute([$ENT_A, 'Entreprise Audit']);
$insUser = $pdo->prepare('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)');
$insUser->execute([$ADMIN_A, $ENT_A, 'Admin Audit', 'admin.audit@test.fr', password_hash('SecretAdmin1', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$ADMIN_A2, $ENT_A, 'Admin Deux', 'admin2.audit@test.fr', password_hash('SecretAdmin2', PASSWORD_DEFAULT), 'admin']);
$insUser->execute([$DISP_A, $ENT_A, 'Disp Audit', 'disp.audit@test.fr', password_hash('SecretDisp1', PASSWORD_DEFAULT), 'dispatcher']);
$insUser->execute([$PREP_A, $ENT_A, 'Prep Audit', 'prep.audit@test.fr', password_hash('SecretPrep1', PASSWORD_DEFAULT), 'preparateur']);
$insUser->execute([$CHAUF_A, $ENT_A, 'Chauffeur Audit', 'chauf.audit@test.fr', password_hash('SecretChauf1', PASSWORD_DEFAULT), 'chauffeur']);
$insUser->execute([$RATE_USER, $ENT_A, 'Chauffeur Limite', 'limite.audit@test.fr', password_hash('SecretChauf2', PASSWORD_DEFAULT), 'chauffeur']);

$pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, numero, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    ->execute([$LIEU, $ENT_A, 'Magasin IA ' . bin2hex(random_bytes(4)), 'M-1', '12 Rue Garibaldi, 69007 Lyon', 45.7480, 4.8480, 'magasin']);
$lieuNom = (string) $pdo->query("SELECT nom FROM lieux WHERE id = '{$LIEU}'")->fetchColumn();
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$TT, $ENT_A, 'Tournée Audit']);

$today = date('Y-m-d');
$insTour = $pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle, statut) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
$insArret = $pdo->prepare('INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse) VALUES (?, ?, ?, ?, 0, ?, ?)');
$creerTournee = static function (string $statut = 'en_cours') use ($insTour, $insArret, $uuid, $ENT_A, $CHAUF_A, $TT, $LIEU, $today): array {
    $t = $uuid();
    $a = $uuid();
    $insTour->execute([$t, $ENT_A, $CHAUF_A, $TT, 'Tournée Audit', $today, $today . ' 06:00:00', $statut === 'terminee' ? $today . ' 09:00:00' : null, $statut]);
    $insArret->execute([$a, $ENT_A, $t, $LIEU, 'Magasin', '12 Rue Garibaldi']);

    return ['tournee' => $t, 'arret' => $a];
};

// Les protocoles sont créés par l'API (activite.choisir) : on démarre le serveur d'abord.
$mediaDirEnt = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'medias' . DIRECTORY_SEPARATOR . $ENT_A;
$rrmdir = static function (string $dir) use (&$rrmdir): void {
    if (!is_dir($dir)) {
        return;
    }
    foreach (scandir($dir) ?: [] as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $p = $dir . DIRECTORY_SEPARATOR . $entry;
        is_dir($p) ? $rrmdir($p) : @unlink($p);
    }
    @rmdir($dir);
};

$testConfig = sprintf(<<<'PHP'
<?php
return [
    'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:%d'], 'allow_test_tunnels' => false, 'public_url' => '', 'timezone' => 'Europe/Paris'],
    'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => true, 'providers' => ['groq'], 'groq' => ['api_key' => 'cle-de-test-sans-valeur'], 'timeout' => 2],
    'rate_limit' => ['auth' => ['login' => 200]],
    'db' => ['host' => %s, 'port' => %d, 'name' => %s, 'user' => %s, 'password' => %s],
];
PHP, AV_PORT, var_export((string) ($db['host'] ?? '127.0.0.1'), true), (int) ($db['port'] ?? 3306),
    var_export($testDb, true), var_export((string) ($db['user'] ?? 'root'), true), var_export((string) ($db['password'] ?? ''), true));
$testConfigPath = testConfigFile('audit-v15', $testConfig);
$tmpFiles = [];
register_shutdown_function(static function () use ($root, $testDb, $testConfigPath, $mediaDirEnt, $rrmdir, &$tmpFiles): void {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
    @unlink($testConfigPath);
    $rrmdir($mediaDirEnt);
    foreach ($tmpFiles as $f) {
        @unlink($f);
    }
});

$ready = false;
try {
    // L'IA de test est jointe via un proxy mort : aucune requête ne quitte la machine, l'appel échoue aussitôt.
    $server = testServerStart(AV_PORT, ['-t', 'public'], [
        'PRIME_LOGISTICS_CONFIG' => $testConfigPath,
        'https_proxy' => 'http://127.0.0.1:9', 'HTTPS_PROXY' => 'http://127.0.0.1:9',
        'http_proxy' => 'http://127.0.0.1:9', 'HTTP_PROXY' => 'http://127.0.0.1:9', 'NO_PROXY' => '', 'no_proxy' => '',
    ], dirname(__DIR__));
    $ready = testServerWait($server);
} catch (RuntimeException $e) {
    echo $e->getMessage() . PHP_EOL;
}
$check('serveur de test démarré', $ready);
if (!$ready) {
    echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
    exit(1);
}

$post = static function (string $action, array $body, ?array $session = null, bool $avecCsrf = true): array {
    $headers = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . AV_PORT];
    if ($session !== null) {
        $headers[] = 'Cookie: pl_session=' . $session['cookie'];
        if ($avecCsrf) {
            $headers[] = 'X-CSRF-Token: ' . $session['csrf'];
        }
    }
    $ch = curl_init('http://127.0.0.1:' . AV_PORT . '/api/?action=' . $action);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        CURLOPT_TIMEOUT => 30,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_PROXY => '', // le proxy d'environnement ne concerne que le serveur de test
    ]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $decoded = is_string($raw) ? json_decode($raw, true) : null;

    return ['status' => $status, 'body' => is_array($decoded) ? $decoded : [], 'raw' => (string) $raw];
};
$code = static fn (array $r): string => (string) ($r['body']['error']['code'] ?? '');

$sessionDe = static function (string $email, string $password) use ($check): array {
    $ch = curl_init('http://127.0.0.1:' . AV_PORT . '/api/?action=auth.login');
    $cookie = null;
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
        CURLOPT_TIMEOUT => 10,
        CURLOPT_PROXY => '',
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . AV_PORT],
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

$adminA = $sessionDe('admin.audit@test.fr', 'SecretAdmin1');
$adminA2 = $sessionDe('admin2.audit@test.fr', 'SecretAdmin2');
$dispA = $sessionDe('disp.audit@test.fr', 'SecretDisp1');
$prepA = $sessionDe('prep.audit@test.fr', 'SecretPrep1');
$chaufA = $sessionDe('chauf.audit@test.fr', 'SecretChauf1');
$chaufRate = $sessionDe('limite.audit@test.fr', 'SecretChauf2');

$rAct = $post('activite.choisir', ['activite' => 'produits_frais'], $adminA);
$protoChargId = (string) ($rAct['body']['data']['protocoles']['chargement']['id'] ?? '');
$protoMagId = (string) ($rAct['body']['data']['protocoles']['magasin']['id'] ?? '');
$check('protocoles de test créés', $protoChargId !== '' && $protoMagId !== '', 'HTTP ' . $rAct['status']);

// ------------------------------------------------------------------ Outils de données « preuves »
$insLiv = $pdo->prepare("INSERT INTO livraisons (id, entreprise_id, arret_id, protocole_id, protocole_version, statut, etape_courante, etapes_validees, ouverte_le, verrouille_le, responsable_nom) VALUES (?, ?, ?, ?, 1, ?, 'D', ?, ?, ?, 'Mme Martin')");
$insLigne = $pdo->prepare("INSERT INTO livraison_lignes (id, livraison_id, type, libelle, qte_initiale, qte_finale, source, position) VALUES (?, ?, 'bl', 'Salade', 5, 5, 'preparation', 0)");
$insRep = $pdo->prepare("INSERT INTO livraison_reponses (livraison_id, etape, action, valeur) VALUES (?, 'A', 'photo_temp_camion', '{\"temperature\":2.8}')");
$insCharg = $pdo->prepare('INSERT INTO chargements (id, entreprise_id, tournee_id, protocole_id, debut, fin, statut) VALUES (?, ?, ?, ?, ?, ?, ?)');
$insMedia = $pdo->prepare("INSERT INTO medias (id, entreprise_id, livraison_id, chargement_id, etape, action, type, chemin, pris_le, octets, recu_le) VALUES (?, ?, ?, ?, 'A', 'photo_temp_camion', 'photo', ?, NOW(), 4, NOW())");

/** Crée une livraison (statut donné) avec une ligne, une réponse et un média dont le fichier + la miniature existent. */
$creerLivraison = static function (array $t, string $statut) use ($insLiv, $insLigne, $insRep, $insMedia, $uuid, $ENT_A, $protoMagId, $mediaDirEnt, $today): array {
    $l = $uuid();
    $insLiv->execute([$l, $ENT_A, $t['arret'], $protoMagId, $statut, '["A","B","C"]', $today . ' 06:00:00', $statut === 'verrouillee' ? $today . ' 07:00:00' : null]);
    $insLigne->execute([$uuid(), $l]);
    $insRep->execute([$l]);
    $m = $uuid();
    $rel = $ENT_A . '/' . date('Y-m') . '/' . $m . '.jpg';
    $dossier = $mediaDirEnt . DIRECTORY_SEPARATOR . date('Y-m');
    if (!is_dir($dossier)) {
        mkdir($dossier, 0775, true);
    }
    file_put_contents($dossier . DIRECTORY_SEPARATOR . $m . '.jpg', 'jpg');
    file_put_contents($dossier . DIRECTORY_SEPARATOR . $m . '-mini.jpg', 'mini');
    $insMedia->execute([$m, $ENT_A, $l, null, $rel]);

    return ['livraison' => $l, 'media' => $m, 'fichier' => $dossier . DIRECTORY_SEPARATOR . $m . '.jpg'];
};
/** Crée un chargement (statut donné) avec un média et ses fichiers. */
$creerChargement = static function (array $t, string $statut) use ($insCharg, $insMedia, $uuid, $ENT_A, $protoChargId, $mediaDirEnt, $today): array {
    $c = $uuid();
    $insCharg->execute([$c, $ENT_A, $t['tournee'], $protoChargId, $today . ' 05:00:00', $statut === 'valide' ? $today . ' 05:10:00' : null, $statut]);
    $m = $uuid();
    $rel = $ENT_A . '/' . date('Y-m') . '/' . $m . '.jpg';
    $dossier = $mediaDirEnt . DIRECTORY_SEPARATOR . date('Y-m');
    if (!is_dir($dossier)) {
        mkdir($dossier, 0775, true);
    }
    file_put_contents($dossier . DIRECTORY_SEPARATOR . $m . '.jpg', 'jpg');
    file_put_contents($dossier . DIRECTORY_SEPARATOR . $m . '-mini.jpg', 'mini');
    $insMedia->execute([$m, $ENT_A, null, $c, $rel]);

    return ['chargement' => $c, 'media' => $m, 'fichier' => $dossier . DIRECTORY_SEPARATOR . $m . '.jpg'];
};
$compte = static function (string $sql, array $p = []) use ($pdo): int {
    $s = $pdo->prepare($sql);
    $s->execute($p);

    return (int) $s->fetchColumn();
};
/** Nombre de lignes encore présentes pour une tournée : tournée, arrêts, livraisons, lignes, réponses, médias. */
$etatTournee = static function (array $t, array $liv) use ($compte): array {
    return [
        'tournee' => $compte('SELECT COUNT(*) FROM tournees WHERE id = ?', [$t['tournee']]),
        'arrets' => $compte('SELECT COUNT(*) FROM arrets WHERE tournee_id = ?', [$t['tournee']]),
        'livraisons' => $compte('SELECT COUNT(*) FROM livraisons WHERE id = ?', [$liv['livraison']]),
        'lignes' => $compte('SELECT COUNT(*) FROM livraison_lignes WHERE livraison_id = ?', [$liv['livraison']]),
        'reponses' => $compte('SELECT COUNT(*) FROM livraison_reponses WHERE livraison_id = ?', [$liv['livraison']]),
        'medias' => $compte('SELECT COUNT(*) FROM medias WHERE id = ?', [$liv['media']]),
    ];
};

// ------------------------------------------------------------------ 1. Livraison signée : suppression refusée
$t1 = $creerTournee('terminee');
$l1 = $creerLivraison($t1, 'verrouillee');
$avant = $etatTournee($t1, $l1);
$r = $post('historique.supprimer', ['elements' => [['type' => 'tournee', 'id' => $t1['tournee']]]], $adminA);
$check('1. historique.supprimer d’une tournée signée → 409 PREUVES_PRESENTES', $r['status'] === 409 && $code($r) === 'PREUVES_PRESENTES', 'HTTP ' . $r['status'] . ' ' . $r['raw']);
$check('1. message exact', ($r['body']['error']['message'] ?? '') === 'Cette tournée contient des livraisons signées : elle ne peut pas être supprimée.');
$apres = $etatTournee($t1, $l1);
$check('1. tournée, arrêts, livraison, lignes, réponses et média toujours en base', $avant === $apres && $apres === ['tournee' => 1, 'arrets' => 1, 'livraisons' => 1, 'lignes' => 1, 'reponses' => 1, 'medias' => 1], json_encode($apres));
$check('1. fichier du média intact sur le disque', is_file($l1['fichier']) && is_file(str_replace('.jpg', '-mini.jpg', $l1['fichier'])));

// ------------------------------------------------------------------ 2. Chargement validé : suppression refusée
$t2 = $creerTournee('terminee');
$c2 = $creerChargement($t2, 'valide');
$r = $post('historique.supprimer', ['elements' => [['type' => 'tournee', 'id' => $t2['tournee']]]], $dispA);
$check('2. tournée avec chargement validé → 409 PREUVES_PRESENTES', $r['status'] === 409 && $code($r) === 'PREUVES_PRESENTES', 'HTTP ' . $r['status'] . ' ' . $r['raw']);
$check('2. tournée, arrêt, chargement et média toujours en base',
    $compte('SELECT COUNT(*) FROM tournees WHERE id = ?', [$t2['tournee']]) === 1
    && $compte('SELECT COUNT(*) FROM arrets WHERE tournee_id = ?', [$t2['tournee']]) === 1
    && $compte('SELECT COUNT(*) FROM chargements WHERE id = ?', [$c2['chargement']]) === 1
    && $compte('SELECT COUNT(*) FROM medias WHERE id = ?', [$c2['media']]) === 1 && is_file($c2['fichier']));

// ------------------------------------------------------------------ 3. Suppression multiple : 2 supprimées, 1 protégée
$tA = $creerTournee('terminee');
$lA = $creerLivraison($tA, 'en_cours');
$cA = $creerChargement($tA, 'en_cours');
$tB = $creerTournee('terminee');
$lB = $creerLivraison($tB, 'en_cours');
$tC = $creerTournee('terminee');
$lC = $creerLivraison($tC, 'verrouillee');
$r = $post('historique.supprimer', ['elements' => [
    ['type' => 'tournee', 'id' => $tA['tournee']],
    ['type' => 'tournee', 'id' => $tB['tournee']],
    ['type' => 'tournee', 'id' => $tC['tournee']],
]], $adminA);
$check('3. suppression multiple → 200, supprimees 2, protegees 1', $r['status'] === 200
    && ($r['body']['data']['supprimees'] ?? null) === 2 && ($r['body']['data']['protegees'] ?? null) === 1, 'HTTP ' . $r['status'] . ' ' . $r['raw']);
$check('3. tournées A et B supprimées, C conservée',
    $compte('SELECT COUNT(*) FROM tournees WHERE id IN (?, ?)', [$tA['tournee'], $tB['tournee']]) === 0
    && $compte('SELECT COUNT(*) FROM tournees WHERE id = ?', [$tC['tournee']]) === 1);
$check('3. médias des tournées supprimées retirés de la table (livraison et chargement)',
    $compte('SELECT COUNT(*) FROM medias WHERE id IN (?, ?, ?)', [$lA['media'], $cA['media'], $lB['media']]) === 0);
$disqueEfface = true;
foreach ([$lA['fichier'], $cA['fichier'], $lB['fichier']] as $f) {
    $disqueEfface = $disqueEfface && !is_file($f) && !is_file(str_replace('.jpg', '-mini.jpg', $f));
}
$check('3. fichiers et miniatures -mini.jpg des tournées supprimées effacés du disque', $disqueEfface);
$apresC = $etatTournee($tC, $lC);
$check('3. tournée protégée : lignes, réponses, média en base et fichiers intacts',
    $apresC === ['tournee' => 1, 'arrets' => 1, 'livraisons' => 1, 'lignes' => 1, 'reponses' => 1, 'medias' => 1]
    && is_file($lC['fichier']) && is_file(str_replace('.jpg', '-mini.jpg', $lC['fichier'])), json_encode($apresC));

// ------------------------------------------------------------------ 4. tourneelibre.supprimer sur une tournée protégée
$tL = $creerTournee('terminee');
$lL = $creerLivraison($tL, 'verrouillee');
$r = $post('tourneelibre.supprimer', ['tournee_id' => $tL['tournee']], $adminA);
$check('4. tourneelibre.supprimer d’une tournée signée → 409 PREUVES_PRESENTES', $r['status'] === 409 && $code($r) === 'PREUVES_PRESENTES', 'HTTP ' . $r['status'] . ' ' . $r['raw']);
$check('4. tournée et livraison toujours en base', $compte('SELECT COUNT(*) FROM tournees WHERE id = ?', [$tL['tournee']]) === 1
    && $compte('SELECT COUNT(*) FROM livraisons WHERE id = ?', [$lL['livraison']]) === 1);

// ------------------------------------------------------------------ 5. livraison.enregistrer sur une livraison verrouillée
$corpsLivraison = static fn (string $livId, string $arretId, array $extra = []): array => [
    'id' => $livId,
    'arret_id' => $arretId,
    'protocole_id' => $protoMagId,
    'statut' => 'en_cours',
    'etape_courante' => 'D',
    'etapes_validees' => ['A', 'B', 'C'],
    'ouverte_le' => $today . 'T06:00:00+01:00',
] + $extra;
$avant = $etatTournee($t1, $l1);
$r = $post('livraison.enregistrer', $corpsLivraison($l1['livraison'], $t1['arret'], [
    'lignes' => [['type' => 'bl', 'libelle' => 'Autre produit', 'qte_initiale' => 1, 'qte_finale' => 1, 'source' => 'ajout']],
]), $chaufA);
$check('5. livraison.enregistrer sur une livraison verrouillée → 409 LIVRAISON_VERROUILLEE', $r['status'] === 409 && $code($r) === 'LIVRAISON_VERROUILLEE', 'HTTP ' . $r['status'] . ' ' . $r['raw']);
$check('5. lignes et réponses inchangées', $etatTournee($t1, $l1) === $avant
    && $compte("SELECT COUNT(*) FROM livraison_lignes WHERE livraison_id = ? AND libelle = 'Salade'", [$l1['livraison']]) === 1);

// 5b. Verrou atomique : même refus quand la livraison est signée APRÈS la lecture du gestionnaire (appel direct au dépôt).
$repoLiv = new LivraisonsRepository($pdo, $ENT_A);
$leve = false;
try {
    $repoLiv->enregistrerInstantane([
        'id' => $l1['livraison'], 'arret_id' => $t1['arret'], 'protocole_id' => $protoMagId, 'protocole_version' => 1,
        'statut' => 'en_cours', 'etape_courante' => 'A', 'etapes_validees' => ['A'], 'ouverte_le' => $today . ' 06:00:00', 'responsable_nom' => null,
    ], [], []);
} catch (ElementVerrouilleException) {
    $leve = true;
}
$check('5b. dépôt : UPDATE atomique refusé sur une livraison verrouillée (ElementVerrouilleException)', $leve);
$check('5b. livraison toujours verrouillée, étape inchangée', $compte("SELECT COUNT(*) FROM livraisons WHERE id = ? AND statut = 'verrouillee' AND etape_courante = 'D'", [$l1['livraison']]) === 1);

// ------------------------------------------------------------------ 6. Renvoi à l'identique : pas de faux refus
$t6 = $creerTournee('en_cours');
$livId6 = $uuid();
$corps6 = $corpsLivraison($livId6, $t6['arret'], [
    'responsable_nom' => 'Mme Martin',
    'lignes' => [['type' => 'bl', 'libelle' => 'Salade', 'qte_initiale' => 5, 'qte_finale' => 5, 'source' => 'preparation']],
]);
$r1 = $post('livraison.enregistrer', $corps6, $chaufA);
$r2 = $post('livraison.enregistrer', $corps6, $chaufA);
$check('6. livraison en cours créée (200)', $r1['status'] === 200, 'HTTP ' . $r1['status'] . ' ' . $r1['raw']);
$check('6. mêmes valeurs renvoyées → 200 (pas de faux refus)', $r2['status'] === 200, 'HTTP ' . $r2['status'] . ' ' . $r2['raw']);
$repoLiv->enregistrerInstantane([
    'id' => $livId6, 'arret_id' => $t6['arret'], 'protocole_id' => $protoMagId, 'protocole_version' => 1,
    'statut' => 'en_cours', 'etape_courante' => 'D', 'etapes_validees' => ['A', 'B', 'C'], 'ouverte_le' => $today . ' 06:00:00', 'responsable_nom' => 'Mme Martin',
], [], []);
$check('6b. dépôt : valeurs identiques (rowCount 0) acceptées sans exception', true);

// ------------------------------------------------------------------ 7. chargement.enregistrer sur un chargement validé
$r = $post('chargement.enregistrer', [
    'id' => $c2['chargement'], 'tournee_id' => $t2['tournee'], 'protocole_id' => $protoChargId,
    'debut' => $today . 'T05:00:00+01:00', 'statut' => 'en_cours',
], $chaufA);
$check('7. chargement.enregistrer en_cours sur un chargement validé → 409 CHARGEMENT_VALIDE', $r['status'] === 409 && $code($r) === 'CHARGEMENT_VALIDE', 'HTTP ' . $r['status'] . ' ' . $r['raw']);
$check('7. chargement toujours validé', $compte("SELECT COUNT(*) FROM chargements WHERE id = ? AND statut = 'valide'", [$c2['chargement']]) === 1);
$repoCh = new ChargementsRepository($pdo, $ENT_A);
$leve = false;
try {
    $repoCh->enregistrerInstantane(['id' => $c2['chargement'], 'tournee_id' => $t2['tournee'], 'protocole_id' => $protoChargId, 'debut' => $today . ' 05:00:00', 'fin' => null, 'statut' => 'en_cours'], []);
} catch (ElementVerrouilleException) {
    $leve = true;
}
$check('7b. dépôt : UPDATE atomique refusé sur un chargement validé (ElementVerrouilleException)', $leve
    && $compte("SELECT COUNT(*) FROM chargements WHERE id = ? AND statut = 'valide' AND fin IS NOT NULL", [$c2['chargement']]) === 1);

// ------------------------------------------------------------------ 8. CSRF et aperçu sur stats.reco.ignorer
$r = $post('stats.reco.ignorer', ['cle' => 'journee:test'], $adminA, false);
$check('8. stats.reco.ignorer sans X-CSRF-Token → 403 CSRF_INVALID', $r['status'] === 403 && $code($r) === 'CSRF_INVALID', 'HTTP ' . $r['status'] . ' ' . $code($r));
$r = $post('stats.reco.ignorer', ['cle' => 'journee:test'], $adminA);
$check('8. avec jeton CSRF → 200', $r['status'] === 200, 'HTTP ' . $r['status']);
$r = $post('auth.apercu.start', ['utilisateur_id' => $DISP_A], $adminA2);
$check('8. aperçu démarré (admin → dispatcher)', $r['status'] === 200, 'HTTP ' . $r['status'] . ' ' . $r['raw']);
$adminA2['csrf'] = (string) ($r['body']['data']['csrf'] ?? $adminA2['csrf']);
$r = $post('stats.reco.ignorer', ['cle' => 'journee:test'], $adminA2);
$check('8. stats.reco.ignorer en mode « Voir en tant que » → 403 APERCU_LECTURE_SEULE', $r['status'] === 403 && $code($r) === 'APERCU_LECTURE_SEULE', 'HTTP ' . $r['status'] . ' ' . $code($r));
$r = $post('client.erreur', ['message' => 'en aperçu'], $adminA2);
$check('8. (info) client.erreur en aperçu : refusé comme toute écriture', $r['status'] === 403 && $code($r) === 'APERCU_LECTURE_SEULE', 'HTTP ' . $r['status']);

// ------------------------------------------------------------------ 9. client.erreur
$marque = 'ERRTEST' . bin2hex(random_bytes(4));
$logApp = dirname(__DIR__) . '/storage/logs/app-' . date('Y-m-d') . '.log';
$lignesClient = static function (string $marque) use ($logApp): array {
    $texte = is_file($logApp) ? (string) file_get_contents($logApp) : '';

    return array_values(array_filter(preg_split('/\R/', $texte) ?: [], static fn (string $l): bool => str_contains($l, $marque)));
};
$rolesTestes = ['admin' => $adminA, 'dispatcher' => $dispA, 'chauffeur' => $chaufA, 'preparateur' => $prepA];
foreach ($rolesTestes as $role => $session) {
    $r = $post('client.erreur', [
        'message' => $marque . '-' . $role . ' ' . str_repeat('x', 600), 'source' => '/assets/js/app.js', 'ligne' => 42, 'ecran' => 'home', 'version' => '1.4.1',
    ], $session);
    $check('9. client.erreur accepté pour ' . $role . ' → { ok: true }', $r['status'] === 200 && ($r['body']['data']['ok'] ?? null) === true, 'HTTP ' . $r['status'] . ' ' . $r['raw']);
}
$lignes = $lignesClient($marque);
$check('9. une ligne « CLIENT » écrite par rôle dans storage/logs/app-<date>.log', count($lignes) === 4
    && count(array_filter($lignes, static fn (string $l): bool => str_contains($l, 'CLIENT : '))) === 4, (string) count($lignes) . ' ligne(s)');
$tronque = true;
foreach ($lignes as $l) {
    if (preg_match('/CLIENT : (.*?) \{"utilisateur_id"/u', $l, $m) !== 1 || mb_strlen($m[1]) !== 300) {
        $tronque = false;
    }
}
$check('9. message tronqué à 300 caractères', $tronque, $lignes[0] ?? '');
$check('9. contexte : id utilisateur, rôle, entreprise ; aucune autre donnée personnelle',
    isset($lignes[0]) && str_contains($lignes[0], '"utilisateur_id":"' . $ADMIN_A . '"') && str_contains($lignes[0], '"role":"admin"')
    && str_contains($lignes[0], '"entreprise_id":"' . $ENT_A . '"')
    && !str_contains(implode('', $lignes), '@test.fr') && !str_contains(implode('', $lignes), 'Audit'));
$r = $post('client.erreur', ['message' => 'sans session']);
$check('9. client.erreur sans session → 401', $r['status'] === 401, 'HTTP ' . $r['status']);
$statuts = [];
for ($i = 1; $i <= 11; $i++) {
    $statuts[$i] = $post('client.erreur', ['message' => $marque . ' limite ' . $i], $chaufRate)['status'];
}
$check('9. 10 appels dans la minute acceptés, le 11e → 429', array_slice($statuts, 0, 10) === array_fill(0, 10, 200) && $statuts[11] === 429, json_encode($statuts));

// ------------------------------------------------------------------ 10. Fuseau MySQL
$cfgBase = ['db' => ['host' => (string) ($db['host'] ?? '127.0.0.1'), 'port' => (int) ($db['port'] ?? 3306), 'name' => $testDb, 'user' => (string) ($db['user'] ?? 'root'), 'password' => (string) ($db['password'] ?? '')]];
$connexion = Database::get($cfgBase);
$tzMysql = (string) $connexion->query('SELECT @@session.time_zone')->fetchColumn();
$check('10. @@session.time_zone = date(\'P\') après connexion', $tzMysql === date('P'), $tzMysql . ' / ' . date('P'));

// ------------------------------------------------------------------ 11. Recommandations : cache d'échec de l'IA
// Historique de plus de 28 jours + 2 échecs sur le même point (constat « échecs ») dans la période.
$insTour->execute([$uuid(), $ENT_A, $CHAUF_A, $TT, 'Tournée Audit', date('Y-m-d', strtotime('-45 days')), null, null, 'terminee']);
$insArretEchec = $pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, statut, motif_echec, arrivee_reelle) VALUES (?, ?, ?, ?, 0, ?, 'echec', 'Fermé', ?)");
foreach ([5, 6] as $jours) {
    $tr = $uuid();
    $j = date('Y-m-d', strtotime("-{$jours} days"));
    $insTour->execute([$tr, $ENT_A, $CHAUF_A, $TT, 'Tournée Audit', $j, $j . ' 06:00:00', $j . ' 09:00:00', 'terminee']);
    $insArretEchec->execute([$uuid(), $ENT_A, $tr, $LIEU, $lieuNom, $j . ' 07:00:00']);
}
$logIa = dirname(__DIR__) . '/storage/logs/ai-outgoing.log';
$appelsIa = static function () use ($logIa, $lieuNom): int {
    return is_file($logIa) ? substr_count((string) file_get_contents($logIa), $lieuNom) : 0;
};
$avantIa = $appelsIa();
$debut = microtime(true);
$r1 = $post('stats.recommandations', ['periode' => '30j', 'ia' => true], $adminA);
$dureeIa = microtime(true) - $debut;
$apres1 = $appelsIa();
$r2 = $post('stats.recommandations', ['periode' => '30j', 'ia' => true], $adminA);
$apres2 = $appelsIa();
$r3 = $post('stats.recommandations', ['periode' => '30j', 'ia' => true], $dispA);
$apres3 = $appelsIa();
$nbReco = count($r1['body']['data']['stats']['recommandations'] ?? []);
$check('11. recommandations calculées (au moins un constat, texte de la règle conservé)', $r1['status'] === 200 && $nbReco >= 1 && ($r1['body']['data']['stats']['recommandations'][0]['texte_ia'] ?? true) === false,
    'HTTP ' . $r1['status'] . ' ' . substr($r1['raw'], 0, 200));
$check('11. 1er appel : l’IA est appelée une fois (et échoue)', $apres1 - $avantIa === 1, (string) ($apres1 - $avantIa) . ' appel(s) ; ' . round($dureeIa, 1) . ' s');
$check('11. 2e appel dans les 10 minutes : l’IA n’est pas rappelée (cache d’échec)', $r2['status'] === 200 && $apres2 === $apres1, (string) ($apres2 - $apres1) . ' appel(s) en plus');
$check('11. autre personne de la même entreprise : toujours pas de rappel de l’IA', $r3['status'] === 200 && $apres3 === $apres1, (string) ($apres3 - $apres1) . ' appel(s) en plus');

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
