import { boutonLettreVoiture } from '../lettre-voiture.js';
import { apiRequest } from '../api.js';
import { clear, el, icon } from '../ui/dom.js';
import { getPositionPanneau, initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration, formatLeg, windowLabel } from '../ui/format.js';
import { confirmDialog } from '../ui/dialog.js';
import { animateCounters } from '../ui/motion.js';
import { createStats } from '../ui/stats.js';
import { SCREENS, getState, setState, updateQuietly } from '../state.js';
import { getUtilisateur } from '../auth.js';
import { MESSAGE_PAUSE, chauffeurEnPause } from '../forfait.js';
import { clearLocalState } from '../storage.js';
import { startLiveTour } from '../live-actions.js';
import { clockLabel, predictionRange } from '../core/prediction.js';
import { planTour } from './home.js';
import { cityOf, dayLabel, primaryButton, secondaryButton, sectionTitle, sheetHeader, splitLabel, stopLabelContent } from '../ui/clarte.js';
import { show } from '../ui/island.js';
import { attachDrag, gripButton } from '../ui/reorder-list.js';
import { deltaFromOptimal, deltaLabel, evaluateOrder, moveItem, sameOrder } from '../tour-reorder.js';
import { ENSEIGNES, nomArret } from '../v11.js';
import { dateTitre } from '../chauffeur-lg.js';
import { ouvrirHeureDepart } from '../ui/lg-depart.js';
import { enregistrerOrdreAffectation } from '../affectations.js';
import { estEnLigne } from '../connectivite.js';
import { estSensCollecte, libelleTypePoint } from '../activite-config.js';

// Chaque objet tour ne déclenche qu'une seule demande ; le texte est mémorisé pour les rendus suivants.
const tourSummaries = new WeakMap();

/** Remplit l'emplacement réservé, sans jamais bloquer l'affichage de la tournée. */
function showSummary(slot, text) {
  if (!slot) return;
  clear(slot);
  slot.append(icon('sparkle', 16), el('span', { text }));
  slot.hidden = false;
}

/** Résumé facultatif : échec silencieux, emplacement laissé masqué. */
async function loadSummary(tour, state, slot) {
  try {
    const labels = tour.order
      .map((id) => state.stops.find((stop) => stop.id === id)?.label)
      .filter((label) => typeof label === 'string' && label !== '');
    const data = await apiRequest('summary', {
      labels,
      distance_m: tour.total_distance_m,
      duration_s: tour.total_duration_s,
    });
    const text = typeof data?.summary === 'string' ? data.summary.trim() : '';
    if (text !== '') {
      tourSummaries.set(tour, text);
      showSummary(slot, text);
      return;
    }
  } catch {
    // Aucune alerte : le résumé n'est pas indispensable à la tournée.
  }
  tourSummaries.set(tour, null);
}

/** Carte « Fin de tournée » (maquette L5) : heure, domicile, retour au dépôt. */
function arrivalCard(state, tour) {
  const end = tour.endTime ?? tour.endAtPredicted ?? tour.prediction?.endAtPredicted;
  const home = state.settings?.home ?? null;
  const homeLeg = tour.homeLeg ?? null;
  const homeLine = home && homeLeg
    ? [
      icon('houseFill', 16, { fill: true }),
      el('span', { text: `Retour domicile +${homeLeg.duration_min} min · arrivée ~${clockLabel(homeLeg.arrival)}` }),
    ]
    : home && !homeLeg
      ? [icon('houseFill', 16, { fill: true }), el('span', { text: 'Retour domicile' })]
      : [el('button', {
        className: 'pl-link pl-link--inline',
        attrs: { type: 'button' },
        on: { click: () => setState({ screen: SCREENS.SETTINGS, returnScreen: SCREENS.TOUR }) },
      }, [el('span', { text: 'Ajouter mon domicile' })])];
  const checked = state.tourReturnToDepot ?? state.settings?.returnToDepot !== false;

  return el('div', { className: 'pl-arrival-card' }, [
    el('div', { className: 'pl-arrival-card__row' }, [
      el('span', { className: 'pl-arrival-card__label', text: 'Fin de tournée' }),
      el('strong', { className: 'pl-arrival-card__time', text: end ? `~${clockLabel(end)}` : '—' }),
    ]),
    el('div', { className: 'pl-arrival-card__home' }, homeLine),
    el('div', { className: 'pl-arrival-card__sep', attrs: { role: 'presentation' } }),
    el('div', { className: 'pl-arrival-card__depot' }, [
      el('div', { className: 'pl-arrival-card__depot-copy' }, [
        el('span', { className: 'pl-arrival-card__depot-title', text: 'Retour au dépôt' }),
        el('span', { className: 'pl-arrival-card__depot-note', text: 'Pour cette tournée seulement' }),
      ]),
      v11Switch(checked, (value) => {
        if (chauffeurEnPause()) { setState({}); return; }
        // planTour gère lui-même l'indicateur de chargement (il refuse si loading est déjà posé).
        setState({ tourReturnToDepot: value, tour: null, fitToken: getState().fitToken + 1 });
        void planTour();
      }),
    ]),
  ]);
}

