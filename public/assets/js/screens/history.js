import { clear, el, icon } from '../ui/dom.js';
import { derouleActif, libelleActivite } from '../activite-config.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration, formatHeure24, windowLabel } from '../ui/format.js';
import { recomputeTotals } from '../live-tour.js';
import { dayKey, monthGrid, monthLabel } from '../history-store.js';
import {
  closeHistoryDetail, goToCurrentMonth, openExportSheet, openHistoryDetail,
  openImportSheet, openPlannedDetail, refreshHistory, removeHistoryTour, selectHistoryDay, shiftHistoryMonth,
} from '../history-actions.js';
import { SCREENS, getState, setState, updateQuietly } from '../state.js';
import { createStats } from '../ui/stats.js';
import { primaryButton, secondaryButton, sectionTitle, sheetHeader, stopLabelContent } from '../ui/clarte.js';
import { boutonLettreVoiture } from '../lettre-voiture.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { getConfigLivraison, getUtilisateur } from '../auth.js';
import { couleurTournee } from '../bureau-format.js';
import { nomArret } from '../v11.js';
import { clockLabel } from '../core/prediction.js';
import { evaluateOrder, sameOrder } from '../tour-reorder.js';
import { attachDrag, gripButton } from '../ui/reorder-list.js';
import { lireCache } from '../sync-queue.js';
import { enregistrerOrdreAffectation } from '../affectations.js';
import { show as showIsland } from '../ui/island.js';

const WEEKDAYS = ['LUN.', 'MAR.', 'MER.', 'JEU.', 'VEN.', 'SAM.', 'DIM.'];

function stat(value, label) {
  return el('div', { className: 'stat' }, [
    el('span', { className: 'stat-value', text: value }),
    el('span', { className: 'stat-label', text: label }),
  ]);
}

function clock(iso) {
  if (!iso) return '—';
  return formatHeure24(iso) || '—';
}

function tourDay(tour) {
  const date = new Date(tour.startedAt ?? tour.createdAt);
  return date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function tourTitle(tour) {
  return tour.stops[0]?.label ?? tour.depot?.label ?? 'Tournée';
}

function intensity(count) {
  return count >= 3 ? 'history-day--high' : count === 2 ? 'history-day--medium' : 'history-day--low';
}

/** Découvre la première tournée dans la zone du scroller non recouverte par le pied ancré. */
function revealFirstTour(scroller, footer) {
  const row = scroller?.querySelector('.history-tour-row');
  if (!row?.isConnected || !scroller.isConnected || !footer.isConnected) return;
  const item = row.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const limit = Math.min(view.bottom, footer.getBoundingClientRect().top);
  const delta = item.bottom - limit;
  if (delta <= 0) return;
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  scroller.scrollTo({ top: Math.min(max, scroller.scrollTop + delta + 4), behavior: 'auto' });
}

function calendar(state) {
  const now = new Date();
  const current = state.historyMonth ?? { year: now.getFullYear(), month: now.getMonth() };
  const cells = monthGrid(current.year, current.month, state.historyTours);
  // Jour affiché : celui choisi, sinon le plus récent du mois qui a des tournées.
  const selected = state.historyDay
    ?? [...cells].reverse().find((cell) => cell.inMonth && cell.count > 0)?.key
    ?? null;

  const monthName = monthLabel(current.year, current.month);
  const card = el('div', { className: 'pl-cal' }, [
    el('div', { className: 'pl-cal__head' }, [
      el('div', { className: 'pl-cal__month', text: monthName.charAt(0).toUpperCase() + monthName.slice(1) }),
      el('div', { className: 'pl-cal__nav' }, [
        el('button', { type: 'button', className: 'pl-cal__arrow', attrs: { 'aria-label': 'Mois précédent' }, on: { click: () => shiftHistoryMonth(-1) } }, [icon('chevronLeft', 20, { stroke: 2.4 })]),
        el('button', { type: 'button', className: 'pl-cal__arrow', attrs: { 'aria-label': 'Mois suivant' }, on: { click: () => shiftHistoryMonth(1) } }, [icon('chevron', 20, { stroke: 2.4 })]),
      ]),
    ]),
    el('div', { className: 'pl-cal__weekdays', attrs: { 'aria-hidden': 'true' } }, WEEKDAYS.map((label) => el('span', { text: label }))),
    el('div', { className: 'pl-cal__days' }, cells.map((cell) => {
      if (!cell.inMonth) return el('span');
      const isSelected = selected === cell.key;
      const dots = el('span', { className: 'pl-cal__dots' });
      for (let index = 0; index < Math.min(3, cell.count); index += 1) dots.append(el('span', { className: 'pl-cal__dot' }));
      const label = `${cell.day} ${monthName}${cell.count > 0 ? `, ${cell.count} tournée${cell.count > 1 ? 's' : ''}` : ''}`;
      return el('button', {
        type: 'button',
        className: `pl-cal__day${cell.count > 0 ? ' has-tours' : ''}${cell.isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`,
        attrs: { 'aria-pressed': String(isSelected), 'aria-label': label, disabled: cell.count === 0 && !cell.isToday },
        on: { click: () => selectHistoryDay(cell.key) },
      }, [el('span', { className: 'pl-cal__num' }, [document.createTextNode(String(cell.day)), dots])]);
    })),
  ]);

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [card]);

  if (selected) {
    const tours = state.historyTours.filter((tour) => dayKey(tour.startedAt ?? tour.createdAt) === selected);
    const [y, m, d] = selected.split('-').map(Number);
    const dayText = new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    content.append(sectionTitle(dayText, `${tours.length} tournée${tours.length > 1 ? 's' : ''}`));
    content.append(el('div', { className: 'pl-group' }, tours.map((tour, index) => {
      const totals = recomputeTotals(tour).totals;
      const predicted = tour.prediction?.endAtPredicted ?? null;
      const deltaMin = predicted && tour.endedAt
        ? Math.round((Date.parse(tour.endedAt) - Date.parse(predicted)) / 60000)
        : null;
      const deltaText = deltaMin === null ? '' : `prévu ${clock(predicted)} · ${deltaMin > 0 ? '+' : deltaMin < 0 ? '−' : '±'}${Math.abs(deltaMin)}`;
      const meta = el('div', { className: 'pl-tour__meta' }, [
        document.createTextNode(`${tour.stops.length} arrêt${tour.stops.length > 1 ? 's' : ''} · ${totals.delivered} livrée${totals.delivered > 1 ? 's' : ''}`),
        totals.failed > 0 ? document.createTextNode(' · ') : null,
        totals.failed > 0 ? el('span', { className: 'pl-tour__fail', text: `${totals.failed} échec${totals.failed > 1 ? 's' : ''}` }) : null,
        document.createTextNode(` · ${formatDistance(totals.plannedDistanceM)}`),
      ]);
      return el('button', {
        type: 'button',
        className: 'pl-tour history-tour-row',
        on: { click: () => openHistoryDetail(tour) },
      }, [
        el('div', { className: `pl-tour__body${index === tours.length - 1 ? ' pl-tour__body--last' : ''}` }, [
          el('div', { className: 'pl-tour__main' }, [
            el('div', { className: 'pl-tour__time', text: `${clock(tour.startedAt)} → ${clock(tour.endedAt)}` }),
            meta,
          ]),
          el('div', { className: 'pl-tour__side' }, [
            el('div', { className: 'pl-tour__duration', text: formatDuration(totals.realS) }),
            deltaText ? el('div', { className: `pl-tour__delta${deltaMin > 0 ? ' is-late' : ' is-early'}`, text: deltaText }) : null,
          ]),
          el('span', { className: 'pl-row__chevron' }, [icon('chevron', 15, { stroke: 2.4 })]),
        ]),
      ]);
    })));
  }

  return content;
}

