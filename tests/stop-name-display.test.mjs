import assert from 'node:assert/strict';

const localStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
  setItem: (k, v) => localStore.set(k, String(v)),
  removeItem: (k) => localStore.delete(k),
};
Object.defineProperty(globalThis, 'navigator', {
  value: { userAgent: 'Mozilla/5.0 (iPhone)', onLine: true },
  configurable: true,
});

const noop = () => {};
class FakeNode {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = {};
    this.style = { setProperty: noop, removeProperty: noop };
    this.dataset = {};
    this._className = '';
    this.classList = {
      add: (...c) => { this._className = `${this._className} ${c.join(' ')}`.trim(); },
      remove: noop,
      contains: (c) => this._className.split(/\s+/).includes(c),
    };
  }
  set className(v) { this._className = String(v ?? ''); }
  get className() { return this._className; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener() {}
  removeEventListener() {}
  focus() {}
  append(...nodes) {
    for (const n of nodes) if (n !== null && n !== undefined && n !== false) this.children.push(n);
  }
  prepend(...nodes) {
    const valid = nodes.filter((n) => n !== null && n !== undefined && n !== false);
    this.children.unshift(...valid);
  }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  get textContent() {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent ?? '')).join(' ');
  }
  set textContent(v) { this.children = [String(v ?? '')]; }
}
globalThis.Node = FakeNode;
globalThis.window = {
  location: { href: 'http://localhost/' },
  addEventListener: noop,
  removeEventListener: noop,
  dispatchEvent: noop,
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: (cb) => setTimeout(cb, 0),
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  setInterval: globalThis.setInterval.bind(globalThis),
  clearInterval: globalThis.clearInterval.bind(globalThis),
};
globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
globalThis.addEventListener = noop;
globalThis.removeEventListener = noop;
globalThis.dispatchEvent = noop;

const sheetRoot = new FakeNode('section');
globalThis.document = {
  body: { dataset: { env: 'dev' }, classList: { add: noop, remove: noop, contains: () => false }, append: noop },
  visibilityState: 'visible',
  createElement: (tag) => new FakeNode(tag),
  createElementNS: (_ns, tag) => new FakeNode(tag),
  createTextNode: (t) => String(t ?? ''),
  addEventListener: noop,
  removeEventListener: noop,
  getElementById: (id) => (id === 'point-sheet-root' ? sheetRoot : null),
  querySelectorAll: () => [],
};

const { nomArret } = await import('../public/assets/js/v11.js');
const { renderHome } = await import('../public/assets/js/screens/home.js');
const { renderTour } = await import('../public/assets/js/screens/tour.js');
const { renderLive } = await import('../public/assets/js/screens/live.js');
const { openPointSheet } = await import('../public/assets/js/point-sheet.js');

const stop = {
  id: 's1',
  placeId: 'p1',
  nom: 'Franprix Rivoli',
  label: '12 rue de Rivoli, 75004 Paris',
  lat: 48.8555,
  lng: 2.358,
  lon: 2.358,
  order: 1,
  type: 'magasin',
  enseigne: 'franprix',
  status: 'en_route',
};

function findByClass(node, cls) {
  const out = [];
  if (!node || typeof node !== 'object') return out;
  if (typeof node.className === 'string' && node.className.split(/\s+/).includes(cls)) out.push(node);
  for (const ch of node.children ?? []) out.push(...findByClass(ch, cls));
  return out;
}

// 0. nomArret
assert.deepEqual(nomArret(stop), { nom: 'Franprix Rivoli', adresse: '12 rue de Rivoli, 75004 Paris' });

// 1. Accueil (liste)
const homeRoot = new FakeNode('section');
renderHome(homeRoot, {
  stops: [stop],
  depot: { label: 'Dépôt, Paris', lat: 48.85, lng: 2.35 },
  departAt: '2026-12-07T05:30:00',
  settings: { departTime: '05:30', serviceS: 1200 },
});
await new Promise((r) => setTimeout(r, 30));
const homeTitles = findByClass(homeRoot, 'pl-row__title').map((n) => n.textContent.trim());
assert.ok(homeTitles.includes('Franprix Rivoli'), 'Accueil doit afficher Franprix Rivoli en titre');

