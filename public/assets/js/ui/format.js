/**
 * « 0 point », « 1 point », « 2 points » : en français, le pluriel commence à 2.
 * @param {string} [affiche] nombre déjà mis en forme (séparateurs de milliers)
 */
export function accord(n, singulier, pluriel = `${singulier}s`, affiche = n) {
  return `${affiche} ${Number(n) > 1 ? pluriel : singulier}`;
}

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
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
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

const HEURE_24_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  hourCycle: 'h23',
});

/** Formate une date ou chaîne ISO en heure 24 h « HH:MM » (fuseau Europe/Paris), indépendante de la langue. */
export function formatHeure24(input) {
  if (input === null || input === undefined || input === '') return '';
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '';
  const parts = HEURE_24_FORMATTER.formatToParts(date);
  let hh = '';
  let mm = '';
  for (const p of parts) {
    if (p.type === 'hour') hh = p.value;
    else if (p.type === 'minute') mm = p.value;
  }
  if (hh === '24') hh = '00';
  return `${hh.padStart(2, '0')}:${mm.padStart(2, '0')}`;
}

/** Date AAAA-MM-JJ à l'heure LOCALE du téléphone (décalage en jours via setDate, jamais en millisecondes). */
export function dateLocaleIso(decalageJours = 0) {
  const d = new Date();
  d.setDate(d.getDate() + decalageJours);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const jour = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${jour}`;
}
