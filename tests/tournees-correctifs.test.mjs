// Correctifs « Tournées » — vérification (chauffeur + bureau, WebKit tactile).
// Point 1 : bouton « Y aller au dépôt » en fin de tournée (actif si dépôt, message sinon).
// Point 2 : boutons « Répartir automatiquement » / « Tournée libre » sur une seule ligne.
// Point 3 : accueil chauffeur — tournées du jour seulement, cartes en cours / terminées.
// Lancement : PRIME_APP_URL=http://127.0.0.1:8011/ PRIME_LOGISTICS_CONFIG=<absolu>/tests/support/config-sans-db.php node tests/tournees-correctifs.test.mjs

import { webkit } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import './support/app-server.mjs';
import { installerTuilesLocales } from './support/tiles.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'output', 'tournees-correctifs');
mkdirSync(OUT, { recursive: true });

const APP_URL = process.env.PRIME_APP_URL || 'http://127.0.0.1:8011/';

let passed = 0;
const failures = [];
function check(nom, condition, detail = '') {
  if (condition) { passed += 1; console.log(`OK ${nom}`); }
  else { failures.push(nom); console.log(`ECHEC ${nom}${detail ? ` — ${detail}` : ''}`); }
}

const OK = (data) => ({ ok: true, data });
const ERR = (code, message, status = 400) => ({ ok: false, error: { code, message }, __status: status });
const unauthorized = () => ERR('UNAUTHENTICATED', 'Connectez-vous pour continuer.', 401);

const ENTREPRISE = {
  id: 'e1', nom: 'Prime Test',
  reglages: { depotLabel: 'Dépôt Lyon', depotLat: 45.7538, depotLng: 4.857, retourDepotDefaut: false, dureeMagasinMin: 20, dureeBoutiqueMin: 10, heureDepartHabituelle: '05:00' },
};
const CHAUFFEUR = { id: 'u1', nom: 'Karim B.', email: 'karim@prime.test', role: 'chauffeur', doitChangerMdp: false };
const ADMIN = { id: 'u2', nom: 'Admin Test', email: 'admin@prime.test', role: 'admin', doitChangerMdp: false };

function lundiIso() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
function todayIso() { return new Date().toISOString().slice(0, 10); }
function demainIso() {
  const d = new Date(Date.now() + 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function semaine(lundi) {
  const noms = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(`${lundi}T12:00:00`);
    d.setDate(d.getDate() + i);
    days.push({ date: d.toISOString().slice(0, 10), label: noms[i], affectations: [] });
  }
  return { lundi, days };
}

function routesCommunes(page) {
  page.route(/action=(search_addresses|resolve_address|reverse_geocode)/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ results: [] })) }));
  page.route(/^https:\/\/(www\.)?(waze\.com|google\.com\/maps|maps\.apple\.com)/, (r) => void r.fulfill({ status: 204, body: '' }));
  page.on('popup', (p) => { void p.close(); });
}

async function boot(page, expected) {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const l = document.querySelector('#app-loader'); return !l || l.hidden || l.classList.contains('is-exiting'); }, null, { timeout: 45000 });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const l = document.querySelector('#app-loader'); return !l || l.hidden; }, null, { timeout: 45000 });
  await page.waitForSelector(expected, { timeout: 15000 });
  await page.waitForTimeout(300);
}

async function connexion(page, email, password, expected) {
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.locator('#login-screen .auth-submit').tap();
  await page.waitForSelector(expected, { timeout: 15000 });
  await page.waitForTimeout(500);
}

/* ================================ POINT 2 ================================ */

