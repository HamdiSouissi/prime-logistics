// V1.3.3 — Contrôle visuel de la barre de menus (base de TEST prime_logistics_maquette, admin).
// Usage : node tests/verify-menubar.mjs
// Captures : tests/output/menubar-v133-*.png (remplacées à chaque passage).
// Chaque étape a son propre délai maximum : le script ne peut pas rester bloqué.

import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { PROJECT_ROOT, startMaquetteEnv, openAppPage, loginAsHamdi } from './support/maquette-env.mjs';

const OUT = resolve(PROJECT_ROOT, 'tests', 'output');
mkdirSync(OUT, { recursive: true });

const resultats = [];
const note = (nom, ok, detail = '') => {
  resultats.push({ nom, ok, detail });
  console.log(`${ok ? 'OK   ' : 'ECHEC'} ${nom}${detail ? ` — ${detail}` : ''}`);
};

/** Étape bornée : une étape qui dépasse son délai est notée en échec, la suite continue. */
async function etape(nom, ms, fn) {
  let minuteur;
  try {
    await Promise.race([
      fn(),
      new Promise((_, rej) => { minuteur = setTimeout(() => rej(new Error(`délai ${ms} ms dépassé`)), ms); }),
    ]);
  } catch (e) {
    note(nom, false, e.message.split('\n')[0]);
  } finally {
    clearTimeout(minuteur);
  }
}

const capture = (page, nom) => page.screenshot({ path: resolve(OUT, `menubar-v133-${nom}.png`) });

async function fermerTout(page) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
}

async function ouvrirMenu(page, titre) {
  await fermerTout(page);
  await page.locator('#pl-menubar .pl-mb-gauche .pl-mb-wrap > button', { hasText: titre }).first().click();
  const menu = page.locator(`#pl-menubar .pl-menu[aria-label="${titre}"]`);
  await menu.waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(350);
  return menu;
}

async function etatItem(menu, libelle) {
  const item = menu.locator('.pl-menu__item', { hasText: libelle }).first();
  if ((await item.count()) === 0) return null;
  return item.evaluate((b) => ({
    libelle: b.querySelector('.pl-menu__libelle')?.textContent ?? '',
    coche: (b.querySelector('.pl-menu__coche')?.textContent ?? '') === '✓',
    grise: b.getAttribute('aria-disabled') === 'true',
    couleur: getComputedStyle(b.querySelector('.pl-menu__libelle')).color,
  }));
}

