import { el, icon, scrollWithin } from './ui/dom.js';
import { apiRequest } from './api.js';
import { deletePlace, dedupeNetwork, distanceMeters, matchPlaces, putPlace, searchWords } from './storage.js';
import { show } from './ui/island.js';

const MIN_LENGTH = 3;
const PREVIEW_MIN = 4;
const LOCAL_LENGTH = 2;
const DEBOUNCE_MS = 350;
const MAX_LOCAL = 3;
const MAX_NETWORK = 5;
const DEDUPE_RADIUS_M = 50;

/**
 * Combobox d'adresses : carnet local instantané puis recherche réseau fusionnée.
 * Aucun état global n'est modifié pendant la frappe, pour préserver le focus.
 */
export function createAutocomplete(input, container, onSelect, getBias, options = {}) {
  const allowFree = options.allowFree !== false;
  const disableSwipeActions = options.disableSwipeActions === true;
  const maxResults = Number.isInteger(options.maxResults) && options.maxResults > 0 ? options.maxResults : null;
  const idPrefix = options.idPrefix || 'address-suggestions';
  const optionIdPrefix = options.idPrefix ? `${options.idPrefix}-option` : 'address-suggestion';
  const statusId = `${idPrefix}-status`;

  const status = el('p', {
    className: 'autocomplete__status',
    attrs: { id: statusId, role: 'status' },
  });
  const list = el('ul', {
    className: 'autocomplete__list',
    attrs: { id: idPrefix, role: 'listbox', 'aria-label': 'Adresses suggérées' },
  });
  container.replaceChildren(status, list);
  container.hidden = true;

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', idPrefix);
  input.setAttribute('aria-describedby', options.ariaDescribedBy ?? `address-hint ${statusId}`);

  let timer = null;
  let controller = null;
  let generation = 0;
  let query = '';
  let local = [];
  let network = [];
  let message = '';
  let suggestions = [];
  let activeIndex = -1;
  let lastPreviewKey = '';

  function emitPreview(item) {
    if (typeof options.onPreview !== 'function') return;
    if (!item) {
      if (lastPreviewKey !== '') {
        lastPreviewKey = '';
        options.onPreview(null);
      }
      return;
    }
    const lat = Number(item.lat);
    const lng = Number(item.lng ?? item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (key === lastPreviewKey) return;
    lastPreviewKey = key;
    options.onPreview({ ...item, lat, lng });
  }

  function abort() {
    controller?.abort();
    controller = null;
  }

  function close() {
    container.hidden = true;
    status.hidden = true;
    status.textContent = '';
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    activeIndex = -1;
    suggestions = [];
  }

  function setMessage(text) {
    message = text;
  }

  function highlighted(label) {
    const fragment = document.createDocumentFragment();
    const words = searchWords(query);
    if (words.length === 0) {
      fragment.append(document.createTextNode(label));
      return fragment;
    }
    const escaped = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const parts = label.split(new RegExp(`(${escaped.join('|')})`, 'iu'));
    for (const part of parts) {
      if (!part) continue;
      const isMatch = words.some((word) => part.toLowerCase().includes(word));
      if (isMatch) {
        const strong = el('strong', { text: part });
        fragment.append(strong);
      } else {
        fragment.append(document.createTextNode(part));
      }
    }
    return fragment;
  }

  function badge(suggestion) {
    if (suggestion.kind === 'free') return null;
    if (suggestion.pinned) {
      return el('span', { className: 'autocomplete__badge' }, [icon('star', 13), document.createTextNode('Favori')]);
    }
    if (suggestion.kind === 'known') {
      return el('span', {
        className: 'autocomplete__badge',
        text: `utilisé ${suggestion.useCount || 1} fois`,
      });
    }
    if (suggestion.source === 'landmark') {
      return el('span', { className: 'autocomplete__badge' }, [icon('pin', 13), document.createTextNode('Repère')]);
    }
    return el('span', { className: 'autocomplete__badge autocomplete__badge--net' }, [
      icon('pin', 13), document.createTextNode(
        suggestion.source === 'ign' ? 'IGN' : suggestion.source === 'nominatim' ? 'OSM' : 'Photon'
      ),
    ]);
  }

  function setActive(index) {
    if (suggestions.length === 0) return;
    activeIndex = (index + suggestions.length) % suggestions.length;
    Array.from(list.children).forEach((option, position) => {
      const selected = position === activeIndex;
      option.classList.toggle('is-active', selected);
      option.setAttribute('aria-selected', String(selected));
    });
    scrollWithin(list, list.children[activeIndex]);
    input.setAttribute('aria-activedescendant', `${optionIdPrefix}-${activeIndex}`);
  }

  /** Validation explicite : seul ce chemin peut déclencher le géocodage final. */
  function resolveExplicitly() {
    if (typeof options.onExplicit !== 'function' || query.length < MIN_LENGTH) return;
    const text = query;
    abort();
    window.clearTimeout(timer);
    generation += 1;
    close();
    options.onExplicit(text);
  }

  function choose(index) {
    const suggestion = suggestions[index];
    if (!suggestion) return;
    if (suggestion.free) {
      resolveExplicitly();
      return;
    }
    input.value = suggestion.full_label || suggestion.label;
    const chosen = { ...suggestion };
    abort();
    window.clearTimeout(timer);
    generation += 1;
    close();
    onSelect(chosen);
  }

  async function refreshLocal() {
    if (typeof options.onPlacesChanged === 'function') options.onPlacesChanged();
    await loadLocal(generation);
  }

  async function toggleKnownPin(place) {
    await putPlace({ ...place, pinned: place.pinned !== true });
    await refreshLocal();
    show({
      icon: 'check',
      title: place.pinned === true ? 'Favori retiré' : 'Lieu épinglé',
      detail: place.label,
      duration: 3000,
    });
  }

  async function removeKnown(place) {
    await deletePlace(place.id);
    await refreshLocal();
    show({
      icon: 'close',
      title: 'Lieu supprimé',
      detail: place.label,
      action: {
        label: 'Annuler',
        onClick: async () => {
          await putPlace(place);
          await refreshLocal();
        },
      },
      duration: 5000,
    });
  }

  function render() {
    const depot = typeof getBias === 'function' ? getBias() : null;
    const known = local.slice(0, MAX_LOCAL).map((place) => ({
      kind: 'known',
      place,
      label: place.label,
      secondary: place.secondary,
      full_label: place.label,
      lat: place.lat,
      lng: place.lng,
      source: 'places',
      placeId: place.id,
      pinned: place.pinned === true,
      useCount: place.useCount || 1,
    }));
    const remote = dedupeNetwork(
      network.slice(0, MAX_NETWORK),
      [...known, ...local]
    ).map((result) => ({
      ...result,
      kind: 'network',
      full_label: result.label,
    }));
    suggestions = [
      ...known,
      ...remote,
      ...(allowFree && query.length >= MIN_LENGTH
        ? [{ kind: 'free', label: `Utiliser « ${query} »`, free: true, source: 'free' }]
        : []),
    ];
    if (maxResults !== null) {
      suggestions = suggestions.slice(0, maxResults);
    }

    if (query.length >= PREVIEW_MIN) {
      const best = suggestions.find((s) => !s.free && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng ?? s.lon)));
      emitPreview(best ?? null);
    } else {
      emitPreview(null);
    }

    list.replaceChildren();
    suggestions.forEach((suggestion, index) => {
      // Maquette D3 : icône à gauche, libellé (partie tapée en gras), ligne secondaire, distance.
      const leadIcon = suggestion.kind === 'free'
        ? icon('lines', 18, { stroke: 2 })
        : suggestion.pinned ? icon('star2', 18, { fill: true })
          : suggestion.kind === 'known' ? icon('clock2', 18, { stroke: 2.2 })
            : icon('pinOutline', 18, { fill: false, stroke: 2.2 });
      const lead = el('span', { className: `autocomplete__lead autocomplete__lead--${suggestion.pinned ? 'fav' : suggestion.kind}` }, [leadIcon]);
      const labelNode = el('span', { className: 'autocomplete__label' }, [highlighted(suggestion.label)]);
      if (suggestion.pinned) labelNode.append(el('span', { className: 'autocomplete__tag', text: 'Favori' }));
      const copy = el('span', { className: 'autocomplete__copy' }, [labelNode]);
      const secondaryParts = [];
      if (suggestion.kind === 'free') secondaryParts.push('Saisie libre, vérification sur la carte');
      else {
        if (suggestion.secondary) secondaryParts.push(suggestion.secondary);
        if (suggestion.kind === 'known') secondaryParts.push(suggestion.pinned ? 'lieu connu' : `utilisé ${suggestion.useCount || 1} fois`);
      }
      if (secondaryParts.length) copy.append(el('span', { className: 'autocomplete__secondary', text: secondaryParts.join(' · ') }));
      const meta = el('span', { className: 'autocomplete__meta' });
      if (depot && Number.isFinite(depot.lat) && Number.isFinite(depot.lng)
        && Number.isFinite(suggestion.lat) && Number.isFinite(suggestion.lng)) {
        const km = distanceMeters(
          { lat: depot.lat, lng: depot.lng },
          { lat: suggestion.lat, lng: suggestion.lng }
        ) / 1000;
        meta.append(el('span', {
          className: 'autocomplete__distance',
          text: km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace('.', ',')} km`,
        }));
      }
      let suppressClick = false;
      const children = [lead, el('span', { className: 'autocomplete__body' }, [copy, meta])];
      let swipe = null;

      if (suggestion.kind === 'known' && !disableSwipeActions) {
        const place = suggestion.place;
        const actions = el('div', { className: 'autocomplete__actions' }, [
          el('button', {
            type: 'button',
            className: 'autocomplete__action autocomplete__action--pin',
            text: place.pinned === true ? 'Désépingler' : 'Épingler',
            on: {
              click: (event) => {
                event.stopPropagation();
                void toggleKnownPin(place);
              },
            },
          }),
          el('button', {
            type: 'button',
            className: 'autocomplete__action autocomplete__action--delete',
            text: 'Supprimer',
            on: {
              click: (event) => {
                event.stopPropagation();
                void removeKnown(place);
              },
            },
          }),
        ]);
        actions.hidden = true;
        const menuButton = el('button', {
          type: 'button',
          className: 'autocomplete__menu',
          text: '⋯',
          attrs: {
            'aria-label': `Actions pour ${suggestion.label}`,
            'aria-expanded': 'false',
          },
          on: {
            click: (event) => {
              event.stopPropagation();
              actions.hidden = !actions.hidden;
              menuButton.setAttribute('aria-expanded', String(!actions.hidden));
              suppressClick = true;
            },
          },
        });
        children.push(menuButton, actions);

        let startX = null;
        let longPress = 0;
        const openActions = () => {
          actions.hidden = false;
          menuButton.setAttribute('aria-expanded', 'true');
          suppressClick = true;
        };
        const reset = () => {
          window.clearTimeout(longPress);
          startX = null;
          option.classList.remove('is-swiping');
          option.style.removeProperty('--swipe-x');
          delete option.dataset.swipe;
        };
        swipe = {
          down(event) {
            if (event.button !== 0) return;
            startX = event.clientX;
            suppressClick = false;
            option.classList.add('is-swiping');
            longPress = window.setTimeout(openActions, 500);
          },
          move(event) {
            if (startX === null) return;
            const delta = event.clientX - startX;
            if (Math.abs(delta) > 8) window.clearTimeout(longPress);
            option.style.setProperty('--swipe-x', `${delta}px`);
            option.dataset.swipe = delta <= -24 ? 'delete' : delta >= 24 ? 'pin' : '';
          },
          up(event) {
            if (startX === null) return;
            const delta = event.clientX - startX;
            reset();
            if (delta <= -56) {
              suppressClick = true;
              void removeKnown(place);
            } else if (delta >= 56) {
              suppressClick = true;
              void toggleKnownPin(place);
            }
          },
          cancel: reset,
        };
      }

      const option = el('li', {
        className: `autocomplete__option autocomplete__option--${suggestion.kind}`,
        attrs: {
          id: `${optionIdPrefix}-${index}`,
          role: 'option',
          'aria-selected': 'false',
        },
        on: {
          mousedown: (event) => event.preventDefault(),
          click: () => {
            if (suppressClick) {
              suppressClick = false;
              return;
            }
            choose(index);
          },
        },
      }, children);
      list.append(option);

      if (swipe) {
        option.addEventListener('pointerdown', swipe.down);
        option.addEventListener('pointermove', swipe.move);
        option.addEventListener('pointerup', swipe.up);
        option.addEventListener('pointercancel', swipe.cancel);
      }
    });

    status.textContent = message;
    status.hidden = message === '' && suggestions.length > 0;
    container.hidden = suggestions.length === 0 && message === '';
    input.setAttribute('aria-expanded', String(!container.hidden));
    activeIndex = -1;
    input.removeAttribute('aria-activedescendant');
  }

  async function loadLocal(token) {
    if (typeof options.getPlaces !== 'function') return;
    try {
      const places = await options.getPlaces();
      if (token !== generation) return;
      local = Array.isArray(places) ? matchPlaces(places, query, MAX_LOCAL) : [];
      render();
    } catch {
      // Carnet indisponible : les résultats réseau restent utilisables.
    }
  }

  async function loadNetwork(token) {
    controller = new AbortController();
    try {
      const data = await apiRequest(
        'search_addresses',
        { query, depot: typeof getBias === 'function' ? getBias() : null },
        { signal: controller.signal }
      );
      if (token !== generation) return;
      const results = Array.isArray(data?.results) ? data.results : [];
      network = results.slice(0, MAX_NETWORK);
      if (results.length === 0) {
        setMessage(allowFree
          ? 'Aucun résultat réseau — la saisie libre reste possible.'
          : (local.length === 0 ? 'Aucun résultat' : ''));
      } else {
        setMessage('');
      }
      render();
    } catch (error) {
      if (error?.name === 'AbortError' || token !== generation) return;
      network = [];
      setMessage('Service indisponible — saisie libre possible.');
      render();
    } finally {
      if (token === generation) controller = null;
    }
  }

  function handleInput(value) {
    generation += 1;
    const token = generation;
    abort();
    window.clearTimeout(timer);
    local = [];
    network = [];
    message = '';
    activeIndex = -1;
    query = value.trim();
    render();

    if (query.length < LOCAL_LENGTH) return;
    void loadLocal(token);
    if (query.length < MIN_LENGTH) return;

    setMessage('Recherche…');
    render();
    timer = window.setTimeout(() => {
      void loadNetwork(token);
    }, DEBOUNCE_MS);
  }

  function onKeydown(event) {
    if (event.key === 'ArrowDown') {
      if (suggestions.length === 0) return;
      event.preventDefault();
      setActive(activeIndex + 1);
      return;
    }
    if (event.key === 'ArrowUp') {
      if (suggestions.length === 0) return;
      event.preventDefault();
      setActive(activeIndex - 1);
      return;
    }
    if (event.key === 'Enter') {
      if (activeIndex >= 0) {
        event.preventDefault();
        choose(activeIndex);
        return;
      }
      if (typeof options.onExplicit === 'function' && query.length >= MIN_LENGTH) {
        event.preventDefault();
        resolveExplicitly();
      }
      return;
    }
    if (event.key === 'Escape') {
      generation += 1;
      abort();
      window.clearTimeout(timer);
      if (!container.hidden) {
        event.stopPropagation();
      }
      close();
      emitPreview(null);
    }
  }

  input.addEventListener('keydown', onKeydown);

  return {
    handleInput,
    destroy() {
      generation += 1;
      abort();
      window.clearTimeout(timer);
      input.removeEventListener('keydown', onKeydown);
      close();
      emitPreview(null);
    },
  };
}
