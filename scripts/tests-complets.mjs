// Passe complète des tests : toutes les suites PHP (tests/*Test.php) puis toutes les suites JS
// (tests/*.test.mjs). Les suites archivées (tests/archive/) ne sont jamais lancées.
// Chaque suite a un délai maximum : une suite bloquée est arrêtée et notée « BLOQUÉE »,
// la passe continue. Résumé : tests/output/tests-complets.txt
//
// Usage : node scripts/tests-complets.mjs [--php] [--js] [--delai=240] [nom-de-suite…]

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TESTS = join(RACINE, 'tests');
const SORTIE = join(TESTS, 'output');
const WINDOWS = process.platform === 'win32';
const PORT = 8011;

const args = process.argv.slice(2);
const delaiS = Number(args.find((a) => a.startsWith('--delai='))?.split('=')[1] ?? 240);
const seulementPhp = args.includes('--php');
const seulementJs = args.includes('--js');
const filtres = args.filter((a) => !a.startsWith('--'));
const retenue = (nom) => filtres.length === 0 || filtres.some((f) => nom.includes(f));

const suitesPhp = seulementJs ? [] : readdirSync(TESTS).filter((f) => /Test\.php$/.test(f) && retenue(f)).sort();
const suitesJs = seulementPhp ? [] : readdirSync(TESTS).filter((f) => /\.test\.mjs$/.test(f) && retenue(f)).sort();

function tuer(enfant) {
  if (enfant.exitCode !== null || enfant.killed) return;
  if (WINDOWS) spawn('taskkill', ['/pid', String(enfant.pid), '/T', '/F'], { stdio: 'ignore' });
  else { try { process.kill(-enfant.pid, 'SIGKILL'); } catch { enfant.kill('SIGKILL'); } }
}

function lancer(commande, params, env = {}) {
  return new Promise((res) => {
    const debut = Date.now();
    let texte = '';
    const enfant = spawn(commande, params, {
      cwd: RACINE, env: { ...process.env, ...env }, detached: !WINDOWS, windowsHide: true,
    });
    enfant.stdout.on('data', (d) => { texte += d; });
    enfant.stderr.on('data', (d) => { texte += d; });
    let bloquee = false;
    const minuteur = setTimeout(() => { bloquee = true; tuer(enfant); }, delaiS * 1000);
    enfant.on('close', (code) => {
      clearTimeout(minuteur);
      res({ code, bloquee, texte, duree: Math.round((Date.now() - debut) / 1000) });
    });
    enfant.on('error', (e) => {
      clearTimeout(minuteur);
      res({ code: -1, bloquee: false, texte: String(e), duree: 0 });
    });
  });
}

function bilan(texte) {
  const lignes = texte.trim().split(/\r?\n/).filter(Boolean);
  return (lignes.at(-1) ?? '').slice(0, 140);
}

async function main() {
  mkdirSync(SORTIE, { recursive: true });
  const resultats = [];
  const noter = (type, nom, r) => {
    const etat = r.bloquee ? 'BLOQUÉE' : r.code === 0 ? 'OK' : 'ÉCHEC';
    const ligne = `${etat.padEnd(8)} ${type} ${nom} (${r.duree} s) — ${r.bloquee ? `arrêtée après ${delaiS} s` : bilan(r.texte)}`;
    console.log(ligne);
    resultats.push({ etat, ligne });
    writeFileSync(join(SORTIE, `tests-complets-${nom}.log`), r.texte);
  };

  for (const f of suitesPhp) noter('PHP', f, await lancer('php', [join('tests', f)]));

  if (suitesJs.length > 0) {
    // Serveur de test sans base (docs/TESTS.md) ; les suites qui ont besoin d'une base lancent le leur.
    const config = join(TESTS, 'support', 'config-sans-db.php');
    const serveur = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', 'public'], {
      cwd: RACINE, env: { ...process.env, PRIME_LOGISTICS_CONFIG: config },
      stdio: 'ignore', detached: !WINDOWS, windowsHide: true,
    });
    await new Promise((r) => setTimeout(r, 1500));
    try {
      for (const f of suitesJs) {
        noter('JS ', f, await lancer(process.execPath, [join('tests', f)], { PRIME_APP_URL: `http://127.0.0.1:${PORT}/` }));
      }
    } finally {
      tuer(serveur);
    }
  }

  const compte = (e) => resultats.filter((r) => r.etat === e).length;
  const resume = `${resultats.length} suites : ${compte('OK')} OK, ${compte('ÉCHEC')} en échec, ${compte('BLOQUÉE')} bloquée(s)`;
  console.log(`\n${resume}`);
  writeFileSync(join(SORTIE, 'tests-complets.txt'), `${resultats.map((r) => r.ligne).join('\n')}\n\n${resume}\n`);
  if (existsSync(join(TESTS, 'archive'))) console.log('Suites archivées (tests/archive/) : non lancées.');
  process.exitCode = compte('OK') === resultats.length ? 0 : 1;
}

main();
