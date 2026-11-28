import { apiRequest } from '../api.js';

const MAX_SIDE = 1600;
const JPEG_QUALITY = 0.8;

/** Ouvre l'appareil photo arrière via un input natif, plus fiable en PWA iOS. */
export function pickAddressPhoto() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment';
    input.className = 'visually-hidden';
    let settled = false;
    const finish = (file) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file ?? null);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    document.body.append(input);
    input.click();
  });
}

async function loadBitmap(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Certains WebKit ignorent l'option : on retente sans orientation explicite.
      return createImageBitmap(file);
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Réduit le côté le plus long à 1600 px et exporte en JPEG qualité 0,8. */
export async function reducePhoto(file) {
  const bitmap = await loadBitmap(file);
  const width = bitmap.naturalWidth || bitmap.width;
  const height = bitmap.naturalHeight || bitmap.height;
  if (!width || !height) throw new Error('Photo illisible');
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Réduction impossible');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (typeof bitmap.close === 'function') bitmap.close();
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const encoded = dataUrl.split(',')[1] ?? '';
  if (encoded.length > 2_700_000) throw new Error('Photo trop lourde');
  return dataUrl;
}

/** Capture puis lecture IA ; la photo ne quitte pas le téléphone hors de cette requête. */
export async function readAddressFromCamera(signal) {
  const file = await pickAddressPhoto();
  if (!file) return null;
  const image = await reducePhoto(file);
  return apiRequest('scan_address', { image }, { signal });
}

/** Analyse une photo déjà choisie (bouton « Reprendre »). */
export async function readAddressFromFile(file, signal) {
  const image = await reducePhoto(file);
  return apiRequest('scan_address', { image }, { signal });
}
