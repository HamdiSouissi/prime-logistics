import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'recette5');
const CYCLES = 10;
// L'aimantation dure 420 ms : on laisse la transformation finir avant de toucher la poignée mobile.
const SNAP_WAIT = 500;

const results = [];
let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  const line = `${ok ? 'OK  ' : 'ECHEC'} ${label}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
}

const browser = await webkit.launch();
const context = await browser.newContext({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});
// Équivalent d'une PWA installée : display-mode standalone côté WebKit.
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
mkdirSync(OUTPUT, { recursive: true });

await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 20000 });
// iPhone 14 Pro : inset bas de 34 px, absent d'un simple viewport de navigateur.
await page.addStyleTag({ content: ':root { --safe-bottom: 34px !important; --safe-top: 59px !important; }' });
async function info() {
  return page.evaluate(() => {
    const sheet = document.querySelector('.screen:not([hidden]) .sheet');
    const handle = sheet?.querySelector('.sheet-handle');
    const header = sheet?.querySelector('.sheet-drag-header');
    const handleRect = handle?.getBoundingClientRect();
    const headerRect = header?.getBoundingClientRect();
    const point = handleRect
      ? { x: Math.round(handleRect.left + handleRect.width / 2), y: Math.round(handleRect.top + handleRect.height / 2) }
      : null;
    const hit = point ? document.elementFromPoint(point.x, point.y) : null;
    return {
      expanded: handle?.getAttribute('aria-expanded'),
      reducedClass: sheet?.classList.contains('is-reduced'),
      offset: Number.parseFloat(sheet?.style.getPropertyValue('--sheet-hidden-offset') || '0'),
      height: Number.parseFloat(sheet?.style.getPropertyValue('--sheet-height') || '0'),
      transition: sheet?.style.transition ?? '',
      visibleHeight: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sheet-visible-height') || '0'),
      handle: point,
      header: headerRect ? { x: headerRect.left, y: headerRect.top, bottom: headerRect.bottom, width: headerRect.width } : null,
      hit: hit ? { tag: hit.tagName, className: hit.className, inHeader: Boolean(hit.closest('.sheet-drag-header')) } : null,
    };
  });
}

function stateOf(snapshot) {
  return `aria=${snapshot.expanded} reduced=${snapshot.reducedClass} h=${snapshot.height} off=${snapshot.offset}`;
}

function isFull(snapshot) {
  const visible = snapshot.height - snapshot.offset;
  return snapshot.expanded === 'true' && snapshot.offset === 0 && !snapshot.reducedClass
    && Math.abs(visible / 852 - 0.7) < 0.02 && Math.abs(snapshot.visibleHeight - visible) < 1;
}

function isReduced(snapshot) {
  const visible = snapshot.height - snapshot.offset;
  return snapshot.expanded === 'false' && snapshot.reducedClass && visible >= 200 && visible <= 236
    && Math.abs(snapshot.visibleHeight - visible) < 1;
}

/** WebKit peut différer la fin de l'aimantation sous charge : on attend l'état, pas un délai fixe. */
async function waitForState(expected, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  let snapshot = await info();
  while (!expected(snapshot) && Date.now() < deadline) {
    await page.waitForTimeout(100);
    snapshot = await info();
  }
  return snapshot;
}

async function reduce() {
  // Attendre la fin de l'aimantation avant de cliquer sur la poignée.
  await page.waitForTimeout(SNAP_WAIT);
  // WebKit + Playwright : touchscreen.tap() ne déclenche pas 'click' sur <button>.
  // Utiliser page.click() sur le sélecteur pour un vrai clic utilisateur.
  await page.click('.sheet-handle');
  return waitForState(isReduced, 3000);
}

async function expandByTap() {
  const before = await info();
  const y = Math.round(before.header.bottom - 10);
  await page.touchscreen.tap(Math.round(before.header.x + before.header.width / 2), y);
  const result = await waitForState(isFull);
  await page.waitForTimeout(100);
  return result;
}

async function expandByDrag() {
  const before = await info();
  // WebKit n'expose pas de swipe via Playwright : on émet le même séquencement de
  // PointerEvent tactiles que celui reçu par le contrôleur sur un vrai iPhone.
  await page.evaluate(async ({ x, y }) => {
    const node = document.elementFromPoint(x, y) ?? document.querySelector('.sheet-handle');
    const send = (type, clientY, pointerId = 7) => {
      node.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId, pointerType: 'touch', clientX: x, clientY,
      }));
    };
    send('pointerdown', y);
    for (let step = 1; step <= 6; step += 1) {
      send('pointermove', y - step * 35);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    send('pointerup', y - 210);
  }, before.handle);
  const result = await waitForState(isFull);
  await page.waitForTimeout(100);
  return result;
}

const firstFull = await info();
check('démarrage en position pleine à 70 %', isFull(firstFull),
  `visible ${Math.round(firstFull.height - firstFull.offset)}px / 852px`);
const firstReduced = await reduce();
check('réduction à 200–236 px avec inset de 34 px', isReduced(firstReduced),
  `visible ${Math.round(firstReduced.height - firstReduced.offset)}px / 852px`);
check('aimantation 420 ms avec la courbe Clarté',
  firstReduced.transition.includes('420ms') && firstReduced.transition.includes('var(--ease-sheet)'),
  firstReduced.transition);
check('poignée cliquable en position réduite', firstReduced.hit?.inHeader === true, JSON.stringify(firstReduced.hit));
await page.screenshot({ path: join(OUTPUT, 'webkit-panneau-reduit.png') });

for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
  const afterTap = await expandByTap();
  check(`cycle ${cycle}/10 appui en-tête : pleine`, isFull(afterTap), stateOf(afterTap));
  const afterReduceTap = await reduce();
  check(`cycle ${cycle}/10 retour réduit par poignée`, isReduced(afterReduceTap), stateOf(afterReduceTap));

  const afterDrag = await expandByDrag();
  check(`cycle ${cycle}/10 glissement vers le haut : pleine`, isFull(afterDrag), stateOf(afterDrag));
  const afterReduceDrag = await reduce();
  // Attendre la fin de l'animation (420 ms + marge)
  await page.waitForTimeout(500);
  check(`cycle ${cycle}/10 retour réduit après glissement`, isReduced(afterReduceDrag), stateOf(afterReduceDrag));
}

check('aucune erreur JavaScript WebKit', errors.length === 0, errors.join(' | '));
writeFileSync(join(OUTPUT, 'resultats-panneau-webkit.json'), JSON.stringify({
  date: new Date().toISOString(),
  url: APP_URL,
  navigator: 'WebKit 27.2, 393x852, DPR 3, standalone simulé, safe-bottom 34px',
  assertions: results.length,
  failures,
  results,
  errors,
}, null, 2));
assert.equal(failures, 0, `${failures} échec(s)`);
await browser.close();
console.log(`${results.length} assertions, ${failures} échec(s)`);
