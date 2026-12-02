<?php
declare(strict_types=1);

/**
 * Applique, dans l'ordre, les migrations manquantes de database/migrations/.
 * Usage : php scripts/migrate.php [--name=prime_logistics_test]
 * (ligne de commande uniquement ; refuse l'exécution web).
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Support\Database;

$nameArg = '';
foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--name=')) {
        $nameArg = substr($arg, 7);
    }
}

$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    fwrite(STDERR, "config/config.php absent.\n");
    exit(1);
}
$config = require $configPath;
if (!Database::available($config)) {
    fwrite(STDERR, "Bloc `db` absent : rien à migrer (mode sans compte).\n");
    exit(0);
}

try {
    $pdo = Database::get($config);
} catch (Throwable $e) {
    fwrite(STDERR, 'Connexion MySQL impossible : ' . $e->getMessage() . "\n");
    exit(1);
}

if ($nameArg !== '') {
    $pdo->exec(sprintf(
        'CREATE DATABASE IF NOT EXISTS `%s` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
        str_replace('`', '', $nameArg)
    ));
    $pdo->exec('USE `' . str_replace('`', '', $nameArg) . '`');
}

$pdo->exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(20) NOT NULL,
        applique_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
);

$applied = $pdo->query('SELECT version FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN);

$directory = __DIR__ . '/../database/migrations';
$files = glob($directory . DIRECTORY_SEPARATOR . '*.sql') ?: [];
sort($files);

if ($files === []) {
    echo "Aucune migration trouvée.\n";
    exit(0);
}

foreach ($files as $file) {
    $version = basename($file, '.sql');
    if (in_array($version, $applied, true)) {
        echo $version . " — déjà appliquée\n";
        continue;
    }
    $sql = file_get_contents($file);
    if ($sql === false) {
        fwrite(STDERR, $version . " — fichier illisible\n");
        exit(1);
    }
    try {
        $pdo->exec($sql);
        $statement = $pdo->prepare('INSERT INTO schema_migrations (version) VALUES (?)');
        $statement->execute([$version]);
        echo $version . " — appliquée\n";
    } catch (Throwable $e) {
        fwrite(STDERR, $version . " — ÉCHEC : " . $e->getMessage() . "\n");
        exit(1);
    }
}

echo "Migrations à jour.\n";
