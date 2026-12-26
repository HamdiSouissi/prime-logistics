// V1.7.1 — Lots 3 & 4 : Messagerie palettes (écrans bureau, téléphone, hors ligne, SSCC).
import { controlerActiviteUi } from './support/parcours-activite.mjs';

await controlerActiviteUi({
  activite: 'palettes',
  port: 8075,
  ecranBureau: 'colis',
  verifierSpecifique: async ({ page, vue, check }) => {
    const txt = await page.evaluate(() => document.body.innerText);
    if (vue === 'bureau') {
      check('palettes bureau : écran Palettes accessible', txt.length > 40);
    } else {
      check('palettes téléphone : pas de mot périmé / pharmacien', !/\bpharmacien\b|\bpérimés?\b/i.test(txt));
    }
  },
});
