// Noms des villes et des rues (CARTO « only_labels ») affichés UNIQUEMENT sur la France.
// Le fond de carte est sans étiquettes ; cette couche télécharge les étiquettes et les découpe
// avec un contour simplifié de la France (métropole + Corse) : ni Belgique, ni Espagne, etc.
// Contour approximatif (quelques km de marge à la frontière) — suffisant pour des étiquettes.

// [lat, lng], sens horaire, côtes volontairement élargies vers la mer (îles incluses).
const FRANCE_METROPOLE = [
  [51.20, 2.30], [51.10, 2.56], [50.95, 2.90], [50.80, 3.10], [50.72, 3.18], [50.62, 3.28],
  [50.50, 3.60], [50.38, 3.75], [50.30, 4.05], [50.12, 4.18], [49.98, 4.30], [50.05, 4.50],
  [50.12, 4.87], [49.90, 4.82], [49.75, 4.88], [49.55, 5.30], [49.54, 5.82], [49.47, 5.96],
  [49.47, 6.37], [49.20, 6.72], [49.15, 7.05], [49.05, 7.40], [49.03, 7.60], [49.05, 8.15],
  [48.97, 8.25], [48.58, 7.82], [48.30, 7.78], [47.90, 7.60], [47.60, 7.52], [47.50, 7.05],
  [47.38, 6.95], [47.06, 6.68], [46.75, 6.45], [46.49, 6.12], [46.15, 6.05], [46.20, 6.25],
  [46.40, 6.85], [45.92, 6.95], [45.65, 6.85], [45.45, 7.05], [45.20, 6.80], [44.93, 6.78],
  [44.40, 6.95], [44.15, 7.05], [44.09, 7.65], [43.78, 7.56], [43.60, 7.65], [43.60, 7.27],
  [43.45, 7.00], [43.15, 6.65], [42.95, 6.20], [43.10, 5.60], [43.15, 5.37], [43.30, 4.55],
  [43.30, 3.70], [42.65, 3.25], [42.43, 3.25], [42.47, 2.87], [42.40, 2.48], [42.43, 1.95],
  [42.55, 1.72], [42.65, 1.45], [42.60, 1.40], [42.70, 0.65], [42.80, 0.20], [42.75, -0.01],
  [42.79, -0.53], [43.16, -1.24], [43.37, -1.79], [43.45, -1.85], [44.20, -1.40], [44.65, -1.35],
  [45.55, -1.35], [45.95, -1.55], [46.25, -1.65], [46.50, -2.00], [47.00, -2.45], [47.30, -2.70],
  [47.35, -3.35], [47.70, -3.60], [47.75, -4.50], [48.00, -4.85], [48.55, -5.25], [48.50, -4.60],
  [48.80, -4.10], [48.88, -3.45], [48.85, -3.00], [48.75, -2.30], [48.70, -2.00], [48.65, -1.55],
  [48.85, -1.70], [49.40, -1.95], [49.75, -2.05], [49.85, -1.50], [49.80, -1.20], [49.40, -1.15],
  [49.35, -0.30], [49.60, 0.10], [50.05, 1.10], [50.10, 1.40], [50.40, 1.65], [50.75, 1.60],
  [51.05, 1.90],
];

const CORSE = [
  [43.05, 9.50], [42.60, 9.60], [42.00, 9.60], [41.60, 9.45], [41.30, 9.25], [41.30, 8.95],
  [41.55, 8.60], [42.10, 8.50], [42.40, 8.50], [42.65, 8.70], [43.05, 9.15],
];

const CONTOURS = [FRANCE_METROPOLE, CORSE];
// Rectangle englobant : une tuile hors de ce cadre n'est jamais téléchargée.
const CADRE = { sud: 41.2, nord: 51.3, ouest: -5.4, est: 9.8 };
const TAILLE = 256;

function tuileDansCadre(L, map, coords) {
  const z = coords.z;
  const nw = map.unproject([coords.x * TAILLE, coords.y * TAILLE], z);
  const se = map.unproject([(coords.x + 1) * TAILLE, (coords.y + 1) * TAILLE], z);
  return !(se.lat > CADRE.nord || nw.lat < CADRE.sud || se.lng < CADRE.ouest || nw.lng > CADRE.est);
}

