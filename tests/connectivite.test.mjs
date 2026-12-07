import assert from 'node:assert/strict';

function fauxIndexedDB() {
  const bases = new Map();
  const asynchrone = (fn) => queueMicrotask(fn);
  function creerBase(nom) {
    const tables = new Map();
    return {
      nom,
      objectStoreNames: { contains: (n) => tables.has(n), [Symbol.iterator]: () => tables.keys() },
      createObjectStore(n, { keyPath }) { tables.set(n, { keyPath, lignes: new Map() }); },
      close() {},
      transaction(noms) {
        const tx = { oncomplete: null, onerror: null, onabort: null };
        const req = (fn) => {
          const r = { result: undefined, onsuccess: null };
          r.result = fn();
          return r;
        };
        tx.objectStore = (n) => {
          const t = tables.get(n);
          return {
            put: (v) => req(() => { t.lignes.set(v[t.keyPath], structuredClone(v)); return v[t.keyPath]; }),
            get: (k) => req(() => structuredClone(t.lignes.get(k))),
            getAll: () => req(() => [...t.lignes.values()].map((v) => structuredClone(v))),
            delete: (k) => req(() => { t.lignes.delete(k); }),
            count: () => req(() => t.lignes.size),
            clear: () => req(() => { t.lignes.clear(); }),
          };
        };
        asynchrone(() => tx.oncomplete?.());
        return tx;
      },
    };
  }
  return {
    open(nom) {
      const requete = { result: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      asynchrone(() => {
        let base = bases.get(nom);
        if (!base) {
          base = creerBase(nom);
          bases.set(nom, base);
          requete.result = base;
          requete.onupgradeneeded?.();
        }
        requete.result = base;
        requete.onsuccess?.();
      });
      return requete;
    },
  };
}

const stockage = new Map();
globalThis.localStorage = {
  getItem: (k) => (stockage.has(k) ? stockage.get(k) : null),
  setItem: (k, v) => stockage.set(k, String(v)),
  removeItem: (k) => stockage.delete(k),
  key: (i) => [...stockage.keys()][i] ?? null,
  get length() { return stockage.size; },
};
globalThis.indexedDB = fauxIndexedDB();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });

let pingMode = 'ok';
globalThis.fetch = async (url, options) => {
  const sUrl = String(url);
  if (sUrl.includes('/ping.txt')) {
    if (pingMode === 'ok') return { ok: true, status: 200 };
    if (pingMode === 'flaky') {
      pingMode = 'ok';
      throw new TypeError('Network glitch');
    }
    throw new TypeError('Offline');
  }
  const action = decodeURIComponent(sUrl.split('action=')[1] ?? '');
  if (action === 'auth.me') {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        data: { utilisateur: { id: 'u1', role: 'chauffeur' }, entreprise: { id: 'e1', reglages: {} }, csrf: 'c1', apercu: null },
      }),
    };
  }
  if (action === 'tours.sync') {
    // Le serveur ne reconnaît jamais l'événement (results vide)
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { results: [] } }) };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
};

const { getState } = await import('../public/assets/js/state.js');
const conn = await import('../public/assets/js/connectivite.js');
const auth = await import('../public/assets/js/auth.js');
const sync = await import('../public/assets/js/sync-queue.js');

// 1. navigator.onLine = false mais /ping.txt OK → reste en ligne
pingMode = 'ok';
const ok1 = await conn.verifierReseau({ retryDelayMs: 5 });
assert.equal(ok1, true);
assert.equal(conn.estEnLigne(), true);
assert.equal(getState().offline, false);

// 2. 1er échec puis 2e succès → reste en ligne
pingMode = 'flaky';
const ok2 = await conn.verifierReseau({ retryDelayMs: 5 });
assert.equal(ok2, true);
assert.equal(conn.estEnLigne(), true);

// 3. 2 échecs consécutifs → hors ligne
pingMode = 'down';
const ok3 = await conn.verifierReseau({ retryDelayMs: 5 });
assert.equal(ok3, false);
assert.equal(conn.estEnLigne(), false);
assert.equal(getState().offline, true);

// Retour réseau
pingMode = 'ok';
await conn.verifierReseau({ retryDelayMs: 5 });
assert.equal(conn.estEnLigne(), true);
assert.equal(getState().offline, false);

// 4. Événement jamais acquitté : conservé < 24 h même après 10 tentatives, puis évacué si > 24 h
await auth.initAuth();
await sync.enregistrerEvenement({ type: 'pause', tourId: 't-bloque' });
await sync.synchroniser();
for (let i = 0; i < 9; i += 1) {
  await sync.synchroniser();
}
assert.equal(await sync.nombreEnAttente(), 1, 'la file doit conserver l’événement tant que 24 h ne sont pas dépassées');

const dbConn = await new Promise((resolve, reject) => {
  const r = globalThis.indexedDB.open('prime-sync', 2);
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
const evtsConn = await new Promise((resolve) => {
  const tx = dbConn.transaction('file', 'readonly');
  const req = tx.objectStore('file').getAll();
  tx.oncomplete = () => resolve(req.result);
});
await new Promise((resolve) => {
  const tx = dbConn.transaction('file', 'readwrite');
  const s = tx.objectStore('file');
  for (const e of evtsConn) {
    s.put({ ...e, at: new Date(Date.now() - 25 * 3600 * 1000).toISOString() });
  }
  tx.oncomplete = resolve;
});
await sync.synchroniser();
assert.equal(await sync.nombreEnAttente(), 0, 'la file doit être vidée après >= 10 tentatives et > 24 h');
assert.ok(sync.lireRefus().some((r) => r.tourId === 't-bloque'), 'l’événement bloqué doit être tracé dans refus');

console.log('OK connectivite.test.mjs');
process.exit(0);
