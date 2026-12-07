// Gestion client des notifications Web Push (VAPID).
// Sur iPhone : permission demandée uniquement en mode appli installée et suite à un appui utilisateur.

import { apiRequest } from './api.js';
import { getApercu, getUtilisateur } from './auth.js';
import { enregistrerVue } from './notifications.js';
import { loadSettings } from './storage.js';
import { SCREENS, getState, setState } from './state.js';
import { show } from './ui/island.js';
import { ouvrirAlerte } from './ui/lg-alert.js';

const CLE_INVITE_FAITE = 'pl-push-invite-done';
const CLE_INVITE_REPORTEE = 'pl-push-invite-later';
const DELAI_REPORTE_MS = 7 * 24 * 3600 * 1000;

let initialise = false;
let propositionEnCours = false;
let serveurPushActif = null;

function environment() {
  return globalThis.document?.body?.dataset?.env === 'prod' ? 'prod' : 'dev';
}

export function estAppareilIos() {
  const ua = globalThis.navigator?.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua)
    || (globalThis.navigator?.platform === 'MacIntel' && (globalThis.navigator?.maxTouchPoints ?? 0) > 1);
}

export function estApplicationInstallee() {
  return globalThis.navigator?.standalone === true
    || globalThis.window?.matchMedia?.('(display-mode: standalone)').matches === true;
}

export function estIosNonInstalle() {
  return estAppareilIos() && !estApplicationInstallee();
}

export function pushDisponible() {
  if (typeof globalThis.navigator === 'undefined' || typeof globalThis.window === 'undefined') return false;
  if (!('serviceWorker' in globalThis.navigator) || !('PushManager' in globalThis.window) || !('Notification' in globalThis.window)) {
    return false;
  }
  if (estAppareilIos() && !estApplicationInstallee()) return false;
  return true;
}

function nomAppareil() {
  const ua = globalThis.navigator?.userAgent || '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  return 'Navigateur';
}

function urlBase64ToUint8Array(base64String) {
  const pad = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = globalThis.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

async function lireCleServeur() {
  try {
    const res = await apiRequest('push.cle', {});
    serveurPushActif = Boolean(res?.enabled && res?.publicKey);
    return res;
  } catch {
    return { enabled: false, publicKey: null };
  }
}

export async function etatPush() {
  const iosNonInstalle = estIosNonInstalle();
  const disponible = pushDisponible();
  const permission = typeof globalThis.Notification !== 'undefined' ? globalThis.Notification.permission : 'denied';
  let abonne = false;
  if (disponible && permission === 'granted') {
    try {
      const reg = await globalThis.navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      abonne = Boolean(sub);
    } catch {
      abonne = false;
    }
  }
  if (serveurPushActif === null && getUtilisateur() !== null) {
    await lireCleServeur();
  }
  return {
    disponible,
    iosNonInstalle,
    permission,
    abonne,
    enabled: Boolean(serveurPushActif),
  };
}

export async function endpointPushActuel() {
  if (!pushDisponible()) return null;
  try {
    const reg = await globalThis.navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub?.endpoint ?? null;
  } catch {
    return null;
  }
}

/**
 * Demande la permission (sur clic bouton uniquement) et enregistre l'abonnement côté serveur.
 */
export async function activerNotifications({ echecs = null } = {}) {
  if (!pushDisponible() || !getUtilisateur() || getApercu() !== null) {
    return { ok: false, reason: 'unavailable' };
  }
  const perm = await globalThis.Notification.requestPermission();
  if (perm !== 'granted') {
    show({
      icon: 'warning',
      title: 'Notifications refusées',
      detail: 'Activez-les dans Réglages › Notifications › Prime Logistics',
      duration: 6000,
    });
    return { ok: false, reason: 'denied' };
  }

  const cle = await lireCleServeur();
  if (!cle?.enabled || !cle?.publicKey) {
    show({ icon: 'info', title: 'Notifications push non activées sur le serveur', duration: 4000 });
    return { ok: false, reason: 'disabled' };
  }

  try {
    const reg = await globalThis.navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cle.publicKey),
      });
    }
    const json = sub.toJSON();
    const prefEchecs = echecs !== null ? Boolean(echecs) : (loadSettings(environment()).notifEchecs !== false);
    await apiRequest('push.abonner', {
      endpoint: json.endpoint,
      keys: json.keys ?? {},
      appareil: nomAppareil(),
      echecs: prefEchecs,
    });
    try { globalThis.localStorage?.setItem(CLE_INVITE_FAITE, '1'); } catch { /* noop */ }
    show({ icon: 'check', title: 'Notifications activées', duration: 3000 });
    return { ok: true };
  } catch {
    show({ icon: 'warning', title: 'Activation des notifications impossible', duration: 4000 });
    return { ok: false, reason: 'error' };
  }
}

export async function desactiverNotifications() {
  if (!pushDisponible()) return;
  try {
    const reg = await globalThis.navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      if (getUtilisateur() && getApercu() === null) {
        await apiRequest('push.desabonner', { endpoint: sub.endpoint }).catch(() => {});
      }
      await sub.unsubscribe().catch(() => {});
    }
    show({ icon: 'info', title: 'Notifications désactivées', duration: 3000 });
  } catch {
    // Silencieux si déjà révoqué.
  }
}

