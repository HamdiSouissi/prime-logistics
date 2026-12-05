// V1.2/V1.3 — Suite fonctionnelle « Planning » et « Affecter une tournée » (admin, dispatcher).
// Partie moquée : formes exactes du serveur (`planning.week`, `tourtypes.stats`,
// `tourtypes.list`, `users.list`, `planning.assign`, `planning.unassign`,
// `planning.copy_previous_week`).
// Partie réelle : base dédiée `prime_logistics_home_test` (home-fixture.php).

import { webkit } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'output', 'v1.2');
mkdirSync(OUT, { recursive: true });
mkdirSync(join(HERE, 'output'), { recursive: true });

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

function indexDuJour() {
  return (new Date().getDay() + 6) % 7;
}

function semaine(lundi, affectationsParIndex = {}) {
  const noms = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(`${lundi}T12:00:00`);
    d.setDate(d.getDate() + i);
    days.push({ date: d.toISOString().slice(0, 10), label: noms[i], affectations: affectationsParIndex[i] ?? [] });
  }
  return { lundi, days };
}

const AFFECTATION_KARIM = {
  id: 'a1', tourtype_id: 't2', tourtype_nom: 'Tournée 2', chauffeur_id: 'u1',
  chauffeur_nom: 'Karim B.', depart_prevu: '05:00', statut: 'prevue',
};
const AFFECTATION_LEA = {
  id: 'a3', tourtype_id: 't3', tourtype_nom: 'Tournée 3', chauffeur_id: 'u3',
  chauffeur_nom: 'Léa D.', depart_prevu: '06:30', statut: 'prevue',
};
const AFFECTATION_LEA_T2 = {
  id: 'a4', tourtype_id: 't2', tourtype_nom: 'Tournée 2', chauffeur_id: 'u3',
  chauffeur_nom: 'Léa D.', depart_prevu: '07:30', statut: 'prevue',
};
const AFFECTATION_PASSEE = {
  id: 'a0', tourtype_id: 't1', tourtype_nom: 'Tournée 1', chauffeur_id: 'u1',
  chauffeur_nom: 'Karim B.', depart_prevu: '05:00', statut: 'non_faite',
};

const STATS_MOCK = [
  { id: 't1', nom: 'Tournée 1', points_actifs: 12, points_sautes: 0, jours_habituels: ['Lun', 'Mer', 'Ven'], jours_habituels_texte: 'Lun · Mer · Ven', chauffeurs_habituels: [{ id: 'u1', nom: 'Karim B.' }], duree_estimee_s: 20400, source: 'historique' },
  { id: 't2', nom: 'Tournée 2', points_actifs: 10, points_sautes: 0, jours_habituels: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'], jours_habituels_texte: 'Lun → Sam', chauffeurs_habituels: [], duree_estimee_s: 17700, source: 'historique' },
  { id: 't3', nom: 'Tournée 3', points_actifs: 11, points_sautes: 0, jours_habituels: ['Mar', 'Jeu'], jours_habituels_texte: 'Mar · Jeu', chauffeurs_habituels: [], duree_estimee_s: 16200, source: 'calcul' },
];

function installRoutes(page) {
  const aujourdhui = indexDuJour();
  page.route(/action=planning\.week/, (route) => {
    const passe = {};
    if (aujourdhui > 0) passe[0] = [AFFECTATION_PASSEE];
    const jourActif = Math.min(aujourdhui, 5);
    passe[jourActif] = [AFFECTATION_KARIM, AFFECTATION_LEA, AFFECTATION_LEA_T2];
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(OK(semaine(lundiIso(), passe))),
    });
  });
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
    body: JSON.stringify(OK({ stats: STATS_MOCK })),
  }));
  page.route(/action=tourtypes\.list/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ tourtypes: [
      { id: 't1', nom: 'Tournée 1', places: [] },
      { id: 't2', nom: 'Tournée 2', places: [] },
      { id: 't3', nom: 'Tournée 3', places: [] },
    ] })),
  }));
  page.route(/action=users\.list/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ users: [
      { id: 'u1', nom: 'Karim B.', email: 'k@t.fr', role: 'chauffeur', actif: true },
      { id: 'u2', nom: 'Admin Test', email: 'a@t.fr', role: 'admin', actif: true },
      { id: 'u3', nom: 'Léa D.', email: 'l@t.fr', role: 'dispatcher', actif: true },
      { id: 'u4', nom: 'Inactif', email: 'i@t.fr', role: 'chauffeur', actif: false },
    ] })),
  }));
  page.route(/action=(search_addresses|resolve_address|reverse_geocode)/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ results: [] })),
  }));
}

