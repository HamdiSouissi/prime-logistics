/* Service worker prime-v15 : coquille hors ligne, API jamais en cache, tuiles plafonnées.
   Mise à jour proposée à l'utilisateur, sans rechargement forcé.
   La géolocalisation et l'autocomplétion ne sont jamais mises en cache : elles restent en ligne. */
'use strict';

const VERSION = 'prime-v15';
const SHELL_CACHE = VERSION + '-shell';
const TILE_CACHE = VERSION + '-tiles';
const MAX_TILES = 200;

const SHELL_ASSETS = [
  '/',
  '/offline.html',
  '/manifest.json',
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
  '/assets/fonts/geist-latin-400-800.woff2',
  '/assets/fonts/geist-latin-ext-400-800.woff2',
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
  '/assets/vendor/qrcode/qrcode.js',
  '/assets/js/api.js',
  '/assets/js/autocomplete.js',
  '/assets/js/app.js',
  '/assets/js/ai-sanitize.js',
  '/assets/js/geo.js',
  '/assets/js/history-actions.js',
  '/assets/js/history-store.js',
  '/assets/js/install.js',
  '/assets/js/loader.js',
  '/assets/js/live-actions.js',
  '/assets/js/live-tour.js',
  '/assets/js/map.js',
  '/assets/js/pwa.js',
  '/assets/js/refresh.js',
  '/assets/js/share.js',
  '/assets/js/state.js',
  '/assets/js/storage.js',
  '/assets/js/tour-model.js',
  '/assets/js/screens/add.js',
  '/assets/js/screens/history.js',
  '/assets/js/screens/home.js',
  '/assets/js/screens/live.js',
  '/assets/js/screens/summary.js',
  '/assets/js/screens/tour.js',
  '/assets/js/ui/action-sheet.js',
  '/assets/js/ui/dialog.js',
  '/assets/js/ui/dom.js',
  '/assets/js/ui/focus-trap.js',
  '/assets/js/ui/format.js',
  '/assets/js/ui/keyboard.js',
  '/assets/js/ui/motion.js',
  '/assets/js/ui/sheet.js',
  '/assets/js/ui/toast.js',
];

self.addEventListener('install', (event) => {
  // Pas de skipWaiting ici : la mise à jour est proposée à l'utilisateur, jamais imposée.
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names
          .filter((name) => name.startsWith('prime-') && name !== SHELL_CACHE && name !== TILE_CACHE)
          .map((name) => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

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

  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.php') {
    event.respondWith(shellFirst(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});

function isTile(url) {
  const tileHost = /(^|\.)(openstreetmap\.org|cartocdn\.com)$/i.test(url.hostname);
  return tileHost && /^\/\d+\/\d+\/\d+(?:@2x)?\.png$/i.test(url.pathname);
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
    const cached = (await caches.match(request)) || (await caches.match('/')) || (await caches.match('/offline.html'));
    return cached || Response.error();
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(SHELL_CACHE);
    await cache.put(request, response.clone());
  }

  return response;
}

async function tileFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(TILE_CACHE);
      await cache.put(request, response.clone());
      await trimTiles(cache);
    }
    return response;
  } catch {
    const cached = await caches.match(request);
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
