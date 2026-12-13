// Capsule de notification haute (« Dynamic Island » dessinée), unique pour toute l'application.
// Remplace les toasts : aucune notification n'apparaît en bas de l'écran.
//
// File d'attente rapide (29/11/2026) :
// - une notification seule reste DEFAULT_DURATION ;
// - dès qu'une autre attend, celle affichée raccourcit (QUEUED_DURATION, ou QUEUED_ACTION_DURATION
//   si elle porte « Annuler ») puis la suivante remplace son contenu dans la même capsule (morphing),
//   sans repasser par la fermeture complète ;
// - les messages d'information devenus trop vieux dans la file sont abandonnés (STALE_AFTER) ;
// - un message identique au message affiché ou en attente n'est pas répété ;
// - une notification qui attend une action (installer, spinner…) cède la place puis revient ;
// - glisser la capsule vers le haut la ferme.
import { el, icon } from './dom.js';
import { notifierIle, ileBureauActive } from './ile-bureau.js';

const DEFAULT_DURATION = 2200;
const QUEUED_DURATION = 1400;
const QUEUED_ACTION_DURATION = 2600;
const MIN_VISIBLE = 900;
// Un message en attente d'action (installer, lecture en cours…) cède presque aussitôt la place.
const PERSISTENT_YIELD = 250;
const STALE_AFTER = 10000;
const ENTER_DURATION = 320;
const SWAP_DURATION = 240;
const EXIT_DURATION = 170;
const SWIPE_CLOSE = 24;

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
  const inferredTone = options.icon === 'check' ? 'success' : options.icon === 'warning' || options.role === 'alert' ? 'error' : 'info';
  const tone = options.tone ?? inferredTone;
  const validAction = action?.label && typeof action.onClick === 'function' ? action : null;
  return {
    icon: options.icon ?? (tone === 'error' ? 'warning' : tone === 'success' ? 'check' : 'info'),
    title: String(options.title ?? ''),
    detail: options.detail ? String(options.detail) : '',
    action: validAction,
    // 0 = reste affichée tant que l'utilisateur ou l'appelant ne la ferme pas.
    duration: options.duration ?? (validAction ? 0 : DEFAULT_DURATION),
    role: options.role ?? (tone === 'error' ? 'alert' : 'status'),
    spinner: Boolean(options.spinner),
    closeLabel: options.closeLabel ?? 'Fermer la notification',
    onDismiss: typeof options.onDismiss === 'function' ? options.onDismiss : null,
    onTap: typeof options.onTap === 'function' ? options.onTap : null,
    // Une notification en file peut devenir obsolète avant son affichage.
    when: typeof options.when === 'function' ? options.when : null,
    tone,
    createdAt: Date.now(),
    shownAt: 0,
    dismissed: false,
  };
}

const persistent = (item) => item.duration <= 0;
const sameMessage = (a, b) => Boolean(a && b) && a.title === b.title && a.detail === b.detail;

function stopTimer() {
  if (timer) window.clearTimeout(timer);
  if (exitTimer) window.clearTimeout(exitTimer);
  timer = 0;
  exitTimer = 0;
}

/** Prochain message encore pertinent : ni annulé, ni obsolète, ni trop vieux. */
function nextItem() {
  // Les messages courts passent avant ceux qui attendent une action.
  const shortIndex = queue.findIndex((entry) => !entry.dismissed && !persistent(entry));
  if (shortIndex > 0) queue.unshift(queue.splice(shortIndex, 1)[0]);
  let next = queue.shift();
  while (next) {
    const tooOld = !next.action && !persistent(next) && Date.now() - next.createdAt > STALE_AFTER;
    if (!next.dismissed && !tooOld && (!next.when || next.when())) return next;
    next = queue.shift();
  }
  return null;
}

/** Durée restante du message affiché, raccourcie quand d'autres attendent. */
function remainingFor(item) {
  const elapsed = Date.now() - item.shownAt;
  if (queue.length === 0) return Math.max(0, item.duration - elapsed);
  const target = item.action ? QUEUED_ACTION_DURATION : QUEUED_DURATION;
  return Math.max(MIN_VISIBLE - elapsed, Math.min(item.duration, target) - elapsed, 0);
}

