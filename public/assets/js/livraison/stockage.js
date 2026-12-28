// Stockage IndexedDB local pour le module livraison V1.4 (Lot 9 §9.1).
// Base `prime-livraison`, v1, avec repli mémoire si IndexedDB est indisponible.

import { show } from '../ui/island.js';
import { nomBaseCompte } from '../storage.js';

const NOM_BASE = 'prime-livraison';
const VERSION_BASE = 1;
const STORES = ['config', 'chargements', 'livraisons', 'photos', 'produits', 'meta', 'operations'];

const memoire = new Map(STORES.map((s) => [s, new Map()]));
const metaMemoOnly = new Set();
let dbPromise = null;
let dbNom = null;
let idbIndisponible = false;
let avertissementAffiche = false;
let autoIncMemo = 1;
let stockageFragile = false;
let raisonStockageFragile = null;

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
  const nom = nomBaseCompte(NOM_BASE);
  if (dbPromise && dbNom === nom) return dbPromise;
  // Autre compte : la mémoire du précédent ne le suit pas.
  if (dbNom !== null && dbNom !== nom) memoire.forEach((table) => table.clear());
  dbNom = nom;
  if (typeof indexedDB === 'undefined') {
    avertirStockageIndispo();
    return Promise.resolve(null);
  }
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(nom, VERSION_BASE);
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
        // iOS ferme parfois la connexion en arrière-plan : on l'oublie pour la rouvrir au prochain accès.
        const oublier = () => { if (dbPromise) dbPromise = null; };
        db.onversionchange = () => { db.close(); oublier(); };
        db.onclose = oublier;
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

const supprimesMemo = new Map(STORES.map((s) => [s, new Set()]));

/** Écriture/lecture avec une seule reprise si la connexion IndexedDB a été coupée (iOS). */
async function execStoreResult(storeName, mode, fn) {
  const premier = await execStoreResultUneFois(storeName, mode, fn);
  if (premier.ok || idbIndisponible) return premier;
  const nom = premier.error?.name;
  if (nom === 'QuotaExceededError' || premier.error?.message === 'IDB_UNAVAILABLE') return premier;
  dbPromise = null;
  return execStoreResultUneFois(storeName, mode, fn);
}

async function execStoreResultUneFois(storeName, mode, fn) {
  try {
    const db = await ouvrirDb();
    if (!db) return { ok: false, error: new Error('IDB_UNAVAILABLE') };
    return await new Promise((resolve) => {
      let settled = false;
      const succeed = (value) => {
        if (settled) return;
        settled = true;
        resolve({ ok: true, value });
      };
      const fail = (error) => {
        if (settled) return;
        settled = true;
        resolve({ ok: false, error: error || new Error('IDB_TX_FAILED') });
      };
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let reqResult = undefined;
        let hasReq = false;
        tx.onerror = () => fail(tx.error);
        tx.onabort = () => fail(tx.error || new Error('IDB_TX_ABORTED'));
        const res = fn(store);
        if (res && typeof res.onsuccess !== 'undefined') {
          hasReq = true;
          res.onsuccess = () => {
            reqResult = res.result;
            if (mode !== 'readwrite') succeed(reqResult);
          };
          res.onerror = () => fail(res.error);
          if (mode === 'readwrite') {
            tx.oncomplete = () => succeed(reqResult);
          }
        } else {
          tx.oncomplete = () => succeed(hasReq ? reqResult : res);
        }
      } catch (err) {
        // Connexion fermée par le système : la reprise rouvrira la base, sans tout désactiver.
        if (err?.name !== 'InvalidStateError' && err?.name !== 'TransactionInactiveError') avertirStockageIndispo();
        fail(err);
      }
    });
  } catch (err) {
    avertirStockageIndispo();
    return { ok: false, error: err };
  }
}

async function execStore(storeName, mode, fn, fallback) {
  const res = await execStoreResult(storeName, mode, fn);
  return res.ok ? res.value : fallback();
}

