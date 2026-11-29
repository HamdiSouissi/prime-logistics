import { clear, el, icon } from '../ui/dom.js';
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { showToast } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';
import {
  animateRemoval, markCascade, playIconFeedback, prefersReducedMotion, wait,
} from '../ui/motion.js';
import { createStats } from '../ui/stats.js';
import { apiRequest } from '../api.js';
import { toTourModel } from '../tour-model.js';
import { openScanAddress } from './add.js';
import { SCREENS, setState, updateQuietly } from '../state.js';
import { clearLocalState } from '../storage.js';
import { formatDistance } from '../ui/format.js';
import { clockLabel, plannedDeparture } from '../core/prediction.js';
import { predictionInputs } from '../core/learning.js';

const environment = document.body.dataset.env === 'prod' ? 'prod' : 'dev';
let currentState = null;

function openAdd(mode) {
  setState({ screen: SCREENS.ADD, addMode: mode, addTab: 'single', error: null });
}

export async function planTour() {
  const state = currentState;
  if (!state || state.loading || state.offline || !state.depot || state.stops.length === 0) return;

  setState({ loading: 'optimize', error: null, tour: null });

  try {
    const settings = state.settings ?? {};
    const learned = await predictionInputs(settings, state.stops).catch(() => ({
      serviceS: state.stops.map(() => Number(settings.serviceS) || 1200),
      legFactors: {},
      learnedTours: 0,
    }));
    const result = await apiRequest('optimize', {
      depot: { lat: state.depot.lat, lng: state.depot.lng },
      stops: state.stops.map((stop, index) => ({
        id: stop.id,
        label: stop.label,
        lat: stop.lat,
        lng: stop.lng,
        placeId: stop.placeId,
        serviceS: learned.serviceS[index],
      })),
      depart_at: state.departAt ?? plannedDeparture(new Date(), settings.departTime),
      service_s: learned.serviceS,
      leg_factors: learned.legFactors,
    });
    setState({
      loading: null,
      error: null,
      tour: toTourModel(result, state.stops),
      screen: SCREENS.TOUR,
      highlightedStopId: null,
      fitToken: state.fitToken + 1,
    });
  } catch (error) {
    const details = error.details ?? null;
    const stopId = error.code === 'UNREACHABLE_ADDRESS'
      ? details?.stop_id
        ?? state.stops.find((stop) => stop.label === details?.stop_label)?.id
        ?? null
      : null;

    setState({
      screen: SCREENS.HOME,
      loading: null,
      error: { code: error.code, message: error.message },
      highlightedStopId: stopId,
      fitToken: stopId ? state.fitToken + 1 : state.fitToken,
    });
  }
}

async function deleteStop(stop, index, rowNode, removeButton) {
  // La croix pivote d'abord, puis la ligne glisse et disparaît.
  if (!prefersReducedMotion()) {
    removeButton?.classList.add('row-button--removing');
    await wait(180);
  }
  await animateRemoval(rowNode);
  setState({
    stops: currentState.stops.filter((item) => item.id !== stop.id),
    highlightedStopId: null,
    tour: null,
  });

  showToast('Adresse supprimée', {
    actionLabel: 'Annuler',
    onAction: () => {
      const restored = [...currentState.stops];
      restored.splice(Math.min(index, restored.length), 0, stop);
      setState({ stops: restored });
    },
  });
}

function depotBlock(state) {
  const modifier = el('button', {
    type: 'button',
    className: 'btn btn--quiet',
    attrs: { 'aria-label': 'Modifier le dépôt' },
  }, [icon('pencil', 16), document.createTextNode('Modifier')]);
  modifier.addEventListener('click', () => openAdd('depot'));

  return el('div', { className: 'depot-card' }, [
    el('span', { className: 'depot-icon' }, [icon('home', 20)]),
    el('div', { className: 'depot-copy' }, [
      el('span', { className: 'eyebrow', text: 'Dépôt · départ et retour' }),
      el('span', { className: 'truncate', text: state.depot.label }),
    ]),
    modifier,
  ]);
}

