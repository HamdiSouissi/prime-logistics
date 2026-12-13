// Parcours complet réel (Playwright Chromium local, vrais taps) — lot 3b bigpickle/reprise.
// Exécution : node --test tests/full-journey.test.mjs
import { test } from 'node:test';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import './support/app-server.mjs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_URL = process.env.PRIME_APP_URL || 'http://192.168.0.33:8000/';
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
  // Mesure du marqueur juste avant la capture, sur la géométrie finale du viewport.
  const marker = await assertMarkerAboveSheet(page, name);
  console.log(`PREUVE ${name}-${width}x${height} — ${JSON.stringify(marker)}`);
  await page.screenshot({ path: resolve(OUTPUT_DIR, `${name}-${width}x${height}.png`), fullPage: false });
}

async function captureBoth(browser, stateFn, name) {
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, serviceWorkers: 'block' });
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

/** Texte lisible au sens UI : contraste mesuré ≥ 4,5:1 et libellé attendu à l'écran. */
async function assertReadableText(page, locator, name, pattern) {
  const el = locator.first();
  await el.waitFor({ state: 'visible', timeout: 10000 });
  const m = await el.evaluate((node) => {
    const rgb = (value) => (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const luminance = (channels) => {
      const channel = (value) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(channels[0]) + 0.7152 * channel(channels[1]) + 0.0722 * channel(channels[2]);
    };
    let ancestor = node;
    let background = '';
    while (ancestor) {
      const value = getComputedStyle(ancestor).backgroundColor;
      if (value && !/transparent|rgba\(0,\s*0,\s*0,\s*0\)/i.test(value)) { background = value; break; }
      ancestor = ancestor.parentElement;
    }
    const foreground = getComputedStyle(node).color;
    const lighter = Math.max(luminance(rgb(foreground)), luminance(rgb(background) || [255, 255, 255]));
    const darker = Math.min(luminance(rgb(foreground)), luminance(rgb(background) || [255, 255, 255]));
    return {
      text: node.textContent.trim(),
      foreground,
      background,
      contrast: Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100,
    };
  });
  check(`${name} lisible`, pattern.test(m.text) && m.contrast >= 4.5, JSON.stringify(m));
  return m;
}

/** Texte sur une seule ligne, sans troncature. */
async function assertOneLine(page, locator, name) {
  const el = locator.first();
  await el.waitFor({ state: 'visible', timeout: 10000 });
  const m = await el.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      text: node.textContent.trim(),
      height: Math.round(node.getBoundingClientRect().height * 100) / 100,
      lineHeight: Number.parseFloat(style.lineHeight),
      overflow: node.scrollWidth - node.clientWidth,
    };
  });
  check(`${name} sur une ligne`, m.height > 0 && m.height <= m.lineHeight * 1.3 && m.overflow <= 0, JSON.stringify(m));
  return m;
}

/** Bloc « Prochain arrêt » réellement affiché dans la zone visible du panneau. */
async function assertNextStop(page, label) {
  await assertOneLine(page, page.locator('#live-screen .pl-next__eyebrow').first(), `${label} : « Prochain arrêt · »`);
  const m = await page.evaluate(() => {
    const eyebrow = document.querySelector('#live-screen .pl-next__eyebrow');
    const view = document.querySelector('#live-screen')?.getBoundingClientRect();
    const rect = eyebrow?.getBoundingClientRect();
    return {
      text: eyebrow?.textContent.trim() ?? '',
      visible: Boolean(view && rect && rect.top >= view.top - 1 && rect.bottom <= view.bottom + 1),
      scrollTop: document.querySelector('#live-screen .sheet-scroll')?.scrollTop ?? -1,
    };
  });
  check(`${label} : « Prochain arrêt · » visible`, /^Prochain arrêt · \d+ sur \d+$/.test(m.text) && m.visible && m.scrollTop === 0, JSON.stringify(m));
}

/** Géométrie stabilisée : panneau et barres hautes, avant toute mesure de capture. */
async function waitStableGeometry(page) {
  await page.waitForFunction(() => {
    const sheet = Array.from(document.querySelectorAll('.sheet, .add-sheet'))
      .find((node) => !node.closest('[hidden]') && node.getClientRects().length > 0);
    const bars = [document.getElementById('app-header'), document.querySelector('#island-root .island')];
    const key = JSON.stringify([
      sheet ? [Math.round(sheet.getBoundingClientRect().top), Math.round(sheet.getBoundingClientRect().height)] : null,
      bars.filter((node) => node && node.getClientRects().length > 0).map((node) => Math.round(node.getBoundingClientRect().bottom)),
    ]);
    const stable = window.__primeGeometryKey === key;
    window.__primeGeometryKey = key;
    return stable && Boolean(sheet);
  }, null, { timeout: 10000, polling: 100 });
}

