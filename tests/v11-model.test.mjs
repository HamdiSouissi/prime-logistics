// L1 — Modèle de données V1.1 : migration schemaVersion 2, lieux, tournées types, durées.
// Exécution : node tests/v11-model.test.mjs

const failures = [];
let assertions = 0;
const check = (name, passed, detail = '') => {
  assertions += 1;
  if (passed) console.log(`OK   ${name}${detail ? ` — ${detail}` : ''}`);
  else { failures.push(name); console.log(`ÉCHEC ${name}${detail ? ` — ${detail}` : ''}`); }
};

// Shim localStorage (la V1.0 dégrade déjà IndexedDB en mémoire sous Node).
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => { store.set(key, String(value)); },
  removeItem: (key) => { store.delete(key); },
  clear: () => { store.clear(); },
};

const ENV = 'dev';
const STATE_KEY = `prime-logistics-v0:${ENV}`;
const SCHEMA_KEY = `prime-logistics-v0:schema:${ENV}`;
const SETTINGS_KEY = `prime-logistics-v0:settings:${ENV}`;

const {
  SCHEMA_VERSION, PLACE_TYPES, migratePlace, normalizeTourType, newTourType,
  learnedDurationMin, stopDurationMin, migrateIfNeeded, enseigneColor,
} = await import('../public/assets/js/v11.js');
const { loadSettings, saveSettings, putPlace, getPlaces } = await import('../public/assets/js/storage.js');

// ---------------------------------------------------------------- migration lieu
const plain = migratePlace({ id: 'a', label: 'Franprix Jean Macé', lat: 45.7, lng: 4.8, serviceSamples: [1100, 1000, 1080] });
check('lieu sans type → magasin', plain.type === PLACE_TYPES.magasin);
check('enseigne absente → null', plain.enseigne === null);
check('créneau absent → null', plain.window === null);
check('entrepriseId → null', plain.entrepriseId === null);
check('échantillons conservés', JSON.stringify(plain.serviceSamples) === '[1100,1000,1080]');

const boutique = migratePlace({ id: 'b', label: 'Le Bistrot', type: 'boutique', enseigne: 'franprix' });
check('boutique : type conservé', boutique.type === PLACE_TYPES.boutique);
check('boutique : enseigne ignorée', boutique.enseigne === null);

const enseigne = migratePlace({ id: 'c', type: 'magasin', enseigne: 'monoprix' });
check('enseigne valide conservée', enseigne.enseigne === 'monoprix');
check('enseigne inconnue → null', migratePlace({ enseigne: 'lidl' }).enseigne === null);

check('créneau valide conservé', JSON.stringify(migratePlace({ window: { start: '07:00', end: '10:00' } }).window) === '{"start":"07:00","end":"10:00"}');
check('créneau invalide → null', migratePlace({ window: { start: '25:00', end: '10h' } }).window === null);
check('créneau fin seule accepté', JSON.stringify(migratePlace({ window: { end: '07:00' } }).window) === '{"start":null,"end":"07:00"}');

check('couleur enseigne', enseigneColor({ type: 'magasin', enseigne: 'franprix' }) === '#E46E12');
check('couleur boutique', enseigneColor({ type: 'boutique' }) === '#3A3A3C');
check('couleur par défaut', enseigneColor({ type: 'magasin', enseigne: null }) === '#8E8E93');

// ---------------------------------------------------------------- tournées types
const type = normalizeTourType({ id: 't1', name: 'Tournée 2', placeIds: ['a', 'b', '', 3], archivedPlaceIds: ['x'], skippedToday: 'non' });
check('tourType : ids filtrés', JSON.stringify(type.placeIds) === '["a","b"]');
check('tourType : sautés non tableau → vide', JSON.stringify(type.skippedToday) === '[]');
check('tourType : horodatages posés', typeof type.createdAt === 'string' && typeof type.updatedAt === 'string');
check('tourType : nom par défaut', normalizeTourType({}).name === 'Tournée');
check('nouvelle tourType numérotée', newTourType('', 2).name === 'Tournée 3');

