#!/usr/bin/env node
// Test de charge LOCAL (v1.5-perf) : chauffeurs (connexion, tours.today, tours.sync, tours.position) et
// bureau (live.today avec ETag, historique, statistiques, fiches avec photos), montée en charge par paliers
// puis pic de requêtes simultanées. Sans dépendance externe (fetch de Node), base de TEST uniquement.
//
// Prérequis : php tests/support/home-fixture.php setup ; serveur lancé avec PRIME_LOGISTICS_CONFIG ;
// php tests/support/charge-fixture.php setup --url=<même url>.
// Usage : node scripts/test-charge.mjs --url=http://127.0.0.1:8021 [--chauffeurs=30] [--bureau=5] [--duree=120]
//         [--pic=60] [--pic-duree=10] [--seulement-pic] [--etiquette=texte] [--sortie=fichier.json]
// Refuse toute adresse autre que le poste local (jamais IONOS ni un lien Cloudflare).
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileP = promisify(execFile);
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const URL_BASE = String(args.url || 'http://127.0.0.1:8021').replace(/\/+$/, '');
const NB_CHAUFFEURS = Math.min(30, Number(args.chauffeurs || 30));
const NB_BUREAU = Math.min(5, Number(args.bureau || 5));
const DUREE = Number(args.duree || 120);
const PIC = Number(args.pic || 60);
const PIC_DUREE = Number(args['pic-duree'] || 10);
const SEULEMENT_PIC = Boolean(args['seulement-pic']);
const ETIQUETTE = String(args.etiquette || '');
const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SORTIE = String(args.sortie || path.join(racine, 'tests', 'output', 'charge-resultats.json'));
const MDP = 'ChargeTest1x';
const INTERVALLE_EVENEMENT_MS = 4000;
const INTERVALLE_POSITION_MS = 15000;

const hote = new URL(URL_BASE).hostname;
if (!['127.0.0.1', 'localhost', '[::1]'].includes(hote)) {
  console.error(`Refus : ${hote} n'est pas le poste local (test de charge local uniquement).`);
  process.exit(1);
}
const ORIGINE = new URL(URL_BASE).origin;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const alea = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ mesures
let phase = 'prep';
const mesures = []; // {phase, action, ms, status, octets, db}
function enregistrer(action, ms, status, octets, db) {
  mesures.push({ phase, action, ms, status, octets, db });
}
function percentile(trie, p) {
  if (trie.length === 0) return 0;
  return trie[Math.min(trie.length - 1, Math.max(0, Math.ceil(p * trie.length) - 1))];
}
function resumer(lignes, dureeS) {
  const parAction = new Map();
  for (const l of lignes) {
    if (!parAction.has(l.action)) parAction.set(l.action, []);
    parAction.get(l.action).push(l);
  }
  const sortie = [];
  for (const [action, ls] of parAction) {
    const ms = ls.map((l) => l.ms).sort((a, b) => a - b);
    const dbs = ls.filter((l) => l.db != null).map((l) => l.db);
    const e4 = ls.filter((l) => l.status >= 400 && l.status < 500).length;
    const e5 = ls.filter((l) => l.status >= 500).length;
    const e0 = ls.filter((l) => l.status === 0).length;
    sortie.push({
      action, n: ls.length, mediane: Math.round(percentile(ms, 0.5)), p95: Math.round(percentile(ms, 0.95)), p99: Math.round(percentile(ms, 0.99)),
      max: Math.round(ms[ms.length - 1]), n429: ls.filter((l) => l.status === 429).length, e4xx: e4, e5xx: e5, reseau: e0,
      taux_erreur: ls.length ? Number((((e4 + e5 + e0) / ls.length) * 100).toFixed(1)) : 0,
      debit: Number((ls.length / Math.max(1, dureeS)).toFixed(2)),
      octets_moy: Math.round(ls.reduce((s, l) => s + l.octets, 0) / ls.length),
      db_moy: dbs.length ? Math.round(dbs.reduce((s, v) => s + v, 0) / dbs.length) : null,
    });
  }
  return sortie.sort((a, b) => b.p95 - a.p95);
}

