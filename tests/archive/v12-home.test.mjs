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
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';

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

/** Optimisation moquée : même forme que la vraie réponse (OptimizationService).
 * Correctif recette M4c : les durées d'arrêt et les heures viennent des durées
 * REÇUES (`service_min` en minutes, repli `service_s`), plus aucune valeur de
 * 20 min codée en dur ; les tronçons portent leur durée/distance en
 * snake_case (`duration_s`, `distance_m`) comme le vrai serveur et une
 * géométrie (segments dépôt → arrêts → dépôt) pour que le tracé s'affiche. */
function installOptimizeRoute(page) {
  page.route(/action=optimize/, (route) => {
    const body = route.request().postDataJSON() ?? {};
    const stops = Array.isArray(body.stops) ? body.stops : [];
    // Durées reçues : `service_min` (minutes, prioritaire) puis `service_s`.
    const serviceS = stops.map((stop, index) => {
      if (stop?.service_min !== undefined && stop?.service_min !== null) {
        return Math.max(0, Math.min(720, Math.round(Number(stop.service_min) || 0))) * 60;
      }
      const seconds = Array.isArray(body.service_s) ? body.service_s[index] : undefined;
      return Math.max(0, Math.min(7200, Math.round(Number(seconds) || 0)));
    });
    // Ordre par position (le vrai moteur garde l'ordre de la tournée type) ;
    // le mock ne cherche pas un ordre optimal : il renvoie l'ordre d'entrée.
    const order = [...stops.keys()];
    const departIso = body.depart_at ? new Date(body.depart_at).toISOString() : new Date().toISOString();
    // Tronçons : 10 min et 3 km entre chaque point (durées calées sur le départ).
    const points = [
      [Number(body.depot?.lng) || 4.857, Number(body.depot?.lat) || 45.7538],
      ...order.map((stopIndex) => [stops[stopIndex].lng, stops[stopIndex].lat]),
      ...(body.return_to_depot !== false ? [[Number(body.depot?.lng) || 4.857, Number(body.depot?.lat) || 45.7538]] : []),
    ];
    const legs = [];
    let clock = Date.parse(departIso);
    const etaAt = [];
    const arrivals = [];
    const count = order.length + (body.return_to_depot !== false ? 1 : 0);
    for (let index = 0; index < count; index += 1) {
      clock += 600_000;
      legs.push({
        from: index, to: index + 1,
        duration_s: 600, distance_m: 3000,
        arriveAt: new Date(clock).toISOString(),
        geometry: [points[index], points[index + 1]],
        source: 'osrm-coef',
      });
      if (index < order.length) {
        etaAt.push(new Date(clock).toISOString());
        arrivals.push({ arrival: new Date(clock).toISOString(), wait_min: 0, late_min: 0, window_ok: true });
        clock += (serviceS[index] ?? 0) * 1000;
      }
    }
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        data: {
          order,
          sequence: order.map((_, index) => index + 1),
          stops: order.map((stopIndex) => ({ id: stops[stopIndex].id, label: stops[stopIndex].label, lat: stops[stopIndex].lat, lng: stops[stopIndex].lng })),
          legs,
          distance: 3000 * count,
          duration: 600 * count,
          geometry: points,
          method: 'single',
          computation_ms: 5,
          eta: Object.fromEntries(order.map((stopIndex, index) => [stops[stopIndex].id, etaAt[index]])),
          arrivals,
          late_total_min: 0,
          late_stops: [],
          end_time: new Date(clock).toISOString(),
          return_to_depot: body.return_to_depot !== false,
          home_leg: null,
          traffic: { used: false, provider: null, source: null, delayS: 0, reason: 'disabled' },
          prediction: {
            endAt: new Date(clock).toISOString(),
            etaAt,
            arrivals,
            legs,
            drivingS: 600 * count,
            serviceS: serviceS.reduce((total, value) => total + value, 0),
            waitS: 0, lateS: 0, late_total_min: 0, trafficDelayS: 0, source: 'osrm-coef', reason: 'mock',
          },
          matrix: null,
        },
      }),
    });
  });
}

