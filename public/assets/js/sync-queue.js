// V1.2 M5 : file d'envoi des événements de terrain (compte connecté uniquement).
// Chaque action de la tournée est écrite dans IndexedDB avant l'envoi, puis
// transmise par lots à tours.sync dans l'ordre chronologique (champ seq).
// Un événement n'est retiré qu'après accusé du serveur (recu, doublon ou refuse).
// Événements émis sur window : « pl-sync » { enAttente, envoyes }.

import { apiRequest } from './api.js';
import { getApercu, getUtilisateur } from './auth.js';

const BASE = 'prime-sync';
const STORE = 'file';
const STORE_CACHE = 'cache';
const LOT = 50;
const INTERVALLE_MS = 60000;

let dbPromise = null;
let envoiEnCours = null;
let dernierSeq = 0;

function ouvrir() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const requete = globalThis.indexedDB?.open(BASE, 2);
    if (!requete) {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    requete.onupgradeneeded = () => {
      const db = requete.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_CACHE)) db.createObjectStore(STORE_CACHE, { keyPath: 'cle' });
    };
    requete.onsuccess = () => resolve(requete.result);
    requete.onerror = () => reject(requete.error);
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
    id: identifiant(),
    seq: prochainSeq(),
    type,
    tourId,
    stopId,
    at: new Date().toISOString(),
    lat: Number.isFinite(position?.lat) ? position.lat : null,
    lng: Number.isFinite(position?.lng) ? position.lng : null,
    data,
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

/** Nombre d'événements non encore acquittés par le serveur. */
export async function nombreEnAttente() {
  try {
    return (await transaction('readonly', (store) => store.count())) ?? 0;
  } catch {
    return 0;
  }
}

async function lireFile() {
  const file = (await transaction('readonly', (store) => store.getAll())) ?? [];
  return file.sort((a, b) => a.seq - b.seq);
}

/** Envoie la file par lots de 50, dans l'ordre, et retire les événements acquittés. */
export function synchroniser() {
  if (envoiEnCours) return envoiEnCours;
  if (getUtilisateur() === null || getApercu() !== null || globalThis.navigator?.onLine === false) return Promise.resolve();
  envoiEnCours = (async () => {
    const file = await lireFile();
    let envoyes = 0;
    for (let i = 0; i < file.length; i += LOT) {
      const lot = file.slice(i, i + LOT);
      const reponse = await apiRequest('tours.sync', { events: lot });
      const acquittes = (reponse?.results ?? []).map((item) => item.id);
      if (acquittes.length === 0) break;
      envoyes += acquittes.length;
      await transaction('readwrite', (store) => {
        acquittes.forEach((id) => store.delete(id));
      });
    }
    if (envoyes > 0) notifier({ enAttente: await nombreEnAttente(), envoyes });
  })()
    .catch(() => {
      // Réseau ou serveur indisponible : la file reste intacte, nouvel essai plus tard.
    })
    .finally(() => { envoiEnCours = null; });
  return envoiEnCours;
}

if (globalThis.window) {
  globalThis.addEventListener('online', () => { synchroniser(); });
  globalThis.setInterval(() => { synchroniser(); }, INTERVALLE_MS);
}
