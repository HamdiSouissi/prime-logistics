// V1.4 — Fenêtre libre façon macOS (fiche d'un point côté bureau, état indépendant de lg-windows.js).
import { estMouvementReduit } from '../lg-animations.js';
import { bornerFenetre, observerDock } from './zone-bureau.js';

const DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 600px)';
const LARGEUR_MIN = 340;
const HAUTEUR_MIN = 280;
const MARGE = 16;
const HAUT_MIN = 40;
const EASE_APPLE = 'cubic-bezier(.32, .72, 0, 1)';

const INTERACTIFS = 'button, a, input, select, textarea, label, summary, [role="button"], [role="tab"], [role="switch"], [contenteditable="true"], .lg-win-resize';

function estOrdinateur() {
  return Boolean(window.matchMedia?.(DESKTOP_QUERY)?.matches);
}

function geoActuelle(win) {
  const r = win.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

function borner(g) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(Math.max(LARGEUR_MIN, g.w), vw - 2 * MARGE);
  const x = Math.min(Math.max(-w + 120, g.x), vw - 120);
  const b = bornerFenetre({ x, y: Math.min(g.y, vh - 60), w, h: g.h }, { largeurMin: LARGEUR_MIN, hauteurMin: HAUTEUR_MIN, hautMin: HAUT_MIN });
  return { x: Math.round(b.x), y: b.y, w: b.w, h: b.h };
}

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

function pastille(type, label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `lg-tl__b lg-tl__b--${type}`;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick();
  });
  b.addEventListener('pointerdown', (event) => event.stopPropagation());
  return b;
}

