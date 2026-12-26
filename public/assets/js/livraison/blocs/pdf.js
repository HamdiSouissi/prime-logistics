// Petits formats partagés entre la fiche imprimée et les blocs.

import { el } from '../../ui/dom.js';

export function nomCourtPrenomInit(nom) {
  const parties = String(nom || '').trim().split(/\s+/).filter(Boolean);
  if (parties.length <= 1) return parties[0] || '';
  return `${parties[0]} ${parties[parties.length - 1].charAt(0).toUpperCase()}.`;
}

export function celluleEcartPdf(ecart) {
  if (ecart < 0) return el('td', { className: 'imp-num imp-ecart-neg', text: `−${Math.abs(ecart)}` });
  if (ecart > 0) return el('td', { className: 'imp-num imp-ecart-pos', text: `+${ecart}` });
  return el('td', { className: 'imp-num imp-ecart-nul', text: '—' });
}
