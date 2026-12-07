// V1.3.x — Lot E : page « Historique » dédiée pour le chauffeur.
import { clear, el, icon } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { estEnLigne } from '../connectivite.js';
import { couleurTournee } from '../bureau-format.js';
import { formatDistance, formatDuration } from '../ui/format.js';
import { listTours } from '../history-store.js';
import { SCREENS, getState, setState } from '../state.js';
import { sheetHeader } from '../ui/clarte.js';

const PERIODES = [
  ['semaine', 'Cette semaine'],
  ['mois', 'Ce mois'],
  ['mois_dernier', 'Mois dernier'],
  ['tout', 'Tout'],
];

const LIMITE_TOUT = 200;
const SVG_NS = 'http://www.w3.org/2000/svg';

const etat = {
  periode: 'mois',
  tours: [],
  chargement: false,
  erreur: null,
  horsLigne: false,
  chargeeUneFois: false,
  cleChargee: '',
  generation: 0,
};

function iconeHorloge() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '32');
  svg.setAttribute('height', '32');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', '12');
  c.setAttribute('cy', '12');
  c.setAttribute('r', '9');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M12 7v5l3.2 2');
  svg.append(c, p);
  return svg;
}

function heureCourt(iso) {
  if (!iso) return '—';
  const ts = Date.parse(String(iso).replace(' ', 'T'));
  if (!Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function dateCleTournee(tour) {
  if (typeof tour?.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(tour.date)) {
    return tour.date.slice(0, 10);
  }
  const iso = tour?.startedAt ?? tour?.depart_reel ?? tour?.endedAt ?? tour?.fin_reelle ?? tour?.createdAt;
  if (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso)) {
    return iso.slice(0, 10);
  }
  return '';
}

function libelleJourMajuscules(dateIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return '';
  const d = new Date(`${dateIso}T12:00:00`);
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();
}

function dureeTourneeSecondes(tour) {
  const debut = Date.parse(String(tour?.depart_reel ?? tour?.startedAt ?? '').replace(' ', 'T'));
  const fin = Date.parse(String(tour?.fin_reelle ?? tour?.endedAt ?? '').replace(' ', 'T'));
  if (Number.isFinite(debut) && Number.isFinite(fin) && fin >= debut) {
    return Math.round((fin - debut) / 1000);
  }
  const conduite = Number(tour?.conduite_s);
  const surPlace = Number(tour?.sur_place_s);
  if (Number.isFinite(conduite) || Number.isFinite(surPlace)) {
    return Math.max(0, (Number.isFinite(conduite) ? conduite : 0) + (Number.isFinite(surPlace) ? surPlace : 0));
  }
  if (Number.isFinite(Number(tour?.totals?.realS))) {
    return Math.max(0, Number(tour.totals.realS));
  }
  return 0;
}

function distanceTourneeMetres(tour) {
  if (Number.isFinite(Number(tour?.distance_m))) return Math.max(0, Number(tour.distance_m));
  if (Number.isFinite(Number(tour?.totals?.plannedDistanceM))) return Math.max(0, Number(tour.totals.plannedDistanceM));
  return 0;
}

/** Construit le payload d'appel à `history.list` selon la période choisie. */
export function construireRequeteHistorique(periode = 'mois') {
  if (periode === 'semaine' || periode === 'mois' || periode === 'mois_dernier') {
    return { periode, limite: LIMITE_TOUT };
  }
  return { limite: LIMITE_TOUT };
}

/** Calcule les 4 indicateurs du résumé sur une liste de tournées. */
export function calculerResumeHistorique(tours) {
  const liste = Array.isArray(tours) ? tours : [];
  let distanceM = 0;
  let dureeS = 0;
  let livrees = 0;
  let echecs = 0;

  for (const tour of liste) {
    distanceM += distanceTourneeMetres(tour);
    dureeS += dureeTourneeSecondes(tour);
    const stops = Array.isArray(tour?.stops) ? tour.stops : [];
    for (const s of stops) {
      if (s?.status === 'done') livrees += 1;
      else if (s?.status === 'failed') echecs += 1;
    }
  }

  const traitees = livrees + echecs;
  const tauxReussite = traitees > 0 ? Math.round((livrees * 100) / traitees) : null;

  return {
    tournees: liste.length,
    distanceM,
    dureeS,
    livrees,
    echecs,
    tauxReussite,
  };
}

/** Convertit une tournée issue du serveur (ou locale) vers le format attendu par le détail `screens/history.js`. */
export function convertirTourneePourDetail(tour) {
  const normaliserIso = (v) => (typeof v === 'string' && v.includes(' ') && !v.includes('T') ? v.replace(' ', 'T') : v);
  const stops = (Array.isArray(tour?.stops) ? tour.stops : []).map((s, idx) => ({
    ...s,
    order: s?.order ?? idx + 1,
    arrivedAt: normaliserIso(s?.arrivedAt ?? null),
    doneAt: normaliserIso(s?.doneAt ?? null),
    failedAt: normaliserIso(s?.failedAt ?? (s?.status === 'failed' ? s?.doneAt : null)),
  }));

  return {
    ...tour,
    id: String(tour?.id ?? ''),
    status: 'completed',
    source: tour?.source ?? (tour?.depart_reel !== undefined ? 'serveur' : 'local'),
    startedAt: normaliserIso(tour?.startedAt ?? tour?.depart_reel ?? null),
    endedAt: normaliserIso(tour?.endedAt ?? tour?.fin_reelle ?? null),
    tourTypeName: tour?.tourTypeName ?? tour?.tournee_type_nom ?? 'Tournée',
    totals: {
      ...(tour?.totals ?? {}),
      plannedDistanceM: distanceTourneeMetres(tour),
    },
    pauses: tour?.pauses ?? { totalS: Number(tour?.pauses_s ?? 0) },
    stops,
  };
}

function bornesPeriode(periode, reference = new Date()) {
  if (periode === 'tout') return null;
  const ref = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate(), 12, 0, 0);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  if (periode === 'semaine') {
    const jourSem = (ref.getDay() + 6) % 7;
    const lundi = new Date(ref);
    lundi.setDate(ref.getDate() - jourSem);
    const dim = new Date(lundi);
    dim.setDate(lundi.getDate() + 6);
    return [iso(lundi), iso(dim)];
  }
  if (periode === 'mois') {
    const deb = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const fin = new Date(ref.getFullYear(), ref.getMonth() + 1, 0);
    return [iso(deb), iso(fin)];
  }
  if (periode === 'mois_dernier') {
    const deb = new Date(ref.getFullYear(), ref.getMonth() - 1, 1);
    const fin = new Date(ref.getFullYear(), ref.getMonth(), 0);
    return [iso(deb), iso(fin)];
  }
  return null;
}

