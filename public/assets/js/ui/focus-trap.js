// Piège de focus partagé par les dialogues et les feuilles d'actions.

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])',
  'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** Garde le focus dans le conteneur et le restitue à la fermeture. */
export function trapFocus(container, previous = document.activeElement) {
  const focusables = () => [...container.querySelectorAll(FOCUSABLE)]
    .filter((node) => node.getClientRects().length > 0);

  const onKeyDown = (event) => {
    // Un dialogue retiré sans fermeture explicite ne doit pas piéger le clavier.
    if (!container.isConnected) {
      document.removeEventListener('keydown', onKeyDown, true);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      container.dispatchEvent(new CustomEvent('dialogclose', { bubbles: true }));
      return;
    }
    if (event.key !== 'Tab') return;

    const nodes = focusables();
    if (nodes.length === 0) {
      event.preventDefault();
      container.focus?.({ preventScroll: true });
      return;
    }
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    const index = nodes.indexOf(active);

    // Tab depuis le dernier ou depuis un élément extérieur ramène au premier.
    if (event.shiftKey) {
      if (index <= 0) {
        event.preventDefault();
        last.focus();
      }
    } else if (index === -1 || index === nodes.length - 1) {
      event.preventDefault();
      first.focus();
    }
  };

  document.addEventListener('keydown', onKeyDown, true);
  focusables()[0]?.focus({ preventScroll: true });

  return () => {
    document.removeEventListener('keydown', onKeyDown, true);
    if (previous instanceof HTMLElement && document.contains(previous)) {
      previous.focus({ preventScroll: true });
    }
  };
}
