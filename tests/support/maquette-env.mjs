// V1.3 Lot A0 — Environnement partagé pour capture-maquette.mjs et v13-maquette.test.mjs.
// Prépare la base `prime_logistics_maquette` (via maquette-fixture.php), démarre un
// serveur PHP dédié sur un port libre avec PRIME_LOGISTICS_CONFIG, et fournit les
// helpers de connexion/navigation Playwright (pré- et post-refonte).

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installerTuilesLocales } from './tiles.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = resolve(HERE, '..', '..');
export const MAQUETTES_DIR = resolve(PROJECT_ROOT, 'docs', 'maquettes', 'mobile-dispatcher');
export const CAPTURES_DIR = resolve(PROJECT_ROOT, 'docs', 'captures', 'refonte');

export const SCREENS = {
  connexion: { html: 'Connexion.html', png: 'Connexion.png', auth: false },
  planning: { html: 'Planning.html', png: 'Planning.png', auth: true, dockCle: 'planning', dockLabel: 'Planning' },
  affecter: { html: 'Affecter.html', png: 'Affecter.png', auth: true, dockCle: 'planning', dockLabel: 'Planning' },
  endirect: { html: 'SuiviDirect.html', png: 'SuiviDirect.png', auth: true, dockCle: 'endirect', dockLabel: 'En direct' },
  suividetail: { html: 'SuiviDetail.html', png: 'SuiviDetail.png', auth: true, dockCle: 'endirect', dockLabel: 'En direct' },
  tournees: { html: 'TourneesTypes.html', png: 'TourneesTypes.png', auth: true, dockCle: 'tournees', dockLabel: 'Tournées' },
  tourneetype: { html: 'TourneeType.html', png: 'TourneeType.png', auth: true, dockCle: 'tournees', dockLabel: 'Tournées' },
  equipe: { html: 'Equipe.html', png: 'Equipe.png', auth: true, dockCle: 'equipe', dockLabel: 'Équipe' },
  utilisateur: { html: 'Utilisateur.html', png: 'Utilisateur.png', auth: true, dockCle: 'equipe', dockLabel: 'Équipe' },
  reglages: { html: 'Reglages.html', png: 'Reglages.png', auth: true, dockCle: 'reglages', dockLabel: 'Réglages' },
  statistiques: { html: 'Statistiques.html', png: 'Statistiques.png', auth: true, dockCle: 'stats', dockLabel: 'Statistiques' },
  points: { html: null, png: null, auth: true, dockCle: 'points', dockLabel: 'Points' },
  importer: { html: null, png: null, auth: true, dockCle: 'importer', dockLabel: 'Importer' },
};

const ALIASES = {
  'suivi-direct': 'endirect',
  suividirect: 'endirect',
  live: 'endirect',
  'suivi-detail': 'suividetail',
  detail: 'suividetail',
  tourneestypes: 'tournees',
  'tournees-types': 'tournees',
  tourtypes: 'tournees',
  'tournee-type': 'tourneetype',
  tourtype: 'tourneetype',
  settings: 'reglages',
  stats: 'statistiques',
};

export const DEFAULT_MAQUETTE_SCREENS = Object.keys(SCREENS).filter((key) => SCREENS[key].html !== null);

/** Résout php.exe sous Windows/Laragon (même logique que app-server.mjs). */
export function phpExecutable() {
  const exe = process.platform === 'win32' ? 'php.exe' : 'php';
  if (process.env.PRIME_PHP && existsSync(process.env.PRIME_PHP)) return process.env.PRIME_PHP;
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    const candidate = resolve(dir, exe);
    if (existsSync(candidate)) return candidate;
  }
  const laragon = resolve(PROJECT_ROOT, '..', '..', 'bin', 'php');
  if (existsSync(laragon)) {
    const versions = readdirSync(laragon).filter((name) => /^php-\d/.test(name)).sort().reverse();
    for (const version of versions) {
      const candidate = resolve(laragon, version, exe);
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error('PHP introuvable : définir PRIME_PHP avec le chemin de php.exe.');
}

/** Trouve un port TCP libre sur 127.0.0.1. */
export function findFreePort() {
  return new Promise((resolvePromise, rejectPromise) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', rejectPromise);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      srv.close(() => {
        if (!port) rejectPromise(new Error('Impossible d\'obtenir un port libre.'));
        else resolvePromise(port);
      });
    });
  });
}

