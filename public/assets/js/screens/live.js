import { boutonLettreVoiture } from '../lettre-voiture.js';
import { clear, el, icon } from '../ui/dom.js';
import { getPositionPanneau, initSheet, sheetHandle } from '../ui/sheet.js';
import { formatDistance, formatDuration, formatHeure24, windowLabel } from '../ui/format.js';
import { createStats } from '../ui/stats.js';
import { nextStop, recomputeTotals } from '../live-tour.js';
import { chronoTournee } from '../chauffeur-lg.js';
import { recalculateLive } from '../core/prediction.js';
import { statsEcart } from '../ui/ecart.js';
import {
  annulerArrivee, discardLiveTour, finishLiveTour, launchNavigation, leaveLiveScreen, openNavigationTo,
  markArrived, markDone, markFailed, openNavigationSettings, pauseLiveTour,
  recalculateTraffic, openLiveEditor, closeLiveEditor, saveLiveOrder, liveSplit,
  changePauseReason, resumeLiveTour,
} from '../live-actions.js';
import { SCREENS, getState, setState } from '../state.js';
import { getConfigLivraison } from '../auth.js';
import { evaluateOrder, sameOrder } from '../tour-reorder.js';
import { attachDrag, gripButton } from '../ui/reorder-list.js';
import { loadNavProvider } from '../storage.js';
import { estChargementRequisNonValide } from '../livraison/chargement.js';
import { ouvrirFeuilleLivraison, protocolePourArret } from '../livraison/feuille-livraison.js';
import { iconeLv } from '../livraison/ui.js';
import { fitCurrentBounds } from '../map.js';
import { nomArret } from '../v11.js';
import { cityOf, primaryButton, secondaryButton, sectionTitle, sheetHeader, splitLabel, stopLabelContent } from '../ui/clarte.js';
import { libelleTypePoint, derouleActif, libelleActivite } from '../activite-config.js';

/** Recadre la carte quand l'animation d'entrée du panneau est finie : la géométrie est alors stable. */
function fitAfterEntryAnimation() {
  const screen = document.getElementById('live-screen');
  if (!screen) return;
  let done = false;

  const finish = () => {
    if (done) return;
    done = true;
    screen.removeEventListener('animationend', onEnd);
    if (document.body.dataset.screen !== 'live' || screen.hidden) return;
    fitCurrentBounds();
  };
  const onEnd = (event) => {
    if (event.target === screen && event.animationName === 'screen-in') finish();
  };

  screen.addEventListener('animationend', onEnd);
  // Sans animation (mouvement réduit), deux images suffisent pour mesurer l'état stable.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!done && screen.getAnimations().every((animation) => animation.playState === 'finished')) finish();
  }));
}

window.addEventListener('prime:screen-change', (event) => {
  const ecran = event.detail?.screen;
  if (ecran === 'live') {
    // V1.29 retouche 2 : entrée sur l'écran → la clé de rendu change → la
    // fenêtre sera reconstruite une fois (initSheet rappelé).
    entreesSurEcranLive += 1;
    fitAfterEntryAnimation();
    // Les valeurs viennent d'être rendues : la première mise à jour aura lieu
    // 60 s plus tard (pas d'immédiate à l'entrée).
    demarrMinuterieValeurs(false);
  } else {
    // V1.29 retouche 1 : on quitte l'écran → minuterie arrêtée.
    arretMinuterieValeurs();
  }
});

function clock(iso) {
  if (!iso) return '—';
  return formatHeure24(iso) || '—';
}

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}

/** Libellé de l'application de navigation choisie (DESIGN §5.3). */
function providerLabel() {
  const saved = loadNavProvider(environment());
  if (saved === 'waze') return 'Waze';
  if (saved === 'apple') return 'Plans';
  if (saved === 'google') return 'Google Maps';
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'Plans' : 'Google Maps';
}

function statusBadge(status) {
  if (status === 'completed') {
    return el('span', { className: 'badge badge--optimized' }, [
      icon('check', 13), document.createTextNode('Terminée'),
    ]);
  }
  return el('span', { className: 'badge' }, [
    icon('route', 13), document.createTextNode('En cours'),
  ]);
}

function stopState(stop) {
  if (stop.status === 'done') return 'done';
  if (stop.status === 'failed') return 'failed';
  if (stop.status === 'skipped') return 'skipped';
  return 'pending';
}

/**
 * Les trois chiffres de l'écran live (prochain arrêt, fin, écart), calculés depuis
 * la prévision courante. V1.29 retouche 1 : partagé entre la construction
 * (createStats) et le rafraîchissement de 60 s — les deux doivent rester identiques.
 */
function itemsStatsLive(tour, forecast) {
  const current = nextStop(tour);
  // V1.28 lot 4 : sans prévision exploitable, « Écart · — » — jamais
  // « À l'heure · 0 min » par défaut (fin « — » déjà gérée plus bas).
  const { label: diffLabel, value: diffValue, tone: diffTone } = statsEcart(forecast);
  // Plus d'arrêt : l'arrivée prévue est celle au dépôt (maintenant + dernier tronçon).
  const lastLeg = (tour.plan?.legs ?? []).at(-1);
  const depotEta = !current && tour.status !== 'completed' && lastLeg
    ? new Date(Date.now() + Number(lastLeg.duration_s ?? lastLeg.durationS ?? 0) * 1000).toISOString()
    : null;
  const nextArrival = depotEta ? `~${clock(depotEta)}` : !current || tour.status === 'completed'
    ? '—'
    : current.status === 'arrived' ? clock(current.arrivedAt) : `~${clock(forecast?.etaAt?.[current.id])}`;

  return [
    { label: current?.status === 'arrived' ? 'Arrivé à' : 'Arrivée prévue', value: nextArrival },
    { label: 'Fin prévue', value: forecast?.endAt ? `~${clock(forecast.endAt)}` : depotEta ? `~${clock(depotEta)}` : '—' },
    { label: diffLabel, value: diffValue, tone: diffTone },
  ];
}

/** Écart affiché par rapport à la prévision figée au départ (maquette D2). */
function predictionStats(tour, forecast) {
  return createStats(itemsStatsLive(tour, forecast));
}

