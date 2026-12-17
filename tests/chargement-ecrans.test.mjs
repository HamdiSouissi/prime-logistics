// Lot 1/4/5 (v1.5-perf) — chargement paresseux : au démarrage, aucun écran de bureau, ni ZXing, ni feuille de
// rôle n'est demandé ; le précache du service worker ne contient plus ZXing/qrcode ; les versions de ressources
// sont identiques (index.php / sw.js) ; chaque module d'écran se charge sans erreur à la demande.
// Mode sans compte (config-sans-db.php), serveur php -S sur le port 8032.
// Exécution : node tests/chargement-ecrans.test.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8032;
const URL_APP = `http://127.0.0.1:${PORT}/`;
let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) { failures += 1; console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`); return; }
  console.log(`OK ${label}`);
}

// ---------------------------------------------------------------- 1. Contrôles statiques.
const sw = readFileSync(resolve(RACINE, 'public/sw.js'), 'utf8');
const index = readFileSync(resolve(RACINE, 'public/index.php'), 'utf8');
const bloc = ((sw.match(/SHELL_ASSETS\s*=\s*\[([\s\S]*?)\];/) ?? [])[1] ?? '').replace(/\/\/.*$/gm, ''); // sans les commentaires
check('précache : ZXing absent', !/zxing/i.test(bloc));
check('précache : qrcode absent', !/qrcode/i.test(bloc));
check('précache : feuilles.js présent', bloc.includes('/assets/js/feuilles.js'));
const versionSw = (sw.match(/ASSET_VERSION\s*=\s*'([^']+)'/) ?? [])[1];
const versionPhp = (index.match(/\$assetVersion\s*=\s*'([^']+)'/) ?? [])[1];
check('version des ressources identique (sw.js / index.php)', Boolean(versionSw) && versionSw === versionPhp, `${versionSw} / ${versionPhp}`);
for (const feuille of ['menubar', 'ile-bureau', 'chauffeur-lg', 'livraison', 'statistiques']) {
  check(`index.php : ${feuille}.css n'est plus un <link> statique`, !new RegExp(`<link[^>]+${feuille}\\.css`).test(index));
}
check('index.php : liquid-glass.css reste dans la coquille', /<link[^>]+liquid-glass\.css/.test(index));

// Tous les modules d'écran existent et sont référencés par le registre paresseux d'app.js.
const app = readFileSync(resolve(RACINE, 'public/assets/js/app.js'), 'utf8');
const ecrans = readdirSync(resolve(RACINE, 'public/assets/js/screens')).filter((f) => f.endsWith('.js'));
const nonRegistres = ecrans.filter((f) => !app.includes(`screens/${f}`)
  && !['statistiques-graphiques.js', 'tournee-libre-points.js', 'bureau.js', 'points.js'].includes(f));
check('chaque écran est dans le registre d\'app.js (ou importé par un autre écran)', nonRegistres.length === 0, nonRegistres.join(', '));

// ---------------------------------------------------------------- 2. Navigateur.
const php = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', resolve(RACINE, 'public')], {
  cwd: RACINE, stdio: 'ignore', windowsHide: true,
  env: { ...process.env, PRIME_LOGISTICS_CONFIG: resolve(RACINE, 'tests/support/config-sans-db.php') },
});
const arreter = () => { try { if (process.platform === 'win32') spawn('taskkill', ['/pid', String(php.pid), '/T', '/F'], { stdio: 'ignore' }); else php.kill(); } catch { /* déjà arrêté */ } };
process.on('exit', arreter);
for (let i = 0; i < 80; i += 1) {
  try { const r = await fetch(URL_APP); if (r.ok) break; } catch { /* démarrage */ }
  await new Promise((r) => setTimeout(r, 250));
}

const navigateur = await chromium.launch();
try {
  const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await contexte.newPage();
  const demandes = [];
  const erreurs = [];
  page.on('request', (r) => demandes.push(new URL(r.url()).pathname));
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await page.route(/(basemaps\.cartocdn|tile\.openstreetmap|router\.project-osrm)/, (route) => route.abort());
  await page.goto(URL_APP, { waitUntil: 'load' });
  await page.waitForTimeout(3500); // laisse passer le préchargement au repos

  const vu = (motif) => demandes.some((p) => motif.test(p));
  check('démarrage : écran Planning non chargé', !vu(/screens\/planning\.js/));
  check('démarrage : écran Statistiques non chargé', !vu(/screens\/statistiques\.js/));
  check('démarrage : écran Équipe non chargé', !vu(/screens\/equipe\.js/));
  check('démarrage : ZXing non chargé', !vu(/zxing/i));
  check('démarrage : qrcode non chargé', !vu(/qrcode/i));
  check('démarrage : feuille bureau non chargée', !vu(/ile-bureau\.css|menubar\.css|statistiques\.css/));
  check('démarrage : écran d\'accueil chargé', vu(/screens\/home\.js/));
  check('démarrage : aucune erreur JavaScript', erreurs.length === 0, erreurs.join(' | '));

  // Chaque module d'écran s'importe seul, sans erreur (graphe de dépendances complet).
  const echecs = await page.evaluate(async (liste) => {
    const ko = [];
    for (const f of liste) {
      try { await import(`/assets/js/screens/${f}`); } catch (e) { ko.push(`${f}: ${e?.message ?? e}`); }
    }
    return ko;
  }, ecrans);
  check('les ' + ecrans.length + ' modules d\'écran s\'importent à la demande', echecs.length === 0, echecs.join(' | '));
  check('feuilles.js : exports attendus', await page.evaluate(async () => {
    const m = await import('/assets/js/feuilles.js');
    return typeof m.assurerFeuilles === 'function' && typeof m.feuillesDuRole === 'function';
  }));
  await contexte.close();
} finally {
  await navigateur.close();
  arreter();
}
console.log(`\n${checks} assertions, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