/** Analyse les arguments CLI : --webkit, --desktop et noms d'écrans. */
export function parseCliArgs(argv, { onlyWithMaquette = false } = {}) {
  let useWebkit = false;
  let desktop = false;
  const rawScreens = [];

  for (const arg of argv) {
    if (arg === '--webkit') {
      useWebkit = true;
    } else if (arg === '--desktop') {
      desktop = true;
    } else if (arg.startsWith('--')) {
      throw new Error(`Option inconnue : ${arg}`);
    } else {
      const norm = arg.replace(/\.html$/i, '').toLowerCase();
      const key = ALIASES[norm] ?? norm;
      if (!SCREENS[key]) {
        throw new Error(`Écran inconnu : « ${arg} ». Valides : ${Object.keys(SCREENS).join(', ')}`);
      }
      if (onlyWithMaquette && SCREENS[key].html === null) {
        throw new Error(`L'écran « ${key} » n'a pas de maquette HTML de référence.`);
      }
      if (!rawScreens.includes(key)) rawScreens.push(key);
    }
  }

  const screens = rawScreens.length > 0 ? rawScreens : [...DEFAULT_MAQUETTE_SCREENS];
  return { useWebkit, desktop, screens };
}

/** Démarre la base `prime_logistics_maquette` + un serveur PHP dédié. */
export async function startMaquetteEnv() {
  const php = phpExecutable();
  const port = await findFreePort();
  const fixtureScript = resolve(HERE, 'maquette-fixture.php');

  const setup = spawnSync(php, [fixtureScript, 'setup', String(port)], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
  });
  if (setup.error) throw setup.error;
  if (setup.status !== 0) {
    throw new Error(`Échec maquette-fixture setup (code ${setup.status}) : ${setup.stderr || setup.stdout}`);
  }

  const lines = (setup.stdout || '').trim().split(/\r?\n/).filter(Boolean);
  let info;
  try {
    info = JSON.parse(lines[lines.length - 1] ?? '{}');
  } catch (error) {
    throw new Error(`Sortie JSON invalide de maquette-fixture.php : ${setup.stdout}`, { cause: error });
  }
  if (!info.ok) {
    throw new Error(info.raison || 'Initialisation de la base de maquette impossible.');
  }

  const baseUrl = `http://127.0.0.1:${port}/`;
  const child = spawn(php, ['-S', `127.0.0.1:${port}`, '-t', resolve(PROJECT_ROOT, 'public')], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, PRIME_LOGISTICS_CONFIG: info.config },
    stdio: 'ignore',
    windowsHide: true,
  });

  let spawnError = null;
  child.on('error', (err) => { spawnError = err; });

  const stop = () => {
    try {
      if (!child.killed && child.exitCode === null) child.kill();
    } catch { /* déjà arrêté */ }
    spawnSync(php, [fixtureScript, 'cleanup', info.config], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  };

  const deadline = Date.now() + 15000;
  let ready = false;
  while (Date.now() < deadline && spawnError === null && child.exitCode === null) {
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1500) });
      if (response.ok) {
        const text = await response.text();
        if (/id="app-loader"|Prime Logistics/.test(text)) {
          ready = true;
          break;
        }
      }
    } catch { /* en attente */ }
    await new Promise((r) => setTimeout(r, 200));
  }

  if (!ready) {
    stop();
    throw new Error(`Serveur de test maquette indisponible sur ${baseUrl}${spawnError ? ` (${spawnError.message})` : ''}`);
  }

  return { baseUrl, port, stop };
}

/** Crée un contexte + page configurés (390×844 ou desktop, dpr=1, reducedMotion, tuiles locales). */
export async function openAppPage(browser, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  installerTuilesLocales(page);
  return { context, page };
}

/** Attend la fin du loader initial de l'application. */
export async function waitBoot(page) {
  await page.waitForFunction(() => {
    const loader = document.getElementById('app-loader');
    const loaderGone = !loader || loader.hidden || getComputedStyle(loader).display === 'none' || getComputedStyle(loader).opacity === '0';
    const hasScreen = Boolean(
      document.querySelector('#login-screen:not([hidden]), #planning-screen:not([hidden]), [data-ecran], #home-screen:not([hidden])'),
    );
    return loaderGone && hasScreen;
  }, { timeout: 15000 });
}

