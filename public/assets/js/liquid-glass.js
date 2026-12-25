// V1.3 Design LG — socle « Liquid Glass » de l'encadrement (admin, dispatcher).
// Isole l'interface bureau dans #bureau-root, masque le DOM chauffeur,
// construit la barre de titre .tb et le Dock exact de Planning.html.
// Le chauffeur et le mode sans compte gardent le design V1.1 (« Clarté »).

import { el } from './ui/dom.js';
import { apiRequest } from './api.js';
import { ICONE_TOURNEES_SVG } from './ui/icones-dock.js';
import { clearIsland } from './ui/island.js';
import { ileBureauActive, notifierIle, viderIle } from './ui/ile-bureau.js';
import { estModeCompte, getApercu, getConfigLivraison, getUtilisateur } from './auth.js';
// Audit ARC-04 : import dynamique (planning-actions importe déjà ce module : plus de cycle).
const openPlanning = () => import('./planning-actions.js').then((m) => m.openPlanning());
// Perf : equipe-actions, voir-en-tant-que et menubar (bureau) sont chargés à la demande.
const ouvrirEquipe = () => import('./equipe-actions.js').then((m) => m.ouvrirEquipe());
import { invalidateMapSize, recadrerPointsBureau } from './map.js';
import { initFenetresBureau } from './lg-windows.js';
import { initForfait, majForfait } from './forfait.js';
const ouvrirSelecteurApercu = () => import('./voir-en-tant-que.js').then((m) => m.ouvrirSelecteurApercu());
let moduleApercu = null;
/** Le bandeau « Voir en tant que » n'existe que pendant un aperçu : le module ne se charge pas avant. */
function majBandeauApercu() {
  if (moduleApercu) { moduleApercu.majBandeauApercu(); return; }
  if (getApercu() === null) { document.body.classList.remove('apercu-actif'); return; }
  void import('./voir-en-tant-que.js').then((m) => { moduleApercu = m; m.majBandeauApercu(); });
}
import { majChauffeurLg } from './chauffeur-lg.js';
let moduleBarreMenus = null;
let chargementBarreMenus = null;
/** Barre de menus : réservée au bureau, chargée seulement quand le compte est admin ou dispatcher. */
function majBarreMenus(state, compteurs) {
  if (moduleBarreMenus) { moduleBarreMenus.majBarreMenus(state, compteurs); return; }
  if (!estBureau() || chargementBarreMenus) return;
  chargementBarreMenus = import('./menubar.js').then((m) => {
    moduleBarreMenus = m;
    m.initBarreMenus();
    m.majBarreMenus(getState(), compteursBureau);
  }).catch(() => { chargementBarreMenus = null; });
}
import { SCREENS, getState, setState } from './state.js';
import {
  animerEntreeNotification,
  animerSortieNotification,
  attacherGlisserNotification,
  attacherInteractionsDock,
} from './lg-animations.js';
import { activiteCourante, estOuvert, etatModule, titreUnite } from './activite-config.js';

/** Écrans présentés dans la fenêtre « bureau » (design LG). */
export const ECRANS_BUREAU = new Set([
  SCREENS.PLANNING,
  SCREENS.AFFECTATION,
  SCREENS.PROBLEMES,
  SCREENS.TOURTYPES,
  SCREENS.TOURTYPE,
  SCREENS.ADDPOINT,
  SCREENS.IMPORTREVIEW,
  SCREENS.EQUIPE,
  SCREENS.RGPD,
  SCREENS.SETTINGS,
  SCREENS.EN_DIRECT,
  SCREENS.HISTORIQUE,
  SCREENS.STATISTIQUES,
  SCREENS.POINTS,
  SCREENS.REPARTITION,
  SCREENS.TOURNEE_LIBRE,
  SCREENS.ACTIVITE,
  SCREENS.PARAMETRES_LIVRAISON,
  SCREENS.DEROULE,
  SCREENS.PRODUITS,
  SCREENS.COLIS,
  SCREENS.CONSIGNES,
]);

