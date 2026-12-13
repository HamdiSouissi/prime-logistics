import assert from 'node:assert/strict';

const appels = [];

// Environnement navigateur minimal pour importer live-actions.js en Node pur.
const localStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
  setItem: (k, v) => localStore.set(k, String(v)),
  removeItem: (k) => localStore.delete(k),
};

const listenersWin = new Map();
const listenersDoc = new Map();

const locationProxy = {
  _href: '',
  set href(val) {
    appels.push({ type: 'location', href: val });
    this._href = val;
  },
  get href() {
    return this._href;
  },
  assign(val) {
    this.href = val;
  },
};

Object.defineProperty(globalThis, 'navigator', {
  value: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)' },
  configurable: true,
});

globalThis.window = {
  location: locationProxy,
  addEventListener: (ev, cb) => {
    if (!listenersWin.has(ev)) listenersWin.set(ev, new Set());
    listenersWin.get(ev).add(cb);
  },
  removeEventListener: (ev, cb) => listenersWin.get(ev)?.delete(cb),
  dispatchEvent: () => {},
  matchMedia: () => ({ matches: false }),
};

globalThis.addEventListener = globalThis.window.addEventListener;
globalThis.removeEventListener = globalThis.window.removeEventListener;
globalThis.dispatchEvent = globalThis.window.dispatchEvent;

globalThis.document = {
  body: { dataset: { env: 'dev' } },
  visibilityState: 'visible',
  addEventListener: (ev, cb) => {
    if (!listenersDoc.has(ev)) listenersDoc.set(ev, new Set());
    listenersDoc.get(ev).add(cb);
  },
  removeEventListener: (ev, cb) => listenersDoc.get(ev)?.delete(cb),
  getElementById: () => null,
  querySelectorAll: () => [],
};

// Simule IndexedDB asynchrone (résout après le tour synchrone) pour vérifier
// que launchNavigation ouvre l'URL AVANT toute résolution de promesse.
globalThis.indexedDB = {
  open: () => {
    const req = {};
    queueMicrotask(() => {
      appels.push({ type: 'idb_open_resolved' });
      req.onerror?.({ target: req });
      req.error = new Error('simule');
    });
    return req;
  },
};

const { navigationLinks, ouvrirNavigation } = await import('../public/assets/js/navigation-links.js');

// 1. Liens iPhone
const iosUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)';
assert.deepEqual(navigationLinks(48.856614123, 2.352221987, 'waze', { ua: iosUa }), {
  app: 'waze://?ll=48.856614,2.352222&navigate=yes',
  web: 'https://waze.com/ul?ll=48.856614,2.352222&navigate=yes',
});
assert.deepEqual(navigationLinks(48.856614, 2.352222, 'google', { ua: iosUa }), {
  app: 'comgooglemaps://?daddr=48.856614,2.352222&directionsmode=driving',
  web: 'https://www.google.com/maps/dir/?api=1&destination=48.856614,2.352222&travelmode=driving',
});
assert.deepEqual(navigationLinks(48.856614, 2.352222, 'apple', { ua: iosUa }), {
  app: 'maps://?daddr=48.856614,2.352222&dirflg=d',
  web: 'https://maps.apple.com/?daddr=48.856614,2.352222&dirflg=d',
});

// 2. Liens Android
const androidUa = 'Mozilla/5.0 (Linux; Android 14; SM-S918B)';
assert.deepEqual(navigationLinks(45.75, 4.85, 'waze', { ua: androidUa }), {
  app: 'https://waze.com/ul?ll=45.75,4.85&navigate=yes',
  web: 'https://waze.com/ul?ll=45.75,4.85&navigate=yes',
});
assert.deepEqual(navigationLinks(45.75, 4.85, 'google', { ua: androidUa }), {
  app: 'google.navigation:q=45.75,4.85&mode=d',
  web: 'https://www.google.com/maps/dir/?api=1&destination=45.75,4.85&travelmode=driving',
});

