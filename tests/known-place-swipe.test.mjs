// Correctifs Phase 9 — gestes sur une suggestion du carnet : glisser, annulation et menu accessible.
// Prérequis : serveur local sur http://localhost:8000 et WebKit installé.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'phase9');
const results = [];
let failures = 0;

function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  const line = `${ok ? 'OK  ' : 'ECHEC'} ${label}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
}

const browser = await webkit.launch();
mkdirSync(OUTPUT, { recursive: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  serviceWorkers: 'block',
});
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

try {
  await page.route('**/api/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, data: { cached: false, count: 0, results: [] } }),
    });
  });
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({
      depot: { label: 'Dépôt · Paris', lat: 48.8566, lng: 2.3522 },
      stops: [],
      tour: null,
    }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => document.querySelector('#app-loader')?.classList.contains('is-exiting'),
    null,
    { timeout: 45000 }
  );
  await page.evaluate(async () => {
    const storage = await import('/assets/js/storage.js');
    await storage.clearPlaces();
    await storage.rememberPlace({
      label: 'Aéroport Orly Terminal 3',
      secondary: '94390 Orly',
      lat: 48.7262,
      lng: 2.3652,
      source: 'ign',
    });
  });
  // V1.1 : la recherche ouvre la popup « Ajouter un point » ; la caméra mène
  // à l'écran Ajout (scan V1.0 conservé).
  await page.getByRole('button', { name: 'Rechercher une adresse' }).click();
  await page.waitForSelector('#addpoint-screen:not([hidden]) #addpoint-input');
  await page.locator('#addpoint-screen .pl-ap__camera').click();
  await page.waitForSelector('#add-screen:not([hidden]) #address-input');
  const clearIsland = () => page.evaluate(async () => {
    const { clearIsland } = await import('/assets/js/ui/island.js');
    clearIsland();
  });
  await clearIsland();
  await page.locator('#address-input').fill('or');

  const option = page.locator('#address-suggestions li.autocomplete__option--known');
  await option.waitFor({ state: 'visible', timeout: 10000 });
  const places = async () => page.evaluate(async () => {
    const storage = await import('/assets/js/storage.js');
    return (await storage.getPlaces()).map((place) => ({ label: place.label, pinned: place.pinned === true }));
  });
  const drag = async (distance) => {
    const box = await option.boundingBox();
    const y = box.y + box.height / 2;
    const start = box.x + box.width / 2;
    await page.mouse.move(start, y);
    await page.mouse.down();
    await page.mouse.move(start + distance, y, { steps: 6 });
  };

  await drag(-90);
  check('glisser gauche : indicateur suppression rouge', await option.getAttribute('data-swipe') === 'delete');
  const red = await option.evaluate((node) => getComputedStyle(node).backgroundColor);
  check('glisser gauche : fond rouge', red === 'rgb(255, 244, 244)', red);
  await page.mouse.up();
  check('glisser gauche : lieu supprimé', (await places()).length === 0);
  await page.waitForFunction(
    () => document.querySelector('#island-root')?.innerText.includes('Lieu supprimé') === true,
    null,
    { timeout: 5000 }
  );
  const islandText = await page.locator('#island-root').innerText();
  const islandButtons = await page.locator('#island-root button').allTextContents();
  check('capsule : suppression annulable 5 s', islandText.includes('Lieu supprimé')
    && islandButtons.includes('Annuler'), `${islandText} | ${islandButtons.join(',')}`);
  await page.locator('#island-root button', { hasText: 'Annuler' }).click();
  check('annulation : lieu restauré', (await places()).length === 1);

  await clearIsland();
  await page.locator('#address-input').fill('or');
  await option.waitFor({ state: 'visible', timeout: 10000 });
  await drag(90);
  check('glisser droite : indicateur épinglage', await option.getAttribute('data-swipe') === 'pin');
  await page.mouse.up();
  check('glisser droite : lieu épinglé', (await places())[0]?.pinned === true);
  await page.waitForFunction(
    () => document.querySelector('#island-root')?.innerText.includes('Lieu épinglé') === true,
    null,
    { timeout: 5000 }
  );
  check('capsule : épinglage confirmé', await page.getByText('Lieu épinglé').isVisible());

  await clearIsland();
  await page.locator('#address-input').fill('or');
  await option.waitFor({ state: 'visible', timeout: 10000 });
  await drag(90);
  await page.mouse.up();
  check('glisser droite : lieu désépinglé', (await places())[0]?.pinned === false);

  await clearIsland();
  await page.locator('#address-input').fill('or');
  await option.waitFor({ state: 'visible', timeout: 10000 });
  const menu = page.locator('#address-suggestions .autocomplete__menu');
  await menu.click();
  check('menu accessible : boutons Épingler et Supprimer', await page.getByRole('button', { name: 'Épingler' }).isVisible()
    && await page.getByRole('button', { name: 'Supprimer' }).isVisible());
  await page.getByRole('button', { name: 'Épingler' }).click();
  check('menu : épinglage appliqué', (await places())[0]?.pinned === true);

  await clearIsland();
  await page.locator('#address-input').fill('or');
  await option.waitFor({ state: 'visible', timeout: 10000 });
  const box = await option.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  check('appui long : menu ouvert sans action', await menu.getAttribute('aria-expanded') === 'true'
    && (await places())[0]?.pinned === true);
  await page.mouse.up();

  await clearIsland();
  await page.locator('#address-input').fill('or');
  await option.waitFor({ state: 'visible', timeout: 10000 });
  await option.click();
  check('clic simple : suggestion sélectionnée sans action', await page.locator('#address-input').inputValue() === 'Aéroport Orly Terminal 3');
  check('aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
} catch (error) {
  check('scénario complet', false, error.message);
} finally {
  writeFileSync(join(OUTPUT, 'swipe-resultats.json'), JSON.stringify({ results, failures }, null, 2));
  await context.close();
  await browser.close();
}

process.exit(failures === 0 ? 0 : 1);
