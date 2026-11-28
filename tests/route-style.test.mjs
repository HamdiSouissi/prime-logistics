import assert from 'node:assert/strict';
import test from 'node:test';

import { pointsOf, segmentStyles } from '../public/assets/js/route-style.js';

const depot = { lat: 45.770, lng: 4.830 };
const stops = [
  { id: 's1', lat: 45.764, lng: 4.835 },
  { id: 's2', lat: 45.760, lng: 4.840 },
  { id: 's3', lat: 45.756, lng: 4.845 },
  { id: 's4', lat: 45.752, lng: 4.850 },
];

function leg(from, to, coordinates) {
  return { from, to, duration_s: 600, distance_m: 900, geometry: coordinates };
}

function plan(withGeometry = true) {
  const ids = ['depot', 's1', 's2', 's3', 's4', 'depot'];
  return {
    order: ['s1', 's2', 's3', 's4'],
    legs: ids.slice(0, -1).map((from, index) => leg(
      from,
      ids[index + 1],
      withGeometry ? [[4.830 + index * 0.005, 45.770 - index * 0.004], [4.830 + (index + 1) * 0.005, 45.770 - (index + 1) * 0.004]] : undefined
    )),
    geometry: { type: 'LineString', coordinates: [[4.83, 45.77], [4.85, 45.75]] },
  };
}

function statusTour(statuses, status = 'in_progress') {
  return {
    status,
    depot,
    stops: statuses.map((item, index) => ({
      ...stops[index],
      lon: stops[index].lng,
      status: item,
    })),
  };
}

test('pointsOf accepte les deux formats de géométrie et ignore les paires invalides', () => {
  assert.deepEqual(pointsOf([[4.83, 45.77], [4.85, 45.75]]), [[45.77, 4.83], [45.75, 4.85]]);
  assert.deepEqual(pointsOf({ coordinates: [[4.83, 45.77]] }), [[45.77, 4.83]]);
  assert.deepEqual(pointsOf([[4.83], null, ['x', 45.75]]), []);
  assert.deepEqual(pointsOf(undefined), []);
});

test('plan non démarré : tous les tronçons sont orange, retour au dépôt compris', () => {
  const styles = segmentStyles(plan(), stops, statusTour([], 'planned'), depot);
  assert.equal(styles.length, 5);
  assert.deepEqual(styles.map((item) => item.color), Array(5).fill('#FF4F00'));
  assert.deepEqual(styles.map((item) => item.kind), Array(5).fill('pending'));
});

test('Arrivé au premier point : le tronçon entrant devient bleu, les autres restent orange', () => {
  const styles = segmentStyles(plan(), stops, statusTour(['arrived', 'pending', 'pending', 'pending']), depot);
  assert.deepEqual(styles.map((item) => item.kind), ['current', 'pending', 'pending', 'pending', 'pending']);
  assert.equal(styles[0].color, '#2563EB');
  assert.equal(styles[0].weight, 6);
});

test('Terminé puis échec : tronçons verts, tronçon suivant bleu, retour orange', () => {
  const tour = statusTour(['done', 'failed', 'en_route', 'pending']);
  const styles = segmentStyles(plan(), stops, tour, depot);
  assert.deepEqual(styles.map((item) => item.kind), ['done', 'done', 'current', 'pending', 'pending']);
  assert.deepEqual(styles.slice(0, 2).map((item) => item.color), ['#12805C', '#12805C']);
  assert.equal(styles[2].color, '#2563EB');
  assert.equal(styles[4].color, '#FF4F00');
  assert.equal(styles[0].opacity, 0.72);
});

test('tournée terminée : tous les tronçons sont verts, y compris le retour', () => {
  const styles = segmentStyles(plan(), stops, statusTour(['done', 'done', 'failed', 'done'], 'completed'), depot);
  assert.deepEqual(styles.map((item) => item.color), Array(5).fill('#12805C'));
});

test('sans géométrie de leg, les extrémités reconstruisent chaque polyligne', () => {
  const styles = segmentStyles(plan(false), stops, statusTour(['done', 'pending', 'pending', 'pending']), depot);
  assert.equal(styles.length, 5);
  assert.deepEqual(styles[0].points, [[45.770, 4.830], [45.764, 4.835]]);
  assert.deepEqual(styles[4].points, [[45.752, 4.850], [45.770, 4.830]]);
  assert.equal(styles[0].kind, 'done');
  assert.equal(styles[1].kind, 'current');
});

test('après rechargement, la restauration des statuts redonne les mêmes couleurs', () => {
  const restored = statusTour(['done', 'done', 'arrived', 'pending']);
  const first = segmentStyles(plan(), stops, restored, depot);
  const second = segmentStyles(JSON.parse(JSON.stringify(plan())), stops, JSON.parse(JSON.stringify(restored)), depot);
  assert.deepEqual(second.map((item) => item.kind), first.map((item) => item.kind));
  assert.deepEqual(second.map((item) => item.kind), ['done', 'done', 'current', 'pending', 'pending']);
});
