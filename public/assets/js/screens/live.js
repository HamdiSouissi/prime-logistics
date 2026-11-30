import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration } from '../ui/format.js';
import { createStats } from '../ui/stats.js';
import { nextStop, recomputeTotals } from '../live-tour.js';
import {
  discardLiveTour, finishLiveTour, launchNavigation, leaveLiveScreen, openNavigationTo,
  markArrived, markDone, markFailed, openNavigationSettings,
  recalculateTraffic, openLiveEditor, closeLiveEditor, saveLiveOrder, liveSplit,
} from '../live-actions.js';
import { getState, setState } from '../state.js';
import { evaluateOrder, sameOrder } from '../tour-reorder.js';
import { attachDrag, gripButton } from '../ui/reorder-list.js';
import { sheetHeader, primaryButton, secondaryButton } from '../ui/clarte.js';
import { recalculateLive } from '../core/prediction.js';
import { loadNavProvider } from '../storage.js';
import { fitCurrentBounds } from '../map.js';
import { cityOf, sectionTitle, splitLabel } from '../ui/clarte.js';

/** Recadre la carte quand l'animation d'entrée du panneau est finie : la géométrie est alors stable. */
function fitAfterEntryAnimation() {
  const screen = document.getElementById('live-screen');
  if (!screen) return;
  let done = false;

  const finish = () => {
    if (done) return;
    done = true;
    screen.removeEventListener('animationend', onEnd);
    if (document.body.dataset.screen !== 'live' || screen.hidden) return;
    fitCurrentBounds();
  };
  const onEnd = (event) => {
    if (event.target === screen && event.animationName === 'screen-in') finish();
  };

  screen.addEventListener('animationend', onEnd);
  // Sans animation (mouvement réduit), deux images suffisent pour mesurer l'état stable.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!done && screen.getAnimations().every((animation) => animation.playState === 'finished')) finish();
  }));
}

window.addEventListener('prime:screen-change', (event) => {
  if (event.detail?.screen === 'live') fitAfterEntryAnimation();
});

function clock(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}

/** Libellé de l'application de navigation choisie (DESIGN §5.3). */
function providerLabel() {
  const saved = loadNavProvider(environment());
  if (saved === 'waze') return 'Waze';
  if (saved === 'apple') return 'Plans';
  if (saved === 'google') return 'Google Maps';
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'Plans' : 'Google Maps';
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
  if (stop.status === 'skipped') return 'skipped';
  return 'pending';
}

/** Écart affiché par rapport à la prévision figée au départ (maquette D2). */
function predictionStats(tour, forecast) {
  const current = nextStop(tour);
  const diffS = Math.round(forecast?.diffS ?? 0);
  const late = diffS > 0;
  const diffMin = Math.round(Math.abs(diffS) / 60);
  const diffLabel = diffMin === 0 ? 'À l’heure' : late ? 'En retard de' : 'En avance de';
  const diffValue = diffMin === 0 ? '0 min' : formatDuration(Math.abs(diffS));
  // Plus d'arrêt : l'arrivée prévue est celle au dépôt (maintenant + dernier tronçon).
  const lastLeg = (tour.plan?.legs ?? []).at(-1);
  const depotEta = !current && tour.status !== 'completed' && lastLeg
    ? new Date(Date.now() + Number(lastLeg.duration_s ?? lastLeg.durationS ?? 0) * 1000).toISOString()
    : null;
  const nextArrival = depotEta ? `~${clock(depotEta)}` : !current || tour.status === 'completed'
    ? '—'
    : current.status === 'arrived' ? clock(current.arrivedAt) : `~${clock(forecast?.etaAt?.[current.id])}`;

  return createStats([
    { label: current?.status === 'arrived' ? 'Arrivé à' : 'Arrivée prévue', value: nextArrival },
    { label: 'Fin prévue', value: forecast?.endAt ? `~${clock(forecast.endAt)}` : depotEta ? `~${clock(depotEta)}` : '—' },
    { label: diffLabel, value: diffValue, tone: diffMin === 0 ? '' : late ? 'danger' : 'success' },
  ]);
}

/** Bouton d'action : icône au-dessus du libellé (64 px), désactivé = estompé. */
function actionButton(label, { variant, glyph, disabled, disabledHint, onActivate, iconOptions = {} } = {}) {
  const node = el('button', {
    type: 'button',
    className: `pl-action pl-action--${variant}${disabled ? ' is-disabled' : ''}`,
    attrs: { 'aria-disabled': disabled ? 'true' : 'false', 'aria-label': label, title: disabled ? disabledHint : label },
  }, [icon(glyph, 22, iconOptions), el('span', { text: label })]);
  if (disabled) node.addEventListener('click', (event) => event.preventDefault());
  else node.addEventListener('click', onActivate);
  return node;
}

