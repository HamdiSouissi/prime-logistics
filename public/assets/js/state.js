// État applicatif en mémoire. Aucune donnée factice n'est chargée ici : le module de démo reste optionnel.
export const SCREENS = {
  HOME: 'home', ADD: 'add', TOUR: 'tour', LIVE: 'live', SUMMARY: 'summary', HISTORY: 'history', SETTINGS: 'settings', FAILURE: 'failure',
  // V1.1 : gestion des tournées types.
  TOURTYPES: 'tourtypes', TOURTYPE: 'tourtype',
  // V1.1 : popup « Ajouter un point ».
  ADDPOINT: 'addpoint',
  // V1.1 : vérifier l'import (L6).
  IMPORTREVIEW: 'importreview',
  // V1.2 M4a : connexion et changement de mot de passe obligatoire.
  LOGIN: 'login',
  PASSWORD: 'password',
  // V1.2 M4c : planning de la semaine et feuille « Affectation ».
  PLANNING: 'planning',
  AFFECTATION: 'affectation',
  PROBLEMES: 'problemes',
  // V1.2 M4d : Équipe (admin) et « Données et géolocalisation ».
  EQUIPE: 'equipe',
  RGPD: 'rgpd',
  SHARE: 'share',
  // V1.2 Design LG : fenêtre de bureau (En direct, Statistiques, Points).
  EN_DIRECT: 'endirect',
  STATISTIQUES: 'stats',
  POINTS: 'points',
  // V1.3.1 : répartition automatique.
  REPARTITION: 'repartition',
  // V1.3.x : tournée libre ponctuelle.
  TOURNEE_LIBRE: 'tourneelibre',
  // V1.3.x : historique des tournées de l'encadrement.
  HISTORIQUE: 'historique',
  // V1.3.x : page Historique dédiée au chauffeur.
  HISTORIQUE_CHAUFFEUR: 'historiquechauffeur',
  // V1.4 : page Envois dédiée au chauffeur.
  ENVOIS: 'envois',
  // V1.4 : configuration livraison (admin).
  ACTIVITE: 'activite',
  PARAMETRES_LIVRAISON: 'parametreslivraison',
  DEROULE: 'deroule',
  PRODUITS: 'produits',
  COLIS: 'colis',
  CONSIGNES: 'consignes',
  PREPARATION: 'preparation',
};

let demoTour = null;
let demoScenarios = [];
let demoApplier = null;

/** Installe les éléments de démonstration uniquement depuis l'environnement dev. */
export function installDemo({ tour, scenarios, apply }) {
  demoTour = tour ?? null;
  demoScenarios = Array.isArray(scenarios) ? scenarios : [];
  demoApplier = typeof apply === 'function' ? apply : null;
}

export function getDemoTour() {
  return demoTour;
}

export function getDemoScenarios() {
  return demoScenarios;
}

function initialState() {
  return {
    screen: SCREENS.HOME,
    depot: null,
    stops: [],
    tour: null,
    // « Réorganiser » : ordre en cours d'édition, et tournée optimisée gardée pour « Revenir à l'optimisé ».
    tourEdit: null,
    optimizedTour: null,
    // Réorganisation pendant la tournée en cours : ordre des arrêts restants en édition.
    liveEdit: null,
    settings: null,
    departAt: null,
    liveTour: null,
    summaryTour: null,
    summaryArchived: false,
    historyTours: [],
    historyMonth: null,
    historyDay: null,
    historyDetail: null,
    historyPlanned: null,
    historyPlannedEdit: null,
    // V1.3.2 : Calendrier chauffeur — vue « semaine » (par défaut) ou « mois », semaine affichée.
    historyView: 'semaine',
    historyWeek: 0,
    historyReturnScreen: null,
    historyLoading: false,
    historyError: null,
    addMode: 'addresses',
    addTab: 'single',
    singleQuery: '',
    singleStatus: 'idle',
    singleResults: [],
    selectedResult: null,
    pastedText: '',
    parsedRows: [],
    parseSource: null,
    scan: null,
    highlightedStopId: null,
    pinnedPoint: null,
    failureDraft: null,
    learning: { tours: 0 },
    // V1.1 — Tournées types : tournée affichée en détail, et trace de la dernière chargée
    // (bord noir sur l'accueil, « tourTypeId »/« tourTypeName » gardés dans l'historique).
    tourTypeDetail: null,
    tourTypeLoading: false,
    loadedTourType: null,
    mapPreview: null,
    // V1.1 : popup « Ajouter un point » (type, enseigne, créneau, sélection).
    addPoint: null,
    // V1.1 : vérifier l'import (L6).
    importReview: null,
    // Import en cours (barre de progression) : { filename, phase: 'lecture'|'localisation', done, total }.
    importProgress: null,
    // Écran d'où a été ouverte une tournée type ('planning' ou null) : pour le bouton retour.
    tourTypeOrigine: null,
    // V1.2 M4b : affectations du jour (`tours.today`) pour la section « AUJOURD'HUI ».
    todayTours: null,
    // V1.2 M4c : planning de la semaine et feuille « Affectation ».
    planningDate: null,
    planningWeek: null,
    planningProblemes: null,
    problemesOrigine: null,
    planningLoading: false,
    planningError: false,
    planningCopyLoading: false,
    // V1.2 Design LG : jour affiché du planning et nombre de points par tournée type.
    planningDay: null,
    planningPoints: null,
    planningStats: null,
    // V1.2 Design LG (Lot 5) : distance réelle connue d'une tournée type (optimize).
    tourTypeDistanceM: null,
    affectationSheet: null,
    affectationOptions: null,
    affectationLoading: false,
    // V1.2 Design LG (Lot 5) : changement volontaire du mot de passe (Réglages).
    passwordChange: false,
    // V1.2 M4d : Équipe (liste des comptes) et feuille d'un compte.
    equipeUsers: null,
    equipeLoading: false,
    equipeError: false,
    // V1.2 Design LG : filtre Tous · Chauffeurs · Bureau.
    equipeFiltre: 'tous',
    enDirectDetailId: null, // V1.3 : détail d'une tournée en cours (écran En direct)
    compteSheet: null,
    loading: null,
    error: null,
    offline: false,
    fitToken: 0,
    demoMenuOpen: false,
  };
}

