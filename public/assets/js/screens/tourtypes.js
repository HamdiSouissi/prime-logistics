// V1.1 — Écran « Tournées types » : gestion en un niveau sous l'accueil (maquette T1).
import { clear, el, icon } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { showToast } from '../ui/toast.js';
import { downloadModel, pickImportFile } from '../import-actions.js';
import {
  primaryButton, secondaryButton, sectionTitle, sheetHeader,
} from '../ui/clarte.js';
import { SCREENS, getState, setState } from '../state.js';
import {
  getTourTypesAffichage, resolveTourTypePlaces,
} from '../v11.js';
import {
  createTourType, openTourTypeDetail, tourTypeStats,
} from '../tourtype-actions.js';

/** « ~4 h 10 » depuis les secondes. */
function durationLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds / 60);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return hours > 0 ? `~${hours} h ${String(minutes).padStart(2, '0')}` : `~${minutes} min`;
}

function lastDoneLabel(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const text = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(date).replace('.', '');
  return `faite ${text}`;
}

/** Libellé compte par type : « 12 points · 8 magasins · 4 boutiques ». */
function countsLabel(places) {
  const points = places.filter(Boolean).length;
  const magasins = places.filter((place) => place?.type === 'magasin').length;
  const boutiques = places.filter((place) => place?.type === 'boutique').length;
  const parts = [`${points} point${points > 1 ? 's' : ''}`];
  if (magasins > 0) parts.push(`${magasins} magasin${magasins > 1 ? 's' : ''}`);
  if (boutiques > 0) parts.push(`${boutiques} boutique${boutiques > 1 ? 's' : ''}`);
  return parts.join(' · ');
}

/** Feuille de création : champ « Nom de la tournée », pré-rempli « Tournée N ». */
export function openCreateTourTypeSheet(existingCount) {
  import('../ui/action-sheet.js').then(({ openActionSheet }) => {
    openActionSheet({
      title: 'Créer une tournée type',
      build(body, close) {
        const name = `Tournée ${existingCount + 1}`;
        const input = el('input', {
          className: 'input',
          attrs: { type: 'text', id: 'tourtype-name', value: name, maxlength: '60' },
        });
        const save = el('button', {
          type: 'button',
          className: 'btn btn--primary btn--block',
          text: 'Créer',
          on: {
            click: async () => {
              const value = input.value.trim();
              if (value.length < 1) {
                showToast('Donnez un nom à la tournée.');
                return;
              }
              close();
              await createTourType(value);
            },
          },
        });
        body.append(
          el('label', { className: 'field-label', attrs: { for: 'tourtype-name' }, text: 'Nom de la tournée' }),
          input,
          save,
        );
      },
    });
  });
}

/** Feuille du titre d'une carte : « Renommer / Exporter / Supprimer » (détail uniquement). */
async function renderRows() {
  const state = getState();
  const tourTypes = await getTourTypesAffichage();
  const rows = [];
  for (const tourType of tourTypes) {
    const places = await resolveTourTypePlaces(tourType);
    const stats = await tourTypeStats(tourType);
    const loaded = state.loadedTourType?.id === tourType.id;
    const detail = el('span', { className: 'pl-tt-card__detail' }, [
      el('span', { className: 'pl-tt-card__counts', text: countsLabel(places) }),
      el('span', {
        className: 'pl-tt-card__meta',
        text: stats.averageDurationS || stats.lastStartedAt
          ? [durationLabel(stats.averageDurationS), lastDoneLabel(stats.lastStartedAt)].filter(Boolean).join(' · ')
          : 'jamais faite',
      }),
    ]);
    const card = el('div', {
      className: `pl-tt-card${loaded ? ' is-loaded' : ''}`,
      attrs: { role: 'group', 'aria-label': tourType.name },
    }, [
      el('button', {
        type: 'button',
        className: 'pl-tt-card__open',
        attrs: { 'aria-label': `Ouvrir ${tourType.name}` },
        on: { click: () => openTourTypeDetail(tourType.id) },
      }, [
        el('span', { className: 'pl-tt-card__name', text: tourType.name }),
        detail,
      ]),
      el('span', { className: 'pl-tt-card__actions' }, [
        secondaryButton('Modifier', {
          className: 'pl-pill-sm pl-pill-sm--gray',
          onClick: () => openTourTypeDetail(tourType.id),
        }),
        primaryButton('Charger', {
          className: 'pl-pill-sm',
          onClick: async () => {
            const { confirmReplaceIfNeeded, loadTourType } = await import('../tourtype-actions.js');
            const ok = await confirmReplaceIfNeeded();
            if (ok) await loadTourType(tourType);
          },
        }),
      ]),
    ]);
    rows.push(card);
  }

  const list = el('div', { className: 'pl-tt-list' }, rows);
  if (tourTypes.length > 0) {
    void import('../ui/motion.js').then(({ markCascade }) => markCascade(list));
  }
  return list;
}

/** Construit l'écran « Tournées types » (maquette T1). */
export function renderTourTypes(root, state) {
  clear(root);

  const header = sheetHeader({
    title: 'Tournées types',
    subtitle: 'Chargement en un toucher depuis l’accueil',
    onClose: () => setState({ screen: SCREENS.HOME, fitToken: state.fitToken + 1 }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer les tournées types');

  const scroller = el('div', { className: 'sheet-scroll pl-scroll pl-tt' });
  const footer = el('div', { className: 'sheet-footer pl-footer' });
  const sheet = el('section', {
    className: 'sheet tourtypes-sheet pl-sheet',
    attrs: { 'aria-label': 'Tournées types' },
  }, [header, scroller, footer]);

  initSheet(sheet, { header, scroller });

  // Rendu asynchrone : la liste vient du carnet IndexedDB.
  void (async () => {
    const tourTypes = await getTourTypesAffichage();
    // Sous-titre contractuel : « N tournées · touchez « Charger » pour préparer ».
    const subtitle = header.querySelector('.pl-subtitle');
    if (subtitle) subtitle.textContent = `${tourTypes.length} tournée${tourTypes.length > 1 ? 's' : ''} · touchez « Charger » pour préparer`;
    clear(scroller);

    if (tourTypes.length === 0) {
      scroller.append(el('p', {
        className: 'pl-tt-empty',
        text: 'Aucune tournée type pour l’instant.',
      }));
    } else {
      scroller.append(sectionTitle('Mes tournées types'));
      scroller.append(await renderRows());
    }

    scroller.append(sectionTitle('Fichiers'));
    scroller.append(el('div', { className: 'pl-tt-files' }, [
      el('button', {
        type: 'button',
        className: 'pl-tt-file',
        attrs: { 'aria-label': 'Importer Excel ou CSV' },
        on: { click: () => pickImportFile() },
      }, [icon('downloadTray', 16, { stroke: 2.2 }), el('span', { text: 'Importer Excel / CSV' })]),
      el('button', {
        type: 'button',
        className: 'pl-tt-file pl-tt-file--model',
        text: 'Modèle',
        attrs: { 'aria-label': 'Télécharger le modèle' },
        on: { click: () => void downloadModel('csv') },
      }),
    ]));

    footer.append(primaryButton('Créer une tournée type', {
      onClick: () => openCreateTourTypeSheet(tourTypes.length),
    }));
  })();

  root.append(sheet);
}
