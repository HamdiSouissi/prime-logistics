import { clear, el, icon } from '../ui/dom.js';
import { enseigneColor, nomArret, stopDurationMin } from '../v11.js';
// Perf : tourtype-actions.js (bureau) est chargé à la demande.
const actionsTourType = () => import('../tourtype-actions.js');
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { showToast } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';
import {
  animateRemoval, playIconFeedback, prefersReducedMotion, wait,
} from '../ui/motion.js';
import { createStats } from '../ui/stats.js';
import { apiRequest } from '../api.js';
import { getEntreprise, getUtilisateur } from '../auth.js';
import { MESSAGE_PAUSE, chauffeurEnPause } from '../forfait.js';
import {
  chargerToursAujourdhui, etatAffectation, ligneDemain, listeAffichable,
  preparerAffectation, reprendreAffectation, reprendreTourneeRouverte,
} from '../affectations.js';
import { toTourModel } from '../tour-model.js';
import { dayLabel, listGroup, primaryButton, secondaryButton, sheetHeader, splitLabel, badgeDot } from '../ui/clarte.js';
import { SCREENS, getState, setState, updateQuietly } from '../state.js';
import { clearLocalState } from '../storage.js';
import { formatDistance, accord } from '../ui/format.js';
import { clockLabel, plannedDeparture } from '../core/prediction.js';
import { predictionInputs } from '../core/learning.js';

import { dateTitre } from '../chauffeur-lg.js';
import { ouvrirHeureDepart } from '../ui/lg-depart.js';
import { afficherCapsuleActivite, creerTimeoutAbort } from '../ui/lg-activity.js';

const environment = document.body.dataset.env === 'prod' ? 'prod' : 'dev';
let currentState = null;

/** Date du jour (AAAA-MM-JJ) en heure locale — jamais en UTC (frontière 23 h / 1 h). */
function dateDuJourLocale() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function openAdd(mode) {
  setState({ screen: SCREENS.ADD, addMode: mode, addTab: 'single', error: null });
}

/**
 * Calcule la tournée. Avec `fixedOrder` (« Réorganiser »), l'ordre du livreur est conservé et
 * seule la prévision est recalculée ; en cas d'échec la promesse est rejetée et la tournée
 * affichée reste intacte.
 * @param {{fixedOrder?:Array<string>, optimal?:object|null, affectationId?:string|null, depot?:object|null, tenterMalgreHorsLigne?:boolean}} options
 */
