// V1.2 M4c : écran « Planning » de la semaine (dispatcher, admin).
// Gabarit : capsule « ‹ Ma tournée », carte dépôt seul, en-tête titre +
// sous-titre + fermer, navigation ‹ Préc. / Suiv. ›, une légende + un groupe
// par jour, pied « Copier la semaine précédente ».

import { getState, SCREENS, setState } from '../state.js';
import { getEntreprise } from '../auth.js';
import { clear, el, icon } from '../ui/dom.js';
import { sheetHeader, secondaryButton, primaryButton } from '../ui/clarte.js';
import { initSheet } from '../ui/sheet.js';
import {
  chargerPlanning, changerSemaine, ouvrirAffectation, copierSemainePrecedente,
} from '../planning-actions.js';

/** Étiquette d'état : « Prévue », « En cours », « Terminée », « Non faite ». */
const BADGES = {
  prevue: { texte: 'Prévue', classe: 'planning-badge--prevue' },
  en_cours: { texte: 'En cours', classe: 'planning-badge--encours' },
  terminee: { texte: 'Terminée', classe: 'planning-badge--terminee' },
  non_faite: { texte: 'Non faite', classe: 'planning-badge--nonfaite' },
};

/** « Semaine du 7 déc. » (lundi de la semaine affichée). */
function sousTitreSemaine(lundiIso) {
  const lundi = new Date(`${lundiIso}T12:00:00`);
  const texte = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(lundi);
  return `Semaine du ${texte}`;
}

/** « 7 – 13 déc. » / « 30 nov. – 6 déc. » (mois répété seulement s'il diffère). */
function libelleIntervalle(lundiIso) {
  const lundi = new Date(`${lundiIso}T12:00:00`);
  const dimanche = new Date(lundi);
  dimanche.setDate(dimanche.getDate() + 6);
  const court = (date) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date);
  if (lundi.getMonth() === dimanche.getMonth()) {
    const jour = new Intl.DateTimeFormat('fr-FR', { day: 'numeric' }).format(dimanche);
    const mois = new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(dimanche);
    return `${new Intl.DateTimeFormat('fr-FR', { day: 'numeric' }).format(lundi)} – ${jour} ${mois}`;
  }
  return `${court(lundi)} – ${court(dimanche)}`;
}

/** « LUNDI 7 DÉC. » ou « AUJOURD'HUI · MERCREDI 9 DÉC. » pour le jour même. */
function legendeJour(dateIso) {
  const date = new Date(`${dateIso}T12:00:00`);
  const aujourdhui = new Date();
  const memeJour = date.getFullYear() === aujourdhui.getFullYear()
    && date.getMonth() === aujourdhui.getMonth()
    && date.getDate() === aujourdhui.getDate();
  const texte = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(date).toUpperCase();
  return memeJour ? `AUJOURD'HUI · ${texte}` : texte;
}

/** Date AAAA-MM-JJ passée (avant aujourd'hui) ? */
function estPassee(dateIso) {
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return dateIso < iso;
}

/**
 * Une ligne d'affectation : titre, sous-ligne, étiquette d'état à droite.
 * Journée passée : en lecture seule (pas de feuille d'affectation) — le statut
 * raconte ce qui s'est passé (Terminée / Non faite), on ne le change pas.
 */
function ligneAffectation(affectation) {
  const badge = BADGES[affectation.statut] ?? BADGES.prevue;
  const sous = `${affectation.chauffeur_nom} · départ ${affectation.depart_prevu ?? '—'}`;
  const passe = estPassee(affectation.date);
  const contenu = [
    el('span', { className: 'planning-row__copy' }, [
      el('span', { className: 'planning-row__title', text: affectation.tourtype_nom }),
      el('span', { className: 'planning-row__sub', text: sous }),
    ]),
    el('span', { className: `planning-badge ${badge.classe}`, text: badge.texte }),
  ];
  if (passe) {
    return el('div', {
      className: 'planning-row planning-row--passe',
      attrs: { 'aria-label': `${affectation.tourtype_nom}, ${sous}, ${badge.texte}` },
    }, contenu);
  }
  return el('button', {
    type: 'button',
    className: 'planning-row',
    attrs: { 'aria-label': `${affectation.tourtype_nom}, ${sous}, ${badge.texte}` },
    on: { click: () => void ouvrirAffectation(affectation.date, affectation) },
  }, contenu);
}

/** Ligne « + Affecter » en fin de groupe de jour. */
function ligneAffecter(dateIso) {
  return el('button', {
    type: 'button',
    className: 'planning-row planning-row--add',
    text: '+ Affecter',
    attrs: { 'aria-label': 'Affecter une tournée type ce jour-là' },
    on: { click: () => void ouvrirAffectation(dateIso) },
  });
}

