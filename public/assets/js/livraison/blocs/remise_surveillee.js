// Bloc « remise_surveillee » : chaque bac surveillé remis a son réceptionnaire et sa signature.

import { el } from '../../ui/dom.js';
import { getUtilisateur } from '../../auth.js';
import { show } from '../../ui/island.js';
import { enteteFeuille, fermerFeuille, ouvrirFeuille } from '../ui.js';
import { construireVueSignature } from '../signature.js';
import { majUnite } from '../unites.js';
import { bacSaisi, motifRefus, sansBac, texteRefus } from '../zones.js';
import { genererUuid, mediasUrls, moduleStockage, modulePhoto, titreSection } from './commun.js';

const complet = (action, bac) => Boolean(bac
  && (!action.confirmation || (bac.scelle && bac.main_propre))
  && String(bac.nom ?? '').trim() && String(bac.qualite ?? '').trim()
  && (!action.signature || bac.media_id));

/** Qualités proposées : celles du choix de la clôture. */
function qualites(def) {
  for (const etape of def.etapes || []) {
    const action = (etape.actions || []).find((a) => a.bloc === 'choix' && a.emplacement === 'resume');
    if (action) return action.options ?? [];
  }
  return [];
}

export function actionSurveillee(etape) {
  return (etape?.actions || []).find((a) => a.bloc === 'remise_surveillee') ?? null;
}

async function supprimerSignature(liv, mediaId) {
  if (!mediaId) return;
  liv.medias = (liv.medias ?? []).filter((m) => m.id !== mediaId);
  mediasUrls.delete(mediaId);
  const modPhoto = await modulePhoto();
  await modPhoto?.supprimerPhotoLocale?.(mediaId);
}

/** Le bac n'est plus remis : sa fiche de remise et sa signature disparaissent. */
export async function oublierSurveille(contexte, unite) {
  // Toutes les étapes : un refus peut venir de l'étape A alors que la remise est à l'étape B.
  for (const etape of contexte.def?.etapes ?? []) {
    const action = actionSurveillee(etape);
    const rep = action ? contexte.liv.reponses?.[etape.code]?.[action.code] : null;
    const fiche = rep ? bacSaisi(rep.bacs, unite) : null;
    if (!fiche) continue;
    await supprimerSignature(contexte.liv, fiche.media_id);
    rep.bacs = sansBac(rep.bacs, unite);
  }
}

async function enregistrer(contexte, action, unite, fiche, png) {
  const { etape, liv, tour, arret, reponseEtape } = contexte;
  const maintenant = new Date().toISOString();
  let mediaId = null;
  if (png) {
    mediaId = genererUuid();
    const stock = await moduleStockage();
    try {
      await stock.sauverPhotoBlob({
        id: mediaId, blob: png, mime: 'image/png', type: 'signature', livraison_id: liv.id, chargement_id: null,
        utilisateur_id: getUtilisateur()?.id ?? null, etape: etape.code, action: action.code, pris_le: maintenant, envoye: false,
      });
    } catch {
      show({ icon: 'warning', title: 'Signature non enregistrée sur le téléphone, recommencez.', duration: 4000 });
      return false;
    }
  }
  const rep = reponseEtape(etape.code);
  await supprimerSignature(liv, bacSaisi(rep[action.code]?.bacs, unite)?.media_id);
  const bacs = sansBac(rep[action.code]?.bacs, unite);
  bacs[unite.id] = { ...fiche, code: unite.code, signe_le: maintenant, ...(mediaId ? { media_id: mediaId } : {}) };
  rep[action.code] = { bacs };
  if (mediaId) {
    liv.medias = [...(liv.medias ?? []), {
      id: mediaId, etape: etape.code, action: action.code, type: 'signature', temperature: null, pris_le: maintenant, lat: null, lng: null,
    }];
  }
  await majUnite(tour, unite, { statut: 'livre', arret_id: arret.id });
  await contexte.sauverColis();
  return true;
}

function ouvrirSignature(contexte, action, unite, fiche, surFini) {
  const vue = construireVueSignature({ libelleResponsable: fiche.nom, nomInitial: fiche.nom, sansNom: true, surEtatSignature: () => maj() });
  let modale = null;
  let enCours = false;
  const bouton = el('button', {
    type: 'button', className: 'lv-pill off co-pill', text: 'Valider la signature',
    on: {
      click: async () => {
        if (enCours || !vue.aSignature()) return;
        enCours = true;
        const png = await vue.exporterPng();
        if (png && await enregistrer(contexte, action, unite, fiche, png)) {
          vue.detruire();
          fermerFeuille(modale);
          surFini();
          return;
        }
        enCours = false;
      },
    },
  });
  function maj() {
    bouton.className = `lv-pill co-pill ${vue.aSignature() ? 'k' : 'off'}`;
    bouton.disabled = !vue.aSignature();
  }
  const titre = `Signature · ${unite.code}`;
  modale = ouvrirFeuille([
    enteteFeuille(titre, { fermer: () => { vue.detruire(); fermerFeuille(modale); } }),
    el('div', { className: 'lv-body' }, [vue.element]),
    el('div', { className: 'lv-foot' }, [bouton]),
  ], { label: titre, fermable: false });
  maj();
}