async function assertMarkerAboveSheet(page, name) {
  await waitStableGeometry(page);
  const m = await page.evaluate(() => {
    const sheet = Array.from(document.querySelectorAll('.sheet, .add-sheet'))
      .find((node) => !node.closest('[hidden]') && node.getClientRects().length > 0);
    const sheetRect = sheet?.getBoundingClientRect();
    const bars = [document.getElementById('app-header'), document.querySelector('#island-root .island')]
      .filter((node) => node && node.getClientRects().length > 0)
      .map((node) => node.getBoundingClientRect().bottom);
    const barsBottom = bars.length > 0 ? Math.max(...bars) : 0;
    const markers = Array.from(document.querySelectorAll('.leaflet-marker-icon'));
    const candidates = markers.flatMap((marker) => {
      const r = marker.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const inFreeArea = r.width > 0 && r.height > 0 && x >= 0 && x <= window.innerWidth
        && r.top >= barsBottom - 1 && r.bottom <= sheetRect.top - 1;
      if (!inFreeArea) return [];
      const hit = document.elementFromPoint(x, y);
      return [{
        center: [Math.round(x), Math.round(y)],
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        hit: hit ? hit.tagName.toLowerCase() : null,
        uncovered: Boolean(hit) && (hit === marker || marker.contains(hit) || hit.contains(marker)),
      }];
    });
    // V1.1 : la popup « Ajouter un point » couvre 70 % de la carte ; le champ
    // focalisé peut ouvrir le clavier et décaler le panneau (offset visuel du
    // navigateur). On vérifie que l'épingle est visible et non recouverte.
    const apPin = document.querySelector('#map .marker-ap__pin');
    if (apPin) {
      const r = apPin.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      const pin = {
        ok: Boolean(hit) && (hit === apPin || apPin.contains(hit) || (hit.classList?.contains('marker-ap__core'))),
        top: Math.round(r.top), bottom: Math.round(r.bottom), barsBottom: Math.round(barsBottom),
        sheetTop: Math.round(sheetRect.top), total: markers.length,
      };
      return pin;
    }
    return {
      ok: candidates.some((candidate) => candidate.uncovered),
      total: markers.length,
      barsBottom: Math.round(barsBottom),
      sheetTop: Math.round(sheetRect.top),
      candidates,
    };
  });
  check(`${name} marqueur sous barres, au-dessus panneau, non recouvert`, m.ok, JSON.stringify(m));
  return m;
}

/** Mesure le titre et le haut du panneau live après une action réelle. */
async function assertLivePanel(page, label) {
  await page.waitForTimeout(550);
  const m = await page.evaluate(() => {
    const title = document.querySelector('#live-screen .pl-head--live h2');
    const scroller = document.querySelector('#live-screen .sheet-scroll');
    const card = document.querySelector('#live-screen .pl-open-only .stats--clarity .stat');
    const style = title ? getComputedStyle(title) : null;
    const view = document.querySelector('#live-screen')?.getBoundingClientRect();
    const box = card?.getBoundingClientRect();
    return {
      title: title?.textContent.trim() ?? '',
      height: title?.getBoundingClientRect().height ?? 0,
      lineHeight: style ? Number.parseFloat(style.lineHeight) : 0,
      overflow: title ? title.scrollWidth - title.clientWidth : -1,
      scrollTop: scroller?.scrollTop ?? -1,
      cardVisible: Boolean(view && box && box.top >= view.top - 1 && box.bottom <= view.bottom + 1),
      card: box ? { top: Math.round(box.top), bottom: Math.round(box.bottom) } : null,
      view: view ? { top: Math.round(view.top), bottom: Math.round(view.bottom) } : null,
    };
  });
  check(`${label} : en-tête live dans le panneau`, m.title !== '', m.title);
  check(`${label} : titre sur une ligne`,
    m.title !== '' && m.height > 0 && m.height <= m.lineHeight * 1.3 && m.overflow <= 0,
    JSON.stringify(m));
  check(`${label} : panneau revenu en haut`, m.scrollTop === 0, `scrollTop=${m.scrollTop}`);
  check(`${label} : première carte de chiffres visible`, m.cardVisible, JSON.stringify(m));
}

