// V1.3 — Écran « En direct » (admin, dispatcher) : carte des tournées du jour
// et fenêtre basse d'avancement. Données : live.today (rate_limit 30/min), et
// action route pour les tracés (cache par tournée + liste d'arrêts). Rafraîchi
// toutes les 20 s UNIQUEMENT quand l'écran est ouvert et la page visible.

import { el, icon } from './ui/dom.js';
import { apiRequest } from './api.js';
import { setState } from './state.js';

// Couleurs des tournées (mêmes que le Planning).
const COULEURS_TOURNEE = ['#D11F2B', '#0A84FF', '#248A3D', '#C77700', '#8E5CF5'];

let minuteur = 0;
let hoteFenetre = null;          // nœud de la fenêtre basse à mettre à jour
let hoteCarte = null;            // conteneur de la carte
let clickTour = null;            // rappel de clic sur une carte de tournée
let carte = null;            // instance Leaflet de l'écran
let calqueTraces = null;     // L.layerGroup des tracés
let calqueCamions = null;    // L.layerGroup des camions
const cacheTraces = new Map(); // id + liste arrêts → tracé lat/lng[]
const repliees = new Set();    // tournées terminées repliées par l'utilisateur
const toursParId = new Map();  // dernière réponse par id, pour l'écran de détail
const echecsParTournee = new Map(); // id tournée → ensemble des ids d'arrêts déjà vus en échec
let premierChargement = true;  // jamais de notification au premier chargement
let dernierSuccesLf = '--:--';

function couleurPour(tour, index) {
  return COULEURS_TOURNEE[index % COULEURS_TOURNEE.length];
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
  return `${Math.round(Math.abs(Number(numero) || 0))} min`;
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
    if (Number(tour.ecart_min) > 5) retards += 1;
  }
  return { enCours, livrees, echecs, retards };
}

function barreProgression(tour) {
  const total = Number(tour.compteurs?.total || 0);
  const faits = Number(tour.compteurs?.livres || 0) + Number(tour.compteurs?.echecs || 0) + Number(tour.compteurs?.sautes || 0);
  const ratio = total > 0 ? Math.min(1, faits / total) : 0;
  return el('div', { className: 'lg-live-bar' }, [
    el('div', { className: 'lg-live-bar__fill', style: { width: `${Math.round(ratio * 100)}%` } }),
  ]);
}

/** Pastille d'écart : en retard / en avance / à l'heure / en pause. */
function pastilleEcart(tour) {
  if (tour.en_pause) {
    const depuis = tour.pause_depuis
      ? Math.round((Date.now() - (lireDateParis(tour.pause_depuis)?.getTime() ?? Date.now())) / 60000)
      : null;
    return el('span', { className: 'pl-badge lg-live-pill lg-live-pill--pause', text: depuis !== null ? `En pause · ${minutes(depuis)}` : 'En pause' });
  }
  const ecart = tour.ecart_min;
  if (ecart === null || ecart === undefined) return null;
  if (Number(ecart) > 5) return el('span', { className: 'pl-badge lg-live-pill lg-live-pill--retard', text: `En retard de ${minutes(ecart)}` });
  if (Number(ecart) < -5) return el('span', { className: 'pl-badge lg-live-pill lg-live-pill--avance', text: `En avance de ${minutes(ecart)}` });
  return el('span', { className: 'pl-badge lg-live-pill lg-live-pill--ok', text: 'À l\u2019heure' });
}

