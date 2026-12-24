// V1.1 L6 — Écran « Vérifier l'import » (maquette P2) : carte voilée 12 %,
// ronds verts (trouvés), orange avec « ! » (douteux), rouges avec croix (introuvables).
import { clear, el, icon } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { barreTitre, estBureau } from '../liquid-glass.js';
import { SCREENS, getState, setState } from '../state.js';
import { sectionTitle, sheetHeader, primaryButton, secondaryButton } from '../ui/clarte.js';
import { confirmImport, correctImportRow, retryUncheckedRows, verifyImportRow, downloadModel, exportRows, pickImportFile, toggleFoundList } from '../import-actions.js';
import { apiRequest } from '../api.js';
import { confirmDialog } from '../ui/dialog.js';
import { showToast } from '../ui/toast.js';
import { enseigneLabel } from '../v11.js';
import { dateLocaleIso } from '../ui/format.js';
import { accord, aEnseigne, libelleTypePoint, motUnite, uniteActivite } from '../activite-config.js';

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
  const unchecked = rows.filter((row) => row.status === 'unchecked');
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

  if (doubtful.length > 0 || missing.length > 0 || unchecked.length > 0) {
    scroller.append(sectionTitle('À vérifier'));
    if (unchecked.length > 0) scroller.append(boutonRelancer(review, unchecked.length, 'pl-link pl-ir__retry'));
    const group = el('div', { className: 'pl-group' });
    unchecked.forEach((row) => group.append(rowUnchecked(row, rows.indexOf(row))));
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
      disabled: found.length === 0 || Boolean(review.saving),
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

/** Sans nom : correction dans « Ajouter un point » (nom proposé) ; sinon vérification de l'adresse. */
function ouvrirLigne(row, rowIndex) {
  if (String(row.name ?? '').trim()) void verifyImportRow(rowIndex);
  else void correctImportRow(rowIndex);
}

function libelleAction(row) {
  return String(row.name ?? '').trim() ? 'Vérifier ›' : 'Corriger ›';
}

/** Bouton « Relancer la recherche » : ne relance que les lignes non vérifiées. */
function boutonRelancer(review, count, className) {
  return el('button', {
    type: 'button',
    className,
    text: review.retrying ? 'Recherche en cours…' : `Relancer la recherche (${count})`,
    attrs: { disabled: Boolean(review.retrying) },
    on: { click: () => void retryUncheckedRows() },
  });
}

/** Rond orange 26 px avec « ! » noir, nom, raison, « Vérifier › ». */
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
      on: { click: () => ouvrirLigne(row, rowIndex) },
    }, [el('span', { text: libelleAction(row) })]),
  ]);
}

