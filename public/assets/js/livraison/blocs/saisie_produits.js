// Bloc « saisie_produits » : produits périmés retirés.

import { el } from '../../ui/dom.js';
import { compteur, formaterCode, iconeLv } from '../ui.js';
import { ouvrirNouveauProduit, rechercherProduits, trouverParCode } from '../produits.js';
import { ouvrirScanner } from '../scan.js';
import { genererUuid } from './commun.js';
import { totauxLivraison } from '../regles.js';

export default {
  type: 'saisie_produits',

  satisfait(action, reponse, contexte) {
    if (reponse?.aucun === true) return true;
    return (contexte?.lignes || []).some((l) => l.type === 'perime');
  },

  rendre(action, contexte) {
    const { etape: etapeDef, liv, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, redessiner: dessiner } = contexte;
    const frag = document.createDocumentFragment();
    const rep = reponseEtape(etapeDef.code);
    const codeSaisie = action.code || 'saisie_perimes';
    const perimes = liv.lignes.filter((l) => l.type === 'perime');
    const totalArticles = perimes.reduce((s, l) => s + (Number(l.qte_finale) || 0), 0);

    frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: 'PRODUITS PÉRIMÉS RETIRÉS' }),
      el('span', { text: `${perimes.length} LIGNE${perimes.length > 1 ? 'S' : ''} · ${totalArticles} ARTICLE${totalArticles > 1 ? 'S' : ''}` }),
    ]));

    let requete = '';
    const boiteRes = el('div', { className: 'lv-card' });
    boiteRes.hidden = true;
    const champRech = el('input', {
      attrs: { type: 'text', placeholder: 'Rechercher un produit', 'aria-label': 'Rechercher un produit périmé' },
    });

    const ajouterPerime = (produit, source) => {
      const code = produit.code_barres || null;
      const existant = liv.lignes.find(
        (l) => l.type === 'perime' && ((produit.id && l.produit_id === produit.id) || (code && l.code_barres === code))
      );
      if (existant) {
        existant.qte_finale = Math.min(999, (Number(existant.qte_finale) || 0) + 1);
      } else {
        liv.lignes.push({
          id: genererUuid(),
          type: 'perime',
          produit_id: produit.id ?? null,
          code_barres: code,
          libelle: produit.libelle,
          qte_initiale: null,
          qte_finale: 1,
          motif: null,
          note: null,
          source,
        });
      }
      rep[codeSaisie] = { ...(rep[codeSaisie] || {}), aucun: false };
      invaliderSiModifiee(etapeDef.code);
      void sauverLivraisonLocale(liv);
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
        const row = el('button', {
          type: 'button',
          className: 'lv-row',
          on: { click: () => ajouterPerime(p, 'recherche') },
        }, [
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'lv-ttl', text: p.libelle }),
            p.code_barres ? el('div', { className: 'lv-mono', text: formaterCode(p.code_barres) }) : null,
          ]),
          iconeLv('plus', { taille: 16 }),
        ]);
        row.querySelector('.lv-ttl').style.fontWeight = '500';
        boiteRes.append(row);
      }
    };

    champRech.addEventListener('input', () => {
      requete = champRech.value;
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
            ajouterPerime(connu, 'scan');
            return;
          }
          const cree = await ouvrirNouveauProduit(code);
          if (cree) ajouterPerime(cree, 'scan');
        },
      },
    }, [iconeLv('scanner', { taille: 22, couleur: '#fff', epaisseur: 2 })]);

    const ligneRech = el('div', {}, [
      el('label', { className: 'lv-field lv-grow' }, [iconeLv('loupe', { taille: 16 }), champRech]),
      btnScan,
    ]);
    ligneRech.style.cssText = 'display:flex;gap:8px;align-items:center';
    frag.append(ligneRech, boiteRes);

    const carteLignes = el('div', { className: 'lv-card' });
    if (perimes.length === 0) {
      const estAucun = rep[codeSaisie]?.aucun === true;
      const chipAucun = el('button', {
        type: 'button',
        className: `lv-chip${estAucun ? ' sel' : ''}`,
        text: 'Aucun périmé',
        on: {
          click: () => {
            rep[codeSaisie] = { ...(rep[codeSaisie] || {}), aucun: !estAucun };
            invaliderSiModifiee(etapeDef.code);
            void sauverLivraisonLocale(liv);
            dessiner();
          },
        },
      });
      const videTxt = el('span', { className: 'lv-sub', text: 'Aucun périmé saisi' });
      videTxt.style.flex = '1';
      carteLignes.append(el('div', { className: 'lv-row' }, [videTxt, chipAucun]));
    } else {
      for (const l of perimes) {
        const sousTxt = l.source === 'scan' && l.code_barres
          ? `scanné · ${formaterCode(l.code_barres)}`
          : 'recherche manuelle';
        const ttl = el('div', { className: 'lv-ttl', text: l.libelle });
        ttl.style.fontWeight = '500';
        const stp = compteur(l.qte_finale, {
          min: 0,
          surChange: (v) => {
            if (v <= 0) {
              liv.lignes = liv.lignes.filter((x) => x.id !== l.id);
            } else {
              l.qte_finale = Math.min(999, v);
            }
            invaliderSiModifiee(etapeDef.code);
            void sauverLivraisonLocale(liv);
            dessiner();
          },
        });
        carteLignes.append(el('div', { className: 'lv-row' }, [
          el('div', { className: 'lv-grow' }, [ttl, el('div', { className: 'lv-mono', text: sousTxt })]),
          stp,
        ]));
      }
    }
    frag.append(carteLignes);
    return frag;
  },

  /** Tableau « PRODUITS RETIRÉS » de la clôture. */
  resumer(action, contexte) {
    const { liv, totaux } = contexte;
    const frag = document.createDocumentFragment();
    const perimes = liv.lignes.filter((l) => l.type === 'perime');
    frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: 'PRODUITS RETIRÉS · PÉRIMÉS' }),
      el('span', { text: 'QTÉ' }),
    ]));
    const cardPerimes = el('div', { className: 'lv-card' });
    if (perimes.length === 0) {
      const vide = el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun périmé' })]);
      vide.style.minHeight = '38px';
      cardPerimes.append(vide);
    } else {
      for (const l of perimes) {
        const ttl = el('span', { className: 'lv-grow lv-ttl', text: l.libelle });
        ttl.style.cssText = 'font-weight:500;font-size:14px';
        const row = el('div', { className: 'lv-row' }, [ttl, el('b', { text: String(l.qte_finale) })]);
        row.style.minHeight = '38px';
        cardPerimes.append(row);
      }
    }
    const totalVal = el('b', { text: String(totaux.totalPerimes) });
    totalVal.style.cssText = 'font-size:17px;color:#A4262C';
    const totalRow = el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow lv-ttl', text: 'Total retiré' }),
      totalVal,
    ]);
    totalRow.style.cssText = 'min-height:42px;border-top:1px solid rgba(0,0,0,.25);background:rgba(255,228,228,.6);border-radius:0 0 14px 14px';
    cardPerimes.append(totalRow);
    frag.append(cardPerimes);
    return frag;
  },


  /** Périmés sur la fiche : téléphone, bureau ou PDF. */
  fiche(action, donnees, support) {
    if (support === 'remise') return null;
    const lignes = donnees.lignes;
    const tot = totauxLivraison(lignes);
    const frag = document.createDocumentFragment();
    const wrap = frag;
    const colD = frag;
    const corpsImpression = frag;
    const perimes = lignes.filter((l) => l.type === 'perime');
    if (support === 'telephone') {
      wrap.append(el('div', { className: 'lv-cap' }, [el('span', { text: 'PRODUITS RETIRÉS · PÉRIMÉS' }), el('span', { text: 'QTÉ' })]));
      const cP = el('div', { className: 'lv-card' });
      if (perimes.length === 0) {
        cP.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [el('span', { className: 'lv-sub', text: 'Aucun périmé' })]));
      } else {
        for (const l of perimes) {
          cP.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [
            el('span', { className: 'lv-grow lv-ttl', text: l.libelle, attrs: { style: 'font-weight:500;font-size:14px' } }),
            el('b', { text: String(l.qte_finale) }),
          ]));
        }
      }
      cP.append(el('div', {
        className: 'lv-row',
        attrs: { style: 'min-height:42px;border-top:1px solid rgba(0,0,0,.25);background:rgba(255,228,228,.6);border-radius:0 0 14px 14px' },
      }, [
        el('span', { className: 'lv-grow lv-ttl', text: 'Total retiré' }),
        el('b', { text: String(tot.totalPerimes), attrs: { style: 'font-size:17px;color:#A4262C' } }),
      ]));
      wrap.append(cP);
    } else if (support === 'bureau') {
      const totalPerimes = totauxLivraison(lignes).totalPerimes;
      colD.append(el('div', { className: 'lv-cap' }, [
        el('span', { text: 'PÉRIMÉS RETIRÉS' }),
        el('span', { text: `${totalPerimes} ARTICLE${totalPerimes > 1 ? 'S' : ''}` }),
      ]));
      const cardPer = el('div', { className: 'lv-card' });
      if (perimes.length === 0) {
        cardPer.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [el('span', { className: 'lv-sub', text: 'Aucun périmé' })]));
      } else {
        for (const l of perimes) {
          const ttl = el('span', { className: 'lv-grow', text: l.libelle });
          ttl.style.fontSize = '13px';
          cardPer.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [
            ttl,
            el('span', { className: 'lv-mono', text: l.source === 'scan' ? 'scanné' : 'recherche' }),
            el('b', { text: String(l.qte_finale), attrs: { style: 'width:24px;text-align:right' } }),
          ]));
        }
      }
      colD.append(cardPer);
    } else {
      corpsImpression.append(el('div', { className: 'imp-sec-head' }, [
        el('h2', { text: 'Périmés retirés' }),
      ]));
      const tablePer = el('table', { className: 'imp-tbl imp-tbl--per' }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: 'Produit' }),
          el('th', { className: 'imp-col-cb', text: 'Code-barres' }),
          el('th', { className: 'imp-col-saisie', text: 'Saisie' }),
          el('th', { className: 'imp-col-qte imp-num', text: 'Quantité' }),
        ])]),
        el('tbody', {}, [
          ...perimes.map((l) => el('tr', {}, [
            el('td', { text: l.libelle || '—' }),
            el('td', { className: 'imp-cb', text: l.code_barres || '—' }),
            el('td', { text: l.source === 'scan' ? 'Scanné' : 'Recherche' }),
            el('td', { className: 'imp-num imp-gras', text: String(l.qte_finale) }),
          ])),
          el('tr', { className: 'imp-total-row' }, [
            el('td', { attrs: { colspan: '3' }, text: 'Total' }),
            el('td', { className: 'imp-num', text: String(tot.totalPerimes) }),
          ]),
        ]),
      ]);
      corpsImpression.append(tablePer);
    }
    return frag;
  },
};