/** Switch V1.1 compacte (iOS). */
function v11Switch(checked, onChange) {
  const button = el('button', {
    type: 'button',
    className: `pl-switch${checked ? ' is-on' : ''}`,
    attrs: { role: 'switch', 'aria-checked': String(checked), 'aria-label': 'Retour au dépôt pour cette tournée' },
    on: { click: () => onChange(!checked) },
  });
  button.append(el('span', { className: 'pl-switch__knob' }));
  return button;
}

/** Bandeau d'alerte quand un créneau est dépassé (maquette L5). */
function lateBanner(state, tour) {
  const lateIds = tour.lateStops ?? [];
  if (lateIds.length === 0) return null;
  const detailById = new Map((tour.arrivals ?? []).map((item) => [item.id, item]));
  const lateStops = lateIds
    .map((id) => state.stops.find((stop) => stop.id === id))
    .filter(Boolean)
    .map((stop) => ({ stop, detail: detailById.get(stop.id) }));
  if (lateStops.length === 0) return null;
  const [first] = lateStops;
  const win = first.stop.window ?? {};
  const others = lateStops.length - 1;
  return el('div', { className: 'pl-late-banner', attrs: { role: 'alert' } }, [
    el('p', { className: 'pl-late-banner__text' }, [
      el('strong', { text: `${first.stop.enseigne ? `${enseigneLabel(first.stop.enseigne)} · ` : ''}${nomArret(first.stop).nom}` }),
      document.createTextNode(` : arrivée ~${clockLabel(first.detail?.arrival ?? '')}, créneau ${windowLabel(win)} dépassé de ${first.detail?.late_min ?? 0} min. `),
      document.createTextNode('Ordre retenu : le moins de retard au total.'),
    ]),
    others > 0 ? el('p', { className: 'pl-late-banner__more', text: `et ${others} autre${others > 1 ? 's' : ''}` }) : null,
  ]);
}

/** « Carrefour City » — libellé d'enseigne (source unique v11.js). */
function enseigneLabel(id) {
  if (id === 'boutique') return libelleTypePoint('boutique');
  return ENSEIGNES.find((item) => item.id === id)?.label ?? 'Autre';
}

/** Carte « Fin prévue » : heure, fourchette et état du trafic (maquette D5). */
function predictionCard(tour, departAt, override = null) {
  const end = override?.end ?? tour.endAtPredicted ?? tour.prediction?.endAtPredicted;
  const [low, high] = predictionRange(end, departAt);
  const delay = Math.round((Number(tour.trafficDelayS) || 0) / 60);
  const live = Boolean(tour.traffic?.used);
  const pill = override?.pill ?? (live
    ? `Trafic +${delay} min${peakLabel(departAt, end)}`
    : 'Estimation sans trafic en direct');
  const pillClass = override?.pillClass ?? `pl-traffic${live ? '' : ' pl-traffic--off'}`;
  const range = override?.range ?? `entre ${clockLabel(low)} et ${clockLabel(high)}`;

  return el('div', { className: 'pl-forecast' }, [
    el('div', { className: 'pl-forecast__main' }, [
      el('span', { className: 'pl-forecast__label', text: 'Fin prévue' }),
      el('strong', { className: 'pl-forecast__time', text: `~${clockLabel(end)}` }),
    ]),
    el('div', { className: 'pl-forecast__side' }, [
      el('span', { className: 'pl-forecast__range', text: range }),
      el('span', { className: pillClass, text: pill, attrs: override ? { 'aria-live': 'polite' } : {} }),
    ]),
  ]);
}

/** « · pointe 7 h – 9 h 30 » quand la tournée traverse une heure de pointe. */
function peakLabel(start, end) {
  const s = Date.parse(start); const e = Date.parse(end);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return '';
  const minutes = (value) => { const d = new Date(value); return d.getHours() * 60 + d.getMinutes(); };
  const a = minutes(s); const b = e - s > 86400000 ? 1440 : minutes(e);
  const overlaps = (from, to) => (a <= b ? a < to && b > from : true);
  if (overlaps(420, 570)) return ' · pointe 7 h – 9 h 30';
  if (overlaps(960, 1170)) return ' · pointe 16 h – 19 h 30';
  return '';
}

function openSheetFromRow(event, stop, etaAt) {
  if (event.target.closest('.pl-grip') || getState().tourEdit) return;
  void import('../point-sheet.js').then((module) => module.openPointSheet(stop, { etaAt }));
}

function orderRow({ dot, label, name = '', numero = '', eta, leg, last = false, tail = null, tailExtra = null, className = '', dataset = {}, exact = false, on = {} }) {
  return el('div', { className: `pl-order ${className}`.trim(), dataset, on }, [
    dot,
    el('div', { className: `pl-order__body${last ? ' pl-order__body--last' : ''}` }, [
      el('div', { className: 'pl-order__main' }, [
        el('div', { className: 'pl-order__label', attrs: { title: label } }, stopLabelContent(label, name, numero)),
        tail,
      ]),
      el('div', { className: 'pl-order__times' }, [
        el('div', { className: 'pl-order__eta', text: eta ? `${exact ? '' : '~'}${clockLabel(eta)}` : '' }),
        el('div', { className: 'pl-order__leg', text: leg ?? '' }),
      ]),
      tailExtra,
    ]),
  ]);
}

