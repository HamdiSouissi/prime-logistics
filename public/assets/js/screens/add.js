import { clear, el, icon } from '../ui/dom.js';
import { statusIcon, showToast } from '../ui/toast.js';
import { apiRequest } from '../api.js';
import { createAutocomplete } from '../autocomplete.js';
import { sanitizePastedText } from '../ai-sanitize.js';
import { SCREENS, setState, updateQuietly } from '../state.js';
import { canUsePosition, getGeocodeBias, requestCurrentPosition } from '../geo.js';
import { wait } from '../ui/motion.js';

let currentState = null;
let currentAutocomplete = null;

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
  if (state.addMode !== 'depot') return;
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
  setState({ screen: SCREENS.HOME, error: null });
}

async function search(state) {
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

  if (state.offline || !navigator.onLine) {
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
    const data = await apiRequest('geocode', geocodePayload(query));
    const results = data.results.slice(0, 3);
    setState({
      loading: null,
      singleStatus: results.length === 1 ? 'found' : 'multiple',
      singleResults: results,
      selectedResult: results.length === 1 ? 0 : null,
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

function confirmSingle(state) {
  const chosen = state.singleResults[state.selectedResult ?? -1];
  if (!chosen) return;

  const point = { label: chosen.label, lat: chosen.lat, lng: chosen.lng };
  if (state.addMode === 'depot') {
    setState({
      depot: point,
      tour: null,
      screen: SCREENS.HOME,
      singleQuery: '',
      singleResults: [],
      singleStatus: 'idle',
      selectedResult: null,
      error: null,
    });
    showToast('Dépôt enregistré');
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
    error: null,
  });
  showToast('Adresse ajoutée');
}

/** Nettoyage local, analyse IA facultative puis géocodage séquentiel. */
async function analyze(state) {
  if (state.offline || !navigator.onLine) {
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

function confirmPasted(state) {
  const kept = state.parsedRows
    .filter(rowIsValid)
    .map((row) => ({
      id: makeId(),
      label: row.candidates[row.chosen ?? 0].label,
      lat: row.candidates[row.chosen ?? 0].lat,
      lng: row.candidates[row.chosen ?? 0].lng,
    }));

  if (kept.length === 0) return;

  setState({
    stops: [...state.stops, ...kept],
    tour: null,
    screen: SCREENS.HOME,
    parsedRows: [],
    pastedText: '',
  });
  showToast(`${kept.length} adresse${kept.length > 1 ? 's' : ''} ajoutée${kept.length > 1 ? 's' : ''}`);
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
      // Coordonnées directes de Photon : aucun second géocodage.
      setState({
        singleQuery: input.value,
        singleStatus: 'found',
        singleResults: [{
          label: suggestion.full_label || suggestion.label,
          lat: suggestion.lat,
          lng: suggestion.lng,
          source: 'photon',
        }],
        selectedResult: 0,
        error: null,
      });
    },
    getGeocodeBias
  );

  input.addEventListener('input', (event) => {
    // Aucun redessin ici : le champ doit conserver le focus pendant la saisie.
    updateQuietly({
      singleQuery: event.target.value,
      singleStatus: 'idle',
      singleResults: [],
      selectedResult: null,
      error: null,
    });

    // Retire seulement les anciens résultats, sans remplacer le champ sous le doigt.
    const body = input.closest('.add-sheet__body');
    body?.querySelectorAll('.add-section, .field-error, .add-confirm').forEach((node) => node.remove());
    input.classList.remove('field--error');
    body?.querySelector('.add-action .btn--secondary')
      ?.classList.toggle('is-ready', event.target.value.trim().length >= 3);
    currentAutocomplete?.handleInput(event.target.value);
  });

  const content = el('div', { className: 'field-group' }, [
    el('label', { className: 'field-label', attrs: { for: 'address-input' }, text: 'Adresse à rechercher' }),
    input,
    suggestions,
    el('p', { className: 'field-hint', attrs: { id: 'address-hint' }, text: 'Ajoutez le code postal ou la ville pour affiner.' }),
  ]);

  const searching = state.singleStatus === 'loading';
  const searchButton = el('button', {
    type: 'button',
    className: `btn btn--secondary btn--block${searching ? ' is-loading' : ''}${state.singleQuery.trim().length >= 3 ? ' is-ready' : ''}`,
    attrs: { disabled: searching || state.offline },
    on: { click: () => search(currentState) },
  }, [icon('search', 16), document.createTextNode(searching ? 'Recherche en cours…' : 'Rechercher')]);
  content.append(el('div', { className: 'add-action' }, [searchButton]));

  if (state.addMode === 'depot' && canUsePosition()) {
    content.append(el('button', {
      type: 'button',
      className: 'btn btn--quiet btn--block add-location',
      attrs: { disabled: searching },
      on: { click: () => useMyPosition(currentState) },
    }, [icon('recenter', 16), document.createTextNode('Utiliser ma position')]));
  }

  if (state.offline) {
    content.append(el('p', {
      className: 'field-error',
      text: 'Hors ligne : la recherche est désactivée. Les adresses enregistrées restent consultables.',
    }));
  }

  if (state.singleStatus === 'none' || state.singleStatus === 'error') {
    content.append(el('p', {
      className: 'field-error',
      text: state.error?.message
        ?? 'Aucune adresse trouvée. Ajoutez le code postal ou la ville, puis réessayez.',
    }));
  }

  if (state.singleResults.length > 0) {
    const list = el('div', { className: 'result-list' });
    state.singleResults.forEach((result, index) => {
      const choice = el('button', {
        type: 'button',
        className: 'result-choice',
        attrs: { 'aria-pressed': String(state.selectedResult === index) },
        on: { click: () => setState({ selectedResult: index }) },
      }, [
        statusIcon('ok'),
        el('span', { className: 'result-choice__label', text: result.label }),
      ]);
      list.append(choice);
    });
    content.append(el('div', { className: 'add-section' }, [
      el('h3', {
        className: 'add-section__title',
        text: state.singleResults.length === 1 ? 'Adresse trouvée' : `${state.singleResults.length} résultats : choisissez`,
      }),
      list,
      el('div', { className: 'preview-map', attrs: { role: 'img', 'aria-label': 'Aperçu du point sur la carte' } }),
    ]));

    content.append(el('button', {
      type: 'button',
      className: 'btn btn--primary btn--block add-confirm',
      attrs: { disabled: state.selectedResult === null },
      text: state.addMode === 'depot' ? 'Utiliser comme dépôt' : 'Ajouter cette adresse',
      on: { click: () => confirmSingle(currentState) },
    }));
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
        text: `${state.parsedRows.filter(rowIsValid).length}/${state.parsedRows.length} adresses prêtes`,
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

/** Construit l'écran d'ajout (mode dépôt ou adresses). */
export function renderAdd(root, state) {
  currentState = state;
  currentAutocomplete?.destroy();
  currentAutocomplete = null;
  clear(root);

  const isDepot = state.addMode === 'depot';
  const closeButton = el('button', {
    type: 'button',
    className: 'icon-button icon-button--quiet',
    attrs: { 'aria-label': 'Fermer' },
    on: { click: closeAdd },
  }, [icon('close', 20)]);

  const sheet = el('section', {
    className: 'add-sheet',
    attrs: { 'aria-label': isDepot ? 'Adresse du dépôt' : 'Ajouter des adresses' },
  }, [
    el('div', { className: 'add-sheet__header' }, [
      el('h2', { text: isDepot ? 'Adresse du dépôt' : 'Ajouter des adresses' }),
      closeButton,
    ]),
  ]);

  const body = el('div', { className: 'add-sheet__body' });

  if (!isDepot) {
    const tabs = el('div', { className: 'tabs add-sheet__tabs', attrs: { role: 'tablist' } }, [
      el('button', {
        type: 'button',
        className: 'tab',
        text: 'Une adresse',
        attrs: { role: 'tab', 'aria-selected': String(state.addTab === 'single') },
        on: { click: () => setState({ addTab: 'single' }) },
      }),
      el('button', {
        type: 'button',
        className: 'tab',
        text: 'Coller une liste',
        attrs: { role: 'tab', 'aria-selected': String(state.addTab === 'paste') },
        on: { click: () => setState({ addTab: 'paste' }) },
      }),
    ]);
    tabs.style.setProperty('--tab-index', state.addTab === 'single' ? '0' : '1');
    body.append(tabs);
  }

  body.append(state.addTab === 'paste' && !isDepot ? pasteTab(state) : singleTab(state));
  sheet.append(body);

  if (!isDepot && state.addTab === 'paste' && state.parsedRows.length > 0) {
    const count = state.parsedRows.filter(rowIsValid).length;
    sheet.append(el('div', { className: 'add-sheet__footer' }, [
      el('button', {
        type: 'button',
        className: 'btn btn--primary',
        text: `Ajouter ${count} adresse${count > 1 ? 's' : ''}`,
        attrs: { disabled: count === 0 },
        on: { click: () => confirmPasted(currentState) },
      }),
    ]));
  }

  root.append(el('div', { className: 'add-backdrop' }), sheet);
}
