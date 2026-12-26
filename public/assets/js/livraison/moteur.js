// V1.4 — Moteur pur du protocole de livraison (ordre des étapes ; les obligations sont portées par les blocs).

import { bloc } from './blocs/index.js';
import { actionApplicable } from './regles.js';

export { MOTIFS_COURTS, actionApplicable, motifCourt, totauxLivraison } from './regles.js';

/** Vérifie si une action donnée est satisfaite selon les règles du §2.1. */
export function obligationsActionSatisfaite(action, valeur, lignes = [], arretsTournee = [], unites = [], reponses = {}) {
  // Une mesure à zone facultative est quand même jugée : hors plage, elle exige note, décision et photo.
  // Un bon de livraison facultatif est aussi jugé : vide il passe, mais tout écart saisi exige son motif.
  const toujoursJuge = (action?.bloc === 'mesure' && action.zone) || action?.bloc === 'liste_bl_modifiable';
  if (!action?.obligatoire && !toujoursJuge) return true;
  const val = valeur && typeof valeur === 'object' ? valeur : {};
  return bloc(action.bloc).satisfait(action, val, { lignes, arretsTournee, unites, reponses });
}

/** Vérifie si toutes les actions obligatoires d'une étape sont satisfaites. */
export function obligationsEtapeSatisfaite(definition, codeEtape, reponses = {}, lignes = [], arretsTournee = [], unites = []) {
  const etape = (definition?.etapes || []).find((e) => e.code === codeEtape);
  if (!etape) return false;
  const repEtape = reponses?.[codeEtape] || {};
  return (etape.actions || []).every((action) => !actionApplicable(action, reponses)
    || obligationsActionSatisfaite(action, repEtape[action.code], lignes, arretsTournee, unites, reponses));
}

/**
 * Calcule l'état de chaque étape : 'validee' | 'disponible' | 'verrouillee'.
 * Règles §2.2 : ouverture, groupe_libre, sequence, cloture.
 */
export function etatsEtapes(definition, etapesValidees = []) {
  const etapes = definition?.etapes || [];
  const validees = new Set(etapesValidees || []);
  const ouverturesOk = etapes
    .filter((e) => e.regle === 'ouverture')
    .every((e) => validees.has(e.code));
  const toutesAutresOk = etapes
    .filter((e) => e.regle !== 'cloture')
    .every((e) => validees.has(e.code));

  const etats = {};
  for (let i = 0; i < etapes.length; i += 1) {
    const etape = etapes[i];
    if (validees.has(etape.code)) {
      etats[etape.code] = 'validee';
      continue;
    }
    if (etape.regle === 'ouverture') {
      etats[etape.code] = 'disponible';
    } else if (etape.regle === 'groupe_libre') {
      etats[etape.code] = ouverturesOk ? 'disponible' : 'verrouillee';
    } else if (etape.regle === 'sequence') {
      const precedentesOk = etapes.slice(0, i).every((p) => validees.has(p.code));
      etats[etape.code] = precedentesOk ? 'disponible' : 'verrouillee';
    } else if (etape.regle === 'cloture') {
      etats[etape.code] = toutesAutresOk ? 'disponible' : 'verrouillee';
    } else {
      etats[etape.code] = 'verrouillee';
    }
  }
  return etats;
}

/** Retourne la prochaine étape disponible non validée dans l'ordre de la définition. */
export function prochaineEtapeDisponible(definition, etapesValidees = [], etapeCourante = null) {
  const etapes = definition?.etapes || [];
  const etats = etatsEtapes(definition, etapesValidees);
  const dispo = etapes.filter((e) => etats[e.code] === 'disponible');
  if (dispo.length === 0) return etapeCourante ?? etapes[0]?.code ?? null;
  if (etapeCourante) {
    const idxCourant = etapes.findIndex((e) => e.code === etapeCourante);
    const suivante = dispo.find((e) => etapes.findIndex((x) => x.code === e.code) > idxCourant);
    if (suivante) return suivante.code;
  }
  return dispo[0].code;
}

