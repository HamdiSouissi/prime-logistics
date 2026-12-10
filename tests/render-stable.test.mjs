// V1.29 : la fenêtre « Tournée prête » et la fenêtre « Tournée en cours » ne sont
// reconstruites que si une donnée qu'elles affichent change. Deux rendus successifs
// avec le même état doivent produire le MÊME nœud DOM (position, défilement et
// chiffres intacts) — c'est le correctif « la fenêtre bouge à l'ouverture d'une tournée ».
// Retouche 2 : sortie puis retour sur l'écran (prime:screen-change) → une
// reconstruction (initSheet rappelé), même avec un état identique.
// Shim DOM minimal, même pattern que stop-name-display.test.mjs.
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
// Système d'événements minimal (V1.29 retouche 2) : les écrans écoutent
// prime:screen-change, émis par app.js avant chaque rendu du nouvel écran.
const ecouteursFenetre = new Map();
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) { this.type = type; this.detail = init?.detail ?? null; }
};
globalThis.window = {
  location: { href: 'http://localhost/' },
  addEventListener: (type, fn) => {
    if (!ecouteursFenetre.has(type)) ecouteursFenetre.set(type, new Set());
    ecouteursFenetre.get(type).add(fn);
  },
  removeEventListener: (type, fn) => { ecouteursFenetre.get(type)?.delete(fn); },
  dispatchEvent: (event) => {
    for (const fn of [...(ecouteursFenetre.get(event?.type) ?? [])]) fn(event);
    return true;
  },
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

globalThis.document = {
  body: { dataset: { env: 'dev', screen: 'tour' }, classList: { add: noop, remove: noop, contains: () => false }, append: noop },
  visibilityState: 'visible',
  createElement: (tag) => new FakeNode(tag),
  createElementNS: (_ns, tag) => new FakeNode(tag),
  createTextNode: (t) => String(t ?? ''),
  addEventListener: noop,
  removeEventListener: noop,
  getElementById: () => null,
  querySelectorAll: () => [],
};

const { renderTour } = await import('../public/assets/js/screens/tour.js');
const { renderLive } = await import('../public/assets/js/screens/live.js');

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
  status: 'pending',
};

/* ===== Fenêtre « Tournée prête » ===== */

const tourRoot = new FakeNode('section');
const etatTour = {
  stops: [stop],
  depot: { label: 'Dépôt, Paris', lat: 48.85, lng: 2.35 },
  departAt: '2026-12-07T05:30:00',
  settings: { departTime: '05:30', serviceS: 1200 },
  loading: null,
  offline: false,
  tour: {
    order: ['s1'],
    legs: [{ duration_s: 600, distance_m: 3000 }, { duration_s: 600, distance_m: 3000 }],
    eta: { s1: '2026-12-07T05:40:00' },
    endAtPredicted: '2026-12-07T06:10:00',
    total_distance_m: 6000,
    total_duration_s: 1200,
    drivingS: 1200,
    serviceS: 1200,
  },
};

renderTour(tourRoot, etatTour);
const premiereFenetre = tourRoot.children[0];
assert.ok(premiereFenetre, 'le premier rendu construit la fenêtre');
assert.equal(tourRoot.children.length, 1);

// 1. Deux rendus successifs avec le MÊME état : la fenêtre n'est pas recréée.
renderTour(tourRoot, etatTour);
assert.equal(tourRoot.children[0], premiereFenetre, 'même état : même nœud DOM, la fenêtre n’est pas recréée');
assert.equal(tourRoot.children.length, 1, 'aucune fenêtre supplémentaire');

// 2. Un état qui ne change rien d'affiché (surlignage carte, jeton de cadrage) :
//    toujours pas de reconstruction.
renderTour(tourRoot, { ...etatTour, highlightedStopId: 's1', fitToken: 42 });
assert.equal(tourRoot.children[0], premiereFenetre, 'un changement hors données affichées ne reconstruit pas la fenêtre');

