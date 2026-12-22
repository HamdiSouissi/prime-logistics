// V1.3 Design LG — écran « Planning » fidèle à docs/maquettes/mobile-dispatcher/Planning.html.

import { SCREENS, getState, setState } from '../state.js';
import { getConfigLivraison } from '../auth.js';
import { clear, el, icon } from '../ui/dom.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import {
  couleurTournee,
  heureFinEstimee,
  initialesNom,
  nomCourt,
  prenomDe,
} from '../bureau-format.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { estMouvementReduit } from '../lg-animations.js';
import {
  chargerPlanning,
  changerSemaine,
  copierSemainePrecedente,
  dateSemaineAffichee,
  ouvrirAffectation,
  ouvrirConfirmationSuppressionPlanning,
  viderCachePlanning,
} from '../planning-actions.js';
import { ouvrirRenommageTourneeLibre, ouvrirTourneeLibre } from './tournee-libre.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { ileBureauActive, menuIle } from '../ui/ile-bureau.js';
import { ouvrirPanneau } from '../ui/lg-panel.js';
import { ouvrirDeplacementPoints } from '../ui/deplacer-points.js';
import { ouvrirLettreVoiture } from '../lettre-voiture.js';

const JOURS_BANDE = ['LUN.', 'MAR.', 'MER.', 'JEU.', 'VEN.', 'SAM.', 'DIM.'];
const JOURS_SINGULIER = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const JOURS_PLURIEL = ['dimanches', 'lundis', 'mardis', 'mercredis', 'jeudis', 'vendredis', 'samedis'];
const SVG_NS = 'http://www.w3.org/2000/svg';
const joursExcluesOuverts = new Set();

function jourSingulier(dateIso) {
  const d = new Date(`${dateIso}T12:00:00`);
  return JOURS_SINGULIER[d.getDay()] ?? '';
}

function jourPluriel(dateIso) {
  const d = new Date(`${dateIso}T12:00:00`);
  return JOURS_PLURIEL[d.getDay()] ?? '';
}

function aujourdHuiIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function estPassee(dateIso) {
  return dateIso < aujourdHuiIso();
}

/** Numéro de semaine ISO pour la barre de titre. */
function numeroSemaine(lundiIso) {
  const date = new Date(`${lundiIso}T12:00:00`);
  const jour = date.getDay() || 7;
  date.setDate(date.getDate() + 4 - jour);
  const debut = new Date(date.getFullYear(), 0, 1);
  return Math.ceil(((date - debut) / 86400000 + 1) / 7);
}

/** « VENDREDI 4 DÉCEMBRE » pour la légende de section. */
function legendeJourMajuscules(dateIso) {
  const date = new Date(`${dateIso}T12:00:00`);
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
    .format(date)
    .toLocaleUpperCase('fr-FR');
}

function creerIconeMenuTroisPoints() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', '#6E6E73');
  svg.setAttribute('aria-hidden', 'true');
  for (const cx of [5, 12, 19]) {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', String(cx));
    c.setAttribute('cy', '12');
    c.setAttribute('r', '1.8');
    svg.append(c);
  }
  return svg;
}

function creerIconeActionMenu(type) {
  if (type === 'rename') return icon('lines', 17);
  if (type === 'person-plus') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM20 8v6M23 11h-6');
    svg.append(path);
    return svg;
  }
  if (type === 'minus-circle') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '9');
    const line = document.createElementNS(SVG_NS, 'path');
    line.setAttribute('d', 'M8.5 12h7');
    svg.append(circle, line);
    return svg;
  }
  if (type === 'repeat') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const p1 = document.createElementNS(SVG_NS, 'path');
    p1.setAttribute('d', 'M17 2l4 4-4 4');
    const p2 = document.createElementNS(SVG_NS, 'path');
    p2.setAttribute('d', 'M3 11V9a4 4 0 0 1 4-4h14');
    const p3 = document.createElementNS(SVG_NS, 'path');
    p3.setAttribute('d', 'M7 22l-4-4 4-4');
    const p4 = document.createElementNS(SVG_NS, 'path');
    p4.setAttribute('d', 'M21 13v2a4 4 0 0 1-4 4H3');
    svg.append(p1, p2, p3, p4);
    return svg;
  }
  if (type === 'points') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01');
    svg.append(path);
    return svg;
  }
  if (type === 'trash') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6');
    svg.append(path);
    return svg;
  }
  return icon('pencil', 17);
}

