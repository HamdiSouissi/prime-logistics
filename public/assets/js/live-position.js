// V1.3 — Envoi de la position du téléphone vers le bureau (tours.position).
// RGPD : UNIQUEMENT pendant une tournée démarrée et non terminée ; une seule
// position est envoyée à la fois (le serveur ne garde que la dernière, sans
// historique) et l'envoi s'arrête immédiatement à la fin ou à l'abandon.
// Uniquement en ligne, jamais de file d'attente : une position ratée est
// simplement remplacée par la suivante.

import { apiRequest } from './api.js';
import { getApercu, getUtilisateur } from './auth.js';
import { getPosition } from './geo.js';
import { getState } from './state.js';
import { estEnLigne } from './connectivite.js';
import { recalculateLive } from './core/prediction.js';

const PAS_MS = 20000;        // cadence du contrôle (au plus une fois toutes les 20 s)
const PERIODE_MS = 60000;    // envoi automatique toutes les 60 s
const SEUIL_M = 150;         // ou dès 150 m parcourus (écart depuis la dernière envoyée)

let timer = 0;
let derniereEnvoyee = null;  // { lat, lng, ms } de la dernière position acceptée
let dernierEnvoiMs = 0;

/** Distance à vol d'oiseau en mètres (haversine). */
function distanceM(a, b) {
  const rayon = 6371000;
  const radians = (deg) => (deg * Math.PI) / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * rayon * Math.asin(Math.sqrt(h));
}

/** Fin projetée actuelle de la tournée (ISO), ou la référence figée à défaut. */
function finProjetee(liveTour) {
  try {
    const prevision = recalculateLive(liveTour);
    if (prevision?.endAt) return prevision.endAt;
  } catch {
    // Prévision impossible (plan incomplet) : on retombe sur la référence.
  }
  return liveTour.prediction?.endAtPredicted ?? null;
}

/** Vrai si la position peut être partagée : compte connecté, tournée en cours (ou en pause). */
function tournesPartageable() {
  return getUtilisateur() !== null
    && getApercu() === null // « Voir en tant que » : aucune position envoyée
    && Boolean(getState().liveTour)
    && ['in_progress', 'paused'].includes(getState().liveTour.status);
}

function pas() {
  if (!tournesPartageable()) {
    // Fin ou abandon : arrêt immédiat (RGPD).
    arreterPartagePosition();
    return;
  }
  // Uniquement en ligne ; hors ligne, on laissera le prochain pas reprendre.
  if (!estEnLigne()) return;

  const position = getPosition();
  if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lng)) return;

  const maintenant = Date.now();
  const ecartM = derniereEnvoyee ? distanceM(derniereEnvoyee, position) : Infinity;
  const depuisEnvoi = maintenant - dernierEnvoiMs;
  // Départ : premier envoi dès la première position ; puis 60 s écoulées ou 150 m.
  const premiere = dernierEnvoiMs === 0;
  if (!premiere && depuisEnvoi < PAS_MS) return;
  if (!premiere && depuisEnvoi < PERIODE_MS && ecartM < SEUIL_M) return;

  const liveTour = getState().liveTour;
  const payload = {
    tourId: liveTour.id,
    lat: position.lat,
    lng: position.lng,
    at: new Date().toISOString(),
    // Fin projetée MAINTENANT (arrêts restants + durées d'arrêt), et non la référence
    // figée au départ : le bureau compare cette projection à la prévision figée
    // (depart_reel + duree_prevue_s envoyée au départ) pour afficher l'écart.
    fin_prevue: finProjetee(liveTour),
    en_pause: Boolean(liveTour.pauses?.current),
  };

  // Pas de file : on n'attend pas et on ne renvoie pas ; le prochain pas reprendra.
  apiRequest('tours.position', payload)
    .then(() => {
      derniereEnvoyee = { lat: position.lat, lng: position.lng };
      dernierEnvoiMs = maintenant;
    })
    .catch((error) => {
      // Tournée terminée, non démarrée ou compte non autorisé : plus rien à
      // partager, on arrête (sinon on réessaierait toutes les 20 s pour rien).
      if (['TOUR_FINISHED', 'TOUR_NOT_STARTED', 'FORBIDDEN'].includes(error?.code)) {
        arreterPartagePosition();
        return;
      }
      // Route indisponible ou limitation : la position ratée est remplacée par la suivante.
    });
}

/** Démarre le partage pendant la tournée (appelé lors du démarrage ou de la reprise). */
export function demarrerPartagePosition() {
  if (timer || !tournesPartageable()) return;
  timer = setInterval(pas, PAS_MS);
  pas();
}

/** Arrêt immédiat : fin de tournée, abandon, ou vérification d'un tour terminé. */
export function arreterPartagePosition() {
  if (timer) clearInterval(timer);
  timer = 0;
  derniereEnvoyee = null;
  dernierEnvoiMs = 0;
}