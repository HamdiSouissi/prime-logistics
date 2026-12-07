// Liens directs vers les applications de navigation (Waze, Google Maps, Plans)
// avec ouverture synchrone (exigée par iOS pour quitter la PWA) et repli web si absente.

export function isAppleDevice(ua = globalThis.navigator?.userAgent ?? '') {
  return /iPhone|iPad|iPod/i.test(String(ua));
}

export function isAndroidDevice(ua = globalThis.navigator?.userAgent ?? '') {
  return /Android/i.test(String(ua));
}

function formatCoord(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(Number(num.toFixed(6)));
}

/**
 * Construit les deux URLs `{ app, web }` pour le fournisseur et la plateforme.
 * Coordonnées limitées à 6 décimales sans encodage superflu.
 */
export function navigationLinks(lat, lon, provider = 'auto', { ua = globalThis.navigator?.userAgent ?? '' } = {}) {
  const la = formatCoord(lat);
  const lo = formatCoord(lon);
  const apple = isAppleDevice(ua);
  const android = !apple && isAndroidDevice(ua);

  let resolved = provider;
  if (!['waze', 'google', 'apple'].includes(resolved)) {
    resolved = apple ? 'apple' : 'google';
  }
  if (!apple && resolved === 'apple') {
    resolved = 'google';
  }

  const webUrls = {
    waze: `https://waze.com/ul?ll=${la},${lo}&navigate=yes`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${la},${lo}&travelmode=driving`,
    apple: `https://maps.apple.com/?daddr=${la},${lo}&dirflg=d`,
  };
  const web = webUrls[resolved];

  if (apple) {
    if (resolved === 'waze') return { app: `waze://?ll=${la},${lo}&navigate=yes`, web };
    if (resolved === 'google') return { app: `comgooglemaps://?daddr=${la},${lo}&directionsmode=driving`, web };
    return { app: `maps://?daddr=${la},${lo}&dirflg=d`, web };
  }

  if (android) {
    if (resolved === 'google') return { app: `google.navigation:q=${la},${lo}&mode=d`, web };
    return { app: web, web };
  }

  return { app: web, web };
}

/**
 * Ouvre l'application de navigation de manière 100 % synchrone, puis bascule sur le lien
 * web après 1,5 s si la page reste visible (application absente).
 */
export function ouvrirNavigation({ app, web }, deps = {}) {
  const win = deps.window ?? globalThis.window;
  const doc = deps.document ?? globalThis.document;
  const setTimer = deps.setTimeout ?? globalThis.setTimeout.bind(globalThis);
  const clearTimer = deps.clearTimeout ?? globalThis.clearTimeout.bind(globalThis);
  const delayMs = deps.delayMs ?? 1500;

  if (!win?.location) return () => {};

  win.location.href = app;
  if (!web || app === web) return () => {};

  let timerId = null;
  const cleanup = () => {
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
    doc?.removeEventListener?.('visibilitychange', onVisibility);
    win.removeEventListener?.('pagehide', cleanup);
    win.removeEventListener?.('blur', cleanup);
  };

  const onVisibility = () => {
    if (doc?.visibilityState === 'hidden') cleanup();
  };

  doc?.addEventListener?.('visibilitychange', onVisibility);
  win.addEventListener?.('pagehide', cleanup);
  win.addEventListener?.('blur', cleanup);

  timerId = setTimer(() => {
    const visible = !doc || doc.visibilityState === 'visible';
    cleanup();
    if (visible) {
      win.location.href = web;
    }
  }, delayMs);

  return cleanup;
}
