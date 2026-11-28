// Encart de diagnostic tactile : uniquement chargé en dev avec ?debug=1.
// Il ne capte aucun toucher (pointer-events: none) et n'altère pas le geste étudié.

import { el } from './dom.js';

const REFRESH_MS = 500;
const MAX_ERRORS = 8;

let lines = null;
let refreshTimer = 0;

function addLine(label) {
  const line = el('div', { className: 'debug-line', text: label });
  lines.append(line);
  return line;
}

function reasonOf(reason) {
  if (reason instanceof Error) return reason.message;
  return typeof reason === 'string' ? reason : JSON.stringify(reason);
}

function installErrorHooks(onError) {
  const previous = window.onerror;
  window.onerror = function onerror(message, source, line, column, error) {
    onError(`error: ${message} @ ${String(source ?? '').split('/').pop()}:${line}:${column}${error ? ` ${error.message}` : ''}`);
    return typeof previous === 'function'
      ? previous.call(this, message, source, line, column, error)
      : false;
  };
  window.addEventListener('unhandledrejection', (event) => {
    onError(`promise: ${reasonOf(event.reason)}`);
  });
}

/** Demande au service worker sa version sans toucher au cache ni forcer de mise à jour. */
async function workerVersion() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return 'aucun contrôleur';

  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve('réponse absente'), 500);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      resolve(event.data?.version ?? 'réponse invalide');
    };
    worker.postMessage({ type: 'VERSION' }, [channel.port2]);
  });
}

function loadedAssetVersions() {
  const nodes = document.querySelectorAll('link[rel="stylesheet"][href], script[src]');
  const versions = new Set();
  for (const node of nodes) {
    const url = new URL(node.href || node.src, location.href);
    const version = url.searchParams.get('v');
    if (version) versions.add(version);
  }
  return versions.size > 0 ? [...versions].join(', ') : 'aucune';
}

function sheetGeometry() {
  const sheet = document.querySelector('.screen:not([hidden]) .sheet');
  if (!sheet) return 'panneau absent';
  const style = getComputedStyle(sheet);
  const rect = sheet.getBoundingClientRect();
  const translateY = new DOMMatrixReadOnly(style.transform).m42;
  return [
    `hauteur ${Math.round(rect.height)}px`,
    `translateY ${Math.round(translateY)}px`,
    `--sheet-height ${style.getPropertyValue('--sheet-height').trim()}`,
    `--sheet-hidden-offset ${style.getPropertyValue('--sheet-hidden-offset').trim()}`,
  ].join(' · ');
}

async function refresh(errors) {
  const cachesNames = await caches.keys().catch(() => []);
  lines.textContent = '';
  addLine(`SW ${await workerVersion()} · fichiers v=${loadedAssetVersions()}`);
  addLine(`caches ${cachesNames.join(', ') || 'aucun'}`);
  addLine(`innerHeight ${window.innerHeight} · visualViewport ${Math.round(window.visualViewport?.height ?? 0)} · dvh ${CSS.supports('height', '100dvh')}`);
  addLine(sheetGeometry());
  addLine(`erreurs ${errors.length === 0 ? 'aucune' : ''}`);
  for (const error of errors) addLine(error);
}

/** Installe l'encart de diagnostic. À n'appeler que si data-debug="1" et data-env="dev". */
export function initDebug() {
  if (lines) return;
  const errors = [];
  const report = (message) => {
    errors.push(message);
    if (errors.length > MAX_ERRORS) errors.shift();
    void refresh(errors);
  };

  const panel = el('aside', {
    className: 'debug-panel',
    attrs: { 'aria-label': 'Diagnostic de la recette', 'aria-live': 'polite' },
  }, [el('strong', { text: 'DEBUG · Prime Logistics' })]);
  lines = el('div', { className: 'debug-panel__lines' });
  panel.append(lines);
  document.body.append(panel);

  installErrorHooks(report);
  void refresh(errors);
  refreshTimer = window.setInterval(() => { void refresh(errors); }, REFRESH_MS);
  window.addEventListener('pagehide', () => window.clearInterval(refreshTimer), { once: true });
}
