// V1.1 — Parcours complet en 390 × 844 tactile (L9) :
// accueil vide → réglages (dépôt, retour, durées) → création de « Tournée test »
// (magasin « Avant 7h » + boutique) → tournée prête → démarrage → pause → reprise
// → fin → récapitulatif (domicile) → export → accueil (bord noir).
// Chaque bouton touché est vérifié visible et non recouvert (elementFromPoint).
import { join, dirname } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';

const APP = process.env.PRIME_APP_URL || 'http://127.0.0.1:8011/';
// V1.2 : captures de parcours dans un dossier ignoré par Git (les preuves
// officielles de docs/preuves/v1.1/ ne sont plus réécrites par les tests).
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'output');
let failures = 0;
const checks = [];
function check(label, ok, detail = '') {
  checks.push({ label, ok: Boolean(ok), detail: String(detail).slice(0, 160) });
  console.log(ok ? `OK   ${label}` : `ECHEC ${label}${detail ? ` — ${detail}` : ''}`);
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

/** Le géocodage (recherche + résolution) renvoie un résultat unique et stable. */
async function mockGeocode(page) {
  let phase = 0;
  await page.route(/action=(search_addresses|resolve_address|reverse_geocode)/, async (route) => {
    // apiRequest envoie la requête en POST JSON : lire le corps, pas l'URL.
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    if (route.request().url().includes('reverse_geocode')) {
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ ok: true, data: { results: [], source: 'photon', cached: false, count: 0 } }),
      });
      return;
    }
    const results = query.toLowerCase().includes('depot') || phase === 0
      ? [{ label: '99 Cours Lafayette', secondary: '69003 Lyon', source: 'photon', lat: 45.7538, lng: 4.8570 }]
      : query.toLowerCase().includes('bellecour')
        ? [{ label: '8 Place Bellecour', secondary: '69002 Lyon', source: 'photon', lat: 45.7577, lng: 4.8320 }]
        : [{ label: '12 Rue Garibaldi', secondary: '69003 Lyon', source: 'photon', lat: 45.7578, lng: 4.8522 }];
    phase = 1;
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, data: { results, source: 'photon', cached: false, count: results.length } }),
    });
  });
  await page.route(/^https:\/\/(www\.)?(waze\.com|google\.com\/maps|maps\.apple\.com)/, (route) => void route.fulfill({ status: 204, body: '' }));
  page.on('popup', (popup) => { void popup.close(); });
}

async function boot(page) {
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.waitForSelector('#home-screen:not([hidden])');
  await page.waitForTimeout(600);
}