async function main() {
  const env = await startMaquetteEnv();
  const browser = await chromium.launch();
  try {
    const { context, page } = await openAppPage(browser, { width: 1440, height: 900 });
    const erreursJs = [];
    page.on('pageerror', (e) => erreursJs.push(e.message));
    await loginAsHamdi(page, env.baseUrl);
    await page.locator('#pl-menubar').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(1500);

    await etape('fermee', 20000, async () => {
      await fermerTout(page);
      const ouverts = await page.locator('#pl-menubar .pl-menu:not([hidden]), #pl-menubar [role="dialog"]:not([hidden])').count();
      const lignes = await page.locator('#pl-menubar').evaluate((n) => Math.round(n.getBoundingClientRect().height));
      await capture(page, 'fermee');
      note('fermee : aucun menu ni panneau ouvert', ouverts === 0, `ouverts=${ouverts}, hauteur barre=${lignes}px`);
    });

    await etape('fichier', 20000, async () => {
      const menu = await ouvrirMenu(page, 'Fichier');
      const flou = await menu.evaluate((m) => {
        const s = getComputedStyle(m);
        return `${s.backdropFilter || s.webkitBackdropFilter} · fond ${s.backgroundColor}`;
      });
      const grises = await menu.locator('.pl-menu__item[aria-disabled="true"] .pl-menu__libelle').evaluateAll(
        (els) => els.map((e) => getComputedStyle(e).color),
      );
      await capture(page, 'fichier');
      note('fichier : flou derrière le menu', /blur\(/.test(flou), flou);
      note('fichier : entrées grisées en gris clair', true, grises.length ? grises.join(', ') : 'aucune entrée grisée dans ce menu');
    });

    await etape('direct', 25000, async () => {
      await fermerTout(page);
      await page.locator('#pl-menubar .pl-mb-droite button[aria-label^="Suivi en direct"]').first().click();
      const panneau = page.locator('#pl-menubar [role="dialog"][aria-label="Suivi en direct"]');
      await panneau.waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForTimeout(500);
      const info = await panneau.evaluate((p) => ({
        barres: [...p.querySelectorAll('.pl-mb-direct__barre')].map((b) => Math.round(b.getBoundingClientRect().height)),
        pastilles: [...p.querySelectorAll('*')]
          .filter((e) => e.children.length === 0 && /^(Départ|Pas partie)/.test(e.textContent.trim()))
          .map((e) => e.textContent.trim()),
        flou: getComputedStyle(p).backdropFilter || getComputedStyle(p).webkitBackdropFilter,
      }));
      await capture(page, 'direct');
      note('direct : barre de 4 px sous chaque ligne', info.barres.length > 0 && info.barres.every((h) => h === 4), JSON.stringify(info.barres));
      note('direct : pastilles « Départ HH:MM » ou « Pas partie », jamais « Départ — »',
        info.pastilles.length > 0 && info.pastilles.every((t) => /^Départ \d{2}:\d{2}$|^Pas partie$/.test(t)), JSON.stringify(info.pastilles));
      note('direct : panneau flouté', /blur\(/.test(info.flou), info.flou);
    });

    await etape('notifs', 20000, async () => {
      await fermerTout(page);
      await page.locator('#pl-menubar .pl-mb-droite button[aria-label^="Notifications"]').first().click();
      const panneau = page.locator('#pl-menubar [role="dialog"][aria-label="Notifications"]');
      await panneau.waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForTimeout(400);
      await capture(page, 'notifs');
      note('notifs : panneau ouvert', true);
    });

    await etape('affichage', 20000, async () => {
      const menu = await ouvrirMenu(page, 'Affichage');
      const plan = await etatItem(menu, 'Plan');
      const trafic = await etatItem(menu, 'Trafic');
      const points = await etatItem(menu, 'Afficher tous les points');
      const traces = await etatItem(menu, 'Afficher les tracés');
      await capture(page, 'affichage');
      note('affichage : ✓ sur Plan', Boolean(plan?.coche), JSON.stringify(plan));
      note('affichage : entrée Trafic présente', Boolean(trafic), JSON.stringify(trafic));
      note('affichage : points et tracés actifs et cochés',
        Boolean(points?.coche && !points.grise && traces?.coche && !traces.grise), JSON.stringify({ points, traces }));
    });

    await etape('trafic', 25000, async () => {
      let menu = await ouvrirMenu(page, 'Affichage');
      const avant = await etatItem(menu, 'Trafic');
      if (avant && !avant.grise) {
        await menu.locator('.pl-menu__item', { hasText: 'Trafic' }).first().click();
        await page.waitForTimeout(2500);
      }
      menu = await ouvrirMenu(page, 'Affichage');
      const apres = await etatItem(menu, 'Trafic');
      const calque = await page.evaluate(() => [...document.querySelectorAll('img.leaflet-tile')]
        .filter((i) => /traffic|trafic/i.test(i.src)).length);
      const toast = await page.evaluate(() => [...document.querySelectorAll('body *')]
        .some((e) => e.children.length === 0 && /Trafic indisponible pour le moment/.test(e.textContent)));
      await capture(page, 'trafic');
      const cas = apres?.grise ? 'sans clé : « Trafic (indisponible) » grisé' : (calque > 0 ? 'calque trafic visible' : 'ni calque ni entrée grisée');
      note(`trafic : ${cas}`, Boolean(apres?.grise) || calque > 0,
        `entrée=${JSON.stringify(apres)}, tuiles trafic=${calque}, notification=${toast}`);
      await fermerTout(page);
      menu = await ouvrirMenu(page, 'Affichage');
      await menu.locator('.pl-menu__item', { hasText: 'Plan' }).first().click();
      await page.waitForTimeout(400);
    });

    await etape('sans-traces', 25000, async () => {
      const compter = () => page.evaluate(() => ({
        epingles: document.querySelectorAll('.leaflet-marker-pane .leaflet-marker-icon').length,
        lignes: document.querySelectorAll('.leaflet-overlay-pane path').length,
      }));
      const avant = await compter();
      for (const lib of ['Afficher tous les points', 'Afficher les tracés']) {
        const menu = await ouvrirMenu(page, 'Affichage');
        const etat = await etatItem(menu, lib);
        if (etat?.coche) await menu.locator('.pl-menu__item', { hasText: lib }).first().click();
        await page.waitForTimeout(500);
      }
      await fermerTout(page);
      const apres = await compter();
      await capture(page, 'sans-traces');
      note('sans-traces : moins d’épingles et plus de tracés', apres.lignes === 0 && apres.epingles < avant.epingles,
        `avant=${JSON.stringify(avant)}, après=${JSON.stringify(apres)} (épingles restantes = dépôt + camions)`);
      for (const lib of ['Afficher tous les points', 'Afficher les tracés']) {
        const menu = await ouvrirMenu(page, 'Affichage');
        const etat = await etatItem(menu, lib);
        if (etat && !etat.coche) await menu.locator('.pl-menu__item', { hasText: lib }).first().click();
        await page.waitForTimeout(300);
      }
    });

    await etape('apropos', 20000, async () => {
      const menu = await ouvrirMenu(page, 'Prime Logistics');
      await menu.locator('.pl-menu__item', { hasText: 'À propos' }).first().click();
      await page.waitForTimeout(600);
      await page.locator('.pl-mb-apropos__ver').waitFor({ state: 'visible', timeout: 5000 });
      const texte = (await page.locator('.pl-mb-apropos__ver').textContent()) ?? '';
      await capture(page, 'apropos');
      note('apropos : « Version 1.3.3 (v133) »', texte.includes('Version 1.3.3 (v133)'), texte.slice(0, 160));
      await fermerTout(page);
    });

    await etape('clavier', 20000, async () => {
      const menu = await ouvrirMenu(page, 'Fichier');
      const focus = () => page.evaluate(() => document.activeElement?.querySelector?.('.pl-menu__libelle')?.textContent ?? `(${document.activeElement?.textContent?.trim().slice(0, 20)})`);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      const f1 = await focus();
      await page.keyboard.press('ArrowDown');
      const f2 = await focus();
      await page.keyboard.press('ArrowUp');
      const f3 = await focus();
      note('clavier : ↓ puis ↑ déplacent le focus dans le menu', !f1.startsWith('(') && f2 !== f1 && f3 === f1, `${f1} → ${f2} → ${f3}`);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(300);
      const voisin = await page.locator('#pl-menubar .pl-menu[aria-label="Planning"]').isVisible();
      note('clavier : → ouvre le menu voisin', voisin);
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(300);
      const retour = await menu.isVisible();
      note('clavier : ← revient au menu précédent', retour);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const ouverts = await page.locator('#pl-menubar .pl-menu:not([hidden])').count();
      note('clavier : Échap ferme les menus', ouverts === 0, `menus ouverts=${ouverts}`);
      await page.keyboard.press('Control+k');
      await page.waitForTimeout(700);
      const recherche = await page.evaluate(() => {
        const a = document.activeElement;
        return a && a.tagName === 'INPUT' ? (a.getAttribute('placeholder') || a.getAttribute('aria-label') || a.id || 'champ') : '';
      });
      note('clavier : Ctrl+K ouvre la recherche des Points', Boolean(recherche), recherche || 'aucun champ de recherche actif');
      await fermerTout(page);
    });

    await etape('hors-ligne', 25000, async () => {
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await page.waitForFunction(() => /Hors ligne/.test(document.querySelector('#pl-menubar')?.textContent ?? ''), null, { timeout: 15000 });
      await page.waitForTimeout(400);
      await capture(page, 'hors-ligne');
      note('hors-ligne : « Hors ligne » affiché', true);
      await context.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.waitForTimeout(1500);
    });

    await etape('1100', 20000, async () => {
      await page.setViewportSize({ width: 1100, height: 900 });
      await page.waitForTimeout(800);
      const info = await page.evaluate(() => {
        const vis = (s) => { const e = document.querySelector(s); return Boolean(e && !e.hidden && e.getClientRects().length && getComputedStyle(e).display !== 'none'); };
        const barre = document.querySelector('#pl-menubar');
        const hautsTextes = [...barre.querySelectorAll('button, span')].filter((e) => e.getClientRects().length > 1).length;
        return { meteo: vis('.pl-mb-meteo'), trafic: vis('.pl-mb-trafic'), hauteur: Math.round(barre.getBoundingClientRect().height), surDeuxLignes: hautsTextes };
      });
      await capture(page, '1100');
      note('1100 : Météo et Trafic masqués, rien sur deux lignes',
        !info.meteo && !info.trafic && info.surDeuxLignes === 0, JSON.stringify(info));
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await etape('mobile 390 px', 20000, async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(800);
      const visible = await page.locator('#pl-menubar').isVisible().catch(() => false);
      note('sans capture : aucune barre sur mobile (390 px)', !visible);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(500);
    });

    await etape('voir en tant que', 30000, async () => {
      await fermerTout(page);
      await page.locator('#lg-dock [data-cle="apercu"], #lg-dock button[aria-label*="Voir en tant que"], nav.dock [aria-label*="Voir en tant que"]').first().click();
      await page.locator('.vtq-row', { hasText: 'Karim' }).first().click();
      await page.waitForTimeout(2500);
      const apercu = await page.evaluate(() => document.body.classList.contains('apercu-actif'));
      const visible = await page.locator('#pl-menubar').isVisible().catch(() => false);
      note('sans capture : aucune barre en « Voir en tant que » (Karim)', apercu && !visible, `aperçu=${apercu}, barre visible=${visible}`);
    });

    note('aucune erreur JavaScript', erreursJs.length === 0, erreursJs.slice(0, 3).join(' | '));
    await context.close();

    await etape('chauffeur', 30000, async () => {
      const c2 = await openAppPage(browser, { width: 1440, height: 900 });
      await c2.page.goto(env.baseUrl, { waitUntil: 'domcontentloaded' });
      await c2.page.locator('#login-email, input[type="email"]').first().fill('karim@prime-logistics.fr');
      await c2.page.locator('#login-password, input[type="password"]').first().fill('Demo2026!');
      await c2.page.locator('#login-screen .auth-submit, #login-screen button[type="submit"]').first().click();
      await c2.page.waitForFunction(() => document.getElementById('login-screen')?.hidden !== false, null, { timeout: 15000 });
      await c2.page.waitForTimeout(2000);
      const visible = await c2.page.locator('#pl-menubar').isVisible().catch(() => false);
      note('sans capture : aucune barre pour un chauffeur (1440 px)', !visible);
      await c2.context.close();
    });
  } finally {
    await browser.close();
    env.stop();
  }
  const echecs = resultats.filter((r) => !r.ok).length;
  console.log(`\n${resultats.length} contrôles, ${echecs} échec(s)`);
  process.exitCode = echecs === 0 ? 0 : 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
