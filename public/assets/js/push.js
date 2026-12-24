// Gestion client des notifications Web Push (VAPID).
// Sur iPhone : permission demandée uniquement en mode appli installée et suite à un appui utilisateur.

import { apiRequest } from './api.js';
import { getApercu, getUtilisateur } from './auth.js';
import { enregistrerVue } from './notifications.js';
import { loadSettings } from './storage.js';
import { SCREENS, getState, setState } from './state.js';
import { show } from './ui/island.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { dateLocaleIso } from './ui/format.js';

const CLE_INVITE_FAITE = 'pl-push-invite-done';
const CLE_INVITE_REPORTEE = 'pl-push-invite-later';
const CLE_DERNIERE_SYNCHRO = 'pl-push-last-sync';
const DELAI_REPORTE_MS = 7 * 24 * 3600 * 1000;
const DELAI_SYNCHRO_MS = 24 * 3600 * 1000;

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

function octetsDepuisBuffer(val) {
  if (!val) return null;
  if (val instanceof Uint8Array) return val;
  if (ArrayBuffer.isView(val)) return new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
  if (val instanceof ArrayBuffer) return new Uint8Array(val);
  return null;
}

function clesApplicationEgales(sub, clePubliqueAttendue) {
  const existante = octetsDepuisBuffer(sub?.options?.applicationServerKey);
  if (!existante || existante.length === 0) return false;
  const attendue = urlBase64ToUint8Array(clePubliqueAttendue);
  if (existante.length !== attendue.length) return false;
  for (let i = 0; i < existante.length; i += 1) {
    if (existante[i] !== attendue[i]) return false;
  }
  return true;
}

async function renouvelerAbonnementPush(reg, subExistant, clePublique) {
  if (subExistant) {
    if (getUtilisateur() && getApercu() === null && subExistant.endpoint) {
      await apiRequest('push.desabonner', { endpoint: subExistant.endpoint }).catch(() => {});
    }
    await subExistant.unsubscribe().catch(() => {});
  }
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(clePublique),
  });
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
    if (!sub || !clesApplicationEgales(sub, cle.publicKey)) {
      sub = await renouvelerAbonnementPush(reg, sub, cle.publicKey);
    }
    const json = sub.toJSON();
    const prefEchecs = echecs !== null ? Boolean(echecs) : (loadSettings(environment()).notifEchecs !== false);
    await apiRequest('push.abonner', {
      endpoint: json.endpoint,
      keys: json.keys ?? {},
      appareil: nomAppareil(),
      echecs: prefEchecs,
    });
    memoriserDerniereSynchro(getUtilisateur()?.id, json.endpoint, prefEchecs);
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
    effacerDerniereSynchro();
    show({ icon: 'info', title: 'Notifications désactivées', duration: 3000 });
  } catch {
    // Silencieux si déjà révoqué.
  }
}

