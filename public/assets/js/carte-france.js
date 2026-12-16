import { CONTOUR_FRANCE } from './contour-france.js';

// France sur la carte : voile gris léger hors de France + noms des villes et des rues UNIQUEMENT en France.
// Une seule couche de tuiles canvas (mises en cache par Leaflet, aucun recalcul pendant les déplacements) :
// le fond de carte est sans étiquettes, les étiquettes CARTO (« only_labels ») sont téléchargées puis
// découpées avec le contour officiel de la France (métropole, Corse, îles côtières).

const ANNEAUX = CONTOUR_FRANCE.flat(); // [lat, lng][] ; le contour des trous (enclaves) est inclus
const CADRE = { sud: 41.2, nord: 51.3, ouest: -5.4, est: 9.8 }; // hors de ce cadre : aucune étiquette téléchargée
const TAILLE = 256;
const MARGE_COTE = 8; // px : un nom de ville côtière dépassant sur la mer n'est pas coupé
const VOILE = 'rgba(58, 58, 60, 0.17)';

/**
 * Contour projeté en pixels « monde » pour un niveau de zoom, simplifié (points distants d'au moins
 * 1 px) et mis en cache : le coût de projection n'est payé qu'une fois par zoom.
 */
function creerCacheContours(L, map) {
  const cache = new Map();
  return (zoom) => {
    if (cache.has(zoom)) return cache.get(zoom);
    const anneaux = [];
    for (const anneau of ANNEAUX) {
      const pts = [];
      let dernierX = -1e9;
      let dernierY = -1e9;
      let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
      for (let i = 0; i < anneau.length; i += 1) {
        const p = map.options.crs.latLngToPoint(L.latLng(anneau[i][0], anneau[i][1]), zoom);
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
        if (Math.abs(p.x - dernierX) >= 1 || Math.abs(p.y - dernierY) >= 1 || i === anneau.length - 1) {
          pts.push(p.x, p.y);
          dernierX = p.x;
          dernierY = p.y;
        }
      }
      // Anneau plus petit qu'un pixel : invisible à ce zoom.
      if (maxX - minX < 1 && maxY - minY < 1) continue;
      anneaux.push({ pts, minX, maxX, minY, maxY });
    }
    cache.set(zoom, anneaux);
    return anneaux;
  };
}

function tuileDansCadre(map, coords) {
  const nw = map.unproject([coords.x * TAILLE, coords.y * TAILLE], coords.z);
  const se = map.unproject([(coords.x + 1) * TAILLE, (coords.y + 1) * TAILLE], coords.z);
  return !(se.lat > CADRE.nord || nw.lat < CADRE.sud || se.lng < CADRE.ouest || nw.lng > CADRE.est);
}

function tracerAnneaux(ctx, anneaux, ox, oy, marge) {
  ctx.beginPath();
  let nb = 0;
  for (const a of anneaux) {
    if (a.maxX < ox - marge || a.minX > ox + TAILLE + marge || a.maxY < oy - marge || a.minY > oy + TAILLE + marge) continue;
    const { pts } = a;
    ctx.moveTo(pts[0] - ox, pts[1] - oy);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] - ox, pts[i + 1] - oy);
    ctx.closePath();
    nb += 1;
  }
  return nb;
}

/**
 * Couche Leaflet unique : voile hors France + noms de lieux limités à la France.
 * @param {string} urlSansEtiquettes URL des tuiles CARTO « voyager_nolabels » (avec éventuelle clé)
 *   ; sans ce fond, seul le voile est dessiné (les étiquettes sont déjà dans le fond).
 */
export function creerCoucheFrance(L, map, urlSansEtiquettes) {
  const avecNoms = String(urlSansEtiquettes).includes('voyager_nolabels');
  const modele = avecNoms ? urlSansEtiquettes.replace('voyager_nolabels', 'voyager_only_labels') : '';

  let pane = map.getPane('coucheFrance');
  if (!pane) {
    pane = map.createPane('coucheFrance');
    pane.style.zIndex = '250'; // au-dessus du fond (200), sous les tracés et marqueurs
    pane.style.pointerEvents = 'none';
  }
  const contoursPx = creerCacheContours(L, map);
  // Canvas de travail réutilisés (aucune allocation par tuile).
  const masque = document.createElement('canvas');
  const temp = document.createElement('canvas');

  const Couche = L.GridLayer.extend({
    createTile(coords, done) {
      const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      const canvas = document.createElement('canvas');
      canvas.width = TAILLE * ratio;
      canvas.height = TAILLE * ratio;
      const ox = coords.x * TAILLE;
      const oy = coords.y * TAILLE;
      const anneaux = contoursPx(coords.z);

      const voile = () => {
        const ctx = canvas.getContext('2d');
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        // Rectangle de la tuile + contours, règle pair-impair : seul le dehors de la France est teinté.
        tracerAnneaux(ctx, anneaux, ox, oy, 2);
        ctx.rect(0, 0, TAILLE, TAILLE);
        ctx.fillStyle = VOILE;
        ctx.fill('evenodd');
      };

      if (!avecNoms || !tuileDansCadre(map, coords)) {
        voile();
        window.setTimeout(() => done(null, canvas), 0);
        return canvas;
      }

      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        const taille = TAILLE * ratio;
        for (const c of [masque, temp]) {
          if (c.width !== taille) { c.width = taille; c.height = taille; }
        }
        // 1. Masque « France + marge côtière ».
        const mctx = masque.getContext('2d');
        mctx.setTransform(1, 0, 0, 1, 0, 0);
        mctx.clearRect(0, 0, taille, taille);
        mctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        if (tracerAnneaux(mctx, anneaux, ox, oy, MARGE_COTE) > 0) {
          mctx.fillStyle = '#000';
          mctx.fill('evenodd');
          mctx.strokeStyle = '#000';
          mctx.lineWidth = MARGE_COTE * 2;
          mctx.lineJoin = 'round';
          mctx.stroke();
        }
        // 2. Étiquettes découpées par le masque (masque vide = tuile entièrement hors de France).
        const tctx = temp.getContext('2d');
        tctx.setTransform(1, 0, 0, 1, 0, 0);
        tctx.globalCompositeOperation = 'source-over';
        tctx.clearRect(0, 0, taille, taille);
        tctx.drawImage(image, 0, 0, taille, taille);
        tctx.globalCompositeOperation = 'destination-in';
        tctx.drawImage(masque, 0, 0);
        // 3. Voile puis étiquettes sur la tuile finale.
        voile();
        const ctx = canvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(temp, 0, 0);
        done(null, canvas);
      };
      image.onerror = () => { voile(); done(null, canvas); };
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
  return new Couche({
    pane: 'coucheFrance', tileSize: TAILLE, maxZoom: 19, minZoom: 3,
    updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 1,
  });
}
