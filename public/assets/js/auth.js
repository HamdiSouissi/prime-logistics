// V1.2 M4a — Session applicative (connexion, CSRF, expiration).
//
// Séance de session unique : tout vit en mémoire de module, rien n'est
// écrit dans localStorage, sessionStorage ni IndexedDB. Le mot de passe
// temporaire tapé à la connexion (doitChangerMdp) reste en mémoire jusqu'au
// changement effectif : un rechargement de page l'oublie, et l'écran
// « Connexion » est affiché à la place (décision notée au journal).
//
// Connexion avec api.js sans dépendance circulaire : ce module enregistre
// le rappel d'expiration via onSessionExpired() de api.js ; api.js ne
// connaît pas auth.js, il appelle seulement le rappel sur HTTP 401.

import { AUCUN_COMPTE, nomBaseCompte, rattacherStockage, STORAGE_PREFIX } from './storage.js';
import { apiRequest, invaliderCacheApi, onSessionExpired, setCsrfToken } from './api.js';
// Perf : planning-actions.js (bureau) n'est plus importé ici ; il écoute cet évènement s'il est chargé.
const viderCachePlanning = () => window.dispatchEvent(new Event('pl:vider-cache-planning'));
import { getState, setState, SCREENS } from './state.js';
import { loadSettings, saveSettings } from './storage.js';
import { proposerNotificationsSiPertinent, synchroniserAbonnementPush } from './push.js';
import { viderIle } from './ui/ile-bureau.js';

let utilisateur = null;
let entreprise = null;
let motDePasseTemporaire = null;
// Écran affiché avant la bascule vers Connexion / Choisir son mot de passe :
// restauré après une connexion réussie, sans rien toucher à l'état local.
let ecranPrecedent = null;
// Garde-fou anti-boucle : auth.me terminé, une expiration ne bascule qu'une fois.
let demarre = false;
let modeCompte = false;
// V1.3.1 « Voir en tant que » : { par, compte } quand la session affiche un autre compte.
let apercu = null;
// V1.4 : configuration livraison en mémoire (activite, protocoles, motifs_bl, photos_conservation_j).
let configLivraison = null;

/** Rappel d'api.js : une réponse 401 UNAUTHENTICATED en cours d'utilisation. */
function sessionExpiree() {
  // Pendant le démarrage (auth.me d'initialisation), la bascule est faite
  // après le loader par applyAuthOutcome : rien à faire ici.
  if (!demarre) return;
  const screen = getState().screen;
  // Une seule bascule : déjà sur Connexion ou Choisir son mot de passe.
  if (screen === SCREENS.LOGIN || screen === SCREENS.PASSWORD) return;
  ecranPrecedent = screen;
  utilisateur = null;
  entreprise = null;
  void import('./livraison/envoi.js').then((m) => m.arreterEnvoiLivraison());
  setCsrfToken(null);
  invaliderCacheApi();
  viderCachePlanning();
  // Aucun état local touché : stops, dépôt, tournée en cours, réglages
  // restent en mémoire et dans les stockages ; l'écran revient après reconnexion.
  setState({ screen: SCREENS.LOGIN });
}

function authEnv() {
  return globalThis.document?.body?.dataset?.env === 'prod' ? 'prod' : 'dev';
}

/**
 * Synchronise le domicile entre le compte serveur et les réglages locaux.
 * Protège un téléphone partagé grâce à `homeOwnerId`, adopte un domicile
 * d'avant cette version (`homeOwnerId` null) et préserve une modification
 * locale encore en attente dans la file hors ligne.
 */
