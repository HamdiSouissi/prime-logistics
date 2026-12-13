<?php
declare(strict_types=1);

/**
 * Diagnostic lecture seule : liste les lieux dont `nom` est vide ou identique
 * à `adresse` (comparaison insensible à la casse, aux accents et à la ponctuation).
 * Aucune modification en base.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI uniquement.\n");
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Config;
use PrimeLogistics\Support\Database;

$normaliser = static function (?string $texte): string {
    $s = mb_strtolower(trim((string) $texte), 'UTF-8');
    if (class_exists('Transliterator')) {
        $tr = \Transliterator::create('NFD; [:Nonspacing Mark:] Remove; NFC');
        if ($tr !== null) {
            $s = (string) $tr->transliterate($s);
        }
    } else {
        $conv = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s);
        if (is_string($conv)) {
            $s = $conv;
        }
    }
    $s = (string) preg_replace('/[^a-z0-9]+/i', ' ', $s);

    return trim($s);
};

$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    echo "Base indisponible : config/config.php absent.\n";
    exit(0);
}

try {
    Config::load($configPath);
    $pdo = Database::get(Config::all());
    $rows = $pdo->query('SELECT id, entreprise_id, nom, adresse FROM lieux ORDER BY nom, id')->fetchAll(PDO::FETCH_ASSOC);
} catch (Throwable $e) {
    echo 'MySQL indisponible : diagnostic ignoré (' . $e->getMessage() . ")\n";
    exit(0);
}

$concernes = [];
foreach ($rows as $row) {
    $nom = $normaliser($row['nom'] ?? '');
    $adresse = $normaliser($row['adresse'] ?? '');
    if ($nom === '' || $nom === $adresse) {
        $concernes[] = $row;
    }
}

echo sprintf("Total lieux analysés : %d\n", count($rows));
echo sprintf("Points sans vrai nom (vide ou identique à l'adresse) : %d\n", count($concernes));
foreach ($concernes as $item) {
    echo sprintf("- [%s] nom=%s | adresse=%s\n", (string) $item['id'], (string) ($item['nom'] ?? ''), (string) ($item['adresse'] ?? ''));
}
