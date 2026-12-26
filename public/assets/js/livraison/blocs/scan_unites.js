// Bloc « scan_unites » : colis à charger ou à remettre.

import { el } from '../../ui/dom.js';
import { accord, activiteCourante, activiteDeDefinition, estSensCollecte, estUniteFaite, majuscule, motUnite, statutFait, uniteActivite } from '../../activite-config.js';
import { rendreEnlevement } from './enlevement-ui.js';
import {
  bacSaisi, etiquettePlage, motifRefus, noterRefusAutomatiques, oublierRefusAutomatique, refusAutomatiques,
  tagZone, texteRefus, zonesDe,
} from '../zones.js';
import { show } from '../../ui/island.js';
import { signalerUn } from '../signalements.js';
import { actionSurveillee, oublierSurveille, ouvrirBacSurveille } from './remise_surveillee.js';
import { confirmerAction, enteteFeuille, fermerFeuille, iconeLv, ouvrirFeuille } from '../ui.js';
import { ouvrirScannerSerie } from '../scan.js';
import {
  MOTIFS_AVEC_RAISON, ajouterUnite, chargerUnites, chercherParCode, completerUnite, detailColis,
  etatStatut, majUnite, resoudreCode, unitesDuPoint, unitesPourEnvoi, unitesRetireesPourEnvoi, colisConcerne, chargeUtile,
} from '../unites.js';
import { codeCourt } from '../sscc.js';
import { etatUniteCollecte } from '../code-collecte.js';
import { actionReserves, ouvrirReserve, reserveDe, retirerReserve } from './reserves.js';
import { nomArret } from '../../v11.js';
import { ligneRadio, titreSection } from './commun.js';

const STATUTS_FINAUX = new Set(['livre', 'refuse', 'avarie', 'retour']);

// Les mots de l'activité : « colis », « bac », ou ceux du brouillon / de la livraison personnalisée.
const actDe = (contexte) => activiteDeDefinition(contexte?.def);
const mot = (n = 1, act = activiteCourante()) => motUnite(n, act);
const Mot = (act = activiteCourante()) => majuscule(motUnite(1, act));

const sauverColis = (contexte) => contexte.sauverColis();

/** Code à l'écran : court pour une palette, sauf si deux de la liste finissent pareil. */
const codeAffiche = (unite, liste, definition) => (uniteActivite(definition).nature === 'palette'
  ? codeCourt(unite.code, (liste ?? []).map((u) => u.code)) : unite.code);

/** « 610 kg » : total des unités, chaîne vide si aucun poids n'est connu. */
function poidsTotal(liste) {
  const grammes = liste.reduce((somme, u) => somme + (Number(u.poids_g) || 0), 0);
  return grammes > 0 ? `${Math.round(grammes / 1000).toLocaleString('fr-FR')} kg` : '';
}

/** « 5 remis sur 6 » ou « 2 livrées sur 2 » ; avec les poids : « 5 sur 6 · 2 345 kg ». */
function bilanRemis(liste, act = activiteCourante()) {
  const remis = liste.filter((u) => estUniteFaite(u, act));
  if (!uniteActivite(act).poids) {
    const motFait = remis.length > 1 ? accord('remis', 'livrées', act) : accord('remis', 'livrée', act);
    return `${remis.length} ${motFait} sur ${liste.length}`;
  }
  return [`${remis.length} sur ${liste.length}`, poidsTotal(remis)].filter(Boolean).join(' · ');
}

/** Un bac surveillé ne devient « Remis » que par sa propre remise signée. */
const aSigner = (contexte, unite) => Boolean(unite.surveille && actionSurveillee(contexte.etape));

/** Décision de l'étape A qui interdit la remise de ce bac, ou null. */
const refusDe = (contexte, unite) => motifRefus(contexte.def, contexte.liv.reponses, unite);

async function changerColis(contexte, unite, champs) {
  const { tour, arret, redessiner: dessiner } = contexte;
  if (champs.statut === 'livre' && refusDe(contexte, unite)) return;
  if (champs.statut === 'livre' && unite.statut !== 'livre' && aSigner(contexte, unite)) {
    ouvrirBacSurveille(contexte, unite);
    return;
  }
  if (champs.statut !== 'livre' && unite.surveille) await oublierSurveille(contexte, unite);
  if (champs.statut !== unite.statut || (champs.motif ?? null) !== (unite.motif ?? null)) oublierRefusAutomatique(contexte.liv, unite.code);
  if (contexte.modeEssai) Object.assign(unite, champs, { arret_id: arret.id });
  else await majUnite(tour, unite, { ...champs, arret_id: arret.id });
  await sauverColis(contexte);
  dessiner();
}

function tagColis(unite, contexte = null, act = actDe(contexte)) {
  // « Chargé » ou « attendu » = encore à remettre sur cette feuille.
  if (unite.statut === 'attendu' || unite.statut === 'charge') {
    return el('span', { className: 'lv-tag t-n', text: uniteActivite(act).a_remettre ?? 'À remettre' });
  }
  // « Avec réserve » est un affichage : la palette reste livrée.
  if (unite.statut === 'livre' && contexte && reserveDe(contexte, unite)) return el('span', { className: 'lv-tag t-o', text: 'Avec réserve' });
  const etat = etatStatut(unite.statut, act);
  return el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte });
}

