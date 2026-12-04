// V1.2 Design LG — feuille « Affecter une tournée » sur la fenêtre Planning
// assombrie (admin, dispatcher). TOURNÉE TYPE en choix unique (lentille),
// CHAUFFEUR avec son état réel (Libre / Déjà sur… / Peut faire la tournée),
// heure de départ, « Annuler » et « Affecter à X ». Données et actions :
// planning-actions.js (inchangé).

import { getState } from '../state.js';
import { getUtilisateur } from '../auth.js';
import { clear, el, icon } from '../ui/dom.js';
import { sheetHeader, sectionTitle } from '../ui/clarte.js';
import { initSheet } from '../ui/sheet.js';
import {
  patchAffectation, fermerAffectation, enregistrerAffectation, retirerAffectation, bandeauxDuJour,
  rechargerOptions,
} from '../planning-actions.js';

/** « Mercredi 9 déc. » pour la feuille (jour de l'affectation). */
function libelleDate(dateIso) {
  const date = new Date(`${dateIso}T12:00:00`);
  const texte = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(date);
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** « Karim » ou « Karim B. » pour les libellés de la feuille. */
function nomCourt(nom) {
  const parties = String(nom ?? '').trim().split(/\s+/);
  if (parties.length < 2) return parties[0] ?? '';
  return `${parties[0]} ${parties[1].charAt(0).toUpperCase()}.`;
}

/**
 * État réel d'un compte pour le jour de l'affectation :
 * « Déjà sur la Tournée 1 » (brun), « Peut faire la tournée » pour l'utilisateur
 * connecté, sinon « Libre » (vert).
 */
function etatCompte(compte, sheet) {
  const jours = getState().planningWeek?.days ?? [];
  const jour = jours.find((day) => day.date === sheet.date);
  const autre = (jour?.affectations ?? []).find((affectation) => affectation.chauffeur_id === compte.id
    && affectation.id !== sheet.affectationId);
  if (autre) return { texte: `Déjà sur ${autre.tourtype_nom}`, ton: 'brun' };
  if (compte.id === getUtilisateur()?.id) return { texte: 'Peut faire la tournée', ton: 'neutre' };
  return { texte: 'Libre', ton: 'vert' };
}

/** Puces de sélection : choisie = lentille (styles du design LG). */
function chipGroup(options, current, onSelect, label, detail) {
  const wrap = el('div', { className: 'pl-chips', attrs: { role: 'radiogroup', 'aria-label': label } });
  for (const option of options) {
    const chosen = option.id === current;
    const chip = el('button', {
      type: 'button',
      className: `pl-chip${chosen ? ' is-chosen' : ''}`,
      attrs: { role: 'radio', 'aria-checked': String(chosen) },
      on: { click: () => { if (!chosen) onSelect(option.id); } },
    }, [el('span', { className: 'pl-chip__label', text: option.nom })]);
    const etat = detail ? detail(option) : null;
    if (etat) {
      chip.append(el('span', { className: `lg-choice__state lg-choice__state--${etat.ton}`, text: etat.texte }));
    }
    wrap.append(chip);
  }
  return wrap;
}

/** « Mehdi trouvera sa tournée prête vendredi matin. » (renseignement). */
function phrasePret(sheet) {
  const chauffeur = getState().affectationOptions?.comptes
    ?.find((compte) => compte.id === sheet?.chauffeurId);
  const nom = nomCourt(chauffeur?.nom);
  if (nom === '') return '';
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const demain = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  let quand;
  if (sheet.date === aujourdhui) quand = 'ce matin';
  else if (sheet.date === demain) quand = 'demain matin';
  else quand = `${new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(new Date(`${sheet.date}T12:00:00`))} matin`;
  return `${nom} trouvera sa tournée prête ${quand}.`;
}

export function renderAffectation(root, state) {
  clear(root);
  const sheet = state.affectationSheet;
  const options = state.affectationOptions;
  const chargement = Boolean(state.affectationLoading);

  const header = sheetHeader({
    title: 'Affecter une tournée',
    subtitle: sheet ? libelleDate(sheet.date) : '',
    onClose: () => fermerAffectation(),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer l’affectation');

  let corps;
  if (chargement) {
    corps = el('div', { className: 'sheet-scroll pl-scroll' }, [
      el('p', { className: 'pl-set-note pl-set-note--center', text: 'Chargement…' }),
    ]);
  } else if (!options) {
    corps = el('div', { className: 'sheet-scroll pl-scroll' }, [
      el('div', { className: 'notice notice--warning' }, [icon('warning', 16), el('span', { text: 'Listes indisponibles. Vérifiez votre connexion puis réessayez.' })]),
      el('button', {
        type: 'button',
        className: 'pl-btn pl-btn--secondary',
        text: 'Réessayer',
        on: { click: () => void rechargerOptions() },
      }),
    ]);
  } else {
    const bandeaux = bandeauxDuJour();
    const groupe = el('div', { className: 'affectation-body' });

    groupe.append(sectionTitle('Tournée type'));
    groupe.append(chipGroup(
      options.tourtypes,
      sheet.tourtypeId,
      (id) => patchAffectation({ tourtypeId: id }),
      'Tournée type',
    ));
    // Raison si le type est déjà retenu ce jour-là : la même journée est fuse.
    for (const bandeau of bandeaux) {
      groupe.append(el('div', { className: 'lg-second affectation-conflit', text: bandeau }));
    }

    groupe.append(sectionTitle('Chauffeur'));
    groupe.append(chipGroup(
      options.comptes,
      sheet.chauffeurId,
      (id) => patchAffectation({ chauffeurId: id }),
      'Chauffeur',
      (compte) => etatCompte(compte, sheet),
    ));

    groupe.append(sectionTitle('Départ'));
    groupe.append(el('div', { className: 'pl-group affectation-depart' }, [
      el('label', { className: 'affectation-depart__label', attrs: { for: 'affectation-depart' }, text: 'Heure de départ' }),
      el('input', {
        className: 'affectation-depart__input',
        attrs: { id: 'affectation-depart', type: 'time', value: sheet.depart ?? '' },
        on: { change: (event) => patchAffectation({ depart: event.currentTarget.value || sheet.departDefaut }) },
      }),
    ]));

    if (sheet.error) {
      groupe.append(el('div', { className: 'notice notice--error affectation-erreur' }, [
        icon('warning', 16), el('span', { text: sheet.error }),
      ]));
    }

    corps = el('div', { className: 'sheet-scroll pl-scroll' }, [groupe]);
  }

  const phrase = sheet ? phrasePret(sheet) : '';
  const pied = el('div', { className: 'lg-foot affectation-foot' }, [
    sheet?.affectationId
      ? el('button', {
        type: 'button',
        className: 'lg-btn lg-btn--danger',
        text: 'Retirer',
        attrs: { disabled: Boolean(sheet?.saving) },
        on: { click: () => void retirerAffectation() },
      })
      : null,
    el('div', { className: 'lg-foot__row' }, [
      el('button', {
        type: 'button',
        className: 'lg-btn lg-btn--glass',
        text: 'Annuler',
        on: { click: () => fermerAffectation() },
      }),
      el('button', {
        type: 'button',
        className: 'lg-btn lg-btn--primary',
        text: sheet?.affectationId
          ? 'Enregistrer'
          : `Affecter à ${nomCourt(options?.comptes?.find((compte) => compte.id === sheet?.chauffeurId)?.nom) || '—'}`,
        attrs: { disabled: !sheet?.tourtypeId || !sheet?.chauffeurId || Boolean(sheet?.saving) },
        on: { click: () => void enregistrerAffectation() },
      }),
    ]),
    phrase ? el('p', { className: 'lg-second lg-foot__note', text: phrase }) : null,
  ]);

  const node = el('section', {
    className: 'sheet affectation-sheet pl-sheet',
    attrs: { 'aria-label': 'Affecter une tournée' },
  }, [header, corps, pied, el('div', { className: 'pl-safe' })]);

  initSheet(node, { header, scroller: corps });
  root.append(node);
}