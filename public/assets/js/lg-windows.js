// V1.3 — Fenêtres du bureau façon macOS (ordinateur ≥ 1024 × 600 ; pastilles aussi sur mobile en V1.3.1).
// Mobile (admin, dispatcher) : réduire = barre de titre au-dessus du Dock, agrandir = toute la hauteur,
// fermer = comme sur ordinateur (rouverte par le Dock) ; ni déplacement ni redimensionnement.
// - Toutes les fenêtres partagent la même géométrie : 392 px de large, à gauche
//   (16 px du bord, 44 px du haut), au-dessus du Dock.
// - Pastilles rouge / jaune / verte : fermer, réduire dans le Dock, agrandir.
// - Déplacement libre par la barre de titre, largeur réglable par le bord droit.
// - Géométrie mémorisée sur l'appareil (localStorage, protégé par try/catch).
// Animations : Web Animations API, transform et opacity uniquement.

import { animerOuvertureEchelle, estMouvementReduit } from './lg-animations.js';
import { bornerFenetre, basUtile, observerDock } from './ui/zone-bureau.js';

const DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 600px)';
const STORAGE_KEY = 'pl.bureau.fenetre.v1';
const LARGEUR_DEFAUT = 392;
const LARGEUR_MIN = 340;
const MARGE = 16;
const HAUT_MIN = 40;
const BAS_RESERVE = 100; // place du Dock
const EASE_APPLE = 'cubic-bezier(.32, .72, 0, 1)';

const INTERACTIFS = 'button, a, input, select, textarea, label, summary, [role="button"], [role="tab"], [role="switch"], [contenteditable="true"], .lg-win-resize';

let geo = null; // { x, y, w, h } en px, null = position d'origine
let agrandie = false;
let actif = false; // ordinateur : déplacement, redimensionnement, réduction dans le Dock
let agrandieMobile = false;
let onRecadrer = () => {};
const observes = new WeakSet();
const gardesFermeture = new Map();

/** Enregistre un rappel de confirmation avant la fermeture d'une fenêtre bureau. */
export function enregistrerGardeFermeture(screenId, fn) {
  if (typeof fn === 'function') gardesFermeture.set(screenId, fn);
  else gardesFermeture.delete(screenId);
}

function estOrdinateur() {
  return Boolean(window.matchMedia?.(DESKTOP_QUERY)?.matches);
}

function racine() {
  return document.getElementById('bureau-root');
}

function lireGeo() {
  try {
    const brut = window.localStorage?.getItem(STORAGE_KEY);
    if (!brut) return;
    const data = JSON.parse(brut);
    if (data && Number.isFinite(data.x) && Number.isFinite(data.y) && Number.isFinite(data.w) && Number.isFinite(data.h)) {
      geo = { x: data.x, y: data.y, w: data.w, h: data.h };
    }
    agrandie = Boolean(data?.max);
  } catch {
    geo = null;
  }
}

function ecrireGeo() {
  try {
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify({ ...(geo ?? {}), max: agrandie }));
  } catch {
    // stockage indisponible : la géométrie reste en mémoire
  }
}

function geoDefaut() {
  return { x: MARGE, y: 44, w: LARGEUR_DEFAUT, h: Math.max(320, basUtile() - 44) };
}

/** Garde la fenêtre dans l'écran (au moins sa barre de titre accessible). */
function borner(g) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(Math.max(LARGEUR_MIN, g.w), vw - 2 * MARGE);
  const x = Math.min(Math.max(-w + 120, g.x), vw - 120);
  const b = bornerFenetre({ x, y: Math.min(g.y, vh - 60), w, h: g.h }, { largeurMin: LARGEUR_MIN, hauteurMin: 280, hautMin: HAUT_MIN });
  return { x: Math.round(b.x), y: b.y, w: b.w, h: b.h };
}

/** Pose la géométrie en variables CSS sur #bureau-root (lues par liquid-glass.css). */
function appliquer() {
  const root = racine();
  if (!root) return;
  root.classList.toggle('lg-win-max', agrandie);
  if (geo === null) {
    for (const nom of ['--lg-win-x', '--lg-win-y', '--lg-win-w', '--lg-win-h']) root.style.removeProperty(nom);
    return;
  }
  const g = borner(geo);
  root.style.setProperty('--lg-win-x', `${g.x}px`);
  root.style.setProperty('--lg-win-y', `${g.y}px`);
  root.style.setProperty('--lg-win-w', `${g.w}px`);
  root.style.setProperty('--lg-win-h', `${g.h}px`);
}