/** Bouton d'action : icône au-dessus du libellé (64 px), désactivé = estompé. */
function actionButton(label, { variant, glyph, disabled, disabledHint, onActivate, iconOptions = {} } = {}) {
  const node = el('button', {
    type: 'button',
    className: `pl-action pl-action--${variant}${disabled ? ' is-disabled' : ''}`,
    attrs: { 'aria-disabled': disabled ? 'true' : 'false', 'aria-label': label, title: disabled ? disabledHint : label },
  }, [icon(glyph, 22, iconOptions), el('span', { text: label })]);
  if (disabled) node.addEventListener('click', (event) => event.preventDefault());
  else node.addEventListener('click', onActivate);
  return node;
}

/** Les quatre boutons sur une seule ligne. « Échec » est possible dès « En route ». */
function actionsRow(stop, tour) {
  const arrived = stop.status === 'arrived';
  const settled = ['done', 'failed', 'skipped'].includes(stop.status);
  const aProtocole = Boolean(protocolePourArret(stop));
  const chargementBloque = !settled && estChargementRequisNonValide(tour);
  const goBtn = actionButton('Y aller', {
    variant: 'go', glyph: 'navigate', iconOptions: { fill: true },
    disabled: settled, disabledHint: 'Arrêt déjà traité',
    onActivate: () => void launchNavigation(stop.id),
  });
  if (chargementBloque) {
    goBtn.style.opacity = '0.5';
    const labelSpan = goBtn.querySelector('span');
    if (labelSpan) labelSpan.prepend(iconeLv('cadenas', { taille: 14 }), ' ');
  }
  const arriveeDesactive = settled || (arrived && !aProtocole);
  const rangee = el('div', { className: 'pl-actions' }, [
    goBtn,
    actionButton('Arrivé', {
      variant: 'plain', glyph: 'pinOutline', iconOptions: { stroke: 2 },
      disabled: arriveeDesactive,
      disabledHint: arrived ? 'Déjà enregistrée' : 'Arrêt déjà traité',
      onActivate: () => (arrived && aProtocole ? void ouvrirFeuilleLivraison(stop) : void markArrived(stop.id)),
    }),
    aProtocole ? null : actionButton('Terminé', {
      variant: 'done', glyph: 'checkCircle', iconOptions: { stroke: 2.4 },
      disabled: !arrived, disabledHint: 'Disponible après Arrivé',
      onActivate: () => markDone(stop.id),
    }),
    actionButton('Échec', {
      variant: 'fail', glyph: 'xCircle', iconOptions: { stroke: 2.4 },
      disabled: settled, disabledHint: 'Arrêt déjà traité',
      onActivate: () => void markFailed(stop.id),
    }),
  ]);
  if (!arrived || settled) return rangee;
  return el('div', { className: 'pl-actions-wrap' }, [
    rangee,
    el('button', {
      type: 'button',
      className: 'pl-cancel-arrive',
      text: 'Annuler l’arrivée',
      on: { click: () => void annulerArrivee(stop.id) },
    }),
  ]);
}

/** Durée et distance du tronçon vers le prochain arrêt, depuis le plan. */
function legStats(tour, stopId) {
  const order = tour.plan?.order ?? [];
  const legs = tour.plan?.legs ?? [];
  const index = order.indexOf(stopId);
  const leg = legs[index];
  if (!leg) return null;
  return {
    durationS: Number(leg.duration_s ?? leg.durationS),
    distanceM: Number(leg.distance_m ?? leg.distanceM),
  };
}

/** Bloc « Prochain arrêt » : rouge, adresse 24 px, temps et distance à droite. */
function nextStopHead(stop, tour, position) {
  const stats = legStats(tour, stop.id) ?? {};
  const durationS = Number(stats.durationS);
  const distanceM = Number(stats.distanceM);
  const hasStats = Number.isFinite(durationS) && Number.isFinite(distanceM);
  // « en route depuis » : dernier départ connu (navigation, arrêt précédent ou début de tournée).
  const previous = tour.stops
    .map((item) => item.doneAt ?? item.failedAt ?? item.skippedAt)
    .filter(Boolean)
    .sort()
    .pop();
  const leftAt = stop.navLaunchedAt ?? previous ?? tour.startedAt;
  const since = stop.status === 'arrived'
    ? `arrivé à ${clock(stop.arrivedAt)}`
    : leftAt ? `en route depuis ${clock(leftAt)}` : 'à venir';

  const bloc = el('div', { className: 'pl-next' }, [
    el('div', { className: 'pl-next__main' }, [
      el('span', { className: 'pl-next__eyebrow', text: `Prochain arrêt · ${position} sur ${tour.stops.length}` }),
      el('h2', { className: 'pl-next__address', attrs: { title: nomArret(stop).nom } }, [
        numeroEtiquette(stop) ? el('span', { className: `pl-next__tag${numeroEtiquette(stop) === 'B' ? ' pl-next__tag--b' : ''}`, text: numeroEtiquette(stop) }) : null,
        document.createTextNode(nomArret(stop).nom),
      ]),
      el('span', { className: 'pl-next__sub', text: [nomArret(stop).adresse, since].filter(Boolean).join(' · ') }),
    ]),
    el('div', { className: 'pl-next__side' }, [
      el('strong', { className: 'pl-next__time', text: hasStats ? formatDuration(durationS) : '—' }),
      el('span', { className: 'pl-next__distance', text: hasStats ? formatDistance(distanceM) : '' }),
    ]),
  ]);
  if (stop.status === 'arrived' && protocolePourArret(stop)) {
    bloc.style.cursor = 'pointer';
    bloc.addEventListener('click', () => void ouvrirFeuilleLivraison(stop));
  }
  return bloc;
}

