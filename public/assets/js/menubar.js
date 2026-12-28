// V1.3.3 — Barre de menus macOS du bureau (admin / dispatcher, ordinateur).
// Menus de gauche, raccourcis clavier et fenêtres d'aide.

import { el } from './ui/dom.js';
import { apiRequest } from './api.js';
import { trapFocus } from './ui/focus-trap.js';
import { getApercu, getEntreprise, getUtilisateur } from './auth.js';
import {
  derniereReussiteReseau,
  estEnLigne,
  forcerReconnexion,
  surConnectivite,
} from './connectivite.js';
import { nombreEnAttente } from './sync-queue.js';
import { SCREENS, getState, setState } from './state.js';
import { openPlanning, changerSemaine, planningAutorise } from './planning-actions.js';
import { reinitialiserFenetres } from './lg-windows.js';
import { estMouvementReduit } from './lg-animations.js';
import { autoriserMouvement, getMapInstance, setAffichageCarte, setTraficCarte } from './map.js';
import { VERSION_APPLI } from './version.js';
import { notifierIle, ileBureauActive } from './ui/ile-bureau.js';
import { couleurTournee } from './bureau-format.js';
import {
  abonnerLive,
  arreterLiveBarre,
  demarrerLiveBarre,
  formaterDateAria,
  formaterDateBarre,
  formaterIlYa,
  getDernierLive,
  nomCourtTournee,
  resumeLive,
} from './menubar-donnees.js';
import {
  alertesCoupees,
  alertesCoupeesJusqua,
  basculerAlertesCoupees,
  effacerToutesNotifs,
  enregistrerDepuisLive,
  initialesUtilisateur,
  lireNotifs,
  marquerNotifLue,
  marquerToutLu,
} from './menubar-notifs.js';
import { dateLocaleIso } from './ui/format.js';
import { activiteCourante, estOuvert, estSensCollecte, etatModule, libelleActivite, motUnite, titreUnite, uniteActivite } from './activite-config.js';

const DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 600px)';

// Icône officielle de l'application (barre de menus et « À propos »).
const iconeApplication = (taille) => el('img', { attrs: { src: 'assets/brand/prime-icon.svg', alt: '', width: String(taille), height: String(taille) } });
const SVG_ECHEC = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#B42318" stroke-width="2.2" stroke-linejoin="round"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/></svg>';
const SVG_TRAFIC = '<svg aria-hidden="true" width="9" height="15" viewBox="0 0 9 15"><rect x=".5" y=".5" width="8" height="14" rx="3" fill="#2c2c2e"/><circle cx="4.5" cy="4" r="1.6" fill="#FF3B30"/><circle cx="4.5" cy="7.5" r="1.6" fill="#FFB020"/><circle cx="4.5" cy="11" r="1.6" fill="#555"/></svg>';
const SVG_ANNEAU = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="rgba(0,0,0,.14)" stroke-width="2.4"/><circle class="pl-mb-anneau-ok" cx="8" cy="8" r="6" fill="none" stroke="#248A3D" stroke-width="2.4" stroke-dasharray="0 40" stroke-linecap="round" transform="rotate(-90 8 8)"/></svg>';
const METEO_PATHS = {
  pluie: '<path d="M7 15a4 4 0 1 1 1-7.9A5 5 0 0 1 18 9a3 3 0 0 1 0 6z"/><path d="M9 18l-1 2M13 18l-1 2M17 18l-1 2"/>',
  nuages: '<path d="M7 18a4.5 4.5 0 1 1 1.2-8.8A6 6 0 0 1 19.5 11 3.5 3.5 0 0 1 18 18z"/>',
  eclaircies: '<path d="M8 3v1.5M3.5 8H2M4.2 4.2l1 1M12.5 5.2l1-1"/><path d="M5.6 10.5A3.5 3.5 0 0 1 11.4 6"/><path d="M8 20a3.5 3.5 0 1 1 .9-6.9A4.5 4.5 0 0 1 17.5 14 3 3 0 0 1 17 20z"/>',
  soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  neige: '<path d="M7 15a4 4 0 1 1 1-7.9A5 5 0 0 1 18 9a3 3 0 0 1 0 6z"/><path d="M9 18.5h.01M13 18.5h.01M17 18.5h.01M11 21h.01M15 21h.01"/>',
  orage: '<path d="M7 15a4 4 0 1 1 1-7.9A5 5 0 0 1 18 9a3 3 0 0 1 0 6z"/><path d="M13 15l-2 3.5h3L12 22"/>',
  brouillard: '<path d="M4 9h16M3 13h18M5 17h14"/>',
};
const SVG_SYNCHRO_OK = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a4.5 4.5 0 1 1 1.2-8.8A6 6 0 0 1 19.5 11 3.5 3.5 0 0 1 18 18z" stroke="#1d1d1f"/><path d="M9.5 13.5l2 2 3.5-3.5" stroke="#248A3D"/></svg>';
const SVG_SYNCHRO_HL = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#B25E00" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a4.5 4.5 0 1 1 1.2-8.8A6 6 0 0 1 19.5 11 3.5 3.5 0 0 1 18 18z"/><path d="M4 4l16 16"/></svg>';
const SVG_CLOCHE = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="#1d1d1f"><path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6zM10 19a2 2 0 0 0 4 0z"/></svg>';
const SVG_LOUPE = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#1d1d1f" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.5-4.5"/></svg>';
const NOTIF_STYLES = {
  echec: {
    fond: 'linear-gradient(180deg,#FF6B6B,#B3141F)',
    svg: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10M17 7L7 17"/></svg>',
  },
  retard: {
    fond: 'linear-gradient(180deg,#FFD866,#F59E0B)',
    svg: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/></svg>',
  },
  terminee: {
    fond: 'linear-gradient(180deg,#5FDB7E,#1E9E43)',
    svg: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12.5l4 4 8-9"/></svg>',
  },
};

let nav = null;
let zoneGauche = null;
let zoneDroite = null;
let panneauOuvert = null; // { id, bouton, panneau, estMenuGauche, onFermer }
let dialogueOuvert = null; // { backdrop, cleanupFocus }
let derniersCompteurs = { points: null, tournees: null, problemes: null };
let dernierResume = resumeLive([]);
let dernierUnites = null;
let dernierRecuLe = 0;
let minuteurDirectMaj = 0;
let minuteurMeteo = 0;
let minuteurSynchro = 0;
let minuteurDateTimeout = 0;
let minuteurDateInterval = 0;
let minuteurNotifLu = 0;
let dernierFetchMeteo = 0;
let synchroEnCours = false;
let dernierUserIdNotif = null;
let premierChargementNotif = true;
let etatNotifs = { items: [], cles: [] };
let uiDroite = null;
const entreesMenusGauche = []; // [{ id, wrap, bouton, panneau, def }]
const CLE_AFFICHAGE_BUREAU = 'pl.bureau.affichage.v1';
let prefsAffichage = { trafic: false, points: true, traces: true };
let traficIndisponible = false;