let state = initialState();
const listeners = new Set();

export function getState() {
  return state;
}

/** Vrai si le dépôt ou la liste des arrêts a réellement changé. */
function inputChanged(patch) {
  const depotChanged = 'depot' in patch
    && JSON.stringify(patch.depot) !== JSON.stringify(state.depot);
  const stopsChanged = 'stops' in patch
    && JSON.stringify(patch.stops) !== JSON.stringify(state.stops);
  return depotChanged || stopsChanged;
}

/** Met à jour l'état et notifie les vues. */
export function setState(patch) {
  const nextPatch = { ...patch };

  // Une tournée calculée n'est plus valable dès que ses données d'entrée changent.
  if (inputChanged(nextPatch)) {
    if (!('tour' in nextPatch)) nextPatch.tour = null;
    if (!('tourEdit' in nextPatch)) nextPatch.tourEdit = null;
    if (!('optimizedTour' in nextPatch)) nextPatch.optimizedTour = null;
    if (!('liveTour' in nextPatch)) nextPatch.liveTour = null;
    if (!('summaryTour' in nextPatch)) nextPatch.summaryTour = null;
    if (!('summaryArchived' in nextPatch)) nextPatch.summaryArchived = false;
    if (!('highlightedStopId' in nextPatch)) nextPatch.highlightedStopId = null;
  }

  if ('liveTour' in nextPatch && !nextPatch.liveTour && !('liveEdit' in nextPatch)) nextPatch.liveEdit = null;
  // V1.1 : une modification du dépôt ou des arrêts ne ferme pas la trace de tournée type
  // (le bord noir sur l'accueil suit la dernière tournée chargée, pas la liste du jour).
  // Une tournée effacée ou recalculée ferme le mode réorganisation.
  if ('tour' in nextPatch && nextPatch.tour !== state.tour && !('tourEdit' in nextPatch)) nextPatch.tourEdit = null;
  // V1.2 M4b (correctif C4) : un setState au même patch d'affectations (succès OU
  // échec avec section « indisponibles ») doit quand même redessiner l'accueil.
  if ('todayTours' in nextPatch && nextPatch.todayTours === state.todayTours) {
    nextPatch.todayTours = Array.isArray(nextPatch.todayTours) ? [...nextPatch.todayTours] : null;
  }

  state = { ...state, ...nextPatch };
  for (const listener of listeners) listener(state);
}

/** Met à jour l'état sans redessiner (saisie de texte en cours).
 *  La mutation en place est indispensable : les écrans conservent une référence à l'état courant. */
export function updateQuietly(patch) {
  Object.assign(state, patch);
}

/** Réinitialise l'état, utile pour les scénarios de démonstration. */
export function resetState() {
  const nextFitToken = state.fitToken + 1;
  state = initialState();
  state.fitToken = nextFitToken;
  for (const listener of listeners) listener(state);
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Exécute un scénario uniquement si le module de démonstration dev a été chargé. */
export function applyDemoScenario(name) {
  if (demoApplier) demoApplier(name);
}
