import { clear, el } from './dom.js';
import { closeOverlay } from './overlay.js';
import { trapFocus } from './focus-trap.js';

let openId = 0;

/** Feuille du bas générique, fermable par Échap, par le fond ou par le bouton de fermeture. */
export function openActionSheet({ title, description = '', build, onClose = null, className = '' }) {
  const root = document.getElementById('dialog-root');
  if (!root) return () => undefined;

  const id = `action-title-${++openId}`;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    sheet.removeEventListener('dialogclose', onDialogClose);
    releaseFocus?.();
    closeOverlay(root, () => {
      // Ne retire QUE cette feuille : une feuille ouverte juste après (enchaînement) reste affichée.
      backdrop.remove();
      sheet.remove();
      if (typeof onClose === 'function') onClose();
    });
  };

  const onDialogClose = () => close();

  const sheet = el('section', {
    className: `action-sheet${className ? ` ${className}` : ''}`,
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id },
  }, [
    el('div', { className: 'action-sheet__grip', attrs: { 'aria-hidden': 'true' } }),
    el('h2', { className: 'action-sheet__title', attrs: { id }, text: title }),
  ]);

  if (description !== '') {
    sheet.append(el('p', { className: 'action-sheet__description', text: description }));
  }

  const body = el('div', { className: 'action-sheet__body' });
  sheet.append(body);
  build(body, close);

  const backdrop = el('div', {
    className: 'action-backdrop',
    attrs: { 'aria-hidden': 'true' },
    on: { click: (event) => { if (event.target === backdrop) close(); } },
  });

  clear(root);
  root.append(backdrop, sheet);
  sheet.addEventListener('dialogclose', onDialogClose);
  const releaseFocus = trapFocus(sheet);

  return close;
}
