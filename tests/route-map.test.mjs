import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';
import {
  applyStopAction, completeTour, createTour, startTour,
} from '../public/assets/js/live-tour.js';
import { toTourModel } from '../public/assets/js/tour-model.js';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'recette5');
const T0 = Date.parse('2026-11-28T08:00:00.000Z');
const depot = { label: 'Dépôt', lat: 45.770, lng: 4.830 };
const stops = [
  { id: 's1', label: '12 rue de la République, Lyon 2e', lat: 45.764, lng: 4.835 },
  { id: 's2', label: '5 place Bellecour, Lyon 2e', lat: 45.760, lng: 4.840 },
  { id: 's3', label: '30 avenue Jean Jaurès, Lyon 7e', lat: 45.756, lng: 4.845 },
  { id: 's4', label: '8 rue Garibaldi, Lyon 3e', lat: 45.752, lng: 4.850 },
];
const coords = [[depot.lng, depot.lat], ...stops.map((stop) => [stop.lng, stop.lat]), [depot.lng, depot.lat]];
const legs = coords.slice(0, -1).map((from, index) => ({
  from: index === 0 ? 'depot' : stops[index - 1].id,
  to: index === stops.length ? 'depot' : stops[index].id,
  duration_s: 600,
  distance_m: 900,
  geometry: [from, coords[index + 1]],
}));
const planResult = {
  order: [0, 1, 2, 3],
  stops,
  geometry: coords,
  legs,
  duration: 2400,
  distance: 3600,
  method: 'held-karp',
};
const plan = toTourModel(planResult, stops);

function action(tour, id, type, offset, reason) {
  const input = { now: T0 + offset * 60_000 };
  if (type === 'failed') input.reason = reason;
  else if (reason) input.note = reason;
  return applyStopAction(tour, id, type, input);
}

function scenario(name, tour, expected, weights) {
  return { name, tour, expected, weights };
}

function scenarios() {
  const created = createTour({ depot, plan, stops }, { now: T0, id: 'tour-4points' });
  const running = startTour(created, null, { now: T0 + 60_000 });
  const atFirst = action(running, 's1', 'arrive', 2);
  const afterFirst = action(atFirst, 's1', 'done', 3);
  const atSecond = action(afterFirst, 's2', 'arrive', 4);
  const failedSecond = action(atSecond, 's2', 'failed', 5, 'Absent');
  const atThird = action(failedSecond, 's3', 'arrive', 6);
  const doneThird = action(atThird, 's3', 'done', 7);
  const atFourth = action(doneThird, 's4', 'arrive', 8);
  const doneFourth = action(atFourth, 's4', 'done', 9);
  const finished = completeTour(doneFourth, null, { now: T0 + 600_000 });

  return [
    scenario('01-demarree', running, Array(5).fill('#0A0A0A'), [7, 5, 5, 5, 5]),
    scenario('02-arrive-point-1', atFirst, Array(5).fill('#0A0A0A'), [7, 5, 5, 5, 5]),
    scenario('03-arrive-point-2', atSecond, ['#B9B9BE', '#0A0A0A', '#0A0A0A', '#0A0A0A', '#0A0A0A'], [4, 7, 5, 5, 5]),
    scenario('04-echec-point-2', failedSecond, ['#B9B9BE', '#B9B9BE', '#0A0A0A', '#0A0A0A', '#0A0A0A'], [4, 4, 7, 5, 5]),
    scenario('05-point-4-en-cours', atFourth, ['#B9B9BE', '#B9B9BE', '#B9B9BE', '#0A0A0A', '#0A0A0A'], [4, 4, 4, 7, 5]),
    scenario('06-terminee', finished, Array(5).fill('#B9B9BE'), Array(5).fill(4)),
  ];
}

const results = [];
let failures = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  const line = `${ok ? 'OK  ' : 'ECHEC'} ${label} — ${JSON.stringify(actual)}${ok ? '' : ` (attendu ${JSON.stringify(expected)})`}`;
  results.push(line);
  console.log(line);
}

const browser = await webkit.launch();
const context = await browser.newContext({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
mkdirSync(OUTPUT, { recursive: true });

for (const scenario of scenarios()) {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ tour, planned, depot: point, stops: items }) => {
    localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({
      depot: point, stops: items, tour: planned,
    }));
    if (tour) localStorage.setItem('prime-logistics-v0:live-tour:prod', JSON.stringify(tour));
    else localStorage.removeItem('prime-logistics-v0:live-tour:prod');
  }, { tour: scenario.tour, planned: scenario.planned, depot, stops });

  // Rechargement volontaire : les couleurs doivent être recalculées depuis le stockage.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelectorAll('.route-segment:not(.route-halo)').length === 5, null, { timeout: 20000 });
  await page.waitForTimeout(400);

  const rendered = await page.evaluate(() => Array.from(document.querySelectorAll('.route-segment:not(.route-halo)')).map((path) => ({
    color: path.getAttribute('stroke'),
    weight: Number(path.getAttribute('stroke-width')),
    transition: getComputedStyle(path).transitionDuration,
  })));
  const halos = await page.evaluate(() => Array.from(document.querySelectorAll('.route-halo')).map((path) => ({
    color: path.getAttribute('stroke'),
    weight: Number(path.getAttribute('stroke-width')),
  })));
  check(`${scenario.name} : cinq polylignes`, rendered.length, 5);
  check(`${scenario.name} : halos blancs`, halos.map((item) => item.color), Array(halos.length).fill('#FFFFFF'));
  const expectedHalos = scenario.weights
    .map((weight) => (weight === 7 ? 11 : weight === 5 ? 10 : 0))
    .filter((weight) => weight > 0)
    .sort((a, b) => a - b);
  check(`${scenario.name} : épaisseurs des halos`,
    halos.map((item) => item.weight).sort((a, b) => a - b), expectedHalos);
  check(`${scenario.name} : couleurs`, rendered.map((item) => item.color), scenario.expected);
  check(`${scenario.name} : épaisseurs`, rendered.map((item) => item.weight), scenario.weights);
  check(`${scenario.name} : fondu 300 ms`, rendered.every((item) => item.transition.includes('0.3s')), true);
  await page.screenshot({ path: join(OUTPUT, `itineraire-${scenario.name}.png`) });
}

check('aucune erreur JavaScript WebKit', errors, []);
writeFileSync(join(OUTPUT, 'resultats-itineraire.json'), JSON.stringify({
  date: new Date().toISOString(),
  url: APP_URL,
  viewport: '393x852 WebKit tactile, rechargement avant chaque mesure',
  assertions: results.length,
  failures,
  results,
  errors,
}, null, 2));
assert.equal(failures, 0, `${failures} échec(s)`);
await browser.close();
console.log(`${results.length} assertions, ${failures} échec(s)`);
