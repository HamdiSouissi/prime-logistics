// V1.3 Design LG — Écrans « Équipe » (Equipe.html) et fiche « Utilisateur »
// (Utilisateur.html). Même section (#equipe-screen) : la fiche remplace la
// liste quand `compteSheet` est posé ; `data-ecran` suit (liquid-glass.js).
// Les actions (création, rôle, mot de passe, désactivation) sont celles de V1.2.

import { clear, el } from '../ui/dom.js';
import { ouvrirProfilTransport } from '../ui/profil-transport.js';
import { barreTitre } from '../liquid-glass.js';
import { openActionSheet } from '../ui/action-sheet.js';
import { couleurTournee, initialesNom, nomCourt, prenomDe } from '../bureau-format.js';
import { getUtilisateur } from '../auth.js';
import { getState, setState, updateQuietly } from '../state.js';
import { openPlanning } from '../planning-actions.js';
import { showToast } from '../ui/toast.js';
import {
  ROLE_LABELS, chargerEquipe, copierMotDePasseTemporaire, desactiverCompte, enregistrerCompte,
  fermerCompte, majCompte, ouvrirCompte, reinitialiserMotDePasse, renvoyerInvitation,
} from '../equipe-actions.js';
import { uniteActivite } from '../activite-config.js';

/** Construit un élément SVG à partir d'un gabarit statique (aucune donnée externe). */
function svgDe(markup) {
  const gabarit = document.createElement('template');
  gabarit.innerHTML = markup.trim();
  return gabarit.content.firstElementChild;
}

const SVG_CHEVRON_GAUCHE = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" stroke="#0A0A0A" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>';
const SVG_COCHE = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" stroke="#248A3D" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SVG_CROIX = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" stroke="#8E8E93" stroke-width="2.4" stroke-linecap="round"/></svg>';
const SVG_POSITION = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" style="flex:0 0 20px"><path d="M12 22s-7-6.4-7-12a7 7 0 0 1 14 0c0 5.6-7 12-7 12z" fill="none" stroke="#545458" stroke-width="2"/><circle cx="12" cy="10" r="2.4" fill="#545458"/></svg>';

const FILTRES = [
  { id: 'tous', label: 'Tous', garde: () => true },
  { id: 'chauffeurs', label: 'Chauffeurs', garde: (compte) => compte.role === 'chauffeur' },
  { id: 'bureau', label: 'Bureau', garde: (compte) => compte.role !== 'chauffeur' },
];

/* ------------------------------------------------------------------ Formats */

function dateServeur(valeur) {
  if (!valeur) return null;
  const date = new Date(String(valeur).replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** « Connecté maintenant » < 2 min, « il y a X min », « il y a X h », « hier », puis la date. */
function derniereVue(valeur) {
  const date = dateServeur(valeur);
  if (date === null) return { maintenant: false, texte: 'jamais connecté' };
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 2) return { maintenant: true, texte: 'connecté maintenant' };
  const aujourdhui = new Date();
  if (date.toDateString() === aujourdhui.toDateString()) {
    return { maintenant: false, texte: minutes < 60 ? `il y a ${minutes} min` : `il y a ${Math.floor(minutes / 60)} h` };
  }
  const hier = new Date();
  hier.setDate(hier.getDate() - 1);
  if (date.toDateString() === hier.toDateString()) return { maintenant: false, texte: 'hier' };
  const jour = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date).replace('.', '');
  return { maintenant: false, texte: `le ${jour}` };
}

/** « jamais connecté » et « connecté maintenant » seuls ; sinon « vu … », pour tous les rôles. */
export function texteActivite(connexion) {
  const vue = derniereVue(connexion);
  return vue.maintenant || dateServeur(connexion) === null ? vue.texte : `vu ${vue.texte}`;
}

function ilYaCree(valeur) {
  const date = dateServeur(valeur);
  if (date === null) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 60) return 'créé à l’instant';
  if (minutes < 1440) return `créé il y a ${Math.floor(minutes / 60)} h`;
  return `créé il y a ${Math.floor(minutes / 1440)} j`;
}

/** « Tournée 1 » → « T1 ». */
function abregerTournee(nom) {
  const chiffre = /(\d+)\s*$/.exec(String(nom ?? ''));
  return chiffre ? `T${chiffre[1]}` : String(nom ?? '');
}

