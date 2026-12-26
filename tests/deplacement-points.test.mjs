// V1.6 — Tests JS déplacement de points (B5, B6, panneau, Annuler, fiche Historique, tourtype date)
// Exécution : node tests/deplacement-points.test.mjs

import { readFileSync } from 'node:fs';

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

// Environnement DOM minimal pour Node pur
const elementsDom = new Set();

function creerNoeud(tag) {
  const attrs = new Map();
  const listeners = new Map();
  const n = {
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    value: '',
    disabled: false,
    tabIndex: 0,
    isConnected: true,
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
    setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'disabled') n.disabled = true; },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); if (k === 'disabled') n.disabled = false; },
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    removeEventListener(t, fn) { listeners.set(t, (listeners.get(t) || []).filter((f) => f !== fn)); },
    dispatchEvent(e) { for (const fn of listeners.get(e.type) || []) fn(e); },
    click() { this.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {}, target: n, currentTarget: n }); },
    append(...els) {
      for (const c of els) {
        if (c == null || c === false) continue;
        const noeud = typeof c === 'string' ? { nodeType: 3, textContent: c, children: [] } : c;
        noeud.parentNode = n;
        n.children.push(noeud);
      }
    },
    appendChild(c) { this.append(c); return c; },
    removeChild(c) { c?.remove?.(); return c; },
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
    focus() {},
    closest(sel) {
      let cur = n;
      while (cur) {
        if (matchSel(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 100, bottom: 30, width: 100, height: 30 }),
    querySelector(sel) { return n.querySelectorAll(sel)[0] ?? null; },
    querySelectorAll(sel) {
      const res = [];
      const visite = (cur) => {
        for (const c of cur.children || []) {
          if (c.nodeType === 3) continue;
          if (matchSel(c, sel)) res.push(c);
          visite(c);
        }
      };
      visite(n);
      return res;
    },
  };
  return n;
}

function matchSel(node, sel) {
  return sel.split(',').some((part) => {
    const s = part.trim();
    if (!s) return false;
    if (s.startsWith('.')) return node.classList?.contains(s.slice(1));
    if (s.startsWith('#')) return node.getAttribute?.('id') === s.slice(1);
    return node.tagName === s.toUpperCase();
  });
}

const body = creerNoeud('body');
globalThis.window = {
  innerWidth: 1280,
  innerHeight: 800,
  location: { origin: 'http://127.0.0.1:8011', href: 'http://127.0.0.1:8011/' },
  addEventListener() {},
  removeEventListener() {},
  setInterval: () => 1,
  clearInterval() {},
  setTimeout: (...args) => setTimeout(...args),
  clearTimeout: (id) => clearTimeout(id),
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  cancelAnimationFrame: (id) => clearTimeout(id),
  matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
};
globalThis.document = {
  visibilityState: 'visible',
  body,
  documentElement: creerNoeud('html'),
  createElement: (t) => creerNoeud(t),
  createDocumentFragment: () => creerNoeud('fragment'),
  createElementNS: (_ns, t) => creerNoeud(t),
  createTextNode: (t) => ({ nodeType: 3, textContent: String(t), children: [] }),
  addEventListener() {},
  removeEventListener() {},
  getElementById(id) { return body.querySelector(`#${id}`); },
  querySelector(sel) {
    for (const s of sel.split(',').map((x) => x.trim())) {
      if (elementsDom.has(s)) return { sel: s };
    }
    return body.querySelector(sel);
  },
  querySelectorAll: (sel) => body.querySelectorAll(sel),
};
const memStorage = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItem: (k, v) => memStorage.set(k, String(v)),
  removeItem: (k) => memStorage.delete(k),
  clear: () => memStorage.clear(),
};
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { onLine: true, userAgent: 'NodeTest' },
});
globalThis.CSS = { escape: (s) => String(s) };
globalThis.HTMLElement = class {};

const attendre = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const texteComplet = (n) => {
  if (!n) return '';
  if (n.nodeType === 3) return n.textContent || '';
  return [n.textContent || '', ...(n.children || []).map(texteComplet)].join(' ').replace(/\s+/g, ' ').trim();
};

