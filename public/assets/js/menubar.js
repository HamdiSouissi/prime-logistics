// V1.3.3 — Barre de menus macOS du bureau (admin / dispatcher, ordinateur).
// Menus de gauche, raccourcis clavier et fenêtres d'aide.

import { el } from './ui/dom.js';
import { trapFocus } from './ui/focus-trap.js';
import { getApercu, getEntreprise } from './auth.js';
import { SCREENS, getState, setState } from './state.js';
import { openPlanning, changerSemaine, planningAutorise } from './planning-actions.js';
import { ouvrirTourneeLibre } from './screens/tournee-libre.js';
import { ouvrirHistorique } from './screens/historique.js';
import { publierPlanningActuel } from './screens/planning.js';
import { deconnexion } from './screens/settings.js';
import { exporterDonnees } from './screens/importreview.js';
import { reinitialiserFenetres } from './lg-windows.js';
import { estMouvementReduit } from './lg-animations.js';
import { getMapInstance } from './map.js';
import { VERSION_APPLI } from './version.js';

const DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 600px)';

const SVG_EPINGLE_APPLI = '<svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="#fff"><path d="M12 22s-7-6.3-7-12a7 7 0 0 1 14 0c0 5.7-7 12-7 12z"/></svg>';
const SVG_EPINGLE_APROPOS = '<svg aria-hidden="true" width="36" height="36" viewBox="0 0 24 24" fill="#fff"><path d="M12 22s-7-6.3-7-12a7 7 0 0 1 14 0c0 5.7-7 12-7 12z"/></svg>';

let nav = null;
let zoneGauche = null;
let zoneDroite = null;
let panneauOuvert = null; // { id, bouton, panneau, estMenuGauche, onFermer }
let dialogueOuvert = null; // { backdrop, cleanupFocus }
let derniersCompteurs = { points: null, tournees: null, problemes: null };
const entreesMenusGauche = []; // [{ id, wrap, bouton, panneau, def }]

export function estMac() {
  const plate = navigator.userAgentData?.platform || navigator.platform || '';
  return /mac/i.test(plate);
}

/** Formate un raccourci selon la plateforme (Mac vs Windows / Linux). */
export function texteRaccourci(spec) {
  if (!spec) return '';
  if (spec.pleinEcran) {
    return estMac() ? '⌃⌘F' : 'F11';
  }
  if (estMac()) {
    return `${spec.ctrl ? '⌃' : ''}${spec.alt ? '⌥' : ''}${spec.shift ? '⇧' : ''}⌘${spec.label}`;
  }
  const parts = [];
  if (spec.shift) parts.push('Maj');
  if (spec.alt) parts.push('Alt');
  parts.push('Ctrl');
  parts.push(spec.label);
  return parts.join('+');
}

export function estBarreVisible() {
  if (!nav || nav.hidden) return false;
  if (!document.body?.classList.contains('role-bureau')) return false;
  return Boolean(window.matchMedia?.(DESKTOP_QUERY)?.matches);
}

function modaleOuverte() {
  return Boolean(document.querySelector(
    '#dialog-root [role="dialog"], #dialog-root dialog[open], .lg-alert-backdrop, .lg-panel-backdrop, .pl-conflit-backdrop, .lg-edit-backdrop, .lg-install-backdrop, .vtq-voile, .pl-mb-dialog',
  ));
}

function versionAssets() {
  const ds = document.body?.dataset?.assetVersion;
  if (ds) return ds;
  const scripts = document.querySelectorAll('script[src*="?v="], link[href*="?v="]');
  for (const n of scripts) {
    const url = n.getAttribute('src') || n.getAttribute('href') || '';
    const m = /[?&]v=([^&]+)/.exec(url);
    if (m) return m[1];
  }
  return 'v133';
}

function fermerDialogue() {
  if (!dialogueOuvert) return;
  const { backdrop, cleanupFocus } = dialogueOuvert;
  dialogueOuvert = null;
  cleanupFocus?.();
  backdrop.remove();
}