/** (Re)programme la fermeture et la barre de progression du message affiché. */
function schedule() {
  if (timer) window.clearTimeout(timer);
  timer = 0;
  if (!active || active.closing) return;
  const { item, node } = active;

  // Un message en attente d'action laisse passer les messages courts, puis revient.
  // Jamais entre deux messages en attente d'action (installer / mettre à jour) :
  // sinon ils se renverraient la place à l'infini.
  if (persistent(item)) {
    const shortWaiting = queue.some((entry) => !entry.dismissed && !persistent(entry));
    if (shortWaiting) timer = window.setTimeout(() => advance(true), Math.max(0, PERSISTENT_YIELD - (Date.now() - item.shownAt)));
    node.querySelector('.island__timer')?.setAttribute('hidden', '');
    return;
  }

  const remaining = remainingFor(item);
  timer = window.setTimeout(() => advance(false), remaining);
  updateMore();

  const bar = node.querySelector('.island__timer');
  if (!bar) return;
  bar.removeAttribute('hidden');
  if (reducedMotion() || typeof bar.animate !== 'function') return;
  const total = Math.max(1, item.duration);
  const from = Math.min(1, Math.max(0, remaining / total));
  bar.getAnimations?.().forEach((animation) => animation.cancel());
  bar.animate([{ transform: `scaleX(${from})` }, { transform: 'scaleX(0)' }], { duration: remaining, easing: 'linear', fill: 'forwards' });
}

/** Pastille « +2 » : nombre de messages encore en attente. */
function updateMore() {
  if (!active) return;
  const more = active.node.querySelector('.island__more');
  if (!more) return;
  const count = queue.filter((entry) => !entry.dismissed).length;
  more.textContent = count > 0 ? `+${count}` : '';
  more.hidden = count === 0;
}

function buildContent(item) {
  const bubble = el('span', { className: `island__icon island__icon--${item.tone}` });
  if (item.spinner) bubble.append(el('span', { className: 'island__spinner' }));
  else if (item.tone === 'success') bubble.append(icon('check2', 14, { stroke: 2.8 }));
  else bubble.append(icon(item.icon, 21));

  const copy = el('span', { className: 'island__copy' }, [
    el('span', { className: 'island__title', text: item.title }),
  ]);
  if (item.detail) copy.append(el('span', { className: 'island__detail', text: item.detail }));

  const parts = [bubble, copy, el('span', { className: 'island__more', attrs: { 'aria-hidden': 'true', hidden: true } })];

  if (item.action) {
    parts.push(el('button', {
      type: 'button',
      className: 'island__action',
      text: item.action.label,
      on: {
        click: () => {
          const callback = item.action.onClick;
          item.dismissed = true;
          advance(false, true);
          callback();
        },
      },
    }));
  }

  parts.push(el('button', {
    type: 'button',
    className: 'island__close',
    attrs: { 'aria-label': item.closeLabel },
    on: { click: () => { item.dismissed = true; advance(false); } },
  }, [icon('close', 18)]));

  parts.push(el('span', { className: 'island__timer', attrs: { 'aria-hidden': 'true' } }));
  return parts;
}

/** Glisser la capsule vers le haut la ferme (geste iOS). */
function attachSwipe(node) {
  let startY = null;
  let pointerId = null;
  node.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button')) return;
    startY = event.clientY;
    pointerId = event.pointerId;
    node.setPointerCapture?.(pointerId);
  });
  node.addEventListener('pointermove', (event) => {
    if (startY === null || event.pointerId !== pointerId) return;
    const dy = Math.min(0, event.clientY - startY);
    node.style.transform = `translateY(${dy}px)`;
  });
  const end = (event) => {
    if (startY === null || event.pointerId !== pointerId) return;
    const dy = event.clientY - startY;
    startY = null;
    node.style.transform = '';
    if (dy < -SWIPE_CLOSE && active?.node === node) {
      active.item.dismissed = true;
      advance(false);
    } else if (Math.abs(dy) < 6 && active?.node === node && typeof active.item.onTap === 'function') {
      const cb = active.item.onTap;
      active.item.dismissed = true;
      advance(false, true);
      cb();
    }
  };
  node.addEventListener('pointerup', end);
  node.addEventListener('pointercancel', end);
}

/** Ouvre la capsule depuis la pastille (« seed ») avec un léger ressort. */
function present(item) {
  const holder = root();
  holder.replaceChildren();
  item.shownAt = Date.now();

  const node = el('div', {
    className: `island island--${item.tone}`,
    attrs: { role: item.role, 'aria-live': item.role === 'alert' ? 'assertive' : 'polite' },
  }, [el('span', { className: 'island__seed', attrs: { 'aria-hidden': 'true' } }), ...buildContent(item)]);

  active = { item, node, closing: false };
  holder.append(node);
  attachSwipe(node);
  document.body.classList.add('has-island');
  if (!reducedMotion()) {
    node.classList.add('island--in');
    window.setTimeout(() => node.classList.remove('island--in'), ENTER_DURATION);
  }
  schedule();
}

/** Remplace le contenu dans la capsule déjà ouverte : pas de fermeture entre deux messages. */
function swap(item) {
  const node = active.node;
  item.shownAt = Date.now();
  node.className = `island island--${item.tone}`;
  node.setAttribute('role', item.role);
  node.setAttribute('aria-live', item.role === 'alert' ? 'assertive' : 'polite');
  node.replaceChildren(el('span', { className: 'island__seed', attrs: { 'aria-hidden': 'true' } }), ...buildContent(item));
  active = { item, node, closing: false };
  if (!reducedMotion()) {
    // Relance l'animation même si deux échanges se suivent.
    void node.offsetWidth;
    node.classList.add('island--swap');
    window.setTimeout(() => node.classList.remove('island--swap'), SWAP_DURATION);
  }
  schedule();
}

