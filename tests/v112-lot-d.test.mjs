// V1.1.2 — Lot D : route réelle (D1), position en direct (D2), nom, contact et fiche du point (D3).
// Lancement : PRIME_APP_URL=http://127.0.0.1:8011/ node tests/v112-lot-d.test.mjs
// Captures 390 × 844 et 360 × 780 dans docs/preuves/v1.1.2/.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';
import { createTour, startTour } from '../public/assets/js/live-tour.js';
import { toTourModel } from '../public/assets/js/tour-model.js';

const APP = process.env.PRIME_APP_URL || 'http://127.0.0.1:8000/';
const OUT = join(process.cwd(), 'docs', 'preuves', 'v1.1.2');
const UNAVAILABLE = 'Position indisponible · Activez la localisation pour Safari dans Réglages';
mkdirSync(OUT, { recursive: true });

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK  ' : 'ECHEC'} ${label}${detail !== '' ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
}

// Tournée réelle à Lyon : dépôt à Gerland + 3 points (D1).
const depot = { label: 'Dépôt Gerland, 69007 Lyon', lat: 45.7270, lng: 4.8300 };
const stops = [
  {
    id: 'p1', placeId: 'p1', label: '24 rue Garibaldi, 69003 Lyon', lat: 45.7590, lng: 4.8520,
    nom: 'Franprix Garibaldi', type: 'magasin', enseigne: 'franprix',
    telephone: '04 78 00 00 00', email: 'garibaldi@exemple.fr', informations: 'Code porte 1234 · quai à droite',
    window: { start: '07:00', end: '10:00' },
  },
  { id: 'p2', placeId: 'p2', label: '8 place Bellecour, 69002 Lyon', lat: 45.7577, lng: 4.8320, nom: 'Café Bellecour', type: 'boutique' },
  { id: 'p3', placeId: 'p3', label: '51 cours Vitton, 69006 Lyon', lat: 45.7700, lng: 4.8570, nom: 'Carrefour City Vitton', type: 'magasin', enseigne: 'carrefour-city' },
];

async function api(action, body) {
  const response = await fetch(`${APP}api/?action=${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PrimeLogistics', Origin: new URL(APP).origin },
    body: JSON.stringify(body),
  });
  return response.json();
}

/** Prépare l'appli : chargeur passé, environnement lu sur la page. */
async function boot(page) {
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  return page.evaluate(() => document.body.dataset.env);
}

/** Écrit l'état depuis une page statique de la même origine (offline.html), où l'appli ne
 * tourne pas et ne peut donc pas réécrire son propre état, puis ouvre l'appli. */
async function seed(page, env, { tour = null, live = null }) {
  await page.goto(`${APP}offline.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ env: name, depot: point, stops: items, tour: planned, live: running }) => {
    localStorage.setItem(`prime-logistics-v0:${name}`, JSON.stringify({ depot: point, stops: items, tour: planned }));
    if (running) localStorage.setItem(`prime-logistics-v0:live-tour:${name}`, JSON.stringify(running));
    else localStorage.removeItem(`prime-logistics-v0:live-tour:${name}`);
    // L'installation proposée (capsule persistante) n'a pas sa place dans ces contrôles.
    localStorage.setItem('prime-logistics-v0:installed', '1');
  }, { env, depot, stops, tour, live });
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.evaluate(() => document.querySelector('#app-loader')?.remove());
}

/** Attend qu'un texte apparaisse dans la capsule haute (les messages s'enchaînent). */
async function islandShows(page, text, timeout = 4000) {
  return page.waitForFunction((needle) => (document.querySelector('#island-root')?.textContent ?? '').includes(needle), text, { timeout })
    .then(() => true, () => false);
}

async function openTourScreen(page) {
  await page.evaluate(async () => {
    const { setState, getState } = await import('./assets/js/state.js');
    setState({ screen: 'tour', fitToken: getState().fitToken + 1 });
  });
  await page.waitForSelector('#tour-screen:not([hidden])');
  await page.waitForTimeout(700);
}