/** Les quatre boutons sur une seule ligne. « Échec » est possible dès « En route ». */
function actionsRow(stop) {
  const arrived = stop.status === 'arrived';
  const settled = ['done', 'failed', 'skipped'].includes(stop.status);
  return el('div', { className: 'pl-actions' }, [
    actionButton('Y aller', {
      variant: 'go', glyph: 'navigate', iconOptions: { fill: true },
      disabled: settled, disabledHint: 'Arrêt déjà traité',
      onActivate: () => void launchNavigation(stop.id),
    }),
    actionButton('Arrivé', {
      variant: 'plain', glyph: 'pinOutline', iconOptions: { stroke: 2 },
      disabled: arrived || settled, disabledHint: arrived ? 'Déjà enregistrée' : 'Arrêt déjà traité',
      onActivate: () => void markArrived(stop.id),
    }),
    actionButton('Terminé', {
      variant: 'done', glyph: 'checkCircle', iconOptions: { stroke: 2.4 },
      disabled: !arrived, disabledHint: 'Disponible après Arrivé',
      onActivate: () => markDone(stop.id),
    }),
    actionButton('Échec', {
      variant: 'fail', glyph: 'xCircle', iconOptions: { stroke: 2.4 },
      disabled: settled, disabledHint: 'Arrêt déjà traité',
      onActivate: () => void markFailed(stop.id),
    }),
  ]);
}

/** Durée et distance du tronçon vers le prochain arrêt, depuis le plan. */
function legStats(tour, stopId) {
  const order = tour.plan?.order ?? [];
  const legs = tour.plan?.legs ?? [];
  const index = order.indexOf(stopId);
  const leg = legs[index];
  if (!leg) return null;
  return {
    durationS: Number(leg.duration_s ?? leg.durationS),
    distanceM: Number(leg.distance_m ?? leg.distanceM),
  };
}

/** Bloc « Prochain arrêt » : rouge, adresse 24 px, temps et distance à droite. */
function nextStopHead(stop, tour, position) {
  const stats = legStats(tour, stop.id) ?? {};
  const durationS = Number(stats.durationS);
  const distanceM = Number(stats.distanceM);
  const hasStats = Number.isFinite(durationS) && Number.isFinite(distanceM);
  const [street, city] = splitLabel(stop.label);
  // « en route depuis » : dernier départ connu (navigation, arrêt précédent ou début de tournée).
  const previous = tour.stops
    .map((item) => item.doneAt ?? item.failedAt ?? item.skippedAt)
    .filter(Boolean)
    .sort()
    .pop();
  const leftAt = stop.navLaunchedAt ?? previous ?? tour.startedAt;
  const since = stop.status === 'arrived'
    ? `arrivé à ${clock(stop.arrivedAt)}`
    : leftAt ? `en route depuis ${clock(leftAt)}` : 'à venir';

  return el('div', { className: 'pl-next' }, [
    el('div', { className: 'pl-next__main' }, [
      el('span', { className: 'pl-next__eyebrow', text: `Prochain arrêt · ${position} sur ${tour.stops.length}` }),
      el('h2', { className: 'pl-next__address', attrs: { title: stop.label }, text: street }),
      el('span', { className: 'pl-next__sub', text: [city, since].filter(Boolean).join(' · ') }),
    ]),
    el('div', { className: 'pl-next__side' }, [
      el('strong', { className: 'pl-next__time', text: hasStats ? formatDuration(durationS) : '—' }),
      el('span', { className: 'pl-next__distance', text: hasStats ? formatDistance(distanceM) : '' }),
    ]),
  ]);
}

