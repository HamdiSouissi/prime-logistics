import { clear, el, icon } from './ui/dom.js';
import {
  initMap, renderMap, fitCurrentBounds, setUserLocation, centerOnUser, refreshMapInsets,
  startFollowUser, stopFollowUser, isFollowingUser, getPosition,
  latLngFromPointer,
} from './map.js';
import {
  SCREENS, applyDemoScenario, getDemoScenarios, getState, setState, subscribe,
} from './state.js';
import {
  getRecord, loadLocalState, saveLocalState, loadLiveTour, saveLiveTour, loadSettings,
} from './storage.js';
import { plannedDeparture } from './core/prediction.js';
import { recomputeTotals, restoreTour } from './live-tour.js';
import { renderHome, planTour } from './screens/home.js';
import { renderTour } from './screens/tour.js';
import { renderLive } from './screens/live.js';
import { renderLogin } from './screens/login.js';
import { demarrerSynchroCatalogue } from './livraison/produits.js';
import {
  initLiquidGlass, majModeBureau, ECRANS_BUREAU, estBureau, boutonRetourBureau,
  cleDockPourEcran, getDockElement, rafraichirCompteursDock,
} from './liquid-glass.js';
import {
  animerContenuFenetre, animerEntreeBureau, animerFermetureFeuille,
  animerOuvertureEchelle, animerOuvertureFeuille, animerTransitionDock,
  consommerEntreeDepuisConnexion, estEnSortieBureau, terminerNavigationEnCours,
} from './lg-animations.js';
import {
  animerTransitionSousPageReglages, estChauffeurLg, estSousPageReglages,
  memoriserScrollReglages, restaurerScrollReglages,
} from './chauffeur-lg.js';
import { applyAuthOutcome, chargerConfigLivraison, demanderStockagePersistant, estModeCompte, getApercu, getUtilisateur, initAuth } from './auth.js';
import { leaveSummary } from './live-actions.js';
import { closeHistoryDetail, openHistory, prepareHistory } from './history-actions.js';
import { consumeReloadNotice, initPwa } from './pwa.js';
import { openRefreshSheet } from './refresh.js';
import { synchroniserNotificationsChauffeur } from './notifications.js';
import { initialiserPush, proposerNotificationsSiPertinent, synchroniserAbonnementPush } from './push.js';
import { markLoaderTask, onLoaderDone, startLoader } from './loader.js';
import { ouvrirPartage } from './share.js';
import { initInstall, offerInstall, openGuideFromQr, openInstallGuide } from './install.js';
import { configurerDockChauffeur } from './chauffeur-lg.js';
import { installButtonFeedback, playIconFeedback } from './ui/motion.js';
import { initKeyboardViewport } from './ui/keyboard.js';
import { onSheetPositionChange, releaseSheet } from './ui/sheet.js';
import { initGeolocation, requestCurrentPosition, startPositionWatch } from './geo.js';
import { demarrerConnectivite, estEnLigne, forcerReconnexion, surConnectivite } from './connectivite.js';
import { demarrerPartagePosition } from './live-position.js';
import { demarrerSuiviPoints } from './live-points.js';
import { show } from './ui/island.js';
import { apiRequest } from './api.js';
import { VERSION_APPLI } from './version.js';
import { formatHeure24 } from './ui/format.js';
import { assurerFeuilles, feuilleChargee, feuillesDuRole } from './feuilles.js';

// Perf : les écrans hors accueil du rôle se chargent à la demande (un seul import() par module,
// promesse gardée en cache). L'écran courant reste affiché tant que le nouveau n'est pas prêt.
const SOURCES = {
  add: () => import('./screens/add.js'),
  summary: () => import('./screens/summary.js'),
  history: () => import('./screens/history.js'),
  historiqueChauffeur: () => import('./screens/historique-chauffeur.js'),
  envois: () => import('./screens/envois.js'),
  settings: () => import('./screens/settings.js'),
  equipe: () => import('./screens/equipe.js'),
  rgpd: () => import('./screens/rgpd.js'),
  share: () => import('./screens/share.js'),
  failure: () => import('./screens/failure.js'),
  tourtypes: () => import('./screens/tourtypes.js'),
  tourtype: () => import('./screens/tourtype.js'),
  addpoint: () => import('./screens/addpoint.js'),
  importreview: () => import('./screens/importreview.js'),
  password: () => import('./screens/password.js'),
  planning: () => import('./screens/planning.js'),
  problemes: () => import('./screens/problemes.js'),
  affectation: () => import('./screens/affectation.js'),
  bureau: () => import('./screens/bureau.js'),
  statistiques: () => import('./screens/statistiques.js'),
  repartition: () => import('./screens/repartition.js'),
  tourneelibre: () => import('./screens/tournee-libre.js'),
  historique: () => import('./screens/historique.js'),
  activite: () => import('./screens/activite.js'),
  parametreslivraison: () => import('./screens/parametres-livraison.js'),
  deroule: () => import('./screens/deroule.js'),
  produits: () => import('./screens/produits.js'),
  colis: () => import('./screens/colis.js'),
  consignes: () => import('./screens/consignes.js'),
  preparation: () => import('./screens/preparation.js'),
  planningActions: () => import('./planning-actions.js'),
  liveDirect: () => import('./live-direct.js'),
};
const mod = {};
const promesses = {};
function chargerModule(cle) {
  if (mod[cle]) return Promise.resolve(mod[cle]);
  if (!promesses[cle]) {
    promesses[cle] = SOURCES[cle]().then((m) => { mod[cle] = m; return m; }, (erreur) => {
      delete promesses[cle]; // une nouvelle tentative reste possible (retour en ligne)
      throw erreur;
    });
  }
  return promesses[cle];
}
/** Modules nécessaires pour afficher chaque écran (home, tour, live, login : toujours chargés). */
const MODULES_ECRAN = {
  [SCREENS.ADD]: ['add'], [SCREENS.SUMMARY]: ['summary'], [SCREENS.HISTORY]: ['history'],
  [SCREENS.HISTORIQUE_CHAUFFEUR]: ['historiqueChauffeur'], [SCREENS.ENVOIS]: ['envois'],
  [SCREENS.SETTINGS]: ['settings'], [SCREENS.EQUIPE]: ['equipe'], [SCREENS.RGPD]: ['rgpd'],
  [SCREENS.SHARE]: ['share'], [SCREENS.FAILURE]: ['failure'], [SCREENS.TOURTYPES]: ['tourtypes'],
  [SCREENS.TOURTYPE]: ['tourtype'], [SCREENS.ADDPOINT]: ['addpoint'], [SCREENS.IMPORTREVIEW]: ['importreview'],
  [SCREENS.PASSWORD]: ['password'], [SCREENS.PLANNING]: ['planning', 'planningActions'],
  [SCREENS.AFFECTATION]: ['planning', 'affectation', 'planningActions'], [SCREENS.PROBLEMES]: ['problemes'],
  [SCREENS.EN_DIRECT]: ['bureau'], [SCREENS.POINTS]: ['bureau'], [SCREENS.STATISTIQUES]: ['statistiques'],
  [SCREENS.REPARTITION]: ['repartition'], [SCREENS.TOURNEE_LIBRE]: ['tourneelibre'],
  [SCREENS.HISTORIQUE]: ['historique'], [SCREENS.ACTIVITE]: ['activite'],
  [SCREENS.PARAMETRES_LIVRAISON]: ['parametreslivraison'], [SCREENS.DEROULE]: ['deroule'], [SCREENS.PRODUITS]: ['produits'], [SCREENS.COLIS]: ['colis'],
  [SCREENS.CONSIGNES]: ['consignes'],
  [SCREENS.PREPARATION]: ['preparation'],
};
/** Écrans du Dock par rôle : jamais ceux d'un autre rôle. */
function modulesDuRole() {
  const role = getUtilisateur()?.role ?? null;
  if (role === 'admin' || role === 'dispatcher') {
    return ['tourtypes', 'planningActions', 'planning', 'bureau', 'liveDirect', 'statistiques', 'historique', 'repartition', 'produits', 'colis', 'consignes', 'equipe', 'settings', 'importreview'];
  }
  if (role === 'preparateur') return ['preparation', 'settings'];
  if (role === 'chauffeur') return ['settings', 'history', 'envois', 'historiqueChauffeur', 'add', 'summary', 'failure'];
  return [];
}
/** Premier écran du rôle : chargé dès que la session est connue, avant l'affichage de l'accueil. */
function prechargerAccueilDuRole() {
  const role = getUtilisateur()?.role ?? null;
  const cle = role === 'preparateur' ? 'preparation' : (role === 'admin' || role === 'dispatcher') ? 'tourtypes' : null;
  if (cle) void chargerModule(cle).catch(() => undefined);
}
/**
 * Chauffeur et préparateur : ZXing (scan hors ligne en réserve de magasin) est mis en cache au repos, une fois par version,
 * quelle que soit la connexion (navigator.connection est absent sur Safari iOS ; connexion lente ou économie de données :
 * préchargé quand même, le scan hors ligne est critique). Jamais avant la connexion : appelée seulement quand le rôle est connu.
 */
