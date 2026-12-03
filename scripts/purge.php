<?php
declare(strict_types=1);

/**
 * Purge des données anciennes (V1.2, prévue pour une tâche planifiée IONOS) :
 * - positions de plus de 12 mois (arrets.arrivee_lat/lng, fin_lat/lng ;
 *   evenements.contenu `lat`/`lng`) ;
 * - sessions expirées ;
 * - tentatives de connexion de plus de 30 jours.
 *
 * Usage : php scripts/purge.php [--name=prime_logistics_test] [--mois=12]
 * (ligne de commande uniquement ; refuse l'exécution web).
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Support\Database;

$nameArg = '';
$moisArg = 12;
foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--name=')) {
        $nameArg = substr($arg, 7);
    } elseif (str_starts_with($arg, '--mois=')) {
        $moisArg = max(1, (int) substr($arg, 7));
    }
}

$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    fwrite(STDERR, "config/config.php absent.\n");
    exit(1);
}
$config = require $configPath;
if ($nameArg !== '') {
    $config['db']['name'] = $nameArg;
}
if (!Database::available($config)) {
    fwrite(STDERR, "Bloc `db` absent : rien à purger (mode sans compte).\n");
    exit(0);
}

try {
    $pdo = Database::get($config);
} catch (Throwable $e) {
    fwrite(STDERR, 'Connexion MySQL impossible : ' . $e->getMessage() . "\n");
    exit(1);
}

// Dates de coupure : positions en mois, tentatives en jours (30 jours fixes).
$cutoffPositions = (new DateTimeImmutable('now'))->modify("-{$moisArg} months")->format('Y-m-d H:i:s');
$cutoffTentatives = (new DateTimeImmutable('now'))->modify('-30 days')->format('Y-m-d H:i:s');

// 1. Positions des arrêts des tournées terminées depuis plus de 12 mois.
$arrets = $pdo->prepare(
    'UPDATE arrets a JOIN tournees t ON a.tournee_id = t.id
     SET a.arrivee_lat = NULL, a.arrivee_lng = NULL, a.fin_lat = NULL, a.fin_lng = NULL
     WHERE COALESCE(t.depart_reel, t.fin_reelle, TIMESTAMP(t.date)) < :cutoff
       AND (a.arrivee_lat IS NOT NULL OR a.fin_lat IS NOT NULL)'
);
$arrets->execute(['cutoff' => $cutoffPositions]);
$arretsPurges = $arrets->rowCount();

// 2. Positions des événements anciens (le reste du contenu est conservé).
$evenements = $pdo->prepare(
    "UPDATE evenements
     SET contenu = JSON_REMOVE(contenu, '\$.lat', '\$.lng')
     WHERE recu_le < :cutoff
       AND JSON_TYPE(JSON_EXTRACT(contenu, '\$.lat')) IS NOT NULL"
);
$evenements->execute(['cutoff' => $cutoffPositions]);
$evenementsPurges = $evenements->rowCount();

// 3. Sessions expirées.
$sessions = $pdo->prepare('DELETE FROM sessions WHERE expire_le < NOW()');
$sessions->execute();
$sessionsPurgees = $sessions->rowCount();

// 4. Tentatives de connexion de plus de 30 jours.
$tentatives = $pdo->prepare('DELETE FROM tentatives_connexion WHERE cree_le < :cutoff');
$tentatives->execute(['cutoff' => $cutoffTentatives]);
$tentativesPurgees = $tentatives->rowCount();

printf(
    "Purge effectuée — positions : %d arrêt(s), %d événement(s) ; sessions expirées : %d ; tentatives de connexion : %d.\n",
    $arretsPurges,
    $evenementsPurges,
    $sessionsPurgees,
    $tentativesPurgees
);
