// V1.7.1 — Lots 3 & 4 : Collecte & enlèvement (écrans bureau, Collectes, téléphone, hors ligne, bordereau).
import { controlerActiviteUi } from './support/parcours-activite.mjs';

await controlerActiviteUi({
  activite: 'collecte',
  port: 8076,
  ecranBureau: 'colis',
  verifierSpecifique: async ({ page, donnees, vue, check }) => {
    const txt = await page.evaluate(() => document.body.innerText);
    if (vue === 'bureau') {
      check('collecte bureau : écran Collectes accessible', txt.length > 40);
    } else {
      check('collecte téléphone : pas de mot périmé / pharmacien', !/\bpharmacien\b|\bpérimés?\b/i.test(txt));
      if (donnees.bordereau_id) {
        const res = await page.evaluate(async (id) => {
          const r = await fetch(`api/?action=bordereaux.detail`, {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PrimeLogistics' },
            body: JSON.stringify({ id }),
          });
          return r.status;
        }, donnees.bordereau_id);
        check('collecte téléphone : bordereau.detail accessible (200)', res === 200, `status=${res}`);
      }
    }
  },
});
