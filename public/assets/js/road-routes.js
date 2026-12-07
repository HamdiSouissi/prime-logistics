// Tracés routiers partagés par toute l'application (carte chauffeur, tournées types, suivi).
// Cache mémoire + persistance IndexedDB (`prime-logistics-routes`, 30 jours, 3 000 tronçons max).
// Plus jamais de ligne droite pour un tronçon inconnu : il est omis jusqu'à réception du tracé.

import { apiRequest } from './api.js';
import { pointsOf } from './route-style.js';

const IDB_NAME = 'prime-logistics-routes';
const IDB_STORE = 'troncons';
const IDB_TTL_MS = 30 * 24 * 3600 * 1000; // 30 jours
const IDB_MAX_ENTRIES = 3000;

const troncons = new Map();      // clé « a>b » → [lat, lng][]
const enCours = new Set();       // suites en cours de demande
const faites = new Set();        // suites déjà demandées avec succès
const echecs = new Map();        // suite → { at, count }
const abonnes = new Set();
let notifPrevue = false;
let dbPromise = null;

function arrondi(pt) {
  return `${Number(pt[0]).toFixed(5)},${Number(pt[1]).toFixed(5)}`;
}

function cle(a, b) {
  return `${arrondi(a)}>${arrondi(b)}`;
}

function valide(pt) {
  return Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]));
}

function normaliserSuite(points) {
  const suite = [];
  for (const pt of Array.isArray(points) ? points : []) {
    if (!valide(pt)) continue;
    const dernier = suite[suite.length - 1];
    if (!dernier || arrondi(dernier) !== arrondi(pt)) suite.push([Number(pt[0]), Number(pt[1])]);
  }
  return suite;
}

function notifier() {
  if (notifPrevue) return;
  notifPrevue = true;
  const raf = globalThis.window?.requestAnimationFrame ?? ((cb) => globalThis.setTimeout(cb, 0));
  raf(() => {
    notifPrevue = false;
    for (const cb of abonnes) {
      try {
        cb();
      } catch {
        // un abonné en erreur n'empêche pas les autres
      }
    }
  });
}

function ouvrirDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = globalThis.indexedDB?.open(IDB_NAME, 1);
    if (!req) {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'cle' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function lireTousIdb() {
  try {
    const db = await ouvrirDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      let res = [];
      req.onsuccess = () => { res = Array.isArray(req.result) ? req.result : []; };
      tx.oncomplete = () => resolve(res);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    return [];
  }
}

async function ecrireLotIdb(entrees) {
  if (!entrees.length) return;
  try {
    const existants = await lireTousIdb();
    const maintenant = Date.now();
    const valides = new Map();
    for (const item of existants) {
      if (item && typeof item.cle === 'string' && Array.isArray(item.points)
        && Number(item.at) > 0 && maintenant - Number(item.at) <= IDB_TTL_MS) {
        valides.set(item.cle, item);
      }
    }
    for (const item of entrees) {
      valides.set(item.cle, item);
    }
    const aSupprimer = [];
    if (valides.size > IDB_MAX_ENTRIES) {
      const tries = [...valides.values()].sort((a, b) => Number(a.at) - Number(b.at));
      const surplus = tries.length - IDB_MAX_ENTRIES;
      for (let i = 0; i < surplus; i += 1) aSupprimer.push(tries[i].cle);
    }
    for (const item of existants) {
      if (item && typeof item.cle === 'string' && (!valides.has(item.cle) || aSupprimer.includes(item.cle))) {
        if (!aSupprimer.includes(item.cle)) aSupprimer.push(item.cle);
      }
    }

    const db = await ouvrirDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      for (const item of entrees) store.put(item);
      for (const key of aSupprimer) store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    // Stockage IndexedDB indisponible : le cache mémoire reste actif.
  }
}

/** Recharge le cache persistant vers la mémoire (utile au démarrage et dans les tests). */
export async function rechargerCacheRoutes({ resetMemory = false } = {}) {
  if (resetMemory) {
    troncons.clear();
    enCours.clear();
    faites.clear();
    echecs.clear();
    dbPromise = null;
  }
  const maintenant = Date.now();
  const rows = await lireTousIdb();
  let ajoutes = 0;
  for (const row of rows) {
    if (!row || typeof row.cle !== 'string' || !Array.isArray(row.points) || row.points.length < 2) continue;
    if (maintenant - Number(row.at || 0) > IDB_TTL_MS) continue;
    if (!troncons.has(row.cle)) {
      troncons.set(row.cle, row.points);
      ajoutes += 1;
    }
  }
  if (ajoutes > 0) notifier();
  return ajoutes;
}

if (globalThis.indexedDB) {
  void rechargerCacheRoutes();
}

/** Appelé quand de nouveaux tracés arrivent (pour redessiner la carte). */
export function surTracesRoutiers(cb) {
  abonnes.add(cb);
  return () => abonnes.delete(cb);
}

/** Tracé routier connu entre deux points [lat, lng], sinon null. */
export function tronconRoutier(a, b) {
  if (!valide(a) || !valide(b)) return null;
  return troncons.get(cle(a, b)) ?? null;
}

/**
 * Mémorise les tracés routiers présents dans une réponse `optimize` (jamais le domicile).
 */
export function memoriserTraces(plan, stops = [], depot = null) {
  const legs = Array.isArray(plan?.legs) ? plan.legs : [];
  if (legs.length === 0) return;

  const byId = new Map();
  for (const s of Array.isArray(stops) ? stops : []) {
    const lat = Number(s?.lat);
    const lng = Number(s?.lng ?? s?.lon);
    if (s?.id !== undefined && Number.isFinite(lat) && Number.isFinite(lng)) {
      byId.set(String(s.id), [lat, lng]);
    }
  }
  const depotLat = Number(depot?.lat);
  const depotLng = Number(depot?.lng ?? depot?.lon);
  const depotPt = Number.isFinite(depotLat) && Number.isFinite(depotLng) ? [depotLat, depotLng] : null;

  const lot = [];
  const at = Date.now();
  for (const leg of legs) {
    if (!leg || leg.approximate) continue;
    const pts = pointsOf(leg.geometry);
    if (pts.length < 2) continue;
    const fromPt = leg.from === 'depot' || leg.from == null ? depotPt : byId.get(String(leg.from));
    const toPt = leg.to === 'depot' || leg.to == null ? depotPt : byId.get(String(leg.to));
    const a = fromPt ?? pts[0];
    const b = toPt ?? pts[pts.length - 1];
    const key = cle(a, b);
    troncons.set(key, pts);
    lot.push({ cle: key, points: pts, at });
  }
  if (lot.length > 0) void ecrireLotIdb(lot);
}

/**
 * État de chargement des tracés pour une suite de points : 'pret' | 'chargement' | 'indisponible'.
 */
export function statutTraces(points) {
  const suite = normaliserSuite(points);
  if (suite.length < 2) return 'pret';
  let manque = false;
  for (let i = 0; i < suite.length - 1; i += 1) {
    if (!troncons.has(cle(suite[i], suite[i + 1]))) {
      manque = true;
      break;
    }
  }
  if (!manque) return 'pret';
  const cleSuite = suite.map(arrondi).join('|');
  const infoEchec = echecs.get(cleSuite);
  if (infoEchec && infoEchec.count >= 2 && !enCours.has(cleSuite)) return 'indisponible';
  return 'chargement';
}

export function reessayerTraces(points) {
  const suite = normaliserSuite(points);
  if (suite.length < 2) return;
  const cleSuite = suite.map(arrondi).join('|');
  echecs.delete(cleSuite);
  faites.delete(cleSuite);
  demanderTracesRoutiers(suite, { force: true });
}

/**
 * Demande (une seule fois) le tracé routier de chaque tronçon d'une suite de points [lat, lng].
 */
export function demanderTracesRoutiers(points, { force = false } = {}) {
  const suite = normaliserSuite(points);
  if (suite.length < 2) return;
  let manque = false;
  for (let i = 0; i < suite.length - 1; i += 1) {
    if (!troncons.has(cle(suite[i], suite[i + 1]))) {
      manque = true;
      break;
    }
  }
  if (!manque) return;
  const cleSuite = suite.map(arrondi).join('|');
  if (enCours.has(cleSuite) || (!force && faites.has(cleSuite))) return;
  const infoEchec = echecs.get(cleSuite);
  if (!force && infoEchec && infoEchec.count >= 2 && Date.now() - infoEchec.at < 120000) return;
  enCours.add(cleSuite);

  // Morceaux de 40 points au plus (limite du serveur), qui se chevauchent d'un point.
  const morceaux = [];
  for (let debut = 0; debut < suite.length - 1; debut += 39) {
    morceaux.push(suite.slice(debut, Math.min(suite.length, debut + 40)));
  }
  const nouveaux = [];
  const now = Date.now();
  void Promise.all(morceaux.map(async (morceau) => {
    const data = await apiRequest('route.legs', { points: morceau.map(([lat, lng]) => ({ lat, lng })) });
    const legs = Array.isArray(data?.legs) ? data.legs : [];
    legs.forEach((leg, i) => {
      const pts = pointsOf(leg?.geometry);
      if (pts.length >= 2 && morceau[i + 1]) {
        const key = cle(morceau[i], morceau[i + 1]);
        troncons.set(key, pts);
        nouveaux.push({ cle: key, points: pts, at: now });
      }
    });
  })).then(() => {
    echecs.delete(cleSuite);
    faites.add(cleSuite);
    if (nouveaux.length > 0) void ecrireLotIdb(nouveaux);
    notifier();
  }).catch(() => {
    const precedent = echecs.get(cleSuite)?.count ?? 0;
    echecs.set(cleSuite, { at: Date.now(), count: precedent + 1 });
    notifier();
  }).finally(() => {
    enCours.delete(cleSuite);
  });
}

/**
 * Renvoie la liste des polylignes continues connues sur les routes (les tronçons
 * inconnus sont omis, sans jamais créer de diagonale entre deux morceaux disjoints).
 */
export function tronconsRoutiers(points) {
  const suite = normaliserSuite(points);
  if (suite.length < 2) return [];
  demanderTracesRoutiers(suite);
  const polylignes = [];
  let courante = [];

  for (let i = 0; i < suite.length - 1; i += 1) {
    const seg = tronconRoutier(suite[i], suite[i + 1]);
    if (!seg || seg.length < 2) {
      if (courante.length >= 2) polylignes.push(courante);
      courante = [];
      continue;
    }
    for (const pt of seg) {
      const last = courante[courante.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) courante.push(pt);
    }
  }
  if (courante.length >= 2) polylignes.push(courante);
  return polylignes;
}

/**
 * Chemin routier complet pour une suite de points : uniquement si tous les tronçons
 * sont connus sur les routes ; sinon [] (jamais de ligne droite).
 */
export function cheminRoutier(points) {
  const suite = normaliserSuite(points);
  if (suite.length < 2) return [];
  demanderTracesRoutiers(suite);
  const out = [];
  for (let i = 0; i < suite.length - 1; i += 1) {
    const seg = tronconRoutier(suite[i], suite[i + 1]);
    if (!seg || seg.length < 2) return [];
    for (const pt of seg) {
      const last = out[out.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
    }
  }
  return out;
}
