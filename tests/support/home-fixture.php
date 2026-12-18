<?php
declare(strict_types=1);

/**
 * V1.2 M4b — Données de test réelles pour le scénario Playwright de bout en bout
 * (connexion d'un chauffeur réel → son accueil, section « AUJOURD'HUI »).
 *
 * Usage : php tests/support/home-fixture.php setup|cleanup
 * - setup : crée la base `prime_logistics_home_test` (migrations + données) et
 *   une configuration de test temporaire, puis affiche un JSON sur stdout.
 * - cleanup : supprime la base et le fichier de configuration.
 *
 * config/config.php n'est jamais lu en écriture : les identifiants MySQL sont
 * repris tels quels et la base de test passe par PRIME_LOGISTICS_CONFIG, comme
 * pour AuthTest / PermissionsTest via tests/support/test-server.php.
 */

$mode = $argv[1] ?? '';
$projectRoot = dirname(__DIR__, 2);
$dbName = 'prime_logistics_home_test';

// Identifiants repris de config/config.php (lecture seule).
$configPath = $projectRoot . '/config/config.php';
$hasConfig = is_file($configPath);
$rootConfig = $hasConfig ? require $configPath : null;
$host = (string) ($rootConfig['db']['host'] ?? '127.0.0.1');
$port = (int) ($rootConfig['db']['port'] ?? 3306);
$user = (string) ($rootConfig['db']['user'] ?? 'root');
$pass = (string) ($rootConfig['db']['password'] ?? '');

$configFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-logistics-home-config.php';

if ($mode === 'cleanup') {
    try {
        $pdo = new PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $host, $port), $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $pdo->exec("DROP DATABASE IF EXISTS `{$dbName}`");
    } catch (Throwable) {
        // MySQL absent : rien à nettoyer.
    }
    @unlink($configFile);
    echo json_encode(['ok' => true]) . PHP_EOL;
    exit(0);
}

if ($mode !== 'setup') {
    fwrite(STDERR, "Usage : php home-fixture.php setup|cleanup\n");
    exit(1);
}

// MySQL présent ? Sinon : le scénario réel est signalé indisponible (pas de contournement).
try {
    $root = new PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $host, $port), $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
} catch (Throwable $e) {
    echo json_encode(['ok' => false, 'raison' => 'MySQL indisponible : ' . $e->getMessage()]) . PHP_EOL;
    exit(0);
}