/** Rond gris : la recherche n'a pas pu aboutir (service en panne). */
function rowUnchecked(row, rowIndex) {
  return el('div', { className: 'pl-ir__row' }, [
    el('span', { className: 'pl-ir__dot pl-ir__dot--idle', text: '?' }),
    el('div', { className: 'pl-ir__body' }, [
      el('span', { className: 'pl-ir__name', text: row.name || row.proposedName || 'Point sans nom' }),
      el('span', { className: 'pl-ir__reason', text: `${row.address} — non vérifiée` }),
    ]),
    el('button', {
      type: 'button',
      className: 'pl-link pl-ir__link',
      on: { click: () => ouvrirLigne(row, rowIndex) },
    }, [el('span', { text: libelleAction(row) })]),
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
      on: { click: () => ouvrirLigne(row, rowIndex) },
    }, [el('span', { text: libelleAction(row) })]),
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

function typeDeLigne(row) {
  if (row.type === 'boutique' || !aEnseigne()) return libelleTypePoint(row.type);
  return `${libelleTypePoint('magasin')} · ${ENSEIGNE_LABELS[row.enseigne] ?? 'Autre'}`;
}

function rowFound(row) {
  const typeLabel = typeDeLigne(row);
  return el('div', { className: 'pl-ir__row' }, [
    el('span', { className: 'pl-ir__dot pl-ir__dot--ok' }, [icon('check', 13, { stroke: 3 })]),
    el('div', { className: 'pl-ir__body' }, [
      el('span', { className: 'pl-ir__name', text: row.name || row.proposedName || 'Point sans nom' }),
      el('span', { className: 'pl-ir__reason', text: `${typeLabel}${row.window_start || row.window_end ? ` · ${row.window_start ?? ''}${row.window_end ? `–${row.window_end}` : ''}` : ''}` }),
    ]),
    row.manual ? el('span', { className: 'pl-ir__manual', text: 'Position manuelle' }) : null,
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

/** Étapes Fichier → Contrôle → Ajout : de vrais boutons (une étape sans données est désactivée). */
function capsuleEtapes(etapeActive) {
  const review = getState().importReview;
  const nbTrouvees = (review?.rows ?? []).filter((r) => r.status === 'found').length;
  const etapes = [
    { lbl: 'Fichier', actif: true, aller: allerEtapeFichier },
    { lbl: 'Contrôle', actif: Boolean(review) && !review.done, aller: () => allerVue('controle') },
    { lbl: 'Ajout', actif: Boolean(review) && !review.done && nbTrouvees > 0, aller: () => allerVue('ajout') },
  ];
  return el('div', { className: 'lg imp-steps', attrs: { role: 'tablist', 'aria-label': 'Étapes de l’import' } }, etapes.map((etape, idx) => el('button', {
    type: 'button',
    className: `imp-step${idx === etapeActive ? ' lens' : ''}`,
    attrs: {
      role: 'tab',
      'aria-selected': idx === etapeActive ? 'true' : 'false',
      ...(etape.actif ? {} : { disabled: 'disabled', title: idx === 1 ? 'Choisissez d’abord un fichier' : 'Aucune adresse trouvée à ajouter' }),
    },
    text: etape.lbl,
    on: { click: () => { if (etape.actif && idx !== etapeActive) etape.aller(); } },
  })));
}

/** « Fichier » : sans import en cours, ouvre le choix du fichier ; sinon propose de recommencer. */
async function allerEtapeFichier() {
  const review = getState().importReview;
  if (!review) {
    pickImportFile();
    return;
  }
  const ok = await confirmDialog({
    title: 'Changer de fichier ?',
    message: 'Le contrôle en cours sera abandonné. Rien n’a encore été ajouté.',
    confirmLabel: 'Changer de fichier',
  });
  if (ok) setState({ importReview: null });
}

function allerVue(vue) {
  const review = getState().importReview;
  if (review) setState({ importReview: { ...review, vue } });
}

/** « Date de livraison » des colis importés (demain par défaut). */
function champDateColis(review) {
  const champ = el('input', {
    className: 'pt-select',
    attrs: { type: 'date', value: review.dateColis ?? '', 'aria-label': 'Date de livraison' },
    on: {
      change: (event) => {
        const courante = getState().importReview;
        if (courante && event.target.value) setState({ importReview: { ...courante, dateColis: event.target.value } });
      },
    },
  });
  return champ;
}

/** Ligne de modèle (réimportable) pour un point : mêmes colonnes que le modèle d'import. */
function ligneExport(tournee, place) {
  const coordonnee = (value) => (Number.isFinite(Number(value)) && value !== null ? Number(value).toFixed(6) : '');
  return [
    tournee,
    place.nom ?? '',
    place.numero ?? '',
    place.adresse ?? '',
    libelleTypePoint(place.type),
    place.type === 'boutique' || !aEnseigne() ? '' : enseigneLabel(place.enseigne),
    place.creneau_debut ?? '',
    place.creneau_fin ?? '',
    place.telephone ?? '',
    place.email ?? '',
    place.informations ?? '',
    coordonnee(place.lat),
    coordonnee(place.lng),
  ];
}

const ENTETE_EXPORT = ['Tournée', 'Nom', 'numero', 'Adresse', 'Type', 'Enseigne', 'Créneau début', 'Créneau fin', 'Téléphone', 'E-mail', 'Informations', 'Latitude', 'Longitude'];

/** Exporte tournées types + points hors tournée, au format du modèle (réimportable tel quel). */
export async function exporterDonnees(format, bouton) {
  if (bouton) bouton.disabled = true;
  try {
    const [tt, pl] = await Promise.all([apiRequest('tourtypes.list', {}), apiRequest('places.list', {})]);
    const tourtypes = Array.isArray(tt?.tourtypes) ? tt.tourtypes : [];
    const places = Array.isArray(pl?.places) ? pl.places : [];
    const table = [ENTETE_EXPORT];
    const dansUneTournee = new Set();
    for (const t of tourtypes) {
      for (const place of Array.isArray(t.places) ? t.places : []) {
        if (place.archive) continue;
        table.push(ligneExport(t.nom ?? '', place));
        if (place.id) dansUneTournee.add(String(place.id));
      }
    }
    for (const place of places) {
      if (!place.archive && !dansUneTournee.has(String(place.id))) table.push(ligneExport('', place));
    }
    if (table.length < 2) {
      showToast('Aucun point à exporter pour l’instant.');
      return;
    }
    const jour = dateLocaleIso();
    const ok = await exportRows(format, table, `prime-logistics-points-${jour}.${format}`);
    if (ok) showToast(`${table.length - 1} point${table.length > 2 ? 's' : ''} exporté${table.length > 2 ? 's' : ''}`);
  } catch (err) {
    showToast(err?.message ?? 'Export impossible.');
  } finally {
    if (bouton) bouton.disabled = false;
  }
}

function blocExporter() {
  const ligne = (format, titre, sous, couleur, classe) => {
    const btn = el('button', { type: 'button', className: 'row' }, [
      el('span', { className: `sq ${classe}`, attrs: { 'aria-hidden': 'true' } }, [svgDocument(couleur)]),
      el('span', { className: 'imp-link-lbl', text: titre }),
      el('span', { className: 'sub', text: sous }),
      svgChevron(),
    ]);
    btn.addEventListener('click', () => void exporterDonnees(format, btn));
    return btn;
  };
  return [
    el('p', { className: 'cap', text: 'EXPORTER' }),
    el('div', { className: 'gc' }, [
      ligne('xlsx', 'Exporter les points et tournées types', '.xlsx', '#1E9E43', 'sq--import'),
      ligne('csv', 'Exporter en CSV', '.csv', '#0A6CE0', 'sq--csv'),
    ]),
  ];
}

function ligneControleBureau(row, rowIndex, etat) {
  const nom = row.name || row.proposedName || 'Point sans nom';
  let tagCls = 'imp-tag--ok';
  let tagTxt = 'Trouvée';
  let sous = `${typeDeLigne(row)}${row.window_start || row.window_end ? ` · ${row.window_start ?? ''}${row.window_end ? `–${row.window_end}` : ''}` : ''}`;
  let boutonAction = null;

  if (etat !== 'found') {
    tagCls = { doubtful: 'imp-tag--warn', missing: 'imp-tag--bad', unchecked: 'imp-tag--idle' }[etat];
    tagTxt = { doubtful: 'Douteuse', missing: 'Introuvable', unchecked: 'Non vérifiée' }[etat];
    sous = `${row.address} — ${etat === 'doubtful' ? (row.reason ?? 'à vérifier') : tagTxt.toLowerCase()}`;
    boutonAction = el('button', {
      type: 'button',
      className: `imp-action${etat === 'missing' || !String(row.name ?? '').trim() ? ' imp-action--bad' : ''}`,
      text: libelleAction(row),
      on: { click: () => ouvrirLigne(row, rowIndex) },
    });
  }

  return el('div', { className: 'row' }, [
    el('div', { className: 'imp-row__body' }, [
      el('span', { className: 'imp-row__name ell', text: nom }),
      el('span', { className: 'sub ell imp-row__sub', text: sous }),
    ]),
    etat === 'found' && row.manual ? el('span', { className: 'imp-tag imp-tag--warn', text: 'Position manuelle' }) : null,
    el('span', { className: `imp-tag ${tagCls}`, text: tagTxt }),
    boutonAction,
  ]);
}

/** Carte « import en cours » : fichier, étape, barre de progression (indéterminée pendant la lecture). */
function majProgression(carte, progression) {
  const { phase, done = 0, total = 0, filename = '' } = progression;
  const lecture = phase === 'lecture' || total === 0;
  const pct = lecture ? 0 : Math.round((done / total) * 100);
  carte.querySelector('.imp-progress__file').textContent = filename;
  carte.querySelector('.imp-progress__label').textContent = lecture
    ? 'Envoi et lecture du fichier…'
    : `Localisation des adresses · ${done} / ${total}`;
  carte.querySelector('.imp-progress__pct').textContent = lecture ? '' : `${pct} %`;
  const barre = carte.querySelector('.imp-progress__track');
  barre.classList.toggle('is-indeterminate', lecture);
  barre.setAttribute('aria-valuenow', String(pct));
  if (lecture) barre.removeAttribute('aria-valuenow');
  carte.querySelector('.imp-progress__fill').style.transform = `scaleX(${lecture ? 0.3 : Math.max(0.02, done / total)})`;
}

function carteProgression(progression) {
  const carte = el('div', { className: 'gc imp-progress', attrs: { role: 'status', 'aria-live': 'polite' } }, [
    el('p', { className: 'imp-progress__file ell' }),
    el('div', { className: 'imp-progress__line' }, [
      el('span', { className: 'imp-progress__label' }),
      el('span', { className: 'imp-progress__pct num' }),
    ]),
    el('div', {
      className: 'imp-progress__track',
      attrs: { role: 'progressbar', 'aria-label': 'Progression de l’import', 'aria-valuemin': '0', 'aria-valuemax': '100' },
    }, [el('span', { className: 'imp-progress__fill' })]),
    el('p', { className: 'sub imp-progress__hint', text: 'Les adresses sont contrôlées une à une. Rien n’est ajouté avant votre confirmation.' }),
  ]);
  majProgression(carte, progression);
  return carte;
}

/** Filtre de la liste d'un import de colis : 'tous' | 'trouves' | 'verifier'. */
let filtreColis = 'tous';

const nbColis = (rows) => rows.reduce((n, r) => n + (r.colis?.length ?? 0), 0);

function abandonnerImport() {
  setState({ screen: SCREENS.TOURTYPES, importReview: null, fitToken: getState().fitToken + 1 });
}

function ligneImportColis(row, rowIndex) {
  const trouve = row.status === 'found';
  const n = row.colis?.length ?? 0;
  const probleme = {
    doubtful: row.reason ?? 'À vérifier', missing: 'Adresse introuvable', unchecked: 'Non vérifiée',
  }[row.status];
  const creneau = row.window_start || row.window_end ? `${row.window_start ?? ''}${row.window_end ? `–${row.window_end}` : ''}` : '';
  const adresse = trouve
    ? [row.address, creneau, row.manual ? 'Position manuelle' : ''].filter(Boolean).join(' · ')
    : row.address;
  return el(trouve ? 'div' : 'button', {
    className: `co-imp${trouve ? '' : ' is-a-verifier'}`,
    attrs: trouve ? { title: typeDeLigne(row) } : { type: 'button' },
    on: trouve ? {} : { click: () => ouvrirLigne(row, rowIndex) },
  }, [
    el('span', { className: `co-imp__rond${trouve ? ' is-ok' : ''}`, attrs: { 'aria-hidden': 'true' } },
      [trouve ? icon('check', 13, { stroke: 3 }) : document.createTextNode('?')]),
    el('span', { className: 'co-imp__corps' }, [
      el('span', { className: 'co-imp__nom', text: row.name || row.proposedName || 'Point sans nom' }),
      el('span', { className: 'co-imp__adresse', text: adresse }),
      probleme ? el('span', { className: 'co-imp__probleme', text: probleme }) : null,
    ]),
    el('span', { className: 'co-pastille co-pastille--petite', text: `${n} ${motUnite(n)}` }),
  ]);
}

/** V1.7.0.1 : import de colis, une seule vue après l'analyse. */
function renderImportColisBureau(root, review) {
  const rows = review.rows ?? [];
  const found = rows.filter((r) => r.status === 'found');
  const aVerifier = rows.filter((r) => r.status !== 'found');
  const nonVerifiees = rows.filter((r) => r.status === 'unchecked').length;
  const nbPrets = nbColis(found);
  const nbAutres = nbColis(aVerifier);
  const total = nbPrets + nbAutres;

  const choix = (cle, texte) => el('button', {
    type: 'button',
    text: texte,
    attrs: { 'aria-pressed': String(filtreColis === cle) },
    on: {
      click: () => {
        filtreColis = cle;
        renderImportColisBureau(root, review);
      },
    },
  });
  // Lignes à vérifier en premier.
  const visibles = [
    ...(filtreColis === 'trouves' ? [] : aVerifier),
    ...(filtreColis === 'verifier' ? [] : found),
  ];
  const parTournee = new Map();
  for (const r of found) if (r.tour) parTournee.set(r.tour, (parTournee.get(r.tour) ?? 0) + (r.colis?.length ?? 0));

  const corps = el('div', { className: 'win-body co-corps' }, [
    el('div', { className: 'gc co-imp__fichier' }, [
      el('span', { className: 'co-imp__ico', attrs: { 'aria-hidden': 'true' } }, [svgDocument('#1E9E43')]),
      el('div', { className: 'co-imp__corps' }, [
        el('span', { className: 'co-imp__nom', text: review.filename }),
        el('span', { className: 'co-imp__adresse', text: `${total} ${motUnite(total)} · ${rows.length} destinataire${rows.length > 1 ? 's' : ''}` }),
      ]),
      el('button', { type: 'button', className: 'imp-action', text: 'Changer', on: { click: () => void allerEtapeFichier() } }),
    ]),
    el('div', { className: 'gc co-imp__date' }, [
      el('div', { className: 'co-imp__corps' }, [
        el('span', { className: 'co-imp__nom', text: 'Date de livraison' }),
        el('span', { className: 'co-imp__adresse', text: `Pour tous les ${uniteActivite().pluriel} du fichier` }),
      ]),
      champDateColis(review),
    ]),
    el('div', { className: 'co-bascule' }, [
      choix('tous', `Tous · ${rows.length}`),
      choix('trouves', `Trouvés · ${found.length}`),
      choix('verifier', `À vérifier · ${aVerifier.length}`),
    ]),
    review.zonesEnErreur?.length ? el('div', { className: 'gc ph-import-erreurs', attrs: { role: 'alert' } }, [
      el('b', { text: `${review.zonesEnErreur.length} ${motUnite(review.zonesEnErreur.length)} sans zone reconnue : non ajouté${review.zonesEnErreur.length > 1 ? 's' : ''}` }),
      ...review.zonesEnErreur.map((l) => el('span', { className: 'sub', text: `${l.code} · ${l.nom} · ${l.saisie ? `« ${l.saisie} »` : 'colonne « Zone » vide'}` })),
    ]) : null,
    review.codesEnErreur?.length ? el('div', { className: 'gc ph-import-erreurs', attrs: { role: 'alert' } }, [
      el('b', { text: `${review.codesEnErreur.length} ${motUnite(review.codesEnErreur.length)} non ${accord('ajouté', 'ajoutée')}${review.codesEnErreur.length > 1 ? 's' : ''}` }),
      ...review.codesEnErreur.map((l) => el('span', { className: 'sub', text: `${l.nom} · ${l.message}` })),
    ]) : null,
    nonVerifiees > 0 ? boutonRelancer(review, nonVerifiees, 'imp-model-link') : null,
    visibles.length > 0
      ? el('div', { className: 'gc co-imp__liste' }, visibles.map((r) => ligneImportColis(r, rows.indexOf(r))))
      : el('p', { className: 'sub co-vide-bureau', text: 'Aucune ligne.' }),
    parTournee.size > 0 ? el('p', { className: 'cap', text: 'PAR TOURNÉE' }) : null,
    parTournee.size > 0 ? el('div', { className: 'gc' }, Array.from(parTournee, ([nom, n]) => el('div', { className: 'row' }, [
      el('div', { className: 'imp-row__body' }, [el('span', { className: 'imp-row__name', text: nom })]),
      el('span', { className: 'sub', text: `${n} ${motUnite(n)}` }),
    ]))) : null,
    el('button', {
      type: 'button', className: 'imp-model-link', text: 'Télécharger le modèle Excel',
      on: { click: () => void downloadModel('xlsx') },
    }),
  ].filter(Boolean));

  const ajouter = async () => {
    if (nbAutres > 0) {
      const ok = await confirmDialog({
        title: `${nbAutres} ${motUnite(nbAutres)} ne ser${nbAutres > 1 ? 'ont' : 'a'} pas ajouté${nbAutres > 1 ? 's' : ''}. Continuer ?`,
        message: 'Leur adresse reste à vérifier.',
        confirmLabel: 'Continuer',
      });
      if (!ok) return;
    }
    void confirmImport();
  };
  const pied = el('div', { className: 'imp-foot' }, [
    el('button', { type: 'button', className: 'pill pg', text: 'Annuler', on: { click: abandonnerImport } }),
    el('button', {
      type: 'button',
      className: 'pill pk',
      text: review.saving ? 'Ajout en cours…' : `Ajouter ${nbPrets} ${motUnite(nbPrets)}`,
      attrs: review.saving || found.length === 0 ? { disabled: 'disabled' } : {},
      on: { click: () => void ajouter() },
    }),
  ]);

  const defilement = root.querySelector('.win-body')?.scrollTop ?? 0;
  clear(root);
  root.append(barreTitre({ titre: 'Importer' }), corps, pied);
  corps.scrollTop = defilement;
}

function renderImporterBureau(root, state) {
  // Import en cours : mise à jour sur place (la barre glisse sans être recréée).
  if (state.importProgress) {
    const existante = root.querySelector('.imp-progress');
    if (existante) {
      majProgression(existante, state.importProgress);
      return;
    }
    clear(root);
    root.append(
      barreTitre({ titre: 'Importer' }),
      el('div', { className: 'win-body' }, [capsuleEtapes(0), carteProgression(state.importProgress)]),
    );
    return;
  }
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
      ...blocExporter(),
    ]);
    root.append(tb, body);
    return;
  }

  if (review.avecColis && !review.done) {
    renderImportColisBureau(root, review);
    return;
  }

  // Étape 2 : contrôle ligne par ligne.
  const rows = review.rows ?? [];
  const found = rows.filter((r) => r.status === 'found');
  const doubtful = rows.filter((r) => r.status === 'doubtful');
  const missing = rows.filter((r) => r.status === 'missing');
  const unchecked = rows.filter((r) => r.status === 'unchecked');
  const restantes = doubtful.length + missing.length + unchecked.length;
  const manuelles = found.filter((r) => r.manual).length;

  // Étape 3 : récapitulatif de ce qui sera ajouté, puis confirmation.
  if (review.vue === 'ajout' && found.length > 0 && !review.done) {
    const parTournee = new Map();
    for (const r of found) {
      const nom = r.tour ?? 'Sans tournée';
      parTournee.set(nom, (parTournee.get(nom) ?? 0) + 1);
    }
    const corps = el('div', { className: 'win-body' }, [
      capsuleEtapes(2),
      el('div', { className: 'gc imp-intro' }, [
        el('p', { className: 'imp-intro__title', text: `${found.length} point${found.length > 1 ? 's' : ''} prêt${found.length > 1 ? 's' : ''} à ajouter` }),
        el('p', {
          className: 'imp-intro__txt',
          text: restantes > 0
            ? `${restantes} ligne${restantes > 1 ? 's' : ''} à vérifier ne ser${restantes > 1 ? 'ont' : 'a'} pas ajoutée${restantes > 1 ? 's' : ''}. Revenez à « Contrôle » pour les corriger.`
            : 'Toutes les lignes du fichier ont été trouvées.',
        }),
        manuelles > 0 ? el('p', {
          className: 'imp-intro__txt',
          text: `${manuelles} point${manuelles > 1 ? 's' : ''} avec position placée à la main.`,
        }) : null,
      ]),
      review.avecColis ? el('p', { className: 'cap', text: `${nbColis(found)} ${motUnite(nbColis(found))} · ${found.length} point${found.length > 1 ? 's' : ''}` }) : null,
      review.avecColis ? el('div', { className: 'gc' }, [
        el('div', { className: 'row' }, [
          el('div', { className: 'imp-row__body' }, [el('span', { className: 'imp-row__name', text: 'Date de livraison' })]),
          champDateColis(review),
        ]),
      ]) : null,
      el('p', { className: 'cap', text: 'PAR TOURNÉE' }),
      el('div', { className: 'gc' }, Array.from(parTournee, ([nom, n]) => el('div', { className: 'row' }, [
        el('div', { className: 'imp-row__body' }, [el('span', { className: 'imp-row__name', text: nom })]),
        el('span', { className: 'sub', text: `${n} point${n > 1 ? 's' : ''}` }),
      ]))),
    ]);
    const pied = el('div', { className: 'imp-foot' }, [
      el('button', { type: 'button', className: 'pill pg', text: '‹ Contrôle', on: { click: () => allerVue('controle') } }),
      el('button', {
        type: 'button',
        className: 'pill pk',
        text: review.saving ? 'Ajout en cours…' : `Ajouter ${found.length} point${found.length > 1 ? 's' : ''}`,
        attrs: { disabled: Boolean(review.saving) },
        on: { click: () => void confirmImport() },
      }),
    ]);
    root.append(tb, corps, pied);
    return;
  }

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

  if (restantes > 0) {
    body.append(el('p', { className: 'cap', text: 'À VÉRIFIER' }));
    if (unchecked.length > 0) body.append(boutonRelancer(review, unchecked.length, 'imp-model-link'));
    const grp = el('div', { className: 'gc' });
    unchecked.forEach((r) => grp.append(ligneControleBureau(r, rows.indexOf(r), 'unchecked')));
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
      text: 'Continuer ›',
      attrs: found.length === 0 ? { disabled: 'disabled' } : {},
      on: { click: () => allerVue('ajout') },
    }),
  ]);

  root.append(tb, body, foot);
}
