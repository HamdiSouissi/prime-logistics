import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';
import { createTour, startTour } from '../public/assets/js/live-tour.js';
import { toTourModel } from '../public/assets/js/tour-model.js';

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

const liveDepot = { label: 'Dépôt', lat: 45.77, lng: 4.83 };
const liveStops = [
  { id: 's1', label: '12 rue de la République, Lyon 2e, 69002', lat: 45.764, lng: 4.835 },
  { id: 's2', label: '5 place Bellecour, Lyon 2e, 69002', lat: 45.760, lng: 4.840 },
  { id: 's3', label: '30 avenue Jean Jaurès, Lyon 7e, 69100', lat: 45.756, lng: 4.845 },
];
const liveCoords = [[liveDepot.lng, liveDepot.lat], ...liveStops.map((stop) => [stop.lng, stop.lat]), [liveDepot.lng, liveDepot.lat]];
const liveLegs = liveCoords.slice(0, -1).map((from, index) => ({
  from: index === 0 ? 'depot' : liveStops[index - 1].id,
  to: index === liveStops.length ? 'depot' : liveStops[index].id,
  duration_s: 600,
  distance_m: 2900,
  geometry: [from, liveCoords[index + 1]],
}));
const livePlan = toTourModel({
  order: [0, 1, 2], stops: liveStops, geometry: liveCoords, legs: liveLegs,
  duration: 1800, distance: 8700, method: 'held-karp',
}, liveStops);
const liveTour = startTour(createTour(
  { depot: liveDepot, plan: livePlan, stops: liveStops },
  { now: Date.parse('2026-11-28T08:00:00Z'), id: 'tour-responsive' },
));

async function measureLiveNext(page) {
  await page.evaluate(({ tour, depot, stops, planned }) => {
    localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({ depot, stops, tour: planned }));
    localStorage.setItem('prime-logistics-v0:live-tour:prod', JSON.stringify(tour));
  }, { tour: liveTour, depot: liveDepot, stops: liveStops, planned: livePlan });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.live-next', { timeout: 20000 });
  await page.evaluate(() => document.getElementById('app-loader')?.remove());
  await page.waitForTimeout(250);
  return page.evaluate(() => {
    const blocks = Array.from(document.querySelectorAll('.live-next'));
    const block = blocks[0];
    const eyebrow = block?.querySelector('.live-next__eyebrow');
    const address = block?.querySelector('.live-next__address');
    const side = block?.querySelector('.live-next__side');
    const main = block?.querySelector('.live-next__main');
    const rect = (node) => {
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { left: Math.round(box.left), right: Math.round(box.right), height: Math.round(box.height) };
    };
    let cssRules = 0;
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule.selectorText?.split(',').some((selector) => selector.trim() === '.live-next')) cssRules += 1;
      }
    }
    const labelStyle = eyebrow ? getComputedStyle(eyebrow) : null;
    const sideStyle = side ? getComputedStyle(side) : null;
    return {
      count: blocks.length,
      cssRules,
      label: eyebrow?.textContent.trim() ?? '',
      labelColor: labelStyle?.color ?? '',
      labelHeight: rect(eyebrow)?.height ?? 0,
      labelLineHeight: labelStyle ? Number.parseFloat(labelStyle.lineHeight) : 0,
      addressFont: address ? getComputedStyle(address).fontSize : '',
      block: rect(block),
      main: rect(main),
      side: rect(side),
      sideJustify: sideStyle?.justifyItems ?? '',
      sideAlign: sideStyle?.textAlign ?? '',
      time: block?.querySelector('.live-next__time')?.textContent.trim() ?? '',
      distance: block?.querySelector('.live-next__distance')?.textContent.trim() ?? '',
    };
  });
}

/** Installe une tournée en cours puis attend la fin de l'animation du panneau. */
async function prepareLive(page) {
  await page.evaluate(({ tour, depot, stops, planned }) => {
    localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({ depot, stops, tour: planned }));
    localStorage.setItem('prime-logistics-v0:live-tour:prod', JSON.stringify(tour));
  }, { tour: liveTour, depot: liveDepot, stops: liveStops, planned: livePlan });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.live-next', { timeout: 20000 });
  await page.evaluate(() => document.getElementById('app-loader')?.remove());
  await page.waitForTimeout(550);
}

