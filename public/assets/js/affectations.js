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

import { accord } from './ui/format.js';
import { apiRequest } from './api.js';
import { getEntreprise, getUtilisateur } from './auth.js';
import { chauffeurEnPause } from './forfait.js';
import { SCREENS, getState, setState } from './state.js';
import { makeId } from './storage.js';
import { enseigneColor, placeContact } from './v11.js';
import { ecrireCache, enregistrerEvenement, lireCache } from './sync-queue.js';
import { estEnLigne } from './connectivite.js';

const DUREE_CACHE_MS = 60_000; // rafraîchissement au plus une fois par minute

let cache = null; // liste brute de tours.today
let cacheAt = 0;
let enCours = false;
// V1.6 (M9) : derniers identifiants de points serveur connus par affectation préparée.
const placesServeurParAff = new Map();
let recalculSilencieuxEnCours = false;
// Affectations terminées sur ce téléphone (tournée clôturée). V1.3.x : gardées dans
// localStorage pour survivre à un rechargement hors ligne : une tournée terminée ne
// doit jamais redevenir « Préparer ». Seul l'encadrement peut la rouvrir (serveur).
const CLE_TERMINEES = 'pl-affectations-terminees';
const termineesLocalement = new Set(lireTerminees());

function lireTerminees() {
  try {
    const brut = JSON.parse(globalThis.localStorage?.getItem(CLE_TERMINEES) ?? '[]');
    return Array.isArray(brut) ? brut.filter((id) => typeof id === 'string').slice(-60) : [];
  } catch {
    return [];
  }
}

function ecrireTerminees() {
  try {
    globalThis.localStorage?.setItem(CLE_TERMINEES, JSON.stringify([...termineesLocalement].slice(-60)));
  } catch {
    // Stockage indisponible : la mémoire de séance suffit.
  }
}

/** Vrai si l'encadrement a rouvert la tournée de cette affectation (serveur). */
function estRouverte(affectation) {
  return Boolean(affectation?.tournee_rouverte_le) && !affectation?.tournee_fin_reelle
    && affectation?.statut !== 'terminee';
}

/** Réconcilie la mémoire locale avec le serveur (tournée rouverte = plus « terminée »). */
function reconcilierTerminees(liste) {
  let change = false;
  for (const affectation of liste ?? []) {
    if (estRouverte(affectation) && termineesLocalement.delete(affectation.affectation_id)) change = true;
  }
  if (change) ecrireTerminees();
}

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
    reconcilierTerminees(cache);
    ecrireCache('tours.today', { at: cacheAt, tours: cache }).catch(() => {});
    if (avant !== null && planningDemainModifie(avant, cache)) {
      const { show } = await import('./ui/island.js');
      show({ icon: 'info', title: 'Planning modifié pour demain', duration: 6000 });
    }
    // L'arrivée des affectations re-rend l'accueil via l'abonné d'app.js.
    setState({ todayTours: cache });
    // V1.6 (M9) : si une tournée est déjà préparée (« Tournée prête ») mais pas démarrée
    // et que ses points serveur ont changé côté bureau, on recalcule discrètement sans
    // changer d'écran, sans confirmation et sans effacer un point ajouté par le chauffeur.
    const st = getState();
    const affActiveId = st.tour?.affectationId ?? null;
    if (affActiveId && st.tour && !st.liveTour && !st.tourEdit) {
      const maj = cache.find((item) => item.affectation_id === affActiveId);
      if (maj && maj.statut === 'prevue' && !affectationTerminee(affActiveId)) {
        const avantAff = Array.isArray(avant) ? avant.find((item) => item.affectation_id === affActiveId) : null;
        const prevIds = placesServeurParAff.get(affActiveId)
          ?? (Array.isArray(st.tour?.serveurPlaceIds) ? new Set(st.tour.serveurPlaceIds.map(String)) : null)
          ?? (avantAff ? new Set((avantAff.places ?? []).map((p) => String(p.id))) : null);
        const apresIds = new Set((maj.places ?? []).map((p) => String(p.id)));
        const aChange = prevIds !== null
          && (prevIds.size !== apresIds.size || [...apresIds].some((id) => !prevIds.has(id)));
        if (!aChange) {
          placesServeurParAff.set(affActiveId, apresIds);
        } else if ((maj.places ?? []).length > 0) {
          // Ne met à jour placesServeurParAff qu'après succès du recalcul, pour réessayer au prochain tours.today en cas d'échec.
          void recalculerTourneePreteSilencieusement(maj, prevIds);
        }
      }
    }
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
  if (typeof affectationId === 'string' && affectationId !== '') {
    termineesLocalement.add(affectationId);
    ecrireTerminees();
  }
}

