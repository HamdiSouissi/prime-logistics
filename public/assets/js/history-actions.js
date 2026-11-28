// Actions de l'historique : tout reste sur le téléphone, aucun appel réseau.

import { SCREENS, getState, setState } from './state.js';
import {
  deleteTour, listTours, migrateLegacyTour, parseImportPayload,
  requestPersistentStorage, saveTours, toExportPayload,
} from './history-store.js';
import { copyText, showToast } from './ui/toast.js';
import { confirmDialog } from './ui/dialog.js';
import { openActionSheet } from './ui/action-sheet.js';
import { el } from './ui/dom.js';

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}

/** Préparation silencieuse au lancement : stockage persistant et migration unique. */
export function prepareHistory() {
  void requestPersistentStorage();
  void migrateLegacyTour(environment()).then((migrated) => {
    if (!migrated) return;
    const state = getState();
    if (state.screen === SCREENS.SUMMARY && state.summaryTour) {
      setState({ summaryArchived: true });
    }
  });
}

/** Ouvre l'historique sans bloquer l'affichage sur la lecture IndexedDB. */
export function openHistory() {
  setState({
    screen: SCREENS.HISTORY,
    historyDetail: null,
    historyDay: null,
    historyError: null,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
  void refreshHistory();
}

export async function refreshHistory() {
  setState({ historyLoading: true });
  try {
    const tours = await listTours();
    setState({ historyTours: tours, historyLoading: false, historyError: null });
  } catch {
    setState({
      historyTours: [],
      historyLoading: false,
      historyError: 'Historique indisponible sur ce téléphone.',
    });
  }
}

export function shiftHistoryMonth(delta) {
  const state = getState();
  const now = new Date();
  const current = state.historyMonth ?? { year: now.getFullYear(), month: now.getMonth() };
  const next = new Date(current.year, current.month + delta, 1);
  setState({
    historyMonth: { year: next.getFullYear(), month: next.getMonth() },
    historyDay: null,
    historyDetail: null,
    fitToken: state.fitToken + 1,
  });
}

export function goToCurrentMonth() {
  const now = new Date();
  setState({
    historyMonth: { year: now.getFullYear(), month: now.getMonth() },
    historyDay: null,
    historyDetail: null,
  });
}

export function selectHistoryDay(key) {
  setState({ historyDay: key, historyDetail: null, highlightedStopId: null });
}

export function openHistoryDetail(tour) {
  setState({
    historyDetail: tour,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
}

export function closeHistoryDetail() {
  setState({ historyDetail: null, highlightedStopId: null, fitToken: getState().fitToken + 1 });
}

/** Suppression définitive, toujours confirmée. */
export async function removeHistoryTour(tour) {
  const confirmed = await confirmDialog({
    title: 'Supprimer cette tournée ?',
    message: 'Elle disparaîtra de l’historique de ce téléphone. Cette action est définitive.',
    confirmLabel: 'Supprimer',
    danger: true,
  });
  if (!confirmed) return false;
  try {
    await deleteTour(tour.id);
    setState({ historyDetail: null, highlightedStopId: null });
    await refreshHistory();
    showToast('Tournée supprimée');
    return true;
  } catch {
    showToast('Suppression impossible : réessayez.', { duration: 5000 });
    return false;
  }
}

function downloadName() {
  return `prime-logistics-historique-${new Date().toISOString().slice(0, 10)}.json`;
}

/** Export JSON : téléchargement ou copie, sans envoyer la moindre donnée. */
export function openExportSheet() {
  const tours = getState().historyTours;
  const payload = toExportPayload(tours);

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    }));
    const link = el('a', { attrs: { href: url, download: downloadName() } });
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('Historique exporté');
  };

  openActionSheet({
    title: 'Exporter l’historique',
    description: `${payload.tours.length} tournée${payload.tours.length > 1 ? 's' : ''} · fichier JSON, aucune donnée envoyée.`,
    build(body, close) {
      body.append(el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Télécharger le JSON',
        on: {
          click: () => {
            download();
            close();
          },
        },
      }));
      body.append(el('button', {
        type: 'button',
        className: 'btn btn--secondary btn--block',
        text: 'Copier le JSON',
        on: {
          click: async () => {
            await copyText(JSON.stringify(payload, null, 2));
            close();
          },
        },
      }));
    },
  });
}

/** Import JSON : validation stricte puis insertion groupée. */
export function openImportSheet() {
  const input = el('input', {
    className: 'input',
    attrs: { type: 'file', accept: 'application/json,.json', 'aria-label': 'Fichier JSON d’historique' },
  });

  openActionSheet({
    title: 'Importer un historique',
    description: 'Les tournées valides seront ajoutées sans supprimer l’historique présent.',
    build(body, close) {
      const validate = el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Importer',
        on: {
          click: async () => {
            const file = input.files?.[0];
            if (!file) {
              showToast('Choisissez un fichier JSON.');
              return;
            }
            try {
              const tours = parseImportPayload(await file.text());
              const count = await saveTours(tours);
              close();
              await refreshHistory();
              showToast(`${count} tournée${count > 1 ? 's' : ''} importée${count > 1 ? 's' : ''}`);
            } catch (error) {
              showToast(error.message ?? 'Import impossible.', { duration: 5000 });
            }
          },
        },
      });
      body.append(input, validate);
    },
  });
}
