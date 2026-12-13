// Stockage IndexedDB local pour le module livraison V1.4 (Lot 9 §9.1).
// Base `prime-livraison`, v1, avec repli mémoire si IndexedDB est indisponible.

import { show } from '../ui/island.js';

const NOM_BASE = 'prime-livraison';
const VERSION_BASE = 1;
const STORES = ['config', 'chargements', 'livraisons', 'photos', 'produits', 'meta', 'operations'];

const memoire = new Map(STORES.map((s) => [s, new Map()]));
let dbPromise = null;
let idbIndisponible = false;
let avertissementAffiche = false;
let autoIncMemo = 1;

function avertirStockageIndispo() {
  idbIndisponible = true;
  if (avertissementAffiche) return;
  avertissementAffiche = true;
  try {
    show({
      icon: 'warning',
      title: 'Stockage du téléphone indisponible : gardez l’application ouverte jusqu’à l’envoi.',
      duration: 6000,
    });
  } catch {}
}

function ouvrirDb() {
  if (idbIndisponible) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    avertirStockageIndispo();
    return Promise.resolve(null);
  }
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(NOM_BASE, VERSION_BASE);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('config')) db.createObjectStore('config');
        if (!db.objectStoreNames.contains('chargements')) db.createObjectStore('chargements', { keyPath: 'tournee_id' });
        if (!db.objectStoreNames.contains('livraisons')) db.createObjectStore('livraisons', { keyPath: 'arret_id' });
        if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('produits')) {
          const st = db.createObjectStore('produits', { keyPath: 'id' });
          st.createIndex('code_barres', 'code_barres', { unique: false });
        }
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('operations')) {
          db.createObjectStore('operations', { keyPath: 'op_id', autoIncrement: true });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => {
        avertirStockageIndispo();
        resolve(null);
      };
      req.onblocked = () => {
        avertirStockageIndispo();
        resolve(null);
      };
    } catch {
      avertirStockageIndispo();
      resolve(null);
    }
  });
  return dbPromise;
}

async function execStore(storeName, mode, fn, fallback) {
  try {
    const db = await ouvrirDb();
    if (!db) return fallback();
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const res = fn(store);
        if (res && typeof res.onsuccess !== 'undefined') {
          res.onsuccess = () => resolve(res.result);
          res.onerror = () => resolve(fallback());
        } else {
          tx.oncomplete = () => resolve(res);
          tx.onerror = () => resolve(fallback());
        }
      } catch {
        avertirStockageIndispo();
        resolve(fallback());
      }
    });
  } catch {
    avertirStockageIndispo();
    return fallback();
  }
}

export async function lireConfig() {
  return execStore('config', 'readonly', (s) => s.get('config'), () => memoire.get('config').get('config') ?? null);
}

export async function sauverConfig(cfg) {
  memoire.get('config').set('config', cfg);
  return execStore('config', 'readwrite', (s) => s.put(cfg, 'config'), () => undefined);
}

export async function lireChargement(tourneeId) {
  if (!tourneeId) return null;
  return execStore('chargements', 'readonly', (s) => s.get(tourneeId), () => memoire.get('chargements').get(tourneeId) ?? null);
}

export async function sauverChargement(ch) {
  if (!ch?.tournee_id) return;
  memoire.get('chargements').set(ch.tournee_id, ch);
  return execStore('chargements', 'readwrite', (s) => s.put(ch), () => undefined);
}

export const ecrireChargement = sauverChargement;

export async function listerChargements() {
  return execStore('chargements', 'readonly', (s) => s.getAll(), () => Array.from(memoire.get('chargements').values()));
}

export async function lireLivraison(arretId) {
  if (!arretId) return null;
  return execStore('livraisons', 'readonly', (s) => s.get(arretId), () => memoire.get('livraisons').get(arretId) ?? null);
}

export async function sauverLivraison(liv) {
  if (!liv?.arret_id) return;
  memoire.get('livraisons').set(liv.arret_id, liv);
  return execStore('livraisons', 'readwrite', (s) => s.put(liv), () => undefined);
}

export async function listerLivraisons() {
  return execStore('livraisons', 'readonly', (s) => s.getAll(), () => Array.from(memoire.get('livraisons').values()));
}

export async function lirePhotoBlob(id) {
  if (!id) return null;
  return execStore('photos', 'readonly', (s) => s.get(id), () => memoire.get('photos').get(id) ?? null);
}

export async function sauverPhotoBlob(rec) {
  if (!rec?.id) return;
  memoire.get('photos').set(rec.id, rec);
  return execStore('photos', 'readwrite', (s) => s.put(rec), () => undefined);
}

export async function supprimerPhotoBlob(id) {
  if (!id) return;
  memoire.get('photos').delete(id);
  return execStore('photos', 'readwrite', (s) => s.delete(id), () => undefined);
}

export async function listerToutesPhotos() {
  const toutes = await execStore('photos', 'readonly', (s) => s.getAll(), () => Array.from(memoire.get('photos').values()));
  return toutes || [];
}

