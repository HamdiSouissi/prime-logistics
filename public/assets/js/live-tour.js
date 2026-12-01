// Modèle d'exécution d'une tournée. Aucun compteur temps réel : les durées
// sont toujours dérivées des horodatages, y compris après reprise sur iOS.

import { recalculateLive } from './core/prediction.js';

export const STOP_STATUSES = ['pending', 'en_route', 'arrived', 'done', 'failed', 'skipped'];
export const TOUR_STATUSES = ['planned', 'in_progress', 'completed'];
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

function toStop(stop, order) {
  return {
    id: String(stop.id ?? `stop-${order}`),
    order,
    label: String(stop.label ?? `Arrêt ${order + 1}`).slice(0, 200),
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
    depot: depot && Number.isFinite(Number(depot.lat)) && Number.isFinite(Number(depot.lng ?? depot.lon))
      ? { label: String(depot.label ?? 'Dépôt'), lat: Number(depot.lat), lon: Number(depot.lng ?? depot.lon) }
      : null,
    plan: planSnapshot(plan),
    prediction: predictionSnapshot(plan),
    startedAt: null,
    startPos: null,
    endedAt: null,
    endPos: null,
    stops: ordered.map((stop, index) => toStop({
      ...stop,
      etaAt: stop.etaAt ?? plan?.eta?.[stop.id] ?? null,
      serviceSPredicted: stop.serviceSPredicted ?? 1200,
    }, index + 1)),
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

  return {
    ...tour,
    totals: {
      ...tour.totals,
      realS: Math.round(realS),
      onSiteS: Math.round(onSiteS),
      drivingS: Math.max(0, Math.round(realS - onSiteS)),
      deltaS: Math.round(realS - plannedDurationS),
      delivered: tour.stops.filter((stop) => stop.status === 'done').length,
      failed: tour.stops.filter((stop) => stop.status === 'failed').length,
    },
  };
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

/** Demeure vrai après rechargement : une tournée commencée reste reprenable. */
export function restoreTour(raw) {
  if (!raw || typeof raw !== 'object' || !TOUR_STATUSES.includes(raw.status)) return null;
  if (!Array.isArray(raw.stops) || raw.stops.length > MAX_STOPS) return null;

  const stops = raw.stops.map((stop, index) => {
    if (!stop || typeof stop !== 'object' || !STOP_STATUSES.includes(stop.status)) return null;
    if (!Number.isFinite(Number(stop.lat)) || !Number.isFinite(Number(stop.lon ?? stop.lng))) return null;

    return {
      id: String(stop.id ?? `stop-${index + 1}`),
      order: Number.isInteger(stop.order) ? stop.order : index + 1,
      label: String(stop.label ?? `Arrêt ${index + 1}`).slice(0, 200),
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
    };
  });
  if (stops.some((stop) => stop === null)) return null;

  return recomputeTotals({
    id: String(raw.id ?? makeId()),
    createdAt: isIso(raw.createdAt) ? raw.createdAt : iso(Date.now()),
    status: raw.status,
    depot: raw.depot && typeof raw.depot === 'object' ? raw.depot : null,
    plan: planSnapshot(raw.plan),
    prediction: predictionSnapshot({ prediction: raw.prediction ?? raw.plan?.prediction }),
    tourTypeId: typeof raw.tourTypeId === 'string' ? raw.tourTypeId : null,
    tourTypeName: typeof raw.tourTypeName === 'string' ? raw.tourTypeName : null,
    startedAt: isIso(raw.startedAt) ? raw.startedAt : null,
    startPos: toPos(raw.startPos),
    endedAt: isIso(raw.endedAt) ? raw.endedAt : null,
    endPos: toPos(raw.endPos),
    stops,
    totals: raw.totals && typeof raw.totals === 'object' ? raw.totals : {},
  });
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
    patch.status = 'arrived';
    patch.arrivedAt = iso(now);
    patch.arrivedPos = toPos(input.position);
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