/** Routes moquées (formes exactes du serveur) ; `real` : API auth et tours réelles.
 * `optimize: false` : aucun mock Playwright sur `optimize` (scénario « vrai optimize »). */
function installRoutes(page, { me, login, tours, real = false }, { optimize = true } = {}) {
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
    // V1.2 M4b (correctif A3) : un compte connecté charge les tournées types de
    // l'entreprise (`tourtypes.list`) au lieu du carnet du téléphone. Sans cette
    // moque, la requête partirait sur le vrai serveur (403, sans session) et la
    // section ne serait rendue qu'après sa réponse — rendu instable.
    page.route(/action=tourtypes\.list/, (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(OK({ tourtypes: [] })),
    }));
  }
  if (optimize) installOptimizeRoute(page);
  // Recette M4e : le scénario « encadrement-admin » touche le bouton Planning ;
  // sans session réelle, la requête `planning.week` répondrait 401 → écran Login.
  // Un mock minimal garde le test d'encadrement focalisé sur les captures.
  page.route(/action=planning\.week/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(OK({
      lundi: '2026-11-30',
      days: Array.from({ length: 7 }, (_, index) => ({
        date: ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'][index],
        label: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'][index],
        affectations: [],
      })),
    })),
  }));
  page.route(/action=planning\.assign|action=planning\.unassign|action=planning\.copy_previous_week/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, data: {} }),
  }));
  page.route(/action=(search_addresses|resolve_address|reverse_geocode)/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, data: { results: [{ label: '8 Place Bellecour', secondary: '69002 Lyon', source: 'photon', lat: 45.7577, lng: 4.8320 }], source: 'photon', cached: false, count: 1 } }),
  }));
  page.route(/^https:\/\/(www\.)?(waze\.com|google\.com\/maps|maps\.apple\.com)/, (route) => void route.fulfill({ status: 204, body: '' }));
  page.on('popup', (popup) => { void popup.close(); });
}

const loginOK = (utilisateur) => () => OK({ utilisateur, entreprise: ENTREPRISE, csrf: 'csrf-mock-home' });

/**
 * Stub OSRM local (recette M4c, point 1c) : OSRM n'est pas installé sur cette
 * machine ; un petit serveur HTTP fournit /table et /route avec des durées
 * et distances cohérentes (distance à vol d'oiseau × 1,4, ≈ 45 km/h). Aucune
 * route Playwright n'est moquée : OsrmClient, TspSolver et LegTimer du serveur
 * tournent réellement.
 */
function demarreStubOsrm(port) {
  const RAYON = 6_371_000;
  const distanceM = (a, b) => {
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * RAYON * Math.asin(Math.sqrt(h)) * 1.4;
  };
  const parseCoords = (url) => decodeURIComponent(url.split('/driving/')[1]?.split('?')[0] ?? '')
    .split(';').filter(Boolean).map((pair) => {
      const [lng, lat] = pair.split(',').map(Number);
      return { lat, lng };
    });
  const server = createServer((request, response) => {
    const url = request.url ?? '';
    const points = parseCoords(url);
    const ok = (payload) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(payload));
    };
    if (url.includes('/table/')) {
      const durations = points.map((from) => points.map((to) => Math.max(60, Math.round(distanceM(from, to) / 12.5))));
      const distances = points.map((from) => points.map((to) => Math.round(distanceM(from, to))));
      ok({ code: 'Ok', durations, distances });
      return;
    }
    if (url.includes('/route/')) {
      let duration = 0;
      let distance = 0;
      const coordinates = [];
      for (let index = 0; index < points.length - 1; index += 1) {
        const meters = distanceM(points[index], points[index + 1]);
        const seconds = Math.max(60, Math.round(meters / 12.5));
        duration += seconds;
        distance += meters;
        if (coordinates.length === 0) coordinates.push([points[index].lng, points[index].lat]);
        for (let step = 1; step <= 6; step += 1) {
          coordinates.push([
            points[index].lng + ((points[index + 1].lng - points[index].lng) * step) / 6,
            points[index].lat + ((points[index + 1].lat - points[index].lat) * step) / 6,
          ]);
        }
      }
      ok({
        code: 'Ok',
        routes: [{
          duration, distance,
          geometry: { type: 'LineString', coordinates },
        }],
      });
      return;
    }
    response.writeHead(404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ code: 'NoMatch' }));
  });
  server.listen(port, '127.0.0.1');
  return server;
}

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

