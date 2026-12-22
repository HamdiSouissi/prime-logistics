// V1.6.1 — Carte d'aperçu et épingle, partagées par « Modifier le point »
// et « Vérifier l'adresse ».
import { tuilesBureau } from '../map.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(attributs) {
  const node = document.createElementNS(SVG_NS, 'svg');
  for (const [cle, valeur] of Object.entries(attributs)) node.setAttribute(cle, valeur);
  return node;
}

function forme(nom, attributs) {
  const node = document.createElementNS(SVG_NS, nom);
  for (const [cle, valeur] of Object.entries(attributs)) node.setAttribute(cle, valeur);
  return node;
}

export function svgDeplacer() {
  const node = svg({
    viewBox: '0 0 24 24', width: '12', height: '12', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  });
  node.append(forme('path', { d: 'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3' }));
  return node;
}

function svgEpingle() {
  const node = svg({ viewBox: '0 0 30 38', width: '30', height: '38', 'aria-hidden': 'true' });
  node.append(
    forme('path', {
      d: 'M15 2 C8 2 2.5 7.5 2.5 14.5 C2.5 23.5 15 36 15 36 C15 36 27.5 23.5 27.5 14.5 C27.5 7.5 22 2 15 2 Z',
      fill: '#D11F2B', stroke: '#FFFFFF', 'stroke-width': '2', 'stroke-linejoin': 'round',
    }),
    forme('circle', { cx: '15', cy: '14.5', r: '4.5', fill: '#FFFFFF' }),
  );
  return node;
}

/** Carte fixe (non manipulable tant que l'ajustement n'est pas activé), ou null sans Leaflet. */
export function creerCarteApercu(boite, attribution, centre, zoom = 16) {
  const L = globalThis.L;
  if (!L) return null;
  const carte = L.map(boite, {
    center: centre,
    zoom,
    zoomControl: false,
    attributionControl: false,
    dragging: false,
    touchZoom: false,
    scrollWheelZoom: false,
    doubleClickZoom: false,
    boxZoom: false,
    keyboard: false,
  });
  const tuiles = tuilesBureau();
  attribution.textContent = tuiles.attribution || '© OpenStreetMap © CARTO';
  L.tileLayer(tuiles.url, {
    subdomains: tuiles.url.includes('{s}') ? 'abcd' : '',
    maxZoom: 19,
    crossOrigin: true,
  }).addTo(carte);
  return carte;
}

export function creerEpingle(carte, position) {
  const L = globalThis.L;
  const marker = L.marker(position, {
    icon: L.divIcon({ className: 'lg-edit-pin', html: '', iconSize: [30, 38], iconAnchor: [15, 38] }),
    interactive: false,
  }).addTo(carte);
  marker.getElement()?.replaceChildren(svgEpingle());
  return marker;
}

/** Active ou coupe la manipulation de la carte et habille le bouton « Ajuster l'épingle ». */
export function basculerAjustement({ carte, boite, bouton, icone, libelle }, actif) {
  boite.classList.toggle('is-adjusting', actif);
  bouton.classList.toggle('is-active', actif);
  icone.hidden = actif;
  libelle.textContent = actif ? 'Terminé' : 'Ajuster l’épingle';
  for (const geste of [carte.dragging, carte.touchZoom, carte.scrollWheelZoom, carte.doubleClickZoom]) {
    if (actif) geste.enable();
    else geste.disable();
  }
}