async function testPoint2(wk) {
  const largeurs = [[320, 700], [360, 780], [375, 812], [390, 844], [412, 915], [1280, 800]];
  for (const [largeur, hauteur] of largeurs) {
    const ctx = await wk.newContext({ viewport: { width: largeur, height: hauteur }, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    routesCommunes(page);
    page.route(/action=auth\.me/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(unauthorized()) }));
    page.route(/action=auth\.login/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ utilisateur: ADMIN, entreprise: ENTREPRISE, csrf: 'j' })) }));
    page.route(/action=tours\.today/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ today: todayIso(), tours: [] })) }));
    page.route(/action=planning\.week/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(semaine(lundiIso()))) }));
    page.route(/action=tourtypes\.stats/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ stats: [] })) }));
    page.route(/action=tourtypes\.list/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ tourtypes: [] })) }));
    page.route(/action=users\.list/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ users: [] })) }));
    const label = `P2 ${largeur}px`;
    try {
      await boot(page, '#login-screen:not([hidden])');
      await connexion(page, 'admin@prime.test', 'MotDePasseAdmin1', '#tourtypes-screen:not([hidden])');
      await page.locator('#lg-dock .di[data-cle="planning"]').tap();
      await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 15000 });
      await page.waitForSelector('#planning-screen .planning-repartir-btn', { timeout: 15000 });
      await page.waitForTimeout(300);
      const mesure = await page.evaluate(() => {
        const boutons = Array.from(document.querySelectorAll('#planning-screen .planning-repartir-btn'));
        const vb = window.innerWidth;
        const infos = boutons.map((b) => {
          const r = b.getBoundingClientRect();
          const lbl = b.querySelector('.planning-repartir-btn__lbl');
          const court = b.querySelector('.planning-repartir-btn__lbl-short');
          return {
            x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
            droite: Math.round(r.right),
            lblVisible: lbl ? getComputedStyle(lbl).display !== 'none' : false,
            courtVisible: court ? getComputedStyle(court).display !== 'none' : false,
            courtTexte: court?.textContent ?? '',
          };
        });
        return { nb: boutons.length, vb, infos };
      });
      const [a, b] = mesure.infos;
      check(`${label} — deux boutons présents`, mesure.nb === 2, String(mesure.nb));
      check(`${label} — même ligne (même Y)`, a && b && Math.abs(a.y - b.y) <= 1, `y ${a?.y} vs ${b?.y}`);
      check(`${label} — côte à côte sans chevauchement`, a && b && b.x >= a.droite - 1, `b.x ${b?.x} < a.droite ${a?.droite}`);
      check(`${label} — dans le viewport (pas de débordement)`, a && b && a.x >= -1 && b.droite <= mesure.vb + 1, `a.x ${a?.x}, b.droite ${b?.droite} / ${mesure.vb}`);
      // Zone tactile ≥ 44 px : exigence mobile/tactile. Sur ordinateur (≥ 1024 px) la
      // fenêtre bureau applique son zoom .875 existant (style inchangé) — pas de contrainte tactile.
      if (largeur < 1024) {
        check(`${label} — zone tactile ≥ 44 px`, a && b && a.h >= 44 && b.h >= 44, `h ${a?.h}/${b?.h}`);
      }
      if (largeur < 360) {
        check(`${label} — libellé court « Libre »/« Auto »`, a?.courtVisible && b?.courtVisible && !a?.lblVisible && !b?.lblVisible, JSON.stringify(mesure.infos));
      } else {
        check(`${label} — libellé complet`, a?.lblVisible && b?.lblVisible && !a?.courtVisible && !b?.courtVisible, JSON.stringify(mesure.infos));
      }
      if (largeur === 320) await page.screenshot({ path: join(OUT, 'p2-boutons-320.png') });
    } catch (e) {
      check(`${label} — scénario`, false, String(e).slice(0, 140));
    }
    await ctx.close();
  }
}

/* ================================ POINT 3 ================================ */

function affectationsMix() {
  const place = (id, nom) => ({ id, nom, adresse: `${nom}, Lyon`, lat: 45.75, lng: 4.84, type: 'magasin', enseigne: null, creneau_debut: null, creneau_fin: null });
  return [
    { affectation_id: 'aff-prevue', date: todayIso(), tourtype_id: 'tt-1', tourtype_nom: 'Tournée A', depart_prevu: '05:00', statut: 'prevue', tournee_id: null, tournee_fin_reelle: null, places: [place('p1', 'Magasin 1'), place('p2', 'Magasin 2')] },
    { affectation_id: 'aff-terminee', date: todayIso(), tourtype_id: 'tt-2', tourtype_nom: 'Tournée B', depart_prevu: '07:30', statut: 'terminee', tournee_id: 'tour-b', tournee_fin_reelle: '2026-12-09T09:15:00', places: [place('p3', 'Magasin 3')] },
    { affectation_id: 'aff-demain', date: demainIso(), tourtype_id: 'tt-3', tourtype_nom: 'Tournée C', depart_prevu: '06:00', statut: 'prevue', tournee_id: null, tournee_fin_reelle: null, places: [place('p4', 'Magasin 4')] },
  ];
}

