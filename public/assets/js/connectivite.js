// Source unique de vérité de l'état réseau (sonde /ping.txt, tolérante aux faux
// `navigator.onLine === false` sur iPhone lors du retour en avant-plan ou changement Wi-Fi/4G).

import { setState } from './state.js';

const SONDE_URL = '/ping.txt';
const DELAI_SONDE_MS = 4000;
const DELAI_REESSAI_MS = 1500;
const INTERVALLE_HORS_LIGNE_MS = 30000;

let enLigne = true;
let verificationEnCours = null;
let timerHorsLigne = null;
let demarre = false;
const abonnes = new Set();

function notifier() {
  for (const cb of abonnes) {
    try {
      cb(enLigne);
    } catch {
      // Un abonné en erreur n'interrompt pas les autres.
    }
  }
}

function appliquerEtat(nouveau) {
  const change = enLigne !== nouveau;
  enLigne = nouveau;
  if (enLigne) {
    if (timerHorsLigne !== null) {
      globalThis.clearInterval?.(timerHorsLigne);
      timerHorsLigne = null;
    }
  } else if (timerHorsLigne === null && globalThis.setInterval) {
    timerHorsLigne = globalThis.setInterval(() => {
      void verifierReseau();
    }, INTERVALLE_HORS_LIGNE_MS);
  }
  setState({ offline: !enLigne });
  if (change) notifier();
}

export function estEnLigne() {
  return enLigne;
}

export function surConnectivite(cb) {
  abonnes.add(cb);
  return () => abonnes.delete(cb);
}

/** Toute réponse API réussie prouve que le réseau fonctionne. */
export function signalerSuccesReseau() {
  appliquerEtat(true);
}

/** Une erreur réseau sur un appel API déclenche une vérification par sonde. */
export function signalerEchecReseau() {
  void verifierReseau();
}

async function pingUnique(fetchFn, timeoutMs) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? globalThis.setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(`${SONDE_URL}?t=${Date.now()}`, {
      cache: 'no-store',
      signal: ctrl?.signal,
    });
    return Boolean(res && res.ok);
  } catch {
    return false;
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer);
  }
}

/**
 * Sonde `/ping.txt` (timeout 4 s). En cas d'échec, réessaie une fois après 1,5 s ;
 * ne bascule hors ligne qu'après deux échecs consécutifs.
 */
export function verifierReseau(deps = {}) {
  if (verificationEnCours) return verificationEnCours;
  const fetchFn = deps.fetch ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return Promise.resolve(enLigne);
  }
  const timeoutMs = deps.timeoutMs ?? DELAI_SONDE_MS;
  const retryDelayMs = deps.retryDelayMs ?? DELAI_REESSAI_MS;

  verificationEnCours = (async () => {
    const premier = await pingUnique(fetchFn, timeoutMs);
    if (premier) {
      appliquerEtat(true);
      return true;
    }
    if (retryDelayMs > 0) {
      await new Promise((r) => globalThis.setTimeout(r, retryDelayMs));
    }
    const second = await pingUnique(fetchFn, timeoutMs);
    appliquerEtat(second);
    return second;
  })().finally(() => {
    verificationEnCours = null;
  });

  return verificationEnCours;
}

/** Démarre la surveillance réseau (à appeler une fois au boot de l'application). */
export function demarrerConnectivite() {
  if (demarre) return;
  demarre = true;
  void verifierReseau();
  globalThis.window?.addEventListener?.('online', () => { void verifierReseau(); });
  globalThis.window?.addEventListener?.('offline', () => { void verifierReseau(); });
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (globalThis.document.visibilityState === 'visible') void verifierReseau();
  });
  globalThis.window?.addEventListener?.('pageshow', () => { void verifierReseau(); });
}

/** Réservé aux tests. */
export function reinitialiserConnectivitePourTest(valeur = true) {
  enLigne = valeur;
  verificationEnCours = null;
  if (timerHorsLigne !== null) {
    globalThis.clearInterval?.(timerHorsLigne);
    timerHorsLigne = null;
  }
}