let scanPrecharge = false;
const CLE_ZXING_PRECHARGE = 'pl-zxing-precharge';
const FICHIERS_ZXING = ['/assets/vendor/zxing/zxing-reader.js', '/assets/vendor/zxing/zxing_reader.wasm'];
function prechargerScan() {
  if (scanPrecharge || !('serviceWorker' in navigator)) return;
  const version = document.body.dataset.assetVersion || '';
  try { if (version !== '' && localStorage.getItem(CLE_ZXING_PRECHARGE) === version) return; } catch { /* stockage indisponible : on précharge */ }
  scanPrecharge = true;
  const charger = async () => {
    try {
      // Le service worker range ces fichiers dans le cache du shell au premier passage ; aucun réseau ensuite.
      await Promise.all(FICHIERS_ZXING.map((chemin) => fetch(chemin).then((reponse) => reponse.arrayBuffer())));
      // « Fait pour cette version » seulement si le service worker les a bien cached (sinon : nouvel essai au prochain démarrage).
      const cached = await Promise.all(FICHIERS_ZXING.map((chemin) => caches.match(chemin)));
      if (version !== '' && cached.every(Boolean)) localStorage.setItem(CLE_ZXING_PRECHARGE, version);
    } catch { scanPrecharge = false; }
  };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(charger, { timeout: 8000 });
  else window.setTimeout(charger, 4000);
}
/** Écrans du Dock : chargés l'un après l'autre, au repos du navigateur, sans rien afficher. */
let roleDockPrecharge = null;
function prechargerDock() {
  const role = getUtilisateur()?.role ?? null;
  if (role === null || role === roleDockPrecharge) return;
  roleDockPrecharge = role;
  if (role === 'chauffeur' || role === 'preparateur') prechargerScan();
  const file = modulesDuRole().filter((cle) => !mod[cle]);
  const repos = (rappel) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(rappel, { timeout: 2000 });
    else window.setTimeout(rappel, 2000);
  };
  const suivant = () => {
    const cle = file.shift();
    if (!cle) return;
    chargerModule(cle).catch(() => undefined).then(() => repos(suivant));
  };
  repos(suivant);
}
// Après une connexion ou « Voir en tant que » : le Dock du nouveau rôle se précharge au repos.
window.addEventListener('prime:screen-change', () => { prechargerDock(); });
let minuterieChargement = 0;
let ecranEnChargement = null;
/** Feuilles de style du rôle connecté pour cet écran (connexion et mot de passe : aucune feuille de rôle). */
function feuillesRequises(ecran) {
  if (ecran === SCREENS.LOGIN || ecran === SCREENS.PASSWORD) return [];
  const role = getUtilisateur()?.role ?? null;
  // Avant la fin du chargeur, l'accueil par défaut d'un compte bureau est masqué : pas de feuille chauffeur.
  const chargeurTermine = document.getElementById('app-loader')?.hidden === true;
  const surEcranChauffeur = !(estBureau() && ECRANS_BUREAU.has(ecran)) && !(estBureau() && ecran === SCREENS.HOME && !chargeurTermine);
  return feuillesDuRole(role, { chauffeur: surEcranChauffeur || getApercu() !== null });
}
/** Charge les modules et feuilles de l'écran demandé ; retourne true s'ils sont déjà là (rendu immédiat). */
function ecranPret(ecran) {
  const manquants = (MODULES_ECRAN[ecran] ?? []).filter((cle) => !mod[cle]);
  const feuillesManquantes = feuillesRequises(ecran).filter((nom) => !feuilleChargee(nom));
  if (manquants.length === 0 && feuillesManquantes.length === 0) return true;
  if (ecranEnChargement === ecran) return false;
  ecranEnChargement = ecran;
  // Au-delà de 300 ms seulement, l'indicateur de chargement existant apparaît.
  minuterieChargement = window.setTimeout(() => {
    if (ecranEnChargement !== ecran) return;
    roots.loading.replaceChildren(el('div', { className: 'loading-overlay', attrs: { role: 'status' } }, [
      el('div', { className: 'loading-overlay__card', text: 'Chargement…' }),
    ]));
  }, 300);
  Promise.all([...manquants.map(chargerModule), assurerFeuilles(feuillesManquantes)]).then(() => {
    window.clearTimeout(minuterieChargement);
    if (ecranEnChargement === ecran) ecranEnChargement = null;
    roots.loading.replaceChildren();
    render();
  }, () => {
    window.clearTimeout(minuterieChargement);
    ecranEnChargement = null;
    roots.loading.replaceChildren();
    show({ icon: 'warning', title: 'Écran indisponible hors connexion', duration: 5000, role: 'alert' });
    // Retour à l'écran précédent (celui encore affiché) : jamais d'écran cassé.
    const precedent = document.body.dataset.screen;
    setState({ screen: precedent && precedent !== ecran ? precedent : SCREENS.HOME });
  });
  return false;
}

const roots = {
  header: document.getElementById('app-header'),
  home: document.getElementById('home-screen'),
  add: document.getElementById('add-screen'),
  tour: document.getElementById('tour-screen'),
  live: document.getElementById('live-screen'),
  summary: document.getElementById('summary-screen'),
  history: document.getElementById('history-screen'),
  historiqueChauffeur: document.getElementById('historiquechauffeur-screen'),
  envois: document.getElementById('envois-screen'),
  preparation: document.getElementById('preparation-screen'),
  settings: document.getElementById('settings-screen'),
  failure: document.getElementById('failure-screen'),
  tourtypes: document.getElementById('tourtypes-screen'),
  tourtype: document.getElementById('tourtype-screen'),
  addpoint: document.getElementById('addpoint-screen'),
  importreview: document.getElementById('importreview-screen'),
  // V1.2 M4a : connexion et choisir son mot de passe (plein écran, sans carte).
  login: document.getElementById('login-screen'),
  password: document.getElementById('password-screen'),
  // V1.2 M4c : planning de la semaine et feuille « Affectation ».
  planning: document.getElementById('planning-screen'),
  problemes: document.getElementById('problemes-screen'),
  repartition: document.getElementById('repartition-screen'),
  tourneelibre: document.getElementById('tourneelibre-screen'),
  affectation: document.getElementById('affectation-screen'),
  // V1.2 M4d : Équipe (admin) et « Données et géolocalisation ».
  equipe: document.getElementById('equipe-screen'),
  rgpd: document.getElementById('rgpd-screen'),
  share: document.getElementById('share-screen'),
  // V1.2 Design LG : fenêtre de bureau (En direct, Statistiques, Points).
  endirect: document.getElementById('endirect-screen'),
  stats: document.getElementById('stats-screen'),
  historique: document.getElementById('historique-screen'),
  points: document.getElementById('points-screen'),
  activite: document.getElementById('activite-screen'),
  parametreslivraison: document.getElementById('parametreslivraison-screen'),
  deroule: document.getElementById('deroule-screen'),
  produits: document.getElementById('produits-screen'),
  colis: document.getElementById('colis-screen'),
  consignes: document.getElementById('consignes-screen'),
  offline: document.getElementById('offline-banner'),
  install: document.getElementById('install-root'),
  island: document.getElementById('island-root'),
  pointSheet: document.getElementById('point-sheet-root'),
  loading: document.getElementById('loading-root'),
  demo: document.getElementById('demo-root'),
};

const dataset = document.body.dataset;
let lastRecenterAt = 0;
let actionsEnAttente = 0; // V1.2 M5 : file d'envoi, lue par la capsule hors ligne

startLoader();

