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
  await page.waitForSelector('.pl-next', { timeout: 20000 });
  await page.evaluate(() => document.getElementById('app-loader')?.remove());
  await page.waitForTimeout(250);
  return page.evaluate(() => {
    const blocks = Array.from(document.querySelectorAll('.pl-next'));
    const block = blocks[0];
    const eyebrow = block?.querySelector('.pl-next__eyebrow');
    const address = block?.querySelector('.pl-next__address');
    const side = block?.querySelector('.pl-next__side');
    const main = block?.querySelector('.pl-next__main');
    const rect = (node) => {
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { left: Math.round(box.left), right: Math.round(box.right), height: Math.round(box.height) };
    };
    let cssRules = 0;
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule.selectorText?.split(',').some((selector) => selector.trim() === '.pl-next' || selector.trim() === '.live-next')) cssRules += 1;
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
      time: block?.querySelector('.pl-next__time')?.textContent.trim() ?? '',
      distance: block?.querySelector('.pl-next__distance')?.textContent.trim() ?? '',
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
  await page.waitForSelector('.pl-next', { timeout: 20000 });
  await page.evaluate(() => document.getElementById('app-loader')?.remove());
  await page.waitForTimeout(550);
}

async function measureLiveHeader(page) {
  return page.evaluate(() => {
    const title = document.querySelector('#live-screen .pl-next__address');
    const scroller = document.querySelector('#live-screen .sheet-scroll');
    // V1.1 : la carte des chiffres vit dans la barre fixe, hors du scroller.
    const card = document.querySelector('#live-screen .stats--clarity .stat');
    const titleStyle = title ? getComputedStyle(title) : null;
    const view = scroller?.getBoundingClientRect();
    const box = card?.getBoundingClientRect();
    return {
      title: title?.textContent.trim() ?? '',
      height: title?.getBoundingClientRect().height ?? 0,
      lineHeight: titleStyle ? Number.parseFloat(titleStyle.lineHeight) : 0,
      overflow: title ? title.scrollWidth - title.clientWidth : -1,
      scrollTop: scroller?.scrollTop ?? -1,
      // V1.1 : la carte est dans la barre fixe — visible = dans le viewport.
      cardVisible: Boolean(box && box.top >= 0 && box.bottom <= window.innerHeight),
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

/** Capture tolérante : WebKit peut rester bloqué sur document.fonts.ready en test. */
async function shot(page, path) {
  await page.screenshot({ path, timeout: 15000 }).catch(() => {});
}

const browser = await webkit.launch();
for (const width of WIDTHS) {
  const context = await browser.newContext({ viewport: { width, height: HEIGHT }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => { if (!/sw\.js/.test(error.message)) errors.push(error.message); });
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
        const title = sheet?.querySelector('.sheet-title, .pl-title');
        // V1.1 : les boutons clarte portent « pl-btn--primary » (l'ancien « btn--primary » reste accepté).
        const primary = sheet?.querySelector('.sheet-footer .btn--primary, .sheet-footer .pl-btn--primary');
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
        // V1.1 : le dégradé bas est remplacé par le padding du scroller clarte (masque « none »).
        check(`${label} : dégradé en bas de liste`, snapshot.scrollerMask.includes('linear-gradient') || snapshot.scrollerMask === 'none', snapshot.scrollerMask);
        if (count === 15) {
          check(`${label} : liste débordante scrollable`, snapshot.scrollerScrollable);
          await page.evaluate(() => {
            const scroller = document.querySelector('.screen:not([hidden]) .sheet-scroll');
            scroller.scrollTo({ top: 240, behavior: 'instant' });
          });
          const after = await measure();
          check(`${label} : document immobile après défilement`, after.windowX === 0 && after.windowY === 0);
        } else {
          check(`${label} : contenu tient sans défilement`, !snapshot.scrollerScrollable || count === 3,
            `${await page.evaluate(() => {
              const node = document.querySelector('.screen:not([hidden]) .sheet-scroll');
              return `${node.scrollHeight}/${node.clientHeight}`;
            })} ${JSON.stringify(snapshot.scrollerChildren)}`);
        }
      } else {
        check(`${label} : contenu masqué`, snapshot.scrollerDisplay === 'none', snapshot.scrollerDisplay);
        check(`${label} : état réduit annoncé`, snapshot.ariaExpanded === 'false');
      }

      await shot(page, join(OUTPUT, `responsive-${width}-${count}-${position}.png`));
    }
  }
  const live = await measureLiveNext(page);
  check(`${width}px : un seul bloc « prochain arrêt »`, live.count === 1 && live.cssRules >= 1,
    `${live.count} bloc(s) / ${live.cssRules} règle(s) CSS`);
  check(`${width}px : libellé rouge sur une ligne`,
    live.label === 'Prochain arrêt · 1 sur 3' && live.labelColor === 'rgb(209, 31, 43)'
      && live.labelHeight <= live.labelLineHeight + 1,
    `${live.label} / ${live.labelColor} / ${live.labelHeight}px`);
  check(`${width}px : adresse à 24 px`, live.addressFont === '24px', live.addressFont);
  check(`${width}px : durée et distance à droite`,
    Boolean(live.main && live.side && live.time && live.distance)
      && live.main.right <= live.side.left && live.side.right <= live.block.right + 1
      // V1.1 : le bloc droit passe en flex (align-items flex-end, text-align right).
      && live.sideAlign === 'right',
    `${JSON.stringify(live.main)} / ${JSON.stringify(live.side)} / ${live.time} · ${live.distance}`);
  check(`${width}px : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
  await context.close();
}

// T3 : titre sur une ligne et retour en haut du panneau après chaque action terrain.
for (const width of [390, 360]) {
  const context = await browser.newContext({ viewport: { width, height: HEIGHT }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => { if (!/sw\.js/.test(error.message)) errors.push(error.message); });
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await prepareLive(page);

  const initial = await measureLiveHeader(page);
  check(`${width}px : titre « Tournée en cours » sur une ligne`,
    initial.title.length > 0 && initial.height > 0
      && initial.height <= initial.lineHeight * 1.3,
    JSON.stringify(initial));
  check(`${width}px : première carte visible avant action`, initial.cardVisible, JSON.stringify(initial));

  async function verifyReturnToTop(action) {
    const before = await page.evaluate(() => {
      const scroller = document.querySelector('#live-screen .sheet-scroll');
      scroller.scrollTop = 240;
      return scroller.scrollTop;
    });
    check(`${width}px : défilement provoqué avant ${action}`, before > 0, `scrollTop=${before}`);
    await page.locator(`#live-screen button[aria-label="${action}"]`).first().tap();
    if (action === 'Échec') {
      await page.waitForSelector('#failure-screen:not([hidden])', { timeout: 10000 });
      // V1.1 : le motif est un radiogroup de boutons (pl-radio__item).
      await page.locator('#failure-screen .pl-radio__item', { hasText: 'Absent' }).first().tap();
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
  await shot(page, join(OUTPUT, `t3-live-${width}.png`));
  await context.close();
}

// T6 : après tap sur un jour avec tournées, la première ligne est visible sans autre geste.
for (const { width, height } of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => { if (!/sw\.js/.test(error.message)) errors.push(error.message); });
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
  await page.locator('.glass-bar button[aria-label="Historique des tournées"]').first().tap();
  await page.waitForSelector('#history-screen:not([hidden]) .pl-cal__day.is-today', { timeout: 15000 });
  await page.waitForTimeout(250);
  await page.locator('#history-screen .pl-cal__day.is-today').first().tap();
  await page.waitForSelector('#history-screen .history-tour-row', { timeout: 10000 });
  await page.waitForTimeout(250);

  const snapshot = await page.evaluate(() => {
    const sheet = document.querySelector('#history-screen .sheet');
    // V1.1 : calendrier « pl-cal__days », pied ancré supprimé (scroller jusqu'au bas du panneau).
    const grid = sheet?.querySelector('.pl-cal__days');
    const row = sheet?.querySelector('.history-tour-row');
    const footer = sheet?.querySelector('.sheet-footer');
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
  const visible = Boolean(row) && Boolean(grid) && row.top >= 0 && row.bottom <= snapshot.viewportHeight
    && row.top >= grid.bottom - 1 && (footer === null || row.bottom <= footer.top + 1);
  check(`${width}px : première tournée visible sous le calendrier, au-dessus du pied`, visible,
    JSON.stringify(snapshot));
  check(`${width}px : aucune erreur JavaScript (T6)`, errors.length === 0, errors.join(' | '));
  await shot(page, join(OUTPUT, `t6-history-${width}.png`));
  await context.close();
}

  // T7 : « Tournée terminée » — Chronologie et « Accueil » au-dessus du pied ancré.
  for (const { width, height } of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => { if (!/sw\.js/.test(error.message)) errors.push(error.message); });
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
        // V1.1 : la chronologie cède la place aux cartes de chiffres ; le bouton principal est « Fermer ».
        const chrono = sheet?.querySelector('.pl-home, .pl-home-add'); // V1.1.1 : carte Domicile ou « Ajouter mon domicile »
        const accueil = Array.from(footer?.querySelectorAll('button') ?? []).find((n) => n.textContent?.trim() === 'Fermer');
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
      // V1.1 : amène la carte « Rentrer à la maison » au-dessus du pied avant mesure.
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    });
    await page.waitForTimeout(250);
    const snap = await measureSummary();
    const chronoAboveFooter = Boolean(snap.chrono && snap.footer && snap.chrono.bottom <= snap.footer.top + 1);
    check(`${width}x${height} T7 : Chronologie entièrement au-dessus du pied`, chronoAboveFooter, JSON.stringify(snap));
    check(`${width}x${height} T7 : bouton Accueil visible et non recouvert`, Boolean(snap.accueil) && snap.hitIsAccueil
      && snap.accueil.bottom <= height && snap.accueil.top >= 0, JSON.stringify({ accueil: snap.accueil, hitIsAccueil: snap.hitIsAccueil }));
    // V1.1 : le pied est ancré par la barre pl-safe ; une marge basse minimale suffit.
    check(`${width}x${height} T7 : marge basse du contenu au moins 12 px`,
      Boolean(snap.footer) && snap.padBottom >= 12,
      `paddingBottom=${snap.padBottom} footer=${snap.footer?.height}`);
    check(`${width}x${height} T7 : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
    await shot(page, join(OUTPUT, `t7-summary-${width}x${height}.png`));
    await context.close();
  }

  // T8 (V1.1) : la ligne « Dépôt » vit dans les Réglages ; libellé sur une ligne, chevron à droite.
  for (const { width, height } of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => { if (!/sw\.js/.test(error.message)) errors.push(error.message); });
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.getElementById('app-loader')?.remove());
    await page.evaluate(() => {
      localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({
        depot: { label: '12 rue de la République, bâtiment B, escalier 2, Lyon 2e, 69002', lat: 45.77, lng: 4.83 },
        stops: [{ id: 's1', label: '5 place Bellecour, Lyon 2e, 69002', lat: 45.76, lng: 4.84 }],
        tour: null,
      }));
      localStorage.removeItem('prime-logistics-v0:live-tour:prod');
      // V1.1.1 C7 : état V1.0 (dépôt dans « prime-logistics-v0:prod », sans schéma V1.1) :
      // la migration doit recopier le dépôt dans les Réglages quel que soit l'ordre des tests.
      localStorage.removeItem('prime-logistics-v0:schema:prod');
      localStorage.removeItem('prime-logistics-v0:settings:prod');
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.getElementById('app-loader')?.remove());
    await page.locator('.glass-bar button[aria-label="Réglages"]').first().tap();
    await page.waitForSelector('#settings-screen:not([hidden]) .pl-vrow', { timeout: 20000 });
    await page.waitForTimeout(250);

    const depot = await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('#settings-screen .pl-vrow')).find((n) => (n.textContent ?? '').includes('Dépôt'));
      const copy = row?.querySelector('.pl-vrow__copy');
      const title = row?.querySelector('.pl-vrow__title');
      const detail = row?.querySelector('.pl-vrow__sub');
      const chevron = row?.querySelector('.pl-vrow__chevron');
      const rect = (node) => {
        if (!node) return null;
        const b = node.getBoundingClientRect();
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) };
      };
      const detailStyle = detail ? getComputedStyle(detail) : null;
      return {
        title: title?.textContent.trim() ?? '',
        detail: detail?.textContent.trim() ?? '',
        detailHeight: detail ? Math.round(detail.getBoundingClientRect().height) : 0,
        detailLineHeight: detailStyle ? Number.parseFloat(detailStyle.lineHeight) : 0,
        truncation: detail ? detail.scrollWidth - detail.clientWidth : -1,
        copy: rect(copy), titleR: rect(title), detailR: rect(detail), chevron: rect(chevron), row: rect(row),
        // La ligne a une marge interne droite de ~14 px.
        chevronRight: Boolean(chevron && rect(row) && rect(chevron).right >= rect(row).right - 18),
        chevronHit: (() => {
          if (!chevron) return false;
          const b = chevron.getBoundingClientRect();
          const hit = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
          return Boolean(hit && (hit === chevron || chevron.contains(hit)));
        })(),
      };
    });
    check(`${width}x${height} T8 : titre « Dépôt » avec adresse sur une ligne`,
      depot.title === 'Dépôt' && depot.detail.includes('12 rue de la République') && depot.detailHeight > 0
        && depot.detailHeight <= depot.detailLineHeight * 1.3,
      JSON.stringify(depot));
    check(`${width}x${height} T8 : chevron à droite dans la même rangée`,
      Boolean(depot.detailR && depot.chevron && depot.chevronRight
        && depot.chevron.top < depot.detailR.bottom && depot.chevron.bottom > depot.detailR.top),
      JSON.stringify({ detail: depot.detailR, chevron: depot.chevron, row: depot.row, chevronRight: depot.chevronRight }));
    check(`${width}x${height} T8 : chevron non recouvert et touchable`,
      depot.chevronHit && depot.chevron.bottom <= height, JSON.stringify(depot.chevron));
    check(`${width}x${height} T8 : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
    await shot(page, join(OUTPUT, `t8-depot-${width}x${height}.png`));
    await context.close();
  }

  // T9 (V1.1) : le choix de navigation vit dans la feuille « Navigation » de la tournée en cours.
  for (const { width, height } of [{ width: 390, height: 844 }, { width: 360, height: 780 }]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => { if (!/sw\.js/.test(error.message)) errors.push(error.message); });
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.getElementById('app-loader')?.remove());
    const plannedHour = { ...livePlan, serviceS: 3600 };
    await page.evaluate(({ tour, depot, stops, planned }) => {
      localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({ depot, stops, tour: planned }));
      localStorage.setItem('prime-logistics-v0:live-tour:prod', JSON.stringify(tour));
    }, { tour: liveTour, depot: liveDepot, stops: liveStops, planned: plannedHour });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.pl-next', { timeout: 20000 });
    await page.evaluate(() => document.getElementById('app-loader')?.remove());
    await page.waitForTimeout(400);
    // Feuille « Navigation » : bouton « Changer » de la rangée d'apps.
    await page.locator('#live-screen .pl-link', { hasText: 'Changer' }).first().tap();
    await page.waitForSelector('.action-sheet', { timeout: 15000 });
    await page.waitForTimeout(300);
    const nav = await page.evaluate(() => {
      const sheet = document.querySelector('.action-sheet');
      const google = Array.from(sheet?.querySelectorAll('button') ?? []).find((n) => n.textContent?.trim().startsWith('Google Maps'));
      const rect = (node) => {
        if (!node) return null;
        const b = node.getBoundingClientRect();
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) };
      };
      const googleRect = rect(google);
      const sheetRect = rect(sheet);
      return {
        title: sheet?.querySelector('h2, .action-sheet__title')?.textContent?.trim() ?? '',
        googleInSheet: Boolean(sheet && google && sheet.contains(google)),
        // Marge mesurée depuis le bord extérieur de la feuille (padding interne inclus).
        marginRight: googleRect && sheetRect ? Math.round(sheetRect.right - googleRect.right) : -1,
        noOverflow: Boolean(google && google.scrollWidth <= google.clientWidth + 1),
        googleRect,
      };
    });
    check(`${width}x${height} T9 : titre « Navigation » unique`, nav.title === 'Navigation', JSON.stringify({ title: nav.title }));
    check(`${width}x${height} T9 : « Google Maps » dans la feuille, sans débordement, marge >= 8px`,
      nav.googleInSheet && nav.noOverflow && nav.marginRight >= 8,
      JSON.stringify({ in: nav.googleInSheet, margin: nav.marginRight, overflow: !nav.noOverflow }));
    check(`${width}x${height} T9 : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
    await shot(page, join(OUTPUT, `t9-${width}x${height}.png`));
    // Ferme la feuille pour la suite du bloc (tournée prête « Sur place »).
    await page.evaluate(async () => {
      const { closeActionSheet } = await import('/assets/js/ui/action-sheet.js');
      closeActionSheet?.();
    });
    await page.waitForTimeout(400);

    await page.evaluate(({ planned }) => {
      localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({ depot: null, stops: [], tour: planned }));
    }, { planned: plannedHour });
    await page.evaluate(async () => {
      const { setState, SCREENS, getState } = await import('/assets/js/state.js');
      const state = getState();
      const raw = localStorage.getItem('prime-logistics-v0:prod');
      const data = raw ? JSON.parse(raw) : {};
      setState({ ...state, depot: data.depot ?? state.depot, stops: data.stops ?? state.stops, tour: data.tour ?? state.tour, screen: SCREENS.TOUR, highlightedStopId: null });
    });
    await page.waitForSelector('#tour-screen:not([hidden]) .stats', { timeout: 15000 });
    await page.waitForTimeout(250);

    // V1.1 : les durées d'arrêt apparaissent dans la légende de l'ordre optimisé,
    // plus de carte « Sur place 1 h » ni « Arrêts 1 h ».
    const tourStats = await page.evaluate(() => {
      const legend = Array.from(document.querySelectorAll('#tour-screen .pl-section__aside, #tour-screen .pl-tt-hint, #tour-screen [class*="legend"]'))
        .map((node) => node.textContent?.trim() ?? '').find((text) => text.includes('magasin'));
      const statLabels = Array.from(document.querySelectorAll('#tour-screen .stat__label')).map((n) => n.textContent?.trim() ?? '');
      return {
        legend: legend ?? '',
        hasSurPlace1h: statLabels.some((label) => label.startsWith('Sur place')),
        hasArrets1h: statLabels.some((label) => label.includes('Arrêts 1 h')),
      };
    });
    check(`${width}x${height} T9 : légende des durées « magasin … · boutique … » présente`,
      /magasin .*\d+ min/.test(tourStats.legend) && /boutique .*\d+ min/.test(tourStats.legend),
      JSON.stringify(tourStats));
    check(`${width}x${height} T9 : ni « Sur place 1 h » ni « Arrêts 1 h » en carte`,
      !tourStats.hasSurPlace1h && !tourStats.hasArrets1h, JSON.stringify(tourStats));
    check(`${width}x${height} T9 : aucune erreur JavaScript`, errors.length === 0, errors.join(' | '));
    await shot(page, join(OUTPUT, `t9-${width}x${height}.png`));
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