/** Fin de parcours : prochaine étape = retour au dépôt (DESIGN §5.3, demande client). */
function depotHead(tour) {
  const [street, city] = splitLabel(tour.depot?.label ?? 'Dépôt');
  const depotLng = tour.depot?.lon ?? tour.depot?.lng;
  const lastLeg = (tour.plan?.legs ?? []).at(-1);
  const durationS = Number(lastLeg?.duration_s ?? lastLeg?.durationS);
  const distanceM = Number(lastLeg?.distance_m ?? lastLeg?.distanceM);
  return el('div', { className: 'pl-next' }, [
    el('div', { className: 'pl-next__main' }, [
      el('span', { className: 'pl-next__eyebrow', text: 'Tous les arrêts sont traités · retour au dépôt' }),
      el('h2', { className: 'pl-next__address', attrs: { title: tour.depot?.label ?? '' }, text: street || 'Dépôt' }),
      el('span', { className: 'pl-next__sub', text: city }),
    ]),
    Number.isFinite(durationS) && Number.isFinite(depotLng) ? el('div', { className: 'pl-next__side' }, [
      el('strong', { className: 'pl-next__time', text: formatDuration(durationS) }),
      el('span', { className: 'pl-next__distance', text: Number.isFinite(distanceM) ? formatDistance(distanceM) : '' }),
    ]) : null,
  ]);
}

/** « Y aller » vers le dépôt + « Fin de tournée », sur une ligne. */
function depotActions(tour) {
  const lat = Number(tour.depot?.lat);
  const lng = Number(tour.depot?.lon ?? tour.depot?.lng);
  const depotConfigure = Number.isFinite(lat) && Number.isFinite(lng);
  const go = el('button', {
    type: 'button',
    className: 'pl-btn pl-btn--primary',
    attrs: { disabled: !depotConfigure },
    on: { click: () => openNavigationTo(lat, lng) },
  }, [icon('navigate', 19, { fill: true }), document.createTextNode('Y aller au dépôt')]);
  const actions = [go];
  if (!depotConfigure) {
    // Jamais grisé sans explication : le dépôt n'a pas d'adresse configurée.
    actions.push(el('p', { className: 'pl-depot-missing', text: 'Adresse du dépôt non configurée' }));
  }
  return el('div', { className: 'pl-depot-actions' }, actions);
}

/** Une ligne de la liste « Tous les arrêts ». */
function stopLine(stop, { active, eta, tour }) {
  const state = stopState(stop);
  let dot; let right; let tone = '';
  if (state === 'done') {
    dot = el('span', { className: 'pl-dot pl-dot--done pl-dot--sm', attrs: { 'aria-label': `Arrêt ${stop.order} livré` } }, [icon('check2', 13, { stroke: 3 })]);
    right = `${libelleActivite('fait_singulier', 'Livrée')} ${clock(stop.doneAt)}`; tone = 'success';
  } else if (state === 'failed') {
    dot = el('span', { className: 'pl-dot pl-dot--failed pl-dot--sm', attrs: { 'aria-label': `Arrêt ${stop.order} en échec` } }, [icon('close', 12, { stroke: 3 })]);
    right = `Échec ${clock(stop.failedAt ?? stop.doneAt)}`; tone = 'danger';
  } else if (state === 'skipped') {
    dot = el('span', { className: 'pl-dot pl-dot--skipped pl-dot--sm', text: '–' });
    right = 'Non visité';
  } else if (active) {
    dot = el('span', { className: 'pl-dot pl-dot--stop pl-dot--sm', text: String(stop.order) });
    right = stop.status === 'arrived' ? `Arrivé ${clock(stop.arrivedAt)}` : 'En route'; tone = 'stop';
  } else {
    dot = el('span', { className: 'pl-dot pl-dot--next pl-dot--sm', text: String(stop.order) });
    right = eta ? `~${clock(eta)}` : '';
  }
  const struck = ['done', 'failed', 'skipped'].includes(state);
  return el('div', {
    className: `pl-order pl-live-row${active ? ' is-active' : ''}`,
    // V1.4 : toucher un arrêt livré/échec ouvre la fiche, un arrêt en cours rouvre la feuille.
    on: {
      click: () => {
        if (stop.status === 'arrived' && protocolePourArret(stop)) {
          void ouvrirFeuilleLivraison(stop);
          return;
        }
        if ((state === 'done' || state === 'failed') && protocolePourArret(stop)) {
          void import('../livraison/fiche.js').then((m) =>
            m.ouvrirFicheLivraison({ arretId: stop.id, stop, tour }));
          return;
        }
        void import('../point-sheet.js').then((module) => module.openPointSheet(stop));
      },
    },
    attrs: active ? { 'aria-current': 'step' } : {},
  }, [
    dot,
    el('div', { className: 'pl-order__body' }, [
      el('div', {
        className: `pl-order__label${struck ? ' is-struck' : ''}${active ? ' is-strong' : ''}`,
        attrs: { title: nomArret(stop).nom },
      }, stopLabelContent(nomArret(stop).adresse, nomArret(stop).nom, numeroEtiquette(stop), true)),
      el('span', { className: `pl-live-row__state${tone ? ` pl-live-row__state--${tone}` : ''}`, text: right }),
      stop.status === 'arrived'
        ? el('button', {
          type: 'button',
          className: 'pl-cancel-arrive pl-cancel-arrive--row',
          text: 'Annuler l’arrivée',
          on: {
            click: (ev) => {
              ev.stopPropagation();
              void annulerArrivee(stop.id);
            },
          },
        })
        : null,
      el('span', { className: 'pl-live-row__sync', attrs: { style: 'display:inline-flex;align-items:center;flex:none' } }),
    ]),
  ]);
}

/* ===== V1.29 : rendu conditionnel de la fenêtre « Tournée en cours » =====
   Seules la tournée en cours et l'édition d'ordre affichée méritent une
   reconstruction : tout autre setState (connectivité, synchro, réglages…)
   laisse la fenêtre intacte — position, défilement et chiffres intacts.
   Retouche 2 : le compteur d'entrées sur l'écran (prime:screen-change, émis par
   app.js avant chaque rendu du nouvel écran) fait partie de la clé — à chaque
   entrée sur l'écran la fenêtre est reconstruite UNE fois (initSheet rappelé,
   donc activeSheet, --sheet-visible-height et marges de la carte corrects) ;
   tant qu'on reste, la règle actuelle s'applique. */

let derniereCleRenduLive = null;
let entreesSurEcranLive = 0;

function cleDeRenduLive(state) {
  return [entreesSurEcranLive, state.liveTour, state.liveEdit, derouleActif()];
}

window.addEventListener('pl:livraison-config', () => {
  if (getState().screen !== 'live') return;
  const root = document.getElementById('live-screen');
  if (root) renderLive(root, getState());
});

