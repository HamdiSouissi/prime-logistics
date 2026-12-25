// V1.7.0.6 — Bibliothèque des 11 blocs et fenêtres de dialogue de l'éditeur (S1, S3, S4, S5, S6, S7, S8, Motifs).
import { el } from '../ui/dom.js';
import { enteteFeuille, fermerFeuille, iconeLv, ouvrirFeuille } from '../livraison/ui.js';
import { BLOCS_UNIQUES, LETTRES, comparerContenus } from '../livraison/deroule-verifier.js';

export const CATALOGUE_BLOCS = [
  {
    groupe: 'DEMANDER AU CHAUFFEUR',
    items: [
      { type: 'photo', nom: 'Photo', sous: 'Une ou plusieurs photos', icone: 'camera', defaut: () => ({ libelle: 'Photo', obligatoire: true, reglages: { nombre: 1 } }) },
      { type: 'case', nom: 'Case à cocher', sous: 'À confirmer d’un geste', icone: 'coche', defaut: () => ({ libelle: 'Vérification effectuée', obligatoire: true, reglages: {} }) },
      { type: 'choix', nom: 'Choix', sous: 'Une réponse parmi plusieurs', icone: 'liste', defaut: () => ({ libelle: 'Question', obligatoire: true, reglages: { options: [{ id: 'o1', label: 'Oui' }, { id: 'o2', label: 'Non' }] } }) },
      { type: 'texte', nom: 'Texte', sous: 'Une précision écrite', icone: 'stylo', defaut: () => ({ libelle: 'Précision', obligatoire: false, reglages: { exemple: '' } }) },
      { type: 'mesure', nom: 'Température', sous: 'Avec un seuil et une photo', icone: 'thermo', defaut: () => ({ libelle: 'Température', obligatoire: true, reglages: { seuil_max: 4, photo_obligatoire: false } }) },
      { type: 'compteur', nom: 'Compteur', sous: 'Une ou deux colonnes', icone: 'plus', defaut: () => ({ libelle: 'Compteur', obligatoire: false, reglages: { lignes: [{ id: 'l1', label: 'Article' }], colonnes: ['Quantité'], max: 99 } }) },
    ],
  },
  {
    groupe: 'MARCHANDISE',
    items: [
      { type: 'liste_bl_modifiable', nom: 'Bon de livraison', sous: 'Quantités et motifs d’écart', icone: 'excel', defaut: () => ({ libelle: 'Bon de livraison', obligatoire: true, reglages: {} }) },
      { type: 'scan_unites', nom: 'Scan d’unités', sous: 'Colis, bacs ou palettes', icone: 'scanner', defaut: () => ({ libelle: 'Scan des unités', obligatoire: true, reglages: {} }) },
      { type: 'reserves', nom: 'Réserve', sous: 'Type, description, photo', icone: 'alerte', defaut: () => ({ libelle: 'Réserves', obligatoire: false, reglages: { types: ['Manquant', 'Endommagé', 'Autre'], photo_obligatoire: false, description_precise: false } }) },
    ],
  },
  {
    groupe: 'FIN DE LIVRAISON',
    items: [
      { type: 'resume', nom: 'Résumé', sous: 'Récapitulatif avant clôture', icone: 'liste', defaut: () => ({ libelle: 'Résumé', obligatoire: false, reglages: {} }) },
      { type: 'signature', nom: 'Signature', sous: 'Nom et signature du destinataire', icone: 'stylo', defaut: () => ({ libelle: 'Signature', obligatoire: true, reglages: { libelle_nom: 'Nom du client' } }) },
    ],
  },
];

export const META_BLOC = new Map(CATALOGUE_BLOCS.flatMap((g) => g.items.map((it) => [it.type, it])));

export const MODELES_S1 = [
  { code: 'produits_frais', nom: 'Produits frais', sous: 'Périmés, mise en rayon, signature', icone: 'colis', nonRepris: 'Relevé des périmés, chargement' },
  { code: 'colis', nom: 'Colis', sous: 'Scan, mode de remise, fin', icone: 'colis', nonRepris: 'Chargement' },
  { code: 'chr', nom: 'Restauration', sous: 'Températures, dépose, consignes', icone: 'thermo', nonRepris: 'Solde des consignes, chargement' },
  { code: 'pharmacie', nom: 'Pharmacie', sous: 'Contrôle, bacs, remise', icone: 'plus', nonRepris: 'Zones de température, bacs surveillés, reprises, chargement' },
  { code: 'palettes', nom: 'Palettes', sous: 'À quai, palettes, supports, fin', icone: 'entrepot', nonRepris: 'Attente à quai, solde des supports, chargement' },
  { code: 'collecte', nom: 'Collecte', sous: 'Enlèvement, état, remise', icone: 'fleche-haut', nonRepris: 'Demandes, scan d’enlèvement, bordereau, déchargement' },
  { code: 'depose', nom: 'Dépose simple', sous: 'Photo, bon de livraison, signature', icone: 'excel', nonRepris: '' },
  { code: 'zero', nom: 'Partir de zéro', sous: 'Une ouverture et une fin', icone: 'plus', nonRepris: '' },
];

