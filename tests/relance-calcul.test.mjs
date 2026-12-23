// V1.7 — calcul approximatif (service d'itinéraires en panne) : une seule relance, sans perdre la tournée.
// Base de TEST et serveur dédiés. Exécution : node tests/relance-calcul.test.mjs
import { chromium } from 'playwright';
import { demarrerFixture, ouvrir } from './support/forfaits-serveur.mjs';

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK' : 'ÉCHEC'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
}

const { donnees, arreter } = await demarrerFixture();
const navigateur = await chromium.launch();

/**
 * Ouvre le chauffeur, impose la réponse de chaque calcul (« approx », « osrm », « panne » ou
 * « lent » : approximatif après 2,5 s) puis lance un calcul. La dernière valeur se répète.
 */
async function scenario(titre, reponses, controles) {
  const { page, contexte } = await ouvrir(navigateur, donnees.url, donnees.essai.comptes.route.email, { mobile: true });
  const appels = { n: 0 };
  try {
    await page.route('**/*action=optimize*', async (route) => {
      const voulu = reponses[Math.min(appels.n, reponses.length - 1)];
      appels.n += 1;
      if (voulu === 'panne') {
        await route.fulfill({ status: 500, json: { ok: false, error: { code: 'SERVER', message: 'Panne simulée' } } });
        return;
      }
      const reponse = await route.fetch();
      const json = await reponse.json();
      if (json.data) json.data.matrix_source = voulu === 'osrm' ? 'osrm' : 'approx';
      if (voulu === 'lent') await new Promise((ok) => setTimeout(ok, 2500));
      await route.fulfill({ response: reponse, json });
    });
    await page.evaluate(async () => {
      const { setState } = await import('/assets/js/state.js');
      const { planTour } = await import('/assets/js/screens/home.js');
      const stops = [1, 2, 3].map((i) => ({ id: `s${i}`, label: `${i} rue Neuve, Lyon`, lat: 45.75 + i / 100, lng: 4.83 }));
      setState({ stops, depot: { label: 'Dépôt', lat: 45.727, lng: 4.834 } });
      await planTour();
    });
    await controles(page, appels);
    check(`${titre} : aucune erreur de script`, page.erreurs.length === 0, page.erreurs.join(' | '));
  } finally { await contexte.close(); }
}

const etat = (page) => page.evaluate(async () => {
  const s = (await import('/assets/js/state.js')).getState();
  return { screen: s.screen, tour: Boolean(s.tour), source: s.tour?.matrixSource ?? null, stops: s.stops.length, erreur: s.error?.message ?? null };
});
const AVIS = 'Ordre approximatif';

try {
  await scenario('Panne durable', ['approx'], async (page, appels) => {
    await page.waitForTimeout(6000);
    const s = await etat(page);
    check('Panne durable : un calcul et une seule relance', appels.n === 2, `${appels.n} calculs`);
    check('Panne durable : tournée toujours affichée', s.screen === 'tour' && s.tour, JSON.stringify(s));
    check('Panne durable : aucune erreur', s.erreur === null, s.erreur);
    check('Panne durable : avis « Ordre approximatif » visible', await page.getByText(AVIS).isVisible());
    await page.locator('.notice__action').click();
    await page.waitForTimeout(6000);
    check('« Recalculer » en panne : pas de boucle', appels.n <= 4, `${appels.n} calculs`);
  });

  await scenario('Relance en échec', ['approx', 'panne'], async (page, appels) => {
    await page.waitForTimeout(4000);
    const s = await etat(page);
    check('Relance en échec : tournée conservée', s.screen === 'tour' && s.tour, JSON.stringify(s));
    check('Relance en échec : aucune erreur', s.erreur === null, s.erreur);
    check('Relance en échec : pas de nouvel essai', appels.n === 2, `${appels.n} calculs`);
  });

  await scenario('Service revenu', ['approx', 'osrm'], async (page, appels) => {
    await page.waitForTimeout(4000);
    const s = await etat(page);
    check('Service revenu : résultat de la relance affiché', s.source === 'osrm' && appels.n === 2, `${s.source}, ${appels.n} calculs`);
    check('Service revenu : avis retiré', await page.getByText(AVIS).count() === 0);
  });

  await scenario('Points modifiés pendant la relance', ['approx', 'lent'], async (page) => {
    await page.waitForTimeout(500);
    await page.evaluate(async () => {
      const { setState, getState } = await import('/assets/js/state.js');
      setState({ stops: getState().stops.slice(0, 2), tour: null, screen: 'home' });
    });
    await page.waitForTimeout(4000);
    const s = await etat(page);
    check('Points modifiés : la réponse tardive est ignorée', s.stops === 2 && !s.tour, JSON.stringify(s));
  });
} catch (e) {
  check('exécution', false, e.message.split('\n')[0]);
} finally {
  await navigateur.close();
  await arreter();
}
console.log(`${checks - failures}/${checks}`);
process.exit(failures ? 1 : 0);