function detail(state) {
  const tour = recomputeTotals(state.historyDetail);
  const totals = tour.totals;
  const skipped = tour.stops.filter((stop) => stop.status === 'skipped').length;
  const stateText = { done: libelleActivite('fait_singulier', 'Livrée'), failed: 'Échec', skipped: 'Non visité', pending: 'Non traitée' };

  return el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
    createStats([
      { label: 'Temps total', value: formatDuration(totals.realS) },
      { label: 'Conduite', value: formatDuration(totals.drivingS) },
      { label: 'Sur place', value: formatDuration(totals.onSiteS) },
    ]),
    createStats([
      { label: libelleActivite('fait_pluriel', 'Livrées'), value: String(totals.delivered), tone: 'success' },
      { label: 'Échecs', value: String(totals.failed), tone: 'danger' },
      { label: 'Non visités', value: String(skipped) },
    ]),
    el('div', { className: 'pl-endline' }, [
      el('span', {}, [
        document.createTextNode('Prévu '),
        el('b', { text: clock(tour.prediction?.endAtPredicted) }),
        el('span', { className: 'pl-endline__muted', text: ` · Réel ${clock(tour.endedAt)}` }),
      ]),
      el('span', { className: 'pl-endline__muted', text: formatDistance(totals.plannedDistanceM) }),
    ]),
    sectionTitle('Chronologie'),
    el('div', { className: 'pl-group' }, tour.stops.map((stop, index) => {
      const tone = stop.status === 'done' ? 'success' : stop.status === 'failed' ? 'danger' : '';
      const timeFin = stop.doneAt ?? stop.failedAt;
      const timeDebut = stop.arrivedAt;
      const horaires = timeDebut && timeFin
        ? ` · ${clock(timeDebut)} → ${clock(timeFin)}`
        : (timeFin ? ` · ${clock(timeFin)}` : (timeDebut ? ` · ${clock(timeDebut)}` : ''));
      const libelleEtat = `${stateText[stop.status] ?? 'En cours'}${horaires}`;
      const peutOuvrirFiche = Boolean(stop.livraison)
        || (derouleActif() && (stop.status === 'done' || stop.status === 'failed'));
      const row = el('div', {
        className: 'pl-order',
        ...(peutOuvrirFiche ? {
          attrs: { role: 'button', tabindex: '0', style: 'cursor:pointer' },
          on: {
            click: () => void import('../livraison/fiche.js').then((m) =>
              m.ouvrirFicheLivraison({ arretId: stop.id, stop, tour })),
            keydown: (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void import('../livraison/fiche.js').then((m) =>
                  m.ouvrirFicheLivraison({ arretId: stop.id, stop, tour }));
              }
            },
          },
        } : {}),
      }, [
        el('span', { className: `pl-dot pl-dot--sm ${stop.status === 'done' ? 'pl-dot--done' : stop.status === 'failed' ? 'pl-dot--failed' : 'pl-dot--skipped'}`, text: String(stop.order) }),
        el('div', { className: `pl-order__body${index === tour.stops.length - 1 ? ' pl-order__body--last' : ''}` }, [
          el('div', { className: 'pl-order__label', attrs: { title: stop.label } }, stopLabelContent(nomArret(stop).adresse, nomArret(stop).nom)),
          el('span', { className: `pl-live-row__state${tone ? ` pl-live-row__state--${tone}` : ''}`, text: libelleEtat }),
          stop.status === 'failed' && stop.failReason
            ? el('div', { className: 'pl-live-row__state pl-live-row__state--danger', text: stop.failReason })
            : null,
        ]),
      ]);
      return row;
    })),
    boutonLettreVoiture({
      type: 'tournee',
      tourneeId: tour.id ?? null,
      affectationId: tour.affectationId ?? null,
      classe: 'pl-btn pl-btn--secondary',
    }),
    tour.source === 'serveur'
      ? null
      : el('button', {
        type: 'button',
        className: 'pl-btn pl-btn--finish',
        text: 'Supprimer la tournée',
        on: { click: () => void removeHistoryTour(state.historyDetail) },
      }),
  ]);
}


