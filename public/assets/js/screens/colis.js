// V1.7.0.1 — Écran « Colis » du bureau : colis d'un jour, ajout, replanification.
import { apiRequest } from '../api.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { SCREENS, getState, setState } from '../state.js';
import { clear, el } from '../ui/dom.js';
import { dateLocaleIso } from '../ui/format.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { enteteFeuille, fermerFeuille, iconeLv, ouvrirFeuille } from '../livraison/ui.js';
import { ouvrirScanner } from '../livraison/scan.js';
import { etatStatut } from '../livraison/unites.js';
import { aBlocActif, aChargement, accord, estOuvert, estUniteFaite, libelleTypePoint, motUnite, titreUnite, uniteActivite } from '../activite-config.js';
import { etiquettePlage, tagZone, zonesDe } from '../livraison/zones.js';
import { blocsSignalements, encadreNouveau, ouvrirSignalement } from './signalements.js';
import { encadreAttente, vueReserves } from './palettes-bureau.js';
import { vueSupports } from './consignes.js';
import { codeCourt } from '../livraison/sscc.js';
import { couleurTournee } from '../bureau-format.js';
import { getMapInstance } from '../map.js';

// Fonction : l'accord dépend de l'activité, connue après la connexion.
const filtresSimples = () => [
  ['', accord('Tous', 'Toutes')],
  ...(aChargement()
    ? [['attendu', 'À charger'], ['charge', accord('Chargés', 'Chargées')]]
    : [['attendu', accord('Attendus', 'Attendues')]]),
  ['livre', accord('Remis', 'Livrées')],
  ['ramener', 'Retours'], ['manquant', accord('Manquants', 'Manquantes')],
];
const A_RAMENER = ['retour', 'refuse', 'avarie'];
/** Activité à réserves : onglet Réserves. */
const avecReserves = () => estOuvert('reserves');
/** Onglet « Supports » : seulement si les consignes sont aussi ouvertes (ex. Palettes). */
const avecSupports = () => estOuvert('reserves') && estOuvert('consignes');
/** Attente à quai : seulement si un bloc `attente` existe dans les protocoles actifs. */
const avecAttente = () => aBlocActif('attente');
/** Unité de nature palette (ex. code SSCC). */
const estPalette = () => uniteActivite().nature === 'palette';
let direct = null; // Dernière réponse live.today, pour l'attente.
let minuterie = 0;