/** Tracés dessinés (hors halos) : couleur et pointillés. Leaflet simplifie et découpe le SVG
 * à l'écran, donc le nombre de points se lit dans le plan affiché, pas dans l'attribut `d`. */
function segmentPaths(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('path.route-segment:not(.route-halo)')).map((path) => ({
    stroke: path.getAttribute('stroke'),
    dash: path.getAttribute('stroke-dasharray'),
  })));
}

/** Points par tronçon du plan à l'écran (Tournée prête : state.tour ; en cours : liveTour.plan). */
function planPoints(page) {
  return page.evaluate(async () => {
    const { getState } = await import('./assets/js/state.js');
    const state = getState();
    const plan = state.screen === 'live' ? state.liveTour?.plan : state.tour;
    return (plan?.legs ?? []).map((leg) => (Array.isArray(leg.geometry) ? leg.geometry : leg.geometry?.coordinates ?? []).length);
  });
}

const browser = await webkit.launch();

// ---------------------------------------------------------------- D1 : route réelle
const optimized = await api('optimize', {
  depot,
  stops: stops.map(({ id, label, lat, lng }) => ({ id, label, lat, lng })),
  depart_at: '2026-12-04T05:00:00.000Z',
  return_to_depot: true,
});
const result = optimized.data ?? {};
const legs = Array.isArray(result.legs) ? result.legs : [];
const distance = (a, b) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b[1] - a[1]) * rad) / 2) ** 2
    + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
};
check('D1 API : 4 tronçons (dépôt → 3 points → dépôt)', legs.length === 4, legs.length);
check('D1 API : chaque tronçon > 200 m a plus de 10 points',
  legs.every((leg) => distance(leg.geometry[0], leg.geometry[leg.geometry.length - 1]) <= 200 || leg.geometry.length > 10),
  legs.map((leg) => leg.geometry.length));
check('D1 API : aucun tronçon à 2 points quand le routage répond', legs.every((leg) => leg.geometry.length > 2));
check('D1 API : aucun tronçon approximatif', legs.every((leg) => leg.approximate === false) && result.geometry_approximate === false);
check('D1 API : tronçons dans l’ordre du plan (fin de l’un = début du suivant)',
  legs.slice(1).every((leg, index) => JSON.stringify(leg.geometry[0]) === JSON.stringify(legs[index].geometry.at(-1))));

