import { accord } from '../ui/format.js';
import { clear, el, icon } from '../ui/dom.js';
import { showToast, statusIcon } from '../ui/toast.js';
import { clearIsland, show } from '../ui/island.js';
import { apiRequest } from '../api.js';
import { createAutocomplete } from '../autocomplete.js';
import { sanitizePastedText } from '../ai-sanitize.js';
import { getState, SCREENS, setState, updateQuietly } from '../state.js';
import {
  getPlaces,
  parsePastedLocation,
  rememberPlace,
  requestPlacePersistence,
} from '../storage.js';
import { pickAddressPhoto, readAddressFromFile, readAddressFromCamera } from '../ui/scan.js';
import { canUsePosition, getGeocodeBias, requestCurrentPosition } from '../geo.js';
import { wait } from '../ui/motion.js';
import { saveSettings } from '../storage.js';
import { estEnLigne } from '../connectivite.js';

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}
import { primaryButton, secondaryButton, sectionTitle, splitLabel } from '../ui/clarte.js';
import { distanceMeters } from '../storage.js';

let currentState = null;
let currentAutocomplete = null;
let scanController = null;
let cachedPlaces = null;

/** Le carnet est chargé une fois par écran, puis rafraîchi après chaque ajout. */
async function placesProvider() {
  if (!cachedPlaces) cachedPlaces = await getPlaces();
  return cachedPlaces;
}

function invalidatePlaces() {
  cachedPlaces = null;
}

