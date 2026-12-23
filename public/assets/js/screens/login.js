// Écran « Connexion » commun aux 3 rôles — maquette validée le 06/12/2026 (canevas « Loader et Connexion »).
// Le rendu est reconstruit à chaque activation (racine vidée à la sortie par app.js) ;
// les erreurs sont mises à jour directement dans le DOM pour garder la saisie.

import { el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { SCREENS, getState } from '../state.js';
import { apresConnexion } from '../auth.js';
import {
  animerEntreeNotification,
  animerFermetureFeuille,
  animerOuvertureFeuille,
  animerSortieConnexion,
  animerSortieNotification,
  terminerNavigationEnCours,
} from '../lg-animations.js';

const ERREUR_RESEAU = 'Pas de réseau. La connexion demande Internet.';
const SVG_NS = 'http://www.w3.org/2000/svg';

let enCours = false;

/** Crée un SVG à partir d'une liste de formes [balise, attributs] (jamais d'innerHTML). */
function svg(attrs, formes) {
  const racine = document.createElementNS(SVG_NS, 'svg');
  Object.entries({ 'aria-hidden': 'true', ...attrs }).forEach(([k, v]) => racine.setAttribute(k, String(v)));
  for (const [balise, a] of formes) {
    const forme = document.createElementNS(SVG_NS, balise);
    Object.entries(a).forEach(([k, v]) => forme.setAttribute(k, String(v)));
    racine.append(forme);
  }
  return racine;
}

const TRAIT = { fill: 'none', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

const iconeMail = () => svg({ width: 18, height: 18, viewBox: '0 0 24 24', stroke: '#8E8E93', ...TRAIT }, [
  ['rect', { x: 3, y: 5, width: 18, height: 14, rx: 3 }], ['path', { d: 'm4 7 8 6 8-6' }],
]);
const iconeCadenas = (couleur = '#8E8E93') => svg({ width: 18, height: 18, viewBox: '0 0 24 24', stroke: couleur, ...TRAIT }, [
  ['rect', { x: 5, y: 11, width: 14, height: 9, rx: 2.5 }], ['path', { d: 'M8 11V8a4 4 0 0 1 8 0v3' }],
]);
const iconeOeil = () => svg({ width: 20, height: 20, viewBox: '0 0 24 24', stroke: '#5C5C63', ...TRAIT }, [
  ['path', { d: 'M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z' }], ['circle', { cx: 12, cy: 12, r: 2.6 }],
]);
const iconeOeilBarre = () => svg({ width: 20, height: 20, viewBox: '0 0 24 24', stroke: '#5C5C63', ...TRAIT }, [
  ['path', { d: 'M3 3l18 18' }],
  ['path', { d: 'M10.6 6.2A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-3 3.4M6.6 7.6C4.4 9.1 3 12 3 12s4 6 9 6c1.3 0 2.5-.3 3.6-.8' }],
]);
const iconeErreur = () => svg({ width: 15, height: 15, viewBox: '0 0 24 24', stroke: '#B3141F', fill: 'none', 'stroke-width': '2.2', 'stroke-linecap': 'round' }, [
  ['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7.5v5.5M12 16.5v.01' }],
]);
const iconeSpinner = () => svg({ class: 'login-spin', width: 18, height: 18, viewBox: '0 0 24 24', stroke: '#FFFFFF', fill: 'none', 'stroke-width': '2.4', 'stroke-linecap': 'round' }, [
  ['path', { d: 'M12 3a9 9 0 1 0 9 9' }],
]);
const iconeChauffeur = () => svg({ width: 18, height: 18, viewBox: '0 0 24 24' }, [
  ['path', { d: 'M2 7h11v9H2zM13 10h4l3 3v3h-7z', fill: 'none', stroke: '#0A0A0A', 'stroke-width': '1.9', 'stroke-linejoin': 'round' }],
  ['circle', { cx: 6, cy: 17.5, r: 1.8, fill: '#D11F2B' }], ['circle', { cx: 16.5, cy: 17.5, r: 1.8, fill: '#D11F2B' }],
]);
const iconeDispatcher = () => svg({ width: 17, height: 17, viewBox: '0 0 24 24', stroke: '#FFFFFF', fill: 'none', 'stroke-width': '2', 'stroke-linecap': 'round' }, [
  ['rect', { x: 3.5, y: 5, width: 17, height: 15, rx: 3 }], ['path', { d: 'M3.5 10h17M8 3v4M16 3v4' }],
]);
const iconeAdmin = () => svg({ width: 17, height: 17, viewBox: '0 0 24 24', stroke: '#FFFFFF', fill: 'none', 'stroke-width': '2', 'stroke-linejoin': 'round' }, [
  ['path', { d: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z' }], ['path', { d: 'm9 12 2 2 4-4', 'stroke-linecap': 'round' }],
]);
const iconeCle = () => svg({ width: 28, height: 28, viewBox: '0 0 24 24', stroke: '#FFFFFF', ...TRAIT, 'stroke-width': '2' }, [
  ['circle', { cx: 8, cy: 15, r: 4 }], ['path', { d: 'M11 12l9-9M17 6l2 2M15 8l2 2' }],
]);

function tuileRole(classe, icone, libelle) {
  return el('div', { className: 'login-role' }, [
    el('span', { className: 'login-role__ic ' + classe }, [icone]),
    el('span', { className: 'login-role__name', text: libelle }),
  ]);
}

/** Construit l'écran Connexion une fois la racine vidée. */
export function renderLogin(root) {
  if (root.childElementCount > 0) return;

  const emailInput = el('input', {
    className: 'inp',
    attrs: { id: 'login-email', name: 'email', type: 'email', autocomplete: 'username', enterkeyhint: 'next' },
  });

  const passwordInput = el('input', {
    className: 'inp',
    attrs: {
      id: 'login-password',
      name: 'password',
      type: 'password',
      autocomplete: 'current-password',
      enterkeyhint: 'go',
      'aria-describedby': 'login-error',
    },
  });

  // Bouton œil : affiche ou masque le mot de passe.
  const boutonOeil = el('button', {
    className: 'login-eye',
    attrs: { type: 'button', 'aria-label': 'Afficher le mot de passe', 'aria-pressed': 'false' },
  }, [iconeOeil()]);
  boutonOeil.addEventListener('click', () => {
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    boutonOeil.setAttribute('aria-pressed', visible ? 'true' : 'false');
    boutonOeil.setAttribute('aria-label', visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
    boutonOeil.replaceChildren(visible ? iconeOeilBarre() : iconeOeil());
  });

  const champEmail = el('div', { className: 'login-field' }, [iconeMail(), emailInput]);
  const champMdp = el('div', { className: 'login-field login-field--pass' }, [iconeCadenas(), passwordInput, boutonOeil]);

  // Interrupteur « Rester connecté » : une vraie case à cocher, dessinée en interrupteur iOS.
  const keepCheckbox = el('input', {
    className: 'login-switch',
    attrs: { id: 'login-keep', type: 'checkbox', role: 'switch', checked: 'checked' },
  });
  keepCheckbox.checked = true;

  const alerte = el('p', { className: 'login-error', attrs: { id: 'login-error', role: 'alert' } });
  alerte.hidden = true;

  const libelleBouton = el('span', { text: 'Se connecter' });
  const bouton = el('button', { className: 'auth-submit login-submit', attrs: { type: 'submit' } }, [libelleBouton]);

  // Notification de verre en haut de l'écran en cas de refus.
  const notif = el('div', { className: 'lg login-notif', attrs: { role: 'status' } }, [
    el('span', { className: 'login-notif__ic' }, [iconeCadenas('#FFFFFF')]),
    el('div', { className: 'login-notif__txt' }, [
      el('strong', { text: 'Connexion refusée' }),
      el('span', { text: 'Vérifiez votre e-mail et votre mot de passe.' }),
    ]),
  ]);
  notif.hidden = true;
  let notifTimer = 0;

  const etape = (n, texte) => el('li', { className: 'login-forgot-sheet__step' }, [
    el('span', { className: 'login-forgot-sheet__num', attrs: { 'aria-hidden': 'true' }, text: String(n) }),
    el('span', { text: texte }),
  ]);

  // V1.7 : lien de réinitialisation par e-mail (réponse identique que le compte existe ou non).
  const emailOubli = el('input', {
    attrs: { type: 'email', autocomplete: 'email', 'aria-label': 'Votre e-mail', placeholder: 'Votre e-mail', maxlength: '190' },
  });
  const retourOubli = el('p', { className: 'login-forgot-sheet__retour', attrs: { role: 'status' } });
  const boutonLien = el('button', { className: 'login-forgot-sheet__ok', attrs: { type: 'submit' }, text: 'Recevoir un lien' });
  const formLien = el('form', {
    className: 'login-forgot-sheet__mail',
    attrs: { novalidate: '' },
    on: {
      submit: async (event) => {
        event.preventDefault();
        if (!emailOubli.value || !emailOubli.checkValidity()) {
          retourOubli.textContent = 'Entrez un e-mail valide.';
          return;
        }
        boutonLien.disabled = true;
        try {
          await apiRequest('auth.mdp.demander', { email: emailOubli.value });
          retourOubli.textContent = 'Si un compte existe avec cette adresse, un lien vient d’être envoyé.';
        } catch (erreur) {
          retourOubli.textContent = erreur?.message ?? 'Réessayez dans un instant.';
        } finally {
          boutonLien.disabled = false;
        }
      },
    },
  }, [emailOubli, boutonLien, retourOubli]);

  const carteOubli = el('div', { className: 'lg login-forgot-sheet' }, [
    el('span', { className: 'login-forgot-sheet__ic' }, [iconeCle()]),
    el('h2', { className: 'login-forgot-sheet__title', attrs: { id: 'login-forgot-title' }, text: 'Mot de passe oublié' }),
    el('p', {
      className: 'login-forgot-sheet__text',
      text: 'Recevez un lien par e-mail. Sans accès à votre boîte, voyez avec votre administrateur.',
    }),
    formLien,
    el('ol', { className: 'login-forgot-sheet__steps' }, [
      etape(1, 'Prévenez votre administrateur ou votre dispatcher.'),
      etape(2, 'Il vous crée un mot de passe temporaire depuis Équipe.'),
      etape(3, 'À la connexion, vous choisissez votre nouveau mot de passe.'),
    ]),
    el('button', {
      className: 'login-forgot-sheet__ok',
      attrs: { type: 'button' },
      text: 'Retour à la connexion',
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
  feuilleOubli.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') fermerOubli();
  });

  const montrerNotif = () => {
    window.clearTimeout(notifTimer);
    notif.hidden = false;
    animerEntreeNotification(notif);
    notifTimer = window.setTimeout(() => {
      animerSortieNotification(notif, () => { notif.hidden = true; });
    }, 4500);
  };

  const montrerErreur = (message, { identifiants = false } = {}) => {
    alerte.replaceChildren(iconeErreur(), el('span', { text: message }));
    alerte.hidden = false;
    champMdp.classList.toggle('is-invalid', identifiants);
    passwordInput.setAttribute('aria-invalid', identifiants ? 'true' : 'false');
    if (identifiants) montrerNotif();
  };

  const cacherErreur = () => {
    alerte.hidden = true;
    champMdp.classList.remove('is-invalid');
    passwordInput.setAttribute('aria-invalid', 'false');
  };

  passwordInput.addEventListener('input', () => champMdp.classList.remove('is-invalid'));

  const etatBouton = (chargement) => {
    bouton.disabled = chargement;
    bouton.classList.toggle('is-loading', chargement);
    libelleBouton.textContent = chargement ? 'Connexion…' : 'Se connecter';
    if (chargement) bouton.prepend(iconeSpinner());
    else bouton.querySelector('.login-spin')?.remove();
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
    etatBouton(true);
    try {
      const data = await apiRequest('auth.login', {
        email,
        password,
        rester_connecte: Boolean(keepCheckbox.checked),
      });
      window.clearTimeout(notifTimer);
      if (data?.utilisateur && ['admin', 'dispatcher'].includes(data.utilisateur.role) && !data.utilisateur.doitChangerMdp) {
        await animerSortieConnexion(win, credit);
      }
      apresConnexion(data, password);
    } catch (error) {
      if (getState().screen !== SCREENS.LOGIN) return;
      if (error?.code === 'LOGIN_REFUSED' && typeof error?.message === 'string') {
        montrerErreur(error.message, { identifiants: true });
      } else if (error?.name === 'AbortError') {
        // abandon volontaire : rien à afficher
      } else {
        montrerErreur(ERREUR_RESEAU);
      }
    } finally {
      enCours = false;
      if (getState().screen === SCREENS.LOGIN) etatBouton(false);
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
    el('div', { className: 'login-group' }, [
      el('label', { className: 'lbl', attrs: { for: 'login-email' }, text: 'E-mail' }),
      champEmail,
    ]),
    el('div', { className: 'login-group' }, [
      el('label', { className: 'lbl', attrs: { for: 'login-password' }, text: 'Mot de passe' }),
      champMdp,
    ]),
    alerte,
    el('div', { className: 'login-opts' }, [
      el('label', { className: 'login-keep', attrs: { for: 'login-keep' } }, [
        keepCheckbox,
        document.createTextNode('Rester connecté'),
      ]),
      el('button', {
        className: 'login-forgot-link',
        attrs: { type: 'button' },
        text: 'Mot de passe oublié ?',
        on: { click: () => ouvrirOubli() },
      }),
    ]),
    bouton,
  ]);

  // V1.7 : lien d'essai, seulement si les inscriptions sont ouvertes.
  const essai = el('a', {
    className: 'login-forgot-link login-essai',
    attrs: { href: 'inscription', hidden: 'hidden' },
    text: 'Essayer gratuitement 14 jours',
  });
  void apiRequest('inscription.etat', {}).then((data) => { essai.hidden = data?.ouverte !== true; }).catch(() => {});

  const icone = el('img', {
    className: 'login-icon',
    attrs: { src: 'assets/brand/prime-icon.svg', alt: 'Icône Prime Logistics', width: '72', height: '72' },
  });

  const win = el('div', { className: 'win' }, [
    el('div', { className: 'login-brand' }, [
      icone,
      el('h1', { className: 'login-title', text: 'Prime Logistics' }),
      el('p', { className: 'login-sub', text: 'Connectez-vous à votre espace' }),
    ]),
    form,
    essai,
    el('section', { className: 'gc login-roles', attrs: { 'aria-labelledby': 'login-roles-title' } }, [
      el('h2', { className: 'login-roles__ttl', attrs: { id: 'login-roles-title' }, text: 'Un seul compte, trois rôles' }),
      el('p', { className: 'login-roles__txt', text: 'L’application s’ouvre selon votre rôle.' }),
      el('div', { className: 'login-roles__grid' }, [
        tuileRole('login-role__ic--chauffeur', iconeChauffeur(), 'Chauffeur'),
        tuileRole('login-role__ic--dispatcher', iconeDispatcher(), 'Dispatcher'),
        tuileRole('login-role__ic--admin', iconeAdmin(), 'Administrateur'),
      ]),
    ]),
  ]);

  const credit = el('p', {
    className: 'lg login-credit',
    text: 'Développé par Prime Vision Solutions · 2026',
  });

  root.append(notif, win, credit, feuilleOubli);
}
