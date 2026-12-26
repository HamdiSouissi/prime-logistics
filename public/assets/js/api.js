// Client de l'API interne. Les erreurs métier conservent leurs détails structurés.
import { estEnLigne, signalerEchecReseau, signalerSuccesReseau } from './connectivite.js';

const BASE_URL = 'api/?action=';

// Actions qui écrivent ou déclenchent un traitement non idempotent : jamais de nouvel essai auto.
const WRITE_ACTIONS = new Set([
  'inscription.envoyer', 'inscription.renvoyer', 'inscription.valider', 'auth.mdp.demander', 'auth.mdp.changer',
  'client.erreur', 'historique.supprimer', 'planning.exclure', 'planning.retablir',
  'stats.reco.ignorer', 'auth.login', 'auth.logout', 'auth.password', 'auth.apercu.start', 'auth.apercu.stop', 'compte.domicile',
  'places.save', 'places.type', 'places.archive', 'places.delete', 'places.import', 'import.localiser',
  'tourtypes.save', 'tourtypes.move_places', 'tourtypes.delete',
  'planning.assign', 'planning.modifier', 'planning.unassign', 'planning.copy_previous_week', 'planning.ignorer_probleme',
  'affectations.reorder', 'affectations.reorder.reset', 'notifications.read', 'push.abonner', 'push.desabonner', 'push.test',
  'tours.sync', 'tours.position', 'tours.reopen',
  'users.create', 'users.update', 'users.reset_password', 'users.deactivate',
  'users.invitation.renvoyer', 'forfait.demarrage.fermer', 'entreprise.modifier', 'facture.email',
  'proprio.entreprise.modifier', 'proprio.entreprise.creer', 'proprio.entreprise.desactiver', 'proprio.entreprise.reactiver', 'proprio.stripe.arreter', 'proprio.essai.prolonger', 'proprio.forfait.offrir', 'proprio.compte.ajouter', 'proprio.compte.lien', 'proprio.compte.desactiver', 'proprio.compte.reactiver', 'proprio.compte.deplacer', 'proprio.email.renvoyer',
  'forfait.payer', 'forfait.changement.apercu', 'forfait.changer', 'forfait.changement.annuler', 'forfait.resilier', 'forfait.reprendre', 'forfait.portail', 'forfait.regler',
  'settings.company.save',
  'repartition.disponibles', 'repartition.calculer', 'repartition.evaluer', 'repartition.affecter',
  'tourneelibre.creer', 'tourneelibre.reutiliser', 'tourneelibre.renommer', 'tourneelibre.supprimer',
  'migration.import_device',
  'activite.choisir', 'protocoles.parametres.save', 'signalements.ouvrir', 'signalements.clore',
  'deroule.creer', 'deroule.enregistrer', 'deroule.publier', 'deroule.reprendre',
  'chargement.enregistrer', 'livraison.enregistrer', 'livraison.verrouiller', 'medias.upload',
  'produits.save', 'produits.desactiver', 'produits.import.analyser', 'produits.import.valider',
  'preparation.point.save', 'points.deplacer',
  'demandes.save', 'demandes.supprimer', 'demandes.reprogrammer', 'demandes.importer', 'bordereaux.envoyer', 'ecarts.retrouver',
  'unites.save', 'unites.supprimer', 'unites.replanifier', 'consignes.corriger', 'signalements.envoyer', 'unites.rendre',
  'transport.profil.save', 'transport.defaut.save', 'lettrevoiture.generer',
  'import', 'export', 'model', 'scan_address', 'optimize', 'predict', 'parse-addresses', 'summary',
]);

// Actions qui modifient les compteurs du Dock bureau (Points, Tournées, Problèmes).
const COUNTER_DIRTY_ACTIONS = new Set([
  'places.import', 'places.save', 'places.type', 'places.archive', 'places.delete',
  'tourtypes.save', 'tourtypes.delete',
  'planning.assign', 'planning.modifier', 'planning.unassign', 'planning.copy_previous_week', 'planning.ignorer_probleme',
  'tourneelibre.creer', 'tourneelibre.reutiliser', 'tourneelibre.supprimer',
  'repartition.affecter',
  'planning.exclure', 'planning.retablir', 'historique.supprimer',
]);