/** Lecture d'un code pendant la remise. */
async function surCodeColis(contexte, brut) {
  const { tour, arret, nomDuPoint } = contexte;
  const act = actDe(contexte);
  const code = resoudreCode(tour, brut);
  const stops = tour?.stops ?? [];
  const lieuArret = () => `Arrêt ${stops.findIndex((s) => s.id === arret.id) + 1} · ${nomDuPoint}`;
  const unite = chercherParCode(tour, code);
  if (unite && (unite.lieu_id === arret.placeId || unite.arret_id === arret.id)) {
    if (unite.statut === 'livre') return { ton: 'alerte', titre: `Déjà ${etatStatut('livre', act).texte.toLocaleLowerCase('fr-FR')}`, detail: lieuArret(), pastille: 'deja' };
    const refus = refusDe(contexte, unite);
    if (refus) return { ton: 'erreur', titre: `${Mot(act)} ${accord('refusé', 'refusée', act)}`, detail: texteRefus(refus) };
    // La série se ferme et la remise du bac surveillé s'ouvre.
    if (aSigner(contexte, unite)) {
      contexte.etat.surveilleAOuvrir = unite;
      return { ton: 'ok', titre: 'Bac surveillé', fermer: true };
    }
    oublierRefusAutomatique(contexte.liv, unite.code);
    if (contexte.modeEssai) Object.assign(unite, { statut: 'livre', arret_id: arret.id });
    else await majUnite(tour, unite, { statut: 'livre', arret_id: arret.id });
    // Rescannée après « Manquante » : la réserve d'absence n'a plus d'objet.
    if (reserveDe(contexte, unite)?.absente) await retirerReserve(contexte, unite);
    await sauverColis(contexte);
    return { ton: 'ok', titre: etatStatut('livre', act).texte, detail: lieuArret() };
  }
  if (unite?.lieu_id) {
    const index = stops.findIndex((s) => s.placeId === unite.lieu_id);
    const autre = stops[index];
    return {
      ton: 'erreur',
      titre: 'Pas pour cet arrêt',
      detail: autre ? `Arrêt ${index + 1} · ${nomArret(autre).nom}` : `${accord('Ce', 'Cette', act)} ${mot(1, act)} est pour un autre point`,
      actions: [{ libelle: `Scanner ${accord('un autre', 'une autre', act)} ${mot(1, act)}`, principal: true }],
    };
  }
  const inconnu = { ton: 'alerte', titre: `${Mot(act)} ${accord('inconnu', 'inconnue', act)}`, detail: 'Absent de votre liste du jour', pastille: 'inconnu' };
  if (!arret.placeId) return { ...inconnu, actions: [{ libelle: 'Rescanner', principal: true }] };
  return {
    ...inconnu,
    actions: [
      { libelle: 'Rescanner' },
      {
        libelle: 'Ajouter à cet arrêt',
        principal: true,
        onClick: async () => {
          const zones = zonesDe(contexte.def).filter((z) => z.actif);
          const ajouter = async (zone, surveille) => {
            // Zone refusée à l'étape A : le bac entre refusé, et se rétablit avec la correction.
            const refus = refusDe(contexte, { code, zone });
            // Un bac surveillé ajouté reste « à remettre » jusqu'à sa signature.
            const statut = refus ? 'refuse' : surveille ? 'charge' : 'livre';
            await ajouterUnite(tour, { code, lieuId: arret.placeId, statut, motif: refus, arretId: arret.id, zone, surveille });
            if (refus) noterRefusAutomatiques(contexte.liv, [...refusAutomatiques(contexte.liv.reponses), code]);
            await sauverColis(contexte);
            contexte.redessiner();
            if (refus) return { ton: 'erreur', titre: `${Mot(act)} ${accord('refusé', 'refusée', act)}`, detail: texteRefus(refus) };
            return { ton: 'ok', titre: surveille ? 'Ajouté · à signer' : accord('Ajouté et remis', 'Ajoutée et livrée', act), detail: lieuArret() };
          };
          if (!zones.length) return ajouter(null, false);
          // Zone puis « Bac surveillé » : une zone non relevée rouvre le contrôle, sans rien effacer.
          return {
            ton: 'alerte', titre: `Zone ${accord('du', 'de la', act)} ${mot(1, act)} ?`, pastille: 'inconnu',
            actions: zones.map((z) => ({
              libelle: `${z.libelle} · ${etiquettePlage(z)}`,
              onClick: async () => ({
                ton: 'alerte', titre: 'Bac surveillé ?', pastille: 'inconnu',
                actions: [
                  { libelle: 'Non', principal: true, onClick: () => ajouter(z.code, false) },
                  { libelle: 'Oui', onClick: () => ajouter(z.code, true) },
                ],
              }),
            })),
          };
        },
      },
    ],
  };
}

