// Géolocalisation : la position reste en mémoire, jamais enregistrée ni envoyée au serveur.
// V1.1.2 D2 : suivi continu (watchPosition) pendant la tournée seulement ; ailleurs, une
// position ponctuelle au toucher du bouton localisation. Contexte sécurisé obligatoire.

import { getState } from './state.js';
import { loadGeoPrefs, saveGeoPrefs } from './storage.js';
import { showToast } from './ui/toast.js';

const POSITION_OPTIONS = { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 };
const MIN_ACCURACY = 10;
const MAX_ACCURACY = 500;

export const POSITION_UNAVAILABLE_MESSAGE = 'Position indisponible · Activez la localisation pour Safari dans Réglages';

let environment = 'dev';
let prefs = { denied: false, noticeShown: false };
let current = null;
let onChange = null;
let watchId = null;
let wantsWatch = false;
let unavailableShown = false;
let unavailableTimer = 0;
// Pendant le suivi, une perte de signal passagère (tunnel, parking) ne déclenche la capsule
// que si aucune position n'arrive dans ce délai.
const WATCH_GRACE_MS = 10000;

/** HTTPS (ou 127.0.0.1 en recette) : en HTTP local on ne demande jamais la permission. */
function allowed() {
  return Boolean(globalThis.isSecureContext) && Boolean(globalThis.navigator?.geolocation);
}

function persistPrefs() {
  saveGeoPrefs(environment, prefs);
}

/** Une seule capsule par session, quel que soit le nombre d'erreurs : pas de boucle. */
function notifyOnce() {
  if (unavailableShown) return;
  unavailableShown = true;
  showToast(POSITION_UNAVAILABLE_MESSAGE, { duration: 5000 });
}

function toPosition(raw) {
  const lat = Number(raw?.coords?.latitude);
  const lng = Number(raw?.coords?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  const accuracy = Number(raw?.coords?.accuracy);
  return {
    lat,
    lng,
    accuracy: Number.isFinite(accuracy)
      ? Math.min(MAX_ACCURACY, Math.max(MIN_ACCURACY, accuracy))
      : MIN_ACCURACY,
  };
}

function handleSuccess(raw, centerFirst = false) {
  const position = toPosition(raw);
  if (!position) return;

  current = position;
  unavailableShown = false;
  window.clearTimeout(unavailableTimer);
  unavailableTimer = 0;
  if (prefs.denied) {
    prefs.denied = false;
    persistPrefs();
  }
  if (typeof onChange === 'function') onChange(position, centerFirst);
}

function handleError(error, { watching = false } = {}) {
  const code = Number(error?.code ?? 0);
  if (watching && code !== 1) {
    if (!unavailableTimer) {
      unavailableTimer = window.setTimeout(() => {
        unavailableTimer = 0;
        notifyOnce();
      }, WATCH_GRACE_MS);
    }
    return;
  }
  if (code === 1) {
    prefs.denied = true;
    persistPrefs();
    // Refus : inutile de laisser le navigateur réessayer en boucle.
    clearWatch();
  }
  notifyOnce();
}

/** Prépare la géolocalisation sans rien demander : la permission vient d'un geste explicite. */
export function initGeolocation(environmentName, callback) {
  environment = environmentName;
  prefs = loadGeoPrefs(environment);
  onChange = typeof callback === 'function' ? callback : null;
  // Position reçue avant l'initialisation (suivi repris au lancement) : affichée tout de suite.
  if (current && onChange) onChange(current, false);
}

/** Localisation ponctuelle déclenchée par un geste explicite de l'utilisateur. */
export function requestCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!allowed()) {
      notifyOnce();
      reject({ code: 'unavailable', message: POSITION_UNAVAILABLE_MESSAGE });
      return;
    }

    globalThis.navigator.geolocation.getCurrentPosition(
      (raw) => {
        const position = toPosition(raw);
        if (!position) {
          notifyOnce();
          reject({ code: 'unavailable', message: POSITION_UNAVAILABLE_MESSAGE });
          return;
        }
        handleSuccess(raw, true);
        resolve(position);
      },
      (error) => {
        handleError(error);
        reject({ code: Number(error?.code) === 1 ? 'denied' : 'unavailable', message: POSITION_UNAVAILABLE_MESSAGE });
      },
      POSITION_OPTIONS
    );
  });
}

function clearWatch() {
  if (watchId === null) return;
  try {
    globalThis.navigator.geolocation.clearWatch(watchId);
  } catch {
    // Écoute déjà coupée par le navigateur : rien à faire.
  }
  watchId = null;
}

function startWatch() {
  if (watchId !== null || !allowed()) return;
  try {
    watchId = globalThis.navigator.geolocation.watchPosition(
      (raw) => handleSuccess(raw, false),
      (error) => handleError(error, { watching: true }),
      POSITION_OPTIONS
    );
  } catch {
    watchId = null;
    notifyOnce();
  }
}

/** Suivi continu : démarré à « Démarrer la tournée » et à la réouverture d'une tournée en cours. */
export function startPositionWatch() {
  wantsWatch = true;
  if (!allowed()) {
    notifyOnce();
    return false;
  }
  if (document.visibilityState !== 'hidden') startWatch();
  return true;
}

/** Arrêt à « Terminer la tournée » (ou abandon) : plus aucune écoute GPS. */
export function stopPositionWatch() {
  wantsWatch = false;
  clearWatch();
}

/** Vrai quand le suivi continu écoute le GPS (utile aux tests). */
export function isWatchingPosition() {
  return watchId !== null;
}

// Arrière-plan : suivi suspendu ; retour au premier plan : repris si la tournée continue.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') clearWatch();
  else if (wantsWatch) startWatch();
});

/** Position connue en mémoire, sans persistance. */
export function getPosition() {
  return current;
}

/** Biais transmis à Nominatim : dépôt d'abord, position courante seulement ensuite. */
export function getGeocodeBias() {
  const state = getState();
  // Dépôt et domicile : la position actuelle sert de repère ; livraisons : le dépôt d'abord.
  if (state.addMode === 'depot' || state.addMode === 'home') {
    return current ? { lat: current.lat, lng: current.lng } : null;
  }

  if (state.depot && Number.isFinite(state.depot.lat) && Number.isFinite(state.depot.lng)) {
    return { lat: state.depot.lat, lng: state.depot.lng };
  }
  if (current) return { lat: current.lat, lng: current.lng };
  return null;
}

/** Vrai quand le navigateur peut demander la permission (contexte sécurisé). */
export function canUsePosition() {
  return allowed();
}