const ordered = (result.order ?? []).map((index) => stops[index]);
const plan = toTourModel(result, ordered);

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
  const tag = `${viewport.width}x${viewport.height}`;
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    permissions: ['geolocation'], geolocation: { latitude: 45.7480, longitude: 4.8460 },
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const env = await boot(page);

  // Tournée prête : la route suit les rues.
  await seed(page, env, { tour: plan });
  await openTourScreen(page);
  const ready = await segmentPaths(page);
  const readyPoints = await planPoints(page);
  check(`D1 ${tag} Tournée prête : ${legs.length} tracés dessinés`, ready.length === legs.length, ready.length);
  check(`D1 ${tag} Tournée prête : chaque tronçon affiché a plus de 10 points`, readyPoints.length === legs.length && readyPoints.every((count) => count > 10), readyPoints);
  check(`D1 ${tag} Tournée prête : traits pleins, aucun pointillé gris`, ready.every((item) => item.stroke !== '#B9B9BE' && !item.dash), ready);
  await page.screenshot({ path: join(OUT, `d1-tour-prete-route-${tag}.png`) });

  // Tournée en cours rechargée : la géométrie stockée est réaffichée sans nouvel appel.
  const started = startTour(createTour({ depot, plan, stops: ordered }, { id: 'tour-lot-d' }), null);
  const optimizeCalls = [];
  page.on('request', (request) => {
    if (request.url().includes('action=optimize')) optimizeCalls.push(request.url());
  });
  await seed(page, env, { tour: plan, live: started });
  await page.waitForSelector('#live-screen:not([hidden])');
  await page.waitForTimeout(900);
  const live = await segmentPaths(page);
  const livePoints = await planPoints(page);
  check(`D1 ${tag} Tournée en cours rechargée : vraie route réaffichée`, live.length === legs.length && livePoints.every((count) => count > 10)
    && live.every((item) => item.stroke !== '#B9B9BE'), livePoints);
  check(`D1 ${tag} Tournée en cours rechargée : aucun appel optimize`, optimizeCalls.length === 0, optimizeCalls.length);

  // D2 : suivi continu démarré à la réouverture d'une tournée en cours ; point bleu déplacé.
  await page.waitForFunction(() => document.querySelector('.marker-location'), null, { timeout: 10000 }).catch(() => null);
  const where = () => page.evaluate(async () => (await import('./assets/js/map.js')).getPosition());
  const first = await where();
  check(`D2 ${tag} : point bleu affiché à la réouverture de la tournée`, Boolean(first) && Math.abs(first.lat - 45.748) < 1e-4, first);
  check(`D2 ${tag} : suivi continu actif`, await page.evaluate(async () => (await import('./assets/js/geo.js')).isWatchingPosition()));
  await context.setGeolocation({ latitude: 45.7530, longitude: 4.8490 });
  await page.waitForFunction(() => import('./assets/js/map.js').then((module) => Math.abs((module.getPosition()?.lat ?? 0) - 45.753) < 1e-4), null, { timeout: 10000 }).catch(() => null);
  const moved = await where();
  check(`D2 ${tag} : le point bleu suit la position simulée`, Boolean(moved) && Math.abs(moved.lat - 45.753) < 1e-4, moved);

  // Mode « Suivi » : premier toucher → flèche pleine ; glisser la carte → sortie du suivi.
  const button = page.locator('.map-recenter').first();
  await button.tap();
  await page.waitForTimeout(400);
  const following = await button.evaluate((node) => ({ cls: node.classList.contains('is-following'), pressed: node.getAttribute('aria-pressed'), filled: node.querySelector('svg')?.getAttribute('fill') }));
  check(`D2 ${tag} : premier toucher → mode Suivi (flèche pleine)`, following.cls && following.pressed === 'true' && following.filled === 'currentColor', following);
  await context.setGeolocation({ latitude: 45.7560, longitude: 4.8510 });
  await page.waitForTimeout(800);
  const centered = await page.evaluate(async () => {
    const { getPosition } = await import('./assets/js/map.js');
    const position = getPosition();
    const marker = document.querySelector('.marker-location')?.getBoundingClientRect();
    return { position, marker: marker ? { x: marker.x + marker.width / 2, y: marker.y + marker.height / 2 } : null };
  });
  check(`D2 ${tag} : en Suivi, la carte garde le point bleu à l’écran`, Boolean(centered.marker) && centered.marker.x > 0 && centered.marker.x < viewport.width && centered.marker.y > 0, centered.marker);
  await page.screenshot({ path: join(OUT, `d2-tournee-en-cours-point-bleu-${tag}.png`) });
  const box = await page.locator('#map').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 150);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + 190, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await button.evaluate((node) => ({ cls: node.classList.contains('is-following'), filled: node.querySelector('svg')?.getAttribute('fill') }));
  check(`D2 ${tag} : glisser la carte quitte le suivi (flèche vide)`, !after.cls && after.filled === 'none', after);

  // Arrière-plan : suivi suspendu, repris au retour.
  const paused = await page.evaluate(async () => {
    const geo = await import('./assets/js/geo.js');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    const hidden = geo.isWatchingPosition();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    return { hidden, visible: geo.isWatchingPosition() };
  });
  check(`D2 ${tag} : suivi suspendu en arrière-plan puis repris`, paused.hidden === false && paused.visible === true, paused);

  // D3 : fiche du point depuis une ligne d'arrêt (Tournée en cours).
  await page.locator('#live-screen .pl-live-row', { hasText: 'Franprix Garibaldi' }).first().tap();
  await page.waitForSelector('#point-sheet-root:not([hidden]) .pl-ps');
  const sheet = await page.evaluate(() => {
    const root = document.querySelector('#point-sheet-root');
    const groups = Array.from(root.querySelectorAll('.pl-ps__group-title')).map((node) => node.textContent);
    const rows = Object.fromEntries(Array.from(root.querySelectorAll('.pl-ps__row')).map((row) => [
      row.querySelector('.pl-ps__label')?.textContent, row.querySelector('.pl-ps__value')?.textContent,
    ]));
    const title = root.querySelector('.pl-ps__title');
    return {
      title: title?.textContent,
      titleSize: getComputedStyle(title).fontSize,
      titleWeight: getComputedStyle(title).fontWeight,
      subtitle: root.querySelector('.pl-ps__subtitle')?.textContent,
      groups,
      rows,
      call: root.querySelector('a[aria-label="Appeler"]')?.getAttribute('href'),
      mail: root.querySelector('a[aria-label="Écrire"]')?.getAttribute('href'),
      go: Boolean(Array.from(root.querySelectorAll('button')).find((node) => node.textContent.includes('Y aller'))),
    };
  });
  check(`D3 ${tag} fiche : titre = nom, 22 px / 700`, sheet.title === 'Franprix Garibaldi' && sheet.titleSize === '22px' && Number(sheet.titleWeight) === 700, sheet);
  check(`D3 ${tag} fiche : sous-titre type · enseigne`, sheet.subtitle === 'Magasin · Franprix', sheet.subtitle);
  check(`D3 ${tag} fiche : groupes Livraison puis Contact`, JSON.stringify(sheet.groups) === JSON.stringify(['Livraison', 'Contact']), sheet.groups);
  check(`D3 ${tag} fiche : adresse, créneau, durée et statut`, sheet.rows.Adresse === stops[0].label && sheet.rows['Créneau'] === '7h–10h'
    && /min$/.test(sheet.rows['Durée sur place'] ?? '') && Boolean(sheet.rows.Statut), sheet.rows);
  check(`D3 ${tag} fiche : Appeler (tel:) et Écrire (mailto:)`, sheet.call === 'tel:0478000000' && sheet.mail === 'mailto:garibaldi@exemple.fr', [sheet.call, sheet.mail]);
  check(`D3 ${tag} fiche : informations et bouton « Y aller »`, sheet.rows.Informations === stops[0].informations && sheet.go);
  check(`D3 ${tag} fiche : les boutons d’action ne sont pas doublés`, (await page.locator('#point-sheet-root button', { hasText: /Arrivé|Terminé|Échec/ }).count()) === 0);
  await page.screenshot({ path: join(OUT, `d3-fiche-du-point-${tag}.png`) });
  await page.locator('#point-sheet-root .pl-ps__close').tap();
  check(`D3 ${tag} fiche : fermeture par la croix`, await page.locator('#point-sheet-root').isHidden());

  // Fiche sans contact : groupe Contact absent.
  await page.locator('#live-screen .pl-live-row', { hasText: 'Café Bellecour' }).first().tap();
  await page.waitForSelector('#point-sheet-root:not([hidden]) .pl-ps');
  check(`D3 ${tag} fiche sans contact : groupe Contact masqué`, (await page.locator('#point-sheet-root .pl-ps__group-title', { hasText: 'Contact' }).count()) === 0);
  // Glisser vers le bas pour fermer.
  const head = await page.locator('#point-sheet-root .pl-ps__head').boundingBox();
  await page.mouse.move(head.x + 40, head.y + 10);
  await page.mouse.down();
  await page.mouse.move(head.x + 40, head.y + 200, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  check(`D3 ${tag} fiche : fermeture en glissant vers le bas`, await page.locator('#point-sheet-root').isHidden());

  // Marqueur de la carte → fiche.
  const sheetTop = await page.evaluate(() => document.querySelector('#live-screen .sheet, #live-screen [class*="sheet"]')?.getBoundingClientRect().top ?? 400);
  // Marqueur d'arrêt visible au-dessus du panneau et non recouvert : le point bleu, posé ici
  // tout près des arrêts par la position simulée, est masqué le temps de ce contrôle.
  await page.addStyleTag({ content: '.marker-location { display: none !important; }' });
  const target = await page.evaluate((limit) => Array.from(document.querySelectorAll('.leaflet-marker-icon'))
    .filter((node) => node.querySelector('.marker-stop'))
    .map((node) => {
      const rect = node.getBoundingClientRect();
      const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      return { ...point, free: node.contains(document.elementFromPoint(point.x, point.y)) };
    })
    .find((point) => point.free && point.y > 120 && point.y < limit - 10), sheetTop);
  if (target) await page.touchscreen.tap(target.x, target.y);
  await page.waitForSelector('#point-sheet-root:not([hidden]) .pl-ps', { timeout: 5000 }).catch(() => null);
  check(`D3 ${tag} : toucher un marqueur ouvre la fiche`, await page.locator('#point-sheet-root').isVisible());
  await page.keyboard.press('Escape');

  // Liste de la tournée en cours : ligne 1 = nom (16 px), ligne 2 = adresse (13 px gris).
  const rowStyle = await page.evaluate(() => {
    const row = Array.from(document.querySelectorAll('#live-screen .pl-live-row')).find((node) => node.textContent.includes('Café Bellecour'));
    const label = row?.querySelector('.pl-order__label');
    const address = row?.querySelector('.pl-order__addr');
    const nameBox = label?.getBoundingClientRect();
    const addressBox = address?.getBoundingClientRect();
    return {
      name: label?.firstChild?.textContent?.trim(),
      nameSize: label ? getComputedStyle(label).fontSize : null,
      address: address?.textContent,
      addressSize: address ? getComputedStyle(address).fontSize : null,
      addressColor: address ? getComputedStyle(address).color : null,
      belowName: Boolean(nameBox && addressBox && addressBox.top >= nameBox.top + 15),
    };
  });
  check(`D3 ${tag} liste : ligne 1 = nom (16 px), ligne 2 = adresse (13 px gris)`, rowStyle.name === 'Café Bellecour' && rowStyle.nameSize === '16px'
    && rowStyle.address === stops[1].label && rowStyle.addressSize === '13px' && rowStyle.belowName && rowStyle.addressColor !== 'rgb(28, 28, 30)', rowStyle);

  // D1 dernier recours : routage injoignable → pointillés gris + capsule, jamais de trait plein.
  const approximatePlan = {
    ...plan,
    legs: plan.legs.map((leg) => {
      const points = leg.geometry.coordinates;
      return { ...leg, geometry: { type: 'LineString', coordinates: [points[0], points[points.length - 1]] }, approximate: true };
    }),
  };
  await seed(page, env, { tour: approximatePlan });
  await openTourScreen(page);
  const grey = await segmentPaths(page);
  check(`D1 ${tag} réseau indisponible : tracés en pointillés gris`, grey.length === legs.length && grey.every((item) => item.stroke === '#B9B9BE' && item.dash), grey);
  check(`D1 ${tag} réseau indisponible : aucun trait droit plein`, grey.every((item) => item.dash));
  check(`D1 ${tag} réseau indisponible : capsule « Tracé approximatif, réseau indisponible »`, await islandShows(page, 'Tracé approximatif, réseau indisponible'));

  check(`${tag} : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
  await context.close();
}

// ---------------------------------------------------------------- D2 : position refusée
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const deny = (success, error) => setTimeout(() => error?.({ code: 1, message: 'denied' }), 20);
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: deny, watchPosition: (s, e) => { deny(s, e); return 7; }, clearWatch: () => undefined },
    });
  });
  const env = await boot(page);
  const started = startTour(createTour({ depot, plan, stops: ordered }, { id: 'tour-refus' }), null);
  await seed(page, env, { tour: plan, live: started });
  await page.waitForSelector('#live-screen:not([hidden])');
  check('D2 refus : capsule « Position indisponible · Activez la localisation… »', await islandShows(page, UNAVAILABLE));
  await page.locator('.map-recenter').first().tap();
  await page.waitForTimeout(500);
  const count = await page.evaluate((text) => Array.from(document.querySelectorAll('#island-root *')).filter((node) => node.childElementCount === 0 && node.textContent.includes(text)).length, UNAVAILABLE);
  check('D2 refus : une seule capsule, pas de boucle d’erreurs', count <= 1, count);
  await context.close();
}

// ---------------------------------------------------------------- D3 : popup « Ajouter un point »
for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
  const tag = `${viewport.width}x${viewport.height}`;
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(/action=(search_addresses|resolve_address|reverse_geocode)/, async (route) => {
    const results = route.request().url().includes('reverse_geocode')
      ? []
      : [{ label: '24 Rue Garibaldi', secondary: '69003 Lyon', full_label: '24 Rue Garibaldi, 69003 Lyon', source: 'photon', lat: 45.759, lng: 4.852 }];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { results, source: 'photon', cached: false, count: results.length } }) });
  });
  const env = await boot(page);
  await page.evaluate(() => {
    localStorage.clear();
    indexedDB.deleteDatabase('prime-logistics-places');
  });
  await seed(page, env, {});
  await page.evaluate(async () => (await import('./assets/js/screens/addpoint.js')).openAddPoint({ context: 'day' }));
  await page.waitForSelector('#addpoint-screen:not([hidden])');

  const order = await page.evaluate(() => Array.from(document.querySelectorAll('#addpoint-screen .pl-section__title'))
    .map((node) => node.textContent.trim()).filter(Boolean));
  const nameIndex = order.findIndex((text) => text.startsWith('Nom du point'));
  const typeIndex = order.findIndex((text) => text === 'Type');
  const contactIndex = order.findIndex((text) => text.startsWith('Contact'));
  check(`D3 ${tag} popup : Nom du point, puis Type…, puis Contact (facultatif)`, nameIndex >= 0 && nameIndex < typeIndex && typeIndex < contactIndex, order);
  const add = page.locator('#addpoint-screen .sheet-footer .pl-btn', { hasText: 'Ajouter à la tournée' });
  check(`D3 ${tag} popup : bouton grisé tant que le nom est vide`, (await add.getAttribute('aria-disabled')) === 'true');

  await page.locator('#addpoint-input').fill('24 rue Garibaldi Lyon');
  await page.locator('#addpoint-input').press('Enter');
  await page.waitForFunction(() => document.querySelector('#addpoint-name')?.value !== '', null, { timeout: 8000 }).catch(() => null);
  const proposed = await page.locator('#addpoint-name').inputValue();
  check(`D3 ${tag} popup : nom proposé enseigne + rue pour un magasin`, /Garibaldi/.test(proposed), proposed);
  await page.locator('#addpoint-screen .pl-chip', { hasText: 'Franprix' }).first().tap().catch(() => null);
  const withShop = await page.locator('#addpoint-name').inputValue();
  check(`D3 ${tag} popup : « Franprix Garibaldi » après choix de l’enseigne`, withShop === 'Franprix Garibaldi', withShop);

  await page.locator('#addpoint-name').fill('');
  // Bouton grisé mais touchable (aria-disabled) : Playwright exige `force` pour le toucher.
  await add.tap({ force: true });
  await page.waitForTimeout(200);
  const error = await page.locator('#addpoint-screen .pl-ap__error').textContent();
  check(`D3 ${tag} popup : toucher sans nom → « Donnez un nom au point »`, error === 'Donnez un nom au point' && (await page.locator('#addpoint-screen .pl-ap__error').isVisible()), error);
  check(`D3 ${tag} popup : rien n’est ajouté sans nom`, await page.locator('#addpoint-screen').isVisible());

  await page.locator('#addpoint-name').fill('Franprix Garibaldi');
  const phone = page.locator('#addpoint-screen input[type="tel"]');
  check(`D3 ${tag} popup : clavier téléphone et e-mail`, (await phone.getAttribute('inputmode')) === 'tel'
    && (await page.locator('#addpoint-screen input[type="email"]').getAttribute('inputmode')) === 'email');
  await phone.fill('12');
  check(`D3 ${tag} popup : « Numéro inhabituel » en gris, sans bloquer`, await page.locator('#addpoint-screen .pl-ap__hint', { hasText: 'Numéro inhabituel' }).isVisible());
  await phone.fill('04 78 00 00 00');
  check(`D3 ${tag} popup : numéro français accepté`, await page.locator('#addpoint-screen .pl-ap__hint', { hasText: 'Numéro inhabituel' }).isHidden());
  await page.locator('#addpoint-screen input[type="email"]').fill('garibaldi@exemple.fr');
  await page.locator('#addpoint-screen textarea').fill('Code porte 1234 · quai à droite');
  check(`D3 ${tag} popup : informations 3 lignes, 500 caractères`, (await page.locator('#addpoint-screen textarea').getAttribute('rows')) === '3'
    && (await page.locator('#addpoint-screen textarea').getAttribute('maxlength')) === '500');
  await page.locator('#addpoint-screen .pl-ap__contact').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, `d3-ajouter-un-point-contact-${tag}.png`) });
  await add.tap({ force: true });
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 8000 }).catch(() => null);

  const saved = await page.evaluate(async () => {
    const { getState } = await import('./assets/js/state.js');
    const { getPlaces } = await import('./assets/js/storage.js');
    const stop = getState().stops.at(-1);
    const place = (await getPlaces()).find((item) => item.id === stop?.placeId);
    return {
      stop: stop && { nom: stop.nom, telephone: stop.telephone, email: stop.email, informations: stop.informations },
      place: place && { nom: place.nom, telephone: place.telephone, email: place.email, informations: place.informations },
    };
  });
  const expected = { nom: 'Franprix Garibaldi', telephone: '04 78 00 00 00', email: 'garibaldi@exemple.fr', informations: 'Code porte 1234 · quai à droite' };
  check(`D3 ${tag} : nom et contact sur l’arrêt du jour`, JSON.stringify(saved.stop) === JSON.stringify(expected), saved.stop);
  check(`D3 ${tag} : nom et contact enregistrés sur le lieu (carnet)`, JSON.stringify(saved.place) === JSON.stringify(expected), saved.place);

  // Lieu connu : ressaisie inutile la fois suivante.
  await page.evaluate(async () => {
    const { getPlaces } = await import('./assets/js/storage.js');
    const place = (await getPlaces())[0];
    await (await import('./assets/js/screens/addpoint.js')).openAddPoint({ context: 'day', placeId: place.id });
  });
  await page.waitForSelector('#addpoint-screen:not([hidden])');
  check(`D3 ${tag} : lieu connu → nom et téléphone pré-remplis`, (await page.locator('#addpoint-name').inputValue()) === 'Franprix Garibaldi'
    && (await page.locator('#addpoint-screen input[type="tel"]').inputValue()) === '04 78 00 00 00');

  check(`${tag} popup : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
  await context.close();
}

await browser.close();
console.log(`\nLOT D : ${failures} échec(s)`);
if (failures > 0) process.exitCode = 1;
