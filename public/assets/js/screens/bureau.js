// V1.2 Design LG — écrans « bureau » de la fenêtre qui n'ont pas encore de
// contenu en V1.2 : En direct et Statistiques. Écrans vides propres, avec une
// phrase d'explication et aucune donnée (jamais de chiffres fictifs).
// « Points » rejoint le carnet des lieux au lot suivant du design.

import { clear, el } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { sectionTitle, sheetHeader } from '../ui/clarte.js';
import { apiRequest } from '../api.js';
import { SCREENS, setState } from '../state.js';
import { arreterEnDirect, demarrerEnDirect } from '../live-direct.js';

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

/** « Suivi en direct » (V1.3) : carte des tournées du jour + fenêtre d'avancement. */
export function renderEnDirect(root) {
  clear(root);
  const mapContainer = el('div', { className: 'lg-live-map', attrs: { 'aria-label': 'Carte des tournées du jour' } });
  const fenetre = el('div', { className: 'lg-live-window lg-window' });
  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [mapContainer, fenetre]);

  const header = sheetHeader({
    title: 'En direct',
    onClose: () => setState({ screen: SCREENS.PLANNING }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer le suivi en direct');

  const sheet = el('section', {
    className: 'sheet pl-sheet',
    attrs: { 'aria-label': 'Suivi en direct' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
  // Rafraîchissement toutes les 20 s, arrêté à la sortie de l'écran (app.js).
  demarrerEnDirect({ fenetre, mapContainer, onClickTour: null });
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

/** V1.2 Design LG — « Points » : carnet des lieux (places.list), en lecture seule. */
export function renderPoints(root) {
  clear(root);
  const content = el('div', { className: 'sheet-scroll pl-scroll' }, [
    el('p', { className: 'pl-set-note pl-set-note--center', text: 'Chargement des points…' }),
  ]);

  const header = sheetHeader({
    title: 'Points',
    onClose: () => setState({ screen: SCREENS.PLANNING }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer les points');

  const sheet = el('section', {
    className: 'sheet pl-sheet',
    attrs: { 'aria-label': 'Points de livraison' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);

  void (async () => {
    clear(content);
    let lieux = [];
    try {
      const data = await apiRequest('places.list', {});
      lieux = Array.isArray(data?.places) ? data.places : [];
    } catch {
      lieux = [];
    }
    if (lieux.length === 0) {
      content.append(el('p', {
        className: 'pl-set-note pl-set-note--center',
        text: 'Aucun point enregistré pour l’instant.',
      }));
      return;
    }
    content.append(sectionTitle('Carnet des points', `${lieux.length} point${lieux.length > 1 ? 's' : ''}`));
    const groupe = el('div', { className: 'pl-group' });
    for (const lieu of lieux) {
      const lignes = [lieu.telephone, lieu.email, lieu.informations]
        .filter((valeur) => typeof valeur === 'string' && valeur.trim() !== '');
      groupe.append(el('div', { className: 'pl-order lg-row' }, [
        el('div', { className: 'pl-order__body' }, [
          el('span', { className: 'pl-order__label', text: lieu.nom }),
          lieu.adresse ? el('span', { className: 'lg-second', text: lieu.adresse }) : null,
          ...lignes.map((valeur) => el('span', { className: 'lg-second', text: valeur })),
        ]),
      ]));
    }
    content.append(groupe);
  })();
}