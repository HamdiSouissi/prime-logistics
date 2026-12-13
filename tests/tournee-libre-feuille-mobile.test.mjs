// Correctif « Tournée libre » — vérification de la feuille mobile (admin/dispatcher).
// Contrôles : Dock masqué tant que la feuille est ouverte, pied figé au-dessus de la
// nav du bas, seule la liste des points défile, défilement vers le nouveau point,
// fermeture par la pastille rouge, et absence de régression sur ordinateur.
// Lancement : PRIME_APP_URL=http://127.0.0.1:8011/ PRIME_LOGISTICS_CONFIG=<absolu>/tests/support/config-sans-db.php node tests/tournee-libre-feuille-mobile.test.mjs

import { webkit } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import './support/app-server.mjs';
import { installerTuilesLocales } from './support/tiles.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'output', 'tournee-libre-mobile');
mkdirSync(OUT, { recursive: true });

const APP_URL = process.env.PRIME_APP_URL || 'http://127.0.0.1:8011/';

let passed = 0;
const failures = [];
function check(nom, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`OK ${nom}`);
  } else {
    failures.push(nom);
    console.log(`ECHEC ${nom}${detail ? ` — ${detail}` : ''}`);
  }
}

const OK = (data) => ({ ok: true, data });
const ERR = (code, message, status = 400) => ({ ok: false, error: { code, message }, __status: status });

const ADMIN = { id: 'u2', nom: 'Admin Test', email: 'admin@prime.test', role: 'admin', doitChangerMdp: false };

function lundiIso() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function semaine(lundi) {
  const noms = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(`${lundi}T12:00:00`);
    d.setDate(d.getDate() + i);
    days.push({ date: d.toISOString().slice(0, 10), label: noms[i], affectations: [] });
  }
  return { lundi, days };
}

const PLACES = Array.from({ length: 20 }, (_, i) => ({
  id: `p${i + 1}`,
  nom: `Magasin ${i + 1}`,
  adresse: `${i + 1} rue de la République, Lyon`,
  type: 'magasin',
  lat: 45.75 + i * 0.002,
  lng: 4.83 + i * 0.002,
}));

const CHAUFFEURS = [
  { id: 'u1', nom: 'Karim B.', initiales: 'KB', deja_affecte: false, affectations: [] },
  { id: 'u3', nom: 'Léa D.', initiales: 'LD', deja_affecte: false, affectations: [] },
];

function installRoutes(page) {
  page.route(/action=planning\.week/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK(semaine(lundiIso()))),
  }));
  page.route(/action=auth\.me/, (route) => route.fulfill({
    status: 401, contentType: 'application/json',
    body: JSON.stringify(ERR('UNAUTHENTICATED', 'Session absente.', 401)),
  }));
  page.route(/action=auth\.login/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({
      utilisateur: ADMIN,
      entreprise: { id: 'e1', nom: 'Prime Test', reglages: { depotLabel: 'Gennevilliers', depotLat: 48.9, depotLng: 2.29, heureDepartHabituelle: '05:00' } },
      csrf: 'jeton',
    })),
  }));
  page.route(/action=tours\.today/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ today: todayIso(), tours: [] })),
  }));
  page.route(/action=tourtypes\.stats/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ stats: [] })),
  }));
  page.route(/action=tourtypes\.list/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ tourtypes: [] })),
  }));
  page.route(/action=users\.list/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ users: [
      { id: 'u1', nom: 'Karim B.', email: 'k@t.fr', role: 'chauffeur', actif: true },
      { id: 'u2', nom: 'Admin Test', email: 'a@t.fr', role: 'admin', actif: true },
      { id: 'u3', nom: 'Léa D.', email: 'l@t.fr', role: 'dispatcher', actif: true },
    ] })),
  }));
  page.route(/action=places\.list/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ places: PLACES })),
  }));
  page.route(/action=repartition\.disponibles/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ chauffeurs: CHAUFFEURS })),
  }));
  page.route(/action=(search_addresses|resolve_address|reverse_geocode)/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ results: [] })),
  }));
}

async function boot(page, expectedSelector) {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const l = document.querySelector('#app-loader');
    return !l || l.hidden || l.classList.contains('is-exiting');
  }, null, { timeout: 45000 });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const l = document.querySelector('#app-loader');
    return !l || l.hidden;
  }, null, { timeout: 45000 });
  await page.waitForSelector(expectedSelector, { timeout: 15000 });
  await page.waitForTimeout(300);
}

async function connexion(page) {
  await page.locator('#login-email').fill('admin@prime.test');
  await page.locator('#login-password').fill('MotDePasseAdmin1');
  await page.locator('#login-screen .login-submit').tap();
  await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 15000 });
  await page.locator('#lg-dock .di[data-cle="planning"]').tap();
  await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(500);
}

