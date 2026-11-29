import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration } from '../ui/format.js';
import { distanceM, recomputeTotals } from '../live-tour.js';
import { leaveSummary, openNavigationTo, retrySummaryArchive } from '../live-actions.js';
import { openHistory } from '../history-actions.js';
import { apiRequest } from '../api.js';
import { loadSettings } from '../storage.js';
import { SCREENS, setState } from '../state.js';

function stat(value, label, variant = '') {
  return el('div', { className: `stat${variant ? ` stat--${variant}` : ''}` }, [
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

let homeRouteCache = null;

const STOP_LABELS = {
  done: 'Livrée',
  failed: 'Échec',
  pending: 'Non traitée',
  en_route: 'En route',
  arrived: 'Arrivé',
  skipped: 'Non visité',
};

/** Une ligne par arrêt, avec les horodatages et la note courte éventuelle. */
function timeline(stop) {
  let detail;
  if (stop.status === 'skipped') {
    detail = stop.note === '' ? null : stop.note;
  } else {
    detail = [
      `${clock(stop.arrivedAt)} → ${clock(stop.doneAt)}`,
      stop.serviceS > 0 ? `sur place ${formatDuration(stop.serviceS)}` : null,
      stop.note === '' ? null : stop.note,
    ].filter(Boolean).join(' · ');
  }

  return el('li', { className: `steps__item steps__item--${stop.status}` }, [
    el('span', { className: 'stop-row__index', text: String(stop.order) }),
    el('div', { className: 'route-label', attrs: { title: stop.label } }, [
      el('span', { text: stop.label }),
      detail ? el('span', { className: 'steps__meta', text: detail }) : null,
    ]),
    el('span', { className: 'live-stop__state', text: STOP_LABELS[stop.status] ?? stop.status }),
  ]);
}

/** Carte retour domicile : le libellé reste sur le téléphone, seules les coordonnées partent. */
function homeCard(tour) {
  const settings = loadSettings(document.body.dataset.env === 'prod' ? 'prod' : 'dev');
  if (!settings.home) {
    return el('button', {
      type: 'button',
      className: 'btn btn--quiet home-card__link',
      text: 'Ajouter mon domicile',
      on: { click: () => setState({ screen: SCREENS.SETTINGS }) },
    });
  }

  const gap = tour.depot ? distanceM(tour.depot, tour.endPos) : null;
  const fromCurrent = gap !== null && gap > 1000;
  const origin = fromCurrent ? tour.endPos : tour.depot;
  const mention = fromCurrent
    ? 'Départ de votre position · trajet non compté dans la tournée'
    : 'Départ du dépôt · trajet non compté dans la tournée';
  const rounded = (value) => Math.round(Number(value) * 10000) / 10000;
  const from = origin ? { lat: rounded(origin.lat), lng: rounded(origin.lon ?? origin.lng) } : null;
  const key = from ? JSON.stringify([from, settings.home.lat, settings.home.lng]) : null;

  const card = el('section', { className: 'home-card', attrs: { 'aria-label': 'Rentrer à la maison' } }, [
    el('span', { className: 'eyebrow', text: 'RENTRER À LA MAISON' }),
    el('div', { className: 'home-card__head' }, [
      el('span', { className: 'home-card__icon' }, [icon('home', 22)]),
      el('span', { className: 'home-card__copy' }, [
        el('strong', { text: 'Domicile' }),
        el('span', { className: 'route-label', attrs: { title: settings.home.label }, text: settings.home.label }),
      ]),
    ]),
  ]);
  const details = el('div', { className: 'home-card__route' }, [
    el('span', { text: 'Calcul de l’itinéraire…' }),
  ]);
  card.append(details, el('p', { className: 'field-hint', text: mention }));
  card.append(el('div', { className: 'home-card__actions' }, [
    el('button', {
      type: 'button',
      className: 'btn btn--primary',
      text: 'Y aller',
      on: { click: () => openNavigationTo(settings.home.lat, settings.home.lng) },
    }),
    el('button', {
      type: 'button',
      className: 'btn btn--quiet',
      text: 'Plus tard',
      on: { click: () => card.remove() },
    }),
  ]));

  function showRoute(route) {
    if (!details.isConnected) return;
    clear(details);
    const traffic = route.traffic?.used
      ? `+${Math.round((Number(route.traffic.delayS) || 0) / 60)} min de trafic`
      : 'Durée estimée sans trafic';
    details.append(
      el('strong', { className: 'home-card__duration', text: formatDuration(route.durationS) }),
      el('span', {
        text: `${formatDistance(route.distanceM)} · arrivée ~${clock(route.etaAt)} · ${traffic}`,
      }),
    );
  }

  if (homeRouteCache?.key === key) {
    showRoute(homeRouteCache.route);
  } else if (from) {
    void apiRequest('route', {
      from,
      to: { lat: rounded(settings.home.lat), lng: rounded(settings.home.lng) },
    }).then((route) => {
      homeRouteCache = { key, route };
      showRoute(route);
    }).catch(() => {
      if (!details.isConnected) return;
      clear(details);
      details.append(el('span', { text: 'Itinéraire indisponible pour le moment.' }));
    });
  }

  return card;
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
  // Écart par rapport à la prévision figée au départ (P0-2 / P0-6).
  const predictedEnd = tour.prediction?.endAtPredicted;
  const predictionDeltaS = (predictedEnd && tour.endedAt)
    ? Math.round((Date.parse(tour.endedAt) - Date.parse(predictedEnd)) / 1000)
    : 0;
  const day = new Date(tour.endedAt ?? tour.startedAt ?? tour.createdAt)
    .toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'tour-sheet__head' }, [
      el('div', {}, [
        el('h2', { text: 'Tournée terminée' }),
        el('p', { className: 'summary-subtitle', text: day }),
      ]),
      el('button', {
        type: 'button',
        className: 'icon-button sheet-close',
        attrs: { 'aria-label': 'Fermer le récapitulatif' },
        on: { click: leaveSummary },
      }, [icon('close', 20)]),
    ]),
  ]);

  const content = el('div', { className: 'sheet-scroll' }, [
    el('p', { className: 'eyebrow', text: `Démarrée à ${clock(tour.startedAt)} · terminée à ${clock(tour.endedAt)}` }),
    el('div', { className: 'stats summary-stats' }, [
      stat(formatDuration(totals.realS), 'Réel'),
      stat(formatDuration(totals.onSiteS), 'Sur place'),
      stat(formatDuration(totals.drivingS), 'Conduite'),
      stat(`${totals.delivered}/${tour.stops.length}`, 'Livrées', 'success'),
      stat(String(totals.failed), 'Échecs', 'danger'),
      stat(String(tour.stops.filter((stop) => stop.status === 'skipped').length), 'Non visités'),
    ]),
    el('div', { className: 'notice' }, [
      icon('clock', 16),
      el('span', {
        text: `Estimation OSRM ${formatDuration(totals.plannedDurationS)} · ${formatDistance(totals.plannedDistanceM)} · écart ${signedDuration(totals.deltaS)}`,
      }),
    ]),
    el('p', { className: 'summary-end' }, [
      document.createTextNode(`Fin réelle ${clock(tour.endedAt)} · prévue ${clock(predictedEnd)}`),
      el('span', {
        className: `traffic-pill${tour.prediction?.source === 'tomtom' ? ' traffic-pill--live' : ''}`,
        text: `${signedDuration(predictionDeltaS)} · ${tour.prediction?.source === 'tomtom' ? 'trafic en direct' : 'sans trafic en direct'}`,
      }),
    ]),
    homeCard(tour),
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
          // Ouvre directement l'historique, sans repasser par l'accueil (P0-6).
          setState({ summaryTour: null, summaryArchived: false, liveTour: null });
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

  const syncFooterGap = () => {
    const footerH = footer.getBoundingClientRect().height;
    content.style.paddingBottom = `${footerH}px`;
  };
  syncFooterGap();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(syncFooterGap).observe(footer);
  }
}
