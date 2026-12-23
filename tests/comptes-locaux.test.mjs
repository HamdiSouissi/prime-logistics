// V1.7 (B3, B7, M5) — deux comptes sur le même téléphone, en ligne et hors ligne :
// chacun ne voit que ses données, une déconnexion n'efface que les siennes.
// Navigateur réel (IndexedDB, localStorage) ; les modules sont appelés depuis une page vide.
// Exécution : node tests/comptes-locaux.test.mjs
import './support/app-server.mjs';
import { chromium } from 'playwright';

const APP_URL = process.env.PRIME_APP_URL || 'http://192.168.0.33:8000/';
let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK' : 'ÉCHEC'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
}

const A = 'aaaaaaaa-1111-4111-8111-111111111111';
const B = 'bbbbbbbb-2222-4222-8222-222222222222';

const navigateur = await chromium.launch();

/** Fonctions posées dans la page : une « ouverture de l'application » par appel. */
const outils = () => {
  const charger = async () => ({
    storage: await import('/assets/js/storage.js'),
    file: await import('/assets/js/sync-queue.js'),
    historique: await import('/assets/js/history-store.js'),
    livraison: await import('/assets/js/livraison/stockage.js'),
    auth: await import('/assets/js/auth.js'),
  });
  window.ecrire = async (id, nom) => {
    const m = await charger();
    m.auth.apresConnexion({ utilisateur: { id, role: 'chauffeur' }, entreprise: {}, csrf: 'x' }, null);
    m.storage.saveLocalState('dev', { label: `dépôt ${nom}` }, [{ id: `arret-${nom}` }], null);
    m.storage.saveSettings('dev', { depot: { label: `dépôt ${nom}`, lat: 1, lng: 2 } });
    await m.storage.rememberPlace({ label: `adresse ${nom}`, lat: nom === 'A' ? 48.1 : 45.2, lng: 2, source: 'manual' });
    await m.historique.saveTour({ id: `tour-${nom}`, status: 'completed', startedAt: new Date().toISOString(), stops: [] });
    await m.file.ecrireCache('tours.today', { data: nom, at: Date.now() });
    await m.file.enregistrerEvenement({ type: 'arrivee', tourId: `tournee-${nom}`, stopId: 's1' });
    await m.livraison.sauverLivraison({ arret_id: `liv-${nom}`, statut: 'en_cours' });
  };
  window.lire = async (id) => {
    const m = await charger();
    m.auth.apresConnexion({ utilisateur: { id, role: 'chauffeur' }, entreprise: {}, csrf: 'x' }, null);
    return {
      saisie: m.storage.loadLocalState('dev').stops.map((s) => s.id).join(),
      depot: m.storage.loadSettings('dev').depot?.label ?? '',
      lieux: (await m.storage.getPlaces()).map((p) => p.label).join(),
      historique: (await m.historique.listTours()).map((t) => t.id).join(),
      cache: (await m.file.lireCache('tours.today'))?.data ?? '',
      file: await m.file.nombreEnAttente(),
      livraisons: (await m.livraison.listerLivraisons()).map((l) => l.arret_id).join(),
    };
  };
  window.deconnecter = async (id) => {
    const m = await charger();
    m.auth.apresConnexion({ utilisateur: { id, role: 'chauffeur' }, entreprise: {}, csrf: 'x' }, null);
    await m.file.viderCache();
    await m.auth.purgerDonneesLocales();
  };
  window.charger = charger;
};

const attendu = (nom) => ({ saisie: `arret-${nom}`, depot: `dépôt ${nom}`, lieux: `adresse ${nom}`, historique: `tour-${nom}`, cache: nom, file: 1, livraisons: `liv-${nom}` });
const VIDE = { saisie: '', depot: '', lieux: '', historique: '', cache: '', file: 0, livraisons: '' };
const egal = (label, obtenu, voulu) => check(label, JSON.stringify(obtenu) === JSON.stringify(voulu), JSON.stringify(obtenu));