function memeCleRendu(a, b) {
  return Array.isArray(a) && Array.isArray(b)
    && a.length === b.length
    && a.every((valeur, index) => valeur === b[index]);
}

/* ===== V1.29 retouche 1 : valeurs qui dépendent de l'heure =====
   Tant que l'écran est affiché ET la page visible, une minuterie de 60 s
   réécrit uniquement les textes concernés (cartes de chiffres, heures de la
   liste) SANS reconstruire la fenêtre : pas d'initSheet rappelé (donc pas de
   doublons d'écouteurs), position du panneau et défilement intacts. */

const INTERVALLE_VALEURS_MS = 60000;
let minuterieValeursLive = 0;
// Nœuds capturés au dernier rendu de la fenêtre principale : { tour, cartes,
// lignesEta, depotEta }. Mis à null dès qu'une autre variante est rendue.
let refsTemporelles = null;

function arretMinuterieValeurs() {
  window.clearInterval(minuterieValeursLive);
  minuterieValeursLive = 0;
}

/** Réécrit une carte de chiffres exactement comme createStats le construit. */
function majCarteStat(carte, item) {
  if (!carte) return;
  const label = carte.querySelector('.stat__label');
  const valeur = carte.querySelector('.stat__value');
  if (label) {
    label.textContent = String(item.label ?? '');
    label.setAttribute('title', String(item.label ?? ''));
  }
  if (!valeur) return;
  const texte = String(item.value ?? '—');
  valeur.textContent = texte;
  valeur.className = `stat__value${item.tone ? ` stat__value--${item.tone}` : ''}`;
  valeur.dataset.n = String(Math.max(4, texte.length));
  valeur.style.setProperty('--n', valeur.dataset.n);
  valeur.setAttribute('title', texte);
}

function rafraichirValeursTemporelles() {
  if (document.visibilityState === 'hidden') return;
  if (getState().screen !== 'live' || !refsTemporelles) return;
  const { tour, cartes, lignesEta, depotEta } = refsTemporelles;
  // La tournée capturée est celle affichée : toute action terrain la remplace
  // et reconstruit la fenêtre (nouvelles références capturées au rendu).
  const forecast = recalculateLive(tour);
  const items = itemsStatsLive(tour, forecast);
  const rangsCartes = cartes.querySelectorAll?.('.stat') ?? [];
  items.forEach((item, index) => majCarteStat(rangsCartes[index], item));
  const current = nextStop(tour);
  for (const [stopId, span] of lignesEta) {
    if (!span) continue;
    const stop = tour.stops.find((item) => item.id === stopId);
    if (!stop || ['done', 'failed', 'skipped'].includes(stop.status)) continue;
    if (stop.id === current?.id) continue; // « En route » / « Arrivé à » : horaires absolus
    const eta = forecast?.etaAt?.[stop.id] ?? stop.etaAt;
    span.textContent = eta ? `~${clock(eta)}` : '';
  }
  if (depotEta) depotEta.textContent = forecast?.endAt ? `~${clock(forecast.endAt)}` : '';
}

function demarrMinuterieValeurs(miseAJourImmediante) {
  arretMinuterieValeurs();
  if (miseAJourImmediante) rafraichirValeursTemporelles();
  // Minuterie active seulement page visible ; arrêtée sinon (visibilitychange).
  if (document.visibilityState !== 'hidden') {
    minuterieValeursLive = window.setInterval(rafraichirValeursTemporelles, INTERVALLE_VALEURS_MS);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') {
    arretMinuterieValeurs();
    return;
  }
  // Retour au premier plan : reprise de la minuterie avec une mise à jour immédiate.
  if (getState().screen === 'live') demarrMinuterieValeurs(true);
});

/** Construit l'écran « Tournée en cours » (maquette D2). */
/** Numéro du magasin pour l'étiquette ; « B » pour une boutique sans numéro. */
function numeroEtiquette(stop) {
  const num = String(stop?.numero ?? '').trim();
  if (num) return num;
  return stop?.type === 'boutique' ? 'B' : '';
}

