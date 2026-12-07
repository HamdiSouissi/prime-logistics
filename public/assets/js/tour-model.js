// Adapte la réponse de l'API au modèle consommé par l'écran de tournée.
import { memoriserTraces } from './road-routes.js';

/**
 * Construit le modèle d'affichage sans recalcul ni appel réseau.
 *
 * @param {object} result Données `data` de la réponse optimize.
 * @param {Array<object>} stops Adresses saisies par l'utilisateur.
 * @param {{serviceById?:object, optimal?:object|null}} extras Durées d'arrêt envoyées et
 *   résumé de l'ordre optimisé (conservé quand le livreur impose son ordre).
 * @returns {object} Modèle attendu par tour.js et map.js.
 */
export function toTourModel(result, stops, extras = {}) {
  const orderedStops = Array.isArray(result.stops) && result.stops.length > 0
    ? result.stops
    : result.order.map((index) => stops[index]).filter(Boolean);

  const geometry = Array.isArray(result.geometry)
    ? { type: 'LineString', coordinates: result.geometry }
    : result.geometry;
  // Le serveur envoie legs[].geometry sous forme de tableau plat, comme la géométrie
  // globale : sans cette normalisation le tracé découpé retombe sur une polyligne unique.
  const legs = Array.isArray(result.legs)
    ? result.legs.map((leg) => (Array.isArray(leg?.geometry)
      ? { ...leg, geometry: { type: 'LineString', coordinates: leg.geometry } }
      : leg))
    : [];

  const rawPrediction = result.prediction && typeof result.prediction === 'object' ? result.prediction : null;
  const prediction = rawPrediction ? {
    ...rawPrediction,
    departAtPlanned: rawPrediction.departAtPlanned ?? result.departAt ?? null,
    endAtPredicted: rawPrediction.endAtPredicted ?? rawPrediction.endAt ?? null,
    etaAt: Array.isArray(rawPrediction.etaAt) ? rawPrediction.etaAt : [],
  } : null;

  const matrix = result.matrix && Array.isArray(result.matrix.ids)
    && Array.isArray(result.matrix.durations) && Array.isArray(result.matrix.distances)
    ? { ids: result.matrix.ids.map(String), durations: result.matrix.durations, distances: result.matrix.distances }
    : null;
  const order = orderedStops.map((stop) => stop.id);
  const custom = result.method === 'manual';
  const endAtPredicted = prediction?.endAtPredicted ?? null;
  const drivingS = Number(prediction?.drivingS) || 0;
  const totalDistance = Number(result.distance) || 0;

  const modele = {
    order,
    legs,
    total_duration_s: Number(result.duration) || 0,
    total_distance_m: totalDistance,
    geometry,
    traffic: result.traffic && typeof result.traffic === 'object'
      ? result.traffic
      : { used: false, reason: 'disabled' },
    eta: result.eta && typeof result.eta === 'object' ? result.eta : {},
    prediction,
    endAtPredicted,
    drivingS,
    serviceS: Number(prediction?.serviceS) || 0,
    trafficDelayS: Number(prediction?.trafficDelayS ?? result.traffic?.delayS) || 0,
    algorithm: result.method,
    matrixSource: result.matrix_source ?? 'osrm',
    matrix,
    // V1.1 : créneaux horaires — arrivées détaillées, retards, fin, retour, domicile.
    arrivals: Array.isArray(result.arrivals) ? result.arrivals : [],
    lateStops: Array.isArray(result.late_stops) ? result.late_stops : [],
    lateTotalMin: Number(result.late_total_min) || 0,
    endTime: result.end_time ?? null,
    returnToDepot: result.return_to_depot !== false,
    homeLeg: result.home_leg && typeof result.home_leg === 'object' ? result.home_leg : null,
    serviceById: extras.serviceById && typeof extras.serviceById === 'object' ? extras.serviceById : {},
    // « Réorganiser » : ordre imposé par le livreur, comparé au résumé de l'ordre optimisé.
    custom,
    optimal: custom
      ? (extras.optimal ?? null)
      : { order, endAt: endAtPredicted, distanceM: totalDistance, drivingS: drivingS || Number(result.duration) || 0 },
  };
  memoriserTraces(modele, stops, extras.depot ?? null);
  return modele;
}
