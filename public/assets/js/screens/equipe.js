// V1.2 M4d — Écran « Équipe » (Réglages › « Utilisateurs », admin).
//
// Liste des comptes de l'entreprise et feuille d'un compte. La feuille se
// pose par-dessus la liste dans la même section (#equipe-screen) : l'écran
// n'a pas de carte interactive derrière, le panneau de liste reste en place.

import { clear, el, icon } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { chargerEquipe } from '../equipe-actions.js';
import { sheetHeader, sectionTitle, primaryButton } from '../ui/clarte.js';
import { SCREENS, getState, setState, updateQuietly } from '../state.js';
import { getUtilisateur } from '../auth.js';
import {
  ROLE_LABELS, ouvrirCompte, fermerCompte, majCompte, enregistrerCompte,
  reinitialiserMotDePasse, desactiverCompte, copierMotDePasseTemporaire,
} from '../equipe-actions.js';

/** Rond d'initiales 30 px (#E3E3E8), lettres 13 px gras 700 #1C1C1E. */
function rondInitiales(nom) {
  const initiales = String(nom ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((mot) => mot[0].toUpperCase())
    .join('') || '·';
  return el('span', { className: 'equipe-avatar', text: initiales });
}

/** Ligne d'un compte : nom, sous-ligne « rôle · e-mail », étiquette ou chevron. */
function ligneCompte(compte, lectureSeule) {
  const actif = compte.actif !== false;
  const node = el('button', {
    type: 'button',
    className: 'pl-vrow equipe-row',
    attrs: { disabled: lectureSeule ? true : null },
    ...(lectureSeule ? {} : { on: { click: () => ouvrirCompte('edit', compte) } }),
  }, [
    rondInitiales(compte.nom),
    el('span', { className: 'pl-vrow__copy' }, [
      el('span', { className: 'pl-vrow__title', text: String(compte.nom ?? '') }),
      el('span', { className: 'pl-vrow__sub', text: `${ROLE_LABELS[compte.role] ?? compte.role} · ${compte.email ?? ''}` }),
    ]),
    actif
      ? el('span', { className: 'pl-vrow__chevron' }, [icon('chevron', 22, { stroke: 2.2 })])
      : el('span', { className: 'equipe-badge-off', text: 'Désactivé' }),
  ]);
  node.classList.add('pl-vrow--last');
  return node;
}

/** Filtre de la liste : Tous · Chauffeurs · Bureau. */
function filtreEquipe(filtre) {
  const options = [
    { id: 'tous', label: 'Tous' },
    { id: 'chauffeurs', label: 'Chauffeurs' },
    { id: 'bureau', label: 'Bureau' },
  ];
  const control = el('div', {
    className: 'pl-segment equipe-filter',
    attrs: { role: 'radiogroup', 'aria-label': 'Filtrer l’équipe' },
  });
  for (const option of options) {
    control.append(el('button', {
      type: 'button',
      className: `pl-segment__item${option.id === filtre ? ' is-chosen' : ''}`,
      text: option.label,
      attrs: {
        role: 'radio',
        'aria-checked': String(option.id === filtre),
        'aria-selected': String(option.id === filtre),
      },
      on: { click: () => setState({ equipeFiltre: option.id }) },
    }));
  }
  return control;
}

/** Droits réels d'un rôle (lecture seule) pour la fiche utilisateur. */
function droitsDuRole(role) {
  return {
    admin: [
      'Gérer les comptes de l’entreprise',
      'Affecter les tournées et gérer le planning',
      'Importer les tournées et les points, voir toute l’histoire',
    ],
    dispatcher: [
      'Affecter les tournées et gérer le planning',
      'Importer les tournées et les points',
      'Suivre les tournées de l’entreprise',
    ],
    chauffeur: [
      'Voir et faire ses propres tournées',
      'Ajouter des points pendant sa tournée',
    ],
  }[role] ?? [];
}

/** Bloc « Ce que Karim peut faire » + information géolocalisation. */
function blocDroits(nom, role) {
  const prenom = String(nom ?? '').trim().split(/\s+/)[0] || 'ce compte';
  return [
    sectionTitle(`Ce que ${prenom} peut faire`),
    el('div', { className: 'pl-group' }, droitsDuRole(role).map((droit, index, liste) => el('div', {
      className: `pl-vrow equipe-right${index === liste.length - 1 ? ' pl-vrow--last' : ''}`,
    }, [
      icon('check', 18, { stroke: 2.4 }),
      el('span', { className: 'pl-vrow__title', text: droit }),
    ]))),
    el('p', {
      className: 'pl-vrow-note',
      text: 'Position partagée seulement pendant une tournée démarrée.',
    }),
  ];
}

/** Segmenté des rôles : Chauffeur | Dispatcher | Administrateur. */
function segmenteRole(role, onChoisir) {
  const control = el('div', {
    className: 'pl-segment equipe-role-segment',
    attrs: { role: 'radiogroup', 'aria-label': 'Rôle' },
  });
  ['chauffeur', 'dispatcher', 'admin'].forEach((valeur) => {
    control.append(el('button', {
      type: 'button',
      className: 'pl-segment__item',
      text: ROLE_LABELS[valeur],
      dataset: { id: valeur },
      attrs: { role: 'radio', 'aria-checked': String(valeur === role), 'aria-selected': String(valeur === role) },
      on: { click: () => onChoisir(valeur) },
    }));
  });
  return control;
}

/** Champ simple (Nom / E-mail) : même gabarit que l'écran Connexion
   (libellé 13 px gris au-dessus de la valeur 17 px, groupe blanc). */
function champTexte({ etiquette, valeur, type = 'text', onSaisie, autocomplete = 'off' }) {
  const champ = el('input', {
    className: 'auth-field__input',
    attrs: { type, value: valeur, placeholder: etiquette, autocomplete, 'aria-label': etiquette },
    on: { input: () => onSaisie(champ.value) },
  });
  return el('div', { className: 'auth-row' }, [
    el('label', { className: 'auth-field__label', attrs: { for: `equipe-champ-${type}` }, text: etiquette }),
    el('div', { className: 'auth-field' }, [champ]),
  ]);
}

/** Saisie silencieuse d'un champ de la feuille : état à jour, écran intact. */
function majCompteQuiet(champ, valeur) {
  const sheet = getState().compteSheet;
  if (!sheet) return;
  updateQuietly({ compteSheet: { ...sheet, [champ]: valeur } });
}

/** Formulaire complet ? (nom non vide + e-mail plausible) */
function compteValide() {
  const sheet = getState().compteSheet;
  if (!sheet) return false;
  return String(sheet.nom ?? '').trim() !== ''
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(sheet.email ?? '').trim());
}