export function rendreFenetreLibre(win, { cleGeo, titreReduit, geoDefaut, surFermer }) {
  const root = document.getElementById('bureau-root');
  let geo = null;
  let agrandie = false;
  let agrandieMobile = false;
  let actif = estOrdinateur();
  let pastilleReduite = null;
  let fermee = false;
  let btnAgrandir = null;

  const lireGeo = () => {
    if (!cleGeo) return;
    try {
      const brut = window.localStorage?.getItem(cleGeo);
      if (!brut) return;
      const data = JSON.parse(brut);
      if (data && Number.isFinite(data.x) && Number.isFinite(data.y) && Number.isFinite(data.w) && Number.isFinite(data.h)) {
        geo = { x: data.x, y: data.y, w: data.w, h: data.h };
      }
      agrandie = Boolean(data?.agrandie);
    } catch {
      geo = null;
    }
  };

  const ecrireGeo = () => {
    if (!cleGeo) return;
    try {
      const base = geo ?? geoDefaut();
      window.localStorage?.setItem(cleGeo, JSON.stringify({ ...base, agrandie }));
    } catch {
      // stockage indisponible
    }
  };

  const appliquer = () => {
    if (actif) {
      agrandieMobile = false;
      win.classList.remove('lg-win-reduite', 'lg-fiche--max');
      win.removeAttribute('aria-expanded');
      if (agrandie) {
        win.style.left = '16px';
        win.style.top = '44px';
        win.style.right = '16px';
        win.style.bottom = '100px';
        win.style.width = 'auto';
        win.style.height = 'auto';
        btnAgrandir?.setAttribute('aria-label', 'Taille normale');
      } else {
        const g = borner(geo ?? geoDefaut());
        win.style.left = `${g.x}px`;
        win.style.top = `${g.y}px`;
        win.style.width = `${g.w}px`;
        win.style.height = `${g.h}px`;
        win.style.right = 'auto';
        win.style.bottom = 'auto';
        btnAgrandir?.setAttribute('aria-label', 'Agrandir');
      }
    } else {
      win.style.removeProperty('left');
      win.style.removeProperty('top');
      win.style.removeProperty('right');
      win.style.removeProperty('bottom');
      win.style.removeProperty('width');
      win.style.removeProperty('height');
      win.classList.toggle('lg-fiche--max', agrandieMobile && !win.classList.contains('lg-win-reduite'));
      btnAgrandir?.setAttribute('aria-label', agrandieMobile ? 'Taille normale' : 'Agrandir');
    }
  };

  const mettreDevant = () => {
    win.style.zIndex = '482';
    if (!root) return;
    for (const w of root.querySelectorAll(':scope > .win:not(.lg-fiche)')) {
      if (w.style.zIndex === '482') w.style.zIndex = '481';
    }
  };

  const retirerPastille = () => {
    if (pastilleReduite) {
      pastilleReduite.remove();
      pastilleReduite = null;
    }
  };

  const suivrePointeur = (event, surMouvement) => {
    event.preventDefault();
    const id = event.pointerId;
    try { win.setPointerCapture?.(id); } catch { /* capture refusée */ }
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
      try { win.releasePointerCapture?.(id); } catch { /* déjà relâchée */ }
      ecrireGeo();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', fin);
    window.addEventListener('pointercancel', fin);
  };

  const demarrerDeplacement = (event) => {
    if (event.button !== 0 || !actif) return;
    const barre = event.target?.closest?.('.tb');
    if (!barre || !win.contains(barre)) return;
    if (event.target.closest(INTERACTIFS)) return;
    const depart = geoActuelle(win);
    if (agrandie) {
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
    suivrePointeur(event, (e) => {
      geo = borner({ ...geo, x: e.clientX - ox, y: e.clientY - oy });
      appliquer();
    });
  };

  const demarrerRedimension = (event, dir) => {
    if (event.button !== 0 || !actif) return;
    event.stopPropagation();
    const depart = geoActuelle(win);
    agrandie = false;
    geo = { ...depart };
    appliquer();
    const x0 = event.clientX;
    const y0 = event.clientY;
    suivrePointeur(event, (e) => {
      const dx = e.clientX - x0;
      const dy = e.clientY - y0;
      let { x, y, w, h } = depart;
      if (dir.includes('e')) w = depart.w + dx;
      if (dir.includes('s')) h = depart.h + dy;
      if (dir.includes('w')) {
        w = Math.max(LARGEUR_MIN, depart.w - dx);
        x = depart.x + (depart.w - w);
      }
      if (dir.includes('n')) {
        h = Math.max(HAUTEUR_MIN, depart.h - dy);
        y = depart.y + (depart.h - h);
        if (y < HAUT_MIN) {
          h -= HAUT_MIN - y;
          y = HAUT_MIN;
        }
      }
      geo = borner({ x, y, w, h });
      appliquer();
    });
  };

  const basculerAgrandir = () => {
    if (!actif) {
      const avant = geoActuelle(win);
      win.classList.remove('lg-win-reduite');
      agrandieMobile = !agrandieMobile;
      appliquer();
      animerEntreRects(win, avant);
      return;
    }
    const avant = geoActuelle(win);
    agrandie = !agrandie;
    appliquer();
    ecrireGeo();
    animerEntreRects(win, avant);
  };

  const basculerReduiteMobile = () => {
    const avant = geoActuelle(win);
    agrandieMobile = false;
    win.classList.remove('lg-fiche--max');
    const reduite = win.classList.toggle('lg-win-reduite');
    win.setAttribute('aria-expanded', String(!reduite));
    animerEntreRects(win, avant);
  };

  const creerPastilleReduite = () => {
    retirerPastille();
    if (!root) return null;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lg pill lg-fiche-reduite';
    btn.style.cssText = 'position:fixed;right:16px;bottom:108px;z-index:482;max-width:320px;height:36px;padding:0 14px;gap:8px;display:inline-flex;align-items:center;pointer-events:auto;cursor:pointer;border:0;font:500 13px/1 -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif;color:#1C1C1E';
    btn.setAttribute('aria-label', `Rouvrir ${titreReduit || 'la fiche'}`);

    const rond = document.createElement('span');
    rond.style.cssText = 'width:8px;height:8px;border-radius:4px;background:#0A84FF;flex:none';
    const txt = document.createElement('span');
    txt.className = 'ell';
    txt.textContent = titreReduit || 'Fiche';
    const fleche = document.createElement('span');
    fleche.textContent = '↗';
    fleche.setAttribute('aria-hidden', 'true');
    fleche.style.flex = 'none';

    btn.append(rond, txt, fleche);
    btn.addEventListener('click', () => {
      const rectPastille = btn.getBoundingClientRect();
      retirerPastille();
      win.classList.remove('lg-win-cache');
      win.removeAttribute('aria-hidden');
      mettreDevant();
      appliquer();
      if (estMouvementReduit()) {
        if (typeof win.animate === 'function') {
          win.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
        }
      } else {
        animerEntreRects(win, {
          x: rectPastille.left,
          y: rectPastille.top,
          w: rectPastille.width,
          h: rectPastille.height,
        });
      }
    });
    root.append(btn);
    pastilleReduite = btn;
    return btn;
  };

  const reduire = () => {
    if (!actif) {
      basculerReduiteMobile();
      return;
    }
    const btn = creerPastilleReduite();
    const cacher = () => {
      win.classList.add('lg-win-cache');
      win.setAttribute('aria-hidden', 'true');
    };
    if (estMouvementReduit() || !btn || typeof win.animate !== 'function') {
      cacher();
      return;
    }
    const w = win.getBoundingClientRect();
    const p = btn.getBoundingClientRect();
    const dx = p.left + p.width / 2 - (w.left + w.width / 2);
    const dy = p.top + p.height / 2 - (w.top + w.height / 2);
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
      cacher();
      anim.cancel();
      win.style.willChange = '';
    };
  };

  const nettoyer = () => {
    retirerPastille();
    arreterObsDock?.();
    window.removeEventListener('resize', surRedimFenetre);
    root?.removeEventListener('pointerdown', surClicRoot, true);
    if (root) {
      for (const w of root.querySelectorAll(':scope > .win:not(.lg-fiche)')) {
        if (w.style.zIndex === '481' || w.style.zIndex === '482') w.style.removeProperty('z-index');
      }
    }
  };

  const fermer = () => {
    if (fermee) return;
    fermee = true;
    retirerPastille();
    if (estMouvementReduit() || typeof win.animate !== 'function') {
      nettoyer();
      surFermer?.();
      return;
    }
    const anim = win.animate(
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94)' }],
      { duration: 180, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => {
      anim.cancel();
      nettoyer();
      surFermer?.();
    };
  };

  const construireChrome = () => {
    win.querySelector(':scope > .lg-tl')?.remove();
    for (const p of win.querySelectorAll(':scope > .lg-win-resize')) p.remove();

    const tl = document.createElement('div');
    tl.className = 'lg-tl';
    btnAgrandir = pastille('agrandir', 'Agrandir', basculerAgrandir);
    tl.append(
      pastille('reduire', 'Réduire', reduire),
      btnAgrandir,
      pastille('fermer', 'Fermer', fermer),
    );
    win.prepend(tl);

    if (!actif) return;
    for (const dir of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
      const poignee = document.createElement('div');
      poignee.className = `lg-win-resize lg-win-resize--${dir}`;
      poignee.dataset.dir = dir;
      poignee.setAttribute('aria-hidden', 'true');
      poignee.addEventListener('pointerdown', (event) => demarrerRedimension(event, dir));
      win.append(poignee);
    }
  };

  const surClicRoot = (event) => {
    const dansFiche = event.target?.closest?.('.lg-fiche');
    if (dansFiche === win) {
      mettreDevant();
      return;
    }
    const princ = event.target?.closest?.('#bureau-root > .win:not(.lg-fiche)');
    if (princ) {
      win.style.zIndex = '481';
      princ.style.zIndex = '482';
    }
  };

  const surRedimFenetre = () => {
    const nouveauActif = estOrdinateur();
    if (nouveauActif !== actif) {
      actif = nouveauActif;
      if (actif) retirerPastille();
      construireChrome();
    }
    appliquer();
  };

  lireGeo();
  construireChrome();
  appliquer();
  mettreDevant();

  win.addEventListener('pointerdown', (event) => {
    mettreDevant();
    demarrerDeplacement(event);
  });
  win.addEventListener('click', (event) => {
    if (!win.classList.contains('lg-win-reduite') || event.target.closest?.('.lg-tl')) return;
    event.preventDefault();
    event.stopPropagation();
    basculerReduiteMobile();
  }, true);
  win.addEventListener('dblclick', (event) => {
    if (!actif) return;
    const barre = event.target?.closest?.('.tb');
    if (!barre || event.target.closest(INTERACTIFS)) return;
    basculerAgrandir();
  });
  root?.addEventListener('pointerdown', surClicRoot, true);
  window.addEventListener('resize', surRedimFenetre);
  const arreterObsDock = observerDock(() => surRedimFenetre());

  win._detruireFenetreLibre = nettoyer;
}