function filtrerLocalParPeriode(tours, periode) {
  const bornes = bornesPeriode(periode);
  const tries = [...(Array.isArray(tours) ? tours : [])].sort((a, b) => {
    const ka = dateCleTournee(a) || String(a?.startedAt ?? '');
    const kb = dateCleTournee(b) || String(b?.startedAt ?? '');
    return kb.localeCompare(ka);
  });
  if (!bornes) return tries.slice(0, LIMITE_TOUT);
  const [depuis, jusquA] = bornes;
  return tries.filter((t) => {
    const cle = dateCleTournee(t);
    return cle !== '' && cle >= depuis && cle <= jusquA;
  });
}

let rootCourant = null;
function rafraichir() {
  if (rootCourant && getState().screen === SCREENS.HISTORIQUE_CHAUFFEUR) {
    renderHistoriqueChauffeur(rootCourant, getState());
  }
}

export async function chargerHistoriqueChauffeur(periode = etat.periode, { forcer = false } = {}) {
  if (!forcer && etat.chargement && etat.cleChargee === periode) return;
  const gen = ++etat.generation;
  etat.periode = periode;
  etat.cleChargee = periode;
  etat.chargement = true;
  etat.erreur = null;
  rafraichir();

  if (!estEnLigne()) {
    try {
      const locales = await listTours();
      if (gen !== etat.generation) return;
      etat.tours = filtrerLocalParPeriode(locales, periode);
      etat.horsLigne = true;
      etat.chargeeUneFois = true;
    } catch {
      if (gen !== etat.generation) return;
      etat.tours = [];
      etat.horsLigne = true;
      etat.erreur = 'Historique indisponible hors ligne.';
    } finally {
      if (gen === etat.generation) {
        etat.chargement = false;
        rafraichir();
      }
    }
    return;
  }

  try {
    const payload = construireRequeteHistorique(periode);
    const data = await apiRequest('history.list', payload);
    if (gen !== etat.generation) return;
    etat.tours = Array.isArray(data?.tours) ? data.tours : [];
    etat.horsLigne = false;
    etat.chargeeUneFois = true;
  } catch {
    // Repli sur l'historique local conservé sur le téléphone.
    try {
      const locales = await listTours();
      if (gen !== etat.generation) return;
      etat.tours = filtrerLocalParPeriode(locales, periode);
      etat.horsLigne = true;
      etat.chargeeUneFois = true;
    } catch {
      if (gen !== etat.generation) return;
      etat.tours = [];
      etat.erreur = 'Impossible de charger l’historique.';
    }
  } finally {
    if (gen === etat.generation) {
      etat.chargement = false;
      rafraichir();
    }
  }
}

