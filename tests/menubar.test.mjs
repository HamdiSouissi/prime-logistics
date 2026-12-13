// V1.3.3 / V1.4 — Tests de la barre de menus (fonctions pures, notifications et animations macOS).
// Exécution : node tests/menubar.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formaterDateBarre,
  formaterIlYa,
  nomCourtTournee,
  resumeLive,
} from '../public/assets/js/menubar-donnees.js';
import {
  calculerNouvellesNotifs,
  initialesUtilisateur,
} from '../public/assets/js/menubar-notifs.js';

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

// 1. nomCourtTournee
check('nomCourtTournee("Tournée 1") → "T1"', nomCourtTournee('Tournée 1') === 'T1', nomCourtTournee('Tournée 1'));
check('nomCourtTournee("Tournee 12") → "T12"', nomCourtTournee('Tournee 12') === 'T12', nomCourtTournee('Tournee 12'));
check('nomCourtTournee("Centre-Ville") → "Centre-Ville"', nomCourtTournee('Centre-Ville') === 'Centre-Ville');
check(
  'nomCourtTournee("Livraison Express Lyon Sud") tronqué à 14 + …',
  nomCourtTournee('Livraison Express Lyon Sud') === 'Livraison Expr…',
  nomCourtTournee('Livraison Express Lyon Sud'),
);

// 2. formaterDateBarre (sam. 12 déc.\u00A0 10:52, 24 h)
const dSam = new Date(2026, 11, 12, 10, 52, 0);
const txtDate = formaterDateBarre(dSam);
check(
  'formaterDateBarre(2026-12-12 10:52) contient « sam. 12 déc.\\u00A0 10:52 »',
  txtDate === 'sam. 12 déc.\u00A0 10:52',
  JSON.stringify(txtDate),
);
const dMinuit = new Date(2026, 11, 12, 0, 5, 0);
check(
  'formaterDateBarre 24 h à 00:05',
  formaterDateBarre(dMinuit).endsWith('\u00A0 00:05'),
  JSON.stringify(formaterDateBarre(dMinuit)),
);

// 3. formaterIlYa
check('formaterIlYa(20 s) → "à l\'instant"', formaterIlYa(20_000) === "à l'instant");
check('formaterIlYa(4 min) → "il y a 4 min"', formaterIlYa(4 * 60_000) === 'il y a 4 min');
check('formaterIlYa(3 h) → "il y a 3 h"', formaterIlYa(3 * 3_600_000) === 'il y a 3 h');
check('formaterIlYa(30 h) → "hier"', formaterIlYa(30 * 3_600_000) === 'hier');

// 4. resumeLive
const maintenant = Date.now();
const tours = [
  {
    id: 't2',
    statut: 'en_cours',
    en_pause: false,
    ecart_min: 12,
    compteurs: { total: 10, livres: 5, echecs: 1, sautes: 0 },
    chauffeur: { nom: 'Karim Benali' },
    tournee_type: { nom: 'Tournée 2' },
    plan: { trafficDelayS: 510 }, // 8.5 min
    position: { lat: 45.75, lng: 4.85 },
  },
  {
    id: 't1',
    statut: 'en_cours',
    en_pause: true,
    pause_depuis: null,
    ecart_min: 20, // en pause : ne compte pas dans retards !
    compteurs: { total: 8, livres: 3, echecs: 0, sautes: 1 },
    chauffeur: { nom: 'Sofia Rossi' },
    tournee_type: { nom: 'Tournée 1' },
    plan: {}, // sans trafficDelayS : ne compte pas dans la moyenne trafic
  },
  {
    id: 't3',
    statut: 'en_cours',
    en_pause: false,
    ecart_min: -4,
    compteurs: { total: 6, livres: 2, echecs: 0, sautes: 0 },
    chauffeur: { nom: 'Inès Durand' },
    tournee_type: { nom: 'Tournée 3' },
    plan: { prediction: { trafficDelayS: 600 } }, // 10 min -> moyenne (510+600)/2 = 555 s -> 9 min
  },
  {
    id: 't4',
    statut: 'terminee',
    en_pause: false,
    ecart_min: 0,
    compteurs: { total: 5, livres: 4, echecs: 1, sautes: 0 },
    chauffeur: { nom: 'Luc Martin' },
    tournee_type: { nom: 'Tournée 4' },
    plan: { trafficDelayS: 9999 }, // terminée : ne compte pas dans le trafic en cours
  },
  {
    id: 't5',
    statut: 'pas_partie',
    depart_prevu: '2026-12-12 06:30:00',
    compteurs: { total: 4, livres: 0, echecs: 0, sautes: 0 },
    chauffeur: { nom: 'Paul Petit' },
    tournee_type: { nom: 'Tournée 5' },
  },
];