async function measureLiveHeader(page) {
  return page.evaluate(() => {
    const title = document.querySelector('#live-screen .tour-sheet__head h2');
    const scroller = document.querySelector('#live-screen .sheet-scroll');
    const card = scroller?.querySelector('.stats--clarity .stat');
    const titleStyle = title ? getComputedStyle(title) : null;
    const view = scroller?.getBoundingClientRect();
    const box = card?.getBoundingClientRect();
    return {
      title: title?.textContent.trim() ?? '',
      height: title?.getBoundingClientRect().height ?? 0,
      lineHeight: titleStyle ? Number.parseFloat(titleStyle.lineHeight) : 0,
      overflow: title ? title.scrollWidth - title.clientWidth : -1,
      scrollTop: scroller?.scrollTop ?? -1,
      cardVisible: Boolean(view && box && box.top >= view.top - 1 && box.bottom <= view.bottom + 1),
      card: box ? { top: Math.round(box.top), bottom: Math.round(box.bottom) } : null,
      view: view ? { top: Math.round(view.top), bottom: Math.round(view.bottom) } : null,
    };
  });
}

async function measureDepot(page) {
  return page.evaluate(() => {
    const card = document.querySelector('.screen:not([hidden]) .depot-card');
    const eyebrow = card?.querySelector('.eyebrow');
    const address = card?.querySelector('.truncate');
    const button = card?.querySelector('button');
    const rect = (node) => {
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return {
        top: Math.round(box.top), bottom: Math.round(box.bottom),
        left: Math.round(box.left), right: Math.round(box.right),
      };
    };
    const style = eyebrow ? getComputedStyle(eyebrow) : null;
    const overlap = (a, b) => a && b
      ? Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0
        && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0
      : true;
    const buttonBox = rect(button);
    const labelBox = rect(eyebrow);
    const addressBox = rect(address);
    const hitCenter = (node, box) => {
      if (!node || !box) return false;
      const hit = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
      return Boolean(hit && (hit === node || node.contains(hit)));
    };
    return {
      text: eyebrow?.textContent.trim() ?? '',
      height: labelBox ? labelBox.bottom - labelBox.top : 0,
      lineHeight: style ? Number.parseFloat(style.lineHeight) : 0,
      truncation: eyebrow ? eyebrow.scrollWidth - eyebrow.clientWidth : -1,
      label: labelBox, address: addressBox, button: buttonBox, card: rect(card),
      buttonRight: Boolean(buttonBox && rect(card) && buttonBox.right >= rect(card).right - 2),
      sameRow: Boolean(buttonBox && labelBox && buttonBox.top < labelBox.bottom && buttonBox.bottom > labelBox.top),
      overlapsAddress: overlap(buttonBox, addressBox),
      buttonHit: hitCenter(button, buttonBox),
      addressHit: hitCenter(address, addressBox),
    };
  });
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
  const live = await measureLiveNext(page);
  check(`${width}px : un seul bloc « prochain arrêt »`, live.count === 1 && live.cssRules === 1,
    `${live.count} bloc(s) / ${live.cssRules} règle(s) CSS`);
  check(`${width}px : libellé rouge sur une ligne`,
    live.label === 'Prochain arrêt · 1 sur 3' && live.labelColor === 'rgb(209, 31, 43)'
      && live.labelHeight <= live.labelLineHeight + 1,
    `${live.label} / ${live.labelColor} / ${live.labelHeight}px`);
  check(`${width}px : adresse à 24 px`, live.addressFont === '24px', live.addressFont);
  check(`${width}px : durée et distance à droite`,
    Boolean(live.main && live.side && live.time && live.distance)
      && live.main.right <= live.side.left && live.side.right <= live.block.right + 1
      && live.sideJustify === 'end' && live.sideAlign === 'right',
    `${JSON.stringify(live.main)} / ${JSON.stringify(live.side)} / ${live.time} · ${live.distance}`);
  check(`${width}px : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
  await context.close();
}

// T3 : titre sur une ligne et retour en haut du panneau après chaque action terrain.
for (const width of [390, 360]) {
  const context = await browser.newContext({ viewport: { width, height: HEIGHT }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await prepareLive(page);

  const initial = await measureLiveHeader(page);
  check(`${width}px : titre « Tournée en cours » sur une ligne`,
    initial.title === 'Tournée en cours' && initial.height > 0
      && initial.height <= initial.lineHeight * 1.3 && initial.overflow <= 0,
    JSON.stringify(initial));
  check(`${width}px : première carte visible avant action`, initial.cardVisible, JSON.stringify(initial));

  async function verifyReturnToTop(action) {
    const before = await page.evaluate(() => {
      const scroller = document.querySelector('#live-screen .sheet-scroll');
      scroller.scrollTop = 240;
      return scroller.scrollTop;
    });
    check(`${width}px : défilement provoqué avant ${action}`, before > 0, `scrollTop=${before}`);
    await page.locator(`#live-screen .live-actions button[aria-label="${action}"]`).first().tap();
    if (action === 'Échec') {
      await page.waitForSelector('#failure-screen:not([hidden])', { timeout: 10000 });
      await page.locator('#failure-screen label:has-text("Absent")').first().tap();
      await page.locator('#failure-screen button:has-text("Enregistrer l’échec")').first().tap();
      await page.waitForSelector('#live-screen:not([hidden])', { timeout: 10000 });
    }
    await page.waitForTimeout(550);
    const after = await measureLiveHeader(page);
    check(`${width}px : ${action} — panneau revenu en haut`,
      after.scrollTop === 0 && after.cardVisible, JSON.stringify(after));
  }

  await verifyReturnToTop('Arrivé');
  await verifyReturnToTop('Terminé');
  await verifyReturnToTop('Échec');
  check(`${width}px : aucune erreur JavaScript (T3)`, errors.length === 0, errors.join(' | '));
  await page.screenshot({ path: join(OUTPUT, `t3-live-${width}.png`) });
  await context.close();
}

