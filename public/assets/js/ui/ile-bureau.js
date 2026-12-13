// Île de notifications du bureau (admin / dispatcher, ordinateur) — design validé le 13/12/2026.
// Une seule capsule de verre clair, centrée dans la barre de menus, remplace sur ordinateur :
// notifierBureau(), les toasts / show() envoyés au bureau, afficherCapsuleActivite(),
// les alertes simples ouvrirAlerte() (sans corps, 1 ou 2 boutons) et confirmDialog().
import { el } from './dom.js';
import { creerIconeAlerte } from './lg-alert.js';

const DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 600px)';

const VARIANTES = {
  info: { largeur: 380, hauteur: 56, duree: 2600 },
  succes: { largeur: 340, hauteur: 56, duree: 2200 },
  erreur: { largeur: 430, hauteur: 56, duree: 4500 },
  action: { largeur: 440, hauteur: 56, duree: 5000 },
  chargement: { largeur: 340, hauteur: 56, duree: 0 },
  evenement: { largeur: 480, hauteur: 72, duree: 6000 },
  confirmation: { largeur: 440, hauteur: 184, duree: 0 },
};

const DUREE_EN_FILE = 1400;
const DUREE_EN_FILE_ACTION = 2600;
const DUREE_REPRISE_SURVOL = 1500;
const MIN_VISIBLE = 900;
const CEDE_PLACE = 250;
const PERIME_APRES = 10000;
const APPARITION_TEXTE = 140;
const ECHANGE = 150;
const SORTIE_TEXTE = 110;
const SORTIE = 340;
const GLISSER_FERMER = 24;

const SVG = {
  info: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M12 11v6M12 7h.01"/></svg>',
  succes: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  erreur: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M12 6v8M12 18h.01"/></svg>',
  neutre: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6.5 7l1 12.5h9L17.5 7"/></svg>',
  chargement: '<svg class="ile__spinner" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 1-9 9"/></svg>',
  fermer: '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8"/></svg>',
};

let racine = null;
let ile = null;
let plus = null;
let voile = null;
let actif = null; // { item, contenu, enEchange }
let file = [];
let minuteur = 0;
let minuteurSortie = 0;
let fermeture = false;
let survol = false;
let compteur = 0;

/** L'île remplace les popups : admin ou dispatcher, sur un écran d'ordinateur. */
export function ileBureauActive() {
  return Boolean(document.body?.classList.contains('role-bureau'))
    && Boolean(window.matchMedia?.(DESKTOP_QUERY).matches);
}

