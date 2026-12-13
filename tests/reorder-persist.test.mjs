import assert from 'node:assert/strict';

const localStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
  setItem: (k, v) => localStore.set(k, String(v)),
  removeItem: (k) => localStore.delete(k),
};

Object.defineProperty(globalThis, 'navigator', {
  value: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)', onLine: true },
  configurable: true,
});

const idbCache = new Map();
const idbFile = new Map();
globalThis.indexedDB = {
  open: () => {
    const req = {};
    queueMicrotask(() => {
      const db = {
        objectStoreNames: { contains: () => true },
        transaction: (storeName) => {
          const map = storeName === 'cache' ? idbCache : idbFile;
          const tx = {
            objectStore: () => ({
              get: (k) => {
                const r = { result: map.get(k) ?? null };
                queueMicrotask(() => tx.oncomplete?.());
                return r;
              },
              getAll: () => {
                const r = { result: [...map.values()] };
                queueMicrotask(() => tx.oncomplete?.());
                return r;
              },
              put: (val) => {
                const key = storeName === 'cache' ? val.cle : val.id;
                map.set(key, val);
                queueMicrotask(() => tx.oncomplete?.());
                return {};
              },
              delete: (k) => {
                map.delete(k);
                queueMicrotask(() => tx.oncomplete?.());
                return {};
              },
              count: () => {
                const r = { result: map.size };
                queueMicrotask(() => tx.oncomplete?.());
                return r;
              },
            }),
          };
          return tx;
        },
      };
      req.result = db;
      req.onsuccess?.();
    });
    return req;
  },
};

const noop = () => {};
globalThis.window = {
  location: { href: 'http://localhost/' },
  addEventListener: noop,
  removeEventListener: noop,
  dispatchEvent: noop,
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: (cb) => setTimeout(cb, 0),
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
};
globalThis.addEventListener = noop;
globalThis.removeEventListener = noop;
globalThis.dispatchEvent = noop;
const makeDomEl = (tag) => ({
  tagName: String(tag).toUpperCase(),
  className: '',
  style: {},
  dataset: {},
  children: [],
  setAttribute: noop,
  removeAttribute: noop,
  addEventListener: noop,
  removeEventListener: noop,
  append(...nodes) { this.children.push(...nodes); },
  replaceChildren(...nodes) { this.children = [...nodes]; },
  remove: noop,
  querySelector: () => null,
  querySelectorAll: () => [],
  classList: { add: noop, remove: noop, contains: () => false },
  animate: () => ({ finished: Promise.resolve(), cancel: noop }),
});

globalThis.document = {
  body: { dataset: { env: 'dev' }, classList: { add: noop, remove: noop, contains: () => false }, append: noop },
  visibilityState: 'visible',
  createElement: (tag) => makeDomEl(tag),
  createElementNS: (_ns, tag) => makeDomEl(tag),
  createTextNode: (text) => ({ textContent: text }),
  addEventListener: noop,
  removeEventListener: noop,
  getElementById: () => null,
  querySelectorAll: () => [],
};

const apiCalls = [];
globalThis.fetch = async (url, init = {}) => {
  const match = String(url).match(/action=([^&]+)/);
  const action = match ? decodeURIComponent(match[1]) : '';
  const body = init.body ? JSON.parse(init.body) : {};
  apiCalls.push({ action, body });

  if (action === 'optimize') {
    const stops = body.stops ?? [];
    const fixed = Array.isArray(body.fixed_order) ? body.fixed_order : null;
    const orderIdx = fixed
      ? fixed.map((id) => stops.findIndex((s) => s.id === id)).filter((i) => i >= 0)
      : stops.map((_, i) => i);
    const orderedStops = orderIdx.map((i) => stops[i]);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        data: {
          order: orderIdx,
          stops: orderedStops,
          legs: [],
          duration: 1800,
          distance: 10000,
          method: fixed ? 'manual' : 'exact',
          eta: {},
          prediction: { endAtPredicted: '2026-12-07T08:00:00', drivingS: 1800, serviceS: 1200, etaAt: [] },
        },
      }),
    };
  }
  return {
    ok: true,
    status: 200,
    json: async () => ({ ok: true, data: { saved: true, reset: true } }),
  };
};

const { SCREENS, getState, setState } = await import('../public/assets/js/state.js');
const { enregistrerOrdreAffectation, preparerAffectation, purgerCachePourTest } = await import('../public/assets/js/affectations.js');
const { saveLiveOrder } = await import('../public/assets/js/live-actions.js');
const { loadLiveTour } = await import('../public/assets/js/storage.js');

