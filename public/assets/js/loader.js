// Chargeur de démarrage (icône F2, validé le 23/12/2026) : la progression suit le chargement réel, sans durée minimale.
// Complet (non connecté) : l'épingle parcourt la tournée, puis la carte se referme sur l'icône (environ 1,4 s à la fin).
// Rapide (connecté, .app-loader--simple) : animation en CSS, disparaît dès que tout est prêt.

const EXIT_DURATION = 300;
const TASKS = ['fonts', 'map', 'state', 'worker'];
const STATUSES = [
  [25, 'Préparation de la carte'],
  [50, 'Chargement des lieux connus'],
  [85, 'Synchronisation des tournées'],
  [100, 'Presque prêt'],
];

const loader = document.getElementById('app-loader');
const simple = loader?.classList.contains('app-loader--simple') === true;
const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
const $ = (name) => loader?.querySelector('.app-loader__' + name) ?? null;
const track = $('track');
const percent = $('percent');
const status = $('status');
const carte = $('carte');
const zoom = $('zoom');
const tournee = $('tournee');
const route = $('route');
const voile = $('voile');
const tuile = $('tuile');
const plaqueG = $('plaque-g');
const plaqueD = $('plaque-d');
const onde = $('onde');
const ombre = $('ombre');
const epingle = $('epingle');
const contour = $('contour');
const titre = $('titre');
const credit = $('credit');
const arrets = loader ? Array.from(loader.querySelectorAll('.app-loader__arret')) : [];

// Scène de 390 × 844 : tracé de la tournée, position de chaque arrêt (0 à 1), tuile finale de 112 px.
const ROUTE = [[79.7, 704.2], [75.8, 574.2], [340.8, 542.4], [330.0, 182.4], [65.0, 214.2], [71.6, 434.2], [201.6, 418.6]];
const STOP_AT = [0.1898, 0.4196, 0.6495, 0.8247];
const TILE = { top: 300, size: 112 };
const PIN_SCALE = 0.3;
const PIN_END = { x: 195, y: 370.44, scale: 0.21875 };
const SEGMENTS = ROUTE.slice(1).map((pt, i) => Math.hypot(pt[0] - ROUTE[i][0], pt[1] - ROUTE[i][1]));
const ROUTE_LENGTH = SEGMENTS.reduce((a, b) => a + b, 0);
const END_SPEED = 1.15; // vitesse de la fermeture (1 = maquette)
const END_LENGTH = 1.4; // durée de la fermeture, avant accélération

let pending = new Set(TASKS);
let displayed = 0;
let finished = false;
let lastStatus = '';
const doneCallbacks = new Set();

const clamp = (value) => Math.min(1, Math.max(0, value));
const easeInOut = (v) => (v < 0.5 ? 4 * v * v * v : 1 - ((-2 * v + 2) ** 3) / 2);
const easeOut = (v) => 1 - (1 - v) ** 3;
const mix = (a, b, m) => a + (b - a) * m;

function pointOnRoute(value) {
  let rest = clamp(value / 100) * ROUTE_LENGTH;
  for (let i = 0; i < SEGMENTS.length; i += 1) {
    if (rest <= SEGMENTS[i]) {
      const t = rest / SEGMENTS[i];
      return [mix(ROUTE[i][0], ROUTE[i + 1][0], t), mix(ROUTE[i][1], ROUTE[i + 1][1], t)];
    }
    rest -= SEGMENTS[i];
  }
  return ROUTE[ROUTE.length - 1];
}

