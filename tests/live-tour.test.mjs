import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyStopAction, completeTour, createTour, distanceM, nextStop, recomputeTotals,
  restoreTour, startTour, toPos,
} from '../public/assets/js/live-tour.js';

const plan = {
  order: ['s1', 's2'],
  legs: [{ duration_s: 600 }],
  geometry: { type: 'LineString', coordinates: [] },
  total_duration_s: 1500,
  total_distance_m: 8400,
  algorithm: 'held-karp',
  traffic: false,
};

const stops = [
  { id: 's1', label: '12 rue de la République', lat: 45.764, lng: 4.835 },
  { id: 's2', label: '5 place Bellecour', lat: 45.757, lng: 4.832 },
];

const depot = { label: 'Dépôt', lat: 45.77, lng: 4.83 };
const t0 = Date.parse('2026-11-28T08:00:00.000Z');

function planned() {
  return createTour({ depot, plan, stops }, { now: t0, id: 'tour-1' });
}

test('createTour produit un contrat complet et des horodatages ISO', () => {
  const tour = planned();
  assert.equal(tour.id, 'tour-1');
  assert.equal(tour.status, 'planned');
  assert.equal(tour.createdAt, '2026-11-28T08:00:00.000Z');
  assert.deepEqual(tour.depot, { label: 'Dépôt', lat: 45.77, lon: 4.83 });
  assert.equal(tour.stops.length, 2);
  assert.deepEqual(
    tour.stops.map((stop) => [stop.id, stop.order, stop.lon, stop.status]),
    [['s1', 1, 4.835, 'pending'], ['s2', 2, 4.832, 'pending']]
  );
  assert.equal(tour.totals.plannedDurationS, 1500);
  assert.equal(tour.startedAt, null);
});

test('startTour capture la position et ne redémarre pas une tournée commencée', () => {
  const tour = startTour(planned(), {
    coords: { latitude: 45.77, longitude: 4.83, accuracy: 12 },
    timestamp: t0,
  }, { now: t0 });

  assert.equal(tour.status, 'in_progress');
  assert.equal(tour.startedAt, '2026-11-28T08:00:00.000Z');
  assert.deepEqual(tour.startPos, {
    lat: 45.77, lon: 4.83, accuracyM: 12, at: '2026-11-28T08:00:00.000Z',
  });
  assert.equal(startTour(tour, null, { now: t0 }), tour);
});

test('les transitions horodatent et calculent serviceS depuis les horodatages', () => {
  let tour = startTour(planned(), null, { now: t0 });
  tour = applyStopAction(tour, 's1', 'navigate', { now: t0 + 1000 });
  assert.equal(tour.stops[0].status, 'en_route');
  assert.equal(tour.stops[0].navLaunchedAt, '2026-11-28T08:00:01.000Z');

  tour = applyStopAction(tour, 's1', 'arrive', {
    now: t0 + 600000,
    position: { lat: 45.7641, lon: 4.8351, accuracyM: 8 },
  });
  assert.equal(tour.stops[0].arrivedAt, '2026-11-28T08:10:00.000Z');
  assert.equal(tour.stops[0].arrivedPos.accuracyM, 8);

  tour = applyStopAction(tour, 's1', 'done', { now: t0 + 660000 });
  assert.equal(tour.stops[0].status, 'done');
  assert.equal(tour.stops[0].serviceS, 60);
  assert.equal(nextStop(tour)?.id, 's2');
});

test('failed exige un motif, garde la note facultative et reste annulable', () => {
  const tour = startTour(planned(), null, { now: t0 });
  const before = structuredClone(tour);
  assert.equal(applyStopAction(tour, 's1', 'failed', { now: t0 }), tour);
  assert.equal(applyStopAction(tour, 's1', 'failed', { now: t0, note: 'Absent' }), tour);
  const failed = applyStopAction(tour, 's1', 'failed', {
    now: t0 + 1000, reason: 'Absent', note: '  Porte fermée  ',
  });
  assert.equal(failed.stops[0].status, 'failed');
  assert.equal(failed.stops[0].failedAt, '2026-11-28T08:00:01.000Z');
  assert.equal(failed.stops[0].failReason, 'Absent');
  assert.equal(failed.stops[0].failNote, 'Porte fermée');
  assert.equal(failed.stops[0].note, 'Porte fermée');
  assert.equal(failed.totals.failed, 1);
  assert.deepEqual(before.stops[0].status, 'pending');
});

