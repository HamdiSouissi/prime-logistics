// Stockage local du téléphone. Aucune donnée n'est envoyée ni conservée côté serveur.
import { ABBREVIATIONS } from './abbreviations.js';

export const STORAGE_PREFIX = 'prime-logistics-v0';

const CLE_COMPTE = `${STORAGE_PREFIX}:compte`;
// Premier compte du téléphone : il garde les bases créées avant la séparation par compte.
const CLE_HISTORIQUE = `${STORAGE_PREFIX}:compte-historique`;
/** Valeur de la clé du compte après une déconnexion : personne. */
export const AUCUN_COMPTE = 'aucun';
// Vrai entre un changement de compte et le rechargement : l'ancienne page n'écrit plus rien.
let gele = false;

/** Nom de la base IndexedDB du compte connecté : chaque compte a les siennes. */
export function nomBaseCompte(base) {
  try {
    const premier = localStorage.getItem(CLE_HISTORIQUE);
    const compte = localStorage.getItem(CLE_COMPTE);
    return !premier || compte === premier ? base : `${base}:${compte || AUCUN_COMPTE}`;
  } catch {
    return base;
  }
}

// Les environnements ont des clés distinctes : la démo dev ne peut pas apparaître en prod.
function storageKey(environment) {
  return `${STORAGE_PREFIX}:${environment === 'prod' ? 'prod' : 'dev'}`;
}

function read(environment) {
  try {
    const raw = localStorage.getItem(storageKey(environment));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    // Navigation privée ou stockage saturé : l'application reste utilisable en mémoire.
    return {};
  }
}

function write(environment, data) {
  try {
    localStorage.setItem(storageKey(environment), JSON.stringify(data));
  } catch {
    // Silence volontaire : la perte de persistance n'est pas bloquante.
  }
}

export function loadLocalState(environment) {
  const data = read(environment);
  return {
    depot: data.depot && typeof data.depot === 'object' ? data.depot : null,
    stops: Array.isArray(data.stops) ? data.stops : [],
    tour: data.tour && typeof data.tour === 'object' ? data.tour : null,
  };
}

export function saveLocalState(environment, depot, stops, tour) {
  if (gele) return;
  write(environment, { depot, stops, tour });
}

export function clearLocalState(environment) {
  if (gele) return;
  try {
    localStorage.removeItem(storageKey(environment));
  } catch {
    // Voir write().
  }
}

// Tournée en cours : clé dédiée pour survivre à une suspension iOS sans toucher à la saisie.
function liveTourKey(environment) {
  return `${STORAGE_PREFIX}:live-tour:${environment === 'prod' ? 'prod' : 'dev'}`;
}

