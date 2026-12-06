// Actualisation de l'application : alerte Apple avec vérification du service worker.
import { el } from './ui/dom.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { activateUpdateAndReload } from './pwa.js';
import { showToast } from './ui/toast.js';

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
        onClick: async ({ bouton }) => {
          onStart?.();
          if (bouton) {
            bouton.disabled = true;
            const spinner = el('span', { className: 'lg-spinner', attrs: { 'aria-hidden': 'true' } });
            bouton.replaceChildren(spinner, document.createTextNode('Actualisation…'));
          }
          try {
            if ('caches' in window) {
              const keys = await caches.keys();
              await Promise.all(keys.map((key) => caches.delete(key)));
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
