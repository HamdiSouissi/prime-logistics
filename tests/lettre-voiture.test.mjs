// V1.6 — Tests JS lettre de voiture (B7, B8, B9, parcours complet, hors ligne, purge)
// Exécution : node tests/lettre-voiture.test.mjs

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
      transaction() {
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
          requete.onupgradeneeded?.({ target: requete });
        } else {
          requete.result = base;
        }
        requete.onsuccess?.({ target: requete });
      });
      return requete;
    },
  };
}

// ------------------------------------------------------------ DOM minimal
function creerNoeud(tag) {
  const attrs = new Map();
  const listeners = new Map();
  const n = {
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    value: '',
    disabled: false,
    style: { setProperty() {}, removeProperty() {} },
    dataset: {},
    children: [],
    parentNode: null,
    classList: {
      add(...cs) { n.className = [...new Set([...n.className.split(/\s+/).filter(Boolean), ...cs])].join(' '); },
      remove(...cs) { n.className = n.className.split(/\s+/).filter((c) => c && !cs.includes(c)).join(' '); },
      toggle(c, f) { if (f === false) this.remove(c); else if (f === true || !this.contains(c)) this.add(c); else this.remove(c); },
      contains(c) { return n.className.split(/\s+/).includes(c); },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'disabled') n.disabled = true; },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); if (k === 'disabled') n.disabled = false; },
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    removeEventListener(t, fn) { listeners.set(t, (listeners.get(t) || []).filter((f) => f !== fn)); },
    dispatchEvent(e) { for (const fn of listeners.get(e.type) || []) fn(e); },
    click() { this.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {}, target: n, currentTarget: n }); },
    append(...els) {
      for (const c of els) {
        if (c == null || c === false) continue;
        const noeud = typeof c === 'string' ? { nodeType: 3, textContent: c, children: [] } : c;
        noeud.parentNode = n;
        n.children.push(noeud);
      }
    },
    prepend(...els) {
      for (const c of [...els].reverse()) {
        if (c == null || c === false) continue;
        const noeud = typeof c === 'string' ? { nodeType: 3, textContent: c, children: [] } : c;
        noeud.parentNode = n;
        n.children.unshift(noeud);
      }
    },
    replaceChildren(...els) { n.children = []; n.append(...els); },
    remove() { if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((x) => x !== n); n.parentNode = null; },
    focus() {},
    querySelector(sel) { return n.querySelectorAll(sel)[0] ?? null; },
    querySelectorAll(sel) {
      const res = [];
      const visite = (cur) => {
        for (const ch of cur.children || []) {
          if (ch.nodeType === 3) continue;
          const ok = (sel.startsWith('.') && ch.classList?.contains(sel.slice(1)))
            || (sel.toUpperCase() === ch.tagName);
          if (ok) res.push(ch);
          visite(ch);
        }
      };
      visite(n);
      return res;
    },
  };
  return n;
}

function texteComplet(noeud) {
  if (!noeud) return '';
  let t = noeud.textContent || '';
  for (const c of noeud.children || []) t += ' ' + texteComplet(c);
  return t;
}

const body = creerNoeud('body');
globalThis.HTMLElement = class {};
globalThis.indexedDB = fauxIndexedDB();
globalThis.window = {
  location: { origin: 'http://127.0.0.1:8011', href: 'http://127.0.0.1:8011/' },
  addEventListener() {},
  removeEventListener() {},
  setTimeout,
  clearTimeout,
  requestAnimationFrame: (fn) => fn(),
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  innerWidth: 1440,
  innerHeight: 900,
};
globalThis.document = {
  body,
  activeElement: null,
  createElement: (tag) => creerNoeud(tag),
  createElementNS: (_ns, tag) => creerNoeud(tag),
  createTextNode: (t) => ({ nodeType: 3, textContent: String(t), children: [] }),
  addEventListener() {},
  removeEventListener() {},
  querySelector: (s) => body.querySelector(s),
  querySelectorAll: (s) => body.querySelectorAll(s),
};
const memStorage = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItem: (k, v) => memStorage.set(k, String(v)),
  removeItem: (k) => memStorage.delete(k),
  clear: () => memStorage.clear(),
};

