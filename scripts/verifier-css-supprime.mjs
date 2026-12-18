// Re-vérification du CSS retiré comme « mort » (lot 4, v1.5-perf). Outil d'analyse, pas un test.
//
// 1. Compare les feuilles d'avant le lot 4 (commit --avant, par défaut 0c9060a^) aux feuilles actuelles : une règle présente
//    avant et absente aujourd'hui est une règle « supprimée ».
// 2. Pour chaque règle supprimée, extrait chaque nom de classe (.nom) et d'identifiant (#nom) de ses sélecteurs et le cherche
//    dans public/ et src/ (js, php, html ; hors vendor, tests, docs) :
//      - nom entier (pas une partie d'un autre nom, pas un nom de fichier « nom.js ») ;
//      - préfixe d'une classe construite : tout préfixe terminé par « - » ou « _ » (3 caractères au moins) suivi d'un
//        guillemet, de « ${ » ou d'un « + » (« etat- » + x, `lg-${x}`) ;
//      - classes de Leaflet : cherchées aussi dans assets/vendor/leaflet/leaflet.js.
//    Un nom trouvé = règle « à remettre » (en cas de doute, on remet).
// 3. --appliquer : réécrit les feuilles = feuilles d'avant le lot 4 moins les règles « sûres » (aucun nom trouvé).
//
// Usage : node scripts/verifier-css-supprime.mjs [--avant=0c9060a^] [--appliquer] [--ecrire-liste=docs/PERF-css-supprime.md]
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const AVANT = String(args.avant || '0c9060a^');
const FEUILLES = ['base.css', 'tokens.css', 'clarte.css', 'components.css', 'screens.css', 'phase7bis.css', 'liquid-glass.css', 'livraison.css', 'chauffeur-lg.css', 'menubar.css', 'ile-bureau.css', 'statistiques.css', 'debug.css', 'loader.css'];

// ------------------------------------------------------------------ corpus de code
const IGNORES = [/[\\/]node_modules[\\/]/, /[\\/]storage[\\/]/, /[\\/]tests[\\/]/, /[\\/]docs[\\/]/];
function lister(dossier, sortie = []) {
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom);
    if (IGNORES.some((re) => re.test(`${chemin}/`)) || /[\\/]vendor[\\/]?$/.test(chemin)) continue;
    if (statSync(chemin).isDirectory()) lister(chemin, sortie);
    else if (/\.(js|mjs|php|html|webmanifest)$/.test(nom)) sortie.push(chemin);
  }
  return sortie;
}
const sources = [...lister(join(RACINE, 'public')), ...lister(join(RACINE, 'src')), join(RACINE, 'public/assets/vendor/leaflet/leaflet.js')]
  .map((f) => ({ f: relative(RACINE, f).replace(/\\/g, '/'), lignes: readFileSync(f, 'utf8').split('\n') }));
const echapper = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cache = new Map();
function trouver(nom) {
  if (cache.has(nom)) return cache.get(nom);
  const entier = new RegExp(`(?<![\\w/-])${echapper(nom)}(?![\\w-])(?!\\.(?:js|css|php|png|svg|json|html|webmanifest)\\b)`);
  const prefixes = [];
  for (let i = 3; i < nom.length; i += 1) if (nom[i - 1] === '-' || nom[i - 1] === '_') prefixes.push(nom.slice(0, i));
  const dyn = prefixes.map((p) => new RegExp(`(?<![\\w-])${echapper(p)}(?:['"\`]|\\$\\{|\\s*\\+)`));
  const hits = [];
  for (const { f, lignes } of sources) {
    lignes.forEach((l, i) => {
      if (entier.test(l)) hits.push({ f, ligne: i + 1, type: 'nom entier', texte: l.trim().slice(0, 130) });
      else if (dyn.some((re) => re.test(l))) hits.push({ f, ligne: i + 1, type: 'préfixe construit', texte: l.trim().slice(0, 130) });
    });
  }
  cache.set(nom, hits);
  return hits;
}

