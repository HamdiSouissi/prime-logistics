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
// Audit ARC-04 : import dynamique (history-actions importe déjà ce module : plus de cycle).
const refreshHistory = async () => (await import('./history-actions.js')).refreshHistory();
import { showToast } from './ui/toast.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { creerControleSegmente, ouvrirPanneau } from './ui/lg-panel.js';
import { el } from './ui/dom.js';
import { dateLocaleIso, formatHeure24, accord } from './ui/format.js';
import { setState } from './state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function iconeDocument() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '28');
  svg.setAttribute('height', '28');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p1 = document.createElementNS(SVG_NS, 'path');
  p1.setAttribute('d', 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z');
  const p2 = document.createElementNS(SVG_NS, 'path');
  p2.setAttribute('d', 'M14 2v6h6M8 13h8M8 17h5');
  svg.append(p1, p2);
  return svg;
}

function formaterDateSauvegarde(iso) {
  if (!iso) return 'Date inconnue';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Date inconnue';
  const datePart = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(d);
  return `${datePart} ${formatHeure24(d)}`;
}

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

/** Audit QUA-04 : taille maximale d'une sauvegarde JSON importée. */
const MAX_SAUVEGARDE_OCTETS = 5 * 1024 * 1024;

/** Lit le fichier choisi en refusant ce qui dépasse 5 Mo (jamais tout en mémoire). */
async function lireFichierBorne(file) {
  if (!file || Number(file.size) > MAX_SAUVEGARDE_OCTETS) {
    throw new Error('Sauvegarde trop volumineuse (5 Mo au maximum).');
  }
  return file.text();
}

