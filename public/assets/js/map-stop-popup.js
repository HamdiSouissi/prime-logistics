// V1.7.2 — Popup Liquid Glass unique au clic sur un point (cartes bureau).
// Données externes affichées exclusivement via textContent.

import { apiRequest } from './api.js';
import { motUnite, titreUnite } from './activite-config.js';
import { nomCourt } from './bureau-format.js';
import { el } from './ui/dom.js';

const cacheParDate = new Map(); // dateIso -> { data, chargeLe }
const enCoursParDate = new Map(); // dateIso -> Promise
const DUREE_CACHE_MS = 30_000;

let ecouteEchapInstallee = false;

/** Date locale du jour au format YYYY-MM-DD. */
export function dateAujourdhuiIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const j = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${j}`;
}

/** Charge (avec cache court) les affectations et quantités d'une date en une seule requête. */
export async function chargerInfosJour(dateIso, { forcer = false } = {}) {
  const cle = /^\d{4}-\d{2}-\d{2}$/.test(String(dateIso ?? '')) ? String(dateIso) : dateAujourdhuiIso();
  const ex = cacheParDate.get(cle);
  if (!forcer && ex && Date.now() - ex.chargeLe < DUREE_CACHE_MS) {
    return ex.data;
  }
  if (enCoursParDate.has(cle)) return enCoursParDate.get(cle);
  const promesse = (async () => {
    try {
      const data = await apiRequest('map.infos_jour', { date: cle });
      cacheParDate.set(cle, { data, chargeLe: Date.now() });
      return data;
    } catch {
      return ex?.data ?? null;
    } finally {
      enCoursParDate.delete(cle);
    }
  })();
  enCoursParDate.set(cle, promesse);
  return promesse;
}

/** Invalide le cache d'une date (ou de toutes les dates). */
export function invaliderInfosJour(dateIso = null) {
  if (dateIso) cacheParDate.delete(String(dateIso));
  else cacheParDate.clear();
}

function resoudreChauffeurs(tournees, infosJour) {
  const noms = [];
  const vus = new Set();
  const ajouter = (nom) => {
    const clean = String(nom ?? '').trim();
    if (!clean) return;
    const court = nomCourt(clean) || clean;
    if (vus.has(court)) return;
    vus.add(court);
    noms.push(court);
  };
  for (const t of tournees ?? []) {
    if (t?.chauffeur) ajouter(t.chauffeur);
    const affs = infosJour?.affectations_par_type?.[String(t?.id ?? '')];
    if (Array.isArray(affs)) {
      for (const a of affs) ajouter(a.chauffeur_nom);
    }
  }
  return noms;
}

function resoudreQuantite(pointId, tournees, infosJour) {
  if (!pointId || !infosJour) return null;
  const pid = String(pointId);
  const affIds = [];
  for (const t of tournees ?? []) {
    if (t?.affectationId) affIds.push(String(t.affectationId));
    const affs = infosJour.affectations_par_type?.[String(t?.id ?? '')];
    if (Array.isArray(affs)) {
      for (const a of affs) if (a.affectation_id) affIds.push(String(a.affectation_id));
    }
  }
  // Priorité 1 : comptage du chargement s'il existe.
  for (const aid of affIds) {
    const v = infosJour.chargements_par_aff_lieu?.[`${aid}|${pid}`];
    if (v !== undefined && v !== null && Number(v) > 0) return Number(v);
  }
  const chargLieu = infosJour.chargements_par_lieu?.[pid];
  if (chargLieu !== undefined && chargLieu !== null && Number(chargLieu) > 0) return Number(chargLieu);
  // Priorité 2 : valeur préparée (`preparations.cagettes`).
  for (const aid of affIds) {
    const v = infosJour.preparations_par_aff_lieu?.[`${aid}|${pid}`];
    if (v !== undefined && v !== null && Number(v) > 0) return Number(v);
  }
  const prepLieu = infosJour.preparations_par_lieu?.[pid];
  if (prepLieu !== undefined && prepLieu !== null && Number(prepLieu) > 0) return Number(prepLieu);
  return null;
}

/**
 * Construit le bloc DOM des informations détaillées d'un point
 * (réutilisé dans le popup Leaflet et dans le menu d'arrêt de la répartition).
 */
export function construireBlocInfosArret({
  point = {},
  tournees = [],
  infosJour = null,
  sansTitre = false,
} = {}) {
  const conteneur = el('div', { className: 'lg-sp' });

  if (!sansTitre) {
    conteneur.append(el('div', {
      className: 'lg-sp__title',
      text: point.nom || point.adresse || 'Point',
    }));
  }
  if (point.adresse) {
    conteneur.append(el('div', {
      className: 'lg-sp__addr',
      text: String(point.adresse),
    }));
  }

  // Tournée(s)
  const blocTournees = el('div', { className: 'lg-sp__section' });
  const listeT = Array.isArray(tournees) ? tournees : [];
  if (listeT.length === 0) {
    blocTournees.append(el('div', { className: 'lg-sp__row' }, [
      el('span', { className: 'lg-sp__lbl', text: 'Tournée' }),
      el('span', { className: 'lg-sp__val is-muted', text: 'Sans tournée' }),
    ]));
  } else {
    for (const t of listeT) {
      const rang = (Number.isFinite(Number(t.numero)) && Number.isFinite(Number(t.total)) && Number(t.total) > 0)
        ? `n° ${Number(t.numero)} sur ${Number(t.total)}`
        : (Number.isFinite(Number(t.numero)) ? `n° ${Number(t.numero)}` : '');
      blocTournees.append(el('div', { className: 'lg-sp__tour' }, [
        el('span', {
          className: 'lg-sp__dot',
          style: { background: t.couleur || '#8E8E93' },
          attrs: { 'aria-hidden': 'true' },
        }),
        el('span', { className: 'lg-sp__tour-nom', text: t.nom || 'Tournée' }),
        rang ? el('span', { className: 'lg-sp__tour-pos num', text: rang }) : null,
      ]));
    }
  }
  conteneur.append(blocTournees);

  // Chauffeur(s)
  const chauffeurs = resoudreChauffeurs(listeT, infosJour);
  conteneur.append(el('div', { className: 'lg-sp__row' }, [
    el('span', { className: 'lg-sp__lbl', text: chauffeurs.length > 1 ? 'Chauffeurs' : 'Chauffeur' }),
    el('span', {
      className: `lg-sp__val${chauffeurs.length === 0 ? ' is-muted' : ''}`,
      text: chauffeurs.length > 0 ? chauffeurs.join(', ') : 'Non affecté',
    }),
  ]));

  // Quantité (unité dynamique : cagettes, colis, palettes…)
  const quantite = resoudreQuantite(point.id, listeT, infosJour);
  const libUnite = titreUnite();
  conteneur.append(el('div', { className: 'lg-sp__row' }, [
    el('span', { className: 'lg-sp__lbl', text: libUnite }),
    el('span', {
      className: `lg-sp__val num${quantite === null ? ' is-muted' : ''}`,
      text: quantite !== null ? `${quantite} ${motUnite(quantite)}` : 'Non renseigné',
    }),
  ]));

  return conteneur;
}

function assurerFermetureEchap(map) {
  if (ecouteEchapInstallee || !map) return;
  ecouteEchapInstallee = true;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && map?._popup) {
      map.closePopup();
    }
  });
}

/**
 * Attache le popup Liquid Glass unique au clic sur un marqueur Leaflet.
 * L'infobulle au survol éventuelle (`bindTooltip`) reste intacte.
 */
export function attacherPopupArret(marker, {
  point = {},
  tournees = [],
  dateIso = dateAujourdhuiIso(),
  map = null,
} = {}) {
  const L = globalThis.L;
  if (!marker || !L) return marker;

  marker.on('click', (ev) => {
    if (ev?.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent);
    marker.closeTooltip?.();
    const carte = map ?? marker._map;
    if (!carte) return;
    assurerFermetureEchap(carte);

    // Rendu immédiat avec les infos déjà en cache (ou chargement unique par date).
    const rendu = (infosJour) => construireBlocInfosArret({ point, tournees, infosJour });
    const cle = /^\d{4}-\d{2}-\d{2}$/.test(String(dateIso ?? '')) ? String(dateIso) : dateAujourdhuiIso();
    const enCache = cacheParDate.get(cle)?.data ?? null;

    const popup = L.popup({
      className: 'lg-stop-popup',
      closeButton: true,
      closeOnClick: true,
      autoPan: true,
      autoPanPadding: [24, 24],
      maxWidth: 280,
      minWidth: 220,
      offset: [0, -10],
    })
      .setLatLng(marker.getLatLng())
      .setContent(rendu(enCache))
      .openOn(carte);

    if (!enCache) {
      void chargerInfosJour(cle).then((infosJour) => {
        if (infosJour && popup.isOpen()) {
          popup.setContent(rendu(infosJour));
          popup.update();
        }
      });
    }
  });

  return marker;
}
