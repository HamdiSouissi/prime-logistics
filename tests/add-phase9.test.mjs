// Phase 9 — écran Ajouter sur iPhone : carnet local, recherche fusionnée et scan caméra.
// Prérequis : serveur local sur http://localhost:8000 et WebKit installé.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'phase9');
const WIDTHS = [360, 390];
const HEIGHT = 844;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
);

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
  for (const width of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height: HEIGHT },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      // Le service worker intercepte /api : le neutraliser pour focaliser le test sur l'UI.
      serviceWorkers: 'block',
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`${width}px : ${error.message}`));

    let searchCalls = 0;
    let geocodeCalls = 0;
    let scanPayloadLength = 0;
    await page.route('**/api/**', async (route) => {
      const url = route.request().url();
      if (url.includes('action=search_addresses')) {
        searchCalls += 1;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            data: {
              cached: false,
              count: 2,
              results: [
                {
                  label: 'Orly Terminal 3', secondary: '94390 Orly', source: 'ign',
                  lat: 48.72625, lng: 2.36525, type: 'poi',
                },
                {
                  label: 'Parme Via Garibaldi', secondary: '43121 Parme', source: 'photon',
                  lat: 44.801, lng: 10.329, type: 'house',
                },
              ],
            },
          }),
        });
        return;
      }
      if (url.includes('action=geocode')) geocodeCalls += 1;
      if (url.includes('action=scan_address')) {
        const payload = route.request().postData() ?? '';
        scanPayloadLength = payload.length;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            data: {
              found: true,
              rawText: 'Mme Dupont — 12 rue de la Paiz 75002 Paris',
              address: '12 Rue de la Paix 75002 Paris',
              corrected: true,
              confidence: 0.86,
              alternatives: ['12 Rue de la Paix, Paris'],
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({
        depot: { label: 'Dépôt · Lyon 2e', lat: 45.764, lng: 4.835 },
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

    const geometry = await page.evaluate(() => {
      const camera = document.querySelector('#add-screen .field-camera');
      const rect = camera?.getBoundingClientRect();
      return {
        role: document.querySelector('#address-input')?.getAttribute('role'),
        expanded: document.querySelector('#address-input')?.getAttribute('aria-expanded'),
        cameraSize: rect ? Math.min(rect.width, rect.height) : 0,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        roleList: document.querySelector('#address-suggestions')?.getAttribute('role'),
      };
    });
    check(`${width}px champ accessible et caméra 44 px`,
      geometry.role === 'combobox' && geometry.roleList === 'listbox'
        && geometry.cameraSize >= 44 && geometry.overflowX <= 0,
      JSON.stringify(geometry));

    const input = page.locator('#address-input');
    await input.fill('or');
    await page.waitForFunction(() => document.querySelectorAll('#address-suggestions li').length > 0);
    const local = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#address-suggestions li'));
      return {
        labels: rows.map((node) => node.textContent ?? ''),
        heights: rows.map((node) => Math.round(node.getBoundingClientRect().height)),
      };
    });
    check(`${width}px carnet local dès 2 lettres, sans appel réseau`,
      local.labels.some((text) => text.includes('Aéroport Orly Terminal 3'))
        && local.labels.some((text) => text.includes('utilisé 1 fois')) && searchCalls === 0,
      `${local.labels.join(' | ')} / appels ${searchCalls}`);
    check(`${width}px cibles tactiles ≥ 44 px`, Math.min(...local.heights) >= 44, local.heights.join(','));
    await page.screenshot({ path: join(OUTPUT, `ajouter-carnet-${width}.png`) });

    await input.fill('orly terminal 3');
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('#address-suggestions li'))
        .some((node) => (node.textContent ?? '').includes('Parme Via Garibaldi')),
      null,
      { timeout: 8000 }
    );
    const network = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#address-suggestions li'));
      return {
        labels: rows.map((node) => node.textContent ?? ''),
        searchCalls: 0,
      };
    });
    check(`${width}px réseau fusionné et dédupliqué au carnet à moins de 50 m`,
      searchCalls >= 1 && network.labels.some((text) => text.includes('Parme Via Garibaldi'))
        && network.labels.every((text) => !text.trim().startsWith('Orly Terminal 3'))
        && network.labels.some((text) => text.includes('Photon')),
      `${network.labels.join(' | ')} / appels ${searchCalls}`);

    await page.locator('#address-suggestions li').first().click();
    const chosen = await page.evaluate(() => ({
      value: document.querySelector('#address-input')?.value ?? '',
      hidden: document.querySelector('#add-screen .autocomplete')?.hidden,
    }));
    check(`${width}px choix sans second géocodage`,
      chosen.value.includes('Orly') && chosen.hidden === true && geocodeCalls === 0,
      `${chosen.value} / géocodages ${geocodeCalls}`);

    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Scanner une adresse' }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles({ name: 'etiquette.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('.scan-card');
    const scan = await page.evaluate(() => ({
      title: document.querySelector('.scan-card__title')?.textContent ?? '',
      choices: document.querySelectorAll('.scan-card__choice').length,
      actions: Array.from(document.querySelectorAll('.scan-actions button')).map((node) => node.textContent),
      island: document.querySelector('#island-root')?.textContent ?? '',
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }));
    check(`${width}px scan vérifiable avant ajout, en capsule haute`,
      scan.title.includes('Corrigé par l’IA') && scan.choices === 2
        && scan.actions.includes('Ajouter à la tournée') && scan.island.includes('Adresse lue')
        && scan.overflowX <= 0 && scanPayloadLength > 0 && scanPayloadLength < 2_700_000,
      `${scan.title} / ${scan.choices} choix / image ${scanPayloadLength} octets`);
    await page.screenshot({ path: join(OUTPUT, `ajouter-scan-${width}.png`) });

    await context.close();
  }

  check('aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
}

writeFileSync(join(OUTPUT, 'resultats.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(`${results.length} contrôles, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