// ------------------------------------------------------------------ client HTTP
class Session {
  constructor(email, role) { this.email = email; this.role = role; this.cookie = ''; this.csrf = ''; this.etags = new Map(); this.id = ''; }
  async call(action, corps = {}, { etag = false, methode = 'POST', requete = '', sansMesure = false } = {}) {
    const entetes = { 'X-Requested-With': 'PrimeLogistics', Origin: ORIGINE };
    if (this.cookie) { entetes.Cookie = `pl_session=${this.cookie}`; entetes['X-CSRF-Token'] = this.csrf; }
    let body;
    if (methode === 'POST') { entetes['Content-Type'] = 'application/json'; body = JSON.stringify(corps); }
    if (etag && this.etags.has(action)) entetes['If-None-Match'] = this.etags.get(action);
    const t0 = performance.now();
    let status = 0; let octets = 0; let db = null; let json = null;
    try {
      const res = await fetch(`${URL_BASE}/api/?action=${action}${requete}`, { method: methode, headers: entetes, body, signal: AbortSignal.timeout(60000) });
      const buf = Buffer.from(await res.arrayBuffer());
      status = res.status; octets = buf.length;
      const st = res.headers.get('server-timing') || '';
      const m = /db;dur=([\d.]+)/.exec(st);
      if (m) db = Number(m[1]);
      if (action === 'auth.login') {
        const c = (res.headers.getSetCookie?.() || []).map((x) => /pl_session=([a-f0-9]{64})/.exec(x)).find(Boolean);
        if (c) this.cookie = c[1];
      }
      const et = res.headers.get('etag');
      if (et && etag) this.etags.set(action, et);
      if ((res.headers.get('content-type') || '').includes('json')) { try { json = JSON.parse(buf.toString('utf8')); } catch { json = null; } }
    } catch { status = 0; }
    const ms = performance.now() - t0;
    if (!sansMesure) enregistrer(action === 'medias.get' && requete.includes('mini') ? 'medias.get(mini)' : action, ms, status, octets, db);
    return { status, json, ms };
  }
  async connecter() {
    const r = await this.call('auth.login', { email: this.email, password: MDP });
    if (r.status !== 200 || !this.cookie) throw new Error(`Connexion refusée pour ${this.email} (HTTP ${r.status})`);
    this.csrf = String(r.json?.data?.csrf || '');
    this.id = String(r.json?.data?.utilisateur?.id || '');
  }
}

// ------------------------------------------------------------------ chauffeur
const evenementsEnvoyes = []; // {id, type, tourId, stopId, statut}
const lotsParChauffeur = new Map(); // index -> événements complets (rejeu)
const stats = { fin_sur_place_recus: 0, depart_recus: 0, sync_refus: 0, sync_erreur: 0 };
let arret = false;