/**
 * Synchronise l'abonnement existant au démarrage et à la connexion si la permission est déjà accordée
 * (couvre Safari sans événement pushsubscriptionchange et le changement de compte sur téléphone partagé).
 */
export async function synchroniserAbonnementPush({ echecs = null } = {}) {
  if (!pushDisponible() || !getUtilisateur() || getApercu() !== null) return;
  if (globalThis.Notification?.permission !== 'granted') return;
  const cle = await lireCleServeur();
  if (!cle?.enabled || !cle?.publicKey) return;

  try {
    const reg = await globalThis.navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cle.publicKey),
      });
    }
    const json = sub.toJSON();
    const prefEchecs = echecs !== null ? Boolean(echecs) : (loadSettings(environment()).notifEchecs !== false);
    await apiRequest('push.abonner', {
      endpoint: json.endpoint,
      keys: json.keys ?? {},
      appareil: nomAppareil(),
      echecs: prefEchecs,
    });
  } catch {
    // Reprise silencieuse au prochain lancement.
  }
}

/** Ouvre l'écran interne visé par une notification push (jamais d'URL externe). */
export async function ouvrirLienNotification(rawUrl, notifId = null) {
  if (notifId) enregistrerVue(String(notifId));
  if (!rawUrl || !globalThis.window?.location) return;
  let parsed;
  try {
    parsed = new URL(String(rawUrl), globalThis.window.location.origin);
  } catch {
    return;
  }
  if (parsed.origin !== globalThis.window.location.origin) return;

  const ecran = parsed.searchParams.get('ecran');
  const date = parsed.searchParams.get('date');
  if (ecran === 'calendrier') {
    const { ouvrirDateCalendrier } = await import('./screens/history.js');
    await ouvrirDateCalendrier(date || new Date().toISOString().slice(0, 10));
  } else if (ecran === 'endirect') {
    const user = getUtilisateur();
    if (user && user.role !== 'chauffeur') {
      setState({ screen: SCREENS.EN_DIRECT });
    }
  }
}

/** Carte d'invitation unique après connexion d'un chauffeur en appli installée. */
export async function proposerNotificationsSiPertinent() {
  if (propositionEnCours) return;
  const user = getUtilisateur();
  if (!user || user.role !== 'chauffeur' || getApercu() !== null) return;
  if (!pushDisponible()) return;
  if (globalThis.Notification?.permission !== 'default') return;

  try {
    if (globalThis.localStorage?.getItem(CLE_INVITE_FAITE) === '1') return;
    const report = Number(globalThis.localStorage?.getItem(CLE_INVITE_REPORTEE) || 0);
    if (report > 0 && Date.now() - report < DELAI_REPORTE_MS) return;
  } catch {
    // stockage indisponible
  }

  propositionEnCours = true;
  try {
    const cle = await lireCleServeur();
    if (!cle?.enabled || !cle?.publicKey) return;
    ouvrirAlerte({
      icone: 'bell',
      titre: 'Recevoir vos tournées en notification ?',
      message: 'Soyez prévenu dès qu’une tournée est planifiée ou modifiée, même application fermée.',
      boutons: [
        {
          libelle: 'Plus tard',
          role: 'cancel',
          onClick: () => {
            try { globalThis.localStorage?.setItem(CLE_INVITE_REPORTEE, String(Date.now())); } catch { /* noop */ }
          },
        },
        {
          libelle: 'Activer',
          role: 'default',
          onClick: () => {
            try { globalThis.localStorage?.setItem(CLE_INVITE_FAITE, '1'); } catch { /* noop */ }
            void activerNotifications();
          },
        },
      ],
    });
  } finally {
    propositionEnCours = false;
  }
}

export function initialiserPush() {
  if (initialise || typeof globalThis.window === 'undefined') return;
  initialise = true;

  if (globalThis.navigator?.serviceWorker) {
    globalThis.navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'pl-notif-open') {
        void ouvrirLienNotification(event.data.url, event.data.id ?? null);
      } else if (event.data?.type === 'pl-push-resubscribed' && event.data?.subscription) {
        const sub = event.data.subscription;
        if (getUtilisateur() && getApercu() === null && sub.endpoint) {
          void apiRequest('push.abonner', {
            endpoint: sub.endpoint,
            keys: sub.keys ?? {},
            appareil: nomAppareil(),
            echecs: loadSettings(environment()).notifEchecs !== false,
          }).catch(() => {});
        }
      }
    });
  }

  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (globalThis.document.visibilityState === 'visible') {
      void globalThis.navigator?.clearAppBadge?.().catch?.(() => {});
    }
  });
  void globalThis.navigator?.clearAppBadge?.().catch?.(() => {});

  try {
    const url = new URL(globalThis.window.location.href);
    const ecran = url.searchParams.get('ecran');
    if (ecran === 'calendrier' || ecran === 'endirect') {
      const cible = url.pathname + url.search;
      url.searchParams.delete('ecran');
      url.searchParams.delete('date');
      url.searchParams.delete('tournee');
      globalThis.history?.replaceState?.(null, '', url.pathname + (url.search || '') + (url.hash || ''));
      globalThis.setTimeout(() => { void ouvrirLienNotification(cible); }, 150);
    }
  } catch {
    // URL invalide ignorée.
  }
}
