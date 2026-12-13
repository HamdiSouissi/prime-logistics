import { el } from './dom.js';
import { closeOverlay } from './overlay.js';
import { trapFocus } from './focus-trap.js';
import { ileBureauActive, confirmerIleBooleen } from './ile-bureau.js';

/** Dialogue de confirmation centré, fermable par Échap et par clic extérieur. */
export function confirmDialog({ title, message, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', danger = false }) {
  if (ileBureauActive()) {
    return confirmerIleBooleen({ titre: title, message, libelleConfirmer: confirmLabel, libelleAnnuler: cancelLabel, danger });
  }
  return new Promise((resolve) => {
    const root = document.getElementById('dialog-root');
    if (!root) {
      resolve(false);
      return;
    }

    let settled = false;
    let releaseFocus = null;
    const onDialogClose = () => finish(false);
    const finish = (answer) => {
      if (settled) return;
      settled = true;
      dialog.removeEventListener('dialogclose', onDialogClose);
      releaseFocus?.();
      resolve(answer);
      // Ne retire que ce dialogue (un popup ouvert ensuite reste affiché).
      closeOverlay(root, () => backdrop.remove());
    };

    const dialog = el('div', {
      className: 'dialog',
      attrs: { role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'dialog-title' },
    }, [
      el('h2', { attrs: { id: 'dialog-title' }, text: title }),
      el('p', { text: message }),
      el('div', { className: 'dialog__actions' }, [
        el('button', {
          type: 'button',
          className: 'btn btn--secondary',
          text: cancelLabel,
          on: { click: () => finish(false) },
        }),
        el('button', {
          type: 'button',
          className: `btn btn--${danger ? 'danger' : 'primary'}`,
          text: confirmLabel,
          on: { click: () => finish(true) },
        }),
      ]),
    ]);

    const backdrop = el('div', {
      className: 'dialog-backdrop',
      on: { click: (event) => { if (event.target === backdrop) finish(false); } },
    }, [dialog]);

    root.append(backdrop);
    dialog.addEventListener('dialogclose', onDialogClose);
    releaseFocus = trapFocus(dialog);
  });
}
