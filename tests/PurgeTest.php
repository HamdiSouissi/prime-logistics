<?php
declare(strict_types=1);

/**
 * V1.2 M4d — purge des données anciennes (scripts/purge.php) :
 * positions de plus de 12 mois effacées, positions récentes conservées,
 * sessions expirées et tentatives de connexion de plus de 30 jours supprimées.
 * Base dédiée prime_logistics_purge_test. MySQL absent : suite ignorée.
 */
require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Support\Database;

$checks = 0;
$failures = 0;
function check(string $label, bool $ok, string $detail = ''): void
{
    global $checks, $failures;
    $checks++;
    if (!$ok) {
        $failures++;
        echo 'ÉCHEC ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;

        return;
    }
    echo 'OK ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
}

$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    echo "MySQL indisponible : suite ignorée (config/config.php absent)\n";
    exit(0);
}
$config = require $configPath;
if (!Database::available($config)) {
    echo "MySQL indisponible : suite ignorée (bloc `db` absent)\n";
    exit(0);
}
try {
    $root = new PDO(
        sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $config['db']['host'] ?? '127.0.0.1', (int) ($config['db']['port'] ?? 3306)),
        (string) ($config['db']['user'] ?? 'root'),
        (string) ($config['db']['password'] ?? ''),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );
} catch (Throwable $e) {
    echo "MySQL indisponible : suite ignorée (" . $e->getMessage() . ")\n";
    exit(0);
}

$testDb = 'prime_logistics_purge_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$command = escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(__DIR__ . '/../scripts/purge.php')
    . ' --name=' . escapeshellarg($testDb);