export async function planTour(options = {}) {
  // État courant (et non le dernier rendu de l'accueil) : planTour est aussi appelé depuis la tournée.
  const state = getState();
  const silencieux = options.silencieux === true;
  const stopsPourCalcul = Array.isArray(options.stops) ? options.stops : state?.stops;
  // V1.2 M4b : le dépôt de l'affectation (entreprise) remplace celui du téléphone
  // pour le calcul, sans toucher aux Réglages du téléphone.
  const depot = options.depot ?? state.depot;
  // V1.28 lot 2 : `tenterMalgreHorsLigne` (préparation d'une affectation pendant
  // que la sonde croit l'appli hors ligne) tente le calcul quand même ; une réponse
  // serveur, même une erreur, prouve que le réseau fonctionne (cf. api.js).
  if (!state || state.loading || (state.offline && options.tenterMalgreHorsLigne !== true) || !depot || !stopsPourCalcul?.length) {
    return silencieux ? null : undefined;
  }
  // V1.7 : compte en pause, aucun calcul n'est demandé.
  if (chauffeurEnPause()) return silencieux ? null : undefined;
  const fixedOrder = Array.isArray(options.fixedOrder) ? options.fixedOrder : null;
  const prevServeurPlaceIds = options.affectationId && state.tour?.affectationId === options.affectationId
    && Array.isArray(state.tour?.serveurPlaceIds)
    ? state.tour.serveurPlaceIds
    : null;

  if (!silencieux) {
    if (fixedOrder) setState({ loading: 'reorder', error: null });
    else setState({ loading: 'optimize', error: null, tour: null });
  }

  const capsule = silencieux ? null : afficherCapsuleActivite({
    titre: fixedOrder ? 'Enregistrement de votre ordre…' : 'Calcul de la meilleure tournée…',
    detail: `${stopsPourCalcul.length} point${stopsPourCalcul.length > 1 ? 's' : ''} · calcul avec le trafic`,
  });
  const timeout = creerTimeoutAbort(options.timeoutMs ?? 20_000);

  try {
    const settings = state.settings ?? {};
    const learned = await predictionInputs(settings, stopsPourCalcul).catch(() => ({
      serviceS: stopsPourCalcul.map(() => Number(settings.serviceS) || 1200),
      legFactors: {},
      learnedTours: 0,
    }));
    const result = await apiRequest('optimize', {
      depot: { lat: depot.lat, lng: depot.lng },
      stops: stopsPourCalcul.map((stop, index) => ({
        id: stop.id,
        label: stop.label,
        lat: stop.lat,
        lng: stop.lng,
        placeId: stop.placeId,
        serviceS: learned.serviceS[index],
        // V1.1 : durée par type (apprentissage puis Réglages) et créneau facultatif.
        service_min: stopDurationMin(stop, settings),
        window: stop.window ?? null,
      })),
      depart_at: state.departAt ?? plannedDeparture(new Date(), settings.departTime),
      service_s: learned.serviceS,
      leg_factors: learned.legFactors,
      // V1.1 : retour au dépôt « pour cette tournée seulement » + domicile (trajet retour).
      return_to_depot: state.tourReturnToDepot ?? settings.returnToDepot !== false,
      ...(settings.home ? { home: { lat: settings.home.lat, lng: settings.home.lng } } : {}),
      ...(fixedOrder ? { fixed_order: fixedOrder } : {}),
    }, { signal: timeout.signal });
    const serviceById = Object.fromEntries(stopsPourCalcul.map((stop, index) => [stop.id, learned.serviceS[index]]));
    const tour = toTourModel(result, stopsPourCalcul, { serviceById, optimal: options.optimal ?? null, depot });
    // V1.2 M4b : la tournée calculée porte son affectation (statut de la carte, sync en M5).
    tour.affectationId = typeof options.affectationId === 'string' ? options.affectationId : null;
    // V1.6 (M9) : référence des points serveur connue au moment du calcul (survit à la fermeture).
    if (Array.isArray(options.serveurPlaceIds)) {
      tour.serveurPlaceIds = options.serveurPlaceIds.map(String);
    } else if (prevServeurPlaceIds) {
      tour.serveurPlaceIds = [...prevServeurPlaceIds];
    }
    // Recette M4e : le dépôt réellement utilisé (entreprise ou téléphone) suit la
    // tournée, pour cadrer la carte sur le dépôt + tous les arrêts.
    tour.depot = depot;
    if (options.relance === true) tour.approxRetried = true;
    if (silencieux) {
      const now = getState();
      // Réponse tardive : la tournée à remplacer n'est plus à l'écran (points modifiés, recalcul).
      if (options.remplace && now.tour !== options.remplace) return null;
      if (now.liveTour || now.tourEdit || (options.affectationId && now.tour?.affectationId !== options.affectationId)) {
        return null;
      }
      // Remplace stops et tour ensemble : l'ancienne tournée est gardée intacte jusqu'ici.
      setState({
        stops: stopsPourCalcul,
        tour,
        screen: now.screen,
        highlightedStopId: null,
        fitToken: now.fitToken + 1,
        ...(fixedOrder ? {} : { optimizedTour: null }),
      });
      return tour;
    }
    await capsule.succes(fixedOrder ? 'Ordre enregistré' : 'Tournée optimisée');
    setState({
      loading: null,
      error: null,
      tour,
      screen: options.garderEcran ? getState().screen : SCREENS.TOUR,
      highlightedStopId: null,
      fitToken: state.fitToken + 1,
      ...(fixedOrder ? {} : { optimizedTour: null }),
    });
    return tour;
  } catch (error) {
    if (silencieux) return null;
    await capsule.fermer();
    // V1.7 : refus « lecture seule » reçu avec un statut ancien — ni erreur, ni « Réessayer ».
    if (error.code === 'FORFAIT_LECTURE_SEULE' && chauffeurEnPause()) {
      // La tournée déjà calculée pour ces mêmes points reste affichable.
      const avant = state.tour && (options.affectationId ?? state.tour.affectationId) === state.tour.affectationId ? state.tour : null;
      setState({ loading: null, error: null, tour: avant });
      return undefined;
    }
    const estTimeout = timeout.estTimeout() || error?.name === 'AbortError';
    if (fixedOrder) {
      setState({ loading: null });
      throw estTimeout ? new Error('Optimisation trop longue, réessayez') : error;
    }
    const details = error.details ?? null;
    const stopId = error.code === 'UNREACHABLE_ADDRESS'
      ? details?.stop_id
        ?? state.stops.find((stop) => stop.label === details?.stop_label)?.id
        ?? null
      : null;

    setState({
      screen: SCREENS.HOME,
      loading: null,
      error: {
        code: estTimeout ? 'TIMEOUT' : error.code,
        message: estTimeout ? 'Optimisation trop longue, réessayez' : error.message,
      },
      highlightedStopId: stopId,
      fitToken: stopId ? state.fitToken + 1 : state.fitToken,
    });
  } finally {
    timeout.nettoyer();
  }
}

