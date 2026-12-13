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
  power: ['M12 3v8', 'M6.2 6.6a8 8 0 1 0 11.6 0'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'M17 17l4 4'],
  offline: ['M2 8.5a15 15 0 0 1 4-2.4', 'M2 3l20 18', 'M8.5 12.5a7 7 0 0 1 7 0.5', 'M5 9.5a11 11 0 0 1 3-1.4', 'M12 19h.01'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 11v6', 'M12 7.5h.01'],
  truck: ['M3 6h11v10H3V6Z', 'M14 10h4l3 3v3h-7v-6Z', 'M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', 'M18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  download: ['M12 3v12', 'M7.5 10.5 12 15l4.5-4.5', 'M4 20h16'],
  refresh: ['M20 11a8 8 0 0 0-14.3-4.9L4 8', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.3 4.9L20 16', 'M20 20v-4h-4'],
  share_old: ['M12 15V3', 'M8 7l4-4 4 4', 'M5 13v7h14v-7'],
  copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
  gear_old: ['M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z', 'M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06-2 2-.06-.06A1.7 1.7 0 0 0 16 18.4a1.7 1.7 0 0 0-1 1.55V20h-2.83v-.09A1.7 1.7 0 0 0 11.2 18.4a1.7 1.7 0 0 0-1.87.34l-.06.06-2-2 .06-.06A1.7 1.7 0 0 0 7.67 15a1.7 1.7 0 0 0-1.55-1H6v-2.83h.09A1.7 1.7 0 0 0 7.67 10.2a1.7 1.7 0 0 0-.34-1.87l-.06-.06 2-2 .06.06A1.7 1.7 0 0 0 11.2 6.67a1.7 1.7 0 0 0 1-1.55V5h2.83v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06 2 2-.06.06A1.7 1.7 0 0 0 19.4 10.2a1.7 1.7 0 0 0 1.55 1H21v2.83h-.09a1.7 1.7 0 0 0-1.51 1Z'],
  chevron: ['M9 6l6 6-6 6'],
  camera: ['M4 8h3l1.5-2h7L17 8h3v11H4V8Z', 'M12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z'],
  person: ['M12 12.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4.5 21a7.5 7.5 0 0 1 15 0'],
  lock: ['M6 11h12v9H6z', 'M9 11V8a3 3 0 0 1 6 0v3'],
  doc: ['M6 3h8l4 4v14H6V3Z', 'M14 3v4h4', 'M9 12h6', 'M9 16h6'],
  pin: ['M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z', 'M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z'],
  star: ['M12 3.5l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.6 6.6 20.4l1-6.1-4.4-4.3 6.1-.9L12 3.5Z'],
  gear: ["M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0", "M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"],
  share: ["M12 15V3", "M8 7l4-4 4 4", "M6 11H5a1 1 0 00-1 1v8a1 1 0 001 1h14a1 1 0 001-1v-8a1 1 0 00-1-1h-1"],
  calendar: ["M6.5 5h11a3 3 0 013 3v9.5a3 3 0 01-3 3h-11a3 3 0 01-3-3V8a3 3 0 013-3z", "M3.5 10h17M8 3v4M16 3v4"],
  navigate: ["M21 3L3 10.5l7.5 3 3 7.5z"],
  pinOutline: ["M12 21s-7-6.2-7-11.5a7 7 0 0114 0C19 14.8 12 21 12 21z", "M9.5 9.5a2.5 2.5 0 1 0 5.0 0a2.5 2.5 0 1 0 -5.0 0"],
  checkCircle: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0", "M7.5 12.5l3 3 6-6.5"],
  xCircle: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0", "M9 9l6 6M15 9l-6 6"],
  play: ["M7 4v16l13-8z"],
  pause: ["M9 5v14", "M15 5v14"],
  houseFill: ["M3 21V10l9-6 9 6v11z"],
  house: ["M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"],
  refresh2: ["M20 12a8 8 0 11-2.3-5.6M20 4v5h-5"],
  chevronLeft: ["M15 6l-6 6 6 6"],
  chevronDown: ["M6 9l6 6 6-6"],
  chevronUp: ["M6 15l6-6 6 6"],
  check2: ["M5 12.5l4.5 4.5L19 7"],
  clock2: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0", "M12 7v5l3 2"],
  bag: ["M4 7h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1z", "M9 7V5a3 3 0 016 0v2"],
  lines: ["M4 7h16M4 12h10M4 17h7"],
  downloadTray: ["M12 4v11M7 10l5 5 5-5M5 20h14"],
  uploadTray: ["M12 15V4M7 9l5-5 5 5M5 20h14"],
  star2: ["M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 2.8 1.1-6.1-4.5-4.3 6.1-.8z"],
  sparkle2: ["M12 2l2.2 6.2L20 10l-5.8 1.8L12 18l-2.2-6.2L4 10l5.8-1.8z"],
  info2: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0", "M12 11v6M12 7.5v.5"],
  search2: ["M4 11a7 7 0 1 0 14 0a7 7 0 1 0 -14 0", "M20 20l-3.5-3.5"],
  camera2: ["M4 8h3l2-3h6l2 3h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z", "M8.5 13a3.5 3.5 0 1 0 7.0 0a3.5 3.5 0 1 0 -7.0 0"],
  reorder: ['M7 4v16', 'M3 8l4-4 4 4', 'M17 20V4', 'M13 16l4 4 4-4'],
  building: ['M5 21V4h9v17', 'M14 9h5v12', 'M3 21h18', 'M8 8h.01', 'M8 12h.01', 'M8 16h.01'],
  arrowToBar: ['M4 12h12', 'M12 8l4 4-4 4', 'M20 5v14'],
  basket: ['M5 11l1.8-5h10.4L19 11', 'M3.5 11h17', 'M5 11l1 8h12l1-8', 'M10 14v2', 'M14 14v2'],
  box: ['M3 8l9-4 9 4-9 4-9-4z', 'M3 8v8l9 4 9-4V8', 'M12 12v8'],
  grip: ['M9 6h.01', 'M15 6h.01', 'M9 12h.01', 'M15 12h.01', 'M9 18h.01', 'M15 18h.01'],
  routeLine: ["M4 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0", "M16 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0", "M8 18h6a4 4 0 000-8h-4a4 4 0 010-8h6"],
  tag: ['M3 12V4a1 1 0 011-1h8l9 9-9 9-9-9z', 'M7.5 7.5h.01'],
  phone: ["M7 3h3l1.5 4-2 1.5a11 11 0 006 6l1.5-2 4 1.5v3a2 2 0 01-2 2A17 17 0 015 5a2 2 0 012-2z"],
  mail: ["M4 6h16v12H4z", "M4 7l8 6 8-6"],
  bell: ["M12 3a6 6 0 00-6 6v4l-2 3h16l-2-3V9a6 6 0 00-6-6z", "M10 19a2 2 0 004 0"],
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

  for (const [name, value] of Object.entries(options.style ?? {})) {
    if (value !== null && value !== undefined) node.style.setProperty(name, String(value));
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
export function icon(name, size = 20, options = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', options.fill ? 'currentColor' : 'none');
  svg.setAttribute('stroke', options.fill ? 'none' : 'currentColor');
  svg.setAttribute('stroke-width', String(options.stroke ?? 1.9));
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
