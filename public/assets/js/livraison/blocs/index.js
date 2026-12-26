// Registre des blocs de protocole : un fichier par type d'action.

import { el } from '../../ui/dom.js';
import { actionApplicable } from '../regles.js';
import attente from './attente.js';
import bordereau from './bordereau.js';
import caseACocher from './case.js';
import choix from './choix.js';
import compteur from './compteur.js';
import compteurListe from './compteur_liste.js';
import compteurParPoint from './compteur_par_point.js';
import listeBl from './liste_bl_modifiable.js';
import mesure from './mesure.js';
import photo from './photo.js';
import remiseSurveillee from './remise_surveillee.js';
import quai from './quai.js';
import reprises from './reprises.js';
import reserves from './reserves.js';
import resume from './resume.js';
import saisieProduits from './saisie_produits.js';
import scanUnites from './scan_unites.js';
import scelles from './scelles.js';
import signature from './signature.js';
import texte from './texte.js';

const BLOCS = new Map([photo, compteurParPoint, saisieProduits, listeBl, resume, texte, signature, choix, scanUnites, mesure, compteurListe, compteur,
  caseACocher, scelles, remiseSurveillee, reprises, attente, quai, reserves, bordereau]
  .map((b) => [b.type, b]));

/** Bloc d'une version plus récente : on le dit, sans rien effacer. */
const INCONNU = {
  type: 'inconnu',
  satisfait: () => false,
  rendre: () => el('div', { className: 'lv-card' }, [
    el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Mettez l’application à jour pour continuer' })]),
  ]),
};

export function bloc(type) {
  return BLOCS.get(type) ?? INCONNU;
}

export function blocConnu(type) {
  return BLOCS.has(type);
}

export function utiliseBloc(definition, type) {
  return (definition?.etapes || []).some((e) => (e.actions || []).some((a) => a.bloc === type));
}

/** Style « cartes » : porté par la définition, déduit pour les définitions déjà enregistrées. */
export function styleCartes(definition) {
  if (definition?.presentation) return definition.presentation === 'cartes';
  return utiliseBloc(definition, 'scan_unites');
}

/** Mise en page d'une étape : « arrivee », « releve », « bl » ou « blocs ». */
export function presentationEtape(etape) {
  if (etape?.presentation) return etape.presentation;
  const actions = etape?.actions || [];
  if (actions.some((a) => ['scan_unites', 'choix', 'texte'].includes(a.bloc) || a.si)) return 'blocs';
  if (actions.some((a) => a.bloc === 'saisie_produits')) return 'releve';
  if (actions.some((a) => a.bloc === 'liste_bl_modifiable')) return 'bl';
  return 'arrivee';
}

/** Chargement des données dont les blocs d'une définition ont besoin. */
export async function chargerBlocs(definition, contexte) {
  const vus = new Set();
  for (const etape of definition?.etapes || []) {
    for (const action of etape.actions || []) {
      if (vus.has(action.bloc)) continue;
      vus.add(action.bloc);
      await bloc(action.bloc).charger?.(action, contexte);
    }
  }
}

/** Corps d'une étape : les actions dans l'ordre du protocole, mises en page selon la présentation. */
export function rendreEtape(contexte) {
  const { etape, liv, presentation } = contexte;
  // Valeur d'ouverture d'un choix : écrite avant de filtrer les actions qui en dépendent.
  for (const a of etape.actions || []) {
    if (!a.defaut) continue;
    const rep = contexte.reponseEtape(etape.code);
    if (!rep[a.code]?.valeur) rep[a.code] = { valeur: a.defaut };
  }
  const applicables = (etape.actions || []).filter((a) => actionApplicable(a, liv.reponses));
  // Le lien qui change de cas (« Pas de quai ici ») se lit en dernier.
  const actions = [...applicables.filter((a) => a.emplacement !== 'lien'), ...applicables.filter((a) => a.emplacement === 'lien')];
  const photos = actions.filter((a) => a.bloc === 'photo');
  const autres = actions.filter((a) => a.bloc !== 'photo');
  const frag = document.createDocumentFragment();
  const rendre = (liste) => {
    for (const action of liste) frag.append(bloc(action.bloc).rendre(action, contexte));
  };

  if (presentation === 'arrivee') {
    frag.append(photo.entete(photos, contexte));
    rendre(photos);
  } else if (presentation === 'releve') {
    frag.append(photo.entete(photos, contexte));
    frag.append(el('div', { className: 'lv-shots' }, photos.map((a) => photo.rendre(a, contexte))));
    const champ = photo.apresGrille(photos, contexte);
    if (champ) frag.append(champ);
    rendre(autres);
  } else if (presentation === 'bl') {
    rendre(photos);
    rendre(autres);
  } else {
    // En mode « blocs » avec style cartes, les cases consécutives forment une seule carte sous un titre commun (S10).
    let i = 0;
    while (i < actions.length) {
      if (contexte.cartes && actions[i].bloc === 'case' && actions[i].bloc_id) {
        const groupe = [];
        while (i < actions.length && actions[i].bloc === 'case' && actions[i].bloc_id) {
          groupe.push(actions[i]);
          i++;
        }
        frag.append(caseACocher.rendreGroupe(groupe, contexte));
      } else {
        frag.append(bloc(actions[i].bloc).rendre(actions[i], contexte));
        i++;
      }
    }
    return frag;
  }
  if (presentation === 'arrivee') rendre(autres);
  frag.append(contexte.sectionPhotosLibres(etape.code));
  return frag;
}