// Diagnostic tactile : jamais chargé en production, même si le paramètre est présent.
if (dataset.debug === '1' && dataset.env === 'dev') {
  const debugUrl = new URL('./ui/debug.js', import.meta.url);
  debugUrl.searchParams.set('v', dataset.assetVersion || 'v32');
  import(debugUrl.href).then(({ initDebug }) => initDebug()).catch(() => undefined);
}

installButtonFeedback();
initKeyboardViewport();
initLiquidGlass();
onSheetPositionChange(() => refreshMapInsets());
// V1.3.2 : Dock chauffeur (calendrier, installation) et recadrage de la carte quand la fenêtre change.
configurerDockChauffeur({ ouvrirCalendrier: openHistory, installer: openInstallGuide });
window.addEventListener('prime:chauffeur-geometrie', () => refreshMapInsets());

// Erreurs JS non gérées : île générique (au plus une fois toutes les 30 s) + remontée discrète au serveur.
let derniereIleErreur = 0;
function signalerErreurClient(erreur, { message, source = '', ligne = 0 } = {}) {
  if (erreur?.name === 'AbortError' || erreur?.code === 'NETWORK_ERROR') return;
  const maintenant = Date.now();
  if (maintenant - derniereIleErreur >= 30000) {
    derniereIleErreur = maintenant;
    show({
      icon: 'warning',
      title: 'Un problème est survenu',
      detail: 'Réessayez. Si cela continue, rechargez l’application.',
      duration: 8000,
      role: 'alert',
    });
  }
  if (!getUtilisateur()) return;
  try {
    // Jamais bloquant, jamais d'échec affiché.
    Promise.resolve(apiRequest('client.erreur', {
      message: String(message ?? erreur?.message ?? 'Erreur inattendue').slice(0, 300),
      source: String(source ?? '').slice(0, 200),
      ligne: Number(ligne) || 0,
      ecran: String(getState().screen ?? ''),
      version: VERSION_APPLI,
    })).catch(() => {});
  } catch {
    // ignoré
  }
}
window.onerror = (message, source, ligne, colonne, erreur) => {
  signalerErreurClient(erreur, { message, source, ligne });
  return false;
};
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  signalerErreurClient(reason, {
    message: reason instanceof Error ? reason.message : String(reason ?? 'Erreur inattendue'),
  });
});

// V1.1.2 D2 : le bouton localisation suit l'état « Suivi » (flèche pleine bleue / vide noire).
document.addEventListener('prime:follow-change', () => {
  document.querySelectorAll('.map-recenter').forEach((button) => paintRecenter(button));
});

initMap({
  tilesUrl: dataset.tilesUrl,
  attribution: dataset.attribution,
});
markLoaderTask('map');

// Appui long sur la carte : pose un point sans géocodage réseau (Phase 9).
const mapElement = document.getElementById('map');
let longPressTimer = 0;
let longPressOrigin = null;
let longPressFired = false;

function cancelLongPress() {
  if (longPressTimer) window.clearTimeout(longPressTimer);
  longPressTimer = 0;
  longPressOrigin = null;
}

