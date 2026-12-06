// Invitation et guide d'installation : Android, iPhone/Safari, autres navigateurs iOS et ordinateur.
import { estChauffeurLg } from './chauffeur-lg.js';
import { el, icon } from './ui/dom.js';
import { openActionSheet } from './ui/action-sheet.js';
import { copyText } from './ui/toast.js';
import { clearIsland, show } from './ui/island.js';
import { appendShareBlock } from './share.js';
import { getInstallPrompt, isStandalone, triggerInstallPrompt } from './pwa.js';
import { estBureau } from './liquid-glass.js';
import { getState, SCREENS } from './state.js';

const LATER_KEY = 'prime-logistics-v0:install-later';
const INSTALLED_KEY = 'prime-logistics-v0:installed';
const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;

const IOS_OTHER_TEXT = 'Ouvrez ce lien dans Safari pour installer l’application';
const DESKTOP_TEXT = 'Prime Logistics est conçue pour le téléphone';

let installed = isStandalone() || readInstalled();

function readInstalled() {
  try {
    return localStorage.getItem(INSTALLED_KEY) === '1';
  } catch {
    return false;
  }
}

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
  return !(installed || isStandalone() || dismissedRecently());
}

function markInstalled() {
  installed = true;
  try { localStorage.setItem(INSTALLED_KEY, '1'); } catch { /* stockage indisponible */ }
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
  return el('li', { className: 'install-step' }, [
    el('span', { className: 'install-step__icon' }, [icon(iconName, 20)]),
    el('span', { className: 'install-step__number', text: String(number) }),
    el('span', { text: label }),
  ]);
}

function androidGuide(body, close) {
  if (getInstallPrompt()) {
    body.append(el('button', {
      type: 'button',
      className: 'btn btn--primary btn--block',
      text: 'Installer',
      on: {
        click: async () => {
          const accepted = await triggerInstallPrompt();
          close();
          if (accepted) markInstalled();
        },
      },
    }));
    return;
  }

  body.append(el('p', {
    className: 'action-sheet__description',
    text: 'Menu ⋮ → Installer l’application / Ajouter à l’écran d’accueil',
  }));
  const list = el('ol', { className: 'install-steps' }, [
    step(1, 'Ouvrez le menu du navigateur', 'share'),
    step(2, 'Installez l’application', 'download'),
    step(3, 'Ajoutez-la à l’écran d’accueil', 'plus'),
  ]);
  body.append(list);
}

function iosGuide(body) {
  const list = el('ol', { className: 'install-steps' }, [
    step(1, 'Touchez « Partager »', 'share'),
    step(2, '« Sur l’écran d’accueil »', 'plus'),
    step(3, '« Ajouter »', 'check'),
  ]);
  body.append(list);
}

function iosOtherGuide(body) {
  body.append(el('p', { className: 'action-sheet__description', text: IOS_OTHER_TEXT }));
  body.append(el('button', {
    type: 'button',
    className: 'btn btn--primary btn--block',
    text: 'Copier le lien',
    on: { click: () => copyText(window.location.href) },
  }));
}

function desktopGuide(body) {
  body.append(el('p', { className: 'action-sheet__description', text: DESKTOP_TEXT }));
  void appendShareBlock(body);
}

/** Ouvre le guide adapté, sauf si l'application est déjà installée. */
export function openInstallGuide() {
  if (installed || isStandalone()) return;

  openActionSheet({
    title: 'Installer Prime Logistics',
    build: (body, close) => {
      const logo = el('img', {
        className: 'action-sheet__logo',
        attrs: { src: 'assets/brand/prime-logo.svg', alt: 'Prime Logistics', width: '180' },
      });
      body.append(logo);
      if (isIos()) {
        if (iosUsesOtherBrowser()) iosOtherGuide(body);
        else iosGuide(body);
      } else if (isAndroidLike() || /Mobi/.test(navigator.userAgent)) {
        androidGuide(body, close);
      } else {
        desktopGuide(body);
      }
    },
  });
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
  if (installed || isStandalone()) return;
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
