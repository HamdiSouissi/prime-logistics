// V1.6 — Suite Playwright E2E réelle sur base `prime_logistics_test` :
// Clique réellement sur chaque bouton M1, M2, M3, M4, M5, M6, M7, M9, M12 et M13,
// et vérifie le résultat à l'écran ET en base MySQL (point dans UNE seule tournée).
// Exécution : node tests/v16-e2e.test.mjs
import { chromium } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PORT = 8058;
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
  console.log(`OK ${label}${detail ? ` — ${detail}` : ''}`);
}

function phpExec(scriptCode) {
  const f = join(tmpdir(), `pl-v16-e2e-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.php`);
  writeFileSync(f, scriptCode, 'utf8');
  try {
    return execFileSync('php', [f], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } finally {
    try { unlinkSync(f); } catch { /* noop */ }
  }
}

// 1. Prépare la base prime_logistics_test + fichier de config serveur
const setupJson = phpExec(`<?php
require 'src/bootstrap.php';
try {
  $root = new PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306)), (string) ($db['user'] ?? 'root'), (string) ($db['password'] ?? ''), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
} catch (Throwable $e) {
  echo json_encode(['skip' => $e->getMessage()]);
  exit(0);
}
$testDb = 'prime_logistics_test';
$root->exec("DROP DATABASE IF EXISTS \`{$testDb}\`");
$root->exec("CREATE DATABASE \`{$testDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306), $testDb), (string) ($db['user'] ?? 'root'), (string) ($db['password'] ?? ''), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$migs = glob('database/migrations/*.sql') ?: [];
sort($migs);
foreach ($migs as $m) $pdo->exec((string) file_get_contents($m));

$today = date('Y-m-d');
$demain = date('Y-m-d', strtotime('+1 day'));
$ent = '11111111-1111-4111-8111-000000000001';
$adm = '11111111-1111-4111-8111-000000000002';
$chA = '11111111-1111-4111-8111-000000000003';
$chB = '11111111-1111-4111-8111-000000000004';
$ttA = '22222222-2222-4222-8222-000000000001';
$ttB = '22222222-2222-4222-8222-000000000002';
$l1  = '33333333-3333-4333-8333-000000000001';
$l2  = '33333333-3333-4333-8333-000000000002';
$l3  = '33333333-3333-4333-8333-000000000003';
$lLibre = '33333333-3333-4333-8333-000000000004';
$affA = '44444444-4444-4444-8444-000000000001';
$affB = '44444444-4444-4444-8444-000000000002';
$affTerm = '44444444-4444-4444-8444-000000000003';
$tourTerm = '55555555-5555-4555-8555-000000000001';
$arretEchec = '66666666-6666-4666-8666-000000000001';

$pdo->prepare("INSERT INTO entreprises (id, nom, depot_label, depot_lat, depot_lng, activite) VALUES (?, 'Prime E2E', 'Dépôt Gerland', 45.73, 4.83, 'produits_frais')")->execute([$ent]);
$insU = $pdo->prepare("INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)");
$insU->execute([$adm, $ent, 'Admin E2E', 'admin.e2e@test.fr', password_hash('SecretAdmin1', PASSWORD_DEFAULT), 'admin']);
$insU->execute([$chA, $ent, 'Karim E2E', 'karim.e2e@test.fr', password_hash('SecretChauf1', PASSWORD_DEFAULT), 'chauffeur']);
$insU->execute([$chB, $ent, 'Sami E2E', 'sami.e2e@test.fr', password_hash('SecretChauf2', PASSWORD_DEFAULT), 'chauffeur']);

$insL = $pdo->prepare("INSERT INTO lieux (id, entreprise_id, nom, numero, adresse, lat, lng, type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
$insL->execute([$l1, $ent, 'Magasin Un', 'M1', '10 Rue de la République, 69007 Lyon', 45.764, 4.835, 'magasin']);
$insL->execute([$l2, $ent, 'Magasin Deux', 'M2', '20 Cours Lafayette, 69003 Lyon', 45.763, 4.855, 'magasin']);
$insL->execute([$l3, $ent, 'Boutique Trois', 'B3', '30 Avenue Jean Jaurès, 69007 Lyon', 45.745, 4.842, 'boutique']);
$insL->execute([$lLibre, $ent, 'Point Libre', 'L4', '40 Rue Garibaldi, 69007 Lyon', 45.751, 4.851, 'boutique']);

$pdo->prepare("INSERT INTO tournees_types (id, entreprise_id, nom, ponctuelle) VALUES (?, ?, 'Tournée Alpha', 0), (?, ?, 'Tournée Beta', 0)")->execute([$ttA, $ent, $ttB, $ent]);
$pdo->prepare("INSERT INTO tournees_types_lieux (tournee_type_id, lieu_id, position) VALUES (?, ?, 0), (?, ?, 1), (?, ?, 0)")->execute([$ttA, $l1, $ttA, $l2, $ttB, $l3]);

$pdo->prepare("INSERT INTO affectations (id, entreprise_id, date, chauffeur_id, tournee_type_id, depart_prevu, statut) VALUES (?, ?, ?, ?, ?, '06:00:00', 'prevue'), (?, ?, ?, ?, ?, '07:00:00', 'prevue'), (?, ?, ?, ?, ?, '05:00:00', 'terminee')")
    ->execute([$affA, $ent, $today, $chA, $ttA, $affB, $ent, $today, $chB, $ttB, $affTerm, $ent, $today, $chA, $ttA]);
$pdo->prepare("INSERT INTO tournees (id, entreprise_id, chauffeur_id, affectation_id, tournee_type_id, tournee_type_nom, date, depart_reel, fin_reelle, statut) VALUES (?, ?, ?, ?, ?, 'Tournée Alpha', ?, ?, ?, 'terminee')")
    ->execute([$tourTerm, $ent, $chA, $affTerm, $ttA, $today, "$today 05:00:00", "$today 08:00:00"]);
$pdo->prepare("INSERT INTO arrets (id, entreprise_id, tournee_id, lieu_id, position, lieu_nom, lieu_adresse, statut, motif_echec) VALUES (?, ?, ?, ?, 0, 'Point Libre', '40 Rue Garibaldi', 'echec', 'Fermé')")
    ->execute([$arretEchec, $ent, $tourTerm, $lLibre]);
$protoId = '77777777-7777-4777-8777-000000000001';
$livId = '88888888-8888-4888-8888-000000000001';
$pdo->prepare("INSERT INTO protocoles (id, entreprise_id, code, nom, version, actif, definition) VALUES (?, ?, 'magasin', 'Magasin', 1, 1, '{}')")
    ->execute([$protoId, $ent]);
$pdo->prepare("INSERT INTO livraisons (id, entreprise_id, arret_id, protocole_id, protocole_version, statut, etape_courante, etapes_validees, ouverte_le, verrouille_le) VALUES (?, ?, ?, ?, 1, 'echec', 'echec', '[]', ?, ?)")
    ->execute([$livId, $ent, $arretEchec, $protoId, "$today 06:10:00", "$today 06:15:00"]);

$cfgPath = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'pl-cfg-v16-e2e-' . getmypid() . '.php';
$cfg = sprintf(<<<'PHP'
<?php
return [
  'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:%d'], 'allow_test_tunnels' => false, 'public_url' => '', 'timezone' => 'Europe/Paris'],
  'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
  'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
  'rate_limit' => ['auth' => ['login' => 200]],
  'db' => ['host' => %s, 'port' => %d, 'name' => %s, 'user' => %s, 'password' => %s],
];
PHP, ${PORT}, var_export((string) ($db['host'] ?? '127.0.0.1'), true), (int) ($db['port'] ?? 3306), var_export($testDb, true), var_export((string) ($db['user'] ?? 'root'), true), var_export((string) ($db['password'] ?? ''), true));
file_put_contents($cfgPath, $cfg);
echo json_encode(['cfg' => $cfgPath, 'today' => $today, 'demain' => $demain, 'ent' => $ent, 'affA' => $affA, 'affB' => $affB, 'l1' => $l1, 'l2' => $l2, 'l3' => $l3, 'lLibre' => $lLibre, 'chA' => $chA, 'ttA' => $ttA, 'arretEchec' => $arretEchec, 'tourTerm' => $tourTerm]);
`);

const ctxData = JSON.parse(setupJson);
if (ctxData.skip) {
  console.log(`MySQL indisponible : suite ignorée (${ctxData.skip})`);
  process.exit(0);
}

function queryBdd(sql) {
  return JSON.parse(phpExec(`<?php
require 'src/bootstrap.php';
$pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=prime_logistics_test;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306)), (string) ($db['user'] ?? 'root'), (string) ($db['password'] ?? ''), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
echo json_encode($pdo->query(${JSON.stringify(sql)})->fetchAll());
`));
}

function tourneesContenantEnBdd(lieuId) {
  return JSON.parse(phpExec(`<?php
require 'src/bootstrap.php';
$pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=prime_logistics_test;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306)), (string) ($db['user'] ?? 'root'), (string) ($db['password'] ?? ''), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
$affs = $pdo->query("SELECT * FROM affectations WHERE id IN ('${ctxData.affA}','${ctxData.affB}')")->fetchAll();
$eff = (new PrimeLogistics\\Repositories\\PointsAffectationRepository($pdo, '${ctxData.ent}'))->lieuxEffectifs($affs);
$dans = [];
foreach ($eff as $aid => $lieux) {
  foreach ($lieux as $l) {
    if ((string) $l['id'] === '${lieuId}') $dans[] = $aid;
  }
}
echo json_encode($dans);
`));
}

const serveur = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', 'public'], {
  cwd: ROOT,
  env: { ...process.env, PRIME_LOGISTICS_CONFIG: ctxData.cfg },
  stdio: 'ignore',
  windowsHide: true,
});
await new Promise((r) => setTimeout(r, 1500));

