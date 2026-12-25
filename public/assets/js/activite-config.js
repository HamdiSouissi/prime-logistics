// V1.7.0.1 — Ce que l'activité de l'entreprise change à l'écran. La définition vient
// du serveur (`livraison.config`) ; sans configuration : libellés neutres, aucun module.
import { getConfigLivraison } from './auth.js';

const MOTIFS_ECHEC = [
  { id: 'absent', label: 'Absent' },
  { id: 'address', label: 'Adresse introuvable' },
  { id: 'access', label: 'Accès impossible' },
  { id: 'refused', label: 'Refusé' },
  { id: 'other', label: 'Autre' },
];

const NEUTRE = {
  code: null,
  nom: '',
  types: { magasin: { nom: 'Point' }, boutique: { nom: 'Point' } },
  enseigne: true,
  motifs_echec: MOTIFS_ECHEC,
  motifs_bl: ['Autre'],
  modules: {},
  unite: { nature: 'colis', singulier: 'colis', pluriel: 'colis', colonne: 'Colis' },
};

// Seul cas de valeur de secours métier : un cache d'avant 1.7.0.1 (sans `activite_def`).
const CACHE_ANCIEN = {
  ...NEUTRE,
  code: 'produits_frais',
  nom: 'Produits frais en magasin',
  types: { magasin: { nom: 'Magasin' }, boutique: { nom: 'Boutique' } },
  motifs_bl: ['Produit manquant', 'Étagère trop pleine', 'Refus magasin', 'Autre'],
  modules: { produits: true, perimes: true, preparation: true },
  unite: { nature: 'cagette', singulier: 'cagette', pluriel: 'cagettes', colonne: 'Cag.' },
};

/** Définition de l'activité courante. */
export function activiteCourante() {
  const cfg = getConfigLivraison();
  if (!cfg) return NEUTRE;
  return cfg.activite_def ?? CACHE_ANCIEN;
}

/** Définition d'activité portée par un déroulé personnalisé (`def.mots`), sinon l'activité courante. */
export function activiteDeDefinition(def, repli = activiteCourante()) {
  if (!def?.mots?.unite) return repli;
  const u = def.mots.unite;
  const singulier = String(u.singulier || '').trim() || 'colis';
  const pluriel = String(u.pluriel || '').trim() || singulier;
  const genre = u.genre === 'f' ? 'f' : 'm';
  return {
    ...repli,
    types: {
      magasin: { nom: def.mots.magasin?.nom || repli.types?.magasin?.nom || 'Point' },
      boutique: { nom: def.mots.boutique?.nom || repli.types?.boutique?.nom || 'Point' },
    },
    unite: {
      nature: 'personnalise',
      singulier,
      pluriel,
      genre,
      colonne: majuscule(pluriel),
      statut_fait: 'livre',
      statuts: genre === 'f' ? {
        attendu: 'Attendue',
        charge: 'Chargée',
        manquant: 'Manquante',
        livre: 'Livrée',
        refuse: 'Refusée',
        avarie: 'Abîmée',
        retour: 'À ramener',
        collecte: 'Collectée',
      } : {
        attendu: 'Attendu',
        charge: 'Chargé',
        manquant: 'Manquant',
        livre: 'Remis',
        refuse: 'Refusé',
        avarie: 'Abîmé',
        retour: 'À ramener',
        collecte: 'Collecté',
      },
    },
  };
}

/** « Magasin », « Professionnel »… pour le type stocké `magasin` ou `boutique`. */
export function libelleTypePoint(type, definition = activiteCourante()) {
  const cle = type === 'boutique' ? 'boutique' : 'magasin';
  return definition?.types?.[cle]?.nom ?? NEUTRE.types[cle].nom;
}

/** Libellé au pluriel, pour les filtres. */
export function libelleTypesPoints(type) {
  const nom = libelleTypePoint(type);
  return /[sx]$/i.test(nom) ? nom : `${nom}s`;
}

export const majuscule = (texte) => texte.charAt(0).toLocaleUpperCase('fr-FR') + texte.slice(1);

