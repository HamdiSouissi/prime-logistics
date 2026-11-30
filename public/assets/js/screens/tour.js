import { apiRequest } from '../api.js';
import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration, formatLeg } from '../ui/format.js';
import { confirmDialog } from '../ui/dialog.js';
import { animateCounters } from '../ui/motion.js';
import { createStats } from '../ui/stats.js';
import { SCREENS, getState, setState, updateQuietly } from '../state.js';
import { clearLocalState } from '../storage.js';
import { startLiveTour } from '../live-actions.js';
import { clockLabel, predictionRange } from '../core/prediction.js';
import { planTour } from './home.js';
import { cityOf, dayLabel, primaryButton, secondaryButton, sectionTitle, sheetHeader, splitLabel } from '../ui/clarte.js';
import { show } from '../ui/island.js';
import { attachDrag, gripButton } from '../ui/reorder-list.js';
import { deltaFromOptimal, deltaLabel, evaluateOrder, moveItem, sameOrder } from '../tour-reorder.js';

// Chaque objet tour ne déclenche qu'une seule demande ; le texte est mémorisé pour les rendus suivants.
const tourSummaries = new WeakMap();

/** Remplit l'emplacement réservé, sans jamais bloquer l'affichage de la tournée. */
function showSummary(slot, text) {
  if (!slot) return;
  clear(slot);
  slot.append(icon('sparkle', 16), el('span', { text }));
  slot.hidden = false;
}

/** Résumé facultatif : échec silencieux, emplacement laissé masqué. */
async function loadSummary(tour, state, slot) {
  try {
    const labels = tour.order
      .map((id) => state.stops.find((stop) => stop.id === id)?.label)
      .filter((label) => typeof label === 'string' && label !== '');
    const data = await apiRequest('summary', {
      labels,
      distance_m: tour.total_distance_m,
      duration_s: tour.total_duration_s,
    });
    const text = typeof data?.summary === 'string' ? data.summary.trim() : '';
    if (text !== '') {
      tourSummaries.set(tour, text);
      showSummary(slot, text);
      return;
    }
  } catch {
    // Aucune alerte : le résumé n'est pas indispensable à la tournée.
  }
  tourSummaries.set(tour, null);
}

/** Carte « Fin prévue » : heure, fourchette et état du trafic (maquette D5). */
function predictionCard(tour, departAt, override = null) {
  const end = override?.end ?? tour.endAtPredicted ?? tour.prediction?.endAtPredicted;
  const [low, high] = predictionRange(end, departAt);
  const delay = Math.round((Number(tour.trafficDelayS) || 0) / 60);
  const live = Boolean(tour.traffic?.used);
  const pill = override?.pill ?? (live
    ? `Trafic +${delay} min${peakLabel(departAt, end)}`
    : 'Estimation sans trafic en direct');
  const pillClass = override?.pillClass ?? `pl-traffic${live ? '' : ' pl-traffic--off'}`;
  const range = override?.range ?? `entre ${clockLabel(low)} et ${clockLabel(high)}`;

  return el('div', { className: 'pl-forecast' }, [
    el('div', { className: 'pl-forecast__main' }, [
      el('span', { className: 'pl-forecast__label', text: 'Fin prévue' }),
      el('strong', { className: 'pl-forecast__time', text: `~${clockLabel(end)}` }),
    ]),
    el('div', { className: 'pl-forecast__side' }, [
      el('span', { className: 'pl-forecast__range', text: range }),
      el('span', { className: pillClass, text: pill, attrs: override ? { 'aria-live': 'polite' } : {} }),
    ]),
  ]);
}

/** « · pointe 7 h – 9 h 30 » quand la tournée traverse une heure de pointe. */
function peakLabel(start, end) {
  const s = Date.parse(start); const e = Date.parse(end);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return '';
  const minutes = (value) => { const d = new Date(value); return d.getHours() * 60 + d.getMinutes(); };
  const a = minutes(s); const b = e - s > 86400000 ? 1440 : minutes(e);
  const overlaps = (from, to) => (a <= b ? a < to && b > from : true);
  if (overlaps(420, 570)) return ' · pointe 7 h – 9 h 30';
  if (overlaps(960, 1170)) return ' · pointe 16 h – 19 h 30';
  return '';
}

