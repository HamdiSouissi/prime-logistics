// V1.2 M4b — Suite « Accueil chauffeur / accueil dispatcher-admin » (390 × 844 tactile, WebKit).
//
// Deux parties :
// - Parties moquées (formes exactes du serveur, comme v12-auth) : cartes
//   « AUJOURD'HUI » avec et sans affectation, « En cours » / « Terminée »,
//   barre à 4 boutons de l'encadrement, captures 390 et 360 (capsule
//   d'installation masquée uniquement pour la capture).
// - Partie réelle (scénario de bout en bout demandé par Hamdi) : base de test
//   `prime_logistics_home_test` créée par tests/support/home-fixture.php
//   (PRIME_LOGISTICS_CONFIG, jamais config/config.php) ; connexion RÉELLE d'un
//   chauffeur → accueil avec ses affectations réelles ; `optimize` moqué seul
//   (OSRM absent de la session de test). MySQL absent → la partie réelle est
//   signalée et sautée, sans contournement.
import { spawn, spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'docs', 'preuves', 'v1.2');
let failures = 0;
const checks = [];
function check(label, ok, detail = '') {
  checks.push({ label, ok: Boolean(ok), detail: String(detail).slice(0, 160) });
  console.log(ok ? `OK ${label}` : `ECHEC ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

/** Toucher un élément après vérification visible + non recouvert. */
async function tap(page, locator, label, { uncovered = true } = {}) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const box = await locator.boundingBox();
  if (!box) { check(`${label} : visible`, false, 'absent du DOM'); return; }
  if (uncovered) {
    const touched = await locator.evaluate((node) => {
      const r = node.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return node === top || node.contains(top) || (top && top.contains(node));
    });
    check(`${label} : visible et non recouvert`, touched, 'elementFromPoint');
  }
  await locator.tap();
}

const OK = (data) => ({ ok: true, data });
const ERR = (code, message, status) => ({ ok: false, __status: status, error: { code, message } });
const unauthorized = () => ERR('UNAUTHENTICATED', 'Connectez-vous pour continuer.', 401);

const ENTREPRISE = {
  id: 'e1', nom: 'Prime Test',
  reglages: { depotLabel: 'Dépôt Lyon', depotLat: 45.7538, depotLng: 4.857, retourDepotDefaut: false, dureeMagasinMin: 20, dureeBoutiqueMin: 10, heureDepartHabituelle: '05:00' },
};
const CHAUFFEUR = { id: 'u1', nom: 'Karim B.', email: 'karim@prime.test', role: 'chauffeur', doitChangerMdp: false };
const ADMIN = { id: 'u2', nom: 'Admin Test', email: 'admin@prime.test', role: 'admin', doitChangerMdp: false };

const place = (suffix, nom, adresse, lat, lng, type, enseigne, creneau) => ({
  id: `place-${suffix}`, nom, adresse, lat, lng, type, enseigne,
  creneau_debut: creneau?.[0] ?? null, creneau_fin: creneau?.[1] ?? null,
  duree_apprise_min: null, favori: false,
});

// Comme la spec : « Tournée 2 », « 12 points · départ 05:00 », « Demain : Tournée 1 · 11 points ».
const LIEUX_AUJOURDHUI = [
  place('c1', 'Carrefour City Garibaldi', '12 Rue Garibaldi, 69003 Lyon', 45.7578, 4.8522, 'magasin', 'carrefour-city', ['07:00', '10:00']),
  place('c2', 'Franprix Bellecour', '8 Place Bellecour, 69002 Lyon', 45.7577, 4.8320, 'magasin', 'franprix', null),
  place('c3', 'Monoprix Croix-Rousse', '4 Place des Tapis, 69004 Lyon', 45.7772, 4.8320, 'magasin', 'monoprix', null),
  place('c4', 'Boutique Saxe', '88 Cours Lafayette, 69003 Lyon', 45.7538, 4.8570, 'boutique', null, null),
  ...Array.from({ length: 8 }, (_, index) => place(`c${index + 5}`, `Magasin ${index + 5}`, `${index + 10} Rue de la République, 69002 Lyon`, 45.7590 + index / 1000, 4.8340, 'magasin', index % 2 === 0 ? 'g20' : 'intermarche', null)),
];
const LIEUX_DEMAIN = Array.from({ length: 11 }, (_, index) => place(
  `d${index + 1}`, `Point ${index + 1}`, `${index + 1} Cours Lafayette, 69003 Lyon`, 45.7530 + index / 1000, 4.8570, 'magasin', 'auchan', null,
));

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const demainIso = () => {
  const d = new Date(Date.now() + 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const affectations = () => ([
  {
    affectation_id: 'aff-aujourdhui', date: todayIso(), tourtype_id: 'tt-1', tourtype_nom: 'Tournée 2',
    depart_prevu: '05:00', statut: 'prevue', tournee_id: null, places: LIEUX_AUJOURDHUI,
  },
  {
    affectation_id: 'aff-demain', date: demainIso(), tourtype_id: 'tt-2', tourtype_nom: 'Tournée 1',
    depart_prevu: '05:30', statut: 'prevue', tournee_id: null, places: LIEUX_DEMAIN,
  },
]);

/** Optimisation moquée : ordre inversé sur les trois premiers points. */
function installOptimizeRoute(page) {
  page.route(/action=optimize/, (route) => {
    const body = route.request().postDataJSON() ?? {};
    const count = Array.isArray(body.stops) ? body.stops.length : 0;
    const order = [...Array(count).keys()].reverse();
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        data: {
          order, duration: 3600, distance: 12000, method: 'manual', geometry: null, legs: [],
          eta: {}, arrivals: [], late_stops: [], late_total_min: 0, end_time: '09:30',
          return_to_depot: true, traffic: { used: false, reason: 'disabled' }, prediction: null,
        },
      }),
    });
  });
}

/** Routes moquées (formes exactes du serveur) ; `real` : API auth et tours réelles. */
function installRoutes(page, { me, login, tours, real = false }) {
  if (!real) {
    page.route(/action=auth\.me/, (route) => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify(me()),
    }));
    page.route(/action=auth\.login/, (route) => {
      const body = login();
      route.fulfill({ status: body?.__status ?? 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    page.route(/action=tours\.today/, (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(tours()),
    }));
  }
  installOptimizeRoute(page);
  page.route(/action=(search_addresses|resolve_address|reverse_geocode)/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, data: { results: [{ label: '8 Place Bellecour', secondary: '69002 Lyon', source: 'photon', lat: 45.7577, lng: 4.8320 }], source: 'photon', cached: false, count: 1 } }),
  }));
  page.route(/^https:\/\/(www\.)?(waze\.com|google\.com\/maps|maps\.apple\.com)/, (route) => void route.fulfill({ status: 204, body: '' }));
  page.on('popup', (popup) => { void popup.close(); });
}

const loginOK = (utilisateur) => () => OK({ utilisateur, entreprise: ENTREPRISE, csrf: 'csrf-mock-home' });

async function boot(page, appUrl, expectedSelector) {
  await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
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

/** Masque la capsule d'installation uniquement pour la capture (décision Hamdi). */
async function capture(page, path) {
  await page.addStyleTag({ content: '#island-root { visibility: hidden !important; }' });
  await page.waitForTimeout(120);
  await page.screenshot({ path });
}

/** Se connecte depuis l'écran Connexion (login moqué) et attend l'accueil. */
async function connexion(page, email, password) {
  await remplir(page, '#login-email', email);
  await remplir(page, '#login-password', password);
  await tap(page, page.locator('#login-screen .auth-submit'), 'Se connecter');
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(600); // tours.today + rendu des cartes
}

async function runScenario(wk, name, viewport, options, fn) {
  const ctx = await wk.newContext({
    viewport, hasTouch: true, serviceWorkers: 'block',
    geolocation: { latitude: 45.7577, longitude: 4.8320 },
    permissions: ['geolocation'],
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    // Filtres identiques à v12-auth : avertissement WebKit sans effet et
    // réponses refusées attendues (401 moqués) tracées « Failed to load resource ».
    if (m.type() === 'error' && !/Viewport argument/.test(m.text()) && !/^Failed to load resource/.test(m.text())) {
      errors.push(m.text().slice(0, 120));
    }
  });
  installRoutes(page, options);
  try {
    await fn(page);
    check(`${name} : aucune erreur console`, errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (error) {
    check(`${name} : scénario complet`, false, String(error).slice(0, 160));
  }
  await ctx.close();
}

async function partieMoquee(wk) {
  // 1. Accueil chauffeur avec affectation (390 × 844) : carte, bouton, ligne demain.
  await runScenario(wk, 'chauffeur-affectation', { width: 390, height: 844 }, {
    me: unauthorized,
    login: loginOK(CHAUFFEUR),
    tours: () => OK({ today: todayIso(), tours: affectations() }),
  }, async (page) => {
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page, 'karim@prime.test', 'MotDePasseKarim2');
    check('accueil : légende « AUJOURD\'HUI »', (await page.locator('#home-screen .day-section .pl-section__title').textContent()) === `Aujourd'hui`);
    const carte = page.locator('#home-screen .day-card').first();
    check('accueil : nom « Tournée 2 »', (await carte.locator('.day-card__name').textContent()) === 'Tournée 2');
    check('accueil : sous-ligne « 12 points · départ 05:00 »', (await carte.locator('.day-card__meta').textContent()) === '12 points · départ 05:00');
    check('accueil : pastilles d\'enseigne', (await carte.locator('.day-card__dot').count()) === 6);
    check('accueil : bouton « Préparer »', (await carte.locator('.day-card__pill').textContent()) === 'Préparer');
    check('accueil : ligne « Demain : Tournée 1 · 11 points »', (await page.locator('#home-screen .day-tomorrow').textContent()) === 'Demain : Tournée 1 · 11 points');
    check('accueil chauffeur : pas de « Gérer › »', (await page.locator('#home-screen', { hasText: 'Gérer ›' }).count()) === 0);
    check('accueil chauffeur : pas de section « Tournées types »', (await page.locator('#home-screen .pl-tt-head__manage').count()) === 0);
    check('accueil chauffeur : recherche d\'adresse toujours là', await page.locator('#home-screen .pl-search').isVisible());
    await tap(page, page.locator('button[aria-label="Recentrer la carte"]'), 'accueil : recentrage présent');
    await capture(page, join(OUT, 'accueil-chauffeur-390x844.png'));
  });

  // 2. Préparer → « Tournée prête » → Démarrer → carte « En cours · 0/12 » + « Reprendre ».
  await runScenario(wk, 'chauffeur-en-cours', { width: 390, height: 844 }, {
    me: unauthorized,
    login: loginOK(CHAUFFEUR),
    tours: () => OK({ today: todayIso(), tours: affectations() }),
  }, async (page) => {
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page, 'karim@prime.test', 'MotDePasseKarim2');
    await tap(page, page.locator('#home-screen .day-card__pill', { hasText: 'Préparer' }).first(), 'Préparer');
    await page.waitForSelector('#tour-screen:not([hidden])', { timeout: 15000 });
    check('préparer : écran « Tournée prête » (titre « Tournée 2 »)', (await page.locator('#tour-screen .pl-title').first().textContent()) === 'Tournée 2');
    await tap(page, page.locator('#tour-screen button', { hasText: 'Démarrer la tournée' }), 'Démarrer la tournée');
    await page.waitForSelector('#live-screen:not([hidden])', { timeout: 15000 });
    await tap(page, page.locator('button[aria-label="Retour à l’accueil"]').first(), 'Retour à l’accueil');
    await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
    await page.waitForTimeout(400);
    const carte = page.locator('#home-screen .day-card').first();
    check('accueil : carte « En cours · 0/12 »', (await carte.locator('.day-card__name').textContent()) === 'En cours · 0/12');
    check('accueil : bouton « Reprendre »', (await carte.locator('.day-card__pill').textContent()) === 'Reprendre');
    await tap(page, carte.locator('.day-card__pill'), 'Reprendre');
    await page.waitForSelector('#live-screen:not([hidden])', { timeout: 15000 });
    check('reprendre : écran de tournée en cours affiché', true);
  });

  // 3. Fin de tournée → carte « Terminée », plus de bouton (390 × 844).
  await runScenario(wk, 'chauffeur-terminee', { width: 390, height: 844 }, {
    me: unauthorized,
    login: loginOK(CHAUFFEUR),
    tours: () => OK({ today: todayIso(), tours: affectations() }),
  }, async (page) => {
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page, 'karim@prime.test', 'MotDePasseKarim2');
    await tap(page, page.locator('#home-screen .day-card__pill', { hasText: 'Préparer' }).first(), 'Préparer');
    await page.waitForSelector('#tour-screen:not([hidden])', { timeout: 15000 });
    await tap(page, page.locator('#tour-screen button', { hasText: 'Démarrer la tournée' }), 'Démarrer la tournée');
    await page.waitForSelector('#live-screen:not([hidden])', { timeout: 15000 });
    await tap(page, page.locator('#live-screen button', { hasText: 'Fin de tournée' }).first(), 'Fin de tournée');
    await page.waitForSelector('[role="alertdialog"]', { timeout: 10000 });
    await tap(page, page.locator('[role="alertdialog"] button', { hasText: 'Terminer la tournée' }), 'Terminer la tournée');
    await page.waitForSelector('#summary-screen:not([hidden])', { timeout: 15000 });
    await tap(page, page.locator('#summary-screen button', { hasText: 'Fermer' }).first(), 'Fermer');
    await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
    await page.waitForTimeout(400);
    const carte = page.locator('#home-screen .day-card').first();
    check('accueil : étiquette verte « Terminée »', (await carte.locator('.day-card__badge').textContent()) === 'Terminée');
    check('accueil : plus de bouton sur la carte terminée', (await carte.locator('.day-card__pill').count()) === 0);
  });

  // 4. Accueil chauffeur sans affectation (390 × 844) + captures 360 × 780.
  for (const [w, h] of [[390, 844], [360, 780]]) {
    await runScenario(wk, `chauffeur-sans-affectation-${w}x${h}`, { width: w, height: h }, {
      me: unauthorized,
      login: loginOK(CHAUFFEUR),
      tours: () => OK({ today: todayIso(), tours: [] }),
    }, async (page) => {
      await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
      await connexion(page, 'karim@prime.test', 'MotDePasseKarim2');
      check(`sans affectation ${w} : message exact`, (await page.locator('#home-screen .day-empty').textContent()) === "Aucune tournée prévue aujourd'hui.");
      check(`sans affectation ${w} : pas de ligne « Demain : »`, (await page.locator('#home-screen .day-tomorrow').count()) === 0);
      check(`sans affectation ${w} : pas de carte`, (await page.locator('#home-screen .day-card').count()) === 0);
      await capture(page, join(OUT, `accueil-chauffeur-sans-affectation-${w}x${h}.png`));
    });
  }

  // 5. Encadrement (admin) : AUJOURD'HUI au-dessus des tournées types + barre à 4 boutons.
  await runScenario(wk, 'encadrement-admin', { width: 390, height: 844 }, {
    me: unauthorized,
    login: loginOK(ADMIN),
    tours: () => OK({ today: todayIso(), tours: [affectations()[0]] }),
  }, async (page) => {
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page, 'admin@prime.test', 'MotDePasseAdmin1');
    const day = page.locator('#home-screen .day-section');
    const tt = page.locator('#home-screen .pl-tt-head__legend').first();
    check('encadrement : section « AUJOURD\'HUI » présente', (await day.count()) === 1);
    const positionDay = (await day.boundingBox()).y;
    const positionTt = (await tt.boundingBox()).y;
    check('encadrement : « AUJOURD\'HUI » au-dessus des tournées types', positionDay < positionTt, `${positionDay} / ${positionTt}`);
    // Accueil V1.1 inchangé : sur un téléphone sans tournées types locales, la carte
    // « première utilisation » est conservée (le « Gérer › » vient avec les tournées).
    check('encadrement : accueil V1.1 conservé (carte première utilisation)', (await page.locator('#home-screen .pl-tt-first__open').count()) === 1);
    const barre = page.locator('.glass-bar__button');
    check('encadrement : barre à 4 boutons', (await barre.count()) === 4, String(await barre.count()));
    check('encadrement : bouton Planning', (await page.locator('button[aria-label="Planning de la semaine"]').count()) === 1);
    // Historique passe à l'horloge : son icône n'est plus le calendrier (réservé au Planning).
    check('encadrement : Historique à l\'horloge', !(await page.locator('button[aria-label="Historique des tournées"] svg').first().innerHTML()).includes('M3.5 10h17')
      && (await page.locator('button[aria-label="Planning de la semaine"] svg').first().innerHTML()).includes('M3.5 10h17'));
    check('encadrement : bouton Réglages', (await page.locator('button[aria-label="Réglages"]').count()) === 1);
    check('encadrement : bouton Partager', (await page.locator('button[aria-label="Partager l\'application"]').count()) === 1);
    // Le bouton Planning ne doit rien casser (écran livré en M4c).
    await tap(page, page.locator('button[aria-label="Planning de la semaine"]'), 'Planning (M4c)');
    check('encadrement : Planning sans écran (M4c) et sans erreur', (await page.locator('#home-screen:not([hidden])').count()) === 1);
    await capture(page, join(OUT, 'accueil-encadrement-390x844.png'));
  });
}