const res = resumeLive(tours, maintenant);
check('resumeLive enCours = 3', res.enCours === 3, String(res.enCours));
check('resumeLive retards = 1 (tournée en pause exclue)', res.retards === 1, String(res.retards));
check('resumeLive livres = 14', res.livres === 14, String(res.livres));
check('resumeLive total = 33', res.total === 33, String(res.total));
check('resumeLive echecs = 2', res.echecs === 2, String(res.echecs));
check('resumeLive traficMin = 9 (moyenne sans tournée sans valeur ni terminée)', res.traficMin === 9, String(res.traficMin));
check(
  'resumeLive ordre lignes : en_cours triées (T1, T2, T3), puis pas_partie (T5), puis terminee (T4)',
  res.lignes.map((l) => l.nomTournee).join(',') === 'T1,T2,T3,T5,T4',
  res.lignes.map((l) => l.nomTournee).join(','),
);
check('resumeLive sans trafficDelayS → traficMin null', resumeLive([{ statut: 'en_cours', compteurs: {} }]).traficMin === null);
check(
  'resumeLive plan { legs: [], trafficDelayS: 540 } → traficMin = 9',
  resumeLive([{ statut: 'en_cours', compteurs: {}, plan: { legs: [], trafficDelayS: 540 } }]).traficMin === 9,
);

// C3 : heureCourte et pastille pas_partie (datetime, TIME, null / vide)
const resPasPartie = resumeLive([
  { id: 'p1', statut: 'pas_partie', depart_prevu: '2026-12-12 06:30:00', compteurs: {}, tournee_type: { nom: 'Tournée 1' } },
  { id: 'p2', statut: 'pas_partie', depart_prevu: '05:30:00', compteurs: {}, tournee_type: { nom: 'Tournée 2' } },
  { id: 'p3', statut: 'pas_partie', depart_prevu: null, compteurs: {}, tournee_type: { nom: 'Tournée 3' } },
  { id: 'p4', statut: 'pas_partie', depart_prevu: '', compteurs: {}, tournee_type: { nom: 'Tournée 4' } },
]);
check(
  'pas_partie datetime → Départ 06:30',
  resPasPartie.lignes.find((l) => l.id === 'p1')?.etat?.texte === 'Départ 06:30',
  JSON.stringify(resPasPartie.lignes.find((l) => l.id === 'p1')?.etat),
);
check(
  'pas_partie TIME (05:30:00) → Départ 05:30',
  resPasPartie.lignes.find((l) => l.id === 'p2')?.etat?.texte === 'Départ 05:30',
  JSON.stringify(resPasPartie.lignes.find((l) => l.id === 'p2')?.etat),
);
const etatSansHeure = resPasPartie.lignes.find((l) => l.id === 'p3')?.etat;
check(
  'pas_partie null → Pas partie avec mêmes couleurs',
  etatSansHeure?.texte === 'Pas partie' && etatSansHeure?.couleur === '#6E6E73' && etatSansHeure?.fond === 'rgba(0, 0, 0, .05)',
  JSON.stringify(etatSansHeure),
);
check(
  'pas_partie vide → Pas partie',
  resPasPartie.lignes.find((l) => l.id === 'p4')?.etat?.texte === 'Pas partie',
  JSON.stringify(resPasPartie.lignes.find((l) => l.id === 'p4')?.etat),
);

// 5. Notifications : dédoublonnage, retard 1x/jour, limite 50, purge 48 h
const t0 = Date.UTC(2026, 11, 12, 10, 0, 0);
const tourNotif = [
  {
    id: 'tour-a',
    statut: 'en_cours',
    en_pause: false,
    ecart_min: 15,
    chauffeur: { nom: 'Sofia Rossi' },
    tournee_type: { nom: 'Tournée 2' },
    compteurs: { total: 5, livres: 2, echecs: 1, sautes: 0 },
    arrets: [{ id: 'arr-1', nom: 'Pharmacie du Centre', statut: 'echec', motif_echec: 'client absent' }],
  },
  {
    id: 'tour-b',
    statut: 'terminee',
    fin_reelle: '2026-12-12 09:40:00',
    chauffeur: { nom: 'Inès Durand' },
    tournee_type: { nom: 'Tournée 4' },
    compteurs: { total: 11, livres: 11, echecs: 0, sautes: 0 },
    arrets: [],
  },
];

