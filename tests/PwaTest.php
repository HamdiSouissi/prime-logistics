<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Http\Request;
use PrimeLogistics\Security\OriginGuard;

$root = dirname(__DIR__);
$failures = [];
$assertions = 0;

$check = static function (string $name, bool $passed, string $detail = '') use (&$failures, &$assertions): void {
    $assertions++;
    if ($passed) {
        printf("OK   %s%s\n", $name, $detail !== '' ? ' — ' . $detail : '');
        return;
    }
    $failures[] = $name . ($detail !== '' ? ' — ' . $detail : '');
    printf("ÉCHEC %s%s\n", $name, $detail !== '' ? ' — ' . $detail : '');
};

// 1. Manifest installable et cohérent avec les icônes versionnées.
$manifestPath = $root . '/public/manifest.json';
$manifest = json_decode((string) file_get_contents($manifestPath), true);
$check('manifest JSON valide', is_array($manifest));
$check(
    'champs installables présents',
    is_array($manifest)
        && ($manifest['name'] ?? '') !== ''
        && ($manifest['short_name'] ?? '') !== ''
        && ($manifest['start_url'] ?? '') === '/'
        && ($manifest['display'] ?? '') === 'standalone'
);
$iconSizes = [];
foreach (is_array($manifest) ? ($manifest['icons'] ?? []) : [] as $icon) {
    $iconSizes[] = ($icon['sizes'] ?? '') . ':' . ($icon['purpose'] ?? 'any');
}
$check(
    'icônes 192, 512 et maskable déclarées',
    in_array('192x192:any', $iconSizes, true)
        && in_array('512x512:any', $iconSizes, true)
        && in_array('512x512:maskable', $iconSizes, true)
);

foreach (['icon-192.png' => 192, 'icon-512.png' => 512, 'icon-maskable-512.png' => 512, 'apple-touch-icon.png' => 180, 'favicon-32.png' => 32, 'favicon-16.png' => 16] as $file => $expected) {
    $path = $root . '/public/assets/icons/' . $file;
    $size = is_file($path) ? getimagesize($path) : false;
    $check('icône ' . $file, is_array($size) && $size[0] === $expected && $size[1] === $expected);
}

// 2. Service worker : version, coquille, API exclue du cache et plafond de tuiles.
$sw = (string) file_get_contents($root . '/public/sw.js');
preg_match("/const ASSET_VERSION = '(v\\d+)'/", $sw, $swAssetMatch);
$swAssetVersion = $swAssetMatch[1] ?? '';
// VERSION est calculée dans sw.js à partir d'ASSET_VERSION.
$versionCalculee = str_contains($sw, 'const VERSION = `prime-${ASSET_VERSION}`;');
$swVersion = $versionCalculee && $swAssetVersion !== '' ? 'prime-' . $swAssetVersion : '';
$check('versions du service worker lisibles', $swVersion !== '' && $swAssetVersion !== '', $swVersion . ' / ' . $swAssetVersion);
$check('lots VERSION et ASSET_VERSION cohérents', $swVersion === 'prime-' . $swAssetVersion);
$check('secours hors ligne', str_contains($sw, '/offline.html'));
$check('API jamais en cache', str_contains($sw, "event.respondWith(fetch(request));"));
$check('plafond de 200 tuiles', str_contains($sw, 'const MAX_TILES = 200') && str_contains($sw, 'trimTiles(cache)'));
$installStart = strpos($sw, "addEventListener('install'");
$activateStart = strpos($sw, "addEventListener('activate'");
$installBlock = $installStart !== false && $activateStart !== false
    ? substr($sw, $installStart, $activateStart - $installStart)
    : '';
$check('activation immédiate à l’installation (skipWaiting)', str_contains($installBlock, 'self.skipWaiting()'));

preg_match('/const SHELL_ASSETS = \[(.*?)\];/s', $sw, $assetBlock);
preg_match_all("/'([^']+)'/", $assetBlock[1] ?? '', $matches);
$precached = array_values(array_unique($matches[1] ?? []));
$missing = [];
foreach ($precached as $pathPart) {
    $path = $root . '/public' . $pathPart;
    if ($pathPart === '/') {
        continue;
    }
    if (!is_file($path)) {
        $missing[] = $pathPart;
    }
}
$check('toutes les ressources précachées existent', $missing === [], implode(', ', $missing));

// V1.3 : cache à v51 et chaque module JS importé par l'appli présent dans
// SHELL_ASSETS (sinon l'appli ne démarre plus hors ligne).
$viewHtml = (string) file_get_contents($root . '/public/index.php');
$check(
    'même version de cache dans sw.js et index.php',
    preg_match('/^v(\d+)$/', $swAssetVersion) === 1 && $swVersion === 'prime-' . $swAssetVersion
        && str_contains($viewHtml, "\$assetVersion = '" . $swAssetVersion . "';"),
    $swVersion . ' / ' . $swAssetVersion
);
$check(
    'design et suivi en direct précachés',
    in_array('/assets/css/liquid-glass.css', $precached, true)
        && in_array('/assets/js/lg-animations.js', $precached, true)
        && in_array('/assets/js/liquid-glass.js', $precached, true)
        && in_array('/assets/js/screens/bureau.js', $precached, true)
        && in_array('/assets/js/live-direct.js', $precached, true)
        && in_array('/assets/js/live-position.js', $precached, true)
);
$importsVus = [];
$todo = [realpath($root . '/public/assets/js/app.js')];
while ($todo !== []) {
    $chemin = array_pop($todo);
    if ($chemin === null || $chemin === false || isset($importsVus[$chemin])) continue;
    $importsVus[$chemin] = true;
    if (!is_file($chemin)) continue;
    $source = (string) file_get_contents($chemin);
    preg_match_all("~from\s+'([^']+)'~", $source, $m);
    foreach ($m[1] as $spec) {
        if ($spec === '' || $spec[0] !== '.') continue;
        $cible = realpath(dirname($chemin) . '/' . preg_replace('/\.js$/', '', $spec) . '.js');
        if ($cible !== false) $todo[] = $cible;
    }
}
$manquants = [];
$prefixeSlash = str_replace('\\', '/', $root) . '/public/';
foreach (array_keys($importsVus) as $chemin) {
    $realSlash = str_replace('\\', '/', $chemin);
    if (strpos($realSlash, $prefixeSlash) !== 0) {
        $manquants[] = $chemin;
        continue;
    }
    $url = '/' . substr($realSlash, strlen($prefixeSlash));
    if (!in_array($url, $precached, true)) {
        $manquants[] = $url;
    }
}
$check('tous les modules importés sont précachés', $manquants === [], implode(', ', $manquants));

$html = (string) file_get_contents($root . '/public/index.php');
$check(
    'balises d’installation présentes',
    str_contains($html, 'rel="manifest"') && str_contains($html, 'rel="apple-touch-icon"')
);

$brandFiles = [
    'prime-logo.svg', 'prime-logo-white.svg', 'prime-icon.svg', 'prime-icon-maskable.svg',
];
$missingBrand = array_values(array_filter(
    $brandFiles,
    static fn (string $file): bool => !is_file($root . '/public/assets/brand/' . $file)
));
$check('quatre fichiers de marque présents', $missingBrand === [], implode(', ', $missingBrand));

$appJs = (string) file_get_contents($root . '/public/assets/js/app.js');
$componentsCss = (string) file_get_contents($root . '/public/assets/css/components.css');
$check(
    'logo compact dans l’en-tête sans texte doublé',
    str_contains($appJs, "className: 'brand-pill'")
        && str_contains($appJs, "src: 'assets/brand/prime-icon.svg'")
        && str_contains($appJs, "alt: ''")
        && str_contains($appJs, "width: '30'")
        && str_contains($appJs, "height: '30'")
        && str_contains($appJs, "className: 'brand-pill__name'")
        && str_contains($appJs, "text: 'Prime Logistics'")
        && !str_contains($appJs, 'logo-mark')
        && !str_contains($appJs, "src: 'assets/brand/prime-logo.svg'")
);
$check(
    'pastille du logo et barre en verre aux dimensions demandées',
    preg_match('/\.brand-pill\s*\{[^}]*height:\s*46px/s', $componentsCss) === 1
        && preg_match('/\.brand-pill img\s*\{[^}]*width:\s*30px[^}]*height:\s*30px/s', $componentsCss) === 1
        && preg_match('/\.glass-bar\s*\{[^}]*height:\s*46px/s', $componentsCss) === 1
        && str_contains($appJs, "glassButton('Historique des tournées', 'calendar', openHistory)")
        && str_contains($appJs, "glassButton('Réglages', 'gear'")
        && str_contains($appJs, "glassButton(\"Partager l'application\", 'share'")
);

