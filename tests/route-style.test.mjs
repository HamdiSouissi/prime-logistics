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

test('plan non démarré : tracé noir sur halo blanc, retour au dépôt compris', () => {
  const styles = segmentStyles(plan(), stops, statusTour([], 'planned'), depot);
  assert.equal(styles.length, 5);
  assert.deepEqual(styles.map((item) => item.color), Array(5).fill('#0A0A0A'));
  assert.deepEqual(styles.map((item) => item.kind), Array(5).fill('pending'));
  assert.deepEqual(styles.map((item) => item.weight), Array(5).fill(5));
  assert.deepEqual(styles.map((item) => item.halo), Array(5).fill('#FFFFFF'));
  assert.deepEqual(styles.map((item) => item.haloWeight), Array(5).fill(10));
});

test('Arrivé au premier point : tronçon entrant noir 7 sur halo 11, reste pointillé', () => {
  const styles = segmentStyles(plan(), stops, statusTour(['arrived', 'pending', 'pending', 'pending']), depot);
  assert.deepEqual(styles.map((item) => item.kind), ['current', 'pending', 'pending', 'pending', 'pending']);
  assert.equal(styles[0].color, '#0A0A0A');
  assert.equal(styles[0].weight, 7);
  assert.equal(styles[0].halo, '#FFFFFF');
  assert.equal(styles[0].haloWeight, 11);
  // v181 (b3d3fce) : en cours de tournée, le trajet à venir est en trait plein.
  assert.deepEqual(styles.slice(1).map((item) => item.dashArray), Array(4).fill(null));
  assert.equal(styles[1].opacity, 1);
});

test('Terminé puis échec : parcouru gris, en cours noir, reste pointillé', () => {
  const tour = statusTour(['done', 'failed', 'en_route', 'pending']);
  const styles = segmentStyles(plan(), stops, tour, depot);
  assert.deepEqual(styles.map((item) => item.kind), ['done', 'done', 'current', 'pending', 'pending']);
  assert.deepEqual(styles.slice(0, 2).map((item) => item.color), ['#B9B9BE', '#B9B9BE']);
  assert.equal(styles[2].color, '#0A0A0A');
  assert.equal(styles[4].color, '#0A0A0A');
  assert.equal(styles[0].halo, null);
  assert.equal(styles[4].opacity, 1);
  assert.equal(styles[4].dashArray, null);
});

test('un arrêt sauté est parcouru comme un échec', () => {
  const styles = segmentStyles(plan(), stops, statusTour(['done', 'skipped', 'en_route', 'pending']), depot);
  assert.deepEqual(styles.map((item) => item.kind), ['done', 'done', 'current', 'pending', 'pending']);
  assert.equal(styles[1].color, '#B9B9BE');
  assert.equal(styles[1].weight, 4);
  assert.equal(styles[1].halo, null);
});

test('tournée terminée : tous les tronçons sont gris, y compris le retour', () => {
  const styles = segmentStyles(plan(), stops, statusTour(['done', 'done', 'failed', 'done'], 'completed'), depot);
  assert.deepEqual(styles.map((item) => item.color), Array(5).fill('#B9B9BE'));
});

test('sans géométrie de leg, les extrémités reconstruisent chaque polyligne', () => {
  const styles = segmentStyles(plan(false), stops, statusTour(['done', 'pending', 'pending', 'pending']), depot);
  assert.equal(styles.length, 5);
  assert.deepEqual(styles[0].points, [[45.770, 4.830], [45.764, 4.835]]);
  assert.deepEqual(styles[4].points, [[45.752, 4.850], [45.770, 4.830]]);
  assert.equal(styles[0].kind, 'approximate');
  assert.equal(styles[1].kind, 'approximate');
});

test('après rechargement, la restauration des statuts redonne les mêmes couleurs', () => {
  const restored = statusTour(['done', 'done', 'arrived', 'pending']);
  const first = segmentStyles(plan(), stops, restored, depot);
  const second = segmentStyles(JSON.parse(JSON.stringify(plan())), stops, JSON.parse(JSON.stringify(restored)), depot);
  assert.deepEqual(second.map((item) => item.kind), first.map((item) => item.kind));
  assert.deepEqual(second.map((item) => item.kind), ['done', 'done', 'current', 'pending', 'pending']);
});
