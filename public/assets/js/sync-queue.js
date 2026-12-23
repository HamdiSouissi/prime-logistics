// V1.2 M5 : file d'envoi des événements de terrain (compte connecté uniquement).
// Chaque action de la tournée est écrite dans IndexedDB avant l'envoi, puis
// transmise par lots à tours.sync dans l'ordre chronologique (champ seq).
// Un événement n'est retiré qu'après accusé du serveur (recu, doublon ou refuse).
// « erreur » (incident passager côté serveur) le garde dans la file.
// Audit QUA-03 : un refus définitif n'est plus perdu en silence (journal local
// + notification), et les échecs réseau/serveur espacent les essais (backoff).
// Événements émis sur window : « pl-sync » { enAttente, envoyes, refuses }.

import { apiRequest } from './api.js';
import { getApercu, getUtilisateur } from './auth.js';
import { estEnLigne, surConnectivite } from './connectivite.js';
import { nomBaseCompte } from './storage.js';

const BASE = 'prime-sync';
const STORE = 'file';
const STORE_CACHE = 'cache';
const LOT = 50;
const INTERVALLE_MS = 60000;
const BACKOFF_MAX_MS = 15 * 60000;
const CLE_REFUS = 'pl-sync-refus';
const MAX_REFUS_GARDES = 50;
const MAX_TENTATIVES_EVENEMENT = 10;
const DUREE_MIN_AVANT_ABANDON_MS = 24 * 3600 * 1000;
const STATUTS_ACQUITTES = ['recu', 'doublon', 'refuse'];

let dbPromise = null;
let dbNom = null;
let envoiEnCours = null;
let dernierSeq = 0;
let echecsConsecutifs = 0;
let prochainEssai = 0;

/** Délai avant le prochain essai automatique : 1, 2, 4… minutes, plafonné à 15. */
function delaiBackoff(echecs) {
  return Math.min(BACKOFF_MAX_MS, INTERVALLE_MS * (2 ** Math.max(0, echecs - 1)));
}

/** Garde une trace locale (bornée) des événements refusés par le serveur. */
function memoriserRefus(evenements) {
  if (evenements.length === 0) return;
  try {
    const anciens = JSON.parse(localStorage.getItem(CLE_REFUS) ?? '[]');
    const liste = Array.isArray(anciens) ? anciens : [];
    evenements.forEach((e) => liste.push({ id: e.id, type: e.type, tourId: e.tourId, at: e.at, refuseLe: new Date().toISOString() }));
    localStorage.setItem(CLE_REFUS, JSON.stringify(liste.slice(-MAX_REFUS_GARDES)));
  } catch { /* stockage indisponible */ }
  console.warn('[sync] événements refusés par le serveur', evenements.map((e) => `${e.type}:${e.id}`));
}

/** Événements refusés gardés pour diagnostic (les plus récents en dernier). */
export function lireRefus() {
  try {
    const liste = JSON.parse(localStorage.getItem(CLE_REFUS) ?? '[]');
    return Array.isArray(liste) ? liste : [];
  } catch {
    return [];
  }
}

function ouvrir() {
  const nom = nomBaseCompte(BASE);
  if (dbPromise && dbNom === nom) return dbPromise;
  dbNom = nom;
  dbPromise = new Promise((resolve, reject) => {
    const requete = globalThis.indexedDB?.open(nom, 2);
    if (!requete) {
      dbPromise = null;
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    requete.onupgradeneeded = () => {
      const db = requete.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_CACHE)) db.createObjectStore(STORE_CACHE, { keyPath: 'cle' });
    };
    requete.onsuccess = () => resolve(requete.result);
    requete.onerror = () => {
      dbPromise = null;
      reject(requete.error);
    };
  });
  return dbPromise;
}

async function transaction(mode, action, nomStore = STORE) {
  const db = await ouvrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(nomStore, mode);
    const requete = action(tx.objectStore(nomStore));
    tx.oncomplete = () => resolve(requete?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function identifiant() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const v = Math.floor(Math.random() * 16);
    return (c === 'x' ? v : ((v & 0x3) | 0x8)).toString(16);
  });
}

