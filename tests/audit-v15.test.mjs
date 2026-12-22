// Audit v1.5 (18/12/2026) — tests JS 12 à 15 : dates locales, exports CSV du navigateur,
// versions du service worker, cohérence des actions qui écrivent (serveur ↔ api.js).
// Aucun serveur ni base : lecture des fichiers sources uniquement.
process.env.TZ = 'Europe/Paris';

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (chemin) => readFileSync(join(RACINE, chemin), 'utf8');
const { dateLocaleIso } = await import('../public/assets/js/ui/format.js');

/** Exécute dateLocaleIso avec une horloge simulée. */
function aLaDate(isoAvecFuseau, decalage = 0) {
  mock.timers.enable({ apis: ['Date'], now: new Date(isoAvecFuseau).getTime() });
  try {
    return dateLocaleIso(decalage);
  } finally {
    mock.timers.reset();
  }
}

// 12 — dates locales
test('12 · dateLocaleIso : le jour local, pas le jour UTC, entre minuit et 1 h', () => {
  assert.equal(aLaDate('2026-12-19T00:30:00+01:00'), '2026-12-19');
  assert.equal(aLaDate('2026-12-19T00:30:00+01:00', 1), '2026-12-20');
  assert.equal(aLaDate('2026-12-19T00:30:00+01:00', -1), '2026-12-18');
  assert.equal(aLaDate('2026-12-19T23:59:00+01:00'), '2026-12-19');
});

test('12 · dateLocaleIso : changements d’heure (29/03 et 25/10/2026)', () => {
  // Été : 23 h de journée le 29/03 ; hiver : 25 h le 25/10.
  assert.equal(aLaDate('2026-03-29T00:30:00+01:00', 1), '2026-03-30');
  assert.equal(aLaDate('2026-03-28T23:30:00+01:00', 1), '2026-03-29');
  assert.equal(aLaDate('2026-10-25T00:30:00+02:00', 1), '2026-10-26');
  assert.equal(aLaDate('2026-10-25T23:30:00+01:00', 1), '2026-10-26');
  assert.equal(aLaDate('2026-10-24T23:30:00+02:00', 1), '2026-10-25');
});

test('12 · plus aucun toISOString().slice(0, 10) dans le code client', () => {
  const fichiers = ['menubar.js', 'planning-actions.js', 'push.js', 'backup.js', 'history-actions.js',
    'livraison/fiche.js', 'screens/affectation.js', 'screens/importreview.js', 'screens/tourtype.js'];
  for (const f of fichiers) {
    const source = lire(`public/assets/js/${f}`);
    assert.doesNotMatch(source, /toISOString\(\)\.slice\(0,\s*10\)/, f);
  }
});

// 13 — exports CSV
function extraireFonction(source, debut, fin) {
  const i = source.indexOf(debut);
  assert.ok(i >= 0, `introuvable : ${debut}`);
  const j = source.indexOf(fin, i);
  assert.ok(j > i, `fin introuvable après : ${debut}`);
  return source.slice(i, j + fin.length);
}

const celluleStats = new Function(
  `${extraireFonction(lire('public/assets/js/screens/statistiques.js'), 'const cellule = (v) => {', '\n  };')} return cellule;`,
)();
const celluleHisto = new Function(
  `${extraireFonction(lire('public/assets/js/screens/historique.js'), 'function cellule(valeur) {', '\n}')} return cellule;`,
)();

test('13 · CSV Statistiques : textes intacts, virgule pour les nombres, formules neutralisées', () => {
  assert.equal(celluleStats('Carrefour City St. Ouen'), 'Carrefour City St. Ouen');
  assert.equal(celluleStats('Durée 12.5 min. Ajoutez 1.5 chauffeur'), 'Durée 12.5 min. Ajoutez 1.5 chauffeur');
  assert.equal(celluleStats(12.5), '12,5');
  assert.equal(celluleStats(-3.2), '-3,2');
  assert.equal(celluleStats(42), '42');
  assert.equal(celluleStats(null), '');
  assert.equal(celluleStats('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  for (const t of ['+33 6 00', '-1', '@SOMME(A1)', '\tx']) {
    assert.ok(celluleStats(t).replace(/^"/, '').startsWith("'"), t);
  }
  assert.equal(celluleStats('a;b'), '"a;b"');
});

test('13 · CSV Historique : mêmes règles', () => {
  assert.equal(celluleHisto('Carrefour City St. Ouen'), 'Carrefour City St. Ouen');
  assert.equal(celluleHisto(-5), '-5');
  assert.equal(celluleHisto('En retard de 12 min'), 'En retard de 12 min');
  assert.equal(celluleHisto('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(celluleHisto('+33 6 00'), "'+33 6 00");
  assert.equal(celluleHisto(undefined), '');
  assert.equal(celluleHisto('note\nsuite'), '"note\nsuite"');
});

// 14 — versions du service worker et de la coquille
test('14 · VERSION === prime-<ASSET_VERSION> et $assetVersion === ASSET_VERSION', () => {
  const sw = lire('public/sw.js');
  const asset = sw.match(/const ASSET_VERSION = '(v\d+)'/)?.[1];
  // VERSION doit être calculée, et déclarée après ASSET_VERSION.
  const calculee = sw.match(/^const VERSION = `prime-\$\{ASSET_VERSION\}`;/m);
  const shell = lire('public/index.php').match(/\$assetVersion = '([^']+)'/)?.[1];
  assert.ok(asset && shell, 'versions introuvables');
  assert.ok(calculee, 'VERSION doit valoir `prime-${ASSET_VERSION}`');
  assert.ok(calculee.index > sw.indexOf('const ASSET_VERSION'), 'VERSION déclarée avant ASSET_VERSION');
  assert.equal(shell, asset);
});

// 15 — actions qui écrivent
test('15 · toute action de Roles::ECRITURE est dans WRITE_ACTIONS (api.js)', () => {
  const roles = lire('src/Security/Roles.php');
  const blocServeur = roles.match(/public const ECRITURE = \[([\s\S]*?)\];/)?.[1];
  assert.ok(blocServeur, 'Roles::ECRITURE introuvable');
  const serveur = [...blocServeur.replace(/\/\/.*$/gm, '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const blocClient = lire('public/assets/js/api.js').match(/const WRITE_ACTIONS = new Set\(\[([\s\S]*?)\]\)/)?.[1];
  assert.ok(blocClient, 'WRITE_ACTIONS introuvable');
  const client = new Set([...blocClient.matchAll(/'([^']+)'/g)].map((m) => m[1]));
  assert.ok(serveur.length > 40, 'liste serveur anormalement courte');
  const manquantes = serveur.filter((a) => !client.has(a));
  assert.deepEqual(manquantes, [], `absentes de WRITE_ACTIONS : ${manquantes.join(', ')}`);
});
