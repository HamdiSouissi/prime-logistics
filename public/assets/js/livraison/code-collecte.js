// V1.7.0.5 — Codes courts des unités de collecte (« EN-XXXXX »), répartition du poids
// et extraction des défauts par unité. Logique miroir de `src/Services/Livraison/CodeCollecte.php`.
import { estUniteFaite, uniteActivite } from '../activite-config.js';

export const LIBELLES_EMBALLAGE = {
  bon: 'Bon état',
  insuffisant: 'Emballage insuffisant',
  abime: 'Déjà abîmé',
};

export const PREFIXE_COLLECTE = 'EN-';
export const ALPHABET_COLLECTE = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LONGUEUR = 5;

/** Génère un code aléatoire sûr « EN-XXXXX » sans réseau. */
export function genererCodeCollecte() {
  const n = ALPHABET_COLLECTE.length;
  const limite = Math.floor(256 / n) * n;
  const octets = new Uint8Array(16);
  let code = PREFIXE_COLLECTE;
  while (code.length < PREFIXE_COLLECTE.length + LONGUEUR) {
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(octets);
    } else {
      for (let i = 0; i < octets.length; i += 1) octets[i] = Math.floor(Math.random() * 256);
    }
    for (let i = 0; i < octets.length && code.length < PREFIXE_COLLECTE.length + LONGUEUR; i += 1) {
      if (octets[i] < limite) code += ALPHABET_COLLECTE[octets[i] % n];
    }
  }
  return code;
}

/** Génère un code absent de l'ensemble `existants` (Set ou prédicat). */
export function genererCodeCollecteUnique(existants) {
  const pris = typeof existants === 'function' ? existants : (c) => existants?.has?.(c);
  for (let i = 0; i < 40; i += 1) {
    const code = genererCodeCollecte();
    if (!pris(code)) return code;
  }
  return `${genererCodeCollecte()}-${Math.floor(Math.random() * 90) + 10}`;
}

/**
 * Normalise une saisie manuelle en activité collecte :
 * accepte les minuscules et les 5 caractères sans « EN- ».
 */
export function normaliserCodeCollecte(brut) {
  const propre = String(brut ?? '').replace(/[\x00-\x1F\x7F]+/g, '').trim();
  if (!propre) return '';
  const haut = propre.toUpperCase();
  if (new RegExp(`^EN-[${ALPHABET_COLLECTE}]{5}(?:-\\d+)?$`).test(haut)) return haut;
  if (new RegExp(`^[${ALPHABET_COLLECTE}]{5}(?:-\\d+)?$`).test(haut)) return `${PREFIXE_COLLECTE}${haut}`;
  if (haut.startsWith(PREFIXE_COLLECTE)) return haut;
  return propre;
}

/** Vrai si le code a été créé par l'application au format « EN-XXXXX ». */
export function estCodeGenereCollecte(code) {
  return new RegExp(`^EN-[${ALPHABET_COLLECTE}]{5}(?:-\\d+)?$`).test(String(code ?? '').toUpperCase());
}

/** Répartit un poids total en grammes entre `nombre` unités, le reste sur la dernière. */
export function repartirPoidsG(poidsTotalG, nombre) {
  const n = Math.max(1, Math.floor(Number(nombre) || 1));
  if (poidsTotalG === null || poidsTotalG === undefined || poidsTotalG === '' || Number.isNaN(Number(poidsTotalG))) {
    return Array(n).fill(null);
  }
  const total = Math.max(0, Math.round(Number(poidsTotalG)));
  const base = Math.floor(total / n);
  const reste = total - base * n;
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? base + reste : base));
}

function nettoyerSegment(segment) {
  return String(segment ?? '')
    .replace(/^[\s:–—-]+/, '')
    .replace(/[\s;–—-]+$/, '')
    .trim();
}

function echapperRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Retrouve les codes d'unités de l'arrêt cités dans le texte du défaut et donne
 * à chacun sa description. Miroir exact de `CodeCollecte::extraireDefautsParUnite`.
 *
 * @param {string} texte
 * @param {string[]} codes
 * @returns {{ global: string, par_unite: Record<string, string> }}
 */
