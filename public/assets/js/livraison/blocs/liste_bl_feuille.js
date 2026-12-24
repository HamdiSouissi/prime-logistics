// V1.7.0.2 — Bon de livraison en lignes : un appui ouvre la feuille de la quantité (action « saisie: feuille »).

import { el } from '../../ui/dom.js';
import { compteur, enteteFeuille, fermerFeuille, iconeLv, ouvrirFeuille } from '../ui.js';
import { titreSection } from './commun.js';

const prevue = (l) => (l.qte_initiale === null || l.qte_initiale === undefined ? null : Number(l.qte_initiale));
export const lignesBl = (liv) => (liv.lignes || []).filter((l) => l.type === 'bl');
export const aEcart = (l) => prevue(l) !== null && Number(l.qte_finale) !== prevue(l);

export function totalBl(lignes) {
  const livre = lignes.reduce((t, l) => t + (Number(l.qte_finale) || 0), 0);
  const attendues = lignes.filter((l) => prevue(l) !== null);
  return attendues.length ? `${livre} sur ${lignes.reduce((t, l) => t + (prevue(l) ?? Number(l.qte_finale) ?? 0), 0)}` : String(livre);
}

export function badgeEcart(l) {
  return el('span', { className: 'lv-tag t-n ch-ecart', text: `${l.qte_initiale} → ${l.qte_finale}` });
}

function detailLigne(l) {
  if (aEcart(l) || Number(l.qte_finale) === 0) {
    const texte = l.motif === 'Autre' && l.note ? l.note : l.motif;
    if (texte) return el('span', { className: 'ch-motif', text: texte });
  }
  return prevue(l) === null ? el('span', { className: 'lv-sub', text: 'Ajouté sur place' }) : null;
}

/** Feuille de la quantité : « Enregistrer » applique, la croix ferme sans rien changer. */
function ouvrirQuantite(action, contexte, ligne) {
  const { etape, liv, motifsEntreprise, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, redessiner, photoDeLigne } = contexte;
  const rep = reponseEtape(etape.code)[action.code] ?? {};
  const brouillon = { qte: Number(ligne.qte_finale) || 0, motif: ligne.motif ?? null, note: ligne.note ?? '', photo: rep.photos?.[ligne.id] ?? null };
  const photoInitiale = brouillon.photo;
  const corps = el('div', { className: 'lv-body' });
  const bouton = el('button', { type: 'button', className: 'lv-pill k co-pill', text: 'Enregistrer' });
  let feuille = null;
  let enregistre = false;
  const initiale = prevue(ligne);
  const complet = () => initiale === null || brouillon.qte === initiale
    || Boolean(brouillon.motif && (brouillon.motif !== 'Autre' || brouillon.note.trim()));
  const majBouton = () => {
    bouton.disabled = !complet();
    bouton.className = `lv-pill ${complet() ? 'k' : 'off'} co-pill`;
  };

  const dessiner = () => {
    const ecart = initiale !== null && brouillon.qte !== initiale;
    const note = el('input', { className: 'ch-note', attrs: { type: 'text', maxlength: '200', 'aria-label': 'Note', placeholder: 'Ex. : DLC au 26 décembre' } });
    note.value = brouillon.note;
    note.addEventListener('input', () => { brouillon.note = note.value; majBouton(); });
    const retour = initiale === null ? 0 : initiale - brouillon.qte;
    corps.replaceChildren(
      initiale === null ? el('span') : el('div', { className: 'lv-sub co-resume', text: `${initiale} prévu${initiale > 1 ? 's' : ''}` }),
      el('div', { className: 'lv-card ch-qte' }, [
        el('b', { className: 'lv-grow', text: 'Quantité livrée' }),
        compteur(brouillon.qte, { min: 0, surChange: (v) => { brouillon.qte = Math.min(999, v); dessiner(); } }),
      ]),
      ...(ecart ? [
        titreSection('MOTIF DE L’ÉCART', 'Obligatoire'),
        el('div', { className: 'co-motifs' }, motifsEntreprise.map((m) => el('button', {
          type: 'button', className: `lv-chip ch-chip${brouillon.motif === m ? ' sel' : ''}`, text: m,
          attrs: { 'aria-pressed': String(brouillon.motif === m) },
          on: { click: () => { brouillon.motif = m; dessiner(); } },
        }))),
      ] : []),
      titreSection('NOTE', ecart && brouillon.motif === 'Autre' ? 'Obligatoire' : 'Facultatif'),
      note,
      el('button', {
        type: 'button', className: 'co-ajout', on: {
          click: async () => {
            const id = await photoDeLigne(etape.code);
            if (!id) return;
            brouillon.photo = id;
            dessiner();
          },
        },
      }, [iconeLv('camera', { taille: 19, couleur: '#1C1C1E' }), el('span', { text: brouillon.photo ? 'Photo prise · la reprendre' : 'Ajouter une photo · facultatif' })]),
      retour > 0 ? el('div', { className: 'lv-sub co-resume', text: `${retour} à ramener au dépôt` }) : el('span'),
    );
    majBouton();
  };

  bouton.addEventListener('click', () => {
    if (!complet()) return;
    enregistre = true;
    ligne.qte_finale = brouillon.qte;
    const garde = initiale === null || brouillon.qte !== initiale;
    ligne.motif = garde ? (initiale === null ? ligne.motif : brouillon.motif) : null;
    ligne.note = brouillon.note.trim().slice(0, 200) || null;
    if (initiale === null && brouillon.qte === 0 && !ligne.motif) liv.lignes = liv.lignes.filter((x) => x.id !== ligne.id);
    if (brouillon.photo) {
      reponseEtape(etape.code)[action.code] = { ...rep, photos: { ...(rep.photos || {}), [ligne.id]: brouillon.photo } };
    }
    invaliderSiModifiee(etape.code);
    void sauverLivraisonLocale(liv);
    fermerFeuille(feuille);
    redessiner();
  });

  feuille = ouvrirFeuille([
    enteteFeuille(ligne.libelle, { fermer: () => fermerFeuille(feuille) }),
    corps,
    el('div', { className: 'lv-foot co-pied' }, [bouton]),
  ], {
    label: ligne.libelle,
    fermable: true,
    // Une photo prise puis abandonnée ne reste pas dans la preuve.
    surFermer: () => { if (!enregistre && brouillon.photo !== photoInitiale) void contexte.retirerPhoto(brouillon.photo); },
  });
  feuille.sheet.classList.add('co-feuille');
  dessiner();
}

