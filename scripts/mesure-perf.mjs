// Mesure de performance (outil de mesure, pas un test) — audit du 17/12/2026.
//
// Usage :
//   node scripts/mesure-perf.mjs --etiquette=avant --url=http://127.0.0.1:8021/
//   node scripts/mesure-perf.mjs --etiquette=apres --url=http://127.0.0.1:8022/
//   node scripts/mesure-perf.mjs --comparer            (compare les captures avant/après, pixel à pixel)
//
// Prérequis : base de TEST remplie par `php tests/support/home-fixture.php setup`, serveur local lancé
// avec PRIME_LOGISTICS_CONFIG (jamais config/config.php), Chromium de Playwright.
// Profils : chauffeur 390 × 844 (CPU ×4 + réseau Fast 3G) et admin 1440 × 900 (sans ralentissement).
// Résultats : tests/output/perf-<etiquette>/mesures.json + captures PNG.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));

const COMPTES = {
  chauffeur: { email: 'karim@test.fr', mdp: 'MotDePasseKarim2' }, // comptes de la base de TEST (home-fixture.php)
  admin: { email: 'admin@test.fr', mdp: 'MotDePasseAdmin1' },
};
const FAST_3G = { offline: false, latency: 562.5, downloadThroughput: Math.round((1.6 * 1024 * 1024 / 8) * 0.9), uploadThroughput: Math.round((750 * 1024 / 8) * 0.9) };
const HEURE_FIGEE = new Date('2026-12-17T09:00:00');

// Tuile grise locale : fond de carte identique pour toutes les captures, sans réseau.
const TUILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function preparerPage(page) {
  await page.route(/(basemaps\.cartocdn|tile\.openstreetmap|router\.project-osrm)/, (route) => {
    if (/osrm/.test(route.request().url())) return route.abort();
    return route.fulfill({ status: 200, contentType: 'image/png', body: TUILE });
  });
}

async function seConnecter(browser, url, compte, viewport) {
  const mobile = viewport.width < 600;
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await preparerPage(page);
  await page.goto(url);
  await page.waitForSelector('#login-email', { timeout: 45000 });
  await page.fill('#login-email', compte.email);
  await page.fill('#login-password', compte.mdp);
  await page.click('button.login-submit');
  await page.waitForFunction(() => document.getElementById('app-loader')?.hidden && document.body.dataset.screen !== 'login', null, { timeout: 45000 });
  await page.waitForTimeout(1500);
  const etat = await context.storageState();
  await context.close();
  return etat;
}

async function ouvrirProfil(browser, { viewport, ralenti, etat }) {
  const mobile = viewport.width < 600;
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, storageState: etat });
  await context.clock.setFixedTime(HEURE_FIGEE);
  const page = await context.newPage();
  await preparerPage(page);
  await page.addInitScript(() => {
    window.__lt = 0;
    try {
      new PerformanceObserver((liste) => { for (const e of liste.getEntries()) window.__lt += e.duration; })
        .observe({ type: 'longtask', buffered: true });
    } catch { /* longtask indisponible */ }
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  const reseau = { js: 0, css: 0, total: 0, requetes: 0, types: new Map() };
  cdp.on('Network.responseReceived', (e) => reseau.types.set(e.requestId, e.type));
  cdp.on('Network.requestWillBeSent', () => { reseau.requetes += 1; });
  cdp.on('Network.loadingFinished', (e) => {
    const type = reseau.types.get(e.requestId);
    reseau.total += e.encodedDataLength;
    if (type === 'Script') reseau.js += e.encodedDataLength;
    if (type === 'Stylesheet') reseau.css += e.encodedDataLength;
  });
  const ralentir = async (actif) => {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: actif ? 4 : 1 });
    await cdp.send('Network.emulateNetworkConditions', actif ? FAST_3G : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  };
  if (ralenti) await ralentir(true);
  return { context, page, cdp, reseau, ralentir };
}

async function mesurerChargement(session, url) {
  const { page, reseau } = session;
  reseau.js = 0; reseau.css = 0; reseau.total = 0; reseau.requetes = 0;
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'commit' });
  await page.waitForFunction(() => document.getElementById('app-loader')?.hidden === true, null, { timeout: 120000, polling: 50 });
  const duree = Date.now() - t0;
  const longTasks = await page.evaluate(() => Math.round(window.__lt));
  await page.waitForTimeout(1500);
  return {
    jsKo: Math.round(reseau.js / 1024), cssKo: Math.round(reseau.css / 1024), totalKo: Math.round(reseau.total / 1024),
    requetes: reseau.requetes, dureeMs: duree, longTasksMs: longTasks,
  };
}

