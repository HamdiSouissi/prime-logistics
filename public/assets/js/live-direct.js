// V1.3 — Écran « En direct » (admin, dispatcher) : carte des tournées du jour
// et fenêtre basse d'avancement. Données : live.today (rate_limit 30/min), et
// géométries déjà enregistrées dans le plan de la tournée (aucun appel route).
// Rafraîchi toutes les 20 s UNIQUEMENT quand l'écran est ouvert et la page visible.

import { clear, el, icon } from './ui/dom.js';
import { iconeLv } from './livraison/ui.js';
import { formatHeure24 } from './ui/format.js';
import { apiRequest, estReponseInchangee, formaterErreurApi } from './api.js';
import { getEntreprise } from './auth.js';
import { couleurTournee, enregistrerCouleursTournees, initialesNom, nomCourt } from './bureau-format.js';
import { aBlocActif, accord, estOuvert, estSensCollecte, estUniteFaite, libelleActivite, motUnite, titreUnite } from './activite-config.js';
import { notifierBureau } from './liquid-glass.js';
import { setState } from './state.js';
import { encadreNouveau, ouvrirSignalement } from './screens/signalements.js';
import { momentSignalement, valeurSignalement } from './livraison/signalements.js';
import { alertesVues } from './ui/alertes-vues.js';
import { couleurHaloEcart, estEnRetard, formaterDuree, styleEcart, texteEcart } from './ui/ecart.js';
import { clearBureauLiveLayer, getAffichageCarte, getBureauLiveLayer, getMapInstance, vueBureauGelee, autoriserMouvement } from './map.js';
import { pointsOf } from './route-style.js';
import { tronconRoutier } from './road-routes.js';
import { obtenirCoucheFleches } from './route-arrows.js';
import { creerMarqueurArret } from './map-stop-marker.js';
import { attacherPopupArret, chargerInfosJour, dateAujourdhuiIso } from './map-stop-popup.js';
import { loadSettings } from './storage.js';
import { estEnLigne } from './connectivite.js';
import { publierLive, signalerEnDirectActif } from './menubar-donnees.js';
import { alertesCoupees } from './menubar-notifs.js';
import { attenteDuJour, attentesEnCours, encadreAttente } from './screens/palettes-bureau.js';
import { formaterDuree as dureeAttente } from './livraison/blocs/attente.js';
import {
  animerEntreeNotification,
  animerSortieNotification,
  arreterRebondDock,
  attacherGlisserNotification,
  demarrerRebondDock,
} from './lg-animations.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

let minuteur = 0;
let hoteFenetre = null;          // nœud .win-body de la fenêtre basse à mettre à jour
let clickTour = null;            // rappel de clic sur une carte de tournée
let surCharge = null;            // rappel après chargement réussi de live.today
let generation = 0;              // invalide les appels asynchrones après sortie de l'écran
const toursParId = new Map();  // dernière réponse par id, pour l'écran de détail
const echecsAcquittes = new Set(); // échecs déjà fermés ou ouverts par l'utilisateur
let dernierSuccesLf = '--:--';
let dejaCharge = false;
let dernierDessinLf = 0; // instant du dernier redessin complet (un redessin au moins par minute)

function couleurPour(tour) {
  return couleurTournee(tour?.tournee_type ?? tour?.tournee_type?.nom);
}

function trierTournees(liste) {
  return [...(liste ?? [])].sort((a, b) =>
    String(a?.tournee_type?.nom ?? '').localeCompare(String(b?.tournee_type?.nom ?? ''), 'fr', { numeric: true }));
}

function svgCroixBlanche() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M2.5 2.5l7 7M9.5 2.5l-7 7');
  p.setAttribute('stroke', '#fff');
  p.setAttribute('stroke-width', '2');
  p.setAttribute('stroke-linecap', 'round');
  svg.append(p);
  return svg;
}

/** Instant réel d'une date serveur sans fuseau : lue comme heure de l'appli (Paris). */
function lireDateParis(dh) {
  const texte = typeof dh === 'string' ? dh : '';
  if (texte.length < 19) return null;
  // Les heures stockées côté serveur sont déjà des heures de Paris (conversions
  // du fuseau faites au stockage) : on les interprète comme heure de Paris.
  const brut = `${texte.slice(0, 19).replace(' ', 'T')}Z`;
  const fauxUtc = new Date(brut);
  if (Number.isNaN(fauxUtc.getTime())) return null;
  return new Date(fauxUtc.getTime() - offsetParisMs(fauxUtc));
}

function offsetParisMs(instant) {
  const nom = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find((partie) => partie.type === 'timeZoneName')?.value ?? 'GMT+00:00';
  const decoupe = /^GMT([+-])(\d{2})(?::(\d{2}))?$/.exec(nom);
  if (!decoupe) return 0;
  return (decoupe[1] === '-' ? -1 : 1) * (Number(decoupe[2]) * 3600000 + Number(decoupe[3] ?? '0') * 60000);
}

/** Heure courte « 10:52 » (les heures serveur sont déjà en heure de Paris). */
function heureCourte(dh) {
  const texte = typeof dh === 'string' ? dh : '';
  return texte.length >= 16 ? texte.slice(11, 16) : '—';
}

function minutes(numero) {
  return formaterDuree(numero);
}

/** Chiffres En cours · Livrées · Échecs · Retards (retard = écart > 5 min). */
function chiffresDirect(tours) {
  let enCours = 0;
  let livrees = 0;
  let echecs = 0;
  let retards = 0;
  for (const tour of tours ?? []) {
    if (tour.statut === 'en_cours') enCours += 1;
    livrees += Number(tour.compteurs?.livres || 0);
    echecs += Number(tour.compteurs?.echecs || 0);
    if (tour.statut === 'en_cours' && !tour.en_pause && estEnRetard(tour.ecart_min)) retards += 1;
  }
  return { enCours, livrees, echecs, retards };
}

function barreProgression(tour) {
  const total = Number(tour.compteurs?.total || 0);
  const faits = Number(tour.compteurs?.livres || 0) + Number(tour.compteurs?.echecs || 0) + Number(tour.compteurs?.sautes || 0);
  const ratio = total > 0 ? Math.min(1, faits / total) : 0;
  return el('div', { className: 'bar' }, [
    el('div', {
      className: `bar__fill${tour.en_pause ? ' is-pause' : ''}`,
      style: { width: `${Math.round(ratio * 100)}%` },
    }),
  ]);
}

/** Pastille d'écart : en retard / en avance / à l'heure / en pause. */
function pastilleEcart(tour) {
  if (tour.en_pause) {
    const depuis = tour.pause_depuis
      ? Math.round((Date.now() - (lireDateParis(tour.pause_depuis)?.getTime() ?? Date.now())) / 60000)
      : null;
    return el('span', { className: 'tag tag--pause', text: depuis !== null ? `En pause · ${minutes(depuis)}` : 'En pause' });
  }
  const ecart = tour.ecart_min;
  if (ecart === null || ecart === undefined) return null;
  return el('span', {
    className: `tag tag--ecart${estEnRetard(ecart) ? ' tag--late' : ''}`,
    style: styleEcart(ecart),
    text: texteEcart(ecart),
  });
}

