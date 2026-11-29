import { clear, el, icon } from './ui/dom.js';
import {
  initMap, renderMap, fitCurrentBounds, setUserLocation, centerOnUser, refreshMapInsets,
  latLngFromPointer,
} from './map.js';
import {
  SCREENS, applyDemoScenario, getDemoScenarios, getState, setState, subscribe,
} from './state.js';
import {
  getRecord, loadLocalState, saveLocalState, loadLiveTour, saveLiveTour, loadSettings,
} from './storage.js';
import { plannedDeparture } from './core/prediction.js';
import { recomputeTotals, restoreTour } from './live-tour.js';
import { renderHome, planTour } from './screens/home.js';
import { focusAddressInput, renderAdd } from './screens/add.js';
import { renderTour } from './screens/tour.js';
import { renderLive } from './screens/live.js';
import { renderSummary } from './screens/summary.js';
import { renderHistory } from './screens/history.js';
import { renderSettings } from './screens/settings.js';
import { renderFailure, cancelFailure } from './screens/failure.js';
import { leaveSummary } from './live-actions.js';
import { closeHistoryDetail, openHistory, prepareHistory } from './history-actions.js';
import { consumeReloadNotice, initPwa } from './pwa.js';
import { markLoaderTask, onLoaderDone, startLoader } from './loader.js';
import { openShareSheet } from './share.js';
import { initInstall, offerInstall, openGuideFromQr } from './install.js';
import { installButtonFeedback, playIconFeedback } from './ui/motion.js';
import { initKeyboardViewport } from './ui/keyboard.js';
import { onSheetPositionChange } from './ui/sheet.js';
import { initGeolocation } from './geo.js';
import { show } from './ui/island.js';

const roots = {
  header: document.getElementById('app-header'),
  home: document.getElementById('home-screen'),
  add: document.getElementById('add-screen'),
  tour: document.getElementById('tour-screen'),
  live: document.getElementById('live-screen'),
  summary: document.getElementById('summary-screen'),
  history: document.getElementById('history-screen'),
  settings: document.getElementById('settings-screen'),
  failure: document.getElementById('failure-screen'),
  offline: document.getElementById('offline-banner'),
  loading: document.getElementById('loading-root'),
  demo: document.getElementById('demo-root'),
};

const dataset = document.body.dataset;
let lastRecenterAt = 0;

startLoader();

// Diagnostic tactile : jamais chargé en production, même si le paramètre est présent.
if (dataset.debug === '1' && dataset.env === 'dev') {
  const debugUrl = new URL('./ui/debug.js', import.meta.url);
  debugUrl.searchParams.set('v', dataset.assetVersion || 'v28');
  import(debugUrl.href).then(({ initDebug }) => initDebug()).catch(() => undefined);
}

installButtonFeedback();
initKeyboardViewport();
onSheetPositionChange(() => refreshMapInsets());

initMap({
  tilesUrl: dataset.tilesUrl,
  attribution: dataset.attribution,
});
markLoaderTask('map');

// Appui long sur la carte : pose un point sans géocodage réseau (Phase 9).
const mapElement = document.getElementById('map');
let longPressTimer = 0;
let longPressOrigin = null;
let longPressFired = false;

function cancelLongPress() {
  if (longPressTimer) window.clearTimeout(longPressTimer);
  longPressTimer = 0;
  longPressOrigin = null;
}

if (mapElement) {
  mapElement.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    cancelLongPress();
    longPressFired = false;
    longPressOrigin = { x: event.clientX, y: event.clientY };
    longPressTimer = window.setTimeout(() => {
      longPressTimer = 0;
      const point = latLngFromPointer(event);
      if (!point) return;
      longPressFired = true;
      setState({
        screen: SCREENS.ADD,
        addTab: 'single',
        addMode: getState().addMode === 'depot' ? 'depot' : 'stop',
        pinnedPoint: point,
        singleQuery: '',
        singleStatus: 'idle',
        singleResults: [],
        selectedResult: null,
        error: null,
      });
      show({
        icon: 'pin',
        title: 'Point posé sur la carte',
        detail: 'Nommez-le puis ajoutez-le à la tournée',
        duration: 4000,
      });
    }, 550);
  });

  mapElement.addEventListener('pointermove', (event) => {
    if (longPressOrigin
      && Math.hypot(event.clientX - longPressOrigin.x, event.clientY - longPressOrigin.y) > 8) {
      cancelLongPress();
    }
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => {
    mapElement.addEventListener(type, cancelLongPress);
  });
  // WebKit affiche le menu natif après un appui long : on garde le nôtre.
  mapElement.addEventListener('contextmenu', (event) => {
    if (longPressFired) event.preventDefault();
    longPressFired = false;
  });
}

