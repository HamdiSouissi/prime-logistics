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

import { apiRequest, onSessionExpired, setCsrfToken } from './api.js';
import { getState, setState, SCREENS } from './state.js';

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
  setCsrfToken(null);
  // Aucun état local touché : stops, dépôt, tournée en cours, réglages
  // restent en mémoire et dans les stockages ; l'écran revient après reconnexion.
  setState({ screen: SCREENS.LOGIN });
}

/**
 * Appelé dans la chaîne de démarrage d'app.js avant boot(stored).
 * Renvoie une promesse de résultat : « sansCompte », « session »,
 * « unauthenticated » (401) ou « network » (échec réseau d'auth.me).
 */
export function initAuth() {
  onSessionExpired(sessionExpiree);
  return apiRequest('auth.me')
    .then((data) => {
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
export function apresConnexion(data, motDePasseSaisi) {
  utilisateur = data?.utilisateur ?? null;
  entreprise = data?.entreprise ?? null;
  setCsrfToken(typeof data?.csrf === 'string' ? data.csrf : null);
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
  return 'app';
}

/** Après auth.password 200 : le changement est fait, l'app s'affiche normalement. */
export function apresChangementMdp() {
  motDePasseTemporaire = null;
  if (utilisateur) utilisateur.doitChangerMdp = false;
  revenirALApplication();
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
  utilisateur = null;
  entreprise = null;
  motDePasseTemporaire = null;
  ecranPrecedent = null;
  setCsrfToken(null);
  for (const node of document.querySelectorAll('.lg-alert-backdrop, .lg-panel-backdrop')) {
    node.remove();
  }
  setState({ screen: SCREENS.LOGIN });
}

/** V1.2 Design LG : l'encadrement (admin, dispatcher) atterrit sur le Planning. */
function ecranAccueil() {
  return utilisateur !== null && utilisateur.role !== 'chauffeur' ? SCREENS.PLANNING : SCREENS.HOME;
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
      // V1.2 Design LG : au démarrage, l'encadrement démarre sur le Planning.
      setState({ screen: SCREENS.PLANNING });
    }
    return;
  }
  // 401 ou échec réseau d'auth.me : Connexion, sans bandeau d'erreur
  // tant que l'utilisateur n'a rien envoyé.
  ecranPrecedent = null;
  utilisateur = null;
  entreprise = null;
  setCsrfToken(null);
  setState({ screen: SCREENS.LOGIN });
}
