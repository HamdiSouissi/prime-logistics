import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration } from '../ui/format.js';
import { recomputeTotals } from '../live-tour.js';
import { dayKey, monthGrid, monthLabel } from '../history-store.js';
import {
  closeHistoryDetail, goToCurrentMonth, openExportSheet, openHistoryDetail,
  openImportSheet, refreshHistory, removeHistoryTour, selectHistoryDay, shiftHistoryMonth,
} from '../history-actions.js';
import { SCREENS, setState } from '../state.js';

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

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

function tourDay(tour) {
  const date = new Date(tour.startedAt ?? tour.createdAt);
  return date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function tourTitle(tour) {
  return tour.stops[0]?.label ?? tour.depot?.label ?? 'Tournée';
}

function intensity(count) {
  return count >= 3 ? 'history-day--high' : count === 2 ? 'history-day--medium' : 'history-day--low';
}

/** Découvre la première tournée dans la zone du scroller non recouverte par le pied ancré. */
function revealFirstTour(scroller, footer) {
  const row = scroller?.querySelector('.history-tour-row');
  if (!row?.isConnected || !scroller.isConnected || !footer.isConnected) return;
  const item = row.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const limit = Math.min(view.bottom, footer.getBoundingClientRect().top);
  const delta = item.bottom - limit;
  if (delta <= 0) return;
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  scroller.scrollTo({ top: Math.min(max, scroller.scrollTop + delta + 4), behavior: 'auto' });
}

function calendar(state) {
  const now = new Date();
  const current = state.historyMonth ?? { year: now.getFullYear(), month: now.getMonth() };
  const cells = monthGrid(current.year, current.month, state.historyTours);

  const navigation = el('div', { className: 'history-nav' }, [
    el('button', {
      type: 'button',
      className: 'icon-button',
      attrs: { 'aria-label': 'Mois précédent' },
      on: { click: () => shiftHistoryMonth(-1) },
    }, [document.createTextNode('‹')]),
    el('h3', { className: 'history-nav__label', text: monthLabel(current.year, current.month) }),
    el('button', {
      type: 'button',
      className: 'icon-button',
      attrs: { 'aria-label': 'Mois suivant' },
      on: { click: () => shiftHistoryMonth(1) },
    }, [document.createTextNode('›')]),
  ]);

  const grid = el('div', { className: 'history-grid' }, [
    el('div', { className: 'history-weekdays', attrs: { 'aria-hidden': 'true' } },
      WEEKDAYS.map((label) => el('span', { text: label }))),
    el('div', { className: 'history-days' }, cells.map((cell) => {
      const classes = ['history-day'];
      if (!cell.inMonth) classes.push('history-day--outside');
      if (cell.isToday) classes.push('history-day--today');
      if (cell.count > 0) classes.push('history-day--active', intensity(cell.count));
      if (state.historyDay === cell.key) classes.push('history-day--selected');

      return el('button', {
        type: 'button',
        className: classes.join(' '),
        attrs: {
          disabled: !cell.inMonth || cell.count === 0,
          'aria-pressed': String(state.historyDay === cell.key),
          'aria-label': `${cell.day} ${monthLabel(current.year, current.month)}${cell.count > 0 ? `, ${cell.count} tournée${cell.count > 1 ? 's' : ''}` : ''}`,
        },
        on: { click: () => selectHistoryDay(cell.key) },
      }, [
        el('span', { className: 'history-day__number', text: String(cell.day) }),
        cell.count > 0 ? el('span', { className: 'history-day__dot', attrs: { 'aria-hidden': 'true' } }) : null,
      ]);
    })),
  ]);

  const content = el('div', { className: 'sheet-scroll' }, [navigation, grid]);

  if (state.historyDay) {
    const tours = state.historyTours.filter((tour) => dayKey(tour.startedAt ?? tour.createdAt) === state.historyDay);
    content.classList.add('history-scroll--with-list');
    const list = el('div', { className: 'history-day-list' }, [
      el('h3', {
        className: 'add-section__title',
        text: `${tours.length} tournée${tours.length > 1 ? 's' : ''} ce jour`,
      }),
      ...tours.map((tour) => {
        const totals = recomputeTotals(tour).totals;
        const predicted = tour.prediction?.endAtPredicted ?? null;
        const deltaMin = predicted && tour.endedAt
          ? Math.round((Date.parse(tour.endedAt) - Date.parse(predicted)) / 60000)
          : null;
        const deltaText = deltaMin !== null
          ? `${deltaMin >= 0 ? '+' : '−'} ${Math.abs(deltaMin)} min`
          : null;
        return el('button', {
          type: 'button',
          className: 'row-button history-tour-row',
          on: { click: () => openHistoryDetail(tour) },
        }, [
          el('span', { className: 'history-tour-row__time' }, [
            document.createTextNode(`${clock(tour.startedAt)} → ${clock(tour.endedAt)}`),
            el('br'),
            el('span', { className: 'history-tour-row__meta', text: `${formatDistance(totals.plannedDistanceM)} · prévu ${clock(predicted)}` }),
          ]),
          el('span', { className: 'truncate', text: tourTitle(tour) }),
          el('span', { className: 'parsed-row__status' }, [
            document.createTextNode([
              `${totals.delivered} livrée${totals.delivered > 1 ? 's' : ''}`,
              totals.failed > 0 ? ` · ${totals.failed} échec${totals.failed > 1 ? 's' : ''}` : null,
            ].filter(Boolean).join('')),
            deltaText ? el('span', {
              className: `history-tour-row__delta${deltaMin > 0 ? ' is-late' : ' is-early'}`,
              text: ` · ${deltaText}`,
            }) : null,
          ]),
        ]);
      }),
    ]);
    content.append(list);
  }

  return content;
}

function detail(state) {
  const tour = recomputeTotals(state.historyDetail);
  const totals = tour.totals;
  const delta = `${totals.deltaS >= 0 ? '+' : '−'} ${formatDuration(Math.abs(totals.deltaS))}`;

  return el('div', { className: 'sheet-scroll' }, [
    el('button', {
      type: 'button',
      className: 'btn btn--quiet',
      on: { click: closeHistoryDetail },
    }, [icon('back', 16), document.createTextNode('Calendrier')]),
    el('p', { className: 'eyebrow', text: tourDay(tour) }),
    el('h3', { className: 'history-detail__title truncate', text: tourTitle(tour) }),
    el('p', { className: 'field-hint', text: `${clock(tour.startedAt)} → ${clock(tour.endedAt)}` }),
    el('p', { className: 'history-detail__schedule' }, [
      document.createTextNode(`Prévu ${clock(tour.prediction?.endAtPredicted)}`),
      el('span', { text: ' · ' }),
      document.createTextNode(`Réel ${clock(tour.endedAt)}`),
    ]),
    el('div', { className: 'stats summary-stats' }, [
      stat(formatDuration(totals.realS), 'Réel'),
      stat(formatDuration(totals.onSiteS), 'Sur place'),
      stat(formatDuration(totals.drivingS), 'Conduite'),
      stat(`${totals.delivered}/${tour.stops.length}`, 'Livrées'),
      stat(String(totals.failed), 'Échecs'),
      stat(delta, 'Vs OSRM'),
    ]),
    el('p', {
      className: 'field-hint',
      text: `Distance prévue ${formatDistance(totals.plannedDistanceM)} · estimation ${formatDuration(totals.plannedDurationS)}`,
    }),
    el('h3', { className: 'add-section__title', text: 'Chronologie' }),
    el('ol', { className: 'steps' }, tour.stops.map((stop) => {
      const detailText = [
        stop.etaAt ? `Prévu ~${clock(stop.etaAt)}` : null,
        stop.arrivedAt ? `Réel ${clock(stop.arrivedAt)}` : null,
        stop.doneAt ? `terminé ${clock(stop.doneAt)}` : null,
        stop.serviceS > 0 ? `sur place ${formatDuration(stop.serviceS)}` : null,
        stop.note === '' ? null : stop.note,
      ].filter(Boolean).join(' · ');
      return el('li', { className: `steps__item steps__item--${stop.status}` }, [
        el('span', { className: 'stop-row__index', text: String(stop.order) }),
        el('div', { className: 'route-label', attrs: { title: stop.label } }, [
          el('span', { text: stop.label }),
          el('span', { className: 'steps__meta', text: detailText }),
        ]),
        el('span', {
          className: 'live-stop__state',
          text: { done: 'Livrée', failed: 'Échec', pending: 'Non traitée' }[stop.status] ?? 'En cours',
        }),
      ]);
    })),
    el('button', {
      type: 'button',
      className: 'btn btn--danger btn--block',
      text: 'Supprimer la tournée',
      on: { click: () => void removeHistoryTour(state.historyDetail) },
    }),
  ]);
}

/** Écran d'historique : calendrier, liste du jour puis détail d'une tournée. */
export function renderHistory(root, state) {
  clear(root);

  const isDetail = Boolean(state.historyDetail);
  const closeLabel = isDetail ? 'Retour au calendrier' : 'Fermer l’historique';
  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'tour-sheet__head' }, [
      el('h2', { text: isDetail ? 'Détail de la tournée' : 'Historique' }),
      el('div', { className: 'history-head__side' }, [
        el('span', { className: 'badge', text: `${state.historyTours.length} tournée${state.historyTours.length > 1 ? 's' : ''}` }),
        el('button', {
          type: 'button',
          className: 'icon-button sheet-close',
          attrs: { 'aria-label': closeLabel },
          on: { click: isDetail ? closeHistoryDetail : () => setState({ screen: SCREENS.HOME }) },
        }, [icon('close', 20)]),
      ]),
    ]),
  ]);

  let content;
  if (state.historyError) {
    content = el('div', { className: 'sheet-scroll' }, [
      el('div', { className: 'notice notice--warning' }, [
        icon('warning', 16), el('span', { text: state.historyError }),
      ]),
      el('button', {
        type: 'button',
        className: 'btn btn--secondary btn--block',
        text: 'Réessayer',
        on: { click: () => void refreshHistory() },
      }),
    ]);
  } else if (isDetail) {
    content = detail(state);
  } else if (state.historyLoading) {
    content = el('div', { className: 'sheet-scroll' }, [
      el('p', { className: 'home-sheet__intro', text: 'Chargement de l’historique…' }),
    ]);
  } else {
    // DESIGN §5.8 : le calendrier reste toujours visible ; l'état vide se place dessous.
    content = calendar(state);
    if (state.historyTours.length === 0) {
      content.append(el('div', { className: 'home-empty home-empty--inline history-empty' }, [
        el('h2', { text: 'Aucune tournée ce mois-ci' }),
        el('p', {
          text: 'Les tournées terminées apparaîtront ici. Vous pouvez aussi importer un fichier JSON pour retrouver un historique existant.',
        }),
        el('button', {
          type: 'button',
          className: 'btn btn--primary',
          text: 'Importer un historique',
          on: { click: openImportSheet },
        }),
      ]));
    }
  }

  // Export/Import vivent dans Réglages (DESIGN §5.9) : la barre ne garde que le retour.
  const footer = el('div', { className: 'sheet-footer history-footer' }, [
    el('button', {
      type: 'button',
      className: 'btn btn--quiet',
      text: 'Aujourd’hui',
      on: { click: goToCurrentMonth },
    }),
  ]);

  const sheet = el('section', {
    className: 'sheet history-sheet',
    attrs: { 'aria-label': isDetail ? 'Détail d’une tournée archivée' : 'Historique des tournées' },
  }, [header, content, footer]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);

  if (content.classList.contains('history-scroll--with-list')) {
    requestAnimationFrame(() => revealFirstTour(content, footer));
  }
}
