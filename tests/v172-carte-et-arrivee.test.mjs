// V1.7.2 — Tests Playwright : couleurs (30 tournées), 4 cartes bureau avec marqueurs unifiés,
// popup Liquid Glass, et bouton chauffeur « Annuler l'arrivée » (en ligne / hors ligne, mobile).
// Exécution : node tests/v172-carte-et-arrivee.test.mjs
// Captures PNG générées dans tests/output/v172/ (sans vidéo).

import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installerTuilesLocales } from './support/tiles.mjs';
import {
  PALETTE_TOURNEES,
  couleurTournee,
  couleurTourneePourIndex,
  enregistrerCouleursTournees,
  prochaineCouleurLibre,
} from '../public/assets/js/bureau-format.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, 'output', 'v172');
mkdirSync(OUT_DIR, { recursive: true });

const APP_URL = process.env.PRIME_APP_URL || 'http://127.0.0.1:8011/';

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

const OK = (data) => ({ ok: true, data });
const TODAY = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

const DEPOT = { label: 'Dépôt Lyon', lat: 45.7300, lng: 4.8350 };
const PLACES = [
  { id: 'p1', nom: 'Magasin Centre', adresse: '10 rue de la République, Lyon', lat: 45.7560, lng: 4.8320, type: 'magasin', archive: false },
  { id: 'p2', nom: 'Épicerie Serrée A', adresse: '12 rue de la République, Lyon', lat: 45.7615, lng: 4.8385, type: 'magasin', archive: false },
  { id: 'p3', nom: 'Épicerie Serrée B', adresse: '14 rue de la République, Lyon', lat: 45.7670, lng: 4.8450, type: 'magasin', archive: false },
  { id: 'p4', nom: 'Boutique Nord', adresse: '5 boulevard Croix-Rousse, Lyon', lat: 45.7740, lng: 4.8240, type: 'boutique', archive: false },
  { id: 'p5', nom: 'Point Sans Tournée', adresse: '99 avenue Berthelot, Lyon', lat: 45.7410, lng: 4.8590, type: 'magasin', archive: false },
  { id: 'p6', nom: 'Magasin Est', adresse: '3 place Bellecour, Lyon', lat: 45.7510, lng: 4.8680, type: 'magasin', archive: false },
];

const C_T1 = '#D11F2B';
const C_T2 = '#0A66D6';
const C_T3 = '#1E8238';

const TOURTYPES = [
  { id: 'tt1', nom: 'Tournée Centre', couleur: C_T1, places: [PLACES[0], PLACES[1], PLACES[2]] },
  { id: 'tt2', nom: 'Tournée Nord', couleur: C_T2, places: [PLACES[3]] },
  { id: 'tt3', nom: 'Tournée Est', couleur: C_T3, places: [PLACES[5]] },
];

