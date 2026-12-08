// Test unitaire Lot A : avec permission 'granted' et aucun abonnement existant,
// synchroniserAbonnementPush() recrée l'abonnement et appelle push.abonner.
import test from 'node:test';
import assert from 'node:assert/strict';

const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...args) => {
  const timer = realSetInterval(fn, ms, ...args);
  timer?.unref?.();
  return timer;
};

function creerStorageMemoire() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

test('Lot A — réabonnement garanti au démarrage si permission granted et aucun abonnement', async () => {
  const localMem = creerStorageMemoire();
  const appels = [];
  let subscribeAppele = 0;

  // Clé publique P-256 factice de 65 octets (commençant par 0x04) encodée en base64url.
  const octets = new Uint8Array(65);
  octets[0] = 0x04;
  const clePubB64u = Buffer.from(octets).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

  globalThis.localStorage = localMem;
  globalThis.atob = (str) => Buffer.from(str, 'base64').toString('binary');
  globalThis.Notification = { permission: 'granted' };
  globalThis.window = {
    location: { origin: 'http://127.0.0.1:8011', href: 'http://127.0.0.1:8011/' },
    matchMedia: () => ({ matches: true }),
    PushManager: function PushManager() {},
    Notification: globalThis.Notification,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    setTimeout,
    clearTimeout,
  };
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.document = {
    body: { dataset: { env: 'dev' } },
    visibilityState: 'visible',
    addEventListener: () => {},
    removeEventListener: () => {},
    getElementById: () => null,
    querySelectorAll: () => [],
  };

  const fakeSub = {
    endpoint: 'https://web.push.apple.com/test-sub-123',
    toJSON: () => ({
      endpoint: 'https://web.push.apple.com/test-sub-123',
      keys: { p256dh: 'p256dh_val', auth: 'auth_val' },
    }),
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      onLine: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      standalone: true,
      serviceWorker: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: async () => null,
            subscribe: async () => {
              subscribeAppele += 1;
              return fakeSub;
            },
          },
        }),
        addEventListener: () => {},
      },
    },
  });

  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    appels.push({ url: u, body });
    if (u.includes('action=push.cle')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: { enabled: true, publicKey: clePubB64u } }),
      };
    }
    if (u.includes('action=push.abonner')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: { subscribed: true, id: 'abo-1' } }),
      };
    }
    if (u.includes('action=auth.me')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          data: {
            utilisateur: { id: 'u-1', role: 'chauffeur', nom: 'Karim' },
            entreprise: { id: 'e-1', nom: 'Test' },
            apercu: null,
          },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
  };

  const auth = await import('../public/assets/js/auth.js');
  await auth.initAuth();

  const { synchroniserAbonnementPush } = await import('../public/assets/js/push.js');
  const res = await synchroniserAbonnementPush();

  assert.equal(subscribeAppele, 1, 'pushManager.subscribe doit être appelé quand aucun abonnement n’existe');
  assert.equal(res.synced, true);
  assert.equal(res.recreated, true);

  const abonnerAppel = appels.find((a) => a.url.includes('action=push.abonner'));
  assert.ok(abonnerAppel, 'push.abonner doit être appelé');
  assert.equal(abonnerAppel.body.endpoint, 'https://web.push.apple.com/test-sub-123');
  assert.equal(abonnerAppel.body.keys.p256dh, 'p256dh_val');
  assert.equal(abonnerAppel.body.keys.auth, 'auth_val');
});