$obsolete = [];
foreach (['prime-logistics-lockup.svg', 'prime-logistics-lockup-white.svg'] as $oldFile) {
    if (is_file($root . '/public/assets/brand/' . $oldFile)) $obsolete[] = $oldFile;
    foreach ([$html, $sw, (string) file_get_contents($root . '/public/manifest.json')] as $content) {
        if (str_contains($content, $oldFile)) $obsolete[] = $oldFile . ' (référencé)';
    }
}
$check('anciens lockups supprimés et non référencés', $obsolete === [], implode(', ', array_unique($obsolete)));

$tokensCss = (string) file_get_contents($root . '/public/assets/css/tokens.css');
$chargeurPhp = (string) file_get_contents($root . '/src/Vues/chargeur.php');
$check(
    'nouveau rouge, arrêts rouges et chargeur clair',
    str_contains((string) file_get_contents($root . '/public/assets/brand/prime-icon.svg'), '#E5202E')
        && str_contains((string) file_get_contents($root . '/public/assets/brand/prime-icon-maskable.svg'), '#E5202E')
        && str_contains((string) file_get_contents($root . '/public/assets/brand/prime-logo.svg'), '#E5202E')
        && str_contains((string) file_get_contents($root . '/public/assets/brand/prime-logo-white.svg'), '#E5202E')
        && str_contains($tokensCss, '--color-brand-red: #E5202E')
        && str_contains($tokensCss, '--color-logo-red: var(--color-brand-red)')
        && str_contains($tokensCss, '--color-stop: #D11F2B')
        && str_contains($html, "chargeur.php")
        && str_contains($chargeurPhp, 'id="app-loader"')
        && substr_count($chargeurPhp, 'class="app-loader__arret"') === 4
        && str_contains($html, 'content="#F6F6F8" id="theme-color"')
        && str_contains($html, 'name="apple-mobile-web-app-capable" content="yes"')
        && str_contains($html, 'name="apple-mobile-web-app-status-bar-style" content="black-translucent"')
        && str_contains((string) file_get_contents($root . '/public/manifest.json'), '"background_color": "#F6F6F8"')
        && str_contains((string) file_get_contents($root . '/public/manifest.json'), '"display": "standalone"')
        && !str_contains($html, 'app-loader__end')
);

$check(
    'chargeur et nouveaux modules précachés',
    str_contains($sw, '/assets/css/loader.css')
        && str_contains($sw, '/assets/css/phase7bis.css')
        && str_contains($sw, '/assets/js/loader.js')
        && str_contains($sw, '/assets/js/refresh.js')
        && str_contains($sw, '/assets/js/share.js')
        && str_contains($sw, '/assets/js/install.js')
);
$check(
    'QR code local avec licence MIT',
    is_file($root . '/public/assets/vendor/qrcode/qrcode.js')
        && is_file($root . '/public/assets/vendor/qrcode/LICENSE')
        && str_contains((string) file_get_contents($root . '/public/assets/vendor/qrcode/LICENSE'), 'MIT License')
);
$shareJs = (string) file_get_contents($root . '/public/assets/js/share.js');
$check(
    'URL publique injectée, chargeur immédiat et QR chargé à la demande',
    str_contains($html, 'data-public-url')
        && str_contains($html, "chargeur.php")
        && str_contains($chargeurPhp, 'id="app-loader"')
        && !str_contains($html, 'vendor/qrcode/qrcode.js')
        && str_contains($shareJs, "script.src = 'assets/vendor/qrcode/qrcode.js'")
);

// 2 bis. Aucun élément ne doit centrer son cabinet par transform : les animations écraseraient translateX.
// loader.css (loader clair validé) centre son halo avec left: 50% + margin négative, sans transform.
$badCentering = [];
foreach (['components.css', 'screens.css', 'phase7bis.css', 'base.css'] as $cssFile) {
    $css = (string) file_get_contents($root . '/public/assets/css/' . $cssFile);
    if (preg_match('/(?:left|right):\s*50%|translateX\(-50%\)|translate\(-50%,/', $css) === 1) {
        $badCentering[] = $cssFile;
    }
}
$check('aucun centrage par transform dans les feuilles', $badCentering === [], implode(', ', $badCentering));

$panelsFullWidth = true;
foreach (['components.css' => '.sheet', 'screens.css' => '.add-sheet', 'phase7bis.css' => '.action-sheet'] as $cssFile => $selector) {
    $css = (string) file_get_contents($root . '/public/assets/css/' . $cssFile);
    $start = strpos($css, $selector . ' {');
    $block = $start === false ? '' : substr($css, $start, strpos($css, '}', $start) - $start);
    $panelsFullWidth = $panelsFullWidth
        && str_contains($block, 'left: 0')
        && str_contains($block, 'right: 0')
        && str_contains($block, 'width: 100%');
}
$check('panneaux pleine largeur sans centrage', $panelsFullWidth);

// 2 ter. Retours visuels immédiats, haptique et mouvement réduit.
$motionJs = (string) file_get_contents($root . '/public/assets/js/ui/motion.js');
$homeJs = (string) file_get_contents($root . '/public/assets/js/screens/home.js');
$addJs = (string) file_get_contents($root . '/public/assets/js/screens/add.js');
$mapJs = (string) file_get_contents($root . '/public/assets/js/map.js');
$phaseCss = (string) file_get_contents($root . '/public/assets/css/phase7bis.css');
$clarteCss = (string) file_get_contents($root . '/public/assets/css/clarte.css');

$check(
    'retour haptique 10 ms tolérant l’absence d’API',
    str_contains($motionJs, 'navigator.vibrate?.(10)')
        && str_contains($motionJs, 'installButtonFeedback()')
        && str_contains($appJs, 'installButtonFeedback()')
);
$check(
    'vibration sur planifier, ajouter, supprimer et actualiser',
    str_contains($motionJs, '/planifier|ajouter|supprimer|actualiser/i')
);
$settingsJs = (string) file_get_contents($root . '/public/assets/js/screens/settings.js');
$check(
    'animations Actualiser, Partager et Recentrer conservées',
    str_contains($settingsJs, "'icon-button--refreshing', 600")
        && str_contains($appJs, "'icon-button--sharing', 420")
        && str_contains($appJs, "'icon-button--recentering', 420")
        && str_contains($phaseCss, '@keyframes icon-spin-720')
        && str_contains($phaseCss, '@keyframes icon-share-bounce')
        && str_contains($phaseCss, '@keyframes icon-recenter-pulse')
);
$check(
    'appui à 0,96 et ripple sur les boutons principaux',
    preg_match('/\.btn:active:not\(:disabled\)\s*\{[^}]*scale\(\.96\)/s', $componentsCss) === 1
        && str_contains($componentsCss, '@keyframes ripple')
        && str_contains($motionJs, 'btn--rippling')
);
$check(
    'rotation du plus, de la croix et étincelle du CTA',
    str_contains($phaseCss, '@keyframes icon-plus-rotate')
        && str_contains($phaseCss, '@keyframes icon-cross-rotate')
        && str_contains($phaseCss, '@keyframes sparkle-spin')
        && str_contains($homeJs, 'btn--plus-spinning')
        && str_contains($homeJs, 'row-button--removing')
        && str_contains($homeJs, ' is-loading')
        && str_contains($phaseCss, '.btn--plan.is-loading .cta-sparkle')
);
$check(
    'champs, onglets, erreur et succès animés',
    str_contains($componentsCss, '.field-group:focus-within .field-label')
        && str_contains($componentsCss, 'transform: translateY(1px)')
        && preg_match('/\.field:focus,\s*\.textarea:focus\s*\{[^}]*border-color:\s*var\(--color-accent\)/s', $componentsCss) === 1
        && str_contains($addJs, "'aria-selected': String(state.addTab === 'single')")
        && str_contains($clarteCss, ".pl-segment__item[aria-selected='true']")
        && str_contains($phaseCss, '@keyframes field-shake')
        && str_contains($componentsCss, 'animation: field-shake 300ms')
        && str_contains($phaseCss, '@keyframes success-line')
);
$reducedStart = strpos($phaseCss, '@media (prefers-reduced-motion: reduce)');
$reducedCss = $reducedStart === false ? '' : substr($phaseCss, $reducedStart);
$check(
    'mouvement réduit : couleurs conservées, transformations coupées',
    str_contains($reducedCss, 'transition-property: background-color, border-color, color, opacity, box-shadow')
        && str_contains($reducedCss, '@keyframes fade-only')
        && str_contains($reducedCss, 'animation: none !important')
        && str_contains($reducedCss, '.tabs::before')
);
$check(
    'recentrage avec glissement doux de la carte',
    str_contains($mapJs, 'duration: smooth ? 0.6 : 0')
        && str_contains($mapJs, 'prefers-reduced-motion: reduce')
);