/** Écrans partagés entre chauffeur et bureau (déplacés dans #bureau-root au besoin). */
const ECRANS_PARTAGES = [
  'tourtypes-screen',
  'tourtype-screen',
  'addpoint-screen',
  'importreview-screen',
  'rgpd-screen',
  'settings-screen',
  'produits-screen',
  'colis-screen',
  'consignes-screen',
];

/** L'utilisateur connecté est un administrateur ou un dispatcher. */
export function estBureau() {
  const utilisateur = getUtilisateur();
  return utilisateur !== null && (utilisateur.role === 'admin' || utilisateur.role === 'dispatcher');
}

/** Icônes SVG copiées mot pour mot depuis Planning.html (lignes 70-78). */
const GLYPHES = {
  administration: '<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4.500-3.200 7.700-8 9-4.800-1.300-8-4.500-8-9V6zM8.500 12l2.500 2.500 4.500-5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  planning: '<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16.5" rx="3.5" fill="#fff"/><path d="M3 9.5h18" stroke="#0A6CE0" stroke-width="1.6"/><g fill="#0A6CE0"><rect x="6" y="12" width="3" height="3" rx=".8"/><rect x="10.5" y="12" width="3" height="3" rx=".8"/><rect x="15" y="12" width="3" height="3" rx=".8"/><rect x="6" y="16" width="3" height="3" rx=".8"/><rect x="10.5" y="16" width="3" height="3" rx=".8"/></g></svg>',
  repartition: '<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="12" r="2.3" fill="#fff"/><path d="M7.5 12h3.5c2 0 3-5.5 6.5-5.5H19M7.5 12H19M7.5 12h3.5c2 0 3 5.5 6.5 5.5H19" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="19" cy="6.5" r="1.8" fill="#fff"/><circle cx="19" cy="12" r="1.8" fill="#fff"/><circle cx="19" cy="17.5" r="1.8" fill="#fff"/></svg>',
  endirect: '<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s-7-6.4-7-12a7 7 0 0 1 14 0c0 5.6-7 12-7 12z" fill="#fff"/><circle cx="12" cy="10" r="2.6" fill="#D11F2B"/></svg>',
  produits: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12"/></svg>',
  colis: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>',
  consignes: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h10c1.4 2.6 2 5.6 2 9s-.6 6.4-2 9H7c-1.4-2.6-2-5.6-2-9s.6-6.4 2-9z"/><path d="M5.3 8h13.4M5.3 16h13.4"/></svg>',
  tournees: ICONE_TOURNEES_SVG,
  // V1.3.x : Historique — horloge avec flèche circulaire.
  historique: '<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.6 12a7.4 7.4 0 1 0 2.2-5.3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><path d="M4 4.2v4.3h4.3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 8v4.4l3 1.8" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>',
  equipe: '<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.5" r="3.4" fill="#fff"/><path d="M2.5 20c.6-3.8 3.2-5.6 6.5-5.6s5.9 1.8 6.5 5.6z" fill="#fff"/><circle cx="17" cy="9.5" r="2.7" fill="#fff" opacity=".85"/><path d="M16 14.5c3 .1 5 1.9 5.5 5.5h-4.2c-.3-2.2-1.2-4-2.6-5z" fill="#fff" opacity=".85"/></svg>',
  stats: '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="12" width="4" height="8" rx="1" fill="#fff"/><rect x="10" y="7" width="4" height="13" rx="1" fill="#fff"/><rect x="16" y="4" width="4" height="16" rx="1" fill="#fff"/></svg>',
  points: '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9l1.5-5h13L20 9v11H4z" fill="#fff"/><path d="M10 20v-5h4v5" fill="#F59E0B"/></svg>',
  importer: '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6z" fill="#fff"/><path d="M9 12h6M9 15h6M9 18h4" stroke="#1E9E43" stroke-width="1.6"/></svg>',
  voir: '<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M1.8 12C4 7.6 7.7 5.2 12 5.2s8 2.4 10.2 6.8C20 16.4 16.3 18.8 12 18.8S4 16.4 1.8 12z" fill="#fff"/><circle cx="12" cy="12" r="3.9" fill="#0E8F9C"/><circle cx="12" cy="12" r="1.7" fill="#fff"/></svg>',
  reglages: '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>',
};