export function ouvrirDetailTourneeHistorique(tour) {
  const detail = convertirTourneePourDetail(tour);
  setState({
    screen: SCREENS.HISTORY,
    historyDetail: detail,
    historyPlanned: null,
    historyPlannedEdit: null,
    highlightedStopId: null,
    historyReturnScreen: SCREENS.HISTORIQUE_CHAUFFEUR,
    fitToken: getState().fitToken + 1,
  });
}

function construireResume(tours) {
  const r = calculerResumeHistorique(tours);
  const kmTexte = r.distanceM >= 1000
    ? `${Math.round(r.distanceM / 1000)} km`
    : r.distanceM > 0 ? formatDistance(r.distanceM) : '0 km';
  const tempsTexte = r.dureeS > 0 ? formatDuration(r.dureeS) : '0 min';
  const tauxTexte = r.tauxReussite !== null ? `${r.tauxReussite} %` : '—';

  const item = (val, lbl) => el('div', { className: 'ch-hist-stat' }, [
    el('span', { className: 'ch-hist-stat__val num', text: val }),
    el('span', { className: 'ch-hist-stat__lbl', text: lbl }),
  ]);

  return el('div', { className: 'gc ch-hist-resume' }, [
    item(String(r.tournees), 'Tournées'),
    item(kmTexte, 'Kilomètres'),
    item(tempsTexte, 'Temps total'),
    item(tauxTexte, 'Livraisons réussies'),
  ]);
}

