// Modèle d'exécution d'une tournée. Aucun compteur temps réel : les durées
// sont toujours dérivées des horodatages, y compris après reprise sur iOS.

import { recalculateLive } from './core/prediction.js';

export const STOP_STATUSES = ['pending', 'en_route', 'arrived', 'done', 'failed', 'skipped'];
// V1.1 L7 : « paused » = tournée en pause (la file d'actions terrain est gelée).
export const TOUR_STATUSES = ['planned', 'in_progress', 'paused', 'completed'];
const MAX_STOPS = 25;

function makeId() {
  return globalThis.crypto?.randomUUID?.()
    ?? `t-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function iso(now) {
  return new Date(now).toISOString();
}

function isIso(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function msBetween(start, end) {
  if (!isIso(start) || !isIso(end)) return 0;
  return Math.max(0, Date.parse(end) - Date.parse(start));
}

/** Convertit une position navigateur ou une Pos déjà normalisée. */
export function toPos(position) {
  if (!position) return null;
  const latitude = position.coords?.latitude ?? position.lat;
  const longitude = position.coords?.longitude ?? position.lon ?? position.lng;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const accuracy = position.coords?.accuracy ?? position.accuracyM;

  return {
    lat: latitude,
    lon: longitude,
    accuracyM: Number.isFinite(accuracy) ? Math.round(accuracy) : null,
    at: isIso(position.at) ? position.at : iso(position.timestamp ?? Date.now()),
  };
}

/** Champs D3 d'un arrêt, bornés : nom, contact, type, enseigne et créneau. */
function stopDetails(stop) {
  const window = stop.window && typeof stop.window === 'object'
    ? { start: stop.window.start ?? null, end: stop.window.end ?? null }
    : null;
  return {
    nom: String(stop.nom ?? '').trim().slice(0, 60),
    telephone: String(stop.telephone ?? '').trim().slice(0, 40),
    email: String(stop.email ?? '').trim().slice(0, 120),
    informations: String(stop.informations ?? '').trim().slice(0, 500),
    ...(stop.demande_email ? { demande_email: String(stop.demande_email).trim().slice(0, 160) } : {}),
    ...(stop.demande_consigne ? { demande_consigne: String(stop.demande_consigne).trim().slice(0, 200) } : {}),
    type: stop.type === 'boutique' ? 'boutique' : (stop.type === 'magasin' ? 'magasin' : null),
    enseigne: typeof stop.enseigne === 'string' ? stop.enseigne.slice(0, 40) : null,
    // Nombre de cagettes saisi sur la fiche du point (null = non renseigné).
    cagettes: Number.isFinite(Number(stop.cagettes)) && stop.cagettes !== null && stop.cagettes !== ''
      ? Math.min(999, Math.max(0, Math.round(Number(stop.cagettes)))) : null,
    window,
  };
}

export function toStop(stop, order) {
  return {
    id: String(stop.id ?? `stop-${order}`),
    order,
    label: String(stop.label ?? `Arrêt ${order + 1}`).slice(0, 200),
    // V1.3.2 : adresse d'un point de tournée type (le libellé y est le nom du point).
    secondary: String(stop.secondary ?? '').trim().slice(0, 200),
    // V1.1.2 D3 : nom, contact, type et créneau suivent l'arrêt (fiche du point, listes).
    ...stopDetails(stop),
    lat: Number(stop.lat),
    lon: Number(stop.lon ?? stop.lng),
    status: 'pending',
    navLaunchedAt: null,
    arrivedAt: null,
    arrivedPos: null,
    doneAt: null,
    skippedAt: isIso(stop.skippedAt) ? stop.skippedAt : null,
    failedAt: isIso(stop.failedAt) ? stop.failedAt : null,
    failReason: String(stop.failReason ?? '').slice(0, 200) || null,
    failNote: String(stop.failNote ?? stop.note ?? '').slice(0, 200),
    serviceS: 0,
    note: String(stop.note ?? '').slice(0, 200),
    serviceSPredicted: Number(stop.serviceSPredicted ?? stop.service_s) || 1200,
    etaAt: isIso(stop.etaAt) ? stop.etaAt : null,
    placeId: stop.placeId ?? null,
    numero: stop.numero ?? null,
    preparation: stop.preparation ?? null,
  };
}

function planSnapshot(plan) {
  if (!plan || typeof plan !== 'object') return null;
  return {
    order: Array.isArray(plan.order) ? plan.order.slice(0, MAX_STOPS) : [],
    legs: Array.isArray(plan.legs) ? plan.legs : [],
    geometry: plan.geometry ?? null,
    duration_s: Number(plan.total_duration_s ?? plan.duration_s) || 0,
    distance_m: Number(plan.total_distance_m ?? plan.distance_m) || 0,
    method: plan.algorithm ?? plan.method ?? null,
    traffic: plan.traffic && typeof plan.traffic === 'object' ? plan.traffic : { used: plan.traffic === true },
    eta: plan.eta && typeof plan.eta === 'object' ? plan.eta : {},
    prediction: plan.prediction && typeof plan.prediction === 'object' ? plan.prediction : null,
    // Matrice OSRM : recalcul local quand le livreur réorganise les arrêts restants.
    matrix: plan.matrix && Array.isArray(plan.matrix.ids) ? plan.matrix : null,
    // V1.1.1 C1 : le récapitulatif sait si la tournée revenait au dépôt.
    returnToDepot: plan.returnToDepot !== false && plan.return_to_depot !== false,
  };
}

/** Prévision figée au départ, conservée même après une fin anticipée. */
function predictionSnapshot(plan) {
  const prediction = plan?.prediction;
  if (!prediction || typeof prediction !== 'object') return null;
  return {
    departAtPlanned: isIso(prediction.departAtPlanned) ? prediction.departAtPlanned : null,
    endAtPredicted: isIso(prediction.endAtPredicted) ? prediction.endAtPredicted : null,
    endAtRange: Array.isArray(prediction.endAtRange) ? prediction.endAtRange : [],
    drivingS: Number(prediction.drivingS) || 0,
    serviceS: Number(prediction.serviceS) || 0,
    trafficDelayS: Number(prediction.trafficDelayS) || 0,
    source: typeof prediction.source === 'string' ? prediction.source : null,
    model: prediction.model && typeof prediction.model === 'object' ? prediction.model : null,
    legs: Array.isArray(prediction.legs) ? prediction.legs : [],
  };
}

/** Crée une tournée planifiée à partir du plan OSRM et des arrêts ordonnés. */
export function createTour({ depot, plan, stops }, options = {}) {
  const now = options.now ?? Date.now();
  const ordered = Array.isArray(stops) ? stops.slice(0, MAX_STOPS) : [];

  return {
    id: options.id ?? makeId(),
    createdAt: iso(now),
    status: 'planned',
    // V1.1 : la tournée de l'historique garde la tournée type du jour (nullable).
    tourTypeId: typeof options.tourTypeId === 'string' ? options.tourTypeId : null,
    tourTypeName: typeof options.tourTypeName === 'string' ? options.tourTypeName : null,
    // V1.2 M4b : l'affectation du planning dont vient la tournée (nullable).
    affectationId: typeof options.affectationId === 'string' ? options.affectationId : null,
    depot: depot && Number.isFinite(Number(depot.lat)) && Number.isFinite(Number(depot.lng ?? depot.lon))
      ? { label: String(depot.label ?? 'Dépôt'), lat: Number(depot.lat), lon: Number(depot.lng ?? depot.lon) }
      : null,
    plan: planSnapshot(plan),
    prediction: predictionSnapshot(plan),
    startedAt: null,
    startPos: null,
    loadingPlannedS: Number(options.loadingPlannedS) || 0,
    loadingDoneAt: null,
    endedAt: null,
    endPos: null,
    stops: ordered.map((stop, index) => toStop({
      ...stop,
      etaAt: stop.etaAt ?? plan?.eta?.[stop.id] ?? null,
      serviceSPredicted: stop.serviceSPredicted ?? 1200,
    }, index + 1)),
    pauses: { count: 0, totalS: 0, history: [], current: null },
    totals: {
      plannedDurationS: Number(plan?.total_duration_s ?? plan?.duration_s) || 0,
      plannedDistanceM: Number(plan?.total_distance_m ?? plan?.distance_m) || 0,
      realS: 0,
      onSiteS: 0,
      drivingS: 0,
      deltaS: 0,
      delivered: 0,
      failed: 0,
    },
  };
}

/** Totaux calculés uniquement depuis les horodatages présents dans le modèle. */
export function recomputeTotals(tour, options = {}) {
  if (!tour || tour.status === 'planned') return tour;
  const now = options.now ?? Date.now();
  const end = tour.status === 'completed' && isIso(tour.endedAt) ? tour.endedAt : iso(now);
  const realS = msBetween(tour.startedAt, end) / 1000;
  const onSiteS = tour.stops.reduce((sum, stop) => {
    if (!isIso(stop.arrivedAt) || !isIso(stop.doneAt)) return sum;
    return sum + msBetween(stop.arrivedAt, stop.doneAt) / 1000;
  }, 0);
  const plannedDurationS = Number(tour.totals?.plannedDurationS) || 0;
  // V1.1 L7 : le temps de pause est exclu de Conduite et Sur place.
  const pauses = tour.pauses ?? {};
  const pauseS = (Number(pauses.totalS) || 0)
    + (pauses.current?.startedAt ? Math.max(0, msBetween(pauses.current.startedAt, end) / 1000) : 0);
  const effectiveS = Math.max(0, realS - pauseS);
  const onSiteEffectiveS = Math.min(Math.max(0, onSiteS), effectiveS);

  return {
    ...tour,
    totals: {
      ...tour.totals,
      realS: Math.round(realS),
      onSiteS: Math.round(onSiteEffectiveS),
      drivingS: Math.max(0, Math.round(effectiveS - onSiteEffectiveS)),
      pauseS: Math.round(pauseS),
      deltaS: Math.round(effectiveS - plannedDurationS),
      delivered: tour.stops.filter((stop) => stop.status === 'done').length,
      failed: tour.stops.filter((stop) => stop.status === 'failed').length,
    },
  };
}

/**
 * V1.1 L7 : met la tournée en pause (motif figé, modifiable pendant la pause).
 * L'heure de début est enregistrée : la pause survit à la fermeture de l'appli.
 */
export function pauseTour(tour, reason = 'Déjeuner', options = {}) {
  if (!tour || tour.status !== 'in_progress') return tour;
  const safeReason = PAUSE_REASONS.includes(reason) ? reason : 'Autre';
  return recomputeTotals({
    ...tour,
    status: 'paused',
    pauses: {
      ...(tour.pauses ?? { count: 0, totalS: 0, history: [] }),
      current: { id: options.pauseId ?? null, reason: safeReason, startedAt: iso(options.now ?? Date.now()) },
    },
  }, options);
}

/** Change le motif pendant une pause en cours. */
export function setPauseReason(tour, reason) {
  if (!tour || tour.status !== 'paused') return tour;
  const safeReason = PAUSE_REASONS.includes(reason) ? reason : 'Autre';
  return recomputeTotals({
    ...tour,
    pauses: { ...(tour.pauses ?? {}), current: { id: tour.pauses.current?.id ?? null, reason: safeReason, startedAt: tour.pauses.current?.startedAt ?? iso(Date.now()) } },
  });
}

/** Reprend la tournée : la pause devient une entrée d'historique (motif, début, durée). */
export function resumeTour(tour, options = {}) {
  if (!tour || tour.status !== 'paused') return tour;
  const now = options.now ?? Date.now();
  const pauses = tour.pauses ?? { count: 0, totalS: 0, history: [] };
  const startedAt = pauses.current?.startedAt ?? null;
  const durationS = startedAt ? Math.max(0, Math.round(msBetween(startedAt, iso(now)) / 1000)) : 0;
  const history = [
    ...(pauses.history ?? []),
    ...(startedAt ? [{
      reason: pauses.current?.reason ?? 'Autre',
      startedAt,
      endedAt: iso(now),
      durationS,
    }] : []),
  ];
  return startTourInPlace({
    ...recomputeTotals(tour, { now }),
    status: 'in_progress',
    pauses: {
      count: history.length,
      totalS: history.reduce((sum, item) => sum + item.durationS, 0),
      history,
      current: null,
    },
  }, options);
}

/** Reprend « in_progress » sans toucher à startedAt ni à la position de départ. */
function startTourInPlace(tour, options = {}) {
  return recomputeTotals(tour, options);
}

/** Démarre la tournée ; la permission GPS est gérée par l'appelant, jamais ici. */
export function startTour(tour, position = null, options = {}) {
  if (!tour || tour.status !== 'planned') return tour;
  const now = options.now ?? Date.now();

  return recomputeTotals({
    ...tour,
    status: 'in_progress',
    startedAt: iso(now),
    startPos: toPos(position),
  }, options);
}

/**
 * Rélance la prévision depuis l'heure réelle de départ et la fige comme référence
 * (A5 / PREDICTION §1). Sans cela, un départ tardif afficherait une fin prévue
 * calculée pour l'heure de départ prévue, et l'écart serait incohérent.
 */
export function freezePrediction(tour, now = new Date(), factors = {}) {
  if (!tour || !tour.prediction || tour.status === 'planned') return tour;

  const forecast = recalculateLive(tour, now, factors);
  if (!forecast) return tour;

  const stops = tour.stops.map((stop) => {
    const eta = forecast.etaAt?.[stop.id];
    return eta ? { ...stop, etaAt: eta } : stop;
  });

  return {
    ...tour,
    stops,
    prediction: {
      ...tour.prediction,
      departAtPlanned: tour.startedAt ?? tour.prediction.departAtPlanned ?? null,
      endAtPredicted: forecast.endAt,
      drivingS: forecast.drivingS,
      serviceS: forecast.serviceS,
      trafficDelayS: Number(tour.prediction.trafficDelayS) || 0,
      etaAt: forecast.etaAt ?? {},
    },
  };
}

/**
 * V1.28 lot 4 : prévision de repli construite sur le téléphone quand la tournée
 * démarre hors ligne (aucun calcul serveur) ou que la prévision est inexploitable.
 * - `tour.plan.legs` exploitable (≥ 2 jambes) : durées et distances du plan
 *   (`duration_s ?? durationS`, `distance_m ?? distanceM`), source « local » ;
 * - sinon distances à vol d'oiseau entre les points du trajet × 1,4 à 25 km/h,
 *   source « estimation ».
 * Le service de chaque arrêt vient de `serviceSPredicted`. La forme est celle
 * d'une predictionSnapshot() : recalculateLive() et freezePrediction() peuvent
 * s'en servir comme référence figée. Renvoie la prévision existante si elle est
 * déjà exploitable, null si rien ne peut être construit.
 */
export function predictionLocale(tour) {
  if (!tour || !Array.isArray(tour.stops) || tour.stops.length === 0) return tour?.prediction ?? null;
  const existante = tour.prediction;
  if (existante && Array.isArray(existante.legs) && existante.legs.length >= 2) return existante;

  const stops = tour.stops;
  const depot = tour.depot && Number.isFinite(Number(tour.depot.lat)) ? tour.depot : null;
  let legs = null;
  let source = 'local';

  const legsPlan = Array.isArray(tour.plan?.legs) ? tour.plan.legs : [];
  if (legsPlan.length >= 2) {
    legs = legsPlan.map((leg, index) => ({
      from: Number.isInteger(leg?.from) ? leg.from : index,
      to: Number.isInteger(leg?.to) ? leg.to : index + 1,
      durationS: Math.max(0, Number(leg?.duration_s ?? leg?.durationS) || 0),
      distanceM: Math.max(0, Number(leg?.distance_m ?? leg?.distanceM) || 0),
      source: 'local',
    }));
  } else {
    // Estimation : vol d'oiseau × 1,4 (facteur routier) à 25 km/h entre points
    // consécutifs (dépôt compris quand il est connu), comme recalculateLive().
    source = 'estimation';
    const points = depot ? [depot, ...stops] : [...stops];
    const retourDepot = Boolean(depot) && tour.plan?.returnToDepot !== false;
    const pairs = retourDepot ? [...points, depot] : points;
    legs = [];
    for (let index = 0; index < pairs.length - 1; index += 1) {
      const distance = distanceM(pairs[index], pairs[index + 1]);
      const distanceRoutiere = distance === null ? 0 : Math.round(distance * 1.4);
      legs.push({
        from: index,
        to: index + 1,
        durationS: Math.round((distanceRoutiere * 3600) / (25 * 1000)), // 25 km/h
        distanceM: distanceRoutiere,
        source: 'estimation',
      });
    }
  }
  if (!legs || legs.length < 2) return existante ?? null;

  const drivingS = legs.reduce((somme, leg) => somme + leg.durationS, 0);
  const serviceS = stops.reduce((somme, stop) => somme + (Number(stop?.serviceSPredicted) || 0), 0);
  // Fin prévue de référence : maintenant + conduite + service (même structure que
  // recalculateLive : pas de service après la dernière jambe, retour dépôt compris).
  let time = Date.now();
  for (let index = 0; index < legs.length; index += 1) {
    time += legs[index].durationS * 1000;
    if (index < legs.length - 1 && stops[index]) {
      time += (Number(stops[index].serviceSPredicted) || 0) * 1000;
    }
  }

  return {
    departAtPlanned: isIso(tour.startedAt) ? tour.startedAt : (existante?.departAtPlanned ?? null),
    endAtPredicted: new Date(time).toISOString(),
    endAtRange: [],
    drivingS,
    serviceS,
    trafficDelayS: 0,
    source,
    model: null,
    legs,
  };
}

/** Demeure vrai après rechargement : une tournée commencée reste reprenable. */
export function restoreTour(raw) {
  if (!raw || typeof raw !== 'object' || !TOUR_STATUSES.includes(raw.status)) return null;
  if (!Array.isArray(raw.stops) || raw.stops.length > MAX_STOPS) return null;

  const stops = raw.stops.map((stop, index) => {
    if (!stop || typeof stop !== 'object' || !STOP_STATUSES.includes(stop.status)) return null;
    if (!Number.isFinite(Number(stop.lat)) || !Number.isFinite(Number(stop.lon ?? stop.lng))) return null;

    return {
      id: String(stop.id ?? `stop-${index + 1}`),
      // Numéro affiché : commence à 1 (une ancienne donnée à 0 est ramenée à sa place réelle).
      order: Number.isInteger(stop.order) && stop.order >= 1 ? stop.order : index + 1,
      label: String(stop.label ?? `Arrêt ${index + 1}`).slice(0, 200),
      // V1.3.2 : adresse d'un point de tournée type (le libellé y est le nom du point).
      secondary: String(stop.secondary ?? '').trim().slice(0, 200),
      // V1.1.2 D3 : nom, contact, type et créneau suivent l'arrêt (fiche du point, listes).
        ...stopDetails(stop),
      lat: Number(stop.lat),
      lon: Number(stop.lon ?? stop.lng),
      status: stop.status,
      navLaunchedAt: isIso(stop.navLaunchedAt) ? stop.navLaunchedAt : null,
      arrivedAt: isIso(stop.arrivedAt) ? stop.arrivedAt : null,
      arrivedPos: toPos(stop.arrivedPos),
      doneAt: isIso(stop.doneAt) ? stop.doneAt : null,
      skippedAt: isIso(stop.skippedAt) ? stop.skippedAt : null,
      failedAt: isIso(stop.failedAt) ? stop.failedAt : null,
      failReason: String(stop.failReason ?? '').slice(0, 200) || null,
      failNote: String(stop.failNote ?? stop.note ?? '').slice(0, 200),
      serviceS: Number.isFinite(Number(stop.serviceS)) ? Math.max(0, Number(stop.serviceS)) : 0,
      note: String(stop.note ?? '').slice(0, 200),
      serviceSPredicted: Number.isFinite(Number(stop.serviceSPredicted)) ? Math.max(0, Number(stop.serviceSPredicted)) : 1200,
      etaAt: isIso(stop.etaAt) ? stop.etaAt : null,
      placeId: stop.placeId ?? null,
      numero: stop.numero ?? null,
      preparation: stop.preparation ?? null,
    };
  });
  if (stops.some((stop) => stop === null)) return null;

  const restauree = recomputeTotals({
    id: String(raw.id ?? makeId()),
    createdAt: isIso(raw.createdAt) ? raw.createdAt : iso(Date.now()),
    status: raw.status,
    depot: raw.depot && typeof raw.depot === 'object' ? raw.depot : null,
    plan: planSnapshot(raw.plan),
    prediction: predictionSnapshot({ prediction: raw.prediction ?? raw.plan?.prediction }),
    tourTypeId: typeof raw.tourTypeId === 'string' ? raw.tourTypeId : null,
    tourTypeName: typeof raw.tourTypeName === 'string' ? raw.tourTypeName : null,
    affectationId: typeof raw.affectationId === 'string' ? raw.affectationId : null,
    startedAt: isIso(raw.startedAt) ? raw.startedAt : null,
    startPos: toPos(raw.startPos),
    loadingPlannedS: Number(raw.loadingPlannedS) || 0,
    loadingDoneAt: isIso(raw.loadingDoneAt) ? raw.loadingDoneAt : null,
    endedAt: isIso(raw.endedAt) ? raw.endedAt : null,
    endPos: toPos(raw.endPos),
    stops,
    pauses: pausesSnapshot(raw.pauses),
    totals: raw.totals && typeof raw.totals === 'object' ? raw.totals : {},
  });
  // V1.28 lot 4 : une tournée en cours sans prévision serveur exploitable (démarrée
  // hors ligne) reçoit la prévision locale de repli — « Fin prévue » existe dès le
  // démarrage, même sans réseau. Les tournées terminées ou planifiées ne sont pas touchées.
  if (restauree && ['in_progress', 'paused'].includes(restauree.status)) {
    const prediction = predictionLocale(restauree);
    if (prediction && prediction !== restauree.prediction) {
      // V1.28 correctif : predictionLocale() couvre TOUTES les jambes et TOUS les
      // arrêts, y compris ceux déjà livrés. La référence est figée sur ce qui RESTE
      // à faire (freezePrediction recalcule endAtPredicted via recalculateLive sur
      // les arrêts restants) : l'écart démarre donc à 0 à la restauration, puis
      // évolue normalement. freezePrediction est dans ce fichier — pas d'import.
      return freezePrediction({ ...restauree, prediction }, new Date());
    }
  }
  return restauree;
}

/** Motifs de pause autorisés (segmenté L7). */
export const PAUSE_REASONS = ['Déjeuner', 'Essence', 'Autre'];

/** Structure des pauses (V1.1 L7) : motif, début, durée ; conservée en IndexedDB. */
function pausesSnapshot(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const history = (Array.isArray(source.history) ? source.history : [])
    .filter((item) => item && typeof item === 'object' && isIso(item.startedAt))
    .slice(0, 50)
    .map((item) => ({
      reason: PAUSE_REASONS.includes(item.reason) ? item.reason : 'Autre',
      startedAt: item.startedAt,
      endedAt: isIso(item.endedAt) ? item.endedAt : null,
      durationS: Number.isFinite(Number(item.durationS)) ? Math.max(0, Number(item.durationS)) : 0,
    }));
  return {
    count: history.length,
    totalS: history.reduce((sum, item) => sum + item.durationS, 0),
    history,
    current: source.current && PAUSE_REASONS.includes(source.current.reason) && isIso(source.current.startedAt)
      ? { id: typeof source.current.id === 'string' ? source.current.id : null, reason: source.current.reason, startedAt: source.current.startedAt }
      : null,
  };
}

/**
 * Applique une action terrain. `undoSnapshot` est fourni par l'appelant :
 * le toast peut restaurer l'objet identique à celui d'avant l'action.
 */
export function applyStopAction(tour, stopId, action, input = {}) {
  if (!tour || tour.status !== 'in_progress') return tour;
  const index = tour.stops.findIndex((stop) => stop.id === stopId);
  if (index < 0) return tour;
  const now = input.now ?? Date.now();
  const current = tour.stops[index];
  const patch = { ...current };

  if (action === 'navigate') {
    patch.status = 'en_route';
    patch.navLaunchedAt = iso(now);
  } else if (action === 'arrive') {
    patch.statusBeforeArrive = current.status === 'en_route' ? 'en_route' : 'pending';
    patch.status = 'arrived';
    patch.arrivedAt = iso(now);
    patch.arrivedPos = toPos(input.position);
  } else if (action === 'cancel_arrive') {
    if (current.status !== 'arrived') return tour;
    patch.status = (current.statusBeforeArrive === 'en_route' || current.navLaunchedAt) ? 'en_route' : 'pending';
    patch.arrivedAt = null;
    patch.arrivedPos = null;
    delete patch.statusBeforeArrive;
  } else if (action === 'done' || action === 'failed') {
    const reason = String(input.failReason ?? input.reason ?? '').trim().slice(0, 200);
    if (action === 'failed' && reason === '') return tour;
    const note = String(input.failNote ?? input.note ?? '').trim().slice(0, 200);
    patch.status = action;
    patch.doneAt = iso(now);
    patch.note = note;
    if (action === 'failed') {
      // Motif obligatoire (A8) ; la précision reste facultative et plafonnée.
      patch.failedAt = iso(now);
      patch.failReason = reason;
      patch.failNote = note;
    }
    patch.serviceS = Math.round(msBetween(patch.arrivedAt, patch.doneAt) / 1000);
  } else {
    return tour;
  }

  const stops = [...tour.stops];
  stops[index] = patch;
  return recomputeTotals({ ...tour, stops }, input);
}

/** Clôture la tournée, avec position finale facultative si le GPS est refusé. */
export function completeTour(tour, position = null, options = {}) {
  if (!tour || tour.status !== 'in_progress') return tour;
  const now = options.now ?? Date.now();

  const stops = tour.stops.map((stop) => (['pending', 'en_route', 'arrived'].includes(stop.status)
    ? { ...stop, status: 'skipped', skippedAt: iso(now) }
    : stop));

  return recomputeTotals({
    ...tour,
    status: 'completed',
    endedAt: iso(now),
    endPos: toPos(position),
    stops,
  }, options);
}

/** Prochain arrêt encore à traiter, dans l'ordre du plan. */
export function nextStop(tour) {
  return tour?.stops.find((stop) => ['pending', 'en_route', 'arrived'].includes(stop.status)) ?? null;
}

/** Distance simple entre deux positions, pour l'alerte douce à l'arrivée. */
export function distanceM(from, to) {
  if (!from || !to || !Number.isFinite(Number(from.lat)) || !Number.isFinite(Number(to.lat))) {
    return null;
  }
  const toRad = (value) => (value * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(Number(to.lat) - Number(from.lat));
  const dLon = toRad(Number(to.lon ?? to.lng) - Number(from.lon ?? from.lng));
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(Number(from.lat))) * Math.cos(toRad(Number(to.lat))) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * earthRadius * Math.asin(Math.sqrt(a)));
}