// T6 : après tap sur un jour avec tournées, la première ligne est visible sans autre geste.
for (const { width, height } of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.getElementById('app-loader')?.remove());
  await page.evaluate(async () => {
    const [{ createTour, startTour, completeTour }, { saveTour }] = await Promise.all([
      import('/assets/js/live-tour.js'), import('/assets/js/history-store.js'),
    ]);
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 8, 0, 0);
    const depot = { label: 'Dépôt', lat: 45.77, lng: 4.83 };
    const stops = [{ id: 's1', label: 'République', lat: 45.764, lng: 4.835 }];
    const tour = completeTour(
      startTour(createTour({ depot, plan: { total_duration_s: 900, total_distance_m: 1200 }, stops },
        { now: start.getTime(), id: 't6-history' }), null, { now: start.getTime() }),
      null, { now: start.getTime() + 3600000 },
    );
    await saveTour(tour);
  });
  await page.locator('.glass-bar button[aria-label="Historique"]').first().tap();
  await page.waitForSelector('#history-screen:not([hidden]) .history-day--active:not([disabled])', { timeout: 15000 });
  await page.waitForTimeout(250);
  await page.locator('#history-screen .history-day--active:not([disabled])').first().tap();
  await page.waitForSelector('#history-screen .history-tour-row', { timeout: 10000 });
  await page.waitForTimeout(250);

  const snapshot = await page.evaluate(() => {
    const sheet = document.querySelector('#history-screen .sheet');
    const grid = sheet?.querySelector('.history-days');
    const row = sheet?.querySelector('.history-tour-row');
    const footer = sheet?.querySelector('.history-footer');
    const scroller = sheet?.querySelector('.sheet-scroll');
    const rect = (node) => {
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { top: Math.round(box.top), bottom: Math.round(box.bottom) };
    };
    return {
      grid: rect(grid), row: rect(row), footer: rect(footer), scroller: rect(scroller),
      scrollTop: scroller?.scrollTop ?? -1,
      scrollHeight: scroller?.scrollHeight ?? -1,
      clientHeight: scroller?.clientHeight ?? -1,
      paddingBottom: scroller ? getComputedStyle(scroller).paddingBottom : '',
      windowY: window.scrollY,
      viewportHeight: window.innerHeight,
      label: row?.textContent.trim().slice(0, 60) ?? '',
    };
  });
  const { grid, row, footer } = snapshot;
  const visible = Boolean(row) && row.top >= 0 && row.bottom <= snapshot.viewportHeight
    && row.top >= grid.bottom - 1 && row.bottom <= footer.top + 1;
  check(`${width}px : première tournée visible sous le calendrier, au-dessus du pied`, visible,
    JSON.stringify(snapshot));
  check(`${width}px : aucune erreur JavaScript (T6)`, errors.length === 0, errors.join(' | '));
  await page.screenshot({ path: join(OUTPUT, `t6-history-${width}.png`) });
  await context.close();
}

  // T7 : « Tournée terminée » — Chronologie et « Accueil » au-dessus du pied ancré.
  for (const { width, height } of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.getElementById('app-loader')?.remove());
    await page.evaluate(async () => {
      const { createTour, startTour, completeTour } = await import('/assets/js/live-tour.js');
      const start = Date.parse('2026-11-28T08:00:00Z');
      const depot = { label: 'Dépôt', lat: 45.77, lng: 4.83 };
      const stops = Array.from({ length: 8 }, (_, i) => ({
        id: `s${i + 1}`, label: `${i + 1} rue de la République, Lyon ${i + 1}e, 6900${i + 1}`,
        lat: 45.764 - i * 0.001, lng: 4.835 + i * 0.001,
      }));
      const live = startTour(createTour(
        { depot, plan: { total_duration_s: 3600, total_distance_m: 12000 }, stops },
        { now: start, id: 't7-summary' },
      ), null, { now: start });
      let tour = live;
      for (let i = 0; i < stops.length; i += 1) {
        tour.stops[i].arrivedAt = new Date(start + i * 300000 + 60000).toISOString();
        tour.stops[i].doneAt = new Date(start + i * 300000 + 180000).toISOString();
        tour.stops[i].status = 'done';
      }
      tour = completeTour(tour, null, { now: start + 3600000 });
      localStorage.setItem('prime-logistics-v0:live-tour:prod', JSON.stringify(tour));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#summary-screen:not([hidden]) .summary-sheet', { timeout: 15000 });
    await page.evaluate(() => document.getElementById('app-loader')?.remove());
    await page.waitForTimeout(500);

    async function measureSummary() {
      return page.evaluate(() => {
        const sheet = document.querySelector('#summary-screen .summary-sheet');
        const scroller = sheet?.querySelector('.sheet-scroll');
        const footer = sheet?.querySelector('.sheet-footer');
        const chrono = Array.from(sheet?.querySelectorAll('h3') ?? []).find((n) => n.textContent?.trim() === 'Chronologie');
        const accueil = Array.from(footer?.querySelectorAll('button') ?? []).find((n) => n.textContent?.trim() === 'Accueil');
        const rect = (node) => {
          if (!node) return null;
          const b = node.getBoundingClientRect();
          return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), height: Math.round(b.height) };
        };
        const footerR = rect(footer);
        const accueilR = rect(accueil);
        const chronoR = rect(chrono);
        const center = accueilR ? { x: Math.round((accueilR.left + accueilR.right) / 2), y: Math.round((accueilR.top + accueilR.bottom) / 2) } : null;
        const hit = center ? document.elementFromPoint(center.x, center.y) : null;
        const padBottom = scroller ? Number.parseFloat(getComputedStyle(scroller).paddingBottom) : NaN;
        return {
          footer: footerR, chrono: chronoR, accueil: accueilR,
          hitIsAccueil: Boolean(accueil && hit && (hit === accueil || accueil.contains(hit))),
          padBottom: Math.round(padBottom),
        };
      });
    }

    await page.evaluate(() => {
      const sheet = document.querySelector('#summary-screen .summary-sheet');
      const scroller = sheet?.querySelector('.sheet-scroll');
      const footer = sheet?.querySelector('.sheet-footer');
      const chrono = Array.from(sheet?.querySelectorAll('h3') ?? []).find((n) => n.textContent?.trim() === 'Chronologie');
      if (scroller && footer && chrono) {
        const footerH = footer.getBoundingClientRect().height;
        const cRect = chrono.getBoundingClientRect();
        const sRect = scroller.getBoundingClientRect();
        const delta = cRect.bottom - (sRect.bottom - footerH);
        if (delta > 0) scroller.scrollTop += delta + 2;
      }
    });
    await page.waitForTimeout(250);
    const snap = await measureSummary();
    const chronoAboveFooter = Boolean(snap.chrono && snap.footer && snap.chrono.bottom <= snap.footer.top + 1);
    check(`${width}x${height} T7 : Chronologie entièrement au-dessus du pied`, chronoAboveFooter, JSON.stringify(snap));
    check(`${width}x${height} T7 : bouton Accueil visible et non recouvert`, Boolean(snap.accueil) && snap.hitIsAccueil
      && snap.accueil.bottom <= height && snap.accueil.top >= 0, JSON.stringify({ accueil: snap.accueil, hitIsAccueil: snap.hitIsAccueil }));
    check(`${width}x${height} T7 : marge basse du contenu égale à la hauteur du pied`,
      Boolean(snap.footer) && Math.abs(snap.padBottom - snap.footer.height) <= 2,
      `paddingBottom=${snap.padBottom} footer=${snap.footer?.height}`);
    check(`${width}x${height} T7 : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
    await page.screenshot({ path: join(OUTPUT, `t7-summary-${width}x${height}.png`) });
    await context.close();
  }

  // T8 : libellé du dépôt sur une ligne, « Modifier » à droite sans recouvrir l'adresse.
  for (const { width, height } of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({
        depot: { label: '12 rue de la République, bâtiment B, escalier 2, Lyon 2e, 69002', lat: 45.77, lng: 4.83 },
        stops: [{ id: 's1', label: '5 place Bellecour, Lyon 2e, 69002', lat: 45.76, lng: 4.84 }],
        tour: null,
      }));
      localStorage.removeItem('prime-logistics-v0:live-tour:prod');
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.screen:not([hidden]) .depot-card', { timeout: 20000 });
    await page.evaluate(() => document.getElementById('app-loader')?.remove());
    await page.waitForTimeout(250);

    const depot = await measureDepot(page);
    check(`${width}x${height} T8 : libellé « Dépôt · départ et retour » sur une ligne`,
      depot.text === 'Dépôt · départ et retour' && depot.height > 0
        && depot.height <= depot.lineHeight * 1.3 && depot.truncation <= 0,
      JSON.stringify(depot));
    check(`${width}x${height} T8 : « Modifier » à droite dans la même rangée`,
      Boolean(depot.label && depot.button && depot.sameRow && depot.buttonRight
        && depot.button.left >= depot.label.right - 1),
      JSON.stringify({ label: depot.label, button: depot.button, card: depot.card }));
    check(`${width}x${height} T8 : bouton sans intersection avec l'adresse`,
      !depot.overlapsAddress && depot.buttonHit && depot.addressHit,
      JSON.stringify({ button: depot.button, address: depot.address, buttonHit: depot.buttonHit, addressHit: depot.addressHit }));
    check(`${width}x${height} T8 : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
    await page.screenshot({ path: join(OUTPUT, `t8-depot-${width}x${height}.png`) });
    await context.close();
  }

  // T9 : Réglages — titre unique, « Google Maps » avec marge ; Tournée prête — « Sur place … ».
  for (const { width, height } of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.getElementById('app-loader')?.remove());
    await page.locator('.glass-bar button[aria-label="Réglages"]').first().tap();
    await page.waitForSelector('#settings-screen:not([hidden]) .settings-nav', { timeout: 15000 });
    await page.waitForTimeout(250);

    const settings = await page.evaluate(() => {
      const nav = document.querySelector('#settings-screen .settings-nav');
      const group = nav?.closest('.settings-group');
      const panel = group?.querySelector('.settings-group__list') ?? group;
      const panelRect = panel?.getBoundingClientRect();
      const google = Array.from(nav?.querySelectorAll('.segmented__button') ?? [])
        .find((node) => node.textContent?.trim() === 'Google Maps');
      const googleLabel = google?.querySelector('.segmented__label');
      const googleRect = googleLabel?.getBoundingClientRect() ?? google?.getBoundingClientRect();
      const titleNodes = Array.from(document.querySelectorAll('#settings-screen *'))
        .filter((node) => node.textContent?.trim() === 'Application de navigation');
      const titleCount = titleNodes.length;
      const marginRight = panelRect && googleRect ? Math.round(panelRect.right - googleRect.right) : -1;
      return {
        titleCount,
        googleInPanel: Boolean(panel && google && panel.contains(google)),
        marginRight,
        noOverflow: Boolean(googleLabel && googleLabel.scrollWidth <= googleLabel.clientWidth + 1),
        panelRight: panelRect ? Math.round(panelRect.right) : null,
        googleRight: googleRect ? Math.round(googleRect.right) : null,
      };
    });
    check(`${width}x${height} T9 : titre « Application de navigation » unique`,
      settings.titleCount === 1, JSON.stringify(settings));
    check(`${width}x${height} T9 : « Google Maps » dans le panneau, sans débordement, marge >= 8px`,
      settings.googleInPanel && settings.noOverflow && settings.marginRight >= 8,
      JSON.stringify(settings));

    const plannedHour = { ...livePlan, serviceS: 3600 };
    await page.evaluate(({ depot, stops, planned }) => {
      localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({ depot, stops, tour: planned }));
      localStorage.removeItem('prime-logistics-v0:live-tour:prod');
    }, { depot: liveDepot, stops: liveStops, planned: plannedHour });
    await page.evaluate(async () => {
      const { setState, SCREENS, getState } = await import('/assets/js/state.js');
      const state = getState();
      const raw = localStorage.getItem('prime-logistics-v0:prod');
      const data = raw ? JSON.parse(raw) : {};
      setState({ ...state, depot: data.depot ?? state.depot, stops: data.stops ?? state.stops, tour: data.tour ?? state.tour, screen: SCREENS.TOUR, highlightedStopId: null });
    });
    await page.waitForSelector('#tour-screen:not([hidden]) .stats', { timeout: 15000 });
    await page.waitForTimeout(250);

    const tourStats = await page.evaluate(() => {
      const stats = Array.from(document.querySelectorAll('#tour-screen .stat')).map((stat) => ({
        label: stat.querySelector('.stat__label')?.textContent?.trim() ?? '',
        value: stat.querySelector('.stat__value')?.textContent?.trim() ?? '',
      }));
      const surPlace = stats.find((item) => item.label.startsWith('Sur place'));
      return {
        labels: stats.map((item) => item.label),
        surPlaceLabel: surPlace?.label ?? '',
        surPlaceValue: surPlace?.value ?? '',
        hasArrets1h: stats.some((item) => item.label.includes('Arrêts 1 h')),
      };
    });
    check(`${width}x${height} T9 : libellé « Sur place 1 h » présent`, tourStats.surPlaceLabel === 'Sur place 1 h',
      JSON.stringify(tourStats));
    check(`${width}x${height} T9 : valeur « Sur place 1 h » = 1 h`, tourStats.surPlaceValue === '1 h',
      JSON.stringify(tourStats));
    check(`${width}x${height} T9 : libellé « Arrêts 1 h » absent`, !tourStats.hasArrets1h,
      JSON.stringify(tourStats));
    check(`${width}x${height} T9 : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
    await page.screenshot({ path: join(OUTPUT, `t9-${width}x${height}.png`) });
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
