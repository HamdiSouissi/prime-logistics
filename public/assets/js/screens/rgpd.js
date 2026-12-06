// V1.2 M4d — Fenêtre « Données et géolocalisation » (tous les comptes).
// Le texte juridique vient de docs/RGPD.md, copié ici car l'application
// est autonome hors des documents du dépôt.

import { clear, el } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { sheetHeader } from '../ui/clarte.js';
import { ouvrirPanneau } from '../ui/lg-panel.js';
import { estBureau } from '../liquid-glass.js';
import { SCREENS, setState } from '../state.js';

const BLOCS_RGPD = [
  {
    titre: 'Ce qui est enregistré',
    texte: 'Vos heures d’arrivée et de fin à chaque arrêt, le statut de chaque arrêt et la position du téléphone au moment de chaque action de la tournée (départ, arrivé, terminé, échec, pause, reprise, point ajouté, réorganiser, fin de tournée).',
  },
  {
    titre: 'Qui le voit',
    texte: 'Votre responsable et l’administrateur de l’entreprise.',
  },
  {
    titre: 'Combien de temps',
    texte: 'Les positions sont effacées après 12 mois. Les heures et les statuts restent.',
  },
  {
    titre: 'Ce qui n’est jamais conservé',
    texte: 'Votre domicile (transmis seulement pour calculer le trajet de fin) et les photos prises par le scan d’adresse. En dehors de la tournée, la position n’est jamais envoyée.',
  },
  {
    titre: 'Les lieux',
    texte: 'Le nom, le téléphone, l’e-mail et les informations saisis pour un point sont enregistrés sur le serveur de votre entreprise et visibles par les comptes de cette entreprise. Ils restent tant que l’entreprise ne les supprime pas ; votre domicile n’est jamais enregistré.',
  },
  {
    titre: 'Une question ?',
    texte: 'Pour toute question sur vos données, contactez l’administrateur de votre entreprise.',
  },
];

function construireBlocsRgpd() {
  return el('div', { className: 'lg-rgpd' }, BLOCS_RGPD.map((bloc) => el('section', { className: 'lg-rgpd__item' }, [
    el('h3', { className: 'lg-rgpd__heading', text: bloc.titre }),
    el('p', { className: 'lg-rgpd__text', text: bloc.texte }),
  ])));
}

/** Ouvre la fenêtre centrée « Données et géolocalisation » (chauffeur & bureau). */
export function ouvrirRgpd() {
  ouvrirPanneau({
    titre: 'Données et géolocalisation',
    grandTitre: true,
    largeur: 420,
    retour: {
      libelle: 'Réglages',
      ariaLabel: 'Retour aux Réglages',
      onClick: (api) => api.fermer({ glisserDroite: true }),
    },
    construire(corps) {
      corps.append(construireBlocsRgpd());
    },
  });
}

export function renderRgpd(root) {
  clear(root);
  const content = el('div', { className: 'sheet-scroll pl-scroll rgpd-scroll' }, [construireBlocsRgpd()]);

  const header = sheetHeader({
    title: 'Données et géolocalisation',
    onClose: estBureau() ? null : () => setState({ screen: SCREENS.SETTINGS }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer Données et géolocalisation');

  const sheet = el('section', {
    className: 'sheet rgpd-sheet pl-sheet',
    attrs: { 'aria-label': 'Données et géolocalisation' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
