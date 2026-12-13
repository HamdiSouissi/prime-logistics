// Prise de photo redimensionnée et visionneuse plein écran (V1.4, Lot 9 §9.2-§9.3).

import { el } from '../ui/dom.js';
import { show } from '../ui/island.js';
import { getPosition } from '../geo.js';
import { getUtilisateur } from '../auth.js';
import { iconeLv } from './ui.js';
import { lirePhotoBlob, sauverPhotoBlob, supprimerPhotoBlob } from './stockage.js';

const MAX_COTE_PX = 1600;
const QUALITE_JPEG = 0.8;

function genererUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function selectionnerFichierPhoto() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0';
    let regle = false;

    const nettoyer = (fichier) => {
      if (regle) return;
      regle = true;
      window.removeEventListener('focus', surFocus);
      input.remove();
      resolve(fichier || null);
    };

    const surFocus = () => {
      // Sur iOS/Android, `focus` revient avant `change` si l'utilisateur annule.
      window.setTimeout(() => {
        if (!regle && !(input.files && input.files.length > 0)) {
          nettoyer(null);
        }
      }, 450);
    };

    input.addEventListener('change', () => nettoyer(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => nettoyer(null), { once: true });
    window.addEventListener('focus', surFocus);

    document.body.append(input);
    input.click();
  });
}

async function redimensionnerImage(fichier) {
  let bitmap = null;
  let imgElem = null;
  let largeur = 0;
  let hauteur = 0;

  if (typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
      largeur = bitmap.width;
      hauteur = bitmap.height;
    } catch {
      bitmap = null;
    }
  }

  if (!bitmap) {
    imgElem = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(fichier);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('IMAGE_INVALID')); };
      img.src = url;
    });
    largeur = imgElem.naturalWidth || imgElem.width;
    hauteur = imgElem.naturalHeight || imgElem.height;
  }

  const max = Math.max(largeur, hauteur, 1);
  const ratio = max > MAX_COTE_PX ? MAX_COTE_PX / max : 1;
  const w = Math.max(1, Math.round(largeur * ratio));
  const h = Math.max(1, Math.round(hauteur * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (bitmap) {
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
  } else {
    ctx.drawImage(imgElem, 0, 0, w, h);
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', QUALITE_JPEG);
  });
}

/**
 * Déclenche l'appareil photo arrière, redimensionne en JPEG max 1600 px et
 * enregistre la photo localement dans IndexedDB.
 */
export async function capturerPhoto({
  remplacerMediaId = null,
  parentType = null,
  parentId = null,
  etape = '',
  action = '',
  temperature = null,
} = {}) {
  const fichier = await selectionnerFichierPhoto();
  if (!fichier) return null;

  let blob = null;
  try {
    blob = await redimensionnerImage(fichier);
  } catch {
    show({ icon: 'warning', title: 'Impossible de lire cette photo.', duration: 3000 });
    return null;
  }
  if (!blob) return null;

  const pos = getPosition();
  const lat = Number.isFinite(Number(pos?.lat)) ? Number(pos.lat) : null;
  const lng = Number.isFinite(Number(pos?.lng ?? pos?.lon)) ? Number(pos.lng ?? pos.lon) : null;
  const id = genererUuid();
  const prisLe = new Date().toISOString();

  try {
    await sauverPhotoBlob({
      id,
      blob,
      mime: blob.type || 'image/jpeg',
      type: 'photo',
      etape: etape || '',
      action: action || '',
      livraison_id: parentType === 'livraison' ? parentId : null,
      chargement_id: parentType === 'chargement' ? parentId : null,
      utilisateur_id: getUtilisateur()?.id ?? null,
      temperature: temperature ?? null,
      pris_le: prisLe,
      lat,
      lng,
      envoye: false,
    });
  } catch {
    await supprimerPhotoBlob(id).catch(() => {});
    show({ icon: 'warning', title: 'Photo non enregistrée sur le téléphone, reprenez-la', duration: 4000 });
    void import('./envoi.js').then((m) => m.journaliserErreurStockage?.('écriture photo refusée')).catch(() => {});
    return null;
  }

  if (remplacerMediaId) {
    const ancien = await lirePhotoBlob(remplacerMediaId).catch(() => null);
    if (ancien && ancien.envoye === false) {
      await supprimerPhotoBlob(remplacerMediaId).catch(() => {});
    }
  }

  globalThis.window?.dispatchEvent?.(new CustomEvent('pl-livraison-sync'));
  return { id, blob, pris_le: prisLe, lat, lng };
}

