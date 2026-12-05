// V1.2 M4a — Suite « Connexion et mot de passe » (390 × 844 tactile, WebKit).
// Les actions auth sont moquées via page.route (formes exactes du serveur,
// messages exacts de la spec) : l'API réelle est couverte par tests/AuthTest.php.
// Le serveur sans base (auth.me → sansCompte) est simulé comme mockGeocode
// simule la recherche. Chaque écran : éléments visibles et non recouverts
// (elementFromPoint, comme v11-journey) ; aucune erreur console.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
import { installerTuilesLocales } from './support/tiles.mjs';

const APP = process.env.PRIME_APP_URL || 'http://127.0.0.1:8011/';
let failures = 0;
const checks = [];
function check(label, ok, detail = '') {
  checks.push({ label, ok: Boolean(ok), detail: String(detail).slice(0, 160) });
  console.log(ok ? `OK ${label}` : `ECHEC ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

/** Toucher un élément après vérification visible + non recouvert. */
async function tap(page, locator, label, { uncovered = true } = {}) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const box = await locator.boundingBox();
  if (!box) { check(`${label} : visible`, false, 'absent du DOM'); return; }
  if (uncovered) {
    const touched = await locator.evaluate((node) => {
      const r = node.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return node === top || node.contains(top) || (top && top.contains(node));
    });
    check(`${label} : visible et non recouvert`, touched, 'elementFromPoint');
  }
  await locator.tap();
}

const OK = (data) => ({ ok: true, data });
const ERR = (code, message, status) => ({ ok: false, __status: status, error: { code, message } });
const ABORT = () => ({ __abort: true });
const sansCompte = () => OK({ sansCompte: true });
const unauthorized = () => ERR('UNAUTHENTICATED', 'Connectez-vous pour continuer.', 401);

const ENTREPRISE = { id: 'e1', nom: 'Prime Test', reglages: {} };
const CHAUFFEUR = { id: 'u1', nom: 'Camille Chauffeur', email: 'chauffeur@prime.test', role: 'chauffeur', doitChangerMdp: false };
const CHAUFFEUR_TEMP = { ...CHAUFFEUR, doitChangerMdp: true };

function installAuthRoutes(page) {
  // Réponses remplaçables au fil des scénarios : chaque propriété est une
  // fonction (route) => Promise<réponse>.
  const responses = {
    me: () => sansCompte(),
    // Par défaut : refus de login avec le message exact de la spec (LOGIN_REFUSED).
    login: () => ERR('LOGIN_REFUSED', 'E-mail ou mot de passe incorrect.', 401),
    password: () => ERR('INVALID_PASSWORD', 'Au moins 10 caractères.', 400),
    // Géocodage (utilisé par le scénario 401 en cours d'utilisation).
    geocode: () => OK({
      results: [{ label: '8 Place Bellecour', secondary: '69002 Lyon', source: 'photon', lat: 45.7577, lng: 4.8320 }],
      source: 'photon', cached: false, count: 1,
    }),
  };
  const counters = { password: 0, login: 0 };
  const last = { password: null };

  page.route(/action=auth\.me/, async (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(responses.me()),
  }));
  page.route(/action=auth\.login/, async (route) => {
    counters.login += 1;
    const body = await responses.login(route);
    if (body?.__abort) {
      await route.abort('failed');
      return;
    }
    route.fulfill({ status: body?.__status ?? 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  page.route(/action=auth\.password/, async (route) => {
    counters.password += 1;
    last.password = {
      body: route.request().postDataJSON(),
      csrf: await route.request().headerValue('X-CSRF-Token'),
    };
    const body = await responses.password(route);
    route.fulfill({ status: body?.__status ?? 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  // V1.2 M4b : l'accueil du chauffeur charge `tours.today` après connexion ;
  // moqué vide ici (le login moqué ne pose pas de cookie de session, une vraie
  // réponse 401 renverrait à Connexion). Le vrai endpoint est couvert par
  // AuthTest / PermissionsTest et par la partie réelle de v12-home.
  page.route(/action=tours\.today/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ today: new Date().toISOString().slice(0, 10), tours: [] })),
  }));
  page.route(/action=planning\.week/, (route) => {
    const jours = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'].map((label, i) => ({
      date: `2026-11-${30 + i > 30 ? `0${i}` : 30}`.replace(/^2026-11-0/, '2026-12-0'),
      label,
      affectations: [],
    }));
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(OK({ lundi: '2026-11-30', days: jours })),
    });
  });
  page.route(/action=tourtypes\.list/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ tourtypes: [] })),
  }));
  page.route(/action=tourtypes\.stats/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ stats: [] })),
  }));
  page.route(/action=users\.list/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ users: [] })),
  }));
  page.route(/action=settings\.company\.save/, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify(OK({ saved: true })),
  }));
  page.route(/action=(search_addresses|resolve_address|reverse_geocode)/, async (route) => {
    const body = route.request().postDataJSON() ?? {};
    const query = String(body.query ?? '');
    const payload = await responses.geocode(query);
    if (payload?.__abort) {
      await route.abort('failed');
      return;
    }
    route.fulfill({ status: payload?.__status ?? 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });
  page.route(/^https:\/\/(www\.)?(waze\.com|google\.com\/maps|maps\.apple\.com)/, (route) => void route.fulfill({ status: 204, body: '' }));
  page.on('popup', (popup) => { void popup.close(); });

  return { responses, counters, last };
}

const loginOK = (utilisateur) => () => OK({
  utilisateur,
  entreprise: ENTREPRISE,
  csrf: 'csrf-token-mock-123',
});

/** Demande de login avec délai : laisse lire l'état « Connexion… ». */
const loginLent = (utilisateur, delayMs = 500) => async () => {
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  return loginOK(utilisateur)();
};

async function boot(page, expectedSelector) {
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#app-loader')?.classList.contains('is-exiting'), null, { timeout: 45000 });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loader = document.querySelector('#app-loader');
    return !loader || loader.hidden || loader.classList.contains('is-exiting');
  }, null, { timeout: 45000 });
  await page.waitForSelector(expectedSelector, { timeout: 15000 });
  await page.waitForTimeout(400);
}

async function remplir(page, selector, value) {
  await page.locator(selector).fill('');
  await page.locator(selector).pressSequentially(value, { delay: 20 });
}

async function main() {
  const wk = await webkit.launch();

  async function runScenario(name, viewport, fn) {
    const ctx = await wk.newContext({ viewport, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    installerTuilesLocales(page);
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      // Filtres identiques à v11-journey : avertissement WebKit sans effet
      // (méta viewport iPhone). Cette suite moque en plus des réponses 401 et
      // des échecs réseau : WebKit trace chaque réponse refusée comme erreur
      // de ressource (« Failed to load resource ») — c'est le comportement
      // attendu du scénario, pas une erreur JS de l'application.
      if (m.type() === 'error' && !/Viewport argument/.test(m.text()) && !/^Failed to load resource/.test(m.text())) {
        errors.push(m.text().slice(0, 120));
      }
    });
    const harness = installAuthRoutes(page);
    try {
      await fn(page, harness);
      check(`${name} : aucune erreur console`, errors.length === 0, errors.slice(0, 3).join(' | '));
    } catch (error) {
      check(`${name} : scénario complet`, false, String(error).slice(0, 160));
    }
    await ctx.close();
    return page;
  }

  // 1. Connexion réussie (390 × 844, référence).
  await runScenario('connexion-réussie', { width: 390, height: 844 }, async (page, { responses }) => {
    responses.me = () => unauthorized();
    responses.login = loginLent(CHAUFFEUR);
    await boot(page, '#login-screen:not([hidden])');
    check('connexion : titre « Prime Logistics »', (await page.locator('#login-screen .login-title').textContent()) === 'Prime Logistics');
    check('connexion : sous-titre exact', (await page.locator('#login-screen .login-sub').textContent()) === 'Connectez-vous à votre espace');
    check('connexion : icône présente', await page.locator('#login-screen .login-icon').isVisible()
      && (await page.locator('#login-screen .login-icon').getAttribute('aria-label')) === 'Icône Prime Logistics');
    check('connexion : lien mot de passe oublié exact', (await page.locator('#login-screen .login-forgot-link').textContent()) === 'Mot de passe oublié ?');
    check('connexion : carte rôles présente', await page.locator('#login-screen .login-roles').isVisible()
      && (await page.locator('#login-screen .login-roles').textContent()).includes('Un seul compte, trois rôles'));
    check('connexion : pied de page exact', (await page.locator('#login-screen .login-credit').textContent()) === 'Développé par Prime Vision Solutions · 2026');
    check('connexion : pas de bandeau avant envoi', !(await page.locator('#login-screen .auth-alert').isVisible()));

    const bouton = page.locator('#login-screen .auth-submit');
    await tap(page, bouton, 'connexion : envoi champs vides');
    check('connexion : bandeau requis champs vides',
      (await page.locator('#login-screen .auth-alert').textContent()).includes('Renseignez votre e-mail et votre mot de passe.'));

    await remplir(page, '#login-email', 'chauffeur@prime.test');
    await tap(page, bouton, 'connexion : envoi mot de passe vide');
    check('connexion : bandeau requis mot de passe vide',
      (await page.locator('#login-screen .auth-alert').textContent()).includes('Renseignez votre e-mail et votre mot de passe.'));

    await remplir(page, '#login-password', 'Temp1234!');
    check('connexion : bouton activé champs remplis', !(await bouton.isDisabled()));
    await tap(page, bouton, 'connexion : Se connecter');
    check('connexion : libellé « Connexion… » pendant l’envoi', (await bouton.textContent()) === 'Connexion…' && (await bouton.isDisabled()));
    await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
    check('connexion réussie : application affichée (accueil)', true);
  });

  // 2. Mauvais mot de passe, limitation, pas de réseau (390 × 844).
  await runScenario('connexion-erreur', { width: 390, height: 844 }, async (page, { responses }) => {

    responses.me = () => unauthorized();
    await boot(page, '#login-screen:not([hidden])');
    await remplir(page, '#login-email', 'chauffeur@prime.test');
    await remplir(page, '#login-password', 'MauvaisMotDePasse');
    await tap(page, page.locator('#login-screen .auth-submit'), 'erreur : Se connecter');
    const alerte = page.locator('#login-screen .auth-alert');
    await page.waitForFunction(() => {
      const a = document.querySelector('#login-screen .auth-alert');
      return a && a.hidden === false && a.textContent.includes('incorrect');
    }, null, { timeout: 10000 });
    check('erreur : bandeau « E-mail ou mot de passe incorrect. »',
      (await alerte.textContent()).trim().includes('E-mail ou mot de passe incorrect.'));
    check('erreur : bandeau role=alert', (await alerte.getAttribute('role')) === 'alert');

    // Limitation : message exact du serveur (code LOGIN_REFUSED).
    responses.login = () => ERR('LOGIN_REFUSED', 'Trop de tentatives. Réessayez dans 15 minutes.', 401);
    await remplir(page, '#login-password', 'AutreMotDePasse1');
    await tap(page, page.locator('#login-screen .auth-submit'), 'erreur : nouvelle tentative');
    await page.waitForFunction(() => document.querySelector('#login-screen .auth-alert')?.textContent.includes('Trop de tentatives'), null, { timeout: 10000 });
    check('erreur : bandeau « Trop de tentatives. Réessayez dans 15 minutes. »',
      (await alerte.textContent()).trim().includes('Trop de tentatives. Réessayez dans 15 minutes.'));

    // Pas de réseau : fetch en échec → message exact de la spec.
    responses.login = ABORT;
    await remplir(page, '#login-password', 'EncoreUnMotDePasse');
    await tap(page, page.locator('#login-screen .auth-submit'), 'erreur : hors ligne');
    await page.waitForFunction(() => document.querySelector('#login-screen .auth-alert')?.textContent.includes('Pas de réseau'), null, { timeout: 10000 });
    check('erreur : bandeau « Pas de réseau. La connexion demande Internet. »',
      (await alerte.textContent()).trim().includes('Pas de réseau. La connexion demande Internet.'));
  });

  // 3. Changement obligatoire (390 × 844).
  await runScenario('changement-obligatoire', { width: 390, height: 844 }, async (page, { responses, last, counters }) => {
    responses.me = () => unauthorized();
    responses.login = loginOK(CHAUFFEUR_TEMP);
    responses.password = () => OK({ changed: true });
    await boot(page, '#login-screen:not([hidden])');
    await remplir(page, '#login-email', 'chauffeur@prime.test');
    await remplir(page, '#login-password', 'Temp1234!');
    await tap(page, page.locator('#login-screen .auth-submit'), 'changement : Se connecter');
    await page.waitForSelector('#password-screen:not([hidden])', { timeout: 15000 });
    check('changement : titre « Nouveau mot de passe »', (await page.locator('#password-screen .auth-title').textContent()) === 'Nouveau mot de passe');
    check('changement : bouton désactivé champs vides', await page.locator('#password-screen .auth-submit').isDisabled());
    check('changement : sous-titre exact', (await page.locator('#password-screen .auth-subtitle').textContent()) === 'Au moins 10 caractères.');

    // Lien « Afficher » sur le nouveau mot de passe.
    const toggle = page.locator('#password-screen .auth-field__toggle').first();
    await tap(page, toggle, 'changement : lien Afficher (nouveau)');
    check('changement : champ nouveau affiché', (await page.locator('#password-new').getAttribute('type')) === 'text');
    check('changement : libellé « Masquer »', (await toggle.textContent()) === 'Masquer');
    await tap(page, toggle, 'changement : lien Masquer (nouveau)');
    check('changement : champ nouveau masqué', (await page.locator('#password-new').getAttribute('type')) === 'password');

    // Trop court : vérifié côté client (aucun appel réseau).
    await remplir(page, '#password-new', 'court');
    await remplir(page, '#password-confirm', 'court');
    await tap(page, page.locator('#password-screen .auth-submit'), 'changement : Enregistrer (court)');
    await page.waitForFunction(() => document.querySelector('#password-screen .auth-alert')?.hidden === false, null, { timeout: 10000 });
    check('changement : bandeau « Au moins 10 caractères. »',
      (await page.locator('#password-screen .auth-alert').textContent()).trim().includes('Au moins 10 caractères.'));
    check('changement : aucun appel réseau pour trop court', counters.password === 0);

    // Deux différents : vérifié côté client.
    await remplir(page, '#password-new', 'MotDePasse2026!');
    await remplir(page, '#password-confirm', 'MotDePasse2027!');
    await tap(page, page.locator('#password-screen .auth-submit'), 'changement : Enregistrer (différents)');
    await page.waitForFunction(() => document.querySelector('#password-screen .auth-alert')?.textContent.includes('différents'), null, { timeout: 10000 });
    check('changement : bandeau « Les deux mots de passe sont différents. »',
      (await page.locator('#password-screen .auth-alert').textContent()).trim().includes('Les deux mots de passe sont différents.'));
    check('changement : aucun appel réseau pour mots différents', counters.password === 0);

    // Réussite : current = mot de passe temporaire gardé en mémoire + jeton CSRF.
    await remplir(page, '#password-confirm', 'MotDePasse2026!');
    await tap(page, page.locator('#password-screen .auth-submit'), 'changement : Enregistrer (réussite)');
    await page.waitForSelector('#home-screen:not([hidden])', { timeout: 15000 });
    check('changement : application affichée après enregistrement', true);
    check('changement : current = mot de passe temporaire', last.password?.body?.current === 'Temp1234!', JSON.stringify(last.password?.body ?? {}));
    check('changement : en-tête X-CSRF-Token du jeton auth.me', last.password?.csrf === 'csrf-token-mock-123', last.password?.csrf ?? 'absent');
  });

  // 4. 401 en cours d'utilisation : retour Connexion sans perte de l'état local.
  // Un arrêt est réellement saisi (dépôt via Réglages puis adresse) avant la 401.
  // M4d : le dépôt de l'entreprise est en lecture seule pour le chauffeur —
  // le scénario utilise un dispatcher (dépôt éditable, même parcours V1.1).
  const DISPATCHER_EXPIRATION = { ...CHAUFFEUR, nom: 'Dora Dispatcher', role: 'dispatcher' };
  await runScenario('expiration-401', { width: 390, height: 844 }, async (page, { responses }) => {
    responses.me = loginOK(DISPATCHER_EXPIRATION);
    responses.login = loginOK(DISPATCHER_EXPIRATION);
    await boot(page, '#planning-screen:not([hidden])');

    // Dépôt via Réglages du Dock bureau.
    const dockReglages = page.locator('#lg-dock button[aria-label="Réglages"]');
    await dockReglages.scrollIntoViewIfNeeded();
    await tap(page, dockReglages, 'expiration : ouvrir Réglages');
    await page.waitForSelector('#settings-screen:not([hidden])');
    await tap(page, page.locator('#settings-screen button', { hasText: 'Dépôt' }).first(), 'expiration : Dépôt');
    await tap(page, page.locator('button', { hasText: 'Modifier l’adresse du dépôt' }).first(), 'expiration : Modifier l’adresse du dépôt');
    await page.waitForSelector('#add-screen:not([hidden]) #address-input', { timeout: 15000 });
    await remplir(page, '#address-input', 'Depot Lyon');
    await page.waitForFunction(() => document.querySelectorAll('#address-suggestions li').length > 0, null, { timeout: 15000 });
    await page.locator('#address-suggestions li').first().click();
    await page.waitForTimeout(500);
    await tap(page, page.locator('#add-screen .add-confirm'), 'expiration : Utiliser comme dépôt');
    await page.waitForSelector('#settings-screen:not([hidden])', { timeout: 15000 });

    // Un arrêt réellement saisi via l'écran Ajout.
    await page.evaluate(() => import('/assets/js/state.js').then(({ setState }) => setState({ screen: 'add', addMode: 'addresses', addTab: 'single' })));
    await page.waitForSelector('#add-screen:not([hidden]) #address-input', { timeout: 15000 });
    await remplir(page, '#address-input', 'Bellecour Lyon');
    await page.waitForFunction(() => document.querySelectorAll('#address-suggestions li').length > 0, null, { timeout: 15000 });
    await page.locator('#address-suggestions li').first().click();
    await page.waitForTimeout(400);
    await tap(page, page.locator('#add-screen .add-confirm'), 'expiration : Ajouter cette adresse');
    await page.waitForTimeout(500);
    const arretsInitial = await page.evaluate(async () => (await import('/assets/js/state.js')).getState().stops.length);
    check('expiration : un arrêt saisi en mémoire', arretsInitial === 1, String(arretsInitial));

    // Déclencher une action métier qui répond 401 : la recherche (debounce)
    // bascule d'elle-même sur Connexion ; la saisie peut être interrompue.
    responses.geocode = () => ERR('UNAUTHENTICATED', 'Connectez-vous pour continuer.', 401);
    // L'ajout a refermé l'écran Ajout : le rouvrir avant de retaper (sinon le
    // champ n'est plus actionnable et la saisie serait avalée sans effet).
    await page.evaluate(() => import('/assets/js/state.js').then(({ setState }) => setState({ screen: 'add', addMode: 'addresses', addTab: 'single' })));
    await page.waitForSelector('#add-screen:not([hidden]) #address-input', { timeout: 15000 });
    await remplir(page, '#address-input', 'Garibaldi Lyon');
    await page.waitForSelector('#login-screen:not([hidden])', { timeout: 15000 });
    check('expiration : retour à « Connexion » après 401', true);
    const arretsPendant = await page.evaluate(async () => (await import('/assets/js/state.js')).getState().stops.length);
    check('expiration : arrêts toujours en mémoire pendant la connexion', arretsPendant === arretsInitial, String(arretsPendant));

    // Reconnexion : l'app reprend exactement où elle était (écran Ajout, arrêt intact).
    await remplir(page, '#login-email', 'chauffeur@prime.test');
    await remplir(page, '#login-password', 'Temp1234!');
    await tap(page, page.locator('#login-screen .auth-submit'), 'expiration : Se connecter');
    await page.waitForSelector('#add-screen:not([hidden])', { timeout: 15000 });
    const apres = await page.evaluate(async () => {
      const state = (await import('/assets/js/state.js')).getState();
      return { screen: state.screen, stops: state.stops.length };
    });
    check('expiration : écran restauré (Ajout)', apres.screen === 'add', apres.screen);
    check('expiration : arrêt intact après reconnexion', apres.stops === arretsInitial, String(apres.stops));

    // Le tout survit à un rechargement (localStorage intact, session reconnue).
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const loader = document.querySelector('#app-loader');
      return !loader || loader.hidden || loader.classList.contains('is-exiting');
    }, null, { timeout: 45000 });
    await page.waitForSelector('#planning-screen:not([hidden])', { timeout: 15000 });
    const apresReload = await page.evaluate(async () => (await import('/assets/js/state.js')).getState().stops.length);
    check('expiration : arrêt persisté après rechargement', apresReload === arretsInitial, String(apresReload));
  });

  // Captures 390 × 844 et 360 × 780 : connexion vide, connexion avec erreur,
  // choisir son mot de passe (docs/preuves/v1.2/, spec M4a).
  const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'preuves', 'v1.2');
  // Capsule d'installation masquée uniquement pour la capture (décision Hamdi,
  // recette M4c : v12-auth applique le même addStyleTag que v12-home).
  const capture = async (page, path) => {
    await page.addStyleTag({ content: '#island-root { visibility: hidden !important; }' });
    await page.waitForTimeout(120);
    await page.screenshot({ path });
  };
  for (const [w, h] of [[390, 844], [360, 780]]) {
    await runScenario(`captures-${w}x${h}`, { width: w, height: h }, async (page, { responses }) => {
      responses.me = () => unauthorized();
      responses.login = () => ERR('LOGIN_REFUSED', 'E-mail ou mot de passe incorrect.', 401);
      await boot(page, '#login-screen:not([hidden])');
      await page.waitForTimeout(400);
      await capture(page, join(OUT, `connexion-vide-${w}x${h}.png`));
      await remplir(page, '#login-email', 'chauffeur@prime.test');
      await remplir(page, '#login-password', 'MauvaisMotDePasse');
      await tap(page, page.locator('#login-screen .auth-submit'), `captures ${w} : Se connecter`);
      await page.waitForFunction(() => document.querySelector('#login-screen .auth-alert')?.hidden === false, null, { timeout: 10000 });
      await page.waitForTimeout(300);
      await capture(page, join(OUT, `connexion-erreur-${w}x${h}.png`));
    });
    await runScenario(`captures-mdp-${w}x${h}`, { width: w, height: h }, async (page, { responses }) => {
      responses.me = () => unauthorized();
      responses.login = loginOK(CHAUFFEUR_TEMP);
      await boot(page, '#login-screen:not([hidden])');
      await remplir(page, '#login-email', 'chauffeur@prime.test');
      await remplir(page, '#login-password', 'Temp1234!');
      await tap(page, page.locator('#login-screen .auth-submit'), `captures mdp ${w} : Se connecter`);
      await page.waitForSelector('#password-screen:not([hidden])', { timeout: 15000 });
      await page.waitForTimeout(400);
      await capture(page, join(OUT, `choisir-mdp-${w}x${h}.png`));
      check(`captures ${w} × ${h} : fichiers écrits`, true);
    });
  }

  await wk.close();
  console.log(failures === 0 ? `V12-AUTH OK ${checks.length} contrôles` : `V12-AUTH : ${failures} échec(s) sur ${checks.length}`);
  process.exit(failures === 0 ? 0 : 1);
}

await main().catch((e) => { console.error('CRASH', e); process.exit(1); });