// 2 quinquies. Autocomplétion : debounce, annulation et liste imbriquée dans le champ.
$autocompleteJs = (string) file_get_contents($root . '/public/assets/js/autocomplete.js');
$check(
    'autocomplétion sans redessin ni géocodage à la frappe',
    str_contains($addJs, 'createAutocomplete(')
        && str_contains($addJs, 'getGeocodeBias')
        && str_contains($autocompleteJs, 'const DEBOUNCE_MS = 350')
        && str_contains($autocompleteJs, 'const MIN_LENGTH = 3')
        && str_contains($autocompleteJs, 'new AbortController()')
        && str_contains($autocompleteJs, "role: 'listbox'")
        && str_contains($autocompleteJs, 'aria-activedescendant')
        && str_contains($componentsCss, '.autocomplete__option.is-active')
);

// 2 sexies. Modèle Tour : horodatages, reprise et aucune donnée GPS persistée ailleurs.
$liveTourJs = (string) file_get_contents($root . '/public/assets/js/live-tour.js');
$storageJsForTour = (string) file_get_contents($root . '/public/assets/js/storage.js');
$stateJsForTour = (string) file_get_contents($root . '/public/assets/js/state.js');
$appJsForTour = (string) file_get_contents($root . '/public/assets/js/app.js');
$check(
    'modèle Tour persistant et recalculé depuis les horodatages',
    str_contains($liveTourJs, "status: 'planned'")
        && str_contains($liveTourJs, "status: 'in_progress'")
        && str_contains($liveTourJs, "status: 'completed'")
        && str_contains($liveTourJs, 'export function recomputeTotals')
        && !str_contains($liveTourJs, 'setInterval')
        && str_contains($storageJsForTour, 'live-tour:')
        && str_contains($stateJsForTour, 'LIVE')
        && str_contains($appJsForTour, 'restoreTour(loadLiveTour')
);

// 2 septies. Écran terrain, navigation par coordonnées et service worker aligné.
$liveScreenJs = (string) file_get_contents($root . '/public/assets/js/screens/live.js');
$liveActionsJs = (string) file_get_contents($root . '/public/assets/js/live-actions.js');
$navLinksJs = (string) file_get_contents($root . '/public/assets/js/navigation-links.js');
$mapJs = (string) file_get_contents($root . '/public/assets/js/map.js');
$check(
    'écran tournée en cours avec actions au pouce',
    str_contains($html, 'id="live-screen"')
        && str_contains($liveScreenJs, "'Y aller'")
        && str_contains($liveScreenJs, "'Arrivé'")
        && str_contains($liveScreenJs, 'nomArret(stop)')
        && str_contains($liveScreenJs, "actionButton('Terminé'")
        && str_contains($liveScreenJs, "actionButton('Échec'")
        && str_contains($liveScreenJs, "'aria-disabled': disabled ? 'true' : 'false'")
        && str_contains($liveScreenJs, "Disponible après Arrivé")
        && str_contains($liveScreenJs, "disabled: settled, disabledHint: 'Arrêt déjà traité'")
        && str_contains($liveScreenJs, 'arrivé à ${clock(stop.arrivedAt)}')
        && str_contains($liveScreenJs, "Changer")
        && str_contains($liveScreenJs, 'launchNavigation(stop.id)')
        && !str_contains($liveScreenJs, 'chooserShown: true')
        && str_contains((string) file_get_contents($root . '/public/assets/css/screens.css'), '.live-sheet')
        // V1.1 L7 : le chrono de l'écran « En pause » est le seul compteur autorisé.
        // V1.29 retouche 1 : la minuterie de 60 s qui rafraîchit les valeurs
        // dépendant de l'heure rejoint le chrono — au-delà de ces deux-là,
        // tout setInterval reste interdit dans l'écran « Tournée en cours ».
        && (static function ($js): bool {
            return substr_count($js, 'setInterval') === 2;
        })($liveScreenJs)
);
$check(
    'navigation par coordonnées avec choix mémorisé',
    str_contains($navLinksJs, 'https://waze.com/ul?ll=')
        && str_contains($navLinksJs, 'https://maps.apple.com/?daddr=')
        && str_contains($navLinksJs, 'https://www.google.com/maps/dir/?api=1&destination=')
        && str_contains($storageJsForTour, 'export function saveNavProvider')
        && str_contains($navLinksJs, 'win.location.href = app')
        && str_contains($liveActionsJs, 'ouvrirNavigation(navigationLinks(')
        && str_contains($liveActionsJs, "title: 'Ouvrir l’itinéraire avec'")
        && str_contains($liveActionsJs, 'Trafic en temps réel et alertes')
        && str_contains($liveActionsJs, 'Intégré à l’iPhone')
        && str_contains($liveActionsJs, 'Itinéraires Google')
        && str_contains($liveActionsJs, 'Mémoriser mon choix')
        && str_contains($phaseCss, '.nav-provider')
        && str_contains($mapJs, 'drawSegments(activePlan, orderedStops, tourForSegments, depot)')
        && str_contains($mapJs, 'line.setStyle(')
        && str_contains($mapJs, 'clearSegments()')
);
$routeStyleJs = (string) file_get_contents($root . '/public/assets/js/route-style.js');
$tourModelJs = (string) file_get_contents($root . '/public/assets/js/tour-model.js');
$check(
    'tracé noir sur halo blanc, parcouru gris, reste en pointillés',
    str_contains($routeStyleJs, "done: '#B9B9BE'")
        && str_contains($routeStyleJs, "current: '#0A0A0A'")
        && str_contains($routeStyleJs, "pending: '#0A0A0A'")
        && str_contains($routeStyleJs, "current: '#FFFFFF'")
        && str_contains($routeStyleJs, 'current: 7')
        && str_contains($routeStyleJs, "'1 10'")
        && !str_contains($routeStyleJs, '#FF4F00')
        && str_contains($routeStyleJs, 'Array.isArray(geometry) ? geometry : geometry?.coordinates')
        && str_contains($routeStyleJs, "tour?.status === 'completed'")
        && str_contains($tourModelJs, 'coordinates: leg.geometry')
        && str_contains((string) file_get_contents($root . '/public/assets/css/components.css'), 'stroke-width 300ms')
);

$screensCss = (string) file_get_contents($root . '/public/assets/css/screens.css');
$baseCss = (string) file_get_contents($root . '/public/assets/css/base.css');
$historyJs = (string) file_get_contents($root . '/public/assets/js/screens/history.js');
$check(
    'boutons d’action contrastés et arrêts rouges',
    str_contains($screensCss, 'color: var(--color-card);')
        && str_contains($screensCss, '.btn--danger[aria-disabled=\'true\']')
        && str_contains($screensCss, '.btn--success[aria-disabled=\'true\']')
        && str_contains($screensCss, 'from { transform: scale(.9); }')
        && str_contains($baseCss, 'opacity: 1;')
        && str_contains($tokensCss, '--color-ink: #0A0A0A')
        && str_contains($tokensCss, '--color-card: #FFFFFF')
        && str_contains($componentsCss, '.marker-stop {')
        && str_contains($componentsCss, 'background: var(--color-stop)')
        && str_contains($historyJs, "className: 'pl-btn pl-btn--finish'")
        && str_contains($clarteCss, '.pl-btn--finish')
        && str_contains((string) file_get_contents($root . '/public/assets/js/ui/dialog.js'), "btn btn--\${danger ? 'danger' : 'primary'}")
        && str_contains((string) file_get_contents($root . '/public/assets/js/history-actions.js'), 'danger: true,')
        && !str_contains((string) file_get_contents($root . '/public/assets/css/phase7bis.css'), 'rgba(255, 255, 255, .08)')
);

