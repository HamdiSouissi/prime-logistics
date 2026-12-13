// V1.4 — Écran administrateur « Type d'activité ».
import { clear, el } from '../ui/dom.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { getConfigLivraison, setConfigLivraison } from '../auth.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { iconeLv } from '../livraison/ui.js';
import { SCREENS, setState } from '../state.js';

const SVG_PANIER = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h18l-1.5 10h-15z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/></svg>';
const SVG_COCHE_RONDE = '<svg viewBox="0 0 24 24" width="26" height="26" role="img" aria-label="Sélectionné"><circle cx="12" cy="12" r="11" fill="#1C1C1E"/><path d="M7 12.5l3.2 3L17 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const TAGS_PRODUITS_FRAIS = ['Chargement', 'Périmés', 'Mise en rayon', 'BL modifiable', 'Signature', 'Préparateur'];
const BIENTOT = [
  'Colis · dernier kilomètre',
  'Restauration / CHR',
  'Pharmacie & santé',
  'Messagerie palettes',
  'Collecte & enlèvement',
  'Personnalisé',
];

function svgStatique(markup) {
  const gabarit = document.createElement('template');
  gabarit.innerHTML = markup;
  return gabarit.content.firstElementChild;
}

export function renderActivite(root) {
  clear(root);

  const tb = barreTitre({ titre: 'Type d’activité' });

  const iconeActivite = el('div', {
    style: {
      width: '50px',
      height: '50px',
      borderRadius: '13.5px',
      background: 'linear-gradient(160deg,#5AD07A,#1E8E3E)',
      boxShadow: 'inset 0 1px 1px rgba(255,255,255,.5),0 2px 6px rgba(0,0,0,.15)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flex: 'none',
    },
  }, [svgStatique(SVG_PANIER)]);

  const carteSelectionnee = el('div', {
    className: 'lv-card',
    style: {
      padding: '14px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      boxShadow: 'inset 0 0 0 2px #1C1C1E',
    },
  }, [
    el('div', { style: { display: 'flex', alignItems: 'center', gap: '12px' } }, [
      iconeActivite,
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'lv-ttl', style: { fontSize: '17px' }, text: 'Produits frais en magasin' }),
        el('div', { className: 'lv-sub', text: 'Franprix, Monoprix, G20, restauration…' }),
      ]),
      svgStatique(SVG_COCHE_RONDE),
    ]),
    el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } }, TAGS_PRODUITS_FRAIS.map(
      (t) => el('span', { className: 'lv-tag t-n', text: t }),
    )),
    el('div', {
      className: 'lv-sub',
      style: { fontSize: '12px' },
      text: 'Magasin → protocole « Produits frais » · Boutique → protocole « Dépose »',
    }),
  ]);

  const grilleBientot = el('div', {
    style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '8px' },
  }, BIENTOT.map((titre) => el('div', {
    className: 'lv-card',
    style: { padding: '10px 12px', opacity: '.55', display: 'flex', flexDirection: 'column', gap: '6px' },
    attrs: { 'aria-disabled': 'true' },
  }, [
    el('span', { className: 'lv-tag t-n', style: { alignSelf: 'flex-start' }, text: 'Bientôt' }),
    el('div', { className: 'lv-ttl', style: { whiteSpace: 'normal' }, text: titre }),
  ])));

  const corps = el('div', { className: 'win-body lv-body' }, [
    el('p', {
      className: 'lv-sub',
      style: { margin: '0 4px' },
      text: 'Choisissez comment vos chauffeurs livrent. Le déroulé de chaque livraison s’adapte à ce choix.',
    }),
    carteSelectionnee,
    el('p', { className: 'lv-cap', text: 'BIENTÔT' }),
    grilleBientot,
  ]);

  let enCours = false;
  const btnParametres = el('button', {
    type: 'button',
    className: 'lv-pill k',
    on: {
      click: async () => {
        if (enCours) return;
        const cfg = getConfigLivraison();
        if (cfg?.activite !== 'produits_frais') {
          enCours = true;
          btnParametres.disabled = true;
          try {
            const maj = await apiRequest('activite.choisir', { activite: 'produits_frais' });
            setConfigLivraison(maj);
          } catch (err) {
            notifierBureau(formaterErreurApi(err, 'Impossible d’enregistrer le type d’activité.'), { ton: 'danger' });
            enCours = false;
            btnParametres.disabled = false;
            return;
          }
          enCours = false;
          btnParametres.disabled = false;
        }
        setState({ screen: SCREENS.PARAMETRES_LIVRAISON });
      },
    },
  }, [
    document.createTextNode('Paramètres de livraison'),
    iconeLv('chevron-droit', { taille: 14, couleur: '#fff', epaisseur: 2.6 }),
  ]);

  const pied = el('div', { className: 'lv-foot' }, [btnParametres]);
  root.append(tb, corps, pied);
}