/** Réglage du dépôt via Réglages → « Régler le dépôt » → écran Ajout. */
async function setDepot(page) {
  const depotRow = page.locator('#settings-screen button', { hasText: 'Régler le dépôt' }).first();
  await tap(page, depotRow, 'Réglages · Régler le dépôt');
  await page.waitForSelector('#add-screen:not([hidden]) #address-input', { timeout: 15000 });
  await page.locator('#address-input').pressSequentially('Depot Lyon', { delay: 120 });
  await page.waitForFunction(() => document.querySelectorAll('#address-suggestions li').length > 0, null, { timeout: 15000 });
  await page.locator('#address-suggestions li').first().click();
  await page.waitForTimeout(500);
  await tap(page, page.locator('#add-screen .add-confirm'), 'Utiliser comme dépôt');
  await page.waitForSelector('#settings-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(400);
}

async function main() {
  const wk = await webkit.launch();
  const ctx = await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  installerTuilesLocales(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    // Avertissement WebKit sans effet (méta viewport iPhone), pas une erreur JS.
    if (m.type() === 'error' && !/Viewport argument/.test(m.text())) errors.push(m.text().slice(0, 120));
  });
  await mockGeocode(page);

  // 1. Accueil vide.
  await boot(page);
  const depotRowHome = await page.locator('#home-screen .pl-vrow__title', { hasText: 'Régler le dépôt' }).isVisible();
  check('accueil vide : ligne « Régler le dépôt › »', depotRowHome);
  const firstCard = await page.locator('#home-screen .pl-tt-first__title').textContent();
  check('accueil vide : grande carte « Créez votre première tournée type »', (firstCard ?? '').includes('Créez votre première tournée type'), firstCard);
  check('accueil vide : « Planifier ma tournée » désactivé', await page.locator('#home-screen .btn--plan').isDisabled());
  await page.screenshot({ path: join(OUT, '01-accueil-vide-390.png') });

  // 2. Réglages : dépôt, retour désactivé, durées.
  await tap(page, page.locator('button[aria-label="Réglages"]').first(), 'Ouvrir Réglages');
  await page.waitForSelector('#settings-screen:not([hidden])');
  const retourSwitch = page.locator('#settings-screen button[role="switch"]').first();
  check('réglages : switch « Retour au dépôt » présente', Boolean(await retourSwitch.isVisible()), 'pl-switch');
  // Le parcours désactive le retour au dépôt (étape 2) : « pas de tronçon vers le dépôt » en étape 4.
  // (La feuille de réglages est animée en continu : un tap Playwright juge l'élément instable.)
  await page.evaluate(() => document.querySelector('#settings-screen button[role="switch"]').click());
  await page.waitForTimeout(400);
  check('réglages : retour au dépôt désactivé', (await retourSwitch.getAttribute('aria-checked')) === 'false', await retourSwitch.getAttribute('aria-checked'));
  const settingsText = await page.locator('#settings-screen').textContent();
  check('réglages : durées 20 min / 5 min', /20/.test(settingsText) && /5/.test(settingsText), 'steppers');
  await page.screenshot({ path: join(OUT, '10-reglages-390.png') });
  await setDepot(page);
  check('réglages : dépôt enregistré', (await page.locator('#settings-screen button', { hasText: '99 Cours Lafayette' }).count()) > 0);
  // Domicile : le récapitulatif propose le trajet retour (étape 6).
  await tap(page, page.locator('#settings-screen button', { hasText: 'Ajouter mon domicile' }).first(), 'Réglages · Ajouter mon domicile');
  await page.waitForSelector('#add-screen:not([hidden]) #address-input', { timeout: 15000 });
  await page.locator('#address-input').pressSequentially('Home Lyon', { delay: 120 });
  await page.waitForFunction(() => document.querySelectorAll('#address-suggestions li').length > 0, null, { timeout: 15000 });
  await page.locator('#address-suggestions li').first().click();
  await page.waitForTimeout(500);
  await tap(page, page.locator('#add-screen .add-confirm'), 'Enregistrer le domicile');
  await page.waitForSelector('#settings-screen:not([hidden])', { timeout: 15000 });
  const homeSaved = await page.evaluate(async () => {
    const { loadSettings } = await import('/assets/js/storage.js');
    return Boolean(loadSettings('prod').home);
  });
  check('réglages : domicile enregistré', homeSaved);

  // 3. Création de « Tournée test » + 2 points.
  await tap(page, page.locator('#settings-screen button[aria-label="Fermer les réglages"]').first(), 'Fermer Réglages');
  await page.waitForSelector('#home-screen:not([hidden])');
  await tap(page, page.locator('#home-screen button[aria-label="Créez votre première tournée type"], #home-screen .pl-tt-first').first(), 'Carte « Créez votre première tournée type »');
  await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 15000 });
  await tap(page, page.locator('#tourtypes-screen button', { hasText: 'Créer une tournée type' }).first(), 'Créer une tournée type');
  await page.waitForSelector('.action-sheet .btn--primary, .action-sheet .pl-btn--primary', { timeout: 15000 });
  await page.locator('#tourtype-name').fill('Tournée test');
  await tap(page, page.locator('.action-sheet .btn--primary, .action-sheet .pl-btn--primary', { hasText: 'Créer' }).first(), 'Créer (feuille)');
  // La création ouvre directement le détail de la tournée type.
  await page.waitForSelector('#tourtype-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(600);
  check('tournée « Tournée test » créée', (await page.locator('#tourtype-screen').textContent()).includes('Tournée test'));

  // Point 1 : magasin « Avant 7h ».
  await tap(page, page.locator('#tourtype-screen button', { hasText: 'Ajouter un point' }).first(), 'Ajouter un point (détail)');
  await page.waitForSelector('#addpoint-screen:not([hidden]) #addpoint-input', { timeout: 15000 });
  await page.locator('#addpoint-input').pressSequentially('Garibaldi Lyon', { delay: 120 });
  await page.locator('#addpoint-input').press('Enter');
  await page.waitForTimeout(1200);
  const found1 = page.locator('#addpoint-screen .pl-ap__found');
  await found1.waitFor({ state: 'visible', timeout: 15000 });
  check('popup : adresse résolue', (await found1.textContent()).includes('Garibaldi'), await found1.textContent());
  await tap(page, page.locator('#addpoint-screen .pl-chip', { hasText: 'Avant 7h' }).first(), 'Créneau « Avant 7h »');
  await page.screenshot({ path: join(OUT, '03-ajout-magasin-390.png') });
  await tap(page, page.locator('#addpoint-screen .sheet-footer .pl-btn--primary').first(), 'À la tournée type');
  await page.waitForSelector('#tourtype-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(600);

  // Point 2 : boutique.
  await tap(page, page.locator('#tourtype-screen button', { hasText: 'Ajouter un point' }).first(), 'Ajouter un point (détail 2)');
  await page.waitForSelector('#addpoint-screen:not([hidden]) #addpoint-input', { timeout: 15000 });
  await page.locator('#addpoint-input').pressSequentially('Bellecour Lyon', { delay: 120 });
  await page.locator('#addpoint-input').press('Enter');
  await page.waitForTimeout(1200);
  await page.locator('#addpoint-screen .pl-ap__found').waitFor({ state: 'visible', timeout: 15000 });
  const found2 = (await page.locator('#addpoint-screen .pl-ap__found').textContent()) ?? '';
  const apState2 = await page.evaluate(async () => {
    const { getState } = await import('/assets/js/state.js');
    const ap = getState().addPoint ?? {};
    return { query: ap.query, selected: ap.selected?.label ?? null, input: document.querySelector('#addpoint-input')?.value ?? null };
  });
  console.log('P2-STATE', JSON.stringify(apState2));
  check('popup 2 : adresse Bellecour résolue', found2.includes('Bellecour'), found2.trim());
  await tap(page, page.locator('#addpoint-screen .pl-segment__item', { hasText: 'Boutique' }).first(), 'Type Boutique');
  await page.screenshot({ path: join(OUT, '04-ajout-boutique-390.png') });
  await tap(page, page.locator('#addpoint-screen .sheet-footer .pl-btn--primary').first(), 'À la tournée type (boutique)');
  await page.waitForSelector('#tourtype-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(600);
  const detailText = await page.locator('#tourtype-screen').textContent();
  check('détail : 2 points (magasin + boutique)', /Place Bellecour|Rue Garibaldi/i.test(detailText) && detailText.includes('2'), detailText.slice(0, 90));
  await page.screenshot({ path: join(OUT, '05-tourtype-detail-390.png') });

  // 4. Retour accueil : rangée tournée type, toucher la carte → Tournée prête.
  // (Fermer le détail revient à la liste, puis la liste revient à l'accueil.)
  await tap(page, page.locator('#tourtype-screen .pl-close, #tourtype-screen button[aria-label*="Fermer"]').first(), 'Fermer détail');
  await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 15000 });
  await tap(page, page.locator('#tourtypes-screen button[aria-label="Fermer les tournées types"]').first(), 'Fermer Tournées types');
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(700);
  const row = await page.locator('#home-screen').textContent();
  check('accueil : « Tournée test · 2 points »', /Tournée test/.test(row) && /2 points/.test(row), row.slice(0, 120));
  // Capture de l'écran Tournées types (liste).
  await tap(page, page.locator('#home-screen button[aria-label="Gérer les tournées types"]').first(), 'Gérer ›');
  await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, '02-tourtypes-390.png') });
  await tap(page, page.locator('#tourtypes-screen button[aria-label="Fermer les tournées types"]').first(), 'Fermer Tournées types');
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(600);
  check('accueil : carte « + Créer »', await page.locator('#home-screen button', { hasText: '+ Créer' }).first().isVisible());
  await page.screenshot({ path: join(OUT, '06-accueil-tournees-390.png') });
  await tap(page, page.locator('#home-screen button, #home-screen [role="button"]', { hasText: 'Tournée test' }).first(), 'Carte « Tournée test »');
  await page.waitForSelector('#tour-screen:not([hidden])', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const tourText = await page.locator('#tour-screen').textContent();
  check('tournée prête : fin de tournée affichée', /Fin de tournée/.test(tourText), tourText.slice(0, 120));
  check('tournée prête : retour domicile', /domicile/i.test(tourText), 'domicile');
  const planState = await page.evaluate(async () => {
    const { getState } = await import('/assets/js/state.js');
    const plan = getState().tour ?? {};
    return { returnToDepot: plan.returnToDepot ?? plan.return_to_depot, hasDepotLeg: /Retour au dépôt \+/.test(document.querySelector('#tour-screen')?.textContent ?? '') };
  });
  check('tournée prête : pas de tronçon vers le dépôt', planState.returnToDepot === false && !planState.hasDepotLeg, JSON.stringify(planState));
  await page.screenshot({ path: join(OUT, '07-tour-prete-390.png') });

  // 5. Démarrer → Pause 1 min → Reprendre → terminer.
  await tap(page, page.locator('#tour-screen .sheet-footer .pl-btn--primary').first(), 'Démarrer la tournée');
  await page.waitForSelector('#live-screen:not([hidden])', { timeout: 30000 });
  await page.waitForTimeout(800);
  await tap(page, page.locator('#live-screen .pl-pause-pill').first(), 'Pilule Pause');
  await page.waitForSelector('#live-screen .pl-pause__chrono', { timeout: 15000 });
  await page.waitForTimeout(61000); // 1 minute de pause → « Pauses 1 · 1 min ».
  const pauseChrono = await page.locator('#live-screen .pl-pause__chrono').textContent();
  check('en pause : chrono ≥ 1:00', /^01:/.test((pauseChrono ?? '').trim()) || /^1:0[0-4]$/.test((pauseChrono ?? '').trim()), pauseChrono);
  await page.screenshot({ path: join(OUT, '08-en-pause-390.png') });
  await tap(page, page.locator('#live-screen .sheet-footer .pl-btn--primary', { hasText: 'Reprendre la tournée' }).first(), 'Reprendre la tournée');
  await page.waitForTimeout(1200);
  const liveHead = await page.locator('#live-screen .pl-title, #live-screen .pl-next__eyebrow').first().textContent();
  check('live : tournée reprise (titre Prochain arrêt)', /Prochain arrêt/.test(liveHead ?? ''), liveHead);
  for (let n = 0; n < 2; n += 1) {
    await page.evaluate(async () => {
      const { getState } = await import('/assets/js/state.js');
      const { nextStop } = await import('/assets/js/live-tour.js');
      const { markArrived, markDone } = await import('/assets/js/live-actions.js');
      const id = nextStop(getState().liveTour)?.id;
      if (id) { await markArrived(id); markDone(id); }
    });
    await page.waitForTimeout(500);
  }
  // Clôture automatique (V1.3.x) : valider le dernier point ferme la tournée
  // (récapitulatif affiché). « Fin de tournée » n'est touché que s'il reste visible.
  const boutonFin = page.locator('#live-screen .pl-btn--finish');
  if (await boutonFin.isVisible().catch(() => false)) {
    await boutonFin.tap();
  }
  await page.waitForSelector('#summary-screen:not([hidden])', { timeout: 30000 });
  await page.waitForTimeout(2000);

  // 6. Récapitulatif : trajet domicile depuis le dernier arrêt, export.
  // La carte Domicile peut arriver après le calcul du trajet : attendre le rendu.
  await page.waitForSelector('#summary-screen .pl-home__title', { timeout: 12000 }).catch(() => {});
  await page.waitForFunction(() => {
    const text = document.querySelector('#summary-screen')?.textContent ?? '';
    return /Domicile/.test(text) && /arrivée ~/i.test(text);
  }, null, { timeout: 12000 }).catch(() => {});
  const summaryText = await page.locator('#summary-screen').textContent();
  check('récap : domicile avec durée et arrivée', /Domicile/.test(summaryText) && /arrivée ~/.test(summaryText), summaryText.slice(0, 140));
  check('récap : domicile visible sans défiler (390×844)', await page.evaluate(() => {
    const card = document.querySelector('#summary-screen .pl-home');
    if (!card) return false;
    const box = card.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  }));
  check('récap : plus de carte « Retour au dépôt »', !/Retour au dépôt/.test(summaryText), summaryText.slice(0, 120));
  await page.screenshot({ path: join(OUT, '09-recap-domicile-390.png') });
  await tap(page, page.locator('#summary-screen .sheet-footer button', { hasText: 'Exporter' }).first(), 'Exporter (récap)');
  await page.waitForSelector('.action-sheet', { timeout: 15000 }).catch(() => {});
  const sheetVisible = await page.locator('.action-sheet').isVisible().catch(() => false);
  if (sheetVisible) {
    await tap(page, page.locator('.action-sheet .btn--block', { hasText: 'CSV' }).first(), 'Format CSV');
    await page.waitForTimeout(800);
  }
  // 7. Retour accueil : « Tournée test » a le bord noir (dernière chargée).
  await tap(page, page.locator('#summary-screen .sheet-footer button', { hasText: 'Fermer' }).first(), 'Fermer récap');
  await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(700);
  const blackBorder = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#home-screen button'));
    const named = cards.find((c) => (c.textContent ?? '').includes('Tournée test'));
    return named
      ? `${getComputedStyle(named).borderTopWidth} ${getComputedStyle(named).borderTopColor}`
      : 'absent';
  });
  check('accueil : « Tournée test » bord noir', /2px.*rgb\(10, 10, 10\)|2px .*#0A0A0A/.test(blackBorder.replace(/\s+/g, ' ')), blackBorder);
  check('aucune erreur JS sur tout le parcours', errors.length === 0, errors.slice(0, 3).join(' | ').slice(0, 140));

  // Passe 2 : captures 360 × 780 (téléphone plus étroit), sans re-vérifier le parcours.
  if (failures === 0) {
    const wk2 = await webkit.launch();
    const ctx2 = await wk2.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, serviceWorkers: 'block' });
    const page2 = await ctx2.newPage();
    installerTuilesLocales(page2);
    await mockGeocode(page2);
    await boot(page2);
    await page2.screenshot({ path: join(OUT, '01-accueil-vide-360.png') });
    await page2.locator('button[aria-label="Réglages"]').first().tap();
    await page2.waitForSelector('#settings-screen:not([hidden])');
    await page2.screenshot({ path: join(OUT, '10-reglages-360.png') });
    await page2.locator('#settings-screen button[aria-label="Fermer les réglages"]').first().tap();
    await page2.waitForSelector('#home-screen:not([hidden])');
    // Injecte directement dépôt, domicile, départ 09:00 et la tournée type « Tournée test »
    // (parcours déjà validé par la passe 1) : 3 points, l'ordre du plan glissé et Bellecour sauté.
    await page2.evaluate(async () => {
      const { saveSettings, putPlace, makePlace } = await import('/assets/js/storage.js');
      // Retour au dépôt désactivé (capture « sans tronçon vers le dépôt »), départ 09:00
      // : Garibaldi « avant 7h » arrivera en retard (bannière + sous-ligne de dépassement).
      saveSettings('prod', {
        depot: { label: '99 Cours Lafayette', lat: 45.7538, lng: 4.8570 },
        home: { label: 'Maison, Lyon', lat: 45.7690, lng: 4.8430 },
        departTime: '09:00',
        returnToDepot: false,
      });
      const { putTourType } = await import('/assets/js/v11.js');
      const a = { ...makePlace({ label: '12 Rue Garibaldi', secondary: '69003 Lyon', lat: 45.7578, lng: 4.8520, source: 'pin' }), type: 'magasin', window: { start: null, end: '07:00' } };
      const b = { ...makePlace({ label: '8 Place Bellecour', secondary: '69002 Lyon', lat: 45.7577, lng: 4.8320, source: 'pin' }), type: 'boutique' };
      const c = { ...makePlace({ label: '51 Cours Vitton', secondary: '69006 Lyon', lat: 45.7712, lng: 4.8570, source: 'pin' }), type: 'magasin', enseigne: 'carrefour-city' };
      await putPlace(a);
      await putPlace(b);
      await putPlace(c);
      await putTourType({ id: 'tt-demo', name: 'Tournée test', placeIds: [c.id, a.id, b.id], skippedToday: [b.id], archivedPlaceIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    });
    await page2.reload({ waitUntil: 'domcontentloaded' });
    // V1.1.1 C7 : attendre la fin de l'écran de chargement avant la capture.
    await page2.waitForFunction(() => { const l = document.querySelector('#app-loader'); return !l || l.hidden || l.classList.contains('is-exiting'); }, null, { timeout: 45000 });
    await page2.waitForSelector('#home-screen:not([hidden])');
    await page2.waitForTimeout(1200);
    await page2.screenshot({ path: join(OUT, '06-accueil-tournees-360.png') });
    await page2.locator('#home-screen button[aria-label="Gérer les tournées types"]').first().tap();
    await page2.waitForSelector('#tourtypes-screen:not([hidden])');
    await page2.waitForTimeout(700);
    await page2.screenshot({ path: join(OUT, '02-tourtypes-360.png') });
    // Détail avec ligne glissée + point sauté (capture 05).
    await page2.locator('#tourtypes-screen button, #tourtypes-screen .pl-tt-card', { hasText: 'Tournée test' }).first().tap();
    await page2.waitForSelector('#tourtype-screen:not([hidden])', { timeout: 15000 });
    await page2.waitForTimeout(900);
    await page2.screenshot({ path: join(OUT, '05-tourtype-detail-360.png') });
    // Popup « Ajouter un point » : magasin (03) puis boutique (04).
    await page2.locator('#tourtype-screen button', { hasText: 'Ajouter un point' }).first().tap();
    await page2.waitForSelector('#addpoint-screen:not([hidden]) #addpoint-input', { timeout: 15000 });
    await page2.locator('#addpoint-input').pressSequentially('Garibaldi Lyon', { delay: 120 });
    await page2.locator('#addpoint-input').press('Enter');
    await page2.waitForTimeout(1200);
    await page2.screenshot({ path: join(OUT, '03-ajout-magasin-360.png') });
    await page2.locator('#addpoint-screen .pl-segment__item', { hasText: 'Boutique' }).first().tap();
    await page2.waitForTimeout(300);
    await page2.screenshot({ path: join(OUT, '04-ajout-boutique-360.png') });
    await page2.locator('#addpoint-screen .pl-close, #addpoint-screen button[aria-label*="Fermer"]').first().tap();
    await page2.waitForSelector('#tourtype-screen:not([hidden])');
    await page2.locator('#tourtype-screen .pl-close, #tourtype-screen button[aria-label*="Fermer"]').first().tap();
    await page2.waitForSelector('#tourtypes-screen:not([hidden])');
    await page2.locator('#tourtypes-screen button[aria-label="Fermer les tournées types"]').first().tap();
    await page2.waitForSelector('#home-screen:not([hidden])');
    await page2.waitForTimeout(600);
    // Tournée prête avec retard (départ 09:00, Garibaldi « avant 7h »).
    await page2.locator('#home-screen button, #home-screen [role="button"]', { hasText: 'Tournée test' }).first().tap();
    await page2.waitForSelector('#tour-screen:not([hidden])', { timeout: 30000 });
    await page2.waitForTimeout(1500);
    await page2.screenshot({ path: join(OUT, '07-tour-prete-360.png') });
    // V1.1.1 C2 : nom sur 16 px, sous-ligne 13 px (type seul) au-dessous ; créneau court.
    const rowShape = await page2.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#tour-screen .pl-order'));
      const withSub = rows.filter((row) => row.querySelector('.pl-order__sub'));
      const plain = withSub.map((row) => (row.querySelector('.pl-order__sub')?.textContent ?? '').trim());
      const target = withSub.find((row) => (row.querySelector('.pl-order__sub')?.textContent ?? '').trim() === 'Magasin')
        ?? withSub[0];
      const label = target?.querySelector('.pl-order__label');
      const sub = target?.querySelector('.pl-order__sub');
      const a = label?.getBoundingClientRect();
      const b = sub?.getBoundingClientRect();
      return {
        subs: plain,
        stacked: Boolean(a && b && b.top >= a.bottom - 1),
        aligned: Boolean(a && b && Math.abs(a.left - b.left) <= 1),
        labelSize: label ? Number.parseFloat(getComputedStyle(label).fontSize) : 0,
        subSize: sub ? Number.parseFloat(getComputedStyle(sub).fontSize) : 0,
      };
    });
    check('tournée : sous-ligne sans durée, 16 px / 13 px sous le nom',
      rowShape.subs.includes('Magasin') && rowShape.stacked && rowShape.aligned
        && rowShape.labelSize === 16 && rowShape.subSize === 13, JSON.stringify(rowShape));
    check('tournée : créneau au format court (avant 7h)',
      rowShape.subs.some((text) => text.includes('avant 7h')), rowShape.subs.join(' | '));
    await page2.locator('#tour-screen .sheet-footer .pl-btn--primary').first().tap();
    await page2.waitForSelector('#live-screen:not([hidden])', { timeout: 30000 });
    await page2.waitForTimeout(600);
    await page2.locator('#live-screen .pl-pause-pill').first().tap();
    await page2.waitForSelector('#live-screen .pl-pause__chrono', { timeout: 15000 });
    await page2.waitForTimeout(1500);
    await page2.screenshot({ path: join(OUT, '08-en-pause-360.png') });
    await page2.locator('#live-screen .sheet-footer .pl-btn--primary', { hasText: 'Reprendre la tournée' }).first().tap();
    await page2.waitForTimeout(1000);
    for (let n = 0; n < 2; n += 1) {
      await page2.evaluate(async () => {
        const { getState } = await import('/assets/js/state.js');
        const { nextStop } = await import('/assets/js/live-tour.js');
        const { markArrived, markDone } = await import('/assets/js/live-actions.js');
        const id = nextStop(getState().liveTour)?.id;
        if (id) { await markArrived(id); markDone(id); }
      });
      await page2.waitForTimeout(400);
    }
    // Clôture automatique (V1.3.x) : le dernier point validé ferme la tournée ;
    // « Fin de tournée » n'est touché que s'il reste visible.
    const boutonFin2 = page2.locator('#live-screen .pl-btn--finish');
    if (await boutonFin2.isVisible().catch(() => false)) {
      await boutonFin2.tap();
    }
    await page2.waitForSelector('#summary-screen:not([hidden])', { timeout: 30000 });
    await page2.waitForTimeout(1500);
    // V1.1.1 C1 : sans retour au dépôt, le domicile part du dernier arrêt.
    const mention2 = await page2.locator('#summary-screen .pl-home__mention').first().textContent().catch(() => '');
    check('récap 360 : mention « Départ du dernier arrêt »',
      /Départ du dernier arrêt \(pas de retour au dépôt\) · trajet non compté/.test(mention2 ?? '')
        || /Départ de votre position · trajet non compté/.test(mention2 ?? ''), mention2);
    await page2.screenshot({ path: join(OUT, '09-recap-domicile-360.png') });
    // Revue d'import en 360 (fixture CSV du modèle).
    await page2.evaluate(async (b64) => {
      const { startImport } = await import('/assets/js/import-actions.js');
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await startImport(new File([bytes], 'import-modele.csv', { type: 'text/csv' }));
    }, readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'import-modele.csv')).toString('base64'));
    await page2.waitForSelector('#importreview-screen:not([hidden])', { timeout: 30000 });
    await page2.waitForTimeout(1500);
    await page2.screenshot({ path: join(OUT, '11-verifier-import-360.png') });
    await wk2.close();
  }

  await wk.close();
  console.log(failures === 0 ? 'JOURNEY OK' : `JOURNEY : ${failures} échec(s)`);
  process.exit(failures === 0 ? 0 : 1);
}

await main().catch((e) => { console.error('CRASH', e); process.exit(1); });