// 2 octies. Clôture, récapitulatif et persistance IndexedDB de l'historique.
$summaryJs = (string) file_get_contents($root . '/public/assets/js/screens/summary.js');
$historyStoreJs = (string) file_get_contents($root . '/public/assets/js/history-store.js');
$check(
    'clôture archivée puis récapitulatif horodaté',
    str_contains($html, 'id="summary-screen"')
        && str_contains($stateJsForTour, 'SUMMARY')
        && str_contains($summaryJs, "'Temps total'")
        && str_contains($summaryJs, "'Sur place'")
        && str_contains($summaryJs, "'Conduite'")
        && str_contains($summaryJs, 'Fin réelle')
        && str_contains($summaryJs, 'endAtPredicted')
        && str_contains($liveActionsJs, 'await saveTour(restoreTour(completed))')
        && str_contains($liveActionsJs, 'screen: SCREENS.SUMMARY')
        && str_contains($liveActionsJs, 'async function retrySummaryArchive')
        && !str_contains($summaryJs, 'setInterval')
);
$check(
    'historique IndexedDB natif et non bloquant',
    str_contains($historyStoreJs, 'globalThis.indexedDB')
        && str_contains($historyStoreJs, 'factory.open')
        && str_contains($historyStoreJs, 'createObjectStore')
        && str_contains($historyStoreJs, 'storage?.persist')
        && str_contains($historyStoreJs, 'store.put')
        && str_contains($historyStoreJs, 'store.delete')
        && str_contains($historyStoreJs, 'getAll')
        && str_contains($historyStoreJs, 'export function parseImportPayload')
        && str_contains($historyStoreJs, 'loadLiveTour')
        && !str_contains($historyStoreJs, 'localStorage.removeItem')
);

// 2 nondies. Historique et calendrier : écran français, export/import et migration.
$historyScreenJs = (string) file_get_contents($root . '/public/assets/js/screens/history.js');
$historyActionsJs = (string) file_get_contents($root . '/public/assets/js/history-actions.js');
$check(
    'calendrier lundi au dimanche avec pastilles et détail',
    str_contains($html, 'id="history-screen"')
        && str_contains($historyScreenJs, "const WEEKDAYS = ['LUN.', 'MAR.', 'MER.', 'JEU.', 'VEN.', 'SAM.', 'DIM.']")
        && str_contains($historyScreenJs, 'history-day--high')
        && str_contains($historyScreenJs, 'monthGrid(')
        && str_contains($historyScreenJs, 'Chronologie')
        && str_contains((string) file_get_contents($root . '/public/assets/css/screens.css'), '.history-grid')
        && !str_contains($historyScreenJs, 'setInterval')
);
$check(
    'export import suppression confirmée et migration sans suppression',
    str_contains($historyActionsJs, 'confirmDialog')
        && str_contains($historyActionsJs, 'toExportPayload')
        && str_contains($historyActionsJs, 'parseImportPayload')
        && str_contains($historyActionsJs, 'saveTours')
        && str_contains($historyActionsJs, 'prepareHistory')
        && str_contains($historyStoreJs, 'history-import:')
        && str_contains($historyStoreJs, 'export async function migrateLegacyTour')
        && str_contains($historyStoreJs, 'export async function saveTours')
        && str_contains($historyStoreJs, 'requestPersistentStorage')
);

// 2 quarter. Hauteur dynamique, clavier mobile et aucun défilement de la page.
$baseCss = (string) file_get_contents($root . '/public/assets/css/base.css');
$screensCss = (string) file_get_contents($root . '/public/assets/css/screens.css');
$keyboardJs = (string) file_get_contents($root . '/public/assets/js/ui/keyboard.js');
$check(
    'viewport mobile sans blocage du zoom',
    str_contains($html, 'interactive-widget=resizes-content')
        && !str_contains($html, 'user-scalable=no')
        && !str_contains($html, 'maximum-scale=1')
);
$check(
    'page et carte sans défilement ni effet élastique',
    preg_match('/html,\s*body\s*\{[^}]*height:\s*100dvh[^}]*overflow:\s*hidden[^}]*overscroll-behavior:\s*none/s', $baseCss) === 1
        && !str_contains($baseCss, '100lvh')
        && !preg_match('/html,\s*body\s*\{[^}]*position:\s*fixed/s', $baseCss)
        && str_contains($baseCss, '@media (display-mode: standalone), (display-mode: fullscreen)')
        && str_contains($baseCss, '--app-vh: 100dvh')
        && str_contains($baseCss, '--app-vh: 100vh')
        && str_contains($screensCss, 'inset: 0;')
        && str_contains($screensCss, '.sheet.is-reduced .sheet-scroll')
        && str_contains($screensCss, 'display: none;')
);
$dynamicHeights = $baseCss . $componentsCss . $screensCss . $phaseCss;
$sheetJs = (string) file_get_contents($root . '/public/assets/js/ui/sheet.js');
$check(
    'feuilles sans dvh pour les panneaux, --app-vh conservé ailleurs',
    !str_contains($screensCss, 'sheet-height-dvh')
        && !str_contains($screensCss, 'sheet-hidden-offset-dvh')
        && str_contains($screensCss, 'height: var(--sheet-height, 70vh);')
        && str_contains($screensCss, 'transform: translateY(var(--sheet-hidden-offset, 0px));')
        && str_contains($dynamicHeights, 'max-height: calc(var(--app-vh) - var(--safe-top) - 88px)')
        && str_contains($dynamicHeights, 'height: calc(var(--app-vh) - var(--safe-top) - 56px)')
        && str_contains($dynamicHeights, 'max-height: calc(var(--app-vh) - var(--safe-top) - 48px)')
);
$check(
    'hauteur du panneau calculée en pixels depuis visualViewport',
    str_contains($sheetJs, 'window.visualViewport?.height || window.innerHeight')
        && str_contains($sheetJs, 'setProperty(\'--sheet-height\', `${Math.round(height)}px`)')
        && str_contains($sheetJs, 'setProperty(\'--sheet-hidden-offset\', `${Math.round(offset)}px`)')
        && !str_contains($sheetJs, '100dvh')
);
$check(
    'aucun zoom iOS au focus des champs',
    preg_match('/input,\s*textarea,\s*select\s*\{[^}]*font-size:\s*16px[^}]*font-size:\s*max\(16px/s', $baseCss) === 1
        && str_contains($componentsCss, 'font-size: max(16px, var(--text-body))')
);
$check(
    'champ actif maintenu visible dans le panneau seulement',
    str_contains($keyboardJs, 'scrollFieldIntoPanel')
        && str_contains($keyboardJs, "addEventListener('focusin'")
        && str_contains($keyboardJs, 'window.visualViewport?.addEventListener(\'resize\'')
        && str_contains($keyboardJs, 'SCROLL_CONTAINERS')
        && !str_contains($keyboardJs, 'document.scrollingElement')
        && str_contains($appJs, "from './ui/keyboard.js'")
        && str_contains($appJs, 'initKeyboardViewport()')
);