export function resumeBloc(bloc, etapes) {
  const reg = bloc.reglages ?? {};
  if (bloc.si?.bloc_id) {
    const labels = libellesCondition(bloc.si, etapes);
    if (labels.length) return `Affiché si la réponse est « ${labels.join(' » ou « ')} »`;
  }
  switch (bloc.type) {
    case 'photo': return `Photo · ${Number(reg.nombre) || 1}`;
    case 'case': return 'Case à cocher';
    case 'choix': return `Choix · ${(reg.options || []).map((o) => o.label).filter(Boolean).join(', ') || 'à compléter'}`;
    case 'texte': return reg.exemple ? `Texte · ex. ${reg.exemple}` : 'Texte libre';
    case 'mesure': return `Température · max ${reg.seuil_max ?? 4} °C${reg.photo_obligatoire ? ' · photo obligatoire' : ''}`;
    case 'compteur': {
      const n = (reg.lignes || []).length;
      return `Compteur · ${n} ligne${n > 1 ? 's' : ''}, de 0 à ${reg.max ?? 99}`;
    }
    case 'liste_bl_modifiable': return 'Bon de livraison modifiable';
    case 'scan_unites': return 'Scan des unités à la remise';
    case 'reserves': {
      const n = (reg.types || []).length;
      return `Réserves · ${n} type${n > 1 ? 's' : ''}`;
    }
    case 'resume': return 'Récapitulatif automatique · fixe';
    case 'signature': return `Nom (« ${reg.libelle_nom || 'Nom du client'} ») et signature`;
    default: return bloc.type;
  }
}

export function libellesCondition(si, etapes) {
  if (!si?.bloc_id || !Array.isArray(si.valeurs)) return [];
  for (const e of etapes || []) {
    for (const b of e.blocs || []) {
      if (b.id === si.bloc_id) {
        return si.valeurs.map((v) => (b.reglages?.options || []).find((o) => o.id === v)?.label).filter(Boolean);
      }
    }
  }
  return [];
}

function interrupteur(actif, libelle, onToggle) {
  const btn = el('button', {
    type: 'button',
    className: 'lv-row',
    attrs: { role: 'switch', 'aria-checked': String(Boolean(actif)) },
    on: {
      click: () => {
        const nv = btn.getAttribute('aria-checked') !== 'true';
        btn.setAttribute('aria-checked', String(nv));
        sw.dataset.on = String(nv);
        onToggle(nv);
      },
    },
  }, [
    el('span', { className: 'lv-grow pa-fort', text: libelle }),
    el('span', { className: 'pe-switch', attrs: { 'data-on': String(Boolean(actif)) } }, [el('i')]),
  ]);
  const sw = btn.querySelector('.pe-switch');
  return btn;
}

/** S1 : Partir d'un modèle ou de zéro. */
export function ouvrirChoixModele({ surChoisir, surAnnuler }) {
  let choisi = 'depose';
  let modale = null;
  let confirme = false;
  let annule = false;
  const notifierAnnulation = () => {
    if (confirme || annule) return;
    annule = true;
    surAnnuler?.();
  };
  const noteEl = el('div', { className: 'pe-modele-note' });
  const btnOk = el('button', {
    type: 'button',
    className: 'lv-pill k',
    text: 'Partir de Dépose simple',
    on: {
      click: () => {
        const m = choisi;
        confirme = true;
        fermerFeuille(modale);
        surChoisir(m);
      },
    },
  });
  const grille = el('div', { className: 'pe-grille-modeles', attrs: { role: 'radiogroup', 'aria-label': 'Modèle de départ' } });

  const dessiner = () => {
    const sel = MODELES_S1.find((m) => m.code === choisi) ?? MODELES_S1[0];
    btnOk.textContent = sel.code === 'zero' ? 'Partir de zéro' : `Partir de ${sel.nom}`;
    noteEl.textContent = sel.nonRepris
      ? `Non repris depuis ${sel.nom} : ${sel.nonRepris}.`
      : (sel.code === 'zero'
        ? 'Démarre avec une étape d’arrivée (photo) et une étape de fin (résumé et signature).'
        : 'Tout est repris depuis Dépose simple.');
    grille.replaceChildren(...MODELES_S1.map((m) => {
      const actif = m.code === choisi;
      return el('button', {
        type: 'button',
        className: `pe-modele-carte${m.code === 'zero' ? ' pe-modele-carte--zero' : ''}`,
        attrs: { role: 'radio', 'aria-checked': String(actif) },
        on: { click: () => { choisi = m.code; dessiner(); } },
      }, [
        el('span', { className: 'pe-modele-tete' }, [
          m.code === 'zero'
            ? iconeLv('plus', { taille: 22 })
            : el('span', { className: 'pe-modele-ico' }, [iconeLv(m.icone, { taille: 20, couleur: '#fff' })]),
          actif ? el('span', { className: 'lv-tag t-k', text: 'Choisi' }) : null,
        ]),
        el('span', {}, [
          el('b', { text: m.nom }),
          el('br'),
          el('span', { className: 'lv-sub', text: m.sous }),
        ]),
      ]);
    }));
  };
  dessiner();

  modale = ouvrirFeuille([
    enteteFeuille('Créer mon déroulé', { fermer: () => fermerFeuille(modale) }),
    el('div', { className: 'lv-body' }, [
      el('div', { text: 'Partez de l’activité la plus proche de la vôtre. Vous pourrez tout changer ensuite.' }),
      grille,
      noteEl,
    ]),
    el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Annuler', on: { click: () => fermerFeuille(modale) } }),
      btnOk,
    ]),
  ], { label: 'Créer mon déroulé', fermable: true, surFermer: notifierAnnulation });
  modale.sheet.classList.add('pe-dialog');
  modale.sheet.style.maxWidth = '960px';
  modale.sheet.style.width = 'min(960px, calc(100vw - 32px))';
}