function mouvementReduit() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function attente(ms) {
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

function noeuds(valeur) {
  if (valeur === null || valeur === undefined) return [];
  if (Array.isArray(valeur)) return valeur.filter((n) => n !== null && n !== undefined && n !== false);
  if (typeof valeur === 'string' || typeof valeur === 'number') return [document.createTextNode(String(valeur))];
  return [valeur];
}

function monter() {
  if (racine?.isConnected) return;
  racine = el('div', { attrs: { id: 'ile-bureau-root' } });
  ile = el('div', { className: 'ile is-ferme' });
  plus = el('span', { className: 'ile-plus', attrs: { 'aria-hidden': 'true', hidden: true } });
  voile = el('div', { className: 'ile-voile', attrs: { 'aria-hidden': 'true' } });
  racine.append(ile, plus);
  document.body.append(voile, racine);

  ile.addEventListener('mouseenter', () => {
    survol = true;
    ile.classList.add('is-survol');
    arreterMinuteur();
    if (actif?.item) actif.item.resteAuSurvol = actif.item.duree - (Date.now() - actif.item.afficheLe);
  });
  ile.addEventListener('mouseleave', () => {
    survol = false;
    ile.classList.remove('is-survol');
    if (!actif || actif.enEchange || fermeture || actif.item.duree <= 0) return;
    const item = actif.item;
    if (item.type === 'action') {
      const reste = Math.max(DUREE_REPRISE_SURVOL, item.resteAuSurvol ?? DUREE_REPRISE_SURVOL);
      item.afficheLe = Date.now() - (item.duree - reste);
      programmer();
      return;
    }
    minuteur = window.setTimeout(() => avancer(), DUREE_REPRISE_SURVOL);
  });
  attacherGlisser();
  document.addEventListener('keydown', surTouche, true);
}

function surTouche(event) {
  if (!actif || actif.enEchange || fermeture) return;
  const item = actif.item;
  if (event.key === 'Escape') {
    if (item.type === 'confirmation') {
      event.preventDefault();
      event.stopPropagation();
      item.annuler();
      return;
    }
    if (item.type === 'chargement') return;
    item.ferme = true;
    avancer(false);
    return;
  }
  if (event.key === 'Tab' && item.type === 'confirmation') {
    const boutons = [...ile.querySelectorAll('button')];
    if (boutons.length === 0) return;
    const i = boutons.indexOf(document.activeElement);
    event.preventDefault();
    const suivant = event.shiftKey ? (i <= 0 ? boutons.length - 1 : i - 1) : (i + 1) % boutons.length;
    boutons[suivant].focus();
  }
}

/** Glisser vers le haut = fermer ; simple clic hors bouton = onTap. */
function attacherGlisser() {
  let departY = null;
  let pointeur = null;
  ile.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button') || actif?.item.type === 'confirmation') return;
    departY = event.clientY;
    pointeur = event.pointerId;
    ile.setPointerCapture?.(pointeur);
  });
  ile.addEventListener('pointermove', (event) => {
    if (departY === null || event.pointerId !== pointeur) return;
    ile.style.translate = `0 ${Math.min(0, event.clientY - departY)}px`;
  });
  const fin = (event) => {
    if (departY === null || event.pointerId !== pointeur) return;
    const dy = event.clientY - departY;
    departY = null;
    ile.style.translate = '';
    if (!actif || actif.enEchange || fermeture) return;
    const item = actif.item;
    if (dy < -GLISSER_FERMER && item.type !== 'chargement') {
      item.ferme = true;
      avancer(false);
    } else if (Math.abs(dy) < 6 && typeof item.onTap === 'function') {
      const rappel = item.onTap;
      item.ferme = true;
      avancer(false, true);
      rappel();
    }
  };
  ile.addEventListener('pointerup', fin);
  ile.addEventListener('pointercancel', fin);
}

function creerItem(o) {
  const type = VARIANTES[o.type] ? o.type : 'info';
  const tonParDefaut = { info: 'info', succes: 'succes', erreur: 'erreur', action: 'neutre', chargement: 'chargement', evenement: 'info', confirmation: 'info' };
  const action = o.action && o.action.libelle && typeof o.action.onClick === 'function' ? o.action : null;
  const fort = type === 'erreur' || type === 'confirmation' || (type === 'evenement' && o.important === true);
  return {
    type,
    ton: ['info', 'succes', 'erreur', 'neutre', 'chargement'].includes(o.ton) ? o.ton : tonParDefaut[type],
    titre: o.titre ?? '',
    detail: o.detail ? String(o.detail) : '',
    duree: Number.isFinite(o.duree) ? Math.max(0, o.duree) : VARIANTES[type].duree,
    action,
    tournee: o.tournee ?? null,
    heure: o.heure ? String(o.heure) : '',
    onTap: typeof o.onTap === 'function' ? o.onTap : null,
    onFermer: typeof o.onFermer === 'function' ? o.onFermer : null,
    quand: typeof o.quand === 'function' ? o.quand : null,
    role: fort ? 'alert' : 'status',
    // Confirmation uniquement :
    icone: o.icone ?? 'warning',
    message: o.message ?? null,
    sousTitre: o.sousTitre ? String(o.sousTitre) : '',
    menu: Array.isArray(o.menu) && o.menu.length > 0 ? o.menu : null,
    empile: Boolean(o.empile),
    boutons: Array.isArray(o.boutons) ? o.boutons : [],
    restaurerFocus: typeof o.restaurerFocus === 'function' ? o.restaurerFocus : null,
    annuler: () => {},
    focusAvant: null,
    creeLe: Date.now(),
    afficheLe: 0,
    ferme: false,
  };
}