/** « 1 cagette », « 3 colis » : le mot seul, accordé sur le nombre. */
export function motUnite(nombre, definition = activiteCourante()) {
  const unite = uniteActivite(definition);
  return nombre > 1 ? unite.pluriel : unite.singulier;
}

/** Accord sur le genre de l'unité : « Chargé » (colis, bac), « Chargée » (palette). */
export function accord(masculin, feminin, definition = activiteCourante()) {
  return uniteActivite(definition).genre === 'f' ? feminin : masculin;
}

/** « Cagettes », « Colis » : pour les titres et les colonnes. */
export const titreUnite = (definition = activiteCourante()) => majuscule(uniteActivite(definition).pluriel);

/** « 3 magasins », « 1 particulier ». */
export function compteType(nombre, type) {
  const nom = nombre > 1 ? libelleTypesPoints(type) : libelleTypePoint(type);
  return `${nombre} ${nom.toLocaleLowerCase('fr-FR')}`;
}

export function aEnseigne(definition = activiteCourante()) {
  return definition?.enseigne !== false;
}

/** Motifs d'échec d'une livraison : [{ id, label }]. */
export function motifsEchec(type = null) {
  const motifs = activiteCourante().motifs_echec;
  const liste = Array.isArray(motifs) && motifs.length ? motifs : MOTIFS_ECHEC;
  // Certains motifs se disent autrement pour le second type de point.
  return type === 'boutique' ? liste.map((m) => (m.label_boutique ? { ...m, label: m.label_boutique } : m)) : liste;
}

/** Libellé propre à l'activité (ex. collecte vs livraison), repli sur le texte par défaut. */
export function libelleActivite(cle, defaut, definition = activiteCourante()) {
  const txt = definition?.libelles?.[cle];
  return typeof txt === 'string' && txt.trim() !== '' ? txt : defaut;
}

/** Unité comptée par point : { nature, singulier, pluriel, colonne }. */
export function uniteActivite(definition = activiteCourante()) {
  return definition?.unite ?? CACHE_ANCIEN.unite;
}

/** Statut d'une unité traitée avec succès (« livre » par défaut, « collecte » en collecte). */
export function statutFait(definition = activiteCourante()) {
  return uniteActivite(definition).statut_fait ?? 'livre';
}

/** Vrai si l'unité est dans le statut final positif de son activité. */
export function estUniteFaite(unite, definition = activiteCourante()) {
  return unite?.statut === statutFait(definition);
}

/** Vrai si l'activité collecte des unités chez le client au lieu d'en livrer. */
export function estSensCollecte(definition = activiteCourante()) {
  return uniteActivite(definition).sens === 'collecte';
}

/**
 * Module 'produits' | 'perimes' | 'preparation' | 'unites' | 'consignes'.
 * @returns {'absent'|'verrouille'|'ouvert'}
 */
export function etatModule(module) {
  const cfg = getConfigLivraison();
  if (cfg?.modules) return cfg.modules[module] ?? 'absent';
  if (!cfg || !activiteCourante().modules?.[module]) return 'absent';
  return module === 'unites' && !cfg.protocoles ? 'verrouille' : 'ouvert';
}

export function estOuvert(module) {
  return etatModule(module) === 'ouvert';
}

/** Vrai quand les livraisons suivent un déroulé (sinon « Livré » ou « Échec » seulement). */
export function derouleActif() {
  return Boolean(getConfigLivraison()?.protocoles);
}

/** Vrai si au moins un protocole actif contient une action du bloc demandé. */
export function aBlocActif(bloc) {
  const protos = getConfigLivraison()?.protocoles ?? {};
  for (const proto of Object.values(protos)) {
    for (const etape of proto?.definition?.etapes ?? []) {
      for (const action of etape?.actions ?? []) {
        if (action?.bloc === bloc) return true;
      }
    }
  }
  return false;
}

/** Vrai si l'activité active a un protocole de chargement au dépôt. */
export function aChargement() {
  return Boolean(getConfigLivraison()?.protocoles?.chargement);
}