/** Attente avant créneau en minutes → « 1 h 27 » ou « 45 min » (recette M4d). */
function formatWait(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest}`;
}

/** Sous-ligne d'un arrêt : type, attente ou retard de créneau (maquette L5). */
function stopSubline(stop, detail) {
  const typeLabel = libelleTypePoint(stop.type);
  const bits = [typeLabel];
  if (detail) {
    const win = stop.window ?? {};
    if (detail.late_min > 0) {
      bits.push(el('span', { className: 'pl-stop__late', text: `créneau ${windowLabel(win)} dépassé de ${detail.late_min} min` }));
    } else if (detail.wait_min > 0) {
      // Recette M4d : l'attente est celle de l'arrêt qui porte le créneau.
      bits.push(el('span', { className: 'pl-stop__wait', text: `attente ${formatWait(detail.wait_min)}` }));
    } else if (win.end && !win.start) {
      bits.push(`${windowLabel(win)} ✓`);
    } else if (win.start && win.end) {
      bits.push(`créneau ${windowLabel(win)} ✓`);
    }
  }
  // V1.1.1 C2 : « Magasin · avant 7h ✓ » (séparateur entre les morceaux).
  return bits.flatMap((bit, index) => (index === 0 ? [bit] : [' · ', bit]));
}

function buildSteps(state) {
  const tour = state.tour;
  const rows = [];
  const detailById = new Map((tour.arrivals ?? []).map((item) => [item.id, item]));
  tour.order.forEach((id, index) => {
    const stop = state.stops.find((item) => item.id === id);
    if (!stop) return;
    const leg = tour.legs[index];
    const eta = tour.eta?.[id] ?? tour.prediction?.etaAt?.[index];
    rows.push(orderRow({
      dot: el('span', { className: `pl-dot pl-dot--stop pl-dot--sm${(tour.lateStops ?? []).includes(id) ? ' pl-dot--late' : ''}`, text: String(index + 1) }),
      label: nomArret(stop).adresse,
      name: nomArret(stop).nom,
      numero: stop.numero ?? '',
      eta,
      leg: leg ? `trajet ${formatDuration(leg.duration_s)}` : null,
      // V1.1.2 D3 : toucher la ligne ouvre la fiche ; jamais depuis la poignée de Réorganiser.
      on: { click: (event) => openSheetFromRow(event, stop, detailById.get(id)?.arrival ?? tour.eta?.[id]) },
      tail: el('div', { className: 'pl-order__sub' }, stopSubline(stop, detailById.get(id))),
    }));
  });
  if (tour.returnToDepot !== false) {
    const lastLeg = tour.legs[tour.legs.length - 1];
    const depotCity = cityOf(state.depot?.label);
    rows.push(orderRow({
      dot: el('span', { className: 'pl-tile pl-tile--sm' }, [icon('houseFill', 12, { fill: true })]),
      label: `Retour au dépôt${depotCity ? `, ${depotCity}` : ''}`,
      eta: tour.endTime ?? tour.endAtPredicted ?? tour.prediction?.endAtPredicted,
      leg: lastLeg ? `trajet ${formatDuration(lastLeg.duration_s)}` : null,
      last: true,
    }));
  }
  return el('div', { className: 'pl-group' }, rows);
}

function departNode(state) {
  const courant = clockLabel(state.departAt);
  const end = state.tour?.endAtPredicted ?? state.tour?.prediction?.endAtPredicted ?? state.tour?.endTime ?? null;
  const oldStart = Date.parse(state.departAt ?? '');
  const oldEnd = Date.parse(end ?? '');
  const date = (state.departAt ?? new Date().toISOString()).slice(0, 10);

  const calculerFinPrevue = Number.isFinite(oldStart) && Number.isFinite(oldEnd)
    ? (hhmm) => {
      const newStart = Date.parse(`${date}T${hhmm}:00`);
      if (!Number.isFinite(newStart)) return null;
      return `Fin prévue ~${clockLabel(new Date(oldEnd + (newStart - oldStart)).toISOString())}`;
    }
    : null;

  const btn = el('button', {
    className: 'stat__value stat__value--editable',
    attrs: { type: 'button', id: 'tour-depart-time', 'aria-label': `Heure de départ ${courant}, modifier` },
    text: courant,
    on: {
      click: () => {
        ouvrirHeureDepart({
          titre: 'Heure de départ',
          valeur: clockLabel(getState().departAt),
          calculerFinPrevue,
          onValider: (value) => {
            if (chauffeurEnPause()) return; // V1.7 : la tournée calculée est gardée telle quelle.
            const actuel = getState();
            const jour = (actuel.departAt ?? new Date().toISOString()).slice(0, 10);
            updateQuietly({ departAt: `${jour}T${value}:00` });
            setState({ tour: null, fitToken: actuel.fitToken + 1 });
            void planTour();
          },
        });
      },
    },
  });
  return el('span', { className: 'stat__time-wrap' }, [btn]);
}

/* ===== V1.29 : rendu conditionnel de la fenêtre « Tournée prête » =====
   La fenêtre n'est reconstruite que si une donnée qu'elle affiche change.
   Les références d'objets suffisent : setState remplace toujours les objets
   modifiés, et connectivite.js n'écrit plus state.offline sans changement de
   valeur (sinon chaque réponse API reconstruisait l'écran complet).
   Retouche 2 : le compteur d'entrées sur l'écran (prime:screen-change, émis par
   app.js avant chaque rendu du nouvel écran) fait partie de la clé — à chaque
   entrée sur l'écran la fenêtre est reconstruite UNE fois (initSheet rappelé,
   donc activeSheet, --sheet-visible-height et marges de la carte corrects) ;
   tant qu'on reste sur l'écran, la règle actuelle s'applique. */

let derniereCleRenduTour = null;
let dernierTourAnime = null;
let entreesSurEcranTour = 0;

window.addEventListener('prime:screen-change', (event) => {
  if (event.detail?.screen === SCREENS.TOUR) entreesSurEcranTour += 1;
});

function cleDeRenduTour(state) {
  return [
    entreesSurEcranTour,
    state.tour,
    state.tourEdit,
    state.stops,
    state.depot,
    state.departAt,
    state.loading,
    state.offline,
    state.settings,
    state.loadedTourType,
    state.liveTour,
    state.tourReturnToDepot,
  ];
}

function memeCleRendu(a, b) {
  return Array.isArray(a) && Array.isArray(b)
    && a.length === b.length
    && a.every((valeur, index) => valeur === b[index]);
}

let colisPrecharges = null;

/** V1.7.0.1 : les colis d'une tournée prête sont gardés sur le téléphone avant de partir. */
function prechargerColis(tour) {
  const cle = tour?.affectationId ?? null;
  if (!cle || colisPrecharges === cle) return;
  void import('../livraison/unites.js').then(async (m) => {
    await m.chargerUnites(tour, { attendre: true });
    if (m.lectureReussie(tour)) colisPrecharges = cle;
  }).catch(() => {});
}

/** Construit l'écran « Tournée prête » (maquette D5). */
export function renderTour(root, state) {
  const cle = cleDeRenduTour(state);
  // Clé identique et fenêtre déjà présente : rien de neuf à afficher — on ne
  // touche pas au DOM (position du panneau, défilement et chiffres intacts).
  if (memeCleRendu(cle, derniereCleRenduTour) && root.children?.length) return;
  derniereCleRenduTour = cle;

  // Quand une reconstruction est nécessaire, le cran du panneau et le défilement
  // de la liste d'avant sont conservés.
  const positionAvant = getPositionPanneau();
  const scrollTopAvant = root.querySelector?.('.sheet-scroll')?.scrollTop ?? 0;

  clear(root);
  const tour = state.tour;
  if (!tour) {
    root.append(el('div', { className: 'sheet tour-sheet pl-sheet' }, [
      el('p', { className: 'home-sheet__intro', text: 'Aucune tournée calculée pour le moment.' }),
    ]));
    return;
  }

  prechargerColis(tour);

  if (state.tourEdit) {
    renderEditor(root, state, positionAvant);
    return;
  }

  // V1.7.0.5 — Écran E1 : Départ d'une tournée de collecte.
  if (estSensCollecte()) {
    const end = tour.endAtPredicted ?? tour.prediction?.endAtPredicted ?? tour.endTime ?? null;
    const header = sheetHeader({
      title: 'Tournée de collecte',
      info: `${tour.order.length} arrêt${tour.order.length > 1 ? 's' : ''}`,
    });
    const tuiles = el('div', { className: 'en-tuiles' }, [
      el('div', { className: 'en-tuile' }, [el('small', { text: 'À enlever' }), el('b', { attrs: { 'data-en-unites': '1' }, text: '—' })]),
      el('div', { className: 'en-tuile' }, [el('small', { text: 'Poids annoncé' }), el('b', { attrs: { 'data-en-poids': '1' }, text: '—' })]),
      el('div', { className: 'en-tuile' }, [el('small', { text: 'Retour prévu' }), el('b', { text: end ? clockLabel(end) : '—' })]),
    ]);
    const bandeauRien = el('div', { className: 'en-bandeau-depart' }, [
      el('div', { className: 'en-bandeau-depart__titre', text: 'Rien à charger au dépôt' }),
      el('div', { className: 'en-bandeau-depart__sous', text: 'Le déchargement se fait au retour' }),
    ]);
    const listeCarte = el('div', { className: 'en-liste-arrets' });
    const remplirListe = (unites = []) => {
      const parLieu = new Map();
      let poidsG = 0;
      for (const u of unites) {
        if (u.lieu_id) parLieu.set(u.lieu_id, (parLieu.get(u.lieu_id) || 0) + 1);
        if (Number(u.poids_g) > 0) poidsG += Number(u.poids_g);
      }
      const elU = tuiles.querySelector('[data-en-unites]');
      const elP = tuiles.querySelector('[data-en-poids]');
      if (elU) elU.textContent = `${unites.length} unité${unites.length > 1 ? 's' : ''}`;
      if (elP) elP.textContent = poidsG > 0 ? `${Math.round(poidsG / 1000).toLocaleString('fr-FR')} kg` : '—';
      const stopById = new Map((state.stops || []).map((s) => [s.id, s]));
      listeCarte.replaceChildren(...tour.order.map((item, idx) => {
        const stop = typeof item === 'string' ? (stopById.get(item) || { id: item }) : item;
        const nb = parLieu.get(stop.placeId ?? stop.id) || 0;
        const cr = stop.window ? windowLabel(stop.window) : (stop.creneau_debut || stop.creneau_fin ? windowLabel({ start: stop.creneau_debut, end: stop.creneau_fin }) : 'Sans créneau');
        return el('div', { className: 'en-arret-row' }, [
          el('span', { className: 'en-arret-num', text: String(idx + 1) }),
          el('span', { className: 'en-arret-corps' }, [
            el('strong', { text: nomArret(stop).nom }),
            el('span', { className: 'en-arret-sub', text: cr }),
          ]),
          el('span', { className: 'en-arret-nb', text: String(nb) }),
        ]);
      }));
    };
    remplirListe([]);
    void import('../livraison/unites.js').then(({ chargerUnites }) => chargerUnites(tour).then(remplirListe)).catch(() => {});

    const startButton = primaryButton(
      state.liveTour?.status === 'in_progress' ? 'Reprendre la tournée' : 'Démarrer la tournée',
      { iconName: 'play', onClick: () => void startLiveTour() },
    );
    startButton.querySelector('svg')?.setAttribute('fill', 'currentColor');
    if (chauffeurEnPause()) startButton.disabled = true;

    const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush en-depart-scroll' }, [
      tuiles,
      bandeauRien,
      el('div', { className: 'en-cap-depart' }, [el('span', { text: 'ENLÈVEMENTS' }), el('span', { text: 'Créneau du client' })]),
      listeCarte,
    ]);
    const sheet = el('section', {
      className: 'sheet tour-sheet pl-sheet',
      attrs: { 'aria-label': 'Tournée de collecte' },
    }, [
      header,
      content,
      el('div', { className: 'sheet-footer pl-footer' }, [startButton]),
    ]);
    initSheet(sheet, { header, scroller: content, initial: positionAvant });
    root.append(sheet);
    return;
  }

  const custom = Boolean(tour.custom);
  const tourTypeName = state.loadedTourType?.name ?? null;
  const settings = state.settings ?? {};
  // V1.3.2 (maquette chauffeur Liquid Glass) : barre de titre « Tournée » + date en rouge.
  const header = sheetHeader({
    title: 'Tournée',
    info: dateTitre(state.departAt ? new Date(state.departAt) : new Date()),
  });

  // Carte de la tournée : pastille, nom, badge, chiffres, fourchette et trafic.
  const end = tour.endAtPredicted ?? tour.prediction?.endAtPredicted ?? tour.endTime ?? null;
  const [low, high] = end ? predictionRange(end, state.departAt) : [null, null];
  const delay = Math.round((Number(tour.trafficDelayS) || 0) / 60);
  const liveTraffic = Boolean(tour.traffic?.used);
  const badge = custom
    ? el('span', { className: 'pl-badge pl-badge--custom' }, [icon('reorder', 13, { stroke: 2.4 }), document.createTextNode('Ordre personnalisé')])
    : el('span', { className: 'pl-badge pl-badge--success' }, [document.createTextNode('Optimisée')]);
  const card = el('div', { className: 'ch-tour-card' }, [
    el('div', { className: 'ch-tour-card__head' }, [
      el('span', { className: 'ch-tour-card__dot', attrs: { 'aria-hidden': 'true' } }),
      el('div', { className: 'ch-tour-card__copy' }, [
        el('strong', { className: 'ch-tour-card__name', text: tourTypeName ?? 'Tournée du jour' }),
      ]),
      badge,
    ]),
    createStats([
      { label: 'Départ', node: departNode(state) },
      { label: 'Arrêts', value: String(tour.order.length) },
      { label: 'Distance', value: formatDistance(tour.total_distance_m) },
      { label: 'Fin prévue', value: end ? `~${clockLabel(end)}` : '—' },
    ]),
    end ? el('div', { className: 'ch-tour-card__range' }, [
      el('span', { text: `Entre ${clockLabel(low)} et ${clockLabel(high)}` }),
      el('span', {
        className: `pl-traffic${liveTraffic ? '' : ' pl-traffic--off'}`,
        text: liveTraffic ? `Trafic +${delay} min${peakLabel(state.departAt, end)}` : 'Sans trafic en direct',
      }),
    ]) : null,
  ]);

  const fixed = el('div', { className: 'pl-fixed' }, [
    card,
    tour.matrixSource === 'approx'
      ? el('div', { className: 'notice notice--warning', attrs: { role: 'status' } }, [
        icon('warning', 16),
        el('span', { text: 'Ordre approximatif, réseau de calcul indisponible' }),
        el('button', {
          type: 'button',
          className: 'notice__action',
          text: 'Recalculer',
          on: {
            click: () => void planTour({
              affectationId: tour.affectationId ?? null,
              depot: tour.depot ?? null,
              // Un ordre choisi par le livreur est conservé au recalcul.
              ...(tour.custom ? { fixedOrder: tour.order, optimal: tour.optimal ?? null } : {}),
            }).catch(() => {}),
          },
        }),
      ])
      : null,
    lateBanner(state, tour),
    orderSection(state, custom, settings),
  ]);

  if (tour.matrixSource === 'approx' && !tour.custom && !state.offline && estEnLigne() && !state.loading && !tour.approxRetried) {
    // Une seule relance : la marque suit le résultat, sinon chaque nouveau calcul relancerait sans fin.
    tour.approxRetried = true;
    queueMicrotask(() => {
      // En arrière-plan : la tournée affichée reste en place si la relance échoue.
      void planTour({
        affectationId: tour.affectationId ?? null,
        depot: tour.depot ?? null,
        silencieux: true,
        relance: true,
        remplace: tour,
      });
    });
  }

  // Ordre de passage : le dépôt d'abord (départ), puis les arrêts et le retour.
  const depotCity = cityOf(state.depot?.label);
  const depotRow = state.depot ? orderRow({
    dot: el('span', { className: 'pl-tile pl-tile--sm ch-depot-tile' }, [icon('houseFill', 12, { fill: true })]),
    label: tour.returnToDepot !== false ? 'Départ et retour' : 'Départ',
    name: `Dépôt${depotCity ? ` ${depotCity}` : ''}`,
    eta: state.departAt,
    exact: true,
    className: 'ch-depot-row',
  }) : null;
  const steps = buildSteps(state);
  if (depotRow) steps.prepend(depotRow);

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
    steps,
    // Retour au dépôt (pour cette tournée) et domicile : conservés sous la liste.
    arrivalCard(state, tour),
    // V1.3 (mode compte) : une ligne discrète pour la transparence, tournée seulement.
    getUtilisateur() !== null
      ? el('p', {
        className: 'pl-vrow-note',
        text: 'Votre position est partagée avec le bureau pendant la tournée, et seulement pendant la tournée.',
      })
      : null,
  ]);

  const startButton = primaryButton(
    state.liveTour?.status === 'in_progress' ? 'Reprendre la tournée' : 'Démarrer la tournée',
    { iconName: 'play', onClick: () => void startLiveTour() },
  );
  startButton.querySelector('svg')?.setAttribute('fill', 'currentColor');
  // V1.7 : compte en lecture seule, une tournée non commencée ne démarre pas ; une tournée commencée se termine.
  const enPause = chauffeurEnPause();
  if (enPause) startButton.disabled = true;
  const addButton = secondaryButton('Ajouter', {
    onClick: () => void import('./addpoint.js').then(({ openAddPoint }) => openAddPoint({ context: 'day' })),
  });

  // En tête de la zone fixe : sous le contenu défilant, le message sortait de la feuille.
  if (enPause) fixed.prepend(el('p', { className: 'pl-vrow-note', attrs: { role: 'status' }, text: MESSAGE_PAUSE }));

  const sheet = el('section', {
    className: 'sheet tour-sheet pl-sheet',
    attrs: { 'aria-label': 'Résultat de la tournée' },
  }, [
    header, fixed, content,
    el('div', { className: 'sheet-footer pl-footer ch-foot-row' }, [addButton, startButton]),
  ]);

  initSheet(sheet, { header, scroller: content, position: positionAvant });
  root.append(sheet);
  content.scrollTop = scrollTopAvant;
  // V1.29 : les chiffres ne recomptent que pour une NOUVELLE tournée (référence
  // différente de la dernière animée), jamais sur une simple mise à jour.
  if (tour !== dernierTourAnime) {
    dernierTourAnime = tour;
    animateCounters(sheet);
  }
}

/* ===== « Réorganiser la tournée » (maquettes R1–R4, validées le 29/11/2026) ===== */

let previousEditOrder = null;
let editScrollTop = 0;
let lastSaved = null;

function editContext(state) {
  return { depot: state.depot, stops: state.stops, departAt: state.departAt };
}

/** Titre de la liste + bouton « ⇅ Réorganiser » et, si l'ordre est personnalisé, le lien de retour. */
function orderSection(state, custom, settings = {}) {
  const durations = `${libelleTypePoint('magasin').toLowerCase()} ${settings.durationMagasin ?? 20} min · ${libelleTypePoint('boutique').toLowerCase()} ${settings.durationBoutique ?? 5} min`;
  const aside = `${durations}`;
  const tour = state.tour;
  const canEdit = tour.order.length > 1 && state.liveTour?.status !== 'in_progress';
  const left = el('div', { className: 'pl-section__stack' }, [
    el('span', { className: 'pl-section__title', text: custom ? 'Votre ordre' : `Ordre de passage · ${tour.order.length} arrêt${tour.order.length > 1 ? 's' : ''}` }),
    custom
      ? el('button', { className: 'pl-link', text: 'Revenir à l’ordre optimisé', attrs: { type: 'button' }, on: { click: () => void resetToOptimal() } })
      : el('span', { className: 'pl-section__aside pl-section__aside--left', text: aside }),
  ]);
  const button = canEdit
    ? el('button', {
      className: 'pl-reorder-btn',
      attrs: { type: 'button' },
      on: { click: () => openEditor() },
    }, [icon('reorder', 16, { stroke: 2.2 }), document.createTextNode('Réorganiser')])
    : null;
  const lettre = boutonLettreVoiture({ type: 'tournee', tourneeId: state.liveTour?.id ?? null, affectationId: tour.affectationId ?? state.liveTour?.affectationId ?? null });
  const section = el('div', { className: 'pl-section pl-section--reorder' }, [left, button]);
  return lettre ? el('div', {}, [section, el('div', { className: 'lv-ligne-bouton' }, [lettre])]) : section;
}

function openEditor() {
  const state = getState();
  if (!state.tour) return;
  previousEditOrder = [...state.tour.order];
  editScrollTop = 0;
  setState({ tourEdit: { order: [...state.tour.order], initial: [...state.tour.order] }, highlightedStopId: null });
}

function cancelEditor() {
  previousEditOrder = null;
  setState({ tourEdit: null });
}

/** Ligne verrouillée : départ ou retour au dépôt. */
function lockedRow(state, label, eta, leg, last, exact = false) {
  const depotCity = cityOf(state.depot?.label);
  return orderRow({
    dot: el('span', { className: 'pl-tile pl-tile--sm' }, [icon('houseFill', 12, { fill: true })]),
    label: `${label}${depotCity ? `, ${depotCity}` : ''}`,
    eta,
    leg,
    last,
    exact,
    className: 'pl-order--locked',
    tail: el('span', { className: 'pl-order__lock', attrs: { 'aria-label': 'Position fixe', role: 'img' } }, [icon('lock', 15, { stroke: 2.2 })]),
  });
}

/** Écran d'édition : même panneau, poignées ⠿, chiffres recalculés en direct. */
function renderEditor(root, state, positionAvant = null) {
  const tour = state.tour;
  const edit = state.tourEdit;
  const ctx = editContext(state);
  const evaluation = evaluateOrder(tour, edit.order, ctx);
  const optimalOrder = tour.optimal?.order && sameOrder([...tour.optimal.order].sort(), [...edit.order].sort())
    ? tour.optimal.order : null;
  const optimalEval = optimalOrder ? evaluateOrder(tour, optimalOrder, ctx) : null;
  const isOptimal = optimalOrder ? sameOrder(edit.order, optimalOrder) : !tour.custom && sameOrder(edit.order, tour.order);
  const delta = optimalEval ? deltaFromOptimal(evaluation, optimalEval) : null;
  const changedIds = new Set(previousEditOrder
    ? edit.order.filter((id, index) => previousEditOrder[index] !== id)
    : []);
  previousEditOrder = [...edit.order];

  const header = sheetHeader({
    title: 'Réorganiser',
    subtitle: 'Maintenez ⠿ et glissez pour changer l’ordre',
  });

  const card = predictionCard(tour, state.departAt, {
    end: evaluation.endAt,
    range: isOptimal || !optimalEval ? 'Ordre optimisé' : `optimisé : ~${clockLabel(optimalEval.endAt)}`,
    // La ligne du dessus donne déjà la fin optimisée : la pastille reste courte (« +8 min · +2,8 km »).
    pill: isOptimal ? 'Meilleur ordre' : delta ? deltaLabel(delta).replace(' par rapport à l’optimisé', '') : 'Estimation locale',
    pillClass: isOptimal || (delta && delta.minutes < 0) ? 'pl-traffic pl-traffic--better' : 'pl-traffic',
  });

  const fixed = el('div', { className: 'pl-fixed' }, [
    card,
    createStats([
      { label: 'Départ', value: clockLabel(state.departAt) },
      { label: 'Distance', value: formatDistance(evaluation.distanceM) },
      { label: 'Conduite', value: formatDuration(evaluation.drivingS) },
      { label: 'Arrêts', value: formatDuration(evaluation.serviceS) },
    ]),
    sectionTitle('Votre ordre', 'Départ et retour fixes'),
  ]);

  const rows = [lockedRow(state, 'Départ du dépôt', state.departAt, null, false, true)];
  const detailById = new Map((evaluation.detail ?? []).map((item) => [item.id, item]));
  edit.order.forEach((id, index) => {
    const stop = state.stops.find((item) => item.id === id);
    if (!stop) return;
    const leg = evaluation.legs[index];
    const { nom, adresse } = nomArret(stop);
    const handle = gripButton(nom, index, edit.order.length);
    const row = orderRow({
      dot: el('span', { className: `pl-dot pl-dot--stop pl-dot--sm${(evaluation.detail ?? []).some((item) => item.id === id && item.late_min > 0) ? ' pl-dot--late' : ''}`, text: String(index + 1) }),
      label: adresse,
      name: nom,
      numero: stop.numero ?? '',
      eta: evaluation.eta[id],
      leg: leg ? `trajet ${formatDuration(leg.duration_s)}` : null,
      className: `pl-order--editable${changedIds.has(id) ? ' is-moved' : ''}`,
      dataset: { stopId: id, index: String(index) },
      tail: stopSubline(stop, detailById.get(id)) ? el('div', { className: 'pl-order__sub' }, stopSubline(stop, detailById.get(id))) : null,
      tailExtra: handle,
    });
    rows.push(row);
  });
  const lastLeg = evaluation.legs[evaluation.legs.length - 1];
  rows.push(lockedRow(state, 'Retour au dépôt', evaluation.endAt, lastLeg ? `trajet ${formatDuration(lastLeg.duration_s)}` : null, true));
  const list = el('div', { className: 'pl-group pl-group--editing' }, rows);
  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [list]);

  const unchanged = sameOrder(edit.order, edit.initial);
  const footer = el('div', { className: 'sheet-footer pl-footer pl-footer--split' }, [
    secondaryButton('Annuler', { onClick: cancelEditor }),
    primaryButton('Enregistrer l’ordre', { onClick: () => void saveOrder(), disabled: unchanged }),
  ]);

  const sheet = el('section', {
    className: 'sheet tour-sheet pl-sheet is-editing',
    attrs: { 'aria-label': 'Réorganiser la tournée' },
  }, [header, fixed, content, footer]);

  initSheet(sheet, { header, scroller: content, position: positionAvant });
  root.append(sheet);
  content.scrollTop = editScrollTop;
  attachDrag(list, content, { getOrder: () => getState().tourEdit?.order ?? [], apply: applyOrder });
}

/** Applique un nouvel ordre : la liste, la carte et les chiffres se redessinent ensemble. */
function applyOrder(order, scroller) {
  const state = getState();
  if (!state.tourEdit || sameOrder(order, state.tourEdit.order)) return;
  editScrollTop = scroller?.scrollTop ?? 0;
  setState({ tourEdit: { ...state.tourEdit, order } });
}

/** Tournée locale (sans réseau) pour un ordre : repli si l'enregistrement échoue. */
function localTour(state, order) {
  const tour = state.tour;
  const evaluation = evaluateOrder(tour, order, editContext(state));
  return {
    ...tour,
    order: evaluation.order,
    legs: evaluation.legs,
    eta: evaluation.eta,
    endAtPredicted: evaluation.endAt,
    prediction: tour.prediction ? { ...tour.prediction, endAtPredicted: evaluation.endAt, etaAt: evaluation.order.map((id) => evaluation.eta[id]) } : null,
    drivingS: evaluation.drivingS,
    serviceS: evaluation.serviceS,
    total_distance_m: evaluation.distanceM,
    total_duration_s: evaluation.drivingS,
    geometry: null,
    custom: true,
    optimal: tour.optimal ?? null,
  };
}

/** « Enregistrer l'ordre » : un seul appel pour la prévision et le vrai tracé ; repli local hors ligne. */
async function saveOrder() {
  const state = getState();
  const edit = state.tourEdit;
  if (!state.tour || !edit) return;
  const previousTour = state.tour;
  const optimizedTour = state.optimizedTour ?? (previousTour.custom ? null : previousTour);
  const optimal = previousTour.optimal ?? null;
  const affectationId = previousTour.affectationId ?? null;
  const depot = previousTour.depot ?? null;

  if (optimal?.order && sameOrder(edit.order, optimal.order) && optimizedTour) {
    finishSave(optimizedTour, previousTour, optimizedTour);
    if (affectationId) void enregistrerOrdreAffectation(affectationId, null);
    return;
  }

  let saved = null;
  if (!state.offline) {
    try {
      saved = await planTour({ fixedOrder: edit.order, optimal, affectationId, depot });
    } catch {
      saved = null;
    }
  }
  if (!saved) {
    saved = localTour(getState(), edit.order);
    if (!chauffeurEnPause()) show({ icon: 'info', title: 'Ordre enregistré hors ligne', detail: 'Durées estimées sur l’appareil', duration: 3000 });
  }
  finishSave(saved, previousTour, optimizedTour);
  if (affectationId) {
    const byId = new Map(getState().stops.map((s) => [s.id, s]));
    const placeIds = edit.order.map((id) => byId.get(id)?.placeId).filter(Boolean);
    if (placeIds.length > 0) void enregistrerOrdreAffectation(affectationId, placeIds);
  }
}

function finishSave(tour, previousTour, optimizedTour) {
  previousEditOrder = null;
  lastSaved = { previousTour, optimizedTour };
  const state = getState();
  setState({ tour, tourEdit: null, optimizedTour: tour.custom ? optimizedTour : null, fitToken: state.fitToken + 1 });
  const ctx = editContext(getState());
  const delta = tour.custom && tour.optimal
    ? deltaFromOptimal(evaluateOrder(tour, tour.order, ctx), evaluateOrder(tour, tour.optimal.order, ctx))
    : null;
  const end = tour.endAtPredicted ?? tour.prediction?.endAtPredicted;
  show({
    tone: 'success',
    title: tour.custom ? 'Ordre enregistré' : 'Ordre optimisé rétabli',
    detail: `Fin prévue ~${clockLabel(end)}${delta && delta.minutes ? ` · ${delta.minutes > 0 ? '+' : '−'}${Math.abs(delta.minutes)} min` : ''}`,
    action: {
      label: 'Annuler',
      onClick: () => {
        if (!lastSaved) return;
        const { previousTour: before, optimizedTour: kept } = lastSaved;
        lastSaved = null;
        setState({ tour: before, tourEdit: null, optimizedTour: before.custom ? kept : null, fitToken: getState().fitToken + 1 });
      },
    },
    duration: 5000,
  });
}

/** « Revenir à l'ordre optimisé » : instantané si l'optimisation est en mémoire, sinon nouveau calcul. */
async function resetToOptimal() {
  const state = getState();
  const affectationId = state.tour?.affectationId ?? null;
  const depot = state.tour?.depot ?? null;
  if (state.optimizedTour && !state.optimizedTour.custom) {
    finishSave(state.optimizedTour, state.tour, state.optimizedTour);
    if (affectationId) void enregistrerOrdreAffectation(affectationId, null);
    return;
  }
  setState({ fitToken: state.fitToken + 1 });
  await planTour({ affectationId, depot });
  if (affectationId) void enregistrerOrdreAffectation(affectationId, null);
}
