// Reproduction iPhone PWA : appui tactile sur « Définir mon dépôt » et retour « Annuler ».
// Prérequis : WebKit Playwright installé ; le serveur local est lancé par support/app-server.mjs.
// Aucun click() JS ni dispatch : toutes les actions sont de vrais taps Playwright.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

// Port dédié : localhost:8000 est occupé ici par un tableau de bord étranger.
const APP_URL = process.env.PRIME_APP_URL || 'http://127.0.0.1:8123/';
// Import dynamique : app-server.mjs lit PRIME_APP_URL dès son évaluation.
process.env.PRIME_APP_URL = APP_URL;
await import('./support/app-server.mjs');
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'depot-touch');
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
];
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
);

const results = [];
const consoleErrors = [];
const pageErrors = [];
let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  const line = `${ok ? 'OK  ' : 'ECHEC'} ${label}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
}

/** Évite que les tuiles distantes polluent la console : seul le serveur applicatif est réel. */
async function isolateNetwork(page) {
  const origin = new URL(APP_URL).origin;
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(origin)) return route.continue();
    if (/\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(url)) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    }
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
  });
}

/** Attente d'un état réellement affiché, sans repli sur l'état interne de l'application. */
async function waitVisible(page, fn) {
  return page.waitForFunction(fn, null, { timeout: 3000 }).then(() => true, () => false);
}

const browser = await webkit.launch();
mkdirSync(OUTPUT, { recursive: true });

try {
  for (const viewport of VIEWPORTS) {
    const label = `${viewport.width}×${viewport.height}`;
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      // Une PWA installée n'utilise pas le cache du navigateur classique.
      serviceWorkers: 'block',
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(`${label} pageerror : ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(`${label} console : ${message.text()}`);
    });
    await isolateNetwork(page);

    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      const empty = JSON.stringify({ depot: null, stops: [], tour: null });
      localStorage.setItem('prime-logistics-v0:prod', empty);
      localStorage.setItem('prime-logistics-v0:dev', empty);
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => document.querySelector('#app-loader')?.classList.contains('is-exiting'),
      null,
      { timeout: 45000 }
    );
    // iPhone avec encoche : 47 px en haut, 34 px en bas.
    await page.addStyleTag({
      content: ':root { --safe-top: 47px !important; --safe-bottom: 34px !important; }',
    });

    const safe = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        top: Number.parseFloat(style.getPropertyValue('--safe-top')),
        bottom: Number.parseFloat(style.getPropertyValue('--safe-bottom')),
      };
    });
    check(`${label} safe-area iPhone simulée`, safe.top === 47 && safe.bottom === 34, JSON.stringify(safe));

    const homeVisible = await page.locator('#home-screen').isVisible();
    check(`${label} accueil affiché sans dépôt`, homeVisible);
    // V1.1 : le dépôt quitte le pied d'accueil ; la ligne « Régler le dépôt » ouvre les Réglages.
    const depotRow = page.getByRole('button', { name: 'Régler le dépôt', exact: true });
    const depotRowCount = await depotRow.count();
    check(`${label} ligne « Régler le dépôt » présente`, depotRowCount === 1, `count=${depotRowCount}`);

    const homeState = await page.evaluate(() => {
      const plan = document.querySelector('#home-screen .btn--plan');
      return {
        planDisabled: plan?.disabled === true,
        planText: (plan?.textContent ?? '').trim(),
      };
    });
    check(`${label} planification grisée sans dépôt`,
      homeState.planDisabled && homeState.planText.includes('Planifier ma tournée'), JSON.stringify(homeState));

    const point = await page.evaluate(() => {
      const target = Array.from(document.querySelectorAll('#home-screen button'))
        .find((node) => (node.getAttribute('aria-label') ?? '').trim() === 'Régler le dépôt');
      if (!target) return null;
      const rect = target.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      const hit = document.elementFromPoint(x, y);
      return {
        x,
        y,
        hitIsButton: Boolean(hit && (hit === target || target.contains(hit))),
        hitTag: hit?.tagName ?? null,
        hitText: (hit?.textContent ?? '').trim().slice(0, 60),
        rect: { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) },
      };
    });
    check(`${label} centre de la ligne libre (elementFromPoint)`, Boolean(point?.hitIsButton), JSON.stringify(point));

    // Vrai appui tactile : aucune synthèse de click, aucun dispatch JS.
    let opened = false;
    if (point) {
      await page.touchscreen.tap(point.x, point.y);
      opened = await waitVisible(page, () => {
        const screen = document.querySelector('#settings-screen');
        return Boolean(screen && !screen.hidden && screen.querySelector('.settings-sheet'));
      });
    }
    check(`${label} tap ouvre les Réglages`, opened);

    const settled = await waitVisible(page, () => {
      const sheet = document.querySelector('#settings-screen .settings-sheet');
      const row = sheet?.querySelector('.pl-vrow__title');
      // Le panneau garde une transform de position : on attend seulement son affichage complet.
      return Boolean(sheet && row && sheet.getBoundingClientRect().height > 300);
    });
    check(`${label} panneau Réglages stabilisé`, settled);
    await page.screenshot({ path: join(OUTPUT, `depot-apres-tap-${label}.png`) });

    const depotSetting = await page.evaluate(() => {
      const target = Array.from(document.querySelectorAll('#settings-screen .pl-vrow'))
        .find((node) => (node.querySelector('.pl-vrow__title')?.textContent ?? '').trim() === 'Dépôt');
      if (!target) return null;
      const rect = target.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    });
    let addOpened = false;
    if (depotSetting) {
      await page.touchscreen.tap(depotSetting.x, depotSetting.y);
      addOpened = await waitVisible(page, () => {
        const screen = document.querySelector('#add-screen');
        return Boolean(screen && !screen.hidden && screen.querySelector('.add-sheet'));
      });
    }
    check(`${label} ligne Dépôt ouvre l'écran de saisie`, addOpened);
    const view = await page.evaluate(() => {
      const screen = document.querySelector('#add-screen');
      const sheet = screen?.querySelector('.add-sheet');
      const input = sheet?.querySelector('#address-input');
      const sheetRect = sheet?.getBoundingClientRect();
      const inputRect = input?.getBoundingClientRect();
      const width = window.innerWidth;
      const height = window.innerHeight;
      const inside = (rect) => Boolean(rect && rect.width > 0 && rect.height > 0
        && rect.top >= -1 && rect.left >= -1 && rect.bottom <= height + 1 && rect.right <= width + 1);
      return {
        title: sheet?.querySelector('h2')?.textContent?.trim() ?? '',
        sheetInViewport: inside(sheetRect),
        inputInViewport: inside(inputRect),
        sheet: sheetRect ? {
          top: Math.round(sheetRect.top),
          bottom: Math.round(sheetRect.bottom),
          height: Math.round(sheetRect.height),
        } : null,
        viewport: { width, height },
        focused: Boolean(input && document.activeElement === input),
        active: (() => {
          const node = document.activeElement;
          return node ? `${node.tagName}${node.id ? `#${node.id}` : ''}` : 'none';
        })(),
        buttons: Array.from(sheet?.querySelectorAll('button') ?? [])
          .map((node) => (node.getAttribute('aria-label') ?? node.textContent ?? '').trim())
          .filter(Boolean),
      };
    });
    check(`${label} feuille de dépôt visible dans le viewport`,
      view.title === 'Adresse du dépôt' && view.sheetInViewport && view.inputInViewport, JSON.stringify(view));
    check(`${label} panneau de saisie à 70 % du viewport`,
      Boolean(view.sheet) && Math.abs(view.sheet.height - Math.round(view.viewport.height * 0.7)) <= 2,
      JSON.stringify({ sheet: view.sheet, viewport: view.viewport }));
    check(`${label} champ « Adresse de livraison » focusé`, view.focused, `actif=${view.active}`);

    // Fermeture de la feuille de dépôt puis retour à l'accueil.
    const closeAdd = page.getByRole('button', { name: 'Fermer', exact: true }).first();
    if (await closeAdd.count() === 1) await closeAdd.tap();
    const backSettings = await waitVisible(page, () => {
      const settings = document.querySelector('#settings-screen');
      return Boolean(settings && !settings.hidden);
    });
    check(`${label} fermeture ramène aux Réglages`, backSettings);
    const closeSettings = page.locator('#settings-screen .pl-close').first();
    await closeSettings.tap();
    const backHome = await waitVisible(page, () => {
      const home = document.querySelector('#home-screen');
      const settings = document.querySelector('#settings-screen');
      return Boolean(home && !home.hidden && settings && settings.hidden);
    });
    check(`${label} retour à l'accueil après fermeture`, backHome);
    await page.screenshot({ path: join(OUTPUT, `depot-apres-annuler-${label}.png`) });

    await context.close();
  }

  // WebKit 27 signale comme erreur la directive Chrome interactive-widget, absente de la feuille de style :
  // elle est constatée explicitement, toute autre erreur console reste un échec.
  const consoleKnown = (line) => line.includes('Viewport argument key "interactive-widget" not recognized');
  const unexpectedConsole = consoleErrors.filter((line) => !consoleKnown(line));
  check('aucune erreur console WebKit applicative', unexpectedConsole.length === 0, unexpectedConsole.join(' | '));
  check('aucune erreur JavaScript WebKit', pageErrors.length === 0, pageErrors.join(' | '));
} finally {
  await browser.close();
}

writeFileSync(join(OUTPUT, 'resultats-depot-touch.json'), `${JSON.stringify({
  date: new Date().toISOString(),
  url: APP_URL,
  navigator: `WebKit, ${VIEWPORTS.map((v) => `${v.width}×${v.height} DPR3`).join(', ')}, standalone simulé, safe-area 47px/34px`,
  assertions: results.length,
  failures,
  results,
  errors: { console: consoleErrors, page: pageErrors },
}, null, 2)}\n`);
console.log(`Erreurs console/WebKit rapportées : ${consoleErrors.length} — ${consoleErrors.join(' | ')}`);
console.log(`${results.length} assertions, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