async function deleteStop(stop, index, rowNode, removeButton) {
  // La croix pivote d'abord, puis la ligne glisse et disparaît.
  if (!prefersReducedMotion()) {
    removeButton?.classList.add('row-button--removing');
    await wait(180);
  }
  await animateRemoval(rowNode);
  setState({
    stops: currentState.stops.filter((item) => item.id !== stop.id),
    highlightedStopId: null,
    tour: null,
  });

  showToast('Adresse supprimée', {
    actionLabel: 'Annuler',
    onAction: () => {
      const restored = [...currentState.stops];
      restored.splice(Math.min(index, restored.length), 0, stop);
      setState({ stops: restored });
    },
  });
}

function findStopStatus(stop) {
  if (stop?.needsCheck || stop?.status === 'to_verify'
    || (Array.isArray(stop?.candidates) && stop.candidates.length > 1)) {
    return { text: 'Vérifier', tone: 'warning' };
  }
  return { text: 'Localisée', tone: 'success' };
}

function todayLabel() {
  const formatted = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'short',
  }).format(new Date()).replace('.', '');
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/** Carte des quatre chiffres de l'accueil (A14, DESIGN §5.1).
 *  « Départ » est modifiable et souligné dans la carte elle-même. */
function homeStats(state) {
  const courant = clockLabel(state.departAt);
  const end = state.tour?.endAtPredicted ?? null;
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
    attrs: { type: 'button', id: 'depart-time', 'aria-label': `Heure de départ ${courant}, modifier` },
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
            setState({ tour: null });
          },
        });
      },
    },
  });
  const departNode = el('span', { className: 'stat__time-wrap' }, [btn]);

  return createStats([
    { label: 'Arrêts', value: String(state.stops.length) },
    { label: 'Départ', node: departNode },
    { label: 'Distance', value: state.tour ? formatDistance(state.tour.total_distance_m) : '—' },
    { label: 'Fin prévue', value: clockLabel(state.tour?.endAtPredicted) },
  ]);
}

/** Ligne d'arrêt : glisser vers la gauche révèle « Supprimer » (geste iOS). */
function stopRow(stop, index, state) {
  const status = findStopStatus(stop);
  const { nom, adresse } = nomArret(stop);
  const highlighted = state.highlightedStopId === stop.id;
  const last = index === state.stops.length - 1;

  const remove = el('button', {
    type: 'button',
    className: 'pl-swipe__delete',
    text: 'Supprimer',
    attrs: { 'aria-label': `Supprimer ${nom}`, tabindex: '-1' },
  });

  const content = el('button', {
    type: 'button',
    className: `pl-row pl-swipe__content${highlighted ? ' is-highlighted' : ''}`,
    attrs: { 'aria-label': `${index + 1}. ${nom}, ${status.text}` },
  }, [
    badgeDot(status.tone === 'warning' ? 'warning' : 'stop', index + 1),
    el('span', { className: `pl-row__body${last ? ' pl-row__body--last' : ''}` }, [
      el('span', { className: 'pl-row__text' }, [
        // V1.1.2 D3 : ligne 1 = nom du point, ligne 2 = adresse.
        el('span', { className: 'pl-row__title', text: nom }),
        adresse ? el('span', { className: 'pl-row__sub', text: adresse }) : null,
      ]),
      el('span', { className: `pl-row__status pl-row__status--${status.tone}`, text: status.text }),
    ]),
  ]);

  const wrap = el('div', { className: 'pl-swipe' }, [remove, content]);
  let startX = 0; let startY = 0; let dx = 0; let tracking = false; let open = false;
  const setOffset = (value, animate) => {
    content.style.transition = animate ? 'transform 260ms cubic-bezier(.32,.72,0,1)' : 'none';
    content.style.transform = value ? `translateX(${value}px)` : '';
  };
  content.addEventListener('pointerdown', (event) => {
    startX = event.clientX; startY = event.clientY; dx = 0; tracking = true;
  });
  content.addEventListener('pointermove', (event) => {
    if (!tracking) return;
    const moveX = event.clientX - startX;
    const moveY = event.clientY - startY;
    if (Math.abs(moveY) > Math.abs(moveX) && Math.abs(dx) < 6) { tracking = false; return; }
    dx = Math.max(-96, Math.min(0, moveX + (open ? -88 : 0)));
    if (Math.abs(moveX) > 6) setOffset(dx, false);
  });
  const end = () => {
    if (!tracking) return;
    tracking = false;
    open = dx < -44;
    setOffset(open ? -88 : 0, true);
    if (Math.abs(dx) > 6) content.dataset.dragged = '1';
  };
  content.addEventListener('pointerup', end);
  content.addEventListener('pointercancel', end);
  content.addEventListener('click', () => {
    if (content.dataset.dragged) { delete content.dataset.dragged; return; }
    if (open) { open = false; setOffset(0, true); return; }
    setState({ highlightedStopId: stop.id, fitToken: currentState.fitToken + 1 });
  });
  remove.addEventListener('click', () => deleteStop(stop, index, wrap, null));
  return wrap;
}


