// Mesure du glisser de la carte chauffeur (outil de mesure, pas un test) — v1.5-perf, point « carte à 48 i/s ».
//
// Usage : node scripts/mesure-carte.mjs --url=http://127.0.0.1:8021/ [--etiquette=apres] [--sans-trace]
// Trois variantes (chauffeur 390 × 844) : CPU ×4 + Fast 3G (profil de mesure actuel) ; CPU ×4 sans ralentissement réseau ;
// CPU ×4 avec les feuilles de verre (liquid-glass.css, chauffeur-lg.css) désactivées. Mesure seulement : aucun changement de code.
// Pour chaque variante : images par seconde pendant 3 s de glisser, puis une trace Performance (CDP Tracing) du même glisser,
// ventilée en script / style et mise en page / peinture / composition / décodage des tuiles (temps propre, sans double compte).
// Prérequis : base de TEST (home-fixture.php setup) et serveur local ; jamais config/config.php.
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const URL_APP = String(args.url || 'http://127.0.0.1:8021/');
const ETIQUETTE = String(args.etiquette || 'apres');
const FAST_3G = { offline: false, latency: 562.5, downloadThroughput: Math.round((1.6 * 1024 * 1024 / 8) * 0.9), uploadThroughput: Math.round((750 * 1024 / 8) * 0.9) };
const SANS_LIMITE = { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
const TUILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const HEURE_FIGEE = (() => { const d = new Date(); d.setHours(9, 0, 0, 0); return d; })();

const VARIANTES = [
  { nom: 'CPU ×4 + Fast 3G (actuel)', reseau: FAST_3G, verre: true },
  { nom: 'CPU ×4, réseau non ralenti', reseau: SANS_LIMITE, verre: true },
  { nom: 'CPU ×4, feuilles de verre désactivées', reseau: SANS_LIMITE, verre: false },
];

async function ouvrir(browser, etat, variante) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, storageState: etat });
  await context.clock.setFixedTime(HEURE_FIGEE);
  const page = await context.newPage();
  await page.route(/(basemaps\.cartocdn|tile\.openstreetmap|router\.project-osrm)/, (route) => (/osrm/.test(route.request().url())
    ? route.abort() : route.fulfill({ status: 200, contentType: 'image/png', body: TUILE })));
  const cdp = await context.newCDPSession(page);
  await page.goto(URL_APP);
  await page.waitForFunction(() => document.getElementById('app-loader')?.hidden === true, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  if (!variante.verre) {
    await page.evaluate(() => {
      for (const lien of document.querySelectorAll('link[rel="stylesheet"]')) if (/liquid-glass|chauffeur-lg/.test(lien.href)) lien.disabled = true;
    });
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', variante.reseau);
  return { context, page, cdp };
}

async function glisser(page) {
  const boite = await page.locator('#map').boundingBox();
  const cx = boite.x + boite.width * 0.5;
  const cy = boite.y + Math.min(boite.height * 0.25, 160);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.evaluate(() => {
    window.__frames = 0; window.__stop = false;
    const boucle = () => { window.__frames += 1; if (!window.__stop) requestAnimationFrame(boucle); };
    requestAnimationFrame(boucle);
  });
  const t0 = Date.now();
  const fin = t0 + 3000;
  let pas = 0;
  while (Date.now() < fin) {
    pas += 1;
    await page.mouse.move(cx + Math.cos(pas / 8) * 90, cy + Math.sin(pas / 8) * 60);
    await page.waitForTimeout(16);
  }
  const secondes = (Date.now() - t0) / 1000;
  const images = await page.evaluate(() => { window.__stop = true; return window.__frames; });
  await page.mouse.up();
  return { fps: Math.round((images / secondes) * 10) / 10, secondes };
}

// ------------------------------------------------------------------ analyse de trace (temps propre par catégorie)
const CATEGORIES = {
  script: /^(FunctionCall|EvaluateScript|v8\.run|V8\.Execute|EventDispatch|TimerFire|FireAnimationFrame|HitTest|ParseHTML|v8\.callFunction|V8\.GC.*|MajorGC|MinorGC|XHRReadyStateChange|RunMicrotasks)$/,
  styleLayout: /^(UpdateLayoutTree|RecalculateStyles|Layout|UpdateLayout|ScheduleStyleRecalculation|IntersectionObserverController::computeIntersections|ResizeObserver::deliverObservations)$/,
  peinture: /^(Paint|PrePaint|UpdateLayer|UpdateLayerTree|Layerize|PaintImage|RasterTask|Rasterize|GPUTask|CommitLayers|Commit|ImageDecodeTask|Decode Image)$/,
  composition: /^(CompositeLayers|DrawFrame|ProxyMain::BeginMainFrame|BeginMainThreadFrame|Animation::Update|UpdateLayoutTree-compositor|ThreadProxy::ScheduledActionDraw|LayerTreeHostImpl::PrepareToDraw|CompositorFrameSink::SubmitCompositorFrame|Display::DrawAndSwap|SurfaceAggregator::Aggregate|DrawLazyPixelRef)$/,
  decodageTuiles: /^(Decode Image|ImageDecodeTask|Decode LazyPixelRef|ImageFrameGenerator::decode|Decode PNG|ImageResourceContent::.*)$/,
};
function classer(nom) {
  if (CATEGORIES.decodageTuiles.test(nom)) return 'decodageTuiles';
  if (CATEGORIES.script.test(nom)) return 'script';
  if (CATEGORIES.styleLayout.test(nom)) return 'styleLayout';
  if (CATEGORIES.composition.test(nom)) return 'composition';
  if (CATEGORIES.peinture.test(nom)) return 'peinture';
  return null;
}

function analyser(evenements, secondes, fps) {
  const noms = new Map(); // `${pid}:${tid}` -> nom du thread
  for (const e of evenements) if (e.ph === 'M' && e.name === 'thread_name') noms.set(`${e.pid}:${e.tid}`, e.args?.name ?? '');
  // Le processus du rendu de la page : celui dont le thread CrRendererMain a le plus d'événements.
  const parPid = new Map();
  for (const e of evenements) if (noms.get(`${e.pid}:${e.tid}`) === 'CrRendererMain') parPid.set(e.pid, (parPid.get(e.pid) ?? 0) + 1);
  const pidPage = [...parPid.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const threads = new Map();
  for (const e of evenements) {
    if (e.ph !== 'X' || !e.dur) continue;
    const nomThread = noms.get(`${e.pid}:${e.tid}`) ?? '';
    const gpu = /^(CrGpuMain|VizCompositorThread)$/.test(nomThread);
    if (e.pid !== pidPage && !gpu) continue;
    const cle = `${e.pid}:${e.tid}`;
    if (!threads.has(cle)) threads.set(cle, { nom: nomThread, evts: [] });
    threads.get(cle).evts.push(e);
  }
  const total = { script: 0, styleLayout: 0, peinture: 0, composition: 0, decodageTuiles: 0, autre: 0 };
  const parThread = {};
  for (const { nom, evts } of threads.values()) {
    evts.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    const pile = []; // { fin, cat, enfants }
    const propre = [];
    for (const e of evts) {
      while (pile.length && e.ts >= pile[pile.length - 1].fin) pile.pop();
      if (pile.length) pile[pile.length - 1].enfants += e.dur; // le parent perd le temps de l'enfant
      const noeud = { fin: e.ts + e.dur, enfants: 0, nom: e.name, dur: e.dur };
      pile.push(noeud);
      propre.push(noeud);
    }
    for (const n of propre) {
      const propreDur = Math.max(0, n.dur - n.enfants) / 1000;
      const cat = classer(n.nom);
      if (cat === null) {
        if (/^(RunTask|ThreadControllerImpl::RunTask|ThreadPool_RunTask)$/.test(n.nom)) continue; // simple conteneur
        total.autre += propreDur;
        continue;
      }
      total[cat] += propreDur;
      parThread[nom || 'inconnu'] = (parThread[nom || 'inconnu'] ?? 0) + propreDur;
    }
  }
  const sommeConnue = total.script + total.styleLayout + total.peinture + total.composition + total.decodageTuiles;
  const images = Math.max(1, Math.round(fps * secondes));
  const ventile = {};
  for (const [cat, ms] of Object.entries(total)) {
    ventile[cat] = { msTotal: Math.round(ms), msParImage: Math.round((ms / images) * 100) / 100, partPourcent: sommeConnue > 0 ? Math.round((ms / sommeConnue) * 1000) / 10 : 0 };
  }
  return { images, budgetImageMs: Math.round((1000 / 60) * 100) / 100, ventile, parThread: Object.fromEntries(Object.entries(parThread).map(([k, v]) => [k, Math.round(v)])) };
}

async function tracer(page, cdp) {
  const evenements = [];
  cdp.on('Tracing.dataCollected', (e) => evenements.push(...e.value));
  const fini = new Promise((ok) => cdp.once('Tracing.tracingComplete', ok));
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', 'cc', 'gpu', 'viz', 'blink', 'v8'], recordMode: 'recordContinuously' },
  });
  const mesure = await glisser(page);
  await cdp.send('Tracing.end');
  await fini;
  return { mesure, evenements };
}