export function loadLiveTour(environment) {
  try {
    const raw = localStorage.getItem(liveTourKey(environment));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveLiveTour(environment, tour) {
  if (gele) return;
  if (!tour) {
    try {
      localStorage.removeItem(liveTourKey(environment));
    } catch {
      // Voir write().
    }
    return;
  }
  try {
    localStorage.setItem(liveTourKey(environment), JSON.stringify(tour));
  } catch {
    // Voir write().
  }
}

export function clearLiveTour(environment) {
  saveLiveTour(environment, null);
}

// Réglages de tournée : départ, durée d'arrêt et domicile, uniquement sur le téléphone.
function settingsKey(environment) {
  return `${STORAGE_PREFIX}:settings:${environment === 'prod' ? 'prod' : 'dev'}`;
}

/** Valeurs par défaut ; `home` et `depot` restent vides tant que l'utilisateur ne les a pas renseignés. */
export function loadSettings(environment) {
  try {
    const parsed = JSON.parse(localStorage.getItem(settingsKey(environment)) ?? '{}');
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(parsed?.departTime ?? '') ? parsed.departTime : '05:00';
    const serviceS = Number(parsed?.serviceS);
    const home = parsed?.home && Number.isFinite(Number(parsed.home.lat))
      && Number.isFinite(Number(parsed.home.lng ?? parsed.home.lon))
      ? {
        label: String(parsed.home.label ?? 'Domicile').slice(0, 200),
        lat: Number(parsed.home.lat),
        lng: Number(parsed.home.lng ?? parsed.home.lon),
      }
      : null;
    const depot = parsed?.depot && Number.isFinite(Number(parsed.depot.lat))
      && Number.isFinite(Number(parsed.depot.lng ?? parsed.depot.lon))
      ? {
        label: String(parsed.depot.label ?? 'Dépôt').slice(0, 200),
        lat: Number(parsed.depot.lat),
        lng: Number(parsed.depot.lng ?? parsed.depot.lon),
      }
      : null;
    const minutes = (value, fallback) => {
      const rounded = Math.round(Number(value));
      return Number.isFinite(rounded) ? Math.max(1, Math.min(90, rounded)) : fallback;
    };
    return {
      departTime: time,
      serviceS: Number.isFinite(serviceS) ? Math.max(300, Math.min(7200, serviceS)) : 1200,
      home,
      homeOwnerId: typeof parsed?.homeOwnerId === 'string' && parsed.homeOwnerId !== '' ? parsed.homeOwnerId : null,
      // V1.1 : dépôt déplacé des Réglages, retour au dépôt (activé par défaut), durées par type.
      depot,
      returnToDepot: parsed?.returnToDepot !== false,
      durationMagasin: minutes(parsed?.durationMagasin, 20),
      durationBoutique: minutes(parsed?.durationBoutique, 5),
      notifEchecs: parsed?.notifEchecs !== false,
      notifRetards: parsed?.notifRetards !== false,
    };
  } catch {
    return {
      departTime: '05:00', serviceS: 1200, home: null, homeOwnerId: null,
      depot: null, returnToDepot: true, durationMagasin: 20, durationBoutique: 5,
      notifEchecs: true, notifRetards: true,
    };
  }
}

export function saveSettings(environment, settings) {
  const current = loadSettings(environment);
  if (gele) return current;
  const next = { ...current, ...(settings ?? {}) };
  const minutes = (value, fallback) => {
    const rounded = Math.round(Number(value));
    return Number.isFinite(rounded) ? Math.max(1, Math.min(90, rounded)) : fallback;
  };
  try {
    localStorage.setItem(settingsKey(environment), JSON.stringify({
      departTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(next.departTime)) ? next.departTime : '05:00',
      serviceS: Math.max(300, Math.min(7200, Number(next.serviceS) || 1200)),
      home: next.home ?? null,
      homeOwnerId: typeof next.homeOwnerId === 'string' && next.homeOwnerId !== '' ? next.homeOwnerId : null,
      depot: next.depot ?? null,
      returnToDepot: next.returnToDepot !== false,
      durationMagasin: minutes(next.durationMagasin, 20),
      durationBoutique: minutes(next.durationBoutique, 5),
      notifEchecs: next.notifEchecs !== false,
      notifRetards: next.notifRetards !== false,
    }));
  } catch {
    // Voir write().
  }
  return loadSettings(environment);
}

// Fournisseur de navigation choisi explicitement ; `auto` suit le système.
function navProviderKey(environment) {
  return `${STORAGE_PREFIX}:nav:${environment === 'prod' ? 'prod' : 'dev'}`;
}

export function loadNavProvider(environment) {
  try {
    const value = localStorage.getItem(navProviderKey(environment));
    return value === 'waze' || value === 'apple' || value === 'google' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveNavProvider(environment, provider) {
  const value = provider === 'waze' || provider === 'apple' || provider === 'google' ? provider : 'auto';
  try {
    localStorage.setItem(navProviderKey(environment), value);
  } catch {
    // Voir write().
  }
}

// Préférences GPS : uniquement deux drapeaux, jamais de coordonnées ni d'historique.
function geoStorageKey(environment) {
  return `${STORAGE_PREFIX}:geo:${environment === 'prod' ? 'prod' : 'dev'}`;
}

export function loadGeoPrefs(environment) {
  try {
    const raw = localStorage.getItem(geoStorageKey(environment));
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      denied: parsed?.denied === true,
      noticeShown: parsed?.noticeShown === true,
    };
  } catch {
    return { denied: false, noticeShown: false };
  }
}

export function saveGeoPrefs(environment, prefs) {
  try {
    localStorage.setItem(geoStorageKey(environment), JSON.stringify({
      denied: prefs.denied === true,
      noticeShown: prefs.noticeShown === true,
    }));
  } catch {
    // Voir write().
  }
}

// ---------------------------------------------------------------------------
// Carnet de lieux connus (Phase 9). IndexedDB natif, repli mémoire complet.
// ---------------------------------------------------------------------------

const PLACES_DB = 'prime-logistics-places';
const PLACES_DB_VERSION = 1;
const PLACES_STORES = ['places', 'tours', 'learning'];
const MAX_PLACES = 500;
const DEDUPE_RADIUS_M = 50;

const memoryStores = Object.fromEntries(PLACES_STORES.map((name) => [name, new Map()]));
let placesDbPromise = null;
let placesDbNom = null;
let usingMemory = false;

/** Vrai si IndexedDB a échoué : l'interface doit alors le signaler une fois. */
export function isMemoryFallback() {
  return usingMemory;
}

function normalizeText(text) {
  const folded = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return folded.split(' ').filter(Boolean).map((word) => ABBREVIATIONS[word] ?? word).join(' ');
}

export function normalizeSearchKey(text) {
  return normalizeText(text);
}

export function searchWords(text) {
  const key = normalizeSearchKey(text);
  return key ? [...new Set(key.split(' '))] : [];
}

export function distanceMeters(a, b) {
  const radius = 6371000;
  const phi1 = (a.lat * Math.PI) / 180;
  const phi2 = (b.lat * Math.PI) / 180;
  const deltaPhi = phi2 - phi1;
  const deltaLambda = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(deltaPhi / 2) ** 2
    + Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Identifiant unique (UUID quand disponible), partagé par les lieux et les tournées types. */
export function makeId() {
  return globalThis.crypto?.randomUUID?.()
    ?? `p-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Un lieu créé à l'ajout, déjà prêt pour l'apprentissage des durées (Phase 10). */
export function makePlace(input) {
  const label = String(input.label ?? '').trim();
  return {
    id: input.id || makeId(),
    label,
    nom: String(input.nom ?? '').trim().slice(0, 60),
    secondary: String(input.secondary ?? '').trim(),
    searchKey: normalizeSearchKey(`${label} ${input.secondary ?? ''}`),
    lat: Number(input.lat),
    lng: Number(input.lng),
    source: input.source || 'pin',
    useCount: Number.isFinite(input.useCount) ? input.useCount : 1,
    lastUsedAt: input.lastUsedAt || new Date().toISOString(),
    pinned: input.pinned === true,
    archive: input.archive === true,
    telephone: String(input.telephone ?? '').trim().slice(0, 40),
    email: String(input.email ?? '').trim().slice(0, 120),
    informations: String(input.informations ?? '').trim().slice(0, 500),
    serviceSamples: Array.isArray(input.serviceSamples) ? input.serviceSamples : [],
  };
}

/** Correspondance par début de mot, dans n'importe quel ordre. */
export function matchPlaces(places, query, limit = 3) {
  const words = searchWords(query);
  if (words.length === 0) return [];

  return places
    .filter((place) => place && place.archive !== true)
    .map((place) => {
      const key = place.searchKey || normalizeSearchKey(`${place.label} ${place.secondary}`);
      const candidates = key.split(' ').filter(Boolean);
      const matched = words.filter((word) => candidates.some((candidate) => candidate.startsWith(word))).length;
      if (matched === 0) return null;
      const age = Date.now() - Date.parse(place.lastUsedAt || '1970-01-01');
      const recency = Number.isFinite(age) ? Math.max(0, 1 - age / 90 * 86400000) : 0;
      return { place, score: matched * 100 + (place.useCount || 0) * 2 + recency };
    })
    .filter(Boolean)
    .sort((a, b) => Number(b.place.pinned === true) - Number(a.place.pinned === true)
      || b.score - a.score
      || a.place.label.localeCompare(b.place.label, 'fr'))
    .slice(0, limit)
    .map((entry) => entry.place);
}

/** Un résultat réseau trop proche d'un lieu connu n'est pas affiché une seconde fois. */
export function dedupeNetwork(results, places) {
  return results.filter((result) => !places.some(
    (place) => distanceMeters(place, result) < DEDUPE_RADIUS_M
  ));
}

/** Mise à jour au lieu de doublon : l'historique et les favoris sont conservés. */
export function mergePlace(existing, incoming) {
  const place = makePlace(incoming);
  return makePlace({
    ...existing,
    label: place.label || existing.label,
    nom: place.nom || existing.nom || '',
    secondary: place.secondary || existing.secondary,
    lat: place.lat,
    lng: place.lng,
    source: place.source,
    useCount: (existing.useCount || 0) + 1,
    lastUsedAt: place.lastUsedAt,
    pinned: existing.pinned === true || place.pinned === true,
    archive: existing.archive === true,
    telephone: place.telephone || existing.telephone || '',
    email: place.email || existing.email || '',
    informations: place.informations || existing.informations || '',
    serviceSamples: existing.serviceSamples ?? [],
  });
}

/** Limite 500 : les favoris ne sont jamais supprimés automatiquement. */
export function prunePlaces(places, max = MAX_PLACES) {
  if (places.length <= max) return places;
  const kept = places.filter((place) => place.pinned === true);
  const others = places
    .filter((place) => place.pinned !== true)
    .sort((a, b) => (b.useCount || 0) - (a.useCount || 0)
      || Date.parse(b.lastUsedAt || '1970-01-01') - Date.parse(a.lastUsedAt || '1970-01-01'));
  return [...kept, ...others.slice(0, Math.max(0, max - kept.length))];
}

/** Coordonnées « 48.7262, 2.3652 » ou lien Google Maps, sans géocodage réseau. */
export function parsePastedLocation(text) {
  const raw = String(text ?? '').trim();
  const pair = raw.match(/(-?\d{1,2}\.\d{3,})\s*[,; ]\s*(-?\d{1,3}\.\d{3,})/);
  const maps = raw.match(/[!?&]3d(-?\d{1,2}\.\d+)[!?&]4d(-?\d{1,3}\.\d+)/)
    || raw.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/)
    || raw.match(/[?&]ll=(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
  const found = maps ?? pair;
  if (!found) return null;
  const lat = Number(found[1]);
  const lng = Number(found[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null;
  }
  return { lat, lng, label: raw.length <= 120 ? raw : 'Point collé', source: 'paste' };
}

function openPlacesDb() {
  const nom = nomBaseCompte(PLACES_DB);
  if (placesDbPromise && placesDbNom === nom) return placesDbPromise;
  if (placesDbNom !== null && placesDbNom !== nom) PLACES_STORES.forEach((s) => memoryStores[s].clear());
  placesDbNom = nom;
  placesDbPromise = new Promise((resolve, reject) => {
    const factory = globalThis.indexedDB;
    if (!factory) {
      reject(new Error('IndexedDB indisponible'));
      return;
    }
    const request = factory.open(nom, PLACES_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of PLACES_STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Carnet indisponible'));
  }).catch((error) => {
    placesDbPromise = null;
    usingMemory = true;
    throw error;
  });
  return placesDbPromise;
}

async function withPlacesStore(name, mode, action) {
  try {
    const db = await openPlacesDb();
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(name, mode);
      const store = transaction.objectStore(name);
      let result = null;
      const request = action(store);
      if (request) request.onsuccess = () => { result = request.result; };
      // La connexion reste ouverte : elle est partagée par tous les appels,
      // la fermer à la fin d'une transaction casse les appels parallèles.
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error ?? new Error('Écriture impossible'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Écriture interrompue'));
    });
  } catch {
    usingMemory = true;
    const request = action(memoryAdapter(name));
    return request?.result ?? null;
  }
}

function memoryAdapter(name) {
  const map = memoryStores[name];
  return {
    getAll() { return { onsuccess: null, result: [...map.values()] }; },
    get(key) { return { onsuccess: null, result: map.get(key) }; },
    put(value) { map.set(value.id, value); return { onsuccess: null, result: value.id }; },
    delete(key) { map.delete(key); return { onsuccess: null, result: undefined }; },
    clear() { map.clear(); return { onsuccess: null, result: undefined }; },
  };
}

export async function getPlaces() {
  const result = await withPlacesStore('places', 'readonly', (store) => store.getAll());
  return Array.isArray(result) ? result : [];
}

export async function putPlace(place) {
  await withPlacesStore('places', 'readwrite', (store) => store.put(place));
  return place;
}

export async function deletePlace(id) {
  await withPlacesStore('places', 'readwrite', (store) => store.delete(id));
}

export async function clearPlaces() {
  await withPlacesStore('places', 'readwrite', (store) => store.clear());
}

/** Enregistre ou met à jour un point ; retourne le lieu retenu et son caractère nouveau. */
export async function rememberPlace(input) {
  const place = makePlace(input);
  const places = await getPlaces();
  const nearby = places.find((known) => distanceMeters(known, place) < DEDUPE_RADIUS_M);
  const saved = nearby ? mergePlace(nearby, place) : place;
  const candidate = nearby
    ? places.map((known) => (known.id === saved.id ? saved : known))
    : [...places, saved];
  const pruned = prunePlaces(candidate);
  const keptIds = new Set(pruned.map((item) => item.id));
  const removedIds = candidate.filter((item) => !keptIds.has(item.id)).map((item) => item.id);

  await withPlacesStore('places', 'readwrite', (store) => {
    let lastReq = store.put(saved);
    for (const id of removedIds) {
      lastReq = store.delete(id);
    }
    return lastReq;
  });
  return { place: saved, isNew: !nearby, fallback: usingMemory };
}

export async function getRecord(store, id) {
  return PLACES_STORES.includes(store)
    ? withPlacesStore(store, 'readonly', (objectStore) => objectStore.get(id)) : null;
}

/** Tous les enregistrements d'un store (tournées types, apprentissage…). */
export async function getAllRecords(store) {
  if (!PLACES_STORES.includes(store)) return [];
  const result = await withPlacesStore(store, 'readonly', (objectStore) => objectStore.getAll());
  return Array.isArray(result) ? result : [];
}

export async function putRecord(store, record) {
  if (!PLACES_STORES.includes(store)) return null;
  await withPlacesStore(store, 'readwrite', (objectStore) => objectStore.put(record));
  return record;
}

export async function deleteRecord(store, id) {
  if (!PLACES_STORES.includes(store)) return;
  await withPlacesStore(store, 'readwrite', (objectStore) => objectStore.delete(id));
}

/** Persistance durable : demande sans blocage, refusée silencieusement. */
export async function requestPlacePersistence() {
  try {
    return await globalThis.navigator?.storage?.persist?.() ?? false;
  } catch {
    return false;
  }
}

/**
 * V1.7 — Saisie, tournée en cours, réglages et bases locales appartiennent à un compte. Quand un
 * autre compte se connecte sur le téléphone, ceux du précédent sont mis de côté (jamais effacés)
 * et les siens sont repris. Renvoie vrai quand l'application doit se recharger.
 */
export function rattacherStockage(utilisateurId) {
  try {
    const ancien = localStorage.getItem(CLE_COMPTE);
    let premier = localStorage.getItem(CLE_HISTORIQUE);
    if (!premier) {
      // Données d'avant la séparation : le domicile enregistré dit à qui elles sont.
      premier = ancien || loadSettings('prod').homeOwnerId || loadSettings('dev').homeOwnerId || utilisateurId;
      localStorage.setItem(CLE_HISTORIQUE, premier);
    }
    if (ancien === utilisateurId) return false;
    localStorage.setItem(CLE_COMPTE, utilisateurId);
    const precedent = ancien || premier;
    if (precedent === utilisateurId) return false;
    // Un autre compte était là (et non « personne ») : la mémoire de la page est la sienne.
    let echange = Boolean(ancien) && ancien !== AUCUN_COMPTE;
    for (const environment of ['dev', 'prod']) {
      for (const cle of [storageKey(environment), liveTourKey(environment), settingsKey(environment)]) {
        const courant = localStorage.getItem(cle);
        const repris = localStorage.getItem(`${cle}:${utilisateurId}`);
        if (courant !== null && precedent !== AUCUN_COMPTE) localStorage.setItem(`${cle}:${precedent}`, courant);
        localStorage.removeItem(cle);
        if (repris !== null) {
          localStorage.setItem(cle, repris);
          localStorage.removeItem(`${cle}:${utilisateurId}`);
        }
        echange = echange || courant !== null || repris !== null;
      }
    }
    gele = echange;
    return echange;
  } catch {
    return false;
  }
}
