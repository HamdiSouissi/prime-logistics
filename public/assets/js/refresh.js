// Actualisation de l'application : alerte Apple avec vérification du service worker.
import { el } from './ui/dom.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { activateUpdateAndReload } from './pwa.js';
import { showToast } from './ui/toast.js';

/** Ouvre l'alerte d'actualisation de l'application. */
export function openRefreshSheet() {
  ouvrirAlerte({
    icone: 'refresh',
    titre: 'Actualiser l’application ?',
    message: 'La dernière version sera chargée. Votre tournée et vos données sont conservées.',
    boutons: [
      { libelle: 'Plus tard', role: 'cancel' },
      {
        libelle: 'Actualiser',
        role: 'default',
        onClick: async ({ fermer, bouton }) => {
          if (bouton) {
            bouton.disabled = true;
            const spinner = el('span', { className: 'lg-spinner', attrs: { 'aria-hidden': 'true' } });
            bouton.replaceChildren(spinner, document.createTextNode('Actualisation…'));
          }
          try {
            const reg = await navigator.serviceWorker?.getRegistration?.();
            if (reg) {
              await reg.update().catch(() => undefined);
              if (reg.waiting || reg.installing) {
                await activateUpdateAndReload();
                return false;
              }
              fermer();
              const version = document.body.dataset.assetVersion || '';
              showToast(version ? `Prime Logistics est à jour (${version})` : 'Prime Logistics est à jour');
              return false;
            }
          } catch {
            // Rechargement de secours si le service worker est indisponible.
          }
          await activateUpdateAndReload();
          return false;
        },
      },
    ],
  });
}