export function renderLive(root, state) {
  const cle = cleDeRenduLive(state);
  // Clé identique et fenêtre déjà présente : on ne touche pas au DOM.
  if (memeCleRendu(cle, derniereCleRenduLive) && root.children?.length) return;
  derniereCleRenduLive = cle;
  // Toute reconstruction repart de références neuves ; les branches sans fenêtre
  // principale (pause, édition, aucune tournée) laissent null : la minuterie
  // de 60 s ne fait alors rien.
  refsTemporelles = null;

  // Quand une reconstruction est nécessaire, le cran du panneau et le défilement
  // de la liste d'avant sont conservés.
  const positionAvant = getPositionPanneau();
  const scrollTopAvant = root.querySelector?.('.sheet-scroll')?.scrollTop ?? 0;

  clear(root);

  if (!state.liveTour) {
    root.append(el('section', { className: 'sheet live-sheet pl-sheet' }, [
      el('div', { className: 'sheet-scroll pl-scroll' }, [
        el('p', { className: 'home-sheet__intro', text: 'Aucune tournée en cours.' }),
      ]),
      el('div', { className: 'sheet-footer pl-footer' }, [
        el('button', { type: 'button', className: 'pl-btn pl-btn--primary', text: 'Retour à l’accueil', on: { click: leaveLiveScreen } }),
      ]),
    ]));
    return;
  }

  if (state.liveEdit && state.liveTour.status === 'in_progress') {
    renderLiveEditor(root, state, positionAvant);
    return;
  }

  // V1.1 L7 : pendant la pause, la tournée devient l'écran « En pause ».
  if (state.liveTour.status === 'paused') {
    renderPaused(root, state, positionAvant);
    return;
  }

  const tour = recomputeTotals(state.liveTour);
  const current = nextStop(tour);
  const position = current ? tour.stops.findIndex((stop) => stop.id === current.id) + 1 : 0;
  const settled = tour.stops.filter((stop) => ['done', 'failed', 'skipped'].includes(stop.status)).length;
  const forecast = recalculateLive(tour);

  const activiteActive = derouleActif();
  let badgeSync = null;
  if (activiteActive) {
    badgeSync = el('button', {
      type: 'button',
      className: 'lv-sync-pill',
      attrs: { 'aria-label': 'Voir les envois' },
      on: {
        click: () => {
          setState({ screen: SCREENS.ENVOIS });
        },
      },
    });
    badgeSync.hidden = true;
  }

  const header = sheetHeader({
    title: tour.tourTypeName ?? 'Tournée',
    badge: badgeSync,
    info: chronoTournee(tour),
  });
  const pausePill = tour.status === 'in_progress'
    ? el('button', {
      type: 'button',
      className: 'pl-pause-pill',
      attrs: { 'aria-label': 'Mettre la tournée en pause' },
      on: { click: () => void pauseLiveTour('Déjeuner') },
    }, [
      // V1.1.1 C5 : pilule texte seule, sans pastille verte.
      el('span', { text: '❚❚ Pause' }),
    ])
    : null;

  const delayMin = Math.round((Number(tour.plan?.traffic?.delayS ?? tour.trafficDelayS) || 0) / 60);
  const liveTraffic = Boolean(tour.plan?.traffic?.used);
  // V1.29 retouche 1 : la grille de chiffres est capturée pour la minuterie de 60 s.
  const cartesStats = predictionStats(tour, forecast);
  const controls = el('div', { className: 'pl-fixed pl-fixed--always' }, [
    current ? nextStopHead(current, tour, position) : depotHead(tour),
    el('div', { className: 'pl-open-only' }, [cartesStats]),
    current ? actionsRow(current, tour) : depotActions(tour),
    el('div', { className: 'pl-navrow' }, [
      el('span', { className: 'pl-navrow__app' }, [
        document.createTextNode(`${providerLabel()} · `),
        el('button', { type: 'button', className: 'pl-link', text: 'Changer', on: { click: openNavigationSettings } }),
      ]),
      el('button', {
        type: 'button',
        className: `pl-traffic pl-traffic--button${liveTraffic ? '' : ' pl-traffic--off'}`,
        attrs: { 'aria-label': 'Recalculer avec le trafic actuel' },
        on: { click: (event) => void recalculateTraffic(event.currentTarget) },
      }, [
        icon('refresh2', 14, { stroke: 2.4 }),
        document.createTextNode(liveTraffic ? `+${delayMin} min trafic · Recalculer` : 'Recalculer avec le trafic'),
      ]),
    ]),
    liveSection(tour, settled),
  ]);

  // V1.29 retouche 1 : les lignes « ~HH:MM » sont capturées (par identifiant
  // d'arrêt) pour la minuterie de 60 s.
  const lignesEta = new Map();
  const lignesSync = new Map();
  const rows = tour.stops.map((stop) => {
    const ligne = stopLine(stop, {
      active: stop.id === current?.id,
      eta: forecast?.etaAt?.[stop.id] ?? stop.etaAt,
      tour,
    });
    lignesEta.set(stop.id, ligne.querySelector('.pl-live-row__state'));
    const syncSlot = ligne.querySelector('.pl-live-row__sync');
    if (syncSlot) {
      syncSlot.hidden = true;
      lignesSync.set(stop.id, syncSlot);
    }
    return ligne;
  });

  if (activiteActive && badgeSync) {
    const majEtatEnvois = () => {
      void import('../livraison/etat-envois.js').then((m) => m.lireEtatEnvois(tour)).then((etat) => {
        if (!badgeSync.isConnected) return;
        const n = etat.photos + etat.operations;
        if (etat.refus > 0) {
          badgeSync.textContent = `! ${etat.refus}`;
          badgeSync.style.background = 'rgba(255,59,48,.14)';
          badgeSync.style.color = '#C2312B';
        } else if (!etat.enLigne) {
          badgeSync.textContent = `Hors ligne · ${n}`;
          badgeSync.style.background = 'rgba(255,149,0,.16)';
          badgeSync.style.color = '#9A5200';
        } else if (n > 0) {
          badgeSync.textContent = `↑ ${n}`;
          badgeSync.style.background = 'rgba(10,132,255,.14)';
          badgeSync.style.color = '#0A6CE0';
        } else {
          badgeSync.textContent = '✓ Envoyé';
          badgeSync.style.background = 'rgba(52,199,89,.16)';
          badgeSync.style.color = '#1E6B32';
        }
        badgeSync.hidden = false;

        for (const [stopId, slot] of lignesSync.entries()) {
          if (!slot.isConnected) continue;
          const info = etat.parArret.get(stopId);
          const st = info?.etat || 'rien';
          slot.replaceChildren();
          if (st === 'en_cours') {
            const ico = iconeLv('fleche-haut', { taille: 14, couleur: '#0A84FF', epaisseur: 2.4, ariaLabel: 'Envoi en cours' });
            ico.classList.add('lv-sync-arrow');
            slot.append(ico);
            slot.hidden = false;
          } else if (st === 'en_attente') {
            slot.append(iconeLv('pause', { taille: 14, couleur: '#FF9500', epaisseur: 2.4, ariaLabel: "En attente d'envoi" }));
            slot.hidden = false;
          } else if (st === 'refuse') {
            slot.append(iconeLv('alerte', { taille: 14, couleur: '#FF3B30', epaisseur: 2.2, ariaLabel: 'Envoi refusé' }));
            slot.hidden = false;
          } else {
            slot.hidden = true;
          }
        }
      }).catch(() => {});
    };
    if (window._plLivSyncHandler) window.removeEventListener('pl-livraison-sync', window._plLivSyncHandler);
    window._plLivSyncHandler = majEtatEnvois;
    window.addEventListener('pl-livraison-sync', majEtatEnvois);
    requestAnimationFrame(majEtatEnvois);
  } else if (window._plLivSyncHandler) {
    window.removeEventListener('pl-livraison-sync', window._plLivSyncHandler);
    window._plLivSyncHandler = null;
  }
  let ligneDepotEta = null;
  if (tour.depot) {
    const city = cityOf(tour.depot.label);
    const ligneRetour = el('div', { className: 'pl-order' }, [
      el('span', { className: 'pl-tile pl-tile--sm' }, [icon('houseFill', 12, { fill: true })]),
      el('div', { className: 'pl-order__body pl-order__body--last' }, [
        el('div', { className: 'pl-order__label' }, [
          document.createTextNode('Retour au dépôt '),
          city ? el('span', { className: 'pl-order__city', text: city }) : null,
        ]),
        el('span', { className: 'pl-live-row__state', text: forecast?.endAt ? `~${clock(forecast.endAt)}` : '' }),
      ]),
    ]);
    ligneDepotEta = ligneRetour.querySelector('.pl-live-row__state');
    rows.push(ligneRetour);
  }

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [el('div', { className: 'pl-group' }, rows)]);
  if (tour.status === 'in_progress') {
    // « ❚❚ Pause » et « Fin de tournée » côte à côte, sous la liste.
    content.append(el('div', { className: 'ch-live-end' }, [
      pausePill,
      el('button', {
        type: 'button',
        className: 'pl-btn pl-btn--finish',
        text: 'Fin de tournée',
        on: { click: () => void finishLiveTour() },
      }),
    ]));
  }

  const sheet = el('section', {
    className: 'sheet live-sheet pl-sheet',
    attrs: { 'aria-label': 'Tournée en cours' },
  }, [header, controls, content, el('div', { className: 'pl-safe' })]);
  sheet.dataset.reducedHeight = current ? '262' : '200';

  initSheet(sheet, { header, scroller: content, position: positionAvant });
  root.append(sheet);
  // V1.29 : la liste garde son défilement (elle était remise en haut à chaque
  // rendu) ; premier affichage d'une tournée, scrollTopAvant vaut 0.
  if (scrollTopAvant > 0) content.scrollTop = scrollTopAvant;
  // V1.29 retouche 1 : références capturées pour le rafraîchissement de 60 s.
  refsTemporelles = { tour, cartes: cartesStats, lignesEta, depotEta: ligneDepotEta };
}


