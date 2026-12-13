// V1.1 — Actions des tournées types : charger, créer, sauter/retirer, renommer, supprimer.
// Les lieux restent dans le carnet ; « retirer » archive le point dans la tournée type.
import {
  clearPlaces, getPlaces, makeId, rememberPlace,
} from './storage.js';
import { apiRequest, invaliderCacheApi } from './api.js';
import { getUtilisateur, getEntreprise } from './auth.js';
import { plannedDeparture } from './core/prediction.js';
import { viderCachePlanning } from './planning-actions.js';
import {
  deleteTourType, getTourType, getTourTypes, getTourTypesAffichage, invaliderCacheTourtypesEntreprise, putTourType, resolveTourTypePlaces,
} from './v11.js';
import { SCREENS, getState, setState } from './state.js';
import { enseigneColor, placeContact } from './v11.js';
import { show } from './ui/island.js';
import { afficherCapsuleActivite, creerTimeoutAbort, verrouillerBoutonActivite } from './ui/lg-activity.js';

/**
 * Chargement d'une tournée type quand la liste du jour n'est pas vide :
 * confirmation « Charger <nom> ? » — « Charger » / « Annuler ».
 */
export async function confirmReplaceIfNeeded() {
  if (getState().stops.length === 0) return true;
  const { confirmDialog } = await import('./ui/dialog.js');
  const count = getState().stops.length;
  return confirmDialog({
    title: `Charger ${getState().loadedTourType?.name ?? 'cette tournée'} ?`,
    message: `La liste actuelle (${count} point${count > 1 ? 's' : ''}) sera remplacée.`,
    confirmLabel: 'Charger',
  });
}

/** Aperçu de carte commun aux écrans « Tournées types » et détail. */
export async function buildPreview(tourType = null) {
  const state = getState();
  const depot = state.settings?.depot ?? state.depot;
  const source = tourType ?? state.loadedTourType ?? null;
  if (!source) {
    return { depot, stops: [], skipped: [] };
  }
  const [tourTypes, resolved] = await Promise.all([
    getTourTypesAffichage(),
    resolveTourTypePlaces(source),
  ]);
  const { couleurTournee } = await import('./bureau-format.js');
  const couleur = couleurTournee(source.name, tourTypes.map((t) => t.name));
  const reglages = getEntreprise()?.reglages ?? null;
  const depotEntreprise = Number.isFinite(reglages?.depotLat) && Number.isFinite(reglages?.depotLng)
    ? { label: reglages.depotLabel ?? 'Dépôt', lat: reglages.depotLat, lng: reglages.depotLng }
    : depot;
  const byId = new Map((source.placeIds ?? []).map((id, index) => [id, index]));
  const skipped = new Set(source.skippedToday ?? []);
  const stops = resolved
    .filter((place) => place && byId.has(place.id))
    .map((place) => ({
      id: place.id,
      label: place.label,
      ...placeContact(place),
      secondary: place.secondary ?? '',
      lat: place.lat,
      lng: place.lng,
      type: place.type,
      enseigne: place.enseigne,
      color: enseigneColor(place),
      tourColor: couleur,
      skipped: skipped.has(place.id),
      order: (byId.get(place.id) ?? 0) + 1,
    }));
  return { depot: depotEntreprise, stops, skipped: [...skipped], tourColor: couleur };
}

/** Écran « Tournées types » : la carte suit la dernière tournée chargée. */
export async function openTourTypes() {
  setState({ screen: SCREENS.TOURTYPES, tourTypeOrigine: null, fitToken: getState().fitToken + 1 });
  const last = getState().loadedTourType;
  setState({ mapPreview: await buildPreview(last) });
}

/** Détail d'une tournée type. */
export async function openTourTypeDetail(id) {
  // V1.2 M4b : sur un compte, le détail vient de la liste entreprise.
  const tourType = await sourceTourType({ id });
  if (!tourType) {
    await openTourTypes();
    return;
  }
  setState({
    screen: SCREENS.TOURTYPE,
    tourTypeDetail: tourType,
    fitToken: getState().fitToken + 1,
  });
  setState({ mapPreview: await buildPreview(tourType) });
}

