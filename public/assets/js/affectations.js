// V1.2 M4b — Affectations du jour et de demain (`tours.today`) et actions
// des cartes de la section « AUJOURD'HUI ». Le chauffeur prépare sa tournée
// depuis son affectation ; le dispatcher et l'administrateur qui ont eux-mêmes
// une affectation utilisent les mêmes cartes. Mode sans compte : ce module ne
// fait rien (accueil V1.1 strictement inchangé).
//
// Les statuts « En cours » et « Terminée » du téléphone sont les suivants :
// - « En cours » : la tournée en cours de ce téléphone porte l'affectation
//   (liveTour.affectationId) ;
// - « Terminée » : statut du serveur, ou tournée terminée pendant cette
//   séance (l'envoi des événements arrive en M5 ; le statut du serveur ne
//   bouge qu'à ce moment-là, d'où la mémoire de séance ci-dessous).

import { apiRequest } from './api.js';
import { getEntreprise, getUtilisateur } from './auth.js';
import { SCREENS, getState, setState } from './state.js';
import { makeId } from './storage.js';
import { enseigneColor, placeContact } from './v11.js';
import { ecrireCache, lireCache } from './sync-queue.js';

const DUREE_CACHE_MS = 60_000; // rafraîchissement au plus une fois par minute

let cache = null; // liste brute de tours.today
let cacheAt = 0;
let enCours = false;
// Affectations terminées pendant cette séance (tournée clôturée sur ce téléphone).
const termineesLocalement = new Set();

/** Cache du jour seulement : une liste d'hier ne doit pas s'afficher comme actuelle. */
function cacheDuJour() {
  if (cache === null || cacheAt === 0) return null;
  const jour = new Date(cacheAt);
  const aujourdhui = new Date();
  const memeJour = jour.getFullYear() === aujourdhui.getFullYear()
    && jour.getMonth() === aujourdhui.getMonth()
    && jour.getDate() === aujourdhui.getDate();
  return memeJour ? cache : null;
}

/** Charge `tours.today` (avec session) ; échec silencieux : le cache reste. */
export async function chargerToursAujourdhui(force = false) {
  if (!getUtilisateur()) return null;
  if (enCours) return cache;
  if (cache !== null && !force && Date.now() - cacheAt < DUREE_CACHE_MS) return cache;
  enCours = true;
  try {
    const data = await apiRequest('tours.today', {});
    const avant = cache;
    cache = Array.isArray(data?.tours) ? data.tours : [];
    cacheAt = Date.now();
    ecrireCache('tours.today', { at: cacheAt, tours: cache }).catch(() => {});
    if (avant !== null && planningDemainModifie(avant, cache)) {
      const { show } = await import('./ui/island.js');
      show({ icon: 'info', title: 'Planning modifié pour demain', duration: 6000 });
    }
    // L'arrivée des affectations re-rend l'accueil via l'abonné d'app.js.
    setState({ todayTours: cache });
    return cache;
  } catch {
    // Correctif C4 : pas de bandeau en M4b (l'indicateur « Hors ligne » arrive
    // en M5). Le cache du jour, s'il existe, reste affiché ; sinon la section
    // affiche « Tournées du jour indisponibles » + « Réessayer » — jamais
    // « Aucune tournée prévue » sans réponse. L'échec doit lui aussi rafraîchir
    // l'accueil : setState (même patch) déclenche le re-rendu de la section.
    if (cache === null) await chargerCacheHorsLigne();
    setState({ todayTours: cacheDuJour() });
    return cacheDuJour();
  } finally {
    enCours = false;
  }
}

/** Liste brute (peut être null avant le premier chargement). */
export function toursAujourdhui() {
  return cache;
}

/** Note une affectation terminée pendant cette séance (appelé à la clôture). */
export function marquerTerminee(affectationId) {
  if (typeof affectationId === 'string' && affectationId !== '') termineesLocalement.add(affectationId);
}

/** État d'une carte : « prevue », « encours » (avec avancement) ou « terminee ». */
export function etatAffectation(affectation) {
  const state = getState();
  const live = state.liveTour;
  if (live?.affectationId === affectation.affectation_id
    && (live.status === 'in_progress' || live.status === 'paused')) {
    return {
      etat: 'encours',
      faits: live.stops.filter((stop) => ['done', 'failed', 'skipped'].includes(stop.status)).length,
      total: live.stops.length,
    };
  }
  if (affectation.statut === 'terminee'
    || termineesLocalement.has(affectation.affectation_id)
    || state.summaryTour?.affectationId === affectation.affectation_id) {
    return { etat: 'terminee' };
  }
  return { etat: 'prevue' };
}

/** Affectations d'une date (AAAA-MM-JJ), dans l'ordre du serveur. */
export function affectationsDuJour(date) {
  return (cache ?? []).filter((affectation) => affectation.date === date);
}

/**
 * Liste à afficher : la liste reçue, ou null si aucune réponse exploitable
 * (succès jamais arrivé, ou dernier succès datant d'un autre jour) — correctif C4.
 */
export function listeAffichable() {
  return cacheDuJour();
}

/** Le chargement initial a-t-il réussi au moins une fois ? */
export function toursChargees() {
  return cache !== null;
}

/** Réservé aux tests : vide le cache mémoire (simule un redémarrage de l'app). */
export function purgerCachePourTest() {
  cache = null;
  cacheAt = 0;
  termineesLocalement.clear();
}

/**
 * « Préparer » : charge les lieux de l'affectation dans la liste du jour
 * (créneaux compris), règle l'heure de départ prévue, puis calcule →
 * écran « Tournée prête ». Dépôt : celui de l'entreprise (Réglages du
 * responsable), sinon celui déjà réglé sur ce téléphone.
 */
