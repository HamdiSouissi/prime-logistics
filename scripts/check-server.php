<?php
declare(strict_types=1);

/**
 * Contrôle de l'hébergement (V1.2, à lancer sur IONOS avant la mise en ligne).
 * Affiche une ligne OK / ÉCHEC par point. Aucune clé ni mot de passe n'est affiché :
 * les appels sortants ne donnent que le code HTTP.
 *
 * Usage : php scripts/check-server.php [--url=https://mon-domaine.fr]
 * (ligne de commande uniquement ; refuse l'exécution web).
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Accès refusé : script en ligne de commande uniquement.');
}

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Support\Database;

$urlArg = '';
foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--url=')) {
        $urlArg = trim(substr($arg, 6));
    }
}

$echecs = 0;
$ligne = static function (bool $ok, string $libelle, string $detail = '') use (&$echecs): void {
    if (!$ok) {
        $echecs++;
    }
    echo str_pad($ok ? 'OK' : 'ÉCHEC', 7) . $libelle . ($detail !== '' ? ' — ' . $detail : '') . "\n";
};

// 1. Version PHP.
$ligne(PHP_VERSION_ID >= 80200, 'PHP ≥ 8.2', 'version ' . PHP_VERSION);

// 2. Extensions.
foreach (['pdo_mysql', 'curl', 'zip', 'mbstring', 'openssl'] as $extension) {
    $ligne(extension_loaded($extension), 'Extension ' . $extension);
}

// 3. Connexion MySQL (nécessite config/config.php, jamais affiché).
$configPath = __DIR__ . '/../config/config.php';
if (!is_file($configPath)) {
    $ligne(false, 'Configuration', 'config/config.php absent');
} else {
    try {
        $config = require $configPath;
        if (!Database::available($config)) {
            $ligne(false, 'Connexion MySQL', 'bloc `db` absent de la configuration');
        } else {
            Database::get($config)->query('SELECT 1');
            $ligne(true, 'Connexion MySQL');
        }
    } catch (Throwable $e) {
        $ligne(false, 'Connexion MySQL', 'erreur de connexion');
    }
}

// 4. HTTPS (avec --url=, sinon à vérifier depuis le navigateur).
if ($urlArg === '') {
    echo "INFO   HTTPS : relancer avec --url=https://votre-domaine pour le tester.\n";
} else {
    $codeHttps = contacter($urlArg);
    $ligne(str_starts_with($urlArg, 'https://') && $codeHttps >= 200 && $codeHttps < 400, 'HTTPS ' . $urlArg, 'code ' . $codeHttps);
}

// 5. Appels sortants (code HTTP seulement).
$sortants = [
    'OSRM (routage)' => 'https://router.project-osrm.org/',
    'IGN (adresses)' => 'https://data.geopf.fr/geocodage/search',
    'Photon (adresses)' => 'https://photon.komoot.io/',
    'TomTom' => 'https://api.tomtom.com/',
    'Groq' => 'https://api.groq.com/',
    'Gemini' => 'https://generativelanguage.googleapis.com/',
];
foreach ($sortants as $nom => $url) {
    $code = contacter($url);
    // Tout code HTTP obtenu prouve que le serveur est joignable (même 401 ou 404).
    $ligne($code > 0 && $code < 500, 'Sortant ' . $nom, $code > 0 ? 'code ' . $code : 'injoignable');
}

// 6. Droits d'écriture sur storage/.
$storage = __DIR__ . '/../storage';
$ligne(is_dir($storage) && is_writable($storage), 'Écriture dans storage/');

echo $echecs === 0 ? "\nTout est OK.\n" : "\n{$echecs} point(s) en échec.\n";
exit($echecs === 0 ? 0 : 1);

/** Renvoie le code HTTP de la réponse, 0 si le service ne répond pas. */
function contacter(string $url): int
{
    if (!function_exists('curl_init')) {
        return 0;
    }
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_NOBODY => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 8,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_FOLLOWLOCATION => false,
    ]);
    curl_exec($curl);
    $code = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    return $code;
}