const browser = await chromium.launch();
try {
  // ---- SESSION ADMIN (1366x768) ----
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const erreursJs = [];
  page.on('pageerror', (e) => erreursJs.push(e.message));
  installerTuilesLocales(page);
  await page.goto(APP_URL, { waitUntil: 'networkidle' });

  // Connexion réelle admin
  await page.fill('input[type="email"]', 'admin.e2e@test.fr');
  await page.fill('input[type="password"]', 'SecretAdmin1');
  await page.click('button[type="submit"]');
  await page.waitForSelector('#lg-dock', { timeout: 20000 });
  await page.waitForTimeout(400);

  // ==== 1. M6 : Réglages bureau -> Lettre de voiture · valeurs communes (2 sections seulement) ====
  await page.locator('#lg-dock button[aria-label*="Réglages"], #lg-dock .di[title*="Réglages"]').first().click();
  await page.waitForTimeout(400);
  await page.locator('button:has-text("Lettre de voiture · valeurs communes")').first().click();
  await page.waitForTimeout(400);
  const titresM6 = await page.locator('.lg-panel .lg-panel__row').allTextContents();
  check('M6. Réglages bureau ouvre uniquement Société + Expéditeur (pas Mes infos / Mon camion)',
    titresM6.some((t) => t.includes('Société de transport'))
    && titresM6.some((t) => t.includes('Expéditeur et marchandise'))
    && !titresM6.some((t) => t.includes('Mes informations'))
    && !titresM6.some((t) => t.includes('Mon camion')),
    JSON.stringify(titresM6)
  );
  await page.locator('.lg-panel button:has-text("Société de transport")').first().click();
  await page.waitForTimeout(400);
  await page.fill('#pt-societe_nom', 'Prime E2E Transports');
  await page.fill('#pt-societe_adresse', '10 Rue du Port');
  await page.fill('#pt-societe_cp', '69007');
  await page.fill('#pt-societe_ville', 'Lyon');
  await page.fill('#pt-societe_siren', '732829320');
  await page.locator('.lg-panel button:has-text("Enregistrer")').click();
  await page.waitForTimeout(500);
  const defautBdd = queryBdd(`SELECT transport_defaut FROM entreprises WHERE id = '${ctxData.ent}'`)[0]?.transport_defaut ?? '';
  check('M6. valeurs communes enregistrées en base', defautBdd.includes('Prime E2E Transports'), defautBdd);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // ==== 2. M5 : Équipe -> fiche chauffeur -> Camion et transport (4 sections) ====
  await page.locator('#lg-dock button[aria-label*="Équipe"], #lg-dock .di[title*="Équipe"]').first().click();
  await page.waitForTimeout(500);
  await page.locator('#equipe-screen button:has-text("Karim")').first().click();
  await page.waitForTimeout(400);
  await page.locator('#equipe-screen button:has-text("Camion et transport")').first().click();
  await page.waitForTimeout(400);
  const titresM5 = await page.locator('.lg-panel .lg-panel__row').allTextContents();
  check('M5. Équipe ouvre les 4 sections du chauffeur',
    titresM5.some((t) => t.includes('Mes informations'))
    && titresM5.some((t) => t.includes('Mon camion'))
    && titresM5.some((t) => t.includes('Société de transport'))
    && titresM5.some((t) => t.includes('Expéditeur et marchandise')),
    JSON.stringify(titresM5)
  );
  await page.locator('.lg-panel button:has-text("Mon camion")').first().click();
  await page.waitForTimeout(400);
  await page.fill('#pt-immatriculation', 'ab-123-cd');
  await page.locator('.lg-panel button:has-text("Enregistrer")').click();
  await page.waitForTimeout(500);
  const immatBdd = queryBdd(`SELECT immatriculation FROM profils_transport WHERE utilisateur_id = '${ctxData.chA}'`)[0]?.immatriculation ?? '';
  check('M5. immatriculation du chauffeur enregistrée en base', immatBdd === 'AB-123-CD', immatBdd);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // ==== 3. M1 + M12 : Planning -> Voir et déplacer les points -> Déplacer Magasin Un de Alpha vers Beta ====
  await page.locator('#lg-dock button[aria-label*="Planning"], #lg-dock .di[title*="Planning"]').first().click();
  await page.waitForTimeout(600);
  await page.locator('#planning-screen button[aria-label="Actions pour Tournée Alpha"]').first().click();
  await page.waitForTimeout(350);
  await page.locator('button:has-text("Voir et déplacer les points"):visible').first().click();
  await page.waitForTimeout(400);
  await page.locator('.lg-panel input[aria-label="Sélectionner Magasin Un"]').check();
  await page.locator('.lg-panel button:has-text("Déplacer (1)")').click();
  await page.waitForTimeout(500);
  check('M12. sélecteur de date présent dans le panneau Déplacer', (await page.locator('.lg-panel input.dp-date').count()) === 1);
  await page.locator('.lg-panel button.dp-ligne:has-text("Tournée Beta")').click();
  await page.locator('.lg-panel button:has-text("Déplacer vers Tournée Beta")').click();
  await page.waitForTimeout(600);
  const dansApresM1 = tourneesContenantEnBdd(ctxData.l1);
  check('M1. après déplacement Planning, Magasin Un est dans UNE seule tournée (Beta)', dansApresM1.length === 1 && dansApresM1[0] === ctxData.affB, JSON.stringify(dansApresM1));

  // M1 Lettre de voiture depuis Planning
  await page.locator('#planning-screen button[aria-label="Actions pour Tournée Alpha"]').first().click();
  await page.waitForTimeout(350);
  await page.locator('button:has-text("Lettre de voiture"):visible').first().click();
  await page.waitForTimeout(500);
  check('M1. bouton Lettre de voiture du Planning ouvre le panneau', (await page.locator('.lg-panel:has-text("Lettre de voiture")').count()) >= 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ==== 4. M2 : Tournée type -> Déplacer Magasin Deux de Alpha vers Beta (avec source réelle, pas doublon!) ====
  await page.locator('#lg-dock button[aria-label*="Tournées"], #lg-dock .di[title*="Tournées"]').first().click();
  await page.waitForTimeout(500);
  await page.locator('#tourtypes-screen button:has-text("Tournée Alpha"), #tourtypes-screen .row:has-text("Tournée Alpha")').first().click();
  await page.waitForTimeout(500);
  await page.locator('#tourtype-screen button:has-text("Magasin Deux")').first().click();
  await page.waitForTimeout(350);
  await page.locator('.lg-panel button:has-text("Déplacer vers une autre tournée")').click();
  await page.waitForTimeout(450);
  await page.locator('.lg-panel button:has-text("Continuer")').click();
  await page.waitForTimeout(450);
  await page.locator('.lg-panel button.dp-ligne:has-text("Tournée Beta")').click();
  await page.locator('.lg-panel button:has-text("Déplacer vers Tournée Beta")').click();
  await page.waitForTimeout(600);
  const dansApresM2 = tourneesContenantEnBdd(ctxData.l2);
  check('M2. après déplacement depuis Tournée type, Magasin Deux est dans UNE seule tournée (Beta)', dansApresM2.length === 1 && dansApresM2[0] === ctxData.affB, JSON.stringify(dansApresM2));

  // M2 sans affectation à une date future -> explique et propose seulement déplacement permanent
  await page.locator('#tourtype-screen button:has-text("Magasin Un")').first().click();
  await page.waitForTimeout(350);
  await page.locator('.lg-panel button:has-text("Déplacer vers une autre tournée")').click();
  await page.waitForTimeout(450);
  await page.fill('.lg-panel input.dp-date', ctxData.demain);
  await page.locator('.lg-panel input.dp-date').dispatchEvent('change');
  await page.waitForTimeout(450);
  const txtM2Vide = await page.locator('.lg-panel').first().textContent();
  check('M2. sans affectation à la date : explication + déplacement permanent seulement',
    txtM2Vide.includes('pas planifiée à cette date') && txtM2Vide.includes('Déplacer définitivement'),
    txtM2Vide.slice(0, 160)
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ==== 5. M3 : Points -> fiche Magasin Un (présent dans Beta -> Déplacer vers Alpha) + Point Libre (Ajouter) + erreur réseau ====
  await page.locator('#lg-dock button[aria-label*="Points"], #lg-dock .di[title*="Points"]').first().click();
  await page.waitForTimeout(500);
  await page.locator('#points-screen button:has-text("Magasin Un"), #points-screen .row:has-text("Magasin Un")').first().click();
  await page.waitForTimeout(400);
  await page.locator('#points-screen button:has-text("Déplacer ou ajouter")').click();
  await page.waitForTimeout(500);
  const txtM3 = await page.locator('.lg-panel').first().textContent();
  check('M3. fiche point détecte sa tournée d’origine (Tournée Beta) avec choix de date',
    txtM3.includes('Tournée Beta') && (await page.locator('.lg-panel input.dp-date').count()) === 1,
    txtM3.slice(0, 160)
  );
  await page.locator('.lg-panel button:has-text("Déplacer vers une autre tournée")').click();
  await page.waitForTimeout(450);
  await page.locator('.lg-panel button.dp-ligne:has-text("Tournée Alpha")').click();
  await page.locator('.lg-panel button:has-text("Déplacer vers Tournée Alpha")').click();
  await page.waitForTimeout(600);
  const dansApresM3 = tourneesContenantEnBdd(ctxData.l1);
  check('M3. après déplacement depuis Points, Magasin Un est dans UNE seule tournée (Alpha)', dansApresM3.length === 1 && dansApresM3[0] === ctxData.affA, JSON.stringify(dansApresM3));

  // M3 Point Libre (dans aucune tournée) -> bouton « Ajouter à une tournée »
  await page.locator('#points-screen button[aria-label*="Retour"], #points-screen .tb-back').first().click();
  await page.waitForTimeout(350);
  await page.locator('#points-screen button:has-text("Point Libre"), #points-screen .row:has-text("Point Libre")').first().click();
  await page.waitForTimeout(400);
  await page.locator('#points-screen button:has-text("Déplacer ou ajouter")').click();
  await page.waitForTimeout(450);
  check('M3. point hors tournée affiche « Ajouter à une tournée » (pas Déplacer)',
    (await page.locator('.lg-panel button:has-text("Ajouter à une tournée")').count()) === 1
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // M3 erreur réseau -> affiche l'erreur et NE propose PAS d'ajouter
  await page.route(/action=points\.tournees_cibles/, (r) => r.abort('failed'));
  await page.locator('#points-screen button:has-text("Déplacer ou ajouter")').click();
  await page.waitForTimeout(1200);
  const txtM3Err = await page.locator('.lg-panel').first().textContent();
  check('M3. erreur réseau affichée, aucun bouton Ajouter proposé',
    (await page.locator('.lg-panel .dp-erreur').count()) === 1
    && (await page.locator('.lg-panel button:has-text("Ajouter à une tournée")').count()) === 0,
    txtM3Err.slice(0, 140)
  );
  await page.unroute(/action=points\.tournees_cibles/);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // ==== 6. M4 (Fiche échec) + M7 (En direct + Historique) ====
  await page.locator('#lg-dock button[aria-label*="Historique"], #lg-dock .di[title*="Historique"]').first().click();
  await page.waitForTimeout(600);
  await page.locator('#historique-screen .hi-row, #historique-screen button:has-text("Tournée Alpha")').first().click();
  await page.waitForTimeout(500);
  await page.locator('#historique-screen button:has-text("Lettre de voiture")').first().click();
  await page.waitForTimeout(450);
  check('M7. Historique bureau : bouton Lettre de voiture ouvre le panneau', (await page.locator('.lg-panel:has-text("Lettre de voiture")').count()) >= 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // M4 : ouvre la fiche de livraison de l'arrêt en échec par un VRAI clic -> clic « ⇄ Déplacer » -> Beta
  await page.locator('#historique-screen .hi-arret.is-echec .hi-arret__nom').first().click();
  await page.waitForSelector('.lg-fiche', { timeout: 8000 });
  const btnDepFiche = page.locator('.lg-fiche button:has-text("Déplacer")').first();
  if (await btnDepFiche.count()) {
    await btnDepFiche.click();
    await page.waitForTimeout(450);
    await page.locator('.lg-panel button.dp-ligne:has-text("Tournée Beta")').click();
    await page.locator('.lg-panel button:has-text("Déplacer vers Tournée Beta")').click();
    await page.waitForTimeout(600);
    const dansApresM4 = tourneesContenantEnBdd(ctxData.lLibre);
    check('M4. fiche échec : déplacement vers Beta réussi en base', dansApresM4.length === 1 && dansApresM4[0] === ctxData.affB, JSON.stringify(dansApresM4));
  } else {
    check('M4. bouton Déplacer présent sur la fiche échec', false, 'bouton introuvable');
  }

  // M7 En direct : bouton Lettre de voiture par arrêt
  await page.locator('#lg-dock button[aria-label="En direct"], #lg-dock button[title="En direct"]').first().click();
  await page.waitForSelector('#endirect-screen:not([hidden])', { timeout: 10000 });
  await page.waitForTimeout(800);
  const btnTourDirect = page.locator('#endirect-screen .row:has-text("Tournée Beta"), #endirect-screen button:has-text("Tournée Beta"), #endirect-screen .sd-tour').first();
  if (await btnTourDirect.count()) {
    await btnTourDirect.click();
    await page.waitForTimeout(500);
    await page.locator('#endirect-screen button.lv-bouton-arret').first().click();
    await page.waitForTimeout(500);
    check('M7. En direct : bouton Lettre de voiture par arrêt ouvre « Un seul point »',
      (await page.locator('.lg-panel:has-text("Un seul point")').count()) >= 1
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  } else {
    check('M7. En direct : tournée visible dans #endirect-screen', false, (await page.locator('#endirect-screen').textContent() || '').slice(0, 200));
  }

  // ==== 7. M13 : Répartition drag & drop sur ordinateur (vrai déplacement entre 2 cartes) ====
  await page.route(/action=repartition\.calculer/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        data: {
          tournees: [
            {
              index: 0, nom: 'Tournée 1', couleur: '#0A84FF',
              chauffeur: { id: ctxData.chA, nom: 'Karim E2E', initiales: 'KE' },
              depart_prevu: '06:00', fin_estimee: '07:00', duree_s: 3600, distance_m: 10000,
              arrets: [
                { point_id: ctxData.l1, nom: 'Magasin Un', adresse: '10 Rue', lat: 45.764, lng: 4.835, arrivee_prevue: '06:20' },
                { point_id: ctxData.l2, nom: 'Magasin Deux', adresse: '20 Cours', lat: 45.763, lng: 4.855, arrivee_prevue: '06:40' },
              ],
            },
            {
              index: 1, nom: 'Tournée 2', couleur: '#34C759',
              chauffeur: { id: '11111111-1111-4111-8111-000000000004', nom: 'Sami E2E', initiales: 'SE' },
              depart_prevu: '07:00', fin_estimee: '07:45', duree_s: 2700, distance_m: 8000,
              arrets: [
                { point_id: ctxData.l3, nom: 'Boutique Trois', adresse: '30 Av', lat: 45.745, lng: 4.842, arrivee_prevue: '07:20' },
              ],
            },
          ],
          non_affectes: [],
        },
      }),
    });
  });
  await page.route(/action=repartition\.evaluer/, async (route) => {
    const req = JSON.parse(route.request().postData() || '{}');
    const noms = { [ctxData.l1]: 'Magasin Un', [ctxData.l2]: 'Magasin Deux', [ctxData.l3]: 'Boutique Trois' };
    const tourneesMaj = (req.tournees || []).map((t, i) => ({
      index: i,
      nom: i === 0 ? 'Tournée 1' : 'Tournée 2',
      couleur: i === 0 ? '#0A84FF' : '#34C759',
      chauffeur: i === 0
        ? { id: ctxData.chA, nom: 'Karim E2E', initiales: 'KE' }
        : { id: '11111111-1111-4111-8111-000000000004', nom: 'Sami E2E', initiales: 'SE' },
      depart_prevu: '06:00', fin_estimee: '07:40', duree_s: 2400, distance_m: 7000,
      arrets: (t.point_ids || []).map((pid, j) => ({
        point_id: pid, nom: noms[pid] || pid, adresse: 'Lyon', lat: 45.75, lng: 4.84, arrivee_prevue: `06:${20 + j * 15}`,
      })),
    }));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, data: { tournees: tourneesMaj, non_affectes: [] } }),
    });
  });
  await page.locator('#lg-dock button[aria-label*="Répartir"], #lg-dock button[title*="Répartir"]').first().click();
  await page.waitForSelector('#repartition-screen:not([hidden])', { timeout: 10000 });
  await page.waitForTimeout(500);
  // Étape 1 (points) -> sélectionner tous -> Continuer
  await page.locator('#repartition-screen button:has-text("Tout cocher"), #repartition-screen button:has-text("Tournée Alpha")').first().click().catch(() => {});
  await page.waitForTimeout(200);
  await page.locator('#repartition-screen .rep-foot__next').click();
  await page.waitForTimeout(400);
  // Étape 2 (chauffeurs) -> cocher Karim et Sami -> Continuer
  await page.locator('#repartition-screen .rep-check-row:has-text("Karim"), #repartition-screen label:has-text("Karim")').first().click();
  await page.locator('#repartition-screen .rep-check-row:has-text("Sami"), #repartition-screen label:has-text("Sami")').first().click();
  await page.waitForTimeout(250);
  await page.locator('#repartition-screen .rep-foot__next').click();
  await page.waitForTimeout(400);
  // Étape 3 (paramètres) -> Calculer (.rep-foot__next)
  await page.locator('#repartition-screen .rep-foot__next').click();
  await page.waitForTimeout(700);
  // Étape 4 (Résultat) : déplie la 1ère carte et glisse Magasin Un vers la 2e carte
  const cartesRep = page.locator('#repartition-screen .rep-tour-card');
  if ((await cartesRep.count()) >= 2) {
    await cartesRep.first().click();
    await page.waitForTimeout(300);
    const nbAvant = await page.locator('#repartition-screen .rep-stop-row').count();
    if (nbAvant >= 2) {
      await page.evaluate(() => {
        const stop = document.querySelector('#repartition-screen .rep-stop-row');
        const cible = document.querySelectorAll('#repartition-screen .rep-tour-card')[1];
        if (!stop || !cible) return;
        const dt = new DataTransfer();
        stop.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
        cible.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
        cible.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
        stop.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
      });
      await page.waitForTimeout(600);
      // Déplie la 2e carte (cible) : elle doit maintenant contenir 2 arrêts dont Magasin Un et Boutique Trois
      await cartesRep.nth(1).click();
      await page.waitForTimeout(700);
      const txtCarte2 = await cartesRep.nth(1).textContent();
      check('M13. Répartition : glisser-déposer déplace Magasin Un dans la 2e carte (2 arrêts)',
        txtCarte2.includes('2 arrêts') && txtCarte2.includes('Magasin Un') && txtCarte2.includes('Boutique Trois'),
        txtCarte2.slice(0, 180)
      );
    } else {
      check('M13. Répartition : arrêts dépliés visibles', false, `nbAvant=${nbAvant}`);
    }
  } else {
    check('M13. Répartition : cartes résultat visibles', false, `cartes=${await cartesRep.count()}`);
  }
  await page.unroute(/action=repartition\./);

  check('aucune erreur JS non gérée côté admin', erreursJs.length === 0, erreursJs.join('; '));
  await ctx.close();

  // ==== 8. M9 : Chauffeur mobile 390x844 — Tournée prête recalculée silencieusement ====
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const pageM = await ctxM.newPage();
  const errsM = [];
  pageM.on('pageerror', (e) => errsM.push(e.message));
  installerTuilesLocales(pageM);
  await pageM.goto(APP_URL, { waitUntil: 'networkidle' });
  await pageM.fill('input[type="email"]', 'karim.e2e@test.fr');
  await pageM.fill('input[type="password"]', 'SecretChauf1');
  await pageM.click('button[type="submit"]');
  await pageM.waitForFunction(() => document.querySelector('#login-screen')?.hidden === true, null, { timeout: 20000 });
  await pageM.evaluate(async () => {
    const { getState } = await import('/assets/js/state.js');
    for (let i = 0; i < 40; i += 1) {
      if (Array.isArray(getState().todayTours)) break;
      await new Promise((r) => setTimeout(r, 150));
    }
  });

  // Intercepte optimize pour fournir un routage déterministe (OSRM test est coupé) et prouver le recalcul réel
  let appelsOptimizeM9 = 0;
  await pageM.route(/action=optimize/, async (route) => {
    appelsOptimizeM9 += 1;
    const bodyReq = route.request().postDataJSON() ?? {};
    const stopsReq = Array.isArray(bodyReq.stops) ? bodyReq.stops : [];
    const fixed = Array.isArray(bodyReq.fixed_order) ? bodyReq.fixed_order : null;
    const ordered = fixed
      ? fixed.map((id) => stopsReq.find((s) => s.id === id)).filter(Boolean)
      : stopsReq;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        data: {
          method: fixed ? 'manual' : 'tsp',
          stops: ordered,
          order: ordered.map((_, i) => i),
          duration: 2400,
          distance: 15000,
          geometry: [[4.83, 45.73], ...ordered.map((s) => [s.lng, s.lat])],
          legs: ordered.map((s) => ({ distance: 5000, duration: 800, geometry: [[4.83, 45.73], [s.lng, s.lat]] })),
          prediction: { departAtPlanned: bodyReq.depart_at, endAtPredicted: `${ctxData.today}T08:45:00`, etaAt: ordered.map(() => `${ctxData.today}T07:00:00`), drivingS: 1600, serviceS: 800 },
        },
      }),
    });
  });

  // Simule une tournée prête avec 1 point serveur (l1) + 1 point ajouté par le chauffeur (local-chauffeur),
  // utilisateur sur SETTINGS, puis le bureau ajoute l2 dans tours.today :
  const resM9 = await pageM.evaluate(async ({ affA, l1 }) => {
    const { SCREENS, getState, setState } = await import('/assets/js/state.js');
    const affMod = await import('/assets/js/affectations.js');
    // Premier chargement pour initialiser cache avant modification
    await affMod.chargerToursAujourdhui(true);
    setState({
      screen: SCREENS.SETTINGS,
      depot: { label: 'Dépôt', lat: 45.73, lng: 4.83 },
      stops: [
        { id: 's-srv-1', placeId: l1, label: '10 Rue', secondary: 'Magasin Un', lat: 45.764, lng: 4.835 },
        { id: 's-loc-1', placeId: 'local-chauffeur', label: 'Point Perso', secondary: 'Ajout Chauffeur', lat: 45.75, lng: 4.84 },
      ],
      tour: {
        affectationId: affA,
        order: ['s-srv-1', 's-loc-1'],
        serveurPlaceIds: [l1],
        total_distance_m: 5000,
        legs: [{ distance: 2500 }, { distance: 2500 }],
      },
      liveTour: null,
      tourEdit: null,
    });
    return { screenAvant: getState().screen, affId: getState().tour?.affectationId };
  }, { affA: ctxData.affA, l1: ctxData.l1 });

  // Déplace l2 de Beta vers Alpha directement en base pour simuler un changement bureau
  phpExec(`<?php
require 'src/bootstrap.php';
$pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=prime_logistics_test;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306)), (string) ($db['user'] ?? 'root'), (string) ($db['password'] ?? ''), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->exec("DELETE FROM affectations_points WHERE affectation_id = '${ctxData.affA}' AND lieu_id = '${ctxData.l2}'");
`);
  const apresM9 = await pageM.evaluate(async () => {
    const { getState } = await import('/assets/js/state.js');
    const affMod = await import('/assets/js/affectations.js');
    const toursApres = await affMod.chargerToursAujourdhui(true);
    for (let i = 0; i < 30; i += 1) {
      if ((getState().tour?.order?.length ?? 0) === 3) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const st = getState();
    return {
      screen: st.screen,
      placeIds: (st.stops ?? []).map((s) => s.placeId),
      tourOrderLen: st.tour?.order?.length ?? 0,
      tourDistance: st.tour?.total_distance_m ?? 0,
      tourLegsLen: st.tour?.legs?.length ?? 0,
      tourServeurIds: st.tour?.serveurPlaceIds ?? [],
      aConfirm: Boolean(document.querySelector('.pl-dialog, [role="alertdialog"]')),
      toursServeur: (toursApres ?? []).map((t) => ({ id: t.affectation_id, statut: t.statut, nb: (t.places ?? []).length })),
    };
  });
  check('M9. recalcul silencieux : tournée réellement recalculée (optimize + tour.order/distance/legs), écran conservé, point chauffeur gardé',
    resM9.screenAvant === 'settings'
    && apresM9.screen === 'settings'
    && !apresM9.aConfirm
    && appelsOptimizeM9 >= 1
    && apresM9.tourOrderLen === 3
    && apresM9.tourLegsLen === 3
    && apresM9.tourDistance === 15000
    && apresM9.placeIds.includes('local-chauffeur')
    && apresM9.placeIds.includes(ctxData.l2)
    && apresM9.tourServeurIds.includes(ctxData.l2),
    JSON.stringify({ appelsOptimizeM9, ...apresM9 })
  );
  await ctxM.close();
} finally {
  await browser.close();
  serveur.kill();
  try { unlinkSync(ctxData.cfg); } catch { /* noop */ }
  phpExec(`<?php
require 'src/bootstrap.php';
$root = new PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $db['host'] ?? '127.0.0.1', (int) ($db['port'] ?? 3306)), (string) ($db['user'] ?? 'root'), (string) ($db['password'] ?? ''));
$root->exec('DROP DATABASE IF EXISTS \`prime_logistics_test\`');
`);
}

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