function lirePrefsAffichage() {
  try {
    const brut = window.localStorage?.getItem(CLE_AFFICHAGE_BUREAU);
    if (!brut) return { trafic: false, points: true, traces: true };
    const obj = JSON.parse(brut);
    return {
      trafic: Boolean(obj?.trafic),
      points: obj?.points !== false,
      traces: obj?.traces !== false,
    };
  } catch {
    return { trafic: false, points: true, traces: true };
  }
}

function ecrirePrefsAffichage() {
  try {
    window.localStorage?.setItem(CLE_AFFICHAGE_BUREAU, JSON.stringify(prefsAffichage));
  } catch {
    // Stockage indisponible : on conserve l'état en mémoire.
  }
}

function gererTraficIndisponible() {
  if (traficIndisponible) return;
  traficIndisponible = true;
  prefsAffichage = { ...prefsAffichage, trafic: false };
  ecrirePrefsAffichage();
  setTraficCarte(false);
  if (panneauOuvert?.id === 'menu:affichage') {
    const entree = entreesMenusGauche.find((e) => e.id === 'affichage');
    if (entree) construireContenuMenu(entree.panneau, entree.def.items());
  }
  void import('./liquid-glass.js').then(({ notifierBureau }) => {
    notifierBureau('Trafic indisponible pour le moment', { ton: 'warning' });
  });
}

function activerTraficCarte(actif) {
  if (actif && traficIndisponible) return;
  prefsAffichage = { ...prefsAffichage, trafic: Boolean(actif) };
  ecrirePrefsAffichage();
  appliquerPrefsAffichageCarte();
}

function basculerOptionCarte(cle) {
  prefsAffichage = { ...prefsAffichage, [cle]: !prefsAffichage[cle] };
  ecrirePrefsAffichage();
  appliquerPrefsAffichageCarte();
}

