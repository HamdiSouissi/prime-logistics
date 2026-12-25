// Bloc « choix » : liste à choix unique (mode de remise).

import { el } from '../../ui/dom.js';
import { confirmerAction, formaterHeure, iconeLv } from '../ui.js';
import { actionApplicable } from '../regles.js';
import { ligneRadio, mediasUrls, modulePhoto, titreSection } from './commun.js';

/** Modes de remise qui demandent un nom et une signature à la clôture. */
function modeAvecSignature(def, code) {
  return (def.etapes || []).some((e) => (e.actions || []).some((a) => a.bloc === 'signature' && a.si?.valeurs?.includes(code)));
}

/** Une option ouvre-t-elle un autre bloc obligatoire (condition « si ») ? */
function optionOuvreObligatoire(def, etapeCode, actionCode, optionCode) {
  return (def.etapes || []).some((e) => (e.actions || []).some((a) => a.obligatoire
    && a.si?.etape === etapeCode && a.si?.action === actionCode
    && Array.isArray(a.si?.valeurs) && a.si.valeurs.includes(optionCode)));
}

/** Une réponse d'action contient-elle une saisie ou une preuve à effacer ? */
function reponseRemplie(reponse) {
  if (!reponse || typeof reponse !== 'object') return false;
  if (reponse.media_id || reponse.coche === true || reponse.aucun === true) return true;
  if (String(reponse.texte ?? reponse.numero ?? reponse.valeur ?? '').trim() !== '') return true;
  if (reponse.lignes && typeof reponse.lignes === 'object' && Object.keys(reponse.lignes).length > 0) return true;
  if (reponse.palettes && typeof reponse.palettes === 'object' && Object.keys(reponse.palettes).length > 0) return true;
  return false;
}

/** Tous les identifiants de photos portés par une réponse (photo simple, mesure, réserves…). */
function mediasDeReponse(reponse) {
  const ids = [];
  if (!reponse || typeof reponse !== 'object') return ids;
  if (typeof reponse.media_id === 'string' && reponse.media_id) ids.push(reponse.media_id);
  if (reponse.palettes && typeof reponse.palettes === 'object') {
    for (const r of Object.values(reponse.palettes)) {
      if (typeof r?.media_id === 'string' && r.media_id) ids.push(r.media_id);
    }
  }
  return ids;
}

/** Changer de réponse efface toutes les réponses et photos des actions devenues inapplicables. */
async function choisirOption(contexte, etapeDef, action, code) {
  const { liv, def, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, redessiner: dessiner } = contexte;
  const rep = reponseEtape(etapeDef.code);
  if (rep[action.code]?.valeur === code) return;
  const essai = { ...liv.reponses, [etapeDef.code]: { ...rep, [action.code]: { valeur: code } } };
  const perimees = [];
  for (const e of def.etapes || []) {
    for (const a of e.actions || []) {
      const reponse = liv.reponses?.[e.code]?.[a.code];
      if (a.si && reponseRemplie(reponse) && !actionApplicable(a, essai)) {
        perimees.push({ etape: e.code, action: a, reponse });
      }
    }
  }
  if (perimees.length) {
    const estQuestion = action.emplacement === 'question';
    const oui = await confirmerAction({
      titre: action.confirmation?.titre ?? (estQuestion ? 'Changer de réponse ?' : 'Changer de mode ?'),
      texte: action.confirmation?.texte ?? (estQuestion
        ? 'Changer de réponse efface les réponses et photos déjà saisies qui en dépendent.'
        : 'Changer de mode efface la photo ou le nom déjà saisi.'),
      labelConfirmer: 'Changer',
    });
    if (!oui) return;
  }
  rep[action.code] = { valeur: code };
  const modPhoto = perimees.length && !contexte.modeEssai ? await modulePhoto() : null;
  for (const perimee of perimees) {
    if (liv.reponses?.[perimee.etape]) {
      delete liv.reponses[perimee.etape][perimee.action.code];
    }
    for (const mediaId of mediasDeReponse(perimee.reponse)) {
      liv.medias = (liv.medias ?? []).filter((m) => m.id !== mediaId);
      mediasUrls.delete(mediaId);
      await modPhoto?.supprimerPhotoLocale?.(mediaId);
    }
  }
  for (const e of def.etapes || []) invaliderSiModifiee(e.code);
  await sauverLivraisonLocale(liv);
  dessiner();
}

