// Bloc « resume » : récapitulatif de clôture et commentaire.

import { el } from '../../ui/dom.js';
import { activiteDeDefinition, estSensCollecte, estUniteFaite, libelleActivite, majuscule, motUnite, uniteActivite } from '../../activite-config.js';
import { extraireDefautsParUnite } from '../code-collecte.js';
import { iconeLv } from '../ui.js';
import { attenteDe, formaterDuree } from './attente.js';
import { actionApplicable, totauxLivraison } from '../regles.js';
import { formaterMesure, depasse } from './mesure.js';
import { listeReserves } from './reserves.js';
import { titreSection } from './commun.js';

/** Résumé « reponses » (déroulé personnalisé, S12) : une ligne par réponse visible, puis Photos. */
function resumeReponses(contexte) {
  const { def, liv } = contexte;
  const lignes = [];
  let nbPhotos = 0;
  const textesConsommes = new Set();

  // Repère les textes conditionnels directement rattachés à un choix (ex. « Pourquoi ? » sous « Non »).
  const textesDeChoix = new Map();
  for (const e of def.etapes || []) {
    for (const a of e.actions || []) {
      if (a.bloc === 'texte' && a.si && a.visible_fiche !== false && actionApplicable(a, liv.reponses)) {
        const val = String(liv.reponses?.[e.code]?.[a.code]?.texte ?? '').trim();
        if (val) {
          const cle = `${a.si.etape}:${a.si.action}`;
          if (!textesDeChoix.has(cle)) textesDeChoix.set(cle, []);
          textesDeChoix.get(cle).push({ cle: `${e.code}:${a.code}`, texte: val });
        }
      }
    }
  }

  for (const e of def.etapes || []) {
    const repE = liv.reponses?.[e.code] ?? {};
    const casesCochees = [];
    const viderCases = () => {
      if (!casesCochees.length) return;
      lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
        el('span', { className: 'lv-grow pa-fort', text: casesCochees.join(', ') }),
        el('span', { className: 'pe-res-ok' }, [iconeLv('check', { taille: 18, epaisseur: 3 })]),
      ]));
      casesCochees.length = 0;
    };

    for (const a of e.actions || []) {
      if (a.bloc === 'resume' || a.bloc === 'signature' || a.role === 'nom') continue;
      if (!actionApplicable(a, liv.reponses)) continue;
      const rep = repE[a.code] ?? {};

      if (a.bloc === 'photo') {
        if (rep.media_id) nbPhotos++;
        continue;
      }
      if (a.visible_fiche === false) continue;

      if (a.bloc === 'case') {
        if (rep.coche === true) casesCochees.push(a.libelle);
        continue;
      }
      viderCases();

      if (a.bloc === 'choix') {
        const opt = (a.options || []).find((o) => o.code === rep.valeur);
        if (!opt) continue;
        const cleChoix = `${e.code}:${a.code}`;
        const rattaches = textesDeChoix.get(cleChoix) ?? [];
        for (const r of rattaches) textesConsommes.add(r.cle);
        const sous = rattaches.map((r) => r.texte).join(' · ');
        const tagCls = rattaches.length ? 't-o' : 't-n';
        lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
          el('span', { className: 'lv-grow' }, [
            el('span', { className: 'pa-fort', text: a.libelle }),
            sous ? el('span', { className: 'lv-sub co-bloc', text: sous }) : null,
          ]),
          el('span', { className: `lv-tag ${tagCls}`, text: opt.libelle }),
        ]));
      } else if (a.bloc === 'texte') {
        if (textesConsommes.has(`${e.code}:${a.code}`)) continue;
        const val = String(rep.texte ?? '').trim();
        if (!val) continue;
        lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
          el('span', { className: 'lv-grow' }, [
            el('span', { className: 'pa-fort', text: a.libelle }),
            el('span', { className: 'lv-sub co-bloc', text: val }),
          ]),
        ]));
      } else if (a.bloc === 'mesure') {
        if (typeof rep.valeur !== 'number') continue;
        if (rep.media_id) nbPhotos++;
        const haut = depasse(a, rep.valeur);
        lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
          el('span', { className: 'lv-grow' }, [
            el('span', { className: 'pa-fort', text: a.libelle }),
            rep.note ? el('span', { className: 'lv-sub co-bloc', text: String(rep.note) }) : null,
          ]),
          el('span', { className: `lv-tag ${haut ? 't-r' : 't-g'}`, text: `${formaterMesure(rep.valeur)} °C` }),
        ]));
      } else if (a.bloc === 'compteur') {
        const cols = Array.isArray(a.colonnes) && a.colonnes.length ? a.colonnes : ['Quantité'];
        if (rep.aucun === true) {
          lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
            el('span', { className: 'lv-grow pa-fort', text: a.libelle }),
            el('span', { className: 'lv-sub', text: 'Aucun' }),
          ]));
        } else {
          for (const l of a.lignes || []) {
            const vals = Array.isArray(rep.lignes?.[l.code]) ? rep.lignes[l.code] : [];
            if (!vals.some((v) => Number(v) > 0)) continue;
            const txtVal = cols.length > 1
              ? cols.map((c, idx) => `${c} ${vals[idx] ?? 0}`).join(' · ')
              : String(vals[0] ?? 0);
            lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
              el('span', { className: 'lv-grow pa-fort', text: l.libelle }),
              el('b', { text: txtVal }),
            ]));
          }
        }
      } else if (a.bloc === 'scan_unites') {
        const act = activiteDeDefinition(contexte.def);
        const liste = contexte.colisDuPoint?.() ?? [];
        const faits = liste.filter((u) => estUniteFaite(u, act)).length;
        if (liste.length) {
          lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
            el('span', { className: 'lv-grow pa-fort', text: majuscule(motUnite(2, act)) }),
            el('b', { text: `${faits} sur ${liste.length}` }),
          ]));
        }
      } else if (a.bloc === 'liste_bl_modifiable') {
        const bl = (liv.lignes || []).filter((l) => l.type === 'bl');
        if (bl.length) {
          const ecarts = bl.filter((l) => l.qte_initiale === null || l.qte_initiale === undefined || Number(l.qte_finale) !== Number(l.qte_initiale)).length;
          lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
            el('span', { className: 'lv-grow pa-fort', text: a.libelle || 'Bon de livraison' }),
            el('b', { text: ecarts ? `${ecarts} écart${ecarts > 1 ? 's' : ''}` : `${bl.length} ligne${bl.length > 1 ? 's' : ''}` }),
          ]));
        }
      } else if (a.bloc === 'reserves') {
        const res = listeReserves(rep);
        if (res.length) {
          nbPhotos += res.filter((r) => Boolean(r.media_id)).length;
          lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
            el('span', { className: 'lv-grow pa-fort', text: a.libelle || 'Réserves' }),
            el('span', { className: 'lv-tag t-o', text: String(res.length) }),
          ]));
        }
      }
    }
    viderCases();
    nbPhotos += Array.isArray(repE._photos_libres?.media_ids) ? repE._photos_libres.media_ids.length : 0;
  }

  lignes.push(el('div', { className: 'lv-row pe-res-row' }, [
    el('span', { className: 'lv-grow pa-fort', text: 'Photos' }),
    el('b', { text: String(nbPhotos) }),
  ]));

  const frag = document.createDocumentFragment();
  frag.append(titreSection('RÉSUMÉ'), el('div', { className: 'lv-card co-carte' }, lignes));
  return frag;
}