// Ordre demandé le 05/12 : Points, Tournées, Planning, Répartir, En direct, Équipe,
// Statistiques, Importer, Réglages ; puis, après un séparateur, « Voir en tant que »
// (remplace « Ma tournée »). V1.3.x : « Historique » juste après « En direct ».
const DESTINATIONS = [
  { cle: 'points', nom: 'Points', ecran: SCREENS.POINTS },
  { cle: 'tournees', nom: 'Tournées', ecran: SCREENS.TOURTYPES },
  { cle: 'planning', nom: 'Planning', ecran: SCREENS.PLANNING },
  { cle: 'repartition', nom: 'Répartir', ecran: SCREENS.REPARTITION },
  { cle: 'endirect', nom: 'En direct', ecran: SCREENS.EN_DIRECT },
  { cle: 'produits', nom: 'Produits', ecran: SCREENS.PRODUITS },
  { cle: 'consignes', nom: 'Consignes', ecran: SCREENS.CONSIGNES },
  { cle: 'colis', nom: 'Colis', ecran: SCREENS.COLIS },
  { cle: 'historique', nom: 'Historique', ecran: SCREENS.HISTORIQUE },
  { cle: 'equipe', nom: 'Équipe', ecran: SCREENS.EQUIPE },
  { cle: 'stats', nom: 'Statistiques', ecran: SCREENS.STATISTIQUES },
  { cle: 'importer', nom: 'Importer', ecran: SCREENS.IMPORTREVIEW },
  { cle: 'reglages', nom: 'Réglages', ecran: SCREENS.SETTINGS },
  { cle: 'voir', nom: 'Voir en tant que', ecran: null, separe: true },
  { cle: 'administration', nom: 'Administration', ecran: null },
];

let dock = null;
let depotDock = true;
let dernierEcranBureau = SCREENS.TOURTYPES;
let etaitBureau = null;
let compteursBureau = { points: null, tournees: null, problemes: null };
let timerCompteursDock = null;

const PASTILLES_DOCK = {
  planning: 'rouge',
  points: 'gris',
  tournees: 'gris',
};

/** Formate un compteur de pastille du Dock (plafonné à « 999+ »). */
export function formaterPastilleDock(valeur) {
  const n = Math.max(0, Math.floor(Number(valeur) || 0));
  if (n <= 0) return '';
  return n > 999 ? '999+' : String(n);
}

function mettreAJourPastille(cle, nomBase, valeur, nomSingulier, nomPluriel) {
  if (!dock) return;
  const item = dock.querySelector(`.di[data-cle="${cle}"]`);
  const badge = item?.querySelector('.dock-badge');
  if (!item || !badge) return;

  const n = Math.max(0, Math.floor(Number(valeur) || 0));
  const texte = formaterPastilleDock(n);
  const precedent = badge.dataset.valeur ?? '';

  if (n > 0) {
    badge.textContent = texte;
    badge.hidden = false;
    badge.dataset.valeur = String(n);
    const libelle = nomSingulier
      ? `${nomBase} (${n} ${n > 1 ? nomPluriel : nomSingulier})`
      : `${nomBase} (${n})`;
    item.setAttribute('aria-label', libelle);

    if (precedent !== '' && precedent !== String(n)) {
      badge.classList.remove('dock-badge--pop');
      void badge.offsetWidth;
      badge.classList.add('dock-badge--pop');
    }
  } else {
    badge.textContent = '';
    badge.hidden = true;
    badge.dataset.valeur = '0';
    item.setAttribute('aria-label', nomBase);
  }
}

let timerReessaiCompteurs = null;

/** Derniers compteurs reçus pour les pastilles du Dock. */
export function getCompteursBureau() {
  return { ...compteursBureau };
}