let racine = null;
/** AAAA-MM-JJ d'une date donnée (dateLocaleIso ne prend qu'un décalage en jours). */
function isoLocal(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${String(d.getDate()).padStart(2, '0')}`;
}

let jour = dateLocaleIso();
let donnees = null;
let erreur = '';
let chargeLe = 0;
let recherche = '';
let filtre = '';
const aReplanifier = new Set();
let onglet = 'jour'; // 'jour' | 'signalements' | 'replan'
// V1.7.0.3 — Signalements (activités à zones) : liste null tant qu'elle n'est pas reçue.
let signal = { liste: null, compteurs: null, suite: false, page: 1, erreur: '' };
let dateReplan = '';
let calqueSansTournee = null;

function demain() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return isoLocal(d);
}

function notifier(message, ton = 'success') {
  notifierBureau(message, { ton });
}

function sansAccents(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

async function charger() {
  chargeLe = Date.now();
  const demande = jour;
  try {
    const reponse = await apiRequest('unites.liste', { date: demande });
    if (demande !== jour) return;
    donnees = reponse;
    erreur = '';
  } catch (e) {
    donnees = null;
    erreur = e?.message ?? 'Impossible de charger les colis.';
  }
  if (estOuvert('signalements') || avecReserves()) await chargerSignalements(false);
  if (avecAttente()) await chargerAttente();
  if (racine && !racine.hidden) dessiner();
}

async function chargerAttente() {
  try {
    direct = await apiRequest('live.today');
  } catch {
    // Hors ligne : la dernière réponse reçue reste affichée, l'attente continue de se compter.
  }
}

/** Chaque minute, tant que l'écran des palettes est ouvert : l'attente avance. */
function surveillerAttente() {
  if (minuterie || !avecAttente()) return;
  minuterie = window.setInterval(async () => {
    if (getState().screen !== SCREENS.COLIS) { window.clearInterval(minuterie); minuterie = 0; return; }
    await chargerAttente();
    // Jamais pendant une saisie : la recherche garderait le curseur, les autres onglets n'ont pas l'encadré.
    if (racine && !racine.hidden && onglet === 'jour' && document.activeElement?.tagName !== 'INPUT') dessiner();
  }, 60000);
}

/** Codes des palettes réservées dans les tournées du jour affiché (liste complète, non paginée). */
const codesReserves = () => new Set(donnees?.reserves ?? []);

async function chargerSignalements(suivante) {
  const page = suivante ? signal.page + 1 : 1;
  try {
    const r = await apiRequest('signalements.liste', { page });
    signal = {
      liste: page > 1 ? [...(signal.liste ?? []), ...r.signalements] : r.signalements,
      compteurs: r.compteurs, suite: Boolean(r.suite), page, erreur: '',
    };
  } catch (e) {
    signal = { ...signal, erreur: e?.message ?? 'Signalements indisponibles.' };
  }
}

const rafraichirSignalements = () => void chargerSignalements(false).then(() => { if (racine && !racine.hidden) dessiner(); });

/** Ouvre l'onglet des signalements (notification, En direct). */
export function ouvrirSignalements() {
  onglet = 'signalements';
  ouvrirColis();
}

/** Ouvre l'onglet des supports dus par client. */
export function ouvrirSupports() {
  onglet = 'supports';
  ouvrirColis();
}

/** Ouvre l'écran Colis, à une date donnée (après un import par exemple). */
export function ouvrirColis(date = null) {
  if (date) jour = date;
  donnees = null;
  chargeLe = 0;
  setState({ screen: SCREENS.COLIS });
  if (racine) { dessiner(); void charger(); }
}

function changerJour(date) {
  jour = date;
  donnees = null;
  dessiner();
  void charger();
}

function statutColis(unite) {
  const etat = etatStatut(unite.statut);
  // Au bureau, « Chargé » reste gris : seule la remise est un résultat.
  const ton = unite.statut === 'charge' ? 't-n' : etat.ton;
  return el('span', { className: `lv-tag ${ton}`, text: etat.texte });
}

/** Retour encore à faire : un bac déjà rendu au dépôt ne compte plus. */
const aRamener = (unite) => A_RAMENER.includes(unite.statut) && !unite.rendu_le;

function filtresDuJour() {
  const zones = zonesDe(donnees);
  if (zones.length === 0) return filtresSimples();
  const presentes = zones.filter((z) => z.actif || donnees.unites.some((u) => u.zone === z.code));
  return [['', 'Tous'], ...presentes.map((z) => [`zone:${z.code}`, etiquettePlage(z)]), ['surveille', 'Surveillés'], ['nonremis', 'Non remis']];
}

function correspondFiltre(unite) {
  if (!filtre) return true;
  if (filtre === 'ramener') return A_RAMENER.includes(unite.statut);
  if (filtre === 'surveille') return Boolean(unite.surveille);
  if (filtre === 'nonremis') return !estUniteFaite(unite);
  if (filtre === 'reserve') return codesReserves().has(unite.code);
  if (filtre.startsWith('zone:')) return unite.zone === filtre.slice(5);
  return unite.statut === filtre;
}

function correspond(unite) {
  if (!correspondFiltre(unite)) return false;
  const q = sansAccents(recherche.trim());
  if (!q) return true;
  // Un code court se saisit avec son espace (« 0018 4529 »).
  if (avecReserves() && /^[\d\s]+$/.test(q) && unite.code.includes(q.replace(/\s/g, ''))) return true;
  return sansAccents(`${unite.code} ${unite.point?.nom ?? ''} ${unite.point?.adresse ?? ''}`).includes(q);
}

async function ouvrirColisChoisi(unite) {
  if (unite.arret_id && unite.statut !== 'attendu' && unite.statut !== 'charge') {
    const { ouvrirFicheLivraison } = await import('../livraison/fiche.js');
    void ouvrirFicheLivraison({ arretId: unite.arret_id });
    return;
  }
  if (unite.statut !== 'attendu') {
    notifier(`${accord('Ce', 'Cette')} ${motUnite(1)} est déjà ${accord('chargé : il', 'chargée : elle')} ne peut plus être ${accord('modifié', 'modifiée')}.`, 'danger');
    return;
  }
  void ouvrirFeuilleAjout(unite);
}

function codeEtDetail(unite, detail) {
  return el('span', { className: 'co-ligne2' }, [
    el('span', { className: 'co-code', text: unite.code }),
    detail ? el('span', { text: ` · ${detail}` }) : null,
  ]);
}

/** Ligne d'une palette : client, code court et poids, « Avec réserve » s'il y en a une. */
function lignePalette(unite) {
  const tournee = unite.tournee_nom;
  const reservee = estUniteFaite(unite) && codesReserves().has(unite.code);
  return el('button', { type: 'button', className: 'lv-row co-ligne-bureau', on: { click: () => void ouvrirColisChoisi(unite) } }, [
    el('span', { className: 'lv-grow' }, [
      el('span', { className: 'co-nom', text: unite.point?.nom || unite.point?.adresse || 'Point supprimé' }),
      el('span', { className: 'co-ligne2' }, [
        el('span', { className: 'co-code', text: codeCourt(unite.code, donnees.unites.map((u) => u.code)) }),
        unite.poids_g ? el('span', { text: ` · ${Math.round(unite.poids_g / 1000).toLocaleString('fr-FR')} kg` }) : null,
      ].filter(Boolean)),
    ]),
    el('span', { className: 'co-etat' }, [
      reservee ? el('span', { className: 'lv-tag t-o', text: 'Avec réserve' }) : statutColis(unite),
      el('span', { className: `co-tournee${tournee ? '' : ' is-sans'}`, text: tournee || 'Sans tournée' }),
    ]),
  ]);
}

function ligneColis(unite) {
  if (avecReserves()) return lignePalette(unite);
  const point = unite.point;
  const adresse = String(point?.adresse ?? '').split(',')[0].trim();
  const tournee = unite.tournee_nom;
  const pastille = tournee ? el('i', { attrs: { 'aria-hidden': 'true' } }) : null;
  if (pastille) pastille.style.background = couleurTournee({ nom: tournee, couleur: unite.tournee_couleur });
  return el('button', {
    type: 'button',
    className: 'lv-row co-ligne-bureau',
    attrs: unite.chauffeur_nom ? { title: `Chauffeur : ${unite.chauffeur_nom}` } : {},
    on: { click: () => void ouvrirColisChoisi(unite) },
  }, [
    el('span', { className: 'lv-grow' }, [
      el('span', { className: 'co-nom', text: point?.nom || point?.adresse || 'Point supprimé' }),
      codeEtDetail(unite, adresse),
    ]),
    tagZone(donnees, unite),
    el('span', { className: 'co-etat' }, [
      statutColis(unite),
      el('span', { className: `co-tournee${tournee ? '' : ' is-sans'}` }, [pastille, el('span', { text: tournee || 'Sans tournée' })].filter(Boolean)),
    ]),
  ]);
}

async function creerTournees() {
  const ids = donnees?.points_non_affectes ?? [];
  const { preparerRepartition } = await import('./repartition.js');
  preparerRepartition(jour, ids.slice(0, 99));
  setState({ screen: SCREENS.REPARTITION });
  if (ids.length > 99) notifierBureau(`99 points sur ${ids.length} sélectionnés. Relancez pour les suivants.`, { ton: 'danger' });
}

const majuscule = (texte) => texte.charAt(0).toLocaleUpperCase('fr-FR') + texte.slice(1);
const enDate = (iso) => new Date(`${iso}T12:00:00`);

function raisonNonRemis(unite) {
  const raison = [unite.motif, unite.note].filter(Boolean).join(' · ');
  if (unite.statut === 'attendu') return accord('Jamais chargé', 'Jamais chargée');
  if (raison || unite.statut !== 'manquant') return raison;
  if (!avecReserves()) return 'Pas trouvé au chargement';
  return unite.arret_id ? 'Manquante à la livraison' : 'Pas trouvée au chargement';
}

/** Deuxième choix de la bascule : colis non remis les jours passés. */
function vueReplanifier() {
  const liste = donnees?.a_replanifier ?? [];
  const ids = new Set(liste.map((u) => u.id));
  for (const id of aReplanifier) if (!ids.has(id)) aReplanifier.delete(id);
  if (liste.length === 0) {
    return { blocs: [el('p', { className: 'lv-sub co-vide-bureau', text: donnees ? `${accord('Aucun', 'Aucune')} ${motUnite(1)} à replanifier.` : (erreur || 'Chargement…') })], pied: null };
  }
  if (!dateReplan || dateReplan < dateLocaleIso()) dateReplan = demain();
  const champDate = el('input', { attrs: { type: 'date', value: dateReplan, min: dateLocaleIso(), 'aria-label': 'Livrer le' } });
  champDate.addEventListener('change', () => { if (champDate.value) dateReplan = champDate.value; });
  const bouton = el('button', {
    type: 'button',
    on: {
      click: async () => {
        if (aReplanifier.size === 0) return;
        try {
          const r = await apiRequest('unites.replanifier', { ids: [...aReplanifier].slice(0, 200), date: dateReplan });
          notifier(`${r.crees} ${motUnite(r.crees)} ${accord('replanifié', 'replanifiée')}${r.crees > 1 ? 's' : ''}${r.refus?.length ? ` · ${r.refus.length} ${accord('refusé', 'refusée')}${r.refus.length > 1 ? 's' : ''}` : ''}`);
          aReplanifier.clear();
          await charger();
        } catch (e) {
          notifier(e?.message ?? 'Replanification impossible.', 'danger');
        }
      },
    },
  });
  const majBouton = () => {
    const n = aReplanifier.size;
    bouton.className = `lv-pill ${n ? 'k' : 'off'}`;
    bouton.disabled = n === 0;
    bouton.textContent = n ? `Replanifier ${n} ${motUnite(n)}` : 'Replanifier';
  };
  majBouton();

  const ligne = (unite) => {
    const case_ = el('span', { className: 'co-case', attrs: { 'aria-hidden': 'true' } });
    const bouton_ = el('button', {
      type: 'button',
      className: 'lv-row co-ligne-bureau',
      attrs: { role: 'checkbox' },
    }, [
      case_,
      el('span', { className: 'lv-grow' }, [
        el('span', { className: 'co-nom', text: unite.point?.nom || unite.point?.adresse || 'Point supprimé' }),
        codeEtDetail(unite, raisonNonRemis(unite)),
      ]),
      statutColis(unite),
    ]);
    const marquer = () => {
      const coche = aReplanifier.has(unite.id);
      bouton_.setAttribute('aria-checked', String(coche));
      case_.replaceChildren(...(coche ? [iconeLv('coche', { taille: 13, couleur: '#fff', epaisseur: 3.5 })] : []));
    };
    bouton_.addEventListener('click', () => {
      if (aReplanifier.has(unite.id)) aReplanifier.delete(unite.id); else aReplanifier.add(unite.id);
      marquer();
      majBouton();
    });
    marquer();
    return bouton_;
  };

  const dates = [...new Set(liste.map((u) => u.date))].sort().reverse();
  const blocs = [el('p', { className: 'co-intro', text: `${titreUnite()} non ${accord('remis', 'livrées')} les jours passés. Choisissez-les, puis une nouvelle date.` })];
  for (const date of dates) {
    blocs.push(el('div', { className: 'co-titre' }, [
      el('span', { text: enDate(date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).toLocaleUpperCase('fr-FR') }),
    ]));
    blocs.push(el('div', { className: 'lv-card co-carte' }, liste.filter((u) => u.date === date).map(ligne)));
  }
  blocs.push(el('p', { className: 'lv-sub co-note', text: `Les ${uniteActivite().pluriel} ${avecReserves() ? 'refusées ou abîmées ne sont pas proposées' : 'refusés ou abîmés ne sont pas proposés'} ici.` }));
  const pied = el('div', { className: 'co-win-pied' }, [
    el('label', { className: 'co-date-replan' }, [el('span', { text: 'Livrer le' }), champDate]),
    bouton,
  ]);
  return { blocs, pied };
}

/** Cercles sur la carte : points sans tournée du jour affiché (aujourd'hui ou plus tard). */
function dessinerCercles() {
  retirerCercles();
  const carte = getMapInstance();
  const L = window.L;
  if (!carte || !L || jour < dateLocaleIso()) return;
  const ids = new Set(donnees?.points_non_affectes ?? []);
  const points = new Map((donnees?.unites ?? [])
    .filter((u) => ids.has(u.lieu_id) && u.point?.lat != null && u.point?.lng != null)
    .map((u) => [u.lieu_id, u.point]));
  if (points.size === 0) return;
  calqueSansTournee = L.layerGroup([...points.values()].map((p) => L.marker([p.lat, p.lng], {
    icon: L.divIcon({ className: 'co-cercle', iconSize: [22, 22], iconAnchor: [11, 11] }),
    interactive: false,
    keyboard: false,
    zIndexOffset: 1200,
  }))).addTo(carte);
}

function retirerCercles() {
  calqueSansTournee?.remove();
  calqueSansTournee = null;
}

/** Appelé quand un autre écran prend la place : les cercles quittent la carte. */
export function quitterColis() {
  retirerCercles();
  if (estOuvert('demandes')) {
    void import('./collecte-bureau.js').then((m) => m.quitterCollecteBureau?.());
  }
}

/** Ajout ou correction d'un colis (point existant ou nouveau point). */
async function ouvrirFeuilleAjout(unite = null) {
  let lieux = [];
  try {
    const data = await apiRequest('places.list', {});
    lieux = (data.places ?? []).filter((p) => !p.archive);
  } catch (e) {
    notifier(e?.message ?? 'Points indisponibles.', 'danger');
    return;
  }
  const nomDe = (p) => p.nom || p.label || p.adresse || p.secondary || '';
  const adresseDe = (p) => p.adresse ?? p.secondary ?? '';
  let entree = null;
  let nouveau = false;
  let lieuChoisi = lieux.find((p) => p.id === unite?.lieu_id) ?? null;
  let typeChoisi = 'boutique';
  let position = null; // { adresse saisie, résultat de la vérification }

  const champ = (attrs) => el('input', { className: 'co-champ', attrs: { type: 'text', autocomplete: 'off', ...attrs } });
  const erreurs = {};
  const zoneErreur = (cle) => {
    erreurs[cle] = el('span', { className: 'co-erreur', attrs: { role: 'alert' } });
    return erreurs[cle];
  };
  const bloc = (libelle, contenu, { precision = '', cle = null } = {}) => el('div', { className: 'co-bloc' }, [
    el('div', { className: 'co-libelle' }, [el('span', { text: libelle }), precision ? el('em', { text: precision }) : null]),
    ...contenu,
    cle ? zoneErreur(cle) : null,
  ]);
  const basculer = (choix, actif, surChoix) => el('div', { className: 'co-bascule' }, choix.map(([cle, texte]) => el('button', {
    type: 'button',
    text: texte,
    attrs: { 'aria-pressed': String(cle === actif), 'data-cle': cle },
    on: {
      click: (e) => {
        for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        surChoix(cle);
      },
    },
  })));

  const code = champ({ maxlength: '64', 'aria-label': `Code ${accord('du', 'de la')} ${motUnite(1)}` });
  code.classList.add('co-champ--code');
  code.value = unite?.code ?? '';
  const contenu = champ({ maxlength: '160', 'aria-label': 'Contenu', placeholder: estOuvert('signalements') ? '' : 'Ex. : carton' });
  contenu.value = unite?.libelle ?? '';
  const poids = champ({ inputmode: 'decimal', 'aria-label': 'Poids en kg' });
  poids.value = unite?.poids_g != null ? String(unite.poids_g / 1000).replace('.', ',') : '';

  // Point existant : recherche avec 8 résultats au plus, utilisable au clavier.
  const recherchePoint = champ({
    role: 'combobox', 'aria-label': 'Rechercher un point', 'aria-expanded': 'false',
    'aria-controls': 'co-resultats', 'aria-autocomplete': 'list', placeholder: 'Nom ou adresse',
  });
  const resultats = el('div', { className: 'co-resultats', attrs: { id: 'co-resultats', role: 'listbox' } });
  resultats.hidden = true;
  let trouves = [];
  let actif = -1;
  const libelleChoisi = () => (lieuChoisi ? [nomDe(lieuChoisi), adresseDe(lieuChoisi)].filter(Boolean).join(' · ') : '');
  recherchePoint.value = libelleChoisi();
  const fermerResultats = () => {
    resultats.hidden = true;
    recherchePoint.setAttribute('aria-expanded', 'false');
    recherchePoint.removeAttribute('aria-activedescendant');
  };
  const choisir = (p) => {
    lieuChoisi = p;
    recherchePoint.value = libelleChoisi();
    erreurs.lieu.textContent = '';
    fermerResultats();
  };
  const montrerActif = () => {
    [...resultats.children].forEach((n, i) => n.setAttribute('aria-selected', String(i === actif)));
    if (actif >= 0) recherchePoint.setAttribute('aria-activedescendant', `co-resultat-${actif}`);
  };
  const chercher = () => {
    const q = sansAccents(recherchePoint.value.trim());
    trouves = lieux.filter((p) => !q || sansAccents(`${nomDe(p)} ${adresseDe(p)}`).includes(q)).slice(0, 8);
    actif = trouves.length ? 0 : -1;
    resultats.replaceChildren(...(trouves.length ? trouves.map((p, i) => el('div', {
      className: 'co-resultat',
      attrs: { role: 'option', id: `co-resultat-${i}` },
      // mousedown : le choix passe avant la perte de focus du champ.
      on: { mousedown: (e) => { e.preventDefault(); choisir(p); } },
    }, [el('span', { className: 'co-nom', text: nomDe(p) }), el('span', { className: 'lv-sub', text: adresseDe(p) })]))
      : [el('div', { className: 'co-resultat lv-sub', text: 'Aucun point trouvé.' })]));
    resultats.hidden = false;
    recherchePoint.setAttribute('aria-expanded', 'true');
    montrerActif();
  };
  recherchePoint.addEventListener('input', () => { lieuChoisi = null; chercher(); });
  recherchePoint.addEventListener('focus', () => { recherchePoint.select(); if (!lieuChoisi) chercher(); });
  recherchePoint.addEventListener('blur', fermerResultats);
  recherchePoint.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (resultats.hidden) { chercher(); return; }
      if (!trouves.length) return;
      actif = (actif + (e.key === 'ArrowDown' ? 1 : -1) + trouves.length) % trouves.length;
      montrerActif();
    } else if (e.key === 'Enter' && !resultats.hidden) {
      e.preventDefault();
      if (trouves[actif]) choisir(trouves[actif]);
    } else if (e.key === 'Escape' && !resultats.hidden) {
      e.preventDefault();
      e.stopPropagation();
      fermerResultats();
    }
  });
  const zoneExistant = bloc('Point de livraison', [recherchePoint, resultats], { cle: 'lieu' });

  const nom = champ({ maxlength: '120', 'aria-label': 'Nom' });
  const adresse = champ({ maxlength: '200', 'aria-label': 'Adresse', placeholder: 'Numéro, rue, code postal, ville' });
  const trouvee = el('div', { className: 'co-trouvee', attrs: { role: 'status' } });
  const verifierAdresse = async () => {
    const saisie = adresse.value.trim();
    if (!saisie) return null;
    if (position?.saisie === saisie) return position.resultat;
    const data = await apiRequest('import.localiser', { lignes: [{ cle: '0', adresse: saisie, lat: null, lng: null }] });
    const reponse = data.lignes?.[0];
    const resultat = reponse?.statut === 'trouvee' && reponse.position ? reponse.position : null;
    position = { saisie, resultat };
    if (adresse.value.trim() === saisie) {
      trouvee.replaceChildren(...(resultat ? [iconeLv('coche', { taille: 14, couleur: '#1E6B32', epaisseur: 3 }), el('span', { text: 'Adresse trouvée' })] : []));
    }
    return resultat;
  };
  adresse.addEventListener('input', () => { trouvee.replaceChildren(); erreurs.adresse.textContent = ''; });
  adresse.addEventListener('change', () => { void verifierAdresse().catch(() => {}); });
  const zoneNouveau = el('div', { className: 'lv-card co-carte co-nouveau' }, [
    bloc('Nom', [nom], { cle: 'nom' }),
    bloc('Adresse', [adresse, trouvee], { cle: 'adresse' }),
    basculer([['boutique', libelleTypePoint('boutique')], ['magasin', libelleTypePoint('magasin')]], typeChoisi, (t) => { typeChoisi = t; }),
  ]);
  zoneNouveau.hidden = true;

  // V1.7.0.3 — Activités à zones : zone obligatoire et bac surveillé.
  const zonesActives = zonesDe(donnees).filter((z) => z.actif || z.code === unite?.zone);
  let zoneChoisie = unite?.zone ?? '';
  const surveille = el('input', { attrs: { type: 'checkbox' } });
  surveille.checked = Boolean(unite?.surveille);
  const blocZones = zonesActives.length === 0 ? [] : [
    bloc('Zone', [basculer(zonesActives.map((z) => [z.code, `${z.libelle} · ${etiquettePlage(z)}`]), zoneChoisie, (c) => { zoneChoisie = c; })], { cle: 'zone' }),
    el('label', { className: 'ph-case' }, [el('span', { text: `${titreUnite().replace(/s$/, '')} surveillé` }), surveille]),
  ];

  const messageErreur = el('p', { className: 'co-erreur', attrs: { role: 'alert' } });
  const afficherErreur = (cle, texte) => {
    const cible = erreurs[cle] ?? messageErreur;
    cible.textContent = texte;
    cible.scrollIntoView({ block: 'nearest' });
  };
  let enCours = false;

  const enregistrer = async () => {
    if (enCours) return;
    for (const n of [messageErreur, ...Object.values(erreurs)]) n.textContent = '';
    const brut = poids.value.trim();
    const kg = Number(brut.replace(',', '.'));
    if (brut && !(Number.isFinite(kg) && kg >= 0)) { afficherErreur('poids', 'Poids illisible.'); return; }
    const colis = {
      code: code.value.trim(),
      libelle: contenu.value.trim(),
      poids_g: brut ? Math.round(kg * 1000) : null,
      ...(zonesActives.length ? { zone: zoneChoisie, surveille: surveille.checked } : {}),
    };
    if (zonesActives.length && !zoneChoisie) { afficherErreur('zone', 'Choisissez la zone.'); return; }
    enCours = true;
    try {
      if (nouveau) {
        if (!nom.value.trim()) { afficherErreur('nom', 'Saisissez le nom.'); return; }
        if (!adresse.value.trim()) { afficherErreur('adresse', 'Saisissez l’adresse.'); return; }
        const trouve = await verifierAdresse();
        if (!trouve) { afficherErreur('adresse', 'Adresse introuvable : précisez le numéro et le code postal.'); return; }
        const bilan = await apiRequest('places.import', {
          date_colis: jour,
          lignes: [{
            nom: nom.value.trim(), adresse: trouve.adresse, type: typeChoisi,
            lat: Number(trouve.lat), lng: Number(trouve.lng), colis: [colis],
          }],
        });
        if (bilan.colis_doublons?.length) { afficherErreur('code', 'Ce code existe déjà ce jour-là.'); return; }
        if (bilan.colis_sans_point?.length) { afficherErreur('adresse', 'Ce point est archivé.'); return; }
      } else {
        if (!lieuChoisi) { afficherErreur('lieu', 'Choisissez un point de livraison.'); return; }
        await apiRequest('unites.save', { ...colis, id: unite?.id ?? null, date: unite?.date ?? jour, lieu_id: lieuChoisi.id });
      }
      fermerFeuille(entree);
      notifier(unite ? `${majuscule(motUnite(1))} ${accord('modifié', 'modifiée')}` : `${majuscule(motUnite(1))} ${accord('ajouté', 'ajoutée')}`);
      await charger();
    } catch (e) {
      const texte = e?.message ?? 'Enregistrement impossible.';
      afficherErreur(/code/i.test(texte) && !/postal/i.test(texte) ? 'code' : null, texte);
    } finally {
      enCours = false;
    }
  };

  const scanner = el('button', {
    type: 'button',
    className: 'co-carre',
    attrs: { 'aria-label': 'Scanner le code' },
    on: {
      click: async () => {
        const lu = await ouvrirScanner({ verifierCatalogue: false });
        if (lu) code.value = lu;
      },
    },
  }, [iconeLv('scanner', { taille: 20, couleur: '#fff', epaisseur: 2 })]);
  const generer = el('button', {
    type: 'button',
    className: 'lv-pill w co-generer',
    text: 'Générer',
    // Un code vide est généré par le serveur, au format PL-AAMMJJ-0001.
    on: { click: () => { code.value = ''; code.placeholder = `PL-${jour.slice(2).replaceAll('-', '')}-…`; } },
  });

  const corps = el('div', { className: 'lv-body co-formulaire' }, [
    bloc(`Code ${accord('du', 'de la')} ${motUnite(1)}`, [el('div', { className: 'co-code-ligne' }, [code, scanner, generer])], { cle: 'code' }),
    unite ? null : bloc('Destinataire', [basculer([['existant', 'Point existant'], ['nouveau', 'Nouveau point']], 'existant', (cle) => {
      nouveau = cle === 'nouveau';
      zoneNouveau.hidden = !nouveau;
      zoneExistant.hidden = nouveau;
    })]),
    zoneExistant,
    zoneNouveau,
    ...blocZones,
    el('div', { className: 'co-deux' }, [
      bloc('Contenu', [contenu], { precision: 'Facultatif' }),
      bloc('Poids en kg', [poids], { cle: 'poids' }),
    ]),
    messageErreur,
  ]);
  const libelleJour = enDate(jour).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' });
  const pied = el('div', { className: 'lv-foot' }, [
    el('button', {
      type: 'button',
      className: `lv-pill w${unite ? ' red' : ''}`,
      text: unite ? 'Supprimer' : 'Annuler',
      on: {
        click: () => {
          if (!unite) { fermerFeuille(entree); return; }
          ouvrirAlerte({
            titre: `Supprimer ${accord('ce', 'cette')} ${motUnite(1)} ?`,
            message: unite.code,
            boutons: [
              { libelle: 'Annuler', role: 'cancel' },
              {
                libelle: 'Supprimer',
                role: 'destructive',
                onClick: async () => {
                  await apiRequest('unites.supprimer', { ids: [unite.id] }).catch((e) => notifier(e?.message ?? 'Suppression impossible.', 'danger'));
                  fermerFeuille(entree);
                  await charger();
                },
              },
            ],
          });
        },
      },
    }),
    el('button', { type: 'button', className: 'lv-pill k', text: unite ? 'Enregistrer' : `Ajouter pour ${libelleJour}`, on: { click: () => void enregistrer() } }),
  ]);
  const titre = unite ? `Modifier ${accord('le', 'la')} ${motUnite(1)}` : `Ajouter ${accord('un', 'une')} ${motUnite(1)}`;
  entree = ouvrirFeuille([enteteFeuille(titre, { fermer: () => fermerFeuille(entree) }), corps, pied], { label: titre, fermable: true });
  entree.sheet.classList.add('co-modale');
}

export function ouvrirAjoutColis() {
  if (estOuvert('demandes')) {
    void import('./collecte-bureau.js').then((m) => m.ouvrirDemandeForm(null));
    return;
  }
  void ouvrirFeuilleAjout(null);
}

function dessiner() {
  if (!racine) return;
  const champFocus = document.activeElement?.id === 'lg-colis-search' ? 'lg-colis-search'
    : (document.activeElement?.id === 'lg-consignes-search' ? 'lg-consignes-search' : null);
  clear(racine);
  const aujourdHui = dateLocaleIso();

  const barre = barreTitre({ titre: titreUnite() });
  const reserves = avecReserves();
  const aSupports = avecSupports();
  let supports = null;
  if (aSupports) supports = vueSupports(() => { if (racine && !racine.hidden && getState().screen === SCREENS.COLIS) dessiner(); });
  if (!aSupports && onglet === 'supports') onglet = 'jour';
  if (donnees) barre.querySelector('.tb-title')?.append(el('span', { className: 'lv-tag t-n co-compte', text: String(donnees.total ?? 0) }));

  const choix = (cle, texte) => el('button', {
    type: 'button',
    text: texte,
    attrs: { 'aria-pressed': String(onglet === cle) },
    on: { click: () => { onglet = cle; dessiner(); } },
  });
  const dateCourte = enDate(jour).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const avecSignalements = estOuvert('signalements');
  if (!avecSignalements && !reserves && onglet === 'signalements') onglet = 'jour';
  const bascule = el('div', { className: 'co-bascule' }, [
    choix('jour', `${jour === aujourdHui ? 'Aujourd’hui' : dateCourte}${donnees ? ` · ${donnees.total ?? 0}` : ''}`),
    ...(avecSignalements ? [choix('signalements', `Signalements${signal.compteurs ? ` · ${signal.compteurs.a_traiter}` : ''}`)] : []),
    ...(reserves ? [
      choix('signalements', `Réserves${signal.compteurs ? ` · ${signal.compteurs.a_traiter}` : ''}`),
      ...(aSupports ? [choix('supports', `Supports${supports.total !== null ? ` · ${supports.total}` : ''}`)] : [choix('replan', `À replanifier${donnees ? ` · ${donnees.a_replanifier?.length ?? 0}` : ''}`)]),
    ] : [choix('replan', `À replanifier${donnees ? ` · ${donnees.a_replanifier?.length ?? 0}` : ''}`)]),
  ]);

  let blocs;
  let pied = null;
  if (onglet === 'replan') {
    ({ blocs, pied } = vueReplanifier());
  } else if (onglet === 'supports') {
    blocs = supports.blocs.filter(Boolean);
    pied = supports.pied;
  } else if (onglet === 'signalements' && reserves) {
    blocs = vueReserves(signal, {
      surChangement: rafraichirSignalements,
      surPlus: () => void chargerSignalements(true).then(dessiner),
    });
  } else if (onglet === 'signalements') {
    blocs = blocsSignalements(signal, {
      surChangement: rafraichirSignalements,
      surPlus: () => void chargerSignalements(true).then(dessiner),
    });
  } else {
    blocs = vueJour();
  }

  racine.append(barre, el('div', { className: 'win-body lv-body co-corps' }, [bascule, ...blocs]), ...(pied ? [pied] : []));
  if (champFocus) racine.querySelector(`#${champFocus}`)?.focus();
  surveillerAttente();
  if (getState().screen === SCREENS.COLIS) dessinerCercles();
}

