// Test unitaire Lot D : pastilles sur le Dock bureau (Planning rouge, Points/Tournées gris),
// masquage à 0, aria-label, et plafonnement « 999+ ».
import test from 'node:test';
import assert from 'node:assert/strict';

const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...args) => {
  const timer = realSetInterval(fn, ms, ...args);
  timer?.unref?.();
  return timer;
};

function creerElementStub(tag) {
  const attrs = {};
  const dataset = {};
  const style = { setProperty: () => {}, removeProperty: () => {} };
  const classes = new Set();
  const children = [];
  const el = {
    tagName: String(tag).toUpperCase(),
    dataset,
    style,
    children,
    childNodes: [],
    hidden: false,
    _text: '',
    get textContent() {
      return this._text;
    },
    set textContent(v) {
      this._text = String(v ?? '');
    },
    get innerHTML() {
      return '';
    },
    set innerHTML(_v) {},
    get className() {
      return [...classes].join(' ');
    },
    set className(v) {
      classes.clear();
      for (const c of String(v ?? '').split(/\s+/).filter(Boolean)) classes.add(c);
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, force) => (force === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (force ? classes.add(c) : classes.delete(c))),
      contains: (c) => classes.has(c),
    },
    setAttribute(k, v) {
      attrs[k] = String(v);
      if (k === 'hidden') this.hidden = true;
    },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    removeAttribute: (k) => { delete attrs[k]; },
    append(...nodes) {
      for (const n of nodes) if (n && typeof n === 'object') children.push(n);
    },
    addEventListener: () => {},
    querySelector(sel) {
      if (sel === '.dock-badge') return this._find((n) => n.classList?.contains('dock-badge'));
      const m = /^\.di\[data-cle="([^"]+)"\]$/.exec(sel);
      if (m) return this._find((n) => n.classList?.contains('di') && n.dataset.cle === m[1]);
      return null;
    },
    querySelectorAll: () => [],
    _find(pred) {
      for (const c of children) {
        if (pred(c)) return c;
        const found = c._find?.(pred);
        if (found) return found;
      }
      return null;
    },
  };
  return el;
}

test('Lot D — pastilles du Dock : nombres, masquage à 0, 999+ et aria-label', async () => {
  const bureauRoot = creerElementStub('div');
  bureauRoot.id = 'bureau-root';

  globalThis.MutationObserver = class MutationObserver {
    observe() {}
    disconnect() {}
  };
  globalThis.window = {
    location: { origin: 'http://127.0.0.1:8011', href: 'http://127.0.0.1:8011/' },
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    setTimeout,
    clearTimeout,
    setInterval: globalThis.setInterval,
    requestAnimationFrame: (fn) => fn(),
  };
  globalThis.document = {
    body: { dataset: { env: 'dev' }, classList: { toggle: () => {} } },
    visibilityState: 'visible',
    addEventListener: () => {},
    getElementById: (id) => (id === 'bureau-root' ? bureauRoot : null),
    querySelectorAll: () => [],
    createElement: (tag) => creerElementStub(tag),
    createElementNS: (_ns, tag) => creerElementStub(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
  };

  const lg = await import('../public/assets/js/liquid-glass.js');
  assert.equal(lg.formaterPastilleDock(0), '');
  assert.equal(lg.formaterPastilleDock(12), '12');
  assert.equal(lg.formaterPastilleDock(999), '999');
  assert.equal(lg.formaterPastilleDock(1000), '999+');

  lg.initLiquidGlass();
  const dock = lg.getDockElement();
  assert.ok(dock, 'le Dock bureau doit être monté');

  lg.appliquerCompteursDock({ problemes: 2, points: 128, tournees: 6 });
  const diPlan = dock.querySelector('.di[data-cle="planning"]');
  const diPts = dock.querySelector('.di[data-cle="points"]');
  const diTour = dock.querySelector('.di[data-cle="tournees"]');

  const bPlan = diPlan.querySelector('.dock-badge');
  const bPts = diPts.querySelector('.dock-badge');
  const bTour = diTour.querySelector('.dock-badge');

  assert.equal(bPlan.hidden, false);
  assert.equal(bPlan.textContent, '2');
  assert.ok(bPlan.classList.contains('dock-badge--rouge'));
  assert.equal(diPlan.getAttribute('aria-label'), 'Planning (2 problèmes)');

  assert.equal(bPts.hidden, false);
  assert.equal(bPts.textContent, '128');
  assert.ok(bPts.classList.contains('dock-badge--gris'));
  assert.equal(diPts.getAttribute('aria-label'), 'Points (128)');

  assert.equal(bTour.hidden, false);
  assert.equal(bTour.textContent, '6');
  assert.ok(bTour.classList.contains('dock-badge--gris'));
  assert.equal(diTour.getAttribute('aria-label'), 'Tournées (6)');

  // Planning à 0 masqué, Points à 1000 affiché « 999+ »
  lg.appliquerCompteursDock({ problemes: 0, points: 1000, tournees: 0 });
  assert.equal(bPlan.hidden, true);
  assert.equal(bPlan.textContent, '');
  assert.equal(diPlan.getAttribute('aria-label'), 'Planning');
  assert.equal(bPts.textContent, '999+');
  assert.equal(bTour.hidden, true);
});
