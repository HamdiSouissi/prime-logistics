import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration } from '../ui/format.js';
import { recomputeTotals } from '../live-tour.js';
import { leaveSummary, retrySummaryArchive } from '../live-actions.js';
import { openHistory } from '../history-actions.js';

function stat(value, label) {
  return el('div', { className: 'stat' }, [
    el('span', { className: 'stat-value', text: value }),
    el('span', { className: 'stat-label', text: label }),
  ]);
}

function clock(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function signedDuration(seconds) {
  const value = Math.round(Number(seconds) || 0);
  return `${value >= 0 ? '+' : '−'} ${formatDuration(Math.abs(value))}`;
}

const STOP_LABELS = {
  done: 'Livrée',
  failed: 'Échec',
  pending: 'Non traitée',
  en_route: 'En route',
  arrived: 'Arrivé',
};

/** Une ligne par arrêt, avec les horodatages et la note courte éventuelle. */
function timeline(stop) {
  const detail = [
    `${clock(stop.arrivedAt)} → ${clock(stop.doneAt)}`,
    stop.serviceS > 0 ? `sur place ${formatDuration(stop.serviceS)}` : null,
    stop.note === '' ? null : stop.note,
  ].filter(Boolean).join(' · ');

  return el('li', { className: `steps__item steps__item--${stop.status}` }, [
    el('span', { className: 'stop-row__index', text: String(stop.order) }),
    el('div', { className: 'route-label', attrs: { title: stop.label } }, [
      el('span', { text: stop.label }),
      el('span', { className: 'steps__meta', text: detail }),
    ]),
    el('span', { className: 'live-stop__state', text: STOP_LABELS[stop.status] ?? stop.status }),
  ]);
}

/** Écran de fin : toutes les durées viennent des horodatages du modèle. */
export function renderSummary(root, state) {
  clear(root);

  if (!state.summaryTour) {
    root.append(el('section', { className: 'sheet summary-sheet' }, [
      el('div', { className: 'sheet-scroll' }, [
        el('p', { className: 'home-sheet__intro', text: 'Aucun récapitulatif à afficher.' }),
      ]),
      el('div', { className: 'sheet-footer' }, [
        el('button', {
          type: 'button',
          className: 'btn btn--primary btn--block',
          text: 'Retour à l’accueil',
          on: { click: leaveSummary },
        }),
      ]),
    ]));
    return;
  }

  const tour = recomputeTotals(state.summaryTour);
  const totals = tour.totals;
  const day = new Date(tour.endedAt ?? tour.startedAt ?? tour.createdAt)
    .toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'tour-sheet__head' }, [
      el('h2', { text: 'Tournée terminée' }),
      el('span', { className: 'badge badge--optimized' }, [
        icon('check', 13), document.createTextNode(day),
      ]),
    ]),
  ]);

  const content = el('div', { className: 'sheet-scroll' }, [
    el('p', { className: 'eyebrow', text: `Démarrée à ${clock(tour.startedAt)} · terminée à ${clock(tour.endedAt)}` }),
    el('div', { className: 'stats summary-stats' }, [
      stat(formatDuration(totals.realS), 'Réel'),
      stat(formatDuration(totals.onSiteS), 'Sur place'),
      stat(formatDuration(totals.drivingS), 'Conduite'),
      stat(`${totals.delivered}/${tour.stops.length}`, 'Livrées'),
      stat(String(totals.failed), 'Échecs'),
    ]),
    el('div', { className: 'notice' }, [
      icon('clock', 16),
      el('span', {
        text: `Estimation OSRM ${formatDuration(totals.plannedDurationS)} · ${formatDistance(totals.plannedDistanceM)} · écart ${signedDuration(totals.deltaS)}`,
      }),
    ]),
  ]);

  if (!state.summaryArchived) {
    content.append(el('div', { className: 'notice notice--warning' }, [
      icon('warning', 16),
      el('span', { text: 'Historique indisponible : le récapitulatif reste sur ce téléphone.' }),
    ]));
    content.append(el('button', {
      type: 'button',
      className: 'btn btn--secondary btn--block',
      text: 'Réessayer l’archivage',
      on: { click: () => void retrySummaryArchive() },
    }));
  }

  content.append(el('div', { className: 'live-sheet__stops' }, [
    el('h3', { className: 'add-section__title', text: 'Chronologie' }),
    el('ol', { className: 'steps' }, tour.stops.map(timeline)),
  ]));

  const footer = el('div', { className: 'sheet-footer history-footer' }, [
    el('button', {
      type: 'button',
      className: 'btn btn--primary',
      text: 'Voir l’historique',
      on: {
        click: () => {
          leaveSummary();
          openHistory();
        },
      },
    }),
    el('button', {
      type: 'button',
      className: 'btn btn--quiet',
      text: 'Accueil',
      on: { click: leaveSummary },
    }),
  ]);

  const sheet = el('section', {
    className: 'sheet summary-sheet',
    attrs: { 'aria-label': 'Récapitulatif de la tournée' },
  }, [header, content, footer]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
