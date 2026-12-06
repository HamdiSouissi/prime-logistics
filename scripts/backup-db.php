<?php
declare(strict_types=1);

/**
 * Sauvegarde MySQL automatisable (audit PERF-06) — pour une tâche planifiée IONOS.
 *
 * - Dump SQL complet (structure + données) en PHP pur via PDO : aucun besoin de
 *   mysqldump sur l'hébergement mutualisé.
 * - Compressé (gzip) dans storage/backups/ (hors de public/, jamais servi).
 * - Chiffré en AES-256-GCM si `backup.key` est renseignée dans config/config.php
 *   (32 caractères ou plus) : fichier .sql.gz.enc, le .sql.gz en clair est supprimé.
 * - Rotation : seules les `backup.keep` dernières sauvegardes sont gardées (14 par défaut).
 *
 * Usage : php scripts/backup-db.php [--name=autre_base] [--keep=14]
 * Restauration : voir docs/DEPLOIEMENT-IONOS.md (« Sauvegarde et reprise »).
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Support\Database;

$configPath = getenv('PRIME_LOGISTICS_CONFIG') ?: __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    fwrite(STDERR, "config/config.php absent.\n");
    exit(1);
}
$config = require $configPath;
$keep = max(1, (int) ($config['backup']['keep'] ?? 14));
foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--name=')) {
        $config['db']['name'] = substr($arg, 7);
    } elseif (str_starts_with($arg, '--keep=')) {
        $keep = max(1, (int) substr($arg, 7));
    }
}
if (!Database::available($config)) {
    fwrite(STDERR, "Bloc `db` absent : rien à sauvegarder (mode sans compte).\n");
    exit(0);
}
try {
    $pdo = Database::get($config);
} catch (Throwable $e) {
    fwrite(STDERR, 'Connexion MySQL impossible : ' . $e->getMessage() . "\n");
    exit(1);
}

$dossier = __DIR__ . '/../storage/backups';
if (!is_dir($dossier) && !mkdir($dossier, 0750, true) && !is_dir($dossier)) {
    fwrite(STDERR, "Dossier storage/backups impossible à créer.\n");
    exit(1);
}
$base = (string) $config['db']['name'];
$nom = sprintf('db-%s-%s.sql.gz', preg_replace('/[^A-Za-z0-9_-]/', '_', $base), date('Ymd-His'));
$chemin = $dossier . DIRECTORY_SEPARATOR . $nom;

$gz = gzopen($chemin, 'wb6');
if ($gz === false) {
    fwrite(STDERR, "Écriture impossible : {$chemin}\n");
    exit(1);
}
$ecrire = static function (string $texte) use ($gz): void {
    gzwrite($gz, $texte);
};

$ecrire("-- Prime Logistics — sauvegarde de `{$base}` du " . date('Y-m-d H:i:s') . "\n");
$ecrire("SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\nSET UNIQUE_CHECKS = 0;\n\n");

$tables = $pdo->query('SHOW FULL TABLES WHERE Table_type = \'BASE TABLE\'')->fetchAll(PDO::FETCH_NUM);
$lignesTotal = 0;
foreach ($tables as [$table]) {
    $table = (string) $table;
    $echappee = '`' . str_replace('`', '``', $table) . '`';
    $creation = $pdo->query('SHOW CREATE TABLE ' . $echappee)->fetch(PDO::FETCH_NUM);
    $ecrire("DROP TABLE IF EXISTS {$echappee};\n" . $creation[1] . ";\n\n");

    $requete = $pdo->query('SELECT * FROM ' . $echappee, PDO::FETCH_ASSOC);
    $lot = [];
    $colonnes = null;
    foreach ($requete as $ligne) {
        $colonnes ??= '(' . implode(', ', array_map(static fn (string $c): string => '`' . str_replace('`', '``', $c) . '`', array_keys($ligne))) . ')';
        $lot[] = '(' . implode(', ', array_map(static function (mixed $valeur) use ($pdo): string {
            if ($valeur === null) {
                return 'NULL';
            }
            if (is_int($valeur) || is_float($valeur)) {
                return (string) $valeur;
            }

            return $pdo->quote((string) $valeur);
        }, $ligne)) . ')';
        $lignesTotal++;
        if (count($lot) >= 200) {
            $ecrire("INSERT INTO {$echappee} {$colonnes} VALUES\n" . implode(",\n", $lot) . ";\n");
            $lot = [];
        }
    }
    if ($lot !== []) {
        $ecrire("INSERT INTO {$echappee} {$colonnes} VALUES\n" . implode(",\n", $lot) . ";\n");
    }
    $ecrire("\n");
}
$ecrire("SET FOREIGN_KEY_CHECKS = 1;\nSET UNIQUE_CHECKS = 1;\n");
gzclose($gz);

// Chiffrement optionnel (AES-256-GCM, clé dérivée par SHA-256 de backup.key).
$cle = (string) ($config['backup']['key'] ?? '');
if ($cle !== '') {
    if (strlen($cle) < 32 || !function_exists('openssl_encrypt')) {
        fwrite(STDERR, "backup.key trop courte (32 caractères minimum) ou OpenSSL absent : sauvegarde laissée non chiffrée.\n");
    } else {
        $clair = (string) file_get_contents($chemin);
        $iv = random_bytes(12);
        $tag = '';
        $chiffre = openssl_encrypt($clair, 'aes-256-gcm', hash('sha256', $cle, true), OPENSSL_RAW_DATA, $iv, $tag);
        if ($chiffre === false) {
            fwrite(STDERR, "Chiffrement impossible : sauvegarde laissée non chiffrée.\n");
        } else {
            // Format : « PLBK1 » + IV (12 o) + tag (16 o) + données.
            file_put_contents($chemin . '.enc', 'PLBK1' . $iv . $tag . $chiffre, LOCK_EX);
            unlink($chemin);
            $chemin .= '.enc';
        }
    }
}
@chmod($chemin, 0640);

// Rotation : on garde les $keep plus récentes.
$fichiers = glob($dossier . DIRECTORY_SEPARATOR . 'db-*.sql.gz*') ?: [];
usort($fichiers, static fn (string $a, string $b): int => filemtime($b) <=> filemtime($a));
foreach (array_slice($fichiers, $keep) as $ancien) {
    @unlink($ancien);
}

printf("Sauvegarde effectuée — %d table(s), %d ligne(s) : %s\n", count($tables), $lignesTotal, basename($chemin));