/** Carte d'une tournée : pastille, nom, état, barre de progression, compteurs. */
function carteTournee(tour, lignesStatut, onClick) {
  const couleur = couleurPour(tour);
  const total = Number(tour.compteurs?.total || 0);
  const livres = Number(tour.compteurs?.livres || 0);
  const echecs = Number(tour.compteurs?.echecs || 0);
  const enRetard = !tour.en_pause && tour.statut === 'en_cours' && couleurHaloEcart(tour.ecart_min) !== null;
  const chauffeur = nomCourt(tour.chauffeur?.nom) || '—';

  let sousTexte = '';
  if (tour.statut === 'terminee') {
    sousTexte = `Terminée à ${heureCourte(tour.fin_reelle)}`;
  } else if (total > 0) {
    const parties = [`${livres}/${total} livrés`];
    if (echecs > 0) parties.push(`${echecs} échec${echecs > 1 ? 's' : ''}`);
    const colis = (tour.arrets ?? []).flatMap((a) => a.colis ?? []);
    if (colis.length > 0) parties.push(`${colis.filter((c) => estUniteFaite(c)).length}/${colis.length} ${motUnite(colis.length)}`);
    if (tour.fin_prevue) parties.push(`fin prévue ~${heureCourte(tour.fin_prevue)}`);
    sousTexte = parties.join(' · ');
  } else if (tour.depart_prevu) {
    sousTexte = `Départ prévu ${heureCourte(tour.depart_prevu)}`;
  }

  const enAttente = (tour.arrets ?? []).reduce((acc, a) => {
    const l = a.livraison;
    return acc + (l ? Math.max(0, Number(l.medias_declares || 0) - Number(l.medias_recus || 0)) : 0);
  }, 0);
  const ligneSync = enAttente > 0
    ? el('div', { className: 'sd-card__sync' }, [
      (() => {
        const ico = iconeLv('fleche-haut', { taille: 12, couleur: '#0A6CE0', epaisseur: 2.4 });
        ico.classList.add('sd-sync-arrow');
        return ico;
      })(),
      document.createTextNode(`${enAttente} photo${enAttente > 1 ? 's' : ''} en cours d'envoi`),
    ])
    : null;

  const corps = [
    el('div', { className: 'sd-card__top' }, [
      el('i', { className: 'dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'sd-card__title ell', text: `${tour.tournee_type?.nom ?? 'Tournée'} · ${chauffeur}` }),
      tour.statut === 'terminee'
        ? el('span', { className: 'tag tag--ok', text: `Terminée` })
        : pastilleEcart(tour),
    ]),
    barreProgression(tour),
    sousTexte !== '' ? el('div', { className: 'sub num ell', text: sousTexte }) : null,
    ligneSync,
    ...lignesStatut,
  ];

  const classes = `gc sd-card lg-live-card${enRetard ? ' sd-card--late' : ''}${onClick ? '' : ' sd-card--static'}`;
  return el('button', {
    type: 'button',
    className: classes,
    on: onClick ? { click: onClick } : {},
  }, corps);
}

// Tracés routiers demandés au serveur (route.legs, OSRM) quand le plan n'a pas de géométrie :
// clé = coordonnées arrondies des deux extrémités ; valeur = polyligne [lat, lng][].
const tracesRoutiers = new Map();
const demandesEnCours = new Set();
const demandesEchouees = new Map();
const demandesFaites = new Set(); // tournées déjà tracées : pas de nouvelle demande, même si un tronçon manque

function cleTroncon(a, b) {
  return `${Number(a[0]).toFixed(5)},${Number(a[1]).toFixed(5)}>${Number(b[0]).toFixed(5)},${Number(b[1]).toFixed(5)}`;
}

/** Vrai si chaque tronçon de la suite de points a déjà un tracé (plan ou serveur). */
function traceComplet(tour, noeuds) {
  // Le tracé du plan n'est pas pris pour acquis (il peut être simplifié, ex. données de démonstration) :
  // seul le tracé routier reçu du serveur compte.
  for (let i = 0; i < noeuds.length - 1; i += 1) {
    if (!tracesRoutiers.has(cleTroncon(noeuds[i].pt, noeuds[i + 1].pt)) && !tronconRoutier(noeuds[i].pt, noeuds[i + 1].pt)) return false;
  }
  return true;
}

/**
 * Demande au serveur le tracé routier des tronçons dépôt → arrêts (dans l'ordre) d'une tournée,
 * puis appelle onPret() pour redessiner. Sans effet si tout est déjà connu ou en cours.
 */
export function demanderTraceTournee(tour, depotPt, onPret) {
  const arrets = (tour?.arrets ?? []).filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lng));
  if (arrets.length === 0 || !Array.isArray(depotPt)) return;
  // Dépôt → arrêts → retour au dépôt (le détail dessine aussi le retour).
  const noeuds = [{ id: 'depot', pt: depotPt }, ...arrets.map((a) => ({ id: a.id, pt: [a.lat, a.lng] })), { id: 'depot', pt: depotPt }];
  if (traceComplet(tour, noeuds)) return;
  const cleTour = noeuds.map((n) => cleTroncon(n.pt, n.pt)).join('|');
  if (demandesEnCours.has(cleTour) || demandesFaites.has(cleTour)) return;
  const echec = demandesEchouees.get(cleTour);
  if (echec && Date.now() - echec < 120000) return; // nouvel essai au plus toutes les 2 min
  demandesEnCours.add(cleTour);

  // Morceaux de 40 points au plus (limite du serveur), qui se chevauchent d'un point.
  const morceaux = [];
  for (let debut = 0; debut < noeuds.length - 1; debut += 39) {
    morceaux.push(noeuds.slice(debut, Math.min(noeuds.length, debut + 40)));
  }
  void Promise.all(morceaux.map(async (morceau) => {
    const data = await apiRequest('route.legs', { points: morceau.map((n) => ({ lat: n.pt[0], lng: n.pt[1] })) });
    const legs = Array.isArray(data?.legs) ? data.legs : [];
    legs.forEach((leg, i) => {
      const pts = pointsOf(leg?.geometry);
      if (pts.length >= 2 && morceau[i + 1]) tracesRoutiers.set(cleTroncon(morceau[i].pt, morceau[i + 1].pt), pts);
    });
  })).then(() => {
    demandesEchouees.delete(cleTour);
    demandesFaites.add(cleTour);
    onPret?.();
  }).catch(() => {
    demandesEchouees.set(cleTour, Date.now());
  }).finally(() => {
    demandesEnCours.delete(cleTour);
  });
}

/** Géométrie enregistrée dans le plan pour un trajet (repli en ligne droite). */
export function geometrieLeg(plan, fromId, toId, fromPt, toPt) {
  // 1. Tracé routier réel reçu du serveur (route.legs, OSRM) : toujours prioritaire.
  if (fromPt && toPt) {
    const route = tracesRoutiers.get(cleTroncon(fromPt, toPt)) ?? tronconRoutier(fromPt, toPt);
    if (route) return route;
  }
  // 2. Tracé enregistré dans le plan de la tournée, en attendant.
  const legs = Array.isArray(plan?.legs) ? plan.legs : [];
  const f = String(fromId ?? '');
  const t = String(toId ?? '');
  const leg = legs.find((item) => !item?.approximate
    && String(item?.from ?? '') === f
    && String(item?.to ?? '') === t);
  if (leg) {
    const pts = pointsOf(leg.geometry);
    if (pts.length >= 2) return pts;
  }
  // 3. Ligne droite : dernier recours le temps de recevoir le tracé.
  return fromPt && toPt ? [fromPt, toPt] : [];
}