class Chauffeur {
  constructor(i, session) { this.i = i; this.s = session; this.tourId = null; this.demarree = false; this.file = []; this.places = new Map(); this.surPlace = null; this.fini = false; this.prochainEvt = 0; this.prochainPos = 0; this.prochainToday = 0; this.cible = null; this.termine = false; }
  async init() {
    const r = await this.s.call('tours.today', {});
    const tour = r.json?.data?.tours?.[0];
    if (!tour) throw new Error(`Pas de tournée aujourd'hui pour ${this.s.email}`);
    for (const p of tour.places) this.places.set(p.id, p);
    this.ordre = tour.places.map((p) => p.id);
    if (tour.tournee_id && tour.tournee_statut === 'en_cours') {
      this.tourId = tour.tournee_id; this.demarree = true;
      this.file = (tour.tournee_arrets || []).map((a, k) => ({ stopId: a.id, lieuId: a.lieu_id, position: k, statut: a.statut })).filter((a) => a.statut === 'prevu');
    } else {
      this.tourId = randomUUID();
      this.file = this.ordre.map((lieuId, k) => ({ stopId: randomUUID(), lieuId, position: k, statut: 'prevu' }));
      this.nouveau = true;
    }
    lotsParChauffeur.set(this.i, []);
  }
  evt(type, extra = {}) {
    const place = extra.lieuId ? this.places.get(extra.lieuId) : null;
    const e = { id: randomUUID(), type, tourId: this.tourId, at: new Date().toISOString(), lat: place?.lat ?? 45.75, lng: place?.lng ?? 4.85, ...(extra.stopId ? { stopId: extra.stopId } : {}), data: extra.data || {} };
    return e;
  }
  async envoyer(evenements) {
    const r = await this.s.call('tours.sync', { events: evenements });
    const resultats = r.json?.data?.results || [];
    for (const e of evenements) {
      const res = resultats.find((x) => x.id === e.id);
      const statut = res?.status || (r.status === 429 ? 'limite' : `http${r.status}`);
      evenementsEnvoyes.push({ id: e.id, type: e.type, tourId: e.tourId, stopId: e.stopId || null, statut });
      if (statut === 'recu') {
        lotsParChauffeur.get(this.i).push(e);
        if (e.type === 'fin_sur_place') stats.fin_sur_place_recus++;
        if (e.type === 'depart') stats.depart_recus++;
      } else if (statut === 'refuse') stats.sync_refus++;
      else if (statut === 'erreur') stats.sync_erreur++;
    }
    return r;
  }
  async tick(maintenant) {
    if (maintenant >= this.prochainToday) { this.prochainToday = maintenant + 20000; await this.s.call('tours.today', {}); }
    if (this.demarree && !this.termine && maintenant >= this.prochainPos) {
      this.prochainPos = maintenant + INTERVALLE_POSITION_MS;
      await this.s.call('tours.position', { tourId: this.tourId, lat: 45.75 + alea(0, 0.02), lng: 4.85 + alea(0, 0.02), at: new Date().toISOString() });
    }
    if (this.fini || maintenant < this.prochainEvt) return;
    this.prochainEvt = maintenant + INTERVALLE_EVENEMENT_MS + alea(-800, 800);
    if (!this.demarree) {
      const stops = this.file.map((a) => ({ stopId: a.stopId, position: a.position, place: this.placeEvt(a.lieuId), etaAt: new Date(Date.now() + 3600000 * (a.position + 1) / 4).toISOString() }));
      const r = await this.envoyer([this.evt('depart', { data: { stops, plan: { duree_s: 28800, distance_m: 90000 } } })]);
      if (r.json?.data?.results?.[0]?.status === 'recu') this.demarree = true;
      return;
    }
    if (this.surPlace) {
      const a = this.surPlace; this.surPlace = null;
      await this.envoyer([this.evt('fin_sur_place', { stopId: a.stopId, lieuId: a.lieuId, data: { duree_s: Math.round(alea(240, 900)), position: a.position, place: this.placeEvt(a.lieuId) } })]);
      return;
    }
    const prochain = this.file.shift();
    if (!prochain) {
      this.fini = true;
      // Un chauffeur sur cinq termine sa tournée ; les autres restent « en cours » (le bureau les voit actifs pendant le pic).
      if (this.i % 5 !== 0) return;
      this.termine = true;
      await this.envoyer([this.evt('fin_tournee', { data: { distance_m: 88000, conduite_s: 7200, sur_place_s: 14000, pauses_s: 0, retour_depot: false } })]);
      return;
    }
    // Une fois sur quatre : trajet + arrivée dans le même lot (comme une file hors ligne rattrapée).
    const lot = [];
    if (Math.random() < 0.25) lot.push(this.evt('y_aller', { stopId: prochain.stopId, lieuId: prochain.lieuId, data: {} }));
    lot.push(this.evt('arrivee', { stopId: prochain.stopId, lieuId: prochain.lieuId, data: { position: prochain.position, place: this.placeEvt(prochain.lieuId) } }));
    this.surPlace = prochain;
    await this.envoyer(lot);
  }
  placeEvt(lieuId) {
    const p = this.places.get(lieuId);
    return p ? { id: p.id, nom: p.nom, adresse: p.adresse, lat: p.lat, lng: p.lng, type: p.type } : null;
  }
}