let handlerFetch = null;
globalThis.fetch = async (url, init) => handlerFetch(String(url), init);

const { ouvrirLettreVoiture, purgerCopiesLettres } = await import('../public/assets/js/lettre-voiture.js');
const { ecrireCache, lireCache, viderCache } = await import('../public/assets/js/sync-queue.js');

const attendre = (ms = 40) => new Promise((r) => setTimeout(r, ms));

const donneesPhpOrdre = {
  type: 'tournee',
  date_transport: '2026-12-22',
  tournee_nom: 'Tournée 1',
  prise_en_charge: { at: '2026-12-22 06:00:00', prevue: true },
  transporteur: { nom: 'Prime Transports', adresse: '1 Rue A', cp: '69007', ville: 'Lyon', siren: '732829320' },
  expediteur: { nom: 'Prime Exp', adresse_chargement: 'Dépôt Gerland' },
  conducteur: { nom: 'Benali', prenom: 'Karim', telephone: '0600000000' },
  vehicule: { immatriculation: 'AB-123-CD' },
  nature: 'Produits frais',
  destinataires: [{ lieu_id: 'lieu-1', nom: 'Magasin 1', adresse: '10 Rue B', cagettes: 5, poids_kg: null, produits: [] }],
  total_cagettes: 5,
  total_poids_kg: null,
};
// Même objet avec clés réordonnées comme le fait MySQL JSON
const donneesMysqlOrdre = {
  destinataires: [{ adresse: '10 Rue B', cagettes: 5, cagettes_source: 'saisie', lieu_id: 'lieu-1', nom: 'Magasin 1', poids_kg: null, produits: [] }],
  nature: 'Produits frais',
  conducteur: { nom: 'Benali', prenom: 'Karim', telephone: '0600000000' },
  date_transport: '2026-12-22',
  expediteur: { adresse_chargement: 'Dépôt Gerland', nom: 'Prime Exp' },
  numero: 'LV-2026-000001',
  prise_en_charge: { at: '2026-12-22 06:00:00', prevue: true },
  total_cagettes: 5,
  total_poids_kg: null,
  tournee_nom: 'Tournée 1',
  transporteur: { adresse: '1 Rue A', cp: '69007', nom: 'Prime Transports', siren: '732829320', ville: 'Lyon' },
  type: 'tournee',
  vehicule: { immatriculation: 'AB-123-CD' },
};
const EMPREINTE = 'abcdef1234567890abcdef1234567890abcdef12';

// ---- B7 + B8 : Réouverture avec cagettes saisies à la main + clés JSON réordonnées par MySQL ----
let dernierQuantitesApercu = null;
handlerFetch = async (url, init) => {
  if (url.includes('lettrevoiture.pdf')) {
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('%PDF-1.3').buffer };
  }
  const bodyReq = init?.body ? JSON.parse(init.body) : {};
  if (url.includes('lettrevoiture.liste')) {
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          lettres: [{
            id: 'lv-1', numero: 'LV-2026-000001', type: 'tournee', statut: 'valide',
            affectation_id: 'aff-1', empreinte: EMPREINTE,
            donnees: donneesMysqlOrdre,
          }],
        },
      }),
    };
  }
  if (url.includes('lettrevoiture.apercu')) {
    dernierQuantitesApercu = bodyReq.quantites ?? {};
    const q = bodyReq.quantites?.['lieu-1']?.cagettes;
    if (q === undefined || q === null || q === '') {
      return {
        ok: true, status: 200,
        json: async () => ({
          ok: true,
          data: { donnees: donneesPhpOrdre, empreinte: EMPREINTE, affectation_id: 'aff-1', manquants: [{ champ: 'cagettes', libelle: 'Nombre de cagettes pour Magasin 1', ou: 'quantite', lieu_id: 'lieu-1' }] },
        }),
      };
    }
    return {
      ok: true, status: 200,
      json: async () => ({ ok: true, data: { donnees: donneesPhpOrdre, empreinte: EMPREINTE, affectation_id: 'aff-1', manquants: [] } }),
    };
  }
  return { ok: false, status: 500, json: async () => ({ ok: false }) };
};

