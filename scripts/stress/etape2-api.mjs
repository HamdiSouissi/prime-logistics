#!/usr/bin/env node
// Étape 2 — temps de réponse par action API (50 appels chacune, rôle concerné), pic mémoire PHP, SQL le plus coûteux + EXPLAIN.
// Prérequis : serveurs.mjs demarrer --profil=… ; php tests/support/stress-fixture.php setup --palier=…
// Usage : node scripts/stress/etape2-api.mjs --palier=S --profil=libre [--n=50] [--rapide]
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { execFileSync } from 'node:child_process';
import { Session, sql, resumer, ecrireResultat, lundiDe, BASE } from './lib/client.mjs';
import { RACINE, RUNTIME } from './serveurs.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? true] : [a, true]; }));
const PALIER = String(args.palier || 'S');
const PROFIL = String(args.profil || 'libre');
const N = Number(args.n || 50);
const SEUIL_LONG_MS = Number(args.seuil || 5000); // au-delà : nombre d'appels réduit (10, ou 5 en XL) ; n réel noté dans le résultat
const RAPIDE = Boolean(args.rapide);
const LOG_MEM = path.join(RUNTIME, 'logs', 'memoire.log');
const LOG_LENT = path.join(RUNTIME, 'logs', 'mysql-lent.log');
const MYSQL = 'C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe';
const ENT = 'aaaaaaaa-0000-4000-8000-000000000001';
const taille = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
const lireDepuis = (f, off) => { try { const fd = fs.openSync(f, 'r'); const len = fs.fstatSync(fd).size - off; const b = Buffer.alloc(Math.max(0, len)); fs.readSync(fd, b, 0, len, off); fs.closeSync(fd); return b.toString('utf8'); } catch { return ''; } };