function orderRow({ dot, label, eta, leg, last = false, tail = null, className = '', dataset = {}, exact = false }) {
  const [street, city] = splitLabel(label);
  return el('div', { className: `pl-order ${className}`.trim(), dataset }, [
    dot,
    el('div', { className: `pl-order__body${last ? ' pl-order__body--last' : ''}` }, [
      el('div', { className: 'pl-order__label', attrs: { title: label } }, [
        document.createTextNode(`${street} `),
        city ? el('span', { className: 'pl-order__city', text: city }) : null,
      ]),
      el('div', { className: 'pl-order__times' }, [
        el('div', { className: 'pl-order__eta', text: eta ? `${exact ? '' : '~'}${clockLabel(eta)}` : '' }),
        el('div', { className: 'pl-order__leg', text: leg ?? '' }),
      ]),
      tail,
    ]),
  ]);
}

function buildSteps(state) {
  const tour = state.tour;
  const rows = [];
  tour.order.forEach((id, index) => {
    const stop = state.stops.find((item) => item.id === id);
    if (!stop) return;
    const leg = tour.legs[index];
    const eta = tour.eta?.[id] ?? tour.prediction?.etaAt?.[index];
    rows.push(orderRow({
      dot: el('span', { className: 'pl-dot pl-dot--stop pl-dot--sm', text: String(index + 1) }),
      label: stop.label,
      eta,
      leg: leg ? formatDuration(leg.duration_s) : null,
    }));
  });
  const lastLeg = tour.legs[tour.legs.length - 1];
  const depotCity = cityOf(state.depot?.label);
  rows.push(orderRow({
    dot: el('span', { className: 'pl-tile pl-tile--sm' }, [icon('houseFill', 12, { fill: true })]),
    label: `Retour au dépôt${depotCity ? `, ${depotCity}` : ''}`,
    eta: tour.endAtPredicted ?? tour.prediction?.endAtPredicted,
    leg: lastLeg ? formatDuration(lastLeg.duration_s) : null,
    last: true,
  }));
  return el('div', { className: 'pl-group' }, rows);
}

function departNode(state) {
  const input = el('input', {
    attrs: { type: 'time', id: 'tour-depart-time', value: clockLabel(state.departAt), 'aria-label': 'Heure de départ', step: '60' },
    on: {
      change: (event) => {
        const value = event.target.value;
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return;
        const date = (state.departAt ?? new Date().toISOString()).slice(0, 10);
        updateQuietly({ departAt: `${date}T${value}:00` });
        setState({ tour: null, fitToken: state.fitToken + 1 });
        void planTour();
      },
    },
  });
  input.className = 'stat__input';
  return el('span', { className: 'stat__time-wrap' }, [
    el('span', { className: 'stat__value stat__value--editable stat__value--time', text: clockLabel(state.departAt), attrs: { 'aria-hidden': 'true' } }),
    input,
  ]);
}

