// V1.4 — Catalogue local des produits et feuille « Nouveau produit ».
import { apiRequest } from '../api.js';
import { estEnLigne, surConnectivite } from '../connectivite.js';
import { el } from '../ui/dom.js';
import { enteteFeuille, fermerFeuille, formaterCode, normaliserCode, ouvrirFeuille } from './ui.js';

let catalogueMap = new Map(); // id -> produit
let serveurLe = null;
let synchroInitialisee = false;
let synchroEnCours = null;
let timerSynchro = 0;

// Rappel optionnel branché au Lot 9 par stockage.js pour persistance IndexedDB + file hors ligne.
let pontStockage = null;

export function brancherStockageProduits(pont) {
  pontStockage = pont;
}

function sansAccents(texte) {
  return String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function nombreProduitsActifs() {
  let n = 0;
  for (const p of catalogueMap.values()) {
    if (p.actif !== false) n += 1;
  }
  return n;
}

export function listerProduitsActifs() {
  const liste = [];
  for (const p of catalogueMap.values()) {
    if (p.actif !== false) liste.push(p);
  }
  liste.sort((a, b) => {
    const scanA = a.cree_par_scan ? 0 : 1;
    const scanB = b.cree_par_scan ? 0 : 1;
    if (scanA !== scanB) return scanA - scanB;
    return String(a.libelle || '').localeCompare(String(b.libelle || ''), 'fr', { sensitivity: 'base' });
  });
  return liste;
}

export function trouverParCode(code) {
  const norm = normaliserCode(code);
  if (!norm) return null;
  for (const p of catalogueMap.values()) {
    if (p.actif !== false && normaliserCode(p.code_barres) === norm) {
      return p;
    }
  }
  return null;
}

export function rechercherProduits(texte, max = 6) {
  const brut = String(texte || '').trim();
  if (!brut) return [];
  const actifs = listerProduitsActifs();

  const sansEspaces = brut.replace(/\s+/g, '');
  if (/^\d{4,}$/.test(sansEspaces)) {
    return actifs
      .filter((p) => normaliserCode(p.code_barres).includes(sansEspaces))
      .slice(0, max);
  }

  const mots = sansAccents(brut).split(/\s+/).filter(Boolean);
  if (mots.length === 0) return [];
  const debut = sansAccents(brut);
  const correspondants = actifs.filter((p) => {
    const lib = sansAccents(p.libelle);
    return mots.every((m) => lib.includes(m));
  });
  correspondants.sort((a, b) => {
    const la = sansAccents(a.libelle);
    const lb = sansAccents(b.libelle);
    const da = la.startsWith(debut) ? 0 : 1;
    const db = lb.startsWith(debut) ? 0 : 1;
    if (da !== db) return da - db;
    return la.localeCompare(lb, 'fr');
  });
  return correspondants.slice(0, max);
}

export async function ajouterOuMajLocal(produit) {
  if (!produit?.id) return;
  catalogueMap.set(String(produit.id), { ...produit });
  if (pontStockage?.sauvegarderProduits) {
    await pontStockage.sauvegarderProduits([produit], serveurLe);
  }
  window.dispatchEvent(new CustomEvent('pl:catalogue-maj'));
}

export async function desactiverLocal(id) {
  const ex = catalogueMap.get(String(id));
  if (!ex) return;
  const maj = { ...ex, actif: false };
  catalogueMap.set(String(id), maj);
  if (pontStockage?.sauvegarderProduits) {
    await pontStockage.sauvegarderProduits([maj], serveurLe);
  }
  window.dispatchEvent(new CustomEvent('pl:catalogue-maj'));
}

export async function chargerCatalogueLocal() {
  if (!pontStockage?.chargerProduits) return;
  try {
    const { produits, dernierServeurLe } = await pontStockage.chargerProduits();
    if (Array.isArray(produits)) {
      for (const p of produits) {
        if (p?.id) catalogueMap.set(String(p.id), p);
      }
    }
    if (dernierServeurLe) serveurLe = dernierServeurLe;
  } catch {
    // repli mémoire
  }
}

export async function synchroniserCatalogue({ complet = false } = {}) {
  if (synchroEnCours) return synchroEnCours;
  synchroEnCours = (async () => {
    if (catalogueMap.size === 0) {
      await chargerCatalogueLocal();
    }
    if (!estEnLigne()) return listerProduitsActifs();
    try {
      const payload = !complet && serveurLe ? { depuis: serveurLe } : {};
      const res = await apiRequest('produits.catalogue', payload);
      const liste = Array.isArray(res?.produits) ? res.produits : [];
      if (complet) catalogueMap.clear();
      for (const p of liste) {
        if (p?.id) catalogueMap.set(String(p.id), p);
      }
      if (res?.serveur_le) serveurLe = res.serveur_le;
      if (pontStockage?.sauvegarderProduits) {
        await pontStockage.sauvegarderProduits(liste, serveurLe, { remplacer: complet });
      }
      window.dispatchEvent(new CustomEvent('pl:catalogue-maj'));
    } catch {
      // Hors ligne ou erreur passagère : on garde le cache local.
    }
    return listerProduitsActifs();
  })().finally(() => {
    synchroEnCours = null;
  });
  return synchroEnCours;
}

export function demarrerSynchroCatalogue() {
  if (synchroInitialisee) return;
  synchroInitialisee = true;
  void synchroniserCatalogue();
  surConnectivite((enLigne) => {
    if (enLigne) void synchroniserCatalogue();
  });
  timerSynchro = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void synchroniserCatalogue();
    }
  }, 30 * 60 * 1000);
}