// Cache mémoire court (5 min) pour les listes de référence peu volatiles.
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHED_ACTIONS = new Set(['tourtypes.stats', 'users.list']);
const INVALIDATION_RULES = {
  'tourtypes.save': ['tourtypes.stats'],
  'tourtypes.move_places': ['tourtypes.stats'],
  'tourtypes.delete': ['tourtypes.stats'],
  'places.save': ['tourtypes.stats'],
  'places.type': ['tourtypes.stats'],
  'places.import': ['tourtypes.stats'],
  'places.archive': ['tourtypes.stats'],
  'places.delete': ['tourtypes.stats'],
  'users.create': ['users.list'],
  'users.update': ['users.list'],
  'users.reset_password': ['users.list'],
  'users.deactivate': ['users.list'],
};
const SESSION_RESET_ACTIONS = new Set([
  'auth.login', 'auth.logout', 'auth.apercu.start', 'auth.apercu.stop',
]);

const inFlight = new Map();
const responseCache = new Map();

// Perf : actions de lecture dont la réponse est revalidée par ETag (If-None-Match → 304 sans corps).
const ETAG_ACTIONS = new Set(['live.today']);
const etagParAction = new Map(); // action -> { etag, data }
const reponsesInchangees = new WeakSet();
/** Vrai si cette réponse vient d'un 304 (même objet que la précédente, rien n'a changé côté serveur). */
export function estReponseInchangee(data) {
  return typeof data === 'object' && data !== null && reponsesInchangees.has(data);
}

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

/** Retourne le jeton CSRF courant (pour les appels multipart). */
export function getCsrfToken() {
  return csrfToken;
}

/** Enregistre le rappel de session expirée (401 en cours d'utilisation). */
export function onSessionExpired(handler) {
  sessionExpiredHandler = typeof handler === 'function' ? handler : null;
}

/** Invalide tout le cache API ou uniquement les entrées d'une action donnée. */
export function invaliderCacheApi(action = null) {
  if (!action) {
    responseCache.clear();
    return;
  }
  const prefix = `${action}|`;
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) responseCache.delete(key);
  }
}

/** Libellé court et fidèle d'une erreur API pour bannière, notice ou écran de repli. */
export function formaterErreurApi(error, repli = null) {
  const status = Number(error?.status || 0);
  const code = String(error?.code || '');
  if (status === 429 || code === 'RATE_LIMITED') return 'Trop de requêtes, nouvel essai…';
  if (status === 401 || code === 'UNAUTHENTICATED') return 'Session expirée';
  if (code === 'NETWORK_ERROR' || status === 0) {
    if (!estEnLigne()) return 'Hors ligne';
    return error?.message && error.message !== 'Vous êtes hors ligne. Vérifiez votre connexion puis réessayez.' && error.message !== 'Hors ligne'
      ? error.message
      : 'Connexion lente, nouvel essai…';
  }
  if (status >= 500) return repli || 'Erreur serveur, réessayez';
  return error?.message || repli || 'Erreur serveur, réessayez';
}

function cacheKeyFor(action, payload) {
  try {
    return `${action}|${JSON.stringify(payload ?? {})}`;
  } catch {
    return `${action}|{}`;
  }
}

function sleep(ms) {
  return new Promise((resolve) => { globalThis.setTimeout(resolve, ms); });
}

function retryAfterMs(response) {
  const raw = response?.headers?.get?.('Retry-After');
  const sec = raw !== null && raw !== undefined ? Number(raw) : NaN;
  if (Number.isFinite(sec) && sec > 0) {
    return Math.min(10_000, Math.max(1000, Math.round(sec * 1000)));
  }
  return 2000;
}

