import { CONTOUR_FRANCE } from './contour-france.js';

// France sur la carte : voile gris léger hors de France + noms des villes et des rues UNIQUEMENT en France.
// Une seule couche de tuiles canvas (mises en cache par Leaflet, aucun recalcul pendant les déplacements) :
// le fond de carte est sans étiquettes, les étiquettes CARTO (« only_labels ») sont téléchargées puis
// découpées avec le contour officiel de la France (métropole, Corse, îles côtières).

const ANNEAUX = CONTOUR_FRANCE.flat(); // [lat, lng][] ; le contour des trous (enclaves) est inclus
const CADRE = { sud: 41.2, nord: 51.3, ouest: -5.4, est: 9.8 }; // hors de ce cadre : aucune étiquette téléchargée
const TAILLE = 256;
const PADDING = 0.3; // part de l'écran dessinée en plus de chaque côté (évite les bords vides pendant un déplacement)
const MAX_IMAGES = 140; // tuiles d'étiquettes gardées en mémoire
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

function tracerAnneaux(ctx, anneaux, ox, oy, largeur, hauteur, marge) {
  ctx.beginPath();
  let nb = 0;
  for (const a of anneaux) {
    if (a.maxX < ox - marge || a.minX > ox + largeur + marge || a.maxY < oy - marge || a.minY > oy + hauteur + marge) continue;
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
 * Un SEUL canvas couvre l'écran (plus une marge) et n'est redessiné qu'à la fin d'un déplacement ou
 * d'un zoom : pendant le glissement, il se déplace comme le reste de la carte, sans aucun recalcul.
 * Un seul calque de plus pour le navigateur (au lieu d'une cinquantaine de tuiles), ce qui compte
 * surtout sous les fenêtres floutées du bureau.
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
  const images = new Map(); // clé « z/x/y@r » → { img, ok } (ordre d'insertion = ancienneté)
  const masque = document.createElement('canvas');
  const noms = document.createElement('canvas');

  const Couche = L.Layer.extend({
    onAdd() {
      this._canvas = L.DomUtil.create('canvas', 'leaflet-zoom-animated');
      this._canvas.style.pointerEvents = 'none';
      pane.appendChild(this._canvas);
      this._mettreAJour();
    },
    onRemove() {
      L.DomUtil.remove(this._canvas);
      cancelAnimationFrame(this._raf);
    },
    getEvents() {
      return { moveend: this._mettreAJour, zoomanim: this._animerZoom };
    },
    _animerZoom(e) {
      if (!this._haut) return;
      const echelle = map.getZoomScale(e.zoom, this._zoom);
      const decalage = map._latLngToNewLayerPoint(this._haut, e.zoom, e.center);
      L.DomUtil.setTransform(this._canvas, decalage, echelle);
    },
    _mettreAJour() {
      const taille = map.getSize();
      const min = map.containerPointToLayerPoint(taille.multiplyBy(-PADDING)).round();
      const dim = taille.multiplyBy(1 + PADDING * 2).round();
      this._ratio = Math.max(1, Math.min(1.5, window.devicePixelRatio || 1));
      this._zoom = map.getZoom();
      this._haut = map.layerPointToLatLng(min);
      this._largeur = dim.x;
      this._hauteur = dim.y;
      const o = map.getPixelOrigin();
      this._ox = min.x + o.x;
      this._oy = min.y + o.y;
      const c = this._canvas;
      c.width = Math.round(dim.x * this._ratio);
      c.height = Math.round(dim.y * this._ratio);
      c.style.width = `${dim.x}px`;
      c.style.height = `${dim.y}px`;
      L.DomUtil.setPosition(c, min);
      this._dessiner();
      if (avecNoms) this._chargerTuiles();
    },
    _planifier() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; this._dessiner(); });
    },
    _zoomTuiles() {
      return Math.max(0, Math.round(this._zoom));
    },
    /** Tuiles d'étiquettes à afficher : celles qui touchent l'écran élargi ET le cadre de la France. */
    _listeTuiles() {
      const zt = this._zoomTuiles();
      const echelle = map.getZoomScale(this._zoom, zt); // 1 si le zoom est entier
      const tailleMonde = TAILLE * echelle;
      const nbTuiles = 2 ** zt;
      const crs = map.options.crs;
      const nw = crs.latLngToPoint(L.latLng(CADRE.nord, CADRE.ouest), this._zoom);
      const se = crs.latLngToPoint(L.latLng(CADRE.sud, CADRE.est), this._zoom);
      const x0 = Math.max(this._ox, nw.x);
      const x1 = Math.min(this._ox + this._largeur, se.x);
      const y0 = Math.max(this._oy, nw.y);
      const y1 = Math.min(this._oy + this._hauteur, se.y);
      const liste = [];
      if (x1 <= x0 || y1 <= y0) return liste;
      for (let ty = Math.floor(y0 / tailleMonde); ty <= Math.floor((y1 - 1) / tailleMonde); ty += 1) {
        if (ty < 0 || ty >= nbTuiles) continue;
        for (let tx = Math.floor(x0 / tailleMonde); tx <= Math.floor((x1 - 1) / tailleMonde); tx += 1) {
          liste.push({ zt, tx, ty, px: tx * tailleMonde, py: ty * tailleMonde, taille: tailleMonde, x: ((tx % nbTuiles) + nbTuiles) % nbTuiles });
        }
      }
      return liste;
    },
    _chargerTuiles() {
      const r2 = this._ratio > 1 ? '@2x' : '';
      for (const t of this._listeTuiles()) {
        const cle = `${t.zt}/${t.x}/${t.ty}${r2}`;
        const existante = images.get(cle);
        if (existante) { images.delete(cle); images.set(cle, existante); continue; } // rafraîchit l'ancienneté
        const img = new Image();
        img.decoding = 'async';
        const entree = { img, ok: false };
        img.onload = () => { entree.ok = true; this._planifier(); };
        img.onerror = () => { images.delete(cle); };
        img.src = L.Util.template(modele, { s: 'abcd'[(t.x + t.ty) % 4], x: t.x, y: t.ty, z: t.zt, r: r2 });
        images.set(cle, entree);
      }
      while (images.size > MAX_IMAGES) images.delete(images.keys().next().value);
    },
    _dessiner() {
      const canvas = this._canvas;
      if (!canvas || !this._largeur) return;
      const ratio = this._ratio;
      const ctx = canvas.getContext('2d');
      const anneaux = contoursPx(this._zoom);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

      if (avecNoms) {
        // Étiquettes : tuiles chargées, découpées par le masque « France + marge côtière ».
        for (const c of [masque, noms]) {
          if (c.width !== canvas.width || c.height !== canvas.height) { c.width = canvas.width; c.height = canvas.height; }
        }
        const nctx = noms.getContext('2d');
        nctx.setTransform(1, 0, 0, 1, 0, 0);
        nctx.globalCompositeOperation = 'source-over';
        nctx.clearRect(0, 0, noms.width, noms.height);
        nctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        const r2 = ratio > 1 ? '@2x' : '';
        let dessine = false;
        for (const t of this._listeTuiles()) {
          const e = images.get(`${t.zt}/${t.x}/${t.ty}${r2}`);
          if (!e || !e.ok) continue;
          nctx.drawImage(e.img, t.px - this._ox, t.py - this._oy, t.taille + 0.5, t.taille + 0.5);
          dessine = true;
        }
        if (dessine) {
          const mctx = masque.getContext('2d');
          mctx.setTransform(1, 0, 0, 1, 0, 0);
          mctx.clearRect(0, 0, masque.width, masque.height);
          mctx.setTransform(ratio, 0, 0, ratio, 0, 0);
          if (tracerAnneaux(mctx, anneaux, this._ox, this._oy, this._largeur, this._hauteur, MARGE_COTE) > 0) {
            mctx.fillStyle = '#000';
            mctx.fill('evenodd');
            mctx.strokeStyle = '#000';
            mctx.lineWidth = MARGE_COTE * 2;
            mctx.lineJoin = 'round';
            mctx.stroke();
          }
          nctx.setTransform(1, 0, 0, 1, 0, 0);
          nctx.globalCompositeOperation = 'destination-in';
          nctx.drawImage(masque, 0, 0);
          nctx.globalCompositeOperation = 'source-over';
        } else {
          nctx.setTransform(1, 0, 0, 1, 0, 0);
          nctx.clearRect(0, 0, noms.width, noms.height);
        }
      }

      // Voile : rectangle de l'écran + contours, règle pair-impair → seul le dehors de la France est teinté.
      tracerAnneaux(ctx, anneaux, this._ox, this._oy, this._largeur, this._hauteur, 2);
      ctx.rect(0, 0, this._largeur, this._hauteur);
      ctx.fillStyle = VOILE;
      ctx.fill('evenodd');
      if (avecNoms) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(noms, 0, 0);
      }
    },
  });
  return new Couche();
}
