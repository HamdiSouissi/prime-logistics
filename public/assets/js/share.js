// Partage de l'application : QR code généré sur le téléphone, aucun service externe.
import { clear, el, icon } from './ui/dom.js';
import { ouvrirPanneau } from './ui/lg-panel.js';
import { copyText } from './ui/toast.js';
import { estBureau } from './liquid-glass.js';
import { SCREENS, setState } from './state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SHARE_TEXT = "Scannez avec l'appareil photo de votre téléphone pour ouvrir et installer Prime Logistics (iPhone et Android).";
const SHARE_PROMPT = 'Faites scanner ce code à un collègue pour qu’il ouvre Prime Logistics sur son téléphone.';
const LOCAL_WARNING = 'Lien local : ne fonctionne que sur ce réseau';

export function shareTarget() {
  const configured = (document.body.dataset.publicUrl || '').trim();
  try {
    const url = new URL(configured !== '' ? configured : window.location.origin);
    url.searchParams.set('src', 'qr');
    return { href: url.toString(), local: configured === '' };
  } catch {
    const url = new URL(window.location.origin);
    url.searchParams.set('src', 'qr');
    return { href: url.toString(), local: true };
  }
}

async function ensureQrLibrary() {
  if (typeof window.qrcode === 'function') return true;
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'assets/vendor/qrcode/qrcode.js';
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  return typeof window.qrcode === 'function';
}

export async function qrSvg(href, { size = 200, level = 'H' } = {}) {
  if (!await ensureQrLibrary()) return null;
  const tenter = (lvl) => {
    const qr = window.qrcode(0, lvl);
    qr.addData(href);
    qr.make();
    const parsed = new DOMParser().parseFromString(qr.createSvgTag(4, 2), 'image/svg+xml');
    if (parsed.querySelector('parsererror')) return null;
    const svg = document.importNode(parsed.documentElement, true);
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('share-qr__svg');
    return svg;
  };
  try {
    return tenter(level) ?? (level !== 'M' ? tenter('M') : null);
  } catch {
    if (level !== 'M') {
      try {
        return tenter('M');
      } catch {
        return null;
      }
    }
    return null;
  }
}

function svgCocheVerte() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', '#248A3D');
  svg.setAttribute('stroke-width', '2.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M5 12.5l4.5 4.5L19 7');
  svg.append(p);
  return svg;
}

/** Contenu Apple centré : phrase, carte blanche avec QR + logo, champ copier, bouton Partager… */
export async function construireContenuPartage(container) {
  clear(container);
  const { href, local } = shareTarget();

  const qrBox = el('div', {
    className: 'lg-share__qr-card',
    attrs: { role: 'img', 'aria-label': 'QR code vers l’application' },
  }, [
    el('p', { className: 'share-qr__status', text: 'Préparation du QR code…' }),
  ]);

  const inputUrl = el('input', {
    className: 'lg-share__url',
    attrs: {
      type: 'text',
      readonly: 'readonly',
      value: href,
      'aria-label': 'Lien de l’application',
    },
    on: {
      click: () => inputUrl.select(),
    },
  });

  let timerCopie = 0;
  const copyBtn = el('button', {
    className: 'lg-share__copy',
    attrs: { type: 'button' },
    text: 'Copier',
    on: {
      click: async () => {
        await copyText(href);
        window.clearTimeout(timerCopie);
        copyBtn.replaceChildren(svgCocheVerte(), document.createTextNode('Copié'));
        copyBtn.classList.add('is-copied');
        timerCopie = window.setTimeout(() => {
          copyBtn.classList.remove('is-copied');
          copyBtn.textContent = 'Copier';
        }, 2000);
      },
    },
  });

  const canShare = typeof navigator.share === 'function';
  const shareBtn = canShare
    ? el('button', {
      className: 'lg-share__btn',
      attrs: { type: 'button' },
      text: 'Partager…',
      on: {
        click: async () => {
          try {
            await navigator.share({ title: 'Prime Logistics', text: SHARE_PROMPT, url: href });
          } catch {
            // Annulation du partage système : aucune alerte nécessaire.
          }
        },
      },
    })
    : null;

  const wrap = el('div', { className: 'lg-share' }, [
    el('p', { className: 'lg-share__lead', text: SHARE_PROMPT }),
    qrBox,
    local
      ? el('p', { className: 'lg-share__local', text: LOCAL_WARNING })
      : null,
    el('div', { className: 'lg-share__link-row' }, [inputUrl, copyBtn]),
    shareBtn,
  ]);

  container.append(wrap);

  const svg = await qrSvg(href, { size: 200, level: 'H' });
  if (svg) {
    const centre = el('span', { className: 'lg-share__qr-badge', attrs: { 'aria-hidden': 'true' } }, [
      el('img', {
        attrs: { src: 'assets/brand/prime-icon.svg', alt: '', width: '36', height: '36' },
      }),
    ]);
    qrBox.replaceChildren(svg, centre);
  } else {
    qrBox.replaceChildren(el('p', { className: 'share-qr__fallback', text: href }));
  }
}

/** Ajoute le QR code et les actions de partage dans un conteneur existant (install.js). */
export async function appendShareBlock(container) {
  const { href, local } = shareTarget();

  container.append(el('img', {
    className: 'action-sheet__logo',
    attrs: { src: 'assets/brand/prime-logo.svg', alt: 'Prime Logistics', width: '180' },
  }));

  const qr = el('div', { className: 'share-qr', attrs: { role: 'img', 'aria-label': 'QR code vers l’application' } });
  qr.append(el('p', { className: 'share-qr__status', text: 'Préparation du QR code…' }));
  container.append(qr);
  const svg = await qrSvg(href, { size: 220, level: 'M' });
  qr.replaceChildren(svg ?? el('p', { className: 'share-qr__fallback', text: href }));

  container.append(el('p', { className: 'share-url', text: href }));
  if (local) {
    container.append(el('p', { className: 'notice notice--warning share-warning' }, [
      icon('warning', 16), el('span', { text: LOCAL_WARNING }),
    ]));
  }

  container.append(el('p', { className: 'action-sheet__description', text: SHARE_TEXT }));

  const canShare = typeof navigator.share === 'function';
  container.append(el('div', { className: 'share-actions' }, [
    el('button', {
      attrs: { type: 'button' },
      className: 'btn btn--secondary',
      on: { click: () => copyText(href) },
    }, [icon('copy', 16), document.createTextNode('Copier le lien')]),
    el('button', {
      attrs: { type: 'button', ...(canShare ? {} : { disabled: 'disabled' }) },
      className: 'btn btn--primary',
      text: 'Partager',
      on: {
        click: async () => {
          try {
            await navigator.share({ title: 'Prime Logistics', text: SHARE_TEXT, url: href });
          } catch {
            // Annulation du partage système : aucune alerte nécessaire.
          }
        },
      },
    }),
  ]));

  if (!canShare) {
    container.append(el('p', {
      className: 'field-hint',
      text: 'Le partage système n’est pas disponible sur ce navigateur.',
    }));
  }
}

/** Ouvre la page « Partager l’application » (panneau Apple côté bureau, sous-page Réglages côté chauffeur). */
export function ouvrirPartage() {
  if (estBureau()) {
    ouvrirPanneau({
      titre: 'Partager l’application',
      largeur: 380,
      annuler: 'Fermer',
      construire(corps) {
        void construireContenuPartage(corps);
      },
    });
    return;
  }
  setState({ screen: SCREENS.SHARE });
}

/** Compatibilité : redirige vers la nouvelle page « Partager l'application ». */
export function openShareSheet() {
  ouvrirPartage();
}