/* ===== Réorganiser pendant la tournée (validé le 29/11/2026) ===== */

let liveScrollTop = 0;
let previousLiveOrder = null;

/** Titre « Tous les arrêts · x/n » + bouton « ⇅ Réorganiser » (au moins 2 arrêts restants). */
function liveSection(tour, settled) {
  const lettre = boutonLettreVoiture({ type: 'tournee', tourneeId: tour.id ?? null, affectationId: tour.affectationId ?? null });
  const enrichir = (noeud) => (lettre ? el('div', {}, [noeud, el('div', { className: 'lv-ligne-bouton' }, [lettre])]) : noeud);
  const canEdit = tour.status === 'in_progress' && liveSplit(tour).movable.length > 1;
  if (!canEdit) return enrichir(sectionTitle(`Tous les arrêts · ${settled}/${tour.stops.length}`, '« ~ » estimé avec trafic'));
  return enrichir(el('div', { className: 'pl-section pl-section--reorder' }, [
    el('div', { className: 'pl-section__stack' }, [
      el('span', { className: 'pl-section__title', text: `Tous les arrêts · ${settled}/${tour.stops.length}` }),
      el('span', { className: 'pl-section__aside pl-section__aside--left', text: '« ~ » estimé avec trafic' }),
    ]),
    el('button', {
      className: 'pl-reorder-btn',
      attrs: { type: 'button' },
      on: { click: () => { liveScrollTop = 0; previousLiveOrder = null; openLiveEditor(); } },
    }, [icon('reorder', 16, { stroke: 2.2 }), document.createTextNode('Réorganiser')]),
  ]));
}

/** Évaluation locale d'un ordre des arrêts restants, recalée sur la fin prévue actuelle. */
function liveEvaluation(tour, order, initial) {
  const split = liveSplit(tour);
  const pseudo = {
    order: Array.isArray(tour.plan?.order) && tour.plan.order.length ? tour.plan.order : tour.stops.map((stop) => stop.id),
    matrix: tour.plan?.matrix ?? null,
    serviceById: Object.fromEntries(tour.stops.map((stop) => [stop.id, Number(stop.serviceSPredicted) || 1200])),
  };
  const arrived = split.locked.find((stop) => stop.status === 'arrived');
  const now = Date.now();
  const left = arrived?.arrivedAt
    ? Math.max(0, (Number(arrived.serviceSPredicted) || 1200) * 1000 - (now - Date.parse(arrived.arrivedAt)))
    : 0;
  const ctx = { depot: tour.depot, stops: tour.stops, departAt: new Date(now + left).toISOString(), originId: split.originId };
  const next = evaluateOrder(pseudo, order, ctx);
  const base = evaluateOrder(pseudo, initial, ctx);
  // Fin affichée = fin prévue actuelle (écran Tournée en cours) + écart entre les deux ordres.
  const forecast = recalculateLive(tour);
  const shiftMs = Date.parse(next.endAt) - Date.parse(base.endAt);
  const currentEnd = Date.parse(forecast?.endAt ?? base.endAt);
  const offset = Number.isFinite(currentEnd) ? currentEnd - Date.parse(base.endAt) : 0;
  const eta = Object.fromEntries(Object.entries(next.eta).map(([id, at]) => [id, new Date(Date.parse(at) + offset).toISOString()]));
  return {
    ...next,
    eta,
    endAt: new Date(Date.parse(next.endAt) + offset).toISOString(),
    currentEnd: Number.isFinite(currentEnd) ? new Date(currentEnd).toISOString() : base.endAt,
    deltaMin: Math.round(shiftMs / 60000),
    deltaM: next.distanceM - base.distanceM,
    split,
  };
}

function lockTail() {
  return el('span', { className: 'pl-order__lock', attrs: { 'aria-label': 'Position fixe', role: 'img' } }, [icon('lock', 15, { stroke: 2.2 })]);
}

