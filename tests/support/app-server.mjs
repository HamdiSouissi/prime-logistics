// Démarre le serveur local avant les tests navigateur s'il n'est pas déjà lancé.
// Un serveur existant (Laragon, IONOS local) est réutilisé et jamais arrêté.

import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_URL = process.env.PRIME_APP_URL || 'http://localhost:8000/';
const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WAIT_MS = 20000;

async function responds() {
  try {
    const response = await fetch(APP_URL, { signal: AbortSignal.timeout(1500) });
    return response.ok;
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
  const child = spawn('php', ['-S', `${host}:${port}`, '-t', resolve(PROJECT_ROOT, 'public')], {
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