/** Feuille d'un colis : un appui choisit, « Enregistrer » applique. */
function ouvrirFeuilleColis(contexte, unite) {
  const { cfg, nomDuPoint } = contexte;
  const act = actDe(contexte);
  // Motifs actifs de l'entreprise ; un cache d'avant 1.7.0.1 les tirait de l'activité.
  const actifs = cfg?.modules ? cfg.motifs_bl : act.motifs_bl;
  const motifs = actifs?.length
    ? actifs
    : ['Refusé par le destinataire', 'Emballage abîmé', 'Erreur de commande', 'Autre'];
  const avecReserves = Boolean(actionReserves(contexte.etape));
  const reserve = avecReserves ? reserveDe(contexte, unite) : null;
  const statuts = avecReserves ? [
    ['livre', etatStatut('livre', act).texte, null],
    ['reserve', `${etatStatut('livre', act).texte} avec réserve`, 'Type, description et photo'],
    ['refuse', etatStatut('refuse', act).texte, 'Par le destinataire'],
    ['manquant', etatStatut('manquant', act).texte, uniteActivite(act).nature === 'palette' ? 'Palette entière absente' : accord('Absent du camion', 'Absente du camion', act)],
    ['retour', 'À ramener', accord('Pas remis aujourd’hui', 'Pas livrée aujourd’hui', act)],
  ] : [
    ['livre', etatStatut('livre', act).texte, null], ['refuse', etatStatut('refuse', act).texte, 'Par le destinataire'],
    ['avarie', etatStatut('avarie', act).texte, null], ['retour', 'À ramener', accord('Pas remis aujourd’hui', 'Pas livrée aujourd’hui', act)],
  ];
  const corps = el('div', { className: 'lv-body' });
  const pied = el('div', { className: 'lv-foot' });
  let modale = null;
  const refus = refusDe(contexte, unite);
  const actuel = unite.statut === 'livre' && reserve ? 'reserve' : unite.statut;
  let choisi = statuts.some(([s]) => s === actuel && !(refus && s === 'livre')) ? actuel : null;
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
        if (choisi === 'reserve' || (avecReserves && choisi === 'manquant')) {
          fermerFeuille(modale);
          const absente = choisi === 'manquant';
          // Croix sur la feuille de réserve : la palette garde son statut.
          if (await ouvrirReserve(contexte, unite, { absente })) {
            await changerColis(contexte, unite, { statut: absente ? 'manquant' : 'livre' });
          }
          return;
        }
        // Remise sans réserve, refus ou retour : la réserve et sa photo disparaissent.
        if (avecReserves) await retirerReserve(contexte, unite);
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
      const bloque = Boolean(refus) && (statut === 'livre' || statut === 'reserve');
      carte.append(ligneRadio(libelle, bloque ? texteRefus(refus) : detail, choisi === statut, () => {
        choisi = statut;
        rendre();
      }, bloque));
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
  const titre = `${Mot(act)} ${codeAffiche(unite, contexte.colisDuPoint(), act)}`;
  modale = ouvrirFeuille([
    enteteFeuille(titre, { fermer: () => modale && fermerFeuille(modale) }),
    corps,
    pied,
  ], { label: titre, fermable: true });
  modale.sheet.classList.add('co-feuille');
}

/** Ligne d'un colis de l'arrêt : code, contenu et poids, statut. */
function ligneColis(contexte, unite, { ailleurs = false } = {}) {
  const act = actDe(contexte);
  const barre = unite.statut === 'manquant' && !ailleurs;
  const detail = detailColis(unite);
  const reserve = !ailleurs && actionReserves(contexte.etape) ? reserveDe(contexte, unite) : null;
  return el('button', {
    type: 'button',
    className: `lv-row co-colis${ailleurs ? ' is-ailleurs' : ''}`,
    on: { click: () => ouvrirFeuilleColis(contexte, unite) },
  }, [
    el('span', { className: 'lv-grow' }, [
      el('span', { className: `co-code co-bloc${barre ? ' lv-strike' : ''}`, text: codeAffiche(unite, [...contexte.colisDuPoint(), ...contexte.colisAutreCamion()], act) }),
      detail ? el('span', { className: `lv-sub co-bloc${barre ? ' lv-strike' : ''}`, text: detail }) : null,
      unite.motif && !ailleurs
        ? el('span', { className: 'lv-sub co-bloc', text: unite.note ? `${unite.motif} · ${unite.note}` : unite.motif })
        : null,
      reserve ? el('span', { className: 'co-bloc pa-motif', text: `${reserve.libelle} · ${reserve.description}` }) : null,
    ]),
    tagZone(contexte.def, unite),
    ailleurs ? el('span', { className: 'lv-tag t-n', text: 'Autre camion' }) : tagColis(unite, contexte, act),
    iconeLv('chevron-droit', { taille: 13, couleur: '#8A8A8E' }),
  ]);
}

