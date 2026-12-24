// Bloc « scan_unites » : colis à charger ou à remettre.

import { el } from '../../ui/dom.js';
import { activiteCourante } from '../../activite-config.js';
import { confirmerAction, enteteFeuille, fermerFeuille, iconeLv, ouvrirFeuille } from '../ui.js';
import { ouvrirScannerSerie } from '../scan.js';
import {
  LIBELLES_STATUT, MOTIFS_AVEC_RAISON, ajouterUnite, chargerUnites, chercherParCode, detailColis, majUnite,
  unitesDuPoint, unitesPourEnvoi, colisConcerne,
} from '../unites.js';
import { nomArret } from '../../v11.js';
import { ligneRadio, titreSection } from './commun.js';

const STATUTS_FINAUX = new Set(['livre', 'refuse', 'avarie', 'retour']);

async function sauverColis(contexte) {
  const { liv, tour, arret, def, invaliderSiModifiee, sauverLivraisonLocale } = contexte;
  liv.unites = unitesPourEnvoi(tour, { lieuId: arret.placeId, arretId: arret.id });
  for (const e of def.etapes || []) invaliderSiModifiee(e.code);
  await sauverLivraisonLocale(liv, { immediateEnvoi: true });
}

async function changerColis(contexte, unite, champs) {
  const { tour, arret, redessiner: dessiner } = contexte;
  await majUnite(tour, unite, { ...champs, arret_id: arret.id });
  await sauverColis(contexte);
  dessiner();
}

function tagColis(unite) {
  // « Chargé » ou « attendu » = encore à remettre sur cette feuille.
  if (unite.statut === 'attendu' || unite.statut === 'charge') return el('span', { className: 'lv-tag t-n', text: 'À remettre' });
  const etat = LIBELLES_STATUT[unite.statut] ?? LIBELLES_STATUT.attendu;
  return el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte });
}

/** Lecture d'un code pendant la remise. */
async function surCodeColis(contexte, code) {
  const { tour, arret, nomDuPoint } = contexte;
  const stops = tour?.stops ?? [];
  const lieuArret = () => `Arrêt ${stops.findIndex((s) => s.id === arret.id) + 1} · ${nomDuPoint}`;
  const unite = chercherParCode(tour, code);
  if (unite && (unite.lieu_id === arret.placeId || unite.arret_id === arret.id)) {
    if (unite.statut === 'livre') return { ton: 'alerte', titre: 'Déjà remis', detail: lieuArret(), pastille: 'deja' };
    await majUnite(tour, unite, { statut: 'livre', arret_id: arret.id });
    await sauverColis(contexte);
    return { ton: 'ok', titre: 'Remis', detail: lieuArret() };
  }
  if (unite?.lieu_id) {
    const index = stops.findIndex((s) => s.placeId === unite.lieu_id);
    const autre = stops[index];
    return {
      ton: 'erreur',
      titre: 'Pas pour cet arrêt',
      detail: autre ? `Arrêt ${index + 1} · ${nomArret(autre).nom}` : 'Ce colis est pour un autre point',
      actions: [{ libelle: 'Scanner un autre colis', principal: true }],
    };
  }
  const inconnu = { ton: 'alerte', titre: 'Colis inconnu', detail: 'Absent de votre liste du jour', pastille: 'inconnu' };
  if (!arret.placeId) return { ...inconnu, actions: [{ libelle: 'Rescanner', principal: true }] };
  return {
    ...inconnu,
    actions: [
      { libelle: 'Rescanner' },
      {
        libelle: 'Ajouter à cet arrêt',
        principal: true,
        onClick: async () => {
          await ajouterUnite(tour, { code, lieuId: arret.placeId, statut: 'livre', arretId: arret.id });
          await sauverColis(contexte);
          return { ton: 'ok', titre: 'Ajouté et remis', detail: lieuArret() };
        },
      },
    ],
  };
}

