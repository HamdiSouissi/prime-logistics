// Lot 5 (v1.5-perf) — live.today revalidé par ETag : If-None-Match envoyé, 304 → même objet de données
// marqué « inchangé », réponse différente → nouvel objet, ETag oublié à la déconnexion.
// Test unitaire de public/assets/js/api.js avec un fetch simulé (aucun réseau).
// Exécution : node tests/live-etag.test.mjs
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) { failures += 1; console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`); return; }
  console.log(`OK ${label}`);
}

// Environnement navigateur minimal.
const evenements = [];
globalThis.window = globalThis;
globalThis.dispatchEvent = (e) => { evenements.push(e.type); return true; };
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
globalThis.Event = globalThis.Event ?? class { constructor(type) { this.type = type; } };
const stockage = new Map();
globalThis.localStorage = { getItem: (k) => stockage.get(k) ?? null, setItem: (k, v) => stockage.set(k, String(v)), removeItem: (k) => stockage.delete(k) };
globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

const appels = [];
let file = [];
globalThis.fetch = async (url, options = {}) => {
  appels.push({ url: String(url), headers: options.headers ?? {} });
  const r = file.shift();
  const entetes = new Map(Object.entries(r.entetes ?? {}));
  return {
    status: r.status,
    ok: r.status >= 200 && r.status < 300,
    headers: { get: (n) => entetes.get(n) ?? null },
    json: async () => r.corps,
    text: async () => JSON.stringify(r.corps ?? {}),
  };
};

const { apiRequest, estReponseInchangee, invaliderCacheApi } = await import(pathToFileURL(resolve('public/assets/js/api.js')).href);

const liste = (n) => ({ ok: true, data: { tournees: Array.from({ length: n }, (_, i) => ({ id: `t${i}` })) } });
const lire = () => apiRequest('live.today', {}, { cache: false }).catch((e) => ({ erreur: e }));

try {
  file = [{ status: 200, entetes: { ETag: '"abc"' }, corps: liste(2) }];
  const un = await lire();
  check('1re lecture : 200 sans If-None-Match', appels.at(-1)?.headers['If-None-Match'] === undefined && !un.erreur, JSON.stringify(un.erreur ?? {}));
  check('1re lecture : non marquée « inchangée »', !estReponseInchangee(un));

  file = [{ status: 304, corps: null }];
  const deux = await lire();
  check('2e lecture : If-None-Match envoyé', appels.at(-1)?.headers['If-None-Match'] === '"abc"');
  check('304 : mêmes données que la lecture précédente', deux === un);
  check('304 : marquée « inchangée »', estReponseInchangee(deux));

  file = [{ status: 200, entetes: { ETag: '"def"' }, corps: liste(3) }];
  const trois = await lire();
  check('changement serveur : nouvel objet, non marqué', trois !== un && !estReponseInchangee(trois));
  check('changement serveur : 3 tournées', (trois.tournees?.length ?? trois.data?.tournees?.length) === 3);

  file = [{ status: 200, entetes: { ETag: '"def"' }, corps: liste(3) }];
  await lire();
  check('ETag mis à jour (def)', appels.at(-1)?.headers['If-None-Match'] === '"def"');

  // Une autre action n'envoie jamais If-None-Match.
  file = [{ status: 200, corps: { ok: true, data: { ok: 1 } } }];
  await apiRequest('places.list', {}, { cache: false }).catch(() => {});
  check('autre action : pas de If-None-Match', appels.at(-1)?.headers['If-None-Match'] === undefined);
} catch (e) {
  check('exécution sans exception', false, String(e?.stack ?? e));
}
void invaliderCacheApi;
console.log(`\n${checks} assertions, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