export async function synchroniserDomicileSession(serverDomicile, userId, { estApercu = false } = {}) {
  if (estApercu || typeof userId !== 'string' || userId === '') return;
  const { aEvenementEnAttente, enregistrerEvenement } = await import('./sync-queue.js');
  if (await aEvenementEnAttente('compte_domicile')) return;

  const env = authEnv();
  let local = loadSettings(env);
  let next = null;

  // Domicile enregistré avant la mise à jour (sans homeOwnerId) : adopté pour le compte connecté.
  if (local.home && (local.homeOwnerId === null || local.homeOwnerId === undefined || local.homeOwnerId === '')) {
    next = saveSettings(env, { homeOwnerId: userId });
    local = next;
  }

  if (serverDomicile && Number.isFinite(Number(serverDomicile.lat)) && Number.isFinite(Number(serverDomicile.lng))) {
    next = saveSettings(env, {
      home: {
        label: String(serverDomicile.label ?? 'Domicile').slice(0, 200),
        lat: Number(serverDomicile.lat),
        lng: Number(serverDomicile.lng),
      },
      homeOwnerId: userId,
    });
  } else if (local.home && local.homeOwnerId === userId) {
    // Migration douce d'un domicile déjà enregistré localement pour cet utilisateur.
    void apiRequest('compte.domicile', local.home).catch(() => {
      void enregistrerEvenement({ type: 'compte_domicile', tourId: 'compte', data: local.home });
    });
  } else if (local.home && local.homeOwnerId && local.homeOwnerId !== userId) {
    // Téléphone partagé : le domicile local appartient à un autre compte.
    next = saveSettings(env, { home: null, homeOwnerId: null });
  }
  if (next && getState().settings) {
    setState({ settings: next });
  }
}

/**
 * Appelé dans la chaîne de démarrage d'app.js avant boot(stored).
 * Renvoie une promesse de résultat : « sansCompte », « session »,
 * « unauthenticated » (401) ou « network » (échec réseau d'auth.me).
 */
export function initAuth() {
  onSessionExpired(sessionExpiree);
  return apiRequest('auth.me')
    .then(async (data) => {
      if (data?.sansCompte === true) {
        // Mode V1.1 sans compte : aucun écran de connexion, comportement inchangé.
        modeCompte = false;
        return { outcome: 'sansCompte' };
      }
      modeCompte = true;
      utilisateur = data?.utilisateur ?? null;
      entreprise = data?.entreprise ?? null;
      apercu = data?.apercu && typeof data.apercu === 'object' ? data.apercu : null;
      setCsrfToken(typeof data?.csrf === 'string' ? data.csrf : null);
      // V1.7 : un autre compte sur ce téléphone repart de ses propres données locales.
      if (utilisateur?.id && apercu === null && rattacherStockage(utilisateur.id)) {
        globalThis.location.reload();
        // Rien d'autre ne doit s'exécuter : la page repart avec les données de ce compte.
        return new Promise(() => {});
      }
      if (utilisateur?.id) {
        await synchroniserDomicileSession(data?.domicile ?? null, utilisateur.id, { estApercu: apercu !== null });
      }
      return { outcome: 'session', utilisateur, entreprise };
    })
    .catch((error) => {
      modeCompte = true;
      if (error?.code === 'UNAUTHENTICATED' || error?.status === 401) {
        return { outcome: 'unauthenticated' };
      }
      // Échec réseau : même traitement que 401, écran Connexion après le loader.
      return { outcome: 'network' };
    })
    .then((result) => {
      demarre = true;
      // Mémorise « connecté » pour choisir le loader au prochain lancement (complet seulement si déconnecté).
      try {
        if (result.outcome === 'session') localStorage.setItem('pl-session-active', '1');
        else if (result.outcome === 'unauthenticated') localStorage.removeItem('pl-session-active');
      } catch { /* stockage indisponible */ }
      return result;
    });
}

export function estModeCompte() {
  return modeCompte;
}

/** V1.3.1 : aperçu « Voir en tant que » en cours ({ par, compte }) ou null. */
export function getApercu() {
  return apercu;
}

/** Profil courant (ou null en mode sans compte / déconnecté). */
export function getUtilisateur() {
  return utilisateur;
}

export function getEntreprise() {
  return entreprise;
}

export function getConfigLivraison() {
  return configLivraison;
}

export function setConfigLivraison(cfg) {
  configLivraison = cfg && typeof cfg === 'object' ? cfg : null;
  window.dispatchEvent(new CustomEvent('pl:livraison-config', { detail: configLivraison }));
}

/** Codes des protocoles suivis, pour repérer un déroulé différent. */
const codesProtocoles = (cfg) => ['chargement', 'magasin', 'boutique']
  .map((cle) => cfg?.protocoles?.[cle]?.definition?.code ?? '').join('|');

