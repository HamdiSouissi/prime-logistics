// V1.6 — Tests JS déplacement de points (B5, B6, panneau, boutons)
// Exécution : node tests/deplacement-points.test.mjs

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

// Environnement DOM minimal pour Node pur
const classesBody = new Set();
const elementsDom = new Set();
globalThis.window = {
  location: { origin: 'http://127.0.0.1:8011', href: 'http://127.0.0.1:8011/' },
  addEventListener() {},
  setInterval: () => 1,
  clearInterval() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
};
globalThis.document = {
  visibilityState: 'visible',
  body: {
    classList: {
      contains: (c) => classesBody.has(c),
      add: (c) => classesBody.add(c),
      remove: (c) => classesBody.delete(c),
    },
  },
  addEventListener() {},
  querySelector(sel) {
    for (const s of sel.split(',').map((x) => x.trim())) {
      if (elementsDom.has(s)) return { sel: s };
    }
    return null;
  },
};
const memStorage = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStorage.has(k) ? memStorage.get(k) : null),
  setItem: (k, v) => memStorage.set(k, String(v)),
  removeItem: (k) => memStorage.delete(k),
  clear: () => memStorage.clear(),
};

const { fusionnerArrets, interfaceOccupee } = await import('../public/assets/js/live-points.js');
const { setState } = await import('../public/assets/js/state.js');

// ---- B5 : fusionnerArrets ne retire PAS les arrêts absents si non explicitement dans retires ----
const tourBase = {
  id: 't-1',
  stops: [
    { id: 's-1', placeId: 'p-1', status: 'pending', order: 0, nom: 'Point 1', label: '10 Rue A' },
    { id: 's-2', placeId: 'p-2', status: 'pending', order: 1, nom: 'Point 2', label: '20 Rue B' },
    { id: 's-3', placeId: 'p-3', status: 'done', order: 2, nom: 'Point 3', label: '30 Rue C' },
  ],
};

// Réponse serveur vide (ex. tournée pas encore synchronisée) : ne doit RIEN supprimer !
const resVide = fusionnerArrets(tourBase, [], []);
check('B5. réponse serveur vide sans retraits explicites ne vide pas la tournée', resVide.stops.length === 3 && resVide.retires.length === 0, `stops=${resVide.stops.length}, retires=${resVide.retires.length}`);

// Retrait explicite de s-2 seulement (et tentative sur s-3 qui est done → doit rester)
const resRetrait = fusionnerArrets(tourBase, [
  { id: 's-1', lieu_id: 'p-1', statut: 'prevu', position: 0, lieu: { id: 'p-1', nom: 'Point 1', adresse: '10 Rue A' } },
], ['s-2', 's-3']);
check('B5. retrait explicite retire s-2 mais conserve s-3 (done)', resRetrait.stops.map((s) => s.id).join(',') === 's-1,s-3' && resRetrait.retires.length === 1, `ids=${resRetrait.stops.map((s) => s.id).join(',')}`);

// ---- B6 : interfaceOccupee utilise l'état réel (liveEdit / tourEdit / .lv-sheet / lv-feuille-ouverte) ----
check('B6. interfaceOccupee exportée', typeof interfaceOccupee === 'function');
if (typeof interfaceOccupee === 'function') {
  setState({ liveEdit: null, tourEdit: null });
  classesBody.clear();
  elementsDom.clear();
  check('B6. libre au repos', interfaceOccupee() === false);

  setState({ liveEdit: { order: ['s-1', 's-2'], initial: ['s-1', 's-2'] } });
  check('B6. occupée pendant Réorganiser (liveEdit)', interfaceOccupee() === true);
  setState({ liveEdit: null });

  classesBody.add('lv-feuille-ouverte');
  check('B6. occupée pendant feuille de livraison (lv-feuille-ouverte)', interfaceOccupee() === true);
  classesBody.clear();

  elementsDom.add('.lv-sheet');
  check('B6. occupée si .lv-sheet présente', interfaceOccupee() === true);
  elementsDom.clear();
}

// ---- Ajout à la bonne position dans fusionnerArrets ----
const resAjout = fusionnerArrets(tourBase, [
  { id: 's-1', lieu_id: 'p-1', statut: 'prevu', position: 0, lieu: { id: 'p-1', nom: 'Point 1', adresse: '10 Rue A' } },
  { id: 's-new', lieu_id: 'p-new', statut: 'prevu', position: 1, lieu: { id: 'p-new', nom: 'Point Nouveau', adresse: '15 Rue N' } },
  { id: 's-2', lieu_id: 'p-2', statut: 'prevu', position: 2, lieu: { id: 'p-2', nom: 'Point 2', adresse: '20 Rue B' } },
  { id: 's-3', lieu_id: 'p-3', statut: 'fait', position: 3, lieu: { id: 'p-3', nom: 'Point 3', adresse: '30 Rue C' } },
], []);
check('ajout d’un point à sa position (entre s-1 et s-2)', resAjout.stops.map((s) => s.id).join(',') === 's-1,s-new,s-2,s-3' && resAjout.ajoutes.length === 1, resAjout.stops.map((s) => s.id).join(','));

// ---- Présence du câblage de déplacement dans chaque écran prévu (M1-M4, En direct, Historique, Répartition) ----
import { readFileSync } from 'node:fs';
const ecransAttendus = [
  ['bureau.js', 'public/assets/js/screens/bureau.js', 'ajouterBoutonDeplacer'],
  ['planning.js', 'public/assets/js/screens/planning.js', 'ouvrirDeplacementPoints'],
  ['tourtype.js', 'public/assets/js/screens/tourtype.js', 'ouvrirDeplacementPoints'],
  ['historique.js', 'public/assets/js/screens/historique.js', 'ajouterBoutonDeplacer'],
  ['points.js', 'public/assets/js/screens/points.js', 'ouvrirDeplacementPoints'],
  ['fiche.js', 'public/assets/js/livraison/fiche.js', 'ouvrirDeplacementPoints'],
  ['repartition.js (drag&drop)', 'public/assets/js/screens/repartition.js', 'draggable'],
];
for (const [nom, chemin, motif] of ecransAttendus) {
  const contenu = readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
  check(`écran ${nom} contient ${motif}`, contenu.includes(motif));
}

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