/** Fin de parcours : prochaine étape = retour au dépôt (DESIGN §5.3, demande client). */
function depotHead(tour) {
  const [street, city] = splitLabel(tour.depot?.label ?? 'Dépôt');
  const depotLng = tour.depot?.lon ?? tour.depot?.lng;
  const lastLeg = (tour.plan?.legs ?? []).at(-1);
  const durationS = Number(lastLeg?.duration_s ?? lastLeg?.durationS);
  const distanceM = Number(lastLeg?.distance_m ?? lastLeg?.distanceM);
  return el('div', { className: 'pl-next' }, [
    el('div', { className: 'pl-next__main' }, [
      el('span', { className: 'pl-next__eyebrow', text: 'Tous les arrêts sont traités · retour au dépôt' }),
      el('h2', { className: 'pl-next__address', attrs: { title: tour.depot?.label ?? '' }, text: street || 'Dépôt' }),
      el('span', { className: 'pl-next__sub', text: city }),
    ]),
    Number.isFinite(durationS) && Number.isFinite(depotLng) ? el('div', { className: 'pl-next__side' }, [
      el('strong', { className: 'pl-next__time', text: formatDuration(durationS) }),
      el('span', { className: 'pl-next__distance', text: Number.isFinite(distanceM) ? formatDistance(distanceM) : '' }),
    ]) : null,
  ]);
}

/** « Y aller » vers le dépôt + « Fin de tournée », sur une ligne. */
function depotActions(tour) {
  const lat = Number(tour.depot?.lat);
  const lng = Number(tour.depot?.lon ?? tour.depot?.lng);
  const go = el('button', {
    type: 'button',
    className: 'pl-btn pl-btn--primary',
    attrs: { disabled: !Number.isFinite(lat) || !Number.isFinite(lng) },
    on: { click: () => openNavigationTo(lat, lng) },
  }, [icon('navigate', 19, { fill: true }), document.createTextNode('Y aller au dépôt')]);
  return el('div', { className: 'pl-depot-actions' }, [go]);
}

/** Une ligne de la liste « Tous les arrêts ». */
function stopLine(stop, { active, eta }) {
  const state = stopState(stop);
  const [street, city] = splitLabel(stop.label);
  let dot; let right; let tone = '';
  if (state === 'done') {
    dot = el('span', { className: 'pl-dot pl-dot--done pl-dot--sm', attrs: { 'aria-label': `Arrêt ${stop.order} livré` } }, [icon('check2', 13, { stroke: 3 })]);
    right = `Livrée ${clock(stop.doneAt)}`; tone = 'success';
  } else if (state === 'failed') {
    dot = el('span', { className: 'pl-dot pl-dot--failed pl-dot--sm', attrs: { 'aria-label': `Arrêt ${stop.order} en échec` } }, [icon('close', 12, { stroke: 3 })]);
    right = `Échec ${clock(stop.failedAt ?? stop.doneAt)}`; tone = 'danger';
  } else if (state === 'skipped') {
    dot = el('span', { className: 'pl-dot pl-dot--skipped pl-dot--sm', text: '–' });
    right = 'Non visité';
  } else if (active) {
    dot = el('span', { className: 'pl-dot pl-dot--stop pl-dot--sm', text: String(stop.order) });
    right = stop.status === 'arrived' ? `Arrivé ${clock(stop.arrivedAt)}` : 'En route'; tone = 'stop';
  } else {
    dot = el('span', { className: 'pl-dot pl-dot--next pl-dot--sm', text: String(stop.order) });
    right = eta ? `~${clock(eta)}` : '';
  }
  const struck = ['done', 'failed', 'skipped'].includes(state);
  return el('div', {
    className: `pl-order pl-live-row${active ? ' is-active' : ''}`,
    attrs: active ? { 'aria-current': 'step' } : {},
  }, [
    dot,
    el('div', { className: 'pl-order__body' }, [
      el('div', { className: `pl-order__label${struck ? ' is-struck' : ''}${active ? ' is-strong' : ''}`, attrs: { title: stop.label } }, [
        document.createTextNode(`${street} `),
        city ? el('span', { className: 'pl-order__city', text: city }) : null,
      ]),
      el('span', { className: `pl-live-row__state${tone ? ` pl-live-row__state--${tone}` : ''}`, text: right }),
    ]),
  ]);
}

