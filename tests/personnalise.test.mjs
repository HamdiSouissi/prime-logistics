// V1.7.1 — Lots 3 & 4 : Personnalisé (éditeur déroulé bureau, téléphone 390×844 et 360 px, hors ligne).
import { controlerActiviteUi } from './support/parcours-activite.mjs';

await controlerActiviteUi({
  activite: 'personnalise',
  port: 8077,
  ecranBureau: 'deroule',
  verifierSpecifique: async ({ page, vue, check }) => {
    const txt = await page.evaluate(() => document.body.innerText);
    if (vue === 'bureau') {
      check('personnalise bureau : éditeur déroulé ouvert', /déroulé|étape/i.test(txt));
    } else {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.waitForTimeout(300);
      const deborde360 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      check('personnalise téléphone 360 px : aucun débordement horizontal', !deborde360);
      await page.setViewportSize({ width: 390, height: 844 });
    }
  },
});
