// PWA : mises à jour proposées, recharge contrôlé, nettoyage total et prompt d'installation.
import { showToast } from './ui/toast.js';
import { show as showIsland } from './ui/island.js';
import { STORAGE_PREFIX } from './storage.js';

const RELOAD_NOTICE_KEY = 'prime-logistics-v0:reload-notice';

let deferredPrompt = null;
let waitingWorker = null;
let reloadRequested = false;
let reloadScheduled = false;

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function getInstallPrompt() {
  return deferredPrompt;
}

/** Déclenche le prompt natif quand le navigateur l'a fourni. */
export async function triggerInstallPrompt() {
  const prompt = deferredPrompt;
  if (!prompt) return false;
  deferredPrompt = null;
  await prompt.prompt();
  const choice = await prompt.userChoice.catch(() => null);
  return choice?.outcome === 'accepted';
}

function reloadOnce() {
  if (reloadScheduled) return;
  reloadScheduled = true;
  window.location.reload();
}

/** Active une version en attente, recharge, puis affiche « Application à jour ». */
export async function activateUpdateAndReload() {
  reloadRequested = true;
  try {
    sessionStorage.setItem(RELOAD_NOTICE_KEY, 'Application à jour');
  } catch {
    // Stockage indisponible : le rechargement reste utile sans message.
  }

  try {
    const registration = await navigator.serviceWorker?.getRegistration?.();
    if (registration?.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    } else if (registration) {
      await registration.update();
      if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
  } catch {
    // HTTP ou navigateur sans service worker : on recharge quand même.
  }

  window.setTimeout(reloadOnce, 250);
}

/** Efface données, caches et service worker, puis recharge avec un état vierge. */
export async function clearAllAndReload() {
  reloadRequested = false;
  try {
    sessionStorage.setItem(RELOAD_NOTICE_KEY, 'Données effacées');
  } catch {
    // Voir activateUpdateAndReload().
  }

  try {
    sessionStorage.removeItem(STORAGE_PREFIX + ':install-later');
  } catch {
    // Voir activateUpdateAndReload().
  }

  try { localStorage.clear(); } catch { /* stockage indisponible */ }
  try {
    const names = await caches.keys();
    await Promise.all(names.map((name) => caches.delete(name)));
  } catch { /* Cache Storage indisponible */ }
  try {
    const registration = await navigator.serviceWorker?.getRegistration?.();
    await registration?.unregister();
  } catch { /* service worker indisponible */ }

  reloadOnce();
}

/** Affiche le message laissé avant le rechargement, une seule fois. */
export function consumeReloadNotice() {
  try {
    const message = sessionStorage.getItem(RELOAD_NOTICE_KEY);
    if (!message) return;
    sessionStorage.removeItem(RELOAD_NOTICE_KEY);
    showToast(message);
  } catch {
    // Rien à afficher si le stockage est indisponible.
  }
}

function offerUpdate(worker) {
  if (waitingWorker === worker) return;
  // Première visite : aucune ancienne version ne contrôle la page, rien à mettre à jour.
  if (!navigator.serviceWorker?.controller) return;
  waitingWorker = worker;

  showIsland({
    icon: 'refresh',
    title: 'Nouvelle version disponible',
    detail: 'Prête à être installée',
    action: {
      label: 'Mettre à jour',
      onClick: () => { void activateUpdateAndReload(); },
    },
    duration: 0,
  });
}

function watchUpdates(registration) {
  if (registration.waiting) offerUpdate(registration.waiting);

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && registration.waiting) {
        offerUpdate(registration.waiting);
      }
    });
  });
}

/** Initialise la PWA sans jamais bloquer le démarrage de l'application. */
export function initPwa() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
  });

  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (reloadRequested) reloadOnce();
  });

  if ('serviceWorker' in navigator) {
    return navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then(watchUpdates)
      .catch(() => undefined);
  }
  return Promise.resolve();
}