/** Résumé spécifique collecte (E5) : Enlevées, Poids (+ sans poids), Pas prête, détail & réserves. */
function resumeCollecte(contexte, liste) {
  const frag = document.createDocumentFragment();
  const enlevees = liste.filter((u) => estUniteFaite(u));
  const pasPretes = liste.filter((u) => u.statut === 'manquant');
  const attendues = liste.filter((u) => u.source !== 'scan');
  const attenduesEnlevees = attendues.filter((u) => estUniteFaite(u));
  const imprevues = enlevees.filter((u) => u.source === 'scan');
  const grammes = enlevees.reduce((s, u) => s + (Number(u.poids_g) || 0), 0);
  const sansPoids = enlevees.filter((u) => !(Number(u.poids_g) > 0)).length;
  const poidsVal = grammes > 0 ? `${(grammes / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg` : '—';

  const tuile = (titre, valeur, classe = '', sous = null) => el('div', { className: 'pa-tuile' }, [
    el('span', { className: 'lv-sub', text: titre }),
    el('strong', { className: classe, text: valeur }),
    sous ? el('span', { className: 'lv-sub', text: sous }) : null,
  ]);
  frag.append(el('div', { className: 'lv-card pa-tuiles' }, [
    tuile('Enlevées', String(enlevees.length), 'is-ok'),
    tuile('Poids', poidsVal, '', sansPoids > 0 ? `${sansPoids} sans poids` : null),
    tuile('Pas prête', String(pasPretes.length), pasPretes.length > 0 ? 'is-ecart' : ''),
  ]));

  const lignes = [
    el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow pa-fort', text: 'Unités attendues' }),
      el('b', { text: `${attenduesEnlevees.length} sur ${attendues.length}` }),
    ]),
  ];
  if (imprevues.length > 0) {
    lignes.push(el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow pa-fort', text: 'Unités imprévues' }),
      el('b', { text: String(imprevues.length) }),
    ]));
  }
  const repB = Object.values(contexte.liv?.reponses ?? {}).find((r) => r?.emballage || r?.defaut) ?? {};
  const defautTexte = String(repB.defaut?.texte ?? '').trim();
  const aPhotoDefaut = Boolean(repB.photo_defaut?.media_id);
  if (repB.emballage?.valeur === 'abime' || defautTexte) {
    const defauts = extraireDefautsParUnite(defautTexte, enlevees.map((u) => u.code));
    const entrees = Object.entries(defauts.par_unite);
    if (entrees.length) {
      for (const [code, desc] of entrees) {
        lignes.push(el('div', { className: 'lv-row en-ligne-reserve' }, [
          el('span', { className: 'lv-grow' }, [
            el('span', { className: 'pa-fort', text: `Réserve · ${code}` }),
            el('span', { className: 'lv-sub co-bloc', text: desc || 'Sans précision' }),
          ]),
          aPhotoDefaut ? el('span', { className: 'lv-tag t-n', text: '1 photo' }) : null,
        ]));
      }
    } else if (defauts.global) {
      lignes.push(el('div', { className: 'lv-row en-ligne-reserve' }, [
        el('span', { className: 'lv-grow' }, [
          el('span', { className: 'pa-fort', text: 'Réserve' }),
          el('span', { className: 'lv-sub co-bloc', text: defauts.global }),
        ]),
        aPhotoDefaut ? el('span', { className: 'lv-tag t-n', text: '1 photo' }) : null,
      ]));
    }
  } else if (repB.emballage?.valeur === 'insuffisant') {
    lignes.push(el('div', { className: 'lv-row en-ligne-reserve' }, [
      el('span', { className: 'lv-grow pa-fort', text: 'Emballage insuffisant' }),
    ]));
  }
  frag.append(titreSection('DÉTAIL'), el('div', { className: 'lv-card co-carte' }, lignes));
  return frag;
}

