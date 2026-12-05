// V1.1 L6 — Écran « Vérifier l'import » (maquette P2) : carte voilée 12 %,
// ronds verts (trouvés), orange avec « ! » (douteux), rouges avec croix (introuvables).
import { clear, el, icon } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { estBureau } from '../liquid-glass.js';
import { SCREENS, getState, setState } from '../state.js';
import { sectionTitle, sheetHeader, primaryButton, secondaryButton } from '../ui/clarte.js';
import { chooseImportResult, confirmImport, correctImportRow, toggleFoundList } from '../import-actions.js';
import { openActionSheet } from '../ui/action-sheet.js';

const ENSEIGNE_LABELS = {
  'carrefour-city': 'Carrefour City',
  franprix: 'Franprix',
  monoprix: 'Monoprix',
  intermarche: 'Intermarché',
  g20: 'G20',
  auchan: 'Auchan',
  autre: 'Autre',
  boutique: 'Boutique',
};

/** Construit l'écran « Vérifier l'import ». */
export function renderImportReview(root, state) {
  clear(root);
  const review = state.importReview;
  if (!review) {
    root.append(el('div', { className: 'sheet pl-sheet' }, [
      el('p', { className: 'home-sheet__intro', text: 'Aucun import en cours.' }),
    ]));
    return;
  }

  const rows = review.rows;
  const found = rows.filter((row) => row.status === 'found');
  const doubtful = rows.filter((row) => row.status === 'doubtful');
  const missing = rows.filter((row) => row.status === 'missing');
  const reviewedCount = rows.filter((row) => row.window_start || row.window_end || row.type).length;

  const header = sheetHeader({
    title: 'Vérifier l’import',
    subtitle: `${review.filename} · ${review.rowCount} ligne${review.rowCount > 1 ? 's' : ''}`,
    onClose: estBureau() ? null : () => setState({
      screen: SCREENS.TOURTYPES,
      importReview: null,
      fitToken: getState().fitToken + 1,
    }),
  });

  const scroller = el('div', { className: 'sheet-scroll pl-scroll pl-ir' });
  const footer = el('div', { className: 'sheet-footer pl-footer pl-footer--split' });
  const sheet = el('section', {
    className: 'sheet importreview-sheet pl-sheet',
    attrs: { 'aria-label': 'Vérifier l’import' },
  }, [header, scroller, footer]);
  initSheet(sheet, { header, scroller });
  root.append(sheet);

  scroller.append(buildStats(found.length, doubtful.length, missing.length));

  if (review.tourName) {
    scroller.append(el('p', { className: 'pl-ir__col' }, [
      document.createTextNode('Colonne « Tournée » : '),
      el('strong', { text: review.tourName }),
      document.createTextNode(` · type et créneaux lus pour ${reviewedCount} ligne${reviewedCount > 1 ? 's' : ''}`),
    ]));
  } else {
    scroller.append(el('p', { className: 'pl-ir__col', text: 'Sans colonne « Tournée » : les points iront à la tournée du jour.' }));
  }

  if (doubtful.length > 0 || missing.length > 0) {
    scroller.append(sectionTitle('À vérifier'));
    const group = el('div', { className: 'pl-group' });
    doubtful.forEach((row) => group.append(rowDoubtful(row, rows.indexOf(row))));
    missing.forEach((row) => group.append(rowMissing(row, rows.indexOf(row))));
    scroller.append(group);
  }

  if (found.length > 0) {
    scroller.append(sectionTitle('Trouvés'));
    scroller.append(el('div', { className: 'pl-group' }, [rowFoundSummary(found, review)]));
    if (review.showFound) {
      const list = el('div', { className: 'pl-group' });
      found.forEach((row) => list.append(rowFound(row)));
      scroller.append(list);
    }
  }

  footer.append(
    secondaryButton('Annuler', {
      onClick: () => setState({
        screen: SCREENS.TOURTYPES,
        importReview: null,
        fitToken: getState().fitToken + 1,
      }),
    }),
    primaryButton(`Ajouter ${found.length} point${found.length > 1 ? 's' : ''}`, {
      disabled: found.length === 0,
      onClick: () => void confirmImport(),
    }),
  );
}

function buildStats(foundCount, doubtfulCount, missingCount) {
  const stats = [
    { label: 'Trouvés', value: String(foundCount), className: 'pl-ir__value--ok' },
    { label: 'Douteux', value: String(doubtfulCount), className: 'pl-ir__value--warn' },
    { label: 'Introuvable', value: String(missingCount), className: 'pl-ir__value--bad' },
  ];
  return el('div', { className: 'pl-ir__stats' }, stats.map((item) => el('div', { className: 'pl-ir__stat' }, [
    el('span', { className: `pl-ir__value ${item.className}`, text: item.value }),
    el('span', { className: 'pl-ir__label', text: item.label }),
  ])));
}

