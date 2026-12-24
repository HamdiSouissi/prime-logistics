// V1.7.0.5 — Écrans E2 (A · Enlèvement) et E3 (Unité imprévue) pour `scan_unites` en mode `enlevement`.
import { el } from '../../ui/dom.js';
import {
  estCodeGenereCollecte, genererCodeCollecteUnique, normaliserCodeCollecte, repartirPoidsG,
} from '../code-collecte.js';
import { iconeLv } from '../ui.js';
import {
  ajouterUnite, chercherParCode, detailColis, etatStatut, majUnite, retirerUniteLocale, unitesTour,
} from '../unites.js';
import { titreSection } from './commun.js';

/** Ouvre la modale E3 « Unité imprévue » avec codes stables pré-générés. */
function ouvrirModaleImprevue(contexte, sauverColis) {
  document.querySelector('.en-imprevue-overlay')?.remove();
  const { tour, arret, nomDuPoint, liv, redessiner } = contexte;

  const existants = new Set(unitesTour(tour).map((u) => u.code.toUpperCase()));
  const codesPrets = [];
  const assurerCodes = (n) => {
    while (codesPrets.length < n) {
      const c = genererCodeCollecteUnique((k) => existants.has(k.toUpperCase()) || codesPrets.includes(k));
      codesPrets.push(c);
    }
  };

  let nombre = 1;
  assurerCodes(1);
  let photoPrise = null;

  const contenuInput = el('input', {
    className: 'co-champ',
    attrs: { type: 'text', maxlength: '160', placeholder: 'Ex. : Cartons de pièces' },
  });
  const poidsInput = el('input', {
    className: 'co-champ',
    attrs: { type: 'text', inputmode: 'decimal', maxlength: '12', placeholder: 'Ex. : 18' },
  });
  const nbVal = el('b', { text: '1' });
  const infoCodes = el('span', { className: 'lv-grow' });
  const btnValider = el('button', { type: 'button', className: 'lv-pill', text: 'Ajouter 1 unité' });
  const btnPhoto = el('button', {
    type: 'button',
    className: 'en-btn-pointille',
    text: 'Prendre une photo',
    on: {
      click: async () => {
        const mod = await import('../photo.js');
        const prise = await mod.capturerPhoto?.({
          parentType: 'livraison',
          parentId: liv.id,
          etape: 'A',
          action: 'photo_imprevue',
          label: 'Unité imprévue',
        });
        if (!prise?.id) return;
        if (photoPrise?.id) {
          await mod.supprimerPhotoLocale?.(photoPrise.id).catch(() => {});
        }
        photoPrise = prise;
        btnPhoto.textContent = 'Photo prise · reprendre';
      },
    },
  });

  const fermerSansAjouter = async () => {
    if (photoPrise?.id) {
      const idASupprimer = photoPrise.id;
      photoPrise = null;
      const mod = await import('../photo.js');
      await mod.supprimerPhotoLocale?.(idASupprimer).catch(() => {});
    }
    overlay.remove();
  };

  const majUI = () => {
    assurerCodes(nombre);
    nbVal.textContent = String(nombre);
    const liste = codesPrets.slice(0, nombre);
    const apercu = liste.length <= 3 ? liste.join(', ') : `${liste[0]}, ${liste[1]} … ${liste[liste.length - 1]}`;
    infoCodes.textContent = nombre > 1
      ? `${nombre} codes sont créés. Écrivez-les sur les unités : ${apercu}.`
      : `Un code est créé. Écrivez-le sur l’unité : ${apercu}.`;
    btnValider.textContent = nombre > 1 ? `Ajouter ${nombre} unités` : 'Ajouter 1 unité';
    btnValider.disabled = !contenuInput.value.trim();
  };

  contenuInput.addEventListener('input', majUI);
  majUI();

  btnValider.addEventListener('click', async () => {
    const contenu = contenuInput.value.trim().slice(0, 160);
    if (!contenu) return;
    const brutPoids = poidsInput.value.trim().replace(',', '.').replace(/[^0-9.]/g, '');
    const poidsTotalG = brutPoids && !Number.isNaN(Number(brutPoids)) && Number(brutPoids) >= 0
      ? Math.round(Number(brutPoids) * 1000)
      : null;
    const repartis = repartirPoidsG(poidsTotalG, nombre);
    const codes = codesPrets.slice(0, nombre);
    for (let i = 0; i < nombre; i += 1) {
      await ajouterUnite(tour, {
        code: codes[i],
        lieuId: arret.placeId,
        arretId: arret.id,
        statut: 'collecte',
        libelle: contenu,
        poids_g: repartis[i],
        sens: 'collecte',
      });
    }
    if (photoPrise?.id) {
      liv.medias = [...(liv.medias ?? []), {
        id: photoPrise.id, etape: 'A', action: 'photo_imprevue', type: 'photo',
        temperature: null, pris_le: photoPrise.pris_le ?? new Date().toISOString(),
        lat: photoPrise.lat ?? null, lng: photoPrise.lng ?? null,
      }];
      photoPrise = null;
    }
    await sauverColis(contexte);
    overlay.remove();
    redessiner();
  });

  const overlay = el('div', { className: 'lv-overlay en-imprevue-overlay' }, [
    el('section', { className: 'lv-sheet en-sheet-bas', attrs: { 'aria-label': 'Unité imprévue' } }, [
      el('div', { className: 'lv-tb' }, [
        el('h1', { className: 'lv-title', text: 'Unité imprévue' }),
        el('button', {
          type: 'button', className: 'lv-x', attrs: { 'aria-label': 'Fermer' },
          on: { click: () => { void fermerSansAjouter(); } },
        }, [el('span', {}, [iconeLv('fermer', { taille: 14 })])]),
      ]),
      el('div', { className: 'lv-body' }, [
        el('div', { className: 'lv-sub', text: `${nomDuPoint} · pas dans la demande` }),
        el('label', { className: 'co-bloc' }, [
          titreSection('CONTENU', 'Obligatoire'),
          contenuInput,
        ]),
        el('div', { className: 'en-grille-2' }, [
          el('div', {}, [
            titreSection('NOMBRE'),
            el('div', { className: 'en-stepper' }, [
              el('button', {
                type: 'button', attrs: { 'aria-label': 'Retirer une unité' }, text: '−',
                on: { click: () => { if (nombre > 1) { nombre -= 1; majUI(); } } },
              }),
              nbVal,
              el('button', {
                type: 'button', attrs: { 'aria-label': 'Ajouter une unité' }, text: '+',
                on: { click: () => { if (nombre < 50) { nombre += 1; majUI(); } } },
              }),
            ]),
          ]),
          el('label', { className: 'co-bloc' }, [
            titreSection('POIDS TOTAL (KG)', 'Facultatif'),
            poidsInput,
          ]),
        ]),
        titreSection('PHOTO', 'Facultatif'),
        btnPhoto,
        el('div', { className: 'en-info-codes' }, [infoCodes]),
      ]),
      el('div', { className: 'lv-foot' }, [btnValider]),
    ]),
  ]);

  document.body.append(overlay);
  contenuInput.focus();
}

