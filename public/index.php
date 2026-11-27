<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Response;

require __DIR__ . '/../src/bootstrap.php';

Response::applySecurityHeaders();

$e = static fn (string $value): string => htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

// Une clé CARTO renseignée active Positron ; sinon on utilise le fond OSM de repli.
$mapKey = trim((string) Config::get('map.api_key', ''));
if ($mapKey !== '') {
    $tilesUrl = (string) Config::get('map.tiles_url', '');
    $separator = str_contains($tilesUrl, '?') ? '&' : '?';
    $tilesUrl .= $separator . 'key=' . rawurlencode($mapKey);
    $attribution = (string) Config::get('map.attribution', '');
} else {
    $tilesUrl = (string) Config::get('map.fallback_url', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    $attribution = '© OpenStreetMap contributors';
}
$environment = (string) Config::get('app.env', 'dev');
$aiEnabled = Config::get('ai.enabled', false) ? 'true' : 'false';
?>
<!doctype html>
<html lang="fr">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="#FFFFFF">
    <meta name="description" content="Calculez la tournée de livraison la plus rapide, directement sur votre téléphone.">
    <link rel="icon" type="image/svg+xml" href="assets/icons/prime-logistics.svg">
    <link rel="apple-touch-icon" href="assets/icons/apple-touch-icon.png">
    <link rel="manifest" href="manifest.json">
    <title>Prime Logistics — Tournées de livraison</title>
    <link rel="stylesheet" href="assets/vendor/leaflet/leaflet.css">
    <link rel="stylesheet" href="assets/css/tokens.css">
    <link rel="stylesheet" href="assets/css/base.css">
    <link rel="stylesheet" href="assets/css/components.css">
    <link rel="stylesheet" href="assets/css/screens.css">
</head>
<body
    data-env="<?= $e($environment) ?>"
    data-ai-enabled="<?= $e($aiEnabled) ?>"
    data-tiles-url="<?= $e($tilesUrl) ?>"
    data-attribution="<?= $e($attribution) ?>"
>
    <div id="map" role="application" aria-label="Carte des livraisons"></div>

    <header id="app-header" class="app-header"></header>

    <div id="install-root" class="install-root" aria-live="polite"></div>

    <div id="offline-banner" class="offline-banner" role="status" hidden>
        <span>Vous êtes hors ligne</span>
    </div>

    <main id="home-screen" class="screen" aria-label="Accueil"></main>

    <section id="add-screen" class="screen" aria-label="Ajout d'adresses" hidden></section>

    <section id="tour-screen" class="screen" aria-label="Tournée optimisée" hidden></section>

    <div id="loading-root"></div>
    <div id="toast-root" aria-live="polite"></div>
    <div id="dialog-root"></div>
    <?php if ($environment === 'dev'): ?>
        <div id="demo-root"></div>
    <?php endif; ?>

    <noscript>
        <p>Prime Logistics nécessite JavaScript pour afficher la carte et calculer les tournées.</p>
    </noscript>

    <script src="assets/vendor/leaflet/leaflet.js"></script>
    <script type="module" src="assets/js/app.js"></script>
</body>
</html>
