// V1.2 M5 : file d'envoi des événements de terrain (compte connecté uniquement).
// Chaque action de la tournée est écrite dans IndexedDB avant l'envoi, puis
// transmise par lots à tours.sync. Un événement n'est retiré qu'après accusé du
// serveur (recu, doublon ou refuse) ; sans réseau, il reste dans la file.

import { apiRequest } from './api.js';
import { getUtilisateur } from './auth.js';

const BASE = 'prime-sync';
const STORE = 'file';
const LOT = 50;
const INTERVALLE_MS = 30000;

let dbPromise = null;
let envoiEnCours = null;

function ouvrir() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const requete = globalThis.indexedDB?.open(BASE, 1);
    if (!requete) {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    requete.onupgradeneeded = () => requete.result.createObjectStore(STORE, { keyPath: 'id' });
    requete.onsuccess = () => resolve(requete.result);
    requete.onerror = () => reject(requete.error);
  });
  return dbPromise;
}

async function transaction(mode, action) {
  const db = await ouvrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const requete = action(store);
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

/**
 * Ajoute un événement à la file puis tente l'envoi.
 * @param {{type: string, tourId: string, stopId?: string|null, data?: object|null, position?: {lat: number, lng: number}|null}} event
 */
export async function enregistrerEvenement({ type, tourId, stopId = null, data = null, position = null }) {
  if (getUtilisateur() === null || typeof tourId !== 'string' || tourId === '') return;
  const evenement = {
    id: identifiant(),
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
  synchroniser();
}

/** Nombre d'événements non encore acquittés par le serveur. */
export async function nombreEnAttente() {
  try {
    return await transaction('readonly', (store) => store.count());
  } catch {
    return 0;
  }
}

async function lireFile() {
  return (await transaction('readonly', (store) => store.getAll())) ?? [];
}

/** Envoie la file par lots de 50 et retire les événements acquittés. */
export function synchroniser() {
  if (envoiEnCours) return envoiEnCours;
  if (getUtilisateur() === null || globalThis.navigator?.onLine === false) return Promise.resolve();
  envoiEnCours = (async () => {
    const file = await lireFile();
    for (let i = 0; i < file.length; i += LOT) {
      const lot = file.slice(i, i + LOT);
      const reponse = await apiRequest('tours.sync', { events: lot });
      const acquittes = (reponse?.results ?? []).map((item) => item.id);
      if (acquittes.length === 0) break;
      await transaction('readwrite', (store) => {
        acquittes.forEach((id) => store.delete(id));
      });
    }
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
