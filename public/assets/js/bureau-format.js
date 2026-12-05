// Utilitaires partagés de formatage pour l'interface bureau (V1.3 Lot C).

export const PALETTE_TOURNEES = ['#D11F2B', '#0A84FF', '#248A3D', '#C77700', '#8E5CF5'];

/**
 * Couleur fixe d'une tournée type selon le rang de son nom dans la liste triée.
 * Repli sur le numéro présent dans le nom si la liste triée n'est pas fournie.
 */
export function couleurTournee(nom, nomsTries = null) {
  const cible = String(nom ?? '').trim();
  if (Array.isArray(nomsTries) && nomsTries.length > 0) {
    const tries = [...nomsTries].map((v) => String(v ?? '').trim()).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
    const idx = tries.indexOf(cible);
    if (idx >= 0) return PALETTE_TOURNEES[idx % PALETTE_TOURNEES.length];
  }
  const match = /(\d+)/.exec(cible);
  if (match) {
    const rang = Math.max(1, Number(match[1]));
    return PALETTE_TOURNEES[(rang - 1) % PALETTE_TOURNEES.length];
  }
  return PALETTE_TOURNEES[0];
}

/** « Karim Benali » → « Karim B. », « Karim B. » → « Karim B. ». */
export function nomCourt(nom) {
  const parties = String(nom ?? '').trim().split(/\s+/).filter(Boolean);
  if (parties.length === 0) return '';
  if (parties.length === 1) return parties[0];
  return `${parties[0]} ${parties[1].charAt(0).toUpperCase()}.`;
}

/** « Mehdi R. » → « Mehdi ». */
export function prenomDe(nom) {
  return String(nom ?? '').trim().split(/\s+/)[0] || '';
}

/** « Karim B. » → « KB ». */
export function initialesNom(nom) {
  const parties = String(nom ?? '').trim().split(/\s+/).filter(Boolean);
  if (parties.length === 0) return '?';
  return parties.slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('');
}

/** Formate une durée estimée en secondes : « ~5 h 40 » ou « ~45 min », '' si <= 0. */
export function formaterDureeEstimee(secondes) {
  const s = Number(secondes);
  if (!Number.isFinite(s) || s <= 0) return '';
  const totalMin = Math.round(s / 60);
  if (totalMin < 60) return `~${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `~${h} h` : `~${h} h ${String(m).padStart(2, '0')}`;
}

/** Ajoute dureeS à HH:MM et renvoie « ~HH:MM » (ou '' si invalide). */
export function heureFinEstimee(departHhMm, dureeS) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(departHhMm ?? '').trim());
  const s = Number(dureeS);
  if (!m || !Number.isFinite(s) || s <= 0) return '';
  const totalMin = Number(m[1]) * 60 + Number(m[2]) + Math.round(s / 60);
  const hh = Math.floor(totalMin / 60) % 24;
  const mm = totalMin % 60;
  return `~${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