/** Applique les compteurs `{ points, tournees, problemes }` aux 3 pastilles du Dock bureau. */
export function appliquerCompteursDock(compteurs) {
  if (!compteurs || typeof compteurs !== 'object') return;
  if ('problemes' in compteurs) {
    if (compteurs.problemes === null) {
      compteursBureau.problemes = 0;
      mettreAJourPastille('planning', 'Planning', 0, 'problème', 'problèmes');
    } else {
      compteursBureau.problemes = Number(compteurs.problemes) || 0;
      mettreAJourPastille('planning', 'Planning', compteursBureau.problemes, 'problème', 'problèmes');
    }
  }
  if ('points' in compteurs) {
    if (compteurs.points === null) {
      compteursBureau.points = 0;
      mettreAJourPastille('points', 'Points', 0, null, null);
    } else {
      compteursBureau.points = Number(compteurs.points) || 0;
      mettreAJourPastille('points', 'Points', compteursBureau.points, null, null);
    }
  }
  if ('tournees' in compteurs) {
    if (compteurs.tournees === null) {
      compteursBureau.tournees = 0;
      mettreAJourPastille('tournees', 'Tournées', 0, null, null);
    } else {
      compteursBureau.tournees = Number(compteurs.tournees) || 0;
      mettreAJourPastille('tournees', 'Tournées', compteursBureau.tournees, null, null);
    }
  }
  majBarreMenus(null, compteursBureau);
}

/** Recharge les compteurs du Dock bureau depuis `bureau.compteurs`. */
export async function rafraichirCompteursDock(estReessai = false) {
  if (!estBureau()) return null;
  if (timerReessaiCompteurs !== null) {
    window.clearTimeout(timerReessaiCompteurs);
    timerReessaiCompteurs = null;
  }
  try {
    const data = await apiRequest('bureau.compteurs', {});
    appliquerCompteursDock(data);
    return data;
  } catch (erreur) {
    console.warn('[Dock] compteurs indisponibles', erreur);
    if (!estReessai) {
      timerReessaiCompteurs = window.setTimeout(() => {
        timerReessaiCompteurs = null;
        void rafraichirCompteursDock(true);
      }, 15000);
    }
    return null;
  }
}

/** Clé d'icône du Dock associée à un écran bureau. */
export function cleDockPourEcran(ecran) {
  if (ecran === SCREENS.AFFECTATION || ecran === SCREENS.TOURNEE_LIBRE || ecran === SCREENS.PROBLEMES) return 'planning';
  if (ecran === SCREENS.TOURTYPE || ecran === SCREENS.ADDPOINT) return 'tournees';
  if (ecran === SCREENS.RGPD || ecran === SCREENS.ACTIVITE || ecran === SCREENS.PARAMETRES_LIVRAISON || ecran === SCREENS.DEROULE) return 'reglages';
  return DESTINATIONS.find((d) => d.ecran === ecran)?.cle ?? null;
}

/** Élément DOM du Dock bureau (ou null s'il n'est pas encore monté). */
export function getDockElement() {
  return dock;
}

/** Barre de titre .tb des fenêtres du bureau (46 px, titre 17 px 700, sans bouton ×). */
export function barreTitre({ titre, droite = null }) {
  return el('div', { className: 'tb' }, [
    el('span', { className: 'tb-title', text: titre }),
    droite,
  ]);
}

/** Retourne au dernier écran bureau ouvert (depuis « Ma tournée »). */
export function revenirAuBureau() {
  setState({ screen: dernierEcranBureau || SCREENS.TOURTYPES });
}

/** Bouton verre « ‹ Bureau » affiché en haut à gauche dans « Ma tournée ». */
export function boutonRetourBureau() {
  const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chev.setAttribute('width', '18');
  chev.setAttribute('height', '18');
  chev.setAttribute('viewBox', '0 0 24 24');
  chev.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M15 5l-7 7 7 7');
  path.setAttribute('stroke', '#0A0A0A');
  path.setAttribute('stroke-width', '2.4');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke-linecap', 'round');
  chev.append(path);
  return el('button', {
    type: 'button',
    className: 'lg pill lg-back-bureau',
    attrs: { 'aria-label': 'Retour au bureau' },
    on: { click: revenirAuBureau },
  }, [chev, document.createTextNode('Bureau')]);
}

function marquerFenetres() {
  for (const section of document.querySelectorAll('section.screen')) {
    if (section.id === 'login-screen' || section.id === 'affectation-screen') continue;
    section.classList.add('win');
  }
}

let notificationTimer = 0;

