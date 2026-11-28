<?php
declare(strict_types=1);

/** Génère le module JS d'abréviations à partir de la table PHP, sans dépendance. */

$root = dirname(__DIR__);
$loader = require $root . '/config/abbreviations.php';
if (!is_callable($loader)) {
    fwrite(STDERR, "Table d'abréviations invalide.\n");
    exit(1);
}

$map = $loader();
ksort($map);
$json = json_encode($map, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
if ($json === false) {
    fwrite(STDERR, "Encodage impossible.\n");
    exit(1);
}

$content = "// Fichier généré par scripts/generate-abbreviations.php — ne pas modifier à la main.\n"
    . "// Source de vérité : config/abbreviations.php.\n"
    . "export const ABBREVIATIONS = " . $json . ";\n";

$target = $root . '/public/assets/js/abbreviations.js';
if (file_put_contents($target, $content) === false) {
    fwrite(STDERR, "Écriture impossible.\n");
    exit(1);
}

printf("Module généré : %s (%d entrées)\n", $target, count($map));
