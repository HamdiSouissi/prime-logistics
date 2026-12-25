// V1.4 — Écran administrateur « Type d'activité » (habillage identique à la fenêtre Réglages).
// V1.7.0.1 : les lignes viennent du registre des activités envoyé par le serveur.
import { clear, el } from '../ui/dom.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { chargerConfigLivraison, getConfigLivraison, majEntrepriseReglages, setConfigLivraison } from '../auth.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { activiteCourante } from '../activite-config.js';
import { SCREENS, setState } from '../state.js';

// Glyphes blancs 17 px (constantes du code : innerHTML autorisé).
const g = (chemins) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${chemins}</svg>`;
const GLYPHE = {
  depose: g('<path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>'),
  produits_frais: g('<path d="M3 9h18l-1.5 10h-15z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/>'),
  colis: g('<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>'),
  chr: g('<path d="M7 3v18M5 3v5a2 2 0 0 0 4 0V3"/><path d="M17 21V3c-2 1-3 4-3 7h3"/>'),
  pharmacie: g('<path d="M12 5v14M5 12h14"/>'),
  palettes: g('<path d="M6 5h12v10H6z"/><path d="M3 15h18M3 19h18M5 15v4M12 15v4M19 15v4"/>'),
  collecte: g('<path d="M12 19V6M6 12l6-6 6 6"/>'),
  personnalise: g('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  reglages: g('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
};
const SVG_COCHE_RONDE = '<svg width="22" height="22" viewBox="0 0 24 24" role="img" aria-label="Sélectionné"><circle cx="12" cy="12" r="11" fill="#1C1C1E"/><path d="M7 12.5l3.2 3L17 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SVG_COCHE_VERTE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1E9E43" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4L19 7"/></svg>';
const SVG_CHEVRON = '<svg width="9" height="14" viewBox="0 0 10 16" fill="none" stroke="#B0B0B5" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 2l6 6-6 6"/></svg>';
const SVG_CADENAS = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

function svg(markup) {
  const gabarit = document.createElement('template');
  gabarit.innerHTML = markup;
  return gabarit.content.firstElementChild;
}

function carre(glyphe, ton) {
  return el('span', { className: `ac-sq ac-sq--${ton}`, attrs: { 'aria-hidden': 'true' } }, [svg(GLYPHE[glyphe] ?? GLYPHE.personnalise)]);
}

function texte(titre, sous) {
  return el('span', { className: 'ac-txt' }, [
    el('span', { className: 'ac-titre', text: titre }),
    sous ? el('span', { className: 'ac-sous', text: sous }) : null,
  ]);
}

let enCours = false;
let rechargementDemande = false;

/** Alerte en fenêtre (et non dans l'île) : `corps` vide force la fenêtre de 420 px. */
function alerte(titre, message, boutons) {
  ouvrirAlerte({ icone: 'aucune', titre, message, corps: [], largeur: 420, boutons });
}

function alerterTourneesEnCours() {
  alerte('Des tournées sont en cours', 'L’activité pourra être changée une fois toutes les tournées terminées.', [
    { libelle: 'Fermer', role: 'cancel' },
    { libelle: 'Voir En direct', role: 'default', onClick: () => { setState({ screen: SCREENS.EN_DIRECT, enDirectDetailId: null }); } },
  ]);
}

/** Enregistre l'activité ; renvoie false en cas d'échec. */
async function enregistrer(activite) {
  if (enCours) return false;
  enCours = true;
  try {
    const maj = await apiRequest('activite.choisir', { activite: activite.code });
    setConfigLivraison(maj);
    if (maj?.reglages) majEntrepriseReglages(maj.reglages);
    notifierBureau(`Type d’activité enregistré : ${activite.nom}`);
    return true;
  } catch (err) {
    if (err?.code === 'TOURNEES_EN_COURS') alerterTourneesEnCours();
    else notifierBureau(formaterErreurApi(err, 'Impossible d’enregistrer le type d’activité.'), { ton: 'danger' });
    return false;
  } finally {
    enCours = false;
  }
}

function estActiviteLibre(activite) {
  return activite?.protocoles?.magasin === 'personnalise_magasin';
}

function sousTitreActivite(activite) {
  if (!estActiviteLibre(activite)) return activite.sous;
  const resume = activite.resume ?? {};
  const types = ['magasin', 'boutique'].filter((t) => resume[t]);
  if (!types.length) return 'À créer';
  return types.map((t) => `${activite.types?.[t]?.nom ?? t} · ${resume[t].etapes} étapes`).join(', ');
}

function choisir(activite, root) {
  const actuelle = getConfigLivraison()?.activite ?? null;
  if (estActiviteLibre(activite) && !Object.keys(activite.resume ?? {}).length) {
    setState({ screen: SCREENS.DEROULE });
    return;
  }
  if (actuelle === activite.code) return;
  const appliquer = async () => { if (await enregistrer(activite)) renderActivite(root); };
  if (actuelle === null && !activite.classement) {
    void appliquer();
    return;
  }
  const classement = activite.classement;
  const annonce = classement
    ? ` Vos ${classement.points} points seront classés « ${classement.type} ». Vous pourrez changer le type de chaque point.`
    : '';
  alerte(`Passer à « ${activite.nom} » ?`, `Les prochaines livraisons suivront ce déroulé. Vos points, vos tournées et votre historique sont conservés.${annonce}`, [
    { libelle: 'Annuler', role: 'cancel' },
    { libelle: 'Changer d’activité', role: 'default', onClick: () => { void appliquer(); } },
  ]);
}

function ligneActivite(activite, root) {
  const choisie = getConfigLivraison()?.activite === activite.code;
  const attrs = { role: 'radio', 'aria-checked': String(choisie) };

  if (!activite.disponible) {
    return el('div', { className: 'ac-row ac-row--haute', attrs: { ...attrs, 'aria-disabled': 'true' } }, [
      carre(activite.code, 'gris'),
      texte(activite.nom, activite.sous),
      el('span', { className: 'ac-bientot', text: 'Bientôt' }),
    ]);
  }

  return el('button', {
    type: 'button',
    className: 'ac-row ac-row--haute',
    attrs,
    on: { click: () => choisir(activite, root) },
  }, [
    carre(activite.code, choisie ? 'vert' : 'noir'),
    texte(activite.nom, sousTitreActivite(activite)),
    choisie ? svg(SVG_COCHE_RONDE) : el('span', { className: 'ac-rond', attrs: { 'aria-hidden': 'true' } }),
  ]);
}

/** Élément inclus : coché, ou cadenas et nom du forfait qui l'ouvre. */
function ligneInclus(libelle, forfaitRequis) {
  return el('div', { className: 'ac-row ac-row--inclus' }, [
    forfaitRequis ? null : svg(SVG_COCHE_VERTE),
    el('span', { className: 'ac-txt', text: libelle }),
    forfaitRequis ? el('span', { className: 'ac-bientot' }, [svg(SVG_CADENAS), ` ${forfaitRequis}`]) : null,
  ].filter(Boolean));
}

export function renderActivite(root) {
  clear(root);
  const cfg = getConfigLivraison();
  const activites = Array.isArray(cfg?.activites) ? cfg.activites : [];

  // Configuration en cache sans la liste : une relecture suffit.
  if (!activites.length && !rechargementDemande) {
    rechargementDemande = true;
    void chargerConfigLivraison().then(() => { if (!root.hidden) renderActivite(root); });
  }

  const courante = activites.find((a) => a.code === cfg?.activite) ?? activites[0] ?? activiteCourante();
  const resume = courante.resume ?? {};
  const inclus = courante.inclus ?? [];
  const nomCourt = courante.nom_court ?? String(courante.nom ?? '').split(' · ')[0];

  const tb = barreTitre({ titre: 'Type d’activité' });

  // Protocoles par type de point, résumés en une ligne.
  const types = ['magasin', 'boutique'].filter((type) => resume[type]);
  const nomType = (type) => courante.types?.[type]?.nom ?? '';
  const memeNombre = types.length > 0 && types.every((type) => resume[type].etapes === resume[types[0]].etapes);
  const sousParametres = memeNombre
    ? `${types.map(nomType).join(' et ')} · ${resume[types[0]].etapes} étapes${types.length > 1 ? ' chacun' : ''}`
    : types.map((type) => `${nomType(type)} · ${resume[type].etapes} étapes`).join(', ') || 'Étapes obligatoires, motifs, photos';

  const corps = el('div', { className: 'win-body ac-body' }, [
    el('p', { className: 'ac-intro', text: 'Choisissez comment vos chauffeurs livrent. Le déroulé de chaque livraison s’adapte à ce choix.' }),
    el('p', { className: 'ac-cap', text: 'ACTIVITÉ' }),
    el('div', { className: 'ac-gc', attrs: { role: 'radiogroup', 'aria-label': 'Type d’activité' } },
      activites.map((a) => ligneActivite(a, root))),
    el('p', { className: 'ac-cap', text: `INCLUS AVEC ${nomCourt.toLocaleUpperCase('fr')}` }),
    el('div', { className: 'ac-gc' }, inclus.map((t, i) => ligneInclus(t, courante.inclus_forfait?.[i] ?? null))),
    el('div', { className: 'ac-gc' }, [
      el('button', {
        type: 'button',
        className: 'ac-row',
        on: {
          click: () => setState({ screen: SCREENS.DEROULE }),
        },
      }, [carre('personnalise', 'noir'), texte('Mon déroulé', sousTitreActivite(activites.find((a) => estActiviteLibre(a)) ?? { sous: 'Votre propre déroulé' })), svg(SVG_CHEVRON)]),
      el('button', {
        type: 'button',
        className: 'ac-row',
        on: {
          click: async () => {
            if (!getConfigLivraison()?.activite && !(await enregistrer(courante))) return;
            setState({ screen: SCREENS.PARAMETRES_LIVRAISON });
          },
        },
      }, [carre('reglages', 'bleu'), texte('Paramètres de livraison', sousParametres), svg(SVG_CHEVRON)]),
    ]),
  ]);

  root.append(tb, corps);
}