// 2 sexies. Panneau bas à deux crans 60/20, glissement au doigt et carte recadrée.
$tourJs = (string) file_get_contents($root . '/public/assets/js/screens/tour.js');
$stateJs = (string) file_get_contents($root . '/public/assets/js/state.js');
$check(
    'panneau à deux crans 70 % / 200–236 px avec 70 % par défaut',
    str_contains($sheetJs, "POSITIONS = ['reduced', 'full']")
        && str_contains($sheetJs, 'VISIBLE_RATIO = 0.7')
        && str_contains($sheetJs, 'REDUCED_MIN = 200')
        && str_contains($sheetJs, 'REDUCED_MAX = 236')
        && str_contains($sheetJs, 'REDUCED_RATIO = 0.26')
        && str_contains($sheetJs, "DEFAULT_POSITION = 'full'")
        && str_contains($sheetJs, 'SNAP_DURATION = 420')
        && str_contains($sheetJs, 'var(--ease-sheet)')
        && str_contains($screensCss, 'height: var(--sheet-height, 70vh);')
        && !str_contains($screensCss, 'sheet-height-dvh')
);
$check(
    'glissement au doigt par décalage, hauteur constante en pixels',
    str_contains($sheetJs, "addEventListener('pointerdown'")
        && str_contains($sheetJs, "addEventListener('pointermove'")
        && str_contains($sheetJs, 'node.setPointerCapture(event.pointerId)')
        && str_contains($sheetJs, 'entry.offset = clampOffset(drag.startOffset + rawDelta)')
        && !str_contains($sheetJs, 'style.height')
        && str_contains($screensCss, 'transform: translateY(var(--sheet-hidden-offset, 0px))')
);
$check(
    'capture et geste relâchés sur pointerup, cancel et lostpointercapture',
    str_contains($sheetJs, 'node.addEventListener(\'pointerup\'')
        && str_contains($sheetJs, 'node.addEventListener(\'pointercancel\'')
        && str_contains($sheetJs, 'node.addEventListener(\'lostpointercapture\'')
        && str_contains($sheetJs, 'node.hasPointerCapture?.(drag.id)')
        && str_contains($sheetJs, 'node.releasePointerCapture(drag.id)')
        && str_contains($sheetJs, 'entry.drag = null')
);
$check(
    'aucun preventDefault global pendant le geste',
    !str_contains(
        substr($sheetJs, strpos($sheetJs, 'function bindDrag'), strpos($sheetJs, '/** Poignée accessible') - strpos($sheetJs, 'function bindDrag')),
        'preventDefault'
    )
);
$check(
    'recalcul rAF au resize et à l’orientation avec garde-fou anti-boucle',
    str_contains($sheetJs, 'window.visualViewport?.addEventListener(\'resize\'')
        && str_contains($sheetJs, "window.addEventListener('resize'")
        && str_contains($sheetJs, "window.addEventListener('orientationchange'")
        && str_contains($sheetJs, 'requestAnimationFrame')
        && str_contains($sheetJs, 'Math.abs(height - lastViewportHeight) < 1')
);
$check(
    'touch-action none limité à la poignée et à l’en-tête',
    preg_match('/\.sheet-drag-header\s*\{[^}]*touch-action:\s*none/s', $componentsCss) === 1
        && preg_match('/\.sheet-handle\s*\{[^}]*touch-action:\s*none/s', $componentsCss) === 1
        && !preg_match('/\.sheet-scroll\s*\{[^}]*touch-action:/s', $componentsCss)
);
$check(
    'aimantation au plus proche et geste rapide',
    str_contains($sheetJs, 'FLICK_SPEED')
        && str_contains($sheetJs, 'velocityOf(drag.samples)')
        && str_contains($sheetJs, 'dragTarget(entry, drag, delta)')
);
$check(
    'liste en haut seulement : le panneau descend, sinon la liste défile',
    str_contains($sheetJs, 'drag.startScrollTop > 0')
        && str_contains($sheetJs, 'rawDelta < 0')
        && str_contains($componentsCss, 'overscroll-behavior: contain')
);
$check(
    'bouton principal ancré au bas visible dans tous les crans',
    str_contains($screensCss, '.home-sheet .sheet-footer')
        && str_contains($screensCss, 'position: absolute')
        && str_contains($screensCss, 'translateY(calc(-1 * var(--sheet-hidden-offset, 0px)))')
        && str_contains($screensCss, 'padding-bottom: var(--space-3)')
        && str_contains($homeJs, 'sheet-footer')
        && str_contains($tourJs, 'sheet-footer')
);
$liveJs = (string) file_get_contents($root . '/public/assets/js/screens/live.js');
$check(
    'adresses sur deux lignes, grille et actions du point courant en pleine largeur',
    str_contains($componentsCss, '-webkit-line-clamp: 2')
        && str_contains($componentsCss, 'text-overflow: ellipsis')
        && str_contains($componentsCss, 'grid-template-columns: 28px minmax(0, 1fr) auto;')
        && str_contains($screensCss, 'grid-template-columns: 30px minmax(0, 1fr);')
        && str_contains($screensCss, '.live-stop--active .live-stop__actions')
        && str_contains($screensCss, 'grid-column: 1 / -1;')
        && str_contains($homeJs, "'pl-row__title'")
        && str_contains($clarteCss, '.pl-row__title')
        && str_contains($tourJs, "'pl-order__label'")
        && str_contains($liveJs, "'pl-order__label'")
        && str_contains($summaryJs, "'route-label'")
        && str_contains($historyJs, "'pl-order__label'")
        && str_contains($clarteCss, '.pl-order__label')
);
$check(
    'poignée bouton accessible avec flèches et état full',
    str_contains($sheetJs, "'aria-label': 'Agrandir ou réduire le panneau'")
        && str_contains($sheetJs, "'aria-expanded': 'false'")
        && str_contains($sheetJs, "event.key === 'ArrowUp'")
        && str_contains($sheetJs, "event.key === 'ArrowDown'")
        && str_contains($sheetJs, "String(position === 'full')")
        && str_contains($sheetJs, "classList.toggle('is-reduced', position === 'reduced')")
        && str_contains($sheetJs, "event.target.closest('.sheet-handle')")
        && str_contains($screensCss, '.sheet.is-reduced .sheet-footer .btn--primary')
        && str_contains($componentsCss, 'pointer-events: none;')
);
$check(
    'clavier cale le panneau au-dessus puis restaure le cran précédent',
    str_contains($sheetJs, 'baselineViewport')
        && str_contains($sheetJs, 'keyboardOpen')
        && str_contains($sheetJs, 'keyboardHeight')
        && str_contains($sheetJs, 'KEYBOARD_GAP')
        && str_contains($sheetJs, 'entry.previous')
);
$check(
    'mouvement réduit sans ressort ni glissement du panneau',
    str_contains($sheetJs, "matchMedia('(prefers-reduced-motion: reduce)')")
        && preg_match('/\.home-sheet,\s*\.tour-sheet,\s*\.live-sheet,\s*\.summary-sheet,\s*\.history-sheet,\s*\.settings-sheet\s*\{\s*transition: none !important;/s', $phaseCss) === 1
        && str_contains($phaseCss, '.map-recenter')
        && !str_contains($phaseCss, 'sheet-spring')
);
$check(
    'carte cadrée sur la zone visible au-dessus du panneau',
    str_contains($mapJs, 'Math.min(mapRect.bottom, sheetRect.bottom)')
        && str_contains($mapJs, 'paddingBottomRight: [48, Math.round(covered)]')
        && !str_contains($mapJs, 'covered + 24')
        && str_contains($mapJs, 'shiftY')
        && str_contains($mapJs, 'export function refreshMapInsets')
        && str_contains($appJs, 'onSheetPositionChange(() => refreshMapInsets())')
);
$check(
    'même panneau sur accueil et tournée, sans ancien état booléen',
    str_contains($homeJs, 'initSheet(sheet, { header, scroller: content })')
        && str_contains($tourJs, 'initSheet(sheet, { header, scroller: content, position: positionAvant })')
        && !str_contains($homeJs . $tourJs . $stateJs . $mapJs, 'sheetExpanded')
);

