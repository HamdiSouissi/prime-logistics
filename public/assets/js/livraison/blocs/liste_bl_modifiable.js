// Bloc « liste_bl_modifiable » : bon de livraison avec écarts et motifs.

import { el } from '../../ui/dom.js';
import { compteur, enteteFeuille, fermerFeuille, formaterCode, formaterHeure, iconeLv, ouvrirFeuille } from '../ui.js';
import { motifCourt } from '../regles.js';
import { ouvrirNouveauProduit, rechercherProduits, trouverParCode } from '../produits.js';
import { ouvrirScanner } from '../scan.js';
import { genererUuid } from './commun.js';
import { totauxLivraison } from '../regles.js';
import { celluleEcartPdf, nomCourtPrenomInit } from './pdf.js';
import { aEcart, badgeEcart, lignesBl, rendreLignes, totalBl } from './liste_bl_feuille.js';
import { titreSection } from './commun.js';

function ouvrirRechercheAjoutBl(contexte) {
  const { liv, aPrepare, sauverLivraisonLocale, redessiner: dessiner } = contexte;
  const conteneur = el('div', { className: 'lv-sheet-inner' });
  conteneur.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
  let modale = null;
  let requete = '';

  const champ = el('input', {
    attrs: { type: 'text', placeholder: 'Produit ou code-barres', 'aria-label': 'Rechercher un produit à ajouter' },
  });
  const boiteRes = el('div', { className: 'lv-card' });
  boiteRes.hidden = true;

  const ajouterAuBl = (produit, source) => {
    const code = produit.code_barres || null;
    const existant = liv.lignes.find(
      (l) => l.type === 'bl' && ((produit.id && l.produit_id === produit.id) || (code && l.code_barres === code))
    );
    if (existant) {
      existant.qte_finale = Math.min(999, (Number(existant.qte_finale) || 0) + 1);
    } else {
      liv.lignes.push({
        id: genererUuid(),
        type: 'bl',
        produit_id: produit.id ?? null,
        code_barres: code,
        libelle: produit.libelle,
        qte_initiale: null,
        qte_finale: 1,
        motif: aPrepare ? 'Ajouté sur place' : null,
        note: null,
        source,
      });
    }
    void sauverLivraisonLocale(liv);
    if (modale) fermerFeuille(modale);
    dessiner();
  };

  const majResultats = () => {
    boiteRes.replaceChildren();
    if (requete.trim().length < 2) {
      boiteRes.hidden = true;
      return;
    }
    const res = rechercherProduits(requete, 6);
    boiteRes.hidden = false;
    if (res.length === 0) {
      boiteRes.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun produit trouvé' })]));
      return;
    }
    for (const p of res) {
      const ligne = el('button', {
        type: 'button',
        className: 'lv-row',
        on: { click: () => ajouterAuBl(p, 'recherche') },
      }, [
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'lv-ttl', text: p.libelle }),
          p.code_barres ? el('div', { className: 'lv-mono', text: formaterCode(p.code_barres) }) : null,
        ]),
        iconeLv('chevron-droit', { taille: 12, couleur: '#8A8A8E' }),
      ]);
      ligne.firstElementChild.nextSibling || null;
      ligne.querySelector('.lv-ttl').style.fontWeight = '500';
      boiteRes.append(ligne);
    }
  };

  champ.addEventListener('input', () => {
    requete = champ.value;
    majResultats();
  });

  const btnScan = el('button', {
    type: 'button',
    className: 'lv-sq',
    attrs: { 'aria-label': 'Scanner un code-barres' },
    on: {
      click: async () => {
        const code = await ouvrirScanner();
        if (!code) return;
        const connu = trouverParCode(code);
        if (connu) {
          ajouterAuBl(connu, 'scan');
          return;
        }
        const cree = await ouvrirNouveauProduit(code);
        if (cree) ajouterAuBl(cree, 'scan');
      },
    },
  }, [iconeLv('scanner', { taille: 22, couleur: '#fff', epaisseur: 2 })]);

  const ligneRech = el('div', {}, [
    el('label', { className: 'lv-field lv-grow' }, [iconeLv('loupe', { taille: 16 }), champ]),
    btnScan,
  ]);
  ligneRech.style.cssText = 'display:flex;gap:8px;align-items:center';

  const corps = el('div', { className: 'lv-body' }, [ligneRech, boiteRes]);
  conteneur.append(
    enteteFeuille('Ajouter un produit', { fermer: () => modale && fermerFeuille(modale) }),
    corps,
  );
  modale = ouvrirFeuille(conteneur, {
    label: 'Ajouter un produit',
    fermable: true,
    surFermer: () => {},
  });
  requestAnimationFrame(() => champ.focus());
}

