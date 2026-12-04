// V1.2 Design LG — écrans « bureau » de la fenêtre qui n'ont pas encore de
// contenu en V1.2 : En direct et Statistiques. Écrans vides propres, avec une
// phrase d'explication et aucune donnée (jamais de chiffres fictifs).
// « Points » rejoint le carnet des lieux au lot suivant du design.

import { clear, el } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { sheetHeader } from '../ui/clarte.js';
import { setState } from '../state.js';

/** Un écran vide de la fenêtre : barre de titre + encadré d'explication. */
function renderEcranVide(root, { aria, titre, encadre, explication }) {
  clear(root);
  const content = el('div', { className: 'sheet-scroll pl-scroll' }, [
    el('div', { className: 'pl-group lg-card' }, [
      el('div', { className: 'pl-order lg-row' }, [
        el('div', { className: 'pl-order__body' }, [
          el('span', { className: 'pl-order__label', text: encadre }),
          el('span', { className: 'lg-second', text: explication }),
        ]),
      ]),
    ]),
  ]);

  const header = sheetHeader({
    title: titre,
    onClose: () => setState({ screen: SCREENS.PLANNING }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', `Fermer ${titre.toLowerCase()}`);

  const sheet = el('section', {
    className: 'sheet pl-sheet',
    attrs: { 'aria-label': aria },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}

/** « Suivi en direct » : arrive en V1.3. */
export function renderEnDirect(root) {
  renderEcranVide(root, {
    aria: 'Suivi en direct',
    titre: 'En direct',
    encadre: 'Suivi en direct — arrive en V1.3',
    explication: 'Les tournées en cours, la progression des livraisons et les retards s’afficheront ici.',
  });
}

/** « Statistiques » : arrivent en V1.4. */
export function renderStatistiques(root) {
  renderEcranVide(root, {
    aria: 'Statistiques',
    titre: 'Statistiques',
    encadre: 'Statistiques — arrivent en V1.4',
    explication: 'Ponctualité, durées et recommandations s’afficheront ici, calculées sur votre historique réel.',
  });
}

/** « Points » : carnet des lieux (écran complet au lot 3 du design). */
export function renderPoints(root) {
  renderEcranVide(root, {
    aria: 'Points de livraison',
    titre: 'Points',
    encadre: 'Carnet des points — dans cette version',
    explication: 'La liste de vos lieux, avec nom, téléphone, e-mail et informations, s’affichera ici.',
  });
}