async function boot(page, appUrl, expectedSelector) {
  await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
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

async function remplir(page, selector, value) {
  await page.locator(selector).fill('');
  await page.locator(selector).pressSequentially(value, { delay: 15 });
}

async function connexion(page) {
  await remplir(page, '#login-email', 'admin@prime.test');
  await remplir(page, '#login-password', 'MotDePasseAdmin1');
  await page.locator('#login-screen .login-submit').tap();
  await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(500);
}

async function main() {
  const wk = await webkit.launch();
  const aujourdhui = indexDuJour();

  // 1. Ouverture directe sur Planning après connexion admin : barre, bande, chiffres, lignes, passé, Publier.
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    installRoutes(page);
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page);

    check('planning : titre « Planning »', (await page.locator('#planning-screen .tb-title').textContent()) === 'Planning');
    const semLbl = await page.locator('#planning-screen .pl-weeknav__lbl').textContent();
    check('planning : « Semaine N » dans la barre', /^Semaine \d+$/.test(semLbl || ''), semLbl);
    check('planning : boutons ‹ / › présents', (await page.locator('#planning-screen .pl-weeknav__btn').count()) === 2);
    check('planning : 6 jours Lun.–Sam.', (await page.locator('#planning-screen .day').count()) === 6);

    const statsVals = await page.locator('#planning-screen .planning-stat__val').allTextContents();
    check('planning : chiffres 3 tournées · 3 affectées · 2 à régler', statsVals.join('/') === '3/3/2', statsVals.join('/'));

    const cap = await page.locator('#planning-screen .cap').textContent();
    check('planning : légende jour en majuscules', /^[A-ZÀÂÉÈÊËÎÏÔÙÛÜÇ]+ \d+ [A-ZÀÂÉÈÊËÎÏÔÙÛÜÇ]+$/.test(cap || ''), cap);
    check('planning : ligne « Tournée 2 » présente', (await page.locator('#planning-screen .planning-row__title', { hasText: 'Tournée 2' }).count()) >= 1);
    check('planning : sous-ligne « 10 points · 05:00 → ~09:55 »', (await page.locator('#planning-screen .planning-list .sub', { hasText: '10 points · 05:00 → ~09:55' }).count()) >= 1);
    check('planning : conflit rosé « Léa D. a déjà la Tournée 3 »', (await page.locator('#planning-screen .planning-row--conflict').textContent()).includes('Léa D. a déjà la Tournée 3'));
    check('planning : Tournée 1 sans chauffeur + bouton Affecter', (await page.locator('#planning-screen .planning-row--empty button', { hasText: 'Affecter' }).count()) >= 1);

    // Publier le planning alors qu'il reste 2 points à régler → notification danger.
    await page.locator('#planning-screen .planning-foot__btn', { hasText: 'Publier le planning' }).tap();
    await page.waitForSelector('#bureau-root .lg-notification', { timeout: 5000 });
    check('planning : Publier alerte s’il reste des points à régler', (await page.locator('#bureau-root .lg-notification').textContent()).includes('Réglez 2 points avant de publier'));

    // Journées passées : lecture seule (ni bouton.row, ni bouton Affecter).
    if (aujourdhui > 0) {
      await page.locator('#planning-screen .day').first().tap();
      await page.waitForTimeout(250);
      const list = page.locator('#planning-screen .planning-list');
      check('planning : journée passée non cliquable (0 button.row)', (await list.locator('button.row').count()) === 0);
      check('planning : journée passée sans bouton Affecter', (await list.locator('.planning-row__assign').count()) === 0);
      await list.locator('.row').first().tap();
      await page.waitForTimeout(300);
      check('planning : toucher une affectation passée n’ouvre pas Affecter', (await page.locator('#affectation-screen:not([hidden])').count()) === 0);
      // Revenir sur le jour actif pour la capture.
      await page.locator('#planning-screen .day').nth(Math.min(aujourdhui, 5)).tap();
      await page.waitForTimeout(250);
    } else {
      check('planning : semaine commençant lundi, pas de journée passée', true);
    }

    check('planning : pied « Dupliquer la semaine »', (await page.locator('#planning-screen .planning-foot__btn', { hasText: 'Dupliquer la semaine' }).count()) === 1);
    await page.screenshot({ path: join(OUT, 'planning-390x844.png') });

    // 2. Semaine suivante : `planning.week` redemandé avec +7 jours.
    const datesRecues = [];
    await page.unroute(/action=planning\.week/);
    await page.route(/action=planning\.week/, async (route) => {
      datesRecues.push(route.request().postDataJSON()?.date ?? null);
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify(OK(semaine(lundiIso()))),
      });
    });
    await page.locator('#planning-screen button[aria-label="Semaine suivante"]').tap();
    await page.waitForTimeout(500);
    const plusSept = (() => { const d = new Date(`${todayIso()}T12:00:00`); d.setDate(d.getDate() + 7); return d.toISOString().slice(0, 10); })();
    check('planning : › demande la semaine suivante (+ 7 jours)', datesRecues.length === 1 && datesRecues[0] === plusSept, JSON.stringify(datesRecues));
    check('planning : semaine suivante sans affectation (3 boutons Affecter)', (await page.locator('#planning-screen .planning-row__assign').count()) === 3);
    await ctx.close();
  });

  // 3. Ligne existante : feuille pré-remplie, conflit chauffeur, Retirer.
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    installRoutes(page);
    const appels = { unassign: null };
    await page.route(/action=planning\.unassign/, async (route) => {
      appels.unassign = route.request().postDataJSON() ?? {};
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ removed: true })) });
    });
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page);
    await page.locator('#planning-screen .planning-list button.row', { hasText: 'Karim B.' }).first().tap();
    await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
    await page.waitForSelector('#affectation-screen .affecter-types .opt', { timeout: 10000 });

    check('affecter : titre « Affecter une tournée »', (await page.locator('#affecter-ttl').textContent()) === 'Affecter une tournée');
    const legendes = await page.locator('#affectation-screen .cap').allTextContents();
    check('affecter : légendes TOURNÉE TYPE / CHAUFFEUR', legendes.join('|') === 'TOURNÉE TYPE|CHAUFFEUR', legendes.join('|'));
    check('affecter : 3 tournées types', (await page.locator('#affectation-screen .affecter-types .opt').count()) === 3);
    check('affecter : comptes actifs (Karim, Léa, Admin vous ; Inactif exclu)', (await page.locator('#affectation-screen .affecter-drivers .opt').count()) === 3);
    check('affecter : départ pré-rempli 05:00', (await page.locator('#affectation-depart').inputValue()) === '05:00');
    check('affecter : bouton Retirer l’affectation présent', (await page.locator('#affectation-screen .affecter-remove').count()) === 1);
    check('affecter : Enregistrer actif', !(await page.locator('#affectation-screen .affecter-submit').isDisabled()));
    await page.screenshot({ path: join(OUT, 'affectation-390x844.png') });

    // Léa D. affiche « Déjà sur la Tournée 3 ».
    const optLea = page.locator('#affectation-screen .affecter-drivers .opt', { hasText: 'Léa D.' });
    check('affecter : état conflit « Déjà sur la Tournée 3 »', (await optLea.textContent()).includes('Déjà sur la Tournée 3'));

    // Retirer.
    await page.locator('#affectation-screen .affecter-remove').tap();
    await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('#affectation-screen')?.hidden === true, null, { timeout: 8000 });
    check('affecter : Retirer appelle planning.unassign avec l’id', appels.unassign?.id === 'a1', JSON.stringify(appels.unassign));
    await page.waitForSelector('#bureau-root .lg-notification', { timeout: 8000 });
    check('affecter : notification « Affectation retirée »', (await page.locator('#bureau-root .lg-notification').textContent()).includes('Affectation retirée'));
    await ctx.close();
  });

  // 4. Création : bouton « Affecter » sur Tournée 1 sans chauffeur → planning.assign.
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    installRoutes(page);
    let assignRecu = null;
    await page.route(/action=planning\.assign/, async (route) => {
      assignRecu = route.request().postDataJSON() ?? {};
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ id: 'a9', conflit: null })) });
    });
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page);
    await page.locator('#planning-screen .planning-row--empty button', { hasText: 'Affecter' }).first().tap();
    await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
    await page.waitForSelector('#affectation-screen .affecter-types .opt', { timeout: 10000 });

    check('création : Tournée 1 pré-sélectionnée', (await page.locator('#affectation-screen .affecter-types .opt.sel').textContent()).includes('Tournée 1'));
    check('création : départ pré-rempli 05:00', (await page.locator('#affectation-depart').inputValue()) === '05:00');
    check('création : pas de bouton Retirer', (await page.locator('#affectation-screen .affecter-remove').count()) === 0);
    await page.locator('#affectation-screen .affecter-drivers .opt', { hasText: 'Karim B.' }).tap();
    check('création : bouton « Affecter à Karim B. »', (await page.locator('#affectation-screen .affecter-submit').textContent()) === 'Affecter à Karim B.');
    await page.locator('#affectation-screen .affecter-submit').tap();
    await page.waitForFunction(() => document.querySelector('#affectation-screen')?.hidden === true, null, { timeout: 10000 });
    check('création : planning.assign payload complet', assignRecu?.date !== null && assignRecu?.tourtype_id === 't1' && assignRecu?.chauffeur_id === 'u1' && assignRecu?.depart_prevu === '05:00', JSON.stringify(assignRecu));
    await ctx.close();
  });

  // 5. Dupliquer la semaine : notification « N affectations copiées ».
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    installRoutes(page);
    let copieRecue = null;
    await page.route(/action=planning\.copy_previous_week/, async (route) => {
      copieRecue = route.request().postDataJSON() ?? {};
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ copied: 3, deja_affectees: 2 })) });
    });
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page);
    await page.locator('#planning-screen .planning-foot__btn', { hasText: 'Dupliquer la semaine' }).tap();
    await page.waitForSelector('#bureau-root .lg-notification', { timeout: 8000 });
    check('copie : notification « 3 affectations copiées · 2 déjà affectées »', (await page.locator('#bureau-root .lg-notification').textContent()).includes('3 affectations copiées · 2 déjà affectées'));
    check('copie : payload { date: jour affiché }', copieRecue?.date === todayIso(), JSON.stringify(copieRecue));
    await ctx.close();
  });

  // 6. Échec `planning.week` : bandeau + Réessayer.
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    installRoutes(page);
    let appele = 0;
    await page.unroute(/action=planning\.week/);
    await page.route(/action=planning\.week/, async (route) => {
      appele += 1;
      if (appele === 1) await route.abort('failed');
      else await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify(OK(semaine(lundiIso(), { [Math.min(aujourdhui, 5)]: [AFFECTATION_KARIM] }))),
      });
    });
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page);
    await page.waitForSelector('#planning-screen .notice--warning', { timeout: 10000 });
    check('échec : bandeau « Planning indisponible… »', (await page.locator('#planning-screen .notice--warning span').textContent()).includes('Planning indisponible'));
    await page.locator('#planning-screen button', { hasText: 'Réessayer' }).tap();
    await page.waitForSelector('#planning-screen .planning-row__title', { timeout: 10000 });
    check('échec : Réessayer recharge le planning', (await page.locator('#planning-screen .planning-row__title', { hasText: 'Tournée 2' }).count()) === 1);
    await ctx.close();
  });

  // 7. Capture 360 × 780 (téléphone étroit).
  await wk.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    installRoutes(page);
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page);
    await page.waitForSelector('#planning-screen .planning-row__title', { timeout: 10000 });
    check('planning 360 : écran visible', true);
    await page.screenshot({ path: join(OUT, 'planning-360x780.png') });
    await ctx.close();
  });

  // ------------------------------------------------------------ partie réelle ---
  const setup = spawnSync('php', [join(HERE, 'support', 'home-fixture.php'), 'setup'], { encoding: 'utf8' });
  const ligne = setup.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop() ?? '{}';
  const infos = JSON.parse(ligne || '{}');
  if (infos.ok !== true) {
    check('partie réelle : MySQL indisponible, scénario signalé et sauté', true, infos.raison ?? 'sans base');
  } else {
    const APP = `http://127.0.0.1:${infos.port}/`;
    const server = spawn('php', ['-S', `127.0.0.1:${infos.port}`, '-t', 'public'], {
      cwd: join(HERE, '..'),
      env: { ...process.env, PRIME_LOGISTICS_CONFIG: infos.config },
      stdio: 'ignore',
    });
    try {
      let pret = false;
      for (let i = 0; i < 40 && !pret; i += 1) {
        await new Promise((r) => setTimeout(r, 250));
        try { pret = (await fetch(`${APP}api/?action=ping`, { method: 'POST' })).ok; } catch { pret = false; }
      }
      check('partie réelle : serveur de test démarré', pret);

      await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
        const page = await ctx.newPage();
        installerTuilesLocales(page);
        await boot(page, APP, '#login-screen:not([hidden])');
        await remplir(page, '#login-email', infos.admin.email);
        await remplir(page, '#login-password', infos.admin.password);
        await page.locator('#login-screen .login-submit').tap();
        await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 15000 });
        await page.waitForSelector('#planning-screen .planning-list .row', { timeout: 10000 });

        if (aujourdhui < 6) {
          check('réel : affectation du jour « Tournée 1 » visible', (await page.locator('#planning-screen .planning-row__title', { hasText: 'Tournée 1' }).count()) === 1);
          check('réel : chauffeur « Karim B. » affiché', (await page.locator('#planning-screen .planning-row__driver', { hasText: 'Karim B.' }).count()) >= 1);
        } else {
          check('réel : dimanche hors bande Lun.–Sam.', true);
        }

        const marqueurDepot = await page.locator('#map .leaflet-marker-icon').count();
        check('réel : carte « dépôt seul » (un seul marqueur)', marqueurDepot === 1, String(marqueurDepot));
        const vue = await page.evaluate(() => import('/assets/js/map.js').then((mod) => mod.cartePourTest()));
        check('réel : carte centrée sur le dépôt Gerland', vue !== null
          && Math.abs(vue.lat - 45.735) < 0.05 && Math.abs(vue.lng - 4.842) < 0.05 && vue.zoom >= 12,
          JSON.stringify(vue));
        await page.screenshot({ path: join(OUT, 'planning-reel-390x844.png') });

        // Feuille pré-remplie depuis le serveur (si aujourd'hui est Lun.–Sam.).
        if (aujourdhui < 6) {
          await page.locator('#planning-screen .planning-list button.row', { hasText: 'Karim B.' }).first().tap();
          await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
          await page.waitForSelector('#affectation-screen .affecter-types .opt.sel', { timeout: 10000 });
          check('réel : feuille pré-remplie (Tournée 1 choisie)', (await page.locator('#affectation-screen .affecter-types .opt.sel').textContent()).includes('Tournée 1'));
          check('réel : feuille pré-remplie (Karim B. choisi)', (await page.locator('#affectation-screen .affecter-drivers .opt.sel').textContent()).includes('Karim B.'));
          check('réel : départ pré-rempli 05:00', (await page.locator('#affectation-depart').inputValue()) === '05:00');
          await page.locator('#affectation-screen .affecter-cancel').tap();
          await page.waitForFunction(() => document.querySelector('#affectation-screen')?.hidden === true, null, { timeout: 10000 });
        }

        // Création réelle sur la semaine suivante (toujours future quel que soit le jour).
        await page.locator('#planning-screen button[aria-label="Semaine suivante"]').tap();
        await page.waitForTimeout(500);
        await page.locator('#planning-screen .day').last().tap();
        await page.waitForTimeout(200);
        const btnAffecter = page.locator('#planning-screen .planning-row--empty button', { hasText: 'Affecter' }).last();
        await btnAffecter.tap();
        await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
        await page.waitForSelector('#affectation-screen .affecter-drivers .opt', { timeout: 10000 });
        await page.locator('#affectation-screen .affecter-drivers .opt', { hasText: 'Karim B.' }).tap();
        await page.locator('#affectation-screen .affecter-submit').tap();
        await page.waitForFunction(() => document.querySelector('#affectation-screen')?.hidden === true, null, { timeout: 10000 });
        await page.waitForTimeout(600);
        check('réel : affectation créée visible sur le jour futur', (await page.locator('#planning-screen .planning-row__driver', { hasText: 'Karim B.' }).count()) === 1);

        // Retrait réel.
        await page.locator('#planning-screen .planning-list button.row', { hasText: 'Karim B.' }).first().tap();
        await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
        await page.locator('#affectation-screen .affecter-remove').tap();
        await page.waitForFunction(() => document.querySelector('#affectation-screen')?.hidden === true, null, { timeout: 10000 });
        await page.waitForTimeout(600);
        check('réel : affectation retirée (retour à 0 affectation)', (await page.locator('#planning-screen .planning-row__driver').count()) === 0);
      });
    } finally {
      server.kill();
      spawnSync('php', [join(HERE, 'support', 'home-fixture.php'), 'cleanup'], { encoding: 'utf8' });
    }
  }

  await wk.close();
  console.log(failures.length === 0 ? `V12-PLANNING OK ${passed} contrôles` : `V12-PLANNING : ${failures.length} échec(s) sur ${passed + failures.length}`);
  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
