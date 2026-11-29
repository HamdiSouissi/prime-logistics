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

/** Carte « Fin prévue » : heure, fourchette et état du trafic (DESIGN §5.2). */
function predictionCard(tour, departAt) {
  const end = tour.endAtPredicted ?? tour.prediction?.endAtPredicted;
  const [low, high] = predictionRange(end, departAt);
  const delay = Math.round((Number(tour.trafficDelayS) || 0) / 60);
  const pill = tour.traffic?.used
    ? `Trafic +${delay} min · pointe 7 h – 9 h 30`
    : 'Estimation sans trafic en direct';

  return el('div', { className: 'prediction-card' }, [
    el('div', { className: 'prediction-card__main' }, [
      el('span', { className: 'eyebrow', text: 'Fin prévue' }),
      el('strong', { className: 'prediction-card__time', text: `~${clockLabel(end)}` }),
    ]),
    el('div', { className: 'prediction-card__side' }, [
      el('span', {
        className: 'prediction-card__range',
        text: `entre ${clockLabel(low)} et ${clockLabel(high)}`,
      }),
      el('span', {
        className: `traffic-pill${tour.traffic?.used ? ' traffic-pill--live' : ''}`,
        text: pill,
      }),
    ]),
  ]);
}

function step(kind, label, time) {
  const copy = el('div', { className: 'step-copy' }, [
    el('span', { className: 'route-label', attrs: { title: label }, text: label }),
  ]);

  return el('li', { className: 'step' }, [
    el('span', { className: `step-dot step-dot--${kind}` }),
    copy,
    time ? el('span', { className: 'step-time', text: time }) : null,
  ]);
}

function buildSteps(state) {
  const tour = state.tour;
  const list = el('ol', { className: 'steps' });
  list.append(step('depot', 'Départ du dépôt', null));

  tour.order.forEach((id, index) => {
    const stop = state.stops.find((item) => item.id === id);
    if (!stop) return;
    const leg = tour.legs[index];
    const eta = tour.eta?.[id] ?? tour.prediction?.etaAt?.[index];
    const time = [eta ? `~${clockLabel(eta)}` : null, leg ? formatLeg(leg.duration_s) : null]
      .filter(Boolean).join(' · ');
    list.append(step('stop', `${index + 1}. ${stop.label}`, time || null));
  });

  const lastLeg = tour.legs[tour.legs.length - 1];
  list.append(step('depot', 'Retour au dépôt', lastLeg ? formatLeg(lastLeg.duration_s) : null));
  return list;
}

/** Construit l'écran de tournée optimisée. */
export function renderTour(root, state) {
  clear(root);
  const tour = state.tour;
  if (!tour) {
    root.append(el('div', { className: 'sheet tour-sheet' }, [
      el('p', { className: 'home-sheet__intro', text: 'Aucune tournée calculée pour le moment.' }),
    ]));
    return;
  }

  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'tour-sheet__head' }, [
      el('h2', { text: 'Tournée optimisée' }),
      el('span', { className: 'badge badge--optimized' }, [
        icon('check', 13), document.createTextNode('Optimisée'),
      ]),
    ]),
  ]);

  const content = el('div', { className: 'sheet-scroll' }, [
    el('p', { className: 'eyebrow', text: `${new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date())} · ${tour.order.length} arrêts` }),
    predictionCard(tour, state.departAt),
    createStats([
      {
        label: 'Départ',
        node: (() => {
          const input = el('input', {
            attrs: {
              type: 'time',
              id: 'tour-depart-time',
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
                setState({ tour: null, fitToken: state.fitToken + 1 });
                void planTour();
              },
            },
          });
          input.className = 'stat__input';
          return el('span', { className: 'stat__time-wrap' }, [
            el('span', {
              className: 'stat__value stat__value--editable stat__value--time',
              text: clockLabel(state.departAt),
              attrs: { 'aria-hidden': 'true' },
            }),
            input,
          ]);
        })(),
      },
      { label: 'Distance', value: formatDistance(tour.total_distance_m) },
      { label: 'Conduite', value: formatDuration(tour.drivingS || tour.total_duration_s) },
      { label: `Sur place ${formatDuration(tour.serviceS)}`, value: formatDuration(tour.serviceS) },
    ]),
  ]);

  const newTourButton = el('button', {
    type: 'button',
    className: 'btn btn--secondary btn--block',
    text: 'Nouvelle tournée',
    on: {
      click: async () => {
        const confirmed = await confirmDialog({
          title: 'Nouvelle tournée ?',
          message: 'La tournée affichée sera effacée. Votre dépôt et vos adresses sont conservés.',
          confirmLabel: 'Nouvelle tournée',
        });
        if (!confirmed) return;
        setState({
          screen: SCREENS.HOME,
          tour: null,
          highlightedStopId: null,
          fitToken: state.fitToken + 1,
        });
      },
    },
  });

  const clearButton = el('button', {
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
        clearLocalState(document.body.dataset.env === 'prod' ? 'prod' : 'dev');
        setState({ screen: SCREENS.HOME, depot: null, stops: [], tour: null });
      },
    },
  });

  content.append(el('div', { className: 'tour-sheet__steps' }, [
    el('h3', { className: 'add-section__title', text: 'Ordre optimisé' }),
    el('p', {
      className: 'field-hint',
      text: state.learning?.tours >= 5
        ? 'Durées apprises · heures d’arrivée estimées étape par étape'
        : '20 min sur place par arrêt · heures d’arrivée estimées étape par étape',
    }),
    buildSteps(state),
    el('div', { className: 'tour-sheet__secondary' }, [newTourButton, clearButton]),
  ]));

  // Emplacement réservé au résumé IA : masqué tant que le service n'a pas répondu.
  const summarySlot = el('div', {
    className: 'summary',
    attrs: { hidden: '', 'data-ai-slot': '' },
  }, [
    icon('sparkle', 16),
    el('span', { text: 'Résumé IA' }),
  ]);
  content.append(summarySlot);

  const startButton = el('button', {
    type: 'button',
    className: 'btn btn--primary btn--block',
    text: state.liveTour?.status === 'in_progress' ? 'Reprendre la tournée' : 'Démarrer la tournée',
    on: { click: () => void startLiveTour() },
  });

  const sheet = el('section', {
    className: 'sheet tour-sheet',
    attrs: { 'aria-label': 'Résultat de la tournée' },
  }, [
    header,
    content,
    el('div', { className: 'sheet-footer tour-sheet__footer' }, [startButton]),
  ]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
  animateCounters(sheet);

  // Le résumé est demandé après l'affichage : la tournée reste immédiatement visible.
  const cachedSummary = tourSummaries.get(tour);
  if (typeof cachedSummary === 'string' && cachedSummary !== '') {
    showSummary(summarySlot, cachedSummary);
  } else if (document.body.dataset.aiEnabled !== 'false' && !tourSummaries.has(tour)) {
    tourSummaries.set(tour, null);
    void loadSummary(tour, state, summarySlot);
  }
}