// Mock fetch configurable
let handlerFetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, data: {} }) });
globalThis.fetch = (url, init) => handlerFetch(String(url), init);

const { fusionnerArrets, interfaceOccupee } = await import('../public/assets/js/live-points.js');
const { SCREENS, setState } = await import('../public/assets/js/state.js');

// ---- B5 : fusionnerArrets ne retire PAS les arrêts absents si non explicitement dans retires ----
const tourBase = {
  id: 't-1',
  stops: [
    { id: 's-1', placeId: 'p-1', status: 'pending', order: 0, nom: 'Point 1', label: '10 Rue A' },
    { id: 's-2', placeId: 'p-2', status: 'pending', order: 1, nom: 'Point 2', label: '20 Rue B' },
    { id: 's-3', placeId: 'p-3', status: 'done', order: 2, nom: 'Point 3', label: '30 Rue C' },
  ],
};

const resVide = fusionnerArrets(tourBase, [], []);
check('B5. réponse serveur vide sans retraits explicites ne vide pas la tournée', resVide.stops.length === 3 && resVide.retires.length === 0, `stops=${resVide.stops.length}, retires=${resVide.retires.length}`);

const resRetrait = fusionnerArrets(tourBase, [
  { id: 's-1', lieu_id: 'p-1', statut: 'prevu', position: 0, lieu: { id: 'p-1', nom: 'Point 1', adresse: '10 Rue A' } },
], ['s-2', 's-3']);
check('B5. retrait explicite retire s-2 mais conserve s-3 (done)', resRetrait.stops.map((s) => s.id).join(',') === 's-1,s-3' && resRetrait.retires.length === 1, `ids=${resRetrait.stops.map((s) => s.id).join(',')}`);

// ---- B6 : interfaceOccupee utilise l'état réel (liveEdit / tourEdit / .lv-sheet / lv-feuille-ouverte) ----
check('B6. interfaceOccupee exportée', typeof interfaceOccupee === 'function');
if (typeof interfaceOccupee === 'function') {
  setState({ liveEdit: null, tourEdit: null });
  body.className = '';
  elementsDom.clear();
  check('B6. libre au repos', interfaceOccupee() === false);

  setState({ liveEdit: { order: ['s-1', 's-2'], initial: ['s-1', 's-2'] } });
  check('B6. occupée pendant Réorganiser (liveEdit)', interfaceOccupee() === true);
  setState({ liveEdit: null });

  body.classList.add('lv-feuille-ouverte');
  check('B6. occupée pendant feuille de livraison (lv-feuille-ouverte)', interfaceOccupee() === true);
  body.classList.remove('lv-feuille-ouverte');

  elementsDom.add('.lv-sheet');
  check('B6. occupée si .lv-sheet présente', interfaceOccupee() === true);
  elementsDom.clear();
}

// ---- Ajout à la bonne position dans fusionnerArrets ----
const resAjout = fusionnerArrets(tourBase, [
  { id: 's-1', lieu_id: 'p-1', statut: 'prevu', position: 0, lieu: { id: 'p-1', nom: 'Point 1', adresse: '10 Rue A' } },
  { id: 's-new', lieu_id: 'p-new', statut: 'prevu', position: 1, lieu: { id: 'p-new', nom: 'Point Nouveau', adresse: '15 Rue N' } },
  { id: 's-2', lieu_id: 'p-2', statut: 'prevu', position: 2, lieu: { id: 'p-2', nom: 'Point 2', adresse: '20 Rue B' } },
  { id: 's-3', lieu_id: 'p-3', statut: 'fait', position: 3, lieu: { id: 'p-3', nom: 'Point 3', adresse: '30 Rue C' } },
], []);
check('ajout d’un point à sa position (entre s-1 et s-2)', resAjout.stops.map((s) => s.id).join(',') === 's-1,s-new,s-2,s-3' && resAjout.ajoutes.length === 1, resAjout.stops.map((s) => s.id).join(','));

