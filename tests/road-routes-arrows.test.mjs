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
      transaction() {
        const tx = { oncomplete: null, onerror: null, onabort: null };
        const reqs = [];
        const req = (fn) => {
          const r = { result: undefined, onsuccess: null };
          r.result = fn();
          reqs.push(r);
          return r;
        };
        tx.objectStore = (n) => {
          const t = tables.get(n);
          return {
            put: (v) => req(() => { t.lignes.set(v[t.keyPath], structuredClone(v)); return v[t.keyPath]; }),
            get: (k) => req(() => structuredClone(t.lignes.get(k))),
            getAll: () => req(() => [...t.lignes.values()].map((v) => structuredClone(v))),
            delete: (k) => req(() => { t.lignes.delete(k); }),
          };
        };
        asynchrone(() => {
          for (const r of reqs) r.onsuccess?.({ target: r });
          tx.oncomplete?.();
        });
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

globalThis.indexedDB = fauxIndexedDB();
const noop = () => {};
globalThis.window = {
  addEventListener: noop,
  removeEventListener: noop,
  dispatchEvent: noop,
  requestAnimationFrame: (cb) => setTimeout(cb, 0),
};
globalThis.addEventListener = noop;
globalThis.removeEventListener = noop;
globalThis.dispatchEvent = noop;
globalThis.localStorage = { getItem: () => null, setItem: noop, removeItem: noop };

let legsFail = true;
globalThis.fetch = async (url) => {
  if (String(url).includes('route.legs')) {
    if (legsFail) return { ok: false, status: 400, json: async () => ({ ok: false, error: { message: 'HS' } }) };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        data: { legs: [{ geometry: [[2.35, 48.85], [2.355, 48.855], [2.36, 48.86]] }] },
      }),
    };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
};

const {
  cheminRoutier,
  demanderTracesRoutiers,
  memoriserTraces,
  rechargerCacheRoutes,
  reessayerTraces,
  statutTraces,
  tronconRoutier,
  tronconsRoutiers,
} = await import('../public/assets/js/road-routes.js');
const { calculerPositionsFleches } = await import('../public/assets/js/route-arrows.js');

const ptA = [48.85, 2.35];
const ptB = [48.86, 2.36];
const ptC = [48.87, 2.37];

// 1. Jamais de segment droit de 2 points pour un tronçon inconnu
assert.deepEqual(cheminRoutier([ptA, ptB]), []);
assert.deepEqual(tronconsRoutiers([ptA, ptB]), []);
assert.equal(tronconRoutier(ptA, ptB), null);
assert.equal(statutTraces([ptA, ptB]), 'chargement');

// 2. Après 2 échecs de route.legs → statut 'indisponible'
await new Promise((r) => setTimeout(r, 20)); // 1er échec déclenché par cheminRoutier
demanderTracesRoutiers([ptA, ptB], { force: true });
await new Promise((r) => setTimeout(r, 20)); // 2e échec
assert.equal(statutTraces([ptA, ptB]), 'indisponible');
assert.deepEqual(cheminRoutier([ptA, ptB]), []);

// 3. Reprise après réessai -> mémorisation IndexedDB puis rechargement après redémarrage simulé
legsFail = false;
reessayerTraces([ptA, ptB]);
await new Promise((r) => setTimeout(r, 25));
assert.equal(statutTraces([ptA, ptB]), 'pret');
assert.equal(cheminRoutier([ptA, ptB]).length, 3);

// Mémorisation depuis un plan optimize (tronçon B -> C)
memoriserTraces(
  {
    legs: [{
      from: 's1',
      to: 's2',
      geometry: { type: 'LineString', coordinates: [[2.36, 48.86], [2.365, 48.865], [2.37, 48.87]] },
    }],
  },
  [
    { id: 's1', lat: 48.86, lng: 2.36 },
    { id: 's2', lat: 48.87, lng: 2.37 },
  ],
  { lat: 48.85, lng: 2.35 },
);
await new Promise((r) => setTimeout(r, 20));

// Redémarrage simulé (vide la Map mémoire, recharge depuis IndexedDB)
const reloaded = await rechargerCacheRoutes({ resetMemory: true });
assert.ok(reloaded >= 2, `au moins 2 tronçons rechargés (reçu ${reloaded})`);
assert.equal(cheminRoutier([ptA, ptB]).length, 3);
assert.equal(cheminRoutier([ptB, ptC]).length, 3);

// 4. Flèches de direction : ligne droite 900 px → 10 flèches, angles 0°, 90°, 180°
const f0 = calculerPositionsFleches([[{ x: 0, y: 0 }, { x: 900, y: 0 }]], []);
assert.equal(f0.length, 10);
assert.equal(f0[0].x, 45);
assert.equal(f0[0].angleDeg, 0);

const f90 = calculerPositionsFleches([[{ x: 0, y: 0 }, { x: 0, y: 900 }]], []);
assert.equal(f90.length, 10);
assert.equal(f90[0].angleDeg, 90);

const f180 = calculerPositionsFleches([[{ x: 900, y: 0 }, { x: 0, y: 0 }]], []);
assert.equal(f180.length, 10);
assert.equal(Math.abs(f180[0].angleDeg), 180);

// Exclusion à moins de 24 px d'un arrêt
const fExclu = calculerPositionsFleches([[{ x: 0, y: 0 }, { x: 900, y: 0 }]], [{ x: 45, y: 0 }]);
assert.equal(fExclu.length, 9);

// Plafond 150 flèches max
const fCap = calculerPositionsFleches([[{ x: 0, y: 0 }, { x: 20000, y: 0 }]], []);
assert.ok(fCap.length <= 150 && fCap.length > 0);

console.log('OK road-routes-arrows.test.mjs');
process.exit(0);
