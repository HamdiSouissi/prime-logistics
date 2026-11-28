import { clear, el, icon } from '../ui/dom.js';
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { showToast } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';
import {
  animateRemoval, markCascade, playIconFeedback, prefersReducedMotion, wait,
} from '../ui/motion.js';
import { buildInstallBanner } from '../install.js';
import { apiRequest } from '../api.js';
import { toTourModel } from '../tour-model.js';
import { SCREENS, setState } from '../state.js';
import { clearLocalState } from '../storage.js';
import { openHistory } from '../history-actions.js';

const environment = document.body.dataset.env === 'prod' ? 'prod' : 'dev';
let currentState = null;

function openAdd(mode) {
  setState({ screen: SCREENS.ADD, addMode: mode, addTab: 'single', error: null });
}

async function planTour() {
  const state = currentState;
  if (!state || state.loading || state.offline || !state.depot || state.stops.length === 0) return;

  setState({ loading: 'optimize', error: null, tour: null });

  try {
    const result = await apiRequest('optimize', {
      depot: { lat: state.depot.lat, lng: state.depot.lng },
      stops: state.stops.map((stop) => ({
        id: stop.id,
        label: stop.label,
        lat: stop.lat,
        lng: stop.lng,
      })),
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
    el('button', {
      type: 'button',
      className: 'btn btn--primary',
      text: 'Définir mon dépôt',
      on: { click: () => openAdd('depot') },
    }),
  ]);
}

/** Construit l'écran d'accueil à partir de l'état courant. */
export function renderHome(root, state) {
  currentState = state;
  clear(root);

  const content = el('div', { className: 'sheet-scroll' });
  let addButton = null;

  // Le bandeau d'installation concerne la première saisie : il ne prend pas la place
  // de la liste dès que des adresses sont présentes.
  const installBanner = state.stops.length === 0 ? buildInstallBanner() : null;

  if (!state.depot) {
    content.append(emptyState());
  } else {
    content.append(depotBlock(state));

    addButton = el('button', {
      type: 'button',
      className: 'btn btn--secondary',
      on: {
        click: (event) => {
          playIconFeedback(event.currentTarget, 'btn--plus-spinning', 260);
          openAdd('addresses');
        },
      },
    }, [icon('plus', 16), document.createTextNode('Ajouter')]);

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

  content.append(el('button', {
    type: 'button',
    className: 'btn btn--quiet btn--block',
    on: { click: openHistory },
  }, [icon('clock', 16), document.createTextNode('Historique des tournées')]));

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

  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'sheet-title' }, [
      el('h2', { text: state.depot ? `Livraisons · ${state.stops.length}` : 'Dépôt' }),
      addButton,
    ]),
  ]);

  const sheet = el('section', {
    className: 'sheet home-sheet',
    attrs: { 'aria-label': 'Détails de la tournée' },
  }, [
    header,
    installBanner,
    content,
    el('div', { className: 'sheet-footer' }, [
      planButton,
      el('p', { className: 'cta-note', text: note }),
    ]),
  ]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