async function boucleChauffeur(c) {
  while (!arret) {
    const t = Date.now();
    try { await c.tick(t); } catch (e) { console.error(`chauffeur ${c.i}:`, e.message); }
    await dormir(400);
  }
}

// ------------------------------------------------------------------ bureau
let fiches = [];
async function boucleBureau(s, k) {
  const prochain = { live: 0, histo: Date.now() + 2000 * k, stats: Date.now() + 3000 * k, fiche: Date.now() + 1500 * k };
  while (!arret) {
    const t = Date.now();
    try {
      if (t >= prochain.live) { prochain.live = t + 5000; await s.call('live.today', {}, { etag: true }); }
      if (t >= prochain.histo) { prochain.histo = t + 20000; await s.call('historique.tournees', { periode: '30j' }); }
      if (t >= prochain.stats) {
        prochain.stats = t + 30000;
        for (const a of ['stats.apercu', 'stats.tournees', 'stats.chauffeurs', 'stats.magasins']) await s.call(a, { periode: '30j' });
      }
      if (t >= prochain.fiche) { prochain.fiche = t + 12000; await ouvrirFiche(s); }
    } catch (e) { console.error(`bureau ${k}:`, e.message); }
    await dormir(300);
  }
}
async function ouvrirFiche(s) {
  const f = fiches[Math.floor(Math.random() * fiches.length)];
  if (!f) return;
  const r = await s.call('livraison.fiche', { arret_id: f.arret_id });
  const medias = r.json?.data?.livraison?.medias || [];
  for (const m of medias) await s.call('medias.get', {}, { methode: 'GET', requete: `&id=${m.id}&taille=mini` });
  if (medias[0]) await s.call('medias.get', {}, { methode: 'GET', requete: `&id=${medias[0].id}` });
}

// ------------------------------------------------------------------ pic
async function pic(tousChauffeurs, bureaux, nb, dureeS) {
  const chauffeurs = tousChauffeurs.filter((c) => c.demarree && !c.termine);
  const fin = Date.now() + dureeS * 1000;
  const mix = [
    [35, async (w) => bureaux[w % bureaux.length].call('live.today', {})],
    [15, async (w) => chauffeurs[w % chauffeurs.length].s.call('tours.today', {})],
    [15, async (w) => bureaux[w % bureaux.length].call('historique.tournees', { periode: '30j' })],
    [10, async (w) => bureaux[w % bureaux.length].call('stats.apercu', { periode: '30j' })],
    [10, async (w) => { const c = chauffeurs[w % chauffeurs.length]; return c.s.call('tours.sync', { events: [c.evt('y_aller', { stopId: randomUUID(), data: {} })] }); }],
    [10, async (w) => ouvrirFiche(bureaux[w % bureaux.length])],
    [5, async (w) => chauffeurs[w % chauffeurs.length].s.call('tours.position', { tourId: chauffeurs[w % chauffeurs.length].tourId, lat: 45.76, lng: 4.84, at: new Date().toISOString() })],
  ];
  const total = mix.reduce((s, m) => s + m[0], 0);
  await Promise.all(Array.from({ length: nb }, async (_, w) => {
    while (Date.now() < fin) {
      let tirage = Math.random() * total;
      const choix = mix.find((m) => (tirage -= m[0]) < 0) || mix[0];
      try { await choix[1](w); } catch { /* compté en statut 0 */ }
    }
  }));
}

// ------------------------------------------------------------------ SQL / serveur
const php = (...a) => JSON.parse(execFileSync('php', [path.join(racine, 'tests', 'support', 'charge-controles.php'), ...a], { encoding: 'utf8' }));
const phpAsync = async (...a) => JSON.parse((await execFileP('php', [path.join(racine, 'tests', 'support', 'charge-controles.php'), ...a], { encoding: 'utf8' })).stdout);
const fichierLent = path.join(racine, 'storage', 'logs', 'lent.log');
const fichierMemoire = process.env.CHARGE_MEMOIRE_LOG || '';
const tailleFichier = (f) => (f && fs.existsSync(f) ? fs.statSync(f).size : 0);
function lireDepuis(f, offset) {
  if (!f || !fs.existsSync(f)) return '';
  const fd = fs.openSync(f, 'r'); const taille = fs.fstatSync(fd).size; const buf = Buffer.alloc(Math.max(0, taille - offset));
  fs.readSync(fd, buf, 0, buf.length, offset); fs.closeSync(fd);
  return buf.toString('utf8');
}