async function waitIdle(page) {
  await page.waitForTimeout(450);
}

async function tap(page, locator, name) {
  await locator.first().scrollIntoViewIfNeeded();
  await assertVisibleUncovered(page, locator, name);
  await locator.first().tap();
  await waitIdle(page);
}

async function boot(page) {
  // La main-d'œuvre vers Waze/Plans/Google ne doit pas remplacer la page :
  // un 204 garde le document courant, comme le retour d'une appli externe.
  await page.route(/^https:\/\/(www\.)?(waze\.com|google\.com\/maps|maps\.apple\.com|www\.google\.com\/maps)/, (route) => void route.fulfill({ status: 204, body: '' }));
  page.on('popup', (popup) => { void popup.close(); });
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
  const hasDemoUi = (await demoToggle.count()) > 0;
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
    check('Démo injectée sans UI dev', await page.locator('#home-screen:not([hidden])').isVisible(), 'applyDemoScenario(default)');
  }
  await page.waitForTimeout(600);
  const stopsCount = await page.locator('#home-screen .pl-row, #home-screen .stop-row, #home-screen .home-stop, #home-screen [data-stop-id]').count();
  check('Accueil 3 arrêts chargé', stopsCount >= 3);
}

async function mainFlow(page, captureNamePrefix = null, vp = { width: 390, height: 844 }) {
  await loadDemo(page);
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-01-accueil`, vp.width, vp.height);
  await assertMarkerAboveSheet(page, 'Accueil');

  // V1.1 : le champ de recherche ouvre la popup « Ajouter un point ».
  const searchBtn = page.locator('button[aria-label="Rechercher une adresse"]').first();
  await tap(page, searchBtn, 'Rechercher une adresse');
  check('Popup Ajouter un point ouverte', await page.locator('#addpoint-screen:not([hidden]) .pl-ap__input').isVisible());
  check('Titre Ajouter un point visible', await page.locator('#addpoint-screen h2', { hasText: 'Ajouter un point' }).isVisible());
  await page.waitForTimeout(500);
  await assertMarkerAboveSheet(page, 'Ajouter');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-02-ajouter`, vp.width, vp.height);

  const closeAdd = page.locator('#addpoint-screen button[aria-label="Fermer"]').first();
  check('Bouton Fermer popup présent', await closeAdd.count() === 1);
  await tap(page, closeAdd, 'Fermer popup');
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
  await assertLivePanel(page, 'Live départ');
  await assertMarkerAboveSheet(page, 'Live départ');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-04-live`, vp.width, vp.height);

  const yAller = page.locator('#live-screen .pl-actions button:has-text("Y aller")').first();
  await tap(page, yAller, 'Y aller');
  const navDialog = page.locator('#dialog-root .action-sheet, #dialog-root [role="dialog"]').first();
  await navDialog.waitFor({ state: 'visible', timeout: 10000 });
  check('Feuille de navigation ouverte', await navDialog.isVisible());
  let navigationCount = 0;
  const countNavigation = (frame) => { if (frame === page.mainFrame()) navigationCount += 1; };
  page.on('framenavigated', countNavigation);
  const provider = page.locator('#dialog-root .nav-provider').first();
  await tap(page, provider, 'Fournisseur de navigation');
  const launchNav = page.locator('#dialog-root .btn--primary, #dialog-root button:has-text("Ouvrir")').first();
  await tap(page, launchNav, 'Ouvrir la navigation');
  await page.waitForSelector('#live-screen:not([hidden])', { timeout: 10000 });
  page.off('framenavigated', countNavigation);
  check('Aucune navigation de page après Y aller', navigationCount === 0, `navigations=${navigationCount}`);
  // Aucun page.goto ni reload : « Arrivé » doit rester un vrai tap sur l'écran courant.
  await tap(page, page.locator('#live-screen .pl-actions button:has-text("Arrivé")').first(), 'Arrivé après Y aller');
  await assertLivePanel(page, 'Live après Arrivé');
  await assertNextStop(page, 'Live après Arrivé');

  const termine = page.locator('#live-screen .pl-actions button:has-text("Terminé")').first();
  await tap(page, termine, 'Terminé');
  await assertLivePanel(page, 'Live après Terminé');

  const echec = page.locator('#live-screen .pl-actions button:has-text("Échec")').first();
  await tap(page, echec, 'Échec');
  await page.waitForSelector('#failure-screen:not([hidden])', { timeout: 10000 });
  check('Ecran Échec ouvert', true);
  const absent = page.locator('#failure-screen button[role="radio"]:has-text("Absent")').first();
  await tap(page, absent, 'Motif Absent');
  const saveFail = page.locator('#failure-screen button:has-text("Enregistrer l’échec"), #failure-screen button:has-text("Enregistrer l\'échec")').first();
  await tap(page, saveFail, 'Enregistrer échec');
  await page.waitForSelector('#live-screen:not([hidden])', { timeout: 10000 });
  await assertLivePanel(page, 'Live après Échec');
  await assertReadableText(page, page.locator('#live-screen .pl-live-row__state--danger').first(), 'Libellé Échec en tournée', /Échec/i);
  await assertMarkerAboveSheet(page, 'Live après échec');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-05-live-apres-echec`, vp.width, vp.height);

  const finish = page.locator('#live-screen .pl-btn--finish, #live-screen button:has-text("Fin de tournée")').first();
  await tap(page, finish, 'Fin de tournée');
  const confirmFinish = page.locator('.dialog button:has-text("Terminer la tournée"), [role="dialog"] button:has-text("Terminer")').first();
  await tap(page, confirmFinish, 'Confirmer Terminer la tournée');
  await page.waitForSelector('#summary-screen:not([hidden])', { timeout: 15000 });
  check('Récapitulatif affiché', await page.locator('#summary-screen:not([hidden])').isVisible());
  await assertMarkerAboveSheet(page, 'Récapitulatif');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-06-recap`, vp.width, vp.height);

  await tap(page, page.locator('#summary-screen button[aria-label="Fermer"]').first(), 'Retour accueil après récapitulatif');
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
  const historyBtn = page.locator('button[aria-label="Historique des tournées"]').first();
  check('Accès historique depuis l’accueil', await historyBtn.count() === 1);
  await tap(page, historyBtn, "Voir l'historique");
  await page.waitForSelector('#history-screen:not([hidden])', { timeout: 15000 });
  check('Historique affiché', await page.locator('#history-screen:not([hidden])').isVisible());
  await page.waitForTimeout(800);
  // Aucun repli sur l'état JS : seule la ligne affichée fait preuve de l'archivage.
  // Le calendrier ouvre la journée avant d'afficher sa ligne : ce tap est une étape, pas un repli.
  await tap(page, page.locator('#history-screen .pl-cal__day.has-tours:not([disabled])').first(), 'Jour avec tournée');
  const dayTitle = page.locator('#history-screen .pl-section__title').first();
  await dayTitle.waitFor({ state: 'visible', timeout: 10000 });
  const dayAside = (await page.locator('#history-screen .pl-section__aside').first().textContent() ?? '').trim();
  check('Tournée présente dans historique du jour', /^\d+\s+tournée(s)?$/.test(dayAside), dayAside);
  await assertOneLine(page, dayTitle, 'Titre historique du jour');
  const firstTour = page.locator('#history-screen button.history-tour-row').first();
  await assertVisibleUncovered(page, firstTour, 'Ligne tournée du jour');
  check('Ligne tournée complète à l’écran', /→/.test(await firstTour.textContent() ?? ''));
  await assertReadableText(page, firstTour.locator('.pl-tour__fail').first(), 'Libellé Échec historique', /échec/i);
  await assertMarkerAboveSheet(page, 'Historique');
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-07-historique`, vp.width, vp.height);

  await tap(page, firstTour, 'Ouvrir le détail historique');
  await page.waitForSelector('#history-screen button[aria-label="Retour au calendrier"]', { state: 'visible', timeout: 10000 });
  check('Détail historique ouvert', await page.locator('#history-screen button[aria-label="Retour au calendrier"]').isVisible());
  await assertOneLine(page, page.locator('#history-screen .pl-title').first(), 'Titre détail historique');
  await assertReadableText(page, page.locator('#history-screen .pl-live-row__state--danger').first(), 'Libellé Échec détail historique', /Échec/);
  if (captureNamePrefix) await capture(page, `${captureNamePrefix}-08-historique-detail`, vp.width, vp.height);
  await tap(page, page.locator('#history-screen button[aria-label="Retour au calendrier"]').first(), 'Retour calendrier');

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
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, serviceWorkers: 'block' });
    const page = await context.newPage();
    attachErrors(page);

    await mainFlow(page, 'flow', { width: 390, height: 844 });
    await context.close();

    const ctx360 = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, serviceWorkers: 'block' });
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
