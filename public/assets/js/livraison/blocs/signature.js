// Bloc « signature » : nom du responsable et signature à la clôture.

import { el } from '../../ui/dom.js';
import { construireVueSignature } from '../signature.js';
import { actionApplicable } from '../regles.js';
import { formaterHeure, iconeLv } from '../ui.js';

/** La signature de clôture, retrouvée par le code de son action (jamais celle d'un bac surveillé). */
export function mediaSignature(liv) {
  const actions = (liv?.definition?.etapes ?? []).flatMap((e) => (e.actions ?? [])
    .filter((a) => a.bloc === 'signature').map((a) => ({ code: a.code, id: liv.reponses?.[e.code]?.[a.code]?.media_id })));
  const codes = actions.length ? actions.map((a) => a.code) : ['signature'];
  const medias = liv?.medias || [];
  return medias.find((m) => actions.some((a) => a.id && a.id === m.id))
    || medias.find((m) => codes.includes(m.action)) || null;
}

export default {
  type: 'signature',

  satisfait(action, reponse) {
    return typeof reponse?.media_id === 'string' && reponse.media_id.trim() !== '';
  },

  rendre(action, contexte) {
    const { etape: etapeDef, liv, etat, reponseEtape, nomRespInitial, majBoutonsPied } = contexte;
    const frag = document.createDocumentFragment();
    const texteCom = String(reponseEtape(etapeDef.code)._commentaire?.texte || '').trim();
    if (texteCom) {
      const ligneCom = el('div', { className: 'lv-sub', text: `Commentaire : ${texteCom}` });
      ligneCom.style.fontSize = '13px';
      frag.append(ligneCom);
    }
    const actNomRole = (etapeDef.actions || []).find((a) => a.bloc === 'texte' && a.role === 'nom');
    const actTexte = actNomRole ?? (etapeDef.actions || []).find((a) => a.bloc === 'texte' && a.emplacement !== 'resume');
    // Nom saisi sur le récapitulatif : la vue ne le redemande pas.
    const actNom = actNomRole
      ? (actNomRole.emplacement === 'resume' ? actNomRole : null)
      : (etapeDef.actions || []).find((a) => a.bloc === 'texte' && a.emplacement === 'resume' && a.format !== 'email');
    const nomSaisi = actNom ? String(reponseEtape(etapeDef.code)[actNom.code]?.texte ?? '') : '';
    const estPerso = contexte.def?.fiche === 'etapes';
    const libNom = actTexte?.libelle || (estPerso ? 'Destinataire' : 'Responsable');
    etat.vueSignature?.detruire?.();
    etat.vueSignature = construireVueSignature({
      libelleResponsable: nomSaisi || libNom,
      nomInitial: nomSaisi || liv.responsable_nom || nomRespInitial || '',
      sansNom: Boolean(actNom && nomSaisi.trim() !== ''),
      indiceSignature: estPerso ? `Signature (${libNom}) dans le cadre` : null,
      surChangementNom: (nom) => {
        liv.responsable_nom = nom;
        if (actTexte) {
          reponseEtape(etapeDef.code)[actTexte.code] = { texte: nom };
        }
        majBoutonsPied();
      },
      surEtatSignature: () => {
        majBoutonsPied();
      },
    });
    frag.append(etat.vueSignature.element);
    return frag;
  },


  /** Fiche : absence de signature prévue par le mode de remise, ou carte de signature. */
  fiche(action, donnees, support) {
    if (support === 'remise') {
      const { liv } = donnees;
      if (!action.si) return null;
      return { sansSignature: liv.statut === 'verrouillee' && !actionApplicable(action, liv.reponses) };
    }
    return carteSignature(donnees);
  },
};

