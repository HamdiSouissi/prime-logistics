// V1.3 Design LG — Écran « Connexion » fidèle à docs/maquettes/mobile-dispatcher/Connexion.html.
// Le rendu est reconstruit à chaque activation (racine vidée à la sortie par app.js) ;
// les erreurs sont mises à jour directement dans le DOM pour garder la saisie.

import { el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { SCREENS, getState } from '../state.js';
import { apresConnexion } from '../auth.js';
import {
  animerFermetureFeuille,
  animerOuvertureFeuille,
  animerSortieConnexion,
  terminerNavigationEnCours,
} from '../lg-animations.js';

const ERREUR_RESEAU = 'Pas de réseau. La connexion demande Internet.';
const SVG_NS = 'http://www.w3.org/2000/svg';

let enCours = false;

function creerIconeCamion() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '44');
  svg.setAttribute('height', '30');
  svg.setAttribute('viewBox', '0 0 44 30');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M3 6h22v15H3zM25 11h8l6 6v4H25z');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', '#fff');
  path.setAttribute('stroke-width', '2.4');
  path.setAttribute('stroke-linejoin', 'round');
  const r1 = document.createElementNS(SVG_NS, 'circle');
  r1.setAttribute('cx', '11');
  r1.setAttribute('cy', '23');
  r1.setAttribute('r', '3.2');
  r1.setAttribute('fill', '#E5202E');
  const r2 = document.createElementNS(SVG_NS, 'circle');
  r2.setAttribute('cx', '32');
  r2.setAttribute('cy', '23');
  r2.setAttribute('r', '3.2');
  r2.setAttribute('fill', '#E5202E');
  svg.append(path, r1, r2);
  return svg;
}

function creerIconeRoles() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const c1 = document.createElementNS(SVG_NS, 'circle');
  c1.setAttribute('cx', '9');
  c1.setAttribute('cy', '8.5');
  c1.setAttribute('r', '3.4');
  c1.setAttribute('fill', '#fff');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M2.5 20c.6-3.8 3.2-5.6 6.5-5.6s5.9 1.8 6.5 5.6z');
  p.setAttribute('fill', '#fff');
  const c2 = document.createElementNS(SVG_NS, 'circle');
  c2.setAttribute('cx', '17');
  c2.setAttribute('cy', '9.5');
  c2.setAttribute('r', '2.7');
  c2.setAttribute('fill', '#fff');
  c2.setAttribute('opacity', '.85');
  svg.append(c1, p, c2);
  return svg;
}

