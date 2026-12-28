// V1.3.x — Page « Historique » de l'encadrement (admin, dispatcher).
// Filtres (période, chauffeur, tournée, statut, point), totaux, liste triable et paginée,
// regroupement par chauffeur ou par tournée, détail d'une tournée (carte, chronologie,
// pauses, prévu / réel, « Rouvrir la tournée ») et export CSV pour Excel.
// Données : historique.tournees / historique.detail / tours.reopen (serveur).

import { derouleActif } from '../activite-config.js';
import { accord } from '../ui/format.js';
import { clear, el } from '../ui/dom.js';
import { ajouterBoutonDeplacer } from '../ui/deplacer-points.js';
import { boutonLettreVoiture } from '../lettre-voiture.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { getConfigLivraison } from '../auth.js';
import { ouvrirFicheLivraison } from '../livraison/fiche.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import {
  couleurTournee, nomCourt, prenomDe,
  lignePrevenirChauffeur, texteCompteurSelection, texteDejaSupprimees,
  texteMessageSuppressionSelection, texteNotificationSuppression,
  texteSuppressionDetail, texteTitreSuppressionSelection,
} from '../bureau-format.js';
import { estMouvementReduit } from '../lg-animations.js';
import { setState, SCREENS } from '../state.js';
import { clearBureauLiveLayer, getBureauLiveLayer, getMapInstance, vueBureauGelee } from '../map.js';
import { creerIndicateurActivite } from '../ui/lg-activity.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { formaterDuree, styleEcart, texteEcart } from '../ui/ecart.js';
import { pointsOf } from '../route-style.js';
import { ouvrirReutilisationTournee, ouvrirRenommageTourneeLibre } from './tournee-libre.js';

const PERIODES = [
  ['aujourdhui', 'Aujourd’hui'],
  ['7j', '7 jours'],
  ['30j', '30 jours'],
  ['mois', 'Ce mois'],
  ['perso', 'Personnalisée'],
];
const STATUTS = [
  ['toutes', 'Toutes'],
  ['terminees', 'Terminées'],
  ['en_cours', 'En cours'],
  ['non_faites', 'Non faites'],
  ['rouvertes', 'Rouvertes'],
];
const GROUPES = [['liste', 'Liste'], ['chauffeur', 'Par chauffeur'], ['tournee', 'Par tournée']];
const COLONNES = [
  ['date', 'Date'],
  ['tournee', 'Tournée'],
  ['chauffeur', 'Chauffeur'],
  [null, 'Départ prévu / réel'],
  [null, 'Fin prévue / réelle'],
  ['duree', 'Durée'],
  ['livres', 'Livrés · Échecs · Non visités'],
  ['distance', 'Distance'],
  ['ecart', 'Écart'],
];
const TAILLE_PAGE = 50;
const CLE_FILTRES = 'pl-historique-filtres';

// ------------------------------------------------------------------ état du module

const etat = {
  filtres: lireFiltres(),
  groupe: 'liste',
  lignes: [],
  total: 0,
  totaux: null,
  listes: null,
  chargement: false,
  chargementSuite: false,
  erreur: null,
  generation: 0,
  detail: null, // { ligne, donnees, chargement, erreur }
  replies: new Set(),
  selection: { active: false, ids: new Map() }, // clé `${type}:${id}` → ligne
  version: 0,
  versionRendue: -1,
  rechercheMinuteur: 0,
  premierChargement: true,
  cadree: null,
};

function filtresParDefaut() {
  return { periode: '7j', du: '', au: '', chauffeur_id: '', tournee_type_id: '', statut: 'toutes', recherche: '', tri: 'date', sens: 'desc' };
}

function lireFiltres() {
  try {
    const brut = JSON.parse(globalThis.sessionStorage?.getItem(CLE_FILTRES) ?? 'null');
    return brut && typeof brut === 'object' ? { ...filtresParDefaut(), ...brut } : filtresParDefaut();
  } catch {
    return filtresParDefaut();
  }
}

function ecrireFiltres() {
  try {
    globalThis.sessionStorage?.setItem(CLE_FILTRES, JSON.stringify(etat.filtres));
  } catch {
    // Stockage indisponible : les filtres restent en mémoire.
  }
}

/** Demande un nouveau rendu de l'écran (sans toucher au reste de l'application). */
function rafraichir() {
  etat.version += 1;
  setState({ historiqueVersion: etat.version });
}

// ------------------------------------------------------------------ sélection (V1.3.x)

let minuteurSortieBarre = 0;

function cleSelection(ligne) {
  return `${ligne.type}:${ligne.id}`;
}

function ligneSelectionnee(ligne) {
  return etat.selection.ids.has(cleSelection(ligne));
}

/** Toutes les lignes CHARGÉES sont-elles cochées ? */
function toutesCochees() {
  return etat.lignes.length > 0 && etat.lignes.every(ligneSelectionnee);
}

function dateDuJour() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function surToucheEchapSelection(event) {
  if (event.key === 'Escape') sortirModeSelection();
}

function entrerModeSelection() {
  if (etat.selection.active) return;
  window.clearTimeout(minuteurSortieBarre);
  minuteurSortieBarre = 0;
  etat.selection.active = true;
  etat.selection.ids.clear();
  window.addEventListener('keydown', surToucheEchapSelection);
  rafraichir();
}

/** Sortie immédiate du mode sélection, sans rendu (l'appelant rafraîchit). */
function reinitialiserSelection() {
  etat.selection.active = false;
  etat.selection.ids.clear();
  window.removeEventListener('keydown', surToucheEchapSelection);
}

function sortirModeSelection({ anime = true } = {}) {
  if (!etat.selection.active) return;
  const barre = anime && !estMouvementReduit()
    ? document.querySelector('[data-ecran="historique"] .hi-barre-selection')
    : null;
  if (barre) {
    barre.classList.add('is-sortie');
    window.clearTimeout(minuteurSortieBarre);
    minuteurSortieBarre = window.setTimeout(() => {
      minuteurSortieBarre = 0;
      reinitialiserSelection();
      rafraichir();
    }, 210);
    return;
  }
  reinitialiserSelection();
  rafraichir();
}

function basculerSelection(ligne) {
  const cle = cleSelection(ligne);
  if (etat.selection.ids.has(cle)) etat.selection.ids.delete(cle);
  else etat.selection.ids.set(cle, ligne);
  rafraichir();
}

function basculerSelectionComplete() {
  if (toutesCochees()) {
    etat.selection.ids.clear();
  } else {
    etat.selection.ids = new Map(etat.lignes.map((l) => [cleSelection(l), l]));
  }
  rafraichir();
}