const etat1 = calculerNouvellesNotifs({ items: [], cles: [] }, tourNotif, {
  maintenant: t0,
  premierChargement: true,
  dateJour: '2026-12-12',
});
check('premier chargement : 3 notifications créées (échec, retard, terminée)', etat1.items.length === 3, String(etat1.items.length));
const notifEchec = etat1.items.find((i) => i.type === 'echec');
const notifTerm = etat1.items.find((i) => i.type === 'terminee');
check('premier chargement : échec non lu, terminée lue', notifEchec?.lu === false && notifTerm?.lu === true);
check(
  'texte échec conforme',
  notifEchec?.titre === 'Échec de livraison · T2' && notifEchec?.detail === 'Pharmacie du Centre — client absent',
  JSON.stringify(notifEchec),
);

// Même payload reçu une 2e fois -> aucune nouvelle notification
const etat2 = calculerNouvellesNotifs(etat1, tourNotif, {
  maintenant: t0 + 30_000,
  premierChargement: false,
  dateJour: '2026-12-12',
});
check('dédoublonnage : même échec et retard le même jour = toujours 3', etat2.items.length === 3, String(etat2.items.length));

// Jour suivant -> le retard peut réapparaître, pas l'échec déjà vu
const etat3 = calculerNouvellesNotifs(etat2, tourNotif, {
  maintenant: t0 + 24 * 3_600_000,
  premierChargement: false,
  dateJour: '2026-12-13',
});
check('jour suivant : 1 nouveau retard ajouté, échec non dupliqué', etat3.items.length === 4, String(etat3.items.length));

// Purge > 48 h et plafond à 50
const vieuxEtNombreux = {
  items: [
    { id: 'vieux', type: 'echec', tourId: 'x', titre: 'Vieux', detail: 'Vieux', creeLe: t0 - 49 * 3_600_000, lu: true },
    ...Array.from({ length: 55 }, (_, i) => ({
      id: `n-${i}`,
      type: 'echec',
      tourId: 'x',
      titre: `N${i}`,
      detail: `D${i}`,
      creeLe: t0 - i * 1000,
      lu: true,
    })),
  ],
  cles: [],
};
const etatPurge = calculerNouvellesNotifs(vieuxEtNombreux, [], { maintenant: t0 });
check('purge > 48 h appliquée', !etatPurge.items.some((i) => i.id === 'vieux'));
check('plafond à 50 notifications', etatPurge.items.length === 50 && etatPurge.items[0].id === 'n-0', String(etatPurge.items.length));

// initialesUtilisateur
check('initialesUtilisateur("Hamdi Souissi") → "HS"', initialesUtilisateur('Hamdi Souissi') === 'HS');
check('initialesUtilisateur("Admin") → "AD"', initialesUtilisateur('Admin') === 'AD');

