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

// ------------------------------------------------------------------ V1.3.x suppression depuis l'Historique

/** Compteur de la barre d'action du mode sélection. */
export function texteCompteurSelection(n) {
  const nombre = Number.isFinite(Number(n)) ? Math.max(0, Math.trunc(Number(n))) : 0;
  if (nombre === 0) return 'Aucune tournée sélectionnée';
  if (nombre === 1) return '1 tournée sélectionnée';
  return `${nombre} tournées sélectionnées`;
}

/** Titre de la confirmation de suppression multiple (singulier/pluriel). */
export function texteTitreSuppressionSelection(n) {
  return Number(n) > 1 ? `Voulez-vous supprimer les ${n} tournées sélectionnées ?` : 'Voulez-vous supprimer la tournée sélectionnée ?';
}

/** Message de la confirmation multiple ; aVenir = éléments qui préviendront leur chauffeur. */
export function texteMessageSuppressionSelection(n, aVenir = 0) {
  const base = Number(n) > 1
    ? 'Elles seront définitivement retirées de l’historique.'
    : 'Elle sera définitivement retirée de l’historique.';
  if (Number(aVenir) <= 0) return base;
  const avertissement = Number(aVenir) > 1
    ? `${aVenir} en cours ou à venir : les chauffeurs seront prévenus.`
    : '1 en cours ou à venir : le chauffeur sera prévenu.';
  return `${base} ${avertissement}`;
}

/** Notification de réussite : « Tournée supprimée » / « N tournées supprimées ». */
export function texteNotificationSuppression(n) {
  return Number(n) > 1 ? `${n} tournées supprimées` : 'Tournée supprimée';
}

/** Détail « déjà supprimée(s) » quand le serveur ignore des éléments. */
export function texteDejaSupprimees(n) {
  return Number(n) > 1 ? `${n} déjà supprimées` : '1 déjà supprimée';
}

/** Message de la confirmation de suppression depuis le détail d'une tournée. */
export function texteSuppressionDetail({ nom, date, prenom = '', prevenir = false }) {
  const base = `${nom || 'Tournée'} · ${date || '—'} sera définitivement retirée de l’historique.`;
  return prevenir && prenom ? `${base} ${prenom} sera prévenu.` : base;
}

/**
 * Vrai si la suppression préviendra le chauffeur : tournée en cours, pas partie
 * ou à venir (date >= aujourd'hui), hors tournée clôturée. Même règle que le serveur.
 */
export function lignePrevenirChauffeur(ligne, aujourdhui = '') {
  if (!ligne || !ligne.chauffeur?.id) return false;
  if (ligne.statut === 'terminee' || ligne.statut === 'incomplete') return false;
  return String(ligne.date ?? '').slice(0, 10) >= String(aujourdhui ?? '');
}
