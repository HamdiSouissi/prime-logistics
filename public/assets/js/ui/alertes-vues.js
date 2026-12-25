// V1.7.0.2 — Alertes température déjà consultées, propres à l'utilisateur et au jour, sur cet appareil.
import { getUtilisateur } from '../auth.js';
import { dateLocaleIso } from './format.js';

const cle = () => `pl.alertes.vues.${getUtilisateur()?.id ?? 'anonyme'}`;

export function alertesVues() {
  try {
    const stock = JSON.parse(localStorage.getItem(cle()) ?? 'null');
    return new Set(stock?.jour === dateLocaleIso() && Array.isArray(stock.ids) ? stock.ids : []);
  } catch {
    return new Set();
  }
}

/** La fiche de cet arrêt a été ouverte : son encadré d'alerte disparaît. */
export function marquerFicheVue(arretId) {
  const ids = alertesVues();
  if (ids.has(String(arretId))) return;
  ids.add(String(arretId));
  try {
    localStorage.setItem(cle(), JSON.stringify({ jour: dateLocaleIso(), ids: [...ids] }));
  } catch {
    return;
  }
  if (typeof globalThis.document?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    globalThis.document.dispatchEvent(new CustomEvent('pl:alerte-vue'));
  }
}