/** Carte d'une tournée : pastille, intitulé, barre, chiffres, pastille d'écart. */
function carteTournee(tour, index, lignesStatut, onClick) {
  const couleur = couleurPour(tour, index);
  const total = Number(tour.compteurs?.total || 0);
  const livres = Number(tour.compteurs?.livres || 0);
  const corps = [
    el('div', { className: 'lg-live-card__top' }, [
      el('span', { className: 'lg-live-card__spot', style: { background: couleur } }),
      el('span', { className: 'lg-live-card__title', text: `${tour.tournee_type?.nom ?? 'Tournée'} · ${tour.chauffeur?.nom ?? '—'}` }),
      tour.statut === 'terminee'
        ? el('span', { className: 'pl-credit', text: `Terminée à ${heureCourte(tour.fin_reelle)}` })
        : pastilleEcart(tour),
    ]),
    barreProgression(tour),
    total > 0
      ? el('p', { className: 'pl-order__label', text: `${livres}/${total} livrés${tour.fin_prevue ? ` · fin prévue ~${heureCourte(tour.fin_prevue)}` : ''}` })
      : (tour.depart_prevu ? el('p', { className: 'pl-order__label', text: `Départ prévu ${heureCourte(tour.depart_prevu)}` }) : null),
    ...lignesStatut,
  ];
  return el('div', {
    className: 'pl-group lg-card lg-live-card',
    attrs: { role: 'button', tabindex: '0' },
    on: { click: onClick },
    style: { cursor: onClick ? 'pointer' : 'default' },
  }, [
    el('div', { className: 'pl-order lg-row' }, [
      el('div', { className: 'pl-order__body' }, corps),
    ]),
  ]);
}

/** Tracé d'une tournée : tracé réel acquis via l'action route, repli en ligne droite. */
export async function traceTournee(tour) {
  const arrets = (tour.arrets ?? []).filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lng));
  if (arrets.length < 2) return [];
  const cle = `${tour.id}|${arrets.map((a) => a.id).join(',')}`;
  if (cacheTraces.has(cle)) return cacheTraces.get(cle);
  const points = arrets.map((a) => [a.lat, a.lng]);
  const trace = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const segment = [];
    try {
      const reponse = await apiRequest('route', { from: { lat: points[i][0], lng: points[i][1] }, to: { lat: points[i + 1][0], lng: points[i + 1][1] } });
      const geometrie = Array.isArray(reponse?.osrm?.geometry) ? reponse.osrm.geometry : null;
      if (geometrie && geometrie.length > 1) {
        for (const point of geometrie) segment.push([Number(point[1]), Number(point[0])]);
      } else {
        segment.push(points[i], points[i + 1]);
      }
    } catch {
      // Repli : ligne droite entre les deux arrêts.
      segment.push(points[i], points[i + 1]);
    }
    if (trace.length > 0) segment.shift();
    trace.push(...segment);
  }
  cacheTraces.set(cle, trace);
  return trace;
}

/** Découpe la partie faite (arrêts livrés) et le reste en deux polylines. */
function decouperTrace(trace, tour) {
  const arrets = tour.arrets ?? [];
  const termines = arrets.filter((a) => a.statut === 'livre' || a.statut === 'echec' || a.statut === 'saute').length;
  const propotion = arrets.length > 1 ? termines / (arrets.length - 1) : 0;
  const rang = Math.max(0, Math.min(trace.length - 1, Math.round(propotion * (trace.length - 1))));
  return [trace.slice(0, rang + 1), trace.slice(rang)];
}

