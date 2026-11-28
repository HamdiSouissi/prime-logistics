// Stockage local du téléphone. Aucune donnée n'est envoyée ni conservée côté serveur.
export const STORAGE_PREFIX = 'prime-logistics-v0';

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
  write(environment, { depot, stops, tour });
}

export function clearLocalState(environment) {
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