function ariaLabelJour(dateIso) {
  const date = new Date(`${dateIso}T12:00:00`);
  const texte = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

function formaterJourDateCourt(dateIso) {
  const dt = new Date(`${dateIso}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateIso;
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(dt);
}

/**
 * Indexe les problèmes retournés par `planning.problemes` (une seule source de vérité).
 */
function indexerProblemes(planningProblemes) {
  const liste = Array.isArray(planningProblemes?.problemes) ? planningProblemes.problemes : [];
  const chevauchementParAffId = new Map();
  const problemesParAffId = new Map();
  const problemesParDate = new Map();

  for (const p of liste) {
    const date = String(p?.date || '');
    if (date !== '') {
      problemesParDate.set(date, (problemesParDate.get(date) ?? 0) + 1);
    }
    const affs = Array.isArray(p?.affectations) ? p.affectations : [];
    for (const aff of affs) {
      const id = String(aff?.id ?? '');
      if (id === '') continue;
      if (p.type === 'chevauchement') {
        const autre = affs.find((a) => String(a?.id ?? '') !== id) ?? null;
        if (!chevauchementParAffId.has(id)) {
          chevauchementParAffId.set(id, { probleme: p, autre });
        }
        problemesParAffId.set(id, p);
      } else if (!problemesParAffId.has(id)) {
        problemesParAffId.set(id, p);
      }
    }
  }

  return {
    liste,
    total: Number(planningProblemes?.total ?? liste.length ?? 0),
    chevauchementParAffId,
    problemesParAffId,
    problemesParDate,
  };
}

/**
 * Pour un jour donné, repère les autres tournées actives du même chauffeur
 * (affichage gris discret « Aussi … » quand il n'y a pas de chevauchement).
 */
function autresTourneesMemeJour(affectations) {
  const parChauffeur = new Map();
  for (const aff of affectations) {
    if (aff?.statut && aff.statut !== 'prevue' && aff.statut !== 'en_cours') continue;
    const cid = String(aff?.chauffeur_id ?? '');
    if (cid === '') continue;
    const liste = parChauffeur.get(cid) ?? [];
    liste.push(aff);
    parChauffeur.set(cid, liste);
  }
  const parId = new Map();
  for (const liste of parChauffeur.values()) {
    if (liste.length < 2) continue;
    for (const aff of liste) {
      const autre = liste.find((a) => String(a.id) !== String(aff.id));
      if (!autre) continue;
      const dep = autre.depart_prevu ? String(autre.depart_prevu).slice(0, 5) : '05:00';
      const fin = autre.fin_estimee || heureFinEstimee(dep, Number(autre.duree_estimee_s) || 0);
      const plage = fin !== '' ? `${dep} → ${fin}` : dep;
      parId.set(String(aff.id), {
        nom: String(autre.tourtype_nom || ''),
        plage,
      });
    }
  }
  return parId;
}

function jourSelection(semaine) {
  const courant = getState().planningDay;
  if (courant && semaine.days.some((j) => j.date === courant)) return courant;
  const today = aujourdHuiIso();
  return semaine.days.find((j) => j.date === today)?.date ?? semaine.days[0].date;
}

function svgTriangleProbleme(taille = 14, couleur = '#FF9F0A') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M12 3.2 2.4 20h19.2L12 3.2Z');
  path.setAttribute('fill', couleur);
  const bar = document.createElementNS(SVG_NS, 'rect');
  bar.setAttribute('x', '11.1');
  bar.setAttribute('y', '9.5');
  bar.setAttribute('width', '1.8');
  bar.setAttribute('height', '5.5');
  bar.setAttribute('rx', '0.9');
  bar.setAttribute('fill', '#FFFFFF');
  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', '12');
  dot.setAttribute('cy', '17.3');
  dot.setAttribute('r', '1');
  dot.setAttribute('fill', '#FFFFFF');
  svg.append(path, bar, dot);
  return svg;
}

function chevronSvg(d, couleur = '#0A0A0A') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('stroke', couleur);
  path.setAttribute('stroke-width', '2.6');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke-linecap', 'round');
  svg.append(path);
  return svg;
}

function navigationSemaine(semaine) {
  const num = numeroSemaine(semaine ? semaine.lundi : dateSemaineAffichee());
  return el('div', { className: 'pl-weeknav' }, [
    el('button', {
      type: 'button',
      className: 'pill pg pl-weeknav__btn',
      attrs: { 'aria-label': 'Semaine précédente' },
      on: { click: () => changerSemaine(-1) },
    }, [chevronSvg('M15 5l-7 7 7 7')]),
    el('span', { className: 'num pl-weeknav__lbl', text: `Semaine ${num}` }),
    el('button', {
      type: 'button',
      className: 'pill pg pl-weeknav__btn',
      attrs: { 'aria-label': 'Semaine suivante' },
      on: { click: () => changerSemaine(1) },
    }, [chevronSvg('M9 5l7 7-7 7')]),
  ]);
}

function bandeDesJours(semaine, problemesParDate, problemesParAffId) {
  const choisi = jourSelection(semaine);
  const today = aujourdHuiIso();
  const bande = el('div', { className: 'gc planning-days', attrs: { role: 'tablist', 'aria-label': 'Jours de la semaine' } });

  for (const [index, jour] of semaine.days.entries()) {
    const date = new Date(`${jour.date}T12:00:00`);
    const estAujourdhui = jour.date === today;
    const estChoisi = jour.date === choisi;
    const nbConflits = problemesParDate.get(jour.date) ?? 0;

    const dots = el('span', { className: 'day-dots', attrs: { 'aria-hidden': 'true' } });
    if (jour.affectations.length > 0) {
      for (const aff of jour.affectations) {
        const estEnConflit = problemesParAffId.has(String(aff.id));
        dots.append(el('i', { className: `day-dot${estEnConflit ? ' day-dot--conflict' : ''}` }));
      }
    }

    const attrs = {
      role: 'tab',
      'aria-selected': String(estChoisi),
      'aria-label': ariaLabelJour(jour.date),
    };
    if (estChoisi) attrs['aria-current'] = 'date';

    bande.append(el('button', {
      type: 'button',
      className: `day${estAujourdhui ? ' is-today' : ''}${estChoisi ? ' is-chosen' : ''}`,
      dataset: {
        date: jour.date,
        conflit: nbConflits > 0 ? '1' : '0',
      },
      attrs,
      on: { click: () => setState({ planningDay: jour.date }) },
    }, [
      el('span', { className: 'day-name', text: JOURS_BANDE[index] }),
      el('span', { className: 'num day-num', text: String(date.getDate()) }),
      dots,
    ]));
  }
  return bande;
}

/** Construit la liste ordonnée des tournées types du jour (affectées ou sans chauffeur non exclues). */
function lignesTourneesDuJour(affectations, statsListe, excluesParType = new Map()) {
  const statsTries = [...(Array.isArray(statsListe) ? statsListe : [])]
    .sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr', { numeric: true }));

  const parType = new Map();
  for (const aff of affectations) {
    const tid = String(aff.tourtype_id);
    const arr = parType.get(tid) ?? [];
    arr.push(aff);
    parType.set(tid, arr);
  }

  const lignes = [];
  const typesVus = new Set();

  for (const tt of statsTries) {
    const tid = String(tt.id);
    typesVus.add(tid);
    const affs = parType.get(tid) ?? [];
    if (affs.length > 0) {
      for (const aff of affs) lignes.push({ tourtype: tt, affectation: aff });
    } else if (!excluesParType.has(tid)) {
      lignes.push({ tourtype: tt, affectation: null });
    }
  }

  for (const aff of affectations) {
    const tid = String(aff.tourtype_id);
    if (!typesVus.has(tid)) {
      lignes.push({
        tourtype: {
          id: tid,
          nom: aff.tourtype_nom,
          ponctuelle: Boolean(aff.ponctuelle),
          points_actifs: 0,
          duree_estimee_s: 0,
        },
        affectation: aff,
      });
    }
  }

  return lignes;
}

function ligneAffectation({ tourtype, affectation, chevauchement, autreMemeJour, probleme, dateIso, passee, nomsTries }) {
  const couleur = couleurTournee(tourtype.nom, nomsTries);
  const nbPoints = Number(tourtype.points_actifs) || 0;
  const dureeS = Number(tourtype.duree_estimee_s) || 0;
  const prefixPoints = nbPoints > 0 ? `${nbPoints} point${nbPoints > 1 ? 's' : ''} · ` : '';

  if (!affectation) {
    const sous = `${prefixPoints}sans chauffeur`;
    const btnAffecter = !passee
      ? el('button', {
        type: 'button',
        className: 'pill pk planning-row__assign',
        text: 'Affecter',
        on: {
          click: (event) => {
            event.stopPropagation();
            void ouvrirAffectation(dateIso, null, tourtype.id);
          },
        },
      })
      : null;

    let ligneEl = null;
    const btnPlus = !passee
      ? el('button', {
        type: 'button',
        className: 'planning-row__more',
        attrs: { 'aria-label': `Actions pour ${tourtype.nom}` },
        on: {
          click: (event) => {
            event.stopPropagation();
            ouvrirActionsSansChauffeur(tourtype, dateIso, ligneEl);
          },
        },
      }, [creerIconeMenuTroisPoints()])
      : null;

    ligneEl = el('div', {
      className: `row planning-row--empty planning-row--link${passee ? ' is-past' : ''}`,
    }, [
      el('i', { className: 'dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
      el('div', { className: 'planning-row__body' }, [
        boutonOuvrirTournee(tourtype),
        el('div', { className: 'sub', text: sous }),
      ]),
      btnAffecter,
      btnPlus,
    ].filter(Boolean));
    return ligneEl;
  }

  const depart = affectation.depart_prevu ? String(affectation.depart_prevu).slice(0, 5) : '—';
  const fin = heureFinEstimee(depart, dureeS);
  const resume = fin !== '' ? `${prefixPoints}${depart} → ${fin}` : `${prefixPoints}${depart}`;
  const driverCourt = nomCourt(affectation.chauffeur_nom);

  const badgeModifie = affectation.ordre_modifie_par_chauffeur
    ? el('span', { className: 'planning-row__badge', text: 'Ordre modifié par le chauffeur' })
    : null;

  let mention = null;
  if (chevauchement) {
    const autre = chevauchement.autre;
    const texteChevauche = autre
      ? `Chevauche ${autre.nom} · ${autre.debut} → ${autre.fin}`
      : String(chevauchement.probleme?.message || 'Chevauchement d’horaires');
    mention = el('div', { className: 'ell num planning-row__overlap', text: texteChevauche });
  } else if (autreMemeJour) {
    mention = el('div', {
      className: 'sub num ell planning-row__also',
      text: `Aussi ${autreMemeJour.nom} · ${autreMemeJour.plage}`,
    });
  }

  const contenu = [
    el('i', { className: 'dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
    el('div', { className: 'planning-row__body' }, [
      el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, [
        boutonOuvrirTournee(tourtype, affectation, dateIso, passee),
        tagPreparation(affectation),
      ].filter(Boolean)),
      el('div', { className: 'sub num ell', text: resume }),
      mention,
      badgeModifie,
    ].filter(Boolean)),
  ];
  const avatar = [
    el('span', {
      className: `av${chevauchement ? ' av--conflict' : ''}`,
      attrs: { 'aria-hidden': 'true' },
      text: initialesNom(affectation.chauffeur_nom),
    }),
    el('span', { className: 'planning-row__driver', text: driverCourt }),
  ];
  // Le chauffeur reste modifiable : son nom ouvre l'affectation (le reste de la ligne ouvre la tournée).
  if (passee) contenu.push(el('span', { className: 'planning-row__who' }, avatar));
  else {
    contenu.push(el('button', {
      type: 'button',
      className: 'planning-row__who',
      attrs: { 'aria-label': `Changer l’affectation de ${tourtype.nom} (${driverCourt || 'chauffeur'})` },
      on: { click: (event) => { event.stopPropagation(); void ouvrirAffectation(dateIso, affectation); } },
    }, avatar));
  }

  const badgeProbleme = probleme
    ? el('span', {
      className: 'planning-row__prob-ic',
      attrs: { title: String(probleme.message || 'Problème à régler'), 'aria-label': String(probleme.message || 'Problème à régler') },
    }, [svgTriangleProbleme(14)])
    : null;

  const boutonMenu = !passee && ['prevue', 'en_cours'].includes(affectation.statut)
    ? el('button', {
      type: 'button',
      className: 'planning-row__more',
      attrs: { 'aria-label': `Actions pour ${tourtype.nom}` },
      on: {
        click: (event) => {
          event.stopPropagation();
          ouvrirActionsAffectationPlanning(tourtype, affectation, dateIso, dureeS);
        },
      },
    }, [creerIconeMenuTroisPoints()])
    : null;

  const classes = `row planning-row--link${chevauchement ? ' planning-row--conflict' : ''}${passee ? ' is-past' : ''}`;
  return el('div', { className: classes }, [...contenu, badgeProbleme, boutonMenu].filter(Boolean));
}

/** V1.6 (M1) — Liste les points réels du jour d'une affectation avec sélection multiple pour déplacer. */
function ouvrirPointsAffectationPlanning(tourtype, affectation, dateIso, estLibre) {
  const points = Array.isArray(affectation?.points) ? affectation.points : [];
  const selection = new Set();
  let panneauApi = null;

  const majBouton = () => {
    if (!panneauApi) return;
    const n = selection.size;
    panneauApi.majAction({
      desactive: n === 0,
      libelle: n > 0 ? `Déplacer (${n})` : 'Déplacer',
    });
  };

  ouvrirPanneau({
    titre: tourtype.nom,
    sousTitre: `${prenomDe(affectation?.chauffeur_nom) || 'Chauffeur'} · ${formaterJourDateCourt(dateIso)} · ${points.length} point${points.length > 1 ? 's' : ''}`,
    largeur: 460,
    action: {
      libelle: 'Déplacer',
      desactive: true,
      onClick: () => {
        const choisis = points.filter((p) => selection.has(String(p.id))).map((p) => ({ id: p.id, nom: p.nom }));
        if (choisis.length === 0) return;
        panneauApi?.fermer();
        ouvrirDeplacementPoints({
          lieux: choisis,
          source: {
            affectation_id: affectation.id,
            nom: tourtype.nom,
            chauffeur_nom: affectation.chauffeur_nom ?? '',
            statut: affectation.statut ?? 'prevue',
            ponctuelle: estLibre,
          },
          date: dateIso,
          onFini: () => {
            viderCachePlanning();
            void chargerPlanning(true);
          },
        });
      },
    },
    construire: (corps, api) => {
      panneauApi = api;
      if (points.length === 0) {
        corps.append(el('p', { className: 'sub', text: 'Aucun point prévu pour cette tournée.' }));
      } else {
        const liste = el('div', { className: 'gc' }, points.map((p, idx) => {
          const cb = el('input', { attrs: { type: 'checkbox', 'aria-label': `Sélectionner ${p.nom}` } });
          cb.addEventListener('change', () => {
            if (cb.checked) selection.add(String(p.id));
            else selection.delete(String(p.id));
            majBouton();
          });
          return el('label', { className: 'row', style: { gap: '10px', cursor: 'pointer' } }, [
            cb,
            el('span', { className: 'n n--upcoming', text: String(idx + 1) }),
            el('span', { className: 'ell', style: { flex: '1' }, text: p.nom }),
          ]);
        }));
        corps.append(liste);
      }
      corps.append(el('button', {
        type: 'button',
        className: 'pill pg',
        style: { marginTop: '12px' },
        text: 'Ouvrir la tournée type',
        on: {
          click: async () => {
            panneauApi?.fermer();
            const { openTourTypeDetail } = await import('../tourtype-actions.js');
            setState({ tourTypeOrigine: 'planning' });
            await openTourTypeDetail(tourtype.id);
          },
        },
      }));
      majBouton();
    },
  });
}

/** Menu d'actions rapide (⋯) sur une affectation prévue du Planning (types et libres). */
function ouvrirActionsAffectationPlanning(tourtype, affectation, dateIso, dureeS = 0) {
  let alerte = null;
  const estLibre = Boolean(affectation?.ponctuelle || tourtype?.ponctuelle);
  const prenom = prenomDe(affectation?.chauffeur_nom) || 'Chauffeur';
  const depart = affectation?.depart_prevu ? String(affectation.depart_prevu).slice(0, 5) : '—';
  const fin = heureFinEstimee(depart, dureeS);
  const horaire = fin !== '' ? `${depart} → ${fin}` : depart;
  const sousTitre = `${prenom} · ${formaterJourDateCourt(dateIso)} · ${horaire}`;

  const creerLigne = (libelle, iconeType, onClick, danger = false) => el('button', {
    type: 'button',
    className: `row tl-planning-act${danger ? ' tl-planning-act--danger' : ''}`,
    on: { click: onClick },
  }, [
    el('span', { className: 'tl-planning-act__ic', attrs: { 'aria-hidden': 'true' } }, [creerIconeActionMenu(iconeType)]),
    el('span', { text: libelle }),
  ]);

  const actions = [
    {
      libelle: 'Modifier',
      type: 'pencil',
      danger: false,
      onClick: () => {
        void ouvrirAffectation(dateIso, affectation);
      },
    },
    estLibre
      ? {
        libelle: 'Renommer',
        type: 'rename',
        danger: false,
        onClick: () => {
          ouvrirRenommageTourneeLibre({
            nomInitial: tourtype.nom,
            onValider: async (nom) => {
              await apiRequest('tourneelibre.renommer', { tourtype_id: tourtype.id, nom });
              notifierBureau('Tournée renommée');
              viderCachePlanning();
              await chargerPlanning(true);
            },
          });
        },
      }
      : null,
    {
      libelle: 'Voir et déplacer les points',
      type: 'points',
      danger: false,
      onClick: () => {
        ouvrirPointsAffectationPlanning(tourtype, affectation, dateIso, estLibre);
      },
    },
    {
      libelle: 'Lettre de voiture',
      type: 'points',
      danger: false,
      onClick: () => {
        ouvrirLettreVoiture({ type: 'tournee', affectationId: affectation.id });
      },
    },
    {
      libelle: 'Supprimer du planning',
      type: 'trash',
      danger: true,
      onClick: () => {
        ouvrirConfirmationSuppressionPlanning(tourtype, affectation, dateIso);
      },
    },
  ].filter(Boolean);

  if (ileBureauActive()) {
    menuIle({
      icone: 'pencil',
      titre: tourtype.nom,
      sousTitre,
      actions: actions.map((a) => ({ libelle: a.libelle, danger: a.danger, icone: creerIconeActionMenu(a.type), onClick: a.onClick })),
    });
    return;
  }

  const lignes = actions.map((a) => creerLigne(a.libelle, a.type, () => { alerte?.fermer(true); a.onClick(); }, a.danger));

  const corps = el('div', {}, [
    el('p', { className: 'tl-planning-sub', text: sousTitre }),
    el('div', { className: 'gc tl-planning-actions' }, lignes),
  ]);

  alerte = ouvrirAlerte({
    icone: 'pencil',
    titre: tourtype.nom,
    corps,
    boutons: [{ libelle: 'Annuler', role: 'cancel' }],
  });
}

function animerSortieLignePlanning(rowEl) {
  if (!rowEl || !rowEl.isConnected || typeof rowEl.animate !== 'function') return Promise.resolve();
  if (estMouvementReduit()) {
    return new Promise((resolve) => {
      const anim = rowEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
      anim.addEventListener('finish', () => resolve(), { once: true });
      anim.addEventListener('cancel', () => resolve(), { once: true });
    });
  }
  const hauteur = rowEl.getBoundingClientRect().height;
  const style = window.getComputedStyle(rowEl);
  const padTop = style.paddingTop;
  const padBot = style.paddingBottom;
  rowEl.style.overflow = 'hidden';
  return new Promise((resolve) => {
    const anim = rowEl.animate(
      [
        { height: `${hauteur}px`, minHeight: `${hauteur}px`, opacity: 1, paddingTop: padTop, paddingBottom: padBot },
        { height: '0px', minHeight: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px' },
      ],
      { duration: 200, easing: 'ease-in', fill: 'forwards' },
    );
    anim.addEventListener('finish', () => resolve(), { once: true });
    anim.addEventListener('cancel', () => resolve(), { once: true });
  });
}

async function retablirTourneePlanning(tourtype, dateIso, repetition) {
  try {
    await apiRequest('planning.retablir', { tourtype_id: tourtype.id, date: dateIso, repetition });
    viderCachePlanning();
    await chargerPlanning(true, { silencieux: true });
    window.dispatchEvent(new Event('pl:compteurs-dirty'));
  } catch (error) {
    notifierBureau(formaterErreurApi(error), { ton: 'warning', duree: 4000 });
  }
}

async function exclureTourneePlanning(tourtype, dateIso, repetition, rowEl) {
  try {
    await apiRequest('planning.exclure', { tourtype_id: tourtype.id, date: dateIso, repetition });
    await animerSortieLignePlanning(rowEl);
    viderCachePlanning();
    await chargerPlanning(true, { silencieux: true });
    window.dispatchEvent(new Event('pl:compteurs-dirty'));
    const message = repetition === 'hebdo'
      ? `${tourtype.nom} retirée tous les ${jourPluriel(dateIso)}`
      : `${tourtype.nom} retirée du ${formaterJourDateCourt(dateIso)}`;
    notifierBureau(message, {
      duree: 5000,
      actionLabel: 'Annuler',
      onAction: () => void retablirTourneePlanning(tourtype, dateIso, repetition),
    });
  } catch (error) {
    notifierBureau(formaterErreurApi(error), { ton: 'warning', duree: 4000 });
  }
}

/** Menu d'actions rapide (⋯) sur une tournée non affectée du Planning. */
function ouvrirActionsSansChauffeur(tourtype, dateIso, rowEl) {
  let alerte = null;
  const pluriel = jourPluriel(dateIso);
  const singulier = jourSingulier(dateIso);
  const sousTitre = `Sans chauffeur · ${formaterJourDateCourt(dateIso)}`;

  const creerLigne = (libelle, iconeType, onClick, danger = false) => el('button', {
    type: 'button',
    className: `row tl-planning-act${danger ? ' tl-planning-act--danger' : ''}`,
    on: { click: onClick },
  }, [
    el('span', { className: 'tl-planning-act__ic', attrs: { 'aria-hidden': 'true' } }, [creerIconeActionMenu(iconeType)]),
    el('span', { text: libelle }),
  ]);

  const actions = [
    {
      libelle: 'Affecter',
      type: 'person-plus',
      danger: false,
      onClick: () => {
        void ouvrirAffectation(dateIso, null, tourtype.id);
      },
    },
    {
      libelle: 'Retirer de ce jour',
      type: 'minus-circle',
      danger: true,
      onClick: () => {
        void exclureTourneePlanning(tourtype, dateIso, 'jour', rowEl);
      },
    },
    {
      libelle: `Retirer tous les ${pluriel}`,
      type: 'repeat',
      danger: true,
      onClick: () => {
        ouvrirAlerte({
          icone: 'warning',
          variante: 'apple',
          actionsAlign: 'split',
          titre: `Retirer ${tourtype.nom} tous les ${pluriel} ?`,
          message: `Elle n'apparaîtra plus le ${singulier} sans chauffeur. Vous pourrez la remettre à tout moment.`,
          boutons: [
            { libelle: 'Annuler', role: 'cancel' },
            {
              libelle: 'Retirer',
              role: 'destructive-text',
              onClick: () => {
                void exclureTourneePlanning(tourtype, dateIso, 'hebdo', rowEl);
              },
            },
          ],
        });
      },
    },
  ];

  if (ileBureauActive()) {
    menuIle({
      icone: 'pencil',
      titre: tourtype.nom,
      sousTitre,
      actions: actions.map((a) => ({ libelle: a.libelle, danger: a.danger, icone: creerIconeActionMenu(a.type), onClick: a.onClick })),
    });
    return;
  }

  const lignes = actions.map((a) => creerLigne(a.libelle, a.type, () => { alerte?.fermer(true); a.onClick(); }, a.danger));

  const corps = el('div', {}, [
    el('p', { className: 'tl-planning-sub', text: sousTitre }),
    el('div', { className: 'gc tl-planning-actions' }, lignes),
  ]);

  alerte = ouvrirAlerte({
    icone: 'pencil',
    variante: 'apple',
    actionsAlign: 'stack',
    titre: tourtype.nom,
    corps,
    boutons: [{ libelle: 'Annuler', role: 'cancel' }],
  });
}

