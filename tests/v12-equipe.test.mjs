// V1.2 M4d : Équipe (admin), nouvelles sections Réglages, « Données et
// géolocalisation ». Partie moquée : formes exactes du serveur (users.list,
// users.create, users.update, users.reset_password, users.deactivate,
// settings.company.save, auth.logout). Partie réelle : base dédiée
// `prime_logistics_home_test` (home-fixture.php) — création d'un chauffeur,
// première connexion, choix du mot de passe, accueil.

import { webkit } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'docs', 'preuves', 'v1.2');
mkdirSync(OUT, { recursive: true });
mkdirSync(join(HERE, 'output'), { recursive: true });

let passed = 0;
const failures = [];
function check(nom, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`OK ${nom}`);
  } else {
    failures.push(nom);
    console.log(`ECHEC ${nom}${detail ? ` — ${detail}` : ''}`);
  }
}

const OK = (data) => ({ ok: true, data });
const ERR = (code, message, status = 400) => ({ ok: false, error: { code, message }, __status: status });

const ADMIN = { id: 'u2', nom: 'Admin Test', email: 'admin@prime.test', role: 'admin', doitChangerMdp: false };
const CHAUFFEUR = { id: 'u1', nom: 'Karim B.', email: 'karim@prime.test', role: 'chauffeur', doitChangerMdp: false };
const ENTREPRISE = {
  id: 'e1', nom: 'Prime Test',
  reglages: { depotLabel: '8 Place Bellecour 69002 Lyon', depotLat: 45.7538, depotLng: 4.857, dureeMagasinMin: 20, dureeBoutiqueMin: 5, heureDepartHabituelle: '05:00' },
};

function installRoutes(page, { role = 'admin', appels = {} } = {}) {
  const compte = role === 'admin' ? ADMIN : CHAUFFEUR;
  page.route(/action=auth\.me/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ utilisateur: compte, entreprise: ENTREPRISE, csrf: 'jeton' })),
  }));
  page.route(/action=auth\.logout/, (route) => {
    appels.logout = true;
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ loggedOut: true })) });
  });
  page.route(/action=tours\.today/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ today: new Date().toISOString().slice(0, 10), tours: [] })),
  }));
  page.route(/action=tourtypes\.list/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ tourtypes: [{ id: 't1', nom: 'Tournée 1', places: [] }] })),
  }));
  page.route(/action=planning\.week/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ debut: '2026-11-30', jours: [] })),
  }));
  page.route(/action=users\.list/, (route) => {
    appels.usersList = (appels.usersList ?? 0) + 1;
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(OK({ users: [
        { id: 'u1', nom: 'Karim B.', email: 'k@t.fr', role: 'chauffeur', actif: true },
        { id: 'u2', nom: 'Admin Test', email: 'a@t.fr', role: 'admin', actif: true },
        { id: 'u3', nom: 'Léa D.', email: 'l@t.fr', role: 'dispatcher', actif: true },
        { id: 'u4', nom: 'Marc T.', email: 'm@t.fr', role: 'chauffeur', actif: false },
      ] })),
    });
  });
  page.route(/action=users\.create/, (route) => {
    appels.create = route.request().postDataJSON() ?? {};
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(OK({ id: 'u9', temporary_password: 'Xk7bR2mQ9pLz' })),
    });
  });
  page.route(/action=users\.update/, (route) => {
    appels.update = route.request().postDataJSON() ?? {};
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ updated: true })) });
  });
  page.route(/action=users\.reset_password/, (route) => {
    appels.reset = route.request().postDataJSON() ?? {};
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ temporary_password: 'Nw4tZx8cV1bN' })) });
  });
  page.route(/action=users\.deactivate/, (route) => {
    appels.deactivate = route.request().postDataJSON() ?? {};
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ deactivated: true })) });
  });
  page.route(/action=settings\.company\.save/, (route) => {
    appels.companySave = route.request().postDataJSON() ?? {};
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(OK({ saved: true })) });
  });
  page.route(/action=(search_addresses|resolve_address|reverse_geocode)/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ results: [] })),
  }));
  // Tuiles locales (le CDN CARTO bloque parfois le chargeur > 45 s).
  installerTuilesLocales(page);
}