/** Après un refus pour température (action « refus »), une ligne au moins porte le motif prévu. */
export function produitsRefusesAttendus(action, reponses) {
  const refus = action?.refus;
  if (!refus) return false;
  return Object.values(reponses?.[refus.etape] ?? {}).some((r) => r?.decision === 'refuse');
}

function refusRespecte(action, contexte) {
  if (!produitsRefusesAttendus(action, contexte?.reponses)) return true;
  return (contexte.lignes ?? []).some((l) => l.type === 'bl' && l.motif === action.refus.motif);
}

export default {
  type: 'liste_bl_modifiable',

  satisfait(action, reponse, contexte) {
    if (!refusRespecte(action, contexte)) return false;
    const bl = (contexte?.lignes || []).filter((l) => l.type === 'bl');
    if (bl.length === 0) return !action?.obligatoire;
    return bl.every((l) => {
      if (l.qte_initiale === null || l.qte_initiale === undefined) return true;
      if (Number(l.qte_finale) === Number(l.qte_initiale)) return true;
      const motif = String(l.motif ?? '').trim();
      if (!motif) return false;
      return !(motif === 'Autre' && !String(l.note ?? '').trim());
    });
  },

  rendre(action, contexte) {
    const {
      etape: etapeDef, liv, etat, aPrepare, nomPreparateur, motifsEntreprise,
      invaliderSiModifiee, sauverLivraisonLocale, redessiner: dessiner, majBoutonsPied,
    } = contexte;
    if (action.saisie === 'feuille') {
      return rendreLignes(action, contexte, {
        refusAttendu: produitsRefusesAttendus(action, liv.reponses),
        ajouterProduit: () => ouvrirRechercheAjoutBl(contexte),
      });
    }
    const frag = document.createDocumentFragment();
    const lignes = liv.lignes.filter((l) => l.type === 'bl');
    const nbEcarts = lignes.filter((l) => l.qte_initiale !== null && Number(l.qte_finale) !== Number(l.qte_initiale)).length;
    const titreBl = contexte.def?.fiche === 'etapes' && action.libelle ? action.libelle.toLocaleUpperCase('fr-FR') : 'BL';
    const capGauche = nomPreparateur ? `${titreBl} · PRÉPARÉ PAR ${String(nomPreparateur).toUpperCase()}` : titreBl;
    const capDroite = aPrepare
      ? `${lignes.length} LIGNE${lignes.length > 1 ? 'S' : ''} · ${nbEcarts} ÉCART${nbEcarts > 1 ? 'S' : ''}`
      : `${lignes.length} LIGNE${lignes.length > 1 ? 'S' : ''}`;

    frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: capGauche }),
      el('span', { text: capDroite }),
    ]));

    const carteBl = el('div', { className: 'lv-card' });
    for (const l of lignes) {
      const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
      const modifiee = !ajoutee && Number(l.qte_finale) !== Number(l.qte_initiale);
      const manqueMotif = modifiee && (!l.motif || (l.motif === 'Autre' && !String(l.note ?? '').trim()));
      const enEdition = etat.ligneBlEditee === l.id || manqueMotif;

      const surChangeQte = (v) => {
        const min = ajoutee ? 0 : 0;
        const nouvelleQte = Math.max(min, Math.min(999, v));
        if (ajoutee && nouvelleQte === 0) {
          liv.lignes = liv.lignes.filter((x) => x.id !== l.id);
          if (etat.ligneBlEditee === l.id) etat.ligneBlEditee = null;
        } else {
          l.qte_finale = nouvelleQte;
          if (!ajoutee && nouvelleQte === Number(l.qte_initiale)) {
            l.motif = null;
            l.note = null;
            if (etat.ligneBlEditee === l.id) etat.ligneBlEditee = null;
          } else if (!ajoutee) {
            etat.ligneBlEditee = l.id;
          }
        }
        invaliderSiModifiee(etapeDef.code);
        void sauverLivraisonLocale(liv);
        dessiner();
      };

      const stp = compteur(l.qte_finale, {
        min: ajoutee ? 0 : 0,
        actif: enEdition,
        surChange: surChangeQte,
      });

      if (!ajoutee && enEdition) {
        const bloc = el('div', {});
        bloc.style.cssText = 'border-top:.5px solid rgba(0,0,0,.1);background:rgba(255,255,255,.55);padding:10px 12px;display:flex;flex-direction:column;gap:8px';
        const ttl = el('div', { className: 'lv-ttl', text: l.libelle });
        ttl.style.fontWeight = '500';
        const tagEcart = el('span', { className: 'lv-tag t-o' }, [
          el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
          document.createTextNode(` → ${l.qte_finale}`),
        ]);
        const colEd = el('div', { className: 'lv-grow' }, [ttl, tagEcart]);
        colEd.style.cssText = 'display:flex;flex-direction:column;gap:4px;align-items:flex-start';
        const enteteL = el('div', {}, [colEd, stp]);
        enteteL.style.cssText = 'display:flex;align-items:center;gap:10px';
        bloc.append(enteteL);

        const reqTxt = el('div', { text: 'Motif obligatoire' });
        reqTxt.style.cssText = 'font-size:12px;font-weight:600;color:#A4262C';
        bloc.append(reqTxt);

        const chips = el('div', {});
        chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px';
        for (const motif of motifsEntreprise) {
          const sel = l.motif === motif;
          chips.append(el('button', {
            type: 'button',
            className: `lv-chip${sel ? ' sel' : ''}`,
            text: motif,
            on: {
              click: () => {
                l.motif = motif;
                if (motif !== 'Autre') {
                  l.note = null;
                  etat.ligneBlEditee = null;
                }
                invaliderSiModifiee(etapeDef.code);
                void sauverLivraisonLocale(liv);
                dessiner();
              },
            },
          }));
        }
        bloc.append(chips);

        if (l.motif === 'Autre') {
          const inputAutre = el('input', {
            attrs: {
              type: 'text',
              maxlength: '200',
              placeholder: 'Précisez le motif',
              'aria-label': 'Précisez le motif',
            },
          });
          inputAutre.value = l.note ?? '';
          inputAutre.addEventListener('input', () => {
            l.note = inputAutre.value.trim().slice(0, 200);
            invaliderSiModifiee(etapeDef.code);
            void sauverLivraisonLocale(liv);
            majBoutonsPied();
          });
          inputAutre.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && l.note) {
              etat.ligneBlEditee = null;
              dessiner();
            }
          });
          bloc.append(el('label', { className: 'lv-field' }, [inputAutre]));
        }
        carteBl.append(bloc);
      } else if (modifiee) {
        const ttl = el('div', { className: 'lv-ttl', text: l.libelle });
        ttl.style.fontWeight = '500';
        const col = el('div', { className: 'lv-grow' }, [
          ttl,
          el('div', { attrs: { style: 'display:flex;gap:6px;flex-wrap:wrap' } }, [
            el('span', { className: 'lv-tag t-n' }, [
              el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
              document.createTextNode(' → '),
              el('b', { text: String(l.qte_finale) }),
            ]),
            el('button', {
              type: 'button',
              className: 'lv-tag t-o',
              text: l.motif === 'Autre' && l.note ? `${l.motif} · ${l.note}` : l.motif,
              on: {
                click: () => {
                  etat.ligneBlEditee = l.id;
                  dessiner();
                },
              },
            }),
          ]),
        ]);
        col.style.cssText = 'display:flex;flex-direction:column;gap:6px';
        const row = el('div', { className: 'lv-row' }, [col, stp]);
        row.style.cssText = 'align-items:flex-start;padding-top:10px;padding-bottom:10px';
        carteBl.append(row);
      } else {
        const ttl = el('div', { className: 'lv-ttl', text: l.libelle });
        ttl.style.fontWeight = '500';
        const info = ajoutee
          ? (aPrepare
            ? el('span', { className: 'lv-tag t-o', text: 'Ajouté sur place' })
            : el('div', { className: 'lv-sub', text: 'Saisi sur place' }))
          : el('div', { className: 'lv-sub', text: 'Conforme' });
        if (!ajoutee || !aPrepare) info.style.fontSize = '12px';
        carteBl.append(el('div', { className: 'lv-row' }, [
          el('div', { className: 'lv-grow' }, [ttl, info]),
          stp,
        ]));
      }
    }

    const txtAjout = el('span', {
      className: 'lv-grow',
      text: aPrepare ? 'Ajouter un produit non prévu' : 'Ajouter un produit',
    });
    txtAjout.style.cssText = 'font-size:14px;font-weight:600;color:#0A6CE0';
    const rowAjout = el('button', {
      type: 'button',
      className: 'lv-row',
      on: { click: () => ouvrirRechercheAjoutBl(contexte) },
    }, [iconeLv('plus', { taille: 16, stroke: '#0A6CE0' }), txtAjout]);
    rowAjout.style.minHeight = '44px';
    carteBl.append(rowAjout);

    frag.append(carteBl);
    return frag;
  },

  /** Tableau « PRODUITS LIVRÉS » de la clôture. */
  /** Rien n'a été livré : le bouton du bas propose de déclarer l'échec. */
  echecPropose(action, contexte) {
    if (action.saisie !== 'feuille') return null;
    const lignes = lignesBl(contexte.liv);
    return lignes.length && lignes.every((l) => Number(l.qte_finale) === 0) ? 'Rien n’a été livré · déclarer un échec' : null;
  },

  resumer(action, contexte) {
    const { liv, def, aPrepare, totaux } = contexte;
    const frag = document.createDocumentFragment();
    if ((def.etapes || []).some((e) => (e.actions || []).some((a) => a.bloc === 'liste_bl_modifiable' && a.saisie === 'feuille'))) {
      const toutes = lignesBl(liv);
      frag.append(titreSection('MARCHANDISE'), el('div', { className: 'lv-card co-carte' }, [
        ...toutes.filter(aEcart).map((l) => el('div', { className: 'lv-row' }, [
          el('span', { className: 'lv-grow' }, [el('b', { text: l.libelle }), el('span', { className: 'ch-motif is-gris', text: l.motif || '' })]),
          badgeEcart(l),
        ])),
        el('div', { className: 'lv-row ch-total' }, [el('b', { className: 'lv-grow', text: 'Total livré' }), el('b', { text: totalBl(toutes) })]),
      ]));
      return frag;
    }
    const bl = liv.lignes.filter((l) => l.type === 'bl');
    frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: 'PRODUITS LIVRÉS · BL' }),
      el('span', { text: 'QTÉ' }),
    ]));
    const cardBl = el('div', { className: 'lv-card' });
    for (const l of bl) {
      const ttl = el('span', { className: 'lv-grow lv-ttl', text: l.libelle });
      ttl.style.cssText = 'font-weight:500;font-size:14px';
      const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
      const ecart = !ajoutee && Number(l.qte_finale) !== Number(l.qte_initiale);
      let badge = null;
      if (ajoutee) {
        badge = el('span', { className: 'lv-tag t-o', text: 'Ajouté' });
      } else if (ecart) {
        badge = el('span', { className: 'lv-tag t-o' }, [
          el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
          document.createTextNode(` → ${l.qte_finale}${l.motif ? ` · ${motifCourt(l.motif)}` : ''}`),
        ]);
      }
      const qte = el('b', { text: String(l.qte_finale) });
      qte.style.cssText = 'min-width:18px;text-align:right';
      const row = el('div', { className: 'lv-row' }, [ttl, badge, qte]);
      row.style.minHeight = '38px';
      cardBl.append(row);
    }
    const prevuSub = aPrepare ? el('span', { className: 'lv-sub', text: `prévu ${totaux.totalBlPrevu}` }) : null;
    if (prevuSub) prevuSub.style.fontSize = '12px';
    const totalBlVal = el('b', { text: String(totaux.totalBlLivre) });
    totalBlVal.style.cssText = 'font-size:17px;color:#1E6B32';
    const totalBlRow = el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow lv-ttl', text: 'Total livré' }),
      prevuSub,
      totalBlVal,
    ]);
    totalBlRow.style.cssText = 'min-height:42px;border-top:1px solid rgba(0,0,0,.25);background:rgba(230,244,234,.7);border-radius:0 0 14px 14px';
    cardBl.append(totalBlRow);
    frag.append(cardBl);
    return frag;
  },


  /** Bon de livraison sur la fiche : téléphone, bureau ou PDF. */
  fiche(action, donnees, support) {
    if (support === 'remise') return null;
    const { lignes, preparation: prep, aPrepa } = donnees;
    const tot = totauxLivraison(lignes);
    const bl = lignes.filter((l) => l.type === 'bl');
    const frag = document.createDocumentFragment();
    const wrap = frag;
    const corpsImpression = frag;
    if (support === 'telephone') {
        wrap.append(el('div', { className: 'lv-cap' }, [el('span', { text: 'PRODUITS LIVRÉS · BL' }), el('span', { text: 'QTÉ' })]));
      const cB = el('div', { className: 'lv-card' });
      for (const l of bl) {
        const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
        const ecart = !ajoutee && Number(l.qte_finale) !== Number(l.qte_initiale);
        const badge = ajoutee
          ? el('span', { className: 'lv-tag t-o', text: 'Ajouté' })
          : ecart
            ? el('span', { className: 'lv-tag t-o' }, [
              el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
              document.createTextNode(` → ${l.qte_finale}${l.motif ? ` · ${l.motif_court || motifCourt(l.motif)}` : ''}`),
            ])
            : null;
        cB.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [
          el('span', { className: 'lv-grow lv-ttl', text: l.libelle, attrs: { style: 'font-weight:500;font-size:14px' } }),
          badge,
          el('b', { text: String(l.qte_finale), attrs: { style: 'min-width:18px;text-align:right' } }),
        ]));
      }
      cB.append(el('div', {
        className: 'lv-row',
        attrs: { style: 'min-height:42px;border-top:1px solid rgba(0,0,0,.25);background:rgba(230,244,234,.7);border-radius:0 0 14px 14px' },
      }, [
        el('span', { className: 'lv-grow lv-ttl', text: 'Total livré' }),
        aPrepa ? el('span', { className: 'lv-sub', text: `prévu ${tot.totalBlPrevu}`, attrs: { style: 'font-size:12px' } }) : null,
        el('b', { text: String(tot.totalBlLivre), attrs: { style: 'font-size:17px;color:#1E6B32' } }),
      ]));
      wrap.append(cB);
    } else if (support === 'bureau') {
        const nbEcarts = bl.filter((l) => l.qte_initiale !== null && Number(l.qte_finale) !== Number(l.qte_initiale)).length;
      const prepaTxt = prep?.prepare_par
        ? `BON DE LIVRAISON · PRÉPARÉ PAR ${String(prep.prepare_par).toUpperCase()}${prep.prepare_le ? ` ${formaterHeure(prep.prepare_le)}` : ''}`
        : 'BON DE LIVRAISON';
      frag.append(el('div', { className: 'lv-cap' }, [
        el('span', { text: prepaTxt }),
        el('span', { text: `${nbEcarts} ÉCART${nbEcarts > 1 ? 'S' : ''}` }),
      ]));

      const cardTab = el('div', { className: 'lv-card' });
      cardTab.style.overflow = 'hidden';
      const thStyle = 'font-size:12px;font-weight:600;color:#545458;padding:6px 10px';
      const tbody = el('tbody');
      let depliesConformes = false;

      const remplirTableauBl = () => {
        tbody.replaceChildren();
        const conformes = bl.filter((l) => l.qte_initiale !== null && Number(l.qte_finale) === Number(l.qte_initiale));
        const nonConformes = bl.filter((l) => l.qte_initiale === null || Number(l.qte_finale) !== Number(l.qte_initiale));
        const ordonnes = [...nonConformes, ...conformes];
        const visibles = depliesConformes ? ordonnes : ordonnes.slice(0, 5);
        const cachesCount = Math.max(0, ordonnes.length - visibles.length);

        for (const l of visibles) {
          const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
          const ecart = !ajoutee && Number(l.qte_finale) !== Number(l.qte_initiale);
          const tr = el('tr');
          if (ecart || ajoutee) tr.style.background = 'rgba(255,240,214,.5)';
          const tdStyle = 'padding:7px 10px;font-size:13px;border-top:.5px solid rgba(0,0,0,.08)';
          const tdNom = el('td', { text: l.libelle, attrs: { style: tdStyle } });
          const tdPrev = el('td', {
            attrs: { style: `${tdStyle};text-align:right` },
          }, ajoutee
            ? [document.createTextNode('—')]
            : ecart
              ? [el('span', { className: 'lv-strike', text: String(l.qte_initiale) })]
              : [document.createTextNode(String(l.qte_initiale))]);
          const tdLiv = el('td', {
            text: String(l.qte_finale),
            attrs: { style: `${tdStyle};text-align:right;font-weight:${ecart ? '700' : '600'}` },
          });
          const motifComplet = ajoutee
            ? 'Ajouté sur place'
            : ecart
              ? (l.motif === 'Autre' && l.note ? `${l.motif} · ${l.note}` : (l.motif || ''))
              : '';
          const tdMot = el('td', { attrs: { style: tdStyle } }, motifComplet
            ? [el('span', { className: 'lv-tag t-o', text: motifComplet })]
            : []);
          tr.append(tdNom, tdPrev, tdLiv, tdMot);
          tbody.append(tr);
        }

        if (cachesCount > 0) {
          const tdMore = el('td', {
            attrs: { colspan: '4', style: 'padding:8px 10px;font-size:13px;border-top:.5px solid rgba(0,0,0,.08);text-align:center' },
          }, [
            el('button', {
              type: 'button',
              className: 'lv-link',
              text: `+ ${cachesCount} autre${cachesCount > 1 ? 's' : ''} ligne${cachesCount > 1 ? 's' : ''} conforme${cachesCount > 1 ? 's' : ''}`,
              on: { click: () => { depliesConformes = true; remplirTableauBl(); } },
            }),
          ]);
          tbody.append(el('tr', {}, [tdMore]));
        }
      };
      remplirTableauBl();

      const table = el('table', { attrs: { style: 'width:100%;border-collapse:collapse' } }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: 'Produit', attrs: { style: `${thStyle};text-align:left` } }),
          el('th', { text: 'Prévu', attrs: { style: `${thStyle};text-align:right` } }),
          el('th', { text: 'Livré', attrs: { style: `${thStyle};text-align:right` } }),
          el('th', { text: 'Motif', attrs: { style: `${thStyle};text-align:left` } }),
        ])]),
        tbody,
      ]);
      cardTab.append(table);
      frag.append(cardTab);
    } else {
      const prepaDroite = prep?.prepare_par
        ? `Préparé par ${nomCourtPrenomInit(prep.prepare_par)}${prep.prepare_le ? ` · ${formaterHeure(prep.prepare_le)}` : ''}`
        : '';
      frag.append(el('div', { className: 'imp-sec-head' }, [
        el('h2', { text: 'Bon de livraison' }),
        prepaDroite ? el('span', { className: 'imp-sec-sub', text: prepaDroite }) : null,
      ]));
      if (bl.length === 0) {
        corpsImpression.append(el('p', { className: 'imp-vide', text: 'Aucune ligne sur le bon de livraison.' }));
      } else {
        const ecartTotal = tot.totalBlLivre - tot.totalBlPrevu;
        const tableBl = el('table', { className: 'imp-tbl imp-tbl--bl' }, [
          el('thead', {}, [el('tr', {}, [
            el('th', { text: 'Produit' }),
            el('th', { className: 'imp-col-cb', text: 'Code-barres' }),
            el('th', { className: 'imp-col-qte imp-num', text: 'Prévu' }),
            el('th', { className: 'imp-col-qte imp-num', text: 'Livré' }),
            el('th', { className: 'imp-col-qte imp-num', text: 'Écart' }),
            el('th', { className: 'imp-col-motif', text: 'Motif' }),
          ])]),
          el('tbody', {}, [
            ...bl.map((l) => {
              const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
              const qFin = Number(l.qte_finale || 0);
              const qInit = ajoutee ? 0 : Number(l.qte_initiale || 0);
              const ecart = ajoutee ? qFin : (qFin - qInit);
              const motifTxt = ajoutee
                ? 'Ajouté sur place'
                : (l.motif ? (l.motif === 'Autre' && l.note ? `${l.motif} · ${l.note}` : l.motif) : '');
              return el('tr', {}, [
                el('td', { text: l.libelle || '—' }),
                el('td', { className: 'imp-cb', text: l.code_barres || '—' }),
                el('td', { className: `imp-num${ajoutee ? ' imp-sec' : ''}`, text: ajoutee ? 'Ajouté' : String(qInit) }),
                el('td', { className: 'imp-num imp-gras', text: String(qFin) }),
                celluleEcartPdf(ecart),
                el('td', { text: motifTxt }),
              ]);
            }),
            el('tr', { className: 'imp-total-row' }, [
              el('td', { attrs: { colspan: '2' }, text: 'Total' }),
              el('td', { className: 'imp-num', text: String(tot.totalBlPrevu) }),
              el('td', { className: 'imp-num', text: String(tot.totalBlLivre) }),
              celluleEcartPdf(ecartTotal),
              el('td', { text: '' }),
            ]),
          ]),
        ]);
        corpsImpression.append(tableBl);
      }
    }
    return frag;
  },
};
