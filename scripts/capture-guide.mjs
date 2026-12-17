// Génère les captures d'écran réelles de Prime Logistics V1.4 dans docs/captures/guide/
// à partir de la base de démonstration isolée (`prime_logistics_maquette`).
//
// Usage : node scripts/capture-guide.mjs

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import {
  PROJECT_ROOT,
  loginAsHamdi,
  navigateToScreen,
  phpExecutable,
  startMaquetteEnv,
  waitBoot,
} from '../tests/support/maquette-env.mjs';

const GUIDE_DIR = resolve(PROJECT_ROOT, 'docs', 'captures', 'guide');
const MOBILE_VP = { width: 390, height: 844 };
const DESKTOP_VP = { width: 1280, height: 800 };

async function openGuideContext(browser, viewport) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    geolocation: { latitude: 45.7390, longitude: 4.8700 },
    permissions: ['geolocation'],
  });
  const page = await context.newPage();
  return { context, page };
}

async function stabilizeAndHideNoise(page) {
  await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => {});
  await page.evaluate(() => {
    const install = document.getElementById('install-root');
    if (install) install.style.display = 'none';
  });
  await page.waitForTimeout(600);
}

async function assertNoLoaderAndVisible(page, selector, label) {
  const ok = await page.evaluate((sel) => {
    const loader = document.getElementById('app-loader');
    const loaderVisible = loader && !loader.hidden && getComputedStyle(loader).display !== 'none' && getComputedStyle(loader).opacity !== '0';
    if (loaderVisible) return { ok: false, reason: 'loader visible' };
    const el = document.querySelector(sel);
    if (!el) return { ok: false, reason: `introuvable: ${sel}` };
    if (el.hidden) return { ok: false, reason: `masqué: ${sel}` };
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden') return { ok: false, reason: `caché CSS: ${sel}` };
    return { ok: true };
  }, selector);
  if (!ok.ok) {
    throw new Error(`Écran non prêt pour ${label} (${ok.reason})`);
  }
}

async function snap(page, filename, selector, label) {
  await stabilizeAndHideNoise(page);
  await assertNoLoaderAndVisible(page, selector, label);
  const outPath = resolve(GUIDE_DIR, filename);
  await page.screenshot({ path: outPath, fullPage: false });
  const sizeKb = Math.round((statSync(outPath).size / 1024) * 10) / 10;
  console.log(`  ✓ ${filename} (${sizeKb} Ko) — ${label}`);
  return outPath;
}

async function loginAs(page, baseUrl, email, password, readySelector) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await waitBoot(page);
  await page.locator('#login-email, input[type="email"]').first().fill(email);
  await page.locator('#login-password, input[type="password"]').first().fill(password);
  await page.locator(
    '#login-screen .auth-submit, #login-screen button[type="submit"], [data-ecran="connexion"] button[type="submit"]',
  ).first().click();

  await page.waitForFunction((sel) => {
    const login = document.getElementById('login-screen');
    const loginVisible = login && !login.hidden && getComputedStyle(login).display !== 'none';
    return !loginVisible && Boolean(document.querySelector(sel));
  }, readySelector, { timeout: 15000 });
}

async function clickDock(page, cle) {
  const item = page.locator(`#lg-dock .di[data-cle="${cle}"]`).first();
  await item.waitFor({ state: 'visible', timeout: 8000 });
  await item.click();
  await page.waitForTimeout(500);
}