function ouvrirDialogue({ largeurClasse, titreId, titreTexte, construireContenu, avecPied = true }) {
  fermerDialogue();
  fermerPanneauBarre();

  const btnFermer = el('button', {
    type: 'button',
    className: 'pl-mb-dialog__close',
    text: 'Fermer',
    on: { click: fermerDialogue },
  });

  const enfants = [];
  if (titreTexte) {
    enfants.push(el('h2', {
      className: 'pl-mb-dialog__titre',
      attrs: { id: titreId },
      text: titreTexte,
    }));
  }
  construireContenu(enfants, btnFermer);
  if (avecPied) {
    enfants.push(el('div', { className: 'pl-mb-dialog__pied' }, [btnFermer]));
  }

  const dialog = el('div', {
    className: `pl-mb-dialog pl-verre ${largeurClasse}`,
    attrs: {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titreId,
      tabindex: '-1',
    },
    on: {
      dialogclose: () => fermerDialogue(),
      click: (event) => event.stopPropagation(),
    },
  }, enfants);

  const backdrop = el('div', {
    className: 'pl-mb-dialog-backdrop',
    on: {
      click: () => fermerDialogue(),
    },
  }, [dialog]);

  const hote = document.getElementById('bureau-root') ?? document.body;
  hote.append(backdrop);
  const cleanupFocus = trapFocus(dialog);
  dialogueOuvert = { backdrop, cleanupFocus };
}

function ouvrirDialogueApropos() {
  ouvrirDialogue({
    largeurClasse: 'pl-mb-apropos',
    titreId: 'pl-mb-apropos-titre',
    titreTexte: null,
    avecPied: false,
    construireContenu(enfants, btnFermer) {
      const ic = el('div', { className: 'pl-mb-apropos__ic', attrs: { 'aria-hidden': 'true' } });
      ic.innerHTML = SVG_EPINGLE_APROPOS;
      enfants.push(
        ic,
        el('h2', {
          className: 'pl-mb-apropos__titre',
          attrs: { id: 'pl-mb-apropos-titre' },
          text: 'Prime Logistics',
        }),
        el('p', {
          className: 'pl-mb-apropos__ver',
          text: `Version ${VERSION_APPLI} (${versionAssets()})`,
        }),
        el('p', {
          className: 'pl-mb-apropos__credit',
          text: 'Développé par Prime Vision Solutions · 2026',
        }),
        btnFermer,
      );
    },
  });
}

function ouvrirDialogueNouveautes() {
  const puces = [
    'Barre de menus façon macOS avec raccourcis clavier.',
    'Suivi en direct, livraisons, échecs, trafic et météo visibles en permanence.',
    'Centre de notifications du bureau.',
  ];
  ouvrirDialogue({
    largeurClasse: 'pl-mb-nouv',
    titreId: 'pl-mb-nouv-titre',
    titreTexte: `Nouveautés de la version ${VERSION_APPLI}`,
    construireContenu(enfants) {
      const ul = el('ul', { className: 'pl-mb-nouv__liste' }, puces.map((texte) =>
        el('li', {}, [
          el('span', { text: '•', attrs: { 'aria-hidden': 'true' } }),
          el('span', { text: texte }),
        ]),
      ));
      enfants.push(ul);
    },
  });
}

