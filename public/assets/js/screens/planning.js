// V1.2 Design LG — écran « Planning · jour » de la fenêtre de bureau (admin,
// dispatcher). Barre de titre « Planning » + « ‹ Semaine 49 › », bande des jours
// Lun.–Sam., chiffres du jour, liste des affectations (conflits rosés),
// « Affecter » et « Dupliquer la semaine ». Données et actions : inchangées
// (planning-actions.js). Les affectations sont visibles par les chauffeurs dès
// l'enregistrement : aucun bouton « Publier le planning ».

import { getState, setState } from '../state.js';
import { apiRequest } from '../api.js';
import { clear, el, icon } from '../ui/dom.js';
import { sectionTitle } from '../ui/clarte.js';
import { createStats } from '../ui/stats.js';
import { barreTitre } from '../liquid-glass.js';
import {
  chargerPlanning, changerSemaine, ouvrirAffectation, copierSemainePrecedente, dateSemaineAffichee,
} from '../planning-actions.js';

const JOURS_BANDE = ['LUN.', 'MAR.', 'MER.', 'JEU.', 'VEN.', 'SAM.'];

// Couleurs fixes des tournées (spécification §1 : T1 → T5).
const COULEURS_TOURNEE = ['#D11F2B', '#0A84FF', '#248A3D', '#C77700', '#8E5CF5'];

/** Étiquette d'état : « Prévue », « En cours », « Terminée », « Non faite ». */
const BADGES = {
  prevue: { texte: 'Prévue', classe: 'planning-badge--prevue' },
  en_cours: { texte: 'En cours', classe: 'planning-badge--encours' },
  terminee: { texte: 'Terminée', classe: 'planning-badge--terminee' },
  non_faite: { texte: 'Non faite', classe: 'planning-badge--nonfaite' },
};

/** « Lundi 8 déc. » pour la liste du jour. */
function legendeJour(dateIso) {
  const date = new Date(`${dateIso}T12:00:00`);
  const aujourdhui = new Date();
  const memeJour = date.getFullYear() === aujourdhui.getFullYear()
    && date.getMonth() === aujourdhui.getMonth()
    && date.getDate() === aujourdhui.getDate();
  const texte = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' })
    .format(date)
    .replace(/^\w/, (lettre) => lettre.toUpperCase());
  return memeJour ? `Aujourd’hui · ${texte}` : texte;
}

/** Date AAAA-MM-JJ passée (avant aujourd'hui) ? */
function estPassee(dateIso) {
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return dateIso < iso;
}

/** « 49 » : numéro de la semaine affichée (semaine ISO). */
function numeroSemaine(lundiIso) {
  const date = new Date(`${lundiIso}T12:00:00`);
  const jour = date.getDay() || 7;
  date.setDate(date.getDate() + 4 - jour);
  const debut = new Date(date.getFullYear(), 0, 1);
  return Math.ceil(((date - debut) / 86400000 + 1) / 7);
}

/** « Karim B. » pour les bandeaux de conflit et les libellés. */
function nomCourt(nom) {
  const parties = String(nom ?? '').trim().split(/\s+/);
  if (parties.length < 2) return parties[0] ?? '';
  return `${parties[0]} ${parties[1].charAt(0).toUpperCase()}.`;
}

/** Pastille couleur : rang du chiffre « Tournée N », sinon gris. */
function couleurTournee(nom) {
  const numero = /(\d+)/.exec(String(nom ?? ''));
  const rang = numero ? Number(numero[1]) : 0;
  return COULEURS_TOURNEE[rang - 1] ?? '#8E8E93';
}

/** Nombre de pièces d'une chaîne d'initiales : « Karim Benali » → « KB ». */
function initiales(nom) {
  const parties = String(nom ?? '').trim().split(/\s+/).filter(Boolean);
  return (parties.slice(0, 2).map((partie) => partie.charAt(0).toUpperCase()).join('')) || '?';
}

/**
 * Affectations en conflit du jour : une même personne sur plusieurs tournées
 * le même jour (la première reste en place, les suivantes sont à régler).
 * Renvoie { parId: {id: {motif: '…'}}, total }.
 */
function conflitsDuJour(affectations) {
  const parChauffeur = new Map();
  for (const affectation of affectations) {
    const liste = parChauffeur.get(affectation.chauffeur_id) ?? [];
    liste.push(affectation);
    parChauffeur.set(affectation.chauffeur_id, liste);
  }
  const parId = {};
  for (const liste of parChauffeur.values()) {
    if (liste.length < 2) continue;
    const [premiere, ...autres] = liste;
    for (const autre of autres) {
      parId[autre.id] = { motif: `${nomCourt(autre.chauffeur_nom)} a déjà ${premiere.tourtype_nom}` };
    }
  }
  return { parId, total: Object.keys(parId).length };
}

