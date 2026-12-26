// V1.1 — Écran « Tournées types » : gestion en un niveau sous l'accueil (maquette T1).
import { clear, el, icon } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { barreTitre, estBureau, notifierBureau } from '../liquid-glass.js';
import { ouvrirPanneau } from '../ui/lg-panel.js';
import { creerSvgIconeTournee, fondIconeTournee } from '../ui/icones-dock.js';
import { arreterRebondDock, demarrerRebondDock, estMouvementReduit } from '../lg-animations.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import {
  couleurTournee,
  formaterDureeEstimee,
  nomCourt,
  texteCompteurSelection,
} from '../bureau-format.js';
import { showToast } from '../ui/toast.js';
import { downloadModel, pickImportFile } from '../import-actions.js';
import {
  primaryButton, secondaryButton, sectionTitle, sheetHeader,
} from '../ui/clarte.js';
import { SCREENS, getState, setState } from '../state.js';
import {
  chargerTourtypesEntreprise, getTourTypesAffichage, resolveTourTypePlaces, synchroniserCarnetLieux,
} from '../v11.js';
import {
  createTourType, invaliderVuesTourtypes, openTourTypeDetail, prochainNomTournee, tourTypeStats,
} from '../tourtype-actions.js';
import { creerIndicateurActivite } from '../ui/lg-activity.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { aEnseigne, compteType, libelleTypePoint } from '../activite-config.js';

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

/** « magasin » pour les activités à enseignes, « point » sinon. */
const motPoint = () => (aEnseigne() ? libelleTypePoint('magasin').toLocaleLowerCase('fr-FR') : 'point');

/** Libellé compte par type : « 12 points · 8 magasins · 4 boutiques ». */
function countsLabel(places) {
  const points = places.filter(Boolean).length;
  const magasins = places.filter((place) => place?.type === 'magasin').length;
  const boutiques = places.filter((place) => place?.type === 'boutique').length;
  const parts = [`${points} point${points > 1 ? 's' : ''}`];
  if (magasins > 0) parts.push(compteType(magasins, 'magasin'));
  if (boutiques > 0) parts.push(compteType(boutiques, 'boutique'));
  return parts.join(' · ');
}