function stopList(state) {
  if (state.stops.length === 0) {
    return el('p', {
      className: 'home-sheet__intro',
      text: 'Aucune livraison pour le moment. Ajoutez une adresse pour commencer.',
    });
  }

  const list = el('ul', { className: 'stop-list' },
    state.stops.map((stop, index) => {
      const highlighted = state.highlightedStopId === stop.id;
      const row = el('button', {
        type: 'button',
        className: `stop-row${highlighted ? ' stop-row--highlighted' : ''}`,
        on: {
          click: () => setState({
            highlightedStopId: stop.id,
            fitToken: currentState.fitToken + 1,
          }),
        },
      }, [
        el('span', { className: 'sr-only', text: 'Centrer sur ' }),
        el('span', {
          className: `chip${highlighted ? ' chip--accent' : ''}`,
          text: String(index + 1),
        }),
        el('span', { className: 'stop-row__label route-label', attrs: { title: stop.label }, text: stop.label }),
        (() => {
          const status = findStopStatus(stop);
          return el('span', { className: `stop-row__status stop-row__status--${status.tone}`, text: status.text });
        })(),
      ]);

      const remove = el('button', {
        type: 'button',
        className: 'row-button row-button--danger',
        attrs: { 'aria-label': `Supprimer ${stop.label}` },
        on: {
          click: (event) => deleteStop(
            stop,
            index,
            event.currentTarget.closest('.stop-row-wrap'),
            event.currentTarget,
          ),
        },
      }, [icon('cross', 18)]);

      return el('li', {}, [
        el('div', { className: 'stop-row-wrap' }, [row, remove]),
      ]);
    })
  );

  markCascade(list);
  return list;
}

function emptyState() {
  return el('div', { className: 'home-empty' }, [
    el('span', { className: 'home-empty__mark' }, [icon('route', 28)]),
    el('h2', { text: 'Votre tournée commence ici' }),
    el('p', {
      text: 'Renseignez le dépôt, ajoutez vos livraisons, puis laissez l’algorithme tracer le chemin le plus rapide.',
    }),
  ]);
}

function findStopStatus(stop) {
  if (stop?.needsCheck || stop?.status === 'to_verify'
    || (Array.isArray(stop?.candidates) && stop.candidates.length > 1)) {
    return { text: 'Vérifier', tone: 'warning' };
  }
  return { text: 'Localisée', tone: 'success' };
}

function todayLabel() {
  const formatted = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'short',
  }).format(new Date()).replace('.', '');
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/** Carte des quatre chiffres de l'accueil (A14, DESIGN §5.1).
 *  « Départ » est modifiable et souligné dans la carte elle-même. */
function homeStats(state) {
  const input = el('input', {
    attrs: {
      type: 'time',
      id: 'depart-time',
      value: clockLabel(state.departAt),
      'aria-label': 'Heure de départ',
      step: '60',
    },
    on: {
      change: (event) => {
        const value = event.target.value;
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return;
        const date = (state.departAt ?? new Date().toISOString()).slice(0, 10);
        updateQuietly({ departAt: `${date}T${value}:00` });
        setState({ tour: null, liveTour: null });
      },
    },
  });
  input.className = 'stat__input';
  const value = el('span', {
    className: 'stat__value stat__value--editable stat__value--time',
    text: clockLabel(state.departAt),
    attrs: { 'aria-hidden': 'true' },
  });
  const departNode = el('span', { className: 'stat__time-wrap' }, [value, input]);

  return createStats([
    { label: 'Arrêts', value: String(state.stops.length) },
    { label: 'Départ', node: departNode },
    { label: 'Distance', value: state.tour ? formatDistance(state.tour.total_distance_m) : '—' },
    { label: 'Fin prévue', value: clockLabel(state.tour?.endAtPredicted) },
  ]);
}

