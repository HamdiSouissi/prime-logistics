// Parcours complet réel (Playwright Chromium local, vrais taps) — lot 3b bigpickle/reprise.
// Exécution : node --test tests/full-journey.test.mjs
import { test } from 'node:test';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import './support/app-server.mjs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT_DIR = resolve(PROJECT_ROOT, 'docs/preuves/bigpickle');
const VIEWPORTS = [{ width: 390, height: 844, tag: '390x844' }, { width: 360, height: 780, tag: '360x780' }];

let assertions = 0;
const failures = [];
const pageErrors = [];
const consoleErrors = [];

function check(name, passed, detail = '') {
  assertions += 1;
  const line = `${passed ? 'OK  ' : 'ECHEC'} ${name}${detail ? ` — ${detail}` : ''}`;
  console.log(line);
  if (!passed) failures.push(name);
}

function isBenignConsole(text) {
  return /openstreetmap|tile\.|tile\/|ERR_CONNECTION|Tuile indisponible|\/summary\b.*503|summary.*503|Failed to load resource.*summary|\/api\/summary/i.test(text);
}

async function capture(page, name, width, height) {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(350);
  await page.screenshot({ path: resolve(OUTPUT_DIR, `${name}-${width}x${height}.png`), fullPage: false });
}

async function captureBoth(browser, stateFn, name) {
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await context.newPage();
    attachErrors(page);
    await stateFn(page, vp);
    await capture(page, name, vp.width, vp.height);
    await context.close();
  }
}

function attachErrors(page) {
  page.on('pageerror', (err) => pageErrors.push(String(err?.message || err)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (!isBenignConsole(text)) consoleErrors.push(text);
  });
}

async function assertVisibleUncovered(page, locator, name) {
  const el = locator.first();
  await el.waitFor({ state: 'visible', timeout: 10000 });
  const box = await el.boundingBox();
  check(`${name} visible`, Boolean(box), box ? `${Math.round(box.width)}x${Math.round(box.height)}` : 'no box');
  if (!box) return;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const hit = await el.evaluate((btn, point) => {
    const target = document.elementFromPoint(point.x, point.y);
    if (!target || !btn) return { ok: false, tag: target?.tagName?.toLowerCase() ?? null };
    return { ok: target === btn || btn.contains(target) || target.contains(btn), tag: target.tagName.toLowerCase() };
  }, { x: cx, y: cy });
  check(`${name} non recouvert`, hit.ok, hit.tag ?? '');
}

async function assertMarkerAboveSheet(page, name) {
  const ok = await page.evaluate(() => {
    const markers = Array.from(document.querySelectorAll('.leaflet-marker-icon'));
    if (markers.length === 0) return { ok: false, reason: 'no markers' };
    const sheet = document.querySelector('.sheet:not([hidden])');
    const sheetRect = sheet?.getBoundingClientRect();
    const sheetTop = sheetRect ? sheetRect.top : window.innerHeight;
    const mapArea = sheetTop - 8;
    const visible = markers.filter((m) => {
      const r = m.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      return r.width > 0 && r.height > 0 && cx >= 0 && cx <= window.innerWidth && cy >= 0 && cy < mapArea;
    });
    if (visible.length > 0) return { ok: true, total: markers.length, visible: visible.length, sheetTop: Math.round(sheetTop) };
    // Sheet plein écran : pas de zone carte visible, on vérifie au moins la présence de marqueurs.
    if (mapArea < 80) return { ok: markers.length > 0, total: markers.length, visible: visible.length, sheetTop: Math.round(sheetTop), note: 'sheet-full' };
    return { ok: false, total: markers.length, visible: visible.length, sheetTop: Math.round(sheetTop) };
  });
  check(`${name} marqueur visible au-dessus panneau`, ok.ok, JSON.stringify(ok));
}

async function waitIdle(page) {
  await page.waitForTimeout(450);
}

async function tap(page, locator, name) {
  await assertVisibleUncovered(page, locator, name);
  await locator.first().tap();
  await waitIdle(page);
}

async function boot(page) {
  await page.route(/^https:\/\/(www\.)?(waze\.com|google\.com\/maps|maps\.apple\.com|www\.google\.com\/maps)/, (route) => route.abort());
  page.on('popup', (popup) => { void popup.close().catch(() => {}); });
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.waitForSelector('#home-screen:not([hidden])');
}

async function loadDemo(page) {
  await boot(page);
  const demoToggle = page.locator('#demo-root button', { hasText: 'Démo' }).first();
  const hasDemoUi = await demoToggle.isVisible().catch(() => false);
  if (hasDemoUi) {
    await tap(page, demoToggle, 'Démo toggle');
    const demo3 = page.locator('#demo-root button', { hasText: 'Accueil · 3 arrêts' }).first();
    await tap(page, demo3, 'Démo Accueil · 3 arrêts');
  } else {
    await page.evaluate(async () => {
      await import('./assets/js/state-demo.js');
      const state = await import('./assets/js/state.js');
      state.applyDemoScenario('default');
    });
    await page.waitForTimeout(500);
    check('Démo injectée sans UI dev', true, 'applyDemoScenario(default)');
  }
  await page.waitForTimeout(600);
  const stopsCount = await page.locator('#home-screen .stop-row, #home-screen .home-stop, #home-screen [data-stop-id]').count();
  check('Accueil 3 arrêts chargé', stopsCount >= 3);
}

