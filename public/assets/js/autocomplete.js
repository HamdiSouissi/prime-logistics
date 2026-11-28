import { el, icon, scrollWithin } from './ui/dom.js';
import { apiRequest } from './api.js';
import { dedupeNetwork, distanceMeters, matchPlaces, searchWords } from './storage.js';

const MIN_LENGTH = 3;
const LOCAL_LENGTH = 2;
const DEBOUNCE_MS = 300;
const MAX_LOCAL = 3;
const MAX_NETWORK = 5;
const DEDUPE_RADIUS_M = 50;

/**
 * Combobox d'adresses : carnet local instantané puis recherche réseau fusionnée.
 * Aucun état global n'est modifié pendant la frappe, pour préserver le focus.
 */
export function createAutocomplete(input, container, onSelect, getBias, options = {}) {
  const status = el('p', {
    className: 'autocomplete__status',
    attrs: { id: 'address-suggestions-status', role: 'status' },
  });
  const list = el('ul', {
    className: 'autocomplete__list',
    attrs: { id: 'address-suggestions', role: 'listbox', 'aria-label': 'Adresses suggérées' },
  });
  container.replaceChildren(status, list);
  container.hidden = true;

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', 'address-suggestions');
  input.setAttribute('aria-describedby', 'address-hint address-suggestions-status');

  let timer = null;
  let controller = null;
  let generation = 0;
  let query = '';
  let local = [];
  let network = [];
  let message = '';
  let suggestions = [];
  let activeIndex = -1;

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
    return el('span', { className: 'autocomplete__badge autocomplete__badge--net' }, [
      icon('pin', 13), document.createTextNode(suggestion.source === 'ign' ? 'IGN' : 'Photon'),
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
    input.setAttribute('aria-activedescendant', `address-suggestion-${activeIndex}`);
  }

  function choose(index) {
    const suggestion = suggestions[index];
    if (!suggestion) return;
    input.value = suggestion.free ? query : (suggestion.full_label || suggestion.label);
    const chosen = { ...suggestion };
    abort();
    window.clearTimeout(timer);
    generation += 1;
    close();
    onSelect(chosen);
  }

  function render() {
    const depot = typeof getBias === 'function' ? getBias() : null;
    const known = local.slice(0, MAX_LOCAL).map((place) => ({
      kind: 'known',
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
      ...(query.length >= MIN_LENGTH
        ? [{ kind: 'free', label: `Utiliser « ${query} »`, free: true, source: 'free' }]
        : []),
    ];

    list.replaceChildren();
    suggestions.forEach((suggestion, index) => {
      const copy = el('span', { className: 'autocomplete__copy' }, [
        el('span', { className: 'autocomplete__label' }, [highlighted(suggestion.label)]),
      ]);
      if (suggestion.secondary) {
        copy.append(el('span', { className: 'autocomplete__secondary', text: suggestion.secondary }));
      }
      const meta = el('span', { className: 'autocomplete__meta' });
      const badgeNode = badge(suggestion);
      if (badgeNode) meta.append(badgeNode);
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
      const option = el('li', {
        className: `autocomplete__option autocomplete__option--${suggestion.kind}`,
        attrs: {
          id: `address-suggestion-${index}`,
          role: 'option',
          'aria-selected': 'false',
        },
        on: {
          mousedown: (event) => event.preventDefault(),
          click: () => choose(index),
        },
      }, [copy, meta]);
      list.append(option);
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
      setMessage(results.length === 0 ? 'Aucun résultat réseau — la saisie libre reste possible.' : '');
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
    if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      choose(activeIndex);
      return;
    }
    if (event.key === 'Escape') {
      generation += 1;
      abort();
      window.clearTimeout(timer);
      close();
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
    },
  };
}