/** Bouton flottant au-dessus du panneau : sa position suit la hauteur visible écrite par sheet.js. */
function recenterButton() {
  return el('button', {
    type: 'button',
    className: 'icon-button map-recenter',
    attrs: { 'aria-label': 'Recentrer la carte', title: 'Recentrer la carte' },
    on: {
      click: (event) => {
        playIconFeedback(event.currentTarget, 'icon-button--recentering', 420);
        const current = getState();
        const hasAddresses = Boolean(current.depot || current.stops.length > 0);
        const now = Date.now();

        // Second appui rapide : on cadre le dépôt et les arrêts au lieu de la position.
        if (hasAddresses && now - lastRecenterAt < 1500) {
          fitCurrentBounds();
          lastRecenterAt = 0;
          return;
        }

        lastRecenterAt = centerOnUser() ? now : 0;
        if (lastRecenterAt === 0) fitCurrentBounds();
      },
    },
  }, [icon('recenter', 20)]);
}

function glassButton(label, glyph, onClick) {
  return el('button', {
    type: 'button',
    className: 'glass-bar__button',
    attrs: { 'aria-label': label, title: label },
    on: { click: onClick },
  }, [icon(glyph, 20)]);
}

/** Bouton en verre avec libellé visible (DESIGN §5.2 : « ‹ Modifier » / « Recalculer »). */
function glassButtonLabel(label, glyph, onClick) {
  return el('button', {
    type: 'button',
    className: 'glass-bar__button glass-bar__button--label',
    attrs: { 'aria-label': label, title: label },
    on: { click: onClick },
  }, [icon(glyph, 18), el('span', { className: 'glass-bar__label', text: label })]);
}

function renderHeader(state) {
  clear(roots.header);
  const isHome = state.screen === SCREENS.HOME;

  if ([SCREENS.TOUR, SCREENS.LIVE, SCREENS.SUMMARY, SCREENS.HISTORY, SCREENS.SETTINGS, SCREENS.FAILURE].includes(state.screen)) {
    roots.header.append(el('button', {
      type: 'button',
      className: 'icon-button',
      attrs: { 'aria-label': 'Retour à l’accueil' },
      on: {
        click: () => {
          if (state.screen === SCREENS.SUMMARY) leaveSummary();
          else if (state.screen === SCREENS.HISTORY && state.historyDetail) closeHistoryDetail();
          else if (state.screen === SCREENS.FAILURE) cancelFailure();
          else setState({ screen: SCREENS.HOME, highlightedStopId: null });
        },
      },
    }, [icon('back', 20)]));
  } else {
    roots.header.append(el('div', { className: 'brand-pill' }, [
      el('img', {
        attrs: {
          src: 'assets/brand/prime-icon.svg',
          alt: '',
          width: '30',
          height: '30',
          'aria-hidden': 'true',
        },
      }),
      el('span', { className: 'brand-pill__name', text: 'Prime Logistics' }),
    ]));

    if (state.liveTour?.status === 'in_progress') {
      roots.header.append(el('button', {
        type: 'button',
        className: 'icon-button',
        attrs: { 'aria-label': 'Reprendre la tournée' },
        on: { click: () => setState({ screen: SCREENS.LIVE, highlightedStopId: null }) },
      }, [icon('route', 20)]));
    } else if (state.tour) {
      roots.header.append(el('button', {
        type: 'button',
        className: 'icon-button',
        attrs: { 'aria-label': 'Voir la dernière tournée' },
        on: { click: () => setState({ screen: SCREENS.TOUR, highlightedStopId: null }) },
      }, [icon('clock', 20)]));
    }
  }

  if (isHome) {
    const actions = el('div', { className: 'glass-bar', attrs: { role: 'group', 'aria-label': 'Actions de l’application' } });
    actions.append(glassButton('Historique', 'clock', openHistory));
    actions.append(glassButton('Réglages', 'gear', () => setState({ screen: SCREENS.SETTINGS })));
    actions.append(glassButton("Partager l'application", 'share', async (event) => {
      await playIconFeedback(event.currentTarget.closest('button'), 'icon-button--sharing', 420);
      openShareSheet();
    }));
    roots.header.append(actions);
  } else if (state.screen === SCREENS.ADD) {
    // Pas de bouton Recentrer : l'écran Ajouter occupe 70 % et ne doit pas être recouvert.
  } else if (state.screen === SCREENS.TOUR) {
    // Boutons en verre posés sur la carte, au-dessus du panneau (DESIGN §5.2).
    const actions = el('div', { className: 'glass-bar', attrs: { role: 'group', 'aria-label': 'Actions sur la carte' } });
    actions.append(glassButtonLabel('‹ Modifier', 'pencil', () => {
      setState({ screen: SCREENS.HOME, fitToken: state.fitToken + 1 });
    }));
    actions.append(glassButtonLabel('Recalculer', 'refresh', () => {
      setState({ fitToken: state.fitToken + 1 });
      void planTour();
    }));
    roots.header.append(actions);
  }

  if (state.screen !== SCREENS.ADD) roots.header.append(recenterButton());
}

function renderDemoPanel(state) {
  if (!roots.demo) return;
  clear(roots.demo);
  if (dataset.env !== 'dev') return;

  const panel = el('div', { className: 'demo-panel' });
  panel.append(el('button', {
    type: 'button',
    text: 'Démo ▾',
    attrs: { 'aria-expanded': String(state.demoMenuOpen) },
    on: { click: () => setState({ demoMenuOpen: !state.demoMenuOpen }) },
  }));

  if (state.demoMenuOpen) {
    const menu = el('div', { className: 'demo-panel__menu' });
    for (const [label, name] of getDemoScenarios()) {
      menu.append(el('button', {
        type: 'button',
        text: label,
        on: {
          click: () => {
            applyDemoScenario(name);
            setState({ demoMenuOpen: false });
          },
        },
      }));
    }
    panel.append(menu);
  }

  roots.demo.append(panel);
}