/** Ouvre la mini-fenêtre et coche les `nb` premières cases non cochées, puis valide. */
async function ajouterPoints(page, nb) {
  await page.locator('#tourneelibre-screen .tl-foot .tl-add-points-btn').tap();
  await page.waitForSelector('#tourneelibre-points-win', { timeout: 15000 });
  await page.waitForTimeout(350);
  const cases = page.locator('#tourneelibre-points-win input.tl-cb');
  const total = await cases.count();
  let coches = 0;
  for (let i = 0; i < total && coches < nb; i += 1) {
    const cb = cases.nth(i);
    if (await cb.isChecked()) continue;
    await cb.check();
    coches += 1;
  }
  await page.locator('#tourneelibre-points-win .tl-pts-valider').tap();
  await page.waitForSelector('#tourneelibre-points-win', { state: 'detached', timeout: 15000 });
  await page.waitForTimeout(450);
}

/** Mesures géométriques de la feuille ouverte. */
async function mesuresFeuille(page) {
  return page.evaluate(() => {
    const win = document.getElementById('tourneelibre-screen');
    const r = win.getBoundingClientRect();
    const foot = win.querySelector('.tl-foot').getBoundingClientRect();
    const entete = win.querySelector('.tl-entete').getBoundingClientRect();
    const body = win.querySelector('.tl-body');
    const add = win.querySelector('.tl-foot .tl-add-points-btn').getBoundingClientRect();
    const submit = win.querySelector('.tl-submit-btn').getBoundingClientRect();
    const dock = document.getElementById('lg-dock');
    const dockStyle = dock ? getComputedStyle(dock) : null;
    const auCentre = (el) => {
      const b = el.getBoundingClientRect();
      const cible = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return Boolean(cible && (cible === el || el.contains(cible)));
    };
    return {
      winH: Math.round(r.height),
      vh: window.innerHeight,
      footTop: Math.round(foot.top),
      footBottom: Math.round(foot.bottom),
      enteteTop: Math.round(entete.top),
      bodyScrollH: body.scrollHeight,
      bodyClientH: body.clientHeight,
      addBottom: Math.round(add.bottom),
      submitBottom: Math.round(submit.bottom),
      dockDisplay: dockStyle?.display ?? 'absent',
      addCliquable: auCentre(win.querySelector('.tl-foot .tl-add-points-btn')),
      submitCliquable: auCentre(win.querySelector('.tl-submit-btn')),
    };
  });
}

