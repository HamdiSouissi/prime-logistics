// Bloc « case » : une confirmation à cocher (ex. coffre des bacs surveillés fermé).

import { el } from '../../ui/dom.js';

const concernee = (action, unites) => !action.si_surveille || (unites || []).some((u) => u.surveille && u.statut !== 'manquant');

function ligne(action, coche, surChangement) {
  const champ = el('input', { attrs: { type: 'checkbox' } });
  champ.checked = coche;
  champ.addEventListener('change', () => surChangement(champ.checked));
  return el('label', { className: 'lv-row ph-case' }, [champ, el('span', { className: 'lv-grow', text: action.libelle })]);
}

export default {
  type: 'case',

  satisfait(action, reponse, contexte) {
    return !concernee(action, contexte?.unites) || reponse?.coche === true;
  },

  rendre(action, contexte) {
    const { etape, liv, reponseEtape, sauverLivraisonLocale, majBoutonsPied } = contexte;
    const rep = reponseEtape(etape.code);
    return el('div', { className: 'lv-card co-carte' }, [ligne(action, rep[action.code]?.coche === true, (coche) => {
      rep[action.code] = { coche, le: new Date().toISOString() };
      void sauverLivraisonLocale(liv);
      majBoutonsPied();
    })]);
  },

  vueChargement(action, contexte) {
    const { ch, sauver, majPied } = contexte;
    const unites = contexte.unites();
    if (!concernee(action, unites)) return { cle: action.code, complet: true, reste: null };
    const faite = () => ch.reponses?.[action.code]?.coche === true;
    const rangee = ligne(action, faite(), (coche) => {
      ch.reponses = { ...(ch.reponses || {}), [action.code]: { coche, le: new Date().toISOString() } };
      void sauver();
      majPied();
    });
    return {
      cle: action.code,
      complet: faite(),
      reste: faite() ? null : action.libelle.toLocaleLowerCase('fr-FR'),
      // La case rejoint la carte « Camion » quand elle existe.
      avant: () => {
        if (!contexte.carteCamion) return [el('div', { className: 'lv-card co-carte' }, [rangee])];
        contexte.carteCamion.append(rangee);
        return [];
      },
    };
  },

  fiche(action, donnees, support) {
    if (support !== 'preuve' || donnees.reponse?.coche !== true) return null;
    return { genre: 'case', libelle: action.libelle };
  },
};
