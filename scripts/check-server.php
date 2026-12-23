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

use PrimeLogistics\Config;
use PrimeLogistics\Services\Stripe\StripeClient;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Support\Mailer;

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
// Configuration déjà chargée par bootstrap (PRIME_LOGISTICS_CONFIG pour les tests).
$config = Config::all();
if (getenv('PRIME_LOGISTICS_CONFIG') === false && !is_file(__DIR__ . '/../config/config.php')) {
    $ligne(false, 'Configuration', 'config/config.php absent');
} else {
    try {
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

// 7. V1.7 : migration 025, e-mails, Stripe, facturation, pages légales.
if ($config !== [] && Database::available($config)) {
    try {
        $base = Database::get($config);
        $base->query('SELECT 1 FROM abonnements LIMIT 1');
        $base->query('SELECT proprietaire, deplace_vers, demarrage_ferme_le FROM utilisateurs LIMIT 1');
        $ligne(true, 'Migration 025');
    } catch (Throwable) {
        $ligne(false, 'Migration 025', 'à appliquer');
    }
}
$stripe = StripeClient::depuisConfig();
$ouverte = Config::get('inscription.ouverte', false) === true;
// Tant que rien n'est vendu (inscription fermée, aucune clé réelle), les réglages à venir
// sont annoncés sans bloquer le déploiement.
$exige = $ouverte || str_contains((string) Config::get('stripe.cle_secrete', ''), '_live_');
$reglage = static function (bool $ok, string $libelle, string $detail = '') use ($ligne, $exige): void {
    if ($ok || $exige) {
        $ligne($ok, $libelle, $detail);

        return;
    }
    echo 'À REMPLIR ' . $libelle . ($detail !== '' ? ' — ' . $detail : '') . "\n";
};
$reglage(Mailer::depuisConfig()->configure(), 'E-mails (bloc mail)');
$reglage($stripe->refus() === null, 'Stripe : clé', $stripe->refus() ?? ($stripe->modeTest() ? 'mode test' : 'mode réel'));
$reglage($stripe->secretWebhook() !== '', 'Stripe : secret du webhook');
$facturation = (array) Config::get('facturation', []);
$reglage((float) ($facturation['tva_taux'] ?? 20) <= 0 || $stripe->tauxTvaId() !== '', 'Stripe : taux de TVA (stripe.taux_tva_id)');
foreach (['raison_sociale', 'adresse', 'siret', 'tva_intra', 'capital', 'rcs_ville', 'penalites_taux'] as $champ) {
    $reglage(trim((string) ($facturation[$champ] ?? '')) !== '', 'Facturation : ' . $champ);
}
foreach (['cgv', 'confidentialite', 'mentions'] as $page) {
    $adresse = (string) (Config::get('legal', [])[$page] ?? '');
    $code = $adresse === '' ? 0 : codeFinal($adresse);
    $reglage($code === 200, 'Page légale ' . $page, 'code ' . $code);
    if ($code !== 200 && $ouverte) {
        echo "ERREUR : l'inscription est ouverte alors que la page « $page » ne répond pas. Mettez inscription.ouverte à false.\n";
    }
}

echo $echecs === 0 ? "\nTout est OK.\n" : "\n{$echecs} point(s) en échec.\n";
exit($echecs === 0 ? 0 : 1);

/** Code HTTP après redirections (pages légales). */
function codeFinal(string $url): int
{
    $curl = curl_init($url);
    curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3]);
    curl_exec($curl);
    $code = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);

    return $code;
}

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