// ------------------------------------------------------------------ analyseur CSS minimal (règles, @media/@supports imbriqués)
function analyser(texte) {
  const racine = [];
  function aplatir(debut, fin, contexte) {
    let i = debut;
    while (i < fin) {
      while (i < fin && /\s/.test(texte[i])) i += 1;
      if (texte.startsWith('/*', i)) { i = texte.indexOf('*/', i) + 2; continue; }
      if (i >= fin) break;
      const d = i;
      let j = i;
      let chaine = null;
      while (j < fin && (chaine || (texte[j] !== '{' && texte[j] !== ';'))) {
        if (chaine) { if (texte[j] === '\\') j += 1; else if (texte[j] === chaine) chaine = null; } else if (texte[j] === '"' || texte[j] === "'") chaine = texte[j];
        else if (texte.startsWith('/*', j)) j = texte.indexOf('*/', j) + 1;
        j += 1;
      }
      if (texte[j] === ';') { i = j + 1; continue; }
      const prelude = texte.slice(d, j).replace(/\/\*[\s\S]*?\*\//g, '').trim();
      let prof = 1;
      let k = j + 1;
      chaine = null;
      while (k < fin && prof > 0) {
        if (chaine) { if (texte[k] === '\\') k += 1; else if (texte[k] === chaine) chaine = null; } else if (texte[k] === '"' || texte[k] === "'") chaine = texte[k];
        else if (texte.startsWith('/*', k)) k = texte.indexOf('*/', k) + 1;
        else if (texte[k] === '{') prof += 1;
        else if (texte[k] === '}') prof -= 1;
        k += 1;
      }
      if (/^@(media|supports|layer|container)/i.test(prelude)) {
        const groupe = { type: 'groupe', prelude, debut: d, fin: k, nb: 0 };
        racine.push(groupe);
        const avant = racine.length;
        aplatir(j + 1, k - 1, [...contexte, prelude]);
        groupe.nb = racine.length - avant;
      } else if (prelude.startsWith('@')) {
        racine.push({ type: 'at', prelude, debut: d, fin: k, contexte });
      } else {
        racine.push({ type: 'regle', selecteur: prelude, corps: texte.slice(j + 1, k - 1), debut: d, fin: k, contexte });
      }
      i = k;
    }
  }
  aplatir(0, texte.length, []);
  return racine;
}
const canon = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, '').replace(/'/g, '"');
const cleRegle = (r) => `${r.contexte.map(canon).join('|')}§${canon(r.selecteur)}§${canon(r.corps)}`;

function lireAvant(feuille) {
  return execFileSync('git', ['show', `${AVANT}:public/assets/css/${feuille}`], { cwd: RACINE, encoding: 'utf8', maxBuffer: 1 << 26 });
}

// ------------------------------------------------------------------ comparaison
const resultat = { supprimees: 0, sures: [], aRemettre: [] };
const nouvelles = {};
for (const feuille of FEUILLES) {
  let avant;
  try { avant = lireAvant(feuille); } catch { continue; }
  const actuel = readFileSync(join(RACINE, 'public/assets/css', feuille), 'utf8');
  const reglesAvant = analyser(avant).filter((r) => r.type === 'regle');
  const comptes = new Map();
  for (const r of analyser(actuel).filter((x) => x.type === 'regle')) comptes.set(cleRegle(r), (comptes.get(cleRegle(r)) ?? 0) + 1);
  const retirees = [];
  for (const r of reglesAvant) {
    const cle = cleRegle(r);
    if ((comptes.get(cle) ?? 0) > 0) { comptes.set(cle, comptes.get(cle) - 1); continue; }
    retirees.push(r);
  }
  const sures = [];
  for (const r of retirees) {
    const selecteurs = r.selecteur.split(/,(?![^(]*\))/).map((s) => s.trim());
    const noms = [...new Set([...r.selecteur.matchAll(/(?<![\w-])[.#]([A-Za-z_][\w-]*)/g)].map((m) => m[1]))];
    const touches = noms.map((nom) => ({ nom, hits: trouver(nom) })).filter((d) => d.hits.length > 0);
    const info = { fichier: feuille, selecteur: r.selecteur.replace(/\s+/g, ' '), contexte: r.contexte, noms, touches, selecteurs: selecteurs.length };
    resultat.supprimees += 1;
    if (touches.length > 0) resultat.aRemettre.push(info);
    else { resultat.sures.push(info); sures.push(r); }
  }
  // Feuille reconstruite = feuille d'avant le lot 4 moins les règles sûres.
  const aSupprimer = new Set(sures.map((r) => r.debut));
  let sortie = '';
  let curseur = 0;
  for (const r of reglesAvant.filter((x) => aSupprimer.has(x.debut)).sort((a, b) => a.debut - b.debut)) {
    sortie += avant.slice(curseur, r.debut);
    curseur = r.fin;
    while (avant[curseur] === '\n' && sortie.endsWith('\n\n')) curseur += 1; // pas de lignes vides en double
  }
  sortie += avant.slice(curseur);
  nouvelles[feuille] = sortie;
}

console.log(JSON.stringify({ regles_supprimees: resultat.supprimees, sures_0_occurrence: resultat.sures.length, a_remettre: resultat.aRemettre.length }, null, 2));
for (const r of resultat.aRemettre) {
  console.log(`\nÀ REMETTRE  ${r.fichier}  ${r.contexte.length ? `[${r.contexte.join(' / ')}] ` : ''}${r.selecteur}`);
  for (const t of r.touches) for (const h of t.hits.slice(0, 2)) console.log(`   ${t.nom}  →  ${h.f}:${h.ligne} [${h.type}] ${h.texte}`);
}
writeFileSync(join(RACINE, 'tests/output/css-supprime-resultat.json'), JSON.stringify(resultat, null, 1));
if (args['ecrire-liste']) {
  const lignes = resultat.sures.map((r) => `| ${r.fichier} | \`${r.selecteur}\` | ${r.noms.map((n) => `\`${n}\``).join(', ') || '—'} | rg : 0 occurrence |`);
  writeFileSync(join(RACINE, String(args['ecrire-liste'])), ['| Feuille | Règle supprimée | Noms cherchés | Résultat |', '|---|---|---|---|', ...lignes, ''].join('\n'));
}
if (args.appliquer) {
  for (const [feuille, texte] of Object.entries(nouvelles)) writeFileSync(join(RACINE, 'public/assets/css', feuille), texte);
  console.log('\nFeuilles réécrites :', Object.keys(nouvelles).join(', '));
}
