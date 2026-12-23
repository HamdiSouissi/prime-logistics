// V1.7.0.1 — Ce que l'activité de l'entreprise change à l'écran. La définition vient
// du serveur (`livraison.config`) ; sans elle (ancien cache) : « Produits frais ».
import { getConfigLivraison } from './auth.js';

const PRODUITS_FRAIS = {
  code: 'produits_frais',
  nom: 'Produits frais en magasin',
  types: { magasin: { nom: 'Magasin', duree: 20 }, boutique: { nom: 'Boutique', duree: 5 } },
  enseigne: true,
  motifs_echec: [
    { id: 'absent', label: 'Absent' },
    { id: 'address', label: 'Adresse introuvable' },
    { id: 'access', label: 'Accès impossible' },
    { id: 'refused', label: 'Refusé' },
    { id: 'other', label: 'Autre' },
  ],
  motifs_bl: ['Produit manquant', 'Étagère trop pleine', 'Refus magasin', 'Autre'],
  modules: { produits: true, perimes: true, preparation: true, unites: false },
  unite: null,
};

/** Définition de l'activité courante. */
export function activiteCourante() {
  return getConfigLivraison()?.activite_def ?? PRODUITS_FRAIS;
}

/** « Magasin », « Professionnel »… pour le type stocké `magasin` ou `boutique`. */
export function libelleTypePoint(type) {
  const cle = type === 'boutique' ? 'boutique' : 'magasin';
  return activiteCourante().types?.[cle]?.nom ?? PRODUITS_FRAIS.types[cle].nom;
}

/** Libellé au pluriel, pour les filtres. */
export function libelleTypesPoints(type) {
  const nom = libelleTypePoint(type);
  return /[sx]$/i.test(nom) ? nom : `${nom}s`;
}

export function aEnseigne() {
  return activiteCourante().enseigne !== false;
}

/** Motifs d'échec d'une livraison : [{ id, label }]. */
export function motifsEchec() {
  const motifs = activiteCourante().motifs_echec;
  return Array.isArray(motifs) && motifs.length ? motifs : PRODUITS_FRAIS.motifs_echec;
}

/** Module utilisé par l'activité : 'produits' | 'perimes' | 'preparation' | 'unites'. */
export function utilise(module) {
  if (module === 'unites' && getConfigLivraison()?.niveau === 'simple') return false;
  return Boolean(activiteCourante().modules?.[module] ?? PRODUITS_FRAIS.modules[module]);
}
