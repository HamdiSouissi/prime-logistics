// Bloc « scelles » : l'état du scellé de chaque bac de l'arrêt.

import { el } from '../../ui/dom.js';
import { enteteFeuille, fermerFeuille, iconeLv, ouvrirFeuille } from '../ui.js';
import { completerUnite } from '../unites.js';
import { bacSaisi, sansBac, tagZone } from '../zones.js';
import { ligneRadio, titreSection } from './commun.js';

export const LIBELLES_SCELLE = { intact: 'Intact', rompu: 'Rompu', absent: 'Absent' };
const DECISIONS = [['refuse', 'Bac refusé', 'Il repart au dépôt'], ['accepte', 'Bac accepté avec signalement', 'Le bureau est prévenu dès l’envoi.']];

const complet = (bac) => Boolean(bac && LIBELLES_SCELLE[bac.etat]
  && (bac.etat === 'intact' || (String(bac.note ?? '').trim() && bac.decision)));

const concernes = (unites) => (unites || []).filter((u) => u.statut !== 'manquant');

const restants = (reponse, unites) => concernes(unites).filter((u) => !complet(bacSaisi(reponse?.bacs, u))).length;

async function noter(contexte, action, unite, champs) {
  const { etape, liv, tour, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, redessiner } = contexte;
  const rep = reponseEtape(etape.code);
  const actuels = rep[action.code]?.bacs ?? {};
  // L'identifiant d'un signalement déjà envoyé survit à la correction.
  const { signalement_id, releve_le, envoi } = bacSaisi(actuels, unite) ?? {};
  const bacs = sansBac(actuels, unite);
  bacs[unite.id] = { ...champs, code: unite.code, ...(signalement_id ? { signalement_id, releve_le, envoi } : {}) };
  rep[action.code] = { ...(rep[action.code] ?? {}), bacs };
  await completerUnite(tour, unite, { scelle_arrivee: champs.etat });
  await contexte.appliquerRefus();
  invaliderSiModifiee(etape.code);
  await sauverLivraisonLocale(liv);
  redessiner();
}

/** Feuille d'un scellé : intact, rompu ou absent, avec note et décision. */
function ouvrirFeuilleScelle(contexte, action, unite) {
  const actuel = bacSaisi(contexte.reponseEtape(contexte.etape.code)[action.code]?.bacs, unite) ?? {};
  let etat = actuel.etat ?? null;
  let note = actuel.note ?? '';
  let decision = actuel.decision ?? null;
  let modale = null;
  const corps = el('div', { className: 'lv-body' });
  const bouton = el('button', {
    type: 'button', className: 'lv-pill off co-pill', text: 'Enregistrer',
    on: {
      click: async () => {
        const champs = etat === 'intact' ? { etat } : { etat, note: note.trim().slice(0, 200), decision };
        if (!complet(champs)) return;
        fermerFeuille(modale);
        await noter(contexte, action, unite, champs);
      },
    },
  });
  const majBouton = () => {
    const pret = complet({ etat, note, decision });
    bouton.className = `lv-pill co-pill ${pret ? 'k' : 'off'}`;
    bouton.disabled = !pret;
  };
  const rendre = () => {
    const blocs = [el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': 'État du scellé' } },
      Object.entries(LIBELLES_SCELLE).map(([code, libelle]) => ligneRadio(libelle, null, etat === code, () => { etat = code; rendre(); })))];
    if (etat && etat !== 'intact') {
      const champ = el('input', { className: 'co-champ', attrs: { type: 'text', maxlength: '200' } });
      champ.value = note;
      champ.addEventListener('input', () => { note = champ.value; majBouton(); });
      blocs.push(el('label', { className: 'co-bloc' }, [titreSection('QUE S’EST-IL PASSÉ ?', 'Obligatoire'), champ]));
      blocs.push(titreSection('DÉCISION', 'Obligatoire'));
      blocs.push(el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': 'Décision' } },
        DECISIONS.map(([code, libelle, detail]) => ligneRadio(libelle, detail, decision === code, () => { decision = code; rendre(); }))));
    }
    corps.replaceChildren(...blocs);
    majBouton();
  };
  rendre();
  const titre = `Scellé · ${unite.code}`;
  modale = ouvrirFeuille([
    enteteFeuille(titre, { fermer: () => modale && fermerFeuille(modale) }),
    corps,
    el('div', { className: 'lv-foot' }, [bouton]),
  ], { label: titre, fermable: true });
  modale.sheet.classList.add('co-feuille');
}

/** Appui = « Intact » ; appui long ou menu de la ligne = rompu ou absent. */
function ligne(contexte, action, unite, bac) {
  let minuterie = 0;
  let long = false;
  const annuler = () => window.clearTimeout(minuterie);
  const defaut = bac && bac.etat !== 'intact';
  const rangee = el('button', {
    type: 'button',
    className: 'lv-row ph-scelle__ligne',
    attrs: { 'aria-label': `Bac ${unite.code} : ${bac ? `scellé ${LIBELLES_SCELLE[bac.etat].toLocaleLowerCase('fr-FR')}` : 'marquer le scellé intact'}` },
    on: {
      click: () => {
        if (long) { long = false; return; }
        if (defaut) ouvrirFeuilleScelle(contexte, action, unite);
        else if (!bac) void noter(contexte, action, unite, { etat: 'intact' });
      },
      pointerdown: () => {
        long = false;
        minuterie = window.setTimeout(() => { long = true; ouvrirFeuilleScelle(contexte, action, unite); }, 550);
      },
      pointerup: annuler,
      pointerleave: annuler,
      pointercancel: annuler,
      contextmenu: (e) => e.preventDefault(),
    },
  }, [
    el('span', { className: 'lv-grow co-code', text: unite.code }),
    tagZone(contexte.def, unite),
    el('span', {
      className: `lv-tag ${!bac ? 't-o' : defaut ? 't-r' : 't-g'}`,
      text: bac ? LIBELLES_SCELLE[bac.etat] : 'À vérifier',
    }),
  ]);
  return el('div', { className: 'ph-scelle' }, [
    rangee,
    el('button', {
      type: 'button', className: 'ph-scelle__menu',
      attrs: { 'aria-label': `Scellé rompu ou absent · bac ${unite.code}` },
      on: { click: () => ouvrirFeuilleScelle(contexte, action, unite) },
    }, [iconeLv('chevron-droit', { taille: 13, couleur: '#8A8A8E' })]),
  ]);
}

export default {
  type: 'scelles',

  satisfait(action, reponse, contexte) {
    return restants(reponse, contexte?.unites) === 0;
  },

  rendre(action, contexte) {
    const bacs = concernes(contexte.colisDuPoint());
    const reponse = contexte.reponseEtape(contexte.etape.code)[action.code];
    const frag = document.createDocumentFragment();
    frag.append(titreSection('SCELLÉS', `${bacs.length - restants(reponse, bacs)} sur ${bacs.length}`));
    frag.append(el('div', { className: 'lv-card co-carte' }, bacs.map((u) => ligne(contexte, action, u, bacSaisi(reponse?.bacs, u)))));
    return frag;
  },

  libelleManque(action, contexte) {
    const nb = restants(contexte.reponseEtape(contexte.etape.code)[action.code], contexte.colisDuPoint());
    return nb > 0 ? `${nb} scellé${nb > 1 ? 's' : ''} à vérifier` : null;
  },

  /** Fiche : une ligne par scellé vérifié (table des bacs). */
  fiche(action, donnees, support) {
    if (support !== 'preuve' || !donnees.reponse?.bacs) return null;
    return { genre: 'scelles', bacs: donnees.reponse.bacs };
  },
};