if (mapElement) {
  mapElement.addEventListener('pointerdown', (event) => {
    const screen = getState().screen;
    if ((estBureau() && ECRANS_BUREAU.has(screen)) || screen === SCREENS.LOGIN || screen === SCREENS.PASSWORD) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    cancelLongPress();
    longPressFired = false;
    longPressOrigin = { x: event.clientX, y: event.clientY };
    longPressTimer = window.setTimeout(() => {
      longPressTimer = 0;
      const point = latLngFromPointer(event);
      if (!point) return;
      longPressFired = true;
      setState({
        screen: SCREENS.ADD,
        addTab: 'single',
        addMode: getState().addMode === 'depot' ? 'depot' : 'stop',
        pinnedPoint: point,
        singleQuery: '',
        singleStatus: 'idle',
        singleResults: [],
        selectedResult: null,
        error: null,
      });
      show({
        icon: 'pin',
        title: 'Point posé sur la carte',
        detail: 'Nommez-le puis ajoutez-le à la tournée',
        duration: 4000,
      });
    }, 550);
  });

  mapElement.addEventListener('pointermove', (event) => {
    if (longPressOrigin
      && Math.hypot(event.clientX - longPressOrigin.x, event.clientY - longPressOrigin.y) > 8) {
      cancelLongPress();
    }
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => {
    mapElement.addEventListener(type, cancelLongPress);
  });
  // WebKit affiche le menu natif après un appui long : on garde le nôtre.
  mapElement.addEventListener('contextmenu', (event) => {
    if (longPressFired) event.preventDefault();
    longPressFired = false;
  });
}

/** V1.1.2 D2 : flèche pleine bleue en mode Suivi, flèche vide noire sinon. */
function paintRecenter(button) {
  const following = isFollowingUser() && getState().screen === SCREENS.LIVE;
  button.classList.toggle('is-following', following);
  button.setAttribute('aria-pressed', String(following));
  button.setAttribute('aria-label', following ? 'Suivi de ma position activé' : 'Me localiser');
  button.setAttribute('title', following ? 'Suivi de ma position activé' : 'Me localiser');
  button.replaceChildren(icon('navigate', 20, following ? { fill: true } : {}));
}

/** Bouton rond Actualiser en verre, toujours visible côté chauffeur à gauche de Recentrer. */
function refreshButton() {
  const button = el('button', {
    type: 'button',
    className: 'icon-button map-refresh',
    attrs: { 'aria-label': 'Actualiser', title: 'Actualiser' },
    on: {
      click: () => {
        openRefreshSheet({
          onStart: () => button.classList.add('is-spinning'),
          onEnd: () => button.classList.remove('is-spinning'),
        });
      },
    },
  }, [icon('refresh', 19)]);
  return button;
}
/** Bouton flottant au-dessus du panneau : sa position suit la hauteur visible écrite par sheet.js. */
function recenterButton() {
  const button = el('button', {
    type: 'button',
    className: 'icon-button map-recenter',
    on: {
      click: async (event) => {
        playIconFeedback(event.currentTarget, 'icon-button--recentering', 420);
        const current = getState();
        const hasAddresses = Boolean(current.depot || current.stops.length > 0);
        const now = Date.now();

        // Second appui rapide : on cadre le dépôt et les arrêts au lieu de la position.
        if (hasAddresses && now - lastRecenterAt < 1500) {
          stopFollowUser();
          fitCurrentBounds();
          lastRecenterAt = 0;
          return;
        }

        // Accueil et Tournée prête : une seule position, demandée par ce toucher.
        let position = getPosition();
        if (!position) {
          try {
            position = await requestCurrentPosition();
          } catch {
            fitCurrentBounds();
            return;
          }
        }
        setUserLocation(position);
        if (!centerOnUser()) {
          fitCurrentBounds();
          return;
        }
        lastRecenterAt = now;
        // En tournée, le premier toucher passe en mode « Suivi » : la carte suit le point bleu.
        if (getState().screen === SCREENS.LIVE) startFollowUser();
      },
    },
  }, []);
  paintRecenter(button);
  return button;
}

function glassButton(label, glyph, onClick) {
  return el('button', {
    type: 'button',
    className: 'glass-bar__button',
    attrs: { 'aria-label': label, title: label },
    on: { click: onClick },
  }, [icon(glyph, 20)]);
}

/** Bouton en verre avec libellé visible (DESIGN §5.2 : « ‹ Modifier » / « Recalculer »). */
function glassButtonLabel(label, glyph, onClick) {
  return el('button', {
    type: 'button',
    className: 'glass-bar__button glass-bar__button--label',
    attrs: { 'aria-label': label, title: label },
    on: { click: onClick },
  }, [icon(glyph, 20, { stroke: 2.2 }), el('span', { className: 'glass-bar__label', text: label })]);
}

/** Pastille ronde avec l'icône de l'appli (Tournée en cours, Échec, Historique). */
function appIconButton(label, onClick) {
  return el('button', {
    type: 'button',
    className: 'glass-icon',
    attrs: { 'aria-label': label, title: label },
    on: { click: onClick },
  }, [el('img', { attrs: { src: 'assets/brand/prime-icon.svg', alt: '', width: '30', height: '30', 'aria-hidden': 'true' } })]);
}

function brandPill() {
  return el('div', { className: 'brand-pill' }, [
    el('img', { attrs: { src: 'assets/brand/prime-icon.svg', alt: '', width: '30', height: '30', 'aria-hidden': 'true' } }),
    el('span', { className: 'brand-pill__name', text: 'Prime Logistics' }),
  ]);
}

/** Pastille chrono de la tournée : « Départ 05:02 | ● 1:10:24 | 2/5 » (DESIGN §5.3). */
let chronoTimer = 0;
function liveChrono(state) {
  const tour = state.liveTour;
  if (!tour || !Array.isArray(tour.stops)) return null;
  const done = tour.stops.filter((stop) => ['done', 'failed', 'skipped'].includes(stop.status)).length;
  const clockText = (iso) => (iso ? (formatHeure24(iso) || '--:--') : '--:--');
  const elapsed = el('span', { className: 'chrono-pill__time' });
  const pauses = tour.pauses ?? {};
  // V1.1 L7 : pendant la pause, la pastille montre le temps de pause courant.
  const tick = () => {
    const end = tour.endedAt ? Date.parse(tour.endedAt) : Date.now();
    const total = tour.startedAt ? Math.max(0, Math.floor((end - Date.parse(tour.startedAt)) / 1000)) : 0;
    const h = Math.floor(total / 3600);
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const sec = String(total % 60).padStart(2, '0');
    if (tour.status === 'paused' && pauses.current?.startedAt) {
      const pausedS = Math.max(0, Math.floor((Date.now() - Date.parse(pauses.current.startedAt)) / 1000));
      const pm = String(Math.floor((pausedS % 3600) / 60)).padStart(2, '0');
      const ps = String(pausedS % 60).padStart(2, '0');
      elapsed.textContent = `❚❚ ${pm}:${ps}`;
      elapsed.classList.add('chrono-pill__time--pause');
    } else {
      elapsed.textContent = `${h}:${m}:${sec}`;
      elapsed.classList.remove('chrono-pill__time--pause');
    }
  };
  tick();
  window.clearInterval(chronoTimer);
  if (tour.status === 'in_progress' || tour.status === 'paused') chronoTimer = window.setInterval(tick, 1000);
  return el('div', { className: 'chrono-pill', attrs: { role: 'status', 'aria-label': 'Suivi de la tournée' } }, [
    el('span', { className: 'chrono-pill__muted', text: `Départ ${clockText(tour.startedAt)}` }),
    el('span', { className: 'chrono-pill__sep', attrs: { 'aria-hidden': 'true' } }),
    // V1.1.1 C5 : pendant la pause, pas de pastille verte devant le chrono.
    el('span', { className: 'chrono-pill__live' }, [
      tour.status === 'paused' ? null : el('span', { className: 'chrono-pill__dot', attrs: { 'aria-hidden': 'true' } }),
      elapsed,
    ]),
    el('span', { className: 'chrono-pill__sep', attrs: { 'aria-hidden': 'true' } }),
    el('span', { text: `${done}/${tour.stops.length}` }),
  ]);
}

function renderHeader(state) {
  clear(roots.header);
  window.clearInterval(chronoTimer);
  const screen = state.screen;
  roots.header.dataset.screen = screen;

  if (screen === SCREENS.HOME) {
    roots.header.append(estBureau() ? boutonRetourBureau() : brandPill());
    const actions = el('div', { className: 'glass-bar', attrs: { role: 'group', 'aria-label': 'Actions de l’application' } });
    // V1.2 M4b : l'encadrement (dispatcher, administrateur) a une barre à 4 boutons :
    // Planning (M4c), Historique (horloge), Réglages, Partager. Le chauffeur garde
    // la barre V1.1 (Historique au calendrier).
    const encadrement = getUtilisateur() !== null && ['admin', 'dispatcher'].includes(getUtilisateur().role);
    if (encadrement) {
      actions.append(glassButton('Planning de la semaine', 'calendar', () => { void chargerModule('planningActions').then((m) => m.openPlanning()); }));
      actions.append(glassButton('Historique des tournées', 'clock2', openHistory));
    } else {
      actions.append(glassButton('Historique des tournées', 'calendar', openHistory));
    }
    actions.append(glassButton('Réglages', 'gear', () => setState({ screen: SCREENS.SETTINGS })));
    actions.append(glassButton("Partager l'application", 'share', async (event) => {
      await playIconFeedback(event.currentTarget.closest('button'), 'icon-button--sharing', 420);
      ouvrirPartage();
    }));
    roots.header.append(actions);
  } else if (screen === SCREENS.TOUR && state.tourEdit) {
    // Mode réorganisation : pas d'action concurrente sur la carte (maquettes R2/R3).
    roots.header.append(el('div', { className: 'chrono-pill pl-edit-pill' }, [
      icon('reorder', 15, { stroke: 2.2 }),
      el('span', { text: 'Mode réorganisation' }),
    ]));
  } else if (screen === SCREENS.TOUR) {
    // DESIGN §5.2 : deux pastilles en verre séparées, « ‹ Modifier » et « Recalculer ».
    roots.header.append(glassButtonLabel('Modifier', 'chevronLeft', () => {
      setState({ screen: SCREENS.HOME, fitToken: state.fitToken + 1 });
    }));
    roots.header.append(glassButtonLabel('Recalculer', 'refresh2', () => {
      setState({ fitToken: state.fitToken + 1 });
      // Un ordre choisi par le livreur est conservé : seules les durées sont recalculées.
      const tour = getState().tour;
      if (tour?.custom && Array.isArray(tour.order) && tour.order.length > 0) {
        planTour({
          fixedOrder: tour.order,
          optimal: tour.optimal ?? null,
          affectationId: tour.affectationId ?? null,
          depot: tour.depot ?? null,
        }).catch(() => show({ icon: 'warning', title: 'Recalcul indisponible : l’ordre reste inchangé.', duration: 5000 }));
      } else {
        void planTour();
      }
    }));
  } else if (screen === SCREENS.LIVE || screen === SCREENS.FAILURE) {
    roots.header.append(appIconButton('Retour à l’accueil', () => {
      if (screen === SCREENS.FAILURE) mod.failure?.cancelFailure();
      else setState({ screen: SCREENS.HOME, highlightedStopId: null });
    }));
    const chrono = liveChrono(state);
    if (chrono) roots.header.append(chrono);
  } else if (screen === SCREENS.HISTORY) {
    roots.header.append(appIconButton('Retour à l’accueil', () => {
      if (state.historyDetail) {
        if (state.historyReturnScreen === SCREENS.HISTORIQUE_CHAUFFEUR) {
          setState({ screen: SCREENS.HISTORIQUE_CHAUFFEUR, historyDetail: null, historyReturnScreen: null, mapPreview: null, highlightedStopId: null });
        } else {
          closeHistoryDetail();
        }
      } else {
        setState({ screen: SCREENS.HOME, highlightedStopId: null });
      }
    }));
    if (state.historyDetail) {
      const detail = state.historyDetail;
      const date = detail.startedAt ? new Date(detail.startedAt) : null;
      const label = date
        ? new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date).replace('.', '')
        : 'Tournée';
      roots.header.append(el('div', { className: 'chrono-pill', text: `${label} · Tournée` }));
    }
  } else if (screen === SCREENS.SETTINGS) {
    roots.header.append(brandPill());
  } else if (screen === SCREENS.EQUIPE) {
    // V1.2 M4d : capsule « ‹ Réglages » (retour aux réglages).
    roots.header.append(glassButtonLabel('Réglages', 'chevronLeft', () => {
      setState({ screen: SCREENS.SETTINGS, compteSheet: null });
    }));
  } else if (screen === SCREENS.RGPD || screen === SCREENS.SHARE) {
    roots.header.append(glassButtonLabel('Réglages', 'chevronLeft', () => {
      setState({ screen: SCREENS.SETTINGS });
    }));
  } else if (screen === SCREENS.TOURTYPES) {
    // Capsule « ‹ Ma tournée » : retour à l'accueil (maquette T1).
    roots.header.append(glassButtonLabel('Ma tournée', 'chevronLeft', () => {
      setState({ screen: SCREENS.HOME, fitToken: state.fitToken + 1 });
    }));
  } else if (screen === SCREENS.TOURTYPE) {
    roots.header.append(glassButtonLabel('Tournées types', 'chevronLeft', () => {
      setState({ screen: SCREENS.TOURTYPES, fitToken: state.fitToken + 1 });
    }));
  } else if (screen === SCREENS.IMPORTREVIEW) {
    roots.header.append(glassButtonLabel('Tournées types', 'chevronLeft', () => {
      setState({ screen: SCREENS.TOURTYPES, importReview: null, fitToken: state.fitToken + 1 });
    }));
  }
  // Écrans Ajouter et Fin de tournée : rien sur la carte (le panneau a son bouton fermer).

  // Bouton Actualiser toujours visible sur tous les écrans chauffeur ; Recentrer sur Accueil/Tournée/Live.
  if (screen !== SCREENS.LOGIN && screen !== SCREENS.PASSWORD) {
    roots.header.append(refreshButton());
  }
  if ([SCREENS.HOME, SCREENS.TOUR, SCREENS.LIVE].includes(screen)) roots.header.append(recenterButton());
}

