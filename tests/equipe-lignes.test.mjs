// V1.7 — Équipe : la ligne sous le nom d'un membre se lit en entier, sur téléphone et sur ordinateur.
// Base de TEST et serveur dédiés. Exécution : node tests/equipe-lignes.test.mjs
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

try {
  for (const [format, mobile] of [['Téléphone', true], ['Ordinateur', false]]) {
    const { page, contexte } = await ouvrir(navigateur, donnees.url, donnees.essai.comptes.chef.email, { mobile });
    try {
      await page.evaluate(async () => (await import('/assets/js/equipe-actions.js')).ouvrirEquipe());
      const sous = page.locator('.eq-membre .eq-membre__sous');
      await sous.first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(1500);
      const lignes = await sous.evaluateAll((noeuds) => noeuds.map((n) => ({ texte: n.textContent, coupe: n.scrollWidth > n.clientWidth })));
      check(`${format} : trois membres affichés`, lignes.length === 3, `${lignes.length}`);
      const coupees = lignes.filter((l) => l.coupe).map((l) => l.texte);
      check(`${format} : aucune ligne coupée`, coupees.length === 0, coupees.join(' | '));
      check(`${format} : aucune erreur de script`, page.erreurs.length === 0, page.erreurs.join(' | '));
    } finally { await contexte.close(); }
  }
} catch (e) {
  check('exécution', false, e.message.split('\n')[0]);
} finally {
  await navigateur.close();
  await arreter();
}
console.log(`${checks - failures}/${checks}`);
process.exit(failures ? 1 : 0);