async function executerRequete(action, payload, signal) {
  const estLecture = !WRITE_ACTIONS.has(action);
  const maxTentatives = estLecture ? 2 : 1;

  for (let tentative = 1; tentative <= maxTentatives; tentative += 1) {
    let response;
    try {
      const headers = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'PrimeLogistics',
      };
      if (csrfToken !== null) headers['X-CSRF-Token'] = csrfToken;
      const gardee = ETAG_ACTIONS.has(action) ? etagParAction.get(action) : null;
      if (gardee) headers['If-None-Match'] = gardee.etag;
      response = await fetch(BASE_URL + encodeURIComponent(action), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: signal ?? null,
      });
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (estLecture && tentative < maxTentatives) {
        await sleep(800);
        continue;
      }
      signalerEchecReseau();
      throw new ApiError('NETWORK_ERROR', estEnLigne() ? 'Connexion lente, nouvel essai…' : 'Hors ligne', 0);
    }

    // V1.28 lot 2 : TOUTE réponse HTTP reçue (2xx, 4xx ou 5xx) prouve que le
    // réseau fonctionne — seule une exception de fetch (pas de réponse) compte
    // comme échec réseau. L'appli repasse donc en ligne dès la première réponse.
    signalerSuccesReseau();

    if (estLecture && tentative < maxTentatives && (response.status === 429 || response.status >= 500)) {
      const delai = response.status === 429 ? retryAfterMs(response) : 800;
      await sleep(delai);
      continue;
    }

    if (response.status === 304 && ETAG_ACTIONS.has(action) && etagParAction.has(action)) {
      const gardee = etagParAction.get(action);
      if (typeof gardee.data === 'object' && gardee.data !== null) reponsesInchangees.add(gardee.data);
      return gardee.data;
    }

    let body;
    try {
      body = await response.json();
    } catch {
      throw new ApiError('BAD_RESPONSE', 'Le service a renvoyé une réponse inattendue. Réessayez.', response.status);
    }

    if (!response.ok || body?.ok === false) {
      const detail = body?.error ?? {};
      // Session expirée en cours d'utilisation : prévient auth.js (une seule
      // bascule, gérée de son côté) sans interrompre la propagation de l'erreur.
      if (response.status === 401 && detail.code === 'UNAUTHENTICATED' && sessionExpiredHandler) {
        sessionExpiredHandler();
      }
      // V1.7 : refus lié au forfait ou à la désactivation ; l'application l'affiche, sans nouvel essai.
      const codeRefus = String(detail.code ?? '');
      if (response.status === 403 && (codeRefus.startsWith('FORFAIT_') || codeRefus === 'ENTREPRISE_DESACTIVEE')) {
        globalThis.dispatchEvent?.(new CustomEvent('pl-forfait-refus', {
          detail: { code: codeRefus, message: detail.message ?? '', details: detail.details ?? null, action },
        }));
      }
      throw new ApiError(
        detail.code ?? 'REQUEST_FAILED',
        detail.message ?? 'Erreur serveur, réessayez',
        response.status,
        detail.details ?? null
      );
    }

    // V1.2 M4d : heure de la dernière réponse serveur réussie (ligne
    // « Synchronisation » des Réglages). Timestamp banal, pas une donnée
    // personnelle : il ne quitte pas ce téléphone.
    try { localStorage.setItem('pl-derniere-synchro', String(Date.now())); } catch { /* stockage indisponible */ }

    // Audit SEC-11 : le serveur fait tourner le jeton de session (ex. auth.password) ;
    // le nouveau jeton CSRF qui en dérive remplace immédiatement l'ancien.
    if (action === 'auth.password' && typeof body?.data?.csrf === 'string') {
      setCsrfToken(body.data.csrf);
    }

    if (ETAG_ACTIONS.has(action)) {
      const etag = response.headers.get('ETag');
      if (etag) etagParAction.set(action, { etag, data: body.data });
      else etagParAction.delete(action);
    }
    // V1.28 lot 2 : le succès réseau a déjà été signalé dès la réponse reçue.
    return body.data;
  }
}

/** Appelle une action JSON et normalise les erreurs en messages français. */
export async function apiRequest(action, payload = {}, options = {}) {
  const key = cacheKeyFor(action, payload);
  const useCache = CACHED_ACTIONS.has(action) && !options.bypassCache;

  if (useCache) {
    const hit = responseCache.get(key);
    if (hit && (Date.now() - hit.at) < CACHE_TTL_MS) {
      return hit.data;
    }
  }

  // Dédoublonnage des appels identiques en cours (sauf si un AbortSignal propre est fourni).
  const canDedupe = !options.signal;
  if (canDedupe && inFlight.has(key)) {
    return inFlight.get(key);
  }

  const promesse = (async () => {
    const data = await executerRequete(action, payload, options.signal ?? null);
    if (CACHED_ACTIONS.has(action)) {
      responseCache.set(key, { at: Date.now(), data });
    }
    if (SESSION_RESET_ACTIONS.has(action)) {
      etagParAction.clear();
      responseCache.clear();
    } else if (INVALIDATION_RULES[action]) {
      for (const cible of INVALIDATION_RULES[action]) invaliderCacheApi(cible);
    }
    if (COUNTER_DIRTY_ACTIONS.has(action) && typeof globalThis.window?.dispatchEvent === 'function' && typeof globalThis.CustomEvent === 'function') {
      globalThis.window.dispatchEvent(new globalThis.CustomEvent('pl:compteurs-dirty', { detail: { action } }));
    }
    return data;
  })();

  if (canDedupe) {
    inFlight.set(key, promesse);
    const nettoyer = () => {
      if (inFlight.get(key) === promesse) inFlight.delete(key);
    };
    promesse.then(nettoyer, nettoyer);
  }

  return promesse;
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