const LIVE_TOURS = [
  {
    id: 'lt1',
    affectation_id: 'aff1',
    statut: 'en_cours',
    chauffeur: { id: 'ch1', nom: 'Karim Benali', initiales: 'KB', telephone: '0600000001' },
    tournee_type: { id: 'tt1', nom: 'Tournée Centre', couleur: C_T1 },
    depart_prevu: '06:00',
    depart_reel: `${TODAY} 06:05:00`,
    fin_reelle: null,
    en_pause: false,
    compteurs: { total: 3, livres: 1, echecs: 0, sautes: 0 },
    ecart_min: 0,
    position: { lat: 45.7588, lng: 4.8352, age_s: 10 },
    plan: null,
    arrets: [
      { id: 'a1', lieu_id: 'p1', position: 0, nom: PLACES[0].nom, adresse: PLACES[0].adresse, lat: PLACES[0].lat, lng: PLACES[0].lng, statut: 'livre', ecarts: [], alertes_temperature: [] },
      { id: 'a2', lieu_id: 'p2', position: 1, nom: PLACES[1].nom, adresse: PLACES[1].adresse, lat: PLACES[1].lat, lng: PLACES[1].lng, statut: 'a_venir', ecarts: [], alertes_temperature: [] },
      { id: 'a3', lieu_id: 'p3', position: 2, nom: PLACES[2].nom, adresse: PLACES[2].adresse, lat: PLACES[2].lat, lng: PLACES[2].lng, statut: 'a_venir', ecarts: [], alertes_temperature: [] },
    ],
  },
  {
    id: 'lt2',
    affectation_id: 'aff2',
    statut: 'en_cours',
    chauffeur: { id: 'ch2', nom: 'Sami Durand', initiales: 'SD', telephone: '0600000002' },
    tournee_type: { id: 'tt2', nom: 'Tournée Nord', couleur: C_T2 },
    depart_prevu: '06:30',
    depart_reel: `${TODAY} 06:35:00`,
    fin_reelle: null,
    en_pause: false,
    compteurs: { total: 1, livres: 0, echecs: 0, sautes: 0 },
    ecart_min: 2,
    position: { lat: 45.7680, lng: 4.8320, age_s: 15 },
    plan: null,
    arrets: [
      { id: 'a4', lieu_id: 'p4', position: 0, nom: PLACES[3].nom, adresse: PLACES[3].adresse, lat: PLACES[3].lat, lng: PLACES[3].lng, statut: 'a_venir', ecarts: [], alertes_temperature: [] },
    ],
  },
];

const INFOS_JOUR = {
  date: TODAY,
  affectations_par_type: {
    tt1: [{ affectation_id: 'aff1', chauffeur_id: 'ch1', chauffeur_nom: 'Karim Benali' }],
    tt2: [{ affectation_id: 'aff2', chauffeur_id: 'ch2', chauffeur_nom: 'Sami Durand' }],
    // tt3 volontairement sans chauffeur → « Non affecté »
  },
  preparations_par_lieu: { p1: 12, p2: 8 },
  preparations_par_aff_lieu: { 'aff1|p1': 12, 'aff1|p2': 8 },
  chargements_par_lieu: { p1: 15 },
  chargements_par_aff_lieu: { 'aff1|p1': 15 },
};

function makeFakeLegs(points) {
  const legs = [];
  for (let i = 0; i < (points?.length ?? 0) - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    legs.push({ geometry: [[a.lng, a.lat], b.lng ? [(a.lng + b.lng) / 2, (a.lat + b.lat) / 2] : [b.lng, b.lat], [b.lng, b.lat]] });
  }
  return legs;
}

function rgbToHex(rgb) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(String(rgb || ''));
  if (!m) return '';
  return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

