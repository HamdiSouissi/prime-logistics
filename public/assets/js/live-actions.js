// Actions terrain : chaque geste est sauvegardé avant d'ouvrir le navigateur externe.
// Aucune position n'est suivie en continu ; seule la capture au clic est conservée.

import { SCREENS, getState, setState } from './state.js';
import { apiRequest } from './api.js';
import { getConfigLivraison } from './auth.js';
import {
  demarrerChargementSiRequis,
  estChargementRequisNonValide,
  ouvrirFeuilleChargement,
} from './livraison/chargement.js';
import { arretPourSync, enregistrerEvenement, retirerEvenement, retirerOperationsTournee } from './sync-queue.js';
import { arreterPartagePosition, demarrerPartagePosition } from './live-position.js';
import { arreterSuiviPoints, demarrerSuiviPoints } from './live-points.js';
import { learnFromTour, predictionInputs } from './core/learning.js';
import {
  applyStopAction, completeTour, createTour, distanceM, freezePrediction, nextStop, predictionLocale,
  restoreTour, startTour, toStop,
  pauseTour,
  resumeTour,
  setPauseReason,
} from './live-tour.js';
import { surConnectivite } from './connectivite.js';
import { saveTour } from './history-store.js';
import {
  canUsePosition, getPosition, requestCurrentPosition, startPositionWatch, stopPositionWatch,
} from './geo.js';
import {
  clearLiveTour, loadLiveTour, loadNavProvider, makeId, saveLiveTour, saveNavProvider,
} from './storage.js';
import { chargerToursAujourdhui } from './affectations.js';
import { showToast } from './ui/toast.js';
import { clearIsland, show, updateIslandDetail } from './ui/island.js';
import { afficherCapsuleActivite, creerTimeoutAbort, verrouillerBoutonActivite } from './ui/lg-activity.js';
import { confirmDialog } from './ui/dialog.js';
import { openActionSheet } from './ui/action-sheet.js';
import { el, icon } from './ui/dom.js';
import { formatDistance } from './ui/format.js';
import { nomArret } from './v11.js';
import { isAppleDevice, navigationLinks, ouvrirNavigation } from './navigation-links.js';

let wakeLock = null;

/**
 * Durée totale prévue de la tournée en secondes, figée au départ : fin prévue figée
 * (prévision relancée à l'heure réelle de départ) − heure de départ. À défaut,
 * conduite prévue + durées d'arrêt prévues.
 */
function dureePrevueFigeeS(tour) {
  const debut = Date.parse(tour?.startedAt ?? '');
  const fin = Date.parse(tour?.prediction?.endAtPredicted ?? '');
  if (Number.isFinite(debut) && Number.isFinite(fin) && fin > debut) {
    return Math.round((fin - debut) / 1000);
  }
  const conduite = Number(tour?.totals?.plannedDurationS) || 0;
  const arrets = (tour?.stops ?? []).reduce((somme, arret) => somme + (Number(arret.serviceSPredicted) || 1200), 0);
  return Math.round(conduite + arrets);
}

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}

async function acquireWakeLock() {
  if (!globalThis.navigator?.wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch {
    // Refus du navigateur ou batterie : la tournée reste utilisable.
  }
}

function releaseWakeLock() {
  try {
    wakeLock?.release();
  } catch {
    // Voir acquireWakeLock().
  }
  wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && getState().liveTour?.status === 'in_progress') {
    void acquireWakeLock();
  }
});

/** Capture non bloquante : un refus GPS n'empêche jamais l'action terrain. */
async function capturePosition() {
  if (!canUsePosition()) return null;
  try {
    return await requestCurrentPosition();
  } catch {
    showToast('Position indisponible : l’action est enregistrée sans coordonnée.', { duration: 4000 });
    return null;
  }
}

/** Démarre ou reprend la tournée ; la permission GPS est demandée ici, au premier clic. */
/** V1.3.x : relance GPS, partage de position et écran allumé d'une tournée rouverte. */
export function startPositionWatchIfLive() {
  const live = getState().liveTour;
  if (!live || !['in_progress', 'paused'].includes(live.status)) return;
  startPositionWatch();
  demarrerPartagePosition();
  demarrerSuiviPoints();
  void acquireWakeLock();
}

