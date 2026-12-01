// « Réorganiser la tournée » : calculs purs, sans DOM ni réseau.
// Les durées viennent de la matrice OSRM renvoyée par l'optimisation, recalées sur la
// prévision (trafic, coefficients horaires) de l'ordre déjà calculé : pour cet ordre,
// le résultat local retombe exactement sur les chiffres affichés par le serveur.

const DEFAULT_SERVICE_S = 1200;
// Repli sans matrice (anciennes tournées enregistrées) : vol d'oiseau × 1,3 à 35 km/h.
const DETOUR = 1.3;
const FALLBACK_SPEED_MS = 35 / 3.6;

function toRad(value) {
  return (value * Math.PI) / 180;
}

function haversine(a, b) {
  const lat1 = Number(a?.lat); const lng1 = Number(a?.lng ?? a?.lon);
  const lat2 = Number(b?.lat); const lng2 = Number(b?.lng ?? b?.lon);
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return 0;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** Coût brut d'un tronçon : matrice si disponible, sinon estimation à vol d'oiseau. */
function rawCost(tour, points, fromId, toId) {
  const matrix = tour?.matrix;
  if (matrix) {
    const from = matrix.ids.indexOf(String(fromId));
    const to = matrix.ids.indexOf(String(toId));
    const duration = Number(matrix.durations?.[from]?.[to]);
    const distance = Number(matrix.distances?.[from]?.[to]);
    if (from >= 0 && to >= 0 && Number.isFinite(duration) && Number.isFinite(distance)) {
      return { duration, distance };
    }
  }
  const distance = haversine(points.get(String(fromId)), points.get(String(toId))) * DETOUR;
  return { duration: distance / FALLBACK_SPEED_MS, distance };
}

/** Séquence complète départ (dépôt ou point d'origine) → arrêts → dépôt. */
function sequence(order, originId = 'depot') {
  return [String(originId ?? 'depot'), ...order.map(String), 'depot'];
}

function rawTotals(tour, points, order) {
  const ids = sequence(order);
  let duration = 0;
  let distance = 0;
  for (let index = 0; index < ids.length - 1; index += 1) {
    const cost = rawCost(tour, points, ids[index], ids[index + 1]);
    duration += cost.duration;
    distance += cost.distance;
  }
  return { duration, distance };
}

/** Vrai si deux ordres sont identiques. */
export function sameOrder(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length
    && a.every((id, index) => String(id) === String(b[index]));
}

/** Déplace l'élément `from` à la position `to` (copie). */
export function moveItem(order, from, to) {
  const next = [...order];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/**
 * Évalue un ordre de passage sans appel réseau.
 *
 * @param {object} tour Tournée calculée (order, legs, matrix, drivingS, total_distance_m…).
 * @param {Array<string>} order Identifiants d'arrêts dans l'ordre voulu.
 * @param {{depot:object, stops:Array<object>, departAt:string|null, originId?:string}} context
 *   `originId` : point de départ du calcul (tournée en cours : arrêt où l'on est arrivé ou dernier livré).
 * @returns {{order:Array<string>, legs:Array<object>, eta:object, endAt:string|null,
 *   drivingS:number, distanceM:number, serviceS:number}}
 */
export function evaluateOrder(tour, order, { depot, stops, departAt, originId = 'depot' }) {
  const points = new Map((Array.isArray(stops) ? stops : []).map((stop) => [String(stop.id), stop]));
  if (depot) points.set('depot', depot);

  // Recalage sur la prévision de l'ordre calculé par le serveur.
  const base = rawTotals(tour, points, tour.order);
  const baseDriving = Number(tour.drivingS) || Number(tour.total_duration_s) || base.duration;
  const baseDistance = Number(tour.total_distance_m) || base.distance;
  const durationFactor = base.duration > 0 ? baseDriving / base.duration : 1;
  const distanceFactor = base.distance > 0 ? baseDistance / base.distance : 1;

  const count = Math.max(1, tour.order.length);
  const fallbackService = Number(tour.serviceS) > 0 ? Number(tour.serviceS) / count : DEFAULT_SERVICE_S;
  const serviceOf = (id) => {
    const value = Number(tour.serviceById?.[id]);
    return Number.isFinite(value) && value >= 0 ? value : fallbackService;
  };

  const start = Date.parse(departAt ?? tour.prediction?.departAtPlanned ?? '');
  const hasClock = Number.isFinite(start);
  let clock = hasClock ? start : 0;
  let drivingS = 0;
  let distanceM = 0;
  let serviceS = 0;
  const eta = {};
  const legs = [];
  const ids = sequence(order, originId);

  // V1.1 : créneaux évalués localement (Réorganiser) comme côté serveur.
  const detail = [];
  let lateTotalMin = 0;

  for (let index = 0; index < ids.length - 1; index += 1) {
    const cost = rawCost(tour, points, ids[index], ids[index + 1]);
    const duration = cost.duration * durationFactor;
    const distance = cost.distance * distanceFactor;
    legs.push({ from: ids[index], to: ids[index + 1], duration_s: duration, distance_m: distance });
    drivingS += duration;
    distanceM += distance;
    clock += duration * 1000;
    const target = ids[index + 1];
    if (target !== 'depot') {
      if (hasClock) eta[target] = new Date(clock).toISOString();
      // Créneau du point : attente si trop tôt, retard si après la fin.
      const stop = points.get(target);
      const win = stop?.window ?? null;
      let waitMin = 0;
      let lateMin = 0;
      let arrivalMs = clock;
      if (win && hasClock) {
        const endMin = parseClock(win.end);
        if (endMin !== null) {
          const endMs = startOfDay(clock) + endMin * 60000;
          if (clock > endMs) {
            lateMin = Math.round((clock - endMs) / 60000);
            lateTotalMin += lateMin;
          }
        }
        const startMin = parseClock(win.start);
        if (startMin !== null) {
          const startMs = startOfDay(clock) + startMin * 60000;
          if (clock < startMs) {
            waitMin = Math.round((startMs - clock) / 60000);
            arrivalMs = startMs;
          }
        }
      }
      if (hasClock) {
        detail.push({
          id: target,
          arrival: new Date(arrivalMs).toISOString(),
          wait_min: waitMin,
          late_min: lateMin,
          window_ok: lateMin === 0,
        });
      }
      const service = serviceOf(target);
      serviceS += service;
      clock = arrivalMs + service * 1000;
    }
  }

  return {
    order: order.map(String),
    legs,
    eta,
    endAt: hasClock ? new Date(clock).toISOString() : null,
    drivingS,
    distanceM,
    serviceS,
    // V1.1 : attentes, retards et total par arrêt.
    detail,
    lateTotalMin,
  };
}

/** « 07:00 » → 420 (minutes), sinon null. */
function parseClock(value) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

/** Minuit du jour d'un instant (ms). */
function startOfDay(ms) {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * Écart avec l'ordre optimisé : minutes et mètres en plus (négatif = mieux).
 * @returns {{minutes:number, meters:number}}
 */
export function deltaFromOptimal(evaluation, optimal) {
  const end = Date.parse(evaluation?.endAt ?? '');
  const best = Date.parse(optimal?.endAt ?? '');
  const minutes = Number.isFinite(end) && Number.isFinite(best)
    ? Math.round((end - best) / 60000)
    : Math.round(((Number(evaluation?.drivingS) || 0) - (Number(optimal?.drivingS) || 0)) / 60);
  const meters = (Number(evaluation?.distanceM) || 0) - (Number(optimal?.distanceM) || 0);
  return { minutes, meters };
}

/** « +8 min · +2,8 km par rapport à l'optimisé » (ou « Ordre optimisé »). */
export function deltaLabel({ minutes, meters }) {
  if (Math.abs(minutes) < 1 && Math.abs(meters) < 100) return 'Aussi rapide que l’optimisé';
  const sign = (value) => (value > 0 ? '+' : value < 0 ? '−' : '');
  const km = `${sign(meters)}${(Math.abs(meters) / 1000).toFixed(1).replace('.', ',')} km`;
  return `${sign(minutes)}${Math.abs(minutes)} min · ${km} par rapport à l’optimisé`;
}
