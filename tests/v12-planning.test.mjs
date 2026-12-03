// V1.2 M4c : écran « Planning » (dispatcher, admin) et feuille « Affectation ».
// Partie moquée : formes exactes du serveur (`planning.week`, `tourtypes.list`,
// `users.list`, `planning.assign`, `planning.unassign`, `planning.copy_previous_week`).
// Partie réelle : base dédiée `prime_logistics_home_test` (home-fixture.php),
// jamais `config/config.php` ; scénario de bout en bout contre l'API réelle.

import { webkit } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'docs', 'preuves', 'v1.2');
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

/** Lundi de la semaine courante (AAAA-MM-JJ). */
function lundiIso() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/** Index du jour dans la semaine (0 = lundi). */
function indexDuJour() {
  return (new Date().getDay() + 6) % 7;
}

/** Grille de 7 jours pour la semaine du lundi donné. */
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
// Jour passé (lundi de la semaine, si le test ne tombe pas un lundi) : jamais
// modifiable — statut « non_faite », pas de « + Affecter », pas de feuille.
const AFFECTATION_PASSEE = {
  id: 'a0', tourtype_id: 't1', tourtype_nom: 'Tournée 1', chauffeur_id: 'u1',
  chauffeur_nom: 'Karim B.', depart_prevu: '05:00', statut: 'non_faite',
};

function installRoutes(page) {
  const aujourdhui = indexDuJour();
  page.route(/action=planning\.week/, (route) => {
    const passe = {};
    if (aujourdhui > 0) passe[0] = [AFFECTATION_PASSEE];
    passe[aujourdhui] = [AFFECTATION_KARIM, AFFECTATION_LEA, AFFECTATION_LEA_T2];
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
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loader = document.querySelector('#app-loader');
    return !loader || loader.hidden || loader.classList.contains('is-exiting');
  }, null, { timeout: 45000 });
  await page.waitForSelector(expectedSelector, { timeout: 15000 });
  await page.waitForTimeout(500);
}

async function remplir(page, selector, value) {
  await page.locator(selector).fill('');
  await page.locator(selector).pressSequentially(value, { delay: 20 });
}

async function connexion(page) {
  await remplir(page, '#login-email', 'admin@prime.test');
  await remplir(page, '#login-password', 'MotDePasseAdmin1');
  await page.locator('#login-screen .auth-submit').tap();
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(600);
}

/** Masque la capsule d'installation uniquement pour la capture (décision Hamdi). */
async function capture(page, path) {
  await page.addStyleTag({ content: '#island-root { visibility: hidden !important; }' });
  await page.waitForTimeout(120);
  await page.screenshot({ path });
}

