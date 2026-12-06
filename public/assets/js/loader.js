// Chargeur de démarrage (style clair, 06/12/2026) : la progression suit le chargement réel
// sans jamais dépasser 2 s écoulées ; la camionnette suit une piste à 5 arrêts qui passent au rouge.

// Audit PERF-02 : l'animation complète (2 s) n'est jouée qu'au premier lancement de la
// session du navigateur ; un rechargement (mise à jour, retour) ne bloque plus que 0,7 s.
const CLE_DEJA_VU = 'prime-logistics-v0:loader-vu';
function dureeMinimale() {
  try {
    if (sessionStorage.getItem(CLE_DEJA_VU) === '1') return 700;
    sessionStorage.setItem(CLE_DEJA_VU, '1');
  } catch { /* stockage indisponible : animation complète */ }
  return 2000;
}
const MIN_DURATION = dureeMinimale();
const EXIT_DURATION = 300;
const TASKS = ['fonts', 'map', 'state', 'worker'];

const loader = document.getElementById('app-loader');
const track = loader?.querySelector('.app-loader__track');
const done = loader?.querySelector('.app-loader__done');
const vehicle = loader?.querySelector('.app-loader__vehicle');
const stops = loader ? Array.from(loader.querySelectorAll('.app-loader__stop')) : [];
const percent = loader?.querySelector('.app-loader__percent');
const status = loader?.querySelector('.app-loader__status');

// Tracé de la piste (viewBox 260 × 56) : la camionnette suit ces 5 arrêts dans l'ordre.
const ROUTE = [[6, 40], [64, 18], [130, 42], [196, 16], [254, 36]];
const SEGMENTS = ROUTE.slice(1).map((pt, i) => Math.hypot(pt[0] - ROUTE[i][0], pt[1] - ROUTE[i][1]));
const ROUTE_LENGTH = SEGMENTS.reduce((a, b) => a + b, 0);
const STOP_AT = ROUTE.map((_, i) => SEGMENTS.slice(0, i).reduce((a, b) => a + b, 0) / ROUTE_LENGTH * 100);
const STATUSES = [
  [25, 'Préparation de la carte'],
  [50, 'Chargement des lieux connus'],
  [85, 'Synchronisation des tournées'],
  [100, 'Presque prêt'],
];

let pending = new Set(TASKS);
let displayed = 0;
let finished = false;
let lastStatus = '';
const doneCallbacks = new Set();
const startedAt = performance.now();

function pointOnRoute(value) {
  let rest = (value / 100) * ROUTE_LENGTH;
  for (let i = 0; i < SEGMENTS.length; i += 1) {
    if (rest <= SEGMENTS[i]) {
      const t = SEGMENTS[i] === 0 ? 0 : rest / SEGMENTS[i];
      return [
        ROUTE[i][0] + (ROUTE[i + 1][0] - ROUTE[i][0]) * t,
        ROUTE[i][1] + (ROUTE[i + 1][1] - ROUTE[i][1]) * t,
      ];
    }
    rest -= SEGMENTS[i];
  }
  return ROUTE[ROUTE.length - 1];
}

function paint(value) {
  const clamped = Math.min(100, Math.max(0, value));
  const rounded = Math.round(clamped);
  const [x, y] = pointOnRoute(clamped);
  done?.style.setProperty('stroke-dasharray', clamped.toFixed(2) + ' 100');
  vehicle?.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')');
  stops.forEach((stop, i) => stop.classList.toggle('is-reached', clamped >= STOP_AT[i] - 0.1));
  if (percent) percent.textContent = rounded + ' %';
  const label = rounded >= 100 ? 'Prêt' : (STATUSES.find(([limit]) => rounded < limit) ?? STATUSES[3])[1];
  if (status && label !== lastStatus) {
    status.textContent = label;
    lastStatus = label;
  }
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
