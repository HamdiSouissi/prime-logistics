// Actions terrain : chaque geste est sauvegardé avant d'ouvrir le navigateur externe.
// Aucune position n'est suivie en continu ; seule la capture au clic est conservée.

import { SCREENS, getState, setState } from './state.js';
import {
  applyStopAction, completeTour, createTour, distanceM, nextStop, restoreTour, startTour,
} from './live-tour.js';
import { saveTour } from './history-store.js';
import { canUsePosition, requestCurrentPosition } from './geo.js';
import {
  loadNavProvider, saveNavProvider,
} from './storage.js';
import { showToast } from './ui/toast.js';
import { confirmDialog } from './ui/dialog.js';
import { openActionSheet } from './ui/action-sheet.js';
import { el, icon } from './ui/dom.js';
import { formatDistance } from './ui/format.js';

let wakeLock = null;

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}

async function acquireWakeLock() {
  if (!globalThis.navigator?.wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch {
    // Refus du navigateur ou batterie : la tournée reste utilisable.
  }
}

function releaseWakeLock() {
  try {
    wakeLock?.release();
  } catch {
    // Voir acquireWakeLock().
  }
  wakeLock = null;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && getState().liveTour?.status === 'in_progress') {
    void acquireWakeLock();
  }
});

/** Capture non bloquante : un refus GPS n'empêche jamais l'action terrain. */
async function capturePosition() {
  if (!canUsePosition()) return null;
  try {
    return await requestCurrentPosition();
  } catch {
    showToast('Position indisponible : l’action est enregistrée sans coordonnée.', { duration: 4000 });
    return null;
  }
}

/** Démarre ou reprend la tournée ; la permission GPS est demandée ici, au premier clic. */
export async function startLiveTour() {
  const state = getState();
  if (!state.tour) return;

  if (state.liveTour?.status === 'in_progress') {
    setState({ screen: SCREENS.LIVE, highlightedStopId: nextStop(state.liveTour)?.id ?? null });
    return;
  }

  const stops = state.tour.order
    .map((id) => state.stops.find((stop) => stop.id === id))
    .filter(Boolean);
  const position = await capturePosition();
  const liveTour = startTour(createTour({
    depot: state.depot,
    plan: state.tour,
    stops,
  }), position);

  setState({
    liveTour,
    screen: SCREENS.LIVE,
    highlightedStopId: nextStop(liveTour)?.id ?? null,
    fitToken: state.fitToken + 1,
  });
  void acquireWakeLock();
}