/** Unités pesées : « 6 sur 6 », le poids remis et l'attente en tête du résumé. */
function tuiles(contexte, liste) {
  const act = activiteDeDefinition(contexte.def);
  const remis = liste.filter((u) => estUniteFaite(u, act));
  const grammes = remis.reduce((somme, u) => somme + (Number(u.poids_g) || 0), 0);
  const attente = attenteDe(contexte.def, contexte.liv);
  const tuile = (titre, valeur, classe = '') => el('div', { className: 'pa-tuile' }, [
    el('span', { className: 'lv-sub', text: titre }),
    el('strong', { className: classe, text: valeur }),
  ]);
  return el('div', { className: 'lv-card pa-tuiles' }, [
    tuile(majuscule(motUnite(2, act)), `${remis.length} sur ${liste.length}`, remis.length === liste.length ? 'is-ok' : 'is-ecart'),
    grammes > 0 ? tuile('Poids', `${Math.round(grammes / 1000).toLocaleString('fr-FR')} kg`) : null,
    attente ? tuile('Attente', formaterDuree(attente.minutes), 'is-ecart') : null,
  ].filter(Boolean));
}

export default {
  type: 'resume',

  satisfait() {
    return true;
  },

  rendre(action, contexte) {
    const { etape: etapeDef, liv, etat, reponseEtape, sauverLivraisonLocale, resumerBloc } = contexte;
    const frag = document.createDocumentFragment();
    const tableaux = Array.isArray(action?.tableaux) ? action.tableaux : ['bl'];
    if (tableaux.includes('reponses')) {
      frag.append(resumeReponses(contexte));
      if (contexte.commentaireApresCloture) {
        return frag;
      }
      frag.append(rendreCommentaire(contexte));
      return frag;
    }
    contexte.totaux = totauxLivraison(liv.lignes);
    const ajouter = (type) => {
      const node = resumerBloc(type);
      if (node) frag.append(node);
    };
    // Avec les reprises : les bacs d'abord, puis une seule carte « Températures et reprises ».
    const groupe = tableaux.includes('reprises');
    if (tableaux.includes('temperatures') && !groupe) ajouter('mesure');
    if (tableaux.includes('perimes')) ajouter('saisie_produits');
    if (tableaux.includes('unites')) {
      if (estSensCollecte()) {
        frag.append(resumeCollecte(contexte, contexte.colisDuPoint()));
      } else {
        const pesees = uniteActivite().poids ? contexte.colisDuPoint() : [];
        if (pesees.length) frag.append(tuiles(contexte, pesees));
        ajouter('choix');
        // Tout est remis : les tuiles suffisent ; sinon la liste montre ce qui ne l'est pas.
        if (!pesees.length || pesees.some((u) => !estUniteFaite(u))) ajouter('scan_unites');
      }
    }
    if (tableaux.includes('reserves')) ajouter('reserves');
    if (groupe) {
      const lignes = contexte.lignesResume(['mesure', 'reprises']);
      if (lignes.length) frag.append(titreSection('TEMPÉRATURES ET REPRISES'), el('div', { className: 'lv-card co-carte' }, lignes));
    }
    if (!tableaux.includes('unites') || tableaux.includes('bl')) ajouter('liste_bl_modifiable');
    if (tableaux.includes('consignes')) ajouter('compteur_liste');

    if (contexte.commentaireApresCloture) {
      return frag;
    }

    frag.append(rendreCommentaire(contexte));
    return frag;
  },
};