function makeId() {
  return globalThis.crypto?.randomUUID?.()
    ?? `s-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Le dépôt biaise la recherche ; à défaut, la position courante sert de repère. */
function geocodePayload(query) {
  return { query, depot: getGeocodeBias() };
}

/** Gestes explicites : une seule position est envoyée pour obtenir le libellé du dépôt. */
async function useMyPosition(state) {
  if (state.addMode !== 'depot' && state.addMode !== 'home') return;
  setState({ singleStatus: 'idle', error: null, loading: 'geocode' });

  try {
    const position = await requestCurrentPosition();
    let label = 'Ma position';
    try {
      const place = await apiRequest('reverse-geocode', {
        lat: position.lat,
        lng: position.lng,
      });
      if (typeof place.label === 'string' && place.label.trim() !== '') label = place.label;
    } catch {
      // Reverse indisponible : la position brute reste utilisable comme dépôt.
    }

    await rememberPlace({ label, lat: position.lat, lng: position.lng, source: state.addMode === 'home' ? 'home' : 'pin' });
    void requestPlacePersistence();
    invalidatePlaces();
    if (state.addMode === 'home') {
      const settings = saveSettings(document.body.dataset.env === 'prod' ? 'prod' : 'dev', { home: { label, lat: position.lat, lng: position.lng } });
      setState({ settings, screen: state.returnScreen ?? SCREENS.SETTINGS, returnScreen: null, loading: null, error: null, singleQuery: '', singleResults: [], singleStatus: 'idle', selectedResult: null });
      show({ icon: 'house', title: 'Domicile enregistré', detail: label, duration: 4000 });
      return;
    }
    setState({
      depot: { label, lat: position.lat, lng: position.lng },
      tour: null,
      screen: SCREENS.HOME,
      singleQuery: '',
      singleStatus: 'idle',
      singleResults: [],
      selectedResult: null,
      loading: null,
      error: null,
    });
    showToast('Dépôt enregistré à ma position');
  } catch (error) {
    setState({
      singleStatus: 'error',
      loading: null,
      error: { code: error.code, message: error.message },
    });
  }
}

function closeAdd() {
  clearIsland();
  const back = getState().returnScreen ?? SCREENS.HOME;
  setState({ screen: back, returnScreen: null, error: null, pinnedPoint: null, singleQuery: '', singleResults: [], singleStatus: 'idle', selectedResult: null, scan: null });
}

/** Après un redessin, le champ redevient actif : WebKit ne focuse pas un tap sur un bouton. */
export function focusAddressInput(root, state) {
  if (state.scan || state.addTab !== 'single') return;
  const input = root.querySelector('#address-input');
  if (input && document.activeElement !== input) input.focus({ preventScroll: true });
}

async function search(state, { preselectFirst = false } = {}) {
  const query = state.singleQuery.trim();
  if (query.length < 3) {
    setState({
      singleStatus: 'none',
      singleResults: [],
      selectedResult: null,
      error: { code: 'INVALID_QUERY', message: 'Saisissez une adresse d’au moins 3 caractères.' },
    });
    return;
  }

  if (state.offline || !estEnLigne()) {
    setState({
      singleStatus: 'error',
      singleResults: [],
      selectedResult: null,
      error: {
        code: 'NETWORK_ERROR',
        message: 'Vous êtes hors ligne. Les adresses déjà enregistrées restent consultables.',
      },
    });
    return;
  }

  setState({
    singleStatus: 'loading',
    singleResults: [],
    selectedResult: null,
    error: null,
    loading: 'geocode',
  });

  try {
    // Validation explicite : Photon d'abord, Nominatim uniquement s'il échoue.
    const data = await apiRequest('resolve_address', geocodePayload(query));
    const results = data.results.slice(0, 3);
    setState({
      loading: null,
      singleStatus: results.length === 1 ? 'found' : 'multiple',
      singleResults: results,
      selectedResult: results.length === 1 || preselectFirst ? 0 : null,
      error: null,
    });
  } catch (error) {
    setState({
      loading: null,
      singleStatus: 'error',
      singleResults: [],
      selectedResult: null,
      error: { code: error.code, message: error.message },
    });
  }
}

async function confirmSingle(state) {
  const chosen = state.singleResults[state.selectedResult ?? -1];
  if (!chosen) return;

  const point = { label: chosen.label, lat: chosen.lat, lng: chosen.lng };
  await rememberPlace({
    label: point.label,
    secondary: chosen.secondary,
    lat: point.lat,
    lng: point.lng,
    source: chosen.source || 'pin',
  });
  void requestPlacePersistence();
  invalidatePlaces();

  if (state.addMode === 'home') {
    const environmentName = document.body.dataset.env === 'prod' ? 'prod' : 'dev';
    const settings = saveSettings(environmentName, { home: point });
    setState({
      settings,
      screen: state.returnScreen ?? SCREENS.SETTINGS,
      returnScreen: null,
      singleQuery: '',
      singleResults: [],
      singleStatus: 'idle',
      selectedResult: null,
      scan: null,
      error: null,
    });
    show({ icon: 'house', title: 'Domicile enregistré', detail: point.label, duration: 4000 });
    return;
  }

  if (state.addMode === 'depot') {
    // V1.1 : le dépôt vit dans les Réglages ; on revient à l'écran appelant.
    const nextSettings = saveSettings(environment(), { depot: point });
    setState({
      depot: point,
      settings: nextSettings,
      tour: null,
      screen: state.returnScreen ?? SCREENS.HOME,
      returnScreen: null,
      singleQuery: '',
      singleResults: [],
      singleStatus: 'idle',
      selectedResult: null,
      scan: null,
      error: null,
    });
    showToast('Dépôt enregistré');
    return;
  }

  // V1.1 : « Ajouter un point » depuis un détail de tournée type → le lieu rejoint la tournée type.
  if (state.returnScreen === SCREENS.TOURTYPE && state.tourTypeDetail) {
    const saved = await rememberPlace({
      label: point.label,
      secondary: point.secondary ?? '',
      lat: point.lat,
      lng: point.lng,
      source: 'pin',
    });
    const { addPlaceToTourType } = await import('../tourtype-actions.js');
    await addPlaceToTourType(state.tourTypeDetail, saved.place);
    setState({
      screen: SCREENS.TOURTYPE,
      returnScreen: null,
      singleQuery: '',
      singleResults: [],
      singleStatus: 'idle',
      selectedResult: null,
      scan: null,
      error: null,
    });
    showToast('Adresse ajoutée');
    return;
  }

  setState({
    stops: [...state.stops, { id: makeId(), ...point }],
    tour: null,
    screen: SCREENS.HOME,
    singleQuery: '',
    singleResults: [],
    singleStatus: 'idle',
    selectedResult: null,
    scan: null,
    error: null,
  });
  showToast('Adresse ajoutée');
}

/** Nettoyage local, analyse IA facultative puis géocodage séquentiel. */
async function analyze(state) {
  if (state.offline || !estEnLigne()) {
    setState({
      loading: null,
      error: {
        code: 'NETWORK_ERROR',
        message: 'Vous êtes hors ligne. Les adresses déjà enregistrées restent consultables.',
      },
    });
    return;
  }

  const cleaned = sanitizePastedText(state.pastedText);
  const lines = cleaned.split('\n').filter(Boolean);

  if (lines.length === 0) {
    setState({
      parseSource: null,
      error: { code: 'EMPTY_TEXT', message: 'Collez une liste d’adresses pour l’analyser.' },
    });
    return;
  }

  const rows = lines.map((text) => ({ text, status: 'pending' }));
  setState({ parsedRows: rows, parseSource: null, loading: 'parse', error: null });

  let addresses = lines;
  if (document.body.dataset.aiEnabled === 'false') {
    // Aucun appel, même interne : le découpage local suffit quand l'IA est coupée.
    setState({ parseSource: 'local' });
  } else {
    try {
      // Le texte envoyé est déjà nettoyé sur le téléphone ; le serveur le nettoie à nouveau.
      const data = await apiRequest('parse-addresses', { text: cleaned });
      addresses = data.addresses.length > 0 ? data.addresses : lines;
      setState({ parseSource: data.source });
    } catch {
      // IA indisponible : le découpage local reste utilisable sans message d'erreur.
      setState({ parseSource: 'local' });
    }
  }

  rows.splice(0, rows.length, ...addresses.map((text) => ({ text, status: 'pending' })));
  setState({ parsedRows: [...rows] });

  for (let index = 0; index < rows.length; index += 1) {
    rows[index] = { ...rows[index], status: 'searching' };
    setState({ parsedRows: [...rows] });

    try {
      const data = await apiRequest('geocode', geocodePayload(rows[index].text));
      const candidates = data.results.slice(0, 3);
      rows[index] = {
        ...rows[index],
        status: candidates.length === 1 ? 'found' : 'multiple',
        candidates,
        chosen: candidates.length === 1 ? 0 : null,
      };
    } catch (error) {
      rows[index] = {
        ...rows[index],
        status: error.code === 'ADDRESS_NOT_FOUND' ? 'not_found' : 'error',
        message: error.message,
        candidates: [],
      };
    }

    setState({ parsedRows: [...rows] });
    // Même espacement que le serveur : visible et conforme à la politique Nominatim.
    if (index < rows.length - 1) await wait(1100);
  }

  setState({ loading: null });
}

function chooseCandidate(index) {
  const rows = [...currentState.parsedRows];
  const row = rows[index];
  if (!row?.candidates?.length) return;

  const chosen = ((row.chosen ?? -1) + 1) % row.candidates.length;
  rows[index] = { ...row, chosen };
  setState({ parsedRows: rows });
}

function editRow(index) {
  setState({
    addTab: 'single',
    singleQuery: currentState.parsedRows[index].text,
    singleStatus: 'idle',
    singleResults: [],
    selectedResult: null,
    error: null,
  });
}

function rowIsValid(row) {
  return row.status === 'found' || (row.status === 'multiple' && row.chosen !== null);
}

async function confirmPasted(state) {
  const kept = state.parsedRows
    .filter(rowIsValid)
    .map((row) => ({
      id: makeId(),
      label: row.candidates[row.chosen ?? 0].label,
      lat: row.candidates[row.chosen ?? 0].lat,
      lng: row.candidates[row.chosen ?? 0].lng,
      source: row.candidates[row.chosen ?? 0].source || 'geocode',
    }));

  if (kept.length === 0) return;

  for (const point of kept) await rememberPlace(point);
  void requestPlacePersistence();
  invalidatePlaces();
  setState({
    stops: [...state.stops, ...kept],
    tour: null,
    screen: SCREENS.HOME,
    parsedRows: [],
    pastedText: '',
  });
  showToast(`${kept.length} adresse${kept.length > 1 ? 's' : ''} ajoutée${kept.length > 1 ? 's' : ''}`);
}

/** Ouvre l'écran Ajouter et lance immédiatement la lecture d'étiquette (A2). */
export function openScanAddress() {
  setState({
    screen: SCREENS.ADD,
    addMode: 'addresses',
    addTab: 'single',
    error: null,
    scan: null,
  });
  void startScan(getState());
}

/** Lecture d'étiquette : retour systématique en capsule haute (A2). */
async function startScan(state, file = null) {
  scanController?.abort();
  scanController = new AbortController();
  const signal = scanController.signal;
  setState({ scan: { status: 'reading' }, loading: 'scan', error: null });
  show({
    icon: 'camera',
    title: 'Lecture de l’adresse…',
    detail: 'Ne quittez pas cet écran',
    spinner: true,
    duration: 0,
    role: 'status',
    action: { label: 'Annuler', onClick: () => scanController?.abort() },
  });

  try {
    const data = file
      ? await readAddressFromFile(file, signal)
      : await readAddressFromCamera(signal);
    if (!data) {
      clearIsland();
      setState({ scan: null, loading: null });
      return;
    }
    clearIsland();
    if (!data.found) {
      setState({ scan: { status: 'unreadable', reason: data.reason }, loading: null });
      show({
        icon: 'warning',
        title: 'Adresse illisible',
        detail: 'Reprenez la photo',
        role: 'alert',
        action: {
          label: 'Reprendre',
          onClick: async () => {
            const next = await pickAddressPhoto();
            if (next) void startScan(currentState, next);
          },
        },
      });
      return;
    }

    setState({
      scan: { ...data, status: 'done', selectedAlternative: 0 },
      singleQuery: data.address,
      singleStatus: 'idle',
      singleResults: [],
      selectedResult: null,
      loading: null,
      error: null,
    });
    show({
      icon: 'sparkle',
      title: 'Adresse lue sur l’étiquette',
      detail: 'Vérifiez-la avant de l’ajouter',
      duration: 5000,
      role: 'status',
    });
    currentAutocomplete?.handleInput(data.address);
  } catch (error) {
    clearIsland();
    if (error?.name === 'AbortError') {
      setState({ scan: null, loading: null });
      return;
    }
    setState({ scan: { status: 'error' }, loading: null });
    show({
      icon: 'warning',
      title: 'Lecture impossible',
      detail: 'Saisissez l’adresse',
      role: 'alert',
      action: { label: 'Réessayer', onClick: () => void startScan(currentState) },
    });
  } finally {
    scanController = null;
  }
}

/** Le meilleur résultat est présélectionné ; l'ajout reste un geste explicite. */
async function addScannedAddress(state) {
  // V1.1.2 D3 : depuis l'accueil, un scan ouvre « Ajouter un point » pré-rempli (adresse et
  // nom proposé du commerce ou de l'entreprise), jamais un ajout direct : tout reste corrigeable.
  // Ouvert depuis la popup d'une tournée type, le scan y revient avec le même contexte.
  const origin = state.addPoint;
  if (state.addMode === 'addresses' || origin) {
    const scan = state.scan;
    clearIsland();
    setState({ scan: null, loading: null });
    const { openAddPoint } = await import('./addpoint.js');
    await openAddPoint({
      context: origin?.context ?? 'day',
      tourType: origin?.tourTypeId ? { id: origin.tourTypeId, name: origin.tourTypeName } : null,
      importIndex: origin?.importIndex ?? null,
      initialQuery: scan?.address ?? state.singleQuery,
      initialName: scan?.pointName ?? '',
    });
    return;
  }
  await search(state, { preselectFirst: true });
  const next = getState();
  if (next.singleResults.length === 0) {
    show({
      icon: 'warning',
      title: 'Adresse introuvable',
      detail: 'Vérifiez le texte puis réessayez',
      role: 'alert',
    });
    return;
  }
  await confirmSingle({ ...next, selectedResult: 0 });
}

function scanCard(state) {
  const scan = state.scan;
  if (!scan || scan.status !== 'done') return null;
  const children = [
    el('h3', { className: 'scan-card__title', text: 'Corrigé par l’IA' }),
    el('p', {
      className: 'scan-card__raw',
      text: scan.rawText ? `Lu sur l’étiquette : « ${scan.rawText} »` : 'Adresse lue sur l’étiquette',
    }),
  ];
  if (scan.confidence < 0.6) {
    children.push(el('p', {
      className: 'scan-card__warning',
      text: 'Vérifiez l’adresse avant d’ajouter',
    }));
  }
  if (Array.isArray(scan.alternatives) && scan.alternatives.length > 0) {
    children.push(el('p', { className: 'scan-card__label', text: 'Plusieurs adresses sur l’étiquette' }));
    const choices = el('div', { className: 'scan-card__choices', attrs: { role: 'radiogroup' } });
    [scan.address, ...scan.alternatives].forEach((address, index) => {
      choices.append(el('button', {
        type: 'button',
        className: `scan-card__choice${scan.selectedAlternative === index ? ' is-selected' : ''}`,
        attrs: { role: 'radio', 'aria-checked': String(scan.selectedAlternative === index) },
        text: address,
        on: { click: () => setState({ scan: { ...scan, selectedAlternative: index }, singleQuery: address }) },
      }));
    });
    children.push(choices);
  }
  return el('section', { className: 'scan-card', attrs: { 'aria-label': 'Résultat de la lecture' } }, children);
}

function statusLabel(row) {
  if (row.status === 'pending') return 'En attente';
  if (row.status === 'searching') return 'Recherche…';
  if (row.status === 'found') return 'Trouvée';
  if (row.status === 'multiple') {
    return row.chosen === null
      ? 'Plusieurs résultats : choisissez'
      : `Choix ${row.chosen + 1}/${row.candidates.length}`;
  }
  if (row.status === 'not_found') return 'Introuvable · ajoutez le code postal ou la ville';
  return row.message ?? 'Service indisponible · réessayez';
}

function singleTab(state) {
  if (state.pinnedPoint && state.singleResults.length === 0) {
    const point = state.pinnedPoint;
    updateQuietly({
      singleQuery: 'Point sur la carte',
      singleStatus: 'found',
      singleResults: [{ label: 'Point sur la carte', lat: point.lat, lng: point.lng, source: 'pin' }],
      selectedResult: 0,
      pinnedPoint: null,
      error: null,
    });
  }

  const input = el('input', {
    type: 'text',
    className: `field${state.singleStatus === 'none' || state.singleStatus === 'error' ? ' field--error' : ''}`,
    attrs: {
      id: 'address-input',
      placeholder: 'Ex. 12 rue de la République Lyon',
      autocomplete: 'off',
      'aria-describedby': 'address-hint',
    },
  });
  input.value = state.singleQuery;

  const suggestions = el('div', { className: 'autocomplete' });
  currentAutocomplete = createAutocomplete(
    input,
    suggestions,
    (suggestion) => {
      if (suggestion.free) {
        setState({ singleStatus: 'idle', singleResults: [], selectedResult: null, error: null });
        return;
      }
      // Coordonnées directes du carnet, IGN ou Photon : aucun second géocodage.
      void import('../map.js').then((m) => m.setProvisionalPin(null));
      setState({
        singleQuery: input.value,
        singleStatus: 'found',
        singleResults: [{
          label: suggestion.full_label || suggestion.label,
          secondary: suggestion.secondary,
          lat: suggestion.lat,
          lng: suggestion.lng,
          source: suggestion.kind === 'known' ? 'places' : (suggestion.source || 'network'),
          placeId: suggestion.placeId,
        }],
        selectedResult: 0,
        error: null,
      });
    },
    getGeocodeBias,
    {
      getPlaces: placesProvider,
      onPlacesChanged: invalidatePlaces,
      onExplicit: (text) => {
        void import('../map.js').then((m) => m.setProvisionalPin(null));
        setState({ singleQuery: text });
        void search(getState());
      },
      onPreview: (best) => {
        void import('../map.js').then((m) => m.setProvisionalPin(best));
      },
    }
  );

  input.addEventListener('input', (event) => {
    // Aucun redessin ici : le champ doit conserver le focus pendant la saisie.
    const value = event.target.value;
    const pin = state.singleResults[0]?.source === 'pin' ? state.singleResults[0] : null;
    updateQuietly({
      singleQuery: value,
      singleStatus: pin ? 'found' : 'idle',
      singleResults: pin ? [{ ...pin, label: value || 'Point sur la carte' }] : [],
      selectedResult: pin ? 0 : null,
      error: null,
    });

    // Retire seulement les anciens résultats, sans remplacer le champ sous le doigt.
    const body = input.closest('.add-sheet__body');
    body?.querySelectorAll('.add-section, .field-error, .scan-card').forEach((node) => node.remove());
    input.closest('.add-sheet')?.querySelector('.add-confirm')?.setAttribute('disabled', '');
    input.classList.remove('field--error');
    body?.querySelector('.add-action .btn--secondary')
      ?.classList.toggle('is-ready', event.target.value.trim().length >= 3);
    currentAutocomplete?.handleInput(event.target.value);
  });

  // Collage de coordonnées ou de lien Google Maps : point direct, sans géocodage.
  input.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text') ?? '';
    const point = parsePastedLocation(text);
    if (!point) return;
    event.preventDefault();
    input.value = point.label;
    currentAutocomplete?.destroy();
    setState({
      singleQuery: point.label,
      singleStatus: 'found',
      singleResults: [{ ...point, source: 'paste' }],
      selectedResult: 0,
      error: null,
    });
  });

  const cameraButton = el('button', {
    type: 'button',
    className: 'pl-field__camera',
    attrs: { 'aria-label': 'Scanner une adresse', title: 'Scanner une adresse' },
    on: { click: () => void startScan(currentState) },
  }, [icon('camera2', 20, { stroke: 2 })]);
  const clearButton = el('button', {
    type: 'button',
    className: 'pl-field__clear',
    attrs: { 'aria-label': 'Effacer le texte', title: 'Effacer' },
    on: {
      click: () => {
        input.value = '';
        updateQuietly({ singleQuery: '', singleStatus: 'idle', singleResults: [], selectedResult: null, error: null });
        input.closest('.add-sheet')?.querySelectorAll('.add-section, .field-error, .scan-card').forEach((node) => node.remove());
        input.focus();
        currentAutocomplete?.handleInput('');
      },
    },
  }, [el('span', { className: 'pl-field__clear-dot' }, [icon('close', 10, { stroke: 3.2 })])]);
  input.className = `pl-field__input${state.singleStatus === 'none' || state.singleStatus === 'error' ? ' is-error' : ''}`;
  const fieldRow = el('div', { className: 'pl-field' }, [
    icon('search2', 18, { stroke: 2.2 }),
    input,
    state.addMode === 'addresses' || state.addMode === 'stop' ? cameraButton : null,
    clearButton,
  ]);

  const labelText = state.addMode === 'depot'
    ? 'Adresse du dépôt'
    : state.addMode === 'home' ? 'Adresse du domicile' : 'Adresse de livraison';
  const content = el('div', { className: 'field-group pl-addform' }, [
    el('label', { className: 'pl-field-label', attrs: { for: 'address-input' }, text: labelText }),
    fieldRow,
    suggestions,
    el('p', {
      className: 'pl-hint',
      attrs: { id: 'address-hint' },
      text: state.addMode === 'addresses' || state.addMode === 'stop'
        ? 'Lieux connus d’abord, puis IGN et Photon autour du dépôt'
        : 'Lieux connus d’abord, puis IGN et Photon autour de vous',
    }),
  ]);

  const card = scanCard(state);
  if (card) content.append(card);

  // Pas de bouton « Rechercher » : la recherche se lance pendant la frappe.
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.defaultPrevented) return;
    event.preventDefault();
    search(currentState);
  });

  if ((state.addMode === 'depot' || state.addMode === 'home') && canUsePosition()) {
    content.append(el('div', { className: 'pl-group pl-addform__position' }, [
      el('button', {
        type: 'button',
        className: 'pl-row add-location',
        attrs: { disabled: state.loading === 'geocode' },
        on: { click: () => useMyPosition(currentState) },
      }, [
        el('span', { className: 'pl-tile' }, [icon('navigate', 14, { fill: true })]),
        el('span', { className: 'pl-row__body pl-row__body--last' }, [
          el('span', { className: 'pl-row__text' }, [el('span', { className: 'pl-row__title', text: 'Utiliser ma position' })]),
        ]),
      ]),
    ]));
  }

  if (state.offline) {
    content.append(el('p', { className: 'field-error', text: 'Hors ligne : la recherche est désactivée. Les adresses enregistrées restent consultables.' }));
  }

  if (state.singleStatus === 'none' || state.singleStatus === 'error') {
    content.append(el('p', {
      className: 'field-error',
      text: state.error?.message ?? 'Aucune adresse trouvée. Ajoutez le code postal ou la ville, puis réessayez.',
    }));
  }

  // Résultat choisi : liste « RÉSULTAT SUR LA CARTE » (maquette D6) ; l'épingle est sur la carte.
  if (state.singleResults.length > 0) {
    const bias = getGeocodeBias() ?? currentState?.depot;
    const list = el('div', { className: 'pl-group', attrs: { role: 'listbox', 'aria-label': 'Résultats' } });
    state.singleResults.forEach((result, index) => {
      const chosen = state.selectedResult === index;
      const [street, rest] = splitLabel(result.label);
      let distance = '';
      if (bias && Number.isFinite(bias.lat) && Number.isFinite(result.lat)) {
        const km = distanceMeters({ lat: bias.lat, lng: bias.lng }, { lat: result.lat, lng: result.lng ?? result.lon }) / 1000;
        distance = `${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace('.', ',')} km`}${state.depot && state.addMode !== 'depot' && state.addMode !== 'home' ? ' du dépôt' : ''}`;
      }
      list.append(el('button', {
        type: 'button',
        className: `pl-result${chosen ? ' is-chosen' : ''}`,
        attrs: { role: 'option', 'aria-selected': String(chosen) },
        on: { click: () => setState({ selectedResult: index }) },
      }, [
        icon('pinOutline', 20, { stroke: 2.2 }),
        el('span', { className: 'pl-result__body' }, [
          el('span', { className: 'pl-result__text' }, [
            el('span', { className: 'pl-result__title', text: street || result.label }),
            el('span', { className: 'pl-result__sub', text: [result.secondary ?? rest, distance].filter(Boolean).join(' · ') }),
          ]),
          chosen ? icon('check2', 18, { stroke: 2.6 }) : null,
        ]),
      ]));
    });
    content.append(el('div', { className: 'add-section' }, [sectionTitle('Résultat sur la carte'), list]));
  }

  return content;
}

