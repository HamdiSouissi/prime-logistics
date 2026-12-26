// Bloc « texte » : champ libre d'une ligne (avec puces unités pour défaut, ou format e-mail).

import { el } from '../../ui/dom.js';
import { estUniteFaite } from '../../activite-config.js';
import { titreSection } from './commun.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Libellé du champ de précision, selon le mode choisi (jamais un choix « question »). */
function libellePrecision(contexte, etapeDef, action) {
  const { reponseEtape } = contexte;
  const mode = (etapeDef.actions || []).find((a) => a.bloc === 'choix' && !a.emplacement);
  const valeur = mode ? reponseEtape(etapeDef.code)[mode.code]?.valeur : null;
  return {
    voisin: 'NOM DU VOISIN ET ÉTAGE', relais: 'NOM DU POINT RELAIS', lieu_sur: 'ENDROIT EXACT',
  }[valeur] ?? action.libelle;
}

export default {
  type: 'texte',

  satisfait(action, reponse) {
    const val = String(reponse?.texte ?? '').trim();
    if (action.format === 'email') {
      if (!val) return !action.obligatoire;
      return EMAIL_RE.test(val);
    }
    return val !== '';
  },

  rendre(action, contexte) {
    const { etape: etapeDef, liv, arret, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, majBoutonsPied, cartes } = contexte;
    const rep = reponseEtape(etapeDef.code);
    const estEmail = action.format === 'email';
    const champ = el('input', {
      attrs: {
        type: estEmail ? 'email' : 'text',
        maxlength: estEmail ? '160' : '120',
        'aria-label': action.libelle,
        ...(estEmail
          ? { inputmode: 'email', autocomplete: 'email', placeholder: 'expediteur@exemple.fr' }
          : (action.exemple ? { placeholder: action.exemple } : {})),
      },
    });
    // Réceptionnaire du récapitulatif : propose le nom déjà saisi pour un bac surveillé.
    if (action.emplacement === 'resume' && action.titre && !rep[action.code]) {
      const nom = Object.values(liv.reponses ?? {}).flatMap((r) => Object.values(r ?? {}))
        .flatMap((r) => Object.values(r?.bacs ?? {})).map((b) => b?.nom).find(Boolean);
      if (nom) rep[action.code] = { texte: nom };
    }
    // E-mail du bordereau : prérempli depuis la demande, sinon le point (une seule fois).
    if (estEmail && rep[action.code] === undefined) {
      const defautEmail = String(arret?.demande_email || arret?.email || '').trim();
      if (defautEmail) rep[action.code] = { texte: defautEmail };
    }
    champ.value = rep[action.code]?.texte ?? '';
    const erreurEl = estEmail ? el('div', { className: 'en-erreur-champ' }) : null;
    const majErreur = () => {
      if (!erreurEl) return;
      const v = champ.value.trim();
      erreurEl.textContent = v && !EMAIL_RE.test(v) ? 'Adresse e-mail invalide (videz le champ pour continuer sans e-mail).' : '';
    };
    majErreur();

    const enregistrer = () => {
      const texte = champ.value.trim().slice(0, estEmail ? 160 : 120);
      if (texte) rep[action.code] = { texte };
      else rep[action.code] = { texte: '' };
      if (!estEmail && !texte) delete rep[action.code];
      if (action.role === 'nom') {
        liv.responsable_nom = texte || null;
      }
      majErreur();
      invaliderSiModifiee(etapeDef.code);
      void sauverLivraisonLocale(liv);
      majBoutonsPied();
    };
    champ.addEventListener('input', enregistrer);

    // Puces d'unités enlevées au-dessus du champ « Qu'est-ce qui est abîmé ? » (E4).
    let puces = null;
    if (action.puces_unites && typeof contexte.colisDuPoint === 'function') {
      const enlevees = contexte.colisDuPoint().filter((u) => estUniteFaite(u));
      if (enlevees.length) {
        puces = el('div', { className: 'en-puces-unites' }, enlevees.map((u) => el('button', {
          type: 'button',
          className: 'lv-chip co-chip en-puce-code',
          text: u.code,
          on: {
            click: () => {
              const sep = champ.value.trim() ? (champ.value.trim().endsWith(';') ? ' ' : ' ; ') : '';
              champ.value = `${champ.value.trim()}${sep}${u.code} : `;
              champ.focus();
              enregistrer();
            },
          },
        })));
      }
    }

    const frag = document.createDocumentFragment();
    if (cartes) {
      champ.className = 'co-champ';
      frag.append(el('label', { className: 'co-bloc' }, [
        titreSection(
          action.titre ?? ((action.emplacement === 'resume' || action.bloc_id) ? action.libelle.toLocaleUpperCase('fr-FR') : libellePrecision(contexte, etapeDef, action)),
          action.obligatoire ? 'Obligatoire' : 'Facultatif',
        ),
        puces,
        champ,
        erreurEl,
      ]));
      if (estEmail) {
        frag.append(el('div', { className: 'lv-sub en-note-bordereau', text: 'Le bordereau PDF part après la signature, dès qu’il y a du réseau.' }));
      }
    } else {
      frag.append(el('div', { className: 'lv-cap' }, [el('span', { text: action.libelle })]));
      if (puces) frag.append(puces);
      frag.append(el('label', { className: 'lv-field', style: { flex: 'none' } }, [champ]));
      if (erreurEl) frag.append(erreurEl);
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
