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

  return {
    order: orderedStops.map((stop) => stop.id),
    legs,
    total_duration_s: Number(result.duration) || 0,
    total_distance_m: Number(result.distance) || 0,
    geometry,
    traffic: false,
    algorithm: result.method,
  };
}
