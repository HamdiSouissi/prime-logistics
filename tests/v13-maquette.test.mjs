// V1.3 Lot A0 — Comparateur automatisé maquette HTML vs écran live de l'application.
// Vérifie pour les 14 éléments communs (.win, .tb, titre de .tb, .gc, première .row,
// .cap, .pill.pk, .pill.pg, .dock, .di, .ic, .av, .dot, .day) : géométrie (±1 px)
// et styles calculés (font-size, font-weight, line-height, color, background,
// border-radius, padding, box-shadow, backdrop-filter).
//
// Usage :
//   node tests/v13-maquette.test.mjs [--webkit] [ecran…]

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';
import {
  MAQUETTES_DIR,
  SCREENS,
  loginAsHamdi,
  navigateToScreen,
  openAppPage,
  parseCliArgs,
  startMaquetteEnv,
  waitBoot,
} from './support/maquette-env.mjs';

const ELEMENT_KEYS = [
  '.win',
  '.tb',
  'titre de .tb',
  '.gc',
  'première .row',
  'dernière .row',
  '.cap',
  '.pill.pk',
  '.pill.pg',
  '.dock',
  '.di',
  '.ic',
  '.av',
  '.dot',
  '.day',
];

/** Extrait dans la page les métriques des éléments communs visibles. */
async function extractMetrics(page, { isMaquette, screenKey }) {
  return page.evaluate(({ isMaquette: maq, screenKey: screen, keys }) => {
    const isVisible = (node) => {
      if (!node || !(node instanceof Element)) return false;
      if (node.closest('[hidden]')) return false;
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    const firstVisible = (selector, scope = document) => {
      for (const node of scope.querySelectorAll(selector)) {
        if (isVisible(node)) return node;
      }
      return null;
    };

    const win = firstVisible('.win');
    const dialog = firstVisible('[role="dialog"]');
    const contentScopes = [];
    if (screen === 'affecter' && dialog) contentScopes.push(dialog);
    if (win) contentScopes.push(win);
    if (dialog && !contentScopes.includes(dialog)) contentScopes.push(dialog);

    const findInScopes = (selector) => {
      for (const scope of contentScopes) {
        const hit = firstVisible(selector, scope);
        if (hit) return hit;
      }
      return null;
    };

    const findTitleBar = () => {
      if (screen === 'connexion' || screen === 'affecter') return null;
      if (win) {
        const tb = firstVisible('.tb', win);
        if (tb) return tb;
        if (maq) {
          const firstChild = win.firstElementChild;
          if (firstChild && isVisible(firstChild)) return firstChild;
        }
      }
      return null;
    };

    const tb = findTitleBar();
    const dock = firstVisible('nav.dock, .dock');

    const findTitleInTb = () => {
      if (!tb) return null;
      const child = firstVisible('span, h1, h2', tb);
      if (child) return child;
      return (tb.textContent || '').trim() ? tb : null;
    };

    const normSpaces = (val) => String(val ?? '').replace(/\s+/g, ' ').trim();
    const winBody = win ? firstVisible('.win-body', win) : null;
    const clipRect = winBody ? winBody.getBoundingClientRect() : (win ? win.getBoundingClientRect() : null);
    const isRowInView = (node) => {
      if (!isVisible(node)) return false;
      if (!clipRect) return true;
      const r = node.getBoundingClientRect();
      return r.top < clipRect.bottom - 2 && r.bottom > clipRect.top;
    };
    const visibleRows = contentScopes.flatMap((s) => Array.from(s.querySelectorAll('.row')).filter(isRowInView));

    const selectorsMap = {
      '.win': () => win,
      '.tb': () => tb,
      'titre de .tb': () => findTitleInTb(),
      '.gc': () => findInScopes('.gc'),
      'première .row': () => visibleRows[0] ?? null,
      'dernière .row': () => (visibleRows.length > 0 ? visibleRows[visibleRows.length - 1] : null),
      '.cap': () => findInScopes('.cap'),
      '.pill.pk': () => findInScopes('.pill.pk'),
      '.pill.pg': () => findInScopes('.pill.pg'),
      '.dock': () => dock,
      '.di': () => (dock ? firstVisible('.di', dock) : firstVisible('.di')),
      '.ic': () => (dock ? firstVisible('.ic', dock) : firstVisible('.ic')),
      '.av': () => findInScopes('.av'),
      '.dot': () => findInScopes('.dot'),
      '.day': () => findInScopes('.day'),
    };

    const readNodeMetrics = (node) => {
      const r = node.getBoundingClientRect();
      const cs = getComputedStyle(node);
      const rowParent = node.closest('.row');
      const rowIndex = rowParent ? visibleRows.indexOf(rowParent) : -1;
      const inDock = Boolean(dock && node !== dock && dock.contains(node));
      const left = inDock ? r.left + dock.scrollLeft : r.left;

      const padding = `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`;
      const borderRadius = `${cs.borderTopLeftRadius} ${cs.borderTopRightRadius} ${cs.borderBottomRightRadius} ${cs.borderBottomLeftRadius}`;
      const background = cs.backgroundImage && cs.backgroundImage !== 'none'
        ? `${cs.backgroundColor} | ${normSpaces(cs.backgroundImage)}`
        : cs.backgroundColor;
      const backdropFilter = normSpaces(cs.backdropFilter || cs.webkitBackdropFilter || 'none') || 'none';

      return {
        rect: {
          left: Math.round(left * 10) / 10,
          top: Math.round(r.top * 10) / 10,
          width: Math.round(r.width * 10) / 10,
          height: Math.round(r.height * 10) / 10,
        },
        text: normSpaces(node.textContent),
        inRow: Boolean(rowParent),
        rowIndex,
        styles: {
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          lineHeight: cs.lineHeight,
          color: cs.color,
          background,
          borderRadius,
          padding,
          boxShadow: normSpaces(cs.boxShadow),
          backdropFilter,
        },
      };
    };

    const out = {};
    for (const key of keys) {
      const node = selectorsMap[key]();
      if (!node) {
        out[key] = null;
        continue;
      }
      out[key] = readNodeMetrics(node);
    }

    const capNodes = [];
    for (const scope of contentScopes) {
      for (const cap of scope.querySelectorAll('.cap')) {
        if (isVisible(cap) && !capNodes.includes(cap)) capNodes.push(cap);
      }
    }
    out.__allCaps = capNodes.map(readNodeMetrics);

    return out;
  }, { isMaquette, screenKey, keys: ELEMENT_KEYS });
}

function approxPx(a, b, tolerance = 1) {
  return Math.abs(a - b) <= tolerance;
}

function compareLineHeight(refVal, appVal) {
  if (refVal === appVal) return true;
  if (refVal.endsWith('px') && appVal.endsWith('px')) {
    return approxPx(parseFloat(refVal), parseFloat(appVal), 1);
  }
  return false;
}

/** Compare les métriques extraites de la maquette et de l'appli. */
function compareMetrics(refData, appData) {
  const diffs = [];

  for (const key of ELEMENT_KEYS) {
    const ref = refData[key];
    if (!ref) continue; // Élément absent de cette maquette : hors périmètre pour cet écran.

    const app = appData[key];
    if (!app) {
      diffs.push(`${key} : absent dans l'appli`);
      continue;
    }

    // Géométrie (tolérance 1 px).
    const skipWidth = key === 'titre de .tb' && ref.text !== app.text;
    const skipTop = (key === '.av' || key === '.pill.pk')
      && ref.inRow && app.inRow && ref.rowIndex !== app.rowIndex;
    const skipLastRowTop = key === 'dernière .row'
      && ref.rowIndex !== app.rowIndex && ref.rowIndex > 0 && app.rowIndex > 0;

    const props = ['left', 'top', 'width', 'height'];
    for (const prop of props) {
      if (prop === 'width' && skipWidth) continue;
      if (prop === 'top' && (skipTop || skipLastRowTop)) continue;
      if (!approxPx(ref.rect[prop], app.rect[prop], 1)) {
        diffs.push(`${key} rect.${prop} : attendu ${ref.rect[prop]}px (±1), reçu ${app.rect[prop]}px`);
      }
    }

    // Styles calculés.
    const exactStyleKeys = ['fontSize', 'fontWeight', 'color', 'background', 'borderRadius', 'padding', 'boxShadow', 'backdropFilter'];
    for (const styleKey of exactStyleKeys) {
      if (ref.styles[styleKey] !== app.styles[styleKey]) {
        diffs.push(`${key} ${styleKey} : attendu « ${ref.styles[styleKey]} », reçu « ${app.styles[styleKey]} »`);
      }
    }
    if (!compareLineHeight(ref.styles.lineHeight, app.styles.lineHeight)) {
      diffs.push(`${key} lineHeight : attendu « ${ref.styles.lineHeight} », reçu « ${app.styles.lineHeight} »`);
    }
  }

  // Vérifie chaque .cap visible (position ±1 px et styles).
  const refCaps = Array.isArray(refData.__allCaps) ? refData.__allCaps : [];
  const appCaps = Array.isArray(appData.__allCaps) ? appData.__allCaps : [];
  if (appCaps.length < refCaps.length) {
    diffs.push(`.cap[] : attendu ${refCaps.length} légende(s), reçu ${appCaps.length}`);
  }
  const capCount = Math.min(refCaps.length, appCaps.length);
  for (let i = 0; i < capCount; i += 1) {
    const rc = refCaps[i];
    const ac = appCaps[i];
    for (const prop of ['left', 'top', 'width', 'height']) {
      if (!approxPx(rc.rect[prop], ac.rect[prop], 1)) {
        diffs.push(`.cap[${i}] rect.${prop} : attendu ${rc.rect[prop]}px (±1), reçu ${ac.rect[prop]}px`);
      }
    }
    for (const styleKey of ['fontSize', 'fontWeight', 'color', 'padding']) {
      if (rc.styles[styleKey] !== ac.styles[styleKey]) {
        diffs.push(`.cap[${i}] ${styleKey} : attendu « ${rc.styles[styleKey]} », reçu « ${ac.styles[styleKey]} »`);
      }
    }
    if (!compareLineHeight(rc.styles.lineHeight, ac.styles.lineHeight)) {
      diffs.push(`.cap[${i}] lineHeight : attendu « ${rc.styles.lineHeight} », reçu « ${ac.styles.lineHeight} »`);
    }
  }

  return diffs;
}

async function main() {
  const { useWebkit, screens } = parseCliArgs(process.argv.slice(2), { onlyWithMaquette: true });
  const env = await startMaquetteEnv();
  const engine = useWebkit ? webkit : chromium;
  let browser;
  let totalDiffs = 0;

  try {
    browser = await engine.launch();

    // Charge un contexte authentifié une fois si au moins un écran bureau est demandé.
    let authContext = null;
    let authPage = null;
    const hasAuthScreen = screens.some((key) => SCREENS[key].auth);
    if (hasAuthScreen) {
      ({ context: authContext, page: authPage } = await openAppPage(browser, { width: 390, height: 844 }));
      await loginAsHamdi(authPage, env.baseUrl);
    }

    for (const key of screens) {
      const def = SCREENS[key];
      const refCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
      });
      const refPage = await refCtx.newPage();

      let appMetrics;
      let refMetrics;
      try {
        await refPage.goto(pathToFileURL(resolve(MAQUETTES_DIR, def.html)).href, { waitUntil: 'load' });
        await refPage.waitForTimeout(150);
        refMetrics = await extractMetrics(refPage, { isMaquette: true, screenKey: key });

        if (!def.auth) {
          const { context: guestCtx, page: guestPage } = await openAppPage(browser, { width: 390, height: 844 });
          try {
            await guestPage.goto(env.baseUrl, { waitUntil: 'domcontentloaded' });
            await waitBoot(guestPage);
            await guestPage.waitForTimeout(300);
            appMetrics = await extractMetrics(guestPage, { isMaquette: false, screenKey: key });
          } finally {
            await guestCtx.close();
          }
        } else {
          await navigateToScreen(authPage, key);
          appMetrics = await extractMetrics(authPage, { isMaquette: false, screenKey: key });
        }
      } finally {
        await refCtx.close();
      }

      const diffs = compareMetrics(refMetrics, appMetrics);
      totalDiffs += diffs.length;
      if (diffs.length === 0) {
        console.log(`OK ${key} : 0 écart`);
      } else {
        console.log(`ÉCHEC ${key} : ${diffs.length} écart(s)`);
        for (const diff of diffs) {
          console.log(`  - ${diff}`);
        }
      }
    }

    if (authContext) await authContext.close();
  } finally {
    if (browser) await browser.close();
    env.stop();
  }

  console.log(totalDiffs === 0
    ? `V13-MAQUETTE OK (${screens.length} écran(s), 0 écart)`
    : `V13-MAQUETTE : ${totalDiffs} écart(s) sur ${screens.length} écran(s)`);
  process.exit(totalDiffs === 0 ? 0 : 1);
}

await main().catch((err) => {
  console.error('ERREUR v13-maquette :', err.message || err);
  process.exit(1);
});
