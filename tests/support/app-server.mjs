// Démarre le serveur local avant les tests navigateur s'il n'est pas déjà lancé.
// Un serveur existant (Laragon, IONOS local) est réutilisé et jamais arrêté.

import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Origine déjà autorisée par config/config.php : l'IP Wi-Fi locale évite le port 8000
// de 127.0.0.1 (occupé par un serveur étranger). PRIME_APP_URL permet de la remplacer,
// sans jamais modifier le fichier de configuration. Les suites qui utilisent la Cache API
// (touch-sheet.test.mjs) doivent exporter PRIME_APP_URL=http://127.0.0.1:<port libre>/ :
// 127.0.0.1 est une origine sûre, contrairement à l'IP Wi-Fi, et ce serveur démarre ici.
const APP_URL = process.env.PRIME_APP_URL || 'http://192.168.0.33:8000/';
const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WAIT_MS = 20000;

/** PHP peut être absent du PATH des sous-processus Node : le résoudre avant spawn. */
function phpExecutable() {
  const exe = process.platform === 'win32' ? 'php.exe' : 'php';
  if (process.env.PRIME_PHP && existsSync(process.env.PRIME_PHP)) return process.env.PRIME_PHP;
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    const candidate = resolve(dir, exe);
    if (existsSync(candidate)) return candidate;
  }
  const laragon = resolve(PROJECT_ROOT, '..', '..', 'bin', 'php');
  if (existsSync(laragon)) {
    const versions = readdirSync(laragon).filter((name) => /^php-\d/.test(name)).sort().reverse();
    for (const version of versions) {
      const candidate = resolve(laragon, version, exe);
      if (existsSync(candidate)) return candidate;
    }
  }
  throw new Error('PHP introuvable : définir PRIME_PHP avec le chemin de php.exe (spawn « php » => ENOENT).');
}

async function responds() {
  try {
    const response = await fetch(APP_URL, { signal: AbortSignal.timeout(1500) });
    if (!response.ok) return false;
    return /id="app-loader"|Prime Logistics/.test(await response.text());
  } catch {
    return false;
  }
}

async function waitForServer(deadline) {
  while (Date.now() < deadline) {
    if (await responds()) return true;
    await new Promise((done) => setTimeout(done, 250));
  }

  return responds();
}

if (!(await responds())) {
  const target = new URL(APP_URL);
  const host = target.hostname === '0.0.0.0' ? '127.0.0.1' : target.hostname;
  const port = target.port || (target.protocol === 'https:' ? '443' : '80');
  // Un test concurrent peut déjà occuper le port : on attend alors sa disponibilité.
  const child = spawn(phpExecutable(), ['-S', `${host}:${port}`, '-t', resolve(PROJECT_ROOT, 'public')], {
    cwd: PROJECT_ROOT,
    stdio: 'ignore',
    windowsHide: true,
  });
  let spawnError = null;
  child.on('error', (error) => { spawnError = error; });
  // Le serveur ne doit pas retenir le processus de test une fois les assertions finies.
  child.unref();

  const deadline = Date.now() + WAIT_MS;
  while (spawnError === null && Date.now() < deadline && child.exitCode === null && !(await responds())) {
    await new Promise((done) => setTimeout(done, 250));
  }

  if (spawnError !== null) {
    throw new Error(`Serveur de test indisponible : ${APP_URL} (${spawnError.message})`);
  }
  if (!(await waitForServer(deadline))) {
    if (!child.killed) child.kill();
    throw new Error(`Serveur de test indisponible : ${APP_URL}${spawnError ? ` (${spawnError.message})` : ''}`);
  }

  // Seul le serveur lancé ici est arrêté, jamais celui de l'utilisateur.
  const stop = () => {
    if (!child.killed) child.kill();
  };
  process.once('exit', stop);
  process.once('SIGINT', () => { stop(); process.exit(130); });
  process.once('SIGTERM', () => { stop(); process.exit(143); });
}
