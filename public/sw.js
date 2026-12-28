/* Service worker prime-v46 : une seule version de fichiers par lot, HTML réseau d'abord.
   Les CSS/JS sont appelés avec ?v=v32 côté HTML ; le cache les range sous une clé
   canonique sans paramètre, donc même un import sans paramètre sert la bonne version.
   AUCUNE recherche n'est faite dans les autres caches : un ancien prime-v*-shell
   ne peut plus fournir un fichier périmé. API jamais en cache, tuiles plafonnées. */
'use strict';

const ASSET_VERSION = 'v292';
// Calculée : le nom des caches suit toujours la version des ressources.
const VERSION = `prime-${ASSET_VERSION}`;
const SHELL_CACHE = VERSION + '-shell';
const TILE_CACHE = VERSION + '-tiles';
const MAX_TILES = 200;
const VERSIONED_PREFIX = /^\/assets\/(?:css|js)\//;

// Audit PERF-07 : debug.css et ui/debug.js (dev seulement, ?debug=1) ne sont plus précachés.
const SHELL_ASSETS = [
  '/',
  '/offline.html',
  '/manifest.json',
  // V1.7 : fichiers des pages publiques.
  '/assets/css/public.css',
  '/assets/js/public/commun.js',
  '/assets/css/forfait.css',
  '/assets/css/administration.css',
  '/assets/css/personnalise.css',
  '/assets/js/forfait.js',
  '/assets/js/factures.js',
  '/assets/js/administration.js',
  '/assets/js/public/inscription.js',
  '/assets/js/public/mot-de-passe.js',
  '/assets/vendor/leaflet/leaflet.css',
  '/assets/vendor/leaflet/leaflet.js',
  '/assets/vendor/leaflet/images/layers.png',
  '/assets/vendor/leaflet/images/layers-2x.png',
  '/assets/vendor/leaflet/images/marker-icon.png',
  '/assets/vendor/leaflet/images/marker-icon-2x.png',
  '/assets/vendor/leaflet/images/marker-shadow.png',
  '/assets/css/tokens.css',
  '/assets/css/base.css',
  '/assets/css/components.css',
  '/assets/css/screens.css',
  '/assets/css/loader.css',
  '/assets/css/phase7bis.css',
  '/assets/css/clarte.css',
  '/assets/css/liquid-glass.css',
  '/assets/css/menubar.css',
  '/assets/css/ile-bureau.css',
  '/assets/css/chauffeur-lg.css',
  '/assets/css/livraison.css',
  '/assets/css/statistiques.css',
  '/assets/js/ui/clarte.js',
  '/assets/fonts/geist-latin-400-800.woff2',
  '/assets/fonts/geist-latin-ext-400-800.woff2',
  '/assets/fonts/jost-latin.woff2',
  '/assets/fonts/hanken-grotesk-latin.woff2',
  '/assets/brand/prime-icon.svg',
  '/assets/brand/prime-icon-maskable.svg',
  '/assets/brand/prime-logo.svg',
  '/assets/brand/prime-logo-white.svg',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/icon-maskable-512.png',
  '/assets/icons/apple-touch-icon.png',
  '/assets/icons/favicon-32.png',
  '/assets/icons/favicon-16.png',
  // Perf : qrcode.js et ZXing (wasm 940 Ko) ne sont plus précachés ; ils entrent dans le cache du shell
  // au premier usage (cacheFirst) ou par le préchargement au repos réservé au chauffeur/préparateur.
  '/assets/js/livraison/moteur.js',
  '/assets/js/livraison/regles.js',
  '/assets/js/livraison/blocs/choix.js',
  '/assets/js/livraison/blocs/commun.js',
  '/assets/js/livraison/blocs/compteur_par_point.js',
  '/assets/js/livraison/blocs/index.js',
  '/assets/js/livraison/blocs/liste_bl_modifiable.js',
  '/assets/js/livraison/blocs/pdf.js',
  '/assets/js/livraison/blocs/photo.js',
  '/assets/js/livraison/blocs/resume.js',
  '/assets/js/livraison/blocs/saisie_produits.js',
  '/assets/js/livraison/blocs/mesure.js',
  '/assets/js/livraison/blocs/compteur_liste.js',
  '/assets/js/livraison/blocs/compteur.js',
  '/assets/js/livraison/deroule-verifier.js',
  '/assets/js/livraison/blocs/liste_bl_feuille.js',
  '/assets/js/livraison/consignes.js',
  '/assets/js/screens/consignes.js',
  '/assets/js/ui/alertes-vues.js',
  '/assets/js/livraison/blocs/case.js',
  '/assets/js/livraison/blocs/remise_surveillee.js',
  '/assets/js/livraison/blocs/reprises.js',
  '/assets/js/livraison/blocs/attente.js',
  '/assets/js/livraison/blocs/quai.js',
  '/assets/js/livraison/blocs/reserves.js',
  '/assets/js/livraison/sscc.js',
  '/assets/js/livraison/code-collecte.js',
  '/assets/js/livraison/blocs/bordereau.js',
  '/assets/js/livraison/blocs/enlevement-ui.js',
  '/assets/js/livraison/blocs/scan_unites.js',
  '/assets/js/livraison/blocs/scelles.js',
  '/assets/js/livraison/blocs/signature.js',
  '/assets/js/livraison/blocs/texte.js',
  '/assets/js/livraison/aides-etapes.js',
  '/assets/js/livraison/ui.js',
  '/assets/js/livraison/scan.js',
  '/assets/js/livraison/unites.js',
  '/assets/js/livraison/signalements.js',
  '/assets/js/livraison/zones.js',
  '/assets/js/activite-config.js',
  '/assets/js/livraison/retour-scan.js',
  '/assets/js/livraison/collecte-bordereau.js',
  '/assets/js/livraison/dechargement-depot.js',
  '/assets/js/livraison/produits.js',
  '/assets/js/livraison/chargement.js',
  '/assets/js/livraison/signature.js',
  '/assets/js/livraison/feuille-livraison.js',
  '/assets/js/livraison/stockage.js',
  '/assets/js/livraison/photo.js',
  '/assets/js/livraison/envoi.js',
  '/assets/js/livraison/etat-envois.js',
  '/assets/js/livraison/fiche.js',
  '/assets/js/abbreviations.js',
  '/assets/js/feuilles.js',
  '/assets/js/affectations.js',
  '/assets/js/auth.js',
  '/assets/js/bureau-format.js',
  '/assets/js/connectivite.js',
  '/assets/js/equipe-actions.js',
  '/assets/js/planning-actions.js',
  '/assets/js/screens/affectation.js',
  '/assets/js/screens/equipe.js',
  '/assets/js/screens/statistiques.js',
  '/assets/js/screens/statistiques-graphiques.js',
  '/assets/js/screens/login.js',
  '/assets/js/screens/password.js',
  '/assets/js/screens/planning.js',
  '/assets/js/screens/activite.js',
  '/assets/js/screens/parametres-livraison.js',
  '/assets/js/screens/deroule-blocs.js',
  '/assets/js/screens/deroule.js',
  '/assets/js/screens/produits.js',
  '/assets/js/screens/colis.js',
  '/assets/js/screens/palettes-bureau.js',
  '/assets/js/screens/collecte-bureau.js',
  '/assets/js/screens/signalements.js',
  '/assets/js/screens/preparation.js',
  '/assets/js/screens/envois.js',
  '/assets/js/screens/points.js',
  '/assets/js/screens/rgpd.js',
  '/assets/js/screens/share.js',
  '/assets/js/api.js',
  '/assets/js/app.js',
  '/assets/js/lg-animations.js',
  '/assets/js/lg-windows.js',
  '/assets/js/ui/fenetre-libre.js',
  '/assets/js/ui/zone-bureau.js',
  '/assets/js/ui/deplacer-points.js',
  '/assets/js/live-points.js',
  '/assets/js/lettre-voiture.js',
  '/assets/js/ui/profil-transport.js',
  '/assets/js/voir-en-tant-que.js',
  '/assets/js/chauffeur-lg.js',
  '/assets/js/road-routes.js',
  '/assets/js/liquid-glass.js',
  '/assets/js/menubar.js',
  '/assets/js/menubar-donnees.js',
  '/assets/js/menubar-notifs.js',
  '/assets/js/core/learning.js',
  '/assets/js/core/prediction.js',
  '/assets/js/ai-sanitize.js',
  '/assets/js/autocomplete.js',
  '/assets/js/geo.js',
  '/assets/js/history-actions.js',
  '/assets/js/history-store.js',
  '/assets/js/install.js',
  '/assets/js/loader.js',
  '/assets/js/loader-mode.js',
  '/assets/js/live-actions.js',
  '/assets/js/live-direct.js',
  '/assets/js/live-position.js',
  '/assets/js/live-tour.js',
  '/assets/js/map-lasso.js',
  '/assets/js/map.js',
  '/assets/js/map-stop-marker.js',
  '/assets/js/map-stop-popup.js',
  '/assets/js/navigation-links.js',
  '/assets/js/notifications.js',
  '/assets/js/push.js',
  '/assets/js/pwa.js',
  '/assets/js/refresh.js',
  '/assets/js/route-arrows.js',
  '/assets/js/route-style.js',
  '/assets/js/share.js',
  '/assets/js/state.js',
  '/assets/js/storage.js',
  '/assets/js/v11.js',
  '/assets/js/version.js',
  '/assets/js/point-sheet.js',
  '/assets/js/sync-queue.js',
  '/assets/js/tourtype-actions.js',
  '/assets/js/screens/tourtypes.js',
  '/assets/js/screens/tourtype.js',
  '/assets/js/screens/addpoint.js',
  '/assets/js/screens/importreview.js',
  '/assets/js/screens/bureau.js',
  '/assets/js/screens/historique.js',
  '/assets/js/screens/repartition.js',
  '/assets/js/screens/tournee-libre.js',
  '/assets/js/screens/tournee-libre-points.js',
  '/assets/js/screens/problemes.js',
  '/assets/js/screens/historique-chauffeur.js',
  '/assets/js/screens/failure.js',
  '/assets/js/backup.js',
  '/assets/js/state-demo.js',
  '/assets/js/import-actions.js',
  '/assets/js/tour-model.js',
  '/assets/js/tour-reorder.js',
  '/assets/js/ui/reorder-list.js',
  '/assets/js/screens/add.js',
  '/assets/js/screens/history.js',
  '/assets/js/screens/home.js',
  '/assets/js/screens/live.js',
  '/assets/js/screens/settings.js',
  '/assets/js/screens/summary.js',
  '/assets/js/screens/bilan-bacs.js',
  '/assets/js/screens/tour.js',
  '/assets/js/ui/action-sheet.js',
  '/assets/js/ui/dialog.js',
  '/assets/js/ui/dom.js',
  '/assets/js/ui/focus-trap.js',
  '/assets/js/ui/format.js',
  '/assets/js/ui/heure-24h.js',
  '/assets/js/ui/icones-dock.js',
  '/assets/js/ui/ile-bureau.js',
  '/assets/js/ui/island.js',
  '/assets/js/ui/keyboard.js',
  '/assets/js/ui/lg-activity.js',
  '/assets/js/ui/ecart.js',
  '/assets/js/ui/lg-alert.js',
  '/assets/js/ui/conflit-horaire.js',
  '/assets/js/ui/lg-archived-places.js',
  '/assets/js/ui/lg-depart.js',
  '/assets/js/ui/lg-panel.js',
  '/assets/js/ui/lg-edit-place.js',
  '/assets/js/ui/carte-epingle.js',
  '/assets/js/ui/verifier-adresse.js',
  '/assets/js/ui/motion.js',
  '/assets/js/ui/overlay.js',
  '/assets/js/ui/scan.js',
  '/assets/js/ui/sheet.js',
  '/assets/js/ui/stats.js',
  '/assets/js/ui/toast.js',
];

