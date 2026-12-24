// Bloc « choix » : liste à choix unique (mode de remise).

import { el } from '../../ui/dom.js';
import { confirmerAction, formaterHeure, iconeLv } from '../ui.js';
import { actionApplicable } from '../regles.js';
import { ligneRadio, mediasUrls, modulePhoto, titreSection } from './commun.js';

/** Modes de remise qui demandent un nom et une signature à la clôture. */
function modeAvecSignature(def, code) {
  return (def.etapes || []).some((e) => (e.actions || []).some((a) => a.bloc === 'signature' && a.si?.valeurs?.includes(code)));
}

/** Changer de mode efface les réponses et photos des actions devenues inapplicables. */
async function choisirOption(contexte, etapeDef, action, code) {
  const { liv, def, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, redessiner: dessiner } = contexte;
  const rep = reponseEtape(etapeDef.code);
  if (rep[action.code]?.valeur === code) return;
  const essai = { ...liv.reponses, [etapeDef.code]: { ...rep, [action.code]: { valeur: code } } };
  const perimees = [];
  for (const e of def.etapes || []) {
    for (const a of e.actions || []) {
      const reponse = liv.reponses?.[e.code]?.[a.code];
      const rempli = reponse?.media_id || String(reponse?.texte ?? reponse?.numero ?? reponse?.valeur ?? '').trim();
      if (a.si && rempli && !actionApplicable(a, essai)) perimees.push({ etape: e.code, action: a, reponse });
    }
  }
  if (perimees.length) {
    const oui = await confirmerAction({
      titre: action.confirmation?.titre ?? 'Changer de mode ?',
      texte: action.confirmation?.texte ?? 'Changer de mode efface la photo ou le nom déjà saisi.',
      labelConfirmer: 'Changer',
    });
    if (!oui) return;
  }
  rep[action.code] = { valeur: code };
  for (const perimee of perimees) {
    delete liv.reponses[perimee.etape][perimee.action.code];
    if (!perimee.reponse.media_id) continue;
    liv.medias = (liv.medias ?? []).filter((m) => m.id !== perimee.reponse.media_id);
    mediasUrls.delete(perimee.reponse.media_id);
    const modPhoto = await modulePhoto();
    await modPhoto?.supprimerPhotoLocale?.(perimee.reponse.media_id);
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
      frag.append(titreSection(action.titre ?? (action.code === 'mode' ? 'À QUI REMETTEZ-VOUS ?' : action.libelle.toLocaleUpperCase('fr-FR'))));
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
        const detail = option.detail ?? (cartes && choisi && modeAvecSignature(def, option.code) ? 'Nom et signature demandés' : null);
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