/** Fenêtre centrée de création : aperçu dock, champ prérempli sélectionné, validation doublon. */
export function openCreateTourTypeSheet(existingOrCount) {
  let listeExistante = Array.isArray(existingOrCount) ? existingOrCount : [];
  const nomInitial = Array.isArray(existingOrCount)
    ? prochainNomTournee(existingOrCount)
    : `Tournée ${Number(existingOrCount || 0) + 1}`;

  let panneauApi = null;
  let enCours = false;

  const construire = (body, api) => {
    panneauApi = api;

    const apercuIc = el('div', {
      className: 'lg-tt-preview-ic',
      attrs: { 'aria-hidden': 'true' },
    }, [creerSvgIconeTournee(30)]);
    const apercuWrap = el('div', { className: 'lg-tt-preview-wrap' }, [apercuIc]);

    const label = el('label', {
      className: 'lg-panel__label',
      attrs: { for: 'tourtype-name' },
      text: 'NOM',
    });

    const input = el('input', {
      className: 'lg-panel__input',
      attrs: {
        type: 'text',
        id: 'tourtype-name',
        value: nomInitial,
        maxlength: '60',
        autocomplete: 'off',
      },
    });

    const erreurMsg = el('p', {
      className: 'lg-tt-field-error',
      attrs: { role: 'alert' },
      text: 'Ce nom existe déjà',
    });
    erreurMsg.hidden = true;

    const aide = el('p', {
      className: 'lg-tt-hint',
      text: 'Vous ajouterez les points juste après.',
    });

    const nomsExistants = () => listeExistante
      .map((item) => String(item?.name ?? item?.nom ?? '').trim())
      .filter(Boolean);

    const estDoublon = (val) => {
      const cible = val.toLowerCase();
      return nomsExistants().some((n) => n.toLowerCase() === cible);
    };

    const majEtat = () => {
      const val = input.value.trim();
      const doublon = val !== '' && estDoublon(val);
      erreurMsg.hidden = !doublon;
      input.setAttribute('aria-invalid', String(doublon));

      const nomsPourCouleur = nomsExistants();
      const nomCouleur = val !== '' ? val : nomInitial;
      if (!nomsPourCouleur.some((n) => n.toLowerCase() === nomCouleur.toLowerCase())) {
        nomsPourCouleur.push(nomCouleur);
      }
      const couleur = couleurTournee(nomCouleur, nomsPourCouleur);
      apercuIc.style.background = fondIconeTournee(couleur);

      api.majAction({ desactive: enCours || val.length < 1 || doublon });
    };

    let modifie = false;
    input.addEventListener('input', () => {
      modifie = true;
      majEtat();
    });

    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      void soumettre();
    });

    body.append(apercuWrap, label, input, erreurMsg, aide);
    majEtat();

    requestAnimationFrame(() => {
      if (!input.isConnected) return;
      input.focus({ preventScroll: true });
      input.select();
    });

    if (!Array.isArray(existingOrCount)) {
      void getTourTypesAffichage().then((liste) => {
        if (!input.isConnected || !Array.isArray(liste)) return;
        listeExistante = liste;
        if (!modifie) {
          input.value = prochainNomTournee(liste);
          input.select();
        }
        majEtat();
      });
    }
  };

  const soumettre = async () => {
    if (enCours || !panneauApi) return;
    const input = panneauApi.element.querySelector('#tourtype-name');
    if (!(input instanceof HTMLInputElement)) return;
    const value = input.value.trim();
    const doublon = listeExistante
      .some((item) => String(item?.name ?? item?.nom ?? '').trim().toLowerCase() === value.toLowerCase());
    if (value.length < 1 || doublon) return;

    enCours = true;
    panneauApi.majAction({ chargement: true });
    const created = await createTourType(value);
    enCours = false;
    if (created) {
      panneauApi.fermer();
    } else {
      panneauApi.majAction({ chargement: false, desactive: false });
    }
  };

  ouvrirPanneau({
    titre: 'Nouvelle tournée',
    largeur: 360,
    action: {
      libelle: 'Créer',
      desactive: false,
      onClick: soumettre,
    },
    construire,
  });
}

/** « Tournée, point, adresse » : la ligne correspond-elle à la recherche ? */
function correspond(tourType, places, recherche) {
  const q = recherche.trim().toLowerCase();
  if (q === '') return true;
  const champs = [tourType.name];
  for (const place of places) {
    champs.push(place?.nom, place?.label, place?.secondary);
  }
  return champs.some((champ) => String(champ ?? '').toLowerCase().includes(q));
}

