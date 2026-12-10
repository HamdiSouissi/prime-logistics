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
let pingEchecsRestants = 0; // V1.28 : nombre d'échecs de sonde imposés avant succès
let appelsToursSync = 0;    // V1.28 : requêtes tours.sync réellement tentées
globalThis.fetch = async (url, options) => {
  const sUrl = String(url);
  if (sUrl.includes('/ping.txt')) {
    if (pingEchecsRestants > 0) {
      pingEchecsRestants -= 1;
      throw new TypeError('Network glitch');
    }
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
    appelsToursSync += 1;
    // Le serveur ne reconnaît jamais l'événement (results vide)
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { results: [] } }) };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
};

const { getState, subscribe } = await import('../public/assets/js/state.js');
const conn = await import('../public/assets/js/connectivite.js');
const auth = await import('../public/assets/js/auth.js');
const sync = await import('../public/assets/js/sync-queue.js');

// 1. navigator.onLine = false mais /ping.txt OK → reste en ligne
pingMode = 'ok';
const ok1 = await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(ok1, true);
assert.equal(conn.estEnLigne(), true);
assert.equal(getState().offline, false);

// 2. V1.28 lot 1 : 1er échec puis succès au 2e essai sur 3 → reste en ligne
pingMode = 'flaky';
const ok2 = await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(ok2, true);
assert.equal(conn.estEnLigne(), true);

// 2 bis. V1.28 lot 1 : 2 échecs puis succès au 3e essai → reste en ligne
// (hors ligne seulement après 3 échecs consécutifs).
pingEchecsRestants = 2;
const okPresque = await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(okPresque, true);
assert.equal(conn.estEnLigne(), true);

// 3. V1.28 lot 1 : 3 échecs consécutifs → hors ligne
pingMode = 'down';
const ok3 = await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(ok3, false);
assert.equal(conn.estEnLigne(), false);
assert.equal(getState().offline, true);

// Retour réseau
pingMode = 'ok';
await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(conn.estEnLigne(), true);
assert.equal(getState().offline, false);

// 3 bis. V1.28 lot 1 point 3 : sonde lancée page cachée → le résultat négatif
// est ignoré, l'appli ne bascule jamais hors ligne depuis l'arrière-plan.
globalThis.document = { visibilityState: 'hidden' };
pingMode = 'down';
const cachee = await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(cachee, true, 'une sonde négative page cachée ne fait pas basculer hors ligne');
assert.equal(conn.estEnLigne(), true);
assert.equal(getState().offline, false);
delete globalThis.document;

// Retour réseau après la sonde cachée
pingMode = 'ok';
await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(conn.estEnLigne(), true);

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

// 5. V1.28 lot 2 : hors ligne, synchroniser() tente quand même l'envoi (page visible).
// La réponse serveur (200) prouve que le réseau est revenu : l'appli repasse en ligne.
pingMode = 'down';
await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(conn.estEnLigne(), false);
appelsToursSync = 0;
await sync.enregistrerEvenement({ type: 'arrivee', tourId: 't-reseau', stopId: 's1' });
await sync.synchroniser();
assert.equal(appelsToursSync >= 1, true, "l'envoi est tenté même hors ligne");
assert.equal(conn.estEnLigne(), true, "la réponse 200 de tours.sync repasse l'appli en ligne");
assert.equal(await sync.nombreEnAttente(), 1, 'événement non acquitté (results vide) : gardé dans la file');

// 6. V1.29 : appliquerEtat() n'écrit state.offline que si la valeur change.
// signalerSuccesReseau() arrive sur chaque réponse API : le même appel répété
// ne doit plus déclencher de setState (donc aucun redraw complet de l'écran).
let ecrituresEtat = 0;
const desabonnerEtat = subscribe(() => { ecrituresEtat += 1; });
conn.signalerSuccesReseau();
conn.signalerSuccesReseau();
assert.equal(getState().offline, false);
assert.equal(ecrituresEtat, 0, 'rester en ligne n’écrit pas l’état');
pingMode = 'down';
await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(getState().offline, true);
assert.equal(ecrituresEtat, 1, 'le passage hors ligne n’écrit l’état qu’une fois');
pingMode = 'ok';
await conn.verifierReseau({ delaisAvantEssaiMs: [0, 5, 5] });
assert.equal(getState().offline, false);
assert.equal(ecrituresEtat, 2, 'le retour en ligne n’écrit l’état qu’une fois');
conn.signalerSuccesReseau();
conn.signalerSuccesReseau();
assert.equal(ecrituresEtat, 2, 'une réponse API de plus en ligne n’écrit rien');
desabonnerEtat();

console.log('OK connectivite.test.mjs');
process.exit(0);
