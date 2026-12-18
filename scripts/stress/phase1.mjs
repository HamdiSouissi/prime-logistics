#!/usr/bin/env node
// Pilote la phase 1 : pour chaque palier, (re)charge la fixture, relève la taille de la base, puis lance l'étape 2 dans
// les deux profils serveur. Usage : node scripts/stress/phase1.mjs --paliers=M,L,XL [--sans-setup=S] [--profils=libre,mutualise]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { RACINE } from './serveurs.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const paliers = String(args.paliers || 'M').split(',');
const profils = String(args.profils || 'libre,mutualise').split(',');
const sansSetup = new Set(String(args['sans-setup'] || '').split(',').filter(Boolean));
const run = (cmd, a, opt = {}) => spawnSync(cmd, a, { cwd: RACINE, stdio: 'inherit', ...opt });
const horodatage = () => new Date().toLocaleTimeString('fr-FR');
for (const palier of paliers) {
  if (!sansSetup.has(palier)) {
    run('node', ['scripts/stress/serveurs.mjs', 'demarrer', '--profil=libre']);
    console.log(`[${horodatage()}] fixture ${palier}…`);
    run('php', ['tests/support/stress-fixture.php', 'setup', `--palier=${palier}`]);
  }
  const t = spawnSync('php', ['tests/support/stress-fixture.php', 'taille'], { cwd: RACINE, encoding: 'utf8', maxBuffer: 1 << 26 });
  fs.writeFileSync(path.join(RACINE, 'scripts/stress/resultats', `taille-${palier}.json`), t.stdout);
  for (const profil of profils) {
    run('node', ['scripts/stress/serveurs.mjs', 'demarrer', `--profil=${profil}`]);
    run('node', ['scripts/stress/serveurs.mjs', 'isolement']);
    console.log(`[${horodatage()}] étape 2 ${palier} / ${profil}`);
    run('node', ['scripts/stress/etape2-api.mjs', `--palier=${palier}`, `--profil=${profil}`]);
  }
}
console.log(`[${horodatage()}] phase 1 : terminé`);
