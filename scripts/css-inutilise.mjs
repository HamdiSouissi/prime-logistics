// Outil d'analyse (pas un test) — lot 4 : règles CSS jamais utilisées ET dont les classes n'existent nulle part dans le code.
//
// Usage : node scripts/css-inutilise.mjs --url=http://127.0.0.1:8022/ [--supprimer]
//  1. couverture CDP (CSS.startRuleUsageTracking) en parcourant les écrans de plusieurs rôles et tailles ;
//  2. pour chaque règle jamais utilisée : une règle n'est supprimable que si chacun de ses sélecteurs contient
//     une classe ou un identifiant introuvable dans tout le JS, le PHP et le HTML (préfixes de classes
//     construites dynamiquement compris). En cas de doute : on garde ;
//  3. écrit docs/PERF-css-inutilise.json (règles retirées) ; avec --supprimer, retire les règles des fichiers.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const url = String(args.url || 'http://127.0.0.1:8022/');
const COMPTES = { chauffeur: ['karim@test.fr', 'MotDePasseKarim2'], admin: ['admin@test.fr', 'MotDePasseAdmin1'] };

function lister(dossier, ext, sortie = []) {
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom);
    if (['node_modules', 'vendor', 'storage', 'output', 'archive', 'preuves', 'captures'].includes(nom)) continue;
    if (statSync(chemin).isDirectory()) lister(chemin, ext, sortie);
    else if (ext.some((e) => nom.endsWith(e))) sortie.push(chemin);
  }
  return sortie;
}
const corpus = [
  ...lister(join(RACINE, 'public/assets/js'), ['.js']),
  join(RACINE, 'public/assets/vendor/leaflet/leaflet.js'), // classes créées par Leaflet (leaflet-*)
  ...lister(join(RACINE, 'public'), ['.php', '.html']).filter((f) => !f.includes('assets')),
  ...lister(join(RACINE, 'src'), ['.php']),
].map((f) => readFileSync(f, 'utf8')).join('\n');

const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cache = new Map();
/** Vrai si le jeton (classe ou id) peut exister dans le code, y compris construit dynamiquement. */
function jetonPresent(jeton) {
  if (cache.has(jeton)) return cache.get(jeton);
  let present = corpus.includes(jeton);
  if (!present) {
    // Préfixe construit : 'pl-tt-chip__' + nom, `lg-${x}`…
    for (let i = 3; i < jeton.length && !present; i += 1) {
      if (!/[-_]/.test(jeton[i - 1])) continue;
      const prefixe = jeton.slice(0, i);
      if (prefixe.length >= 3 && new RegExp(`${echapper(prefixe)}['"\`$]`).test(corpus)) present = true;
    }
    // Suffixe construit : base + '__titre', `${b}--actif`…
    for (const m of jeton.matchAll(/(__|--)[\w-]+/g)) {
      if (!present && new RegExp(`${echapper(m[0])}['"\`\\s]`).test(corpus)) present = true;
    }
  }
  cache.set(jeton, present);
  return present;
}

