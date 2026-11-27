// Géolocalisation : la position reste en mémoire, aucun suivi ni enregistrement automatique.
// Permission demandée uniquement en HTTPS ; le repli HTTP local reste silencieux.

import { getState } from './state.js';
import { loadGeoPrefs, saveGeoPrefs } from './storage.js';
import { showToast } from './ui/toast.js';

const POSITION_OPTIONS = { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 };
const MIN_ACCURACY = 10;
const MAX_ACCURACY = 500;

let environment = 'dev';
let prefs = { denied: false, noticeShown: false };
let current = null;
let watchId = null;
let active = false;
let initialRequested = false;
let initialPending = false;
let onChange = null;

/** HTTPS uniquement : en HTTP local on ne demande même pas la permission. */
function allowed() {
  return location.protocol === 'https:' && Boolean(globalThis.navigator?.geolocation);
}

function persistPrefs() {
  saveGeoPrefs(environment, prefs);
}

function notifyOnce(message) {
  if (prefs.noticeShown) return;
  prefs.noticeShown = true;
  persistPrefs();
  showToast(message);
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
  if (prefs.denied) {
    prefs.denied = false;
    persistPrefs();
  }
  if (typeof onChange === 'function') onChange(position, centerFirst);
}

function handleError(error, explicit = false) {
  const code = Number(error?.code ?? 0);
  if (code === 1) {
    prefs.denied = true;
    persistPrefs();
    stopWatch();
  }

  // L'action explicite « Utiliser ma position » affiche son propre message.
  if (explicit) return;
  const withDepot = Boolean(getState().depot);
  if (code === 1) {
    notifyOnce(withDepot
      ? 'Position refusée : la carte reste centrée sur le dépôt.'
      : 'Position refusée : la carte reste centrée sur la France.');
  } else {
    notifyOnce(withDepot
      ? 'Position indisponible : la carte reste centrée sur le dépôt.'
      : 'Position indisponible : la carte reste centrée sur la France.');
  }
}

function stopWatch() {
  if (watchId === null) return;
  globalThis.navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

function startWatch() {
  if (!allowed() || !active || prefs.denied || watchId !== null) return;
  if (document.visibilityState !== 'visible') return;

  watchId = globalThis.navigator.geolocation.watchPosition(
    (raw) => handleSuccess(raw),
    (error) => handleError(error),
    POSITION_OPTIONS
  );
}

function requestInitial() {
  if (!allowed() || !active || prefs.denied || initialRequested || initialPending) return;
  if (document.visibilityState !== 'visible') return;

  initialRequested = true;
  initialPending = true;
  globalThis.navigator.geolocation.getCurrentPosition(
    (raw) => {
      initialPending = false;
      handleSuccess(raw, true);
      startWatch();
    },
    (error) => {
      initialPending = false;
      handleError(error);
    },
    POSITION_OPTIONS
  );
}

/** Démarre la première localisation après le chargeur, puis suit la visibilité de l'onglet. */
export function initGeolocation(environmentName, callback) {
  environment = environmentName;
  prefs = loadGeoPrefs(environment);
  onChange = typeof callback === 'function' ? callback : null;
  if (!allowed() || prefs.denied) return;

  active = true;
  requestInitial();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      stopWatch();
      return;
    }
    requestInitial();
    startWatch();
  });
}

/** Localisation ponctuelle déclenchée par un geste explicite de l'utilisateur. */
export function requestCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!allowed()) {
      reject({
        code: 'unavailable',
        message: 'La géolocalisation nécessite une connexion sécurisée (HTTPS).',
      });
      return;
    }

    globalThis.navigator.geolocation.getCurrentPosition(
      (raw) => {
        const position = toPosition(raw);
        if (!position) {
          reject({ code: 'unavailable', message: 'Position indisponible.' });
          return;
        }
        current = position;
        if (prefs.denied) {
          prefs.denied = false;
          persistPrefs();
        }
        resolve(position);
      },
      (error) => {
        handleError(error, true);
        const code = Number(error?.code ?? 0);
        reject({
          code: code === 1 ? 'denied' : 'unavailable',
          message: code === 1
            ? 'Autorisation de géolocalisation refusée.'
            : 'Position indisponible. Réessayez dans un instant.',
        });
      },
      POSITION_OPTIONS
    );
  });
}

/** Position connue en mémoire, sans persistance. */
export function getPosition() {
  return current;
}

/** Biais transmis à Nominatim : dépôt d'abord, position courante seulement ensuite. */
export function getGeocodeBias() {
  const state = getState();
  if (state.addMode !== 'addresses') return null;

  if (state.depot && Number.isFinite(state.depot.lat) && Number.isFinite(state.depot.lng)) {
    return { lat: state.depot.lat, lng: state.depot.lng };
  }
  if (current) return { lat: current.lat, lng: current.lng };
  return null;
}

/** Vrai quand le navigateur peut demander la permission (tunnel HTTPS ou production). */
export function canUsePosition() {
  return allowed();
}