/** Après un refus pour température : les produits refusés sont choisis par le chauffeur. */
function ouvrirChoixRefus(action, contexte) {
  const { etape, liv, invaliderSiModifiee, sauverLivraisonLocale, redessiner } = contexte;
  const motif = action.refus.motif;
  const choisis = new Set(lignesBl(liv).filter((l) => l.motif === motif).map((l) => l.id));
  const corps = el('div', { className: 'lv-body' });
  const bouton = el('button', { type: 'button', className: 'lv-pill k co-pill' });
  let feuille = null;

  const dessiner = () => {
    corps.replaceChildren(el('div', { className: 'lv-card co-carte' }, lignesBl(liv).map((l) => el('button', {
      type: 'button', className: 'lv-row', attrs: { role: 'checkbox', 'aria-checked': String(choisis.has(l.id)) },
      on: { click: () => { if (choisis.has(l.id)) choisis.delete(l.id); else choisis.add(l.id); dessiner(); } },
    }, [
      el('span', { className: `ch-case${choisis.has(l.id) ? ' is-coche' : ''}` }, choisis.has(l.id) ? [iconeLv('coche', { taille: 13, couleur: '#fff', epaisseur: 3.5 })] : []),
      el('b', { className: 'lv-grow', text: l.libelle }),
      el('b', { text: String(l.qte_finale) }),
    ]))));
    const n = choisis.size;
    bouton.textContent = `Refuser ${n} produit${n > 1 ? 's' : ''}`;
    bouton.disabled = n === 0;
    bouton.className = `lv-pill ${n ? 'k' : 'off'} co-pill`;
  };

  bouton.addEventListener('click', () => {
    for (const l of lignesBl(liv)) {
      if (choisis.has(l.id)) {
        l.qte_finale = 0;
        l.motif = motif;
      } else if (l.motif === motif && prevue(l) !== null && Number(l.qte_finale) === 0) {
        l.qte_finale = prevue(l);
        l.motif = null;
      }
    }
    invaliderSiModifiee(etape.code);
    void sauverLivraisonLocale(liv);
    fermerFeuille(feuille);
    redessiner();
  });

  feuille = ouvrirFeuille([
    enteteFeuille('Produits refusés', { fermer: () => fermerFeuille(feuille) }),
    corps,
    el('div', { className: 'lv-foot co-pied' }, [bouton]),
  ], { label: 'Produits refusés pour la température', fermable: true });
  feuille.sheet.classList.add('co-feuille');
  dessiner();
}

export function rendreLignes(action, contexte, { refusAttendu, ajouterProduit }) {
  const { liv } = contexte;
  const lignes = lignesBl(liv);
  const frag = document.createDocumentFragment();
  if (refusAttendu) {
    const fait = lignes.some((l) => l.motif === action.refus.motif);
    frag.append(el('div', { className: 'lv-card ch-refus' }, [
      el('div', { className: 'lv-grow' }, [
        el('b', { text: 'Produits refusés pour la température' }),
        el('div', { className: 'lv-sub', text: fait ? 'Produits choisis' : 'Indiquez les produits concernés' }),
      ]),
      el('button', { type: 'button', className: 'lv-pill w sm', text: 'Choisir les produits', on: { click: () => ouvrirChoixRefus(action, contexte) } }),
    ]));
  }
  frag.append(titreSection('BON DE LIVRAISON', totalBl(lignes)));
  frag.append(el('div', { className: 'lv-card co-carte' }, [
    ...lignes.map((l) => el('button', {
      type: 'button', className: `lv-row ch-ligne${aEcart(l) ? ' is-ecart' : ''}`, on: { click: () => ouvrirQuantite(action, contexte, l) },
    }, [
      el('span', { className: 'lv-grow' }, [el('b', { text: l.libelle }), detailLigne(l)]),
      aEcart(l) ? badgeEcart(l) : el('b', { className: 'ch-ligne__qte', text: String(l.qte_finale) }),
      iconeLv('chevron-droit', { taille: 12, couleur: '#8A8A8E' }),
    ])),
    el('button', { type: 'button', className: 'lv-row ch-ajout', on: { click: ajouterProduit } }, [
      iconeLv('plus', { taille: 16, couleur: '#0A5CC2' }), el('b', { text: 'Ajouter un produit' }),
    ]),
  ]));
  return frag;
}