// ------------------------------------------------------------------ formats

const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

function dateCourte(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  if (!m) return '—';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]}`;
}

function heure(dateHeure) {
  const texte = String(dateHeure ?? '');
  if (/^\d{2}:\d{2}/.test(texte)) return texte.slice(0, 5);
  return texte.length >= 16 ? texte.slice(11, 16) : '—';
}

function dureeS(secondes) {
  if (secondes === null || secondes === undefined) return '—';
  return formaterDuree(Math.round(Number(secondes) / 60));
}

function km(metres) {
  if (metres === null || metres === undefined) return '—';
  const v = Number(metres) / 1000;
  return `${v >= 100 ? Math.round(v) : v.toFixed(1).replace('.', ',')} km`;
}

function libelleStatut(ligne) {
  if (ligne.statut === 'non_faite') return 'Non faite';
  if (ligne.statut === 'incomplete') return 'Incomplète';
  if (ligne.statut === 'en_cours') return ligne.rouverte ? 'Rouverte · en cours' : 'En cours';
  if (ligne.statut === 'pas_partie') return 'Pas partie';
  return ligne.rouverte ? 'Terminée · rouverte' : 'Terminée';
}

function pastilleEcart(ecartMin) {
  if (ecartMin === null || ecartMin === undefined) return el('span', { className: 'hi-ecart is-vide', text: '—' });
  return el('span', { className: 'hi-ecart', style: styleEcart(ecartMin), text: texteEcart(ecartMin) });
}

// ------------------------------------------------------------------ chargement

function charge() {
  const f = etat.filtres;
  return {
    periode: f.periode,
    ...(f.periode === 'perso' ? { du: f.du, au: f.au } : {}),
    chauffeur_id: f.chauffeur_id || null,
    tournee_type_id: f.tournee_type_id || null,
    statut: f.statut,
    recherche: f.recherche || null,
    tri: f.tri,
    sens: f.sens,
  };
}

async function charger({ suite = false } = {}) {
  const generation = ++etat.generation;
  if (suite) etat.chargementSuite = true;
  else {
    etat.chargement = true;
    etat.erreur = null;
  }
  rafraichir();
  try {
    const data = await apiRequest('historique.tournees', {
      ...charge(),
      limite: TAILLE_PAGE,
      decalage: suite ? etat.lignes.length : 0,
      listes: etat.listes === null,
    });
    if (generation !== etat.generation) return;
    const lignes = Array.isArray(data?.lignes) ? data.lignes : [];
    etat.lignes = suite ? [...etat.lignes, ...lignes] : lignes;
    etat.total = Number(data?.total) || 0;
    etat.totaux = data?.totaux ?? null;
    if (data?.listes) etat.listes = data.listes;
    etat.erreur = null;
  } catch (error) {
    if (generation !== etat.generation) return;
    etat.erreur = formaterErreurApi ? formaterErreurApi(error) : (error?.message || 'Historique indisponible');
    if (etat.lignes.length > 0) {
      notifierBureau('Historique non mis à jour', { ton: 'warning', detail: etat.erreur, duree: 3500 });
    }
  } finally {
    if (generation === etat.generation) {
      etat.chargement = false;
      etat.chargementSuite = false;
      rafraichir();
    }
  }
}

function changerFiltre(patch, { recharger = true } = {}) {
  reinitialiserSelection();
  etat.filtres = { ...etat.filtres, ...patch };
  ecrireFiltres();
  if (recharger) void charger();
  else rafraichir();
}

async function ouvrirDetail(ligne) {
  reinitialiserSelection();
  etat.detail = { ligne, donnees: null, chargement: true, erreur: null };
  rafraichir();
  try {
    const data = await apiRequest('historique.detail', { id: ligne.id, type: ligne.type });
    if (etat.detail?.ligne?.id !== ligne.id) return;
    etat.detail = { ligne, donnees: data?.detail ?? null, chargement: false, erreur: null };
  } catch (error) {
    if (etat.detail?.ligne?.id !== ligne.id) return;
    etat.detail = { ligne, donnees: null, chargement: false, erreur: error?.message || 'Détail indisponible' };
  }
  rafraichir();
}

function fermerDetail() {
  etat.detail = null;
  etat.cadree = null;
  clearBureauLiveLayer();
  rafraichir();
}

function confirmerReouverture(detail) {
  ouvrirAlerte({
    icone: 'refresh',
    titre: 'Rouvrir cette tournée ?',
    message: 'Le chauffeur pourra reprendre là où il s’est arrêté.',
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: 'Rouvrir',
        role: 'default',
        onClick: async ({ fermer, bouton }) => {
          if (bouton) {
            bouton.disabled = true;
            bouton.replaceChildren(creerIndicateurActivite({ taille: 16 }), document.createTextNode(' Réouverture…'));
          }
          try {
            await apiRequest('tours.reopen', { id: detail.id });
            fermer();
            notifierBureau('Tournée rouverte', { detail: `${nomCourt(detail.chauffeur?.nom) || 'Le chauffeur'} a été prévenu.` });
            const ligne = etat.detail?.ligne;
            if (ligne) await ouvrirDetail({ ...ligne, rouverte: true, statut: 'en_cours' });
            void charger();
          } catch (error) {
            fermer();
            notifierBureau('Réouverture impossible', { ton: 'danger', detail: error?.message || 'Réessayez.', duree: 4000 });
          }
          return false;
        },
      },
    ],
  });
}

function iconeCrayon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z');
  svg.append(p);
  return svg;
}

function renommerTourneeLibre(detail) {
  ouvrirRenommageTourneeLibre({
    nomInitial: detail?.tournee?.nom ?? '',
    onValider: async (nom) => {
      await apiRequest('tourneelibre.renommer', { tournee_id: detail.id, nom });
      if (etat.detail?.ligne?.tournee) {
        etat.detail.ligne.tournee.nom = nom;
      }
      if (etat.detail?.donnees?.tournee) {
        etat.detail.donnees.tournee.nom = nom;
      }
      notifierBureau('Tournée renommée');
      rafraichir();
      void charger();
    },
  });
}

/** Anime la sortie des lignes supprimées (hauteur → 0 + fondu, 200 ms). */
function animerSortieLignes(cles) {
  const noeuds = [...document.querySelectorAll('[data-ecran="historique"] .hi-tr[data-cle]')]
    .filter((node) => cles.has(node.dataset.cle));
  if (noeuds.length === 0 || estMouvementReduit()) return Promise.resolve();
  for (const node of noeuds) {
    node.style.height = `${node.offsetHeight}px`;
    node.style.overflow = 'hidden';
  }
  void document.body.offsetHeight;
  for (const node of noeuds) node.classList.add('is-supprimee');
  return new Promise((resolve) => window.setTimeout(resolve, 200));
}

function notifierSuppression(nombre, introuvables, protegees = 0) {
  if (protegees > 0) {
    notifierBureau(`${accord(nombre, 'supprimée')}, ${accord(protegees, 'conservée')} : livraisons signées`, {
      detail: introuvables > 0 ? texteDejaSupprimees(introuvables) : '',
    });
    return;
  }
  notifierBureau(texteNotificationSuppression(nombre), {
    detail: introuvables > 0 ? texteDejaSupprimees(introuvables) : '',
  });
}

function confirmerSuppressionSelection() {
  const lignes = [...etat.selection.ids.values()];
  if (lignes.length === 0) return;
  const aujourdhui = dateDuJour();
  const aVenir = lignes.filter((ligne) => lignePrevenirChauffeur(ligne, aujourdhui)).length;
  ouvrirAlerte({
    icone: 'trash',
    titre: texteTitreSuppressionSelection(lignes.length),
    message: texteMessageSuppressionSelection(lignes.length, aVenir),
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: 'Confirmer',
        role: 'destructive',
        onClick: async ({ fermer, bouton }) => {
          if (bouton) {
            bouton.disabled = true;
            bouton.replaceChildren(creerIndicateurActivite({ taille: 16 }), document.createTextNode(' Suppression…'));
          }
          try {
            const data = await apiRequest('historique.supprimer', {
              elements: lignes.map((ligne) => ({ type: ligne.type, id: ligne.id })),
            });
            fermer();
            const protegees = Number(data?.protegees) || 0;
            if (protegees > 0) {
              // Des tournées sont conservées : on affiche le bilan réel, sans animer de sortie.
              notifierSuppression(Number(data?.supprimees) || 0, Number(data?.introuvables) || 0, protegees);
            } else {
              notifierSuppression(lignes.length, Number(data?.introuvables) || 0);
              await animerSortieLignes(new Set(lignes.map(cleSelection)));
            }
            reinitialiserSelection();
            void charger();
            window.dispatchEvent(new Event('pl:compteurs-dirty'));
          } catch (error) {
            fermer();
            notifierBureau('Suppression impossible', { ton: 'danger', detail: formaterErreurApi(error, 'Réessayez.'), duree: 4000 });
          }
          return false;
        },
      },
    ],
  });
}

function confirmerSuppressionDetail(ligne, donnees) {
  const nom = donnees?.tournee?.nom ?? ligne.tournee?.nom ?? 'Tournée';
  const prevenir = lignePrevenirChauffeur(ligne, dateDuJour());
  ouvrirAlerte({
    icone: 'trash',
    titre: 'Voulez-vous supprimer cette tournée ?',
    message: texteSuppressionDetail({
      nom,
      date: dateCourte(ligne.date),
      prenom: prevenir ? prenomDe(ligne.chauffeur?.nom) : '',
      prevenir,
    }),
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: 'Confirmer',
        role: 'destructive',
        onClick: async ({ fermer, bouton }) => {
          if (bouton) {
            bouton.disabled = true;
            bouton.replaceChildren(creerIndicateurActivite({ taille: 16 }), document.createTextNode(' Suppression…'));
          }
          try {
            await apiRequest('historique.supprimer', { elements: [{ type: ligne.type, id: ligne.id }] });
            fermer();
            fermerDetail();
            notifierBureau('Tournée supprimée');
            void charger();
            window.dispatchEvent(new Event('pl:compteurs-dirty'));
          } catch (error) {
            fermer();
            notifierBureau('Suppression impossible', { ton: 'danger', detail: formaterErreurApi(error, 'Réessayez.'), duree: 4000 });
          }
          return false;
        },
      },
    ],
  });
}

// ------------------------------------------------------------------ export CSV

function cellule(valeur) {
  let texte = valeur === null || valeur === undefined ? '' : String(valeur);
  // Anti-injection de formule (même règle que ScheduleFileService::neutraliserFormule) ; les nombres restent intacts.
  if (typeof valeur !== 'number' && /^\s*[=+\-@\t\r]/.test(texte)) texte = `'${texte}`;
  return /[;"\n\r]/.test(texte) ? `"${texte.replace(/"/g, '""')}"` : texte;
}

function telecharger(nomFichier, lignes) {
  const contenu = `﻿${lignes.map((l) => l.map(cellule).join(';')).join('\r\n')}`;
  const blob = new Blob([contenu], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const lien = el('a', { attrs: { href: url, download: nomFichier } });
  document.body.append(lien);
  lien.click();
  lien.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function exporter(avecArrets) {
  const fermerNotif = notifierBureau('Préparation de l’export…', { duree: 0 });
  try {
    const data = await apiRequest('historique.tournees', { ...charge(), export: true, avec_arrets: avecArrets });
    const lignes = Array.isArray(data?.lignes) ? data.lignes : [];
    const entete = ['Date', 'Tournée', 'Chauffeur', 'Statut', 'Départ prévu', 'Départ réel', 'Fin prévue', 'Fin réelle',
      'Durée', 'Livrés', 'Échecs', 'Non visités', 'Distance (km)', 'Écart (min)', 'Écart'];
    const sortie = [];
    const base = (l) => [
      l.date, l.tournee?.nom ?? '', l.chauffeur?.nom ?? '', libelleStatut(l),
      l.depart_prevu ?? '', heure(l.depart_reel) === '—' ? '' : heure(l.depart_reel),
      heure(l.fin_prevue) === '—' ? '' : heure(l.fin_prevue), heure(l.fin_reelle) === '—' ? '' : heure(l.fin_reelle),
      l.duree_s === null ? '' : dureeS(l.duree_s), l.livres, l.echecs, l.non_visites,
      l.distance_m === null ? '' : (Number(l.distance_m) / 1000).toFixed(1).replace('.', ','),
      l.ecart_min ?? '', l.ecart_min === null ? '' : texteEcart(l.ecart_min),
    ];
    if (avecArrets) {
      sortie.push([...entete, 'Ordre', 'Point', 'Adresse', 'Statut du point', 'Arrivée prévue', 'Arrivée réelle', 'Fin sur place', 'Motif d’échec', 'Note']);
      const statutsPoint = { fait: 'Livré', echec: 'Échec', saute: 'Non visité', prevu: 'Non visité' };
      for (const l of lignes) {
        const arrets = Array.isArray(l.arrets) && l.arrets.length > 0 ? l.arrets : [null];
        for (const a of arrets) {
          sortie.push([...base(l), ...(a ? [
            a.ordre, a.nom, a.adresse ?? '', statutsPoint[a.statut] ?? a.statut,
            heure(a.arrivee_prevue) === '—' ? '' : heure(a.arrivee_prevue),
            heure(a.arrivee_reelle) === '—' ? '' : heure(a.arrivee_reelle),
            heure(a.fin_sur_place) === '—' ? '' : heure(a.fin_sur_place),
            a.motif_echec ?? '', a.note ?? '',
          ] : ['', '', '', '', '', '', '', '', ''])]);
        }
      }
    } else {
      sortie.push(entete);
      for (const l of lignes) sortie.push(base(l));
    }
    telecharger(`historique-${data?.du ?? ''}-${data?.au ?? ''}${avecArrets ? '-arrets' : ''}.csv`, sortie);
    fermerNotif();
    notifierBureau('Export prêt', { detail: `${lignes.length} tournée${lignes.length > 1 ? 's' : ''}` });
  } catch (error) {
    fermerNotif();
    notifierBureau('Export impossible', { ton: 'danger', detail: error?.message || 'Réessayez.', duree: 4000 });
  }
}

function ouvrirMenuExport() {
  ouvrirAlerte({
    icone: 'download',
    titre: 'Exporter l’historique',
    message: 'Fichier CSV des résultats filtrés, lisible dans Excel.',
    actionsAlign: 'stack',
    boutons: [
      { libelle: 'Une ligne par tournée', role: 'default', onClick: ({ fermer }) => { fermer(); void exporter(false); return false; } },
      { libelle: 'Avec le détail des arrêts', role: 'default', onClick: ({ fermer }) => { fermer(); void exporter(true); return false; } },
      { libelle: 'Annuler', role: 'cancel' },
    ],
  });
}

// ------------------------------------------------------------------ rendu : filtres

function segmente(options, valeur, onChoix, label) {
  return el('div', { className: 'lg hi-seg', attrs: { role: 'tablist', 'aria-label': label } }, options.map(([cle, texte]) => el('button', {
    type: 'button',
    className: `hi-seg__b${cle === valeur ? ' lens' : ''}`,
    text: texte,
    attrs: { role: 'tab', 'aria-selected': String(cle === valeur) },
    on: { click: () => { if (cle !== valeur) onChoix(cle); } },
  })));
}

function choix(label, valeur, options, onChange) {
  const select = el('select', {
    className: 'hi-select',
    attrs: { 'aria-label': label },
    on: { change: (event) => onChange(event.target.value) },
  }, options.map(([cle, texte]) => {
    const option = el('option', { text: texte, attrs: { value: cle } });
    if (cle === valeur) option.selected = true;
    return option;
  }));
  return el('label', { className: 'hi-field' }, [el('span', { className: 'hi-field__lbl', text: label }), select]);
}

function blocFiltres() {
  const f = etat.filtres;
  const chauffeurs = [['', 'Tous'], ...((etat.listes?.chauffeurs ?? []).map((c) => [c.id, c.nom]))];
  const tournees = [['', 'Toutes'], ...((etat.listes?.tournees ?? []).map((t) => [t.id, t.nom])), ['ponctuelles', 'Ponctuelles']];
  const recherche = el('input', {
    className: 'hi-search__input',
    attrs: { type: 'search', placeholder: 'Rechercher un point', value: f.recherche, 'aria-label': 'Rechercher par nom de point', enterkeyhint: 'search' },
    on: {
      input: (event) => {
        const valeur = event.target.value;
        window.clearTimeout(etat.rechercheMinuteur);
        etat.rechercheMinuteur = window.setTimeout(() => changerFiltre({ recherche: valeur.trim() }), 350);
      },
    },
  });
  recherche.value = f.recherche;
  const lignes = [
    segmente(PERIODES, f.periode, (cle) => changerFiltre({ periode: cle }, { recharger: cle !== 'perso' || (f.du && f.au) }), 'Période'),
  ];
  if (f.periode === 'perso') {
    const champDate = (cle, label) => el('label', { className: 'hi-field hi-field--date' }, [
      el('span', { className: 'hi-field__lbl', text: label }),
      el('input', {
        className: 'hi-select',
        attrs: { type: 'date', value: f[cle] || '' },
        on: { change: (event) => changerFiltre({ [cle]: event.target.value }, { recharger: Boolean(event.target.value && (cle === 'du' ? f.au : f.du)) }) },
      }),
    ]);
    lignes.push(el('div', { className: 'hi-row2' }, [champDate('du', 'Du'), champDate('au', 'Au')]));
  }
  lignes.push(el('div', { className: 'hi-row3' }, [
    choix('Chauffeur', f.chauffeur_id, chauffeurs, (v) => changerFiltre({ chauffeur_id: v })),
    choix('Tournée', f.tournee_type_id, tournees, (v) => changerFiltre({ tournee_type_id: v })),
    choix('Statut', f.statut, STATUTS, (v) => changerFiltre({ statut: v })),
  ]));
  lignes.push(el('label', { className: 'lg hi-search' }, [
    el('span', { className: 'hi-search__ic', attrs: { 'aria-hidden': 'true' }, text: '⌕' }),
    recherche,
  ]));
  return el('div', { className: 'hi-filtres' }, lignes);
}

function blocTotaux() {
  const t = etat.totaux;
  const kpi = (label, valeur, style = null) => el('div', { className: 'gc hi-kpi' }, [
    el('div', { className: 'hi-kpi__lbl', text: label }),
    el('div', { className: 'hi-kpi__val num', text: valeur, style: style ?? {} }),
  ]);
  return el('div', { className: 'hi-kpis' }, [
    kpi('Tournées', t ? `${t.tournees}${t.non_faites ? ` · ${t.non_faites} non faite${t.non_faites > 1 ? 's' : ''}` : ''}` : '—'),
    kpi('Livrés', t?.taux_livres !== null && t?.taux_livres !== undefined ? `${t.taux_livres} %` : '—'),
    kpi('Durée moyenne', t?.duree_moyenne_s ? dureeS(t.duree_moyenne_s) : '—'),
    kpi('Écart moyen', t?.ecart_moyen_min !== null && t?.ecart_moyen_min !== undefined ? texteEcart(t.ecart_moyen_min) : '—',
      t?.ecart_moyen_min !== null && t?.ecart_moyen_min !== undefined ? { color: styleEcart(t.ecart_moyen_min).color } : null),
  ]);
}

// ------------------------------------------------------------------ rendu : liste

function enteteTableau() {
  const f = etat.filtres;
  return el('div', { className: 'hi-thead', attrs: { role: 'row' } }, COLONNES.map(([cle, texte]) => {
    if (!cle) return el('span', { className: 'hi-th', text: texte, attrs: { role: 'columnheader' } });
    const actif = f.tri === cle;
    return el('button', {
      type: 'button',
      className: `hi-th hi-th--tri${actif ? ' is-actif' : ''}`,
      text: `${texte}${actif ? (f.sens === 'asc' ? ' ↑' : ' ↓') : ''}`,
      attrs: { role: 'columnheader', 'aria-sort': actif ? (f.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
      on: { click: () => changerFiltre({ tri: cle, sens: actif && f.sens === 'desc' ? 'asc' : 'desc' }) },
    });
  }));
}

function iconeCocheSelection() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', '#fff');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M2.5 6.2 4.9 8.6 9.5 3.7');
  svg.append(path);
  return svg;
}

/** Rond de sélection 22 px (le rôle checkbox est porté par la ligne). */
function rondSelection(cochee) {
  return el('span', {
    className: `hi-sel-rond${cochee ? ' is-cochee' : ''}`,
    attrs: { 'aria-hidden': 'true' },
  }, cochee ? [iconeCocheSelection()] : []);
}

function ligneResultat(l) {
  const couleur = couleurTournee(l.tournee ?? l.tournee?.nom);
  const nonFaite = l.statut === 'non_faite';
  const selection = etat.selection.active;
  const cochee = selection && ligneSelectionnee(l);
  const compte = nonFaite
    ? `${l.total} point${l.total > 1 ? 's' : ''} non visité${l.total > 1 ? 's' : ''}`
    : `${l.livres} livré${l.livres > 1 ? 's' : ''} · ${l.echecs} échec${l.echecs > 1 ? 's' : ''}${l.non_visites ? ` · ${l.non_visites} non visité${l.non_visites > 1 ? 's' : ''}` : ''}${l.restants ? ` · ${l.restants} restant${l.restants > 1 ? 's' : ''}` : ''}`;
  const classe = `hi-tr${nonFaite ? ' is-nonfaite' : ''}${selection ? ' is-selection' : ''}${cochee ? ' is-cochee' : ''}`;
  return el('button', {
    type: 'button',
    className: classe,
    attrs: selection
      ? { role: 'checkbox', 'aria-checked': cochee ? 'true' : 'false', 'aria-label': `${dateCourte(l.date)}, ${l.tournee?.nom ?? 'Tournée'}, ${l.chauffeur?.nom ?? 'sans chauffeur'}, ${libelleStatut(l)}`, 'data-cle': cleSelection(l) }
      : { role: 'row', 'aria-label': `${dateCourte(l.date)}, ${l.tournee?.nom ?? 'Tournée'}, ${l.chauffeur?.nom ?? 'sans chauffeur'}, ${libelleStatut(l)}`, 'data-cle': cleSelection(l) },
    on: { click: () => (selection ? basculerSelection(l) : void ouvrirDetail(l)) },
  }, [
    selection ? rondSelection(cochee) : null,
    el('span', { className: 'hi-td hi-td--date num', text: dateCourte(l.date) }),
    el('span', { className: 'hi-td hi-td--tournee' }, [
      el('i', { className: 'hi-dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'ell', text: l.tournee?.nom ?? 'Tournée' }),
      el('span', { className: `hi-statut is-${l.statut}${l.rouverte ? ' is-rouverte' : ''}`, text: libelleStatut(l) }),
    ]),
    el('span', { className: 'hi-td hi-td--chauffeur ell', text: l.chauffeur?.nom ?? '—' }),
    el('span', { className: 'hi-td hi-td--dep num', text: `${l.depart_prevu ?? '—'} / ${heure(l.depart_reel)}` }),
    el('span', { className: 'hi-td hi-td--fin num', text: `${heure(l.fin_prevue)} / ${heure(l.fin_reelle)}` }),
    el('span', { className: 'hi-td hi-td--duree num', text: dureeS(l.duree_s) }),
    el('span', { className: 'hi-td hi-td--compte num', text: compte }),
    el('span', { className: 'hi-td hi-td--dist num', text: km(l.distance_m) }),
    el('span', { className: 'hi-td hi-td--ecart' }, [pastilleEcart(l.ecart_min)]),
  ]);
}

function groupes(lignes) {
  if (etat.groupe === 'liste') return [{ titre: null, lignes }];
  const cle = etat.groupe === 'chauffeur' ? (l) => l.chauffeur?.nom ?? 'Sans chauffeur' : (l) => l.tournee?.nom ?? 'Tournée';
  const map = new Map();
  for (const l of lignes) {
    const k = cle(l);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(l);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'fr', { numeric: true }))
    .map(([titre, ls]) => ({ titre, lignes: ls }));
}

function sousTotal(lignes) {
  const faites = lignes.filter((l) => l.type === 'tournee');
  const livres = faites.reduce((s, l) => s + l.livres, 0);
  const total = faites.reduce((s, l) => s + l.total, 0);
  const ecarts = faites.map((l) => l.ecart_min).filter((e) => e !== null && e !== undefined);
  const ecart = ecarts.length ? Math.round(ecarts.reduce((s, e) => s + e, 0) / ecarts.length) : null;
  return `${lignes.length} tournée${lignes.length > 1 ? 's' : ''}${total ? ` · ${Math.round((100 * livres) / total)} % livrés` : ''}${ecart !== null ? ` · ${texteEcart(ecart)}` : ''}`;
}

function blocResultats() {
  if (etat.chargement && etat.lignes.length === 0) {
    return el('div', { className: 'hi-etat', attrs: { role: 'status', 'aria-live': 'polite' } }, [
      creerIndicateurActivite({ taille: 28 }),
      el('div', { className: 'hi-etat__txt', text: 'Chargement de l’historique…' }),
    ]);
  }
  if (etat.erreur && etat.lignes.length === 0) {
    return el('div', { className: 'hi-etat', attrs: { role: 'alert' } }, [
      el('div', { className: 'hi-etat__titre', text: 'Historique indisponible' }),
      el('div', { className: 'hi-etat__txt', text: etat.erreur }),
      el('button', { type: 'button', className: 'hi-btn', text: 'Réessayer', on: { click: () => void charger() } }),
    ]);
  }
  if (etat.lignes.length === 0) {
    const elargir = etat.filtres.periode !== '30j';
    return el('div', { className: 'hi-etat' }, [
      el('div', { className: 'hi-etat__titre', text: 'Aucune tournée sur cette période' }),
      el('div', { className: 'hi-etat__txt', text: 'Modifiez les filtres ou élargissez la période.' }),
      elargir ? el('button', { type: 'button', className: 'hi-btn', text: 'Voir les 30 derniers jours', on: { click: () => changerFiltre({ periode: '30j' }) } }) : null,
    ]);
  }
  const contenu = [];
  for (const g of groupes(etat.lignes)) {
    const lignesG = g.lignes.map(ligneResultat);
    if (g.titre === null) {
      contenu.push(...lignesG);
      continue;
    }
    const ouvert = !etat.replies.has(g.titre);
    contenu.push(el('div', { className: 'hi-groupe' }, [
      el('button', {
        type: 'button',
        className: 'hi-groupe__tete',
        attrs: { 'aria-expanded': String(ouvert) },
        on: { click: () => { if (ouvert) etat.replies.add(g.titre); else etat.replies.delete(g.titre); rafraichir(); } },
      }, [
        el('span', { className: 'hi-groupe__chev', text: ouvert ? '▾' : '▸', attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'hi-groupe__titre', text: g.titre }),
        el('span', { className: 'hi-groupe__sous num', text: sousTotal(g.lignes) }),
      ]),
      ouvert ? el('div', { className: 'hi-groupe__corps' }, lignesG) : null,
    ]));
  }
  const reste = etat.total - etat.lignes.length;
  return el('div', { className: 'gc hi-table', attrs: { role: 'table', 'aria-label': 'Tournées' } }, [
    enteteTableau(),
    ...contenu,
    reste > 0 ? el('button', {
      type: 'button',
      className: 'hi-plus',
      attrs: { 'aria-busy': String(etat.chargementSuite) },
      on: { click: () => { if (!etat.chargementSuite) void charger({ suite: true }); } },
    }, etat.chargementSuite
      ? [creerIndicateurActivite({ taille: 16 }), document.createTextNode(' Chargement…')]
      : [document.createTextNode(`Charger plus (${reste} restante${reste > 1 ? 's' : ''})`)]) : null,
  ]);
}

// ------------------------------------------------------------------ rendu : détail

function dessinerCarteDetail(d) {
  const map = getMapInstance();
  const calque = getBureauLiveLayer();
  if (!map || !calque || !window.L) return;
  calque.clearLayers();
  const couleur = couleurTournee(d.tournee ?? d.tournee?.nom);
  const points = [];
  const legs = Array.isArray(d.plan?.legs) ? d.plan.legs : [];
  for (const leg of legs) {
    // pointsOf renvoie déjà des couples [lat, lng].
    const latlngs = pointsOf(leg.geometry)
      .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (latlngs.length > 1) {
      window.L.polyline(latlngs, { color: '#fff', weight: 8, opacity: 0.9, interactive: false }).addTo(calque);
      window.L.polyline(latlngs, { color: couleur, weight: 4, opacity: 0.95, interactive: false }).addTo(calque);
      points.push(...latlngs);
    }
  }
  const arrets = (d.arrets ?? []).filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lng));
  if (legs.length === 0 && arrets.length > 1) {
    window.L.polyline(arrets.map((a) => [a.lat, a.lng]), { color: couleur, weight: 3, opacity: 0.7, dashArray: '2 8', interactive: false }).addTo(calque);
  }
  arrets.forEach((a, index) => {
    const fond = a.statut === 'livre' ? couleur : a.statut === 'echec' ? '#FF3B30' : '#8E8E93';
    const icone = window.L.divIcon({
      className: '',
      html: `<span class="hi-marker" style="background:${fond}">${index + 1}</span>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    });
    window.L.marker([a.lat, a.lng], { icon: icone, keyboard: false }).addTo(calque);
    points.push([a.lat, a.lng]);
  });
  // Cadrage une seule fois par tournée ouverte (l'utilisateur peut ensuite déplacer la carte),
  // en tenant compte de la fenêtre qui couvre une partie de la carte.
  if (points.length > 0 && etat.cadree !== d.id && !vueBureauGelee()) {
    etat.cadree = d.id;
    const fenetre = document.getElementById('historique-screen')?.getBoundingClientRect();
    const carte = map.getContainer().getBoundingClientRect();
    let paddingTopLeft = [30, 70];
    let paddingBottomRight = [30, 30];
    if (fenetre && fenetre.width > 0) {
      if (fenetre.width < carte.width * 0.7) paddingTopLeft = [Math.max(30, fenetre.right - carte.left + 30), 70];
      else paddingBottomRight = [30, Math.max(30, carte.bottom - fenetre.top + 30)];
    }
    try {
      map.fitBounds(window.L.latLngBounds(points), { paddingTopLeft, paddingBottomRight, maxZoom: 15, animate: true });
    } catch {
      // Carte pas encore dimensionnée : le prochain rendu recadrera.
      etat.cadree = null;
    }
  }
}

