// Modèle de données V1.1 : lieux vs arrêts, tournées types, migration schemaVersion 2.
// Les structures restent identiques à celles du futur MySQL (docs/SCHEMA-MySQL.sql) :
// un lieu est stable, un arrêt est un lieu dans une tournée donnée. Toutes les
// données vivent sur le téléphone (localStorage + IndexedDB).

import {
  deletePlace, getPlaces, putPlace, loadSettings, saveSettings, makeId,
  getRecord, putRecord, deleteRecord, getAllRecords,
} from './storage.js';
import { apiRequest } from './api.js';
import { getUtilisateur } from './auth.js';

export const SCHEMA_VERSION = 3;
const SCHEMA_KEY_PREFIX = 'prime-logistics-v0';

/** Types de lieu : mise en rayon (~20 min) ou simple dépose (~5 min). */
export const PLACE_TYPES = { magasin: 'magasin', boutique: 'boutique' };

/** Enseignes de magasins, avec les couleurs des pastilles et marqueurs. */
export const ENSEIGNES = [
  { id: 'carrefour-city', label: 'Carrefour City', color: '#1F5FAD' },
  { id: 'franprix', label: 'Franprix', color: '#E46E12' },
  { id: 'monoprix', label: 'Monoprix', color: '#6B3FA0' },
  { id: 'intermarche', label: 'Intermarché', color: '#00796B' },
  { id: 'g20', label: 'G20', color: '#8A6D00' },
  { id: 'auchan', label: 'Auchan', color: '#3A6EA5' },
  { id: 'autre', label: 'Autre', color: '#8E8E93' },
];
export const ENSEIGNE_IDS = ENSEIGNES.map((item) => item.id);
export const ENSEIGNE_COLORS = { ...Object.fromEntries(ENSEIGNES.map((item) => [item.id, item.color])), boutique: '#3A3A3C' };

/** Couleur d'une enseigne ; une boutique est grise foncée, une enseigne inconnue est neutre. */
export function enseigneColor(place) {
  if (place?.type === PLACE_TYPES.boutique) return ENSEIGNE_COLORS.boutique;
  return ENSEIGNE_COLORS[place?.enseigne] ?? ENSEIGNE_COLORS.autre;
}

function clampMinutes(value, fallback) {
  const minutes = Math.round(Number(value));
  if (!Number.isFinite(minutes)) return fallback;
  return Math.max(1, Math.min(90, minutes));
}

function validWindow(input) {
  const time = (value) => (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null);
  if (!input || typeof input !== 'object') return null;
  const start = time(input.start);
  const end = time(input.end);
  if (start === null && end === null) return null;
  return { start, end };
}

/** Nom obligatoire, 60 caractères au plus (D3). */
export function normalizePlaceName(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** Téléphone, e-mail et informations facultatifs, bornés ; aucun contrôle bloquant (D3). */
export function normalizeContact(place) {
  return {
    telephone: String(place?.telephone ?? '').trim().slice(0, 40),
    email: String(place?.email ?? '').trim().slice(0, 120),
    informations: String(place?.informations ?? '').trim().slice(0, 500),
  };
}

/** Champs D3 recopiés d'un lieu vers un arrêt : nom et contact suivent le point partout. */
export function placeContact(place) {
  const emailDem = String(place?.demande_email ?? '').trim().slice(0, 160);
  const consigneDem = String(place?.demande_consigne ?? '').trim().slice(0, 200);
  return {
    nom: normalizePlaceName(place?.nom),
    ...normalizeContact(place),
    ...(emailDem ? { demande_email: emailDem } : {}),
    ...(consigneDem ? { demande_consigne: consigneDem } : {}),
  };
}

/** Téléphone français ou italien plausible ; un numéro douteux est signalé, jamais refusé. */
export function isUnusualPhone(value) {
  const compact = String(value ?? '').replace(/[\s.\-()]/g, '');
  if (!compact) return false;
  return !(/^(?:\+33|0033|0)[1-9]\d{8}$/.test(compact)
    || /^(?:\+39|0039)?(?:0\d{5,10}|3\d{8,9})$/.test(compact));
}

/** E-mail de forme correcte (contrôle indicatif). */
export function isValidEmail(value) {
  const text = String(value ?? '').trim();
  return text === '' || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text);
}

/** Libellé lisible d'une enseigne à partir de son identifiant. */
export function enseigneLabel(id) {
  return ENSEIGNES.find((item) => item.id === id)?.label ?? '';
}

