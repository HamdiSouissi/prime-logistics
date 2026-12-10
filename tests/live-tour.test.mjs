import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyStopAction, completeTour, createTour, distanceM, freezePrediction, nextStop, PAUSE_REASONS,
  pauseTour, predictionLocale, recomputeTotals, restoreTour, resumeTour, setPauseReason, startTour, toPos,
} from '../public/assets/js/live-tour.js';
import { recalculateLive } from '../public/assets/js/core/prediction.js';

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

/* ===== V1.1 L7 — Pause ===== */

function buildStartedTour({ now = Date.parse('2026-11-28T08:00:00.000Z') } = {}) {
  return startTour(planned(), { lat: 45.77, lng: 4.83, accuracyM: null }, { now });
}

test('PAUSE_REASONS expose les trois motifs attendus', () => {
  assert.deepEqual(PAUSE_REASONS, ['Déjeuner', 'Essence', 'Autre']);
});

test('pauseTour fige le motif et passe en paused ; un motif inconnu devient « Autre »', () => {
  const base = buildStartedTour();
  const paused = pauseTour(base, 'Essence', { now: Date.parse('2026-11-28T08:10:00.000Z') });
  assert.equal(paused.status, 'paused');
  assert.deepEqual(paused.pauses.current, { id: null, reason: 'Essence', startedAt: '2026-11-28T08:10:00.000Z' });
  const withId = pauseTour(base, 'Déjeuner', { now: Date.parse('2026-11-28T08:10:00.000Z'), pauseId: 'p-1' });
  assert.equal(withId.pauses.current.id, 'p-1');
  const safe = pauseTour(base, 'sieste', { now: Date.parse('2026-11-28T08:10:00.000Z') });
  assert.equal(safe.pauses.current.reason, 'Autre');
  // Idempotent : une tournée planifiée ou déjà en pause n'est pas modifiée.
  const fresh = planned();
  assert.equal(pauseTour(fresh, 'Déjeuner'), fresh);
  assert.equal(pauseTour(paused, 'Autre'), paused);
});

test('setPauseReason change le motif sans toucher au début de la pause', () => {
  const base = pauseTour(buildStartedTour(), 'Déjeuner', { now: Date.parse('2026-11-28T08:10:00.000Z') });
  const changed = setPauseReason(base, 'Essence');
  assert.equal(changed.pauses.current.reason, 'Essence');
  assert.equal(changed.pauses.current.startedAt, base.pauses.current.startedAt);
});

test('resumeTour range la pause dans l\'historique et repasse en in_progress', () => {
  const now = Date.parse('2026-11-28T08:12:00.000Z');
  const base = pauseTour(buildStartedTour(), 'Essence', { now: Date.parse('2026-11-28T08:10:00.000Z') });
  const resumed = resumeTour(base, { now });
  assert.equal(resumed.status, 'in_progress');
  assert.equal(resumed.pauses.count, 1);
  assert.equal(resumed.pauses.totalS, 120);
  assert.equal(resumed.pauses.current, null);
  assert.equal(resumed.pauses.history[0].reason, 'Essence');
  assert.equal(resumed.pauses.history[0].durationS, 120);
  assert.equal(resumed.pauses.history[0].endedAt, '2026-11-28T08:12:00.000Z');
  // Reprendre sans pause ne change rien.
  assert.equal(resumeTour(resumed, { now }), resumed);
});

test('recomputeTotals exclut le temps de pause de la conduite et du décalage', () => {
  // Tournée démarrée à 08:00, 4 min de conduite réelle + 2 min de pause terminée.
  const base = buildStartedTour({ now: Date.parse('2026-11-28T08:00:00.000Z') });
  const withPause = pauseTour(base, 'Déjeuner', { now: Date.parse('2026-11-28T08:04:00.000Z') });
  const paused = recomputeTotals(withPause, { now: Date.parse('2026-11-28T08:06:00.000Z') });
  assert.equal(paused.totals.realS, 360); // 6 min réelles
  assert.equal(paused.totals.pauseS, 120); // 2 min de pause en cours
  assert.equal(paused.totals.onSiteS, 0);
  assert.equal(paused.totals.drivingS, 240); // 4 min hors pause
  // Après reprise : l'historique garde les 2 min, le temps « effectif » reste hors pause.
  const resumed = resumeTour(paused, { now: Date.parse('2026-11-28T08:06:00.000Z') });
  assert.equal(resumed.totals.pauseS, 120);
  assert.equal(resumed.totals.realS, 360);
  assert.equal(resumed.totals.drivingS, 240);
});

/* ===== V1.28 lot 4 — prévision locale de repli ===== */