/**
 * Section « TOURNÉES TYPES » de l'accueil : rangée de cartes 132 × 76 qui défile
 * horizontalement, la dernière chargée cerclée de noir, carte « + Créer » (maquette D1 V1.1).
 */
async function tourTypesSection(state, tourTypes) {
  const titleRow = el('div', { className: 'pl-tt-head' }, [
    el('span', { className: 'pl-section__title pl-tt-head__legend', text: 'Tournées types' }),
    el('button', {
      type: 'button',
      className: 'pl-tt-head__manage',
      text: 'Gérer ›',
      attrs: { 'aria-label': 'Gérer les tournées types' },
      on: { click: () => { void actionsTourType().then((m) => m.openTourTypes()); } },
    }),
  ]);

  const row = el('div', {
    className: 'pl-tt-row',
    attrs: { role: 'list', 'aria-label': 'Tournées types' },
  });
  const { resolveTourTypePlaces } = await import('../v11.js');
  for (const tourType of tourTypes) {
    const places = (await resolveTourTypePlaces(tourType)).filter(Boolean);
    const colors = [];
    for (const place of places) {
      const color = enseigneColor(place);
      if (!colors.includes(color)) colors.push(color);
    }
    const loaded = state.loadedTourType?.id === tourType.id;
    const card = el('button', {
      type: 'button',
      className: `pl-tt-chip${loaded ? ' is-loaded' : ''}`,
      attrs: {
        role: 'listitem',
        'aria-label': `Charger ${tourType.name}, ${accord(places.length, 'point')}`,
      },
      on: {
        click: async () => {
          const actions = await actionsTourType();
          const ok = await actions.confirmReplaceIfNeeded();
          if (ok) await actions.loadTourType(tourType);
        },
      },
    }, [
      el('span', { className: 'pl-tt-chip__name', text: tourType.name }),
      el('span', { className: 'pl-tt-chip__count', text: accord(places.length, 'point') }),
      el('span', { className: 'pl-tt-chip__dots', attrs: { 'aria-hidden': 'true' } },
        colors.slice(0, 4).map((color) => el('span', { className: 'pl-tt-chip__dot', style: { background: color } }))),
    ]);
    row.append(card);
  }
  const createCard = el('button', {
    type: 'button',
    className: 'pl-tt-chip pl-tt-chip--create',
    attrs: { 'aria-label': 'Créer une tournée type' },
    on: {
      click: () => {
        import('./tourtypes.js').then(({ openCreateTourTypeSheet }) => openCreateTourTypeSheet(tourTypes.length));
      },
    },
  }, [el('span', { text: '+ Créer' })]);
  row.append(createCard);

  return [
    titleRow,
    row,
    el('p', { className: 'pl-tt-hint', text: 'Touchez une tournée pour la charger et la calculer.' }),
  ];
}

