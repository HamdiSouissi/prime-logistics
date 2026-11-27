// Client de l'API interne. Les actions métier arrivent en Phase 3 à 6.
const BASE_URL = 'api/?action=';

/** Appelle une action JSON et normalise les erreurs en messages français. */
export async function apiRequest(action, payload = {}) {
  let response;

  try {
    response = await fetch(BASE_URL + encodeURIComponent(action), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'PrimeLogistics',
      },
      body: JSON.stringify(payload),
    });
  } catch {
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
    throw new ApiError(
      detail.code ?? 'REQUEST_FAILED',
      detail.message ?? 'Une erreur est survenue. Réessayez.',
      response.status
    );
  }

  return body.data;
}

export class ApiError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}
