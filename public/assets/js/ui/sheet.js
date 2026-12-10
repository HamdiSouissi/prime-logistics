// Panneau bas : deux crans visibles (70 % par défaut, ~220 px réduit).
// Toute la géométrie est calculée en pixels à partir de visualViewport.height :
// aucun `dvh` n'intervient dans la hauteur du panneau, même sur un WebView ancien.
// Le panneau garde sa hauteur pleine et se décale verticalement : le pied est
// contre-décalé en CSS pour rester ancré au bas de la zone visible.

import { el } from './dom.js';

const POSITIONS = ['reduced', 'full'];
const VISIBLE_RATIO = 0.7;
const REDUCED_MIN = 200;
const REDUCED_MAX = 236;
const REDUCED_RATIO = 0.26;
const DEFAULT_POSITION = 'full';
const DRAG_THRESHOLD = 6;
const FLICK_SPEED = 0.45;
const VELOCITY_WINDOW = 120;
const KEYBOARD_GAP = 80;
const MIN_KEYBOARD_HEIGHT = 120;
const SNAP_DURATION = 420;
const EDITABLE = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select, [contenteditable="true"]';

let activeSheet = null;
let positionListener = null;
let viewportListenerInstalled = false;
let resizeFrame = 0;
let lastViewportHeight = 0;

/** Enregistre l'action à lancer quand le panneau change de cran (carte, par exemple). */
export function onSheetPositionChange(listener) {
  positionListener = typeof listener === 'function' ? listener : null;
}

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Hauteur de référence : le clavier virtuel réduit visualViewport, pas innerHeight. */
function viewportHeight() {
  return Math.max(1, window.visualViewport?.height || window.innerHeight || 1);
}

function fullHeight() {
  return Math.round(viewportHeight() * VISIBLE_RATIO);
}

/** Zone sûre basse réelle (pixels), lue sur une sonde CSS. */
let safeProbe = null;
function safeBottom() {
  if (!safeProbe) {
    safeProbe = document.createElement('div');
    safeProbe.style.cssText = 'position:fixed;left:0;bottom:0;width:0;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none';
    document.body.append(safeProbe);
  }
  return safeProbe.getBoundingClientRect().height || 0;
}
/** Bande visible du cran réduit : 200–236 px selon l'écran (DESIGN §2). */
export function reducedHeight() {
  // Un panneau peut demander une bande réduite plus haute (Tournée en cours : 4 boutons + navigation).
  const wanted = Number(activeSheet?.sheet?.dataset?.reducedHeight);
  if (Number.isFinite(wanted) && wanted > 0) return Math.round(wanted + Math.min(34, safeBottom()));
  return Math.round(Math.max(REDUCED_MIN, Math.min(REDUCED_MAX, viewportHeight() * REDUCED_RATIO)));
}

function maxOffset() {
  return Math.max(0, fullHeight() - reducedHeight());
}

function offsetFor(position) {
  return position === 'full' ? 0 : maxOffset();
}

function writeGeometry(entry) {
  // V1.3.2 : côté chauffeur Liquid Glass, la fenêtre a une géométrie fixe (chauffeur-lg.js).
  if (document.body.classList.contains('lg-chauffeur')) return;
  const height = entry.keyboardOpen ? entry.keyboardHeight : fullHeight();
  const offset = entry.keyboardOpen ? 0 : entry.offset;
  entry.sheet.style.setProperty('--sheet-height', `${Math.round(height)}px`);
  entry.sheet.style.setProperty('--sheet-hidden-offset', `${Math.round(offset)}px`);
  // Le bouton « Recentrer » suit la bande réellement visible, y compris pendant le glisser.
  document.documentElement.style.setProperty('--sheet-visible-height', `${Math.round(height - offset)}px`);
}

function applyPosition(entry, position, animate) {
  entry.position = position;
  entry.offset = offsetFor(position);
  writeGeometry(entry);
  entry.sheet.style.transition = animate && !reducedMotion()
    ? `transform ${SNAP_DURATION}ms var(--ease-sheet)`
    : 'none';
  entry.handle.setAttribute('aria-expanded', String(position === 'full'));
  entry.sheet.classList.toggle('is-reduced', position === 'reduced');
  if (typeof positionListener === 'function') positionListener(position);
}

/** Change de cran, ou reste sur place si la position est déjà la bonne. */
export function setSheetPosition(position) {
  if (!activeSheet || !POSITIONS.includes(position) || activeSheet.position === position) return;
  applyPosition(activeSheet, position, true);
}

/** Oublie le panneau quand l'accueil est caché : plus aucun calcul de clavier dessus. */
export function releaseSheet() {
  activeSheet = null;
}

/**
 * V1.29 : cran du panneau actif ('reduced' ou 'full'), ou null s'il n'y en a aucun.
 * Sert à restaurer la position quand un écran reconstruit sa fenêtre.
 */