async function carteSignature(donnees) {
  const { fiche, blobsLocaux, format: { w, h, complet }, resoudreSrcMedia, estAuDelaConservation, remise } = donnees;
  const liv = fiche.livraison;
    if (remise.sansSignature) {
    return el('div', { className: 'lv-card' }, [el('div', { className: 'lv-row' }, [el('span', { className: 'lv-ttl', text: `Déposé sans signature${remise.mode ? ` · ${remise.mode}` : ''}` })])]);
  }
  // La signature du réceptionnaire, pas celle d'un bac surveillé : par le code de son action.
  const sigMedia = mediaSignature(liv);
  const aRefSignature = (liv?.definition?.etapes ?? []).some((e) => (e.actions ?? [])
    .some((a) => a.bloc === 'signature' && Boolean(liv.reponses?.[e.code]?.[a.code]?.media_id)));
  if (liv?.definition?.fiche === 'etapes' && !sigMedia && !aRefSignature) {
    return el('div', { className: 'lv-card' }, [
      el('div', { className: 'lv-row' }, [
        el('span', { className: 'lv-sub', text: 'Terminée sans signature' }),
      ]),
    ]);
  }
  const srcSig = sigMedia ? await resoudreSrcMedia(sigMedia, blobsLocaux) : null;
  const heureSig = formaterHeure(liv.verrouille_le || sigMedia?.pris_le || '');
  let nomResp = liv.responsable_nom || '—';
  // Qualité saisie sur le récapitulatif, sinon « Responsable ».
  const qualite = (liv.definition?.etapes ?? []).flatMap((e) => (e.actions ?? [])
    .filter((a) => a.bloc === 'choix' && a.emplacement === 'resume')
    .map((a) => (a.options ?? []).find((o) => o.code === liv.reponses?.[e.code]?.[a.code]?.valeur)?.libelle))
    .find(Boolean) ?? 'Responsable';
  // « M. Lacaze · Chef de quai » saisi d'un trait : le nom, puis la fonction.
  let fonction = null;
  if ((liv.definition?.etapes ?? []).some((e) => (e.actions ?? []).some((a) => a.avec_fonction))) {
    const [nom, ...reste] = nomResp.split(/\s*[·,]\s*/);
    if (nom && reste.length) {
      nomResp = nom;
      fonction = reste.join(', ');
    }
  }

  const sousTxt = fonction
    ? `${fonction}${heureSig ? ` · signé à ${heureSig}` : ''}`
    : liv?.definition?.fiche === 'etapes'
    ? (heureSig ? `Signé à ${heureSig}` : '')
    : complet
    ? `${qualite}${heureSig ? ` · signé à ${heureSig}` : ''}`
    : `${qualite}${heureSig ? ` · ${heureSig}` : ''}`;

  let visuel = null;
  if (srcSig) {
    visuel = el('img', { attrs: { src: srcSig, alt: 'Signature' } });
    visuel.style.cssText = `width:${w}px;height:${h}px;object-fit:contain;flex:none;background:#fff;border-radius:8px;border:.5px solid rgba(0,0,0,.1)`;
  } else if (liv.statut === 'verrouillee') {
    const conservationJ = fiche.photos_conservation_j ?? 90;
    if (!sigMedia && estAuDelaConservation(liv.verrouille_le, conservationJ)) {
      visuel = el('div', {
        className: 'lv-sub',
        text: `Signature supprimée (conservation ${conservationJ} jours)`,
      });
      visuel.style.cssText = `width:${w}px;font-size:11px;flex:none`;
    } else {
      const ico = iconeLv('fleche-haut', { taille: 12, couleur: '#6C6C70', epaisseur: 2.4 });
      ico.classList.add('lv-sync-arrow');
      visuel = el('div', { className: 'lv-sub' }, [ico, document.createTextNode('Envoi en cours…')]);
      visuel.style.cssText = `width:${w}px;font-size:11px;flex:none;display:inline-flex;align-items:center;gap:4px`;
    }
  }

  const card = el('div', { className: 'lv-card' }, [
    visuel,
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'lv-ttl', text: nomResp }),
      el('div', { className: 'lv-sub', text: sousTxt, attrs: { style: 'font-size:12px' } }),
    ]),
  ]);
  card.style.cssText = 'display:flex;align-items:center;gap:12px;padding:10px 12px';
  return card;
}