/** Tournées de la semaine par chauffeur (planning.week), dans l'ordre des jours. */
function tourneesParChauffeur(jours) {
  const parChauffeur = new Map();
  for (const jour of jours ?? []) {
    for (const affectation of jour.affectations ?? []) {
      const liste = parChauffeur.get(String(affectation.chauffeur_id)) ?? [];
      const court = abregerTournee(affectation.tourtype_nom);
      if (!liste.includes(court)) liste.push(court);
      parChauffeur.set(String(affectation.chauffeur_id), liste);
    }
  }
  return parChauffeur;
}

/** Invitation en attente : mot de passe temporaire jamais changé, jamais connecté. */
function estInvitation(compte) {
  return compte.actif !== false && compte.doit_changer_mdp === true && !compte.derniere_connexion;
}

function classeRole(role) {
  if (role === 'admin' || role === 'dispatcher' || role === 'preparateur') return role;
  return 'chauffeur';
}

/* -------------------------------------------------------------------- Liste */

function lignesChargement(nombre = 5) {
  const carte = el('div', { className: 'gc', attrs: { 'aria-hidden': 'true' } });
  for (let i = 0; i < nombre; i += 1) {
    carte.append(el('div', { className: 'row' }, [
      el('i', { className: 'eq-skel-av' }),
      el('div', { className: 'eq-skel-lignes' }, [
        el('div', { className: 'eq-skel-barre', style: { width: `${38 + (i % 3) * 14}%` } }),
        el('div', { className: 'eq-skel-barre eq-skel-barre--sous' }),
      ]),
    ]));
  }
  return carte;
}

function ligneMembre(compte, { soi, lectureSeule, semaine }) {
  const actif = compte.actif !== false;
  const activite = texteActivite(compte.derniere_connexion);
  let sousTexte;
  if (soi) {
    sousTexte = 'Connecté maintenant';
  } else if (!actif) {
    sousTexte = 'Compte désactivé';
  } else if (compte.role === 'chauffeur') {
    const tournees = semaine === null ? null : (semaine.get(String(compte.id)) ?? []);
    const partieSemaine = tournees === null
      ? ''
      : (tournees.length > 0 ? `Cette semaine : ${tournees.join(', ')} · ` : 'Aucune tournée cette semaine · ');
    sousTexte = `${partieSemaine}${activite}`;
  } else if (compte.role === 'preparateur') {
    sousTexte = `Préparation des BL · ${activite}`;
  } else {
    const fonction = compte.role === 'admin' ? 'Administration' : 'Planning et imports';
    sousTexte = `${fonction} · ${activite}`;
  }

  const classe = classeRole(compte.role);
  const interactif = !lectureSeule && !soi;
  const noeud = el(interactif ? 'button' : 'div', {
    type: interactif ? 'button' : null,
    className: 'row eq-membre',
    dataset: { userId: String(compte.id), userRole: compte.role, ...(soi ? { self: '1' } : {}) },
    attrs: interactif ? { 'aria-label': `Ouvrir le compte de ${compte.nom}` } : {},
    ...(interactif ? { on: { click: () => ouvrirCompte('edit', compte) } } : {}),
  }, [
    el('span', { className: `av av--${classe}`, text: initialesNom(compte.nom), attrs: { 'aria-hidden': 'true' } }),
    el('span', { className: 'eq-membre__corps' }, [
      el('span', { className: 'eq-membre__nom', text: soi ? `${compte.nom} (vous)` : String(compte.nom ?? '') }),
      el('span', { className: 'sub eq-membre__sous', text: sousTexte }),
    ]),
    el('span', {
      className: `tag tag--${actif ? classe : 'off'}`,
      text: actif ? (ROLE_LABELS[compte.role] ?? compte.role) : 'Désactivé',
    }),
  ]);
  return noeud;
}

function ligneInvitation(compte, lectureSeule) {
  const sous = [ROLE_LABELS[compte.role] ?? compte.role, 'mot de passe temporaire', ilYaCree(compte.cree_le)].filter(Boolean).join(' · ');
  return el('div', { className: 'row eq-invitation', dataset: { userId: String(compte.id), invitation: '1' } }, [
    el('span', { className: 'av av--attente', text: initialesNom(compte.nom), attrs: { 'aria-hidden': 'true' } }),
    el('span', { className: 'eq-membre__corps' }, [
      el('span', { className: 'ell eq-invitation__titre', text: String(compte.email ?? compte.nom ?? '') }),
      el('span', { className: 'sub ell eq-membre__sous', text: sous }),
    ]),
    lectureSeule ? null : el('button', {
      type: 'button',
      className: 'eq-renvoyer',
      text: 'Renvoyer',
      attrs: { 'aria-label': `Renvoyer l’invitation à ${compte.nom}` },
      on: { click: () => void renvoyer(compte) },
    }),
  ]);
}