/** Concatène des segments [lat, lng] sans doublonner les jonctions. */
export function joindreSegments(segments) {
  const out = [];
  for (const seg of segments) {
    if (!Array.isArray(seg)) continue;
    for (const pt of seg) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const last = out[out.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
        out.push(pt);
      }
    }
  }
  return out;
}

/** Découpe une polyligne [lat, lng][] à la projection d'un point (position du camion). */
export function couperAuPoint(pts, pos) {
  if (!Array.isArray(pts) || pts.length < 2 || !Array.isArray(pos)) {
    return { avant: pts ?? [], apres: pts ?? [] };
  }
  const [py, px] = pos;
  let bestIdx = 0;
  let bestDist = Infinity;
  let bestProj = pts[0];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [ay, ax] = pts[i];
    const [by, bx] = pts[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const proj = [ay + dy * t, ax + dx * t];
    const d2 = (py - proj[0]) ** 2 + (px - proj[1]) ** 2;
    if (d2 < bestDist) {
      bestDist = d2;
      bestIdx = i;
      bestProj = proj;
    }
  }
  const avant = joindreSegments([pts.slice(0, bestIdx + 1), [bestProj]]);
  const apres = joindreSegments([[bestProj], pts.slice(bestIdx + 1)]);
  return { avant, apres };
}

/** Cadre la carte sur la zone visible AU-DESSUS de la fenêtre basse (.win). */
export function cadrerFenetreBureau(carte, points, { fenetreEl = null, hautEl = null, animate = false, forcer = false } = {}) {
  if (!carte || !window.L || !Array.isArray(points) || points.length === 0) return;
  if (!forcer && vueBureauGelee()) return; // bureau ordinateur : la carte reste sur les 100 km autour du dépôt
  const mapRect = carte.getContainer()?.getBoundingClientRect();
  let paddingBottom = 120;
  if (mapRect && fenetreEl) {
    const winRect = fenetreEl.getBoundingClientRect();
    if (winRect.top > 0) {
      paddingBottom = Math.max(120, Math.round(mapRect.bottom - winRect.top) + 20);
    }
  }
  let paddingTop = 40;
  if (mapRect && hautEl && !hautEl.hidden && !hautEl.closest('[hidden]')) {
    const hautRect = hautEl.getBoundingClientRect();
    if (hautRect.height > 0) {
      paddingTop = Math.max(40, Math.round(hautRect.bottom - mapRect.top) + 14);
    }
  }
  // Ordinateur : fenêtre flottante (déplaçable) ; on cadre dans la plus grande zone libre à côté, au-dessus du Dock.
  let paddingLeft = 40;
  let paddingRight = 40;
  if (mapRect && fenetreEl && window.matchMedia?.('(min-width: 1024px) and (min-height: 600px)')?.matches) {
    const winRect = fenetreEl.getBoundingClientRect();
    if (winRect.width > 0 && winRect.width < mapRect.width * 0.75) {
      const libreGauche = winRect.left - mapRect.left;
      const libreDroite = mapRect.right - winRect.right;
      if (libreDroite >= libreGauche) paddingLeft = Math.round(winRect.right - mapRect.left) + 40;
      else paddingRight = Math.round(mapRect.right - winRect.left) + 40;
      paddingBottom = 130;
      paddingTop = Math.max(60, paddingTop);
    }
  }
  const cadrer = () => carte.fitBounds(window.L.latLngBounds(points), {
    paddingTopLeft: [paddingLeft, paddingTop],
    paddingBottomRight: [paddingRight, paddingBottom],
    maxZoom: 15,
    animate: Boolean(animate),
  });
  if (forcer) autoriserMouvement(cadrer);
  else cadrer();
}

function depotEntrepriseLatLng() {
  const r = getEntreprise()?.reglages ?? null;
  if (Number.isFinite(r?.depotLat) && Number.isFinite(r?.depotLng)) {
    return [Number(r.depotLat), Number(r.depotLng)];
  }
  return [45.7390, 4.8700];
}