// 2. Tournée prête
const tourRoot = new FakeNode('section');
const baseState = {
  stops: [stop],
  depot: { label: 'Dépôt, Paris', lat: 48.85, lng: 2.35 },
  departAt: '2026-12-07T05:30:00',
  settings: { departTime: '05:30', serviceS: 1200 },
  tour: {
    order: ['s1'],
    legs: [{ duration_s: 600, distance_m: 3000 }, { duration_s: 600, distance_m: 3000 }],
    eta: { s1: '2026-12-07T05:40:00' },
    endAtPredicted: '2026-12-07T06:10:00',
    total_distance_m: 6000,
    total_duration_s: 1200,
    drivingS: 1200,
    serviceS: 1200,
    matrix: { ids: ['depot', 's1'], durations: [[0, 600], [600, 0]], distances: [[0, 3000], [3000, 0]] },
  },
};
renderTour(tourRoot, baseState);
const tourTitles = findByClass(tourRoot, 'pl-order__label').map((n) => String(n.children[0] ?? '').trim());
assert.ok(tourTitles.includes('Franprix Rivoli'), 'Tournée prête doit afficher Franprix Rivoli');

// 3. Mode Réorganiser
const editRoot = new FakeNode('section');
renderTour(editRoot, {
  ...baseState,
  tourEdit: { order: ['s1'], initial: ['s1'] },
});
const editTitles = findByClass(editRoot, 'pl-order__label').map((n) => String(n.children[0] ?? '').trim());
assert.ok(editTitles.includes('Franprix Rivoli'), 'Réorganiser doit afficher Franprix Rivoli en titre');

// 4. Tournée en cours & Pause
const liveRoot = new FakeNode('section');
renderLive(liveRoot, {
  liveTour: {
    id: 'lt-1',
    status: 'in_progress',
    startedAt: '2026-12-07T05:30:00',
    stops: [stop],
    pauses: [],
    plan: { order: ['s1'], legs: [{ duration_s: 600, distance_m: 3000 }] },
    prediction: { endAtPredicted: '2026-12-07T06:10:00', legs: [{ from: 0, to: 1, durationS: 600, distanceM: 3000 }] },
  },
});
const liveTitle = findByClass(liveRoot, 'pl-next__address').map((n) => n.textContent.trim());
assert.ok(liveTitle.includes('Franprix Rivoli'), 'Tournée en cours doit afficher Franprix Rivoli');

const pauseRoot = new FakeNode('section');
renderLive(pauseRoot, {
  liveTour: {
    id: 'lt-1',
    status: 'paused',
    startedAt: '2026-12-07T05:30:00',
    stops: [{ ...stop, status: 'pending' }],
    pauses: [{ startedAt: '2026-12-07T05:35:00', reason: 'coffee' }],
    plan: { order: ['s1'], legs: [{ duration_s: 600, distance_m: 3000 }] },
    prediction: { endAtPredicted: '2026-12-07T06:10:00', legs: [{ from: 0, to: 1, durationS: 600, distanceM: 3000 }] },
  },
});
const pauseName = findByClass(pauseRoot, 'pl-pause__next-name').map((n) => n.textContent.trim());
assert.ok(pauseName.includes('Franprix Rivoli'), 'Écran Pause doit afficher Franprix Rivoli');

// 5. Fiche du point
await openPointSheet(stop, { settings: { serviceS: 1200 } });
const sheetTitle = findByClass(sheetRoot, 'pl-ps__title').map((n) => n.textContent.trim());
assert.ok(sheetTitle.includes('Franprix Rivoli'), 'Fiche du point doit afficher Franprix Rivoli en titre');

console.log('OK stop-name-display.test.mjs');
process.exit(0);