export async function chargerConfigLivraison({ proposerSiAdmin = false } = {}) {
  try {
    let cfg = await apiRequest('livraison.config', {});
    // V1.7 : un changement de forfait ne modifie jamais le protocole d'une tournée commencée.
    if (getState().liveTour?.status === 'in_progress') {
      const figee = configLivraison
        ?? await import('./livraison/stockage.js').then((m) => m.lireConfig()).catch(() => null);
      if (figee && codesProtocoles(figee) !== codesProtocoles(cfg)) cfg = figee;
    }
    setConfigLivraison(cfg);
    void import('./livraison/stockage.js').then((m) => m.sauverConfig(cfg)).catch(() => {});
    if (
      proposerSiAdmin
      && utilisateur?.role === 'admin'
      && !apercu
      && cfg?.activite === null
    ) {
      let dejaPropose = false;
      try {
        dejaPropose = window.sessionStorage?.getItem('pl.activite.propose') === '1';
        if (!dejaPropose) window.sessionStorage?.setItem('pl.activite.propose', '1');
      } catch {
        // sessionStorage indisponible
      }
      if (!dejaPropose && [SCREENS.HOME, SCREENS.TOURTYPES].includes(getState().screen)) {
        setState({ screen: SCREENS.ACTIVITE });
      }
    }
    return cfg;
  } catch {
    if (!configLivraison) {
      const enCache = await import('./livraison/stockage.js').then((m) => m.lireConfig()).catch(() => null);
      if (enCache) setConfigLivraison(enCache);
    }
    return configLivraison;
  }
}

/**
 * V1.2 M4d — Mise à jour locale des réglages d'entreprise (durées d'arrêt
 * modifiées par l'encadrement) : l'objet en mémoire reflète immédiatement
 * l'enregistrement serveur ; il repart de auth.me au prochain démarrage.
 */
export function majEntrepriseReglages(patch) {
  if (!entreprise) return;
  entreprise = { ...entreprise, reglages: { ...(entreprise.reglages ?? {}), ...patch } };
}

/**
 * Après auth.login 200 : mémorise la session et le jeton CSRF ; garde le
 * mot de passe temporaire UNIQUEMENT en mémoire si un changement est exigé,
 * puis bascule vers « Choisir son mot de passe » ou rouvre l'application
 * exactement là où elle était (tournée en cours, arrêts saisis, etc.).
 */
let persistDemande = false;

/** Demande la persistance du stockage une fois après connexion d'un chauffeur (silencieux si refusé). */
export function demanderStockagePersistant() {
  if (persistDemande) return;
  if (utilisateur?.role !== 'chauffeur' || apercu !== null) return;
  persistDemande = true;
  try {
    void navigator.storage?.persist?.().catch(() => {});
  } catch {}
}

export function apresConnexion(data, motDePasseSaisi) {
  try { localStorage.setItem('pl-session-active', '1'); } catch { /* stockage indisponible */ }
  utilisateur = data?.utilisateur ?? null;
  entreprise = data?.entreprise ?? null;
  setCsrfToken(typeof data?.csrf === 'string' ? data.csrf : null);
  if (utilisateur?.id && rattacherStockage(utilisateur.id)) {
    globalThis.location.reload();
    return 'app';
  }
  if (utilisateur?.id) {
    void synchroniserDomicileSession(data?.domicile ?? null, utilisateur.id, { estApercu: false });
  }
  if (utilisateur?.doitChangerMdp) {
    motDePasseTemporaire = typeof motDePasseSaisi === 'string' ? motDePasseSaisi : null;
    if (ecranPrecedent === null && getState().screen === SCREENS.LOGIN) {
      ecranPrecedent = ecranAccueil();
    }
    setState({ screen: SCREENS.PASSWORD });
    return 'password';
  }
  motDePasseTemporaire = null;
  revenirALApplication();
  if (utilisateur !== null && ['admin', 'dispatcher'].includes(utilisateur.role)) {
    void import('./liquid-glass.js').then((m) => m.rafraichirCompteursDock());
  }
  demanderStockagePersistant();
  void chargerConfigLivraison({ proposerSiAdmin: true });
  void import('./livraison/produits.js').then((m) => m.demarrerSynchroCatalogue());
  void synchroniserAbonnementPush();
  void proposerNotificationsSiPertinent();
  return 'app';
}