export function iconeCamion(tour, couleur) {
  const couleurHalo = tour?.en_pause ? null : couleurHaloEcart(tour?.ecart_min);
  const fond = tour?.en_pause ? '#8E8E93' : couleur;
  const initiales = tour?.chauffeur?.initiales || initialesNom(tour?.chauffeur?.nom);
  const halo = couleurHalo
    ? el('span', { className: 'sd-truck-halo', style: { background: couleurHalo } })
    : null;
  const cercle = el('span', {
    className: 'sd-truck',
    style: { background: fond },
    text: initiales,
  });
  const wrap = el('div', { className: 'sd-truck-wrap' }, [halo, cercle]);
  return window.L.divIcon({
    className: '',
    html: wrap.outerHTML,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

function dessinerCarte(tours, gen, hasNotif, onClickTour) {
  const carte = getMapInstance();
  const calque = getBureauLiveLayer();
  if (!carte || !calque || !window.L || gen !== generation) return;
  calque.clearLayers();
  const depotPoint = depotEntrepriseLatLng();
  const boundsPts = [depotPoint];
  const actives = trierTournees(tours.filter((tour) => tour.statut === 'en_cours'));
  const dateCarte = dateAujourdhuiIso();
  void chargerInfosJour(dateCarte);
  const arrowSegs = [];
  const arrowStops = [depotPoint];
  const pointsDejaDessines = new Map(); // lieuKey -> { marker, arret, tournees: [...] }
  for (const tour of actives) {
    const couleur = couleurPour(tour);
    const arrets = (tour.arrets ?? []).filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lng));
    const faits = arrets.filter((a) => a.statut !== 'a_venir');
    const restants = arrets.filter((a) => a.statut === 'a_venir');
    const pos = tour.position && Number.isFinite(tour.position.lat) && Number.isFinite(tour.position.lng)
      ? [tour.position.lat, tour.position.lng]
      : null;

    const noeudsFaits = [{ id: 'depot', pt: depotPoint }, ...faits.map((a) => ({ id: a.id, pt: [a.lat, a.lng] }))];
    const segmentsFaits = [];
    for (let i = 0; i < noeudsFaits.length - 1; i += 1) {
      segmentsFaits.push(geometrieLeg(tour.plan, noeudsFaits[i].id, noeudsFaits[i + 1].id, noeudsFaits[i].pt, noeudsFaits[i + 1].pt));
    }
    const dernierFait = noeudsFaits[noeudsFaits.length - 1];
    const prochain1 = restants[0] ?? null;
    const prochain2 = restants[1] ?? null;
    const segmentsReste = [];

    if (pos && prochain1) {
      const legCourant = geometrieLeg(tour.plan, dernierFait.id, prochain1.id, dernierFait.pt, [prochain1.lat, prochain1.lng]);
      const { avant, apres } = couperAuPoint(legCourant, pos);
      segmentsFaits.push(avant);
      segmentsReste.push(apres);
      if (prochain2) {
        segmentsReste.push(geometrieLeg(tour.plan, prochain1.id, prochain2.id, [prochain1.lat, prochain1.lng], [prochain2.lat, prochain2.lng]));
      }
    } else if (pos) {
      segmentsFaits.push([dernierFait.pt, pos]);
    } else if (prochain1) {
      segmentsReste.push(geometrieLeg(tour.plan, dernierFait.id, prochain1.id, dernierFait.pt, [prochain1.lat, prochain1.lng]));
      if (prochain2) {
        segmentsReste.push(geometrieLeg(tour.plan, prochain1.id, prochain2.id, [prochain1.lat, prochain1.lng], [prochain2.lat, prochain2.lng]));
      }
    }

    const ligneFaite = joindreSegments(segmentsFaits);
    if (ligneFaite.length >= 2) {
      window.L.polyline(ligneFaite, {
        color: couleur,
        weight: 4,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(calque);
      boundsPts.push(...ligneFaite);
    }

    const ligneReste = joindreSegments(segmentsReste);
    if (ligneReste.length >= 2) {
      window.L.polyline(ligneReste, {
        color: couleur,
        weight: 4,
        opacity: 0.75,
        dashArray: '2 8',
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(calque);
      boundsPts.push(...ligneReste);
      arrowSegs.push({ points: ligneReste, done: false });
    }
    for (const a of arrets) {
      arrowStops.push([a.lat, a.lng]);
    }

    // Marqueurs colorés et numérotés des arrêts de la tournée (fabrique unifiée V1.7.2).
    const totalArrets = arrets.length;
    arrets.forEach((a, idx) => {
      const cleLieu = String(a.lieu_id ?? `${a.lat},${a.lng}`);
      const num = idx + 1;
      const etat = a.statut === 'echec'
        ? 'echec'
        : (a.statut !== 'a_venir'
          ? 'fait'
          : (a === prochain1 ? 'prochain' : 'normal'));
      const entreeTournee = {
        id: tour.tournee_type?.id ?? null,
        nom: tour.tournee_type?.nom ?? 'Tournée',
        couleur,
        numero: num,
        total: totalArrets,
        chauffeur: tour.chauffeur?.nom ?? null,
        affectationId: tour.affectation_id ?? null,
        tourId: tour.id ?? null,
      };
      const existant = pointsDejaDessines.get(cleLieu);
      if (existant) {
        existant.tournees.push(entreeTournee);
      } else {
        const mk = creerMarqueurArret([a.lat, a.lng], {
          couleur,
          numero: num,
          etat,
          keyboard: false,
        }).addTo(calque);
        pointsDejaDessines.set(cleLieu, { marker: mk, arret: a, tournees: [entreeTournee] });
        boundsPts.push([a.lat, a.lng]);
      }
    });

    if (pos) {
      const marqueur = window.L.marker(pos, {
        icon: iconeCamion(tour, couleur),
        zIndexOffset: !tour.en_pause && estEnRetard(tour.ecart_min) ? 300 : 200,
      }).addTo(calque);
      if (onClickTour) marqueur.on('click', () => onClickTour(tour));
      boundsPts.push(pos);
    }
  }

  for (const { marker, arret, tournees } of pointsDejaDessines.values()) {
    attacherPopupArret(marker, {
      point: { id: arret.lieu_id ?? arret.id, nom: arret.nom, adresse: arret.adresse },
      tournees,
      dateIso: dateCarte,
      map: carte,
    });
  }

  cadrerFenetreBureau(carte, boundsPts, {
    fenetreEl: document.getElementById('endirect-screen'),
    hautEl: hasNotif ? document.querySelector('#bureau-root .sd-notif') : null,
    animate: false,
  });
  obtenirCoucheFleches(carte).maj(getAffichageCarte().traces ? arrowSegs : [], arrowStops);
  for (const tour of actives) {
    demanderTraceTournee(tour, depotPoint, () => {
      if (gen === generation) dessinerCarte(tours, gen, hasNotif, onClickTour);
    });
  }
}

function bandeauHorsLigne() {
  return el('div', { className: 'sd-offline' }, [
    icon('alert', 16, { stroke: 2 }),
    document.createTextNode(` Hors ligne · données de ${dernierSuccesLf}`),
  ]);
}

/* ------------------------------------------------------------------ V1.7.0.1 : activité Colis */

/** Colis des arrêts, sans doublon de code. */
function colisDeTournees(tours) {
  const parCode = new Map();
  for (const tour of tours) for (const a of tour.arrets ?? []) for (const c of a.colis ?? []) parCode.set(c.code, c);
  return [...parCode.values()];
}

let dernieresTournees = [];
const nbRemis = (colis) => colis.filter((c) => estUniteFaite(c)).length;

/** Arrêts à venir dont l'arrivée prévue (retard compris) dépasse la fin du créneau. */
function creneauxEnDanger(liste) {
  const maintenant = new Date();
  const baseJour = `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, '0')}-${String(maintenant.getDate()).padStart(2, '0')}`;
  const enDanger = [];
  for (const tour of liste) {
    if (tour.statut !== 'en_cours') continue;
    const retardMin = Math.max(0, Number(tour.ecart_min) || 0);
    for (const a of tour.arrets ?? []) {
      if (a.statut !== 'a_venir' || !a.creneau_fin) continue;
      const finMs = Date.parse(`${baseJour}T${String(a.creneau_fin).slice(0, 5)}:00`);
      if (!Number.isFinite(finMs)) continue;
      const baseArr = a.arrivee_prevue ? Date.parse(String(a.arrivee_prevue).replace(' ', 'T')) : NaN;
      const prevuMs = Number.isFinite(baseArr) ? baseArr + retardMin * 60000 : (maintenant.getTime() + retardMin * 60000);
      if (prevuMs > finMs) {
        enDanger.push({ tour, arret: a, finMs, prevuMs });
      }
    }
  }
  return enDanger.sort((x, y) => x.finMs - y.finMs);
}

/** Encadré EB7 « Créneau en danger » (recalculé à chaque minute, même sur 304). */
function encadreCreneauDanger(liste) {
  const dangers = creneauxEnDanger(liste);
  if (!dangers.length) return null;
  const { arret, prevuMs } = dangers[0];
  const prevuH = formatHeure24(new Date(prevuMs));
  const finH = String(arret.creneau_fin).slice(0, 5);
  const suite = dangers.length > 1 ? ` · et ${dangers.length - 1} autre${dangers.length - 1 > 1 ? 's' : ''}` : '';
  const tel = String(arret.telephone ?? '').trim();
  return el('div', { className: 'lv-card en-creneau-danger', attrs: { 'data-en-danger': '1' } }, [
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'pa-fort', text: 'Créneau en danger' }),
      el('div', { className: 'lv-sub', text: `${arret.nom} · limite ${finH}, prévu ${prevuH}${suite}` }),
    ]),
    tel ? el('a', {
      className: 'lv-pill w en-btn-prevenir',
      attrs: { href: `tel:${tel.replace(/\s+/g, '')}` },
      text: 'Prévenir',
    }) : null,
  ]);
}

function etatColis(tour) {
  if (tour.statut === 'terminee') return el('span', { className: 'lv-tag t-n', text: 'Terminée' });
  if (tour.en_pause) {
    const pause = pastilleEcart(tour);
    pause.classList.add('co-pause');
    return pause;
  }
  const ecart = tour.ecart_min;
  if (ecart === null || ecart === undefined) return null;
  if (estEnRetard(ecart)) return el('span', { className: 'lv-tag t-o', text: `Retard ${formaterDuree(ecart)}` });
  const texte = texteEcart(ecart);
  return texte ? el('span', { className: 'lv-tag t-g', text: texte }) : null;
}

function carteTourneeColis(tour, onClick, attend = false) {
  const couleur = couleurPour(tour);
  const arrets = [...(tour.arrets ?? [])].sort((a, b) => a.position - b.position);
  const colis = colisDeTournees([tour]);
  const remis = nbRemis(colis);
  const faits = Number(tour.compteurs?.livres || 0) + Number(tour.compteurs?.echecs || 0) + Number(tour.compteurs?.sautes || 0);
  const total = Number(tour.compteurs?.total || 0);
  const echecs = Number(tour.compteurs?.echecs || 0);
  const courant = arrets.find((a) => a.statut === 'a_venir');

  let ligne = '';
  if (tour.statut === 'terminee') ligne = `Terminée à ${heureCourte(tour.fin_reelle)}`;
  else if (tour.statut === 'pas_partie') ligne = tour.depart_prevu ? `Départ prévu ${String(tour.depart_prevu).length >= 16 ? heureCourte(tour.depart_prevu) : String(tour.depart_prevu).slice(0, 5)}` : 'Pas encore partie';
  else if (courant) {
    const arrive = Boolean(courant.arrivee_reelle) && !courant.fin_sur_place;
    ligne = [`${arrive ? 'Chez' : 'Vers'} ${courant.nom}`, String(courant.adresse ?? '').split(',')[0]].filter(Boolean).join(' · ');
  }
  const plus = [
    echecs > 0 ? `${echecs} échec${echecs > 1 ? 's' : ''}` : null,
    tour.statut === 'en_cours' && tour.fin_prevue ? `fin prévue ~${heureCourte(tour.fin_prevue)}` : null,
  ].filter(Boolean).join(' · ');
  const enAttente = arrets.reduce((acc, a) => acc + (a.livraison
    ? Math.max(0, Number(a.livraison.medias_declares || 0) - Number(a.livraison.medias_recus || 0)) : 0), 0);

  const barre = el('i');
  barre.style.width = `${colis.length ? Math.round((remis / colis.length) * 100) : 0}%`;
  barre.style.background = couleur;
  const pastille = el('i', { className: 'co-tour__point', attrs: { 'aria-hidden': 'true' } });
  pastille.style.background = couleur;
  const enRetard = !tour.en_pause && tour.statut === 'en_cours' && couleurHaloEcart(tour.ecart_min) !== null;

  return el('button', {
    type: 'button',
    className: `gc sd-card co-tour${enRetard ? ' sd-card--late' : ''}${onClick ? '' : ' sd-card--static'}`,
    attrs: { title: tour.tournee_type?.nom ?? 'Tournée' },
    on: onClick ? { click: onClick } : {},
  }, [
    el('span', { className: 'co-tour__tete' }, [
      pastille,
      el('b', { className: 'ell', text: nomCourt(tour.chauffeur?.nom) || tour.tournee_type?.nom || 'Tournée' }),
      attend ? el('span', { className: 'lv-tag t-o', text: 'En attente' }) : etatColis(tour),
    ]),
    ligne ? el('span', { className: 'co-tour__ligne', text: ligne }) : null,
    el('span', { className: 'co-tour__barre', attrs: { 'aria-hidden': 'true' } }, [barre]),
    el('span', { className: 'co-tour__pied' }, [
      // Tournée pas encore partie : le serveur n'envoie pas ses colis, on n'affiche pas « 0/0 ».
      colis.length ? el('span', {}, [el('b', { text: `${remis}/${colis.length}` }), document.createTextNode(` ${motUnite(colis.length)}`)]) : el('span'),
      el('span', { text: `${faits} sur ${total} arrêts` }),
    ]),
    plus ? el('span', { className: 'co-tour__plus', text: plus }) : null,
    enAttente > 0 ? el('span', { className: 'sd-card__sync' }, [
      iconeLv('fleche-haut', { taille: 12, couleur: '#0A6CE0', epaisseur: 2.4 }),
      document.createTextNode(`${enAttente} photo${enAttente > 1 ? 's' : ''} en cours d'envoi`),
    ]) : null,
  ].filter(Boolean));
}

/** Cinq arrêts finis au plus, du plus récent au plus ancien (réponse live.today déjà reçue). */
function derniersEvenements(liste, signalements = []) {
  let finis = liste.flatMap((tour) => (tour.arrets ?? [])
    .filter((a) => a.fin_sur_place && (a.statut === 'livre' || a.statut === 'echec'))
    .map((a) => ({ tour, a })))
    .sort((x, y) => String(y.a.fin_sur_place).localeCompare(String(x.a.fin_sur_place)))
    .slice(0, 5);
  // V1.7.0.3 : les signalements du jour s'intercalent, à leur heure.
  if (signalements.length) {
    const releves = signalements.map((s) => ({
      tour: { chauffeur: { nom: s.chauffeur_nom } },
      a: { nom: s.lieu_nom || 'Dépôt', fin_sur_place: s.releve_le },
      signalement: s,
    }));
    finis = [...finis, ...releves]
      .sort((x, y) => String(y.a.fin_sur_place).replace('T', ' ').localeCompare(String(x.a.fin_sur_place).replace('T', ' ')))
      .slice(0, 5);
  }
  if (finis.length === 0) return [];
  const resultat = (a, signalement) => {
    if (signalement) return ['t-r', signalement.type === 'temperature' ? valeurSignalement(signalement) : 'Scellé'];
    if (a.statut === 'echec') return ['t-r', 'Échec'];
    const colis = a.colis ?? [];
    const refuses = colis.filter((c) => c.statut === 'refuse' || c.statut === 'avarie').length;
    if (refuses > 0) return ['t-r', `${refuses} non accepté${refuses > 1 ? 's' : ''}`];
    const remis = nbRemis(colis);
    return ['t-g', colis.length ? `${remis} ${accord('remis', `livrée${remis > 1 ? 's' : ''}`)}` : 'Livré'];
  };
  return [
    el('div', { className: 'co-titre' }, [el('span', { text: 'DERNIERS ÉVÉNEMENTS' })]),
    el('div', { className: 'gc co-evts' }, finis.map(({ tour, a, signalement }) => {
      const [ton, texte] = resultat(a, signalement);
      return el('div', { className: 'co-evt' }, [
        el('span', { className: 'num co-evt__heure', text: signalement ? momentSignalement(a.fin_sur_place, '') : heureCourte(a.fin_sur_place) }),
        el('span', { className: 'co-evt__corps' }, [
          el('span', { className: 'co-evt__point ell', text: a.nom }),
          el('span', { className: 'sub ell', text: [nomCourt(tour.chauffeur?.nom), a.motif_echec].filter(Boolean).join(' · ') }),
        ]),
        el('span', { className: `lv-tag ${ton}`, text: texte }),
      ]);
    })),
  ];
}

/** Palettes : arrivées sur site et arrêts finis, avec le nombre de réserves de chacun. */
function evenementsReserves(liste, reserves) {
  const parArret = new Map();
  for (const r of reserves) parArret.set(String(r.arret_id), (parArret.get(String(r.arret_id)) ?? 0) + 1);
  const evenements = liste.flatMap((tour) => (tour.arrets ?? []).flatMap((a) => {
    if (a.fin_sur_place && (a.statut === 'livre' || a.statut === 'echec')) return [{ tour, a, le: a.fin_sur_place }];
    return a.statut === 'a_venir' && a.arrive_le ? [{ tour, a, le: a.arrive_le, arrivee: true }] : [];
  }))
    .sort((x, y) => String(y.le).replace('T', ' ').localeCompare(String(x.le).replace('T', ' ')))
    .slice(0, 5);
  if (!evenements.length) return [];
  const resultat = ({ a, arrivee }) => {
    if (arrivee) return ['t-n', 'Arrivée'];
    if (a.statut === 'echec') return ['t-r', 'Échec'];
    const n = parArret.get(String(a.id)) ?? 0;
    if (n) return ['t-o', `${n} réserve${n > 1 ? 's' : ''}`];
    const colis = a.colis ?? [];
    const remis = nbRemis(colis);
    return ['t-g', colis.length ? `${remis} ${accord('remis', `livrée${remis > 1 ? 's' : ''}`)}` : 'Livré'];
  };
  return [
    el('div', { className: 'co-titre' }, [el('span', { text: 'DERNIERS ÉVÉNEMENTS' })]),
    el('div', { className: 'gc co-evts' }, evenements.map((evenement) => {
      const [ton, texte] = resultat(evenement);
      return el('div', { className: 'co-evt' }, [
        el('span', { className: 'num co-evt__heure', text: heureCourte(evenement.le) }),
        el('span', { className: 'co-evt__corps' }, [
          el('span', { className: 'co-evt__point ell', text: evenement.a.nom }),
          el('span', { className: 'sub ell', text: nomCourt(evenement.tour.chauffeur?.nom) }),
        ]),
        el('span', { className: `lv-tag ${ton}`, text: texte }),
      ]);
    })),
  ];
}

function contenuFenetreColis(liste, { horsLigne, onClickTour, signalements = [], donnees = null }) {
  const reserves = estOuvert('reserves');
  const avecSignalements = estOuvert('signalements');
  const aujourdhui = new Date().toDateString();
  const duJour = signalements.filter((s) => new Date(String(s.releve_le).replace(' ', 'T')).toDateString() === aujourdhui);
  const enCours = trierTournees(liste.filter((tour) => tour.statut === 'en_cours'));
  const pasParties = trierTournees(liste.filter((tour) => tour.statut === 'pas_partie'));
  const colis = colisDeTournees(liste);
  const toutesTerminees = liste.length > 0 && liste.every((tour) => tour.statut === 'terminee');
  const chiffre = (libelle, valeur, classe = '') => el('div', {}, [
    el('small', { text: libelle }),
    el('b', { className: classe, text: valeur }),
  ]);
  const avecAttente = aBlocActif('attente');
  const attendent = new Set(avecAttente ? attentesEnCours(donnees).map((x) => String(x.tour.id)) : []);
  const cartes = [...enCours, ...pasParties].map((tour) => carteTourneeColis(tour, onClickTour ? () => onClickTour(tour) : null, attendent.has(String(tour.id))));
  const reservesDuJour = reserves ? signalements.filter((s) => s.type === 'reserve'
    && new Date(String(s.releve_le).replace(' ', 'T')).toDateString() === aujourdhui) : [];
  const collecte = estSensCollecte();
  const totalEchecs = liste.reduce((s, t) => s + Number(t.compteurs?.echecs || 0), 0);
  return [
    el('div', { className: 'gc co-chiffres co-direct__chiffres' }, reserves ? [
      chiffre(`${titreUnite()} ${accord('remis', 'livrées')}`, `${nbRemis(colis)}/${colis.length}`, 'is-vert'),
      chiffre('Réserves', String(reservesDuJour.length), reservesDuJour.length ? 'is-brun' : ''),
      avecAttente
        ? chiffre('Attente du jour', dureeAttente(attenteDuJour(donnees)))
        : chiffre('En cours', String(enCours.length)),
    ] : collecte ? [
      chiffre('Unités enlevées', `${nbRemis(colis)}/${colis.length}`, 'is-vert'),
      chiffre('Échecs', String(totalEchecs), totalEchecs ? 'is-rouge' : ''),
      chiffre('En cours', String(enCours.length)),
    ] : [
      chiffre(`${titreUnite()} ${accord('remis', 'livrées')}`, `${nbRemis(colis)}/${colis.length}`, 'is-vert'),
      avecSignalements
        ? chiffre('Signalements', String(duJour.length), duJour.length ? 'is-rouge' : '')
        : chiffre('À ramener', String(colis.filter((c) => ['retour', 'refuse', 'avarie'].includes(c.statut)).length), 'is-brun'),
      chiffre('En cours', String(enCours.length)),
    ]),
    horsLigne ? bandeauHorsLigne() : null,
    collecte ? encadreCreneauDanger(liste) : null,
    avecSignalements ? encadreNouveau(signalements, null, (id) => void ouvrirSignalement(id, apresAlerteVue)) : null,
    avecAttente ? encadreAttente(donnees) : null,
    cartes.length > 0 ? el('div', { className: 'co-titre' }, [el('span', { text: 'TOURNÉES EN COURS' })]) : null,
    el('div', { className: 'sd-list' }, cartes.length > 0
      ? cartes
      : [el('div', {
        className: 'gc sd-empty',
        text: toutesTerminees ? 'Toutes les tournées du jour sont terminées.' : 'Aucune tournée prévue pour aujourd’hui.',
      })]),
    ...(reserves ? evenementsReserves(liste, reservesDuJour) : derniersEvenements(liste, avecSignalements ? duJour : [])),
  ].filter(Boolean);
}

/* ------------------------------------------------------- V1.7.0.2 : activités à mesures et consignes */

const DECISIONS = { reserve: 'accepté avec réserve', refuse: 'refusé par le client' };
const degres = (valeur) => `${String(valeur).replace('.', ',').replace('-', '−')} °C`;

/** Un encadré rouge par alerte du jour, tant que la fiche n'a pas été ouverte. */
function encadresAlertes(liste) {
  const vues = alertesVues();
  return liste.flatMap((tour) => (tour.arrets ?? [])
    .filter((a) => !vues.has(String(a.id)))
    .flatMap((a) => (a.alertes_temperature ?? []).map((alerte) => el('div', { className: 'ch-alerte' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'ch-alerte__titre', text: `${degres(alerte.valeur)} chez ${a.nom}` }),
        el('div', { className: 'ch-alerte__sous', text: [alerte.libelle, DECISIONS[alerte.decision] ?? ''].filter(Boolean).join(' · ') }),
      ]),
      el('button', {
        type: 'button',
        className: 'lv-pill w',
        text: 'Voir',
        on: { click: () => void import('./livraison/fiche.js').then((m) => m.ouvrirFicheLivraison({ arretId: a.id })) },
      }),
    ]))));
}

