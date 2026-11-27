// Stockage local du téléphone. Aucune donnée n'est envoyée ni conservée côté serveur.
const STORAGE_PREFIX = 'prime-logistics-v0';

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
  };
}

export function saveLocalState(environment, depot, stops) {
  write(environment, { depot, stops });
}

export function clearLocalState(environment) {
  try {
    localStorage.removeItem(storageKey(environment));
  } catch {
    // Voir write().
  }
}