function fusionnerParCle(storeName, listeIdb, mapMemo, getKey) {
  const suppr = supprimesMemo.get(storeName);
  const fusion = new Map();
  for (const item of listeIdb || []) {
    const cle = getKey(item);
    if (cle === undefined || cle === null || suppr?.has(cle)) continue;
    fusion.set(cle, item);
  }
  for (const [cle, item] of mapMemo.entries()) {
    if (cle === undefined || cle === null || suppr?.has(cle)) continue;
    fusion.set(cle, item);
  }
  return Array.from(fusion.values());
}

function reconstruirePhoto(rec) {
  if (!rec || typeof rec !== 'object') return rec;
  if (rec.blob instanceof Blob) return rec;
  if (rec.donnees instanceof ArrayBuffer || ArrayBuffer.isView(rec.donnees)) {
    const mime = rec.mime || (rec.type === 'signature' ? 'image/png' : 'image/jpeg');
    return { ...rec, blob: new Blob([rec.donnees], { type: mime }) };
  }
  return rec;
}

export function etatStockage() {
  return { fragile: stockageFragile, raison: raisonStockageFragile };
}

export async function testerStockage() {
  const cleTest = '__test_stockage__';
  const attendu = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) attendu[i] = i + 1;

  stockageFragile = false;
  raisonStockageFragile = null;

  const ecrit = await execStoreResult('meta', 'readwrite', (s) => s.put(attendu.buffer.slice(0), cleTest));
  if (!ecrit.ok) {
    stockageFragile = true;
    raisonStockageFragile = 'ecriture_refusee';
  } else {
    const relu = await execStoreResult('meta', 'readonly', (s) => s.get(cleTest));
    let valide = false;
    if (relu.ok && relu.value) {
      let vue = null;
      if (relu.value instanceof ArrayBuffer) vue = new Uint8Array(relu.value);
      else if (ArrayBuffer.isView(relu.value)) vue = new Uint8Array(relu.value.buffer, relu.value.byteOffset, relu.value.byteLength);
      if (vue && vue.length === 16) {
        valide = vue.every((b, idx) => b === attendu[idx]);
      }
    }
    if (!valide) {
      stockageFragile = true;
      raisonStockageFragile = 'lecture_invalide';
    }
    await execStoreResult('meta', 'readwrite', (s) => s.delete(cleTest));
  }

  if (!stockageFragile && typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est?.quota === 'number' && est.quota > 0 && est.quota < 50 * 1024 * 1024) {
        stockageFragile = true;
        raisonStockageFragile = 'quota_faible';
      }
    } catch {}
  }

  return etatStockage();
}

export async function lireConfig() {
  return execStore('config', 'readonly', (s) => s.get('config'), () => memoire.get('config').get('config') ?? null);
}

export async function sauverConfig(cfg) {
  memoire.get('config').set('config', cfg);
  return execStore('config', 'readwrite', (s) => s.put(cfg, 'config'), () => undefined);
}

export async function lireChargement(tourneeId, type = 'depart') {
  if (!tourneeId) return null;
  if (type === 'retour') {
    const cle = `chargement-retour:${tourneeId}`;
    if (memoire.get('meta').has(cle)) return memoire.get('meta').get(cle) ?? null;
    return lireMeta(cle);
  }
  if (memoire.get('chargements').has(tourneeId)) {
    return memoire.get('chargements').get(tourneeId) ?? null;
  }
  return execStore('chargements', 'readonly', (s) => s.get(tourneeId), () => null);
}

export async function sauverChargement(ch) {
  if (!ch?.tournee_id) return;
  if (ch.type === 'retour') {
    const cle = `chargement-retour:${ch.tournee_id}`;
    return ecrireMeta(cle, ch);
  }
  memoire.get('chargements').set(ch.tournee_id, ch);
  return execStore('chargements', 'readwrite', (s) => s.put(ch), () => undefined);
}

export const ecrireChargement = sauverChargement;

export async function listerChargements() {
  const idb = await execStore('chargements', 'readonly', (s) => s.getAll(), () => []);
  return fusionnerParCle('chargements', idb, memoire.get('chargements'), (c) => c?.tournee_id);
}

export async function lireLivraison(arretId) {
  if (!arretId || supprimesMemo.get('livraisons').has(arretId)) return null;
  if (memoire.get('livraisons').has(arretId)) {
    return memoire.get('livraisons').get(arretId) ?? null;
  }
  return execStore('livraisons', 'readonly', (s) => s.get(arretId), () => null);
}

