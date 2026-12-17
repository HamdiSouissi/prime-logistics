<?php
declare(strict_types=1);

/**
 * Lot 7 (v1.5-perf) — journal des lenteurs : seuils (API 800 ms, SQL 300 ms), aucune valeur de paramètre
 * dans le SQL, rotation à 1 Mo sur 3 fichiers, désactivation par configuration. Aucun réseau, aucune base.
 * Exécution : php tests/JournalLenteursTest.php
 */
require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Support\JournalLenteurs as J;

$checks = 0;
$failures = 0;
function check(string $label, bool $ok, string $detail = ''): void
{
    global $checks, $failures;
    $checks++;
    if (!$ok) {
        $failures++;
        echo 'ÉCHEC ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;

        return;
    }
    echo 'OK ' . $label . PHP_EOL;
}

$d = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'lent-' . uniqid();
J::configurer($d, true);
$log = $d . '/lent.log';

J::api('x.rapide', 200, 799.0, 10.0, 2);
check('API sous 800 ms : rien écrit', !is_file($log));
J::api('x.lente', 200, 900.0, 400.0, 5);
$texte = (string) @file_get_contents($log);
check('API au-dessus de 800 ms : ligne écrite', str_contains($texte, '"action":"x.lente"') && str_contains($texte, '"total_ms":900'));

J::sql('SELECT 1', 299.0);
check('SQL sous 300 ms : rien de plus', substr_count((string) file_get_contents($log), "\n") === 1);
J::sql("SELECT * FROM utilisateurs WHERE email = 'jean@exemple.fr' AND id = 42 AND nom = \"Dupont\"", 450.0);
$texte = (string) file_get_contents($log);
check('SQL lent journalisé', str_contains($texte, ' SQL ') && str_contains($texte, '"ms":450'));
check('SQL sans valeur : ni e-mail, ni nom, ni nombre', !str_contains($texte, 'jean@') && !str_contains($texte, 'Dupont') && !str_contains($texte, '= 42'));
check('SQL nettoyé : littéraux remplacés par ?', J::nettoyerSql("WHERE a = 'x' AND b = 12") === 'WHERE a = ? AND b = ?');

// Rotation : 1 Mo dépassé → lent.log.1 ; 3 fichiers maximum.
for ($i = 0; $i < 4; $i++) {
    file_put_contents($log, str_repeat('a', 1_048_577));
    J::api('rotation', 200, 900.0, 1.0, 1);
}
$fichiers = array_values(array_diff((array) scandir($d), ['.', '..']));
sort($fichiers);
check('rotation : 3 fichiers au plus', $fichiers === ['lent.log', 'lent.log.1', 'lent.log.2'], implode(',', $fichiers));

// Désactivation.
J::configurer($d, false);
$avant = filesize($log);
J::api('coupe', 200, 5000.0, 1.0, 1);
J::sql('SELECT 2', 5000.0);
clearstatcache();
check('désactivé : rien écrit', filesize($log) === $avant);

foreach (glob($d . '/*') ?: [] as $f) {
    @unlink($f);
}
@rmdir($d);
echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