/** Rond orange 26 px avec « ! » noir, nom, raison, « Choisir › ». */
function rowDoubtful(row, rowIndex) {
  return el('div', { className: 'pl-ir__row' }, [
    el('span', { className: 'pl-ir__dot pl-ir__dot--warn', text: '!' }),
    el('div', { className: 'pl-ir__body' }, [
      el('span', { className: 'pl-ir__name', text: row.name || row.proposedName || 'Point sans nom' }),
      el('span', { className: 'pl-ir__reason', text: `${row.address} — ${row.reason ?? 'à vérifier'}${!String(row.name ?? '').trim() && row.proposedName ? ` · nom proposé : ${row.proposedName}` : ''}` }),
    ]),
    el('button', {
      type: 'button',
      className: `pl-link pl-ir__link${String(row.name ?? '').trim() ? '' : ' pl-ir__link--bad'}`,
      on: {
        click: () => {
          // V1.1.2 D3 : sans nom, la ligne se corrige dans « Ajouter un point » (nom proposé).
          if (!String(row.name ?? '').trim()) {
            void correctImportRow(rowIndex);
            return;
          }
          openActionSheet({
            title: 'Choisir l’adresse',
            build(body, close) {
              (row.options ?? []).forEach((option, index) => {
                const optionButton = el('button', {
                  type: 'button',
                  className: 'btn btn--secondary btn--block pl-ir__option',
                  on: {
                    click: () => {
                      close();
                      void chooseImportResult(rowIndex, {
                        id: option.placeId ?? null,
                        label: option.full_label || option.label || row.address,
                        secondary: option.secondary ?? '',
                        nom: String(row.name ?? row.proposedName ?? '').trim().slice(0, 60),
                        telephone: String(row.telephone ?? '').trim().slice(0, 40),
                        email: String(row.email ?? '').trim().slice(0, 120),
                        informations: String(row.informations ?? '').trim().slice(0, 500),
                        lat: Number(option.lat),
                        lng: Number(option.lng),
                      });
                    },
                  },
                }, [el('span', { text: option.full_label || option.label || row.address })]);
                body.append(optionButton);
              });
            },
          });
        },
      },
    }, [el('span', { text: String(row.name ?? '').trim() ? 'Choisir ›' : 'Corriger ›' })]),
  ]);
}

/** Rond rouge 26 px avec croix blanche, nom, adresse, « Corriger › » en rouge. */
function rowMissing(row, rowIndex) {
  return el('div', { className: 'pl-ir__row' }, [
    el('span', { className: 'pl-ir__dot pl-ir__dot--bad' }, [icon('close', 13, { stroke: 3 })]),
    el('div', { className: 'pl-ir__body' }, [
      el('span', { className: 'pl-ir__name', text: row.name || row.proposedName || 'Point sans nom' }),
      el('span', { className: 'pl-ir__reason', text: `${row.address} — introuvable` }),
    ]),
    el('button', {
      type: 'button',
      className: 'pl-link pl-ir__link pl-ir__link--bad',
      on: { click: () => void correctImportRow(rowIndex) },
    }, [el('span', { text: 'Corriger ›' })]),
  ]);
}

function rowFoundSummary(found, review) {
  return el('div', { className: 'pl-ir__row' }, [
    el('span', { className: 'pl-ir__dot pl-ir__dot--ok' }, [icon('check', 13, { stroke: 3 })]),
    el('span', { className: 'pl-ir__name', text: `${found.length} point${found.length > 1 ? 's' : ''} localisé${found.length > 1 ? 's' : ''}` }),
    el('button', {
      type: 'button',
      className: 'pl-link pl-ir__link',
      on: { click: () => toggleFoundList() },
    }, [el('span', { text: review.showFound ? 'Masquer la liste' : 'Voir la liste ›' })]),
  ]);
}

function rowFound(row) {
  const typeLabel = row.type === 'boutique' ? 'Boutique' : `Magasin · ${ENSEIGNE_LABELS[row.enseigne] ?? 'Autre'}`;
  return el('div', { className: 'pl-ir__row' }, [
    el('span', { className: 'pl-ir__dot pl-ir__dot--ok' }, [icon('check', 13, { stroke: 3 })]),
    el('div', { className: 'pl-ir__body' }, [
      el('span', { className: 'pl-ir__name', text: row.name || row.proposedName || 'Point sans nom' }),
      el('span', { className: 'pl-ir__reason', text: `${typeLabel}${row.window_start || row.window_end ? ` · ${row.window_start ?? ''}${row.window_end ? `–${row.window_end}` : ''}` : ''}` }),
    ]),
  ]);
}