/** Après auth.password 200 : le changement est fait, l'app s'affiche normalement. */
export function apresChangementMdp() {
  motDePasseTemporaire = null;
  if (utilisateur) utilisateur.doitChangerMdp = false;
  revenirALApplication();
  if (utilisateur !== null && ['admin', 'dispatcher'].includes(utilisateur.role)) {
    void import('./liquid-glass.js').then((m) => m.rafraichirCompteursDock());
  }
  demanderStockagePersistant();
  void chargerConfigLivraison({ proposerSiAdmin: true });
  void import('./livraison/produits.js').then((m) => m.demarrerSynchroCatalogue());
  void synchroniserAbonnementPush();
  void proposerNotificationsSiPertinent();
}

/** Mot de passe temporaire de la séance (jamais persisté), ou null. */
export function getMotDePasseTemporaire() {
  return motDePasseTemporaire;
}

/**
 * V1.2 M4d — Après auth.logout 200 : la séance est terminée côté serveur ;
 * l'état local (arrêts, tournée en cours, réglages) reste sur ce téléphone,
 * l'écran « Connexion » s'affiche.
 */
export function apresDeconnexion() {
  try { localStorage.removeItem('pl-session-active'); } catch { /* stockage indisponible */ }
  utilisateur = null;
  entreprise = null;
  motDePasseTemporaire = null;
  ecranPrecedent = null;
  apercu = null; // Audit SEC-06 : aucun aperçu « Voir en tant que » ne survit à la déconnexion.
  configLivraison = null;
  void import('./livraison/produits.js').then((m) => m.arreterSynchroCatalogue());
  void import('./livraison/envoi.js').then((m) => m.arreterEnvoiLivraison());
  void import('./screens/preparation.js').then((m) => m.reinitialiserPreparation());
  setCsrfToken(null);
  invaliderCacheApi();
  viderCachePlanning();
  for (const node of document.querySelectorAll('.lg-alert-backdrop, .lg-panel-backdrop')) {
    node.remove();
  }
  viderIle();
  setState({ screen: SCREENS.LOGIN });
}

// Audit SEC-06 — données personnelles retirées du navigateur à la déconnexion
// (téléphone ou poste partagé) : domicile, réglages, tournées, carnet de lieux,
// historique, file d'envoi et cache hors ligne. Restent seulement des
// préférences sans donnée personnelle (position des fenêtres, invitation
// d'installation de la PWA).
const BASES_PERSONNELLES = ['prime-sync', 'prime-logistics-history', 'prime-logistics-places', 'prime-livraison'];
const CLES_CONSERVEES = [
  'prime-logistics-v0:install-later',
  'prime-logistics-v0:installed',
  'prime-logistics-v0:reload-notice',
];

/** Vide toutes les tables d'une base IndexedDB existante, sans la créer si elle manque. */
function viderBase(nom) {
  return new Promise((resolve) => {
    let requete;
    try {
      requete = globalThis.indexedDB?.open(nom);
    } catch {
      resolve();
      return;
    }
    if (!requete) {
      resolve();
      return;
    }
    requete.onupgradeneeded = () => {
      // La base n'existait pas : on annule pour ne rien créer.
      try { requete.transaction?.abort(); } catch { /* déjà annulée */ }
    };
    requete.onerror = () => resolve();
    requete.onblocked = () => resolve();
    requete.onsuccess = () => {
      const db = requete.result;
      const tables = Array.from(db.objectStoreNames);
      if (tables.length === 0) {
        db.close();
        resolve();
        return;
      }
      try {
        const tx = db.transaction(tables, 'readwrite');
        tables.forEach((table) => tx.objectStore(table).clear());
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); resolve(); };
      } catch {
        db.close();
        resolve();
      }
    };
  });
}

/**
 * Retire du navigateur les données métier et personnelles du compte qui se déconnecte
 * (localStorage + IndexedDB). Ce qui appartient aux autres comptes du téléphone reste.
 */