function evenementsControle(liste) {
  const finis = liste.flatMap((tour) => (tour.arrets ?? [])
    .filter((a) => a.fin_sur_place && (a.statut === 'livre' || a.statut === 'echec'))
    .map((a) => ({ tour, a })))
    .sort((x, y) => String(y.a.fin_sur_place).localeCompare(String(x.a.fin_sur_place)))
    .slice(0, 5);
  if (finis.length === 0) return [];
  const resultat = (a) => {
    if (a.statut === 'echec') return ['t-r', 'Échec'];
    const alerte = a.alertes_temperature?.[0];
    if (alerte) return ['t-r', degres(alerte.valeur)];
    const n = a.ecarts?.length ?? 0;
    return n ? ['t-o', `${n} écart${n > 1 ? 's' : ''}`] : ['t-g', 'Livré'];
  };
  return [
    el('div', { className: 'co-titre' }, [el('span', { text: 'DERNIERS ÉVÉNEMENTS' })]),
    el('div', { className: 'gc co-evts' }, finis.map(({ tour, a }) => {
      const [ton, texte] = resultat(a);
      return el('div', { className: 'co-evt' }, [
        el('span', { className: 'num co-evt__heure', text: heureCourte(a.fin_sur_place) }),
        el('span', { className: 'co-evt__corps' }, [
          el('span', { className: 'co-evt__point ell', text: a.nom }),
          el('span', { className: 'sub ell', text: [nomCourt(tour.chauffeur?.nom), a.motif_echec].filter(Boolean).join(' · ') }),
        ]),
        el('span', { className: `lv-tag ${ton}`, text: texte }),
      ]);
    })),
  ];
}

