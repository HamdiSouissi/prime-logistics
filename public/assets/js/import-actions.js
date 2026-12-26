// V1.1 L6 — Import Excel / CSV : lecture serveur, localisation ligne par ligne
// (carnet puis IGN/Photon, petite pause entre les appels), écran « Vérifier l'import ».
import { apiRequest } from './api.js';
import { getUtilisateur } from './auth.js';
import { SCREENS, getState, setState } from './state.js';
import { getPlaces, putPlace, makeId, normalizeSearchKey } from './storage.js';
import { show } from './ui/island.js';
import { splitLabel } from './ui/clarte.js';
import { normalizeContact, normalizePlaceName, proposePlaceName } from './v11.js';
import { libelleTypePoint, estOuvert, libelleActivite, motUnite, uniteActivite } from './activite-config.js';
import { dateLocaleIso } from './ui/format.js';

const LOT = 10;
const ESSAIS_429 = 3;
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

  // V1.7.0.1 : une ligne = un colis ; on localise une fois par destinataire.
  const avecColis = estOuvert('unites') && payload.rows.some((row) => row.code_colis || row.code_erreur);
  const lignes = avecColis ? regrouperColis(payload.rows) : payload.rows;
  if (avecColis && lignes.length > 500) {
    const message = '500 destinataires au plus par fichier. Séparez-le en deux.';
    show({ icon: 'close', title: message, duration: 6000 });
    setState({ importProgress: null });
    showToast(message);
    return;
  }
  const rows = await localiserLignes(lignes, (done) => {
    show({ icon: 'info', title: `Localisation ${done}/${lignes.length}`, duration: 12000 });
    setState({ importProgress: { filename: payload.filename ?? file.name, phase: 'localisation', done, total: lignes.length } });
  });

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
      avecColis,
      zonesEnErreur: avecColis ? payload.rows.filter((row) => 'zone' in row && !row.zone)
        .map((row) => ({ code: row.code_colis || '—', nom: row.name || row.address, saisie: row.zone_saisie ?? '' })) : [],
      codesEnErreur: avecColis ? payload.rows.filter((row) => row.code_erreur)
        .map((row) => ({ nom: row.name || row.address, message: row.code_erreur })) : [],
      dateColis: avecColis ? demainIso() : null,
    },
    fitToken: getState().fitToken + 1,
  });
}

function demainIso() {
  return dateLocaleIso(1);
}

/** Regroupe les lignes de même nom et même adresse : un point, sa liste de colis. */
function regrouperColis(rows) {
  const groupes = new Map();
  for (const row of rows) {
    const cle = `${cleAdresse(row.name)}|${cleAdresse(row.address)}`;
    let groupe = groupes.get(cle);
    if (!groupe) {
      groupe = { ...row, colis: [] };
      groupes.set(cle, groupe);
    }
    // Zone inconnue : le bac est écarté et listé en erreur sur l'écran d'import.
    if ('zone' in row && !row.zone) continue;
    // Code illisible : la palette n'est pas ajoutée, le point si.
    if (row.code_erreur) continue;
    groupe.colis.push({
      code: row.code_colis ?? '', libelle: row.contenu ?? '', poids_g: row.poids_g ?? null,
      ...('zone' in row ? { zone: row.zone, surveille: Boolean(row.surveille) } : {}),
    });
  }
  return [...groupes.values()];
}

async function pause(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Adresse complète comparable : sans accents, casse, ponctuation ni abréviations. */
function cleAdresse(value) {
  return normalizeSearchKey(value);
}

/** Lieu du carnet dont l'adresse complète (numéro, rue, code postal) est identique. */
function lieuIdentique(places, address) {
  const cle = cleAdresse(address);
  if (!/^\d/.test(cle) || !/\b\d{5}\b/.test(cle)) return null;
  return places.find((place) => !place.archive && !place.archivedAt && [
    place.label,
    place.secondary,
    place.adresse,
    `${place.label ?? ''} ${place.secondary ?? ''}`,
  ].some((value) => cleAdresse(value) === cle)
    && Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng))) ?? null;
}

function toPlace(row, adresse, lat, lng) {
  return {
    nom: normalizePlaceName(row.name ?? row.nom),
    label: adresse,
    secondary: '',
    ...normalizeContact(row),
    lat: Number(lat),
    lng: Number(lng),
  };
}

/** Résultat d'une ligne à partir de la réponse du serveur. */
function classerLigne(row, reponse) {
  const nomme = Boolean(normalizePlaceName(row.name ?? row.nom));
  const proposedName = nomme ? undefined : proposePlaceName({ label: row.address, type: row.type, enseigne: row.enseigne });
  if (!reponse || reponse.statut === 'erreur') {
    return { status: 'unchecked', reason: 'non vérifiée', proposedName };
  }
  if (reponse.statut === 'introuvable') return { status: 'missing', reason: 'introuvable', proposedName };
  const position = reponse.position;
  const place = position ? toPlace(row, position.adresse, position.lat, position.lng) : null;
  if (!nomme) return { status: 'doubtful', reason: 'nom manquant', proposedName, place };
  if (reponse.statut === 'trouvee' && place) return { status: 'found', place };
  return { status: 'doubtful', reason: reponse.raison ?? 'à vérifier' };
}

