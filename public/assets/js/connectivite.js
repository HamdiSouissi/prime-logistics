// Source unique de vérité de l'état réseau (sonde /ping.txt, tolérante aux faux
// `navigator.onLine === false` sur iPhone lors du retour en avant-plan ou changement Wi-Fi/4G).
// V1.28 lot 1 : détection tolérante — 3 essais avant de passer hors ligne, attente de 2 s au
// retour au premier plan, résultat négatif ignoré page cachée (iOS qui suspend), cycle de
// 10 s hors ligne et page visible, sonde bloquée plus de 20 s abandonnée.

import { getState, setState } from './state.js';

const SONDE_URL = '/ping.txt';
const DELAI_SONDE_MS = 8000; // délai par essai de sonde (4G faible : 6 s était trop court)
const DELAIS_AVANT_ESSAI_MS = [0, 2000, 4000, 6000]; // 4 essais avant de conclure « hors ligne »
const ATTENTE_RETOUR_MS = 2000; // au retour au premier plan, attendre 2 s avant la première sonde
const INTERVALLE_HORS_LIGNE_MS = 10000; // hors ligne ET page visible : nouvelle sonde toutes les 10 s
const DUREE_MAX_VERIFICATION_MS = 45000; // une vérification bloquée (suspension iOS) est abandonnée

let enLigne = true;
let derniereReussiteMs = null;
let verificationEnCours = null;
let verificationDebut = 0;
let generationVerification = 0; // une vérification abandonnée ne doit plus appliquer d'état
let timerHorsLigne = null;
let timerRetourPremierPlan = null;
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
    // V1.28 lot 1 : cycle de 10 s, mais seulement page visible (point 4).
    timerHorsLigne = globalThis.setInterval(() => {
      if (globalThis.document?.visibilityState === 'hidden') return;
      void verifierReseau();
    }, INTERVALLE_HORS_LIGNE_MS);
  }
  // V1.29 : signalerSuccesReseau() arrive sur CHAQUE réponse API et chaque sonde
  // positive. Écrire state.offline inconditionnellement déclenchait un redraw
  // complet de l'écran affiché à chaque fois ; on ne notifie l'état que si la
  // valeur réellement change.
  if (getState().offline !== !enLigne) setState({ offline: !enLigne });
  if (change) notifier();
}

export function estEnLigne() {
  return enLigne;
}

export function derniereReussiteReseau() {
  return derniereReussiteMs;
}

export function surConnectivite(cb) {
  abonnes.add(cb);
  return () => abonnes.delete(cb);
}

/** Toute réponse API réussie prouve que le réseau fonctionne. */
export function signalerSuccesReseau() {
  derniereReussiteMs = Date.now();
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
    // Toute réponse HTTP (même 404/429/5xx d'un hébergeur ou d'un proxy) prouve que le réseau
    // fonctionne : seule une exception de fetch (pas de réponse) compte comme échec.
    return Boolean(res);
  } catch {
    return false;
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer);
  }
}

/**
 * Sonde `/ping.txt` (V1.28 lot 1) : 3 essais (délais avant essai 0 s, 2 s, 4 s ;
 * 6 s de délai par essai). Ne bascule hors ligne qu'après 3 échecs consécutifs,
 * jamais page cachée (le résultat négatif est ignoré), et une vérification
 * bloquée plus de 20 s (promesse suspendue par iOS) est abandonnée au profit
 * d'une nouvelle.
 */
export function verifierReseau(deps = {}) {
  const dureeMaxMs = deps.dureeMaxMs ?? DUREE_MAX_VERIFICATION_MS;
  // Point 5 : une vérification en cours depuis trop longtemps est abandonnée.
  if (verificationEnCours && (Date.now() - verificationDebut) < dureeMaxMs) {
    return verificationEnCours;
  }
  const fetchFn = deps.fetch ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return Promise.resolve(enLigne);
  }
  const timeoutMs = deps.timeoutMs ?? DELAI_SONDE_MS;
  const delaisAvantEssai = Array.isArray(deps.delaisAvantEssaiMs)
    ? deps.delaisAvantEssaiMs
    : DELAIS_AVANT_ESSAI_MS;

  const generation = ++generationVerification;
  verificationDebut = Date.now();
  const promesse = (async () => {
    let resultat = false;
    for (let essai = 0; essai < delaisAvantEssai.length; essai += 1) {
      const attente = Number(delaisAvantEssai[essai]) || 0;
      if (attente > 0) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, attente));
      }
      resultat = await pingUnique(fetchFn, timeoutMs);
      if (resultat) break;
    }
    // Vérification abandonnée (une plus récente a pris le relais) : rien n'est appliqué.
    if (generation !== generationVerification) return enLigne;
    // Point 3 : lancée page cachée, une sonde négative ne prouve rien → état inchangé.
    if (!resultat && globalThis.document?.visibilityState === 'hidden') return enLigne;
    appliquerEtat(resultat);
    return resultat;
  })();
  verificationEnCours = promesse;
  void promesse.finally(() => {
    if (verificationEnCours === promesse) verificationEnCours = null;
  });
  return promesse;
}

