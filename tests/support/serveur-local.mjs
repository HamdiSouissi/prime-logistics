// Serveur PHP avec le routeur de développement, sur un port libre et sans base.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { phpExecutable, PROJECT_ROOT } from './maquette-env.mjs';

export async function demarrerServeurLocal() {
  const port = await new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port: libre } = s.address();
      s.close(() => ok(libre));
    });
  });
  const php = spawn(phpExecutable(), ['-S', `127.0.0.1:${port}`, '-t', 'public', 'scripts/serveur-local.php'], {
    cwd: PROJECT_ROOT, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, PRIME_LOGISTICS_CONFIG: resolve(PROJECT_ROOT, 'tests', 'support', 'config-inscription.php') },
  });
  for (let essai = 0; essai < 50; essai += 1) {
    try {
      await fetch(`http://127.0.0.1:${port}/ping.txt`);
      return { port, url: `http://127.0.0.1:${port}/`, arreter: () => php.kill() };
    } catch {
      await new Promise((ok) => setTimeout(ok, 100));
    }
  }
  php.kill();
  throw new Error('Serveur PHP muet');
}