/** Se connecte depuis l'écran Connexion (login moqué) et attend l'écran cible. */
async function connexion(page, email, password, expectedSelector = '#home-screen:not([hidden])') {
  await remplir(page, '#login-email', email);
  await remplir(page, '#login-password', password);
  await tap(page, page.locator('#login-screen .auth-submit'), 'Se connecter');
  await page.waitForSelector(expectedSelector, { timeout: 15000 });
  await page.waitForTimeout(600); // tours.today + rendu des cartes
}

/** Ouvre « Ma tournée » (#home-screen) depuis le Dock du bureau Liquid Glass. */
async function allerSurMaTournee(page) {
  const dockMaTournee = page.locator('#lg-dock button[aria-label="Ma tournée"]');
  await dockMaTournee.scrollIntoViewIfNeeded();
  await tap(page, dockMaTournee, 'Dock : Ma tournée');
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(400);
}

async function runScenario(wk, name, viewport, options, fn) {
  const ctx = await wk.newContext({
    viewport, hasTouch: true, serviceWorkers: 'block',
    geolocation: { latitude: 45.7577, longitude: 4.8320 },
    permissions: ['geolocation'],
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  installerTuilesLocales(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    // Filtres identiques à v12-auth : avertissement WebKit sans effet et
    // réponses refusées attendues (401 moqués) tracées « Failed to load resource ».
    if (m.type() === 'error' && !/Viewport argument/.test(m.text()) && !/^Failed to load resource/.test(m.text())) {
      errors.push(m.text().slice(0, 120));
    }
  });
  installRoutes(page, options, { optimize: options.optimizeMock !== false });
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
    await tap(page, page.locator('button[aria-label="Me localiser"]'), 'accueil : recentrage présent');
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
    // Correctif A1 : durée d'arrêt par type et fin prévue, ordre optimisé (pas « manual »).
    const stats = await page.locator('#tour-screen .stat').evaluateAll((nodes) => nodes.map((node) => ({
      label: node.querySelector('.stat__label')?.textContent ?? '',
      value: node.querySelector('.stat__value')?.textContent ?? '',
    })));
    const arrets = stats.find((item) => item.label === 'Arrêts');
    check('préparer : « Arrêts » ≠ 0 min (45 min attendus : 2×20 + conduite)', arrets && arrets.value !== '0 min' && arrets.value !== '—', arrets?.value ?? 'absent');
    // « Fin de tournée ~HH:MM » est la carte d'arrivée (pl-arrival-card).
    const finPrevue = await page.locator('#tour-screen .pl-arrival-card__time').first().textContent();
    check('préparer : fin de tournée affichée', Boolean(finPrevue) && finPrevue.includes('~') && !finPrevue.includes('—'), finPrevue ?? 'absent');
    check('préparer : badge « Ordre personnalisé » absent', (await page.locator('#tour-screen .pl-badge--custom').count()) === 0);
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

    // 2b. M4f — dépôt du téléphone ≠ dépôt de l'entreprise : la tournée prête ne
  // dessine que le dépôt réel du calcul (entreprise), jamais celui du téléphone.
  const ENTREPRISE_DEPOT = {
  ...ENTREPRISE,
  reglages: { ...ENTREPRISE.reglages, depotLat: 45.7660, depotLng: 4.8350 },
  };
  await runScenario(wk, 'depot-unique-tournee', { width: 390, height: 844 }, {
  me: unauthorized,
  login: () => OK({ utilisateur: CHAUFFEUR, entreprise: ENTREPRISE_DEPOT, csrf: 'csrf-mock-home' }),
  tours: () => OK({ today: todayIso(), tours: affectations() }),
  }, async (page) => {
  await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
  await page.evaluate(() => {
  localStorage.setItem('prime-logistics-v0:settings:dev', JSON.stringify({
  departTime: '05:00', serviceS: 1200, home: null,
  depot: { label: 'Dépôt téléphone Perrache', lat: 45.7500, lng: 4.8400 },
  returnToDepot: false, durationMagasin: 20, durationBoutique: 5,
  }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.waitForSelector('#login-screen:not([hidden])', { timeout: 15000 });
  await connexion(page, 'karim@prime.test', 'MotDePasseKarim2');
  await tap(page, page.locator('#home-screen .day-card__pill', { hasText: 'Préparer' }).first(), 'M4f : Préparer');
  await page.waitForSelector('#tour-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(700);
  const depotMarkers = await page.locator('#map .marker-depot').count();
  const stopMarkers = await page.locator('#map .marker-stop').count();
  const vue = await page.evaluate(() => import('/assets/js/map.js').then((mod) => mod.cartePourTest()));
  check('M4f : un seul marqueur dépôt sur la tournée prête', depotMarkers === 1, String(depotMarkers));
  check('M4f : 12 arrêts + le dépôt de la tournée', stopMarkers === 12, String(stopMarkers));
  check('M4f : dépôt dessiné aux coordonnées du dépôt de l\'entreprise',
  Boolean(vue?.depot) && Math.abs(vue.depot.lat - 45.7660) < 1e-6 && Math.abs(vue.depot.lng - 4.8350) < 1e-6,
  JSON.stringify(vue?.depot));
  await capture(page, join(OUT, 'tournee-prete-depot-unique-390x844.png'));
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
      // Correctif A2 : chauffeur connecté, jamais de ligne « Régler le dépôt »
      // (le dépôt vient de l'entreprise), même quand le téléphone n'en a pas.
      check(`sans affectation ${w} : pas de ligne « Régler le dépôt » (chauffeur)`, (await page.locator('#home-screen .pl-group--depot').count()) === 0);
      // Correctif C4 : échec sans réponse du jour → ligne grise + Réessayer.
      // Cas 1 : échec AVEC un cache du jour valide ([]) → le cache reste affiché
      // (« jamais « Aucune tournée prévue » sans réponse » ne s'applique pas :
      // une réponse du jour a bien été reçue).
      await page.route(/action=tours\.today/, (route) => route.abort('failed'), { times: 1 });
      await page.evaluate(() => import('/assets/js/affectations.js').then(({ chargerToursAujourdhui }) => chargerToursAujourdhui(true)));
      await page.waitForTimeout(700);
      check(`sans affectation ${w} : échec avec cache du jour → cache conservé`, (await page.locator('#home-screen .day-empty').textContent()) === "Aucune tournée prévue aujourd'hui.");
      check(`sans affectation ${w} : échec avec cache du jour → pas de ligne « indisponibles »`, (await page.locator('#home-screen .day-unavailable').count()) === 0);
      // Cas 2 : échec SANS aucune réponse du jour (cache mémoire + IndexedDB purgés) → ligne grise + Réessayer.
      await page.evaluate(async () => {
        const [{ purgerCachePourTest }, { viderCache }] = await Promise.all([
          import('/assets/js/affectations.js'),
          import('/assets/js/sync-queue.js'),
        ]);
        purgerCachePourTest();
        await viderCache();
      });
      await page.route(/action=tours\.today/, (route) => route.abort('failed'), { times: 1 });
      await page.evaluate(() => import('/assets/js/affectations.js').then(({ chargerToursAujourdhui }) => chargerToursAujourdhui(true)));
      await page.waitForSelector('#home-screen .day-unavailable', { timeout: 10000 });
      check(`sans affectation ${w} : échec sans réponse → « Tournées du jour indisponibles »`, (await page.locator('#home-screen .day-unavailable__text').textContent()) === 'Tournées du jour indisponibles');
      check(`sans affectation ${w} : jamais « Aucune tournée prévue » sans réponse`, (await page.locator('#home-screen .day-empty').count()) === 0);
      // Réessayer : la moque est retirée, la réponse revient → message normal.
      await page.unroute(/action=tours\.today/);
      await page.route(/action=tours\.today/, (route) => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify(OK({ today: todayIso(), tours: [] })),
      }));
      await page.locator('#home-screen .day-unavailable__retry').tap();
      await page.waitForSelector('#home-screen .day-empty', { timeout: 10000 });
      check(`sans affectation ${w} : Réessayer recharge (message normal revenu)`, (await page.locator('#home-screen .day-empty').textContent()) === "Aucune tournée prévue aujourd'hui.");
      // Correctif C4 (cache du jour) : échec après une réponse → les données du jour restent.
      await page.route(/action=tours\.today/, (route) => route.abort('failed'), { times: 1 });
      await page.route(/action=tours\.today/, (route) => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify(OK({ today: todayIso(), tours: affectations() })),
      }), { times: 1 });
      await page.evaluate(() => import('/assets/js/affectations.js').then(({ chargerToursAujourdhui }) => chargerToursAujourdhui(true)));
      await page.waitForSelector('#home-screen .day-card', { timeout: 10000 });
      const cartesAvant = await page.locator('#home-screen .day-card').count();
      check(`sans affectation ${w} : cache du jour rechargé (carte présente)`, cartesAvant === 1);
      await page.route(/action=tours\.today/, (route) => route.abort('failed'), { times: 1 });
      await page.evaluate(() => import('/assets/js/affectations.js').then(({ chargerToursAujourdhui }) => chargerToursAujourdhui(true)));
      await page.waitForTimeout(500);
      check(`sans affectation ${w} : échec avec cache du jour → cartes conservées`, (await page.locator('#home-screen .day-card').count()) === 1 && (await page.locator('#home-screen .day-unavailable').count()) === 0);
      await capture(page, join(OUT, `accueil-chauffeur-sans-affectation-${w}x${h}.png`));
    });
  }

  // 3b. Correctif C2 : « Préparer » sans aucun dépôt → capsule, jamais muet (chauffeur).
  await runScenario(wk, 'chauffeur-sans-depot', { width: 390, height: 844 }, {
    me: unauthorized,
    login: () => OK({ utilisateur: CHAUFFEUR, entreprise: { id: 'e1', nom: 'Prime Test', reglages: {} }, csrf: 'csrf-mock-home' }),
    tours: () => OK({ today: todayIso(), tours: affectations() }),
  }, async (page) => {
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page, 'karim@prime.test', 'MotDePasseKarim2');
    check('sans dépôt chauffeur : pas de ligne « Régler le dépôt »', (await page.locator('#home-screen .pl-group--depot').count()) === 0);
    await tap(page, page.locator('#home-screen .day-card__pill', { hasText: 'Préparer' }).first(), 'sans dépôt : Préparer');
    await page.waitForSelector('#island-root [role="status"], #island-root .island, #island-root > *', { timeout: 10000 });
    const capsule = await page.locator('#island-root').textContent();
    check('sans dépôt chauffeur : capsule « Aucun dépôt défini. Demandez à votre responsable. »', capsule.includes('Aucun dépôt défini') && capsule.includes('Demandez à votre responsable.'), capsule.slice(0, 120));
    check('sans dépôt chauffeur : aucun écran « Tournée prête »', (await page.locator('#tour-screen:not([hidden])').count()) === 0);
  });

  // 3c. Correctif C2 (encadrement) : capsule avec action « Régler le dépôt › ».
  await runScenario(wk, 'encadrement-sans-depot', { width: 390, height: 844 }, {
    me: unauthorized,
    login: () => OK({ utilisateur: ADMIN, entreprise: { id: 'e1', nom: 'Prime Test', reglages: {} }, csrf: 'csrf-mock-home' }),
    tours: () => OK({ today: todayIso(), tours: [affectations()[0]] }),
  }, async (page) => {
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page, 'admin@prime.test', 'MotDePasseAdmin1', '#planning-screen:not([hidden])');
    await allerSurMaTournee(page);
    // Correctif A2 : ni dépôt d'entreprise ni dépôt téléphone → ligne affichée.
    check('sans dépôt encadrement : ligne « Régler le dépôt » affichée', (await page.locator('#home-screen .pl-group--depot').count()) === 1);
    await tap(page, page.locator('#home-screen .day-card__pill', { hasText: 'Préparer' }).first(), 'sans dépôt encadrement : Préparer');
    await page.waitForSelector('#island-root > *', { timeout: 10000 });
    const capsule = await page.locator('#island-root').textContent();
    check('sans dépôt encadrement : capsule « Aucun dépôt défini. » + action', capsule.includes('Aucun dépôt défini.') && capsule.includes('Régler le dépôt ›'), capsule.slice(0, 140));
    await tap(page, page.locator('#island-root button', { hasText: 'Régler le dépôt ›' }), 'capsule : Régler le dépôt ›');
    await page.waitForSelector('#settings-screen:not([hidden])', { timeout: 10000 });
    check('sans dépôt encadrement : action → Réglages', true);
  });

  // 5. Encadrement (admin) : AUJOURD'HUI au-dessus des tournées types + barre à 4 boutons.
  await runScenario(wk, 'encadrement-admin', { width: 390, height: 844 }, {
    me: unauthorized,
    login: loginOK(ADMIN),
    tours: () => OK({ today: todayIso(), tours: [affectations()[0]] }),
  }, async (page) => {
    await boot(page, 'http://127.0.0.1:8011/', '#login-screen:not([hidden])');
    await connexion(page, 'admin@prime.test', 'MotDePasseAdmin1', '#planning-screen:not([hidden])');
    check('encadrement : arrivée bureau (#planning-screen + Dock)', await page.locator('#lg-dock').isVisible());
    await allerSurMaTournee(page);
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
    check('encadrement : bouton Réglages', (await page.locator('.glass-bar button[aria-label="Réglages"]').count()) === 1);
    check('encadrement : bouton Partager', (await page.locator('button[aria-label="Partager l\'application"]').count()) === 1);
    // M4c : le bouton Planning ouvre l'écran Planning (suite dédiée v12-planning).
    await tap(page, page.locator('button[aria-label="Planning de la semaine"]'), 'Planning (M4c)');
    await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 10000 });
    check("encadrement : Planning ouvre l'écran Planning", true);
    await allerSurMaTournee(page);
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
      await capture(page, join(OUT, 'accueil-chauffeur-reel-390x844.png'));
      // Contrôle de contrat (recette M4c) : la requête envoyée à optimize
      // porte la durée d'arrêt de chaque point selon son type (magasin 20,
      // boutique 5) et les créneaux des lieux.
      const optimizeBodies = [];
      page.on('request', (request) => {
        if (/action=optimize/.test(request.url())) optimizeBodies.push(request.postDataJSON());
      });
      await tap(page, carte.locator('.day-card__pill', { hasText: 'Préparer' }), 'réel : Préparer (optimize moqué)');
      await page.waitForSelector('#tour-screen:not([hidden])', { timeout: 15000 });
      check('réel : écran « Tournée prête » avec les 3 lieux réels', (await page.locator('#tour-screen .pl-order__row, #tour-screen [class*="order"]').count()) >= 3);
      // Capture dédiée de l'écran « Tournée prête » réel (correctif A1) :
      // nombre d'arrêts, heure de fin et badge d'ordre lisibles.
      await capture(page, join(OUT, 'tournee-prete-reel-390x844.png'));
      const contrat = optimizeBodies.at(-1);
      check('contrat : une requête optimize envoyée après Préparer', Boolean(contrat));
      if (contrat) {
        const stops = Array.isArray(contrat.stops) ? contrat.stops : [];
        // La requête ne porte pas le type : la durée par type le prouve
        // (2 magasins × 20 min + 1 boutique × 5 min = 45 min).
        const durees = stops.map((stop) => Number(stop.service_min)).sort((a, b) => a - b).join(',');
        check('contrat : service_min = 20, 20, 5 (2 magasins + 1 boutique)', durees === '5,20,20', durees);
        const fenetres = stops.filter((stop) => stop.window && stop.window.start === '07:00' && stop.window.end === '10:00');
        check('contrat : créneau 07:00-10:00 transmis (Carrefour City)', fenetres.length === 1, JSON.stringify(stops.map((stop) => stop.window)));
      }
    });

    // 6b. « Vrai optimize » : AUCUN mock Playwright — le serveur PHP complet
    // tourne (OsrmClient, TspSolver, LegTimer). OSRM n'est pas installé sur
    // Laragon : un stub HTTP OSRM local (table + route) fournit les matrices
    // et les tracés ; l'application, l'API et le solveur sont réels.
    const osrm = demarreStubOsrm(5059);
    try {
      await runScenario(wk, 'reel-chauffeur-optimize', { width: 390, height: 844 }, {
        real: true,
        optimizeMock: false, // optimize réel côté serveur
      }, async (page) => {
        // Recette M4d : OSRM public s'il répond, sinon stub local — le compte
        // rendu le dit et les contrôles d'heures sont calculés depuis la réponse.
        console.log(`[reel optimize] OSRM utilisé : ${infos.osrm}`);
        let prediction = null;
        page.on('response', async (response) => {
          if (!/action=optimize/.test(response.url())) return;
          try {
            prediction = (await response.json())?.data?.prediction ?? null;
          } catch { /* corps absent */ }
        });
        await boot(page, APP, '#login-screen:not([hidden])');
        await remplir(page, '#login-email', infos.chauffeur.email);
        await remplir(page, '#login-password', infos.chauffeur.password);
        await tap(page, page.locator('#login-screen .auth-submit'), 'Se connecter (réel optimize)');
        await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
        await page.waitForTimeout(800);
        const carte = page.locator('#home-screen .day-card').first();
        await tap(page, carte.locator('.day-card__pill', { hasText: 'Préparer' }), 'réel optimize : Préparer');
        await page.waitForSelector('#tour-screen:not([hidden])', { timeout: 30000 });
        await page.waitForTimeout(600);
        const arrets = await page.locator('#tour-screen .stat', { hasText: 'Arrêts' }).locator('.stat__value').textContent();
        // 2 magasins × 20 min + 1 boutique × 5 min = 45 min (service_min du téléphone).
        check('réel optimize : « Arrêts 45 min » (20 + 20 + 5 reçus par le serveur)', arrets === '45 min', arrets);
        check('réel optimize : fin de tournée affichée', (await page.locator('#tour-screen .pl-arrival-card__time').textContent()).startsWith('~'));
        check('réel optimize : 3 arrêts dans l\'ordre', (await page.locator('#tour-screen .pl-order__label').count()) >= 3);

        // Recette M4d (bug créneaux) : les heures d'arrivée partent de l'heure
        // de départ affichée ; l'attente est sur l'arrêt qui porte le créneau ;
        // les durées de tronçon à droite sont préfixées « trajet ».
        if (prediction) {
          const minutesDe = (texte) => {
            // ISO complet → heures/minutes locales ; sinon « ~07:32 ».
            if (String(texte).includes('T')) {
              const d = new Date(texte);
              return d.getHours() * 60 + d.getMinutes();
            }
            const parts = String(texte).replace(/[^0-9:]/g, '').split(':');
            return parts.length >= 2 ? Number(parts[0]) * 60 + Number(parts[1]) : NaN;
          };
          const premierEta = await page.locator('#tour-screen .pl-order__eta').first().textContent();
          const attendu = 5 * 60 + Math.round(Number(prediction.legs?.[0]?.durationS ?? 0) / 60);
          const affiche = minutesDe(premierEta);
          check('réel optimize : premier arrêt = départ (05:00) + trajet',
            Number.isFinite(affiche) && Math.abs(affiche - attendu) <= 2,
            `affiché ${premierEta} ; attendu ~${String(Math.floor(attendu / 60)).padStart(2, '0')}:${String(attendu % 60).padStart(2, '0')}`);
          const sousLignes = await page.locator('#tour-screen .pl-order__sub').allTextContents();
          const attente = sousLignes.find((ligne) => /attente \d+/.test(ligne));
          const attentePrevue = (prediction.arrivals ?? []).some((detail) => Number(detail.wait_min) > 0);
          check("réel optimize : l'attente est affichée sur l'arrêt qui porte le créneau",
            attentePrevue ? Boolean(attente) : true,
            sousLignes.join(' | '));
          check('réel optimize : trajets préfixés « trajet »',
            (await page.locator('#tour-screen .pl-order__leg', { hasText: 'trajet ' }).count()) >= 1,
            sousLignes.join(' | '));
          const finAffichee = await page.locator('#tour-screen .pl-arrival-card__time').textContent();
          const finPrevue = minutesDe(prediction.endAt);
          const finLue = minutesDe(finAffichee);
          check('réel optimize : fin affichée = fin calculée (attente comprise)',
            Number.isFinite(finLue) && Math.abs(finLue - finPrevue) <= 2,
            `affiché ${finAffichee} ; prévu ${prediction.endAt}`);
        } else {
          check('réel optimize : prévision reçue', false, 'aucune réponse optimize capturée');
        }
        await capture(page, join(OUT, 'tournee-prete-reel-optimize-390x844.png'));
      });
    } finally {
      osrm.close();
    }

    // 7. Connexion réelle de l'admin → barre à 4 boutons.
    await runScenario(wk, 'reel-admin-accueil', { width: 390, height: 844 }, {
      real: true,
    }, async (page) => {
      await boot(page, APP, '#login-screen:not([hidden])');
      await remplir(page, '#login-email', infos.admin.email);
      await remplir(page, '#login-password', infos.admin.password);
      await tap(page, page.locator('#login-screen .auth-submit'), 'Se connecter (réel admin)');
      await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 15000 });
      check('réel admin : arrivée bureau (#planning-screen + Dock)', await page.locator('#lg-dock').isVisible());
      await allerSurMaTournee(page);
      await page.waitForTimeout(200);
      check('réel admin : barre à 4 boutons', (await page.locator('.glass-bar__button').count()) === 4);
      check('réel admin : pas de section « AUJOURD\'HUI » (aucune affectation)', (await page.locator('#home-screen .day-section').count()) === 0);
      // Correctif A3 : un compte connecté voit les tournées types de
      // l'entreprise (pas la carte « première utilisation » du mode sans compte).
      const puce = page.locator('#home-screen .pl-tt-chip', { hasText: 'Tournée 1' }).first();
      check('réel admin : tournée type d\'entreprise « Tournée 1 · 3 points »', (await puce.textContent()).includes('Tournée 1') && (await puce.textContent()).includes('3 points'));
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