const p1 = ouvrirLettreVoiture({ type: 'tournee', affectationId: 'aff-1' });
await attendre(60);
const txt1 = texteComplet(body);
check('B7. quantités de la dernière lettre valide reprises à la réouverture', String(dernierQuantitesApercu?.['lieu-1']?.cagettes) === '5', `q=${JSON.stringify(dernierQuantitesApercu)}`);
check('B7. lettre valide affichée (pas masquée par les manquants)', txt1.includes('LV-2026-000001') && !txt1.includes('Il manque des informations'), txt1.slice(0, 160));
check('B8. pas de fausse alerte de changement malgré réordonnancement JSON MySQL', !txt1.includes('Des informations ont changé'), txt1.slice(0, 200));
p1?.fermer();
await attendre(300);

// ---- B9 : Lettre créée avant départ (affectationId seul), rouverte hors ligne après départ (tourneeId + affectationId) ----
handlerFetch = async () => { throw new TypeError('Failed to fetch'); };
const p2 = ouvrirLettreVoiture({ type: 'tournee', tourneeId: 'tour-demarre-1', affectationId: 'aff-1' });
for (let i = 0; i < 30 && texteComplet(body).includes('Chargement…'); i += 1) await attendre(100);
const txt2 = texteComplet(body);
check('B9. lettre créée avant le départ retrouvée hors ligne après le départ', txt2.includes('LV-2026-000001') && txt2.includes('Version du'), txt2.slice(0, 180));
p2?.fermer();
await attendre(300);

// ---- Purge des copies de plus de 7 jours + vidage à la déconnexion ----
const huitJoursAvant = Date.now() - 8 * 24 * 3600 * 1000;
await ecrireCache('lv:ancienne:tournee', { lettre: { numero: 'LV-OLD' }, at: huitJoursAvant });
await ecrireCache('lv:recente:tournee', { lettre: { numero: 'LV-NEW' }, at: Date.now() });
await purgerCopiesLettres();
check('purge >7 jours efface l’ancienne copie', (await lireCache('lv:ancienne:tournee')) === null);
check('purge >7 jours conserve la copie récente', (await lireCache('lv:recente:tournee'))?.lettre?.numero === 'LV-NEW');
await viderCache();
check('déconnexion (viderCache) efface toutes les copies', (await lireCache('lv:recente:tournee')) === null);