/** S3 : Bibliothèque de blocs. */
export function ouvrirBibliotheque({ etapeNom, estDerniere, typesExistants, surChoisir }) {
  let modale = null;
  const corps = el('div', { className: 'lv-body' });
  for (const grp of CATALOGUE_BLOCS) {
    corps.append(el('div', { className: 'lv-cap' }, [el('span', { text: grp.groupe })]));
    corps.append(el('div', { className: 'pe-grille-bib' }, grp.items.map((it) => {
      let raison = null;
      if ((it.type === 'resume' || it.type === 'signature') && !estDerniere) {
        raison = 'Seulement dans la dernière étape';
      } else if (BLOCS_UNIQUES.has(it.type) && typesExistants.has(it.type)) {
        raison = 'Déjà présent dans ce déroulé';
      }
      const btn = el('button', {
        type: 'button',
        className: 'pe-bib-carte',
        on: {
          click: () => {
            if (raison) return;
            fermerFeuille(modale);
            surChoisir(it.type);
          },
        },
      }, [
        el('span', { className: 'pe-modele-ico' }, [iconeLv(it.icone, { taille: 19, couleur: '#fff' })]),
        el('span', {}, [
          el('b', { text: it.nom }),
          el('br'),
          el('span', { className: 'lv-sub', text: raison ?? it.sous }),
        ]),
      ]);
      btn.disabled = Boolean(raison);
      return btn;
    })));
  }

  modale = ouvrirFeuille([
    enteteFeuille(`Ajouter un bloc à « ${etapeNom} »`, { fermer: () => fermerFeuille(modale) }),
    corps,
  ], { label: 'Bibliothèque de blocs', fermable: true });
  modale.sheet.classList.add('pe-dialog');
  modale.sheet.style.maxWidth = '620px';
  modale.sheet.style.width = 'min(620px, calc(100vw - 32px))';
}

