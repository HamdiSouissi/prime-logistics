// V1.7.0.1 — Colis d'une tournée sur le téléphone : lus une fois, puis utilisables hors ligne.
import { apiRequest } from '../api.js';
import { estEnLigne } from '../connectivite.js';
import { activiteCourante, etatModule, uniteActivite } from '../activite-config.js';
import { normaliserCodeCollecte } from './code-collecte.js';
import { normaliserPalette } from './sscc.js';
import { ecrireMeta, lireMeta, listerOperations } from './stockage.js';

const memoire = new Map(); // cle -> liste des colis
const memoireRetirees = new Map(); // cle -> Set d'UUIDs d'imprévues retirées localement
const enVol = new Map(); // cle -> lecture serveur en cours
const lues = new Set(); // cles lues au moins une fois sur le serveur
const DELAI_PROTECTION_MS = 60000;

export const MOTIFS_AVEC_RAISON = ['refuse', 'avarie'];
const STATUTS_FINAUX = ['livre', 'refuse', 'avarie', 'retour', 'collecte'];

export const LIBELLES_STATUT = {
  attendu: { texte: 'À charger', ton: 't-n' },
  charge: { texte: 'Chargé', ton: 't-g' },
  manquant: { texte: 'Manquant', ton: 't-r' },
  livre: { texte: 'Remis', ton: 't-g' },
  refuse: { texte: 'Refusé', ton: 't-r' },
  avarie: { texte: 'Abîmé', ton: 't-r' },
  retour: { texte: 'À ramener', ton: 't-o' },
  collecte: { texte: 'Collecté', ton: 't-g' },
};

/** Statut dans les mots de l'activité de la tournée : « Chargé », « Chargée »… */
export function etatStatut(statut, definition = activiteCourante()) {
  const base = LIBELLES_STATUT[statut] ?? LIBELLES_STATUT.attendu;
  const texte = uniteActivite(definition).statuts?.[statut];
  return texte ? { ...base, texte } : base;
}

/** Contenu et poids d'un colis : « Carton · 6,2 kg » (chaîne vide si rien n'est connu). */
export function detailColis(unite) {
  const poids = Number(unite?.poids_g) > 0
    ? `${(Number(unite.poids_g) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg`
    : null;
  return [unite?.libelle || null, poids].filter(Boolean).join(' · ');
}

function cleTournee(tour) {
  const id = tour?.affectationId ?? tour?.id ?? null;
  return id ? `unites:${id}` : null;
}