// ---- Point 9 : bouton « Annuler » présent et fonctionnel pour « jour », absent pour « toujours » ----
const { ouvrirDeplacementPoints } = await import('../public/assets/js/ui/deplacer-points.js');
const { clearIsland } = await import('../public/assets/js/ui/island.js');

const appelsDeplacer = [];
handlerFetch = async (url, init = {}) => {
  const b = init.body ? JSON.parse(init.body) : {};
  if (url.includes('places.list')) {
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          places: [{ id: 'p-1', nom: 'Magasin A', adresse: '1 Rue A', lat: 45.74, lng: 4.84, type: 'boutique' }],
        },
      }),
    };
  }
  if (url.includes('tourtypes.list')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { tourtypes: [{ id: 'tt-1', nom: 'Tournée 1', place_ids: ['p-1'] }] } }) };
  }
  if (url.includes('points.tournees_cibles')) {
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          tournees: [
            { affectation_id: 'aff-src', tournee_type_id: 'tt-1', nom: 'Tournée Source', chauffeur_nom: 'Karim', statut: 'prevue', ponctuelle: false, nb_points: 3, lieu_ids: ['p-1'] },
            { affectation_id: 'aff-dst', tournee_type_id: 'tt-2', nom: 'Tournée Cible', chauffeur_nom: 'Sami', statut: 'prevue', ponctuelle: false, nb_points: 2, lieu_ids: [] },
          ],
        },
      }),
    };
  }
  if (url.includes('points.deplacer')) {
    appelsDeplacer.push(b);
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { deplaces: b.lieu_ids, replanification: false } }) };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
};

// Cas 9a : portée « jour » -> bouton Annuler présent et fonctionnel
clearIsland();
body.replaceChildren();
appelsDeplacer.length = 0;
ouvrirDeplacementPoints({
  lieux: [{ id: 'p-1', nom: 'Magasin A' }],
  source: { affectation_id: 'aff-src', nom: 'Tournée Source', chauffeur_nom: 'Karim', statut: 'prevue', ponctuelle: false },
  date: '2026-12-22',
});
await attendre(60);
const btnCibleJour = body.querySelectorAll('button').find((b) => texteComplet(b).includes('Tournée Cible'));
btnCibleJour?.click();
await attendre(20);
const btnValiderJour = body.querySelector('.lg-panel__action');
btnValiderJour?.click();
await attendre(120);
const btnAnnulerJour = body.querySelectorAll('button').find((b) => texteComplet(b) === 'Annuler' && !b.className.includes('lg-panel'));
check('9. portée « jour » : bouton « Annuler » présent', Boolean(btnAnnulerJour), `btns=${JSON.stringify(body.querySelectorAll('button').map((b) => [texteComplet(b), b.className]))}`);
btnAnnulerJour?.click();
await attendre(80);
check('9. portée « jour » : clic sur « Annuler » renvoie le point vers la source',
  appelsDeplacer.length === 2
  && appelsDeplacer[0]?.portee === 'jour'
  && appelsDeplacer[1]?.source?.affectation_id === 'aff-dst'
  && appelsDeplacer[1]?.cible?.affectation_id === 'aff-src',
  JSON.stringify(appelsDeplacer));

// Cas 9b : portée « toujours » -> bouton Annuler ABSENT
clearIsland();
body.replaceChildren();
appelsDeplacer.length = 0;
ouvrirDeplacementPoints({
  lieux: [{ id: 'p-1', nom: 'Magasin A' }],
  source: { affectation_id: 'aff-src', nom: 'Tournée Source', chauffeur_nom: 'Karim', statut: 'prevue', ponctuelle: false },
  date: '2026-12-22',
});
await attendre(60);
const btnCibleTjs = body.querySelectorAll('button').find((b) => texteComplet(b).includes('Tournée Cible'));
btnCibleTjs?.click();
await attendre(20);
const btnToujours = body.querySelectorAll('button').find((b) => texteComplet(b) === 'Toutes les semaines');
btnToujours?.click();
await attendre(20);
const btnValiderTjs = body.querySelector('.lg-panel__action');
btnValiderTjs?.click();
await attendre(120);
const btnAnnulerTjs = body.querySelectorAll('button').find((b) => texteComplet(b) === 'Annuler' && !b.className.includes('lg-panel'));
check('9. portée « toujours » : bouton « Annuler » absent',
  appelsDeplacer.length === 1 && appelsDeplacer[0]?.portee === 'toujours' && !btnAnnulerTjs,
  `appels=${appelsDeplacer.length} btn=${Boolean(btnAnnulerTjs)}`);