// 3. Repli web si app absente (1500 ms + visible) vs annulation si caché
let fakeTimerCb = null;
let cleared = false;
const fakeWin = {
  location: { href: '' },
  addEventListener: (ev, cb) => {
    if (!listenersWin.has(ev)) listenersWin.set(ev, new Set());
    listenersWin.get(ev).add(cb);
  },
  removeEventListener: (ev, cb) => listenersWin.get(ev)?.delete(cb),
};
const fakeDoc = {
  visibilityState: 'visible',
  addEventListener: (ev, cb) => {
    if (!listenersDoc.has(ev)) listenersDoc.set(ev, new Set());
    listenersDoc.get(ev).add(cb);
  },
  removeEventListener: (ev, cb) => listenersDoc.get(ev)?.delete(cb),
};

ouvrirNavigation(
  { app: 'waze://?ll=48.85,2.35&navigate=yes', web: 'https://waze.com/ul?ll=48.85,2.35&navigate=yes' },
  {
    window: fakeWin,
    document: fakeDoc,
    setTimeout: (cb) => { fakeTimerCb = cb; return 42; },
    clearTimeout: () => { cleared = true; },
  },
);
assert.equal(fakeWin.location.href, 'waze://?ll=48.85,2.35&navigate=yes');
assert.equal(typeof fakeTimerCb, 'function');
fakeTimerCb();
assert.equal(fakeWin.location.href, 'https://waze.com/ul?ll=48.85,2.35&navigate=yes');

// Un blur (ex. alerte iOS « adresse invalide ») ne doit PAS empêcher le repli web
fakeTimerCb = null;
cleared = false;
listenersDoc.clear();
listenersWin.clear();
fakeWin.location.href = '';
fakeDoc.visibilityState = 'visible';
ouvrirNavigation(
  { app: 'waze://?ll=48.85,2.35&navigate=yes', web: 'https://waze.com/ul?ll=48.85,2.35&navigate=yes' },
  {
    window: fakeWin,
    document: fakeDoc,
    setTimeout: (cb) => { fakeTimerCb = cb; return 43; },
    clearTimeout: () => { cleared = true; },
  },
);
for (const cb of listenersWin.get('blur') ?? []) cb();
assert.equal(cleared, false, 'Un blur ne doit pas annuler le minuteur de repli');
fakeTimerCb();
assert.equal(fakeWin.location.href, 'https://waze.com/ul?ll=48.85,2.35&navigate=yes');

// Annulation sur passage en arrière-plan
fakeTimerCb = null;
cleared = false;
listenersDoc.clear();
listenersWin.clear();
fakeDoc.visibilityState = 'visible';
ouvrirNavigation(
  { app: 'waze://?ll=48.85,2.35&navigate=yes', web: 'https://waze.com/ul?ll=48.85,2.35&navigate=yes' },
  {
    window: fakeWin,
    document: fakeDoc,
    setTimeout: (cb) => { fakeTimerCb = cb; return 99; },
    clearTimeout: () => { cleared = true; },
  },
);
fakeDoc.visibilityState = 'hidden';
for (const cb of listenersDoc.get('visibilitychange') ?? []) cb();
assert.equal(cleared, true);

// 4. launchNavigation ouvre window.location.href AVANT toute promesse
const { setState } = await import('../public/assets/js/state.js');
const { saveNavProvider } = await import('../public/assets/js/storage.js');
const { launchNavigation } = await import('../public/assets/js/live-actions.js');

saveNavProvider('dev', 'waze');
setState({
  user: { id: 'u1', role: 'chauffeur' },
  liveTour: {
    id: 'tour-1',
    status: 'in_progress',
    stops: [{ id: 's1', label: '1 rue A', lat: 48.856614, lon: 2.352222, status: 'pending' }],
  },
});

appels.length = 0;
launchNavigation('s1');
const locIdx = appels.findIndex((a) => a.type === 'location');
assert.equal(locIdx, 0, 'window.location.href doit être assigné immédiatement au premier appel synchrone');
assert.equal(appels[0].href, 'waze://?ll=48.856614,2.352222&navigate=yes');

await new Promise((r) => setTimeout(r, 10));

console.log('OK navigation-links.test.mjs');
process.exit(0);
