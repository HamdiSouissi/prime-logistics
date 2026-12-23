// Inscription sur ordinateur : la page suit la hauteur de la fenêtre, le bouton principal est
// visible sans défiler aux 5 étapes, seul le formulaire défile. API simulée.
// Exécution : node tests/inscription-hauteur.test.mjs  (CAPTURES=dossier pour garder les captures)
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { PROJECT_ROOT } from './support/maquette-env.mjs';
import { demarrerServeurLocal } from './support/serveur-local.mjs';

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK' : 'ÉCHEC'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
}

const CAPTURES = resolve(PROJECT_ROOT, process.env.CAPTURES || 'tests/output/inscription-hauteur');
mkdirSync(CAPTURES, { recursive: true });

const REPONSES = {
  'inscription.siren': { trouve: true, nom: 'Transports Exemple', adresse: '12 rue des Entrepôts, 69007 Lyon' },
  'inscription.adresse': { results: Array.from({ length: 5 }, (_, i) => ({ label: `${i + 1} rue de la Gare`, secondary: '69007 Lyon', lat: 45.7, lng: 4.8 })) },
  'inscription.envoyer': { id: 'essai' },
  'inscription.valider': { fin_le: '2027-01-05 14:30:00' },
};

const { url, arreter } = await demarrerServeurLocal();
const navigateur = await chromium.launch();

async function ouvrir(width, height) {
  const contexte = await navigateur.newContext({ viewport: { width, height }, locale: 'fr-FR', timezoneId: 'Europe/Paris', serviceWorkers: 'block', reducedMotion: 'reduce' });
  await contexte.route('**/api/**', (route) => {
    const action = new URL(route.request().url()).searchParams.get('action');
    return route.fulfill({ json: { ok: true, data: REPONSES[action] ?? {} } });
  });
  const page = await contexte.newPage();
  await page.goto(`${url}inscription`);
  await page.evaluate(() => document.fonts.ready);
  return { page, contexte };
}

const mesurer = (page) => page.evaluate(() => {
  const bouton = [...document.querySelectorAll('#suite, #ouvrir')].find((b) => !b.hidden);
  const r = bouton.getBoundingClientRect();
  const forme = document.querySelector('.in-body');
  return {
    page: document.documentElement.scrollHeight, fenetre: innerHeight, haut: r.top, bas: r.bottom,
    defilement: forme.scrollHeight - forme.clientHeight,
  };
});

async function controler(page, nom, { sansDefilement = true } = {}) {
  const m = await mesurer(page);
  check(`${nom} : la page ne dépasse pas la fenêtre`, m.page <= m.fenetre, `${m.page} > ${m.fenetre}`);
  check(`${nom} : bouton principal entièrement visible`, m.haut >= 0 && m.bas <= m.fenetre, `${m.haut} → ${m.bas} / ${m.fenetre}`);
  if (sansDefilement) check(`${nom} : formulaire sans défilement`, m.defilement <= 0, `${m.defilement}px de trop`);
}

const etape = (page, n) => page.locator(`[data-step="${n}"]`).waitFor();

try {
  for (const [width, height] of [[1366, 768], [1366, 625]]) {
    const taille = `${width}x${height}`;
    const { page, contexte } = await ouvrir(width, height);
    const capture = async (n) => {
      await controler(page, `${taille} étape ${n}`);
      // Arrêts et libellés de la carte entièrement dans la fenêtre.
      const coupes = await page.locator('#carte .arret text, #carte .arret circle').evaluateAll((elements) => elements
        .filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && (r.top < 0 || r.bottom > innerHeight); })
        .map((e) => e.textContent || 'cercle'));
      check(`${taille} étape ${n} : carte sans arrêt coupé`, coupes.length === 0, coupes.join(', '));
      // Boutons et liens légaux du bas sur les mêmes bords que les champs.
      const bords = await page.evaluate(() => {
        const boite = (s) => document.querySelector(s).getBoundingClientRect();
        const forme = document.querySelector('.in-body');
        const marge = parseFloat(getComputedStyle(forme).paddingLeft);
        const f = forme.getBoundingClientRect();
        const gauche = f.left + marge;
        const droite = f.right - marge;
        return [boite('.in-foot').left - gauche, boite('.in-foot').right - droite, boite('.in-legal').left - gauche, boite('.in-legal').right - droite];
      });
      check(`${taille} étape ${n} : bas aligné sur les champs`, bords.every((e) => Math.abs(e) < 1), bords.join(', '));
      // Souris à l'écart, pour ne pas photographier un bouton survolé.
      await page.mouse.move(0, 0);
      await page.waitForTimeout(350);
      await page.screenshot({ path: resolve(CAPTURES, `${taille}-etape-${n}.png`) });
    };
    await page.fill('#siren', '123456789');
    await page.locator('#found').waitFor();
    await capture(1);
    await page.click('#suite');
    await etape(page, 2);
    await capture(2);
    await page.click('#suite');
    await etape(page, 3);
    await capture(3);

    await page.click('#suite'); // champs vides : message d'erreur
    await page.locator('#erreur').waitFor();
    await controler(page, `${taille} étape 3 avec erreur`, { sansDefilement: false });
    const erreur = await page.locator('#erreur').boundingBox();
    const forme = await page.locator('.in-body').boundingBox();
    check(`${taille} : message d'erreur visible dans le formulaire`, erreur.y >= forme.y && erreur.y + erreur.height <= forme.y + forme.height + 1);

    await page.fill('#contact', 'Camille Exemple');
    await page.fill('#email', 'camille@exemple.test');
    await page.fill('#mdp', 'MotDePasse-1234');
    await page.check('#cgv');
    await page.click('#suite');
    await etape(page, 4);
    await capture(4);
    await page.fill('#code', '123456');
    await page.click('#suite');
    await etape(page, 5);
    await capture(5);
    await contexte.close();
  }

  // Suggestions d'adresse dans une petite fenêtre : seul le formulaire défile.
  const { page, contexte } = await ouvrir(1366, 625);
  await page.fill('#siren', '123456789');
  await page.locator('#found').waitFor();
  await page.click('#suite');
  await page.uncheck('#meme');
  await page.fill('#depot', 'rue de la Gare');
  await page.locator('#suggestions').waitFor();
  await controler(page, '1366x625 suggestions', { sansDefilement: false });
  check('1366x625 suggestions : le formulaire défile', (await mesurer(page)).defilement > 0);
  await page.locator('.in-body').evaluate((f) => { f.scrollTop = 0; });
  const titre = await page.locator('[data-step="2"] .in-h').boundingBox();
  const forme = await page.locator('.in-body').boundingBox();
  check('1366x625 suggestions : le début du formulaire reste accessible', titre.y >= forme.y);
  await contexte.close();

  // Téléphone : la carte reste cachée et la page défile comme avant.
  const tel = await ouvrir(390, 844);
  check('téléphone : carte cachée', !(await tel.page.locator('.in-map').isVisible()));
  check('téléphone : formulaire sans zone de défilement', await tel.page.locator('.in-body').evaluate((f) => getComputedStyle(f).overflowY === 'visible'));
  await tel.page.screenshot({ path: resolve(CAPTURES, 'telephone.png'), fullPage: true });
  await tel.contexte.close();
} catch (e) {
  check('exécution', false, e.message.split('\n')[0]);
} finally {
  await navigateur.close();
  arreter();
}
console.log(failures === 0 ? 'Tout est bon.' : `${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