function dessinerCarte(tours) {
  if (!carte || !calqueTraces || !calqueCamions) return;
  calqueTraces.clearLayers();
  calqueCamions.clearLayers();
  const traces = [];
  tours.filter((tour) => tour.statut === 'en_cours').forEach(async (tour, index) => {
    const trace = await traceTournee(tour);
    if (trace.length > 1) {
      const couleur = couleurPour(tour, index);
      const [faite, reste] = decouperTrace(trace, tour);
      if (faite.length > 1) {
        const polylineFaite = window.L.polyline(faite, { color: couleur, weight: 4, opacity: 0.95 }).addTo(calqueTraces);
        traces.push(polylineFaite.getBounds());
      }
      if (reste.length > 1) {
        const polylineReste = window.L.polyline(reste, { color: couleur, weight: 4, opacity: 0.9, dashArray: '2 8' }).addTo(calqueTraces);
        traces.push(polylineReste.getBounds());
      }
    }
    // Camion : rond à la couleur + initiales, gris si en pause ; absent si position inconnue.
    if (tour.position && window.L) {
      const couleur = couleurPour(tour, index);
      const fond = tour.en_pause ? '#8E9196' : couleur;
      const marqueur = window.L.marker([tour.position.lat, tour.position.lng], {
        icon: window.L.divIcon({
          className: 'lg-live-truck',
          html: `<div style="background:${fond}">${tour.chauffeur?.initiales ?? ''}</div>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        }),
      }).addTo(calqueCamions);
      traces.push(marqueur.getLatLng());
    }
  });
  if (traces.length > 0 && window.L) {
    carte.fitBounds(window.L.latLngBounds(traces), { padding: [40, 40], maxZoom: 15 });
  }
}

function initCarte(container) {
  if (!window.L || carte) return;
  carte = window.L.map(container, { zoomControl: false, attributionControl: false });
  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(carte);
  calqueTraces = window.L.layerGroup().addTo(carte);
  calqueCamions = window.L.layerGroup().addTo(carte);
  carte.setView([48.8566, 2.3522], 11); // Paris tant que les positions ne sont pas connues.
}

function bandeauHorsLigne() {
  return el('div', { className: 'lg-live-offline' }, [
    icon('alert', 16, { stroke: 2 }),
    document.createTextNode(` Hors ligne · données de ${dernierSuccesLf}`),
  ]);
}

/** Fenêtre basse : chiffres + cartes des tournées (en cours, pas parties, terminées). */
function construireFenetre(liste, { horsLigne, onClickTour }) {
  const chiffres = chiffresDirect(liste);
  const enCours = liste.filter((tour) => tour.statut === 'en_cours');
  const pasParties = liste.filter((tour) => tour.statut === 'pas_partie');
  const terminees = liste.filter((tour) => tour.statut === 'terminee');

  const cartes = [];
  enCours.forEach((tour, index) => cartes.push(carteTournee(tour, index, [], onClickTour)));
  pasParties.forEach((tour) => cartes.push(carteTournee(tour, 0, [], null)));
  terminees.forEach((tour) => {
    const replie = repliees.has(tour.id);
    cartes.push(carteTournee(tour, 0,
      replie ? [] : [el('p', { className: 'pl-credit', text: `Terminée à ${heureCourte(tour.fin_reelle)}` })],
      () => {
        if (repliees.has(tour.id)) repliees.delete(tour.id); else repliees.add(tour.id);
      }));
  });

  return el('div', { className: 'lg-live-window lg-window' }, [
    horsLigne ? bandeauHorsLigne() : null,
    el('div', { className: 'lg-live-stats' }, [
      el('div', { className: 'lg-live-stat' }, [el('span', { className: 'lg-live-stat__value', text: String(chiffres.enCours) }), el('span', { className: 'lg-live-stat__label', text: 'En cours' })]),
      el('div', { className: 'lg-live-stat' }, [el('span', { className: 'lg-live-stat__value', text: String(chiffres.livrees) }), el('span', { className: 'lg-live-stat__label', text: 'Livrées' })]),
      el('div', { className: 'lg-live-stat' }, [el('span', { className: 'lg-live-stat__value', text: String(chiffres.echecs) }), el('span', { className: 'lg-live-stat__label', text: 'Échecs' })]),
      el('div', { className: 'lg-live-stat' }, [el('span', { className: 'lg-live-stat__value', text: String(chiffres.retards) }), el('span', { className: 'lg-live-stat__label', text: 'Retards' })]),
    ]),
    ...cartes,
    cartes.length === 0 ? el('p', { className: 'pl-set-note pl-set-note--center', text: 'Aucune tournée prévue pour aujourd’hui.' }) : null,
  ]);
}

/** Accès à une tournée du dernier chargement (écran de détail). */
export function obtenirTour(id) {
  return toursParId.get(String(id)) ?? null;
}

/** Notification « Livraison échouée » : un nouvel échec entre deux rafraîchissements. */
function alerteEchec({ titre, detail, id }) {
  const alerte = el('div', { className: 'lg-notification lg-live-alert', attrs: { role: 'alert' } }, [
    el('div', { className: 'lg-live-alert__body' }, [
      el('span', { className: 'lg-live-alert__title', text: titre }),
      el('span', { className: 'lg-live-alert__detail', text: detail }),
    ]),
    el('button', {
      type: 'button', className: 'pl-mini-pill', text: 'Voir',
      on: { click: () => { alerte.remove(); setState({ enDirectDetailId: String(id) }); } },
    }),
  ]);
  globalThis.document?.body.append(alerte);
  globalThis.setTimeout(() => alerte.remove(), 8000);
}

/** Un nouvel échec : notification du dernier ; plusieurs : « N livraisons échouées ». */
function notifierNouveauxEchecs(nouveaux) {
  if (nouveaux.length === 0) return;
  const premier = nouveaux[0];
  const nomTour = premier.tour.tournee_type?.nom ?? 'Tournée';
  if (nouveaux.length === 1) {
    alerteEchec({
      titre: `Livraison échouée · ${nomTour}`,
      detail: `${premier.arret.nom ?? 'Arrêt'} · ${premier.arret.motif_echec ?? 'Échec'}`,
      id: premier.tour.id,
    });
    return;
  }
  // Plusieurs nouveaux échecs au même rafraîchissement : une seule notification,
  // « Voir » ouvre la première tournée concernée.
  alerteEchec({
    titre: `${nouveaux.length} livraisons échouées`,
    detail: `${nomTour} · ${premier.arret.nom ?? 'Arrêt'} · ${premier.arret.motif_echec ?? 'Échec'}`,
    id: premier.tour.id,
  });
}

/** Charge live.today et met à jour fenêtre + carte (un seul appel). */
export async function chargerEnDirect({ fenetre, mapContainer, onClickTour }) {
  try {
    const data = await apiRequest('live.today');
    const liste = Array.isArray(data?.tours) ? data.tours : [];
    toursParId.clear();
    for (const tour of liste) {
      toursParId.set(String(tour.id), tour);
    }
    // Nouveaux échecs entre deux rafraîchissements : notification (jamais au premier
    // chargement). Un arrêt en échec déjà vu une fois ne notifie jamais deux fois.
    const nouveaux = [];
    for (const tour of liste) {
      const vus = echecsParTournee.get(String(tour.id)) ?? new Set();
      for (const arret of tour.arrets ?? []) {
        if (arret.statut === 'echec'
          && !vus.has(String(arret.id)) && !premierChargement
        ) {
          nouveaux.push({ tour, arret });
        }
      }
      echecsParTournee.set(String(tour.id), new Set(
        (tour.arrets ?? []).filter((arret) => arret.statut === 'echec').map((arret) => String(arret.id)),
      ));
    }
    notifierNouveauxEchecs(nouveaux);
    premierChargement = false;
    const horsLigne = globalThis.navigator?.onLine === false;
    if (!horsLigne) {
      dernierSuccesLf = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    }
    const nouvelle = construireFenetre(liste, { horsLigne, onClickTour });
    fenetre.replaceChildren(...nouvelle.childNodes);
    fenetre.className = nouvelle.className;
    dessinerCarte(liste);
  } catch {
    // Hors ligne ou erreur serveur : on garde les dernières données avec le bandeau.
    fenetre.prepend(bandeauHorsLigne());
    if (mapContainer && carte && mapContainer.isConnected === false) {
      // la carte a été retirée du document : rien à mettre à jour.
    }
  }
}

/** Reprise immédiate au retour au premier plan, sans appel en arrière-plan. */
function quandVisibilite() {
  if (globalThis.document?.visibilityState !== 'visible' || !hoteFenetre) return;
  void chargerEnDirect({ fenetre: hoteFenetre, mapContainer: hoteCarte, onClickTour: clickTour });
}

/** Démarre le rafraîchissement (20 s) : écran ouvert ET page visible seulement. */
export function demarrerEnDirect({ fenetre, mapContainer, onClickTour }) {
  arreterEnDirect();
  hoteFenetre = fenetre;
  hoteCarte = mapContainer;
  clickTour = onClickTour ?? null;
  initCarte(mapContainer);
  void chargerEnDirect({ fenetre, mapContainer, onClickTour });

  minuteur = globalThis.setInterval(() => {
    if (globalThis.document?.visibilityState !== 'visible') return;
    void chargerEnDirect({ fenetre: hoteFenetre, mapContainer: hoteCarte, onClickTour: clickTour });
  }, 20000);

  globalThis.document?.addEventListener('visibilitychange', quandVisibilite);
}

/** Arrêt en quittant l'écran (aucun appel en arrière-plan). */
export function arreterEnDirect() {
  if (minuteur) clearInterval(minuteur);
  minuteur = 0;
  globalThis.document?.removeEventListener('visibilitychange', quandVisibilite);
  hoteFenetre = null;
  hoteCarte = null;
  clickTour = null;
  if (carte) {
    carte.remove();
    carte = null;
    calqueTraces = null;
    calqueCamions = null;
  }
}