/** Feuille d'un colis : un appui choisit, « Enregistrer » applique. */
function ouvrirFeuilleColis(contexte, unite) {
  const { cfg, nomDuPoint } = contexte;
  // Motifs actifs de l'entreprise ; un cache d'avant 1.7.0.1 les tirait de l'activité.
  const actifs = cfg.modules ? cfg.motifs_bl : activiteCourante().motifs_bl;
  const motifs = actifs?.length
    ? actifs
    : ['Refusé par le destinataire', 'Emballage abîmé', 'Erreur de commande', 'Autre'];
  const statuts = [
    ['livre', 'Remis', null], ['refuse', 'Refusé', 'Par le destinataire'],
    ['avarie', 'Abîmé', null], ['retour', 'À ramener', 'Pas remis aujourd’hui'],
  ];
  const corps = el('div', { className: 'lv-body' });
  const pied = el('div', { className: 'lv-foot' });
  let modale = null;
  let choisi = statuts.some(([s]) => s === unite.statut) ? unite.statut : null;
  let motif = unite.motif ?? null;
  let note = unite.note ?? '';

  const pret = () => {
    if (!choisi) return false;
    if (!MOTIFS_AVEC_RAISON.includes(choisi)) return true;
    return Boolean(motif) && (motif !== 'Autre' || Boolean(note.trim()));
  };
  const enregistrer = el('button', {
    type: 'button',
    className: 'lv-pill co-pill',
    text: 'Enregistrer',
    on: {
      click: async () => {
        if (!pret()) return;
        const champs = MOTIFS_AVEC_RAISON.includes(choisi)
          ? { statut: choisi, motif, note: note.trim().slice(0, 200) || null }
          : { statut: choisi };
        fermerFeuille(modale);
        await changerColis(contexte, unite, champs);
      },
    },
  });
  const majEnregistrer = () => {
    enregistrer.className = `lv-pill co-pill ${pret() ? 'k' : 'off'}`;
    enregistrer.disabled = !pret();
  };
  pied.append(enregistrer);

  const rendre = () => {
    const carte = el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': 'Statut' } });
    for (const [statut, libelle, detail] of statuts) {
      carte.append(ligneRadio(libelle, detail, choisi === statut, () => {
        choisi = statut;
        rendre();
      }));
    }
    const resume = [detailColis(unite), nomDuPoint].filter(Boolean).join(' · ');
    const blocs = [el('div', { className: 'lv-sub co-resume', text: resume }), carte];
    if (MOTIFS_AVEC_RAISON.includes(choisi)) {
      blocs.push(titreSection(choisi === 'refuse' ? 'MOTIF DU REFUS' : 'MOTIF', 'Obligatoire'));
      blocs.push(el('div', { className: 'co-motifs' }, motifs.map((m) => el('button', {
        type: 'button',
        className: `lv-chip co-chip${motif === m ? ' sel' : ''}`,
        text: m,
        attrs: { 'aria-pressed': String(motif === m) },
        on: { click: () => { motif = m; rendre(); } },
      }))));
      const champ = el('input', { className: 'co-champ', attrs: { type: 'text', maxlength: '200' } });
      champ.value = note;
      champ.addEventListener('input', () => { note = champ.value; majEnregistrer(); });
      blocs.push(el('label', { className: 'co-bloc' }, [
        titreSection(motif === 'Autre' ? 'NOTE' : 'NOTE · FACULTATIF', motif === 'Autre' ? 'Obligatoire' : ''),
        champ,
      ]));
    }
    corps.replaceChildren(...blocs);
    majEnregistrer();
  };

  rendre();
  modale = ouvrirFeuille([
    enteteFeuille(`Colis ${unite.code}`, { fermer: () => modale && fermerFeuille(modale) }),
    corps,
    pied,
  ], { label: `Colis ${unite.code}`, fermable: true });
  modale.sheet.classList.add('co-feuille');
}

/** Ligne d'un colis de l'arrêt : code, contenu et poids, statut. */
function ligneColis(contexte, unite, { ailleurs = false } = {}) {
  const barre = unite.statut === 'manquant' && !ailleurs;
  const detail = detailColis(unite);
  return el('button', {
    type: 'button',
    className: `lv-row co-colis${ailleurs ? ' is-ailleurs' : ''}`,
    on: { click: () => ouvrirFeuilleColis(contexte, unite) },
  }, [
    el('span', { className: 'lv-grow' }, [
      el('span', { className: `co-code co-bloc${barre ? ' lv-strike' : ''}`, text: unite.code }),
      detail ? el('span', { className: `lv-sub co-bloc${barre ? ' lv-strike' : ''}`, text: detail }) : null,
      unite.motif && !ailleurs
        ? el('span', { className: 'lv-sub co-bloc', text: unite.note ? `${unite.motif} · ${unite.note}` : unite.motif })
        : null,
    ]),
    ailleurs ? el('span', { className: 'lv-tag t-n', text: 'Autre camion' }) : tagColis(unite),
    iconeLv('chevron-droit', { taille: 13, couleur: '#8A8A8E' }),
  ]);
}