test('predictionLocale construit une prévision « local » à partir des jambes du plan', () => {
  const tour = startTour(createTour({
    depot,
    plan: {
      order: ['s1', 's2'],
      legs: [
        { duration_s: 600, distance_m: 3000 },
        { duration_s: 600, distance_m: 3000 },
        { duration_s: 600, distance_m: 3000 },
      ],
      total_duration_s: 1800,
      total_distance_m: 9000,
    },
    stops,
  }, { now: t0, id: 'tour-locale' }), null, { now: t0 });

  assert.equal(tour.prediction, null);
  const prediction = predictionLocale(tour);
  assert.equal(prediction.source, 'local');
  assert.equal(prediction.legs.length, 3);
  assert.equal(prediction.legs[0].durationS, 600);
  assert.equal(prediction.legs[0].distanceM, 3000);
  assert.ok(Number.isFinite(Date.parse(prediction.endAtPredicted)));
  // freezePrediction puis recalculateLive peuvent s'en servir : fin prévue réelle.
  const figee = freezePrediction({ ...tour, prediction }, new Date(t0));
  assert.ok(figee.prediction.endAtPredicted);
  const forecast = recalculateLive(figee, new Date(t0));
  assert.ok(forecast, 'recalculateLive produit une prévision');
  assert.ok(Number.isFinite(Date.parse(forecast.endAt)));
});

test('predictionLocale estime au vol d’oiseau (× 1,4 à 25 km/h) quand le plan n’a pas de jambes', () => {
  const tour = startTour(createTour({
    depot,
    plan: { order: ['s1', 's2'], legs: [], total_duration_s: 0, total_distance_m: 0 },
    stops,
  }, { now: t0, id: 'tour-estimee' }), null, { now: t0 });

  const prediction = predictionLocale(tour);
  assert.equal(prediction.source, 'estimation');
  // Dépôt → s1 → s2 → dépôt (retour au dépôt par défaut) : 3 jambes.
  assert.equal(prediction.legs.length, 3);
  for (const leg of prediction.legs) {
    assert.ok(leg.distanceM > 0);
    assert.equal(leg.durationS, Math.round((leg.distanceM * 3600) / (25 * 1000)));
  }
  assert.ok(Number.isFinite(Date.parse(prediction.endAtPredicted)));
});

test('predictionLocale laisse intacte une prévision existante à 2 jambes ou plus', () => {
  const prediction = { source: 'tomtom', legs: [{ durationS: 600 }, { durationS: 600 }], endAtPredicted: null };
  const tour = { ...startTour(planned(), null, { now: t0 }), prediction };
  assert.equal(predictionLocale(tour), prediction);
});

test('restoreTour donne une prévision locale aux tournées en cours sans prévision', () => {
  const brut = JSON.parse(JSON.stringify(startTour(planned(), null, { now: t0 })));
  const restauree = restoreTour(brut);
  assert.equal(restauree.status, 'in_progress');
  assert.ok(restauree.prediction, 'une tournée en cours sans prévision reçoit la prévision locale');
  assert.ok(['local', 'estimation'].includes(restauree.prediction.source));
  // Les tournées terminées ne sont pas touchées.
  const terminee = completeTour(startTour(planned(), null, { now: t0 }), null, { now: t0 + 1000 });
  const restaureeTerminee = restoreTour(JSON.parse(JSON.stringify(terminee)));
  assert.equal(restaureeTerminee.status, 'completed');
  assert.equal(restaureeTerminee.prediction, null);
});

test('restoreTour fige la référence sur ce qui reste : écart ≈ 0 avec 2 arrêts déjà livrés', () => {
  let tour = startTour(createTour({
    depot,
    plan: {
      order: ['s1', 's2', 's3', 's4'],
      legs: [
        { duration_s: 600, distance_m: 3000 },
        { duration_s: 600, distance_m: 3000 },
        { duration_s: 600, distance_m: 3000 },
        { duration_s: 600, distance_m: 3000 },
        { duration_s: 600, distance_m: 3000 },
      ],
      total_duration_s: 3000,
      total_distance_m: 15000,
    },
    stops: [
      { id: 's1', label: 'A', lat: 45.76, lng: 4.83 },
      { id: 's2', label: 'B', lat: 45.765, lng: 4.835 },
      { id: 's3', label: 'C', lat: 45.77, lng: 4.84 },
      { id: 's4', label: 'D', lat: 45.775, lng: 4.845 },
    ],
  }, { now: t0, id: 'tour-4-arrets' }), null, { now: t0 });
  tour = applyStopAction(tour, 's1', 'arrive', { now: t0 + 600000 });
  tour = applyStopAction(tour, 's1', 'done', { now: t0 + 1200000 });
  tour = applyStopAction(tour, 's2', 'arrive', { now: t0 + 1260000 });
  tour = applyStopAction(tour, 's2', 'done', { now: t0 + 1860000 });

  const restauree = restoreTour(JSON.parse(JSON.stringify(tour)));
  assert.equal(restauree.status, 'in_progress');
  assert.equal(restauree.prediction?.source, 'local');
  const forecast = recalculateLive(restauree);
  assert.ok(forecast, 'la « Fin prévue » existe après restauration');
  assert.ok(Number.isFinite(Date.parse(forecast.endAt)));
  // Sans le figeage sur les arrêts restants, predictionLocale couvrait toutes les
  // jambes (y compris s1/s2 déjà livrées) et l'écart afficherait un faux « En avance ».
  assert.ok(Math.abs(forecast.diffS) < 60, `l'écart démarre à 0 (diffS = ${forecast.diffS} s)`);
});
