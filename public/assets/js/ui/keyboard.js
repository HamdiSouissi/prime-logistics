// Clavier mobile : le champ actif reste visible dans son panneau, jamais en faisant glisser la page.

// Audit QUA-07 : fenêtres et panneaux Liquid Glass du bureau inclus.
const SCROLL_CONTAINERS = '.sheet-scroll, .add-sheet__body, .action-sheet__body, .lg-panel__body, .lg-install-sheet, .tt-alert__list';
const EDITABLE_FIELDS = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select, [contenteditable="true"]';
const VISIBLE_MARGIN = 12;

let activeField = null;

function scrollablePanel(field) {
  let node = field.parentElement;
  while (node && node !== document.body) {
    if (typeof node.matches === 'function' && node.matches(SCROLL_CONTAINERS)) return node;
    node = node.parentElement;
  }
  return null;
}

/** Équivalent de scrollIntoView limité au panneau : la page reste immobile. */
function scrollFieldIntoPanel(field) {
  const panel = scrollablePanel(field);
  if (!panel) return;

  requestAnimationFrame(() => {
    if (!field.isConnected || document.activeElement !== field) return;

    const fieldRect = field.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    let delta = 0;

    if (fieldRect.top < panelRect.top + VISIBLE_MARGIN) {
      delta = fieldRect.top - panelRect.top - VISIBLE_MARGIN;
    } else if (fieldRect.bottom > panelRect.bottom - VISIBLE_MARGIN) {
      delta = fieldRect.bottom - panelRect.bottom + VISIBLE_MARGIN;
    }
    if (delta === 0) return;

    const maxScroll = Math.max(0, panel.scrollHeight - panel.clientHeight);
    const top = Math.max(0, Math.min(maxScroll, panel.scrollTop + delta));
    if (typeof panel.scrollTo === 'function') panel.scrollTo({ top, behavior: 'smooth' });
    else panel.scrollTop = top;
  });
}

/** Installe les écouteurs une seule fois, même si le module est importé tard. */
export function initKeyboardViewport() {
  if (initKeyboardViewport.installed) return;
  initKeyboardViewport.installed = true;

  document.addEventListener('focusin', (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches(EDITABLE_FIELDS)) return;
    activeField = event.target;
    scrollFieldIntoPanel(activeField);
  });

  document.addEventListener('focusout', () => {
    activeField = null;
  });

  // Le clavier iOS redimensionne visualViewport après le focus : on recalcule alors.
  window.visualViewport?.addEventListener('resize', () => {
    if (activeField) scrollFieldIntoPanel(activeField);
  });
  window.addEventListener('resize', () => {
    if (activeField) scrollFieldIntoPanel(activeField);
  });
}
