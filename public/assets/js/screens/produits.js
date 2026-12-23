// V1.4 — Écran « Produits » (catalogue, ajout/modification, import Excel/CSV).
import { accord } from '../ui/format.js';
import { clear, el } from '../ui/dom.js';
import { sheetHeader } from '../ui/clarte.js';
import { apiRequest, getCsrfToken } from '../api.js';
import { getUtilisateur } from '../auth.js';
import { barreTitre, estBureau, notifierBureau } from '../liquid-glass.js';
import { show } from '../ui/island.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import {
  enteteFeuille, fermerFeuille, formaterCode, iconeLv, normaliserCode, ouvrirFeuille,
} from '../livraison/ui.js';
import { ouvrirScanner } from '../livraison/scan.js';
import {
  ajouterOuMajLocal, desactiverLocal, listerProduitsActifs, nombreProduitsActifs,
  ouvrirNouveauProduit, synchroniserCatalogue, trouverParCode,
} from '../livraison/produits.js';

const TAILLE_LOT = 100;
const formatFr = new Intl.NumberFormat('fr-FR');

let recherche = '';
let limiteAffichee = TAILLE_LOT;
let dernierImport = null;
let chargeInitialeFaite = false;
let racineCourante = null;

function notifier(message, ton = 'success') {
  if (estBureau()) {
    notifierBureau(message, { ton });
  } else {
    show({ icon: ton === 'danger' ? 'warning' : 'check', title: message, duration: 2800 });
  }
}

