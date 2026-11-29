// Recette n°4 — vrais touchers CDP (Input.dispatchTouchEvent), CPU ralenti x4.
// Aucun clic souris : tous les gestes sont des touchStart/touchMove/touchEnd.
// Prérequis : serveur local sur http://localhost:8000 et Chrome installé.

import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import './support/app-server.mjs';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const CHROME = process.env.PRIME_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUTPUT_DIR = new URL('../docs/preuves/recette4/', import.meta.url);
const WIDTHS = (process.env.PRIME_WIDTHS || '360,393,430').split(',').map(Number);
const HEIGHT = 780;
const CDP_TIMEOUT_MS = 15000;
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Trace immédiate sur disque : un blocage CDP reste localisable même si la sortie est mise en tampon. */
function progress(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  console.log(line.trimEnd());
  appendFileSync(new URL('progression.log', OUTPUT_DIR), line);
}

const results = [];
let assertions = 0;
const failures = [];

function check(name, passed, detail = '') {
  assertions += 1;
  const line = `${passed ? 'OK  ' : 'ÉCHEC'} ${name}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
  if (!passed) failures.push(name);
}

async function launchChrome() {
  if (!existsSync(CHROME)) throw new Error(`Chrome introuvable : ${CHROME}`);
  const profile = join(tmpdir(), `prime-recette4-${process.pid}`);
  const processHandle = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });

  const portFile = join(profile, 'DevToolsActivePort');
  for (let attempt = 0; attempt < 120 && !existsSync(portFile); attempt += 1) await sleep(100);
  if (!existsSync(portFile)) throw new Error('Chrome n’a pas ouvert son port de débogage');

  // Le fichier de port peut précéder l'ouverture réelle du socket : on attend la cible.
  let page = null;
  for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
    if (processHandle.exitCode !== null) break;
    const port = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      page = targets.find((target) => target.type === 'page');
    } catch {
      // Chrome n'a pas encore ouvert son socket.
    }
    if (!page) await sleep(250);
  }
  if (!page) throw new Error('Aucune cible de page CDP');

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Connexion CDP expirée')), CDP_TIMEOUT_MS);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('Connexion CDP refusée')); };
  });

  const pending = new Map();
  const events = [];
  // Chrome n'accepte pas les identifiants dérivés de Date.now() (trop grands) : compteur séquentiel.
  let nextCommandId = 1;
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
      return;
    }
    events.push(message);
  };

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextCommandId;
    nextCommandId += 1;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} sans réponse après ${CDP_TIMEOUT_MS} ms`));
    }, CDP_TIMEOUT_MS);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    socket.send(JSON.stringify({ id, method, params }));
  });

  return { processHandle, socket, events, send, profile };
}

async function evaluate(send, expression) {
  const response = await send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true,
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  }
  return response.result.value;
}

async function waitForServiceWorker(send, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  let previous = null;
  while (Date.now() < deadline) {
    const snapshot = await evaluate(send, `(async () => {
      const registration = await navigator.serviceWorker.getRegistration('/');
      return {
        active: registration?.active?.state ?? null,
        installing: registration?.installing?.state ?? null,
        waiting: registration?.waiting?.state ?? null,
      };
    })()`);
    const label = JSON.stringify(snapshot);
    if (label !== previous) {
      if (process.env.PRIME_TOUCH_DEBUG === '1') progress(`état SW : ${label}`);
      previous = label;
    }
    if (snapshot.active === 'activated') return snapshot.active;
    await sleep(750);
  }
  throw new Error(`Service worker non activé après ${timeoutMs} ms`);
}

async function navigateAndWait(send, url) {
  await send('Page.navigate', { url });
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const ready = await evaluate(send, `document.readyState === 'complete'
      && document.getElementById('app-loader')?.hidden === true
      && !!document.querySelector('.screen:not([hidden]) .sheet')`);
    if (ready) {
      await sleep(250);
      return;
    }
    await sleep(200);
  }
  throw new Error(`Application non prête : ${url}`);
}