function setPin(x, y, scale) {
  epingle?.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(4)})`);
}

function paint(value) {
  const clamped = Math.min(100, Math.max(0, value));
  const rounded = Math.round(clamped);
  if (!simple) {
    const [x, y] = pointOnRoute(clamped);
    route?.style.setProperty('stroke-dashoffset', (100 - clamped).toFixed(2));
    ombre?.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    setPin(x, y - 11 - (reduced ? 0 : 2.5 * Math.sin(performance.now() / 143)), PIN_SCALE);
    arrets.forEach((arret, i) => arret.classList.toggle('is-reached', clamped / 100 >= STOP_AT[i]));
  }
  if (percent) percent.textContent = String(rounded);
  const label = rounded >= 100 ? 'Prêt' : (STATUSES.find(([limit]) => rounded < limit) ?? STATUSES[3])[1];
  if (status && label !== lastStatus) {
    status.textContent = label;
    lastStatus = label;
  }
  track?.setAttribute('aria-valuenow', String(rounded));
}

/** Fin du chargeur complet, f en secondes : l'épingle se pose, la carte se referme, l'icône se forme. */
function paintEnd(f) {
  const [hx, hy] = ROUTE[ROUTE.length - 1];
  const scale = Number.parseFloat(loader.style.getPropertyValue('--pl-echelle')) || 1;
  const landed = clamp(f / 0.14);
  const bounce = f > 0.14 ? 5 * Math.exp(-(f - 0.14) * 13) * Math.abs(Math.sin((f - 0.14) * 17)) : 0;
  const m = easeInOut(clamp((f - 0.32) / 0.62));
  setPin(
    mix(hx, PIN_END.x, m),
    mix(hy, PIN_END.y, m) - 11 * (1 - landed * landed) - bounce,
    mix(PIN_SCALE, PIN_END.scale, m),
  );
  if (ombre) ombre.style.opacity = '0';

  const wave = clamp((f - 0.14) / 0.5);
  onde?.setAttribute('transform', `translate(${hx} ${hy}) scale(${(0.4 + 1.5 * easeOut(wave)).toFixed(3)})`);
  if (onde) onde.style.opacity = wave > 0 && wave < 1 ? (0.8 * (1 - wave)).toFixed(3) : '0';

  // La fenêtre se réduit de l'écran entier à la tuile de l'icône.
  const width = loader.clientWidth;
  const height = loader.clientHeight;
  const size = TILE.size * scale;
  const side = (width - size) / 2;
  const top = height / 2 + (TILE.top - 422) * scale;
  const px = (value) => `${(value * m).toFixed(1)}px`;
  if (carte) {
    const inset = `inset(${px(top)} ${px(side)} ${px(height - top - size)} ${px(side)} round ${px(27 * scale)})`;
    carte.style.setProperty('-webkit-clip-path', inset);
    carte.style.setProperty('clip-path', inset);
    carte.style.opacity = (1 - clamp((f - 0.85) / 0.2)).toFixed(3);
  }
  const pivot = (TILE.top + TILE.size / 2) * m;
  zoom?.setAttribute('transform', `translate(195 ${pivot.toFixed(1)}) scale(${(1 - 0.55 * m).toFixed(4)}) translate(-195 ${(-pivot).toFixed(1)})`);

  const fade = (1 - clamp((f - 0.32) / 0.3)).toFixed(3);
  if (tournee) tournee.style.opacity = fade;
  if (contour) contour.style.opacity = fade;
  const text = (1 - clamp((f - 0.2) / 0.25)).toFixed(3);
  if (track) track.style.opacity = text;
  if (voile) voile.style.opacity = text;

  if (tuile) tuile.style.opacity = clamp((f - 0.72) / 0.2).toFixed(3);
  const joined = easeOut(clamp((f - 0.62) / 0.4));
  const gap = 1 - joined;
  plaqueG?.setAttribute('transform', `translate(${(-60 * gap).toFixed(2)} ${(30 * gap).toFixed(2)})`);
  plaqueD?.setAttribute('transform', `translate(${(60 * gap).toFixed(2)} ${(30 * gap).toFixed(2)})`);
  for (const plaque of [plaqueG, plaqueD]) if (plaque) plaque.style.opacity = joined.toFixed(3);

  const name = clamp((f - 0.85) / 0.4);
  if (titre) {
    titre.style.opacity = name.toFixed(3);
    titre.style.transform = `translateY(${(10 * (1 - name)).toFixed(1)}px)`;
  }
  if (credit) credit.style.opacity = name.toFixed(3);
}

function applyTheme(color) {
  document.getElementById('theme-color')?.setAttribute('content', color);
}

function leave() {
  loader?.classList.add('is-exiting');
  window.setTimeout(() => {
    if (loader) loader.hidden = true;
    for (const callback of doneCallbacks) callback();
    doneCallbacks.clear();
  }, EXIT_DURATION);
}

/** Termine la tournée jusqu'à 100 %, puis referme la carte sur l'icône. */
function playEnd() {
  const from = displayed;
  const start = performance.now();
  const catchUp = 0.12 + 0.2 * (1 - from / 100);
  let left = false;
  const quit = () => {
    if (left) return;
    left = true;
    leave();
  };
  const step = () => {
    if (left) return;
    const t = (performance.now() - start) / 1000;
    if (t < catchUp) {
      paint(mix(from, 100, easeInOut(t / catchUp)));
    } else {
      if (lastStatus !== 'Prêt') paint(100);
      const f = (t - catchUp) * END_SPEED;
      paintEnd(Math.min(f, END_LENGTH));
      if (f >= END_LENGTH) {
        quit();
        return;
      }
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  // Onglet en arrière-plan : requestAnimationFrame est suspendu, l'application s'ouvre quand même.
  window.setTimeout(quit, 2500);
}

function finish() {
  if (finished) return;
  finished = true;
  applyTheme('#FFFFFF');
  window.__loaderFinishedAt = performance.now();
  window.__loaderFinished = true;
  if (simple || reduced || !loader) {
    paint(100);
    leave();
    return;
  }
  playEnd();
}

function tick() {
  if (finished) return;
  if (pending.size === 0) {
    finish();
    return;
  }
  // Progression réelle, lissée ; elle ralentit vers 90 % et attend la dernière ressource.
  const target = Math.min(90, ((TASKS.length - pending.size) / TASKS.length) * 100);
  displayed = Math.max(displayed, displayed + (target - displayed) * 0.12);
  paint(displayed);
  requestAnimationFrame(tick);
}

/** Marque une ressource comme chargée. Les appels après la fin sont sans effet. */
export function markLoaderTask(name) {
  if (finished || !pending.has(name)) return;
  pending.delete(name);
  if (pending.size === 0) finish();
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