/** Retour à l'accueil sans perdre la tournée en cours. */
export function leaveLiveScreen() {
  setState({
    screen: SCREENS.HOME,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
}

/** Remet à zéro la tournée affichée, sur confirmation. */
export async function discardLiveTour() {
  const confirmed = await confirmDialog({
    title: 'Abandonner la tournée ?',
    message: 'La progression enregistrée sera effacée. Le dépôt et les adresses restent disponibles.',
    confirmLabel: 'Abandonner',
  });
  if (!confirmed) return false;
  releaseWakeLock();
  setState({
    liveTour: null,
    screen: SCREENS.HOME,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
  return true;
}

function navigationUrl(lat, lon, provider) {
  if (provider === 'waze') {
    return `https://waze.com/ul?ll=${lat},${lon}&navigate=yes`;
  }
  if (provider === 'apple') {
    return `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=d`;
  }
  if (provider === 'google') {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=driving`;
  }
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    ? `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=driving`;
}

function resolvedProvider() {
  const saved = loadNavProvider(environment());
  if (saved !== 'auto') return saved;
  return isAppleDevice() ? 'apple' : 'google';
}

function isAppleDevice() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

const NAV_PROVIDERS = [
  {
    id: 'waze',
    label: 'Waze',
    description: 'Trafic en temps réel et alertes',
    initial: 'W',
    color: '#33CCFF',
    appleOnly: false,
  },
  {
    id: 'apple',
    label: 'Plans',
    description: 'Intégré à l’iPhone',
    initial: 'P',
    color: '#0A84FF',
    appleOnly: true,
  },
  {
    id: 'google',
    label: 'Google Maps',
    description: 'Itinéraires Google',
    initial: 'G',
    color: '#4285F4',
    appleOnly: false,
  },
];

function navProviderMark(provider) {
  return el('span', {
    className: 'nav-provider__mark',
    text: provider.initial,
    attrs: { style: `background:${provider.color}`, 'aria-hidden': 'true' },
  });
}

/** Ouvre le navigateur choisi après avoir sauvegardé `navLaunchedAt`. */
export async function launchNavigation(stopId, options = {}) {
  const current = getState();
  const liveTour = current.liveTour;
  if (liveTour?.status !== 'in_progress') return;
  const stop = liveTour.stops.find((item) => item.id === stopId);
  if (!stop) return;

  const saved = loadNavProvider(environment());
  const provider = options.provider ?? saved;
  if (options.remember && provider !== 'auto') saveNavProvider(environment(), provider);

  if (provider === 'auto' && !options.chooserShown) {
    openNavigationChooser(stopId);
    return;
  }

  const snapshot = liveTour;
  const updated = applyStopAction(liveTour, stopId, 'navigate');
  setState({ liveTour: updated });
  window.location.assign(navigationUrl(stop.lat, stop.lon, provider));
  return snapshot;
}

/** Feuille de choix affichée au premier « Y aller ». */
export function openNavigationChooser(stopId) {
  let selected = resolvedProvider();
  let remember = true;
  const options = NAV_PROVIDERS.filter((provider) => !provider.appleOnly || isAppleDevice());
  if (!options.some((provider) => provider.id === selected)) selected = options[0].id;

  openActionSheet({
    title: 'Ouvrir l’itinéraire avec',
    description: 'Choisissez l’application à utiliser pour cette tournée.',
    build(body, close) {
      const list = el('div', { className: 'nav-provider-list', attrs: { role: 'radiogroup' } });
      const launch = el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Y aller',
        on: {
          click: () => {
            close();
            void launchNavigation(stopId, { provider: selected, remember });
          },
        },
      });

      const paint = () => {
        list.replaceChildren();
        options.forEach((provider) => {
          const chosen = selected === provider.id;
          const row = el('button', {
            type: 'button',
            className: `nav-provider${chosen ? ' nav-provider--selected' : ''}`,
            attrs: { role: 'radio', 'aria-checked': String(chosen) },
            on: {
              click: () => {
                selected = provider.id;
                paint();
              },
            },
          }, [
            navProviderMark(provider),
            el('span', { className: 'nav-provider__text' }, [
              el('span', { className: 'nav-provider__label', text: provider.label }),
              el('span', { className: 'nav-provider__description', text: provider.description }),
            ]),
            chosen ? icon('check', 18) : null,
          ]);
          list.append(row);
        });
      };
      paint();

      const memory = el('label', { className: 'nav-provider__memory' }, [
        el('input', {
          attrs: { type: 'checkbox', checked: 'checked' },
          on: {
            change: (event) => { remember = event.target.checked; },
          },
        }),
        document.createTextNode(' Mémoriser mon choix'),
      ]);

      body.append(list, memory, launch);
    },
  });
}

/** Enregistre l'arrivée avec capture douce et alerte si l'écart dépasse 300 m. */
export async function markArrived(stopId) {
  const current = getState();
  const liveTour = current.liveTour;
  const stop = liveTour?.stops.find((item) => item.id === stopId);
  if (!stop) return null;

  const position = await capturePosition();
  const snapshot = liveTour;
  const updated = applyStopAction(liveTour, stopId, 'arrive', { position });
  setState({ liveTour: updated });

  const gap = distanceM(position, stop);
  if (gap !== null && gap > 300) {
    showToast(`À ${formatDistance(gap)} de l’adresse — arrivée enregistrée tout de même.`, { duration: 5000 });
  }
  return snapshot;
}

/** Termine l'arrêt ; l'annulation du toast restaure l'objet exact d'avant l'action. */
export function markDone(stopId) {
  const current = getState();
  const snapshot = current.liveTour;
  const updated = applyStopAction(snapshot, stopId, 'done');
  if (updated === snapshot) return;
  setState({ liveTour: updated, highlightedStopId: nextStop(updated)?.id ?? null });
  showToast('Arrêt terminé', { actionLabel: 'Annuler', duration: 5000, onAction: () => setState({ liveTour: snapshot }) });
}

function askFailureNote() {
  return new Promise((resolve) => {
    let closed = false;
    const finish = (value) => {
      if (closed) return;
      closed = true;
      resolve(value);
      close();
    };
    const note = el('textarea', {
      className: 'textarea',
      attrs: {
        id: 'failure-note',
        maxlength: '200',
        placeholder: 'Motif court : absent, fermé, refus…',
      },
    });
    const validate = el('button', {
      type: 'button',
      className: 'btn btn--primary btn--block',
      text: 'Enregistrer l’échec',
      on: {
        click: () => {
          const value = note.value.trim();
          if (value === '') {
            note.classList.add('field--error');
            note.focus();
            return;
          }
          finish(value);
        },
      },
    });
    const cancel = el('button', {
      type: 'button',
      className: 'btn btn--quiet btn--block',
      text: 'Annuler',
      on: { click: () => finish(null) },
    });

    const close = openActionSheet({
      title: 'Échec / Absent',
      description: 'Une note courte est obligatoire pour cet état.',
      build(body) {
        const wrapper = el('div', { className: 'field-group' }, [
          el('label', { className: 'field-label', attrs: { for: 'failure-note' }, text: 'Motif' }),
          note,
        ]);
        body.append(wrapper, validate, cancel);
        note.focus();
      },
      onClose: () => finish(null),
    });
  });
}

/** Échec / Absent avec note obligatoire et annulation possible dans le toast. */
export async function markFailed(stopId) {
  const note = await askFailureNote();
  if (note === null) return;
  const current = getState();
  const snapshot = current.liveTour;
  const updated = applyStopAction(snapshot, stopId, 'failed', { note });
  if (updated === snapshot) return;
  setState({ liveTour: updated, highlightedStopId: nextStop(updated)?.id ?? null });
  showToast('Échec enregistré', {
    actionLabel: 'Annuler',
    duration: 5000,
    onAction: () => setState({ liveTour: snapshot }),
  });
}

/** Affiche les choix de navigation et mémorise celui qui est explicitement choisi. */
export function openNavigationSettings() {
  const current = resolvedProvider();
  const options = [
    ['auto', 'Par défaut du téléphone', 'Plans sur iPhone, Google Maps sur Android'],
    ['waze', 'Waze', 'Toujours Waze'],
    ['apple', 'Plans (Apple)', 'Toujours Plans'],
    ['google', 'Google Maps', 'Toujours Google Maps'],
  ];

  openActionSheet({
    title: 'Navigation',
    description: 'Le choix est enregistré sur ce téléphone.',
    build(body, close) {
      const list = el('div', { className: 'result-list' });
      options.forEach(([value, label, detail]) => {
        const button = el('button', {
          type: 'button',
          className: 'row-button',
          attrs: { 'aria-pressed': String(current === value) },
          on: {
            click: () => {
              saveNavProvider(environment(), value);
              showToast(value === 'auto' ? 'Navigation selon le téléphone' : `${label} sera utilisé.`);
              close();
            },
          },
        }, [
          el('span', { className: 'truncate', text: label }),
          el('span', { className: 'parsed-row__status', text: detail }),
        ]);
        list.append(button);
      });
      body.append(list);
    },
  });
}

/** Clôture avec confirmation si des arrêts restent à traiter. */
export async function finishLiveTour() {
  const current = getState();
  const liveTour = current.liveTour;
  if (liveTour?.status !== 'in_progress') return false;
  const pending = liveTour.stops.filter((stop) => stop.status === 'pending').length;
  if (pending > 0) {
    const confirmed = await confirmDialog({
      title: 'Terminer la tournée ?',
      message: `${pending} arrêt${pending > 1 ? 's' : ''} reste${pending > 1 ? 'nt' : ''} à traiter. La tournée sera clôturée malgré tout.`,
      confirmLabel: 'Terminer',
    });
    if (!confirmed) return false;
  }

  const position = await capturePosition();
  releaseWakeLock();
  const completed = completeTour(liveTour, position);

  // L'archivage n'est jamais bloquant : sans IndexedDB, le récapitulatif reste en mémoire.
  let archived = false;
  try {
    await saveTour(restoreTour(completed));
    archived = true;
  } catch {
    archived = false;
  }

  setState({
    liveTour: archived ? null : completed,
    summaryTour: completed,
    summaryArchived: archived,
    screen: SCREENS.SUMMARY,
    highlightedStopId: null,
    fitToken: current.fitToken + 1,
  });
  showToast(archived
    ? 'Tournée terminée et archivée'
    : 'Tournée terminée — récapitulatif conservé sur ce téléphone');
  return true;
}

/** Nouvelle tentative d'archivage depuis le récapitulatif. */
export async function retrySummaryArchive() {
  const state = getState();
  if (!state.summaryTour || state.summaryArchived) return false;
  try {
    await saveTour(restoreTour(state.summaryTour));
    setState({ summaryArchived: true, liveTour: null });
    showToast('Tournée archivée');
    return true;
  } catch {
    showToast('Archivage impossible : réessayez plus tard.', { duration: 5000 });
    return false;
  }
}

/** Quitte le récapitulatif sans perdre une tournée qui n'a pas pu être archivée. */
export function leaveSummary() {
  const state = getState();
  setState({
    screen: SCREENS.HOME,
    summaryTour: null,
    summaryArchived: false,
    liveTour: state.summaryArchived ? null : state.liveTour,
    highlightedStopId: null,
    fitToken: state.fitToken + 1,
  });
}
