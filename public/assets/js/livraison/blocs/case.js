// Bloc « case » : une confirmation à cocher (ex. coffre des bacs surveillés fermé, ou groupe de vérifications).

import { el } from '../../ui/dom.js';
import { actionApplicable } from '../regles.js';
import { iconeLv } from '../ui.js';
import { titreSection } from './commun.js';

const concernee = (action, unites) => !action.si_surveille || (unites || []).some((u) => u.surveille && u.statut !== 'manquant');

function ligne(action, coche, surChangement) {
  const champ = el('input', { attrs: { type: 'checkbox' } });
  champ.checked = coche;
  champ.addEventListener('change', () => surChangement(champ.checked));
  return el('label', { className: 'lv-row ph-case' }, [champ, el('span', { className: 'lv-grow', text: action.libelle })]);
}

function ligneBouton(action, coche, surChangement) {
  const boite = el('span', { className: `pe-case-box${coche ? ' is-on' : ''}` },
    coche ? [iconeLv('check', { taille: 14, couleur: '#fff', epaisseur: 3.2 })] : []);
  const btn = el('button', {
    type: 'button',
    className: 'lv-row pe-case-row',
    attrs: { role: 'checkbox', 'aria-checked': String(coche) },
    on: {
      click: () => {
        const nv = btn.getAttribute('aria-checked') !== 'true';
        btn.setAttribute('aria-checked', String(nv));
        boite.classList.toggle('is-on', nv);
        boite.replaceChildren(...(nv ? [iconeLv('check', { taille: 14, couleur: '#fff', epaisseur: 3.2 })] : []));
        surChangement(nv);
      },
    },
  }, [boite, el('span', { className: 'lv-grow pe-case-txt', text: action.libelle })]);
  return btn;
}

export default {
  type: 'case',

  satisfait(action, reponse, contexte) {
    return !concernee(action, contexte?.unites) || reponse?.coche === true;
  },

  libelleRestant(action, contexte) {
    const { etape, liv } = contexte;
    const unites = contexte.colisDuPoint?.() ?? [];
    const manquantes = (etape?.actions || []).filter((a) => a.bloc === 'case'
      && a.obligatoire
      && actionApplicable(a, liv.reponses)
      && concernee(a, unites)
      && liv.reponses?.[etape.code]?.[a.code]?.coche !== true).length;
    if (!manquantes) return null;
    return `${manquantes} case${manquantes > 1 ? 's' : ''} à cocher`;
  },

  rendre(action, contexte) {
    const { etape, liv, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, majBoutonsPied } = contexte;
    const rep = reponseEtape(etape.code);
    return el('div', { className: 'lv-card co-carte' }, [ligne(action, rep[action.code]?.coche === true, (coche) => {
      rep[action.code] = { coche, le: new Date().toISOString() };
      invaliderSiModifiee?.(etape.code);
      void sauverLivraisonLocale(liv);
      majBoutonsPied();
    })]);
  },

  /** Rend un groupe de cases consécutives dans une seule carte sous un titre commun (S10). */
  rendreGroupe(actions, contexte) {
    const { etape, liv, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, majBoutonsPied } = contexte;
    const rep = reponseEtape(etape.code);
    const frag = document.createDocumentFragment();
    const obligatoire = actions.some((a) => a.obligatoire);
    const titre = (actions[0]?.titre_groupe || (etape.regle === 'ouverture' ? 'AVANT DE COMMENCER' : 'VÉRIFICATIONS')).toLocaleUpperCase('fr-FR');
    frag.append(titreSection(titre, obligatoire ? 'Obligatoire' : ''));
    frag.append(el('div', { className: 'lv-card co-carte' }, actions.map((action) => ligneBouton(
      action,
      rep[action.code]?.coche === true,
      (coche) => {
        rep[action.code] = { coche, le: new Date().toISOString() };
        invaliderSiModifiee?.(etape.code);
        void sauverLivraisonLocale(liv);
        majBoutonsPied();
      },
    ))));
    return frag;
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
