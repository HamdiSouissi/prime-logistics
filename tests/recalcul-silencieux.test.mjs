// V1.6 — Tests JS recalcul silencieux d'une tournée préparée (points 2 et 3)
// Exécution : node tests/recalcul-silencieux.test.mjs

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`);
    return;
  }
  console.log(`OK ${label}`);
}

// ------------------------------------------------------------ Stubs DOM / navigateur
const storeLS = new Map();
globalThis.localStorage = {
  getItem: (k) => (storeLS.has(k) ? storeLS.get(k) : null),
  setItem: (k, v) => { storeLS.set(k, String(v)); },
  removeItem: (k) => { storeLS.delete(k); },
  clear: () => { storeLS.clear(); },
};

function creerNoeud(tag) {
  const attrs = new Map();
  const listeners = new Map();
  const n = {
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    style: { setProperty() {}, removeProperty() {} },
    dataset: {},
    children: [],
    parentNode: null,
    classList: {
      add(...cs) { n.className = [...new Set([...n.className.split(/\s+/).filter(Boolean), ...cs])].join(' '); },
      remove(...cs) { n.className = n.className.split(/\s+/).filter((c) => c && !cs.includes(c)).join(' '); },
      toggle(c, f) { if (f === false) this.remove(c); else if (f === true || !this.contains(c)) this.add(c); else this.remove(c); },
      contains(c) { return n.className.split(/\s+/).includes(c); },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); },
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    removeEventListener(t, fn) { listeners.set(t, (listeners.get(t) || []).filter((f) => f !== fn)); },
    append(...els) {
      for (const c of els) {
        if (c == null || c === false) continue;
        const noeud = typeof c === 'string' ? { nodeType: 3, textContent: c, children: [] } : c;
        noeud.parentNode = n;
        n.children.push(noeud);
      }
    },
    prepend(...els) {
      for (const c of [...els].reverse()) {
        if (c == null || c === false) continue;
        const noeud = typeof c === 'string' ? { nodeType: 3, textContent: c, children: [] } : c;
        noeud.parentNode = n;
        n.children.unshift(noeud);
      }
    },
    replaceChildren(...els) { n.children = []; n.append(...els); },
    remove() { if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((x) => x !== n); n.parentNode = null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return n;
}
function texteComplet(n) {
  if (!n) return '';
  if (n.nodeType === 3) return n.textContent || '';
  return [n.textContent || '', ...(n.children || []).map(texteComplet)].join(' ');
}

const body = creerNoeud('body');
globalThis.document = {
  body,
  documentElement: creerNoeud('html'),
  createElement: (t) => creerNoeud(t),
  createElementNS: (_ns, t) => creerNoeud(t),
  createTextNode: (t) => ({ nodeType: 3, textContent: String(t), children: [] }),
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.window = {
  location: { href: 'http://127.0.0.1:8011/', origin: 'http://127.0.0.1:8011' },
  matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
  addEventListener() {},
  removeEventListener() {},
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  cancelAnimationFrame: (id) => clearTimeout(id),
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (id) => clearTimeout(id),
};
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { onLine: true, userAgent: 'NodeTest' },
});
globalThis.CSS = { escape: (s) => String(s) };

// ------------------------------------------------------------ Mock fetch
const DEPOT = { label: 'Dépôt', lat: 45.73, lng: 4.83 };
const PLACES = {
  A: { id: 'p-A', nom: 'Magasin A', adresse: '1 Rue A', lat: 45.74, lng: 4.84, type: 'boutique', enseigne: 'E1' },
  B: { id: 'p-B', nom: 'Magasin B', adresse: '2 Rue B', lat: 45.75, lng: 4.85, type: 'boutique', enseigne: 'E1' },
  C: { id: 'p-C', nom: 'Magasin C', adresse: '3 Rue C', lat: 45.76, lng: 4.86, type: 'boutique', enseigne: 'E1' },
  D: { id: 'p-D', nom: 'Magasin D', adresse: '4 Rue D', lat: 45.77, lng: 4.87, type: 'boutique', enseigne: 'E1' },
};

let placesTourCourantes = [PLACES.A, PLACES.B, PLACES.C];
let modeOptimize = 'ok'; // 'ok' | 'erreur500' | 'timeout'
let dernierOptimizeBody = null;
let appelsOptimize = 0;

function repondreOptimize(bodyReq) {
  appelsOptimize += 1;
  dernierOptimizeBody = bodyReq;
  const stopsReq = bodyReq.stops ?? [];
  const fixed = Array.isArray(bodyReq.fixed_order) ? bodyReq.fixed_order : null;
  const ordered = fixed
    ? fixed.map((id) => stopsReq.find((s) => s.id === id)).filter(Boolean)
    : stopsReq;
  return {
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      data: {
        method: fixed ? 'manual' : 'tsp',
        stops: ordered,
        order: ordered.map((_, i) => i),
        duration: 1800,
        distance: 12000,
        geometry: [[4.83, 45.73], ...ordered.map((s) => [s.lng, s.lat])],
        legs: ordered.map((s) => ({ distance: 3000, duration: 400, geometry: [[4.83, 45.73], [s.lng, s.lat]] })),
        prediction: { departAtPlanned: bodyReq.depart_at, endAtPredicted: '2026-12-22T08:30:00', etaAt: ordered.map(() => '2026-12-22T07:00:00'), drivingS: 1200, serviceS: 600 },
      },
    }),
  };
}

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const bodyReq = init.body ? JSON.parse(init.body) : {};
  if (u.includes('action=auth.me')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        data: {
          utilisateur: { id: 'u-1', role: 'chauffeur', nom: 'Karim' },
          entreprise: { id: 'e-1', nom: 'Prime', reglages: { depotLat: DEPOT.lat, depotLng: DEPOT.lng, depotLabel: DEPOT.label } },
          csrf: 'csrf-test',
        },
      }),
    };
  }
  if (u.includes('action=tours.today')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        data: {
          tours: [{
            affectation_id: 'aff-1',
            date: '2026-12-22',
            statut: 'prevue',
            tourtype_id: 'tt-1',
            tourtype_nom: 'Tournée 1',
            depart_prevu: '06:00',
            places: placesTourCourantes,
          }],
        },
      }),
    };
  }
  if (u.includes('action=optimize')) {
    if (modeOptimize === 'erreur500') {
      return {
        ok: false,
        status: 500,
        json: async () => ({ ok: false, error: { code: 'SERVER_ERROR', message: 'Erreur interne' } }),
      };
    }
    if (modeOptimize === 'timeout') {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }
    if (modeOptimize === 'offline') {
      throw new TypeError('Failed to fetch');
    }
    return repondreOptimize(bodyReq);
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
};

const { initAuth } = await import('../public/assets/js/auth.js');
const { SCREENS, getState, setState } = await import('../public/assets/js/state.js');
const { chargerToursAujourdhui, preparerAffectation, purgerCachePourTest } = await import('../public/assets/js/affectations.js');
const { clearIsland } = await import('../public/assets/js/ui/island.js');

const attendre = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const viderToasts = () => {
  clearIsland();
  body.replaceChildren();
};
const aToastMaj = () => texteComplet(body).includes('Tournée mise à jour par le bureau');

await initAuth();
setState({ depot: DEPOT, screen: SCREENS.HOME, offline: false });

// Préparation initiale : A, B, C
await chargerToursAujourdhui(true);
const affInit = getState().todayTours[0];
await preparerAffectation(affInit);
await attendre(40);
check('0. préparation initiale OK sur écran TOUR avec 3 points',
  getState().screen === SCREENS.TOUR && getState().tour?.affectationId === 'aff-1' && getState().stops.length === 3,
  `screen=${getState().screen} stops=${getState().stops.length}`);

// ============================================================ Point 2 : Erreur serveur
viderToasts();
const tourAvantErr = getState().tour;
const stopsAvantErr = getState().stops;
placesTourCourantes = [PLACES.A, PLACES.B, PLACES.C, PLACES.D];
modeOptimize = 'erreur500';
await chargerToursAujourdhui(true);
await attendre(80);
check('2. erreur serveur : même écran TOUR, même tournée, mêmes stops, aucun message de succès',
  getState().screen === SCREENS.TOUR
  && getState().tour === tourAvantErr
  && getState().stops === stopsAvantErr
  && !aToastMaj(),
  `screen=${getState().screen} memeTour=${getState().tour === tourAvantErr} toast=${aToastMaj()}`);

// Nouvel essai au prochain tours.today -> succès
viderToasts();
modeOptimize = 'ok';
await chargerToursAujourdhui(true);
await attendre(80);
check('2. nouvel essai après erreur serveur : tournée et stops remplacés ensemble + message de succès',
  getState().screen === SCREENS.TOUR
  && getState().tour !== null
  && getState().tour !== tourAvantErr
  && getState().stops.length === 4
  && getState().tour.order.length === 4
  && aToastMaj(),
  `screen=${getState().screen} stops=${getState().stops.length} order=${getState().tour?.order?.length} toast=${aToastMaj()}`);

// ============================================================ Point 2 : Délai dépassé (AbortError)
viderToasts();
const tourAvantTo = getState().tour;
const stopsAvantTo = getState().stops;
placesTourCourantes = [PLACES.A, PLACES.B, PLACES.C]; // retrait de D
modeOptimize = 'timeout';
await chargerToursAujourdhui(true);
await attendre(80);
check('2. délai dépassé : même écran TOUR, même tournée, mêmes stops, aucun message de succès',
  getState().screen === SCREENS.TOUR
  && getState().tour === tourAvantTo
  && getState().stops === stopsAvantTo
  && !aToastMaj(),
  `screen=${getState().screen} memeTour=${getState().tour === tourAvantTo} toast=${aToastMaj()}`);

// Nouvel essai au prochain tours.today -> succès
viderToasts();
modeOptimize = 'ok';
await chargerToursAujourdhui(true);
await attendre(80);
check('2. nouvel essai après délai dépassé : retrait de D appliqué',
  getState().screen === SCREENS.TOUR && getState().stops.length === 3 && aToastMaj(),
  `stops=${getState().stops.length} toast=${aToastMaj()}`);

// ============================================================ Point 2 : Hors ligne
viderToasts();
const tourAvantHl = getState().tour;
const stopsAvantHl = getState().stops;
placesTourCourantes = [PLACES.A, PLACES.B, PLACES.C, PLACES.D];
modeOptimize = 'offline';
await chargerToursAujourdhui(true);
await attendre(80);
check('2. hors ligne : même écran TOUR, même tournée, mêmes stops, aucun message de succès',
  getState().screen === SCREENS.TOUR
  && getState().tour === tourAvantHl
  && getState().stops === stopsAvantHl
  && !aToastMaj(),
  `screen=${getState().screen} memeTour=${getState().tour === tourAvantHl} toast=${aToastMaj()}`);

// Retour en ligne -> nouvel essai au prochain tours.today -> succès
viderToasts();
modeOptimize = 'ok';
await chargerToursAujourdhui(true);
await attendre(80);
check('2. retour en ligne : nouvel essai réussit',
  getState().screen === SCREENS.TOUR && getState().stops.length === 4 && aToastMaj(),
  `stops=${getState().stops.length} toast=${aToastMaj()}`);

// ============================================================ Point 3a : Fermeture / réouverture (référence persistée dans tour)
viderToasts();
// Simule fermeture et réouverture : mémoire de affectations.js vidée, mais tour + stops restaurés
const tourSauve = JSON.parse(JSON.stringify(getState().tour));
const stopsSauves = JSON.parse(JSON.stringify(getState().stops));
purgerCachePourTest();
setState({ tour: tourSauve, stops: stopsSauves, screen: SCREENS.TOUR });
// Pendant que l'app était fermée, le bureau a retiré D (passe de 4 à 3)
placesTourCourantes = [PLACES.A, PLACES.B, PLACES.C];
await chargerToursAujourdhui(true);
await attendre(80);
check('3a. après fermeture/réouverture : changement détecté via référence enregistrée sur tour',
  getState().stops.length === 3 && getState().tour?.order?.length === 3 && aToastMaj(),
  `stops=${getState().stops.length} serveurPlaceIds=${JSON.stringify(tourSauve?.serveurPlaceIds)}`);

// ============================================================ Point 3b : Ordre choisi par le chauffeur conservé
viderToasts();
// Chauffeur choisit l'ordre [C, A, B]
const parPlace = new Map(getState().stops.map((s) => [s.placeId, s]));
const ordreChauffeur = [parPlace.get('p-C').id, parPlace.get('p-A').id, parPlace.get('p-B').id];
setState({ tour: { ...getState().tour, order: ordreChauffeur, custom: true } });
// Bureau ajoute D
placesTourCourantes = [PLACES.A, PLACES.B, PLACES.C, PLACES.D];
await chargerToursAujourdhui(true);
await attendre(80);
const ordreFinalPlaces = (getState().tour?.order ?? [])
  .map((id) => getState().stops.find((s) => s.id === id)?.placeId);
check('3b. ordre chauffeur [C, A, B] conservé quand le bureau ajoute D -> [C, A, B, D]',
  JSON.stringify(ordreFinalPlaces) === JSON.stringify(['p-C', 'p-A', 'p-B', 'p-D']),
  `ordre=${JSON.stringify(ordreFinalPlaces)}`);

// ============================================================ Point 3c : Point retiré par le chauffeur ne revient pas
viderToasts();
// Chauffeur retire B lui-même -> reste [C, A, D] (serveur a toujours [A, B, C, D])
const sansB = getState().stops.filter((s) => s.placeId !== 'p-B');
const orderSansB = getState().tour.order.filter((id) => sansB.some((s) => s.id === id));
setState({ stops: sansB, tour: { ...getState().tour, order: orderSansB } });
// Bureau retire D (passe de [A, B, C, D] à [A, B, C]) : B NE DOIT PAS revenir !
placesTourCourantes = [PLACES.A, PLACES.B, PLACES.C];
await chargerToursAujourdhui(true);
await attendre(80);
const placesApres3c = (getState().tour?.order ?? [])
  .map((id) => getState().stops.find((s) => s.id === id)?.placeId);
check('3c. point B retiré par le chauffeur ne revient pas quand le bureau retire D -> [C, A]',
  aToastMaj() && JSON.stringify(placesApres3c) === JSON.stringify(['p-C', 'p-A']),
  `toast=${aToastMaj()} places=${JSON.stringify(placesApres3c)}`);

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
