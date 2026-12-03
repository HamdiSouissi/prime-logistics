// V1.2 M4c : feuille « Affectation » (création ou modification d'une
// affectation du planning). Légendes TOURNÉE TYPE / CHAUFFEUR en puces,
// champ DÉPART pré-rempli, bandeau de conflit, pied Retirer + Enregistrer.

import { getState } from '../state.js';
import { clear, el, icon } from '../ui/dom.js';
import { sheetHeader, primaryButton, secondaryButton } from '../ui/clarte.js';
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

/** Puces de sélection : choisie = fond noir, texte blanc (comme addpoint). */
function chipGroup(options, current, onSelect, label) {
  const wrap = el('div', { className: 'pl-chips', attrs: { role: 'radiogroup', 'aria-label': label } });
  for (const option of options) {
    const chosen = option.id === current;
    const chip = el('button', {
      type: 'button',
      className: `pl-chip${chosen ? ' is-chosen' : ''}`,
      attrs: { role: 'radio', 'aria-checked': String(chosen) },
      on: { click: () => { if (!chosen) onSelect(option.id); } },
    }, [el('span', { className: 'pl-chip__label', text: option.nom })]);
    wrap.append(chip);
  }
  return wrap;
}

function legende(texte) {
  return el('div', { className: 'pl-section' }, [
    el('span', { className: 'pl-section__title', text: texte }),
  ]);
}

export function renderAffectation(root, state) {
  clear(root);
  const sheet = state.affectationSheet;
  const options = state.affectationOptions;
  const chargement = Boolean(state.affectationLoading);

  const header = sheetHeader({
    title: 'Affectation',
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

    groupe.append(legende('TOURNÉE TYPE'));
    groupe.append(chipGroup(options.tourtypes, sheet.tourtypeId, (id) => patchAffectation({ tourtypeId: id }), 'Tournée type'));

    groupe.append(legende('CHAUFFEUR'));
    groupe.append(chipGroup(options.comptes, sheet.chauffeurId, (id) => patchAffectation({ chauffeurId: id }), 'Chauffeur'));

    groupe.append(legende('DÉPART'));
    groupe.append(el('div', { className: 'pl-group affectation-depart' }, [
      el('label', { className: 'affectation-depart__label', attrs: { for: 'affectation-depart' }, text: 'Heure de départ' }),
      el('input', {
        className: 'affectation-depart__input',
        attrs: { id: 'affectation-depart', type: 'time', value: sheet.depart ?? '' },
        on: { change: (event) => patchAffectation({ depart: event.currentTarget.value || sheet.departDefaut }) },
      }),
    ]));

    for (const bandeau of bandeaux) {
      groupe.append(el('div', { className: 'notice notice--warning affectation-conflit' }, [
        icon('warning', 16), el('span', { text: bandeau }),
      ]));
    }
    if (sheet.error) {
      groupe.append(el('div', { className: 'notice notice--error affectation-erreur' }, [
        icon('warning', 16), el('span', { text: sheet.error }),
      ]));
    }

    corps = el('div', { className: 'sheet-scroll pl-scroll' }, [groupe]);
  }

  const pied = el('div', { className: 'affectation-foot' }, [
    sheet?.affectationId
      ? secondaryButton('Retirer', {
        onClick: () => void retirerAffectation(),
        disabled: Boolean(sheet?.saving),
        className: 'affectation-foot__remove',
      })
      : null,
    primaryButton('Enregistrer', {
      disabled: !sheet?.tourtypeId || !sheet?.chauffeurId || Boolean(sheet?.saving),
      onClick: () => void enregistrerAffectation(),
      className: 'affectation-foot__save',
    }),
  ]);

  const node = el('section', {
    className: 'sheet affectation-sheet pl-sheet',
    attrs: { 'aria-label': 'Affectation' },
  }, [header, corps, pied, el('div', { className: 'pl-safe' })]);

  initSheet(node, { header, scroller: corps });
  root.append(node);
}