function blocColis(contexte) {
  const { arret, colisDuPoint, colisAutreCamion, redessiner: dessiner } = contexte;
  const frag = document.createDocumentFragment();
  const colis = colisDuPoint();
  frag.append(el('button', {
    type: 'button',
    className: 'lv-pill k co-pill co-fixe',
    on: {
      click: async () => {
        await ouvrirScannerSerie({
          titre: 'Remettre les colis',
          compteur: () => `${colisDuPoint().filter((u) => u.statut === 'livre').length} sur ${colisDuPoint().length}`,
          surCode: (code) => surCodeColis(contexte, code),
        });
        dessiner();
      },
    },
  }, [iconeLv('scanner', { taille: 20, couleur: '#fff', epaisseur: 2 }), document.createTextNode('Scanner un colis')]));
  frag.append(titreSection('COLIS DE L’ARRÊT', `${colis.filter((u) => u.statut === 'livre').length} remis sur ${colis.length}`));
  const carte = el('div', { className: 'lv-card co-carte' });
  if (colis.length === 0 && colisAutreCamion().length === 0) {
    carte.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun colis annoncé. Scannez les colis remis.' })]));
  }
  for (const unite of colis) carte.append(ligneColis(contexte, unite));
  // Colis chargés dans un autre camion : visibles en gris, ni exigés ni comptés.
  for (const unite of colisAutreCamion()) carte.append(ligneColis(contexte, unite, { ailleurs: true }));
  frag.append(carte);
  const consigne = String(arret.informations ?? '').trim();
  if (consigne) {
    frag.append(el('div', { className: 'lv-card co-attention' }, [
      iconeLv('alerte', { taille: 20, couleur: '#7A4A00' }),
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'co-attention__titre', text: consigne }),
        el('div', { className: 'lv-sub', text: 'Consigne du destinataire' }),
      ]),
    ]));
  }
  return frag;
}

/** Récapitulatif « COLIS » de la clôture. */
function tableauColis(contexte) {
  const { colisDuPoint } = contexte;
  const frag = document.createDocumentFragment();
  const colis = colisDuPoint();
  frag.append(titreSection('COLIS', 'Statut'));
  const carte = el('div', { className: 'lv-card co-carte' });
  for (const unite of colis) {
    carte.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-grow co-code', text: unite.code }), tagColis(unite)]));
  }
  carte.append(el('div', { className: 'lv-row co-total' }, [
    el('span', { className: 'lv-grow', text: 'Total remis' }),
    el('strong', { text: `${colis.filter((u) => u.statut === 'livre').length} sur ${colis.length}` }),
  ]));
  frag.append(carte);
  return frag;
}

/** Motif et note d'un colis, sur une ligne. */
function raisonColis(unite) {
  return [unite.motif, unite.note].filter(Boolean).join(' · ');
}

