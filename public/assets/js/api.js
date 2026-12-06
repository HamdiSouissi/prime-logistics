// Client de l'API interne. Les erreurs métier conservent leurs détails structurés.
const BASE_URL = 'api/?action=';

// V1.2 M4a : point unique du jeton CSRF côté client. posé par auth.js après
// auth.me / auth.login ; apiRequest ajoute l'en-tête X-CSRF-Token dès qu'un
// jeton est connu (mode sans compte : aucun en-tête). Toute écriture passe
// par apiRequest, donc aucun autre endroit du code ne gère le jeton.
let csrfToken = null;
let sessionExpiredHandler = null;

/** Enregistre (ou retire, jeton falsy) le jeton CSRF de la session courante. */
export function setCsrfToken(token) {
  csrfToken = typeof token === 'string' && token !== '' ? token : null;
}

/** Enregistre le rappel de session expirée (401 en cours d'utilisation). */
export function onSessionExpired(handler) {
  sessionExpiredHandler = typeof handler === 'function' ? handler : null;
}

/** Appelle une action JSON et normalise les erreurs en messages français. */
export async function apiRequest(action, payload = {}, options = {}) {
  let response;

  try {
    const headers = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'PrimeLogistics',
    };
    if (csrfToken !== null) headers['X-CSRF-Token'] = csrfToken;
    response = await fetch(BASE_URL + encodeURIComponent(action), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: options.signal ?? null,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('NETWORK_ERROR', 'Vous êtes hors ligne. Vérifiez votre connexion puis réessayez.');
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw new ApiError('BAD_RESPONSE', 'Le service a renvoyé une réponse inattendue. Réessayez.');
  }

  if (!response.ok || body?.ok === false) {
    const detail = body?.error ?? {};
    // Session expirée en cours d'utilisation : prévient auth.js (une seule
    // bascule, gérée de son côté) sans interrompre la propagation de l'erreur.
    if (response.status === 401 && detail.code === 'UNAUTHENTICATED' && sessionExpiredHandler) {
      sessionExpiredHandler();
    }
    throw new ApiError(
      detail.code ?? 'REQUEST_FAILED',
      detail.message ?? 'Une erreur est survenue. Réessayez.',
      response.status,
      detail.details ?? null
    );
  }

  // V1.2 M4d : heure de la dernière réponse serveur réussie (ligne
  // « Synchronisation » des Réglages). Timestamp banal, pas une donnée
  // personnelle : il ne quitte pas ce téléphone.
  if (response.ok) {
    try { localStorage.setItem('pl-derniere-synchro', String(Date.now())); } catch { /* stockage indisponible */ }
  }
  // Audit SEC-11 : le serveur fait tourner le jeton de session (ex. auth.password) ;
  // le nouveau jeton CSRF qui en dérive remplace immédiatement l'ancien.
  if (action === 'auth.password' && typeof body?.data?.csrf === 'string') {
    setCsrfToken(body.data.csrf);
  }

  return body.data;
}

/** V1.2 M4d : heure de la dernière réponse serveur réussie, ou null. */
export function derniereSynchro() {
  try {
    const brut = localStorage.getItem('pl-derniere-synchro');
    const moment = brut === null ? null : Number(brut);
    return Number.isFinite(moment) ? moment : null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  constructor(code, message, status = 0, details = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
