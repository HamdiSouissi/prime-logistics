// Flèches de direction le long des itinéraires (carte chauffeur et bureau).
// Calcul en pixels écran tous les 90 px, sans flèche à moins de 24 px d'un arrêt,
// masquées pendant zoomstart et recalculées uniquement sur zoomend ou changement de tracé.

const FLECHE_SVG = '<svg viewBox="0 0 14 14" width="14" height="14" style="display:block;transform:rotate(%DEG%deg)"><path d="M4 3l5 4-5 4" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function distPx(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Fonction pure : calcule les positions `{ x, y, angleDeg }` des flèches sur des
 * polylignes déjà projetées en pixels.
 */
export function calculerPositionsFleches(
  polylignesPx,
  arretsPx = [],
  { espacement = 90, debut = 45, margeArret = 24, maxFleches = 150 } = {}
) {
  const placer = (pas) => {
    const result = [];
    for (const poly of Array.isArray(polylignesPx) ? polylignesPx : []) {
      if (!Array.isArray(poly) || poly.length < 2) continue;
      let distDepuisDebut = 0;
      let prochain = debut;

      for (let i = 0; i < poly.length - 1; i += 1) {
        const p1 = poly[i];
        const p2 = poly[i + 1];
        const segLen = distPx(p1, p2);
        if (segLen < 1) continue;
        const angleDeg = Math.atan2(p2.y - p1.y, p2.x - p1.x) * (180 / Math.PI);

        while (prochain <= distDepuisDebut + segLen) {
          const t = (prochain - distDepuisDebut) / segLen;
          const x = p1.x + (p2.x - p1.x) * t;
          const y = p1.y + (p2.y - p1.y) * t;
          const tropPres = arretsPx.some((a) => Math.hypot(x - a.x, y - a.y) < margeArret);
          if (!tropPres) {
            result.push({ x, y, angleDeg: Math.round(angleDeg * 10) / 10 });
          }
          prochain += pas;
        }
        distDepuisDebut += segLen;
      }
    }
    return result;
  };

  let out = placer(espacement);
  if (out.length > maxFleches && maxFleches > 0) {
    const facteur = out.length / maxFleches;
    out = placer(Math.ceil(espacement * facteur * 1.05));
    if (out.length > maxFleches) out = out.slice(0, maxFleches);
  }
  return out;
}

/**
 * Crée une couche de flèches directionnelles sur une carte Leaflet (`routeArrows` pane).
 * @param {import('leaflet').Map} map
 */
export function creerCoucheFleches(map) {
  const L = globalThis.window?.L ?? globalThis.L;
  if (!map || !L) return { maj: () => {}, vider: () => {} };

  let pane = map.getPane?.('routeArrows');
  if (!pane && map.createPane) {
    pane = map.createPane('routeArrows');
  }
  if (pane) {
    pane.style.zIndex = '450';
    pane.style.pointerEvents = 'none';
  }

  const groupe = L.layerGroup().addTo(map);
  let derniersSegments = [];
  let derniersArrets = [];

  const dessiner = () => {
    groupe.clearLayers();
    if (!derniersSegments.length || !map.latLngToLayerPoint) return;

    const polylignesPx = derniersSegments
      .filter((s) => !s?.done && Array.isArray(s?.points) && s.points.length >= 2)
      .map((s) => s.points.map((pt) => map.latLngToLayerPoint(pt)));

    if (!polylignesPx.length) return;
    const arretsPx = derniersArrets
      .filter((pt) => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
      .map((pt) => map.latLngToLayerPoint(pt));

    const fleches = calculerPositionsFleches(polylignesPx, arretsPx);
    for (const f of fleches) {
      const latlng = map.layerPointToLatLng([f.x, f.y]);
      const html = FLECHE_SVG.replace('%DEG%', String(f.angleDeg));
      L.marker(latlng, {
        pane: 'routeArrows',
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'route-arrow-icon',
          iconSize: [14, 14],
          iconAnchor: [7, 7],
          html,
        }),
      }).addTo(groupe);
    }
  };

  map.on?.('zoomstart', () => {
    if (pane) pane.style.display = 'none';
  });
  map.on?.('zoomend', () => {
    if (pane) pane.style.display = '';
    dessiner();
  });

  return {
    maj(segments = [], arrets = []) {
      derniersSegments = Array.isArray(segments) ? segments : [];
      derniersArrets = Array.isArray(arrets) ? arrets : [];
      dessiner();
    },
    vider() {
      derniersSegments = [];
      derniersArrets = [];
      groupe.clearLayers();
    },
  };
}

const couchesParCarte = new WeakMap();

/** Retourne l'instance unique de couche flèches associée à cette carte Leaflet. */
export function obtenirCoucheFleches(map) {
  if (!map) return { maj: () => {}, vider: () => {} };
  let couche = couchesParCarte.get(map);
  if (!couche) {
    couche = creerCoucheFleches(map);
    couchesParCarte.set(map, couche);
  }
  return couche;
}
