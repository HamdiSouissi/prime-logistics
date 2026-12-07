import assert from 'node:assert/strict';

const localStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
  setItem: (k, v) => localStore.set(k, String(v)),
  removeItem: (k) => localStore.delete(k),
  key: (i) => Array.from(localStore.keys())[i] ?? null,
  get length() { return localStore.size; },
};

Object.defineProperty(globalThis, 'navigator', {
  value: { userAgent: 'Mozilla/5.0 (iPhone)', onLine: true },
  configurable: true,
});

const noop = () => {};
globalThis.window = {
  location: { href: 'http://localhost/' },
  addEventListener: noop,
  removeEventListener: noop,
  dispatchEvent: noop,
  matchMedia: () => ({ matches: false }),
};
globalThis.addEventListener = noop;
globalThis.removeEventListener = noop;
globalThis.dispatchEvent = noop;
globalThis.document = {
  body: { dataset: { env: 'dev' } },
  visibilityState: 'visible',
  addEventListener: noop,
  removeEventListener: noop,
  querySelectorAll: () => [],
};

// Simule un échec IndexedDB lors de rememberPlace()
globalThis.indexedDB = {
  open: () => {
    const req = {};
    queueMicrotask(() => {
      req.error = new Error('QuotaExceededError simule');
      req.onerror?.();
    });
    return req;
  },
};

const apiCalls = [];
globalThis.fetch = async (url, init = {}) => {
  const match = String(url).match(/action=([^&]+)/);
  const action = match ? decodeURIComponent(match[1]) : '';
  const body = init.body ? JSON.parse(init.body) : {};
  apiCalls.push({ action, body });
  return { ok: true, status: 200, json: async () => ({ ok: true, data: { domicile: body } }) };
};

const { loadSettings, rememberPlace, saveSettings } = await import('../public/assets/js/storage.js');
const { setState, getState } = await import('../public/assets/js/state.js');
const { synchroniserDomicileSession } = await import('../public/assets/js/auth.js');

// 1. Même si IndexedDB échoue (rememberPlace en fallback/erreur), saveSettings enregistre immédiatement
let idbRes = null;
try {
  idbRes = await rememberPlace({ label: '5 avenue Victor Hugo', lat: 48.87, lng: 2.29, source: 'home', pinned: true });
} catch {
  idbRes = null;
}
const next = saveSettings('dev', {
  home: { label: '5 avenue Victor Hugo', lat: 48.87, lng: 2.29 },
  homeOwnerId: 'user-1',
});
assert.equal(next.home.label, '5 avenue Victor Hugo');
assert.equal(next.homeOwnerId, 'user-1');
assert.equal(loadSettings('dev').home.label, '5 avenue Victor Hugo');
assert.ok(idbRes === null || idbRes.fallback === true);

// 2. Même si un lieu connu existe à < 50 m sous un autre nom, le domicile garde son propre libellé
// (car saveSettings n'utilise plus place.place.label retourné par rememberPlace)
await rememberPlace({ label: 'Boulangerie Voisine', lat: 48.87001, lng: 2.29001, source: 'ign' });
const resNearby = await rememberPlace({ label: 'Mon Vrai Domicile', lat: 48.87002, lng: 2.29002, source: 'home', pinned: true });
// Peu importe la fusion dans le carnet, le réglage `home` garde le libellé choisi :
saveSettings('dev', { home: { label: 'Mon Vrai Domicile', lat: 48.87002, lng: 2.29002 }, homeOwnerId: 'user-1' });
assert.equal(loadSettings('dev').home.label, 'Mon Vrai Domicile');
assert.notEqual(resNearby.place.label, 'Boulangerie Voisine', 'rememberPlace ou carnet OK');

// 3. Téléphone partagé : si user-2 se connecte et que le serveur renvoie domicile: null,
// le domicile local de user-1 est effacé (jamais donné à user-2).
setState({ settings: loadSettings('dev') });
synchroniserDomicileSession(null, 'user-2', { estApercu: false });
assert.equal(loadSettings('dev').home, null);
assert.equal(getState().settings.home, null);

// 4. Si user-1 se reconnecte avec un domicile serveur, il est restauré dans settings
synchroniserDomicileSession({ label: '10 rue de la Paix', lat: 48.8686, lng: 2.3314 }, 'user-1', { estApercu: false });
assert.equal(loadSettings('dev').home.label, '10 rue de la Paix');
assert.equal(loadSettings('dev').homeOwnerId, 'user-1');

// 5. Migration douce : si serveur renvoie null mais le domicile local appartient au même user-1
apiCalls.length = 0;
synchroniserDomicileSession(null, 'user-1', { estApercu: false });
await new Promise((r) => setTimeout(r, 10));
assert.equal(apiCalls.some((c) => c.action === 'compte.domicile' && c.body.label === '10 rue de la Paix'), true);

console.log('OK domicile.test.mjs');
process.exit(0);
