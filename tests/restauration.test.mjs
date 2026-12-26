// V1.7.1 — Lots 3 & 4 : Restauration / CHR (écrans bureau, Consignes, téléphone, hors ligne).
import { controlerActiviteUi } from './support/parcours-activite.mjs';

await controlerActiviteUi({
  activite: 'chr',
  port: 8073,
  ecranBureau: 'consignes',
  verifierSpecifique: async ({ page, vue, check }) => {
    const txt = await page.evaluate(() => document.body.innerText);
    if (vue === 'bureau') {
      check('chr bureau : écran Consignes accessible', txt.length > 40);
    } else {
      check('chr téléphone : pas de mot périmé / SSCC', !/\bSSCC\b|\bpoint relais\b/i.test(txt));
    }
  },
});
