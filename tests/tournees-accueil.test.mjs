// V1.4 — Accueil selon le rôle (admin → Tournées, préparateur → Préparation, chauffeur → Tournée) + tracés colorés de l'onglet Tournées.
// Exécution : node tests/tournees-accueil.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { couleurTournee } from '../public/assets/js/bureau-format.js';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PORT = 8026;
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

const DEPOT = { label: 'Dépôt Lyon', lat: 45.7300, lng: 4.8350 };
const PLACES = [
  { id: 'p1', nom: 'Magasin A', adresse: '10 rue A, Lyon', lat: 45.7480, lng: 4.8480, type: 'magasin', archive: false },
  { id: 'p2', nom: 'Magasin B', adresse: '20 rue B, Lyon', lat: 45.7580, lng: 4.8320, type: 'magasin', archive: false },
];
const TOURTYPES = [
  { id: 't1', nom: 'Tournée Alpha', places: [PLACES[0]] },
  { id: 't2', nom: 'Tournée Beta', places: [PLACES[1]] },
];

function mockApi(page, user) {
  return page.route(/\/api\/\?action=/, async (route) => {
    const url = new URL(route.request().url());
    const action = url.searchParams.get('action') || '';
    const body = route.request().postDataJSON() ?? {};
    const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });
    if (action === 'auth.me') {
      return fulfill({
        utilisateur: user,
        entreprise: {
          id: 'e1',
          nom: 'Prime Test',
          depot: DEPOT,
          reglages: {
            depotLat: DEPOT.lat,
            depotLng: DEPOT.lng,
            depotLabel: DEPOT.label,
            heureDepartHabituelle: '05:00',
          },
        },
        livraison: { activite: 'produits_frais', protocoles: null, motifs_bl: [], photos_conservation_j: 90 },
        csrf: 'tok',
      });
    }
    if (action === 'tourtypes.list') return fulfill({ tourtypes: TOURTYPES });
    if (action === 'tourtypes.stats') return fulfill({ stats: TOURTYPES.map((t) => ({ id: t.id, nom: t.nom, points_actifs: 1, duree_estimee_s: 3600 })) });
    if (action === 'places.list') return fulfill({ places: PLACES });
    if (action === 'route.legs') {
      const pts = Array.isArray(body.points) ? body.points : [];
      const legs = [];
      for (let i = 0; i < pts.length - 1; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        legs.push({
          geometry: [
            [a.lng, a.lat],
            [(a.lng + b.lng) / 2 + 0.002, (a.lat + b.lat) / 2 + 0.001],
            [b.lng, b.lat],
          ],
        });
      }
      return fulfill({ legs });
    }
    if (action === 'preparation.semaine') return fulfill({ lundi: '2026-12-07', jours: [] });
    if (action === 'tours.today') return fulfill({ today: '2026-12-13', tours: [] });
    if (action === 'planning.mine') return fulfill({ lundi: '2026-12-07', jours: [] });
    if (action === 'produits.catalogue') return fulfill({ produits: [], serveur_le: '2026-12-13T10:00:00' });
    if (action === 'live.today') return fulfill({ today: '2026-12-13', tours: [] });
    if (action === 'planning.problemes') return fulfill({ problemes: [], nb: 0 });
    return fulfill({});
  });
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
      // 1. Admin → onglet Tournées + tracés colorés + bascule Affichage
      {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        installerTuilesLocales(page);
        await mockApi(page, { id: 'adm1', nom: 'Admin', email: 'a@t.fr', role: 'admin', doitChangerMdp: false });
        await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 20000 });
        check('admin connecté → écran Tournées (#tourtypes-screen)', await page.locator('#tourtypes-screen').isVisible());

        const c1 = couleurTournee('Tournée Alpha', ['Tournée Alpha', 'Tournée Beta']);
        const c2 = couleurTournee('Tournée Beta', ['Tournée Alpha', 'Tournée Beta']);
        await page.waitForFunction(
          ([col1, col2]) => {
            const paths = Array.from(document.querySelectorAll('#map svg path[stroke]'));
            const strokes = paths.map((p) => p.getAttribute('stroke'));
            return strokes.includes(col1) && strokes.includes(col2);
          },
          [c1, c2],
          { timeout: 15000 }
        );
        const infoTraces = await page.evaluate(([col1, col2]) => {
          const paths = Array.from(document.querySelectorAll('#map svg path[stroke]'));
          const visibles = paths.filter((p) => p.style.display !== 'none').map((p) => p.getAttribute('stroke'));
          return {
            hasC1: visibles.includes(col1),
            hasC2: visibles.includes(col2),
            nbVisibles: visibles.filter((s) => s === col1 || s === col2).length,
          };
        }, [c1, c2]);
        check('carte Tournées → polyligne colorée par tournée (couleurTournee)', infoTraces.hasC1 && infoTraces.hasC2, JSON.stringify(infoTraces));

        // Décocher « Afficher les tracés des tournées » dans le menu Affichage
        await page.locator('#pl-menubar button', { hasText: 'Affichage' }).click();
        await page.waitForSelector('.pl-menu:not([hidden])', { timeout: 5000 });
        await page.locator('.pl-menu:not([hidden]) .pl-menu__item', { hasText: 'Afficher les tracés des tournées' }).click();
        await page.waitForTimeout(250);
        const tracesMasquees = await page.evaluate(([col1, col2]) => {
          const paths = Array.from(document.querySelectorAll('#map svg path[stroke]'))
            .filter((p) => p.getAttribute('stroke') === col1 || p.getAttribute('stroke') === col2);
          return paths.length > 0 && paths.every((p) => p.style.display === 'none');
        }, [c1, c2]);
        check('décocher « Afficher les tracés des tournées » masque les tracés', tracesMasquees);
        await ctx.close();
      }

      // 2. Préparateur → écran Préparation
      {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        installerTuilesLocales(page);
        await mockApi(page, { id: 'prep1', nom: 'Préparateur', email: 'p@t.fr', role: 'preparateur', doitChangerMdp: false });
        await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#preparation-screen:not([hidden])', { timeout: 20000 });
        check('préparateur connecté → écran Préparation (#preparation-screen)', await page.locator('#preparation-screen').isVisible());
        await ctx.close();
      }

      // 3. Chauffeur → accueil Tournée inchangé (#home-screen)
      {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        installerTuilesLocales(page);
        await mockApi(page, { id: 'ch1', nom: 'Karim', email: 'k@t.fr', role: 'chauffeur', doitChangerMdp: false });
        await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#home-screen:not([hidden])', { timeout: 20000 });
        check('chauffeur connecté → accueil Tournée (#home-screen)', await page.locator('#home-screen').isVisible());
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