/* ===== V1.3.2 — Calendrier chauffeur : la semaine (maquette « 5 · Calendrier ») ===== */

const JOURS_COURTS = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];
let reordersLocaux = null;

async function chargerReordersLocaux() {
  if (reordersLocaux) return reordersLocaux;
  try {
    const cache = await lireCache('planning_reorders');
    reordersLocaux = cache && typeof cache.byId === 'object' ? cache.byId : {};
  } catch {
    reordersLocaux = {};
  }
  return reordersLocaux;
}

function appliquerReordersCache(affectations) {
  if (!reordersLocaux) return;
  for (const aff of affectations) {
    const ordre = reordersLocaux[String(aff.id)];
    if (!Array.isArray(ordre) || !Array.isArray(aff.places) || aff.places.length === 0) continue;
    const parId = new Map(aff.places.map((p) => [String(p.id), p]));
    const tries = [];
    const vus = new Set();
    for (const id of ordre) {
      const p = parId.get(String(id));
      if (p && !vus.has(String(id))) {
        tries.push(p);
        vus.add(String(id));
      }
    }
    for (const p of aff.places) {
      if (!vus.has(String(p.id))) tries.push(p);
    }
    aff.places = tries;
    aff.ordre_modifie_par_chauffeur = true;
  }
}

/** Ouvre le calendrier directement sur une date et, si possible, sa tournée planifiée. */
export async function ouvrirDateCalendrier(dateIso) {
  const cible = new Date(`${dateIso}T12:00:00`);
  if (Number.isNaN(cible.getTime())) {
    setState({ screen: SCREENS.HISTORY, historyView: 'semaine', historyWeek: 0 });
    return;
  }
  const lundiActuel = lundiDe(new Date());
  const lundiCible = lundiDe(cible);
  const diffSemaines = Math.round((lundiCible.getTime() - lundiActuel.getTime()) / (7 * 86400000));
  const cleLundi = dayKey(lundiCible);
  const precedemmentPret = planningParSemaine.get(cleLundi)?.etat === 'pret' ? planningParSemaine.get(cleLundi) : null;
  if (!precedemmentPret) planningParSemaine.delete(cleLundi);
  setState({
    screen: SCREENS.HISTORY,
    historyView: 'semaine',
    historyWeek: diffSemaines,
    historyDay: dateIso,
    historyDetail: null,
    historyPlanned: null,
    historyPlannedEdit: null,
  });
  try {
    const [data] = await Promise.all([
      apiRequest('planning.mine', { date: cleLundi }),
      chargerReordersLocaux(),
    ]);
    const affectations = Array.isArray(data?.affectations) ? data.affectations : [];
    appliquerReordersCache(affectations);
    const depot = data?.depot ?? null;
    planningParSemaine.set(cleLundi, { etat: 'pret', depot, affectations, erreur: null });
    const aff = affectations.find((a) => a.date === dateIso);
    if (aff && Array.isArray(aff.places) && aff.places.length > 0 && dateIso >= dayKey(new Date())) {
      ouvrirVuePlanifiee(aff, depot ?? getState().depot);
      return;
    }
    if (getState().screen === SCREENS.HISTORY) setState({ historyPlanningRev: Date.now() });
  } catch (error) {
    const motif = formaterErreurApi(error);
    if (precedemmentPret) {
      showIsland({ icon: 'warning', tone: 'error', title: motif, duration: 3500 });
    } else {
      planningParSemaine.set(cleLundi, { etat: 'erreur', depot: null, affectations: [], erreur: motif });
      if (getState().screen === SCREENS.HISTORY) setState({ historyPlanningRev: Date.now() });
    }
  }
}

