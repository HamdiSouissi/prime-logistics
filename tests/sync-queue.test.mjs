// Audit V1.3.1 (QUA-01 / QUA-03) — file d'envoi hors ligne (public/assets/js/sync-queue.js).
// Test Node pur (sans navigateur ni Playwright) : IndexedDB, localStorage et fetch sont simulés.
// Contrôles : ordre d'envoi, accusés recu/doublon, refus signalé et journalisé (jamais perdu
// en silence), « erreur » serveur conservée, backoff après échec réseau, aperçu = rien d'envoyé.
// Exécution : node tests/sync-queue.test.mjs

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`);
    return;
  }
  console.log(`OK ${label}`);
}

// ------------------------------------------------------------ IndexedDB minimal
function fauxIndexedDB() {
  const bases = new Map();
  const asynchrone = (fn) => setTimeout(fn, 0);
  function creerBase(nom) {
    const tables = new Map();
    return {
      nom,
      tables,
      objectStoreNames: { contains: (n) => tables.has(n), [Symbol.iterator]: () => tables.keys() },
      createObjectStore(n, { keyPath }) { tables.set(n, { keyPath, lignes: new Map() }); },
      close() {},
      transaction(noms) {
        const tx = { oncomplete: null, onerror: null, onabort: null };
        const requete = (fn) => {
          const r = { result: undefined, onsuccess: null };
          r.result = fn();
          return r;
        };
        tx.objectStore = (n) => {
          const t = tables.get(n);
          return {
            put: (v) => requete(() => { t.lignes.set(v[t.keyPath], structuredClone(v)); return v[t.keyPath]; }),
            get: (k) => requete(() => structuredClone(t.lignes.get(k))),
            getAll: () => requete(() => [...t.lignes.values()].map((v) => structuredClone(v))),
            delete: (k) => requete(() => { t.lignes.delete(k); }),
            count: () => requete(() => t.lignes.size),
            clear: () => requete(() => { t.lignes.clear(); }),
          };
        };
        asynchrone(() => tx.oncomplete?.());
        return tx;
      },
    };
  }
  return {
    open(nom) {
      const requete = { result: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      asynchrone(() => {
        let base = bases.get(nom);
        if (!base) {
          base = creerBase(nom);
          bases.set(nom, base);
          requete.result = base;
          requete.onupgradeneeded?.();
        }
        requete.result = base;
        requete.onsuccess?.();
      });
      return requete;
    },
  };
}

const stockage = new Map();
globalThis.localStorage = {
  getItem: (k) => (stockage.has(k) ? stockage.get(k) : null),
  setItem: (k, v) => stockage.set(k, String(v)),
  removeItem: (k) => stockage.delete(k),
  key: (i) => [...stockage.keys()][i] ?? null,
  get length() { return stockage.size; },
};
globalThis.indexedDB = fauxIndexedDB();
const evenementsFenetre = [];
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.dispatchEvent = (e) => { evenementsFenetre.push(e.detail); return true; };
globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
globalThis.setInterval = () => 0;
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const avertissements = [];
console.warn = (...args) => { avertissements.push(args.join(' ')); };

// --------------------------------------------------------------- fetch simulé
let reponseSync = () => ({ results: [] });
let lotsEnvoyes = [];
let reseauCoupe = false;
let statutHttpForce = null;
// V1.3.x : statut HTTP ciblé par action (404 sur une seule tournée, 500 sur une autre…).
let statutParRequete = null;
let apercuActif = false;
globalThis.fetch = async (url, options) => {
  if (reseauCoupe) throw new TypeError('Failed to fetch');
  const action = decodeURIComponent(String(url).split('action=')[1] ?? '');
  let corps = {};
  try {
    corps = JSON.parse(options?.body ?? '{}');
  } catch {
    corps = {};
  }
  // statutParRequete peut renvoyer un nombre (statut seul) ou { status, code } (code d'erreur explicite).
  const forceRequete = statutParRequete ? statutParRequete(action, corps) : null;
  const statutForce = typeof forceRequete === 'object' && forceRequete !== null ? forceRequete.status : forceRequete;
  const codeForce = typeof forceRequete === 'object' && forceRequete !== null ? forceRequete.code : null;
  const statut = statutForce ?? statutHttpForce;
  if (statut !== null) {
    return {
      ok: false,
      status: statut,
      json: async () => ({ ok: false, error: { code: codeForce ?? 'SERVER_ERROR', message: `HTTP ${statut}` } }),
    };
  }
  let data;
  if (action === 'auth.me') {
    data = {
      utilisateur: { id: 'u1', nom: 'Karim', role: 'chauffeur' },
      entreprise: { id: 'e1', nom: 'Test', reglages: {} },
      csrf: 'jeton',
      apercu: apercuActif ? { par: { id: 'a1' }, compte: { id: 'u1' } } : null,
    };
  } else if (action === 'tours.sync') {
    lotsEnvoyes.push(corps.events);
    data = reponseSync(corps.events);
  } else if (action === 'compte.domicile' || action === 'affectations.reorder' || action === 'affectations.reorder.reset') {
    lotsEnvoyes.push([{ action, corps }]);
    data = { ok: true };
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, data }) };
};

const auth = await import('../public/assets/js/auth.js');
await auth.initAuth();
const file = await import('../public/assets/js/sync-queue.js');

const attendre = () => new Promise((r) => setTimeout(r, 5));

// 1. Enregistrement : l'événement part immédiatement (accusé « recu »), ordre conservé.
reponseSync = (events) => ({ results: events.map((e) => ({ id: e.id, status: 'recu' })) });
await file.enregistrerEvenement({ type: 'depart', tourId: 't1' });
await file.synchroniser();
await attendre();
check('événement envoyé puis retiré après « recu »', await file.nombreEnAttente() === 0 && lotsEnvoyes.length >= 1);

// 2. Hors ligne : les événements restent dans la file, dans l'ordre.
reseauCoupe = true;
lotsEnvoyes = [];
await file.enregistrerEvenement({ type: 'arrivee', tourId: 't1', stopId: 's1' });
await file.enregistrerEvenement({ type: 'fin_sur_place', tourId: 't1', stopId: 's1' });
await attendre();
check('hors ligne : 2 événements gardés', await file.nombreEnAttente() === 2);

// 3. Backoff : après un échec, la minuterie automatique n'insiste pas tout de suite.
reseauCoupe = false;
await file.synchroniser({ automatique: true });
await attendre();
check('backoff : pas de nouvel essai automatique immédiat après un échec', lotsEnvoyes.length === 0 && await file.nombreEnAttente() === 2);

// 4. Essai explicite (retour du réseau) : ordre chronologique respecté, refus signalé.
reponseSync = (events) => ({ results: events.map((e) => ({ id: e.id, status: e.type === 'fin_sur_place' ? 'refuse' : 'doublon' })) });
evenementsFenetre.length = 0;
await file.synchroniser();
await attendre();
const lot = lotsEnvoyes[0] ?? [];
check('ordre chronologique conservé', lot.map((e) => e.type).join(',') === 'arrivee,fin_sur_place', lot.map((e) => e.type).join(','));
check('refus + doublon acquittés : file vide', await file.nombreEnAttente() === 0);
check('refus journalisé localement', file.lireRefus().some((r) => r.type === 'fin_sur_place'));
check('refus notifié (événement pl-sync refuses = 1)', evenementsFenetre.some((d) => d?.refuses === 1));
check('refus signalé dans la console', avertissements.some((a) => a.includes('refusés')));

// 5. « erreur » serveur passagère : l'événement reste dans la file.
reponseSync = (events) => ({ results: events.map((e) => ({ id: e.id, status: 'erreur' })) });
lotsEnvoyes = [];
await file.enregistrerEvenement({ type: 'pause', tourId: 't1' });
await file.synchroniser();
await attendre();
check('erreur serveur : événement conservé pour un nouvel essai', await file.nombreEnAttente() === 1);
reponseSync = (events) => ({ results: events.map((e) => ({ id: e.id, status: 'recu' })) });
await file.synchroniser();
await attendre();
check('nouvel essai réussi : file vidée', await file.nombreEnAttente() === 0);

// 6. Événement retiré avant envoi (annulation de « Terminé »).
reseauCoupe = true;
await file.enregistrerEvenement({ type: 'fin_sur_place', tourId: 't1', stopId: 's9' });
const retires = await file.retirerEvenement({ type: 'fin_sur_place', tourId: 't1', stopId: 's9' });
check('retirerEvenement avant envoi', retires === 1 && await file.nombreEnAttente() === 0);
reseauCoupe = false;

// 7. « Voir en tant que » : rien n'est enregistré ni envoyé.
apercuActif = true;
await auth.initAuth();
lotsEnvoyes = [];
await file.enregistrerEvenement({ type: 'depart', tourId: 't2' });
await file.synchroniser();
await attendre();
check('aperçu : aucun événement enregistré ni envoyé', await file.nombreEnAttente() === 0 && lotsEnvoyes.length === 0);

// 8. 20 échecs réseau sur compte_domicile : l'événement reste toujours dans la file (pas dans refus).
apercuActif = false;
await auth.initAuth();
localStorage.removeItem('pl-sync-refus');
reseauCoupe = true;
await file.enregistrerEvenement({ type: 'compte_domicile', tourId: 'compte', data: { label: 'Maison', lat: 48.85, lng: 2.35 } });
for (let i = 0; i < 20; i += 1) {
  await file.synchroniser();
}
await attendre();
check('20 échecs réseau : compte_domicile toujours en file', await file.nombreEnAttente() === 1 && file.lireRefus().length === 0);

// 9. 10 erreurs serveur HTTP 500 en moins de 24 h : l'événement reste toujours dans la file.
reseauCoupe = false;
statutHttpForce = 500;
for (let i = 0; i < 10; i += 1) {
  await file.synchroniser();
}
await attendre();
check('10 erreurs serveur < 24 h : événement toujours en file', await file.nombreEnAttente() === 1 && file.lireRefus().length === 0);

// 10. 10 erreurs serveur et `at` vieux de 25 h : retiré de la file et listé dans les refus.
statutHttpForce = null;
// Remplace l'événement en file par un événement âgé de 25 h déjà à 9 tentatives.
const db = await new Promise((resolve, reject) => {
  const r = globalThis.indexedDB.open('prime-sync', 2);
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
const evts = await new Promise((resolve) => {
  const tx = db.transaction('file', 'readonly');
  const req = tx.objectStore('file').getAll();
  tx.oncomplete = () => resolve(req.result);
});
await new Promise((resolve) => {
  const tx = db.transaction('file', 'readwrite');
  const s = tx.objectStore('file');
  for (const e of evts) {
    s.put({ ...e, at: new Date(Date.now() - 25 * 3600 * 1000).toISOString(), tentatives: 9 });
  }
  tx.oncomplete = resolve;
});
statutHttpForce = 500;
await file.synchroniser();
await attendre();
statutHttpForce = null;
check(
  '10 erreurs serveur et > 24 h : événement évacué vers refus',
  await file.nombreEnAttente() === 0 && file.lireRefus().some((r) => r.type === 'compte_domicile')
);

// 11. 10 erreurs serveur `tours.sync` en moins de 24 h : conservé ; puis > 24 h : évacué vers refus.
localStorage.removeItem('pl-sync-refus');
reseauCoupe = true;
await file.enregistrerEvenement({ type: 'arrivee', tourId: 't3', stopId: 's1' });
reseauCoupe = false;
reponseSync = (events) => ({ results: events.map((e) => ({ id: e.id, status: 'erreur' })) });
for (let i = 0; i < 10; i += 1) {
  await file.synchroniser();
}
await attendre();
check('tours.sync 10 erreurs < 24 h : conservé en file', await file.nombreEnAttente() === 1 && file.lireRefus().length === 0);
const evtsSync = await new Promise((resolve) => {
  const tx = db.transaction('file', 'readonly');
  const req = tx.objectStore('file').getAll();
  tx.oncomplete = () => resolve(req.result);
});
await new Promise((resolve) => {
  const tx = db.transaction('file', 'readwrite');
  const s = tx.objectStore('file');
  for (const e of evtsSync) {
    s.put({ ...e, at: new Date(Date.now() - 25 * 3600 * 1000).toISOString(), tentatives: 9 });
  }
  tx.oncomplete = resolve;
});
await file.synchroniser();
await attendre();
check(
  'tours.sync 10 erreurs et > 24 h : évacué vers refus',
  await file.nombreEnAttente() === 0 && file.lireRefus().some((r) => r.type === 'arrivee')
);

// 12. V1.3.x — suppression au bureau : la purge retire toutes les opérations de la tournée.
localStorage.removeItem('pl-sync-refus');
statutParRequete = null;
reseauCoupe = true;
await file.enregistrerEvenement({ type: 'arrivee', tourId: 'tA', stopId: 's1' });
await file.enregistrerEvenement({ type: 'fin_sur_place', tourId: 'tA', stopId: 's1' });
await file.enregistrerEvenement({ type: 'arrivee', tourId: 'tB', stopId: 's2' });
await file.enregistrerEvenement({ type: 'affectation_reorder', tourId: 'affA', data: { order: [], reset: false } });
await attendre();
const purgees = await file.retirerOperationsTournee({ tourId: 'tA', affectationId: 'affA' });
check('suppression : opérations de la tournée et de son affectation retirées', purgees === 3, String(purgees));
check('suppression : opérations des autres tournées conservées', await file.nombreEnAttente() === 1);
await file.retirerOperationsTournee({ tourId: 'tB' });
check('suppression : file vidée après purge de la dernière tournée', await file.nombreEnAttente() === 0);
reseauCoupe = false;

// 13. V1.3.x — 404 AVEC le code AFFECTATION_NOT_FOUND : opération retirée et suppression signalée.
localStorage.removeItem('pl-sync-refus');
reseauCoupe = true;
await file.enregistrerEvenement({ type: 'affectation_reorder', tourId: 'aff404', data: { order: [], reset: false } });
await attendre();
reseauCoupe = false;
statutParRequete = (action) => (action.startsWith('affectations.reorder') ? { status: 404, code: 'AFFECTATION_NOT_FOUND' } : null);
evenementsFenetre.length = 0;
await file.synchroniser();
await attendre();
check('404 AFFECTATION_NOT_FOUND : opération de la tournée retirée de la file', await file.nombreEnAttente() === 0);
check('404 AFFECTATION_NOT_FOUND : tournée signalée supprimée (pl-tournee-supprimee)', evenementsFenetre.some((d) => d?.affectationId === 'aff404'));
check('404 AFFECTATION_NOT_FOUND : aucun refus journalisé', file.lireRefus().length === 0);
statutParRequete = null;

// 13 bis. V1.3.x — 404 SANS code (fichier absent, page de l'hébergeur) : JAMAIS pris pour une
// suppression — la tournée locale n'est pas abandonnée, l'opération suit la règle des autres 4xx.
localStorage.removeItem('pl-sync-refus');
reseauCoupe = true;
await file.enregistrerEvenement({ type: 'affectation_reorder', tourId: 'affNu', data: { order: [], reset: false } });
await attendre();
reseauCoupe = false;
statutParRequete = (action) => (action.startsWith('affectations.reorder') ? 404 : null);
evenementsFenetre.length = 0;
await file.synchroniser();
await attendre();
check('404 sans code : aucune suppression signalée', !evenementsFenetre.some((d) => d?.affectationId === 'affNu' || d?.tourId === 'affNu'));
check('404 sans code : traité comme un refus 4xx (journalisé, jamais perdu en silence)', file.lireRefus().some((r) => r.tourId === 'affNu'));
statutParRequete = null;

// 14. V1.3.x — 500 pour la même opération : rien n'est supprimé, l'opération est conservée.
localStorage.removeItem('pl-sync-refus');
reseauCoupe = true;
await file.enregistrerEvenement({ type: 'affectation_reorder', tourId: 'aff500', data: { order: [], reset: false } });
await attendre();
reseauCoupe = false;
statutParRequete = (action) => (action.startsWith('affectations.reorder') ? 500 : null);
evenementsFenetre.length = 0;
await file.synchroniser();
await attendre();
check('500 : opération de la tournée conservée en file', await file.nombreEnAttente() === 1);
check('500 : aucune suppression signalée', !evenementsFenetre.some((d) => d?.affectationId === 'aff500'));
statutParRequete = null;
await file.retirerOperationsTournee({ tourId: 'aff500' });
check('500 puis purge explicite : file vidée', await file.nombreEnAttente() === 0);

// 15. V1.3.x — tours.sync refuse avec le motif TOUR_NOT_FOUND (tournée supprimée au bureau) :
// opération retirée, pas de refus journalisé, suppression signalée avec le tourId.
localStorage.removeItem('pl-sync-refus');
reseauCoupe = true;
await file.enregistrerEvenement({ type: 'arrivee', tourId: 'tSupp', stopId: 's9', data: { affectationId: 'affSupp' } });
await attendre();
reseauCoupe = false;
reponseSync = (events) => ({ results: events.map((e) => ({ id: e.id, status: 'refuse', motif: 'TOUR_NOT_FOUND' })) });
evenementsFenetre.length = 0;
await file.synchroniser();
await attendre();
check('TOUR_NOT_FOUND : opération retirée de la file', await file.nombreEnAttente() === 0);
check('TOUR_NOT_FOUND : suppression signalée (tourId + affectationId)', evenementsFenetre.some((d) => d?.tourId === 'tSupp' && d?.affectationId === 'affSupp'));
check('TOUR_NOT_FOUND : aucun refus journalisé', file.lireRefus().length === 0);

// 16. Un refus TOUR_TERMINEE reste un refus métier (journalisé), jamais une suppression.
localStorage.removeItem('pl-sync-refus');
reseauCoupe = true;
await file.enregistrerEvenement({ type: 'arrivee', tourId: 'tFin', stopId: 's10' });
await attendre();
reseauCoupe = false;
reponseSync = (events) => ({ results: events.map((e) => ({ id: e.id, status: 'refuse', motif: 'TOUR_TERMINEE' })) });
evenementsFenetre.length = 0;
await file.synchroniser();
await attendre();
check('TOUR_TERMINEE : refus journalisé', file.lireRefus().some((r) => r.tourId === 'tFin'));
check('TOUR_TERMINEE : aucune suppression signalée', !evenementsFenetre.some((d) => d?.tourId === 'tFin'));

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