/** Numéro croissant : l'ordre d'envoi suit l'ordre des actions, pas l'UUID. */
function prochainSeq() {
  dernierSeq = Math.max(Date.now() * 1000, dernierSeq + 1);
  return dernierSeq;
}

function notifier(detail) {
  globalThis.dispatchEvent?.(new CustomEvent('pl-sync', { detail }));
}

/**
 * Description d'un arrêt pour le serveur : position dans la tournée et lieu (identifiant du
 * carnet de l'entreprise s'il existe, sinon nom, adresse et coordonnées pour le rapprocher).
 * Sans elle, le serveur ne peut pas créer l'arrêt et refuse l'événement.
 */
export function arretPourSync(tour, stopId) {
  const stops = tour?.stops ?? [];
  const index = stops.findIndex((item) => item.id === stopId);
  const stop = stops[index];
  if (!stop) return {};
  return {
    position: index,
    place: {
      id: stop.placeId ?? null,
      nom: stop.nom || stop.label || '',
      adresse: stop.label ?? null,
      lat: Number(stop.lat),
      lng: Number(stop.lng ?? stop.lon),
      type: stop.type ?? null,
      enseigne: stop.enseigne ?? null,
      telephone: stop.telephone || null,
      email: stop.email || null,
      informations: stop.informations || null,
    },
  };
}

/**
 * Ajoute un événement à la file. À appeler AVANT la mise à jour de l'écran.
 * @param {{type: string, tourId: string, stopId?: string|null, data?: object|null, position?: {lat: number, lng: number}|null}} event
 */
export async function enregistrerEvenement({ type, tourId, stopId = null, data = null, position = null }) {
  // « Voir en tant que » : lecture seule, rien n'est enregistré ni envoyé.
  if (getUtilisateur() === null || getApercu() !== null || typeof tourId !== 'string' || tourId === '') return;
  const evenement = {
    // V1.7 : l'événement ne sera envoyé que par la session de ce compte.
    utilisateurId: getUtilisateur().id,
    id: identifiant(),
    seq: prochainSeq(),
    type,
    tourId,
    stopId,
    at: new Date().toISOString(),
    lat: Number.isFinite(position?.lat) ? position.lat : null,
    lng: Number.isFinite(position?.lng) ? position.lng : null,
    data,
    tentatives: 0,
    derniereErreur: null,
  };
  try {
    await transaction('readwrite', (store) => store.put(evenement));
  } catch {
    return; // stockage indisponible : l'action reste appliquée localement
  }
  notifier({ enAttente: await nombreEnAttente() });
  synchroniser();
}

/**
 * Retire de la file les événements de ce type pour cet arrêt, s'ils ne sont pas encore partis.
 * Renvoie le nombre retiré (0 si l'événement a déjà été envoyé).
 */
export async function retirerEvenement({ type, tourId, stopId = null }) {
  try {
    const file = await lireFile();
    const cibles = file.filter((e) => e.type === type && e.tourId === tourId && e.stopId === stopId);
    if (cibles.length === 0) return 0;
    await transaction('readwrite', (store) => {
      cibles.forEach((e) => store.delete(e.id));
    });
    notifier({ enAttente: await nombreEnAttente() });
    return cibles.length;
  } catch {
    return 0;
  }
}

/**
 * V1.3.x : retire de la file toutes les opérations d'une tournée supprimée par le bureau
 * (identifiant de tournée et/ou d'affectation) — elles ne doivent jamais être rejouées,
 * sinon le serveur recréerait la tournée à partir du téléphone.
 */
export async function retirerOperationsTournee({ tourId = '', affectationId = '' } = {}) {
  const cibles = new Set([tourId, affectationId].filter((valeur) => typeof valeur === 'string' && valeur !== ''));
  if (cibles.size === 0) return 0;
  try {
    const file = await lireFile();
    const aRetirer = file.filter((ev) => cibles.has(String(ev.tourId ?? '')));
    if (aRetirer.length === 0) return 0;
    await transaction('readwrite', (store) => {
      aRetirer.forEach((ev) => store.delete(ev.id));
    });
    notifier({ enAttente: await nombreEnAttente() });
    return aRetirer.length;
  } catch {
    return 0;
  }
}