/** « 12 rue de la République » : première partie d'adresse, sans code postal. */
export function addressStreet(label) {
  const text = String(label ?? '').trim();
  const comma = text.indexOf(',');
  return (comma > 0 ? text.slice(0, comma) : text).trim();
}

const STREET_TYPES = /^(?:rue|avenue|av\.?|boulevard|bd\.?|place|pl\.?|cours|quai|chemin|allée|allee|impasse|route|rte|passage|square|montée|montee|via|viale|corso|piazza|piazzale|largo|vicolo|strada)\s+(?:(?:de la|de l'|de l’|des|du|de|d'|d’|della|delle|dei|del)\s*)?/i;

/** « 24 rue Garibaldi » → « Garibaldi » : nom de la voie, sans numéro ni type de voie. */
export function streetName(label) {
  const street = addressStreet(label).replace(/^\d+\s*(?:bis|ter|[a-z])?\b[\s,]*/i, '');
  return street.replace(STREET_TYPES, '').trim() || street;
}

/** Nom proposé : « Franprix Garibaldi » pour un magasin d'enseigne, sinon la 1re partie de
 * l'adresse ; jamais un nom de personne (D3). */
export function proposePlaceName(place) {
  const existing = normalizePlaceName(place?.nom);
  if (existing) return existing;
  const label = place?.label || place?.secondary;
  const shop = place?.type !== PLACE_TYPES.boutique && place?.enseigne !== 'autre'
    ? enseigneLabel(place?.enseigne) : '';
  return normalizePlaceName(shop ? `${shop} ${streetName(label)}` : addressStreet(label));
}

const comparable = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * V1.3.2 : nom et adresse d'un arrêt, quelle que soit sa provenance.
 * - planning / ajout : `nom` = nom du point, `label` = adresse ;
 * - tournée type (carnet) : `label` = nom du point, `secondary` = adresse ;
 * - point sans vrai nom (nom = adresse) : enseigne + rue, sinon la rue, et la ville dessous.
 */
export function nomArret(stop) {
  const label = String(stop?.label ?? '').trim();
  const secondary = String(stop?.secondary ?? '').trim();
  let nom = normalizePlaceName(stop?.nom);
  let adresse = label;
  if (!nom && secondary && comparable(secondary) !== comparable(label)) {
    nom = normalizePlaceName(label);
    adresse = secondary;
  }
  const n = comparable(nom);
  const a = comparable(adresse);
  if (nom && (n === a || (n.length >= 6 && a.startsWith(n) && /^\d/.test(n)))) nom = '';
  if (!nom) {
    nom = proposePlaceName({ ...stop, nom: '', label: adresse });
    if (comparable(nom) === comparable(addressStreet(adresse))) {
      const comma = adresse.indexOf(',');
      adresse = comma > 0 ? adresse.slice(comma + 1).trim() : '';
    }
  }
  return { nom: nom || adresse || 'Arrêt', adresse: nom ? adresse : '' };
}

/**
 * Complète un lieu du carnet : sans type → magasin, enseigne vide, créneau vide.
 * Rien n'est perdu : les champs existants (serviceSamples, pinned…) sont conservés.
 */
export function migratePlace(place) {
  if (!place || typeof place !== 'object') return place;
  const type = place.type === PLACE_TYPES.boutique ? PLACE_TYPES.boutique : PLACE_TYPES.magasin;
  const enseigne = place.type === PLACE_TYPES.boutique
    ? null
    : (typeof place.enseigne === 'string' && ENSEIGNE_IDS.includes(place.enseigne) ? place.enseigne : null);
  return {
    ...place,
    type,
    enseigne,
    window: validWindow(place.window),
    // V1.1.2 D3 : lieu sans nom → enseigne + rue, sinon la 1re partie de l'adresse.
    nom: proposePlaceName({ ...place, type, enseigne }),
    ...normalizeContact(place),
    entrepriseId: null,
  };
}

/** Valeurs par défaut d'un lieu créé hors carnet (popup « Ajouter un point », import). */
export function makePlaceV11(input) {
  return migratePlace({
    ...input,
    type: input?.type === PLACE_TYPES.boutique ? PLACE_TYPES.boutique : PLACE_TYPES.magasin,
    enseigne: input?.enseigne && ENSEIGNE_IDS.includes(input.enseigne) ? input.enseigne : null,
  });
}

