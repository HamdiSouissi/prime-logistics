// Bloc « texte » : champ libre d'une ligne.

import { el } from '../../ui/dom.js';
import { titreSection } from './commun.js';

/** Libellé du champ de précision, selon le mode choisi. */
function libellePrecision(contexte, etapeDef, action) {
  const { reponseEtape } = contexte;
  const mode = (etapeDef.actions || []).find((a) => a.bloc === 'choix');
  const valeur = mode ? reponseEtape(etapeDef.code)[mode.code]?.valeur : null;
  return {
    voisin: 'NOM DU VOISIN ET ÉTAGE', relais: 'NOM DU POINT RELAIS', lieu_sur: 'ENDROIT EXACT',
  }[valeur] ?? action.libelle;
}

export default {
  type: 'texte',

  satisfait(action, reponse) {
    return String(reponse?.texte ?? '').trim() !== '';
  },

  rendre(action, contexte) {
    const { etape: etapeDef, liv, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, majBoutonsPied, cartes } = contexte;
    const rep = reponseEtape(etapeDef.code);
    const champ = el('input', { attrs: { type: 'text', maxlength: '120', 'aria-label': action.libelle } });
    // Réceptionnaire du récapitulatif : propose le nom déjà saisi pour un bac surveillé.
    if (action.emplacement === 'resume' && action.titre && !rep[action.code]) {
      const nom = Object.values(liv.reponses ?? {}).flatMap((r) => Object.values(r ?? {}))
        .flatMap((r) => Object.values(r?.bacs ?? {})).map((b) => b?.nom).find(Boolean);
      if (nom) rep[action.code] = { texte: nom };
    }
    champ.value = rep[action.code]?.texte ?? '';
    champ.addEventListener('input', () => {
      const texte = champ.value.trim().slice(0, 120);
      if (texte) rep[action.code] = { texte };
      else delete rep[action.code];
      invaliderSiModifiee(etapeDef.code);
      void sauverLivraisonLocale(liv);
      majBoutonsPied();
    });
    const frag = document.createDocumentFragment();
    if (cartes) {
      champ.className = 'co-champ';
      frag.append(el('label', { className: 'co-bloc' }, [
        titreSection(action.titre ?? (action.emplacement === 'resume' ? action.libelle.toLocaleUpperCase('fr-FR') : libellePrecision(contexte, etapeDef, action)), action.obligatoire ? 'Obligatoire' : ''),
        champ,
      ]));
    } else {
      frag.append(el('div', { className: 'lv-cap' }, [el('span', { text: action.libelle })]));
      frag.append(el('label', { className: 'lv-field', style: { flex: 'none' } }, [champ]));
    }
    return frag;
  },


  /** Fiche : la précision saisie avant la clôture. */
  fiche(action, { liv, etape }, support) {
    if (support !== 'remise' || etape.regle === 'cloture') return null;
    const texte = liv.reponses?.[etape.code]?.[action.code]?.texte;
    return texte ? { precision: String(texte) } : null;
  },
};
