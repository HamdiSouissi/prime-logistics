#!/usr/bin/env node
// Génère les tableaux de l'étape 2 (et les tailles de base) dans docs/STRESS-TEST.md, entre les marqueurs
// <!-- ETAPE2:DEBUT --> et <!-- ETAPE2:FIN -->, à partir de scripts/stress/resultats/*.json. Les EXPLAIN vont dans docs/STRESS-TEST-explain.md.
import fs from 'node:fs';
import path from 'node:path';
import { RACINE } from './serveurs.mjs';
const R = path.join(RACINE, 'scripts/stress/resultats');
const lire = (f) => { try { return JSON.parse(fs.readFileSync(path.join(R, f), 'utf8')); } catch { return null; } };
const PALIERS = ['S', 'M', 'L', 'XL'];
const f = (v) => (v == null ? '—' : Number(v) >= 1000 ? (Number(v) / 1000).toFixed(1) + ' s' : Math.round(Number(v)) + ' ms');
const marque = { ok: '', lent: ' ⚠ lent', bloquant: ' ⛔ bloquant' };
let md = '';
// ---- tailles
md += '### Taille de la base par palier\n\n| Palier | Base (Mo) | Plus grosses tables (Mo ; lignes) |\n|---|---|---|\n';
for (const p of PALIERS) {
  const t = lire(`taille-${p}.json`); if (!t) { md += `| ${p} | non mesuré | |\n`; continue; }
  md += `| ${p} | **${t.base_mo}** | ${t.plus_grosses.slice(0, 10).map((x) => `${x.t} ${x.mo} (${Number(x.lignes).toLocaleString('fr-FR')})`).join(' · ')} |\n`;
}
// ---- résumé inter-paliers (actions clés, p95 en ms, n réel entre parenthèses si < 50)
const cles = ['auth.login', 'auth.me', 'places.list', 'tourtypes.list', 'planning.week (semaine courante)', 'live.today', 'stats.apercu 12 mois', 'stats.chauffeurs 12 mois', 'stats.magasins 12 mois', 'stats.produits 12 mois', 'stats.recommandations 12 mois', 'historique.tournees 12 mois', 'history.list 12 mois (chauffeur)', 'livraison.fiche (récente, avec photos)', 'produits.catalogue (complet)', 'tours.sync (1 événement par lot)', 'tours.position'];
md += '\n### Résumé : p95 des actions clés (chaud ; « à froid » = cache statistiques vidé)\n\n| Action | ' + PALIERS.flatMap((p) => [`${p} libre`, `${p} mutualisé`]).join(' | ') + ' |\n|---|' + PALIERS.flatMap(() => ['---:', '---:']).join('|') + '|\n';
const index = {};
for (const p of PALIERS) for (const pr of ['libre', 'mutualise']) { const d = lire(`etape2-${p}-${pr}.json`); if (d) index[`${p}/${pr}`] = Object.fromEntries(d.resultats.map((r) => [r.action, r])); }
for (const a of cles) {
  md += `| ${a} | ` + PALIERS.flatMap((p) => ['libre', 'mutualise'].map((pr) => {
    const r = index[`${p}/${pr}`]?.[a]; if (!r || r.p95 == null) return '—';
    return `${f(r.p95)}${r.n < 50 ? ` (n=${r.n})` : ''}${r.froid ? ` / froid ${f(r.froid.p50)}` : ''}`;
  })).join(' | ') + ' |\n';
}
// ---- tableau complet par palier
for (const p of PALIERS) {
  const L = index[`${p}/libre`]; const M = index[`${p}/mutualise`];
  if (!L && !M) continue;
  const entete = lire(`etape2-${p}-libre.json`) || lire(`etape2-${p}-mutualise.json`);
  md += `\n### Palier ${p} — toutes les actions (base ${entete.base_mo} Mo)\n\np50 / p95 en ms ou s ; **n** = nombre réel d'appels ; « froid » = médiane avec cache vidé ; Ko = taille moyenne de réponse ; Mo = pic mémoire PHP.\n\n| Action | Rôle | Ko | Libre p50 | Libre p95 (n) | Mutualisé p50 | Mutualisé p95 (n) | Froid libre | Mo PHP | Classe |\n|---|---|---:|---:|---:|---:|---:|---:|---:|---|\n`;
  const noms = [...new Set([...(L ? Object.keys(L) : []), ...(M ? Object.keys(M) : [])])];
  for (const a of noms) {
    const l = L?.[a]; const m = M?.[a]; const r = l || m;
    const cl = [l?.classe, m?.classe].includes('bloquant') ? 'bloquant' : [l?.classe, m?.classe].includes('lent') ? 'lent' : 'ok';
    md += `| ${a} | ${r.role || ''} | ${Math.round((r.octets_moy || 0) / 1024)} | ${f(l?.p50)} | ${f(l?.p95)}${l ? ` (${l.n})` : ''} | ${f(m?.p50)} | ${f(m?.p95)}${m ? ` (${m.n})` : ''} | ${f(l?.froid?.p50)} | ${r.mem_pic_mo ?? '—'} | ${cl === 'ok' ? 'ok' : cl === 'lent' ? '⚠ lent' : '⛔ bloquant'} |\n`;
  }
}
// ---- EXPLAIN (annexe)
let ex = '# Étape 2 — requête SQL la plus coûteuse et EXPLAIN des actions lentes\n\nSource : journal des requêtes lentes MySQL (seuil 0,25 s) pendant la mesure ; EXPLAIN exécuté sur la base du palier. Généré par `scripts/stress/rapport-etape2.mjs`.\n';
for (const p of PALIERS) for (const pr of ['libre']) {
  const d = lire(`etape2-${p}-${pr}.json`); if (!d) continue;
  const lents = d.resultats.filter((r) => r.sql_couteux);
  if (!lents.length) continue;
  ex += `\n## Palier ${p} (profil ${pr})\n`;
  for (const r of lents) ex += `\n### ${r.action} — ${r.classe}\n\nRequête la plus coûteuse : ${r.sql_couteux.duree_s} s, ${r.sql_couteux.lignes_lues} lignes lues, ${r.sql_couteux.lignes_envoyees} envoyées.\n\n\`\`\`sql\n${r.sql_couteux.sql}\n\`\`\`\n\n\`\`\`\n${r.explain}\n\`\`\`\n`;
}
fs.writeFileSync(path.join(RACINE, 'docs/STRESS-TEST-explain.md'), ex);
const doc = path.join(RACINE, 'docs/STRESS-TEST.md');
let s = fs.readFileSync(doc, 'utf8');
const bloc = `<!-- ETAPE2:DEBUT -->\n${md}\n<!-- ETAPE2:FIN -->`;
s = s.includes('<!-- ETAPE2:DEBUT -->') ? s.replace(/<!-- ETAPE2:DEBUT -->[\s\S]*<!-- ETAPE2:FIN -->/, () => bloc) : s + '\n## Étape 2 — temps de réponse par action\n\n' + bloc + '\n';
fs.writeFileSync(doc, s);
console.log('docs/STRESS-TEST.md et docs/STRESS-TEST-explain.md mis à jour');