/** Construit l'écran Connexion une fois la racine vidée. */
export function renderLogin(root) {
  if (root.childElementCount > 0) return;

  const emailInput = el('input', {
    className: 'inp',
    attrs: {
      id: 'login-email',
      name: 'email',
      type: 'email',
      autocomplete: 'username',
      enterkeyhint: 'next',
    },
  });

  const passwordInput = el('input', {
    className: 'inp',
    attrs: {
      id: 'login-password',
      name: 'password',
      type: 'password',
      autocomplete: 'current-password',
      enterkeyhint: 'go',
    },
  });

  const keepCheckbox = el('input', {
    className: 'login-check',
    attrs: {
      id: 'login-keep',
      type: 'checkbox',
      checked: 'checked',
    },
  });
  keepCheckbox.checked = true;

  const alerte = el('div', {
    className: 'auth-alert login-alert',
    attrs: { role: 'alert' },
  });
  alerte.hidden = true;

  const bouton = el('button', {
    type: 'submit',
    className: 'auth-submit login-submit',
    text: 'Se connecter',
  });

  const carteOubli = el('div', { className: 'lg login-forgot-sheet' }, [
    el('h2', { className: 'login-forgot-sheet__title', attrs: { id: 'login-forgot-title' }, text: 'Mot de passe oublié ?' }),
    el('p', {
      className: 'login-forgot-sheet__text',
      text: 'Demand\u0065z à votre administrateur de réinitialiser votre mot de passe depuis Équipe.',
    }),
    el('button', {
      type: 'button',
      className: 'login-forgot-sheet__ok',
      text: 'OK',
      on: { click: () => fermerOubli() },
    }),
  ]);

  const feuilleOubli = el('div', {
    className: 'login-forgot-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'login-forgot-title' },
  }, [carteOubli]);
  feuilleOubli.hidden = true;

  function fermerOubli() {
    if (feuilleOubli.hidden) return;
    animerFermetureFeuille(carteOubli, feuilleOubli, () => {
      feuilleOubli.hidden = true;
    });
  }

  function ouvrirOubli() {
    terminerNavigationEnCours();
    feuilleOubli.hidden = false;
    animerOuvertureFeuille(carteOubli, feuilleOubli);
  }

  feuilleOubli.addEventListener('click', (event) => {
    if (event.target === feuilleOubli) fermerOubli();
  });

  const montrerErreur = (message) => {
    alerte.replaceChildren(
      el('span', { className: 'auth-alert__badge', attrs: { 'aria-hidden': 'true' }, text: '!' }),
      el('span', { className: 'auth-alert__text', text: message }),
    );
    alerte.hidden = false;
  };

  const cacherErreur = () => {
    alerte.hidden = true;
  };

  const soumettre = async () => {
    if (enCours) return;
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (email === '' || password === '') {
      montrerErreur('Renseignez votre e-mail et votre mot de passe.');
      return;
    }
    enCours = true;
    cacherErreur();
    bouton.disabled = true;
    bouton.textContent = 'Connexion…';
    try {
      const data = await apiRequest('auth.login', {
        email,
        password,
        rester_connecte: Boolean(keepCheckbox.checked),
      });
      if (data?.utilisateur && data.utilisateur.role !== 'chauffeur' && !data.utilisateur.doitChangerMdp) {
        await animerSortieConnexion(win, credit);
      }
      apresConnexion(data, password);
    } catch (error) {
      if (getState().screen !== SCREENS.LOGIN) return;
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
        bouton.disabled = false;
        bouton.textContent = 'Se connecter';
      }
    }
  };

  const form = el('form', {
    className: 'login-form',
    attrs: { novalidate: '' },
    on: {
      submit: (event) => {
        event.preventDefault();
        void soumettre();
      },
    },
  }, [
    el('div', {}, [
      el('label', { className: 'lbl', attrs: { for: 'login-email' }, text: 'E-mail' }),
      emailInput,
    ]),
    el('div', {}, [
      el('label', { className: 'lbl', attrs: { for: 'login-password' }, text: 'Mot de passe' }),
      passwordInput,
    ]),
    el('div', { className: 'login-opts' }, [
      el('label', { className: 'login-keep', attrs: { for: 'login-keep' } }, [
        keepCheckbox,
        document.createTextNode('Rester connecté'),
      ]),
      el('button', {
        type: 'button',
        className: 'login-forgot-link',
        text: 'Mot de passe oublié ?',
        on: {
          click: () => ouvrirOubli(),
        },
      }),
    ]),
    alerte,
    bouton,
  ]);

  const win = el('div', { className: 'win' }, [
    el('div', { className: 'login-brand' }, [
      el('div', {
        className: 'login-icon',
        attrs: { role: 'img', 'aria-label': 'Icône Prime Logistics' },
      }, [creerIconeCamion()]),
      el('h1', { className: 'login-title', text: 'Prime Logistics' }),
      el('p', { className: 'login-sub', text: 'Connectez-vous à votre espace' }),
    ]),
    form,
    el('div', { className: 'gc login-roles' }, [
      el('span', { className: 'login-roles__ic' }, [creerIconeRoles()]),
      el('div', {}, [
        el('div', { className: 'login-roles__ttl', text: 'Un seul compte, trois rôles' }),
        el('p', {
          className: 'login-roles__txt',
          text: 'Le chauffeur arrive sur sa tournée du jour. L’administrateur et le dispatcher arrivent sur le planning.',
        }),
      ]),
    ]),
  ]);

  const credit = el('p', {
    className: 'lg login-credit',
    text: 'Développé par Prime Vision Solutions · 2026',
  });

  root.append(win, credit, feuilleOubli);
}
