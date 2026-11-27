import { clear, el } from './dom.js';

let openId = 0;

/** Feuille du bas générique, fermable par Échap, par le fond ou par le bouton de fermeture. */
export function openActionSheet({ title, description = '', build, onClose = null }) {
  const root = document.getElementById('dialog-root');
  if (!root) return () => undefined;

  const id = `action-title-${++openId}`;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    root.replaceChildren();
    if (typeof onClose === 'function') onClose();
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') close();
  };

  const sheet = el('section', {
    className: 'action-sheet',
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
  document.addEventListener('keydown', onKeyDown);
  sheet.querySelector('button')?.focus({ preventScroll: true });

  return close;
}
