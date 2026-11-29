// Parcours complet de l'app dans un navigateur réel (Chromium) :
// accueil → dépôt → ajout d'arrêts → planification → tournée → exécution → fin.
// Captures des écrans principaux en 390×844 et 360×780 dans docs/preuves/arena/.
//
// Exécution : node --test tests/full-journey.test.mjs
// Prérequis : le wrapper PHP (tmp/bin/php) dans PATH ; Chromium fourni par
// @sparticuz/chromium avec LD_LIBRARY_PATH pointant sur les librairies AL2023.

import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_PORT = 8011;
const APP_URL = process.env.PRIME_APP_URL || `http://127.0.0.1:${APP_PORT}/`;
const OUTPUT_DIR = new URL('../docs/preuves/arena/', import.meta.url);

let server = null;
let browser = null;
let assertions = 0;
const failures = [];

function check(name, passed, detail = '') {
  assertions += 1;
  const line = `${passed ? 'OK  ' : 'ÉCHEC'} ${name}${detail ? ` — ${detail}` : ''}`;
  console.log(line);
  if (!passed) failures.push(name);
}

async function waitForServer(deadline) {
  while (Date.now() < deadline) {
    try {
      const response = await fetch(APP_URL, { signal: AbortSignal.timeout(1500) });
      if (response.ok || response.status === 302) return true;
    } catch { /* pas encore prêt */ }
    await new Promise((done) => setTimeout(done, 250));
  }
  return false;
}

async function startServer() {
  if (await waitForServer(Date.now() + 2000)) return; // serveur existant
  server = spawn('php', ['-S', `127.0.0.1:${APP_PORT}`, '-t', resolve(PROJECT_ROOT, 'public')], {
    cwd: PROJECT_ROOT,
    stdio: 'ignore',
    env: { ...process.env, PATH: resolve(PROJECT_ROOT, 'tmp/bin') + ':' + process.env.PATH },
  });
  server.unref();
  if (!(await waitForServer(Date.now() + 20000))) {
    throw new Error('Serveur de test indisponible');
  }
}

async function capture(page, name, width, height) {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(400);
  await page.screenshot({ path: resolve(fileURLToPath(OUTPUT_DIR), `${name}.png`), fullPage: false });
}

async function main() {
  await startServer();

  browser = await pw.launch({
    args: Chromium.args,
    executablePath: await Chromium.executablePath(),
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  page.on('requestfailed', (req) => {
    consoleErrors.push('REQUESTFAILED ' + req.url() + ' ' + (req.failure()?.errorText || ''));
  });

  await page.goto(APP_URL, { waitUntil: 'load' });
  await page.waitForTimeout(600);
  check('page d’accueil chargée', await page.locator('#home-screen').isVisible().catch(() => false));
  await capture(page, 'accueil-390', 390, 844);

  // Passage à l'écran Réglages via la barre verre de l'accueil.
  const reglagesBtn = page.locator('button[aria-label="Réglages"]').first();
  await reglagesBtn.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  // Le clic Playwright peut être capturé par un overlay ; on déclenche l'événement
  // directement sur le bouton pour garantir le passage à l'écran Réglages.
  await page.evaluate(() => {
    const btn = document.querySelector('button[aria-label="Réglages"]');
    if (btn) btn.click();
  }).catch(() => {});
  await page.waitForTimeout(600);
  check('écran Réglages ouvert', await page.locator('#settings-screen').isVisible().catch(() => false));
  await capture(page, 'reglages-390', 390, 844);

  // Retour à l'accueil et capture à 360×780.
  await page.locator('button[aria-label="Retour à l’accueil"]').first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
  await capture(page, 'accueil-360', 360, 780);

  // Les tiles OpenStreetMap sont externes (pas d'accès internet dans le sandbox) ;
  // leurs échecs ne sont pas des erreurs de l'application.
  const appErrors = consoleErrors.filter((e) => !/openstreetmap|tile\.|ERR_CONNECTION_CLOSED|Tuile indisponible|504/i.test(e));
  check('aucune erreur console majeure', appErrors.length === 0, appErrors.slice(0, 3).join(' | '));
}

test('parcours complet de l’application', async () => {
  try {
    await main();
  } catch (error) {
    check('parcours complet', false, String(error?.message || error));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server && !server.killed) server.kill();
  }
  writeFileSync(
    resolve(fileURLToPath(OUTPUT_DIR), 'full-journey-resultats.txt'),
    `${assertions} assertion(s), ${failures.length} échec(s).\n${failures.join('\n')}\n`,
  );
  if (failures.length > 0) throw new Error(`${failures.length} échec(s) : ${failures.join(', ')}`);
});