export async function sauverLivraison(liv) {
  if (!liv?.arret_id) return;
  supprimesMemo.get('livraisons').delete(liv.arret_id);
  memoire.get('livraisons').set(liv.arret_id, liv);
  return execStore('livraisons', 'readwrite', (s) => s.put(liv), () => undefined);
}

export async function supprimerLivraison(arretId) {
  if (!arretId) return;
  supprimesMemo.get('livraisons').add(arretId);
  memoire.get('livraisons').delete(arretId);
  return execStore('livraisons', 'readwrite', (s) => s.delete(arretId), () => undefined);
}

export async function listerLivraisons() {
  const idb = await execStore('livraisons', 'readonly', (s) => s.getAll(), () => []);
  return fusionnerParCle('livraisons', idb, memoire.get('livraisons'), (l) => l?.arret_id);
}

export async function lirePhotoBlob(id) {
  if (!id || supprimesMemo.get('photos').has(id)) return null;
  if (memoire.get('photos').has(id)) {
    return reconstruirePhoto(memoire.get('photos').get(id) ?? null);
  }
  const brut = await execStore('photos', 'readonly', (s) => s.get(id), () => null);
  return brut ? reconstruirePhoto(brut) : null;
}

export async function sauverPhotoBlob(rec) {
  if (!rec?.id) return;
  const mime = rec.mime || (rec.blob instanceof Blob && rec.blob.type) || (rec.type === 'signature' ? 'image/png' : 'image/jpeg');
  let donnees = null;
  let taille = 0;

  if (rec.donnees instanceof ArrayBuffer) {
    donnees = rec.donnees;
    taille = Number.isFinite(Number(rec.taille)) ? Number(rec.taille) : donnees.byteLength;
  } else if (ArrayBuffer.isView(rec.donnees)) {
    donnees = rec.donnees.buffer.slice(rec.donnees.byteOffset, rec.donnees.byteOffset + rec.donnees.byteLength);
    taille = Number.isFinite(Number(rec.taille)) ? Number(rec.taille) : donnees.byteLength;
  } else if (rec.blob instanceof Blob) {
    donnees = await rec.blob.arrayBuffer();
    taille = Number.isFinite(Number(rec.taille)) ? Number(rec.taille) : rec.blob.size;
  } else if (rec.blob instanceof ArrayBuffer) {
    donnees = rec.blob;
    taille = donnees.byteLength;
  } else if (ArrayBuffer.isView(rec.blob)) {
    donnees = rec.blob.buffer.slice(rec.blob.byteOffset, rec.blob.byteOffset + rec.blob.byteLength);
    taille = donnees.byteLength;
  } else {
    throw new Error('PHOTO_EMPTY');
  }

  const recIdb = { ...rec, donnees, mime, taille };
  delete recIdb.blob;
  const recMemo = { ...recIdb, blob: rec.blob instanceof Blob ? rec.blob : new Blob([donnees], { type: mime }) };

  supprimesMemo.get('photos').delete(rec.id);
  memoire.get('photos').set(rec.id, recMemo);

  const res = await execStoreResult('photos', 'readwrite', (s) => s.put(recIdb));
  if (!res.ok) {
    throw (res.error || new Error('IDB_PHOTO_WRITE_FAILED'));
  }
}

export async function supprimerPhotoBlob(id) {
  if (!id) return;
  supprimesMemo.get('photos').add(id);
  memoire.get('photos').delete(id);
  return execStore('photos', 'readwrite', (s) => s.delete(id), () => undefined);
}

export async function listerToutesPhotos() {
  const idb = await execStore('photos', 'readonly', (s) => s.getAll(), () => []);
  return fusionnerParCle('photos', idb, memoire.get('photos'), (p) => p?.id).map(reconstruirePhoto);
}

export async function listerPhotosEnAttente() {
  const toutes = await listerToutesPhotos();
  return toutes.filter((p) => p && p.envoye === false && p.rejetee !== true && p.blob);
}