async function main() {
  const wk = await webkit.launch();
  const aujourdhui = indexDuJour();

  // 1. Ouverture depuis la barre à 4 boutons : en-tête, navigation, jours, lignes.
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    installRoutes(page);
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page);
    check('planning : bouton barre présent', (await page.locator('button[aria-label="Planning de la semaine"]').count()) === 1);
    await page.locator('button[aria-label="Planning de la semaine"]').tap();
    await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });
    check('planning : titre « Planning »', (await page.locator('#planning-screen .pl-title').textContent()) === 'Planning');
    check('planning : sous-titre « Semaine du … »', (await page.locator('#planning-screen .pl-subtitle').first().textContent()).startsWith('Semaine du '));
    check('planning : capsule « Ma tournée »', (await page.locator('#planning-screen .planning-back').textContent()) === 'Ma tournée');
    check('planning : carte dépôt seul', (await page.locator('#planning-screen .planning-depot__label').textContent()) === 'Dépôt Gennevilliers');
    check('planning : navigation ‹ Préc. / Suiv. ›', (await page.locator('#planning-screen .planning-nav__pill').count()) === 2);
    const libelle = await page.locator('#planning-screen .planning-nav__label').textContent();
    check('planning : libellé « lundi – dimanche »', /^[^–]+ – [^–]+$/.test(libelle), libelle);
    check('planning : 7 légendes de jour', (await page.locator('#planning-screen .planning-day-legend').count()) === 7);
    const legendeAujourdhui = await page.locator('#planning-screen .planning-day-legend', { hasText: "AUJOURD'HUI ·" }).count();
    check("planning : légende « AUJOURD'HUI · … » pour le jour même", legendeAujourdhui === 1);
    check('planning : ligne « Tournée 2 » présente', (await page.locator('#planning-screen .planning-row__title', { hasText: 'Tournée 2' }).count()) >= 1);
    check('planning : sous-ligne « Karim B. · départ 05:00 »', (await page.locator('#planning-screen .planning-row__sub', { hasText: 'Karim B. · départ 05:00' }).count()) >= 1);
    // Trois affectations modifiables ce jour-là (Karim T2, Léa T3, Léa T2).
    check('planning : étiquettes « Prévue » (3 affectations du jour)', (await page.locator('#planning-screen .planning-badge--prevue').count()) === 3);
    // Les journées passées n'ont pas de « + Affecter » (lecture seule).
    const joursPasses = indexDuJour();
    check('planning : « + Affecter » seulement sur les jours à venir', (await page.locator('#planning-screen .planning-row--add').count()) === 7 - joursPasses,
      `${await page.locator('#planning-screen .planning-row--add').count()} pour 7 - ${joursPasses}`);
    if (joursPasses > 0) {
      const groupePasse = page.locator('#planning-screen .planning-group').first();
      check('planning : étiquette « Non faite » sur la journée passée', (await groupePasse.locator('.planning-badge--nonfaite').count()) === 1);
      check('planning : ligne passée non cliquable (pas un bouton)', (await groupePasse.locator('button.planning-row').count()) === 0);
      await groupePasse.locator('.planning-row').first().tap();
      await page.waitForTimeout(500);
      check('planning : toucher une affectation passée n’ouvre pas la feuille', (await page.locator('#affectation-screen:not([hidden])').count()) === 0);
    } else {
      check('planning : semaine commençant aujourd’hui, pas de journée passée affichée', true);
    }
    check('planning : pied « Copier la semaine précédente »', (await page.locator('#planning-screen .planning-foot__copy').textContent()) === 'Copier la semaine précédente');
    await capture(page, join(OUT, 'planning-390x844.png'));

    // 2. Semaine suivante : `planning.week` redemandé avec une date + 7 jours.
    const datesRecues = [];
    await page.unroute(/action=planning\.week/);
    await page.route(/action=planning\.week/, async (route) => {
      datesRecues.push(route.request().postDataJSON()?.date ?? null);
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify(OK(semaine(lundiIso()))),
      });
    });
    await page.locator('#planning-screen .planning-nav__pill', { hasText: 'Suiv. ›' }).tap();
    await page.waitForTimeout(600);
    // Le planning s'ouvre sur aujourd'hui ; « Suiv. › » doit demander la
    // même date + 7 jours (le serveur en déduit le lundi).
    const plusSept = (() => { const d = new Date(`${todayIso()}T12:00:00`); d.setDate(d.getDate() + 7); return d.toISOString().slice(0, 10); })();
    check('planning : Suiv. › demande la semaine suivante (+ 7 jours)', datesRecues.length === 1 && datesRecues[0] === plusSept, JSON.stringify(datesRecues));
    check('planning : semaine suivante sans affectation', (await page.locator('#planning-screen .planning-row__title').count()) === 0);
    await ctx.close();
  });

  // 3. Ligne existante : feuille pré-remplie, conflit, Retirer.
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    installRoutes(page);
    const appels = { unassign: null, weekApresRetrait: 0 };
    await page.route(/action=planning\.unassign/, async (route) => {
      appels.unassign = route.request().postDataJSON() ?? {};
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ removed: true })) });
    });
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page);
    await page.locator('button[aria-label="Planning de la semaine"]').tap();
    await page.waitForSelector('#planning-screen:not([hidden])');
    await page.waitForTimeout(400);
    // Groupe du jour : première ligne = Tournée 2 de Karim (a1).
    // Recette M4d : les journées passées sans affectation n'ont plus de groupe ;
    // dans ce mock, seule la journée passée 0 porte « AFFECTATION_PASSEE ».
    const indexGroupeJour = aujourdhui > 0 ? 1 : 0;
    const groupeJour = page.locator('#planning-screen .planning-group').nth(indexGroupeJour);
    await groupeJour.locator('.planning-row').first().tap();
    await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
    await page.waitForTimeout(600);
    check('feuille : titre « Affectation »', (await page.locator('#affectation-screen .pl-title').textContent()) === 'Affectation');
    const legendes = await page.locator('#affectation-screen .pl-section__title').allTextContents();
    check('feuille : légendes TOURNÉE TYPE / CHAUFFEUR / DÉPART', legendes.join('|') === 'TOURNÉE TYPE|CHAUFFEUR|DÉPART', legendes.join('|'));
    check('feuille : puces tournées types (3)', (await page.locator('#affectation-screen .pl-chips').first().locator('.pl-chip').count()) === 3);
    const comptePuces = await page.locator('#affectation-screen .pl-chip').count();
    // 3 tournées types + 2 comptes actifs chauffeur/dispatcher (admin exclu, inactif exclu).
    check('feuille : 3 puces tournées types + 2 comptes actifs', comptePuces === 5, String(comptePuces));
    check('feuille : départ pré-rempli 05:00', (await page.locator('#affectation-depart').inputValue()) === '05:00');
    check('feuille : bouton Retirer présent (affectation existante)', (await page.locator('#affectation-screen .affectation-foot__remove').count()) === 1);
    check('feuille : Enregistrer actif (pré-rempli)', !(await page.locator('#affectation-screen .affectation-foot__save').isDisabled()));
    // « Tournée 2 » est aussi affectée à Léa ce jour-là (a4) : bandeau informatif.
    await page.waitForSelector('#affectation-screen .affectation-conflit', { timeout: 5000 });
    const bandeauxInitiaux = await page.locator('#affectation-screen .affectation-conflit span').allTextContents();
    check('feuille : bandeau « Tournée 2 est déjà affectée à Léa D. ce jour-là. »', bandeauxInitiaux.includes('Tournée 2 est déjà affectée à Léa D. ce jour-là.'), bandeauxInitiaux.join(' | '));
    await capture(page, join(OUT, 'affectation-390x844.png'));

    // Changer le chauffeur pour Léa : elle a déjà « Tournée 3 » ce jour-là →
    // bandeau de remplacement (l'enregistrement reste possible).
    await page.locator('#affectation-screen .pl-chip', { hasText: 'Léa D.' }).tap();
    await page.waitForTimeout(400);
    const bandeaux = await page.locator('#affectation-screen .affectation-conflit span').allTextContents();
    check('feuille : bandeau « Léa D. a déjà Tournée 3 ce jour-là. Enregistrer la remplacera. »', bandeaux.includes('Léa D. a déjà Tournée 3 ce jour-là. Enregistrer la remplacera.'), bandeaux.join(' | '));

    // Retirer : `planning.unassign` avec l'id, notification, retour au planning.
    await page.locator('#affectation-screen .affectation-foot__remove').tap();
    await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });
    check('feuille : Retirer appelle planning.unassign avec l’id', appels.unassign?.id === 'a1', JSON.stringify(appels.unassign));
    await page.waitForFunction(() => document.querySelector('#island-root')?.textContent.includes('Affectation retirée'), null, { timeout: 8000 });
    check('feuille : notification « Affectation retirée »', (await page.locator('#island-root').textContent()).includes('Affectation retirée'));
    await ctx.close();
  });

  // 4. Création : « + Affecter » → feuille vide, Enregistrer → planning.assign.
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
    await page.locator('button[aria-label="Planning de la semaine"]').tap();
    await page.waitForSelector('#planning-screen:not([hidden])');
    await page.waitForTimeout(400);
    // Un jour sans affectation (dernier de la liste : dimanche).
    await page.locator('#planning-screen .planning-row--add').last().tap();
    await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
    await page.waitForTimeout(500);
    check("création : départ pré-rempli avec l'heure habituelle", (await page.locator('#affectation-depart').inputValue()) === '05:00');
    check('création : pas de bouton Retirer', (await page.locator('#affectation-screen .affectation-foot__remove').count()) === 0);
    check('création : Enregistrer désactivé sans sélection', await page.locator('#affectation-screen .affectation-foot__save').isDisabled());
    await page.locator('#affectation-screen .pl-chip', { hasText: 'Tournée 1' }).tap();
    check('création : encore désactivé sans chauffeur', await page.locator('#affectation-screen .affectation-foot__save').isDisabled());
    await page.locator('#affectation-screen .pl-chip', { hasText: 'Karim B.' }).tap();
    check('création : Enregistrer actif après sélection', !(await page.locator('#affectation-screen .affectation-foot__save').isDisabled()));
    await page.locator('#affectation-screen .affectation-foot__save').tap();
    await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });
    check('création : planning.assign payload complet', assignRecu?.date !== null && assignRecu?.tourtype_id === 't1' && assignRecu?.chauffeur_id === 'u1' && assignRecu?.depart_prevu === '05:00', JSON.stringify(assignRecu));
    await ctx.close();
  });

  // 5. Copier la semaine précédente : notification « N affectations copiées ».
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
    await page.locator('button[aria-label="Planning de la semaine"]').tap();
    await page.waitForSelector('#planning-screen:not([hidden])');
    await page.waitForTimeout(400);
    await page.locator('#planning-screen .planning-foot__copy').tap();
    await page.waitForFunction(() => document.querySelector('#island-root')?.textContent.includes('affectations copiées'), null, { timeout: 8000 });
    check('copie : notification « 3 affectations copiées · 2 déjà affectées »', (await page.locator('#island-root').textContent()).includes('3 affectations copiées · 2 déjà affectées'));
    check('copie : payload { date: jour affiché }', copieRecue?.date === todayIso(), JSON.stringify(copieRecue));
    await ctx.close();
  });

  // 6. Échec `planning.week` : bandeau + Réessayer, jamais de planning vide muet.
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    installRoutes(page);
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page);
    let appele = 0;
    await page.route(/action=planning\.week/, async (route) => {
      appele += 1;
      if (appele === 1) await route.abort('failed');
      else await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify(OK(semaine(lundiIso(), { 0: [AFFECTATION_KARIM] }))),
      });
    });
    await page.locator('button[aria-label="Planning de la semaine"]').tap();
    await page.waitForSelector('#planning-screen:not([hidden])');
    await page.waitForSelector('#planning-screen .notice--warning', { timeout: 10000 });
    check('échec : bandeau « Planning indisponible… »', (await page.locator('#planning-screen .notice--warning span').textContent()).includes('Planning indisponible'));
    await page.locator('#planning-screen .pl-btn', { hasText: 'Réessayer' }).tap();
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
    await page.locator('button[aria-label="Planning de la semaine"]').tap();
    await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });
    await page.waitForSelector('#planning-screen .planning-row__title', { timeout: 10000 });
    check('planning 360 : écran visible', true);
    await capture(page, join(OUT, 'planning-360x780.png'));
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
        page.route(/action=optimize/, (route) => route.fulfill({
          status: 200, contentType: 'application/json',
          body: JSON.stringify(OK({ order: [], legs: [], total_duration_s: 0, total_distance_m: 0, method: 'single', eta: [], arrivals: [], end_time: null, prediction: null, simulation: null })),
        }));
        await boot(page, APP, '#login-screen:not([hidden])');
        await remplir(page, '#login-email', infos.admin.email);
        await remplir(page, '#login-password', infos.admin.password);
        await page.locator('#login-screen .auth-submit').tap();
        await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
        await page.waitForTimeout(600);
        await page.locator('button[aria-label="Planning de la semaine"]').tap();
        await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });
        await page.waitForSelector('#planning-screen .planning-row__title', { timeout: 10000 });
        check('réel : affectation du jour « Tournée 1 » visible', (await page.locator('#planning-screen .planning-row__title', { hasText: 'Tournée 1' }).count()) === 1);
        check('réel : sous-ligne « Karim B. · départ 05:00 »', (await page.locator('#planning-screen .planning-row__sub', { hasText: 'Karim B. · départ 05:00' }).count()) === 1);
        // M4c : la carte est « dépôt seul » et centrée sur le dépôt de
        // l'entreprise (Lyon, même ville que les points).
        const marqueurDepot = await page.locator('#map .leaflet-marker-icon').count();
        check('réel : carte « dépôt seul » (un seul marqueur)', marqueurDepot === 1, String(marqueurDepot));
        const vue = await page.evaluate(() => import('/assets/js/map.js').then((mod) => mod.cartePourTest()));
        // Dépôt Gerland (fixture M4d : jamais à l'adresse d'un arrêt).
        check('réel : carte centrée sur le dépôt Gerland', vue !== null
          && Math.abs(vue.lat - 45.735) < 0.05 && Math.abs(vue.lng - 4.842) < 0.05 && vue.zoom >= 12,
          JSON.stringify(vue));
        await capture(page, join(OUT, 'planning-reel-390x844.png'));

        // Feuille pré-remplie depuis le serveur.
        await page.locator('#planning-screen .planning-row__title', { hasText: 'Tournée 1' }).tap();
        await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
        await page.waitForSelector('#affectation-screen .pl-chip.is-chosen', { timeout: 10000 });
        check('réel : feuille pré-remplie (Tournée 1 choisie)', (await page.locator('#affectation-screen .pl-chip.is-chosen', { hasText: 'Tournée 1' }).count()) === 1);
        check('réel : feuille pré-remplie (Karim B. choisi)', (await page.locator('#affectation-screen .pl-chip.is-chosen', { hasText: 'Karim B.' }).count()) === 1);
        check('réel : départ pré-rempli 05:00', (await page.locator('#affectation-depart').inputValue()) === '05:00');
        await page.locator('#affectation-screen .pl-close').tap();
        await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });

        // Création réelle : « + Affecter » sur un jour sans affectation.
        const avant = await page.locator('#planning-screen .planning-row__title').count();
        await page.locator('#planning-screen .planning-row--add').last().tap();
        await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
        await page.waitForSelector('#affectation-screen .pl-chip', { timeout: 10000 });
        await page.locator('#affectation-screen .pl-chip', { hasText: 'Tournée 2' }).tap();
        await page.locator('#affectation-screen .pl-chip', { hasText: 'Karim B.' }).tap();
        await page.locator('#affectation-screen .affectation-foot__save').tap();
        await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });
        await page.waitForTimeout(800);
        const apres = await page.locator('#planning-screen .planning-row__title').count();
        check('réel : affectation créée visible dans la semaine', apres === avant + 1, `${avant} → ${apres}`);
        // La création visait le dernier jour (dimanche) : la ligne y est.
        const dernierJour = page.locator('#planning-screen .planning-group').last();
        check('réel : nouvelle ligne « Tournée 2 » le dimanche', (await dernierJour.locator('.planning-row__title', { hasText: 'Tournée 2' }).count()) === 1);
        check('réel : étiquette « Prévue » sur la nouvelle ligne', (await dernierJour.locator('.planning-badge--prevue').count()) === 1);

        // Retrait réel : ouvrir la nouvelle ligne et la retirer.
        await dernierJour.locator('.planning-row__title', { hasText: 'Tournée 2' }).tap();
        await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
        await page.locator('#affectation-screen .affectation-foot__remove').tap();
        await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });
        await page.waitForTimeout(800);
        check("réel : affectation retirée (retour à l'état initial)", (await page.locator('#planning-screen .planning-row__title').count()) === avant);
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