$root->exec("DROP DATABASE IF EXISTS `{$dbName}`");
$root->exec("CREATE DATABASE `{$dbName}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo = new PDO("mysql:dbname={$dbName};charset=utf8mb4", $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
foreach (glob($projectRoot . '/database/migrations/*.sql') ?: [] as $file) {
    $pdo->exec((string) file_get_contents($file));
}

$entreprise = '11111111-1111-4111-8111-111111111111';
$admin = '22222222-2222-4222-8222-222222222222';
$chauffeur = '33333333-3333-4333-8333-333333333333';

// Recette M4d : dépôt à Gerland (69007), aucun arrêt à la même adresse ;
// points de tournée à 2 à 6 km (Bellecour, Bouchut, Garibaldi).
$pdo->prepare('INSERT INTO entreprises (id, nom, depot_label, depot_lat, depot_lng, heure_depart_habituelle, duree_magasin_min, duree_boutique_min) VALUES (?, ?, ?, ?, ?, ?, 20, 5)')
    ->execute([$entreprise, 'Prime Test', 'Dépôt Gerland', 45.7350, 4.8420, '05:00:00']);

$insertUser = $pdo->prepare(
    'INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)'
);
$insertUser->execute([$admin, $entreprise, 'Admin Test', 'admin@test.fr', password_hash('MotDePasseAdmin1', PASSWORD_DEFAULT), 'admin']);
$insertUser->execute([$chauffeur, $entreprise, 'Karim B.', 'karim@test.fr', password_hash('MotDePasseKarim2', PASSWORD_DEFAULT), 'chauffeur']);

// Tournée type « Tournée 1 » : 3 lieux (2 magasins, 1 boutique, un créneau).
$type1 = '44444444-4444-4444-8444-444444444444';
$type2 = '55555555-5555-4555-8555-555555555555';
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')
    ->execute([$type1, $entreprise, 'Tournée 1']);
$pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')
    ->execute([$type2, $entreprise, 'Tournée 2']);

$insertLieu = $pdo->prepare(
    'INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type, enseigne, creneau_debut, creneau_fin)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
$insertLien = $pdo->prepare('INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, ?)');
$lieux = [
    ['66666661-6666-4661-8661-666666666661', 'Carrefour City Garibaldi', '12 Rue Garibaldi, 69003 Lyon', 45.7578, 4.8522, 'magasin', 'carrefour-city', '07:00:00', '10:00:00'],
    ['66666662-6666-4662-8662-666666666662', 'Franprix Bellecour', '8 Place Bellecour, 69002 Lyon', 45.7577, 4.8320, 'magasin', 'franprix', null, null],
    ['66666663-6666-4663-8663-666666666663', 'Boutique Part-Dieu', '17 Rue du Docteur Bouchut, 69003 Lyon', 45.7620, 4.8550, 'boutique', null, null, null],
];
foreach ($lieux as $index => $lieu) {
    $insertLieu->execute([$lieu[0], $entreprise, $lieu[1], $lieu[2], $lieu[3], $lieu[4], $lieu[5], $lieu[6], $lieu[7], $lieu[8]]);
    $insertLien->execute([$type1, $lieu[0], $index + 1]);
}
// « Tournée 2 » : les deux magasins, affectée demain.
foreach (array_slice($lieux, 0, 2) as $index => $lieu) {
    $insertLien->execute([$type2, $lieu[0], $index + 1]);
}

// Affectations : « Tournée 1 » aujourd'hui (départ 05:00), « Tournée 2 » demain.
$aujourdhui = date('Y-m-d');
$demain = date('Y-m-d', time() + 86400);
$pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu) VALUES (?, ?, ?, ?, ?, ?)')
    ->execute(['77777771-7777-4771-8771-777777777771', $entreprise, $aujourdhui, $type1, $chauffeur, '05:00:00']);
$pdo->prepare('INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, depart_prevu) VALUES (?, ?, ?, ?, ?, ?)')
    ->execute(['77777772-7777-4772-8772-777777777772', $entreprise, $demain, $type2, $chauffeur, '05:30:00']);

// Configuration de test : base prime_logistics_home_test, origine du port de test.
$portTest = 8021;
$phpConfig = <<<'PHP'
<?php
return [
    'app' => [
        // Comme config/config.php : env prod (le décor de démonstration dev
        // ne doit pas remplir le téléphone d'un compte réel).
        'env' => 'prod',
        'allowed_origins' => ['http://127.0.0.1:%PORT%'],
        'allow_test_tunnels' => false,
        'public_url' => '',
        'timezone' => 'Europe/Paris',
    ],
    'osrm' => ['base_url' => '%OSRM%', 'global_min_interval_s' => 0.0],
    'map' => [
        // Correctif A4 : mêmes tuiles que la recette (CARTO Positron, style gris).
        // La clé de config/config.php est lue à l'exécution (%MAPKEY%, lecture
        // seule, jamais copiée dans le dépôt) pour que le fond de carte réel
        // s'affiche dans les captures ; sans clé, repli OSM automatique.
        'tiles_url' => 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
        'attribution' => '© OpenStreetMap contributors © CARTO',
        'api_key' => '%MAPKEY%',
        'fallback_url' => 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    ],
    'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
    'ai' => ['enabled' => false],
    // Clés imbriquées : Config::get('rate_limit.auth.login') lit ['auth']['login'] (une clé littérale « auth.login » n'était jamais lue).
    'rate_limit' => ['auth' => ['login' => 200, 'login_compte' => 100]],
    'db' => [
        'host' => '%HOST%',
        'port' => %DBPORT%,
        'name' => '%DBNAME%',
        'user' => '%USER%',
        'password' => '%PASSWORD%',
    ],
];
PHP;
// Recette M4d : OSRM public s'il répond, sinon stub local (recapturé dans le
// compte rendu : « TSP PHP réel, OSRM simulé (stub) » tant que le stub est utilisé).
$osrmUrl = 'http://127.0.0.1:5059';
$osrmPublic = @fsockopen('router.project-osrm.org', 80, $errno, $errstr, 3.0);
if ($osrmPublic !== false) {
    fclose($osrmPublic);
    $osrmUrl = 'http://router.project-osrm.org';
}

$phpConfig = str_replace(
    ['%PORT%', '%HOST%', '%DBPORT%', '%DBNAME%', '%USER%', '%PASSWORD%', '%MAPKEY%', '%OSRM%'],
    [(string) $portTest, $host, (string) $port, $dbName, $user, $pass, (string) ($rootConfig['map']['api_key'] ?? ''), $osrmUrl],
    $phpConfig
);
file_put_contents($configFile, $phpConfig);

echo json_encode([
    'ok' => true,
    'port' => $portTest,
    'config' => $configFile,
    'osrm' => $osrmUrl,
    'chauffeur' => ['email' => 'karim@test.fr', 'password' => 'MotDePasseKarim2'],
    'admin' => ['email' => 'admin@test.fr', 'password' => 'MotDePasseAdmin1'],
]) . PHP_EOL;
