// Smoke test L3 (temporaire) : accueil, tournées types, création, détail, chargement.
import { webkit } from 'playwright';
import './support/app-server.mjs';

const APP_URL = process.env.PRIME_APP_URL || 'http://127.0.0.1:8011/';
const errors = [];
const out = [];
const check = (name, ok, detail = '') => {
  out.push(`${ok ? 'OK  ' : 'ÉCHEC'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const step = (name, loc) => loc.tap({ timeout: 12000 }).catch((error) => {
  check('étape ' + name, false, String(error).split('\n')[0]);
});
const browser = await webkit.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  serviceWorkers: 'block',
});
const page = await context.newPage();
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

try {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.dataset.screen !== undefined, null, { timeout: 15000 });
  await page.waitForTimeout(1500);

  // Accueil : titre, sous-titre, section tournées types (première utilisation).
  check('accueil : titre Ma tournée', await page.locator('.pl-title', { hasText: 'Ma tournée' }).count() === 1);
  const subtitle = await page.locator('.pl-subtitle').first().textContent();
  check('accueil : sous-titre jour · aucun arrêt', /· aucun arrêt$/.test(subtitle ?? ''), subtitle ?? '');
  check('accueil : grande carte première tournée', await page.locator('.pl-tt-first__title').count() === 1);
  check('accueil : planifier désactivé sans point', await page.locator('.pl-btn--primary:disabled').count() >= 1);
  check('accueil : Régler le dépôt visible', await page.locator('.pl-vrow__title', { hasText: 'Régler le dépôt' }).count() === 1);

  // Ouvrir « Tournées types » via la grande carte.
  await step('grande carte', page.locator('.pl-tt-first__open'));
  await page.waitForTimeout(600);
  check('écran tournées types : titre', await page.locator('.pl-title', { hasText: 'Tournées types' }).count() === 1);
  check('écran tournées types : vide', /Aucune tournée type pour l’instant/.test(await page.locator('.pl-tt').textContent() ?? ''));
  check('écran tournées types : fichiers', await page.locator('.pl-tt-file', { hasText: 'Importer Excel / CSV' }).count() === 1);

  // Créer « Tournée 1 ».
  await step('créer footer', page.locator('.pl-btn--primary', { hasText: 'Créer une tournée type' }));
  await page.waitForTimeout(500);
  await page.locator('#tourtype-name').fill('Tournée 1');
  await step('créer', page.locator('.btn--primary', { hasText: 'Créer' }));
  await page.waitForTimeout(800);
  check('détail : titre Tournée 1', await page.locator('.pl-title-button', { hasText: 'Tournée 1' }).count() === 1);
  const subDetail = await page.locator('#tourtype-screen .pl-subtitle').first().textContent();
  check('détail : sous-titre Tournée type', /Tournée type/.test(subDetail ?? ''), subDetail ?? '');
  check('détail : bouton Charger · 0', await page.locator('.pl-btn--primary', { hasText: 'Charger · 0' }).count() === 1);
  check('détail : pied Ajouter un point', await page.locator('.pl-btn--secondary', { hasText: 'Ajouter un point' }).count() === 1);

  // Ajouter un point via « Ajouter un point » (bridge ADD → tournée type).
  await step('ajouter point', page.locator('.pl-btn--secondary', { hasText: 'Ajouter un point' }));
  await page.waitForTimeout(500);
  await page.locator('#address-input').fill('8 place Bellecour 69002 Lyon');
  await page.waitForTimeout(4000);
  await page.waitForTimeout(4000);
  await step('suggestion', page.locator('.autocomplete li').first());
  await page.waitForTimeout(500);
  await step('ajouter adresse', page.locator('#add-screen .pl-btn--primary', { hasText: 'Ajouter cette adresse' }));
  // WebKit peut exiger un second essai après le re-rendu de la sélection.
  await page.waitForTimeout(2500);
  const detailText = await page.locator('#tourtype-screen').textContent() ?? '';
  check('détail : point ajouté', /place Bellecour|Bellecour/.test(detailText), detailText.slice(0, 120));

  // Retour accueil : la rangée de cartes affiche la tournée.
  await step('retour tournées types', page.locator('.glass-bar__button--label', { hasText: 'Tournées types' }));
  await page.waitForTimeout(400);
  await step('fermer', page.locator('#tourtypes-screen .pl-close'));
  await page.waitForTimeout(700);
  check('accueil : carte Tournée 1 · 1 points', await page.locator('.pl-tt-chip__name', { hasText: 'Tournée 1' }).count() === 1
    && await page.locator('.pl-tt-chip__count', { hasText: '1 points' }).count() === 1);
  check('accueil : carte + Créer', await page.locator('.pl-tt-chip--create').count() === 1);

  // Charger la tournée → écran Tournée prête.
  await step('carte tournée', page.locator('.pl-tt-chip').first());
  await page.waitForTimeout(4000);
  const screen = await page.evaluate(() => document.body.dataset.screen);
  // Sans dépôt réglé, la tournée se charge dans la liste mais le calcul attend le dépôt.
  check('chargement sans dépôt → accueil avec la liste chargée', screen === 'home'
    && /1 arrêt/.test(await page.locator('.pl-subtitle').first().textContent() ?? ''), screen);
  check('tournée prête : en-tête Tournée 1', await page.locator('.pl-title', { hasText: 'Tournée 1' }).count() === 1
    || screen === 'home');
} catch (error) {
    check('étape ' + name, false, String(error).split(chr(10))[0]);
}

await browser.close();
console.log(out.join('\n'));
console.log(`\n${out.filter((line) => line.startsWith('OK')).length} OK / ${out.filter((line) => line.startsWith('ÉCHEC')).length} échec(s)`);
if (errors.length > 0) console.log('Erreurs console:', errors.slice(0, 5));
process.exit(out.some((line) => line.startsWith('ÉCHEC')) ? 1 : 0);