// ------------------------------------------------------------------ déroulé
const resultat = { etiquette: ETIQUETTE, url: URL_BASE, date: new Date().toISOString(), params: { chauffeurs: NB_CHAUFFEURS, bureau: NB_BUREAU, duree: DUREE, pic: PIC, picDuree: PIC_DUREE }, phases: {}, hote: { cpu: os.cpus()[0]?.model, coeurs: os.cpus().length } };
const lentOffset = tailleFichier(fichierLent);
const memOffset = tailleFichier(fichierMemoire);
const mysqlAvant = php('mysql');
let maxConnexions = mysqlAvant.Threads_connected; let maxRunning = mysqlAvant.Threads_running;
const echantillonneur = setInterval(async () => {
  try { const m = await phpAsync('mysql'); maxConnexions = Math.max(maxConnexions, m.Threads_connected); maxRunning = Math.max(maxRunning, m.Threads_running); } catch { /* ignoré */ }
}, 2000);

console.log(`# Test de charge ${URL_BASE} — chauffeurs ${NB_CHAUFFEURS}, bureau ${NB_BUREAU}, durée ${DUREE}s${SEULEMENT_PIC ? ' (pic seul)' : ''}`);
phase = 'connexion';
const chauffeurs = []; const bureaux = [];
const debutConnexion = performance.now();
const sessionsC = Array.from({ length: NB_CHAUFFEURS }, (_, i) => new Session(`chauffeur${String(i + 1).padStart(2, '0')}@charge.test`, 'chauffeur'));
const sessionsB = Array.from({ length: NB_BUREAU }, (_, i) => new Session(`bureau${i + 1}@charge.test`, i < 2 ? 'admin' : 'dispatcher'));
for (const s of [...sessionsC, ...sessionsB]) await s.connecter(); // séquentiel : limite de connexions par minute
resultat.phases.connexion = { dureeS: (performance.now() - debutConnexion) / 1000, lignes: resumer(mesures.filter((m) => m.phase === 'connexion'), (performance.now() - debutConnexion) / 1000) };
fiches = php('fiches');
console.log(`connexions OK (${sessionsC.length + sessionsB.length}), ${fiches.length} fiches avec photos`);

// Ordre des chauffeurs : 2 « en cours » pour 1 « pas encore partie », répartis sur les paliers.
const enCours = Array.from({ length: Math.min(20, NB_CHAUFFEURS) }, (_, i) => i);
const frais = Array.from({ length: Math.max(0, NB_CHAUFFEURS - 20) }, (_, i) => 20 + i);
const ordre = [];
while (enCours.length || frais.length) { for (let k = 0; k < 3; k++) { const s = (k === 2 && frais.length) ? frais.shift() : (enCours.shift() ?? frais.shift()); if (s !== undefined) ordre.push(s); } }
for (const i of ordre) { const c = new Chauffeur(i, sessionsC[i]); await c.init(); chauffeurs.push(c); }
const snapAvant = php('snapshot');

const taches = [];
if (!SEULEMENT_PIC) {
  const paliers = [10, 20, 30].map((p) => Math.min(NB_CHAUFFEURS, Math.round((p * NB_CHAUFFEURS) / 30))).filter((p, i, t) => t.indexOf(p) === i);
  const dureePalier = DUREE / paliers.length;
  let demarres = 0; let bureauxDemarres = 0;
  for (const p of paliers) {
    phase = `palier-${p}`;
    const cible = Math.max(1, Math.ceil((NB_BUREAU * p) / NB_CHAUFFEURS));
    while (bureauxDemarres < Math.min(NB_BUREAU, cible)) { taches.push(boucleBureau(sessionsB[bureauxDemarres], bureauxDemarres)); bureauxDemarres++; }
    while (demarres < p) { taches.push(boucleChauffeur(chauffeurs[demarres])); demarres++; }
    console.log(`${phase} : ${demarres} chauffeurs, ${bureauxDemarres} bureau, ${dureePalier.toFixed(0)} s`);
    const t0 = performance.now();
    await dormir(dureePalier * 1000);
    const dureeReelle = (performance.now() - t0) / 1000;
    resultat.phases[phase] = { chauffeurs: p, bureau: bureauxDemarres, dureeS: dureeReelle, lignes: resumer(mesures.filter((m) => m.phase === phase), dureeReelle) };
  }
  arret = true; await Promise.all(taches);
}

