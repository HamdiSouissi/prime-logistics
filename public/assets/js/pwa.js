// PWA : mises à jour automatiques fiables, rechargement différé si saisie en cours, réinitialisation.
import { show as showIsland } from './ui/island.js';
import { STORAGE_PREFIX } from './storage.js';

const RELOAD_NOTICE_KEY = 'prime-logistics-v0:reload-notice';
const INTERVALLE_VERIF_MS = 5 * 60000;

let deferredPrompt = null;
let reloadRequested = false;
let reloadScheduled = false;
let reloadPending = false;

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

/** Active une version en attente, recharge, puis affiche « Application mise à jour ». */
export async function activateUpdateAndReload() {
  reloadRequested = true;
  try {
    sessionStorage.setItem(RELOAD_NOTICE_KEY, 'Application mise à jour');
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

  if (!navigator.serviceWorker?.controller) {
    window.setTimeout(reloadOnce, 250);
    return;
  }
  window.setTimeout(reloadOnce, 3000);
}

/** Audit PERF-05 : supprime les bases IndexedDB de l'application (réinitialisation totale). */
async function supprimerBasesLocales() {
  const noms = ['prime-sync', 'prime-logistics-history', 'prime-logistics-places'];
  try {
    const listees = await globalThis.indexedDB?.databases?.();
    (listees ?? []).forEach((base) => {
      if (typeof base?.name === 'string' && base.name.startsWith('prime') && !noms.includes(base.name)) noms.push(base.name);
    });
  } catch { /* databases() indisponible (anciens Safari) : liste connue seulement */ }
  await Promise.all(noms.map((nom) => new Promise((resolve) => {
    try {
      const requete = globalThis.indexedDB?.deleteDatabase(nom);
      if (!requete) { resolve(); return; }
      requete.onsuccess = () => resolve();
      requete.onerror = () => resolve();
      // Connexion encore ouverte dans cette page : le rechargement la libère.
      requete.onblocked = () => resolve();
    } catch {
      resolve();
    }
  })));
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
  await supprimerBasesLocales();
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
    showIsland({ icon: 'check', title: message, duration: 3000 });
  } catch {
    // Rien à afficher si le stockage est indisponible.
  }
}

function estSaisieEnCours() {
  const actif = document.activeElement;
  if (actif && actif.tagName) {
    const tag = actif.tagName.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || actif.isContentEditable) {
      return true;
    }
  }
  const fenetresEdition = [
    '.affecter-dialog',
    '.lg-edit-modal',
    '[data-ecran="addpoint"]:not([hidden])',
    '[data-ecran="tourneelibre"]:not([hidden])',
  ];
  return fenetresEdition.some((sel) => {
    const node = document.querySelector(sel);
    return Boolean(node && !node.closest('[hidden]'));
  });
}

function rechargerDesQuePossible() {
  try {
    if (!sessionStorage.getItem(RELOAD_NOTICE_KEY)) {
      sessionStorage.setItem(RELOAD_NOTICE_KEY, 'Application mise à jour');
    }
  } catch {
    // Stockage indisponible : le rechargement reste utile sans message.
  }

  if (!estSaisieEnCours()) {
    reloadOnce();
    return;
  }
  if (reloadPending) return;
  reloadPending = true;

  const verifier = () => {
    if (estSaisieEnCours()) return;
    document.removeEventListener('focusout', surFocusOut);
    document.removeEventListener('visibilitychange', surVisibilite);
    document.removeEventListener('click', surClic);
    reloadOnce();
  };
  const surFocusOut = () => window.setTimeout(verifier, 50);
  const surClic = () => window.setTimeout(verifier, 80);
  const surVisibilite = () => {
    if (document.visibilityState === 'visible') verifier();
  };
  document.addEventListener('focusout', surFocusOut);
  document.addEventListener('click', surClic);
  document.addEventListener('visibilitychange', surVisibilite);
}

/** Interroge le service worker actif pour connaître sa version exacte. */
export async function lireVersionServiceWorker(timeoutMs = 1500) {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return null;
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      const data = event.data;
      if (!data || typeof data.version !== 'string') {
        resolve(null);
        return;
      }
      resolve({ version: data.version, assetVersion: String(data.assetVersion || '') });
    };
    try {
      worker.postMessage({ type: 'VERSION' }, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

/** Initialise la PWA sans jamais bloquer le démarrage de l'application. */
export function initPwa() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    try { localStorage.removeItem('prime-logistics-v0:installed'); } catch { /* stockage indisponible */ }
    window.dispatchEvent(new Event('prime:install-disponible'));
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
  });

  let controleurCourant = navigator.serviceWorker?.controller ?? null;
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    const precedent = controleurCourant;
    controleurCourant = navigator.serviceWorker?.controller ?? null;
    if (!precedent && !reloadRequested) return;
    rechargerDesQuePossible();
  });

  if ('serviceWorker' in navigator) {
    // Perf : l'enregistrement (donc le préchargement de l'installation) attend la fin du premier
    // affichage, au repos du navigateur ; il ne concurrence plus le chargement de l'écran d'accueil.
    const enregistrer = () => navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then((registration) => {
        registration.update().catch(() => undefined);
        let derniereVerification = Date.now();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible' || Date.now() - derniereVerification < INTERVALLE_VERIF_MS) return;
          derniereVerification = Date.now();
          registration.update().catch(() => undefined);
        });
      })
      .catch(() => undefined);
    const auRepos = () => {
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => { void enregistrer(); }, { timeout: 2000 });
      else window.setTimeout(() => { void enregistrer(); }, 2000);
    };
    if (document.readyState === 'complete') auRepos();
    else window.addEventListener('load', auRepos, { once: true });
    return Promise.resolve();
  }
  return Promise.resolve();
}