/** Construit l'écran « Tournée prête » (maquette D5). */
export function renderTour(root, state) {
  clear(root);
  const tour = state.tour;
  if (!tour) {
    root.append(el('div', { className: 'sheet tour-sheet pl-sheet' }, [
      el('p', { className: 'home-sheet__intro', text: 'Aucune tournée calculée pour le moment.' }),
    ]));
    return;
  }

  if (state.tourEdit) {
    renderEditor(root, state);
    return;
  }

  const custom = Boolean(tour.custom);
  const header = sheetHeader({
    title: custom ? 'Votre tournée' : 'Tournée optimisée',
    subtitle: `${dayLabel()} · ${tour.order.length} arrêt${tour.order.length > 1 ? 's' : ''}`,
    badge: custom
      ? el('span', { className: 'pl-badge pl-badge--custom' }, [icon('reorder', 13, { stroke: 2.4 }), document.createTextNode('Ordre personnalisé')])
      : el('span', { className: 'pl-badge pl-badge--success' }, [icon('check2', 12, { stroke: 3 }), document.createTextNode('Optimisée')]),
  });

  const optimalDelta = custom && tour.optimal ? deltaFromOptimal(evaluateOrder(tour, tour.order, editContext(state)), evaluateOrder(tour, tour.optimal.order, editContext(state))) : null;
  const fixed = el('div', { className: 'pl-fixed' }, [
    predictionCard(tour, state.departAt, optimalDelta && optimalDelta.minutes !== 0
      ? { pill: deltaLabel(optimalDelta).replace(/ · [^ ]+ km/, ''), pillClass: `pl-traffic${optimalDelta.minutes < 0 ? ' pl-traffic--better' : ''}` }
      : null),
    createStats([
      { label: 'Départ', node: departNode(state) },
      { label: 'Distance', value: formatDistance(tour.total_distance_m) },
      { label: 'Conduite', value: formatDuration(tour.drivingS || tour.total_duration_s) },
      { label: 'Arrêts', value: formatDuration(tour.serviceS) },
    ]),
    orderSection(state, custom),
  ]);

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [buildSteps(state)]);

  const startButton = primaryButton(
    state.liveTour?.status === 'in_progress' ? 'Reprendre la tournée' : 'Démarrer la tournée',
    { iconName: 'play', onClick: () => void startLiveTour() },
  );
  startButton.querySelector('svg')?.setAttribute('fill', 'currentColor');

  const sheet = el('section', {
    className: 'sheet tour-sheet pl-sheet',
    attrs: { 'aria-label': 'Résultat de la tournée' },
  }, [header, fixed, content, el('div', { className: 'sheet-footer pl-footer' }, [startButton])]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
  animateCounters(sheet);
}

/* ===== « Réorganiser la tournée » (maquettes R1–R4, validées le 29/11/2026) ===== */

let previousEditOrder = null;
let editScrollTop = 0;
let lastSaved = null;

function editContext(state) {
  return { depot: state.depot, stops: state.stops, departAt: state.departAt };
}

/** Titre de la liste + bouton « ⇅ Réorganiser » et, si l'ordre est personnalisé, le lien de retour. */
function orderSection(state, custom) {
  const aside = state.learning?.tours >= 5 ? 'durées apprises' : `${Math.round((Number(state.settings?.serviceS) || 1200) / 60)} min sur place par arrêt`;
  const tour = state.tour;
  const canEdit = tour.order.length > 1 && state.liveTour?.status !== 'in_progress';
  const left = el('div', { className: 'pl-section__stack' }, [
    el('span', { className: 'pl-section__title', text: custom ? 'Votre ordre' : 'Ordre optimisé' }),
    custom
      ? el('button', { className: 'pl-link', text: 'Revenir à l’ordre optimisé', attrs: { type: 'button' }, on: { click: () => void resetToOptimal() } })
      : el('span', { className: 'pl-section__aside pl-section__aside--left', text: aside }),
  ]);
  const button = canEdit
    ? el('button', {
      className: 'pl-reorder-btn',
      attrs: { type: 'button' },
      on: { click: () => openEditor() },
    }, [icon('reorder', 16, { stroke: 2.2 }), document.createTextNode('Réorganiser')])
    : null;
  return el('div', { className: 'pl-section pl-section--reorder' }, [left, button]);
}

function openEditor() {
  const state = getState();
  if (!state.tour) return;
  previousEditOrder = [...state.tour.order];
  editScrollTop = 0;
  setState({ tourEdit: { order: [...state.tour.order], initial: [...state.tour.order] }, highlightedStopId: null });
}

function cancelEditor() {
  previousEditOrder = null;
  setState({ tourEdit: null });
}

/** Ligne verrouillée : départ ou retour au dépôt. */
function lockedRow(state, label, eta, leg, last, exact = false) {
  const depotCity = cityOf(state.depot?.label);
  return orderRow({
    dot: el('span', { className: 'pl-tile pl-tile--sm' }, [icon('houseFill', 12, { fill: true })]),
    label: `${label}${depotCity ? `, ${depotCity}` : ''}`,
    eta,
    leg,
    last,
    exact,
    className: 'pl-order--locked',
    tail: el('span', { className: 'pl-order__lock', attrs: { 'aria-label': 'Position fixe', role: 'img' } }, [icon('lock', 15, { stroke: 2.2 })]),
  });
}

