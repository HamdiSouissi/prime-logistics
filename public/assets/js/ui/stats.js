// Cartes de chiffres réutilisables : libellé et valeur chacun sur une ligne (A13).
// La taille de la valeur est calculée en CSS par container query ; fitText() est le
// repli des WebView qui ne comprennent pas `cqi`.
import { el } from './dom.js';

const supportsContainerQueries = typeof CSS !== 'undefined'
  && typeof CSS.supports === 'function'
  && CSS.supports('container-type', 'inline-size');

/** Réduit la valeur d'un pixel à la fois tant qu'elle déborde de sa case. */
export function fitText(node) {
  if (!node || supportsContainerQueries) return;
  node.style.fontSize = '';
  const base = Number.parseFloat(window.getComputedStyle(node).fontSize) || 20;
  let size = Math.min(20, base);
  node.style.fontSize = `${size}px`;
  while (node.scrollWidth > node.clientWidth && size > 13) {
    size -= 1;
    node.style.fontSize = `${size}px`;
  }
}

/** Applique le repli à toutes les cartes déjà présentes dans le document. */
export function fitAllStats() {
  if (supportsContainerQueries) return;
  document.querySelectorAll('.stat__value').forEach(fitText);
}

/**
 * Construit une carte de chiffres.
 * @param {Array<{label:string,value?:string,tone?:string,node?:HTMLElement}>} items
 * @returns {HTMLElement}
 */
export function createStats(items = []) {
  const grid = el('div', { className: 'stats stats--clarity' });
  for (const item of items) {
    const value = String(item.value ?? '—');
    const node = el('div', { className: 'stat' }, [
      el('span', {
        className: 'stat__label',
        text: String(item.label ?? ''),
        attrs: { title: String(item.label ?? '') },
      }),
      item.node ?? el('span', {
        className: `stat__value${item.tone ? ` stat__value--${item.tone}` : ''}`,
        text: value,
        dataset: { n: String(Math.max(4, value.length)) },
        attrs: { title: value },
      }),
    ]);
    node.style.setProperty('--n', String(Math.max(4, value.length)));
    grid.append(node);
  }
  window.requestAnimationFrame(() => fitAllStats());
  return grid;
}

if (typeof window !== 'undefined' && !supportsContainerQueries) {
  window.addEventListener('resize', fitAllStats, { passive: true });
}