/**
 * Affiche une notification Liquid Glass dans #bureau-root.
 * duree = 0 : reste affichée jusqu'à l'action ou la fermeture par l'appelant.
 * Renvoie une fonction qui ferme la notification.
 */
export function notifierBureau(message, { ton = 'success', detail = '', duree = 2200, actionLabel = null, onAction = null } = {}) {
  if (ileBureauActive()) {
    const estDanger = ton === 'danger' || ton === 'warning';
    const tonIle = estDanger ? 'erreur' : ton === 'success' ? 'succes' : 'info';
    const avecAction = Boolean(actionLabel && typeof onAction === 'function');
    return notifierIle({
      type: avecAction ? 'action' : tonIle,
      ton: avecAction ? tonIle : undefined,
      titre: String(message ?? ''),
      detail: detail ? String(detail) : '',
      duree: Number(duree) === 0 ? 0 : (avecAction ? Math.max(1000, Number(duree) || 5000) : Math.max(1000, Number(duree) || 2200)),
      action: avecAction ? { libelle: String(actionLabel), onClick: () => { void onAction(); } } : null,
    });
  }
  const bureauRoot = document.getElementById('bureau-root');
  if (!bureauRoot) return () => {};
  const existante = bureauRoot.querySelector('.lg-notification[data-bureau-toast="1"]');
  existante?.remove();
  if (notificationTimer) {
    window.clearTimeout(notificationTimer);
    notificationTimer = 0;
  }
  const estDanger = ton === 'danger' || ton === 'warning';
  const badge = el('span', { className: 'lg-notification__badge', attrs: { 'aria-hidden': 'true' } });
  badge.innerHTML = estDanger
    ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M12 7v7M12 17.5h.01"/></svg>'
    : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
  const copy = el('div', { className: 'lg-notification__copy' }, [
    el('div', { className: 'lg-notification__text', text: String(message ?? '') }),
    detail ? el('div', { className: 'lg-notification__detail', text: String(detail) }) : null,
  ]);
  const children = [badge, copy];
  let carte;
  const fermerNotification = () => {
    if (notificationTimer) {
      window.clearTimeout(notificationTimer);
      notificationTimer = 0;
    }
    animerSortieNotification(carte, () => carte.remove());
  };
  if (actionLabel && typeof onAction === 'function') {
    children.push(el('button', {
      className: 'lg-notification__action',
      attrs: { type: 'button' },
      text: String(actionLabel),
      on: {
        click: () => {
          fermerNotification();
          void onAction();
        },
      },
    }));
  }
  carte = el('div', {
    className: `lg lg-notification${estDanger ? ' lg-notification--danger' : ' lg-notification--success'}`,
    dataset: { bureauToast: '1' },
    attrs: { role: estDanger ? 'alert' : 'status', 'aria-live': estDanger ? 'assertive' : 'polite' },
  }, children);
  bureauRoot.append(carte);
  attacherGlisserNotification(carte, () => carte.remove());
  animerEntreeNotification(carte);
  if (Number(duree) === 0) return fermerNotification;
  notificationTimer = window.setTimeout(() => {
    notificationTimer = 0;
    animerSortieNotification(carte, () => carte.remove());
  }, Math.max(1000, Number(duree) || 2200));
  return fermerNotification;
}

