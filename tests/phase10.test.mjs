import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clockLabel, plannedDeparture, predictionRange, recalculateLive,
} from '../public/assets/js/core/prediction.js';
import { applyStopAction, completeTour, createTour, restoreTour, startTour } from '../public/assets/js/live-tour.js';
import { toTourModel } from '../public/assets/js/tour-model.js';

const t0 = Date.parse('2026-11-28T08:00:00.000Z');

function localIso(year, month, day, hours, minutes, seconds = 0) {
  return new Date(year, month - 1, day, hours, minutes, seconds).toISOString();
}

test('plannedDeparture applique A5 : avant 05:00, après 12:00 et matin arrondi', () => {
  assert.equal(plannedDeparture(new Date(2026, 10, 28, 4, 30), '05:00'), localIso(2026, 11, 28, 5, 0));
  assert.equal(plannedDeparture(new Date(2026, 10, 28, 12, 1), '05:00'), localIso(2026, 11, 29, 5, 0));
  assert.equal(plannedDeparture(new Date(2026, 10, 28, 6, 3, 30), '05:00'), localIso(2026, 11, 28, 6, 5));
});

test('clockLabel reste lisible et tolère une date absente ou invalide', () => {
  assert.match(clockLabel(localIso(2026, 11, 28, 8, 7)), /08:07/);
  assert.equal(clockLabel(null), '—');
  assert.equal(clockLabel('pas-une-date'), '—');
});

test('predictionRange borne la fourchette à 10 % de la durée prévue', () => {
  const depart = localIso(2026, 11, 28, 5, 0);
  const end = localIso(2026, 11, 28, 8, 0);
  const [low, high] = predictionRange(end, depart);
  assert.equal(low.getTime(), Date.parse(end) - 18 * 60_000);
  assert.equal(high.getTime(), Date.parse(end) + 18 * 60_000);
  assert.equal(low.getUTCFullYear(), 2026);
  assert.equal(high.getUTCFullYear(), 2026);
});

test('predictionRange utilise un plancher de 10 minutes et refuse une date invalide', () => {
  const depart = localIso(2026, 11, 28, 5, 0);
  const shortEnd = localIso(2026, 11, 28, 5, 5);
  const [shortLow, shortHigh] = predictionRange(shortEnd, depart);
  assert.equal(shortLow.getTime(), Date.parse(shortEnd) - 10 * 60_000);
  assert.equal(shortHigh.getTime(), Date.parse(shortEnd) + 10 * 60_000);

  const end = localIso(2026, 11, 28, 8, 0);
  const [noDepartLow, noDepartHigh] = predictionRange(end);
  assert.equal(noDepartLow.getTime(), Date.parse(end) - 10 * 60_000);
  assert.equal(noDepartHigh.getTime(), Date.parse(end) + 10 * 60_000);

  const [invalidDepartLow, invalidDepartHigh] = predictionRange(end, 'pas-une-date');
  assert.equal(invalidDepartLow.getTime(), Date.parse(end) - 10 * 60_000);
  assert.equal(invalidDepartHigh.getTime(), Date.parse(end) + 10 * 60_000);

  assert.deepEqual(predictionRange('pas-une-date', depart), [null, null]);
});

function predictionTour() {
  return {
    prediction: {
      endAtPredicted: localIso(2026, 11, 28, 8, 0),
      legs: [{ durationS: 600 }, { durationS: 600 }],
    },
    stops: [
      { id: 's1', status: 'pending', serviceSPredicted: 1200 },
      { id: 's2', status: 'done', serviceSPredicted: 1200 },
    ],
  };
}

test('recalculateLive recalcule depuis l’heure réelle sans requête réseau', () => {
  const now = new Date(2026, 10, 28, 7, 0);
  const result = recalculateLive(predictionTour(), now);
  const base = (870 + 1200 + 870) * 1000;
  assert.equal(result.endAt, new Date(now.getTime() + base).toISOString());
  assert.equal(result.etaAt.s1, new Date(now.getTime() + 870_000).toISOString());
  assert.equal(result.drivingS, 1740);
  assert.equal(result.serviceS, 1200);
  assert.equal(result.diffS, Math.round((base - 3_600_000) / 1000));
});

