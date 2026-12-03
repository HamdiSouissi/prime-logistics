// V1.1 — Actions des tournées types : charger, créer, sauter/retirer, renommer, supprimer.
// Les lieux restent dans le carnet ; « retirer » archive le point dans la tournée type.
import {
  clearPlaces, getPlaces, makeId, rememberPlace,
} from './storage.js';
import {
  deleteTourType, getTourType, getTourTypes, putTourType, resolveTourTypePlaces,
} from './v11.js';
import { SCREENS, getState, setState } from './state.js';
import { enseigneColor, placeContact } from './v11.js';
import { show } from './ui/island.js';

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
async function buildPreview(tourType = null) {
  const state = getState();
  const depot = state.settings?.depot ?? state.depot;
  const source = tourType ?? state.loadedTourType ?? null;
  if (!source) {
    return { depot, stops: [], skipped: [] };
  }
  const resolved = await resolveTourTypePlaces(source);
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
      skipped: skipped.has(place.id),
      order: (byId.get(place.id) ?? 0) + 1,
    }));
  return { depot, stops, skipped: [...skipped] };
}

/** Écran « Tournées types » : la carte suit la dernière tournée chargée. */
export async function openTourTypes() {
  setState({ screen: SCREENS.TOURTYPES, fitToken: getState().fitToken + 1 });
  const last = getState().loadedTourType;
  setState({ mapPreview: await buildPreview(last) });
}

/** Détail d'une tournée type. */
export async function openTourTypeDetail(id) {
  const tourType = await getTourType(id);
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

/** Nouvelle tournée type « Tournée N » puis ouverture du détail vide. */
export async function createTourType(name) {
  const existing = await getTourTypes();
  const record = await putTourType({ id: makeId(), name });
  void existing;
  await openTourTypeDetail(record.id);
  show({ icon: 'check', title: `${record.name} créée`, duration: 3000 });
  return record;
}

/**
 * Charge une tournée type dans la liste du jour (points non sautés), réinitialise
 * les sauts du jour, note le chargement, puis lance le calcul.
 */
export async function loadTourType(tourType) {
  const record = tourType.id === (getState().tourTypeDetail?.id) ? getState().tourTypeDetail : tourType;
  const source = await getTourType(record.id);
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

/** « Pas aujourd'hui » : le point sauté revient à la prochaine tournée. */
export async function skipTourTypePlaceToday(tourType, placeId) {
  const source = await getTourType(tourType.id);
  if (!source) return;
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
  const source = await getTourType(tourType.id);
  if (!source) return;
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
  const source = await getTourType(tourType.id);
  if (!source) return;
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
  const source = await getTourType(tourType.id);
  if (!source) return;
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

export async function renameTourType(tourType, name) {
  const source = await getTourType(tourType.id);
  if (!source) return null;
  return putTourType({ ...source, name: String(name ?? '').trim() || source.name, updatedAt: new Date().toISOString() });
}

/** Suppression confirmée par l'appelant ; l'historique garde le nom. */
export async function removeTourType(tourType) {
  await deleteTourType(tourType.id);
  if (getState().loadedTourType?.id === tourType.id) {
    setState({ loadedTourType: null });
  }
  await openTourTypes();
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