function construireDock() {
  const bureauRoot = document.getElementById('bureau-root');
  if (!bureauRoot) return;
  dock = el('nav', { className: 'lg dock', attrs: { id: 'lg-dock', 'aria-label': 'Dock' } });
  for (const destination of DESTINATIONS) {
    if (destination.separe) dock.append(el('span', { className: 'dock-sep', attrs: { 'aria-hidden': 'true' } }));
    const ic = el('span', { className: `ic ic--${destination.cle}` });
    ic.innerHTML = GLYPHES[destination.cle];
    const tonPastille = PASTILLES_DOCK[destination.cle];
    if (tonPastille) {
      ic.append(el('span', {
        className: `dock-badge dock-badge--${tonPastille}`,
        attrs: { hidden: 'hidden', 'aria-hidden': 'true' },
      }));
    }
    const item = el('button', {
      type: 'button',
      className: 'di',
      dataset: { cle: destination.cle },
      attrs: { 'aria-label': destination.nom },
      on: {
        click: () => {
          if (destination.cle === 'voir') {
            void ouvrirSelecteurApercu();
            return;
          }
          if (destination.cle === 'planning') {
            openPlanning();
            return;
          }
          if (destination.cle === 'endirect') {
            setState({ screen: SCREENS.EN_DIRECT, enDirectDetailId: null });
            return;
          }
          if (destination.cle === 'historique') {
            void import('./screens/historique.js').then((m) => m.ouvrirHistorique());
            return;
          }
          if (destination.cle === 'equipe') {
            ouvrirEquipe();
            return;
          }
          if (destination.cle === 'administration') {
            void import('./administration.js').then((m) => m.ouvrirAdministration());
            return;
          }
          setState({ screen: destination.ecran });
        },
      },
    }, [
      ic,
      document.createTextNode(destination.nom),
      el('i', { className: 'di__dot', attrs: { 'aria-hidden': 'true' } }),
    ]);
    dock.append(item);
  }
  bureauRoot.append(dock);
  majVisibiliteProduitsDock();
  window.addEventListener('pl:livraison-config', majVisibiliteProduitsDock);
  attacherInteractionsDock(dock);
}

function majVisibiliteProduitsDock() {
  if (!dock) return;
  const item = dock.querySelector('.di[data-cle="produits"]');
  if (!item) return;
  item.hidden = !getConfigLivraison()?.activite || etatModule('produits') === 'absent';
  const colis = dock.querySelector('.di[data-cle="colis"]');
  if (colis) {
    colis.hidden = !getConfigLivraison()?.activite || etatModule('unites') === 'absent';
    // Le nom suit l'activité (« Collectes ») ou l'unité (« Colis », « Bacs », « Palettes »).
    const libDock = estOuvert('demandes') ? (activiteCourante().nom_court || 'Collectes') : titreUnite();
    colis.setAttribute('aria-label', libDock);
    for (const noeud of colis.childNodes) if (noeud.nodeType === Node.TEXT_NODE) noeud.textContent = libDock;
  }
  const consignes = dock.querySelector('.di[data-cle="consignes"]');
  // Avec des réserves (palettes), les soldes sont l'onglet « Supports » : pas d'icône en double.
  if (consignes) consignes.hidden = !getConfigLivraison()?.activite || etatModule('consignes') === 'absent' || etatModule('reserves') !== 'absent';
}

function majDock(ecran) {
  if (dock === null) return;
  const cleNom = cleDockPourEcran(ecran);
  const cle = cleNom ? DESTINATIONS.find((d) => d.cle === cleNom) ?? null : null;
  for (const item of dock.querySelectorAll('.di')) {
    const actif = cle !== null && item.dataset.cle === cle.cle;
    if (actif) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  const actif = cle === null ? null : dock.querySelector(`.di[data-cle="${cle.cle}"]`);
  if (actif === null) return;
  const gauche = actif.offsetLeft;
  const droite = gauche + actif.offsetWidth;
  const visibleDebut = dock.scrollLeft + 14;
  const visibleFin = dock.scrollLeft + dock.clientWidth - 14;
  if (gauche < visibleDebut || droite > visibleFin) {
    const cible = gauche - (dock.clientWidth - actif.offsetWidth) / 2;
    const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    dock.scrollTo({ left: Math.max(0, cible), behavior: depotDock || reduit ? 'auto' : 'smooth' });
  }
  depotDock = false;
}

/** Place les écrans partagés dans #bureau-root en mode bureau, ou dans body en mode chauffeur. */
function synchroniserConteneurEcrans(bureau) {
  const bureauRoot = document.getElementById('bureau-root');
  if (!bureauRoot) return;
  for (const id of ECRANS_PARTAGES) {
    const node = document.getElementById(id);
    if (!node) continue;
    if (bureau) {
      if (node.parentElement !== bureauRoot) {
        if (dock && dock.parentElement === bureauRoot) bureauRoot.insertBefore(node, dock);
        else bureauRoot.append(node);
      }
    } else if (node.parentElement === bureauRoot) {
      bureauRoot.parentElement?.insertBefore(node, bureauRoot);
    }
  }
}

/** Masque ou rétablit les éléments chauffeur (en dehors de #bureau-root). */
function synchroniserDomChauffeur(masquer) {
  for (const id of ['app-header', 'install-root', 'island-root']) {
    const node = document.getElementById(id);
    if (node) node.hidden = masquer;
  }
  const pointSheet = document.getElementById('point-sheet-root');
  if (pointSheet && masquer) pointSheet.hidden = true;
  const offline = document.getElementById('offline-banner');
  if (offline && masquer) offline.hidden = true;
  const demo = document.getElementById('demo-root');
  if (demo) demo.hidden = masquer || estModeCompte() || getUtilisateur() !== null;
  if (masquer) clearIsland();
  else viderIle();
}

export function initLiquidGlass() {
  marquerFenetres();
  construireDock();
  initForfait();
  // Ordinateur : fenêtres déplaçables, réductibles et redimensionnables (façon macOS).
  initFenetresBureau({ recadrer: () => window.requestAnimationFrame(recadrerPointsBureau) });

  if (typeof window !== 'undefined') {
    window.addEventListener('pl:compteurs-dirty', () => {
      if (estBureau()) void rafraichirCompteursDock();
    });
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && estBureau()) {
          void rafraichirCompteursDock();
        }
      });
    }
    if (!timerCompteursDock) {
      timerCompteursDock = window.setInterval(() => {
        if (estBureau() && document.visibilityState === 'visible') {
          void rafraichirCompteursDock();
        }
      }, 60_000);
      timerCompteursDock?.unref?.();
    }
  }
}

