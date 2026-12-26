// Bloc « quai » : numéro du quai, et les heures d'arrivée et de mise à quai.

import { el } from '../../ui/dom.js';
import { formaterHeure, iconeLv } from '../ui.js';
import { titreSection } from './commun.js';

const numeroDe = (reponse) => String(reponse?.numero ?? '').trim();

export default {
  type: 'quai',

  satisfait(action, reponse) {
    const numero = numeroDe(reponse);
    return numero !== '' && numero.length <= 10;
  },

  rendre(action, contexte) {
    const { etape, liv, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, majBoutonsPied } = contexte;
    const rep = reponseEtape(etape.code);
    const champ = el('input', { attrs: { type: 'text', maxlength: '10', autocomplete: 'off', 'aria-label': action.libelle } });
    champ.value = rep[action.code]?.numero ?? '';
    const heureQuai = el('b', { text: rep[action.code]?.le ? formaterHeure(rep[action.code].le) : '—' });
    champ.addEventListener('input', () => {
      const numero = champ.value.trim().slice(0, 10);
      // L'heure de la première saisie reste, même si le numéro est corrigé.
      const le = rep[action.code]?.le ?? (numero ? new Date().toISOString() : null);
      rep[action.code] = { numero, le };
      heureQuai.textContent = le ? formaterHeure(le) : '—';
      invaliderSiModifiee(etape.code);
      void sauverLivraisonLocale(liv);
      majBoutonsPied();
    });
    const heure = (libelle, valeur) => el('div', { className: 'lv-row' }, [el('span', { className: 'lv-grow pa-fort', text: libelle }), valeur]);
    const frag = document.createDocumentFragment();
    frag.append(
      titreSection('NUMÉRO DE QUAI', action.obligatoire ? 'Obligatoire' : ''),
      el('label', { className: 'pa-quai' }, [iconeLv('entrepot', { taille: 26, couleur: '#545458' }), champ]),
      el('div', { className: 'lv-card co-carte' }, [
        heure('Arrivé sur le site', el('b', { text: formaterHeure(liv.ouverte_le) })),
        heure('À quai', heureQuai),
      ]),
    );
    return frag;
  },

  fiche(action, { liv, etape }, support) {
    if (support !== 'preuve') return null;
    const reponse = liv.reponses?.[etape.code]?.[action.code];
    return numeroDe(reponse) ? { genre: 'quai', numero: numeroDe(reponse), le: reponse.le ?? null } : null;
  },
};