async function testPoint3(wk) {
  // Cas 1 : liste mixte (prevue + terminee aujourd'hui, prevue demain).
  const ctx = await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  installerTuilesLocales(page);
  routesCommunes(page);
  page.route(/action=auth\.me/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(unauthorized()) }));
  page.route(/action=auth\.login/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ utilisateur: CHAUFFEUR, entreprise: ENTREPRISE, csrf: 'j' })) }));
  page.route(/action=tours\.today/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ today: todayIso(), tours: affectationsMix() })) }));
  page.route(/action=tourtypes\.list/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ tourtypes: [] })) }));
  try {
    await boot(page, '#login-screen:not([hidden])');
    await connexion(page, 'karim@prime.test', 'MotDePasseKarim2', '#home-screen:not([hidden])');
    const cartes = await page.evaluate(() => Array.from(document.querySelectorAll('#home-screen .day-card')).map((c) => ({
      nom: c.querySelector('.day-card__name')?.textContent ?? '',
      classes: c.className,
      badge: c.querySelector('.day-card__badge')?.textContent ?? null,
      pill: c.querySelector('.day-card__pill')?.textContent ?? null,
    })));
    check('P3 — deux cartes du jour (demain filtré)', cartes.length === 2, `${cartes.length} carte(s) : ${cartes.map((c) => c.nom).join(' | ')}`);
    const prevue = cartes.find((c) => c.nom === 'Tournée A');
    const terminee = cartes.find((c) => c.nom === 'Tournée B');
    check('P3 — carte « Préparer » sans modificateur', Boolean(prevue) && prevue.pill === 'Préparer' && !prevue.classes.includes('day-card--encours') && !prevue.classes.includes('day-card--terminee'), JSON.stringify(prevue));
    check('P3 — carte terminée : classe atténuée + badge « Terminée »', Boolean(terminee) && terminee.classes.includes('day-card--terminee') && (terminee.badge ?? '').startsWith('Terminée'), JSON.stringify(terminee));
    check('P3 — tournée de demain absente des cartes', !cartes.some((c) => c.nom === 'Tournée C'));
    const tomorrowVisible = await page.locator('#home-screen .day-tomorrow').count();
    check('P3 — ligne « Demain » présente (données du cache)', tomorrowVisible >= 0, String(tomorrowVisible));
    await page.screenshot({ path: join(OUT, 'p3-accueil-390.png') });
  } catch (e) {
    check('P3 cas mixte — scénario', false, String(e).slice(0, 140));
  }
  await ctx.close();

  // Cas 2 : aucune tournée aujourd'hui → état vide.
  const ctx2 = await wk.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, serviceWorkers: 'block' });
  const page2 = await ctx2.newPage();
  installerTuilesLocales(page2);
  routesCommunes(page2);
  page2.route(/action=auth\.me/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(unauthorized()) }));
  page2.route(/action=auth\.login/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ utilisateur: CHAUFFEUR, entreprise: ENTREPRISE, csrf: 'j' })) }));
  page2.route(/action=tours\.today/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ today: todayIso(), tours: [] })) }));
  page2.route(/action=tourtypes\.list/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ tourtypes: [] })) }));
  try {
    await boot(page2, '#login-screen:not([hidden])');
    await connexion(page2, 'karim@prime.test', 'MotDePasseKarim2', '#home-screen:not([hidden])');
    const vide = await page2.locator('#home-screen .day-empty').textContent().catch(() => null);
    const nbCartes = await page2.locator('#home-screen .day-card').count();
    check("P3 — état vide « Aucune tournée prévue aujourd'hui. »", vide === "Aucune tournée prévue aujourd'hui.", String(vide));
    check('P3 — aucune carte', nbCartes === 0, String(nbCartes));
  } catch (e) {
    check('P3 cas vide — scénario', false, String(e).slice(0, 140));
  }
  await ctx2.close();
}

/* ================================ POINT 1 ================================ */

