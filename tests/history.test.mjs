import assert from 'node:assert/strict';
import test from 'node:test';

import { completeTour, createTour, startTour } from '../public/assets/js/live-tour.js';
import {
  dayKey, migrateLegacyTour, monthGrid, monthLabel, parseImportPayload, sortTours, toExportPayload,
} from '../public/assets/js/history-store.js';

const t0 = Date.parse('2026-11-28T08:00:00.000Z');
const depot = { label: 'Dépôt', lat: 45.77, lng: 4.83 };
const stops = [{ id: 's1', label: 'République', lat: 45.764, lng: 4.835 }];

function finished(id = 'tour-1', now = t0 + 180000) {
  return completeTour(
    startTour(createTour({ depot, plan: { total_duration_s: 900 }, stops }, { now: t0, id }), null, { now: t0 }),
    null,
    { now }
  );
}

test('toExportPayload produit une charge utile versionnée et filtre les tournées invalides', () => {
  const payload = toExportPayload([finished(), null, { status: 'in_progress' }]);
  assert.equal(payload.app, 'prime-logistics');
  assert.equal(payload.version, 1);
  assert.match(payload.exportedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(payload.tours.length, 1);
  assert.equal(payload.tours[0].id, 'tour-1');
});

test('parseImportPayload accepte un JSON valide et refuse les imports invalides', () => {
  const exported = JSON.stringify(toExportPayload([finished()]));
  assert.equal(parseImportPayload(exported)[0].status, 'completed');

  assert.throws(() => parseImportPayload('{'), /JSON invalide/);
  assert.throws(() => parseImportPayload({ tours: 'non' }), /Format/);
  assert.throws(() => parseImportPayload({ tours: Array(201).fill(finished()) }), /volumineux/);
  assert.throws(() => parseImportPayload({ tours: [{ ...finished(), status: 'planned' }] }), /invalide/);
  assert.throws(() => parseImportPayload({ tours: [{ ...finished(), stops: [{ status: 'bogus' }] }] }), /invalide/);
});

test('dayKey utilise l’heure locale, pas UTC', () => {
  assert.equal(dayKey(new Date(2026, 10, 28, 23, 30)), '2026-11-28');
  assert.equal(dayKey('2026-11-28T08:00:00.000Z'), '2026-11-28');
  assert.equal(dayKey('pas une date'), '');
});

test('monthGrid commence un lundi et compte les tournées du jour', () => {
  const cells = monthGrid(2026, 10, [finished()]);
  assert.equal(cells.length, 42);
  assert.equal(cells[0].key, '2026-10-26');
  assert.equal(cells[0].day, 26);
  assert.equal(new Date(2026, 10, 1).getDay(), 0); // dimanche
  assert.equal(cells[6].key, '2026-11-01');
  assert.equal(cells.find((cell) => cell.key === '2026-11-28').count, 1);
  assert.equal(cells.find((cell) => cell.key === '2026-12-01').inMonth, false);
});

test('monthLabel et sortTours donnent un mois français et l’ordre récent d’abord', () => {
  assert.equal(monthLabel(2026, 10), 'Novembre 2026');
  const old = finished('old', t0);
  const recent = finished('recent', t0 + 600000);
  assert.deepEqual(sortTours([old, recent]).map((tour) => tour.id), ['recent', 'old']);
});

test('la migration est unique et ne touche pas à la clé source', async () => {
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  const source = 'prime-logistics-v0:live-tour:dev';
  const marker = 'prime-logistics-v0:history-import:dev';
  values.set(source, JSON.stringify(finished('legacy')));

  try {
    // Sans IndexedDB, aucun import n'est possible et le marqueur n'est pas posé.
    assert.equal(await migrateLegacyTour('dev'), false);
    assert.equal(values.has(marker), false);
    assert.equal(values.has(source), true);

    // Un marqueur présent court-circuite toute tentative, même avec une source valide.
    values.set(marker, '1');
    assert.equal(await migrateLegacyTour('dev'), false);
    assert.equal(values.get(source), JSON.stringify(finished('legacy')));
  } finally {
    delete globalThis.localStorage;
  }
});

test('50 tournées fictives : calendrier fluide et jours comptés correctement', () => {
  const tours = Array.from({ length: 50 }, (_, index) => {
    const day = 1 + (index % 28);
    const hour = 8 + (index % 10);
    const startedAt = new Date(2026, 10, day, hour, 0).toISOString();
    return {
      id: `bulk-${index}`,
      status: 'completed',
      depot: { label: 'Dépôt', lat: 45.77, lng: 4.83 },
      stops: [{ id: 's1', label: 'République', lat: 45.764, lng: 4.835, status: 'done', order: 1 }],
      startedAt,
      endedAt: new Date(Date.parse(startedAt) + 3600000).toISOString(),
      createdAt: startedAt,
      plan: { total_distance_m: 1000, total_duration_s: 3600, legs: [], order: ['s1'] },
      prediction: { endAtPredicted: new Date(Date.parse(startedAt) + 3600000).toISOString() },
      endPos: { lat: 45.77, lng: 4.83 },
    };
  });

  const started = process.hrtime.bigint();
  const cells = monthGrid(2026, 10, tours);
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;

  assert.equal(cells.length, 42);
  const total = cells.reduce((sum, cell) => sum + cell.count, 0);
  assert.equal(total, 50);
  // Aucun jour ne dépasse 10 tournées et le calendrier reste instantané.
  assert.ok(cells.every((cell) => cell.count <= 10));
  assert.ok(elapsedMs < 50, `calendrier trop lent : ${elapsedMs} ms`);
});
