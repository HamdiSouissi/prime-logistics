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
import { createStats } from '../ui/stats.js';
import { sectionTitle, sheetHeader, splitLabel } from '../ui/clarte.js';

const WEEKDAYS = ['LUN.', 'MAR.', 'MER.', 'JEU.', 'VEN.', 'SAM.', 'DIM.'];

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
  // Jour affiché : celui choisi, sinon le plus récent du mois qui a des tournées.
  const selected = state.historyDay
    ?? [...cells].reverse().find((cell) => cell.inMonth && cell.count > 0)?.key
    ?? null;

  const monthName = monthLabel(current.year, current.month);
  const card = el('div', { className: 'pl-cal' }, [
    el('div', { className: 'pl-cal__head' }, [
      el('div', { className: 'pl-cal__month', text: monthName.charAt(0).toUpperCase() + monthName.slice(1) }),
      el('div', { className: 'pl-cal__nav' }, [
        el('button', { type: 'button', className: 'pl-cal__arrow', attrs: { 'aria-label': 'Mois précédent' }, on: { click: () => shiftHistoryMonth(-1) } }, [icon('chevronLeft', 20, { stroke: 2.4 })]),
        el('button', { type: 'button', className: 'pl-cal__arrow', attrs: { 'aria-label': 'Mois suivant' }, on: { click: () => shiftHistoryMonth(1) } }, [icon('chevron', 20, { stroke: 2.4 })]),
      ]),
    ]),
    el('div', { className: 'pl-cal__weekdays', attrs: { 'aria-hidden': 'true' } }, WEEKDAYS.map((label) => el('span', { text: label }))),
    el('div', { className: 'pl-cal__days' }, cells.map((cell) => {
      if (!cell.inMonth) return el('span');
      const isSelected = selected === cell.key;
      const dots = el('span', { className: 'pl-cal__dots' });
      for (let index = 0; index < Math.min(3, cell.count); index += 1) dots.append(el('span', { className: 'pl-cal__dot' }));
      const label = `${cell.day} ${monthName}${cell.count > 0 ? `, ${cell.count} tournée${cell.count > 1 ? 's' : ''}` : ''}`;
      return el('button', {
        type: 'button',
        className: `pl-cal__day${cell.count > 0 ? ' has-tours' : ''}${cell.isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`,
        attrs: { 'aria-pressed': String(isSelected), 'aria-label': label, disabled: cell.count === 0 && !cell.isToday },
        on: { click: () => selectHistoryDay(cell.key) },
      }, [el('span', { className: 'pl-cal__num' }, [document.createTextNode(String(cell.day)), dots])]);
    })),
  ]);

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [card]);

  if (selected) {
    const tours = state.historyTours.filter((tour) => dayKey(tour.startedAt ?? tour.createdAt) === selected);
    const [y, m, d] = selected.split('-').map(Number);
    const dayText = new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    content.append(sectionTitle(dayText, `${tours.length} tournée${tours.length > 1 ? 's' : ''}`));
    content.append(el('div', { className: 'pl-group' }, tours.map((tour, index) => {
      const totals = recomputeTotals(tour).totals;
      const predicted = tour.prediction?.endAtPredicted ?? null;
      const deltaMin = predicted && tour.endedAt
        ? Math.round((Date.parse(tour.endedAt) - Date.parse(predicted)) / 60000)
        : null;
      const deltaText = deltaMin === null ? '' : `prévu ${clock(predicted)} · ${deltaMin > 0 ? '+' : deltaMin < 0 ? '−' : '±'}${Math.abs(deltaMin)}`;
      const meta = el('div', { className: 'pl-tour__meta' }, [
        document.createTextNode(`${tour.stops.length} arrêt${tour.stops.length > 1 ? 's' : ''} · ${totals.delivered} livrée${totals.delivered > 1 ? 's' : ''}`),
        totals.failed > 0 ? document.createTextNode(' · ') : null,
        totals.failed > 0 ? el('span', { className: 'pl-tour__fail', text: `${totals.failed} échec${totals.failed > 1 ? 's' : ''}` }) : null,
        document.createTextNode(` · ${formatDistance(totals.plannedDistanceM)}`),
      ]);
      return el('button', {
        type: 'button',
        className: 'pl-tour history-tour-row',
        on: { click: () => openHistoryDetail(tour) },
      }, [
        el('div', { className: `pl-tour__body${index === tours.length - 1 ? ' pl-tour__body--last' : ''}` }, [
          el('div', { className: 'pl-tour__main' }, [
            el('div', { className: 'pl-tour__time', text: `${clock(tour.startedAt)} → ${clock(tour.endedAt)}` }),
            meta,
          ]),
          el('div', { className: 'pl-tour__side' }, [
            el('div', { className: 'pl-tour__duration', text: formatDuration(totals.realS) }),
            deltaText ? el('div', { className: `pl-tour__delta${deltaMin > 0 ? ' is-late' : ' is-early'}`, text: deltaText }) : null,
          ]),
          el('span', { className: 'pl-row__chevron' }, [icon('chevron', 15, { stroke: 2.4 })]),
        ]),
      ]);
    })));
  }

  return content;
}

