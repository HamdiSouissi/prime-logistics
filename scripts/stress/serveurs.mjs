#!/usr/bin/env node
// Serveurs ISOLÉS du stress test : un Apache (mod_php) et un MySQL à nous, sur des ports dédiés.
// Aucun fichier de Laragon n'est modifié (ses processus ne sont jamais touchés non plus).
//   node scripts/stress/serveurs.mjs demarrer --profil=libre|mutualise [--debit=1]
//   node scripts/stress/serveurs.mjs arreter | etat | isolement
// Profil « libre »    : réglages Laragon par défaut (Apache winnt 64 threads, PHP memory 512M / 36000 s, 151 connexions).
// Profil « mutualise » : HYPOTHÈSES IONOS — 8 requêtes PHP simultanées, memory_limit 256M, 60 s, 20 connexions MySQL.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

export const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RUNTIME = path.join(RACINE, 'scripts', 'stress', 'runtime');
const LARAGON = 'C:/laragon';
const APACHE = `${LARAGON}/bin/apache/httpd-2.4.69-261002-Win64-VS18`;
const PHP = `${LARAGON}/bin/php/php-8.3.36-Win32-vs16-x64`;
const MYSQL = `${LARAGON}/bin/mysql/mysql-8.4.3-winx64`;
export const PORT_WEB = 8090;
export const PORT_DB = 3399;
export const PORT_STUB = 8099;
const p = (...a) => path.join(RUNTIME, ...a).replace(/\\/g, '/');

const PROFILS = {
  libre: { threads: 64, keepalive: 'On', memory: '512M', exec: '36000', maxConn: 151 },
  mutualise: { threads: 8, keepalive: 'Off', memory: '256M', exec: '60', maxConn: 20 },
};

export function lirePids() {
  try { return JSON.parse(fs.readFileSync(p('pids.json'), 'utf8')); } catch { return {}; }
}
function ecrirePids(o) { fs.writeFileSync(p('pids.json'), JSON.stringify(o)); }
const vivant = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function portOuvert(port) {
  return new Promise((res) => { const s = net.connect(port, '127.0.0.1'); s.on('connect', () => { s.destroy(); res(true); }); s.on('error', () => res(false)); });
}

function ecrireConfigs(profil, debit) {
  const c = PROFILS[profil];
  fs.mkdirSync(p('logs'), { recursive: true });
  fs.mkdirSync(p('tmp'), { recursive: true });
  // php.ini : copie du php.ini Laragon (lecture seule) + surcharges en fin de fichier.
  const ini = fs.readFileSync(`${PHP}/php.ini`, 'utf8');
  fs.writeFileSync(p('php.ini'), `${ini}\n; ---- stress test (${profil}) ----\nmemory_limit=${c.memory}\nmax_execution_time=${c.exec}\nlog_errors=On\nerror_log="${p('logs/php-erreurs.log')}"\ndisplay_errors=Off\nauto_prepend_file="${path.join(RACINE, 'scripts', 'stress', 'prepend-mesure.php').replace(/\\/g, '/')}"\nsys_temp_dir="${p('tmp')}"\nupload_tmp_dir="${p('tmp')}"\n`);
  const modules = ['access_compat', 'authz_core', 'authz_host', 'filter', 'mime', 'log_config', 'alias', 'dir', 'rewrite', 'env', 'headers', 'setenvif', 'autoindex']
    .map((m) => `LoadModule ${m}_module modules/mod_${m}.so`).join('\n');
  fs.writeFileSync(p('httpd.conf'), `ServerRoot "${APACHE}"
Listen 127.0.0.1:${PORT_WEB}
ServerName 127.0.0.1:${PORT_WEB}
PidFile "${p('logs/httpd.pid')}"
ErrorLog "${p('logs/apache-erreurs.log')}"
LogLevel warn
${modules}
LoadFile "${PHP}/libcrypto-3-x64.dll"
LoadFile "${PHP}/libssl-3-x64.dll"
LoadModule php_module "${PHP}/php8apache2_4.dll"
PHPIniDir "${p('')}"
AddType application/x-httpd-php .php
TypesConfig conf/mime.types
<IfModule mpm_winnt_module>
    ThreadStackSize 8388608
    ThreadsPerChild ${c.threads}
</IfModule>
KeepAlive ${c.keepalive}
KeepAliveTimeout 5
Timeout 120
<Directory />
    AllowOverride None
    Require all denied
</Directory>
DocumentRoot "${RACINE.replace(/\\/g, '/')}/public"
<Directory "${RACINE.replace(/\\/g, '/')}/public">
    AllowOverride All
    Require all granted
</Directory>
DirectoryIndex index.php
# Le dépôt est servi en HTTP local : on annonce HTTPS comme le ferait le frontal IONOS (évite la redirection 301).
RequestHeader set X-Forwarded-Proto "https" early
SetEnv PRIME_LOGISTICS_CONFIG "${p('config-stress.php')}"
${debit ? `CustomLog "${p('logs/acces.log')}" "%t %m %U %q %>s %b %D"` : ''}
`);
  fs.writeFileSync(p('my.ini'), `[mysqld]
basedir="${MYSQL}"
datadir="${p('mysql-data')}"
port=${PORT_DB}
bind-address=127.0.0.1
mysqlx=OFF
max_connections=${c.maxConn}
max_allowed_packet=512M
thread_cache_size=8
table_open_cache=256
explicit_defaults_for_timestamp=1
log-error="${p('logs/mysql-erreurs.log')}"
pid-file="${p('logs/mysqld.pid')}"
slow_query_log=1
long_query_time=0.25
log_output=FILE
slow_query_log_file="${p('logs/mysql-lent.log')}"
`);
}