// Courbe de saturation : concurrence croissante en boucle fermée (sans temps de réflexion).
const niveaux = String(args.courbe ?? '10,20,30,45').split(',').map(Number).filter(Boolean);
if (args.courbe !== 'non') {
  arret = false;
  for (const n of niveaux) {
    phase = `courbe-${n}`;
    const t0 = performance.now();
    await pic(chauffeurs, sessionsB, n, Number(args['courbe-duree'] || 6));
    const d = (performance.now() - t0) / 1000;
    const ls = mesures.filter((m) => m.phase === phase);
    const tri = ls.map((m) => m.ms).sort((a, b) => a - b);
    resultat.phases[phase] = { dureeS: d, lignes: resumer(ls, d), total: { concurrence: n, n: ls.length, debit: Number((ls.length / d).toFixed(1)), mediane: Math.round(percentile(tri, 0.5)), p95: Math.round(percentile(tri, 0.95)), p99: Math.round(percentile(tri, 0.99)), erreurs: ls.filter((m) => m.status === 0 || m.status >= 400).length } };
    console.log(`${phase} : ${ls.length} requêtes, ${(ls.length / d).toFixed(1)} req/s, médiane ${Math.round(percentile(tri, 0.5))} ms, p95 ${Math.round(percentile(tri, 0.95))} ms`);
    await dormir(1500);
  }
}

// Pic : requêtes simultanées en boucle fermée.
arret = false; phase = `pic-${PIC}`;
console.log(`${phase} : ${PIC} requêtes simultanées pendant ${PIC_DUREE} s`);
const tPic = performance.now();
await pic(chauffeurs, sessionsB, PIC, PIC_DUREE);
const dureePic = (performance.now() - tPic) / 1000;
resultat.phases[phase] = { dureeS: dureePic, lignes: resumer(mesures.filter((m) => m.phase === phase), dureePic) };
const tousPic = mesures.filter((m) => m.phase === phase);
resultat.phases[phase].total = { n: tousPic.length, debit: Number((tousPic.length / dureePic).toFixed(1)), p95: Math.round(percentile(tousPic.map((m) => m.ms).sort((a, b) => a - b), 0.95)) };