/** « Renvoyer » : nouveau mot de passe temporaire, affiché pour être transmis. */
async function renvoyer(compte) {
  try {
    const mot = await renvoyerInvitation(compte);
    if (mot === '') {
      showToast('L’e-mail est parti.');
      return;
    }
    openActionSheet({
      title: 'Mot de passe temporaire',
      description: `Transmettez-le à ${compte.nom}. Il n’est affiché qu’une fois et doit être changé à la première connexion.`,
      build(body, close) {
        body.append(
          el('p', { className: 'eq-mdp-valeur', text: mot }),
          el('button', {
            type: 'button',
            className: 'btn btn--secondary btn--block',
            text: 'Copier',
            on: {
              click: () => {
                navigator.clipboard?.writeText(mot).then(
                  () => showToast('Mot de passe copié.'),
                  () => showToast('Impossible de copier.'),
                );
              },
            },
          }),
          el('button', { type: 'button', className: 'btn btn--primary btn--block', text: 'Terminé', on: { click: () => close() } }),
        );
      },
    });
  } catch (error) {
    showToast(error?.message ?? 'Une erreur est survenue. Réessayez.');
  }
}

function filtreEquipe(filtre, comptes) {
  const tablist = el('div', {
    className: 'lg eq-filtre',
    attrs: { role: 'tablist', 'aria-label': 'Filtrer par rôle' },
  });
  for (const option of FILTRES) {
    const choisi = option.id === filtre;
    const compte = comptes === null ? '' : ` · ${comptes.filter(option.garde).length}`;
    tablist.append(el('button', {
      type: 'button',
      className: `eq-onglet${choisi ? ' lens' : ''}`,
      text: `${option.label}${compte}`,
      attrs: { role: 'tab', 'aria-selected': String(choisi) },
      on: { click: () => setState({ equipeFiltre: option.id }) },
    }));
  }
  return tablist;
}

function renderListe(root) {
  const { equipeUsers, equipeError, equipeSemaine } = getState();
  const filtre = getState().equipeFiltre ?? 'tous';
  const utilisateur = getUtilisateur();
  const lectureSeule = utilisateur?.role !== 'admin';
  const semaine = Array.isArray(equipeSemaine) ? tourneesParChauffeur(equipeSemaine) : null;

  const btnInviter = lectureSeule ? null : el('button', {
    type: 'button',
    className: 'eq-inviter',
    text: 'Ajouter un compte',
    attrs: { 'aria-label': 'Ajouter un compte' },
    on: { click: () => ouvrirCompte('create') },
  });
  const tb = barreTitre({ titre: 'Équipe', droite: btnInviter });
  const corps = el('div', { className: 'win-body' });

  corps.append(filtreEquipe(filtre, equipeUsers));

  if (!equipeUsers && equipeError) {
    const motif = typeof equipeError === 'string' ? equipeError : 'Erreur serveur, réessayez';
    corps.append(
      el('p', { className: 'sub eq-erreur', text: motif }),
      el('button', { type: 'button', className: 'eq-renvoyer eq-reessayer', text: 'Réessayer', on: { click: () => chargerEquipe() } }),
    );
  } else if (equipeUsers === null) {
    if (!getState().equipeLoading) {
      queueMicrotask(() => chargerEquipe());
    }
    corps.append(el('p', { className: 'cap', text: 'MEMBRES' }), lignesChargement(5));
  } else {
    const garde = (FILTRES.find((f) => f.id === filtre) ?? FILTRES[0]).garde;
    const visibles = equipeUsers.filter(garde);
    const invitations = visibles.filter(estInvitation);
    const rang = { chauffeur: 1, preparateur: 2, dispatcher: 3, admin: 4 };
    const membres = visibles
      .filter((compte) => !estInvitation(compte))
      .map((compte, index) => ({ compte, index }))
      .sort((a, b) => {
        const soiA = a.compte.id === utilisateur?.id ? 0 : 1;
        const soiB = b.compte.id === utilisateur?.id ? 0 : 1;
        return soiA - soiB
          || (a.compte.actif === false) - (b.compte.actif === false)
          || (rang[a.compte.role] ?? 4) - (rang[b.compte.role] ?? 4)
          || a.index - b.index;
      })
      .map(({ compte }) => compte);

    corps.append(el('p', { className: 'cap', text: 'MEMBRES' }));
    if (membres.length === 0) {
      corps.append(el('div', { className: 'gc' }, [el('p', { className: 'sub eq-vide', text: 'Aucun compte dans ce filtre.' })]));
  } else {
      corps.append(el('div', { className: 'gc' }, membres.map((compte) => ligneMembre(compte, {
        soi: compte.id === utilisateur?.id, lectureSeule, semaine,
      }))));
    }
    if (invitations.length > 0) {
      corps.append(
        el('p', { className: 'cap', text: 'INVITATION EN ATTENTE' }),
        el('div', { className: 'gc' }, invitations.map((compte) => ligneInvitation(compte, lectureSeule))),
      );
    }
  }

  root.append(tb, corps);
}