function blocDetail() {
  const { ligne, donnees: d, chargement, erreur } = etat.detail;
  const retour = el('button', {
    type: 'button',
    className: 'hi-retour',
    attrs: { 'aria-label': 'Retour à l’historique' },
    on: { click: fermerDetail },
  }, [el('span', { text: '‹', attrs: { 'aria-hidden': 'true' } }), el('span', { text: 'Historique' })]);
  const titre = el('div', { className: 'hi-det__titre' }, [
    el('i', { className: 'hi-dot', style: { background: couleurTournee(ligne.tournee ?? ligne.tournee?.nom) }, attrs: { 'aria-hidden': 'true' } }),
    el('span', { text: `${ligne.tournee?.nom ?? 'Tournée'} · ${dateCourte(ligne.date)}` }),
  ]);
  const enTete = el('div', { className: 'hi-det__tete' }, [retour, titre]);
  if (chargement) {
    return [enTete, el('div', { className: 'hi-etat', attrs: { role: 'status' } }, [creerIndicateurActivite({ taille: 28 }), el('div', { className: 'hi-etat__txt', text: 'Chargement…' })])];
  }
  if (erreur || !d) {
    return [enTete, el('div', { className: 'hi-etat', attrs: { role: 'alert' } }, [
      el('div', { className: 'hi-etat__titre', text: 'Détail indisponible' }),
      el('div', { className: 'hi-etat__txt', text: erreur ?? '' }),
      el('button', { type: 'button', className: 'hi-btn', text: 'Réessayer', on: { click: () => void ouvrirDetail(ligne) } }),
    ])];
  }
  dessinerCarteDetail(d);
  const infos = el('div', { className: 'hi-det__sous' }, [
    el('span', { text: d.chauffeur?.nom ?? 'Sans chauffeur' }),
    el('span', { className: `hi-statut is-${d.statut}${d.rouverte_le ? ' is-rouverte' : ''}`, text: libelleStatut({ statut: d.statut === 'non_faite' || d.type === 'affectation' ? 'non_faite' : d.statut, rouverte: Boolean(d.rouverte_le) }) }),
    d.type === 'tournee' ? pastilleEcart(d.ecart_min) : null,
  ]);
  const kpi = (label, prevu, reel) => el('div', { className: 'gc hi-kpi' }, [
    el('div', { className: 'hi-kpi__lbl', text: label }),
    el('div', { className: 'hi-kpi__val num', text: reel }),
    el('div', { className: 'hi-kpi__prevu num', text: `prévu ${prevu}` }),
  ]);
  const btnLv = boutonLettreVoiture({
    type: 'tournee',
    tourneeId: d.type === 'tournee' ? d.id : null,
    affectationId: d.type === 'affectation' ? d.id : (d.affectation_id ?? null),
    classe: 'hi-btn',
  });
  const blocs = [enTete, infos, btnLv].filter(Boolean);
  if (d.type === 'tournee') {
    blocs.push(el('div', { className: 'hi-kpis' }, [
      kpi('Départ', d.depart_prevu ?? '—', heure(d.depart_reel)),
      kpi('Fin', heure(d.fin_prevue), heure(d.fin_reelle)),
      el('div', { className: 'gc hi-kpi' }, [el('div', { className: 'hi-kpi__lbl', text: 'Conduite · sur place' }), el('div', { className: 'hi-kpi__val num', text: `${dureeS(d.conduite_s)} · ${dureeS(d.sur_place_s)}` })]),
      el('div', { className: 'gc hi-kpi' }, [el('div', { className: 'hi-kpi__lbl', text: 'Distance' }), el('div', { className: 'hi-kpi__val num', text: km(d.distance_m) })]),
    ]));
    if (d.rouverte_le) {
      blocs.push(el('p', { className: 'hi-note', text: `Rouverte le ${dateCourte(d.rouverte_le)} à ${heure(d.rouverte_le)}${d.rouverte_par ? ` par ${d.rouverte_par}` : ''}.` }));
    }
  } else {
    blocs.push(el('p', { className: 'hi-note', text: `Tournée non faite · départ prévu ${d.depart_prevu ?? '—'}.` }));
  }
  const statutsPoint = { livre: 'Livré', echec: 'Échec', non_visite: 'Non visité', a_venir: 'À venir' };
  blocs.push(el('p', { className: 'cap', text: d.type === 'tournee' ? 'CHRONOLOGIE DES ARRÊTS' : 'POINTS PRÉVUS' }));
  const activiteActive = derouleActif();
  blocs.push(el('div', { className: 'gc hi-chrono' }, (d.arrets ?? []).map((a, index) => {
    const ouvrable = Boolean(a.livraison || (activiteActive && a.id && (a.statut === 'livre' || a.statut === 'echec')));
    const ligne = el('div', { className: `hi-arret is-${a.statut}` }, [
      el('span', { className: 'hi-arret__num num', text: String(index + 1) }),
      el('div', { className: 'hi-arret__corps' }, [
        el('div', { className: 'hi-arret__nom ell', text: `${a.nom}${a.supprime ? ' (point supprimé)' : ''}` }),
        a.adresse ? el('div', { className: 'hi-arret__adr ell', text: a.adresse }) : null,
        a.statut === 'echec' && (a.motif_echec || a.note)
          ? el('div', { className: 'hi-arret__echec', text: [a.motif_echec, a.note].filter(Boolean).join(' · ') })
          : null,
      ]),
      el('div', { className: 'hi-arret__heures num' }, [
        el('div', { text: a.arrivee_reelle ? `${heure(a.arrivee_reelle)} → ${heure(a.fin_sur_place)}` : statutsPoint[a.statut] ?? '' }),
        a.duree_sur_place_s ? el('div', { className: 'hi-arret__duree', text: `${dureeS(a.duree_sur_place_s)} sur place` }) : null,
      ]),
    ]);
    if (ouvrable) {
      ligne.style.cursor = 'pointer';
      ligne.setAttribute('role', 'button');
      ligne.setAttribute('tabindex', '0');
      const ouvrir = () => void ouvrirFicheLivraison({ arretId: a.id, stop: a, tour: d });
      ligne.addEventListener('click', ouvrir);
      ligne.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          ouvrir();
        }
      });
    }
    // V1.6 : « Replanifier » un arrêt en échec ou non visité (nouveau passage dans une autre tournée).
    const estReplanifiable = d.id && a.lieu_id && !a.supprime && ['echec', 'non_visite'].includes(a.statut) && d.statut !== 'en_cours';
    if (estReplanifiable) {
      ajouterBoutonDeplacer(ligne, {
        lieu: { id: a.lieu_id, nom: a.nom },
        source: {
          ...(d.type === 'affectation' ? { affectation_id: d.id } : { tournee_id: d.id }),
          nom: d.tournee?.nom ?? d.tournee_nom ?? d.nom ?? '',
          chauffeur_nom: d.chauffeur?.nom ?? d.chauffeur_nom ?? '',
          statut: d.type === 'affectation' ? 'non_faite' : d.statut,
        },
        date: d.date ?? null,
        libelle: 'Replanifier',
      });
    }
    return ligne;
  })));
  if ((d.pauses ?? []).length > 0) {
    blocs.push(el('p', { className: 'cap', text: 'PAUSES' }));
    blocs.push(el('div', { className: 'gc hi-chrono' }, d.pauses.map((p) => el('div', { className: 'hi-arret' }, [
      el('span', { className: 'hi-arret__num', text: '⏸', attrs: { 'aria-hidden': 'true' } }),
      el('div', { className: 'hi-arret__corps' }, [el('div', { className: 'hi-arret__nom', text: `${heure(p.debut)} → ${p.fin ? heure(p.fin) : 'en cours'}` })]),
      el('div', { className: 'hi-arret__heures num', text: p.duree_s ? dureeS(p.duree_s) : '' }),
    ]))));
  }
  if (d.type === 'tournee' && (d.statut === 'terminee' || d.statut === 'incomplete')) {
    if (d.tournee?.ponctuelle) {
      blocs.push(el('div', { className: 'hi-libre-actions' }, [
        el('button', {
          type: 'button',
          className: 'hi-btn hi-btn--renommer',
          on: { click: () => renommerTourneeLibre(d) },
        }, [iconeCrayon(), document.createTextNode(' Renommer')]),
        el('button', {
          type: 'button',
          className: 'hi-btn hi-btn--reutiliser',
          text: 'Réutiliser',
          on: { click: () => ouvrirReutilisationTournee(d) },
        }),
      ]));
    }
    blocs.push(el('button', {
      type: 'button',
      className: 'hi-btn hi-btn--rouvrir',
      text: 'Rouvrir la tournée',
      on: { click: () => confirmerReouverture(d) },
    }));
  }
  blocs.push(el('button', {
    type: 'button',
    className: 'hi-btn hi-btn--supprimer',
    text: 'Supprimer la tournée',
    on: { click: () => confirmerSuppressionDetail(ligne, d) },
  }));
  return blocs;
}

