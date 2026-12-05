// V1.1 L6 — Écran « Vérifier l'import » (maquette P2) : carte voilée 12 %,
// ronds verts (trouvés), orange avec « ! » (douteux), rouges avec croix (introuvables).
import { clear, el, icon } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { barreTitre, estBureau } from '../liquid-glass.js';
import { SCREENS, getState, setState } from '../state.js';
import { sectionTitle, sheetHeader, primaryButton, secondaryButton } from '../ui/clarte.js';
import { chooseImportResult, confirmImport, correctImportRow, downloadModel, pickImportFile, toggleFoundList } from '../import-actions.js';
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

/** Construit l'écran « Vérifier l'import » (chauffeur V1.1 Clarté ou bureau V1.3 Liquid Glass). */
export function renderImportReview(root, state) {
  if (estBureau()) {
    renderImporterBureau(root, state);
    return;
  }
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

/* ------------------------------------------------------------------ Bureau V1.3 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgDocument(strokeColor) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p1 = document.createElementNS(SVG_NS, 'path');
  p1.setAttribute('d', 'M6 3h8l4 4v14H6z');
  p1.setAttribute('fill', '#fff');
  const p2 = document.createElementNS(SVG_NS, 'path');
  p2.setAttribute('d', 'M9 12h6M9 15h6M9 18h4');
  p2.setAttribute('stroke', strokeColor);
  p2.setAttribute('stroke-width', '1.6');
  svg.append(p1, p2);
  return svg;
}

function svgChevron() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '9');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 10 16');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M2 2l6 6-6 6');
  p.setAttribute('stroke', '#8E8E93');
  p.setAttribute('stroke-width', '2.2');
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke-linecap', 'round');
  svg.append(p);
  return svg;
}

function capsuleEtapes(etapeActive) {
  const etapes = ['Fichier', 'Contrôle', 'Ajout'];
  return el('div', { className: 'lg imp-steps', attrs: { role: 'list', 'aria-label': 'Étapes de l’import' } }, etapes.map((lbl, idx) => el('span', {
    className: `imp-step${idx === etapeActive ? ' lens' : ''}`,
    attrs: { role: 'listitem', ...(idx === etapeActive ? { 'aria-current': 'step' } : {}) },
    text: lbl,
  })));
}

function ouvrirChoixOptionsDoubtful(row, rowIndex) {
  openActionSheet({
    title: 'Choisir l’adresse',
    build(body, close) {
      (row.options ?? []).forEach((option) => {
        body.append(el('button', {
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
        }, [el('span', { text: option.full_label || option.label || row.address })]));
      });
    },
  });
}

function ligneControleBureau(row, rowIndex, etat) {
  const nom = row.name || row.proposedName || 'Point sans nom';
  let tagCls = 'imp-tag--ok';
  let tagTxt = 'Trouvée';
  let sous = `${row.type === 'boutique' ? 'Boutique' : `Magasin · ${ENSEIGNE_LABELS[row.enseigne] ?? 'Autre'}`}${row.window_start || row.window_end ? ` · ${row.window_start ?? ''}${row.window_end ? `–${row.window_end}` : ''}` : ''}`;
  let boutonAction = null;

  if (etat === 'doubtful') {
    tagCls = 'imp-tag--warn';
    tagTxt = 'Douteuse';
    sous = `${row.address} — ${row.reason ?? 'à vérifier'}`;
    const sansNom = !String(row.name ?? '').trim();
    boutonAction = el('button', {
      type: 'button',
      className: `imp-action${sansNom ? ' imp-action--bad' : ''}`,
      text: sansNom ? 'Corriger ›' : 'Choisir ›',
      on: {
        click: () => {
          if (sansNom) void correctImportRow(rowIndex);
          else ouvrirChoixOptionsDoubtful(row, rowIndex);
        },
      },
    });
  } else if (etat === 'missing') {
    tagCls = 'imp-tag--bad';
    tagTxt = 'Introuvable';
    sous = `${row.address} — introuvable`;
    boutonAction = el('button', {
      type: 'button',
      className: 'imp-action imp-action--bad',
      text: 'Corriger ›',
      on: { click: () => void correctImportRow(rowIndex) },
    });
  }

  return el('div', { className: 'row' }, [
    el('div', { className: 'imp-row__body' }, [
      el('span', { className: 'imp-row__name ell', text: nom }),
      el('span', { className: 'sub ell imp-row__sub', text: sous }),
    ]),
    el('span', { className: `imp-tag ${tagCls}`, text: tagTxt }),
    boutonAction,
  ]);
}

function renderImporterBureau(root, state) {
  clear(root);
  const review = state.importReview;
  const tb = barreTitre({ titre: 'Importer' });

  // Étape 1 : choix du fichier et téléchargement du modèle.
  if (!review) {
    const body = el('div', { className: 'win-body' }, [
      capsuleEtapes(0),
      el('div', { className: 'gc imp-intro' }, [
        el('p', { className: 'imp-intro__title', text: 'Importer une liste de points' }),
        el('p', {
          className: 'imp-intro__txt',
          text: 'Chargez un fichier Excel (.xlsx) ou CSV. Les adresses sont contrôlées avant l’ajout aux tournées types.',
        }),
        el('button', {
          type: 'button',
          className: 'pill pk',
          text: 'Choisir un fichier Excel ou CSV',
          on: { click: () => pickImportFile() },
        }),
      ]),
      el('p', { className: 'cap', text: 'MODÈLE' }),
      el('div', { className: 'gc' }, [
        el('button', {
          type: 'button',
          className: 'row',
          on: { click: () => void downloadModel('xlsx') },
        }, [
          el('span', { className: 'sq sq--import', attrs: { 'aria-hidden': 'true' } }, [svgDocument('#1E9E43')]),
          el('span', { className: 'imp-link-lbl', text: 'Télécharger le modèle Excel' }),
          el('span', { className: 'sub', text: '.xlsx' }),
          svgChevron(),
        ]),
        el('button', {
          type: 'button',
          className: 'row',
          on: { click: () => void downloadModel('csv') },
        }, [
          el('span', { className: 'sq sq--csv', attrs: { 'aria-hidden': 'true' } }, [svgDocument('#0A6CE0')]),
          el('span', { className: 'imp-link-lbl', text: 'Télécharger le modèle CSV' }),
          el('span', { className: 'sub', text: '.csv' }),
          svgChevron(),
        ]),
      ]),
    ]);
    root.append(tb, body);
    return;
  }

  // Étape 2 : contrôle ligne par ligne.
  const rows = review.rows ?? [];
  const found = rows.filter((r) => r.status === 'found');
  const doubtful = rows.filter((r) => r.status === 'doubtful');
  const missing = rows.filter((r) => r.status === 'missing');

  const body = el('div', { className: 'win-body' }, [
    capsuleEtapes(review.done ? 2 : 1),
    el('div', { className: 'gc imp-kpis' }, [
      el('div', { className: 'imp-kpi' }, [
        el('div', { className: 'sub imp-kpi__lbl', text: 'Trouvées' }),
        el('div', { className: 'num imp-kpi__val imp-kpi__val--ok', text: String(found.length) }),
      ]),
      el('div', { className: 'imp-kpi' }, [
        el('div', { className: 'sub imp-kpi__lbl', text: 'Douteuses' }),
        el('div', { className: 'num imp-kpi__val imp-kpi__val--warn', text: String(doubtful.length) }),
      ]),
      el('div', { className: 'imp-kpi' }, [
        el('div', { className: 'sub imp-kpi__lbl', text: 'Introuvables' }),
        el('div', { className: 'num imp-kpi__val imp-kpi__val--bad', text: String(missing.length) }),
      ]),
    ]),
  ]);

  if (doubtful.length > 0 || missing.length > 0) {
    body.append(el('p', { className: 'cap', text: 'À VÉRIFIER' }));
    const grp = el('div', { className: 'gc' });
    doubtful.forEach((r) => grp.append(ligneControleBureau(r, rows.indexOf(r), 'doubtful')));
    missing.forEach((r) => grp.append(ligneControleBureau(r, rows.indexOf(r), 'missing')));
    body.append(grp);
  }

  if (found.length > 0) {
    body.append(el('p', { className: 'cap', text: 'TROUVÉES' }));
    body.append(el('div', { className: 'gc' }, [
      el('div', { className: 'row' }, [
        el('div', { className: 'imp-row__body' }, [
          el('span', {
            className: 'imp-row__name',
            text: `${found.length} adresse${found.length > 1 ? 's' : ''} validée${found.length > 1 ? 's' : ''}`,
          }),
          el('span', { className: 'sub imp-row__sub', text: review.filename }),
        ]),
        el('span', { className: 'imp-tag imp-tag--ok', text: 'Trouvée' }),
        el('button', {
          type: 'button',
          className: 'imp-action',
          text: review.showFound ? 'Masquer' : 'Voir ›',
          on: { click: () => toggleFoundList() },
        }),
      ]),
      ...(review.showFound ? found.map((r) => ligneControleBureau(r, rows.indexOf(r), 'found')) : []),
    ]));
  }

  body.append(el('button', {
    type: 'button',
    className: 'imp-model-link',
    text: 'Télécharger le modèle Excel',
    on: { click: () => void downloadModel('xlsx') },
  }));

  const foot = el('div', { className: 'imp-foot' }, [
    el('button', {
      type: 'button',
      className: 'pill pg',
      text: 'Annuler',
      on: {
        click: () => setState({
          screen: SCREENS.TOURTYPES,
          importReview: null,
          fitToken: getState().fitToken + 1,
        }),
      },
    }),
    el('button', {
      type: 'button',
      className: 'pill pk',
      text: `Ajouter ${found.length} point${found.length > 1 ? 's' : ''}`,
      attrs: found.length === 0 ? { disabled: 'disabled' } : {},
      on: { click: () => void confirmImport() },
    }),
  ]);

  root.append(tb, body, foot);
}
