// Outils partagés par les blocs de protocole et la feuille de livraison.

import { el } from '../../ui/dom.js';
import { iconeLv } from '../ui.js';

/** URLs locales des médias affichés, partagées avec la feuille. */
export const mediasUrls = new Map();

export function genererUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export async function moduleStockage() {
  try { return await import('../stockage.js'); } catch { return null; }
}

export async function modulePhoto() {
  try { return await import('../photo.js'); } catch { return null; }
}

export function formaterCoords(lat, lng) {
  // Sans position, `Number(null)` vaudrait 0 : on n'affiche rien.
  if (lat === null || lng === null || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return '';
  const f = (v) => Math.abs(Number(v)).toFixed(4).replace('.', ',');
  const ns = Number(lat) >= 0 ? 'N' : 'S';
  const ew = Number(lng) >= 0 ? 'E' : 'O';
  return `${f(lat)} ${ns}, ${f(lng)} ${ew}`;
}

export function libelleCourtPhoto(action) {
  return action.libelle_court || action.libelle || 'Photo';
}

export function parseTemperature(valeur) {
  const texte = String(valeur ?? '').trim().replace(',', '.');
  if (texte === '') return null;
  const n = Number(texte);
  if (!Number.isFinite(n) || n < -30 || n > 30) return null;
  return Math.round(n * 10) / 10;
}

export async function chargerUrlMedia(mediaId) {
  if (!mediaId) return null;
  if (mediasUrls.has(mediaId)) return mediasUrls.get(mediaId);
  const stock = await moduleStockage();
  if (stock?.lirePhotoBlob) {
    const rec = await stock.lirePhotoBlob(mediaId).catch(() => null);
    if (rec?.blob) {
      const url = URL.createObjectURL(rec.blob);
      mediasUrls.set(mediaId, url);
      return url;
    }
  }
  return null;
}

/** Titre de section : libellé à gauche, précision à droite. */
export function titreSection(libelle, precision = '') {
  return el('span', { className: 'co-titre' }, [
    el('span', { text: libelle }),
    precision ? el('span', { text: precision }) : null,
  ]);
}

/** Ligne à choix unique : rond coché à droite. */
export function ligneRadio(libelle, detail, coche, surClic, desactive = false) {
  const ligne = el('button', {
    type: 'button',
    className: `lv-row co-radio${coche ? ' is-choisi' : ''}`,
    attrs: { role: 'radio', 'aria-checked': String(coche) },
    on: { click: surClic },
  }, [
    el('span', { className: 'lv-grow' }, [
      el('span', { className: 'co-radio__lib', text: libelle }),
      detail ? el('span', { className: 'lv-sub co-radio__detail', text: detail }) : null,
    ]),
    el('span', { className: 'co-rondchoix', attrs: { 'aria-hidden': 'true' } }, [
      coche ? iconeLv('coche', { taille: 13, couleur: '#fff', epaisseur: 3.5 }) : null,
    ].filter(Boolean)),
  ]);
  ligne.disabled = desactive;
  return ligne;
}