export async function startLiveTour() {
  const state = getState();
  if (!state.tour) return;
  // V1.3.x : une tournée terminée (serveur ou ce téléphone) ne redémarre jamais.
  if (state.liveTour?.status !== 'in_progress' && state.tour.affectationId) {
    const { affectationTerminee, signalerTourneeTerminee } = await import('./affectations.js');
    if (affectationTerminee(state.tour.affectationId)) {
      await signalerTourneeTerminee();
      return;
    }
  }

  if (state.liveTour?.status === 'in_progress') {
    // V1.1.2 D2 : la reprise depuis l'accueil relance aussi le suivi continu.
    startPositionWatch();
    demarrerPartagePosition();
    demarrerSuiviPoints();
    setState({ screen: SCREENS.LIVE, highlightedStopId: nextStop(state.liveTour)?.id ?? null });
    return;
  }

  const stops = state.tour.order
    .map((id) => state.stops.find((stop) => stop.id === id))
    .filter(Boolean);
  const position = await capturePosition();
  const demarree = startTour(createTour({
    // Le dépôt réellement utilisé pour le calcul (entreprise ou téléphone) suit la tournée ;
    // sinon le bouton « Y aller au dépôt » de fin de tournée serait désactivé à tort.
    depot: state.tour?.depot ?? state.depot,
    plan: state.tour,
    stops,
  }, {
    // V1.1 : la tournée type du jour accompagne l'historique.
    tourTypeId: state.loadedTourType?.id ?? null,
    tourTypeName: state.loadedTourType?.name ?? null,
    // V1.2 M4b : l'affectation du planning suit la tournée (carte « En cours », sync en M5).
    affectationId: state.tour?.affectationId ?? null,
    loadingPlannedS: getConfigLivraison()?.protocoles?.chargement ? 1800 : 0,
  }), position);

  // A5 / PREDICTION §1 : la prévision repart de l'heure réelle et devient la
  // référence figée (endAtPredicted) pour l'écart affiché pendant la tournée.
  // V1.28 lot 4 : démarrée hors ligne (aucune prévision serveur exploitable), la
  // prévision locale de repli devient la référence figée — « Fin prévue » existe
  // dès le démarrage, même sans réseau.
  const predictionLocalee = predictionLocale(demarree);
  const started = predictionLocalee && predictionLocalee !== demarree.prediction
    ? { ...demarree, prediction: predictionLocalee }
    : demarree;
  const factors = await predictionInputs(state.settings ?? {}, started.stops);
  const liveTour = freezePrediction(
    started,
    started.startedAt ? new Date(started.startedAt) : new Date(),
    factors
  );

  // V1.2 M5 : l'événement part vers la file d'envoi (compte connecté).
  // V1.3 : le plan prévu (durée, distance, géométries par trajet) et les ETA accompagnent le départ.
  const planLegs = (Array.isArray(liveTour.plan?.legs) ? liveTour.plan.legs : [])
    .filter((leg) => !leg?.approximate)
    .map((leg) => {
      const brut = Array.isArray(leg.geometry) ? leg.geometry : leg.geometry?.coordinates;
      if (!Array.isArray(brut)) return null;
      const coords = brut
        .map((pt) => (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))
          ? [Math.round(Number(pt[0]) * 100000) / 100000, Math.round(Number(pt[1]) * 100000) / 100000]
          : null))
        .filter(Boolean);
      if (coords.length < 2) return null;
      return { from: leg.from ?? null, to: leg.to ?? null, geometry: coords };
    })
    .filter(Boolean);

  const brutTrafic = [
    liveTour.prediction?.trafficDelayS,
    liveTour.plan?.traffic?.delayS,
    liveTour.trafficDelayS,
  ].find((v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)));
  const traficRetardS = brutTrafic !== undefined ? Math.round(Number(brutTrafic)) : null;

  await enregistrerEvenement({
    type: 'depart',
    tourId: liveTour.id,
    data: {
      affectationId: liveTour.affectationId ?? null,
      plan: {
        // Durée TOTALE prévue (conduite + arrêts + chargement), figée au départ :
        // c'est la référence de l'écart « En avance / En retard » au bureau.
        duree_s: dureePrevueFigeeS(liveTour),
        distance_m: Math.round(Number(liveTour.totals?.plannedDistanceM) || 0),
        ...(traficRetardS !== null ? { trafic_retard_s: traficRetardS } : {}),
        ...(planLegs.length > 0 ? { legs: planLegs } : {}),
      },
      // Tous les arrêts prévus : le serveur les crée dès le départ, ETA compris.
      stops: (liveTour.stops ?? []).map((item) => ({
        stopId: item.id,
        etaAt: item.etaAt ?? null,
        ...arretPourSync(liveTour, item.id),
      })),
    },
    position,
  });

  setState({
    liveTour,
    screen: SCREENS.LIVE,
    highlightedStopId: nextStop(liveTour)?.id ?? null,
    fitToken: state.fitToken + 1,
  });
  // V1.1.2 D2 : le suivi continu démarre au « Démarrer la tournée ».
  startPositionWatch();
  // V1.3 : le partage de position vers le bureau (RGPD : tournée en cours seulement).
  demarrerPartagePosition();
  demarrerSuiviPoints();
  void acquireWakeLock();
  void demarrerChargementSiRequis(liveTour);
}

