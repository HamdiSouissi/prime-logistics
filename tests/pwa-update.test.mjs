// LOT 1 — Tests mises à jour PWA (Playwright Chromium + test unitaire cacheFirst).
// Exécution : node tests/pwa-update.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import http from 'node:http';
import vm from 'node:vm';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PUBLIC_DIR = join(ROOT, 'public');

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`);
    return;
  }
  console.log(`OK ${label}`);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

// ------------------------------------------------ 1. Test unitaire cacheFirst.
async function testerCacheFirstNoCache() {
  const swSource = readFileSync(join(PUBLIC_DIR, 'sw.js'), 'utf8');
  const fetchCalls = [];
  const putCalls = [];
  const fakeCache = {
    async match() { return null; },
    async put(k, v) { putCalls.push({ k, v }); },
  };
  const context = {
    URL,
    Request: class {},
    Response: { error: () => ({ ok: false }) },
    caches: { async open() { return fakeCache; } },
    fetch: async (req, opts) => {
      fetchCalls.push({ req, opts });
      return { ok: true, clone: () => ({ cloned: true }) };
    },
    self: {
      location: { origin: 'http://127.0.0.1:8080', href: 'http://127.0.0.1:8080/sw.js' },
      addEventListener() {},
      skipWaiting() {},
      clients: { claim: async () => {}, matchAll: async () => [] },
    },
  };
  vm.createContext(context);
  vm.runInContext(swSource, context);

  await context.cacheFirst({ url: 'http://127.0.0.1:8080/assets/js/api.js' });
  check(
    'cacheFirst : fetch appelé avec { cache: "no-cache" } si absent du cache',
    fetchCalls.length === 1 && fetchCalls[0].opts?.cache === 'no-cache' && putCalls.length === 1,
    JSON.stringify(fetchCalls[0]?.opts ?? null)
  );
}

// ------------------------------------------------ 2. Test Playwright Chromium.
function rendreIndexHtml() {
  const configSansDb = join(HERE, 'support', 'config-sans-db.php');
  const res = spawnSync(
    'php',
    ['-r', `$_SERVER['REQUEST_METHOD']='GET'; $_SERVER['REQUEST_URI']='/'; require '${join(PUBLIC_DIR, 'index.php').replace(/\\/g, '/')}';`],
    {
      cwd: ROOT,
      env: { ...process.env, PRIME_LOGISTICS_CONFIG: configSansDb },
      encoding: 'utf8',
    }
  );
  if (res.status !== 0 || !res.stdout.includes('<!doctype html>')) {
    throw new Error(`Impossible de rendre public/index.php : ${res.stderr}`);
  }
  return res.stdout;
}

async function testerMiseAJourChromium() {
  const baseHtml = rendreIndexHtml();
  let versionActive = 'v1170';
  let libelleHistorique = 'Historique-vA';

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathName = reqUrl.pathname;

    if (pathName === '/api/' || pathName === '/api') {
      const action = reqUrl.searchParams.get('action') || '';
      const okJson = (data) => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, data }));
      };
      if (action === 'auth.me') {
        okJson({
          utilisateur: { id: 'u1', nom: 'Karim Test', email: 'k@t.fr', role: 'chauffeur', doitChangerMdp: false },
          entreprise: { id: 'e1', nom: 'Prime Test', reglages: { heureDepartHabituelle: '05:00' } },
          csrf: 'csrf-pwa',
        });
        return;
      }
      if (action === 'tours.today') {
        okJson({ today: '2026-12-07', tours: [] });
        return;
      }
      if (action === 'notifications.unread') {
        okJson({ notifications: [] });
        return;
      }
      okJson({});
      return;
    }

    if (pathName === '/' || pathName === '/index.php') {
      // Version servie lue dans la page réelle (plus de numéro figé : v117 ne correspondait plus à v133).
      const versionServie = baseHtml.match(/data-asset-version="(v\d+)"/)?.[1] ?? 'v117';
      const html = baseHtml.split(versionServie).join(versionActive);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(html);
      return;
    }

    const filePath = resolve(PUBLIC_DIR, '.' + pathName);
    if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    if (pathName === '/sw.js') {
      let sw = readFileSync(filePath, 'utf8');
      // VERSION découle d'ASSET_VERSION : remplacer celle-ci suffit.
      sw = sw.replace(/'v\d+'/g, `'${versionActive}'`);
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(sw);
      return;
    }

    if (pathName === '/assets/js/chauffeur-lg.js') {
      let js = readFileSync(filePath, 'utf8');
      js = js.replace("['historique', 'Historique']", `['historique', '${libelleHistorique}']`);
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(js);
      return;
    }

    const ext = extname(filePath);
    const hasV = reqUrl.searchParams.has('v');
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
    if (ext === '.css' || ext === '.js') {
      headers['Cache-Control'] = hasV ? 'public, max-age=31536000, immutable' : 'no-cache';
    }
    res.writeHead(200, headers);
    res.end(readFileSync(filePath));
  });

  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/`;

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    installerTuilesLocales(page);
    await page.route(/api-adresse\.data\.gouv\.fr/, (route) => route.abort());

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#ch-dock', { timeout: 20000 });
    await page.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.body.innerText.includes('Historique-vA'),
      null,
      { timeout: 20000 }
    );

    const verA = await page.evaluate(async () => {
      const worker = navigator.serviceWorker.controller;
      const info = await new Promise((res) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => res(e.data);
        worker.postMessage({ type: 'VERSION' }, [ch.port2]);
      });
      return { page: document.body.dataset.assetVersion, sw: info.assetVersion };
    });
    check('PWA vA : page et service worker alignés sur v1170 + Historique-vA visible', verA.page === 'v1170' && verA.sw === 'v1170', JSON.stringify(verA));

    // Basculer le serveur en vB (nouveau SW + nouveau texte du Dock).
    versionActive = 'v1171';
    libelleHistorique = 'Historique-vB';

    // Recharger UNE SEULE FOIS : le nouveau SW s'active tout seul, controllerchange recharge, et le nouveau texte s'affiche.
    await page.reload({ waitUntil: 'domcontentloaded' });

    const deadline = Date.now() + 20000;
    let texteBVisible = false;
    while (Date.now() < deadline && !texteBVisible) {
      try {
        texteBVisible = await page.evaluate(() => Boolean(document.body?.innerText?.includes('Historique-vB')));
      } catch {
        // Navigation automatique en cours lors du controllerchange.
      }
      if (!texteBVisible) await page.waitForTimeout(150);
    }
    check('PWA vB : nouveau texte « Historique-vB » affiché après 1 rechargement sans action manuelle', texteBVisible);

    // Ouvrir Réglages › À propos et vérifier la concordance page / SW.
    await page.locator('#ch-dock .ch-di[data-cle="reglages"]').click();
    await page.waitForSelector('#settings-screen:not([hidden])', { timeout: 10000 });
    await page.locator('#settings-screen .pl-set', { hasText: 'À propos' }).first().click();
    await page.waitForSelector('.lg-about__ver', { timeout: 10000 });
    await page.waitForFunction(
      () => document.querySelector('.lg-about__ver')?.textContent?.includes('v1171'),
      null,
      { timeout: 10000 }
    );
    const aboutText = await page.locator('.lg-about__ver').textContent();
    const pageTag = await page.evaluate(() => document.body.dataset.assetVersion);
    check(
      'PWA vB : « À propos » affiche la même version (v1171) pour la page et le SW',
      pageTag === 'v1171' && Boolean(aboutText?.includes('v1171')) && !aboutText?.includes('Mise à jour en cours'),
      `page=${pageTag}, about=${aboutText}`
    );

    await context.close();
  } finally {
    await browser.close();
    server.close();
  }
}

await testerCacheFirstNoCache();
await testerMiseAJourChromium();

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures > 0 ? 1 : 0);