function phpExport(v) {
  if (v && typeof v === 'object') return '[' + Object.entries(v).map(([k, x]) => `'${k}' => ${phpExport(x)}`).join(', ') + ']';
  return typeof v === 'string' ? `'${v}'` : String(v);
}

const LIMITES_RELEVEES = { default_read: 1000000, default_write: 1000000, auth: { login: 1000000, logout: 1000000, login_compte: 1000000 }, geocode: 1000000, 'reverse-geocode': 1000000, autocomplete: 1000000, search_addresses: 1000000, resolve_address: 1000000, scan_address: 1000000, optimize: 1000000, predict: 1000000, route: 1000000, 'route.legs': 1000000, tours: { position: 1000000 }, repartition: { disponibles: 1000000, calculer: 1000000, evaluer: 1000000, affecter: 1000000 }, ai: 1000000, 'parse-addresses': 1000000, summary: 1000000 };
// Limites de config.example.php (étape 5), recopiées telles quelles.
const LIMITES_EXEMPLE = { default_read: 240, default_write: 60, auth: { login: 20, logout: 30 }, geocode: 30, 'reverse-geocode': 20, autocomplete: 30, search_addresses: 30, resolve_address: 20, scan_address: 10, optimize: 10, predict: 10, route: 20, tours: { position: 10 }, meteo: { depot: 20 }, repartition: { disponibles: 10, calculer: 10, evaluer: 10, affecter: 5 }, ai: 10, 'parse-addresses': 10, summary: 10 };

function ecrireConfigApp(limites) {
  // Configuration de test : AUCUNE clé réelle, bouchons locaux, limites relevables (jamais config.example.php).
  const stub = `http://127.0.0.1:${PORT_STUB}`;
  const rl = limites === 'exemple' ? LIMITES_EXEMPLE : LIMITES_RELEVEES;
  const rate = rl ? `'rate_limit' => ${phpExport(rl)},` : '';
  fs.writeFileSync(p('config-stress.php'), `<?php
return [
    'app' => ['env' => 'prod', 'allowed_origins' => ['http://127.0.0.1:${PORT_WEB}'], 'allow_test_tunnels' => false,
        'trust_proxy_headers' => true, 'public_url' => '', 'timezone' => 'Europe/Paris'],
    'nominatim' => ['base_url' => '${stub}/nominatim', 'global_min_interval_s' => 0.0],
    'photon' => ['base_url' => '${stub}/photon', 'global_min_interval_s' => 0.0],
    'osrm' => ['base_urls' => ['${stub}/osrm'], 'base_url' => '${stub}/osrm', 'global_min_interval_s' => 0.0],
    'ign' => ['base_url' => '${stub}/ign', 'api_key' => ''],
    'traffic' => ['provider' => 'none', 'tomtom_key' => ''],
    'push' => ['enabled' => false],
    'ai' => ['enabled' => false, 'providers' => [], 'groq' => ['api_key' => ''], 'gemini' => ['api_key' => '']],
    'meteo' => ['openweathermap_key' => ''],
    'map' => ['api_key' => '', 'tiles_url' => '${stub}/tuile/{z}/{x}/{y}.png', 'fallback_url' => '${stub}/tuile/{z}/{x}/{y}.png'],
    'perf' => ['journal_lenteurs' => true],
    ${rate}
    'db' => ['host' => '127.0.0.1', 'port' => ${PORT_DB}, 'name' => 'prime_stress', 'user' => 'root', 'password' => ''],
];
`);
}