function contenuFenetreControle(liste, { horsLigne, onClickTour }) {
  const enCours = trierTournees(liste.filter((tour) => tour.statut === 'en_cours'));
  const pasParties = trierTournees(liste.filter((tour) => tour.statut === 'pas_partie'));
  const somme = (lire) => liste.reduce((n, tour) => n + Number(lire(tour) || 0), 0);
  const alertes = somme((t) => t.alertes_total);
  const toutesTerminees = liste.length > 0 && liste.every((tour) => tour.statut === 'terminee');
  const chiffre = (libelle, valeur, classe = '') => el('div', {}, [
    el('small', { text: libelle }),
    el('b', { className: classe, text: valeur }),
  ]);
  const cartes = [...enCours, ...pasParties].map((tour) => carteTourneeColis(tour, onClickTour ? () => onClickTour(tour) : null));
  return [
    el('div', { className: 'gc co-chiffres co-direct__chiffres' }, [
      chiffre('Arrêts livrés', `${somme((t) => t.compteurs?.livres)}/${somme((t) => t.compteurs?.total)}`, 'is-vert'),
      chiffre('Écarts', String(somme((t) => t.ecarts_total)), 'is-brun'),
      chiffre('Alertes température', String(alertes), alertes ? 'is-rouge' : ''),
    ]),
    horsLigne ? bandeauHorsLigne() : null,
    ...encadresAlertes(liste),
    cartes.length > 0 ? el('div', { className: 'co-titre' }, [el('span', { text: 'TOURNÉES EN COURS' })]) : null,
    el('div', { className: 'sd-list' }, cartes.length > 0
      ? cartes
      : [el('div', {
        className: 'gc sd-empty',
        text: toutesTerminees ? 'Toutes les tournées du jour sont terminées.' : 'Aucune tournée prévue pour aujourd’hui.',
      })]),
    ...evenementsControle(liste),
  ].filter(Boolean);
}