/** Import : fusion par id — un doublon remplace l'existant, jamais de doublon. */
export async function applyBackup(parsed) {
  // Audit QUA-04 : plus de « const environment = environment() » (ReferenceError TDZ).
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

/** Panneau d'export complet (Réglages / Historique). */
export function openExportBackup() {
  let payloadPret = null;
  ouvrirPanneau({
    titre: 'Exporter une sauvegarde',
    largeur: 400,
    action: {
      libelle: 'Exporter',
      role: 'default',
      desactive: true,
      onClick: async (api) => {
        if (!payloadPret) return;
        api.majAction({ chargement: true });
        const json = JSON.stringify(payloadPret, null, 2);
        const nomFichier = `prime-logistics-sauvegarde-${dateLocaleIso()}.json`;
        const blob = new Blob([json], { type: 'application/json' });
        let partage = false;
        if (typeof File === 'function' && typeof navigator.canShare === 'function' && typeof navigator.share === 'function') {
          try {
            const fichier = new File([blob], nomFichier, { type: 'application/json' });
            if (navigator.canShare({ files: [fichier] })) {
              await navigator.share({ files: [fichier], title: 'Sauvegarde Prime Logistics' });
              partage = true;
            }
          } catch (err) {
            if (err?.name === 'AbortError') {
              api.majAction({ chargement: false, desactive: false });
              return;
            }
          }
        }
        if (!partage) {
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = nomFichier;
          document.body.append(link);
          link.click();
          link.remove();
          URL.revokeObjectURL(url);
        }
        showToast('Sauvegarde exportée');
        api.fermer();
      },
    },
    construire(corps, api) {
      const lignes = [
        ['Tournées types', '…'],
        ['Lieux connus', '…'],
        ['Historique', '…'],
        ['Réglages', 'Inclus'],
      ];
      const valeurs = [];
      const carte = el('div', { className: 'lg-panel__card' }, lignes.map(([libelle, val]) => {
        const valNode = el('span', { className: 'lg-panel__row-val', text: val });
        valeurs.push(valNode);
        return el('div', { className: 'lg-panel__row' }, [
          el('span', { text: libelle }),
          valNode,
        ]);
      }));
      corps.append(
        el('p', { className: 'lg-panel__label', text: 'Contenu' }),
        carte,
        el('p', {
          className: 'lg-panel__hint',
          text: 'Fichier .json à garder en lieu sûr. Il permet de tout retrouver sur un autre téléphone.',
        }),
      );

      void buildBackupPayload().then((payload) => {
        payloadPret = payload;
        valeurs[0].textContent = String(payload.tourTypes?.length ?? 0);
        valeurs[1].textContent = String(payload.places?.length ?? 0);
        valeurs[2].textContent = String(payload.tours?.length ?? 0);
        api.majAction({ desactive: false });
      }).catch(() => {
        showToast('Chargement impossible');
      });
    },
  });
}

/** Panneau d'import complet : glisser-déposer, résumé de pré-validation, fusion ou remplacement. */
export function openImportBackupSheet() {
  let parsedPret = null;
  let mode = 'merge';

  const executerImport = async (api) => {
    if (!parsedPret) return;
    api.majAction({ chargement: true });
    try {
      if (mode === 'replace') await wipeLocalData();
      const result = await applyBackup(parsedPret);
      setState({ settings: loadSettings(environment()), historyLoading: true });
      await refreshHistory();
      showToast(`Sauvegarde importée : ${accord(result.tours, 'tournée')}, ${accord(result.places, 'lieu', 'lieux')}`);
      api.fermer();
    } catch (error) {
      api.majAction({ chargement: false, desactive: false });
      showToast(error?.message ?? 'Import impossible.');
    }
  };

  ouvrirPanneau({
    titre: 'Importer une sauvegarde',
    largeur: 420,
    action: {
      libelle: 'Importer',
      role: 'default',
      desactive: true,
      onClick: (api) => {
        if (!parsedPret) return;
        if (mode === 'replace') {
          ouvrirAlerte({
            icone: 'warning',
            titre: 'Remplacer toutes vos données ?',
            message: 'Les données actuelles de ce téléphone seront effacées.',
            boutons: [
              { libelle: 'Annuler', role: 'cancel' },
              {
                libelle: 'Remplacer',
                role: 'destructive',
                onClick: async () => {
                  await executerImport(api);
                },
              },
            ],
          });
          return;
        }
        void executerImport(api);
      },
    },
    construire(corps, api) {
      const input = el('input', {
        attrs: { type: 'file', accept: 'application/json,.json', 'aria-label': 'Fichier JSON de sauvegarde', hidden: 'hidden' },
      });

      const zone = el('div', { className: 'lg-dropzone' }, [
        el('span', { className: 'lg-dropzone__ico' }, [iconeDocument()]),
        el('button', {
          className: 'lg-dropzone__btn',
          attrs: { type: 'button' },
          text: 'Choisir un fichier .json',
          on: { click: () => input.click() },
        }),
        el('span', { className: 'lg-dropzone__hint', text: 'ou déposez-le ici' }),
      ]);

      const erreurNode = el('p', { className: 'lg-panel__error', attrs: { role: 'alert' } });
      erreurNode.hidden = true;

      const nomFichierNode = el('span', { className: 'lg-panel__row-val' });
      const dateNode = el('span', { className: 'lg-panel__row-val' });
      const detailsNode = el('div', { className: 'lg-panel__row lg-import-summary' });
      const carteResume = el('div', { className: 'lg-panel__card' }, [
        el('div', { className: 'lg-panel__row' }, [el('span', { text: 'Fichier' }), nomFichierNode]),
        el('div', { className: 'lg-panel__row' }, [el('span', { text: 'Date' }), dateNode]),
        detailsNode,
      ]);

      const aideMode = el('p', {
        className: 'lg-panel__hint',
        text: 'Ajoute les nouvelles données et met à jour les éléments déjà présents.',
      });
      const seg = creerControleSegmente({
        options: [
          { id: 'merge', label: 'Fusionner' },
          { id: 'replace', label: 'Remplacer' },
        ],
        valeur: 'merge',
        ariaLabel: 'Mode d’importation',
        onChange: (val) => {
          mode = val;
          aideMode.textContent = val === 'replace'
            ? 'Efface les données actuelles de ce téléphone avant d’importer.'
            : 'Ajoute les nouvelles données et met à jour les éléments déjà présents.';
        },
      });

      const blocResume = el('div', { className: 'lg-import-ready' }, [
        el('p', { className: 'lg-panel__label', text: 'Sauvegarde détectée' }),
        carteResume,
        el('p', { className: 'lg-panel__label', text: 'Mode d’import' }),
        seg,
        aideMode,
      ]);
      blocResume.hidden = true;

      const lireFichier = async (file) => {
        if (!file) return;
        parsedPret = null;
        erreurNode.hidden = true;
        blocResume.hidden = true;
        api.majAction({ desactive: true });
        try {
          const parsed = parseBackupPayload(await lireFichierBorne(file));
          parsedPret = parsed;
          const nbTourTypes = Array.isArray(parsed.payload?.tourTypes) ? parsed.payload.tourTypes.length : 0;
          const nbLieux = parsed.summary.places.valid;
          const nbTours = parsed.summary.tours.valid;
          nomFichierNode.textContent = file.name;
          dateNode.textContent = formaterDateSauvegarde(parsed.payload?.exportedAt);
          detailsNode.textContent = `${nbTourTypes} tournée${nbTourTypes > 1 ? 's' : ''} · ${nbLieux} lieu${nbLieux > 1 ? 'x' : ''} · ${nbTours} tournée${nbTours > 1 ? 's' : ''} d’historique`;
          blocResume.hidden = false;
          api.majAction({ desactive: false });
        } catch (error) {
          erreurNode.textContent = error?.message ?? 'Fichier de sauvegarde invalide.';
          erreurNode.hidden = false;
        }
      };

      input.addEventListener('change', () => {
        void lireFichier(input.files?.[0]);
      });

      zone.addEventListener('dragover', (event) => {
        event.preventDefault();
        zone.classList.add('is-dragover');
      });
      zone.addEventListener('dragleave', () => {
        zone.classList.remove('is-dragover');
      });
      zone.addEventListener('drop', (event) => {
        event.preventDefault();
        zone.classList.remove('is-dragover');
        const file = event.dataTransfer?.files?.[0];
        if (file) void lireFichier(file);
      });

      corps.append(input, zone, erreurNode, blocResume);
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
  link.download = `prime-logistics-sauvegarde-${dateLocaleIso()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast('Sauvegarde exportée');
}

/** Import total : validation, confirmation, fusion par id, rafraîchissement. */
export async function importBackupFromFile(file) {
  const parsed = parseBackupPayload(await lireFichierBorne(file));
  const confirmed = await new Promise((resolve) => {
    ouvrirAlerte({
      icone: 'warning',
      titre: 'Importer cette sauvegarde ?',
      message: `${summaryText(parsed.summary)}. Les éléments déjà sur ce téléphone seront remplacés s'ils portent le même identifiant.`,
      boutons: [
        { libelle: 'Annuler', role: 'cancel', onClick: () => resolve(false) },
        { libelle: 'Importer', role: 'default', onClick: () => resolve(true) },
      ],
      onFermer: () => resolve(false),
    });
  });
  if (!confirmed) return null;

  const result = await applyBackup(parsed);
  // Rafraîchir l'état courant : historique rechargé, réglages repris.
  setState({ settings: loadSettings(environment()), historyLoading: true });
  await refreshHistory();
  showToast(`Sauvegarde importée : ${accord(result.tours, 'tournée')}, ${accord(result.places, 'lieu', 'lieux')}`);
  return result;
}

/** Effacement local complet : historique + carnet + apprentissage (réglages conservés). */
export async function wipeLocalData() {
  const tours = await listTours();
  for (const tour of tours) await deleteTour(tour.id);
  await clearPlaces();
  await putRecord('learning', { id: BACKUP_ID, serviceSamples: [], legFactors: {}, tours: 0 });
}
