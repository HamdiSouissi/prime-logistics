import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration } from '../ui/format.js';
import { nextStop, recomputeTotals } from '../live-tour.js';
import {
  discardLiveTour, finishLiveTour, launchNavigation, leaveLiveScreen,
  markArrived, markDone, markFailed, openNavigationChooser, openNavigationSettings,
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

function stopState(stop) {
  if (stop.status === 'done') return 'done';
  if (stop.status === 'failed') return 'failed';
  return 'pending';
}

function marker(stop, active) {
  const state = stopState(stop);
  const node = el('span', {
    className: `stop-marker stop-marker--${state}${active ? ' stop-marker--active' : ''}`,
  });
  if (active) node.append(el('span', { className: 'stop-marker__pulse' }));
  if (state === 'done') node.append(icon('check', 12));
  else if (state === 'failed') node.append(icon('close', 12));
  else node.append(el('span', { className: 'stop-marker__number', text: String(stop.order) }));
  return node;
}

function details(stop, active, state) {
  const parts = [];
  if (state === 'done') parts.push(`Livré à ${clock(stop.doneAt)}`);
  else if (state === 'failed') {
    parts.push(`Échec à ${clock(stop.doneAt)}`);
    if (stop.note) parts.push(stop.note);
  } else if (active) {
    if (stop.status === 'arrived') parts.push(`Arrivé à ${clock(stop.arrivedAt)}`);
    else if (stop.status === 'en_route') parts.push('En route vers l’adresse');
    else parts.push('À venir');
  }
  return parts.join(' · ');
}

function actionButton(label, className, handler, disabled, help, ready) {
  const node = el('button', {
    type: 'button',
    text: label,
    className: `btn ${className}${ready ? ' is-ready' : ''}`,
    attrs: {
      'aria-disabled': disabled ? 'true' : 'false',
      title: disabled ? help : '',
    },
  });
  if (disabled) {
    node.addEventListener('click', (event) => {
      event.preventDefault();
      node.classList.remove('is-ready');
      void node.offsetWidth;
      node.classList.add('is-ready');
    });
  } else {
    node.addEventListener('click', handler);
  }
  return node;
}

function activeActions(stop, tour) {
  const arrived = stop.status === 'arrived';
  const help = 'Disponible après Arrivé';
  const row = el('div', { className: 'live-stop__actions' }, [
    actionButton('Y aller', 'btn--primary', () => void launchNavigation(stop.id, { chooserShown: true }), arrived, 'Disponible avant Arrivé', false),
    arrived
      ? el('button', { type: 'button', className: 'btn btn--secondary', text: `Arrivé à ${clock(stop.arrivedAt)}`, attrs: { 'aria-disabled': 'true' } })
      : actionButton('Arrivé', 'btn--secondary', () => void markArrived(stop.id), false, '', false),
  ]);
  row.append(
    actionButton('Terminé', 'btn--success', () => markDone(stop.id), !arrived, help, arrived),
    actionButton('Échec / Absent', 'btn--danger', () => void markFailed(stop.id), !arrived, help, arrived),
  );
  if (!arrived) {
    row.append(el('button', {
      type: 'button',
      className: 'live-stop__change-app',
      text: 'Changer d’application',
      on: { click: () => void openNavigationChooser(stop.id) },
    }));
  }
  return row;
}

function stopRow(kind, stop, active, tour) {
  const state = kind === 'depot' ? 'depot' : stopState(stop);
  const className = [
    'live-stop',
    `live-stop--${state}`,
    active ? 'live-stop--active' : '',
    kind === 'depot' ? `live-stop--${kind}` : '',
  ].filter(Boolean).join(' ');

  return el('li', {
    className,
    attrs: active ? { 'aria-current': 'step' } : {},
  }, [
    marker(kind === 'depot' ? { order: '', status: 'done' } : stop, active),
    el('div', { className: 'live-stop__body' }, [
      el('span', {
        className: 'live-stop__label truncate',
        text: `${kind === 'depot' ? '' : `${stop.order}. `}${stop.label}`,
      }),
      el('span', { className: 'live-stop__detail', text: details(stop, active, state) }),
      active ? activeActions(stop, tour) : null,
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

  if (tour.status === 'completed') {
    content.append(el('div', { className: 'notice' }, [
      icon('clock', 16),
      el('span', {
        text: `Réel ${formatDuration(tour.totals.realS)} · sur place ${formatDuration(tour.totals.onSiteS)} · conduite ${formatDuration(tour.totals.drivingS)}`,
      }),
    ]));
  }

  const rows = [];
  if (tour.depot) {
    rows.push(stopRow('depot', { label: `${tour.depot.label} · départ`, status: 'done' }, false, tour));
  }
  tour.stops.forEach((stop) => {
    rows.push(stopRow('stop', stop, stop.id === current?.id, tour));
  });
  if (tour.depot) {
    rows.push(stopRow('depot', {
      label: `${tour.depot.label} · retour`,
      status: tour.status === 'completed' ? 'done' : 'pending',
    }, false, tour));
  }

  content.append(el('div', { className: 'live-sheet__stops' }, [
    el('h3', { className: 'add-section__title', text: 'Parcours complet' }),
    el('ol', { className: 'steps live-steps live-timeline' }, rows),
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

  const activeRow = rows.find((row) => row.classList.contains('live-stop--active'));
  if (activeRow) {
    requestAnimationFrame(() => {
      activeRow.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    });
  }
}

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