/** Clôture avec colis : le mode de remise choisi, et « Modifier » pour revenir à l'étape. */
function carteModeRemise(contexte) {
  const { liv, def, trouverMedia, aller } = contexte;
  for (const etape of def.etapes || []) {
    // Seul un choix sans emplacement particulier est un mode de remise.
    const action = (etape.actions || []).find((a) => a.bloc === 'choix' && !a.emplacement);
    if (!action) continue;
    const valeur = liv.reponses?.[etape.code]?.[action.code]?.valeur;
    const option = (action.options || []).find((o) => o.code === valeur);
    if (!option) return null;
    const rep = liv.reponses[etape.code];
    const precision = (etape.actions || []).filter((a) => a.bloc === 'texte' && actionApplicable(a, liv.reponses))
      .map((a) => String(rep[a.code]?.texte ?? '').trim()).filter(Boolean).join(' · ');
    const photo = (etape.actions || []).filter((a) => a.bloc === 'photo')
      .map((a) => trouverMedia(rep[a.code]?.media_id)).find(Boolean);
    const sous = precision || [
      photo ? `Photo à ${formaterHeure(photo.pris_le)}` : null,
      modeAvecSignature(def, valeur) ? 'signature à l’étape suivante' : 'sans signature',
    ].filter(Boolean).join(' · ');
    return el('div', { className: 'lv-card co-carte co-mode' }, [
      el('span', { className: 'co-mode__ico' }, [iconeLv('colis', { taille: 22, couleur: '#fff' })]),
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'co-mode__nom', text: option.libelle }),
        el('div', { className: 'lv-sub', text: sous }),
      ]),
      el('button', {
        type: 'button',
        className: 'co-lien',
        text: 'Modifier',
        on: { click: () => aller(etape.code) },
      }),
    ]);
  }
  return null;
}

export default {
  type: 'choix',

  satisfait(action, reponse) {
    return (action.options || []).some((o) => o.code === reponse?.valeur);
  },

  rendre(action, contexte) {
    const { etape: etapeDef, def, reponseEtape, cartes } = contexte;
    const rep = reponseEtape(etapeDef.code);
    const frag = document.createDocumentFragment();
    if (action.emplacement === 'lien') {
      const autre = (action.options || []).find((o) => o.code !== rep[action.code]?.valeur);
      if (autre) {
        frag.append(el('button', { type: 'button', className: 'lv-card lv-row pa-lien', on: { click: () => void choisirOption(contexte, etapeDef, action, autre.code) } }, [
          el('span', { className: 'lv-grow' }, [
            el('span', { className: 'pa-fort', text: autre.lien ?? autre.libelle }),
            autre.detail ? el('span', { className: 'lv-sub co-bloc', text: autre.detail }) : null,
          ]),
          iconeLv('chevron-droit', { taille: 15, couleur: '#6C6C70' }),
        ]));
      }
      return frag;
    }
    if (cartes) {
      const titre = action.emplacement === 'question'
        ? (action.libelle || '').toLocaleUpperCase('fr-FR')
        : (action.titre ?? (action.code === 'mode' ? 'À QUI REMETTEZ-VOUS ?' : action.libelle.toLocaleUpperCase('fr-FR')));
      frag.append(titreSection(titre, action.emplacement === 'question' && action.obligatoire ? 'Obligatoire' : ''));
    } else {
      frag.append(el('div', { className: 'lv-cap' }, [el('span', { text: action.libelle })]));
    }
    if (action.emplacement === 'resume') {
      frag.append(el('div', { className: 'co-motifs', attrs: { role: 'radiogroup', 'aria-label': action.libelle } },
        (action.options || []).map((option) => el('button', {
          type: 'button', className: `lv-chip co-chip${rep[action.code]?.valeur === option.code ? ' sel' : ''}`, text: option.libelle,
          attrs: { role: 'radio', 'aria-checked': String(rep[action.code]?.valeur === option.code) },
          on: { click: () => void choisirOption(contexte, etapeDef, action, option.code) },
        }))));
      return frag;
    }
    frag.append(el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': action.libelle } },
      (action.options || []).map((option) => {
        const choisi = rep[action.code]?.valeur === option.code;
        let detail = option.detail ?? null;
        if (!detail && cartes && choisi) {
          if (action.emplacement === 'question') {
            if (optionOuvreObligatoire(def, etapeDef.code, action.code, option.code)) {
              detail = 'La raison est demandée';
            }
          } else if (modeAvecSignature(def, option.code)) {
            detail = 'Nom et signature demandés';
          }
        }
        return ligneRadio(option.libelle, detail, choisi, () => void choisirOption(contexte, etapeDef, action, option.code));
      })));
    return frag;
  },

  resumer(action, contexte) {
    return carteModeRemise(contexte);
  },


  /** Fiche : le mode de remise choisi. */
  fiche(action, { liv, etape }, support) {
    if (action.emplacement === 'resume') {
      if (support !== 'preuve') return null;
      const code = liv.reponses?.[etape.code]?.[action.code]?.valeur;
      return code ? { genre: 'qualite', valeur: (action.options ?? []).find((o) => o.code === code)?.libelle ?? '' } : null;
    }
    if (action.emplacement) return null;
    if (support !== 'remise') return null;
    const valeur = liv.reponses?.[etape.code]?.[action.code]?.valeur;
    return { mode: (action.options ?? []).find((o) => o.code === valeur)?.libelle ?? '' };
  },
};
