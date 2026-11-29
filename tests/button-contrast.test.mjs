import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'recette5');

// Inventaire exhaustif des boutons de l'application et de leurs quatre états.
const FIXTURES = [
  ['btn', 'normal', '.btn', 'Texte'],
  ['btn--primary', 'normal', '.btn.btn--primary', 'Planifier'],
  ['btn--primary', 'appui', '.btn.btn--primary', 'Planifier', 'active'],
  ['btn--primary', 'désactivé', '.btn.btn--primary', 'Planifier', 'disabled'],
  ['btn--primary', 'chargement', '.btn.btn--primary', 'Planifier', 'loading'],
  ['btn--primary', 'chargement + désactivé', '.btn.btn--primary', 'Planifier', 'loading-disabled'],
  ['btn--secondary', 'normal', '.btn.btn--secondary', 'Ajouter'],
  ['btn--secondary', 'désactivé', '.btn.btn--secondary', 'Ajouter', 'disabled'],
  ['btn--secondary', 'pas prêt', '.add-action .btn.btn--secondary', 'Ajouter'],
  ['btn--secondary', 'prêt', '.add-action .btn.btn--secondary', 'Ajouter', 'ready'],
  ['btn--quiet', 'normal', '.btn.btn--quiet', 'Historique'],
  ['btn--quiet', 'désactivé', '.btn.btn--quiet', 'Historique', 'disabled'],
  ['btn--danger-text', 'normal', '.btn.btn--danger-text', 'Tout effacer'],
  ['btn--danger-text', 'désactivé', '.btn.btn--danger-text', 'Tout effacer', 'disabled'],
  ['btn--danger', 'normal', '.btn.btn--danger', 'Échec'],
  ['live-action btn--danger', 'normal', '.btn.live-action.btn--danger', 'Échec', 'live-action'],
  ['btn--danger', 'survol', '.btn.btn--danger', 'Échec', 'hover'],
  ['btn--danger', 'appui', '.btn.btn--danger', 'Échec', 'active'],
  ['btn--danger', 'désactivé ARIA', '.btn.btn--danger', 'Échec', 'aria'],
  ['btn--danger', 'désactivé', '.btn.btn--danger', 'Échec', 'disabled'],
  ['btn--danger', 'chargement', '.btn.btn--danger', 'Échec', 'loading'],
  ['btn--success', 'normal', '.btn.btn--success', 'Terminé'],
  ['btn--success', 'désactivé ARIA', '.btn.btn--success', 'Terminé', 'aria'],
  ['btn--success', 'désactivé', '.btn.btn--success', 'Terminé', 'disabled'],
  ['icon-button', 'normal', '.icon-button', 'Icône'],
  ['icon-button', 'appui', '.icon-button', 'Icône', 'active'],
  ['icon-button', 'désactivé', '.icon-button', 'Icône', 'disabled'],
  ['icon-button', 'actualisation', '.icon-button.icon-button--refreshing', 'Icône'],
  ['icon-button', 'partage', '.icon-button.icon-button--sharing', 'Icône'],
  ['icon-button', 'recentrage', '.icon-button.icon-button--recentering', 'Icône'],
  ['tab', 'inactif', '.tab', 'Adresse', 'tab'],
  ['tab', 'appui', '.tab', 'Adresse', 'tab-active'],
  ['tab', 'sélectionné', '.tab', 'Adresse', 'tab-selected'],
  ['row-button', 'normal', '.row-button', 'Centrer'],
  ['row-button', 'suppression', '.row-button.row-button--danger', 'Supprimer'],
  ['row-button', 'désactivé', '.row-button', 'Centrer', 'disabled'],
  ['toast', 'action', '.toast button', 'Annuler', 'toast'],
  ['notice', 'action', '.notice__action', 'Réessayer', 'notice'],
  ['result-choice', 'normal', '.result-choice', 'Livraison'],
  ['result-choice', 'sélectionné', '.result-choice', 'Livraison', 'selected'],
  ['autocomplete', 'sélection', '.autocomplete__option', 'Adresse', 'option'],
  ['history-day', 'normal', '.history-day', '28'],
  ['history-day', 'désactivé', '.history-day', '28', 'disabled'],
  ['history-day', 'sélectionné', '.history-day.history-day--selected', '28'],
  ['install', 'bouton', '.install-button', 'Installer'],
  ['install', 'plus tard', '.install-help__close', 'Plus tard'],
  ['install', 'bandeau installer', '.install-banner__install', 'Installer'],
  ['install', 'bandeau plus tard', '.install-banner__later', 'Plus tard'],
  ['offline', 'réessayer', '.offline-retry', 'Réessayer'],
  ['dialog', 'annuler', '.btn.btn--secondary', 'Annuler'],
  ['dialog', 'supprimer', '.btn.btn--danger', 'Supprimer'],
];

function channels(color) {
  const values = color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  return { r: values[0], g: values[1], b: values[2], a: values[3] ?? 1 };
}

function over(foreground, background) {
  const a = foreground.a;
  return {
    r: foreground.r * a + background.r * (1 - a),
    g: foreground.g * a + background.g * (1 - a),
    b: foreground.b * a + background.b * (1 - a),
    a: 1,
  };
}

function luminance({ r, g, b }) {
  const linear = (value) => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(text, background) {
  const first = luminance(text);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

const browser = await webkit.launch();
const context = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true });
const page = await context.newPage();
await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 20000 });
mkdirSync(OUTPUT, { recursive: true });

