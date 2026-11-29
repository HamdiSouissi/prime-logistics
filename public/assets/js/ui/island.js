// Capsule de notification haute (« Dynamic Island » dessinée), unique pour toute l'application.
// Remplace les toasts : aucune notification n'apparaît en bas de l'écran.
import { el, icon } from './dom.js';

const DEFAULT_DURATION = 5000;
const EXIT_DURATION = 180;
let queue = [];
let active = null;
let timer = 0;
let exitTimer = 0;

function root() {
  let node = document.getElementById('island-root');
  if (!node) {
    node = el('div', { attrs: { id: 'island-root' } });
    document.body.append(node);
  }
  return node;
}

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function normalize(options) {
  const action = typeof options.action === 'string'
    ? { label: options.action, onClick: options.onAction }
    : options.action ?? (options.actionLabel
      ? { label: options.actionLabel, onClick: options.onAction }
      : null);
  const tone = options.tone ?? (options.role === 'alert' ? 'error' : 'info');
  return {
    icon: options.icon ?? (tone === 'error' ? 'warning' : tone === 'success' ? 'check' : 'info'),
    title: String(options.title ?? ''),
    detail: options.detail ? String(options.detail) : '',
    action: action?.label && typeof action.onClick === 'function' ? action : null,
    duration: options.duration ?? (action ? 0 : DEFAULT_DURATION),
    role: options.role ?? (tone === 'error' ? 'alert' : 'status'),
    spinner: Boolean(options.spinner),
    closeLabel: options.closeLabel ?? 'Fermer la notification',
    onDismiss: typeof options.onDismiss === 'function' ? options.onDismiss : null,
    // Une notification en file peut devenir obsolète avant son affichage.
    when: typeof options.when === 'function' ? options.when : null,
    tone,
  };
}

function stopTimer() {
  if (timer) window.clearTimeout(timer);
  if (exitTimer) window.clearTimeout(exitTimer);
  timer = 0;
  exitTimer = 0;
}

/** Retire la capsule, joue le rétractement puis présente le message suivant. */
function hide(skipDismiss = false) {
  stopTimer();
  const current = active;
  if (!current || current.closing) return;
  current.closing = true;
  if (current.item.onDismiss && !skipDismiss) current.item.onDismiss();

  const finish = () => {
    current.node.remove();
    if (active === current) active = null;
    document.body.classList.remove('has-island');
    let next = queue.shift();
    while (next) {
      if (!next.when || next.when()) { present(next); break; }
      next = queue.shift();
    }
  };

  if (reducedMotion()) finish();
  else {
    current.node.classList.add('island--out');
    exitTimer = window.setTimeout(finish, EXIT_DURATION);
  }
}

function present(item) {
  const holder = root();
  holder.replaceChildren();

  const bubble = el('span', { className: `island__icon island__icon--${item.tone}` });
  if (item.spinner) bubble.append(el('span', { className: 'island__spinner' }));
  else bubble.append(icon(item.icon, 21));

  const copy = el('span', { className: 'island__copy' }, [
    el('span', { className: 'island__title', text: item.title }),
  ]);
  if (item.detail) copy.append(el('span', { className: 'island__detail', text: item.detail }));

  const node = el('div', {
    className: `island island--${item.tone}`,
    attrs: { role: item.role },
  }, [
    el('span', { className: 'island__seed', attrs: { 'aria-hidden': 'true' } }),
    bubble,
    copy,
  ]);

  if (item.action) {
    node.append(el('button', {
      type: 'button',
      className: 'island__action',
      text: item.action.label,
      on: {
        click: () => {
          const callback = item.action.onClick;
          hide(true);
          callback();
        },
      },
    }));
  }

  const close = el('button', {
    type: 'button',
    className: 'island__close',
    attrs: { 'aria-label': item.closeLabel },
    on: { click: () => hide() },
  }, [icon('close', 18)]);
  node.append(close);

  active = { item, node, closing: false };
  holder.append(node);
  document.body.classList.add('has-island');
  if (!reducedMotion()) node.classList.add('island--in');

  if (item.duration > 0) timer = window.setTimeout(hide, item.duration);
}

/**
 * Affiche une notification dans la capsule.
 * @param {{icon?:string,title:string,detail?:string,action?:{label:string,onClick:Function}|string,
 *   onAction?:Function,duration?:number,role?:string,spinner?:boolean,tone?:string}} options
 * @returns {Function} ferme cette notification et passe à la suivante
 */
export function show(options = {}) {
  const item = normalize(options);
  if (active) {
    if (item.when && !item.when()) return () => {};
    queue.push(item);
    return () => {
      queue = queue.filter((entry) => entry !== item);
    };
  }
  present(item);
  return hide;
}

/** Vide la capsule et la file d'attente, sans déclencher d'action. */
export function clearIsland() {
  stopTimer();
  queue = [];
  if (active) active.node.remove();
  active = null;
  document.body.classList.remove('has-island');
}

/** Indique si une notification est actuellement affichée. */
export function hasIsland() {
  return Boolean(active);
}
