import { el } from './ui/dom.js';
import { apiRequest } from './api.js';

const MIN_LENGTH = 3;
const DEBOUNCE_MS = 300;

/**
 * Suggestions de saisie : debounce, annulation réseau et navigation clavier.
 * Aucun état global n'est modifié pendant la frappe, pour préserver le focus.
 */
export function createAutocomplete(input, container, onSelect, getBias) {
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
  let suggestions = [];
  let activeIndex = -1;
  let generation = 0;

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

  function setStatus(message) {
    status.textContent = message;
    status.hidden = false;
    list.replaceChildren();
    container.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    activeIndex = -1;
  }

  function setActive(index) {
    if (suggestions.length === 0) return;
    activeIndex = (index + suggestions.length) % suggestions.length;
    Array.from(list.children).forEach((option, position) => {
      const selected = position === activeIndex;
      option.classList.toggle('is-active', selected);
      option.setAttribute('aria-selected', String(selected));
    });
    list.children[activeIndex]?.scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', `address-suggestion-${activeIndex}`);
  }

  function choose(index) {
    const suggestion = suggestions[index];
    if (!suggestion) return;
    input.value = suggestion.full_label || suggestion.label;
    const chosen = { ...suggestion };
    abort();
    close();
    onSelect(chosen);
  }

  function renderSuggestions() {
    list.replaceChildren();
    suggestions.forEach((suggestion, index) => {
      const label = el('span', { className: 'autocomplete__label', text: suggestion.label });
      const secondary = suggestion.secondary
        ? el('span', { className: 'autocomplete__secondary', text: suggestion.secondary })
        : null;
      const option = el('li', {
        className: 'autocomplete__option',
        attrs: {
          id: `address-suggestion-${index}`,
          role: 'option',
          'aria-selected': 'false',
        },
        on: {
          mousedown: (event) => event.preventDefault(),
          click: () => choose(index),
        },
      }, secondary ? [label, secondary] : [label]);
      list.append(option);
    });
    status.hidden = true;
    container.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function abort() {
    controller?.abort();
    controller = null;
  }

  async function load(query, token) {
    controller = new AbortController();
    try {
      const data = await apiRequest(
        'autocomplete',
        { query, depot: getBias() },
        { signal: controller.signal }
      );
      if (token !== generation) return;
      const results = Array.isArray(data?.results) ? data.results : [];
      if (results.length === 0) {
        suggestions = [];
        setStatus('Aucun résultat. La saisie libre reste possible.');
        return;
      }
      suggestions = results.slice(0, 5);
      renderSuggestions();
    } catch (error) {
      if (error?.name === 'AbortError' || token !== generation) return;
      suggestions = [];
      setStatus('Service indisponible — saisie libre possible.');
    } finally {
      if (token === generation) controller = null;
    }
  }

  function handleInput(value) {
    generation += 1;
    const token = generation;
    abort();
    window.clearTimeout(timer);
    close();

    const query = value.trim();
    if (query.length < MIN_LENGTH) return;

    setStatus('Recherche…');
    timer = window.setTimeout(() => {
      void load(query, token);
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
