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

/** Motif de refus d'un bac d'après les décisions saisies, ou null. */
function motifRefus(definition, reponses, unite) {
  for (const etape of definition?.etapes || []) {
    for (const action of etape.actions || []) {
      if (action.bloc !== 'mesure' || action.zone !== unite.zone) continue;
      const rep = reponses?.[etape.code]?.[action.code];
      if (rep?.decision === 'refuse' && horsPlage(action, rep.valeur)) return MOTIF_TEMPERATURE;
    }
  }
  const scelle = scellesSaisis(definition, reponses)[unite.id];
  return scelle && scelle.etat !== 'intact' && scelle.decision === 'refuse' ? MOTIF_SCELLE : null;
}

/** Bacs à refuser, ou à rendre à nouveau remettables après correction : [{unite, champs}]. */
export function refusAAppliquer(definition, reponses, unites) {
  const maj = [];
  for (const unite of unites || []) {
    if (unite.statut === 'manquant') continue;
    const motif = motifRefus(definition, reponses, unite);
    const refuseParNous = unite.statut === 'refuse' && MOTIFS_SIGNALEMENT.includes(unite.motif);
    if (motif && !(unite.statut === 'refuse' && unite.motif === motif)) maj.push({ unite, champs: { statut: 'refuse', motif } });
    else if (!motif && refuseParNous) maj.push({ unite, champs: { statut: 'charge', motif: null } });
  }
  return maj;
}

/** « DE L’OFFICINE », « DE L’ÉTABLISSEMENT » d'après le nom du type de point. */
export function duLieu(nomType) {
  const mot = String(nomType ?? '').split(' ')[0].toLocaleUpperCase('fr-FR');
  return /^[AEÉÈIOUH]/.test(mot) ? `DE L’${mot}` : `DU ${mot}`;
}