test('failed accepte failReason sans note et borne les textes à 200 caractères', () => {
  const tour = startTour(planned(), null, { now: t0 });
  const failed = applyStopAction(tour, 's1', 'failed', {
    now: t0 + 2000, failReason: 'r'.repeat(250), note: 'n'.repeat(250),
  });
  assert.equal(failed.stops[0].failReason.length, 200);
  assert.equal(failed.stops[0].failNote.length, 200);
  assert.equal(failed.stops[0].note.length, 200);

  const withoutNote = applyStopAction(tour, 's2', 'failed', { now: t0 + 3000, reason: 'Refusé' });
  assert.equal(withoutNote.stops[1].failReason, 'Refusé');
  assert.equal(withoutNote.stops[1].failNote, '');
});

test('les totaux sont recalculés sans compteur ni état caché', () => {
  let tour = startTour(planned(), null, { now: t0 });
  tour = applyStopAction(tour, 's1', 'arrive', { now: t0 + 300000 });
  tour = applyStopAction(tour, 's1', 'done', { now: t0 + 360000 });
  tour = recomputeTotals(tour, { now: t0 + 900000 });

  assert.equal(tour.totals.realS, 900);
  assert.equal(tour.totals.onSiteS, 60);
  assert.equal(tour.totals.drivingS, 840);
  assert.equal(tour.totals.deltaS, -600);
  assert.equal(tour.totals.delivered, 1);
});

test('completeTour fige les totaux et accepte l’absence de GPS final', () => {
  let tour = startTour(planned(), null, { now: t0 });
  tour = applyStopAction(tour, 's1', 'done', { now: t0 + 120000 });
  const ended = completeTour(tour, null, { now: t0 + 180000 });

  assert.equal(ended.status, 'completed');
  assert.equal(ended.endedAt, '2026-11-28T08:03:00.000Z');
  assert.equal(ended.endPos, null);
  assert.equal(ended.totals.realS, 180);
  assert.equal(completeTour(ended, null, { now: t0 + 300000 }), ended);
});

test('restoreTour valide le contrat, conserve échecs et sauts, et refuse une tournée corrompue', () => {
  let tour = startTour(planned(), null, { now: t0 });
  tour = applyStopAction(tour, 's1', 'failed', { now: t0 + 1000, reason: 'Absent', note: 'Porte fermée' });
  tour = completeTour(tour, null, { now: t0 + 2000 });
  const restored = restoreTour(JSON.parse(JSON.stringify(tour)));
  assert.deepEqual(restored, tour);
  assert.equal(restored.stops[0].failedAt, tour.stops[0].failedAt);
  assert.equal(restored.stops[0].failReason, 'Absent');
  assert.equal(restored.stops[0].failNote, 'Porte fermée');
  assert.equal(restored.stops[1].skippedAt, tour.stops[1].skippedAt);
  assert.ok(restored.stops[1].skippedAt);

  const legacy = JSON.parse(JSON.stringify(tour));
  for (const field of ['skippedAt', 'failedAt', 'failReason', 'failNote']) {
    delete legacy.stops[0][field];
    delete legacy.stops[1][field];
  }
  const restoredLegacy = restoreTour(legacy);
  assert.equal(restoredLegacy.stops[0].failedAt, null);
  assert.equal(restoredLegacy.stops[0].failReason, null);
  assert.equal(restoredLegacy.stops[0].failNote, 'Porte fermée');
  assert.equal(restoredLegacy.stops[1].skippedAt, null);

  assert.equal(restoreTour(null), null);
  assert.equal(restoreTour({ status: 'unknown', stops: [] }), null);
  assert.equal(restoreTour({ ...tour, stops: [{ ...tour.stops[0], status: 'bogus' }] }), null);
  assert.equal(restoreTour({ ...tour, stops: Array(26).fill(tour.stops[0]) }), null);
});

test('toPos et distanceM gèrent les positions navigateur et l’absence de GPS', () => {
  assert.equal(toPos(null), null);
  const position = toPos({ lat: 1, lng: 2 });
  assert.equal(position.lat, 1);
  assert.equal(position.lon, 2);
  assert.equal(position.accuracyM, null);
  assert.match(position.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(distanceM(null, tourPoint()), null);
  assert.equal(distanceM({ lat: 45.764, lon: 4.835 }, tourPoint()), 0);
});

function tourPoint() {
  return { lat: 45.764, lon: 4.835 };
}
