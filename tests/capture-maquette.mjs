// V1.3 Lot A0 — Capture des écrans de l'appli et comparatifs côte à côte
// (maquette à gauche | appli à droite) dans docs/captures/refonte/.
//
// Usage :
//   node tests/capture-maquette.mjs [--webkit] [--desktop] [ecran…]

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, webkit } from 'playwright';
import {
  CAPTURES_DIR,
  MAQUETTES_DIR,
  SCREENS,
  loginAsHamdi,
  navigateToScreen,
  openAppPage,
  parseCliArgs,
  startMaquetteEnv,
  waitBoot,
} from './support/maquette-env.mjs';

/** Génère un comparatif côte à côte (782 × 844) : maquette | filet 2 px | appli. */
async function renderComparison(browser, refPngPath, appPngPath, outPath) {
  const refB64 = readFileSync(refPngPath).toString('base64');
  const appB64 = readFileSync(appPngPath).toString('base64');
  const ctx = await browser.newContext({ viewport: { width: 782, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.setContent(`<!doctype html>
<html><body style="margin:0;padding:0;background:#8E8E93;display:flex;gap:2px;width:782px;height:844px;overflow:hidden">
  <img src="data:image/png;base64,${refB64}" width="390" height="844" style="display:block;flex:0 0 390px;object-fit:contain;background:#ECE8DF">
  <img src="data:image/png;base64,${appB64}" width="390" height="844" style="display:block;flex:0 0 390px;object-fit:contain;background:#ECE8DF">
</body></html>`);
  await page.screenshot({ path: outPath, fullPage: false });
  await ctx.close();
}

async function main() {
  const { useWebkit, desktop, screens } = parseCliArgs(process.argv.slice(2));
  mkdirSync(CAPTURES_DIR, { recursive: true });

  const env = await startMaquetteEnv();
  const engine = useWebkit ? webkit : chromium;
  let browser;

  try {
    browser = await engine.launch();

    // 1. Écran Connexion (contexte sans session).
    if (screens.includes('connexion')) {
      const { context, page } = await openAppPage(browser, { width: 390, height: 844 });
      try {
        await page.goto(env.baseUrl, { waitUntil: 'domcontentloaded' });
        await waitBoot(page);
        await page.waitForTimeout(400);
        const appPath = resolve(CAPTURES_DIR, 'connexion.png');
        await page.screenshot({ path: appPath, fullPage: false });
        const refPath = resolve(MAQUETTES_DIR, 'png', SCREENS.connexion.png);
        if (existsSync(refPath)) {
          await renderComparison(browser, refPath, appPath, resolve(CAPTURES_DIR, 'compare-connexion.png'));
        }
        console.log('OK capture connexion (390×844)');
      } finally {
        await context.close();
      }

      if (desktop) {
        const { context: dCtx, page: dPage } = await openAppPage(browser, { width: 1440, height: 900 });
        try {
          await dPage.goto(env.baseUrl, { waitUntil: 'domcontentloaded' });
          await waitBoot(dPage);
          await dPage.waitForTimeout(400);
          await dPage.screenshot({ path: resolve(CAPTURES_DIR, 'connexion-desktop.png'), fullPage: false });
          console.log('OK capture connexion (1440×900)');
        } finally {
          await dCtx.close();
        }
      }
    }

    // 2. Écrans authentifiés en hamdi@prime-logistics.fr.
    const authScreens = screens.filter((key) => SCREENS[key].auth);
    if (authScreens.length > 0) {
      const { context, page } = await openAppPage(browser, { width: 390, height: 844 });
      try {
        await loginAsHamdi(page, env.baseUrl);
        for (const key of authScreens) {
          await navigateToScreen(page, key);
          const appPath = resolve(CAPTURES_DIR, `${key}.png`);
          await page.screenshot({ path: appPath, fullPage: false });

          const refPng = SCREENS[key].png;
          if (refPng) {
            const refPath = resolve(MAQUETTES_DIR, 'png', refPng);
            if (existsSync(refPath)) {
              await renderComparison(browser, refPath, appPath, resolve(CAPTURES_DIR, `compare-${key}.png`));
            }
          }
          console.log(`OK capture ${key} (390×844)`);
        }
      } finally {
        await context.close();
      }

      if (desktop) {
        const { context: dCtx, page: dPage } = await openAppPage(browser, { width: 1440, height: 900 });
        try {
          await loginAsHamdi(dPage, env.baseUrl);
          for (const key of authScreens) {
            await navigateToScreen(dPage, key);
            await dPage.screenshot({ path: resolve(CAPTURES_DIR, `${key}-desktop.png`), fullPage: false });
            console.log(`OK capture ${key} (1440×900)`);
          }
        } finally {
          await dCtx.close();
        }
      }
    }
  } finally {
    if (browser) await browser.close();
    env.stop();
  }
}

await main().catch((err) => {
  console.error('ERREUR capture-maquette :', err.message || err);
  process.exit(1);
});
