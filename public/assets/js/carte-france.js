import { CONTOUR_FRANCE } from './contour-france.js';

// Noms des villes et des rues (CARTO « only_labels ») affichés UNIQUEMENT sur la France.
// Le fond de carte est sans étiquettes ; cette couche télécharge les étiquettes et les découpe
// avec le contour officiel de la France (métropole, Corse et îles côtières) : ni Belgique, ni Espagne, etc.

// Contour officiel (côtes et frontières exactes) : voir contour-france.js.
const CONTOURS = CONTOUR_FRANCE.flat();

// Rectangle englobant : une tuile hors de ce cadre n'est jamais téléchargée.
const CADRE = { sud: 41.2, nord: 51.3, ouest: -5.4, est: 9.8 };
const TAILLE = 256;

/** Vrai si l'anneau (en pixels monde) touche la tuile (marge 16 px) : évite de tracer les anneaux lointains. */
function anneauVisible(contour, ox, oy) {
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (const [x, y] of contour) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return !(maxX < ox - 16 || minX > ox + TAILLE + 16 || maxY < oy - 16 || minY > oy + TAILLE + 16);
}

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
        // Masque dessiné à part (source-over), puis appliqué une seule fois : seule la France reste.
        // Une tuile sans aucun contour visible obtient un masque vide et est donc entièrement effacée.
        const masque = document.createElement('canvas');
        masque.width = canvas.width;
        masque.height = canvas.height;
        const mctx = masque.getContext('2d');
        mctx.scale(ratio, ratio);
        mctx.beginPath();
        const ox = coords.x * TAILLE;
        const oy = coords.y * TAILLE;
        for (const contour of contoursPx(coords.z)) {
          if (!anneauVisible(contour, ox, oy)) continue;
          contour.forEach(([x, y], index) => {
            if (index === 0) mctx.moveTo(x - ox, y - oy);
            else mctx.lineTo(x - ox, y - oy);
          });
          mctx.closePath();
        }
        mctx.fillStyle = '#000';
        mctx.fill('evenodd');
        // Marge de 8 px autour du contour : un nom de ville côtière dépassant sur la mer
        // n'est pas coupé (le voile gris, lui, suit exactement la côte).
        mctx.strokeStyle = '#000';
        mctx.lineWidth = 16;
        mctx.lineJoin = 'round';
        mctx.stroke();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(masque, 0, 0);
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
