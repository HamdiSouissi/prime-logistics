// V1.4 — En direct : une tournée terminée n'a plus de carte ; Livrées compte ses livraisons ; message si toutes terminées.
// Exécution : node tests/en-direct-terminees.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PORT = 8028;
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
      // Cas 1 : 1 en_cours (3 livrés) + 1 terminee (5 livrés) → seule en_cours a une carte, Livrées = 8
      {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        installerTuilesLocales(page);
        await page.route(/\/api\/\?action=/, async (route) => {
          const url = new URL(route.request().url());
          const action = url.searchParams.get('action') || '';
          const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });
          if (action === 'auth.me') {
            return fulfill({
              utilisateur: { id: 'adm1', nom: 'Admin', email: 'a@t.fr', role: 'admin', doitChangerMdp: false },
              entreprise: { id: 'e1', nom: 'Prime Test', depot: { label: 'Dépôt', lat: 45.75, lng: 4.85 }, reglages: { heureDepartHabituelle: '05:00' } },
              csrf: 'tok',
            });
          }
          if (action === 'live.today') {
            return fulfill({
              today: '2026-12-13',
              tours: [
                {
                  id: 't-encours',
                  statut: 'en_cours',
                  en_pause: false,
                  ecart_min: 0,
                  chauffeur: { nom: 'Karim Benali' },
                  tournee_type: { nom: 'Tournée A' },
                  compteurs: { total: 6, livres: 3, echecs: 0, sautes: 0 },
                  arrets: [],
                },
                {
                  id: 't-term',
                  statut: 'terminee',
                  fin_reelle: '2026-12-13 09:30:00',
                  chauffeur: { nom: 'Sofia Rossi' },
                  tournee_type: { nom: 'Tournée B' },
                  compteurs: { total: 5, livres: 5, echecs: 0, sautes: 0 },
                  arrets: [],
                },
              ],
            });
          }
          if (action === 'tourtypes.list') return fulfill({ tourtypes: [] });
          if (action === 'tourtypes.stats') return fulfill({ stats: [] });
          if (action === 'places.list') return fulfill({ places: [] });
          if (action === 'planning.problemes') return fulfill({ problemes: [], nb: 0 });
          return fulfill({});
        });

        await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 20000 });
        await page.locator('#lg-dock .di[data-cle="endirect"]').click();
        await page.waitForSelector('#endirect-screen:not([hidden]) .sd-card', { timeout: 10000 });

        const info = await page.evaluate(() => {
          const cartes = Array.from(document.querySelectorAll('#endirect-screen .sd-card')).map((c) => c.textContent ?? '');
          const livrees = document.querySelector('#endirect-screen .sd-kpi__val.is-ok')?.textContent ?? '';
          return { cartes, livrees };
        });
        check('tournée terminée sans carte dans la liste', info.cartes.length === 1 && !info.cartes[0].includes('Tournée B'), JSON.stringify(info.cartes));
        check('« Livrées » compte aussi les livraisons de la tournée terminée (3 + 5 = 8)', info.livrees === '8', String(info.livrees));
        await ctx.close();
      }

      // Cas 2 : toutes les tournées sont terminées → message « Toutes les tournées du jour sont terminées. »
      {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        installerTuilesLocales(page);
        await page.route(/\/api\/\?action=/, async (route) => {
          const url = new URL(route.request().url());
          const action = url.searchParams.get('action') || '';
          const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });
          if (action === 'auth.me') {
            return fulfill({
              utilisateur: { id: 'adm1', nom: 'Admin', email: 'a@t.fr', role: 'admin', doitChangerMdp: false },
              entreprise: { id: 'e1', nom: 'Prime Test', depot: { label: 'Dépôt', lat: 45.75, lng: 4.85 }, reglages: { heureDepartHabituelle: '05:00' } },
              csrf: 'tok',
            });
          }
          if (action === 'live.today') {
            return fulfill({
              today: '2026-12-13',
              tours: [
                {
                  id: 't-term',
                  statut: 'terminee',
                  fin_reelle: '2026-12-13 09:30:00',
                  chauffeur: { nom: 'Sofia Rossi' },
                  tournee_type: { nom: 'Tournée B' },
                  compteurs: { total: 5, livres: 5, echecs: 0, sautes: 0 },
                  arrets: [],
                },
              ],
            });
          }
          if (action === 'tourtypes.list') return fulfill({ tourtypes: [] });
          if (action === 'tourtypes.stats') return fulfill({ stats: [] });
          if (action === 'places.list') return fulfill({ places: [] });
          if (action === 'planning.problemes') return fulfill({ problemes: [], nb: 0 });
          return fulfill({});
        });

        await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 20000 });
        await page.locator('#lg-dock .di[data-cle="endirect"]').click();
        await page.waitForSelector('#endirect-screen:not([hidden]) .sd-empty', { timeout: 10000 });

        const msg = await page.locator('#endirect-screen .sd-empty').textContent();
        const nbCartes = await page.locator('#endirect-screen .sd-card').count();
        check('toutes terminées → aucune carte + « Toutes les tournées du jour sont terminées. »',
          nbCartes === 0 && msg === 'Toutes les tournées du jour sont terminées.',
          `cartes=${nbCartes}, msg=${msg}`);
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