/* -------------------------------------------------------------------- Fiche */

/** Droits de chaque rôle ; `ok: false` = ligne grisée avec une croix. */
function droitsDuRole(role) {
  return {
    chauffeur: [
      { ok: true, texte: 'Voir et faire sa tournée du jour' },
      { ok: true, texte: 'Voir son historique, régler son domicile' },
      { ok: false, texte: 'Planning, tournées types, équipe' },
    ],
    preparateur: [
      { ok: true, texte: `Préparer les BL et ${uniteActivite().pluriel} des tournées` },
      { ok: true, texte: 'Gérer le catalogue de produits' },
      { ok: false, texte: 'Planning, tournées types, équipe' },
    ],
    dispatcher: [
      { ok: true, texte: 'Planning, tournées types, points' },
      { ok: true, texte: 'Suivre les tournées en direct, importer des listes' },
      { ok: false, texte: 'Gérer les comptes de l’équipe' },
    ],
    admin: [
      { ok: true, texte: 'Planning, tournées types, points' },
      { ok: true, texte: 'Suivre les tournées en direct, importer des listes' },
      { ok: true, texte: 'Gérer les comptes de l’équipe' },
    ],
  }[role] ?? [];
}

const ROLES_FICHE = [
  { id: 'admin', label: 'Administrateur' },
  { id: 'dispatcher', label: 'Dispatcher' },
  { id: 'preparateur', label: 'Préparateur' },
  { id: 'chauffeur', label: 'Chauffeur' },
];

function choixRole(role) {
  const groupe = el('div', {
    className: 'lg u-role',
    attrs: { role: 'radiogroup', 'aria-label': 'Rôle' },
  });
  for (const option of ROLES_FICHE) {
    const choisi = option.id === role;
    groupe.append(el('button', {
      type: 'button',
      className: `u-role__option${choisi ? ' lens' : ''}`,
      text: option.label,
      attrs: { role: 'radio', 'aria-checked': String(choisi) },
      on: { click: () => majCompte('role', option.id) },
    }));
  }
  return groupe;
}

const ROLES_CREATION = [
  ['chauffeur', 'Chauffeur', 'Ses tournées sur téléphone'],
  ['dispatcher', 'Dispatcher', 'Planning, points et suivi'],
  ['preparateur', 'Préparateur', 'Prépare les tournées'],
  ['admin', 'Administrateur', 'Tout, avec les comptes et le forfait'],
];

/** Création : les quatre rôles en cartes, avec ce que chacun fait. */
function cartesRole(role) {
  return el('div', { className: 'u-cartes', attrs: { role: 'radiogroup', 'aria-label': 'Rôle' } }, ROLES_CREATION.map(([id, titre, detail]) => el('button', {
    type: 'button',
    className: 'u-carte',
    attrs: { role: 'radio', 'aria-checked': String(id === role) },
    on: { click: () => majCompte('role', id) },
  }, [el('strong', { text: titre }), el('span', { text: detail })])));
}

function saisieChamp({ etiquette, valeur, type = 'text', champ, autocomplete = 'off', onChange }) {
  const id = `u-champ-${champ}`;
  const entree = el('input', {
    className: 'u-champ__entree',
    attrs: { id, type, value: valeur ?? '', autocomplete, 'aria-label': etiquette, placeholder: etiquette },
    on: {
      input: () => {
        const sheet = getState().compteSheet;
        if (!sheet) return;
        updateQuietly({ compteSheet: { ...sheet, [champ]: entree.value } });
        onChange();
      },
    },
  });
  return el('label', { className: 'u-champ', attrs: { for: id } }, [
    el('span', { className: 'u-champ__etiquette', text: etiquette }),
    entree,
  ]);
}