// ------------------------------------------------------------- partie réelle ---

async function partieReelle(wk) {
  // Fixture : base de test dédiée (PRIME_LOGISTICS_CONFIG), jamais config/config.php.
  const setup = spawnSync('php', [join(HERE, 'support', 'home-fixture.php'), 'setup'], { encoding: 'utf8' });
  const ligne = setup.stdout.trim().split('\n').filter((line) => line.startsWith('{')).pop() ?? '{}';
  const infos = JSON.parse(ligne || '{}');
  if (infos.ok !== true) {
    check('partie réelle : MySQL indisponible, scénario signalé et sauté', true, infos.raison ?? 'sans base');
    return;
  }
  const APP = `http://127.0.0.1:${infos.port}/`;
  const server = spawn('php', ['-S', `127.0.0.1:${infos.port}`, '-t', 'public'], {
    cwd: join(HERE, '..'),
    env: { ...process.env, PRIME_LOGISTICS_CONFIG: infos.config },
    stdio: 'ignore',
  });
  try {
    // Attente du port.
    let pret = false;
    for (let i = 0; i < 40 && !pret; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      try { pret = (await fetch(`${APP}api/?action=ping`, { method: 'POST' })).ok; } catch { pret = false; }
    }
    check('partie réelle : serveur de test démarré', pret);

    // 6. Connexion RÉELLE du chauffeur → son accueil (affectations réelles).
    await runScenario(wk, 'reel-chauffeur-accueil', { width: 390, height: 844 }, {
      real: true, // auth.me, auth.login et tours.today réels ; optimize seul est moqué
    }, async (page) => {
      await boot(page, APP, '#login-screen:not([hidden])');
      await remplir(page, '#login-email', infos.chauffeur.email);
      await remplir(page, '#login-password', infos.chauffeur.password);
      await tap(page, page.locator('#login-screen .auth-submit'), 'Se connecter (réel)');
      await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
      await page.waitForTimeout(800);
      check('réel : accueil chauffeur affiché', true);
      const carte = page.locator('#home-screen .day-card').first();
      check('réel : carte « Tournée 1 »', (await carte.locator('.day-card__name').textContent()) === 'Tournée 1');
      check('réel : sous-ligne « 3 points · départ 05:00 »', (await carte.locator('.day-card__meta').textContent()) === '3 points · départ 05:00');
      check('réel : ligne « Demain : Tournée 2 · 2 points »', (await page.locator('#home-screen .day-tomorrow').textContent()) === 'Demain : Tournée 2 · 2 points');
      await tap(page, carte.locator('.day-card__pill', { hasText: 'Préparer' }), 'réel : Préparer (optimize moqué)');
      await page.waitForSelector('#tour-screen:not([hidden])', { timeout: 15000 });
      check('réel : écran « Tournée prête » avec les 3 lieux réels', (await page.locator('#tour-screen .pl-order__row, #tour-screen [class*="order"]').count()) >= 3);
      await capture(page, join(OUT, 'accueil-chauffeur-reel-390x844.png'));
    });

    // 7. Connexion réelle de l'admin → barre à 4 boutons.
    await runScenario(wk, 'reel-admin-accueil', { width: 390, height: 844 }, {
      real: true,
    }, async (page) => {
      await boot(page, APP, '#login-screen:not([hidden])');
      await remplir(page, '#login-email', infos.admin.email);
      await remplir(page, '#login-password', infos.admin.password);
      await tap(page, page.locator('#login-screen .auth-submit'), 'Se connecter (réel admin)');
      await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
      await page.waitForTimeout(600);
      check('réel admin : barre à 4 boutons', (await page.locator('.glass-bar__button').count()) === 4);
      check('réel admin : pas de section « AUJOURD\'HUI » (aucune affectation)', (await page.locator('#home-screen .day-section').count()) === 0);
      check('réel admin : accueil V1.1 conservé (carte première utilisation)', (await page.locator('#home-screen .pl-tt-first__open').count()) === 1);
      await capture(page, join(OUT, 'accueil-encadrement-reel-390x844.png'));
    });
  } finally {
    server.kill();
    spawnSync('php', [join(HERE, 'support', 'home-fixture.php'), 'cleanup'], { encoding: 'utf8' });
  }
}

async function main() {
  const wk = await webkit.launch();
  await partieMoquee(wk);
  await partieReelle(wk);
  await wk.close();
  console.log(failures === 0 ? `V12-HOME OK ${checks.length} contrôles` : `V12-HOME : ${failures} échec(s) sur ${checks.length}`);
  process.exit(failures === 0 ? 0 : 1);
}

await main().catch((e) => { console.error('CRASH', e); process.exit(1); });
