// V1.3.2 — Chauffeur « Liquid Glass » (maquette validée le 05/12/2026).
// Même matière que le bureau : carte plein écran, fenêtre de verre au-dessus d'un Dock
// de 4 icônes (Tournée · Calendrier · Installer · Réglages), notifications en carte de verre.
// Les écrans gardent leur rendu et leur fonctionnement : ce module ajoute seulement
// le cadre (classes du corps, Dock, pastilles réduire / agrandir / fermer, pastille
// « fenêtre fermée », ligne de la fenêtre réduite) et les marges de la carte.

import { el } from './ui/dom.js';
import {
  ICONE_TOURNEES_SVG,
  REFLET_ICONE_DOCK,
  FOND_ICONE_TOURNEES,
  ICONE_HISTORIQUE_SVG,
  FOND_ICONE_HISTORIQUE,
} from './ui/icones-dock.js';
import { SCREENS, getState, setState } from './state.js';
import { isStandalone } from './pwa.js';
import { nextStop } from './live-tour.js';
import { getConfigLivraison, getUtilisateur } from './auth.js';
import { nomArret } from './v11.js';
import { derouleActif, etatModule } from './activite-config.js';

const STORAGE_KEY = 'pl.chauffeur.fenetres.v1';
const EASE_APPLE = 'cubic-bezier(.32, .72, 0, 1)';

const SOUS_PAGES_REGLAGES = new Set([SCREENS.RGPD, SCREENS.SHARE]);
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Écrans présentés dans une fenêtre (avec pastilles). */
const ECRANS_FENETRE = new Set([
  SCREENS.HOME, SCREENS.TOUR, SCREENS.LIVE, SCREENS.SUMMARY, SCREENS.HISTORY,
  SCREENS.HISTORIQUE_CHAUFFEUR, SCREENS.ENVOIS, SCREENS.PREPARATION, SCREENS.PRODUITS,
  SCREENS.SETTINGS, SCREENS.TOURTYPES, SCREENS.TOURTYPE, SCREENS.IMPORTREVIEW, SCREENS.RGPD, SCREENS.SHARE,
]);

/** Écrans qui s'ouvrent en pleine hauteur par défaut (peuvent passer à normale ou réduite). */
const ECRANS_PLEINE_HAUTEUR = new Set([
  SCREENS.HISTORY, SCREENS.HISTORIQUE_CHAUFFEUR, SCREENS.ENVOIS, SCREENS.PREPARATION, SCREENS.PRODUITS,
  SCREENS.SETTINGS, SCREENS.RGPD, SCREENS.SHARE, SCREENS.TOURTYPES, SCREENS.IMPORTREVIEW,
]);

function etatDefaut(ecran = ecranCourant) {
  return ECRANS_PLEINE_HAUTEUR.has(ecran) ? 'agrandie' : 'normale';
}

/** Icône du Dock allumée pour chaque écran. */
function cleDock(ecran) {
  if (ecran === SCREENS.PREPARATION) return 'preparation';
  if (ecran === SCREENS.PRODUITS) return 'produits';
  if (ecran === SCREENS.HISTORIQUE_CHAUFFEUR) return 'historique';
  if (ecran === SCREENS.HISTORY && getState().historyReturnScreen === SCREENS.HISTORIQUE_CHAUFFEUR) return 'historique';
  if (ecran === SCREENS.ENVOIS) return 'envois';
  if (ecran === SCREENS.HISTORY) return 'calendrier';
  if (ecran === SCREENS.SETTINGS || ecran === SCREENS.RGPD || ecran === SCREENS.SHARE) return 'reglages';
  return 'tournee';
}

