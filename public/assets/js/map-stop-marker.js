// V1.7.2 — Fabricant unique de marqueurs d'arrêt pour les cartes bureau (admin / dispatcher).

const HEX_OK = /^#[0-9A-Fa-f]{6}$/;

function couleurSure(couleur) {
  if (typeof couleur !== 'string') return null;
  const c = couleur.trim().toUpperCase();
  return HEX_OK.test(c) ? c : null;
}

function creerBadgeSvg(type) {
  const ns = 'http://www.w3.org/2000/svg';
  const badge = document.createElement('span');
  badge.className = `lg-stop-pin__badge lg-stop-pin__badge--${type === 'fait' ? 'done' : 'fail'}`;
  badge.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', '9');
  svg.setAttribute('height', '9');
  svg.setAttribute('fill', 'none');
  const path = document.createElementNS(ns, 'path');
  if (type === 'fait') {
    path.setAttribute('d', 'M2.5 6.2L5 8.7L9.5 3.6');
    path.setAttribute('stroke', '#FFFFFF');
    path.setAttribute('stroke-width', '2.1');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
  } else {
    const l = document.createElementNS(ns, 'line');
    l.setAttribute('x1', '6');
    l.setAttribute('y1', '2.4');
    l.setAttribute('x2', '6');
    l.setAttribute('y2', '6.8');
    l.setAttribute('stroke', '#FFFFFF');
    l.setAttribute('stroke-width', '2');
    l.setAttribute('stroke-linecap', 'round');
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '6');
    c.setAttribute('cy', '9.3');
    c.setAttribute('r', '1.05');
    c.setAttribute('fill', '#FFFFFF');
    svg.append(l, c);
  }
  badge.append(svg);
  return badge;
}

/**
 * Construit une icône Leaflet unifiée pour un point sur les cartes bureau.
 * - Point sans tournée (`couleur` ou `numero` absent) : point neutre sans numéro.
 * - Point affecté : cercle coloré, numéro blanc centré (1-based).
 * - État : 'normal' | 'prochain' (anneau + plus grand) | 'fait' (badge coche) | 'echec' (badge alerte).
 */
export function creerIconeArret({
  couleur = null,
  numero = null,
  etat = 'normal',
  archive = false,
  opacite = 1,
} = {}) {
  const L = globalThis.L;
  const col = couleurSure(couleur);
  const num = Number.isInteger(Number(numero)) && Number(numero) > 0 ? Number(numero) : null;

  if (!col || num === null) {
    const point = document.createElement('span');
    point.className = `lg-stop-pin lg-stop-pin--neutral${archive ? ' lg-stop-pin--archived' : ''}`;
    if (opacite < 1) point.style.opacity = String(opacite);
    return L.divIcon({
      className: 'lg-stop-icon-wrap',
      html: point,
      iconSize: [14, 14],
      iconAnchor: [7, 7],
    });
  }

  const estProchain = etat === 'prochain';
  const taille = estProchain ? 28 : 24;
  const wrap = document.createElement('div');
  wrap.className = `lg-stop-pin${estProchain ? ' lg-stop-pin--next' : ''}${etat === 'fait' ? ' lg-stop-pin--done' : ''}${etat === 'echec' ? ' lg-stop-pin--fail' : ''}`;
  wrap.style.background = col;
  if (opacite < 1) wrap.style.opacity = String(opacite);
  if (estProchain) wrap.style.setProperty('--lg-pin-color', col);

  const label = document.createElement('span');
  label.className = 'lg-stop-pin__num';
  label.textContent = String(num);
  wrap.append(label);

  if (etat === 'fait' || etat === 'echec') {
    wrap.append(creerBadgeSvg(etat));
  }

  return L.divIcon({
    className: 'lg-stop-icon-wrap',
    html: wrap,
    iconSize: [taille, taille],
    iconAnchor: [taille / 2, taille / 2],
  });
}

/**
 * Construit un marqueur Leaflet d'arrêt avec icône unifiée et z-index cohérent.
 */
export function creerMarqueurArret(latlng, {
  couleur = null,
  numero = null,
  etat = 'normal',
  archive = false,
  opacite = 1,
  zIndexOffset = null,
  keyboard = false,
  interactive = true,
} = {}) {
  const L = globalThis.L;
  const icone = creerIconeArret({ couleur, numero, etat, archive, opacite });
  const zIndex = zIndexOffset !== null
    ? zIndexOffset
    : (etat === 'prochain' ? 280 : (couleur && numero ? 180 : 60));
  return L.marker(latlng, {
    icon: icone,
    zIndexOffset: zIndex,
    keyboard,
    interactive,
  });
}