/** Appel d'un lot ; sur 429 on attend puis on réessaie, 3 fois au plus. */
async function appelerLot(lignes) {
  for (let essai = 0; ; essai += 1) {
    try {
      const data = await apiRequest('import.localiser', { lignes });
      return new Map((data.lignes ?? []).map((item) => [item.cle, item]));
    } catch (error) {
      if (error?.status !== 429 || essai >= ESSAIS_429) return new Map();
      // Le serveur borne la fenêtre à une minute : on patiente de plus en plus.
      await pause(15_000 * (essai + 1));
    }
  }
}

/**
 * Localise des lignes par lots de 10. Le carnet ne sert que pour une adresse
 * complète identique, et l'on n'en reprend que les coordonnées.
 */
async function localiserLignes(source, onProgress = () => {}) {
  const places = await getPlaces();
  const rows = source.map((row) => ({ ...row }));
  const aChercher = [];
  rows.forEach((row, index) => {
    const connu = row.lat == null ? lieuIdentique(places, row.address) : null;
    if (connu && normalizePlaceName(row.name ?? row.nom)) {
      Object.assign(row, { status: 'found', place: toPlace(row, row.address, connu.lat, connu.lng) });
    } else if (String(row.address ?? '').trim().length < 3) {
      Object.assign(row, { status: 'missing', reason: 'adresse vide', proposedName: row.name ? undefined : proposePlaceName(row) });
    } else {
      aChercher.push(index);
    }
  });
  let faites = rows.length - aChercher.length;
  for (let debut = 0; debut < aChercher.length; debut += LOT) {
    onProgress(faites);
    const lot = aChercher.slice(debut, debut + LOT);
    const reponses = await appelerLot(lot.map((index) => ({
      cle: String(index),
      adresse: rows[index].address,
      lat: rows[index].lat ?? null,
      lng: rows[index].lng ?? null,
    })));
    for (const index of lot) Object.assign(rows[index], classerLigne(rows[index], reponses.get(String(index))));
    faites += lot.length;
  }
  onProgress(faites);
  return rows;
}

/** Relance uniquement les lignes « Non vérifiée ». */
export async function retryUncheckedRows() {
  const review = getState().importReview;
  if (!review || review.retrying) return;
  const indexes = review.rows.flatMap((row, index) => (row.status === 'unchecked' ? [index] : []));
  setState({ importReview: { ...review, retrying: true } });
  const relues = await localiserLignes(indexes.map((index) => review.rows[index]));
  const courante = getState().importReview;
  if (!courante) return;
  const rows = [...courante.rows];
  indexes.forEach((index, position) => { rows[index] = relues[position]; });
  setState({ importReview: { ...courante, rows, retrying: false } });
}