function renderDemoPanel(state) {
  if (!roots.demo) return;
  clear(roots.demo);
  if (dataset.env !== 'dev' || estModeCompte() || getUtilisateur() !== null) {
    roots.demo.hidden = true;
    return;
  }
  roots.demo.hidden = false;

  const panel = el('div', { className: 'demo-panel' });
  panel.append(el('button', {
    type: 'button',
    text: 'Démo ▾',
    attrs: { 'aria-expanded': String(state.demoMenuOpen) },
    on: { click: () => setState({ demoMenuOpen: !state.demoMenuOpen }) },
  }));

  if (state.demoMenuOpen) {
    const menu = el('div', { className: 'demo-panel__menu' });
    for (const [label, name] of getDemoScenarios()) {
      menu.append(el('button', {
        type: 'button',
        text: label,
        on: {
          click: () => {
            applyDemoScenario(name);
            setState({ demoMenuOpen: false });
          },
        },
      }));
    }
    panel.append(menu);
  }

  roots.demo.append(panel);
}

const RENDER_ERROR_MESSAGE = "Une erreur est survenue, retour à l'accueil";
let recoveringFromRenderError = false;
let prevCompteSheet = null;
let prevEnDirectDetailId = null;

function masquerSiNonSortant(node, cacher) {
  if (!node) return;
  if (!cacher) {
    node.classList.remove('lg-anim-exit');
    node.hidden = false;
  } else if (!estEnSortieBureau(node)) {
    node.hidden = true;
  }
}

/** Un rendu défaillant ramène à l'accueil sans laisser l'écran figé. */
function safeRender(render) {
  try {
    render();
  } catch (error) {
    console.error(error);
    if (recoveringFromRenderError) return;
    recoveringFromRenderError = true;
    show({ icon: 'warning', title: RENDER_ERROR_MESSAGE, duration: 8000, role: 'alert' });
    if (getState().screen !== SCREENS.HOME) setState({ screen: SCREENS.HOME });
    recoveringFromRenderError = false;
  }
}

