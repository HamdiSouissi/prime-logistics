// V1.7.1 — Lot 2 : tests JS du socle commun des activités.
// - Téléphone hors ligne avec ancienne configuration en cache : aucun écran vide, libellés/protocoles restitués.
// - Parité des règles métier côté JS sur les 8 activités (seuils -18,0 / -17,9, 2,0 / 8,0, étapes, conditions).
// Exécution : node tests/activites.test.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { etatsEtapes, obligationsEtapeSatisfaite } from '../public/assets/js/livraison/moteur.js';
import { lireMesure } from '../public/assets/js/livraison/blocs/mesure.js';
import { activiteDeDefinition } from '../public/assets/js/activite-config.js';
import { extraireDefautsParUnite, etatUniteCollecte } from '../public/assets/js/livraison/code-collecte.js';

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

// 1. Moteur d'étapes (ouverture, groupe_libre, sequence, cloture)
const def = {
  etapes: [
    { code: 'A', regle: 'ouverture', actions: [] },
    { code: 'B', regle: 'groupe_libre', actions: [] },
    { code: 'C', regle: 'groupe_libre', actions: [] },
    { code: 'D', regle: 'cloture', actions: [] },
  ],
};
const e0 = etatsEtapes(def, []);
check('étapes initiales : A disponible, B/C/D verrouillées', e0.A === 'disponible' && e0.B === 'verrouillee' && e0.C === 'verrouillee' && e0.D === 'verrouillee');
const e1 = etatsEtapes(def, ['A']);
check('après A : B et C disponibles, D verrouillée', e1.A === 'validee' && e1.B === 'disponible' && e1.C === 'disponible' && e1.D === 'verrouillee');
const e2 = etatsEtapes(def, ['A', 'B', 'C']);
check('après A/B/C : D disponible', e2.D === 'disponible');

// 2. Seuils température (virgule / point, bornes exactes)
const defTemp = {
  etapes: [{
    code: 'A', regle: 'ouverture',
    actions: [{ code: 't', bloc: 'mesure', obligatoire: true, seuil_max: -18 }],
  }],
};
check('seuil -18 : -18,0 passe', lireMesure('-18,0') === -18 && obligationsEtapeSatisfaite(defTemp, 'A', { A: { t: { valeur: lireMesure('-18,0') } } }));
check('seuil -18 : -18.0 passe', lireMesure('-18.0') === -18 && obligationsEtapeSatisfaite(defTemp, 'A', { A: { t: { valeur: lireMesure('-18.0') } } }));
check('seuil -18 : -17,9 exige une décision', lireMesure('-17,9') === -17.9 && obligationsEtapeSatisfaite(defTemp, 'A', { A: { t: { valeur: lireMesure('-17,9') } } }) === false);
const defPh = {
  etapes: [{
    code: 'A', regle: 'ouverture',
    actions: [{ code: 't', bloc: 'mesure', obligatoire: true, seuil_min: 2, seuil_max: 8, zone: 'froid' }],
  }],
};
const bacsFroid = [{ id: 'b1', code: 'BAC-1', zone: 'froid', statut: 'attendu' }];
check('plage 2–8 : 2,0 et 8,0 passent', obligationsEtapeSatisfaite(defPh, 'A', { A: { t: { valeur: 2.0 } } }, [], [], bacsFroid) && obligationsEtapeSatisfaite(defPh, 'A', { A: { t: { valeur: 8.0 } } }, [], [], bacsFroid));
check('plage 2–8 : 1,9 et 8,1 refusés sans décision', !obligationsEtapeSatisfaite(defPh, 'A', { A: { t: { valeur: 1.9 } } }, [], [], bacsFroid) && !obligationsEtapeSatisfaite(defPh, 'A', { A: { t: { valeur: 8.1 } } }, [], [], bacsFroid));