// ------------------------------------------------------------------ cohérence
phase = 'controles';
const SYNC_ID = path.join(os.tmpdir(), 'charge-evenements.json');
fs.writeFileSync(SYNC_ID, JSON.stringify(evenementsEnvoyes));
// 1) rejeu : le même lot renvoyé une seconde fois ne doit rien changer.
const snap1 = php('snapshot');
const statutsRejeu = {}; let nbRejoues = 0;
for (const c of chauffeurs) {
  const lot = lotsParChauffeur.get(c.i) || [];
  for (let k = 0; k < lot.length; k += 100) {
    const r = await c.s.call('tours.sync', { events: lot.slice(k, k + 100) });
    for (const x of r.json?.data?.results || []) { statutsRejeu[x.status] = (statutsRejeu[x.status] || 0) + 1; nbRejoues++; }
    if (r.status !== 200) statutsRejeu[`http${r.status}`] = (statutsRejeu[`http${r.status}`] || 0) + 1;
  }
}
const snap2 = php('snapshot');
// 2) lot neuf envoyé deux fois (événement journal seul) : « recu » puis « doublon ».
const essai = chauffeurs.find((c) => c.demarree && !c.termine) || chauffeurs[0]; const lotNeuf = [essai.evt('y_aller', { stopId: randomUUID(), data: {} })];
const premier = await essai.s.call('tours.sync', { events: lotNeuf }); const second = await essai.s.call('tours.sync', { events: lotNeuf });
const lotDeuxFois = { premier: premier.json?.data?.results?.[0]?.status, second: second.json?.data?.results?.[0]?.status };
// 3) suivi en direct vs SQL.
const live = await sessionsB[0].call('live.today', {});
const tours = live.json?.data?.tours || [];
const livresLive = tours.filter((t) => t.id && !String(t.id).startsWith('affectation-')).reduce((s, t) => s + (t.compteurs?.livres || 0), 0);
const coh = php('coherence', SYNC_ID);
const attendu = 30 + stats.fin_sur_place_recus; // 30 arrêts déjà livrés au départ (fixture)
resultat.coherence = {
  ...coh, evenements_envoyes: evenementsEnvoyes.length, statuts_envoyes: evenementsEnvoyes.reduce((o, e) => ((o[e.statut] = (o[e.statut] || 0) + 1), o), {}),
  rejeu: { evenements_rejoues: nbRejoues, statuts: statutsRejeu, empreinte_identique: snap1.empreinte === snap2.empreinte, avant: snap1, apres: snap2, depart_du_test: snapAvant },
  lot_neuf_deux_fois: lotDeuxFois,
  livres: { attendu_fixture_plus_fin_sur_place_recus: attendu, sql: coh.arrets_faits_aujourdhui_sql, suivi_en_direct: livresLive },
  sync: stats,
};

// ------------------------------------------------------------------ serveur : mémoire, MySQL, lenteurs
clearInterval(echantillonneur);
const mysqlApres = php('mysql');
resultat.mysql = { avant: mysqlAvant, apres: mysqlApres, connexions_max_echantillonnees: maxConnexions, threads_running_max: maxRunning, max_used_connections: mysqlApres.Max_used_connections };
const memoire = new Map();
for (const ligne of lireDepuis(fichierMemoire, memOffset).split('\n')) {
  const [a, v] = ligne.split('\t'); if (!a || !v) continue;
  if (!memoire.has(a)) memoire.set(a, []); memoire.get(a).push(Number(v));
}
resultat.memoire_php = { max_octets: Math.max(0, ...[...memoire.values()].flat()), par_action: [...memoire].map(([a, v]) => ({ action: a, n: v.length, max_mo: Number((Math.max(...v) / 1048576).toFixed(1)) })).sort((x, y) => y.max_mo - x.max_mo).slice(0, 8) };
const lentes = lireDepuis(fichierLent, lentOffset).split('\n').filter(Boolean);
resultat.requetes_lentes = { total: lentes.length, lignes: lentes.slice(0, 400) };

// ------------------------------------------------------------------ synthèse
const toutes = mesures.filter((m) => m.phase !== 'connexion' && m.phase !== 'controles' && m.phase !== 'prep');
resultat.global = { requetes: mesures.length, parAction: resumer(toutes, DUREE + PIC_DUREE) };
fs.mkdirSync(path.dirname(SORTIE), { recursive: true });
fs.writeFileSync(SORTIE, JSON.stringify(resultat, null, 2));
for (const [nom, ph] of Object.entries(resultat.phases)) {
  console.log(`\n## ${nom} (${ph.dureeS?.toFixed(0)} s)`);
  console.table((ph.lignes || []).map(({ action, n, mediane, p95, p99, e4xx, e5xx, n429, debit }) => ({ action, n, mediane, p95, p99, e4xx, e5xx, n429, 'req/s': debit })));
}
console.log('\ncohérence :', JSON.stringify({ ...resultat.coherence, rejeu: { ...resultat.coherence.rejeu, avant: undefined, apres: undefined, depart_du_test: undefined } }, null, 1));
console.log('mysql :', JSON.stringify(resultat.mysql));
console.log('mémoire PHP max :', (resultat.memoire_php.max_octets / 1048576).toFixed(1), 'Mo ; requêtes lentes :', resultat.requetes_lentes.total);
console.log(`résultats : ${SORTIE}`);
process.exit(0);