/** « Bac surveillé » : contrôles, réceptionnaire puis signature. La croix n'enregistre rien. */
export function ouvrirBacSurveille(contexte, unite) {
  const action = actionSurveillee(contexte.etape);
  if (!action) return;
  const refus = motifRefus(contexte.def, contexte.liv.reponses, unite);
  if (refus) {
    show({ icon: 'warning', title: `Bac refusé. ${texteRefus(refus)}`, duration: 4000 });
    return;
  }
  const connu = bacSaisi(contexte.reponseEtape(contexte.etape.code)[action.code]?.bacs, unite) ?? {};
  const options = qualites(contexte.def);
  const fiche = { scelle: connu.scelle === true, main_propre: connu.main_propre === true, nom: connu.nom ?? '', qualite: connu.qualite ?? '' };
  let autre = fiche.qualite && !options.some((o) => o.libelle === fiche.qualite) ? fiche.qualite : '';
  let choisie = autre ? 'autre' : (options.find((o) => o.libelle === fiche.qualite)?.code ?? null);
  let modale = null;
  const corps = el('div', { className: 'lv-body' });
  const pret = () => complet({ ...action, signature: false }, fiche);
  const bouton = el('button', {
    type: 'button', className: 'lv-pill off co-pill',
    text: action.signature ? 'Passer à la signature du bac' : 'Remettre ce bac',
    on: {
      click: async () => {
        if (!pret()) return;
        const propre = { ...fiche, nom: fiche.nom.trim().slice(0, 120) };
        fermerFeuille(modale);
        if (action.signature) ouvrirSignature(contexte, action, unite, propre, () => contexte.redessiner());
        else if (await enregistrer(contexte, action, unite, propre, null)) contexte.redessiner();
      },
    },
  });
  const maj = () => {
    bouton.className = `lv-pill co-pill ${pret() ? 'k' : 'off'}`;
    bouton.disabled = !pret();
  };
  const caseACocher = (cle, texte) => {
    const champ = el('input', { attrs: { type: 'checkbox' } });
    champ.checked = fiche[cle];
    champ.addEventListener('change', () => { fiche[cle] = champ.checked; maj(); });
    return el('label', { className: 'lv-row ph-case' }, [champ, el('span', { className: 'lv-grow', text: texte })]);
  };
  const champTexte = (titre, valeur, surSaisie) => {
    const champ = el('input', { className: 'co-champ', attrs: { type: 'text', maxlength: '120', autocomplete: 'off' } });
    champ.value = valeur;
    champ.addEventListener('input', () => { surSaisie(champ.value); maj(); });
    return el('label', { className: 'co-bloc' }, [titreSection(titre, 'Obligatoire'), champ]);
  };
  const rendre = () => {
    const blocs = [el('div', { className: 'lv-card ph-surveille' }, [
      el('b', { text: 'Bac surveillé' }),
      el('div', { className: 'lv-sub', text: 'Remise en main propre, signature séparée' }),
    ])];
    if (action.confirmation) {
      blocs.push(titreSection('AVANT DE REMETTRE', 'Obligatoire'));
      blocs.push(el('div', { className: 'lv-card co-carte' }, [
        caseACocher('scelle', 'Scellé intact, vérifié avec le réceptionnaire'),
        caseACocher('main_propre', 'Bac remis en main propre'),
      ]));
    }
    blocs.push(champTexte('NOM DU RÉCEPTIONNAIRE', fiche.nom, (v) => { fiche.nom = v; }));
    blocs.push(titreSection('QUALITÉ', 'Obligatoire'));
    blocs.push(el('div', { className: 'co-motifs' }, options.map((o) => el('button', {
      type: 'button', className: `lv-chip co-chip${choisie === o.code ? ' sel' : ''}`, text: o.libelle,
      attrs: { 'aria-pressed': String(choisie === o.code) },
      on: { click: () => { choisie = o.code; fiche.qualite = o.code === 'autre' ? autre.trim() : o.libelle; rendre(); } },
    }))));
    if (choisie === 'autre') blocs.push(champTexte('PRÉCISEZ LA QUALITÉ', autre, (v) => { autre = v; fiche.qualite = v.trim(); }));
    corps.replaceChildren(...blocs);
    maj();
  };
  rendre();
  const titre = `Bac ${unite.code}`;
  modale = ouvrirFeuille([
    enteteFeuille(titre, { fermer: () => modale && fermerFeuille(modale) }),
    corps,
    el('div', { className: 'lv-foot' }, [bouton]),
  ], { label: titre, fermable: true });
  modale.sheet.classList.add('co-feuille');
}

export default {
  type: 'remise_surveillee',

  satisfait(action, reponse, contexte) {
    return (contexte?.unites || []).filter((u) => u.surveille && u.statut === 'livre')
      .every((u) => complet(action, bacSaisi(reponse?.bacs, u)));
  },

  /** La saisie s'ouvre depuis la liste des bacs (scan ou appui). */
  rendre() {
    return document.createDocumentFragment();
  },

  fiche(action, donnees, support) {
    if (support !== 'preuve') return null;
    const bacs = Object.values(donnees.reponse?.bacs ?? {});
    return bacs.length ? { genre: 'surveilles', signatures: bacs.map((b) => ({ code: b.code ?? '', nom: b.nom ?? '', qualite: b.qualite ?? '', signeLe: b.signe_le ?? null, mediaId: b.media_id ?? null })) } : null;
  },
};