// ------------------------------------------------------------------ rendu principal

function actionsTitreListe() {
  return el('div', { className: 'hi-tb-actions' }, [
    el('button', {
      type: 'button',
      className: 'hi-export',
      text: 'Sélectionner',
      on: { click: entrerModeSelection },
    }),
    el('button', {
      type: 'button',
      className: 'hi-export',
      attrs: { 'aria-label': 'Exporter en CSV' },
      on: { click: ouvrirMenuExport },
    }, [el('span', { text: 'Exporter' })]),
  ]);
}

function actionsTitreSelection() {
  return el('div', { className: 'hi-tb-actions' }, [
    el('button', {
      type: 'button',
      className: 'hi-tout',
      text: toutesCochees() ? 'Tout désélectionner' : 'Tout sélectionner',
      on: { click: basculerSelectionComplete },
    }),
    el('button', {
      type: 'button',
      className: 'hi-termine',
      text: 'Terminé',
      on: { click: () => sortirModeSelection() },
    }),
  ]);
}

function barreActionSelection() {
  const nombre = etat.selection.ids.size;
  return el('div', {
    className: 'hi-barre-selection',
    attrs: { role: 'region', 'aria-label': 'Sélection' },
  }, [
    el('span', {
      className: 'hi-barre-selection__compte num',
      attrs: { 'aria-live': 'polite' },
      text: texteCompteurSelection(nombre),
    }),
    el('button', {
      type: 'button',
      className: 'hi-barre-selection__supprimer',
      text: 'Supprimer',
      attrs: nombre === 0 ? { disabled: true } : {},
      on: { click: () => { if (nombre > 0) confirmerSuppressionSelection(); } },
    }),
  ]);
}