/** Retour à l'accueil sans perdre la tournée en cours. */
export function leaveLiveScreen() {
  setState({
    screen: SCREENS.HOME,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
}

/** V1.1 L7 : pause de la tournée (l'écran « En pause » prend le relais). */
let pauseIslandDismiss = null;
let pauseIslandTimer = 0;
/**
 * V1.2 M5 : point ajouté pendant une tournée en cours. L'événement part en file avant la mise à jour de l'écran.
 * `place` : lieu avec id, nom, telephone, email, informations, adresse, lat, lng, type, enseigne, window.
 */
export async function ajouterPointTourneeEnCours(place) {
  const tour = getState().liveTour;
  if (tour?.status !== 'in_progress') return null;
  const position = tour.stops.length + 1;
  const stop = toStop({ ...place, id: makeId(), label: place.label || place.nom }, position);
  const lieu = {
    id: place.id ?? null,
    nom: place.nom,
    telephone: place.telephone ?? null,
    email: place.email ?? null,
    informations: place.informations ?? null,
    adresse: place.adresse ?? place.label ?? null,
    lat: place.lat,
    lng: place.lng,
    type: place.type ?? null,
    enseigne: place.enseigne ?? null,
    creneau_debut: place.window?.start ?? null,
    creneau_fin: place.window?.end ?? null,
  };
  await enregistrerEvenement({
    type: 'point_ajoute',
    tourId: tour.id,
    stopId: stop.id,
    data: { place: lieu, position },
  });
  const current = getState().liveTour;
  if (!current) return null;
  setState({ liveTour: { ...current, stops: [...current.stops, stop] } });
  return stop;
}

export async function pauseLiveTour(reason) {
  const state = getState();
  const pauseId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`;
  const updated = pauseTour(state.liveTour, reason, { pauseId });
  if (updated === state.liveTour) return;
  await enregistrerEvenement({
    type: 'pause',
    tourId: state.liveTour?.id,
    data: { pause_id: pauseId, motif: updated.pauses?.current?.reason ?? 'Autre' },
  });
  setState({ liveTour: updated, fitToken: state.fitToken + 1 });
  window.clearInterval(pauseIslandTimer);
  // Island persistante (maquette L7) : rond 38 px à barres orange, « Reprendre » à droite.
  // V1.1.1 C5 : le temps de pause ouvre le détail, la fin prévue décalée suit.
  const pauseS = updated.pauses?.current?.startedAt
    ? Math.max(0, Math.floor((Date.now() - Date.parse(updated.pauses.current.startedAt)) / 1000))
    : 0;
  const pauseClock = `${String(Math.floor(pauseS / 60)).padStart(2, '0')}:${String(pauseS % 60).padStart(2, '0')}`;
  clearIsland();
  pauseIslandDismiss?.();
  pauseIslandDismiss = show({
    tone: 'pause',
    icon: 'pause',
    title: `Pause · ${updated.pauses?.current?.reason ?? 'Déjeuner'}`,
    detail: `${pauseClock} · fin prévue décalée`,
    duration: 0,
    action: { label: 'Reprendre', onClick: () => void resumeLiveTour() },
  });
  // Le détail compte comme la pastille de l'écran « En pause ».
  pauseIslandTimer = window.setInterval(() => {
    const started = getState().liveTour?.pauses?.current?.startedAt;
    if (!started) return;
    const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(started)) / 1000));
    updateIslandDetail(`${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} · fin prévue décalée`);
  }, 1000);
}

/** V1.1 L7 : reprise après pause ; les arrivées repartent de l'heure réelle. */
export async function resumeLiveTour() {
  const state = getState();
  const updated = resumeTour(state.liveTour);
  if (updated === state.liveTour) return;
  await enregistrerEvenement({
    type: 'reprise',
    tourId: state.liveTour?.id,
    data: { pause_id: state.liveTour?.pauses?.current?.id ?? null },
  });
  startPositionWatch();
  // V1.3 : le partage de position vers le bureau reprend à la reprise de la pause.
  demarrerPartagePosition();
  demarrerSuiviPoints();
  setState({ liveTour: updated, fitToken: state.fitToken + 1 });
  window.clearInterval(pauseIslandTimer);
  pauseIslandTimer = 0;
  pauseIslandDismiss?.();
  pauseIslandDismiss = null;
  show({ icon: 'play', title: 'Tournée reprise', duration: 3000 });
}

/** V1.1 L7 : change le motif pendant la pause (segmenté de l'écran « En pause »). */
export function changePauseReason(reason) {
  const state = getState();
  const updated = setPauseReason(state.liveTour, reason);
  if (updated === state.liveTour) return;
  setState({ liveTour: updated });
}

/** Remet à zéro la tournée affichée, sur confirmation. */
export async function discardLiveTour() {
  const confirmed = await confirmDialog({
    title: 'Abandonner la tournée ?',
    message: 'La progression enregistrée sera effacée. Le dépôt et les adresses restent disponibles.',
    confirmLabel: 'Abandonner',
  });
  if (!confirmed) return false;
  releaseWakeLock();
  stopPositionWatch();
  // V1.3 : RGPD — l'envoi de la position s'arrête immédiatement à l'abandon.
  arreterPartagePosition();
  arreterSuiviPoints();
  setState({
    liveTour: null,
    screen: SCREENS.HOME,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
  return true;
}

/**
 * V1.3.x — la tournée ouverte (ou conservée sur ce téléphone) a été supprimée au bureau :
 * purge la file de ses opérations, efface le stockage local, ramène le chauffeur à l'accueil
 * et affiche la notification de verre. Renvoie true si la tournée concernait ce téléphone.
 */
export async function abandonnerTourneeSupprimee({ tourId = '', affectationId = '' } = {}) {
  const ouverte = getState().liveTour;
  const stockee = loadLiveTour(environment());
  const locale = ouverte ?? stockee;
  const correspond = (tour) => Boolean(tour)
    && ((tourId !== '' && tour.id === tourId)
      || (affectationId !== '' && tour.affectationId === affectationId));
  const concerne = correspond(ouverte) || correspond(stockee);

  // La file est purgée même si la tournée n'est plus affichée : ses opérations sont mortes.
  await retirerOperationsTournee({
    tourId: tourId || (concerne ? String(locale?.id ?? '') : ''),
    affectationId: affectationId || (concerne ? String(locale?.affectationId ?? '') : ''),
  });
  if (!concerne) return false;

  releaseWakeLock();
  stopPositionWatch();
  arreterPartagePosition();
  arreterSuiviPoints();
  clearLiveTour(environment());
  setState({
    liveTour: null,
    screen: SCREENS.HOME,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
  show({
    icon: 'warning',
    tone: 'error',
    title: 'Cette tournée a été supprimée par le bureau.',
    duration: 6000,
  });
  // L'accueil ne doit plus proposer la tournée supprimée.
  void chargerToursAujourdhui(true);
  return true;
}

// La file d'envoi prévient ici qu'un 404 / NOT_FOUND a été reçu pour une tournée.
if (globalThis.window) {
  globalThis.window.addEventListener('pl-tournee-supprimee', (event) => {
    void abandonnerTourneeSupprimee(event?.detail ?? {});
  });
}

function resolvedProvider() {
  const saved = loadNavProvider(environment());
  if (saved !== 'auto') return saved;
  return isAppleDevice() ? 'apple' : 'google';
}

/** Ouvre le navigateur choisi pour une destination ponctuelle (domicile, fiche du point). */
export function openNavigationTo(lat, lon) {
  const provider = resolvedProvider();
  ouvrirNavigation(navigationLinks(lat, lon, provider));
}

const NAV_PROVIDERS = [
  {
    id: 'waze',
    label: 'Waze',
    description: 'Trafic en temps réel et alertes',
    initial: 'W',
    color: '#33CCFF',
    appleOnly: false,
  },
  {
    id: 'apple',
    label: 'Plans',
    description: 'Intégré à l’iPhone',
    initial: 'P',
    color: '#0A84FF',
    appleOnly: true,
  },
  {
    id: 'google',
    label: 'Google Maps',
    description: 'Itinéraires Google',
    initial: 'G',
    color: '#4285F4',
    appleOnly: false,
  },
];

function navProviderMark(provider) {
  return el('span', {
    className: 'nav-provider__mark',
    text: provider.initial,
    attrs: { style: `background:${provider.color}`, 'aria-hidden': 'true' },
  });
}

/** Ouvre le navigateur choisi de façon synchrone après avoir mis à jour `navLaunchedAt`. */
export function launchNavigation(stopId, options = {}) {
  const current = getState();
  const liveTour = current.liveTour;
  if (liveTour?.status !== 'in_progress') return;
  const stop = liveTour.stops.find((item) => item.id === stopId);
  if (!stop) return;

  if (estChargementRequisNonValide(liveTour)) {
    void ouvrirFeuilleChargement(liveTour);
    show({ icon: 'warning', title: 'Validez d’abord le chargement', duration: 2800 });
    return;
  }

  const saved = loadNavProvider(environment());
  const provider = options.provider ?? saved;
  if (options.remember && provider !== 'auto') saveNavProvider(environment(), provider);

  if (provider === 'auto' && !options.chooserShown) {
    openNavigationChooser(stopId);
    return;
  }

  const snapshot = liveTour;
  const updated = applyStopAction(liveTour, stopId, 'navigate');
  setState({ liveTour: updated });
  ouvrirNavigation(navigationLinks(stop.lat, stop.lon, provider));
  void enregistrerEvenement({ type: 'y_aller', tourId: liveTour.id, stopId, position: null }).catch(() => {});
  return snapshot;
}

/** Feuille de choix affichée au premier « Y aller ». */
export function openNavigationChooser(stopId) {
  let selected = resolvedProvider();
  let remember = true;
  const options = NAV_PROVIDERS.filter((provider) => !provider.appleOnly || isAppleDevice());
  if (!options.some((provider) => provider.id === selected)) selected = options[0].id;

  openActionSheet({
    title: 'Ouvrir l’itinéraire avec',
    description: 'Choisissez l’application à utiliser pour cette tournée.',
    build(body, close) {
      const list = el('div', { className: 'nav-provider-list', attrs: { role: 'radiogroup' } });
      const launch = el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Y aller',
        on: {
          click: () => {
            launchNavigation(stopId, { provider: selected, remember, chooserShown: true });
            close();
          },
        },
      });

      const paint = () => {
        list.replaceChildren();
        options.forEach((provider) => {
          const chosen = selected === provider.id;
          const row = el('button', {
            type: 'button',
            className: `nav-provider${chosen ? ' nav-provider--selected' : ''}`,
            attrs: { role: 'radio', 'aria-checked': String(chosen) },
            on: {
              click: () => {
                selected = provider.id;
                paint();
              },
            },
          }, [
            navProviderMark(provider),
            el('span', { className: 'nav-provider__text' }, [
              el('span', { className: 'nav-provider__label', text: provider.label }),
              el('span', { className: 'nav-provider__description', text: provider.description }),
            ]),
            chosen ? icon('check', 18) : null,
          ]);
          list.append(row);
        });
      };
      paint();

      const memory = el('label', { className: 'nav-provider__memory' }, [
        el('input', {
          attrs: { type: 'checkbox', checked: 'checked' },
          on: {
            change: (event) => { remember = event.target.checked; },
          },
        }),
        document.createTextNode(' Mémoriser mon choix'),
      ]);

      body.append(list, memory, launch);
    },
  });
}

/** Enregistre l'arrivée avec capture douce et alerte si l'écart dépasse 300 m. */
export async function markArrived(stopId) {
  const current = getState();
  const liveTour = current.liveTour;
  const stop = liveTour?.stops.find((item) => item.id === stopId);
  if (!stop) return null;

  const { ouvrirFeuilleLivraison, protocolePourArret } = await import('./livraison/feuille-livraison.js');
  if (stop.status === 'arrived' && protocolePourArret(stop)) {
    await ouvrirFeuilleLivraison(stop);
    return liveTour;
  }

  const position = await capturePosition();
  const snapshot = liveTour;
  const updated = applyStopAction(liveTour, stopId, 'arrive', { position });
  await enregistrerEvenement({ type: 'arrivee', tourId: liveTour.id, stopId, data: arretPourSync(liveTour, stopId), position });
  setState({ liveTour: updated });

  const gap = distanceM(position, stop);
  if (gap !== null && gap > 300) {
    showToast(`À ${formatDistance(gap)} de l’adresse — arrivée enregistrée tout de même.`, { duration: 5000 });
  }
  const misAJour = updated.stops.find((item) => item.id === stopId) ?? stop;
  if (protocolePourArret(misAJour)) {
    await ouvrirFeuilleLivraison(misAJour);
  }
  return snapshot;
}

/** Termine l'arrêt ; l'annulation du toast restaure l'objet exact d'avant l'action. */
export async function markDone(stopId, options = {}) {
  const current = getState();
  const snapshot = current.liveTour;
  const updated = applyStopAction(snapshot, stopId, 'done', { now: options.now });
  if (updated === snapshot) return;
  const fait = updated.stops.find((item) => item.id === stopId);
  const dureeS = fait?.arrivedAt && fait?.doneAt
    ? Math.max(0, Math.round((Date.parse(fait.doneAt) - Date.parse(fait.arrivedAt)) / 1000))
    : null;
  await enregistrerEvenement({
    type: 'fin_sur_place',
    tourId: snapshot.id,
    stopId,
    data: { ...arretPourSync(snapshot, stopId), duree_s: dureeS },
    position: null,
  });
  setState({ liveTour: updated, highlightedStopId: nextStop(updated)?.id ?? null });
  // Clôture automatique (V1.3.x) : le dernier point non annulé est validé → la
  // tournée passe « Terminée » sans cliquer sur « Fin de tournée » ni recharger la
  // page. Pas de capsule « Annuler » sur le dernier point : aucun retour en arrière
  // depuis terminee (seul l'encadrement peut la rouvrir).
  // Avec retour au dépôt activé, la tournée reste ouverte : l'écran propose « Y aller au
  // dépôt » puis « Fin de tournée ».
  if (nextStop(updated) === null && !attendRetourDepot(updated)) {
    await finishLiveTour();
    return;
  }
  if (options.verrouillee) return;
  // V1.1.2 D3 : la capsule nomme le point livré.
  const stopDone = snapshot.stops.find((item) => item.id === stopId);
  const name = stopDone ? nomArret(stopDone).nom : '';
  showToast('Arrêt terminé', {
    detail: name, actionLabel: 'Annuler', duration: 5000, onAction: () => annulerFinSurPlace(snapshot, stopId),
  });
}

/** Annule « Terminé » : retire l'événement s'il n'est pas encore parti, sinon envoie une annulation. */
async function annulerFinSurPlace(snapshot, stopId) {
  const retires = await retirerEvenement({ type: 'fin_sur_place', tourId: snapshot.id, stopId });
  if (retires === 0) {
    await enregistrerEvenement({ type: 'annulation', tourId: snapshot.id, stopId, data: { de: 'fin_sur_place' } });
  }
  setState({ liveTour: snapshot });
}

/**
 * V1.7.2 : annule une arrivée (sans limite de temps, avec ou sans protocole de livraison).
 * Efface le brouillon local, ses photos, ses envois en attente et synchronise `annulation`.
 */
export async function annulerArrivee(stopId) {
  const current = getState();
  const liveTour = current.liveTour;
  const stop = liveTour?.stops.find((item) => item.id === stopId);
  if (!liveTour || !stop || stop.status !== 'arrived') return false;

  const { aDonneesSaisiesLivraison, nettoyerLivraisonLocaleAnnulee } = await import('./livraison/feuille-livraison.js');
  const aDonnees = await aDonneesSaisiesLivraison(stopId).catch(() => false);
  const nom = nomArret(stop).nom || 'ce point';
  const message = aDonnees
    ? 'Les données saisies (scans, quantités, photos, signature) seront effacées.'
    : 'L’arrêt reviendra à faire dans votre tournée.';

  const confirme = await confirmDialog({
    title: `Annuler l’arrivée chez ${nom} ?`,
    message,
    confirmLabel: 'Annuler l’arrivée',
    cancelLabel: 'Rester',
    danger: true,
  });
  if (!confirme) return false;

  const { livraisonEnvoyee } = await nettoyerLivraisonLocaleAnnulee(stop);
  const updated = applyStopAction(liveTour, stopId, 'cancel_arrive');
  const retires = await retirerEvenement({ type: 'arrivee', tourId: liveTour.id, stopId });
  // N'envoie `annulation` que si `arrivee` est déjà partie ou qu'une livraison a réellement été envoyée (ou en vol).
  if (retires === 0 || livraisonEnvoyee) {
    await enregistrerEvenement({ type: 'annulation', tourId: liveTour.id, stopId, data: { de: 'arrivee' } });
  }
  setState({ liveTour: updated, highlightedStopId: nextStop(updated)?.id ?? null });
  showToast('Arrivée annulée', { detail: nom, duration: 3000 });
  return true;
}

/** Ouvre l'écran dédié Échec (DESIGN §5.4) : motif radiogroup + note facultative. */
export async function markFailed(stopId) {
  const current = getState();
  const liveTour = current.liveTour;
  const stop = liveTour?.stops.find((item) => item.id === stopId);
  if (!stop) return;
  setState({
    failureDraft: { stop, reason: null, note: '' },
    screen: SCREENS.FAILURE,
    fitToken: current.fitToken + 1,
  });
}

/** Affiche les choix de navigation et mémorise celui qui est explicitement choisi. */
export function openNavigationSettings() {
  const current = resolvedProvider();
  const options = [
    ['auto', 'Par défaut du téléphone', 'Plans sur iPhone, Google Maps sur Android'],
    ['waze', 'Waze', 'Toujours Waze'],
    ['apple', 'Plans (Apple)', 'Toujours Plans'],
    ['google', 'Google Maps', 'Toujours Google Maps'],
  ];

  openActionSheet({
    title: 'Navigation',
    description: 'Le choix est enregistré sur ce téléphone.',
    build(body, close) {
      const list = el('div', { className: 'result-list' });
      options.forEach(([value, label, detail]) => {
        const button = el('button', {
          type: 'button',
          // V1.1 : ligne pleine largeur (row-button est un bouton rond d'icône).
          className: 'result-choice',
          attrs: { 'aria-pressed': String(current === value) },
          on: {
            click: () => {
              saveNavProvider(environment(), value);
              showToast(value === 'auto' ? 'Navigation selon le téléphone' : `${label} sera utilisé.`);
              close();
            },
          },
        }, [
          el('span', { className: 'result-choice__label' }, [
            el('span', { className: 'truncate', text: label }),
          ]),
          el('span', { className: 'parsed-row__status', text: detail }),
        ]);
        list.append(button);
      });
      body.append(list);
    },
  });
}

const SETTLED = new Set(['done', 'failed', 'skipped']);
/** Identifiant technique du dépôt ajouté comme dernier arrêt imposé lors d'un recalcul. */
const ID_RETOUR_DEPOT = '__retour_depot__';

/**
 * Découpe la tournée en cours pour « Réorganiser » : arrêts verrouillés (livrés, échecs,
 * non visités et celui où l'on est arrivé) et arrêts restants déplaçables.
 * @returns {{locked:Array<object>, movable:Array<object>, originId:string, origin:object|null}}
 */
export function liveSplit(tour) {
  const stops = Array.isArray(tour?.stops) ? tour.stops : [];
  const locked = stops.filter((stop) => SETTLED.has(stop.status) || stop.status === 'arrived');
  const movable = stops.filter((stop) => !SETTLED.has(stop.status) && stop.status !== 'arrived');
  const arrived = locked.find((stop) => stop.status === 'arrived');
  const anchor = arrived ?? [...locked].reverse().find((stop) => SETTLED.has(stop.status) && stop.status !== 'skipped') ?? null;
  return {
    locked,
    movable,
    originId: anchor ? anchor.id : 'depot',
    origin: anchor ?? tour?.depot ?? null,
  };
}

/** Ouvre le mode réorganisation de la tournée en cours (arrêts restants uniquement). */
export function openLiveEditor() {
  const state = getState();
  const tour = state.liveTour;
  if (tour?.status !== 'in_progress') return;
  const { movable } = liveSplit(tour);
  if (movable.length < 2) return;
  const order = movable.map((stop) => stop.id);
  setState({ liveEdit: { order, initial: [...order], fullInitial: tour.stops.map((stop) => stop.id) } });
}

export function closeLiveEditor() {
  setState({ liveEdit: null });
}

/** Arrêts dans le nouvel ordre : verrouillés d'abord, puis restants ; « En route » seulement pour le premier. */
function reorderedStops(tour, movableOrder) {
  const { locked, movable } = liveSplit(tour);
  const byId = new Map(movable.map((stop) => [stop.id, stop]));
  const ordered = movableOrder.map((id) => byId.get(id)).filter(Boolean);
  const hasArrived = locked.some((stop) => stop.status === 'arrived');
  return [
    ...locked,
    ...ordered.map((stop, index) => (stop.status === 'en_route' && (index > 0 || hasArrived)
      ? { ...stop, status: 'pending' }
      : stop)),
  ].map((stop, index) => ({ ...stop, order: index + 1 }));
}

/**
 * Recalcule les arrêts restants depuis la position actuelle (ou l'arrêt où l'on se trouve).
 * Sans `fixedOrder` : réoptimisation avec le trafic (« Recalculer »). Avec `fixedOrder` :
 * ordre choisi par le livreur, et l'écart « En avance / En retard » reste comparé à la
 * prévision figée au départ.
 */
async function replanRemaining({ fixedOrder = null, signal = null } = {}) {
  const current = getState();
  const tour = current.liveTour;
  if (!tour || tour.status !== 'in_progress') return null;

  let prefix;
  let remaining;
  let origin;
  if (fixedOrder) {
    const split = liveSplit(tour);
    prefix = split.locked;
    const byId = new Map(split.movable.map((stop) => [stop.id, stop]));
    remaining = fixedOrder.map((id) => byId.get(id)).filter(Boolean);
    const arrived = prefix.find((stop) => stop.status === 'arrived');
    // V1.1.2 D2 : le suivi continu nourrit déjà la position ; réenregistrer ne doit jamais
    // attendre une requête GPS qui peut rester en suspens derrière le watchPosition.
    const position = arrived ? null : getPosition();
    origin = arrived ?? position ?? split.origin;
  } else {
    const first = tour.stops.findIndex((stop) => ['pending', 'en_route', 'arrived'].includes(stop.status));
    if (first < 0) return null;
    prefix = tour.stops.slice(0, first);
    remaining = tour.stops.slice(first);
    // Sans position connue, le calcul repart du dépôt sans requête GPS bloquante.
    const position = getPosition();
    origin = position ?? tour.depot;
  }
  if (!origin || remaining.length === 0) return null;

  const learned = await predictionInputs(current.settings ?? {}, remaining);
  // Le serveur referme la boucle sur le point de départ du calcul (ici ma position, pas le
  // dépôt). Avec retour au dépôt, le vrai dépôt devient donc un dernier arrêt imposé.
  const depotReel = tour.depot && Number.isFinite(Number(tour.depot.lat)) ? tour.depot : null;
  const retourDepot = Boolean(depotReel) && tour.plan?.returnToDepot !== false;
  const stopsApi = remaining.map((stop) => ({
    id: stop.id, label: stop.label, lat: stop.lat, lng: stop.lon, placeId: stop.placeId,
  }));
  const ordreApi = remaining.map((stop) => stop.id);
  const serviceApi = [...learned.serviceS];
  if (retourDepot) {
    stopsApi.push({ id: ID_RETOUR_DEPOT, label: 'Dépôt', lat: depotReel.lat, lng: depotReel.lon ?? depotReel.lng });
    ordreApi.push(ID_RETOUR_DEPOT);
    serviceApi.push(0);
  }
  const result = await apiRequest('optimize', {
    depot: { lat: origin.lat, lng: origin.lon ?? origin.lng },
    stops: stopsApi,
    depart_at: new Date().toISOString(),
    service_s: serviceApi,
    leg_factors: learned.legFactors,
    return_to_depot: !retourDepot && tour.plan?.returnToDepot !== false,
    ...(fixedOrder || retourDepot ? { fixed_order: ordreApi } : {}),
  }, signal ? { signal } : {});
  const ordered = result.order.map((index) => remaining[index]).filter(Boolean);
  const serviceById = new Map(remaining.map((stop, index) => [stop.id, learned.serviceS[index]]));
  const hasArrived = prefix.some((stop) => stop.status === 'arrived');
  const stops = [
    ...prefix.map((stop, index) => ({ ...stop, order: index + 1 })),
    ...ordered.map((stop, index) => ({
      ...stop,
      status: fixedOrder && stop.status === 'en_route' && (index > 0 || hasArrived) ? 'pending' : stop.status,
      order: prefix.length + index + 1,
      etaAt: result.eta?.[stop.id] ?? result.prediction?.etaAt?.[index] ?? null,
      serviceSPredicted: serviceById.get(stop.id) ?? stop.serviceSPredicted,
    })),
  ];
  // Les jambes déjà parcourues restent figées ; seules les jambes restantes sont
  // réévaluées, pour que l'index d'une jambe corresponde toujours à son arrêt.
  const doneLegs = (tour.plan?.legs ?? []).slice(0, prefix.length);
  const doneForecast = Array.from({ length: prefix.length }, (_, index) => ({
    from: index,
    to: index + 1,
    durationS: 0,
    distanceM: 0,
    arriveAt: tour.startedAt ?? tour.createdAt,
    source: 'done',
  }));
  const fresh = result.prediction
    ? {
      ...result.prediction,
      endAtPredicted: result.prediction.endAtPredicted ?? result.prediction.endAt ?? null,
      // Sans jambes détaillées dans la prévision, celles de l'itinéraire servent au recalcul local.
      legs: [...doneForecast, ...(Array.isArray(result.prediction.legs) && result.prediction.legs.length
        ? result.prediction.legs
        : (result.legs ?? []).map((leg, index) => ({
          from: prefix.length + index, to: prefix.length + index + 1, durationS: leg.duration_s, distanceM: leg.distance_m, source: 'route',
        })))],
    }
    : null;
  // Réorganiser : la référence figée au départ (heure de fin prévue) ne bouge pas.
  const prediction = fixedOrder && fresh && tour.prediction
    ? { ...tour.prediction, legs: fresh.legs, trafficDelayS: fresh.trafficDelayS ?? tour.prediction.trafficDelayS }
    : fresh;

  const liveTour = {
    ...tour,
    stops,
    plan: {
      ...tour.plan,
      order: stops.map((stop) => stop.id),
      legs: [...doneLegs, ...result.legs],
      geometry: result.geometry,
      eta: result.eta ?? {},
      prediction: fresh,
      traffic: result.traffic,
      matrix: tour.plan?.matrix ?? null,
    },
    prediction,
  };
  saveLiveTour(environment(), liveTour);
  setState({
    liveTour,
    liveEdit: null,
    highlightedStopId: stops.find((stop) => ['pending', 'en_route', 'arrived'].includes(stop.status))?.id ?? null,
    fitToken: current.fitToken + 1,
  });
  return { liveTour, result };
}

/** Réoptimise les arrêts restants depuis la position actuelle, avec le trafic. */
/**
 * V1.6 (M11) — Recalcule tracé, heures de passage et fin prévue après ajout ou retrait d'un point
 * par le bureau pendant une tournée en cours, sans modifier l'ordre reçu du serveur.
 */
export async function recalculerApresModificationPoints() {
  const tour = getState().liveTour;
  if (!tour || tour.status !== 'in_progress') return null;
  const split = liveSplit(tour);
  const fixedOrder = split.movable.map((s) => s.id);
  if (fixedOrder.length === 0) return null;
  try {
    return await replanRemaining({ fixedOrder });
  } catch {
    return null;
  }
}

export async function recalculateTraffic(bouton = null) {
  const tour = getState().liveTour;
  const restants = (tour?.stops ?? []).filter((s) => ['pending', 'en_route', 'arrived'].includes(s.status)).length;
  const deverrouiller = verrouillerBoutonActivite(bouton, 'Recalcul…');
  const capsule = afficherCapsuleActivite({
    titre: 'Recalcul avec le trafic…',
    detail: restants > 0 ? `${restants} arrêt${restants > 1 ? 's' : ''} · calcul avec le trafic` : 'Calcul avec le trafic',
  });
  const timeout = creerTimeoutAbort(20_000);
  try {
    // « Recalculer » met à jour les durées avec le trafic SANS toucher à l'ordre choisi.
    const ordre = liveSplit(tour).movable.map((stop) => stop.id);
    const done = await replanRemaining({ fixedOrder: ordre.length > 0 ? ordre : null, signal: timeout.signal });
    if (!done) {
      await capsule.fermer();
      return false;
    }
    await capsule.succes(done.result.traffic?.used ? 'Tournée recalculée' : 'Durées recalculées');
    showToast(done.result.traffic?.used
      ? 'Tournée recalculée avec le trafic actuel'
      : 'Durées estimées sans trafic en direct');
    return true;
  } catch (err) {
    await capsule.fermer();
    if (timeout.estTimeout() || err?.name === 'AbortError') {
      showToast('Optimisation trop longue, réessayez', { duration: 4500 });
    } else {
      showToast('Recalcul indisponible : la tournée reste inchangée.', { duration: 5000 });
    }
    return false;
  } finally {
    timeout.nettoyer();
    deverrouiller();
  }
}

/**
 * Enregistre l'ordre choisi pendant la tournée. Un seul appel (trafic actuel) ; hors ligne,
 * l'estimation locale `fallback` (jambes et heures calculées sur le téléphone) est appliquée.
 * @param {Array<string>} order arrêts restants dans le nouvel ordre
 * @param {{legs:Array<object>, eta:object}} fallback évaluation locale de cet ordre
 */
export async function saveLiveOrder(order, fallback) {
  const before = getState().liveTour;
  if (!before) return false;
  const capsule = afficherCapsuleActivite({
    titre: 'Enregistrement de votre ordre…',
    detail: `${order.length} arrêt${order.length > 1 ? 's' : ''} · calcul avec le trafic`,
  });
  const timeout = creerTimeoutAbort(20_000);
  let saved = null;
  let timedOut = false;
  try {
    saved = getState().offline ? null : await replanRemaining({ fixedOrder: order, signal: timeout.signal });
  } catch (err) {
    timedOut = timeout.estTimeout() || err?.name === 'AbortError';
    saved = null;
  } finally {
    timeout.nettoyer();
  }
  if (saved) {
    await capsule.succes('Ordre enregistré');
  } else {
    await capsule.fermer();
  }
  if (timedOut) {
    showToast('Optimisation trop longue, réessayez', { duration: 4500 });
  }
  let offline = false;
  if (!saved) {
    offline = true;
    const tour = getState().liveTour;
    const stops = reorderedStops(tour, order).map((stop) => (fallback?.eta?.[stop.id] ? { ...stop, etaAt: fallback.eta[stop.id] } : stop));
    const prefixLength = stops.length - order.length;
    const doneLegs = (tour.plan?.legs ?? []).slice(0, prefixLength);
    const localLegs = Array.isArray(fallback?.legs) ? fallback.legs : [];
    const predictionLegs = [
      ...(tour.prediction?.legs ?? []).slice(0, prefixLength).map((leg) => ({ ...leg, durationS: 0, distanceM: 0, source: 'done' })),
      ...localLegs.map((leg, index) => ({ from: prefixLength + index, to: prefixLength + index + 1, durationS: leg.duration_s, distanceM: leg.distance_m, source: 'local' })),
    ];
    const updatedLiveTour = {
      ...tour,
      stops,
      plan: { ...tour.plan, order: stops.map((stop) => stop.id), legs: [...doneLegs, ...localLegs], geometry: null },
      prediction: tour.prediction ? { ...tour.prediction, legs: predictionLegs } : tour.prediction,
    };
    saveLiveTour(environment(), updatedLiveTour);
    setState({
      liveTour: updatedLiveTour,
      liveEdit: null,
      highlightedStopId: stops.find((stop) => ['pending', 'en_route', 'arrived'].includes(stop.status))?.id ?? null,
    });
  }
  // L'historique garde l'ordre réel : l'événement part dans TOUS les cas (en ligne comme hors
  // ligne) et porte l'ordre COMPLET (arrêts déjà traités compris), sinon les positions
  // des arrêts restants écraseraient celles des arrêts faits.
  const apres = getState().liveTour;
  if (apres) {
    await enregistrerEvenement({ type: 'reorganiser', tourId: apres.id, data: { order: apres.stops.map((stop) => stop.id) } });
  }
  show({
    tone: 'success',
    title: offline ? 'Ordre enregistré hors ligne' : 'Ordre enregistré',
    detail: offline ? 'Durées estimées sur l’appareil' : 'Prochain arrêt mis à jour',
    action: { label: 'Annuler', onClick: () => setState({ liveTour: before, liveEdit: null }) },
    duration: 5000,
  });
  return true;
}

/** Vrai si le retour au dépôt est activé et le dépôt géolocalisé : pas de clôture automatique. */
export function attendRetourDepot(tour) {
  if (tour?.plan?.returnToDepot === false) return false;
  return Number.isFinite(Number(tour?.depot?.lat))
    && Number.isFinite(Number(tour?.depot?.lon ?? tour?.depot?.lng));
}

/** Clôture avec confirmation si des arrêts restent à traiter. */
export async function finishLiveTour() {
  const current = getState();
  const liveTour = current.liveTour;
  if (liveTour?.status !== 'in_progress') return false;
  // V1.7.0.5 — Déchargement au dépôt avant clôture s'il y a au moins une unité enlevée.
  const { ouvrirDechargementSiRequis } = await import('./livraison/dechargement-depot.js');
  const continuer = await ouvrirDechargementSiRequis(liveTour);
  if (!continuer) return false;
  const pending = liveTour.stops.filter((stop) => ['pending', 'en_route', 'arrived'].includes(stop.status)).length;
  if (pending > 0) {
    const confirmed = await confirmDialog({
      title: 'Fin de tournée',
      message: `${pending} arrêt${pending > 1 ? 's' : ''} non livré${pending > 1 ? 's' : ''} sera${pending > 1 ? 'ont' : ''} marqué${pending > 1 ? 's' : ''} « Non visité ».`,
      confirmLabel: 'Terminer la tournée',
      danger: true,
    });
    if (!confirmed) return false;
  }

  const position = await capturePosition();
  releaseWakeLock();
  stopPositionWatch();
  // V1.3 : RGPD — l'envoi de la position s'arrête immédiatement à la fin.
  arreterPartagePosition();
  arreterSuiviPoints();
  const completed = completeTour(liveTour, position);
  await enregistrerEvenement({
    type: 'fin_tournee',
    tourId: liveTour.id,
    data: {
      distance_m: Math.round(Number(completed.totals?.plannedDistanceM) || 0),
      conduite_s: completed.totals?.drivingS ?? null,
      sur_place_s: completed.totals?.onSiteS ?? null,
      pauses_s: completed.totals?.pauseS ?? 0,
      retour_depot: completed.plan?.returnToDepot !== false,
    },
    position,
  });
  try {
    await learnFromTour(completed);
    setState({ learning: { tours: (getState().learning?.tours ?? 0) + 1 } });
  } catch {
    // L'apprentissage reste local et facultatif : la clôture ne dépend pas de lui.
  }

  // V1.2 M4b : une affectation du planning dont la tournée est clôturée est
  // notée « Terminée » sur ce téléphone (le statut serveur suivra en M5).
  if (typeof completed.affectationId === 'string' && completed.affectationId !== '') {
    const { marquerTerminee } = await import('./affectations.js');
    marquerTerminee(completed.affectationId);
  }

  // L'archivage n'est jamais bloquant : sans IndexedDB, le récapitulatif reste en mémoire.
  let archived = false;
  try {
    await saveTour(restoreTour(completed));
    archived = true;
  } catch {
    archived = false;
  }

  // V1.7.0.1 : colis chargés non remis → « à ramener », même sans réseau. Jamais bloquant.
  try {
    const { chargerUnites, majUnite } = await import('./livraison/unites.js');
    const colis = await chargerUnites(liveTour);
    for (const unite of colis.filter((u) => u.statut === 'charge' && !u.autre_camion)) {
      await majUnite(liveTour, unite, { statut: 'retour' });
    }
  } catch {
    // Le serveur le fait aussi à la réception de la fin de tournée.
  }

  setState({
    liveTour: archived ? null : completed,
    summaryTour: completed,
    summaryArchived: archived,
    // V1.3.x : la tournée planifiée est vidée : plus de « Démarrer » possible
    // sur la même liste après la fin (seul l'encadrement peut la rouvrir).
    ...(completed.affectationId ? { tour: null, stops: [], loadedTourType: null } : { tour: null }),
    screen: SCREENS.SUMMARY,
    highlightedStopId: null,
    fitToken: current.fitToken + 1,
  });
  // V1.1 L8 : Island « Tournée enregistrée » à coche verte, sous-titre avec le nom de la tournée.
  if (archived) {
    show({
      tone: 'success',
      icon: 'check',
      title: 'Tournée enregistrée',
      detail: `${completed.tourTypeName ?? 'Tournée du jour'} · disponible dans l'historique`,
      duration: 4500,
    });
  } else {
    showToast('Tournée terminée — récapitulatif conservé sur ce téléphone');
  }
  return true;
}