/** Charge une fois le nombre de points de chaque tournée type (tourtypes.list). */
function chargerPointsParType() {
  if (getState().planningPoints) return;
  apiRequest('tourtypes.list', {}).then((data) => {
    const points = {};
    for (const tourtype of Array.isArray(data?.tourtypes) ? data.tourtypes : []) {
      points[String(tourtype.id)] = (tourtype.places ?? []).length;
    }
    setState({ planningPoints: points });
  }).catch(() => undefined);
}

/** Jour affiché : celui choisi, sinon aujourd'hui s'il est dans la semaine, sinon le lundi. */
function jourSelection(semaine) {
  const courant = getState().planningDay;
  const trouve = semaine.days.find((jour) => jour.date === courant);
  if (trouve) return trouve.date;
  const iso = new Date().toISOString().slice(0, 10);
  return semaine.days.find((jour) => jour.date === iso)?.date ?? semaine.days[0].date;
}

/** Navigation « ‹ Semaine 49 › » de la barre de titre (Planning.html l.42). */
function navigationSemaine(semaine) {
  const num = numeroSemaine(semaine ? semaine.lundi : dateSemaineAffichee());
  const svg = (d) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    node.setAttribute('width', '14');
    node.setAttribute('height', '14');
    node.setAttribute('viewBox', '0 0 24 24');
    node.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke', '#0A0A0A');
    path.setAttribute('stroke-width', '2.6');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke-linecap', 'round');
    node.append(path);
    return node;
  };
  return el('div', { className: 'pl-weeknav' }, [
    el('button', {
      type: 'button',
      className: 'pill pg pl-weeknav__btn',
      attrs: { 'aria-label': 'Semaine précédente' },
      on: { click: () => changerSemaine(-1) },
    }, [svg('M15 5l-7 7 7 7')]),
    el('span', { className: 'num pl-weeknav__lbl', text: `Semaine ${num}` }),
    el('button', {
      type: 'button',
      className: 'pill pg pl-weeknav__btn',
      attrs: { 'aria-label': 'Semaine suivante' },
      on: { click: () => changerSemaine(1) },
    }, [svg('M9 5l7 7-7 7')]),
  ]);
}

/** Bande des jours Lun.–Sam. : aujourd'hui en rouge, choisi en rond noir. */
function bandeDesJours(semaine, conflitsParJour) {
  const choisi = jourSelection(semaine);
  const bande = el('div', { className: 'lg-days', attrs: { role: 'tablist', 'aria-label': 'Jours de la semaine' } });
  for (const [index, jour] of semaine.days.slice(0, 6).entries()) {
    const date = new Date(`${jour.date}T12:00:00`);
    const aujourdhui = jour.date === new Date().toISOString().slice(0, 10);
    const selectionne = jour.date === choisi;
    const points = el('span', { className: 'lg-days__dots', attrs: { 'aria-hidden': 'true' } });
    for (let i = 0; i < Math.min(3, jour.affectations.length); i += 1) {
      points.append(el('span', { className: 'lg-days__dot' }));
    }
    if ((conflitsParJour[jour.date] ?? 0) > 0) {
      points.append(el('span', { className: 'lg-days__dot lg-days__dot--conflict' }));
    }
    bande.append(el('button', {
      type: 'button',
      className: `lg-days__day${aujourdhui ? ' is-today' : ''}${selectionne ? ' is-chosen' : ''}`,
      attrs: { role: 'tab', 'aria-selected': String(selectionne), 'aria-label': legendeJour(jour.date) },
      on: { click: () => setState({ planningDay: jour.date }) },
    }, [
      el('span', { className: 'lg-days__name', text: JOURS_BANDE[index] }),
      el('span', { className: 'lg-days__num', text: String(date.getDate()) }),
      points,
    ]));
  }
  return bande;
}

/** Une ligne d'affectation du jour : pastille, tournée, points, chauffeur. */
function ligneDuJour(affectation, conflit, points) {
  const badge = BADGES[affectation.statut] ?? BADGES.prevue;
  const depart = affectation.depart_prevu ?? '—';
  const detail = typeof points === 'number' && points > 0
    ? `${points} point${points > 1 ? 's' : ''} · ${depart}`
    : depart;
  const corps = [
    el('span', {
      className: 'lg-row__pill',
      style: { background: couleurTournee(affectation.tourtype_nom) },
      attrs: { 'aria-hidden': 'true' },
    }),
    el('span', { className: 'planning-row__copy' }, [
      el('span', { className: 'planning-row__title', text: affectation.tourtype_nom }),
      el('span', { className: 'lg-second', text: detail }),
      conflit
        ? el('span', { className: 'lg-row__conflict', text: conflit.motif })
        : el('span', { className: 'lg-row__driver' }, [
          el('span', { className: 'lg-avatar', attrs: { 'aria-hidden': 'true' }, text: initiales(affectation.chauffeur_nom) }),
          el('span', { text: affectation.chauffeur_nom }),
        ]),
    ]),
    el('span', { className: `planning-badge ${badge.classe}`, text: badge.texte }),
  ];
  const libelle = `${affectation.tourtype_nom}, ${affectation.chauffeur_nom}, départ ${depart}, ${badge.texte}`;
  if (estPassee(affectation.date)) {
    return el('div', {
      className: `planning-row lg-row planning-row--passe${conflit ? ' lg-row--probleme' : ''}`,
      attrs: { 'aria-label': libelle },
    }, corps);
  }
  return el('button', {
    type: 'button',
    className: `planning-row lg-row${conflit ? ' lg-row--probleme' : ''}`,
    attrs: { 'aria-label': libelle },
    on: { click: () => void ouvrirAffectation(affectation.date, affectation) },
  }, corps);
}