function depotCoords() {
  const e = getEntreprise();
  const lat = Number(e?.depotLat);
  const lng = Number(e?.depotLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return [lat, lng];
}

function actionCentrerDepot() {
  const coords = depotCoords();
  const map = getMapInstance();
  if (!coords || !map) return;
  if (estMouvementReduit()) map.setView(coords, 13, { animate: false });
  else map.flyTo(coords, 13, { duration: 0.6 });
}

function pleinEcranDisponible() {
  return Boolean(document.fullscreenEnabled && document.documentElement?.requestFullscreen);
}

function actionPleinEcran() {
  if (!pleinEcranDisponible()) return;
  if (document.fullscreenElement) {
    void document.exitFullscreen?.().catch(() => {});
  } else {
    void document.documentElement.requestFullscreen?.().catch(() => {});
  }
}

function actionNouveauPoint() {
  const ouvrir = () => document.querySelector('#points-screen .pt-add-btn')?.click();
  if (getState().screen !== SCREENS.POINTS) {
    setState({ screen: SCREENS.POINTS });
    window.requestAnimationFrame(ouvrir);
  } else {
    ouvrir();
  }
}

function actionNouvelleTourneeType() {
  const ouvrir = () => document.querySelector('#tourtypes-screen .tt-new-btn')?.click();
  if (getState().screen !== SCREENS.TOURTYPES) {
    setState({ screen: SCREENS.TOURTYPES });
    window.requestAnimationFrame(ouvrir);
  } else {
    ouvrir();
  }
}

export function actionRechercherPoint() {
  const focusChamp = () => {
    const champ = document.getElementById('lg-points-search');
    if (champ instanceof HTMLInputElement) {
      champ.focus();
      champ.select();
    }
  };
  if (getState().screen !== SCREENS.POINTS) {
    setState({ screen: SCREENS.POINTS });
    window.requestAnimationFrame(focusChamp);
  } else {
    focusChamp();
  }
}

function actionAujourdhui() {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  setState({ planningDate: aujourdhui });
  openPlanning();
}

function actionChangerSemaine(delta) {
  if (getState().screen !== SCREENS.PLANNING) {
    openPlanning();
  }
  changerSemaine(delta);
}

function actionPublierPlanning() {
  if (getState().screen !== SCREENS.PLANNING) {
    openPlanning();
    window.requestAnimationFrame(() => publierPlanningActuel());
  } else {
    publierPlanningActuel();
  }
}

function fenetresBureau() {
  return [...document.querySelectorAll('#bureau-root > .win:not([hidden])')];
}

function fenetreActive() {
  return document.querySelector('#bureau-root > .win:not([hidden]):not(.lg-win-cache)');
}

function actionPastilleFenetre(type) {
  const win = fenetreActive();
  if (!win) return;
  win.querySelector(`.lg-tl__b--${type}`)?.click();
}

function mettreFenetreAuPremierPlan(win) {
  if (!win) return;
  if (win.classList.contains('lg-win-cache')) {
    const iconeDock = document.querySelector('#lg-dock .di[aria-current="page"]');
    if (iconeDock instanceof HTMLElement) {
      iconeDock.click();
      return;
    }
    win.classList.remove('lg-win-cache');
    win.removeAttribute('aria-hidden');
  }
}

export function actionSuiviEnDirect(detailId = null) {
  setState({ screen: SCREENS.EN_DIRECT, enDirectDetailId: detailId });
}

// Branché sur les données live au lot 5.
let fournisseurLive = () => null;

export function enregistrerFournisseurLive(fn) {
  fournisseurLive = typeof fn === 'function' ? fn : () => null;
}

export function actionCentrerRetards() {
  const map = getMapInstance();
  const data = fournisseurLive();
  if (!map || !data?.lignes) return;
  const coords = data.lignes
    .filter((l) => l.enCours && l.enRetard && l.position && Number.isFinite(l.position.lat) && Number.isFinite(l.position.lng))
    .map((l) => [l.position.lat, l.position.lng]);
  if (coords.length === 0) return;
  map.fitBounds(coords, {
    padding: [80, 80],
    maxZoom: 14,
    animate: !estMouvementReduit(),
  });
}

function itemsMenuAppli() {
  return [
    { libelle: 'À propos de Prime Logistics', action: ouvrirDialogueApropos },
    { sep: true },
    {
      libelle: 'Réglages…',
      spec: { label: ',', key: ',', code: 'Comma' },
      action: () => setState({ screen: SCREENS.SETTINGS }),
    },
    { sep: true },
    {
      libelle: 'Se déconnecter',
      spec: { label: 'Q', key: 'q', shift: true },
      action: () => void deconnexion(),
    },
  ];
}

function itemsMenuFichier() {
  const okPlan = planningAutorise();
  const items = [];
  if (okPlan) {
    items.push(
      {
        libelle: 'Nouvelle tournée libre',
        spec: { label: 'N', key: 'n' },
        action: () => ouvrirTourneeLibre(),
      },
      {
        libelle: 'Nouveau point',
        spec: { label: 'N', key: 'n', shift: true },
        action: actionNouveauPoint,
      },
      { sep: true },
      {
        libelle: 'Importer Excel / CSV…',
        spec: { label: 'I', key: 'i' },
        action: () => setState({ screen: SCREENS.IMPORTREVIEW }),
      },
      {
        libelle: 'Exporter les points…',
        action: () => void exporterDonnees('xlsx'),
      },
      {
        libelle: 'Exporter le planning…',
        disabled: true,
      },
      { sep: true },
    );
  }
  items.push({
    libelle: 'Imprimer la feuille de route…',
    spec: { label: 'P', key: 'p' },
    disabled: true,
  });
  return items;
}

function itemsMenuPlanning() {
  if (!planningAutorise()) return [];
  const nbProb = Number(derniersCompteurs?.problemes || 0);
  const libProb = nbProb > 0 ? `Régler les problèmes (${nbProb})` : 'Régler les problèmes';
  return [
    {
      libelle: 'Aujourd’hui',
      spec: { label: 'T', key: 't' },
      action: actionAujourdhui,
    },
    {
      libelle: 'Semaine précédente',
      spec: { label: '←', key: 'ArrowLeft' },
      action: () => actionChangerSemaine(-1),
    },
    {
      libelle: 'Semaine suivante',
      spec: { label: '→', key: 'ArrowRight' },
      action: () => actionChangerSemaine(1),
    },
    { sep: true },
    {
      libelle: 'Répartir automatiquement…',
      spec: { label: 'R', key: 'r', alt: true },
      action: () => setState({ screen: SCREENS.REPARTITION }),
    },
    {
      libelle: libProb,
      disabled: nbProb <= 0,
      action: () => setState({ screen: SCREENS.PROBLEMES, problemesOrigine: SCREENS.PLANNING }),
    },
    { sep: true },
    {
      libelle: 'Publier le planning',
      spec: { label: 'P', key: 'p', shift: true },
      action: actionPublierPlanning,
    },
  ];
}

function itemsMenuTournees() {
  const okPlan = planningAutorise();
  const items = [];
  if (okPlan) {
    items.push(
      {
        libelle: 'Tournées types',
        spec: { label: '3', key: '3', code: 'Digit3' },
        action: () => setState({ screen: SCREENS.TOURTYPES }),
      },
      {
        libelle: 'Nouvelle tournée type…',
        action: actionNouvelleTourneeType,
      },
      {
        libelle: 'Tournées libres',
        disabled: true,
      },
      { sep: true },
    );
  }
  items.push({
    libelle: 'Historique',
    spec: { label: 'Y', key: 'y' },
    action: () => ouvrirHistorique(),
  });
  return items;
}

function itemsMenuPoints() {
  if (!planningAutorise()) return [];
  return [
    {
      libelle: 'Tous les points',
      spec: { label: '4', key: '4', code: 'Digit4' },
      action: () => setState({ screen: SCREENS.POINTS }),
    },
    {
      libelle: 'Ajouter un point…',
      action: actionNouveauPoint,
    },
    { sep: true },
    {
      libelle: 'Rechercher…',
      spec: { label: 'K', key: 'k' },
      action: actionRechercherPoint,
    },
  ];
}

function itemsMenuAffichage() {
  const enPleinEcran = Boolean(document.fullscreenElement);
  return [
    { libelle: 'Plan', coche: true, disabled: true },
    { libelle: 'Trafic', disabled: true },
    { sep: true },
    { libelle: 'Afficher tous les points', coche: true, disabled: true },
    { libelle: 'Afficher les tracés des tournées', coche: true, disabled: true },
    {
      libelle: 'Centrer sur le dépôt',
      spec: { label: '0', key: '0', code: 'Digit0' },
      disabled: !depotCoords() || !getMapInstance(),
      action: actionCentrerDepot,
    },
    { sep: true },
    {
      libelle: enPleinEcran ? 'Quitter le plein écran' : 'Plein écran',
      spec: { pleinEcran: true },
      disabled: !pleinEcranDisponible(),
      action: actionPleinEcran,
    },
  ];
}

function itemsMenuFenetre() {
  const active = fenetreActive();
  const wins = fenetresBureau();
  const items = [
    {
      libelle: 'Réduire',
      spec: { label: 'M', key: 'm' },
      disabled: !active,
      action: () => actionPastilleFenetre('reduire'),
    },
    {
      libelle: 'Agrandir',
      disabled: !active,
      action: () => actionPastilleFenetre('agrandir'),
    },
    {
      libelle: 'Remettre les fenêtres à leur place',
      action: () => reinitialiserFenetres(),
    },
    { sep: true },
  ];
  if (wins.length === 0) {
    items.push({ libelle: 'Aucune fenêtre', disabled: true });
  } else {
    for (const win of wins) {
      items.push({
        libelle: win.getAttribute('aria-label') || 'Fenêtre',
        coche: win === active,
        action: () => mettreFenetreAuPremierPlan(win),
      });
    }
  }
  return items;
}

function itemsMenuAide() {
  return [
    {
      libelle: 'Raccourcis clavier',
      spec: { label: '/', key: '/', code: 'Slash' },
      action: ouvrirDialogueRaccourcis,
    },
    { libelle: 'Guide de démarrage', disabled: true },
    {
      libelle: 'Nouveautés de la version',
      action: ouvrirDialogueNouveautes,
    },
    { sep: true },
    { libelle: 'Contacter le support', disabled: true },
  ];
}

const MENUS_GAUCHE = [
  { id: 'appli', titre: 'Prime Logistics', gras: true, items: itemsMenuAppli },
  { id: 'fichier', titre: 'Fichier', items: itemsMenuFichier },
  { id: 'planning', titre: 'Planning', items: itemsMenuPlanning },
  { id: 'tournees', titre: 'Tournées', items: itemsMenuTournees },
  { id: 'points', titre: 'Points', items: itemsMenuPoints },
  { id: 'affichage', titre: 'Affichage', items: itemsMenuAffichage },
  { id: 'fenetre', titre: 'Fenêtre', items: itemsMenuFenetre },
  { id: 'aide', titre: 'Aide', items: itemsMenuAide },
];

function ouvrirDialogueRaccourcis() {
  const groupesMenus = MENUS_GAUCHE.filter((m) => m.id !== 'fenetre');
  ouvrirDialogue({
    largeurClasse: 'pl-mb-rac',
    titreId: 'pl-mb-rac-titre',
    titreTexte: 'Raccourcis clavier',
    construireContenu(enfants) {
      const corps = el('div', { className: 'pl-mb-rac__corps' });
      for (const m of groupesMenus) {
        const actifs = m.items().filter((it) => !it.sep && !it.disabled && it.spec);
        if (actifs.length === 0) continue;
        corps.append(el('div', { className: 'pl-mb-rac__groupe' }, [
          el('h3', { className: 'pl-mb-rac__cat', text: m.titre }),
          ...actifs.map((it) => el('div', { className: 'pl-mb-rac__ligne' }, [
            el('span', { text: it.libelle }),
            el('span', { className: 'pl-mb-rac__touche', text: texteRaccourci(it.spec) }),
          ])),
        ]));
      }
      corps.append(el('div', { className: 'pl-mb-rac__groupe' }, [
        el('h3', { className: 'pl-mb-rac__cat', text: 'Barre' }),
        el('div', { className: 'pl-mb-rac__ligne' }, [
          el('span', { text: 'Rechercher' }),
          el('span', { className: 'pl-mb-rac__touche', text: texteRaccourci({ label: 'K' }) }),
        ]),
        el('div', { className: 'pl-mb-rac__ligne' }, [
          el('span', { text: 'Ouvrir le Suivi en direct' }),
          el('span', { className: 'pl-mb-rac__touche', text: texteRaccourci({ label: '2' }) }),
        ]),
        el('div', { className: 'pl-mb-rac__ligne' }, [
          el('span', { text: 'Centrer la carte sur les retards' }),
          el('span', { className: 'pl-mb-rac__touche', text: texteRaccourci({ label: 'R', shift: true }) }),
        ]),
      ]));
      enfants.push(corps);
    },
  });
}

/** Recale un panneau s'il dépasse à droite de l'écran (marge 8 px). */
export function calerPanneauDansEcran(panneau) {
  if (!panneau || panneau.hidden) return;
  panneau.style.transform = '';
  const rect = panneau.getBoundingClientRect();
  const maxDroite = window.innerWidth - 8;
  if (rect.right > maxDroite) {
    panneau.style.transform = `translateX(${Math.round(maxDroite - rect.right)}px)`;
  }
  const rectApres = panneau.getBoundingClientRect();
  if (rectApres.left < 8) {
    const decalageActuel = Number.parseFloat(panneau.style.transform.replace(/[^-\d.]/g, '')) || 0;
    panneau.style.transform = `translateX(${Math.round(decalageActuel + (8 - rectApres.left))}px)`;
  }
}

export function fermerPanneauBarre({ rendreFocus = false } = {}) {
  if (!panneauOuvert) return;
  const { bouton, panneau, onFermer } = panneauOuvert;
  panneauOuvert = null;
  bouton.classList.remove('is-open');
  bouton.setAttribute('aria-expanded', 'false');
  panneau.hidden = true;
  panneau.style.transform = '';
  onFermer?.();
  if (rendreFocus && bouton.isConnected) {
    bouton.focus({ preventScroll: true });
  }
}

function itemsActifsMenu(panneau) {
  return [...panneau.querySelectorAll('.pl-menu__item:not([aria-disabled="true"])')];
}

export function construireContenuMenu(panneau, items) {
  panneau.replaceChildren();
  for (const item of items) {
    if (item.sep) {
      panneau.append(el('div', { className: 'pl-menu__sep', attrs: { role: 'separator' } }));
      continue;
    }
    if (item.enTete) {
      panneau.append(el('div', { className: 'pl-menu__entete' }, item.enTete));
      continue;
    }
    const disabled = Boolean(item.disabled);
    const raccourci = item.raccourci ?? (item.spec ? texteRaccourci(item.spec) : '');
    const btn = el('button', {
      type: 'button',
      className: 'pl-mi pl-menu__item',
      attrs: {
        role: 'menuitem',
        ...(disabled ? { 'aria-disabled': 'true' } : {}),
      },
      on: {
        click: (event) => {
          event.stopPropagation();
          if (disabled) return;
          fermerPanneauBarre();
          item.action?.();
        },
      },
    }, [
      el('span', { className: 'pl-menu__coche', text: item.coche ? '✓' : '' }),
      el('span', { className: 'pl-menu__libelle', text: item.libelle ?? '' }),
      el('span', { className: 'pl-menu__raccourci', text: raccourci }),
    ]);
    panneau.append(btn);
  }
}

export function ouvrirPanneauBarre({ id, bouton, panneau, estMenuGauche = false, onOuvrir = null, onFermer = null, focusPremier = false }) {
  if (panneauOuvert?.id === id) {
    fermerPanneauBarre();
    return;
  }
  fermerPanneauBarre();
  onOuvrir?.(panneau);
  panneau.hidden = false;
  bouton.classList.add('is-open');
  bouton.setAttribute('aria-expanded', 'true');
  panneauOuvert = { id, bouton, panneau, estMenuGauche, onFermer };
  calerPanneauDansEcran(panneau);
  if (focusPremier) {
    itemsActifsMenu(panneau)[0]?.focus({ preventScroll: true });
  }
}

function ouvrirMenuGauche(entree, { focusPremier = false } = {}) {
  ouvrirPanneauBarre({
    id: `menu:${entree.id}`,
    bouton: entree.bouton,
    panneau: entree.panneau,
    estMenuGauche: true,
    onOuvrir: (p) => construireContenuMenu(p, entree.def.items()),
    focusPremier,
  });
}

function ouvrirMenuGaucheVoisin(delta) {
  if (!panneauOuvert?.estMenuGauche || entreesMenusGauche.length === 0) return;
  const idx = entreesMenusGauche.findIndex((e) => `menu:${e.id}` === panneauOuvert.id);
  if (idx < 0) return;
  for (let pas = 1; pas <= entreesMenusGauche.length; pas += 1) {
    const prochain = entreesMenusGauche[(idx + delta * pas + entreesMenusGauche.length) % entreesMenusGauche.length];
    if (!prochain.wrap.hidden) {
      ouvrirMenuGauche(prochain, { focusPremier: true });
      return;
    }
  }
}

export function gererClavierMenu(event, panneau, { avecMenusVoisins = false } = {}) {
  const actifs = itemsActifsMenu(panneau);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (actifs.length === 0) return;
    const i = actifs.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const cible = i < 0 ? (step > 0 ? 0 : actifs.length - 1) : (i + step + actifs.length) % actifs.length;
    actifs[cible]?.focus({ preventScroll: true });
    return;
  }
  if (avecMenusVoisins && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
    event.preventDefault();
    ouvrirMenuGaucheVoisin(event.key === 'ArrowRight' ? 1 : -1);
    return;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    const courant = document.activeElement;
    if (courant instanceof HTMLElement && panneau.contains(courant) && courant.classList.contains('pl-menu__item')) {
      event.preventDefault();
      courant.click();
    }
  }
}