/** Applique l'isolation #bureau-root, le masquage chauffeur, les classes et le Dock. */
export function majModeBureau(state) {
  majBandeauApercu();
  const userBureau = estBureau();
  const bureau = userBureau && ECRANS_BUREAU.has(state.screen);
  const auth = state.screen === SCREENS.LOGIN || state.screen === SCREENS.PASSWORD;

  if (bureau && state.screen !== SCREENS.AFFECTATION) {
    dernierEcranBureau = state.screen;
  }

  document.body.classList.toggle('role-bureau', bureau);
  document.body.classList.toggle('lg-auth', auth);
  document.body.classList.toggle('bureau-chauffeur', userBureau && !bureau && !auth);

  const bureauRoot = document.getElementById('bureau-root');
  if (bureauRoot) {
    synchroniserConteneurEcrans(bureau);
    bureauRoot.hidden = !bureau;
  }

  const enDirect = document.getElementById('endirect-screen');
  const afficherDetail = enDirect?.dataset.ecran === 'suividetail';
  const equipe = document.getElementById('equipe-screen');
  if (equipe) equipe.dataset.ecran = state.compteSheet ? 'utilisateur' : 'equipe';
  if (bureauRoot) {
    const floatBar = bureauRoot.querySelector('.tt-float-bar');
    if (floatBar) floatBar.hidden = !bureau || state.screen !== SCREENS.TOURTYPE;
    const sdBack = bureauRoot.querySelector('.sd-float-back');
    if (sdBack) sdBack.hidden = !bureau || state.screen !== SCREENS.EN_DIRECT || !afficherDetail;
    const sdNotif = bureauRoot.querySelector('.sd-notif');
    if (sdNotif && (!bureau || state.screen !== SCREENS.EN_DIRECT || afficherDetail)) {
      sdNotif.hidden = true;
    }
  }

  synchroniserDomChauffeur(bureau || auth);
  // V1.3.2 : interface chauffeur Liquid Glass (Dock, fenêtre de verre) hors bureau et connexion.
  majChauffeurLg(state, !bureau && !auth);

  if (etaitBureau !== bureau) {
    etaitBureau = bureau;
    invalidateMapSize();
    if (bureau) {
      void rafraichirCompteursDock();
    }
  }

  if (bureau) {
    majDock(state.screen);
  }
  majBarreMenus(state, compteursBureau);
  majForfait();
  const administration = dock?.querySelector('.di[data-cle="administration"]');
  if (administration) administration.hidden = getUtilisateur()?.proprietaire !== true;
}
