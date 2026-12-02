// V1.2 M4a — Écran « Choisir son mot de passe » (première connexion ou après
// réinitialisation), même gabarit que Connexion. Le mot de passe temporaire
// (champ « current » d'auth.password) vient de la mémoire d'auth.js : si la
// page a été rechargée, il est inconnu et l'écran ne s'affiche pas (app.js
// montre « Connexion » à la place) ; par sécurité ce rendu renforce la règle.

import { el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { SCREENS, getState, setState } from '../state.js';
import { apresChangementMdp, getMotDePasseTemporaire } from '../auth.js';

const ERREUR_RESEAU = 'Pas de réseau. La connexion demande Internet.';
const ERREUR_LONGUEUR = 'Au moins 10 caractères.';
const ERREUR_DIFFERENTS = 'Les deux mots de passe sont différents.';

let enCours = false;

export function renderPassword(root) {
  if (root.childElementCount > 0) return;
  // Séance sans mot de passe temporaire connu (rechargement) : retour Connexion.
  if (getMotDePasseTemporaire() === null) {
    setState({ screen: SCREENS.LOGIN });
    return;
  }

  let alerte = null;
  let bouton = null;
  const champs = { password: null, confirm: null };

  const majBouton = () => {
    // Même règle que « Se connecter » : désactivé tant qu'un champ est vide.
    bouton.disabled = enCours || champs.password.value === '' || champs.confirm.value === '';
  };

  const fieldRow = ({ label, name, autocomplete }) => {
    const input = el('input', {
      attrs: {
        type: 'password',
        id: `password-${name}`,
        name,
        autocomplete,
        enterkeyhint: 'done',
        'aria-label': label,
      },
      className: 'auth-field__input',
      on: {
        input: () => majBouton(),
      },
    });

    const lien = el('button', {
      type: 'button',
      className: 'auth-field__toggle',
      text: 'Afficher',
      attrs: { 'aria-label': `Afficher ${label.toLowerCase()}` },
      on: {
        click: () => {
          const visible = input.getAttribute('type') === 'text';
          input.setAttribute('type', visible ? 'password' : 'text');
          lien.textContent = visible ? 'Afficher' : 'Masquer';
          lien.setAttribute('aria-label', `${visible ? 'Afficher' : 'Masquer'} ${label.toLowerCase()}`);
          input.focus({ preventScroll: true });
        },
      },
    });

    const row = el('div', { className: 'auth-row auth-row--toggle' }, [
      el('label', { className: 'auth-field__label', attrs: { for: input.id }, text: label }),
      el('div', { className: 'auth-field' }, [input]),
      lien,
    ]);

    return { row, input };
  };

  const montrerErreur = (message) => {
    if (!alerte) return;
    alerte.replaceChildren(
      el('span', { className: 'auth-alert__badge', attrs: { 'aria-hidden': 'true' }, text: '!' }),
      el('span', { className: 'auth-alert__text', text: message }),
    );
    alerte.hidden = false;
  };

  const soumettre = async () => {
    if (enCours) return;
    const nouveau = champs.password.value;
    const confirmation = champs.confirm.value;
    // Vérifications côté client, textes exacts de la spec.
    if (nouveau.length < 10) {
      montrerErreur(ERREUR_LONGUEUR);
      return;
    }
    if (nouveau !== confirmation) {
      montrerErreur(ERREUR_DIFFERENTS);
      return;
    }
    enCours = true;
    cacherErreur();
    bouton.disabled = true;
    try {
      await apiRequest('auth.password', {
        current: getMotDePasseTemporaire(),
        password: nouveau,
      });
      apresChangementMdp();
    } catch (error) {
      if (getState().screen !== SCREENS.PASSWORD) return;
      if (error?.name === 'AbortError') return;
      // Message du serveur affiché tel quel (INVALID_PASSWORD, PASSWORD_REFUSED…).
      montrerErreur(typeof error?.message === 'string' && error.message !== '' ? error.message : ERREUR_RESEAU);
    } finally {
      enCours = false;
      if (getState().screen === SCREENS.PASSWORD) {
        bouton.disabled = false;
        majBouton();
      }
    }
  };

  const cacherErreur = () => {
    if (alerte) alerte.hidden = true;
  };

  const nouveauField = fieldRow({ label: 'Nouveau mot de passe', name: 'new', autocomplete: 'new-password' });
  const confirmField = fieldRow({ label: 'Confirmer', name: 'confirm', autocomplete: 'new-password' });
  champs.password = nouveauField.input;
  champs.confirm = confirmField.input;

  alerte = el('div', { className: 'auth-alert', attrs: { role: 'alert' } });
  alerte.hidden = true;

  bouton = el('button', {
    type: 'button',
    className: 'btn btn--primary auth-submit',
    text: 'Enregistrer',
    attrs: { 'aria-label': 'Enregistrer' },
    on: { click: () => void soumettre() },
  });
  majBouton();

  root.append(
    el('div', { className: 'auth-screen' }, [
      el('div', { className: 'auth-body' }, [
        el('img', {
          className: 'auth-logo',
          attrs: { src: 'assets/brand/prime-logo.svg', alt: 'Prime Logistics', width: '180' },
        }),
        el('h1', { className: 'auth-title', text: 'Nouveau mot de passe' }),
        el('p', { className: 'auth-subtitle', text: 'Au moins 10 caractères.' }),
        el('div', { className: 'auth-group', attrs: { role: 'group', 'aria-label': 'Nouveau mot de passe' } }, [
          nouveauField.row,
          confirmField.row,
        ]),
        alerte,
        bouton,
      ]),
      el('p', { className: 'auth-footer', text: 'Développé par Prime Vision Solutions · 2026' }),
    ]),
  );
}