/** Une alerte vient d'être consultée : l'encadré disparaît sans attendre le prochain rafraîchissement. */
function apresAlerteVue() {
  if (!hoteFenetre?.isConnected) return;
  dejaCharge = false;
  void chargerEnDirect({ fenetre: hoteFenetre, onClickTour: clickTour, onCharge: surCharge });
}

/** Corps de la fenêtre basse : chiffres + cartes des tournées. */
function construireContenuFenetre(liste, { horsLigne, onClickTour, signalements, donnees }) {
  if (estOuvert('unites')) return contenuFenetreColis(liste, { horsLigne, onClickTour, signalements, donnees });
  if (estOuvert('consignes')) return contenuFenetreControle(liste, { horsLigne, onClickTour });
  const chiffres = chiffresDirect(liste);
  const enCours = trierTournees(liste.filter((tour) => tour.statut === 'en_cours'));
  const pasParties = trierTournees(liste.filter((tour) => tour.statut === 'pas_partie'));
  // V1.4 : une tournée terminée quitte « En direct » (elle reste dans l'Historique) ;
  // ses livraisons et échecs restent comptés dans les chiffres du jour.
  const toutesTerminees = liste.length > 0 && liste.every((tour) => tour.statut === 'terminee');

  const cartes = [];
  enCours.forEach((tour) => cartes.push(carteTournee(tour, [], onClickTour ? () => onClickTour(tour) : null)));
  pasParties.forEach((tour) => cartes.push(carteTournee(tour, [], onClickTour ? () => onClickTour(tour) : null)));

  const kpis = el('div', { className: 'gc sd-kpis' }, [
    el('div', { className: 'sd-kpi' }, [
      el('div', { className: 'sub sd-kpi__lbl', text: 'En cours' }),
      el('div', { className: 'num sd-kpi__val', text: String(chiffres.enCours) }),
    ]),
    el('div', { className: 'sd-kpi' }, [
      el('div', { className: 'sub sd-kpi__lbl', text: libelleActivite('fait_pluriel', 'Livrées') }),
      el('div', { className: 'num sd-kpi__val is-ok', text: String(chiffres.livrees) }),
    ]),
    el('div', { className: 'sd-kpi' }, [
      el('div', { className: 'sub sd-kpi__lbl', text: 'Échecs' }),
      el('div', { className: 'num sd-kpi__val is-fail', text: String(chiffres.echecs) }),
    ]),
    el('div', { className: 'sd-kpi' }, [
      el('div', { className: 'sub sd-kpi__lbl', text: 'Retards' }),
      el('div', { className: 'num sd-kpi__val', text: String(chiffres.retards) }),
    ]),
  ]);

  const listWrap = el('div', { className: 'sd-list' }, cartes.length > 0
    ? cartes
    : [el('div', {
      className: 'gc sd-empty',
      text: toutesTerminees ? 'Toutes les tournées du jour sont terminées.' : 'Aucune tournée prévue pour aujourd’hui.',
    })]);

  return [kpis, horsLigne ? bandeauHorsLigne() : null, listWrap].filter(Boolean);
}

/** Accès à une tournée du dernier chargement (écran de détail). */
export function obtenirTour(id) {
  return toursParId.get(String(id)) ?? null;
}

function cacherNotificationEchec() {
  const node = document.querySelector('#bureau-root .sd-notif');
  if (node) node.hidden = true;
}