/**
 * Dénorme un enregistrement de tournée type. `placeIds` : points de la tournée ;
 * `archivedPlaceIds` : retirés définitivement ; `skippedToday` : sautés ce jour.
 */
export function normalizeTourType(input) {
  const now = new Date().toISOString();
  const list = (value) => (Array.isArray(value) ? value.filter((id) => typeof id === 'string' && id !== '') : []);
  const id = typeof input?.id === 'string' && input.id !== '' ? input.id : makeId();
  const name = String(input?.name ?? '').trim() || 'Tournée';
  return {
    id,
    name,
    placeIds: list(input?.placeIds),
    archivedPlaceIds: list(input?.archivedPlaceIds),
    skippedToday: list(input?.skippedToday),
    lastLoadedAt: typeof input?.lastLoadedAt === 'string' ? input.lastLoadedAt : null,
    createdAt: typeof input?.createdAt === 'string' ? input.createdAt : now,
    updatedAt: typeof input?.updatedAt === 'string' ? input.updatedAt : now,
    entrepriseId: null,
  };
}

/** Nouvelle tournée type « Tournée N » (N suit le nombre existant). */
export function newTourType(name, existingCount = 0) {
  const fallback = `Tournée ${existingCount + 1}`;
  return normalizeTourType({ id: makeId(), name: String(name ?? '').trim() || fallback });
}

// ---------------------------------------------------------------------------
// Tournées types (V1.1) : un enregistrement par tournée dans le store « tours ».
// ---------------------------------------------------------------------------