/** Ouvre le choix rapide sur une ligne d'unité attendue (Enlevée / Pas prête / À enlever). */
function ouvrirChoixUnite(contexte, unite, sauverColis) {
  document.querySelector('.en-choix-unite-overlay')?.remove();
  const { tour, arret, redessiner } = contexte;
  const options = [
    { statut: 'collecte', libelle: 'Enlevée', ton: 't-g' },
    { statut: 'manquant', libelle: 'Pas prête', ton: 't-r' },
    { statut: 'attendu', libelle: 'À enlever', ton: 't-n' },
  ];
  const overlay = el('div', { className: 'lv-overlay en-choix-unite-overlay' }, [
    el('section', { className: 'lv-sheet en-sheet-bas', attrs: { 'aria-label': unite.code } }, [
      el('div', { className: 'lv-tb' }, [
        el('h1', { className: 'lv-title', text: unite.code }),
        el('button', {
          type: 'button', className: 'lv-x', attrs: { 'aria-label': 'Fermer' },
          on: { click: () => overlay.remove() },
        }, [el('span', {}, [iconeLv('fermer', { taille: 14 })])]),
      ]),
      el('div', { className: 'lv-body' }, [
        detailColis(unite) ? el('div', { className: 'lv-sub', text: detailColis(unite) }) : null,
        estCodeGenereCollecte(unite.code)
          ? el('div', { className: 'lv-card en-bandeau en-bandeau--neutre', text: `Écrivez ${unite.code} sur l’unité` })
          : null,
        el('div', { className: 'lv-card co-carte' }, options.map((opt) => el('button', {
          type: 'button',
          className: `lv-row${unite.statut === opt.statut ? ' is-sel' : ''}`,
          on: {
            click: async () => {
              await majUnite(tour, unite, { statut: opt.statut, arret_id: arret.id });
              await sauverColis(contexte);
              overlay.remove();
              redessiner();
            },
          },
        }, [
          el('span', { className: 'lv-grow pa-fort', text: opt.libelle }),
          el('span', { className: `lv-tag ${opt.ton}`, text: opt.libelle }),
        ]))),
      ]),
    ]),
  ]);
  document.body.append(overlay);
}