// ------------------------------------------------------------------ journaux : pic mémoire PHP et SQL le plus coûteux d'une tranche
function memoireTranche(texte) {
  let pic = 0; let reel = 0;
  for (const l of texte.split('\n')) { if (!l) continue; try { const o = JSON.parse(l); pic = Math.max(pic, o.peak); reel = Math.max(reel, o.peak_reel); } catch { /* ligne partielle */ } }
  return { pic_mo: +(pic / 1048576).toFixed(1), reel_mo: +(reel / 1048576).toFixed(1) };
}
function sqlCoutTranche(texte) {
  // Entrées du journal des requêtes lentes : « # Query_time: X ... Rows_examined: N » puis le SQL.
  const blocs = texte.split(/\n(?=# (?:Time|User@Host):)/);
  let pire = null;
  for (const b of blocs) {
    const m = /# Query_time: ([\d.]+)\s+Lock_time: [\d.]+\s+Rows_sent: (\d+)\s+Rows_examined: (\d+)/.exec(b);
    if (!m) continue;
    const corps = b.split('\n').filter((l) => !l.startsWith('#') && !/^(use |SET timestamp)/.test(l)).join('\n').trim().replace(/;$/, '');
    if (!/^\s*(SELECT|WITH)/i.test(corps)) continue;
    const t = Number(m[1]);
    if (!pire || t > pire.s) pire = { s: t, lignes_lues: Number(m[3]), lignes_envoyees: Number(m[2]), sql: corps };
  }
  return pire;
}
function expliquer(requete) {
  try {
    const sortie = execFileSync(MYSQL, ['-uroot', '-h127.0.0.1', '-P3399', 'prime_stress', '-t', '-e', `EXPLAIN ${requete}`], { encoding: 'utf8', maxBuffer: 1 << 24 });
    return sortie.trim();
  } catch (e) { return 'EXPLAIN impossible : ' + String(e.message).slice(0, 200); }
}
function invaliderStats() {
  // Équivalent exact de CacheStatistiques::invalider() pour l'entreprise de test : nouveau fichier de version.
  const d = path.join(RACINE, 'storage', 'cache', 'statistiques'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `version-${ENT}.ver`), Math.random().toString(16).slice(2, 14));
  try { sql('DELETE FROM stats_recos_cache'); } catch { /* table absente */ }
}

// ------------------------------------------------------------------ comptes et identifiants
const admin = new Session('admin@principale.stress', 'admin');
const dispatcher = new Session('dispatcher01@principale.stress', 'dispatcher');
const prep = new Session('preparateur01@principale.stress', 'preparateur');
const dispAbsents = Number(sql("SELECT COUNT(*) FROM utilisateurs WHERE role='dispatcher'")[0][0]);
const nbChauf = Number(sql("SELECT COUNT(*) FROM utilisateurs WHERE role='chauffeur'")[0][0]);
const chauf = new Session('chauffeur001@principale.stress', 'chauffeur');
const chaufSync = Array.from({ length: Math.min(3, nbChauf - 1) }, (_, i) => new Session(`chauffeur${String(nbChauf - i).padStart(3, '0')}@principale.stress`, 'chauffeur'));
for (const s of [admin, dispatcher, prep, chauf, ...chaufSync]) await s.connecter();

const typeGros = sql("SELECT id FROM tournees_types WHERE nom='ST Gros 99' AND entreprise_id='" + ENT + "'")[0]?.[0];
const typeNormal = sql("SELECT id FROM tournees_types WHERE nom LIKE 'ST Tourn%' AND entreprise_id='" + ENT + "' LIMIT 1")[0]?.[0];
const arretRecent = sql("SELECT li.arret_id FROM livraisons li JOIN arrets a ON a.id=li.arret_id JOIN tournees t ON t.id=a.tournee_id WHERE t.date >= CURDATE() - INTERVAL 7 DAY AND li.entreprise_id='" + ENT + "' ORDER BY t.date DESC LIMIT 1")[0]?.[0];
const arretAncien = sql("SELECT li.arret_id FROM livraisons li JOIN arrets a ON a.id=li.arret_id JOIN tournees t ON t.id=a.tournee_id WHERE t.date < CURDATE() - INTERVAL 150 DAY AND li.entreprise_id='" + ENT + "' LIMIT 1")[0]?.[0];
const arretChauf = sql(`SELECT li.arret_id FROM livraisons li JOIN arrets a ON a.id=li.arret_id JOIN tournees t ON t.id=a.tournee_id WHERE t.chauffeur_id='${chauf.id}' AND t.date >= CURDATE() - INTERVAL 30 DAY ORDER BY t.date DESC LIMIT 1`)[0]?.[0];
const tourRecente = sql(`SELECT id FROM tournees WHERE chauffeur_id='${chauf.id}' ORDER BY date DESC LIMIT 1`)[0]?.[0];
const lieuId = sql(`SELECT id FROM lieux WHERE entreprise_id='${ENT}' LIMIT 1`)[0]?.[0];
const aujourdhui = new Date().toISOString().slice(0, 10);
const lundi = lundiDe();
const lundiSuivant = lundiDe(new Date(Date.now() + 7 * 864e5));

// Fichiers pour import / export (500 lignes = plafond serveur ; 5 000 produits pour l'import catalogue)
const lignesImport = ['Nom;Adresse;Heure début;Heure fin'];
for (let i = 1; i <= 500; i++) lignesImport.push(`Magasin test ${i};${i} rue de la Paix 69002 Lyon;07:00;10:00`);
const csvImport = Buffer.from(lignesImport.join('\n'), 'utf8');
const tableExport = [['Ordre', 'Nom', 'Adresse', 'Arrivée']]; for (let i = 1; i <= 500; i++) tableExport.push([i, `Magasin ${i}`, `${i} rue de la Paix`, '07:30']);
const csvProduits = ['Code-barres;Libellé;Catégorie', ...Array.from({ length: 5000 }, (_, i) => `4${String(900000000000 + i).padStart(12, '0')};Produit import ${i};Fruits`)].join('\n');

// ------------------------------------------------------------------ scénarios (rôle, payload) ; froid = série à cache vidé
const scenarios = [];
const add = (nom, s, payload, opt = {}) => scenarios.push({ nom, s, payload, ...opt });
add('auth.login', null, null, { special: 'login' });
add('auth.me', chauf, () => ({}));
add('places.list', dispatcher, () => ({}));
add('tourtypes.list', dispatcher, () => ({}));
add('tourtypes.stats', dispatcher, () => ({}));
add('tourtypes.get (12-20 pts)', dispatcher, () => ({ id: typeNormal }), { action: 'tourtypes.get' });
add('tourtypes.get (99 pts)', dispatcher, () => ({ id: typeGros }), { action: 'tourtypes.get' });
add('planning.week (semaine courante)', dispatcher, () => ({ date: lundi }), { action: 'planning.week' });
add('planning.week (semaine suivante)', dispatcher, () => ({ date: lundiSuivant }), { action: 'planning.week' });
add('planning.problemes', dispatcher, () => ({ date: lundi }));
add('bureau.compteurs', dispatcher, () => ({}));
add('live.today', dispatcher, () => ({}));
add('users.list', admin, () => ({}));
add('planning.mine (chauffeur)', chauf, () => ({ date: lundi }), { action: 'planning.mine' });
add('tours.today (chauffeur)', chauf, () => ({}), { action: 'tours.today' });
add('history.list 30j (chauffeur)', chauf, () => ({ periode: '30j' }), { action: 'history.list' });
add('history.list 12 mois (chauffeur)', chauf, () => ({ periode: 'annee' }), { action: 'history.list' });
add('history.detail (chauffeur)', chauf, () => ({ id: tourRecente }), { action: 'history.detail' });
for (const [section, action] of [['apercu', 'stats.apercu'], ['tournees', 'stats.tournees'], ['chauffeurs', 'stats.chauffeurs'], ['magasins', 'stats.magasins'], ['produits', 'stats.produits'], ['recommandations', 'stats.recommandations']]) {
  for (const [lib, per] of [['1 mois', '30j'], ['3 mois', '3m'], ['12 mois', 'annee']]) add(`${action} ${lib}`, dispatcher, () => ({ periode: per }), { action, froid: true });
}
add('historique.tournees 30j', dispatcher, () => ({ periode: '30j', limite: 50, decalage: 0, listes: true }), { action: 'historique.tournees' });
add('historique.tournees 12 mois', dispatcher, () => ({ periode: 'annee', limite: 50, decalage: 0, listes: true }), { action: 'historique.tournees' });
add('historique.tournees 12 mois + recherche', dispatcher, () => ({ periode: 'annee', limite: 50, decalage: 0, recherche: 'Lieu 0001' }), { action: 'historique.tournees' });
add('historique.detail', dispatcher, () => ({ id: tourRecente, type: 'tournee' }), { action: 'historique.detail' });
add('livraison.fiche (récente, avec photos)', dispatcher, () => ({ arret_id: arretRecent }), { action: 'livraison.fiche' });
add('livraison.fiche (ancienne, sans photos)', dispatcher, () => ({ arret_id: arretAncien }), { action: 'livraison.fiche' });
add('produits.catalogue (complet)', prep, () => ({}), { action: 'produits.catalogue' });
add('produits.catalogue (delta 1 h)', prep, () => ({ depuis: new Date(Date.now() - 3600e3).toISOString().slice(0, 19) }), { action: 'produits.catalogue' });
add('preparation.semaine', prep, () => ({ date: lundi }), { action: 'preparation.semaine' });
add('repartition.disponibles', dispatcher, () => ({ date: lundiSuivant }), { action: 'repartition.disponibles' });
add('protocoles.parametres', admin, () => ({}));
add('livraison.config', chauf, () => ({}));
add('model (CSV)', dispatcher, () => ({}), { action: 'model', brut: true, requete: '&format=csv' });
add('export (500 lignes CSV)', dispatcher, () => ({ format: 'csv', table: tableExport, filename: 'export.csv' }), { action: 'export', brut: true });
add('export (500 lignes XLSX)', dispatcher, () => ({ format: 'xlsx', table: tableExport, filename: 'export.xlsx' }), { action: 'export', brut: true });
add('import (CSV 500 lignes)', dispatcher, () => ({ filename: 'tournee.csv', data: csvImport.toString('base64') }), { action: 'import' });
add('import (2 000 lignes → refus attendu)', dispatcher, () => ({ filename: 'gros.csv', data: Buffer.from(['Nom;Adresse;Heure début;Heure fin', ...Array.from({ length: 2000 }, (_, i) => `Magasin ${i};${i} rue de la Paix 69002 Lyon;07:00;10:00`)].join('\n')).toString('base64') }), { action: 'import', tolererErreurs: true, n: 5 });
add('import (4 imports de 500 en rafale)', null, null, { special: 'rafale' });
add('produits.import.analyser (5 000 lignes)', prep, null, { action: 'produits.import.analyser', special: 'multipart' });

// ------------------------------------------------------------------ exécution
const resultats = [];
async function executer(sc) {
  const action = sc.action || sc.nom;
  const memAvant = taille(LOG_MEM); const lentAvant = taille(LOG_LENT);
  const mesures = [];
  const session = sc.s; if (session) session.mesures = mesures;
  let froid = null;
  if (sc.froid) {
    // Série à froid : cache invalidé avant chaque appel (2 à 3 essais selon la durée).
    const ms = [];
    for (let i = 0; i < (RAPIDE ? 1 : 3); i++) {
      invaliderStats();
      const r = await session.call(action, sc.payload(), { timeoutMs: 300000 });
      ms.push(r.ms);
      if (r.ms > 20000) break;
    }
    froid = resumer(ms);
    mesures.length = 0;
  }
  const memFroid = memoireTranche(lireDepuis(LOG_MEM, memAvant));
  if (sc.special === 'rafale') {
    // 4 imports de 500 lignes lancés en même temps (par 4 dispatchers), 5 rafales.
    const comptes = [dispatcher, ...[2, 3, 4].map((k) => new Session(`dispatcher0${k}@principale.stress`))];
    for (const c of comptes.slice(1)) await c.connecter().catch(() => {});
    for (let k = 1; k < comptes.length; k++) if (!comptes[k].cookie) comptes[k] = dispatcher; // moins de 4 dispatchers : même compte, requêtes simultanées
    for (let r = 0; r < 5; r++) {
      const t = performance.now();
      const rep = await Promise.all(comptes.map((c) => c.call('import', { filename: 'tournee.csv', data: csvImport.toString('base64') })));
      mesures.push(...rep.map((x) => ({ action: 'import', ms: x.ms, status: x.status, octets: x.octets, db: x.db })));
    }
  } else if (sc.special === 'login') {
    const email = 'chauffeur002@principale.stress';
    for (let i = 0; i < N; i++) { const s = new Session(email); s.mesures = mesures; await s.connecter(); }
  } else if (sc.special === 'multipart') {
    for (let i = 0; i < Math.min(N, 20); i++) await sc.s.multipart(action, {}, [{ champ: 'fichier', donnees: csvProduits, type: 'text/csv', nom: 'catalogue.csv' }]);
  } else {
    // Nombre d'appels adaptatif : si la moyenne des 3 premiers dépasse 3 s, on s'arrête à 10 appels (noté dans n).
    let cible = N;
    for (let i = 0; i < (sc.n || cible); i++) {
      await session.call(action, sc.payload(), { brut: sc.brut, requete: sc.requete || '', timeoutMs: 300000 });
      if (i === 2 && mesures.slice(-3).reduce((a, m) => a + m.ms, 0) / 3 > SEUIL_LONG_MS) cible = Math.min(N, PALIER === 'XL' ? 5 : 10);
    }
  }
  if (session) session.mesures = null;
  const mem = memoireTranche(lireDepuis(LOG_MEM, memAvant));
  const sqlLent = sqlCoutTranche(lireDepuis(LOG_LENT, lentAvant));
  const ms = mesures.map((m) => m.ms);
  const codes = {}; for (const m of mesures) codes[m.status] = (codes[m.status] || 0) + 1;
  const stat = resumer(ms);
  const dbs = mesures.map((m) => m.db).filter((x) => x != null);
  const res = {
    action: sc.nom, role: sc.s?.role || 'chauffeur', ...stat, octets_moy: Math.round(mesures.reduce((a, m) => a + m.octets, 0) / (mesures.length || 1)),
    db_p50: dbs.length ? resumer(dbs).p50 : null, codes, mem_pic_mo: mem.pic_mo, mem_pic_reel_mo: mem.reel_mo,
    froid, classe: Math.max(stat.p95, froid?.p95 ?? 0) > 2000 ? 'bloquant' : Math.max(stat.p95, froid?.p95 ?? 0) > 800 ? 'lent' : 'ok',
  };
  if (res.classe !== 'ok' && sqlLent) { res.sql_couteux = { duree_s: sqlLent.s, lignes_lues: sqlLent.lignes_lues, lignes_envoyees: sqlLent.lignes_envoyees, sql: sqlLent.sql.slice(0, 2500) }; res.explain = expliquer(sqlLent.sql); }
  console.log(`${res.classe.padEnd(9)} ${sc.nom.padEnd(46)} p50 ${String(stat.p50).padStart(8)} p95 ${String(stat.p95).padStart(8)} ${froid ? 'froid ' + froid.p50 + ' ' : ''} ${Math.round(res.octets_moy / 1024)} Ko  ${mem.pic_mo} Mo  ${JSON.stringify(codes)}`);
  resultats.push(res);
}

const t0 = Date.now();
for (const sc of scenarios) {
  try { await executer(sc); } catch (e) { console.log('ECHEC', sc.nom, e.message); resultats.push({ action: sc.nom, erreur: String(e.message) }); }
}
// tours.sync : un cycle départ → (arrivée, fin sur place)×arrêts pour 3 chauffeurs (tournées du jour)
{
  const mesures = []; const memAvant = taille(LOG_MEM);
  let tourPos = null;
  for (const c of chaufSync) {
    c.mesures = mesures;
    const t = (await c.call('tours.today', {})).json?.data?.tours?.[0];
    if (!t) continue;
    const tourId = crypto.randomUUID(); const stops = t.places.map((p, k) => ({ stopId: crypto.randomUUID(), lieuId: p.id, position: k, p }));
    const ev = (type, o = {}) => ({ id: crypto.randomUUID(), type, tourId, at: new Date().toISOString(), lat: 45.75, lng: 4.85, ...(o.stopId ? { stopId: o.stopId } : {}), data: o.data || {} });
    await c.call('tours.sync', { events: [ev('depart', { data: { stops: stops.map((s) => ({ stopId: s.stopId, position: s.position, place: { id: s.p.id, nom: s.p.nom, adresse: s.p.adresse, lat: s.p.lat, lng: s.p.lng, type: s.p.type }, etaAt: new Date().toISOString() })), plan: { duree_s: 28800, distance_m: 90000 } } })] });
    for (const s of stops.slice(0, 8)) {
      await c.call('tours.sync', { events: [ev('arrivee', { stopId: s.stopId, data: { position: s.position, place: { id: s.p.id, nom: s.p.nom, adresse: s.p.adresse, lat: s.p.lat, lng: s.p.lng, type: s.p.type } } })] });
      await c.call('tours.sync', { events: [ev('fin_sur_place', { stopId: s.stopId, data: { duree_s: 600, position: s.position } })] });
    }
    if (!tourPos) tourPos = { c, tourId };
    c.mesures = null;
  }
  // tours.position : 50 positions GPS sur une tournée réellement démarrée (celle créée ci-dessus)
  if (tourPos) {
    const mp = []; tourPos.c.mesures = mp;
    for (let i = 0; i < N; i++) await tourPos.c.call('tours.position', { tourId: tourPos.tourId, lat: 45.75 + i / 5000, lng: 4.85, at: new Date().toISOString() });
    tourPos.c.mesures = null;
    const codes = {}; for (const m of mp) codes[m.status] = (codes[m.status] || 0) + 1;
    const st = resumer(mp.map((m) => m.ms));
    resultats.push({ action: 'tours.position', role: 'chauffeur', ...st, octets_moy: Math.round(mp.reduce((a, m) => a + m.octets, 0) / (mp.length || 1)), codes, classe: st.p95 > 2000 ? 'bloquant' : st.p95 > 800 ? 'lent' : 'ok' });
    console.log(`tours.position n=${st.n} p50 ${st.p50} p95 ${st.p95} ${JSON.stringify(codes)}`);
  }
  const syncs = mesures.filter((m) => m.action === 'tours.sync');
  const codes = {}; for (const m of syncs) codes[m.status] = (codes[m.status] || 0) + 1;
  const st = resumer(syncs.map((m) => m.ms));
  const mem = memoireTranche(lireDepuis(LOG_MEM, memAvant));
  resultats.push({ action: 'tours.sync (1 événement par lot)', role: 'chauffeur', ...st, octets_moy: Math.round(syncs.reduce((a, m) => a + m.octets, 0) / (syncs.length || 1)), codes, mem_pic_mo: mem.pic_mo, classe: st.p95 > 2000 ? 'bloquant' : st.p95 > 800 ? 'lent' : 'ok' });
  console.log(`tours.sync n=${st.n} p50 ${st.p50} p95 ${st.p95} ${JSON.stringify(codes)}`);
}

const tailleBase = sql("SELECT ROUND(SUM(data_length+index_length)/1048576,1) FROM information_schema.tables WHERE table_schema='prime_stress'")[0][0];
const sortie = { etape: 2, palier: PALIER, profil: PROFIL, date: new Date().toISOString(), duree_s: Math.round((Date.now() - t0) / 1000), base_mo: Number(tailleBase), n_par_action: N, url: BASE, resultats };
ecrireResultat(`etape2-${PALIER}-${PROFIL}.json`, sortie);
const lents = resultats.filter((r) => r.classe && r.classe !== 'ok');
console.log(`\nTerminé en ${sortie.duree_s} s : ${resultats.length} scénarios, ${lents.filter((r) => r.classe === 'lent').length} lents, ${lents.filter((r) => r.classe === 'bloquant').length} bloquants. Base ${tailleBase} Mo.`);
