// Composant d'alerte Apple Liquid Glass partagé (bureau).
import { el } from './dom.js';
import { animerFermetureAlerte, animerOuvertureAlerte } from '../lg-animations.js';
import { ileBureauActive, confirmerIle } from './ile-bureau.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
let compteurId = 0;

export function creerIconeAlerte(type, taille = 52) {
  compteurId += 1;
  const uid = `lg-alert-grad-${compteurId}`;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', `tt-alert__icon lg-alert__icon--${type}`);
  svg.setAttribute('viewBox', '0 0 52 52');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  if (taille !== 52) {
    svg.style.width = `${taille}px`;
    svg.style.height = `${taille}px`;
  }
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(SVG_NS, 'defs');
  const grad = document.createElementNS(SVG_NS, 'linearGradient');
  grad.setAttribute('id', uid);
  grad.setAttribute('x1', '0');
  grad.setAttribute('y1', '0');
  grad.setAttribute('x2', '0');
  grad.setAttribute('y2', '1');

  const stop1 = document.createElementNS(SVG_NS, 'stop');
  stop1.setAttribute('offset', '0%');
  const stop2 = document.createElementNS(SVG_NS, 'stop');
  stop2.setAttribute('offset', '100%');

  if (type === 'trash') {
    stop1.setAttribute('stop-color', '#FF6B6B');
    stop2.setAttribute('stop-color', '#D11F2B');
    grad.append(stop1, stop2);
    defs.append(grad);

    const bg = document.createElementNS(SVG_NS, 'circle');
    bg.setAttribute('cx', '26');
    bg.setAttribute('cy', '26');
    bg.setAttribute('r', '22');
    bg.setAttribute('fill', `url(#${uid})`);

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('fill', 'none');
    g.setAttribute('stroke', '#fff');
    g.setAttribute('stroke-width', '2.2');
    g.setAttribute('stroke-linecap', 'round');
    g.setAttribute('stroke-linejoin', 'round');

    const lid = document.createElementNS(SVG_NS, 'path');
    lid.setAttribute('d', 'M17 20h18M22 20v-2.5a1.5 1.5 0 0 1 1.5-1.5h5a1.5 1.5 0 0 1 1.5 1.5V20');
    const body = document.createElementNS(SVG_NS, 'path');
    body.setAttribute('d', 'M19.5 20l1.2 14a2 2 0 0 0 2 1.8h6.6a2 2 0 0 0 2-1.8l1.2-14');
    const lines = document.createElementNS(SVG_NS, 'path');
    lines.setAttribute('d', 'M24 24.5v7M28 24.5v7');
    g.append(lid, body, lines);

    svg.append(defs, bg, g);
    return svg;
  }

  if (type === 'moon') {
    stop1.setAttribute('stop-color', '#C7C7CC');
    stop2.setAttribute('stop-color', '#8E8E93');
    grad.append(stop1, stop2);
    defs.append(grad);

    const bg = document.createElementNS(SVG_NS, 'circle');
    bg.setAttribute('cx', '26');
    bg.setAttribute('cy', '26');
    bg.setAttribute('r', '22');
    bg.setAttribute('fill', `url(#${uid})`);

    const moon = document.createElementNS(SVG_NS, 'path');
    moon.setAttribute('d', 'M32.8 30.8A10.5 10.5 0 0 1 21.2 19.2a10.5 10.5 0 1 0 11.6 11.6Z');
    moon.setAttribute('fill', '#fff');

    svg.append(defs, bg, moon);
    return svg;
  }

  if (type === 'refresh') {
    stop1.setAttribute('stop-color', '#34C759');
    stop2.setAttribute('stop-color', '#248A3D');
    grad.append(stop1, stop2);
    defs.append(grad);

    const bg = document.createElementNS(SVG_NS, 'circle');
    bg.setAttribute('cx', '26');
    bg.setAttribute('cy', '26');
    bg.setAttribute('r', '22');
    bg.setAttribute('fill', `url(#${uid})`);

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('fill', 'none');
    g.setAttribute('stroke', '#fff');
    g.setAttribute('stroke-width', '2.5');
    g.setAttribute('stroke-linecap', 'round');
    g.setAttribute('stroke-linejoin', 'round');

    const arc = document.createElementNS(SVG_NS, 'path');
    arc.setAttribute('d', 'M34.5 23a9.2 9.2 0 1 0 1 7.2');
    const tip = document.createElementNS(SVG_NS, 'path');
    tip.setAttribute('d', 'M35.5 17.5V23H30');
    g.append(arc, tip);

    svg.append(defs, bg, g);
    return svg;
  }

  if (type === 'download') {
    // V1.3.x : export de l'Historique (flèche vers le bas sur fond bleu).
    stop1.setAttribute('stop-color', '#5AC8FA');
    stop2.setAttribute('stop-color', '#0A6CE0');
    grad.append(stop1, stop2);
    defs.append(grad);

    const bg = document.createElementNS(SVG_NS, 'circle');
    bg.setAttribute('cx', '26');
    bg.setAttribute('cy', '26');
    bg.setAttribute('r', '22');
    bg.setAttribute('fill', `url(#${uid})`);

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('fill', 'none');
    g.setAttribute('stroke', '#fff');
    g.setAttribute('stroke-width', '2.6');
    g.setAttribute('stroke-linecap', 'round');
    g.setAttribute('stroke-linejoin', 'round');
    const fleche = document.createElementNS(SVG_NS, 'path');
    fleche.setAttribute('d', 'M26 15v15M20 24.5l6 6 6-6');
    const socle = document.createElementNS(SVG_NS, 'path');
    socle.setAttribute('d', 'M17.5 35.5h17');
    g.append(fleche, socle);

    svg.append(defs, bg, g);
    return svg;
  }

  if (type === 'power') {
    stop1.setAttribute('stop-color', '#FF6B6B');
    stop2.setAttribute('stop-color', '#D11F2B');
    grad.append(stop1, stop2);
    defs.append(grad);

    const bg = document.createElementNS(SVG_NS, 'circle');
    bg.setAttribute('cx', '26');
    bg.setAttribute('cy', '26');
    bg.setAttribute('r', '22');
    bg.setAttribute('fill', `url(#${uid})`);

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('fill', 'none');
    g.setAttribute('stroke', '#fff');
    g.setAttribute('stroke-width', '2.6');
    g.setAttribute('stroke-linecap', 'round');

    const arc = document.createElementNS(SVG_NS, 'path');
    arc.setAttribute('d', 'M20.2 18.6a9.5 9.5 0 1 0 11.6 0');
    const line = document.createElementNS(SVG_NS, 'path');
    line.setAttribute('d', 'M26 15v9.5');
    g.append(arc, line);

    svg.append(defs, bg, g);
    return svg;
  }

  if (type === 'bell') {
    stop1.setAttribute('stop-color', '#3498FF');
    stop2.setAttribute('stop-color', '#0A84FF');
    grad.append(stop1, stop2);
    defs.append(grad);

    const bg = document.createElementNS(SVG_NS, 'circle');
    bg.setAttribute('cx', '26');
    bg.setAttribute('cy', '26');
    bg.setAttribute('r', '22');
    bg.setAttribute('fill', `url(#${uid})`);

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('fill', 'none');
    g.setAttribute('stroke', '#fff');
    g.setAttribute('stroke-width', '2.2');
    g.setAttribute('stroke-linecap', 'round');
    g.setAttribute('stroke-linejoin', 'round');

    const cloche = document.createElementNS(SVG_NS, 'path');
    cloche.setAttribute('d', 'M26 15a7 7 0 0 0-7 7v4.5l-2 3h18l-2-3V22a7 7 0 0 0-7-7z');
    const battant = document.createElementNS(SVG_NS, 'path');
    battant.setAttribute('d', 'M23.5 32.5a2.5 2.5 0 0 0 5 0');
    g.append(cloche, battant);

    svg.append(defs, bg, g);
    return svg;
  }

  if (type === 'info') {
    stop1.setAttribute('stop-color', '#3498FF');
    stop2.setAttribute('stop-color', '#007AFF');
    grad.append(stop1, stop2);
    defs.append(grad);

    const bg = document.createElementNS(SVG_NS, 'circle');
    bg.setAttribute('cx', '26');
    bg.setAttribute('cy', '26');
    bg.setAttribute('r', '22');
    bg.setAttribute('fill', `url(#${uid})`);

    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('cx', '26');
    dot.setAttribute('cy', '18');
    dot.setAttribute('r', '2.5');
    dot.setAttribute('fill', '#fff');

    const bar = document.createElementNS(SVG_NS, 'rect');
    bar.setAttribute('x', '23.8');
    bar.setAttribute('y', '24');
    bar.setAttribute('width', '4.4');
    bar.setAttribute('height', '13');
    bar.setAttribute('rx', '2.2');
    bar.setAttribute('fill', '#fff');

    svg.append(defs, bg, dot, bar);
    return svg;
  }

  if (type === 'pencil') {
    stop1.setAttribute('stop-color', '#5AC8FA');
    stop2.setAttribute('stop-color', '#0A6CE0');
    grad.append(stop1, stop2);
    defs.append(grad);

    const bg = document.createElementNS(SVG_NS, 'circle');
    bg.setAttribute('cx', '26');
    bg.setAttribute('cy', '26');
    bg.setAttribute('r', '22');
    bg.setAttribute('fill', `url(#${uid})`);

    const crayon = document.createElementNS(SVG_NS, 'path');
    crayon.setAttribute('d', 'M19.5 32.5l1.2-4.6L30.2 18.4a1.8 1.8 0 0 1 2.6 0l.8.8a1.8 1.8 0 0 1 0 2.6l-9.5 9.5-4.6 1.2z');
    crayon.setAttribute('fill', 'none');
    crayon.setAttribute('stroke', '#fff');
    crayon.setAttribute('stroke-width', '2.2');
    crayon.setAttribute('stroke-linecap', 'round');
    crayon.setAttribute('stroke-linejoin', 'round');

    svg.append(defs, bg, crayon);
    return svg;
  }

  stop1.setAttribute('stop-color', '#FFB340');
  stop2.setAttribute('stop-color', '#FF9F0A');
  grad.append(stop1, stop2);
  defs.append(grad);

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M26 6.5c1.6 0 3 .8 3.8 2.2l17.4 30.2c1.7 3-.4 6.6-3.8 6.6H8.6c-3.4 0-5.5-3.6-3.8-6.6L22.2 8.7c.8-1.4 2.2-2.2 3.8-2.2z');
  path.setAttribute('fill', `url(#${uid})`);

  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('x', '24');
  rect.setAttribute('y', '18');
  rect.setAttribute('width', '4');
  rect.setAttribute('height', '14');
  rect.setAttribute('rx', '2');
  rect.setAttribute('fill', '#fff');

  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '26');
  circle.setAttribute('cy', '37.5');
  circle.setAttribute('r', '2.4');
  circle.setAttribute('fill', '#fff');

  svg.append(defs, path, rect, circle);
  return svg;
}