function construireMenusGauche() {
  entreesMenusGauche.length = 0;
  zoneGauche.replaceChildren();
  for (const def of MENUS_GAUCHE) {
    const iconeAppli = def.gras ? el('span', { className: 'pl-mb-app-ic', attrs: { 'aria-hidden': 'true' } }) : null;
    if (iconeAppli) iconeAppli.innerHTML = SVG_EPINGLE_APPLI;
    const bouton = el('button', {
      type: 'button',
      className: `pl-mi pl-mb-titre${def.gras ? ' pl-mb-titre--appli' : ''}`,
      attrs: {
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
      },
      on: {
        click: (event) => {
          event.stopPropagation();
          if (panneauOuvert?.id === `menu:${def.id}`) fermerPanneauBarre();
          else ouvrirMenuGauche(entree);
        },
        mouseenter: () => {
          if (panneauOuvert?.estMenuGauche && panneauOuvert.id !== `menu:${def.id}`) {
            ouvrirMenuGauche(entree);
          }
        },
        keydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
            event.preventDefault();
            ouvrirMenuGauche(entree, { focusPremier: true });
          } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            if (panneauOuvert?.estMenuGauche) {
              event.preventDefault();
              ouvrirMenuGaucheVoisin(event.key === 'ArrowRight' ? 1 : -1);
            }
          }
        },
      },
    }, [iconeAppli, document.createTextNode(def.titre)]);

    const panneau = el('div', {
      className: 'pl-menu pl-verre',
      attrs: {
        role: 'menu',
        'aria-label': def.titre,
        hidden: 'hidden',
      },
      on: {
        keydown: (event) => gererClavierMenu(event, panneau, { avecMenusVoisins: true }),
      },
    });

    const wrap = el('div', { className: 'pl-mb-wrap' }, [bouton, panneau]);
    const entree = { id: def.id, wrap, bouton, panneau, def };
    entreesMenusGauche.push(entree);
    zoneGauche.append(wrap);
  }
}

