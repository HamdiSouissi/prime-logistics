// V1.1 — Popup « Ajouter un point » : type, enseigne, créneau facultatif (maquette P1).
// Ouverte depuis l'accueil, le détail d'une tournée type et « Corriger › » de l'import.
// Toutes les saisies passent par updateQuietly : aucune re-rendu ne casse la frappe.
import { clear, el, icon } from '../ui/dom.js';
import { creerChampHeure } from '../ui/heure-24h.js';
import { initSheet } from '../ui/sheet.js';
import { estBureau } from '../liquid-glass.js';
import { createAutocomplete } from '../autocomplete.js';
import { getGeocodeBias } from '../geo.js';
import { show } from '../ui/island.js';
import { SCREENS, getState, setState, updateQuietly } from '../state.js';
import { primaryButton, secondaryButton, sectionTitle, sheetHeader } from '../ui/clarte.js';
import {
  ENSEIGNES, PLACE_TYPES, isUnusualPhone, isValidEmail, normalizeContact, normalizePlaceName, placeContact,
  proposePlaceName,
} from '../v11.js';
import { distanceMeters, getPlaces, loadSettings, makeId, rememberPlace, putPlace } from '../storage.js';
import { aEnseigne, libelleTypePoint } from '../activite-config.js';

const environment = document.body.dataset.env === 'prod' ? 'prod' : 'dev';
let autocomplete = null;

/** Ouvre la popup. `options = { context, tourType, placeId }` ; pré-remplit le lieu connu. */
export async function openAddPoint(options = {}) {
  let place = null;
  if (options.placeId) {
    const places = await getPlaces();
    place = places.find((item) => item.id === options.placeId) ?? null;
  }
  if (options.preset && !place) {
    // Pré-remplissage sans lieu existant (correction d'import).
    place = {
      type: options.preset.type ?? PLACE_TYPES.magasin,
      enseigne: options.preset.type === PLACE_TYPES.boutique ? null : (options.preset.enseigne ?? 'autre'),
      window: options.preset.window ?? null,
    };
  }
  const state = getState();
  setState({
    screen: SCREENS.ADDPOINT,
    fitToken: state.fitToken + 1,
    addPoint: {
      context: options.context === 'tourtype' && options.tourType ? 'tourtype'
        : options.context === 'import' ? 'import'
          : 'day',
      importIndex: Number.isInteger(options.importIndex) ? options.importIndex : null,
      tourTypeId: options.tourType?.id ?? null,
      tourTypeName: options.tourType?.name ?? null,
      query: options.initialQuery ?? '',
      selected: null,
      type: place?.type ?? PLACE_TYPES.magasin,
      enseigne: place?.type === PLACE_TYPES.boutique ? null : (place?.enseigne ?? 'autre'),
      window: place?.window ?? null,
      custom: Boolean(place?.window?.start && place?.window?.end && !(place.window.start === '07:00' && place.window.end === '10:00')),
      preset: place?.id ?? null,
      // V1.1.2 D3 : nom obligatoire (pré-rempli pour un lieu connu ou un scan), contact facultatif.
      name: place?.nom ?? normalizePlaceName(options.initialName ?? ''),
      nameTouched: Boolean(place?.nom || options.initialName),
      telephone: place?.telephone ?? String(options.initialContact?.telephone ?? ''),
      email: place?.email ?? String(options.initialContact?.email ?? ''),
      informations: place?.informations ?? String(options.initialContact?.informations ?? ''),
      nameError: null,
    },
  });
}

/** Peint le champ « Nom du point » du rendu courant (erreur, bouton grisé). */
let paintNameField = () => undefined;

function patchAddPoint(patch) {
  updateQuietly({ addPoint: { ...(getState().addPoint ?? {}), ...patch } });
}