function boutonFermer(item) {
  const bouton = el('button', {
    type: 'button',
    className: 'ile__fermer',
    attrs: { 'aria-label': 'Fermer la notification' },
    on: { click: () => { item.ferme = true; avancer(false); } },
  });
  bouton.innerHTML = SVG.fermer;
  return bouton;
}

function construireLigne(item) {
  const { largeur } = VARIANTES[item.type];
  let icone;
  if (item.type === 'evenement') {
    icone = el('span', {
      className: 'ile__icone ile__icone--tournee',
      style: { background: item.tournee?.couleur || '#0A84FF' },
      attrs: { 'aria-hidden': 'true' },
      text: item.tournee?.code || '',
    });
  } else {
    icone = el('span', { className: `ile__icone ile__icone--${item.ton}`, attrs: { 'aria-hidden': 'true' } });
    icone.innerHTML = SVG[item.ton] ?? SVG.info;
  }

  const textes = el('div', { className: 'ile__textes' }, [
    el('div', { className: 'ile__titre', text: item.titre }),
    item.detail ? el('div', { className: 'ile__detail', text: item.detail }) : null,
  ]);

  const droite = [];
  if (item.type === 'action' && item.action) {
    if (item.duree > 0) {
      const anneau = el('span', { attrs: { 'aria-hidden': 'true' }, style: { display: 'flex' } });
      anneau.innerHTML = `<svg class="ile__anneau" viewBox="0 0 26 26"><circle class="ile__anneau-piste" cx="13" cy="13" r="11" fill="none" stroke-width="2.5"/><circle class="ile__anneau-reste" cx="13" cy="13" r="11" fill="none" stroke-width="2.5" stroke-dasharray="69.12" style="animation: ile-anneau ${Number(item.duree)}ms linear forwards"/></svg>`;
      droite.push(anneau);
    }
    droite.push(el('button', {
      type: 'button',
      className: 'ile__btn ile__btn--lien',
      text: item.action.libelle,
      on: { click: () => { const rappel = item.action.onClick; item.ferme = true; avancer(false, true); rappel(); } },
    }));
    if (item.duree === 0) droite.push(boutonFermer(item));
  } else if (item.type === 'evenement') {
    if (item.heure) droite.push(el('span', { className: 'ile__heure', text: item.heure }));
    if (item.action) {
      droite.push(el('button', {
        type: 'button',
        className: 'ile__btn ile__btn--bleu',
        text: item.action.libelle,
        on: { click: () => { const rappel = item.action.onClick; item.ferme = true; avancer(false, true); rappel(); } },
      }));
    }
  } else if (item.type !== 'chargement') {
    droite.push(boutonFermer(item));
  }

  return el('div', { className: 'ile__contenu', style: { width: `${largeur}px` } }, [icone, textes, ...droite]);
}

function classeBoutonConfirmation(role) {
  if (role === 'destructive' || role === 'destructive-text') return 'ile__btn ile__btn--rouge';
  if (role === 'default' || role === 'system-bold' || role === 'system') return 'ile__btn ile__btn--bleu';
  return 'ile__btn';
}

function construireConfirmation(item) {
  const titreId = `ile-conf-titre-${++compteur}`;
  item.titreId = titreId;
  const boutons = item.boutons.map((cfg) => {
    const node = el('button', {
      type: 'button',
      className: classeBoutonConfirmation(cfg.role),
      text: cfg.libelle ?? '',
      attrs: cfg.ariaLabel ? { 'aria-label': cfg.ariaLabel } : {},
    });
    node.addEventListener('click', () => { void item.declencher(cfg, node); });
    return node;
  });
  const messageNoeuds = noeuds(item.message);
  const menu = item.menu
    ? el('div', { className: 'ile__menu' }, item.menu.map((action) => {
      const bouton = el('button', {
        type: 'button',
        className: `ile__menu-item${action.danger ? ' ile__menu-item--danger' : ''}`,
      }, [
        action.icone ? el('span', { className: 'ile__menu-ic', attrs: { 'aria-hidden': 'true' } }, [action.icone]) : null,
        el('span', { text: action.libelle ?? '' }),
      ]);
      bouton.addEventListener('click', () => action.onClick?.());
      return bouton;
    }))
    : null;
  const empiler = item.empile || item.boutons.length > 2;
  return el('div', { className: 'ile__contenu ile__contenu--confirmation', style: { width: `${VARIANTES.confirmation.largeur}px` } }, [
    creerIconeAlerte(item.icone, 44),
    el('h2', { className: 'ile__conf-titre', attrs: { id: titreId } }, noeuds(item.titre)),
    item.sousTitre ? el('p', { className: 'ile__conf-message', text: item.sousTitre }) : null,
    messageNoeuds.length > 0 ? el('p', { className: 'ile__conf-message' }, messageNoeuds) : null,
    menu,
    boutons.length > 0 ? el('div', { className: `ile__conf-actions${empiler ? ' ile__conf-actions--pile' : ''}` }, boutons) : null,
  ]);
}

