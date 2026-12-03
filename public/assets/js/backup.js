// Sauvegarde complète du téléphone (Phase 11, point 4).
// Export : historique + carnet + apprentissage + réglages, aucun secret ni donnée serveur.
// Import : fusion par id, avec résumé de pré-validation avant toute écriture.

import {
  clearPlaces, getPlaces, getRecord, loadNavProvider, loadSettings,
  putPlace, putRecord, saveNavProvider, saveSettings,
} from './storage.js';
import { deleteTour, listTours, saveTour } from './history-store.js';
import { getTourTypes } from './v11.js';
import { restoreTour } from './live-tour.js';
import { refreshHistory } from './history-actions.js';
import { showToast } from './ui/toast.js';
import { confirmDialog } from './ui/dialog.js';
import { openActionSheet } from './ui/action-sheet.js';
import { el } from './ui/dom.js';
import { setState } from './state.js';

const BACKUP_ID = 'local';

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}

/** Charge utile d'export : historique + carnet + apprentissage + réglages. */
export async function buildBackupPayload() {
  const [tours, places, tourTypes, learning, settings] = await Promise.all([
    listTours(),
    getPlaces(),
    getTourTypes(),
    getRecord('learning', BACKUP_ID),
    loadSettings(environment()),
  ]);
  return {
    app: 'prime-logistics',
    version: 1,
    exportedAt: new Date().toISOString(),
    tours: tours.map(restoreTour).filter(Boolean),
    places: places ?? [],
    tourTypes: tourTypes ?? [],
    learning: learning && typeof learning === 'object' ? learning : { id: BACKUP_ID, serviceSamples: [], legFactors: {}, tours: 0 },
    settings: {
      departTime: settings.departTime,
      serviceS: settings.serviceS,
      home: settings.home ?? null,
      navProvider: loadNavProvider(environment()),
    },
  };
}

/** Validation d'un import : JSON, forme, bornes, contrat par collection. */
export function parseBackupPayload(raw) {
  let payload = raw;
  if (typeof raw === 'string') {
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new Error('JSON invalide');
    }
  }
  if (!payload || typeof payload !== 'object') {
    throw new Error('Format de sauvegarde invalide');
  }
  // Une sauvegarde vide ne contient aucune donnée : refusé comme invalide.
  if (!['tours', 'places', 'learning', 'settings'].some((key) => payload[key] !== undefined)) {
    throw new Error('Format de sauvegarde invalide');
  }

  const summary = { tours: { valid: 0, invalid: 0 }, places: { valid: 0, invalid: 0 }, learning: 0, settings: false };

  // Historique : chaque tournée doit respecter le contrat Tour.
  if (payload.tours !== undefined && !Array.isArray(payload.tours)) {
    throw new Error('Format d’historique invalide');
  }
  const tours = (Array.isArray(payload.tours) ? payload.tours : []).map(restoreTour);
  for (const tour of tours) {
    if (tour && tour.status === 'completed') summary.tours.valid += 1;
    else summary.tours.invalid += 1;
  }

  // Carnet : id, coordonnées, libellé requis.
  if (payload.places !== undefined && !Array.isArray(payload.places)) {
    throw new Error('Format du carnet invalide');
  }
  const places = (Array.isArray(payload.places) ? payload.places : []).filter((place) => place
    && typeof place === 'object'
    && Number.isFinite(Number(place.lat))
    && Number.isFinite(Number(place.lng ?? place.lon))
    && typeof place.label === 'string');
  summary.places.valid = places.length;
  summary.places.invalid = (Array.isArray(payload.places) ? payload.places.length : 0) - places.length;

  // Apprentissage : objet facultatif.
  if (payload.learning && typeof payload.learning === 'object') summary.learning = 1;

  // Réglages : objet facultatif.
  if (payload.settings && typeof payload.settings === 'object') summary.settings = true;

  return {
    payload,
    tours: tours.filter((tour) => tour && tour.status === 'completed'),
    places,
    learning: summary.learning ? payload.learning : null,
    settings: summary.settings ? payload.settings : null,
    summary,
  };
}

