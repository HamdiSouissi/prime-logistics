// Tracés routiers partagés par toute l'application (carte chauffeur, tournées types, suivi).
// Quand un plan n'a pas de géométrie réelle, on demande au serveur le trajet sur les routes
// (action `route.legs`, OSRM, sans quota TomTom) au lieu de relier les points en diagonale.
// Cache en mémoire par tronçon (extrémités arrondies à 1 m environ) ; le serveur garde 7 jours.

import { apiRequest } from './api.js';
import { pointsOf } from './route-style.js';

const troncons = new Map();      // clé « a>b » → [lat, lng][]
const enCours = new Set();       // suites en cours de demande
const faites = new Set();        // suites déjà demandées avec succès
const echecs = new Map();        // suite → instant de l'échec (nouvel essai après 2 min)
const abonnes = new Set();
let notifPrevue = false;

function arrondi(pt) {
  return `${Number(pt[0]).toFixed(5)},${Number(pt[1]).toFixed(5)}`;
}

function cle(a, b) {
  return `${arrondi(a)}>${arrondi(b)}`;
}

function valide(pt) {
  return Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]));
}

function notifier() {
  if (notifPrevue) return;
  notifPrevue = true;
  window.requestAnimationFrame(() => {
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
 * Demande (une seule fois) le tracé routier de chaque tronçon d'une suite de points [lat, lng].
 * Sans effet si tout est connu, déjà demandé, ou en échec depuis moins de 2 minutes.
 */
export function demanderTracesRoutiers(points) {
  const suite = [];
  for (const pt of Array.isArray(points) ? points : []) {
    if (!valide(pt)) continue;
    const dernier = suite[suite.length - 1];
    if (!dernier || arrondi(dernier) !== arrondi(pt)) suite.push([Number(pt[0]), Number(pt[1])]);
  }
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
  if (enCours.has(cleSuite) || faites.has(cleSuite)) return;
  const echec = echecs.get(cleSuite);
  if (echec && Date.now() - echec < 120000) return;
  enCours.add(cleSuite);

  // Morceaux de 40 points au plus (limite du serveur), qui se chevauchent d'un point.
  const morceaux = [];
  for (let debut = 0; debut < suite.length - 1; debut += 39) {
    morceaux.push(suite.slice(debut, Math.min(suite.length, debut + 40)));
  }
  void Promise.all(morceaux.map(async (morceau) => {
    const data = await apiRequest('route.legs', { points: morceau.map(([lat, lng]) => ({ lat, lng })) });
    const legs = Array.isArray(data?.legs) ? data.legs : [];
    legs.forEach((leg, i) => {
      const pts = pointsOf(leg?.geometry);
      if (pts.length >= 2 && morceau[i + 1]) troncons.set(cle(morceau[i], morceau[i + 1]), pts);
    });
  })).then(() => {
    echecs.delete(cleSuite);
    faites.add(cleSuite);
    notifier();
  }).catch(() => {
    echecs.set(cleSuite, Date.now());
  }).finally(() => {
    enCours.delete(cleSuite);
  });
}

/**
 * Chemin routier complet pour une suite de points : tronçons connus sur les routes,
 * ligne droite en attendant pour les autres (et demande lancée en arrière-plan).
 */
export function cheminRoutier(points) {
  const suite = (Array.isArray(points) ? points : []).filter(valide);
  if (suite.length < 2) return suite;
  demanderTracesRoutiers(suite);
  const out = [];
  for (let i = 0; i < suite.length - 1; i += 1) {
    const seg = tronconRoutier(suite[i], suite[i + 1]) ?? [suite[i], suite[i + 1]];
    for (const pt of seg) {
      const last = out[out.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
    }
  }
  return out;
}
