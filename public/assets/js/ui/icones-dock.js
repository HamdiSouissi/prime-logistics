// Icônes et matières partagées entre les Docks bureau et chauffeur.

const SVG_NS = 'http://www.w3.org/2000/svg';

export const ICONE_TOURNEES_SVG = '<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18h9a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h8" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="6" cy="18" r="2.6" fill="#FF3B30"/><circle cx="18" cy="6" r="2.6" fill="#fff"/></svg>';

export const REFLET_ICONE_DOCK = 'linear-gradient(180deg, rgba(255, 255, 255, .36), transparent 50%)';

export const FOND_ICONE_TOURNEES = `${REFLET_ICONE_DOCK}, linear-gradient(180deg, #4A4A4F, #111113)`;

export const ICONE_HISTORIQUE_SVG = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.6 12a7.4 7.4 0 1 0 2.2-5.3"/><path d="M4 4.2v4.3h4.3"/><path d="M12 8v4.4l3 1.8"/></svg>';

export const FOND_ICONE_HISTORIQUE = `${REFLET_ICONE_DOCK}, linear-gradient(180deg, #5C6B7A, #34414F)`;

const DEGRADES_TOURNEES = {
  '#D11F2B': ['#FF5A64', '#D11F2B'],
  '#0A84FF': ['#5AC8FA', '#0A84FF'],
  '#248A3D': ['#4CD964', '#248A3D'],
  '#C77700': ['#FFB340', '#C77700'],
  '#8E5CF5': ['#B892FF', '#8E5CF5'],
};

/** Fond dégradé façon Dock pour une icône de tournée à sa couleur fixe. */
export function fondIconeTournee(couleur) {
  const cle = String(couleur ?? '').toUpperCase();
  const [clair, fonce] = DEGRADES_TOURNEES[cle] ?? [cle || '#0A84FF', cle || '#0A84FF'];
  return `${REFLET_ICONE_DOCK}, linear-gradient(180deg, ${clair}, ${fonce})`;
}

/** Tracé blanc de l'icône « Tournées » du Dock, construit via createElementNS. */
export function creerSvgIconeTournee(taille = 26) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M6 18h9a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h8');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', '#fff');
  path.setAttribute('stroke-width', '2.2');
  path.setAttribute('stroke-linecap', 'round');

  const c1 = document.createElementNS(SVG_NS, 'circle');
  c1.setAttribute('cx', '6');
  c1.setAttribute('cy', '18');
  c1.setAttribute('r', '2.6');
  c1.setAttribute('fill', '#fff');

  const c2 = document.createElementNS(SVG_NS, 'circle');
  c2.setAttribute('cx', '18');
  c2.setAttribute('cy', '6');
  c2.setAttribute('r', '2.6');
  c2.setAttribute('fill', '#fff');

  svg.append(path, c1, c2);
  return svg;
}