/**
 * Passe au message suivant : échange de contenu s'il y en a un, sinon rétractation.
 * @param {boolean} requeue remet le message actuel (en attente d'action) en fin de file
 * @param {boolean} skipDismiss n'appelle pas onDismiss (l'action a été choisie)
 */
function advance(requeue = false, skipDismiss = false) {
  stopTimer();
  const current = active;
  if (!current || current.closing) return;
  if (requeue && !current.item.dismissed) queue.push(current.item);
  else if (current.item.onDismiss && !skipDismiss) current.item.onDismiss();

  const next = nextItem();
  if (next) {
    swap(next);
    return;
  }

  current.closing = true;
  const finish = () => {
    current.node.remove();
    if (active === current) active = null;
    document.body.classList.remove('has-island');
    // Un message arrivé pendant la rétractation s'ouvre aussitôt.
    const late = nextItem();
    if (late) present(late);
  };
  if (reducedMotion()) finish();
  else {
    current.node.classList.add('island--out');
    exitTimer = window.setTimeout(finish, EXIT_DURATION);
  }
}

/**
 * Affiche une notification dans la capsule.
 * @param {{icon?:string,title:string,detail?:string,action?:{label:string,onClick:Function}|string,
 *   onAction?:Function,duration?:number,role?:string,spinner?:boolean,tone?:string}} options
 * @returns {Function} ferme cette notification (affichée ou en attente)
 */
/**
 * Audit PERF-01 : en mode bureau, #island-root est masqué ; la notification
 * (mise à jour PWA, hors ligne, synchronisation, erreurs) part alors dans les
 * notifications Liquid Glass du bureau au lieu d'être perdue.
 */
/** Ordinateur (admin / dispatcher) : le message part dans l'île de notifications. */
function versIle(item) {
  const erreur = item.role === 'alert' || item.icon === 'warning' || item.tone === 'error';
  const ton = erreur ? 'erreur' : item.tone === 'success' ? 'succes' : 'info';
  const type = item.spinner ? 'chargement' : item.action ? 'action' : ton;
  return notifierIle({
    type,
    ton: type === 'action' ? ton : undefined,
    titre: item.title,
    detail: item.detail,
    duree: item.spinner ? 0 : item.duration,
    action: item.action ? { libelle: item.action.label, onClick: item.action.onClick } : null,
    onTap: item.onTap,
    onFermer: item.onDismiss,
    quand: item.when,
  });
}

function versBureau(item) {
  let fermer = null;
  let fermeeAvant = false;
  const ton = item.role === 'alert' || item.icon === 'warning' || item.tone === 'error'
    ? 'danger'
    : item.tone === 'success'
      ? 'success'
      : 'neutre';
  import('../liquid-glass.js').then(({ notifierBureau }) => {
    if (fermeeAvant) return;
    fermer = notifierBureau(item.title, {
      ton,
      detail: item.detail,
      duree: item.duration,
      actionLabel: item.action?.label ?? null,
      onAction: item.action ? () => item.action.onClick() : null,
    });
  }).catch(() => undefined);
  return () => {
    fermeeAvant = true;
    if (typeof fermer === 'function') fermer();
  };
}

export function show(options = {}) {
  const item = normalize(options);
  if (document.body?.classList.contains('role-bureau') && document.getElementById('bureau-root')) {
    return ileBureauActive() ? versIle(item) : versBureau(item);
  }
  const dismiss = () => {
    item.dismissed = true;
    if (active?.item === item) advance(false, true);
    else {
      queue = queue.filter((entry) => entry !== item);
      updateMore();
    }
  };

  if (!active || active.closing) {
    if (active?.closing) { queue.push(item); return dismiss; }
    present(item);
    return dismiss;
  }
  if (item.when && !item.when()) return () => {};

  // Même message que celui affiché (ex. invitation à installer redemandée à chaque écran) :
  // jamais de doublon ; un message court est simplement prolongé.
  if (sameMessage(active.item, item)) {
    if (!persistent(active.item)) {
      active.item.shownAt = Date.now();
      schedule();
    }
    return () => {};
  }
  if (queue.some((entry) => !entry.dismissed && sameMessage(entry, item))) return () => {};

  queue.push(item);
  schedule();
  return dismiss;
}

/** Met à jour le détail de la notification affichée (ex. chrono de pause). */
export function updateIslandDetail(text) {
  const detail = active?.node.querySelector('.island__detail');
  if (detail) detail.textContent = String(text);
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
