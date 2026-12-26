// Règles pures partagées par le moteur et les blocs (aucun DOM).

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

/** Une action conditionnée (`si`) ne s'applique que pour les valeurs prévues du choix visé. */
export function actionApplicable(action, reponses = {}) {
  const si = action?.si;
  if (!si) return true;
  const valeur = reponses?.[si.etape]?.[si.action]?.valeur;
  return Array.isArray(si.valeurs) && si.valeurs.includes(valeur);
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

/** Nom d'une étape : « Accès » au lieu de « À quai » après « Pas de quai ici ». */
export function nomEtape(etape, reponses) {
  const regle = etape?.nom_si;
  return regle && (regle.valeurs ?? []).includes(reponses?.[etape.code]?.[regle.action]?.valeur) ? regle.nom : etape?.nom;
}
