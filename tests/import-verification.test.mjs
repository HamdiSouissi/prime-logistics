// V1.6.1 — Import : carnet sans correspondance approximative, 53 lignes avec un 429,
// fenêtre « Vérifier l'adresse » et « Ajouter quand même ». Géocodage et API simulés.
// Exécution : node tests/import-verification.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const OUT = join(HERE, 'output');
const PORT = 8057;
const APP_URL = `http://127.0.0.1:${PORT}/`;
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (label, ok, detail = '') => {
  console.log(ok ? `OK   ${label}` : `ECHEC ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const LIGNES = Array.from({ length: 53 }, (_, i) => ({
  tour: null, name: `Magasin ${i}`, numero: null, address: `${i + 1} Rue de Crimée 75019 Paris`, type: 'magasin', enseigne: 'autre',
  window_start: null, window_end: null, telephone: '', email: '', informations: '', lat: null, lng: null,
}));
const CARNET = ['Franprix · Confluence', '17 Rue de Monttessuy, 75007 Paris', 'Boulangerie du Parc'].map((label, i) => ({
  id: `c${i}`, nom: label, label, secondary: 'rue Paris', adresse: label, lat: 48.85 + i / 100, lng: 2.3, archive: false,
}));
const option = (adresse, precision, exact) => ({ adresse, ville: '75019 Paris', lat: 48.892, lng: 2.37, precision, exact });

/** Réponse simulée : l'adresse décide du cas. */
function localiser({ cle, adresse }, approfondie) {
  const base = { cle, options: [], position: null, precision: null, raison: null };
  if (adresse === '1 Rue de Crimée 75019 Paris' || adresse.startsWith('rue')) {
    return { ...base, statut: 'douteuse', raison: 'numéro introuvable', options: [option('Rue de Crimée, 75019 Paris', 'rue', false)] };
  }
  if (adresse === '2 Rue de Crimée 75019 Paris' && !approfondie) return { ...base, statut: 'erreur', raison: 'recherche indisponible' };
  if (adresse === '2 Rue de Crimée 75019 Paris') {
    return { ...base, statut: 'douteuse', options: [option('75019 Paris', 'ville', false)] };
  }
  if (adresse === '3 Rue de Crimée 75019 Paris' || adresse === 'zzzz') return { ...base, statut: 'introuvable' };
  if (adresse === '75019 Paris') return { ...base, statut: 'douteuse', options: [option('75019 Paris', 'ville', false)] };
  return {
    ...base, statut: 'trouvee', position: { lat: 48.89, lng: 2.37, adresse },
    options: [option(adresse, 'numero', true)],
  };
}

async function ouvrir(browser, { bureau, width, height }) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', hasTouch: width < 600 });
  const page = await ctx.newPage();
  installerTuilesLocales(page);
  const journal = { lots: 0, refus: 0, retard: 0 };
  await page.route(/\/api\/\?action=/, async (route) => {
    const action = new URL(route.request().url()).searchParams.get('action');
    const corps = route.request().postDataJSON?.() ?? {};
    const ok = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data }) });
    if (action === 'import') return ok({ filename: 'points.csv', count: LIGNES.length, rows: LIGNES });
    if (action === 'import.localiser') {
      journal.lots += 1;
      if (journal.refus === 0 && !corps.approfondie) {
        journal.refus = 1;
        return route.fulfill({ status: 429, headers: { 'Retry-After': '1' }, contentType: 'application/json', body: '{"ok":false,"error":{"code":"RATE_LIMITED","message":"Trop de requêtes."}}' });
      }
      if (journal.retard) await pause(journal.retard);
      return ok({ lignes: corps.lignes.map((l) => localiser(l, corps.approfondie)) });
    }
    if (action === 'auth.me' && bureau) {
      return ok({
        utilisateur: { id: 'a1', nom: 'Admin', email: 'a@t.fr', role: 'admin', doitChangerMdp: false },
        entreprise: { id: 'e1', nom: 'Test', reglages: { depotLat: 48.85, depotLng: 2.35 } }, csrf: 't',
      });
    }
    if (action === 'auth.me') return route.continue();
    if (action === 'places.list') return ok({ places: [] });
    if (action === 'tourtypes.list') return ok({ tourtypes: [] });
    if (action === 'live.today') return ok({ today: '2026-12-22', tours: [] });
    if (action === 'planning.problemes') return ok({ problemes: [], nb: 0 });
    return ok({});
  });
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await pause(2500);
  await page.evaluate(async (carnet) => {
    const { putPlace } = await import('/assets/js/storage.js');
    for (const place of carnet) await putPlace(place);
    const { startImport } = await import('/assets/js/import-actions.js');
    void startImport(new File(['x'], 'points.csv', { type: 'text/csv' }));
  }, CARNET);
  for (let i = 0; i < 90; i += 1) {
    if (await page.evaluate(async () => Boolean((await import('/assets/js/state.js')).getState().importReview))) break;
    await pause(1000);
  }
  await pause(800);
  return { ctx, page, journal, erreurs };
}

const revue = (page) => page.evaluate(async () => (await import('/assets/js/state.js')).getState().importReview.rows);
const bouton = (page, nom) => page.locator('.va-foot').getByRole('button', { name: nom });
const verifier = async (page, index) => {
  await page.evaluate(async (i) => { void (await import('/assets/js/import-actions.js')).verifyImportRow(i); }, index);
  await page.waitForSelector('.va-modal');
};
const fermer = async (page) => { await page.locator('.va-close').click(); await pause(300); };

const serveur = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', 'public'], {
  cwd: ROOT,
  env: { ...process.env, PRIME_LOGISTICS_CONFIG: join(ROOT, 'tests', 'support', 'config-sans-db.php') },
  stdio: 'ignore',
  windowsHide: true,
});
await pause(1200);
const browser = await chromium.launch();
try {
  for (const cas of [
    { bureau: true, width: 1366, height: 768 },
    { bureau: true, width: 390, height: 844 },
    { bureau: false, width: 390, height: 844 },
  ]) {
    const tag = `${cas.bureau ? 'bureau' : 'chauffeur'} ${cas.width}`;
    const { ctx, page, journal, erreurs } = await ouvrir(browser, cas);
    let rows = await revue(page);
    const compte = (statut) => rows.filter((r) => r.status === statut).length;
    check(`${tag} : 53 lignes, aucune introuvable à cause du 429`, rows.length === 53 && journal.refus === 1 && compte('missing') === 1, JSON.stringify([compte('found'), compte('doubtful'), compte('missing'), compte('unchecked')]));
    check(`${tag} : 50 trouvées, 1 douteuse, 1 non vérifiée`, compte('found') === 50 && compte('doubtful') === 1 && compte('unchecked') === 1);
    check(`${tag} : aucun lieu du carnet proposé`, !/Confluence|Monttessuy|Boulangerie/.test(JSON.stringify(rows)));

    // Recherche lente : boutons inactifs ; résultat « rue » : adresse du fichier gardée.
    journal.retard = 900;
    await verifier(page, 0);
    check(`${tag} : ajout inactif pendant la recherche`, await bouton(page, 'Ajouter quand même').isDisabled() && await bouton(page, 'Utiliser cette adresse').isDisabled());
    await page.waitForFunction(() => /approximative/.test(document.querySelector('.va-status')?.textContent ?? ''), null, { timeout: 15000 });
    check(`${tag} : résultat approché, ajout actif`, await bouton(page, 'Ajouter quand même').isEnabled());
    await page.screenshot({ path: join(OUT, `verifier-adresse-${cas.bureau ? 'bureau' : 'chauffeur'}-${cas.width}.png`) });
    const boite = await page.locator('.va-foot').boundingBox();
    check(`${tag} : boutons visibles`, boite !== null && boite.y + boite.height <= cas.height + 1, JSON.stringify(boite));

    // Réponse tardive ignorée.
    await page.fill('#va-adresse', 'zzzz');
    check(`${tag} : adresse modifiée → ajout inactif`, await bouton(page, 'Ajouter quand même').isDisabled());
    await page.press('#va-adresse', 'Enter');
    await pause(100);
    journal.retard = 0;
    await page.fill('#va-adresse', 'rue de Crimée 75019 Paris');
    await page.press('#va-adresse', 'Enter');
    await pause(1500);
    check(`${tag} : réponse d’une ancienne recherche ignorée`, /approximative/.test(await page.locator('.va-status').textContent()));

    await bouton(page, 'Ajouter quand même').click();
    await pause(500);
    check(`${tag} : confirmation demandée`, await page.getByText('Ajouter ce point sans adresse vérifiée ?').first().isVisible());
    await page.locator(cas.bureau ? 'button:not(.va-anyway):visible' : '#dialog-root button', { hasText: 'Ajouter quand même' }).last().click();
    await pause(700);
    rows = await revue(page);
    check(`${tag} : ajout avec l’adresse saisie et position de l’épingle`, rows[0].status === 'found' && rows[0].manual === true && rows[0].place.label === 'rue de Crimée 75019 Paris' && rows[0].place.lat === 48.892, JSON.stringify(rows[0].place));

    // Ville seulement : épingle à déplacer.
    await verifier(page, 1);
    await pause(800);
    check(`${tag} : ville seulement → ajout inactif`, await bouton(page, 'Ajouter quand même').isDisabled() && await bouton(page, 'Utiliser cette adresse').isDisabled());
    await page.locator('.va-map .lg-edit-map-btn').click();
    await page.locator('.va-map .lg-edit-map').click({ position: { x: 60, y: 50 } });
    check(`${tag} : épingle déplacée → ajout actif`, await bouton(page, 'Ajouter quand même').isEnabled());
    await fermer(page);

    // Aucun résultat : pas d'épingle tant que la carte n'est pas touchée.
    await verifier(page, 2);
    await pause(1200);
    check(`${tag} : sans résultat → aucune épingle, ajout inactif`, await page.locator('.va-map .lg-edit-pin').count() === 0 && await bouton(page, 'Ajouter quand même').isDisabled());
    await page.locator('.va-map .lg-edit-map').click({ position: { x: 100, y: 60 } });
    check(`${tag} : épingle posée à la main → ajout actif`, await page.locator('.va-map .lg-edit-pin').count() === 1 && await bouton(page, 'Ajouter quand même').isEnabled());
    await fermer(page);
    check(`${tag} : fermeture sans rien ajouter`, (await revue(page))[2].status === 'missing');
    check(`${tag} : aucune erreur JS`, erreurs.length === 0, erreurs.join(' | ').slice(0, 200));
    await ctx.close();
  }
} finally {
  await browser.close();
  serveur.kill();
}
console.log(failures === 0 ? 'VÉRIFICATION IMPORT OK' : `VÉRIFICATION IMPORT : ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