function construirePreviewPlanifiee(aff, depot, stops) {
  const couleur = couleurTournee({ id: aff.tourtype_id, nom: aff.tournee_nom, couleur: aff.tournee_couleur });
  return {
    depot: depot ?? null,
    tourColor: couleur,
    retourDepot: getState().settings?.returnToDepot !== false,
    stops: stops.map((s, idx) => ({
      ...s,
      lng: Number(s.lng ?? s.lon),
      order: idx + 1,
      color: couleur,
    })),
  };
}

function ouvrirVuePlanifiee(aff, depot) {
  const places = Array.isArray(aff.places) ? aff.places : [];
  updateQuietly({ mapPreview: construirePreviewPlanifiee(aff, depot, places) });
  openPlannedDetail(aff, depot);
}
const planningParSemaine = new Map(); // lundi « AAAA-MM-JJ » → { etat, affectations }

function lundiDe(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const ecart = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - ecart);
  return d;
}

function ajouterJours(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

/** Numéro de semaine ISO 8601. */
function numeroSemaine(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const jour = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - jour);
  const debut = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - debut) / 86400000 + 1) / 7);
}

/** Affectations publiées du chauffeur connecté pour la semaine (compte chauffeur seulement). */
function planningSemaine(lundi) {
  const utilisateur = getUtilisateur();
  if (utilisateur?.role !== 'chauffeur') return null;
  const cle = dayKey(lundi);
  const connu = planningParSemaine.get(cle);
  if (connu) return connu;
  const entree = { etat: 'chargement', depot: null, affectations: [], erreur: null };
  planningParSemaine.set(cle, entree);
  void Promise.all([
    apiRequest('planning.mine', { date: cle }),
    chargerReordersLocaux(),
  ])
    .then(([data]) => {
      const liste = Array.isArray(data?.affectations) ? data.affectations : [];
      appliquerReordersCache(liste);
      entree.affectations = liste;
      entree.depot = data?.depot ?? null;
      entree.etat = 'pret';
      entree.erreur = null;
    })
    .catch((error) => {
      entree.etat = 'erreur';
      entree.erreur = formaterErreurApi(error);
    })
    .finally(() => {
      if (getState().screen === SCREENS.HISTORY) setState({ historyPlanningRev: Date.now() });
    });
  return entree;
}

function ecartTexte(tour) {
  const prevu = tour.prediction?.endAtPredicted ?? null;
  if (!prevu || !tour.endedAt) return null;
  const minutes = Math.round((Date.parse(tour.endedAt) - Date.parse(prevu)) / 60000);
  if (Math.abs(minutes) <= 2) return { texte: 'À l’heure', classe: 'is-ontime', prevu, aLHeure: true };
  return {
    texte: `${minutes > 0 ? '+' : '−'}${Math.abs(minutes)} min`,
    classe: minutes > 0 ? 'is-late' : 'is-early',
    prevu,
    aLHeure: minutes <= 5,
  };
}

function ouvrirTourneeDuJour() {
  const s = getState();
  if (s.liveTour && ['in_progress', 'paused'].includes(s.liveTour.status)) setState({ screen: SCREENS.LIVE });
  else if (s.tour) setState({ screen: SCREENS.TOUR });
  else setState({ screen: SCREENS.HOME });
}

function ligneJour({ couleur, titre, sous, droite = null, droiteSous = null, aujourdhui = false, repos = false, onClick = null, bouton = null }) {
  const contenu = [
    el('span', { className: `ch-cal-row__dot${repos ? ' is-empty' : ''}`, style: couleur && !repos ? { background: couleur } : {}, attrs: { 'aria-hidden': 'true' } }),
    el('span', { className: 'ch-cal-row__txt' }, [
      el('strong', { text: titre }),
      sous ? el('span', { text: sous }) : null,
    ]),
    bouton ?? (droite || droiteSous ? el('span', { className: 'ch-cal-row__side' }, [
      droite ? el('span', { className: `ch-cal-row__delta ${droite.classe ?? ''}`, text: droite.texte }) : null,
      droiteSous ? el('span', { className: 'ch-cal-row__prevu', text: droiteSous }) : null,
    ]) : null),
  ];
  const classe = `ch-cal-row${aujourdhui ? ' is-today' : ''}${repos ? ' is-rest' : ''}`;
  return onClick
    ? el('button', { type: 'button', className: classe, on: { click: onClick } }, contenu)
    : el('div', { className: classe }, contenu);
}

