// Géométrie et couleurs des tronçons d'itinéraire, sans Leaflet ni DOM.
// Les deux formes de géométrie sont acceptées : tableau plat du serveur et GeoJSON normalisé.

// Tournée en cours : trajet à venir en trait plein noir sur halo blanc (avec flèches), parcouru en pointillés gris.
const COLORS = Object.freeze({
  done: '#B9B9BE',
  current: '#0A0A0A',
  pending: '#0A0A0A',
  approximate: '#B9B9BE',
});
const HALOS = Object.freeze({
  done: null,
  current: '#FFFFFF',
  pending: '#FFFFFF',
  approximate: null,
});
const WEIGHTS = Object.freeze({
  planned: 5,
  done: 4,
  current: 7,
  pending: 5,
});
// Un arrêt sauté a déjà été traité : son tronçon reste gris, comme un échec.
const FINAL_STATUSES = new Set(['done', 'failed', 'skipped']);
const ACTIVE_STATUSES = new Set(['pending', 'en_route', 'arrived']);

function pairToLatLng(value) {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lng = Number(value[0]);
  const lat = Number(value[1]);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
}

/** Convertit `[[lng, lat]]` ou `{ coordinates: [[lng, lat]] }` en points Leaflet. */
export function pointsOf(geometry) {
  const coordinates = Array.isArray(geometry) ? geometry : geometry?.coordinates;
  if (!Array.isArray(coordinates)) return [];
  return coordinates.map(pairToLatLng).filter(Boolean);
}

function pointOfStop(stop) {
  if (!stop) return null;
  const lat = Number(stop.lat);
  const lng = Number(stop.lng ?? stop.lon);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
}

function endpointOf(leg, side, pointsById, depotPoint) {
  const id = leg?.[side];
  if (id === 'depot' || id === undefined || id === null) return depotPoint;
  return pointsById.get(String(id)) ?? null;
}

/**
 * Construit un style par tronçon, y compris le retour au dépôt.
 *
 * @param {object} plan Plan avec `order` et `legs`.
 * @param {Array<object>} stops Arrêts ordonnés du plan.
 * @param {object|null} tour Tournée live ou archivée, porteuse des statuts.
 * @param {object|null} depot Point de départ/retour.
 * @returns {Array<object>} `{ points, color, weight, opacity, kind }` par tronçon.
 */
export function segmentStyles(plan, stops, tour = null, depot = null, { roadLeg = null } = {}) {
  const legs = Array.isArray(plan?.legs) ? plan.legs : [];
  if (legs.length === 0) return [];

  const pointsById = new Map();
  for (const stop of [...(Array.isArray(stops) ? stops : []), ...(Array.isArray(tour?.stops) ? tour.stops : [])]) {
    const point = pointOfStop(stop);
    if (stop?.id !== undefined && point) pointsById.set(String(stop.id), point);
  }
  const depotPoint = pointOfStop(depot);
  const statusById = new Map(
    (Array.isArray(tour?.stops) ? tour.stops : [])
      .filter((stop) => stop?.id !== undefined)
      .map((stop) => [String(stop.id), stop.status])
  );
  const completed = tour?.status === 'completed';
  const inProgress = tour?.status === 'in_progress';
  let currentFound = false;

  return legs.map((leg, index) => {
    let points = pointsOf(leg?.geometry);
    // V1.1.2 D1 : un tronçon sans tracé réel (anciennes sauvegardes, réseau indisponible)
    // est relié par ses extrémités, mais jamais en trait plein : pointillés gris.
    let approximate = Boolean(leg?.approximate) || points.length < 2;
    if (approximate && !plan?.draft && typeof roadLeg === 'function') {
      // V1.3 : tracé routier récupéré à part (route.legs) → trait normal sur les routes.
      const from = endpointOf(leg, 'from', pointsById, depotPoint);
      const to = endpointOf(leg, 'to', pointsById, depotPoint);
      const road = from && to ? roadLeg(from, to) : null;
      if (Array.isArray(road) && road.length >= 2) {
        points = road;
        approximate = false;
      }
    }
    if (points.length < 2) {
      const from = endpointOf(leg, 'from', pointsById, depotPoint);
      const to = endpointOf(leg, 'to', pointsById, depotPoint);
      if (from && to) points = [from, to];
    }

    const targetId = String(leg?.to ?? plan?.order?.[index] ?? '');
    const status = statusById.get(targetId);
    let kind = 'pending';
    if (completed) kind = 'done';
    else if (inProgress && ACTIVE_STATUSES.has(status) && !currentFound) {
      kind = 'current';
      currentFound = true;
    } else if (FINAL_STATUSES.has(status)) kind = 'done';

    if (approximate && !plan?.draft) kind = 'approximate';
    const halo = HALOS[kind];
    const live = completed || inProgress;
    if (plan?.draft && kind === 'done') {
      return { points, color: COLORS.done, weight: WEIGHTS.done, opacity: 1, dashArray: null, halo: null, haloWeight: 0, kind };
    }
    if (kind === 'approximate') {
      return {
        points, color: COLORS.approximate, weight: 4, opacity: 0.9, dashArray: '2 9',
        halo: null, haloWeight: 0, approximate: true, kind,
      };
    }
    if (plan?.draft) {
      // Ordre en cours de réorganisation : droites en pointillés, vrai tracé après « Enregistrer ».
      return {
        points, color: COLORS.pending, weight: 4, opacity: 1, dashArray: '2 9',
        halo: HALOS.pending, haloWeight: 10, kind: 'draft',
      };
    }
    return {
      points,
      color: COLORS[kind],
      weight: kind === 'current' ? WEIGHTS.current : (!live && kind === 'pending') ? WEIGHTS.planned : WEIGHTS[kind],
      // Tournée en cours : le trajet restant est en trait plein (avec flèches), le trajet déjà
      // fait en pointillés gris. Tournée terminée / planifiée : rendu inchangé.
      opacity: 1,
      dashArray: inProgress && kind === 'done' ? '1 10' : null,
      halo,
      haloWeight: halo ? (kind === 'current' ? 11 : 10) : 0,
      kind,
    };
  });
}
