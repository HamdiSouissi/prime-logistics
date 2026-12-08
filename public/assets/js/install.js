// Invitation et guide d'installation : Android, iPhone/Safari, autres navigateurs iOS et ordinateur.
import { estChauffeurLg } from './chauffeur-lg.js';
import { el, icon } from './ui/dom.js';
import { trapFocus } from './ui/focus-trap.js';
import { animerFermetureFeuille, animerOuvertureFeuille } from './lg-animations.js';
import { copyText } from './ui/toast.js';
import { clearIsland, show } from './ui/island.js';
import { appendShareBlock } from './share.js';
import { getInstallPrompt, isStandalone, triggerInstallPrompt } from './pwa.js';
import { estBureau } from './liquid-glass.js';
import { getState, SCREENS } from './state.js';

const LATER_KEY = 'prime-logistics-v0:install-later';
const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;

const IOS_OTHER_TEXT = 'Ouvrez ce lien dans Safari pour installer l’application';
const ANDROID_WEBVIEW_TEXT = 'Ouvrez ce lien dans Chrome pour installer l’application';
const DESKTOP_TEXT = 'Prime Logistics est conçue pour le téléphone';

function dismissedRecently() {
  try {
    const raw = localStorage.getItem(LATER_KEY);
    if (!raw) return false;
    const timestamp = Number(raw);
    return Number.isFinite(timestamp) && Date.now() - timestamp < THREE_DAYS;
  } catch {
    return false;
  }
}

function markDismissed() {
  try { localStorage.setItem(LATER_KEY, String(Date.now())); } catch { /* stockage indisponible */ }
}

function canShowInstallPrompt() {
  const screen = getState().screen;
  if (estBureau() || screen === SCREENS.LOGIN || screen === SCREENS.PASSWORD) {
    return false;
  }
  return !(isStandalone() || dismissedRecently());
}

function markInstalled() {
  document.getElementById('dialog-root')?.replaceChildren();
  clearIsland();
}