function pasteTab(state) {
  const textarea = el('textarea', {
    className: 'textarea',
    attrs: {
      id: 'paste-input',
      placeholder: 'Collez ici vos adresses, une par ligne ou séparées par « ; »',
    },
  });
  textarea.value = state.pastedText;
  textarea.addEventListener('input', (event) => updateQuietly({ pastedText: event.target.value }));

  const content = el('div', { className: 'field-group' }, [
    el('label', { className: 'field-label', attrs: { for: 'paste-input' }, text: 'Liste d’adresses' }),
    textarea,
    el('p', {
      className: 'field-hint',
      text: 'Découpage local : une adresse par ligne ou séparées par « ; ». Chaque adresse est géocodée à son tour, sans autocomplétion.',
    }),
    el('p', {
      className: 'field-hint field-hint--privacy',
      text: 'Les numéros de téléphone et e-mails sont retirés avant l’analyse.',
    }),
    el('button', {
      type: 'button',
      className: 'btn btn--secondary btn--block add-action',
      attrs: { disabled: state.loading === 'parse' || state.offline },
      text: state.offline
        ? 'Analyse indisponible hors ligne'
        : state.loading === 'parse' ? 'Géocodage en cours…' : 'Analyser',
      on: { click: () => analyze(currentState) },
    }),
  ]);

  if (state.loading === 'parse' && state.parsedRows.length === 0) {
    const skeleton = el('div', { className: 'skeleton-list', attrs: { 'aria-hidden': 'true' } });
    for (let index = 0; index < 3; index += 1) {
      skeleton.append(el('span', { className: 'skeleton-row' }));
    }
    content.append(skeleton);
  }

  if (state.parsedRows.length > 0) {
    const list = el('div', { className: 'result-list' });
    state.parsedRows.forEach((row, index) => {
      const selected = row.candidates?.[row.chosen ?? -1];
      const copy = el('div', { className: 'parsed-row__copy' }, [
        el('span', { className: 'truncate', text: selected?.label ?? row.text }),
        el('span', { className: 'parsed-row__status', text: statusLabel(row) }),
      ]);

      let actionLabel = '';
      if (row.status === 'multiple') {
        actionLabel = row.chosen === null ? 'Choisir' : 'Choisir un autre';
      } else if (row.status === 'not_found' || row.status === 'error') {
        actionLabel = 'Modifier';
      }

      const action = el('button', {
        type: 'button',
        className: 'btn btn--quiet',
        text: actionLabel,
        on: {
          click: () => row.status === 'multiple' ? chooseCandidate(index) : editRow(index),
        },
      });
      action.hidden = actionLabel === '';

      const kind = row.status === 'found'
        ? 'ok'
        : row.status === 'multiple'
          ? 'warn'
          : row.status === 'pending' || row.status === 'searching'
            ? 'search'
            : 'error';

      list.append(el('div', { className: 'parsed-row' }, [statusIcon(kind), copy, action]));
    });
    const sourceNote = state.parseSource === 'ai'
      ? 'Analysé par IA'
      : state.parseSource === 'local' ? 'Analyse simple' : null;
    const sectionChildren = [
      el('h3', {
        className: 'add-section__title',
        text: `${state.parsedRows.filter(rowIsValid).length}/${accord(state.parsedRows.length, 'adresse prête', 'adresses prêtes')}`,
      }),
    ];
    if (sourceNote) {
      sectionChildren.push(el('p', { className: 'field-hint field-hint--source', text: sourceNote }));
    }
    sectionChildren.push(list);
    content.append(el('div', { className: 'add-section' }, sectionChildren));
  }

  return content;
}