export function arreterSynchroCatalogue() {
  if (timerSynchro) {
    window.clearInterval(timerSynchro);
    timerSynchro = 0;
  }
  synchroInitialisee = false;
  catalogueMap.clear();
  serveurLe = null;
}

/**
 * Ouvre la feuille « Nouveau produit » (§5.3) lorsqu'un code scanné est inconnu.
 * @returns {Promise<object|null>}
 */
export function ouvrirNouveauProduit(code) {
  const codePropre = normaliserCode(code);
  return new Promise((resolve) => {
    let resolu = false;
    let entree = null;
    const finir = (produit) => {
      if (resolu) return;
      resolu = true;
      resolve(produit);
    };

    const inputLibelle = el('input', {
      attrs: {
        type: 'text',
        maxlength: '160',
        placeholder: 'Ex. Salade César poulet 250 g',
        'aria-label': 'Libellé',
      },
    });
    const inputCategorie = el('input', {
      attrs: {
        type: 'text',
        maxlength: '60',
        placeholder: 'Ex. Salades',
        'aria-label': 'Catégorie (facultatif)',
      },
    });
    const errNode = el('p', {
      style: { margin: '0 4px', fontSize: '12px', color: '#A4262C', fontWeight: '600', display: 'none' },
    });

    const btnAnnuler = el('button', {
      type: 'button',
      className: 'lv-pill w',
      style: { flex: 'none', padding: '0 18px' },
      text: 'Annuler',
      on: {
        click: () => {
          fermerFeuille(entree);
          finir(null);
        },
      },
    });

    const btnValider = el('button', {
      type: 'button',
      className: 'lv-pill off',
      attrs: { disabled: 'disabled' },
      text: 'Enregistrer le produit',
    });

    const majBtn = () => {
      const ok = inputLibelle.value.trim().length > 0;
      btnValider.disabled = !ok;
      btnValider.className = ok ? 'lv-pill k' : 'lv-pill off';
    };
    inputLibelle.addEventListener('input', majBtn);

    const enregistrer = async () => {
      const libelle = inputLibelle.value.trim();
      if (!libelle) return;
      const categorie = inputCategorie.value.trim() || null;
      errNode.style.display = 'none';
      btnValider.disabled = true;

      const localId = globalThis.crypto?.randomUUID?.() ?? `p-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
      const payload = {
        id: localId,
        code_barres: codePropre,
        libelle,
        categorie,
      };

      if (estEnLigne()) {
        try {
          const res = await apiRequest('produits.save', payload);
          const cree = res?.produit ?? { ...payload, actif: true, cree_par_scan: true };
          await ajouterOuMajLocal(cree);
          fermerFeuille(entree);
          finir(cree);
          return;
        } catch (err) {
          if (err?.code === 'CODE_EXISTANT' && err?.details?.produit) {
            await ajouterOuMajLocal(err.details.produit);
            fermerFeuille(entree);
            finir(err.details.produit);
            return;
          }
          if (err?.status >= 400 && err?.status < 500) {
            errNode.textContent = err.message || 'Enregistrement impossible.';
            errNode.style.display = 'block';
            btnValider.disabled = false;
            return;
          }
          // Erreur réseau → bascule hors ligne
        }
      }

      const produitLocal = {
        ...payload,
        actif: true,
        cree_par_scan: true,
        maj_le: new Date().toISOString(),
      };
      await ajouterOuMajLocal(produitLocal);
      if (pontStockage?.enfilerOperation) {
        await pontStockage.enfilerOperation('produits.save', payload);
      }
      fermerFeuille(entree);
      finir(produitLocal);
    };

    btnValider.addEventListener('click', () => void enregistrer());
    inputLibelle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !btnValider.disabled) {
        e.preventDefault();
        void enregistrer();
      }
    });

    const entete = enteteFeuille('Nouveau produit', {
      fermer: () => {
        fermerFeuille(entree);
        finir(null);
      },
    });
    const corps = el('div', { className: 'lv-body' }, [
      el('p', { className: 'lv-sub', style: { margin: '0 4px' }, text: 'Ce code-barres n’est pas encore dans le catalogue.' }),
      el('p', { className: 'lv-cap', text: 'CODE-BARRES' }),
      el('div', { className: 'lv-card' }, [
        el('div', { className: 'lv-row' }, [
          el('span', { className: 'lv-mono', style: { fontSize: '15px' }, text: formaterCode(codePropre) }),
        ]),
      ]),
      el('p', { className: 'lv-cap', text: 'LIBELLÉ' }),
      el('div', { className: 'lv-field', style: { flex: 'none' } }, [inputLibelle]),
      el('p', { className: 'lv-cap', text: 'CATÉGORIE (FACULTATIF)' }),
      el('div', { className: 'lv-field', style: { flex: 'none' } }, [inputCategorie]),
      errNode,
    ]);
    const pied = el('div', { className: 'lv-foot' }, [btnAnnuler, btnValider]);

    entree = ouvrirFeuille([entete, corps, pied], {
      label: 'Nouveau produit',
      fermable: true,
      surFermer: () => finir(null),
    });
    queueMicrotask(() => inputLibelle.focus());
  });
}
