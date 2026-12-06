// V1.3 Lot B — Vérification des animations façon macOS (Web Animations API).
// Vérifie sans reduced-motion que chaque animation (B1 -> B9) se lance et se
// termine proprement (document.getAnimations()), qu'aucune interruption ne laisse
// d'animation ou de .lg-anim-exit bloqué, que will-change est nettoyé, que B10
// (reduced-motion) se limite à un fondu de 120 ms, et que l'état final des
// fenêtres avec animation est identique à celui sans animation.

import { chromium } from 'playwright';
import {
  openAppPage,
  startMaquetteEnv,
  waitBoot,
} from './support/maquette-env.mjs';
import { installerTuilesLocales } from './support/tiles.mjs';

const PROPS_AUTORISEES = new Set(['transform', 'opacity', 'filter', 'clipPath', 'offset']);

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK  ' : 'ECHEC'} ${label}${detail !== '' ? ` — ${detail}` : ''}`);
}

async function ouvrirContexte(browser, { viewport = { width: 390, height: 844 }, reducedMotion = 'no-preference', hasTouch = true } = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    reducedMotion,
    hasTouch,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  installerTuilesLocales(page);
  return { context, page };
}

async function installerSondeAnimations(page) {
  await page.evaluate(() => {
    if (window.__lgAnimProbeInstalled) return;
    window.__lgAnimProbeInstalled = true;
    window.__lgAnimLog = [];
    const origAnimate = Element.prototype.animate;
    Element.prototype.animate = function patchedAnimate(keyframes, options) {
      const anim = origAnimate.call(this, keyframes, options);
      const frames = Array.isArray(keyframes) ? keyframes : [];
      const props = new Set();
      for (const frame of frames) {
        if (!frame || typeof frame !== 'object') continue;
        for (const k of Object.keys(frame)) props.add(k);
      }
      const duration = typeof options === 'number' ? options : Number(options?.duration ?? 0);
      const delay = typeof options === 'object' && options ? Number(options.delay ?? 0) : 0;
      window.__lgAnimLog.push({
        tag: this.tagName,
        id: this.id || '',
        cls: typeof this.className === 'string' ? this.className : '',
        props: Array.from(props),
        duration,
        delay,
      });
      return anim;
    };
  });
}

async function lireEtViderJournal(page) {
  return page.evaluate(() => {
    const out = window.__lgAnimLog || [];
    window.__lgAnimLog = [];
    return out;
  });
}

async function attendreFinAnimations(page) {
  await page.evaluate(async () => {
    const waitAll = async () => {
      const list = document.getAnimations().filter((a) => a.playState === 'running' || a.playState === 'pending');
      if (list.length === 0) return;
      await Promise.all(list.map((a) => a.finished.catch(() => {})));
    };
    await waitAll();
    await new Promise((r) => setTimeout(r, 80));
    await waitAll();
  });
}

async function etatPropre(page) {
  return page.evaluate(() => {
    const dansPerimetre = (el) => Boolean(el && (el.closest('#bureau-root') || el.closest('#login-screen')));
    const restantes = document.getAnimations()
      .filter((a) => dansPerimetre(a.effect?.target))
      .map((a) => ({
        state: a.playState,
        target: a.effect?.target?.className || a.effect?.target?.id || '',
      }));
    const exits = document.querySelectorAll('.lg-anim-exit').length;
    const willChanges = Array.from(document.querySelectorAll('#bureau-root [style*="will-change"], #login-screen [style*="will-change"]'))
      .filter((el) => el.style.willChange && el.style.willChange !== '')
      .map((el) => `${el.className}:${el.style.willChange}`);
    return { restantes, exits, willChanges };
  });
}

async function capturerEtatFenetre(page, screenSelector) {
  return page.evaluate((sel) => {
    const win = document.querySelector(`${sel}:not([hidden])`);
    const dock = document.getElementById('lg-dock');
    const lire = (node) => {
      if (!node) return null;
      const r = node.getBoundingClientRect();
      const cs = getComputedStyle(node);
      return {
        left: Math.round(r.left * 10) / 10,
        top: Math.round(r.top * 10) / 10,
        width: Math.round(r.width * 10) / 10,
        height: Math.round(r.height * 10) / 10,
        opacity: cs.opacity,
        transform: cs.transform,
        clipPath: cs.clipPath,
        willChange: node.style.willChange || '',
      };
    };
    return { win: lire(win), dock: lire(dock) };
  }, screenSelector);
}