/** Cache hors ligne (IndexedDB seulement, jamais le Cache API). */
export async function lireCache(cle) {
  return (await transaction('readonly', (store) => store.get(cle), STORE_CACHE)) ?? null;
}

export async function ecrireCache(cle, valeur) {
  await transaction('readwrite', (store) => store.put({ cle, ...valeur }), STORE_CACHE);
}

/** Efface le cache hors ligne (déconnexion). */
export async function viderCache() {
  await transaction('readwrite', (store) => store.clear(), STORE_CACHE);
}

/** V1.6 — Supprime les entrées du cache hors ligne dont la clé commence par `prefixe` et qui dépassent `ageMaxMs`. */
export async function purgerCacheParPrefixe(prefixe, ageMaxMs) {
  try {
    const toutes = (await transaction('readonly', (store) => store.getAll(), STORE_CACHE)) ?? [];
    const limite = Date.now() - ageMaxMs;
    const obsoletes = toutes.filter((item) => typeof item?.cle === 'string'
      && item.cle.startsWith(prefixe)
      && (!item.at || item.at < limite));
    for (const item of obsoletes) {
      await transaction('readwrite', (store) => store.delete(item.cle), STORE_CACHE);
    }
    return obsoletes.length;
  } catch {
    return 0;
  }
}

/** Événement du compte connecté (les anciens, sans compte noté, lui reviennent). */
function duCompte(evenement) {
  const id = getUtilisateur()?.id;
  return !evenement.utilisateurId || !id || evenement.utilisateurId === id;
}

/** Nombre d'événements non encore acquittés par le serveur. */
export async function nombreEnAttente() {
  try {
    return (await lireFile()).filter(duCompte).length;
  } catch {
    return 0;
  }
}

/** Vrai si au moins un événement du type donné attend encore dans la file. */
export async function aEvenementEnAttente(type) {
  if (typeof type !== 'string' || type === '') return false;
  try {
    const file = await lireFile();
    return file.some((e) => e.type === type && duCompte(e));
  } catch {
    return false;
  }
}

async function lireFile() {
  const file = (await transaction('readonly', (store) => store.getAll())) ?? [];
  return file.sort((a, b) => a.seq - b.seq);
}

function estErreurServeur(err) {
  const status = Number(err?.status) || 0;
  return status >= 500;
}

/**
 * Codes d'erreur qui signifient que la tournée n'existe plus côté serveur (supprimée au bureau).
 * V1.3.x : jamais le seul statut HTTP 404 — un fichier absent (dépôt incomplet, page d'erreur
 * d'hébergeur) effacerait sinon la tournée en cours du chauffeur. Seul un code explicite compte.
 */
const CODES_TOURNEE_SUPPRIMEE = ['AFFECTATION_NOT_FOUND', 'TOUR_NOT_FOUND', 'TOURNEE_INTROUVABLE'];

function estCodeSuppression(code) {
  return CODES_TOURNEE_SUPPRIMEE.includes(String(code ?? ''));
}

/** Vrai si l'erreur porte un code explicite « tournée supprimée » (jamais un 404 nu). */
function estTourneeSupprimee(err) {
  return estCodeSuppression(err?.code);
}

/**
 * V1.3.x : prévient le reste de l'application qu'une tournée a été supprimée au bureau,
 * pour qu'il efface son stockage local, vide la file et ramène le chauffeur à l'accueil.
 */
function signalerTourneeSupprimee({ tourId = '', affectationId = '' } = {}) {
  globalThis.dispatchEvent?.(new CustomEvent('pl-tournee-supprimee', {
    detail: { tourId: String(tourId ?? ''), affectationId: String(affectationId ?? '') },
  }));
}

/**
 * Enregistre une tentative échouée (réponse serveur >= 500 ou résultat en erreur).
 * Un événement n'est évacué vers `refuses` qu'à partir de 10 tentatives ET plus de 24 h d'âge.
 */