try {
    // Base migrée par le script de migration (même chaîne de connexion).
    shell_exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(__DIR__ . '/../scripts/migrate.php')
        . ' --name=' . escapeshellarg($testDb) . ' 2>&1');

    $pdo = new PDO('mysql:dbname=' . $testDb . ';charset=utf8mb4',
        (string) ($config['db']['user'] ?? 'root'),
        (string) ($config['db']['password'] ?? ''),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);

    $entreprise = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    $chauffeur = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    $pdo->exec("INSERT INTO entreprises (id, nom) VALUES ('{$entreprise}', 'Purge Test')");
    $pdo->exec("INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role)
        VALUES ('{$chauffeur}', '{$entreprise}', 'Karim', 'karim@test.fr', 'x', 'chauffeur')");

    // Tournée ancienne (13 mois) et récente.
    $ancienne = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    $recente = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    $dateAncienne = (new DateTimeImmutable('now'))->modify('-13 months')->format('Y-m-d');
    $dateRecente = date('Y-m-d');
    $pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, date, depart_reel) VALUES (?, ?, ?, ?, ?)')
        ->execute([$ancienne, $entreprise, $chauffeur, $dateAncienne, $dateAncienne . ' 05:00:00']);
    $pdo->prepare('INSERT INTO tournees (id, entreprise_id, chauffeur_id, date, depart_reel) VALUES (?, ?, ?, ?, ?)')
        ->execute([$recente, $entreprise, $chauffeur, $dateRecente, $dateRecente . ' 05:00:00']);

    // Lieu de rattachement (arrets.lieu_id est NOT NULL).
    $lieu = '66666666-6666-4666-8666-666666666666';
    $pdo->prepare('INSERT INTO lieux (id, entreprise_id, nom, adresse, lat, lng, type) VALUES (?, ?, ?, ?, 45.75, 4.85, ?)')
        ->execute([$lieu, $entreprise, 'Carrefour Test', '12 Rue Garibaldi, 69003 Lyon', 'magasin']);

    // Arrêt de chaque tournée avec positions.
    $pdo->prepare('INSERT INTO arrets (id, tournee_id, entreprise_id, lieu_id, position, arrivee_lat, arrivee_lng, fin_lat, fin_lng)
        VALUES (?, ?, ?, ?, 1, 45.75, 4.85, 45.75, 4.85)')
        ->execute(['eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', $ancienne, $entreprise, $lieu]);
    $pdo->prepare('INSERT INTO arrets (id, tournee_id, entreprise_id, lieu_id, position, arrivee_lat, arrivee_lng, fin_lat, fin_lng)
        VALUES (?, ?, ?, ?, 1, 45.75, 4.85, 45.75, 4.85)')
        ->execute(['ffffffff-ffff-4fff-8fff-ffffffffffff', $recente, $entreprise, $lieu]);

    // Événements : ancien avec position, récent avec position, ancien sans position.
    $pdo->prepare("INSERT INTO evenements (id, entreprise_id, utilisateur_id, type, contenu, recu_le)
        VALUES (?, ?, ?, 'arrivee', ?, ?)")
        ->execute([
            '11111111-1111-4111-8111-111111111111', $entreprise, $chauffeur,
            json_encode(['lat' => 45.75, 'lng' => 4.85, 'stopId' => 'x']),
            (new DateTimeImmutable('now'))->modify('-13 months')->format('Y-m-d H:i:s'),
        ]);
    $pdo->prepare("INSERT INTO evenements (id, entreprise_id, utilisateur_id, type, contenu, recu_le)
        VALUES (?, ?, ?, 'arrivee', ?, ?)")
        ->execute([
            '22222222-2222-4222-8222-222222222222', $entreprise, $chauffeur,
            json_encode(['lat' => 45.75, 'lng' => 4.85, 'stopId' => 'y']),
            date('Y-m-d H:i:s'),
        ]);
    $pdo->prepare("INSERT INTO evenements (id, entreprise_id, utilisateur_id, type, contenu, recu_le)
        VALUES (?, ?, ?, 'depart', ?, ?)")
        ->execute([
            '33333333-3333-4333-8333-333333333333', $entreprise, $chauffeur,
            json_encode(['at' => '2026-12-01T05:00:00']),
            (new DateTimeImmutable('now'))->modify('-13 months')->format('Y-m-d H:i:s'),
        ]);

    // Audit SEC-12 : dernière position d'une tournée ancienne jamais terminée,
    // et tracé (data.plan.legs) d'un départ ancien.
    $pdo->prepare('UPDATE tournees SET derniere_lat = 45.7, derniere_lng = 4.8, derniere_position_le = ? WHERE id = ?')
        ->execute([$dateAncienne . ' 06:00:00', $ancienne]);
    $pdo->prepare('UPDATE tournees SET derniere_lat = 45.7, derniere_lng = 4.8, derniere_position_le = NOW() WHERE id = ?')
        ->execute([$recente]);
    $pdo->prepare("INSERT INTO evenements (id, entreprise_id, utilisateur_id, type, contenu, recu_le)
        VALUES (?, ?, ?, 'depart', ?, ?)")
        ->execute([
            '55555555-5555-4555-8555-555555555555', $entreprise, $chauffeur,
            json_encode(['data' => ['plan' => ['duree_s' => 3600, 'legs' => [['geometry' => [[4.8, 45.7], [4.81, 45.71]]]]]]]),
            (new DateTimeImmutable('now'))->modify('-13 months')->format('Y-m-d H:i:s'),
        ]);
    // Audit SEC-09 : affectation passée jamais démarrée → « non_faite » par la tâche de nuit.
    $typeId = '77777777-7777-4777-8777-777777777777';
    $pdo->prepare('INSERT INTO tournees_types (id, entreprise_id, nom) VALUES (?, ?, ?)')->execute([$typeId, $entreprise, 'T1']);
    $pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, tournee_type_id, chauffeur_id, statut) VALUES (?, ?, ?, ?, ?, 'prevue')")
        ->execute(['88888888-8888-4888-8888-888888888888', $entreprise, (new DateTimeImmutable('-2 days'))->format('Y-m-d'), $typeId, $chauffeur]);
    // Audit PERF-04 : fichiers de cache expirés / valides.
    $cacheDir = __DIR__ . '/../storage/cache/search';
    @mkdir($cacheDir, 0775, true);
    file_put_contents($cacheDir . '/purge-test-expire.json', json_encode(['expires_at' => time() - 10, 'value' => 1]));
    file_put_contents($cacheDir . '/purge-test-valide.json', json_encode(['expires_at' => time() + 3600, 'value' => 1]));

    // Sessions : une expirée, une valide. Tentatives : ancienne, récente.
    $pdo->exec("INSERT INTO sessions (id, utilisateur_id, token_hash, expire_le)
        VALUES ('44444444-4444-4444-8444-444444444441', '{$chauffeur}', 'h1', (NOW() - INTERVAL 1 HOUR))");
    $pdo->exec("INSERT INTO sessions (id, utilisateur_id, token_hash, expire_le)
        VALUES ('44444444-4444-4444-8444-444444444442', '{$chauffeur}', 'h2', (NOW() + INTERVAL 1 DAY))");
    $pdo->exec("INSERT INTO tentatives_connexion (email, ip, cree_le)
        VALUES ('a@t.fr', '127.0.0.1', (NOW() - INTERVAL 40 DAY))");
    $pdo->exec("INSERT INTO tentatives_connexion (email, ip, cree_le)
        VALUES ('a@t.fr', '127.0.0.1', NOW())");

    // Exécution de la purge.
    $output = shell_exec($command . ' 2>&1');
    check('purge : script exécuté sans erreur', is_string($output) && !str_contains($output, 'Fatal') && !str_contains($output, 'ÉCHEC'), trim((string) $output));

    $positionsAnciennes = $pdo->query("SELECT arrivee_lat, fin_lat FROM arrets WHERE tournee_id = '{$ancienne}'")->fetch(PDO::FETCH_ASSOC);
    check('purge : positions de l’arrêt ancien effacées', $positionsAnciennes !== null
        && $positionsAnciennes['arrivee_lat'] === null && $positionsAnciennes['fin_lat'] === null,
        json_encode($positionsAnciennes));
    $positionsRecentes = $pdo->query("SELECT arrivee_lat, fin_lat FROM arrets WHERE tournee_id = '{$recente}'")->fetch(PDO::FETCH_ASSOC);
    check('purge : positions de l’arrêt récent conservées', $positionsRecentes !== null
        && $positionsRecentes['arrivee_lat'] !== null && $positionsRecentes['fin_lat'] !== null,
        json_encode($positionsRecentes));

    $evenementAncien = $pdo->query("SELECT contenu FROM evenements WHERE id = '11111111-1111-4111-8111-111111111111'")->fetchColumn();
    $contenu = json_decode((string) $evenementAncien, true);
    check('purge : position de l’événement ancien effacée', is_array($contenu)
        && !array_key_exists('lat', $contenu) && !array_key_exists('lng', $contenu)
        && ($contenu['stopId'] ?? null) === 'x', (string) $evenementAncien);
    $evenementRecent = $pdo->query("SELECT contenu FROM evenements WHERE id = '22222222-2222-4222-8222-222222222222'")->fetchColumn();
    $contenuRecent = json_decode((string) $evenementRecent, true);
    check('purge : position de l’événement récent conservée', is_array($contenuRecent)
        && isset($contenuRecent['lat']), (string) $evenementRecent);
    $evenementSansPosition = $pdo->query("SELECT COUNT(*) FROM evenements WHERE id = '33333333-3333-4333-8333-333333333333'")->fetchColumn();
    check('purge : événement ancien sans position non touché', (int) $evenementSansPosition === 1);

    $nbSessions = (int) $pdo->query("SELECT COUNT(*) FROM sessions WHERE token_hash IN ('h1','h2')")->fetchColumn();
    $sessionValide = (int) $pdo->query("SELECT COUNT(*) FROM sessions WHERE token_hash = 'h2'")->fetchColumn();
    check('purge : sessions expirées supprimées, valide conservée', $nbSessions === 1 && $sessionValide === 1, (string) $nbSessions);
    $nbTentatives = (int) $pdo->query('SELECT COUNT(*) FROM tentatives_connexion')->fetchColumn();
    check('purge : tentatives de connexion de plus de 30 jours supprimées', $nbTentatives === 1, (string) $nbTentatives);

    $dernieres = $pdo->query("SELECT id, derniere_lat FROM tournees")->fetchAll(PDO::FETCH_KEY_PAIR);
    check('SEC-12 : dernière position de la tournée ancienne effacée', array_key_exists($ancienne, $dernieres) && $dernieres[$ancienne] === null, json_encode($dernieres));
    check('SEC-12 : dernière position de la tournée récente conservée', ($dernieres[$recente] ?? null) !== null);
    $trace = json_decode((string) $pdo->query("SELECT contenu FROM evenements WHERE id = '55555555-5555-4555-8555-555555555555'")->fetchColumn(), true);
    check('SEC-12 : tracé du départ ancien retiré, reste du plan conservé', is_array($trace)
        && !isset($trace['data']['plan']['legs']) && (int) ($trace['data']['plan']['duree_s'] ?? 0) === 3600, json_encode($trace));
    $statut = $pdo->query("SELECT statut FROM affectations WHERE id = '88888888-8888-4888-8888-888888888888'")->fetchColumn();
    check('SEC-09 : affectation passée jamais démarrée → non_faite', $statut === 'non_faite', (string) $statut);
    check('PERF-04 : cache expiré supprimé, cache valide gardé', !is_file($cacheDir . '/purge-test-expire.json') && is_file($cacheDir . '/purge-test-valide.json'));
    @unlink($cacheDir . '/purge-test-valide.json');
} finally {
    $root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
}

printf("%d assertion(s), %d échec(s).\n", $checks, $failures);
exit($failures === 0 ? 0 : 1);