// 6. Animations V1.4 des menus (Playwright)
async function testAnimationsMenus() {
  const HERE = dirname(fileURLToPath(import.meta.url));
  const ROOT = resolve(HERE, '..');
  const PORT = 8029;
  const APP_URL = `http://127.0.0.1:${PORT}/`;
  const OK = (data) => ({ ok: true, data });

  const server = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', 'public'], {
    cwd: ROOT,
    env: { ...process.env, PRIME_LOGISTICS_CONFIG: join(HERE, 'support', 'config-sans-db.php') },
    stdio: 'ignore',
  });

  const ouvrir = async (browser, reducedMotion = 'no-preference') => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', reducedMotion });
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    await page.route(/\/api\/\?action=/, async (route) => {
      const url = new URL(route.request().url());
      const action = url.searchParams.get('action') || '';
      const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });
      if (action === 'auth.me') {
        return fulfill({
          utilisateur: { id: 'adm1', nom: 'Admin', email: 'a@t.fr', role: 'admin', doitChangerMdp: false },
          entreprise: { id: 'e1', nom: 'Prime Test', reglages: { heureDepartHabituelle: '05:00' } },
          csrf: 'tok',
        });
      }
      if (action === 'tourtypes.list') return fulfill({ tourtypes: [] });
      if (action === 'tourtypes.stats') return fulfill({ stats: [] });
      if (action === 'places.list') return fulfill({ places: [] });
      if (action === 'live.today') return fulfill({ today: '2026-12-13', tours: [] });
      if (action === 'planning.problemes') return fulfill({ problemes: [], nb: 0 });
      return fulfill({});
    });
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 20000 });
    await page.waitForSelector('#pl-menubar button', { timeout: 10000 });
    return { ctx, page };
  };

  try {
    let pret = false;
    for (let i = 0; i < 40 && !pret; i += 1) {
      await new Promise((r) => setTimeout(r, 150));
      try { pret = (await fetch(`${APP_URL}api/?action=ping`, { method: 'POST' })).ok; } catch { pret = false; }
    }
    if (!pret) throw new Error('Serveur de test indisponible');

    const browser = await chromium.launch();
    try {
      // Mouvement normal : ouverture, survol menu voisin, clic item
      {
        const { ctx, page } = await ouvrir(browser, 'no-preference');
        // Observer pl-anim-entree sur les panneaux dès l'ajout de classe (l'animation dure ~160ms et retire la classe à animationend)
        await page.evaluate(() => {
          window.__classesVues = [];
          const obs = new MutationObserver((muts) => {
            for (const m of muts) {
              if (m.attributeName === 'class' && m.target.classList.contains('pl-menu')) {
                window.__classesVues.push({
                  label: m.target.getAttribute('aria-label'),
                  classes: [...m.target.classList],
                  hidden: m.target.hidden,
                });
              }
            }
          });
          document.querySelectorAll('#pl-menubar .pl-menu').forEach((p) => obs.observe(p, { attributes: true }));
        });

        const btnFichier = page.locator('#pl-menubar button', { hasText: 'Fichier' }).first();
        await btnFichier.click();
        await page.waitForSelector('#pl-menubar .pl-menu[aria-label="Fichier"]:not([hidden])', { timeout: 5000 });
        const vueEntreeFichier = await page.evaluate(() => window.__classesVues.some((e) => e.label === 'Fichier' && e.classes.includes('pl-anim-entree')));
        check('ouverture menu → pl-anim-entree appliquée', vueEntreeFichier);

        // Survol vers Affichage → nouveau a pl-anim-entree, ancien caché immédiatement
        await page.locator('#pl-menubar button', { hasText: 'Affichage' }).first().hover();
        await page.waitForSelector('#pl-menubar .pl-menu[aria-label="Affichage"]:not([hidden])', { timeout: 5000 });
        const etatSurvol = await page.evaluate(() => ({
          fichierHidden: document.querySelector('#pl-menubar .pl-menu[aria-label="Fichier"]')?.hidden === true,
          entreeAffichage: window.__classesVues.some((e) => e.label === 'Affichage' && e.classes.includes('pl-anim-entree')),
        }));
        check('survol autre menu → nouveau a pl-anim-entree et ancien caché immédiatement', etatSurvol.fichierHidden && etatSurvol.entreeAffichage, JSON.stringify(etatSurvol));

        // Clic sur un élément → pl-menu__item--choisi puis panneau caché après ~400 ms
        await page.evaluate(() => {
          window.__choisiVu = false;
          const panneau = document.querySelector('#pl-menubar .pl-menu[aria-label="Affichage"]');
          if (!panneau) return;
          const obs = new MutationObserver((muts) => {
            for (const m of muts) {
              if (m.attributeName === 'class' && m.target.classList?.contains('pl-menu__item--choisi')) {
                window.__choisiVu = true;
              }
            }
          });
          obs.observe(panneau, { subtree: true, attributes: true, attributeFilter: ['class'] });
        });
        const itemCentrer = page.locator('#pl-menubar .pl-menu[aria-label="Affichage"] .pl-menu__item', { hasText: 'Afficher tous les points' });
        await itemCentrer.click();
        await page.waitForFunction(() => document.querySelector('#pl-menubar .pl-menu[aria-label="Affichage"]')?.hidden === true, null, { timeout: 2000 });
        const choisiVu = await page.evaluate(() => window.__choisiVu);
        check('clic item → pl-menu__item--choisi puis panneau caché après ~400 ms', choisiVu);
        await ctx.close();
      }

      // prefers-reduced-motion: reduce → aucune des classes d'animation
      {
        const { ctx, page } = await ouvrir(browser, 'reduce');
        await page.evaluate(() => {
          window.__classesReduit = [];
          const obs = new MutationObserver((muts) => {
            for (const m of muts) {
              if (m.attributeName === 'class') {
                window.__classesReduit.push([...m.target.classList]);
              }
            }
          });
          document.querySelectorAll('#pl-menubar .pl-menu, #pl-menubar .pl-menu__item').forEach((n) => obs.observe(n, { attributes: true }));
        });
        await page.locator('#pl-menubar button', { hasText: 'Affichage' }).first().click();
        await page.waitForSelector('#pl-menubar .pl-menu[aria-label="Affichage"]:not([hidden])', { timeout: 5000 });
        await page.locator('#pl-menubar .pl-menu[aria-label="Affichage"] .pl-menu__item', { hasText: 'Afficher tous les points' }).click();
        await page.waitForTimeout(150);
        const aucuneAnim = await page.evaluate(() => !window.__classesReduit.some((cl) =>
          cl.includes('pl-anim-entree') || cl.includes('pl-anim-sortie') || cl.includes('pl-menu__item--choisi')));
        check('prefers-reduced-motion: reduce → aucune classe pl-anim-entree / pl-anim-sortie / pl-menu__item--choisi', aucuneAnim);
        await ctx.close();
      }
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
}

await testAnimationsMenus();

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures > 0 ? 1 : 0);