async function mesurerImages(page, action) {
  await page.evaluate(() => {
    window.__frames = 0; window.__stop = false;
    const boucle = () => { window.__frames += 1; if (!window.__stop) requestAnimationFrame(boucle); };
    requestAnimationFrame(boucle);
  });
  const t0 = Date.now();
  await action();
  const secondes = (Date.now() - t0) / 1000;
  const images = await page.evaluate(() => { window.__stop = true; return window.__frames; });
  return Math.round((images / secondes) * 10) / 10;
}

async function defilement(page) {
  const centre = { x: page.viewportSize().width / 2, y: page.viewportSize().height * 0.7 };
  await page.mouse.move(centre.x, centre.y);
  return mesurerImages(page, async () => {
    const fin = Date.now() + 3000;
    let sens = 1;
    while (Date.now() < fin) {
      await page.mouse.wheel(0, 140 * sens);
      sens = -sens;
      await page.waitForTimeout(16);
    }
  });
}

async function glisserCarte(page) {
  const boite = await page.locator('#map').boundingBox();
  if (!boite) return null;
  const cx = boite.x + boite.width * 0.5;
  const cy = boite.y + Math.min(boite.height * 0.25, 160);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const fps = await mesurerImages(page, async () => {
    const fin = Date.now() + 3000;
    let pas = 0;
    while (Date.now() < fin) {
      pas += 1;
      await page.mouse.move(cx + Math.cos(pas / 8) * 90, cy + Math.sin(pas / 8) * 60);
      await page.waitForTimeout(16);
    }
  });
  await page.mouse.up();
  return fps;
}

async function attendreWorkerActif(page, delaiMs = 120000) {
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    return Boolean(reg?.active) && reg.active.state === 'activated';
  }, null, { timeout: delaiMs, polling: 500 }).catch(() => undefined);
  await page.waitForTimeout(1500);
}

async function profil(browser, url, nom, viewport, compte, ralenti) {
  const etat = await seConnecter(browser, url, compte, viewport);
  const resultat = { profil: nom };
  // Cache vide : contexte neuf, aucun service worker.
  const froid = await ouvrirProfil(browser, { viewport, ralenti, etat });
  resultat.cacheVide = await mesurerChargement(froid, url);
  await attendreWorkerActif(froid.page);
  // Cache chaud : même contexte, service worker actif.
  resultat.cacheChaud = await mesurerChargement(froid, url);
  await froid.ralentir(false);
  await froid.ralentir(ralenti);
  resultat.defilementImagesParSeconde = await defilement(froid.page);
  resultat.carteImagesParSeconde = await glisserCarte(froid.page);
  await froid.context.close();
  return resultat;
}

// ---------------------------------------------------------------- captures
async function cliquer(page, nom, { exact = true, dock = false } = {}) {
  const portee = dock ? page.locator('#lg-dock') : page;
  const bouton = portee.getByRole('button', { name: nom, exact }).first();
  await bouton.click({ timeout: 8000 });
}
async function stabiliser(page, ms = 1400) {
  await page.waitForTimeout(ms);
  // La capsule « Synchronisé » disparaît d'elle-même : on attend pour des captures identiques.
  await page.waitForFunction(() => !document.querySelector('#island-root *'), null, { timeout: 6000 }).catch(() => undefined);
  await page.evaluate(() => document.activeElement?.blur?.());
}

async function capturer(page, dossier, nom, preparation) {
  try {
    await preparation();
    await stabiliser(page);
    await page.screenshot({ path: join(dossier, `${nom}.png`) });
    return { nom, ok: true };
  } catch (erreur) {
    return { nom, ok: false, raison: String(erreur.message).split('\n')[0] };
  }
}

