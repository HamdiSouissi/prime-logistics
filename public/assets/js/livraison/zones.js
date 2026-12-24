// V1.7.0.3 — Zones de température des bacs : étiquettes, plages et refus décidés à l'arrivée (sans DOM, sauf l'étiquette).
import { el } from '../ui/dom.js';

export const MOTIF_TEMPERATURE = 'Température hors plage';
export const MOTIF_SCELLE = 'Scellé rompu ou absent';
export const MOTIFS_SIGNALEMENT = [MOTIF_TEMPERATURE, MOTIF_SCELLE];

const degres = (v) => String(v).replace('.', ',').replace('-', '−');

export const zonesDe = (definition) => (Array.isArray(definition?.zones) ? definition.zones : []);
export const zoneDe = (definition, code) => zonesDe(definition).find((z) => z.code === code) ?? null;

/** « 2–8 °C ». */
export const etiquettePlage = (zone) => (zone ? `${degres(zone.min)}–${degres(zone.max)} °C` : '');

/** Étiquette d'un bac : « Surveillé » (noir) à la place de sa zone. `null` sans zones. */
export function tagZone(definition, unite) {
  if (unite?.surveille) return el('span', { className: 'lv-tag t-k', text: 'Surveillé' });
  const zone = zoneDe(definition, unite?.zone);
  return zone ? el('span', { className: 'lv-tag t-n', text: etiquettePlage(zone) }) : null;
}

/** Hors plage : une valeur égale à une borne est acceptée. */
export function horsPlage(action, valeur) {
  if (typeof valeur !== 'number') return false;
  return valeur > Number(action.seuil_max)
    || (action.seuil_min !== undefined && action.seuil_min !== null && valeur < Number(action.seuil_min));
}

export const bacsDeZone = (unites, zone) => (unites || []).filter((u) => u.zone === zone && u.statut !== 'manquant');

/** Réponse d’un bac : par identifiant, puis par code (l’identifiant local peut différer de celui du serveur). */
export function bacSaisi(bacs, unite) {
  return bacs?.[unite.id] ?? Object.values(bacs ?? {}).find((b) => Boolean(b?.code) && b.code === unite.code);
}

/** Retire d’une table de réponses les entrées d’un bac, quel que soit leur identifiant. */
export function sansBac(bacs, unite) {
  return Object.fromEntries(Object.entries(bacs ?? {}).filter(([id, b]) => id !== unite.id && b?.code !== unite.code));
}

/** Codes des bacs refusés par une décision de l’étape A (gardés dans les réponses : ils suivent la livraison). */
export const refusAutomatiques = (reponses) => reponses?._refus?.liste?.codes ?? [];

export function noterRefusAutomatiques(liv, codes) {
  liv.reponses = { ...(liv.reponses ?? {}), _refus: { liste: { codes: [...codes] } } };
}

/** Un choix fait à la main remplace la décision de l’étape A. */
export function oublierRefusAutomatique(liv, code) {
  const codes = refusAutomatiques(liv?.reponses);
  if (codes.includes(code)) noterRefusAutomatiques(liv, codes.filter((c) => c !== code));
}

/** Scellés : réponses de toutes les étapes, indexées par bac. */
export function scellesSaisis(definition, reponses) {
  const bacs = {};
  for (const etape of definition?.etapes || []) {
    for (const action of etape.actions || []) {
      if (action.bloc === 'scelles') Object.assign(bacs, reponses?.[etape.code]?.[action.code]?.bacs ?? {});
    }
  }
  return bacs;
}

/** Pourquoi un bac refusé à l'étape A ne se remet pas. */
export const texteRefus = (motif) => `${motif}. Corrigez le contrôle pour le remettre`;

/** Motif de refus d'un bac d'après les décisions saisies, ou null (toujours null sans zones). */
export function motifRefus(definition, reponses, unite) {
  if (!zonesDe(definition).length) return null;
  for (const etape of definition?.etapes || []) {
    for (const action of etape.actions || []) {
      if (action.bloc !== 'mesure' || action.zone !== unite.zone) continue;
      const rep = reponses?.[etape.code]?.[action.code];
      if (rep?.decision === 'refuse' && horsPlage(action, rep.valeur)) return MOTIF_TEMPERATURE;
    }
  }
  const scelle = bacSaisi(scellesSaisis(definition, reponses), unite);
  return scelle && scelle.etat !== 'intact' && scelle.decision === 'refuse' ? MOTIF_SCELLE : null;
}

/** Bacs à refuser, ou à rendre à nouveau remettables après correction : [{unite, champs}]. */
export function refusAAppliquer(definition, reponses, unites) {
  const maj = [];
  const auto = new Set(refusAutomatiques(reponses));
  for (const unite of unites || []) {
    if (unite.statut === 'manquant') continue;
    const motif = motifRefus(definition, reponses, unite);
    // Seul un refus venu de l’étape A se corrige ou se rétablit : un refus fait à la main reste.
    const parNous = auto.has(unite.code) && unite.statut === 'refuse' && MOTIFS_SIGNALEMENT.includes(unite.motif);
    if (!motif) {
      if (parNous) maj.push({ unite, champs: { statut: 'charge', motif: null } });
    } else if (parNous ? unite.motif !== motif : !['refuse', 'avarie'].includes(unite.statut)) {
      maj.push({ unite, champs: { statut: 'refuse', motif } });
    }
  }
  return maj;
}

/** « DE L’OFFICINE », « DE L’ÉTABLISSEMENT » d'après le nom du type de point. */
export function duLieu(nomType) {
  const mot = String(nomType ?? '').split(' ')[0].toLocaleUpperCase('fr-FR');
  return /^[AEÉÈIOUH]/.test(mot) ? `DE L’${mot}` : `DU ${mot}`;
}