// 2 sexies-bis. Refonte visuelle « D · Clarté iOS » (Phase 8 bis).
$islandJs = (string) file_get_contents($root . '/public/assets/js/ui/island.js');
$statsJs = (string) file_get_contents($root . '/public/assets/js/ui/stats.js');
$toastJs = (string) file_get_contents($root . '/public/assets/js/ui/toast.js');
$check(
    'capsule haute unique, sans toast bas',
    str_contains($html, 'id="island-root"')
        && !str_contains($html, 'toast-root')
        && str_contains($islandJs, 'export function show(options = {})')
        && str_contains($islandJs, 'let queue = []')
        && str_contains($islandJs, 'island__seed')
        && str_contains($islandJs, 'spinner: Boolean(options.spinner)')
        && str_contains($islandJs, "role: options.role ??")
        && str_contains($toastJs, "import { show } from './island.js'")
        && str_contains($toastJs, 'return show({')
        && !str_contains($componentsCss, '.toast')
);
$check(
    'boutons flottants décalés sous la capsule',
    str_contains($componentsCss, 'body.has-island .app-header')
        && str_contains($componentsCss, 'top: calc(var(--safe-top) + 86px)')
        && str_contains($componentsCss, 'pointer-events: none;')
        && str_contains($componentsCss, '.island__action')
        && str_contains($componentsCss, '.island__close')
);
$check(
    'chiffres sur une ligne avec container queries et repli',
    str_contains($statsJs, 'export function createStats')
        && str_contains($statsJs, "setProperty('--n'")
        && str_contains($statsJs, 'export function fitText')
        && str_contains($statsJs, 'export function fitAllStats')
        && str_contains($componentsCss, '.stats--clarity')
        && str_contains($componentsCss, 'container-type: inline-size')
        && str_contains($componentsCss, 'white-space: nowrap')
        && str_contains($componentsCss, 'font-size: clamp(13px, calc(100cqi / (var(--n, 4) * .58)), 20px)')
        && str_contains($homeJs, 'createStats([')
        && str_contains($homeJs, "label: 'Arrêts'")
        && str_contains($homeJs, "label: 'Départ'")
        && str_contains($homeJs, "label: 'Distance'")
        && str_contains($homeJs, "label: 'Fin prévue'")
);
$check(
    'réglages : actions Clarté actives et lignes futures désactivées',
    str_contains($html, 'id="settings-screen"')
        && str_contains($settingsJs, "label: 'Actualiser l’application'")
        && str_contains($settingsJs, "label: 'À propos'")
        // V1.1 : « Durée moyenne d'un arrêt » remplacée par les durées par type (steppers v11Row).
        && substr_count($settingsJs, 'settingRow({') >= 5
        && substr_count($settingsJs, 'v11Row({') >= 5
        && str_contains($settingsJs, "title: 'Retour au dépôt'")
        && str_contains($settingsJs, 'pl-switch')
        && str_contains($settingsJs, 'pl-stepper')
        && str_contains($settingsJs, 'settings-row--soon')
        && str_contains($settingsJs, "badge ?? 'Bientôt'")
        && str_contains($settingsJs, 'active: false')
        && str_contains($settingsJs, 'Tout effacer')
        && str_contains($screensCss, '.settings-tile')
        && str_contains($appJs, "glassButton('Réglages', 'gear'")
);
$check(
    'marqueurs Clarté : dépôt noir, domicile blanc, arrêts et halos',
    str_contains($componentsCss, '.marker-depot {')
        && str_contains($componentsCss, 'background: var(--color-ink)')
        && str_contains($componentsCss, '.marker-home {')
        && str_contains($componentsCss, 'border: 3px solid var(--color-ink)')
        && str_contains($componentsCss, 'background: var(--color-card)')
        && str_contains($componentsCss, '.marker-preview {')
        && str_contains($componentsCss, 'background: var(--color-stop)')
        && str_contains($componentsCss, '.marker-stop--verify')
        && str_contains($componentsCss, '.marker-stop--done')
        && str_contains($componentsCss, '.marker-stop--next')
        && str_contains($componentsCss, '.marker-stop--active')
        && str_contains($mapJs, "icon('check', 13)")
        && str_contains($mapJs, 'pl-pin__shape')
        && str_contains($clarteCss, '.pl-pin__shape')
        && str_contains($mapJs, 'stopVisualState')
);
$check(
    'carte assombrie pendant la saisie',
    str_contains($componentsCss, "body[data-screen='add'] #map::after")
        && str_contains($componentsCss, "body[data-screen='settings'] #map::after")
        && str_contains($tokensCss, '--map-dim: rgba(10, 10, 10, .15)')
);
$hardCoded = [];
foreach (glob($root . '/public/assets/css/*.css') as $cssPath) {
    // liquid-glass.css, chauffeur-lg.css, loader.css (loader clair), menubar.css, ile-bureau.css et livraison.css : thèmes/modules validés avec leurs propres couleurs.
    // V1.7 : administration.css, forfait.css et public.css suivent les couleurs des maquettes d'inscription et de forfaits.
    // V1.7.0.6 : personnalise.css suit les couleurs de la maquette de l'éditeur personnalisé.
    if (in_array(basename($cssPath), ['tokens.css', 'clarte.css', 'liquid-glass.css', 'chauffeur-lg.css', 'loader.css', 'menubar.css', 'ile-bureau.css', 'livraison.css', 'administration.css', 'forfait.css', 'public.css', 'personnalise.css'], true)) continue;
    if (preg_match('/#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i', (string) file_get_contents($cssPath)) === 1) {
        $hardCoded[] = basename($cssPath);
    }
}
$check('couleurs uniquement dans tokens.css, clarte.css, liquid-glass.css, chauffeur-lg.css, loader.css, menubar.css, ile-bureau.css, livraison.css, personnalise.css et les trois feuilles V1.7', $hardCoded === [], implode(', ', $hardCoded));
$orangeFiles = [];
$publicFiles = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root . '/public'));
foreach ($publicFiles as $fileInfo) {
    if (!$fileInfo->isFile() || !in_array($fileInfo->getExtension(), ['css', 'js', 'php', 'html', 'svg', 'json'], true)) continue;
    if (stripos((string) file_get_contents($fileInfo->getPathname()), 'FF4F00') !== false) {
        $orangeFiles[] = str_replace($root . '/', '', $fileInfo->getPathname());
    }
}
$check('aucune trace de #FF4F00 dans public', $orangeFiles === [], implode(', ', $orangeFiles));

// 2 septies. Géolocalisation locale, géocodage inverse et service worker actualisé.
$geoJs = (string) file_get_contents($root . '/public/assets/js/geo.js');
$loaderJs = (string) file_get_contents($root . '/public/assets/js/loader.js');
$storageJs = (string) file_get_contents($root . '/public/assets/js/storage.js');
// Audit ARC-02 : les routes vivent dans src/Api/ ; on lit l'ensemble de l'API.
$apiPhp = implode("\n", array_map('file_get_contents', [$root . '/public/api/index.php', ...(glob($root . '/src/Api/*.php') ?: [])]));
$responsePhp = (string) file_get_contents($root . '/src/Http/Response.php');
$nominatimPhp = (string) file_get_contents($root . '/src/Services/NominatimClient.php');
$htaccess = (string) file_get_contents($root . '/public/.htaccess');

$check(
    'service worker ' . $swVersion . ' avec les nouveaux modules',
    $versionCalculee
        && str_contains($sw, "'/assets/js/geo.js'")
        && str_contains($sw, "'/assets/js/autocomplete.js'")
        && str_contains($sw, "'/assets/js/ui/keyboard.js'")
        && str_contains($sw, "'/assets/js/screens/settings.js'")
        && str_contains($sw, "'/assets/js/ui/island.js'")
        && str_contains($sw, "'/assets/js/ui/stats.js'")
        && str_contains($sw, "'/assets/js/abbreviations.js'")
        && str_contains($sw, "'/assets/js/ui/scan.js'")
);
// 2 octies. Lots versionnés, isolation des caches, superpositions et diagnostic tactile.
$overlayJs = (string) file_get_contents($root . '/public/assets/js/ui/overlay.js');
$dialogJs = (string) file_get_contents($root . '/public/assets/js/ui/dialog.js');
$actionSheetJs = (string) file_get_contents($root . '/public/assets/js/ui/action-sheet.js');
$focusTrapJs = (string) file_get_contents($root . '/public/assets/js/ui/focus-trap.js');
$debugJs = (string) file_get_contents($root . '/public/assets/js/ui/debug.js');
$debugCss = (string) file_get_contents($root . '/public/assets/css/debug.css');
$readme = (string) file_get_contents($root . '/README.md');

