// V1.3.3 — Centre de notifications de la barre de menus (dérivé de live.today)
// et coupure temporaire des alertes d'échec (1 h).

import { libelleActivite } from './activite-config.js';
import { nomCourt } from './bureau-format.js';
import { estEnRetard, formaterDuree } from './ui/ecart.js';
import { lireDateParis, nomCourtTournee } from './menubar-donnees.js';

const CLE_ALERTES_COUPEES = 'pl.bureau.alertesCoupees.v1';
const PREFIXE_NOTIFS = 'pl.bureau.notifs.v1.';
const MAX_NOTIFS = 50;
const DUREE_MAX_MS = 48 * 3_600_000;

/** Horodatage de fin de coupure des alertes (> Date.now()), ou 0 si actives. */
export function alertesCoupeesJusqua(maintenant = Date.now()) {
  try {
    const brut = globalThis.localStorage?.getItem(CLE_ALERTES_COUPEES);
    const fin = Number(brut);
    if (Number.isFinite(fin) && fin > maintenant) return fin;
    if (brut) globalThis.localStorage?.removeItem(CLE_ALERTES_COUPEES);
  } catch {
    // stockage indisponible
  }
  return 0;
}

/** Vrai tant que les alertes d'échec sont coupées pour 1 h. */
export function alertesCoupees(maintenant = Date.now()) {
  return alertesCoupeesJusqua(maintenant) > 0;
}

export function couperAlertes1h(maintenant = Date.now()) {
  const fin = maintenant + 3_600_000;
  try {
    globalThis.localStorage?.setItem(CLE_ALERTES_COUPEES, String(fin));
  } catch {
    // stockage indisponible
  }
  return fin;
}

export function reactiverAlertes() {
  try {
    globalThis.localStorage?.removeItem(CLE_ALERTES_COUPEES);
  } catch {
    // stockage indisponible
  }
}

export function basculerAlertesCoupees(maintenant = Date.now()) {
  if (alertesCoupees(maintenant)) {
    reactiverAlertes();
    return 0;
  }
  return couperAlertes1h(maintenant);
}

function dateJourParis(maintenant) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(maintenant));
}

function dureeRetardTexte(ecartMin) {
  const arrondi = Math.round(Math.abs(Number(ecartMin) || 0));
  return arrondi > 60 ? formaterDuree(arrondi) : `${arrondi} min`;
}

/**
 * Fonction pure : déduit les nouvelles notifications depuis `tours[]`,
 * dédoublonne par clé, purge > 48 h et plafonne à 50 éléments (plus récent en tête).
 */