/** « Vérifier › » : nouvelle recherche puis validation explicite de la position. */
export async function verifyImportRow(rowIndex) {
  const row = getState().importReview?.rows?.[rowIndex];
  if (!row) return;
  const { ouvrirVerificationAdresse } = await import('./ui/verifier-adresse.js');
  ouvrirVerificationAdresse({
    row,
    onValider: ({ adresse, lat, lng, manuel }) => {
      const review = getState().importReview;
      if (!review) return;
      const rows = review.rows.map((item, index) => {
        if (index !== rowIndex) return item;
        const name = normalizePlaceName(item.name || item.proposedName);
        return { ...item, name, status: 'found', manual: manuel, place: toPlace({ ...item, name }, adresse, lat, lng) };
      });
      setState({ importReview: { ...review, rows } });
    },
  });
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

/** « Ajouter N points » : enregistre en base (compte) ou dans le carnet local. */
export async function confirmImport() {
  const review = getState().importReview;
  if (!review || review.saving) return;
  const valid = review.rows.filter((row) => row.status === 'found' && row.place);
  if (valid.length === 0) return;

  const utilisateur = getUtilisateur();
  if (utilisateur !== null && ['admin', 'dispatcher'].includes(utilisateur.role)) {
    await importerSurServeur(review, valid);
    return;
  }
  if (utilisateur !== null && review.tourName) {
    show({ icon: 'warning', title: 'Import réservé à l\'administrateur et au dispatcher', duration: 6000 });
    return;
  }

  const placed = [];
  for (const row of valid) {
    const { place, isNew } = await rememberImportPlace(row);
    placed.push({ row, place, isNew });
  }

  // Les lignes sans « Tournée » vont à la tournée du jour, jamais dans la tournée d'une autre ligne.
  const sansTournee = placed.filter((item) => !item.row.tour);
  const avecTournee = placed.filter((item) => item.row.tour);
  let ajoutesJour = 0;
  if (sansTournee.length > 0) {
    const stops = getState().stops ?? [];
    const additions = sansTournee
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
    ajoutesJour = additions.length;
    setState({ stops: [...stops, ...additions], tour: null });
  }
  if (avecTournee.length === 0) {
    setState({ importReview: null, screen: SCREENS.HOME, fitToken: getState().fitToken + 1 });
    show({ icon: 'check', title: `${ajoutesJour} point${ajoutesJour > 1 ? 's' : ''} ajouté${ajoutesJour > 1 ? 's' : ''} à la tournée`, duration: 3500 });
    return;
  }

  // Une tournée type par nom de la colonne « Tournée », sans doublon de lieu.
  const { getTourTypesAffichage, putTourType } = await import('./v11.js');
  const { resolveTourTypePlaces } = await import('./v11.js');
  const tourTypes = await getTourTypesAffichage();
  const byName = new Map(tourTypes.map((record) => [record.name, record]));
  const groups = new Map();
  for (const item of avecTournee) {
    const name = item.row.tour;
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

/** Import en base (admin, dispatcher) : une seule transaction côté serveur. */
async function importerSurServeur(review, valid) {
  setState({ importReview: { ...review, saving: true } });
  let bilan;
  try {
    bilan = await apiRequest('places.import', {
      ...(review.avecColis ? { date_colis: review.dateColis } : {}),
      lignes: valid.map((row) => ({
        ...(review.avecColis ? { colis: row.colis ?? [] } : {}),
        tournee: row.tour ?? null,
        nom: normalizePlaceName(row.place.nom || row.name || row.proposedName),
        numero: row.numero ?? null,
        adresse: [row.place.label, row.place.secondary].filter(Boolean).join(', ') || row.address,
        lat: Number(row.place.lat),
        lng: Number(row.place.lng),
        type: row.type,
        enseigne: row.type === 'boutique' ? null : row.enseigne,
        creneau_debut: row.window_start ?? null,
        creneau_fin: row.window_end ?? null,
        ...normalizeContact(row),
        ...(row.place.telephone ? { telephone: row.place.telephone } : {}),
        ...(row.place.email ? { email: row.place.email } : {}),
        ...(row.place.informations ? { informations: row.place.informations } : {}),
      })),
    });
  } catch (error) {
    // L'écran de contrôle reste ouvert : rien n'est perdu.
    const courante = getState().importReview;
    if (courante) setState({ importReview: { ...courante, saving: false } });
    const { showToast } = await import('./ui/toast.js');
    showToast(error?.message ?? 'Import impossible.');
    return;
  }

  try {
    const { synchroniserCarnetLieux, chargerTourtypesEntreprise } = await import('./v11.js');
    const data = await apiRequest('places.list', {});
    await synchroniserCarnetLieux(data.places);
    await chargerTourtypesEntreprise(true);
  } catch {
    // L'import est enregistré : le carnet se resynchronisera à la prochaine visite.
  }
  setState({
    importReview: null,
    screen: valid.some((row) => row.tour) ? SCREENS.TOURTYPES : SCREENS.POINTS,
    fitToken: getState().fitToken + 1,
  });
  const total = bilan.crees + bilan.reutilises;
  const details = [
    bilan.reutilises > 0 ? `${bilan.reutilises} déjà présent${bilan.reutilises > 1 ? 's' : ''}` : '',
    bilan.archives_ignores > 0 ? `${bilan.archives_ignores} archivé${bilan.archives_ignores > 1 ? 's' : ''} ignoré${bilan.archives_ignores > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(' · ');
  show({ icon: 'check', title: `${total} point${total > 1 ? 's' : ''} importé${total > 1 ? 's' : ''}`, detail: details, duration: 4000 });
  if (review.avecColis) await proposerEcranColis(bilan, review.dateColis);
}

/** Bilan des colis, avec un bouton vers l'écran Colis à la date importée. */
async function proposerEcranColis(bilan, date) {
  const { ouvrirAlerte } = await import('./ui/lg-alert.js');
  const doublons = bilan.colis_doublons ?? [];
  const sansPoint = bilan.colis_sans_point ?? [];
  const lignes = [
    doublons.length ? `${doublons.length} code${doublons.length > 1 ? 's' : ''} déjà présent${doublons.length > 1 ? 's' : ''} ce jour-là : ${doublons.slice(0, 5).join(', ')}${doublons.length > 5 ? '…' : ''}` : '',
    sansPoint.length ? `${sansPoint.length} ${motUnite(sansPoint.length)} non ajouté${sansPoint.length > 1 ? 's' : ''} : point archivé.` : '',
  ].filter(Boolean);
  ouvrirAlerte({
    titre: `${bilan.colis_crees ?? 0} ${motUnite(bilan.colis_crees ?? 0)} ajouté${(bilan.colis_crees ?? 0) > 1 ? 's' : ''}`,
    message: lignes.join(' ') || null,
    boutons: [
      { libelle: 'Plus tard', role: 'cancel' },
      { libelle: `Voir les ${uniteActivite().pluriel}`, onClick: () => { void import('./screens/colis.js').then((m) => m.ouvrirColis(date)); } },
    ],
  });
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
        (known?.type ?? stop.type) === 'boutique' ? libelleTypePoint('boutique') : libelleTypePoint('magasin'),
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
  return { done: libelleActivite('fait_singulier', 'Livrée'), failed: 'Échec', skipped: 'Passé' }[status] ?? '';
}
