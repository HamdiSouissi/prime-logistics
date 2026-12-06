// V1.1 L9 — Import des fixtures `.csv` et `.xlsx` (modèle officiel) : lecture,
// revue « Vérifier l'import » et création de la tournée type, sans enregistrement en cas d'annulation.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { webkit } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';

const APP = process.env.PRIME_APP_URL || 'http://127.0.0.1:8011/';
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
// V1.2 : captures de parcours dans un dossier ignoré par Git (les preuves
// officielles de docs/preuves/v1.1/ ne sont plus réécrites par les tests).
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'output');
let failures = 0;
const check = (label, ok, detail = '') => {
  console.log(ok ? `OK   ${label}` : `ECHEC ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};

async function runImport(page, fileName) {
  const buffer = readFileSync(join(FIXTURES, fileName));
  // Géocodage déterministe : un résultat unique par adresse du modèle.
  await page.route(/action=resolve_address/, async (route) => {
    // apiRequest envoie la requête en POST JSON : lire le corps, pas l'URL.
    const body = route.request().postDataJSON() ?? {};
    const point = String(body.query ?? '').includes('Vitton')
      ? { label: '51 cours Vitton', secondary: '69006 Lyon', source: 'photon', lat: 45.7712, lng: 4.8570 }
      : { label: '8 place Bellecour', secondary: '69002 Lyon', source: 'photon', lat: 45.7577, lng: 4.8320 };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { results: [point], source: 'photon', cached: false, count: 1 } }) });
  });
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.evaluate(async () => {
    localStorage.clear();
    const { clearPlaces } = await import('/assets/js/storage.js');
    await clearPlaces();
    // Store « tours » : efface aussi les tournées types créées par les essais précédents.
    const req = indexedDB.open('prime-logistics-places');
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('tours', 'readwrite');
      tx.objectStore('tours').clear();
      tx.oncomplete = () => db.close();
    };
  });
  await page.reload();
  await page.waitForSelector('#home-screen:not([hidden])');
  await page.evaluate(() => {
    const key = 'prime-logistics-v0:prod';
    const data = JSON.parse(localStorage.getItem(key) ?? '{}');
    data.depot = { label: 'Dépôt Lyon 3e', lat: 45.7538, lng: 4.8570 };
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.reload();
  await page.waitForSelector('#home-screen:not([hidden])');
  await page.waitForTimeout(600);
  await page.evaluate((payload) => {
    const bytes = Uint8Array.from(atob(payload.b64), (c) => c.charCodeAt(0));
    const mime = payload.name.endsWith('.xlsx')
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'text/csv';
    const file = new File([bytes], payload.name, { type: mime });
    import('/assets/js/import-actions.js').then(({ startImport }) => startImport(file));
  }, { name: fileName, b64: buffer.toString('base64') });
  await page.waitForSelector('#importreview-screen:not([hidden])', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const state = await page.evaluate(async () => {
    const { getState } = await import('/assets/js/state.js');
    const review = getState().importReview;
    return {
      stats: Array.from(document.querySelectorAll('#importreview-screen .pl-ir__value')).map((n) => n.textContent.trim()),
      rows: (review?.rows ?? []).map((row) => ({ name: row.name, status: row.status })),
      headline: document.querySelector('#importreview-screen .pl-head .pl-subtitle')?.textContent?.trim(),
      title: document.querySelector('#importreview-screen .pl-title')?.textContent?.trim(),
    };
  });
  return state;
}

const wk = await webkit.launch();
const ctx = await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
installerTuilesLocales(page);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

// CSV.
const csv = await runImport(page, 'import-modele.csv');
check('CSV : écran « Vérifier l\'import »', csv.title === 'Vérifier l’import' || /Vérifier/.test(csv.title ?? ''), String(csv.title));
check('CSV : 2 lignes en revue', csv.rows.length === 2, JSON.stringify(csv.rows));
check('CSV : noms lus', csv.rows.some((r) => /Carrefour City Vitton/.test(r.name)) && csv.rows.some((r) => /Boutique Bellecour/.test(r.name)), JSON.stringify(csv.rows));
check('CSV : localisées (statut)', csv.rows.every((r) => r.status === 'found'), JSON.stringify(csv.rows));
await page.screenshot({ path: join(OUT, '11-verifier-import-390.png') });
// Annulation : aucune tournée type créée.
await page.locator('#importreview-screen .sheet-footer .pl-btn--secondary').tap();
await page.waitForTimeout(800);
const afterCancel = await page.evaluate(async () => {
  const { getTourTypes } = await import('/assets/js/v11.js');
  return (await getTourTypes()).length;
});
check('CSV : annulation sans création', afterCancel === 0, String(afterCancel));

// XLSX (reconstruit à l'identique par ScheduleFileService).
const xlsx = await runImport(page, 'import-modele.xlsx');
check('XLSX : écran de revue ouvert', Boolean(xlsx.title), String(xlsx.title));
check('XLSX : 2 lignes en revue', xlsx.rows.length === 2, JSON.stringify(xlsx.rows));
check('XLSX : noms lus', xlsx.rows.some((r) => /Carrefour City Vitton/.test(r.name)) && xlsx.rows.some((r) => /Boutique Bellecour/.test(r.name)), JSON.stringify(xlsx.rows));
check('XLSX : localisées (statut)', xlsx.rows.every((r) => r.status === 'found'), JSON.stringify(xlsx.rows));
// Confirmation : la tournée type « Tournée 1 » est créée avec 2 points.
const preConfirm = await page.evaluate(async () => {
  const { getState } = await import('/assets/js/state.js');
  const review = getState().importReview;
  return (review?.rows ?? []).map((row) => ({ name: row.name, status: row.status, placeId: row.place?.id ?? null }));
});
console.log('PRE-CONFIRM', JSON.stringify(preConfirm));
await page.locator('#importreview-screen .sheet-footer .pl-btn--primary').tap();
await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(1000);
const afterConfirm = await page.evaluate(async () => {
  const { getTourTypes } = await import('/assets/js/v11.js');
  const { getPlaces } = await import('/assets/js/storage.js');
  const types = await getTourTypes();
  const places = await getPlaces();
  return { types: types.map((t) => `${t.name}:${(t.placeIds ?? []).length}`), places: places.map((p) => `${p.label}:${p.lat.toFixed(4)},${p.lng.toFixed(4)}`) };
});
console.log('AFTER-CONFIRM', JSON.stringify(afterConfirm));
check('XLSX : confirmation → tournée type « Tournée 1 » à 2 points', afterConfirm.types.some((t) => /^Tournée 1:2$/.test(t)), JSON.stringify(afterConfirm.types));
check('aucune erreur JS', errors.length === 0, errors.slice(0, 3).join(' | ').slice(0, 140));

await wk.close();
console.log(failures === 0 ? 'IMPORT OK' : `IMPORT : ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