async function demarrer(profil, debit, limites = 'relevees') {
  if (!PROFILS[profil]) throw new Error('profil inconnu');
  await arreter(true);
  ecrireConfigs(profil, debit);
  ecrireConfigApp(limites);
  const pids = {};
  // MySQL : initialisation unique du dossier de données (sans mot de passe, local uniquement).
  if (!fs.existsSync(p('mysql-data/mysql'))) {
    console.log('Initialisation de MySQL (une fois)…');
    const r = spawnSync(`${MYSQL}/bin/mysqld.exe`, [`--defaults-file=${p('my.ini')}`, '--initialize-insecure', '--console'], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('initialisation MySQL : ' + (r.stderr || r.stdout).slice(-500));
  }
  const my = spawn(`${MYSQL}/bin/mysqld.exe`, [`--defaults-file=${p('my.ini')}`], { detached: true, stdio: 'ignore', windowsHide: true });
  my.unref(); pids.mysql = my.pid;
  for (let i = 0; i < 60 && !(await portOuvert(PORT_DB)); i++) await dormir(500);
  if (!(await portOuvert(PORT_DB))) throw new Error('MySQL ne répond pas (voir runtime/logs/mysql-erreurs.log)');
  const ap = spawn(`${APACHE}/bin/httpd.exe`, ['-f', p('httpd.conf')], { detached: true, stdio: 'ignore', windowsHide: true });
  ap.unref(); pids.apache = ap.pid;
  for (let i = 0; i < 40 && !(await portOuvert(PORT_WEB)); i++) await dormir(500);
  if (!(await portOuvert(PORT_WEB))) throw new Error('Apache ne répond pas (voir runtime/logs/apache-erreurs.log)');
  ecrirePids(pids);
  fs.writeFileSync(p('profil.txt'), profil + ' / limites ' + limites);
  console.log(`Profil « ${profil} » : Apache http://127.0.0.1:${PORT_WEB} (PID ${pids.apache}), MySQL :${PORT_DB} (PID ${pids.mysql}).`);
}

export async function arreter(silencieux = false) {
  const pids = lirePids();
  for (const [nom, pid] of Object.entries(pids)) {
    if (pid && vivant(pid)) {
      if (nom === 'mysql') {
        // Arrêt propre de MySQL (évite la récupération au redémarrage), sinon repli sur taskkill.
        spawnSync(`${MYSQL}/bin/mysqladmin.exe`, ['-uroot', '-h127.0.0.1', `-P${PORT_DB}`, 'shutdown'], { timeout: 30000 });
        for (let i = 0; i < 30 && vivant(pid); i++) await dormir(500);
      }
      if (vivant(pid)) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']);
      if (!silencieux) console.log(`Arrêt ${nom} (PID ${pid})`);
    }
  }
  try { fs.unlinkSync(p('pids.json')); } catch { /* absent */ }
}

function isolement() {
  // Aucune connexion sortante non locale ne doit exister pour les processus que nous avons lancés.
  const pids = Object.values(lirePids()).map(String);
  const sortie = execFileSync('netstat', ['-ano'], { encoding: 'utf8' });
  const arbre = new Set(pids);
  try {
    const l = execFileSync('wmic', ['process', 'get', 'processid,parentprocessid'], { encoding: 'utf8' });
    for (const m of l.matchAll(/(\d+)\s+(\d+)/g)) if (arbre.has(m[1])) arbre.add(m[2]);
  } catch { /* wmic absent */ }
  const suspects = sortie.split('\n').filter((l) => /ESTABLISHED|SYN_SENT/.test(l)).filter((l) => {
    const c = l.trim().split(/\s+/); const pid = c[c.length - 1]; const dist = c[2] || '';
    return arbre.has(pid) && !/^(127\.|\[::1\]|0\.0\.0\.0|\[::\])/.test(dist);
  });
  return suspects;
}

const [, , cmd, ...reste] = process.argv;
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = Object.fromEntries(reste.map((a) => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? true] : [a, true]; }));
  if (cmd === 'demarrer') await demarrer(String(args.profil || 'libre'), Boolean(args.debit), String(args.limites || 'relevees'));
  else if (cmd === 'arreter') await arreter();
  else if (cmd === 'etat') {
    const pids = lirePids();
    console.log(JSON.stringify({ profil: fs.existsSync(p('profil.txt')) ? fs.readFileSync(p('profil.txt'), 'utf8') : null, pids, web: await portOuvert(PORT_WEB), db: await portOuvert(PORT_DB) }));
  } else if (cmd === 'isolement') {
    const s = isolement();
    console.log(s.length === 0 ? 'ISOLEMENT OK : aucune connexion sortante non locale.' : 'ALERTE :\n' + s.join('\n'));
    process.exit(s.length === 0 ? 0 : 2);
  } else { console.error('Usage : demarrer --profil=libre|mutualise | arreter | etat | isolement'); process.exit(1); }
}
