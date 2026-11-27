import { el } from './dom.js';

/** Poignée tactile : un appui bascule, un glissement vertical choisit la position. */
export function attachSheetDrag(sheet, onToggle) {
  const handle = sheet.querySelector('.sheet-handle');
  if (!handle) return;

  let startY = null;

  handle.addEventListener('pointerdown', (event) => {
    startY = event.clientY;
    delete handle.dataset.suppressClick;
    handle.setPointerCapture(event.pointerId);
  });

  handle.addEventListener('pointermove', (event) => {
    if (startY === null) return;
    const delta = Math.max(-140, Math.min(140, event.clientY - startY));
    sheet.style.transform = `translateY(${delta}px)`;
  });

  handle.addEventListener('pointerup', (event) => {
    if (startY === null) return;
    const delta = event.clientY - startY;
    startY = null;
    sheet.style.transform = '';
    // Les appuis simples sont gérés par le bouton ; ici seulement le glissement.
    if (Math.abs(delta) >= 24) {
      handle.dataset.suppressClick = '1';
      onToggle(delta < 0);
    }
  });

  handle.addEventListener('pointercancel', () => {
    startY = null;
    sheet.style.transform = '';
  });
}

/** Construit la poignée accessible de la feuille. */
export function sheetHandle(expanded, onToggle) {
  const handle = el('button', {
    type: 'button',
    className: 'sheet-handle',
    attrs: {
      'aria-label': expanded ? 'Réduire le panneau' : 'Agrandir le panneau',
      'aria-expanded': String(expanded),
    },
  });

  handle.addEventListener('click', () => {
    if (handle.dataset.suppressClick === '1') {
      delete handle.dataset.suppressClick;
      return;
    }
    onToggle();
  });
  return handle;
}