function construire(item) {
  return item.type === 'confirmation' ? construireConfirmation(item) : construireLigne(item);
}

function appliquerAria(item) {
  ile.removeAttribute('aria-modal');
  ile.removeAttribute('aria-labelledby');
  if (item.type === 'confirmation') {
    ile.setAttribute('role', 'alertdialog');
    ile.setAttribute('aria-modal', 'true');
    ile.setAttribute('aria-labelledby', item.titreId);
    ile.removeAttribute('aria-live');
    return;
  }
  ile.setAttribute('role', item.role);
  ile.setAttribute('aria-live', item.role === 'alert' ? 'assertive' : 'polite');
}

function appliquerTaille(item, contenu) {
  const v = VARIANTES[item.type];
  let hauteur = v.hauteur;
  if (item.type === 'erreur' && item.detail) hauteur = 64;
  if (item.type === 'confirmation') hauteur = Math.max(150, Math.ceil(contenu.offsetHeight));
  ile.style.width = `${v.largeur}px`;
  ile.style.height = `${hauteur}px`;
  ile.style.borderRadius = item.type === 'confirmation' ? '30px' : `${hauteur / 2}px`;
  ile.classList.toggle('ile--confirmation', item.type === 'confirmation');
  plus.style.left = `${v.largeur / 2 + 8}px`;
}

function majPlus() {
  if (!plus) return;
  const nombre = file.filter((it) => !it.ferme).length;
  plus.textContent = `+${nombre}`;
  plus.hidden = nombre === 0 || !actif || fermeture;
}

function majVoile() {
  voile?.classList.toggle('is-visible', Boolean(actif && !fermeture && actif.item.type === 'confirmation'));
}

function apresAffichage(item) {
  if (item.type !== 'confirmation') return;
  item.focusAvant = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const annuler = ile.querySelector('.ile__conf-actions .ile__btn:not(.ile__btn--rouge):not(.ile__btn--bleu)');
  (annuler ?? ile.querySelector('button'))?.focus({ preventScroll: true });
}

function restaurerFocus(item) {
  if (item.type !== 'confirmation') return;
  if (item.restaurerFocus) { item.restaurerFocus(); return; }
  if (item.focusAvant?.isConnected) item.focusAvant.focus({ preventScroll: true });
}

function arreterMinuteur() {
  if (minuteur) window.clearTimeout(minuteur);
  minuteur = 0;
}

function presenter(item) {
  monter();
  arreterMinuteur();
  if (minuteurSortie) window.clearTimeout(minuteurSortie);
  minuteurSortie = 0;
  fermeture = false;
  item.afficheLe = Date.now();
  const contenu = construire(item);
  contenu.classList.add('is-cache');
  ile.classList.remove('is-sortie');
  ile.classList.add('is-ferme');
  ile.replaceChildren(contenu);
  appliquerAria(item);
  void ile.offsetWidth;
  appliquerTaille(item, contenu);
  ile.classList.remove('is-ferme');
  actif = { item, contenu, enEchange: false };
  window.setTimeout(() => contenu.classList.remove('is-cache'), mouvementReduit() ? 0 : APPARITION_TEXTE);
  majVoile();
  majPlus();
  apresAffichage(item);
  programmer();
}

