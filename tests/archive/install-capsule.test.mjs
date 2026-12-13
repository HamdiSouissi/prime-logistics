// Capsule d'installation : visibilité, « Plus tard » et réapparition après 3 jours (horloge simulée).
// Exécution : node --test tests/install-capsule.test.mjs
import { test } from 'node:test';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import './support/app-server.mjs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_URL = process.env.PRIME_APP_URL || 'http://192.168.0.33:8000/';
const OUTPUT_DIR = resolve(PROJECT_ROOT, 'tests/output/bigpickle');
const BASE_TIME = new Date('2026-11-29T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

let assertions = 0;
const failures = [];

function check(name, passed, detail = '') {
  assertions += 1;
  const line = `${passed ? 'OK  ' : 'ECHEC'} ${name}${detail ? ` — ${detail}` : ''}`;
  console.log(line);
  if (!passed) failures.push(name);
}

/** Échec explicite si le centre du bouton est absent ou recouvert. */
async function assertUncovered(page, locator, name) {
  const el = locator.first();
  await el.waitFor({ state: 'visible', timeout: 10000 });
  const box = await el.boundingBox();
  check(`${name} visible`, Boolean(box), box ? `${Math.round(box.width)}x${Math.round(box.height)}` : 'no box');
  if (!box) throw new Error(`${name} : aucune boîte mesurable`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const hit = await el.evaluate((node, point) => {
    const target = document.elementFromPoint(point.x, point.y);
    return {
      ok: Boolean(target) && (target === node || node.contains(target) || target.contains(node)),
      tag: target ? target.tagName.toLowerCase() : null,
    };
  }, { x, y });
  check(`${name} non recouvert`, hit.ok, hit.tag ?? '');
  if (!hit.ok) throw new Error(`${name} : elementFromPoint=${hit.tag}`);
}

async function dismissOtherIslands(page) {
  for (let i = 0; i < 5; i += 1) {
    const close = page.locator('#island-root .island:not(:has-text("Installer Prime Logistics")) .island__close').first();
    if ((await close.count()) === 0) return;
    await assertUncovered(page, close, `Fermer notification ${i + 1}`);
    await close.tap();
    await page.clock.runFor(300);
  }
  throw new Error('Trop de notifications concurrentes pour isoler la capsule d’installation');
}

async function openApp(page) {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 10000 });
  await page.waitForTimeout(300);
  await dismissOtherIslands(page);
}

function capsule(page) {
  return page.locator('#island-root .island:has-text("Installer Prime Logistics")').first();
}

async function capture(page, name) {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const m = await page.evaluate(() => {
    const island = document.querySelector('#island-root .island');
    const rect = island?.getBoundingClientRect();
    const header = document.getElementById('app-header')?.getBoundingClientRect();
    return {
      capsule: island ? island.textContent.trim().slice(0, 80) : null,
      top: rect ? Math.round(rect.top) : null,
      headerBottom: header ? Math.round(header.bottom) : null,
      viewport: [window.innerWidth, window.innerHeight],
    };
  });
  console.log(`PREUVE ${name} — ${JSON.stringify(m)}`);
  await page.screenshot({ path: resolve(OUTPUT_DIR, `${name}-390x844.png`), fullPage: false });
}

test('capsule installée trois jours après « Plus tard »', { timeout: 120000 }, async () => {
  const browser = await chromium.launch({ headless: true, executablePath: chromium.executablePath() });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.clock.install({ time: BASE_TIME });
    await openApp(page);

    await assertUncovered(page, capsule(page), 'Capsule au premier chargement');
    check('Capsule affichée au jour 0', await capsule(page).isVisible());
    await capture(page, 'install-01-jour-0');

    const later = page.locator('#island-root .island__close[aria-label="Plus tard"]').first();
    await assertUncovered(page, later, 'Bouton Plus tard');
    await later.tap();
    // L'horloge simulée ne fait pas courir les minuteurs seuls : on joue la sortie (180 ms).
    await page.clock.runFor(300);
    await dismissOtherIslands(page);
    await page.waitForFunction(() => !Array.from(document.querySelectorAll('#island-root .island'))
      .some((node) => node.textContent.includes('Installer Prime Logistics')), null, { timeout: 5000 });
    check('Capsule retirée après Plus tard', (await capsule(page).count()) === 0);
    const dismissedAt = Number(await page.evaluate(() => localStorage.getItem('prime-logistics-v0:install-later')));
    check('Horodatage du masquage enregistré', Number.isFinite(dismissedAt), String(dismissedAt));

    await page.clock.setSystemTime(new Date(dismissedAt + 2 * DAY_MS + 23 * 60 * 60 * 1000));
    await openApp(page);
    check('Capsule masquée avant 3 jours', (await capsule(page).count()) === 0);
    await capture(page, 'install-02-avant-3-jours');

    await page.clock.setSystemTime(new Date(dismissedAt + 3 * DAY_MS + 1000));
    await openApp(page);
    await assertUncovered(page, capsule(page), 'Capsule à 3 jours');
    check('Capsule réaffichée à 3 jours', await capsule(page).isVisible());
    await capture(page, 'install-03-a-3-jours');

    await page.clock.setSystemTime(new Date(dismissedAt + 3 * DAY_MS + 60 * 60 * 1000));
    await openApp(page);
    await assertUncovered(page, capsule(page), 'Capsule après 3 jours');
    check('Capsule réaffichée après 3 jours', await capsule(page).isVisible());
    await context.close();
  } finally {
    await browser.close();
  }

  console.log(`${assertions} assertion(s), ${failures.length} échec(s).`);
  if (failures.length > 0) throw new Error(failures.join(', '));
});