// ---- Point 5 : préparation 4 -> lettre -> préparation 6 => aperçu affiche 6 et « Des informations ont changé » ----
let qRecuesPrep = null;
handlerFetch = async (url, init) => {
  if (url.includes('lettrevoiture.pdf')) {
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('%PDF-1.3').buffer };
  }
  const bodyReq = init?.body ? JSON.parse(init.body) : {};
  if (url.includes('lettrevoiture.liste')) {
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          lettres: [{
            id: 'lv-prep-1', numero: 'LV-2026-000099', type: 'tournee', statut: 'valide',
            affectation_id: 'aff-prep', empreinte: 'emp-4',
            donnees: {
              ...donneesPhpOrdre,
              destinataires: [{ lieu_id: 'lieu-1', nom: 'Magasin 1', adresse: '10 Rue B', cagettes: 4, cagettes_source: 'preparation', poids_kg: null, produits: [] }],
              total_cagettes: 4,
            },
          }],
        },
      }),
    };
  }
  if (url.includes('lettrevoiture.apercu')) {
    qRecuesPrep = bodyReq.quantites ?? {};
    const qSaisie = bodyReq.quantites?.['lieu-1']?.cagettes;
    const val = (qSaisie !== undefined && qSaisie !== null && qSaisie !== '') ? Number(qSaisie) : 6;
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          donnees: {
            ...donneesPhpOrdre,
            destinataires: [{ lieu_id: 'lieu-1', nom: 'Magasin 1', adresse: '10 Rue B', cagettes: val, cagettes_source: qSaisie != null ? 'saisie' : 'preparation', poids_kg: null, produits: [] }],
            total_cagettes: val,
          },
          empreinte: val === 4 ? 'emp-4' : 'emp-6',
          affectation_id: 'aff-prep',
          manquants: [],
        },
      }),
    };
  }
  return { ok: false, status: 500, json: async () => ({ ok: false }) };
};
const pPrep = ouvrirLettreVoiture({ type: 'tournee', affectationId: 'aff-prep' });
await attendre(80);
const txtPrep = texteComplet(body);
const boutonsModifie = [...body.querySelectorAll('button')].map((b) => ({ txt: b.textContent, principal: b.className.includes('lv-btn--principal') }));
check('5. préparation 4 -> 6 : les cagettes non saisies à la main ne sont pas renvoyées', qRecuesPrep?.['lieu-1']?.cagettes === undefined, JSON.stringify(qRecuesPrep));
check('5. préparation 4 -> 6 : alerte « Des informations ont changé » affichée', txtPrep.includes('Des informations ont changé'), txtPrep.slice(0, 200));
check('1. cas modifie : ancien numéro non mélangé aux nouvelles données', !txtPrep.includes('N° LV-2026-000099'), txtPrep.slice(0, 220));
check('1. cas modifie : bouton principal « Mettre à jour la lettre », pas de Télécharger/Partager',
  boutonsModifie.some((b) => b.txt === 'Mettre à jour la lettre' && b.principal)
  && !boutonsModifie.some((b) => b.txt === 'Télécharger le PDF' || b.txt === 'Partager'),
  JSON.stringify(boutonsModifie));
check('1. cas modifie : ancien PDF accessible sous « Ancienne version LV-2026-000099 »',
  boutonsModifie.some((b) => b.txt === 'Ancienne version LV-2026-000099' && !b.principal),
  JSON.stringify(boutonsModifie));

// Clic sur « Mettre à jour la lettre » -> nouveau numéro + écran et PDF à 6
let pdfRecuId = null;
const prevHandler = handlerFetch;
handlerFetch = async (url, init) => {
  if (url.includes('lettrevoiture.generer')) {
    return {
      ok: true, status: 200,
      json: async () => ({
        ok: true,
        data: {
          lettre: {
            id: 'lv-prep-2', numero: 'LV-2026-000100', type: 'tournee', statut: 'valide',
            affectation_id: 'aff-prep', empreinte: 'emp-6',
            donnees: {
              ...donneesPhpOrdre,
              destinataires: [{ lieu_id: 'lieu-1', nom: 'Magasin 1', adresse: '10 Rue B', cagettes: 6, cagettes_source: 'preparation', poids_kg: null, produits: [] }],
              total_cagettes: 6,
            },
          },
        },
      }),
    };
  }
  if (url.includes('lettrevoiture.pdf')) {
    pdfRecuId = url.includes('lv-prep-2') ? 'lv-prep-2' : 'autre';
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('%PDF-1.3-cag6').buffer };
  }
  return prevHandler(url, init);
};
const btnMaj = body.querySelectorAll('button').find((b) => b.textContent === 'Mettre à jour la lettre');
btnMaj?.click();
await attendre(80);
const txtApresMaj = texteComplet(body);
check('1. après mise à jour : nouveau numéro LV-2026-000100, 6 cagettes et nouveau PDF chargé',
  txtApresMaj.includes('N° LV-2026-000100') && txtApresMaj.includes('6') && pdfRecuId === 'lv-prep-2' && !txtApresMaj.includes('Des informations ont changé'),
  `pdf=${pdfRecuId} txt=${txtApresMaj.slice(0, 200)}`);