await page.evaluate((fixtures) => {
  document.querySelector('#contrast-fixtures')?.remove();
  const root = document.createElement('div');
  root.id = 'contrast-fixtures';
  root.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;overflow:auto;padding:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px;align-content:start';
  fixtures.forEach(([name, state, selector, label, variant], index) => {
    const wrapper = document.createElement('div');
    wrapper.id = `fixture-${index}`;
    wrapper.style.cssText = 'padding:6px;border:1px solid #ddd;background:#fff';
    if (state === 'inactif' || state === 'appui' || state === 'sélection' || variant === 'tab' || variant === 'tab-active' || variant === 'tab-selected') {
      wrapper.style.background = '#F6F6F5';
    }
    if (variant === 'toast') wrapper.style.background = '#0A0A0A';
    if (variant === 'notice') wrapper.style.background = '#FDECEA';
    const host = document.createElement('div');
    if (variant === 'add-action' || selector.includes('add-action')) host.className = 'add-action';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = selector.slice(1).replaceAll('.', ' ');
    button.textContent = label;
    if (variant === 'disabled' || variant === 'loading-disabled') button.disabled = true;
    if (variant === 'aria') button.setAttribute('aria-disabled', 'true');
    if (variant === 'ready') button.classList.add('is-ready');
    if (variant === 'loading' || variant === 'loading-disabled') button.classList.add('is-loading');
    if (variant === 'refreshing' || variant === 'sharing' || variant === 'recentering') {
      button.classList.add(`icon-button--${variant}`);
    }
    if (variant === 'tab-selected') button.setAttribute('aria-selected', 'true');
    if (variant === 'selected') button.setAttribute('aria-pressed', 'true');
    if (variant === 'live-action') {
      const labelSpan = document.createElement('span');
      labelSpan.className = 'live-action__label';
      labelSpan.textContent = label;
      button.replaceChildren(labelSpan);
    }
    if (variant === 'option') button.classList.add('is-active');
    if (variant === 'tab' || variant === 'tab-active' || variant === 'tab-selected') button.setAttribute('aria-selected', variant === 'tab-selected' ? 'true' : 'false');
    if (variant === 'offline') button.className = 'offline-retry';
    host.append(button);
    wrapper.append(host);
    root.append(wrapper);
  });
  document.body.append(root);
}, FIXTURES);

const rows = [];
let failures = 0;
for (const [index, [name, state, , , variant]] of FIXTURES.entries()) {
  const selector = `#fixture-${index} button`;
  if (variant === 'hover') await page.hover(selector);
  if (variant === 'active') {
    const box = await page.locator(selector).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  }
  const measured = await page.evaluate((item) => {
    const node = document.querySelector(`#fixture-${item} button`);
    const host = node.parentElement.parentElement;
    const buttonStyle = getComputedStyle(node);
    const labelStyle = getComputedStyle(node.querySelector('.live-action__label') ?? node);
    const hostStyle = getComputedStyle(host);
    const alpha = Number((buttonStyle.backgroundImage.match(/rgba?\([^)]*?,\s*([\d.]+)\)/) ?? [])[1] ?? 0);
    return {
      text: labelStyle.color,
      background: buttonStyle.backgroundColor,
      opacity: Number(buttonStyle.opacity),
      parent: hostStyle.backgroundColor,
      shimmer: alpha,
    };
  }, index);
  if (variant === 'active') await page.mouse.up();

  const parent = channels(measured.parent);
  const text = over(channels(measured.text), parent);
  const background = over(channels(measured.background), parent);
  const withOpacityText = over({ ...text, a: text.a * measured.opacity }, parent);
  const withOpacityBackground = over({ ...background, a: background.a * measured.opacity }, parent);
  const worstBackground = over({ r: 255, g: 255, b: 255, a: measured.shimmer }, withOpacityBackground);
  const ratio = contrast(withOpacityText, worstBackground);
  const ok = ratio >= 4.5;
  if (!ok) failures += 1;
  rows.push({
    bouton: name,
    état: state,
    texte: measured.text,
    fond: measured.background,
    ratio: Number(ratio.toFixed(2)),
    conforme: ok,
  });
  console.log(`${ok ? 'OK  ' : 'ECHEC'} ${name} / ${state} — ${ratio.toFixed(2)}:1`);
}

const labelColors = await page.evaluate(() => {
  const label = document.querySelector('#contrast-fixtures .live-action.btn--danger .live-action__label');
  const probe = document.createElement('span');
  probe.style.color = 'var(--color-danger)';
  document.body.append(probe);
  const colors = { label: getComputedStyle(label).color, danger: getComputedStyle(probe).color };
  probe.remove();
  return colors;
});
assert.equal(labelColors.label, labelColors.danger, 'libellé Échec des actions de tournée en --color-danger');

await page.screenshot({ path: join(OUTPUT, 'webkit-boutons-contrastes.png'), fullPage: false });
writeFileSync(join(OUTPUT, 'contrastes-boutons.json'), JSON.stringify({
  date: new Date().toISOString(),
  navigateur: 'WebKit 27.2, 393x852',
  seuil: 4.5,
  assertions: rows.length,
  failures,
  rows,
}, null, 2));
assert.equal(failures, 0, `${failures} bouton(s) sous le seuil`);
await browser.close();
console.log(`${rows.length} assertions, ${failures} échec(s)`);