/** Rendu de l'écran Historique (appelé par app.js quand l'écran est actif). */
export function renderHistorique(root) {
  root.dataset.ecran = 'historique';
  // Détail ouvert : sur mobile, la fenêtre descend pour laisser voir la carte.
  root.classList.toggle('hi-detail-ouvert', Boolean(etat.detail));
  root.classList.toggle('hi-selection', etat.selection.active && !etat.detail);
  if (etat.premierChargement) {
    etat.premierChargement = false;
    void charger();
  }
  // Rendu seulement si les données du module ont changé : la saisie dans la
  // recherche et le défilement ne sont pas perdus à chaque rendu de l'application.
  if (etat.versionRendue === etat.version && root.childElementCount > 0) {
    if (etat.detail?.donnees) dessinerCarteDetail(etat.detail.donnees);
    return;
  }
  const actif = document.activeElement;
  const rechercheActive = actif instanceof HTMLInputElement && actif.classList.contains('hi-search__input');
  const curseur = rechercheActive ? actif.selectionStart : null;
  // Le rendu reconstruit les lignes : on rend le focus à la ligne cochée au clavier
  // (sinon une 2e pression sur Espace / Entrée ne fait plus rien).
  const ligneFocus = etat.selection.active && actif instanceof HTMLElement && actif.classList.contains('hi-tr')
    ? actif.dataset.cle ?? null
    : null;
  const ancienCorps = root.querySelector('.win-body');
  const defilement = ancienCorps ? ancienCorps.scrollTop : 0;
  etat.versionRendue = etat.version;
  clear(root);

  const droite = etat.detail
    ? null
    : (etat.selection.active ? actionsTitreSelection() : actionsTitreListe());
  const corps = el('div', { className: 'win-body hi-body' });
  if (etat.detail) {
    corps.append(...blocDetail());
  } else {
    corps.append(
      blocFiltres(),
      blocTotaux(),
      el('div', { className: 'hi-outils' }, [
        segmente(GROUPES, etat.groupe, (cle) => { etat.groupe = cle; etat.replies.clear(); rafraichir(); }, 'Regrouper'),
        etat.chargement && etat.lignes.length > 0 ? creerIndicateurActivite({ taille: 16, className: 'hi-mini-spin' }) : null,
      ]),
      blocResultats(),
    );
  }
  root.append(barreTitre({ titre: 'Historique', droite }), corps);
  if (!etat.detail) {
    clearBureauLiveLayer();
    corps.scrollTop = defilement;
  }
  if (etat.selection.active && !etat.detail) root.append(barreActionSelection());
  if (ligneFocus) {
    root.querySelector(`.hi-tr[data-cle="${CSS.escape(ligneFocus)}"]`)?.focus({ preventScroll: true });
  }
  if (rechercheActive) {
    const champ = root.querySelector('.hi-search__input');
    if (champ) {
      champ.focus({ preventScroll: true });
      if (curseur !== null) champ.setSelectionRange(curseur, curseur);
    }
  }
}

/** Ouvre l'Historique (Dock). */
export function ouvrirHistorique() {
  reinitialiserSelection();
  etat.detail = null;
  rafraichir();
  setState({ screen: SCREENS.HISTORIQUE });
  void charger();
}

/** Rafraîchit la liste de l'historique (et le détail ouvert s'il y en a un). */
export async function rafraichirHistorique() {
  const ligneOuverte = etat.detail?.ligne ?? null;
  await charger();
  if (ligneOuverte && etat.detail?.ligne?.id === ligneOuverte.id) {
    await ouvrirDetail(ligneOuverte);
  }
}

/** Quitte l'écran : la carte est rendue au reste de l'application. */
export function quitterHistorique() {
  window.clearTimeout(minuteurSortieBarre);
  minuteurSortieBarre = 0;
  reinitialiserSelection();
  if (etat.detail) {
    etat.detail = null;
    etat.cadree = null;
    etat.version += 1;
  }
}

export const _test = { etat, groupes, cellule, libelleStatut, dateCourte };
