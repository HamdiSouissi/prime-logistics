// Réorganiser la tournée (R1–R4) + file rapide de la Dynamic Island, API simulée.
// Exécution : node tests/reorder-island.test.mjs  (PRIME_APP_URL pour changer l'adresse)
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(PROJECT_ROOT, 'docs/preuves/reorganiser');
mkdirSync(OUT, { recursive: true });
const BASE = process.env.PRIME_APP_URL || 'http://127.0.0.1:8000/';
const depot = { label: 'Dépôt, 69008 Lyon', lat: 45.737, lng: 4.869 };
const stops = [
  { id: 'a', label: '24 rue Garibaldi, 69003 Lyon', lat: 45.759, lng: 4.852 },
  { id: 'b', label: '8 place Bellecour, 69002 Lyon', lat: 45.757, lng: 4.832 },
  { id: 'c', label: '51 cours Vitton, 69006 Lyon', lat: 45.770, lng: 4.857 },
  { id: 'd', label: '17 rue Paul Bert, 69003 Lyon', lat: 45.754, lng: 4.860 },
  { id: 'e', label: '3 av. Berthelot, 69007 Lyon', lat: 45.746, lng: 4.838 },
].map((s) => ({ ...s, status: 'ok' }));

function hav(a, b) {
  const r = (x) => x * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h)) * 1.4;
}
function respond(payload) {
  const pts = [payload.depot, ...payload.stops];
  const dist = pts.map((a) => pts.map((b) => Math.round(hav(a, b))));
  const dur = dist.map((row) => row.map((d) => Math.round(d / 8)));
  let order;
  if (payload.fixed_order) order = payload.fixed_order.map((id) => payload.stops.findIndex((s) => s.id === id));
  else order = [0, 1, 2, 3, 4]; // « optimisé » fictif
  const seq = [0, ...order.map((i) => i + 1), 0];
  const legs = []; let d = 0; let t = 0;
  for (let i = 0; i < seq.length - 1; i++) {
    legs.push({ from: i === 0 ? 'depot' : payload.stops[order[i - 1]].id, to: i === seq.length - 2 ? 'depot' : payload.stops[order[i]].id, duration_s: dur[seq[i]][seq[i + 1]], distance_m: dist[seq[i]][seq[i + 1]] });
    d += dist[seq[i]][seq[i + 1]]; t += dur[seq[i]][seq[i + 1]];
  }
  const start = Date.parse(payload.depart_at);
  let clock = start; const etaAt = []; const eta = {};
  const driving = t * 1.2;
  legs.forEach((leg, i) => {
    clock += leg.duration_s * 1.2 * 1000;
    if (i < order.length) { const iso = new Date(clock).toISOString(); etaAt.push(iso); eta[payload.stops[order[i]].id] = iso; clock += 1200 * 1000; }
  });
  return {
    ok: true,
    data: {
      order, stops: order.map((i) => payload.stops[i]), legs, distance: d, duration: t,
      geometry: seq.map((i) => [pts[i].lng, pts[i].lat]), method: payload.fixed_order ? 'manual' : 'exact',
      eta, traffic: { used: true, delayS: 540 },
      prediction: { endAt: new Date(clock).toISOString(), etaAt, drivingS: driving, serviceS: 6000, trafficDelayS: 540, source: 'tomtom', legs: legs.map((leg, i) => ({ from: i, to: i + 1, durationS: leg.duration_s * 1.2, distanceM: leg.distance_m, source: 'tomtom' })) },
      matrix: { ids: ['depot', ...payload.stops.map((s) => s.id)], durations: dur, distances: dist },
    },
  };
}

