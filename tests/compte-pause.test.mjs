// V1.7 — chauffeur en lecture seule : « Compte en pause », sans erreur ni « Réessayer ».
// Base de TEST et serveur dédiés. Exécution : node tests/compte-pause.test.mjs
import { chromium } from 'playwright';
import { demarrerFixture, ouvrir } from './support/forfaits-serveur.mjs';

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK' : 'ÉCHEC'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
}

const MESSAGE = 'Compte en pause. Contactez votre responsable.';
const { donnees, arreter } = await demarrerFixture();
const navigateur = await chromium.launch();

/** Remplace le statut du forfait dans auth.me : l'application garde un statut qui n'est plus le bon. */
async function statutGarde(page, statut) {
  await page.unroute('**/*action=auth.me*');
  await page.route('**/*action=auth.me*', async (route) => {
    const reponse = await route.fetch();
    const json = await reponse.json();
    json.data.entreprise.forfait.statut = statut;
    await route.fulfill({ response: reponse, json });
  });
}

async function ecran(page, titre) {
  const texte = await page.locator('body').innerText();
  check(`${titre} : message « Compte en pause »`, texte.includes(MESSAGE), texte.slice(0, 200));
  check(`${titre} : ni essai ni forfait`, !/essai terminé|forfait/i.test(texte), texte.slice(0, 200));
  check(`${titre} : aucune erreur rouge`, await page.locator('.notice--error').count() === 0);
  check(`${titre} : pas de « Réessayer »`, await page.getByRole('button', { name: /Réessayer/ }).filter({ visible: true }).count() === 0);
  check(`${titre} : « Préparer » désactivé`, await page.locator('.day-card__pill').first().isDisabled());
  const fond = await page.locator('.day-card__pill').first().evaluate((b) => getComputedStyle(b).backgroundColor);
  check(`${titre} : « Préparer » grisé`, fond === 'rgb(209, 209, 214)', fond);
  check(`${titre} : « Planifier ma tournée » désactivé`, await page.locator('.btn--plan').isDisabled());
}

try {
  const email = donnees.fini.comptes.route.email;
  let o = await ouvrir(navigateur, donnees.url, email, { mobile: true });
  try {
    await o.page.locator('.day-card__pill').first().waitFor({ timeout: 10000 });
    await ecran(o.page, 'Lecture seule connue');
  } finally { await o.contexte.close(); }

  o = await ouvrir(navigateur, donnees.url, email, { mobile: true });
  try {
    const { page } = o;
    await statutGarde(page, 'actif');
    await page.reload();
    const preparer = page.locator('.day-card__pill').first();
    await preparer.waitFor({ timeout: 10000 });
    check('Statut ancien : « Préparer » actif au départ', await preparer.isEnabled());
    await preparer.click();
    await page.waitForTimeout(3000);
    await ecran(page, 'Refus reçu du serveur');

    const enPause = (statut) => page.evaluate(async (s) => {
      const { setState } = await import('/assets/js/state.js');
      const { chauffeurEnPause } = await import('/assets/js/forfait.js');
      setState({ liveTour: s ? { status: s, stops: [] } : null });
      return chauffeurEnPause();
    }, statut);
    // Tournée déjà calculée : le message doit être visible à l'écran, pas seulement présent.
    await page.evaluate(async () => {
      const { setState } = await import('/assets/js/state.js');
      const stops = [1, 2].map((i) => ({ id: `s${i}`, label: `${i} rue Neuve, Lyon`, lat: 45.75 + i / 100, lng: 4.83 }));
      setState({ stops, screen: 'tour', tour: { stops, order: ['s1', 's2'], legs: [], eta: {}, createdAt: new Date().toISOString(), totalDistanceM: 1000, totalDurationS: 600 } });
    });
    await page.waitForTimeout(1500);
    const visible = await page.evaluate((message) => {
      const note = [...document.querySelectorAll('.tour-sheet p')].find((p) => p.textContent === message);
      if (!note) return 'absent';
      const r = note.getBoundingClientRect();
      const dessus = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return dessus === note ? 'visible' : `masqué (${Math.round(r.y)} px)`;
    }, MESSAGE);
    check('Tournée calculée : message visible', visible === 'visible', visible);
    check('Tournée calculée : « Démarrer la tournée » désactivé', await page.getByRole('button', { name: 'Démarrer la tournée' }).isDisabled());
    await page.evaluate(async () => (await import('/assets/js/state.js')).setState({ screen: 'home', tour: null }));

    check('Tournée commencée : jamais en pause', await enPause('in_progress') === false && await enPause('paused') === false);
    await enPause(null);

    await statutGarde(page, 'actif');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(2000);
    check('Forfait redevenu actif : « Préparer » se débloque', await page.locator('.day-card__pill').first().isEnabled());
    check('Forfait redevenu actif : message retiré', !(await page.locator('body').innerText()).includes(MESSAGE));
    check('aucune erreur de script', page.erreurs.length === 0, page.erreurs.join(' | '));
  } finally { await o.contexte.close(); }
} catch (e) {
  check('exécution', false, e.message.split('\n')[0]);
} finally {
  await navigateur.close();
  await arreter();
}
console.log(`${checks - failures}/${checks}`);
process.exit(failures ? 1 : 0);
