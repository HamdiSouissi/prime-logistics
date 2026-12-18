<?php
declare(strict_types=1);

/**
 * Contrôles en LECTURE SEULE de la base de test pour le test de charge (scripts/test-charge.mjs).
 *
 * Usage : php tests/support/charge-controles.php mysql|fiches|snapshot|coherence [fichier-evenements.json]
 * Sortie : un JSON sur stdout. Base de test uniquement (configuration temporaire de home-fixture).
 */
$mode = $argv[1] ?? '';
$cfgFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'prime-logistics-home-config.php';
if (!is_file($cfgFile)) {
    fwrite(STDERR, "Configuration de test absente.\n");
    exit(1);
}
$db = (require $cfgFile)['db'];
if (!str_ends_with((string) $db['name'], '_test')) {
    fwrite(STDERR, "Refus : la base n'est pas une base de test.\n");
    exit(1);
}
$pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'], (int) $db['port'], $db['name']), (string) $db['user'], (string) $db['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$aujourdhui = (new DateTimeImmutable('now', new DateTimeZone('Europe/Paris')))->format('Y-m-d');
$comptes = "(SELECT id FROM utilisateurs WHERE email LIKE '%@charge.test')";
$un = static fn (string $sql, array $p = []): mixed => (function () use ($pdo, $sql, $p) { $s = $pdo->prepare($sql); $s->execute($p); return $s->fetchColumn(); })();

if ($mode === 'mysql') {
    $st = $pdo->query("SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Threads_running','Max_used_connections','Questions','Slow_queries','Aborted_connects')")->fetchAll(PDO::FETCH_KEY_PAIR);
    echo json_encode(array_map('intval', $st)) . PHP_EOL;
    exit(0);
}

if ($mode === 'fiches') {
    // Arrêts qui portent une livraison et des photos (fiches à ouvrir côté bureau).
    echo json_encode($pdo->query('SELECT lv.arret_id, a.tournee_id FROM livraisons lv JOIN arrets a ON a.id = lv.arret_id JOIN medias m ON m.livraison_id = lv.id GROUP BY lv.arret_id, a.tournee_id ORDER BY lv.arret_id')->fetchAll()) . PHP_EOL;
    exit(0);
}

if ($mode === 'snapshot') {
    $arrets = $pdo->query(
        "SELECT a.id, a.tournee_id, a.lieu_id, a.statut, a.arrivee_reelle, a.fin_sur_place, a.duree_s, a.position
         FROM arrets a JOIN tournees t ON t.id = a.tournee_id
         WHERE t.date = '{$aujourdhui}' AND t.chauffeur_id IN {$comptes} ORDER BY a.id"
    )->fetchAll();
    $tournees = $pdo->query(
        "SELECT id, statut, depart_reel, fin_reelle, affectation_id FROM tournees WHERE date = '{$aujourdhui}' AND chauffeur_id IN {$comptes} ORDER BY id"
    )->fetchAll();
    echo json_encode([
        'arrets' => count($arrets), 'tournees' => count($tournees),
        'evenements' => (int) $un("SELECT COUNT(*) FROM evenements WHERE utilisateur_id IN {$comptes}"),
        'arrets_faits' => count(array_filter($arrets, static fn (array $a): bool => $a['statut'] === 'fait')),
        'empreinte' => md5(json_encode([$arrets, $tournees])),
    ]) . PHP_EOL;
    exit(0);
}

if ($mode === 'coherence') {
    $envoyes = [];
    if (isset($argv[2]) && is_file($argv[2])) {
        $envoyes = json_decode((string) file_get_contents($argv[2]), true) ?: [];
    }
    $doublons = $pdo->query(
        'SELECT tournee_id, lieu_id, COUNT(*) AS n FROM arrets WHERE lieu_id IS NOT NULL GROUP BY tournee_id, lieu_id HAVING COUNT(*) > 1 ORDER BY n DESC LIMIT 20'
    )->fetchAll();
    $nbDoublons = (int) $un('SELECT COUNT(*) FROM (SELECT 1 FROM arrets WHERE lieu_id IS NOT NULL GROUP BY tournee_id, lieu_id HAVING COUNT(*) > 1) d');
    // Événements perdus : accusés « recu » ou « doublon » par le serveur mais absents de la table.
    $perdus = [];
    if ($envoyes !== []) {
        $presents = array_flip($pdo->query("SELECT id FROM evenements WHERE utilisateur_id IN {$comptes}")->fetchAll(PDO::FETCH_COLUMN));
        foreach ($envoyes as $e) {
            if (in_array($e['statut'], ['recu', 'doublon'], true) && !isset($presents[$e['id']])) {
                $perdus[] = $e['id'];
            }
        }
    }
    // « Appliqué deux fois » : deux événements arrivée / fin sur place distincts pour le même arrêt.
    $deux = $pdo->query(
        "SELECT tournee_id, type, JSON_UNQUOTE(JSON_EXTRACT(contenu, '$.stopId')) AS arret, COUNT(*) AS n FROM evenements
         WHERE utilisateur_id IN {$comptes} AND type IN ('arrivee', 'fin_sur_place', 'depart', 'fin_tournee') GROUP BY tournee_id, type, arret HAVING COUNT(*) > 1 LIMIT 20"
    )->fetchAll();
    $orphelins = (int) $un("SELECT COUNT(*) FROM arrets a LEFT JOIN tournees t ON t.id = a.tournee_id WHERE t.id IS NULL");
    $faitsSql = (int) $un(
        "SELECT COUNT(*) FROM arrets a JOIN tournees t ON t.id = a.tournee_id WHERE t.date = '{$aujourdhui}' AND t.chauffeur_id IN {$comptes} AND a.statut = 'fait'"
    );
    $tourneesDuJourParChauffeur = $pdo->query(
        "SELECT chauffeur_id, COUNT(*) AS n FROM tournees WHERE date = '{$aujourdhui}' AND chauffeur_id IN {$comptes} GROUP BY chauffeur_id HAVING COUNT(*) > 1"
    )->fetchAll();
    echo json_encode([
        'arrets_doublons_tournee_lieu' => $nbDoublons, 'exemples_doublons' => $doublons,
        'evenements_perdus' => count($perdus), 'ids_perdus' => array_slice($perdus, 0, 10),
        'evenements_appliques_deux_fois' => count($deux), 'exemples_deux_fois' => $deux,
        'arrets_sans_tournee' => $orphelins,
        'arrets_faits_aujourdhui_sql' => $faitsSql,
        'chauffeurs_avec_plusieurs_tournees_aujourdhui' => $tourneesDuJourParChauffeur,
    ], JSON_UNESCAPED_UNICODE) . PHP_EOL;
    exit(0);
}
fwrite(STDERR, "Usage : mysql|fiches|snapshot|coherence\n");
exit(1);
