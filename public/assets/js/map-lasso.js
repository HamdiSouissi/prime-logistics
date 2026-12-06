// V1.3.1 — Contrôleur de tracé lasso sur la carte Leaflet (partagé Répartition + Tournées types).
import { el } from './ui/dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Test point-dans-polygone (algorithme ray-casting). */
export function pointDansPolygone(lat, lng, polygone) {
  let dedans = false;
  for (let i = 0, j = polygone.length - 1; i < polygone.length; j = i++) {
    const xi = polygone[i][0];
    const yi = polygone[i][1];
    const xj = polygone[j][0];
    const yj = polygone[j][1];
    const coupe = ((yi > lng) !== (yj > lng))
      && (lat < ((xj - xi) * (lng - yi)) / ((yj - yi) || 1e-12) + xi);
    if (coupe) dedans = !dedans;
  }
  return dedans;
}

/**
 * Crée un contrôleur de tracé lasso sur la carte Leaflet.
 * @param {{ getMap: () => any, onPolygon: (poly: Array<[number, number]>) => void, onStateChange?: (actif: boolean) => void }} options
 */
export function creerControleurLasso({ getMap, onPolygon, onStateChange = null }) {
  let actif = false;
  let overlay = null;

  const onEchap = (event) => {
    if (event.key === 'Escape' && actif) {
      desactiver();
    }
  };

  function desactiver({ silent = false } = {}) {
    const etaitActif = actif;
    const carte = getMap?.();
    if (carte) {
      carte.dragging?.enable();
    }
    if (overlay) {
      overlay.remove();
      overlay = null;
    }
    window.removeEventListener('keydown', onEchap);
    actif = false;
    if (!silent && etaitActif) {
      onStateChange?.(false);
    }
  }

  function activer() {
    const carte = getMap?.();
    const container = carte?.getContainer?.();
    if (!carte || !container) return;

    if (actif) desactiver({ silent: true });
    actif = true;
    carte.dragging?.disable();
    window.addEventListener('keydown', onEchap);

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'rep-lasso-svg');
    const poly = document.createElementNS(SVG_NS, 'polygon');
    poly.setAttribute('class', 'rep-lasso-shape');
    svg.append(poly);

    const capsule = el('div', {
      className: 'lg rep-lasso-capsule',
      text: 'Entourez les points · Échap pour annuler',
    });

    const wrap = el('div', { className: 'rep-lasso-overlay' }, [svg, capsule]);
    container.append(wrap);
    overlay = wrap;

    let trace = [];
    let actifId = null;

    const majPoly = () => {
      poly.setAttribute('points', trace.map((p) => `${p.x},${p.y}`).join(' '));
    };

    const coord = (event) => {
      const r = wrap.getBoundingClientRect();
      return { x: event.clientX - r.left, y: event.clientY - r.top };
    };

    wrap.addEventListener('pointerdown', (event) => {
      if (event.button && event.button !== 0) return;
      event.preventDefault();
      actifId = event.pointerId;
      wrap.setPointerCapture?.(actifId);
      trace = [coord(event)];
      majPoly();
    });

    wrap.addEventListener('pointermove', (event) => {
      if (actifId !== event.pointerId) return;
      const pt = coord(event);
      const prev = trace[trace.length - 1];
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 4) {
        trace.push(pt);
        majPoly();
      }
    });

    const terminer = (event) => {
      if (actifId !== event.pointerId) return;
      actifId = null;
      if (trace.length >= 3 && window.L) {
        const polyLatLng = trace.map((p) => {
          const ll = carte.containerPointToLatLng(window.L.point(p.x, p.y));
          return [ll.lat, ll.lng];
        });
        onPolygon?.(polyLatLng);
      }
      desactiver();
    };

    wrap.addEventListener('pointerup', terminer);
    wrap.addEventListener('pointercancel', () => desactiver());

    onStateChange?.(true);
  }

  return {
    activer,
    desactiver,
    estActif: () => actif,
  };
}