export async function listerPhotosEnAttente() {
  const toutes = await execStore('photos', 'readonly', (s) => s.getAll(), () => Array.from(memoire.get('photos').values()));
  return (toutes || []).filter((p) => p && p.envoye === false && p.rejetee !== true && p.blob);
}

export async function compterPhotosEnAttente() {
  const toutes = await execStore('photos', 'readonly', (s) => s.getAll(), () => Array.from(memoire.get('photos').values()));
  return (toutes || []).filter((p) => p && p.envoye === false && p.rejetee !== true && p.blob).length;
}

export async function purgerPhotosEnvoyeesAnciennes(maxAgeMs = 24 * 3600 * 1000) {
  const maintenant = Date.now();
  const toutes = await execStore('photos', 'readonly', (s) => s.getAll(), () => Array.from(memoire.get('photos').values()));
  for (const p of toutes || []) {
    if (!p?.envoye || p.rejetee) continue;
    const refMs = Date.parse(p.envoye_le || p.pris_le || '');
    if (Number.isFinite(refMs) && maintenant - refMs >= maxAgeMs) {
      await supprimerPhotoBlob(p.id);
    }
  }
}

export async function lireMeta(cle) {
  if (!cle) return null;
  return execStore('meta', 'readonly', (s) => s.get(cle), () => memoire.get('meta').get(cle) ?? null);
}

export async function ecrireMeta(cle, val) {
  if (!cle) return;
  memoire.get('meta').set(cle, val);
  return execStore('meta', 'readwrite', (s) => s.put(val, cle), () => undefined);
}

export async function lireTousProduits() {
  return execStore('produits', 'readonly', (s) => s.getAll(), () => Array.from(memoire.get('produits').values()));
}

export async function sauverProduit(prod) {
  if (!prod?.id) return;
  memoire.get('produits').set(prod.id, prod);
  return execStore('produits', 'readwrite', (s) => s.put(prod), () => undefined);
}

export async function sauverLotProduits(liste) {
  if (!Array.isArray(liste) || liste.length === 0) return;
  for (const p of liste) {
    if (p?.id) memoire.get('produits').set(p.id, p);
  }
  try {
    const db = await ouvrirDb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction('produits', 'readwrite');
        const store = tx.objectStore('produits');
        for (const p of liste) {
          if (p?.id) store.put(p);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {}
}

export async function supprimerProduitLocal(id) {
  if (!id) return;
  memoire.get('produits').delete(id);
  return execStore('produits', 'readwrite', (s) => s.delete(id), () => undefined);
}

export async function listerOperations() {
  const ops = await execStore('operations', 'readonly', (s) => s.getAll(), () => Array.from(memoire.get('operations').values()));
  return (ops || []).sort((a, b) => (a.op_id ?? 0) - (b.op_id ?? 0));
}

export async function ajouterOperation(op) {
  const enreg = { ...op, cree_le: op.cree_le || new Date().toISOString(), essais: Number(op.essais) || 0 };
  const memoKey = autoIncMemo++;
  memoire.get('operations').set(memoKey, { ...enreg, op_id: memoKey });
  return execStore('operations', 'readwrite', (s) => s.add(enreg), () => memoKey);
}

export async function majOperation(op) {
  if (!op?.op_id) return;
  memoire.get('operations').set(op.op_id, op);
  return execStore('operations', 'readwrite', (s) => s.put(op), () => undefined);
}

export async function supprimerOperation(opId) {
  if (opId === undefined || opId === null) return;
  memoire.get('operations').delete(opId);
  return execStore('operations', 'readwrite', (s) => s.delete(opId), () => undefined);
}

export async function compterOperationsEnAttente() {
  const ops = await listerOperations();
  return ops.length;
}

/** Pont vers `livraison/produits.js` et `screens/preparation.js` (lot 9). */
export const PONT_PRODUITS_LIVRAISON = {
  chargerProduits: async () => ({
    produits: await lireTousProduits(),
    dernierServeurLe: await lireMeta('catalogue_serveur_le'),
  }),
  sauvegarderProduits: async (liste, serveurLe, { remplacer = false } = {}) => {
    if (remplacer) {
      memoire.get('produits').clear();
      try {
        const db = await ouvrirDb();
        if (db) {
          await new Promise((resolve) => {
            const tx = db.transaction('produits', 'readwrite');
            tx.objectStore('produits').clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          });
        }
      } catch {}
    }
    await sauverLotProduits(liste || []);
    if (serveurLe) await ecrireMeta('catalogue_serveur_le', serveurLe);
  },
  enfilerOperation: async (action, payload) => {
    const { enregistrerOperation } = await import('./envoi.js');
    await enregistrerOperation({ action, payload });
  },
};

export const PONT_BROUILLON_PREPARATION = {
  lire: () => lireMeta('brouillon_preparation'),
  ecrire: (val) => ecrireMeta('brouillon_preparation', val),
};