async function captures(browser, url, dossier) {
  const rapport = [];
  mkdirSync(dossier, { recursive: true });
  const lot = async (compte, viewport, scenario) => {
    const etat = await seConnecter(browser, url, compte, viewport);
    const s = await ouvrirProfil(browser, { viewport, ralenti: false, etat });
    await s.page.goto(url);
    await s.page.waitForFunction(() => document.getElementById('app-loader')?.hidden === true, null, { timeout: 60000 });
    await stabiliser(s.page, 2000);
    await scenario(s.page);
    await s.context.close();
  };
  const ok = (r) => rapport.push(r);

  await lot(COMPTES.chauffeur, { width: 390, height: 844 }, async (page) => {
    ok(await capturer(page, dossier, 'chauffeur-accueil', async () => {}));
    ok(await capturer(page, dossier, 'chauffeur-tournee-prete', async () => {
      await cliquer(page, /Préparer Tournée 1/, { exact: false });
      await page.waitForFunction(() => ['tour', 'live'].includes(document.body.dataset.screen), null, { timeout: 20000 });
    }));
    ok(await capturer(page, dossier, 'chauffeur-tournee-en-cours', async () => {
      await cliquer(page, /Démarrer/, { exact: false });
      await page.waitForFunction(() => document.body.dataset.screen === 'live', null, { timeout: 20000 });
    }));
    // La feuille de livraison (étape B) demande un scan et des données absentes de la base de test : non capturée.
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById('app-loader')?.hidden === true, null, { timeout: 60000 });
    ok(await capturer(page, dossier, 'chauffeur-calendrier', async () => { await cliquer(page, 'Calendrier'); }));
    ok(await capturer(page, dossier, 'chauffeur-reglages', async () => { await cliquer(page, 'Réglages'); }));
  });

  await lot(COMPTES.admin, { width: 1440, height: 900 }, async (page) => {
    for (const [nom, bouton] of [['points', /^Points/], ['tournees', /^Tournées/], ['planning', 'Planning'], ['en-direct', 'En direct'], ['statistiques', 'Statistiques'], ['reglages', 'Réglages']]) {
      ok(await capturer(page, dossier, `admin-ordinateur-${nom}`, async () => { await cliquer(page, bouton, { exact: false, dock: true }); }));
    }
  });

  await lot(COMPTES.admin, { width: 390, height: 844 }, async (page) => {
    for (const [nom, bouton] of [['planning', 'Planning'], ['statistiques', 'Statistiques']]) {
      ok(await capturer(page, dossier, `admin-mobile-${nom}`, async () => { await cliquer(page, bouton, { exact: false, dock: true }); }));
    }
  });
  return rapport;
}

// ---------------------------------------------------------------- comparaison
async function comparer(browser) {
  const avant = join(RACINE, 'tests/output/perf-avant');
  const apres = join(RACINE, 'tests/output/perf-apres');
  const fichiers = readdirSync(avant).filter((f) => f.endsWith('.png') && existsSync(join(apres, f)));
  const page = await browser.newPage();
  const lignes = [];
  for (const f of fichiers) {
    const a = readFileSync(join(avant, f)).toString('base64');
    const b = readFileSync(join(apres, f)).toString('base64');
    const ecart = await page.evaluate(async ([ia, ib]) => {
      const charger = (b64) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = `data:image/png;base64,${b64}`; });
      const [x, y] = await Promise.all([charger(ia), charger(ib)]);
      if (x.width !== y.width || x.height !== y.height) return { tailles: false };
      const lire = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const da = lire(x); const db = lire(y);
      let diff = 0;
      for (let i = 0; i < da.length; i += 4) {
        if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) diff += 1;
      }
      return { pourcent: (diff / (da.length / 4)) * 100 };
    }, [a, b]);
    lignes.push({ capture: f, ...ecart, verdict: ecart.tailles === false ? 'tailles différentes' : (ecart.pourcent > 0.5 ? 'ÉCART' : 'identique') });
  }
  await page.close();
  const sortie = join(apres, 'comparaison.json');
  writeFileSync(sortie, JSON.stringify(lignes, null, 2));
  console.table(lignes);
}

// ---------------------------------------------------------------- programme
const browser = await chromium.launch();
try {
  if (args.comparer) {
    await comparer(browser);
  } else {
    const etiquette = String(args.etiquette || 'avant');
    const url = String(args.url || 'http://127.0.0.1:8021/');
    const dossier = join(RACINE, 'tests/output', `perf-${etiquette}`);
    mkdirSync(dossier, { recursive: true });
    const sortie = { etiquette, url, date: new Date().toISOString(), profils: [] };
    if (!args['sans-mesures']) {
      sortie.profils.push(await profil(browser, url, 'chauffeur 390×844 (CPU ×4, Fast 3G)', { width: 390, height: 844 }, COMPTES.chauffeur, true));
      sortie.profils.push(await profil(browser, url, 'admin 1440×900', { width: 1440, height: 900 }, COMPTES.admin, false));
    }
    if (args['sans-mesures'] && existsSync(join(dossier, 'mesures.json'))) sortie.profils = JSON.parse(readFileSync(join(dossier, 'mesures.json'), 'utf8')).profils ?? [];
    if (!args['sans-captures']) sortie.captures = await captures(browser, url, dossier);
    writeFileSync(join(dossier, 'mesures.json'), JSON.stringify(sortie, null, 2));
    console.log(JSON.stringify(sortie, null, 2));
  }
} finally {
  await browser.close();
}