async function installClickCounter(send) {
  await evaluate(send, `if (!window.__clickCounterInstalled) {
      window.__clickCounterInstalled = true;
      document.addEventListener('click', (event) => {
        if (event.target.closest('button[aria-label="Recentrer la carte"]')) window.__clickCount += 1;
      }, true);
    }
    window.__clickCount = 0; true`);
}

async function geometry(send) {
  return evaluate(send, `(() => {
    const sheet = document.querySelector('.screen:not([hidden]) .sheet');
    const viewport = window.visualViewport?.height || innerHeight;
    const rect = sheet.getBoundingClientRect();
    const visible = Math.max(0, Math.min(viewport, rect.bottom) - Math.max(0, rect.top));
    const handle = sheet.querySelector('.sheet-handle').getBoundingClientRect();
    const button = document.querySelector('button[aria-label="Recentrer la carte"]');
    let hit = null;
    if (button) {
      const bounds = button.getBoundingClientRect();
      const element = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      hit = element === button || button.contains(element);
    }
    return {
      viewport,
      visible: Math.round(visible),
      ratio: Number((visible / viewport).toFixed(3)),
      height: getComputedStyle(sheet).height,
      transform: getComputedStyle(sheet).transform,
      handle: { x: Math.round(handle.left + handle.width / 2), y: Math.round(handle.top + handle.height / 2) },
      clickable: hit,
      clickCount: window.__clickCount || 0,
      overlays: document.querySelectorAll('.dialog-backdrop, .action-backdrop, .loading-overlay').length,
      collapsedClass: sheet.className.includes('sheet--collapsed'),
      className: sheet.className,
    };
  })()`);
}

async function touchTap(send, x, y) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await sleep(80);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(700);
}

async function touchDrag(send, x, from, to) {
  const debug = process.env.PRIME_TOUCH_DEBUG === '1';
  if (debug) {
    await evaluate(send, `(() => {
      window.__pointerEvents = [];
      const header = document.querySelector('.screen:not([hidden]) .sheet-handle').parentElement;
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) {
        header.addEventListener(type, (event) => {
          window.__pointerEvents.push({
            type, id: event.pointerId, y: Math.round(event.clientY),
            capture: header.hasPointerCapture(event.pointerId),
          });
        }, true);
      }
      return true;
    })()`);
  }
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from, id: 1 }] });
  const steps = 10;
  for (let index = 1; index <= steps; index += 1) {
    const y = from + ((to - from) * index) / steps;
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
    await sleep(35);
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(800);
  if (debug) {
    const log = await evaluate(send, 'window.__pointerEvents');
    progress(`geste ${Math.round(from)}→${Math.round(to)} : ${JSON.stringify(log)}`);
    progress(`géométrie après geste : ${JSON.stringify(await geometry(send))}`);
  }
}

