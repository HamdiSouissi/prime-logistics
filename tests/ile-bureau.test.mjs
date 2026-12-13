// V1.4 — Tests Playwright de l'île de notifications bureau (#ile-bureau-root .ile).
// Exécution : node tests/ile-bureau.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PORT = 8025;
const APP_URL = `http://127.0.0.1:${PORT}/`;

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`);
    return;
  }
  console.log(`OK ${label}`);
}

const OK = (data) => ({ ok: true, data });

function installerRoutesBureau(page) {
  return page.route(/\/api\/\?action=/, async (route) => {
    const url = new URL(route.request().url());
    const action = url.searchParams.get('action') || '';
    const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });
    if (action === 'auth.me') {
      await fulfill({
        utilisateur: { id: 'adm1', nom: 'Admin Test', email: 'a@t.fr', role: 'admin', doitChangerMdp: false },
        entreprise: { id: 'e1', nom: 'Prime Test', reglages: { heureDepartHabituelle: '05:00' } },
        csrf: 'tok',
      });
      return;
    }
    if (action === 'tourtypes.list') return fulfill({ tourtypes: [] });
    if (action === 'tourtypes.stats') return fulfill({ stats: [] });
    if (action === 'places.list') return fulfill({ places: [] });
    if (action === 'live.today') return fulfill({ today: '2026-12-13', tours: [] });
    if (action === 'planning.problemes') return fulfill({ problemes: [], nb: 0 });
    return fulfill({});
  });
}

async function ouvrirAdmin(browser, { width = 1440, height = 900, reducedMotion = 'no-preference' } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    serviceWorkers: 'block',
    reducedMotion,
  });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  installerTuilesLocales(page);
  await installerRoutesBureau(page);
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 20000 });
  await page.waitForTimeout(300);
  return { ctx, page, erreurs };
}

async function main() {
  const server = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', 'public'], {
    cwd: ROOT,
    env: { ...process.env, PRIME_LOGISTICS_CONFIG: join(HERE, 'support', 'config-sans-db.php') },
    stdio: 'ignore',
  });

  try {
    let pret = false;
    for (let i = 0; i < 40 && !pret; i += 1) {
      await new Promise((r) => setTimeout(r, 150));
      try { pret = (await fetch(`${APP_URL}api/?action=ping`, { method: 'POST' })).ok; } catch { pret = false; }
    }
    if (!pret) throw new Error('Serveur de test indisponible');

    const browser = await chromium.launch();
    try {
      // 1. Desktop 1440x900 : notifierBureau centrée, top ≈ 5 px, aucune .lg-notification
      {
        const { ctx, page, erreurs } = await ouvrirAdmin(browser);
        await page.evaluate(async () => {
          const lg = await import('/assets/js/liquid-glass.js');
          lg.notifierBureau('Enregistrement effectué', { duree: 6000 });
        });
        await page.waitForSelector('#ile-bureau-root .ile:not([hidden]):not(.is-ferme)', { timeout: 5000 });
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => {
          const iles = Array.from(document.querySelectorAll('#ile-bureau-root .ile:not([hidden])'));
          const r = iles[0]?.getBoundingClientRect();
          const centre = r ? r.left + r.width / 2 : -1;
          return {
            nbIles: iles.length,
            top: r ? Math.round(r.top) : -1,
            ecartCentre: Math.abs(centre - window.innerWidth / 2),
            nbLgNotif: document.querySelectorAll('.lg-notification').length,
          };
        });
        check('notifierBureau → une seule .ile visible', m.nbIles === 1, String(m.nbIles));
        check('notifierBureau → centrée horizontalement (± 2 px)', m.ecartCentre <= 2, String(m.ecartCentre));
        check('notifierBureau → top ≈ 5 px', m.top >= 3 && m.top <= 8, String(m.top));
        check('notifierBureau → aucune .lg-notification', m.nbLgNotif === 0, String(m.nbLgNotif));

        // 2. 3 messages d'affilée → 1 .ile, pastille +2 puis +1
        await page.evaluate(async () => {
          const ile = await import('/assets/js/ui/ile-bureau.js');
          ile.viderIle();
          const lg = await import('/assets/js/liquid-glass.js');
          lg.notifierBureau('Msg 1', { duree: 2000 });
          lg.notifierBureau('Msg 2', { duree: 2000 });
          lg.notifierBureau('Msg 3', { duree: 2000 });
        });
        await page.waitForSelector('#ile-bureau-root .ile-plus:not([hidden])', { timeout: 5000 });
        const plus1 = await page.locator('#ile-bureau-root .ile-plus').textContent();
        const nbIlesFile = await page.locator('#ile-bureau-root .ile:not([hidden])').count();
        check('3 messages d’affilée → 1 .ile + pastille +2', nbIlesFile === 1 && plus1 === '+2', `iles=${nbIlesFile}, plus=${plus1}`);

        await page.locator('#ile-bureau-root .ile__fermer').click();
        await page.waitForTimeout(350);
        const plus2 = await page.locator('#ile-bureau-root .ile-plus').textContent();
        check('après fermeture du 1er message → pastille +1', plus2 === '+1', String(plus2));

        // 3. ouvrirAlerte simple → .ile--confirmation, focus bouton gris, Échap = cancel
        await page.evaluate(async () => {
          const ile = await import('/assets/js/ui/ile-bureau.js');
          ile.viderIle();
          window.__resAlerte = null;
          const { ouvrirAlerte } = await import('/assets/js/ui/lg-alert.js');
          ouvrirAlerte({
            icone: 'trash',
            titre: 'Confirmer ?',
            message: 'Test alerte',
            boutons: [
              { libelle: 'Annuler', role: 'cancel', onClick: () => { window.__resAlerte = 'cancel'; } },
              { libelle: 'Supprimer', role: 'destructive', onClick: () => { window.__resAlerte = 'delete'; } },
            ],
          });
        });
        await page.waitForSelector('#ile-bureau-root .ile--confirmation', { timeout: 5000 });
        await page.waitForTimeout(200);
        const infoConf = await page.evaluate(() => ({
          hasConf: Boolean(document.querySelector('#ile-bureau-root .ile--confirmation')),
          focusText: document.activeElement?.textContent ?? '',
        }));
        check('ouvrirAlerte simple → .ile--confirmation et focus sur Annuler', infoConf.hasConf && infoConf.focusText === 'Annuler', JSON.stringify(infoConf));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
        const resEsc = await page.evaluate(() => window.__resAlerte);
        check('ouvrirAlerte → Échap déclenche cancel', resEsc === 'cancel', String(resEsc));

        // 4. ouvrirAlerte avec corps → .lg-alert-backdrop
        await page.evaluate(async () => {
          const { ouvrirAlerte } = await import('/assets/js/ui/lg-alert.js');
          const corps = document.createElement('p');
          corps.textContent = 'Corps custom';
          ouvrirAlerte({
            titre: 'Avec corps',
            corps,
            boutons: [{ libelle: 'Fermer', role: 'cancel' }],
          });
        });
        await page.waitForSelector('.lg-alert-backdrop', { timeout: 5000 });
        check('ouvrirAlerte avec corps → .lg-alert-backdrop', (await page.locator('.lg-alert-backdrop').count()) === 1);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);

        // 5. ouvrirAlerte avec 3 boutons → .ile__conf-actions--pile
        await page.evaluate(async () => {
          const { ouvrirAlerte } = await import('/assets/js/ui/lg-alert.js');
          ouvrirAlerte({
            titre: 'Exporter',
            boutons: [
              { libelle: 'Excel', role: 'default' },
              { libelle: 'CSV', role: 'default' },
              { libelle: 'Annuler', role: 'cancel' },
            ],
          });
        });
        await page.waitForSelector('#ile-bureau-root .ile__conf-actions--pile', { timeout: 5000 });
        check('ouvrirAlerte 3 boutons → .ile__conf-actions--pile', (await page.locator('#ile-bureau-root .ile__conf-actions--pile').count()) === 1);
        await page.keyboard.press('Escape');
        await page.waitForFunction(
          () => {
            const ile = document.querySelector('#ile-bureau-root .ile');
            return Boolean(ile?.classList.contains('is-ferme')) && ile.childElementCount === 0;
          },
          null,
          { timeout: 3000 }
        );

        // 6. menuIle → .ile__menu-item par action, Échap = Annuler
        await page.evaluate(async () => {
          const { menuIle } = await import('/assets/js/ui/ile-bureau.js');
          window.__menuClique = false;
          menuIle({
            icone: 'pencil',
            titre: 'Tournée 3',
            sousTitre: 'Sans chauffeur',
            actions: [
              { libelle: 'Affecter', onClick: () => { window.__menuClique = true; } },
              { libelle: 'Retirer', danger: true, onClick: () => {} },
            ],
          });
        });
        await page.waitForSelector('#ile-bureau-root .ile__menu-item', { timeout: 5000 });
        const nbItems = await page.locator('#ile-bureau-root .ile__menu-item').count();
        check('menuIle → une .ile__menu-item par action (2)', nbItems === 2, String(nbItems));
        await page.keyboard.press('Escape');
        await page.waitForFunction(
          () => {
            const ile = document.querySelector('#ile-bureau-root .ile');
            return Boolean(ile?.classList.contains('is-ferme')) && ile.childElementCount === 0;
          },
          null,
          { timeout: 3000 }
        );
        const menuFerme = await page.locator('#ile-bureau-root .ile__menu-item').count();
        check('menuIle → Échap ferme via Annuler', menuFerme === 0, String(menuFerme));

        // 7. confirmDialog() résout true / false
        await page.evaluate(async () => {
          const { confirmDialog } = await import('/assets/js/ui/dialog.js');
          window.__diag1 = confirmDialog({ title: 'Oui ?', message: 'Test', confirmLabel: 'Valider', cancelLabel: 'Non' });
        });
        await page.waitForSelector('#ile-bureau-root .ile--confirmation .ile__btn--bleu', { timeout: 5000 });
        await page.locator('#ile-bureau-root .ile__btn--bleu').click();
        const r1 = await page.evaluate(() => window.__diag1);
        await page.waitForFunction(
          () => {
            const ile = document.querySelector('#ile-bureau-root .ile');
            return Boolean(ile?.classList.contains('is-ferme')) && ile.childElementCount === 0;
          },
          null,
          { timeout: 3000 }
        );

        await page.evaluate(async () => {
          const { confirmDialog } = await import('/assets/js/ui/dialog.js');
          window.__diag2 = confirmDialog({ title: 'Non ?', message: 'Test', confirmLabel: 'Valider', cancelLabel: 'Annuler' });
        });
        await page.waitForSelector('#ile-bureau-root .ile--confirmation .ile__btn:not(.ile__btn--bleu):not(.ile__btn--rouge)', { timeout: 5000 });
        await page.locator('#ile-bureau-root .ile__conf-actions .ile__btn:not(.ile__btn--bleu):not(.ile__btn--rouge)').click();
        const r2 = await page.evaluate(() => window.__diag2);
        const diagResult = { r1, r2 };
        check('confirmDialog() résout true puis false', diagResult.r1 === true && diagResult.r2 === false, JSON.stringify(diagResult));

        // 8. afficherCapsuleActivite() → chargement puis succes() dans la même capsule
        await page.evaluate(async () => {
          const ile = await import('/assets/js/ui/ile-bureau.js');
          ile.viderIle();
          const { afficherCapsuleActivite } = await import('/assets/js/ui/lg-activity.js');
          window.__actCtrl = afficherCapsuleActivite({ titre: 'Calcul…', delaiMs: 20, dureeMinMs: 120 });
        });
        await page.waitForSelector('#ile-bureau-root .ile__icone--chargement', { timeout: 5000 });
        const ileNodeId = await page.evaluate(() => {
          const node = document.querySelector('#ile-bureau-root .ile');
          window.__ileRef = node;
          return Boolean(node);
        });
        await page.evaluate(() => window.__actCtrl.succes('Optimisé'));
        await page.waitForSelector('#ile-bureau-root .ile__icone--succes', { timeout: 5000 });
        const memeCapsule = await page.evaluate(() => document.querySelector('#ile-bureau-root .ile') === window.__ileRef);
        check('afficherCapsuleActivite() → chargement puis succes() dans la même capsule', ileNodeId && memeCapsule);
        check('desktop : aucune erreur JS', erreurs.length === 0, erreurs.join(' | '));
        await ctx.close();
      }

      // 9. Mobile 390 x 844 : aucune .ile, ancien comportement
      {
        const { ctx, page, erreurs } = await ouvrirAdmin(browser, { width: 390, height: 844 });
        await page.evaluate(async () => {
          const lg = await import('/assets/js/liquid-glass.js');
          lg.notifierBureau('Notification mobile', { duree: 5000 });
        });
        await page.waitForSelector('.lg-notification', { timeout: 5000 });
        const nbIleMobile = await page.locator('#ile-bureau-root .ile:not([hidden])').count();
        check('390x844 → aucune .ile, ancien comportement (.lg-notification)', nbIleMobile === 0 && erreurs.length === 0, `iles=${nbIleMobile}`);
        await ctx.close();
      }

      // 10. prefers-reduced-motion: reduce
      {
        const { ctx, page, erreurs } = await ouvrirAdmin(browser, { reducedMotion: 'reduce' });
        await page.evaluate(async () => {
          const lg = await import('/assets/js/liquid-glass.js');
          lg.notifierBureau('Sans animation', { duree: 4000 });
        });
        await page.waitForSelector('#ile-bureau-root .ile:not([hidden])', { timeout: 5000 });
        await page.locator('#ile-bureau-root .ile__fermer').click();
        await page.waitForTimeout(200);
        const fermee = await page.locator('#ile-bureau-root .ile:not([hidden]):not(.is-ferme)').count();
        check('prefers-reduced-motion: reduce → ouvre et ferme sans erreur', fermee === 0 && erreurs.length === 0, `ouvertes=${fermee}, err=${erreurs.length}`);
        await ctx.close();
      }
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }

  console.log(`\n${checks} contrôles, ${failures} échec(s)`);
  process.exit(failures > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