/** Bouton(s) fixes du bas : toujours visibles, sans défilement (maquettes D3 et D6). */
function addFooter(state, isEntry) {
  const footer = el('div', { className: 'add-sheet__footer pl-footer' });
  if (state.addTab === 'paste' && isEntry) {
    const count = state.parsedRows.filter(rowIsValid).length;
    footer.append(primaryButton(count > 0 ? `Ajouter ${count} adresse${count > 1 ? 's' : ''}` : 'Ajouter les adresses', {
      disabled: count === 0,
      onClick: () => confirmPasted(currentState),
    }));
    return footer;
  }
  if (state.scan?.status === 'done' && isEntry) {
    footer.append(
      primaryButton('Ajouter à la tournée', { onClick: () => void addScannedAddress(currentState) }),
      secondaryButton('Scanner le suivant', { iconName: 'camera2', onClick: () => void startScan(currentState) }),
    );
    return footer;
  }
  const label = state.addMode === 'depot'
    ? 'Utiliser comme dépôt'
    : state.addMode === 'home' ? 'Enregistrer le domicile' : 'Ajouter cette adresse';
  footer.append(primaryButton(label, {
    className: 'add-confirm',
    disabled: state.selectedResult === null || state.selectedResult === undefined || !state.singleResults[state.selectedResult],
    onClick: () => confirmSingle(currentState),
  }));
  return footer;
}

