import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseBackupPayload, summaryText,
} from '../public/assets/js/backup.js';

const completed = {
  id: 'tour-1',
  status: 'completed',
  depot: { label: 'Dépôt', lat: 45.77, lng: 4.83 },
  stops: [{ id: 's1', label: 'République', lat: 45.764, lng: 4.835, status: 'done', order: 1 }],
  startedAt: '2026-11-28T08:00:00.000Z',
  endedAt: '2026-11-28T09:00:00.000Z',
  createdAt: '2026-11-28T07:00:00.000Z',
  plan: { total_distance_m: 1000, total_duration_s: 3600, legs: [], order: ['s1'] },
  prediction: { endAtPredicted: '2026-11-28T09:00:00.000Z' },
  endPos: { lat: 45.77, lng: 4.83 },
};

const validPlace = { id: 'p1', label: 'République', lat: 45.764, lng: 4.835 };

test('parseBackupPayload accepte une sauvegarde complète', () => {
  const parsed = parseBackupPayload(JSON.stringify({
    app: 'prime-logistics',
    version: 1,
    tours: [completed],
    places: [validPlace],
    learning: { id: 'local', serviceSamples: [], legFactors: {}, tours: 2 },
    settings: { departTime: '05:00', serviceS: 1200, home: null, navProvider: 'waze' },
  }));
  assert.equal(parsed.summary.tours.valid, 1);
  assert.equal(parsed.summary.places.valid, 1);
  assert.equal(parsed.summary.learning, 1);
  assert.equal(parsed.summary.settings, true);
  assert.equal(parsed.tours.length, 1);
  assert.equal(parsed.places.length, 1);
});

test('parseBackupPayload compte les invalides sans tout refuser', () => {
  const parsed = parseBackupPayload(JSON.stringify({
    tours: [completed, { ...completed, id: 'bad', status: 'planned' }, null],
    places: [validPlace, { id: 'bad', label: 'X' }, { id: 'no-coords', label: 'Y', lat: 'NaN', lng: 'NaN' }],
  }));
  assert.equal(parsed.summary.tours.valid, 1);
  assert.equal(parsed.summary.tours.invalid, 2);
  assert.equal(parsed.summary.places.valid, 1);
  assert.equal(parsed.summary.places.invalid, 2);
});

test('parseBackupPayload refuse un JSON invalide, une forme ou un carnet malformé', () => {
  assert.throws(() => parseBackupPayload('{'), /JSON invalide/);
  assert.throws(() => parseBackupPayload('{}'), /Format/);
  assert.throws(() => parseBackupPayload({ tours: 'non' }), /historique invalide/);
  assert.throws(() => parseBackupPayload({ places: 'non' }), /carnet invalide/);
});

test('summaryText résume les éléments importables et refusés', () => {
  const summary = {
    tours: { valid: 3, invalid: 1 },
    places: { valid: 5, invalid: 2 },
    learning: 1,
    settings: true,
  };
  const text = summaryText(summary);
  assert.match(text, /3 tournées importables/);
  assert.match(text, /1 tournée refusée/);
  assert.match(text, /5 lieux importables/);
  assert.match(text, /2 lieux refusés/);
  assert.match(text, /apprentissage inclus/);
  assert.match(text, /réglages inclus/);
});