function selecteursDe(texteRegle) {
  const brut = texteRegle.slice(0, texteRegle.indexOf('{')).trim();
  const liste = [];
  let profondeur = 0; let courant = '';
  for (const c of brut) {
    if (c === '(' || c === '[') profondeur += 1;
    if (c === ')' || c === ']') profondeur -= 1;
    if (c === ',' && profondeur === 0) { liste.push(courant.trim()); courant = ''; } else courant += c;
  }
  if (courant.trim()) liste.push(courant.trim());
  return liste;
}
/** Un sélecteur est « mort » s'il exige une classe ou un id qui n'existe nulle part dans le code. */
function selecteurMort(sel) {
  const sansAttributs = sel.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, '');
  const jetons = [...sansAttributs.matchAll(/[.#]([A-Za-z_][\w-]*)/g)].map((m) => m[1]);
  if (jetons.length === 0) return false;
  // Les jetons de pseudo-classes :not(.x) ne rendent pas le sélecteur mort : on les ignore.
  const hors = sansAttributs.replace(/:(?:not|is|where|has)\([^)]*\)/g, '');
  const jetonsRequis = [...hors.matchAll(/[.#]([A-Za-z_][\w-]*)/g)].map((m) => m[1]);
  return jetonsRequis.some((j) => !jetonPresent(j));
}

// ------------------------------------------------------------ couverture
const browser = await chromium.launch();
const usage = new Map(); // `${url}|${debut}|${fin}` -> utilisée
const textes = new Map(); // url -> texte de la feuille

async function parcourir(compte, viewport, etapes) {
  const mobile = viewport.width < 600;
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  const page = await context.newPage();
  await page.route(/(basemaps|openstreetmap|osrm)/, (r) => r.abort());
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const feuilles = new Map();
  cdp.on('CSS.styleSheetAdded', ({ header }) => feuilles.set(header.styleSheetId, header.sourceURL));
  await page.goto(url);
  await page.waitForSelector('#login-email', { timeout: 45000 });
  await cdp.send('CSS.startRuleUsageTracking');
  await page.fill('#login-email', compte[0]);
  await page.fill('#login-password', compte[1]);
  await page.click('button.login-submit');
  await page.waitForFunction(() => document.getElementById('app-loader')?.hidden && document.body.dataset.screen !== 'login', null, { timeout: 45000 });
  await page.waitForTimeout(1500);
  for (const etape of etapes) {
    try { await etape(page); await page.waitForTimeout(900); } catch { /* écran absent pour ce rôle */ }
  }
  const { ruleUsage } = await cdp.send('CSS.stopRuleUsageTracking');
  for (const r of ruleUsage) {
    const src = feuilles.get(r.styleSheetId);
    if (!src || !/\/assets\/css\//.test(src)) continue;
    const cle = `${src.split('?')[0]}|${r.startOffset}|${r.endOffset}`;
    usage.set(cle, Boolean(usage.get(cle)) || r.used);
    if (!textes.has(src.split('?')[0])) textes.set(src.split('?')[0], (await cdp.send('CSS.getStyleSheetText', { styleSheetId: r.styleSheetId })).text);
  }
  await context.close();
}
const dock = (nom) => async (p) => { await p.locator('#lg-dock').getByRole('button', { name: nom, exact: false }).first().click({ timeout: 3000 }); };
const bouton = (nom) => async (p) => { await p.getByRole('button', { name: nom, exact: false }).first().click({ timeout: 3000 }); };
const dockAdmin = ['Points', 'Tournées', 'Planning', 'Répartir', 'En direct', 'Produits', 'Historique', 'Équipe', 'Statistiques', 'Importer', 'Réglages'].map(dock);
await parcourir(COMPTES.admin, { width: 1440, height: 900 }, dockAdmin);
await parcourir(COMPTES.admin, { width: 390, height: 844 }, dockAdmin);
await parcourir(COMPTES.chauffeur, { width: 390, height: 844 }, [
  bouton('Calendrier'), bouton('Historique'), bouton('Réglages'), bouton('Tournée'), bouton('Préparer Tournée 1'), bouton('Démarrer'),
]);
await browser.close();

console.log('règles suivies', usage.size, 'inutilisées', [...usage.values()].filter((u) => !u).length);
// ------------------------------------------------------------ analyse
/** Découpe une feuille en règles de style (y compris dans @media / @supports) : [début, fin[. */
function reglesDeStyle(texte) {
  const sortie = [];
  const bloc = (debut, fin) => {
    let i = debut; let prelude = debut;
    while (i < fin) {
      const c = texte[i];
      if (c === '/' && texte[i + 1] === '*') { const f = texte.indexOf('*/', i + 2); i = (f < 0 ? fin : f + 2); prelude = i; continue; }
      if (c === '"' || c === "'") { let j = i + 1; while (j < fin && texte[j] !== c) j += texte[j] === '\\' ? 2 : 1; i = j + 1; continue; }
      if (c === ';' ) { prelude = i + 1; i += 1; continue; }
      if (c === '{') {
        let profondeur = 1; let j = i + 1;
        while (j < fin && profondeur > 0) {
          const d = texte[j];
          if (d === '/' && texte[j + 1] === '*') { const f = texte.indexOf('*/', j + 2); j = (f < 0 ? fin : f + 2); continue; }
          if (d === '"' || d === "'") { let k = j + 1; while (k < fin && texte[k] !== d) k += texte[k] === '\\' ? 2 : 1; j = k + 1; continue; }
          if (d === '{') profondeur += 1; else if (d === '}') profondeur -= 1;
          j += 1;
        }
        const entete = texte.slice(prelude, i).trim();
        if (/^@(media|supports|layer|container)\b/.test(entete)) bloc(i + 1, j - 1);
        else if (!entete.startsWith('@')) sortie.push([prelude, j, entete]);
        i = j; prelude = j; continue;
      }
      i += 1;
    }
  };
  bloc(0, texte.length);
  return sortie;
}
const retirees = [];
const parFichier = new Map();
for (const [src, texte] of textes) {
  const fins = new Set();
  for (const [cle, utilisee] of usage) {
    if (!utilisee) continue;
    const [s, , fin] = cle.split('|');
    if (s === src) { fins.add(Number(fin)); fins.add(Number(fin) - 1); fins.add(Number(fin) + 1); }
  }
  for (const [debut, fin] of reglesDeStyle(texte)) {
    if (fins.has(fin)) continue;
    const regle = texte.slice(debut, fin);
    const cle = `${src}|${debut}|${fin}`;
    usage.set(cle, false);
    const sels = selecteursDe(regle);
    if (sels.length === 0 || !sels.every(selecteurMort)) continue;
    retirees.push({ fichier: src.split('/').pop(), selecteur: sels.join(', ').slice(0, 200), octets: regle.length });
    const liste = parFichier.get(src) ?? [];
    liste.push([debut, fin]);
    parFichier.set(src, liste);
  }
}
const resume = {};
for (const r of retirees) { resume[r.fichier] = resume[r.fichier] ?? { regles: 0, octets: 0 }; resume[r.fichier].regles += 1; resume[r.fichier].octets += r.octets; }
console.log('Règles jamais utilisées et sans classe dans le code :', resume);
writeFileSync(join(RACINE, 'docs/PERF-css-inutilise.json'), JSON.stringify({ resume, regles: retirees }, null, 1));

if (args.supprimer) {
  for (const [src, plages] of parFichier) {
    const fichier = join(RACINE, 'public/assets/css', src.split('/').pop());
    const disque = readFileSync(fichier, 'utf8');
    const attendu = textes.get(src);
    if (disque.replace(/\r\n/g, '\n') !== attendu.replace(/\r\n/g, '\n')) { console.log('Texte différent du disque, ignoré :', fichier); continue; }
    let texte = attendu;
    for (const [debut, fin] of plages.sort((a, b) => b[0] - a[0])) texte = texte.slice(0, debut) + texte.slice(fin);
    texte = texte.replace(/\n{3,}/g, '\n\n');
    // Conserve la fin de ligne d'origine.
    writeFileSync(fichier, disque.includes('\r\n') ? texte.replace(/\r?\n/g, '\r\n') : texte);
    console.log('Réécrit :', fichier);
  }
}