/**
 * V1.2 M4b — Section « AUJOURD'HUI » : une carte par affectation du jour.
 * Groupe blanc, hauteur min 76 px, marge interne 12 px 14 px, écart 12 px ;
 * nom 17 px gras 600, sous-ligne « N points · départ HH:MM » 13 px gris,
 * pastilles d'enseigne 8 px ; à droite bouton pilule noir ou étiquette verte.
 */
/** Ouvre le détail (lecture seule) d'une tournée terminée depuis la carte « AUJOURD'HUI ». */
async function ouvrirDetailTourneeTerminee(tourneeId) {
  if (!tourneeId) return;
  try {
    const data = await apiRequest('history.detail', { id: tourneeId });
    const tour = data?.tour ?? null;
    if (tour) void import('./historique-chauffeur.js').then((m) => m.ouvrirDetailTourneeHistorique(tour));
  } catch {
    // Détail indisponible : on reste sur l'accueil (aucune erreur bloquante).
  }
}

function dayCard(affectation) {
  const etat = etatAffectation(affectation);
  const points = (affectation.places ?? []).length;
  const meta = `${points} point${points > 1 ? 's' : ''}${affectation.depart_prevu ? ` · départ ${affectation.depart_prevu}` : ''}`;

  const colors = [];
  for (const place of affectation.places ?? []) {
    const color = enseigneColor(place);
    if (!colors.includes(color)) colors.push(color);
  }

  // Cartes distinguées : tournée en cours (bordure vive + fond teinté + pulsation),
  // tournée terminée du jour (style atténué). Le titre « En cours · x/y » est conservé.
  const modificateur = etat.etat === 'encours' ? ' day-card--encours'
    : etat.etat === 'terminee' ? ' day-card--terminee' : '';

  const copy = el('span', { className: 'day-card__copy' });
  if (etat.etat === 'encours') {
    copy.append(el('span', {
      className: 'day-card__name', text: `En cours · ${etat.faits}/${etat.total}`,
      attrs: { 'aria-label': `Tournée en cours, ${etat.faits} sur ${etat.total}` },
    }));
  } else {
    copy.append(el('span', { className: 'day-card__name', text: affectation.tourtype_nom }));
  }
  copy.append(el('span', { className: 'day-card__meta', text: meta }));
  if (colors.length > 0) {
    copy.append(el('span', { className: 'day-card__dots', attrs: { 'aria-hidden': 'true' } },
      colors.slice(0, 8).map((color) => el('span', { className: 'day-card__dot', style: { background: color } }))));
  }

  let action = null;
  if (etat.etat === 'encours') {
    action = el('button', {
      type: 'button',
      className: 'day-card__pill',
      text: 'Reprendre',
      attrs: { 'aria-label': `Reprendre ${affectation.tourtype_nom}` },
      on: { click: () => void reprendreAffectation(affectation) },
    });
  } else if (etat.etat === 'rouverte') {
    // V1.3.x : tournée rouverte par le responsable → reprise là où elle s'était arrêtée.
    action = el('button', {
      type: 'button',
      className: 'day-card__pill',
      text: 'Reprendre',
      attrs: { 'aria-label': `Reprendre ${affectation.tourtype_nom}, rouverte par votre responsable` },
      on: { click: () => void reprendreTourneeRouverte(affectation) },
    });
  } else if (etat.etat === 'prevue') {
    action = el('button', {
      type: 'button',
      className: 'day-card__pill',
      text: 'Préparer',
      attrs: {
        'aria-label': `Préparer ${affectation.tourtype_nom}`,
        ...(chauffeurEnPause() ? { disabled: 'disabled' } : {}),
      },
      on: { click: () => void preparerAffectation(affectation) },
    });
  } else {
    // V1.3.x : tournée terminée en lecture seule (aucun bouton de relance).
    const heureFin = typeof etat.fin === 'string' && etat.fin.length >= 16 ? etat.fin.slice(11, 16) : '';
    action = el('span', { className: 'day-card__badge', text: heureFin ? `Terminée à ${heureFin}` : 'Terminée' });
  }

  const carte = el('div', { className: `day-card${modificateur}` }, [copy, action]);
  // Tournée terminée : au clic, ouvre son détail en historique (lecture seule) —
  // jamais l'écran de préparation ou de démarrage. Accessible au clavier.
  if (etat.etat === 'terminee' && affectation.tournee_id) {
    const tourneeId = String(affectation.tournee_id);
    carte.classList.add('day-card--ouverte');
    carte.setAttribute('role', 'button');
    carte.setAttribute('tabindex', '0');
    carte.setAttribute('aria-label', `Voir le détail de ${affectation.tourtype_nom} (terminée)`);
    const ouvrir = () => { void ouvrirDetailTourneeTerminee(tourneeId); };
    carte.addEventListener('click', ouvrir);
    carte.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        ouvrir();
      }
    });
  }
  return carte;
}