/** Clé unique par fichier : le paramètre ?v=n'importe pas, le cache porte la version. */
function canonicalKey(input) {
  // Les chemins du précache sont relatifs à la racine : une base est indispensable,
  // sinon new URL() échoue et l'installation entière est annulée.
  const raw = typeof input === 'string' ? input : input.url;
  const url = new URL(raw, self.location.href);
  return url.origin === self.location.origin ? url.pathname : url.href;
}

function versionedAssets() {
  return SHELL_ASSETS.map((path) => (VERSIONED_PREFIX.test(path) ? `${path}?v=${ASSET_VERSION}` : path));
}

async function precache() {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.all(versionedAssets().map(async (url) => {
    const response = await fetch(url, { cache: 'reload' });
    if (!response.ok) throw new Error(`Précache indisponible : ${url}`);
    await cache.put(canonicalKey(url), response.clone());
  }));
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names
          .filter((name) => name !== SHELL_CACHE && name !== TILE_CACHE)
          .map((name) => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'VERSION') {
    const cible = event.ports?.[0] || event.source;
    cible?.postMessage({ type: 'VERSION', version: VERSION, assetVersion: ASSET_VERSION });
    return;
  }
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Sonde réseau : jamais interceptée ni mise en cache.
  if (url.origin === self.location.origin && url.pathname === '/ping.txt') {
    return;
  }

  // Aucune réponse API ne passe par le cache, en ligne comme hors ligne.
  if (url.origin === self.location.origin && (url.pathname === '/api' || url.pathname.startsWith('/api/'))) {
    event.respondWith(fetch(request));
    return;
  }

  if (isTile(url)) {
    event.respondWith(tileFirst(request));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // V1.7 : pages publiques (inscription, mot de passe, retour de paiement) : jamais la coquille.
  if (/\/(inscription|nouveau-mot-de-passe|paiement-retour)(\.php)?\/?$/.test(url.pathname)) return;

  // HTML : réseau d'abord pour ne jamais mélanger une page neuve à d'anciens fichiers.
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.php') {
    event.respondWith(shellFirst(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});

function isTile(url) {
  const tileHost = /(^|\.)(openstreetmap\.org|cartocdn\.com)$/i.test(url.hostname);
  return tileHost && /\/\d+\/\d+\/\d+(?:@2x)?\.png$/i.test(url.pathname);
}

async function shellFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put('/', response.clone());
    }
    return response;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    const cached = (await cache.match(request.url)) || (await cache.match('/')) || (await cache.match('/offline.html'));
    return cached || Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const key = canonicalKey(request.url);
  const cached = await cache.match(key);
  if (cached) return cached;

  const response = await fetch(request, { cache: 'no-cache' });
  if (response.ok) await cache.put(key, response.clone());
  return response;
}