pPrep?.fermer();
await attendre(300);

// ---- Point 4 : préparation 4, poids saisi, lettre, préparation 6 -> 6 (pas figé à 4) ----
let prepCagettes = 4;
let lettreGenereePoids = null;
let qApercuPoids = null;
handlerFetch = async (url, init) => {
  if (url.includes('lettrevoiture.pdf')) {
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('%PDF-1.3').buffer };
  }
  const bodyReq = init?.body ? JSON.parse(init.body) : {};
  if (url.includes('lettrevoiture.liste')) {
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { lettres: lettreGenereePoids ? [lettreGenereePoids] : [] } }) };
  }
  if (url.includes('lettrevoiture.apercu') || url.includes('lettrevoiture.generer')) {
    qApercuPoids = bodyReq.quantites ?? {};
    const qSaisie = bodyReq.quantites?.['lieu-1']?.cagettes;
    const pSaisi = bodyReq.quantites?.['lieu-1']?.poids_kg ?? null;
    const hasCag = qSaisie !== undefined && qSaisie !== null && qSaisie !== '';
    const cag = hasCag ? Number(qSaisie) : prepCagettes;
    const src = hasCag ? 'saisie' : 'preparation';
    const d = {
      ...donneesPhpOrdre,
      destinataires: [{ lieu_id: 'lieu-1', nom: 'Magasin 1', adresse: '10 Rue B', cagettes: cag, cagettes_source: src, poids_kg: pSaisi != null ? Number(pSaisi) : null, produits: [] }],
      total_cagettes: cag,
      total_poids_kg: pSaisi != null ? Number(pSaisi) : null,
    };
    const emp = `emp-${cag}-${pSaisi ?? 'n'}`;
    if (url.includes('lettrevoiture.generer')) {
      lettreGenereePoids = { id: 'lv-p4-1', numero: 'LV-2026-000201', type: 'tournee', statut: 'valide', affectation_id: 'aff-p4', empreinte: emp, donnees: d };
      return { ok: true, status: 200, json: async () => ({ ok: true, data: { lettre: lettreGenereePoids } }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { donnees: d, empreinte: emp, affectation_id: 'aff-p4', manquants: [] } }) };
  }
  return { ok: false, status: 500, json: async () => ({ ok: false }) };
};
const pP4a = ouvrirLettreVoiture({ type: 'tournee', affectationId: 'aff-p4' });
await attendre(80);
const inpPoids = body.querySelector('.lv-input--poids');
if (inpPoids) {
  inpPoids.value = '12.5';
  inpPoids.dispatchEvent({ type: 'change' });
}
await attendre(80);
check('4. saisie du poids : n’envoie pas cagettes (uniquement poids_kg)',
  qApercuPoids?.['lieu-1']?.poids_kg === '12.5' && qApercuPoids?.['lieu-1']?.cagettes === undefined,
  JSON.stringify(qApercuPoids));
body.querySelectorAll('button').find((b) => b.textContent === 'Générer la lettre')?.click();
await attendre(80);
pP4a?.fermer();
await attendre(300);

prepCagettes = 6;
const pP4b = ouvrirLettreVoiture({ type: 'tournee', affectationId: 'aff-p4' });
await attendre(80);
const txtP4b = texteComplet(body);
check('4. préparation 4 + poids saisi + lettre + préparation 6 -> passe à 6 et alerte changement',
  lettreGenereePoids?.donnees?.destinataires?.[0]?.cagettes_source === 'preparation'
  && txtP4b.includes('Des informations ont changé')
  && txtP4b.includes('6'),
  `src=${lettreGenereePoids?.donnees?.destinataires?.[0]?.cagettes_source} txt=${txtP4b.slice(0, 180)}`);
pP4b?.fermer();
await attendre(300);

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