preg_match('/\$assetVersion = \'(v\d+)\'/', $html, $htmlAssetMatch);
$htmlAssetVersion = $htmlAssetMatch[1] ?? '';
$check(
    'version des fichiers alignée entre HTML et service worker',
    $htmlAssetVersion !== '' && $htmlAssetVersion === $swAssetVersion,
    $htmlAssetVersion . ' / ' . $swAssetVersion
);
$assetTags = [];
preg_match_all('/<(?:link rel="stylesheet"|script)[^>]*>/', $html, $tagMatches);
foreach ($tagMatches[0] as $tag) {
    if (str_contains($tag, 'assets/') && !str_contains($tag, '?v=')) $assetTags[] = $tag;
}
$check(
    'toutes les feuilles et tous les scripts portent ?v=',
    $assetTags === [] && count($tagMatches[0]) >= 9,
    implode(' | ', $assetTags)
);
$check(
    'aucun fichier servi depuis un cache étranger à la version',
    str_contains($sw, 'function canonicalKey')
        && str_contains($sw, 'new URL(raw, self.location.href)')
        && str_contains($sw, 'await cache.match(key)')
        && !str_contains($sw, 'caches.match(request)')
        && str_contains($sw, '.filter((name) => name !== SHELL_CACHE && name !== TILE_CACHE)')
        && str_contains($sw, "fetch(request, { cache: 'no-cache' })")
);
$check(
    'cache HTTP sans ?v= en no-cache et sans Expires 1 an sur CSS/JS',
    !str_contains($htaccess, 'ExpiresByType text/css')
        && !str_contains($htaccess, 'ExpiresByType application/javascript')
        && !str_contains($htaccess, 'ExpiresByType text/javascript')
        && str_contains($htaccess, 'Header set Cache-Control "no-cache" env=UNVERSIONED_ASSET')
);
$shellStart = strpos($sw, 'async function shellFirst');
$shellBlock = $shellStart === false ? '' : substr($sw, $shellStart, strpos($sw, 'async function cacheFirst') - $shellStart);
$check(
    'HTML réseau d’abord',
    str_contains($shellBlock, 'const response = await fetch(request);')
        && strpos($shellBlock, 'await fetch(request);') < strpos($shellBlock, 'cache.match')
);
$check(
    'version du service worker exposée au diagnostic',
    str_contains($sw, "event.data.type === 'VERSION'")
        && str_contains($sw, "postMessage({ type: 'VERSION'")
);
$check(
    'superpositions retirées même si transitionend manque',
    str_contains($dialogJs, 'closeOverlay(root') && str_contains($actionSheetJs, 'closeOverlay(root')
        && str_contains($overlayJs, "classList.add('is-leaving')")
        && str_contains($overlayJs, 'LEAVE_FALLBACK_MS')
        && str_contains($componentsCss, '.action-sheet.is-leaving')
        && str_contains($componentsCss, 'pointer-events: none')
        && str_contains($focusTrapJs, '!container.isConnected')
);
$check(
    'diagnostic tactile dev uniquement et non bloquant',
    str_contains($html, '$debugMode') && str_contains($html, 'data-debug=')
        && str_contains($appJs, "dataset.debug === '1' && dataset.env === 'dev'")
        && str_contains($debugJs, 'window.onerror =')
        && str_contains($debugJs, "'unhandledrejection'")
        && str_contains($debugJs, 'workerVersion')
        && str_contains($debugJs, "CSS.supports('height', '100dvh')")
        && str_contains($debugCss, 'pointer-events: none')
        && !str_contains($debugJs, 'innerHTML')
);
$check(
    'procédure de débogage Android documentée',
    str_contains($readme, 'chrome://inspect') && str_contains($readme, '?debug=1')
);

$check(
    'géolocalisation autorisée uniquement pour cette origine',
    str_contains($responsePhp, 'geolocation=(self)') && str_contains($htaccess, 'geolocation=(self)')
);
$check(
    'action reverse-geocode validée et protégée',
    str_contains($apiPhp, "register('reverse-geocode'")
        && str_contains($apiPhp, 'Validator::latitude')
        && str_contains($apiPhp, 'Validator::longitude')
        && str_contains($apiPhp, '->reverse($lat, $lng)')
        && str_contains($apiPhp, "if (\$action !== 'ping')")
);
$check(
    'quota du géocodage inverse dans la configuration',
    str_contains((string) file_get_contents($root . '/config/config.example.php'), "'reverse-geocode' => 20")
);
$check(
    'géocodage inverse avec même cache et même verrou',
    str_contains($nominatimPhp, 'public function reverse(float $lat, float $lng): ?array')
        && str_contains($nominatimPhp, "'/reverse?'")
        && str_contains($nominatimPhp, "throttle->wait('nominatim'")
        && str_contains($nominatimPhp, 'geocode-reverse-v1')
);
$check(
    'permission demandée seulement en contexte sécurisé avec les options imposées (V1.1.2 D2)',
    str_contains($geoJs, 'globalThis.isSecureContext')
        && str_contains($geoJs, 'enableHighAccuracy: true')
        && str_contains($geoJs, 'maximumAge: 5000')
        && str_contains($geoJs, 'timeout: 20000')
);
$check(
    'aucune position automatiquement enregistrée ni envoyée',
    str_contains($geoJs, 'let current = null')
        && !str_contains($geoJs, 'localStorage')
        && str_contains($storageJs, "STORAGE_PREFIX}:geo:")
        && !preg_match('/geoStorageKey\([^)]*\).{0,200}(lat|lng)/s', $storageJs)
);
$liveActionsJs = (string) file_get_contents($root . '/public/assets/js/live-actions.js');
$appJsGeo = (string) file_get_contents($root . '/public/assets/js/app.js');
$check(
    'suivi continu seulement pendant la tournée, suspendu en arrière-plan (V1.1.2 D2)',
    str_contains($geoJs, 'Prépare la géolocalisation sans rien demander')
        && str_contains($geoJs, 'export function requestCurrentPosition')
        && str_contains($geoJs, 'watchPosition(')
        && str_contains($geoJs, "addEventListener('visibilitychange'")
        && str_contains($liveActionsJs, 'startPositionWatch()')
        && str_contains($liveActionsJs, 'stopPositionWatch()')
        && !str_contains($appJsGeo, 'requestCurrentPosition().catch')
        && !str_contains($geoJs, 'requestInitial')
);
$check(
    'refus mémorisé et message affiché une seule fois',
    str_contains($geoJs, 'prefs.denied = true')
        && str_contains($geoJs, 'notifyOnce(')
        && str_contains($storageJs, 'export function loadGeoPrefs')
        && str_contains($storageJs, 'export function saveGeoPrefs')
);
$check(
    'position utilisée comme viewbox seulement sans dépôt',
    str_contains($geoJs, 'export function getGeocodeBias')
        && str_contains($geoJs, "state.addMode === 'depot' || state.addMode === 'home'")
        && str_contains($addJs, 'getGeocodeBias()')
        && str_contains($nominatimPhp, "'viewbox'")
);
$check(
    'bouton Utiliser ma position dans le formulaire de dépôt',
    str_contains($addJs, 'Utiliser ma position')
        && str_contains($addJs, "apiRequest('reverse-geocode'")
        && str_contains($addJs, 'canUsePosition()')
);
$check(
    'marqueur GPS bleu iOS cerclé de blanc avec cercle de précision',
    str_contains($mapJs, 'marker-location')
        && str_contains($mapJs, "token('--color-user', '#007AFF')")
        && str_contains($mapJs, 'fillOpacity: 0.12')
        && str_contains($componentsCss, '.marker-location::after')
        && str_contains($componentsCss, 'background: var(--color-user)')
        && str_contains($tokensCss, '--color-user: #007AFF')
        && str_contains($phaseCss, '.marker-location::after')
);
$check(
    'premier recentrage sur la position, second sur les adresses',
    str_contains($appJs, 'centerOnUser()')
        && str_contains($appJs, 'now - lastRecenterAt < 1500')
        && str_contains($appJs, 'initGeolocation(environment')
        && str_contains($loaderJs, 'onLoaderDone')
);

// 3. Origines : tunnel Cloudflare accepté seulement en dev, puis jamais en production.
$_SERVER['CONTENT_TYPE'] = 'application/json';
$_SERVER['HTTP_X_REQUESTED_WITH'] = 'PrimeLogistics';
$_SERVER['HTTP_ORIGIN'] = 'https://prime-test-123.trycloudflare.com';
$request = new Request();
$check('tunnel de test accepté en dev', (new OriginGuard([], true))->passes($request));
$check('tunnel refusé hors dev', !(new OriginGuard([], false))->passes($request));