/** S4 : Régler un bloc (un formulaire par type, mêmes sections). */
export function ouvrirReglageBloc({ bloc, etapes, mots, surValider }) {
  const copie = structuredClone(bloc);
  copie.reglages = copie.reglages && typeof copie.reglages === 'object' ? copie.reglages : {};
  const meta = META_BLOC.get(copie.type) ?? { nom: copie.type };
  let modale = null;

  // Questions « choix » placées avant ce bloc et sans condition elle-même.
  const choixPermis = [];
  let atteint = false;
  for (const e of etapes || []) {
    for (const b of e.blocs || []) {
      if (b.id === copie.id) { atteint = true; break; }
      if (b.type === 'choix' && !b.si && (b.reglages?.options || []).length >= 2) {
        choixPermis.push(b);
      }
    }
    if (atteint) break;
  }

  const corps = el('div', { className: 'lv-body' });
  const motsUnite = { ...(mots?.unite ?? { singulier: 'colis', pluriel: 'colis', genre: 'm' }) };
  // B6 : compteurs monotones pour ne jamais réutiliser un identifiant retiré (oN / lN).
  const maxNum = (liste, prefixe) => (liste || []).reduce((m, it) => {
    const k = String(it?.id ?? '');
    const n = k.startsWith(prefixe) ? Number(k.slice(prefixe.length)) : 0;
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  let prochainOpt = maxNum(copie.reglages.options, 'o') + 1;
  let prochaineLigne = maxNum(copie.reglages.lignes, 'l') + 1;

  const dessiner = () => {
    corps.replaceChildren();

    // 1. Question / libellé
    if (copie.type !== 'signature') {
      const inpLib = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '80', value: copie.libelle || '' } });
      inpLib.addEventListener('input', () => { copie.libelle = inpLib.value.slice(0, 80); });
      corps.append(el('label', { className: 'co-bloc' }, [
        el('span', { className: 'pe-label' }, [el('span', { text: 'Question ou libellé affiché' })]),
        inpLib,
      ]));
    } else {
      const inpNom = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '80', value: copie.reglages.libelle_nom || 'Nom du client' } });
      inpNom.addEventListener('input', () => { copie.reglages.libelle_nom = inpNom.value.slice(0, 80); });
      corps.append(el('label', { className: 'co-bloc' }, [
        el('span', { className: 'pe-label' }, [el('span', { text: 'Libellé du nom du signataire' })]),
        inpNom,
      ]));
    }

    // 2. Réglages propres au type
    if (copie.type === 'photo') {
      const nb = Math.max(1, Math.min(4, Number(copie.reglages.nombre) || 1));
      corps.append(el('div', {}, [
        el('div', { className: 'pe-label' }, [el('span', { text: 'Nombre de photos demandées' })]),
        el('div', { className: 'pe-seg' }, [1, 2, 3, 4].map((n) => el('button', {
          type: 'button',
          className: 'pe-seg__btn',
          text: String(n),
          attrs: { 'aria-pressed': String(nb === n) },
          on: { click: () => { copie.reglages.nombre = n; dessiner(); } },
        }))),
      ]));
    } else if (copie.type === 'texte') {
      const inpEx = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '60', placeholder: 'Ex. : arrivée d’eau à changer', value: copie.reglages.exemple || '' } });
      inpEx.addEventListener('input', () => { copie.reglages.exemple = inpEx.value.slice(0, 60); });
      corps.append(el('label', { className: 'co-bloc' }, [
        el('span', { className: 'pe-label' }, [el('span', { text: 'Exemple dans le champ' }), el('span', { className: 'lv-sub', text: 'Facultatif' })]),
        inpEx,
      ]));
    } else if (copie.type === 'choix') {
      copie.reglages.options = Array.isArray(copie.reglages.options) ? copie.reglages.options : [{ id: 'o1', label: 'Oui' }, { id: 'o2', label: 'Non' }];
      const zone = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '8px' } });
      copie.reglages.options.forEach((opt, i) => {
        const inp = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '40', placeholder: `Réponse ${i + 1}`, value: opt.label || '' } });
        inp.addEventListener('input', () => { opt.label = inp.value.slice(0, 40); });
        zone.append(el('div', { className: 'pe-liste-ligne' }, [
          inp,
          copie.reglages.options.length > 2 ? el('button', {
            type: 'button', className: 'pe-menu-btn', attrs: { 'aria-label': 'Retirer cette réponse' },
            on: { click: () => { copie.reglages.options.splice(i, 1); dessiner(); } },
          }, [iconeLv('fermer', { taille: 14 })]) : null,
        ]));
      });
      if (copie.reglages.options.length < 8) {
        zone.append(el('button', {
          type: 'button', className: 'lv-pill w', text: 'Ajouter une réponse',
          on: {
            click: () => {
              copie.reglages.options.push({ id: `o${prochainOpt++}`, label: '' });
              dessiner();
            },
          },
        }));
      }
      corps.append(el('div', {}, [el('div', { className: 'pe-label' }, [el('span', { text: 'Réponses proposées (2 à 8)' })]), zone]));
    } else if (copie.type === 'mesure') {
      const inpSeuil = el('input', { className: 'pe-champ', attrs: { type: 'number', min: '-40', max: '25', step: '0.5', value: String(copie.reglages.seuil_max ?? 4) } });
      inpSeuil.addEventListener('input', () => {
        const v = Number(inpSeuil.value);
        if (Number.isFinite(v)) copie.reglages.seuil_max = Math.max(-40, Math.min(25, Math.round(v * 10) / 10));
      });
      corps.append(
        el('label', { className: 'co-bloc' }, [
          el('span', { className: 'pe-label' }, [el('span', { text: 'Seuil maximal (°C, de −40 à 25)' })]),
          inpSeuil,
        ]),
        el('div', { className: 'lv-card' }, [
          interrupteur(Boolean(copie.reglages.photo_obligatoire), 'Photo du thermomètre obligatoire', (v) => { copie.reglages.photo_obligatoire = v; }),
        ]),
      );
    } else if (copie.type === 'compteur') {
      copie.reglages.lignes = Array.isArray(copie.reglages.lignes) && copie.reglages.lignes.length ? copie.reglages.lignes : [{ id: 'l1', label: 'Article' }];
      copie.reglages.colonnes = Array.isArray(copie.reglages.colonnes) && copie.reglages.colonnes.length ? copie.reglages.colonnes : ['Quantité'];
      const zoneL = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '8px' } });
      copie.reglages.lignes.forEach((l, i) => {
        const inp = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '40', placeholder: `Ligne ${i + 1}`, value: l.label || '' } });
        inp.addEventListener('input', () => { l.label = inp.value.slice(0, 40); });
        zoneL.append(el('div', { className: 'pe-liste-ligne' }, [
          inp,
          copie.reglages.lignes.length > 1 ? el('button', {
            type: 'button', className: 'pe-menu-btn', attrs: { 'aria-label': 'Retirer cette ligne' },
            on: { click: () => { copie.reglages.lignes.splice(i, 1); dessiner(); } },
          }, [iconeLv('fermer', { taille: 14 })]) : null,
        ]));
      });
      if (copie.reglages.lignes.length < 12) {
        zoneL.append(el('button', {
          type: 'button', className: 'lv-pill w', text: 'Ajouter une ligne',
          on: {
            click: () => {
              copie.reglages.lignes.push({ id: `l${prochaineLigne++}`, label: '' });
              dessiner();
            },
          },
        }));
      }
      const inpCol1 = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '24', value: copie.reglages.colonnes[0] || 'Quantité' } });
      inpCol1.addEventListener('input', () => { copie.reglages.colonnes[0] = inpCol1.value.slice(0, 24); });
      const inpCol2 = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '24', placeholder: '2e colonne (facultatif)', value: copie.reglages.colonnes[1] || '' } });
      inpCol2.addEventListener('input', () => {
        const v = inpCol2.value.slice(0, 24);
        if (v.trim()) copie.reglages.colonnes = [copie.reglages.colonnes[0] || 'Quantité', v];
        else copie.reglages.colonnes = [copie.reglages.colonnes[0] || 'Quantité'];
      });
      const inpMax = el('input', { className: 'pe-champ', attrs: { type: 'number', min: '1', max: '999', value: String(copie.reglages.max ?? 99) } });
      inpMax.addEventListener('input', () => {
        const v = Math.trunc(Number(inpMax.value));
        if (Number.isFinite(v)) copie.reglages.max = Math.max(1, Math.min(999, v));
      });
      corps.append(
        el('div', {}, [el('div', { className: 'pe-label' }, [el('span', { text: 'Lignes à compter (1 à 12)' })]), zoneL]),
        el('div', { className: 'pe-liste-ligne' }, [inpCol1, inpCol2]),
        el('label', { className: 'co-bloc' }, [el('span', { className: 'pe-label' }, [el('span', { text: 'Maximum par ligne (1 à 999)' })]), inpMax]),
      );
    } else if (copie.type === 'scan_unites') {
      const inpS = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '30', value: motsUnite.singulier || 'colis' } });
      inpS.addEventListener('input', () => { motsUnite.singulier = inpS.value.slice(0, 30); });
      const inpP = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '30', value: motsUnite.pluriel || 'colis' } });
      inpP.addEventListener('input', () => { motsUnite.pluriel = inpP.value.slice(0, 30); });
      corps.append(
        el('div', { className: 'pe-liste-ligne' }, [
          el('label', { className: 'lv-grow' }, [el('span', { className: 'pe-label' }, [el('span', { text: 'Unité au singulier' })]), inpS]),
          el('label', { className: 'lv-grow' }, [el('span', { className: 'pe-label' }, [el('span', { text: 'Au pluriel' })]), inpP]),
        ]),
        el('div', { className: 'pe-seg' }, [
          { g: 'm', l: 'Masculin (un…)' },
          { g: 'f', l: 'Féminin (une…)' },
        ].map((o) => el('button', {
          type: 'button', className: 'pe-seg__btn', text: o.l,
          attrs: { 'aria-pressed': String((motsUnite.genre || 'm') === o.g) },
          on: { click: () => { motsUnite.genre = o.g; dessiner(); } },
        }))),
      );
    } else if (copie.type === 'reserves') {
      copie.reglages.types = Array.isArray(copie.reglages.types) && copie.reglages.types.length ? copie.reglages.types : ['Manquant', 'Endommagé', 'Autre'];
      const zoneT = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '8px' } });
      copie.reglages.types.forEach((t, i) => {
        const inp = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '40', value: t } });
        inp.addEventListener('input', () => { copie.reglages.types[i] = inp.value.slice(0, 40); });
        zoneT.append(el('div', { className: 'pe-liste-ligne' }, [
          inp,
          copie.reglages.types.length > 1 ? el('button', {
            type: 'button', className: 'pe-menu-btn', attrs: { 'aria-label': 'Retirer ce type' },
            on: { click: () => { copie.reglages.types.splice(i, 1); dessiner(); } },
          }, [iconeLv('fermer', { taille: 14 })]) : null,
        ]));
      });
      if (copie.reglages.types.length < 12) {
        zoneT.append(el('button', {
          type: 'button', className: 'lv-pill w', text: 'Ajouter un type de réserve',
          on: { click: () => { copie.reglages.types.push(''); dessiner(); } },
        }));
      }
      corps.append(
        el('div', {}, [el('div', { className: 'pe-label' }, [el('span', { text: 'Types de réserve (1 à 12)' })]), zoneT]),
        el('div', { className: 'lv-card' }, [
          interrupteur(Boolean(copie.reglages.photo_obligatoire), 'Photo obligatoire pour une réserve', (v) => { copie.reglages.photo_obligatoire = v; }),
          interrupteur(Boolean(copie.reglages.description_precise), 'Exiger une description précise', (v) => { copie.reglages.description_precise = v; }),
        ]),
      );
    }

    // 3. Switches communs : Obligatoire + Visible sur la fiche et le PDF
    corps.append(el('div', { className: 'lv-card' }, [
      interrupteur(Boolean(copie.obligatoire), 'Réponse obligatoire', (v) => { copie.obligatoire = v; }),
      interrupteur(copie.visible_fiche !== false, 'Visible sur la fiche et le PDF', (v) => { copie.visible_fiche = v; }),
    ]));

    // 4. Quand afficher ce bloc ?
    const aCondition = Boolean(copie.si?.bloc_id);
    const btnSelon = el('button', {
      type: 'button',
      className: 'pe-seg__btn',
      text: 'Selon une réponse',
      attrs: { 'aria-pressed': String(aCondition) },
      on: {
        click: () => {
          if (!choixPermis.length) return;
          const premier = choixPermis[0];
          copie.si = { bloc_id: premier.id, valeurs: [premier.reglages.options[0].id] };
          dessiner();
        },
      },
    });
    btnSelon.disabled = choixPermis.length === 0 && !aCondition;

    corps.append(el('div', {}, [
      el('div', { className: 'pe-label' }, [el('span', { text: 'Quand afficher ce bloc ?' })]),
      el('div', { className: 'pe-seg' }, [
        el('button', {
          type: 'button', className: 'pe-seg__btn', text: 'Toujours',
          attrs: { 'aria-pressed': String(!aCondition) },
          on: { click: () => { copie.si = null; dessiner(); } },
        }),
        btnSelon,
      ]),
      !choixPermis.length && !aCondition
        ? el('div', { className: 'lv-sub', style: { 'margin-top': '6px' }, text: 'Ajoutez d’abord un bloc Choix avant celui-ci pour poser une condition.' })
        : null,
    ]));

    if (aCondition) {
      const cible = choixPermis.find((c) => c.id === copie.si.bloc_id) ?? choixPermis[0] ?? null;
      if (cible) {
        copie.si.bloc_id = cible.id;
        const sel = el('select', { className: 'pe-champ' }, choixPermis.map((c) => el('option', { attrs: { value: c.id }, text: c.libelle || 'Choix' })));
        sel.value = cible.id;
        sel.addEventListener('change', () => {
          const nv = choixPermis.find((c) => c.id === sel.value);
          copie.si = nv ? { bloc_id: nv.id, valeurs: [nv.reglages.options[0].id] } : null;
          dessiner();
        });
        const opts = cible.reglages.options || [];
        const chips = el('div', { className: 'co-motifs' }, opts.map((o) => {
          const on = (copie.si.valeurs || []).includes(o.id);
          return el('button', {
            type: 'button',
            className: `lv-chip co-chip${on ? ' sel' : ''}`,
            text: o.label || o.id,
            on: {
              click: () => {
                const set = new Set(copie.si.valeurs || []);
                if (set.has(o.id)) {
                  if (set.size > 1) set.delete(o.id);
                } else if (set.size >= opts.length - 1) {
                  // Maximum atteint (ex. Oui/Non) : la réponse touchée remplace l'ancienne.
                  set.clear();
                  set.add(o.id);
                } else {
                  set.add(o.id);
                }
                copie.si.valeurs = [...set];
                dessiner();
              },
            },
          });
        }));
        corps.append(el('div', { className: 'lv-card', style: { padding: '12px', display: 'flex', 'flex-direction': 'column', gap: '10px' } }, [
          el('label', { className: 'pe-si-ligne' }, [el('span', { className: 'lv-sub', text: 'Si' }), sel]),
          el('div', { className: 'pe-si-ligne' }, [el('span', { className: 'lv-sub', text: 'vaut' }), chips]),
        ]));
      }
    }
  };
  dessiner();

  modale = ouvrirFeuille([
    enteteFeuille(`Bloc ${meta.nom}`, { fermer: () => fermerFeuille(modale) }),
    corps,
    el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Annuler', on: { click: () => fermerFeuille(modale) } }),
      el('button', {
        type: 'button', className: 'lv-pill k', text: 'Enregistrer',
        on: {
          click: () => {
            fermerFeuille(modale);
            surValider(copie, copie.type === 'scan_unites' ? motsUnite : null);
          },
        },
      }),
    ]),
  ], { label: `Bloc ${meta.nom}`, fermable: true });
  modale.sheet.classList.add('pe-dialog');
  modale.sheet.style.maxWidth = '500px';
  modale.sheet.style.width = 'min(500px, calc(100vw - 32px))';
}