/** Zone commentaire facultatif + verrou, séparable pour E5 (collecte) où elle passe après nom/e-mail. */
export function rendreCommentaire(contexte) {
  const { etape: etapeDef, liv, etat, reponseEtape, sauverLivraisonLocale } = contexte;
  const frag = document.createDocumentFragment();
  const repResume = reponseEtape(etapeDef.code);
  const valInitCom = String(repResume._commentaire?.texte || '');
  const compteurCom = el('span', { text: `${valInitCom.length} / 500` });
  frag.append(el('div', { className: 'lv-cap' }, [
    el('span', { text: 'COMMENTAIRE · FACULTATIF' }),
    compteurCom,
  ]));
  const taCom = el('textarea', {
    attrs: {
      rows: '3',
      maxlength: '500',
      placeholder: estSensCollecte()
        ? 'Ex. : accès difficile, unité supplémentaire, consigne particulière…'
        : (contexte.def?.fiche === 'etapes'
          ? 'Ex. : accès difficile, précision particulière…'
          : 'Ex. : quai encombré, responsable absent à l’arrivée, produit abîmé…'),
      'aria-label': estSensCollecte() ? 'Commentaire sur la collecte (facultatif)' : 'Commentaire sur la livraison (facultatif)',
    },
  });
  taCom.style.cssText = 'width:100%;box-sizing:border-box;border:0;background:transparent;font:inherit;font-size:15px;color:#1C1C1E;padding:10px 12px;resize:none;outline:none;min-height:76px';
  taCom.value = valInitCom;
  const sauverCommentaire = () => {
    const texte = taCom.value.trim().slice(0, 500);
    if (texte) reponseEtape(etapeDef.code)._commentaire = { texte };
    else delete reponseEtape(etapeDef.code)._commentaire;
    void sauverLivraisonLocale(liv);
  };
  etat.flushCommentaire = () => {
    if (etat.minuterieCommentaire) {
      window.clearTimeout(etat.minuterieCommentaire);
      etat.minuterieCommentaire = 0;
      sauverCommentaire();
    }
  };
  taCom.addEventListener('input', () => {
    compteurCom.textContent = `${taCom.value.length} / 500`;
    window.clearTimeout(etat.minuterieCommentaire);
    etat.minuterieCommentaire = window.setTimeout(() => {
      etat.minuterieCommentaire = 0;
      sauverCommentaire();
    }, 400);
  });
  frag.append(el('div', { className: 'lv-card' }, [taCom]));
  if (contexte.cartes) {
    frag.append(el('div', { className: 'co-verrou' }, [
      iconeLv('cadenas', { taille: 16, couleur: '#545458' }),
      el('span', { text: libelleActivite('verrouillee', 'Une fois terminée, la livraison ne peut plus être modifiée.') }),
    ]));
  }
  return frag;
}