/** Nouvelle tentative d'archivage depuis le récapitulatif. */
export async function retrySummaryArchive() {
  const state = getState();
  if (!state.summaryTour || state.summaryArchived) return false;
  try {
    await saveTour(restoreTour(state.summaryTour));
    setState({ summaryArchived: true, liveTour: null });
    showToast('Tournée archivée');
    return true;
  } catch {
    showToast('Archivage impossible : réessayez plus tard.', { duration: 5000 });
    return false;
  }
}

/** Quitte le récapitulatif sans perdre une tournée qui n'a pas pu être archivée. */
export function leaveSummary() {
  const state = getState();
  setState({
    screen: SCREENS.HOME,
    summaryTour: null,
    summaryArchived: false,
    liveTour: state.summaryArchived ? null : state.liveTour,
    highlightedStopId: null,
    fitToken: state.fitToken + 1,
  });
}

/* ===== V1.28 lot 4 : recalcul silencieux avec le trafic au retour en ligne ===== */

// UNE seule tentative par tournée : après l'échec ou le succès, la prévision
// locale/estimée n'est pas relancée automatiquement (le bouton « Recalculer »
// reste disponible pour l'utilisateur).
let dernierRecalculSilencieuxId = null;

/**
 * Dès que l'appli repasse en ligne, une tournée en cours dont la prévision vient
 * du téléphone (« local » ou « estimation ») est recalculée UNE fois avec le
 * trafic, SANS changer l'ordre des arrêts restants (replanRemaining avec
 * fixedOrder — jamais recalculateTraffic(), qui réoptimise l'ordre).
 * Silencieux : ni capsule ni toast. En cas d'échec, la prévision locale est gardée.
 */
export async function recalculTraficSilencieux() {
  const tour = getState().liveTour;
  if (!tour || tour.status !== 'in_progress') return false;
  const source = tour.prediction?.source;
  if (source !== 'local' && source !== 'estimation') return false;
  if (tour.id === dernierRecalculSilencieuxId) return false;
  const { movable } = liveSplit(tour);
  const fixedOrder = movable.map((stop) => stop.id);
  if (fixedOrder.length === 0) return false;
  dernierRecalculSilencieuxId = tour.id;
  const timeout = creerTimeoutAbort(20_000);
  try {
    const done = await replanRemaining({ fixedOrder, signal: timeout.signal });
    return Boolean(done);
  } catch {
    return false; // échec : on garde la prévision locale
  } finally {
    timeout.nettoyer();
  }
}

if (globalThis.window) {
  surConnectivite((online) => {
    if (online) void recalculTraficSilencieux();
  });
}