test('v119 — clé VAPID différente : désabonnement ancien endpoint, réabonnement et push.abonner forcé', async () => {
  const nouvelleCle = new Uint8Array(65);
  nouvelleCle[0] = 0x04;
  nouvelleCle[1] = 0xAA;
  const ancienneCle = new Uint8Array(65);
  ancienneCle[0] = 0x04;
  ancienneCle[1] = 0xBB;
  const clePubB64u = Buffer.from(nouvelleCle).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

  // Même avec une synchro très récente (< 24 h), le changement de clé doit forcer le renouvellement.
  globalThis.localStorage.setItem('pl-push-last-sync', JSON.stringify({
    ts: Date.now(),
    userId: 'u-1',
    endpoint: 'https://web.push.apple.com/old-sub',
    echecs: true,
  }));

  let unsubscribed = 0;
  let subscribeKey = null;
  const appels = [];

  const oldSub = {
    endpoint: 'https://web.push.apple.com/old-sub',
    options: { applicationServerKey: ancienneCle.buffer },
    unsubscribe: async () => {
      unsubscribed += 1;
      return true;
    },
    toJSON: () => ({
      endpoint: 'https://web.push.apple.com/old-sub',
      keys: { p256dh: 'old_p', auth: 'old_a' },
    }),
  };
  const newSub = {
    endpoint: 'https://web.push.apple.com/new-sub',
    options: { applicationServerKey: nouvelleCle.buffer },
    toJSON: () => ({
      endpoint: 'https://web.push.apple.com/new-sub',
      keys: { p256dh: 'new_p', auth: 'new_a' },
    }),
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      onLine: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      standalone: true,
      serviceWorker: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: async () => oldSub,
            subscribe: async (opts) => {
              subscribeKey = new Uint8Array(opts.applicationServerKey);
              return newSub;
            },
          },
        }),
        addEventListener: () => {},
      },
    },
  });

  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    appels.push({ url: u, body });
    if (u.includes('action=push.cle')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, data: { enabled: true, publicKey: clePubB64u } }) };
    }
    if (u.includes('action=push.desabonner')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, data: { unsubscribed: true } }) };
    }
    if (u.includes('action=push.abonner')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, data: { subscribed: true, id: 'abo-2' } }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) };
  };

  const { synchroniserAbonnementPush } = await import('../public/assets/js/push.js');
  const res = await synchroniserAbonnementPush();

  assert.equal(unsubscribed, 1, 'oldSub.unsubscribe() doit être appelé');
  assert.ok(subscribeKey, 'pushManager.subscribe() doit être appelé');
  assert.deepEqual(Array.from(subscribeKey), Array.from(nouvelleCle), 'subscribe() doit recevoir la nouvelle clé');
  assert.equal(res.synced, true);
  assert.equal(res.recreated, true);

  const desab = appels.find((a) => a.url.includes('action=push.desabonner'));
  assert.ok(desab, 'push.desabonner doit être appelé pour l’ancien endpoint');
  assert.equal(desab.body.endpoint, 'https://web.push.apple.com/old-sub');

  const abonner = appels.find((a) => a.url.includes('action=push.abonner'));
  assert.ok(abonner, 'push.abonner doit être appelé sans attendre 24 h');
  assert.equal(abonner.body.endpoint, 'https://web.push.apple.com/new-sub');
});

test('v119 — testerNotificationPush : 403 puis renouvellement automatique et 2e push.test 201', async () => {
  const cle = new Uint8Array(65);
  cle[0] = 0x04;
  cle[1] = 0xCC;
  const clePubB64u = Buffer.from(cle).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

  let testCalls = 0;
  let unsubscribed = 0;
  const appels = [];

  const oldSub = {
    endpoint: 'https://web.push.apple.com/stale-sub',
    options: { applicationServerKey: cle.buffer },
    unsubscribe: async () => {
      unsubscribed += 1;
      return true;
    },
    toJSON: () => ({ endpoint: 'https://web.push.apple.com/stale-sub', keys: { p256dh: 'p1', auth: 'a1' } }),
  };
  const freshSub = {
    endpoint: 'https://web.push.apple.com/fresh-sub',
    options: { applicationServerKey: cle.buffer },
    toJSON: () => ({ endpoint: 'https://web.push.apple.com/fresh-sub', keys: { p256dh: 'p2', auth: 'a2' } }),
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      onLine: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      standalone: true,
      serviceWorker: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: async () => oldSub,
            subscribe: async () => freshSub,
          },
        }),
        addEventListener: () => {},
      },
    },
  });

  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    appels.push({ url: u, body });
    if (u.includes('action=push.test')) {
      testCalls += 1;
      if (testCalls === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            data: {
              appareils: 1,
              resultats: [{ domaine: 'web.push.apple.com', status: 403, body: '{"reason":"BadJwtToken"}' }],
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          data: {
            appareils: 1,
            resultats: [{ domaine: 'web.push.apple.com', status: 201, body: '' }],
          },
        }),
      };
    }
    if (u.includes('action=push.cle')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, data: { enabled: true, publicKey: clePubB64u } }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { ok: true } }) };
  };

  const { testerNotificationPush } = await import('../public/assets/js/push.js');
  const res = await testerNotificationPush();

  assert.equal(testCalls, 2);
  assert.equal(unsubscribed, 1);
  assert.equal(res.ok, true);
  assert.equal(res.message, 'Abonnement renouvelé. Notification envoyée à 1 appareil');
  assert.ok(appels.some((a) => a.url.includes('action=push.abonner') && a.body.endpoint === 'https://web.push.apple.com/fresh-sub'));
});
