// V1.3.1 — Fenêtre « Répartition automatique » (admin et dispatcher).
// Un seul module pour ordinateur (fenêtre macOS) et mobile (feuille de verre),
// en 4 étapes : 1 Points · 2 Chauffeurs · 3 Date · 4 Résultat.

import { apiRequest } from '../api.js';
import { estEnLigne } from '../connectivite.js';
import { getEntreprise } from '../auth.js';
import { couleurTournee, enregistrerCouleursTournees, initialesNom, nomCourt, prochaineCouleurLibre } from '../bureau-format.js';
import {
  cheminRoutier,
  demanderTracesRoutiers,
  surTracesRoutiers,
  tronconRoutier,
} from '../road-routes.js';
import { obtenirCoucheFleches } from '../route-arrows.js';
import { creerMarqueurArret } from '../map-stop-marker.js';
import { chargerInfosJour, construireBlocInfosArret } from '../map-stop-popup.js';
import {
  barreTitre,
  notifierBureau,
} from '../liquid-glass.js';
import { enregistrerGardeFermeture } from '../lg-windows.js';
import { estMouvementReduit } from '../lg-animations.js';
import {
  clearRepartitionLayer,
  getMapInstance,
  getRepartitionLayer,
} from '../map.js';
import { creerControleurLasso, pointDansPolygone } from '../map-lasso.js';
import { cadrerFenetreBureau } from '../live-direct.js';
import { chargerPlanning } from '../planning-actions.js';
import { SCREENS, getState, setState } from '../state.js';
import { confirmDialog } from '../ui/dialog.js';
import { clear, el } from '../ui/dom.js';
import { creerChampHeure } from '../ui/heure-24h.js';
import { creerSvgIconeTournee, fondIconeTournee } from '../ui/icones-dock.js';
import { synchroniserCarnetLieux } from '../v11.js';
import {
  construireSectionArchives, creerActionsArchive,
} from '../ui/lg-archived-places.js';
import { libelleTypePoint, compteType } from '../activite-config.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CLE_REBOND_TT = 'pl_rep_tt_nudge';
let repStripScrollLeft = 0;
let repStripNudgeJoue = false;

function creerSvgCocheBlanche() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '10');
  svg.setAttribute('height', '10');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M2.5 6.3L5 8.8L9.5 3.4');
  p.setAttribute('stroke', '#fff');
  p.setAttribute('stroke-width', '2');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  svg.append(p);
  return svg;
}

function rebondDejaJoue() {
  if (repStripNudgeJoue) return true;
  try {
    return window.sessionStorage?.getItem(CLE_REBOND_TT) === '1';
  } catch {
    return false;
  }
}

function marquerRebondJoue() {
  repStripNudgeJoue = true;
  try {
    window.sessionStorage?.setItem(CLE_REBOND_TT, '1');
  } catch {
    // Stockage indisponible : repli sur le booléen module.
  }
}

const ETAPES = [
  { num: 1, label: 'Points' },
  { num: 2, label: 'Chauffeurs' },
  { num: 3, label: 'Date' },
  { num: 4, label: 'Résultat' },
];

const JOURS_SEMAINE_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS_FR = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

function aujourdHuiIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function demainIso() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normaliserTexte(texte) {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function formaterDureeMin(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h 00` : `${h} h ${String(r).padStart(2, '0')}`;
}

function formaterDureeCourte(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${String(r).padStart(2, '0')}`;
}

function formaterDateLongueFr(dateIso) {
  const dt = new Date(`${dateIso}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateIso;
  return `${JOURS_SEMAINE_FR[dt.getDay()]} ${dt.getDate()} ${MOIS_FR[dt.getMonth()]}`;
}

function formaterJjMm(dateIso) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(dateIso ?? ''));
  return m ? `${m[2]}/${m[1]}` : '';
}

function estHorsLigne() {
  return !estEnLigne();
}

function creerEtatInitial() {
  return {
    etape: 1,
    etapeMaxAtteinte: 1,
    horsLigne: false,
    places: [],
    tourTypes: [],
    placesChargees: false,
    placesChargement: false,
    placesErreur: null,
    selectedPointIds: new Set(),
    recherchePoint: '',
    lassoActif: false,
    afficherArchives: false,
    archivesOuvertes: false,
    zonePolygone: null, // list<[lat, lng]>
    chauffeurs: [],
    chauffeursDateChargee: null,
    chauffeursChargement: false,
    chauffeursErreur: null,
    selectedChauffeurIds: [],
    afficherEstimation: false,
    date: demainIso(),
    heureDepart: '05:30', // départ du dépôt
    chargementMin: 30, // chargement du camion avant le départ, compté dans la durée
    dureeMaxMin: 420,
    calculEnCours: false,
    affectationEnCours: false,
    resultat: null,
    deplacementsManuels: false,
    tourneeDeplieeIdx: null,
    enregistrerTypes: false,
    nomsTournees: [],
    menuArret: null, // { tourIdx, arretIdx, pointId, nom }
    menuChauffeurIdx: null,
    menuAjoutChauffeur: false,
  };
}

let rep = creerEtatInitial();
let rootCourant = null;
let desabonnerTraces = null;
let gardeEnregistree = false;
/** Accordéon à animer au prochain rendu : index de la tournée qui s'ouvre. */
let accordeonAOuvrir = null;

// Courbe « ressort » façon iOS pour l'accordéon des tournées.
const EASE_APPLE = 'cubic-bezier(.32, .72, 0, 1)';

const ICONE_CHEVRON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';

// Étapes affichées pendant le calcul (le serveur ne renvoie pas de progression : on fait défiler).
const ETAPES_CALCUL = [
  'Calcul des temps de trajet…',
  'Regroupement des points par zone…',
  'Équilibrage des tournées…',
  'Optimisation de l’ordre de passage…',
  'Estimation du trafic et des heures…',
];
let minuterieCalcul = 0;
let debutCalcul = 0; // instant de début du calcul (le voile reprend à la bonne étape s'il est redessiné)

/** Voile de calcul en verre : indicateur façon iOS, titre, étape en cours et barre de progression. */
function voileCalcul(miseAJour) {
  window.clearInterval(minuterieCalcul);
  const etape = el('p', {
    className: 'rep-calc__step',
    text: miseAJour ? 'Recalcul des tournées modifiées…' : ETAPES_CALCUL[0],
    attrs: { 'aria-live': 'polite' },
  });
  const spinner = el('span', { className: 'rep-spinner', attrs: { 'aria-hidden': 'true' } });
  for (let i = 0; i < 8; i++) spinner.append(el('i'));
  const voile = el('div', { className: 'rep-calc', attrs: { role: 'status' } }, [
    el('div', { className: 'rep-calc__card' }, [
      spinner,
      el('strong', { className: 'rep-calc__title', text: miseAJour ? 'Mise à jour…' : 'Calcul des tournées' }),
      etape,
      el('span', { className: 'rep-calc__bar', attrs: { 'aria-hidden': 'true' } }, [el('i')]),
    ]),
  ]);
  if (!miseAJour) {
    if (debutCalcul === 0) debutCalcul = Date.now();
    const majEtape = () => {
      const i = Math.min(Math.floor((Date.now() - debutCalcul) / 1300), ETAPES_CALCUL.length - 1);
      etape.textContent = ETAPES_CALCUL[i];
    };
    majEtape();
    minuterieCalcul = window.setInterval(() => {
      if (!etape.isConnected) {
        window.clearInterval(minuterieCalcul);
        return;
      }
      majEtape();
    }, 400);
  }
  return voile;
}

/** Ferme en douceur la liste d'arrêts ouverte (hauteur + fondu), puis appelle `fin`. */
function fermerAccordeon(carte, fin) {
  const liste = carte?.querySelector('.rep-stops-list');
  const chevron = carte?.querySelector('.rep-tour-card__chev');
  if (!liste || estMouvementReduit() || typeof liste.animate !== 'function') {
    fin();
    return;
  }
  const hauteur = liste.offsetHeight;
  liste.style.overflow = 'hidden';
  chevron?.animate([{ transform: 'rotate(90deg)' }, { transform: 'rotate(0deg)' }], {
    duration: 240, easing: EASE_APPLE, fill: 'forwards',
  });
  const anim = liste.animate([
    { height: `${hauteur}px`, opacity: 1, marginTop: '4px', paddingTop: '6px' },
    { height: '0px', opacity: 0, marginTop: '-6px', paddingTop: '0px' },
  ], { duration: 240, easing: EASE_APPLE, fill: 'forwards' });
  let fait = false;
  const terminer = () => {
    if (fait) return;
    fait = true;
    fin();
  };
  anim.onfinish = terminer;
  anim.oncancel = terminer;
}

/** Ouvre en douceur la liste d'arrêts qui vient d'être rendue (hauteur, fondu, arrêts en cascade). */
function ouvrirAccordeon(root, idx) {
  const carte = root.querySelector(`.rep-tour-card[data-idx="${idx}"]`);
  const liste = carte?.querySelector('.rep-stops-list');
  if (!liste || estMouvementReduit() || typeof liste.animate !== 'function') return;
  const hauteur = liste.scrollHeight;
  liste.style.overflow = 'hidden';
  carte.querySelector('.rep-tour-card__chev')?.animate(
    [{ transform: 'rotate(0deg)' }, { transform: 'rotate(90deg)' }],
    { duration: 340, easing: EASE_APPLE },
  );
  const anim = liste.animate([
    { height: '0px', opacity: 0, marginTop: '-6px', paddingTop: '0px' },
    { height: `${hauteur}px`, opacity: 1, marginTop: '4px', paddingTop: '6px' },
  ], { duration: 340, easing: EASE_APPLE });
  anim.onfinish = () => { liste.style.overflow = ''; };
  [...liste.children].slice(0, 14).forEach((ligne, i) => {
    ligne.animate([
      { opacity: 0, transform: 'translateY(-4px)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 260, delay: 40 + i * 18, easing: EASE_APPLE, fill: 'backwards' });
  });
}

function travailEnCours() {
  return rep.selectedPointIds.size > 0 || rep.etape > 1 || rep.resultat !== null;
}

async function demanderAbandon() {
  if (!travailEnCours()) {
    reinitialiser();
    return true;
  }
  const ok = await confirmDialog({
    title: 'Abandonner cette répartition ?',
    message: 'Votre sélection et les tournées calculées seront perdues.',
    confirmLabel: 'Abandonner',
    cancelLabel: 'Continuer la répartition',
    danger: true,
  });
  if (ok) {
    reinitialiser();
  }
  return ok;
}

function reinitialiser() {
  etapeAfficheeBarre = 1;
  desactiverLasso();
  clearRepartitionLayer();
  rep = creerEtatInitial();
}

function assurerGarde() {
  if (gardeEnregistree) return;
  gardeEnregistree = true;
  enregistrerGardeFermeture('repartition-screen', demanderAbandon);
}

function dureeArretPoint(point) {
  if (Number(point.duree_apprise_min) > 0) return Number(point.duree_apprise_min);
  const reglages = getEntreprise()?.reglages ?? null;
  if (point.type === 'boutique') return Number(reglages?.dureeBoutiqueMin ?? 5);
  return Number(reglages?.dureeMagasinMin ?? 20);
}

function depotEntreprise() {
  const r = getEntreprise()?.reglages ?? null;
  if (Number.isFinite(r?.depotLat) && Number.isFinite(r?.depotLng)) {
    return [Number(r.depotLat), Number(r.depotLng)];
  }
  const st = getState();
  if (st.depot && Number.isFinite(st.depot.lat) && Number.isFinite(st.depot.lng)) {
    return [Number(st.depot.lat), Number(st.depot.lng)];
  }
  return [45.7390, 4.8700];
}

function rafraichir() {
  if (rootCourant && getState().screen === SCREENS.REPARTITION) {
    renderRepartition(rootCourant, getState());
  }
}

async function chargerDonneesEtape1() {
  if (rep.placesChargees || rep.placesChargement) return;
  rep.placesChargement = true;
  rep.placesErreur = null;
  try {
    const [placesResp, ttResp] = await Promise.all([
      apiRequest('places.list', {}),
      apiRequest('tourtypes.list', {}).catch(() => ({ tourtypes: [] })),
    ]);
    rep.places = Array.isArray(placesResp?.places) ? placesResp.places : [];
    const archivesIds = new Set(rep.places.filter((p) => p?.archive).map((p) => String(p.id)));
    for (const aid of archivesIds) rep.selectedPointIds.delete(aid);
    void synchroniserCarnetLieux(rep.places).catch(() => undefined);
    rep.tourTypes = Array.isArray(ttResp?.tourtypes) ? ttResp.tourtypes : [];
    enregistrerCouleursTournees(rep.tourTypes);
    rep.placesChargees = true;
  } catch (err) {
    rep.placesErreur = err?.message || 'Impossible de charger les points.';
  } finally {
    rep.placesChargement = false;
    rafraichir();
  }
}

async function chargerChauffeursDisponibles(date, notifierSiRetrait = false) {
  rep.chauffeursChargement = true;
  rep.chauffeursErreur = null;
  try {
    const data = await apiRequest('repartition.disponibles', { date });
    const liste = Array.isArray(data?.chauffeurs) ? data.chauffeurs : [];
    rep.chauffeurs = liste;
    rep.chauffeursDateChargee = date;

    const libresSet = new Set(liste.filter((c) => !c.deja_affecte).map((c) => String(c.id)));
    const retires = [];
    rep.selectedChauffeurIds = rep.selectedChauffeurIds.filter((cid) => {
      if (libresSet.has(cid)) return true;
      const info = liste.find((c) => String(c.id) === cid);
      retires.push(info?.nom || 'Un chauffeur');
      return false;
    });
    if (notifierSiRetrait && retires.length > 0) {
      notifierBureau(
        `${retires.join(', ')} déjà affecté${retires.length > 1 ? 's' : ''} ce jour-là : retiré${retires.length > 1 ? 's' : ''} de la sélection.`,
        { ton: 'danger' },
      );
    }
  } catch (err) {
    rep.chauffeursErreur = err?.message || 'Impossible de charger les chauffeurs.';
  } finally {
    rep.chauffeursChargement = false;
    rafraichir();
  }
}

/* ------------------------------------------------------------------ Lasso */

const controleurLasso = creerControleurLasso({
  getMap: getMapInstance,
  onPolygon: (polyLatLng) => {
    rep.zonePolygone = polyLatLng;
    for (const point of rep.places) {
      if (point.archive) continue;
      if (pointDansPolygone(Number(point.lat), Number(point.lng), polyLatLng)) {
        rep.selectedPointIds.add(String(point.id));
      }
    }
  },
  onStateChange: (actif) => {
    rep.lassoActif = actif;
    rafraichir();
  },
});

function desactiverLasso() {
  rep.lassoActif = false;
  controleurLasso.desactiver({ silent: true });
}

function activerLasso() {
  controleurLasso.activer();
}

/** Oublie les points en cache si aucune répartition n'est en cours (après création/modif de tournée type). */
export function invaliderCacheRepartition() {
  if (!travailEnCours()) {
    rep.placesChargees = false;
  }
}

/* ------------------------------------------------------------------ Carte */

function dessinerCarteRepartition() {
  const carte = getMapInstance();
  const calque = getRepartitionLayer();
  if (!carte || !calque || !window.L) return;

  calque.clearLayers();
  const depot = depotEntreprise();

  if (rep.etape <= 3) {
    if (Array.isArray(rep.zonePolygone) && rep.zonePolygone.length >= 3) {
      window.L.polygon(rep.zonePolygone, {
        color: '#0A0A0A',
        weight: 2,
        fillColor: '#000000',
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(calque);
    }

    const pts = [depot];
    for (const point of rep.places) {
      const pid = String(point.id);
      const ll = [Number(point.lat), Number(point.lng)];
      if (point.archive) {
        if (!rep.afficherArchives) continue;
        window.L.marker(ll, {
          icon: window.L.divIcon({
            className: '',
            html: '<div class="rep-map-dot rep-map-dot--archived"></div>',
            iconSize: [10, 10],
            iconAnchor: [5, 5],
          }),
          zIndexOffset: 10,
          keyboard: false,
          interactive: false,
        }).addTo(calque);
        continue;
      }
      const choisi = rep.selectedPointIds.has(pid);
      pts.push(ll);
      const marker = window.L.marker(ll, {
        icon: window.L.divIcon({
          className: '',
          html: `<div class="rep-map-dot ${choisi ? 'is-selected' : ''}"></div>`,
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        }),
        zIndexOffset: choisi ? 180 : 40,
        keyboard: false,
      });
      marker.on('click', () => {
        if (rep.selectedPointIds.has(pid)) rep.selectedPointIds.delete(pid);
        else rep.selectedPointIds.add(pid);
        rafraichir();
      });
      marker.addTo(calque);
    }

    if (pts.length > 0 && rep.etape === 1 && !rep.lassoActif) {
      cadrerFenetreBureau(carte, pts, { fenetreEl: rootCourant, animate: false });
    }
    return;
  }

  // Étape 4 : tracés routiers par tournée + marqueurs numérotés à la couleur.
  if (!rep.resultat || !Array.isArray(rep.resultat.tournees)) return;

  if (!desabonnerTraces) {
    desabonnerTraces = surTracesRoutiers(() => {
      if (getState().screen === SCREENS.REPARTITION && rep.etape === 4) {
        dessinerCarteRepartition();
      }
    });
  }

  const tousPoints = [depot];
  const arrowSegs = [];
  const arrowStops = [depot];
  const focusIdx = rep.tourneeDeplieeIdx;

  rep.resultat.tournees.forEach((t, tIdx) => {
    const arrets = Array.isArray(t.arrets) ? t.arrets : [];
    if (arrets.length === 0) return;
    const couleur = t.couleur || '#0A84FF';
    const estFocus = focusIdx === null || focusIdx === tIdx;
    const opacite = estFocus ? 0.92 : 0.35;

    const suite = [depot, ...arrets.map((a) => [Number(a.lat), Number(a.lng)]), depot];
    demanderTracesRoutiers(suite);

    // Vérifie si au moins un tronçon a une géométrie routière en cache ; sinon pointillés droits.
    let tousRoutiers = true;
    for (let i = 0; i < suite.length - 1; i++) {
      if (!tronconRoutier(suite[i], suite[i + 1])) {
        tousRoutiers = false;
        break;
      }
    }

    const chemin = tousRoutiers ? cheminRoutier(suite) : suite;
    window.L.polyline(chemin, {
      color: couleur,
      weight: estFocus ? 4.5 : 3,
      opacity: opacite,
      dashArray: tousRoutiers ? null : '4 8',
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(calque);
    if (tousRoutiers && chemin.length >= 2) {
      arrowSegs.push({ points: chemin, done: false });
    }

    arrets.forEach((arret, aIdx) => {
      const ll = [Number(arret.lat), Number(arret.lng)];
      tousPoints.push(ll);
      arrowStops.push(ll);
      const marker = creerMarqueurArret(ll, {
        couleur,
        numero: aIdx + 1,
        etat: 'normal',
        opacite: estFocus ? 1 : 0.35,
        zIndexOffset: estFocus ? 200 : 80,
        keyboard: false,
      });
      marker.on('click', () => {
        rep.tourneeDeplieeIdx = tIdx;
        rep.menuArret = {
          tourIdx: tIdx,
          arretIdx: aIdx,
          pointId: String(arret.point_id),
          nom: String(arret.nom),
        };
        rafraichir();
      });
      marker.addTo(calque);
    });
  });

  if (tousPoints.length > 0) {
    cadrerFenetreBureau(carte, tousPoints, { fenetreEl: rootCourant, animate: false });
  }
  obtenirCoucheFleches(carte).maj(arrowSegs, arrowStops);
}

/* ----------------------------------------------------------- Étapes UI */

const ICONE_COCHE_ETAPE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
let etapeAfficheeBarre = 1; // dernière étape dessinée, pour animer la progression

/** Barre d'étapes façon assistant Apple : pastilles reliées, coche sur les étapes faites. */
function barreEtapes() {
  const nb = ETAPES.length;
  const progression = (rep.etape - 1) / (nb - 1);
  const remplissage = el('span', { className: 'rep-etapes__fill' });
  remplissage.style.transform = `scaleX(${progression})`;
  const wrap = el('nav', { className: 'rep-etapes', attrs: { 'aria-label': 'Étapes de la répartition' } }, [
    el('span', { className: 'rep-etapes__track', attrs: { 'aria-hidden': 'true' } }, [remplissage]),
  ]);

  ETAPES.forEach((et) => {
    const courante = rep.etape === et.num;
    const faite = !courante && (et.num < rep.etape || (et.num <= rep.etapeMaxAtteinte && rep.etape === 4));
    const cliquable = faite && !rep.calculEnCours && !rep.affectationEnCours;
    const etat = courante ? 'is-current' : (faite ? 'is-done' : 'is-todo');

    const pastille = el('span', { className: 'rep-etape__dot', attrs: { 'aria-hidden': 'true' } });
    if (faite) pastille.innerHTML = ICONE_COCHE_ETAPE; // SVG statique
    else pastille.textContent = String(et.num);

    const contenu = [pastille, el('span', { className: 'rep-etape__lbl', text: et.label })];
    const attrs = {
      'aria-label': `Étape ${et.num} sur ${nb} : ${et.label}${faite ? ', terminée' : ''}`,
      ...(courante ? { 'aria-current': 'step' } : {}),
    };
    wrap.append(cliquable
      ? el('button', {
        type: 'button',
        className: `rep-etape ${etat}`,
        attrs: { type: 'button', ...attrs },
        on: {
          click: () => {
            rep.etape = et.num;
            if (et.num === 2 && rep.chauffeursDateChargee !== rep.date) {
              void chargerChauffeursDisponibles(rep.date);
            }
            rafraichir();
          },
        },
      }, contenu)
      : el('span', { className: `rep-etape ${etat}`, attrs }, contenu));
  });

  // Animation : la ligne se remplit (ou se vide) et la nouvelle étape « éclot ».
  if (etapeAfficheeBarre !== rep.etape && !estMouvementReduit() && typeof remplissage.animate === 'function') {
    const avant = (etapeAfficheeBarre - 1) / (nb - 1);
    remplissage.animate(
      [{ transform: `scaleX(${avant})` }, { transform: `scaleX(${progression})` }],
      { duration: 420, easing: EASE_APPLE },
    );
    const dot = wrap.querySelector('.rep-etape.is-current .rep-etape__dot');
    dot?.animate(
      [{ transform: 'scale(.7)', opacity: .4 }, { transform: 'scale(1.08)', opacity: 1, offset: .6 }, { transform: 'scale(1)' }],
      { duration: 420, delay: 160, easing: EASE_APPLE, fill: 'backwards' },
    );
  }
  etapeAfficheeBarre = rep.etape;
  return wrap;
}

const ICONE_LASSO = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4c4.7 0 8.5 2.3 8.5 5.2S16.7 14.4 12 14.4 3.5 12.1 3.5 9.2 7.3 4 12 4z" stroke-dasharray="2.6 2.4"/><path d="M7.2 13.4c-1.3 1.4-1.2 3.4.4 4.1 1.4.6 2.5-.3 2.2-1.5"/><path d="M9.8 16c.3 1.8-.4 3.3-1.8 4"/></svg>';
const ICONE_AJOUT_CHAUFFEUR = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.5" cy="8" r="3.6"/><path d="M3 19.5c.7-3.4 3.3-5.3 6.5-5.3s5.8 1.9 6.5 5.3"/><path d="M19 8v6M16 11h6"/></svg>';
const ICONE_RECALCULER = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4.5v4.6h-4.6"/></svg>';
const ICONE_EFFACER = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M9 9l6 6M15 9l-6 6"/></svg>';

function renduEtape1(body) {
  if (!rep.placesChargees && !rep.placesChargement && !rep.placesErreur) {
    void chargerDonneesEtape1();
  }

  // Actions carte : lasso + effacer zone (boutons façon Apple, icône + libellé).
  const iconeOutil = (svg) => {
    const span = el('span', { className: 'rep-tool__ic', attrs: { 'aria-hidden': 'true' } });
    span.innerHTML = svg; // SVG statique, aucune donnée utilisateur
    return span;
  };
  const barreOutils = el('div', { className: 'rep-toolbar rep-toolbar--zone' }, [
    el('button', {
      type: 'button',
      className: `rep-tool rep-tool--lasso${rep.lassoActif ? ' is-active' : ''}`,
      attrs: {
        type: 'button',
        disabled: rep.placesChargement || rep.places.length === 0,
        'aria-pressed': String(Boolean(rep.lassoActif)),
      },
      on: {
        click: () => {
          if (rep.lassoActif) controleurLasso.desactiver();
          else activerLasso();
        },
      },
    }, [
      iconeOutil(ICONE_LASSO),
      el('span', { text: rep.lassoActif ? 'Annuler le tracé' : 'Dessiner une zone' }),
    ]),
    el('button', {
      type: 'button',
      className: 'rep-tool rep-tool--clear',
      attrs: { type: 'button', disabled: !rep.zonePolygone },
      on: {
        click: () => {
          rep.zonePolygone = null;
          rafraichir();
        },
      },
    }, [
      iconeOutil(ICONE_EFFACER),
      el('span', { text: 'Effacer la zone' }),
    ]),
    el('button', {
      type: 'button',
      className: `lg-archived-filter${rep.afficherArchives ? ' is-active' : ''}`,
      attrs: { type: 'button', 'aria-pressed': String(Boolean(rep.afficherArchives)) },
      text: 'Afficher les archivés',
      on: {
        click: () => {
          rep.afficherArchives = !rep.afficherArchives;
          rafraichir();
        },
      },
    }),
  ]);
  body.append(barreOutils);

  // Résumé sélection.
  let nbMag = 0;
  let nbBout = 0;
  let dureeSurPlaceMin = 0;
  for (const p of rep.places) {
    if (!rep.selectedPointIds.has(String(p.id))) continue;
    if (p.type === 'boutique') nbBout++;
    else nbMag++;
    dureeSurPlaceMin += dureeArretPoint(p);
  }
  const nbTotal = rep.selectedPointIds.size;
  const depasseMax = nbTotal > 99;

  const resume = el('div', { className: 'rep-summary' }, [
    el('span', {
      className: `rep-summary__txt ${depasseMax ? 'is-error' : ''}`,
      text: depasseMax
        ? '99 points maximum par répartition'
        : `${nbTotal} point${nbTotal > 1 ? 's' : ''} · ${compteType(nbMag, 'magasin')} · ${compteType(nbBout, 'boutique')} · ${formaterDureeMin(dureeSurPlaceMin)} sur place`,
    }),
  ]);
  if (nbTotal > 0) {
    resume.append(el('button', {
      type: 'button',
      className: 'rep-link-btn',
      text: 'Tout désélectionner',
      on: {
        click: () => {
          rep.selectedPointIds.clear();
          rafraichir();
        },
      },
    }));
  }
  body.append(resume);

  // Rangée des tournées types façon Dock.
  if (rep.tourTypes.length > 0) {
    const nomsTries = rep.tourTypes.map((t) => t.nom);
    const rangee = el('div', { className: 'rep-tt-strip' });
    for (const tt of rep.tourTypes) {
      const pts = Array.isArray(tt.places) ? tt.places : [];
      const ptIds = pts.map((pl) => (pl?.id ? String(pl.id) : '')).filter(Boolean);
      const selectionnee = ptIds.length > 0 && ptIds.every((id) => rep.selectedPointIds.has(id));
      const couleur = couleurTournee(tt, nomsTries);

      const icone = el('span', {
        className: 'rep-tt-tile__ic',
        style: { background: fondIconeTournee(couleur) },
        attrs: { 'aria-hidden': 'true' },
      }, [
        creerSvgIconeTournee(26),
        el('span', { className: 'rep-tt-tile__badge', text: String(pts.length) }),
        selectionnee
          ? el('span', { className: 'rep-tt-tile__check' }, [creerSvgCocheBlanche()])
          : null,
      ]);

      rangee.append(el('button', {
        className: `rep-tt-tile${selectionnee ? ' is-selected' : ''}`,
        attrs: {
          type: 'button',
          'aria-pressed': String(selectionnee),
          'aria-label': `${tt.nom} (${pts.length} point${pts.length > 1 ? 's' : ''})`,
        },
        on: {
          click: () => {
            if (selectionnee) {
              for (const id of ptIds) rep.selectedPointIds.delete(id);
            } else {
              for (const id of ptIds) rep.selectedPointIds.add(id);
            }
            rafraichir();
          },
        },
      }, [
        icone,
        el('span', { className: 'rep-tt-tile__name', text: tt.nom }),
      ]));
    }

    const btnPrev = el('button', {
      className: 'rep-tt-nav rep-tt-nav--prev',
      attrs: { type: 'button', 'aria-label': 'Défiler vers la gauche' },
      text: '‹',
      on: {
        click: () => rangee.scrollBy({ left: -210, behavior: estMouvementReduit() ? 'auto' : 'smooth' }),
      },
    });
    const btnNext = el('button', {
      className: 'rep-tt-nav rep-tt-nav--next',
      attrs: { type: 'button', 'aria-label': 'Défiler vers la droite' },
      text: '›',
      on: {
        click: () => rangee.scrollBy({ left: 210, behavior: estMouvementReduit() ? 'auto' : 'smooth' }),
      },
    });

    const wrap = el('div', { className: 'rep-tt-wrap' }, [rangee, btnPrev, btnNext]);
    const enteteTt = el('div', { className: 'rep-tt-head' }, [
      el('p', { className: 'cap rep-tt-head__title', text: 'TOURNÉES TYPES' }),
      el('span', { className: 'rep-tt-head__count', text: String(rep.tourTypes.length) }),
    ]);
    const sectionTt = el('div', { className: 'rep-tt-section' }, [enteteTt, wrap]);
    body.append(sectionTt);

    const majDefilement = () => {
      if (!rangee.isConnected) return;
      const gauche = rangee.scrollLeft > 2;
      const droite = rangee.scrollLeft + rangee.clientWidth < rangee.scrollWidth - 2;
      wrap.classList.toggle('can-scroll-left', gauche);
      wrap.classList.toggle('can-scroll-right', droite);
      rangee.classList.toggle('fade-left', gauche);
      rangee.classList.toggle('fade-right', droite);
      repStripScrollLeft = rangee.scrollLeft;
    };

    rangee.addEventListener('scroll', majDefilement, { passive: true });
    if (typeof ResizeObserver === 'function') {
      const obs = new ResizeObserver(majDefilement);
      obs.observe(rangee);
    }

    requestAnimationFrame(() => {
      if (!rangee.isConnected) return;
      if (repStripScrollLeft > 0) rangee.scrollLeft = repStripScrollLeft;
      majDefilement();
      const deborde = rangee.scrollWidth > rangee.clientWidth + 4;
      if (deborde && !rebondDejaJoue() && !estMouvementReduit() && typeof rangee.animate === 'function') {
        marquerRebondJoue();
        rangee.animate(
          [{ transform: 'translateX(0)' }, { transform: 'translateX(-24px)' }, { transform: 'translateX(0)' }],
          { duration: 500, easing: 'ease-in-out' },
        );
      }
    });
  }

  // Recherche + Tout cocher / décocher.
  const inputRecherche = el('input', {
    className: 'tt-search__input',
    attrs: {
      type: 'search',
      id: 'rep-places-search',
      placeholder: 'Nom ou adresse du point',
      value: rep.recherchePoint,
      'aria-label': 'Rechercher un point',
    },
    on: {
      input: (e) => {
        rep.recherchePoint = e.target.value;
        majListePoints();
      },
    },
  });
  body.append(el('label', { className: 'tt-search', attrs: { for: 'rep-places-search' } }, [inputRecherche]));

  const enteteListe = el('div', { className: 'rep-list-head' });
  const carteListe = el('div', { className: 'gc rep-points-list' });
  const zoneArchives = el('div');
  body.append(enteteListe, carteListe, zoneArchives);

  function majListePoints() {
    clear(enteteListe);
    clear(carteListe);
    clear(zoneArchives);

    if (rep.placesChargement) {
      enteteListe.append(el('p', { className: 'cap', text: 'TOUS LES POINTS' }));
      carteListe.append(el('div', { className: 'rep-empty', text: 'Chargement des points…' }));
      return;
    }
    if (rep.placesErreur) {
      enteteListe.append(el('p', { className: 'cap', text: 'TOUS LES POINTS' }));
      carteListe.append(el('div', { className: 'rep-empty' }, [
        el('span', { text: rep.placesErreur }),
        el('button', {
          type: 'button',
          className: 'pill pg',
          text: 'Réessayer',
          on: {
            click: () => {
              rep.placesErreur = null;
              void chargerDonneesEtape1();
            },
          },
        }),
      ]));
      return;
    }

    const q = normaliserTexte(rep.recherchePoint);
    const filtres = rep.places.filter((p) => {
      if (!q) return true;
      return normaliserTexte(p.nom).includes(q) || normaliserTexte(p.adresse).includes(q);
    });
    const actifs = filtres.filter((p) => !p.archive);
    const archives = filtres.filter((p) => Boolean(p.archive));

    const tousCoches = actifs.length > 0 && actifs.every((p) => rep.selectedPointIds.has(String(p.id)));
    enteteListe.append(
      el('p', { className: 'cap', text: `TOUS LES POINTS (${actifs.length})` }),
      actifs.length > 0
        ? el('button', {
          type: 'button',
          className: 'rep-link-btn',
          text: tousCoches ? 'Tout décocher' : 'Tout cocher',
          on: {
            click: () => {
              if (tousCoches) {
                for (const p of actifs) rep.selectedPointIds.delete(String(p.id));
              } else {
                for (const p of actifs) rep.selectedPointIds.add(String(p.id));
              }
              rafraichir();
            },
          },
        })
        : null,
    );

    if (actifs.length === 0) {
      carteListe.append(el('div', { className: 'rep-empty', text: 'Aucun point actif trouvé.' }));
    } else {
      for (const p of actifs) {
        const pid = String(p.id);
        const coche = rep.selectedPointIds.has(pid);
        const labelType = libelleTypePoint(p.type);
        const ligne = el('label', { className: 'rep-check-row' }, [
          el('input', {
            className: 'rep-cb',
            attrs: { type: 'checkbox', checked: coche, 'aria-label': `Sélectionner ${String(p.nom || 'ce point')}` },
            on: {
              change: (e) => {
                if (e.target.checked) rep.selectedPointIds.add(pid);
                else rep.selectedPointIds.delete(pid);
                rafraichir();
              },
            },
          }),
          el('span', { className: 'rep-check-row__txt' }, [
            el('strong', { className: 'rep-check-row__nom', text: String(p.nom || '') }),
            p.adresse ? el('span', { className: 'rep-check-row__adr', text: String(p.adresse) }) : null,
          ]),
          el('span', { className: `rep-badge ${p.type === 'boutique' ? 'is-boutique' : ''}`, text: labelType }),
        ]);
        carteListe.append(ligne);
      }
    }

    const blocArchives = construireSectionArchives({
      archives,
      ouvert: rep.archivesOuvertes,
      onToggle: (o) => { rep.archivesOuvertes = o; },
      cardClassName: 'gc rep-points-list',
      renderRow: (p) => {
        let rowArchive = null;
        rowArchive = el('div', { className: 'rep-check-row lg-place-archived lg-archived-row' }, [
          el('div', { className: 'lg-archived-row__head' }, [
            el('input', {
              className: 'rep-cb',
              attrs: { type: 'checkbox', disabled: 'disabled', 'aria-label': `${String(p.nom || 'Ce point')} (archivé)` },
            }),
            el('span', { className: 'rep-check-row__txt' }, [
              el('strong', { className: 'rep-check-row__nom', text: String(p.nom || '') }),
              p.adresse ? el('span', { className: 'rep-check-row__adr', text: String(p.adresse) }) : null,
            ]),
            el('span', { className: 'lg-badge-archived', text: 'Archivé' }),
          ]),
          creerActionsArchive({
            lieu: p,
            getRowEl: () => rowArchive,
            onReactive: () => {
              p.archive = false;
              rafraichir();
            },
            onSupprime: () => {
              rep.places = rep.places.filter((item) => String(item.id) !== String(p.id));
              rep.selectedPointIds.delete(String(p.id));
              rafraichir();
            },
          }),
        ]);
        return rowArchive;
      },
    });
    if (blocArchives) zoneArchives.append(blocArchives);
  }

  majListePoints();
}

function renduEtape2(body) {
  if (rep.chauffeursDateChargee !== rep.date && !rep.chauffeursChargement && !rep.chauffeursErreur) {
    void chargerChauffeursDisponibles(rep.date);
  }

  const nbCh = rep.selectedChauffeurIds.length;
  const surPlaceMin = rep.places.reduce(
    (acc, p) => (rep.selectedPointIds.has(String(p.id)) ? acc + dureeArretPoint(p) : acc),
    0,
  );
  const estimeCh = Math.max(1, Math.ceil((surPlaceMin * 1.35) / rep.dureeMaxMin));

  body.append(el('div', { className: 'rep-summary' }, [
    el('span', {
      className: `rep-summary__txt ${nbCh > 10 ? 'is-error' : ''}`,
      text: nbCh > 10
        ? '10 chauffeurs maximum par répartition'
        : `${nbCh} chauffeur${nbCh > 1 ? 's' : ''} sélectionné${nbCh > 1 ? 's' : ''}`,
    }),
    el('button', {
      type: 'button',
      className: 'rep-link-btn',
      text: 'Combien m’en faut-il ?',
      on: {
        click: () => {
          rep.afficherEstimation = !rep.afficherEstimation;
          rafraichir();
        },
      },
    }),
  ]));

  if (rep.afficherEstimation) {
    body.append(el('div', {
      className: 'rep-banner rep-banner--info',
      text: `Environ ${estimeCh} chauffeur${estimeCh > 1 ? 's' : ''} pour ${formaterDureeCourte(rep.dureeMaxMin)} maximum.`,
    }));
  }

  // En-tête de liste : « Tout sélectionner » parmi les chauffeurs libres (10 au plus).
  const libres = rep.chauffeurs.filter((c) => !c.deja_affecte).map((c) => String(c.id));
  if (!rep.chauffeursChargement && !rep.chauffeursErreur && libres.length > 0) {
    const tousSelectionnes = libres.slice(0, 10).every((id) => rep.selectedChauffeurIds.includes(id));
    body.append(el('div', { className: 'rep-list-head' }, [
      el('p', { className: 'cap', text: `CHAUFFEURS LIBRES (${libres.length})` }),
      el('button', {
        type: 'button',
        className: 'rep-link-btn',
        text: tousSelectionnes ? 'Tout désélectionner' : 'Tout sélectionner',
        on: {
          click: () => {
            if (tousSelectionnes) {
              rep.selectedChauffeurIds = [];
            } else {
              rep.selectedChauffeurIds = libres.slice(0, 10);
              if (libres.length > 10) {
                notifierBureau('10 chauffeurs maximum : les 10 premiers sont sélectionnés.');
              }
            }
            rafraichir();
          },
        },
      }),
    ]));
  }

  const liste = el('div', { className: 'gc rep-drivers-list' });
  if (rep.chauffeursChargement) {
    liste.append(el('div', { className: 'rep-empty', text: 'Chargement des disponibilités…' }));
  } else if (rep.chauffeursErreur) {
    liste.append(el('div', { className: 'rep-empty' }, [
      el('span', { text: rep.chauffeursErreur }),
      el('button', {
        type: 'button',
        className: 'pill pg',
        text: 'Réessayer',
        on: {
          click: () => {
            rep.chauffeursErreur = null;
            void chargerChauffeursDisponibles(rep.date);
          },
        },
      }),
    ]));
  } else if (rep.chauffeurs.length === 0) {
    liste.append(el('div', { className: 'rep-empty', text: 'Aucun chauffeur actif trouvé.' }));
  } else {
    for (const ch of rep.chauffeurs) {
      const cid = String(ch.id);
      const occupe = Boolean(ch.deja_affecte);
      const coche = !occupe && rep.selectedChauffeurIds.includes(cid);
      const sous = occupe ? `Déjà affecté · ${ch.tournee_nom || 'autre tournée'}` : null;
      liste.append(el('label', { className: `rep-driver-row ${occupe ? 'is-disabled' : ''}` }, [
        el('span', { className: 'av', text: String(ch.initiales || initialesNom(ch.nom)) }),
        el('span', { className: 'rep-driver-row__txt' }, [
          el('strong', { text: String(ch.nom || '') }),
          sous ? el('span', { className: 'rep-driver-row__sub', text: sous }) : null,
        ]),
        el('input', {
          className: 'rep-cb',
          attrs: { type: 'checkbox', checked: coche, disabled: occupe, 'aria-label': `Sélectionner ${String(ch.nom || 'ce chauffeur')}` },
          on: {
            change: (e) => {
              if (e.target.checked) {
                if (!rep.selectedChauffeurIds.includes(cid)) rep.selectedChauffeurIds.push(cid);
              } else {
                rep.selectedChauffeurIds = rep.selectedChauffeurIds.filter((id) => id !== cid);
              }
              rafraichir();
            },
          },
        }),
      ]));
    }
  }
  body.append(liste);
}

function renduEtape3(body) {
  const minDate = aujourdHuiIso();
  const maxJaune = rep.dureeMaxMin + 120;

  const carte = el('div', { className: 'gc rep-params-card' }, [
    el('label', { className: 'rep-param-row' }, [
      el('span', { className: 'rep-param-row__lbl', text: 'Date des tournées' }),
      el('input', {
        className: 'rep-input',
        attrs: { type: 'date', value: rep.date, min: minDate },
        on: {
          change: (e) => {
            const nouvelle = e.target.value;
            if (!nouvelle || nouvelle < minDate) {
              notifierBureau('Choisissez une date à partir d’aujourd’hui.', { ton: 'danger' });
              e.target.value = rep.date;
              return;
            }
            rep.date = nouvelle;
            void chargerChauffeursDisponibles(nouvelle, true);
            rafraichir();
          },
        },
      }),
    ]),
    el('label', { className: 'rep-param-row' }, [
      el('span', { className: 'rep-param-row__lbl', text: 'Départ du dépôt' }),
      creerChampHeure({
        valeur: rep.heureDepart,
        ariaLabel: 'Départ du dépôt',
        className: 'rep-input pt-input--time num',
        onInput: (val, ok) => { if (ok) rep.heureDepart = val; },
        onChange: (val) => {
          rep.heureDepart = val || '05:30';
          rafraichir();
        },
      }),
    ]),
    el('div', { className: 'rep-param-row' }, [
      el('span', { className: 'rep-param-row__lbl', text: 'Chargement au dépôt' }),
      el('div', { className: 'rep-stepper' }, [
        el('button', {
          type: 'button',
          className: 'pill pg rep-stepper__btn',
          text: '−',
          attrs: { type: 'button', 'aria-label': 'Réduire de 5 minutes', disabled: rep.chargementMin <= 0 },
          on: {
            click: () => {
              rep.chargementMin = Math.max(0, rep.chargementMin - 5);
              rafraichir();
            },
          },
        }),
        el('span', { className: 'num rep-stepper__val', text: `${rep.chargementMin} min` }),
        el('button', {
          type: 'button',
          className: 'pill pg rep-stepper__btn',
          text: '+',
          attrs: { type: 'button', 'aria-label': 'Augmenter de 5 minutes', disabled: rep.chargementMin >= 90 },
          on: {
            click: () => {
              rep.chargementMin = Math.min(90, rep.chargementMin + 5);
              rafraichir();
            },
          },
        }),
      ]),
    ]),
    el('div', { className: 'rep-param-row' }, [
      el('span', { className: 'rep-param-row__lbl', text: 'Durée maximale' }),
      el('div', { className: 'rep-stepper' }, [
        el('button', {
          type: 'button',
          className: 'pill pg rep-stepper__btn',
          text: '−',
          attrs: { 'aria-label': 'Réduire de 30 minutes', disabled: rep.dureeMaxMin <= 120 },
          on: {
            click: () => {
              rep.dureeMaxMin = Math.max(120, rep.dureeMaxMin - 30);
              rafraichir();
            },
          },
        }),
        el('span', { className: 'num rep-stepper__val', text: formaterDureeMin(rep.dureeMaxMin) }),
        el('button', {
          type: 'button',
          className: 'pill pg rep-stepper__btn',
          text: '+',
          attrs: { 'aria-label': 'Augmenter de 30 minutes', disabled: rep.dureeMaxMin >= 720 },
          on: {
            click: () => {
              rep.dureeMaxMin = Math.min(720, rep.dureeMaxMin + 30);
              rafraichir();
            },
          },
        }),
      ]),
    ]),
  ]);

  body.append(
    carte,
    el('p', {
      className: 'rep-hint',
      text: `Prise de poste à ${heureMoins(rep.heureDepart, rep.chargementMin)} : le chargement compte dans la durée de chaque tournée.`,
    }),
    el('p', {
      className: 'rep-hint',
      text: `Au-delà de ${formaterDureeMin(rep.dureeMaxMin)} : alerte jaune jusqu’à ${formaterDureeMin(maxJaune)}, rouge après.`,
    }),
  );
}

/** « 05:30 » moins 30 min → « 05:00 » (passe minuit si besoin). */
function heureMoins(hhmm, minutes) {
  const [h, m] = String(hhmm || '05:30').split(':').map(Number);
  const total = ((((h || 0) * 60 + (m || 0) - minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/* ----------------------------------------------------- Actions étape 3/4 */

async function lancerCalcul(avecConfirmation = false) {
  if (rep.calculEnCours) return;
  if (estHorsLigne()) {
    rep.horsLigne = true;
    rafraichir();
    return;
  }
  if (avecConfirmation && rep.deplacementsManuels) {
    const ok = await confirmDialog({
      title: 'Recalculer la répartition ?',
      message: 'Vos déplacements ou retraits manuels d’arrêts seront remplacés par le nouveau calcul.',
      confirmLabel: 'Recalculer',
      cancelLabel: 'Annuler',
    });
    if (!ok) return;
  }

  rep.calculEnCours = true;
  rep.menuArret = null;
  rep.menuChauffeurIdx = null;
  rep.menuAjoutChauffeur = false;
  rafraichir();

  try {
    const res = await apiRequest('repartition.calculer', {
      point_ids: [...rep.selectedPointIds],
      chauffeur_ids: rep.selectedChauffeurIds,
      date: rep.date,
      heure_depart: rep.heureDepart,
      duree_max: rep.dureeMaxMin,
      chargement_min: rep.chargementMin,
    });
    assurerCouleursUniques(res.tournees);
    rep.resultat = res;
    rep.deplacementsManuels = false;
    rep.tourneeDeplieeIdx = null;
    rep.etape = 4;
    rep.etapeMaxAtteinte = 4;
    const jjmm = formaterJjMm(rep.date);
    rep.nomsTournees = (res.tournees ?? []).map((_, idx) => `Répartition ${jjmm} · ${idx + 1}`);
  } catch (err) {
    notifierBureau(err?.message || 'Le calcul a échoué.', { ton: 'danger' });
  } finally {
    rep.calculEnCours = false;
    rafraichir();
  }
}

function assurerCouleursUniques(tournees) {
  if (!Array.isArray(tournees)) return;
  const prises = rep.tourTypes.map((tt) => tt?.couleur).filter(Boolean);
  for (const t of tournees) {
    const c = typeof t.couleur === 'string' ? t.couleur.trim().toUpperCase() : '';
    if (c && /^#[0-9A-F]{6}$/.test(c) && !prises.includes(c)) {
      t.couleur = c;
      prises.push(c);
    } else {
      t.couleur = prochaineCouleurLibre(prises);
      prises.push(t.couleur);
    }
  }
}

async function reevaluerTournees(tourneesModifieesIndices) {
  if (!rep.resultat || rep.calculEnCours) return;
  if (estHorsLigne()) {
    rep.horsLigne = true;
    rafraichir();
    return;
  }
  const payloadTournees = rep.resultat.tournees.map((t) => ({
    chauffeur_id: String(t.chauffeur.id),
    point_ids: (t.arrets ?? []).map((a) => String(a.point_id)),
  }));
  rep.calculEnCours = true;
  rafraichir();
  try {
    const res = await apiRequest('repartition.evaluer', {
      date: rep.date,
      heure_depart: rep.heureDepart,
      duree_max: rep.dureeMaxMin,
      chargement_min: rep.chargementMin,
      tournees: payloadTournees,
      modifiees: tourneesModifieesIndices,
    });
    assurerCouleursUniques(res.tournees);
    rep.resultat = res;
    rep.deplacementsManuels = true;
  } catch (err) {
    notifierBureau(err?.message || 'Impossible de recalculer ces tournées.', { ton: 'danger' });
  } finally {
    rep.calculEnCours = false;
    rafraichir();
  }
}

async function affecterAuPlanning() {
  if (!rep.resultat || rep.affectationEnCours) return;
  if (estHorsLigne()) {
    rep.horsLigne = true;
    rafraichir();
    return;
  }
  const tournees = rep.resultat.tournees ?? [];
  const rouges = tournees.filter((t) => t.niveau === 'rouge').length;
  if (rouges > 0) {
    const ok = await confirmDialog({
      title: `${rouges} tournée${rouges > 1 ? 's' : ''} dépasse${rouges > 1 ? 'nt' : ''} ${formaterDureeCourte(rep.dureeMaxMin + 120)}`,
      message: 'Affecter quand même au planning ?',
      confirmLabel: 'Affecter quand même',
      cancelLabel: 'Revenir à l’ajustement',
      danger: true,
    });
    if (!ok) return;
  }

  const jjmm = formaterJjMm(rep.date);
  const corpsTournees = tournees
    .map((t, idx) => ({
      chauffeur_id: String(t.chauffeur.id),
      point_ids: (t.arrets ?? []).map((a) => String(a.point_id)),
      nom: (rep.nomsTournees[idx] || `Répartition ${jjmm} · ${idx + 1}`).trim(),
    }))
    .filter((t) => t.point_ids.length > 0);

  if (corpsTournees.length === 0) {
    notifierBureau('Aucun arrêt à affecter.', { ton: 'danger' });
    return;
  }

  rep.affectationEnCours = true;
  rafraichir();

  try {
    await apiRequest('repartition.affecter', {
      date: rep.date,
      heure_depart: rep.heureDepart,
      duree_max: rep.dureeMaxMin,
      tournees: corpsTournees,
      enregistrer_types: rep.enregistrerTypes,
    });
    const dateCible = rep.date;
    const nbAffectees = corpsTournees.length;
    notifierBureau(
      `${nbAffectees} tournée${nbAffectees > 1 ? 's' : ''} affectée${nbAffectees > 1 ? 's' : ''} au planning du ${formaterDateLongueFr(dateCible)}`,
    );
    reinitialiser();
    setState({
      screen: SCREENS.PLANNING,
      planningDate: dateCible,
      planningDay: dateCible,
    });
    void chargerPlanning(true);
  } catch (err) {
    const conflits = Array.isArray(err?.details?.conflits) ? err.details.conflits : null;
    if (err?.status === 409 && conflits && conflits.length > 0) {
      notifierBureau(conflits.map((c) => c.message || c.chauffeur_nom).join(' · '), { ton: 'danger' });
    } else {
      notifierBureau(err?.message || 'L’affectation a échoué.', { ton: 'danger' });
    }
  } finally {
    rep.affectationEnCours = false;
    rafraichir();
  }
}

function chauffeursLibresNonUtilises() {
  const utilises = new Set((rep.resultat?.tournees ?? []).map((t) => String(t.chauffeur.id)));
  return rep.chauffeurs.filter((c) => !c.deja_affecte && !utilises.has(String(c.id)));
}

function renduEtape4(body) {
  const res = rep.resultat;
  if (!res) return;

  const tournees = Array.isArray(res.tournees) ? res.tournees : [];
  const rouges = tournees.filter((t) => t.niveau === 'rouge');
  const jaunes = tournees.filter((t) => t.niveau === 'jaune');
  const libres = chauffeursLibresNonUtilises();

  // Alertes en haut.
  if (rouges.length > 0) {
    const box = el('div', { className: 'rep-banner rep-banner--danger' }, [
      el('span', {
        text: `${rouges.length} tournée${rouges.length > 1 ? 's' : ''} dépasse${rouges.length > 1 ? 'nt' : ''} ${formaterDureeCourte(rep.dureeMaxMin + 120)} · Ajoutez un chauffeur`,
      }),
      libres.length > 0 && rep.selectedChauffeurIds.length < 10
        ? el('button', {
          type: 'button',
          className: 'pill pg rep-banner__btn',
          text: '+ Ajouter un chauffeur',
          on: {
            click: () => {
              rep.menuAjoutChauffeur = !rep.menuAjoutChauffeur;
              rafraichir();
            },
          },
        })
        : null,
    ]);
    body.append(box);
  } else if (jaunes.length > 0) {
    body.append(el('div', {
      className: 'rep-banner rep-banner--warn',
      text: `${jaunes.length} tournée${jaunes.length > 1 ? 's' : ''} dépasse${jaunes.length > 1 ? 'nt' : ''} ${formaterDureeCourte(rep.dureeMaxMin)}`,
    }));
  }

  const tropLoin = Array.isArray(res.points_trop_loin) ? res.points_trop_loin : [];
  if (tropLoin.length > 0) {
    const noms = tropLoin.map((p) => p.nom).join(', ');
    body.append(el('div', {
      className: 'rep-banner rep-banner--warn',
      text: `${tropLoin.length} point${tropLoin.length > 1 ? 's' : ''} ${tropLoin.length > 1 ? 'sont trop loin' : 'est trop loin'} pour tenir en ${formaterDureeCourte(rep.dureeMaxMin)} : ${noms}`,
    }));
  }

  // Barre d'outils résultat (Ajouter un chauffeur, Recalculer) : boutons en verre avec icône.
  const boutonOutil = (classe, svg, libelle, attrs, onClick) => {
    const ic = el('span', { className: 'rep-tool__ic', attrs: { 'aria-hidden': 'true' } });
    ic.innerHTML = svg; // SVG statique
    return el('button', {
      type: 'button',
      className: `rep-tool rep-tool--glass ${classe}`,
      attrs: { type: 'button', ...attrs },
      on: { click: onClick },
    }, [ic, el('span', { text: libelle })]);
  };
  const actionsHaut = el('div', { className: 'rep-toolbar rep-toolbar--resultat' });
  if (libres.length > 0 && rep.selectedChauffeurIds.length < 10) {
    actionsHaut.append(boutonOutil(
      `rep-tool--ajout${rep.menuAjoutChauffeur ? ' is-active' : ''}`,
      ICONE_AJOUT_CHAUFFEUR,
      'Ajouter un chauffeur',
      { disabled: rep.calculEnCours, 'aria-expanded': String(Boolean(rep.menuAjoutChauffeur)) },
      () => {
        rep.menuAjoutChauffeur = !rep.menuAjoutChauffeur;
        rafraichir();
      },
    ));
  }
  actionsHaut.append(boutonOutil(
    'rep-tool--recalcul',
    ICONE_RECALCULER,
    'Recalculer',
    { disabled: rep.calculEnCours },
    () => void lancerCalcul(true),
  ));
  body.append(actionsHaut);

  // Sélecteur verre pour ajouter un chauffeur libre.
  if (rep.menuAjoutChauffeur && libres.length > 0) {
    const choix = el('div', { className: 'gc rep-popover' }, [
      el('div', { className: 'rep-popover__title', text: 'Choisir un chauffeur libre à ajouter' }),
      ...libres.map((ch) => el('button', {
        type: 'button',
        className: 'rep-popover__item',
        text: String(ch.nom),
        on: {
          click: () => {
            rep.menuAjoutChauffeur = false;
            const cid = String(ch.id);
            if (!rep.selectedChauffeurIds.includes(cid)) rep.selectedChauffeurIds.push(cid);
            void lancerCalcul(false);
          },
        },
      })),
    ]);
    body.append(choix);
  }


  // Cartes de tournée.
  const plafondJauge = rep.dureeMaxMin + 120;
  // V1.6 : menu en verre « Déplacer vers » / « Retirer de la répartition », affiché JUSTE SOUS la ligne touchée.
  const construireMenuArret = () => {
    const { tourIdx, arretIdx, pointId, nom } = rep.menuArret;
    const tCourante = tournees[tourIdx];
    const arretObj = tCourante?.arrets?.[arretIdx] ?? null;
    const placeMeta = rep.places.find((p) => String(p.id) === String(pointId)) ?? null;
    const blocInfosConteneur = el('div', { className: 'rep-popover__infos' });
    const rendreInfos = (infosJour) => {
      blocInfosConteneur.replaceChildren(construireBlocInfosArret({
        point: {
          id: pointId,
          nom,
          adresse: arretObj?.adresse ?? placeMeta?.adresse ?? '',
        },
        tournees: tCourante ? [{
          id: null,
          nom: rep.nomsTournees?.[tourIdx] || `Tournée ${tourIdx + 1}`,
          couleur: tCourante.couleur,
          numero: arretIdx + 1,
          total: (tCourante.arrets ?? []).length,
          chauffeur: tCourante.chauffeur?.nom ?? null,
        }] : [],
        infosJour,
        sansTitre: true,
      }));
    };
    rendreInfos(null);
    void chargerInfosJour(rep.date).then((infosJour) => {
      if (infosJour && blocInfosConteneur.isConnected) rendreInfos(infosJour);
    });
    const menu = el('div', { className: 'gc rep-popover rep-popover--arret' }, [
      el('div', { className: 'rep-popover__head' }, [
        el('strong', { text: nom }),
        el('button', {
          type: 'button',
          className: 'rep-link-btn',
          text: 'Fermer',
          on: {
            click: () => {
              rep.menuArret = null;
              rafraichir();
            },
          },
        }),
      ]),
      blocInfosConteneur,
      el('div', { className: 'rep-popover__title', text: 'Déplacer vers' }),
      ...tournees.map((autre, autreIdx) => {
        if (autreIdx === tourIdx) return null;
        return el('button', {
          type: 'button',
          className: 'rep-popover__item',
          on: {
            click: () => {
              const source = tournees[tourIdx].arrets;
              const [deplace] = source.splice(arretIdx, 1);
              if (deplace) tournees[autreIdx].arrets.push(deplace);
              rep.menuArret = null;
              void reevaluerTournees([tourIdx, autreIdx]);
            },
          },
        }, [
          el('span', { className: 'rep-dot', style: { background: autre.couleur } }),
          el('span', { text: `Tournée ${autreIdx + 1} · ${nomCourt(autre.chauffeur.nom)} (${formaterDureeMin(autre.duree_min)})` }),
        ]);
      }),
      el('button', {
        type: 'button',
        className: 'rep-popover__item is-danger',
        text: 'Retirer de la répartition',
        on: {
          click: () => {
            tournees[tourIdx].arrets.splice(arretIdx, 1);
            rep.selectedPointIds.delete(pointId);
            rep.menuArret = null;
            void reevaluerTournees([tourIdx]);
          },
        },
      }),
    ]);
    return menu;
  };

  tournees.forEach((t, tIdx) => {
    const depliee = rep.tourneeDeplieeIdx === tIdx;
    const arrets = Array.isArray(t.arrets) ? t.arrets : [];
    const ratio = Math.min(100, Math.round((t.duree_min / plafondJauge) * 100));
    const niveauTexte = t.niveau === 'ok'
      ? 'Dans la limite'
      : (t.niveau === 'jaune'
        ? `Dépasse de ${formaterDureeCourte(t.depassement_min)}`
        : `Dépasse de ${formaterDureeCourte(t.depassement_min)} · ajoutez un chauffeur`);

    const btnChauffeur = el('button', {
      type: 'button',
      className: 'rep-driver-swap-btn',
      text: nomCourt(t.chauffeur.nom),
      attrs: { title: 'Échanger de chauffeur' },
      on: {
        click: (event) => {
          event.stopPropagation();
          rep.menuChauffeurIdx = rep.menuChauffeurIdx === tIdx ? null : tIdx;
          rafraichir();
        },
      },
    });

    const entete = el('div', { className: 'rep-tour-card__head' }, [
      el('span', { className: 'rep-dot', style: { background: t.couleur } }),
      el('span', { className: 'rep-tour-card__title' }, [
        document.createTextNode(`Tournée ${tIdx + 1} · `),
        btnChauffeur,
      ]),
      (() => {
        const chev = el('span', { className: 'rep-tour-card__chev', attrs: { 'aria-hidden': 'true' } });
        chev.innerHTML = ICONE_CHEVRON; // SVG statique
        return chev;
      })(),
    ]);

    const resumeLigne = el('div', {
      className: 'rep-tour-card__meta',
      text: `${formaterDureeMin(t.duree_min)} · ${arrets.length} arrêt${arrets.length > 1 ? 's' : ''} · ${t.distance_km} km · ${t.debut || t.depart} → ~${t.fin_prevue}`,
    });

    const jauge = el('div', { className: 'rep-gauge' }, [
      el('div', { className: 'rep-gauge__track' }, [
        el('div', {
          className: `rep-gauge__fill is-${t.niveau}`,
          style: { width: `${ratio}%` },
        }),
      ]),
      el('span', { className: `rep-gauge__lbl is-${t.niveau}`, text: niveauTexte }),
    ]);

    const tags = el('div', { className: 'rep-tour-card__tags' });
    if (!t.trafic) {
      tags.append(el('span', { className: 'rep-tag-muted', text: 'Sans trafic' }));
    }
    if (Number(t.creneaux_non_respectes) > 0) {
      const nbCr = Number(t.creneaux_non_respectes);
      tags.append(el('span', {
        className: 'rep-tag-orange',
        text: `${nbCr} créneau${nbCr > 1 ? 'x' : ''} non respecté${nbCr > 1 ? 's' : ''}`,
      }));
    }

    const carte = el('div', {
      className: `gc rep-tour-card ${depliee ? 'is-expanded' : ''}`,
      dataset: { idx: tIdx },
      attrs: { 'aria-expanded': String(depliee) },
      on: {
        click: (event) => {
          const carteCourante = event.currentTarget;
          if (carteCourante.dataset.anim === '1') return;
          const suivant = depliee ? null : tIdx;
          const appliquer = () => {
            rep.tourneeDeplieeIdx = suivant;
            accordeonAOuvrir = suivant;
            rafraichir();
          };
          // Une tournée déjà ouverte (celle-ci ou une autre) se referme d'abord en douceur.
          const ouverte = rootCourant?.querySelector('.rep-tour-card.is-expanded');
          if (ouverte) {
            carteCourante.dataset.anim = '1';
            fermerAccordeon(ouverte, appliquer);
          } else {
            appliquer();
          }
        },
      },
    }, [entete, resumeLigne, jauge, tags.childElementCount > 0 ? tags : null]);

    // M13 : dépôt par glisser-déposer d'un arrêt sur une autre carte de tournée (ordinateur).
    carte.addEventListener('dragover', (e) => {
      if (!rep._dragArret || rep._dragArret.tourIdx === tIdx) return;
      e.preventDefault();
      carte.classList.add('is-drop-target');
    });
    carte.addEventListener('dragleave', () => {
      carte.classList.remove('is-drop-target');
    });
    carte.addEventListener('drop', (e) => {
      carte.classList.remove('is-drop-target');
      const drag = rep._dragArret;
      rep._dragArret = null;
      if (!drag || drag.tourIdx === tIdx) return;
      e.preventDefault();
      e.stopPropagation();
      const src = tournees[drag.tourIdx]?.arrets;
      if (!src || !src[drag.arretIdx]) return;
      const [deplace] = src.splice(drag.arretIdx, 1);
      if (deplace) tournees[tIdx].arrets.push(deplace);
      rep.menuArret = null;
      void reevaluerTournees([drag.tourIdx, tIdx]);
    });

    // Menu d'échange de chauffeur (affichage seulement).
    if (rep.menuChauffeurIdx === tIdx) {
      const libresSwap = chauffeursLibresNonUtilises();
      const pop = el('div', {
        className: 'rep-popover-inline',
        on: { click: (e) => e.stopPropagation() },
      });
      if (libresSwap.length === 0) {
        pop.append(el('span', { className: 'rep-tag-muted', text: 'Aucun autre chauffeur libre.' }));
      } else {
        pop.append(
          el('div', { className: 'rep-popover__title', text: 'Remplacer par' }),
          ...libresSwap.map((ch) => el('button', {
            type: 'button',
            className: 'rep-popover__item',
            text: String(ch.nom),
            on: {
              click: () => {
                const ancienId = String(t.chauffeur.id);
                const nouveauId = String(ch.id);
                t.chauffeur = {
                  id: nouveauId,
                  nom: String(ch.nom),
                  initiales: String(ch.initiales || initialesNom(ch.nom)),
                };
                rep.selectedChauffeurIds = rep.selectedChauffeurIds.map((id) => (id === ancienId ? nouveauId : id));
                rep.menuChauffeurIdx = null;
                rafraichir();
              },
            },
          })),
        );
      }
      carte.append(pop);
    }

    // Liste dépliée des arrêts.
    if (depliee) {
      const listeArrets = el('div', {
        className: 'rep-stops-list',
        on: { click: (e) => e.stopPropagation() },
      });
      if (arrets.length === 0) {
        listeArrets.append(el('div', { className: 'rep-empty', text: 'Aucun arrêt dans cette tournée.' }));
      } else {
        arrets.forEach((a, aIdx) => {
          listeArrets.append(el('button', {
            type: 'button',
            className: 'rep-stop-row',
            attrs: { draggable: 'true' },
            on: {
              dragstart: (e) => {
                rep._dragArret = { tourIdx: tIdx, arretIdx: aIdx };
                try { e.dataTransfer?.setData('text/plain', String(a.point_id)); } catch { /* noop */ }
              },
              dragend: () => {
                rep._dragArret = null;
              },
              click: () => {
                rep.menuArret = {
                  tourIdx: tIdx,
                  arretIdx: aIdx,
                  pointId: String(a.point_id),
                  nom: String(a.nom),
                };
                rafraichir();
              },
            },
          }, [
            el('span', { className: 'rep-stop-num', style: { background: t.couleur }, text: String(aIdx + 1) }),
            el('span', { className: 'rep-stop-nom', text: String(a.nom) }),
            el('span', { className: 'num rep-stop-heure', text: String(a.arrivee_prevue || '—') }),
            el('span', { className: 'rep-stop-deplacer', text: '⇄', attrs: { 'aria-hidden': 'true', title: 'Déplacer vers une autre tournée' } }),
          ]));
          if (rep.menuArret && rep.menuArret.tourIdx === tIdx && rep.menuArret.arretIdx === aIdx) {
            const menu = construireMenuArret();
            listeArrets.append(menu);
            globalThis.requestAnimationFrame?.(() => menu.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }));
          }
        });
      }
      carte.append(listeArrets);
    }

    body.append(carte);
  });


  // Case « Enregistrer aussi comme tournées types » + noms par tournée.
  const blocTypes = el('div', { className: 'gc rep-save-types' }, [
    el('label', { className: 'rep-check-row' }, [
      el('input', {
        className: 'rep-cb',
        attrs: { type: 'checkbox', checked: rep.enregistrerTypes },
        on: {
          change: (e) => {
            rep.enregistrerTypes = Boolean(e.target.checked);
            rafraichir();
          },
        },
      }),
      el('span', { className: 'rep-check-row__txt', text: 'Enregistrer aussi comme tournées types' }),
    ]),
  ]);
  if (rep.enregistrerTypes) {
    const jjmm = formaterJjMm(rep.date);
    tournees.forEach((_, idx) => {
      if (!rep.nomsTournees[idx]) rep.nomsTournees[idx] = `Répartition ${jjmm} · ${idx + 1}`;
      blocTypes.append(el('div', { className: 'rep-type-name-row' }, [
        el('span', { className: 'rep-type-name-row__lbl', text: `Tournée ${idx + 1}` }),
        el('input', {
          className: 'rep-input',
          attrs: { type: 'text', value: rep.nomsTournees[idx], maxlength: 80 },
          on: {
            input: (e) => {
              rep.nomsTournees[idx] = e.target.value;
            },
          },
        }),
      ]));
    });
  }
  body.append(blocTypes);
}

/* ----------------------------------------------------------- Rendu global */

/** V1.7.0.1 : ouvre la répartition à une date, avec ces points déjà cochés. */
export function preparerRepartition(date, pointIds) {
  reinitialiser();
  rep.date = date;
  rep.selectedPointIds = new Set((pointIds ?? []).map(String));
}

export function quitterRepartition() {
  desactiverLasso();
  if (desabonnerTraces) {
    desabonnerTraces();
    desabonnerTraces = null;
  }
}

export function renderRepartition(root) {
  rootCourant = root;
  assurerGarde();
  // Garde la position de défilement entre deux rendus de la même étape.
  const ancienCorps = root.querySelector('.rep-body');
  const defilement = ancienCorps && Number(root.dataset.etape) === rep.etape ? ancienCorps.scrollTop : 0;
  clear(root);
  root.dataset.etape = String(rep.etape);

  const header = barreTitre({ titre: 'Répartition automatique' });

  if (!estHorsLigne() && rep.horsLigne) {
    rep.horsLigne = false;
  }
  if (estHorsLigne() || rep.horsLigne) {
    desactiverLasso();
    clearRepartitionLayer();
    const bodyOffline = el('div', { className: 'win-body rep-body' }, [
      el('div', { className: 'rep-empty', text: 'La répartition nécessite une connexion' }),
    ]);
    root.append(header, bodyOffline);
    return;
  }

  const stepsBar = barreEtapes();
  const body = el('div', { className: 'win-body rep-body' });

  if (rep.etape === 1) renduEtape1(body);
  else if (rep.etape === 2) renduEtape2(body);
  else if (rep.etape === 3) renduEtape3(body);
  else renduEtape4(body);

  // Barre du bas fixe.
  const nbPts = rep.selectedPointIds.size;
  const nbCh = rep.selectedChauffeurIds.length;
  let etapeValide = false;
  let labelSuivant = 'Continuer';
  if (rep.etape === 1) {
    etapeValide = nbPts >= 1 && nbPts <= 99;
  } else if (rep.etape === 2) {
    etapeValide = nbCh >= 1 && nbCh <= 10;
  } else if (rep.etape === 3) {
    etapeValide = Boolean(rep.date) && rep.date >= aujourdHuiIso() && !rep.calculEnCours;
    labelSuivant = rep.calculEnCours ? 'Calcul en cours…' : 'Calculer les tournées';
  } else {
    const totalArrets = (rep.resultat?.tournees ?? []).reduce((n, t) => n + (t.arrets?.length ?? 0), 0);
    etapeValide = totalArrets > 0 && !rep.calculEnCours && !rep.affectationEnCours;
    labelSuivant = rep.affectationEnCours ? 'Affectation…' : 'Affecter au planning';
  }

  const pied = el('div', { className: 'rep-foot' }, [
    el('button', {
      type: 'button',
      className: 'rep-foot__back',
      text: 'Retour',
      attrs: { disabled: rep.calculEnCours || rep.affectationEnCours },
      on: {
        click: async () => {
          if (rep.etape > 1) {
            rep.etape -= 1;
            rafraichir();
          } else {
            const ok = await demanderAbandon();
            if (ok) setState({ screen: SCREENS.PLANNING });
          }
        },
      },
    }),
    el('button', {
      type: 'button',
      className: 'pill pk rep-foot__next',
      text: labelSuivant,
      attrs: { disabled: !etapeValide },
      on: {
        click: () => {
          if (rep.etape === 1) {
            rep.etape = 2;
            rep.etapeMaxAtteinte = Math.max(rep.etapeMaxAtteinte, 2);
            if (rep.chauffeursDateChargee !== rep.date) void chargerChauffeursDisponibles(rep.date);
            rafraichir();
          } else if (rep.etape === 2) {
            rep.etape = 3;
            rep.etapeMaxAtteinte = Math.max(rep.etapeMaxAtteinte, 3);
            rafraichir();
          } else if (rep.etape === 3) {
            void lancerCalcul(false);
          } else {
            void affecterAuPlanning();
          }
        },
      },
    }),
  ]);

  root.append(header, stepsBar, body, pied);
  if (rep.calculEnCours) {
    root.append(voileCalcul(rep.etape === 4 && rep.resultat !== null));
  } else {
    window.clearInterval(minuterieCalcul);
    debutCalcul = 0;
  }
  if (defilement > 0) body.scrollTop = defilement;
  if (accordeonAOuvrir !== null) {
    const idx = accordeonAOuvrir;
    accordeonAOuvrir = null;
    ouvrirAccordeon(root, idx);
  }
  dessinerCarteRepartition();
}