/** Écran d'édition : même panneau, poignées ⠿, chiffres recalculés en direct. */
function renderEditor(root, state) {
  const tour = state.tour;
  const edit = state.tourEdit;
  const ctx = editContext(state);
  const evaluation = evaluateOrder(tour, edit.order, ctx);
  const optimalOrder = tour.optimal?.order && sameOrder([...tour.optimal.order].sort(), [...edit.order].sort())
    ? tour.optimal.order : null;
  const optimalEval = optimalOrder ? evaluateOrder(tour, optimalOrder, ctx) : null;
  const isOptimal = optimalOrder ? sameOrder(edit.order, optimalOrder) : !tour.custom && sameOrder(edit.order, tour.order);
  const delta = optimalEval ? deltaFromOptimal(evaluation, optimalEval) : null;
  const changedIds = new Set(previousEditOrder
    ? edit.order.filter((id, index) => previousEditOrder[index] !== id)
    : []);
  previousEditOrder = [...edit.order];

  const header = sheetHeader({
    title: 'Réorganiser',
    subtitle: 'Maintenez ⠿ et glissez pour changer l’ordre',
  });

  const card = predictionCard(tour, state.departAt, {
    end: evaluation.endAt,
    range: isOptimal || !optimalEval ? 'Ordre optimisé' : `optimisé : ~${clockLabel(optimalEval.endAt)}`,
    // La ligne du dessus donne déjà la fin optimisée : la pastille reste courte (« +8 min · +2,8 km »).
    pill: isOptimal ? 'Meilleur ordre' : delta ? deltaLabel(delta).replace(' par rapport à l’optimisé', '') : 'Estimation locale',
    pillClass: isOptimal || (delta && delta.minutes < 0) ? 'pl-traffic pl-traffic--better' : 'pl-traffic',
  });

  const fixed = el('div', { className: 'pl-fixed' }, [
    card,
    createStats([
      { label: 'Départ', value: clockLabel(state.departAt) },
      { label: 'Distance', value: formatDistance(evaluation.distanceM) },
      { label: 'Conduite', value: formatDuration(evaluation.drivingS) },
      { label: 'Arrêts', value: formatDuration(evaluation.serviceS) },
    ]),
    sectionTitle('Votre ordre', 'Départ et retour fixes'),
  ]);

  const rows = [lockedRow(state, 'Départ du dépôt', state.departAt, null, false, true)];
  edit.order.forEach((id, index) => {
    const stop = state.stops.find((item) => item.id === id);
    if (!stop) return;
    const leg = evaluation.legs[index];
    const handle = gripButton(splitLabel(stop.label)[0], index, edit.order.length);
    const row = orderRow({
      dot: el('span', { className: 'pl-dot pl-dot--stop pl-dot--sm', text: String(index + 1) }),
      label: stop.label,
      eta: evaluation.eta[id],
      leg: leg ? formatDuration(leg.duration_s) : null,
      className: `pl-order--editable${changedIds.has(id) ? ' is-moved' : ''}`,
      dataset: { stopId: id, index: String(index) },
      tail: handle,
    });
    rows.push(row);
  });
  const lastLeg = evaluation.legs[evaluation.legs.length - 1];
  rows.push(lockedRow(state, 'Retour au dépôt', evaluation.endAt, lastLeg ? formatDuration(lastLeg.duration_s) : null, true));
  const list = el('div', { className: 'pl-group pl-group--editing' }, rows);
  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [list]);

  const unchanged = sameOrder(edit.order, edit.initial);
  const footer = el('div', { className: 'sheet-footer pl-footer pl-footer--split' }, [
    secondaryButton('Annuler', { onClick: cancelEditor }),
    primaryButton('Enregistrer l’ordre', { onClick: () => void saveOrder(), disabled: unchanged }),
  ]);

  const sheet = el('section', {
    className: 'sheet tour-sheet pl-sheet is-editing',
    attrs: { 'aria-label': 'Réorganiser la tournée' },
  }, [header, fixed, content, footer]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
  content.scrollTop = editScrollTop;
  attachDrag(list, content, { getOrder: () => getState().tourEdit?.order ?? [], apply: applyOrder });
}

