// Panneau bas : deux positions aimantées (60 % par défaut, 20 % réduit), gestes Pointer Events et clavier.
// La hauteur visible est pilotée par --sheet-height ; le translateY ne sert qu'au suivi du doigt.

import { el } from './dom.js';

const POSITIONS = ['reduced', 'full'];
const OFFSETS = { reduced: 0.2, full: 0.6 };
const DEFAULT_POSITION = 'full';
const DRAG_THRESHOLD = 6;
const FLICK_SPEED = 0.45;
const VELOCITY_WINDOW = 120;
const KEYBOARD_GAP = 80;
const SNAP_DURATION = 300;
const EDITABLE = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select, [contenteditable="true"]';

let activeSheet = null;
let positionListener = null;
let viewportListenerInstalled = false;

/** Enregistre l'action à lancer quand le panneau change de cran (carte, par exemple). */
export function onSheetPositionChange(listener) {
  positionListener = typeof listener === 'function' ? listener : null;
}

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function viewportHeight() {
  return window.visualViewport?.height ?? window.innerHeight;
}

function offsetPx(position) {
  return Math.round((1 - OFFSETS[position]) * window.innerHeight);
}

function next(position) {
  return position === 'full' ? 'reduced' : 'full';
}

/** Deux variables pour garder un repli `vh` si le navigateur ignore `dvh`. */
function setOffset(node, heightVh, heightDvh) {
  node.style.setProperty('--sheet-height', heightVh);
  node.style.setProperty('--sheet-height-dvh', heightDvh);
}

function applyPosition(entry, position, animate) {
  const ratio = OFFSETS[position];
  const heightVh = `${ratio * 100}vh`;
  const heightDvh = `${ratio * 100}dvh`;

  setOffset(entry.sheet, heightVh, heightDvh);
  const safeBottom = getComputedStyle(entry.sheet).getPropertyValue('--safe-bottom').trim() || '0px';
  const hiddenVh = `calc(100vh - ${heightVh} - ${safeBottom})`;
  const hiddenDvh = `calc(100dvh - ${heightDvh} - ${safeBottom})`;
  entry.sheet.style.setProperty('--sheet-hidden-offset', hiddenVh);
  entry.sheet.style.setProperty('--sheet-hidden-offset-dvh', hiddenDvh);
  entry.sheet.style.setProperty('--sheet-rest-offset', heightVh);
  entry.sheet.style.setProperty('--sheet-rest-offset-dvh', heightDvh);
  entry.sheet.style.transition = animate && !reducedMotion()
    ? `transform ${SNAP_DURATION}ms var(--ease-spring)`
    : 'none';
  entry.handle.setAttribute('aria-expanded', String(position === 'full'));
  entry.position = position;
  if (typeof positionListener === 'function') positionListener(position);
}

/** Change de cran, ou reste sur place si la position est déjà la bonne. */
export function setSheetPosition(position) {
  if (!activeSheet || !POSITIONS.includes(position) || activeSheet.position === position) return;
  applyPosition(activeSheet, position, true);
}

function closeKeyboard(entry) {
  if (!entry.keyboardOpen) return;
  entry.keyboardOpen = false;
  applyPosition(entry, entry.previous, true);
}

function ensureViewportListener() {
  if (viewportListenerInstalled) return;
  viewportListenerInstalled = true;

  window.visualViewport?.addEventListener('resize', () => {
    const entry = activeSheet;
    if (!entry) return;
    const height = viewportHeight();
    if (height < entry.baselineViewport - KEYBOARD_GAP) {
      if (!entry.keyboardOpen) {
        entry.previous = entry.position;
        entry.keyboardOpen = true;
      }
      const keyboardTop = window.visualViewport.offsetTop + height;
      const visible = Math.max(120, keyboardTop - (window.innerHeight - offsetPx(entry.position)));
      entry.sheet.style.setProperty('--sheet-height', `${Math.round(visible)}px`);
      entry.sheet.style.setProperty('--sheet-height-dvh', `${Math.round(visible)}px`);
      entry.sheet.style.transition = 'none';
      return;
    }
    if (entry.keyboardOpen) {
      entry.baselineViewport = height;
      closeKeyboard(entry);
    }
  });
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

function clampDelta(drag, delta) {
  const min = -drag.startOffset;
  const max = offsetPx('reduced') - drag.startOffset;
  return Math.max(min, Math.min(max, delta));
}

function dragTarget(entry, drag, delta) {
  const speed = velocityOf(drag.samples);
  if (Math.abs(speed) > FLICK_SPEED) {
    return speed < 0 ? next(entry.position) : entry.position;
  }

  const currentOffset = drag.startOffset + delta;
  return POSITIONS.reduce((best, position) => (
    Math.abs(offsetPx(position) - currentOffset) < Math.abs(offsetPx(best) - currentOffset)
      ? position
      : best
  ), POSITIONS[0]);
}

/** Un geste sur la liste ne déplace le panneau que si elle est déjà en haut et qu'on tire vers le bas. */
function bindDrag(entry, node, fromHeader) {
  node.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    entry.drag = {
      id: event.pointerId,
      startY: event.clientY,
      startOffset: offsetPx(entry.position),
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
      node.setPointerCapture(event.pointerId);
    }

    const delta = clampDelta(drag, rawDelta);
    const visible = window.innerHeight - (drag.startOffset + delta);
    entry.sheet.style.setProperty('--sheet-height-dvh', `${Math.round(visible)}px`);
    recordSample(drag, event.clientY);
  });

  const endDrag = (event, cancelled) => {
    const drag = entry.drag;
    entry.drag = null;
    if (!drag?.moved) return;

    if (!cancelled) {
      recordSample(drag, event.clientY);
      const delta = clampDelta(drag, event.clientY - drag.startY);
      entry.suppressClick = true;
      window.setTimeout(() => { entry.suppressClick = false; }, 0);
      const target = dragTarget(entry, drag, delta);
      applyPosition(entry, target, true);
      return;
    }

    applyPosition(entry, entry.position, false);
  };

  node.addEventListener('pointerup', (event) => endDrag(event, false));
  node.addEventListener('pointercancel', (event) => endDrag(event, true));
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
 */
export function initSheet(sheet, { header, scroller } = {}) {
  const handle = sheet.querySelector('.sheet-handle');
  if (!handle) return null;

  const entry = {
    sheet,
    handle,
    header: header ?? handle.parentElement,
    scroller: scroller ?? sheet.querySelector('.sheet-scroll'),
    position: DEFAULT_POSITION,
    previous: DEFAULT_POSITION,
    keyboardOpen: false,
    baselineViewport: viewportHeight(),
    drag: null,
    suppressClick: false,
  };

  activeSheet = entry;
  applyPosition(entry, DEFAULT_POSITION, false);
  handle.setAttribute('aria-label', 'Agrandir ou réduire le panneau');

  handle.addEventListener('click', () => {
    if (entry.suppressClick) {
      entry.suppressClick = false;
      return;
    }
    applyPosition(entry, next(entry.position), true);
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

  sheet.addEventListener('focusin', (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches(EDITABLE)) return;
    if (entry.keyboardOpen) return;
    entry.previous = entry.position;
    entry.keyboardOpen = true;
    // Le resize visualViewport ajuste la hauteur au-dessus du clavier.
  });

  sheet.addEventListener('focusout', () => {
    if (!entry.keyboardOpen) return;
    window.setTimeout(() => {
      if (entry.keyboardOpen && !sheet.contains(document.activeElement)) closeKeyboard(entry);
    }, 0);
  });

  ensureViewportListener();
  return entry;
}
