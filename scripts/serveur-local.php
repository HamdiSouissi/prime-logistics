<?php
declare(strict_types=1);

/**
 * Routeur du serveur intégré de PHP, en développement seulement : « php -S » ignore .htaccess.
 * Usage : php -S localhost:8000 -t public scripts/serveur-local.php
 * Ne sert jamais un fichier situé hors de public/.
 */
if (PHP_SAPI !== 'cli-server') {
    exit(1);
}

$public = realpath(__DIR__ . '/../public');
$chemin = rawurldecode((string) parse_url((string) $_SERVER['REQUEST_URI'], PHP_URL_PATH));

// Mêmes adresses sans « .php » que dans public/.htaccess.
if (preg_match('#^/(inscription|nouveau-mot-de-passe)/?$#', $chemin, $page) === 1) {
    require $public . '/' . $page[1] . '.php';

    return true;
}

// « .. » (avec / ou \) et octet nul refusés, puis vérification du chemin réel (liens compris).
$suspect = str_contains($chemin, "\0") || preg_match('#(^|[/\\\\])\.\.([/\\\\]|$)#', $chemin) === 1;
$reel = $suspect ? false : realpath($public . $chemin);
if ($suspect || ($reel !== false && $reel !== $public && !str_starts_with($reel, $public . DIRECTORY_SEPARATOR))) {
    http_response_code(404);

    return true;
}

// Tout le reste : comportement normal du serveur intégré, à partir de public/.
return false;
