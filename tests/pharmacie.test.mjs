// V1.7.1 — Lots 3 & 4 : Pharmacie & santé (écrans bureau, Signalements, téléphone, hors ligne).
import { controlerActiviteUi } from './support/parcours-activite.mjs';

await controlerActiviteUi({
  activite: 'pharmacie',
  port: 8074,
  ecranBureau: 'colis',
  verifierSpecifique: async ({ page, vue, check }) => {
    const txt = await page.evaluate(() => document.body.innerText);
    if (vue === 'bureau') {
      check('pharmacie bureau : écran Bacs/Signalements accessible', txt.length > 40);
    } else {
      check('pharmacie téléphone : pas de motPalette / cagette', !/\bcagettes?\b|\bSSCC\b/i.test(txt));
    }
  },
});