function correspondRaccourci(event, spec) {
  const mac = estMac();
  if (spec.pleinEcran) {
    if (mac) {
      return event.ctrlKey && event.metaKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f';
    }
    return event.key === 'F11' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
  }
  const modPrincipal = mac ? (event.metaKey && !event.ctrlKey) : (event.ctrlKey && !event.metaKey);
  if (!modPrincipal) return false;
  if (Boolean(event.shiftKey) !== Boolean(spec.shift)) return false;
  if (Boolean(event.altKey) !== Boolean(spec.alt)) return false;
  if (spec.code && event.code === spec.code) return true;
  if (spec.key.length === 1) return event.key.toLowerCase() === spec.key;
  return event.key === spec.key;
}

function gererRaccourcis(event) {
  if (!estBarreVisible()) return;
  if (modaleOuverte()) return;

  if (event.key === 'Escape') {
    if (panneauOuvert) {
      event.preventDefault();
      event.stopPropagation();
      fermerPanneauBarre({ rendreFocus: true });
    }
    return;
  }

  const actif = document.activeElement;
  const dansChamp = actif instanceof HTMLElement
    && (actif.matches('input, textarea, select') || actif.isContentEditable || Boolean(actif.closest('[contenteditable="true"], [contenteditable=""]')));
  if (dansChamp) {
    if (correspondRaccourci(event, { label: 'K', key: 'k' })) {
      event.preventDefault();
      fermerPanneauBarre();
      actionRechercherPoint();
    }
    return;
  }

  if (correspondRaccourci(event, { label: '2', key: '2', code: 'Digit2' })) {
    event.preventDefault();
    fermerPanneauBarre();
    actionSuiviEnDirect();
    return;
  }
  if (correspondRaccourci(event, { label: 'R', key: 'r', shift: true })) {
    event.preventDefault();
    fermerPanneauBarre();
    actionCentrerRetards();
    return;
  }

  for (const entree of entreesMenusGauche) {
    if (entree.wrap.hidden) continue;
    for (const item of entree.def.items()) {
      if (item.sep || item.disabled || !item.spec) continue;
      if (correspondRaccourci(event, item.spec)) {
        event.preventDefault();
        fermerPanneauBarre();
        item.action?.();
        return;
      }
    }
  }
}