function fenetreVisible() {
  return document.querySelector('#bureau-root > .win:not([hidden]):not(.lg-anim-exit)');
}

function iconeDockActive() {
  return document.querySelector('#lg-dock .di[aria-current="page"]');
}

function geoActuelle(win) {
  const r = win.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/* ------------------------------------------------------------ Pastilles */

function pastille(type, label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `lg-tl__b lg-tl__b--${type}`;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick(b.closest('.win'));
  });
  b.addEventListener('pointerdown', (event) => event.stopPropagation());
  return b;
}

function construireChrome(win) {
  const poigneesAttendues = actif ? 8 : 0;
  if (win.querySelector(':scope > .lg-tl') && win.querySelectorAll(':scope > .lg-win-resize').length === poigneesAttendues) return;
  retirerChrome(win);
  const tl = document.createElement('div');
  tl.className = 'lg-tl';
  tl.append(
    // Ordre demandé (05/12) : réduire, agrandir, fermer.
    pastille('reduire', 'Réduire', reduire),
    pastille('agrandir', 'Agrandir', basculerAgrandir),
    pastille('fermer', 'Fermer', fermer),
  );
  win.prepend(tl);
  if (!actif) return; // mobile : pas de poignées
  // Poignées de redimensionnement sur les 4 bords et les 4 coins (comme macOS).
  for (const dir of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
    const poignee = document.createElement('div');
    poignee.className = `lg-win-resize lg-win-resize--${dir}`;
    poignee.dataset.dir = dir;
    poignee.setAttribute('aria-hidden', 'true');
    poignee.addEventListener('pointerdown', (event) => demarrerRedimension(event, win, dir));
    win.append(poignee);
  }
}

function retirerChrome(win) {
  win.querySelector(':scope > .lg-tl')?.remove();
  for (const p of win.querySelectorAll(':scope > .lg-win-resize')) p.remove();
}

/* ------------------------------------------------------------ Actions */

function cacher(win) {
  win.classList.add('lg-win-cache');
  win.setAttribute('aria-hidden', 'true');
  onRecadrer();
}

function montrer(win) {
  win.classList.remove('lg-win-cache', 'lg-win-reduite');
  win.removeAttribute('aria-hidden');
}

/** Mobile : replie la fenêtre en barre de titre au-dessus du Dock (ou la déplie). */
function basculerReduiteMobile(win) {
  if (!win) return;
  const avant = geoActuelle(win);
  const reduite = win.classList.toggle('lg-win-reduite');
  win.setAttribute('aria-expanded', String(!reduite));
  animerEntreRects(win, avant);
  onRecadrer();
}

/** Mobile : fenêtre sur toute la hauteur (le Dock reste visible), ou retour à sa taille. */
function basculerAgrandirMobile(win) {
  if (!win) return;
  const avant = geoActuelle(win);
  win.classList.remove('lg-win-reduite');
  agrandieMobile = !agrandieMobile;
  racine()?.classList.toggle('lg-win-max-mob', agrandieMobile);
  animerEntreRects(win, avant);
  onRecadrer();
}