export async function preparerAffectation(affectation) {
  const state = getState();
  // La liste du jour déjà remplie n'est pas écrasée sans confirmation ;
  // sauf si c'est déjà cette même affectation (relance « Préparer »).
  if (state.stops.length > 0 && state.tour?.affectationId !== affectation.affectation_id
    && state.liveTour?.affectationId !== affectation.affectation_id) {
    const { confirmDialog } = await import('./ui/dialog.js');
    const count = state.stops.length;
    const ok = await confirmDialog({
      title: `Charger ${affectation.tourtype_nom} ?`,
      message: `La liste actuelle (${count} point${count > 1 ? 's' : ''}) sera remplacée.`,
      confirmLabel: 'Charger',
    });
    if (!ok) return false;
  }
  const entreprise = getEntreprise();
  const depotEntreprise = entreprise?.reglages?.depotLat != null && entreprise?.reglages?.depotLng != null
    ? {
      label: entreprise.reglages.depotLabel ?? 'Dépôt',
      lat: entreprise.reglages.depotLat,
      lng: entreprise.reglages.depotLng,
    }
    : null;
  const depot = depotEntreprise ?? state.depot;
  if (!depot) {
    // Sans aucun dépôt, le calcul ne peut pas partir : notification capsule
    // (jamais muet), adaptée au rôle.
    const { show } = await import('./ui/island.js');
    if (getUtilisateur()?.role === 'chauffeur') {
      show({ icon: 'warning', title: 'Aucun dépôt défini. Demandez à votre responsable.', duration: 5000 });
    } else {
      show({
        icon: 'warning',
        title: 'Aucun dépôt défini.',
        action: { label: 'Régler le dépôt ›', onClick: () => setState({ screen: SCREENS.SETTINGS }) },
        duration: 6000,
      });
    }
    return false;
  }

  // V1.2 M5 : hors ligne, un calcul déjà fait pour cette affectation reste valable.
  if (navigator.onLine === false && state.tour?.affectationId === affectation.affectation_id) return true;

  const stops = (affectation.places ?? []).map((place) => ({
    id: makeId(),
    placeId: place.id,
    ...placeContact(place),
    label: place.adresse ?? place.nom,
    secondary: place.nom,
    lat: place.lat,
    lng: place.lng,
    type: place.type,
    enseigne: place.enseigne,
    color: enseigneColor(place),
    window: place.creneau_debut && place.creneau_fin
      ? { start: place.creneau_debut, end: place.creneau_fin }
      : null,
  }));

  setState({
    stops,
    tour: null,
    // Nouvelle tournée : le retour au dépôt repart de la valeur des Réglages.
    tourReturnToDepot: null,
    loadedTourType: { id: affectation.tourtype_id, name: affectation.tourtype_nom },
    // L'heure de départ prévue de l'affectation devient la référence du calcul.
    ...(affectation.depart_prevu
      ? { departAt: `${affectation.date}T${affectation.depart_prevu}:00` }
      : {}),
  });
  if (navigator.onLine === false) {
    // Pas de calcul sans réseau : l'ordre de la tournée type est gardé.
    const { show } = await import('./ui/island.js');
    show({ icon: 'warning', title: 'Hors ligne : ordre de la tournée type, sans calcul. Recalculez dès que le réseau revient.', duration: 8000 });
    return true;
  }
  const { planTour } = await import('./screens/home.js');
  await planTour({
    affectationId: affectation.affectation_id,
    // Le dépôt de l'entreprise sert au calcul, sans toucher à celui du téléphone.
    ...(depotEntreprise ? { depot: depotEntreprise } : {}),
  });
  return true;
}

const DUREE_RAFRAICHISSEMENT_MS = 15 * 60 * 1000; // V1.2 M5 : cache hors ligne rafraîchi toutes les 15 min

/** Relit le dernier cache IndexedDB (hors ligne) ; le jour est vérifié par cacheDuJour(). */
async function chargerCacheHorsLigne() {
  const memo = await lireCache('tours.today').catch(() => null);
  if (memo && Array.isArray(memo.tours)) {
    cache = memo.tours;
    cacheAt = memo.at;
  }
}

function demainIso() {
  const demain = new Date(Date.now() + 24 * 3600 * 1000);
  const deux = (n) => String(n).padStart(2, '0');
  return `${demain.getFullYear()}-${deux(demain.getMonth() + 1)}-${deux(demain.getDate())}`;
}

/** Vrai si une affectation de demain a changé entre deux réceptions. */
function planningDemainModifie(avant, apres) {
  const jour = demainIso();
  const extrait = (liste) => JSON.stringify((liste ?? []).filter((a) => a.date === jour));
  return extrait(avant) !== extrait(apres);
}

if (globalThis.window) {
  globalThis.setInterval(() => {
    if (globalThis.document?.visibilityState !== 'visible' || getState().screen !== SCREENS.HOME) return;
    chargerToursAujourdhui(true).catch(() => {});
  }, DUREE_RAFRAICHISSEMENT_MS);
}

/** Ligne « Demain : … » (une seule ligne, entrées séparées par des virgules). */
export function ligneDemain() {
  const demain = new Date(Date.now() + 24 * 3600 * 1000);
  const iso = `${demain.getFullYear()}-${String(demain.getMonth() + 1).padStart(2, '0')}-${String(demain.getDate()).padStart(2, '0')}`;
  const entrees = affectationsDuJour(iso)
    .map((affectation) => `${affectation.tourtype_nom} · ${(affectation.places ?? []).length} points`);
  return entrees.length > 0 ? `Demain : ${entrees.join(', ')}` : '';
}

/** Retour à la tournée en cours depuis la carte (bouton « Reprendre »). */
export function reprendreAffectation() {
  setState({ screen: SCREENS.LIVE, highlightedStopId: null });
}