/** S5 : Types de points (noms, durées par pas de 5 min, résumé). */
export function ouvrirTypesPoints({ contenu, surEnregistrer }) {
  const copie = structuredClone(contenu.mots);
  let modale = null;
  const corps = el('div', { className: 'lv-body' });

  const carteType = (cle) => {
    const etapes = contenu.deroules?.[cle] || [];
    const nbBlocs = etapes.reduce((s, e) => s + (e.blocs || []).length, 0);
    const inp = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '30', value: copie[cle]?.nom || '' } });
    inp.addEventListener('input', () => { copie[cle].nom = inp.value.slice(0, 30); });
    const dureeVal = el('b', { className: 'pe-step-val', text: `${copie[cle]?.duree ?? 10} min` });
    const majDuree = (delta) => {
      const cur = Number(copie[cle]?.duree) || 10;
      const nv = Math.max(5, Math.min(240, Math.round((cur + delta) / 5) * 5));
      copie[cle].duree = nv;
      dureeVal.textContent = `${nv} min`;
    };
    return el('div', { className: 'lv-card', style: { padding: '14px', display: 'flex', 'flex-direction': 'column', gap: '12px' } }, [
      el('label', { className: 'co-bloc' }, [el('span', { className: 'pe-label' }, [el('span', { text: 'Nom affiché' })]), inp]),
      el('div', { style: { display: 'flex', 'align-items': 'center' } }, [
        el('span', { className: 'lv-grow pa-fort', text: 'Durée sur place' }),
        el('span', { className: 'pe-stepper', style: { width: '148px' } }, [
          el('button', { type: 'button', className: 'pe-step-btn', attrs: { 'aria-label': 'Retirer 5 minutes' }, on: { click: () => majDuree(-5) } }, [iconeLv('moins', { taille: 17 })]),
          dureeVal,
          el('button', { type: 'button', className: 'pe-step-btn', attrs: { 'aria-label': 'Ajouter 5 minutes' }, on: { click: () => majDuree(5) } }, [iconeLv('plus', { taille: 17 })]),
        ]),
      ]),
      el('div', { style: { display: 'flex', 'align-items': 'center' } }, [
        el('span', { className: 'lv-grow pa-fort', text: 'Déroulé' }),
        el('span', { className: 'lv-sub', text: `${etapes.length} étape${etapes.length > 1 ? 's' : ''}, ${nbBlocs} bloc${nbBlocs > 1 ? 's' : ''}` }),
      ]),
    ]);
  };

  corps.append(
    el('div', { className: 'lv-sub', text: 'Deux types de points, chacun avec son nom, sa durée et son déroulé.' }),
    carteType('magasin'),
    carteType('boutique'),
    el('div', { className: 'lv-sub', style: { 'text-align': 'center' }, text: 'Enregistre dans le brouillon. Effet chez les chauffeurs après publication.' }),
  );

  modale = ouvrirFeuille([
    enteteFeuille('Types de points', { fermer: () => fermerFeuille(modale) }),
    corps,
    el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Annuler', on: { click: () => fermerFeuille(modale) } }),
      el('button', {
        type: 'button', className: 'lv-pill k', text: 'Enregistrer',
        on: { click: () => { fermerFeuille(modale); surEnregistrer(copie); } },
      }),
    ]),
  ], { label: 'Types de points', fermable: true });
  modale.sheet.classList.add('pe-dialog');
  modale.sheet.style.maxWidth = '500px';
  modale.sheet.style.width = 'min(500px, calc(100vw - 32px))';
}

