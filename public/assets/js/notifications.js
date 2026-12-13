// Notifications in-app chauffeur : récupération au démarrage, retour au premier plan et toutes les 60 s.
import { apiRequest } from './api.js';
import { getApercu, getUtilisateur } from './auth.js';
import { show as showIsland } from './ui/island.js';
import { majBadgeCalendrier } from './chauffeur-lg.js';
import { ouvrirDateCalendrier } from './screens/history.js';
import { SCREENS, getState } from './state.js';
import { estEnLigne } from './connectivite.js';
import { loadLiveTour } from './storage.js';

const POLL_MS = 60000;
const STORAGE_KEY = 'pl_notif_vues';
const MAX_VUES = 200;

let timer = 0;
let ecouteur = false;
let enCours = false;
let actif = false;
let dernierEcran = null;

function lireVues() {
  try {
    const brut = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!brut) return [];
    const parsed = JSON.parse(brut);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id) => typeof id === 'string' && id !== '').slice(-MAX_VUES);
  } catch {
    return [];
  }
}

export function enregistrerVue(id) {
  if (!id) return;
  const liste = lireVues().filter((item) => item !== id);
  liste.push(String(id));
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(liste.slice(-MAX_VUES)));
  } catch {
    // Stockage indisponible ou plein : on continue sans bloquer.
  }
}

function estDejaVue(id) {
  return Boolean(id) && lireVues().includes(String(id));
}

function estChauffeurConnecte() {
  const user = getUtilisateur();
  const screen = getState().screen;
  if (!user || user.role !== 'chauffeur') return false;
  if (screen === SCREENS.LOGIN || screen === SCREENS.PASSWORD) return false;
  return true;
}

async function marquerLue(id) {
  if (!id || getApercu() !== null) return;
  try {
    const res = await apiRequest('notifications.read', { id });
    majBadgeCalendrier(Number(res?.count) || 0);
  } catch {
    // Sera réessayé au prochain chargement.
  }
}

async function marquerToutesLues() {
  majBadgeCalendrier(0);
  if (getApercu() !== null || !estEnLigne()) return;
  try {
    const res = await apiRequest('notifications.read', { all: true });
    majBadgeCalendrier(Number(res?.count) || 0);
  } catch {
    // Pastille déjà remise à zéro pour cette ouverture ; le serveur restera cohérent au prochain appel.
  }
}

function ouvrirNotification(notif) {
  void ouvrirDateCalendrier(notif.date_tournee);
  void marquerLue(notif.id);
}

function environment() {
  return globalThis.document?.body?.dataset.env === 'prod' ? 'prod' : 'dev';
}

/**
 * V1.3.x — la notification « supprimée » concerne-t-elle la tournée de ce téléphone ?
 * Dans ce cas la file et le reste de l'application sont prévenus (retour accueil, message),
 * et la notification générique n'est pas affichée.
 */
function signalerTourneeSupprimee(notif) {
  if (notif?.type !== 'supprimee') return false;
  const locale = getState().liveTour ?? loadLiveTour(environment());
  const affectationId = String(notif.affectation_id ?? '');
  if (!locale || affectationId === '' || String(locale.affectationId ?? '') !== affectationId) return false;
  globalThis.dispatchEvent?.(new CustomEvent('pl-tournee-supprimee', {
    detail: { tourId: String(locale.id ?? ''), affectationId },
  }));
  return true;
}

function afficherNotification(notif) {
  if (!notif?.id || estDejaVue(notif.id)) return;
  enregistrerVue(notif.id);
  showIsland({
    icon: notif.type === 'supprimee' ? 'warning' : 'calendar',
    tone: notif.type === 'supprimee' ? 'error' : 'info',
    title: notif.message,
    detail: 'Touchez pour ouvrir le calendrier',
    duration: 5500,
    onTap: () => ouvrirNotification(notif),
    action: {
      label: 'Ouvrir',
      onClick: () => ouvrirNotification(notif),
    },
  });
}

/** Récupère les notifications non lues du chauffeur et met à jour la pastille du Dock. */
export async function verifierNotifications({ silencieuse = false } = {}) {
  if (enCours || !estChauffeurConnecte() || !estEnLigne()) return;
  if (globalThis.document?.visibilityState !== 'visible') return;
  enCours = true;
  try {
    const data = await apiRequest('notifications.unread', {});
    const liste = Array.isArray(data?.notifications) ? data.notifications : [];
    const count = Number.isFinite(Number(data?.count)) ? Number(data.count) : liste.length;
    majBadgeCalendrier(count);
    if (!silencieuse) {
      for (const notif of liste) {
        // V1.3.x : tournée supprimée au bureau pendant qu'elle est ouverte sur ce téléphone.
        if (!estDejaVue(notif.id) && signalerTourneeSupprimee(notif)) {
          enregistrerVue(notif.id);
          continue;
        }
        afficherNotification(notif);
      }
    }
  } catch {
    // Réseau ou session indisponible : la vérification reprendra au prochain cycle.
  } finally {
    enCours = false;
  }
}

function surVisibilite() {
  if (document.visibilityState !== 'visible') return;
  if (estChauffeurConnecte()) void verifierNotifications();
}

/** Active ou arrête le suivi des notifications selon l'état de connexion du chauffeur. */
export function synchroniserNotificationsChauffeur() {
  const doitEtreActif = estChauffeurConnecte();
  const ecran = getState().screen;
  if (doitEtreActif && !actif) {
    actif = true;
    dernierEcran = ecran;
    if (!ecouteur) {
      ecouteur = true;
      document.addEventListener('visibilitychange', surVisibilite);
    }
    if (!timer) {
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible' && estChauffeurConnecte()) {
          void verifierNotifications();
        }
      }, POLL_MS);
    }
    if (ecran === SCREENS.HISTORY) {
      void marquerToutesLues();
    } else {
      void verifierNotifications();
    }
  } else if (doitEtreActif && actif) {
    if (ecran === SCREENS.HISTORY && dernierEcran !== SCREENS.HISTORY) {
      void marquerToutesLues();
    }
    dernierEcran = ecran;
  } else if (!doitEtreActif && actif) {
    actif = false;
    dernierEcran = null;
    if (timer) {
      window.clearInterval(timer);
      timer = 0;
    }
    majBadgeCalendrier(0);
  }
}