/** Construit l'écran d'ajout (livraisons, dépôt ou domicile). */
export function renderAdd(root, state) {
  currentState = state;
  currentAutocomplete?.destroy();
  currentAutocomplete = null;
  clear(root);

  const isEntry = state.addMode !== 'depot' && state.addMode !== 'home';
  const title = state.addMode === 'depot'
    ? 'Adresse du dépôt'
    : state.addMode === 'home' ? 'Mon domicile'
      : state.scan ? 'Scanner une adresse' : 'Ajouter des adresses';

  const sheet = el('section', {
    className: 'add-sheet pl-addsheet',
    attrs: { 'aria-label': title },
  }, [
    el('div', { className: 'pl-addsheet__grab', attrs: { 'aria-hidden': 'true' } }, [el('span')]),
    el('div', { className: 'add-sheet__header pl-head__row pl-addsheet__head' }, [
      el('h2', { className: 'pl-title', text: title }),
      el('button', {
        type: 'button',
        className: 'pl-close',
        attrs: { 'aria-label': 'Fermer' },
        on: { click: closeAdd },
      }, [icon('close', 13, { stroke: 3 })]),
    ]),
  ]);

  if (isEntry) {
    const tabs = el('div', { className: 'pl-segment', attrs: { role: 'tablist', 'aria-label': 'Mode d’ajout' } }, [
      el('button', {
        type: 'button',
        className: 'pl-segment__item',
        text: 'Une adresse',
        attrs: { role: 'tab', 'aria-selected': String(state.addTab === 'single') },
        on: { click: () => setState({ addTab: 'single' }) },
      }),
      el('button', {
        type: 'button',
        className: 'pl-segment__item',
        text: 'Coller une liste',
        attrs: { role: 'tab', 'aria-selected': String(state.addTab === 'paste') },
        on: { click: () => setState({ addTab: 'paste' }) },
      }),
    ]);
    sheet.append(tabs);
  }

  const body = el('div', { className: 'add-sheet__body pl-addsheet__body' });
  body.append(state.addTab === 'paste' && isEntry ? pasteTab(state) : singleTab(state));
  // Le bouton suit le contenu (collant en bas s'il déborde) : plus de grand vide au-dessus, clavier ouvert ou non.
  body.append(addFooter(state, isEntry));
  sheet.append(body);

  root.append(el('div', { className: 'add-backdrop' }), sheet);
}