/** Connecte hamdi@prime-logistics.fr sur l'application et attend l'écran bureau. */
export async function loginAsHamdi(page, baseUrl) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await waitBoot(page);

  const emailField = page.locator('#login-email, input[type="email"]').first();
  await emailField.waitFor({ state: 'visible', timeout: 10000 });
  await emailField.fill('hamdi@prime-logistics.fr');

  const passField = page.locator('#login-password, input[type="password"]').first();
  await passField.fill('Demo2026!');

  const submitBtn = page.locator(
    '#login-screen .auth-submit, #login-screen button[type="submit"], [data-ecran="connexion"] button[type="submit"], button.pill.pk',
  ).first();
  await submitBtn.click();

  await page.waitForFunction(() => {
    const login = document.getElementById('login-screen');
    const loginVisible = login && !login.hidden && getComputedStyle(login).display !== 'none';
    const bureauReady = Boolean(
      document.querySelector('#planning-screen:not([hidden]), [data-ecran="planning"], #lg-dock, nav.dock'),
    );
    return !loginVisible && bureauReady;
  }, { timeout: 15000 });

  await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
  await page.waitForTimeout(400);
}

/** Clique sur un élément du Dock (compatible pré- et post-refonte). */
async function clickDockItem(page, dockCle, dockLabel) {
  const byCle = page.locator(`#lg-dock [data-cle="${dockCle}"], nav.dock [data-cle="${dockCle}"]`).first();
  if ((await byCle.count()) > 0) {
    await byCle.click();
    return;
  }
  const byLabel = page.locator('nav.dock .di, #lg-dock button, #lg-dock a').filter({ hasText: dockLabel }).first();
  if ((await byLabel.count()) > 0) {
    await byLabel.click();
    return;
  }
  throw new Error(`Élément du Dock introuvable : ${dockCle} (${dockLabel})`);
}

/** Navigue vers un écran bureau authentifié depuis l'état connecté. */
export async function navigateToScreen(page, screenKey) {
  const def = SCREENS[screenKey];
  if (!def || !def.auth) return;

  await clickDockItem(page, def.dockCle, def.dockLabel);
  await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
  await page.waitForTimeout(450);

  if (screenKey === 'planning' || screenKey === 'affecter') {
    const jourConflit = page.locator('[data-ecran="planning"] .day[data-conflit="1"]').first();
    if ((await jourConflit.count()) > 0) {
      const courant = await jourConflit.getAttribute('aria-current');
      if (courant !== 'date') {
        await jourConflit.click();
        await page.waitForTimeout(250);
      }
    }
  }

  if (screenKey === 'affecter') {
    const affecterBtn = page.locator('[data-ecran="planning"] .planning-row--empty button.pill.pk, [data-ecran="planning"] button:has-text("Affecter")').first();
    if ((await affecterBtn.count()) > 0) {
      await affecterBtn.click();
      await page.locator('[data-ecran="affecter"] [role="radiogroup"]').first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    } else {
      const fallbackRow = page.locator('[data-ecran="planning"] .row').first();
      if ((await fallbackRow.count()) > 0) {
        await fallbackRow.click();
        await page.locator('[data-ecran="affecter"] [role="radiogroup"]').first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
      }
    }
  } else if (screenKey === 'suividetail') {
    const liveCard = page.locator('#endirect-screen .lg-live-card').first();
    await liveCard.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    if ((await liveCard.count()) > 0) {
      await liveCard.click();
    } else {
      const carte = page.locator('#endirect-screen .row, [data-ecran="endirect"] .row, [data-ecran="endirect"] .gc').first();
      if ((await carte.count()) > 0) {
        await carte.click();
      }
    }
  } else if (screenKey === 'tourneetype') {
    const ligne = page.locator(
      '#tourtypes-screen .row, #tourtypes-screen .pl-order, #tourtypes-screen [data-tourtype-id], [data-ecran="tournees"] .row',
    ).first();
    if ((await ligne.count()) > 0) {
      await ligne.click();
    }
  } else if (screenKey === 'utilisateur') {
    const membre = page.locator('#equipe-screen button.row, [data-ecran="equipe"] button.row').first();
    await membre.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    if ((await membre.count()) > 0) {
      await membre.click();
      await page.locator('[data-ecran="utilisateur"] .u-entete').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    }
  }

  await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(500);
}
