// Partage de l'application : QR code généré sur le téléphone, aucun service externe.
import { el, icon } from './ui/dom.js';
import { openActionSheet } from './ui/action-sheet.js';
import { showToast } from './ui/toast.js';

const SHARE_TEXT = "Scannez avec l'appareil photo de votre téléphone pour ouvrir et installer Prime Logistics (iPhone et Android).";
const LOCAL_WARNING = 'Lien local : ne fonctionne que sur ce réseau';

function shareTarget() {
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

function qrSvg(href) {
  if (typeof window.qrcode !== 'function') return null;
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(href);
    qr.make();
    const parsed = new DOMParser().parseFromString(qr.createSvgTag(4, 4), 'image/svg+xml');
    if (parsed.querySelector('parsererror')) return null;
    const svg = document.importNode(parsed.documentElement, true);
    svg.setAttribute('width', '220');
    svg.setAttribute('height', '220');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('share-qr__svg');
    return svg;
  } catch {
    return null;
  }
}

async function copyLink(href) {
  try {
    await navigator.clipboard.writeText(href);
    showToast('Lien copié');
  } catch {
    showToast('Copie du lien impossible');
  }
}

/** Ajoute le QR code et les actions de partage dans un conteneur existant. */
export function appendShareBlock(container) {
  const { href, local } = shareTarget();

  const qr = el('div', { className: 'share-qr', attrs: { role: 'img', 'aria-label': 'QR code vers l’application' } });
  const svg = qrSvg(href);
  if (svg) qr.append(svg);
  else qr.append(el('p', { className: 'share-qr__fallback', text: href }));
  container.append(qr);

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
      type: 'button',
      className: 'btn btn--secondary',
      on: { click: () => copyLink(href) },
    }, [icon('copy', 16), document.createTextNode('Copier le lien')]),
    el('button', {
      type: 'button',
      className: 'btn btn--primary',
      attrs: { disabled: !canShare },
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

/** Ouvre la feuille « Partager l'application » depuis l'accueil. */
export function openShareSheet() {
  openActionSheet({
    title: 'Partager l’application',
    build: (body) => appendShareBlock(body),
  });
}