/** Motifs d'échec (1 à 10, « Autre » toujours présent, identifiants conservés). */
export function ouvrirMotifsEchec({ motifs, surEnregistrer }) {
  const copie = structuredClone(motifs || []).filter((m) => m.id !== 'other');
  let modale = null;
  const corps = el('div', { className: 'lv-body' });

  const dessiner = () => {
    corps.replaceChildren(el('div', { className: 'lv-sub', text: 'De 1 à 10 motifs proposés au chauffeur en cas d’échec. « Autre » est toujours présent.' }));
    const liste = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '8px' } });
    copie.forEach((m, i) => {
      const inp = el('input', { className: 'pe-champ', attrs: { type: 'text', maxlength: '60', value: m.label || '' } });
      inp.addEventListener('input', () => { m.label = inp.value.slice(0, 60); });
      liste.append(el('div', { className: 'pe-liste-ligne' }, [
        inp,
        el('button', {
          type: 'button', className: 'pe-menu-btn', attrs: { 'aria-label': 'Retirer ce motif' },
          on: { click: () => { copie.splice(i, 1); dessiner(); } },
        }, [iconeLv('fermer', { taille: 14 })]),
      ]));
    });
    liste.append(el('div', { className: 'lv-card' }, [
      el('div', { className: 'lv-row' }, [el('span', { className: 'lv-grow pa-fort', text: 'Autre' }), el('span', { className: 'lv-tag t-n', text: 'Toujours présent' })]),
    ]));
    if (copie.length < 9) {
      liste.append(el('button', {
        type: 'button', className: 'lv-pill w lv-pill--bloc', text: 'Ajouter un motif',
        on: { click: () => { copie.push({ id: `m_${Date.now().toString(36)}`, label: '' }); dessiner(); } },
      }));
    }
    corps.append(liste);
  };
  dessiner();

  modale = ouvrirFeuille([
    enteteFeuille('Motifs d’échec', { fermer: () => fermerFeuille(modale) }),
    corps,
    el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Annuler', on: { click: () => fermerFeuille(modale) } }),
      el('button', {
        type: 'button', className: 'lv-pill k', text: 'Enregistrer',
        on: {
          click: () => {
            const propres = copie.filter((m) => String(m.label || '').trim() !== '');
            propres.push({ id: 'other', label: 'Autre' });
            fermerFeuille(modale);
            surEnregistrer(propres);
          },
        },
      }),
    ]),
  ], { label: 'Motifs d’échec', fermable: true });
  modale.sheet.classList.add('pe-dialog');
  modale.sheet.style.maxWidth = '500px';
  modale.sheet.style.width = 'min(500px, calc(100vw - 32px))';
}