function render() {
  const state = getState();
  if (!ecranPret(state.screen)) return;
  const previousScreen = document.body.dataset.screen;
  const etaitEnMaTournee = document.body.classList.contains('bureau-chauffeur');
  const bureauActif = estBureau();
  const fermerFeuilleAffecter = bureauActif
    && previousScreen === SCREENS.AFFECTATION
    && state.screen === SCREENS.PLANNING
    && !roots.affectation.hidden;
  document.body.dataset.screen = state.screen;
  if (previousScreen !== state.screen) {
    window.dispatchEvent(new CustomEvent('prime:screen-change', { detail: { screen: state.screen } }));
    if (state.screen !== SCREENS.LIVE) stopFollowUser();
    if (state.screen !== SCREENS.HOME) releaseSheet();
    terminerNavigationEnCours();
  }

  const chauffeurLg = estChauffeurLg();
  if (chauffeurLg && previousScreen === SCREENS.SETTINGS && estSousPageReglages(state.screen)) {
    memoriserScrollReglages();
  }

  roots.home.hidden = state.screen !== SCREENS.HOME;
  roots.add.hidden = state.screen !== SCREENS.ADD;
  roots.tour.hidden = state.screen !== SCREENS.TOUR;
  roots.live.hidden = state.screen !== SCREENS.LIVE;
  roots.summary.hidden = state.screen !== SCREENS.SUMMARY;
  roots.history.hidden = state.screen !== SCREENS.HISTORY;
  if (roots.historiqueChauffeur) roots.historiqueChauffeur.hidden = state.screen !== SCREENS.HISTORIQUE_CHAUFFEUR;
  if (roots.envois) roots.envois.hidden = state.screen !== SCREENS.ENVOIS;
  if (roots.preparation) roots.preparation.hidden = state.screen !== SCREENS.PREPARATION;
  masquerSiNonSortant(roots.settings, state.screen !== SCREENS.SETTINGS);
  roots.failure.hidden = state.screen !== SCREENS.FAILURE;
  masquerSiNonSortant(roots.tourtypes, state.screen !== SCREENS.TOURTYPES);
  masquerSiNonSortant(roots.tourtype, state.screen !== SCREENS.TOURTYPE);
  masquerSiNonSortant(roots.addpoint, state.screen !== SCREENS.ADDPOINT);
  masquerSiNonSortant(roots.importreview, state.screen !== SCREENS.IMPORTREVIEW);
  roots.login.hidden = state.screen !== SCREENS.LOGIN;
  roots.password.hidden = state.screen !== SCREENS.PASSWORD;
  masquerSiNonSortant(roots.planning, state.screen !== SCREENS.PLANNING && state.screen !== SCREENS.AFFECTATION);
  if (roots.problemes) masquerSiNonSortant(roots.problemes, state.screen !== SCREENS.PROBLEMES);
  masquerSiNonSortant(roots.repartition, state.screen !== SCREENS.REPARTITION); // V1.3.1
  if (roots.tourneelibre) masquerSiNonSortant(roots.tourneelibre, state.screen !== SCREENS.TOURNEE_LIBRE);
  if (!fermerFeuilleAffecter) {
    masquerSiNonSortant(roots.affectation, state.screen !== SCREENS.AFFECTATION);
  }
  masquerSiNonSortant(roots.equipe, state.screen !== SCREENS.EQUIPE);
  masquerSiNonSortant(roots.rgpd, state.screen !== SCREENS.RGPD);
  masquerSiNonSortant(roots.share, state.screen !== SCREENS.SHARE);
  masquerSiNonSortant(roots.endirect, state.screen !== SCREENS.EN_DIRECT);
  masquerSiNonSortant(roots.stats, state.screen !== SCREENS.STATISTIQUES);
  if (roots.historique) masquerSiNonSortant(roots.historique, state.screen !== SCREENS.HISTORIQUE);
  masquerSiNonSortant(roots.points, state.screen !== SCREENS.POINTS);
  if (roots.activite) masquerSiNonSortant(roots.activite, state.screen !== SCREENS.ACTIVITE);
  if (roots.parametreslivraison) masquerSiNonSortant(roots.parametreslivraison, state.screen !== SCREENS.PARAMETRES_LIVRAISON);
  if (roots.deroule) masquerSiNonSortant(roots.deroule, state.screen !== SCREENS.DEROULE);
  if (roots.produits) masquerSiNonSortant(roots.produits, state.screen !== SCREENS.PRODUITS);
  if (roots.colis) masquerSiNonSortant(roots.colis, state.screen !== SCREENS.COLIS);
  if (roots.consignes) masquerSiNonSortant(roots.consignes, state.screen !== SCREENS.CONSIGNES);
  roots.offline.hidden = !state.offline && actionsEnAttente === 0;

  clear(roots.loading);

  safeRender(() => renderHeader(state));
  safeRender(() => renderDemoPanel(state));

  if (state.screen === SCREENS.HOME) safeRender(() => renderHome(roots.home, state));
  if (state.screen === SCREENS.ADD) {
    safeRender(() => {
      mod.add.renderAdd(roots.add, state);
      mod.add.focusAddressInput(roots.add, state);
    });
  }
  if (state.screen === SCREENS.TOUR) safeRender(() => renderTour(roots.tour, state));
  if (state.screen === SCREENS.LIVE) safeRender(() => renderLive(roots.live, state));
  if (state.screen === SCREENS.SUMMARY) safeRender(() => mod.summary.renderSummary(roots.summary, state));
  if (state.screen === SCREENS.HISTORY) safeRender(() => mod.history.renderHistory(roots.history, state));
  if (state.screen === SCREENS.HISTORIQUE_CHAUFFEUR && roots.historiqueChauffeur) {
    safeRender(() => mod.historiqueChauffeur.renderHistoriqueChauffeur(roots.historiqueChauffeur, state));
  }
  if (state.screen === SCREENS.ENVOIS && roots.envois) {
    safeRender(() => mod.envois.renderEnvois(roots.envois, state));
  }
  if (state.screen === SCREENS.PREPARATION && roots.preparation) {
    safeRender(() => mod.preparation.renderPreparation(roots.preparation));
  }
  if (state.screen === SCREENS.SETTINGS) {
    safeRender(() => mod.settings.renderSettings(roots.settings, state));
    if (chauffeurLg && estSousPageReglages(previousScreen)) restaurerScrollReglages();
  }
  if (state.screen === SCREENS.FAILURE) safeRender(() => mod.failure.renderFailure(roots.failure, state));
  if (state.screen === SCREENS.TOURTYPES) safeRender(() => mod.tourtypes.renderTourTypes(roots.tourtypes, state));
  if (state.screen !== SCREENS.TOURTYPES) mod.tourtypes?.quitterTourTypes();
  if (state.screen === SCREENS.TOURTYPE) safeRender(() => mod.tourtype.renderTourTypeDetail(roots.tourtype, state));
  if (state.screen === SCREENS.ADDPOINT) safeRender(() => mod.addpoint.renderAddPoint(roots.addpoint, state));
  if (state.screen === SCREENS.IMPORTREVIEW) safeRender(() => mod.importreview.renderImportReview(roots.importreview, state));
  if (state.screen === SCREENS.LOGIN) safeRender(() => renderLogin(roots.login, state));
  else if (roots.login.childElementCount > 0) clear(roots.login);
  if (state.screen === SCREENS.PASSWORD) safeRender(() => mod.password.renderPassword(roots.password, state));
  else if (roots.password.childElementCount > 0) clear(roots.password);
  if (state.screen === SCREENS.EQUIPE) safeRender(() => mod.equipe.renderEquipe(roots.equipe, state));
  if (state.screen === SCREENS.RGPD) safeRender(() => mod.rgpd.renderRgpd(roots.rgpd, state));
  if (state.screen === SCREENS.SHARE) safeRender(() => mod.share.renderShare(roots.share, state));
  if (state.screen === SCREENS.EN_DIRECT) safeRender(() => mod.bureau.renderEnDirect(roots.endirect, state));
  if (state.screen !== SCREENS.EN_DIRECT) mod.liveDirect?.arreterEnDirect(); // V1.3 : aucun appel en arrière-plan.
  if (state.screen === SCREENS.STATISTIQUES) safeRender(() => mod.statistiques.renderStatistiques(roots.stats, state));
  if (state.screen === SCREENS.HISTORIQUE && roots.historique) safeRender(() => mod.historique.renderHistorique(roots.historique, state));
  if (state.screen !== SCREENS.HISTORIQUE) mod.historique?.quitterHistorique();
  if (state.screen === SCREENS.POINTS) safeRender(() => mod.bureau.renderPoints(roots.points, state));
  if (state.screen === SCREENS.ACTIVITE && roots.activite) safeRender(() => mod.activite.renderActivite(roots.activite));
  if (state.screen === SCREENS.PARAMETRES_LIVRAISON && roots.parametreslivraison) {
    safeRender(() => mod.parametreslivraison.renderParametresLivraison(roots.parametreslivraison));
  }
  if (state.screen === SCREENS.DEROULE && roots.deroule) {
    safeRender(() => mod.deroule.renderDeroule(roots.deroule));
  } else {
    void mod.deroule?.quitterDeroule?.();
  }
  if (state.screen === SCREENS.PRODUITS && roots.produits) {
    safeRender(() => mod.produits.renderProduits(roots.produits));
  }
  if (state.screen === SCREENS.COLIS && roots.colis) safeRender(() => mod.colis.renderColis(roots.colis));
  else mod.colis?.quitterColis?.();
  if (state.screen === SCREENS.CONSIGNES && roots.consignes) safeRender(() => mod.consignes.renderConsignes(roots.consignes));
  else mod.consignes?.quitterConsignes?.();
  if (state.screen === SCREENS.REPARTITION) safeRender(() => mod.repartition.renderRepartition(roots.repartition, state));
  if (state.screen !== SCREENS.REPARTITION) mod.repartition?.quitterRepartition();
  if (state.screen === SCREENS.TOURNEE_LIBRE && roots.tourneelibre) safeRender(() => mod.tourneelibre.renderTourneeLibre(roots.tourneelibre, state));
  if (state.screen !== SCREENS.TOURNEE_LIBRE) mod.tourneelibre?.quitterTourneeLibre();
  if (state.screen === SCREENS.PLANNING || state.screen === SCREENS.AFFECTATION) {
    safeRender(() => mod.planning.renderPlanning(roots.planning, state));
  }
  if (state.screen === SCREENS.PROBLEMES && roots.problemes) safeRender(() => mod.problemes.renderProblemes(roots.problemes, state));
  if (state.screen === SCREENS.AFFECTATION) safeRender(() => mod.affectation.renderAffectation(roots.affectation, state));

  // V1.2 Design LG : mode de présentation (admin, dispatcher) et Dock.
  majModeBureau(state);

  if (bureauActif && ECRANS_BUREAU.has(state.screen)) {
    const dock = getDockElement();
    const newRoot = roots[state.screen] ?? null;
    const newCle = cleDockPourEcran(state.screen);
    if (consommerEntreeDepuisConnexion()) {
      animerEntreeBureau(dock, newRoot, newCle);
    } else if (previousScreen !== state.screen) {
      if (previousScreen === SCREENS.PLANNING && state.screen === SCREENS.AFFECTATION) {
        terminerNavigationEnCours();
        animerOuvertureFeuille(
          roots.affectation.querySelector('.affecter-dialog'),
          roots.affectation.querySelector('.affecter-voile'),
        );
      } else if (fermerFeuilleAffecter) {
        roots.affectation.hidden = false;
        roots.affectation.classList.add('lg-anim-exit');
        animerFermetureFeuille(
          roots.affectation.querySelector('.affecter-dialog'),
          roots.affectation.querySelector('.affecter-voile'),
          () => {
            roots.affectation.classList.remove('lg-anim-exit');
            roots.affectation.hidden = true;
          },
        );
      } else if (previousScreen && ECRANS_BUREAU.has(previousScreen)) {
        const oldCle = cleDockPourEcran(previousScreen);
        const oldRoot = previousScreen === SCREENS.AFFECTATION ? roots.planning : (roots[previousScreen] ?? null);
        if (previousScreen === SCREENS.AFFECTATION) {
          roots.affectation.classList.remove('lg-anim-exit');
          roots.affectation.hidden = true;
        }
        if (oldCle && oldCle === newCle) {
          const estRetour = (previousScreen === SCREENS.TOURTYPE && state.screen === SCREENS.TOURTYPES)
            || (previousScreen === SCREENS.ADDPOINT && state.screen === SCREENS.TOURTYPE)
            || (previousScreen === SCREENS.RGPD && state.screen === SCREENS.SETTINGS);
          animerContenuFenetre(newRoot, estRetour ? 'retour' : 'avant');
        } else {
          animerTransitionDock({ dock, oldRoot, oldCle, newRoot, newCle });
        }
      } else if (etaitEnMaTournee) {
        terminerNavigationEnCours();
        animerOuvertureEchelle(newRoot, dock, newCle);
      }
    } else if (state.screen === SCREENS.EQUIPE && Boolean(prevCompteSheet) !== Boolean(state.compteSheet)) {
      animerContenuFenetre(roots.equipe, state.compteSheet ? 'avant' : 'retour');
    } else if (state.screen === SCREENS.EN_DIRECT) {
      const afficheDetail = roots.endirect?.dataset.ecran === 'suividetail';
      if (Boolean(prevEnDirectDetailId) !== afficheDetail) {
        animerContenuFenetre(roots.endirect, afficheDetail ? 'avant' : 'retour');
      }
    }
  } else if (previousScreen !== state.screen) {
    terminerNavigationEnCours();
    if (chauffeurLg) {
      if (previousScreen === SCREENS.SETTINGS && estSousPageReglages(state.screen)) {
        animerTransitionSousPageReglages({ sens: 'avant', entrant: roots[state.screen] });
      } else if (estSousPageReglages(previousScreen) && state.screen === SCREENS.SETTINGS) {
        animerTransitionSousPageReglages({
          sens: 'retour',
          entrant: roots.settings,
          sortant: roots[previousScreen],
        });
      }
    }
  }

  prevCompteSheet = state.compteSheet ?? null;
  prevEnDirectDetailId = (state.screen === SCREENS.EN_DIRECT && roots.endirect?.dataset.ecran === 'suividetail')
    ? (state.enDirectDetailId ?? null)
    : null;

  if (previousScreen !== state.screen && estBureau()) {
    if (state.screen === SCREENS.PLANNING) {
      void mod.planningActions?.chargerPlanning(false);
    }
    if (
      state.screen === SCREENS.PLANNING
      || state.screen === SCREENS.POINTS
      || state.screen === SCREENS.TOURTYPES
    ) {
      void rafraichirCompteursDock();
    }
  }

  safeRender(() => renderMap(state));
  synchroniserNotificationsChauffeur();
}