function corpsPlanning(state) {
  const semaine = state.planningWeek;

  if (state.planningLoading && !semaine) {
    return el('div', { className: 'sheet-scroll pl-scroll' }, [
      el('p', { className: 'pl-set-note pl-set-note--center', text: 'Chargement du planning…' }),
    ]);
  }
  if (state.planningError) {
    return el('div', { className: 'sheet-scroll pl-scroll' }, [
      el('div', { className: 'notice notice--warning' }, [icon('warning', 16), el('span', { text: 'Planning indisponible. Vérifiez votre connexion puis réessayez.' })]),
      el('button', { type: 'button', className: 'pl-btn pl-btn--secondary', text: 'Réessayer', on: { click: () => void chargerPlanning(true) } }),
    ]);
  }
  if (!semaine) return el('div', { className: 'sheet-scroll pl-scroll' });

  const nav = el('div', { className: 'planning-nav' }, [
    el('button', { type: 'button', className: 'pl-chip planning-nav__pill', text: '‹ Préc.', attrs: { 'aria-label': 'Semaine précédente' }, on: { click: () => changerSemaine(-1) } }),
    el('span', { className: 'planning-nav__label', text: libelleIntervalle(semaine.lundi) }),
    el('button', { type: 'button', className: 'pl-chip planning-nav__pill', text: 'Suiv. ›', attrs: { 'aria-label': 'Semaine suivante' }, on: { click: () => changerSemaine(1) } }),
  ]);

  const contenu = el('div', { className: 'planning-days' });
  for (const jour of semaine.days) {
    contenu.append(el('div', { className: 'pl-section' }, [
      el('span', { className: 'planning-day-legend', text: legendeJour(jour.date) }),
    ]));
    const passe = estPassee(jour.date);
    if (passe && jour.affectations.length === 0) {
      // Recette M4d : journée passée sans affectation — « Aucune tournée »
      // sous la légende, pas de groupe ni d'action.
      contenu.append(el('p', { className: 'planning-day-empty', text: 'Aucune tournée' }));
      continue;
    }
    const groupe = el('div', { className: 'pl-group planning-group' });
    for (const affectation of jour.affectations) groupe.append(ligneAffectation({ ...affectation, date: jour.date }));
    // M4c : les journées passées sont en lecture seule — pas de « + Affecter ».
    if (!passe) groupe.append(ligneAffecter(jour.date));
    contenu.append(groupe);
  }

  return el('div', { className: 'sheet-scroll pl-scroll' }, [nav, contenu]);
}

export function renderPlanning(root, state) {
  clear(root);
  const retour = () => setState({ screen: SCREENS.HOME, fitToken: state.fitToken + 1 });

  // Capsule « ‹ Ma tournée » au-dessus de l'en-tête.
  const capsule = el('button', {
    type: 'button',
    className: 'planning-back',
    attrs: { 'aria-label': 'Retour à Ma tournée' },
    on: { click: retour },
  }, [icon('chevronLeft', 15, { stroke: 2.4 }), el('span', { text: 'Ma tournée' })]);

  // Carte « dépôt seul » : le dépôt de l'entreprise (ou celui du téléphone).
  // Le libellé d'entreprise peut déjà commencer par « Dépôt » : pas de doublon.
  const depotEntreprise = getEntreprise()?.reglages;
  const depotLabel = typeof depotEntreprise?.depotLabel === 'string' && depotEntreprise.depotLabel !== ''
    ? depotEntreprise.depotLabel
    : (getState().depot?.label ?? null);
  const libelleDepot = depotLabel === null || depotLabel === ''
    ? 'Aucun dépôt défini'
    : (/^dépôt\b/i.test(depotLabel) ? depotLabel : `Dépôt ${depotLabel}`);
  const carteDepot = el('div', { className: 'pl-group planning-depot' }, [
    el('span', { className: 'planning-depot__label', text: libelleDepot }),
  ]);

  // Décision Hamdi : pas de bouton fermer ✕ — la seule sortie est la capsule « ‹ Ma tournée ».
  const header = sheetHeader({
    title: 'Planning',
    subtitle: state.planningWeek?.lundi ? sousTitreSemaine(state.planningWeek.lundi) : '',
  });

  const corps = corpsPlanning(state);
  const pied = el('div', { className: 'planning-foot' }, [
    primaryButton('Copier la semaine précédente', {
      disabled: Boolean(state.planningCopyLoading) || !state.planningWeek,
      onClick: () => void copierSemainePrecedente(),
      className: 'pl-btn--secondary planning-foot__copy',
    }),
  ]);

  const sheet = el('section', {
    className: 'sheet planning-sheet pl-sheet',
    attrs: { 'aria-label': 'Planning de la semaine' },
  }, [header, corps, pied, el('div', { className: 'pl-safe' })]);

  // La capsule et la carte dépôt restent visibles au-dessus du défilement.
  sheet.insertBefore(el('div', { className: 'planning-fixed' }, [capsule, carteDepot]), corps);

  initSheet(sheet, { header, scroller: corps });
  root.append(sheet);
}
