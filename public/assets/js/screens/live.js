import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration } from '../ui/format.js';
import { createStats } from '../ui/stats.js';
import { nextStop, recomputeTotals } from '../live-tour.js';
import {
  discardLiveTour, finishLiveTour, launchNavigation, leaveLiveScreen,
  markArrived, markDone, markFailed, openNavigationSettings,
  recalculateTraffic,
} from '../live-actions.js';
import { recalculateLive } from '../core/prediction.js';
import { loadNavProvider } from '../storage.js';
import { fitCurrentBounds } from '../map.js';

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

/** Ecart affiché par rapport à la prévision figée au départ. */
function predictionStats(tour) {
  const forecast = recalculateLive(tour);
  const current = nextStop(tour);
  const diffS = Math.round(forecast?.diffS ?? 0);
  const late = diffS > 0;
  const diffLabel = diffS === 0
    ? 'À l’heure'
    : late ? 'En retard de' : 'En avance de';
  const diffValue = diffS === 0 ? '0 min' : formatDuration(Math.abs(diffS));
  const nextArrival = !current || tour.status === 'completed'
    ? '—'
    : `~${clock(forecast?.etaAt?.[current.id])}`;

  return createStats([
    { label: 'Arrivée prévue', value: nextArrival },
    { label: 'Fin prévue', value: `~${clock(forecast?.endAt)}` },
    { label: diffLabel, value: diffValue, tone: diffS === 0 ? '' : late ? 'danger' : 'success' },
  ]);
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
  if (state === 'skipped') parts.push('Non visité');
  else if (state === 'done') parts.push(`Livré à ${clock(stop.doneAt)}`);
  else if (state === 'failed') {
    parts.push(`Échec à ${clock(stop.failedAt ?? stop.doneAt)}`);
    if (stop.failReason) parts.push(stop.failReason);
    if (stop.failNote ?? stop.note) parts.push(stop.failNote ?? stop.note);
  } else if (active) {
    if (stop.status === 'arrived') parts.push(`Arrivé à ${clock(stop.arrivedAt)}`);
    else if (stop.status === 'en_route') parts.push('En route vers l’adresse');
    else parts.push(stop.etaAt ? `~${clock(stop.etaAt)}` : 'À venir');
  }
  return parts.join(' · ');
}

/**
 * Bouton d'action de tournée : icône au-dessus du libellé, état désactivé visible.
 * Un bouton désactivé garde sa cible et refuse le clic sans action.
 */
function actionButton(label, { variant, glyph, disabled, disabledHint, onActivate } = {}) {
  const node = el('button', {
    type: 'button',
    className: `live-action btn btn--${variant}${disabled ? ' is-disabled' : ''}`,
    attrs: {
      ...(disabled
        ? { 'aria-disabled': 'true' }
        : { 'aria-disabled': 'false' }),
      'aria-label': label,
      title: disabled ? disabledHint : label,
    },
  }, [
    el('span', { className: 'live-action__icon' }, [icon(glyph, 22)]),
    el('span', { className: 'live-action__label', text: label }),
  ]);
  if (disabled) {
    node.addEventListener('click', (event) => event.preventDefault());
  } else {
    node.addEventListener('click', onActivate);
  }
  return node;
}

/**
 * Les quatre boutons sur une seule ligne (DESIGN §5.3).
 * « Échec » est possible dès « En route » (absence constatée sans se garer).
 */
