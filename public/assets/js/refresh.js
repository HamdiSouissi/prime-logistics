// Actualisation de l'application : recharge doux ou effacement complet après confirmation.
import { el, icon } from './ui/dom.js';
import { openActionSheet } from './ui/action-sheet.js';
import { confirmDialog } from './ui/dialog.js';
import { activateUpdateAndReload, clearAllAndReload } from './pwa.js';

/** Ouvre la feuille d'actualisation depuis le bouton de l'en-tête. */
export function openRefreshSheet() {
  openActionSheet({
    title: "Actualiser l'application",
    build: (body, close) => {
      body.append(el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: "Recharger l'application",
        on: {
          click: async () => {
            close();
            await activateUpdateAndReload();
          },
        },
      }));

      body.append(el('p', {
        className: 'field-hint',
        text: 'Vérifie la version disponible, puis recharge en conservant vos données.',
      }));

      body.append(el('button', {
        type: 'button',
        className: 'btn btn--danger btn--block',
        text: 'Tout effacer et recharger',
        on: {
          click: async () => {
            close();
            const confirmed = await confirmDialog({
              title: 'Cette action est définitive',
              message: 'Le dépôt, les adresses et la tournée seront supprimés de ce téléphone.',
              confirmLabel: 'Tout effacer',
            });
            if (confirmed) await clearAllAndReload();
          },
        },
      }));

      body.append(el('p', {
        className: 'field-hint field-hint--danger',
        text: 'Supprime le dépôt, les adresses et la tournée enregistrés sur ce téléphone.',
      }));

      body.append(el('button', {
        type: 'button',
        className: 'btn btn--quiet btn--block',
        text: 'Annuler',
        on: { click: close },
      }));
    },
  });

  // Icône discrète en tête de feuille, sans duplicate de texte accessible.
  const title = document.querySelector('.action-sheet__title');
  if (title) {
    const glyph = icon('refresh', 16);
    glyph.setAttribute('aria-hidden', 'true');
    title.prepend(glyph);
  }
}