/** Écran « Tournée en cours · Réorganiser » : seuls les arrêts restants bougent. */
function renderLiveEditor(root, state, positionAvant = null) {
  const tour = recomputeTotals(state.liveTour);
  const edit = state.liveEdit;
  const evaluation = liveEvaluation(tour, edit.order, edit.initial);
  const { locked } = evaluation.split;
  const arrived = locked.find((stop) => stop.status === 'arrived');
  const changed = new Set(previousLiveOrder ? edit.order.filter((id, index) => previousLiveOrder[index] !== id) : []);
  previousLiveOrder = [...edit.order];
  const unchanged = sameOrder(edit.order, edit.initial);

  const header = sheetHeader({
    title: 'Réorganiser',
    subtitle: arrived ? 'Arrêts restants · après l’arrêt en cours' : 'Arrêts restants · départ de votre position',
  });

  const sign = (value) => (value > 0 ? '+' : value < 0 ? '−' : '');
  const km = `${sign(evaluation.deltaM)}${(Math.abs(evaluation.deltaM) / 1000).toFixed(1).replace('.', ',')} km`;
  const pill = unchanged || (evaluation.deltaMin === 0 && Math.abs(evaluation.deltaM) < 100)
    ? 'Ordre actuel'
    : `${sign(evaluation.deltaMin)}${Math.abs(evaluation.deltaMin)} min · ${km}`;
  const better = !unchanged && evaluation.deltaMin < 0;
  const card = el('div', { className: 'pl-forecast' }, [
    el('div', { className: 'pl-forecast__main' }, [
      el('span', { className: 'pl-forecast__label', text: 'Fin prévue' }),
      el('strong', { className: 'pl-forecast__time', text: `~${clock(evaluation.endAt)}` }),
    ]),
    el('div', { className: 'pl-forecast__side' }, [
      el('span', { className: 'pl-forecast__range', text: unchanged ? 'Ordre en cours' : `actuel : ~${clock(evaluation.currentEnd)}` }),
      el('span', { className: `pl-traffic${unchanged ? ' pl-traffic--off' : better ? ' pl-traffic--better' : ''}`, text: pill, attrs: { 'aria-live': 'polite' } }),
    ]),
  ]);

  const fixed = el('div', { className: 'pl-fixed' }, [
    card,
    createStats([
      { label: 'Restants', value: String(edit.order.length) },
      { label: 'Distance', value: formatDistance(evaluation.distanceM) },
      { label: 'Conduite', value: formatDuration(evaluation.drivingS) },
    ]),
    sectionTitle('Votre ordre', 'Livrés et retour fixes'),
  ]);

  const rows = locked.map((stop) => {
    const line = stopLine(stop, { active: stop.status === 'arrived', eta: null });
    line.classList.add('pl-order--locked');
    line.querySelector('.pl-order__body')?.append(lockTail());
    return line;
  });
  if (!arrived) {
    rows.push(el('div', { className: 'pl-order pl-order--locked' }, [
      el('span', { className: 'pl-dot pl-dot--sm pl-dot--me', attrs: { 'aria-hidden': 'true' } }),
      el('div', { className: 'pl-order__body' }, [
        el('div', { className: 'pl-order__label', text: 'Votre position' }),
        el('span', { className: 'pl-live-row__state', text: 'maintenant' }),
        lockTail(),
      ]),
    ]));
  }
  const byId = new Map(tour.stops.map((stop) => [stop.id, stop]));
  edit.order.forEach((id, index) => {
    const stop = byId.get(id);
    if (!stop) return;
    const leg = evaluation.legs[index];
    rows.push(el('div', {
      className: `pl-order pl-order--editable${changed.has(id) ? ' is-moved' : ''}`,
      dataset: { stopId: id, index: String(index) },
    }, [
      el('span', { className: `pl-dot ${index === 0 ? 'pl-dot--stop' : 'pl-dot--next'} pl-dot--sm`, text: String(locked.length + index + 1) }),
      el('div', { className: 'pl-order__body' }, [
        el('div', { className: 'pl-order__label', attrs: { title: nomArret(stop).nom } }, stopLabelContent(nomArret(stop).adresse, nomArret(stop).nom, numeroEtiquette(stop), true)),
        el('div', { className: 'pl-order__times' }, [
          el('div', { className: 'pl-order__eta', text: evaluation.eta[id] ? `~${clock(evaluation.eta[id])}` : '' }),
          el('div', { className: 'pl-order__leg', text: leg ? formatDuration(leg.duration_s) : '' }),
        ]),
        gripButton(nomArret(stop).nom, index, edit.order.length),
      ]),
    ]));
  });
  const city = cityOf(tour.depot?.label);
  rows.push(el('div', { className: 'pl-order pl-order--locked' }, [
    el('span', { className: 'pl-tile pl-tile--sm' }, [icon('houseFill', 12, { fill: true })]),
    el('div', { className: 'pl-order__body pl-order__body--last' }, [
      el('div', { className: 'pl-order__label' }, [
        document.createTextNode('Retour au dépôt '),
        city ? el('span', { className: 'pl-order__city', text: city }) : null,
      ]),
      el('span', { className: 'pl-live-row__state', text: `~${clock(evaluation.endAt)}` }),
      lockTail(),
    ]),
  ]));

  const list = el('div', { className: 'pl-group pl-group--editing' }, rows);
  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [list]);
  const footer = el('div', { className: 'sheet-footer pl-footer pl-footer--split' }, [
    secondaryButton('Annuler', { onClick: () => { previousLiveOrder = null; closeLiveEditor(); } }),
    primaryButton('Enregistrer l’ordre', {
      disabled: unchanged,
      onClick: () => { previousLiveOrder = null; void saveLiveOrder(edit.order, evaluation); },
    }),
  ]);

  const sheet = el('section', {
    className: 'sheet live-sheet pl-sheet is-editing',
    attrs: { 'aria-label': 'Réorganiser la tournée en cours' },
  }, [header, fixed, content, footer]);
  initSheet(sheet, { header, scroller: content, position: positionAvant });
  root.append(sheet);
  content.scrollTop = liveScrollTop;
  attachDrag(list, content, {
    getOrder: () => getState().liveEdit?.order ?? [],
    apply: (order, scroller) => {
      const current = getState().liveEdit;
      if (!current || sameOrder(order, current.order)) return;
      liveScrollTop = scroller?.scrollTop ?? 0;
      setState({ liveEdit: { ...current, order } });
    },
  });
}

/* ===== V1.1 L7 — Écran « En pause » (maquette P3) ===== */

const PAUSE_REASONS = ['Déjeuner', 'Essence', 'Autre'];
let pauseTimer = 0;

function pauseClock(startedAt, now = Date.now()) {
  const total = Math.max(0, Math.floor((now - Date.parse(startedAt ?? '')) / 1000));
  const h = Math.floor(total / 3600);
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
}

