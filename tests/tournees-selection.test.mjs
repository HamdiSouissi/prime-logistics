// V1.4 — Sélection et suppression multiple des tournées types (onglet Tournées).
// Exécution : node tests/tournees-selection.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PORT = 8027;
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
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      installerTuilesLocales(page);

      let tourtypes = [
        { id: 't1', nom: 'Tournée Nord', places: [{ id: 'p1', nom: 'Magasin Nord', adresse: '1 rue Nord, Lyon', lat: 45.76, lng: 4.84, type: 'magasin' }] },
        { id: 't2', nom: 'Tournée Sud', places: [{ id: 'p2', nom: 'Magasin Sud', adresse: '2 rue Sud, Lyon', lat: 45.74, lng: 4.83, type: 'magasin' }] },
        { id: 't3', nom: 'Tournée Est', places: [{ id: 'p3', nom: 'Magasin Est', adresse: '3 rue Est, Lyon', lat: 45.75, lng: 4.88, type: 'magasin' }] },
      ];
      const deletes = [];

      await page.route(/\/api\/\?action=/, async (route) => {
        const url = new URL(route.request().url());
        const action = url.searchParams.get('action') || '';
        const body = route.request().postDataJSON() ?? {};
        const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });
        if (action === 'auth.me') {
          return fulfill({
            utilisateur: { id: 'adm1', nom: 'Admin', email: 'a@t.fr', role: 'admin', doitChangerMdp: false },
            entreprise: { id: 'e1', nom: 'Prime Test', depot: { label: 'Dépôt', lat: 45.75, lng: 4.85 }, reglages: { heureDepartHabituelle: '05:00' } },
            csrf: 'tok',
          });
        }
        if (action === 'tourtypes.list') return fulfill({ tourtypes });
        if (action === 'tourtypes.stats') return fulfill({ stats: tourtypes.map((t) => ({ id: t.id, nom: t.nom, points_actifs: 1, duree_estimee_s: 3600 })) });
        if (action === 'places.list') return fulfill({ places: tourtypes.flatMap((t) => t.places) });
        if (action === 'tourtypes.delete') {
          deletes.push(body.id);
          if (body.id === 't1') {
            return route.fulfill({
              status: 409,
              contentType: 'application/json',
              body: JSON.stringify({ ok: false, error: { code: 'TOURTYPE_PLANNED', message: 'Prévue au planning.' } }),
            });
          }
          tourtypes = tourtypes.filter((t) => t.id !== body.id);
          return fulfill({ deleted: body.id });
        }
        if (action === 'live.today') return fulfill({ today: '2026-12-13', tours: [] });
        if (action === 'planning.problemes') return fulfill({ problemes: [], nb: 0 });
        return fulfill({});
      });

      await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#tourtypes-screen:not([hidden]) .row[data-tourtype-id="t1"]', { timeout: 20000 });
      await page.waitForTimeout(250);

      // 1. Cliquer sur « Sélectionner »
      await page.locator('#tourtypes-screen .hi-export', { hasText: 'Sélectionner' }).click();
      await page.waitForSelector('#tourtypes-screen .hi-barre-selection', { timeout: 5000 });
      const nbRonds = await page.locator('#tourtypes-screen .hi-sel-rond').count();
      const compte0 = await page.locator('#tourtypes-screen .hi-barre-selection__compte').textContent();
      const supprDesact0 = await page.locator('#tourtypes-screen .hi-barre-selection__supprimer').isDisabled();
      check('Sélectionner → ronds affichés, compteur « Aucune tournée sélectionnée », Supprimer désactivé',
        nbRonds === 3 && compte0 === 'Aucune tournée sélectionnée' && supprDesact0,
        `ronds=${nbRonds}, compte=${compte0}, disabled=${supprDesact0}`);

      // 2. Recherche « Sud » + « Tout sélectionner » → coche uniquement les lignes visibles
      await page.locator('#lg-tourtypes-search').fill('Sud');
      await page.waitForTimeout(150);
      await page.locator('#tourtypes-screen .hi-tout').click();
      const compte1 = await page.locator('#tourtypes-screen .hi-barre-selection__compte').textContent();
      const libTout = await page.locator('#tourtypes-screen .hi-tout').textContent();
      check('recherche + Tout sélectionner → coche uniquement les lignes visibles (1)',
        compte1 === '1 tournée sélectionnée' && libTout === 'Tout désélectionner',
        `compte=${compte1}, btn=${libTout}`);

      // 3. Vider la recherche → la tournée cochée reste cochée ; Échap sort du mode
      await page.locator('#lg-tourtypes-search').fill('');
      await page.waitForTimeout(150);
      const cocheeApresReset = await page.locator('#tourtypes-screen .row[data-tourtype-id="t2"].is-cochee').count();
      check('recherche vidée → la tournée cochée reste cochée', cocheeApresReset === 1);

      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('#tourtypes-screen .hi-barre-selection'), null, { timeout: 5000 });
      check('Échap sort du mode sélection', (await page.locator('#tourtypes-screen .hi-sel-rond').count()) === 0);

      // 4. Suppression de 2 tournées dont une TOURTYPE_PLANNED (t1) et une supprimable (t2)
      await page.locator('#tourtypes-screen .hi-export', { hasText: 'Sélectionner' }).click();
      await page.waitForSelector('#tourtypes-screen .hi-barre-selection', { timeout: 5000 });
      await page.locator('#tourtypes-screen .row[data-tourtype-id="t1"]').click();
      await page.locator('#tourtypes-screen .row[data-tourtype-id="t2"]').click();
      const compte2 = await page.locator('#tourtypes-screen .hi-barre-selection__compte').textContent();
      check('2 tournées cochées → compteur « 2 tournées sélectionnées »', compte2 === '2 tournées sélectionnées', String(compte2));

      await page.locator('#tourtypes-screen .hi-barre-selection__supprimer').click();
      await page.waitForSelector('#ile-bureau-root .ile--confirmation', { timeout: 5000 });
      const titreConf = await page.locator('#ile-bureau-root .ile__conf-titre').textContent();
      check('confirmation dans l’île : « Supprimer 2 tournées ? »', titreConf === 'Supprimer 2 tournées ?', String(titreConf));

      await page.locator('#ile-bureau-root .ile__btn--rouge').click();
      await page.waitForFunction(() => document.querySelectorAll('#tourtypes-screen .row[data-tourtype-id]').length === 2, null, { timeout: 10000 });
      await page.waitForSelector('#ile-bureau-root .ile:not(.ile--confirmation) .ile__titre', { timeout: 5000 });
      const ileTitre = await page.locator('#ile-bureau-root .ile__titre').textContent();
      const ileDetail = await page.locator('#ile-bureau-root .ile__detail').textContent();
      const t1ToujoursCochee = await page.locator('#tourtypes-screen .row[data-tourtype-id="t1"].is-cochee').count();
      const t2Supprimee = await page.locator('#tourtypes-screen .row[data-tourtype-id="t2"]').count();
      check('suppression partielle → t2 supprimée, t1 reste cochée, message « 1 tournée supprimée » + « Prévue au planning : Tournée Nord »',
        deletes.length === 2
        && t2Supprimee === 0
        && t1ToujoursCochee === 1
        && ileTitre === '1 tournée supprimée'
        && Boolean(ileDetail?.includes('Prévue au planning : Tournée Nord')),
        `titre=${ileTitre}, detail=${ileDetail}, t1Cochee=${t1ToujoursCochee}, t2=${t2Supprimee}`);

      await ctx.close();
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
