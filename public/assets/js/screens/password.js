// Écran « Choisir son mot de passe » (première connexion ou depuis Réglages) :
// même design Liquid Glass que Connexion (carte floutée, fenêtre de verre 420 px, pilules 46 px).

import { el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { SCREENS, getState, setState } from '../state.js';
import {
  apresChangementMdp,
  apresDeconnexion,
  getMotDePasseTemporaire,
  purgerDonneesLocales,
} from '../auth.js';
import { endpointPushActuel } from '../push.js';
import {
  animerEntreeNotification,
  animerSortieNotification,
} from '../lg-animations.js';

const ERREUR_RESEAU = 'Pas de réseau. La connexion demande Internet.';
const ERREUR_LONGUEUR = 'Au moins 10 caractères.';
const ERREUR_MAX = '72 caractères au maximum.';
const ERREUR_DIFFERENTS = 'Les deux mots de passe ne correspondent pas.';
const SVG_NS = 'http://www.w3.org/2000/svg';

let enCours = false;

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
const iconeCoche = () => svg({ width: 13, height: 13, viewBox: '0 0 24 24', stroke: 'currentColor', fill: 'none', 'stroke-width': '2.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
  ['path', { d: 'M5 12.5l4.5 4.5L19 7' }],
]);

function octetsUtf8(str) {
  try {
    return new TextEncoder().encode(str).length;
  } catch {
    return str.length;
  }
}

export function renderPassword(root) {
  if (root.childElementCount > 0) return;
  const volontaire = getState().passwordChange === true;
  if (!volontaire && getMotDePasseTemporaire() === null) {
    setState({ screen: SCREENS.LOGIN });
    return;
  }

  let notifTimer = 0;
  const notifTitre = el('strong', { text: 'Erreur' });
  const notifDetail = el('span', { text: '' });
  const notif = el('div', { className: 'lg login-notif', attrs: { role: 'status' } }, [
    el('span', { className: 'login-notif__ic' }, [iconeCadenas('#FFFFFF')]),
    el('div', { className: 'login-notif__txt' }, [notifTitre, notifDetail]),
  ]);
  notif.hidden = true;

  const montrerNotif = (titre, detail) => {
    window.clearTimeout(notifTimer);
    notifTitre.textContent = titre;
    notifDetail.textContent = detail;
    notif.hidden = false;
    animerEntreeNotification(notif);
    notifTimer = window.setTimeout(() => animerSortieNotification(notif, () => { notif.hidden = true; }), 4500);
  };

  const creerChamp = ({ label, name, autocomplete }) => {
    const input = el('input', {
      className: 'inp',
      attrs: {
        type: 'password',
        id: `password-${name}`,
        name,
        autocomplete,
        enterkeyhint: name === 'confirm' ? 'done' : 'next',
        'aria-label': label,
      },
    });
    const eye = el('button', {
      type: 'button',
      className: 'login-eye',
      attrs: { 'aria-label': `Afficher ${label.toLowerCase()}`, 'aria-pressed': 'false' },
    }, [iconeOeil()]);
    eye.addEventListener('click', () => {
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      eye.setAttribute('aria-pressed', visible ? 'true' : 'false');
      eye.setAttribute('aria-label', `${visible ? 'Masquer' : 'Afficher'} ${label.toLowerCase()}`);
      eye.replaceChildren(visible ? iconeOeilBarre() : iconeOeil());
      input.focus({ preventScroll: true });
    });
    const wrap = el('div', { className: 'login-field login-field--pass' }, [iconeCadenas(), input, eye]);
    const group = el('div', { className: 'login-group' }, [
      el('label', { className: 'lbl', attrs: { for: input.id }, text: label }),
      wrap,
    ]);
    return { group, wrap, input };
  };

  const currentField = volontaire
    ? creerChamp({ label: 'Mot de passe actuel', name: 'current', autocomplete: 'current-password' })
    : null;
  const nouveauField = creerChamp({ label: 'Nouveau mot de passe', name: 'new', autocomplete: 'new-password' });
  const confirmField = creerChamp({ label: 'Confirmer le mot de passe', name: 'confirm', autocomplete: 'new-password' });

  // Règles exactes du serveur (AuthService.php : min 10 caractères, max 72 octets).
  const ruleMin = el('li', { className: 'pwd-rule' }, [iconeCoche(), el('span', { text: 'Au moins 10 caractères' })]);
  const ruleMax = el('li', { className: 'pwd-rule is-ok' }, [iconeCoche(), el('span', { text: '72 caractères au maximum' })]);
  const rulesList = el('ul', { className: 'pwd-rules', attrs: { 'aria-label': 'Règles du mot de passe' } }, [ruleMin, ruleMax]);
  nouveauField.group.append(rulesList);

  const erreurActuel = el('p', { className: 'login-error', attrs: { role: 'alert' } });
  erreurActuel.hidden = true;
  if (currentField) currentField.group.append(erreurActuel);

  const alerte = el('p', { className: 'login-error', attrs: { role: 'alert' } });
  alerte.hidden = true;

  const libelleBouton = el('span', { text: 'Enregistrer et continuer' });
  const bouton = el('button', {
    type: 'submit',
    className: 'auth-submit login-submit',
  }, [libelleBouton]);

  const reglesValides = () => {
    const val = nouveauField.input.value;
    const lenOk = [...val].length >= 10;
    const maxOk = val.length === 0 || octetsUtf8(val) <= 72;
    ruleMin.classList.toggle('is-ok', lenOk);
    ruleMax.classList.toggle('is-ok', maxOk);
    return lenOk && octetsUtf8(val) <= 72;
  };

  const majBouton = () => {
    const okRegles = reglesValides();
    const okConfirm = nouveauField.input.value !== '' && nouveauField.input.value === confirmField.input.value;
    const okActuel = !volontaire || currentField.input.value !== '';
    bouton.disabled = enCours || !okRegles || !okConfirm || !okActuel;
  };

  const etatBouton = (chargement) => {
    bouton.disabled = chargement;
    bouton.classList.toggle('is-loading', chargement);
    if (chargement) {
      libelleBouton.textContent = 'Enregistrement…';
      bouton.replaceChildren(iconeSpinner(), libelleBouton);
    } else {
      libelleBouton.textContent = 'Enregistrer et continuer';
      bouton.replaceChildren(libelleBouton);
      majBouton();
    }
  };

  const cacherErreurs = () => {
    alerte.hidden = true;
    erreurActuel.hidden = true;
    nouveauField.wrap.classList.remove('is-invalid');
    confirmField.wrap.classList.remove('is-invalid');
    currentField?.wrap.classList.remove('is-invalid');
  };

  const montrerErreur = (message, { champ = confirmField, notifTitreTxt = 'Mot de passe invalide' } = {}) => {
    alerte.replaceChildren(iconeErreur(), el('span', { text: message }));
    alerte.hidden = false;
    champ?.wrap.classList.add('is-invalid');
    montrerNotif(notifTitreTxt, message);
  };

  const montrerErreurActuel = (message) => {
    erreurActuel.replaceChildren(iconeErreur(), el('span', { text: message }));
    erreurActuel.hidden = false;
    currentField?.wrap.classList.add('is-invalid');
    montrerNotif('Mot de passe refusé', message);
  };

  for (const champ of [currentField?.input, nouveauField.input, confirmField.input]) {
    if (!champ) continue;
    champ.addEventListener('input', () => {
      cacherErreurs();
      majBouton();
    });
  }

  const soumettre = async () => {
    if (enCours) return;
    const nouveau = nouveauField.input.value;
    const confirmation = confirmField.input.value;
    if ([...nouveau].length < 10) {
      montrerErreur(ERREUR_LONGUEUR, { champ: nouveauField });
      return;
    }
    if (octetsUtf8(nouveau) > 72) {
      montrerErreur(ERREUR_MAX, { champ: nouveauField });
      return;
    }
    if (nouveau !== confirmation) {
      montrerErreur(ERREUR_DIFFERENTS, { champ: confirmField });
      return;
    }

    enCours = true;
    cacherErreurs();
    etatBouton(true);
    try {
      await apiRequest('auth.password', {
        current: volontaire ? currentField.input.value : getMotDePasseTemporaire(),
        password: nouveau,
      });
      const { show } = await import('../ui/island.js');
      if (volontaire) {
        setState({ screen: SCREENS.SETTINGS, passwordChange: false });
        show({ icon: 'check', tone: 'success', title: 'Mot de passe enregistré', duration: 2200 });
      } else {
        apresChangementMdp();
        show({ icon: 'check', tone: 'success', title: 'Mot de passe enregistré', duration: 2200 });
      }
    } catch (error) {
      if (getState().screen !== SCREENS.PASSWORD) return;
      if (error?.name === 'AbortError') return;
      if (volontaire && (error?.code === 'PASSWORD_REFUSED' || error?.status === 403)) {
        montrerErreurActuel('Mot de passe actuel incorrect');
        return;
      }
      montrerErreur(
        typeof error?.message === 'string' && error.message !== '' ? error.message : ERREUR_RESEAU,
        { champ: nouveauField, notifTitreTxt: 'Enregistrement impossible' }
      );
    } finally {
      enCours = false;
      if (getState().screen === SCREENS.PASSWORD) etatBouton(false);
    }
  };

  const form = el('form', {
    className: 'login-form',
    attrs: { novalidate: 'novalidate' },
    on: {
      submit: (event) => {
        event.preventDefault();
        void soumettre();
      },
    },
  }, [
    currentField?.group,
    nouveauField.group,
    confirmField.group,
    alerte,
    bouton,
  ]);

  const lienBas = el('button', {
    type: 'button',
    className: 'pwd-logout',
    text: volontaire ? 'Annuler' : 'Se déconnecter',
    on: {
      click: async () => {
        if (volontaire) {
          setState({ screen: SCREENS.SETTINGS, passwordChange: false });
          return;
        }
        try {
          const pushEndpoint = await endpointPushActuel().catch(() => null);
          await apiRequest('auth.logout', pushEndpoint ? { push_endpoint: pushEndpoint } : {});
        } catch {
          // Déconnexion locale garantie même hors ligne.
        }
        await purgerDonneesLocales();
        apresDeconnexion();
        // Mémoire de l'application repartie de zéro pour le compte suivant.
        globalThis.location?.reload();
      },
    },
  });

  const icone = el('img', {
    className: 'login-icon',
    attrs: { src: 'assets/brand/prime-icon.svg', alt: 'Icône Prime Logistics', width: '72', height: '72' },
  });

  const win = el('div', { className: 'win' }, [
    el('div', { className: 'login-brand' }, [
      icone,
      el('h1', { className: 'login-title', text: volontaire ? 'Changer mon mot de passe' : 'Choisissez votre mot de passe' }),
      el('p', {
        className: 'login-sub',
        text: volontaire
          ? 'Saisissez votre mot de passe actuel puis votre nouveau mot de passe.'
          : 'Première connexion : remplacez le mot de passe temporaire donné par votre administrateur.',
      }),
    ]),
    form,
    el('div', { className: 'pwd-foot' }, [lienBas]),
  ]);

  const credit = el('p', {
    className: 'lg login-credit',
    text: 'Développé par Prime Vision Solutions · 2026',
  });

  majBouton();
  root.append(notif, win, credit);
}