const results = [];
const check = (name, ok, extra = '') => { results.push([ok ? 'OK ' : 'KO ', name, extra]); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['geolocation'], geolocation: { latitude: 45.758, longitude: 4.853 } });
const page = await ctx.newPage();
const optimizeCalls = [];
page.on('pageerror', (e) => results.push(['ERR', 'pageerror', e.message]));
page.on('console', (m) => { if (m.type() === 'error' && !/tile|Failed to load resource/.test(m.text())) results.push(['ERR', 'console', m.text()]); });
await page.route('**/api/?action=optimize', async (route) => {
  const payload = route.request().postDataJSON();
  optimizeCalls.push(payload);
  await route.fulfill({ contentType: 'application/json', body: JSON.stringify(respond(payload)) });
});
await page.route('**/api/?action=summary', (route) => route.fulfill({ contentType: 'application/json', body: '{"ok":true,"data":{"summary":""}}' }));
await page.route(/tile|openstreetmap|cartocdn/, (route) => route.abort());
await page.addInitScript(([depot, stops]) => {
  const state = JSON.stringify({ depot, stops, tour: null });
  localStorage.setItem('prime-logistics-v0:dev', state);
  localStorage.setItem('prime-logistics-v0:prod', state);
}, [depot, stops]);
await page.goto(BASE);
await page.waitForSelector('#home-screen:not([hidden])', { timeout: 20000 });
await page.waitForTimeout(2500);
// ferme d'éventuelles notifications (installation)
await page.evaluate(async () => { const m = await import('./assets/js/ui/island.js'); m.clearIsland(); });
check('Planifier actif après restauration', await page.getByRole('button', { name: 'Planifier ma tournée' }).isEnabled());
await page.getByRole('button', { name: 'Planifier ma tournée' }).click();
await page.waitForSelector('#tour-screen:not([hidden]) .pl-reorder-btn', { timeout: 10000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/r1.png` });
check('R1 bouton Réorganiser visible', await page.locator('.pl-reorder-btn').isVisible());

await page.locator('.pl-reorder-btn').click();
await page.waitForSelector('.sheet.is-editing');
await page.waitForTimeout(600);
const labelsBefore = await page.locator('.pl-order--editable .pl-order__label').allTextContents();
check('Mode édition : 5 poignées', (await page.locator('.pl-grip').count()) === 5);
check('Dépôts verrouillés', (await page.locator('.pl-order--locked').count()) === 2);
check('Pastille mode réorganisation', await page.locator('.pl-edit-pill').isVisible());
check('Enregistrer désactivé tant que rien ne change', await page.getByRole('button', { name: 'Enregistrer l’ordre' }).isDisabled());

// glisser l'arrêt 4 en position 2
const grip = page.locator('.pl-order--editable').nth(3).locator('.pl-grip');
const target = page.locator('.pl-order--editable').nth(1);
const gb = await grip.boundingBox(); const tb = await target.boundingBox();
await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
await page.mouse.down();
for (let i = 1; i <= 12; i++) {
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2 + ((tb.y + 6) - (gb.y + gb.height / 2)) * i / 12);
  await page.waitForTimeout(16);
}
await page.screenshot({ path: `${OUT}/r2.png` });
await page.mouse.up();
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/r3.png` });
const labelsAfter = await page.locator('.pl-order--editable .pl-order__label').allTextContents();
check('Ordre changé (Paul Bert en 2e)', labelsAfter[1].includes('Paul Bert'), JSON.stringify(labelsAfter.map((l) => l.slice(0, 18))));
const nums = await page.locator('.pl-order--editable .pl-dot').allTextContents();
check('Numéros liste 1..5', nums.join('') === '12345', nums.join(','));
const markerText = await page.evaluate(() => Array.from(document.querySelectorAll('.marker-stop')).map((n) => n.textContent));
check('Numéros carte 1..5', markerText.join('') === '12345', markerText.join(','));
const moved = await page.locator('.marker-stop--moved').count();
check('Halo sur marqueurs déplacés', moved === 3, String(moved));
const dashed = await page.evaluate(() => Array.from(document.querySelectorAll('path.route-segment:not(.route-halo)')).filter((p) => p.getAttribute('stroke-dasharray')).length);
check('Tracé en pointillés pendant l’édition', dashed === 6, String(dashed));
const pill = await page.locator('.is-editing .pl-forecast .pl-traffic').textContent();
check('Pastille écart', /min · .* km|Aussi rapide/.test(pill), pill);
check('Enregistrer actif', await page.getByRole('button', { name: 'Enregistrer l’ordre' }).isEnabled());

// clavier : flèche haut sur la poignée de l'arrêt 3
await page.locator('.pl-order--editable').nth(2).locator('.pl-grip').focus();
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(300);
const labelsKb = await page.locator('.pl-order--editable .pl-order__label').allTextContents();
check('Flèche haut déplace l’arrêt', labelsKb[1] === labelsAfter[2] && labelsKb[2] === labelsAfter[1]);
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(300);