/** Remplace le contenu dans l'île déjà ouverte (pas de fermeture entre deux messages). */
function echanger(item) {
  arreterMinuteur();
  actif.contenu?.classList.add('is-cache');
  actif = { item, contenu: null, enEchange: true };
  window.setTimeout(() => {
    item.afficheLe = Date.now();
    const contenu = construire(item);
    contenu.classList.add('is-cache');
    ile.replaceChildren(contenu);
    appliquerAria(item);
    appliquerTaille(item, contenu);
    actif = { item, contenu, enEchange: false };
    void contenu.offsetWidth;
    contenu.classList.remove('is-cache');
    majVoile();
    majPlus();
    apresAffichage(item);
    programmer();
  }, mouvementReduit() ? 0 : ECHANGE);
}

function prochain() {
  const maintenant = Date.now();
  file = file.filter((it) => !it.ferme
    && !(['info', 'succes'].includes(it.type) && maintenant - it.creeLe > PERIME_APRES)
    && !(it.quand && !it.quand()));
  if (file.length === 0) return null;
  const iConfirmation = file.findIndex((it) => it.type === 'confirmation');
  return file.splice(iConfirmation >= 0 ? iConfirmation : 0, 1)[0];
}

/**
 * Passe au message suivant, ou referme l'île s'il n'y en a pas.
 * @param {boolean} remettre remet le message actuel (persistant) en fin de file
 * @param {boolean} sansOnFermer n'appelle pas onFermer (une action a été choisie)
 */
function avancer(remettre = false, sansOnFermer = false) {
  if (!actif || actif.enEchange || fermeture) return;
  arreterMinuteur();
  const courant = actif.item;
  if (remettre && !courant.ferme) {
    file.push(courant);
  } else {
    courant.ferme = true;
    if (!sansOnFermer) courant.onFermer?.();
  }
  restaurerFocus(courant);
  const suivant = prochain();
  if (suivant) {
    echanger(suivant);
    return;
  }
  refermer();
}

function refermer() {
  fermeture = true;
  actif?.contenu?.classList.add('is-cache');
  majVoile();
  majPlus();
  const fin = () => {
    ile.classList.remove('is-sortie');
    ile.replaceChildren();
    actif = null;
    fermeture = false;
    survol = false;
    ile.classList.remove('is-survol');
    majPlus();
    const tardif = prochain();
    if (tardif) presenter(tardif);
  };
  if (mouvementReduit()) {
    ile.classList.add('is-ferme');
    fin();
    return;
  }
  minuteurSortie = window.setTimeout(() => {
    ile.classList.add('is-sortie', 'is-ferme');
    minuteurSortie = window.setTimeout(() => { minuteurSortie = 0; fin(); }, SORTIE);
  }, SORTIE_TEXTE);
}

/** Programme la fin du message affiché (raccourcie quand d'autres attendent). */
function programmer() {
  arreterMinuteur();
  if (!actif || actif.enEchange || fermeture) return;
  const item = actif.item;
  majPlus();
  if (item.type === 'confirmation') return;
  const enAttente = file.filter((it) => !it.ferme);
  if (item.duree <= 0) {
    // Persistant (chargement, hors ligne…) : cède la place aux messages courts puis revient.
    if (enAttente.some((it) => it.duree > 0 || it.type === 'confirmation')) {
      minuteur = window.setTimeout(() => avancer(true), Math.max(0, CEDE_PLACE - (Date.now() - item.afficheLe)));
    }
    return;
  }
  if (survol) return;
  const ecoule = Date.now() - item.afficheLe;
  let reste = item.duree - ecoule;
  if (enAttente.length > 0) {
    const cible = item.type === 'action' ? DUREE_EN_FILE_ACTION : DUREE_EN_FILE;
    reste = Math.max(MIN_VISIBLE - ecoule, Math.min(item.duree, cible) - ecoule);
  }
  minuteur = window.setTimeout(() => avancer(false), Math.max(0, reste));
}