function detail(state) {
  const tour = recomputeTotals(state.historyDetail);
  const totals = tour.totals;
  const skipped = tour.stops.filter((stop) => stop.status === 'skipped').length;
  const stateText = { done: 'Livrée', failed: 'Échec', skipped: 'Non visité', pending: 'Non traitée' };

  return el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
    createStats([
      { label: 'Temps total', value: formatDuration(totals.realS) },
      { label: 'Conduite', value: formatDuration(totals.drivingS) },
      { label: 'Sur place', value: formatDuration(totals.onSiteS) },
    ]),
    createStats([
      { label: 'Livrées', value: String(totals.delivered), tone: 'success' },
      { label: 'Échecs', value: String(totals.failed), tone: 'danger' },
      { label: 'Non visités', value: String(skipped) },
    ]),
    el('div', { className: 'pl-endline' }, [
      el('span', {}, [
        document.createTextNode('Prévu '),
        el('b', { text: clock(tour.prediction?.endAtPredicted) }),
        el('span', { className: 'pl-endline__muted', text: ` · Réel ${clock(tour.endedAt)}` }),
      ]),
      el('span', { className: 'pl-endline__muted', text: formatDistance(totals.plannedDistanceM) }),
    ]),
    sectionTitle('Chronologie'),
    el('div', { className: 'pl-group' }, tour.stops.map((stop, index) => {
      const [street, city] = splitLabel(stop.label);
      const tone = stop.status === 'done' ? 'success' : stop.status === 'failed' ? 'danger' : '';
      const time = stop.doneAt ?? stop.failedAt;
      return el('div', { className: 'pl-order' }, [
        el('span', { className: `pl-dot pl-dot--sm ${stop.status === 'done' ? 'pl-dot--done' : stop.status === 'failed' ? 'pl-dot--failed' : 'pl-dot--skipped'}`, text: String(stop.order) }),
        el('div', { className: `pl-order__body${index === tour.stops.length - 1 ? ' pl-order__body--last' : ''}` }, [
          el('div', { className: 'pl-order__label', attrs: { title: stop.label } }, [
            document.createTextNode(`${street} `),
            city ? el('span', { className: 'pl-order__city', text: city }) : null,
          ]),
          el('span', { className: `pl-live-row__state${tone ? ` pl-live-row__state--${tone}` : ''}`, text: `${stateText[stop.status] ?? 'En cours'}${time ? ` ${clock(time)}` : ''}` }),
        ]),
      ]);
    })),
    el('button', {
      type: 'button',
      className: 'pl-btn pl-btn--finish',
      text: 'Supprimer la tournée',
      on: { click: () => void removeHistoryTour(state.historyDetail) },
    }),
  ]);
}

/** Écran d'historique (maquette D4) : calendrier, liste du jour puis détail. */
export function renderHistory(root, state) {
  clear(root);

  const isDetail = Boolean(state.historyDetail);
  const detailTour = state.historyDetail;
  const header = sheetHeader({
    title: isDetail ? `${clock(detailTour.startedAt)} → ${clock(detailTour.endedAt)}` : 'Historique',
    subtitle: isDetail ? tourDay(detailTour) : '',
    onClose: isDetail ? closeHistoryDetail : () => setState({ screen: SCREENS.HOME }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', isDetail ? 'Retour au calendrier' : 'Fermer l’historique');

  let content;
  if (state.historyError) {
    content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
      el('div', { className: 'notice notice--warning' }, [icon('warning', 16), el('span', { text: state.historyError })]),
      el('button', { type: 'button', className: 'pl-btn pl-btn--secondary', text: 'Réessayer', on: { click: () => void refreshHistory() } }),
    ]);
  } else if (isDetail) {
    content = detail(state);
  } else if (state.historyLoading) {
    content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
      el('p', { className: 'home-sheet__intro', text: 'Chargement de l’historique…' }),
    ]);
  } else {
    content = calendar(state);
    if (state.historyTours.length === 0) {
      content.append(el('p', { className: 'pl-set-note pl-set-note--center pl-history-empty', text: 'Les tournées terminées apparaîtront ici.' }));
    }
  }

  const sheet = el('section', {
    className: 'sheet history-sheet pl-sheet',
    attrs: { 'aria-label': isDetail ? 'Détail d’une tournée archivée' : 'Historique des tournées' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