/**
 * Couche Leaflet des noms de lieux limités à la France.
 * @param {string} urlSansEtiquettes URL des tuiles CARTO « voyager_nolabels » (avec éventuelle clé)
 * @returns {import('leaflet').GridLayer|null} null si le fond n'est pas CARTO (étiquettes déjà incluses)
 */
export function creerCoucheNomsFrance(L, map, urlSansEtiquettes) {
  if (!urlSansEtiquettes.includes('voyager_nolabels')) return null;
  const modele = urlSansEtiquettes.replace('voyager_nolabels', 'voyager_only_labels');

  let pane = map.getPane('nomsFrance');
  if (!pane) {
    pane = map.createPane('nomsFrance');
    pane.style.zIndex = '250'; // au-dessus du fond (200), sous les tracés et marqueurs
    pane.style.pointerEvents = 'none';
  }

  const projections = new Map(); // zoom → contours en pixels « monde »
  const contoursPx = (zoom) => {
    if (!projections.has(zoom)) {
      projections.set(zoom, CONTOURS.map((contour) => contour.map(([lat, lng]) => {
        const p = map.options.crs.latLngToPoint(L.latLng(lat, lng), zoom);
        return [p.x, p.y];
      })));
    }
    return projections.get(zoom);
  };

  const Couche = L.GridLayer.extend({
    createTile(coords, done) {
      const canvas = document.createElement('canvas');
      const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      canvas.width = TAILLE * ratio;
      canvas.height = TAILLE * ratio;
      if (!tuileDansCadre(L, map, coords)) {
        window.setTimeout(() => done(null, canvas), 0);
        return canvas;
      }
      const image = new Image();
      image.onload = () => {
        const ctx = canvas.getContext('2d');
        ctx.scale(ratio, ratio);
        ctx.drawImage(image, 0, 0, TAILLE, TAILLE);
        // On ne garde l'image qu'à l'intérieur du contour de la France.
        ctx.globalCompositeOperation = 'destination-in';
        ctx.beginPath();
        const ox = coords.x * TAILLE;
        const oy = coords.y * TAILLE;
        for (const contour of contoursPx(coords.z)) {
          contour.forEach(([x, y], index) => {
            if (index === 0) ctx.moveTo(x - ox, y - oy);
            else ctx.lineTo(x - ox, y - oy);
          });
          ctx.closePath();
        }
        ctx.fillStyle = '#000';
        ctx.fill();
        done(null, canvas);
      };
      image.onerror = () => done(null, canvas);
      image.src = L.Util.template(modele, {
        s: 'abcd'[(coords.x + coords.y) % 4],
        x: coords.x,
        y: coords.y,
        z: coords.z,
        r: ratio > 1 ? '@2x' : '',
      });
      return canvas;
    },
  });
  return new Couche({ pane: 'nomsFrance', tileSize: TAILLE, maxZoom: 19, minZoom: 3, updateWhenIdle: true, keepBuffer: 1 });
}

/**
 * Voile gris léger sur tout ce qui n'est pas la France : la France ressort plus claire que le
 * reste du monde. Polygone « monde » percé par le contour de la France (règle pair-impair).
 * Posé sous les étiquettes et les tracés, jamais cliquable.
 */
export function creerVoileHorsFrance(L, map) {
  let pane = map.getPane('voileHorsFrance');
  if (!pane) {
    pane = map.createPane('voileHorsFrance');
    pane.style.zIndex = '240'; // au-dessus du fond (200), sous les étiquettes (250) et les tracés (400)
    pane.style.pointerEvents = 'none';
  }
  // Le monde est répété à l'horizontale : le voile couvre aussi les copies de la carte.
  const monde = [[-85, -540], [-85, 540], [85, 540], [85, -540]];
  return L.polygon([monde, ...CONTOURS], {
    pane: 'voileHorsFrance',
    renderer: L.svg({ pane: 'voileHorsFrance' }),
    stroke: false,
    fillColor: '#3A3A3C',
    fillOpacity: 0.17,
    fillRule: 'evenodd',
    interactive: false,
    className: 'voile-hors-france',
  });
}
