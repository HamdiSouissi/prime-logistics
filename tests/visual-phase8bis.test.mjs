import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit } from 'playwright';

import './support/app-server.mjs';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const OUTPUT = join(process.cwd(), 'docs', 'preuves', 'phase8bis');
const WIDTHS = [360, 390];
const HEIGHT = 844;

const results = [];
let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  const line = `${ok ? 'OK  ' : 'ECHEC'} ${label}${detail ? ` — ${detail}` : ''}`;
  results.push(line);
  console.log(line);
}

const browser = await webkit.launch();
mkdirSync(OUTPUT, { recursive: true });
const errors = [];

const context = await browser.newContext({
  viewport: { width: WIDTHS[0], height: HEIGHT },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});
// PWA installée : le bandeau d'installation ne doit pas occuper la capsule.
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
});
const page = await context.newPage();
page.on('pageerror', (error) => errors.push(error.message));

for (const width of WIDTHS) {
  await page.setViewportSize({ width, height: HEIGHT });
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.setItem('prime-logistics-v0:prod', JSON.stringify({
      depot: { label: 'Dépôt · Lyon 2e', lat: 45.764, lng: 4.835 },
      stops: [
        { id: 'a', label: '12 rue de la République, Lyon 2e', lat: 45.765, lng: 4.836 },
        { id: 'b', label: '5 place Bellecour, Lyon 2e', lat: 45.760, lng: 4.840 },
        { id: 'c', label: '30 avenue Jean Jaurès, Lyon 7e', lat: 45.756, lng: 4.845 },
      ],
      tour: null,
    }));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  // Insets d'un iPhone installé, absents d'un simple viewport de navigateur.
  await page.addStyleTag({ content: ':root { --safe-top: 59px !important; --safe-bottom: 34px !important; }' });

  const home = await page.evaluate(() => {
    const rect = (node) => {
      if (!node) return null;
      const { left, top, right, bottom, width, height } = node.getBoundingClientRect();
      return { left, top, right, bottom, width, height };
    };
    const stats = Array.from(document.querySelectorAll('#home-screen .stat')).map((node) => {
      const label = node.querySelector('.stat__label');
      const value = node.querySelector('.stat__value');
      return {
        label: label?.textContent,
        value: value?.textContent,
        labelRect: rect(label),
        valueRect: rect(value),
        labelFont: Number.parseFloat(getComputedStyle(label).fontSize),
        valueFont: Number.parseFloat(getComputedStyle(value).fontSize),
        lines: Math.round(value.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(value).lineHeight)),
      };
    });
    const brand = document.querySelector('#app-header .brand-pill');
    const icon = brand?.querySelector('img');
    const actions = Array.from(document.querySelectorAll('#app-header .glass-bar__button'))
      .map((node) => node.getAttribute('aria-label'));
    const plan = document.querySelector('#home-screen .btn--plan');
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      overflowY: document.documentElement.scrollHeight - window.innerHeight,
      stats,
      brand: brand?.textContent.trim(),
      iconWidth: icon ? rect(icon).width : 0,
      actions,
      planRect: rect(plan),
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });

  check(`${width}px accueil : aucune largeur artificielle`, home.overflowX <= 0, `${home.overflowX}px`);
  check(`${width}px accueil : aucune hauteur parasite`, home.overflowY <= 0, `${home.overflowY}px`);
  check(`${width}px marque : pastille 30 px et nom complet`,
    home.brand === 'Prime Logistics' && Math.round(home.iconWidth) === 30,
    `${home.brand} / ${home.iconWidth}px`);
  check(`${width}px barre verre : Historique · Réglages · Partager`,
    home.actions.length === 3 && home.actions[0] === 'Historique' && home.actions[1] === 'Réglages'
      && home.actions[2].startsWith('Partager'), home.actions.join(' · '));
  check(`${width}px chiffres : quatre libellés A14`,
    home.stats.map((item) => item.label).join(' · ') === 'Arrêts · Départ · Distance · Fin prévue',
    home.stats.map((item) => item.label).join(' · '));
  check(`${width}px chiffres : libellé et valeur sur une ligne, 13–20 px`,
    home.stats.length === 4 && home.stats.every((item) => item.lines === 1
      && item.labelRect.height <= 24 && item.valueRect.height <= 26
      && item.labelFont >= 12 && item.labelFont <= 20 && item.valueFont >= 13 && item.valueFont <= 20),
    home.stats.map((item) => `${item.label}=${item.value} (libellé ${item.labelFont}px/${item.labelRect.height}px, valeur ${item.valueFont}px/${item.valueRect.height}px, ${item.lines} ligne)`).join(', '));
  check(`${width}px bouton principal visible sans défilement`,
    Boolean(home.planRect) && home.planRect.bottom <= home.viewport.height && home.planRect.top >= 0,
    JSON.stringify(home.planRect));
  await page.screenshot({ path: join(OUTPUT, `accueil-${width}.png`) });

  await page.evaluate(async () => {
    const { clearIsland } = await import('/assets/js/ui/island.js');
    const { showToast } = await import('/assets/js/ui/toast.js');
    clearIsland();
    showToast('Capsule Clarté', { detail: 'Une seule notification en haut', duration: 0 });
  });
  await page.waitForSelector('.island');
  await page.waitForTimeout(500);
  const island = await page.evaluate(() => {
    const node = document.querySelector('.island');
    const seed = node.querySelector('.island__seed');
    const islandRect = node.getBoundingClientRect();
    const seedRect = seed.getBoundingClientRect();
    const header = document.querySelector('#app-header');
    return {
      title: node.querySelector('.island__title')?.textContent,
      seedOffset: (seedRect.left + seedRect.width / 2) - (islandRect.left + islandRect.width / 2),
      seedTransform: getComputedStyle(seed).transform,
      headerTop: Number.parseFloat(getComputedStyle(header).top),
      animation: getComputedStyle(node).animationDuration,
    };
  });
  check(`${width}px capsule : germe centré sans translateX`,
    island.title === 'Capsule Clarté' && Math.abs(island.seedOffset) < 1
      && !island.seedTransform.includes('translate'),
    `écart ${island.seedOffset}px / ${island.seedTransform}`);
  check(`${width}px capsule : en-tête décalé sous la capsule`,
    island.headerTop >= 130 && island.animation === '0.35s',
    `top ${island.headerTop}px / animation ${island.animation}`);
  await page.screenshot({ path: join(OUTPUT, `capsule-${width}.png`) });
  await page.evaluate(async () => {
    const { clearIsland } = await import('/assets/js/ui/island.js');
    clearIsland();
  });

  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.waitForSelector('#settings-screen:not([hidden]) .settings-row');
  const settings = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#settings-screen .settings-row'));
    const tiles = Array.from(document.querySelectorAll('#settings-screen .settings-tile'));
    return {
      active: rows.filter((node) => !node.disabled).map((node) => node.querySelector('.settings-row__label').textContent),
      soon: rows.filter((node) => node.disabled && node.querySelector('.settings-row__soon')?.textContent === 'Bientôt').length,
      tiles: tiles.length,
      tileSize: tiles[0]?.getBoundingClientRect().width ?? 0,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  // La Phase 10 active 7 réglages dans l'ordre DOM, 2 restent « Bientôt » (Export/Import).
  const expectedActive = [
    'Application de navigation',
    settings.home ? 'Mon domicile' : 'Ajouter mon domicile',
    "Heure de départ habituelle",
    "Durée moyenne d'un arrêt",
    'Lieux connus',
    "Actualiser l'application",
    'À propos',
  ];
  check(`${width}px réglages : sept actions actives, le reste « Bientôt »`,
    settings.active.join(' · ') === expectedActive.join(' · ') && settings.soon === 2,
    `${settings.active.join(' · ')} / ${settings.soon} lignes désactivées`);
  check(`${width}px réglages : pastilles carrées de 30 px sans débordement`,
    settings.tiles >= 8 && Math.round(settings.tileSize) === 30 && settings.overflowX <= 0,
    `${settings.tiles} pastilles de ${settings.tileSize}px / débordement ${settings.overflowX}px`);
  await page.screenshot({ path: join(OUTPUT, `reglages-${width}.png`) });

}

check('aucune erreur JavaScript WebKit', errors.length === 0, errors.join(' | '));
await context.close();
writeFileSync(join(OUTPUT, 'resultats.json'), `${JSON.stringify(results, null, 2)}\n`);
await browser.close();

if (failures > 0) {
  console.error(`${failures} échec(s)`);
  process.exitCode = 1;
}