// Annuler puis rouvrir
await page.getByRole('button', { name: 'Annuler', exact: true }).click();
await page.waitForTimeout(300);
const labelsCancel = await page.locator('.pl-order__label').allTextContents();
check('Annuler rétablit l’ordre', labelsCancel[0].includes('Garibaldi') && labelsCancel[1].includes('Bellecour'));

await page.locator('.pl-reorder-btn').click();
await page.waitForSelector('.sheet.is-editing');
const g2 = page.locator('.pl-order--editable').nth(3).locator('.pl-grip');
await g2.focus(); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(150);
await page.locator('.pl-order--editable').nth(2).locator('.pl-grip').focus(); await page.keyboard.press('ArrowUp');
await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Enregistrer l’ordre' }).click();
await page.waitForSelector('.pl-badge--custom', { timeout: 5000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/r4.png` });
const last = optimizeCalls[optimizeCalls.length - 1];
check('Enregistrer envoie fixed_order', JSON.stringify(last.fixed_order) === JSON.stringify(['a', 'd', 'b', 'c', 'e']), JSON.stringify(last.fixed_order));
check('Badge Ordre personnalisé', await page.locator('.pl-badge--custom').isVisible());
check('Lien revenir à l’optimisé', await page.getByRole('button', { name: 'Revenir à l’ordre optimisé' }).isVisible());
check('Notification « Ordre enregistré »', (await page.locator('#island-root .island').textContent()).includes('Ordre enregistré'));
const savedMarkers = await page.evaluate(() => Array.from(document.querySelectorAll('.marker-stop')).length);
check('Marqueurs après enregistrement', savedMarkers === 5);

// Revenir à l'optimisé (instantané, sans appel réseau)
const callsBefore = optimizeCalls.length;
await page.getByRole('button', { name: 'Revenir à l’ordre optimisé' }).click();
await page.waitForTimeout(400);
check('Retour à l’optimisé sans appel', optimizeCalls.length === callsBefore && await page.locator('.pl-badge--success').isVisible());

// ---- Tournée en cours : réorganiser les arrêts restants ----
await page.evaluate(async () => { const m = await import('./assets/js/ui/island.js'); m.clearIsland(); });
await page.getByRole('button', { name: /Démarrer la tournée/ }).click();
await page.waitForSelector('#live-screen:not([hidden])', { timeout: 10000 });
await page.waitForTimeout(600);
// Arrêt 1 : Arrivé puis Terminé → livré et verrouillé
await page.getByRole('button', { name: 'Arrivé', exact: true }).click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: 'Terminé', exact: true }).click();
await page.waitForTimeout(600);
const frozenEnd = await page.evaluate(async () => (await import('./assets/js/state.js')).getState().liveTour.prediction.endAtPredicted);
await page.locator('#live-screen .pl-reorder-btn').click();
await page.waitForSelector('#live-screen .sheet.is-editing');
await page.waitForTimeout(500);
check('Live : 4 arrêts restants déplaçables', (await page.locator('#live-screen .pl-grip').count()) === 4);
check('Live : livré + position + retour verrouillés', (await page.locator('#live-screen .pl-order--locked').count()) === 3);
const g = page.locator('#live-screen .pl-order--editable').nth(2).locator('.pl-grip');
await g.focus(); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(300);
const liveLabels = await page.locator('#live-screen .pl-order--editable .pl-order__label').allTextContents();
const liveNums = await page.locator('#live-screen .pl-order--editable .pl-dot').allTextContents();
check('Live : numéros 2..5 après déplacement', liveNums.join('') === '2345', liveNums.join(','));
const liveMarkers = await page.evaluate(() => Array.from(document.querySelectorAll('.marker-stop')).map((n) => n.textContent || '✓'));
check('Live : carte suit l’ordre', liveMarkers.join('') === '✓2345', liveMarkers.join(','));
await page.screenshot({ path: `${OUT}/r5-live.png` });
const before = optimizeCalls.length;
await page.locator('#live-screen').getByRole('button', { name: 'Enregistrer l’ordre' }).click();
await page.waitForTimeout(1200);
const liveCall = optimizeCalls[before];
check('Live : appel avec fixed_order des restants', liveCall && liveCall.fixed_order?.length === 4 && liveCall.fixed_order[0] === liveLabels.length && true || (liveCall?.fixed_order?.length === 4), JSON.stringify(liveCall?.fixed_order));
check('Live : départ = position de l’arrêt livré', liveCall && Math.abs(liveCall.depot.lat - 45.759) < 0.01, JSON.stringify(liveCall?.depot));
const after = await page.evaluate(async () => { const st = (await import('./assets/js/state.js')).getState(); return { ids: st.liveTour.stops.map((x) => x.id + ':' + x.status), end: st.liveTour.prediction.endAtPredicted, edit: st.liveEdit }; });
check('Live : ordre enregistré (livré en tête)', after.ids[0] === 'a:done' && after.ids.slice(1).map((x) => x.split(':')[0]).join('') === liveCall.fixed_order.join(''), after.ids.join(','));
check('Live : référence « En avance/En retard » inchangée', after.end === frozenEnd, `${frozenEnd} / ${after.end}`);
check('Live : mode édition fermé', after.edit === null);
await page.screenshot({ path: `${OUT}/r6-live-saved.png` });

// ---- Dynamic Island : 4 notifications d'affilée ----
await page.evaluate(async () => { const m = await import('./assets/js/ui/island.js'); m.clearIsland(); });
const t0 = await page.evaluate(async () => {
  const m = await import('./assets/js/ui/island.js');
  window.__seen = [];
  const obs = new MutationObserver(() => {
    const t = document.querySelector('#island-root .island__title')?.textContent;
    if (t && window.__seen[window.__seen.length - 1]?.t !== t) window.__seen.push({ t, at: performance.now() });
  });
  obs.observe(document.getElementById('island-root'), { childList: true, subtree: true, characterData: true });
  const start = performance.now();
  m.show({ title: 'Notif 1', tone: 'success' });
  m.show({ title: 'Notif 2' });
  m.show({ title: 'Notif 3', detail: 'détail' });
  m.show({ title: 'Notif 4', action: { label: 'Annuler', onClick: () => {} }, duration: 5000 });
  m.show({ title: 'Notif 4', action: { label: 'Annuler', onClick: () => {} }, duration: 5000 });
  return start;
});
await page.waitForTimeout(250);
await page.screenshot({ path: `${OUT}/island-1.png` });
check('Pastille +3 visible', (await page.locator('.island__more').textContent()) === '+3', await page.locator('.island__more').textContent());
await page.waitForTimeout(9000);
const seen = await page.evaluate(() => window.__seen);
const gaps = seen.map((s, i) => (i ? Math.round(s.at - seen[i - 1].at) : 0));
check('4 notifications affichées dans l’ordre', seen.map((s) => s.t).join('|') === 'Notif 1|Notif 2|Notif 3|Notif 4', seen.map((s) => s.t).join('|'));
check('Enchaînement rapide (~1,4 s chacune)', gaps.slice(1).every((g) => g >= 1300 && g <= 1700), gaps.join(','));
check('Capsule fermée à la fin', (await page.locator('#island-root .island').count()) === 0, await page.locator('#island-root').textContent());

// message persistant + nouveau message : cède la place puis revient
await page.evaluate(async () => {
  const m = await import('./assets/js/ui/island.js');
  m.show({ title: 'Installer Prime Logistics', action: { label: 'Installer', onClick: () => {} } });
  setTimeout(() => m.show({ title: 'Info rapide' }), 300);
});
await page.waitForTimeout(1500);
const mid = await page.locator('#island-root .island__title').textContent();
await page.waitForTimeout(2000);
const back = await page.locator('#island-root .island__title').textContent();
check('Persistant cède puis revient', mid === 'Info rapide' && back === 'Installer Prime Logistics', `${mid} → ${back}`);

// deux messages en attente d'action (installer + mise à jour) : pas de ping-pong
const swaps = await page.evaluate(async () => {
  const m = await import('./assets/js/ui/island.js');
  m.clearIsland();
  m.show({ title: 'Installer Prime Logistics', action: { label: 'Installer', onClick: () => {} } });
  m.show({ title: 'Nouvelle version disponible', action: { label: 'Mettre à jour', onClick: () => {} }, duration: 0 });
  m.show({ title: 'Installer Prime Logistics', action: { label: 'Installer', onClick: () => {} } });
  const seen = [];
  for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 100)); seen.push(document.querySelector('#island-root .island__title')?.textContent); }
  return new Set(seen).size;
});
check('Pas de boucle entre deux notifications en attente', swaps === 1, String(swaps));

await browser.close();
for (const r of results) console.log(r.join(' | '));
if (results.some((r) => r[0] !== 'OK ')) process.exitCode = 1;
