// V1.3.3 — Données en direct de la barre de menus (fonctions pures + bus live.today).

import { apiRequest } from './api.js';
import { couleurTournee, enregistrerCouleursTournees, nomCourt } from './bureau-format.js';
import { estEnRetard, formaterDuree, niveauEcart } from './ui/ecart.js';

const INTERVALLE_LIVE_MS = 30_000;

let derniereReponse = null; // { data, recuLe }
let enDirectActif = false;
let minuteurLive = 0;
let ecouteVisibilite = false;
let chargementEnCours = false;
let barreVisibleFn = () => false;
const abonnes = new Set();

function offsetParisMs(instant) {
  const nom = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find((partie) => partie.type === 'timeZoneName')?.value ?? 'GMT+00:00';
  const decoupe = /^GMT([+-])(\d{2})(?::(\d{2}))?$/.exec(nom);
  if (!decoupe) return 0;
  return (decoupe[1] === '-' ? -1 : 1) * (Number(decoupe[2]) * 3600000 + Number(decoupe[3] ?? '0') * 60000);
}

/** Instant réel d'une date serveur (Paris naive « YYYY-MM-DD HH:MM:SS » ou ISO). */
export function lireDateParis(dh) {
  const texte = typeof dh === 'string' ? dh.trim() : '';
  if (texte === '') return null;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(texte)) {
    const d = new Date(texte);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (texte.length < 19) return null;
  const brut = `${texte.slice(0, 19).replace(' ', 'T')}Z`;
  const fauxUtc = new Date(brut);
  if (Number.isNaN(fauxUtc.getTime())) return null;
  return new Date(fauxUtc.getTime() - offsetParisMs(fauxUtc));
}

function heureCourte(dh) {
  const texte = typeof dh === 'string' ? dh.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(texte)) return texte.slice(11, 16);
  if (/^\d{2}:\d{2}(?::\d{2})?$/.test(texte)) return texte.slice(0, 5);
  return null;
}

/** « Tournée 1 » → « T1 », sinon tronqué à 14 caractères avec « … ». */
export function nomCourtTournee(nom) {
  const texte = String(nom ?? '').trim();
  if (!texte) return 'Tournée';
  const m = /^tourn[ée]e\s*(\d+)/i.exec(texte);
  if (m) return `T${m[1]}`;
  return texte.length > 14 ? `${texte.slice(0, 14)}…` : texte;
}

/** Formate la date et l'heure 24 h de la barre : « sam. 12 déc.\u00A0 10:52 ». */
export function formaterDateBarre(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const jour = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(d);
  const heure = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
  return `${jour}\u00A0 ${heure}`;
}

/** Formate le libellé accessible complet : « samedi 12 décembre, 10:52 ». */
export function formaterDateAria(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const jour = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(d);
  const heure = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
  return `${jour}, ${heure}`;
}

/** Temps relatif depuis un âge en millisecondes : à l'instant / N min / N h / hier. */
export function formaterIlYa(ms) {
  const age = Math.max(0, Number(ms) || 0);
  if (age < 60_000) return "à l'instant";
  if (age < 3_600_000) return `il y a ${Math.floor(age / 60_000)} min`;
  if (age < 86_400_000) return `il y a ${Math.floor(age / 3_600_000)} h`;
  return 'hier';
}

function formatDureeEcartBarre(minutes) {
  const arrondi = Math.round(Math.abs(Number(minutes) || 0));
  return arrondi > 60 ? formaterDuree(arrondi) : `${arrondi} min`;
}

function etatLigne(tour, maintenant) {
  if (tour?.statut === 'terminee') {
    return { type: 'terminee', texte: 'Terminée', couleur: '#3A3A3C', fond: 'rgba(0, 0, 0, .07)' };
  }
  if (tour?.statut === 'pas_partie') {
    const h = heureCourte(tour.depart_prevu);
    return {
      type: 'pas_partie',
      texte: h ? `Départ ${h}` : 'Pas partie',
      couleur: '#6E6E73',
      fond: 'rgba(0, 0, 0, .05)',
    };
  }
  if (tour?.en_pause) {
    const debut = tour.pause_depuis ? lireDateParis(tour.pause_depuis)?.getTime() : null;
    const min = debut !== null ? Math.max(0, Math.round((maintenant - debut) / 60_000)) : null;
    const texte = min !== null ? `En pause · ${formatDureeEcartBarre(min)}` : 'En pause';
    return { type: 'pause', texte, couleur: '#9A5200', fond: 'rgba(255, 149, 0, .14)' };
  }
  const ecart = tour?.ecart_min;
  if (estEnRetard(ecart)) {
    return {
      type: 'retard',
      texte: `Retard ${formatDureeEcartBarre(ecart)}`,
      couleur: '#B42318',
      fond: 'rgba(194, 49, 43, .12)',
    };
  }
  if (niveauEcart(ecart) === 'avance') {
    return {
      type: 'avance',
      texte: `Avance ${formatDureeEcartBarre(ecart)}`,
      couleur: '#0A5FC4',
      fond: 'rgba(10, 132, 255, .13)',
    };
  }
  return { type: 'heure', texte: "À l'heure", couleur: '#1E7A35', fond: 'rgba(36, 138, 61, .13)' };
}

function delaiTraficSecondes(tour) {
  const brut = tour?.plan?.trafficDelayS
    ?? tour?.plan?.prediction?.trafficDelayS
    ?? tour?.plan?.traffic?.delayS
    ?? tour?.prediction?.trafficDelayS
    ?? tour?.trafficDelayS;
  if (brut === null || brut === undefined || brut === '') return null;
  const n = Number(brut);
  return Number.isFinite(n) ? n : null;
}

