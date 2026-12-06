// Prédiction côté téléphone : aucune donnée n'est envoyée au serveur ici.
// Les durées des tronçons viennent de la planification ; elles sont seulement
// réévaluées selon la tranche horaire après chaque action terrain.

const COEFFICIENTS = [
  ['00:00', 1.00], ['06:30', 1.15], ['07:00', 1.45],
  ['09:30', 1.20], ['16:00', 1.45], ['19:30', 1.05],
];

/** Heure de départ proposée (A5 / PREDICTION §2), toujours modifiable. */
export function plannedDeparture(now = new Date(), habitual = '05:00') {
  const [hours, minutes] = String(habitual || '05:00').split(':').map(Number);
  const today = new Date(now);
  today.setHours(hours || 0, minutes || 0, 0, 0);
  const hour = Number(String(now.getHours()).padStart(2, '0'));

  if (now < today) return today.toISOString();
  if (hour >= 12) {
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString();
  }
  const rounded = new Date(now);
  rounded.setSeconds(0, 0);
  rounded.setMinutes(Math.ceil(rounded.getMinutes() / 5) * 5);
  return rounded.toISOString();
}

/** Libellé court « HH:MM » dans le fuseau du téléphone. */
export function clockLabel(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(date);
}

/**
 * Fourchette autour d'une fin prévue : ±10 % de la durée prévue, au moins 10 min.
 * Sans départ exploitable, seul le plancher de 10 min s'applique.
 */
export function predictionRange(endAt, departAt = null) {
  const end = new Date(endAt).getTime();
  if (!Number.isFinite(end)) return [null, null];

  const start = departAt === null || departAt === undefined ? null : new Date(departAt).getTime();
  const durationMs = start !== null && Number.isFinite(start) ? Math.max(0, end - start) : 0;
  const amplitudeMs = Math.max(10 * 60 * 1000, durationMs * 0.10);

  return [new Date(end - amplitudeMs), new Date(end + amplitudeMs)];
}

function coefficient(date) {
  const hour = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  let value = 1;
  for (const [start, factor] of COEFFICIENTS) {
    if (hour < start) break;
    value = factor;
  }
  return value;
}

/**
 * Recalcule la fin prévue depuis l'heure réelle, sans aucune requête réseau.
 * Les arrêts terminés sont ignorés : leur durée réelle est déjà connue.
 */
export function recalculateLive(tour, now = new Date(), factors = {}) {
  const prediction = tour?.prediction;
  const legs = prediction?.legs ?? [];
  const stops = tour?.stops ?? [];
  if (!Array.isArray(legs) || legs.length < 2 || !Array.isArray(stops)) return null;

  const remainingStops = stops.filter((stop) => stop.status === 'pending'
    || stop.status === 'en_route' || stop.status === 'arrived');
  const firstIndex = stops.findIndex((stop) => stop.id === remainingStops[0]?.id);
  if (firstIndex < 0) return null;

  let time = new Date(now);
  const etaAt = {};
  const startIndex = Math.max(0, Math.min(firstIndex, stops.length - 1));
  let drivingS = 0;
  let serviceS = 0;

  for (let index = startIndex; index < legs.length; index += 1) {
    const leg = legs[index];
    const date = new Date(time);
    const day = date.getDay() === 0 || date.getDay() === 6 ? 'weekend' : 'weekday';
    const bucket = `${day}-${String(date.getHours()).padStart(2, '0')}:00`;
    const learned = Number(factors[bucket]);
    const factor = Number.isFinite(learned) && learned > 0 && learned < 4 ? learned : coefficient(date);
    const durationS = Math.max(0, Number(leg.durationS || 0) * factor);
    const arrival = new Date(time.getTime() + durationS * 1000);
    drivingS += durationS;
    time = arrival;
    if (index < legs.length - 1) {
      const stop = stops[index];
      const key = stop?.id;
      if (key) etaAt[key] = arrival.toISOString();
      const predicted = Math.max(0, Number(stop?.serviceSPredicted || 0));
      const elapsed = stop?.status === 'arrived' && stop.arrivedAt
        ? Math.max(0, (now.getTime() - Date.parse(stop.arrivedAt)) / 1000)
        : 0;
      const service = Math.max(120, predicted - elapsed);
      serviceS += service;
      time = new Date(time.getTime() + service * 1000);
    }
  }

  // V1.1 L7 : le temps de pause ne compte pas comme retard. La référence
  // figée au départ est décalée du total des pauses, et les arrivées futures
  // sont décalées de la pause en cours.
  const pauses = tour.pauses ?? {};
  const currentPauseS = pauses.current?.startedAt
    ? Math.max(0, (now.getTime() - Date.parse(pauses.current.startedAt)) / 1000)
    : 0;
  const completedPauseS = Number(pauses.totalS) || 0;
  const reference = prediction.endAtPredicted ? new Date(prediction.endAtPredicted).getTime() : null;
  const rawDiffS = reference === null ? 0 : Math.round((time.getTime() - reference) / 1000);
  const diffS = rawDiffS - Math.round(completedPauseS);

  const shiftedEtaAt = Object.fromEntries(
    Object.entries(etaAt).map(([id, value]) => {
      const ms = Date.parse(value ?? '');
      if (!Number.isFinite(ms)) return [id, value];
      return [id, new Date(ms + currentPauseS * 1000).toISOString()];
    })
  );

  return {
    endAt: new Date(time.getTime() + currentPauseS * 1000).toISOString(),
    etaAt: shiftedEtaAt,
    drivingS,
    serviceS,
    pauseS: Math.round(currentPauseS),
    diffS,
  };
}