/** Nom de la tournée : ouvre sa fiche (toute la ligne est cliquable grâce à ::after). */
function tagPreparation(affectation) {
  if (!getConfigLivraison()?.activite) return null;
  const prep = affectation?.preparation;
  if (!prep || !Number.isFinite(Number(prep.total))) return null;
  const prepares = Number(prep.prepares || 0);
  const total = Number(prep.total || 0);
  if (total > 0 && prepares === total) {
    return el('span', { className: 'lv-tag t-g', text: 'Prête' });
  }
  if (prepares > 0) {
    return el('span', { className: 'lv-tag t-o', text: `En prépa · ${prepares}/${total}` });
  }
  return el('span', { className: 'lv-tag t-n', text: 'À préparer' });
}

function boutonOuvrirTournee(tourtype) {
  return el('button', {
    type: 'button',
    className: 'planning-row__title planning-row__open',
    attrs: { 'aria-label': `Ouvrir ${tourtype.nom}` },
    text: tourtype.nom,
    on: {
      click: async () => {
        const { openTourTypeDetail } = await import('../tourtype-actions.js');
        setState({ tourTypeOrigine: 'planning' });
        await openTourTypeDetail(tourtype.id);
      },
    },
  });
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

  if (!semaine && state.planningError) {
    const motif = typeof state.planningError === 'string'
      ? state.planningError
      : 'Erreur serveur, réessayez';
    return {
      corps: el('div', { className: 'win-body planning-scroll planning-error' }, [
        el('div', { className: 'notice notice--warning' }, [
          icon('warning', 16),
          el('span', { text: motif }),
        ]),
        el('button', {
          type: 'button',
          className: 'pill pg',
          text: 'Réessayer',
          on: { click: () => void chargerPlanning(true) },
        }),
      ]),
      aRegler: 0,
    };
  }

  if (!semaine) return { corps: squelettePlanning(), aRegler: 0 };

  const {
    total: nbProblemes,
    chevauchementParAffId,
    problemesParAffId,
    problemesParDate,
  } = indexerProblemes(state.planningProblemes);

  const jourChoisi = jourSelection(semaine);
  const jour = semaine.days.find((item) => item.date === jourChoisi) ?? semaine.days[0];
  const affectations = jour.affectations;
  const affecteesIds = new Set(affectations.map((a) => String(a.tourtype_id)));
  const excluesParType = new Map();
  for (const ex of (Array.isArray(jour.exclues) ? jour.exclues : [])) {
    const tid = String(ex?.tourtype_id ?? '');
    if (tid !== '' && !affecteesIds.has(tid)) {
      excluesParType.set(tid, ex?.repetition === 'hebdo' ? 'hebdo' : 'jour');
    }
  }
  const memeJourParAffId = autresTourneesMemeJour(affectations);
  const statsListe = Array.isArray(state.planningStats) ? state.planningStats : [];
  const nomsTries = statsListe.map((t) => t.nom);
  const lignes = lignesTourneesDuJour(affectations, statsListe, excluesParType);

  const nbTournees = statsListe.length > 0
    ? statsListe.filter((tt) => !excluesParType.has(String(tt.id))).length
    : affectations.length;
  const nbAffectees = affectations.filter((a) => a.chauffeur_nom).length;
  const nbSansChauffeur = lignes.filter((l) => l.affectation === null).length;
  const nbProblemesJour = problemesParDate.get(jour.date) ?? 0;
  const aRegler = nbSansChauffeur + nbProblemesJour;

  const stats = el('div', { className: 'gc planning-stats' }, [
    el('div', { className: 'planning-stat' }, [
      el('div', { className: 'planning-stat__lbl', text: 'Tournées' }),
      el('div', { className: 'num planning-stat__val', text: String(nbTournees) }),
    ]),
    el('div', { className: 'planning-stat' }, [
      el('div', { className: 'planning-stat__lbl', text: 'Affectées' }),
      el('div', { className: 'num planning-stat__val', text: String(nbAffectees) }),
    ]),
    el('div', { className: 'planning-stat' }, [
      el('div', { className: 'planning-stat__lbl', text: 'Sans chauffeur' }),
      el('div', { className: 'num planning-stat__val', text: String(nbSansChauffeur) }),
    ]),
  ]);

  let ligneProblemesJour = null;
  if (nbProblemesJour > 0) {
    const libelleProblemes = `${nbProblemesJour} problème${nbProblemesJour > 1 ? 's' : ''} à régler`;
    const chev = chevronSvg('M9 5l7 7-7 7', '#FF9500');
    chev.classList.add('planning-problemes-jour__chev');
    ligneProblemesJour = el('button', {
      className: 'gc planning-problemes-jour',
      attrs: {
        type: 'button',
        'aria-label': libelleProblemes,
      },
      on: { click: () => setState({ screen: SCREENS.PROBLEMES, problemesOrigine: SCREENS.PLANNING }) },
    }, [
      svgTriangleProbleme(14, '#FF9500'),
      el('span', { text: libelleProblemes }),
      chev,
    ]);
  }

  const passee = estPassee(jour.date);
  const liste = el('div', { className: 'gc planning-list' });
  if (lignes.length === 0) {
    liste.append(el('div', { className: 'planning-empty-note', text: 'Aucune tournée type enregistrée.' }));
  } else {
    for (const item of lignes) {
      const affId = item.affectation ? String(item.affectation.id) : null;
      const chevauchement = affId ? (chevauchementParAffId.get(affId) ?? null) : null;
      const autreMemeJour = affId && !chevauchement ? (memeJourParAffId.get(affId) ?? null) : null;
      liste.append(ligneAffectation({
        tourtype: item.tourtype,
        affectation: item.affectation,
        chevauchement,
        autreMemeJour,
        probleme: affId ? (problemesParAffId.get(affId) ?? null) : null,
        dateIso: jour.date,
        passee,
        nomsTries,
      }));
    }
  }

  const statsParId = new Map(statsListe.map((tt) => [String(tt.id), tt]));
  const excluesResolues = [...excluesParType.entries()]
    .map(([tid, repetition]) => ({ tourtype: statsParId.get(tid), repetition }))
    .filter((item) => Boolean(item.tourtype))
    .sort((a, b) => String(a.tourtype.nom).localeCompare(String(b.tourtype.nom), 'fr', { numeric: true }));

  if (excluesResolues.length === 0) {
    joursExcluesOuverts.delete(jour.date);
  }

  let blocExclues = null;
  if (excluesResolues.length > 0) {
    const n = excluesResolues.length;
    const ouvert = joursExcluesOuverts.has(jour.date);
    const barreExclues = el('div', { className: 'planning-exclues-bar' }, [
      document.createTextNode(`${n} tournée${n > 1 ? 's' : ''} retirée${n > 1 ? 's' : ''} de ce jour · `),
      el('button', {
        type: 'button',
        className: 'planning-exclues-toggle',
        text: ouvert ? 'Masquer' : 'Afficher',
        on: {
          click: () => {
            if (joursExcluesOuverts.has(jour.date)) joursExcluesOuverts.delete(jour.date);
            else joursExcluesOuverts.add(jour.date);
            setState({ planningDay: jour.date });
          },
        },
      }),
    ]);

    let listeExclues = null;
    if (ouvert) {
      const pluriel = jourPluriel(jour.date);
      listeExclues = el('div', { className: 'gc planning-list planning-exclues-list' });
      for (const { tourtype, repetition } of excluesResolues) {
        const couleur = couleurTournee(tourtype.nom, nomsTries);
        const nbPoints = Number(tourtype.points_actifs) || 0;
        const prefixPoints = nbPoints > 0 ? `${nbPoints} point${nbPoints > 1 ? 's' : ''} · ` : '';
        const sousTexte = repetition === 'hebdo'
          ? `Retirée tous les ${pluriel}`
          : `${prefixPoints}retirée de ce jour`;

        listeExclues.append(el('div', { className: 'row planning-row--excluded' }, [
          el('i', { className: 'dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
          el('div', { className: 'planning-row__body' }, [
            el('div', { className: 'planning-row__title', text: tourtype.nom }),
            el('div', { className: 'sub', text: sousTexte }),
          ]),
          el('button', {
            type: 'button',
            className: 'planning-exclues-restore',
            text: 'Remettre',
            on: {
              click: () => {
                if (repetition === 'hebdo') {
                  ouvrirAlerte({
                    icone: 'refresh',
                    variante: 'apple',
                    actionsAlign: 'split',
                    titre: `Remettre ${tourtype.nom} tous les ${pluriel} ?`,
                    boutons: [
                      { libelle: 'Annuler', role: 'cancel' },
                      {
                        libelle: 'Remettre',
                        role: 'system-bold',
                        onClick: () => {
                          void retablirTourneePlanning(tourtype, jour.date, 'hebdo');
                        },
                      },
                    ],
                  });
                } else {
                  void retablirTourneePlanning(tourtype, jour.date, 'jour');
                }
              },
            },
          }),
        ]));
      }
    }

    blocExclues = el('div', { className: 'planning-exclues-wrap' }, [barreExclues, listeExclues].filter(Boolean));
  }

  const barreRepartir = el('div', { className: 'planning-tools' }, [
    nbProblemes > 0
      ? el('button', {
        className: 'planning-problemes-btn',
        attrs: {
          type: 'button',
          'aria-label': `Régler les problèmes (${nbProblemes})`,
        },
        on: { click: () => setState({ screen: SCREENS.PROBLEMES, problemesOrigine: SCREENS.PLANNING }) },
      }, [
        svgTriangleProbleme(14),
        document.createTextNode(`Régler les problèmes (${nbProblemes})`),
      ])
      : null,
    el('button', {
      className: 'planning-repartir-btn',
      attrs: {
        type: 'button',
        'aria-label': 'Créer une tournée libre',
      },
      on: { click: () => ouvrirTourneeLibre({ date: jour.date }) },
    }, [
      el('span', { className: 'planning-repartir-btn__ic', attrs: { 'aria-hidden': 'true' }, text: '＋' }),
      el('span', { className: 'planning-repartir-btn__lbl', text: 'Tournée libre' }),
      el('span', { className: 'planning-repartir-btn__lbl-short', text: 'Libre' }),
    ]),
    el('button', {
      className: 'planning-repartir-btn',
      attrs: {
        type: 'button',
        'aria-label': 'Répartir automatiquement les points entre les chauffeurs',
      },
      on: { click: () => setState({ screen: SCREENS.REPARTITION }) },
    }, [
      el('span', { className: 'planning-repartir-btn__star', attrs: { 'aria-hidden': 'true' }, text: '✦' }),
      el('span', { className: 'planning-repartir-btn__lbl', text: 'Répartir automatiquement' }),
      el('span', { className: 'planning-repartir-btn__lbl-short', text: 'Auto' }),
    ]),
  ]);

  return {
    corps: el('div', { className: 'win-body planning-scroll' }, [
      barreRepartir,
      bandeDesJours(semaine, problemesParDate, problemesParAffId),
      stats,
      ligneProblemesJour,
      el('p', { className: 'cap', text: legendeJourMajuscules(jour.date) }),
      liste,
      blocExclues,
    ].filter(Boolean)),
    aRegler,
  };
}

let dernierPublier = null;

/** Déclenche la publication du planning en cours (même action que le bouton). */
export function publierPlanningActuel() {
  dernierPublier?.();
}

export function renderPlanning(root, state) {
  clear(root);
  if (!state.planningWeek && !state.planningLoading && !state.planningError) {
    void chargerPlanning(false);
  }

  const header = barreTitre({
    titre: 'Planning',
    droite: navigationSemaine(state.planningWeek),
  });

  const { corps, aRegler } = corpsPlanning(state);

  const publier = () => {
    if (!state.planningWeek) return;
    if (aRegler > 0) {
      const premier = root.querySelector('.planning-row--conflict, .planning-row--empty');
      premier?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      notifierBureau(`Réglez ${aRegler} point${aRegler > 1 ? 's' : ''} avant de publier`, { ton: 'danger' });
      return;
    }
    const num = numeroSemaine(state.planningWeek.lundi);
    notifierBureau(`Planning de la semaine ${num} publié · les chauffeurs voient leurs tournées`);
  };
  dernierPublier = publier;

  const pied = el('div', { className: 'planning-foot' }, [
    el('button', {
      type: 'button',
      className: 'pill pg planning-foot__btn',
      text: 'Dupliquer la semaine',
      attrs: { disabled: Boolean(state.planningCopyLoading) || !state.planningWeek },
      on: { click: () => void copierSemainePrecedente() },
    }),
    el('button', {
      type: 'button',
      className: 'pill pk planning-foot__btn',
      text: 'Publier le planning',
      attrs: { disabled: !state.planningWeek },
      on: { click: publier },
    }),
  ]);

  root.append(header, corps, pied);
}