/** Ligne de date : jour précédent, calendrier du système, jour suivant, importer, ajouter. */
function ligneDate() {
  const champJour = el('input', { className: 'co-date__champ', attrs: { type: 'date', value: jour, 'aria-label': 'Jour', tabindex: '-1' } });
  champJour.addEventListener('change', () => { if (champJour.value) changerJour(champJour.value); });
  const decaler = (n) => {
    const d = enDate(jour);
    d.setDate(d.getDate() + n);
    changerJour(isoLocal(d));
  };
  const fleche = (type, libelle, n) => el('button', {
    type: 'button', className: 'co-date__fleche', attrs: { 'aria-label': libelle }, on: { click: () => decaler(n) },
  }, [iconeLv(type, { taille: 14, couleur: '#1C1C1E' })]);
  const libelle = majuscule(enDate(jour).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }));
  const bouton = (classe, texte, icone, couleur, surClic) => el('button', {
    type: 'button', className: `lv-pill ${classe} co-action`, attrs: { 'aria-label': texte }, on: { click: surClic },
  }, [iconeLv(icone, { taille: 16, couleur }), el('span', { text: texte })]);
  return el('div', { className: 'co-barre-date' }, [
    el('div', { className: 'co-date' }, [
      fleche('chevron-gauche', 'Jour précédent', -1),
      el('button', {
        type: 'button',
        className: 'co-date__jour',
        text: libelle,
        attrs: { 'aria-label': `${libelle} : choisir un jour` },
        on: { click: () => { try { champJour.showPicker(); } catch { champJour.focus(); champJour.click(); } } },
      }),
      champJour,
      fleche('chevron-droit', 'Jour suivant', 1),
    ]),
    bouton('w', 'Importer', 'fleche-haut', '#1C1C1E', () => void import('../import-actions.js').then((m) => m.pickImportFile())),
    bouton('k', 'Ajouter', 'plus', '#fff', ouvrirAjoutColis),
  ]);
}