export async function purgerDonneesLocales() {
  let compte = null;
  try { compte = localStorage.getItem(`${STORAGE_PREFIX}:compte`); } catch { /* stockage indisponible */ }
  const bases = BASES_PERSONNELLES.map((nom) => nomBaseCompte(nom));
  // Clés mises de côté pour un autre compte : `…:dev:<id>`, `…:live-tour:prod:<id>`…
  const miseDeCote = new RegExp(`^${STORAGE_PREFIX}:(?:(?:live-tour|settings):)?(?:dev|prod):(.+)$`);
  const aGarder = [...CLES_CONSERVEES, `${STORAGE_PREFIX}:compte-historique`];
  try {
    const cles = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const cle = localStorage.key(i);
      if (typeof cle !== 'string') continue;
      const metier = cle.startsWith('prime-logistics') || cle.startsWith('pl-');
      const autre = miseDeCote.exec(cle)?.[1];
      if (metier && !aGarder.includes(cle) && (!autre || autre === compte)) cles.push(cle);
    }
    cles.forEach((cle) => localStorage.removeItem(cle));
    if (compte) localStorage.setItem(`${STORAGE_PREFIX}:compte`, AUCUN_COMPTE);
  } catch { /* stockage indisponible */ }
  try { sessionStorage.clear(); } catch { /* stockage indisponible */ }
  await Promise.all(bases.map((nom) => viderBase(nom)));
}

/** V1.4 : l'encadrement (admin, dispatcher) atterrit sur l'onglet Tournées (tracés de chaque tournée). */
function ecranAccueil() {
  if (utilisateur?.role === 'preparateur') return SCREENS.PREPARATION;
  return utilisateur !== null && ['admin', 'dispatcher'].includes(utilisateur.role) ? SCREENS.TOURTYPES : SCREENS.HOME;
}

/** Rouvre l'application sur l'écran d'avant la bascule (accueil par défaut). */
function revenirALApplication() {
  const cible = ecranPrecedent !== null && ecranPrecedent !== SCREENS.LOGIN && ecranPrecedent !== SCREENS.PASSWORD
    ? ecranPrecedent
    : ecranAccueil();
  ecranPrecedent = null;
  setState({ screen: cible });
}

/**
 * Bascule d'affichage après le loader, selon le résultat de initAuth().
 * Ne fait rien en mode sans compte : le boot V1.1 se déroule tel quel.
 */
export function applyAuthOutcome(outcome) {
  if (!outcome || outcome.outcome === 'sansCompte' || outcome.outcome === 'session') {
    // Session valide : si doitChangerMdp (rechargement) mais que le mot de
    // passe temporaire de la séance est inconnu, c'est « Connexion » qui est
    // affiché plutôt que « Choisir son mot de passe » (décision notée).
    if (outcome.outcome === 'session' && utilisateur?.doitChangerMdp) {
      if (motDePasseTemporaire === null) {
        ecranPrecedent = null;
        setState({ screen: SCREENS.LOGIN });
      } else {
        ecranPrecedent = getState().screen;
        setState({ screen: SCREENS.PASSWORD });
      }
    } else if (outcome.outcome === 'session' && getState().screen === SCREENS.HOME
      && utilisateur !== null && utilisateur.role !== 'chauffeur') {
      // V1.4 : au démarrage, l'encadrement démarre sur l'onglet Tournées et le préparateur sur Préparation.
      setState({ screen: utilisateur.role === 'preparateur' ? SCREENS.PREPARATION : SCREENS.TOURTYPES });
    }
    if (outcome.outcome === 'session' && !utilisateur?.doitChangerMdp
      && utilisateur !== null && ['admin', 'dispatcher'].includes(utilisateur.role)) {
      void import('./liquid-glass.js').then((m) => m.rafraichirCompteursDock());
    }
    return;
  }
  // 401 ou échec réseau d'auth.me : Connexion, sans bandeau d'erreur
  // tant que l'utilisateur n'a rien envoyé. Si une connexion a eu lieu pendant le chargeur, la garder.
  if (utilisateur !== null) return;
  ecranPrecedent = null;
  utilisateur = null;
  entreprise = null;
  setCsrfToken(null);
  invaliderCacheApi();
  viderCachePlanning();
  setState({ screen: SCREENS.LOGIN });
}
