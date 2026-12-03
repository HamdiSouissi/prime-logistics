// V1.2 M4d — Écran « Données et géolocalisation » (tous les comptes).
//
// Écran texte : un seul groupe blanc, 15 px, interligne 1,4. Le texte vient
// de docs/RGPD.md (à valider par Hamdi), copié ici car l'application est
// autonome hors des documents du dépôt.

import { clear, el } from '../ui/dom.js';
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { sheetHeader } from '../ui/clarte.js';
import { SCREENS, setState } from '../state.js';

const PARAGRAPHES = [
  'Vos heures d’arrivée et de fin, le statut de chaque arrêt et votre position au moment où vous touchez « Arrivé » et « Terminé » sont enregistrés.',
  'Votre responsable et l’administrateur de l’entreprise peuvent les consulter.',
  'Les positions sont effacées après 12 mois.',
  'Votre domicile et les photos prises par le scan d’adresse ne sont jamais envoyés : ils restent sur ce téléphone.',
  'Pour toute question sur vos données, contactez l’administrateur de votre entreprise.',
];

export function renderRgpd(root) {
  clear(root);
  const content = el('div', { className: 'sheet-scroll pl-scroll rgpd-scroll' }, PARAGRAPHES
    .map((texte) => el('p', { className: 'rgpd-paragraphe', text: texte })));

  const header = sheetHeader({
    title: 'Données et géolocalisation',
    onClose: () => setState({ screen: SCREENS.SETTINGS }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer Données et géolocalisation');

  const sheet = el('section', {
    className: 'sheet rgpd-sheet pl-sheet',
    attrs: { 'aria-label': 'Données et géolocalisation' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
