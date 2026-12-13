// V1.4 — Écran administrateur « Type d'activité » (habillage identique à la fenêtre Réglages).
import { clear, el } from '../ui/dom.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { getConfigLivraison, setConfigLivraison } from '../auth.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { SCREENS, setState } from '../state.js';

// Glyphes blancs 17 px (constantes du code : innerHTML autorisé).
const g = (chemins) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${chemins}</svg>`;
const GLYPHE = {
  panier: g('<path d="M3 9h18l-1.5 10h-15z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/>'),
  colis: g('<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>'),
  restauration: g('<path d="M7 3v18M5 3v5a2 2 0 0 0 4 0V3"/><path d="M17 21V3c-2 1-3 4-3 7h3"/>'),
  pharmacie: g('<path d="M12 5v14M5 12h14"/>'),
  palettes: g('<path d="M6 5h12v10H6z"/><path d="M3 15h18M3 19h18M5 15v4M12 15v4M19 15v4"/>'),
  collecte: g('<path d="M12 19V6M6 12l6-6 6 6"/>'),
  personnalise: g('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  magasin: g('<path d="M4 10h16v10H4z"/><path d="M3 10l2-5h14l2 5"/>'),
  boutique: g('<path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>'),
  reglages: g('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
};
const SVG_COCHE_RONDE = '<svg width="22" height="22" viewBox="0 0 24 24" role="img" aria-label="Sélectionné"><circle cx="12" cy="12" r="11" fill="#1C1C1E"/><path d="M7 12.5l3.2 3L17 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SVG_COCHE_VERTE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1E9E43" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4L19 7"/></svg>';
const SVG_CHEVRON = '<svg width="9" height="14" viewBox="0 0 10 16" fill="none" stroke="#B0B0B5" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 2l6 6-6 6"/></svg>';

const BIENTOT = [
  { titre: 'Colis · dernier kilomètre', sous: 'Scan de colis, preuve de dépôt', glyphe: 'colis' },
  { titre: 'Restauration / CHR', sous: 'Livraison de restaurants et cafés', glyphe: 'restauration' },
  { titre: 'Pharmacie & santé', sous: 'Officines, chaîne du froid', glyphe: 'pharmacie' },
  { titre: 'Messagerie palettes', sous: 'Palettes et quais de livraison', glyphe: 'palettes' },
  { titre: 'Collecte & enlèvement', sous: 'Ramassage chez le client', glyphe: 'collecte' },
  { titre: 'Personnalisé', sous: 'Votre propre déroulé', glyphe: 'personnalise' },
];

const INCLUS = [
  'Chargement au dépôt : cagettes par point et 3 photos',
  'Périmés retirés, photos de la vitrine',
  'Mise en rayon et BL modifiable avec motif',
  'Signature du responsable, livraison verrouillée',
  'Rôle Préparateur et catalogue de produits',
];

function svg(markup) {
  const gabarit = document.createElement('template');
  gabarit.innerHTML = markup;
  return gabarit.content.firstElementChild;
}

function carre(glyphe, ton) {
  return el('span', { className: `ac-sq ac-sq--${ton}`, attrs: { 'aria-hidden': 'true' } }, [svg(GLYPHE[glyphe])]);
}

function texte(titre, sous) {
  return el('span', { className: 'ac-txt' }, [
    el('span', { className: 'ac-titre', text: titre }),
    sous ? el('span', { className: 'ac-sous', text: sous }) : null,
  ]);
}

let enCours = false;

/** Enregistre « Produits frais » si besoin ; renvoie false en cas d'échec. */
async function choisirProduitsFrais() {
  if (getConfigLivraison()?.activite === 'produits_frais') return true;
  if (enCours) return false;
  enCours = true;
  try {
    const maj = await apiRequest('activite.choisir', { activite: 'produits_frais' });
    setConfigLivraison(maj);
    notifierBureau('Type d’activité enregistré : produits frais en magasin');
    return true;
  } catch (err) {
    notifierBureau(formaterErreurApi(err, 'Impossible d’enregistrer le type d’activité.'), { ton: 'danger' });
    return false;
  } finally {
    enCours = false;
  }
}

export function renderActivite(root) {
  clear(root);
  const choisi = getConfigLivraison()?.activite === 'produits_frais';

  const tb = barreTitre({ titre: 'Type d’activité' });

  const ligneChoisie = el('button', {
    type: 'button',
    className: 'ac-row ac-row--haute',
    attrs: { role: 'radio', 'aria-checked': String(choisi) },
    on: { click: async () => { if (await choisirProduitsFrais()) renderActivite(root); } },
  }, [
    carre('panier', 'vert'),
    texte('Produits frais en magasin', 'Franprix, Monoprix, G20, restauration…'),
    choisi ? svg(SVG_COCHE_RONDE) : el('span', { className: 'ac-rond', attrs: { 'aria-hidden': 'true' } }),
  ]);

  const lignesBientot = BIENTOT.map((b) => el('div', {
    className: 'ac-row ac-row--haute',
    attrs: { role: 'radio', 'aria-checked': 'false', 'aria-disabled': 'true' },
  }, [
    carre(b.glyphe, 'gris'),
    texte(b.titre, b.sous),
    el('span', { className: 'ac-bientot', text: 'Bientôt' }),
  ]));

  const corps = el('div', { className: 'win-body ac-body' }, [
    el('p', { className: 'ac-intro', text: 'Choisissez comment vos chauffeurs livrent. Le déroulé de chaque livraison s’adapte à ce choix.' }),
    el('p', { className: 'ac-cap', text: 'ACTIVITÉ' }),
    el('div', { className: 'ac-gc', attrs: { role: 'radiogroup', 'aria-label': 'Type d’activité' } }, [ligneChoisie, ...lignesBientot]),
    el('p', { className: 'ac-cap', text: 'INCLUS DANS CETTE ACTIVITÉ' }),
    el('div', { className: 'ac-gc' }, INCLUS.map((t) => el('div', { className: 'ac-row ac-row--inclus' }, [
      svg(SVG_COCHE_VERTE),
      el('span', { className: 'ac-txt', text: t }),
    ]))),
    el('p', { className: 'ac-cap', text: 'PROTOCOLE PAR TYPE DE POINT' }),
    el('div', { className: 'ac-gc' }, [
      el('div', { className: 'ac-row' }, [carre('magasin', 'noir'), texte('Magasin'), el('span', { className: 'ac-val', text: 'Produits frais · 4 étapes' })]),
      el('div', { className: 'ac-row' }, [carre('boutique', 'gris'), texte('Boutique'), el('span', { className: 'ac-val', text: 'Dépose · 3 étapes' })]),
    ]),
    el('div', { className: 'ac-gc' }, [
      el('button', {
        type: 'button',
        className: 'ac-row',
        on: {
          click: async () => {
            if (await choisirProduitsFrais()) setState({ screen: SCREENS.PARAMETRES_LIVRAISON });
          },
        },
      }, [carre('reglages', 'bleu'), texte('Paramètres de livraison', 'Étapes obligatoires, motifs du BL, photos'), svg(SVG_CHEVRON)]),
    ]),
  ]);

  root.append(tb, corps);
}