function memeMessage(a, b) {
  return Boolean(a && b) && a.type === b.type && a.titre === b.titre && a.detail === b.detail && a.type !== 'confirmation';
}

function ajouter(item) {
  const fermerCe = () => {
    if (item.ferme) return;
    item.ferme = true;
    if (actif?.item === item && !actif.enEchange) avancer(false, true);
    else {
      file = file.filter((it) => it !== item);
      majPlus();
    }
  };

  if (!actif && !fermeture) {
    presenter(item);
    return fermerCe;
  }
  if (item.quand && !item.quand()) return () => {};
  if (actif && memeMessage(actif.item, item)) {
    if (actif.item.duree > 0) {
      actif.item.afficheLe = Date.now();
      programmer();
    }
    return () => {};
  }
  if (file.some((it) => !it.ferme && memeMessage(it, item))) return () => {};

  if (item.type === 'confirmation') {
    // Une confirmation passe devant tout : les informations et succès en attente sont abandonnés.
    file = file.filter((it) => !['info', 'succes'].includes(it.type));
    const iDerniereConf = file.map((it) => it.type).lastIndexOf('confirmation');
    file.splice(iDerniereConf + 1, 0, item);
    if (actif && !actif.enEchange && !fermeture && actif.item.type !== 'confirmation') {
      avancer(actif.item.duree <= 0);
    }
    majPlus();
    return fermerCe;
  }
  file.push(item);
  programmer();
  return fermerCe;
}

/** Remplace un message (affiché ou en attente) par un autre, dans la même capsule. */
function remplacer(ancien, nouveau) {
  ancien.ferme = true;
  if (actif?.item === ancien && !actif.enEchange && !fermeture) {
    echanger(nouveau);
    return;
  }
  const i = file.indexOf(ancien);
  if (i >= 0) file.splice(i, 1, nouveau);
  else ajouter(nouveau);
}

/**
 * Affiche un message dans l'île.
 * @param {{type?:'info'|'succes'|'erreur'|'action'|'chargement'|'evenement', titre:string, detail?:string,
 *   duree?:number, ton?:'info'|'succes'|'erreur'|'neutre', action?:{libelle:string,onClick:Function},
 *   tournee?:{code:string,couleur:string}, heure?:string, important?:boolean,
 *   onTap?:Function, onFermer?:Function, quand?:Function}} options
 * @returns {Function} ferme ce message (affiché ou en attente)
 */
export function notifierIle(options = {}) {
  return ajouter(creerItem(options));
}

/**
 * Confirmation dans l'île (même contrat que ouvrirAlerte sans corps).
 * boutons : [{ libelle, role: 'cancel'|'default'|'destructive'|..., onClick({ fermer, bouton }) }]
 * onClick qui renvoie false = l'île reste ouverte.
 * @returns {{ fermer: () => void }}
 */
export function confirmerIle({ icone = 'warning', titre, message = null, sousTitre = '', menu = null, empile = false, boutons = [], onFermer = null, restaurerFocus: rendreFocus = null } = {}) {
  const item = creerItem({ type: 'confirmation', icone, titre, message, sousTitre, menu, empile, boutons, restaurerFocus: rendreFocus });
  let fini = false;
  const fermerConf = () => {
    if (fini) return;
    fini = true;
    onFermer?.();
    if (actif?.item === item && !actif.enEchange) {
      item.ferme = true;
      avancer(false, true);
    } else {
      item.ferme = true;
      file = file.filter((it) => it !== item);
      majPlus();
    }
  };
  item.declencher = async (cfg, node) => {
    if (fini) return;
    let fermeManuellement = false;
    const fermerWrap = () => { fermeManuellement = true; fermerConf(); };
    const resultat = await cfg?.onClick?.({ fermer: fermerWrap, bouton: node ?? null });
    if (resultat !== false && !fermeManuellement && !fini) fermerConf();
  };
  item.annuler = () => {
    const cfgAnnuler = boutons.find((b) => b.role === 'cancel');
    if (cfgAnnuler) void item.declencher(cfgAnnuler, null);
    else fermerConf();
  };
  ajouter(item);
  return { fermer: () => fermerConf() };
}