function isIos() {
  const agent = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(agent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function iosUsesOtherBrowser() {
  const agent = navigator.userAgent;
  return /(CriOS|FxiOS|EdgiOS|OPiOS|Instagram|FBAN|FBAV)/.test(agent);
}

function isSafari() {
  return isIos() && /Safari/.test(navigator.userAgent) && !iosUsesOtherBrowser();
}

function isAndroidLike() {
  return /Android|SamsungBrowser|EdgA/.test(navigator.userAgent);
}

function step(number, label, iconName) {
  return el('li', { className: 'lg-install-sheet__step' }, [
    el('span', { className: 'lg-install-sheet__num', attrs: { 'aria-hidden': 'true' }, text: String(number) }),
    el('span', { className: 'lg-install-sheet__ic', attrs: { 'aria-hidden': 'true' } }, [icon(iconName, 20)]),
    el('span', { text: label }),
  ]);
}

function construireContenuGuide(close) {
  if (isIos()) {
    if (iosUsesOtherBrowser()) {
      return {
        subtitle: IOS_OTHER_TEXT,
        content: null,
        primaryLabel: 'Copier le lien',
        onPrimary: () => {
          void copyText(window.location.href);
        },
      };
    }
    return {
      subtitle: 'Ajoutez l’application sur votre écran d’accueil depuis Safari.',
      content: el('ol', { className: 'lg-install-sheet__steps' }, [
        step(1, 'Touchez « Partager »', 'share'),
        step(2, '« Sur l’écran d’accueil »', 'plus'),
        step(3, '« Ajouter »', 'check'),
      ]),
      primaryLabel: 'Compris',
      onPrimary: () => close(),
    };
  }

  if (isAndroidLike() || /Mobi/.test(navigator.userAgent)) {
    if (getInstallPrompt()) {
      return {
        subtitle: 'Ajoutez Prime Logistics sur votre écran d’accueil pour l’ouvrir en un geste.',
        content: null,
        primaryLabel: 'Installer',
        onPrimary: async () => {
          const accepted = await triggerInstallPrompt();
          close();
          if (accepted) markInstalled();
        },
      };
    }
    const ua = navigator.userAgent;
    if (/(?:; wv\)|FBAN|FBAV|Instagram)/.test(ua)) {
      return {
        subtitle: ANDROID_WEBVIEW_TEXT,
        content: null,
        primaryLabel: 'Copier le lien',
        onPrimary: () => {
          void copyText(window.location.href);
        },
      };
    }
    if (/SamsungBrowser/.test(ua)) {
      return {
        subtitle: 'Ajoutez l’application depuis le menu de Samsung Internet.',
        content: el('ol', { className: 'lg-install-sheet__steps' }, [
          step(1, 'Touchez le menu ≡ en bas', 'lines'),
          step(2, 'Ajouter page à', 'plus'),
          step(3, 'Écran d’accueil', 'check'),
        ]),
        primaryLabel: 'Compris',
        onPrimary: () => close(),
      };
    }
    return {
      subtitle: 'Ajoutez l’application depuis le menu du navigateur.',
      content: el('ol', { className: 'lg-install-sheet__steps' }, [
        step(1, 'Touchez le menu ⋮ en haut à droite', 'lines'),
        step(2, 'Installer l’application ou Ajouter à l’écran d’accueil', 'download'),
        step(3, 'Installer', 'check'),
      ]),
      primaryLabel: 'Compris',
      onPrimary: () => close(),
    };
  }

  const shareWrap = el('div', { className: 'lg-install-share' });
  void appendShareBlock(shareWrap);
  return {
    subtitle: DESKTOP_TEXT,
    content: shareWrap,
    primaryLabel: 'Compris',
    onPrimary: () => close(),
  };
}

/** Ouvre le guide adapté, sauf si l'application est déjà installée. */
export function openInstallGuide() {
  if (isStandalone()) return;

  const hote = document.getElementById('dialog-root') ?? document.body;
  hote.querySelector('.lg-install-backdrop')?.remove();

  let fermee = false;
  let backdrop = null;
  let sheet = null;
  let libererFocus = null;
  let contenuCourant = null;
  let actionPrincipale = null;

  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };

  function close() {
    if (fermee) return;
    fermee = true;
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('prime:install-disponible', onInstallDisponible);
    libererFocus?.();
    animerFermetureFeuille(sheet, backdrop, () => {
      backdrop?.remove();
    });
  }

  const { subtitle, content, primaryLabel, onPrimary } = construireContenuGuide(close);
  contenuCourant = content;
  actionPrincipale = onPrimary;

  const subEl = el('p', { className: 'lg-install-sheet__sub', text: subtitle });
  const primaryBtn = el('button', {
    className: 'lg-install-sheet__primary',
    attrs: { type: 'button' },
    text: primaryLabel,
    on: { click: () => actionPrincipale() },
  });

  function onInstallDisponible() {
    if (fermee) return;
    const maj = construireContenuGuide(close);
    subEl.textContent = maj.subtitle;
    if (contenuCourant) {
      contenuCourant.replaceWith(...(maj.content ? [maj.content] : []));
    } else if (maj.content) {
      subEl.after(maj.content);
    }
    contenuCourant = maj.content;
    primaryBtn.textContent = maj.primaryLabel;
    actionPrincipale = maj.onPrimary;
  }

  sheet = el('div', { className: 'lg lg-install-sheet' }, [
    el('img', {
      className: 'lg-install-sheet__icon',
      attrs: { src: 'assets/brand/prime-icon.svg', alt: 'Prime Logistics', width: '64', height: '64' },
    }),
    el('h2', {
      className: 'lg-install-sheet__title',
      attrs: { id: 'lg-install-title' },
      text: 'Installer Prime Logistics',
    }),
    subEl,
    contenuCourant,
    primaryBtn,
    el('button', {
      className: 'lg-install-sheet__later',
      attrs: { type: 'button' },
      text: 'Plus tard',
      on: {
        click: () => {
          markDismissed();
          close();
        },
      },
    }),
  ]);

  backdrop = el('div', {
    className: 'lg-install-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lg-install-title' },
    on: {
      click: (event) => {
        if (event.target === backdrop) close();
      },
    },
  }, [sheet]);

  window.addEventListener('keydown', onKey);
  window.addEventListener('prime:install-disponible', onInstallDisponible);
  hote.append(backdrop);
  animerOuvertureFeuille(sheet, backdrop);
  // Audit QUA-07 : le clavier reste dans le guide et revient à son point de départ à la fermeture.
  sheet.setAttribute('tabindex', '-1');
  libererFocus = trapFocus(sheet);
  sheet.addEventListener('dialogclose', () => close());
}

/** Invitation à installer : capsule haute (A2), masquée trois jours après « Plus tard ». */
export function offerInstall() {
  // V1.3.2 : côté chauffeur, l'icône « Installer » du Dock remplace la capsule d'invitation.
  if (estChauffeurLg()) return;
  if (!canShowInstallPrompt()) return;

  show({
    icon: 'download',
    title: 'Installer Prime Logistics',
    detail: 'Sur l’écran d’accueil',
    action: { label: 'Installer', onClick: openInstallGuide },
    duration: 0,
    closeLabel: 'Plus tard',
    onDismiss: markDismissed,
    // Une invitation déjà en file ne doit pas réapparaître après « Plus tard ».
    when: canShowInstallPrompt,
  });
}

/** Ouvre directement le guide quand le lien vient du QR code. */
export function openGuideFromQr() {
  if (isStandalone()) return;
  const params = new URLSearchParams(window.location.search);
  if (params.get('src') === 'qr') openInstallGuide();
}

/** Écoute l'installation native pour retirer définitivement l'invitation et le guide. */
export function initInstall() {
  window.addEventListener('appinstalled', markInstalled);
  // Après « Plus tard », la capsule reste masquée trois jours : la réproposer
  // au prochain retour sur la page ou changement d'écran, dès que le délai est écoulé.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    offerInstall();
  });
  window.addEventListener('prime:screen-change', () => {
    offerInstall();
  });
}
