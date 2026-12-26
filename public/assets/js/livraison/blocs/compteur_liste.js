// Bloc « compteur_liste » : contenants consignés livrés et repris.

import { el } from '../../ui/dom.js';
import { compteur, enteteFeuille, fermerFeuille, ouvrirFeuille } from '../ui.js';
import { appliquerMouvements, chargerConsignes, soldesDuPoint } from '../consignes.js';
import { titreSection } from './commun.js';

const quantites = (rep, code) => ({ livre: Number(rep?.lignes?.[code]?.livre) || 0, repris: Number(rep?.lignes?.[code]?.repris) || 0 });

/** Contenants affichés : les actifs, ceux déjà comptés et ceux ajoutés à la main. */
function visibles(action, rep) {
  return (action.articles || []).filter((a) => a.actif || rep?.lignes?.[a.code] || (rep?.ajoutes || []).includes(a.code));
}

function reponseBloc(def, liv, action) {
  const etape = (def.etapes || []).find((e) => (e.actions || []).some((a) => a.code === action.code));
  return liv.reponses?.[etape?.code]?.[action.code] ?? null;
}

/** Lignes livrées ou reprises, avec le solde après la livraison quand il est connu. */
export function tableauConsignes(lignes, soldes, action = null) {
  const rang = (cellules, classe = '') => el('div', { className: `ch-tab__rang${classe}` }, cellules.map((c) => el('span', { text: c })));
  return el('div', { className: 'lv-card ch-tab', attrs: { role: 'table' } }, [
    rang([action?.colonne_article ?? 'Contenant', action?.libelle_livre ?? 'Livrés', action?.libelle_repris ?? 'Repris', soldes ? action?.colonne_solde ?? 'Solde' : ''], ' is-tete'),
    // Un support sans retour n'est ni rendu ni dû.
    ...lignes.map((l) => rang([l.libelle, String(l.livre), l.sans_retour ? '–' : String(l.repris),
      l.sans_retour ? '–' : soldes ? String(soldes[l.code] ?? 0) : ''])),
  ]);
}

/** « 4 livrées, 3 rendues, 1 due de plus » : sur les supports avec retour. */
function bonEchange(action, rep, soldesConnus) {
  const avecRetour = (action.articles || []).filter((a) => !a.sans_retour).map((a) => quantites(rep, a.code));
  const livres = avecRetour.reduce((n, q) => n + q.livre, 0);
  const repris = avecRetour.reduce((n, q) => n + q.repris, 0);
  if (!livres && !repris) return null;
  const ecart = livres - repris;
  const s = (n) => (n > 1 ? 's' : '');
  const dues = !soldesConnus ? null
    : ecart === 0 ? 'aucune due de plus' : `${Math.abs(ecart)} due${s(Math.abs(ecart))} de ${ecart > 0 ? 'plus' : 'moins'}`;
  return el('div', { className: 'lv-card lv-row pa-bon' }, [
    el('span', { className: 'lv-grow' }, [
      el('span', { className: 'pa-fort', text: 'Bon d’échange' }),
      el('span', { className: 'lv-sub co-bloc', text: [`${livres} livrée${s(livres)}`, `${repris} rendue${s(repris)}`, dues].filter(Boolean).join(', ') }),
    ]),
    el('span', { className: 'lv-tag t-n', text: 'Dans la fiche' }),
  ]);
}

function lignesSaisies(action, rep) {
  return (action.articles || [])
    .map((a) => ({ code: a.code, libelle: a.libelle, ...(a.sans_retour ? { sans_retour: true } : {}), ...quantites(rep, a.code) }))
    .filter((l) => l.livre > 0 || l.repris > 0);
}

