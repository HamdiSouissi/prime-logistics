// V1.6 — Zone utile du bureau : les fenêtres ne passent jamais sous le Dock.

const MARGE_DOCK = 12;
const MARGE_ECRAN = 16;

/** Bas utile (px depuis le haut de l'écran) : haut du Dock visible − 12 px, sinon bas de l'écran − 16 px. */
export function basUtile() {
  const vh = window.innerHeight;
  const dock = document.getElementById('lg-dock');
  if (dock) {
    const style = window.getComputedStyle(dock);
    const visible = style.display !== 'none' && style.visibility !== 'hidden';
    const r = dock.getBoundingClientRect();
    if (visible && r.height > 0 && r.top > 0 && r.top <= vh) return Math.round(r.top - MARGE_DOCK);
  }
  return vh - MARGE_ECRAN;
}

/**
 * Garantit y + h ≤ basUtile(). Réduit d'abord la hauteur jusqu'à hauteurMin,
 * puis remonte y jusqu'à hautMin ; si l'écran est trop petit, la hauteur devient l'espace disponible.
 */
export function bornerFenetre({ x, y, w, h }, { largeurMin = 340, hauteurMin = 280, hautMin = 40 } = {}) {
  const bas = basUtile();
  let nh = h;
  let ny = Math.max(hautMin, y);
  if (ny + nh > bas) nh = Math.max(hauteurMin, bas - ny);
  if (ny + nh > bas) ny = Math.max(hautMin, bas - nh);
  if (ny + nh > bas) nh = Math.max(0, bas - ny);
  const nw = Math.min(Math.max(largeurMin, w), Math.max(largeurMin, window.innerWidth - 2 * MARGE_ECRAN));
  return { x, y: Math.round(ny), w: Math.round(nw), h: Math.round(nh) };
}

/** Observe l'apparition, la disparition ou le changement de taille du Dock pour reborner les fenêtres. */
export function observerDock(onChange) {
  if (typeof document === 'undefined' || typeof onChange !== 'function') return () => {};
  let resizeObs = null;
  let mutObs = null;
  let dockActuel = null;
  const attacher = () => {
    const dock = document.getElementById('lg-dock');
    if (dock === dockActuel) return;
    resizeObs?.disconnect();
    mutObs?.disconnect();
    dockActuel = dock;
    if (!dock) return;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(() => onChange());
      resizeObs.observe(dock);
    }
    if (typeof MutationObserver !== 'undefined') {
      mutObs = new MutationObserver(() => onChange());
      mutObs.observe(dock, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    }
  };
  attacher();
  const rootObs = typeof MutationObserver !== 'undefined' && document.body
    ? new MutationObserver(() => {
      const avant = dockActuel;
      attacher();
      if (dockActuel !== avant) onChange();
    })
    : null;
  rootObs?.observe(document.body, { childList: true, subtree: true });
  return () => {
    resizeObs?.disconnect();
    mutObs?.disconnect();
    rootObs?.disconnect();
  };
}
