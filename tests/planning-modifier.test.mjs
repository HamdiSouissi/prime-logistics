// LOT 2 — Test Playwright : modifier la date, l'heure et le chauffeur d'une tournée prévue.
// Exécution : node tests/planning-modifier.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PORT = 8023;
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

function isoPlus(jours) {
  const d = new Date();
  d.setDate(d.getDate() + jours);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function semainePour(dateIso, affectationsParJour) {
  const d = new Date(`${dateIso}T12:00:00`);
  const ecart = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - ecart);
  const noms = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const cur = new Date(d);
    cur.setDate(d.getDate() + i);
    const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
    days.push({
      date: iso,
      label: noms[i],
      affectations: (affectationsParJour[iso] ?? []).map((a) => ({ ...a })),
    });
  }
  return { lundi: days[0].date, days };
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
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      installerTuilesLocales(page);

      const aujourdHui = isoPlus(0);
      // Choisir une cible dans la même semaine (lundi..dimanche) pour observer le déplacement de colonne dans l'onglet jours.
      const jourSem = new Date(`${aujourdHui}T12:00:00`).getDay(); // 0=dim, 1=lun..6=sam
      const cibleDate = jourSem === 0 ? isoPlus(1) : (jourSem === 6 ? isoPlus(-1) : isoPlus(1));
      const cibleValide = cibleDate >= aujourdHui ? cibleDate : isoPlus(1);

      const affectations = {
        [aujourdHui]: [{
          id: 'aff-1',
          tourtype_id: 't1',
          tourtype_nom: 'Tournée Nord',
          ponctuelle: false,
          chauffeur_id: 'u1',
          chauffeur_nom: 'Karim Benali',
          depart_prevu: '05:00',
          statut: 'prevue',
          ordre_modifie_par_chauffeur: false,
        }],
        [cibleValide]: [{
          id: 'aff-2',
          tourtype_id: 't2',
          tourtype_nom: 'Tournée Sud',
          ponctuelle: false,
          chauffeur_id: 'u2',
          chauffeur_nom: 'Mehdi Rossi',
          depart_prevu: '06:30',
          statut: 'prevue',
          ordre_modifie_par_chauffeur: false,
        }],
      };

      const appelsModifier = [];
      await page.route(/\/api\/\?action=/, async (route) => {
        const url = new URL(route.request().url());
        const action = url.searchParams.get('action') || '';
        const body = route.request().postDataJSON() ?? {};
        const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });

        if (action === 'auth.me') {
          await fulfill({
            utilisateur: { id: 'adm1', nom: 'Admin Test', email: 'a@t.fr', role: 'admin', doitChangerMdp: false },
            entreprise: { id: 'e1', nom: 'Prime Test', reglages: { heureDepartHabituelle: '05:00' } },
            csrf: 'tok',
          });
          return;
        }
        if (action === 'planning.week') {
          await fulfill(semainePour(body.date || aujourdHui, affectations));
          return;
        }
        if (action === 'tourtypes.stats') {
          await fulfill({
            stats: [
              { id: 't1', nom: 'Tournée Nord', points_actifs: 8, duree_estimee_s: 10800, chauffeurs_habituels: [] },
              { id: 't2', nom: 'Tournée Sud', points_actifs: 6, duree_estimee_s: 9000, chauffeurs_habituels: [] },
            ],
          });
          return;
        }
        if (action === 'users.list') {
          await fulfill({
            users: [
              { id: 'u1', nom: 'Karim Benali', role: 'chauffeur', actif: true },
              { id: 'u2', nom: 'Mehdi Rossi', role: 'chauffeur', actif: true },
              { id: 'adm1', nom: 'Admin Test', role: 'admin', actif: true },
            ],
          });
          return;
        }
        if (action === 'planning.modifier') {
          appelsModifier.push(body);
          // Déplacer l'affectation dans le mock serveur.
          let trouvee = null;
          for (const jour of Object.keys(affectations)) {
            const idx = affectations[jour].findIndex((a) => a.id === body.affectation_id);
            if (idx >= 0) {
              trouvee = affectations[jour].splice(idx, 1)[0];
            }
          }
          if (trouvee) {
            const chNom = body.chauffeur_id === 'u2' ? 'Mehdi Rossi' : 'Karim Benali';
            trouvee = {
              ...trouvee,
              chauffeur_id: body.chauffeur_id,
              chauffeur_nom: chNom,
              depart_prevu: body.depart_prevu,
            };
            affectations[body.date] = affectations[body.date] ?? [];
            affectations[body.date].push(trouvee);
          }
          await fulfill({ affectation: { ...trouvee, date: body.date }, conflit: null });
          return;
        }
        await fulfill({});
      });

      await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#tourtypes-screen:not([hidden])', { timeout: 20000 });
      await page.locator('#lg-dock .di[data-cle="planning"]').click();
      await page.waitForSelector('#planning-screen:not([hidden]) .planning-row__who', { timeout: 20000 });

      // 1. Ouvrir « Modifier la tournée » en touchant l'affectation de Karim B.
      await page.locator('#planning-screen .planning-row__who', { hasText: 'Karim B.' }).first().click();
      await page.waitForSelector('#affectation-screen:not([hidden])', { timeout: 10000 });
      await page.waitForSelector('#affectation-screen .affecter-mod-gc', { timeout: 10000 });

      check(
        'modale : titre « Modifier la tournée » et Enregistrer désactivé initialement',
        (await page.locator('#affecter-ttl').textContent()) === 'Modifier la tournée'
          && (await page.locator('#affectation-screen .affecter-submit').isDisabled()) === true
      );
      check(
        'modale : nom de la tournée en haut',
        (await page.locator('#affectation-screen .affecter-date').textContent()) === 'Tournée Nord'
      );

      // 2. Modifier la date → Enregistrer s'active → valider.
      await page.locator('#affectation-date').evaluate((el, val) => {
        el.value = val;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, cibleValide);
      await page.waitForFunction(
        () => !document.querySelector('#affectation-screen .affecter-submit')?.disabled,
        null,
        { timeout: 5000 }
      );
      await page.locator('#affectation-screen .affecter-submit').click();
      await page.waitForFunction(() => document.querySelector('#affectation-screen')?.hidden === true, null, { timeout: 10000 });

      check(
        'date modifiée : appel planning.modifier avec nouvelle date',
        appelsModifier.length === 1 && appelsModifier[0].date === cibleValide && appelsModifier[0].affectation_id === 'aff-1',
        JSON.stringify(appelsModifier[0])
      );

      // Vérifier que Tournée Nord n'est plus dans aujourd'hui (sans chauffeur) mais bien dans cibleValide !
      if (jourSem === 0) {
        await page.locator('#planning-screen button[aria-label="Semaine suivante"]').click();
        await page.waitForSelector(`#planning-screen .day[data-date="${cibleValide}"]`, { timeout: 5000 });
      }
      await page.locator(`#planning-screen .day[data-date="${cibleValide}"]`).click();
      await page.waitForTimeout(200);
      const presentSurNouveauJour = await page.locator('#planning-screen .planning-row__who', { hasText: 'Karim B.' }).count();
      check('date modifiée : la carte apparaît sur le nouveau jour', presentSurNouveauJour >= 1);

      // 3. Ouvrir à nouveau sur le nouveau jour, ouvrir la liste des chauffeurs (mention A déjà Tournée Sud · 06:30), changer vers Mehdi Rossi.
      await page.locator('#planning-screen .planning-row__who', { hasText: 'Karim B.' }).first().click();
      await page.waitForSelector('#affectation-screen .affecter-mod-driver-btn', { timeout: 10000 });
      await page.locator('#affectation-screen .affecter-mod-driver-btn').click();
      await page.waitForSelector('#affectation-screen .affecter-mod-drivers', { timeout: 5000 });

      const texteMehdi = await page.locator('#affectation-screen .affecter-mod-drivers .opt', { hasText: 'Mehdi R.' }).textContent();
      check(
        'chauffeur occupé : mention « A déjà Tournée Sud · 06:30 » affichée',
        Boolean(texteMehdi?.includes('A déjà Tournée Sud · 06:30')),
        texteMehdi ?? ''
      );

      await page.locator('#affectation-screen .affecter-mod-drivers .opt', { hasText: 'Mehdi R.' }).click();
      await page.locator('#affectation-screen .affecter-submit').click();
      await page.waitForFunction(() => document.querySelector('#affectation-screen')?.hidden === true, null, { timeout: 10000 });

      await page.waitForSelector('#bureau-root .lg-notification', { timeout: 5000 });
      const notifText = await page.locator('#bureau-root .lg-notification').textContent();
      const nbMehdi = await page.locator('#planning-screen .planning-row__who', { hasText: 'Mehdi R.' }).count();
      check(
        'chauffeur modifié : carte mise à jour + notification « Karim et Mehdi prévenus »',
        appelsModifier.length === 2 && appelsModifier[1].chauffeur_id === 'u2' && nbMehdi >= 2 && Boolean(notifText?.includes('Karim et Mehdi prévenus')),
        `nbMehdi=${nbMehdi}, notif=${notifText}`
      );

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
