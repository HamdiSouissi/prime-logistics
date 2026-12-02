<?php
declare(strict_types=1);

/**
 * V1.2 M1 — migrations : base vide → toutes les migrations, puis rejeu sans erreur.
 * Base de test prime_logistics_test (vidée puis recréée par la suite).
 * MySQL absent : la suite s'arrête avec « MySQL indisponible : suite ignorée ».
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
        echo "ÉCHEC " . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;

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

$testDb = 'prime_logistics_test';
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$root->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

// Migrations sur la base de test vide, via le script en sous-processus.
$php = PHP_BINARY;
$command = escapeshellarg($php) . ' ' . escapeshellarg(__DIR__ . '/../scripts/migrate.php')
    . ' --name=' . escapeshellarg($testDb);
$output = shell_exec($command . ' 2>&1');
check('base vide → toutes les migrations appliquées',
    str_contains((string) $output, 'Migrations à jour.')
    && !str_contains((string) $output, 'ÉCHEC'),
    trim((string) $output));

$pdo = new PDO('mysql:dbname=' . $testDb . ';charset=utf8mb4',
    (string) ($config['db']['user'] ?? 'root'),
    (string) ($config['db']['password'] ?? ''),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
$attendues = ['entreprises', 'utilisateurs', 'sessions', 'tentatives_connexion', 'lieux',
    'tournees_types', 'tournees_types_lieux', 'affectations', 'tournees', 'arrets',
    'pauses', 'evenements', 'schema_migrations'];
check('toutes les tables attendues existent', $attendues === array_values(array_intersect($attendues, $tables)),
    implode(',', array_diff($attendues, $tables)));
check('jeu de caractères utf8mb4', str_contains(
    (string) $pdo->query("SELECT CCSA.character_set_name FROM information_schema.`TABLES` T
        JOIN information_schema.`COLLATION_CHARACTER_SET_APPLICABILITY` CCSA
          ON T.TABLE_COLLATION = CCSA.COLLATION_NAME
        WHERE T.TABLE_SCHEMA = 'prime_logistics_test' AND T.TABLE_NAME = 'lieux'")->fetchColumn(),
    'utf8mb4'));

// Rejeu : aucune erreur, aucune nouvelle application.
$output2 = shell_exec($command . ' 2>&1');
check('rejeu sans erreur', str_contains((string) $output2, 'Migrations à jour.')
    && str_contains((string) $output2, 'déjà appliquée')
    && !str_contains((string) $output2, 'ÉCHEC'),
    trim((string) $output2));

// Isolation : chaque table métier porte entreprise_id.
foreach (['utilisateurs', 'lieux', 'tournees_types', 'affectations', 'tournees', 'arrets', 'pauses', 'evenements'] as $table) {
    $columns = $pdo->prepare(
        "SELECT COUNT(*) FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = 'prime_logistics_test' AND TABLE_NAME = ? AND COLUMN_NAME = 'entreprise_id'"
    );
    $columns->execute([$table]);
    check('entreprise_id sur ' . $table, (int) $columns->fetchColumn() === 1);
}

// Nettoyage de la base de test.
$root->exec("DROP DATABASE IF EXISTS `{$testDb}`");

echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