function actionsRow(stop) {
  const arrived = stop.status === 'arrived';
  const settled = ['done', 'failed', 'skipped'].includes(stop.status);
  return el('div', { className: 'live-actions' }, [
    actionButton('Y aller', {
      variant: 'primary', glyph: 'route',
      disabled: settled, disabledHint: 'Arrêt déjà traité',
      onActivate: () => void launchNavigation(stop.id),
    }),
    actionButton('Arrivé', {
      variant: 'secondary', glyph: 'clock',
      disabled: arrived || settled, disabledHint: arrived ? 'Déjà enregistrée' : 'Disponible avant Arrivé',
      onActivate: () => void markArrived(stop.id),
    }),
    actionButton('Terminé', {
      variant: 'success', glyph: 'check',
      disabled: !arrived, disabledHint: 'Disponible après Arrivé',
      onActivate: () => markDone(stop.id),
    }),
    actionButton('Échec', {
      variant: 'danger', glyph: 'close',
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

/** Bloc « Prochain arrêt » en haut du panneau (DESIGN §5.3). */
function nextStopBlock(stop, tour, position) {
  const stats = legStats(tour, stop.id) ?? {};
  const durationS = Number(stats.durationS);
  const distanceM = Number(stats.distanceM);
  const hasStats = Number.isFinite(durationS) && Number.isFinite(distanceM);

  return el('div', { className: 'live-next' }, [
    el('div', { className: 'live-next__main' }, [
      el('span', { className: 'live-next__eyebrow', text: `Prochain arrêt · ${position} sur ${tour.stops.length}` }),
      el('h2', { className: 'live-next__address', text: stop.label }),
    ]),
    el('div', { className: 'live-next__side' }, [
      el('strong', { className: 'live-next__time', text: hasStats ? formatDuration(durationS) : '—' }),
      el('span', { className: 'live-next__distance', text: hasStats ? formatDistance(distanceM) : '' }),
    ]),
  ]);
}

function stopRow(kind, stop, active) {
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
        className: 'live-stop__label route-label',
        attrs: { title: stop.label },
        text: `${kind === 'depot' ? '' : `${stop.order}. `}${stop.label}`,
      }),
      el('span', { className: 'live-stop__detail', text: details(stop, active, state) }),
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
  const position = current ? tour.stops.findIndex((stop) => stop.id === current.id) + 1 : 0;
  const delivered = tour.stops.filter((stop) => stop.status === 'done').length;

  // Pastille de progression : Départ · chrono · x/n (DESIGN §5.3).
  const elapsedS = tour.startedAt
    ? Math.max(0, Math.round((Date.now() - Date.parse(tour.startedAt)) / 1000))
    : 0;
  const progressPill = el('span', { className: 'badge live-progress' }, [
    icon('clock', 13),
    document.createTextNode(`Départ ${clock(tour.startedAt)} · ● ${formatDuration(elapsedS)} · ${delivered}/${tour.stops.length}`),
  ]);

  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'tour-sheet__head' }, [
      el('h2', { text: tour.status === 'completed' ? 'Tournée terminée' : 'Tournée en cours' }),
      el('div', { className: 'live-head__badges' }, [statusBadge(tour.status), progressPill]),
    ]),
  ]);

  const content = el('div', { className: 'sheet-scroll' });
  if (current) {
    content.append(nextStopBlock(current, tour, position));
    content.append(predictionStats(tour));
    content.append(actionsRow(current));
  } else {
    content.append(predictionStats(tour));
  }

  const delayMin = Math.round((Number(tour.plan?.traffic?.delayS ?? tour.trafficDelayS) || 0) / 60);
  content.append(el('div', { className: 'live-traffic-row' }, [
    el('button', {
      type: 'button',
      className: 'live-traffic-row__link',
      text: `${providerLabel()} · Changer`,
      on: { click: openNavigationSettings },
    }),
    el('button', {
      type: 'button',
      className: `traffic-pill live-traffic-row__pill${tour.plan?.traffic?.used ? ' traffic-pill--live' : ''}`,
      text: `↻ +${delayMin} min trafic · Recalculer`,
      on: { click: () => void recalculateTraffic() },
    }),
  ]));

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
    rows.push(stopRow('depot', { label: `${tour.depot.label} · départ`, status: 'done' }, false));
  }
  tour.stops.forEach((stop) => {
    rows.push(stopRow('stop', stop, stop.id === current?.id));
  });
  if (tour.depot) {
    rows.push(stopRow('depot', {
      label: `${tour.depot.label} · retour`,
      status: tour.status === 'completed' ? 'done' : 'pending',
    }, false));
  }

  const listBlock = el('div', { className: 'live-sheet__stops live-sheet__list' }, [
    el('h3', { className: 'add-section__title', text: `Tous les arrêts · ${delivered}/${tour.stops.length}` }),
    el('p', { className: 'field-hint', text: '« ~ » estimé avec trafic' }),
    el('ol', { className: 'steps live-steps live-timeline' }, rows),
  ]);
  if (tour.status === 'in_progress') {
    listBlock.append(el('button', {
      type: 'button',
      className: 'btn btn--danger btn--block live-finish',
      text: 'Fin de tournée',
      on: { click: () => void finishLiveTour() },
    }));
  }
  content.append(listBlock);

  const sheet = el('section', {
    className: 'sheet live-sheet',
    attrs: { 'aria-label': 'Tournée en cours' },
  }, [header, content]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);

  // Après chaque action, le contenu revient en haut : les cartes de chiffres
  // doivent rester visibles plutôt que le défilement vers l'arrêt actif.
  requestAnimationFrame(() => {
    if (content.isConnected) content.scrollTop = 0;
  });
}