async function tileFirst(request) {
  const cache = await caches.open(TILE_CACHE);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response.ok) {
      await cache.put(request, response.clone());
      await trimTiles(cache);
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    return cached || new Response('', { status: 504, statusText: 'Tuile indisponible hors ligne' });
  }
}

async function trimTiles(cache) {
  const keys = await cache.keys();
  const excess = keys.length - MAX_TILES;
  for (let index = 0; index < excess; index += 1) {
    await cache.delete(keys[index]);
  }
}

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const title = typeof payload?.title === 'string' && payload.title.trim() !== ''
    ? payload.title.trim()
    : 'Prime Logistics';
  const body = typeof payload?.body === 'string' && payload.body.trim() !== ''
    ? payload.body.trim()
    : 'Nouvelle notification';
  const url = typeof payload?.url === 'string' && payload.url.startsWith('/')
    ? payload.url
    : '/';
  const tag = typeof payload?.tag === 'string' && payload.tag !== ''
    ? payload.tag
    : 'prime-notif';
  const id = typeof payload?.id === 'string' ? payload.id : '';

  event.waitUntil((async () => {
    // V1.6 : prévient les fenêtres ouvertes pour relire les points de la tournée en cours.
    try {
      const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const f of fenetres) f.postMessage({ type: 'pl-points-maj' });
    } catch {
      // sans fenêtre ouverte, le suivi reprend au prochain retour au premier plan
    }
    await self.registration.showNotification(title, {
      body,
      icon: '/assets/icons/icon-192.png',
      badge: '/assets/icons/icon-192.png',
      tag,
      renotify: true,
      data: { url, id },
      lang: 'fr',
    });
    if (self.navigator?.setAppBadge) {
      await self.navigator.setAppBadge().catch(() => {});
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification?.data?.url || '/';
  const notifId = event.notification?.data?.id || '';
  let targetUrl = self.location.origin + '/';
  try {
    const parsed = new URL(String(rawUrl), self.location.origin);
    if (parsed.origin === self.location.origin) {
      targetUrl = parsed.href;
    }
  } catch {
    targetUrl = self.location.origin + '/';
  }

  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of list) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        await client.focus();
        client.postMessage({ type: 'pl-notif-open', url: targetUrl, id: notifId });
        return;
      }
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(targetUrl);
    }
  })());
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const options = event.oldSubscription?.options;
      if (!options?.applicationServerKey) return;
      const sub = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: options.applicationServerKey,
      });
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of list) {
        client.postMessage({ type: 'pl-push-resubscribed', subscription: sub.toJSON() });
      }
    } catch {
      // Sera resynchronisé au prochain lancement de l'application.
    }
  })());
});