/** 5 lignes .row grisées pendant le chargement de planning.week (A6). */
function squelettePlanning() {
  const lignes = [];
  for (let i = 0; i < 5; i += 1) {
    lignes.push(el('div', { className: 'row lg-skel-row' }, [
      el('span', { className: 'lg-skel-dot' }),
      el('div', { className: 'lg-skel-lines' }, [
        el('span', { className: 'lg-skel-bar lg-skel-bar--title' }),
        el('span', { className: 'lg-skel-bar lg-skel-bar--sub' }),
      ]),
      el('span', { className: 'lg-skel-av' }),
    ]));
  }
  return el('div', { className: 'win-body planning-scroll' }, [
    el('div', { className: 'gc', attrs: { 'aria-label': 'Chargement du planning' } }, lignes),
  ]);
}

function corpsPlanning(state) {
  const semaine = state.planningWeek;

  if (state.planningError) {
    return el('div', { className: 'win-body planning-scroll' }, [
      el('div', { className: 'notice notice--warning' }, [
        icon('warning', 16),
        el('span', { text: 'Planning indisponible. Vérifiez votre connexion puis réessayez.' }),
      ]),
      el('button', {
        type: 'button',
        className: 'pill pg',
        text: 'Réessayer',
        on: { click: () => void chargerPlanning(true) },
      }),
    ]);
  }
  if (!semaine) return squelettePlanning();

  const conflitsParJour = {};
  for (const jour of semaine.days) {
    conflitsParJour[jour.date] = conflitsDuJour(jour.affectations).total;
  }

  const jourChoisi = jourSelection(semaine);
  const jour = semaine.days.find((item) => item.date === jourChoisi) ?? semaine.days[0];
  const affectations = jour.affectations;
  const conflits = conflitsDuJour(affectations);
  const affectees = affectations.filter((affectation) => affectation.chauffeur_nom).length;

  const chiffres = createStats([
    { label: 'Tournées', value: String(affectations.length) },
    { label: 'Affectées', value: String(affectees) },
    { label: 'À régler', value: String(conflits.total), tone: 'danger' },
  ]);

  const liste = el('div', { className: 'pl-group planning-group' });
  const points = state.planningPoints ?? {};
  for (const affectation of affectations) {
    liste.append(ligneDuJour(
      { ...affectation, date: jour.date },
      conflits.parId[affectation.id] ?? null,
      points[affectation.tourtype_id],
    ));
  }
  if (affectations.length === 0) {
    liste.append(el('p', { className: 'pl-set-note pl-set-note--center', text: 'Aucune tournée ce jour-là.' }));
  }
  // Les journées passées restent en lecture seule (choix M4c, conservé).
  if (!estPassee(jour.date)) {
    liste.append(el('button', {
      type: 'button',
      className: 'planning-row planning-row--add',
      text: 'Affecter',
      attrs: { 'aria-label': 'Affecter une tournée type ce jour-là' },
      on: { click: () => void ouvrirAffectation(jour.date) },
    }));
  }

  return el('div', { className: 'win-body planning-scroll' }, [
    bandeDesJours(semaine, conflitsParJour),
    chiffres,
    sectionTitle(legendeJour(jour.date), `${affectations.length} tournée${affectations.length > 1 ? 's' : ''}`),
    liste,
  ]);
}

export function renderPlanning(root, state) {
  clear(root);
  if (!state.planningWeek && !state.planningLoading && !state.planningError) {
    void chargerPlanning(false);
  }
  chargerPointsParType();

  const header = barreTitre({
    titre: 'Planning',
    droite: navigationSemaine(state.planningWeek),
  });

  const corps = corpsPlanning(state);
  const pied = el('div', { className: 'planning-foot' }, [
    el('button', {
      type: 'button',
      className: 'pill pg planning-foot__btn',
      text: 'Dupliquer la semaine',
      attrs: { disabled: Boolean(state.planningCopyLoading) || !state.planningWeek },
      on: { click: () => void copierSemainePrecedente() },
    }),
  ]);

  root.append(header, corps, pied);
}