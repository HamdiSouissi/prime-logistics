// V1.4 — Moteur pur du protocole de livraison (états des étapes, obligations, totaux).

export const MOTIFS_COURTS = {
  'Produit manquant': 'Manquant',
  'Étagère trop pleine': 'Étagère',
  'Refus magasin': 'Refus',
  'Autre': 'Autre',
  'Ajouté sur place': 'Ajouté',
};

export function motifCourt(motif) {
  if (!motif) return '';
  return MOTIFS_COURTS[motif] ?? String(motif);
}

const STATUTS_FINAUX = new Set(['livre', 'refuse', 'avarie', 'retour']);

/** Une action conditionnée (`si`) ne s'applique que pour les valeurs prévues du choix visé. */
export function actionApplicable(action, reponses = {}) {
  const si = action?.si;
  if (!si) return true;
  const valeur = reponses?.[si.etape]?.[si.action]?.valeur;
  return Array.isArray(si.valeurs) && si.valeurs.includes(valeur);
}

/** Bloc `scan_unites` : chargement (tout pointé) ou remise (au moins un colis remis, tous traités). */
function unitesSatisfaites(mode, unites) {
  const liste = unites || [];
  if (mode === 'chargement') return liste.every((u) => u.statut !== 'attendu');
  if (!liste.some((u) => u.statut === 'livre')) return false;
  return liste.every((u) => {
    if (u.statut === 'manquant') return true;
    if (!STATUTS_FINAUX.has(u.statut)) return false;
    if (u.statut === 'refuse' || u.statut === 'avarie') {
      return Boolean(String(u.motif ?? '').trim() || String(u.note ?? '').trim());
    }
    return true;
  });
}

/** Vérifie si une action donnée est satisfaite selon les règles du §2.1. */
export function obligationsActionSatisfaite(action, valeur, lignes = [], arretsTournee = [], unites = []) {
  if (!action?.obligatoire) return true;
  const val = valeur && typeof valeur === 'object' ? valeur : {};
  switch (action.bloc) {
    case 'photo':
    case 'signature':
      return typeof val.media_id === 'string' && val.media_id.trim() !== '';

    case 'compteur_par_point': {
      const min = Number.isFinite(Number(action.min)) ? Number(action.min) : 0;
      if (!Array.isArray(arretsTournee) || arretsTournee.length === 0) return false;
      return arretsTournee.every((id) => {
        const v = val[id];
        return v !== null && v !== undefined && Number.isFinite(Number(v)) && Number(v) >= min;
      });
    }

    case 'saisie_produits':
      if (val.aucun === true) return true;
      return (lignes || []).some((l) => l.type === 'perime');

    case 'liste_bl_modifiable': {
      const bl = (lignes || []).filter((l) => l.type === 'bl');
      if (bl.length === 0) return false;
      return bl.every((l) => {
        if (l.qte_initiale === null || l.qte_initiale === undefined) return true;
        if (Number(l.qte_finale) === Number(l.qte_initiale)) return true;
        const m = String(l.motif ?? '').trim();
        if (!m) return false;
        if (m === 'Autre' && !String(l.note ?? '').trim()) return false;
        return true;
      });
    }

    case 'texte':
      return String(val.texte ?? '').trim() !== '';

    case 'choix':
      return (action.options || []).some((o) => o.code === val.valeur);

    case 'scan_unites':
      return unitesSatisfaites(action.mode, unites);

    case 'resume':
    default:
      return true;
  }
}

/** Vérifie si toutes les actions obligatoires d'une étape sont satisfaites. */
export function obligationsEtapeSatisfaite(definition, codeEtape, reponses = {}, lignes = [], arretsTournee = [], unites = []) {
  const etape = (definition?.etapes || []).find((e) => e.code === codeEtape);
  if (!etape) return false;
  const repEtape = reponses?.[codeEtape] || {};
  return (etape.actions || []).every((action) => !actionApplicable(action, reponses)
    || obligationsActionSatisfaite(action, repEtape[action.code], lignes, arretsTournee, unites));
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

/** Totaux pour les écrans Résumé et Fiche (jamais de somme périmés + livrés). */
export function totauxLivraison(lignes = []) {
  let perimes = 0;
  let blPrevu = 0;
  let blLivre = 0;
  let ecarts = 0;
  let aPreparation = false;
  for (const l of lignes || []) {
    if (l.type === 'perime') {
      perimes += Number(l.qte_finale || 0);
    } else if (l.type === 'bl') {
      const qInit = l.qte_initiale;
      const qFin = Number(l.qte_finale || 0);
      blLivre += qFin;
      if (qInit !== null && qInit !== undefined) {
        aPreparation = true;
        blPrevu += Number(qInit);
        if (qFin !== Number(qInit)) ecarts += 1;
      }
    }
  }
  return {
    perimes, blPrevu, blLivre, ecarts, aPreparation,
    totalPerimes: perimes, totalBlPrevu: blPrevu, totalBlLivre: blLivre, totalEcarts: ecarts,
  };
}
