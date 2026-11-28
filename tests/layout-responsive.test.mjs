import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'recette5');
const WIDTHS = [360, 393, 430];
const COUNTS = [3, 15];
const HEIGHT = 852;
const SNAP_WAIT = 500;
mkdirSync(OUTPUT, { recursive: true });

const results = [];
let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  const line = `${ok ? 'OK  ' : 'ECHEC'} ${label}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
}

const browser = await webkit.launch();
for (const width of WIDTHS) {
  const context = await browser.newContext({ viewport: { width, height: HEIGHT }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });

  for (const count of COUNTS) {
    const stops = Array.from({ length: count }, (_, index) => ({
      id: `s${index + 1}`,
      label: `${index + 1} — 12 rue de la République, bâtiment B, escalier 2, Lyon 2e, 69002`,
      lat: 45.76 - index * 0.0004,
      lng: 4.83 + index * 0.0004,
    }));
    await page.evaluate((items) => {
      localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({
        depot: { label: 'Dépôt', lat: 45.77, lng: 4.83 },
        stops: items,
        tour: null,
      }));
      localStorage.removeItem('prime-logistics-v0:live-tour:prod');
    }, stops);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.screen:not([hidden]) .sheet', { timeout: 20000 });
    await page.evaluate(() => document.getElementById('app-loader')?.remove());
    await page.addStyleTag({ content: ':root { --safe-bottom: 34px !important; --safe-top: 59px !important; }' });
    await page.waitForTimeout(350);

    async function measure() {
      return page.evaluate(() => {
        const sheet = document.querySelector('.screen:not([hidden]) .sheet');
        const header = sheet?.querySelector('.sheet-drag-header');
        const title = sheet?.querySelector('.sheet-title');
        const primary = sheet?.querySelector('.sheet-footer .btn--primary');
        const scroller = sheet?.querySelector('.sheet-scroll');
        const rect = (node) => {
          if (!node) return null;
          const box = node.getBoundingClientRect();
          return { top: Math.round(box.top), bottom: Math.round(box.bottom), left: Math.round(box.left), right: Math.round(box.right) };
        };
        const style = getComputedStyle(scroller);
        return {
          documentScrollWidth: document.documentElement.scrollWidth,
          documentClientWidth: document.documentElement.clientWidth,
          documentScrollHeight: document.documentElement.scrollHeight,
          documentClientHeight: document.documentElement.clientHeight,
          bodyScrollWidth: document.body.scrollWidth,
          windowX: window.scrollX,
          windowY: window.scrollY,
          sheet: rect(sheet),
          header: rect(header),
          handle: rect(sheet?.querySelector('.sheet-handle')),
          title: rect(title),
          primary: rect(primary),
          scroller: rect(scroller),
          scrollerDisplay: style.display,
          scrollerOverflowY: style.overflowY,
          scrollerOverscroll: style.getPropertyValue('overscroll-behavior') || style.getPropertyValue('overscroll-behavior-y') || style.overscrollBehaviorY,
          scrollerTouch: style.touchAction,
          scrollerChildren: scroller ? Array.from(scroller.children).map((child) => `${child.className}:${Math.round(child.getBoundingClientRect().height)}`) : [],
          scrollerScrollable: scroller ? scroller.scrollHeight > scroller.clientHeight : false,
          scrollerMask: style.maskImage,
          ariaExpanded: sheet?.querySelector('.sheet-handle')?.getAttribute('aria-expanded'),
        };
      });
    }

    for (const position of ['full', 'reduced']) {
      if (position === 'reduced') {
        const full = await measure();
        await page.touchscreen.tap(
          Math.round((full.handle.left + full.handle.right) / 2),
          Math.round((full.handle.top + full.handle.bottom) / 2),
        );
        await page.waitForTimeout(SNAP_WAIT);
      }
      const snapshot = await measure();
      const label = `${width}px / ${count} adresses / ${position}`;
      const visible = Math.min(snapshot.sheet.bottom, HEIGHT) - Math.max(snapshot.sheet.top, 0);

      if (position === 'full') {
        check(`${label} : cran 70 %`, Math.abs(visible / HEIGHT - 0.7) < 0.02, `${visible}px`);
      } else {
        check(`${label} : cran réduit 200–236 px`, visible >= 200 && visible <= 236, `${visible}px`);
      }
      check(`${label} : pas de débordement horizontal`, snapshot.documentScrollWidth <= snapshot.documentClientWidth && snapshot.bodyScrollWidth <= snapshot.documentClientWidth,
        `${snapshot.documentScrollWidth}/${snapshot.documentClientWidth}`);
      check(`${label} : pas de débordement vertical`, snapshot.documentScrollHeight <= snapshot.documentClientHeight,
        `${snapshot.documentScrollHeight}/${snapshot.documentClientHeight}`);
      check(`${label} : panneau dans le viewport`, snapshot.sheet.top >= 0 && snapshot.sheet.left >= 0 && snapshot.sheet.right <= width);
      check(`${label} : poignée et titre visibles`, snapshot.header.top >= snapshot.sheet.top && snapshot.title.bottom <= HEIGHT);
      check(`${label} : bouton principal visible`, Boolean(snapshot.primary) && snapshot.primary.bottom <= HEIGHT);

      if (position === 'full') {
        check(`${label} : seul le scroller défile`, snapshot.scrollerOverflowY === 'auto' && snapshot.scrollerTouch.includes('pan-y'),
          `${snapshot.scrollerOverflowY} / ${snapshot.scrollerTouch} / ${snapshot.scrollerOverscroll}`);
        check(`${label} : dégradé en bas de liste`, snapshot.scrollerMask.includes('linear-gradient'));
        if (count === 15) {
          check(`${label} : liste débordante scrollable`, snapshot.scrollerScrollable);
          await page.evaluate(() => {
            const scroller = document.querySelector('.screen:not([hidden]) .sheet-scroll');
            scroller.scrollTo({ top: 240, behavior: 'instant' });
          });
          const after = await measure();
          check(`${label} : document immobile après défilement`, after.windowX === 0 && after.windowY === 0);
        } else {
          check(`${label} : contenu tient sans défilement`, !snapshot.scrollerScrollable,
            `${await page.evaluate(() => {
              const node = document.querySelector('.screen:not([hidden]) .sheet-scroll');
              return `${node.scrollHeight}/${node.clientHeight}`;
            })} ${JSON.stringify(snapshot.scrollerChildren)}`);
        }
      } else {
        check(`${label} : contenu masqué`, snapshot.scrollerDisplay === 'none', snapshot.scrollerDisplay);
        check(`${label} : état réduit annoncé`, snapshot.ariaExpanded === 'false');
      }

      await page.screenshot({ path: join(OUTPUT, `responsive-${width}-${count}-${position}.png`) });
    }
  }
  check(`${width}px : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
  await context.close();
}

writeFileSync(join(OUTPUT, 'resultats-responsive.json'), JSON.stringify({
  date: new Date().toISOString(),
  navigateur: 'WebKit 27.2, tactile, safe-bottom 34px',
  largeurs: WIDTHS,
  adresses: COUNTS,
  assertions: results.length,
  failures,
  results,
}, null, 2));
assert.equal(failures, 0, `${failures} échec(s)`);
await browser.close();
console.log(`${results.length} assertions, ${failures} échec(s)`);
