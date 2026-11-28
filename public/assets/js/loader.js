// Chargeur de démarrage : la progression suit le chargement réel sans jamais dépasser 2 s écoulées.

const MIN_DURATION = 2000;
const EXIT_DURATION = 300;
const TASKS = ['fonts', 'map', 'state', 'worker'];

const loader = document.getElementById('app-loader');
const track = loader?.querySelector('.app-loader__track');
const fill = loader?.querySelector('.app-loader__fill');
const vehicle = loader?.querySelector('.app-loader__vehicle');
const percent = loader?.querySelector('.app-loader__percent');

let pending = new Set(TASKS);
let displayed = 0;
let finished = false;
const doneCallbacks = new Set();
const startedAt = performance.now();

function paint(value) {
  const rounded = Math.min(100, Math.max(0, Math.round(value)));
  const clamped = Math.min(100, Math.max(0, value));
  fill?.style.setProperty('width', clamped.toFixed(2) + '%');
  vehicle?.style.setProperty('--progress', clamped.toFixed(2));
  if (percent) percent.textContent = rounded + ' %';
  track?.setAttribute('aria-valuenow', String(rounded));
}

function applyTheme(color) {
  document.getElementById('theme-color')?.setAttribute('content', color);
}

function finish() {
  if (finished) return;
  finished = true;
  paint(100);
  applyTheme('#FFFFFF');
  loader?.classList.add('is-exiting');
  window.__loaderFinishedAt = performance.now();
  window.__loaderFinished = true;
  window.setTimeout(() => {
    if (loader) loader.hidden = true;
    for (const callback of doneCallbacks) callback();
    doneCallbacks.clear();
  }, EXIT_DURATION);
}

function tick() {
  if (finished) return;

  const elapsed = performance.now() - startedAt;
  const elapsedLimit = Math.min(100, (elapsed / MIN_DURATION) * 100);
  const complete = pending.size === 0;
  let target;

  if (complete) {
    // Tout est prêt : on attend seulement la durée minimale, puis on termine.
    target = elapsedLimit;
    if (elapsed >= MIN_DURATION) finish();
  } else if (elapsed < MIN_DURATION) {
    target = Math.min(((TASKS.length - pending.size) / TASKS.length) * 100, elapsedLimit);
  } else {
    // Chargement long : la camionnette ralentit vers 90 % et attend la dernière ressource.
    target = Math.min(90, displayed + 0.05);
  }

  if (!finished) {
    displayed = Math.max(displayed, target);
    paint(displayed);
    requestAnimationFrame(tick);
  }
}

/** Marque une ressource comme chargée. Les appels après la fin sont sans effet. */
export function markLoaderTask(name) {
  if (finished || !pending.has(name)) return;
  pending.delete(name);
  if (pending.size === 0 && performance.now() - startedAt >= MIN_DURATION) finish();
}

/** Exécute une action une fois le chargeur réellement masqué. */
export function onLoaderDone(callback) {
  if (typeof callback !== 'function') return;
  if (loader?.hidden) callback();
  else doneCallbacks.add(callback);
}

/** Lance la boucle d'animation dès l'exécution du module. */
export function startLoader() {
  paint(0);
  requestAnimationFrame(tick);

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => markLoaderTask('fonts'), () => markLoaderTask('fonts'));
  } else {
    markLoaderTask('fonts');
  }
}