function appliquerPrefsAffichageCarte() {
  if (!estBarreVisible()) {
    setTraficCarte(false);
    setAffichageCarte({ points: true, traces: true });
    return;
  }
  setTraficCarte(prefsAffichage.trafic && !traficIndisponible, { onIndisponible: gererTraficIndisponible });
  setAffichageCarte({ points: prefsAffichage.points, traces: prefsAffichage.traces });
}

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
  if (!document.body?.classList?.contains?.('role-bureau')) return false;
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
      ic.append(iconeApplication(64));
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
    ['Déroulé de livraison avec photos', etatModule('perimes') !== 'absent' ? 'périmés' : null,
      etatModule('produits') !== 'absent' ? 'BL modifiable' : null].filter(Boolean).join(', ') + ' et signature.',
    'Nouveau rôle Préparateur et catalogue de produits.',
    'Fiche de livraison consultable par le chauffeur et le dispatcher.',
    'Menu Produits dans la barre de menus (raccourci ⌘5).',
  ];
  ouvrirDialogue({
    largeurClasse: 'pl-mb-nouv',
    titreId: 'pl-mb-nouv-titre',
    titreTexte: 'Nouveautés de la version 1.4',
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
  autoriserMouvement(() => {
    if (estMouvementReduit()) map.setView(coords, 13, { animate: false });
    else map.flyTo(coords, 13, { duration: 0.6 });
  });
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

function preparationAutorise() {
  const role = getUtilisateur()?.role;
  return role === 'admin' || role === 'dispatcher' || role === 'preparateur';
}

function produitsMenuAutorise() {
  return planningAutorise();
}

function actionAjouterProduit() {
  const ouvrir = () => void import('./screens/produits.js').then((m) => m.ouvrirFeuilleProduit(null));
  if (getState().screen !== SCREENS.PRODUITS) {
    setState({ screen: SCREENS.PRODUITS });
    window.requestAnimationFrame(ouvrir);
  } else {
    ouvrir();
  }
}

function actionImporterCatalogue() {
  void import('./screens/produits.js').then((m) => m.lancerImportFichier());
}

function actionTelechargerModeleCatalogue() {
  void import('./screens/produits.js').then((m) => m.telechargerModeleCatalogue());
}

function actionRechercherProduit() {
  const focusChamp = () => {
    const champ = document.getElementById('lg-produits-search');
    if (champ instanceof HTMLInputElement) {
      champ.focus();
      champ.select();
    }
  };
  if (getState().screen !== SCREENS.PRODUITS) {
    setState({ screen: SCREENS.PRODUITS });
    window.requestAnimationFrame(focusChamp);
  } else {
    focusChamp();
  }
}

function actionAujourdhui() {
  const aujourdhui = dateLocaleIso();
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
  const publier = () => void import('./screens/planning.js').then((m) => m.publierPlanningActuel());
  if (getState().screen !== SCREENS.PLANNING) {
    openPlanning();
    window.requestAnimationFrame(publier);
  } else {
    publier();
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
  autoriserMouvement(() => map.fitBounds(coords, {
    padding: [80, 80],
    maxZoom: 14,
    animate: !estMouvementReduit(),
  }));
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
      action: () => void import('./screens/settings.js').then((m) => m.deconnexion()),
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
        action: () => void import('./screens/tournee-libre.js').then((m) => m.ouvrirTourneeLibre()),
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
        action: () => void import('./screens/importreview.js').then((m) => m.exporterDonnees('xlsx')),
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
    action: () => void import('./screens/historique.js').then((m) => m.ouvrirHistorique()),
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

function itemsMenuProduits() {
  if (!produitsMenuAutorise() || etatModule('produits') === 'absent') return [];
  if (etatModule('produits') === 'verrouille') return [entreeVerrouillee('Produits', 'produits_saisie')];
  const okPrepa = preparationAutorise();
  return [
    {
      libelle: 'Catalogue produits',
      spec: { label: '5', key: '5', code: 'Digit5' },
      action: () => setState({ screen: SCREENS.PRODUITS }),
    },
    {
      libelle: 'Ajouter un produit…',
      action: actionAjouterProduit,
    },
    { sep: true },
    {
      libelle: 'Importer un catalogue (Excel / CSV)…',
      disabled: !okPrepa,
      action: actionImporterCatalogue,
    },
    {
      libelle: "Télécharger le modèle d'import",
      disabled: !okPrepa,
      action: actionTelechargerModeleCatalogue,
    },
    { sep: true },
    {
      libelle: 'Rechercher un produit…',
      action: actionRechercherProduit,
    },
  ];
}

function itemsMenuAffichage() {
  const enPleinEcran = Boolean(document.fullscreenElement);
  const traficActif = prefsAffichage.trafic && !traficIndisponible;
  return [
    {
      libelle: 'Plan',
      coche: !traficActif,
      action: () => activerTraficCarte(false),
    },
    {
      libelle: traficIndisponible ? 'Trafic (indisponible)' : 'Trafic',
      coche: traficActif,
      disabled: traficIndisponible,
      action: () => activerTraficCarte(true),
    },
    { sep: true },
    {
      libelle: 'Afficher tous les points',
      coche: prefsAffichage.points,
      action: () => basculerOptionCarte('points'),
    },
    {
      libelle: 'Afficher les tracés des tournées',
      coche: prefsAffichage.traces,
      action: () => basculerOptionCarte('traces'),
    },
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
    getEntreprise()?.forfait?.code && getEntreprise().forfait.code !== 'interne' && getUtilisateur()?.role === 'admin'
      ? { libelle: 'Bien démarrer', action: () => void import('./forfait.js').then((m) => m.ouvrirBienDemarrer()) }
      : { libelle: 'Guide de démarrage', disabled: true },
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
  { id: 'produits', titre: 'Produits', items: itemsMenuProduits },
  { id: 'consignes', titre: 'Consignes', items: itemsMenuConsignes },
  { id: 'colis', titre: 'Colis', items: itemsMenuColis },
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

// Animations des menus façon macOS : apparition rapide depuis le titre, passage instantané
// d'un menu à l'autre, clignotement de l'élément choisi puis fondu à la fermeture.
const DUREE_SORTIE_MENU = 200;
const DUREE_CLIGNOTEMENT_MENU = 200;

function mouvementReduitMenu() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function arreterAnimationPanneau(panneau) {
  if (panneau._plSortie) window.clearTimeout(panneau._plSortie);
  panneau._plSortie = 0;
  panneau.classList.remove('pl-anim-entree', 'pl-anim-sortie');
  for (const choisi of panneau.querySelectorAll('.pl-menu__item--choisi')) choisi.classList.remove('pl-menu__item--choisi');
}

function cacherPanneau(panneau, { anime = true, delai = 0 } = {}) {
  arreterAnimationPanneau(panneau);
  const finir = () => {
    panneau._plSortie = 0;
    panneau.classList.remove('pl-anim-sortie');
    for (const choisi of panneau.querySelectorAll('.pl-menu__item--choisi')) choisi.classList.remove('pl-menu__item--choisi');
    panneau.hidden = true;
    panneau.style.transform = '';
  };
  if (!anime || mouvementReduitMenu()) {
    finir();
    return;
  }
  panneau._plSortie = window.setTimeout(() => {
    panneau.classList.add('pl-anim-sortie');
    panneau._plSortie = window.setTimeout(finir, DUREE_SORTIE_MENU);
  }, delai);
}

export function fermerPanneauBarre({ rendreFocus = false, anime = true, delai = 0 } = {}) {
  if (!panneauOuvert) return;
  const { bouton, panneau, onFermer } = panneauOuvert;
  panneauOuvert = null;
  bouton.classList.remove('is-open');
  bouton.setAttribute('aria-expanded', 'false');
  cacherPanneau(panneau, { anime, delai });
  onFermer?.();
  if (rendreFocus && bouton.isConnected) {
    bouton.focus({ preventScroll: true });
  }
}

function itemsActifsMenu(panneau) {
  return [...panneau.querySelectorAll('.pl-menu__item:not([aria-disabled="true"])')];
}

function viderNoeud(noeud) {
  if (!noeud) return;
  if (typeof noeud.replaceChildren === 'function') noeud.replaceChildren();
  else if (Array.isArray(noeud.children)) noeud.children.length = 0;
}

export function construireContenuMenu(panneau, items) {
  viderNoeud(panneau);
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
          // macOS : l'élément choisi clignote pendant le délai avant la fermeture.
          const reduit = mouvementReduitMenu();
          fermerPanneauBarre({ delai: reduit ? 0 : DUREE_CLIGNOTEMENT_MENU });
          if (!reduit) btn.classList.add('pl-menu__item--choisi');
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
  // Passage d'un menu à un autre (survol ou flèches) : l'ancien disparaît aussitôt,
  // le nouveau s'ouvre avec la même animation qu'au clic.
  fermerPanneauBarre({ anime: false });
  arreterAnimationPanneau(panneau);
  onOuvrir?.(panneau);
  panneau.hidden = false;
  if (!mouvementReduitMenu()) {
    void panneau.offsetWidth;
    panneau.classList.add('pl-anim-entree');
    panneau.addEventListener('animationend', () => panneau.classList.remove('pl-anim-entree'), { once: true });
  }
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
  viderNoeud(zoneGauche);
  for (const def of MENUS_GAUCHE) {
    const iconeAppli = def.gras ? el('span', { className: 'pl-mb-app-ic', attrs: { 'aria-hidden': 'true' } }) : null;
    if (iconeAppli) iconeAppli.append(iconeApplication(16));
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

  prefsAffichage = lirePrefsAffichage();
  construireMenusGauche();
  construireDroite();
  if (typeof bureauRoot.prepend === 'function') bureauRoot.prepend(nav);
  else bureauRoot.append(nav);

  abonnerLive(({ data, recuLe }) => {
    dernierRecuLe = recuLe;
    dernierResume = resumeLive(data?.tours);
    dernierUnites = data?.unites ?? null;
    majIndicateursDirect();
    if (panneauOuvert?.id === 'direct') {
      remplirPanneauDirect();
    }
    const uid = String(getUtilisateur()?.id ?? 'anon');
    if (uid !== dernierUserIdNotif) {
      dernierUserIdNotif = uid;
      premierChargementNotif = true;
    }
    const idsAvant = new Set((lireNotifs(uid).items ?? []).map((it) => it.id));
    const premier = premierChargementNotif;
    etatNotifs = enregistrerDepuisLive(uid, data?.tours, premierChargementNotif);
    premierChargementNotif = false;
    if (!premier && !alertesCoupees()) {
      annoncerNouvellesNotifs(etatNotifs.items.filter((it) => !idsAvant.has(it.id) && !it.lu), data?.tours, uid);
    }
    majBadgeNotifs();
    if (panneauOuvert?.id === 'notifs') {
      remplirPanneauNotifs();
    }
  });
  enregistrerFournisseurLive(() => dernierResume);

  surConnectivite(() => {
    void majAffichageSynchro();
  });

  document.addEventListener('visibilitychange', () => {
    synchroniserCycleBarre();
  });

  const mq = window.matchMedia?.(DESKTOP_QUERY);
  mq?.addEventListener?.('change', () => {
    synchroniserCycleBarre();
    appliquerPrefsAffichageCarte();
  });

  // Clic ailleurs (y compris sur la carte) : ferme le panneau ouvert.
  document.addEventListener('pointerdown', (event) => {
    if (!panneauOuvert) return;
    if (nav && event.target instanceof Node && nav.contains(event.target)) return;
    fermerPanneauBarre();
  }, true);

  document.addEventListener('keydown', gererRaccourcis);
}

function texteMisAJourDirect() {
  if (!dernierRecuLe) return "mis à jour à l'instant";
  const sec = Math.max(0, Math.floor((Date.now() - dernierRecuLe) / 1000));
  if (sec < 10) return "mis à jour à l'instant";
  if (sec < 60) return `mis à jour il y a ${sec} s`;
  return `mis à jour il y a ${Math.floor(sec / 60)} min`;
}

function aRetardsGeolocalises() {
  return dernierResume.lignes.some(
    (l) => l.enCours && l.enRetard && l.position && Number.isFinite(l.position.lat) && Number.isFinite(l.position.lng),
  );
}

function remplirPanneauDirect() {
  if (!uiDroite) return;
  const r = dernierResume;
  uiDroite.directMaj.textContent = texteMisAJourDirect();
  uiDroite.kpiEnCours.textContent = String(r.enCours);
  uiDroite.kpiLivrees.textContent = String(r.livres);
  uiDroite.kpiEchecs.textContent = String(r.echecs);
  uiDroite.kpiRetard.textContent = String(r.retards);

  const listeEl = uiDroite.directListe;
  viderNoeud(listeEl);
  if (r.lignes.length === 0) {
    listeEl.append(el('div', { className: 'pl-mb-direct__vide', text: 'Aucune tournée aujourd’hui' }));
  } else {
    for (const l of r.lignes) {
      const pct = l.total > 0 ? Math.min(100, Math.round((l.faits / l.total) * 100)) : 0;
      const row = el('button', {
        type: 'button',
        className: 'pl-mb-direct__row',
        on: {
          click: (event) => {
            event.stopPropagation();
            fermerPanneauBarre();
            actionSuiviEnDirect(l.cliquable ? String(l.id) : null);
          },
        },
      }, [
        el('span', { className: 'pl-mb-direct__pastille', style: { background: l.couleur }, attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'pl-mb-direct__centre' }, [
          el('span', { className: 'pl-mb-direct__l1' }, [
            el('span', { className: 'pl-mb-direct__nom', text: `${l.nomTournee} · ${l.nomChauffeur}` }),
            el('span', { className: 'pl-mb-direct__ratio', text: `${l.faits}/${l.total}` }),
          ]),
          el('span', { className: 'pl-mb-direct__barre', attrs: { 'aria-hidden': 'true' } }, [
            el('span', { className: 'pl-mb-direct__rempli', style: { width: `${pct}%`, background: l.couleur } }),
          ]),
        ]),
        el('span', {
          className: 'pl-mb-direct__tag',
          style: { color: l.etat.couleur, background: l.etat.fond },
          text: l.etat.texte,
        }),
      ]);
      listeEl.append(row);
    }
  }

  const peutCentrerRetards = aRetardsGeolocalises();
  if (peutCentrerRetards) uiDroite.btnCentrerRetards.removeAttribute('aria-disabled');
  else uiDroite.btnCentrerRetards.setAttribute('aria-disabled', 'true');

  const coupeesJusqua = alertesCoupeesJusqua();
  if (coupeesJusqua > 0) {
    const heure = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(coupeesJusqua));
    uiDroite.alertesLib.textContent = 'Réactiver les alertes';
    uiDroite.alertesDroit.textContent = `jusqu’à ${heure}`;
  } else {
    uiDroite.alertesLib.textContent = 'Couper les alertes pendant 1 h';
    uiDroite.alertesDroit.textContent = '';
  }
}

function userIdCourant() {
  return String(getUtilisateur()?.id ?? 'anon');
}

/** Montre dans l'île les nouveaux événements en direct (3 au plus, du plus ancien au plus récent). */
function annoncerNouvellesNotifs(nouvelles, tours, uid) {
  if (!ileBureauActive() || nouvelles.length === 0) return;
  for (const item of nouvelles.slice(0, 3).reverse()) {
    const tour = (Array.isArray(tours) ? tours : []).find((t) => String(t?.id ?? '') === item.tourId) ?? null;
    notifierIle({
      type: 'evenement',
      important: item.type === 'echec' || item.type === 'retard',
      duree: item.type === 'terminee' ? 4000 : 6000,
      tournee: {
        code: nomCourtTournee(tour?.tournee_type?.nom),
        couleur: couleurTournee(tour?.tournee_type ?? tour?.tournee_type?.nom),
      },
      titre: item.titre,
      detail: item.detail,
      heure: formaterIlYa(Date.now() - item.creeLe),
      action: {
        libelle: 'Voir',
        onClick: () => {
          etatNotifs = marquerNotifLue(uid, item.id);
          majBadgeNotifs();
          actionSuiviEnDirect(item.tourId || null);
        },
      },
    });
  }
}

function majBadgeNotifs() {
  if (!uiDroite) return;
  const nonLues = etatNotifs.items.filter((it) => !it.lu).length;
  uiDroite.notifBadge.hidden = nonLues === 0;
  uiDroite.notifBadge.textContent = nonLues > 9 ? '9+' : (nonLues > 0 ? String(nonLues) : '');
  uiDroite.notifBtn.setAttribute(
    'aria-label',
    nonLues > 0 ? `Notifications, ${nonLues} non lue${nonLues > 1 ? 's' : ''}` : 'Notifications',
  );
}

function remplirPanneauNotifs() {
  if (!uiDroite) return;
  const items = etatNotifs.items;
  uiDroite.notifsClearBtn.hidden = items.length === 0;
  viderNoeud(uiDroite.notifsListe);

  if (items.length === 0) {
    uiDroite.notifsListe.append(el('div', { className: 'pl-mb-notifs__vide', text: 'Aucune notification' }));
    return;
  }

  const maintenant = Date.now();
  for (const item of items) {
    const st = NOTIF_STYLES[item.type] ?? NOTIF_STYLES.terminee;
    const ic = el('span', {
      className: 'pl-mb-notifs__ic',
      style: { background: st.fond },
      attrs: { 'aria-hidden': 'true' },
    });
    ic.innerHTML = st.svg;

    const card = el('button', {
      type: 'button',
      className: 'pl-mb-notifs__card',
      on: {
        click: (event) => {
          event.stopPropagation();
          etatNotifs = marquerNotifLue(userIdCourant(), item.id);
          majBadgeNotifs();
          fermerPanneauBarre();
          actionSuiviEnDirect(item.tourId || null);
        },
      },
    }, [
      ic,
      el('span', { className: 'pl-mb-notifs__body' }, [
        el('span', { className: 'pl-mb-notifs__l1' }, [
          el('span', { className: 'pl-mb-notifs__titre-wrap' }, [
            !item.lu ? el('span', { className: 'pl-mb-notifs__nonlu', attrs: { 'aria-hidden': 'true' } }) : null,
            el('span', { className: 'pl-mb-notifs__titre-txt', text: item.titre }),
          ]),
          el('span', { className: 'pl-mb-notifs__temps', text: formaterIlYa(maintenant - item.creeLe) }),
        ]),
        el('div', { className: 'pl-mb-notifs__detail', text: item.detail }),
      ]),
    ]);
    uiDroite.notifsListe.append(card);
  }
}

async function majAffichageSynchro() {
  if (!uiDroite) return;
  if (estEnLigne()) {
    uiDroite.synchroIc.innerHTML = SVG_SYNCHRO_OK;
    uiDroite.synchroTxt.hidden = true;
    uiDroite.synchroTxt.textContent = '';
    const derniere = derniereReussiteReseau();
    let lib = 'Synchronisé';
    if (derniere !== null) {
      const age = Math.max(0, Date.now() - derniere);
      lib = age < 60_000
        ? `Synchronisé il y a ${Math.floor(age / 1000)} s`
        : `Synchronisé il y a ${Math.floor(age / 60_000)} min`;
    }
    uiDroite.synchroBtn.setAttribute('aria-label', lib);
    uiDroite.synchroBtn.setAttribute('title', lib);
  } else {
    uiDroite.synchroIc.innerHTML = SVG_SYNCHRO_HL;
    const n = await nombreEnAttente().catch(() => 0);
    uiDroite.synchroTxt.hidden = false;
    uiDroite.synchroTxt.textContent = n > 0 ? `Hors ligne · ${n}` : 'Hors ligne';
    const lib = n > 0
      ? `Hors ligne, ${n} modification${n > 1 ? 's' : ''} en attente`
      : 'Hors ligne';
    uiDroite.synchroBtn.setAttribute('aria-label', lib);
    uiDroite.synchroBtn.setAttribute('title', lib);
  }
}

function majIndicateursUtilisateur() {
  if (!uiDroite) return;
  const user = getUtilisateur();
  const nom = String(user?.nom ?? '').trim() || 'Compte';
  const roleBrut = user?.role === 'admin' ? 'administrateur' : 'dispatcher';
  uiDroite.userAvatar.textContent = initialesUtilisateur(nom);
  uiDroite.userBtn.setAttribute('aria-label', `${nom}, ${roleBrut}`);
}

function itemsMenuUtilisateur() {
  const user = getUtilisateur();
  const nom = String(user?.nom ?? '').trim() || 'Compte';
  const roleTitre = user?.role === 'admin' ? 'Administrateur' : 'Dispatcher';
  return [
    {
      enTete: [
        el('div', { className: 'pl-menu__entete-nom', text: nom }),
        el('div', { className: 'pl-menu__entete-role', text: roleTitre }),
      ],
    },
    { sep: true },
    {
      libelle: 'Réglages…',
      spec: { label: ',', key: ',', code: 'Comma' },
      action: () => setState({ screen: SCREENS.SETTINGS }),
    },
    {
      libelle: 'Se déconnecter',
      spec: { label: 'Q', key: 'q', shift: true },
      action: () => void import('./screens/settings.js').then((m) => m.deconnexion()),
    },
  ];
}

function majDateBarre() {
  if (!uiDroite) return;
  const maintenant = new Date();
  uiDroite.dateSpan.textContent = formaterDateBarre(maintenant);
  uiDroite.dateSpan.setAttribute('aria-label', formaterDateAria(maintenant));
}

function majIndicateursDirect() {
  if (!uiDroite) return;
  const r = dernierResume;
  const aucune = r.lignes.length === 0;

  uiDroite.directDot.classList.toggle('pl-mb-dot--live', r.enCours > 0);
  if (aucune) {
    uiDroite.directTxt.textContent = 'Aucune tournée';
    uiDroite.directTxt.classList.remove('pl-mb-bold');
    uiDroite.directSep.hidden = true;
    uiDroite.directRetard.hidden = true;
    uiDroite.directBtn.setAttribute('aria-label', 'Suivi en direct : aucune tournée');
  } else {
    uiDroite.directTxt.replaceChildren(
      document.createTextNode(String(r.enCours)),
      el('span', { className: 'pl-mb-encours-lbl', text: ' en cours' }),
    );
    uiDroite.directTxt.classList.add('pl-mb-bold');
    const aRetard = r.retards > 0;
    uiDroite.directSep.hidden = !aRetard;
    uiDroite.directRetard.hidden = !aRetard;
    if (aRetard) {
      uiDroite.directRetard.textContent = `${r.retards} retard${r.retards > 1 ? 's' : ''}`;
      uiDroite.directBtn.setAttribute(
        'aria-label',
        `Suivi en direct : ${r.enCours} tournée${r.enCours > 1 ? 's' : ''} en cours, ${r.retards} en retard`,
      );
    } else {
      uiDroite.directBtn.setAttribute(
        'aria-label',
        `Suivi en direct : ${r.enCours} tournée${r.enCours > 1 ? 's' : ''} en cours`,
      );
    }
  }

  // Livrés / Unités enlevées du jour
  if (estSensCollecte()) {
    const uTot = Number(dernierUnites?.total ?? 0);
    const uEnl = Number(dernierUnites?.enlevees ?? 0);
    uiDroite.livresBtn.hidden = uTot === 0;
    if (uTot > 0) {
      uiDroite.livresNum.textContent = String(uEnl);
      uiDroite.livresTot.textContent = `/${uTot}`;
      uiDroite.livresLbl.textContent = ` ${motUnite(uTot)} enlevée${uTot > 1 ? 's' : ''}`;
      const rempli = Math.round((37.7 * uEnl / uTot) * 10) / 10;
      if (uiDroite.livresArc) {
        uiDroite.livresArc.style.display = uEnl === 0 ? 'none' : '';
        uiDroite.livresArc.setAttribute('stroke-dasharray', `${rempli} 40`);
      }
      uiDroite.livresBtn.setAttribute(
        'aria-label',
        `${uEnl} ${motUnite(uEnl)} sur ${uTot} enlevée${uEnl > 1 ? 's' : ''}`,
      );
    }
  } else {
    uiDroite.livresBtn.hidden = r.total === 0;
    if (r.total > 0) {
      uiDroite.livresNum.textContent = String(r.livres);
      uiDroite.livresTot.textContent = `/${r.total}`;
      uiDroite.livresLbl.textContent = ' livrés';
      const rempli = Math.round((37.7 * r.livres / r.total) * 10) / 10;
      if (uiDroite.livresArc) {
        uiDroite.livresArc.style.display = r.livres === 0 ? 'none' : '';
        uiDroite.livresArc.setAttribute('stroke-dasharray', `${rempli} 40`);
      }
      uiDroite.livresBtn.setAttribute(
        'aria-label',
        `${r.livres} livraison${r.livres > 1 ? 's' : ''} sur ${r.total} effectuée${r.livres > 1 ? 's' : ''}`,
      );
    }
  }
  if (uiDroite.kpiLivreesLbl) {
    uiDroite.kpiLivreesLbl.textContent = libelleActivite('fait_pluriel', 'Livrées');
  }

  // Échecs
  uiDroite.echecsBtn.hidden = r.echecs === 0;
  if (r.echecs > 0) {
    uiDroite.echecsNum.textContent = String(r.echecs);
    uiDroite.echecsBtn.setAttribute(
      'aria-label',
      `${r.echecs} ${r.echecs > 1 ? 'échecs' : 'échec'} aujourd’hui`,
    );
  }

  // Trafic
  const affTrafic = r.enCours > 0 && r.traficMin !== null;
  uiDroite.traficSpan.hidden = !affTrafic;
  if (affTrafic) {
    const fluide = r.traficMin < 1;
    uiDroite.traficTxt.textContent = fluide ? 'Fluide' : `+${r.traficMin} min`;
    uiDroite.traficTxt.classList.toggle('pl-mb-trafic-txt--fluide', fluide);
    const cercles = uiDroite.traficSvg?.querySelectorAll('circle') ?? [];
    if (cercles.length === 3) {
      cercles[0].setAttribute('fill', fluide ? '#555' : '#FF3B30');
      cercles[1].setAttribute('fill', fluide ? '#555' : '#FFB020');
      cercles[2].setAttribute('fill', fluide ? '#34C759' : '#555');
    }
    uiDroite.traficSpan.setAttribute(
      'aria-label',
      fluide ? 'Trafic fluide' : `Trafic : ${r.traficMin} minute${r.traficMin > 1 ? 's' : ''} de plus en moyenne`,
    );
  }
}

function construireDroite() {
  viderNoeud(zoneDroite);

  // 5.3 Direct + panneau
  const directDot = el('span', { className: 'pl-mb-dot', attrs: { 'aria-hidden': 'true' } });
  const directTxt = el('span', { text: 'Aucune tournée' });
  const directSep = el('span', { className: 'pl-mb-sep-dot', text: '·', attrs: { hidden: 'hidden', 'aria-hidden': 'true' } });
  const directRetard = el('span', { className: 'pl-mb-retard', attrs: { hidden: 'hidden' } });

  const directMaj = el('span', { className: 'pl-mb-direct__maj', text: "mis à jour à l'instant" });
  const kpiEnCours = el('div', { className: 'pl-mb-direct__kpi-val', text: '0' });
  const kpiLivrees = el('div', { className: 'pl-mb-direct__kpi-val', style: { color: '#248A3D' }, text: '0' });
  const kpiEchecs = el('div', { className: 'pl-mb-direct__kpi-val', style: { color: '#B42318' }, text: '0' });
  const kpiRetard = el('div', { className: 'pl-mb-direct__kpi-val', style: { color: '#9A5200' }, text: '0' });
  const directListe = el('div', { className: 'pl-mb-direct__liste' });

  const btnCentrerRetards = el('button', {
    type: 'button',
    className: 'pl-mi pl-mb-direct__act',
    attrs: { 'aria-disabled': 'true' },
    on: {
      click: (event) => {
        event.stopPropagation();
        if (btnCentrerRetards.getAttribute('aria-disabled') === 'true') return;
        fermerPanneauBarre();
        actionCentrerRetards();
      },
    },
  }, [
    el('span', { text: 'Centrer la carte sur les retards' }),
    el('span', { className: 'pl-menu__raccourci', text: texteRaccourci({ label: 'R', shift: true }) }),
  ]);

  const alertesLib = el('span', { text: 'Couper les alertes pendant 1 h' });
  const alertesDroit = el('span', { className: 'pl-menu__raccourci' });
  const btnAlertes = el('button', {
    type: 'button',
    className: 'pl-mi pl-mb-direct__act',
    on: {
      click: (event) => {
        event.stopPropagation();
        basculerAlertesCoupees();
        remplirPanneauDirect();
      },
    },
  }, [alertesLib, alertesDroit]);

  const kpiLivreesLbl = el('div', { className: 'pl-mb-direct__kpi-lbl', text: libelleActivite('fait_pluriel', 'Livrées') });
  const directPanneau = el('div', {
    className: 'pl-mb-direct pl-verre',
    attrs: { role: 'dialog', 'aria-label': 'Suivi en direct', hidden: 'hidden' },
  }, [
    el('div', { className: 'pl-mb-direct__tete' }, [
      el('span', { className: 'pl-mb-direct__titre', text: 'Suivi en direct' }),
      directMaj,
    ]),
    el('div', { className: 'pl-mb-direct__kpis' }, [
      el('div', { className: 'pl-mb-direct__kpi' }, [kpiEnCours, el('div', { className: 'pl-mb-direct__kpi-lbl', text: 'En cours' })]),
      el('div', { className: 'pl-mb-direct__kpi' }, [kpiLivrees, kpiLivreesLbl]),
      el('div', { className: 'pl-mb-direct__kpi' }, [kpiEchecs, el('div', { className: 'pl-mb-direct__kpi-lbl', text: 'Échecs' })]),
      el('div', { className: 'pl-mb-direct__kpi' }, [kpiRetard, el('div', { className: 'pl-mb-direct__kpi-lbl', text: 'Retard' })]),
    ]),
    directListe,
    el('div', { className: 'pl-mb-direct__sep', attrs: { 'aria-hidden': 'true' } }),
    el('button', {
      type: 'button',
      className: 'pl-mi pl-mb-direct__act',
      on: {
        click: (event) => {
          event.stopPropagation();
          fermerPanneauBarre();
          actionSuiviEnDirect();
        },
      },
    }, [
      el('span', { text: 'Ouvrir le Suivi en direct' }),
      el('span', { className: 'pl-menu__raccourci', text: texteRaccourci({ label: '2' }) }),
    ]),
    btnCentrerRetards,
    btnAlertes,
  ]);

  const directBtn = el('button', {
    type: 'button',
    className: 'pl-mi',
    attrs: {
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      'aria-label': 'Suivi en direct : aucune tournée',
    },
    on: {
      click: (event) => {
        event.stopPropagation();
        ouvrirPanneauBarre({
          id: 'direct',
          bouton: directBtn,
          panneau: directPanneau,
          onOuvrir: () => {
            remplirPanneauDirect();
            if (minuteurDirectMaj) clearInterval(minuteurDirectMaj);
            minuteurDirectMaj = window.setInterval(() => {
              if (panneauOuvert?.id === 'direct' && uiDroite) {
                uiDroite.directMaj.textContent = texteMisAJourDirect();
              }
            }, 1000);
          },
          onFermer: () => {
            if (minuteurDirectMaj) {
              clearInterval(minuteurDirectMaj);
              minuteurDirectMaj = 0;
            }
          },
        });
      },
    },
  }, [directDot, directTxt, directSep, directRetard]);

  const directWrap = el('div', { className: 'pl-mb-wrap' }, [directBtn, directPanneau]);

  // 5.4 Livrés du jour
  const anneauWrap = el('span', { attrs: { style: 'display:inline-flex;align-items:center;', 'aria-hidden': 'true' } });
  anneauWrap.innerHTML = SVG_ANNEAU;
  const livresArc = anneauWrap.querySelector('.pl-mb-anneau-ok');
  const livresNum = el('span', { className: 'pl-mb-bold', text: '0' });
  const livresTot = el('span', { text: '/0' });
  const livresLbl = el('span', { className: 'pl-mb-livres-lbl', text: ' livrés' });
  const livresBtn = el('button', {
    type: 'button',
    className: 'pl-mi pl-mb-livres',
    attrs: { hidden: 'hidden', 'aria-label': '0 livraisons sur 0 effectuées' },
    on: { click: () => actionSuiviEnDirect() },
  }, [anneauWrap, el('span', {}, [livresNum, livresTot, livresLbl])]);

  // 5.5 Échecs
  const echecIc = el('span', { attrs: { style: 'display:inline-flex;align-items:center;', 'aria-hidden': 'true' } });
  echecIc.innerHTML = SVG_ECHEC;
  const echecsNum = el('span', { className: 'pl-mb-echec', text: '0' });
  const echecsBtn = el('button', {
    type: 'button',
    className: 'pl-mi pl-mb-echecs',
    attrs: { hidden: 'hidden', 'aria-label': "0 échec aujourd'hui" },
    on: { click: () => actionSuiviEnDirect() },
  }, [echecIc, echecsNum]);

  // 5.6 Trafic
  const traficIc = el('span', { attrs: { style: 'display:inline-flex;align-items:center;', 'aria-hidden': 'true' } });
  traficIc.innerHTML = SVG_TRAFIC;
  const traficSvg = traficIc.querySelector('svg');
  const traficTxt = el('span', { className: 'pl-mb-trafic-txt', text: '' });
  const traficSpan = el('span', {
    className: 'pl-mi pl-mi--info pl-mb-trafic',
    attrs: { role: 'img', hidden: 'hidden', 'aria-label': 'Trafic fluide' },
  }, [traficIc, traficTxt]);

  // 6.2 Météo
  const meteoIc = el('span', { attrs: { style: 'display:inline-flex;align-items:center;', 'aria-hidden': 'true' } });
  const meteoTxt = el('span', { text: '' });
  const meteoSpan = el('span', {
    className: 'pl-mi pl-mi--info pl-mb-meteo',
    attrs: { role: 'img', hidden: 'hidden' },
  }, [meteoIc, meteoTxt]);

  // 7.1 Synchro
  const synchroIc = el('span', { className: 'pl-mb-synchro-ic', attrs: { 'aria-hidden': 'true' } });
  synchroIc.innerHTML = SVG_SYNCHRO_OK;
  const synchroTxt = el('span', { className: 'pl-mb-synchro-hl', attrs: { hidden: 'hidden' } });
  const synchroBtn = el('button', {
    type: 'button',
    className: 'pl-mi pl-mb-synchro',
    attrs: { 'aria-label': 'Synchronisé', title: 'Synchronisé' },
    on: {
      click: async () => {
        if (synchroEnCours) return;
        synchroEnCours = true;
        synchroBtn.setAttribute('aria-busy', 'true');
        try {
          await forcerReconnexion();
          await majAffichageSynchro();
        } finally {
          synchroEnCours = false;
          synchroBtn.removeAttribute('aria-busy');
        }
      },
    },
  }, [synchroIc, synchroTxt]);

  // 7.2 Filet
  const filet = el('span', { className: 'pl-mb-filet', attrs: { 'aria-hidden': 'true' } });

  // 7.3 Notifications
  const notifIc = el('span', { attrs: { style: 'display:inline-flex;align-items:center;', 'aria-hidden': 'true' } });
  notifIc.innerHTML = SVG_CLOCHE;
  const notifBadge = el('span', { className: 'pl-mb-notif-badge', attrs: { hidden: 'hidden', 'aria-hidden': 'true' } });
  const notifsClearBtn = el('button', {
    type: 'button',
    className: 'pl-mb-notifs__clear',
    text: 'Tout effacer',
    on: {
      click: (event) => {
        event.stopPropagation();
        etatNotifs = effacerToutesNotifs(userIdCourant());
        majBadgeNotifs();
        remplirPanneauNotifs();
      },
    },
  });
  const notifsListe = el('div');
  const notifsPanneau = el('div', {
    className: 'pl-mb-notifs pl-verre',
    attrs: { role: 'dialog', 'aria-label': 'Notifications', hidden: 'hidden' },
  }, [
    el('div', { className: 'pl-mb-notifs__tete' }, [
      el('span', { className: 'pl-mb-notifs__titre', text: 'Notifications' }),
      notifsClearBtn,
    ]),
    notifsListe,
  ]);
  const notifBtn = el('button', {
    type: 'button',
    className: 'pl-mi pl-mb-notif-btn',
    attrs: { 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': 'Notifications' },
    on: {
      click: (event) => {
        event.stopPropagation();
        ouvrirPanneauBarre({
          id: 'notifs',
          bouton: notifBtn,
          panneau: notifsPanneau,
          onOuvrir: () => {
            remplirPanneauNotifs();
            if (minuteurNotifLu) clearTimeout(minuteurNotifLu);
            minuteurNotifLu = window.setTimeout(() => {
              minuteurNotifLu = 0;
              etatNotifs = marquerToutLu(userIdCourant());
              majBadgeNotifs();
              if (panneauOuvert?.id === 'notifs') remplirPanneauNotifs();
            }, 1000);
          },
          onFermer: () => {
            if (minuteurNotifLu) {
              clearTimeout(minuteurNotifLu);
              minuteurNotifLu = 0;
            }
          },
        });
      },
    },
  }, [notifIc, notifBadge]);
  const notifWrap = el('div', { className: 'pl-mb-wrap' }, [notifBtn, notifsPanneau]);

  // 7.4 Recherche
  const searchIc = el('span', { attrs: { style: 'display:inline-flex;align-items:center;', 'aria-hidden': 'true' } });
  searchIc.innerHTML = SVG_LOUPE;
  const searchBtn = el('button', {
    type: 'button',
    className: 'pl-mi',
    attrs: { 'aria-label': estMac() ? 'Rechercher (Commande K)' : 'Rechercher (Ctrl+K)' },
    on: {
      click: () => {
        fermerPanneauBarre();
        actionRechercherPoint();
      },
    },
  }, [searchIc]);

  // 7.5 Pastille utilisateur
  const userAvatar = el('span', { className: 'pl-mb-avatar', attrs: { 'aria-hidden': 'true' }, text: '?' });
  const userPanneau = el('div', {
    className: 'pl-menu pl-menu--droite pl-verre',
    attrs: { role: 'menu', 'aria-label': 'Compte utilisateur', hidden: 'hidden' },
    on: {
      keydown: (event) => gererClavierMenu(event, userPanneau, { avecMenusVoisins: false }),
    },
  });
  const ouvrirMenuUtilisateur = (focusPremier = false) => {
    ouvrirPanneauBarre({
      id: 'utilisateur',
      bouton: userBtn,
      panneau: userPanneau,
      onOuvrir: (p) => construireContenuMenu(p, itemsMenuUtilisateur()),
      focusPremier,
    });
  };
  const userBtn = el('button', {
    type: 'button',
    className: 'pl-mi pl-mb-user-btn',
    attrs: { 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Compte' },
    on: {
      click: (event) => {
        event.stopPropagation();
        ouvrirMenuUtilisateur(false);
      },
      keydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
          event.preventDefault();
          ouvrirMenuUtilisateur(true);
        }
      },
    },
  }, [userAvatar]);
  const userWrap = el('div', { className: 'pl-mb-wrap' }, [userBtn, userPanneau]);

  // 7.6 Date et heure
  const dateSpan = el('span', { className: 'pl-mi pl-mi--info pl-mb-date' });

  uiDroite = {
    directBtn, directDot, directTxt, directSep, directRetard,
    directPanneau, directMaj, kpiEnCours, kpiLivrees, kpiLivreesLbl, kpiEchecs, kpiRetard, directListe,
    btnCentrerRetards, alertesLib, alertesDroit,
    livresBtn, livresArc, livresNum, livresTot, livresLbl,
    echecsBtn, echecsNum,
    traficSpan, traficSvg, traficTxt,
    meteoSpan, meteoIc, meteoTxt,
    synchroBtn, synchroIc, synchroTxt,
    notifBtn, notifBadge, notifsPanneau, notifsClearBtn, notifsListe,
    userBtn, userAvatar, userPanneau,
    dateSpan,
  };

  zoneDroite.append(
    directWrap,
    livresBtn,
    echecsBtn,
    traficSpan,
    meteoSpan,
    synchroBtn,
    filet,
    notifWrap,
    searchBtn,
    userWrap,
    dateSpan,
  );
  const dernier = getDernierLive();
  if (dernier?.data) {
    dernierRecuLe = dernier.recuLe;
    dernierResume = resumeLive(dernier.data?.tours);
    dernierUnites = dernier.data?.unites ?? null;
  }
  etatNotifs = lireNotifs(userIdCourant());
  majIndicateursDirect();
  majBadgeNotifs();
  majIndicateursUtilisateur();
  majDateBarre();
  void majAffichageSynchro();
}

function majAffichageMeteo(data) {
  if (!uiDroite) return;
  if (!data || data.disponible !== true) {
    uiDroite.meteoSpan.hidden = true;
    if (document.body?.dataset?.env === 'dev') {
      console.info('[Barre] météo indisponible :', data?.raison ?? 'inconnue');
    }
    return;
  }
  const paths = METEO_PATHS[data.icone] ?? METEO_PATHS.nuages;
  uiDroite.meteoIc.innerHTML = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1d1d1f" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  const temp = Number(data.temperature);
  uiDroite.meteoTxt.textContent = `${temp}°`;
  const detail = data.prevision || data.description || '';
  const lib = detail ? `Météo : ${temp} degrés, ${detail}` : `Météo : ${temp} degrés`;
  uiDroite.meteoSpan.setAttribute('aria-label', lib);
  uiDroite.meteoSpan.setAttribute('title', lib);
  uiDroite.meteoSpan.hidden = false;
}

async function chargerMeteoBarre() {
  if (!estBarreVisible() || document.visibilityState === 'hidden') return;
  dernierFetchMeteo = Date.now();
  try {
    const data = await apiRequest('meteo.depot', {});
    majAffichageMeteo(data);
  } catch {
    majAffichageMeteo({ disponible: false, raison: 'reseau' });
  }
}

function arreterMinuteursDroite() {
  arreterLiveBarre();
  if (minuteurMeteo) {
    globalThis.clearInterval?.(minuteurMeteo);
    minuteurMeteo = 0;
  }
  if (minuteurSynchro) {
    globalThis.clearInterval?.(minuteurSynchro);
    minuteurSynchro = 0;
  }
  if (minuteurDateTimeout) {
    globalThis.clearTimeout?.(minuteurDateTimeout);
    minuteurDateTimeout = 0;
  }
  if (minuteurDateInterval) {
    globalThis.clearInterval?.(minuteurDateInterval);
    minuteurDateInterval = 0;
  }
}

function demarrerMinuteurDate() {
  majDateBarre();
  if (minuteurDateTimeout || minuteurDateInterval) return;
  const maintenant = new Date();
  const msRestantes = (60 - maintenant.getSeconds()) * 1000 - maintenant.getMilliseconds() + 50;
  minuteurDateTimeout = window.setTimeout(() => {
    minuteurDateTimeout = 0;
    majDateBarre();
    if (!estBarreVisible() || document.visibilityState === 'hidden') return;
    minuteurDateInterval = window.setInterval(() => {
      majDateBarre();
    }, 60_000);
    minuteurDateInterval?.unref?.();
  }, Math.max(100, msRestantes));
}

function synchroniserCycleBarre() {
  if (estBarreVisible() && document.visibilityState !== 'hidden') {
    demarrerLiveBarre(estBarreVisible);
    if (!minuteurMeteo) {
      minuteurMeteo = window.setInterval(() => {
        void chargerMeteoBarre();
      }, 1_800_000);
      minuteurMeteo?.unref?.();
    }
    if (Date.now() - dernierFetchMeteo >= 1_800_000) {
      void chargerMeteoBarre();
    }
    if (!minuteurSynchro) {
      void majAffichageSynchro();
      minuteurSynchro = window.setInterval(() => {
        void majAffichageSynchro();
      }, 10_000);
      minuteurSynchro?.unref?.();
    }
    demarrerMinuteurDate();
  } else {
    arreterMinuteursDroite();
  }
}

/** Module de l'activité que le forfait n'ouvre pas : la fenêtre « cadenas » à la place du menu. */
function entreeVerrouillee(nom, fonction) {
  return { libelle: `${nom} · dans un autre forfait…`, action: () => void import('./forfait.js').then((m) => m.ouvrirVerrou(fonction)) };
}

function colisMenuAutorise() {
  return produitsMenuAutorise() && etatModule('unites') !== 'absent';
}

function itemsMenuColis() {
  if (!colisMenuAutorise()) return [];
  if (etatModule('unites') === 'verrouille') return [entreeVerrouillee(titreUnite(), 'preuves')];
  return [
    { libelle: `Voir les ${uniteActivite().pluriel}`, action: () => setState({ screen: SCREENS.COLIS }) },
    {
      libelle: `Ajouter un ${uniteActivite().singulier}…`,
      action: () => {
        setState({ screen: SCREENS.COLIS });
        void import('./screens/colis.js').then((m) => m.ouvrirAjoutColis());
      },
    },
  ];
}

function consignesMenuAutorise() {
  return produitsMenuAutorise() && etatModule('consignes') !== 'absent' && etatModule('reserves') === 'absent';
}

function itemsMenuConsignes() {
  if (!consignesMenuAutorise()) return [];
  if (etatModule('consignes') === 'verrouille') return [entreeVerrouillee('Consignes', 'preuves')];
  return [{ libelle: 'Voir les consignes', action: () => setState({ screen: SCREENS.CONSIGNES }) }];
}

/** Met à jour la visibilité et l'état de la barre de menus. */
export function majBarreMenus(state = null, compteurs = null) {
  if (compteurs) derniersCompteurs = compteurs;
  if (!nav) return;

  const okPlan = planningAutorise();
  const okProduits = produitsMenuAutorise() && etatModule('produits') !== 'absent';
  for (const entree of entreesMenusGauche) {
    if (entree.id === 'planning' || entree.id === 'points') {
      entree.wrap.hidden = !okPlan;
    } else if (entree.id === 'produits') {
      entree.wrap.hidden = !okProduits;
    } else if (entree.id === 'colis') {
      entree.wrap.hidden = !colisMenuAutorise();
      const titre = entree.wrap.querySelector('button');
      if (titre) titre.textContent = estOuvert('demandes') ? (activiteCourante().nom_court || 'Collectes') : titreUnite();
    } else if (entree.id === 'consignes') {
      entree.wrap.hidden = !consignesMenuAutorise();
    }
  }

  const bureau = Boolean(document.body?.classList?.contains?.('role-bureau'));
  const apercu = getApercu() !== null;
  const afficher = bureau && !apercu;
  nav.hidden = !afficher;
  if (afficher) {
    const uid = userIdCourant();
    if (uid !== dernierUserIdNotif) {
      dernierUserIdNotif = uid;
      premierChargementNotif = true;
      etatNotifs = lireNotifs(uid);
      majBadgeNotifs();
    }
    majIndicateursUtilisateur();
  } else {
    fermerPanneauBarre();
    fermerDialogue();
  }
  synchroniserCycleBarre();
  appliquerPrefsAffichageCarte();
}