export function calculerNouvellesNotifs(
  etatStocke,
  tours,
  { maintenant = Date.now(), premierChargement = false, dateJour = dateJourParis(maintenant) } = {},
) {
  const itemsInitiaux = Array.isArray(etatStocke?.items) ? etatStocke.items : [];
  const clesVues = new Set(Array.isArray(etatStocke?.cles) ? etatStocke.cles : []);

  const items = itemsInitiaux.filter(
    (it) => it && Number.isFinite(it.creeLe) && (maintenant - it.creeLe) <= DUREE_MAX_MS,
  );

  for (const tour of Array.isArray(tours) ? tours : []) {
    const nomTour = nomCourtTournee(tour?.tournee_type?.nom);
    const nomChauffeur = nomCourt(tour?.chauffeur?.nom) || '—';
    const tourId = String(tour?.id ?? '');

    for (const arret of tour?.arrets ?? []) {
      if (arret?.statut !== 'echec') continue;
      const cle = `echec:${arret.id}`;
      if (clesVues.has(cle)) continue;
      clesVues.add(cle);
      const creeLe = premierChargement
        ? (lireDateParis(arret.fin_sur_place ?? arret.arrivee_reelle)?.getTime() ?? maintenant)
        : maintenant;
      if ((maintenant - creeLe) <= DUREE_MAX_MS) {
        const nomPoint = arret.nom || 'Arrêt';
        const motif = arret.motif_echec ? String(arret.motif_echec).trim() : '';
        items.push({
          id: cle,
          type: 'echec',
          tourId,
          titre: `${libelleActivite('echec', 'Échec de livraison')} · ${nomTour}`,
          detail: motif ? `${nomPoint} — ${motif}` : nomPoint,
          creeLe,
          lu: false,
        });
      }
    }

    if (tour?.statut === 'en_cours' && !tour.en_pause && estEnRetard(tour.ecart_min)) {
      const cle = `retard:${tourId}:${dateJour}`;
      if (!clesVues.has(cle)) {
        clesVues.add(cle);
        items.push({
          id: cle,
          type: 'retard',
          tourId,
          titre: `Retard · ${nomTour}`,
          detail: `Retard ${dureeRetardTexte(tour.ecart_min)} — ${nomChauffeur}`,
          creeLe: maintenant,
          lu: Boolean(premierChargement),
        });
      }
    }

    if (tour?.statut === 'terminee') {
      const cle = `terminee:${tourId}`;
      if (!clesVues.has(cle)) {
        clesVues.add(cle);
        const creeLe = premierChargement
          ? (lireDateParis(tour.fin_reelle)?.getTime() ?? maintenant)
          : maintenant;
        if ((maintenant - creeLe) <= DUREE_MAX_MS) {
          const livres = Number(tour.compteurs?.livres || 0);
          const total = Number(tour.compteurs?.total || 0);
          items.push({
            id: cle,
            type: 'terminee',
            tourId,
            titre: `Tournée terminée · ${nomTour}`,
            detail: `${nomChauffeur} — ${livres}/${total} livrés`,
            creeLe,
            lu: Boolean(premierChargement),
          });
        }
      }
    }
  }

  items.sort((a, b) => b.creeLe - a.creeLe);
  return {
    items: items.slice(0, MAX_NOTIFS),
    cles: [...clesVues],
  };
}

function cleStockage(userId) {
  return `${PREFIXE_NOTIFS}${userId || 'anon'}`;
}

export function lireNotifs(userId) {
  try {
    const brut = globalThis.localStorage?.getItem(cleStockage(userId));
    if (!brut) return { items: [], cles: [] };
    const data = JSON.parse(brut);
    return {
      items: Array.isArray(data?.items) ? data.items : [],
      cles: Array.isArray(data?.cles) ? data.cles : [],
    };
  } catch {
    return { items: [], cles: [] };
  }
}

export function ecrireNotifs(userId, etat) {
  try {
    globalThis.localStorage?.setItem(cleStockage(userId), JSON.stringify(etat));
  } catch {
    // stockage indisponible
  }
}

export function enregistrerDepuisLive(userId, tours, premierChargement = false) {
  const courant = lireNotifs(userId);
  const prochain = calculerNouvellesNotifs(courant, tours, {
    maintenant: Date.now(),
    premierChargement,
  });
  ecrireNotifs(userId, prochain);
  return prochain;
}

export function marquerToutLu(userId) {
  const courant = lireNotifs(userId);
  const items = courant.items.map((it) => ({ ...it, lu: true }));
  const prochain = { items, cles: courant.cles };
  ecrireNotifs(userId, prochain);
  return prochain;
}

export function marquerNotifLue(userId, id) {
  const courant = lireNotifs(userId);
  const items = courant.items.map((it) => (it.id === id ? { ...it, lu: true } : it));
  const prochain = { items, cles: courant.cles };
  ecrireNotifs(userId, prochain);
  return prochain;
}

export function effacerToutesNotifs(userId) {
  const courant = lireNotifs(userId);
  const prochain = { items: [], cles: courant.cles };
  ecrireNotifs(userId, prochain);
  return prochain;
}

/** Initiales 2 lettres majuscules : prénom+nom, sinon 2 premières lettres d'un seul mot. */
export function initialesUtilisateur(nom) {
  const mots = String(nom ?? '').trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return '?';
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return (mots[0].charAt(0) + mots[1].charAt(0)).toUpperCase();
}
