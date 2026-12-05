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
// Préconnexion aux hôtes de tuiles : la feuille de carte est créée par JavaScript,
// donc le navigateur ne découvre ces images qu'après l'exécution du module principal.
$tilesHost = (string) parse_url(str_replace('{s}.', '', $tilesUrl), PHP_URL_HOST);
$tilesScheme = (string) (parse_url($tilesUrl, PHP_URL_SCHEME) ?: 'https');
$tilesOrigins = [];
if ($tilesHost !== '') {
    $subdomains = str_contains($tilesUrl, '{s}') ? ['a', 'b', 'c', 'd'] : [''];
    foreach ($subdomains as $subdomain) {
        $tilesOrigins[] = $tilesScheme . '://' . ($subdomain !== '' ? $subdomain . '.' : '') . $tilesHost;
    }
}
$environment = (string) Config::get('app.env', 'dev');
$publicUrl = trim((string) Config::get('app.public_url', ''));
$aiEnabled = Config::get('ai.enabled', false) ? 'true' : 'false';
// Doit rester identique à ASSET_VERSION dans public/sw.js : une seule version par lot de fichiers.
$assetVersion = 'v74';
$debugMode = $environment === 'dev' && ($_GET['debug'] ?? '') === '1';
?>
<!doctype html>
<html lang="fr">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
    <meta name="theme-color" content="#0A0A0A" id="theme-color">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="description" content="Calculez la tournée de livraison la plus rapide, directement sur votre téléphone.">
    <link rel="icon" type="image/svg+xml" href="assets/brand/prime-icon.svg">
    <link rel="icon" type="image/png" sizes="32x32" href="assets/icons/favicon-32.png">
    <link rel="icon" type="image/png" sizes="16x16" href="assets/icons/favicon-16.png">
    <link rel="apple-touch-icon" href="assets/icons/apple-touch-icon.png">
    <link rel="manifest" href="manifest.json">
    <?php foreach ($tilesOrigins as $origin): ?>
        <link rel="preconnect" href="<?= $e($origin) ?>" crossorigin>
    <?php endforeach; ?>
    <title>Prime Logistics — Tournées de livraison</title>
    <link rel="stylesheet" href="assets/css/tokens.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/loader.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/vendor/leaflet/leaflet.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/base.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/components.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/screens.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/phase7bis.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/clarte.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/liquid-glass.css?v=<?= $e($assetVersion) ?>">
    <?php if ($debugMode): ?>
        <link rel="stylesheet" href="assets/css/debug.css?v=<?= $e($assetVersion) ?>">
    <?php endif; ?>
</head>
<body
    data-env="<?= $e($environment) ?>"
    data-ai-enabled="<?= $e($aiEnabled) ?>"
    data-tiles-url="<?= $e($tilesUrl) ?>"
    data-attribution="<?= $e($attribution) ?>"
    data-public-url="<?= $e($publicUrl) ?>"
    data-asset-version="<?= $e($assetVersion) ?>"
    data-debug="<?= $debugMode ? '1' : '0' ?>"
>
    <div id="app-loader" class="app-loader" role="status" aria-live="polite">
        <div class="app-loader__stage">
            <img class="app-loader__logo" src="assets/brand/prime-logo-white.svg" alt="Prime" width="260">
            <div class="app-loader__track" role="progressbar" aria-label="Chargement de l'application" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
                <span class="app-loader__fill"></span>
                <span class="app-loader__vehicle">
                    <svg viewBox="0 0 32 20" aria-hidden="true" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M2 5h16v10H2z M18 9h5l4 4v2H18z"/>
                        <circle cx="8" cy="16" r="2.4"/><circle cx="24" cy="16" r="2.4"/>
                    </svg>
                </span>
            </div>
            <span class="app-loader__percent">0 %</span>
        </div>
        <p class="app-loader__credit">Développé par Prime Vision Solutions · 2026</p>
    </div>

    <div id="map" role="application" aria-label="Carte des livraisons"></div>

    <header id="app-header" class="app-header"></header>

    <div id="install-root" class="install-root" aria-live="polite"></div>

    <div id="offline-banner" class="offline-capsule" role="status" hidden>
        <span class="offline-capsule__dot" aria-hidden="true"></span>
        <span class="offline-capsule__text">Hors ligne</span>
    </div>

    <main id="home-screen" class="screen" aria-label="Accueil"></main>

    <section id="add-screen" class="screen" aria-label="Ajout d'adresses" hidden></section>

    <section id="tour-screen" class="screen" aria-label="Tournée optimisée" hidden></section>

    <section id="live-screen" class="screen" aria-label="Tournée en cours" hidden></section>

    <section id="summary-screen" class="screen" aria-label="Récapitulatif de tournée" hidden></section>

    <section id="history-screen" class="screen" aria-label="Historique des tournées" hidden></section>

    <section id="settings-screen" class="screen" data-ecran="reglages" aria-label="Réglages" hidden></section>

    <section id="tourtypes-screen" class="screen" data-ecran="tournees" aria-label="Tournées types" hidden></section>
    <section id="tourtype-screen" class="screen" data-ecran="tourneetype" aria-label="Détail de tournée type" hidden></section>
    <section id="addpoint-screen" class="screen" data-ecran="addpoint" aria-label="Ajouter un point" hidden></section>
    <section id="importreview-screen" class="screen" data-ecran="importer" aria-label="Vérifier l'import" hidden></section>
    <section id="login-screen" class="screen" data-ecran="connexion" aria-label="Connexion" hidden></section>
    <section id="password-screen" class="screen" aria-label="Choisir son mot de passe" hidden></section>
    <section id="rgpd-screen" class="screen" data-ecran="rgpd" aria-label="Données et géolocalisation" hidden></section>

    <!-- V1.3 Design LG : conteneur isolé du bureau (admin, dispatcher) au-dessus de la carte. -->
    <div id="bureau-root" hidden>
        <section id="planning-screen" class="screen" data-ecran="planning" aria-label="Planning de la semaine" hidden></section>
        <section id="repartition-screen" class="screen" data-ecran="repartition" aria-label="Répartition automatique" hidden></section>
        <section id="affectation-screen" class="screen" data-ecran="affecter" aria-label="Affectation" hidden></section>
        <section id="equipe-screen" class="screen" data-ecran="equipe" aria-label="Équipe" hidden></section>
        <section id="endirect-screen" class="screen" data-ecran="endirect" aria-label="Suivi en direct" hidden></section>
        <section id="stats-screen" class="screen" data-ecran="statistiques" aria-label="Statistiques" hidden></section>
        <section id="points-screen" class="screen" data-ecran="points" aria-label="Points de livraison" hidden></section>
    </div>

    <section id="failure-screen" class="screen" aria-label="Échec de livraison" hidden></section>

    <div id="loading-root"></div>
    <div id="island-root" aria-live="polite"></div>
    <section id="point-sheet-root" aria-label="Fiche du point" hidden></section>
    <div id="dialog-root"></div>
    <?php if ($environment === 'dev'): ?>
        <div id="demo-root"></div>
    <?php endif; ?>

    <noscript>
        <p>Prime Logistics nécessite JavaScript pour afficher la carte et calculer les tournées.</p>
    </noscript>

    <script src="assets/vendor/leaflet/leaflet.js?v=<?= $e($assetVersion) ?>"></script>
    <script type="module" src="assets/js/app.js?v=<?= $e($assetVersion) ?>"></script>
</body>
</html>