function formulaireValide(sheet) {
  return String(sheet.nom ?? '').trim() !== ''
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(sheet.email ?? '').trim());
}

function formulaireModifie(sheet) {
  const origine = sheet.origine;
  if (!origine) return false;
  return String(sheet.nom ?? '').trim() !== String(origine.nom ?? '').trim()
    || String(sheet.email ?? '').trim() !== String(origine.email ?? '').trim()
    || String(sheet.telephone ?? '').trim() !== String(origine.telephone ?? '').trim()
    || sheet.role !== origine.role;
}

function groupeMotDePasse(mot) {
  return el('div', { className: 'gc u-mdp equipe-mdp' }, [
    el('div', { className: 'u-mdp__ligne' }, [
      el('span', { className: 'u-mdp__valeur equipe-mdp__valeur', text: mot }),
      el('button', { type: 'button', className: 'eq-renvoyer u-mdp__copier', text: 'Copier', on: { click: () => copierMotDePasseTemporaire() } }),
    ]),
    el('p', { className: 'sub u-mdp__note', text: 'Affiché une seule fois. À changer à la première connexion.' }),
  ]);
}

/** Pastilles « tournées habituelles » du compte (tourtypes.stats), ou null hors chauffeur. */
function blocTourneesHabituelles(sheet) {
  if (sheet.role !== 'chauffeur' || sheet.mode === 'create') return [];
  const stats = Array.isArray(getState().equipeTourStats) ? getState().equipeTourStats : [];
  const noms = stats.map((s) => s.nom);
  const siennes = stats
    .filter((s) => (s.chauffeurs_habituels ?? []).some((c) => String(c.id) === String(sheet.id)))
    .sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr', { numeric: true }));
  const ligne = el('div', { className: 'row u-habituelles' }, [
    ...siennes.map((s) => el('span', { className: 'chip' }, [
      el('i', { className: 'u-chip-dot', style: { background: couleurTournee(s.nom, noms) }, attrs: { 'aria-hidden': 'true' } }),
      document.createTextNode(String(s.nom)),
    ])),
    siennes.length === 0 ? el('span', { className: 'sub', text: 'Aucune tournée habituelle' }) : null,
    el('span', { className: 'u-habituelles__espace' }),
    el('button', {
      type: 'button',
      className: 'u-modifier',
      text: 'Modifier',
      attrs: { 'aria-label': 'Modifier les tournées dans le Planning' },
      on: { click: () => { setState({ compteSheet: null }); openPlanning(); } },
    }),
  ]);
  return [el('p', { className: 'cap', text: 'TOURNÉES HABITUELLES' }), el('div', { className: 'gc' }, [ligne])];
}

