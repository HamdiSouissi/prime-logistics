// Notifications in-app chauffeur : récupération au démarrage, retour au premier plan et toutes les 60 s.
import { apiRequest } from './api.js';
import { getApercu, getUtilisateur } from './auth.js';
import { show as showIsland } from './ui/island.js';
import { majBadgeCalendrier } from './chauffeur-lg.js';
import { ouvrirDateCalendrier } from './screens/history.js';
import { SCREENS, getState } from './state.js';

const POLL_MS = 60000;
let timer = 0;
let ecouteur = false;
let enCours = false;
let actif = false;
const dejaAffichees = new Set();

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

function ouvrirNotification(notif) {
  void ouvrirDateCalendrier(notif.date_tournee);
  void marquerLue(notif.id);
}

function afficherNotification(notif) {
  if (!notif?.id || dejaAffichees.has(notif.id)) return;
  dejaAffichees.add(notif.id);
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
  if (enCours || !estChauffeurConnecte() || globalThis.navigator?.onLine === false) return;
  enCours = true;
  try {
    const data = await apiRequest('notifications.unread', {});
    const liste = Array.isArray(data?.notifications) ? data.notifications : [];
    const count = Number.isFinite(Number(data?.count)) ? Number(data.count) : liste.length;
    majBadgeCalendrier(count);
    if (!silencieuse) {
      for (const notif of liste) {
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
  if (doitEtreActif && !actif) {
    actif = true;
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
    void verifierNotifications();
  } else if (!doitEtreActif && actif) {
    actif = false;
    if (timer) {
      window.clearInterval(timer);
      timer = 0;
    }
    dejaAffichees.clear();
    majBadgeCalendrier(0);
  }
}