const browser = await chromium.launch();
try {
  const sessionContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p0 = await sessionContext.newPage();
  await p0.goto(URL_APP);
  await p0.waitForSelector('#login-email', { timeout: 60000 });
  await p0.fill('#login-email', 'karim@test.fr');
  await p0.fill('#login-password', 'MotDePasseKarim2');
  await p0.click('button.login-submit');
  await p0.waitForFunction(() => document.getElementById('app-loader')?.hidden && document.body.dataset.screen !== 'login', null, { timeout: 60000 });
  await p0.waitForTimeout(1500);
  const etat = await sessionContext.storageState();
  await sessionContext.close();

  const resultats = [];
  for (const variante of VARIANTES) {
    const mesures = [];
    for (let essai = 0; essai < 3; essai += 1) {
      const s = await ouvrir(browser, etat, variante);
      mesures.push((await glisser(s.page)).fps);
      await s.context.close();
    }
    const ligne = { variante: variante.nom, fps: mesures, fpsMedian: [...mesures].sort((a, b) => a - b)[1] };
    if (!args['sans-trace']) {
      const s = await ouvrir(browser, etat, variante);
      const { mesure, evenements } = await tracer(s.page, s.cdp);
      ligne.trace = { fpsPendantTrace: mesure.fps, ...analyser(evenements, mesure.secondes, mesure.fps) };
      await s.context.close();
    }
    resultats.push(ligne);
    console.log(JSON.stringify(ligne));
  }
  const dossier = join(RACINE, 'tests/output', `perf-${ETIQUETTE}`);
  mkdirSync(dossier, { recursive: true });
  writeFileSync(join(dossier, 'carte.json'), JSON.stringify({ date: new Date().toISOString(), url: URL_APP, resultats }, null, 2));
} finally {
  await browser.close();
}
