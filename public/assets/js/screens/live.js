import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration } from '../ui/format.js';
import { nextStop, recomputeTotals } from '../live-tour.js';
import {
  discardLiveTour, finishLiveTour, launchNavigation, leaveLiveScreen,
  markArrived, markDone, markFailed, openNavigationSettings,
} from '../live-actions.js';

function stat(value, label) {
  return el('div', { className: 'stat' }, [
    el('span', { className: 'stat-value', text: value }),
    el('span', { className: 'stat-label', text: label }),
  ]);
}

function clock(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function statusBadge(status) {
  if (status === 'completed') {
    return el('span', { className: 'badge badge--optimized' }, [
      icon('check', 13), document.createTextNode('Terminée'),
    ]);
  }
  return el('span', { className: 'badge' }, [
    icon('route', 13), document.createTextNode('En cours'),
  ]);
}

function stopRow(stop, active) {
  const stateLabel = {
    pending: 'À venir',
    en_route: 'En route',
    arrived: 'Arrivé',
    done: 'Terminé',
    failed: 'Échec',
  }[stop.status] ?? stop.status;

  return el('li', {
    className: `live-stop${active ? ' live-stop--active' : ''}`,
    attrs: { 'aria-current': active ? 'step' : 'false' },
  }, [
    el('span', { className: 'stop-row__index', text: String(stop.order) }),
    el('span', { className: 'truncate', text: stop.label }),
    el('span', { className: 'live-stop__state', text: stateLabel }),
    stop.doneAt ? el('span', { className: 'step-time', text: clock(stop.doneAt) }) : null,
  ]);
}

function nextStopCard(stop, tour) {
  return el('div', { className: 'live-next' }, [
    el('p', { className: 'eyebrow', text: `Prochain arrêt · ${stop.order}/${tour.stops.length}` }),
    el('h3', { className: 'live-next__label truncate', text: stop.label }),
    el('p', { className: 'field-hint', text: stop.note === '' ? 'Suivez le trajet, puis signalez votre arrivée.' : stop.note }),
    el('div', { className: 'live-next__actions' }, [
      el('button', {
        type: 'button',
        className: 'btn btn--primary',
        on: { click: () => void launchNavigation(stop.id) },
      }, [icon('route', 16), document.createTextNode('Y aller')]),
      el('button', {
        type: 'button',
        className: 'btn btn--secondary',
        text: 'Arrivé',
        on: { click: () => void markArrived(stop.id) },
      }),
    ]),
    el('div', { className: 'live-next__secondary' }, [
      el('button', {
        type: 'button',
        className: 'btn btn--quiet',
        text: 'Terminé',
        on: { click: () => markDone(stop.id) },
      }),
      el('button', {
        type: 'button',
        className: 'btn btn--quiet btn--danger-text',
        text: 'Échec / Absent',
        on: { click: () => void markFailed(stop.id) },
      }),
    ]),
  ]);
}

/** Construit l'écran d'exécution ; les durées sont recalculées à chaque rendu. */
export function renderLive(root, state) {
  clear(root);

  if (!state.liveTour) {
    root.append(el('section', { className: 'sheet live-sheet' }, [
      el('div', { className: 'sheet-scroll' }, [
        el('p', { className: 'home-sheet__intro', text: 'Aucune tournée en cours.' }),
      ]),
      el('div', { className: 'sheet-footer' }, [
        el('button', {
          type: 'button',
          className: 'btn btn--primary btn--block',
          text: 'Retour à l’accueil',
          on: { click: leaveLiveScreen },
        }),
      ]),
    ]));
    return;
  }

  const tour = recomputeTotals(state.liveTour);
  const current = nextStop(tour);
  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'tour-sheet__head' }, [
      el('h2', { text: tour.status === 'completed' ? 'Tournée terminée' : 'Tournée en cours' }),
      statusBadge(tour.status),
    ]),
  ]);

  const content = el('div', { className: 'sheet-scroll' }, [
    el('div', { className: 'stats' }, [
      stat(formatDuration(tour.totals.realS), 'Écoulé'),
      stat(`${tour.totals.delivered}/${tour.stops.length}`, 'Livrées'),
      stat(formatDistance(tour.totals.plannedDistanceM), 'Prévu'),
    ]),
  ]);

  if (tour.status === 'in_progress' && current) {
    content.append(nextStopCard(current, tour));
  } else if (tour.status === 'completed') {
    content.append(el('div', { className: 'notice' }, [
      icon('clock', 16),
      el('span', {
        text: `Réel ${formatDuration(tour.totals.realS)} · sur place ${formatDuration(tour.totals.onSiteS)} · conduite ${formatDuration(tour.totals.drivingS)}`,
      }),
    ]));
  }

  const upcoming = tour.stops.filter((stop) => stop.status !== 'done' && stop.status !== 'failed');
  content.append(el('div', { className: 'live-sheet__stops' }, [
    el('h3', { className: 'add-section__title', text: 'Étapes' }),
    el('ol', { className: 'steps live-steps' }, upcoming.map((stop) => stopRow(stop, stop.id === current?.id))),
  ]));

  const footerButtons = [
    el('button', {
      type: 'button',
      className: 'btn btn--quiet',
      text: 'Navigation',
      on: { click: openNavigationSettings },
    }),
  ];
  if (tour.status === 'in_progress') {
    footerButtons.push(el('button', {
      type: 'button',
      className: 'btn btn--primary',
      text: 'Terminer la tournée',
      on: { click: () => void finishLiveTour() },
    }));
    footerButtons.push(el('button', {
      type: 'button',
      className: 'btn btn--quiet btn--danger-text',
      text: 'Abandonner',
      on: { click: () => void discardLiveTour() },
    }));
  } else {
    footerButtons.push(el('button', {
      type: 'button',
      className: 'btn btn--primary',
      text: 'Retour à l’accueil',
      on: { click: leaveLiveScreen },
    }));
  }

  const sheet = el('section', {
    className: 'sheet live-sheet',
    attrs: { 'aria-label': 'Tournée en cours' },
  }, [header, content, el('div', { className: 'sheet-footer live-sheet__footer' }, footerButtons)]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);

}
