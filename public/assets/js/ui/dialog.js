import { el } from './dom.js';

/** Dialogue de confirmation centré, fermable par Échap et par clic extérieur. */
export function confirmDialog({ title, message, confirmLabel = 'Confirmer', cancelLabel = 'Annuler' }) {
  return new Promise((resolve) => {
    const root = document.getElementById('dialog-root');
    if (!root) {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (answer) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown);
      root.replaceChildren();
      resolve(answer);
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') finish(false);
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
          className: 'btn btn--primary',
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
    document.addEventListener('keydown', onKeyDown);
    dialog.querySelector('button')?.focus();
  });
}