/** Version promesse, pour remplacer confirmDialog() : résout true si l'on confirme. */
export function confirmerIleBooleen({ titre, message, libelleConfirmer = 'Confirmer', libelleAnnuler = 'Annuler', danger = false }) {
  return new Promise((resolve) => {
    let reponse = false;
    confirmerIle({
      icone: danger ? 'warning' : 'info',
      titre,
      message,
      boutons: [
        { libelle: libelleAnnuler, role: 'cancel', onClick: () => { reponse = false; } },
        { libelle: libelleConfirmer, role: danger ? 'destructive' : 'default', onClick: () => { reponse = true; } },
      ],
      onFermer: () => resolve(reponse),
    });
  });
}

/**
 * Menu d'actions dans l'île (menus « ⋯ ») : icône, titre, sous-titre, une pilule par action, puis Annuler.
 * actions : [{ libelle, icone?: Node, danger?: boolean, onClick }]
 * @returns {{ fermer: () => void }}
 */
export function menuIle({ icone = 'pencil', titre, sousTitre = '', actions = [], libelleAnnuler = 'Annuler' } = {}) {
  let api = null;
  const menu = actions.filter(Boolean).map((action) => ({
    libelle: action.libelle,
    icone: action.icone ?? null,
    danger: Boolean(action.danger),
    onClick: () => {
      api?.fermer();
      action.onClick?.();
    },
  }));
  api = confirmerIle({ icone, titre, sousTitre, menu, boutons: [{ libelle: libelleAnnuler, role: 'cancel' }] });
  return api;
}

/**
 * Chargement dans l'île : même contrat que afficherCapsuleActivite() (succes(), fermer()).
 * N'apparaît qu'après delaiMs (150 ms) ; reste au moins dureeMinMs (400 ms) une fois visible.
 */
export function activiteIle({ titre = 'Chargement…', detail = '', delaiMs = 150, dureeMinMs = 400 } = {}) {
  let item = null;
  let fermerItem = null;
  let annule = false;
  let fini = false;
  const minuteurApparition = window.setTimeout(() => {
    if (annule) return;
    item = creerItem({ type: 'chargement', titre, detail });
    fermerItem = ajouter(item);
  }, delaiMs);
  const attendreMinimum = async () => {
    if (!item) return;
    const ecoule = Date.now() - (item.afficheLe || Date.now());
    if (ecoule < dureeMinMs) await attente(dureeMinMs - ecoule);
  };
  return {
    async succes(texteSucces = 'Terminé', dureeSuccesMs = VARIANTES.succes.duree) {
      if (fini) return;
      fini = true;
      if (!item) {
        annule = true;
        window.clearTimeout(minuteurApparition);
        return;
      }
      await attendreMinimum();
      remplacer(item, creerItem({ type: 'succes', titre: texteSucces, duree: Math.max(VARIANTES.succes.duree, Number(dureeSuccesMs) || 0) }));
    },
    async erreur(texteErreur = 'Une erreur est survenue', detailErreur = '') {
      if (fini) return;
      fini = true;
      if (!item) {
        annule = true;
        window.clearTimeout(minuteurApparition);
        notifierIle({ type: 'erreur', titre: texteErreur, detail: detailErreur });
        return;
      }
      await attendreMinimum();
      remplacer(item, creerItem({ type: 'erreur', titre: texteErreur, detail: detailErreur }));
    },
    async fermer() {
      if (fini) return;
      fini = true;
      if (!item) {
        annule = true;
        window.clearTimeout(minuteurApparition);
        return;
      }
      await attendreMinimum();
      fermerItem?.();
    },
  };
}

/** Vide l'île et la file sans rien déclencher (déconnexion, sortie du mode bureau). */
export function viderIle() {
  arreterMinuteur();
  if (minuteurSortie) window.clearTimeout(minuteurSortie);
  minuteurSortie = 0;
  file = [];
  actif = null;
  fermeture = false;
  survol = false;
  if (ile) {
    ile.replaceChildren();
    ile.className = 'ile is-ferme';
  }
  voile?.classList.remove('is-visible');
  if (plus) plus.hidden = true;
}