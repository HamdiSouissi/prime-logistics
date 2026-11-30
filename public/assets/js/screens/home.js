import { clear, el, icon } from '../ui/dom.js';
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { showToast } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';
import {
  animateRemoval, markCascade, playIconFeedback, prefersReducedMotion, wait,
} from '../ui/motion.js';
import { createStats } from '../ui/stats.js';
import { apiRequest } from '../api.js';
import { toTourModel } from '../tour-model.js';
import { dayLabel, houseTile, listGroup, primaryButton, secondaryButton, sheetHeader, splitLabel, badgeDot } from '../ui/clarte.js';
import { SCREENS, getState, setState, updateQuietly } from '../state.js';
import { clearLocalState } from '../storage.js';
import { formatDistance } from '../ui/format.js';
import { clockLabel, plannedDeparture } from '../core/prediction.js';
import { predictionInputs } from '../core/learning.js';

const environment = document.body.dataset.env === 'prod' ? 'prod' : 'dev';
let currentState = null;

function openAdd(mode) {
  setState({ screen: SCREENS.ADD, addMode: mode, addTab: 'single', error: null });
}

/**
 * Calcule la tournée. Avec `fixedOrder` (« Réorganiser »), l'ordre du livreur est conservé et
 * seule la prévision est recalculée ; en cas d'échec la promesse est rejetée et la tournée
 * affichée reste intacte.
 * @param {{fixedOrder?:Array<string>, optimal?:object|null}} options
 */
export async function planTour(options = {}) {
  // État courant (et non le dernier rendu de l'accueil) : planTour est aussi appelé depuis la tournée.
  const state = getState();
  if (!state || state.loading || state.offline || !state.depot || state.stops.length === 0) return;
  const fixedOrder = Array.isArray(options.fixedOrder) ? options.fixedOrder : null;

  if (fixedOrder) setState({ loading: 'reorder', error: null });
  else setState({ loading: 'optimize', error: null, tour: null });

  try {
    const settings = state.settings ?? {};
    const learned = await predictionInputs(settings, state.stops).catch(() => ({
      serviceS: state.stops.map(() => Number(settings.serviceS) || 1200),
      legFactors: {},
      learnedTours: 0,
    }));
    const result = await apiRequest('optimize', {
      depot: { lat: state.depot.lat, lng: state.depot.lng },
      stops: state.stops.map((stop, index) => ({
        id: stop.id,
        label: stop.label,
        lat: stop.lat,
        lng: stop.lng,
        placeId: stop.placeId,
        serviceS: learned.serviceS[index],
      })),
      depart_at: state.departAt ?? plannedDeparture(new Date(), settings.departTime),
      service_s: learned.serviceS,
      leg_factors: learned.legFactors,
      ...(fixedOrder ? { fixed_order: fixedOrder } : {}),
    });
    const serviceById = Object.fromEntries(state.stops.map((stop, index) => [stop.id, learned.serviceS[index]]));
    const tour = toTourModel(result, state.stops, { serviceById, optimal: options.optimal ?? null });
    setState({
      loading: null,
      error: null,
      tour,
      screen: SCREENS.TOUR,
      highlightedStopId: null,
      fitToken: state.fitToken + 1,
      ...(fixedOrder ? {} : { optimizedTour: null }),
    });
    return tour;
  } catch (error) {
    if (fixedOrder) {
      setState({ loading: null });
      throw error;
    }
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

function findStopStatus(stop) {
  if (stop?.needsCheck || stop?.status === 'to_verify'
    || (Array.isArray(stop?.candidates) && stop.candidates.length > 1)) {
    return { text: 'Vérifier', tone: 'warning' };
  }
  return { text: 'Localisée', tone: 'success' };
}

function todayLabel() {
  const formatted = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'short',
  }).format(new Date()).replace('.', '');
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/** Carte des quatre chiffres de l'accueil (A14, DESIGN §5.1).
 *  « Départ » est modifiable et souligné dans la carte elle-même. */
function homeStats(state) {
  const input = el('input', {
    attrs: {
      type: 'time',
      id: 'depart-time',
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
        setState({ tour: null });
      },
    },
  });
  input.className = 'stat__input';
  const value = el('span', {
    className: 'stat__value stat__value--editable stat__value--time',
    text: clockLabel(state.departAt),
    attrs: { 'aria-hidden': 'true' },
  });
  const departNode = el('span', { className: 'stat__time-wrap' }, [value, input]);

  return createStats([
    { label: 'Arrêts', value: String(state.stops.length) },
    { label: 'Départ', node: departNode },
    { label: 'Distance', value: state.tour ? formatDistance(state.tour.total_distance_m) : '—' },
    { label: 'Fin prévue', value: clockLabel(state.tour?.endAtPredicted) },
  ]);
}