const environment = dataset.env === 'prod' ? 'prod' : 'dev';

// V1.2 M4a : la séance de session démarre avant boot(stored) ; le #app-loader
// couvre l'attente (auth.me part immédiatement, résultat appliqué après).
const authOutcome = initAuth();

// Perf : la sauvegarde (JSON de toute la tournée + tracé) ne part que si les données ont changé,
// regroupée en une écriture, et forcée quand l'application passe en arrière-plan.
let derniereSauvegarde = { depot: null, stops: null, tour: null, liveTour: null };
let minuterieSauvegarde = 0;
function sauvegarderEtatLocal() {
  window.clearTimeout(minuterieSauvegarde);
  minuterieSauvegarde = 0;
  const state = getState();
  if (state.depot !== derniereSauvegarde.depot || state.stops !== derniereSauvegarde.stops || state.tour !== derniereSauvegarde.tour) {
    saveLocalState(environment, state.depot, state.stops, state.tour);
  }
  if (state.liveTour !== derniereSauvegarde.liveTour) saveLiveTour(environment, state.liveTour);
  derniereSauvegarde = { depot: state.depot, stops: state.stops, tour: state.tour, liveTour: state.liveTour };
}
window.addEventListener('pagehide', sauvegarderEtatLocal);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') sauvegarderEtatLocal(); });

subscribe(() => {
  const state = getState();
  const change = state.depot !== derniereSauvegarde.depot || state.stops !== derniereSauvegarde.stops
    || state.tour !== derniereSauvegarde.tour || state.liveTour !== derniereSauvegarde.liveTour;
  if (change && !minuterieSauvegarde) minuterieSauvegarde = window.setTimeout(sauvegarderEtatLocal, 250);
  render();
});

demarrerConnectivite();
// V1.6 (point 7) : purge des copies hors ligne de lettres de voiture de plus de 7 jours, sans bloquer l'affichage.
void import('./lettre-voiture.js').then((m) => m.purgerCopiesLettres?.()).catch(() => {});

// V1.2 M5 : Dynamic Island après un envoi réussi depuis la file.
window.addEventListener('pl-sync', async (event) => {
  const { enAttente = 0, envoyes = 0, refuses = 0 } = event.detail ?? {};
  if (refuses > 0) {
    // Audit QUA-03 : un refus du serveur est signalé, jamais avalé en silence.
    const { show } = await import('./ui/island.js');
    show({
      icon: 'warning',
      title: refuses > 1 ? `${refuses} actions refusées par le serveur` : '1 action refusée par le serveur',
      detail: 'Prévenez votre responsable si la tournée semble incomplète.',
      duration: 6000,
    });
  }
  if (envoyes <= 0) return;
  const { show } = await import('./ui/island.js');
  const titre = enAttente === 0 ? 'Synchronisé' : `${envoyes} action${envoyes > 1 ? 's' : ''} envoyée${envoyes > 1 ? 's' : ''}`;
  show({ icon: 'check', title: titre, duration: 3000 });
});

// V1.2 M5 : la bannière hors ligne n'apparaît que si la sonde confirme la coupure.
let fermerHorsLigneBureau = null;
let attenteSyncDepuis = null;
async function majCapsuleHorsLigne() {
  const { nombreEnAttente, synchroniser } = await import('./sync-queue.js');
  actionsEnAttente = await nombreEnAttente();
  const offline = !estEnLigne() || getState().offline;
  const texte = roots.offline.querySelector('.offline-capsule__text');
  // L'icône de synchro préfixée porte seule .offline-capsule__spin ; celle du bouton
  // « Reconnecter » porte aussi .offline-capsule__btn-icone (elle tourne pendant la
  // reconnexion) : on l'exclut pour ne jamais la masquer ni la réutiliser.
  let iconeSync = roots.offline.querySelector('.offline-capsule__spin:not(.offline-capsule__btn-icone)');
  // V1.28 lot 3 : le bouton « Reconnecter » est visible seulement à l'état hors ligne.
  const boutonReconnexion = roots.offline.querySelector('.offline-capsule__btn');

  if (offline) {
    attenteSyncDepuis = null;
    roots.offline.classList.remove('is-syncing');
    if (iconeSync) iconeSync.hidden = true;
    // V1.28 correctif : texte court quand le bouton « Reconnecter » est visible
    // (la capsule tiendrait sinon sur un iPhone de 375 points de large).
    if (texte) texte.textContent = actionsEnAttente > 0 ? `Hors ligne · ${actionsEnAttente} en attente` : 'Hors ligne';
    if (boutonReconnexion) {
      boutonReconnexion.hidden = false;
      roots.offline.classList.add('avec-bouton');
    }
    roots.offline.hidden = false;
  } else if (actionsEnAttente > 0) {
    if (attenteSyncDepuis === null) attenteSyncDepuis = Date.now();
    void synchroniser();
    if (Date.now() - attenteSyncDepuis >= 30000) {
      roots.offline.classList.add('is-syncing');
      if (!iconeSync) {
        iconeSync = icon('refresh2', 13, { stroke: 2.2 });
        iconeSync.classList.add('offline-capsule__spin');
        roots.offline.prepend(iconeSync);
      }
      iconeSync.hidden = false;
      if (texte) texte.textContent = `Synchronisation · ${actionsEnAttente} en attente`;
      if (boutonReconnexion) {
        boutonReconnexion.hidden = true;
        roots.offline.classList.remove('avec-bouton');
      }
      roots.offline.hidden = false;
    } else {
      roots.offline.hidden = true;
    }
  } else {
    attenteSyncDepuis = null;
    roots.offline.classList.remove('is-syncing');
    if (iconeSync) iconeSync.hidden = true;
    if (boutonReconnexion) {
      boutonReconnexion.hidden = true;
      roots.offline.classList.remove('avec-bouton');
    }
    roots.offline.hidden = true;
  }

  // Audit PERF-01 : la capsule est masquée en mode bureau → notification de verre persistante.
  const bureau = document.body.classList.contains('role-bureau');
  if (bureau && offline && fermerHorsLigneBureau === null) {
    const { notifierBureau } = await import('./liquid-glass.js');
    fermerHorsLigneBureau = notifierBureau('Hors ligne — les données affichées peuvent ne plus être à jour.', { ton: 'danger', duree: 0 });
  } else if ((!bureau || !offline) && fermerHorsLigneBureau !== null) {
    fermerHorsLigneBureau();
    fermerHorsLigneBureau = null;
  }
}
surConnectivite(() => { void majCapsuleHorsLigne(); });
window.addEventListener('pl-sync', majCapsuleHorsLigne);
window.setInterval(majCapsuleHorsLigne, 10000);
majCapsuleHorsLigne();

// V1.28 lot 3 : bouton « Reconnecter » de la capsule hors ligne — sécurité manuelle
// quand la détection automatique tarde (iOS qui rend le réseau au retard).
// forcerReconnexion() (connectivite.js) tente en parallèle une sonde /ping.txt et
// une lecture API légère ; la première qui répond fait repasser l'appli en ligne,
// puis la file est envoyée (force : backoff ignoré) et la prévision locale est
// recalculée avec le trafic (lot 4, silencieux).
let reconnexionEnCours = false;