/** S6 : Vérification. */
export function ouvrirVerification({ contenu, erreurs, surAction, surPublier }) {
  let modale = null;
  const titre = erreurs.length
    ? `${erreurs.length} point${erreurs.length > 1 ? 's' : ''} à corriger`
    : 'Tout est prêt';

  const corps = el('div', { className: 'lv-body' });
  if (erreurs.length) {
    corps.append(el('div', { className: 'lv-card' }, erreurs.map((err) => {
      const btnTexte = err.action.startsWith('ajouter_') ? 'Ajouter' : 'Ouvrir';
      return el('div', { className: 'lv-row' }, [
        el('span', { style: { color: '#A4262C', flex: 'none' } }, [iconeLv('alerte', { taille: 19 })]),
        el('span', { className: 'lv-grow', text: err.texte }),
        el('button', {
          type: 'button', className: 'pe-btn-barre pe-btn-barre--sec', text: btnTexte,
          on: { click: () => { fermerFeuille(modale); surAction(err); } },
        }),
      ]);
    })));
  }

  // « Déjà bon » : seulement les points réellement vrais.
  const codes = new Set(erreurs.map((e) => e.code));
  const bons = [];
  const nbMag = (contenu.deroules?.magasin || []).length;
  const nbBou = (contenu.deroules?.boutique || []).length;
  if (!codes.has('TROP_PEU_ETAPES') && !codes.has('TROP_ETAPES')) {
    bons.push(`${nbMag} et ${nbBou} étapes, 6 au maximum`);
  }
  if (!codes.has('RESUME_MANQUANT') && !codes.has('RESUME_POSITION')) {
    bons.push('La dernière étape termine la livraison');
  }
  if (!codes.has('CONDITION_CIBLE') && !codes.has('CONDITION_ORDRE') && !codes.has('CONDITION_CHAINE') && !codes.has('CONDITION_VALEURS')) {
    bons.push('Chaque condition renvoie à une question placée avant');
  }
  if (!codes.has('NOMS_TYPES') && !codes.has('NOMS_TYPES_IDENTIQUES') && !codes.has('DUREE_INVALIDE')) {
    bons.push('Types de points et durées renseignés');
  }
  if (bons.length) {
    corps.append(
      el('div', { className: 'lv-cap' }, [el('span', { text: 'DÉJÀ BON' })]),
      el('div', { className: 'lv-card' }, bons.map((txt) => el('div', { className: 'lv-row', style: { 'min-height': '42px' } }, [
        el('span', { style: { color: '#1E7A38' } }, [iconeLv('coche', { taille: 17, epaisseur: 2.8 })]),
        el('span', { text: txt }),
      ]))),
    );
  }

  const btnPub = el('button', {
    type: 'button',
    className: `lv-pill ${erreurs.length ? 'off' : 'k'}`,
    text: 'Publier',
    on: { click: () => { if (!erreurs.length) { fermerFeuille(modale); surPublier(); } } },
  });
  btnPub.disabled = erreurs.length > 0;

  modale = ouvrirFeuille([
    enteteFeuille(titre, { fermer: () => fermerFeuille(modale) }),
    corps,
    el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Revenir au déroulé', on: { click: () => fermerFeuille(modale) } }),
      btnPub,
    ]),
  ], { label: titre, fermable: true });
  modale.sheet.classList.add('pe-dialog');
  modale.sheet.style.maxWidth = '560px';
  modale.sheet.style.width = 'min(560px, calc(100vw - 32px))';
}