/** Vrai si l'affectation est terminée (serveur ou ce téléphone) et non rouverte. */
export function affectationTerminee(affectationId) {
  if (typeof affectationId !== 'string' || affectationId === '') return false;
  const affectation = (cache ?? []).find((item) => item.affectation_id === affectationId);
  if (affectation && estRouverte(affectation)) return false;
  return termineesLocalement.has(affectationId)
    || affectation?.statut === 'terminee'
    // Statut unique (V1.3.x) : le statut stocké sur la tournée fait foi.
    || affectation?.tournee_statut === 'terminee'
    || Boolean(affectation?.tournee_fin_reelle);
}

/** Message unique quand le chauffeur tente de relancer une tournée terminée. */
export async function signalerTourneeTerminee() {
  const { show } = await import('./ui/island.js');
  show({
    icon: 'lock',
    title: 'Tournée terminée',
    detail: 'Seul votre responsable peut la rouvrir.',
    duration: 4500,
  });
}

/** État d'une carte : « prevue », « encours » (avec avancement) ou « terminee ». */
export function etatAffectation(affectation) {
  const state = getState();
  const live = state.liveTour;
  // Statut unique (V1.3.x) : une tournée terminée côté serveur reste terminée, même
  // si le téléphone garderait une tournée « en cours » (filet de sécurité, appareil
  // précédent). Vérifiée avant « encours » pour ne jamais rouvrir une tournée finie.
  if (affectation?.tournee_statut === 'terminee'
    || affectation?.statut === 'terminee'
    || Boolean(affectation?.tournee_fin_reelle)
    || termineesLocalement.has(affectation?.affectation_id)
    || state.summaryTour?.affectationId === affectation?.affectation_id) {
    return { etat: 'terminee', fin: affectation?.tournee_fin_reelle ?? null };
  }
  if (estRouverte(affectation)) {
    return { etat: 'rouverte' };
  }
  if (live?.affectationId === affectation?.affectation_id
    && (live.status === 'in_progress' || live.status === 'paused')) {
    return {
      etat: 'encours',
      faits: live.stops.filter((stop) => ['done', 'failed', 'skipped'].includes(stop.status)).length,
      total: live.stops.length,
    };
  }
  // Reprise sur un autre téléphone : la tournée est en cours côté serveur, mais ce
  // téléphone n'en a pas trace (changement d'appareil, cache vidé). « Reprendre »
  // la reconstruit depuis l'état des arrêts du serveur au lieu de la recommencer.
  if (affectation?.tournee_statut === 'en_cours' && Array.isArray(affectation.tournee_arrets)
    && affectation.tournee_arrets.length > 0) {
    return {
      etat: 'encours',
      faits: affectation.tournee_arrets.filter((a) => ['fait', 'echec', 'saute'].includes(a.statut)).length,
      total: affectation.tournee_arrets.length,
      reprise: true,
    };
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
  placesServeurParAff.clear();
  recalculSilencieuxEnCours = false;
  termineesLocalement.clear();
}

/**
 * Applique un ordre de `placeId` sur une liste de lieux (conserve les points non listés à la fin).
 */
function appliquerOrdrePlaces(places, orderIds) {
  if (!Array.isArray(orderIds) || orderIds.length === 0 || !Array.isArray(places)) return places;
  const parId = new Map(places.map((p) => [String(p.id), p]));
  const tries = [];
  const vus = new Set();
  for (const id of orderIds) {
    const key = String(id);
    const place = parId.get(key);
    if (place && !vus.has(key)) {
      tries.push(place);
      vus.add(key);
    }
  }
  for (const place of places) {
    const key = String(place.id);
    if (!vus.has(key)) tries.push(place);
  }
  return tries;
}

/** Vérifie si deux listes contiennent exactement le même ensemble d'identifiants. */
function memeEnsembleIds(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const setA = new Set(a.map(String));
  if (setA.size !== b.length) return false;
  return b.every((id) => setA.has(String(id)));
}

/**
 * Enregistre (ou réinitialise si `placeIds === null`) l'ordre du chauffeur pour une affectation :
 * cache local `planning_reorders` + cache mémoire `tours.today` + serveur (ou file hors ligne).
 */
export async function enregistrerOrdreAffectation(affectationId, placeIds, { afficherCapsule = false } = {}) {
  if (typeof affectationId !== 'string' || affectationId === '') return { ok: false };
  const reset = placeIds === null;
  const order = reset ? null : placeIds.map(String);

  try {
    const memo = await lireCache('planning_reorders').catch(() => null);
    const byId = memo && typeof memo.byId === 'object' && memo.byId !== null ? { ...memo.byId } : {};
    if (reset) delete byId[affectationId];
    else byId[affectationId] = order;
    await ecrireCache('planning_reorders', { byId }).catch(() => undefined);
  } catch {
    // Cache IndexedDB indisponible : la requête serveur ou la file continue.
  }

  if (Array.isArray(cache) && !reset) {
    const item = cache.find((a) => String(a.affectation_id) === affectationId);
    if (item && Array.isArray(item.places)) {
      item.places = appliquerOrdrePlaces(item.places, order);
      item.ordre_modifie_par_chauffeur = true;
    }
  } else if (Array.isArray(cache) && reset) {
    const item = cache.find((a) => String(a.affectation_id) === affectationId);
    if (item) item.ordre_modifie_par_chauffeur = false;
  }

  let horsLigne = !estEnLigne();
  let capsule = null;
  let timeout = null;
  if (!horsLigne) {
    if (afficherCapsule) {
      const { afficherCapsuleActivite } = await import('./ui/lg-activity.js');
      capsule = afficherCapsuleActivite({
        titre: 'Enregistrement de l’ordre…',
        detail: `${order ? order.length : 0} arrêt${(order?.length ?? 0) > 1 ? 's' : ''}`,
      });
    }
    const { creerTimeoutAbort } = await import('./ui/lg-activity.js');
    timeout = creerTimeoutAbort(20_000);
    try {
      if (reset) {
        await apiRequest('affectations.reorder.reset', { affectation_id: affectationId }, { signal: timeout.signal });
      } else {
        await apiRequest('affectations.reorder', { affectation_id: affectationId, place_ids: order }, { signal: timeout.signal });
      }
      if (capsule) await capsule.succes('Ordre enregistré');
      return { ok: true };
    } catch (err) {
      if (capsule) await capsule.fermer();
      const { show } = await import('./ui/island.js');
      if (timeout.estTimeout() || err?.name === 'AbortError') {
        show({ icon: 'warning', tone: 'error', title: 'Optimisation trop longue, réessayez', duration: 4000 });
        return { ok: false, timeout: true };
      }
      const status = Number(err?.status) || 0;
      if (status >= 400 && status < 500 && status !== 429) {
        show({ icon: 'warning', tone: 'error', title: err?.message || 'Modification refusée', duration: 3500 });
        return { ok: false, refused: true };
      }
      horsLigne = true;
    } finally {
      timeout?.nettoyer();
    }
  }
  if (horsLigne) {
    await enregistrerEvenement({
      type: 'affectation_reorder',
      tourId: affectationId,
      data: { order, reset },
    });
  }
  return { ok: true, queued: horsLigne };
}

/**
 * V1.6 (M9) — Recalcule une tournée déjà préparée (« Tournée prête ») quand ses points ont
 * changé côté bureau, sans changer l'écran affiché, sans confirmation et en conservant les
 * points ajoutés localement par le chauffeur.
 */
async function recalculerTourneePreteSilencieusement(affectation, prevServeurIds) {
  if (recalculSilencieuxEnCours) return false;
  const st = getState();
  if (!st.tour || st.tour.affectationId !== affectation.affectation_id || st.liveTour || st.tourEdit) return false;
  if (st.offline || !estEnLigne()) return false;
  const entreprise = getEntreprise();
  const depotEntreprise = entreprise?.reglages?.depotLat != null && entreprise?.reglages?.depotLng != null
    ? { label: entreprise.reglages.depotLabel ?? 'Dépôt', lat: entreprise.reglages.depotLat, lng: entreprise.reglages.depotLng }
    : null;
  const depot = depotEntreprise ?? st.depot;
  if (!depot) return false;

  const placesServeur = affectation.places ?? [];
  const idsApres = new Set(placesServeur.map((p) => String(p.id)));
  const placeParId = new Map(placesServeur.map((p) => [String(p.id), p]));
  // Différences faites par le bureau uniquement : les points retirés par le chauffeur ne reviennent pas.
  const retiresBureau = new Set([...prevServeurIds].filter((id) => !idsApres.has(id)));
  const ajoutesBureau = placesServeur.filter((p) => !prevServeurIds.has(String(p.id)));

  // Conserve l'ordre choisi par le chauffeur (tour.order puis stops restants).
  const stopsParId = new Map((st.stops ?? []).map((s) => [s.id, s]));
  const ordonnes = [];
  const vus = new Set();
  for (const id of st.tour.order ?? []) {
    const s = stopsParId.get(id);
    if (s && !vus.has(s.id)) {
      ordonnes.push(s);
      vus.add(s.id);
    }
  }
  for (const s of st.stops ?? []) {
    if (!vus.has(s.id)) {
      ordonnes.push(s);
      vus.add(s.id);
    }
  }

  const placeIdsConserves = new Set();
  const conserves = [];
  for (const s of ordonnes) {
    const pid = s.placeId != null ? String(s.placeId) : '';
    if (pid && retiresBureau.has(pid)) continue;
    if (pid) placeIdsConserves.add(pid);
    const majPlace = pid ? placeParId.get(pid) : null;
    conserves.push(majPlace ? {
      ...s,
      ...placeContact(majPlace),
      preparation: majPlace.preparation ?? s.preparation ?? null,
      window: majPlace.creneau_debut || majPlace.creneau_fin
        ? { start: majPlace.creneau_debut || null, end: majPlace.creneau_fin || null }
        : null,
    } : s);
  }

  const nouveaux = ajoutesBureau
    .filter((p) => !placeIdsConserves.has(String(p.id)))
    .map((place) => ({
      id: makeId(),
      placeId: place.id,
      ...placeContact(place),
      label: place.adresse ?? place.nom,
      secondary: place.nom,
      lat: place.lat,
      lng: place.lng,
      type: place.type,
      enseigne: place.enseigne,
      numero: place.numero ?? null,
      preparation: place.preparation ?? null,
      color: enseigneColor(place),
      window: place.creneau_debut || place.creneau_fin ? { start: place.creneau_debut || null, end: place.creneau_fin || null } : null,
    }));

  const mergedStops = [...conserves, ...nouveaux];
  if (mergedStops.length === 0) return false;

  recalculSilencieuxEnCours = true;
  try {
    const { planTour } = await import('./screens/home.js');
    const calculee = await planTour({
      affectationId: affectation.affectation_id,
      stops: mergedStops,
      fixedOrder: mergedStops.map((s) => s.id),
      serveurPlaceIds: [...idsApres],
      silencieux: true,
      garderEcran: true,
      ...(depotEntreprise ? { depot: depotEntreprise } : {}),
    });
    if (!calculee) return false;
    placesServeurParAff.set(String(affectation.affectation_id), idsApres);
    const { show } = await import('./ui/island.js');
    show({ icon: 'info', title: 'Tournée mise à jour par le bureau', duration: 5000 });
    return true;
  } catch {
    // Échec : l'ancienne tournée et ses stops restent intacts, nouvel essai au prochain tours.today.
    return false;
  } finally {
    recalculSilencieuxEnCours = false;
  }
}

/**
 * « Préparer » : charge les lieux de l'affectation dans la liste du jour
 * (créneaux compris), règle l'heure de départ prévue, puis calcule →
 * écran « Tournée prête ». Dépôt : celui de l'entreprise (Réglages du
 * responsable), sinon celui déjà réglé sur ce téléphone.
 */
export async function preparerAffectation(affectation) {
  const state = getState();
  // V1.3.x : une tournée terminée ne se relance jamais depuis le téléphone.
  if (affectationTerminee(affectation?.affectation_id)) {
    await signalerTourneeTerminee();
    return false;
  }
  // Si cette affectation est déjà préparée avec les mêmes points, ne rien recalculer :
  // on réaffiche directement « Tournée prête » en conservant l'ordre du chauffeur.
  const placeIdsAff = (affectation?.places ?? []).map((p) => String(p.id));
  const placeIdsCourants = (state.stops ?? []).map((s) => String(s.placeId ?? ''));
  if (state.tour?.affectationId === affectation?.affectation_id
    && memeEnsembleIds(placeIdsAff, placeIdsCourants)) {
    const prepParLieu = new Map((affectation.places ?? []).map((p) => [String(p.id), p.preparation ?? null]));
    const stopsAJour = (state.stops ?? []).map((s) => (
      prepParLieu.has(String(s.placeId ?? '')) ? { ...s, preparation: prepParLieu.get(String(s.placeId)) } : s
    ));
    setState({ stops: stopsAJour });
    setState({ screen: SCREENS.TOUR, fitToken: state.fitToken + 1 });
    return true;
  }
  // V1.7 : compte en pause, on ne charge pas une nouvelle tournée.
  if (chauffeurEnPause()) return false;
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
  if (!estEnLigne() && state.tour?.affectationId === affectation.affectation_id) return true;

  // Priorité au cache local `planning_reorders` s'il contient un ordre plus récent non encore synchronisé.
  let placesOrdonnees = affectation.places ?? [];
  let ordrePersonnalise = Boolean(affectation.ordre_modifie_par_chauffeur);
  const memoReorders = await lireCache('planning_reorders').catch(() => null);
  const ordreCache = memoReorders?.byId?.[String(affectation.affectation_id)];
  if (Array.isArray(ordreCache) && ordreCache.length > 0 && memeEnsembleIds(ordreCache, placeIdsAff)) {
    placesOrdonnees = appliquerOrdrePlaces(placesOrdonnees, ordreCache);
    ordrePersonnalise = true;
  }

  const stops = placesOrdonnees.map((place) => ({
    id: makeId(),
    placeId: place.id,
    ...placeContact(place),
    label: place.adresse ?? place.nom,
    secondary: place.nom,
    lat: place.lat,
    lng: place.lng,
    type: place.type,
    enseigne: place.enseigne,
    numero: place.numero ?? null,
    preparation: place.preparation ?? null,
    color: enseigneColor(place),
    window: place.creneau_debut || place.creneau_fin
      ? { start: place.creneau_debut || null, end: place.creneau_fin || null }
      : null,
  }));

  placesServeurParAff.set(String(affectation.affectation_id), new Set(placeIdsAff));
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
  const { planTour } = await import('./screens/home.js');
  const optionsPlan = {
    affectationId: affectation.affectation_id,
    serveurPlaceIds: placeIdsAff,
    ...(ordrePersonnalise ? { fixedOrder: stops.map((s) => s.id) } : {}),
    // Le dépôt de l'entreprise sert au calcul, sans toucher à celui du téléphone.
    ...(depotEntreprise ? { depot: depotEntreprise } : {}),
  };
  if (!estEnLigne()) {
    // V1.28 lot 2 : la sonde peut avoir tort (iOS rend le réseau à la PWA avec
    // du retard) — le calcul est tenté quand même, 15 s maximum. Seul un échec
    // confirmé garde le comportement actuel : ordre de la tournée type, sans calcul.
    const delaiMax = new Promise((_, rejeter) => {
      globalThis.setTimeout(() => rejeter(new Error('DELAI_PREPARATION')), 15000);
    });
    let calculee = null;
    try {
      // planTour renvoie la tournée calculée, ou undefined s'il a échoué sans
      // relancer (chemin sans ordre imposé) ; le délai de 15 s rejette, lui.
      calculee = await Promise.race([planTour({ ...optionsPlan, tenterMalgreHorsLigne: true }), delaiMax]);
    } catch {
      calculee = null;
    }
    if (calculee) return true;
    if (chauffeurEnPause()) return false;
    // Échec confirmé : repli actuel. Le calcul tenté peut avoir laissé un état
    // d'erreur derrière lui — il est effacé avant d'afficher l'avertissement.
    setState({ loading: null, error: null });
    const { show } = await import('./ui/island.js');
    show({ icon: 'warning', title: 'Hors ligne : ordre de la tournée type, sans calcul. Recalculez dès que le réseau revient.', duration: 8000 });
    return true;
  }
  await planTour(optionsPlan);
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
    .map((affectation) => `${affectation.tourtype_nom} · ${accord((affectation.places ?? []).length, 'point')}`);
  return entrees.length > 0 ? `Demain : ${entrees.join(', ')}` : '';
}

/** Retour à la tournée en cours depuis la carte (bouton « Reprendre »). */
export async function reprendreAffectation(affectation = null) {
  const live = getState().liveTour;
  if (affectation && live?.affectationId !== affectation.affectation_id) {
    return reprendreDepuisServeur(affectation);
  }
  setState({ screen: SCREENS.LIVE, highlightedStopId: null });
  return true;
}

/** Date serveur « AAAA-MM-JJ HH:MM:SS » → ISO (null si absente ou invalide). */
function isoServeur(valeur) {
  if (typeof valeur !== 'string' || valeur === '') return null;
  const ms = Date.parse(valeur.replace(' ', 'T'));
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/**
 * Reprise d'une tournée en cours sur un autre téléphone : reconstruit la tournée
 * « en cours » (même identifiant que sur le serveur) depuis les points de
 * l'affectation et l'état des arrêts renvoyé par `tours.today`.
 */
export async function reprendreDepuisServeur(affectation) {
  const arrets = Array.isArray(affectation?.tournee_arrets) ? affectation.tournee_arrets : [];
  const parLieu = new Map(arrets.map((a) => [String(a.lieu_id), a]));
  const entreprise = getEntreprise();
  const reglages = entreprise?.reglages ?? {};
  const state = getState();
  const depot = reglages.depotLat != null && reglages.depotLng != null
    ? { label: reglages.depotLabel ?? 'Dépôt', lat: reglages.depotLat, lng: reglages.depotLng }
    : state.depot;
  if (!depot) {
    const { show } = await import('./ui/island.js');
    show({ icon: 'warning', title: 'Aucun dépôt défini. Demandez à votre responsable.', duration: 5000 });
    return false;
  }
  // Ordre du serveur (position des arrêts) ; les points sans arrêt serveur restent à faire à la fin.
  const rang = new Map(arrets.map((a, index) => [String(a.lieu_id), index]));
  const places = [...(affectation.places ?? [])].sort(
    (a, b) => (rang.get(String(a.id)) ?? 1e6) - (rang.get(String(b.id)) ?? 1e6),
  );
  const stops = places.map((place, index) => {
    const a = parLieu.get(String(place.id));
    const arrivee = isoServeur(a?.arrivee_reelle);
    const fin = isoServeur(a?.fin_sur_place);
    let status = 'pending';
    if (a?.statut === 'fait') status = 'done';
    else if (a?.statut === 'echec') status = 'failed';
    else if (a?.statut === 'saute') status = 'skipped';
    else if (arrivee) status = 'arrived';
    return {
      // Même identifiant que l'arrêt du serveur : les envois suivants le mettent à jour (pas de doublon).
      id: typeof a?.id === 'string' && a.id !== '' ? a.id : makeId(),
      order: index + 1,
      placeId: place.id,
      ...placeContact(place),
      label: place.adresse ?? place.nom,
      secondary: place.nom,
      lat: place.lat,
      lng: place.lng,
      type: place.type,
      enseigne: place.enseigne,
      numero: place.numero ?? null,
      preparation: place.preparation ?? null,
      color: enseigneColor(place),
      window: place.creneau_debut || place.creneau_fin
        ? { start: place.creneau_debut || null, end: place.creneau_fin || null }
        : null,
      status,
      arrivedAt: arrivee,
      doneAt: status === 'done' ? fin : null,
      failedAt: status === 'failed' ? fin : null,
      skippedAt: status === 'skipped' ? fin : null,
      failReason: a?.motif_echec ?? null,
      note: a?.note ?? '',
    };
  });
  const demarre = isoServeur(affectation.tournee_depart_reel) ?? new Date().toISOString();
  const { restoreTour, recomputeTotals } = await import('./live-tour.js');
  const restauree = restoreTour({
    id: affectation.tournee_id,
    createdAt: demarre,
    status: 'in_progress',
    depot,
    tourTypeId: affectation.tourtype_id,
    tourTypeName: affectation.tourtype_nom,
    affectationId: affectation.affectation_id,
    startedAt: demarre,
    // Chargement au dépôt : déjà fait dès qu'un arrêt a été atteint.
    loadingDoneAt: stops.some((s) => s.status !== 'pending') ? demarre : null,
    stops,
    pauses: [],
    totals: {},
  });
  if (!restauree) {
    const { show } = await import('./ui/island.js');
    show({ icon: 'warning', title: 'Reprise impossible', detail: 'La tournée n\'a pas pu être reconstruite.', duration: 5000 });
    return false;
  }
  setState({
    liveTour: recomputeTotals(restauree),
    summaryTour: null,
    screen: SCREENS.LIVE,
    highlightedStopId: null,
  });
  const { startPositionWatchIfLive } = await import('./live-actions.js');
  startPositionWatchIfLive?.();
  const { show } = await import('./ui/island.js');
  show({ tone: 'success', icon: 'check', title: 'Tournée reprise', detail: 'Vous retrouvez votre tournée là où elle en était.', duration: 4000 });
  return true;
}

/**
 * V1.3.x — Reprise d'une tournée rouverte par l'encadrement : la tournée archivée
 * sur ce téléphone redevient « en cours » (arrêts faits conservés, arrêts « non
 * visités » à la clôture remis à faire). Sans archive locale (autre téléphone),
 * la tournée est préparée de nouveau depuis l'affectation.
 */
export async function reprendreTourneeRouverte(affectation) {
  const { getTour, deleteTour } = await import('./history-store.js');
  const archive = affectation?.tournee_id ? await getTour(affectation.tournee_id).catch(() => null) : null;
  if (!archive) {
    return preparerAffectation(affectation);
  }
  const { restoreTour, recomputeTotals } = await import('./live-tour.js');
  const restauree = restoreTour({
    ...archive,
    status: 'in_progress',
    endedAt: null,
    endPos: null,
    stops: (archive.stops ?? []).map((stop) => (stop.status === 'skipped' && stop.skippedAt
      ? { ...stop, status: 'pending', skippedAt: null }
      : stop)),
  });
  if (!restauree) return preparerAffectation(affectation);
  await deleteTour(archive.id).catch(() => {});
  setState({
    liveTour: recomputeTotals(restauree),
    summaryTour: null,
    screen: SCREENS.LIVE,
    highlightedStopId: null,
  });
  const { startPositionWatchIfLive } = await import('./live-actions.js');
  startPositionWatchIfLive?.();
  const { show } = await import('./ui/island.js');
  show({ tone: 'success', icon: 'check', title: 'Tournée rouverte', detail: 'Reprenez là où vous vous étiez arrêté.', duration: 4000 });
  return true;
}
