// Helper partagé Playwright pour les suites des 8 types de livraison (lots 3, 4 et 6).
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { phpExecutable, PROJECT_ROOT } from './maquette-env.mjs';

export async function demarrerActivite(activite, port) {
  const php = spawn(phpExecutable(), [
    resolve(PROJECT_ROOT, 'tests', 'support', 'activite-fixture.php'),
    activite,
    String(port),
  ], { cwd: PROJECT_ROOT, windowsHide: true });

  let texte = '';
  const donnees = await new Promise((ok, ko) => {
    const delai = setTimeout(() => ko(new Error(`Fixture ${activite} muette : ${texte.slice(-500)}`)), 90000);
    php.stdout.on('data', (d) => {
      texte += d;
      const ligne = texte.split('\n').find((l) => l.startsWith('{"url"'));
      if (ligne && texte.includes(`${ligne}\n`)) {
        clearTimeout(delai);
        ok(JSON.parse(ligne));
      }
    });
    php.on('exit', () => { clearTimeout(delai); ko(new Error(`Fixture ${activite} arrêtée : ${texte.slice(-500)}`)); });
  });

  const arreter = () => new Promise((ok) => {
    php.on('exit', ok);
    try { php.stdin.end('\n'); } catch { /* ignore */ }
    setTimeout(() => { try { php.kill(); } catch { /* ignore */ } ok(); }, 10000).unref();
  });

  return { donnees, arreter };
}

export async function ouvrirSession(navigateur, url, email, { width = 1440, height = 900, offline = false } = {}) {
  const contexte = await navigateur.newContext({
    viewport: { width, height },
    serviceWorkers: 'block',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
  });
  await contexte.route((u) => u.hostname !== '127.0.0.1', (route) => route.abort());
  const page = await contexte.newPage();
  page.erreursConsole = [];
  page.on('pageerror', (e) => page.erreursConsole.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const txt = m.text();
      const locUrl = m.location()?.url || '';
      // Ignorer uniquement les ressources externes bloquées, 401 init auth.me, et 503 route.legs (OSRM non démarré en test).
      if (locUrl.includes('action=route.legs') && txt.includes('503')) return;
      if (!/favicon|Failed to load resource: the server responded with a status of 401|net::ERR_/.test(txt)) {
        page.erreursConsole.push(`console.error: ${txt} (${locUrl})`);
      }
    }
  });
  await page.goto(url, { waitUntil: 'load' });
  const statut = await page.evaluate(async (adresse) => {
    const r = await fetch('api/?action=auth.login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PrimeLogistics' },
      body: JSON.stringify({ email: adresse, password: 'MotDePasse-1234' }),
    });
    return r.status;
  }, email);
  if (statut !== 200) throw new Error(`Connexion ${email} échouée : ${statut}`);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(2200);
  if (offline) await contexte.setOffline(true);
  return { page, contexte };
}

