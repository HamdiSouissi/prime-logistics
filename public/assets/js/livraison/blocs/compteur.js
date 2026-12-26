// V1.7.0.6 — Bloc « compteur » : 1 à 12 lignes, 1 ou 2 colonnes nommées, max 1 à 999.
// Compteur libre : ne touche ni aux consignes ni aux soldes.

import { el } from '../../ui/dom.js';
import { iconeLv } from '../ui.js';
import { titreSection } from './commun.js';

function normaliserLignes(action, reponse) {
  const nbCols = Array.isArray(action.colonnes) ? Math.max(1, Math.min(2, action.colonnes.length)) : 1;
  const max = Math.max(1, Math.min(999, Number(action.max) || 99));
  const out = {};
  const brutes = reponse?.lignes && typeof reponse.lignes === 'object' ? reponse.lignes : {};
  for (const l of action.lignes || []) {
    const val = brutes[l.code];
    const arr = [];
    for (let i = 0; i < nbCols; i++) {
      const brut = Array.isArray(val) ? val[i] : (i === 0 ? val : 0);
      const n = Number.isFinite(Number(brut)) ? Math.max(0, Math.min(max, Math.trunc(Number(brut)))) : 0;
      arr.push(n);
    }
    out[l.code] = arr;
  }
  return out;
}

function aUneValeur(action, reponse) {
  const lignes = normaliserLignes(action, reponse);
  return Object.values(lignes).some((vals) => vals.some((v) => v > 0));
}

function stepper(libelle, valeur, max, onChange) {
  const valEl = el('b', { className: 'pe-step-val', text: String(valeur) });
  const btnMoins = el('button', {
    type: 'button',
    className: 'pe-step-btn',
    attrs: { 'aria-label': `Retirer : ${libelle}` },
    on: { click: () => onChange(Math.max(0, valeur - 1)) },
  }, [iconeLv('moins', { taille: 17, epaisseur: 2.6 })]);
  const btnPlus = el('button', {
    type: 'button',
    className: 'pe-step-btn',
    attrs: { 'aria-label': `Ajouter : ${libelle}` },
    on: { click: () => onChange(Math.min(max, valeur + 1)) },
  }, [iconeLv('plus', { taille: 17, epaisseur: 2.6 })]);
  btnMoins.disabled = valeur <= 0;
  btnPlus.disabled = valeur >= max;
  return el('span', { className: 'pe-stepper' }, [btnMoins, valEl, btnPlus]);
}

export default {
  type: 'compteur',

  satisfait(action, reponse) {
    if (reponse?.aucun === true) return true;
    return aUneValeur(action, reponse);
  },

  rendre(action, contexte) {
    const { etape, liv, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, redessiner, majBoutonsPied } = contexte;
    const repEtape = reponseEtape(etape.code);
    const courant = repEtape[action.code] ?? {};
    const colonnes = Array.isArray(action.colonnes) && action.colonnes.length ? action.colonnes.slice(0, 2) : ['Quantité'];
    const max = Math.max(1, Math.min(999, Number(action.max) || 99));
    const lignes = normaliserLignes(action, courant);
    const aucun = courant.aucun === true && !aUneValeur(action, courant);

    const ecrire = (nouvellesLignes, nouvAucun = false) => {
      repEtape[action.code] = { lignes: nouvellesLignes, ...(nouvAucun ? { aucun: true } : {}) };
      invaliderSiModifiee(etape.code);
      void sauverLivraisonLocale(liv);
      redessiner();
      majBoutonsPied();
    };

    const frag = document.createDocumentFragment();
    frag.append(titreSection(
      (action.libelle || 'Compteur').toLocaleUpperCase('fr-FR'),
      action.obligatoire ? 'Obligatoire' : '',
    ));

    const rangees = [];
    if (colonnes.length === 2) {
      rangees.push(el('div', { className: 'lv-row pe-compteur-entete' }, [
        el('span', { className: 'lv-grow lv-sub', text: '' }),
        el('span', { className: 'pe-compteur-col lv-sub', text: colonnes[0] }),
        el('span', { className: 'pe-compteur-col lv-sub', text: colonnes[1] }),
      ]));
    }

    for (const ligne of action.lignes || []) {
      const vals = lignes[ligne.code] ?? [0];
      const controles = colonnes.map((col, idx) => stepper(
        colonnes.length > 1 ? `${ligne.libelle} · ${col}` : ligne.libelle,
        vals[idx] ?? 0,
        max,
        (nv) => {
          const copie = { ...lignes, [ligne.code]: vals.map((x, j) => (j === idx ? nv : x)) };
          ecrire(copie, false);
        },
      ));
      rangees.push(el('div', { className: 'lv-row pe-compteur-ligne' }, [
        el('span', { className: 'lv-grow pe-compteur-nom', text: ligne.libelle }),
        ...controles,
      ]));
    }

    if (action.obligatoire) {
      rangees.push(el('div', { className: 'lv-row pe-compteur-aucun' }, [
        el('button', {
          type: 'button',
          className: `lv-chip co-chip${aucun ? ' sel' : ''}`,
          text: 'Aucun',
          attrs: { 'aria-pressed': String(aucun) },
          on: {
            click: () => {
              if (aucun) {
                ecrire(lignes, false);
              } else {
                const zeros = Object.fromEntries((action.lignes || []).map((l) => [l.code, colonnes.map(() => 0)]));
                ecrire(zeros, true);
              }
            },
          },
        }),
      ]));
    }

    frag.append(el('div', { className: 'lv-card co-carte' }, rangees));
    return frag;
  },

  fiche(action, donnees, support) {
    if (support !== 'preuve') return null;
    const rep = donnees.reponse;
    if (!rep) return null;
    if (rep.aucun === true && !aUneValeur(action, rep)) {
      return { genre: 'compteur', libelle: action.libelle, aucun: true, lignes: [] };
    }
    const lignes = normaliserLignes(action, rep);
    const colonnes = Array.isArray(action.colonnes) && action.colonnes.length ? action.colonnes.slice(0, 2) : ['Quantité'];
    const details = [];
    for (const l of action.lignes || []) {
      const vals = lignes[l.code] ?? [];
      if (vals.some((v) => v > 0)) {
        details.push({ libelle: l.libelle, valeurs: vals, colonnes });
      }
    }
    if (!details.length) return null;
    return { genre: 'compteur', libelle: action.libelle, aucun: false, lignes: details };
  },
};