/** Calcule « Tournée N » où N = plus grand numéro existant + 1. */
export function prochainNomTournee(tourTypes = []) {
  let max = 0;
  for (const item of tourTypes) {
    const m = /(\d+)/.exec(String(item?.name ?? item?.nom ?? ''));
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  const base = Math.max(max, Array.isArray(tourTypes) ? tourTypes.length : 0);
  return `Tournée ${base + 1}`;
}

/** Invalide les caches du Planning, des tournées types et de la Répartition après création/modification de tournée. */
export function invaliderVuesTourtypes() {
  invaliderCacheTourtypesEntreprise();
  invaliderCacheApi('tourtypes.stats');
  viderCachePlanning();
  setState({ planningWeek: null, planningStats: null, affectationOptions: null });
  void import('./screens/repartition.js').then((m) => m.invaliderCacheRepartition?.());
  void import('./map.js').then((m) => m.invaliderTracesTourTypes?.());
}

/** Nouvelle tournée type « Tournée N » puis ouverture du détail vide. */
export async function createTourType(name) {
  const existing = await getTourTypesAffichage();
  const nom = (typeof name === 'string' && name.trim() !== '') ? name.trim() : prochainNomTournee(existing);
  if (getUtilisateur() !== null) {
    try {
      const data = await apiRequest('tourtypes.save', { tourtype: { nom, places: [] } });
      const created = data?.tourtype;
      const { chargerTourtypesEntreprise } = await import('./v11.js');
      await chargerTourtypesEntreprise(true);
      invaliderVuesTourtypes();
      const record = { id: created?.id, name: created?.nom ?? nom, placeIds: [] };
      await openTourTypeDetail(record.id);
      show({ icon: 'check', title: `${record.name} créée`, duration: 3000 });
      return record;
    } catch (error) {
      show({ icon: 'warning', title: error?.message ?? 'Création impossible', duration: 4000 });
      return null;
    }
  }
  const record = await putTourType({ id: makeId(), name: nom });
  await openTourTypeDetail(record.id);
  show({ icon: 'check', title: `${record.name} créée`, duration: 3000 });
  return record;
}

/**
 * Ajoute (ou déplace depuis une autre tournée) une liste d'identifiants de points vers `tourType`.
 * Côté serveur, tout se fait dans une seule transaction via `tourtypes.move_places`.
 */
export async function movePlacesToTourType(tourType, placeIds) {
  const ids = [...new Set((placeIds ?? []).map((id) => String(id)).filter(Boolean))];
  if (ids.length === 0) {
    return { addedCount: 0, removedFrom: [], warnings: [] };
  }
  if (getUtilisateur() !== null) {
    const data = await apiRequest('tourtypes.move_places', { to: tourType.id, places: ids });
    const { chargerTourtypesEntreprise } = await import('./v11.js');
    await chargerTourtypesEntreprise(true);
    invaliderVuesTourtypes();
    return {
      tourtype: data?.tourtype ?? null,
      addedCount: Number(data?.added_count ?? ids.length),
      removedFrom: Array.isArray(data?.removed_from) ? data.removed_from : [],
      warnings: Array.isArray(data?.warnings) ? data.warnings : [],
    };
  }
  // Mode local sans compte : retire des autres tournées locales puis ajoute à la cible.
  const toutes = await getTourTypes();
  const aRetirer = new Set(ids);
  const removedFrom = [];
  for (const autre of toutes) {
    if (autre.id === tourType.id) continue;
    const avant = autre.placeIds ?? [];
    const apres = avant.filter((pid) => !aRetirer.has(String(pid)));
    if (apres.length !== avant.length) {
      await putTourType({ ...autre, placeIds: apres, updatedAt: new Date().toISOString() });
      removedFrom.push({ id: autre.id, nom: autre.name, count: avant.length - apres.length, future_dates: [] });
    }
  }
  const cible = await getTourType(tourType.id);
  const existants = new Set((cible?.placeIds ?? []).map((pid) => String(pid)));
  const ajouts = ids.filter((pid) => !existants.has(pid));
  if (cible) {
    await putTourType({
      ...cible,
      placeIds: [...(cible.placeIds ?? []), ...ajouts],
      updatedAt: new Date().toISOString(),
    });
  }
  return { addedCount: ajouts.length, removedFrom, warnings: [] };
}

/**
 * Charge une tournée type dans la liste du jour (points non sautés), réinitialise
 * les sauts du jour, note le chargement, puis lance le calcul.
 */
export async function loadTourType(tourType) {
  const record = tourType.id === (getState().tourTypeDetail?.id) ? getState().tourTypeDetail : tourType;
  // V1.2 M4b : sur un compte, la source est la liste entreprise (sauts du jour locaux).
  const source = await sourceTourType(record);
  if (!source) return false;
  const skipped = new Set(source.skippedToday ?? []);
  const resolved = await resolveTourTypePlaces(source);
  const stops = resolved
    .filter((place) => place && !skipped.has(place.id))
    .map((place) => ({
      id: makeId(),
      placeId: place.id,
      label: place.label,
      ...placeContact(place),
      lat: place.lat,
      lng: place.lng,
      type: place.type,
      enseigne: place.enseigne,
      // V1.1.1 C2 : le créneau du lieu suit le point jusqu'à la tournée calculée.
      window: place.window ?? null,
    }));
  // Les sauts du jour repartent de zéro au prochain chargement.
  await putTourType({
    ...source,
    skippedToday: [],
    lastLoadedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  setState({
    stops,
    tour: null,
    // Nouvelle tournée : le retour au dépôt repart de la valeur des Réglages.
    tourReturnToDepot: null,
    loadedTourType: { id: source.id, name: source.name },
    tourTypeDetail: getState().screen === SCREENS.TOURTYPE ? { ...source, skippedToday: [], lastLoadedAt: new Date().toISOString() } : getState().tourTypeDetail,
  });
  const { planTour } = await import('./screens/home.js');
  await planTour();
  return true;
}

/** Source d'une tournée type pour les sauts du jour : serveur si compte, carnet sinon. */
async function sourceTourType(tourType) {
  if (getUtilisateur() !== null) {
    return await getTourTypeDetailServeur(tourType.id);
  }
  return await getTourType(tourType.id);
}

/** « Pas aujourd'hui » : le point sauté revient à la prochaine tournée. */
export async function skipTourTypePlaceToday(tourType, placeId) {
  // Saut du jour = local (skippedToday) ; sur un compte, la liste entreprise
  // sert de source (record rafraîchi du serveur, saut appliqué par-dessus).
  const source = await sourceTourType(tourType);
  if (!source) return null;
  const skippedToday = [...new Set([...(source.skippedToday ?? []), placeId])];
  const record = await putTourType({ ...source, skippedToday, updatedAt: new Date().toISOString() });
  setState({
    tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
    mapPreview: getState().mapPreview?.stops ? await buildPreview(record) : getState().mapPreview,
  });
  return record;
}

/** « Rétablir » un point sauté. */
export async function restoreTourTypePlaceToday(tourType, placeId) {
  const source = await sourceTourType(tourType);
  if (!source) return null;
  const skippedToday = (source.skippedToday ?? []).filter((id) => id !== placeId);
  const record = await putTourType({ ...source, skippedToday, updatedAt: new Date().toISOString() });
  setState({
    tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
    mapPreview: getState().mapPreview?.stops ? await buildPreview(record) : getState().mapPreview,
  });
  return record;
}

/** « Retirer de la tournée » : archivé, l'historique du lieu est conservé. */
export async function removeFromTourType(tourType, placeId) {
  // V1.2 M4b : compte connecté = retrait d'un lieu sur le serveur
  // (tourtypes.save sans ce lieu, les autres gardés dans l'ordre).
  if (getUtilisateur() !== null) {
    let record;
    try {
      const detail = await getTourTypeDetailServeur(tourType.id);
      if (!detail) return null;
      const restants = (detail.places ?? [])
        .filter((place) => place.id !== placeId)
        .map((place) => ({ ...place, archive: false }));
      await apiRequest('tourtypes.save', {
        tourtype: { id: tourType.id, nom: detail.nom || tourType.name, places: restants },
      });
      invaliderVuesTourtypes();
      const { chargerTourtypesEntreprise } = await import('./v11.js');
      await chargerTourtypesEntreprise(true);
      record = { ...detail, placeIds: restants.map((place) => String(place.id)), places: restants };
    } catch (error) {
      const { show } = await import('./ui/island.js');
      show({ icon: 'warning', title: error?.message ?? 'Retrait impossible', duration: 4000 });
      return null;
    }
    setState({
      tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
      mapPreview: getState().mapPreview?.stops ? await buildPreview(record) : getState().mapPreview,
    });
    return record;
  }
  const source = await getTourType(tourType.id);
  if (!source) return null;
  const record = await putTourType({
    ...source,
    placeIds: (source.placeIds ?? []).filter((id) => id !== placeId),
    archivedPlaceIds: [...new Set([...(source.archivedPlaceIds ?? []), placeId])],
    updatedAt: new Date().toISOString(),
  });
  setState({
    tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
    mapPreview: getState().mapPreview?.stops ? await buildPreview(record) : getState().mapPreview,
  });
  return record;
}

/** Annulation du retrait : le point reprend sa place en fin de tournée. */
export async function undoRemoveFromTourType(tourType, placeId) {
  // V1.2 M4b : compte connecté = rétablissement sur le serveur (tourtypes.save).
  if (getUtilisateur() !== null) {
    let record;
    try {
      const detail = await getTourTypeDetailServeur(tourType.id);
      if (!detail) return null;
      const restants = (detail.places ?? []).map((place) => ({ ...place, archive: false }));
      const lieu = restants.find((place) => place.id === placeId) ?? null;
      const places = lieu ? restants : [...restants, { id: placeId }];
      await apiRequest('tourtypes.save', {
        tourtype: { id: tourType.id, nom: detail.nom || tourType.name, places },
      });
      invaliderVuesTourtypes();
      const { chargerTourtypesEntreprise } = await import('./v11.js');
      await chargerTourtypesEntreprise(true);
      record = { ...detail, placeIds: [...(detail.placeIds ?? []), placeId] };
    } catch (error) {
      const { show } = await import('./ui/island.js');
      show({ icon: 'warning', title: error?.message ?? 'Rétablissement impossible', duration: 4000 });
      return null;
    }
    setState({
      tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
      mapPreview: getState().mapPreview?.stops ? await buildPreview(record) : getState().mapPreview,
    });
    return record;
  }
  const source = await getTourType(tourType.id);
  if (!source) return null;
  const record = await putTourType({
    ...source,
    placeIds: [...(source.placeIds ?? []), placeId],
    archivedPlaceIds: (source.archivedPlaceIds ?? []).filter((id) => id !== placeId),
    updatedAt: new Date().toISOString(),
  });
  setState({
    tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
    mapPreview: getState().mapPreview?.stops ? await buildPreview(record) : getState().mapPreview,
  });
  return record;
}

/** Ajoute un lieu existant (ou à créer) à une tournée type. */
export async function addPlaceToTourType(tourType, place) {
  // V1.2 M4b : compte connecté = ajout sur le serveur (le lieu est créé ou
  // rapproché à 50 m par tourtypes.save), puis rafraîchissement.
  if (getUtilisateur() !== null) {
    let record;
    try {
      const detail = await getTourTypeDetailServeur(tourType.id);
      if (!detail) return null;
      const existants = (detail.places ?? []).map((item) => ({ ...item, archive: false }));
      const saved = await apiRequest('tourtypes.save', {
        tourtype: {
          id: tourType.id,
          nom: detail.nom || tourType.name,
          places: [...existants, {
            id: /^[0-9a-f-]{36}$/i.test(place.id ?? '') ? place.id : null,
            nom: (place.nom || place.label || 'Point').slice(0, 60),
            telephone: place.telephone ?? null,
            email: place.email ?? null,
            informations: place.informations ?? null,
            adresse: place.secondary ?? null,
            lat: place.lat,
            lng: place.lng,
            type: place.type ?? 'magasin',
            enseigne: place.enseigne ?? null,
            creneau_debut: place.window?.start ?? null,
            creneau_fin: place.window?.end ?? null,
          }],
        },
      });
      invaliderVuesTourtypes();
      const { chargerTourtypesEntreprise } = await import('./v11.js');
      await chargerTourtypesEntreprise(true);
      const placesApres = Array.isArray(saved?.tourtype?.places) ? saved.tourtype.places : [...existants, place];
      record = {
        ...detail,
        places: placesApres,
        placeIds: placesApres.map((p) => String(p.id)),
      };
    } catch (error) {
      const { show } = await import('./ui/island.js');
      show({ icon: 'warning', title: error?.message ?? 'Ajout impossible', duration: 4000 });
      return null;
    }
    setState({
      tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
      mapPreview: getState().mapPreview?.stops ? await buildPreview(record) : getState().mapPreview,
    });
    return record;
  }
  const source = await getTourType(tourType.id);
  if (!source) return null;
  const record = await putTourType({
    ...source,
    placeIds: [...(source.placeIds ?? []), place.id],
    updatedAt: new Date().toISOString(),
  });
  setState({
    tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
    mapPreview: getState().mapPreview?.stops ? await buildPreview(record) : getState().mapPreview,
  });
  return record;
}

/** Lecture directe d'une tournée (normale ou ponctuelle) depuis le serveur, sans cache liste. */
async function getTourTypeDetailServeur(id) {
  if (!id) return null;
  try {
    const data = await apiRequest('tourtypes.get', { id: String(id) });
    const tt = data?.tourtype;
    if (!tt) return null;
    const places = Array.isArray(tt.places) ? tt.places : [];
    return {
      id: String(tt.id),
      name: String(tt.nom),
      nom: String(tt.nom),
      ponctuelle: Boolean(tt.ponctuelle),
      places,
      placeIds: places.map((place) => String(place.id)),
      archivedPlaceIds: [],
      skippedToday: [],
      lastLoadedAt: null,
      createdAt: String(tt.id),
      updatedAt: String(tt.id),
      entrepriseId: null,
    };
  } catch (error) {
    if (error?.status === 404 || error?.code === 'TOURTYPE_NOT_FOUND') {
      return null;
    }
    throw error;
  }
}

export async function renameTourType(tourType, name) {
  // V1.2 M4b : compte connecté = renommage sur le serveur (tourtypes.save),
  // puis rafraîchissement. Sans compte : carnet local (V1.1 inchangé).
  const nom = String(name ?? '').trim() || tourType.name;
  if (getUtilisateur() !== null) {
    try {
      const data = await apiRequest('tourtypes.save', { tourtype: { id: tourType.id, nom, places: [] } });
      const { chargerTourtypesEntreprise } = await import('./v11.js');
      await chargerTourtypesEntreprise(true);
      invaliderVuesTourtypes();
      return { ...tourType, name: data?.tourtype?.nom ?? nom };
    } catch (error) {
      const { show } = await import('./ui/island.js');
      show({ icon: 'warning', title: error?.message ?? 'Renommage impossible', duration: 4000 });
      return null;
    }
  }
  const source = await getTourType(tourType.id);
  if (!source) return null;
  return putTourType({ ...source, name: nom, updatedAt: new Date().toISOString() });
}

/** Suppression confirmée par l'appelant ; l'historique garde le nom. */
export async function removeTourType(tourType) {
  // V1.2 M4b : compte connecté = suppression sur le serveur (tourtypes.delete),
  // puis rafraîchissement de la liste entreprise. Sans compte : carnet local.
  if (getUtilisateur() !== null) {
    try {
      await apiRequest('tourtypes.delete', { id: tourType.id });
    } catch (error) {
      const { show } = await import('./ui/island.js');
      show({ icon: 'warning', title: error?.message ?? 'Suppression impossible', duration: 4000 });
      return false;
    }
    const { chargerTourtypesEntreprise } = await import('./v11.js');
    await chargerTourtypesEntreprise(true);
    invaliderVuesTourtypes();
  } else {
    await deleteTourType(tourType.id);
  }
  if (getState().loadedTourType?.id === tourType.id) {
    setState({ loadedTourType: null });
  }
  await openTourTypes();
  return true;
}

/** Statistiques d'une tournée type depuis l'historique (durée moyenne, dernière date). */
export async function tourTypeStats(tourType) {
  const { listTours } = await import('./history-store.js');
  const tours = (await listTours()).filter((tour) => tour.tourTypeId === tourType.id);
  const durations = tours
    .map((tour) => Number(tour.totals?.plannedDurationS) || 0)
    .filter((value) => value > 0);
  const last = tours[0] ?? null;
  return {
    count: tours.length,
    averageDurationS: durations.length > 0
      ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
      : null,
    lastStartedAt: last?.startedAt ?? null,
  };
}

/**
 * V1.2 Design LG — « Optimiser l'ordre » d'une tournée type : `optimize` sur
 * ses lieux, puis `tourtypes.save` dans l'ordre renvoyé. Aucun autre changement.
 * Renvoie la nouvelle liste d'identifiants, ou null si erreur.
 */
export async function optimiserOrdreTourType(tourType, options = {}) {
  if (getUtilisateur() === null) {
    show({ icon: 'warning', tone: 'error', title: 'Optimisation impossible : session expirée', duration: 4000 });
    return null;
  }
  const state = getState();
  const bouton = options?.bouton ?? null;
  const conteneurVerrou = options?.conteneurVerrou ?? null;
  const deverrouillerBouton = verrouillerBoutonActivite(bouton, 'Optimisation…');
  if (conteneurVerrou) conteneurVerrou.classList.add('tt-optimizing-lock');
  let capsule = null;
  const timeout = creerTimeoutAbort(20_000);
  try {
    const detail = await getTourTypeDetailServeur(tourType?.id);
    if (!detail) {
      show({ icon: 'warning', tone: 'error', title: 'Optimisation impossible : tournée introuvable, actualisez la page', duration: 4000 });
      return null;
    }
    const places = (detail.places ?? []).filter((item) => !item?.archive).map((item) => ({ ...item, archive: false }));
    if (places.length < 2) {
      show({ icon: 'warning', tone: 'error', title: 'Optimisation impossible : au moins 2 points requis', duration: 4000 });
      return null;
    }
    const sansPosition = places.filter((p) =>
      p.lat === null || p.lat === undefined || p.lng === null || p.lng === undefined
      || !Number.isFinite(Number(p.lat)) || !Number.isFinite(Number(p.lng))
      || (Number(p.lat) === 0 && Number(p.lng) === 0)
    );
    if (sansPosition.length > 0) {
      show({
        icon: 'warning',
        tone: 'error',
        title: `Optimisation impossible : ${sansPosition.length} point${sansPosition.length > 1 ? 's' : ''} sans position, corrigez leur adresse`,
        duration: 4000,
      });
      return null;
    }
    const reglages = getEntreprise()?.reglages ?? null;
    const depot = Number.isFinite(reglages?.depotLat) && Number.isFinite(reglages?.depotLng)
      ? { lat: reglages.depotLat, lng: reglages.depotLng }
      : (state.settings?.depot ?? state.depot);
    if (!depot || !Number.isFinite(Number(depot.lat)) || !Number.isFinite(Number(depot.lng ?? depot.lon))) {
      show({ icon: 'warning', tone: 'error', title: 'Optimisation impossible : aucun dépôt défini', duration: 4000 });
      return null;
    }
    const settings = state.settings ?? {};
    capsule = afficherCapsuleActivite({
      titre: 'Optimisation de l’ordre…',
      detail: `${places.length} point${places.length > 1 ? 's' : ''} · calcul avec le trafic`,
    });
    const result = await apiRequest('optimize', {
      depot: { lat: Number(depot.lat), lng: Number(depot.lng ?? depot.lon) },
      stops: places.map((place) => ({
        id: String(place.id),
        label: place.nom,
        lat: place.lat,
        lng: place.lng,
        placeId: place.id,
        serviceS: 1200,
        service_min: 12,
        window: place.creneau_debut || place.creneau_fin
          ? { start: place.creneau_debut ?? null, end: place.creneau_fin ?? null }
          : null,
      })),
      depart_at: plannedDeparture(new Date(), settings.departTime),
      service_s: places.map(() => 1200),
      leg_factors: {},
      return_to_depot: true,
    }, { signal: timeout.signal });
    const parId = new Map(places.map((place) => [String(place.id), place]));
    const ordre = (result.stops ?? [])
      .map((stop) => parId.get(String(stop.id)))
      .filter(Boolean);
    if (ordre.length !== places.length) {
      await capsule.fermer();
      show({ icon: 'warning', tone: 'error', title: 'Optimisation impossible : réponse serveur incomplète', duration: 4000 });
      return null;
    }
    await apiRequest('tourtypes.save', {
      tourtype: { id: detail.id, nom: detail.nom || tourType.name, places: ordre },
    }, { signal: timeout.signal });
    invaliderVuesTourtypes();
    const { chargerTourtypesEntreprise } = await import('./v11.js');
    await chargerTourtypesEntreprise(true);
    const record = { ...detail, places: ordre, placeIds: ordre.map((place) => String(place.id)) };
    setState({
      tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
      mapPreview: getState().mapPreview?.stops ? await buildPreview(record) : getState().mapPreview,
      // Distance réelle renvoyée par `optimize`, affichée si elle est connue.
      tourTypeDistanceM: { id: detail.id, distanceM: Number(result.distance) || 0 },
    });
    await capsule.succes('Ordre optimisé');
    return record.placeIds;
  } catch (error) {
    await capsule?.fermer();
    if (timeout.estTimeout() || error?.name === 'AbortError') {
      show({ icon: 'warning', tone: 'error', title: 'Optimisation trop longue, réessayez', duration: 4500 });
      return null;
    }
    const raison = error?.message || 'Service de routage indisponible';
    show({ icon: 'warning', tone: 'error', title: `Optimisation impossible : ${raison}`, duration: 4500 });
    return null;
  } finally {
    timeout.nettoyer();
    if (conteneurVerrou) conteneurVerrou.classList.remove('tt-optimizing-lock');
    deverrouillerBouton();
  }
}

/** Enregistre un ordre manuel des points d'une tournée type et met à jour l'aperçu carte. */
export async function sauvegarderOrdreTourType(tourType, orderedIds, placesSource = null) {
  const cleanIds = orderedIds.map((id) => String(id));
  const record = { ...tourType, placeIds: cleanIds };
  setState({
    tourTypeDetail: getState().tourTypeDetail?.id === record.id ? record : getState().tourTypeDetail,
    mapPreview: await buildPreview(record),
  });
  if (getUtilisateur() === null) {
    await putTourType(record);
    return cleanIds;
  }
  const capsule = afficherCapsuleActivite({
    titre: 'Enregistrement de l’ordre…',
    detail: `${cleanIds.length} point${cleanIds.length > 1 ? 's' : ''}`,
  });
  try {
    const detail = placesSource ? { places: placesSource, nom: tourType.name } : await getTourTypeDetailServeur(tourType.id);
    const byId = new Map((detail?.places ?? []).map((p) => [String(p.id), p]));
    const places = cleanIds.map((id) => byId.get(id)).filter(Boolean).map((p) => ({ ...p, archive: false }));
    if (places.length !== cleanIds.length) {
      await capsule.fermer();
      return null;
    }
    await apiRequest('tourtypes.save', { tourtype: { id: tourType.id, nom: detail?.nom || tourType.name, places } });
    invaliderVuesTourtypes();
    const { chargerTourtypesEntreprise } = await import('./v11.js');
    await chargerTourtypesEntreprise(true);
    await capsule.succes('Ordre enregistré');
    return cleanIds;
  } catch (err) {
    await capsule.fermer();
    throw err;
  }
}