async function marquerEchecEvenements(evenements, motif, refuses) {
  const maintenant = Date.now();
  const aGarder = [];
  const aAbandonner = [];
  for (const ev of evenements) {
    const tentatives = (Number(ev.tentatives) || 0) + 1;
    const creeLe = Date.parse(ev.at);
    const ageMs = Number.isFinite(creeLe) ? (maintenant - creeLe) : 0;
    const maj = { ...ev, tentatives, derniereErreur: motif };
    if (tentatives >= MAX_TENTATIVES_EVENEMENT && ageMs > DUREE_MIN_AVANT_ABANDON_MS) {
      aAbandonner.push(maj);
    } else {
      aGarder.push(maj);
    }
  }
  await transaction('readwrite', (store) => {
    let req = null;
    for (const ev of aGarder) req = store.put(ev);
    for (const ev of aAbandonner) req = store.delete(ev.id);
    return req;
  });
  refuses.push(...aAbandonner);
  return aAbandonner.length;
}

/**
 * Envoie la file par lots de 50, dans l'ordre, et retire les événements acquittés.
 * V1.28 lot 2 : ne plus jamais s'interdire d'essayer — hors ligne, l'envoi est tenté
 * quand la page est visible (une réponse serveur, même une erreur, prouve que le
 * réseau est revenu ; cf. api.js). Le backoff reste respecté pour les essais
 * automatiques ; l'option `force` (bouton « Reconnecter », lot 3) l'ignore.
 * @param {{automatique?: boolean, force?: boolean}} [options] automatique = minuterie : respecte le backoff.
 */