function semaine(state) {
  const maintenant = new Date();
  const lundi = ajouterJours(lundiDe(maintenant), 7 * (Number(state.historyWeek) || 0));
  const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(lundi, i));
  const cleAujourdhui = dayKey(maintenant);
  const planning = planningSemaine(lundi);
  const compte = getUtilisateur() !== null;
  const affectationsDu = (cle) => (planning?.affectations ?? []).filter((a) => a.date === cle);
  const toursDu = (cle) => state.historyTours
    .filter((tour) => dayKey(tour.startedAt ?? tour.createdAt) === cle)
    .sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  // Le dimanche n'apparaît que s'il porte une tournée.
  // Lundi au dimanche (7 jours).
  const visibles = jours;
  const choisi = state.historyDay && visibles.some((j) => dayKey(j) === state.historyDay) ? state.historyDay : cleAujourdhui;

  // Bande des jours.
  const bande = el('div', { className: 'ch-cal-band', attrs: { role: 'group', 'aria-label': 'Jours de la semaine' } }, visibles.map((jour) => {
    const cle = dayKey(jour);
    const tours = toursDu(cle);
    const affs = affectationsDu(cle);
    const nom = tours[0]?.tourTypeName ?? affs[0]?.tournee_nom ?? null;
    const aUneTournee = tours.length > 0 || affs.length > 0 || (cle === cleAujourdhui && (state.tour || state.liveTour));
    const idx = (jour.getDay() + 6) % 7;
    return el('button', {
      type: 'button',
      className: `ch-cal-day${cle === cleAujourdhui ? ' is-today' : ''}${cle === choisi ? ' is-selected' : ''}`,
      attrs: { 'aria-pressed': String(cle === choisi), 'aria-label': jour.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) },
      on: { click: () => selectHistoryDay(cle) },
    }, [
      el('span', { className: 'ch-cal-day__nom', text: JOURS_COURTS[idx] }),
      el('span', { className: 'ch-cal-day__num', text: String(jour.getDate()) }),
      el('i', { className: 'ch-cal-day__dot', style: aUneTournee ? { background: couleurTournee(nom ?? 'Tournée 1') } : {}, attrs: { 'aria-hidden': 'true' } }),
    ]);
  }));

  // Chiffres de la semaine.
  const toursSemaine = jours.flatMap((jour) => toursDu(dayKey(jour)));
  const livrees = toursSemaine.reduce((somme, tour) => somme + (recomputeTotals(tour).totals.delivered || 0), 0);
  const avecPrevision = toursSemaine.map(ecartTexte).filter(Boolean);
  const aLHeure = avecPrevision.filter((e) => e.aLHeure).length;
  const chiffres = createStats([
    { label: 'Tournées', value: String(toursSemaine.length) },
    { label: libelleActivite('fait_pluriel', 'Livrées'), value: String(livrees) },
    { label: 'À l’heure', value: avecPrevision.length ? `${aLHeure} sur ${avecPrevision.length}` : '—' },
  ]);

  // Une ligne par jour.
  const lignes = [];
  for (const jour of visibles) {
    const cle = dayKey(jour);
    const idx = (jour.getDay() + 6) % 7;
    const libelle = cle === cleAujourdhui ? 'Aujourd’hui' : `${JOURS_COURTS[idx]} ${jour.getDate()}`;
    const tours = toursDu(cle);
    const affs = affectationsDu(cle);
    const passe = cle < cleAujourdhui;
    if (tours.length > 0) {
      for (const tour of tours) {
        const totals = recomputeTotals(tour).totals;
        const ecart = ecartTexte(tour);
        const nom = tour.tourTypeName ?? 'Tournée';
        lignes.push(ligneJour({
          couleur: couleurTournee(nom),
          titre: `${libelle} · ${nom}`,
          sous: `${clock(tour.startedAt)} → ${clock(tour.endedAt)} · ${totals.delivered} livrée${totals.delivered > 1 ? 's' : ''}${totals.failed > 0 ? ` · ${totals.failed} échec${totals.failed > 1 ? 's' : ''}` : ''}`,
          droite: ecart,
          droiteSous: ecart ? `prévu ${clock(ecart.prevu)}` : null,
          onClick: () => openHistoryDetail(tour),
        }));
      }
      continue;
    }
    if (cle === cleAujourdhui) {
      const s = state;
      const enCours = s.liveTour && ['in_progress', 'paused'].includes(s.liveTour.status);
      const nom = s.liveTour?.tourTypeName ?? s.loadedTourType?.name ?? affs[0]?.tournee_nom ?? null;
      let sous = null;
      if (enCours) {
        const fait = s.liveTour.stops.filter((x) => ['done', 'failed', 'skipped'].includes(x.status)).length;
        sous = `En cours · ${fait}/${s.liveTour.stops.length}`;
      } else if (s.tour) {
        const fin = s.tour.endAtPredicted ?? s.tour.prediction?.endAtPredicted ?? null;
        sous = `${s.tour.order.length} point${s.tour.order.length > 1 ? 's' : ''} · départ ${clock(s.departAt)}${fin ? ` → ~${clock(fin)}` : ''}`;
      } else if (affs[0]) {
        sous = `${affs[0].points} point${affs[0].points > 1 ? 's' : ''}${affs[0].depart_prevu ? ` · départ ${affs[0].depart_prevu}` : ''}`;
      }
      if (sous) {
        lignes.push(ligneJour({
          couleur: couleurTournee(nom ?? 'Tournée 1'),
          titre: `${libelle} · ${nom ?? 'Tournée du jour'}`,
          sous,
          aujourdhui: true,
          bouton: el('button', { type: 'button', className: 'ch-cal-open', text: 'Ouvrir', on: { click: ouvrirTourneeDuJour } }),
        }));
        continue;
      }
    }
    if (affs.length > 0 && !passe) {
      for (const aff of affs) {
        const cliquable = Array.isArray(aff.places) && aff.places.length > 0;
        lignes.push(ligneJour({
          couleur: couleurTournee({ id: aff.tourtype_id, nom: aff.tournee_nom, couleur: aff.tournee_couleur }),
          titre: `${libelle} · ${aff.tournee_nom}`,
          sous: `${aff.points} point${aff.points > 1 ? 's' : ''}${aff.depart_prevu ? ` · départ ${aff.depart_prevu}` : ''}${aff.ordre_modifie_par_chauffeur ? ' · ordre modifié' : ''}`,
          // V1.3.x : statut réel (une tournée terminée n'est plus « Prévue »).
          droite: aff.statut === 'terminee'
            ? { texte: 'Terminée', classe: 'is-done' }
            : aff.statut === 'en_cours'
              ? { texte: 'En cours', classe: 'is-planned' }
              : { texte: 'Prévue', classe: 'is-planned' },
          aujourdhui: cle === cleAujourdhui,
          onClick: cliquable ? () => ouvrirVuePlanifiee(aff, planning?.depot ?? state.depot) : null,
        }));
      }
      continue;
    }
    lignes.push(ligneJour({
      titre: `${libelle} · ${compte || passe ? 'Repos' : 'Aucune tournée'}`,
      repos: true,
      aujourdhui: cle === cleAujourdhui,
    }));
  }

  // Le jour choisi est mis en avant dans la liste.
  const indexChoisi = visibles.findIndex((j) => dayKey(j) === choisi);
  const contenu = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush ch-cal' }, [
    el('div', { className: 'ch-cal-card' }, [bande]),
    chiffres,
    sectionTitle(Number(state.historyWeek) === 0 ? 'Cette semaine' : `Semaine ${numeroSemaine(lundi)}`),
    el('div', { className: 'pl-group ch-cal-list' }, lignes),
    sectionTitle('Historique'),
    el('div', { className: 'pl-group' }, [
      el('button', {
        type: 'button',
        className: 'pl-row ch-cal-all',
        on: { click: () => setState({ screen: SCREENS.HISTORIQUE_CHAUFFEUR, historyDetail: null, historyReturnScreen: null }) },
      }, [
        el('span', { className: 'ch-cal-all__t', text: 'Toutes mes tournées' }),
        el('span', { className: 'ch-cal-all__m', text: monthLabel(maintenant.getFullYear(), maintenant.getMonth()) }),
        el('span', { className: 'pl-row__chevron' }, [icon('chevron', 15, { stroke: 2.4 })]),
      ]),
    ]),
  ]);
  if (planning?.etat === 'erreur') {
    const cle = dayKey(lundi);
    const note = el('p', { className: 'pl-set-note' }, [
      el('span', { text: `${planning.erreur || 'Erreur serveur, réessayez'} · ` }),
      el('button', {
        type: 'button',
        className: 'pl-link',
        text: 'Réessayer',
        on: {
          click: () => {
            planningParSemaine.delete(cle);
            setState({ historyPlanningRev: Date.now() });
          },
        },
      }),
    ]);
    contenu.insertBefore(note, contenu.children[2]);
  }
  void indexChoisi;
  return { contenu, lundi };
}

