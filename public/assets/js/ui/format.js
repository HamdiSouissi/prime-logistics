/** Formate une distance en kilomètres avec une décimale. */
export function formatDistance(meters) {
  const km = (Number(meters) || 0) / 1000;
  return `${km.toFixed(1).replace('.', ',')} km`;
}

/** Formate une durée en « 1 h 12 » ou « 9 min ». */
export function formatDuration(seconds) {
  const totalMinutes = Math.max(0, Math.round((Number(seconds) || 0) / 60));
  if (totalMinutes < 60) return `${totalMinutes} min`;

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes}`;
}

/** Formate le temps d'un tronçon avec un signe « + ». */
export function formatLeg(seconds) {
  return `+ ${formatDuration(seconds)}`;
}