export function getPositionPanneau() {
  return activeSheet?.position ?? null;
}

function handleViewportResize() {
  const entry = activeSheet;
  const height = viewportHeight();
  // Garde-fou : un resize sans changement de hauteur ne réécrit rien, donc aucun cycle.
  if (!entry || Math.abs(height - lastViewportHeight) < 1) return;
  lastViewportHeight = height;

  if (height < entry.baselineViewport - KEYBOARD_GAP) {
    if (!entry.keyboardOpen) {
      entry.previous = entry.position;
      entry.keyboardOpen = true;
    }
    entry.keyboardHeight = Math.max(MIN_KEYBOARD_HEIGHT, Math.min(fullHeight(), height - KEYBOARD_GAP));
    entry.sheet.style.transition = 'none';
    if (!entry.drag) writeGeometry(entry);
    return;
  }

  if (entry.keyboardOpen) {
    entry.baselineViewport = height;
    entry.keyboardOpen = false;
    applyPosition(entry, entry.previous, true);
  } else if (!entry.drag) {
    writeGeometry(entry);
  }
}

/** Une seule écriture par image, quel que soit le nombre d'événements reçus. */
function scheduleViewportResize() {
  if (resizeFrame) return;
  resizeFrame = window.requestAnimationFrame(() => {
    resizeFrame = 0;
    handleViewportResize();
  });
}

function ensureViewportListener() {
  if (viewportListenerInstalled) return;
  viewportListenerInstalled = true;
  window.visualViewport?.addEventListener('resize', scheduleViewportResize);
  window.addEventListener('resize', scheduleViewportResize);
  window.addEventListener('orientationchange', scheduleViewportResize);
}

function velocityOf(samples) {
  if (samples.length < 2) return 0;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const elapsed = last.time - first.time;
  return elapsed > 0 ? (last.y - first.y) / elapsed : 0;
}

function recordSample(drag, y) {
  const now = performance.now();
  drag.samples.push({ y, time: now });
  while (drag.samples.length > 2 && now - drag.samples[0].time > VELOCITY_WINDOW) {
    drag.samples.shift();
  }
}

function clampOffset(offset) {
  return Math.max(0, Math.min(maxOffset(), offset));
}

function dragTarget(entry, drag, delta) {
  const speed = velocityOf(drag.samples);
  if (speed < -FLICK_SPEED) return 'full';
  if (speed > FLICK_SPEED) return 'reduced';

  const currentOffset = drag.startOffset + delta;
  return POSITIONS.reduce((best, position) => (
    Math.abs(offsetFor(position) - currentOffset) < Math.abs(offsetFor(best) - currentOffset)
      ? position
      : best
  ), POSITIONS[0]);
}

/** Relâche toujours la capture et le geste, y compris sur annulation ou perte de capture. */
function releaseDrag(entry, node, event, cancelled) {
  const drag = entry.drag;
  entry.drag = null;
  if (!drag || drag.id !== event.pointerId) return;

  if (node.hasPointerCapture?.(drag.id)) node.releasePointerCapture(drag.id);
  if (!drag.moved) return;

  if (cancelled) {
    applyPosition(entry, entry.position, false);
    return;
  }

  recordSample(drag, event.clientY);
  const delta = clampOffset(drag.startOffset + (event.clientY - drag.startY)) - drag.startOffset;
  entry.suppressClick = true;
  window.setTimeout(() => { entry.suppressClick = false; }, 0);
  applyPosition(entry, dragTarget(entry, drag, delta), true);
}

/** Un geste sur la liste ne déplace le panneau que si elle est déjà en haut et qu'on tire vers le bas. */
function bindDrag(entry, node, fromHeader) {
  node.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // Ne jamais démarrer un geste de panneau depuis un contrôle : il doit rester cliquable.
    if (event.target.closest?.('button:not(.sheet-handle), input, textarea, select, a, [contenteditable="true"]')) {
      return;
    }
    if (entry.drag) return; // Ignorer le second doigt plutôt que d'écraser le geste en cours.
    entry.suppressClick = false;
    // Le ressort de l'aimantation précédente ne doit pas ralentir le seuil du nouveau geste.
    entry.sheet.style.transition = 'none';
    entry.drag = {
      id: event.pointerId,
      startY: event.clientY,
      startOffset: entry.offset,
      startScrollTop: entry.scroller?.scrollTop ?? 0,
      moved: false,
      samples: [],
    };
  });

  node.addEventListener('pointermove', (event) => {
    const drag = entry.drag;
    if (!drag || drag.id !== event.pointerId) return;

    const rawDelta = event.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(rawDelta) < DRAG_THRESHOLD) return;
      if (!fromHeader && (rawDelta < 0 || drag.startScrollTop > 0)) {
        entry.drag = null;
        return;
      }
      drag.moved = true;
      entry.sheet.style.transition = 'none';
      try { node.setPointerCapture(event.pointerId); } catch { /* Pointeur synthétique : pas de capture disponible. */ }
    }

    entry.offset = clampOffset(drag.startOffset + rawDelta);
    writeGeometry(entry);
    recordSample(drag, event.clientY);
  });

  node.addEventListener('pointerup', (event) => {
    const moved = entry.drag?.moved === true;
    releaseDrag(entry, node, event, false);
    // WebKit ne synthétise pas toujours de click sur un texte d'en-tête avec touch-action:none :
    // l'appui doit agrandir dès le pointerup, y compris sur la poignée visuelle.
    if (fromHeader && !moved && !event.target.closest?.('.sheet-handle') && entry.position === 'reduced') {
      applyPosition(entry, 'full', true);
      entry.suppressClick = true;
      window.setTimeout(() => { entry.suppressClick = false; }, 0);
    }
  });
  node.addEventListener('pointercancel', (event) => releaseDrag(entry, node, event, true));
  node.addEventListener('lostpointercapture', (event) => {
    // Un toucher capture implicitement sa cible initiale (souvent la poignée) : cette
    // perte-là remonte jusqu'à l'en-tête mais ne concerne pas la capture que nous avons posée.
    if (event.target !== node) return;
    releaseDrag(entry, node, event, true);
  });
}

