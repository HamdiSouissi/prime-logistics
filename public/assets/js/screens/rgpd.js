// V1.2 M4d — Écran « Données et géolocalisation » (tous les comptes).
//
// Écran texte : un seul groupe blanc, 15 px, interligne 1,4. Le texte vient
// de docs/RGPD.md (à valider par Hamdi), copié ici car l'application est
// autonome hors des documents du dépôt.

import { clear, el } from '../ui/dom.js';
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { sheetHeader } from '../ui/clarte.js';
import { estBureau } from '../liquid-glass.js';
import { SCREENS, setState } from '../state.js';

const PARAGRAPHES = [
  'Ce qui est enregistré : vos heures d’arrivée et de fin à chaque arrêt, le statut de chaque arrêt et la position du téléphone au moment de chaque action de la tournée (départ, arrivé, terminé, échec, pause, reprise, point ajouté, réorganiser, fin de tournée).',
  'Qui le voit : votre responsable et l’administrateur de l’entreprise.',
  'Combien de temps : les positions sont effacées après 12 mois. Les heures et les statuts restent.',
  'Ce qui n’est jamais conservé : votre domicile (transmis seulement pour calculer le trajet de fin) et les photos prises par le scan d’adresse. En dehors de la tournée, la position n’est jamais envoyée.',
  'Les lieux : le nom, le téléphone, l’e-mail et les informations saisis pour un point sont enregistrés sur le serveur de votre entreprise et visibles par les comptes de cette entreprise. Ils restent tant que l’entreprise ne les supprime pas ; votre domicile n’est jamais enregistré.',
  'Pour toute question sur vos données, contactez l’administrateur de votre entreprise.',
];

export function renderRgpd(root) {
  clear(root);
  const content = el('div', { className: 'sheet-scroll pl-scroll rgpd-scroll' }, PARAGRAPHES
    .map((texte) => el('p', { className: 'rgpd-paragraphe', text: texte })));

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