const ICONES = {
  preparation: {
    fond: `${REFLET_ICONE_DOCK}, linear-gradient(160deg,#5AD07A,#1E8E3E)`,
    svg: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l9-4 9 4-9 4z"/><path d="M3 8v8l9 4 9-4V8"/><path d="M12 12v8"/></svg>',
  },
  produits: {
    fond: `${REFLET_ICONE_DOCK}, linear-gradient(160deg,#FFB35A,#E0690C)`,
    svg: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12"/></svg>',
  },
  tournee: { fond: FOND_ICONE_TOURNEES, svg: ICONE_TOURNEES_SVG },
  calendrier: { fond: `${REFLET_ICONE_DOCK}, linear-gradient(180deg, #5AB0FF, #0A6CE0)`, svg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>' },
  historique: { fond: FOND_ICONE_HISTORIQUE, svg: ICONE_HISTORIQUE_SVG },
  envois: {
    fond: `${REFLET_ICONE_DOCK}, linear-gradient(180deg, #4FD1C5, #0E8F86)`,
    svg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18.5h10.5a3.5 3.5 0 0 0 .4-6.98A5.5 5.5 0 0 0 7.3 10.1 4.2 4.2 0 0 0 7 18.5z"/><path class="ch-ic__arrow" d="M12 16.5v-6M9.6 12.6 12 10.2l2.4 2.4"/></svg>',
  },
  installer: { fond: `${REFLET_ICONE_DOCK}, linear-gradient(180deg, #8E8CF5, #5856D6)`, svg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5"/><path d="M4.5 15.5v2.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2.5"/></svg>' },
  reglages: { fond: `${REFLET_ICONE_DOCK}, linear-gradient(180deg, #C7C7CC, #7C7C82)`, svg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.3"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M5.5 18.5l2.1-2.1M16.4 7.6l2.1-2.1"/></svg>' },
};

const PASTILLES = {
  reduire: { couleur: '#FEBC2E', label: 'Réduire', svg: '<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1.5 4h5" stroke="rgba(90,50,0,.7)" stroke-width="1.4" stroke-linecap="round"/></svg>' },
  agrandir: { couleur: '#28C840', label: 'Agrandir', svg: '<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1.6 6.4V3.2L4.8 6.4zM6.4 1.6v3.2L3.2 1.6z" fill="rgba(0,70,0,.7)"/></svg>' },
  fermer: { couleur: '#FF5F57', label: 'Fermer', svg: '<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1.5 1.5l5 5M6.5 1.5l-5 5" stroke="rgba(77,0,0,.65)" stroke-width="1.4" stroke-linecap="round"/></svg>' },
};

let actif = false;
let dock = null;
let pastilleFermee = null;
let etats = lireEtats();
let ecranCourant = null;
let minuterieChrono = 0;
let actionsDock = { calendrier: null, installer: null };
let derniereCouverture = -1;
let scrollReglages = 0;
let animsSousPage = [];
let badgeCalendrierCount = 0;
let minuterieEnvois = 0;
let modulesEnvoisPromise = null;
const avantReduction = {};
const avantFermeture = {};

function svgNode(html, className) {
  const span = el('span', { className, attrs: { 'aria-hidden': 'true' } });
  span.innerHTML = html; // SVG statique
  return span;
}

function lireEtats() {
  try {
    const brut = window.localStorage?.getItem(STORAGE_KEY);
    const data = brut ? JSON.parse(brut) : null;
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function ecrireEtats() {
  try {
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(etats));
  } catch {
    // stockage indisponible : l'état reste en mémoire
  }
}

function mouvementReduit() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/**
 * Vrai quand l'interface chauffeur Liquid Glass est (ou va être) affichée : pas d'écran de
 * connexion, et pas de compte de bureau (admin, dispatcher). Valable dès le premier rendu.
 */
export function estChauffeurLg() {
  if (actif) return true;
  const ecran = getState().screen;
  if (ecran === SCREENS.LOGIN || ecran === SCREENS.PASSWORD) return false;
  const utilisateur = getUtilisateur();
  return utilisateur === null || utilisateur.role === 'chauffeur' || utilisateur.role === 'preparateur';
}

/** Branche les actions du Dock qui vivent dans d'autres modules (évite les dépendances circulaires). */
export function configurerDockChauffeur({ ouvrirCalendrier, installer } = {}) {
  if (typeof ouvrirCalendrier === 'function') actionsDock.calendrier = ouvrirCalendrier;
  if (typeof installer === 'function') actionsDock.installer = installer;
}

/* ------------------------------------------------------------------ Fenêtre active */

function racineEcran() {
  if (ecranCourant) {
    const specifique = document.querySelector(`#${ecranCourant}-screen:not([hidden]):not(.ch-anim-exit) .pl-sheet`);
    if (specifique) return specifique;
  }
  return document.querySelector('main.screen:not([hidden]):not(.ch-anim-exit) .pl-sheet, section.screen:not([hidden]):not(.ch-anim-exit) .pl-sheet');
}

function etatFenetre(ecran = ecranCourant) {
  const etat = etats[ecran];
  return ['normale', 'reduite', 'agrandie', 'fermee'].includes(etat) ? etat : etatDefaut(ecran);
}

function changerEtat(ecran, etat, { animer = true } = {}) {
  const precedent = etatFenetre(ecran);
  if (etat === 'reduite' && precedent !== 'reduite') {
    avantReduction[ecran] = precedent;
  } else if (etat === 'fermee' && precedent !== 'fermee') {
    avantFermeture[ecran] = precedent;
  }
  const fenetre = racineEcran();
  const avant = fenetre?.getBoundingClientRect() ?? null;
  if (etat === etatDefaut(ecran)) delete etats[ecran];
  else etats[ecran] = etat;
  ecrireEtats();

  if (animer && etat === 'fermee' && fenetre) {
    animerFermeture(fenetre, () => appliquerEtat({ forcerCarte: true }));
    return;
  }
  appliquerEtat({ forcerCarte: true });
  const apres = racineEcran();
  if (animer && avant && apres && etat !== 'fermee') {
    const anim = animerEntreRects(apres, avant);
    if (anim) {
      anim.addEventListener('finish', () => majMargesCarte(etat, { forcer: true }), { once: true });
    }
  }
}

function appliquerEtat({ forcerCarte = false } = {}) {
  const body = document.body;
  const fenetre = actif && ECRANS_FENETRE.has(ecranCourant);
  const etat = fenetre ? etatFenetre() : 'normale';
  body.classList.toggle('ch-win-reduite', etat === 'reduite');
  body.classList.toggle('ch-win-agrandie', etat === 'agrandie');
  body.classList.toggle('ch-win-fermee', etat === 'fermee');
  majPastilles(etat);
  majBoutonRetour();
  majLigneReduite(etat);
  majPastilleFermee(etat);
  majMargesCarte(etat, { forcer: forcerCarte });
}

/** Animation « zoom » entre deux rectangles (transform seulement). */
function animerEntreRects(node, avant) {
  if (mouvementReduit() || typeof node.animate !== 'function') return null;
  const apres = node.getBoundingClientRect();
  if (!apres.width || !apres.height) return null;
  return node.animate([
    { transformOrigin: '0 0', transform: `translate(${avant.left - apres.left}px, ${avant.top - apres.top}px) scale(${avant.width / apres.width}, ${avant.height / apres.height})` },
    { transformOrigin: '0 0', transform: 'none' },
  ], { duration: 380, easing: EASE_APPLE });
}

/** Fermeture « Génie » vers l'icône Tournée du Dock, puis masquage. */
function animerFermeture(fenetre, fin) {
  const icone = dock?.querySelector(`.ch-di[data-cle="${cleDock(ecranCourant)}"] .ch-ic`);
  if (mouvementReduit() || !icone || typeof fenetre.animate !== 'function') {
    fin();
    return;
  }
  const w = fenetre.getBoundingClientRect();
  const i = icone.getBoundingClientRect();
  const dx = i.left + i.width / 2 - (w.left + w.width / 2);
  const dy = i.top + i.height / 2 - (w.top + w.height / 2);
  const anim = fenetre.animate([
    { transform: 'none', opacity: 1 },
    { transform: `translate(${dx * 0.35}px, ${dy * 0.45}px) scale(.62, .5)`, opacity: 0.9, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(.05, .03)`, opacity: 0 },
  ], { duration: 400, easing: 'cubic-bezier(.5, 0, .2, 1)', fill: 'forwards' });
  anim.onfinish = () => {
    fin();
    anim.cancel();
  };
}

/* ------------------------------------------------------------------ Pastilles */

function majPastilles(etat) {
  const fenetre = racineEcran();
  if (!fenetre) return;
  const rangee = fenetre.querySelector('.pl-head .pl-head__row') ?? fenetre.querySelector('.pl-head');
  if (!rangee) return;
  let groupe = rangee.querySelector(':scope > .ch-tl');
  if (!actif || !ECRANS_FENETRE.has(ecranCourant)) {
    groupe?.remove();
    return;
  }
  if (!groupe) {
    groupe = el('div', { className: 'ch-tl', attrs: { role: 'group', 'aria-label': 'Fenêtre' } });
    for (const cle of ['reduire', 'agrandir', 'fermer']) {
      const p = PASTILLES[cle];
      const bouton = el('button', {
        type: 'button',
        className: `ch-tl__b ch-tl__b--${cle}`,
        attrs: { type: 'button', 'aria-label': p.label },
        on: {
          click: (event) => {
            event.stopPropagation();
            surPastille(cle);
          },
          pointerdown: (event) => event.stopPropagation(),
        },
      }, [el('i', { style: { background: p.couleur } }, [svgNode(p.svg, 'ch-tl__sym')])]);
      groupe.append(bouton);
    }
    rangee.append(groupe);
  }
  const vert = groupe.querySelector('.ch-tl__b--agrandir');
  vert?.setAttribute('aria-label', etat === 'agrandie' ? 'Taille normale' : 'Agrandir');

  const head = fenetre.querySelector(':scope > .pl-head');
  if (head && head.dataset.chHeadTapInit !== '1') {
    head.dataset.chHeadTapInit = '1';
    head.addEventListener('click', (event) => {
      if (!actif || etatFenetre() !== 'reduite') return;
      if (event.target instanceof Element && event.target.closest('button, a, input')) return;
      changerEtat(ecranCourant, avantReduction[ecranCourant] ?? etatDefaut(ecranCourant));
    });
  }
}

function creerChevronRetour() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M15 5l-7 7 7 7');
  svg.append(p);
  return svg;
}

function brancherGesteRetour(fenetre) {
  if (!fenetre || fenetre.dataset.chSwipeInit === '1') return;
  fenetre.dataset.chSwipeInit = '1';
  let suivi = null;

  fenetre.addEventListener('pointerdown', (event) => {
    if (!actif || !SOUS_PAGES_REGLAGES.has(ecranCourant)) return;
    if (event.button && event.button !== 0) return;
    const rect = fenetre.getBoundingClientRect();
    const depuisBord = event.clientX <= 24 || (event.clientX - rect.left) <= 24;
    if (!depuisBord) return;
    suivi = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0 };
  });

  fenetre.addEventListener('pointermove', (event) => {
    if (!suivi || suivi.id !== event.pointerId) return;
    const dx = event.clientX - suivi.x;
    const dy = Math.abs(event.clientY - suivi.y);
    if (dy > 30 && dy > Math.abs(dx)) {
      suivi = null;
      return;
    }
    suivi.dx = dx;
  });

  const terminer = (event) => {
    if (!suivi || suivi.id !== event.pointerId) return;
    const { dx, y } = suivi;
    const dy = Math.abs(event.clientY - y);
    suivi = null;
    if (dx >= 60 && dy < dx * 0.85 && SOUS_PAGES_REGLAGES.has(ecranCourant)) {
      setState({ screen: SCREENS.SETTINGS });
    }
  };
  fenetre.addEventListener('pointerup', terminer);
  fenetre.addEventListener('pointercancel', terminer);
}

function majBoutonRetour() {
  const fenetre = racineEcran();
  if (!fenetre) return;
  const rangee = fenetre.querySelector('.pl-head .pl-head__row') ?? fenetre.querySelector('.pl-head');
  if (!rangee) return;
  const existant = rangee.querySelector(':scope > .ch-back');
  const afficher = actif && SOUS_PAGES_REGLAGES.has(ecranCourant);

  if (!afficher) {
    existant?.remove();
    rangee.classList.remove('has-back');
    return;
  }

  rangee.classList.add('has-back');
  if (!existant) {
    const bouton = el('button', {
      className: 'ch-back',
      attrs: { type: 'button', 'aria-label': 'Retour aux Réglages' },
      on: {
        click: (event) => {
          event.stopPropagation();
          setState({ screen: SCREENS.SETTINGS });
        },
        pointerdown: (event) => event.stopPropagation(),
      },
    }, [
      creerChevronRetour(),
      el('span', { className: 'ch-back__txt', text: 'Réglages' }),
    ]);
    rangee.prepend(bouton);
  }
  brancherGesteRetour(fenetre);
}

export function estSousPageReglages(ecran) {
  return SOUS_PAGES_REGLAGES.has(ecran);
}

export function memoriserScrollReglages() {
  const scroller = document.querySelector('#screen-settings .pl-scroll');
  if (scroller) scrollReglages = scroller.scrollTop;
}

export function restaurerScrollReglages() {
  const scroller = document.querySelector('#screen-settings .pl-scroll');
  if (!scroller) return;
  scroller.scrollTop = scrollReglages;
  window.requestAnimationFrame(() => {
    if (scroller.isConnected) scroller.scrollTop = scrollReglages;
  });
}

function terminerAnimsSousPage() {
  for (const fn of animsSousPage) fn();
  animsSousPage = [];
}

/** Animation iOS des sous-pages de Réglages (translateX 28 px + fondu, 240 ms ease-out). */
export function animerTransitionSousPageReglages({ sens, entrant, sortant = null }) {
  terminerAnimsSousPage();
  const reduit = mouvementReduit();
  const duree = reduit ? 160 : 240;

  if (entrant) {
    const cibles = [
      entrant.querySelector('.pl-scroll'),
      entrant.querySelector('.pl-head__copy'),
    ].filter(Boolean);
    const dx = sens === 'retour' ? '-28px' : '28px';
    const keyframes = reduit
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ transform: `translateX(${dx})`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }];
    for (const cible of cibles) {
      if (typeof cible.animate !== 'function') continue;
      const anim = cible.animate(keyframes, { duration: duree, easing: 'ease-out' });
      animsSousPage.push(() => {
        try { anim.cancel(); } catch { /* noop */ }
      });
    }
  }

  if (sortant && sens === 'retour') {
    sortant.classList.add('ch-anim-exit');
    sortant.hidden = false;
    const ciblesSortie = [
      sortant.querySelector('.pl-scroll'),
      sortant.querySelector('.pl-head__copy'),
    ].filter(Boolean);
    const keyframesSortie = reduit
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(28px)', opacity: 0 }];
    let fini = false;
    const nettoyer = () => {
      if (fini) return;
      fini = true;
      sortant.classList.remove('ch-anim-exit');
      sortant.hidden = true;
    };
    const premiereCible = ciblesSortie[0];
    if (premiereCible && typeof premiereCible.animate === 'function') {
      ciblesSortie.forEach((cible, idx) => {
        const anim = cible.animate(keyframesSortie, { duration: reduit ? 140 : 220, easing: 'ease-out', fill: 'forwards' });
        if (idx === 0) anim.addEventListener('finish', nettoyer, { once: true });
      });
      animsSousPage.push(nettoyer);
    } else {
      nettoyer();
    }
  }
}

function surPastille(cle) {
  const etat = etatFenetre();
  if (cle === 'fermer') changerEtat(ecranCourant, 'fermee');
  else if (cle === 'reduire') changerEtat(ecranCourant, etat === 'reduite' ? (avantReduction[ecranCourant] ?? etatDefaut(ecranCourant)) : 'reduite');
  else changerEtat(ecranCourant, etat === 'agrandie' ? 'normale' : 'agrandie');
}

/* ------------------------------------------------------------------ Réduite : ligne essentielle */

function texteStat(fenetre, debutLibelle) {
  for (const stat of fenetre.querySelectorAll('.stat')) {
    const libelle = stat.querySelector('.stat__label')?.textContent?.trim() ?? '';
    if (libelle.startsWith(debutLibelle)) return stat.querySelector('.stat__value')?.textContent?.trim() ?? '';
  }
  return '';
}

function majLigneReduite(etat) {
  const fenetre = racineEcran();
  if (!fenetre) return;
  fenetre.querySelector(':scope > .ch-reduit')?.remove();
  if (etat !== 'reduite' || ecranCourant !== SCREENS.LIVE) return;
  const tour = getState().liveTour;
  const arret = tour ? nextStop(tour) : null;
  if (!arret) return;
  const position = tour.stops.findIndex((s) => s.id === arret.id) + 1;
  const temps = fenetre.querySelector('.pl-next__time')?.textContent?.trim() ?? '';
  const distance = fenetre.querySelector('.pl-next__distance')?.textContent?.trim() ?? '';
  const retard = texteStat(fenetre, 'En retard');
  const sous = [temps && temps !== '—' ? temps : '', distance, retard ? `retard ${retard}` : ''].filter(Boolean).join(' · ');
  const yAller = fenetre.querySelector('.pl-action--go');
  const ligne = el('div', { className: 'ch-reduit' }, [
    el('span', { className: 'ch-reduit__num', text: String(position) }),
    el('span', { className: 'ch-reduit__txt' }, [
      el('strong', { text: nomArret(arret).nom }),
      sous ? el('span', { text: sous }) : null,
    ]),
    yAller && !yAller.classList.contains('is-disabled')
      ? el('button', {
        type: 'button',
        className: 'ch-reduit__go',
        attrs: { type: 'button' },
        on: { click: () => yAller.click() },
      }, [svgNode('<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 3 3 10.5l7.5 2.9L13.4 21z"/></svg>', 'ch-reduit__go-ic'), document.createTextNode('Y aller')])
      : null,
  ]);
  const tete = fenetre.querySelector(':scope > .pl-head');
  if (tete) tete.after(ligne);
  else fenetre.prepend(ligne);
}

/* ------------------------------------------------------------------ Fermée : pastille de réouverture */

function majPastilleFermee(etat) {
  if (etat !== 'fermee') {
    pastilleFermee?.remove();
    pastilleFermee = null;
    return;
  }
  const s = getState();
  let texte;
  if (ecranCourant === SCREENS.LIVE && s.liveTour) {
    const tour = s.liveTour;
    const fait = tour.stops.filter((x) => ['done', 'failed', 'skipped'].includes(x.status)).length;
    const arret = nextStop(tour);
    const nom = tour.tourTypeName ?? 'Tournée';
    texte = [el('b', { text: `${nom} · ${fait}/${tour.stops.length}` }), arret ? document.createTextNode(` · ${nomArret(arret).nom}`) : null];
  } else {
    const titre = racineEcran()?.querySelector('.pl-title')?.textContent?.trim() || 'Fenêtre';
    texte = [el('b', { text: titre })];
  }
  const contenu = [
    el('i', { className: 'ch-ferme__dot', attrs: { 'aria-hidden': 'true' } }),
    el('span', { className: 'ch-ferme__txt' }, texte),
    el('button', {
      type: 'button',
      className: 'ch-ferme__open',
      text: 'Ouvrir',
      attrs: { type: 'button' },
      on: { click: () => changerEtat(ecranCourant, avantFermeture[ecranCourant] ?? avantReduction[ecranCourant] ?? etatDefaut(ecranCourant)) },
    }),
  ];
  if (!pastilleFermee) {
    pastilleFermee = el('div', { className: 'lg ch-ferme', attrs: { role: 'status' } });
    document.body.append(pastilleFermee);
  }
  pastilleFermee.replaceChildren(...contenu);
}

/* ------------------------------------------------------------------ Carte : zone couverte */

function majMargesCarte(etat, { forcer = false } = {}) {
  if (!actif) return;
  const vh = document.documentElement.clientHeight || window.innerHeight || 844;
  let couvert = 0;
  const fenetre = racineEcran();
  if (etat === 'fermee') couvert = 170;
  else if (fenetre) {
    const r = fenetre.getBoundingClientRect();
    couvert = r.height > 0 ? Math.max(0, vh - r.top) : 0;
  }
  const valeur = Math.round(couvert);
  document.documentElement.style.setProperty('--sheet-visible-height', `${valeur}px`);
  // Recadrage de la carte seulement quand la zone couverte change (ou après bascule de taille).
  if (forcer || valeur !== derniereCouverture) {
    derniereCouverture = valeur;
    window.dispatchEvent(new CustomEvent('prime:chauffeur-geometrie'));
  }
}

/* ------------------------------------------------------------------ Dock */

function cibleTournee() {
  const s = getState();
  if (s.liveTour && ['in_progress', 'paused'].includes(s.liveTour.status)) return { screen: SCREENS.LIVE, highlightedStopId: null };
  if (s.tour) return { screen: SCREENS.TOUR, highlightedStopId: null };
  return { screen: SCREENS.HOME, highlightedStopId: null };
}

function surDock(cle) {
  const s = getState();
  if (cle === 'installer') {
    actionsDock.installer?.();
    return;
  }
  // Toucher l'icône de l'écran ouvert rouvre sa fenêtre fermée ou réduite.
  const etatCourant = etatFenetre(s.screen);
  if (cleDock(s.screen) === cle && (etatCourant === 'fermee' || etatCourant === 'reduite')) {
    changerEtat(
      s.screen,
      etatCourant === 'fermee'
        ? (avantFermeture[s.screen] ?? avantReduction[s.screen] ?? etatDefaut(s.screen))
        : (avantReduction[s.screen] ?? etatDefaut(s.screen)),
    );
    return;
  }
  if (cle === 'tournee') {
    const cible = cibleTournee();
    if (cible.screen === s.screen) return;
    setState(cible);
  } else if (cle === 'calendrier') {
    if (s.screen === SCREENS.HISTORY && !s.historyReturnScreen) return;
    if (actionsDock.calendrier) actionsDock.calendrier();
    else setState({ screen: SCREENS.HISTORY, historyReturnScreen: null });
  } else if (cle === 'preparation') {
    if (s.screen !== SCREENS.PREPARATION) setState({ screen: SCREENS.PREPARATION });
  } else if (cle === 'produits') {
    if (s.screen !== SCREENS.PRODUITS) setState({ screen: SCREENS.PRODUITS });
  } else if (cle === 'historique') {
    if (s.screen === SCREENS.HISTORIQUE_CHAUFFEUR) return;
    setState({ screen: SCREENS.HISTORIQUE_CHAUFFEUR, historyDetail: null, historyReturnScreen: null });
  } else if (cle === 'envois') {
    if (s.screen === SCREENS.ENVOIS) return;
    setState({ screen: SCREENS.ENVOIS });
  } else if (cle === 'reglages') {
    if (s.screen !== SCREENS.SETTINGS) setState({ screen: SCREENS.SETTINGS });
  }
}

export const ENTREES_DOCK_CHAUFFEUR = [
  ['tournee', 'Tournée'],
  ['calendrier', 'Calendrier'],
  ['historique', 'Historique'],
  ['envois', 'Envois'],
  ['reglages', 'Réglages'],
  ['installer', 'Installer'],
];

const ENTREES_DOCK_PREPARATEUR = [
  ['preparation', 'Préparation'],
  ['produits', 'Produits'],
  ['reglages', 'Réglages'],
];

let dockEstPreparateur = null;

function remplirBoutonsDock(estPrep) {
  if (!dock) return;
  dockEstPreparateur = estPrep;
  const entrees = estPrep
    ? ENTREES_DOCK_PREPARATEUR.filter(([cle]) => cle !== 'produits' || etatModule('produits') !== 'absent')
    : ENTREES_DOCK_CHAUFFEUR;
  const noeuds = [];
  for (const [cle, nom] of entrees) {
    const ic = el('span', { className: 'ch-ic', style: { background: ICONES[cle].fond } });
    ic.innerHTML = ICONES[cle].svg;
    const badge = (cle === 'calendrier' || cle === 'envois')
      ? el('span', { className: 'dock-badge dock-badge--rouge ch-di__badge', attrs: { hidden: 'hidden', 'aria-hidden': 'true' } })
      : null;
    noeuds.push(el('button', {
      type: 'button',
      className: 'ch-di',
      dataset: { cle },
      attrs: { type: 'button', 'aria-label': nom },
      on: { click: () => surDock(cle) },
    }, [ic, badge, el('span', { className: 'ch-di__nom', text: nom }), el('i', { className: 'ch-di__dot', attrs: { 'aria-hidden': 'true' } })]));
  }
  dock.replaceChildren(...noeuds);
}

function chargerModulesEnvois() {
  if (!modulesEnvoisPromise) {
    modulesEnvoisPromise = Promise.all([
      import('./livraison/stockage.js'),
      import('./livraison/envoi.js'),
      import('./sync-queue.js'),
    ]);
  }
  return modulesEnvoisPromise;
}

function appartientUtilisateurCourant(item, userId) {
  if (!userId) return true;
  if (item?.utilisateur_id === undefined || item?.utilisateur_id === null || item?.utilisateur_id === '') return true;
  return String(item.utilisateur_id) === String(userId);
}

async function rafraichirBadgeEnvois() {
  if (!dock || dock.hidden || dockEstPreparateur) return;
  const btn = dock.querySelector('.ch-di[data-cle="envois"]');
  if (!btn || btn.hidden) return;
  const badge = btn.querySelector('.ch-di__badge');
  if (!badge) return;

  try {
    const [stockage, envoi, syncQueue] = await chargerModulesEnvois();
    const userId = getUtilisateur()?.id ? String(getUtilisateur().id) : null;
    const [ops, toutesPhotos, opsRejeteesMeta, evenements] = await Promise.all([
      stockage.listerOperations().catch(() => []),
      stockage.listerToutesPhotos().catch(() => []),
      stockage.lireMeta('operations_rejetees').catch(() => []),
      syncQueue.nombreEnAttente().catch(() => 0),
    ]);

    const opsUser = (Array.isArray(ops) ? ops : []).filter((o) => appartientUtilisateurCourant(o, userId));
    const photosUser = (Array.isArray(toutesPhotos) ? toutesPhotos : []).filter((p) => p && appartientUtilisateurCourant(p, userId));
    const photosAttente = photosUser.filter((p) => p.envoye === false && p.rejetee !== true && p.blob);
    const photosRefusees = photosUser.filter((p) => p.rejetee === true);
    const opsRejetees = (Array.isArray(opsRejeteesMeta) ? opsRejeteesMeta : []).filter((o) => appartientUtilisateurCourant(o, userId));

    const stFile = envoi.etatFile();
    const enAttente = opsUser.length + photosAttente.length + (Number(evenements) || 0);
    const aProbleme = opsRejetees.length > 0
      || photosRefusees.length > 0
      || opsUser.some((o) => (Number(o.essais) || 0) >= 3)
      || photosAttente.some((p) => (Number(p.essais) || 0) >= 3)
      || Boolean(stFile.blocage);

    if (aProbleme) {
      badge.textContent = '!';
      badge.classList.remove('dock-badge--bleu');
      badge.classList.add('dock-badge--rouge');
      badge.hidden = false;
      btn.setAttribute('aria-label', 'Envois (problème à régler)');
    } else if (enAttente > 0) {
      badge.textContent = enAttente > 99 ? '99+' : String(enAttente);
      badge.classList.remove('dock-badge--rouge');
      badge.classList.add('dock-badge--bleu');
      badge.hidden = false;
      btn.setAttribute('aria-label', `Envois (${enAttente} en attente)`);
    } else {
      badge.textContent = '';
      badge.hidden = true;
      btn.setAttribute('aria-label', 'Envois');
    }
    btn.classList.toggle('is-syncing', Boolean(stFile.enCours));
  } catch {
    // Ne jamais bloquer le Dock si IndexedDB échoue.
  }
}

function construireDock() {
  dock = el('nav', { className: 'lg ch-dock', attrs: { id: 'ch-dock', 'aria-label': 'Navigation' } });
  remplirBoutonsDock(getUtilisateur()?.role === 'preparateur');
  document.body.append(dock);
  window.addEventListener('appinstalled', () => majDock());
  window.addEventListener('pl:livraison-config', () => {
    if (dockEstPreparateur) remplirBoutonsDock(true);
    majDock();
  });
  window.addEventListener('pl-livraison-sync', () => {
    if (actif && !dock?.hidden) void rafraichirBadgeEnvois();
  });
  window.addEventListener('pl-sync', () => {
    if (actif && !dock?.hidden) void rafraichirBadgeEnvois();
  });
}

function majDock() {
  if (!dock) return;
  dock.hidden = !actif;
  const estPrep = getUtilisateur()?.role === 'preparateur';
  if (dockEstPreparateur !== estPrep) {
    remplirBoutonsDock(estPrep);
  }
  const installee = isStandalone();
  const activiteActive = derouleActif();
  const installer = dock.querySelector('.ch-di[data-cle="installer"]');
  if (installer) installer.hidden = installee;
  const envois = dock.querySelector('.ch-di[data-cle="envois"]');
  if (envois) envois.hidden = estPrep || !activiteActive;

  const nbVisibles = Array.from(dock.querySelectorAll('.ch-di')).filter((b) => !b.hidden).length;
  dock.classList.toggle('ch-dock--4', !estPrep && nbVisibles <= 4);
  dock.classList.toggle('ch-dock--6', !estPrep && nbVisibles >= 6);

  const allume = cleDock(ecranCourant);
  for (const item of dock.querySelectorAll('.ch-di')) {
    if (item.dataset.cle === allume) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  appliquerBadgeCalendrier();

  if (actif && !estPrep && activiteActive) {
    if (!minuterieEnvois) {
      minuterieEnvois = window.setInterval(() => {
        if (actif && !dock?.hidden) void rafraichirBadgeEnvois();
      }, 5000);
    }
    void rafraichirBadgeEnvois();
  } else if (minuterieEnvois) {
    window.clearInterval(minuterieEnvois);
    minuterieEnvois = 0;
  }
}

function appliquerBadgeCalendrier() {
  if (!dock) return;
  const cal = dock.querySelector('.ch-di[data-cle="calendrier"]');
  const badge = cal?.querySelector('.ch-di__badge');
  if (!badge) return;
  if (badgeCalendrierCount > 0) {
    badge.textContent = badgeCalendrierCount > 99 ? '99+' : String(badgeCalendrierCount);
    badge.hidden = false;
    cal.setAttribute('aria-label', `Calendrier (${badgeCalendrierCount} notification${badgeCalendrierCount > 1 ? 's' : ''})`);
  } else {
    badge.textContent = '';
    badge.hidden = true;
    cal.setAttribute('aria-label', 'Calendrier');
  }
}

/** Met à jour la pastille rouge de notifications non lues sur l'icône Calendrier du Dock. */
export function majBadgeCalendrier(count) {
  badgeCalendrierCount = Math.max(0, Number(count) || 0);
  appliquerBadgeCalendrier();
}

/* ------------------------------------------------------------------ Barre de titre : informations */

/** Compteur de la tournée en cours « ● 0:51:24 · 2/12 » (mis à jour chaque seconde). */
export function chronoTournee(tour) {
  window.clearInterval(minuterieChrono);
  const temps = el('span', { className: 'ch-chrono__t' });
  const fait = (tour.stops ?? []).filter((s) => ['done', 'failed', 'skipped'].includes(s.status)).length;
  const pause = tour.status === 'paused';
  const tick = () => {
    if (!temps.isConnected && minuterieChrono) {
      window.clearInterval(minuterieChrono);
      return;
    }
    const fin = tour.endedAt ? Date.parse(tour.endedAt) : Date.now();
    const total = tour.startedAt ? Math.max(0, Math.floor((fin - Date.parse(tour.startedAt)) / 1000)) : 0;
    const h = Math.floor(total / 3600);
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const sec = String(total % 60).padStart(2, '0');
    temps.textContent = `${h}:${m}:${sec}`;
  };
  tick();
  if (tour.status === 'in_progress') minuterieChrono = window.setInterval(tick, 1000);
  return el('span', { className: `ch-chrono${pause ? ' is-paused' : ''}`, attrs: { 'aria-label': 'Durée de la tournée' } }, [
    el('i', { className: 'ch-chrono__dot', attrs: { 'aria-hidden': 'true' } }),
    temps,
    el('span', { className: 'ch-chrono__n', text: ` · ${fait}/${(tour.stops ?? []).length}` }),
  ]);
}

/** Date du jour « Vendredi 4 déc. » pour la barre de titre. */
export function dateTitre(date = new Date()) {
  const texte = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(date);
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/* ------------------------------------------------------------------ Mise à jour à chaque rendu */

/**
 * Appelé à chaque rendu par majModeBureau.
 * @param {object} state état de l'application
 * @param {boolean} chauffeur vrai si l'interface chauffeur est affichée (ni bureau, ni connexion)
 */
export function majChauffeurLg(state, chauffeur) {
  const etaitActif = actif;
  actif = Boolean(chauffeur);
  document.body.classList.toggle('lg-chauffeur', actif);
  if (actif) document.body.dataset.chEcran = state.screen;
  else delete document.body.dataset.chEcran;
  ecranCourant = state.screen;
  if (actif && !dock) construireDock();
  majDock();
  if (!actif) {
    if (etaitActif) {
      document.body.classList.remove('ch-win-reduite', 'ch-win-agrandie', 'ch-win-fermee');
      pastilleFermee?.remove();
      pastilleFermee = null;
      document.documentElement.style.removeProperty('--sheet-visible-height');
    }
    return;
  }
  appliquerEtat();
}

/** Recalcule les marges de la carte (rotation, clavier, redimensionnement). */
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => {
    if (actif) majMargesCarte(ECRANS_FENETRE.has(ecranCourant) ? etatFenetre() : 'normale');
  });
}
