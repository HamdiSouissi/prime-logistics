// PWA : mise à jour proposée sans rechargement forcé, installation discrète et aide iOS unique.
import { el, icon } from './ui/dom.js';
import { showToast } from './ui/toast.js';

const IOS_HELP_KEY = 'prime-logistics-v0:pwa-ios-help-dismissed';
const root = document.getElementById('install-root');

let deferredPrompt = null;
let waitingWorker = null;
let reloadRequested = false;

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isIos() {
  const agent = window.navigator.userAgent;
  return /iPad|iPhone|iPod/.test(agent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function dismissIosHelp() {
  try {
    localStorage.setItem(IOS_HELP_KEY, '1');
  } catch {
    // Stockage indisponible : l'aide sera simplement revue au prochain lancement.
  }
  if (root) root.replaceChildren();
}

function renderIosHelp() {
  if (!root || !isIos() || isStandalone()) return;
  try {
    if (localStorage.getItem(IOS_HELP_KEY) === '1') return;
  } catch {
    // On affiche l'aide même si la lecture du stockage échoue.
  }

  root.replaceChildren(el('div', { className: 'install-help', attrs: { role: 'status' } }, [
    el('span', { text: 'Installer : Partager → Sur l’écran d’accueil' }),
    el('button', {
      type: 'button',
      className: 'install-help__close',
      attrs: { 'aria-label': 'Masquer cette aide' },
      text: 'Compris',
      on: { click: dismissIosHelp },
    }),
  ]));
}

function renderInstallButton() {
  if (!root || isStandalone() || isIos() || deferredPrompt === null) return;

  root.replaceChildren(el('button', {
    type: 'button',
    className: 'install-button',
    attrs: { 'aria-label': 'Installer l’application' },
    on: {
      click: async () => {
        const prompt = deferredPrompt;
        deferredPrompt = null;
        root.replaceChildren();
        if (!prompt) return;
        await prompt.prompt();
        const choice = prompt.userChoice;
        if (choice && typeof choice.catch === 'function') await choice.catch(() => undefined);
      },
    },
  }, [icon('download', 16), document.createTextNode('Installer l’application')]));
}

function offerUpdate(worker) {
  if (waitingWorker === worker) return;
  waitingWorker = worker;

  showToast('Nouvelle version disponible', {
    separator: '·',
    actionLabel: 'Recharger',
    duration: 15000,
    onAction: () => {
      reloadRequested = true;
      waitingWorker?.postMessage({ type: 'SKIP_WAITING' });
      if (!navigator.serviceWorker.controller) window.location.reload();
    },
  });
}

function watchUpdates(registration) {
  if (registration.waiting) offerUpdate(registration.waiting);

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && registration.waiting) {
        offerUpdate(registration.waiting);
      }
    });
  });
}

/** Initialise la PWA sans jamais bloquer le démarrage de l'application. */
export function initPwa() {
  renderIosHelp();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    renderInstallButton();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    if (root) root.replaceChildren();
  });

  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (reloadRequested) window.location.reload();
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then(watchUpdates)
      .catch(() => {
        // HTTP sur un autre appareil ou navigateur sans PWA : l'application reste utilisable.
      });
  }
}