function lireDerniereSynchro() {
  try {
    const raw = globalThis.localStorage?.getItem(CLE_DERNIERE_SYNCHRO);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function memoriserDerniereSynchro(userId, endpoint, echecs) {
  try {
    globalThis.localStorage?.setItem(CLE_DERNIERE_SYNCHRO, JSON.stringify({
      ts: Date.now(),
      userId: String(userId ?? ''),
      endpoint: String(endpoint ?? ''),
      echecs: Boolean(echecs),
    }));
  } catch {
    // stockage indisponible
  }
}

function effacerDerniereSynchro() {
  try {
    globalThis.localStorage?.removeItem(CLE_DERNIERE_SYNCHRO);
  } catch {
    // noop
  }
}

/**
 * Synchronise l'abonnement existant au démarrage et à la connexion si la permission est déjà accordée.
 * Recrée l'abonnement s'il a disparu et renvoie à `push.abonner` (au plus 1 fois/jour si inchangé).
 */
export async function synchroniserAbonnementPush({ echecs = null, forcer = false } = {}) {
  const user = getUtilisateur();
  if (!pushDisponible() || !user || getApercu() !== null) return { synced: false };
  if (globalThis.Notification?.permission !== 'granted') return { synced: false };
  const cle = await lireCleServeur();
  if (!cle?.enabled || !cle?.publicKey) return { synced: false };

  try {
    const reg = await globalThis.navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    let recree = false;
    if (!sub || !clesApplicationEgales(sub, cle.publicKey)) {
      sub = await renouvelerAbonnementPush(reg, sub, cle.publicKey);
      recree = true;
    }
    const json = sub.toJSON();
    const prefEchecs = echecs !== null ? Boolean(echecs) : (loadSettings(environment()).notifEchecs !== false);

    if (!forcer && !recree) {
      const prec = lireDerniereSynchro();
      if (prec
        && prec.userId === String(user.id ?? '')
        && prec.endpoint === String(json.endpoint ?? '')
        && prec.echecs === prefEchecs
        && (Date.now() - Number(prec.ts || 0)) < DELAI_SYNCHRO_MS) {
        return { synced: false, skipped: true };
      }
    }

    await apiRequest('push.abonner', {
      endpoint: json.endpoint,
      keys: json.keys ?? {},
      appareil: nomAppareil(),
      echecs: prefEchecs,
    });
    memoriserDerniereSynchro(user.id, json.endpoint, prefEchecs);
    return { synced: true, recreated: recree };
  } catch {
    // Reprise silencieuse au prochain lancement.
    return { synced: false };
  }
}

function fournisseurPourDomaine(domaine) {
  const d = String(domaine || '').toLowerCase();
  if (d.includes('apple.com')) return 'Apple';
  if (d.includes('googleapis.com')) return 'Google';
  if (d.includes('mozilla.com')) return 'Mozilla';
  if (d.includes('windows.com')) return 'Microsoft';
  return d || 'le service push';
}

function extraireRaisonRefus(body) {
  const texte = String(body || '').trim();
  if (texte === '') return '';
  try {
    const parsed = JSON.parse(texte);
    if (parsed && typeof parsed.reason === 'string' && parsed.reason.trim() !== '') {
      return parsed.reason.trim();
    }
  } catch {
    // texte brut
  }
  return texte.slice(0, 140);
}

function formaterResultatTest(res, { renouvele = false } = {}) {
  const appareils = Number(res?.appareils ?? 0);
  if (appareils === 0) {
    return {
      ok: false,
      message: 'Aucun appareil abonné. Activez les notifications ci-dessus.',
      brut: res,
    };
  }
  const resultats = Array.isArray(res?.resultats) ? res.resultats : [];
  const nbOk = resultats.filter((r) => Number(r.status) >= 200 && Number(r.status) < 300).length;
  if (nbOk === resultats.length && nbOk > 0) {
    const base = `Notification envoyée à ${nbOk} appareil${nbOk > 1 ? 's' : ''}`;
    return {
      ok: true,
      message: renouvele ? `Abonnement renouvelé. ${base}` : base,
      brut: res,
    };
  }
  const echec = resultats.find((r) => Number(r.status) < 200 || Number(r.status) >= 300) ?? resultats[0];
  const fournisseur = fournisseurPourDomaine(echec?.domaine);
  const raison = extraireRaisonRefus(echec?.body) || `HTTP ${Number(echec?.status ?? 0)}`;
  return {
    ok: false,
    message: `Refusée par ${fournisseur} : ${raison}`,
    brut: res,
  };
}

/**
 * Envoie une notification de test à l'utilisateur courant et formate le résultat lisiblement.
 * En cas de refus 403/404/410, renouvelle automatiquement l'abonnement de ce téléphone et relance une fois.
 * @returns {Promise<{ ok: boolean, message: string, brut?: object }>}
 */
export async function testerNotificationPush() {
  const res = await apiRequest('push.test', {});
  const resultats = Array.isArray(res?.resultats) ? res.resultats : [];
  const doitRenouveler = resultats.some((r) => [403, 404, 410].includes(Number(r.status)));

  if (doitRenouveler && pushDisponible() && globalThis.Notification?.permission === 'granted' && getApercu() === null) {
    const cle = await lireCleServeur();
    if (cle?.enabled && cle?.publicKey) {
      try {
        const reg = await globalThis.navigator.serviceWorker.ready;
        const ancienSub = await reg.pushManager.getSubscription();
        const nouveauSub = await renouvelerAbonnementPush(reg, ancienSub, cle.publicKey);
        const json = nouveauSub.toJSON();
        const prefEchecs = loadSettings(environment()).notifEchecs !== false;
        await apiRequest('push.abonner', {
          endpoint: json.endpoint,
          keys: json.keys ?? {},
          appareil: nomAppareil(),
          echecs: prefEchecs,
        });
        memoriserDerniereSynchro(getUtilisateur()?.id, json.endpoint, prefEchecs);
        const res2 = await apiRequest('push.test', {});
        return formaterResultatTest(res2, { renouvele: true });
      } catch {
        // Repli sur l'erreur initiale si le renouvellement échoue.
      }
    }
  }

  return formaterResultatTest(res);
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
    await ouvrirDateCalendrier(date || dateLocaleIso());
  } else if (ecran === 'signalements') {
    if (['admin', 'dispatcher'].includes(getUtilisateur()?.role)) {
      const { ouvrirSignalements } = await import('./screens/colis.js');
      ouvrirSignalements();
    }
  } else if (ecran === 'endirect') {
    const user = getUtilisateur();
    if (user && ['admin', 'dispatcher'].includes(user.role)) {
      setState({ screen: SCREENS.EN_DIRECT });
    }
  }
}

/** Carte d'invitation unique après connexion en appli installée si permission encore `default`. */
export async function proposerNotificationsSiPertinent() {
  if (propositionEnCours) return;
  const user = getUtilisateur();
  if (!user || getApercu() !== null) return;
  if (!['chauffeur', 'preparateur'].includes(user.role) && !estApplicationInstallee()) return;
  if (!pushDisponible()) return;
  if (globalThis.Notification?.permission !== 'default') return;

  try {
    // Si la permission est encore `default`, on ne bloque pas sur CLE_INVITE_FAITE
    // (cas d'une mise à jour depuis < v118) ; seul le report de 7 jours reste respecté.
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
    if (ecran === 'calendrier' || ecran === 'endirect' || ecran === 'signalements') {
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