async function fermer(win) {
  if (!win) return;
  const garde = gardesFermeture.get(win.id);
  if (typeof garde === 'function') {
    const autorise = await garde(win);
    if (!autorise) return;
  }
  if (estMouvementReduit() || typeof win.animate !== 'function') {
    cacher(win);
    return;
  }
  const anim = win.animate(
    [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94)' }],
    { duration: 180, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' },
  );
  anim.onfinish = () => {
    cacher(win);
    anim.cancel();
  };
}

function reduire(win) {
  if (!win) return;
  if (!actif) {
    basculerReduiteMobile(win);
    return;
  }
  const icone = iconeDockActive()?.querySelector('.ic');
  if (estMouvementReduit() || !icone || typeof win.animate !== 'function') {
    cacher(win);
    return;
  }
  const w = win.getBoundingClientRect();
  const i = icone.getBoundingClientRect();
  const dx = i.left + i.width / 2 - (w.left + w.width / 2);
  const dy = i.top + i.height / 2 - (w.top + w.height / 2);
  const skew = dx >= 0 ? -5 : 5;
  win.style.willChange = 'transform, opacity';
  const anim = win.animate(
    [
      { transform: 'none', opacity: 1, offset: 0 },
      { transform: `translate(${dx * 0.35}px, ${dy * 0.45}px) scale(.62, .5) skewX(${skew}deg)`, opacity: 0.92, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) scale(.05, .03)`, opacity: 0, offset: 1 },
    ],
    { duration: 420, easing: 'cubic-bezier(.5, 0, .2, 1)', fill: 'forwards' },
  );
  anim.onfinish = () => {
    cacher(win);
    anim.cancel();
    win.style.willChange = '';
  };
}

/** Animation « zoom » façon macOS entre deux rectangles (FLIP, transform seulement). */
function animerEntreRects(win, avant) {
  if (estMouvementReduit() || typeof win.animate !== 'function') return;
  const apres = win.getBoundingClientRect();
  if (apres.width === 0 || apres.height === 0) return;
  const sx = avant.w / apres.width;
  const sy = avant.h / apres.height;
  const tx = avant.x - apres.left;
  const ty = avant.y - apres.top;
  win.style.willChange = 'transform';
  const anim = win.animate(
    [
      { transformOrigin: '0 0', transform: `translate(${tx}px, ${ty}px) scale(${sx}, ${sy})` },
      { transformOrigin: '0 0', transform: 'none' },
    ],
    { duration: 380, easing: EASE_APPLE },
  );
  anim.onfinish = () => {
    win.style.willChange = '';
  };
}

function basculerAgrandir(win) {
  if (!win) return;
  if (!actif) {
    basculerAgrandirMobile(win);
    return;
  }
  const avant = geoActuelle(win);
  agrandie = !agrandie;
  appliquer();
  ecrireGeo();
  animerEntreRects(win, avant);
  onRecadrer();
}

/* ------------------------------------------------------------ Déplacement et largeur */

function suivrePointeur(event, win, surMouvement) {
  event.preventDefault();
  const id = event.pointerId;
  try {
    win.setPointerCapture?.(id);
  } catch {
    // capture refusée : on suit quand même via window
  }
  document.body.classList.add('lg-win-glisse');
  let frame = 0;
  let dernier = null;
  const move = (e) => {
    if (e.pointerId !== id) return;
    dernier = e;
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      if (dernier) surMouvement(dernier);
    });
  };
  const fin = (e) => {
    if (e.pointerId !== id) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', fin);
    window.removeEventListener('pointercancel', fin);
    if (frame) window.cancelAnimationFrame(frame);
    if (dernier) surMouvement(dernier);
    document.body.classList.remove('lg-win-glisse');
    try {
      win.releasePointerCapture?.(id);
    } catch {
      // déjà relâchée
    }
    ecrireGeo();
    onRecadrer();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', fin);
  window.addEventListener('pointercancel', fin);
}

function demarrerDeplacement(event, win) {
  if (event.button !== 0 || !actif) return;
  const barre = event.target?.closest?.('.tb, .pl-head, .lg-tl');
  if (!barre || !win.contains(barre)) return;
  if (event.target.closest(INTERACTIFS)) return;
  const depart = geoActuelle(win);
  if (agrandie) {
    // Comme macOS : tirer une fenêtre agrandie la ramène à sa taille, sous le pointeur.
    agrandie = false;
    const base = geo ?? geoDefaut();
    const ratio = (event.clientX - depart.x) / Math.max(1, depart.w);
    geo = { ...base, x: event.clientX - base.w * ratio, y: depart.y };
  } else {
    geo = { ...depart };
  }
  appliquer();
  const ox = event.clientX - geo.x;
  const oy = event.clientY - geo.y;
  suivrePointeur(event, win, (e) => {
    geo = borner({ ...geo, x: e.clientX - ox, y: e.clientY - oy });
    appliquer();
  });
}

function demarrerRedimension(event, win, dir = 'e') {
  if (event.button !== 0 || !actif) return;
  event.stopPropagation();
  const depart = geoActuelle(win);
  agrandie = false;
  geo = { ...depart };
  appliquer();
  const x0 = event.clientX;
  const y0 = event.clientY;
  const hautMin = 280;
  suivrePointeur(event, win, (e) => {
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    let { x, y, w, h } = depart;
    if (dir.includes('e')) w = depart.w + dx;
    if (dir.includes('s')) h = depart.h + dy;
    if (dir.includes('w')) {
      w = Math.max(LARGEUR_MIN, depart.w - dx);
      x = depart.x + (depart.w - w); // le bord droit reste en place
    }
    if (dir.includes('n')) {
      const yMin = HAUT_MIN;
      h = Math.max(hautMin, depart.h - dy);
      y = depart.y + (depart.h - h); // le bord bas reste en place
      if (y < yMin) {
        h -= yMin - y;
        y = yMin;
      }
    }
    geo = borner({ x, y, w, h });
    appliquer();
  });
}

/* ------------------------------------------------------------ Branchement */

function brancher(win) {
  if (observes.has(win)) return;
  observes.add(win);
  win.addEventListener('pointerdown', (event) => demarrerDeplacement(event, win));
  // Mobile : toucher la barre d'une fenêtre réduite la déplie.
  win.addEventListener('click', (event) => {
    if (!win.classList.contains('lg-win-reduite') || event.target.closest?.('.lg-tl')) return;
    event.preventDefault();
    event.stopPropagation();
    basculerReduiteMobile(win);
  }, true);
  win.addEventListener('dblclick', (event) => {
    if (!actif) return;
    const barre = event.target?.closest?.('.tb, .pl-head');
    if (!barre || event.target.closest(INTERACTIFS)) return;
    basculerAgrandir(win);
  });
  const obs = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'attributes' && m.attributeName === 'hidden' && !win.hidden) montrer(win);
    }
    // Un rendu d'écran remplace le contenu : on remet pastilles (et poignées sur ordinateur).
    if (estDansBureau(win)) construireChrome(win);
  });
  obs.observe(win, { childList: true, attributes: true, attributeFilter: ['hidden'] });
}

function estDansBureau(win) {
  return win.parentElement?.id === 'bureau-root';
}

function synchroniser() {
  actif = estOrdinateur();
  if (actif) {
    // Passage en ordinateur : on oublie l'état mobile (réduite, toute la hauteur).
    agrandieMobile = false;
    racine()?.classList.remove('lg-win-max-mob');
    for (const w of document.querySelectorAll('#bureau-root > .win.lg-win-reduite')) w.classList.remove('lg-win-reduite');
  }
  for (const win of document.querySelectorAll('section.screen.win')) {
    brancher(win);
    if (estDansBureau(win)) construireChrome(win);
    else {
      retirerChrome(win);
      montrer(win);
    }
  }
  appliquer();
}

/** Un clic sur le Dock rouvre une fenêtre fermée ou réduite (comme macOS). */
function brancherDock() {
  const dock = document.getElementById('lg-dock');
  if (!dock || dock.dataset.lgWinDock === '1') return;
  dock.dataset.lgWinDock = '1';
  dock.addEventListener('click', (event) => {
    const item = event.target?.closest?.('.di');
    if (!item) return;
    const cachees = document.querySelectorAll('#bureau-root > .win.lg-win-cache');
    if (cachees.length === 0) return;
    // Après le rendu de l'écran demandé : la fenêtre visible sort du Dock.
    window.requestAnimationFrame(() => {
      const win = fenetreVisible();
      const etaitCachee = Boolean(win && win.classList.contains('lg-win-cache'));
      for (const w of cachees) montrer(w);
      // Seule une fenêtre qui sort du Dock s'anime ici ; un changement d'écran a déjà son effet.
      if (win && etaitCachee) animerOuvertureEchelle(win, dock, item.dataset.cle);
      onRecadrer();
    });
  });
}

/** Remet les fenêtres du bureau à leur position et taille par défaut. */
export function reinitialiserFenetres() {
  const win = fenetreVisible();
  const avant = win ? geoActuelle(win) : null;
  try {
    window.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // stockage indisponible
  }
  geo = null;
  agrandie = false;
  appliquer();
  if (win) {
    montrer(win);
    if (avant && !estMouvementReduit()) animerEntreRects(win, avant);
  }
  onRecadrer();
}

/**
 * Active les fenêtres façon macOS.
 * @param {{ recadrer?: () => void }} options recadrer : appelé après un déplacement, une fermeture…
 */
export function initFenetresBureau({ recadrer } = {}) {
  if (typeof recadrer === 'function') onRecadrer = recadrer;
  lireGeo();
  synchroniser();
  brancherDock();
  // Les écrans partagés entrent et sortent de #bureau-root selon le rôle affiché.
  const root = racine();
  if (root) new MutationObserver(synchroniser).observe(root, { childList: true });
  const mq = window.matchMedia?.(DESKTOP_QUERY);
  mq?.addEventListener?.('change', synchroniser);
  let attente = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(attente);
    attente = window.setTimeout(() => {
      appliquer();
      onRecadrer();
    }, 120);
  });
  observerDock(() => {
    appliquer();
  });
}
