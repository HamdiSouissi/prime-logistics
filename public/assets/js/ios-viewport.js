// Mesure et compense la bande vide en bas sur iPhone/iPad en mode appli installée.
// Sur iOS standalone (viewport-fit=cover + black-translucent), position: fixed s'arrête
// parfois au-dessus du bas physique de l'écran (hauteur de la barre d'état).

function estAppareilIos() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function estStandalone() {
  return navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

function clavierOuvert() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

function demarrerSonde() {
  if (!estAppareilIos() || !estStandalone()) return;

  const sonde = document.createElement('div');
  sonde.id = 'ios-vp-probe';
  sonde.setAttribute('aria-hidden', 'true');
  sonde.style.cssText = 'position:fixed;left:0;bottom:0;width:0;height:0;pointer-events:none;visibility:hidden;';

  const attacherSonde = () => {
    const parent = document.body || document.documentElement;
    if (parent && !sonde.isConnected) parent.appendChild(sonde);
  };
  attacherSonde();

  let dernierEcart = null;
  let rafId = 0;

  const mesurer = () => {
    rafId = 0;
    attacherSonde();
    if (!sonde.isConnected) return;
    if (clavierOuvert()) return;

    const paysage = window.matchMedia?.('(orientation: landscape)').matches === true;
    const hauteurEcran = paysage ? window.screen.width : window.screen.height;
    const basVisible = sonde.getBoundingClientRect().bottom;
    const ecart = Math.round(hauteurEcran - basVisible);

    const html = document.documentElement;
    if (ecart >= 1 && ecart <= 80) {
      if (dernierEcart !== ecart || !html.classList.contains('ios-gap')) {
        dernierEcart = ecart;
        html.style.setProperty('--ios-gap', `${ecart}px`);
        html.classList.add('ios-gap');
        window.dispatchEvent(new CustomEvent('pl-ios-gap', { detail: { gap: ecart } }));
      }
    } else if (ecart === 0) {
      if (html.classList.contains('ios-gap') || dernierEcart !== 0) {
        dernierEcart = 0;
        html.classList.remove('ios-gap');
        html.style.removeProperty('--ios-gap');
        window.dispatchEvent(new CustomEvent('pl-ios-gap', { detail: { gap: 0 } }));
      }
    }
    // Écart < 0 ou > 80 : mesure transitoire ou clavier non détecté, on garde la dernière valeur valide.
  };

  const planifier = () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    rafId = window.requestAnimationFrame(mesurer);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', planifier, { once: true });
  }
  planifier();

  window.addEventListener('resize', planifier);
  window.addEventListener('orientationchange', () => window.setTimeout(planifier, 300));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') planifier();
  });
  window.addEventListener('pageshow', planifier);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  demarrerSonde();
}