/** Feuille du titre d'une carte : « Renommer / Exporter / Supprimer » (détail uniquement). */
async function renderRows(recherche = '') {
  const state = getState();
  const tourTypes = await getTourTypesAffichage();
  const rows = [];
  for (const tourType of tourTypes) {
    const places = await resolveTourTypePlaces(tourType);
    if (!correspond(tourType, places, recherche)) continue;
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

/** Construit l'écran « Tournées types » (maquette T1 côté chauffeur, TourneesTypes.html côté bureau). */
export function renderTourTypes(root, state) {
  if (estBureau()) {
    renderTourTypesBureau(root);
    return;
  }
  clear(root);

  const header = sheetHeader({
    title: 'Tournées types',
    subtitle: 'Chargement en un toucher depuis l’accueil',
    onClose: estBureau() ? null : () => setState({ screen: SCREENS.HOME, fitToken: state.fitToken + 1 }),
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

    // V1.2 Design LG : recherche « Tournée, magasin, adresse » (encadrement).
    const liste = el('div');
    let recherche = '';
    const majListe = async () => {
      clear(liste);
      if (tourTypes.length === 0) {
        liste.append(el('p', {
          className: 'pl-tt-empty',
          text: 'Aucune tournée type pour l’instant.',
        }));
        return;
      }
      const visibles = await renderRows(recherche);
      liste.append(sectionTitle('Mes tournées types'));
      if (visibles.childElementCount === 0) {
        liste.append(el('p', { className: 'pl-tt-empty', text: 'Aucune tournée ne correspond à cette recherche.' }));
      } else {
        liste.append(visibles);
      }
    };

    if (estBureau()) {
      scroller.append(el('input', {
        className: 'input lg-search',
        attrs: {
          type: 'search',
          id: 'lg-tourtypes-search',
          placeholder: `Tournée, ${motPoint()}, adresse`,
          'aria-label': 'Rechercher une tournée ou un point',
        },
        on: {
          input: (event) => {
            recherche = event.currentTarget.value ?? '';
            void majListe();
          },
        },
      }));
    }
    scroller.append(liste);
    await majListe();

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

    // V1.2 Design LG : « Points de livraison » réunit le carnet et l'import.
    if (estBureau()) {
      scroller.append(sectionTitle('Points de livraison'));
      scroller.append(el('div', { className: 'pl-tt-files' }, [
        el('button', {
          type: 'button',
          className: 'pl-tt-file',
          text: 'Tous les points',
          attrs: { 'aria-label': 'Voir tous les points' },
          on: { click: () => setState({ screen: SCREENS.POINTS }) },
        }),
        el('button', {
          type: 'button',
          className: 'pl-tt-file',
          text: 'Importer une liste',
          attrs: { 'aria-label': 'Importer une liste de points' },
          on: { click: () => pickImportFile() },
        }),
      ]));
    }

    footer.append(primaryButton(estBureau() ? 'Nouvelle' : 'Créer une tournée type', {
      onClick: () => openCreateTourTypeSheet(tourTypes),
    }));
  })();

  root.append(sheet);
}

/* ------------------------------------------------------------------ Bureau V1.3 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement(width, height, viewBox, build) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  build(svg);
  return svg;
}

function svgPlus() {
  return svgElement(14, 14, '0 0 24 24', (svg) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M12 5v14M5 12h14');
    p.setAttribute('stroke', '#fff');
    p.setAttribute('stroke-width', '2.6');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(p);
  });
}

function svgSelectionner() {
  return svgElement(15, 15, '0 0 24 24', (svg) => {
    svg.classList.add('tt-sel-ico');
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '8.5');
    c.setAttribute('fill', 'none');
    c.setAttribute('stroke', 'currentColor');
    c.setAttribute('stroke-width', '2');
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M8.5 12.2l2.3 2.3 4.7-4.8');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '2.2');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    svg.append(c, p);
  });
}

function svgLoupe() {
  return svgElement(16, 16, '0 0 24 24', (svg) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '10.5');
    c.setAttribute('cy', '10.5');
    c.setAttribute('r', '6.5');
    c.setAttribute('fill', 'none');
    c.setAttribute('stroke', '#545458');
    c.setAttribute('stroke-width', '2.2');
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M15.5 15.5L20 20');
    p.setAttribute('stroke', '#545458');
    p.setAttribute('stroke-width', '2.2');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(c, p);
  });
}

function svgChevron() {
  return svgElement(9, 14, '0 0 10 16', (svg) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M2 2l6 6-6 6');
    p.setAttribute('stroke', '#8E8E93');
    p.setAttribute('stroke-width', '2.2');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(p);
  });
}

function svgMagasin() {
  return svgElement(17, 17, '0 0 24 24', (svg) => {
    const p1 = document.createElementNS(SVG_NS, 'path');
    p1.setAttribute('d', 'M4 9l1.5-5h13L20 9v11H4z');
    p1.setAttribute('fill', '#fff');
    const p2 = document.createElementNS(SVG_NS, 'path');
    p2.setAttribute('d', 'M10 20v-5h4v5');
    p2.setAttribute('fill', '#F59E0B');
    svg.append(p1, p2);
  });
}

function svgDocument() {
  return svgElement(17, 17, '0 0 24 24', (svg) => {
    const p1 = document.createElementNS(SVG_NS, 'path');
    p1.setAttribute('d', 'M6 3h8l4 4v14H6z');
    p1.setAttribute('fill', '#fff');
    const p2 = document.createElementNS(SVG_NS, 'path');
    p2.setAttribute('d', 'M9 12h6M9 15h6M9 18h4');
    p2.setAttribute('stroke', '#1E9E43');
    p2.setAttribute('stroke-width', '1.6');
    svg.append(p1, p2);
  });
}

function lignesChargement(nb = 5) {
  const carte = el('div', { className: 'gc', attrs: { 'aria-hidden': 'true' } });
  for (let i = 0; i < nb; i += 1) {
    carte.append(el('div', { className: 'row' }, [
      el('i', { className: 'lg-skel-dot' }),
      el('div', { className: 'tt-row__body' }, [
        el('div', { className: 'lg-skeleton-line', style: { width: `${42 + (i % 3) * 14}%` } }),
        el('div', { className: 'lg-skeleton-line lg-skeleton-line--short', style: { marginTop: '6px' } }),
      ]),
    ]));
  }
  return carte;
}

function sousTitreTournee(places, stat) {
  const nbPoints = Number.isFinite(Number(stat?.points_actifs)) ? Number(stat.points_actifs) : places.filter(Boolean).length;
  const parties = [`${nbPoints} point${nbPoints > 1 ? 's' : ''}`];
  const joursTxt = typeof stat?.jours_habituels_texte === 'string' && stat.jours_habituels_texte.trim() !== ''
    ? stat.jours_habituels_texte.trim()
    : (Array.isArray(stat?.jours_habituels) ? stat.jours_habituels.join(' · ') : '');
  if (joursTxt !== '') {
    parties.push(joursTxt);
  }
  if (Array.isArray(stat?.chauffeurs_habituels) && stat.chauffeurs_habituels.length > 0) {
    const noms = stat.chauffeurs_habituels.map((c) => nomCourt(c.nom)).filter(Boolean);
    if (noms.length > 0) parties.push(noms.join(', '));
  }
  return parties.join(' · ');
}

let dernierCacheBureau = null;

const selectionTournees = { active: false, ids: new Map() };
let minuteurSortieBarreTournees = 0;
let racineBureauTournees = null;
let rechercheBureauTournees = '';
let tourneesVisiblesBureau = [];
let rafraichirBureauTournees = null;

function tourneeSelectionnee(tt) {
  return selectionTournees.ids.has(String(tt.id));
}

function toutesVisiblesCochees() {
  return tourneesVisiblesBureau.length > 0 && tourneesVisiblesBureau.every(tourneeSelectionnee);
}

function surToucheEchapSelectionTournees(event) {
  if (event.key === 'Escape') sortirModeSelectionTournees();
}

function reinitialiserSelectionTournees() {
  selectionTournees.active = false;
  selectionTournees.ids.clear();
  window.removeEventListener('keydown', surToucheEchapSelectionTournees);
}

function entrerModeSelectionTournees() {
  if (selectionTournees.active) return;
  window.clearTimeout(minuteurSortieBarreTournees);
  minuteurSortieBarreTournees = 0;
  selectionTournees.active = true;
  selectionTournees.ids.clear();
  window.addEventListener('keydown', surToucheEchapSelectionTournees);
  rafraichirBureauTournees?.();
}

function sortirModeSelectionTournees({ anime = true } = {}) {
  if (!selectionTournees.active) return;
  const barre = anime && !estMouvementReduit()
    ? document.querySelector('[data-ecran="tournees"] .hi-barre-selection')
    : null;
  if (barre) {
    barre.classList.add('is-sortie');
    window.clearTimeout(minuteurSortieBarreTournees);
    minuteurSortieBarreTournees = window.setTimeout(() => {
      minuteurSortieBarreTournees = 0;
      reinitialiserSelectionTournees();
      rafraichirBureauTournees?.();
    }, 210);
    return;
  }
  reinitialiserSelectionTournees();
  rafraichirBureauTournees?.();
}

/** Quitte l'écran Tournées types : vide la sélection et retire les écouteurs. */
export function quitterTourTypes() {
  window.clearTimeout(minuteurSortieBarreTournees);
  minuteurSortieBarreTournees = 0;
  reinitialiserSelectionTournees();
  rechercheBureauTournees = '';
  if (racineBureauTournees) {
    racineBureauTournees.classList.remove('hi-selection');
    racineBureauTournees.querySelector('.hi-barre-selection')?.remove();
  }
}

function basculerSelectionTournee(tt) {
  const cle = String(tt.id);
  if (selectionTournees.ids.has(cle)) selectionTournees.ids.delete(cle);
  else selectionTournees.ids.set(cle, tt);
  rafraichirBureauTournees?.();
}

function basculerSelectionCompleteTournees() {
  if (toutesVisiblesCochees()) {
    for (const tt of tourneesVisiblesBureau) {
      selectionTournees.ids.delete(String(tt.id));
    }
  } else {
    for (const tt of tourneesVisiblesBureau) {
      selectionTournees.ids.set(String(tt.id), tt);
    }
  }
  rafraichirBureauTournees?.();
}

function iconeCocheSelectionTournees() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', '#fff');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M2.5 6.2 4.9 8.6 9.5 3.7');
  svg.append(path);
  return svg;
}

/** Rond de sélection 22 px identique à l'Historique. */
function rondSelectionTournees(cochee) {
  return el('span', {
    className: `hi-sel-rond${cochee ? ' is-cochee' : ''}`,
    attrs: { 'aria-hidden': 'true' },
  }, cochee ? [iconeCocheSelectionTournees()] : []);
}

function actionsTitreListeTournees(aDesTournees, btnNouvelle) {
  const enfants = [];
  if (aDesTournees) {
    enfants.push(el('button', {
      className: 'hi-export',
      attrs: { type: 'button', 'aria-label': 'Sélectionner', title: 'Sélectionner' },
      on: { click: entrerModeSelectionTournees },
    }, [svgSelectionner(), el('span', { className: 'tt-btn-lbl', text: 'Sélectionner' })]));
  }
  enfants.push(btnNouvelle);
  return el('div', { className: 'hi-tb-actions' }, enfants);
}

function actionsTitreSelectionTournees() {
  return el('div', { className: 'hi-tb-actions' }, [
    el('button', {
      type: 'button',
      className: 'hi-tout',
      text: toutesVisiblesCochees() ? 'Tout désélectionner' : 'Tout sélectionner',
      on: { click: basculerSelectionCompleteTournees },
    }),
    el('button', {
      type: 'button',
      className: 'hi-termine',
      text: 'Terminé',
      on: { click: () => sortirModeSelectionTournees() },
    }),
  ]);
}

function confirmerSuppressionSelectionTournees() {
  const tournees = [...selectionTournees.ids.values()];
  if (tournees.length === 0) return;
  const singulier = tournees.length === 1;
  ouvrirAlerte({
    icone: 'trash',
    titre: singulier ? `Supprimer « ${tournees[0].name} » ?` : `Supprimer ${tournees.length} tournées ?`,
    message: singulier
      ? 'Ses points restent dans vos Points. L’historique garde son nom.'
      : 'Leurs points restent dans vos Points. L’historique garde leur nom. Une tournée prévue au planning ne peut pas être supprimée.',
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: 'Supprimer',
        role: 'destructive',
        onClick: async ({ fermer, bouton }) => {
          if (bouton) {
            bouton.disabled = true;
            bouton.replaceChildren(creerIndicateurActivite({ taille: 16 }), document.createTextNode(' Suppression…'));
          }
          const supprimeesIds = new Set();
          const prevuesPlanning = [];
          const enErreur = [];
          for (const tt of tournees) {
            try {
              await apiRequest('tourtypes.delete', { id: tt.id });
              supprimeesIds.add(String(tt.id));
            } catch (error) {
              if (error?.code === 'TOURTYPE_NOT_FOUND') {
                supprimeesIds.add(String(tt.id));
              } else if (error?.code === 'TOURTYPE_PLANNED') {
                prevuesPlanning.push(tt);
              } else {
                enErreur.push(tt);
              }
            }
          }

          invaliderVuesTourtypes();
          const fraiches = await chargerTourtypesEntreprise(true).catch(() => null);
          if (dernierCacheBureau) {
            const suivantes = Array.isArray(fraiches)
              ? fraiches
              : dernierCacheBureau.tourTypes.filter((t) => !supprimeesIds.has(String(t.id)));
            dernierCacheBureau = { ...dernierCacheBureau, tourTypes: suivantes };
          }
          const nbSupprimees = supprimeesIds.size;
          const loadedId = getState().loadedTourType?.id;
          const loadedSupprimee = loadedId != null && supprimeesIds.has(String(loadedId));

          fermer();
          if (prevuesPlanning.length === 0 && enErreur.length === 0) {
            reinitialiserSelectionTournees();
            notifierBureau(nbSupprimees === 1 ? '1 tournée supprimée' : `${nbSupprimees} tournées supprimées`);
          } else {
            const restantes = [...prevuesPlanning, ...enErreur];
            selectionTournees.ids = new Map(restantes.map((t) => [String(t.id), t]));
            const titre = `${nbSupprimees} ${nbSupprimees > 1 ? 'tournées supprimées' : 'tournée supprimée'}`;
            const details = [];
            if (prevuesPlanning.length > 0) {
              const lib = prevuesPlanning.length > 1 ? 'Prévues au planning' : 'Prévue au planning';
              details.push(`${lib} : ${prevuesPlanning.map((t) => t.name).join(', ')}`);
            }
            if (enErreur.length > 0) {
              details.push(`Erreur : ${enErreur.map((t) => t.name).join(', ')}`);
            }
            notifierBureau(titre, { ton: 'warning', duree: 6000, detail: details.join(' · ') });
          }

          rafraichirBureauTournees?.();
          setState({
            ...(loadedSupprimee ? { loadedTourType: null } : {}),
            fitToken: getState().fitToken + 1,
          });
          window.dispatchEvent(new Event('pl:compteurs-dirty'));
          return false;
        },
      },
    ],
  });
}