/** Synthèse pure d'une liste `tours[]` renvoyée par `live.today`. */
export function resumeLive(tours, maintenant = Date.now()) {
  const liste = Array.isArray(tours) ? tours : [];
  let enCours = 0;
  let retards = 0;
  let livres = 0;
  let total = 0;
  let echecs = 0;
  let sommeTraficS = 0;
  let nbTrafic = 0;

  for (const tour of liste) {
    const c = tour?.compteurs ?? {};
    livres += Number(c.livres || 0);
    total += Number(c.total || 0);
    echecs += Number(c.echecs || 0);
    if (tour?.statut === 'en_cours') {
      enCours += 1;
      if (!tour.en_pause && estEnRetard(tour.ecart_min)) {
        retards += 1;
      }
      const d = delaiTraficSecondes(tour);
      if (d !== null) {
        sommeTraficS += d;
        nbTrafic += 1;
      }
    }
  }

  const traficMin = enCours > 0 && nbTrafic > 0 ? Math.round((sommeTraficS / nbTrafic) / 60) : null;

  const parNom = (a, b) => String(a?.tournee_type?.nom ?? '').localeCompare(String(b?.tournee_type?.nom ?? ''), 'fr', { numeric: true });
  const enCoursListe = liste.filter((t) => t?.statut === 'en_cours').sort(parNom);
  const pasPartiesListe = liste.filter((t) => t?.statut === 'pas_partie').sort((a, b) => {
    const ha = String(a?.depart_prevu ?? '');
    const hb = String(b?.depart_prevu ?? '');
    return ha !== hb ? ha.localeCompare(hb) : parNom(a, b);
  });
  const termineesListe = liste.filter((t) => t?.statut === 'terminee').sort(parNom);
  const ordonnees = [...enCoursListe, ...pasPartiesListe, ...termineesListe];

  const lignes = ordonnees.map((tour) => {
    const c = tour?.compteurs ?? {};
    const tTotal = Number(c.total || 0);
    const tFaits = Number(c.livres || 0) + Number(c.echecs || 0) + Number(c.sautes || 0);
    return {
      id: tour.id,
      statut: tour.statut,
      cliquable: (tour.statut === 'en_cours' || tour.statut === 'terminee')
        && tour.id !== null
        && tour.id !== undefined
        && String(tour.id).trim() !== '',
      couleur: couleurTournee(tour?.tournee_type ?? tour?.tournee_type?.nom),
      nomTournee: nomCourtTournee(tour?.tournee_type?.nom),
      nomChauffeur: nomCourt(tour?.chauffeur?.nom) || '—',
      faits: tFaits,
      total: tTotal,
      enCours: tour.statut === 'en_cours',
      enPause: Boolean(tour.en_pause),
      enRetard: tour.statut === 'en_cours' && !tour.en_pause && estEnRetard(tour.ecart_min),
      position: tour.position ?? null,
      etat: etatLigne(tour, maintenant),
    };
  });

  return { enCours, retards, livres, total, echecs, traficMin, lignes };
}

/** Publie une réponse `live.today` auprès de tous les abonnés de la barre. */
export function publierLive(data) {
  derniereReponse = { data, recuLe: Date.now() };
  for (const cb of abonnes) {
    try {
      cb(derniereReponse);
    } catch {
      // Un abonné en erreur n'interrompt pas les autres.
    }
  }
}

export function getDernierLive() {
  return derniereReponse;
}

export function abonnerLive(callback) {
  abonnes.add(callback);
  return () => abonnes.delete(callback);
}

/** Indique si l'écran Suivi en direct interroge déjà le serveur. */
export function signalerEnDirectActif(actif) {
  enDirectActif = Boolean(actif);
}

async function rafraichirSiPret() {
  if (chargementEnCours) return;
  if (!barreVisibleFn()) return;
  if (globalThis.document?.visibilityState === 'hidden') return;
  if (enDirectActif) return;
  chargementEnCours = true;
  try {
    const data = await apiRequest('live.today');
    if (Array.isArray(data?.tours)) enregistrerCouleursTournees(data.tours);
    publierLive(data);
  } catch {
    // Erreur réseau : on garde les dernières données affichées.
  } finally {
    chargementEnCours = false;
  }
}

function quandVisibilite() {
  if (globalThis.document?.visibilityState === 'visible') {
    void rafraichirSiPret();
  }
}

export function demarrerLiveBarre(estVisibleFn = () => true) {
  barreVisibleFn = estVisibleFn;
  if (!minuteurLive && globalThis.setInterval) {
    minuteurLive = globalThis.setInterval(() => {
      void rafraichirSiPret();
    }, INTERVALLE_LIVE_MS);
    minuteurLive?.unref?.();
  }
  if (!ecouteVisibilite && globalThis.document?.addEventListener) {
    ecouteVisibilite = true;
    globalThis.document.addEventListener('visibilitychange', quandVisibilite);
  }
  void rafraichirSiPret();
}

export function arreterLiveBarre() {
  if (minuteurLive) {
    globalThis.clearInterval?.(minuteurLive);
    minuteurLive = 0;
  }
  if (ecouteVisibilite && globalThis.document?.removeEventListener) {
    ecouteVisibilite = false;
    globalThis.document.removeEventListener('visibilitychange', quandVisibilite);
  }
}