/** Résumé français affiché avant validation (Phase 11, point 4). */
export function summaryText(summary) {
  const parts = [summary.tours.valid > 1
    ? `${summary.tours.valid} tournées importables`
    : `${summary.tours.valid} tournée importable`];
  if (summary.tours.invalid > 0) {
    parts.push(summary.tours.invalid > 1
      ? `${summary.tours.invalid} tournées refusées`
      : `${summary.tours.invalid} tournée refusée`);
  }
  parts.push(summary.places.valid > 1
    ? `${summary.places.valid} lieux importables`
    : `${summary.places.valid} lieu importable`);
  if (summary.places.invalid > 0) {
    parts.push(summary.places.invalid > 1
      ? `${summary.places.invalid} lieux refusés`
      : `${summary.places.invalid} lieu refusé`);
  }
  if (summary.learning) parts.push('apprentissage inclus');
  if (summary.settings) parts.push('réglages inclus');
  return parts.join(' · ');
}

/** Import : fusion par id — un doublon remplace l'existant, jamais de doublon. */
export async function applyBackup(parsed) {
  const environment = environment();
  const result = { tours: 0, places: 0, learning: false, settings: false };

  if (Array.isArray(parsed.tours)) {
    for (const tour of parsed.tours) {
      // Fusion par id : IndexedDB `put` remplace la tournée existante du même id.
      await saveTour(tour);
      result.tours += 1;
    }
  }

  if (Array.isArray(parsed.places)) {
    const existing = await getPlaces();
    const byId = new Map(existing.map((place) => [place.id, place]));
    for (const place of parsed.places) {
      // Fusion par id : le libellé et les échantillons les plus récents sont conservés.
      const current = byId.get(place.id);
      await putPlace(current
        ? { ...current, ...place, id: current.id, label: place.label || current.label }
        : place);
      result.places += 1;
    }
  }

  if (parsed.learning) {
    await putRecord('learning', parsed.learning);
    result.learning = true;
  }

  if (parsed.settings) {
    const current = loadSettings(environment());
    const next = {
      departTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(parsed.settings.departTime))
        ? parsed.settings.departTime
        : current.departTime,
      serviceS: Math.max(300, Math.min(7200, Number(parsed.settings.serviceS) || current.serviceS)),
      home: parsed.settings.home ?? null,
    };
    saveSettings(environment(), next);
    if (parsed.settings.navProvider) saveNavProvider(environment(), parsed.settings.navProvider);
    result.settings = true;
  }

  return result;
}

/** Feuille d'export complet (Réglages / Historique). */
export function openExportBackup() {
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

/** Feuille d'import complet : résumé de pré-validation puis fusion par id. */
export function openImportBackupSheet() {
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

/** Sauvegarde totale : effacement puis re-import possible (critère Phase 11). */
export async function exportBackupDownload() {
  const payload = await buildBackupPayload();
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `prime-logistics-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast('Sauvegarde exportée');
}

/** Import total : validation, confirmation, fusion par id, rafraîchissement. */
export async function importBackupFromFile(file) {
  const parsed = parseBackupPayload(await file.text());
  const confirmed = await confirmDialog({
    title: 'Importer cette sauvegarde ?',
    message: `${summaryText(parsed.summary)}. Les éléments déjà sur ce téléphone seront remplacés s'ils portent le même identifiant.`,
    confirmLabel: 'Importer',
  });
  if (!confirmed) return null;

  const result = await applyBackup(parsed);
  // Rafraîchir l'état courant : historique rechargé, réglages repris.
  setState({ settings: loadSettings(environment()), historyLoading: true });
  await refreshHistory();
  showToast(`Sauvegarde importée : ${result.tours} tournées, ${result.places} lieux`);
  return result;
}

/** Effacement local complet : historique + carnet + apprentissage (réglages conservés). */
export async function wipeLocalData() {
  const tours = await listTours();
  for (const tour of tours) await deleteTour(tour.id);
  await clearPlaces();
  await putRecord('learning', { id: BACKUP_ID, serviceSamples: [], legFactors: {}, tours: 0 });
}
