// Historique local des tournées terminées. IndexedDB natif, aucune donnée hors du téléphone.
// Les fonctions pures en fin de fichier sont testables sans navigateur ni réseau.

import { restoreTour } from './live-tour.js';
import { loadLiveTour, nomBaseCompte, STORAGE_PREFIX } from './storage.js';

const DB_NAME = 'prime-logistics-history';
const DB_VERSION = 1;
const STORE_NAME = 'tours';
const MAX_IMPORT = 200;

function openDb() {
  return new Promise((resolve, reject) => {
    const factory = globalThis.indexedDB;
    if (!factory) {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    const request = factory.open(nomBaseCompte(DB_NAME), DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('startedAt', 'startedAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Ouverture de l’historique impossible'));
  });
}

/** Exécute une transaction et ferme la base, quel que soit le résultat. */
function withStore(mode, action) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const request = action(transaction.objectStore(STORE_NAME));
    let result = null;
    if (request) {
      request.onsuccess = () => { result = request.result; };
    }
    transaction.oncomplete = () => { db.close(); resolve(result); };
    transaction.onerror = () => { db.close(); reject(transaction.error ?? new Error('Écriture impossible')); };
    transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error('Écriture interrompue')); };
  }));
}

/** Stockage persistant : une demande sans blocage, refusée silencieusement si indisponible. */
export async function requestPersistentStorage() {
  try {
    return await globalThis.navigator?.storage?.persist?.() ?? false;
  } catch {
    return false;
  }
}

/** Enregistre ou remplace une tournée terminée, après validation du contrat. */
export async function saveTour(rawTour) {
  const tour = restoreTour(rawTour);
  if (!tour || tour.status !== 'completed') throw new Error('Tournée terminée invalide');
  await withStore('readwrite', (store) => store.put(tour));
  return tour;
}

/** Import groupé : une seule transaction, même si le fichier contient plusieurs tournées. */
export async function saveTours(tours) {
  const valid = tours.map(restoreTour);
  if (valid.some((tour) => tour === null || tour.status !== 'completed')) {
    throw new Error('Tournée invalide dans le fichier');
  }
  await withStore('readwrite', (store) => {
    valid.forEach((tour) => store.put(tour));
    return null;
  });
  return valid.length;
}

/**
 * Migration unique d'une tournée terminée restée dans `localStorage`.
 * La clé source n'est jamais supprimée ; le marqueur évite les doublons.
 */
export async function migrateLegacyTour(environment) {
  const suffix = environment === 'prod' ? 'prod' : 'dev';
  const marker = `${STORAGE_PREFIX}:history-import:${suffix}`;
  try {
    if (globalThis.localStorage?.getItem(marker) === '1') return false;
  } catch {
    return false;
  }

  const tour = restoreTour(loadLiveTour(environment));
  if (tour?.status !== 'completed') {
    try {
      globalThis.localStorage.setItem(marker, '1');
    } catch {
      // Stockage indisponible : on réessaiera au prochain lancement.
    }
    return false;
  }

  try {
    await saveTour(tour);
    globalThis.localStorage.setItem(marker, '1');
    return true;
  } catch {
    return false;
  }
}

/** Toutes les tournées archivées, de la plus récente à la plus ancienne. */
export async function listTours() {
  const rows = await withStore('readonly', (store) => store.getAll());
  return sortTours((rows ?? []).map(restoreTour).filter(Boolean));
}

export async function getTour(id) {
  const row = await withStore('readonly', (store) => store.get(String(id)));
  return row ? restoreTour(row) : null;
}

export async function deleteTour(id) {
  await withStore('readwrite', (store) => store.delete(String(id)));
}

/** Charge utile d'export : versionnée, sans secret ni donnée serveur. */
export function toExportPayload(tours) {
  return {
    app: 'prime-logistics',
    version: 1,
    exportedAt: new Date().toISOString(),
    tours: (Array.isArray(tours) ? tours : []).map(restoreTour).filter(Boolean),
  };
}

/** Valide un import : JSON ou objet, bornes et contrat `Tour` vérifiés. */
export function parseImportPayload(raw) {
  let payload = raw;
  if (typeof raw === 'string') {
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new Error('JSON invalide');
    }
  }
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.tours)) {
    throw new Error('Format d’historique invalide');
  }
  if (payload.tours.length > MAX_IMPORT) throw new Error('Historique trop volumineux');
  const tours = payload.tours.map(restoreTour);
  if (tours.some((tour) => tour === null || tour.status !== 'completed')) {
    throw new Error('Tournée invalide dans le fichier');
  }
  return tours;
}

/** Clé locale `AAAA-MM-JJ` : une tournée reste dans le jour où elle a été faite. */
export function dayKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Tri du plus récent au plus ancien, sans dépendre de l'ordre de IndexedDB. */
export function sortTours(tours) {
  return [...tours].sort((a, b) => {
    const left = Date.parse(a.endedAt ?? a.startedAt ?? a.createdAt ?? '') || 0;
    const right = Date.parse(b.endedAt ?? b.startedAt ?? b.createdAt ?? '') || 0;
    return right - left;
  });
}

/** Grille fixe de 42 jours, lundi en première colonne, six semaines toujours affichées. */
export function monthGrid(year, month, tours = []) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - offset);
  const byDay = new Map();
  for (const tour of tours) {
    const key = dayKey(tour.startedAt ?? tour.createdAt);
    if (!key) continue;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(tour);
  }

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    const key = dayKey(date);
    const dayTours = sortTours(byDay.get(key) ?? []);
    return {
      key,
      day: date.getDate(),
      inMonth: date.getMonth() === month,
      isToday: key === dayKey(new Date().toISOString()),
      count: dayTours.length,
      tours: dayTours,
    };
  });
}

/** Libellé français « novembre 2026 », capitale incluse. */
export function monthLabel(year, month) {
  const label = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
    .format(new Date(year, month, 1));
  return label.charAt(0).toUpperCase() + label.slice(1);
}