export default {
  type: 'compteur_liste',

  satisfait(action, reponse) {
    if (reponse?.aucun === true) return true;
    return Object.values(reponse?.lignes ?? {}).some((l) => Number(l?.livre) > 0 || Number(l?.repris) > 0);
  },

  async charger(action, contexte) {
    await chargerConsignes(contexte.tour);
  },

  rendre(action, contexte) {
    const { etape, liv, tour, arret, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, redessiner } = contexte;
    const rep = reponseEtape(etape.code)[action.code] ?? {};
    const soldes = soldesDuPoint(tour, arret.placeId);
    const ecrire = (suite) => {
      reponseEtape(etape.code)[action.code] = suite;
      invaliderSiModifiee(etape.code);
      void sauverLivraisonLocale(liv);
      redessiner();
    };

    const frag = document.createDocumentFragment();
    frag.append(titreSection(String(action.libelle).toLocaleUpperCase('fr-FR'), action.obligatoire ? 'Obligatoire' : ''));
    const liste = visibles(action, rep);
    if (liste.length) {
      frag.append(el('div', { className: 'lv-card co-carte ch-contenants' }, liste.map((article) => {
        const q = quantites(rep, article.code);
        const avant = soldes && !article.sans_retour ? Number(soldes[article.code]) || 0 : null;
        const colonne = (cle, libelle) => el('div', { className: 'ch-contenant__col' }, [
          el('span', { className: 'lv-sub', text: libelle }),
          compteur(q[cle], {
            min: 0,
            surChange: (v) => ecrire({ ...rep, aucun: false, lignes: { ...(rep.lignes || {}), [article.code]: { ...q, [cle]: Math.min(999, v) } } }),
          }),
        ]);
        const apres = avant === null ? null : avant + q.livre - q.repris;
        return el('div', { className: 'ch-contenant' }, [
          el('div', { className: 'ch-contenant__tete' }, [
            el('b', { className: 'lv-grow', text: article.libelle }),
            article.sans_retour ? el('span', { className: 'lv-sub', text: 'Sans retour' }) : null,
            avant === null ? null : el('span', { className: `lv-sub${apres < 0 ? ' ch-haut' : ''}` }, [
              el('span', { text: `${action.libelle_solde ?? 'Chez le client'} : ${avant} → ` }),
              el('b', { text: String(apres) }),
            ]),
          ]),
          el('div', { className: 'ch-contenant__cols' }, [
            colonne('livre', action.libelle_livre ?? 'Livrés'),
            article.sans_retour ? null : colonne('repris', action.libelle_repris ?? 'Repris'),
          ].filter(Boolean)),
        ]);
      })));
    }

    if (action.bon_echange) {
      const bon = bonEchange(action, rep, Boolean(soldes));
      if (bon) frag.append(bon);
    }
    const autres = (action.articles || []).filter((a) => !liste.includes(a));
    if (autres.length) {
      frag.append(el('button', {
        type: 'button', className: 'co-lien', text: action.libelle_ajout ?? 'Ajouter un autre contenant',
        on: {
          click: () => {
            let feuille = null;
            feuille = ouvrirFeuille([
              enteteFeuille(action.libelle_ajout ?? 'Ajouter un contenant', { fermer: () => fermerFeuille(feuille) }),
              el('div', { className: 'lv-body' }, [el('div', { className: 'lv-card co-carte' }, autres.map((a) => el('button', {
                type: 'button', className: 'lv-row',
                on: { click: () => { fermerFeuille(feuille); ecrire({ ...rep, ajoutes: [...(rep.ajoutes || []), a.code] }); } },
              }, [el('b', { className: 'lv-grow', text: a.libelle })])))]),
            ], { label: action.libelle_ajout ?? 'Ajouter un contenant', fermable: true });
            feuille.sheet.classList.add('co-feuille');
          },
        },
      }));
    }
    if (action.obligatoire) {
      frag.append(el('button', {
        type: 'button', className: `lv-pill ${rep.aucun ? 'k' : 'w'} ch-aucun`, text: action.libelle_aucun ?? 'Aucune consigne',
        attrs: { 'aria-pressed': String(Boolean(rep.aucun)) },
        on: { click: () => ecrire(rep.aucun ? { ...rep, aucun: false } : { aucun: true, lignes: {} }) },
      }));
    }
    return frag;
  },

  avantCloture(action, contexte) {
    const { def, liv, tour, arret } = contexte;
    const lignes = { ...(reponseBloc(def, liv, action)?.lignes ?? {}) };
    for (const a of action.articles || []) if (a.sans_retour) delete lignes[a.code];
    void appliquerMouvements(tour, arret.placeId, lignes);
  },

  /** Clôture : tableau des consignes avec le solde après la livraison. */
  resumer(action, contexte) {
    const { def, liv, tour, arret } = contexte;
    const act = (def.etapes || []).flatMap((e) => e.actions || []).find((a) => a.bloc === 'compteur_liste');
    if (!act) return null;
    const lignes = lignesSaisies(act, reponseBloc(def, liv, act));
    const avant = soldesDuPoint(tour, arret.placeId);
    const soldes = avant && Object.fromEntries(lignes.map((l) => [l.code, (Number(avant[l.code]) || 0) + l.livre - l.repris]));
    const frag = document.createDocumentFragment();
    frag.append(titreSection(act.titre_resume ?? 'CONSIGNES'), lignes.length
      ? tableauConsignes(lignes, soldes, act)
      : el('div', { className: 'lv-card' }, [el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: act.libelle_aucun ?? 'Aucune consigne' })])]));
    return frag;
  },

  fiche(action, donnees, support) {
    if (support !== 'preuve') return null;
    const lignes = lignesSaisies(action, donnees.reponse);
    return lignes.length ? { genre: 'consignes', lignes, action } : null;
  },
};