/** Poignée accessible : vrai bouton, libellé stable et état d'expansion géré par initSheet. */
export function sheetHandle() {
  return el('button', {
    type: 'button',
    className: 'sheet-handle',
    attrs: {
      'aria-label': 'Agrandir ou réduire le panneau',
      'aria-expanded': 'false',
    },
  });
}

/**
 * Installe le panneau : poignée bouton, glissement depuis l'en-tête et la liste,
 * clavier et retour du clavier virtuel.
 * V1.29 : `position` démarre le panneau directement au cran demandé (celui
 * mémorisé avant une reconstruction), sans animation.
 */
export function initSheet(sheet, { header, scroller, position } = {}) {
  const handle = sheet.querySelector('.sheet-handle');
  if (!handle) return null;

  const positionInitiale = POSITIONS.includes(position) ? position : DEFAULT_POSITION;

  const entry = {
    sheet,
    handle,
    header: header ?? handle.parentElement,
    scroller: scroller ?? sheet.querySelector('.sheet-scroll'),
    position: positionInitiale,
    previous: positionInitiale,
    offset: offsetFor(positionInitiale),
    keyboardOpen: false,
    keyboardHeight: fullHeight(),
    baselineViewport: viewportHeight(),
    drag: null,
    suppressClick: false,
  };

  activeSheet = entry;
  lastViewportHeight = entry.baselineViewport;
  applyPosition(entry, positionInitiale, false);
  handle.setAttribute('aria-label', 'Agrandir ou réduire le panneau');

  handle.addEventListener('click', () => {
    if (entry.suppressClick) {
      entry.suppressClick = false;
      return;
    }
    applyPosition(entry, POSITIONS[entry.position === 'full' ? 0 : 1], true);
  });

  // En cran réduit, toute la bande visible (poignée incluse) agrandit au simple appui.
  entry.header.addEventListener('click', (event) => {
    // La poignée a son propre basculement : ne pas le annuler en rebondissant ici.
    if (event.target.closest('.sheet-handle')) return;
    // Un contrôle de l'en-tête (bouton fermer, etc.) ne doit pas agrandir le panneau.
    if (event.target.closest('button, input, textarea, select, a, [contenteditable="true"]')) return;
    if (!entry.suppressClick && entry.position === 'reduced') {
      applyPosition(entry, 'full', true);
    }
  });

  handle.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      applyPosition(entry, 'full', true);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      applyPosition(entry, 'reduced', true);
    }
  });

  bindDrag(entry, entry.header, true);
  if (entry.scroller) bindDrag(entry, entry.scroller, false);
  // Filet de sécurité si un pointerup arrive hors du panneau (WebView iOS).
  window.addEventListener('pointerup', (event) => releaseDrag(entry, entry.header, event, false));
  window.addEventListener('pointercancel', (event) => releaseDrag(entry, entry.header, event, true));

  sheet.addEventListener('focusin', (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches(EDITABLE)) return;
    if (entry.keyboardOpen) return;
    entry.previous = entry.position;
    entry.keyboardOpen = true;
    entry.keyboardHeight = Math.max(MIN_KEYBOARD_HEIGHT, Math.min(fullHeight(), viewportHeight() - KEYBOARD_GAP));
    writeGeometry(entry);
  });

  sheet.addEventListener('focusout', () => {
    if (!entry.keyboardOpen) return;
    window.setTimeout(() => {
      if (entry.keyboardOpen && !sheet.contains(document.activeElement)) {
        entry.baselineViewport = viewportHeight();
        entry.keyboardOpen = false;
        applyPosition(entry, entry.previous, true);
      }
    }, 0);
  });

  ensureViewportListener();
  return entry;
}