/** Navigation de semaine « ‹ Sem. 49 › » pour la barre de titre. */
function navigationSemaine(state, lundi) {
  const decaler = (n) => setState({ historyWeek: (Number(state.historyWeek) || 0) + n, historyDay: null });
  return el('span', { className: 'ch-cal-nav' }, [
    el('button', { type: 'button', className: 'ch-cal-nav__b', attrs: { 'aria-label': 'Semaine précédente' }, on: { click: () => decaler(-1) } }, [icon('chevronLeft', 16, { stroke: 2.6 })]),
    el('span', { className: 'ch-cal-nav__t', text: `Sem. ${numeroSemaine(lundi)}` }),
    el('button', { type: 'button', className: 'ch-cal-nav__b', attrs: { 'aria-label': 'Semaine suivante' }, on: { click: () => decaler(1) } }, [icon('chevron', 16, { stroke: 2.6 })]),
  ]);
}

function boutonRetour(libelle, onClick) {
  return el('button', { type: 'button', className: 'ch-cal-back', attrs: { 'aria-label': libelle }, on: { click: onClick } }, [
    icon('chevronLeft', 16, { stroke: 2.6 }),
    el('span', { text: libelle }),
  ]);
}

function formatDateCourte(dateIso) {
  const date = new Date(`${dateIso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return String(dateIso ?? '');
  const txt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(date);
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

function plannedStopsFromAff(aff) {
  return (Array.isArray(aff?.places) ? aff.places : []).map((p) => ({
    id: String(p.id),
    label: p.adresse || p.label || p.nom || 'Point',
    nom: p.nom || '',
    name: p.nom || p.label || '',
    lat: Number(p.lat),
    lng: Number(p.lng ?? p.lon),
    window: (p.creneau_debut || p.creneau_fin) ? { start: p.creneau_debut || null, end: p.creneau_fin || null } : null,
    duree_apprise_min: p.duree_apprise_min ?? null,
    type: p.type ?? null,
    enseigne: p.enseigne ?? null,
  }));
}

function evaluerPlanifiee(aff, depot, stops, order) {
  const departStr = aff.depart_prevu || getState().settings?.departTime || '05:00';
  const departAt = `${aff.date}T${departStr.slice(0, 5)}:00`;
  const serviceById = {};
  for (const s of stops) {
    const min = Number(s.duree_apprise_min);
    serviceById[s.id] = Number.isFinite(min) && min > 0 ? min * 60 : (s.type === 'boutique' ? 600 : 1200);
  }
  const pseudoTour = {
    order: stops.map((s) => s.id),
    serviceById,
    drivingS: 0,
    total_distance_m: 0,
    serviceS: Object.values(serviceById).reduce((a, b) => a + b, 0),
  };
  return {
    departStr: departStr.slice(0, 5),
    eval: evaluateOrder(pseudoTour, order, { depot, stops, departAt }),
  };
}

function majPreviewPlanifiee(aff, depot, stops, order) {
  const byId = new Map(stops.map((s) => [s.id, s]));
  const ordered = order.map((id) => byId.get(id)).filter(Boolean);
  updateQuietly({ mapPreview: construirePreviewPlanifiee(aff, depot, ordered) });
}

async function sauvegarderOrdrePlanifiee(aff, depot, stops, order) {
  const byId = new Map(stops.map((s) => [s.id, s]));
  const originalPlaces = new Map((aff.places ?? []).map((p) => [String(p.id), p]));
  aff.places = order.map((id) => originalPlaces.get(String(id))).filter(Boolean);
  aff.ordre_modifie_par_chauffeur = true;
  if (reordersLocaux) reordersLocaux[String(aff.id)] = [...order];
  const res = await enregistrerOrdreAffectation(String(aff.id), order.map(String), { afficherCapsule: true });
  if (!res.ok) return;
  const orderedStops = order.map((id) => byId.get(id)).filter(Boolean);
  setState({
    historyPlanned: { affectation: aff, depot },
    historyPlannedEdit: null,
    mapPreview: construirePreviewPlanifiee(aff, depot, orderedStops),
  });
  if (res.queued) {
    showIsland({
      icon: 'check',
      tone: 'success',
      title: 'Ordre enregistré hors ligne',
      detail: 'Sera synchronisé dès le retour du réseau',
      duration: 2200,
    });
  }
}

function renderPlannedView(root, state) {
  const { affectation: aff, depot: depotRaw } = state.historyPlanned;
  const depot = depotRaw ?? state.depot;
  const stops = plannedStopsFromAff(aff);
  const byId = new Map(stops.map((s) => [s.id, s]));
  const edit = state.historyPlannedEdit?.affId === aff.id ? state.historyPlannedEdit : null;
  const order = edit ? edit.order : stops.map((s) => s.id);
  const { departStr, eval: evaluation } = evaluerPlanifiee(aff, depot, stops, order);
  majPreviewPlanifiee(aff, depot, stops, order);

  const header = sheetHeader({
    title: edit ? 'Réorganiser' : aff.tournee_nom,
    subtitle: formatDateCourte(aff.date),
    info: edit ? null : boutonRetour('Calendrier', closeHistoryDetail),
    onClose: edit ? () => setState({ historyPlannedEdit: null }) : closeHistoryDetail,
  });

  const stats = createStats([
    { label: 'Départ', value: departStr },
    { label: 'Distance', value: formatDistance(evaluation.distanceM) },
    { label: 'Fin prévue', value: evaluation.endAt ? `~${clockLabel(evaluation.endAt)}` : '—' },
  ]);

  const rows = [];
  rows.push(el('div', { className: 'pl-order pl-order--locked' }, [
    el('span', { className: 'pl-dot pl-dot--sm ch-depot-tile', text: 'D' }),
    el('div', { className: 'pl-order__body' }, [
      el('div', { className: 'pl-order__main' }, [
        el('div', { className: 'pl-order__label', text: depot?.label || 'Départ du dépôt' }),
      ]),
      el('span', { className: 'pl-order__eta', text: departStr }),
    ]),
  ]));

  order.forEach((id, index) => {
    const stop = byId.get(id);
    if (!stop) return;
    const winTxt = stop.window ? windowLabel(stop.window) : '';
    const etaIso = evaluation.eta[id];
    const { nom, adresse } = nomArret(stop);
    const rowChildren = [
      el('span', { className: 'pl-dot pl-dot--stop pl-dot--sm', text: String(index + 1) }),
      el('div', { className: 'pl-order__body' }, [
        el('div', { className: 'pl-order__main' }, [
          el('div', { className: 'pl-order__label' }, stopLabelContent(adresse, nom)),
          winTxt ? el('div', { className: 'pl-order__sub', text: winTxt }) : null,
        ]),
        el('span', { className: 'pl-order__eta', text: etaIso ? `~${clockLabel(etaIso)}` : '—' }),
      ]),
    ];
    if (edit) rowChildren.push(gripButton(nom, index, order.length));
    rows.push(el('div', {
      className: `pl-order${edit ? ' pl-order--editable' : ''}`,
      dataset: { stopId: id, index: String(index) },
    }, rowChildren));
  });

  rows.push(el('div', { className: 'pl-order pl-order--locked' }, [
    el('span', { className: 'pl-dot pl-dot--sm ch-depot-tile', text: 'D' }),
    el('div', { className: 'pl-order__body pl-order__body--last' }, [
      el('div', { className: 'pl-order__main' }, [
        el('div', { className: 'pl-order__label', text: 'Retour au dépôt' }),
      ]),
      el('span', { className: 'pl-order__eta', text: evaluation.endAt ? `~${clockLabel(evaluation.endAt)}` : '—' }),
    ]),
  ]));

  const list = el('div', { className: `pl-group${edit ? ' pl-group--editing' : ''}` }, rows);
  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
    stats,
    sectionTitle(edit ? 'Votre ordre' : `${stops.length} arrêt${stops.length > 1 ? 's' : ''}`, edit ? 'Départ et retour fixes' : formatDateCourte(aff.date)),
    list,
  ]);

  const footerBtns = [];
  if (edit) {
    const unchanged = sameOrder(order, edit.initial);
    footerBtns.push(secondaryButton('Annuler', {
      onClick: () => {
        majPreviewPlanifiee(aff, depot, stops, edit.initial);
        setState({ historyPlannedEdit: null });
      },
    }));
    footerBtns.push(primaryButton('Enregistrer l’ordre', {
      disabled: unchanged,
      onClick: () => void sauvegarderOrdrePlanifiee(aff, depot, stops, order),
    }));
  } else if (aff.statut === 'prevue' && stops.length > 1) {
    footerBtns.push(primaryButton('⇅ Réorganiser', {
      onClick: () => {
        const init = stops.map((s) => s.id);
        setState({ historyPlannedEdit: { affId: aff.id, initial: [...init], order: [...init] } });
      },
    }));
  }

  const parts = [header, content];
  if (footerBtns.length > 0) {
    parts.push(el('div', { className: `sheet-footer pl-footer${footerBtns.length > 1 ? ' pl-footer--split' : ''}` }, footerBtns));
  } else {
    parts.push(el('div', { className: 'pl-safe' }));
  }

  const sheet = el('section', {
    className: `sheet history-sheet pl-sheet ch-cal-planned${edit ? ' is-editing' : ''}`,
    attrs: { 'aria-label': `Tournée ${aff.tournee_nom}` },
  }, parts);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
  if (edit) {
    attachDrag(list, content, {
      getOrder: () => getState().historyPlannedEdit?.order ?? [],
      apply: (nextOrder) => {
        const cur = getState().historyPlannedEdit;
        if (!cur || sameOrder(nextOrder, cur.order)) return;
        const orderedStops = nextOrder.map((id) => byId.get(id)).filter(Boolean);
        setState({
          historyPlannedEdit: { ...cur, order: nextOrder },
          mapPreview: construirePreviewPlanifiee(aff, depot, orderedStops),
        });
      },
    });
  }
}

/** Écran d'historique (maquette D4) : calendrier, liste du jour puis détail. */
export function renderHistory(root, state) {
  clear(root);

  if (state.historyPlanned) {
    renderPlannedView(root, state);
    return;
  }

  const isDetail = Boolean(state.historyDetail);
  const detailTour = state.historyDetail;
  const retourVersHistorique = isDetail && state.historyReturnScreen === SCREENS.HISTORIQUE_CHAUFFEUR;
  const fermerDetail = () => {
    if (retourVersHistorique) {
      setState({
        screen: SCREENS.HISTORIQUE_CHAUFFEUR,
        historyDetail: null,
        historyReturnScreen: null,
        mapPreview: null,
        highlightedStopId: null,
      });
      return;
    }
    closeHistoryDetail();
  };
  // V1.3.2 : « Calendrier » — semaine par défaut, mois via « Toutes mes tournées », puis détail.
  const vueSemaine = !isDetail && (state.historyView ?? 'semaine') === 'semaine' && !state.historyError;
  const calSemaine = vueSemaine ? semaine(state) : null;
  const info = isDetail
    ? boutonRetour(retourVersHistorique ? 'Historique' : 'Retour', fermerDetail)
    : vueSemaine
      ? navigationSemaine(state, calSemaine.lundi)
      : boutonRetour('Semaine', () => setState({ historyView: 'semaine', historyDay: null }));
  const header = sheetHeader({
    title: isDetail ? `${clock(detailTour.startedAt)} → ${clock(detailTour.endedAt)}` : 'Calendrier',
    subtitle: isDetail ? tourDay(detailTour) : '',
    info,
    onClose: isDetail ? fermerDetail : () => setState({ screen: SCREENS.HOME }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', isDetail ? (retourVersHistorique ? 'Retour à l’historique' : 'Retour au calendrier') : 'Fermer le calendrier');

  let content;
  if (state.historyError) {
    content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
      el('div', { className: 'notice notice--warning' }, [icon('warning', 16), el('span', { text: state.historyError })]),
      el('button', { type: 'button', className: 'pl-btn pl-btn--secondary', text: 'Réessayer', on: { click: () => void refreshHistory() } }),
    ]);
  } else if (isDetail) {
    content = detail(state);
  } else if (vueSemaine) {
    content = calSemaine.contenu;
  } else if (state.historyLoading) {
    content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
      el('p', { className: 'home-sheet__intro', text: 'Chargement de l’historique…' }),
    ]);
  } else {
    content = calendar(state);
    if (state.historyTours.length === 0) {
      content.append(el('p', { className: 'pl-set-note pl-set-note--center pl-history-empty', text: 'Les tournées terminées apparaîtront ici.' }));
    }
  }

  const sheet = el('section', {
    className: 'sheet history-sheet pl-sheet',
    attrs: { 'aria-label': isDetail ? 'Détail d’une tournée archivée' : 'Historique des tournées' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