async function connecterHamdi(page, baseUrl, { installerSonde = false } = {}) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await waitBoot(page);
  if (installerSonde) await installerSondeAnimations(page);

  await page.locator('#login-email').fill('hamdi@prime-logistics.fr');
  await page.locator('#login-password').fill('Demo2026!');
  await page.locator('#login-screen .auth-submit').click();

  await page.waitForFunction(() => {
    const login = document.getElementById('login-screen');
    const loginCache = !login || login.hidden || getComputedStyle(login).display === 'none';
    const planningVisible = Boolean(document.querySelector('#planning-screen:not([hidden])'));
    return loginCache && planningVisible;
  }, { timeout: 15000 });
}

async function main() {
  const env = await startMaquetteEnv();
  let browser;

  try {
    browser = await chromium.launch();

    // 1. Contexte normal (sans reduced-motion) — mobile 390x844
    const { context, page } = await ouvrirContexte(browser, { reducedMotion: 'no-preference', hasTouch: true });
    const etatsNormaux = {};

    try {
      await page.goto(env.baseUrl, { waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      await installerSondeAnimations(page);

      // B4 : Mot de passe oublié (ouverture + fermeture)
      await lireEtViderJournal(page);
      await page.locator('.login-forgot-link').click();
      await attendreFinAnimations(page);
      let log = await lireEtViderJournal(page);
      check('B4 Mot de passe oublié (ouverture) lancé', log.some((e) => e.cls.includes('login-forgot-sheet') && e.duration === 260));
      let propre = await etatPropre(page);
      check('B4 Mot de passe oublié (ouverture) terminé', propre.restantes.length === 0 && propre.willChanges.length === 0,
        propre.restantes.length === 0 && propre.willChanges.length === 0 ? '' : JSON.stringify(propre));

      await page.locator('.login-forgot-sheet__ok').click();
      await attendreFinAnimations(page);
      log = await lireEtViderJournal(page);
      const fermeHidden = await page.locator('.login-forgot-backdrop').evaluate((el) => el.hidden);
      check('B4 Mot de passe oublié (fermeture) lancé et masqué', log.some((e) => e.cls.includes('login-forgot-sheet') && e.duration === 180) && fermeHidden);

      // B7 : Connexion -> bureau
      await page.locator('#login-email').fill('hamdi@prime-logistics.fr');
      await page.locator('#login-password').fill('Demo2026!');
      await page.locator('#login-screen .auth-submit').click();
      await page.waitForFunction(() => Boolean(document.querySelector('#planning-screen:not([hidden])')), { timeout: 15000 });
      await attendreFinAnimations(page);
      await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
      await attendreFinAnimations(page);

      log = await lireEtViderJournal(page);
      check('B7 sortie Connexion + montée Dock + Échelle Planning',
        log.some((e) => e.duration === 200 && e.props.includes('transform'))
        && log.some((e) => e.id === 'lg-dock' && e.duration === 420)
        && log.some((e) => e.id === 'planning-screen' && e.duration === 380));
      propre = await etatPropre(page);
      check('B7 terminé sans animation bloquée', propre.restantes.length === 0 && propre.exits === 0 && propre.willChanges.length === 0);
      etatsNormaux.planning = await capturerEtatFenetre(page, '#planning-screen');

      // B1 + B2 + B3 + B5 : Appui Dock -> Navigation Planning -> En direct (Génie + Échelle + Notification)
      await lireEtViderJournal(page);
      const icBox = await page.locator('#lg-dock [data-cle="endirect"] .ic').boundingBox();
      await page.mouse.move(icBox.x + icBox.width / 2, icBox.y + icBox.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(40);
      await page.mouse.up();
      await page.waitForFunction(() => Boolean(document.querySelector('#endirect-screen:not([hidden])')), { timeout: 10000 });
      await page.locator('#endirect-screen .lg-live-card').first().waitFor({ state: 'visible', timeout: 5000 });
      await attendreFinAnimations(page);
      log = await lireEtViderJournal(page);
      check('B1 appui et relâché sur icône du Dock',
        log.some((e) => e.cls.includes('ic--endirect') && e.duration === 90)
        && log.some((e) => e.cls.includes('ic--endirect') && e.duration === 240));
      check('B3 Génie sur Planning + B2 Échelle sur En direct',
        log.some((e) => e.id === 'planning-screen' && e.duration === 320)
        && log.some((e) => e.id === 'endirect-screen' && e.duration === 380 && e.delay === 120));
      check('B2 rebond de lancement sur icône du Dock',
        log.some((e) => e.cls.includes('ic--endirect') && e.duration === 700));
      check('B5 entrée de la notification En direct',
        log.some((e) => e.cls.includes('sd-notif') && e.duration === 420));
      propre = await etatPropre(page);
      const planningCache = await page.locator('#planning-screen').evaluate((el) => el.hidden);
      check('B2/B3 En direct terminé proprement (Planning caché)', propre.restantes.length === 0 && propre.exits === 0 && planningCache,
        propre.restantes.length === 0 && propre.exits === 0 && planningCache ? '' : JSON.stringify(propre));
      etatsNormaux.endirect = await capturerEtatFenetre(page, '#endirect-screen');

      // B5 : Glisser vers le haut pour fermer la notification
      const notifBox = await page.locator('#bureau-root .sd-notif').boundingBox();
      if (notifBox) {
        await lireEtViderJournal(page);
        const cx = notifBox.x + notifBox.width / 2;
        const cy = notifBox.y + notifBox.height / 2;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.mouse.move(cx, cy - 50, { steps: 5 });
        await page.mouse.up();
        await attendreFinAnimations(page);
        log = await lireEtViderJournal(page);
        const notifHidden = await page.locator('#bureau-root .sd-notif').evaluate((el) => el.hidden);
        check('B5 glisser notification vers le haut la ferme',
          notifHidden && log.some((e) => e.cls.includes('sd-notif') && e.duration === 220));
      } else {
        check('B5 notification présente pour test de glissement', false, '.sd-notif absente');
      }

      // Interruption en cours de navigation (clics rapides Équipe -> Réglages -> Équipe)
      await lireEtViderJournal(page);
      await page.locator('#lg-dock [data-cle="equipe"]').click();
      await page.waitForTimeout(80);
      await page.locator('#lg-dock [data-cle="reglages"]').click();
      await page.waitForTimeout(80);
      await page.locator('#lg-dock [data-cle="equipe"]').click();
      await page.locator('#equipe-screen button.row').first().waitFor({ state: 'visible', timeout: 5000 });
      await attendreFinAnimations(page);
      propre = await etatPropre(page);
      const reglagesHidden = await page.locator('#settings-screen').evaluate((el) => el.hidden);
      const equipeVisible = await page.locator('#equipe-screen').evaluate((el) => !el.hidden);
      check('Interruption rapide entre écrans termine proprement sans blocage',
        propre.restantes.length === 0 && propre.exits === 0 && propre.willChanges.length === 0 && reglagesHidden && equipeVisible);
      etatsNormaux.equipe = await capturerEtatFenetre(page, '#equipe-screen');

      // B6 : Navigation dans une fenêtre (Équipe -> Fiche -> Retour)
      await lireEtViderJournal(page);
      await page.locator('#equipe-screen button.row').first().click();
      await page.locator('[data-ecran="utilisateur"] .u-entete').waitFor({ state: 'visible', timeout: 5000 });
      await attendreFinAnimations(page);
      log = await lireEtViderJournal(page);
      check('B6 Équipe -> Fiche (glissement 240 ms)',
        log.some((e) => e.cls.includes('win-body') && e.duration === 240 && e.props.includes('transform')));

      await page.locator('[data-ecran="utilisateur"] .u-retour').click();
      await page.locator('#equipe-screen button.row').first().waitFor({ state: 'visible', timeout: 5000 });
      await attendreFinAnimations(page);
      log = await lireEtViderJournal(page);
      check('B6 Fiche -> Retour Équipe (glissement 240 ms)',
        log.some((e) => e.cls.includes('win-body') && e.duration === 240 && e.props.includes('transform')));

      // B6 : Tournées -> Détail -> Retour + Points -> Fiche -> Retour
      await page.locator('#lg-dock [data-cle="tournees"]').click();
      await page.locator('#tourtypes-screen [data-tourtype-id]').first().waitFor({ state: 'visible', timeout: 5000 });
      await attendreFinAnimations(page);
      await lireEtViderJournal(page);
      await page.locator('#tourtypes-screen [data-tourtype-id]').first().click();
      await page.locator('[data-ecran="tourneetype"] .win-body').waitFor({ state: 'visible', timeout: 5000 });
      await attendreFinAnimations(page);
      log = await lireEtViderJournal(page);
      check('B6 Tournées -> Détail (glissement 240 ms)',
        log.some((e) => e.cls.includes('win-body') && e.duration === 240));

      await page.locator('#lg-dock [data-cle="points"]').click();
      await page.locator('#points-screen button.row').first().waitFor({ state: 'visible', timeout: 5000 });
      await attendreFinAnimations(page);
      await lireEtViderJournal(page);
      await page.locator('#points-screen button.row').first().click();
      await attendreFinAnimations(page);
      log = await lireEtViderJournal(page);
      check('B6 Points -> Fiche point (glissement 240 ms)',
        log.some((e) => e.cls.includes('win-body') && e.duration === 240));

      // B4 + B9 : Feuille Affecter (ouverture + :active sur .pill + fermeture)
      await page.locator('#lg-dock [data-cle="planning"]').click();
      await page.locator('#planning-screen .row').first().waitFor({ state: 'visible', timeout: 5000 });
      await attendreFinAnimations(page);
      await lireEtViderJournal(page);
      await page.locator('#planning-screen .row').first().click();
      await page.locator('[data-ecran="affecter"] [role="radiogroup"]').first().waitFor({ state: 'visible', timeout: 5000 });
      await attendreFinAnimations(page);
      log = await lireEtViderJournal(page);
      check('B4 Feuille Affecter (ouverture 260 ms + voile 200 ms)',
        log.some((e) => e.cls.includes('affecter-dialog') && e.duration === 260)
        && log.some((e) => e.cls.includes('affecter-voile') && e.duration === 200));

      // B9 + B4 : .pill:active puis relâché pour fermer la feuille Affecter
      await lireEtViderJournal(page);
      const cancelBtn = page.locator('[data-ecran="affecter"] .affecter-cancel');
      const cancelBox = await cancelBtn.boundingBox();
      await page.mouse.move(cancelBox.x + cancelBox.width / 2, cancelBox.y + cancelBox.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(110);
      const pillTransform = await cancelBtn.evaluate((el) => getComputedStyle(el).transform);
      check('B9 .pill:active applique scale(.97)', /matrix\(0\.97/.test(pillTransform), pillTransform);
      await page.mouse.up();
      await page.waitForFunction(() => document.getElementById('affectation-screen')?.hidden === true, { timeout: 5000 });
      await attendreFinAnimations(page);
      log = await lireEtViderJournal(page);
      check('B4 Feuille Affecter (fermeture 180 ms)',
        log.some((e) => e.cls.includes('affecter-dialog') && e.duration === 180));

      // Réglages état final
      await page.locator('#lg-dock [data-cle="reglages"]').click();
      await page.waitForFunction(() => Boolean(document.querySelector('#settings-screen:not([hidden])')), { timeout: 5000 });
      await attendreFinAnimations(page);
      etatsNormaux.reglages = await capturerEtatFenetre(page, '#settings-screen');

      // Vérifier qu'aucune propriété non autorisée n'a été animée
      const toutesLogs = await lireEtViderJournal(page);
      const interdit = toutesLogs.find((e) => e.props.some((p) => !PROPS_AUTORISEES.has(p)));
      check('Propriétés animées limitées à transform/opacity/filter/clipPath', !interdit, interdit ? JSON.stringify(interdit) : '');
    } finally {
      await context.close();
    }

    // 2. B8 Grossissement du Dock au survol (ordinateur uniquement : 1440x900, hasTouch: false)
    const { context: dCtx, page: dPage } = await ouvrirContexte(browser, {
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'no-preference',
      hasTouch: false,
    });
    try {
      await connecterHamdi(dPage, env.baseUrl);
      await attendreFinAnimations(dPage);
      const icEnDirect = dPage.locator('#lg-dock [data-cle="endirect"] .ic');
      const box = await icEnDirect.boundingBox();
      await dPage.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await dPage.waitForTimeout(160);
      const transforms = await dPage.evaluate(() => {
        const lire = (cle) => {
          const node = document.querySelector(`#lg-dock [data-cle="${cle}"] .ic`);
          return node ? getComputedStyle(node).transform : '';
        };
        return {
          planning: lire('planning'),
          endirect: lire('endirect'),
          tournees: lire('tournees'),
        };
      });
      check('B8 grossissement icône survolée (1.35) et voisines (1.15) sur ordinateur',
        /matrix\(1\.35/.test(transforms.endirect)
        && /matrix\(1\.15/.test(transforms.planning)
        && /matrix\(1\.15/.test(transforms.tournees),
        JSON.stringify(transforms));
    } finally {
      await dCtx.close();
    }

    // 3. B10 reduced-motion + comparaison exacte d'état final (avec vs sans animation)
    const { context: rCtx, page: rPage } = await openAppPage(browser, { width: 390, height: 844 });
    try {
      await connecterHamdi(rPage, env.baseUrl, { installerSonde: true });
      await attendreFinAnimations(rPage);
      let logReduced = await lireEtViderJournal(rPage);
      const nonFondu = logReduced.find((e) => e.duration !== 120 || e.props.some((p) => p !== 'opacity' && p !== 'offset'));
      check('B10 reduced-motion : uniquement fondu 120 ms à la connexion', !nonFondu, nonFondu ? JSON.stringify(nonFondu) : '');

      const verifierEtatIdentique = async (cleDock, screenSel, nom) => {
        if (cleDock !== 'planning') {
          await lireEtViderJournal(rPage);
          await rPage.locator(`#lg-dock [data-cle="${cleDock}"]`).click();
          await rPage.waitForFunction((s) => Boolean(document.querySelector(`${s}:not([hidden])`)), screenSel, { timeout: 5000 });
          await attendreFinAnimations(rPage);
          const logs = await lireEtViderJournal(rPage);
          const mauvais = logs.find((e) => e.duration !== 120 || e.props.some((p) => p !== 'opacity' && p !== 'offset'));
          check(`B10 reduced-motion (${nom}) : uniquement fondu 120 ms`, !mauvais, mauvais ? JSON.stringify(mauvais) : '');
        }
        const etatReduced = await capturerEtatFenetre(rPage, screenSel);
        const ref = etatsNormaux[nom];
        const okRect = ref && etatReduced.win && ref.win
          && Math.abs(ref.win.left - etatReduced.win.left) <= 1
          && Math.abs(ref.win.top - etatReduced.win.top) <= 1
          && Math.abs(ref.win.width - etatReduced.win.width) <= 1
          && Math.abs(ref.win.height - etatReduced.win.height) <= 1
          && ref.win.opacity === etatReduced.win.opacity
          && ref.win.transform === etatReduced.win.transform
          && ref.win.willChange === ''
          && etatReduced.win.willChange === '';
        check(`État final identique (${nom}) entre avec et sans animation`, Boolean(okRect),
          okRect ? '' : `anim=${JSON.stringify(ref?.win)} vs reduced=${JSON.stringify(etatReduced?.win)}`);
      };

      await verifierEtatIdentique('planning', '#planning-screen', 'planning');
      await verifierEtatIdentique('endirect', '#endirect-screen', 'endirect');
      await verifierEtatIdentique('equipe', '#equipe-screen', 'equipe');
      await verifierEtatIdentique('reglages', '#settings-screen', 'reglages');
    } finally {
      await rCtx.close();
    }
  } finally {
    if (browser) await browser.close();
    env.stop();
  }

  console.log(`\nBilan v13-animations : ${failures === 0 ? 'OK' : `${failures} échec(s)`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
