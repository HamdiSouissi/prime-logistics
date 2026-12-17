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
$assetVersion = 'v210';
$debugMode = $environment === 'dev' && ($_GET['debug'] ?? '') === '1';
?>
<!doctype html>
<html lang="fr">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
    <meta name="theme-color" content="#F6F6F8" id="theme-color">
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
    <link rel="stylesheet" href="assets/css/menubar.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/ile-bureau.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/chauffeur-lg.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/livraison.css?v=<?= $e($assetVersion) ?>">
    <link rel="stylesheet" href="assets/css/statistiques.css?v=<?= $e($assetVersion) ?>">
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
    <div id="app-loader" class="app-loader" role="status">
        <div class="app-loader__bg" aria-hidden="true">
            <span class="app-loader__blob app-loader__blob--1"></span>
            <span class="app-loader__blob app-loader__blob--2"></span>
            <span class="app-loader__blob app-loader__blob--3"></span>
            <span class="app-loader__blob app-loader__blob--4"></span>
            <span class="app-loader__grain"></span>
            <span class="app-loader__glow"></span>
        </div>
        <div class="app-loader__stage">
            <img class="app-loader__logo" src="assets/brand/prime-logo.svg" alt="Prime Logistics" width="180">
            <div class="app-loader__track" role="progressbar" aria-label="Chargement de l'application" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
                <svg class="app-loader__route" viewBox="0 0 260 56" width="180" height="39" aria-hidden="true">
                    <polyline class="app-loader__rest" points="6,40 64,18 130,42 196,16 254,36"/>
                    <polyline class="app-loader__done" points="6,40 64,18 130,42 196,16 254,36" pathLength="100"/>
                    <circle class="app-loader__stop" cx="6" cy="40" r="4"/>
                    <circle class="app-loader__stop" cx="64" cy="18" r="4"/>
                    <circle class="app-loader__stop" cx="130" cy="42" r="4"/>
                    <circle class="app-loader__stop" cx="196" cy="16" r="4"/>
                    <circle class="app-loader__stop" cx="254" cy="36" r="4"/>
                    <g class="app-loader__vehicle" transform="translate(6 40)">
                        <g class="app-loader__van">
                            <rect x="-13" y="-17" width="16" height="11" rx="2" fill="#0A0A0A"/>
                            <path d="M3 -14 h5 l4 4 v4 h-9z" fill="#0A0A0A"/>
                            <rect x="4.5" y="-13" width="3.5" height="3" rx=".6" fill="#FFFFFF"/>
                            <circle cx="-8" cy="-5" r="2.4" fill="#0A0A0A" stroke="#FFFFFF" stroke-width="1.2"/>
                            <circle cx="7" cy="-5" r="2.4" fill="#0A0A0A" stroke="#FFFFFF" stroke-width="1.2"/>
                        </g>
                    </g>
                </svg>
                <div class="app-loader__meta">
                    <span class="app-loader__percent" aria-hidden="true">0 %</span>
                    <span class="app-loader__status" aria-live="polite">Préparation de la carte</span>
                </div>
            </div>
        </div>
        <p class="app-loader__credit">Développé par Prime Vision Solutions · 2026</p>
        <svg class="app-loader__trait" viewBox="0 0 100 100" width="56" height="56" aria-hidden="true">
            <defs><linearGradient id="loader-trait-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A0A0A" stop-opacity=".92"/><stop offset="1" stop-color="#3A3F4A" stop-opacity=".6"/></linearGradient></defs>
            <path class="app-loader__trait-halo" pathLength="100" d="M36 78 V24 H52 a14 14 0 0 1 0 28 H36"/>
            <path class="app-loader__trait-p" pathLength="100" d="M36 78 V24 H52 a14 14 0 0 1 0 28 H36"/>
            <circle class="app-loader__trait-onde" cx="74" cy="72" r="7.5"/>
            <circle class="app-loader__trait-point" cx="74" cy="72" r="7.5"/>
        </svg>
    </div>
    <script src="assets/js/loader-mode.js?v=<?= $e($assetVersion) ?>"></script>

    <div id="map" role="application" aria-label="Carte des livraisons"></div>

    <header id="app-header" class="app-header"></header>

    <div id="install-root" class="install-root" aria-live="polite"></div>

    <div id="offline-banner" class="offline-capsule" role="status" hidden>
        <span class="offline-capsule__dot" aria-hidden="true"></span>
        <span class="offline-capsule__text">Hors ligne</span>
        <!-- V1.28 lot 3 : sécurité manuelle, visible seulement à l'état « Hors ligne ». -->
        <button type="button" class="offline-capsule__btn" aria-label="Reconnecter maintenant" hidden>
            <svg class="offline-capsule__btn-icone" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 11-2.3-5.6M20 4v5h-5"></path></svg>
            <span class="offline-capsule__btn-texte">Reconnecter</span>
        </button>
    </div>

    <main id="home-screen" class="screen" aria-label="Accueil"></main>

    <section id="add-screen" class="screen" aria-label="Ajout d'adresses" hidden></section>

    <section id="tour-screen" class="screen" aria-label="Tournée optimisée" hidden></section>

    <section id="live-screen" class="screen" aria-label="Tournée en cours" hidden></section>

    <section id="summary-screen" class="screen" aria-label="Récapitulatif de tournée" hidden></section>

    <section id="history-screen" class="screen" aria-label="Historique des tournées" hidden></section>
    <section id="historiquechauffeur-screen" class="screen" data-ecran="historiquechauffeur" aria-label="Historique" hidden></section>
    <section id="envois-screen" class="screen" data-ecran="envois" aria-label="Envois" hidden></section>
    <section id="preparation-screen" class="screen" data-ecran="preparation" aria-label="Préparation" hidden></section>

    <section id="settings-screen" class="screen" data-ecran="reglages" aria-label="Réglages" hidden></section>

    <section id="tourtypes-screen" class="screen" data-ecran="tournees" aria-label="Tournées types" hidden></section>
    <section id="tourtype-screen" class="screen" data-ecran="tourneetype" aria-label="Détail de tournée type" hidden></section>
    <section id="addpoint-screen" class="screen" data-ecran="addpoint" aria-label="Ajouter un point" hidden></section>
    <section id="importreview-screen" class="screen" data-ecran="importer" aria-label="Vérifier l'import" hidden></section>
    <section id="login-screen" class="screen" data-ecran="connexion" aria-label="Connexion" hidden></section>
    <section id="password-screen" class="screen" data-ecran="motdepasse" aria-label="Choisir son mot de passe" hidden></section>
    <section id="rgpd-screen" class="screen" data-ecran="rgpd" aria-label="Données et géolocalisation" hidden></section>
    <section id="share-screen" class="screen" data-ecran="partager" aria-label="Partager l'application" hidden></section>

    <!-- V1.3 Design LG : conteneur isolé du bureau (admin, dispatcher) au-dessus de la carte. -->
    <div id="bureau-root" hidden>
        <section id="planning-screen" class="screen" data-ecran="planning" aria-label="Planning de la semaine" hidden></section>
        <section id="problemes-screen" class="screen" data-ecran="problemes" aria-label="Problèmes à régler" hidden></section>
        <section id="repartition-screen" class="screen" data-ecran="repartition" aria-label="Répartition automatique" hidden></section>
        <section id="tourneelibre-screen" class="screen" data-ecran="tourneelibre" aria-label="Tournée libre" hidden></section>
        <section id="affectation-screen" class="screen" data-ecran="affecter" aria-label="Affectation" hidden></section>
        <section id="equipe-screen" class="screen" data-ecran="equipe" aria-label="Équipe" hidden></section>
        <section id="endirect-screen" class="screen" data-ecran="endirect" aria-label="Suivi en direct" hidden></section>
        <section id="historique-screen" class="screen" data-ecran="historique" aria-label="Historique des tournées" hidden></section>
        <section id="stats-screen" class="screen" data-ecran="statistiques" aria-label="Statistiques" hidden></section>
        <section id="points-screen" class="screen" data-ecran="points" aria-label="Points de livraison" hidden></section>
        <section id="activite-screen" class="screen win" data-ecran="activite" aria-label="Type d'activité" hidden></section>
        <section id="parametreslivraison-screen" class="screen win" data-ecran="parametreslivraison" aria-label="Paramètres de livraison" hidden></section>
        <section id="produits-screen" class="screen win" data-ecran="produits" aria-label="Produits" hidden></section>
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