/** Vérifie l'absence de texte parasite (`undefined`, `null`, `NaN`, `[object Object]`, `0/0`). */
export async function verifierTextePropre(page, label, check) {
  const res = await page.evaluate(() => {
    const txt = (document.body?.innerText || '').trim();
    const interdits = [];
    for (const [nom, rx] of [
      ['undefined', /\bundefined\b/],
      ['null', /\bnull\b/],
      ['NaN', /\bNaN\b/],
      ['[object Object]', /\[object Object\]/],
      ['0/0', /\b0\/0\b/],
    ]) {
      if (rx.test(txt)) interdits.push(nom);
    }
    const deborde = document.documentElement.scrollWidth > window.innerWidth + 2;
    return { len: txt.length, interdits, deborde, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  check(`${label} : écran non vide`, res.len > 0, `len=${res.len}`);
  check(`${label} : aucun texte parasite (undefined/null/NaN/[object Object]/0/0)`, res.interdits.length === 0, res.interdits.join(', '));
  check(`${label} : pas de débordement horizontal`, !res.deborde, `scrollWidth=${res.sw} > innerWidth=${res.iw}`);
}

/** Exécute le contrôle UI standard bureau (1440×900) + téléphone (390×844) pour une activité. */
export async function controlerActiviteUi({ activite, port, ecranBureau = null, verifierSpecifique = null }) {
  const { chromium } = await import('playwright');
  let checks = 0;
  let failures = 0;
  const check = (label, ok, detail = '') => {
    checks += 1;
    if (!ok) {
      failures += 1;
      console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`);
      return;
    }
    console.log(`OK ${label}`);
  };

  const { donnees, arreter } = await demarrerActivite(activite, port);
  const navigateur = await chromium.launch();
  try {
    check(`${activite} : fixture prête`, Boolean(donnees.url));

    // --- Bureau 1440×900
    const b = await ouvrirSession(navigateur, donnees.url, donnees.admin.email, { width: 1440, height: 900 });
    try {
      await verifierTextePropre(b.page, `${activite} bureau 1440×900`, check);
      if (ecranBureau) {
        await b.page.evaluate(async (sc) => {
          const { setState } = await import('/assets/js/state.js');
          setState({ screen: sc });
        }, ecranBureau);
        await b.page.waitForTimeout(1200);
        await verifierTextePropre(b.page, `${activite} écran ${ecranBureau} 1440×900`, check);
      }
      // Ouvre la fiche bureau réelle si la livraison est créée
      if (donnees.arret_id) {
        await b.page.evaluate(async (id) => {
          const { ouvrirFicheLivraison } = await import('/assets/js/livraison/fiche.js');
          await ouvrirFicheLivraison({ arretId: id });
        }, donnees.arret_id);
        await b.page.waitForTimeout(1200);
        await verifierTextePropre(b.page, `${activite} fiche bureau 1440×900`, check);
      }
      if (verifierSpecifique) {
        await verifierSpecifique({ page: b.page, contexte: b.contexte, donnees, check, vue: 'bureau' });
      }
      check(`${activite} bureau : aucune erreur console`, b.page.erreursConsole.length === 0, b.page.erreursConsole.join(' | '));
    } finally {
      await b.contexte.close();
    }

    // --- Téléphone 390×844
    const m = await ouvrirSession(navigateur, donnees.url, donnees.chauffeur.email, { width: 390, height: 844 });
    try {
      await verifierTextePropre(m.page, `${activite} téléphone 390×844`, check);
      // Fiche téléphone réelle
      if (donnees.arret_id) {
        await m.page.evaluate(async (id) => {
          const { ouvrirFicheLivraison } = await import('/assets/js/livraison/fiche.js');
          await ouvrirFicheLivraison({ arretId: id });
        }, donnees.arret_id);
        await m.page.waitForTimeout(1200);
        await verifierTextePropre(m.page, `${activite} fiche téléphone 390×844`, check);
      }
      if (verifierSpecifique) {
        await verifierSpecifique({ page: m.page, contexte: m.contexte, donnees, check, vue: 'telephone' });
      }
      // Hors ligne + réouverture de la config locale
      await m.contexte.setOffline(true);
      const horsLigne = await m.page.evaluate(async () => {
        const auth = await import('/assets/js/auth.js');
        const cfg = await auth.chargerConfigLivraison();
        return { act: cfg?.activite ?? null, len: (document.body?.innerText || '').trim().length };
      });
      check(`${activite} hors ligne : config en cache lisible`, horsLigne.act === activite && horsLigne.len > 0, JSON.stringify(horsLigne));
      await m.contexte.setOffline(false);
      check(`${activite} téléphone : aucune erreur console`, m.page.erreursConsole.length === 0, m.page.erreursConsole.join(' | '));
    } finally {
      await m.contexte.close();
    }
  } finally {
    await navigateur.close();
    await arreter();
  }

  console.log(`${checks} assertions, ${failures} échec(s)`);
  if (failures > 0) process.exit(1);
}