function afficherNotificationEchec(echecs) {
  if (alertesCoupees()) {
    cacherNotificationEchec();
    return false;
  }
  const env = globalThis.document?.body?.dataset?.env === 'prod' ? 'prod' : 'dev';
  if (loadSettings(env).notifEchecs === false) {
    cacherNotificationEchec();
    return false;
  }
  const bureauRoot = document.getElementById('bureau-root');
  if (!bureauRoot || echecs.length === 0) {
    cacherNotificationEchec();
    return false;
  }
  const dernier = echecs[echecs.length - 1];
  const nomTour = dernier.tour.tournee_type?.nom ?? 'Tournée';
  const nomChauffeur = nomCourt(dernier.tour.chauffeur?.nom) || '—';
  const heure = heureCourte(dernier.arret.fin_sur_place ?? dernier.arret.arrivee_reelle);
  const titre = echecs.length > 1
    ? `${echecs.length} échecs · ${nomTour} · ${nomChauffeur}`
    : `Échec · ${nomTour} · ${nomChauffeur}`;
  const detailParties = [
    dernier.arret.nom ?? 'Arrêt',
    dernier.arret.motif_echec ?? 'Échec',
    heure !== '—' ? heure : '',
  ].filter(Boolean);

  let notif = bureauRoot.querySelector('.sd-notif');
  const etaitCache = !notif || notif.hidden;
  if (!notif) {
    notif = el('div', { className: 'lg sd-notif', attrs: { role: 'status' } });
    const dock = bureauRoot.querySelector('#lg-dock');
    if (dock) bureauRoot.insertBefore(notif, dock);
    else bureauRoot.append(notif);
  }
  const acquitter = () => {
    for (const e of echecs) echecsAcquittes.add(String(e.arret.id));
  };
  clear(notif);
  notif.hidden = false;
  notif.append(
    el('span', { className: 'sd-notif__ic', attrs: { 'aria-hidden': 'true' } }, [svgCroixBlanche()]),
    el('span', { className: 'sd-notif__body' }, [
      el('span', { className: 'sd-notif__meta' }, [
        el('span', { text: 'PRIME LOGISTICS' }),
        el('span', { text: 'maintenant' }),
      ]),
      el('span', { className: 'sd-notif__title', text: titre }),
      el('span', { className: 'sd-notif__detail', text: detailParties.join(' · ') }),
    ]),
    el('button', {
      type: 'button',
      className: 'lens sd-notif__btn',
      text: 'Voir',
      on: {
        click: () => {
          acquitter();
          animerSortieNotification(notif, () => { notif.hidden = true; });
          const tourId = String(dernier.tour.id);
          setState({ enDirectDetailId: obtenirTour(tourId) ? tourId : null });
        },
      },
    }),
  );
  attacherGlisserNotification(notif, () => {
    acquitter();
    notif.hidden = true;
  });
  if (etaitCache) {
    animerEntreeNotification(notif);
  }
  return true;
}

/** Charge live.today et met à jour fenêtre + carte (un seul appel). */
export async function chargerEnDirect({ fenetre = hoteFenetre, onClickTour = clickTour, onCharge = surCharge, initial = false } = {}) {
  if (!fenetre?.isConnected) return;
  const gen = generation;
  if (initial) demarrerRebondDock('endirect');
  try {
    const data = await apiRequest('live.today');
    if (gen !== generation) return;
    publierLive(data);
    // Perf : réponse inchangée (304) et fenêtre à jour : on ne redessine pas (au plus une minute sans redessin).
    if (dejaCharge && estReponseInchangee(data) && estEnLigne() && !fenetre.querySelector('.sd-offline')
      && Date.now() - dernierDessinLf < 60_000) {
      dernierSuccesLf = formatHeure24(new Date());
      return;
    }
    dernierDessinLf = Date.now();
    const liste = Array.isArray(data?.tours) ? data.tours : [];
    enregistrerCouleursTournees(liste);
    toursParId.clear();
    for (const tour of liste) {
      toursParId.set(String(tour.id), tour);
    }

    const echecsNonAcquittes = [];
    for (const tour of liste) {
      for (const arret of tour.arrets ?? []) {
        if (arret.statut === 'echec' && !echecsAcquittes.has(String(arret.id))) {
          echecsNonAcquittes.push({ tour, arret });
        }
      }
    }
    const hasNotif = afficherNotificationEchec(echecsNonAcquittes);

    const horsLigne = !estEnLigne();
    if (!horsLigne) {
      dernierSuccesLf = formatHeure24(new Date());
    }
    dernieresTournees = liste;
    const contenu = construireContenuFenetre(liste, { horsLigne, onClickTour, signalements: data?.signalements ?? [], donnees: data });
    fenetre.replaceChildren(...contenu);
    dejaCharge = true;
    dessinerCarte(liste, gen, hasNotif, onClickTour);
    try {
      onCharge?.(liste);
    } catch {
      // Un rappel en erreur n'interrompt pas la diffusion de l'événement.
    }
    globalThis.document?.dispatchEvent?.(new CustomEvent('pl-endirect-charge', { detail: { tours: liste } }));
  } catch (error) {
    if (gen !== generation) return;
    const motif = formaterErreurApi(error);
    if (dejaCharge) {
      if (!fenetre.querySelector('.sd-offline')) {
        fenetre.prepend(bandeauHorsLigne());
      }
      notifierBureau(motif, { ton: 'warning', duree: 3500 });
    } else {
      fenetre.replaceChildren(
        el('div', { className: 'win-body planning-error' }, [
          el('div', { className: 'notice notice--warning' }, [
            icon('warning', 16),
            el('span', { text: motif }),
          ]),
          el('button', {
            type: 'button',
            className: 'pill pg',
            text: 'Réessayer',
            on: { click: () => void chargerEnDirect({ fenetre, onClickTour, initial: true }) },
          }),
        ]),
      );
    }
  } finally {
    if (initial) arreterRebondDock('endirect');
  }
}

/** Reprise immédiate au retour au premier plan, sans appel en arrière-plan. */
function quandVisibilite() {
  if (globalThis.document?.visibilityState !== 'visible' || !hoteFenetre?.isConnected) return;
  void chargerEnDirect({ fenetre: hoteFenetre, onClickTour: clickTour });
}

/** Démarre le rafraîchissement (20 s) : écran ouvert ET page visible seulement. */
export function demarrerEnDirect({ fenetre, onClickTour, onCharge }) {
  arreterEnDirect();
  signalerEnDirectActif(true);
  hoteFenetre = fenetre;
  clickTour = onClickTour ?? null;
  surCharge = typeof onCharge === 'function' ? onCharge : null;
  void chargerEnDirect({ fenetre, onClickTour, onCharge: surCharge, initial: true });

  minuteur = globalThis.setInterval(() => {
    if (globalThis.document?.visibilityState !== 'visible' || !hoteFenetre?.isConnected) return;
    void chargerEnDirect({ fenetre: hoteFenetre, onClickTour: clickTour, onCharge: surCharge });
    // Recalcul local « Créneau en danger » même si le serveur renvoie 304.
    if (estSensCollecte() && dernieresTournees.length && hoteFenetre?.isConnected) {
      const ancien = hoteFenetre.querySelector('[data-en-danger]');
      const nouveau = encadreCreneauDanger(dernieresTournees);
      if (ancien && nouveau) ancien.replaceWith(nouveau);
      else if (ancien && !nouveau) ancien.remove();
      else if (!ancien && nouveau) {
        const kpi = hoteFenetre.querySelector('.co-direct__chiffres');
        if (kpi) kpi.after(nouveau);
      }
    }
  }, 20000);

  globalThis.document?.addEventListener('visibilitychange', quandVisibilite);
  globalThis.document?.addEventListener('pl:alerte-vue', apresAlerteVue);
}

/** Arrêt en quittant l'écran (aucun appel en arrière-plan). */
export function arreterEnDirect() {
  signalerEnDirectActif(false);
  generation += 1;
  dejaCharge = false;
  if (minuteur) clearInterval(minuteur);
  minuteur = 0;
  globalThis.document?.removeEventListener('visibilitychange', quandVisibilite);
  globalThis.document?.removeEventListener('pl:alerte-vue', apresAlerteVue);
  hoteFenetre = null;
  dernieresTournees = [];
  clickTour = null;
  surCharge = null;
  cacherNotificationEchec();
  clearBureauLiveLayer();
}