export async function compterPhotosEnAttente() {
  const toutes = await listerPhotosEnAttente();
  return toutes.length;
}

export async function purgerPhotosEnvoyeesAnciennes(maxAgeMs = 24 * 3600 * 1000) {
  const maintenant = Date.now();
  const toutes = await listerToutesPhotos();
  for (const p of toutes) {
    if (!p?.envoye || p.rejetee) continue;
    const refMs = Date.parse(p.envoye_le || p.pris_le || '');
    if (Number.isFinite(refMs) && maintenant - refMs >= maxAgeMs) {
      await supprimerPhotoBlob(p.id);
    }
  }
}

export async function lireMeta(cle) {
  if (!cle) return null;
  if (metaMemoOnly.has(cle)) {
    return memoire.get('meta').get(cle) ?? null;
  }
  const res = await execStoreResult('meta', 'readonly', (s) => s.get(cle));
  if (res.ok && res.value !== undefined) {
    return res.value;
  }
  return memoire.get('meta').get(cle) ?? null;
}

export async function ecrireMeta(cle, val) {
  if (!cle) return;
  memoire.get('meta').set(cle, val);
  const res = await execStoreResult('meta', 'readwrite', (s) => s.put(val, cle));
  if (res.ok) metaMemoOnly.delete(cle);
  else metaMemoOnly.add(cle);
}

export async function lireTousProduits() {
  const idb = await execStore('produits', 'readonly', (s) => s.getAll(), () => []);
  return fusionnerParCle('produits', idb, memoire.get('produits'), (p) => p?.id);
}

export async function sauverProduit(prod) {
  if (!prod?.id) return;
  supprimesMemo.get('produits').delete(prod.id);
  memoire.get('produits').set(prod.id, prod);
  return execStore('produits', 'readwrite', (s) => s.put(prod), () => undefined);
}

export async function sauverLotProduits(liste) {
  if (!Array.isArray(liste) || liste.length === 0) return;
  for (const p of liste) {
    if (p?.id) {
      supprimesMemo.get('produits').delete(p.id);
      memoire.get('produits').set(p.id, p);
    }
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
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {}
}

export async function supprimerProduitLocal(id) {
  if (!id) return;
  supprimesMemo.get('produits').add(id);
  memoire.get('produits').delete(id);
  return execStore('produits', 'readwrite', (s) => s.delete(id), () => undefined);
}

export async function listerOperations() {
  const idb = await execStore('operations', 'readonly', (s) => s.getAll(), () => []);
  const fusion = fusionnerParCle('operations', idb, memoire.get('operations'), (o) => o?.op_id);
  return fusion.sort((a, b) => {
    const cmp = String(a.cree_le || '').localeCompare(String(b.cree_le || ''));
    if (cmp !== 0) return cmp;
    return (a.op_id ?? 0) - (b.op_id ?? 0);
  });
}

export async function ajouterOperation(op) {
  const enreg = { ...op, cree_le: op.cree_le || new Date().toISOString(), essais: Number(op.essais) || 0 };
  const res = await execStoreResult('operations', 'readwrite', (s) => s.add(enreg));
  if (res.ok && res.value !== undefined && res.value !== null) {
    supprimesMemo.get('operations').delete(res.value);
    memoire.get('operations').set(res.value, { ...enreg, op_id: res.value });
    return res.value;
  }
  const memoKey = -(autoIncMemo++);
  supprimesMemo.get('operations').delete(memoKey);
  memoire.get('operations').set(memoKey, { ...enreg, op_id: memoKey });
  return memoKey;
}

export async function majOperation(op) {
  if (op?.op_id === undefined || op?.op_id === null) return;
  supprimesMemo.get('operations').delete(op.op_id);
  memoire.get('operations').set(op.op_id, op);
  if (Number(op.op_id) > 0) {
    return execStore('operations', 'readwrite', (s) => s.put(op), () => undefined);
  }
}

export async function supprimerOperation(opId) {
  if (opId === undefined || opId === null) return;
  supprimesMemo.get('operations').add(opId);
  memoire.get('operations').delete(opId);
  if (Number(opId) > 0) {
    return execStore('operations', 'readwrite', (s) => s.delete(opId), () => undefined);
  }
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