export function synchroniser({ automatique = false, force = false } = {}) {
  if (envoiEnCours) return envoiEnCours;
  if (getUtilisateur() === null || getApercu() !== null) return Promise.resolve();
  const pageVisible = globalThis.document?.visibilityState !== 'hidden';
  if (!estEnLigne() && !force && !pageVisible) return Promise.resolve();
  if (!force && automatique && Date.now() < prochainEssai) return Promise.resolve();
  envoiEnCours = (async () => {
    // V1.7 : les envois d'un autre compte restent sur le téléphone, sans partir ni être effacés.
    const compte = getUtilisateur().id;
    const file = (await lireFile()).filter(duCompte);
    for (const evt of file.filter((e) => !e.utilisateurId)) {
      evt.utilisateurId = compte;
      await transaction('readwrite', (store) => store.put(evt));
    }
    let envoyes = 0;
    const refuses = [];
    let incident = false;
    const domiciles = file.filter((e) => e.type === 'compte_domicile');
    for (const evt of domiciles) {
      try {
        await apiRequest('compte.domicile', evt.data ?? {});
        await transaction('readwrite', (store) => store.delete(evt.id));
        envoyes += 1;
      } catch (err) {
        const status = Number(err?.status) || 0;
        if (status >= 400 && status < 500 && status !== 429) {
          refuses.push(evt);
          await transaction('readwrite', (store) => store.delete(evt.id));
        } else if (estErreurServeur(err)) {
          await marquerEchecEvenements([evt], err?.message || `HTTP ${status}`, refuses);
          incident = true;
          break;
        } else {
          // Erreur réseau / délai dépassé / 429 : ne compte jamais comme tentative.
          incident = true;
          break;
        }
      }
    }
    const reorders = file.filter((e) => e.type === 'affectation_reorder');
    if (!incident) {
      for (const evt of reorders) {
        try {
          if (evt.data?.reset === true || evt.data?.order === null) {
            await apiRequest('affectations.reorder.reset', { affectation_id: evt.tourId });
          } else {
            await apiRequest('affectations.reorder', {
              affectation_id: evt.tourId,
              place_ids: Array.isArray(evt.data?.order) ? evt.data.order : [],
            });
          }
          await transaction('readwrite', (store) => store.delete(evt.id));
          envoyes += 1;
        } catch (err) {
          if (estTourneeSupprimee(err)) {
            // V1.3.x : la tournée a été supprimée au bureau — l'opération est morte,
            // on la retire de la file au lieu de la rejouer indéfiniment.
            await transaction('readwrite', (store) => store.delete(evt.id));
            signalerTourneeSupprimee({ affectationId: String(evt.tourId ?? '') });
            continue;
          }
          const status = Number(err?.status) || 0;
          if (status >= 400 && status < 500 && status !== 429) {
            refuses.push(evt);
            await transaction('readwrite', (store) => store.delete(evt.id));
          } else if (estErreurServeur(err)) {
            await marquerEchecEvenements([evt], err?.message || `HTTP ${status}`, refuses);
            incident = true;
            break;
          } else {
            // Erreur réseau / délai dépassé / 429 : ne compte jamais comme tentative.
            incident = true;
            break;
          }
        }
      }
    }
    const syncFile = file.filter((e) => e.type !== 'affectation_reorder' && e.type !== 'compte_domicile');
    if (!incident) {
      for (let i = 0; i < syncFile.length; i += LOT) {
        const lot = syncFile.slice(i, i + LOT);
        let reponse;
        try {
          reponse = await apiRequest('tours.sync', { events: lot });
        } catch (err) {
          if (estErreurServeur(err)) {
            const status = Number(err?.status) || 0;
            await marquerEchecEvenements(lot, err?.message || `HTTP ${status}`, refuses);
          }
          incident = true;
          break;
        }
        const resultats = Array.isArray(reponse?.results) ? reponse.results : [];
        const parId = new Map(resultats.map((item) => [item?.id, item]));
        const acquittes = [];
        const idsRefuses = new Set();
        const supprimees = [];
        const enEchec = [];

        for (const ev of lot) {
          const item = parId.get(ev.id);
          if (item && STATUTS_ACQUITTES.includes(item.status)) {
            acquittes.push(ev.id);
            if (item.status === 'refuse') {
              // V1.3.x : refus « NOT_FOUND » = tournée supprimée, pas un refus métier.
              if (estCodeSuppression(item.motif)) supprimees.push(ev);
              else idsRefuses.add(ev.id);
            }
          } else {
            enEchec.push({ ev, motif: item?.status || 'non_acquitte' });
          }
        }

        for (const ev of supprimees) {
          signalerTourneeSupprimee({
            tourId: String(ev.tourId ?? ''),
            affectationId: String(ev.data?.affectationId ?? ''),
          });
        }
        refuses.push(...lot.filter((e) => idsRefuses.has(e.id)));
        if (acquittes.length > 0) {
          envoyes += acquittes.length - idsRefuses.size - supprimees.length;
          await transaction('readwrite', (store) => {
            let req = null;
            acquittes.forEach((id) => { req = store.delete(id); });
            return req;
          });
        }
        if (enEchec.length > 0) {
          incident = true;
          const abandonnes = await marquerEchecEvenements(
            enEchec.map((x) => x.ev),
            enEchec[0].motif,
            refuses
          );
          if (acquittes.length === 0 && abandonnes === enEchec.length) {
            // Si tout le lot a été évacué après 10 tentatives et > 24 h, on peut continuer sur le lot suivant.
            const restants = await nombreEnAttente();
            if (restants > 0) {
              incident = false;
              continue;
            }
          }
          break;
        }
      }
    }
    memoriserRefus(refuses);
    if (incident) {
      if (refuses.length > 0) {
        notifier({ enAttente: await nombreEnAttente(), envoyes: Math.max(0, envoyes), refuses: refuses.length });
      }
      throw new Error('Incident serveur passager');
    }
    echecsConsecutifs = 0;
    prochainEssai = 0;
    if (envoyes > 0 || refuses.length > 0) {
      notifier({ enAttente: await nombreEnAttente(), envoyes: Math.max(0, envoyes), refuses: refuses.length });
    }
  })()
    .catch(() => {
      // Réseau ou serveur indisponible : la file reste intacte ; essais espacés (backoff).
      echecsConsecutifs += 1;
      prochainEssai = Date.now() + delaiBackoff(echecsConsecutifs);
    })
    .finally(() => { envoiEnCours = null; });
  return envoiEnCours;
}

if (globalThis.window) {
  surConnectivite((online) => {
    if (online) {
      prochainEssai = 0;
      void synchroniser();
    }
  });
  globalThis.setInterval(() => { synchroniser({ automatique: true }); }, INTERVALLE_MS);
}