$_SERVER['HTTP_ORIGIN'] = 'https://evil.example';
$check('origine hostile refusée', !(new OriginGuard([], true))->passes(new Request()));

// 3 bis. OriginGuard::passesImage() (requêtes d'images / tuiles proxy sans Content-Type JSON).
$saveServer = $_SERVER;
unset($_SERVER['CONTENT_TYPE'], $_SERVER['HTTP_X_REQUESTED_WITH'], $_SERVER['HTTP_ORIGIN'], $_SERVER['HTTP_REFERER']);
$_SERVER['HTTP_HOST'] = 'app.exemple.test';
$_SERVER['HTTPS'] = 'on';
$_SERVER['HTTP_SEC_FETCH_SITE'] = 'same-origin';
$check('passesImage accepte Sec-Fetch-Site: same-origin', (new OriginGuard([], false))->passesImage(new Request()));
$check('passes (JSON) continue de refuser sans Content-Type ni X-Requested-With', !(new OriginGuard([], false))->passes(new Request()));

$_SERVER['HTTP_SEC_FETCH_SITE'] = 'cross-site';
$check('passesImage refuse Sec-Fetch-Site: cross-site', !(new OriginGuard([], false))->passesImage(new Request()));

$_SERVER['HTTP_SEC_FETCH_SITE'] = 'same-origin';
$_SERVER['HTTP_REFERER'] = 'https://evil.example/page';
$check('passesImage refuse une origine étrangère', !(new OriginGuard([], false))->passesImage(new Request()));
$_SERVER = $saveServer;

// 4. IP client derrière le tunnel : CF-Connecting-IP uniquement depuis le proxy local (mode dev).
PrimeLogistics\Config::load($root . '/config/config.example.php');
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
$_SERVER['HTTP_CF_CONNECTING_IP'] = '203.0.113.42';
$check('IP CF acceptée depuis le proxy local', (new Request())->ip() === '203.0.113.42');

$_SERVER['REMOTE_ADDR'] = '::1';
$check('IP CF acceptée depuis le proxy local IPv6', (new Request())->ip() === '203.0.113.42');

unset($_SERVER['HTTP_CF_CONNECTING_IP']);
$check('IP locale conservée sans en-tête CF', (new Request())->ip() === '::1');

$_SERVER['REMOTE_ADDR'] = '198.51.100.7';
$_SERVER['HTTP_CF_CONNECTING_IP'] = '203.0.113.42';
$check('en-tête CF ignoré hors proxy', (new Request())->ip() === '198.51.100.7');

$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
$_SERVER['HTTP_CF_CONNECTING_IP'] = '203.0.113.42, 198.51.100.7';
$check('en-tête CF invalide rejeté', (new Request())->ip() === '127.0.0.1');

// Phase 9 : recherche fusionnée, carnet local, scan caméra et secours hors ligne.
$searchServicePhp = (string) file_get_contents($root . '/src/Services/AddressSearchService.php');
$scanServicePhp = (string) file_get_contents($root . '/src/Services/AddressScanService.php');
$visionPhp = (string) file_get_contents($root . '/src/Services/GeminiVisionClient.php');
$addJs = (string) file_get_contents($root . '/public/assets/js/screens/add.js');
$scanJs = (string) file_get_contents($root . '/public/assets/js/ui/scan.js');
$abbreviationsJs = (string) file_get_contents($root . '/public/assets/js/abbreviations.js');
$configExample = (string) file_get_contents($root . '/config/config.example.php');

$check(
    'phase 9 : proxy de recherche IGN + Photon fusionnés',
    str_contains($apiPhp, "register('search_addresses'")
        && str_contains($apiPhp, 'new HttpMultiClient()')
        && str_contains($searchServicePhp, "'ign'")
        && str_contains($searchServicePhp, "'photon'")
        && str_contains($searchServicePhp, 'address,poi')
        && str_contains($searchServicePhp, 'MERGE_RADIUS_M = 50.0')
        && str_contains($searchServicePhp, 'api_key')
        && str_contains($configExample, "'search_addresses'=> 30")
        && !str_contains($configExample, "api_key'   => 'AIza")
);
$check(
    'phase 9 : carnet IndexedDB, favoris, repli mémoire et persistance',
    str_contains($storageJs, 'nomBaseCompte(PLACES_DB)')
        && str_contains($storageJs, 'factory.open(nom, PLACES_DB_VERSION)')
        && str_contains($storageJs, "'places', 'tours', 'learning'")
        && str_contains($storageJs, 'memoryStores')
        && str_contains($storageJs, 'navigator?.storage?.persist')
        && str_contains($storageJs, 'export function prunePlaces')
        && str_contains($storageJs, 'export function matchPlaces')
        && str_contains($storageJs, 'export function parsePastedLocation')
        && str_contains($abbreviationsJs, 'charles de gaulle')
        && str_contains($settingsJs, 'managePlaces')
        && str_contains($settingsJs, 'deletePlace')
        && str_contains($appJs, 'latLngFromPointer')
        && str_contains($appJs, 'pinnedPoint')
);
$check(
    'phase 9 : scan caméra sans photo stockée ni journalisée',
    str_contains($apiPhp, "register('scan_address'")
        && str_contains($configExample, "'scan_address'    => 10")
        && str_contains($apiPhp, "'scan_address' => 10")
        && str_contains($responsePhp, 'camera=(self)')
        && str_contains($scanServicePhp, 'MAX_IMAGE_BYTES = 2_000_000')
        && str_contains($scanJs, "capture = 'environment'")
        && str_contains($scanJs, 'MAX_SIDE = 1600')
        && str_contains($scanJs, "toDataURL('image/jpeg', JPEG_QUALITY)")
        && str_contains($visionPhp, 'inline_data')
        && str_contains($visionPhp, 'x-goog-api-key')
        && str_contains($addJs, 'scanCard')
        && str_contains($addJs, 'show({')
        && str_contains($componentsCss, '.scan-card {')
        && !str_contains($visionPhp, 'file_put_contents')
);
$check(
    'phase 9 : recherche sans second géocodage et accès clavier',
    str_contains($addJs, 'currentAutocomplete?.handleInput')
        && str_contains($addJs, 'parsePastedLocation')
        && str_contains($addJs, 'suggestion.lat')
        && str_contains($addJs, 'suggestion.lng')
        && str_contains((string) file_get_contents($root . '/public/assets/js/autocomplete.js'), 'new AbortController()')
        && str_contains((string) file_get_contents($root . '/public/assets/js/autocomplete.js'), 'DEBOUNCE_MS = 350')
        && str_contains((string) file_get_contents($root . '/public/assets/js/autocomplete.js'), "kind: 'known'")
        && str_contains((string) file_get_contents($root . '/public/assets/js/autocomplete.js'), "kind: 'network'")
        && str_contains($componentsCss, '.autocomplete__badge')
        && str_contains($componentsCss, '.field-camera')
);

$check(
    'phase 9 : badge des lieux de référence',
    str_contains($autocompleteJs, "suggestion.source === 'landmark'") && str_contains($autocompleteJs, "'Repère'")
);

$apiJs = implode("\n", array_map('file_get_contents', [$root . '/public/api/index.php', ...(glob($root . '/src/Api/*.php') ?: [])]));
$resolverPhp = (string) file_get_contents($root . '/src/Services/ExplicitAddressResolver.php');
$check(
    'nominatim conforme : action de résolution explicite distincte',
    str_contains($apiJs, "register('resolve_address'") && str_contains($apiJs, "'resolve_address' => 20")
);
$check(
    'nominatim conforme : frappe sans géocodage final',
    str_contains($autocompleteJs, 'onExplicit') && str_contains($autocompleteJs, 'resolveExplicitly')
        && !str_contains((string) file_get_contents($root . '/src/Services/AddressSearchService.php'), 'fetchNominatim')
        && str_contains($resolverPhp, '$this->throttle->wait(\'nominatim\', max(1.0')
);

printf("\n%d assertions, %d échec(s)\n", $assertions, count($failures));
exit($failures === [] ? 0 : 1);
