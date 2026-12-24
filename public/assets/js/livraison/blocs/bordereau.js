// V1.7.0.5 — Bloc « bordereau » : aucune saisie terrain, porte les réglages
// d'envoi du bordereau de collecte (`envoi_email`, `photos_pdf`).

export default {
  type: 'bordereau',

  satisfait() {
    return true;
  },

  rendre() {
    return document.createDocumentFragment();
  },

  resumer() {
    return null;
  },

  fiche() {
    return null;
  },
};