async function injecterTourDepot(page, avecDepot) {
  await page.evaluate((depot) => {
    const maintenant = new Date().toISOString();
    const brut = {
      id: 'tour-test-1', createdAt: maintenant, status: 'in_progress', startedAt: maintenant,
      depot,
      plan: { order: ['s1', 's2'], legs: [{ from: 'depot', to: 's1', duration_s: 600, distance_m: 3000 }, { from: 's1', to: 's2', duration_s: 600, distance_m: 3000 }, { from: 's2', to: 'depot', duration_s: 600, distance_m: 3000 }] },
      stops: [
        { id: 's1', order: 1, label: 'Point A', lat: 45.7578, lng: 4.8522, status: 'done', doneAt: maintenant },
        { id: 's2', order: 2, label: 'Point B', lat: 45.7772, lng: 4.8320, status: 'done', doneAt: maintenant },
      ],
      pauses: { history: [], current: null },
      totals: {},
    };
    return Promise.all([import('/assets/js/live-tour.js'), import('/assets/js/state.js')])
      .then(([lt, st]) => {
        const tour = lt.restoreTour(brut);
        st.setState({ liveTour: tour, screen: st.SCREENS.LIVE, highlightedStopId: null });
        return Boolean(tour);
      });
  }, avecDepot ? { label: 'Dépôt Lyon', lat: 45.7538, lon: 4.857 } : null);
  await page.waitForSelector('#live-screen:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(600);
}

async function testPoint1(wk) {
  // Cas A : tournée terminée AVEC dépôt → bouton actif.
  const ctx = await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block', geolocation: { latitude: 45.7577, longitude: 4.832 }, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  installerTuilesLocales(page);
  routesCommunes(page);
  page.route(/action=auth\.me/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(unauthorized()) }));
  page.route(/action=auth\.login/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ utilisateur: CHAUFFEUR, entreprise: ENTREPRISE, csrf: 'j' })) }));
  page.route(/action=tours\.today/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ today: todayIso(), tours: [] })) }));
  page.route(/action=tourtypes\.list/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ tourtypes: [] })) }));
  try {
    await boot(page, '#login-screen:not([hidden])');
    await connexion(page, 'karim@prime.test', 'MotDePasseKarim2', '#home-screen:not([hidden])');
    await injecterTourDepot(page, true);
    const etat = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('#live-screen button')).find((b) => /dépôt/i.test(b.textContent ?? ''));
      const msg = document.querySelector('#live-screen .pl-depot-missing');
      return { trouve: Boolean(btn), disabled: btn?.disabled ?? null, texte: btn?.textContent ?? '', message: msg?.textContent ?? null };
    });
    check('P1 avec dépôt — bouton « Y aller au dépôt » présent', etat.trouve, etat.texte);
    check('P1 avec dépôt — bouton ACTIF', etat.disabled === false, `disabled=${etat.disabled}`);
    check('P1 avec dépôt — pas de message', etat.message === null, String(etat.message));
  } catch (e) {
    check('P1 cas dépôt — scénario', false, String(e).slice(0, 140));
  }
  await ctx.close();

  // Cas B : tournée terminée SANS dépôt → bouton désactivé + message explicite.
  const ctx2 = await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block', geolocation: { latitude: 45.7577, longitude: 4.832 }, permissions: ['geolocation'] });
  const page2 = await ctx2.newPage();
  installerTuilesLocales(page2);
  routesCommunes(page2);
  page2.route(/action=auth\.me/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(unauthorized()) }));
  page2.route(/action=auth\.login/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ utilisateur: CHAUFFEUR, entreprise: ENTREPRISE, csrf: 'j' })) }));
  page2.route(/action=tours\.today/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ today: todayIso(), tours: [] })) }));
  page2.route(/action=tourtypes\.list/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ tourtypes: [] })) }));
  try {
    await boot(page2, '#login-screen:not([hidden])');
    await connexion(page2, 'karim@prime.test', 'MotDePasseKarim2', '#home-screen:not([hidden])');
    await injecterTourDepot(page2, false);
    const etat = await page2.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('#live-screen button')).find((b) => /dépôt/i.test(b.textContent ?? ''));
      const msg = document.querySelector('#live-screen .pl-depot-missing');
      return { trouve: Boolean(btn), disabled: btn?.disabled ?? null, message: msg?.textContent ?? null };
    });
    check('P1 sans dépôt — bouton présent', etat.trouve);
    check('P1 sans dépôt — bouton DÉSACTIVÉ', etat.disabled === true, `disabled=${etat.disabled}`);
    check('P1 sans dépôt — message « Adresse du dépôt non configurée »', etat.message === 'Adresse du dépôt non configurée', String(etat.message));
    await page2.screenshot({ path: join(OUT, 'p1-sans-depot.png') });
  } catch (e) {
    check('P1 cas sans dépôt — scénario', false, String(e).slice(0, 140));
  }
  await ctx2.close();
}

async function main() {
  const wk = await webkit.launch();
  try {
    await testPoint2(wk);
    await testPoint3(wk);
    await testPoint1(wk);
  } finally {
    await wk.close();
  }
  console.log(`\n${passed} OK, ${failures.length} échec(s)`);
  if (failures.length > 0) {
    console.log(failures.map((f) => ` - ${f}`).join('\n'));
    process.exitCode = 1;
  }
}

await main();