/** « 3,1 km du dépôt » depuis le dépôt réglé. */
function distanceLabel(lat, lng) {
  const depot = getState().settings?.depot;
  if (!depot) return '';
  const km = distanceMeters(depot, { lat, lng }) / 1000;
  return ` · ${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace('.', ',')} km`} du dépôt`;
}

/** V1.1.2 D3 : nom proposé à partir de l'enseigne et de la rue, jamais un nom de personne. */
function proposalName(source, data) {
  return normalizePlaceName(source?.nom || proposePlaceName({
    label: source?.label,
    secondary: source?.secondary,
    type: data?.type,
    enseigne: data?.enseigne,
  }));
}

/** Chips de sélection : choisie = fond noir, texte blanc. */
function chipGroup(options, current, onSelect, { dots = false, label = '', refocus = null } = {}) {
  const wrap = el('div', { className: 'pl-chips', attrs: { role: 'radiogroup', 'aria-label': label } });
  for (const option of options) {
    const chosen = option.id === current;
    wrap.append(el('button', {
      type: 'button',
      className: `pl-chip${chosen ? ' is-chosen' : ''}`,
      attrs: { role: 'radio', 'aria-checked': String(chosen) },
      on: { click: () => { onSelect(option.id); if (refocus) refocus.focus?.({ preventScroll: true }); } },
    }, [
      dots ? el('span', { className: 'pl-chip__dot', style: { background: option.color }, attrs: { 'aria-hidden': 'true' } }) : null,
      el('span', { text: option.label }),
    ]));
  }
  return wrap;
}

/** Enregistre le lieu dans le carnet, puis dans la liste du jour ou la tournée type. */
async function confirmAddPoint(target) {
  const state = getState();
  const data = state.addPoint ?? {};
  const selected = data.selected;
  if (!selected || !Number.isFinite(Number(selected.lat)) || !Number.isFinite(Number(selected.lng))) {
    const { showToast } = await import('../ui/toast.js');
    showToast('Choisissez une adresse dans les suggestions.');
    return;
  }
  const nom = normalizePlaceName(data.name);
  if (!nom) {
    patchAddPoint({ nameError: 'Donnez un nom au point' });
    paintNameField();
    document.querySelector('#addpoint-name')?.focus?.({ preventScroll: true });
    return;
  }
  patchAddPoint({ nameError: null });
  const contact = normalizeContact(data);
  const win = data.window ?? {};
  if (win.start && win.end && win.start > win.end) {
    const { showToast } = await import('../ui/toast.js');
    showToast('Le début du créneau doit précéder la fin.');
    return;
  }
  const window = (win.start || win.end) ? { start: win.start ?? null, end: win.end ?? null } : null;

  const { place, isNew } = await rememberPlace({
    label: selected.label,
    nom,
    ...contact,
    secondary: selected.secondary ?? '',
    lat: selected.lat,
    lng: selected.lng,
    source: selected.source || 'pin',
  });
  // V1.1.2 D3 : le nom et le contact saisis ici priment sur ceux du carnet (fiche modifiée).
  const fullPlace = { ...place, nom, type: data.type, enseigne: data.enseigne, window, ...contact };
  await putPlace(fullPlace);

  if (data.context === 'import') {
    // Correction d'une ligne d'import : le lieu rejoint le carnet et la revue.
    const index = Number.isInteger(data.importIndex) ? data.importIndex : -1;
    const review = getState().importReview;
    if (review && index >= 0 && review.rows?.[index]) {
      const rows = review.rows.map((row, position) => (position === index
        ? { ...row, status: 'found', place: { ...place, ...fullPlace, lat: place.lat, lng: place.lng } }
        : row));
      setState({
        screen: SCREENS.IMPORTREVIEW,
        importReview: { ...review, rows },
        addPoint: null,
        fitToken: getState().fitToken + 1,
      });
      show({ icon: 'check', title: 'Adresse corrigée', duration: 3000 });
      return;
    }
    setState({ screen: SCREENS.TOURTYPES, addPoint: null, fitToken: getState().fitToken + 1 });
    return;
  }

  if (target === 'tourtype' && data.context === 'tourtype') {
    const { addPlaceToTourType, openTourTypeDetail } = await import('../tourtype-actions.js');
    await addPlaceToTourType({ id: data.tourTypeId }, fullPlace);
    setState({ screen: SCREENS.TOURTYPE, addPoint: null, fitToken: getState().fitToken + 1 });
    show({ icon: 'check', title: 'Ajouté à la tournée type', duration: 3000 });
    await openTourTypeDetail(data.tourTypeId);
    return;
  }

  // V1.2 M5 : tournée en cours, le point rejoint la tournée live (événement point_ajoute en file).
  if (getState().liveTour?.status === 'in_progress') {
    const { ajouterPointTourneeEnCours } = await import('../live-actions.js');
    await ajouterPointTourneeEnCours({
      ...fullPlace,
      id: place.id,
      label: place.label,
      adresse: selected.secondary ?? '',
      lat: selected.lat,
      lng: selected.lng,
    });
    setState({ screen: SCREENS.LIVE, addPoint: null, fitToken: getState().fitToken + 1 });
    show({ icon: 'check', tone: 'success', title: 'Point ajouté à la tournée', duration: 2200 });
    return;
  }

  // Liste du jour (« Ajouter à la tournée » ou « Juste aujourd'hui »).
  setState({
    stops: [...state.stops, {
      id: makeId(),
      placeId: place.id,
      label: place.label,
      ...placeContact(fullPlace),
      secondary: place.secondary ?? '',
      lat: place.lat,
      lng: place.lng,
      type: data.type,
      enseigne: data.enseigne,
      window,
    }],
    tour: null,
    screen: SCREENS.HOME,
    addPoint: null,
    fitToken: getState().fitToken + 1,
  });
  show({ icon: 'check', tone: 'success', title: isNew ? 'Nouveau point ajouté' : 'Point ajouté', detail: nom, duration: 2200 });
}

/** Pré-remplit type, enseigne et créneau quand la suggestion est un lieu du carnet. */
async function prefillFromPlace(placeId) {
  if (!placeId) return;
  const places = await getPlaces();
  const place = places.find((item) => item.id === placeId) ?? null;
  if (!place) return;
  const data = getState().addPoint ?? {};
  patchAddPoint({
    type: place.type ?? PLACE_TYPES.magasin,
    enseigne: place.type === PLACE_TYPES.boutique ? null : (place.enseigne ?? 'autre'),
    window: place.window ?? null,
    custom: Boolean(place.window?.start && place.window?.end && !(place.window.start === '07:00' && place.window.end === '10:00')),
    // V1.1.2 D3 : un lieu connu ramène son nom et son contact ; une saisie déjà commencée gagne.
    ...(data.nameTouched ? {} : { name: proposalName(place, { ...data, type: place.type, enseigne: place.enseigne }) }),
    telephone: place.telephone || data.telephone || '',
    email: place.email || data.email || '',
    informations: place.informations || data.informations || '',
  });
  // patchAddPoint ne redessine pas : on relance le rendu de la popup.
  if (getState().addPoint) setState({ addPoint: getState().addPoint });
}

/** Construit la popup « Ajouter un point » (maquette P1). */
export function renderAddPoint(root, state) {
  clear(root);
  const data = state.addPoint ?? {
    context: 'day', query: '', selected: null, type: 'magasin', enseigne: 'autre', window: null, custom: false,
  };
  const settings = state.settings ?? loadSettings(environment);
  const magasinMin = settings.durationMagasin ?? 20;
  const boutiqueMin = settings.durationBoutique ?? 5;
  const inTourType = data.context === 'tourtype';

  const inImport = data.context === 'import';
  const fermerAjout = () => {
    autocomplete?.destroy?.();
    autocomplete = null;
    void import('../map.js').then((m) => m.setProvisionalPin(null));
    setState({
      screen: inTourType ? SCREENS.TOURTYPE : inImport ? SCREENS.IMPORTREVIEW : SCREENS.HOME,
      addPoint: null,
      fitToken: getState().fitToken + 1,
    });
  };
  const header = sheetHeader({
    title: 'Ajouter un point',
    subtitle: inTourType
      ? `${data.tourTypeName ?? 'Tournée type'} · ${new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date()).replace('.', '')}`
      : inImport ? 'Corriger l’adresse importée' : 'Tournée du jour',
    onClose: estBureau() ? null : fermerAjout,
  });

  const scroller = el('div', { className: 'sheet-scroll pl-scroll pl-ap' });
  const footer = el('div', { className: 'sheet-footer pl-footer' });
  const sheet = el('section', {
    className: 'sheet addpoint-sheet pl-sheet',
    attrs: { 'aria-label': 'Ajouter un point' },
  }, [header, scroller, footer]);
  initSheet(sheet, { header, scroller });
  root.append(sheet);

  // 1-2. Champ de recherche actif (bordure 2 px), suggestions, bouton caméra.
  const input = el('input', {
    className: 'pl-ap__input',
    attrs: {
      type: 'text',
      id: 'addpoint-input',
      placeholder: 'Ex. 12 rue de la République Lyon',
      autocomplete: 'off',
    },
  });
  input.value = data.query;
  const camera = el('button', {
    type: 'button',
    className: 'pl-ap__camera',
    attrs: { 'aria-label': 'Scanner une adresse' },
    on: {
      click: () => {
        autocomplete?.destroy?.();
        autocomplete = null;
        setState({
          screen: SCREENS.ADD,
          addMode: inTourType ? 'stop' : 'addresses',
          addTab: 'single',
          returnScreen: inTourType ? SCREENS.TOURTYPE : SCREENS.HOME,
          singleQuery: data.query,
          singleResults: [],
          singleStatus: 'idle',
          selectedResult: null,
          error: null,
        });
      },
    },
  }, [icon('camera2', 20, { stroke: 2.2 })]);
  const field = el('div', { className: 'pl-ap__field' }, [icon('search2', 18, { stroke: 2.2 }), input, camera]);
  const suggestions = el('div', { className: 'autocomplete' });

  // 3. Adresse trouvée + distance au dépôt.
  const foundLine = el('p', { className: 'pl-ap__found' });
  const paintFound = () => {
    clear(foundLine);
    const current = getState().addPoint ?? {};
    if (current.selected) {
      foundLine.append(
        el('span', { className: 'pl-ap__found-label', text: current.selected.label }),
        el('span', { text: distanceLabel(current.selected.lat, current.selected.lng) }),
      );
    }
  };

  // Saisie libre validée (Entrée ou « Utiliser ») : géocodage direct du texte.
  // V1.1.2 D3 : « Nom du point », obligatoire, 60 caractères au plus.
  const nameInput = el('input', {
    className: 'pl-ap__name-input',
    attrs: {
      type: 'text', id: 'addpoint-name', maxlength: '60', autocomplete: 'off',
      placeholder: 'Ex. Franprix Garibaldi', 'aria-label': 'Nom du point',
    },
  });
  nameInput.value = data.name ?? '';
  const nameError = el('p', { className: 'pl-ap__error', attrs: { role: 'alert', hidden: '' } });
  const nameField = el('div', { className: 'pl-ap__field pl-ap__name-field' }, [icon('tag', 18, { stroke: 2.2 }), nameInput]);
  const nameGroup = el('div', { className: 'pl-ap__name-group' }, [sectionTitle('Nom du point'), nameField, nameError]);

  const paintName = () => {
    const current = getState().addPoint ?? {};
    if (nameInput.value !== (current.name ?? '')) nameInput.value = current.name ?? '';
    const message = current.nameError ?? '';
    nameError.textContent = message;
    nameError.hidden = message === '';
    nameInput.classList.toggle('is-invalid', message !== '');
    // Grisé tant que le nom est vide, mais toujours touchable : le toucher affiche l'erreur.
    const empty = normalizePlaceName(current.name) === '';
    footer.querySelectorAll('.pl-btn').forEach((button) => {
      button.setAttribute('aria-disabled', String(empty));
      button.classList.toggle('is-disabled', empty);
    });
  };
  nameInput.addEventListener('input', () => {
    patchAddPoint({ name: nameInput.value, nameTouched: true, nameError: null });
    paintName();
  });

  /** Type ou enseigne changés : nouveau nom proposé tant que l'utilisateur n'a rien saisi. */
  const refreshSuggestedName = () => {
    const current = getState().addPoint ?? {};
    if (current.nameTouched || !current.selected) return;
    patchAddPoint({ name: proposalName(current.selected, current) });
    paintName();
  };

  // Contact (facultatif) : contrôles indicatifs, jamais bloquants.
  const contactInput = (type, value, attrs) => {
    const node = el('input', { className: 'pl-ap__contact-input', attrs: { type, ...attrs } });
    node.value = value ?? '';
    return node;
  };
  const phoneInput = contactInput('tel', data.telephone, {
    inputmode: 'tel', autocomplete: 'tel', maxlength: '40', placeholder: '04 78 00 00 00', 'aria-label': 'Téléphone',
  });
  const phoneHint = el('p', { className: 'pl-ap__hint', attrs: { hidden: '' }, text: 'Numéro inhabituel' });
  const paintPhone = () => {
    phoneHint.hidden = !isUnusualPhone(phoneInput.value);
  };
  phoneInput.addEventListener('input', () => {
    patchAddPoint({ telephone: phoneInput.value });
    paintPhone();
  });
  const emailInput = contactInput('email', data.email, {
    inputmode: 'email', autocomplete: 'email', maxlength: '120', placeholder: 'contact@exemple.fr', 'aria-label': 'E-mail',
  });
  const emailHint = el('p', { className: 'pl-ap__hint', attrs: { hidden: '' }, text: 'Adresse e-mail inhabituelle' });
  const paintEmail = () => {
    emailHint.hidden = isValidEmail(emailInput.value);
  };
  emailInput.addEventListener('input', () => {
    patchAddPoint({ email: emailInput.value });
    paintEmail();
  });
  const infoInput = el('textarea', {
    className: 'pl-ap__notes',
    attrs: { rows: '3', maxlength: '500', placeholder: 'Code porte 1234 · quai à droite', 'aria-label': 'Informations' },
  });
  infoInput.value = data.informations ?? '';
  infoInput.addEventListener('input', () => patchAddPoint({ informations: infoInput.value }));
  const contactGroup = el('div', { className: 'pl-ap__contact' }, [
    sectionTitle('Contact (facultatif)'),
    el('p', { className: 'pl-ap__label', text: 'Téléphone' }),
    el('div', { className: 'pl-ap__field' }, [phoneInput]),
    phoneHint,
    el('p', { className: 'pl-ap__label', text: 'E-mail' }),
    el('div', { className: 'pl-ap__field' }, [emailInput]),
    emailHint,
    el('p', { className: 'pl-ap__label', text: 'Informations' }),
    infoInput,
  ]);

  const geocodeExplicit = async (text) => {
    patchAddPoint({ query: text });
    paintFound();
    const { apiRequest } = await import('../api.js');
    try {
      const data = await apiRequest('resolve_address', { query: text, depot: getGeocodeBias() });
      const row = data.results?.[0];
      if (!row) {
        const { showToast } = await import('../ui/toast.js');
        showToast('Adresse introuvable. Vérifiez l’orthographe ou scannez-la.');
        return;
      }
      const current = getState().addPoint ?? {};
      const selected = {
        label: row.full_label || row.label || text,
        secondary: row.secondary ?? '',
        lat: row.lat,
        lng: row.lng,
        source: row.source || 'geocode',
      };
      patchAddPoint({
        selected,
        name: current.nameTouched ? current.name : proposalName(selected, current),
        nameError: null,
      });
      paintName();
      paintFound();
      void import('../map.js').then((mapModule) => {
        mapModule.setProvisionalPin(null);
        mapModule.renderMap(getState());
      });
    } catch {
      const { showToast } = await import('../ui/toast.js');
      showToast('Recherche indisponible. Réessayez ou scannez l’adresse.');
    }
  };

  autocomplete?.destroy?.();
  autocomplete = createAutocomplete(input, suggestions, (suggestion) => {
    if (suggestion.free) {
      void geocodeExplicit(input.value.trim());
      return;
    }
    const current = getState().addPoint ?? {};
    const selected = {
      label: suggestion.full_label || suggestion.label,
      secondary: suggestion.secondary,
      lat: suggestion.lat,
      lng: suggestion.lng,
      source: suggestion.kind === 'known' ? 'places' : (suggestion.source || 'network'),
      placeId: suggestion.placeId,
      nom: suggestion.nom ?? null,
    };
    // V1.1.2 D3 : nom proposé (enseigne + rue) tant que l'utilisateur ne l'a pas saisi.
    patchAddPoint({
      selected,
      name: current.nameTouched ? current.name : proposalName(selected, current),
      nameError: null,
    });
    paintName();
    paintFound();
    void import('../map.js').then((mapModule) => {
      mapModule.setProvisionalPin(null);
      mapModule.renderMap(getState());
    });
    void prefillFromPlace(suggestion.placeId);
  }, getGeocodeBias, {
    onExplicit: (text) => void geocodeExplicit(text),
    onPreview: (best) => {
      void import('../map.js').then((mapModule) => mapModule.setProvisionalPin(best));
    },
  });
  input.addEventListener('input', () => {
    patchAddPoint({ query: input.value });
    paintFound();
    // La combobox ne s'attache pas elle-même : l'hôte déclenche la recherche.
    autocomplete?.handleInput(input.value);
  });

  // 4. Segmenté « Magasin · 20 min » / « Boutique · 5 min ».
  const typeSegment = el('div', {
    className: 'pl-segment pl-ap__segment',
    attrs: { role: 'radiogroup', 'aria-label': 'Type de point' },
  });
  const paintSegment = () => {
    const current = getState().addPoint?.type ?? 'magasin';
    typeSegment.querySelectorAll('.pl-segment__item').forEach((button) => {
      const chosen = button.dataset.id === current;
      button.setAttribute('aria-checked', String(chosen));
      button.classList.toggle('is-chosen', chosen);
    });
  };
  [
    { id: PLACE_TYPES.magasin, label: `${libelleTypePoint('magasin')} · ${magasinMin} min` },
    { id: PLACE_TYPES.boutique, label: `${libelleTypePoint('boutique')} · ${boutiqueMin} min` },
  ].forEach((option) => {
    typeSegment.append(el('button', {
      type: 'button',
      className: 'pl-segment__item',
      dataset: { id: option.id },
      attrs: { role: 'radio' },
      on: {
        click: () => {
          patchAddPoint({ type: option.id });
          refreshSuggestedName();
          paintSegment();
          paintEnseigne();
          void input.focus({ preventScroll: true });
        },
      },
    }, [el('span', { text: option.label })]));
  });

  // 5. Puces d'enseigne (magasin seulement).
  const enseigneSection = el('div', { className: 'pl-ap__enseigne-section' }, [sectionTitle('Enseigne')]);
  const paintEnseigne = () => {
    const current = getState().addPoint ?? {};
    enseigneSection.hidden = current.type !== PLACE_TYPES.magasin || !aEnseigne();
    const existing = enseigneSection.querySelector('.pl-chips');
    if (existing) existing.remove();
    if (current.type === PLACE_TYPES.magasin) {
      enseigneSection.append(chipGroup(
        ENSEIGNES.map((item) => ({ id: item.id, label: item.label, color: item.color })),
        current.enseigne ?? 'autre',
        (id) => {
          patchAddPoint({ enseigne: id });
          refreshSuggestedName();
          paintEnseigne();
        },
        { dots: true, label: 'Enseigne', refocus: input },
      ));
    }
  };

  // 6. Créneau (FACULTATIF).
  const customRow = el('div', { className: 'pl-ap__custom' });
  const paintWindow = () => {
    clear(customRow);
    const current = getState().addPoint ?? {};
    if (!current.custom) return;
    const win = current.window ?? {};
    customRow.append(
      el('label', { className: 'pl-ap__custom-field' }, [
        el('span', { className: 'pl-ap__custom-label', text: 'Début' }),
        creerChampHeure({
          valeur: win.start ?? '',
          ariaLabel: 'Début du créneau',
          autoriserVide: true,
          onInput: (val, ok) => {
            if (ok) patchAddPoint({ window: { ...(getState().addPoint?.window ?? {}), start: val || null } });
          },
          onChange: (val) => patchAddPoint({ window: { ...(getState().addPoint?.window ?? {}), start: val || null } }),
        }),
      ]),
      el('label', { className: 'pl-ap__custom-field' }, [
        el('span', { className: 'pl-ap__custom-label', text: 'Fin' }),
        creerChampHeure({
          valeur: win.end ?? '',
          ariaLabel: 'Fin du créneau',
          autoriserVide: true,
          onInput: (val, ok) => {
            if (ok) patchAddPoint({ window: { ...(getState().addPoint?.window ?? {}), end: val || null } });
          },
          onChange: (val) => patchAddPoint({ window: { ...(getState().addPoint?.window ?? {}), end: val || null } }),
        }),
      ]),
    );
  };
  const currentWindow = data.window ?? {};
  const windowChoice = data.custom
    ? 'custom'
    : (!currentWindow.start && !currentWindow.end ? 'none'
      : (currentWindow.start === '07:00' && currentWindow.end === '10:00' ? '7to10'
        : (!currentWindow.start && currentWindow.end === '07:00' ? 'before7'
          : (!currentWindow.start && currentWindow.end === '10:00' ? 'before10' : 'custom'))));
  const windowSection = chipGroup(
    [
      { id: 'none', label: 'Aucun' },
      { id: 'before7', label: 'Avant 7h' },
      { id: 'before10', label: 'Avant 10h' },
      { id: '7to10', label: '7h–10h' },
      { id: 'custom', label: 'Personnalisé' },
    ],
    windowChoice,
    (id) => {
      const current = getState().addPoint ?? {};
      if (id === 'none') patchAddPoint({ window: null, custom: false });
      else if (id === 'before7') patchAddPoint({ window: { start: null, end: '07:00' }, custom: false });
      else if (id === 'before10') patchAddPoint({ window: { start: null, end: '10:00' }, custom: false });
      else if (id === '7to10') patchAddPoint({ window: { start: '07:00', end: '10:00' }, custom: false });
      else patchAddPoint({ window: current.window ?? { start: null, end: null }, custom: true });
      repaintWindowChips();
      paintWindow();
      void input.focus({ preventScroll: true });
    },
    { label: 'Créneau', refocus: input },
  );
  const repaintWindowChips = () => {
    const current = getState().addPoint ?? {};
    const win = current.window ?? {};
    const choice = current.custom
      ? 'custom'
      : (!win.start && !win.end ? 'none'
        : (win.start === '07:00' && win.end === '10:00' ? '7to10'
          : (!win.start && win.end === '07:00' ? 'before7'
            : (!win.start && win.end === '10:00' ? 'before10' : 'custom'))));
    windowSection.querySelectorAll('.pl-chip').forEach((chip) => {
      const chosen = chipLabelToId(chip.textContent ?? '') === choice;
      chip.classList.toggle('is-chosen', chosen);
      chip.setAttribute('aria-checked', String(chosen));
    });
  };

  scroller.append(
    el('p', { className: 'pl-ap__label', text: 'Adresse ou lieu' }),
    field,
    suggestions,
    foundLine,
    nameGroup,
    sectionTitle('Type'),
    typeSegment,
    enseigneSection,
    sectionTitle('Créneau (facultatif)'),
    windowSection,
    customRow,
    contactGroup,
  );
  paintEnseigne();
  paintWindow();
  paintSegment();
  paintFound();

  paintNameField = paintName;
  paintPhone();
  paintEmail();

  // Pied : depuis une tournée type, deux choix ; correction d'import et ailleurs, un bouton.
  const annuler = estBureau() ? secondaryButton('Annuler', { onClick: fermerAjout }) : null;
  if (annuler) footer.append(annuler);
  if (inTourType) {
    footer.append(
      secondaryButton('Juste aujourd’hui', { onClick: () => confirmAddPoint('day') }),
      primaryButton('À la tournée type', { onClick: () => confirmAddPoint('tourtype') }),
    );
  } else {
    footer.append(primaryButton('Ajouter à la tournée', { onClick: () => confirmAddPoint('day') }));
  }
  paintName();

  // Pas d'auto-focus : le clavier virtuel relèverait le panneau et masquerait
  // l'épingle sous les barres du haut. L'utilisateur touche le champ pour taper.
  void input;
}

function chipLabelToId(text) {
  return { Aucun: 'none', 'Avant 7h': 'before7', 'Avant 10h': 'before10', '7h–10h': '7to10', Personnalisé: 'custom' }[text] ?? null;
}