function sansAccents(texte) {
  return String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function formaterDateImport(sql) {
  if (!sql) return '';
  const d = new Date(String(sql).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(sql);
  const jour = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(d).replace('.', '');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${jour} ${hh}:${mm}`;
}

function ouvrirFeuilleErreursImport(erreurs) {
  let entree = null;
  const corps = el('div', { className: 'lv-body' }, [
    el('div', { className: 'lv-card' }, erreurs.map((err) => el('div', { className: 'lv-row' }, [
      el('span', { style: { fontSize: '14px' }, text: `Ligne ${err.ligne} : ${err.message}` }),
    ]))),
  ]);
  const pied = el('div', { className: 'lv-foot' }, [
    el('button', {
      type: 'button',
      className: 'lv-pill w',
      text: 'Fermer',
      on: { click: () => fermerFeuille(entree) },
    }),
  ]);
  entree = ouvrirFeuille([
    enteteFeuille('Erreurs d’import', { fermer: () => fermerFeuille(entree) }),
    corps,
    pied,
  ], { label: 'Erreurs d’import', fermable: true });
}

export function ouvrirFeuilleProduit(produit = null) {
  const estNouveau = !produit;
  let entree = null;

  const inputCode = el('input', {
    attrs: {
      type: 'text',
      inputmode: 'numeric',
      maxlength: '32',
      placeholder: 'Ex. 3760123450018',
      'aria-label': 'Code-barres',
      value: produit?.code_barres ?? '',
    },
  });
  const btnScan = el('button', {
    type: 'button',
    className: 'lv-sq',
    attrs: { 'aria-label': 'Scanner un code-barres' },
    on: {
      click: async () => {
        const code = await ouvrirScanner({ verifierCatalogue: false });
        if (code) {
          inputCode.value = code;
          majBtn();
          inputLibelle.focus();
        }
      },
    },
  }, [iconeLv('scanner', { taille: 22, couleur: '#fff', epaisseur: 2 })]);

  const errCode = el('p', {
    style: { margin: '-4px 4px 0', fontSize: '12px', color: '#A4262C', fontWeight: '600', display: 'none' },
  });

  const inputLibelle = el('input', {
    attrs: {
      type: 'text',
      maxlength: '160',
      placeholder: 'Ex. Salade César poulet 250 g',
      'aria-label': 'Libellé',
      value: produit?.libelle ?? '',
    },
  });
  const inputCategorie = el('input', {
    attrs: {
      type: 'text',
      maxlength: '60',
      placeholder: 'Ex. Salades',
      'aria-label': 'Catégorie (facultatif)',
      value: produit?.categorie ?? '',
    },
  });

  const btnAnnuler = el('button', {
    type: 'button',
    className: 'lv-pill w',
    style: { flex: 'none', padding: '0 18px' },
    text: 'Annuler',
    on: { click: () => fermerFeuille(entree) },
  });
  const btnEnregistrer = el('button', {
    type: 'button',
    className: 'lv-pill off',
    text: 'Enregistrer',
  });

  const majBtn = () => {
    const codeOk = /^[0-9A-Za-z-]{6,32}$/.test(normaliserCode(inputCode.value));
    const libOk = inputLibelle.value.trim().length > 0;
    const ok = codeOk && libOk;
    btnEnregistrer.disabled = !ok;
    btnEnregistrer.className = ok ? 'lv-pill k' : 'lv-pill off';
  };
  inputCode.addEventListener('input', () => {
    errCode.style.display = 'none';
    majBtn();
  });
  inputLibelle.addEventListener('input', majBtn);
  majBtn();

  btnEnregistrer.addEventListener('click', async () => {
    const code = normaliserCode(inputCode.value);
    const libelle = inputLibelle.value.trim();
    const categorie = inputCategorie.value.trim() || null;
    if (!code || !libelle) return;
    errCode.style.display = 'none';
    btnEnregistrer.disabled = true;

    try {
      const res = await apiRequest('produits.save', {
        ...(produit?.id ? { id: produit.id } : {}),
        code_barres: code,
        libelle,
        categorie,
      });
      if (res?.produit) await ajouterOuMajLocal(res.produit);
      fermerFeuille(entree);
      notifier(estNouveau ? 'Produit ajouté.' : 'Produit enregistré.');
      if (racineCourante && !racineCourante.hidden) dessiner(racineCourante);
    } catch (err) {
      if (err?.code === 'CODE_EXISTANT' && err?.details?.produit) {
        errCode.textContent = `Ce code-barres existe déjà : ${err.details.produit.libelle}.`;
      } else {
        errCode.textContent = err?.message || 'Enregistrement impossible.';
      }
      errCode.style.display = 'block';
      btnEnregistrer.disabled = false;
    }
  });

  const corpsEnfants = [
    el('p', { className: 'lv-cap', text: 'CODE-BARRES' }),
    el('div', { style: { display: 'flex', gap: '8px' } }, [
      el('div', { className: 'lv-field' }, [inputCode]),
      btnScan,
    ]),
    errCode,
    el('p', { className: 'lv-cap', text: 'LIBELLÉ' }),
    el('div', { className: 'lv-field', style: { flex: 'none' } }, [inputLibelle]),
    el('p', { className: 'lv-cap', text: 'CATÉGORIE (FACULTATIF)' }),
    el('div', { className: 'lv-field', style: { flex: 'none' } }, [inputCategorie]),
  ];

  if (!estNouveau) {
    corpsEnfants.push(el('div', { style: { marginTop: '4px', textAlign: 'center' } }, [
      el('button', {
        type: 'button',
        className: 'lv-link',
        style: { color: '#C2312B' },
        text: 'Désactiver le produit',
        on: {
          click: () => {
            ouvrirAlerte({
              icone: 'trash',
              titre: `Désactiver « ${produit.libelle} » ?`,
              message: 'Il ne sera plus proposé.',
              boutons: [
                { libelle: 'Annuler', role: 'cancel' },
                {
                  libelle: 'Désactiver',
                  role: 'destructive',
                  onClick: async () => {
                    try {
                      await apiRequest('produits.desactiver', { id: produit.id });
                      await desactiverLocal(produit.id);
                      fermerFeuille(entree);
                      notifier('Produit désactivé.');
                      if (racineCourante && !racineCourante.hidden) dessiner(racineCourante);
                    } catch (err) {
                      notifier(err?.message || 'Désactivation impossible.', 'danger');
                    }
                  },
                },
              ],
            });
          },
        },
      }),
    ]));
  }

  entree = ouvrirFeuille([
    enteteFeuille(estNouveau ? 'Nouveau produit' : 'Produit', { fermer: () => fermerFeuille(entree) }),
    el('div', { className: 'lv-body' }, corpsEnfants),
    el('div', { className: 'lv-foot' }, [btnAnnuler, btnEnregistrer]),
  ], { label: estNouveau ? 'Nouveau produit' : 'Produit', fermable: true });

  queueMicrotask(() => (estNouveau ? inputCode : inputLibelle).focus());
}

export async function telechargerModeleCatalogue() {
  try {
    const csrf = getCsrfToken();
    const resp = await fetch('api/?action=produits.modele', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'PrimeLogistics',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      body: '{}',
    });
    if (!resp.ok) throw new Error('Modèle indisponible');
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modele-catalogue.csv';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    notifier('Téléchargement du modèle impossible.', 'danger');
  }
}

function ouvrirFeuilleImportAnalyse(analyse) {
  let entree = null;
  const nbImporter = Number(analyse.nouveaux || 0) + Number(analyse.mis_a_jour || 0);
  const erreurs = Array.isArray(analyse.erreurs) ? analyse.erreurs : [];

  const tags = [
    el('span', { className: 'lv-tag t-g', text: accord(analyse.nouveaux || 0, 'nouveau', 'nouveaux', formatFr.format(analyse.nouveaux || 0)) }),
    el('span', { className: 'lv-tag t-n', text: `${formatFr.format(analyse.mis_a_jour || 0)} mis à jour` }),
  ];
  if (erreurs.length > 0) {
    tags.push(el('span', {
      className: 'lv-tag t-r',
      text: `${erreurs.length} erreur${erreurs.length > 1 ? 's' : ''}`,
    }));
  }

  const corpsEnfants = [
    el('p', { className: 'lv-sub', style: { margin: '0 4px' }, text: String(analyse.fichier || '') }),
    el('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } }, tags),
  ];
  if (erreurs.length > 0) {
    corpsEnfants.push(
      el('p', { className: 'lv-cap', text: 'ERREURS' }),
      el('div', { className: 'lv-card' }, erreurs.map((err) => el('div', { className: 'lv-row' }, [
        el('span', { style: { fontSize: '14px' }, text: `Ligne ${err.ligne} · ${err.message}` }),
      ]))),
    );
  }
  corpsEnfants.push(el('div', { style: { textAlign: 'center', marginTop: '4px' } }, [
    el('button', {
      type: 'button',
      className: 'lv-link',
      text: 'Télécharger le modèle',
      on: { click: () => void telechargerModeleCatalogue() },
    }),
  ]));

  const btnAnnuler = el('button', {
    type: 'button',
    className: 'lv-pill w',
    style: { flex: 'none', padding: '0 18px' },
    text: 'Annuler',
    on: { click: () => fermerFeuille(entree) },
  });
  const btnImporter = el('button', {
    type: 'button',
    className: nbImporter > 0 ? 'lv-pill k' : 'lv-pill off',
    attrs: nbImporter > 0 ? {} : { disabled: 'disabled' },
    text: `Importer ${accord(nbImporter, 'produit', 'produits', formatFr.format(nbImporter))}`,
    on: {
      click: async () => {
        btnImporter.disabled = true;
        try {
          await apiRequest('produits.import.valider', { jeton: analyse.jeton });
          fermerFeuille(entree);
          notifier(`Catalogue importé : ${accord(nbImporter, 'produit', 'produits', formatFr.format(nbImporter))}.`);
          await Promise.all([
            synchroniserCatalogue({ complet: true }),
            apiRequest('produits.dernier_import', {}).then((r) => { dernierImport = r?.import ?? null; }).catch(() => {}),
          ]);
          if (racineCourante && !racineCourante.hidden) dessiner(racineCourante);
        } catch (err) {
          btnImporter.disabled = false;
          notifier(err?.message || 'Import impossible.', 'danger');
        }
      },
    },
  });

  entree = ouvrirFeuille([
    enteteFeuille('Import du catalogue', { fermer: () => fermerFeuille(entree) }),
    el('div', { className: 'lv-body' }, corpsEnfants),
    el('div', { className: 'lv-foot' }, [btnAnnuler, btnImporter]),
  ], { label: 'Import du catalogue', fermable: true });
}

export function lancerImportFichier() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.xlsx,.csv';
  input.onchange = async () => {
    const fichier = input.files?.[0];
    if (!fichier) return;
    const form = new FormData();
    form.append('fichier', fichier);
    const csrf = getCsrfToken();
    try {
      const resp = await fetch('api/?action=produits.import.analyser', {
        method: 'POST',
        headers: {
          'X-Requested-With': 'PrimeLogistics',
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        },
        body: form,
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.ok) {
        notifier(json?.error?.message || 'Analyse du fichier impossible.', 'danger');
        return;
      }
      ouvrirFeuilleImportAnalyse(json.data);
    } catch {
      notifier('Analyse du fichier impossible.', 'danger');
    }
  };
  input.click();
}

function filtrerProduits(tous) {
  const q = recherche.trim();
  if (!q) return tous;
  const chiffres = normaliserCode(q);
  if (/^\d{4,}$/.test(chiffres)) {
    return tous.filter((p) => normaliserCode(p.code_barres).includes(chiffres));
  }
  const mots = sansAccents(q).split(/\s+/).filter(Boolean);
  return tous.filter((p) => {
    const hay = sansAccents(`${p.libelle} ${p.code_barres} ${p.categorie || ''}`);
    return mots.every((m) => hay.includes(m));
  });
}

function dessiner(root) {
  clear(root);

  const totalActifs = nombreProduitsActifs();
  // Panneau « Clarté » (préparateur, ou admin/dispatcher sur l'interface mobile) ; la barre .tb
  // n'est stylée que dans la fenêtre bureau (body.role-bureau).
  const estPreparateur = getUtilisateur()?.role === 'preparateur'
    || !document.body.classList.contains('role-bureau');
  const badgeTotal = el('span', { className: 'lv-tag t-n', text: formatFr.format(totalActifs) });

  let tb;
  if (estPreparateur) {
    // Préparateur : en-tête « Clarté » (les styles .tb / .tb-title n'existent que pour le bureau).
    tb = sheetHeader({
      title: 'Produits',
      subtitle: `${formatFr.format(totalActifs)} produit${totalActifs > 1 ? 's' : ''} actif${totalActifs > 1 ? 's' : ''}`,
    });
  } else {
    tb = barreTitre({ titre: 'Produits', droite: badgeTotal });
    const titreNode = tb.querySelector('.tb-title');
    if (titreNode && badgeTotal.parentElement === tb) {
      tb.style.justifyContent = 'flex-start';
      tb.style.gap = '8px';
      titreNode.style.flex = 'none';
    }
  }

  const inputRech = el('input', {
    attrs: {
      id: 'lg-produits-search',
      type: 'search',
      placeholder: 'Libellé ou code-barres',
      'aria-label': 'Rechercher un produit',
      value: recherche,
    },
  });

  const btnScan = el('button', {
    type: 'button',
    className: 'lv-sq',
    attrs: { 'aria-label': 'Scanner un code-barres' },
    on: {
      click: async () => {
        const code = await ouvrirScanner();
        if (!code) return;
        const existant = trouverParCode(code);
        if (existant) {
          recherche = code;
          limiteAffichee = TAILLE_LOT;
          dessiner(root);
        } else {
          const cree = await ouvrirNouveauProduit(code);
          if (cree) dessiner(root);
        }
      },
    },
  }, [iconeLv('scanner', { taille: 22, couleur: '#fff', epaisseur: 2 })]);

  const corps = el('div', { className: 'win-body lv-body' }, [
    el('div', { style: { display: 'flex', gap: '8px' } }, [
      el('button', {
        type: 'button',
        className: 'lv-pill w',
        on: { click: lancerImportFichier },
      }, [
        iconeLv('excel', { taille: 16, couleur: '#1E8E3E', epaisseur: 2.2 }),
        document.createTextNode('Importer Excel'),
      ]),
      el('button', {
        type: 'button',
        className: 'lv-pill k',
        on: { click: () => ouvrirFeuilleProduit(null) },
      }, [
        iconeLv('plus', { taille: 14, couleur: '#fff', epaisseur: 2.6 }),
        document.createTextNode('Ajouter'),
      ]),
    ]),
    el('div', { style: { display: 'flex', gap: '8px' } }, [
      el('div', { className: 'lv-field' }, [
        iconeLv('loupe', { taille: 16, couleur: '#6C6C70', epaisseur: 2.2 }),
        inputRech,
      ]),
      btnScan,
    ]),
  ]);

  if (dernierImport) {
    const errs = Array.isArray(dernierImport.erreurs) ? dernierImport.erreurs : [];
    const tags = [
      el('span', { className: 'lv-tag t-g', text: accord(dernierImport.nouveaux || 0, 'nouveau', 'nouveaux', formatFr.format(dernierImport.nouveaux || 0)) }),
      el('span', { className: 'lv-tag t-n', text: `${formatFr.format(dernierImport.mis_a_jour || 0)} mis à jour` }),
    ];
    if (errs.length > 0) {
      tags.push(el('button', {
        type: 'button',
        className: 'lv-tag t-r',
        style: { border: '0', cursor: 'pointer' },
        text: `${errs.length} erreur${errs.length > 1 ? 's' : ''} ›`,
        on: { click: () => ouvrirFeuilleErreursImport(errs) },
      }));
    }
    corps.append(el('div', {
      className: 'lv-card',
      style: { padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' },
    }, [
      el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, [
        el('div', { className: 'lv-ttl lv-grow', text: `Dernier import · ${formaterDateImport(dernierImport.importe_le)}` }),
        el('span', { className: 'lv-sub', style: { fontSize: '12px' }, text: String(dernierImport.fichier || '') }),
      ]),
      el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, tags),
    ]));
  }

  corps.append(el('div', { className: 'lv-cap' }, [
    el('span', { text: 'TOUS LES PRODUITS' }),
    el('span', { text: 'A → Z' }),
  ]));

  const zoneListe = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });
  const majListe = () => {
    clear(zoneListe);
    const filtres = filtrerProduits(listerProduitsActifs());
    if (filtres.length === 0) {
      zoneListe.append(el('div', { className: 'lv-card' }, [
        el('div', { className: 'lv-row', style: { justifyContent: 'center' } }, [
          el('span', {
            className: 'lv-sub',
            style: { textAlign: 'center' },
            text: totalActifs === 0
              ? 'Aucun produit. Importez votre catalogue ou ajoutez un produit.'
              : 'Aucun produit trouvé.',
          }),
        ]),
      ]));
      return;
    }

    const tranche = filtres.slice(0, limiteAffichee);
    const carte = el('div', { className: 'lv-card', style: { overflow: 'hidden' } });
    for (const prod of tranche) {
      const tag = prod.cree_par_scan
        ? el('span', { className: 'lv-tag t-o', text: 'Nouveau · scan' })
        : (prod.categorie ? el('span', { className: 'lv-tag t-n', text: prod.categorie }) : null);
      carte.append(el('button', {
        type: 'button',
        className: 'lv-row',
        style: { width: '100%', border: '0', background: 'transparent', textAlign: 'left', cursor: 'pointer' },
        on: { click: () => ouvrirFeuilleProduit(prod) },
      }, [
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'lv-ttl', style: { fontWeight: '500' }, text: prod.libelle }),
          el('div', { className: 'lv-mono', text: formaterCode(prod.code_barres) }),
        ]),
        tag,
      ]));
    }
    zoneListe.append(carte);

    if (filtres.length > tranche.length) {
      zoneListe.append(el('div', { style: { textAlign: 'center', padding: '4px 0' } }, [
        el('button', {
          type: 'button',
          className: 'lv-link',
          text: 'Afficher 100 de plus',
          on: {
            click: () => {
              limiteAffichee += TAILLE_LOT;
              majListe();
            },
          },
        }),
      ]));
    }
  };

  inputRech.addEventListener('input', () => {
    recherche = inputRech.value;
    limiteAffichee = TAILLE_LOT;
    majListe();
  });

  majListe();
  corps.append(zoneListe);
  if (estPreparateur) {
    root.append(el('section', { className: 'sheet pl-sheet', attrs: { 'aria-label': 'Produits' } }, [tb, corps]));
  } else {
    root.append(tb, corps);
  }
}

export function renderProduits(root) {
  racineCourante = root;
  dessiner(root);

  if (!chargeInitialeFaite) {
    chargeInitialeFaite = true;
    void Promise.all([
      synchroniserCatalogue({ complet: true }),
      apiRequest('produits.dernier_import', {}).then((r) => { dernierImport = r?.import ?? null; }).catch(() => {}),
    ]).then(() => {
      if (racineCourante && !racineCourante.hidden) dessiner(racineCourante);
    });
  }
}
