// Fabrique d'éléments DOM : aucune donnée n'est jamais injectée via innerHTML.
const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = {
  route: ['M6 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M18 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M8.7 16.2c2.6-1.4 3.1-3.9 3.3-6.2', 'M6 10V7h9V4'],
  home: ['M3 10.6 12 3l9 7.6', 'M5.6 9.4V21h12.8V9.4', 'M9.6 21v-6.2h4.8V21'],
  plus: ['M12 5v14', 'M5 12h14'],
  close: ['M6 6l12 12', 'M18 6 6 18'],
  pencil: ['M4 20h4l10-10-4-4L4 16v4Z', 'M13.5 6.5 17.5 10.5'],
  cross: ['M6 6l12 12', 'M18 6 6 18'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7v5l3.5 2'],
  sparkle: ['M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z', 'M18.5 16.5 19.5 19l2.5 1-2.5 1-1 2.5-1-2.5L15 20l2.5-1 1-2.5Z'],
  back: ['M15 5 8 12l7 7', 'M8 12h12'],
  recenter: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M12 2v3', 'M12 19v3', 'M2 12h3', 'M19 12h3'],
  check: ['M4 12.5 9 17.5 20 6.5'],
  warning: ['M12 3 2.5 20h19L12 3Z', 'M12 9v5', 'M12 17.2h.01'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'M17 17l4 4'],
  offline: ['M2 8.5a15 15 0 0 1 4-2.4', 'M2 3l20 18', 'M8.5 12.5a7 7 0 0 1 7 0.5', 'M5 9.5a11 11 0 0 1 3-1.4', 'M12 19h.01'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 11v6', 'M12 7.5h.01'],
  truck: ['M3 6h11v10H3V6Z', 'M14 10h4l3 3v3h-7v-6Z', 'M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', 'M18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  download: ['M12 3v12', 'M7.5 10.5 12 15l4.5-4.5', 'M4 20h16'],
  refresh: ['M20 11a8 8 0 0 0-14.3-4.9L4 8', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.3 4.9L20 16', 'M20 20v-4h-4'],
  share: ['M12 15V3', 'M8 7l4-4 4 4', 'M5 13v7h14v-7'],
  copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
  gear: ['M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z', 'M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06-2 2-.06-.06A1.7 1.7 0 0 0 16 18.4a1.7 1.7 0 0 0-1 1.55V20h-2.83v-.09A1.7 1.7 0 0 0 11.2 18.4a1.7 1.7 0 0 0-1.87.34l-.06.06-2-2 .06-.06A1.7 1.7 0 0 0 7.67 15a1.7 1.7 0 0 0-1.55-1H6v-2.83h.09A1.7 1.7 0 0 0 7.67 10.2a1.7 1.7 0 0 0-.34-1.87l-.06-.06 2-2 .06.06A1.7 1.7 0 0 0 11.2 6.67a1.7 1.7 0 0 0 1-1.55V5h2.83v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06 2 2-.06.06A1.7 1.7 0 0 0 19.4 10.2a1.7 1.7 0 0 0 1.55 1H21v2.83h-.09a1.7 1.7 0 0 0-1.51 1Z'],
  chevron: ['M9 6l6 6-6 6'],
  camera: ['M4 8h3l1.5-2h7L17 8h3v11H4V8Z', 'M12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z'],
  person: ['M12 12.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4.5 21a7.5 7.5 0 0 1 15 0'],
  lock: ['M6 11h12v9H6z', 'M9 11V8a3 3 0 0 1 6 0v3'],
  doc: ['M6 3h8l4 4v14H6V3Z', 'M14 3v4h4', 'M9 12h6', 'M9 16h6'],
  pin: ['M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z', 'M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z'],
  star: ['M12 3.5l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.6 6.6 20.4l1-6.1-4.4-4.3 6.1-.9L12 3.5Z'],
};

/** Amène un élément dans son conteneur défilant sans toucher au document ni aux ancêtres. */
export function scrollWithin(container, node, smooth = false) {
  if (!container || !node?.isConnected) return;
  const item = node.getBoundingClientRect();
  const view = container.getBoundingClientRect();
  let delta = 0;
  if (item.top < view.top) delta = item.top - view.top;
  else if (item.bottom > view.bottom) delta = item.bottom - view.bottom;
  if (delta === 0) return;
  const max = Math.max(0, container.scrollHeight - container.clientHeight);
  const top = Math.max(0, Math.min(max, container.scrollTop + delta));
  if (typeof container.scrollTo === 'function') container.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
  else container.scrollTop = top;
}

/** Crée un élément HTML avec texte, attributs, dataset, écouteurs et enfants. */
export function el(tag, options = {}, children = []) {
  const node = document.createElement(tag);

  if (options.className) node.className = options.className;
  if (options.text !== undefined && options.text !== null) {
    node.textContent = String(options.text);
  }

  for (const [name, value] of Object.entries(options.attrs ?? {})) {
    if (value !== null && value !== undefined && value !== false) {
      node.setAttribute(name, value === true ? '' : String(value));
    }
  }

  for (const [name, value] of Object.entries(options.dataset ?? {})) {
    node.dataset[name] = String(value);
  }

  for (const [eventName, handler] of Object.entries(options.on ?? {})) {
    node.addEventListener(eventName, handler);
  }

  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) node.append(child);
  }

  return node;
}

/** Crée une icône SVG en ligne, sans dépendance ni police d'icônes. */
export function icon(name, size = 20) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (const pathData of ICON_PATHS[name] ?? []) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathData);
    svg.append(path);
  }

  return svg;
}

/** Remplace tout le contenu d'un nœud. */
export function clear(node) {
  node.replaceChildren();
}