function render() {
  const state = getState();
  const previousScreen = document.body.dataset.screen;
  document.body.dataset.screen = state.screen;
  if (previousScreen !== state.screen) {
    window.dispatchEvent(new CustomEvent('prime:screen-change', { detail: { screen: state.screen } }));
  }

  roots.home.hidden = state.screen !== SCREENS.HOME;
  roots.add.hidden = state.screen !== SCREENS.ADD;
  roots.tour.hidden = state.screen !== SCREENS.TOUR;
  roots.live.hidden = state.screen !== SCREENS.LIVE;
  roots.summary.hidden = state.screen !== SCREENS.SUMMARY;
  roots.history.hidden = state.screen !== SCREENS.HISTORY;
  roots.settings.hidden = state.screen !== SCREENS.SETTINGS;
  roots.failure.hidden = state.screen !== SCREENS.FAILURE;
  roots.offline.hidden = !state.offline;

  clear(roots.loading);
  if (state.loading === 'optimize') {
    roots.loading.append(el('div', { className: 'loading-overlay' }, [
      el('div', { className: 'loading-overlay__card' }, [
        el('span', { className: 'spinner' }),
        el('span', { text: 'Calcul de la meilleure tournée…' }),
      ]),
    ]));
  }

  renderHeader(state);
  renderDemoPanel(state);

  if (state.screen === SCREENS.HOME) renderHome(roots.home, state);
  if (state.screen === SCREENS.ADD) {
    renderAdd(roots.add, state);
    focusAddressInput(roots.add, state);
  }
  if (state.screen === SCREENS.TOUR) renderTour(roots.tour, state);
  if (state.screen === SCREENS.LIVE) renderLive(roots.live, state);
  if (state.screen === SCREENS.SUMMARY) renderSummary(roots.summary, state);
  if (state.screen === SCREENS.HISTORY) renderHistory(roots.history, state);
  if (state.screen === SCREENS.SETTINGS) renderSettings(roots.settings, state);
  if (state.screen === SCREENS.FAILURE) renderFailure(roots.failure, state);

  renderMap(state);
}

const environment = dataset.env === 'prod' ? 'prod' : 'dev';

subscribe(() => {
  const state = getState();
  saveLocalState(environment, state.depot, state.stops, state.tour);
  saveLiveTour(environment, state.liveTour);
  render();
});

window.addEventListener('online', () => setState({ offline: false }));
window.addEventListener('offline', () => setState({ offline: true }));

// Aucun compteur : les durées affichées sont recalculées au retour dans l'application.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const state = getState();
  if (state.liveTour?.status === 'in_progress') {
    setState({ liveTour: recomputeTotals(state.liveTour) });
  }
});

function boot(stored) {
  const liveTour = restoreTour(loadLiveTour(environment));
  const settings = loadSettings(environment);
  const initial = {
    offline: !navigator.onLine,
    tour: stored.tour ?? liveTour?.plan ?? null,
    liveTour,
    settings,
    departAt: plannedDeparture(new Date(), settings.departTime),
    learning: { tours: 0 },
  };
  // Compteur d'apprentissage (Phase 11, point 3).
  void getRecord('learning', 'local').then((record) => {
    if (record && typeof record === 'object') {
      setState({ learning: { tours: Number(record.tours) || 0 } });
    }
  }).catch(() => undefined);
  const resume = liveTour?.status === 'in_progress'
    ? { screen: SCREENS.LIVE, highlightedStopId: null }
    : liveTour?.status === 'completed'
      ? {
        screen: SCREENS.SUMMARY,
        summaryTour: liveTour,
        summaryArchived: false,
        highlightedStopId: null,
      }
      : {};

  if (stored.depot || stored.stops.length > 0) {
    setState({ ...initial, ...resume, depot: stored.depot, stops: stored.stops });
  } else if (environment === 'dev' && !liveTour) {
    setState(initial);
    applyDemoScenario('default');
  } else {
    setState({ ...initial, ...resume });
  }
  markLoaderTask('state');
}

initInstall();
initPwa().then(() => markLoaderTask('worker'));

// Le module de démonstration n'est même pas téléchargé en production.
const ready = environment === 'dev'
  ? import('./state-demo.js').then(() => boot(loadLocalState(environment)))
  : Promise.resolve(boot(loadLocalState(environment)));

ready.then(() => {
  prepareHistory();
  consumeReloadNotice();
  openGuideFromQr();
  offerInstall();

  onLoaderDone(() => {
    let centered = false;
    initGeolocation(environment, (position) => {
      setUserLocation(position);
      // Un seul recentrage : les mises à jour suivantes ne déplacent pas la carte sous le doigt.
      if (!centered) centered = centerOnUser();
    });
  });
});