/** Applique un nouvel ordre : la liste, la carte et les chiffres se redessinent ensemble. */
function applyOrder(order, scroller) {
  const state = getState();
  if (!state.tourEdit || sameOrder(order, state.tourEdit.order)) return;
  editScrollTop = scroller?.scrollTop ?? 0;
  setState({ tourEdit: { ...state.tourEdit, order } });
}

/** Tournée locale (sans réseau) pour un ordre : repli si l'enregistrement échoue. */
function localTour(state, order) {
  const tour = state.tour;
  const evaluation = evaluateOrder(tour, order, editContext(state));
  return {
    ...tour,
    order: evaluation.order,
    legs: evaluation.legs,
    eta: evaluation.eta,
    endAtPredicted: evaluation.endAt,
    prediction: tour.prediction ? { ...tour.prediction, endAtPredicted: evaluation.endAt, etaAt: evaluation.order.map((id) => evaluation.eta[id]) } : null,
    drivingS: evaluation.drivingS,
    serviceS: evaluation.serviceS,
    total_distance_m: evaluation.distanceM,
    total_duration_s: evaluation.drivingS,
    geometry: null,
    custom: true,
    optimal: tour.optimal ?? null,
  };
}

/** « Enregistrer l'ordre » : un seul appel pour la prévision et le vrai tracé ; repli local hors ligne. */
async function saveOrder() {
  const state = getState();
  const edit = state.tourEdit;
  if (!state.tour || !edit) return;
  const previousTour = state.tour;
  const optimizedTour = state.optimizedTour ?? (previousTour.custom ? null : previousTour);
  const optimal = previousTour.optimal ?? null;

  if (optimal?.order && sameOrder(edit.order, optimal.order) && optimizedTour) {
    finishSave(optimizedTour, previousTour, optimizedTour);
    return;
  }

  let saved = null;
  if (!state.offline) {
    try {
      saved = await planTour({ fixedOrder: edit.order, optimal });
    } catch {
      saved = null;
    }
  }
  if (!saved) {
    saved = localTour(getState(), edit.order);
    show({ icon: 'info', title: 'Ordre enregistré hors ligne', detail: 'Durées estimées sur l’appareil', duration: 3000 });
  }
  finishSave(saved, previousTour, optimizedTour);
}

function finishSave(tour, previousTour, optimizedTour) {
  previousEditOrder = null;
  lastSaved = { previousTour, optimizedTour };
  const state = getState();
  setState({ tour, tourEdit: null, optimizedTour: tour.custom ? optimizedTour : null, fitToken: state.fitToken + 1 });
  const ctx = editContext(getState());
  const delta = tour.custom && tour.optimal
    ? deltaFromOptimal(evaluateOrder(tour, tour.order, ctx), evaluateOrder(tour, tour.optimal.order, ctx))
    : null;
  const end = tour.endAtPredicted ?? tour.prediction?.endAtPredicted;
  show({
    tone: 'success',
    title: tour.custom ? 'Ordre enregistré' : 'Ordre optimisé rétabli',
    detail: `Fin prévue ~${clockLabel(end)}${delta && delta.minutes ? ` · ${delta.minutes > 0 ? '+' : '−'}${Math.abs(delta.minutes)} min` : ''}`,
    action: {
      label: 'Annuler',
      onClick: () => {
        if (!lastSaved) return;
        const { previousTour: before, optimizedTour: kept } = lastSaved;
        lastSaved = null;
        setState({ tour: before, tourEdit: null, optimizedTour: before.custom ? kept : null, fitToken: getState().fitToken + 1 });
      },
    },
    duration: 5000,
  });
}

/** « Revenir à l'ordre optimisé » : instantané si l'optimisation est en mémoire, sinon nouveau calcul. */
async function resetToOptimal() {
  const state = getState();
  if (state.optimizedTour && !state.optimizedTour.custom) {
    finishSave(state.optimizedTour, state.tour, state.optimizedTour);
    return;
  }
  setState({ fitToken: state.fitToken + 1 });
  await planTour();
}
