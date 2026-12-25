// V1.7.1 — Lots 3 & 4 : Colis (écrans bureau, téléphone, hors ligne, annexe fin de tournée 0 sur 1).
import { controlerActiviteUi } from './support/parcours-activite.mjs';

await controlerActiviteUi({
  activite: 'colis',
  port: 8072,
  ecranBureau: 'colis',
  verifierSpecifique: async ({ page, vue, check }) => {
    const txt = await page.evaluate(() => document.body.innerText);
    if (vue === 'bureau') {
      check('colis bureau : écran Colis affiché', /colis/i.test(txt));
    } else {
      check('colis téléphone : pas de mot périmé / cagette', !/\bpérimés?\b|\bcagettes?\b/i.test(txt));
    }
  },
});