/** Construit l'écran « Tournée en cours » (maquette D2). */
export function renderLive(root, state) {
  clear(root);

  if (!state.liveTour) {
    root.append(el('section', { className: 'sheet live-sheet pl-sheet' }, [
      el('div', { className: 'sheet-scroll pl-scroll' }, [
        el('p', { className: 'home-sheet__intro', text: 'Aucune tournée en cours.' }),
      ]),
      el('div', { className: 'sheet-footer pl-footer' }, [
        el('button', { type: 'button', className: 'pl-btn pl-btn--primary', text: 'Retour à l’accueil', on: { click: leaveLiveScreen } }),
      ]),
    ]));
    return;
  }

  if (state.liveEdit && state.liveTour.status === 'in_progress') {
    renderLiveEditor(root, state);
    return;
  }

  const tour = recomputeTotals(state.liveTour);
  const current = nextStop(tour);
  const position = current ? tour.stops.findIndex((stop) => stop.id === current.id) + 1 : 0;
  const settled = tour.stops.filter((stop) => ['done', 'failed', 'skipped'].includes(stop.status)).length;
  const forecast = recalculateLive(tour);

  const header = el('div', { className: 'sheet-drag-header pl-head pl-head--live' }, [
    sheetHandle(),
    current
      ? nextStopHead(current, tour, position)
      : depotHead(tour),
  ]);

  const delayMin = Math.round((Number(tour.plan?.traffic?.delayS ?? tour.trafficDelayS) || 0) / 60);
  const liveTraffic = Boolean(tour.plan?.traffic?.used);
  const controls = el('div', { className: 'pl-fixed pl-fixed--always' }, [
    el('div', { className: 'pl-open-only' }, [predictionStats(tour, forecast)]),
    current ? actionsRow(current) : depotActions(tour),
    el('div', { className: 'pl-navrow' }, [
      el('span', { className: 'pl-navrow__app' }, [
        document.createTextNode(`${providerLabel()} · `),
        el('button', { type: 'button', className: 'pl-link', text: 'Changer', on: { click: openNavigationSettings } }),
      ]),
      el('button', {
        type: 'button',
        className: `pl-traffic pl-traffic--button${liveTraffic ? '' : ' pl-traffic--off'}`,
        attrs: { 'aria-label': 'Recalculer avec le trafic actuel' },
        on: { click: () => void recalculateTraffic() },
      }, [
        icon('refresh2', 14, { stroke: 2.4 }),
        document.createTextNode(liveTraffic ? `+${delayMin} min trafic · Recalculer` : 'Recalculer avec le trafic'),
      ]),
    ]),
    liveSection(tour, settled),
  ]);

  const rows = tour.stops.map((stop) => stopLine(stop, {
    active: stop.id === current?.id,
    eta: forecast?.etaAt?.[stop.id] ?? stop.etaAt,
  }));
  if (tour.depot) {
    const city = cityOf(tour.depot.label);
    rows.push(el('div', { className: 'pl-order' }, [
      el('span', { className: 'pl-tile pl-tile--sm' }, [icon('houseFill', 12, { fill: true })]),
      el('div', { className: 'pl-order__body pl-order__body--last' }, [
        el('div', { className: 'pl-order__label' }, [
          document.createTextNode('Retour au dépôt '),
          city ? el('span', { className: 'pl-order__city', text: city }) : null,
        ]),
        el('span', { className: 'pl-live-row__state', text: forecast?.endAt ? `~${clock(forecast.endAt)}` : '' }),
      ]),
    ]));
  }

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [el('div', { className: 'pl-group' }, rows)]);
  if (tour.status === 'in_progress') {
    content.append(el('button', {
      type: 'button',
      className: 'pl-btn pl-btn--finish',
      text: 'Fin de tournée',
      on: { click: () => void finishLiveTour() },
    }));
  }

  const sheet = el('section', {
    className: 'sheet live-sheet pl-sheet',
    attrs: { 'aria-label': 'Tournée en cours' },
  }, [header, controls, content, el('div', { className: 'pl-safe' })]);
  sheet.dataset.reducedHeight = current ? '262' : '200';

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);

  requestAnimationFrame(() => {
    if (content.isConnected) content.scrollTop = 0;
  });
}


/* ===== Réorganiser pendant la tournée (validé le 29/11/2026) ===== */

let liveScrollTop = 0;
let previousLiveOrder = null;

/** Titre « Tous les arrêts · x/n » + bouton « ⇅ Réorganiser » (au moins 2 arrêts restants). */
function liveSection(tour, settled) {
  const canEdit = tour.status === 'in_progress' && liveSplit(tour).movable.length > 1;
  if (!canEdit) return sectionTitle(`Tous les arrêts · ${settled}/${tour.stops.length}`, '« ~ » estimé avec trafic');
  return el('div', { className: 'pl-section pl-section--reorder' }, [
    el('div', { className: 'pl-section__stack' }, [
      el('span', { className: 'pl-section__title', text: `Tous les arrêts · ${settled}/${tour.stops.length}` }),
      el('span', { className: 'pl-section__aside pl-section__aside--left', text: '« ~ » estimé avec trafic' }),
    ]),
    el('button', {
      className: 'pl-reorder-btn',
      attrs: { type: 'button' },
      on: { click: () => { liveScrollTop = 0; previousLiveOrder = null; openLiveEditor(); } },
    }, [icon('reorder', 16, { stroke: 2.2 }), document.createTextNode('Réorganiser')]),
  ]);
}