export function extraireDefautsParUnite(texte, codes = []) {
  const propre = String(texte ?? '').trim();
  if (!propre || !Array.isArray(codes) || !codes.length) {
    return { global: propre, par_unite: {} };
  }
  const uniques = [...new Set(codes.map((c) => String(c ?? '').trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length);
  if (!uniques.length) return { global: propre, par_unite: {} };

  const canoniques = new Map(uniques.map((c) => [c.toUpperCase(), c]));
  const motif = new RegExp(`(?<![A-Za-z0-9_-])(${uniques.map(echapperRegex).join('|')})(?![A-Za-z0-9_-])`, 'gi');
  const trouves = [...propre.matchAll(motif)];
  if (!trouves.length) return { global: propre, par_unite: {} };

  const global = nettoyerSegment(propre.slice(0, trouves[0].index));
  const parUnite = {};
  for (let i = 0; i < trouves.length; i += 1) {
    const m = trouves[i];
    const cle = canoniques.get(m[1].toUpperCase()) ?? m[1];
    const debut = m.index + m[1].length;
    const fin = i + 1 < trouves.length ? trouves[i + 1].index : propre.length;
    const desc = nettoyerSegment(propre.slice(debut, fin));
    if (Object.prototype.hasOwnProperty.call(parUnite, cle)) {
      if (desc) parUnite[cle] = parUnite[cle] ? `${parUnite[cle]} · ${desc}` : desc;
    } else {
      parUnite[cle] = desc;
    }
  }
  return { global, par_unite: parUnite };
}

/**
 * Extrait l'état de l'emballage et les défauts (par unité + global) d'une collecte.
 * @param {object} liv
 * @param {object[]} unites
 * @returns {{ emballageCode: string, emballageLibelle: string, defauts: { global: string, par_unite: Record<string, string> } }}
 */
export function extraireEmballageEtDefauts(liv, unites = []) {
  let emballageCode = '';
  let defautTexte = '';
  for (const etapeRep of Object.values(liv?.reponses ?? {})) {
    if (!etapeRep || typeof etapeRep !== 'object') continue;
    if (etapeRep.emballage?.valeur) emballageCode = String(etapeRep.emballage.valeur);
    if (etapeRep.defaut?.texte) defautTexte = String(etapeRep.defaut.texte).trim();
  }
  const emballageLibelle = emballageCode ? (LIBELLES_EMBALLAGE[emballageCode] ?? emballageCode) : '';
  const defauts = extraireDefautsParUnite(defautTexte, unites.map((u) => u.code));
  return { emballageCode, emballageLibelle, defauts };
}

/**
 * Statut et description d'une unité de collecte (téléphone, bureau et PDF).
 * @param {object} unite
 * @param {Record<string, string>} [defautsParUnite]
 * @param {object} [activite]
 * @returns {{ texte: string, ton: string, description: string, aSignaler: boolean }}
 */
export function etatUniteCollecte(unite, defautsParUnite = {}, activite = undefined) {
  const code = unite?.code;
  const aReserve = Boolean(
    code
    && defautsParUnite
    && Object.prototype.hasOwnProperty.call(defautsParUnite, code)
    && defautsParUnite[code] !== undefined
    && defautsParUnite[code] !== null,
  );
  const descriptionReserve = aReserve ? (String(defautsParUnite[code]).trim() || 'Sans précision') : '';
  if (unite?.depot_etat === 'introuvable') return { texte: 'Introuvable', ton: 't-r', description: descriptionReserve, aSignaler: true };
  if (unite?.depot_etat === 'remis_tiers') return { texte: 'Remise à un tiers', ton: 't-o', description: descriptionReserve, aSignaler: true };
  if (aReserve) return { texte: 'Réserve', ton: 't-o', description: descriptionReserve, aSignaler: true };
  if (unite?.statut === 'manquant') return { texte: 'Pas prête', ton: 't-n', description: '', aSignaler: true };
  if (estUniteFaite(unite, activite)) return { texte: 'Enlevée', ton: 't-g', description: '', aSignaler: false };
  const statut = unite?.statut || 'attendu';
  const texte = uniteActivite(activite).statuts?.[statut] ?? (statut === 'attendu' ? 'À enlever' : statut);
  return { texte, ton: 't-n', description: '', aSignaler: true };
}
