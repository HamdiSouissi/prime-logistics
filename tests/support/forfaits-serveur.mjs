// Serveur et navigateur partagés par les contrôles d'écran des forfaits (base de TEST).
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { phpExecutable, PROJECT_ROOT } from './maquette-env.mjs';

export async function demarrerFixture() {
  const php = spawn(phpExecutable(), [resolve(PROJECT_ROOT, 'tests', 'support', 'forfaits-fixture.php')], { cwd: PROJECT_ROOT, windowsHide: true });
  let texte = '';
  const donnees = await new Promise((ok, ko) => {
    const delai = setTimeout(() => ko(new Error(`Fixture muette : ${texte.slice(-500)}`)), 90000);
    php.stdout.on('data', (d) => {
      texte += d;
      const ligne = texte.split('\n').find((l) => l.startsWith('{"url"'));
      if (ligne && texte.includes(`${ligne}\n`)) {
        clearTimeout(delai);
        ok(JSON.parse(ligne));
      }
    });
    php.on('exit', () => { clearTimeout(delai); ko(new Error(`Fixture arrêtée : ${texte.slice(-500)}`)); });
  });
  const arreter = () => new Promise((ok) => {
    php.on('exit', ok);
    php.stdin.end('\n');
    setTimeout(() => { php.kill(); ok(); }, 15000).unref();
  });

  return { donnees, arreter };
}

/** Ouvre l'application pour un compte, dans un contexte neuf ; aucune requête externe. */
export async function ouvrir(navigateur, url, email, { mobile = false, chemin = '' } = {}) {
  const contexte = await navigateur.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
    serviceWorkers: 'block', locale: 'fr-FR', timezoneId: 'Europe/Paris',
  });
  await contexte.route((u) => u.hostname !== '127.0.0.1', (route) => route.abort());
  const page = await contexte.newPage();
  page.erreurs = [];
  page.on('pageerror', (e) => page.erreurs.push(e.message));
  await page.goto(url);
  if (email) {
    const statut = await page.evaluate(async (adresse) => {
      const r = await fetch('api/?action=auth.login', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PrimeLogistics' },
        body: JSON.stringify({ email: adresse, password: 'MotDePasse-1234' }),
      });
      return r.status;
    }, email);
    if (statut !== 200) throw new Error(`Connexion ${email} : ${statut}`);
    await page.goto(url + chemin);
  }
  await page.waitForTimeout(2500);

  return { page, contexte };
}