async function reconnecterManuellement() {
  if (reconnexionEnCours) return;
  reconnexionEnCours = true;
  const bouton = roots.offline.querySelector('.offline-capsule__btn');
  const icone = bouton?.querySelector('.offline-capsule__btn-icone');
  const texte = bouton?.querySelector('.offline-capsule__btn-texte');
  const debut = Date.now();
  if (bouton) {
    bouton.disabled = true; // pas de double appui
    bouton.setAttribute('aria-label', 'Reconnexion en cours');
    if (icone) icone.classList.add('offline-capsule__spin');
    if (texte) texte.textContent = 'Reconnexion…';
  }
  let enAttenteAvant = 0;
  let enLigneApres = false;
  try {
    const { nombreEnAttente } = await import('./sync-queue.js');
    enAttenteAvant = await nombreEnAttente();
    enLigneApres = await forcerReconnexion();
  } catch {
    enLigneApres = estEnLigne();
  }
  // Affiché au moins 800 ms même si la reconnexion est très rapide.
  const restant = 800 - (Date.now() - debut);
  if (restant > 0) await new Promise((resolve) => globalThis.setTimeout(resolve, restant));
  if (bouton) {
    bouton.disabled = false;
    bouton.setAttribute('aria-label', 'Reconnecter maintenant');
    if (icone) icone.classList.remove('offline-capsule__spin');
    if (texte) texte.textContent = 'Reconnecter';
  }
  reconnexionEnCours = false;
  if (enLigneApres) {
    // La capsule disparaît ; pl-sync affiche « Synchronisé » ou « N actions envoyées »
    // quand des actions sont parties. Si aucune n'était en attente : « Reconnecté ».
    if (enAttenteAvant === 0) show({ icon: 'check', title: 'Reconnecté', duration: 3000 });
    void majCapsuleHorsLigne();
  } else {
    // Les actions restent en attente, rien n'est perdu.
    show({ icon: 'warning', title: 'Toujours hors ligne · Réessayez dans un instant', duration: 4000 });
  }
}

roots.offline.querySelector('.offline-capsule__btn')?.addEventListener('click', () => {
  void reconnecterManuellement();
});

// Aucun compteur : les durées affichées sont recalculées au retour dans l'application.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const state = getState();
  if (state.liveTour?.status === 'in_progress') {
    setState({ liveTour: recomputeTotals(state.liveTour) });
  }
});

function boot(stored, outcome) {
  const liveTour = restoreTour(loadLiveTour(environment));
  const settings = loadSettings(environment);
  const initial = {
    offline: !estEnLigne(),
    tour: stored.tour ?? liveTour?.plan ?? null,
    liveTour,
    settings,
    // V1.1 : le dépôt vit dans les Réglages ; l'ancien état local reste un repli.
    depot: settings.depot ?? stored.depot ?? null,
    departAt: plannedDeparture(new Date(), settings.departTime),
    learning: { tours: 0 },
  };
  // Compteur d'apprentissage (Phase 11, point 3).
  void getRecord('learning', 'local').then((record) => {
    if (record && typeof record === 'object') {
      setState({ learning: { tours: Number(record.tours) || 0 } });
    }
  }).catch(() => undefined);
  // Perf : sans session, l'écran de Connexion est préparé directement derrière le chargeur (jamais l'accueil chauffeur :
  // ni son module ni ses feuilles). Un admin ou un dispatcher qui se connecte arrive ensuite sur Tournées sans feuille chauffeur.
  const sansSession = outcome?.outcome === 'unauthenticated' || outcome?.outcome === 'network';
  const resume = sansSession
    ? { screen: SCREENS.LOGIN, highlightedStopId: null }
    : (liveTour?.status === 'in_progress' || liveTour?.status === 'paused')
    ? { screen: SCREENS.LIVE, highlightedStopId: null }
    : liveTour?.status === 'completed'
      ? {
        screen: SCREENS.SUMMARY,
        summaryTour: liveTour,
        summaryArchived: false,
        highlightedStopId: null,
      }
      : {};

  if (initial.depot || stored.stops.length > 0) {
    setState({ ...initial, ...resume, stops: stored.stops });
  } else if (outcome?.outcome === 'sansCompte' && environment === 'dev' && !liveTour) {
    setState(initial);
    applyDemoScenario('default');
  } else {
    setState({ ...initial, ...resume });
  }
  // V1.1.2 D2 : une tournée en cours rouverte reprend le suivi de position.
  // V1.3 : le partage de position vers le bureau reprend aussi (peu importe la pause).
  if (['in_progress', 'paused'].includes(liveTour?.status)) {
    startPositionWatch();
    demarrerPartagePosition();
    demarrerSuiviPoints();
  }
  markLoaderTask('state');
}

initInstall();
initPwa().then(() => markLoaderTask('worker'));

// V1.1 : migration schemaVersion 2 au premier lancement, avant tout chargement d'état.
const migration = import('./v11.js')
  .then(({ migrateIfNeeded }) => migrateIfNeeded(environment))
  .catch(() => ({ migrated: false, placesUpdated: 0, depotMigrated: false }));

// Le module de démonstration n'est téléchargé que sans compte en environnement dev.
// Les feuilles du rôle sont prêtes avant le premier affichage (le chargeur couvre l'attente).
const feuillesPretes = Promise.resolve(authOutcome).then((outcome) => {
  // Écran de connexion (non connecté ou réseau absent sans session) : aucune feuille de rôle.
  if (outcome?.outcome === 'unauthenticated' || outcome?.outcome === 'network') return undefined;
  return assurerFeuilles(feuillesDuRole(getUtilisateur()?.role ?? null));
}).catch(() => undefined);
const ready = Promise.all([migration, authOutcome, feuillesPretes]).then(([, outcome]) => (
  outcome?.outcome === 'sansCompte' && environment === 'dev'
    ? import('./state-demo.js').catch(() => undefined).then(() => boot(loadLocalState(environment), outcome))
    : boot(loadLocalState(environment), outcome)
));

ready.then(() => {
  prechargerAccueilDuRole();
  prepareHistory();
  consumeReloadNotice();
  openGuideFromQr();
  initialiserPush();
  offerInstall();

  // V1.2 M4a : après la fin du loader seulement, bascule vers « Connexion »
  // ou « Choisir son mot de passe » si la session l'exige ; mode sans compte :
  // rien ne change (flux V1.1 strictement inchangé).
  onLoaderDone(() => {
    void import('./livraison/stockage.js').then(async ({ PONT_PRODUITS_LIVRAISON, PONT_BROUILLON_PREPARATION }) => {
      const { brancherStockageProduits } = await import('./livraison/produits.js');
      const { brancherBrouillonPreparation } = await import('./screens/preparation.js');
      brancherStockageProduits(PONT_PRODUITS_LIVRAISON);
      brancherBrouillonPreparation(PONT_BROUILLON_PREPARATION);
    });
    window.addEventListener('pl:livraison-config', () => {
      if (getUtilisateur() !== null && getApercu() === null) {
        void import('./livraison/envoi.js').then((m) => m.demarrerEnvoiLivraison());
      }
    });
    void Promise.resolve(authOutcome).then((outcome) => {
      applyAuthOutcome(outcome);
      prechargerDock();
      if (outcome?.outcome === 'session' && !getUtilisateur()?.doitChangerMdp) {
        if (estBureau()) void rafraichirCompteursDock();
        void chargerConfigLivraison({ proposerSiAdmin: true }).then(async () => {
          const lt = getState().liveTour;
          if (lt?.status === 'in_progress') {
            const { rouvrirChargementSiEnCours } = await import('./livraison/chargement.js');
            const chOuvert = await rouvrirChargementSiEnCours(lt);
            if (!chOuvert) {
              const { rouvrirDechargementSiEnCours } = await import('./livraison/dechargement-depot.js');
              const depOuvert = await rouvrirDechargementSiEnCours(lt);
              if (!depOuvert) {
                const { rouvrirLivraisonSiEnCours } = await import('./livraison/feuille-livraison.js');
                await rouvrirLivraisonSiEnCours(lt);
              }
            }
          }
        });
        demarrerSynchroCatalogue();
        demanderStockagePersistant();
        void import('./livraison/envoi.js').then((m) => m.demarrerEnvoiLivraison());
        void synchroniserAbonnementPush();
        void proposerNotificationsSiPertinent();
      }
    });
  });

  onLoaderDone(() => {
    // V1.1.2 D2 : aucune demande de position au lancement ; le point bleu apparaît après
    // un toucher du bouton localisation ou au départ de la tournée (suivi continu).
    initGeolocation(environment, (position) => setUserLocation(position));
  });
});