setState({
  user: { id: 'u-chauf', role: 'chauffeur' },
  depot: { label: 'Dépôt', lat: 48.85, lng: 2.35 },
});

const aff = {
  affectation_id: 'aff-1',
  date: '2026-12-07',
  tourtype_id: 'tt-1',
  tourtype_nom: 'Matin Paris',
  depart_prevu: '05:30',
  statut: 'prevue',
  ordre_modifie_par_chauffeur: false,
  places: [
    { id: 'p-1', nom: 'Point 1', adresse: '1 rue A', lat: 48.86, lng: 2.34 },
    { id: 'p-2', nom: 'Point 2', adresse: '2 rue B', lat: 48.87, lng: 2.36 },
    { id: 'p-3', nom: 'Point 3', adresse: '3 rue C', lat: 48.88, lng: 2.38 },
  ],
};

// 1. Préparer initialement
await preparerAffectation(aff);
assert.equal(getState().screen, SCREENS.TOUR);
assert.equal(getState().stops.length, 3);
assert.equal(apiCalls.filter((c) => c.action === 'optimize').length, 1);

// 2. Réorganiser p-3, p-1, p-2 et enregistrer
const newPlaceOrder = ['p-3', 'p-1', 'p-2'];
await enregistrerOrdreAffectation('aff-1', newPlaceOrder);
const reorderCall = apiCalls.find((c) => c.action === 'affectations.reorder');
assert.ok(reorderCall, 'affectations.reorder doit être appelé');
assert.deepEqual(reorderCall.body.place_ids, newPlaceOrder);

// Simuler le modèle tour mis à jour par le chauffeur
const stopByPlace = new Map(getState().stops.map((s) => [s.placeId, s]));
const reorderedIds = newPlaceOrder.map((pid) => stopByPlace.get(pid).id);
setState({
  screen: SCREENS.HOME,
  tour: { ...getState().tour, order: reorderedIds, custom: true },
});

// 3. Revenir sur l'affectation → aucun recalcul, ordre conservé !
const optimizeCountBefore = apiCalls.filter((c) => c.action === 'optimize').length;
await preparerAffectation(aff);
assert.equal(apiCalls.filter((c) => c.action === 'optimize').length, optimizeCountBefore, 'ne doit pas recalculer');
assert.deepEqual(getState().tour.order, reorderedIds);
assert.equal(getState().screen, SCREENS.TOUR);

// 4. Simuler rechargement complet (mémoire vidée, cache IndexedDB + serveur conservés)
purgerCachePourTest();
setState({ tour: null, stops: [], screen: SCREENS.HOME });
const affServeurReordonnee = {
  ...aff,
  ordre_modifie_par_chauffeur: true,
  places: [aff.places[2], aff.places[0], aff.places[1]],
};
await preparerAffectation(affServeurReordonnee);
const lastOpt = apiCalls.filter((c) => c.action === 'optimize').pop();
assert.ok(Array.isArray(lastOpt.body.fixed_order), 'doit passer fixed_order après rechargement');
assert.deepEqual(
  getState().tour.order.map((id) => getState().stops.find((s) => s.id === id).placeId),
  newPlaceOrder,
);

// 5. Réinitialisation de l'ordre
await enregistrerOrdreAffectation('aff-1', null);
assert.ok(apiCalls.some((c) => c.action === 'affectations.reorder.reset'));
assert.equal(idbCache.get('planning_reorders')?.byId?.['aff-1'], undefined);

// 6. Tournée en cours hors ligne : saveLiveOrder persiste immédiatement dans localStorage
setState({
  offline: true,
  liveTour: {
    id: 'live-1',
    status: 'in_progress',
    stops: [
      { id: 'ls-1', label: 'A', status: 'pending', lat: 48.86, lng: 2.34 },
      { id: 'ls-2', label: 'B', status: 'pending', lat: 48.87, lng: 2.36 },
    ],
    plan: { order: ['ls-1', 'ls-2'], legs: [] },
  },
});
await saveLiveOrder(['ls-2', 'ls-1'], { legs: [], eta: {} });
const persisted = loadLiveTour('dev');
assert.deepEqual(persisted.stops.map((s) => s.id), ['ls-2', 'ls-1']);

console.log('OK reorder-persist.test.mjs');
process.exit(0);
