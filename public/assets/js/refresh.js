// Actualisation de l'application : alerte Apple avec vérification du service worker.
import { el } from './ui/dom.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { activateUpdateAndReload } from './pwa.js';
import { show as showIsland } from './ui/island.js';
import { estEnLigne } from './connectivite.js';

const SERVER_CHECK_TIMEOUT_MS = 4000;
const UPDATE_WAIT_TIMEOUT_MS = 15000;
const OFFLINE_MESSAGE = 'Pas de réseau · Actualisation impossible pour le moment';

async function verifierServeurDisponible() {
  if (!estEnLigne()) return false;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller
    ? window.setTimeout(() => controller.abort(), SERVER_CHECK_TIMEOUT_MS)
    : 0;
  try {
    const resp = await fetch('/sw.js', {
      cache: 'no-store',
      signal: controller?.signal,
    });
    return Boolean(resp && resp.ok);
  } catch {
    return false;
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

function notifierHorsLigne(fermer, onEnd) {
  fermer?.();
  onEnd?.();
  showIsland({
    icon: 'warning',
    tone: 'error',
    title: OFFLINE_MESSAGE,
    duration: 3500,
  });
}

/**
 * Cherche un nouveau service worker sans supprimer les caches existants.
 * Active la version en attente (le rechargement suit via controllerchange).
 * @returns {Promise<'updating'|'up-to-date'|'reloaded'|'error'>}
 */
export async function lancerMiseAJourSilencieuse({ timeoutMs = UPDATE_WAIT_TIMEOUT_MS } = {}) {
  if (!('serviceWorker' in navigator)) {
    window.location.reload();
    return 'reloaded';
  }
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) {
    window.location.reload();
    return 'reloaded';
  }

  if (reg.waiting) {
    await activateUpdateAndReload();
    return 'updating';
  }

  let workerTrouve = reg.installing || null;
  let controllerChanged = false;
  const onUpdateFound = () => {
    if (reg.installing) workerTrouve = reg.installing;
  };
  const onController = () => {
    controllerChanged = true;
  };
  reg.addEventListener('updatefound', onUpdateFound);
  navigator.serviceWorker.addEventListener('controllerchange', onController, { once: true });

  try {
    await reg.update();
  } catch {
    reg.removeEventListener('updatefound', onUpdateFound);
    navigator.serviceWorker.removeEventListener('controllerchange', onController);
    return 'error';
  }
  reg.removeEventListener('updatefound', onUpdateFound);

  if (controllerChanged) {
    return 'updating';
  }
  if (reg.waiting) {
    navigator.serviceWorker.removeEventListener('controllerchange', onController);
    await activateUpdateAndReload();
    return 'updating';
  }

  const worker = reg.installing || workerTrouve;
  if (!worker) {
    navigator.serviceWorker.removeEventListener('controllerchange', onController);
    return 'up-to-date';
  }

  return new Promise((resolve) => {
    let fini = false;
    const terminer = (resultat) => {
      if (fini) return;
      fini = true;
      window.clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerLate);
      worker.removeEventListener('statechange', onState);
      resolve(resultat);
    };
    const onControllerLate = () => terminer('updating');
    const onState = () => {
      if (reg.waiting) {
        void activateUpdateAndReload();
        terminer('updating');
      } else if (worker.state === 'activated') {
        terminer('updating');
      } else if (worker.state === 'redundant') {
        terminer(controllerChanged ? 'updating' : 'up-to-date');
      }
    };
    const timer = window.setTimeout(() => {
      if (reg.waiting) {
        void activateUpdateAndReload();
        terminer('updating');
      } else {
        terminer('up-to-date');
      }
    }, timeoutMs);

    navigator.serviceWorker.addEventListener('controllerchange', onControllerLate, { once: true });
    worker.addEventListener('statechange', onState);
    onState();
  });
}

/** Ouvre l'alerte d'actualisation de l'application. */
export function openRefreshSheet({ onStart = null, onEnd = null } = {}) {
  ouvrirAlerte({
    icone: 'refresh',
    titre: 'Actualiser l’application ?',
    message: 'La dernière version sera chargée. Votre tournée et vos données sont conservées.',
    boutons: [
      {
        libelle: 'Plus tard',
        role: 'cancel',
        onClick: () => { onEnd?.(); },
      },
      {
        libelle: 'Actualiser',
        role: 'default',
        onClick: async ({ fermer, bouton }) => {
          if (!estEnLigne()) {
            notifierHorsLigne(fermer, onEnd);
            return false;
          }
          onStart?.();
          if (bouton) {
            bouton.disabled = true;
            const spinner = el('span', { className: 'lg-spinner', attrs: { 'aria-hidden': 'true' } });
            bouton.replaceChildren(spinner, document.createTextNode('Actualisation…'));
          }
          const joignable = await verifierServeurDisponible();
          if (!joignable) {
            notifierHorsLigne(fermer, onEnd);
            return false;
          }
          const etat = await lancerMiseAJourSilencieuse();
          if (etat === 'up-to-date') {
            fermer?.();
            onEnd?.();
            showIsland({
              icon: 'check',
              title: 'Application à jour',
              duration: 2800,
            });
            return false;
          }
          if (etat === 'error') {
            notifierHorsLigne(fermer, onEnd);
            return false;
          }
          return false;
        },
      },
    ],
    onDismiss: () => { onEnd?.(); },
  });
}