/** Groupe « Mot de passe temporaire » : valeur monospace 20 px + « Copier ». */
function groupeMotDePasse(mot) {
  return el('div', { className: 'pl-group equipe-mdp' }, [
    el('div', { className: 'equipe-mdp__row' }, [
      el('span', { className: 'equipe-mdp__valeur', text: mot }),
      el('button', { type: 'button', className: 'pl-mini-pill', text: 'Copier', on: { click: () => copierMotDePasseTemporaire() } }),
    ]),
    el('p', { className: 'pl-vrow-note', text: 'Affiché une seule fois. À changer à la première connexion.' }),
  ]);
}

/** Feuille d'un compte, posée par-dessus la liste. */
function feuilleCompte(sheet) {
  const creation = sheet.mode === 'create';
  const valide = String(sheet.nom ?? '').trim() !== ''
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(sheet.email ?? '').trim());

  const contenu = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
    el('div', { className: 'auth-group equipe-form' }, [
      champTexte({ etiquette: 'Nom', valeur: sheet.nom, onSaisie: (v) => { majCompteQuiet('nom', v); bouton.refresh(); } }),
      champTexte({ etiquette: 'E-mail', valeur: sheet.email, type: 'email', onSaisie: (v) => { majCompteQuiet('email', v); bouton.refresh(); } }),
      // V1.3 : téléphone du compte (rappel possible depuis le suivi en direct).
      champTexte({ etiquette: 'Téléphone', valeur: sheet.telephone ?? '', type: 'tel', onSaisie: (v) => { majCompteQuiet('telephone', v); bouton.refresh(); } }),
    ]),
    sectionTitle('Rôle'),
    el('div', { className: 'pl-group' }, [segmenteRole(sheet.role, (valeur) => majCompte('role', valeur))]),
    sheet.erreur ? el('p', { className: 'auth-alert', text: sheet.erreur }) : null,
    typeof sheet.tempPassword === 'string' && sheet.tempPassword !== ''
      ? groupeMotDePasse(sheet.tempPassword)
      : null,
    ...(creation ? [] : blocDroits(sheet.nom, sheet.role)),
    !creation && sheet.actif !== false
      ? el('div', { className: 'pl-group' }, [
        el('button', {
          type: 'button', className: 'pl-vrow equipe-action',
          on: { click: () => reinitialiserMotDePasse() },
        }, [el('span', { className: 'pl-vrow__title', text: 'Réinitialiser le mot de passe' })]),
        el('button', {
          type: 'button', className: 'pl-vrow equipe-action equipe-action--danger pl-vrow--last',
          on: { click: () => desactiverCompte() },
        }, [el('span', { className: 'pl-vrow__title', text: 'Désactiver le compte' })]),
      ])
      : null,
  ]);

  const header = sheetHeader({
    title: creation ? 'Nouveau compte' : 'Compte',
    onClose: () => fermerCompte(),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer la feuille du compte');

  // Recette M4d : après la création (mot de passe affiché), le pied devient
  // « Terminé » : ferme la feuille et revient à la liste Équipe mise à jour.
  const apresCreation = creation && sheet.tempPassword != null;
  const bouton = apresCreation
    ? primaryButton('Terminé', { onClick: () => fermerCompte() })
    : primaryButton('Enregistrer', { onClick: () => enregistrerCompte(), disabled: !valide || sheet.saving === true });
  if (!apresCreation) {
    // Saisie silencieuse : l'état du bouton suit le formulaire sans re-rendu.
    bouton.refresh = () => {
      const courant = getState().compteSheet;
      bouton.disabled = !compteValide() || courant?.saving === true;
    };
  }
  const footer = el('div', { className: 'sheet-footer pl-footer' }, [bouton]);

  const feuille = el('section', {
    className: 'sheet equipe-compte-sheet pl-sheet',
    attrs: { 'aria-label': creation ? 'Nouveau compte' : 'Modifier le compte' },
  }, [header, contenu, footer, el('div', { className: 'pl-safe' })]);
  initSheet(feuille, { header, scroller: contenu });
  return feuille;
}

/** Construit l'écran Équipe (lecture seule pour le dispatcher). */
export function renderEquipe(root) {
  clear(root);
  const { equipeUsers, equipeLoading, equipeError, compteSheet } = getState();
  const filtre = getState().equipeFiltre ?? 'tous';
  const lectureSeule = getUtilisateur()?.role !== 'admin';

  const filtres = {
    tous: () => true,
    chauffeurs: (compte) => compte.role === 'chauffeur',
    bureau: (compte) => compte.role !== 'chauffeur',
  };

  const lignes = [];
  if (equipeError) {
    lignes.push(el('div', { className: 'notice notice--warning' }, [icon('warning', 16), el('span', { text: 'Équipe indisponible. Vérifiez votre connexion puis réessayez.' })]));
    lignes.push(el('button', { type: 'button', className: 'pl-btn pl-btn--secondary', text: 'Réessayer', on: { click: () => chargerEquipe() } }));
  } else if (equipeUsers === null) {
    lignes.push(el('p', { className: 'pl-set-note pl-set-note--center', text: 'Chargement de l’équipe…' }));
  } else {
    lignes.push(...equipeUsers.filter(filtres[filtre] ?? filtres.tous).map((compte) => ligneCompte(compte, lectureSeule)));
    if (lignes.length === 0) {
      lignes.push(el('p', { className: 'pl-set-note pl-set-note--center', text: 'Aucun compte dans ce filtre.' }));
    }
  }

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
    filtreEquipe(filtre),
    el('div', { className: 'pl-group' }, lignes),
  ]);

  const header = sheetHeader({
    title: 'Équipe',
    subtitle: equipeUsers === null ? '' : `${equipeUsers.length} comptes`,
    onClose: () => setState({ screen: SCREENS.SETTINGS }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer l’équipe');

  // « Inviter » = création de compte (mot de passe temporaire) ; admin seul.
  const footer = lectureSeule
    ? null
    : el('div', { className: 'sheet-footer pl-footer' }, [
      primaryButton('Inviter', { onClick: () => ouvrirCompte('create') }),
    ]);

  const sheet = el('section', {
    className: 'sheet equipe-sheet pl-sheet',
    attrs: { 'aria-label': 'Équipe' },
  }, [header, content, footer, el('div', { className: 'pl-safe' })]);
  initSheet(sheet, { header, scroller: content });
  root.append(sheet);

  if (compteSheet && !lectureSeule) root.append(feuilleCompte(compteSheet));
}