function identifiant() {
  return globalThis.crypto?.randomUUID?.()
    ?? 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

/** Colis connus de la tournée (déjà chargés en mémoire par `chargerUnites`). */
export function unitesTour(tour) {
  const cle = cleTournee(tour);
  return cle ? memoire.get(cle) ?? [] : [];
}

export function unitesDuPoint(tour, lieuId) {
  return lieuId ? unitesTour(tour).filter((u) => u.lieu_id === lieuId) : [];
}

/** Colis du point de l'arrêt, plus ceux d'un autre point déjà traités à cet arrêt. */
export function unitesDeLArret(tour, stop) {
  return unitesTour(tour).filter((u) => (stop?.placeId && u.lieu_id === stop.placeId)
    || (stop?.id && u.arret_id === stop.id && STATUTS_FINAUX.includes(u.statut)));
}

/**
 * Colis exigé et compté à cet arrêt : ni dans un autre camion, ni déjà remis,
 * refusé ou abîmé à un autre arrêt.
 */
export function colisConcerne(unite, arretId) {
  if (unite.autre_camion) return false;
  return !(['livre', 'refuse', 'avarie', 'collecte'].includes(unite.statut) && unite.arret_id && unite.arret_id !== arretId);
}

export function chercherParCode(tour, code) {
  return unitesTour(tour).find((u) => u.code === code) ?? null;
}

/** Code lu ou saisi : forme EN- en collecte, forme SSCC des palettes et 8 derniers chiffres. */
export function resoudreCode(tour, brut) {
  if (uniteActivite().sens === 'collecte') {
    const code = normaliserCodeCollecte(brut).slice(0, 64);
    if (!code) return '';
    const trouvee = unitesTour(tour).find((u) => String(u.code).toUpperCase() === code.toUpperCase());
    return trouvee ? trouvee.code : code;
  }
  if (uniteActivite().nature !== 'palette') return brut;
  const code = normaliserPalette(brut).slice(0, 64);
  if (!/^\d{8}$/.test(code) || chercherParCode(tour, code)) return code;
  const trouvees = unitesTour(tour).filter((u) => String(u.code).endsWith(code));
  return trouvees.length === 1 ? trouvees[0].code : code;
}

const charges = new Map(); // cle -> charge utile du camion en kg, ou null
export const chargeUtile = (tour) => charges.get(cleTournee(tour)) ?? null;

async function enregistrer(cle, liste) {
  memoire.set(cle, liste);
  const retirees = [...(memoireRetirees.get(cle) ?? [])];
  await ecrireMeta(cle, { unites: liste, retirees, charge_utile_kg: charges.get(cle) ?? null }).catch(() => {});
}

/** Colis dont l'envoi n'est pas encore confirmé, et bacs dont le retour au dépôt attend de partir. */
async function envoisNonConfirmes() {
  const unites = new Set();
  const rendus = new Set(); // identifiants et codes
  const collecter = (liste) => (liste || []).forEach((op) => {
    (op?.payload?.unites || []).forEach((u) => unites.add(u.id));
    if (op?.action === 'unites.rendre') [...(op.payload?.ids || []), ...(op.payload?.codes || [])].forEach((v) => rendus.add(v));
  });
  collecter(await listerOperations().catch(() => []));
  collecter(await lireMeta('operations_rejetees').catch(() => []));
  return { unites, rendus };
}

const SCELLES = ['scelle_depart', 'scelle_arrivee'];
const memeSaisie = (a, b) => ['statut', 'motif', 'note', 'depot_etat', 'depot_note'].every((c) => (a[c] ?? null) === (b[c] ?? null));

/** La lecture du serveur ne remplace jamais une saisie d'ici pas encore confirmée. */
async function fusionner(cle, serveur, avant) {
  const apres = await envoisNonConfirmes();
  // Un envoi confirmé pendant la lecture n'est pas dans la réponse : il compte encore.
  const enAttente = new Set([...avant.unites, ...apres.unites]);
  const rendus = new Set([...avant.rendus, ...apres.rendus]);
  // Liste lue après les attentes : un colis ajouté entre-temps y est.
  const locales = memoire.get(cle) ?? [];
  const retirees = memoireRetirees.get(cle) ?? new Set();
  const resultat = new Map(serveur.filter((u) => !retirees.has(u.id)).map((u) => [u.id, u]));
  for (const locale of locales) {
    const distante = resultat.get(locale.id) ?? serveur.find((u) => u.code === locale.code) ?? null;
    if (distante && locale.rendu_le && !distante.rendu_le && (rendus.has(locale.id) || rendus.has(locale.code))) {
      distante.rendu_le = locale.rendu_le;
    }
    if (!locale.local) continue;
    if (distante && memeSaisie(distante, locale)) {
      // Même saisie : seul un scellé noté ici et inconnu du serveur est à garder.
      for (const champ of SCELLES) {
        if (locale[champ] && locale[champ] !== distante[champ]) Object.assign(distante, { [champ]: locale[champ], local: true });
      }
      continue;
    }
    const recente = Date.now() - Date.parse(locale.statut_le ?? 0) < DELAI_PROTECTION_MS;
    // Colis scanné et traité à un arrêt, que le serveur ne connaît pas : on le garde.
    const orphelin = !distante && locale.source === 'scan' && locale.arret_id && STATUTS_FINAUX.includes(locale.statut);
    if (!orphelin && !enAttente.has(locale.id) && !recente) continue;
    if (distante) resultat.delete(distante.id);
    resultat.set(locale.id, locale);
  }
  return [...resultat.values()];
}

/**
 * Charge les colis de la tournée : la copie du téléphone d'abord, le serveur ensuite.
 * Sans copie, on attend le serveur ; sinon la mise à jour se fait en arrière-plan.
 * @param {object} tour tournée active ou prête
 * @param {{attendre?: boolean}} [options]
 */
export async function chargerUnites(tour, { attendre = false, forcer = false } = {}) {
  const cle = cleTournee(tour);
  if (!cle || (!forcer && etatModule('unites') === 'absent')) return [];
  if (!memoire.has(cle)) {
    const garde = await lireMeta(cle).catch(() => null);
    if (Array.isArray(garde?.unites)) memoire.set(cle, garde.unites);
    if (Array.isArray(garde?.retirees)) memoireRetirees.set(cle, new Set(garde.retirees));
    if (garde?.charge_utile_kg) charges.set(cle, garde.charge_utile_kg);
  }
  if (estEnLigne()) {
    let lecture = enVol.get(cle);
    if (!lecture) {
      lecture = envoisNonConfirmes().then(async (avant) => {
        const data = await apiRequest('unites.tournee', {
          affectation_id: tour.affectationId ?? null,
          tournee_id: tour.id ?? null,
        });
        if (!Array.isArray(data?.unites)) return;
        charges.set(cle, data.charge_utile_kg ?? null);
        await enregistrer(cle, await fusionner(cle, data.unites, avant));
        lues.add(cle);
      }).catch(() => {}).finally(() => enVol.delete(cle));
      enVol.set(cle, lecture);
    }
    if (attendre || !memoire.has(cle)) await lecture;
  }
  return unitesTour(tour);
}

/** La lecture du serveur a-t-elle réussi pour cette tournée ? */
export function lectureReussie(tour) {
  return lues.has(cleTournee(tour));
}

/**
 * L'écran peut tenir un colis lu avant une relecture du serveur : la modification va aussi
 * à celui de la liste courante (même identifiant, sinon même code), sans quoi elle serait perdue.
 */
function modifier(tour, unite, champs) {
  const liste = unitesTour(tour);
  const courante = liste.find((u) => u.id === unite.id) ?? liste.find((u) => u.code === unite.code);
  Object.assign(unite, champs);
  if (courante && courante !== unite) Object.assign(courante, champs);
}

/** Change le statut d'un colis (et son motif éventuel). */
export async function majUnite(tour, unite, champs) {
  const cle = cleTournee(tour);
  if (!cle) return;
  // Un colis pointé ici est dans ce camion.
  modifier(tour, unite, {
    motif: null, note: null, autre_camion: false, ...champs,
    // Rechargé : il n'est plus « rendu au dépôt ».
    ...(champs.statut === 'charge' ? { rendu_le: null } : {}),
    local: true, statut_le: new Date().toISOString(),
  });
  await enregistrer(cle, unitesTour(tour));
}

/** Complète un colis (scellé, zone) sans toucher à son statut ni à son motif. */
export async function completerUnite(tour, unite, champs) {
  const cle = cleTournee(tour);
  if (!cle) return;
  modifier(tour, unite, { ...champs, local: true });
  await enregistrer(cle, unitesTour(tour));
}

/** Marque rendus au dépôt les bacs choisis, et envoie (file des livraisons). */
export async function rendreUnites(tour, unites) {
  const cle = cleTournee(tour);
  if (!cle || !unites.length) return;
  const rendu_le = new Date().toISOString();
  for (const unite of unites) modifier(tour, unite, { rendu_le });
  await enregistrer(cle, unitesTour(tour));
  const { enregistrerOperation } = await import('./envoi.js');
  // Les codes retrouvent un bac dont l'identifiant du téléphone diffère de celui du serveur.
  await enregistrerOperation({ action: 'unites.rendre', payload: { tournee_id: tour.id, ids: unites.map((u) => u.id), codes: unites.map((u) => u.code) } });
}

/** Colis inconnu scanné ou unité imprévue ajoutée : le serveur le crée à l'envoi. */
export async function ajouterUnite(tour, { code, lieuId, statut, motif = null, arretId = null, zone = null, surveille = false, libelle = null, poids_g = null, sens = null }) {
  const cle = cleTournee(tour);
  if (!cle) return null;
  const unite = {
    id: identifiant(), code: String(code).slice(0, 64), lieu_id: lieuId, libelle: libelle || null,
    poids_g: poids_g === null || poids_g === undefined ? null : Math.max(0, Math.round(Number(poids_g))),
    statut, arret_id: arretId, motif, note: null, source: 'scan', local: true, statut_le: new Date().toISOString(),
    ...(sens ? { sens } : {}),
    ...(zone ? { zone, surveille } : {}),
  };
  await enregistrer(cle, [...unitesTour(tour), unite]);
  return unite;
}

/** Retire une unité imprévue ajoutée localement avant la signature. */
export async function retirerUniteLocale(tour, uniteId) {
  const cle = cleTournee(tour);
  if (!cle || !uniteId) return;
  const cible = unitesTour(tour).find((u) => u.id === uniteId && u.source === 'scan');
  if (!cible) return;
  let set = memoireRetirees.get(cle);
  if (!set) {
    set = new Set();
    memoireRetirees.set(cle, set);
  }
  set.add(uniteId);
  const suivante = unitesTour(tour).filter((u) => !(u.id === uniteId && u.source === 'scan'));
  await enregistrer(cle, suivante);
}

/** Identifiants des unités imprévues retirées sur le téléphone à supprimer côté serveur. */
export function unitesRetireesPourEnvoi(tour) {
  const cle = cleTournee(tour);
  return cle ? [...(memoireRetirees.get(cle) ?? [])] : [];
}

/**
 * Colis à joindre à un envoi : ceux modifiés sur le téléphone.
 * @param {{chargement?: boolean, depot?: boolean, lieuId?: string, arretId?: string}} filtre
 */
export function unitesPourEnvoi(tour, { chargement = false, depot = false, lieuId = null, arretId = null } = {}) {
  if (depot) {
    return unitesTour(tour)
      .filter((u) => u.statut === 'collecte' && u.depot_etat)
      .map((u) => ({
        id: u.id, code: u.code, depot_etat: u.depot_etat, depot_le: u.depot_le ?? null, depot_note: u.depot_note ?? null,
      }));
  }
  const candidats = chargement
    ? unitesTour(tour).filter((u) => ['attendu', 'charge', 'manquant'].includes(u.statut))
    : unitesDeLArret(tour, { placeId: lieuId, id: arretId }).filter((u) => colisConcerne(u, arretId));
  return candidats
    .filter((u) => u.local)
    .map((u) => ({
      id: u.id, code: u.code, statut: u.statut, motif: u.motif ?? null, note: u.note ?? null,
      source: u.source ?? 'scan', statut_le: u.statut_le ?? null,
      ...(u.source === 'scan' ? { libelle: u.libelle ?? null, poids_g: u.poids_g ?? null } : {}),
      ...(u.zone ? {
        zone: u.zone, surveille: Boolean(u.surveille),
        scelle_depart: u.scelle_depart ?? null, scelle_arrivee: u.scelle_arrivee ?? null,
      } : {}),
    }));
}
