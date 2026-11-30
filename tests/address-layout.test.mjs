import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';
import { createTour, startTour } from '../public/assets/js/live-tour.js';
import { toTourModel } from '../public/assets/js/tour-model.js';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'recette5');
mkdirSync(OUTPUT, { recursive: true });

const results = [];
let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  const line = `${ok ? 'OK  ' : 'ECHEC'} ${label}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
}

const depot = { label: 'Dépôt', lat: 45.77, lng: 4.83 };
const stops = [
  { id: 's1', label: '12 rue de la République, bâtiment B, escalier 2, Lyon 2e, 69002', lat: 45.764, lng: 4.835 },
  { id: 's2', label: '5 place Bellecour, angle rue de la Barre, Lyon 2e, 69002', lat: 45.760, lng: 4.840 },
  { id: 's3', label: '30 avenue Jean Jaurès, hall C, Lyon 7e, 69100', lat: 45.756, lng: 4.845 },
];
const coords = [[depot.lng, depot.lat], ...stops.map((stop) => [stop.lng, stop.lat]), [depot.lng, depot.lat]];
const legs = coords.slice(0, -1).map((from, index) => ({
  from: index === 0 ? 'depot' : stops[index - 1].id,
  to: index === stops.length ? 'depot' : stops[index].id,
  duration_s: 600,
  distance_m: 900,
  geometry: [from, coords[index + 1]],
}));
const plan = toTourModel({
  order: [0, 1, 2], stops, geometry: coords, legs, duration: 1800, distance: 2700, method: 'held-karp',
}, stops);

const browser = await webkit.launch();
const context = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

async function load(tour) {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ tour: value, depot: point, stops: items, planned }) => {
    localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({ depot: point, stops: items, tour: planned }));
    if (value) localStorage.setItem('prime-logistics-v0:live-tour:prod', JSON.stringify(value));
    else localStorage.removeItem('prime-logistics-v0:live-tour:prod');
  }, { tour, depot, stops, planned: tour ? plan : null });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.screen:not([hidden]) .sheet', { timeout: 20000 });
  await page.evaluate(() => document.getElementById('app-loader')?.remove());
  await page.waitForTimeout(250);
}

await load(null);
const home = await page.evaluate(() => Array.from(document.querySelectorAll('.stop-row-wrap')).map((row) => {
  const label = row.querySelector('.stop-row__label');
  const chip = row.querySelector('.chip');
  const remove = row.querySelector('.row-button');
  const rect = (node) => {
    const box = node.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, height: box.height };
  };
  const style = getComputedStyle(label);
  return {
    title: label.getAttribute('title'),
    text: label.textContent,
    clamp: style.webkitLineClamp,
    lineHeight: Number.parseFloat(style.lineHeight),
    label: rect(label),
    chip: rect(chip),
    remove: rect(remove),
  };
}));
check('trois lignes d’adresse présentes', home.length === 3);
home.forEach((row, index) => {
  check(`adresse ${index + 1} : deux lignes maximum`, row.clamp === '2' && row.label.height <= row.lineHeight * 2 + 2,
    `${Math.round(row.label.height)}px / ${row.lineHeight * 2}px`);
  check(`adresse ${index + 1} : titre complet conservé`, row.title === stops[index].label && row.title.length > row.text.length - 3);
  check(`adresse ${index + 1} : aucun chevauchement`, row.chip.right <= row.label.left && row.label.right <= row.remove.left);
});
await page.screenshot({ path: join(OUTPUT, 'adresses-accueil.png') });

const tour = startTour(createTour({ depot, plan, stops }, { now: Date.parse('2026-11-28T08:00:00Z'), id: 'tour-adresses' }));
await load(tour);
const live = await page.evaluate(() => {
  const active = document.querySelector('.live-stop--active');
  const label = active?.querySelector('.live-stop__label');
  const actions = active?.querySelector('.live-stop__actions');
  const body = active?.querySelector('.live-stop__body');
  const rect = (node) => {
    if (!node) return null;
    const box = node.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  };
  return {
    label: rect(label),
    actions: rect(actions),
    body: rect(body),
    title: label?.getAttribute('title'),
    buttons: Array.from(actions?.querySelectorAll('.btn') ?? []).map((button) => button.textContent.trim()),
    diagnostics: actions ? {
      display: getComputedStyle(actions).display,
      width: getComputedStyle(actions).width,
      justify: getComputedStyle(actions).justifyContent,
      bodyDisplay: getComputedStyle(body).display,
      bodyWidth: getComputedStyle(body).width,
      bodyJustify: getComputedStyle(body).justifyItems,
    } : null,
  };
});
check('point en cours identifié', Boolean(live.label), live.title ?? '');
const liveActions = await page.evaluate(() => {
  const block = document.querySelector('.live-actions');
  const next = document.querySelector('.live-next');
  const rect = (node) => {
    if (!node) return null;
    const box = node.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  };
  return {
    block: rect(block),
    next: rect(next),
    buttons: Array.from(block?.querySelectorAll('.btn') ?? []).map((button) => button.textContent.trim()),
  };
});
check('actions sous le prochain arrêt', liveActions.block?.top >= liveActions.next?.bottom);
check('toutes les actions du point courant', liveActions.buttons.includes('Y aller') && liveActions.buttons.includes('Arrivé') && liveActions.buttons.includes('Terminé') && liveActions.buttons.includes('Échec'));
await page.screenshot({ path: join(OUTPUT, 'adresses-cours.png') });

await page.evaluate(() => {
  const fixture = document.createElement('ol');
  fixture.className = 'steps';
  fixture.innerHTML = '<li class="step"><span class="step-dot"></span><span class="step-copy"><span class="route-label">Adresse très longue sur deux lignes avec un complément</span></span><span class="step-time">08:12</span></li>';
  fixture.id = 'step-fixture';
  fixture.style.cssText = 'position:fixed;top:0;left:0;width:360px;background:#fff;z-index:9999;margin:0;padding:8px';
  document.body.append(fixture);
});
const step = await page.evaluate(() => {
  const item = document.querySelector('#step-fixture .step');
  const columns = getComputedStyle(item).gridTemplateColumns;
  const dot = item.querySelector('.step-dot').getBoundingClientRect();
  const copy = item.querySelector('.step-copy').getBoundingClientRect();
  const time = item.querySelector('.step-time').getBoundingClientRect();
  const label = item.querySelector('.route-label');
  return { columns, dot, copy, time, clamp: getComputedStyle(label).webkitLineClamp };
});
check('grille cercle | adresse | heure', step.columns.split(' ').length === 3, step.columns);
check('trois colonnes sans chevauchement', step.dot.right <= step.copy.left && step.copy.right <= step.time.left);
check('libellé d’étape limité à deux lignes', step.clamp === '2');
await page.screenshot({ path: join(OUTPUT, 'adresses-etapes.png') });

check('aucune erreur JavaScript WebKit', errors.length === 0, errors.join(' | '));
writeFileSync(join(OUTPUT, 'resultats-adresses.json'), JSON.stringify({
  date: new Date().toISOString(),
  navigateur: 'WebKit 27.2, 393x852 tactile',
  assertions: results.length,
  failures,
  results,
  errors,
}, null, 2));
assert.equal(failures, 0, `${failures} échec(s)`);
await browser.close();
console.log(`${results.length} assertions, ${failures} échec(s)`);
