// Bloc « reprises » : bacs vides et retours repris sur place (jamais exigé).

import { el } from '../../ui/dom.js';
import { libelleTypePoint } from '../../activite-config.js';
import { compteur, iconeLv } from '../ui.js';
import { ouvrirScannerSerie } from '../scan.js';
import { duLieu } from '../zones.js';
import { titreSection } from './commun.js';

const lire = (reponse) => ({ vides: Number(reponse?.vides) || 0, retours: Array.isArray(reponse?.retours) ? reponse.retours : [] });

export function texteReprises(reponse) {
  const { vides, retours } = lire(reponse);
  if (!vides && !retours.length) return 'Rien';
  return `${vides} vide${vides > 1 ? 's' : ''}, ${retours.length} retour${retours.length > 1 ? 's' : ''}`;
}

export default {
  type: 'reprises',

  satisfait() {
    return true;
  },

  rendre(action, contexte) {
    const { etape, liv, arret, reponseEtape, sauverLivraisonLocale, redessiner } = contexte;
    const rep = reponseEtape(etape.code);
    const etat = () => lire(rep[action.code]);
    const ecrire = (maj) => {
      rep[action.code] = { ...etat(), ...maj };
      void sauverLivraisonLocale(liv);
    };
    const nomType = libelleTypePoint(arret.type);
    const du = duLieu(nomType).toLocaleLowerCase('fr-FR').replace(/(^de l’)(.)/, (m, a, b) => a + b);
    const nb = etat().retours.length;
    const frag = document.createDocumentFragment();
    frag.append(titreSection(`REPRIS À ${duLieu(nomType).replace(/^DE /, '').replace(/^DU /, 'LA ')}`));
    frag.append(el('div', { className: 'lv-card co-carte' }, [
      el('div', { className: 'lv-row' }, [
        el('span', { className: 'lv-grow', text: 'Bacs vides' }),
        compteur(etat().vides, { min: 0, surChange: (v) => ecrire({ vides: v }) }),
      ]),
      el('button', {
        type: 'button', className: 'lv-row ph-retours',
        on: {
          click: async () => {
            await ouvrirScannerSerie({
              titre: 'Scanner les retours',
              compteur: () => `${etat().retours.length}`,
              surCode: async (code) => {
                if (etat().retours.includes(code)) return { ton: 'alerte', titre: 'Déjà repris', pastille: 'deja' };
                ecrire({ retours: [...etat().retours, code] });
                return { ton: 'ok', titre: 'Retour repris' };
              },
            });
            redessiner();
          },
        },
      }, [
        el('span', { className: 'lv-grow' }, [
          el('span', { className: 'co-bloc', text: `Retours ${du}` }),
          el('span', { className: 'lv-sub co-bloc', text: 'Scannez chaque bac repris' }),
        ]),
        el('span', { className: 'lv-tag t-n', text: `${nb} bac${nb > 1 ? 's' : ''}` }),
        iconeLv('scanner', { taille: 18, couleur: '#1C1C1E' }),
      ]),
      ...etat().retours.map((code) => el('div', { className: 'lv-row' }, [
        el('span', { className: 'lv-grow co-code', text: code }),
        el('button', {
          type: 'button', className: 'co-lien', text: 'Retirer', attrs: { 'aria-label': `Retirer le retour ${code}` },
          on: { click: () => { ecrire({ retours: etat().retours.filter((c) => c !== code) }); redessiner(); } },
        }),
      ])),
    ]));
    return frag;
  },

  /** Ligne « Repris » de la clôture. */
  lignesResume(action, contexte) {
    const texte = texteReprises(contexte.liv.reponses?.[contexte.etapeAction.code]?.[action.code]);
    return [el('div', { className: 'lv-row' }, [el('b', { className: 'lv-grow', text: 'Repris' }), el('span', { text: texte })])];
  },

  fiche(action, donnees, support) {
    if (support !== 'preuve' || !donnees.reponse) return null;
    const { vides, retours } = lire(donnees.reponse);
    if (!vides && !retours.length) return null;
    return { genre: 'reprises', libelle: action.libelle, valeur: texteReprises(donnees.reponse), retours };
  },
};