/** Construit l'écran d'accueil à partir de l'état courant. */
export function renderHome(root, state) {
  currentState = state;
  if (!state.departAt) {
    updateQuietly({ departAt: plannedDeparture(new Date(), state.settings?.departTime ?? '05:00') });
  }
  clear(root);

  const content = el('div', { className: 'sheet-scroll' });

  // DESIGN §5.1 / A9 : un seul champ, avec la caméra à droite dans le champ.
  const search = el('div', { className: 'home-search' }, [
    el('button', {
      type: 'button',
      className: 'home-search__open',
      attrs: { 'aria-label': 'Rechercher une adresse' },
      on: {
        click: (event) => {
          playIconFeedback(event.currentTarget, 'btn--plus-spinning', 260);
          openAdd('addresses');
        },
      },
    }, [
      icon('search', 20),
      el('span', { text: 'Rechercher une adresse' }),
      icon('chevron', 18),
    ]),
    el('button', {
      type: 'button',
      className: 'icon-button field-camera',
      attrs: { 'aria-label': 'Scanner une adresse', title: 'Scanner une adresse' },
      on: {
        click: (event) => {
          playIconFeedback(event.currentTarget, 'btn--plus-spinning', 260);
          openScanAddress();
        },
      },
    }, [icon('camera', 20)]),
  ]);
  content.append(search, homeStats(state));

  if (!state.depot) {
    content.append(emptyState());
  } else {
    content.append(depotBlock(state));
    content.append(stopList(state));

    content.append(el('button', {
      type: 'button',
      className: 'btn btn--quiet btn--danger-text',
      text: 'Tout effacer',
      on: {
        click: async () => {
          const confirmed = await confirmDialog({
            title: 'Tout effacer ?',
            message: 'Le dépôt et toutes les adresses seront supprimés de ce téléphone.',
            confirmLabel: 'Tout effacer',
          });
          if (!confirmed) return;
          clearLocalState(environment);
          setState({ depot: null, stops: [], tour: null, highlightedStopId: null });
        },
      },
    }));
  }

  if (state.error) {
    const retry = el('button', {
      type: 'button',
      className: 'notice__action',
      text: 'Réessayer',
      on: {
        click: () => {
          setState({ error: null });
          planTour();
        },
      },
    });
    content.append(el('div', { className: 'notice notice--error' }, [
      icon('warning', 16), el('span', { text: state.error.message }), retry,
    ]));
  }

  if (state.offline) {
    content.append(el('div', { className: 'notice notice--warning' }, [
      icon('offline', 16),
      el('span', { text: 'Hors ligne : la liste reste consultable, la planification est désactivée.' }),
    ]));
  }

  const planButton = el('button', {
    type: 'button',
    className: `btn btn--primary btn--plan${state.loading === 'optimize' ? ' is-loading' : ''}`,
    attrs: {
      disabled: !state.depot || state.stops.length === 0 || state.offline || Boolean(state.loading),
    },
    on: {
      pointerdown: (event) => event.currentTarget.classList.add('is-planning'),
      pointerup: (event) => event.currentTarget.classList.remove('is-planning'),
      pointercancel: (event) => event.currentTarget.classList.remove('is-planning'),
      click: () => planTour(),
    },
  }, [
    document.createTextNode(state.loading ? 'Calcul en cours…' : 'Planifier ma tournée'),
    el('span', { className: 'cta-sparkle' }, [icon('sparkle', 14)]),
  ]);

  const note = !state.depot
    ? 'Définissez d’abord le dépôt.'
    : state.stops.length === 0
      ? 'Ajoutez au moins une adresse.'
      : state.offline
        ? 'Reconnectez-vous pour planifier.'
        : 'Le calcul utilise les routes sans trafic en temps réel.';

  const toCheck = state.stops.filter((stop) => findStopStatus(stop).tone === 'warning').length;
  const plural = (count) => (count > 1 ? 's' : '');
  const depotShort = state.depot ? String(state.depot.label).split(',')[0].trim() : '';
  const reducedText = state.depot
    ? `Dépôt ${depotShort} · ${toCheck > 0
      ? `${toCheck} adresse${plural(toCheck)} à vérifier`
      : `${state.stops.length} adresse${plural(state.stops.length)}`}`
    : 'Définissez d’abord le dépôt';

  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'sheet-title' }, [
      el('div', { className: 'home-title' }, [
        el('h2', { text: 'Ma tournée' }),
        el('p', {
          className: 'home-subtitle home-subtitle--full',
          text: `${todayLabel()} · ${state.stops.length} arrêt${plural(state.stops.length)}`,
        }),
        el('p', { className: 'home-subtitle home-subtitle--reduced', text: reducedText }),
      ]),
      el('span', { className: 'home-chevron' }, [icon('chevron', 20)]),
    ]),
  ]);

  const footer = [];
  if (!state.depot) {
    // Sans dépôt, l'action possible reste dans le pied ancré : elle ne peut
    // ni sortir du viewport ni être recouverte par le panneau de planification.
    footer.push(el('button', {
      type: 'button',
      className: 'btn btn--primary btn--depot-cta',
      text: 'Définir mon dépôt',
      on: { click: () => openAdd('depot') },
    }));
  }
  footer.push(planButton, el('p', { className: 'cta-note', text: note }));

  const sheet = el('section', {
    className: `sheet home-sheet${state.depot ? '' : ' home-sheet--no-depot'}`,
    attrs: { 'aria-label': 'Détails de la tournée' },
  }, [header, content, el('div', { className: 'sheet-footer' }, footer)]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