/** Ligne d'arrêt : glisser vers la gauche révèle « Supprimer » (geste iOS). */
function stopRow(stop, index, state) {
  const status = findStopStatus(stop);
  const [street, city] = splitLabel(stop.label);
  const highlighted = state.highlightedStopId === stop.id;
  const last = index === state.stops.length - 1;

  const remove = el('button', {
    type: 'button',
    className: 'pl-swipe__delete',
    text: 'Supprimer',
    attrs: { 'aria-label': `Supprimer ${stop.label}`, tabindex: '-1' },
  });

  const content = el('button', {
    type: 'button',
    className: `pl-row pl-swipe__content${highlighted ? ' is-highlighted' : ''}`,
    attrs: { 'aria-label': `${index + 1}. ${stop.label}, ${status.text}` },
  }, [
    badgeDot(status.tone === 'warning' ? 'warning' : 'stop', index + 1),
    el('span', { className: `pl-row__body${last ? ' pl-row__body--last' : ''}` }, [
      el('span', { className: 'pl-row__text' }, [
        el('span', { className: 'pl-row__title', text: street }),
        city ? el('span', { className: 'pl-row__sub', text: city }) : null,
      ]),
      el('span', { className: `pl-row__status pl-row__status--${status.tone}`, text: status.text }),
    ]),
  ]);

  const wrap = el('div', { className: 'pl-swipe' }, [remove, content]);
  let startX = 0; let startY = 0; let dx = 0; let tracking = false; let open = false;
  const setOffset = (value, animate) => {
    content.style.transition = animate ? 'transform 260ms cubic-bezier(.32,.72,0,1)' : 'none';
    content.style.transform = value ? `translateX(${value}px)` : '';
  };
  content.addEventListener('pointerdown', (event) => {
    startX = event.clientX; startY = event.clientY; dx = 0; tracking = true;
  });
  content.addEventListener('pointermove', (event) => {
    if (!tracking) return;
    const moveX = event.clientX - startX;
    const moveY = event.clientY - startY;
    if (Math.abs(moveY) > Math.abs(moveX) && Math.abs(dx) < 6) { tracking = false; return; }
    dx = Math.max(-96, Math.min(0, moveX + (open ? -88 : 0)));
    if (Math.abs(moveX) > 6) setOffset(dx, false);
  });
  const end = () => {
    if (!tracking) return;
    tracking = false;
    open = dx < -44;
    setOffset(open ? -88 : 0, true);
    if (Math.abs(dx) > 6) content.dataset.dragged = '1';
  };
  content.addEventListener('pointerup', end);
  content.addEventListener('pointercancel', end);
  content.addEventListener('click', () => {
    if (content.dataset.dragged) { delete content.dataset.dragged; return; }
    if (open) { open = false; setOffset(0, true); return; }
    setState({ highlightedStopId: stop.id, fitToken: currentState.fitToken + 1 });
  });
  remove.addEventListener('click', () => deleteStop(stop, index, wrap, null));
  return wrap;
}

function depotRow(state) {
  const depot = state.depot;
  return el('button', {
    type: 'button',
    className: 'pl-row',
    attrs: { 'aria-label': depot ? `Dépôt : ${depot.label}. Modifier le dépôt` : 'Définir mon dépôt' },
    on: { click: () => openAdd('depot') },
  }, [
    houseTile(),
    el('span', { className: `pl-row__body${state.stops.length === 0 ? ' pl-row__body--last' : ''}` }, [
      el('span', { className: 'pl-row__text' }, [
        el('span', { className: 'pl-row__title', text: 'Dépôt · départ et retour' }),
        el('span', { className: 'pl-row__sub', text: depot ? depot.label : 'Touchez pour définir le dépôt' }),
      ]),
      depot ? null : el('span', { className: 'pl-row__chevron' }, [icon('chevron', 16, { stroke: 2.2 })]),
    ]),
  ]);
}

