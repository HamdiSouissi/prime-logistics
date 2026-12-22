// Routeur de développement (scripts/serveur-local.php) : adresses sans « .php », fichiers
// existants servis normalement, rien hors de public/. Exécution : node tests/serveur-local.test.mjs
import { get } from 'node:http';
import { demarrerServeurLocal } from './support/serveur-local.mjs';

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK' : 'ÉCHEC'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
}

const { port, arreter } = await demarrerServeurLocal();
// http.get envoie le chemin tel quel : fetch effacerait les « .. » avant l'envoi.
const lire = (path) => new Promise((ok, ko) => {
  get({ host: '127.0.0.1', port, path }, (r) => {
    let corps = '';
    r.on('data', (d) => { corps += d; });
    r.on('end', () => ok({ statut: r.statusCode, type: r.headers['content-type'] ?? '', corps }));
  }).on('error', ko);
});

try {
  for (const chemin of ['/inscription', '/inscription/', '/inscription?forfait=pro']) {
    check(`${chemin} : page d'inscription`, (await lire(chemin)).corps.includes('<title>Créer un compte entreprise'));
  }
  check('/nouveau-mot-de-passe : sa page', (await lire('/nouveau-mot-de-passe')).corps.includes('<title>Nouveau mot de passe'));
  check('/ : la connexion', (await lire('/')).corps.includes('<title>Prime Logistics — Tournées'));
  const css = await lire('/assets/css/public.css?v=1');
  check('fichier existant servi avec son type', css.statut === 200 && css.type.startsWith('text/css') && css.corps.includes('.in-root'));
  for (const chemin of ['/../README.md', '/%2e%2e/README.md', '/assets/..%2f..%2fREADME.md', '/..%5cREADME.md', '/assets/../../src/bootstrap.php']) {
    const r = await lire(chemin);
    check(`${chemin} : refusé`, r.statut === 404 && !r.corps.includes('Prime Logistics') && !r.corps.includes('declare('), `statut ${r.statut}`);
  }
} finally {
  arreter();
}
console.log(failures === 0 ? 'Tout est bon.' : `${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