/** S7 : Publier (diff par identifiants + note de version). */
export function ouvrirPublication({ contenu, contenuPublie, versionCourante, surPublier }) {
  let modale = null;
  const prochain = (versionCourante?.numero ?? 0) + 1;
  const premiere = !contenuPublie;
  const titre = premiere ? 'Publier la première version ?' : `Publier la version ${prochain} ?`;
  const changements = premiere ? [] : comparerContenus(contenuPublie, contenu);
  const tagGenre = { ajoute: ['t-g', 'Ajouté'], retire: ['t-r', 'Retiré'], modifie: ['t-o', 'Modifié'], deplace: ['t-n', 'Déplacé'] };

  const inpNote = el('input', {
    className: 'pe-champ',
    attrs: { type: 'text', maxlength: '120', placeholder: premiere ? 'Ex. : Premier déroulé' : 'Ex. : Suivi des mises en service' },
  });

  const corps = el('div', { className: 'lv-body' }, [
    el('div', {
      text: premiere
        ? 'Une fois publié, vous pourrez choisir « Personnalisé » comme activité pour vos chauffeurs.'
        : `Les chauffeurs auront ce déroulé pour leurs prochaines livraisons. Celles déjà ouvertes se terminent avec la version ${versionCourante.numero}.`,
    }),
  ]);

  if (!premiere) {
    corps.append(el('div', { className: 'lv-cap' }, [el('span', { text: 'CE QUI CHANGE' })]));
    if (changements.length) {
      corps.append(el('div', { className: 'lv-card' }, changements.slice(0, 30).map((c) => {
        const [cls, lbl] = tagGenre[c.genre] ?? ['t-n', c.genre];
        return el('div', { className: 'lv-row', style: { 'min-height': '42px' } }, [
          el('span', { className: `lv-tag ${cls}`, text: lbl }),
          el('span', { className: 'lv-grow', text: `${c.contexte} · ${c.texte}` }),
        ]);
      })));
    } else {
      corps.append(el('div', { className: 'lv-card' }, [
        el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun changement depuis la version utilisée.' })]),
      ]));
    }
  }

  corps.append(el('label', { className: 'co-bloc' }, [
    el('span', { className: 'pe-label' }, [el('span', { text: 'Note de version' }), el('span', { className: 'lv-sub', text: 'Facultatif' })]),
    inpNote,
  ]));

  let enCours = false;
  const btnPub = el('button', {
    type: 'button',
    className: `lv-pill ${(!premiere && !changements.length) ? 'off' : 'k'}`,
    text: 'Publier',
    on: {
      click: async () => {
        if (enCours || (!premiere && !changements.length)) return;
        enCours = true;
        btnPub.disabled = true;
        btnPub.textContent = 'Publication…';
        try {
          const ok = await surPublier(inpNote.value.trim().slice(0, 120));
          if (ok) fermerFeuille(modale);
        } finally {
          enCours = false;
          if (btnPub.isConnected) {
            btnPub.disabled = false;
            btnPub.textContent = 'Publier';
          }
        }
      },
    },
  });
  btnPub.disabled = !premiere && !changements.length;

  modale = ouvrirFeuille([
    enteteFeuille(titre, { fermer: () => fermerFeuille(modale) }),
    corps,
    el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Annuler', on: { click: () => fermerFeuille(modale) } }),
      btnPub,
    ]),
  ], { label: titre, fermable: true });
  modale.sheet.classList.add('pe-dialog');
  modale.sheet.style.maxWidth = '500px';
  modale.sheet.style.width = 'min(500px, calc(100vw - 32px))';
}

/** S8 : Historique des versions publiées. */
export function ouvrirVersions({ versions, versionUtilisee, nbChangements, majLe, surReprendre }) {
  let modale = null;
  const fmtDate = (iso) => {
    if (!iso) return '';
    const d = new Date(String(iso).replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  };
  const fmtHeure = (iso) => {
    if (!iso) return '';
    const d = new Date(String(iso).replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  };

  const jamaisPublie = !versionUtilisee && !(versions || []).length;
  const rangees = [
    el('div', { className: 'lv-row', style: { background: '#fff' } }, [
      el('span', { className: 'lv-grow' }, [
        el('b', { text: 'Brouillon' }),
        el('br'),
        el('span', {
          className: 'lv-sub',
          text: jamaisPublie
            ? (majLe ? `Enregistré à ${fmtHeure(majLe)}` : 'Aucune version publiée')
            : `${majLe ? `Enregistré à ${fmtHeure(majLe)} · ` : ''}${nbChangements} changement${nbChangements > 1 ? 's' : ''}`,
        }),
      ]),
      el('span', {
        className: `lv-tag ${jamaisPublie || nbChangements > 0 ? 't-o' : 't-n'}`,
        text: jamaisPublie ? 'Jamais publié' : (nbChangements > 0 ? 'Pas publié' : 'À jour'),
      }),
    ]),
  ];

  for (const v of versions || []) {
    const utilisee = versionUtilisee && v.numero === versionUtilisee.numero;
    rangees.push(el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow' }, [
        el('b', { text: `Version ${v.numero}` }),
        v.note ? el('div', { style: { 'font-size': '13px', color: '#3A3A3C' }, text: v.note }) : null,
        el('div', { className: 'lv-sub', text: [fmtDate(v.publie_le), v.publie_par_nom].filter(Boolean).join(' · ') }),
      ]),
      utilisee
        ? el('span', { className: 'lv-tag t-g', text: 'Utilisée' })
        : el('button', {
          type: 'button',
          className: 'pe-btn-barre pe-btn-barre--sec',
          text: 'Reprendre',
          on: {
            click: () => {
              fermerFeuille(modale);
              surReprendre(v.numero);
            },
          },
        }),
    ]));
  }

  modale = ouvrirFeuille([
    enteteFeuille('Versions', { fermer: () => fermerFeuille(modale) }),
    el('div', { className: 'lv-body' }, [
      el('div', { className: 'lv-card' }, rangees),
      el('div', { className: 'lv-sub', text: 'Reprendre une version la copie dans le brouillon. Les anciennes livraisons gardent leur version sur leur fiche.' }),
    ]),
  ], { label: 'Versions', fermable: true });
  modale.sheet.classList.add('pe-dialog');
  modale.sheet.style.maxWidth = '500px';
  modale.sheet.style.width = 'min(500px, calc(100vw - 32px))';
}