export default {
  type: 'scan_unites',

  satisfait(action, reponse, contexte) {
    const liste = contexte?.unites || [];
    if (action.mode === 'chargement') return liste.every((u) => u.statut !== 'attendu');
    if (!liste.some((u) => u.statut === 'livre')) return false;
    return liste.every((u) => {
      if (u.statut === 'manquant') return true;
      if (!STATUTS_FINAUX.has(u.statut)) return false;
      if (u.statut === 'refuse' || u.statut === 'avarie') {
        return Boolean(String(u.motif ?? '').trim() || String(u.note ?? '').trim());
      }
      return true;
    });
  },

  async charger(action, contexte) {
    await chargerUnites(contexte.tour, { attendre: contexte.attendre === true });
  },

  rendre(action, contexte) {
    return blocColis(contexte);
  },

  resumer(action, contexte) {
    return tableauColis(contexte);
  },

  /** Aucun colis remis et plus rien à traiter : le pied propose de déclarer un échec. */
  echecPropose(action, contexte) {
    const colis = contexte.colisDuPoint();
    const aucun = colis.length > 0 && !colis.some((u) => u.statut === 'livre')
      && colis.every((u) => u.statut !== 'attendu' && u.statut !== 'charge');
    return aucun ? 'Aucun colis remis · déclarer un échec' : null;
  },

  /** Libellé du bouton tant que des colis restent à traiter. */
  libelleRestant(action, contexte) {
    const restants = contexte.colisDuPoint().filter((u) => u.statut === 'attendu' || u.statut === 'charge').length;
    return restants > 0 ? `${restants} colis à traiter` : null;
  },

  /** Chargement au dépôt : progression, pointage et colis rangés par arrêt. */
  vueChargement(action, contexte) {
    const { tour: liveTour, stops, ch, arretsOuverts, photos, sauver, redessiner: dessiner } = contexte;
    // Comptés et exigés ; les colis d'un autre camion restent affichés et scannables.
    const colisDe = (stop) => unitesDuPoint(liveTour, stop.placeId).filter((u) => colisConcerne(u, stop.id));
    const colisAffiches = (stop) => unitesDuPoint(liveTour, stop.placeId).filter((u) => u.autre_camion || colisConcerne(u, stop.id));
    const tousLesColis = () => [...new Set(stops.flatMap(colisDe))];
    const sauverColis = async () => {
      ch.unites = unitesPourEnvoi(liveTour, { chargement: true });
      await sauver();
    };

    const pointerColis = async (unite, statut) => {
      await majUnite(liveTour, unite, { statut });
      await sauverColis();
      dessiner();
    };

    const compteurColis = () => {
      const liste = tousLesColis();
      return `${liste.filter((u) => u.statut !== 'attendu' && u.statut !== 'manquant').length} sur ${liste.length}`;
    };

    const scannerColis = async () => {
      await ouvrirScannerSerie({
        titre: 'Scanner les colis',
        compteur: compteurColis,
        surCode: async (code) => {
          const stop = stops.find((s) => unitesDuPoint(liveTour, s.placeId).some((u) => u.code === code));
          if (!stop) {
            return { ton: 'erreur', titre: 'Pas dans votre tournée', actions: [{ libelle: 'Scanner un autre colis', principal: true }] };
          }
          const unite = unitesDuPoint(liveTour, stop.placeId).find((u) => u.code === code);
          const lieu = `Arrêt ${stops.indexOf(stop) + 1} · ${stop.nom || stop.label || ''}`;
          if (!unite.autre_camion && unite.statut !== 'attendu' && unite.statut !== 'manquant') {
            return { ton: 'alerte', titre: 'Déjà chargé', detail: lieu, pastille: 'deja' };
          }
          await majUnite(liveTour, unite, { statut: 'charge' });
          await sauverColis();
          return { ton: 'ok', titre: 'Chargé', detail: lieu };
        },
      });
      dessiner();
    };

    const colisCharge = (u) => u.statut !== 'attendu' && u.statut !== 'manquant';

    const marquerRestantsManquants = async (restants, texte) => {
      const oui = await confirmerAction({ titre: `${texte} ?`, texte: 'Vous pourrez encore les pointer chargés.', labelConfirmer: 'Marquer manquants' });
      if (!oui) return;
      for (const unite of restants) await majUnite(liveTour, unite, { statut: 'manquant' });
      await sauverColis();
      dessiner();
    };

    /** Carte de progression : nombre chargé, barre, boutons « Scanner » et « Photo ». */
    const carteProgression = () => {
      const liste = tousLesColis();
      const charges = liste.filter(colisCharge).length;
      const part = liste.length > 0 ? Math.round((charges / liste.length) * 100) : 0;
      const barre = el('i');
      barre.style.width = `${part}%`;
      const vide = liste.length === 0 && stops.every((s) => colisAffiches(s).length === 0);
      return el('div', { className: 'lv-card co-carte co-prog' }, [
        el('div', { className: 'co-prog__nb', attrs: { role: 'status' } }, [
          el('strong', { text: String(charges) }),
          el('span', { text: `sur ${liste.length} colis chargés` }),
        ]),
        el('div', { className: 'co-barre', attrs: { 'aria-hidden': 'true' } }, [barre]),
        vide ? el('p', { className: 'lv-sub co-vide', text: 'Aucun colis annoncé. Vous pourrez les scanner à chaque arrêt.' }) : null,
        el('div', { className: 'co-duo' }, [
          vide ? null : el('button', {
            type: 'button', className: 'lv-pill k co-pill', on: { click: () => void scannerColis() },
          }, [iconeLv('scanner', { taille: 20, couleur: '#fff', epaisseur: 2 }), document.createTextNode('Scanner les colis')]),
          photos.nombre > 0 ? el('button', {
            type: 'button', className: `lv-pill w co-pill${vide ? '' : ' co-pill--photo'}`, on: { click: () => photos.ouvrir() },
          }, [iconeLv('camera', { taille: 19, couleur: '#1C1C1E', epaisseur: 2 }), document.createTextNode(photos.prises > 0 ? `Photo · ${photos.prises}` : 'Photo')]) : null,
        ].filter(Boolean)),
      ].filter(Boolean));
    };

    /** Colis par arrêt, du dernier au premier (ordre de rangement). */
    const listeParArret = () => {
      const carte = el('div', { className: 'lv-card co-carte' });
      [...stops].reverse().forEach((stop) => {
        const colis = colisDe(stop);
        const affiches = colisAffiches(stop);
        if (affiches.length === 0) return;
        const faits = colis.filter(colisCharge).length;
        const complet = faits === colis.length;
        const ouvert = arretsOuverts.has(stop.id);
        carte.append(el('button', {
          type: 'button',
          className: 'lv-row co-ligne',
          attrs: { 'aria-expanded': String(ouvert) },
          on: {
            click: () => {
              if (ouvert) arretsOuverts.delete(stop.id); else arretsOuverts.add(stop.id);
              dessiner();
            },
          },
        }, [
          el('span', { className: `co-num${complet ? ' is-ok' : ''}`, text: String(stops.indexOf(stop) + 1) }),
          el('span', { className: 'lv-grow lv-ttl', text: stop.nom || stop.label || '' }),
          el('span', { className: `lv-tag ${complet ? 't-g' : (faits > 0 ? 't-o' : 't-n')}`, text: `${faits} sur ${colis.length}` }),
        ]));
        if (!ouvert) return;
        for (const unite of affiches) {
          const etat = LIBELLES_STATUT[unite.statut] ?? LIBELLES_STATUT.attendu;
          const detail = detailColis(unite);
          carte.append(el('button', {
            type: 'button',
            className: `lv-row co-ligne co-ligne--colis${unite.autre_camion ? ' is-ailleurs' : ''}`,
            attrs: { 'aria-label': `Colis ${unite.code} : ${unite.autre_camion ? 'Autre camion' : etat.texte}. Changer le statut` },
            on: { click: () => void pointerColis(unite, unite.statut === 'charge' && !unite.autre_camion ? 'manquant' : 'charge') },
          }, [
            el('div', { className: 'lv-grow' }, [
              el('div', { className: 'co-code', text: unite.code }),
              detail ? el('div', { className: 'lv-sub', text: detail }) : null,
            ]),
            unite.autre_camion
              ? el('span', { className: 'lv-tag t-n', text: 'Autre camion' })
              : el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte }),
          ]));
        }
      });
      return carte;
    };

    const liste = tousLesColis();
    const manquants = liste.filter((u) => u.statut === 'attendu').length;
    const aPointer = liste.filter((u) => u.statut === 'attendu');
    return {
      cle: 'colis',
      unites: liste,
      complet: manquants === 0,
      reste: manquants > 0 ? `${manquants} colis à pointer` : null,
      avant: () => {
        const nodes = [
          carteProgression(),
          el('p', { className: 'lv-sub co-note', text: 'Validez le chargement pour débloquer la navigation.' }),
        ];
        if (stops.some((s) => colisAffiches(s).length > 0)) {
          nodes.push(el('div', { className: 'co-titre' }, [
            el('span', { text: 'COLIS PAR ARRÊT' }),
            el('span', { text: 'Dernier arrêt au fond du camion' }),
          ]), listeParArret());
        }
        return nodes;
      },
      pied: () => {
        if (aPointer.length === 0) return null;
        const nb = aPointer.length;
        const texte = nb > 1 ? `Marquer les ${nb} restants manquants` : 'Marquer le colis restant manquant';
        return el('button', {
          type: 'button', className: 'co-lien', text: texte,
          on: { click: () => void marquerRestantsManquants(aPointer, texte) },
        });
      },
      libelleValider: aPointer.length > 0 ? `Valider · ${aPointer.length} colis à pointer` : null,
      /** Ouvre le premier arrêt (le dernier à livrer) qui a encore un colis à pointer. */
      montrerManque: () => {
        const premier = [...stops].reverse().find((s) => colisDe(s).some((u) => u.statut === 'attendu'));
        if (!premier) return false;
        arretsOuverts.add(premier.id);
        dessiner();
        return true;
      },
    };
  },

  /** Les colis partent avec la livraison. */
  avantCloture(action, contexte) {
    const { liv, tour, arret } = contexte;
    liv.unites = unitesPourEnvoi(tour, { lieuId: arret.placeId, arretId: arret.id });
  },


  /** Colis sur la fiche : téléphone, bureau ou PDF. */
  fiche(action, donnees, support) {
    if (support === 'remise') return null;
    const { unites, remise } = donnees;
    if (support === 'telephone') {
      const carteColis = el('div', { className: 'lv-card co-carte' });
      if (unites.length === 0) {
        carteColis.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun colis' })]));
      }
      for (const u of unites) {
        const etat = LIBELLES_STATUT[u.statut] ?? LIBELLES_STATUT.attendu;
        const raison = raisonColis(u);
        carteColis.append(el('div', { className: 'lv-row' }, [
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'co-code', text: u.code }),
            u.libelle ? el('div', { className: 'lv-sub', text: u.libelle }) : null,
            raison ? el('div', { className: 'lv-sub', text: raison }) : null,
          ]),
          el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte }),
        ]));
      }
      const frag = document.createDocumentFragment();
      frag.append(el('div', { className: 'co-titre' }, [el('span', { text: 'COLIS' })]), carteColis);
      return frag;
    }
    if (support === 'bureau') {
      const lignesColis = unites.map((u) => {
        const etat = LIBELLES_STATUT[u.statut] ?? LIBELLES_STATUT.attendu;
        const raison = raisonColis(u);
        return el('tr', {}, [
          el('td', { className: 'co-code', text: u.code }),
          el('td', { text: u.libelle || '—' }),
          el('td', {}, [
            el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte }),
            raison ? el('div', { className: 'co-fb__motif', text: raison }) : null,
          ]),
        ]);
      });
      if (lignesColis.length === 0) lignesColis.push(el('tr', {}, [el('td', { text: 'Aucun colis', attrs: { colspan: '3' } })]));
      return el('div', { className: 'lv-card co-fb__table' }, [el('table', {}, [
        el('thead', {}, [el('tr', {}, ['Colis', 'Contenu', 'Statut'].map((texte) => el('th', { text: texte, attrs: { scope: 'col' } })))]),
        el('tbody', {}, lignesColis),
      ])]);
    }
    const frag = document.createDocumentFragment();
    const corpsImpression = frag;
    corpsImpression.append(
      el('div', { className: 'imp-sec-head' }, [
        el('h2', { text: 'Colis' }),
        remise.mode ? el('span', { className: 'imp-sec-sub', text: [remise.mode, remise.precision].filter(Boolean).join(' · ') }) : null,
      ]),
      el('table', { className: 'imp-tbl' }, [
        el('thead', {}, [el('tr', {}, ['Code', 'Contenu', 'Statut', 'Motif'].map((t) => el('th', { text: t })))]),
        el('tbody', {}, unites.map((u) => el('tr', {}, [
          el('td', { className: 'imp-cb', text: u.code }),
          el('td', { text: u.libelle || '—' }),
          el('td', { text: (LIBELLES_STATUT[u.statut] ?? LIBELLES_STATUT.attendu).texte }),
          el('td', { text: raisonColis(u) }),
        ]))),
      ]),
    );
    return frag;
  },
};