async function assertButtonAlive(send, label) {
  await installClickCounter(send);
  const before = await evaluate(send, 'window.__clickCount');
  const point = await evaluate(send, `(() => {
    const button = document.querySelector('button[aria-label="Recentrer la carte"]');
    const rect = button.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  await touchTap(send, point.x, point.y);
  const after = await evaluate(send, 'window.__clickCount');
  const state = await geometry(send);
  check(`${label} : bouton applicatif cliquable`, after === before + 1 && state.clickable,
    `clics ${before} → ${after}, cible ${state.clickable}, superpositions ${state.overlays}`);
  return state;
}

async function screenshot(send, name) {
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
  writeFileSync(new URL(`${name}.jpg`, OUTPUT_DIR), Buffer.from(shot.data, 'base64'));
}

async function assertRatio(send, expected, label) {
  const state = await geometry(send);
  check(`${label} : panneau à ${Math.round(expected * 100)} %`,
    Math.abs(state.ratio - expected) <= 0.04,
    `visible ${state.visible}px / viewport ${state.viewport}px = ${state.ratio}, ${state.height}, ${state.transform}`);
  return state;
}

async function assertReduced(send, label) {
  const state = await geometry(send);
  check(`${label} : panneau réduit 200–236 px`,
    state.visible >= 200 && state.visible <= 236,
    `visible ${state.visible}px / viewport ${state.viewport}px = ${state.ratio}, ${state.height}, ${state.transform}`);
  return state;
}

async function run() {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  writeFileSync(new URL('progression.log', OUTPUT_DIR), '');
  progress('Démarrage du test tactile');
  const chrome = await launchChrome();
  progress('Chrome CDP connecté');
  const { send, events } = chrome;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  progress('Domaines CDP activés');

  try {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await send('Emulation.setCPUThrottlingRate', { rate: 4 });
    progress('Toucher et CPU x4 configurés');

    // Le cache v4 est injecté avant la toute première installation du SW :
    // l'activate de prime-v25 doit donc le supprimer, comme sur un téléphone qui met à jour.
    await send('Emulation.setDeviceMetricsOverride', {
      width: 393, height: HEIGHT, deviceScaleFactor: 2, mobile: true,
    });
    await send('Page.navigate', { url: new URL('offline.html', APP_URL).href });
    await sleep(500);
    await evaluate(send, `(async () => {
      const cache = await caches.open('prime-v4-shell');
      await cache.put('/assets/css/screens.css', new Response('/* ancien */ .home-sheet { max-height: 132px; }', { headers: { 'content-type': 'text/css' } }));
      await cache.put('/assets/js/ui/sheet.js', new Response('/* ancien */', { headers: { 'content-type': 'application/javascript' } }));
      return await caches.keys();
    })()`);
    progress('Ancien cache prime-v4 injecté avant la première navigation');

    for (const width of WIDTHS) {
      progress(`Largeur ${width}px : début`);
      await send('Emulation.setDeviceMetricsOverride', {
        width, height: HEIGHT, deviceScaleFactor: 2, mobile: true,
      });
      await navigateAndWait(send, APP_URL);
      if (process.env.PRIME_TOUCH_DEBUG === '1' && width === WIDTHS[0]) {
        const early = await evaluate(send, `(async () => {
          const registrations = await navigator.serviceWorker.getRegistrations();
          return {
            controller: navigator.serviceWorker.controller?.scriptURL ?? null,
            registrations: registrations.map((registration) => ({
              scope: registration.scope, active: registration.active?.state ?? null,
              installing: registration.installing?.state ?? null,
              waiting: registration.waiting?.state ?? null,
            })),
            caches: await caches.keys(),
          };
        })()`);
        progress(`état SW après premier chargement : ${JSON.stringify(early)}`);
      }
      await installClickCounter(send);

      const initial = await assertRatio(send, 0.7, `${width}px lancement`);
      check(`${width}px poignée accessible au toucher`, initial.clickable, `cible ${initial.clickable}`);
      await assertButtonAlive(send, `${width}px lancement`);

      await touchTap(send, initial.handle.x, initial.handle.y);
      await assertReduced(send, `${width}px appui poignée`);
      await assertButtonAlive(send, `${width}px après appui poignée`);

      const reduced = await geometry(send);
      await touchTap(send, reduced.handle.x, reduced.handle.y);
      await assertRatio(send, 0.7, `${width}px second appui poignée`);
      await assertButtonAlive(send, `${width}px après second appui`);

      const full = await geometry(send);
      await touchDrag(send, full.handle.x, full.handle.y, full.handle.y + Math.round(HEIGHT * 0.4));
      await assertReduced(send, `${width}px glissement vers le cran réduit`);
      await assertButtonAlive(send, `${width}px après glissement bas`);

      const down = await geometry(send);
      await touchDrag(send, down.handle.x, down.handle.y, down.handle.y - Math.round(HEIGHT * 0.4));
      await assertRatio(send, 0.7, `${width}px glissement retour 70 %`);
      await assertButtonAlive(send, `${width}px après glissement haut`);

      await screenshot(send, `tactile-${width}`);
    }

    // Contrôle après les trois largeurs : le cache injecté au départ doit avoir disparu.
    await send('Emulation.setDeviceMetricsOverride', {
      width: 393, height: HEIGHT, deviceScaleFactor: 2, mobile: true,
    });
    await navigateAndWait(send, APP_URL);
    progress('Attente de l’activation du service worker');
    await waitForServiceWorker(send);
    progress('Service worker activé');
    if (process.env.PRIME_TOUCH_DEBUG === '1') {
      const swState = await evaluate(send, `(async () => {
        const registrations = await navigator.serviceWorker.getRegistrations();
        const single = await navigator.serviceWorker.getRegistration?.('/');
        return {
          supported: 'serviceWorker' in navigator,
          controller: navigator.serviceWorker.controller?.scriptURL ?? null,
          single: single ? { scope: single.scope, active: single.active?.state ?? null } : null,
          resources: performance.getEntriesByType('resource')
            .filter((entry) => entry.name.includes('sw.js'))
            .map((entry) => entry.name),
          registrations: registrations.map((registration) => ({
            scope: registration.scope,
            active: registration.active?.state ?? null,
            installing: registration.installing?.state ?? null,
            waiting: registration.waiting?.state ?? null,
          })),
          caches: await caches.keys(),
        };
      })()`);
      progress(`état service worker : ${JSON.stringify(swState)}`);
    }
    const update = await evaluate(send, `(async () => {
      const names = await caches.keys();
      const response = await fetch('/assets/css/screens.css?v=v25');
      const css = await response.text();
      return { names, hasPixelRule: css.includes('var(--sheet-height'), staleRule: css.includes('max-height: 132px') };
    })()`);
    check('mise à jour : ancien cache supprimé', !update.names.includes('prime-v4-shell'), update.names.join(', '));
    check('mise à jour : CSS courant servi sans mélange',
      update.hasPixelRule && !update.staleRule, `règle pixels ${update.hasPixelRule}, ancienne règle ${update.staleRule}`);
    const afterUpdate = await geometry(send);
    check('mise à jour : panneau correct',
      Math.abs(afterUpdate.ratio - 0.7) <= 0.04 && !afterUpdate.collapsedClass,
      `${afterUpdate.ratio}, classes ${afterUpdate.className}`);

    // dvh simulé non supporté : le panneau ne doit pas en dépendre.
    const patched = await evaluate(send, `(() => {
      try {
        const original = CSS.supports.bind(CSS);
        CSS.supports = (property, value) => String(value).includes('dvh') ? false : original(property, value);
        return CSS.supports('height', '100dvh') === false;
      } catch { return false; }
    })()`);
    check('dvh simulé absent', patched, `CSS.supports patché : ${patched}`);
    await navigateAndWait(send, APP_URL);
    await assertRatio(send, 0.7, 'dvh désactivé');

    const debugState = await evaluate(send, `({ env: document.body.dataset.env, panel: !!document.querySelector('.debug-panel') })`);
    check('mode debug limité à dev',
      debugState.env === 'dev' ? debugState.panel : !debugState.panel,
      `env ${debugState.env}, encart ${debugState.panel}`);

    const exceptions = events.filter((event) => event.method === 'Runtime.exceptionThrown');
    check('aucune erreur JavaScript capturée', exceptions.length === 0,
      exceptions.map((event) => event.params.exceptionDetails.text).join(' | '));

    writeFileSync(new URL('resultats-tactile.json', OUTPUT_DIR), `${JSON.stringify({
      date: new Date().toISOString(), url: APP_URL, widths: WIDTHS, cpuRate: 4,
      assertions, failures, results,
    }, null, 2)}\n`);
  } finally {
    chrome.socket.close();
    chrome.processHandle.kill();
  }

  console.log(`\n${assertions} assertions, ${failures.length} échec(s)`);
  if (failures.length > 0) process.exitCode = 1;
}

run().catch((error) => {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  progress(`ARRÊT : ${error.message}`);
  console.error(error);
  process.exitCode = 1;
});