/** Construit l'écran d'accueil à partir de l'état courant (maquette D1). */
export function renderHome(root, state) {
  currentState = state;
  if (!state.departAt) {
    updateQuietly({ departAt: plannedDeparture(new Date(), state.settings?.departTime ?? '05:00') });
  }
  clear(root);

  const plural = (count) => (count > 1 ? 's' : '');
  const toCheck = state.stops.filter((stop) => findStopStatus(stop).tone === 'warning').length;
  // « Dépôt Gennevilliers » : ville seule (code postal reconnu ou dernier segment du libellé).
  const depotLabel = String(state.depot?.label ?? '');
  const postal = depotLabel.match(/\b\d{5}\s+([^,]+)$/);
  const depotShort = state.depot ? (postal ? postal[1].trim() : (splitLabel(depotLabel)[1] || depotLabel)) : '';
  const reducedText = state.depot
    ? `Dépôt ${depotShort} · ${toCheck > 0
      ? `${toCheck} adresse${plural(toCheck)} à vérifier`
      : `${state.stops.length} adresse${plural(state.stops.length)}`}`
    : 'Définissez d’abord le dépôt';

  const header = sheetHeader({
    title: 'Ma tournée',
    subtitle: `${dayLabel()} · ${state.stops.length} arrêt${plural(state.stops.length)}`,
    reducedSubtitle: reducedText,
    chevron: true,
  });

  const search = el('button', {
    type: 'button',
    className: 'pl-search',
    attrs: { 'aria-label': 'Rechercher une adresse' },
    on: {
      click: (event) => {
        playIconFeedback(event.currentTarget, 'btn--plus-spinning', 260);
        openAdd('addresses');
      },
    },
  }, [icon('search2', 18, { stroke: 2.2 }), el('span', { text: 'Rechercher une adresse' })]);

  const rows = [depotRow(state), ...state.stops.map((stop, index) => stopRow(stop, index, state))];
  const list = listGroup(rows);
  markCascade(list);

  const notices = [];
  if (state.error) {
    notices.push(el('div', { className: 'notice notice--error' }, [
      icon('warning', 16), el('span', { text: state.error.message }),
      el('button', {
        type: 'button',
        className: 'notice__action',
        text: 'Réessayer',
        on: { click: () => { setState({ error: null }); planTour(); } },
      }),
    ]));
  }
  if (state.offline) {
    notices.push(el('div', { className: 'notice notice--warning' }, [
      icon('offline', 16),
      el('span', { text: 'Hors ligne : la liste reste consultable, la planification est désactivée.' }),
    ]));
  }

  const content = el('div', { className: 'sheet-scroll pl-scroll' }, [...notices, list]);

  const planButton = primaryButton(state.loading === 'optimize' ? 'Calcul en cours…' : 'Planifier ma tournée', {
    iconName: 'routeLine',
    className: `btn--plan${state.loading === 'optimize' ? ' is-loading' : ''}`,
    disabled: !state.depot || state.stops.length === 0 || state.offline || Boolean(state.loading),
    onClick: () => planTour(),
  });

  const footer = [];
  if (!state.depot) {
    footer.push(primaryButton('Définir mon dépôt', {
      iconName: 'house',
      className: 'btn--depot-cta',
      onClick: () => openAdd('depot'),
    }));
  }
  if (state.liveTour?.status === 'in_progress') {
    // Tournée en cours : on la reprend d'ici (remplace l'ancienne icône en haut de l'écran).
    footer.length = 0;
    const resume = primaryButton('Reprendre la tournée', {
      iconName: 'play',
      onClick: () => setState({ screen: SCREENS.LIVE, highlightedStopId: null }),
    });
    resume.querySelector('svg')?.setAttribute('fill', 'currentColor');
    footer.push(resume);
  } else {
    if (state.tour) {
      footer.push(secondaryButton('Voir la tournée optimisée', {
        iconName: 'routeLine',
        onClick: () => setState({ screen: SCREENS.TOUR, highlightedStopId: null }),
      }));
    }
    footer.push(planButton);
  }

  const sheet = el('section', {
    className: `sheet home-sheet pl-sheet${state.depot ? '' : ' home-sheet--no-depot'}`,
    attrs: { 'aria-label': 'Détails de la tournée' },
  }, [
    header,
    el('div', { className: 'pl-fixed' }, [homeStats(state), search]),
    content,
    el('div', { className: 'sheet-footer pl-footer' }, footer),
  ]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
