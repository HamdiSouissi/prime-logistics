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
// V1.3.2 : les noms de migration dépassent 20 caractères (« 004_repartition_ponctuelle »).
$pdo->exec('ALTER TABLE schema_migrations MODIFY version VARCHAR(100) NOT NULL');

$applied = $pdo->query('SELECT version FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN);

$directory = __DIR__ . '/../database/migrations';
$files = glob($directory . DIRECTORY_SEPARATOR . '*.sql') ?: [];
sort($files);

if ($files === []) {
    echo "Aucune migration trouvée.\n";
    exit(0);
}

/**
 * Découpe un script SQL en instructions individuelles (séparées par `;` hors
 * chaînes `'...'` / `"..."` / identifiants `` `...` `` et commentaires `--` / `/* ... * /`).
 *
 * @return list<string>
 */
function decouperSql(string $sql): array
{
    $instructions = [];
    $courante = '';
    $len = strlen($sql);
    $etat = 'normal'; // normal | single | double | backtick | line_comment | block_comment

    for ($i = 0; $i < $len; $i++) {
        $ch = $sql[$i];
        $suiv = ($i + 1 < $len) ? $sql[$i + 1] : '';

        if ($etat === 'line_comment') {
            if ($ch === "\n") {
                $etat = 'normal';
                $courante .= "\n";
            }
            continue;
        }
        if ($etat === 'block_comment') {
            if ($ch === '*' && $suiv === '/') {
                $etat = 'normal';
                $i++;
            }
            continue;
        }
        if ($etat === 'single') {
            $courante .= $ch;
            if ($ch === '\\' && $suiv !== '') {
                $courante .= $suiv;
                $i++;
            } elseif ($ch === '\'' && $suiv === '\'') {
                $courante .= $suiv;
                $i++;
            } elseif ($ch === '\'') {
                $etat = 'normal';
            }
            continue;
        }
        if ($etat === 'double') {
            $courante .= $ch;
            if ($ch === '\\' && $suiv !== '') {
                $courante .= $suiv;
                $i++;
            } elseif ($ch === '"' && $suiv === '"') {
                $courante .= $suiv;
                $i++;
            } elseif ($ch === '"') {
                $etat = 'normal';
            }
            continue;
        }
        if ($etat === 'backtick') {
            $courante .= $ch;
            if ($ch === '`') {
                $etat = 'normal';
            }
            continue;
        }

        if ($ch === '-' && $suiv === '-' && ($i + 2 >= $len || in_array($sql[$i + 2], [' ', "\t", "\r", "\n"], true))) {
            $etat = 'line_comment';
            $i++;
            continue;
        }
        if ($ch === '#') {
            $etat = 'line_comment';
            continue;
        }
        if ($ch === '/' && $suiv === '*') {
            $etat = 'block_comment';
            $i++;
            continue;
        }
        if ($ch === '\'') {
            $etat = 'single';
            $courante .= $ch;
            continue;
        }
        if ($ch === '"') {
            $etat = 'double';
            $courante .= $ch;
            continue;
        }
        if ($ch === '`') {
            $etat = 'backtick';
            $courante .= $ch;
            continue;
        }
        if ($ch === ';') {
            $trim = trim($courante);
            if ($trim !== '') {
                $instructions[] = $trim;
            }
            $courante = '';
            continue;
        }
        $courante .= $ch;
    }

    $trim = trim($courante);
    if ($trim !== '') {
        $instructions[] = $trim;
    }

    return $instructions;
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
    $instructions = decouperSql($sql);
    $dejaPresent = false;
    foreach ($instructions as $instruction) {
        try {
            $pdo->exec($instruction);
        } catch (Throwable $e) {
            // Changement déjà présent dans la base : on continue les instructions suivantes du fichier
            // au lieu de sauter le reste de la migration (1050 table, 1060 colonne, 1061 index, 1826 FK).
            $code = $e instanceof PDOException ? (int) ($e->errorInfo[1] ?? 0) : 0;
            if (in_array($code, [1050, 1060, 1061, 1826], true)) {
                $dejaPresent = true;
                continue;
            }
            fwrite(STDERR, $version . " — ÉCHEC : " . $e->getMessage() . "\n");
            exit(1);
        }
    }
    $statement = $pdo->prepare('INSERT IGNORE INTO schema_migrations (version) VALUES (?)');
    $statement->execute([$version]);
    echo $version . ($dejaPresent ? " — déjà présente en partie, complétée et enregistrée\n" : " — appliquée\n");
}

echo "Migrations à jour.\n";
