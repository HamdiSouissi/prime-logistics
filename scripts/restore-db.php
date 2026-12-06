<?php
declare(strict_types=1);

/**
 * Restauration d'une sauvegarde produite par scripts/backup-db.php (audit PERF-06).
 *
 * Usage : php scripts/restore-db.php storage/backups/db-....sql.gz[.enc] [--name=base_cible] --oui
 * Sans --oui, le script affiche seulement ce qu'il ferait (aucune écriture).
 * ATTENTION : les tables de la base cible sont remplacées (DROP TABLE + recréation).
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Support\Database;

$fichier = null;
$confirme = false;
$nomCible = '';
foreach (array_slice($argv, 1) as $arg) {
    if ($arg === '--oui') {
        $confirme = true;
    } elseif (str_starts_with($arg, '--name=')) {
        $nomCible = substr($arg, 7);
    } else {
        $fichier = $arg;
    }
}
if ($fichier === null || !is_file($fichier)) {
    fwrite(STDERR, "Usage : php scripts/restore-db.php <sauvegarde.sql.gz[.enc]> [--name=base] --oui\n");
    exit(1);
}
$configPath = getenv('PRIME_LOGISTICS_CONFIG') ?: __DIR__ . '/../config/config.php';
$config = require $configPath;
if ($nomCible !== '') {
    $config['db']['name'] = $nomCible;
}

$donnees = (string) file_get_contents($fichier);
if (str_starts_with($donnees, 'PLBK1')) {
    $cle = (string) ($config['backup']['key'] ?? '');
    $clair = openssl_decrypt(substr($donnees, 33), 'aes-256-gcm', hash('sha256', $cle, true), OPENSSL_RAW_DATA, substr($donnees, 5, 12), substr($donnees, 17, 16));
    if ($clair === false) {
        fwrite(STDERR, "Déchiffrement impossible : backup.key incorrecte ou fichier altéré.\n");
        exit(1);
    }
    $donnees = $clair;
}
$sql = gzdecode($donnees);
if ($sql === false) {
    fwrite(STDERR, "Fichier gzip illisible.\n");
    exit(1);
}

$tables = preg_match_all('/^CREATE TABLE `([^`]+)`/m', $sql, $m) ? $m[1] : [];
printf("Sauvegarde : %s — %d table(s) : %s\nBase cible : %s\n", basename($fichier), count($tables), implode(', ', $tables), (string) $config['db']['name']);
if (!$confirme) {
    echo "Simulation seulement. Relancez avec --oui pour restaurer.\n";
    exit(0);
}

$pdo = Database::get($config);
$pdo->exec($sql);
echo "Restauration terminée.\n";