/** Évaluation locale d'un ordre des arrêts restants, recalée sur la fin prévue actuelle. */
function liveEvaluation(tour, order, initial) {
  const split = liveSplit(tour);
  const pseudo = {
    order: Array.isArray(tour.plan?.order) && tour.plan.order.length ? tour.plan.order : tour.stops.map((stop) => stop.id),
    matrix: tour.plan?.matrix ?? null,
    serviceById: Object.fromEntries(tour.stops.map((stop) => [stop.id, Number(stop.serviceSPredicted) || 1200])),
  };
  const arrived = split.locked.find((stop) => stop.status === 'arrived');
  const now = Date.now();
  const left = arrived?.arrivedAt
    ? Math.max(0, (Number(arrived.serviceSPredicted) || 1200) * 1000 - (now - Date.parse(arrived.arrivedAt)))
    : 0;
  const ctx = { depot: tour.depot, stops: tour.stops, departAt: new Date(now + left).toISOString(), originId: split.originId };
  const next = evaluateOrder(pseudo, order, ctx);
  const base = evaluateOrder(pseudo, initial, ctx);
  // Fin affichée = fin prévue actuelle (écran Tournée en cours) + écart entre les deux ordres.
  const forecast = recalculateLive(tour);
  const shiftMs = Date.parse(next.endAt) - Date.parse(base.endAt);
  const currentEnd = Date.parse(forecast?.endAt ?? base.endAt);
  const offset = Number.isFinite(currentEnd) ? currentEnd - Date.parse(base.endAt) : 0;
  const eta = Object.fromEntries(Object.entries(next.eta).map(([id, at]) => [id, new Date(Date.parse(at) + offset).toISOString()]));
  return {
    ...next,
    eta,
    endAt: new Date(Date.parse(next.endAt) + offset).toISOString(),
    currentEnd: Number.isFinite(currentEnd) ? new Date(currentEnd).toISOString() : base.endAt,
    deltaMin: Math.round(shiftMs / 60000),
    deltaM: next.distanceM - base.distanceM,
    split,
  };
}

function lockTail() {
  return el('span', { className: 'pl-order__lock', attrs: { 'aria-label': 'Position fixe', role: 'img' } }, [icon('lock', 15, { stroke: 2.2 })]);
}