function classeBouton(role) {
  if (role === 'destructive') return 'tt-alert__btn lg-alert__btn--destructive';
  if (role === 'destructive-text') return 'tt-alert__btn lg-alert__btn--destr-txt';
  if (role === 'system') return 'tt-alert__btn lg-alert__btn--sys';
  if (role === 'system-bold') return 'tt-alert__btn lg-alert__btn--sys-bold';
  if (role === 'default') return 'tt-alert__btn tt-alert__btn--pri';
  return 'tt-alert__btn tt-alert__btn--sec';
}

function contenuNoeuds(valeur) {
  if (valeur === null || valeur === undefined) return [];
  if (Array.isArray(valeur)) return valeur.filter((n) => n !== null && n !== undefined && n !== false);
  if (typeof valeur === 'string' || typeof valeur === 'number') return [document.createTextNode(String(valeur))];
  return [valeur];
}

/**
 * Ouvre une alerte Apple Liquid Glass centrée dans `document.body`.
 * @param {object} options
 * @returns {{ fermer: (sansAnimation?: boolean) => void }}
 */
export function ouvrirAlerte({
  icone = 'warning',
  iconeTaille = 52,
  titre,
  message = null,
  corps = null,
  boutons = [],
  largeur = 300,
  actionsAlign = 'grid',
  variante = '',
  fermerSurBackdropSansAction = false,
  onFermer = null,
  onAvantEntree = null,
  restaurerFocus = null,
} = {}) {
  if (ileBureauActive() && (corps === null || corps === undefined) && boutons.length >= 1) {
    return confirmerIle({ icone, titre, message, boutons, onFermer, restaurerFocus, empile: actionsAlign === 'stack' });
  }
  const precedent = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const titleId = `lg-alert-title-${++compteurId}`;

  let fermee = false;
  let boutonAnnuler = null;
  let boutonDefaut = null;
  let btnAnnulerNode = null;
  let btnDefautNode = null;

  const restituerFocus = () => {
    if (typeof restaurerFocus === 'function') {
      restaurerFocus();
      return;
    }
    if (precedent && precedent.isConnected) {
      precedent.focus({ preventScroll: true });
    }
  };

  const fermer = (sansAnimation = false) => {
    if (fermee) return;
    fermee = true;
    window.removeEventListener('keydown', onKey, true);
    onFermer?.();
    if (sansAnimation) {
      backdrop.remove();
      return;
    }
    animerFermetureAlerte(sheet, backdrop, () => {
      backdrop.remove();
      restituerFocus();
    });
  };

  const declencherBouton = async (cfg, node) => {
    if (fermee) return;
    let fermeManuellement = false;
    const fermerWrap = () => {
      fermeManuellement = true;
      fermer();
    };
    const res = await cfg?.onClick?.({ fermer: fermerWrap, bouton: node ?? null });
    if (res !== false && !fermeManuellement && !fermee) fermer();
  };

  const boutonsNodes = boutons.map((cfg) => {
    const node = el('button', {
      className: classeBouton(cfg.role),
      attrs: {
        type: 'button',
        ...(cfg.ariaLabel ? { 'aria-label': cfg.ariaLabel } : {}),
      },
      text: cfg.libelle ?? '',
      on: { click: () => void declencherBouton(cfg, node) },
    });
    if (cfg.role === 'cancel' && !boutonAnnuler) {
      boutonAnnuler = cfg;
      btnAnnulerNode = node;
    }
    if (cfg.role === 'default' || cfg.role === 'system-bold') {
      if (!boutonDefaut) {
        boutonDefaut = cfg;
        btnDefautNode = node;
      }
    }
    return node;
  });

  const titreNode = el('h2', {
    className: 'tt-alert__title',
    attrs: { id: titleId },
  }, contenuNoeuds(titre));

  const msgNoeuds = contenuNoeuds(message);
  const msgNode = msgNoeuds.length > 0
    ? el('p', { className: 'tt-alert__msg' }, msgNoeuds)
    : null;

  const corpsNoeuds = contenuNoeuds(corps);

  const actionsClass = actionsAlign === 'end'
    ? 'tt-alert__actions tt-alert__actions--end'
    : actionsAlign === 'stack'
      ? 'tt-alert__actions tt-alert__actions--stack'
      : actionsAlign === 'split'
        ? 'tt-alert__actions tt-alert__actions--split'
        : 'tt-alert__actions';
  const actionsNode = boutonsNodes.length > 0
    ? el('div', { className: actionsClass }, boutonsNodes)
    : null;

  const sheetClass = [
    'tt-alert',
    largeur > 300 ? 'tt-alert--multi' : '',
    variante === 'apple' ? 'tt-alert--apple' : '',
  ].filter(Boolean).join(' ');
  const sheet = el('div', {
    className: sheetClass,
    style: largeur && largeur !== 300 ? { width: `${largeur}px` } : undefined,
  }, [
    creerIconeAlerte(icone, iconeTaille),
    titreNode,
    msgNode,
    ...corpsNoeuds,
    actionsNode,
  ]);

  const annuler = () => {
    if (!fermerSurBackdropSansAction && boutonAnnuler) {
      void declencherBouton(boutonAnnuler);
    } else {
      fermer();
    }
  };

  const backdrop = el('div', {
    className: 'lg-alert-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    on: {
      click: (event) => {
        if (event.target === backdrop) annuler();
      },
    },
  }, [sheet]);

  const onKey = (event) => {
    const backdrops = document.querySelectorAll('.lg-alert-backdrop');
    if (backdrops[backdrops.length - 1] !== backdrop) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      annuler();
      return;
    }
    if (event.key === 'Enter' && boutonDefaut) {
      const actif = document.activeElement;
      if (actif && actif !== btnDefautNode && actif instanceof HTMLButtonElement && sheet.contains(actif)) {
        return;
      }
      if (onAvantEntree && onAvantEntree(event, actif) === false) return;
      event.preventDefault();
      event.stopPropagation();
      void declencherBouton(boutonDefaut, btnDefautNode);
    }
  };
  window.addEventListener('keydown', onKey, true);

  document.body.append(backdrop);
  if (actionsAlign === 'split' && actionsNode && boutonsNodes.length === 2) {
    const deborde = boutonsNodes.some((btn) => {
      if (btn.scrollWidth > btn.clientWidth + 1) return true;
      if (typeof document.createRange !== 'function' || !btn.firstChild) return false;
      const cs = window.getComputedStyle(btn);
      const padH = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const range = document.createRange();
      range.selectNodeContents(btn);
      return range.getBoundingClientRect().width + padH > btn.clientWidth + 1;
    });
    if (deborde) {
      actionsNode.classList.remove('tt-alert__actions--split');
      actionsNode.classList.add('tt-alert__actions--stack');
    }
  }
  animerOuvertureAlerte(sheet, backdrop);

  const focusInitial = btnDefautNode ?? btnAnnulerNode ?? boutonsNodes[0] ?? null;
  focusInitial?.focus({ preventScroll: true });

  return { fermer };
}