async function telephone() {
  const contexte = await navigateur.newContext({ serviceWorkers: 'block' });
  await contexte.route('**/api/**', (route) => route.abort());
  const page = await contexte.newPage();
  await page.addInitScript(outils);
  const ouvrir = () => page.goto(new URL('manifest.webmanifest', APP_URL).href);
  // Le premier appel connecte le compte (l'application se recharge s'il change), le second travaille.
  const jouer = async (fonction, id, ...args) => {
    await ouvrir();
    await page.evaluate(async (compte) => {
      const m = await window.charger();
      m.storage.rattacherStockage(compte);
    }, id);
    await ouvrir();
    return page.evaluate(([f, a]) => window[f](...a), [fonction, [id, ...args]]);
  };
  return { contexte, page, ouvrir, jouer };
}

for (const horsLigne of [false, true]) {
  const mode = horsLigne ? 'hors ligne' : 'en ligne';
  const t = await telephone();
  await t.ouvrir();
  // Modules déjà chargés avant de couper le réseau, comme avec l'application installée.
  const jouer = async (...args) => {
    await t.contexte.setOffline(false);
    if (!horsLigne) return t.jouer(...args);
    const [fonction, id, ...reste] = args;
    await t.ouvrir();
    await t.page.evaluate(async (compte) => { (await window.charger()).storage.rattacherStockage(compte); }, id);
    await t.ouvrir();
    await t.page.evaluate(() => window.charger());
    await t.contexte.setOffline(true);
    return t.page.evaluate(([f, a]) => window[f](...a), [fonction, [id, ...reste]]);
  };

  await jouer('ecrire', A, 'A');
  egal(`${mode} · A retrouve ses données`, await jouer('lire', A), attendu('A'));
  egal(`${mode} · B (session de A expirée) ne voit rien de A`, await jouer('lire', B), VIDE);
  await jouer('ecrire', B, 'B');
  egal(`${mode} · B voit les siennes, pas celles de A`, await jouer('lire', B), attendu('B'));
  await jouer('deconnecter', B);
  egal(`${mode} · après la déconnexion de B, A a tout gardé`, await jouer('lire', A), attendu('A'));
  egal(`${mode} · B reconnecté repart de zéro`, await jouer('lire', B), VIDE);
  await jouer('ecrire', B, 'B');
  await jouer('deconnecter', A);
  egal(`${mode} · après la déconnexion de A, B a tout gardé`, await jouer('lire', B), attendu('B'));
  egal(`${mode} · A reconnecté repart de zéro`, await jouer('lire', A), VIDE);
  await t.contexte.close();
}

// Téléphone mis à jour depuis la V1.6.1 : les données existantes reviennent à leur propriétaire.
{
  const t = await telephone();
  await t.ouvrir();
  await t.page.evaluate(async (a) => {
    const { storage } = await window.charger();
    storage.saveSettings('dev', { home: { label: 'chez A', lat: 1, lng: 2 }, homeOwnerId: a });
    storage.saveLocalState('dev', null, [{ id: 'arret-A' }], null);
    await storage.rememberPlace({ label: 'adresse A', lat: 48.1, lng: 2, source: 'manual' });
  }, A);
  const b = await t.jouer('lire', B);
  check('mise à jour · B ne voit ni la saisie ni le carnet de A', b.saisie === '' && b.lieux === '', JSON.stringify(b));
  const a = await t.jouer('lire', A);
  check('mise à jour · A les retrouve', a.saisie === 'arret-A' && a.lieux === 'adresse A', JSON.stringify(a));
  await t.contexte.close();
}

// M5 : entre l'échange de comptes et le rechargement, l'ancienne page ne réécrit rien.
{
  const t = await telephone();
  await t.jouer('ecrire', A, 'A');
  await t.ouvrir();
  const apres = await t.page.evaluate(async (b) => {
    const { storage } = await window.charger();
    const echange = storage.rattacherStockage(b);
    storage.saveLocalState('dev', null, [{ id: 'arret-A' }], null);
    storage.saveLiveTour('dev', { status: 'in_progress', stops: [] });
    storage.saveSettings('dev', { departTime: '07:00' });
    return { echange, saisie: localStorage.getItem('prime-logistics-v0:dev'), tour: localStorage.getItem('prime-logistics-v0:live-tour:dev') };
  }, B);
  check('M5 · échange signalé et aucune réécriture avant le rechargement', apres.echange === true && apres.saisie === null && apres.tour === null, JSON.stringify(apres));
  await t.contexte.close();
}

await navigateur.close();
console.log(`\n${checks} assertions, ${failures} échec(s)`);
process.exitCode = failures === 0 ? 0 : 1;
