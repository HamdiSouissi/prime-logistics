// V1.3.x — Écart de tournée (en avance / à l'heure / en retard) : texte, niveau et couleurs.
// Une seule source pour En direct, le détail de suivi, l'Historique et l'appli chauffeur.
// Convention : ecartMin > 0 = en retard, < 0 = en avance (projection − prévision figée au départ).

/** Seuil (min) en dessous duquel la tournée est « à l'heure ». */
export const SEUIL_A_L_HEURE_MIN = 5;

/** Couleurs Apple par niveau (texte, fond à 15 %). */
export const COULEURS_ECART = {
  heure: { texte: '#636366', fond: 'rgba(142, 142, 147, .15)', plein: '#8E8E93' },
  avance: { texte: '#1E7B34', fond: 'rgba(52, 199, 89, .15)', plein: '#34C759' },
  retard: { texte: '#7A5D00', fond: 'rgba(255, 204, 0, .2)', plein: '#FFCC00' },
  retard_fort: { texte: '#B25E00', fond: 'rgba(255, 149, 0, .15)', plein: '#FF9500' },
  retard_critique: { texte: '#C4271D', fond: 'rgba(255, 59, 48, .15)', plein: '#FF3B30' },
};

/**
 * Durée lisible à partir d'un nombre de minutes (valeur absolue) :
 * 45 → « 45 min », 60 → « 1 h », 130 → « 2 h 10 min », 285 → « 4 h 45 min ».
 */
export function formaterDuree(minutes) {
  const total = Math.round(Math.abs(Number(minutes) || 0));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/**
 * Niveau d'un écart en minutes.
 * @returns {'heure'|'avance'|'retard'|'retard_fort'|'retard_critique'|null}
 */
export function niveauEcart(ecartMin) {
  if (ecartMin === null || ecartMin === undefined || ecartMin === '') return null;
  const n = Number(ecartMin);
  if (!Number.isFinite(n)) return null;
  if (Math.abs(n) <= SEUIL_A_L_HEURE_MIN) return 'heure';
  if (n < 0) return 'avance';
  if (n < 60) return 'retard';
  if (n <= 120) return 'retard_fort';
  return 'retard_critique';
}

/** Texte complet : « À l'heure », « En avance de 25 min », « En retard de 2 h 10 min ». */
export function texteEcart(ecartMin) {
  const niveau = niveauEcart(ecartMin);
  if (niveau === null) return '';
  if (niveau === 'heure') return 'À l’heure';
  const duree = formaterDuree(ecartMin);
  return niveau === 'avance' ? `En avance de ${duree}` : `En retard de ${duree}`;
}

/** Vrai si l'écart compte comme un retard (> 5 min). */
export function estEnRetard(ecartMin) {
  const niveau = niveauEcart(ecartMin);
  return niveau === 'retard' || niveau === 'retard_fort' || niveau === 'retard_critique';
}

/** Couleur du halo du marqueur : rouge au-delà de 2 h, orange de 1 h à 2 h, sinon aucun. */
export function couleurHaloEcart(ecartMin) {
  const niveau = niveauEcart(ecartMin);
  if (niveau === 'retard_critique') return COULEURS_ECART.retard_critique.plein;
  if (niveau === 'retard_fort') return COULEURS_ECART.retard_fort.plein;
  return null;
}

/** Style en ligne d'une pastille d'écart (fond 15 %, texte plein). */
export function styleEcart(ecartMin) {
  const niveau = niveauEcart(ecartMin);
  if (niveau === null) return {};
  const c = COULEURS_ECART[niveau];
  return { background: c.fond, color: c.texte };
}

/**
 * V1.28 lot 4 : ligne « écart » d'un écran de tournée à partir de la prévision
 * recalculée (recalculateLive). Sans prévision exploitable (forecast null),
 * jamais « À l'heure · 0 min » par défaut : le libellé devient « Écart » et la
 * valeur « — ».
 * @param {{diffS?: number}|null} forecast résultat de recalculateLive() (ou null)
 * @returns {{label: string, value: string, tone: string}}
 */
export function statsEcart(forecast) {
  if (!forecast) return { label: 'Écart', value: '—', tone: '' };
  const diffS = Math.round(forecast.diffS ?? 0);
  const ecartMin = Math.round(diffS / 60);
  const niveau = niveauEcart(ecartMin) ?? 'heure';
  const label = niveau === 'heure' ? 'À l’heure' : niveau === 'avance' ? 'En avance de' : 'En retard de';
  const value = niveau === 'heure' ? '0 min' : formaterDuree(ecartMin);
  const tone = { heure: '', avance: 'success', retard: 'warning', retard_fort: 'orange', retard_critique: 'danger' }[niveau];
  return { label, value, tone };
}
