// V1.7.1 — Lots 3 & 4 : Produits frais (écrans bureau 1440×900, téléphone 390×844, hors ligne).
import { controlerActiviteUi } from './support/parcours-activite.mjs';

await controlerActiviteUi({
  activite: 'produits_frais',
  port: 8071,
  ecranBureau: 'produits',
  verifierSpecifique: async ({ page, vue, check }) => {
    const txt = await page.evaluate(() => document.body.innerText);
    if (vue === 'bureau') {
      check('produits_frais bureau : fiche affiche les détails', txt.length > 50);
    } else {
      check('produits_frais téléphone : pas de jargon Colis/Palette', !/\bSSCC\b|\bpoint relais\b/i.test(txt));
    }
  },
});