async function boot(page, appUrl, expectedSelector) {
  await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loader = document.querySelector('#app-loader');
    return !loader || loader.hidden || loader.classList.contains('is-exiting');
  }, null, { timeout: 45000 });
  await page.waitForSelector(expectedSelector, { timeout: 15000 });
  await page.waitForTimeout(500);
}

async function remplir(page, selector, value) {
  await page.locator(selector).fill('');
  await page.locator(selector).pressSequentially(value, { delay: 15 });
}

/** Masque la capsule d'installation uniquement pour la capture (décision Hamdi). */
async function capture(page, path) {
  await page.addStyleTag({ content: '#island-root { visibility: hidden !important; }' });
  await page.waitForTimeout(120);
  await page.screenshot({ path });
}

async function ouvrirReglages(page) {
  await page.locator('button[aria-label="Réglages"]').first().tap();
  await page.waitForSelector('#settings-screen:not([hidden])', { timeout: 10000 });
  await page.waitForTimeout(400);
}

async function main() {
  const wk = await webkit.launch();
  const APP = process.env.PRIME_APP_URL ?? 'http://127.0.0.1:8011/';

  // 1. Réglages de l'administrateur : sections COMPTE / ÉQUIPE / DONNÉES,
  //    valeurs de l'entreprise, pas de sous-titre « Nouveautés » (recette M4e).
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    const appels = {};
    installRoutes(page, { role: 'admin', appels });
    await boot(page, APP, '#home-screen:not([hidden])');
    await ouvrirReglages(page);
    const texte = await page.locator('#settings-screen').innerText();
    check('réglages admin : pas de sous-titre « Nouveautés »', !texte.includes('Nouveautés'));
    check('réglages admin : section COMPTE avec nom, rôle et entreprise', texte.includes('Admin Test') && texte.includes('Administrateur · Prime Test'));
    check('réglages admin : ligne « Synchronisation »', texte.includes('Synchronisation'));
    check('réglages admin : ligne « Se déconnecter »', texte.includes('Se déconnecter'));
    check('réglages admin : section ÉQUIPE avec « Utilisateurs »', texte.includes('ÉQUIPE') && texte.includes('Utilisateurs'));
    // Recette M4d : ligne « Importer les données de ce téléphone » masquée jusqu'à M6.
    check('réglages admin : « Importer les données de ce téléphone » masqué (M6)', !texte.includes('Importer les données de ce téléphone'));
    check('réglages admin : « Données et géolocalisation »', texte.includes('Données et géolocalisation'));
    // Recette M4e : l'export quitte le pied fixe et devient une ligne de DONNÉES.
    check('réglages admin : « Exporter l’historique · CSV / Excel » dans DONNÉES', texte.includes('Exporter l’historique · CSV / Excel'));
    check('réglages admin : plus de pied fixe (section DÉPÔT non recouverte)', (await page.locator('#settings-screen .sheet-footer').count()) === 0);
    check('réglages admin : dépôt de l’entreprise affiché', texte.includes('8 Place Bellecour 69002 Lyon'));
    const stepper = await page.locator('#settings-screen .pl-stepper__value', { hasText: '20 min' }).count();
    check('réglages admin : steppers de durée avec valeurs de l’entreprise', stepper === 1, String(stepper));
    await capture(page, join(OUT, 'reglages-admin-390x844.png'));

    // Un cran du stepper enregistre la durée dans l'entreprise.
    await page.locator('#settings-screen .pl-stepper__button[aria-label="Augmenter Magasin"]').tap();
    await page.waitForTimeout(500);
    check('réglages admin : + d’enregistrer settings.company.save', appels.companySave?.duree_magasin_min === 21, JSON.stringify(appels.companySave));
    await ctx.close();
  });

  // 2. Réglages du chauffeur : pas d'ÉQUIPE ni d'import, dépôt et durées
  //    en lecture seule, note « Réglé par votre responsable. ».
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    installRoutes(page, { role: 'chauffeur' });
    await boot(page, APP, '#home-screen:not([hidden])');
    await ouvrirReglages(page);
    const texte = await page.locator('#settings-screen').innerText();
    check('réglages chauffeur : pas de section ÉQUIPE', !texte.includes('ÉQUIPE') && !texte.includes('Utilisateurs'));
    check('réglages chauffeur : pas d’« Importer les données de ce téléphone »', !texte.includes('Importer les données de ce téléphone'));
    check('réglages chauffeur : « Données et géolocalisation » présent', texte.includes('Données et géolocalisation'));
    check('réglages chauffeur : pas de sous-titre « Nouveautés »', !texte.includes('Nouveautés'));
    const steppers = await page.locator('#settings-screen .pl-stepper').count();
    check('réglages chauffeur : durées sans stepper', steppers === 0, String(steppers));
    const notes = await page.locator('#settings-screen').innerText();
    const occurrences = (notes.match(/Réglé par votre responsable\./g) ?? []).length;
    check('réglages chauffeur : deux notes « Réglé par votre responsable. »', occurrences === 2, String(occurrences));
    const depot = await page.locator('#settings-screen .pl-vrow__title', { hasText: 'Dépôt' }).first();
    check('réglages chauffeur : dépôt sans chevron', (await depot.locator('xpath=ancestor::button').locator('.pl-vrow__chevron').count()) === 0);
    await capture(page, join(OUT, 'reglages-chauffeur-390x844.png'));

    // Se déconnecter : confirmation puis écran Connexion.
    await page.locator('#settings-screen .pl-vrow__title', { hasText: 'Se déconnecter' }).tap();
    await page.waitForSelector('#dialog-root .dialog', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
    const dialogue = await page.locator('#dialog-root').innerText();
    check('déconnexion : confirmation « Se déconnecter ? »', dialogue.includes('Se déconnecter ?'));
    await page.locator('#dialog-root button', { hasText: 'Se déconnecter' }).last().tap();
    await page.waitForSelector('#login-screen:not([hidden])', { timeout: 10000 });
    check('déconnexion : écran Connexion affiché', true);
    await ctx.close();
  });

  // 3. Équipe : liste, compte inactif, feuille de création avec mot de passe
  //    temporaire affiché une seule fois.
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    const appels = {};
    installRoutes(page, { role: 'admin', appels });
    await boot(page, APP, '#home-screen:not([hidden])');
    await ouvrirReglages(page);
    await page.locator('#settings-screen .pl-vrow__title', { hasText: 'Utilisateurs' }).tap();
    await page.waitForSelector('#equipe-screen:not([hidden]) .pl-vrow', { timeout: 10000 });
    await page.waitForTimeout(400);
    const entete = await page.locator('#equipe-screen .pl-head').innerText();
    check('équipe : titre « Équipe »', entete.includes('Équipe'));
    check('équipe : sous-titre « 4 comptes »', entete.includes('4 comptes'), entete);
    check('équipe : sous-lignes « rôle · e-mail »', (await page.locator('#equipe-screen .pl-vrow__sub', { hasText: 'Chauffeur · k@t.fr' }).count()) === 1);
    check('équipe : étiquette « Désactivé » sur le compte inactif', (await page.locator('#equipe-screen .equipe-badge-off', { hasText: 'Désactivé' }).count()) === 1);
    check('équipe : pied « Ajouter un compte »', (await page.locator('#equipe-screen .sheet-footer', { hasText: 'Ajouter un compte' }).count()) === 1);
    await capture(page, join(OUT, 'equipe-390x844.png'));

    // Création : feuille vide, Enregistrer inactif.
    await page.locator('#equipe-screen .sheet-footer .pl-btn--primary').tap();
    await page.waitForSelector('#equipe-screen .equipe-compte-sheet', { timeout: 10000 });
    check('compte : feuille « Nouveau compte » ouverte', (await page.locator('#equipe-screen .equipe-compte-sheet .pl-head').innerText()).includes('Nouveau compte'));
    const segmente = await page.locator('#equipe-screen .equipe-role-segment .pl-segment__item').allTextContents();
    check('compte : segmenté Chauffeur | Dispatcher | Administrateur', segmente.join('|') === 'Chauffeur|Dispatcher|Administrateur', segmente.join('|'));
    const enregistrer = page.locator('#equipe-screen .equipe-compte-sheet .sheet-footer .pl-btn--primary');
    check('compte : Enregistrer désactivé tant que le formulaire est vide', await enregistrer.isDisabled());
    await remplir(page, '#equipe-screen .auth-field__input[aria-label="Nom"]', 'Nina P.');
    await remplir(page, '#equipe-screen .auth-field__input[aria-label="E-mail"]', 'nina@prime.test');
    await page.waitForTimeout(300);
    check('compte : Enregistrer actif après saisie', !(await enregistrer.isDisabled()));
    await enregistrer.tap();
    await page.waitForSelector('#equipe-screen .equipe-mdp__valeur', { timeout: 10000 });
    check('compte : users.create appelé avec nom, e-mail et rôle', appels.create?.nom === 'Nina P.' && appels.create?.email === 'nina@prime.test' && appels.create?.role === 'chauffeur', JSON.stringify(appels.create));
    const mot = await page.locator('#equipe-screen .equipe-mdp__valeur').textContent();
    check('compte : mot de passe temporaire 12 caractères affiché', mot === 'Xk7bR2mQ9pLz', mot);
    check('compte : note « Affiché une seule fois. »', (await page.locator('#equipe-screen .equipe-compte-sheet').innerText()).includes('Affiché une seule fois. À changer à la première connexion.'));
    check('compte : bouton « Copier » présent', (await page.locator('#equipe-screen .equipe-mdp .pl-mini-pill', { hasText: 'Copier' }).count()) === 1);
    // Recette M4d : après création, le pied devient « Terminé » (noir, actif).
    const boutonPied = page.locator('#equipe-screen .equipe-compte-sheet .sheet-footer .pl-btn--primary');
    check('compte : après création, le bouton devient « Terminé »', (await boutonPied.textContent()) === 'Terminé' && !(await boutonPied.isDisabled()));
    await boutonPied.tap();
    await page.waitForTimeout(600);
    check('compte : « Terminé » ferme la feuille et recharge la liste', (await page.locator('#equipe-screen .equipe-compte-sheet').count()) === 0 && (await page.locator('#equipe-screen .equipe-row').count()) >= 4);
    await capture(page, join(OUT, 'compte-nouveau-mdp-390x844.png'));
    await ctx.close();
  });

  // 4. Compte existant : réinitialisation et désactivation confirmée.
  await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
    const page = await ctx.newPage();
    const appels = {};
    installRoutes(page, { role: 'admin', appels });
    await boot(page, APP, '#home-screen:not([hidden])');
    await ouvrirReglages(page);
    await page.locator('#settings-screen .pl-vrow__title', { hasText: 'Utilisateurs' }).tap();
    await page.waitForSelector('#equipe-screen:not([hidden]) .pl-vrow', { timeout: 10000 });
    // Feuille de Karim B. (chauffeur actif).
    await page.locator('#equipe-screen .pl-vrow', { hasText: 'Karim B.' }).first().tap();
    await page.waitForSelector('#equipe-screen .equipe-compte-sheet', { timeout: 10000 });
    check('compte existant : champs pré-remplis', (await page.locator('#equipe-screen .auth-field__input[aria-label="Nom"]').inputValue()) === 'Karim B.');
    const segmenteChoisi = await page.locator('#equipe-screen .equipe-role-segment .pl-segment__item[aria-selected="true"]').textContent();
    check('compte existant : segmenté pré-rempli sur « Chauffeur »', segmenteChoisi === 'Chauffeur', segmenteChoisi);
    await page.locator('#equipe-screen .equipe-compte-sheet .pl-vrow', { hasText: 'Réinitialiser le mot de passe' }).tap();
    await page.waitForSelector('#equipe-screen .equipe-mdp__valeur', { timeout: 10000 });
    check('compte : users.reset_password appelé avec l’id', appels.reset?.id === 'u1', JSON.stringify(appels.reset));
    check('compte : nouveau mot de passe temporaire affiché', (await page.locator('#equipe-screen .equipe-mdp__valeur').textContent()) === 'Nw4tZx8cV1bN');

    // Désactiver : confirmation, Annuler ne fait rien.
    await page.locator('#equipe-screen .equipe-compte-sheet .pl-vrow', { hasText: 'Désactiver le compte' }).tap();
    await page.waitForTimeout(400);
    const dialogue = await page.locator('#dialog-root').innerText();
    check('désactivation : confirmation affichée', dialogue.includes('Désactiver ce compte ?'));
    await page.locator('#dialog-root button', { hasText: 'Annuler' }).tap();
    await page.waitForTimeout(300);
    check('désactivation : Annuler ne désactive pas', appels.deactivate === undefined);
    await page.locator('#equipe-screen .equipe-compte-sheet .pl-vrow', { hasText: 'Désactiver le compte' }).tap();
    await page.waitForTimeout(300);
    await page.locator('#dialog-root button', { hasText: 'Désactiver' }).last().tap();
    await page.waitForSelector('#equipe-screen:not([hidden]) .pl-vrow', { timeout: 10000 });
    check('désactivation : users.deactivate appelé avec l’id', appels.deactivate?.id === 'u1', JSON.stringify(appels.deactivate));
    check('désactivation : feuille fermée, liste rechargée', (await page.locator('#equipe-screen .equipe-compte-sheet').count()) === 0 && appels.usersList >= 2, `${appels.usersList ?? 0} chargements`);

    // Renommage : modification du nom puis Enregistrer → users.update.
    await page.locator('#equipe-screen .pl-vrow', { hasText: 'Karim B.' }).first().tap();
    await page.waitForSelector('#equipe-screen .equipe-compte-sheet', { timeout: 10000 });
    await remplir(page, '#equipe-screen .auth-field__input[aria-label="Nom"]', 'Karim B.2');
    await page.locator('#equipe-screen .equipe-compte-sheet .sheet-footer .pl-btn--primary').tap();
    await page.waitForTimeout(600);
    check('compte : users.update appelé (nouveau nom)', appels.update?.nom === 'Karim B.2' && appels.update?.id === 'u1', JSON.stringify(appels.update));
    await ctx.close();
  });

  // 5. Données et géolocalisation : textes exacts, captures 390 × 844 et 360 × 780.
  for (const [w, h] of [[390, 844], [360, 780]]) {
    await wk.newContext({ viewport: { width: w, height: h }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
      const page = await ctx.newPage();
      installRoutes(page, { role: 'chauffeur' });
      await boot(page, APP, '#home-screen:not([hidden])');
      await ouvrirReglages(page);
      await page.locator('#settings-screen .pl-vrow__title', { hasText: 'Données et géolocalisation' }).tap();
      await page.waitForSelector('#rgpd-screen:not([hidden])', { timeout: 10000 });
      await page.waitForTimeout(400);
      const texte = await page.locator('#rgpd-screen').innerText();
      check(`rgpd ${w} : titre`, (await page.locator('#rgpd-screen .pl-head').innerText()).includes('Données et géolocalisation'));
      check(`rgpd ${w} : ce qui est enregistré`, texte.includes('Ce qui est enregistré : vos heures d’arrivée et de fin à chaque arrêt, le statut de chaque arrêt et la position du téléphone au moment de chaque action de la tournée'));
      check(`rgpd ${w} : qui le voit`, texte.includes('Qui le voit : votre responsable et l’administrateur de l’entreprise.'));
      check(`rgpd ${w} : durée`, texte.includes('Combien de temps : les positions sont effacées après 12 mois.'));
      check(`rgpd ${w} : jamais conservé`, texte.includes('Ce qui n’est jamais conservé : votre domicile (transmis seulement pour calculer le trajet de fin) et les photos prises par le scan d’adresse.'));
      check(`rgpd ${w} : hors tournée jamais envoyée`, texte.includes('En dehors de la tournée, la position n’est jamais envoyée.'));
      check(`rgpd ${w} : contact`, texte.includes('Pour toute question sur vos données, contactez l’administrateur de votre entreprise.'));
      await capture(page, join(OUT, `rgpd-${w}x${h}.png`));
      await ctx.close();
    });
  }

  // ------------------------------------------------------------ partie réelle ---
  const setup = spawnSync('php', [join(HERE, 'support', 'home-fixture.php'), 'setup'], { encoding: 'utf8' });
  const ligne = setup.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop() ?? '{}';
  const infos = JSON.parse(ligne || '{}');
  if (infos.ok !== true) {
    check('partie réelle : MySQL indisponible, scénario signalé et sauté', true, infos.raison ?? 'sans base');
  } else {
    const APPREEL = `http://127.0.0.1:${infos.port}/`;
    const server = spawn('php', ['-S', `127.0.0.1:${infos.port}`, '-t', 'public'], {
      cwd: join(HERE, '..'),
      env: { ...process.env, PRIME_LOGISTICS_CONFIG: infos.config },
      stdio: 'ignore',
    });
    try {
      let pret = false;
      for (let i = 0; i < 40 && !pret; i += 1) {
        await new Promise((r) => setTimeout(r, 250));
        try { pret = (await fetch(`${APPREEL}api/?action=ping`, { method: 'POST' })).ok; } catch { pret = false; }
      }
      check('partie réelle : serveur de test démarré', pret);

      // Admin : Réglages › Équipe › créer un chauffeur réel.
      const motTemporaire = await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
        const page = await ctx.newPage();
        installerTuilesLocales(page);
        await boot(page, APPREEL, '#login-screen:not([hidden])');
        await remplir(page, '#login-email', infos.admin.email);
        await remplir(page, '#login-password', infos.admin.password);
        await page.locator('#login-screen .auth-submit').tap();
        await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
        await ouvrirReglages(page);
        check('réel : réglages admin sans sous-titre « Nouveautés »', !(await page.locator('#settings-screen').innerText()).includes('Nouveautés'));
        await page.locator('#settings-screen .pl-vrow__title', { hasText: 'Utilisateurs' }).tap();
        await page.waitForSelector('#equipe-screen:not([hidden]) .pl-vrow', { timeout: 10000 });
        check('réel : équipe chargée (2 comptes initiaux)', (await page.locator('#equipe-screen .equipe-row').count()) === 2, String(await page.locator('#equipe-screen .equipe-row').count()));
        await page.locator('#equipe-screen .sheet-footer .pl-btn--primary').tap();
        await page.waitForSelector('#equipe-screen .equipe-compte-sheet', { timeout: 10000 });
        await remplir(page, '#equipe-screen .auth-field__input[aria-label="Nom"]', 'Nina P.');
        await remplir(page, '#equipe-screen .auth-field__input[aria-label="E-mail"]', 'nina@test.fr');
        await page.locator('#equipe-screen .equipe-compte-sheet .sheet-footer .pl-btn--primary').tap();
        await page.waitForSelector('#equipe-screen .equipe-mdp__valeur', { timeout: 10000 });
        const mot = (await page.locator('#equipe-screen .equipe-mdp__valeur').textContent()).trim();
        check('réel : mot de passe temporaire de 12 caractères affiché', /^[A-Za-z0-9]{12}$/.test(mot), mot);
        await capture(page, join(OUT, 'compte-reel-mdp-temporaire-390x844.png'));
        return mot;
      });

      // Première connexion du nouveau chauffeur : mot de passe temporaire,
      // choix du mot de passe, accueil chauffeur.
      await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
        const page = await ctx.newPage();
        installerTuilesLocales(page);
        await boot(page, APPREEL, '#login-screen:not([hidden])');
        await remplir(page, '#login-email', 'nina@test.fr');
        await remplir(page, '#login-password', motTemporaire);
        await page.locator('#login-screen .auth-submit').tap();
        await page.waitForSelector('#password-screen:not([hidden])', { timeout: 15000 });
        check('réel : écran « Nouveau mot de passe » (M4a)', (await page.locator('#password-screen .auth-title').innerText()).includes('Nouveau mot de passe'));
        await remplir(page, '#password-new', 'NouveauMotDePasse12');
        await remplir(page, '#password-confirm', 'NouveauMotDePasse12');
        await page.locator('#password-screen .auth-submit').tap();
        await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
        await page.waitForTimeout(800);
        const accueil = await page.locator('#home-screen').innerText();
        check('réel : accueil du chauffeur après changement de mot de passe', accueil.includes("Aucune tournée prévue aujourd'hui."), accueil.slice(0, 120));
        await capture(page, join(OUT, 'premiere-connexion-accueil-390x844.png'));

        // Se déconnecter puis se reconnecter avec le NOUVEAU mot de passe.
        await page.locator('button[aria-label="Réglages"]').first().tap();
        await page.waitForSelector('#settings-screen:not([hidden])', { timeout: 10000 });
        await page.locator('#settings-screen .pl-vrow__title', { hasText: 'Se déconnecter' }).tap();
        await page.waitForTimeout(400);
        await page.locator('#dialog-root button', { hasText: 'Se déconnecter' }).last().tap();
        await page.waitForSelector('#login-screen:not([hidden])', { timeout: 10000 });
        check('réel : déconnexion du chauffeur → Connexion', true);
        await remplir(page, '#login-email', 'nina@test.fr');
        await remplir(page, '#login-password', 'NouveauMotDePasse12');
        await page.locator('#login-screen .auth-submit').tap();
        await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
        check('réel : reconnexion avec le nouveau mot de passe', true);
        // L'admin la voit dans l'Équipe (liste rechargée).
      });

      await wk.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }).then(async (ctx) => {
        const page = await ctx.newPage();
        installerTuilesLocales(page);
        await boot(page, APPREEL, '#login-screen:not([hidden])');
        await remplir(page, '#login-email', infos.admin.email);
        await remplir(page, '#login-password', infos.admin.password);
        await page.locator('#login-screen .auth-submit').tap();
        await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
        await ouvrirReglages(page);
        await page.locator('#settings-screen .pl-vrow__title', { hasText: 'Utilisateurs' }).tap();
        await page.waitForSelector('#equipe-screen:not([hidden]) .equipe-row', { timeout: 10000 });
        check('réel : Nina P. dans la liste de l’équipe', (await page.locator('#equipe-screen .equipe-row', { hasText: 'Nina P.' }).count()) === 1);
        check('réel : sous-ligne « Chauffeur · nina@test.fr »', (await page.locator('#equipe-screen .pl-vrow__sub', { hasText: 'Chauffeur · nina@test.fr' }).count()) === 1);
        await capture(page, join(OUT, 'equipe-reel-390x844.png'));
      });
    } finally {
      server.kill();
      spawnSync('php', [join(HERE, 'support', 'home-fixture.php'), 'cleanup'], { encoding: 'utf8' });
    }
  }

  await wk.close();
  console.log(failures.length === 0 ? `V12-EQUIPE OK ${passed} contrôles` : `V12-EQUIPE : ${failures.length} échec(s) sur ${passed + failures.length}`);
  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