async function main() {
  // 1. Test pur des couleurs côté client (30 tournées types, stabilité).
  const prises = [];
  for (let i = 0; i < 30; i += 1) prises.push(prochaineCouleurLibre(prises));
  check('palette client >= 20 couleurs', PALETTE_TOURNEES.length >= 20, `nb=${PALETTE_TOURNEES.length}`);
  check('30 couleurs uniques côté client', new Set(prises).size === 30, `uniques=${new Set(prises).size}`);
  enregistrerCouleursTournees([
    { id: 'c1', nom: 'Alpha', couleur: prises[0] },
    { id: 'c2', nom: 'Beta', couleur: prises[1] },
  ]);
  check('couleurTournee retrouve par id même après renommage', couleurTournee({ id: 'c1', nom: 'Alpha Renommée' }) === prises[0]);
  check('couleurTournee retrouve par nom', couleurTournee('Beta') === prises[1]);
  check('couleurTourneePourIndex génère au-delà de la palette', couleurTourneePourIndex(29).startsWith('#'));

  const browser = await chromium.launch({ headless: true });
  try {
    // 2. Bureau : 4 cartes + popup Liquid Glass (desktop 1280×800).
    const ctxBureau = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctxBureau.newPage();
    await installerTuilesLocales(page);

    let tourTypesCourants = TOURTYPES.map((t) => ({ ...t, places: [...t.places] }));
    await page.route(/\/api\/\?action=/, async (route) => {
      const url = new URL(route.request().url());
      const action = url.searchParams.get('action') || '';
      const body = route.request().postDataJSON() ?? {};
      const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });
      if (action === 'auth.me') {
        return fulfill({
          utilisateur: { id: 'u-adm', nom: 'Admin Test', email: 'admin@test.fr', role: 'admin' },
          entreprise: { id: 'e1', nom: 'Prime V172', depot: DEPOT, reglages: { depotLat: DEPOT.lat, depotLng: DEPOT.lng, depotLabel: DEPOT.label, heureDepartHabituelle: '05:00' } },
          livraison: { activite: 'produits_frais', protocoles: null, motifs_bl: [], photos_conservation_j: 90, activite_def: { code: 'produits_frais', nom: 'Produits frais', unite: { nature: 'cagette', singulier: 'cagette', pluriel: 'cagettes', colonne: 'Cag.' }, types: { magasin: { nom: 'Magasin' }, boutique: { nom: 'Boutique' } }, modules: { preparation: true } } },
          csrf: 'tok',
        });
      }
      if (action === 'tourtypes.list') return fulfill({ tourtypes: tourTypesCourants });
      if (action === 'tourtypes.stats') return fulfill({ stats: tourTypesCourants.map((t) => ({ id: t.id, nom: t.nom, couleur: t.couleur, points_actifs: t.places.length, duree_estimee_s: 3600 })) });
      if (action === 'places.list') return fulfill({ places: PLACES });
      if (action === 'live.today') return fulfill({ tours: LIVE_TOURS });
      if (action === 'map.infos_jour') return fulfill(INFOS_JOUR);
      if (action === 'route.legs') return fulfill({ legs: makeFakeLegs(body.points) });
      if (action === 'planning.list') return fulfill({ days: [], exclusions: [] });
      if (action === 'repartition.disponibles') return fulfill({ chauffeurs: [{ id: 'ch1', nom: 'Karim Benali', initiales: 'KB', disponible: true }, { id: 'ch2', nom: 'Sami Durand', initiales: 'SD', disponible: true }] });
      if (action === 'repartition.calculer') {
        return fulfill({
          date: TODAY,
          resume: { total_points: 4, total_duree_min: 180, total_distance_km: 24, max_depassement_min: 0 },
          tournees: [
            { chauffeur: { id: 'ch1', nom: 'Karim Benali', initiales: 'KB' }, couleur: C_T1, duree_min: 110, conduite_min: 50, sur_place_min: 60, distance_km: 14, chargement_min: 0, debut: '06:00', depart: '06:00', fin_prevue: '07:50', niveau: 'ok', depassement_min: 0, creneaux_non_respectes: 0, arrets: [{ point_id: 'p1', nom: PLACES[0].nom, adresse: PLACES[0].adresse, lat: PLACES[0].lat, lng: PLACES[0].lng, eta: '06:15' }, { point_id: 'p2', nom: PLACES[1].nom, adresse: PLACES[1].adresse, lat: PLACES[1].lat, lng: PLACES[1].lng, eta: '06:40' }, { point_id: 'p3', nom: PLACES[2].nom, adresse: PLACES[2].adresse, lat: PLACES[2].lat, lng: PLACES[2].lng, eta: '07:05' }] },
            { chauffeur: { id: 'ch2', nom: 'Sami Durand', initiales: 'SD' }, couleur: C_T2, duree_min: 70, conduite_min: 30, sur_place_min: 40, distance_km: 10, chargement_min: 0, debut: '06:00', depart: '06:00', fin_prevue: '07:10', niveau: 'ok', depassement_min: 0, creneaux_non_respectes: 0, arrets: [{ point_id: 'p4', nom: PLACES[3].nom, adresse: PLACES[3].adresse, lat: PLACES[3].lat, lng: PLACES[3].lng, eta: '06:20' }] },
          ],
        });
      }
      return fulfill({});
    });

    await page.goto(APP_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.lg-stop-pin', { timeout: 10000 });
    await page.waitForTimeout(800);

    // Carte globale « Tournées ».
    const pinsAccueil = await page.evaluate(() => [...document.querySelectorAll('.lg-stop-pin')].map((el) => ({
      cls: el.className,
      text: el.textContent?.trim() || '',
      bg: getComputedStyle(el).backgroundColor,
    })));
    const pinsColores = pinsAccueil.filter((p) => !p.cls.includes('neutral'));
    const pinsNeutres = pinsAccueil.filter((p) => p.cls.includes('neutral'));
    check('carte globale : 5 points affectés colorés et numérotés', pinsColores.length === 5, `trouvé=${pinsColores.length}`);
    check('carte globale : 1 point sans tournée neutre sans numéro', pinsNeutres.length === 1 && pinsNeutres[0].text === '', JSON.stringify(pinsNeutres));
    check('carte globale : couleurs conformes (rouge, bleu, vert)', [C_T1, C_T2, C_T3].every((c) => pinsColores.some((p) => rgbToHex(p.bg) === c)), JSON.stringify(pinsColores.map((p) => rgbToHex(p.bg))));
    await page.screenshot({ path: join(OUT_DIR, '01-carte-globale-tournees.png') });

    // Popup au clic sur le point 1 (a chargement=15 prioritaire sur preparation=12).
    const premierMarqueur = page.locator('.lg-stop-pin', { hasText: /^1$/ }).first();
    await premierMarqueur.click({ force: true });
    await page.waitForSelector('.lg-stop-popup .lg-sp', { timeout: 5000 });
    await page.waitForTimeout(400);
    const popupTxt = await page.locator('.lg-stop-popup .lg-sp').textContent();
    check('popup affiche nom, adresse, position et chauffeur', /Magasin Centre/.test(popupTxt || '') && /République/.test(popupTxt || '') && /n° 1 sur 3/.test(popupTxt || '') && /Karim B\./.test(popupTxt || ''), popupTxt || '');
    check('popup affiche quantité chargement (15 cagettes)', /15 cagettes/.test(popupTxt || ''), popupTxt || '');
    await page.screenshot({ path: join(OUT_DIR, '02-popup-point.png') });

    // Fermeture par Échap.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check('popup fermé par Échap', (await page.locator('.lg-stop-popup').count()) === 0);

    // Popup d'un point sans chauffeur ni cagettes (p6 sur tt3).
    await page.evaluate(() => {
      const m = [...document.querySelectorAll('.lg-stop-pin')].find((el) => getComputedStyle(el).backgroundColor === 'rgb(30, 130, 56)');
      m?.click();
    });
    await page.waitForSelector('.lg-stop-popup .lg-sp', { timeout: 5000 });
    const popupVideTxt = await page.locator('.lg-stop-popup .lg-sp').textContent();
    check('popup affiche Non affecté et Non renseigné', /Non affecté/.test(popupVideTxt || '') && /Non renseigné/.test(popupVideTxt || ''), popupVideTxt || '');
    await page.locator('.lg-stop-popup .leaflet-popup-close-button').click();
    await page.waitForTimeout(200);
    check('popup fermé par la croix', (await page.locator('.lg-stop-popup').count()) === 0);

    // Réorganisation des points : l'ordre sur la carte globale se met à jour.
    tourTypesCourants = [
      { ...TOURTYPES[0], places: [PLACES[2], PLACES[0], PLACES[1]] },
      TOURTYPES[1],
      TOURTYPES[2],
    ];
    await page.evaluate(async () => {
      const v11 = await import('./assets/js/v11.js');
      const mapMod = await import('./assets/js/map.js');
      await v11.chargerTourtypesEntreprise(true);
      mapMod.invaliderTracesTourTypes();
    });
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const m = [...document.querySelectorAll('.lg-stop-pin')].find((el) => el.textContent?.trim() === '1');
      m?.click();
    });
    await page.waitForSelector('.lg-stop-popup .lg-sp', { timeout: 5000 });
    const popupReorg = await page.locator('.lg-stop-popup .lg-sp').textContent();
    check('numéro mis à jour après réorganisation', /Épicerie Serrée B/.test(popupReorg || ''), popupReorg || '');
    await page.keyboard.press('Escape');

    // Carte « En direct » vue d'ensemble.
    await page.locator('#lg-dock [data-cle="endirect"]').click();
    await page.waitForSelector('.sd-card, .sd-row, [data-ecran="endirect"]', { timeout: 8000 });
    await page.waitForTimeout(800);
    const pinsDirect = await page.evaluate(() => [...document.querySelectorAll('.lg-stop-pin')].map((el) => ({
      cls: el.className, text: el.textContent?.trim() || '', bg: getComputedStyle(el).backgroundColor,
    })));
    check('En direct ensemble : 4 marqueurs colorés et numérotés', pinsDirect.length === 4, `nb=${pinsDirect.length}`);
    check('En direct ensemble : badge fait présent sur arrêt 1', pinsDirect.some((p) => p.cls.includes('done') && p.text === '1'));
    await page.screenshot({ path: join(OUT_DIR, '03-endirect-ensemble.png') });

    // Carte « En direct » détail d'une tournée.
    await page.evaluate(() => {
      const ligne = [...document.querySelectorAll('[data-ecran="endirect"] button, [data-ecran="endirect"] .row, [data-ecran="endirect"] .sd-row')].find((el) => /Tournée Centre|Karim/.test(el.textContent || ''));
      ligne?.click();
    });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(OUT_DIR, '04-endirect-detail.png') });
    const pinsDetail = await page.evaluate(() => [...document.querySelectorAll('.lg-stop-pin')].map((el) => ({
      cls: el.className, text: el.textContent?.trim() || '',
    })));
    check('En direct détail : marqueurs numérotés présents', pinsDetail.length >= 3, JSON.stringify(pinsDetail));

    // Répartition étape 4 (capture + vérif couleurs/numéros + menuArret).
    await page.locator('#lg-dock [data-cle="planning"]').click();
    await page.waitForTimeout(500);
    await page.evaluate(async () => {
      const { preparerRepartition } = await import('./assets/js/screens/repartition.js');
      const { setState, SCREENS } = await import('./assets/js/state.js');
      preparerRepartition(new Date().toISOString().slice(0, 10), ['p1', 'p2', 'p3', 'p4']);
      setState({ screen: SCREENS.REPARTITION });
    });
    await page.waitForSelector('[data-ecran="repartition"]', { timeout: 8000 });
    await page.waitForTimeout(400);
    // Étape 1 → Étape 2 (« Chauffeurs »).
    await page.locator('[data-ecran="repartition"] .rep-foot__next').click();
    await page.waitForSelector('[data-ecran="repartition"] .rep-driver-row', { timeout: 8000 });
    // Étape 2 : cliquer les chauffeurs → Étape 3 (« Date ») → Étape 4 (« Résultat »).
    await page.locator('[data-ecran="repartition"] .rep-driver-row', { hasText: /Karim Benali/ }).first().click();
    await page.waitForTimeout(150);
    await page.locator('[data-ecran="repartition"] .rep-driver-row', { hasText: /Sami Durand/ }).first().click();
    await page.waitForTimeout(200);
    await page.locator('[data-ecran="repartition"] .rep-foot__next').click();
    await page.waitForTimeout(350);
    await page.locator('[data-ecran="repartition"] .rep-foot__next').click();
    await page.waitForSelector('[data-ecran="repartition"][data-etape="4"]', { timeout: 6000 });
    await page.waitForTimeout(800);
    const pinsRep = await page.evaluate(() => [...document.querySelectorAll('.lg-stop-pin')].map((el) => ({
      text: el.textContent?.trim() || '', bg: getComputedStyle(el).backgroundColor,
    })));
    check('Répartition étape 4 : marqueurs colorés et numérotés', pinsRep.length >= 4, JSON.stringify(pinsRep));
    await page.evaluate(() => {
      const m = [...document.querySelectorAll('.lg-stop-pin')].find((el) => el.textContent?.trim() === '1');
      m?.click();
    });
    await page.waitForTimeout(400);
    const menuRepTxt = await page.locator('.rep-popover--arret').textContent().catch(() => '');
    check('Répartition : menuArret affiche infos + actions', /Magasin Centre/.test(menuRepTxt || '') && /n° 1 sur 3/.test(menuRepTxt || '') && /Déplacer vers/.test(menuRepTxt || '') && /Retirer de la répartition/.test(menuRepTxt || ''), menuRepTxt || '');
    await page.screenshot({ path: join(OUT_DIR, '05-repartition-etape4.png') });
    await ctxBureau.close();

    // 3. Chauffeur mobile (390×844) : « Annuler l'arrivée » + capture.
    const ctxMob = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const mob = await ctxMob.newPage();
    await installerTuilesLocales(mob);
    const syncEvents = [];
    await mob.route(/\/api\/\?action=/, async (route) => {
      const url = new URL(route.request().url());
      const action = url.searchParams.get('action') || '';
      const body = route.request().postDataJSON() ?? {};
      const fulfill = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK(data)) });
      if (action === 'auth.me') {
        return fulfill({
          utilisateur: { id: 'ch1', nom: 'Karim Benali', email: 'karim@test.fr', role: 'chauffeur' },
          entreprise: { id: 'e1', nom: 'Prime V172', depot: DEPOT, reglages: { depotLat: DEPOT.lat, depotLng: DEPOT.lng, depotLabel: DEPOT.label, heureDepartHabituelle: '06:00' } },
          livraison: { activite: 'produits_frais', protocoles: null, motifs_bl: [], photos_conservation_j: 90 },
          csrf: 'tok',
        });
      }
      if (action === 'tours.sync') {
        syncEvents.push(...(Array.isArray(body.events) ? body.events : []));
        return fulfill({ results: (body.events || []).map((e) => ({ id: e.id, status: 'recu' })) });
      }
      if (action === 'tours.today') return fulfill({ today: TODAY, tours: [] });
      if (action === 'planning.mine') return fulfill({ lundi: TODAY, depot: DEPOT, affectations: [] });
      if (action === 'route.legs') return fulfill({ legs: makeFakeLegs(body.points) });
      return fulfill({});
    });

    await mob.goto(APP_URL, { waitUntil: 'networkidle' });
    await mob.waitForTimeout(600);
    // Injecte une tournée en cours avec 1 arrêt `arrived` (sans protocole) via state.js.
    await mob.evaluate(async () => {
      const { setState, SCREENS } = await import('./assets/js/state.js');
      const now = new Date().toISOString();
      setState({
        screen: SCREENS.LIVE,
        liveTour: {
          id: 'tour-mob-1',
          tourTypeId: 'tt1',
          tourTypeName: 'Tournée Centre',
          status: 'in_progress',
          startedAt: now,
          depot: { label: 'Dépôt Lyon', lat: 45.7300, lng: 4.8350 },
          totals: { delivered: 0, failed: 0, skipped: 0, distanceM: 1200, serviceS: 0 },
          stops: [
            { id: 'stop-1', placeId: 'p1', order: 1, nom: 'Magasin Centre', name: 'Magasin Centre', adresse: '10 rue de la République', address: '10 rue de la République', lat: 45.7580, lng: 4.8350, type: 'magasin', status: 'arrived', arrivedAt: now, arrivedPos: null, statusBeforeArrive: 'en_route', navLaunchedAt: now },
            { id: 'stop-2', placeId: 'p2', order: 2, nom: 'Épicerie B', name: 'Épicerie B', adresse: '12 rue de la République', address: '12 rue de la République', lat: 45.7583, lng: 4.8356, type: 'magasin', status: 'pending' },
          ],
          plan: { order: ['stop-1', 'stop-2'], legs: [{ duration_s: 300, distance_m: 800 }, { duration_s: 120, distance_m: 400 }] },
        },
      });
    });
    await mob.waitForSelector('.pl-cancel-arrive', { timeout: 6000 });
    await mob.waitForTimeout(400);
    await mob.screenshot({ path: join(OUT_DIR, '06-chauffeur-annuler-arrivee-mobile.png') });
    check('chauffeur mobile : bouton « Annuler l’arrivée » visible', (await mob.locator('.pl-cancel-arrive').count()) >= 1);

    // Clique et confirme l'annulation.
    await mob.locator('.pl-cancel-arrive').first().click();
    await mob.waitForSelector('.dialog', { timeout: 4000 });
    const dlgTxt = await mob.locator('.dialog').textContent();
    check('dialogue de confirmation nommé et boutons présents', /Annuler l’arrivée chez Magasin Centre/.test(dlgTxt || '') && /Rester/.test(dlgTxt || ''), dlgTxt || '');
    await mob.locator('.dialog button.btn--danger').click();
    await mob.waitForTimeout(400);
    check('bouton disparu après annulation (arrêt revenu en_route)', (await mob.locator('.pl-cancel-arrive').count()) === 0);

    // Scénario hors ligne : ajout d'un événement `arrivee` puis annulation immédiate → aucune `annulation` en file.
    const fileResult = await mob.evaluate(async () => {
      const sq = await import('./assets/js/sync-queue.js');
      await sq.enregistrerEvenement({ type: 'arrivee', tourId: 'tour-offline', stopId: 'stop-offline', data: { lieuId: 'p99' } });
      const retires = await sq.retirerEvenement({ type: 'arrivee', tourId: 'tour-offline', stopId: 'stop-offline' });
      return { retires };
    });
    check('hors ligne : arrivee retirée de la file locale', fileResult.retires >= 1, JSON.stringify(fileResult));

    // Scénario brouillon avec données saisies + suppression + rechargement : rouvrirLivraisonSiEnCours ne rouvre rien.
    const protoCheck = await mob.evaluate(async () => {
      const stock = await import('./assets/js/livraison/stockage.js');
      const fl = await import('./assets/js/livraison/feuille-livraison.js');
      const now = new Date().toISOString();
      await stock.sauverLivraison({
        id: 'liv-test-1', arret_id: 'stop-proto-1', protocole_id: 'proto-1', protocole_version: 1,
        statut: 'en_cours', etape_courante: 'A', etapes_validees: [], ouverte_le: now,
        reponses: { A: { photo: { valeur: true } } }, lignes: [], medias: [],
      });
      const aDonnees = await fl.aDonneesSaisiesLivraison('stop-proto-1');
      const net = await fl.nettoyerLivraisonLocaleAnnulee({ id: 'stop-proto-1', placeId: 'p1' });
      const apres = await stock.lireLivraison('stop-proto-1');
      const rouvert = await fl.rouvrirLivraisonSiEnCours({ status: 'in_progress', stops: [{ id: 'stop-proto-1', status: 'pending' }] });
      return { aDonnees, livraisonEnvoyee: net.livraisonEnvoyee, apresNull: apres === null, rouvert };
    });
    check('brouillon non envoyé : données détectées, livraisonEnvoyee=false, supprimé et non rouvert',
      protoCheck.aDonnees === true && protoCheck.livraisonEnvoyee === false && protoCheck.apresNull === true && protoCheck.rouvert === false,
      JSON.stringify(protoCheck));

    await mob.reload({ waitUntil: 'networkidle' });
    check('après rechargement : aucune feuille de livraison rouverte', (await mob.locator('.lv-sheet-inner').count()) === 0);

    await ctxMob.close();
  } finally {
    await browser.close();
  }

  console.log(`\n${checks} assertions, ${failures} échec(s)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