function vueJour() {
  const totaux = donnees?.totaux ?? {};
  // Un filtre d'une autre activité ou d'une zone disparue revient à « Tous ».
  const filtres = avecReserves()
    ? [
      ['', accord('Tous', 'Toutes')],
      ...(aChargement()
        ? [['attendu', 'À charger'], ['charge', accord('Chargés', 'Chargées')]]
        : [['attendu', accord('Attendus', 'Attendues')]]),
      ['livre', accord('Remis', 'Livrées')],
      ['reserve', 'Réserves'],
    ]
    : filtresDuJour();
  if (donnees && !filtres.some(([cle]) => cle === filtre)) filtre = '';
  const chiffres = [
    [accord('Attendus', 'Attendues'), donnees?.total ?? 0, ''],
    [accord('Remis', 'Livrées'), totaux.livre ?? 0, 'is-vert'],
    ['À ramener', zonesDe(donnees).length
      ? donnees.unites.filter(aRamener).length
      : A_RAMENER.reduce((n, s) => n + (totaux[s] ?? 0), 0), 'is-brun'],
    [accord('Manquants', 'Manquantes'), totaux.manquant ?? 0, 'is-rouge'],
  ];
  const reserves = avecReserves();
  const invite = estPalette() ? 'Code SSCC, client' : 'Code, destinataire, adresse';
  const champRecherche = el('input', {
    attrs: { id: 'lg-colis-search', type: 'search', placeholder: invite, 'aria-label': invite, value: recherche },
  });
  if (reserves) {
    const nb = donnees?.reserves?.length ?? 0;
    chiffres.splice(2, 2, ['Réserves', nb, 'is-brun'], ['Refusées', totaux.refuse ?? 0, 'is-rouge']);
  }
  const aReprendre = donnees?.a_replanifier?.length ?? 0;
  const zoneListe = el('div', { className: 'co-zone' });
  const majListe = () => {
    clear(zoneListe);
    if (erreur) {
      zoneListe.append(el('p', { className: 'lv-sub', attrs: { role: 'status' }, text: erreur }));
      return;
    }
    if (!donnees) {
      zoneListe.append(el('p', { className: 'lv-sub', attrs: { role: 'status' }, text: 'Chargement…' }));
      return;
    }
    const liste = donnees.unites.filter(correspond);
    if (liste.length === 0) {
      zoneListe.append(el('div', { className: 'lv-card co-carte' }, [el('div', { className: 'lv-row', style: { justifyContent: 'center' } }, [
        el('span', {
          className: 'lv-sub',
          text: donnees.total === 0
            ? `${accord('Aucun', 'Aucune')} ${motUnite(1)} ce jour-là. Importez votre fichier ou ajoutez ${accord('un', 'une')} ${motUnite(1)}.`
            : `${accord('Aucun', 'Aucune')} ${motUnite(1)} ${accord('trouvé', 'trouvée')}.`,
        }),
      ])]));
      return;
    }
    zoneListe.append(el('div', { className: 'lv-card co-carte' }, liste.map(ligneColis)));
  };
  champRecherche.addEventListener('input', () => { recherche = champRecherche.value; majListe(); });

  const sansTournee = jour >= dateLocaleIso() ? donnees?.points_non_affectes ?? [] : [];
  let encadre = null;
  if (sansTournee.length > 0) {
    const ids = new Set(sansTournee);
    const nbColis = donnees.unites.filter((u) => ids.has(u.lieu_id) && !u.tournee_id).length;
    const n = sansTournee.length;
    encadre = el('div', { className: 'co-sans' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'co-sans__titre', text: `${n} point${n > 1 ? 's' : ''} sans tournée` }),
        el('div', { className: 'co-sans__sous', text: `${nbColis} ${motUnite(nbColis)} à répartir, ${accord('cerclé', 'cerclée')}${n > 1 ? 's' : ''} sur la carte` }),
      ]),
      el('button', { type: 'button', className: 'lv-pill k', text: 'Créer les tournées', on: { click: () => void creerTournees() } }),
    ]);
  }

  majListe();
  return [
    ligneDate(),
    el('div', { className: 'lv-card co-carte co-chiffres c4' }, chiffres.map(([libelle, valeur, classe]) => el('div', {}, [
      el('small', { text: libelle }),
      el('b', { className: classe, text: String(valeur) }),
    ]))),
    reserves && aReprendre > 0 ? el('div', { className: 'lv-card lv-row pa-replan' }, [
      el('span', { className: 'lv-grow', text: `${aReprendre} ${motUnite(aReprendre)} à replanifier` }),
      el('button', { type: 'button', className: 'lv-link', text: 'Voir', on: { click: () => { onglet = 'replan'; dessiner(); } } }),
    ]) : null,
    avecAttente() && jour === dateLocaleIso() ? encadreAttente(direct) : null,
    estOuvert('signalements') ? encadreNouveau(signal.liste, signal.compteurs?.nouveaux, (id) => void ouvrirSignalement(id, rafraichirSignalements)) : null,
    encadre,
    el('label', { className: 'co-recherche' }, [iconeLv('loupe', { taille: 16, couleur: '#6C6C70', epaisseur: 2.2 }), champRecherche]),
    el('div', { className: 'co-filtres' }, filtres.map(([cle, libelle]) => el('button', {
      type: 'button',
      className: `lv-chip${filtre === cle ? ' sel' : ''}`,
      text: libelle,
      attrs: { 'aria-pressed': String(filtre === cle) },
      on: { click: () => { filtre = cle; dessiner(); } },
    }))),
    zoneListe,
  ].filter(Boolean);
}

export function renderColis(root) {
  if (estOuvert('demandes')) {
    void import('./collecte-bureau.js').then((m) => m.renderCollectesBureau(root));
    return;
  }
  racine = root;
  dessiner();
  if (Date.now() - chargeLe > 15000 && getState().screen === SCREENS.COLIS) void charger();
}
