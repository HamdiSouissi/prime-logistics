// Bloc « mesure » : une température comparée à un seuil, avec photo et décision au-delà.

export const VALEUR_MIN = -60;
export const VALEUR_MAX = 60;

/** « 3,2 », « 3.2 » ou « −18 » → nombre à une décimale ; null si illisible ou hors bornes. */
export function lireMesure(texte) {
  const propre = String(texte ?? '').trim().replace(',', '.').replace('−', '-');
  if (!/^-?\d{1,2}(\.\d*)?$/.test(propre)) return null;
  const n = Math.round(Number(propre) * 10) / 10;
  return n >= VALEUR_MIN && n <= VALEUR_MAX ? n : null;
}

export const depasse = (action, valeur) => typeof valeur === 'number' && valeur > Number(action.seuil_max);

export default {
  type: 'mesure',

  satisfait(action, reponse) {
    if (action.peut_absent && reponse?.absent === true) return true;
    const valeur = reponse?.valeur;
    if (typeof valeur !== 'number' || valeur < VALEUR_MIN || valeur > VALEUR_MAX) return false;
    if (action.photo_obligatoire && !(typeof reponse.media_id === 'string' && reponse.media_id.trim() !== '')) return false;
    if (!depasse(action, valeur)) return true;
    const note = String(reponse.note ?? '').trim();
    if (!action.decision) return note !== '';
    return reponse.decision === 'refuse' || (reponse.decision === 'reserve' && note !== '');
  },
};
