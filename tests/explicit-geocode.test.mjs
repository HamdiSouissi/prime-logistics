// Nominatim conforme : aucune requête finale pendant la frappe, uniquement après validation explicite.
// Prérequis : serveur local sur http://localhost:8000 et WebKit installé.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'phase9');
const QUERY = '12 via garibaldi parma';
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
const errors = [];

try {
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
  page.on('pageerror', (error) => errors.push(error.message));

  let typingCalls = 0;
  let resolveCalls = 0;
  let searchCalls = 0;
  let explicitStarted = false;
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('action=search_addresses')) {
      searchCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, data: { results: [], cached: false, count: 0 } }),
      });
      return;
    }
    if (url.includes('action=resolve_address')) {
      resolveCalls += 1;
      if (!explicitStarted) typingCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          data: {
            results: [{
              label: 'Via Giuseppe Garibaldi', secondary: '43121 Parma', source: 'photon',
              lat: 44.8077, lng: 10.3295,
            }],
            source: 'photon', cached: false, count: 1,
          },
        }),
      });
      return;
    }
    if (url.includes('action=geocode')) {
      if (!explicitStarted) typingCalls += 1;
    }
    await route.continue();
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
    const { clearIsland } = await import('/assets/js/ui/island.js');
    clearIsland();
    const storage = await import('/assets/js/storage.js');
    await storage.clearPlaces();
  });
  // V1.1 : le champ de recherche ouvre la popup « Ajouter un point » ; l'écran
  // Ajout reste accessible via la caméra (scan) de la popup.
  await page.getByRole('button', { name: 'Rechercher une adresse' }).click();
  await page.waitForSelector('#addpoint-screen:not([hidden]) #addpoint-input');
  await page.locator('#addpoint-screen .pl-ap__camera').click();
  await page.waitForSelector('#add-screen:not([hidden]) #address-input');

  await page.locator('#address-input').pressSequentially(QUERY, { delay: 380 });
  await page.waitForFunction(() => document.querySelectorAll('#address-suggestions li').length > 0);
  check('frappe : recherche réseau effectuée', searchCalls >= 1, `${searchCalls} appel(s)`);
  check('frappe : aucun géocodage final', typingCalls === 0 && resolveCalls === 0, `${typingCalls} appel(s)`);

  explicitStarted = true;
  await page.locator('#address-input').press('Enter');
  const chosen = page.getByText('Via Giuseppe Garibaldi').first();
  await chosen.waitFor({ state: 'visible', timeout: 10000 });
  check('Entrée : un seul appel de résolution', resolveCalls === 1, `${resolveCalls} appel(s)`);
  check('Entrée : résultat sélectionné sans second géocodage', await chosen.isVisible() && resolveCalls === 1);

  await page.evaluate(async () => {
    const { clearIsland } = await import('/assets/js/ui/island.js');
    clearIsland();
  });
  await page.locator('#address-input').fill('');
  await page.locator('#address-input').pressSequentially(QUERY, { delay: 380 });
  const free = page.locator('#address-suggestions li.autocomplete__option').filter({ hasText: 'Utiliser' });
  await free.waitFor({ state: 'visible', timeout: 10000 });
  await free.click();
  await page.getByText('Via Giuseppe Garibaldi').first().waitFor({ state: 'visible', timeout: 10000 });
  check('« Utiliser » : résolution explicite supplémentaire', resolveCalls === 2, `${resolveCalls} appel(s)`);
  check('aucune erreur JavaScript', errors.length === 0, errors.join(' | '));

  writeFileSync(
    join(OUTPUT, 'explicit-resultats.json'),
    JSON.stringify({ date: new Date().toISOString(), query: QUERY, checks: results, errors }, null, 2)
  );
} finally {
  await browser.close();
}

console.log(`${results.length} assertions, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
