import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const rootDir = resolve(process.cwd());
const baseCss = readFileSync(resolve(rootDir, 'public/assets/css/base.css'), 'utf8');
const iosViewportJs = readFileSync(resolve(rootDir, 'public/assets/js/ios-viewport.js'), 'utf8');

const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 785 } });
  const page = await context.newPage();

  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
      configurable: true,
    });
    Object.defineProperty(navigator, 'standalone', {
      value: true,
      configurable: true,
    });
    Object.defineProperty(window.screen, 'height', {
      value: 785 + 59,
      configurable: true,
    });
    Object.defineProperty(window.screen, 'width', {
      value: 390,
      configurable: true,
    });
  });

  await page.route('http://ios-test.local/', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html>
<html lang="fr">
<head><meta charset="utf-8"><style>${baseCss}</style></head>
<body><div id="app">Test</div></body>
</html>`,
  }));
  await page.goto('http://ios-test.local/');
  await page.addScriptTag({ type: 'module', content: iosViewportJs });

  const attendreFrames = () => page.evaluate(() => new Promise((resolveRaf) => {
    requestAnimationFrame(() => requestAnimationFrame(resolveRaf));
  }));

  await attendreFrames();

  const lireEtat = () => page.evaluate(() => {
    const html = document.documentElement;
    const sonde = document.getElementById('ios-vp-probe');
    return {
      hasIosGap: html.classList.contains('ios-gap'),
      gapVar: getComputedStyle(html).getPropertyValue('--ios-gap').trim(),
      inlineGapVar: html.style.getPropertyValue('--ios-gap').trim(),
      sondeParentTag: sonde?.parentElement?.tagName ?? null,
      sondeInHtml: sonde?.parentElement === html,
    };
  });

  const initial = await lireEtat();
  assert.equal(initial.sondeInHtml, true, 'La sonde doit être enfant direct de <html>');
  assert.equal(initial.hasIosGap, true, 'La classe ios-gap doit être posée au chargement');
  assert.equal(initial.gapVar, '59px', 'La variable --ios-gap doit valoir 59px');

  for (let i = 1; i <= 3; i += 1) {
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await attendreFrames();
    const etat = await lireEtat();
    assert.equal(etat.hasIosGap, true, `Resize #${i} : ios-gap doit rester posée`);
    assert.equal(etat.gapVar, '59px', `Resize #${i} : --ios-gap doit rester à 59px`);
    assert.equal(etat.inlineGapVar, '59px', `Resize #${i} : --ios-gap inline doit rester à 59px`);
  }

  assert.equal(consoleErrors.length, 0, `Erreurs console inattendues : ${consoleErrors.join('; ')}`);
  console.log('OK ios-viewport.test.mjs (sonde dans <html>, ios-gap et --ios-gap: 59px stables sur 3 resizes)');
} finally {
  await browser.close();
}