function barreActionSelectionTournees() {
  const nombre = selectionTournees.ids.size;
  return el('div', {
    className: 'hi-barre-selection',
    attrs: { role: 'region', 'aria-label': 'Sélection' },
  }, [
    el('span', {
      className: 'hi-barre-selection__compte num',
      attrs: { 'aria-live': 'polite' },
      text: texteCompteurSelection(nombre),
    }),
    el('button', {
      type: 'button',
      className: 'hi-barre-selection__supprimer',
      text: 'Supprimer',
      attrs: nombre === 0 ? { disabled: true } : {},
      // Lu au moment du clic : la barre est créée une fois puis seulement mise à jour.
      on: { click: () => { if (selectionTournees.ids.size > 0) confirmerSuppressionSelectionTournees(); } },
    }),
  ]);
}

function renderTourTypesBureau(root) {
  clear(root);
  racineBureauTournees = root;

  let listeTournees = dernierCacheBureau?.tourTypes ?? [];
  const btnNouvelle = el('button', {
    className: 'tt-new-btn',
    attrs: { type: 'button', 'aria-label': 'Nouvelle tournée type', title: 'Nouvelle tournée type' },
    on: { click: () => openCreateTourTypeSheet(listeTournees.length > 0 ? listeTournees : 0) },
  }, [svgPlus(), el('span', { className: 'tt-btn-lbl', text: 'Nouvelle' })]);

  const actionsDroite = () => (selectionTournees.active
    ? actionsTitreSelectionTournees()
    : actionsTitreListeTournees(listeTournees.length > 0, btnNouvelle));

  const tb = barreTitre({ titre: 'Tournées types', droite: actionsDroite() });
  const titreTb = tb.firstElementChild;
  const majBarreTitre = () => {
    if (!tb.isConnected) return;
    tb.replaceChildren(titreTb, actionsDroite());
  };

  const majBarreSelection = () => {
    if (!root.isConnected) return;
    root.classList.toggle('hi-selection', selectionTournees.active);
    const existante = root.querySelector('.hi-barre-selection');
    if (!selectionTournees.active) {
      existante?.remove();
      return;
    }
    if (existante) {
      const nombre = selectionTournees.ids.size;
      const compte = existante.querySelector('.hi-barre-selection__compte');
      const btnSuppr = existante.querySelector('.hi-barre-selection__supprimer');
      if (compte) compte.textContent = texteCompteurSelection(nombre);
      if (btnSuppr) btnSuppr.disabled = nombre === 0;
      return;
    }
    root.append(barreActionSelectionTournees());
  };

  const body = el('div', { className: 'win-body' });

  const inputRecherche = el('input', {
    className: 'tt-search__input',
    attrs: {
      type: 'search',
      id: 'lg-tourtypes-search',
      placeholder: `Tournée, ${motPoint()}, adresse`,
      'aria-label': 'Rechercher une tournée ou un point',
    },
  });
  inputRecherche.value = rechercheBureauTournees;
  const champRecherche = el('label', { className: 'tt-search', attrs: { for: 'lg-tourtypes-search' } }, [
    svgLoupe(),
    inputRecherche,
  ]);

  const zoneListe = el('div');
  body.append(champRecherche, zoneListe);
  root.append(tb, body);

  const afficherDonnees = (tourTypes, statsList, lieux, resolveParId, recherche = '') => {
    listeTournees = tourTypes;
    rechercheBureauTournees = recherche;
    const statsParId = new Map(statsList.map((item) => [String(item.id), item]));
    const nbLieux = lieux.filter((l) => !l.archive).length;
    const nomsTries = tourTypes.map((t) => t.name);
    clear(zoneListe);
    const filtrees = tourTypes.filter((tt) => correspond(tt, resolveParId.get(String(tt.id)) ?? [], recherche));
    tourneesVisiblesBureau = filtrees;
    const n = filtrees.length;
    zoneListe.append(el('p', {
      className: 'cap',
      text: `${n} TOURNÉE${n > 1 ? 'S' : ''} TYPE${n > 1 ? 'S' : ''}`,
    }));

    const selection = selectionTournees.active;
    const carteTournees = el('div', { className: 'gc' });
    if (n === 0) {
      carteTournees.append(el('p', {
        className: 'tt-empty',
        text: tourTypes.length === 0 ? 'Aucune tournée type pour l’instant.' : 'Aucune tournée ne correspond à cette recherche.',
      }));
    } else {
      for (const tt of filtrees) {
        const stat = statsParId.get(String(tt.id)) ?? null;
        const places = resolveParId.get(String(tt.id)) ?? [];
        const duree = formaterDureeEstimee(stat?.duree_estimee_s);
        const couleur = couleurTournee(tt.name, nomsTries);
        const cochee = selection && tourneeSelectionnee(tt);
        const attrs = { 'aria-label': `Ouvrir ${tt.name}` };
        if (selection) attrs['aria-pressed'] = cochee ? 'true' : 'false';
        carteTournees.append(el('button', {
          type: 'button',
          className: `row${cochee ? ' is-cochee' : ''}`,
          dataset: { tourtypeId: String(tt.id) },
          attrs,
          on: { click: () => (selection ? basculerSelectionTournee(tt) : void openTourTypeDetail(tt.id)) },
        }, [
          selection ? rondSelectionTournees(cochee) : null,
          el('i', { className: 'dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
          el('span', { className: 'tt-row__body' }, [
            el('span', { className: 'tt-row__name', text: tt.name }),
            el('span', { className: 'sub ell tt-row__sub', text: sousTitreTournee(places, stat) }),
          ]),
          duree !== '' ? el('span', { className: 'num sub', text: duree }) : null,
          selection ? null : svgChevron(),
        ]));
      }
    }
    zoneListe.append(carteTournees);

    if (!selection) {
      zoneListe.append(el('p', { className: 'cap', text: 'POINTS DE LIVRAISON' }));
      zoneListe.append(el('div', { className: 'gc' }, [
        el('button', {
          type: 'button',
          className: 'row tt-link-row',
          attrs: { 'aria-label': 'Tous les points' },
          on: { click: () => setState({ screen: SCREENS.POINTS }) },
        }, [
          el('span', { className: 'sq sq--points', attrs: { 'aria-hidden': 'true' } }, [svgMagasin()]),
          el('span', { className: 'tt-link-row__label', text: 'Tous les points' }),
          el('span', { className: 'num sub', text: String(nbLieux) }),
          svgChevron(),
        ]),
        el('button', {
          type: 'button',
          className: 'row tt-link-row',
          attrs: { 'aria-label': 'Importer une liste' },
          on: { click: () => setState({ screen: SCREENS.IMPORTREVIEW }) },
        }, [
          el('span', { className: 'sq sq--import', attrs: { 'aria-hidden': 'true' } }, [svgDocument()]),
          el('span', { className: 'tt-link-row__label', text: 'Importer une liste' }),
          el('span', { className: 'sub', text: 'Excel, CSV' }),
          svgChevron(),
        ]),
      ]));
    }
    majBarreTitre();
    majBarreSelection();
  };

  rafraichirBureauTournees = () => {
    if (!root.isConnected) return;
    if (!dernierCacheBureau) {
      majBarreTitre();
      majBarreSelection();
      return;
    }
    const actif = document.activeElement;
    const focusId = selectionTournees.active && actif instanceof HTMLElement && actif.classList.contains('row')
      ? actif.dataset.tourtypeId ?? null
      : null;
    const defilement = body.scrollTop;
    afficherDonnees(
      dernierCacheBureau.tourTypes,
      dernierCacheBureau.statsList,
      dernierCacheBureau.lieux,
      dernierCacheBureau.resolveParId,
      inputRecherche.value ?? ''
    );
    body.scrollTop = defilement;
    if (focusId) {
      root.querySelector(`.row[data-tourtype-id="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
    }
  };

  if (dernierCacheBureau) {
    afficherDonnees(
      dernierCacheBureau.tourTypes,
      dernierCacheBureau.statsList,
      dernierCacheBureau.lieux,
      dernierCacheBureau.resolveParId,
      inputRecherche.value ?? ''
    );
    inputRecherche.oninput = (event) => {
      if (!dernierCacheBureau) return;
      afficherDonnees(
        dernierCacheBureau.tourTypes,
        dernierCacheBureau.statsList,
        dernierCacheBureau.lieux,
        dernierCacheBureau.resolveParId,
        event.currentTarget.value ?? ''
      );
    };
  } else {
    zoneListe.append(
      el('p', { className: 'cap', text: 'TOURNÉES TYPES' }),
      lignesChargement(5),
    );
    majBarreSelection();
  }

  void (async () => {
    const dejaAffiche = Boolean(dernierCacheBureau);
    if (!dejaAffiche) demarrerRebondDock('tournees');
    let tourTypes = [];
    let statsResp = null;
    let placesResp = null;
    let erreurPrincipale = null;
    try {
      [tourTypes, statsResp, placesResp] = await Promise.all([
        getTourTypesAffichage(),
        apiRequest('tourtypes.stats', {}).catch((err) => { erreurPrincipale = erreurPrincipale ?? err; return null; }),
        apiRequest('places.list', {}).catch((err) => { erreurPrincipale = erreurPrincipale ?? err; return null; }),
      ]);
    } catch (err) {
      erreurPrincipale = err;
    } finally {
      if (!dejaAffiche) arreterRebondDock('tournees');
    }
    if (!root.isConnected || getState().screen !== SCREENS.TOURTYPES) return;

    if (statsResp === null && placesResp === null && erreurPrincipale) {
      const motif = formaterErreurApi(erreurPrincipale);
      if (dernierCacheBureau) {
        notifierBureau(motif, { ton: 'warning', duree: 3500 });
        return;
      }
      clear(zoneListe);
      zoneListe.append(
        el('div', { className: 'notice notice--warning' }, [
          icon('warning', 16),
          el('span', { text: motif }),
        ]),
        el('button', {
          type: 'button',
          className: 'pill pg',
          text: 'Réessayer',
          on: { click: () => renderTourTypesBureau(root) },
        }),
      );
      return;
    }

    listeTournees = tourTypes;
    const statsList = Array.isArray(statsResp?.stats) ? statsResp.stats : (statsResp?.tourtypes ?? []);
    const lieux = Array.isArray(placesResp?.places) ? placesResp.places : [];
    if (placesResp) {
      void synchroniserCarnetLieux(lieux).catch(() => undefined);
    }

    const resolveParId = new Map();
    await Promise.all(tourTypes.map(async (tt) => {
      resolveParId.set(String(tt.id), await resolveTourTypePlaces(tt));
    }));
    if (!root.isConnected || getState().screen !== SCREENS.TOURTYPES) return;

    dernierCacheBureau = { tourTypes, statsList, lieux, resolveParId };
    inputRecherche.oninput = (event) => {
      afficherDonnees(tourTypes, statsList, lieux, resolveParId, event.currentTarget.value ?? '');
    };
    afficherDonnees(tourTypes, statsList, lieux, resolveParId, inputRecherche.value ?? '');
  })();
}
