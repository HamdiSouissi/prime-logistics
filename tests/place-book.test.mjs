import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dedupeNetwork,
  distanceMeters,
  getPlaces,
  makePlace,
  matchPlaces,
  mergePlace,
  normalizeSearchKey,
  parsePastedLocation,
  prunePlaces,
  rememberPlace,
} from '../public/assets/js/storage.js';

const orly = makePlace({
  label: 'Aéroport Orly Terminal 3',
  secondary: '94390 Orly',
  lat: 48.7262,
  lng: 2.3652,
  source: 'ign',
});

test('normalisation sans accents ni casse avec abréviations', () => {
  assert.equal(normalizeSearchKey('CDG Terminal 1'), 'aeroport paris charles de gaulle terminal 1');
  assert.equal(normalizeSearchKey('Orly T3'), 'orly terminal 3');
});

test('recherche locale dès 2 caractères, mots dans n’importe quel ordre', () => {
  const other = makePlace({ label: 'Charles de Gaulle Terminal 1', lat: 49.0, lng: 2.5 });
  assert.equal(matchPlaces([orly, other], 'orl')[0].id, orly.id);
  assert.equal(matchPlaces([orly, other], 'terminal 3 orly')[0].id, orly.id);
  assert.equal(matchPlaces([orly, other], 'cdg')[0].id, other.id);
});

test('favori prioritaire puis fréquence et récence', () => {
  const recent = makePlace({ label: 'Orly Terminal 4', lat: 48.72, lng: 2.36 });
  const pinned = makePlace({ label: 'Orly Terminal 2', lat: 48.72, lng: 2.361, pinned: true });
  assert.equal(matchPlaces([recent, pinned], 'orl')[0].id, pinned.id);
});

test('dédoublonnage réseau à moins de 50 m', () => {
  const near = { lat: 48.72625, lng: 2.36525, label: 'Copie Orly' };
  const far = { lat: 48.8, lng: 2.4, label: 'Lieu éloigné' };
  assert.deepEqual(dedupeNetwork([near, far], [orly]).map((row) => row.label), ['Lieu éloigné']);
  assert.ok(distanceMeters(orly, near) < 50);
});

test('mise à jour au lieu de doublon, sans perte des échantillons', () => {
  const withSamples = { ...orly, serviceSamples: [1200, 1180] };
  const merged = mergePlace(withSamples, { ...orly, label: 'Orly Terminal 3 bis', useCount: 1 });
  assert.equal(merged.label, 'Orly Terminal 3 bis');
  assert.equal(merged.useCount, withSamples.useCount + 1);
  assert.deepEqual(merged.serviceSamples, [1200, 1180]);
});

test('limite 500 sans supprimer les favoris', () => {
  const pinned = makePlace({ label: 'Orly favori', lat: 48.7, lng: 2.3, pinned: true });
  const places = [pinned, ...Array.from({ length: 502 }, (_, index) => makePlace({
    label: `Point ${index}`, lat: 45 + index / 10000, lng: 4 + index / 10000,
  }))];
  const pruned = prunePlaces(places, 500);
  assert.equal(pruned.length, 500);
  assert.ok(pruned.some((place) => place.id === pinned.id));
});

test('collage de coordonnées ou de lien Google Maps', () => {
  assert.deepEqual(
    parsePastedLocation('48.7262, 2.3652')?.lat,
    48.7262
  );
  assert.equal(parsePastedLocation('https://maps.google.com/?q=x&ll=48.8,2.4').lng, 2.4);
  assert.equal(parsePastedLocation('https://maps.app.goo.gl/xyz!3d48.7262!4d2.3652').lat, 48.7262);
  assert.equal(parsePastedLocation('adresse quelconque'), null);
});

test('repli mémoire quand IndexedDB est absente', async () => {
  const original = globalThis.indexedDB;
  globalThis.indexedDB = undefined;
  try {
    await rememberPlace({ label: 'Point hors ligne', lat: 48.1, lng: 2.1, source: 'pin' });
    const places = await getPlaces();
    assert.equal(places.length, 1);
    assert.equal(places[0].label, 'Point hors ligne');
    assert.deepEqual(places[0].serviceSamples, []);
  } finally {
    globalThis.indexedDB = original;
  }
});