async function testMobile(wk, label, largeur, hauteur, capture) {
  const ctx = await wk.newContext({
    viewport: { width: largeur, height: hauteur },
    hasTouch: true,
    serviceWorkers: 'block',
    isMobile: false,
  });
  const page = await ctx.newPage();
  installerTuilesLocales(page);
  installRoutes(page);
  await boot(page, '#login-screen:not([hidden])');
  await connexion(page);

  await page.locator('button[aria-label="Créer une tournée libre"]').tap();
  await page.waitForSelector('#tourneelibre-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(500);

  // 0 point : pied et bouton d'ajout visibles, Dock masqué.
  let m = await mesuresFeuille(page);
  check(`${label} — Dock masqué (0 point)`, m.dockDisplay === 'none', m.dockDisplay);
  check(`${label} — feuille ≈ 85 % de l'écran`, Math.abs(m.winH - m.vh * 0.85) <= 4, `${m.winH} px vs ${Math.round(m.vh * 0.85)} px`);
  check(`${label} — pied dans le viewport`, m.footBottom <= m.vh + 1 && m.footTop >= 0, `bas ${m.footBottom} / ${m.vh}`);
  check(`${label} — « Ajouter des points » visible`, m.addBottom <= m.vh + 1, `bas ${m.addBottom}`);
  check(`${label} — « Affecter » visible`, m.submitBottom <= m.vh + 1, `bas ${m.submitBottom}`);
  check(`${label} — « Ajouter des points » cliquable`, m.addCliquable);
  check(`${label} — « Affecter » cliquable`, m.submitCliquable);

  // 3 points.
  await ajouterPoints(page, 3);
  let lignes = await page.locator('#tourneelibre-screen .tl-point-row').count();
  check(`${label} — 3 points ajoutés`, lignes === 3, String(lignes));
  const DernierVisible = await page.evaluate(() => {
    const rows = document.querySelectorAll('#tourneelibre-screen .tl-point-row');
    const derniere = rows[rows.length - 1];
    const r = derniere.getBoundingClientRect();
    const b = document.querySelector('#tourneelibre-screen .tl-body').getBoundingClientRect();
    return r.bottom <= b.bottom + 2 && r.top >= b.top - 2;
  });
  check(`${label} — défilement vers le nouveau point`, DernierVisible);

  // 15 points.
  await ajouterPoints(page, 12);
  lignes = await page.locator('#tourneelibre-screen .tl-point-row').count();
  check(`${label} — 15 points ajoutés`, lignes === 15, String(lignes));

  m = await mesuresFeuille(page);
  check(`${label} — liste scrollable (15 points)`, m.bodyScrollH > m.bodyClientH, `${m.bodyScrollH} > ${m.bodyClientH}`);
  check(`${label} — pied toujours dans le viewport`, m.footBottom <= m.vh + 1, `bas ${m.footBottom}`);
  check(`${label} — « Ajouter des points » toujours visible`, m.addBottom <= m.vh + 1, `bas ${m.addBottom}`);
  check(`${label} — « Affecter » toujours visible`, m.submitBottom <= m.vh + 1, `bas ${m.submitBottom}`);
  check(`${label} — « Ajouter des points » cliquable (15 points)`, m.addCliquable);

  // En-tête et pied figés pendant le défilement de la liste.
  const figes = await page.evaluate(() => {
    const win = document.getElementById('tourneelibre-screen');
    const body = win.querySelector('.tl-body');
    const enteteAvant = win.querySelector('.tl-entete').getBoundingClientRect().top;
    const footAvant = win.querySelector('.tl-foot').getBoundingClientRect().top;
    body.scrollTop = body.scrollHeight;
    const enteteApres = win.querySelector('.tl-entete').getBoundingClientRect().top;
    const footApres = win.querySelector('.tl-foot').getBoundingClientRect().top;
    const rows = win.querySelectorAll('.tl-point-row');
    const derniere = rows[rows.length - 1].getBoundingClientRect();
    const b = body.getBoundingClientRect();
    return {
      enteteFixe: Math.abs(enteteAvant - enteteApres) < 1,
      footFixe: Math.abs(footAvant - footApres) < 1,
      derniereVisible: derniere.bottom <= b.bottom + 2,
    };
  });
  check(`${label} — en-tête figé au défilement`, figes.enteteFixe);
  check(`${label} — pied figé au défilement`, figes.footFixe);
  check(`${label} — dernier point atteint en bas de liste`, figes.derniereVisible);

  if (capture) {
    await page.screenshot({ path: join(OUT, `${label}-15-points.png`) });
  }

  // Fermeture par la pastille rouge : retour au Planning, Dock réaffiché.
  await page.locator('#tourneelibre-screen .lg-tl__b--fermer').tap();
  await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(400);
  const dockApres = await page.evaluate(() => getComputedStyle(document.getElementById('lg-dock')).display);
  check(`${label} — Dock réapparaît après fermeture`, dockApres !== 'none', dockApres);

  await ctx.close();
}

async function testOrdinateur(wk) {
  const ctx = await wk.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  installerTuilesLocales(page);
  installRoutes(page);
  await boot(page, '#login-screen:not([hidden])');
  await connexion(page);

  await page.locator('button[aria-label="Créer une tournée libre"]').tap();
  await page.waitForSelector('#tourneelibre-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(500);

  await ajouterPoints(page, 3);

  const m = await page.evaluate(() => {
    const win = document.getElementById('tourneelibre-screen');
    const r = win.getBoundingClientRect();
    const foot = win.querySelector('.tl-foot').getBoundingClientRect();
    const dock = document.getElementById('lg-dock').getBoundingClientRect();
    const body = win.querySelector('.tl-body');
    return {
      winBottom: Math.round(r.bottom),
      footBottom: Math.round(foot.bottom),
      dockTop: Math.round(dock.top),
      dockDisplay: getComputedStyle(document.getElementById('lg-dock')).display,
      bodyScrollH: body.scrollHeight,
      bodyClientH: body.clientHeight,
    };
  });
  check('Ordinateur — Dock visible', m.dockDisplay !== 'none', m.dockDisplay);
  check('Ordinateur — pied au-dessus du Dock', m.footBottom <= m.dockTop + 1, `pied ${m.footBottom} / dock ${m.dockTop}`);
  check('Ordinateur — fenêtre au-dessus du Dock', m.winBottom <= m.dockTop + 1, `fenêtre ${m.winBottom} / dock ${m.dockTop}`);

  await ctx.close();
}

async function main() {
  const wk = await webkit.launch();
  try {
    await testMobile(wk, 'iPhoneSE-375x667', 375, 667, true);
    await testMobile(wk, 'iPhone14-390x844', 390, 844, true);
    await testMobile(wk, 'Android-412x915', 412, 915, true);
    await testOrdinateur(wk);
  } finally {
    await wk.close();
  }
  console.log(`\n${passed} OK, ${failures.length} échec(s)`);
  if (failures.length > 0) {
    console.log(failures.map((f) => ` - ${f}`).join('\n'));
    process.exitCode = 1;
  }
}

await main();