/**
 * Section « AUJOURD'HUI » de l'accueil (V1.2 M4b). Charge `tours.today`
 * au premier rendu ; l'arrivée des données re-rend l'accueil via setState.
 * Pour le chauffeur, la section remplace « TOURNÉES TYPES » (toujours affichée,
 * avec « Aucune tournée prévue aujourd'hui. » quand la liste est vide) ; pour
 * l'encadrement, elle s'ajoute au-dessus des tournées types seulement quand
 * il a lui-même une affectation.
 */
function daySection(state) {
  const remplace = getUtilisateur()?.role === 'chauffeur';
  void chargerToursAujourdhui(); // charge au premier rendu, rafraîchi si le cache a plus d'une minute
  // Correctif C4 : seule une réponse du jour s'affiche ; sans réponse, la
  // section reste « Tournées du jour indisponibles » (jamais « Aucune… »).
  // Le filtrage « aujourd'hui » est fait en SQL (tours.today → duJourChauffeur,
  // fuseau Europe/Paris). Le filtre client n'est qu'un filet de sécurité contre un
  // cache ANTÉRIEUR au correctif : il masque une affectation d'un autre jour, en
  // calculant la date en heure locale (et non en UTC) pour la frontière 23 h / 1 h.
  const liste = listeAffichable();
  const aujourdhui = liste !== null
    ? liste.filter((affectation) => affectation.date === dateDuJourLocale())
    : null;
  if (!remplace && (liste === null || aujourdhui.length === 0)) return null; // encadrement : rien sans affectation

  const container = el('div', { className: 'day-section' });
  container.append(el('div', { className: 'pl-tt-head' }, [
    el('span', { className: 'pl-section__title pl-tt-head__legend', text: `Aujourd'hui` }),
  ]));
  if (liste === null) {
    // Correctif C4 : jamais « Aucune tournée prévue » sans réponse reçue.
    container.append(el('div', { className: 'day-unavailable' }, [
      el('span', { className: 'day-unavailable__text', text: 'Tournées du jour indisponibles' }),
      el('button', {
        type: 'button',
        className: 'day-unavailable__retry',
        text: 'Réessayer',
        attrs: { 'aria-label': 'Réessayer le chargement des tournées du jour' },
        on: { click: () => void chargerToursAujourdhui(true) },
      }),
    ]));
    return container;
  }
  if (aujourdhui.length === 0) {
    container.append(el('p', { className: 'day-empty', text: "Aucune tournée prévue aujourd'hui." }));
  } else {
    container.append(el('div', { className: 'day-cards' }, aujourdhui.map((affectation) => dayCard(affectation))));
  }
  const demain = ligneDemain();
  if (demain !== '') {
    container.append(el('p', { className: 'day-tomorrow', text: demain }));
  }
  return container;
}

/** Ligne « Régler le dépôt » sous les chiffres, tant que le dépôt manque. */
function depotMissingRow() {
  return [
    el('div', { className: 'pl-group pl-group--depot' }, [
      el('button', {
        type: 'button',
        className: 'pl-vrow',
        attrs: { 'aria-label': 'Régler le dépôt' },
        on: { click: () => setState({ screen: SCREENS.SETTINGS }) },
      }, [
        el('span', { className: 'pl-set__tile pl-vrow__tile pl-set__tile--black' }, [icon('building', 16, { stroke: 2.2 })]),
        el('span', { className: 'pl-vrow__copy' }, [
          el('span', { className: 'pl-vrow__title', text: 'Régler le dépôt' }),
          el('span', { className: 'pl-vrow__sub', text: 'Point de départ de toutes vos tournées' }),
        ]),
        el('span', { className: 'pl-vrow__chevron' }, [icon('chevron', 22, { stroke: 2.2 })]),
      ]),
    ]),
  ];
}