/** Rendu complet de l'étape A · Enlèvement (E2). */
export function rendreEnlevement(action, contexte, { sauverColis }) {
  const { tour, arret, nomDuPoint, colisDuPoint, redessiner } = contexte;
  const toutes = colisDuPoint();
  const attendues = toutes.filter((u) => u.source !== 'scan');
  const imprevues = toutes.filter((u) => u.source === 'scan');
  const enleveesAttendues = attendues.filter((u) => u.statut === 'collecte').length;
  const scanObligatoire = action.scan_unites_attendues !== false;
  const autoriseImprevues = action.imprevues !== false;

  const frag = document.createDocumentFragment();

  // Consigne du client affichée en haut si renseignée
  const consigne = String(arret?.demande_consigne || arret?.informations || '').trim();
  if (consigne) {
    frag.append(el('div', { className: 'lv-card en-bandeau en-bandeau--info' }, [
      el('div', {}, [
        el('div', { className: 'en-bandeau__titre', text: 'Consigne du client' }),
        el('div', { className: 'lv-sub', text: consigne }),
      ]),
    ]));
  }

  // Bouton scanner en série
  frag.append(el('button', {
    type: 'button',
    className: 'lv-pill en-btn-scan',
    on: {
      click: async () => {
        const { ouvrirScannerSerie } = await import('../scan.js');
        const stops = tour?.stops ?? [];
        await ouvrirScannerSerie({
          titre: 'Scanner une unité',
          compteur: () => {
            const l = colisDuPoint();
            const n = l.filter((u) => u.statut === 'collecte').length;
            return `${n} sur ${l.length} enlevées`;
          },
          surCode: async (brut) => {
            const code = normaliserCodeCollecte(brut);
            if (!code) return { ton: 'erreur', titre: 'Code vide' };
            const u = chercherParCode(tour, code);
            if (u && (u.lieu_id === arret.placeId || u.arret_id === arret.id)) {
              if (u.statut === 'collecte') {
                return { ton: 'alerte', titre: 'Déjà enlevée', detail: nomDuPoint, pastille: 'deja' };
              }
              await majUnite(tour, u, { statut: 'collecte', arret_id: arret.id });
              await sauverColis(contexte);
              redessiner();
              return { ton: 'ok', titre: `${u.code} enlevée`, detail: detailColis(u) || nomDuPoint };
            }
            if (u) {
              const idxAutre = stops.findIndex((s) => s.placeId === u.lieu_id);
              const detail = idxAutre >= 0 ? `Arrêt ${idxAutre + 1} · ${stops[idxAutre].label || stops[idxAutre].name || ''}` : 'Autre arrêt';
              return { ton: 'erreur', titre: 'Unité d’un autre arrêt', detail };
            }
            return { ton: 'erreur', titre: 'Code non attendu ici', detail: 'Utilisez « Ajouter une unité imprévue » si elle est en plus.' };
          },
        });
      },
    },
  }, [iconeLv('scan', { taille: 18, couleur: '#fff' }), document.createTextNode('Scanner une unité')]));

  // Si « Scan de chaque unité attendue » est coupé : bouton « Tout est enlevé »
  if (!scanObligatoire && attendues.some((u) => u.statut === 'attendu')) {
    frag.append(el('button', {
      type: 'button',
      className: 'lv-pill lv-pill--w',
      text: 'Tout est enlevé',
      on: {
        click: async () => {
          for (const u of attendues) {
            if (u.statut === 'attendu') await majUnite(tour, u, { statut: 'collecte', arret_id: arret.id });
          }
          await sauverColis(contexte);
          redessiner();
        },
      },
    }));
  }

  // Liste des unités attendues
  frag.append(titreSection('ATTENDUES', attendues.length ? `${enleveesAttendues} enlevée${enleveesAttendues > 1 ? 's' : ''} sur ${attendues.length}` : 'Aucune demande'));
  if (attendues.length) {
    frag.append(el('div', { className: 'lv-card co-carte' }, attendues.map((u) => {
      const etat = etatStatut(u.statut);
      const hint = estCodeGenereCollecte(u.code) ? `Écrivez ${u.code} sur l’unité` : '';
      const sous = [detailColis(u), hint].filter(Boolean).join(' · ');
      return el('button', {
        type: 'button',
        className: 'lv-row',
        on: { click: () => ouvrirChoixUnite(contexte, u, sauverColis) },
      }, [
        el('span', { className: 'lv-grow' }, [
          el('span', { className: 'co-code', text: u.code }),
          sous ? el('span', { className: 'lv-sub co-bloc', text: sous }) : null,
        ]),
        el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte }),
        iconeLv('chevron-droit', { taille: 14, couleur: '#6C6C70' }),
      ]);
    })));
  } else {
    frag.append(el('div', { className: 'lv-card co-carte' }, [
      el('div', { className: 'lv-row' }, [
        el('span', { className: 'lv-sub', text: 'Aucune unité prévue à cet arrêt. Vous pouvez ajouter une unité imprévue ci-dessous.' }),
      ]),
    ]));
  }

  // Section EN PLUS (imprévues)
  if (autoriseImprevues || imprevues.length) {
    frag.append(titreSection('EN PLUS', imprevues.length ? `${imprevues.length} imprévue${imprevues.length > 1 ? 's' : ''}` : ''));
    const lignesPlus = imprevues.map((u) => el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow' }, [
        el('span', { className: 'co-code', text: u.code }),
        detailColis(u) ? el('span', { className: 'lv-sub co-bloc', text: detailColis(u) }) : null,
      ]),
      el('span', { className: 'lv-tag t-g', text: 'Enlevée' }),
      el('button', {
        type: 'button',
        className: 'co-lien en-retirer',
        text: 'Retirer',
        on: {
          click: async () => {
            await retirerUniteLocale(tour, u.id);
            await sauverColis(contexte);
            redessiner();
          },
        },
      }),
    ]));
    if (autoriseImprevues) {
      lignesPlus.push(el('button', {
        type: 'button',
        className: 'lv-row en-ajout-imprevue',
        on: { click: () => ouvrirModaleImprevue(contexte, sauverColis) },
      }, [document.createTextNode('+ Ajouter une unité imprévue')]));
    }
    frag.append(el('div', { className: 'lv-card co-carte' }, lignesPlus));
  }

  return frag;
}
