// Client HTTP du stress test : session, jeton CSRF, en-têtes comme l'application (X-Requested-With, Origin).
// Refuse toute adresse autre que le poste local. Sans dépendance (fetch de Node).
import { performance } from 'node:perf_hooks';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const BASE = process.env.STRESS_URL || 'http://127.0.0.1:8090';
export const MDP = 'StressTest1x';
const hote = new URL(BASE).hostname;
if (!['127.0.0.1', 'localhost'].includes(hote)) { console.error(`Refus : ${hote} n'est pas le poste local.`); process.exit(1); }
const ORIGINE = new URL(BASE).origin;

export const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
export const alea = (a, b) => a + Math.random() * (b - a);
export function percentile(tries, p) { if (!tries.length) return 0; return tries[Math.min(tries.length - 1, Math.max(0, Math.ceil(p * tries.length) - 1))]; }
export function resumer(valeurs) {
  const t = [...valeurs].sort((a, b) => a - b);
  return { n: t.length, p50: +percentile(t, 0.5).toFixed(1), p95: +percentile(t, 0.95).toFixed(1), p99: +percentile(t, 0.99).toFixed(1), max: +(t.at(-1) ?? 0).toFixed(1), moy: +(t.reduce((a, b) => a + b, 0) / (t.length || 1)).toFixed(1) };
}

export class Session {
  constructor(email, role = '') { this.email = email; this.role = role; this.cookie = ''; this.csrf = ''; this.id = ''; this.mesures = null; this.etags = new Map(); }
  entetes(json = true) {
    const e = { 'X-Requested-With': 'PrimeLogistics', Origin: ORIGINE };
    if (this.cookie) { e.Cookie = `pl_session=${this.cookie}`; e['X-CSRF-Token'] = this.csrf; }
    if (json) e['Content-Type'] = 'application/json';
    return e;
  }
  /** Appel JSON. Renvoie {status, json, ms, octets, db, texte}. Enregistre dans this.mesures si défini. */
  async call(action, corps = {}, { etag = false, requete = '', methode = 'POST', timeoutMs = 120000, brut = false } = {}) {
    const entetes = this.entetes(methode === 'POST');
    if (etag && this.etags.has(action)) entetes['If-None-Match'] = this.etags.get(action);
    const t0 = performance.now();
    let status = 0; let octets = 0; let db = null; let json = null; let erreur = null; let buf = Buffer.alloc(0);
    try {
      const res = await fetch(`${BASE}/api/?action=${action}${requete}`, { method: methode, headers: entetes, body: methode === 'POST' ? JSON.stringify(corps) : undefined, signal: AbortSignal.timeout(timeoutMs) });
      buf = Buffer.from(await res.arrayBuffer());
      status = res.status; octets = buf.length;
      const m = /db;dur=([\d.]+)/.exec(res.headers.get('server-timing') || '');
      if (m) db = Number(m[1]);
      if (action === 'auth.login') {
        const c = (res.headers.getSetCookie?.() || []).map((x) => /pl_session=([a-f0-9]{64})/.exec(x)).find(Boolean);
        if (c) this.cookie = c[1];
      }
      const et = res.headers.get('etag'); if (et && etag) this.etags.set(action, et);
      if (!brut && (res.headers.get('content-type') || '').includes('json')) { try { json = JSON.parse(buf.toString('utf8')); } catch { json = null; } }
    } catch (e) { status = 0; erreur = e?.name || String(e); }
    const ms = performance.now() - t0;
    this.mesures?.push({ action, ms, status, octets, db, erreur });
    return { status, json, ms, octets, db, erreur, texte: brut ? '' : undefined, buf: brut ? buf : undefined };
  }
  /** Envoi multipart (photos, signatures, import produits). */
  async multipart(action, champs, fichiers, { requete = '' } = {}) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(champs)) fd.append(k, String(v));
    for (const f of fichiers) fd.append(f.champ, new Blob([f.donnees], { type: f.type }), f.nom);
    const t0 = performance.now();
    let status = 0; let json = null; let octets = 0; let erreur = null;
    try {
      const res = await fetch(`${BASE}/api/?action=${action}${requete}`, { method: 'POST', headers: this.entetes(false), body: fd, signal: AbortSignal.timeout(120000) });
      const buf = Buffer.from(await res.arrayBuffer()); status = res.status; octets = buf.length;
      try { json = JSON.parse(buf.toString('utf8')); } catch { json = null; }
    } catch (e) { erreur = e?.name || String(e); }
    const ms = performance.now() - t0;
    this.mesures?.push({ action, ms, status, octets, db: null, erreur });
    return { status, json, ms, octets, erreur };
  }
  async connecter() {
    const r = await this.call('auth.login', { email: this.email, password: MDP });
    if (r.status !== 200 || !this.cookie) throw new Error(`Connexion refusée pour ${this.email} (HTTP ${r.status}) ${JSON.stringify(r.json)?.slice(0, 200)}`);
    this.csrf = String(r.json?.data?.csrf || '');
    this.id = String(r.json?.data?.utilisateur?.id || '');
    return r;
  }
}

/** Requête SQL en lecture sur la base de stress (CLI mysql de Laragon, port dédié 3399). */
export function sql(requete, base = 'prime_stress') {
  const sortie = execFileSync('C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe', ['-uroot', '-h127.0.0.1', '-P3399', '-N', '-B', base, '-e', requete], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return sortie.trim() === '' ? [] : sortie.trim().split('\n').map((l) => l.split('\t'));
}
export function ecrireResultat(nom, objet) {
  const dossier = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\//, '')), '..', 'resultats');
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(path.join(dossier, nom), JSON.stringify(objet, null, 1));
}
export const lundiDe = (d = new Date()) => { const x = new Date(d); const j = (x.getDay() + 6) % 7; x.setDate(x.getDate() - j); return x.toISOString().slice(0, 10); };
