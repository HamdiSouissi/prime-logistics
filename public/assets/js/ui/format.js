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

/**
 * Créneau d'un arrêt en forme courte : « 7h–10h », « avant 10h », « après 7h ».
 * Source unique de tous les écrans (V1.1.1 C2).
 * @param {{start?: ?string, end?: ?string}|null} win
 */
export function windowLabel(win) {
  if (!win) return '';
  const short = (time) => String(time).replace(/^(\d{2}):(\d{2})$/, (all, h, m) => (m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`));
  const start = win.start ? short(win.start) : null;
  const end = win.end ? short(win.end) : null;
  if (start && end) return `${start}–${end}`;
  if (end) return `avant ${end}`;
  return start ? `après ${start}` : '';
}