/** Construit l'écran d'accueil à partir de l'état courant (maquette D1, V1.1). */
export function renderHome(root, state) {
  currentState = state;
  if (!state.departAt) {
    updateQuietly({ departAt: plannedDeparture(new Date(), state.settings?.departTime ?? '05:00') });
  }
  clear(root);

  const plural = (count) => (count > 1 ? 's' : '');
  const toCheck = state.stops.filter((stop) => findStopStatus(stop).tone === 'warning').length;
  // « Dépôt Gennevilliers » : ville seule (code postal reconnu ou dernier segment du libellé).
  const depotLabel = String(state.depot?.label ?? '');
  const postal = depotLabel.match(/\b\d{5}\s+([^,]+)$/);
  const depotShort = state.depot ? (postal ? postal[1].trim() : (splitLabel(depotLabel)[1] || depotLabel)) : '';
  const reducedText = state.depot
    ? `Dépôt ${depotShort} · ${toCheck > 0
      ? `${toCheck} adresse${plural(toCheck)} à vérifier`
      : `${state.stops.length} adresse${plural(state.stops.length)}`}`
    : 'Définissez d’abord le dépôt';

  const header = sheetHeader({
    title: 'Tournée',
    subtitle: `${dayLabel()} · ${state.stops.length === 0 ? 'aucun arrêt' : `${state.stops.length} arrêt${plural(state.stops.length)}`}`,
    // V1.3.2 : date du jour en rouge dans la barre de titre.
    info: dateTitre(),
    reducedSubtitle: reducedText,
    chevron: true,
  });

  const search = el('button', {
    type: 'button',
    className: 'pl-search',
    attrs: { 'aria-label': 'Rechercher une adresse' },
    on: {
      click: (event) => {
        playIconFeedback(event.currentTarget, 'btn--plus-spinning', 260);
        // V1.1 : « Ajouter un point » en popup, avec type, enseigne et créneau.
        import('../screens/addpoint.js').then(({ openAddPoint }) => openAddPoint({ context: 'day' }));
      },
    },
  }, [icon('search2', 18, { stroke: 2.2 }), el('span', { text: 'Rechercher une adresse' })]);

  // V1.1 : le dépôt quitte la liste ; « Tout effacer » reste en bas quand la liste est pleine.
  const rows = [...state.stops.map((stop, index) => stopRow(stop, index, state))];

  const notices = [];
  if (chauffeurEnPause()) {
    notices.push(el('p', { className: 'pl-vrow-note', text: MESSAGE_PAUSE, attrs: { role: 'status' } }));
  }
  if (state.error && !chauffeurEnPause()) {
    notices.push(el('div', { className: 'notice notice--error' }, [
      icon('warning', 16), el('span', { text: state.error.message }),
      el('button', {
        type: 'button',
        className: 'notice__action',
        text: 'Réessayer',
        on: { click: () => { setState({ error: null }); planTour(); } },
      }),
    ]));
  }
  if (state.offline) {
    notices.push(el('div', { className: 'notice notice--warning' }, [
      icon('offline', 16),
      el('span', { text: 'Hors ligne : la liste reste consultable, la planification est désactivée.' }),
    ]));
  }

  const content = el('div', { className: 'sheet-scroll pl-scroll' });
  const fixed = el('div', { className: 'pl-fixed' }, [homeStats(state)]);
  // V1.2 M4b (correctif A2) : le dépôt vient de l'entreprise pour le chauffeur ;
  // l'encadrement voit la ligne seulement si ni dépôt d'entreprise ni dépôt du
  // téléphone ; mode sans compte : comportement V1.1 inchangé.
  const utilisateur = getUtilisateur();
  const depotEntreprise = getEntreprise()?.reglages?.depotLat != null && getEntreprise()?.reglages?.depotLng != null;
  const montrerLigneDepot = utilisateur === null
    ? !state.depot
    : (!depotEntreprise && !state.depot && utilisateur.role !== 'chauffeur');
  if (montrerLigneDepot) {
    depotMissingRow().forEach((node) => fixed.append(node));
  }

  void (async () => {
    // V1.2 M4b : le chauffeur voit « AUJOURD'HUI » à la place des tournées types ;
    // l'encadrement voit la section au-dessus des siennes quand il a une affectation.
    const utilisateur = getUtilisateur();
    if (utilisateur?.role === 'chauffeur') {
      // Le chauffeur : « AUJOURD'HUI » à la place des tournées types (pas de « Gérer › »).
      fixed.append(daySection(state));
    } else {
      if (utilisateur !== null) {
        const sectionDuJour = daySection(state);
        if (sectionDuJour !== null) fixed.append(sectionDuJour);
      }
      // V1.2 M4b (correctif A3) : compte connecté = tournées types de l'entreprise.
      const { getTourTypesAffichage } = await import('../v11.js');
      const tourTypes = await getTourTypesAffichage();
    if (tourTypes.length > 0) {
      const section = await tourTypesSection(state, tourTypes);
      section.forEach((node) => fixed.append(node));
    } else {
      // Première utilisation : grande carte d'appel, sans « Gérer › ».
      fixed.append(el('div', { className: 'pl-section pl-tt-first-section' }, [
        el('span', { className: 'pl-section__title', text: 'Tournées types' }),
      ]));
      fixed.append(el('div', { className: 'pl-group pl-tt-first' }, [
        el('button', {
          type: 'button',
          className: 'pl-tt-first__open',
          attrs: { 'aria-label': 'Créez votre première tournée type' },
          on: { click: () => { void actionsTourType().then((m) => m.openTourTypes()); } },
        }, [
          el('span', { className: 'pl-tt-first__plus', attrs: { 'aria-hidden': 'true' } }, [icon('plus', 18, { stroke: 2.4 })]),
          el('span', { className: 'pl-tt-first__copy' }, [
            el('span', { className: 'pl-tt-first__title', text: 'Créez votre première tournée type' }),
            el('span', { className: 'pl-tt-first__sub', text: 'ou importez un fichier Excel / CSV' }),
          ]),
          el('span', { className: 'pl-vrow__chevron' }, [icon('chevron', 22, { stroke: 2.2 })]),
        ]),
      ]));
    }
    }
    fixed.append(search);

    // Contenu : liste du jour et « Tout effacer ».
    clear(content);
    notices.forEach((node) => content.append(node));
    if (rows.length > 0) {
      const listNode = listGroup(rows);
      content.append(listNode);
      content.append(el('button', {
        type: 'button',
        className: 'pl-clear-all',
        text: 'Tout effacer',
        attrs: { 'aria-label': 'Tout effacer les adresses du jour' },
        on: {
          click: async () => {
            const { confirmDialog } = await import('../ui/dialog.js');
            const ok = await confirmDialog({
              title: 'Effacer toutes les adresses ?',
              message: 'La liste du jour sera vide ; les tournées types ne sont pas touchées.',
              confirmLabel: 'Tout effacer',
              danger: true,
            });
            if (!ok) return;
            setState({ stops: [], tour: null, highlightedStopId: null });
          },
        },
      }));
    } else {
      content.append(el('p', { className: 'pl-tt-hint', text: 'ou ajoutez un point pour une tournée ponctuelle' }));
    }
  })();

  const planButton = primaryButton(state.loading === 'optimize' ? 'Calcul en cours…' : 'Planifier ma tournée', {
    iconName: 'routeLine',
    className: `btn--plan${state.loading === 'optimize' ? ' is-loading' : ''}`,
    disabled: !state.depot || state.stops.length === 0 || state.offline || Boolean(state.loading) || chauffeurEnPause(),
    onClick: () => {
      // Nouvelle tournée : le retour au dépôt repart de la valeur des Réglages.
      setState({ tourReturnToDepot: null });
      void planTour();
    },
  });

  const footer = [];
  if (state.liveTour?.status === 'in_progress') {
    // Tournée en cours : on la reprend d'ici (remplace l'ancienne icône en haut de l'écran).
    const resume = primaryButton('Reprendre la tournée', {
      iconName: 'play',
      onClick: () => setState({ screen: SCREENS.LIVE, highlightedStopId: null }),
    });
    resume.querySelector('svg')?.setAttribute('fill', 'currentColor');
    footer.push(resume);
  } else {
    if (state.tour) {
      footer.push(secondaryButton('Voir la tournée optimisée', {
        iconName: 'routeLine',
        onClick: () => setState({ screen: SCREENS.TOUR, highlightedStopId: null }),
      }));
    }
    footer.push(planButton);
  }

  const sheet = el('section', {
    className: `sheet home-sheet pl-sheet${state.depot ? '' : ' home-sheet--no-depot'}`,
    attrs: { 'aria-label': 'Détails de la tournée' },
  }, [
    header,
    fixed,
    content,
    el('div', { className: 'sheet-footer pl-footer' }, footer),
  ]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