function renderFiche(root, sheet) {
  const creation = sheet.mode === 'create';
  const prenom = prenomDe(sheet.nom) || 'ce compte';
  const titre = creation ? 'Ajouter un compte' : nomCourt(sheet.nom);

  const retour = el('button', {
    type: 'button',
    className: 'u-retour',
    attrs: { 'aria-label': 'Retour à l’équipe' },
    on: { click: () => fermerCompte() },
  }, [svgDe(SVG_CHEVRON_GAUCHE), document.createTextNode('Équipe')]);
  const tb = el('div', { className: 'tb' }, [retour, el('span', { className: 'tb-title u-titre', text: titre })]);

  const apresCreation = creation && sheet.tempPassword != null;
  const corps = el('div', { className: 'win-body' });

  // Pied : « Annuler » / « Enregistrer » ; en modification il n'apparaît qu'après un changement.
  const pied = el('div', { className: 'u-pied' });
  const boutonEnregistrer = el('button', {
    type: 'button',
    className: 'pill pk',
    text: creation ? 'Créer le compte' : 'Enregistrer',
    on: { click: () => enregistrerCompte() },
  });
  const noteInvitation = el('p', { className: 'sub u-invitation' });
  const majPied = () => {
    const courant = getState().compteSheet;
    if (!courant) return;
    noteInvitation.textContent = `${prenomDe(courant.nom) || 'La personne'} reçoit un e-mail pour choisir son mot de passe.`;
    boutonEnregistrer.disabled = !formulaireValide(courant) || courant.saving === true;
    pied.hidden = !creation && !formulaireModifie(courant);
  };
  const champs = el('div', { className: 'gc u-champs' }, [
    saisieChamp({ etiquette: 'Nom', valeur: sheet.nom, champ: 'nom', onChange: majPied }),
    saisieChamp({ etiquette: 'E-mail', valeur: sheet.email, type: 'email', champ: 'email', autocomplete: 'email', onChange: majPied }),
    saisieChamp({ etiquette: 'Téléphone', valeur: sheet.telephone ?? '', type: 'tel', champ: 'telephone', autocomplete: 'tel', onChange: majPied }),
  ]);

  if (!creation) {
    corps.append(el('div', { className: 'u-entete' }, [
      el('span', { className: 'u-entete__av', text: initialesNom(sheet.nom), attrs: { 'aria-hidden': 'true' } }),
      el('div', {}, [
        el('div', { className: 'u-entete__nom', text: String(sheet.nom ?? '') }),
        el('div', { className: 'sub', text: `${sheet.email ?? ''} · ${sheet.actif === false ? 'désactivé' : 'actif'}` }),
      ]),
    ]));
  } else {
    corps.append(el('p', { className: 'cap u-cap-premiere', text: 'COORDONNÉES' }), champs);
  }

  corps.append(el('p', { className: 'cap', text: 'RÔLE' }), creation ? cartesRole(sheet.role) : choixRole(sheet.role));
  if (creation && !apresCreation) corps.append(noteInvitation);

  if (!creation) {
    corps.append(
      el('p', { className: 'cap', text: `CE QUE ${prenom.toLocaleUpperCase('fr-FR')} PEUT FAIRE` }),
      el('div', { className: 'gc' }, droitsDuRole(sheet.role).map((droit) => el('div', {
        className: `row${droit.ok ? '' : ' row--non'}`,
      }, [svgDe(droit.ok ? SVG_COCHE : SVG_CROIX), document.createTextNode(droit.texte)]))),
      ...blocTourneesHabituelles(sheet),
      el('div', { className: 'gc u-info' }, [
        svgDe(SVG_POSITION),
        el('p', { className: 'sub u-info__texte', text: `Position partagée seulement pendant une tournée démarrée. ${prenom} en a été informé à sa première connexion.` }),
      ]),
    );
    if (sheet.role === 'chauffeur' && sheet.id) {
      corps.append(el('div', { className: 'gc u-actions' }, [
        el('button', {
          type: 'button',
          className: 'row u-action',
          text: 'Camion et transport',
          on: { click: () => { void ouvrirProfilTransport({ chauffeurId: sheet.id }); } },
        }),
      ]));
    }
    if (sheet.actif !== false) {
      corps.append(el('div', { className: 'gc u-actions' }, [
        el('button', { type: 'button', className: 'row u-action', text: 'Réinitialiser le mot de passe', on: { click: () => reinitialiserMotDePasse() } }),
        el('button', { type: 'button', className: 'row u-action u-action--danger', text: 'Désactiver le compte', on: { click: () => desactiverCompte() } }),
      ]));
    }
  }

  if (typeof sheet.tempPassword === 'string' && sheet.tempPassword !== '') {
    corps.append(el('p', { className: 'cap', text: 'MOT DE PASSE TEMPORAIRE' }), groupeMotDePasse(sheet.tempPassword));
  }
  if (sheet.erreur) {
    corps.append(el('p', { className: 'u-erreur', text: sheet.erreur, attrs: { role: 'alert' } }));
  }

  if (!creation) {
    corps.append(el('p', { className: 'cap', text: 'COORDONNÉES' }), champs);
  }

  if (apresCreation) {
    pied.append(el('button', { type: 'button', className: 'pill pk u-pied__plein', text: 'Terminé', on: { click: () => fermerCompte() } }));
  } else {
    pied.append(
      el('button', { type: 'button', className: 'pill pg', text: 'Annuler', on: { click: () => fermerCompte() } }),
      boutonEnregistrer,
    );
    majPied();
  }

  root.append(tb, corps, pied);
}

/** Construit l'écran Équipe (lecture seule pour le dispatcher) ou la fiche d'un compte. */
export function renderEquipe(root) {
  clear(root);
  const { compteSheet } = getState();
  const lectureSeule = getUtilisateur()?.role !== 'admin';
  if (compteSheet && !lectureSeule) {
    renderFiche(root, compteSheet);
    return;
  }
  renderListe(root);
}