test('recalculateLive utilise un facteur appris du bon créneau', () => {
  const now = new Date(2026, 10, 28, 7, 0);
  const result = recalculateLive(predictionTour(), now, { 'weekend-07:00': 0.8 });
  assert.equal(result.endAt, new Date(now.getTime() + (480 + 1200 + 480) * 1000).toISOString());
  assert.equal(recalculateLive({ ...predictionTour(), stops: [] }, now), null);
});

test('le modèle fige la prévision et conserve la fourchette calculée', () => {
  const prediction = {
    departAtPlanned: localIso(2026, 11, 28, 5, 0),
    endAtPredicted: localIso(2026, 11, 28, 8, 0),
    endAtRange: [localIso(2026, 11, 28, 7, 42), localIso(2026, 11, 28, 8, 18)],
    drivingS: 5400,
    serviceS: 12000,
    trafficDelayS: 300,
    source: 'tomtom',
    model: { place: 35, global: 20 },
    legs: [{ durationS: 600 }, { durationS: 600 }],
  };
  const plan = {
    order: ['s1'],
    legs: [{ duration_s: 600 }],
    total_duration_s: 5400,
    total_distance_m: 12000,
    prediction,
  };
  const tour = createTour({
    depot: { label: 'Dépôt', lat: 45.77, lng: 4.83 },
    plan,
    stops: [{ id: 's1', label: 'A', lat: 45.76, lng: 4.83 }],
  }, { now: t0, id: 'tour-phase10' });

  assert.deepEqual(tour.prediction, prediction);
  assert.deepEqual(tour.plan.prediction, prediction);
  const restored = restoreTour(JSON.parse(JSON.stringify(tour)));
  assert.deepEqual(restored.prediction, prediction);
  assert.equal(restored.prediction.endAtRange.length, 2);
});

test('un arrêt non traité est marqué skipped avec horodatage après restauration', () => {
  let tour = startTour(createTour({
    depot: { lat: 45.77, lng: 4.83 },
    plan: { order: ['s1', 's2'], legs: [] },
    stops: [
      { id: 's1', label: 'A', lat: 45.76, lng: 4.83 },
      { id: 's2', label: 'B', lat: 45.75, lng: 4.82 },
    ],
  }, { now: t0 }), null, { now: t0 });
  tour = applyStopAction(tour, 's1', 'done', { now: t0 + 1000 });
  const ended = completeTour(tour, null, { now: t0 + 2000 });
  assert.equal(ended.stops[0].status, 'done');
  assert.equal(ended.stops[1].status, 'skipped');
  assert.equal(ended.stops[1].skippedAt, new Date(t0 + 2000).toISOString());
  assert.equal(restoreTour(JSON.parse(JSON.stringify(ended))).stops[1].skippedAt, ended.stops[1].skippedAt);
});

test('toTourModel propage le motif de trafic et la prévision sans recalcul', () => {
  const endAtPredicted = localIso(2026, 11, 28, 8, 0);
  const model = toTourModel({
    order: [0],
    stops: [{ id: 's1', label: 'A', lat: 45.76, lng: 4.83 }],
    legs: [{ from: 'depot', to: 's1', duration_s: 600, distance_m: 3000 }],
    duration: 600,
    distance: 3000,
    traffic: { used: false, reason: 'quota', delayS: 0 },
    eta: { s1: localIso(2026, 11, 28, 7, 10) },
    prediction: { endAt: endAtPredicted, drivingS: 600, serviceS: 1200, legs: [] },
    departAt: localIso(2026, 11, 28, 5, 0),
  }, []);

  assert.equal(model.traffic.reason, 'quota');
  assert.equal(model.endAtPredicted, endAtPredicted);
  assert.equal(model.prediction.departAtPlanned, localIso(2026, 11, 28, 5, 0));
  assert.equal(model.eta.s1, localIso(2026, 11, 28, 7, 10));
});
