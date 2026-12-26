// Bloc « attente » : de l'arrivée sur le site au début du déchargement.

import { el } from '../../ui/dom.js';

/** Minutes d'attente ; sans début de déchargement, jusqu'à maintenant. */
export function minutesAttente(liv, reponse) {
  const arrivee = Date.parse(liv?.ouverte_le ?? '');
  const debut = reponse?.debut_le ? Date.parse(reponse.debut_le) : Date.now();
  return Number.isFinite(arrivee) && Number.isFinite(debut) ? Math.max(0, Math.floor((debut - arrivee) / 60000)) : 0;
}

/** « 26 min », « 1 h 14 ». */
export function formaterDuree(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** Attente enregistrée d'une livraison, ou null avant le début du déchargement. */
export function attenteDe(definition, liv) {
  for (const etape of definition?.etapes ?? []) {
    const action = (etape.actions ?? []).find((a) => a.bloc === 'attente');
    if (!action) continue;
    const reponse = liv?.reponses?.[etape.code]?.[action.code];
    return reponse?.debut_le ? { minutes: minutesAttente(liv, reponse), action, reponse } : null;
  }
  return null;
}

function masquee(action, contexte) {
  const condition = action.cache_si;
  if (action.affiche === false) return true;
  if (!condition) return false;
  return (condition.valeurs ?? []).includes(contexte.liv.reponses?.[contexte.etape.code]?.[condition.action]?.valeur);
}

export default {
  type: 'attente',

  satisfait() {
    return true;
  },

  /** Première validation de l'étape : le début du déchargement, qui ne change plus ensuite. */
  avantValidation(action, contexte) {
    const rep = contexte.reponseEtape(contexte.etape.code);
    if (!rep[action.code]?.debut_le) rep[action.code] = { debut_le: new Date().toISOString() };
  },

  rendre(action, contexte) {
    if (masquee(action, contexte)) return document.createDocumentFragment();
    const { liv, etape } = contexte;
    const reponse = () => liv.reponses?.[etape.code]?.[action.code];
    const valeur = el('strong', { className: 'pa-attente__temps', text: formaterDuree(minutesAttente(liv, reponse())) });
    const carte = el('div', { className: 'lv-card pa-attente', attrs: { role: 'timer' } }, [
      el('span', { className: 'lv-sub', text: 'Attente depuis l’arrivée' }),
      valeur,
      el('span', { className: 'lv-sub', text: 'Comptée jusqu’au début du déchargement' }),
    ]);
    if (!reponse()?.debut_le) {
      const maj = () => { valeur.textContent = formaterDuree(minutesAttente(liv, reponse())); };
      let affichee = false;
      const arreter = () => {
        window.clearInterval(minuterie);
        document.removeEventListener('visibilitychange', maj);
      };
      // S'arrête quand la carte quitte l'écran (feuille fermée ou redessinée).
      const minuterie = window.setInterval(() => {
        if (carte.isConnected) { affichee = true; maj(); return; }
        if (affichee) arreter();
      }, 5000);
      window.setTimeout(() => { affichee = carte.isConnected; if (!affichee) arreter(); }, 1000);
      document.addEventListener('visibilitychange', maj);
    }
    return carte;
  },

  fiche(action, { liv, etape }, support) {
    if (support !== 'preuve' || !action.sur_fiche) return null;
    const reponse = liv.reponses?.[etape.code]?.[action.code];
    return reponse?.debut_le ? { genre: 'attente', minutes: minutesAttente(liv, reponse), debut: reponse.debut_le } : null;
  },
};