function construireListeParJour(tours) {
  const groupes = new Map();
  for (const tour of tours) {
    const cle = dateCleTournee(tour) || 'autre';
    const arr = groupes.get(cle) ?? [];
    arr.push(tour);
    groupes.set(cle, arr);
  }

  const noeuds = [];
  for (const [dateIso, items] of groupes.entries()) {
    const titre = dateIso !== 'autre' ? libelleJourMajuscules(dateIso) : 'AUTRE';
    noeuds.push(el('p', { className: 'cap ch-hist-day-title', text: titre }));

    const carte = el('div', { className: 'gc ch-hist-day-card' });
    for (const tour of items) {
      const nom = tour.tourTypeName || tour.tournee_type_nom || 'Tournée';
      const couleur = couleurTournee(nom);
      const debut = heureCourt(tour.startedAt ?? tour.depart_reel);
      const fin = heureCourt(tour.endedAt ?? tour.fin_reelle);
      const nbArrets = Array.isArray(tour.stops) ? tour.stops.length : 0;
      const distM = distanceTourneeMetres(tour);
      const distTxt = distM >= 1000 ? `${Math.round(distM / 1000)} km` : formatDistance(distM);
      const sous = `${debut} → ${fin} · ${nbArrets} arrêt${nbArrets > 1 ? 's' : ''} · ${distTxt}`;
      const nbEchecs = (Array.isArray(tour.stops) ? tour.stops : []).filter((s) => s?.status === 'failed').length;

      carte.append(el('button', {
        type: 'button',
        className: 'row ch-hist-row',
        on: { click: () => ouvrirDetailTourneeHistorique(tour) },
      }, [
        el('i', { className: 'ch-hist-row__dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
        el('div', { className: 'ch-hist-row__body' }, [
          el('div', { className: 'ch-hist-row__nom ell', text: nom }),
          el('div', { className: 'ch-hist-row__sub num ell', text: sous }),
        ]),
        nbEchecs > 0
          ? el('span', { className: 'ch-hist-row__fail num', text: `${nbEchecs} échec${nbEchecs > 1 ? 's' : ''}` })
          : null,
        el('span', { className: 'pl-row__chevron ch-hist-row__chev', attrs: { 'aria-hidden': 'true' } }, [
          icon('chevron', 15, { stroke: 2.4 }),
        ]),
      ]));
    }
    noeuds.push(carte);
  }
  return noeuds;
}

/** Rendu de la page « Historique » chauffeur. */
export function renderHistoriqueChauffeur(root) {
  rootCourant = root;
  clear(root);

  if (!etat.chargeeUneFois && !etat.chargement) {
    void chargerHistoriqueChauffeur(etat.periode, { forcer: true });
  }

  const capsuleHorsLigne = etat.horsLigne
    ? el('span', { className: 'ch-hist-offline', text: 'Hors ligne' })
    : null;

  const header = sheetHeader({
    title: 'Historique',
    info: capsuleHorsLigne,
    onClose: () => setState({ screen: SCREENS.HOME }),
  });

  const seg = el('div', { className: 'ch-hist-seg', attrs: { role: 'tablist', 'aria-label': 'Période' } });
  for (const [cle, label] of PERIODES) {
    const actif = etat.periode === cle;
    seg.append(el('button', {
      type: 'button',
      className: `ch-hist-seg__btn${actif ? ' is-active' : ''}`,
      dataset: { periode: cle },
      attrs: { role: 'tab', 'aria-selected': String(actif) },
      text: label,
      on: {
        click: () => {
          if (etat.periode === cle && !etat.chargement) return;
          void chargerHistoriqueChauffeur(cle, { forcer: true });
        },
      },
    }));
  }

  const corps = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush ch-hist-scroll' }, [seg]);

  if (etat.chargement && etat.tours.length === 0) {
    corps.append(el('div', { className: 'ch-hist-empty' }, [
      el('p', { className: 'ch-hist-empty__sub', text: 'Chargement de l’historique…' }),
    ]));
  } else if (etat.erreur) {
    corps.append(el('div', { className: 'ch-hist-empty' }, [
      el('p', { className: 'ch-hist-empty__sub', text: etat.erreur }),
      el('button', {
        type: 'button',
        className: 'pl-btn pl-btn--secondary',
        text: 'Réessayer',
        on: { click: () => void chargerHistoriqueChauffeur(etat.periode, { forcer: true }) },
      }),
    ]));
  } else {
    corps.append(construireResume(etat.tours));
    if (etat.tours.length === 0) {
      corps.append(el('div', { className: 'ch-hist-empty' }, [
        el('span', { className: 'ch-hist-empty__ico', attrs: { 'aria-hidden': 'true' } }, [iconeHorloge()]),
        el('strong', { className: 'ch-hist-empty__title', text: 'Aucune tournée' }),
        el('span', { className: 'ch-hist-empty__sub', text: 'Vos tournées terminées apparaîtront ici' }),
      ]));
    } else {
      corps.append(...construireListeParJour(etat.tours));
    }
  }

  const sheet = el('section', {
    className: 'sheet pl-sheet ch-hist-sheet',
    attrs: { 'aria-label': 'Historique des tournées' },
  }, [header, corps]);

  root.append(sheet);
}

export const _test = {
  getEtat: () => etat,
  reset: () => {
    etat.periode = 'mois';
    etat.tours = [];
    etat.chargement = false;
    etat.erreur = null;
    etat.horsLigne = false;
    etat.chargeeUneFois = false;
    etat.cleChargee = '';
  },
  construireRequeteHistorique,
  calculerResumeHistorique,
  convertirTourneePourDetail,
};
