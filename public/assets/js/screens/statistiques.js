// Page Statistiques (V1.5) — fenêtre Liquid Glass : barre latérale, barre d'outils, 6 sections.
// Maquette : docs/maquettes/statistiques/. Aucun chiffre en dur : tout vient de l'API stats.*,
// une donnée absente donne un état vide. Toute donnée externe passe par textContent (via el()).
import { accord } from '../ui/format.js';
import { el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { SCREENS, setState } from '../state.js';
import {
  anneauJournee, barres, courbePonctualite, dateCourte, duree, ecartMin, evolution,
  grilleRetards, miniCourbe, nombre, pct, pointNoir, svg,
} from './statistiques-graphiques.js';
import { etatModule, aEnseigne, titreUnite, uniteActivite } from '../activite-config.js';

const PERIODES = [['7j', '7 jours'], ['30j', '30 jours'], ['3m', '3 mois'], ['annee', 'Année']];
const SECTIONS = [
  { cle: 'vue', libelle: 'Vue d’ensemble', court: 'Résumé', icone: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { cle: 'tournees', libelle: 'Tournées', court: 'Tournées', icone: 'M5 19c0-8 14-6 14-14M5 19h.1M19 5h.1' },
  { cle: 'chauffeurs', libelle: 'Chauffeurs', court: 'Chauffeurs', icone: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-5 15-5 16 0' },
  { cle: 'magasins', libelle: 'Points', court: 'Points', icone: 'M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5' },
  { cle: 'produits', libelle: 'Produits & périmés', court: 'Produits & périmés', icone: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8' },
  { cle: 'recommandations', libelle: 'Recommandations', court: 'Recommandations', icone: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z' },
];
/** Sections proposées pour l'activité de l'entreprise. */
function sectionsUtiles() {
  return SECTIONS.filter((s) => s.cle !== 'produits' || etatModule('perimes') !== 'absent');
}
const ACTIONS_API = {
  tournees: 'stats.tournees', chauffeurs: 'stats.chauffeurs', magasins: 'stats.magasins',
  produits: 'stats.produits', recommandations: 'stats.recommandations', apercu: 'stats.apercu',
};
const ECRANS_RECO = { repartition: SCREENS.REPARTITION, points: SCREENS.POINTS, produits: SCREENS.PRODUITS, tournees: SCREENS.TOURTYPES };
const DUREE_CACHE_MS = 60 * 1000;
/** Une valeur est « en alerte » si elle est au moins 30 % plus mauvaise que la moyenne (3 lignes minimum). */
const FACTEUR_ALERTE = 1.3;
/** Une tournée dont la durée moyenne dépasse 8 h est mise en alerte. */
const JOURNEE_MAX_MIN = 480;
/** Historique minimal (jours) avant les recommandations ; même valeur que le serveur. */
const HISTORIQUE_MIN_JOURS = 28;

// État conservé hors du rendu : app.js rappelle renderStatistiques à chaque changement d'état.
const etat = {
  periode: '30j', section: 'vue', tournee: null, chauffeur: null,
  cache: new Map(), options: null, resume: null, export: null,
  chargeLe: 0, jeton: 0, menuOuvert: null, monte: false, ecouteurs: false,
};
let refs = null;

/* ------------------------------------------------------------------ Données */

function filtres() {
  const p = { periode: etat.periode };
  if (etat.tournee) p.tournee_id = etat.tournee;
  if (etat.chauffeur) p.chauffeur_id = etat.chauffeur;
  return p;
}

async function obtenir(cle, payload = filtres()) {
  const action = ACTIONS_API[cle];
  const clef = `${action}|${JSON.stringify(payload)}`;
  const hit = etat.cache.get(clef);
  if (hit && Date.now() - hit.at < DUREE_CACHE_MS) return hit.data;
  const reponse = await apiRequest(action, payload, { bypassCache: true });
  const data = reponse?.stats ?? null;
  etat.cache.set(clef, { at: Date.now(), data });
  return data;
}

/** Listes des filtres : tournées et chauffeurs ayant des données sur la période (sans filtre). */
async function chargerOptions() {
  const base = { periode: etat.periode };
  try {
    const [t, c] = await Promise.all([obtenir('tournees', base), obtenir('chauffeurs', base)]);
    etat.options = {
      tournees: (t?.tournees ?? []).map((x) => ({ id: x.id, nom: x.nom })),
      chauffeurs: (c?.chauffeurs ?? []).map((x) => ({ id: x.id, nom: x.nom })),
    };
  } catch {
    etat.options = { tournees: [], chauffeurs: [] };
  }
  majBarre();
  majCartePeriode();
}

/* ------------------------------------------------------------------ Briques */

function carte(titre, droite, enfants, classe = '') {
  return el('section', { className: `st-card ${classe}`.trim() }, [
    titre ? el('div', { className: 'st-card__tete' }, [
      el('h2', { className: 'st-card__titre', text: titre }),
      droite ? el('span', { className: 'st-card__note', text: droite }) : null,
    ]) : null,
    ...enfants,
  ]);
}

function vide(texte) {
  return el('p', { className: 'st-vide', text: texte });
}

/** Tableau : colonnes {titre, valeur(ligne), alerte?(ligne)} ; la première colonne est l'en-tête de ligne. */
function tableau(colonnes, lignes, texteVide) {
  if (lignes.length === 0) return vide(texteVide);
  const entete = el('tr', {}, colonnes.map((c) => el('th', { text: c.titre, attrs: { scope: 'col' } })));
  const corps = lignes.map((l) => el('tr', {}, colonnes.map((c, i) => {
    const texte = c.valeur(l);
    const cellule = el(i === 0 ? 'th' : 'td', {
      text: texte ?? '—',
      attrs: i === 0 ? { scope: 'row' } : { 'data-label': c.titre },
    });
    if (i > 0 && c.alerte?.(l)) cellule.classList.add('st-alerte');
    return cellule;
  })));
  return el('div', { className: 'st-tableau' }, [
    el('table', { className: 'st-t' }, [el('thead', {}, [entete]), el('tbody', {}, corps)]),
  ]);
}

/** Vrai si `valeur` est nettement pire que la moyenne des valeurs (3 valeurs minimum). */
function pireQueMoyenne(valeurs, valeur) {
  const v = valeurs.filter((x) => x !== null && x !== undefined);
  if (valeur === null || valeur === undefined || v.length < 3) return false;
  const moyenne = v.reduce((a, b) => a + b, 0) / v.length;
  return moyenne > 0 && valeur >= moyenne * FACTEUR_ALERTE;
}

function enregistrerExport(nom, entetes, lignes) {
  etat.export = { nom, entetes, lignes };
}

/* ------------------------------------------------------------------ Sections */

function sectionVue(apercu, recos) {
  const k = apercu.kpis;
  const definitions = [
    { cle: 'livraisons', titre: 'Livraisons', format: (v) => nombre(v) },
    { cle: 'a_l_heure', titre: 'À l’heure', format: (v) => pct(v) },
    { cle: 'ecart_fin', titre: 'Écart de fin', format: (v) => ecartMin(v), bureau: true },
    { cle: 'taux_echec', titre: 'Taux d’échec', format: (v) => pct(v, 1), mobile: 'Échecs' },
    { cle: 'perimes', titre: 'Périmés', format: (v) => pct(v, 1) },
    { cle: 'km_par_livraison', titre: 'Km / livraison', format: (v) => nombre(v, 1), bureau: true },
  ];
  const visibles = definitions.filter((d) => d.cle !== 'perimes' || etatModule('perimes') === 'ouvert');
  const grille = el('div', { className: 'st-kpis' }, visibles.map((d) => {
    const m = k[d.cle] ?? {};
    const ev = evolution(m);
    const delta = el('div', { className: 'st-kpi__delta', text: ev.texte });
    delta.style.setProperty('color', ev.couleur);
    return el('div', { className: `st-card st-kpi${d.bureau ? ' st-bureau' : ''}` }, [
      el('div', { className: 'st-kpi__titre' }, [
        el('span', { className: 'st-bureau-inline', text: d.titre }),
        el('span', { className: 'st-mobile-inline', text: d.mobile ?? d.titre }),
      ]),
      el('div', { className: 'st-kpi__ligne' }, [
        el('b', { className: 'st-kpi__val', text: m.valeur === null || m.valeur === undefined ? '—' : d.format(m.valeur) }),
        miniCourbe(m.serie, ev.couleur),
      ]),
      delta,
    ]);
  }));

  const courbe = courbePonctualite(apercu.ponctualite_jour);
  const cartePonctualite = carte('Ponctualité, jour par jour', `objectif ${apercu.ponctualite_jour.objectif} %`,
    [courbe ?? vide('Pas encore de ponctualité mesurée sur cette période.')], 'st-bureau st-carte-ponctualite');

  const anneau = anneauJournee(apercu.journee);
  const carteJournee = carte('Où passe la journée', apercu.journee.moyenne_min ? `moyenne ${duree(apercu.journee.moyenne_min)}` : '',
    anneau ?? [vide('Durées non disponibles sur cette période.')], 'st-carte-journee');

  const chaleur = grilleRetards(apercu.retards);
  const carteRetards = carte('Retards par jour et par heure', '', chaleur
    ? [chaleur, el('p', { className: 'st-note', text: pointNoir(apercu.retards) })]
    : [vide('Aucune arrivée mesurée sur cette période.')], 'st-carte-retards');

  const motifs = apercu.echecs_motifs;
  const carteEchecs = carte('Échecs par motif', motifs.total ? `${nombre(motifs.total)} au total` : '',
    motifs.motifs.length
      ? barres(motifs.motifs.map((m) => ({ libelle: m.motif, valeur: m.nombre, texte: nombre(m.nombre) })), '#C2312B')
      : [vide('Aucun échec sur cette période.')], 'st-carte-echecs');

  enregistrerExport('vue-ensemble', ['Indicateur', 'Valeur', 'Évolution'],
    definitions.map((d) => [d.titre, k[d.cle]?.valeur ?? '', k[d.cle]?.delta ?? '']));

  return el('div', { className: 'st-vue' }, [
    grille,
    el('div', { className: 'st-rangee st-rangee--2' }, [cartePonctualite, carteJournee]),
    el('div', { className: 'st-rangee st-rangee--3' }, [carteRetards, carteEchecs, carteReco(recos, true)]),
  ]);
}

function sectionTournees(d) {
  const t = d.tournees;
  const kms = t.map((x) => x.km);
  const km = t.filter((x) => x.km !== null);
  const charg = t.filter((x) => x.chargement_min !== null);
  enregistrerExport('tournees',
    ['Tournée', 'Passages', 'Points', 'Durée moy. (min)', 'Conduite (min)', 'Sur place (min)', 'Km', 'À l’heure (%)', 'Écart de fin (min)', 'Chargement (min)'],
    t.map((x) => [x.nom, x.passages, x.points, x.duree_min, x.conduite_min, x.sur_place_min, x.km, x.a_l_heure_pct, x.ecart_fin_min, x.chargement_min]));
  return el('div', { className: 'st-section' }, [
    tableau([
      { titre: 'Tournée', valeur: (x) => x.nom },
      { titre: 'Passages', valeur: (x) => nombre(x.passages) },
      { titre: 'Points', valeur: (x) => nombre(x.points) },
      { titre: 'Durée moy.', valeur: (x) => duree(x.duree_min), alerte: (x) => x.duree_min !== null && x.duree_min > JOURNEE_MAX_MIN },
      { titre: 'Conduite', valeur: (x) => duree(x.conduite_min) },
      { titre: 'Sur place', valeur: (x) => duree(x.sur_place_min) },
      { titre: 'Km', valeur: (x) => nombre(x.km), alerte: (x) => pireQueMoyenne(kms, x.km) },
      { titre: 'À l’heure', valeur: (x) => pct(x.a_l_heure_pct), alerte: (x) => x.a_l_heure_pct !== null && x.a_l_heure_pct < 90 },
      { titre: 'Écart de fin', valeur: (x) => ecartMin(x.ecart_fin_min), alerte: (x) => x.ecart_fin_min !== null && x.ecart_fin_min > 30 },
    ], t, 'Aucune tournée terminée sur cette période.'),
    el('div', { className: 'st-rangee st-rangee--2b' }, [
      carte('Km par tournée', 'moyenne', km.length
        ? barres(km.map((x) => ({ libelle: x.nom, valeur: x.km, texte: `${nombre(x.km)} km` })), '#1D1D1F')
        : [vide('Distances non disponibles.')]),
      carte('Chargement au dépôt', `prévu ${d.chargement_prevu_min} min`, charg.length
        ? barres(charg.map((x) => ({ libelle: x.nom, valeur: x.chargement_min, texte: `${nombre(x.chargement_min)} min` })), '#C77700')
        : [vide('Aucun chargement terminé sur cette période.')]),
    ]),
  ]);
}

function sectionChauffeurs(d) {
  const c = d.chauffeurs;
  const echecs = c.map((x) => x.echecs);
  const bl = c.map((x) => x.ecarts_bl);
  const sp = c.map((x) => x.sur_place_min);
  const rapides = c.filter((x) => x.livraisons_par_heure !== null).sort((a, b) => b.livraisons_par_heure - a.livraisons_par_heure);
  const completes = c.filter((x) => x.etapes_completes_pct !== null).sort((a, b) => b.etapes_completes_pct - a.etapes_completes_pct);
  // Les écarts BL n'existent que si le module produits est ouvert.
  const avecBl = etatModule('produits') === 'ouvert';
  const colonnesExport = [
    ['Chauffeur', 'nom'], ['Tournées', 'tournees'], ['Livraisons', 'livraisons'], ['À l’heure (%)', 'a_l_heure_pct'],
    ['Sur place (min)', 'sur_place_min'], ['Départ moyen', 'depart_moyen'], ['Km', 'km'], ['Échecs', 'echecs'],
    ['Écarts BL', 'ecarts_bl', avecBl], ['Livraisons par heure', 'livraisons_par_heure'], ['Étapes complètes (%)', 'etapes_completes_pct'],
  ].filter((col) => col[2] !== false);
  enregistrerExport('chauffeurs', colonnesExport.map((col) => col[0]), c.map((x) => colonnesExport.map((col) => x[col[1]])));
  return el('div', { className: 'st-section' }, [
    tableau([
      { titre: 'Chauffeur', valeur: (x) => x.nom },
      { titre: 'Tournées', valeur: (x) => nombre(x.tournees) },
      { titre: 'Livraisons', valeur: (x) => nombre(x.livraisons) },
      { titre: 'À l’heure', valeur: (x) => pct(x.a_l_heure_pct), alerte: (x) => x.a_l_heure_pct !== null && x.a_l_heure_pct < 90 },
      { titre: 'Sur place', valeur: (x) => duree(x.sur_place_min), alerte: (x) => pireQueMoyenne(sp, x.sur_place_min) },
      { titre: 'Départ moy.', valeur: (x) => x.depart_moyen },
      { titre: 'Km', valeur: (x) => nombre(x.km) },
      { titre: 'Échecs', valeur: (x) => nombre(x.echecs), alerte: (x) => pireQueMoyenne(echecs, x.echecs) },
      avecBl && { titre: 'Écarts BL', valeur: (x) => nombre(x.ecarts_bl), alerte: (x) => pireQueMoyenne(bl, x.ecarts_bl) },
    ].filter(Boolean), c, 'Aucun chauffeur n’a terminé de tournée sur cette période.'),
    el('div', { className: 'st-rangee st-rangee--2b' }, [
      carte('Livraisons par heure travaillée', '', rapides.length
        ? barres(rapides.map((x) => ({ libelle: x.nom, valeur: x.livraisons_par_heure, texte: nombre(x.livraisons_par_heure, 1) })), '#5856D6')
        : [vide('Durées de travail non disponibles.')]),
      carte('Étapes complètes', 'photos + signature', completes.length
        ? barres(completes.map((x) => ({ libelle: x.nom, valeur: x.etapes_completes_pct, texte: pct(x.etapes_completes_pct) })), '#248A3D')
        : [vide('Aucune livraison verrouillée sur cette période.')]),
    ]),
  ]);
}

function sectionMagasins(d) {
  const m = d.magasins;
  const sp = m.map((x) => x.sur_place_min);
  const ech = m.map((x) => x.echecs);
  const bl = m.map((x) => x.ecarts_bl);
  const parSurPlace = d.enseignes.filter((x) => x.sur_place_min !== null).sort((a, b) => b.sur_place_min - a.sur_place_min);
  const parPerimes = d.enseignes.filter((x) => x.perimes_pct !== null).sort((a, b) => b.perimes_pct - a.perimes_pct);
  // Colonnes propres à un métier ou à un module : absentes quand l'activité ne s'en sert pas.
  const avec = {
    enseigne: aEnseigne(),
    unites: uniteActivite().nature !== 'colis',
    perimes: etatModule('perimes') === 'ouvert',
    bl: etatModule('produits') === 'ouvert',
  };
  const colonnesExport = [
    ['Numéro', 'numero'], ['Point', 'nom'], ['Enseigne', 'enseigne', avec.enseigne], ['Passages', 'passages'],
    ['Sur place (min)', 'sur_place_min'], ['Arrivée moyenne', 'arrivee_moyenne'], [titreUnite(), 'cagettes', avec.unites],
    ['Périmés (%)', 'perimes_pct', avec.perimes], ['Écarts BL', 'ecarts_bl', avec.bl], ['Échecs', 'echecs'],
  ].filter((c) => c[2] !== false);
  enregistrerExport('magasins', colonnesExport.map((c) => c[0]), m.map((x) => colonnesExport.map((c) => x[c[1]])));
  return el('div', { className: 'st-section' }, [
    tableau([
      { titre: 'Point', valeur: (x) => [x.numero, x.nom].filter(Boolean).join(' ') },
      avec.enseigne && { titre: 'Enseigne', valeur: (x) => x.enseigne },
      { titre: 'Passages', valeur: (x) => nombre(x.passages) },
      { titre: 'Sur place', valeur: (x) => duree(x.sur_place_min), alerte: (x) => pireQueMoyenne(sp, x.sur_place_min) },
      { titre: 'Arrivée moy.', valeur: (x) => x.arrivee_moyenne },
      avec.unites && { titre: titreUnite(), valeur: (x) => nombre(x.cagettes, 1) },
      avec.perimes && { titre: 'Périmés', valeur: (x) => pct(x.perimes_pct, 1), alerte: (x) => x.perimes_pct !== null && x.perimes_pct >= 8 },
      avec.bl && { titre: 'Écarts BL', valeur: (x) => nombre(x.ecarts_bl), alerte: (x) => pireQueMoyenne(bl, x.ecarts_bl) },
      { titre: 'Échecs', valeur: (x) => nombre(x.echecs), alerte: (x) => x.echecs >= 3 && pireQueMoyenne(ech, x.echecs) },
    ].filter(Boolean), m, 'Aucun passage sur cette période.'),
    avec.enseigne && el('div', { className: 'st-rangee st-rangee--2b' }, [
      carte('Temps sur place par enseigne', '', parSurPlace.length
        ? barres(parSurPlace.map((x) => ({ libelle: x.enseigne, valeur: x.sur_place_min, texte: `${nombre(x.sur_place_min)} min` })), '#0E8F9C')
        : [vide('Aucune enseigne renseignée sur les points visités.')]),
      avec.perimes && carte('Périmés par enseigne', '', parPerimes.length
        ? barres(parPerimes.map((x) => ({ libelle: x.enseigne, valeur: x.perimes_pct, texte: pct(x.perimes_pct, 1) })), '#C2312B')
        : [vide('Pas de préparation ni de périmés enregistrés par enseigne.')]),
    ].filter(Boolean)),
  ].filter(Boolean));
}

function sectionProduits(d) {
  const p = d.produits;
  const bl = d.motifs_bl;
  const semaines = d.perimes_semaines;
  enregistrerExport('produits', ['Produit', 'Livrés (préparés)', 'Périmés', 'Taux (%)', 'Manquants', 'Refus magasin', 'Conseil'],
    p.map((x) => [x.nom, x.livres, x.perimes, x.taux_pct, x.manquants, x.refus, x.conseil]));
  return el('div', { className: 'st-section' }, [
    tableau([
      { titre: 'Produit', valeur: (x) => x.nom },
      { titre: 'Livrés', valeur: (x) => nombre(x.livres) },
      { titre: 'Périmés', valeur: (x) => nombre(x.perimes) },
      { titre: 'Taux', valeur: (x) => pct(x.taux_pct, 1), alerte: (x) => x.taux_pct !== null && x.taux_pct >= 8 },
      { titre: 'Manquants', valeur: (x) => nombre(x.manquants), alerte: (x) => x.manquants >= 10 },
      { titre: 'Refus magasin', valeur: (x) => nombre(x.refus) },
      { titre: 'Conseil', valeur: (x) => x.conseil },
    ], p, 'Aucun produit périmé ni modifié sur cette période.'),
    p.length ? el('p', { className: 'st-note', text: 'Livrés = quantités préparées pour les tournées. Manquants et refus = lignes de BL modifiées pour ce motif.' }) : null,
    el('div', { className: 'st-rangee st-rangee--2b' }, [
      carte('Pourquoi les BL sont modifiés', bl.total ? accord(bl.total, 'ligne', 'lignes', nombre(bl.total)) : '', bl.motifs.length
        ? barres(bl.motifs.map((x) => ({ libelle: x.motif, valeur: x.nombre, texte: nombre(x.nombre) })), '#C77700')
        : [vide('Aucune ligne de BL modifiée sur cette période.')]),
      carte('Périmés retirés par semaine', '', semaines.length
        ? barres(semaines.map((x) => ({ libelle: `S${x.numero}`, valeur: x.perimes, texte: nombre(x.perimes) })), '#C2312B')
        : [vide('Aucun périmé retiré sur cette période.')]),
    ]),
  ]);
}

function sectionRecommandations(d) {
  enregistrerExport('recommandations', ['Recommandation', 'Constat', 'Gain estimé'],
    (d.recommandations ?? []).map((r) => [r.titre, r.constat, r.gain]));
  if (!d.assez_historique) {
    const reste = Math.max(1, HISTORIQUE_MIN_JOURS - (d.historique_jours ?? 0));
    return el('div', { className: 'st-section' }, [
      vide(`Les recommandations demandent 4 semaines d’historique. Il en reste environ ${reste} jour${reste > 1 ? 's' : ''}.`),
    ]);
  }
  const cartes = d.recommandations.map((r) => carteReco({ assez_historique: true, recommandations: [r] }, false));
  return el('div', { className: 'st-section' }, [
    cartes.length ? el('div', { className: 'st-recos' }, cartes) : vide('Rien à signaler : aucune recommandation sur cette période.'),
    el('p', { className: 'st-note', text: 'Rédigées par l’IA à partir de chiffres agrégés. 4 semaines d’historique minimum.' }),
  ]);
}

/** Carte de recommandation : « du jour » (sombre, Vue d'ensemble) ou standard (section). */
function carteReco(recos, duJour) {
  const r = recos?.recommandations?.[0];
  if (!r) {
    const texte = recos && recos.assez_historique === false
      ? 'Les recommandations demandent 4 semaines d’historique.'
      : 'Rien à signaler pour le moment.';
    return el('section', { className: `st-card ${duJour ? 'st-reco-jour' : ''}`.trim() }, [
      duJour ? el('div', { className: 'st-reco-jour__label', text: '✦ RECOMMANDATION DU JOUR' }) : null,
      el('p', { className: 'st-reco__texte', text: texte }),
    ]);
  }
  const ignorer = el('button', {
    className: 'st-btn st-btn--discret', text: 'Ignorer', attrs: { type: 'button' },
    on: {
      click: async () => {
        ignorer.disabled = true;
        try {
          await apiRequest('stats.reco.ignorer', { cle: r.cle }, { bypassCache: true });
          etat.cache.clear();
          dessiner({ silencieux: true });
        } catch {
          ignorer.disabled = false;
        }
      },
    },
  });
  const agir = el('button', {
    className: 'st-btn st-btn--action', text: r.action?.libelle ?? 'Voir', attrs: { type: 'button' },
    on: { click: () => { const ecran = ECRANS_RECO[r.action?.ecran]; if (ecran) setState({ screen: ecran }); } },
  });
  if (duJour) {
    return el('section', { className: 'st-card st-reco-jour' }, [
      el('div', { className: 'st-reco-jour__label', text: '✦ RECOMMANDATION DU JOUR' }),
      el('b', { className: 'st-reco-jour__titre', text: r.titre }),
      el('p', { className: 'st-reco__texte', text: [r.constat, r.gain].filter(Boolean).join(' ') }),
      el('div', { className: 'st-reco__actions' }, [agir, ignorer]),
    ]);
  }
  return el('section', { className: 'st-card st-reco' }, [
    el('b', { className: 'st-reco__titre', text: `✦ ${r.titre}` }),
    el('p', { className: 'st-reco__texte', text: r.constat }),
    r.gain ? el('div', { className: 'st-reco__gain', text: r.gain }) : null,
    el('div', { className: 'st-reco__actions' }, [agir, ignorer]),
  ]);
}

/* ------------------------------------------------------------------ Chargement de la section */

async function construireSection() {
  switch (etat.section) {
    case 'vue': {
      const [apercu, recos] = await Promise.all([obtenir('apercu'), obtenir('recommandations').catch(() => null)]);
      etat.resume = { du: apercu.du, au: apercu.au, tournees: apercu.tournees };
      return sectionVue(apercu, recos);
    }
    case 'tournees': return sectionTournees(await obtenir('tournees'));
    case 'chauffeurs': return sectionChauffeurs(await obtenir('chauffeurs'));
    case 'magasins': return sectionMagasins(await obtenir('magasins'));
    case 'produits': return sectionProduits(await obtenir('produits'));
    default: return sectionRecommandations(await obtenir('recommandations', { ...filtres(), ia: true }));
  }
}

async function dessiner({ silencieux = false } = {}) {
  if (!refs) return;
  const jeton = ++etat.jeton;
  etat.chargeLe = Date.now();
  refs.contenu.setAttribute('aria-busy', 'true');
  if (!silencieux) refs.contenu.replaceChildren(el('p', { className: 'st-vide', text: 'Chargement…' }));
  try {
    // Le résumé de la barre latérale vient de l'aperçu, quelle que soit la section affichée.
    const [noeud] = await Promise.all([
      construireSection(),
      etat.section === 'vue' ? null : obtenir('apercu').then((a) => { etat.resume = { du: a.du, au: a.au, tournees: a.tournees }; }).catch(() => null),
    ]);
    if (jeton !== etat.jeton || !refs) return;
    refs.contenu.replaceChildren(noeud);
  } catch {
    if (jeton !== etat.jeton || !refs) return;
    refs.contenu.replaceChildren(el('div', { className: 'st-erreur' }, [
      el('p', { text: 'Impossible de charger les statistiques.' }),
      el('button', {
        className: 'st-btn st-btn--action', text: 'Réessayer', attrs: { type: 'button' },
        on: { click: () => { etat.cache.clear(); dessiner(); } },
      }),
    ]));
  } finally {
    if (jeton === etat.jeton && refs) refs.contenu.removeAttribute('aria-busy');
  }
  if (jeton === etat.jeton) majCartePeriode();
}

/* ------------------------------------------------------------------ Coque : barre latérale, barre d'outils */

function icone(chemin) {
  return svg('svg', {
    'aria-hidden': 'true', width: 17, height: 17, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  }, [svg('path', { d: chemin })]);
}

function choisirSection(cle) {
  if (etat.section === cle) return;
  etat.section = cle;
  majNavigation();
  dessiner();
}

function majNavigation() {
  if (!refs) return;
  for (const b of refs.boutonsSection) {
    const actif = b.dataset.section === etat.section;
    b.classList.toggle('st-actif', actif);
    if (actif) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
}

function majCartePeriode() {
  if (!refs) return;
  const r = etat.resume;
  const nbChauffeurs = etat.chauffeur ? 1 : etat.options?.chauffeurs.length;
  refs.periodeDates.textContent = r ? `${dateCourte(r.du)} → ${dateCourte(r.au)}` : '—';
  const morceaux = [];
  if (r) morceaux.push(`${nombre(r.tournees)} tournée${r.tournees > 1 ? 's' : ''}`);
  if (nbChauffeurs !== undefined) morceaux.push(`${nombre(nbChauffeurs)} chauffeur${nbChauffeurs > 1 ? 's' : ''}`);
  refs.periodeNb.textContent = morceaux.join(' · ');
}

function fermerMenu() {
  if (etat.menuOuvert) {
    etat.menuOuvert.remove();
    etat.menuOuvert = null;
  }
}

/** Sélecteur déroulant : « Toutes les tournées ▾ ». */
function selecteur(libelleTout, options, valeur, onChoix) {
  const choisi = options.find((o) => o.id === valeur);
  const bouton = el('button', {
    className: 'st-filtre', text: `${choisi ? choisi.nom : libelleTout} ▾`,
    attrs: { type: 'button', 'aria-haspopup': 'listbox' },
  });
  const zone = el('div', { className: 'st-filtre-zone' }, [bouton]);
  bouton.addEventListener('click', (event) => {
    event.stopPropagation();
    const ouvert = etat.menuOuvert && etat.menuOuvert.parentNode === zone;
    fermerMenu();
    if (ouvert) return;
    const choix = [{ id: null, nom: libelleTout }, ...options];
    const menu = el('div', { className: 'st-menu', attrs: { role: 'listbox' } }, choix.map((o) => el('button', {
      className: `st-menu__item${o.id === valeur ? ' st-actif' : ''}`, text: o.nom,
      attrs: { type: 'button', role: 'option', 'aria-selected': String(o.id === valeur) },
      on: { click: () => { fermerMenu(); onChoix(o.id); } },
    })));
    zone.append(menu);
    etat.menuOuvert = menu;
  });
  return zone;
}

function changerFiltre() {
  majBarre();
  majCartePeriode();
  dessiner();
}

function majBarre() {
  if (!refs) return;
  const opt = etat.options ?? { tournees: [], chauffeurs: [] };
  fermerMenu();
  refs.filtres.replaceChildren(
    selecteur('Toutes les tournées', opt.tournees, etat.tournee, (id) => { etat.tournee = id; changerFiltre(); }),
    selecteur('Tous les chauffeurs', opt.chauffeurs, etat.chauffeur, (id) => { etat.chauffeur = id; changerFiltre(); }),
  );
  for (const b of refs.boutonsPeriode) {
    const actif = b.dataset.periode === etat.periode;
    b.classList.toggle('st-actif', actif);
    b.setAttribute('aria-selected', String(actif));
  }
}

/** Export CSV (séparateur « ; » et BOM : s'ouvre correctement dans Excel en français). */
function exporter() {
  const ex = etat.export;
  if (!ex) return;
  const cellule = (v) => {
    let t = '';
    if (typeof v === 'number') t = String(v).replace('.', ',');
    else if (v !== null && v !== undefined) {
      t = String(v);
      // Anti-injection de formule (même règle que ScheduleFileService::neutraliserFormule).
      if (/^\s*[=+\-@\t\r]/.test(t)) t = `'${t}`;
    }
    return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const csv = [ex.entetes, ...ex.lignes].map((l) => l.map(cellule).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  const lien = el('a', { attrs: { href: url, download: `statistiques-${ex.nom}-${etat.periode}.csv` } });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function construire(root) {
  etat.monte = true;
  const boutonsSection = sectionsUtiles().map((s) => el('button', {
    className: 'st-nav', dataset: { section: s.cle }, attrs: { type: 'button' },
    on: { click: () => choisirSection(s.cle) },
  }, [icone(s.icone), el('span', { text: s.libelle })]));
  const onglets = sectionsUtiles().map((s) => el('button', {
    className: 'st-nav st-pastille', dataset: { section: s.cle }, text: s.court, attrs: { type: 'button' },
    on: { click: () => choisirSection(s.cle) },
  }));
  const periodeDates = el('b', { className: 'st-periode-carte__dates', text: '—' });
  const periodeNb = el('span', { className: 'st-periode-carte__nb' });
  const boutonsPeriode = PERIODES.map(([cle, libelle]) => el('button', {
    className: 'st-periode__b', text: libelle, dataset: { periode: cle }, attrs: { type: 'button', role: 'tab' },
    on: {
      click: () => {
        if (etat.periode === cle) return;
        etat.periode = cle;
        etat.options = null;
        majBarre();
        chargerOptions();
        dessiner();
      },
    },
  }));
  const zoneFiltres = el('div', { className: 'st-filtres' });
  const contenu = el('div', { className: 'st-contenu', attrs: { 'aria-live': 'polite' } });

  const shell = el('div', { className: 'st-shell' }, [
    el('aside', { className: 'st-side' }, [
      el('h1', { className: 'st-side__titre', text: 'Statistiques' }),
      el('nav', { className: 'st-side__nav', attrs: { 'aria-label': 'Sections des statistiques' } }, boutonsSection),
      el('div', { className: 'st-periode-carte' }, [
        el('span', { className: 'st-periode-carte__lib', text: 'Période analysée' }), periodeDates, periodeNb,
      ]),
    ]),
    el('div', { className: 'st-main' }, [
      el('div', { className: 'st-mobile-tete' }, [
        el('div', { className: 'tb' }, [el('h1', { className: 'tb-title st-mobile-tete__titre', text: 'Statistiques' })]),
        el('nav', { className: 'st-onglets', attrs: { 'aria-label': 'Sections des statistiques' } }, onglets),
      ]),
      el('div', { className: 'st-barre-outils' }, [
        el('div', { className: 'st-periode', attrs: { role: 'tablist', 'aria-label': 'Période' } }, boutonsPeriode),
        zoneFiltres,
        el('button', { className: 'st-btn st-btn--exporter', text: 'Exporter', attrs: { type: 'button' }, on: { click: exporter } }),
      ]),
      contenu,
    ]),
  ]);
  root.querySelector(':scope > .st-shell')?.remove();
  root.append(shell);
  refs = { shell, contenu, filtres: zoneFiltres, periodeDates, periodeNb, boutonsPeriode, boutonsSection: [...boutonsSection, ...onglets] };
  if (!etat.ecouteurs) {
    etat.ecouteurs = true;
    document.addEventListener('click', fermerMenu);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermerMenu(); });
  }
  majNavigation();
  majBarre();
  chargerOptions();
  dessiner();
}

/** Appelé par app.js à chaque changement d'état : on ne reconstruit pas, on rafraîchit si les données ont vieilli. */
export function renderStatistiques(root) {
  root.dataset.ecran = 'statistiques';
  if (!etat.monte || !refs || !root.contains(refs.shell)) {
    construire(root);
    return;
  }
  if (Date.now() - etat.chargeLe > DUREE_CACHE_MS) {
    chargerOptions();
    dessiner({ silencieux: true });
  }
}