function blocColis(contexte) {
  const { arret, colisDuPoint, colisAutreCamion, redessiner: dessiner } = contexte;
  const act = actDe(contexte);
  const frag = document.createDocumentFragment();
  const colis = colisDuPoint();
  frag.append(el('button', {
    type: 'button',
    className: 'lv-pill k co-pill co-fixe',
    on: {
      click: async () => {
        contexte.etat.surveilleAOuvrir = null;
        await ouvrirScannerSerie({
          titre: `${accord('Remettre', 'Scanner', act)} les ${mot(2, act)}`,
          compteur: () => `${colisDuPoint().filter((u) => u.statut === 'livre').length} sur ${colisDuPoint().length}`,
          surCode: (code) => surCodeColis(contexte, code),
        });
        dessiner();
        if (contexte.etat.surveilleAOuvrir) ouvrirBacSurveille(contexte, contexte.etat.surveilleAOuvrir);
      },
    },
  }, [iconeLv('scanner', { taille: 20, couleur: '#fff', epaisseur: 2 }), document.createTextNode(`Scanner ${accord('un', 'une', act)} ${mot(1, act)}`)]));
  frag.append(titreSection(`${mot(2, act).toLocaleUpperCase('fr-FR')} DE L’ARRÊT`, bilanRemis(colis, act)));
  const carte = el('div', { className: 'lv-card co-carte' });
  if (colis.length === 0 && colisAutreCamion().length === 0) {
    carte.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: `${accord('Aucun', 'Aucune', act)} ${mot(1, act)} ${accord('annoncé', 'annoncée', act)}. Scannez les ${mot(2, act)} ${accord('remis', 'livrées', act)}.` })]));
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
  const act = actDe(contexte);
  const frag = document.createDocumentFragment();
  const colis = colisDuPoint();
  frag.append(titreSection(mot(2, act).toLocaleUpperCase('fr-FR'), zonesDe(contexte.def).length || uniteActivite(act).poids
    ? bilanRemis(colis, act) : 'Statut'));
  const carte = el('div', { className: 'lv-card co-carte' });
  for (const unite of colis) {
    carte.append(el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow co-code', text: codeAffiche(unite, colis, act) }),
      tagZone(contexte.def, unite),
      unite.surveille && unite.statut === 'livre' ? el('span', { className: 'lv-sub', text: 'Signé à part' })
        : tagColis(unite, actionReserves(contexte.etape) ? contexte : null, act),
    ]));
  }
  if (!zonesDe(contexte.def).length) carte.append(el('div', { className: 'lv-row co-total' }, [
    el('span', { className: 'lv-grow', text: `Total ${accord('remis', 'livré', act)}` }),
    el('strong', { text: `${colis.filter((u) => u.statut === 'livre').length} sur ${colis.length}` }),
  ]));
  frag.append(carte);
  return frag;
}

/** Motif et note d'un colis, sur une ligne. */
function raisonColis(unite) {
  return [unite.motif, unite.note].filter(Boolean).join(' · ');
}

/** Fiche d'une activité à zones : Bac, Zone, Scellé, Statut (téléphone, bureau et PDF). */
function tableauBacs(definition, unites, support, titre) {
  const scelle = (u) => {
    const etat = u.scelle_arrivee ?? u.scelle_depart;
    return etat ? majuscule(etat) : '—';
  };
  const zone = (u) => {
    const z = zonesDe(definition).find((x) => x.code === u.zone);
    return [z ? etiquettePlage(z) : '—', u.surveille ? 'Surveillé' : null].filter(Boolean).join(' · ');
  };
  const statut = (u) => etatStatut(u.statut, definition);
  const remis = unites.filter((u) => u.statut === 'livre').length;
  const intacts = unites.every((u) => (u.scelle_arrivee ?? u.scelle_depart ?? 'intact') === 'intact');
  const resume = `${remis} remis${intacts ? ' · scellés intacts' : ''}`;
  const corps = () => el('tbody', {}, unites.map((u) => el('tr', {}, [
    el('td', { className: support === 'pdf' ? 'imp-cb' : 'co-code', text: u.code }),
    el('td', { text: zone(u) }),
    el('td', { text: scelle(u) }),
    el('td', { text: [statut(u).texte, raisonColis(u)].filter(Boolean).join(' · ') }),
  ])));
  const tete = () => el('thead', {}, [el('tr', {}, ['Bac', 'Zone', 'Scellé', 'Statut'].map((t) => el('th', { text: t, attrs: { scope: 'col' } })))]);
  const frag = document.createDocumentFragment();
  if (support === 'pdf') {
    frag.append(
      el('div', { className: 'imp-sec-head' }, [el('h2', { text: titre }), el('span', { className: 'imp-sec-sub', text: resume })]),
      el('table', { className: 'imp-tbl' }, [tete(), corps()]),
    );
    return frag;
  }
  if (support === 'bureau') return el('div', { className: 'lv-card co-fb__table' }, [el('table', {}, [tete(), corps()])]);
  frag.append(
    el('div', { className: 'co-titre' }, [el('span', { text: titre.toLocaleUpperCase('fr-FR') }), el('span', { text: resume })]),
    el('div', { className: 'lv-card co-carte' }, unites.map((u) => el('div', { className: 'lv-row' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'co-code', text: u.code }),
        raisonColis(u) || (u.scelle_arrivee ?? u.scelle_depart ?? 'intact') !== 'intact'
          ? el('div', { className: 'lv-sub', text: [raisonColis(u), `Scellé ${scelle(u).toLocaleLowerCase('fr-FR')}`].filter(Boolean).join(' · ') }) : null,
      ]),
      tagZone(definition, u),
      el('span', { className: `lv-tag ${statut(u).ton}`, text: statut(u).texte }),
    ]))),
  );
  return frag;
}

