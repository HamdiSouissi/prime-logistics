// V1.1 L6 — Import Excel / CSV : lecture serveur, localisation ligne par ligne
// (carnet puis IGN/Photon, petite pause entre les appels), écran « Vérifier l'import ».
import { apiRequest } from './api.js';
import { getUtilisateur } from './auth.js';
import { SCREENS, getState, setState } from './state.js';
import { getPlaces, matchPlaces, distanceMeters, putPlace, makeId } from './storage.js';
import { show } from './ui/island.js';
import { splitLabel } from './ui/clarte.js';
import { normalizeContact, normalizePlaceName, proposePlaceName } from './v11.js';

const PAUSE_MS = 250;
const CLOSE_RADIUS_M = 50;

const environment = document.body.dataset.env === 'prod' ? 'prod' : 'dev';

/** Ouvre le sélecteur de fichier puis lance l'import. */
export function pickImportFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) void startImport(file);
  };
  input.click();
}

/** Télécharge le modèle (CSV ; XLSX si ZipArchive est actif côté serveur). */
export async function downloadModel(format) {
  try {
    // POST JSON comme toute action API (OriginGuard + audit SEC-08).
    const response = await fetch(`api/?action=model&format=${encodeURIComponent(format)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PrimeLogistics' },
      body: '{}',
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const { showToast } = await import('./ui/toast.js');
      showToast(body?.error?.message ?? 'Modèle indisponible.');
      return;
    }
    await saveDownload(response);
  } catch {
    const { showToast } = await import('./ui/toast.js');
    showToast('Modèle indisponible.');
  }
}

/** Enregistre la réponse binaire comme fichier téléchargé. */
async function saveDownload(response) {
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = match?.[1] ?? 'export.csv';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Export CSV / Excel : demande la mise en forme au serveur puis télécharge. */
export async function exportRows(format, table, filename) {
  const { showToast } = await import('./ui/toast.js');
  try {
    const response = await fetch('api/?action=export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PrimeLogistics' },
      body: JSON.stringify({ format, table, filename }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      showToast(body?.error?.message ?? 'Export indisponible.');
      return false;
    }
    await saveDownload(response);
    return true;
  } catch {
    showToast('Export indisponible : vous êtes hors ligne.');
    return false;
  }
}

/** Demande un format à l'utilisateur (CSV ou Excel) puis exporte. */
export async function exportRowsWithFormatPicker(table, filename, { showToast }) {
  const { openActionSheet } = await import('./ui/action-sheet.js');
  return new Promise((resolve) => {
    openActionSheet({
      title: 'Exporter',
      build(body, close) {
        const csv = elButton('CSV', async () => {
          close();
          resolve(await exportRows('csv', table, `${filename}.csv`));
        });
        const xlsx = elButton('Excel', async () => {
          close();
          resolve(await exportRows('xlsx', table, `${filename}.xlsx`));
        });
        body.append(csv, xlsx);
      },
    });
  });
}

function elButton(text, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn--secondary btn--block';
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
}

/**
 * Lit le fichier, normalise côté serveur, localise chaque ligne puis
 * affiche « Vérifier l'import ». Les données restent sur le téléphone :
 * aucune ligne n'est enregistrée avant la confirmation finale.
 */
export async function startImport(file) {
  const { showToast } = await import('./ui/toast.js');
  if (file.size > 2 * 1024 * 1024) {
    showToast('Le fichier dépasse 2 Mo.');
    return;
  }
  show({ icon: 'info', title: 'Lecture du fichier…', duration: 12000 });
  // Barre de progression de l'écran Importer : phase d'envoi/lecture (durée inconnue).
  setState({ importProgress: { filename: file.name, phase: 'lecture', done: 0, total: 0 } });
  let payload;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    payload = await apiRequest('import', {
      filename: file.name,
      data: btoa(binary),
    });
  } catch (error) {
    show({ icon: 'close', title: 'Import impossible', detail: error.message ?? '', duration: 4000 });
    setState({ importProgress: null });
    showToast(error?.message ? `Import impossible : ${error.message}` : 'Import impossible.');
    return;
  }

  const places = await getPlaces();
  const depot = getState().depot;
  const rows = [];
  let index = 0;
  for (const row of payload.rows) {
    index += 1;
    show({ icon: 'info', title: `Localisation ${index}/${payload.rows.length}`, duration: 12000 });
    setState({ importProgress: { filename: payload.filename ?? file.name, phase: 'localisation', done: index - 1, total: payload.rows.length } });
    rows.push({ ...row, ...(await locateRow(row, places, depot)) });
    await pause(PAUSE_MS);
  }

  const found = rows.filter((row) => row.status === 'found').length;
  show({ icon: 'check', title: `${found} point${found > 1 ? 's' : ''} localisé${found > 1 ? 's' : ''}`, duration: 2500 });
  const tourName = payload.rows.find((row) => row.tour)?.tour ?? null;
  setState({ importProgress: { filename: payload.filename ?? file.name, phase: 'localisation', done: rows.length, total: rows.length } });
  setState({
    screen: SCREENS.IMPORTREVIEW,
    importProgress: null,
    importReview: {
      filename: payload.filename,
      rowCount: payload.count,
      tourName,
      rows,
    },
    fitToken: getState().fitToken + 1,
  });
}

async function pause(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Localise une ligne : carnet d'abord, puis recherche réseau.
 * @returns {Promise<{status:'found'|'doubtful'|'missing', place?:object, options?:Array, reason?:string}>}
 */
async function locateRow(row, places, depot) {
  // V1.1.2 D3 : une ligne sans nom est « douteuse », avec un nom proposé à valider.
  if (!normalizePlaceName(row.name ?? row.nom)) {
    const proposedName = proposePlaceName({ label: row.address, type: row.type, enseigne: row.enseigne });
    return { status: 'doubtful', proposedName, reason: 'nom manquant' };
  }
  // Carnet : correspondance instantanée à moins de 50 m.
  const local = matchPlaces(places, row.address, 3);
  if (local.length > 0) {
    const best = local[0];
    const labelParts = row.address.split(',');
    const city = labelParts[labelParts.length - 1]?.trim() ?? '';
    const sameArea = !city || (best.secondary ?? '').includes(city) || (best.label ?? '').includes(city);
    if (local.length === 1 && sameArea) {
      return { status: 'found', place: best };
    }
    if (local.length > 1 && distanceMeters(local[0], local[1]) < CLOSE_RADIUS_M) {
      return { status: 'found', place: best };
    }
    return { status: 'doubtful', options: local, reason: 'plusieurs adresses proches dans le carnet' };
  }

  try {
    const data = await apiRequest('resolve_address', {
      query: row.address,
      ...(depot ? { depot: { lat: depot.lat, lng: depot.lng } } : {}),
    });
    const results = (data.results ?? []).filter((item) => Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng)));
    if (results.length === 0) {
      return { status: 'missing', reason: 'introuvable' };
    }
    const hasNumber = /\d/.test(row.address);
    if (results.length === 1) {
      if (!hasNumber) {
        return { status: 'doubtful', options: results, reason: 'numéro manquant' };
      }
      return { status: 'found', place: toPlace(row, results[0]) };
    }
    // Plusieurs résultats très proches (rue / numéro) : un seul point réel.
    if (results.slice(1).every((item) => distanceMeters(results[0], item) < CLOSE_RADIUS_M)) {
      return { status: 'found', place: toPlace(row, results[0]) };
    }
    return {
      status: 'doubtful',
      options: results,
      reason: `${results.length} résultats possibles`,
    };
  } catch {
    return { status: 'missing', reason: 'recherche indisponible' };
  }
}

function toPlace(row, result) {
  return {
    id: result.placeId ?? null,
    nom: normalizePlaceName(row.name ?? row.nom),
    label: result.full_label || result.label || row.address,
    secondary: result.secondary ?? '',
    ...normalizeContact(row),
    lat: Number(result.lat),
    lng: Number(result.lng),
  };
}

/** « Choisir › » : valide l'un des résultats proposés pour une ligne douteuse. */
export async function chooseImportResult(rowIndex, place) {
  const review = getState().importReview;
  if (!review) return;
  const rows = review.rows.map((row, index) => (index === rowIndex ? { ...row, status: 'found', place } : row));
  setState({ importReview: { ...review, rows } });
}

/** « Corriger › » : ouvre la popup « Ajouter un point » pré-remplie pour la ligne. */
export async function correctImportRow(rowIndex) {
  const review = getState().importReview;
  const row = review?.rows?.[rowIndex];
  if (!row) return;
  const { openAddPoint } = await import('./screens/addpoint.js');
  await openAddPoint({
    context: 'import',
    importIndex: rowIndex,
    initialQuery: row.address,
    initialName: row.name || row.proposedName || '',
    initialContact: normalizeContact(row),
    preset: { type: row.type, enseigne: row.enseigne, window: row.window_start || row.window_end ? { start: row.window_start, end: row.window_end } : null },
  });
}

/** « Voir la liste › » : déplie les points localisés. */
export function toggleFoundList() {
  const review = getState().importReview;
  if (!review) return;
  setState({ importReview: { ...review, showFound: !review.showFound } });
}

/** « Ajouter N points » : crée/complète les tournées types ou complète le jour. */
export async function confirmImport() {
  const review = getState().importReview;
  if (!review) return;
  const valid = review.rows.filter((row) => row.status === 'found' && row.place);
  if (valid.length === 0) return;

  const placed = [];
  for (const row of valid) {
    const { place, isNew } = await rememberImportPlace(row);
    placed.push({ row, place, isNew });
  }

  if (!review.tourName) {
    // Sans colonne « Tournée » : ajout à la tournée du jour.
    const state = getState();
    const stops = state.stops ?? [];
    const existing = stops.find((stop) => placed.some((item) => samePoint(item.place, stop)));
    const additions = placed
      .filter((item) => !stops.some((stop) => samePoint(item.place, stop)))
      .map((item) => ({
        id: makeId(),
        placeId: item.place.id,
        label: item.place.label,
        secondary: item.place.secondary ?? '',
        lat: item.place.lat,
        lng: item.place.lng,
        type: item.row.type,
        enseigne: item.row.enseigne,
        window: item.row.window_start || item.row.window_end
          ? { start: item.row.window_start, end: item.row.window_end }
          : null,
      }));
    setState({
      stops: [...stops, ...additions],
      tour: null,
      importReview: null,
      screen: SCREENS.HOME,
      fitToken: getState().fitToken + 1,
    });
    show({ icon: 'check', title: `${additions.length} point${additions.length > 1 ? 's' : ''} ajouté${additions.length > 1 ? 's' : ''} à la tournée`, duration: 3500 });
    return;
  }

  // V1.2 M7 : compte connecté, les tournées types et les lieux sont écrits sur le serveur (admin, dispatcher).
  const utilisateur = getUtilisateur();
  if (utilisateur !== null) {
    if (!['admin', 'dispatcher'].includes(utilisateur.role)) {
      show({ icon: 'warning', title: 'Import réservé à l\'administrateur et au dispatcher', duration: 6000 });
      return;
    }
    const { getTourTypesAffichage: listerServeur, resolveTourTypePlaces: lieuxDe } = await import('./v11.js');
    const serveur = new Map((await listerServeur()).map((record) => [record.name, record]));
    const groupesServeur = new Map();
    for (const item of placed) {
      const name = item.row.tour ?? review.tourName ?? 'Tournée';
      if (!groupesServeur.has(name)) groupesServeur.set(name, []);
      groupesServeur.get(name).push(item);
    }
    let ajoutesServeur = 0;
    for (const [name, items] of groupesServeur) {
      const existant = serveur.get(name) ?? null;
      const dejaLa = existant ? await lieuxDe(existant) : [];
      const nouveaux = items.filter((item) => !dejaLa.some((place) => place && samePoint(item.place, place)));
      ajoutesServeur += nouveaux.length;
      await apiRequest('tourtypes.save', {
        tourtype: {
          id: existant?.id ?? null,
          nom: name,
          places: [
            ...dejaLa.filter(Boolean).map((place) => ({ ...place, archive: false })),
            ...nouveaux.map(({ place }) => ({
              id: null,
              nom: String(place.label || place.nom || 'Point').slice(0, 60),
              adresse: place.secondary ?? null,
              lat: place.lat,
              lng: place.lng,
            })),
          ],
        },
      });
    }
    setState({ importReview: null, screen: SCREENS.TOURTYPES, fitToken: getState().fitToken + 1 });
    show({ icon: 'check', title: `${ajoutesServeur} point${ajoutesServeur > 1 ? 's' : ''} ajouté${ajoutesServeur > 1 ? 's' : ''} aux tournées types`, duration: 3500 });
    return;
  }

  // Une tournée type par nom de la colonne « Tournée », sans doublon de lieu.
  const { getTourTypesAffichage, putTourType } = await import('./v11.js');
  const { resolveTourTypePlaces } = await import('./v11.js');
  const tourTypes = await getTourTypesAffichage();
  const byName = new Map(tourTypes.map((record) => [record.name, record]));
  const groups = new Map();
  for (const item of placed) {
    const name = item.row.tour ?? review.tourName ?? 'Tournée';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  let addedCount = 0;
  for (const [name, items] of groups) {
    const existing = byName.get(name) ?? null;
    const source = existing ?? { id: makeId(), name, placeIds: [], skippedToday: [], archivedPlaceIds: [] };
    const current = existing ? await resolveTourTypePlaces(source) : [];
    const placeIds = [...(source.placeIds ?? [])];
    for (const item of items) {
      if (current.some((place) => place && samePoint(item.place, place))) continue;
      if (placeIds.includes(item.place.id)) continue;
      placeIds.push(item.place.id);
      addedCount += 1;
    }
    await putTourType({ ...source, placeIds, updatedAt: new Date().toISOString() });
  }
  setState({ importReview: null, screen: SCREENS.TOURTYPES, fitToken: getState().fitToken + 1 });
  show({ icon: 'check', title: `${addedCount} point${addedCount > 1 ? 's' : ''} ajouté${addedCount > 1 ? 's' : ''} aux tournées types`, duration: 3500 });
}

function samePoint(a, b) {
  return Number.isFinite(Number(a?.lat)) && Number.isFinite(Number(b?.lat))
    && Math.abs(Number(a.lat) - Number(b.lat)) * 111000 < CLOSE_RADIUS_M
    && Math.abs(Number(a.lng) - Number(b.lng)) * 78000 < CLOSE_RADIUS_M;
}

/** Enregistre le lieu dans le carnet avec type/enseigne/créneau de la ligne. */
async function rememberImportPlace(row) {
  const place = {
    ...(row.place?.id ? { id: row.place.id } : {}),
    label: row.place?.label || row.name,
    secondary: row.place?.secondary ?? '',
    lat: Number(row.place?.lat),
    lng: Number(row.place?.lng),
    source: row.place?.source || 'import',
  };
  const { rememberPlace } = await import('./storage.js');
  const saved = await rememberPlace(place);
  // V1.1.2 D3 : nom (obligatoire, éventuellement corrigé) et contact de la ligne importée.
  const nom = normalizePlaceName(row.place?.nom || row.name || row.proposedName);
  const contact = normalizeContact({
    telephone: row.place?.telephone || row.telephone,
    email: row.place?.email || row.email,
    informations: row.place?.informations || row.informations,
  });
  await putPlace({
    ...saved.place,
    nom,
    numero: row.place?.numero || row.numero || null,
    ...contact,
    type: row.type,
    enseigne: row.enseigne,
    window: row.window_start || row.window_end ? { start: row.window_start, end: row.window_end } : null,
  });
  return { place: { ...saved.place, id: saved.place.id ?? makeId() }, isNew: saved.isNew };
}

/**
 * Table d'export de l'historique (lot L8 : colonnes contractuelles).
 * @param {Array<object>} tours Tournées terminées de l'historique.
 * @param {Map} placesById Carnet des lieux par identifiant.
 * @param {{chauffeur?: boolean}} options « Chauffeur » en dernière colonne (export de compte).
 * @returns {Array<Array<string>>} Table (en-tête + une ligne par arrêt).
 */
export function historyExportTable(tours, placesById = new Map(), options = {}) {
  const headers = [
    'Date', 'Tournée', 'Ordre', 'Nom', 'numero', 'Adresse', 'Type', 'Enseigne',
    'Créneau', 'Arrivée prévue', 'Arrivée réelle', 'Fin sur place',
    'Statut', 'Motif d\'échec', 'Retard (min)', 'Téléphone', 'E-mail', 'Informations',
  ];
  if (options.chauffeur) headers.push('Chauffeur');
  const rows = [headers];
  for (const tour of Array.isArray(tours) ? tours : []) {
    for (const stop of Array.isArray(tour?.stops) ? tour.stops : []) {
      const planned = tour?.plan?.stops?.find((item) => item.id === stop.id) ?? null;
      const known = stop.placeId ? placesById.get(String(stop.placeId)) ?? null : null;
      const eta = stop.etaAt ?? planned?.etaAt ?? '';
      const arrival = stop.arrivedAt ?? '';
      const done = stop.doneAt ?? stop.failedAt ?? '';
      const delayMin = computeDelayMin(eta, arrival);
      rows.push([
        dayLabelDate(tour.startedAt ?? tour.createdAt),
        tour.tourTypeName ?? 'Tournée du jour',
        String(stop.order ?? ''),
        stop.nom || known?.nom || splitLabel(stop.label ?? '')[0],
        stop.numero || known?.numero || '',
        stop.label ?? '',
        (known?.type ?? stop.type) === 'boutique' ? 'Boutique' : 'Magasin',
        known?.enseigne ?? stop.enseigne ?? '',
        windowText(known?.window ?? stop.window),
        timeLabel(eta),
        timeLabel(arrival),
        timeLabel(done),
        statusLabel(stop.status),
        stop.failReason ?? '',
        delayMin > 0 ? String(delayMin) : '',
        stop.telephone || known?.telephone || '',
        stop.email || known?.email || '',
        stop.informations || known?.informations || '',
        ...(options.chauffeur ? [tour.chauffeur_nom ?? ''] : []),
      ]);
    }
  }
  return rows;
}

function computeDelayMin(eta, arrival) {
  const planned = Date.parse(eta ?? '');
  const actual = Date.parse(arrival ?? '');
  if (!Number.isFinite(planned) || !Number.isFinite(actual)) return 0;
  return Math.max(0, Math.round((actual - planned) / 60000));
}

function dayLabelDate(iso) {
  const date = new Date(iso ?? '');
  if (!Number.isFinite(date.getTime())) return '';
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

function timeLabel(iso) {
  const date = new Date(iso ?? '');
  if (!Number.isFinite(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function windowText(win) {
  if (!win || (!win.start && !win.end)) return '';
  return `${win.start ?? ''}${win.end ? `–${win.end}` : ''}`;
}

function statusLabel(status) {
  return { done: 'Livrée', failed: 'Échec', skipped: 'Passé' }[status] ?? '';
}