/** Toutes les tournées types, de la plus ancienne à la plus récente création. */
export async function getTourTypes() {
  const records = await getAllRecords('tours');
  return (records ?? []).map(normalizeTourType).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

/** Enregistre (création ou mise à jour) une tournée type. */
export async function putTourType(input) {
  const record = normalizeTourType(input);
  await putRecord('tours', record);
  return record;
}

export async function deleteTourType(id) {
  await deleteRecord('tours', id);
}

export async function getTourType(id) {
  const record = await getRecord('tours', id);
  return record ? normalizeTourType(record) : null;
}

/** Lieux d'une tournée type, dans l'ordre ; les inconnus sont ignorés. */
export async function resolveTourTypePlaces(tourType) {
  const places = await getPlaces();
  const byId = new Map(places.map((place) => [place.id, place]));
  const serveurById = new Map((Array.isArray(tourType?.places) ? tourType.places : []).map((p) => [p.id, placeDuServeur(p)]));
  return (tourType?.placeIds ?? []).map((id) => byId.get(id) ?? serveurById.get(id) ?? null);
}

// ------------------------------------------------------------ V1.2 M4b ----
// Compte connecté : les tournées types vivent sur le serveur (entreprise).
// Le carnet local reste la source pour les durées apprises et les sauts du
// jour ; les lieux du serveur y sont recopiés (même identifiant, merge sans
// écrasement des échantillons d'apprentissage).

let tourtypesServeur = null; // liste des tournées types de l'entreprise
let tourtypesServeurAt = 0;
const DUREE_TOURTYPES_MS = 60_000;

/** Invalide le cache mémoire des tournées types de l'entreprise. */
export function invaliderCacheTourtypesEntreprise() {
  tourtypesServeur = null;
  tourtypesServeurAt = 0;
}

/** Lieu du serveur → forme du carnet (V1.1), sans toucher aux échantillons. */
function placeDuServeur(place) {
  return {
    id: place.id,
    nom: place.nom ?? '',
    label: place.nom,
    secondary: place.adresse ?? '',
    searchKey: undefined,
    lat: place.lat,
    lng: place.lng,
    type: place.type,
    enseigne: place.enseigne,
    telephone: place.telephone ?? '',
    email: place.email ?? '',
    informations: place.informations ?? '',
    favori: Boolean(place.favori),
    archive: Boolean(place.archive),
    fromServer: true,
    window: place.creneau_debut || place.creneau_fin
      ? { start: place.creneau_debut ?? null, end: place.creneau_fin ?? null }
      : null,
    entrepriseId: null,
  };
}

/**
 * Tournées types de l'entreprise (tourtypes.list), recopiées dans le carnet
 * local (merge sans écrasement), puis rendues dans la forme V1.1.
 * Échec réseau : la dernière liste réussie du jour reste utilisable.
 */
export async function chargerTourtypesEntreprise(force = false) {
  if (getUtilisateur() === null) return null;
  if (tourtypesServeur !== null && !force && Date.now() - tourtypesServeurAt < DUREE_TOURTYPES_MS) {
    return tourtypesServeur;
  }
  try {
    const data = await apiRequest('tourtypes.list', {});
    const liste = Array.isArray(data?.tourtypes) ? data.tourtypes : [];
    import('./bureau-format.js').then((m) => m.enregistrerCouleursTournees?.(liste)).catch(() => {});
    const places = await getPlaces();
    const byId = new Map(places.map((place) => [place.id, place]));
    for (const tourtype of liste) {
      for (const placeServeur of tourtype.places ?? []) {
        const existant = byId.get(placeServeur.id);
        const fusionne = placeDuServeur(placeServeur);
        // Les échantillons d'apprentissage et compteurs locaux sont conservés.
        byId.set(placeServeur.id, existant
          ? {
            ...fusionne,
            searchKey: existant.searchKey,
            useCount: existant.useCount ?? 1,
            lastUsedAt: existant.lastUsedAt,
            pinned: existant.pinned ?? false,
            serviceSamples: existant.serviceSamples ?? [],
          }
          : { ...fusionne, useCount: 1, lastUsedAt: new Date().toISOString(), pinned: false, serviceSamples: [] });
      }
    }
    for (const place of byId.values()) {
      const existant = places.find((item) => item.id === place.id);
      if (!existant || JSON.stringify(existant) !== JSON.stringify(place)) await putPlace(place);
    }
    tourtypesServeur = liste.map((tourtype) => ({
      id: tourtype.id,
      name: tourtype.nom,
      couleur: tourtype.couleur ?? null,
      placeIds: (tourtype.places ?? []).map((place) => place.id),
      archivedPlaceIds: [],
      skippedToday: [],
      lastLoadedAt: null,
      createdAt: tourtype.id,
      updatedAt: tourtype.id,
      entrepriseId: null,
    }));
    tourtypesServeurAt = Date.now();
    return tourtypesServeur;
  } catch {
    return tourtypesServeur; // dernier succès (peut être null)
  }
}

/**
 * Synchronise le carnet local (IndexedDB) avec la liste complète des lieux serveur (`places.list`) :
 * met à jour les statuts (dont `archive`) et retire du carnet local tout point supprimé côté serveur.
 */
export async function synchroniserCarnetLieux(placesServeur) {
  if (!Array.isArray(placesServeur)) return;
  const locaux = await getPlaces();
  const locauxParId = new Map(locaux.map((place) => [String(place.id), place]));
  const idsServeur = new Set();

  for (const placeServeur of placesServeur) {
    if (!placeServeur?.id) continue;
    const id = String(placeServeur.id);
    idsServeur.add(id);
    const existant = locauxParId.get(id);
    const fusionne = placeDuServeur(placeServeur);
    const suivant = existant
      ? {
        ...fusionne,
        searchKey: existant.searchKey,
        useCount: existant.useCount ?? 1,
        lastUsedAt: existant.lastUsedAt,
        pinned: existant.pinned ?? false,
        serviceSamples: existant.serviceSamples ?? [],
      }
      : { ...fusionne, useCount: 1, lastUsedAt: new Date().toISOString(), pinned: false, serviceSamples: [] };
    if (!existant || JSON.stringify(existant) !== JSON.stringify(suivant)) {
      await putPlace(suivant);
    }
  }

  for (const local of locaux) {
    const id = String(local.id);
    const vientDuServeur = local.fromServer === true || (local.entrepriseId === null && local.source === undefined);
    if (vientDuServeur && !idsServeur.has(id)) {
      await deletePlace(local.id);
    }
  }
}

/**
 * Tournées types à afficher : celles de l'entreprise pour un compte connecté,
 * le carnet du téléphone sinon (mode sans compte, V1.1 inchangé).
 */
export async function getTourTypesAffichage() {
  if (getUtilisateur() !== null) {
    return (await chargerTourtypesEntreprise()) ?? [];
  }
  return getTourTypes();
}

/**
 * Durée d'arrêt apprise : l'échantillon le plus récent si le lieu a
 * au moins 3 passages enregistrés, sinon null.
 */
export function learnedDurationMin(place) {
  const samples = Array.isArray(place?.serviceSamples) ? place.serviceSamples : [];
  if (samples.length < 3) return null;
  const seconds = samples
    .map((sample) => (typeof sample === 'number' ? sample : Number(sample?.serviceS)))
    .filter((value) => Number.isFinite(value) && value >= 0);
  if (seconds.length < 3) return null;
  return clampMinutes(seconds[seconds.length - 1] / 60, null);
}

/**
 * Durée d'arrêt d'un point : apprise du lieu (≥ 3 passages) > durée de son type.
 * @param {{type?: string}|null} place
 * @param {{durationMagasin?: number, durationBoutique?: number}} settings
 */
export function stopDurationMin(place, settings) {
  const learned = learnedDurationMin(place);
  if (learned !== null) return learned;
  const type = place?.type === PLACE_TYPES.boutique ? PLACE_TYPES.boutique : PLACE_TYPES.magasin;
  return clampMinutes(type === PLACE_TYPES.boutique ? settings?.durationBoutique : settings?.durationMagasin, 20);
}

function schemaKey(environment) {
  return `${SCHEMA_KEY_PREFIX}:schema:${environment === 'prod' ? 'prod' : 'dev'}`;
}

function readSchemaVersion(environment) {
  try {
    return Number(globalThis.localStorage?.getItem(schemaKey(environment))) || 1;
  } catch {
    return 1;
  }
}

function writeSchemaVersion(environment, version) {
  try {
    globalThis.localStorage?.setItem(schemaKey(environment), String(version));
  } catch {
    // Stockage indisponible : la migration rejouera ses corrections idempotentes.
  }
}

/**
 * Migration automatique au premier lancement V1.1.2 (schemaVersion 3) :
 * lieux sans type → magasin, dépôt actuel → Réglages ; rien n'est perdu.
 * Idempotente : rejouable sans effet après la première passe.
 * @returns {Promise<{migrated: boolean, placesUpdated: number, depotMigrated: boolean}>}
 */
export async function migrateIfNeeded(environment) {
  const current = readSchemaVersion(environment) >= SCHEMA_VERSION;

  // 1. Réglages : le dépôt de la liste V1.0 devient le dépôt des Réglages,
  //    retour au dépôt activé, durées par type aux valeurs métier par défaut.
  //    V1.1.1 C7 : cette reprise est rejouée même quand le schéma est déjà en 2
  //    (Réglages vidés ou migration interrompue) : elle ne s'applique que si le
  //    dépôt manque, donc elle reste sans effet une fois le dépôt en place.
  const settings = loadSettings(environment);
  let depotMigrated = false;
  if (!settings.depot) {
    let storedDepot = null;
    try {
      const raw = JSON.parse(globalThis.localStorage?.getItem(`${SCHEMA_KEY_PREFIX}:${environment === 'prod' ? 'prod' : 'dev'}`) ?? '{}');
      storedDepot = raw?.depot && Number.isFinite(Number(raw.depot.lat)) && Number.isFinite(Number(raw.depot.lng ?? raw.depot.lon))
        ? { label: String(raw.depot.label ?? 'Dépôt').slice(0, 200), lat: Number(raw.depot.lat), lng: Number(raw.depot.lng ?? raw.depot.lon) }
        : null;
    } catch {
      storedDepot = null;
    }
    if (storedDepot) depotMigrated = true;
    saveSettings(environment, { depot: storedDepot });
  }

  if (current) {
    return { migrated: false, placesUpdated: 0, depotMigrated };
  }

  // 2. Lieux : type, enseigne, créneau, nom (D3), contacts et entrepriseId complétés.
  let placesUpdated = 0;
  try {
    const places = await getPlaces();
    for (const place of places) {
      const migrated = migratePlace(place);
      if (migrated.type !== place.type || migrated.enseigne !== place.enseigne
        || migrated.nom !== place.nom || migrated.telephone !== place.telephone
        || migrated.email !== place.email || migrated.informations !== place.informations
        || JSON.stringify(migrated.window) !== JSON.stringify(place.window ?? null)
        || migrated.entrepriseId !== place.entrepriseId) {
        await putPlace(migrated);
        placesUpdated += 1;
      }
    }
  } catch {
    // Carnet indisponible : rejoué au prochain lancement tant que la version est 1.
  }

  writeSchemaVersion(environment, SCHEMA_VERSION);
  return { migrated: true, placesUpdated, depotMigrated };
}
