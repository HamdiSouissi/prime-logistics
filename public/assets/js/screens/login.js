// V1.2 M4a — Écran « Connexion » (plein écran, sans carte), spec M4.
// Le rendu est reconstruit à chaque activation (écran fermé → racine vidée
// par app.js) ; les mises à jour d'erreur sont faites en direct dans le DOM
// pour ne jamais perdre la saisie en cours.

import { el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { SCREENS, getState } from '../state.js';
import { apresConnexion } from '../auth.js';

const ERREUR_RESEAU = 'Pas de réseau. La connexion demande Internet.';

let enCours = false;

/** Construit l'écran une fois la racine vidée (chaque activation). */
export function renderLogin(root) {
  if (root.childElementCount > 0) return;

  let alerte = null;
  let bouton = null;
  const champs = { email: null, password: null };

  const fieldRow = ({ label, type, autocomplete, withToggle = false, name }) => {
    const input = el('input', {
      attrs: {
        type,
        id: `login-${name}`,
        name,
        autocomplete,
        enterkeyhint: 'go',
        'aria-label': label,
      },
      className: 'auth-field__input',
      on: {
        input: () => majBouton(),
        keydown: (event) => {
          if (event.key === 'Enter' && !bouton.disabled) void soumettre();
        },
      },
    });

    const field = el('div', { className: 'auth-field' }, [input]);
    const row = el('div', { className: 'auth-row' }, [
      el('label', { className: 'auth-field__label', attrs: { for: input.id }, text: label }),
      field,
    ]);

    if (withToggle) {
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
      row.append(lien);
      row.classList.add('auth-row--toggle');
    }

    return { row, input };
  };

  const majBouton = () => {
    bouton.disabled = enCours || champs.email.value === '' || champs.password.value === '';
  };

  const montrerErreur = (message) => {
    if (!alerte) return;
    alerte.replaceChildren(
      el('span', { className: 'auth-alert__badge', attrs: { 'aria-hidden': 'true' }, text: '!' }),
      el('span', { className: 'auth-alert__text', text: message }),
    );
    alerte.hidden = false;
  };

  const cacherErreur = () => {
    if (alerte) alerte.hidden = true;
  };

  const soumettre = async () => {
    if (enCours) return;
    enCours = true;
    cacherErreur();
    bouton.disabled = true;
    bouton.textContent = 'Connexion…';
    const email = champs.email.value;
    const password = champs.password.value;
    try {
      const data = await apiRequest('auth.login', { email, password });
      apresConnexion(data, password);
    } catch (error) {
      if (getState().screen !== SCREENS.LOGIN) return; // déjà basculé (expiration)
      if (error?.code === 'LOGIN_REFUSED' && typeof error?.message === 'string') {
        montrerErreur(error.message);
      } else if (error?.name === 'AbortError') {
        // abandon volontaire : rien à afficher
      } else {
        montrerErreur(ERREUR_RESEAU);
      }
    } finally {
      enCours = false;
      if (getState().screen === SCREENS.LOGIN) {
        bouton.textContent = 'Se connecter';
        majBouton();
      }
    }
  };

  const emailField = fieldRow({
    label: 'E-mail',
    type: 'email',
    autocomplete: 'username',
    name: 'email',
  });
  const passwordField = fieldRow({
    label: 'Mot de passe',
    type: 'password',
    autocomplete: 'current-password',
    withToggle: true,
    name: 'password',
  });
  champs.email = emailField.input;
  champs.password = passwordField.input;

  alerte = el('div', {
    className: 'auth-alert',
    attrs: { role: 'alert' },
  });
  alerte.hidden = true;

  bouton = el('button', {
    type: 'button',
    className: 'btn btn--primary auth-submit',
    text: 'Se connecter',
    attrs: { 'aria-label': 'Se connecter' },
    on: { click: () => void soumettre() },
  });
  majBouton();

  root.append(
    el('div', { className: 'auth-screen' }, [
      el('div', { className: 'auth-body' }, [
        el('img', {
          className: 'auth-logo',
          attrs: { src: 'assets/brand/prime-icon.svg', alt: 'Prime Logistics', width: '76' },
        }),
        el('h1', { className: 'auth-title', text: 'Prime Logistics' }),
        el('p', { className: 'auth-subtitle', text: 'Connectez-vous à votre espace' }),
        el('div', { className: 'auth-group', attrs: { role: 'group', 'aria-label': 'Identifiants' } }, [
          emailField.row,
          passwordField.row,
        ]),
        alerte,
        bouton,
        el('p', { className: 'auth-note', text: 'Mot de passe oublié ? Demandez à votre responsable.' }),
        el('div', { className: 'lg-notice auth-roles' }, [
          el('strong', { text: 'Un seul compte, trois rôles' }),
          el('span', { text: 'Administrateur, dispatcher ou chauffeur : votre compte ouvre le bon espace.' }),
        ]),
      ]),
      el('p', { className: 'auth-footer', text: 'Développé par Prime Vision Solutions · 2026' }),
    ]),
  );

}
