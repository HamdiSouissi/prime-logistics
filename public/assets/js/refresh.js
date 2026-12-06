// Actualisation de l'application : alerte Apple avec vérification du service worker.
import { el } from './ui/dom.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { activateUpdateAndReload } from './pwa.js';
import { show as showIsland } from './ui/island.js';

const SERVER_CHECK_TIMEOUT_MS = 4000;
const OFFLINE_MESSAGE = 'Pas de réseau · Actualisation impossible pour le moment';

async function verifierServeurDisponible() {
  if (globalThis.navigator?.onLine === false) return false;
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
          if (globalThis.navigator?.onLine === false) {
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
          try {
            if ('caches' in window) {
              const keys = await caches.keys();
              const shellKeys = keys.filter((key) => key.endsWith('-shell'));
              await Promise.all(shellKeys.map((key) => caches.delete(key)));
            }
          } catch {
            // Cache Storage indisponible : on poursuit la vérification SW et le rechargement.
          }
          try {
            const reg = await navigator.serviceWorker?.getRegistration?.();
            if (reg) {
              await reg.update().catch(() => undefined);
              if (reg.waiting) {
                await activateUpdateAndReload();
                return false;
              }
            }
          } catch {
            // Service worker indisponible : on recharge la page directement.
          }
          window.location.replace(`${window.location.pathname}?r=${Date.now()}`);
          return false;
        },
      },
    ],
    onDismiss: () => { onEnd?.(); },
  });
}