/** Écran « Tournée en cours · Réorganiser » : seuls les arrêts restants bougent. */
function renderLiveEditor(root, state) {
  const tour = recomputeTotals(state.liveTour);
  const edit = state.liveEdit;
  const evaluation = liveEvaluation(tour, edit.order, edit.initial);
  const { locked } = evaluation.split;
  const arrived = locked.find((stop) => stop.status === 'arrived');
  const changed = new Set(previousLiveOrder ? edit.order.filter((id, index) => previousLiveOrder[index] !== id) : []);
  previousLiveOrder = [...edit.order];
  const unchanged = sameOrder(edit.order, edit.initial);

  const header = sheetHeader({
    title: 'Réorganiser',
    subtitle: arrived ? 'Arrêts restants · après l’arrêt en cours' : 'Arrêts restants · départ de votre position',
  });

  const sign = (value) => (value > 0 ? '+' : value < 0 ? '−' : '');
  const km = `${sign(evaluation.deltaM)}${(Math.abs(evaluation.deltaM) / 1000).toFixed(1).replace('.', ',')} km`;
  const pill = unchanged || (evaluation.deltaMin === 0 && Math.abs(evaluation.deltaM) < 100)
    ? 'Ordre actuel'
    : `${sign(evaluation.deltaMin)}${Math.abs(evaluation.deltaMin)} min · ${km}`;
  const better = !unchanged && evaluation.deltaMin < 0;
  const card = el('div', { className: 'pl-forecast' }, [
    el('div', { className: 'pl-forecast__main' }, [
      el('span', { className: 'pl-forecast__label', text: 'Fin prévue' }),
      el('strong', { className: 'pl-forecast__time', text: `~${clock(evaluation.endAt)}` }),
    ]),
    el('div', { className: 'pl-forecast__side' }, [
      el('span', { className: 'pl-forecast__range', text: unchanged ? 'Ordre en cours' : `actuel : ~${clock(evaluation.currentEnd)}` }),
      el('span', { className: `pl-traffic${unchanged ? ' pl-traffic--off' : better ? ' pl-traffic--better' : ''}`, text: pill, attrs: { 'aria-live': 'polite' } }),
    ]),
  ]);

  const fixed = el('div', { className: 'pl-fixed' }, [
    card,
    createStats([
      { label: 'Restants', value: String(edit.order.length) },
      { label: 'Distance', value: formatDistance(evaluation.distanceM) },
      { label: 'Conduite', value: formatDuration(evaluation.drivingS) },
    ]),
    sectionTitle('Votre ordre', 'Livrés et retour fixes'),
  ]);

  const rows = locked.map((stop) => {
    const line = stopLine(stop, { active: stop.status === 'arrived', eta: null });
    line.classList.add('pl-order--locked');
    line.querySelector('.pl-order__body')?.append(lockTail());
    return line;
  });
  if (!arrived) {
    rows.push(el('div', { className: 'pl-order pl-order--locked' }, [
      el('span', { className: 'pl-dot pl-dot--sm pl-dot--me', attrs: { 'aria-hidden': 'true' } }),
      el('div', { className: 'pl-order__body' }, [
        el('div', { className: 'pl-order__label', text: 'Votre position' }),
        el('span', { className: 'pl-live-row__state', text: 'maintenant' }),
        lockTail(),
      ]),
    ]));
  }
  const byId = new Map(tour.stops.map((stop) => [stop.id, stop]));
  edit.order.forEach((id, index) => {
    const stop = byId.get(id);
    if (!stop) return;
    const [street, city] = splitLabel(stop.label);
    const leg = evaluation.legs[index];
    rows.push(el('div', {
      className: `pl-order pl-order--editable${changed.has(id) ? ' is-moved' : ''}`,
      dataset: { stopId: id, index: String(index) },
    }, [
      el('span', { className: `pl-dot ${index === 0 ? 'pl-dot--stop' : 'pl-dot--next'} pl-dot--sm`, text: String(locked.length + index + 1) }),
      el('div', { className: 'pl-order__body' }, [
        el('div', { className: 'pl-order__label', attrs: { title: stop.label } }, [
          document.createTextNode(`${street} `),
          city ? el('span', { className: 'pl-order__city', text: city }) : null,
        ]),
        el('div', { className: 'pl-order__times' }, [
          el('div', { className: 'pl-order__eta', text: evaluation.eta[id] ? `~${clock(evaluation.eta[id])}` : '' }),
          el('div', { className: 'pl-order__leg', text: leg ? formatDuration(leg.duration_s) : '' }),
        ]),
        gripButton(street, index, edit.order.length),
      ]),
    ]));
  });
  const city = cityOf(tour.depot?.label);
  rows.push(el('div', { className: 'pl-order pl-order--locked' }, [
    el('span', { className: 'pl-tile pl-tile--sm' }, [icon('houseFill', 12, { fill: true })]),
    el('div', { className: 'pl-order__body pl-order__body--last' }, [
      el('div', { className: 'pl-order__label' }, [
        document.createTextNode('Retour au dépôt '),
        city ? el('span', { className: 'pl-order__city', text: city }) : null,
      ]),
      el('span', { className: 'pl-live-row__state', text: `~${clock(evaluation.endAt)}` }),
      lockTail(),
    ]),
  ]));

  const list = el('div', { className: 'pl-group pl-group--editing' }, rows);
  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [list]);
  const footer = el('div', { className: 'sheet-footer pl-footer pl-footer--split' }, [
    secondaryButton('Annuler', { onClick: () => { previousLiveOrder = null; closeLiveEditor(); } }),
    primaryButton('Enregistrer l’ordre', {
      disabled: unchanged,
      onClick: () => { previousLiveOrder = null; void saveLiveOrder(edit.order, evaluation); },
    }),
  ]);

  const sheet = el('section', {
    className: 'sheet live-sheet pl-sheet is-editing',
    attrs: { 'aria-label': 'Réorganiser la tournée en cours' },
  }, [header, fixed, content, footer]);
  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
  content.scrollTop = liveScrollTop;
  attachDrag(list, content, {
    getOrder: () => getState().liveEdit?.order ?? [],
    apply: (order, scroller) => {
      const current = getState().liveEdit;
      if (!current || sameOrder(order, current.order)) return;
      liveScrollTop = scroller?.scrollTop ?? 0;
      setState({ liveEdit: { ...current, order } });
    },
  });
}