/** Écran « En pause » : chrono, motif, chiffres, prochain arrêt, reprise. */
function renderPaused(root, state, positionAvant = null) {
  clear(root);
  const tour = recomputeTotals(state.liveTour);
  const paused = tour.pauses ?? {};
  const startedAt = paused.current?.startedAt ?? null;
  const reason = paused.current?.reason ?? 'Déjeuner';

  const header = el('div', { className: 'sheet-drag-header pl-head' }, [
    sheetHandle(),
    el('div', { className: 'pl-head__row' }, [
      el('div', { className: 'pl-head__copy' }, [
        el('h2', { className: 'pl-title', text: 'En pause' }),
        el('p', { className: 'pl-subtitle', text: pauseSubtitle(tour) }),
      ]),
    ]),
  ]);

  // Chrono qui tourne chaque seconde.
  const chrono = el('div', { className: 'pl-pause__chrono', text: pauseClock(startedAt) });
  window.clearInterval(pauseTimer);
  pauseTimer = window.setInterval(() => {
    if (chrono.isConnected) chrono.textContent = pauseClock(startedAt);
    else window.clearInterval(pauseTimer);
  }, 1000);

  const forecast = recalculateLive(tour);
  const stats = createStats([
    { label: 'Fin prévue', value: forecast?.endAt ? `~${clock(forecast.endAt)}` : '—' },
    { label: 'Décalage', value: `+${Math.max(0, Math.round(((Number(totalsPauseS(tour)) || 0)) / 60))} min`, className: 'pl-stat__value--late' },
    { label: 'Pauses', value: pauseCountLabel(tour) },
  ]);

  const segment = el('div', { className: 'pl-segment pl-ap__segment' });
  PAUSE_REASONS.forEach((item) => {
    segment.append(el('button', {
      type: 'button',
      className: `pl-segment__item${item === reason ? ' is-chosen' : ''}`,
      attrs: { role: 'radio', 'aria-checked': String(item === reason), 'aria-label': item },
      on: {
        click: (event) => {
          segment.querySelectorAll('.pl-segment__item').forEach((node) => {
            const chosen = node === event.currentTarget;
            node.classList.toggle('is-chosen', chosen);
            node.setAttribute('aria-checked', String(chosen));
          });
          void changePauseReason(item);
        },
      },
    }, [el('span', { text: item })]));
  });

  // V1.1.1 C5 : titre « Après la pause », puis la ligne pleine largeur (arrivée ~ puis créneau).
  const afterNode = nextStop(tour);
  const afterEta = afterNode && forecast?.etaAt?.[afterNode.id] ? `~${clock(forecast.etaAt[afterNode.id])}` : '';
  const afterIndex = afterNode ? tour.stops.indexOf(afterNode) : -1;
  const afterLegS = afterIndex >= 0
    ? (tour.plan?.legs?.[afterIndex]?.duration_s ?? tour.prediction?.legs?.[afterIndex]?.durationS ?? null)
    : null;
  const afterNom = afterNode ? nomArret(afterNode).nom : '';
  const afterRow = afterNode
    ? el('div', { className: 'pl-pause__next' }, [
      el('span', { className: 'pl-dot pl-dot--stop pl-dot--sm', text: String(tour.stops.indexOf(afterNode) + 1) }),
      el('div', { className: 'pl-pause__next-copy' }, [
        el('span', { className: 'pl-pause__next-name', text: afterNom, attrs: { title: afterNom } }),
        el('span', { className: 'pl-pause__next-type', text: pauseNextType(afterNode) }),
      ]),
      el('div', { className: 'pl-order__times' }, [
        el('div', { className: 'pl-order__eta', text: afterEta }),
        el('div', { className: 'pl-order__leg', text: afterLegS ? formatDuration(afterLegS) : '' }),
      ]),
    ])
    : null;

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-pause' }, [
    el('div', { className: 'pl-group pl-pause__card' }, [
      chrono,
      el('p', { className: 'pl-pause__note', text: 'Temps de pause, exclu de la tournée' }),
    ]),
    sectionTitle('Motif'),
    segment,
    stats,
    afterRow ? el('div', { className: 'pl-pause__after' }, [
      el('div', { className: 'pl-section' }, [el('span', { className: 'pl-section__title', text: 'APRÈS LA PAUSE' })]),
      el('div', { className: 'pl-group' }, [afterRow]),
    ]) : null,
  ]);

  const sheet = el('section', {
    className: 'sheet live-sheet pl-sheet',
    attrs: { 'aria-label': 'Tournée en pause' },
  }, [header, content, el('div', { className: 'sheet-footer pl-footer' }, [
    primaryButton('Reprendre la tournée', {
      iconName: 'play',
      onClick: () => {
        window.clearInterval(pauseTimer);
        void resumeLiveTour();
      },
    }),
  ])]);
  sheet.querySelector('svg')?.setAttribute('fill', 'currentColor');
  initSheet(sheet, { header, scroller: content, position: positionAvant });
  root.append(sheet);
}

function totalsPauseS(tour) {
  const forecast = recalculateLive(tour);
  return (tour.pauses?.totalS ?? 0) + (forecast?.pauseS ?? 0);
}

function pauseCountLabel(tour) {
  const pauses = tour.pauses ?? {};
  const minutes = Math.round(((Number(pauses.totalS) || 0) + (totalsPauseS(tour) - (Number(pauses.totalS) || 0))) / 60);
  return `${pauses.count} · ${minutes} min`;
}

function pauseSubtitle(tour) {
  const settled = tour.stops.filter((stop) => ['done', 'failed', 'skipped'].includes(stop.status)).length;
  const since = tour.pauses?.current?.startedAt
    ? `depuis ${clock(tour.pauses.current.startedAt)} · `
    : '';
  return `${since}${settled} arrêt${settled > 1 ? 's' : ''} sur ${tour.stops.length} fait${settled > 1 ? 's' : ''}`;
}

function pauseNextType(stop) {
  const win = stop.window ?? null;
  const label = libelleTypePoint(stop.type);
  const winText = windowLabel(win) ? ` · ${windowLabel(win)}` : '';
  return `${label}${winText}`;
}
