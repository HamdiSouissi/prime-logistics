// Actions de l'historique : tout reste sur le téléphone, aucun appel réseau.

import { SCREENS, getState, setState } from './state.js';
import {
  deleteTour, listTours, migrateLegacyTour, parseImportPayload, requestPersistentStorage,
  saveTours, toExportPayload,
} from './history-store.js';
import {
  buildBackupPayload, exportBackupDownload, importBackupFromFile,
  parseBackupPayload, summaryText,
} from './backup.js';
import { copyText, showToast } from './ui/toast.js';
import { confirmDialog } from './ui/dialog.js';
import { openActionSheet } from './ui/action-sheet.js';
import { el } from './ui/dom.js';
import { dateLocaleIso } from './ui/format.js';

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

/** Export de l'historique seul : payload versionné (Phase 11, point 4). */
export async function exportHistoryTours() {
  const tours = await listTours();
  return toExportPayload(tours);
}

/** Import de l'historique : validation puis écriture groupée par identifiant. */
export async function importHistoryTours(raw) {
  const tours = parseImportPayload(raw);
  await saveTours(tours);
  return tours.length;
}

/** Ouvre l'historique sans bloquer l'affichage sur la lecture IndexedDB. */
export function openHistory() {
  setState({
    screen: SCREENS.HISTORY,
    historyDetail: null,
    historyPlanned: null,
    historyPlannedEdit: null,
    historyDay: null,
    historyView: 'semaine',
    historyWeek: 0,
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
  setState({ historyDay: key, historyDetail: null, historyPlanned: null, historyPlannedEdit: null, highlightedStopId: null });
}

export function openHistoryDetail(tour) {
  setState({
    historyDetail: tour,
    historyPlanned: null,
    historyPlannedEdit: null,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
}

export function closeHistoryDetail() {
  setState({
    historyDetail: null,
    historyPlanned: null,
    historyPlannedEdit: null,
    mapPreview: null,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
}

export function openPlannedDetail(affectation, depot = null) {
  setState({
    historyDetail: null,
    historyPlanned: { affectation, depot },
    historyPlannedEdit: null,
    highlightedStopId: null,
    fitToken: getState().fitToken + 1,
  });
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
  return `prime-logistics-historique-${dateLocaleIso()}.json`;
}

/** Export complet : historique + carnet + apprentissage + réglages (Phase 11, point 4). */
export async function openExportSheet() {
  openActionSheet({
    title: 'Exporter la sauvegarde',
    description: 'Historique, carnet, apprentissage et réglages — aucune donnée envoyée.',
    build(body, close) {
      body.append(el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Télécharger le JSON',
        on: {
          click: async () => {
            await exportBackupDownload();
            close();
          },
        },
      }));
      body.append(el('p', {
        className: 'field-hint',
        text: 'Le fichier contient toutes les données de ce téléphone ; gardez-le précieusement.',
      }));
    },
  });
}

/** Import complet : résumé de pré-validation puis fusion par id (Phase 11, point 4). */
export function openImportSheet() {
  const input = el('input', {
    className: 'input',
    attrs: { type: 'file', accept: 'application/json,.json', 'aria-label': 'Fichier JSON de sauvegarde' },
  });
  const summary = el('p', {
    className: 'field-hint field-hint--source',
    attrs: { role: 'status' },
    text: 'Choisissez un fichier, le résumé apparaîtra avant l’import.',
  });

  openActionSheet({
    title: 'Importer une sauvegarde',
    description: 'Fusion par identifiant : les doublons remplacent les données existantes.',
    build(body, close) {
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const parsed = parseBackupPayload(await file.text());
          summary.textContent = summaryText(parsed.summary);
        } catch (error) {
          summary.textContent = error.message ?? 'Import impossible.';
        }
      });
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
            const result = await importBackupFromFile(file);
            if (result) close();
          },
        },
      });
      body.append(input, summary, validate);
    },
  });
}
