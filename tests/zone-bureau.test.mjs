// V1.6 — Tests Playwright du Lot 1 (zone-bureau.js, fenêtre « Tournée libre » + panneau « Ajouter des points »).
// Vérifie 5 tailles d'écran ordinateur (avec et sans grande taille mémorisée dans localStorage) + mobile 390×844.
// Exécution : PRIME_APP_URL=http://127.0.0.1:8011/ node tests/zone-bureau.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PORT = 8029;
const APP_URL = process.env.PRIME_APP_URL || `http://127.0.0.1:${PORT}/`;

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
const PLACES = Array.from({ length: 24 }, (_, i) => ({
  id: `p-${i + 1}`,
  nom: `${i % 2 === 0 ? 'Magasin' : 'Boutique'} Lyon ${i + 1}`,
  numero: String(100 + i),
  adresse: `${i + 1} Rue de la République, 69007 Lyon`,
  lat: 45.75 + i * 0.002,
  lng: 4.84 + i * 0.002,
  type: i % 2 === 0 ? 'magasin' : 'boutique',
  enseigne: i % 2 === 0 ? 'carrefour' : 'autre',
  archive: false,
}));

function installerRoutes(page) {
  return page.route(/\/api\/\?action=/, async (route) => {
    const url = new URL(route.request().url());
    const action = url.searchParams.get('action') || '';
    const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });
    if (action === 'auth.me') {
      return fulfill({
        utilisateur: { id: 'adm1', nom: 'Admin Test', email: 'a@t.fr', role: 'admin', doitChangerMdp: false },
        entreprise: { id: 'e1', nom: 'Prime Test', reglages: { heureDepartHabituelle: '05:00' } },
        csrf: 'tok',
      });
    }
    if (action === 'tourtypes.list') return fulfill({ tourtypes: [] });
    if (action === 'tourtypes.stats') return fulfill({ stats: [] });
    if (action === 'places.list') return fulfill({ places: PLACES });
    if (action === 'users.list') return fulfill({ users: [{ id: 'c1', nom: 'Karim Test', role: 'chauffeur', actif: true }] });
    if (action === 'live.today') return fulfill({ today: '2026-12-22', tours: [] });
    if (action === 'planning.problemes') return fulfill({ problemes: [], nb: 0 });
    return fulfill({});
  });
}

let serveur = null;
if (!process.env.PRIME_APP_URL) {
  const config = join(ROOT, 'tests', 'support', 'config-sans-db.php');
  serveur = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', 'public'], {
    cwd: ROOT,
    env: { ...process.env, PRIME_LOGISTICS_CONFIG: config },
    stdio: 'ignore',
    windowsHide: true,
  });
  await new Promise((r) => setTimeout(r, 1200));
}

const browser = await chromium.launch();
try {
  const TAILLES = [
    [1366, 625, false],
    [1366, 625, true],
    [1366, 768, false],
    [1440, 780, false],
    [1536, 730, false],
    [1920, 950, false],
  ];

  for (const [width, height, avecGeoEnorme] of TAILLES) {
    const tag = `${width}x${height}${avecGeoEnorme ? ' (localStorage h=1000)' : ''}`;
    const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    await installerRoutes(page);
    if (avecGeoEnorme) {
      await page.addInitScript(() => {
        localStorage.setItem('pl.bureau.fenetre.v1', JSON.stringify({ x: 16, y: 44, w: 392, h: 1000 }));
      });
    }
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 20000 });
    await page.waitForTimeout(300);

    // Ouvre « Nouvelle tournée libre » puis « Ajouter des points »
    await page.evaluate(async () => {
      const m = await import('/assets/js/screens/tournee-libre.js');
      m.ouvrirTourneeLibre?.();
    });
    await page.waitForTimeout(350);

    const btnOuvrirPts = page.locator('#tourneelibre-screen button:has-text("Ajouter des points"), #tourneelibre-screen .tl-add-btn').first();
    if (await btnOuvrirPts.count()) {
      await btnOuvrirPts.click();
      await page.waitForTimeout(400);
    }

    const mesure = await page.evaluate(() => {
      const dock = document.getElementById('lg-dock');
      const dockTop = dock ? dock.getBoundingClientRect().top : window.innerHeight;
      const win = document.querySelector('#tourneelibre-screen:not([hidden])');
      const winRect = win ? win.getBoundingClientRect() : null;
      const panel = document.querySelector('.tl-pts-win');
      const panelRect = panel ? panel.getBoundingClientRect() : null;
      const btnAjouter = panel ? panel.querySelector('.tl-pts-valider') : null;
      const btnAffecter = win ? win.querySelector('.tl-foot .pill.pk, .pill.pk') : null;
      const liste = panel ? panel.querySelector('.tl-pts-list') : null;
      const recherche = panel ? panel.querySelector('.tl-pts-search') : null;
      let listeDefileSeule = true;
      if (liste && recherche) {
        const yAvant = recherche.getBoundingClientRect().top;
        liste.scrollTop = 200;
        const yApres = recherche.getBoundingClientRect().top;
        listeDefileSeule = Math.abs(yApres - yAvant) < 2;
      }
      const btnAjouterRect = btnAjouter ? btnAjouter.getBoundingClientRect().toJSON() : null;
      const btnAffecterRect = btnAffecter ? btnAffecter.getBoundingClientRect().toJSON() : null;
      return {
        dockTop: Math.round(dockTop),
        winBottom: winRect ? Math.round(winRect.bottom) : null,
        panelBottom: panelRect ? Math.round(panelRect.bottom) : null,
        btnAjouterBottom: btnAjouterRect ? Math.round(btnAjouterRect.bottom) : null,
        btnAffecterBottom: btnAffecterRect ? Math.round(btnAffecterRect.bottom) : null,
        listeDefileSeule,
      };
    });

    const winOk = mesure.winBottom !== null && mesure.winBottom <= mesure.dockTop;
    check(`${tag} — fenêtre Tournée libre au-dessus du Dock`, winOk, JSON.stringify(mesure));
    check(`${tag} — panneau Ajouter des points ouvert et au-dessus du Dock`, mesure.panelBottom !== null && mesure.panelBottom <= mesure.dockTop, JSON.stringify(mesure));
    check(`${tag} — bouton Ajouter visible au-dessus du Dock`, mesure.btnAjouterBottom !== null && mesure.btnAjouterBottom <= mesure.dockTop, JSON.stringify(mesure));
    check(`${tag} — seule la liste des points défile (recherche fixe)`, mesure.listeDefileSeule);
    await ctx.close();
  }

  // Vérification mobile 390x844
  const ctxMob = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const pageMob = await ctxMob.newPage();
  const errsMob = [];
  pageMob.on('pageerror', (e) => errsMob.push(e.message));
  installerTuilesLocales(pageMob);
  await installerRoutes(pageMob);
  await pageMob.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await pageMob.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 20000 });
  check('mobile 390x844 — chargement sans erreur JS', errsMob.length === 0, errsMob.join('; '));
  await ctxMob.close();
} finally {
  await browser.close();
  if (serveur) serveur.kill();
}

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
