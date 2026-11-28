// Adapte la réponse de l'API au modèle consommé par l'écran de tournée.

/**
 * Construit le modèle d'affichage sans recalcul ni appel réseau.
 *
 * @param {object} result Données `data` de la réponse optimize.
 * @param {Array<object>} stops Adresses saisies par l'utilisateur.
 * @returns {object} Modèle attendu par tour.js et map.js.
 */
export function toTourModel(result, stops) {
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

  return {
    order: orderedStops.map((stop) => stop.id),
    legs,
    total_duration_s: Number(result.duration) || 0,
    total_distance_m: Number(result.distance) || 0,
    geometry,
    traffic: result.traffic && typeof result.traffic === 'object'
      ? result.traffic
      : { used: false, reason: 'disabled' },
    eta: result.eta && typeof result.eta === 'object' ? result.eta : {},
    prediction,
    endAtPredicted: prediction?.endAtPredicted ?? null,
    drivingS: Number(prediction?.drivingS) || 0,
    serviceS: Number(prediction?.serviceS) || 0,
    trafficDelayS: Number(prediction?.trafficDelayS ?? result.traffic?.delayS) || 0,
    algorithm: result.method,
  };
}