/** Crée et monte la barre de menus en premier enfant de #bureau-root. */
export function initBarreMenus() {
  const bureauRoot = document.getElementById('bureau-root');
  if (!bureauRoot || document.getElementById('pl-menubar')) return;

  zoneGauche = el('div', { className: 'pl-mb-gauche', attrs: { role: 'menubar' } });
  zoneDroite = el('div', { className: 'pl-mb-droite' });
  nav = el('nav', {
    className: 'pl-menubar',
    attrs: {
      id: 'pl-menubar',
      'aria-label': 'Barre de menus',
      hidden: 'hidden',
    },
  }, [zoneGauche, zoneDroite]);

  construireMenusGauche();
  bureauRoot.prepend(nav);

  // Clic ailleurs (y compris sur la carte) : ferme le panneau ouvert.
  document.addEventListener('pointerdown', (event) => {
    if (!panneauOuvert) return;
    if (nav && event.target instanceof Node && nav.contains(event.target)) return;
    fermerPanneauBarre();
  }, true);

  document.addEventListener('keydown', gererRaccourcis);
}

/** Met à jour la visibilité et l'état de la barre de menus. */
export function majBarreMenus(state = null, compteurs = null) {
  if (compteurs) derniersCompteurs = compteurs;
  if (!nav) return;

  const okPlan = planningAutorise();
  for (const entree of entreesMenusGauche) {
    if (entree.id === 'planning' || entree.id === 'points') {
      entree.wrap.hidden = !okPlan;
    }
  }

  const bureau = Boolean(document.body?.classList.contains('role-bureau'));
  const apercu = getApercu() !== null;
  const afficher = bureau && !apercu;
  nav.hidden = !afficher;
  if (!afficher) {
    fermerPanneauBarre();
    fermerDialogue();
  }
}