/**
 * Supprime une photo de l'appareil si elle n'est pas encore envoyée (sinon elle n'est simplement
 * plus référencée : le serveur l'efface avec la purge de conservation).
 */
export async function supprimerPhotoLocale(id) {
  if (!id) return;
  const rec = await lirePhotoBlob(id).catch(() => null);
  if (rec && rec.envoye !== true) await supprimerPhotoBlob(id).catch(() => {});
  globalThis.window?.dispatchEvent?.(new CustomEvent('pl-livraison-sync'));
}

/** Alias compatible avec `chargement.js` (renvoie aussi une URL d'aperçu locale). */
export async function prendrePhoto({ etape, action, chargementId, ancienMediaId } = {}) {
  const rec = await capturerPhoto({
    remplacerMediaId: ancienMediaId,
    parentType: 'chargement',
    parentId: chargementId,
    etape,
    action,
  });
  if (!rec) return null;
  return { ...rec, url: URL.createObjectURL(rec.blob) };
}

/**
 * Visionneuse plein écran noire (#000) pour une photo (feuille ou fiche).
 */
export function ouvrirVisionneuse({
  url,
  src,
  legende = '',
  titre = '',
  peutReprendre = false,
  surReprendre = null,
} = {}) {
  const imageSrc = url || src;
  const texteLegende = legende || titre;
  if (!imageSrc) return null;
  const precedentFocus = document.activeElement;

  const overlay = el('div', {
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Aperçu de la photo' },
  });
  overlay.style.cssText = 'position:fixed;inset:0;z-index:510;background:#000;display:flex;flex-direction:column;justify-content:center;align-items:center';

  const img = el('img', { attrs: { src: imageSrc, alt: texteLegende || 'Photo' } });
  img.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;flex:1;min-height:0';

  const fermer = () => {
    window.removeEventListener('keydown', surTouche);
    overlay.remove();
    if (precedentFocus && typeof precedentFocus.focus === 'function') {
      precedentFocus.focus();
    }
  };

  const btnFermer = el('button', {
    type: 'button',
    className: 'lv-xbtn',
    attrs: { 'aria-label': 'Fermer' },
    on: { click: fermer },
  }, [iconeLv('fermer', { taille: 12 })]);
  btnFermer.style.cssText = 'position:fixed;top:calc(14px + env(safe-area-inset-top));right:14px;background:rgba(255,255,255,.85);z-index:511';

  const bas = el('div', {});
  bas.style.cssText = 'position:fixed;left:16px;right:16px;bottom:calc(20px + env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:center;gap:10px';
  if (texteLegende) {
    const p = el('div', { text: texteLegende });
    p.style.cssText = 'font-size:13px;color:#fff;text-align:center;text-shadow:0 1px 4px rgba(0,0,0,.7)';
    bas.append(p);
  }
  if (peutReprendre && typeof surReprendre === 'function') {
    const btnRep = el('button', {
      type: 'button',
      className: 'lv-pill w',
      text: 'Reprendre la photo',
      on: {
        click: () => {
          fermer();
          surReprendre();
        },
      },
    });
    btnRep.style.flex = 'none';
    btnRep.style.padding = '0 22px';
    bas.append(btnRep);
  }

  const surTouche = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      fermer();
    }
  };
  window.addEventListener('keydown', surTouche);

  overlay.append(btnFermer, img, bas);
  document.body.append(overlay);
  requestAnimationFrame(() => btnFermer.focus());
  return overlay;
}