async function main() {
  if (!existsSync(GUIDE_DIR)) mkdirSync(GUIDE_DIR, { recursive: true });

  console.log('Initialisation du serveur OSRM local et de la base de démonstration…');
  const osrmProc = spawn(
    phpExecutable(),
    ['-S', '127.0.0.1:5059', resolve(PROJECT_ROOT, 'tests', 'support', 'fake-osrm.php')],
    { cwd: PROJECT_ROOT, stdio: 'ignore', windowsHide: true },
  );
  await new Promise((r) => setTimeout(r, 400));

  const env = await startMaquetteEnv();
  const browser = await chromium.launch({ headless: true });

  try {
    console.log(`Serveur prêt sur ${env.baseUrl}`);

    // 1. Connexion (mobile)
    {
      const { context, page } = await openGuideContext(browser, MOBILE_VP);
      try {
        await page.goto(env.baseUrl, { waitUntil: 'domcontentloaded' });
        await waitBoot(page);
        await snap(page, '01-connexion.png', '#login-screen:not([hidden])', 'Écran de connexion');
      } finally {
        await context.close();
      }
    }

    // 2–14. Espace Bureau (desktop 1280×800, Hamdi Admin)
    {
      const { context, page } = await openGuideContext(browser, DESKTOP_VP);
      try {
        await loginAsHamdi(page, env.baseUrl);

        await clickDock(page, 'tournees');
        await page.locator('#tourtypes-screen .row[data-tourtype-id]').first().waitFor({ state: 'visible', timeout: 8000 });
        await snap(page, '02-bureau-tournees.png', '#tourtypes-screen:not([hidden])', 'Bureau : Tournées et tracés');

        await page.locator('#tourtypes-screen .row[data-tourtype-id]').first().click();
        await page.locator('#tourtype-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
        await snap(page, '03-bureau-tournee-detail.png', '#tourtype-screen:not([hidden])', 'Bureau : Détail d’une tournée type');

        await navigateToScreen(page, 'planning');
        await snap(page, '04-bureau-planning.png', '#planning-screen:not([hidden])', 'Bureau : Planning 7 jours');

        await navigateToScreen(page, 'affecter');
        await snap(page, '05-bureau-affecter.png', '#affectation-screen:not([hidden])', 'Bureau : Affectation d’une tournée');

        await navigateToScreen(page, 'endirect');
        await snap(page, '06-bureau-en-direct.png', '#endirect-screen:not([hidden])', 'Bureau : Suivi en direct');

        await navigateToScreen(page, 'suividetail');
        await snap(page, '07-bureau-en-direct-detail.png', '#endirect-screen:not([hidden])', 'Bureau : Détail en direct');

        await clickDock(page, 'points');
        await page.locator('#points-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
        await snap(page, '08-bureau-points.png', '#points-screen:not([hidden])', 'Bureau : Carnet de points');

        await clickDock(page, 'repartition');
        await page.locator('#repartition-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
        await snap(page, '10-bureau-repartition.png', '#repartition-screen:not([hidden])', 'Bureau : Répartition des tournées');

        await clickDock(page, 'historique');
        await page.locator('#historique-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
        await snap(page, '11-bureau-historique.png', '#historique-screen:not([hidden])', 'Bureau : Historique des tournées');

        await clickDock(page, 'equipe');
        await page.locator('#equipe-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
        await snap(page, '12-bureau-equipe.png', '#equipe-screen:not([hidden])', 'Bureau : Gestion de l’équipe');

        await clickDock(page, 'stats');
        await page.locator('#stats-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
        await snap(page, '13-bureau-statistiques.png', '#stats-screen:not([hidden])', 'Bureau : Statistiques');

        await clickDock(page, 'reglages');
        await page.locator('#settings-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
        await snap(page, '14-bureau-reglages.png', '#settings-screen:not([hidden])', 'Bureau : Réglages de l’entreprise');

        // Affecte Tournée 4 à Yanis pour aujourd'hui (pour la capture 16 « Tournée prête »)
        await page.evaluate(async () => {
          const { apiRequest } = await import('./assets/js/api.js');
          const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
          const [ttData, usersData] = await Promise.all([
            apiRequest('tourtypes.list', {}),
            apiRequest('users.list', {}),
          ]);
          const tourtype = (ttData?.tourtypes ?? []).find((t) => t.nom === 'Tournée 4') ?? ttData?.tourtypes?.[0];
          const yanis = (usersData?.users ?? []).find((u) => u.email === 'yanis@prime-logistics.fr');
          if (!tourtype || !yanis) throw new Error('Tournée 4 ou Yanis introuvable');
          await apiRequest('planning.assign', {
            affectation_id: null,
            date: todayIso,
            tourtype_id: tourtype.id,
            chauffeur_id: yanis.id,
            depart_prevu: '05:30',
            confirmer_conflit: true,
          });
        });
      } finally {
        await context.close();
      }
    }

    // 15, 16, 17, 19, 20. Chauffeur (Yanis : Accueil -> Préparation -> Tournée prête -> En cours -> Historique -> Réglages)
    const yanisCtx = await openGuideContext(browser, MOBILE_VP);
    const yanisPage = yanisCtx.page;
    try {
      await loginAs(yanisPage, env.baseUrl, 'yanis@prime-logistics.fr', 'Demo2026!', '#home-screen:not([hidden])');
      await yanisPage.locator('#home-screen .day-card').first().waitFor({ state: 'visible', timeout: 10000 });
      await snap(yanisPage, '15-chauffeur-accueil.png', '#home-screen:not([hidden])', 'Chauffeur : Accueil Aujourd’hui');

      const prepareBtn = yanisPage.locator('#home-screen .day-card__pill', { hasText: 'Préparer' }).first();
      await prepareBtn.click();

      await yanisPage.locator('#tour-screen .ch-tour-card').first().waitFor({ state: 'visible', timeout: 20000 });
      await yanisPage.locator('#tour-screen .pl-footer button.pl-btn--primary').first().waitFor({ state: 'visible', timeout: 8000 });
      await snap(yanisPage, '16-chauffeur-tournee-prete.png', '#tour-screen:not([hidden])', 'Chauffeur : Tournée optimisée prête');

      await yanisPage.locator('#tour-screen .pl-footer button.pl-btn--primary').first().click();
      await yanisPage.locator('#live-screen:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
      await snap(yanisPage, '17-chauffeur-en-cours.png', '#live-screen:not([hidden])', 'Chauffeur : Tournée en cours');

      // Historique chauffeur via le dock chauffeur
      await yanisPage.locator('.ch-di[data-cle="historique"]').first().click();
      await yanisPage.locator('#historiquechauffeur-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
      await snap(yanisPage, '19-chauffeur-historique.png', '#historiquechauffeur-screen:not([hidden])', 'Chauffeur : Historique');

      // Réglages chauffeur via le dock chauffeur
      await yanisPage.locator('.ch-di[data-cle="reglages"]').first().click();
      await yanisPage.locator('#settings-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
      await snap(yanisPage, '20-chauffeur-reglages.png', '#settings-screen:not([hidden])', 'Chauffeur : Réglages');

      // 09 & 18. Activer l'activité Produits frais en bureau → Produits (09) puis Feuille de livraison chauffeur (18)
      {
        const { context: adminCtx, page: adminPage } = await openGuideContext(browser, DESKTOP_VP);
        try {
          await loginAsHamdi(adminPage, env.baseUrl);
          await clickDock(adminPage, 'reglages');
          await adminPage.locator('#settings-screen button', { hasText: 'Type d’activité' }).first().click();
          await adminPage.locator('#activite-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
          await adminPage.locator('#activite-screen button', { hasText: 'Produits frais en magasin' }).first().click();
          await adminPage.locator('#lg-dock .di[data-cle="produits"]').waitFor({ state: 'visible', timeout: 8000 });

          await clickDock(adminPage, 'produits');
          await adminPage.locator('#produits-screen:not([hidden])').waitFor({ state: 'visible', timeout: 8000 });
          await snap(adminPage, '09-bureau-produits.png', '#produits-screen:not([hidden])', 'Bureau : Catalogue produits');
        } finally {
          await adminCtx.close();
        }
      }

      // Rechargement côté Yanis pour récupérer la config Produits frais, puis Tournée en cours -> Arrivé -> Feuille de livraison
      await yanisPage.reload({ waitUntil: 'domcontentloaded' });
      await yanisPage.locator('#home-screen:not([hidden]), #live-screen:not([hidden])').first().waitFor({ state: 'visible', timeout: 15000 });
      const liveVisible = await yanisPage.locator('#live-screen:not([hidden])').count();
      if (liveVisible === 0) {
        await yanisPage.locator('.ch-di[data-cle="tournee"]').first().click();
        await yanisPage.locator('#live-screen:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
      }

      const arriveBtn = yanisPage.locator('#live-screen .pl-actions button', { hasText: 'Arrivé' }).first();
      await arriveBtn.waitFor({ state: 'visible', timeout: 8000 });
      await arriveBtn.click();

      const sheetSel = '.lv-sheet';
      await yanisPage.locator(sheetSel).first().waitFor({ state: 'visible', timeout: 10000 });
      await snap(yanisPage, '18-chauffeur-livraison.png', sheetSel, 'Chauffeur : Feuille de livraison et preuves');
    } finally {
      await yanisCtx.context.close();
    }

    console.log('\nToutes les captures ont été générées dans docs/captures/guide/.');
  } finally {
    await browser.close();
    env.stop();
    try {
      if (!osrmProc.killed && osrmProc.exitCode === null) osrmProc.kill();
    } catch { /* déjà arrêté */ }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