// ---- Point 6 : fiche.js rafraîchit aussi l'Historique quand ouverte depuis l'écran Historique ----
const { ouvrirFicheLivraison } = await import('../public/assets/js/livraison/fiche.js');
const { initAuth } = await import('../public/assets/js/auth.js');
let historiqueListAppele = 0;
handlerFetch = async (url, init = {}) => {
  const b = init.body ? JSON.parse(init.body) : {};
  if (url.includes('auth.me')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { utilisateur: { id: 'u-adm', role: 'admin', nom: 'Admin' }, entreprise: { id: 'e-1', nom: 'Prime' }, csrf: 'c' } }) };
  }
  if (url.includes('livraison.fiche')) {
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          arret: { id: 'arr-1', position: 0, statut: 'echec' },
          point: { id: 'p-1', nom: 'Magasin A', adresse: '1 Rue A' },
          tournee: { id: 'tour-1', affectation_id: 'aff-src', nom: 'Tournée Source', chauffeur_nom: 'Karim', statut: 'terminee', date: '2026-12-22' },
          livraison: { id: 'liv-1', statut: 'echec' },
          protocole: { definition: { etapes: [] } },
          reponses: [],
          medias: [],
        },
      }),
    };
  }
  if (url.includes('points.tournees_cibles')) {
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          tournees: [
            { affectation_id: 'aff-dst', tournee_type_id: 'tt-2', nom: 'Tournée Cible', chauffeur_nom: 'Sami', statut: 'prevue', ponctuelle: false, nb_points: 1, lieu_ids: [] },
          ],
        },
      }),
    };
  }
  if (url.includes('points.deplacer')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { deplaces: b.lieu_ids, replanification: true } }) };
  }
  if (url.includes('historique.tournees')) {
    historiqueListAppele += 1;
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { lignes: [], compteurs: {} } }) };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
};
await initAuth();
clearIsland();
body.replaceChildren();
body.className = 'role-bureau';
const bureauRoot = creerNoeud('div');
bureauRoot.setAttribute('id', 'bureau-root');
body.append(bureauRoot);
setState({ screen: SCREENS.HISTORIQUE });
await ouvrirFicheLivraison({ arretId: 'arr-1' });
await attendre(60);
const btnDeplacerFiche = body.querySelectorAll('button').find((b) => texteComplet(b).includes('Déplacer'));
btnDeplacerFiche?.click();
await attendre(60);
const btnCibleFiche = body.querySelectorAll('button').find((b) => texteComplet(b).includes('Tournée Cible'));
btnCibleFiche?.click();
await attendre(20);
const btnValiderFiche = body.querySelector('.lg-panel__action');
btnValiderFiche?.click();
await attendre(100);
check('6. fiche ouverte depuis Historique : onFini rafraîchit aussi l’Historique',
  historiqueListAppele > 0,
  `historique.list appels=${historiqueListAppele}`);