// 3. Une donnée affichée qui change (heure de départ) : reconstruction.
renderTour(tourRoot, { ...etatTour, departAt: '2026-12-07T06:00:00' });
assert.notEqual(tourRoot.children[0], premiereFenetre, 'donnée affichée modifiée : la fenêtre est reconstruite');
assert.equal(tourRoot.children.length, 1);

// 4. Tournée modifiée (nouvelle référence) : reconstruction.
const fenetreAvant = tourRoot.children[0];
const etatApresChangement = { ...etatTour, departAt: '2026-12-07T06:00:00', tour: { ...etatTour.tour } };
renderTour(tourRoot, etatApresChangement);
assert.notEqual(tourRoot.children[0], fenetreAvant, 'nouvelle tournée : la fenêtre est reconstruite');

// 5. V1.29 retouche 2 : sortie puis retour sur l'écran avec le MÊME état →
//    une reconstruction (prime:screen-change), puis plus aucune tant qu'on reste.
window.dispatchEvent(new CustomEvent('prime:screen-change', { detail: { screen: 'home' } }));
window.dispatchEvent(new CustomEvent('prime:screen-change', { detail: { screen: 'tour' } }));
const fenetreAvantRetour = tourRoot.children[0];
renderTour(tourRoot, etatApresChangement);
assert.notEqual(tourRoot.children[0], fenetreAvantRetour, 'retour sur l’écran (même état) : la fenêtre est reconstruite une fois');
const fenetreApresEntree = tourRoot.children[0];
renderTour(tourRoot, etatApresChangement);
assert.equal(tourRoot.children[0], fenetreApresEntree, 'même écran, même état : aucune reconstruction');
assert.equal(tourRoot.children.length, 1, 'aucune fenêtre supplémentaire');

/* ===== Fenêtre « Tournée en cours » ===== */

const liveRoot = new FakeNode('section');
const etatLive = {
  liveTour: {
    id: 'lt-1',
    status: 'in_progress',
    startedAt: '2026-12-07T05:30:00',
    stops: [{ ...stop, status: 'en_route' }],
    pauses: [],
    plan: { order: ['s1'], legs: [{ duration_s: 600, distance_m: 3000 }] },
    prediction: { endAtPredicted: '2026-12-07T06:10:00', legs: [{ from: 0, to: 1, durationS: 600, distanceM: 3000 }] },
  },
  liveEdit: null,
};

renderLive(liveRoot, etatLive);
const premiereFenetreLive = liveRoot.children[0];
assert.ok(premiereFenetreLive, 'le premier rendu construit la fenêtre en cours');

renderLive(liveRoot, etatLive);
assert.equal(liveRoot.children[0], premiereFenetreLive, 'même état : la fenêtre en cours n’est pas recréée');
assert.equal(liveRoot.children.length, 1);

// Une action terrain remplace la tournée (nouvelle référence) : reconstruction.
const etatLiveModifie = { ...etatLive, liveTour: { ...etatLive.liveTour } };
renderLive(liveRoot, etatLiveModifie);
assert.notEqual(liveRoot.children[0], premiereFenetreLive, 'tournée modifiée : la fenêtre est reconstruite');

// V1.29 retouche 2 : sortie puis retour sur « Tournée en cours » avec le MÊME
// état → une reconstruction, puis plus aucune tant qu'on reste sur l'écran.
window.dispatchEvent(new CustomEvent('prime:screen-change', { detail: { screen: 'home' } }));
window.dispatchEvent(new CustomEvent('prime:screen-change', { detail: { screen: 'live' } }));
const fenetreAvantRetourLive = liveRoot.children[0];
renderLive(liveRoot, etatLiveModifie);
assert.notEqual(liveRoot.children[0], fenetreAvantRetourLive, 'retour sur l’écran live (même état) : la fenêtre est reconstruite une fois');
const fenetreApresEntreeLive = liveRoot.children[0];
renderLive(liveRoot, etatLiveModifie);
assert.equal(liveRoot.children[0], fenetreApresEntreeLive, 'même écran, même état : aucune reconstruction');
assert.equal(liveRoot.children.length, 1, 'aucune fenêtre supplémentaire');

console.log('OK render-stable.test.mjs');
process.exit(0);