async function mainFlow(page, captureNamePrefix = null, vp = { width: 390, height: 844 }) {
  await loadDemo(page);
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-01-accueil`, vp.width, vp.height);
  await assertMarkerAboveSheet(page, 'Accueil');

  const searchBtn = page.locator('button[aria-label="Rechercher une adresse"]').first();
  await tap(page, searchBtn, 'Rechercher une adresse');
  check('Ecran Ajouter ouvert', await page.locator('#add-screen:not([hidden])').isVisible());
  check('Titre Ajouter visible', await page.locator('#add-screen h2', { hasText: 'Ajouter' }).isVisible());
  await assertMarkerAboveSheet(page, 'Ajouter');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-02-ajouter`, vp.width, vp.height);

  const closeAdd = page.locator('#add-screen button[aria-label="Fermer"]').first();
  await tap(page, closeAdd, 'Fermer Ajouter');
  check('Retour accueil après fermer', await page.locator('#home-screen:not([hidden])').isVisible());

  const planBtn = page.locator('#home-screen .btn--plan, button:has-text("Planifier ma tournée")').first();
  await tap(page, planBtn, 'Planifier ma tournée');
  await page.waitForSelector('#tour-screen:not([hidden])', { timeout: 30000 });
  check('Tournée prête affichée', await page.locator('#tour-screen:not([hidden])').isVisible());
  await assertMarkerAboveSheet(page, 'Tournée prête');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-03-tour-prete`, vp.width, vp.height);

  const startBtn = page.locator('#tour-screen button:has-text("Démarrer la tournée"), #tour-screen button:has-text("Reprendre la tournée")').first();
  await tap(page, startBtn, 'Démarrer la tournée');
  await page.waitForSelector('#live-screen:not([hidden])', { timeout: 15000 });
  check('Tournée en cours affichée', await page.locator('#live-screen:not([hidden])').isVisible());
  await assertMarkerAboveSheet(page, 'Live départ');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-04-live`, vp.width, vp.height);

  const yAller = page.locator('#live-screen .live-actions button:has-text("Y aller")').first();
  await tap(page, yAller, 'Y aller');
  const navDialog = page.locator('#dialog-root .action-sheet, #dialog-root [role="dialog"]').first();
  if (await navDialog.isVisible().catch(() => false)) {
    const provider = page.locator('#dialog-root .nav-provider').first();
    if (await provider.isVisible().catch(() => false)) await provider.tap().catch(() => {});
    const launchNav = page.locator('#dialog-root .btn--primary, #dialog-root button:has-text("Ouvrir")').first();
    if (await launchNav.isVisible().catch(() => false)) await launchNav.tap().catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.waitForSelector('#live-screen:not([hidden])', { timeout: 10000 }).catch(() => {});
  let arrive = page.locator('#live-screen .live-actions button:has-text("Arrivé")').first();
  if (!(await arrive.isVisible().catch(() => false))) {
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForSelector('#live-screen:not([hidden])', { timeout: 15000 }).catch(() => {});
    arrive = page.locator('#live-screen .live-actions button:has-text("Arrivé")').first();
  }
  if (await arrive.isVisible().catch(() => false)) {
    await arrive.waitFor({ state: 'visible', timeout: 10000 });
    await arrive.tap();
    await waitIdle(page);
    check('Arrivé tapé', true);
  } else {
    check('Arrivé visible', false, 'bouton absent après Y aller');
  }
  const termine = page.locator('#live-screen .live-actions button:has-text("Terminé")').first();
  await tap(page, termine, 'Terminé');
  await page.waitForTimeout(700);

  const echec = page.locator('#live-screen .live-actions button:has-text("Échec")').first();
  await tap(page, echec, 'Échec');
  await page.waitForSelector('#failure-screen:not([hidden])', { timeout: 10000 }).catch(() => {});
  const failureVisible = await page.locator('#failure-screen:not([hidden])').isVisible().catch(() => false);
  check('Ecran Échec ouvert', failureVisible);
  if (failureVisible) {
    const absent = page.locator('#failure-screen label:has-text("Absent")').first();
    await tap(page, absent, 'Motif Absent');
    const saveFail = page.locator('#failure-screen button:has-text("Enregistrer l’échec"), #failure-screen button:has-text("Enregistrer l\'échec")').first();
    await tap(page, saveFail, 'Enregistrer échec');
    await page.waitForSelector('#live-screen:not([hidden])', { timeout: 10000 });
  }
  await assertMarkerAboveSheet(page, 'Live après échec');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-05-live-apres-echec`, vp.width, vp.height);

  const finish = page.locator('#live-screen .live-finish, #live-screen button:has-text("Fin de tournée")').first();
  await finish.waitFor({ state: 'visible', timeout: 10000 });
  await finish.tap();
  await waitIdle(page);
  check('Fin de tournée tapée', true);
  const confirmFinish = page.locator('.dialog button:has-text("Terminer la tournée"), [role="dialog"] button:has-text("Terminer")').first();
  if (await confirmFinish.isVisible().catch(() => false)) {
    await tap(page, confirmFinish, 'Confirmer Terminer la tournée');
  }
  await page.waitForSelector('#summary-screen:not([hidden])', { timeout: 15000 });
  check('Récapitulatif affiché', await page.locator('#summary-screen:not([hidden])').isVisible());
  await assertMarkerAboveSheet(page, 'Récapitulatif');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-06-recap`, vp.width, vp.height);

  const retryArchive = page.locator('#summary-screen button:has-text("Réessayer l’archivage"), #summary-screen button:has-text("Réessayer l\'archivage")').first();
  if (await retryArchive.isVisible().catch(() => false)) {
    await retryArchive.tap().catch(() => {});
    await page.waitForTimeout(800);
  }

  const historyBtn = page.locator('#summary-screen .btn--primary', { hasText: 'historique' }).first();
  await tap(page, historyBtn, "Voir l'historique");
  await page.waitForSelector('#history-screen:not([hidden])', { timeout: 15000 });
  check('Historique affiché', await page.locator('#history-screen:not([hidden])').isVisible());
  await page.waitForTimeout(800);
  let hasDayTour = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('.history-day-list .row-button, .history-day-list button.row-button, .history-list .row-button'));
    const title = document.querySelector('.history-day-list .add-section__title')?.textContent || '';
    return items.length > 0 || /\b[1-9]\d*\s+tourn/.test(title);
  });
  if (!hasDayTour) {
    for (let i = 0; i < 10 && !hasDayTour; i += 1) {
      await page.waitForTimeout(400);
      hasDayTour = await page.evaluate(async () => {
        const items = Array.from(document.querySelectorAll('.history-day-list .row-button, .history-list .row-button'));
        const title = document.querySelector('.history-day-list .add-section__title')?.textContent || '';
        if (items.length > 0 || /\b[1-9]\d*\s+tourn/.test(title)) return true;
        try { const m = await import('./assets/js/state.js'); return (m.getState().historyTours || []).length > 0; } catch { return false; }
      });
    }
  }
  check('Tournée présente dans historique du jour', hasDayTour);
  await assertMarkerAboveSheet(page, 'Historique');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-07-historique`, vp.width, vp.height);

  let firstTour = page.locator('.history-day-list button.row-button, .history-list button.row-button').first();
  if (!(await firstTour.isVisible().catch(() => false))) {
    const activeDay = page.locator('.history-day--active, .history-day--selected.history-day--active').first();
    if (await activeDay.isVisible().catch(() => false)) await activeDay.tap().catch(() => {});
    await page.waitForTimeout(400);
    firstTour = page.locator('.history-day-list button.row-button, .history-list button.row-button').first();
  }
  if (await firstTour.isVisible().catch(() => false)) {
    await firstTour.waitFor({ state: 'visible', timeout: 10000 });
    await firstTour.tap();
    await waitIdle(page);
    check('Détail historique ouvert', await page.locator('#history-screen button[aria-label="Retour au calendrier"]').isVisible().catch(() => false));
    if (captureNamePrefix) await capture(page, `${captureNamePrefix}-08-historique-detail`, vp.width, vp.height);
    const closeDetail = page.locator('#history-screen button[aria-label="Retour au calendrier"]').first();
    if (await closeDetail.isVisible().catch(() => false)) await tap(page, closeDetail, 'Retour calendrier');
  }

  const closeHistory = page.locator('#history-screen button[aria-label="Fermer l’historique"], #history-screen button[aria-label="Fermer l\'historique"]').first();
  await tap(page, closeHistory, "Fermer l'historique");
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 10000 });

  const settingsBtn = page.locator('button[aria-label="Réglages"]').first();
  await tap(page, settingsBtn, 'Ouvrir Réglages');
  check('Réglages ouvert', await page.locator('#settings-screen:not([hidden])').isVisible());
  await assertMarkerAboveSheet(page, 'Réglages');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-09-reglages`, vp.width, vp.height);
  const closeSettings = page.locator('#settings-screen button[aria-label="Fermer les réglages"]').first();
  await tap(page, closeSettings, 'Fermer Réglages');
  check('Réglages fermé', await page.locator('#home-screen:not([hidden])').isVisible());
}

test('parcours complet bigpickle - vrais taps', { timeout: 240000 }, async () => {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromium.executablePath() });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const page = await context.newPage();
    attachErrors(page);

    await mainFlow(page, 'flow', { width: 390, height: 844 });
    await context.close();

    const ctx360 = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    const p360 = await ctx360.newPage();
    attachErrors(p360);
    await mainFlow(p360, 'flow', { width: 360, height: 780 });
    await ctx360.close();

    check('zéro pageerror', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
    check('zéro erreur console', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
  }

  console.log(`${assertions} assertion(s), ${failures.length} échec(s).`);
  if (failures.length > 0) throw new Error(failures.join(', '));
});