// ---------------------------------------------------------------- durées
check('durée type : magasin par défaut', stopDurationMin({ type: 'magasin' }, {}) === 20);
check('durée type : boutique lue des réglages', stopDurationMin({ type: 'boutique' }, { durationBoutique: 7 }) === 7);
check('apprentissage < 3 passages ignoré', learnedDurationMin({ serviceSamples: [1100, 1000] }) === null);
check('apprentissage ≥ 3 passages retenu', learnedDurationMin({ serviceSamples: [1100, 1000, 1080] }) === 18);
check('durée apprise prioritaire', stopDurationMin({ type: 'magasin', serviceSamples: [1500, 1500, 1500] }, { durationMagasin: 20 }) === 25);

// bornes des réglages
saveSettings(ENV, { durationMagasin: 400, durationBoutique: 0 });
const bounded = loadSettings(ENV);
check('durée bornée à 90', bounded.durationMagasin === 90);
check('durée bornée à 1', bounded.durationBoutique === 1);

// ---------------------------------------------------------------- migration complète
store.clear();
localStorage.setItem(STATE_KEY, JSON.stringify({
  depot: { label: 'Plateforme Sud, 69007 Lyon', lat: 45.73, lng: 4.85 },
  stops: [{ id: 's1', label: 'Franprix', lat: 45.7, lng: 4.8 }],
  tour: null,
}));
await putPlace({ id: 'p1', label: 'Auchan Saxe', lat: 45.74, lng: 4.81 });
await putPlace({ id: 'p2', label: 'Bistrot 4', type: 'boutique', lat: 45.75, lng: 4.82 });

const summary = await migrateIfNeeded(ENV);
check('migration signalée', summary.migrated === true, JSON.stringify(summary));
check('dépôt migré vers les Réglages', summary.depotMigrated === true && loadSettings(ENV).depot?.label === 'Plateforme Sud, 69007 Lyon');
check('retour au dépôt activé par défaut', loadSettings(ENV).returnToDepot === true);
check('durées par type posées', loadSettings(ENV).durationMagasin === 20 && loadSettings(ENV).durationBoutique === 5);
check('version de schéma écrite', Number(localStorage.getItem(SCHEMA_KEY)) === SCHEMA_VERSION);
check('lieux corrigés', summary.placesUpdated === 2);
const places = await getPlaces();
check('type posé sur les lieux', places.every((place) => place.type === 'magasin' || place.type === 'boutique'));
check('boutique sans enseigne', places.find((place) => place.id === 'p2').enseigne === null);
check('entrepriseId posé', places.every((place) => place.entrepriseId === null));
check('rien n’est perdu', places.find((place) => place.id === 'p1').label === 'Auchan Saxe');
check('ancien état conservé', JSON.parse(localStorage.getItem(STATE_KEY)).stops.length === 1);

// Idempotence + dépôt déjà dans les Réglages
const again = await migrateIfNeeded(ENV);
check('migration rejouée sans effet', again.migrated === false && again.placesUpdated === 0);
// V1.1.1 C7 : schéma déjà en 2 mais dépôt absent des Réglages → reprise silencieuse.
saveSettings(ENV, { depot: null });
const afterReset = await migrateIfNeeded(ENV);
check('dépôt recopié même si le schéma est déjà en 2',
  afterReset.migrated === false && afterReset.depotMigrated === true
    && loadSettings(ENV).depot?.label === 'Plateforme Sud, 69007 Lyon',
  JSON.stringify({ afterReset, depot: loadSettings(ENV).depot }));
const afterSecond = await migrateIfNeeded(ENV);
check('reprise du dépôt sans effet une fois le dépôt en place',
  afterSecond.depotMigrated === false && afterSecond.migrated === false);

console.log(`\n${assertions} assertion(s), ${failures.length} échec(s)`);
if (failures.length > 0) {
  console.log(failures.map((name) => ` - ${name}`).join('\n'));
  process.exit(1);
}