// ---- Point 7 : tourtype.js laisse le panneau de date ouvert avec « Continuer » même si planifiée aujourd'hui ----
const { renderTourTypeDetail } = await import('../public/assets/js/screens/tourtype.js');
const datesDemandees = [];
handlerFetch = async (url, init = {}) => {
  const b = init.body ? JSON.parse(init.body) : {};
  if (url.includes('places.list')) {
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          places: [{ id: 'p-1', nom: 'Magasin A', adresse: '1 Rue A', lat: 45.74, lng: 4.84, type: 'boutique' }],
        },
      }),
    };
  }
  if (url.includes('tourtypes.list')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { tourtypes: [{ id: 'tt-1', nom: 'Tournée 1', place_ids: ['p-1'] }] } }) };
  }
  if (url.includes('points.tournees_cibles')) {
    datesDemandees.push(b.date);
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          tournees: [
            { affectation_id: `aff-${b.date}`, tournee_type_id: 'tt-1', nom: 'Tournée 1', chauffeur_nom: 'Karim', statut: 'prevue', ponctuelle: false, nb_points: 2, lieu_ids: ['p-1'] },
            { affectation_id: `aff-dst-${b.date}`, tournee_type_id: 'tt-2', nom: 'Tournée 2', chauffeur_nom: 'Sami', statut: 'prevue', ponctuelle: false, nb_points: 1, lieu_ids: [] },
          ],
        },
      }),
    };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
};
clearIsland();
body.replaceChildren();
body.className = 'bureau';
const rootTt = creerNoeud('div');
body.append(rootTt);
const stateTt = {
  screen: SCREENS.TOURTYPE,
  depot: { label: 'Dépôt', lat: 45.73, lng: 4.83 },
  settings: { departTime: '06:00', returnToDepot: true },
  tourTypeDetail: {
    id: 'tt-1',
    name: 'Tournée 1',
    placeIds: ['p-1'],
    places: [{ id: 'p-1', name: 'Magasin A', nom: 'Magasin A', label: '1 Rue A', secondary: '1 Rue A', address: '1 Rue A', adresse: '1 Rue A', lat: 45.74, lng: 4.84, type: 'boutique' }],
  },
};
setState(stateTt);
renderTourTypeDetail(rootTt, stateTt);
await attendre(40);
const btnMenuTt = rootTt.querySelectorAll('button').find((b) => (b.getAttribute('aria-label') || '').includes('Actions pour Magasin A'));
btnMenuTt?.click();
await attendre(30);
const btnDepTt = body.querySelectorAll('button').find((b) => texteComplet(b).includes('Déplacer'));
btnDepTt?.click();
await attendre(80);
const champDateTt = body.querySelector('.dp-date');
const btnContinuerTt = body.querySelectorAll('button').find((b) => texteComplet(b) === 'Continuer');
check('7. tourtype.js : panneau de date reste ouvert même si planifiée aujourd’hui + bouton « Continuer »',
  Boolean(champDateTt) && Boolean(btnContinuerTt),
  `btnDep=${Boolean(btnDepTt)} champDate=${Boolean(champDateTt)} btnContinuer=${Boolean(btnContinuerTt)} btns=${JSON.stringify(rootTt.querySelectorAll('button').map((b) => [b.getAttribute('aria-label'), texteComplet(b)]))}`);
if (champDateTt) {
  champDateTt.value = '2026-12-23';
  champDateTt.dispatchEvent({ type: 'change' });
  await attendre(60);
  check('7. tourtype.js : possibilité de choisir un autre jour d’origine avant de cliquer Continuer',
    datesDemandees.includes('2026-12-23'),
    `dates=${JSON.stringify(datesDemandees)}`);
}

// ---- Présence du câblage de déplacement dans chaque écran prévu (M1-M4, En direct, Historique, Répartition) ----
const ecransAttendus = [
  ['bureau.js', 'public/assets/js/screens/bureau.js', 'ajouterBoutonDeplacer'],
  ['planning.js', 'public/assets/js/screens/planning.js', 'ouvrirDeplacementPoints'],
  ['tourtype.js', 'public/assets/js/screens/tourtype.js', 'ouvrirDeplacementPoints'],
  ['historique.js', 'public/assets/js/screens/historique.js', 'ajouterBoutonDeplacer'],
  ['points.js', 'public/assets/js/screens/points.js', 'ouvrirDeplacementPoints'],
  ['fiche.js', 'public/assets/js/livraison/fiche.js', 'ouvrirDeplacementPoints'],
  ['repartition.js (drag&drop)', 'public/assets/js/screens/repartition.js', 'draggable'],
];
for (const [nom, chemin, motif] of ecransAttendus) {
  const contenu = readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
  check(`écran ${nom} contient ${motif}`, contenu.includes(motif));
}

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