/**
 * V1.28 lot 1 point 1 : au retour au premier plan (visibilitychange, pageshow,
 * événement online), attendre 2 000 ms avant la première sonde — iOS met quelques
 * secondes à rendre le réseau à la PWA. Les rappels rapprochés se dédupliquent.
 */
function verifierAuRetourAuPremierPlan() {
  if (timerRetourPremierPlan !== null) globalThis.clearTimeout(timerRetourPremierPlan);
  timerRetourPremierPlan = globalThis.setTimeout(() => {
    timerRetourPremierPlan = null;
    // Point 4 : au retour au premier plan, le cycle hors ligne repart aussitôt
    // (le minuteur gelé en arrière-plan ne compte pas).
    if (!enLigne && timerHorsLigne !== null) {
      globalThis.clearInterval(timerHorsLigne);
      timerHorsLigne = null;
    }
    void verifierReseau();
  }, ATTENTE_RETOUR_MS);
}

/**
 * V1.28 lot 3 : le bouton « Reconnecter » de la capsule hors ligne. Deux preuves
 * réseau en parallèle — sonde `/ping.txt` (8 s, sans attente initiale) et lecture
 * API légère (`auth.me`) — la première qui répond fait repasser l'appli en ligne
 * (une réponse HTTP, même 4xx/5xx, prouve que le réseau marche : lot 2).
 * En cas de succès : envoi forcé de la file (backoff ignoré), puis recalcul
 * silencieux de la prévision locale/estimée avec le trafic (lot 4).
 * Renvoie vrai si l'appli est en ligne à la fin.
 */
export async function forcerReconnexion(deps = {}) {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const timeoutMs = deps.timeoutMs ?? 8000;

  await new Promise((resolve) => {
    let termine = false;
    let deadline = null;
    const finir = () => {
      if (termine) return;
      termine = true;
      if (deadline !== null) globalThis.clearTimeout(deadline);
      resolve();
    };
    deadline = globalThis.setTimeout(finir, timeoutMs + 1500);

    void pingUnique(fetchFn, timeoutMs).then((ok) => {
      if (ok) {
        appliquerEtat(true);
        finir();
      }
    });

    void (async () => {
      let ctrl = null;
      let timer = null;
      try {
        if (typeof AbortController === 'function') ctrl = new AbortController();
        if (ctrl) timer = globalThis.setTimeout(() => ctrl.abort(), timeoutMs);
        const { apiRequest } = await import('./api.js');
        await apiRequest('auth.me', {}, ctrl ? { signal: ctrl.signal } : {});
        finir(); // réponse 2xx : api.js a déjà signalé le succès réseau.
      } catch (erreur) {
        // Exception de fetch (pas de réponse) : pas une preuve — l'autre sonde peut
        // encore répondre, c'est le délai global qui tranchera. Une erreur HTTP
        // (statut > 0) prouve pourtant le réseau : api.js l'a déjà signalée (lot 2).
        if (Number(erreur?.status) > 0) finir();
      } finally {
        if (timer !== null) globalThis.clearTimeout(timer);
      }
    })();
  });

  if (!enLigne) return false;

  try {
    const { synchroniser } = await import('./sync-queue.js');
    await synchroniser({ force: true });
  } catch {
    // La file reste intacte ; la capsule la retiérera au prochain cycle.
  }
  try {
    const { recalculTraficSilencieux } = await import('./live-actions.js');
    void recalculTraficSilencieux(); // silencieux : ni capsule ni toast (lot 4).
  } catch {
    // On garde la prévision locale.
  }
  return true;
}

/** Démarre la surveillance réseau (à appeler une fois au boot de l'application). */
export function demarrerConnectivite() {
  if (demarre) return;
  demarre = true;
  void verifierReseau();
  // V1.28 lot 1 : au retour au premier plan, attendre 2 s puis sonder (iOS rend
  // le réseau à la PWA quelques secondes après le réveil).
  globalThis.window?.addEventListener?.('online', () => { verifierAuRetourAuPremierPlan(); });
  globalThis.window?.addEventListener?.('offline', () => { void verifierReseau(); });
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (globalThis.document.visibilityState === 'visible') verifierAuRetourAuPremierPlan();
  });
  globalThis.window?.addEventListener?.('pageshow', () => { verifierAuRetourAuPremierPlan(); });
}

/** Réservé aux tests. */
export function reinitialiserConnectivitePourTest(valeur = true) {
  enLigne = valeur;
  verificationEnCours = null;
  verificationDebut = 0;
  generationVerification += 1; // abandonne toute vérification en cours
  if (timerRetourPremierPlan !== null) {
    globalThis.clearTimeout?.(timerRetourPremierPlan);
    timerRetourPremierPlan = null;
  }
  if (timerHorsLigne !== null) {
    globalThis.clearInterval?.(timerHorsLigne);
    timerHorsLigne = null;
  }
}