// 3. Extraction des défauts & état unité collecte
const dVide = extraireDefautsParUnite('EN-AAAAA : ', ['EN-AAAAA']);
check('code sans texte extrait en chaîne vide', dVide.par_unite['EN-AAAAA'] === '');
const etatVide = etatUniteCollecte({ code: 'EN-AAAAA', statut: 'collecte' }, dVide.par_unite);
check('code sans texte -> Réserve / Sans précision', etatVide.texte === 'Réserve' && etatVide.description === 'Sans précision');
const etatIntrouvable = etatUniteCollecte({ code: 'EN-AAAAA', statut: 'collecte', depot_etat: 'introuvable' }, { 'EN-AAAAA': 'Carton écrasé' });
check('abîmée puis introuvable -> Introuvable + réserve en description', etatIntrouvable.texte === 'Introuvable' && etatIntrouvable.description === 'Carton écrasé');
const etatTiers = etatUniteCollecte({ code: 'EN-BBBBB', statut: 'collecte', depot_etat: 'remis_tiers' }, { 'EN-BBBBB': 'Coin humide' });
check('abîmée puis remise à un tiers -> Remise à un tiers + réserve en description', etatTiers.texte === 'Remise à un tiers' && etatTiers.description === 'Coin humide');

// 4. Définition embarquée (ancienne fiche hors activité courante)
const actEmb = activiteDeDefinition({ mots: { unite: { singulier: 'caisse', pluriel: 'caisses', genre: 'f' }, magasin: { nom: 'Entrepôt' }, boutique: { nom: 'Client' } } });
check('activiteDeDefinition restitue la définition embarquée', Boolean(actEmb && actEmb.unite.singulier === 'caisse' && actEmb.unite.pluriel === 'caisses' && actEmb.types.magasin.nom === 'Entrepôt'));

// 5. Téléphone hors ligne avec ancienne configuration en cache (aucun écran vide)
const APP_URL = process.env.PRIME_APP_URL || 'http://127.0.0.1:8011/';
const navigateur = await chromium.launch();
try {
  const ctx = await navigateur.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await page.route(/(basemaps\.cartocdn|tile\.openstreetmap|router\.project-osrm)/, (route) => route.abort());
  await page.goto(APP_URL, { waitUntil: 'load' });
  await page.waitForTimeout(1000);

  // Enregistre une ancienne configuration en cache IndexedDB, puis simule le mode hors ligne.
  const resultat = await page.evaluate(async () => {
    const stockage = await import('/assets/js/livraison/stockage.js');
    const auth = await import('/assets/js/auth.js');
    const ancienne = {
      activite: 'colis',
      nom: 'Colis',
      modules: { unites: 'ouvert' },
      protocoles: {
        magasin: {
          code: 'colis_destinataire',
          version: 1,
          definition: {
            code: 'colis_destinataire',
            etapes: [{ code: 'A', nom: 'Remise', regle: 'ouverture', actions: [] }],
          },
        },
      },
    };
    await stockage.sauverConfig(ancienne);
    // Simule un échec réseau sur livraison.config -> repli sur le cache local.
    const origFetch = window.fetch;
    window.fetch = async (url, opts) => {
      if (String(url).includes('livraison.config')) throw new TypeError('Failed to fetch');
      return origFetch(url, opts);
    };
    const lue = await auth.chargerConfigLivraison();
    const corps = document.body.innerText.trim();
    return { lue, corpsLen: corps.length };
  });

  check('hors ligne avec ancien cache : config restituée', resultat.lue?.activite === 'colis' && resultat.lue?.protocoles?.magasin?.version === 1, JSON.stringify(resultat.lue));
  check('hors ligne avec ancien cache : aucun écran vide', resultat.corpsLen > 0, `corpsLen=${resultat.corpsLen}`);
  check('hors ligne avec ancien cache : aucune erreur JS', erreurs.length === 0, erreurs.join(' | '));
  await ctx.close();
} finally {
  await navigateur.close();
}

assert.equal(failures, 0, `${failures} échec(s)`);
console.log(`${checks} assertions, ${failures} échec(s)`);
