// Sous-page Réglages « Partager l'application » (chauffeur).
import { clear, el } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { sheetHeader } from '../ui/clarte.js';
import { estBureau } from '../liquid-glass.js';
import { SCREENS, setState } from '../state.js';
import { construireContenuPartage } from '../share.js';

export function renderShare(root) {
  clear(root);
  const content = el('div', { className: 'sheet-scroll pl-scroll share-scroll' });
  void construireContenuPartage(content);

  const header = sheetHeader({
    title: 'Partager l’application',
    onClose: estBureau() ? null : () => setState({ screen: SCREENS.SETTINGS }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer Partager l’application');

  const sheet = el('section', {
    className: 'sheet share-sheet pl-sheet',
    attrs: { 'aria-label': 'Partager l’application' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