export default {
  type: 'scan_unites',

  satisfait(action, reponse, contexte) {
    const liste = contexte?.unites || [];
    if (action.mode === 'chargement') return liste.every((u) => u.statut !== 'attendu');
    if (action.mode === 'depot') {
      return liste.filter((u) => u.statut === 'collecte').every((u) => ['decharge', 'remis_tiers', 'introuvable'].includes(u.depot_etat));
    }
    if (action.mode === 'enlevement') {
      return liste.some((u) => u.statut === 'collecte') && liste.every((u) => u.statut === 'collecte' || u.statut === 'manquant');
    }
    if (!liste.some((u) => estUniteFaite(u))) return false;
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
    await chargerUnites(contexte.tour, { attendre: contexte.attendre === true, forcer: true });
  },

  rendre(action, contexte) {
    if (action.mode === 'enlevement') return rendreEnlevement(action, contexte, { sauverColis });
    return blocColis(contexte);
  },

  resumer(action, contexte) {
    return tableauColis(contexte);
  },

  /** Aucun colis remis et plus rien à traiter : le pied propose de déclarer un échec. */
  echecPropose(action, contexte) {
    if (action.mode === 'chargement' || action.mode === 'depot') return null;
    const act = actDe(contexte);
    const colis = contexte.colisDuPoint();
    const aucun = colis.length > 0 && !colis.some((u) => estUniteFaite(u, act))
      && colis.every((u) => u.statut !== 'attendu' && u.statut !== 'charge');
    if (!aucun) return null;
    if (action.mode === 'enlevement') return 'Aucune unité enlevée · déclarer un échec';
    return `${accord('Aucun', 'Aucune', act)} ${mot(1, act)} ${accord('remis', 'livrée', act)} · déclarer un échec`;
  },

  /** Libellé du bouton tant que des colis restent à traiter. */
  libelleRestant(action, contexte) {
    const act = actDe(contexte);
    const restants = contexte.colisDuPoint().filter((u) => u.statut === 'attendu' || u.statut === 'charge').length;
    return restants > 0 ? `${restants} ${mot(restants, act)} à traiter` : null;
  },

  libelleManque(action, contexte) {
    return action.mode === 'chargement' ? null : this.libelleRestant(action, contexte);
  },

  /** Chargement au dépôt : progression, pointage et colis rangés par arrêt. */
  vueChargement(action, contexte) {
    const { tour: liveTour, stops, ch, arretsOuverts, photos, sauver, redessiner: dessiner, def } = contexte;
    const zones = zonesDe(def).filter((z) => z.actif);
    // Comptés et exigés ; les colis d'un autre camion restent affichés et scannables.
    const colisDe = (stop) => unitesDuPoint(liveTour, stop.placeId).filter((u) => colisConcerne(u, stop.id));
    const colisAffiches = (stop) => unitesDuPoint(liveTour, stop.placeId).filter((u) => u.autre_camion || colisConcerne(u, stop.id));
    const tousLesColis = () => [...new Set(stops.flatMap(colisDe))];
    const sauverColis = async () => {
      ch.unites = unitesPourEnvoi(liveTour, { chargement: true });
      await sauver();
    };

    const champsCharge = (unite) => (zones.length ? { statut: 'charge', scelle_depart: unite.scelle_depart ?? 'intact' } : { statut: 'charge' });

    const porteurDe = (unite) => bacSaisi(ch.scelles, unite);
    /** Laissé au dépôt pour son scellé : il ne se charge qu'avec une nouvelle décision. */
    const laisseAuDepot = (unite) => unite.statut === 'manquant' && porteurDe(unite)?.decision === 'laisse';

    /** « Scellé rompu ou absent » au dépôt : laisser le bac ou le charger avec signalement. */
    const ouvrirScelleDepart = (unite, arretId) => new Promise((resolve) => {
      let etat = unite.scelle_depart && unite.scelle_depart !== 'intact' ? unite.scelle_depart : 'rompu';
      let note = porteurDe(unite)?.note ?? '';
      let modale = null;
      let enCours = false; // un seul signalement, même au double appui
      const corps = el('div', { className: 'lv-body' });
      const enregistrerDecision = async (decision) => {
        ch.scelles = { ...(ch.scelles || {}) };
        const porteur = porteurDe(unite) ?? {};
        ch.scelles[unite.id] = porteur;
        Object.assign(porteur, { code: unite.code, decision, note: note.trim().slice(0, 200) });
        await majUnite(liveTour, unite, { statut: decision === 'laisse' ? 'manquant' : 'charge' });
        await completerUnite(liveTour, unite, { scelle_depart: etat });
        await signalerUn(porteur, true, {
          type: 'scelle', moment: 'chargement', tournee_id: liveTour.id, arret_id: arretId, livraison_id: null, chargement_id: ch.id,
          zone: unite.zone ?? null, zone_libelle: zones.find((z) => z.code === unite.zone)?.libelle ?? null,
          bacs: [unite.code], decision, note: porteur.note,
        }, liveTour.id);
        await sauverColis();
      };
      const decider = async (decision) => {
        if (enCours || !note.trim()) return;
        enCours = true;
        majBoutons();
        try {
          await enregistrerDecision(decision);
          fermerFeuille(modale);
        } catch {
          enCours = false;
          majBoutons();
          show({ icon: 'warning', title: 'Décision non enregistrée, recommencez.', duration: 4000 });
        }
      };
      const boutons = [['laisse', 'Laisser au dépôt', 'w'], ['accepte', 'Charger avec signalement', 'k']].map(([code, libelle, ton]) =>
        el('button', { type: 'button', className: `lv-pill ${ton} co-pill`, text: libelle, on: { click: () => void decider(code) } }));
      const majBoutons = () => boutons.forEach((b) => { b.disabled = enCours || !note.trim(); });
      const rendre = () => {
        const champ = el('input', { className: 'co-champ', attrs: { type: 'text', maxlength: '200' } });
        champ.value = note;
        champ.addEventListener('input', () => { note = champ.value; majBoutons(); });
        corps.replaceChildren(
          el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': 'État du scellé' } },
            [['rompu', 'Scellé rompu'], ['absent', 'Scellé absent']].map(([code, libelle]) =>
              ligneRadio(libelle, null, etat === code, () => { etat = code; rendre(); }))),
          el('label', { className: 'co-bloc' }, [titreSection('QUE S’EST-IL PASSÉ ?', 'Obligatoire'), champ]),
        );
        majBoutons();
      };
      rendre();
      const titre = `Scellé · ${unite.code}`;
      modale = ouvrirFeuille([
        enteteFeuille(titre, { fermer: () => fermerFeuille(modale) }),
        corps,
        el('div', { className: 'lv-foot co-pied' }, boutons),
      ], { label: titre, fermable: true, surFermer: () => resolve() });
      modale.sheet.classList.add('co-feuille');
    });

    const pointerColis = async (unite, statut) => {
      if (statut === 'charge' && laisseAuDepot(unite)) {
        await ouvrirScelleDepart(unite, stops.find((s) => s.placeId === unite.lieu_id)?.id ?? null);
        dessiner();
        return;
      }
      await majUnite(liveTour, unite, statut === 'charge' ? champsCharge(unite) : { statut });
      await sauverColis();
      dessiner();
    };

    const compteurColis = () => {
      const liste = tousLesColis();
      return `${liste.filter((u) => u.statut !== 'attendu' && u.statut !== 'manquant').length} sur ${liste.length}`;
    };

    const scannerColis = async () => {
      let scelle = null;
      await ouvrirScannerSerie({
        titre: `Scanner les ${mot(2)}`,
        compteur: compteurColis,
        surCode: async (brut) => {
          const code = resoudreCode(liveTour, brut);
          const stop = stops.find((s) => unitesDuPoint(liveTour, s.placeId).some((u) => u.code === code));
          if (!stop) {
            return { ton: 'erreur', titre: 'Pas dans votre tournée', actions: [{ libelle: `Scanner ${accord('un autre', 'une autre')} ${mot()}`, principal: true }] };
          }
          const unite = unitesDuPoint(liveTour, stop.placeId).find((u) => u.code === code);
          const lieu = `Arrêt ${stops.indexOf(stop) + 1} · ${stop.nom || stop.label || ''}`;
          if (!unite.autre_camion && unite.statut !== 'attendu' && unite.statut !== 'manquant') {
            return { ton: 'alerte', titre: `Déjà ${etatStatut('charge').texte.toLocaleLowerCase('fr-FR')}`, detail: lieu, pastille: 'deja' };
          }
          if (laisseAuDepot(unite)) {
            scelle = { unite, arretId: stop.id };
            return { ton: 'alerte', titre: 'Scellé à décider', detail: lieu, fermer: true };
          }
          await majUnite(liveTour, unite, champsCharge(unite));
          await sauverColis();
          const zone = zones.find((z) => z.code === unite.zone);
          if (!zone) {
            return {
              ton: 'ok', detail: lieu, titre: [etatStatut('charge').texte, poidsTotal([unite])].filter(Boolean).join(' · '),
              code: uniteActivite().nature === 'palette' && /^\d{18}$/.test(unite.code) ? `SSCC … ${codeCourt(unite.code)}` : null,
            };
          }
          return {
            ton: 'ok', titre: `Chargé · ${etiquettePlage(zone)}`, detail: lieu,
            secondaire: { libelle: 'Scellé rompu ou absent', onClick: async () => { scelle = { unite, arretId: stop.id }; return { fermer: true }; } },
          };
        },
      });
      dessiner();
      if (scelle) {
        await ouvrirScelleDepart(scelle.unite, scelle.arretId);
        dessiner();
        await scannerColis();
      }
    };

    const colisCharge = (u) => u.statut !== 'attendu' && u.statut !== 'manquant';

    const marquerRestantsManquants = async (restants, texte) => {
      const oui = await confirmerAction({ titre: `${texte} ?`, texte: `Vous pourrez encore les pointer ${accord('chargés', 'chargées')}.`, labelConfirmer: `Marquer ${accord('manquants', 'manquantes')}` });
      if (!oui) return;
      for (const unite of restants) await majUnite(liveTour, unite, { statut: 'manquant' });
      await sauverColis();
      dessiner();
    };

    /** Une tuile par zone et une « Surveillé » : chargés et température relevée. */
    const tuilesZones = (liste) => {
      const groupes = zones.map((z) => ({ titre: etiquettePlage(z), code: z.code, bacs: liste.filter((u) => !u.surveille && u.zone === z.code) }));
      groupes.push({ titre: 'Surveillé', code: null, bacs: liste.filter((u) => u.surveille) });
      return el('div', { className: 'ph-zones' }, groupes.filter((g) => g.bacs.length).map((g) => {
        const valeur = g.code ? ch.reponses?.[`temp_${g.code}`]?.valeur : null;
        return el('div', { className: 'ph-zone' }, [
          el('span', { className: 'ph-zone__titre', text: g.titre }),
          el('strong', { text: String(g.bacs.filter(colisCharge).length) }),
          el('span', { className: 'lv-sub', text: `sur ${g.bacs.length}` }),
          typeof valeur === 'number' ? el('span', { className: 'lv-sub', text: `${String(valeur).replace('.', ',')} °C` }) : null,
        ]);
      }));
    };

    /** Poids chargé, et charge utile du camion si le chauffeur en a une. */
    const bilanPoids = (liste) => {
      const charges = liste.filter(colisCharge);
      const grammes = charges.reduce((somme, u) => somme + (Number(u.poids_g) || 0), 0);
      const maximum = chargeUtile(liveTour);
      return {
        kilos: Math.round(grammes / 1000),
        maximum,
        depasse: Boolean(maximum) && grammes > maximum * 1000,
        sansPoids: liste.filter((u) => !Number(u.poids_g)).length,
      };
    };

    const lignesPoids = (liste) => {
      if (!uniteActivite().poids || liste.length === 0) return [];
      const { kilos, maximum, depasse, sansPoids } = bilanPoids(liste);
      return [
        el('div', { className: `pa-poids${depasse ? ' is-depasse' : ''}`, attrs: { role: 'status' } }, [
          el('span', { className: 'lv-sub lv-grow', text: 'Poids chargé' }),
          el('strong', { text: `${kilos.toLocaleString('fr-FR')} kg` }),
          maximum ? el('span', { className: 'lv-sub', text: `\u00a0sur ${maximum.toLocaleString('fr-FR')} kg` }) : null,
        ].filter(Boolean)),
        sansPoids > 0 ? el('p', { className: 'lv-sub pa-sanspoids', text: `${sansPoids} ${mot(sansPoids)} sans poids` }) : null,
      ].filter(Boolean);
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
          el('span', { text: uniteActivite().poids
            ? `sur ${liste.length} ${mot(liste.length)}`
            : `sur ${liste.length} ${mot(liste.length)} ${accord('chargés', 'chargées')}` }),
        ]),
        el('div', { className: 'co-barre', attrs: { 'aria-hidden': 'true' } }, [barre]),
        ...lignesPoids(liste),
        vide ? el('p', { className: 'lv-sub co-vide', text: `${accord('Aucun', 'Aucune')} ${mot()} ${accord('annoncé', 'annoncée')}. Vous pourrez les scanner à chaque arrêt.` }) : null,
        zones.length && !vide ? tuilesZones(liste) : null,
        el('div', { className: 'co-duo' }, [
          vide ? null : el('button', {
            type: 'button', className: 'lv-pill k co-pill', on: { click: () => void scannerColis() },
          }, [iconeLv('scanner', { taille: 20, couleur: '#fff', epaisseur: 2 }), document.createTextNode(`Scanner les ${mot(2)}`)]),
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
          const etat = etatStatut(unite.statut);
          const detail = detailColis(unite);
          const code = codeAffiche(unite, liste);
          carte.append(el('button', {
            type: 'button',
            className: `lv-row co-ligne co-ligne--colis${unite.autre_camion ? ' is-ailleurs' : ''}`,
            attrs: { 'aria-label': `${Mot()} ${code} : ${unite.autre_camion ? 'Autre camion' : etat.texte}. Changer le statut` },
            on: { click: () => void pointerColis(unite, unite.statut === 'charge' && !unite.autre_camion ? 'manquant' : 'charge') },
          }, [
            el('div', { className: 'lv-grow' }, [
              el('div', { className: 'co-code', text: code }),
              detail ? el('div', { className: 'lv-sub', text: detail }) : null,
              unite.scelle_depart && unite.scelle_depart !== 'intact' ? el('div', { className: 'lv-sub', text: `Scellé ${unite.scelle_depart}` }) : null,
            ]),
            tagZone(def, unite),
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
      reste: manquants > 0 ? `${manquants} ${mot(manquants)} à pointer` : null,
      avant: () => {
        return [
          carteProgression(),
          uniteActivite().poids ? null : el('p', { className: 'lv-sub co-note', text: 'Validez le chargement pour débloquer la navigation.' }),
        ].filter(Boolean);
      },
      // Après les autres cartes (« Camion ») : les colis rangés par arrêt.
      apres: () => (stops.some((s) => colisAffiches(s).length > 0) ? [el('div', { className: 'co-titre' }, [
        el('span', { text: `${mot(2).toLocaleUpperCase('fr-FR')} PAR ARRÊT` }),
        el('span', { text: uniteActivite().poids ? 'Dernier arrêt au fond' : 'Dernier arrêt au fond du camion' }),
      ]), listeParArret()] : []),
      pied: () => {
        if (aPointer.length === 0) return null;
        const nb = aPointer.length;
        const texte = nb > 1 ? `Marquer les ${nb} ${accord('restants manquants', 'restantes manquantes')}`
          : `Marquer ${accord('le', 'la')} ${mot()} ${accord('restant manquant', 'restante manquante')}`;
        return el('button', {
          type: 'button', className: 'co-lien', text: texte,
          on: { click: () => void marquerRestantsManquants(aPointer, texte) },
        });
      },
      libelleValider: aPointer.length > 0 ? `Valider · ${aPointer.length} ${mot(aPointer.length)} à pointer` : null,
      resteCourt: aPointer.length > 0 ? `${aPointer.length} ${mot(aPointer.length)}` : null,
      /** Au-dessus de la charge utile : on demande, sans bloquer. */
      confirmerValidation: () => {
        const { kilos, maximum, depasse } = bilanPoids(tousLesColis());
        if (!uniteActivite().poids || !depasse) return Promise.resolve(true);
        return confirmerAction({
          titre: 'Poids au-dessus du maximum',
          texte: `${kilos.toLocaleString('fr-FR')} kg chargés pour ${maximum.toLocaleString('fr-FR')} kg autorisés.`,
          labelConfirmer: 'Valider quand même',
          labelAnnuler: 'Vérifier',
        });
      },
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
    liv.unites_retirees = unitesRetireesPourEnvoi(tour);
  },


  /** Colis sur la fiche : téléphone, bureau ou PDF. */
  fiche(action, donnees, support) {
    if (support === 'remise') return null;
    const { unites, remise, definition, activite } = donnees;
    const titre = majuscule(motUnite(2, activite));
    if (zonesDe(definition).length) return tableauBacs(definition, unites, support, titre);
    if (support === 'telephone') {
      const carteColis = el('div', { className: 'lv-card co-carte' });
      if (unites.length === 0) {
        carteColis.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: `${accord('Aucun', 'Aucune', activite)} ${motUnite(1, activite)}` })]));
      }
      for (const u of unites) {
        const etat = etatStatut(u.statut, activite);
        const raison = raisonColis(u);
        carteColis.append(el('div', { className: 'lv-row' }, [
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'co-code', text: codeAffiche(u, unites, activite) }),
            u.libelle ? el('div', { className: 'lv-sub', text: u.libelle }) : null,
            raison ? el('div', { className: 'lv-sub', text: raison }) : null,
          ]),
          el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte }),
        ]));
      }
      const frag = document.createDocumentFragment();
      frag.append(el('div', { className: 'co-titre' }, [el('span', { text: titre.toLocaleUpperCase('fr-FR') })]), carteColis);
      return frag;
    }
    // Unités pesées : code entier, poids et statut, « Avec réserve » compris.
    if (uniteActivite(activite).poids && support !== 'telephone') {
      const collecte = estSensCollecte(activite);
      const defautsParUnite = donnees.defautsParUnite ?? {};
      const etatCollecte = (u) => etatUniteCollecte(u, defautsParUnite, activite);
      const texteStatut = (u) => (collecte
        ? etatCollecte(u).texte
        : (estUniteFaite(u, activite) && donnees.reservees?.has(u.code)
          ? 'Avec réserve' : etatStatut(u.statut, activite).texte));
      const ton = (u) => (collecte
        ? etatCollecte(u).ton
        : (estUniteFaite(u, activite) && donnees.reservees?.has(u.code) ? 't-o' : etatStatut(u.statut, activite).ton));
      const motif = (u) => (collecte ? (etatCollecte(u).description || raisonColis(u)) : raisonColis(u));
      const kilos = (u) => {
        if (!u.poids_g) return '—';
        if (collecte) return `${(Number(u.poids_g) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg`;
        return `${Math.round(u.poids_g / 1000).toLocaleString('fr-FR')} kg`;
      };
      const entete = [collecte ? 'Unité' : 'Palette (SSCC)', 'Poids', 'Statut', ...(support === 'pdf' ? ['Motif'] : [])];
      const table = el('table', { className: support === 'pdf' ? 'imp-tbl' : null }, [
        el('thead', {}, [el('tr', {}, entete.map((t) => el('th', { text: t, attrs: { scope: 'col' } })))]),
        el('tbody', {}, unites.map((u) => el('tr', {}, [
          el('td', { className: support === 'pdf' ? 'imp-cb' : 'co-code', text: u.code }),
          el('td', { text: kilos(u) }),
          support === 'pdf' ? el('td', { text: texteStatut(u) }) : el('td', {}, [
            el('span', { className: `lv-tag ${ton(u)}`, text: texteStatut(u) }),
            motif(u) ? el('div', { className: 'co-fb__motif', text: motif(u) }) : null,
          ]),
          support === 'pdf' ? el('td', { text: motif(u) }) : null,
        ].filter(Boolean)))),
      ]);
      if (support === 'bureau') return el('div', { className: 'lv-card co-fb__table' }, [table]);
      const frag = document.createDocumentFragment();
      frag.append(el('div', { className: 'imp-sec-head' }, [el('h2', { text: titre })]), table);
      return frag;
    }
    if (support === 'bureau') {
      const lignesColis = unites.map((u) => {
        const etat = etatStatut(u.statut, activite);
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
      if (lignesColis.length === 0) lignesColis.push(el('tr', {}, [el('td', { text: `${accord('Aucun', 'Aucune', activite)} ${motUnite(1, activite)}`, attrs: { colspan: '3' } })]));
      return el('div', { className: 'lv-card co-fb__table' }, [el('table', {}, [
        el('thead', {}, [el('tr', {}, [titre, 'Contenu', 'Statut'].map((texte) => el('th', { text: texte, attrs: { scope: 'col' } })))]),
        el('tbody', {}, lignesColis),
      ])]);
    }
    const frag = document.createDocumentFragment();
    const corpsImpression = frag;
    corpsImpression.append(
      el('div', { className: 'imp-sec-head' }, [
        el('h2', { text: titre }),
        remise.mode ? el('span', { className: 'imp-sec-sub', text: [remise.mode, remise.precision].filter(Boolean).join(' · ') }) : null,
      ]),
      el('table', { className: 'imp-tbl' }, [
        el('thead', {}, [el('tr', {}, ['Code', 'Contenu', 'Statut', 'Motif'].map((t) => el('th', { text: t })))]),
        el('tbody', {}, unites.map((u) => el('tr', {}, [
          el('td', { className: 'imp-cb', text: u.code }),
          el('td', { text: u.libelle || '—' }),
          el('td', { text: etatStatut(u.statut, activite).texte }),
          el('td', { text: raisonColis(u) }),
        ]))),
      ]),
    );
    return frag;
  },
};
