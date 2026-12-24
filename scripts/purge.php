<?php
declare(strict_types=1);

/**
 * Purge des données anciennes (V1.2, prévue pour une tâche planifiée IONOS) :
 * - positions de plus de 12 mois (arrets.arrivee_lat/lng, fin_lat/lng ;
 *   evenements.contenu `lat`/`lng` et tracés `data.plan.legs` / `data.legs`) ;
 * - dernière position des tournées abandonnées (tournees.derniere_*) — audit SEC-12 ;
 * - sessions expirées ;
 * - tentatives de connexion de plus de 30 jours ;
 * - affectations passées jamais démarrées → « non_faite » (audit SEC-09 : la
 *   mise à jour n'a plus lieu sur les lectures en mode aperçu) ;
 * - caches fichiers expirés, compteurs de limitation obsolètes et journaux de
 *   plus de 30 jours (audit PERF-04 : quota d'inodes de l'hébergement mutualisé).
 * Option --fichiers-seulement : seulement la purge des fichiers (sans base).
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

use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Services\Livraison\Activites;

$nameArg = '';
$moisArg = 12;
$fichiersSeulement = false;
foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--name=')) {
        $nameArg = substr($arg, 7);
    } elseif (str_starts_with($arg, '--mois=')) {
        $moisArg = max(1, (int) substr($arg, 7));
    } elseif ($arg === '--fichiers-seulement') {
        $fichiersSeulement = true;
    }
}

// Audit PERF-04 : fichiers du stockage (aucune donnée métier ; jamais storage/cache/traffic,
// qui porte le compteur mensuel TomTom, ni storage/backups).
$storage = __DIR__ . '/../storage';
$fichiersPurges = 0;
foreach (['autocomplete', 'explicit', 'geocode', 'prediction', 'route-legs', 'search'] as $dossier) {
    $fichiersPurges += FileCache::purgerExpires($storage . '/cache/' . $dossier);
}
$fichiersPurges += FileCache::purgerAnciens($storage . '/cache/rate-limit', 86400, '.json');
$fichiersPurges += FileCache::purgerAnciens($storage . '/logs', 30 * 86400, '.log');
// Journal des lenteurs (lot 7) : fichiers tournants lent.log.1 et lent.log.2.
foreach ([.1, .2] as $suffixe) {
    $fichiersPurges += FileCache::purgerAnciens($storage . "/logs", 30 * 86400, "lent.log" . $suffixe);
}
if ($fichiersSeulement) {
    printf("Purge des fichiers effectuée — %d fichier(s) supprimé(s).\n", $fichiersPurges);
    exit(0);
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

// 2 bis. Audit SEC-12 : tracés (géométries) des plans de départ anciens.
$traces = $pdo->prepare(
    "UPDATE evenements
     SET contenu = JSON_REMOVE(contenu, '\$.data.plan.legs')
     WHERE recu_le < :cutoff
       AND JSON_CONTAINS_PATH(contenu, 'one', '\$.data.plan.legs')"
);
$traces->execute(['cutoff' => $cutoffPositions]);
$evenementsPurges += $traces->rowCount();
$traces = $pdo->prepare(
    "UPDATE evenements
     SET contenu = JSON_REMOVE(contenu, '\$.data.legs')
     WHERE recu_le < :cutoff
       AND JSON_CONTAINS_PATH(contenu, 'one', '\$.data.legs')"
);
$traces->execute(['cutoff' => $cutoffPositions]);
$evenementsPurges += $traces->rowCount();

// 2 ter. Audit SEC-12 : dernière position connue des tournées anciennes,
// y compris celles dont la fin n'a jamais été reçue.
$dernieres = $pdo->prepare(
    'UPDATE tournees
     SET derniere_lat = NULL, derniere_lng = NULL, derniere_position_le = NULL
     WHERE COALESCE(fin_reelle, depart_reel, TIMESTAMP(date)) < :cutoff
       AND (derniere_lat IS NOT NULL OR derniere_lng IS NOT NULL OR derniere_position_le IS NOT NULL)'
);
try {
    $dernieres->execute(['cutoff' => $cutoffPositions]);
    $tourneesPurgees = $dernieres->rowCount();
} catch (PDOException) {
    $tourneesPurgees = 0; // migration 003 non appliquée : colonnes absentes
}

// 2 quater. Affectations passées jamais démarrées (toutes entreprises).
$nonFaites = $pdo->prepare(
    "UPDATE affectations SET statut = 'non_faite' WHERE statut = 'prevue' AND date < CURDATE()"
);
$nonFaites->execute();

// 2 quinquies. V1.7.0.1 : colis de plus de 12 mois (option --mois).
// V1.7.0.3 : les bacs des tournées à conservation longue suivent la durée des fiches.
$listeLongues = "'" . implode("', '", Activites::codesConservationLongue()) . "'"; // codes fixes du registre
try {
    $colis = $pdo->prepare(
        "DELETE u FROM unites u
         LEFT JOIN tournees t ON t.id = u.tournee_id
         JOIN entreprises e ON e.id = u.entreprise_id
         WHERE IF(COALESCE(t.activite, IF(u.nature = 'bac', e.activite, '')) IN ($listeLongues),
                  u.date < DATE_SUB(CURDATE(), INTERVAL e.fiches_conservation_ans YEAR),
                  u.date < :cutoff)"
    );
    $colis->execute(['cutoff' => substr($cutoffPositions, 0, 10)]);
    $colisPurges = $colis->rowCount();
} catch (PDOException) {
    $colisPurges = 0; // migrations 026 à 029 non appliquées
}
// Signalements clos : effacés après la durée des fiches ; un signalement ouvert, jamais.
try {
    $pdo->exec(
        "DELETE s FROM signalements s JOIN entreprises e ON e.id = s.entreprise_id
         WHERE s.statut = 'clos' AND s.releve_le < DATE_SUB(NOW(), INTERVAL e.fiches_conservation_ans YEAR)"
    );
} catch (PDOException) {
    // migration 029 non appliquée
}

// 3. Sessions expirées.
$sessions = $pdo->prepare('DELETE FROM sessions WHERE expire_le < NOW()');
$sessions->execute();
$sessionsPurgees = $sessions->rowCount();

// 4. Tentatives de connexion de plus de 30 jours.
$tentatives = $pdo->prepare('DELETE FROM tentatives_connexion WHERE cree_le < :cutoff');
$tentatives->execute(['cutoff' => $cutoffTentatives]);
$tentativesPurgees = $tentatives->rowCount();

// 5. V1.4 : purge des médias expirés selon `photos_conservation_j`.
define('PRIME_PURGE_GLOBALE', true);
require_once __DIR__ . '/purge-medias.php';
$mediasRes = plPurgerMedias($pdo, dirname(__DIR__) . '/storage/medias', false);

printf(
    "Purge effectuée — positions : %d arrêt(s), %d événement(s), %d tournée(s) ; sessions expirées : %d ; tentatives de connexion : %d ; fichiers : %d ; médias : %d fichier(s) (%d octets) ; colis : %d.\n",
    $arretsPurges,
    $evenementsPurges,
    $tourneesPurgees,
    $sessionsPurgees,
    $tentativesPurgees,
    $fichiersPurges,
    $mediasRes['fichiers'],
    $mediasRes['octets'],
    $colisPurges
);
