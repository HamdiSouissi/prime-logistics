import { el, icon } from './ui/dom.js';
import { pointsOf, segmentStyles } from './route-style.js';

let map = null;
let markersLayer = null;
let routeLayer = null;
let userLayer = null;
let userMarker = null;
let accuracyCircle = null;
let lastBounds = null;
let lastFitKey = '';
const stopMarkers = new Map();
// Les polylignes survivent aux rendus : setStyle() rend le fondu CSS de 300 ms possible.
const segmentLines = [];
const segmentKeys = [];

function accentColor() {
  return getComputedStyle(document.documentElement)
    .getPropertyValue('--color-accent')
    .trim() || '#FF4F00';
}

/** Marge de cadrage : en-tête en haut, seule la partie visible du panneau en bas. */
function mapInsets() {
  const sheet = Array.from(document.querySelectorAll('.sheet'))
    .find((node) => !node.closest('[hidden]'));
  const mapRect = map?.getContainer().getBoundingClientRect();
  let covered = 0;

  if (sheet && mapRect) {
    const sheetRect = sheet.getBoundingClientRect();
    covered = Math.max(
      0,
      Math.min(mapRect.bottom, sheetRect.bottom) - Math.max(mapRect.top, sheetRect.top)
    );
  }

  return {
    paddingTopLeft: [48, 96],
    paddingBottomRight: [48, Math.round(covered + 24)],
  };
}

/** Recalcule les marges après un changement de cran et recadre si une zone est connue. */
export function refreshMapInsets() {
  if (!map) return;
  map.invalidateSize({ animate: false, pan: false });
  if (lastBounds) fitCurrentBounds();
}

/** Initialise la carte avec le fond configuré par PHP (CARTO avec clé, sinon OSM). */
export function initMap(dataset) {
  const tilesUrl = dataset.tilesUrl || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const attribution = dataset.attribution || '© OpenStreetMap contributors';

  map = L.map('map', {
    zoomControl: false,
    attributionControl: true,
    minZoom: 3,
    maxZoom: 19,
  }).setView([46.6, 2.4], 5);

  L.tileLayer(tilesUrl, {
    attribution,
    maxZoom: 19,
    subdomains: tilesUrl.includes('{s}') ? 'abcd' : '',
    crossOrigin: true,
  }).addTo(map);

  markersLayer = L.layerGroup().addTo(map);
  routeLayer = L.layerGroup().addTo(map);
  // Couche séparée : le marqueur GPS survit aux redessins liés aux adresses.
  userLayer = L.layerGroup().addTo(map);

  window.addEventListener('resize', () => map?.invalidateSize());
  return map;
}

function depotIcon() {
  const node = el('div', { className: 'marker-depot' }, [icon('home', 20)]);
  return L.divIcon({
    html: node.outerHTML,
    className: '',
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

function stopIcon(number, active, delay = 0, state = 'pending') {
  const className = `marker-stop marker-stop--${state}${active ? ' marker-stop--active' : ''}`;
  const node = el('div', { className });
  if (state === 'done') node.append(icon('check', 13));
  else if (state === 'failed') node.append(icon('close', 13));
  else node.textContent = String(number);
  node.style.animationDelay = `${delay}ms`;
  return L.divIcon({
    html: node.outerHTML,
    className: '',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

function stopVisualState(stop) {
  if (stop?.status === 'done') return 'done';
  if (stop?.status === 'failed') return 'failed';
  return 'pending';
}

function clearSegments() {
  segmentLines.splice(0).forEach((line) => routeLayer.removeLayer(line));
  segmentKeys.length = 0;
}

/** Tracé découpé : vert parcouru, bleu en cours, orange restant, retour au dépôt inclus. */
function drawSegments(plan, stops, tour, depot) {
  const styles = segmentStyles(plan, stops, tour, depot);

  styles.forEach((segment, index) => {
    const key = JSON.stringify(segment.points);
    let line = segmentLines[index];

    if (segment.points.length < 2) {
      if (line) routeLayer.removeLayer(line);
      segmentLines[index] = undefined;
      segmentKeys[index] = undefined;
      return;
    }

    if (!line) {
      line = L.polyline(segment.points, {
        color: segment.color,
        weight: segment.weight,
        opacity: segment.opacity,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
        className: 'route-segment',
      }).addTo(routeLayer);
      segmentLines[index] = line;
      segmentKeys[index] = key;
      return;
    }

    if (segmentKeys[index] !== key) {
      line.setLatLngs(segment.points);
      segmentKeys[index] = key;
    }
    // setStyle modifie les attributs SVG existants : la transition CSS de 300 ms s'applique.
    line.setStyle({ color: segment.color, weight: segment.weight, opacity: segment.opacity });
  });

  for (let index = styles.length; index < segmentLines.length; index += 1) {
    if (segmentLines[index]) routeLayer.removeLayer(segmentLines[index]);
  }
  segmentLines.length = styles.length;
  segmentKeys.length = styles.length;
}

/** Point bleu cerclé de blanc, distinct du dépôt noir et des arrêts orange. */
function locationIcon() {
  const node = el('div', { className: 'marker-location', attrs: { 'aria-hidden': 'true' } });
  return L.divIcon({
    html: node.outerHTML,
    className: '',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

/** Place ou déplace la position courante ; aucun appel réseau ni écriture locale ici. */
export function setUserLocation(position) {
  if (!map || !userLayer) return;
  if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lng)) return;

  const point = [position.lat, position.lng];
  const radius = Number.isFinite(position.accuracy) ? position.accuracy : 10;

  if (!accuracyCircle) {
    accuracyCircle = L.circle(point, {
      radius,
      color: '#2563EB',
      weight: 1,
      opacity: 0.5,
      fillColor: '#2563EB',
      fillOpacity: 0.12,
      interactive: false,
    }).addTo(userLayer);
  } else {
    accuracyCircle.setLatLng(point).setRadius(radius);
  }

  if (!userMarker) {
    userMarker = L.marker(point, {
      icon: locationIcon(),
      keyboard: false,
      zIndexOffset: 400,
    }).addTo(userLayer);
  } else {
    userMarker.setLatLng(point);
  }
}

/** Recentrage sur la position courante, décalée au centre de la carte réellement visible. */
export function centerOnUser() {
  if (!map || !userMarker) return false;
  const zoom = 14;
  const insets = mapInsets();
  const projected = map.project(userMarker.getLatLng(), zoom);
  const shiftX = (insets.paddingBottomRight[0] - insets.paddingTopLeft[0]) / 2;
  const shiftY = (insets.paddingBottomRight[1] - insets.paddingTopLeft[1]) / 2;
  const center = map.unproject(L.point(projected.x + shiftX, projected.y + shiftY), zoom);
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  map.setView(center, zoom, {
    animate: smooth,
    duration: smooth ? 0.6 : 0,
  });
  return true;
}

function drawRoute(geometry) {
  if (!geometry?.coordinates?.length) return;

  const points = geometry.coordinates
    .filter((pair) => Array.isArray(pair) && pair.length === 2)
    .map(([lng, lat]) => [lat, lng]);
  if (points.length < 2) return;

  L.polyline(points, {
    color: '#FFFFFF',
    weight: 11,
    opacity: 1,
    lineCap: 'round',
    lineJoin: 'round',
    interactive: false,
  }).addTo(routeLayer);

  const line = L.polyline(points, {
    color: accentColor(),
    weight: 5,
    opacity: 1,
    lineCap: 'round',
    lineJoin: 'round',
    interactive: false,
  }).addTo(routeLayer);

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  requestAnimationFrame(() => {
    const path = line.getElement();
    if (!path || typeof path.getTotalLength !== 'function') return;
    path.style.setProperty('--route-length', String(Math.ceil(path.getTotalLength())));
    path.classList.add('route-line--draw');
  });
}

/** Redessine marqueurs et tracé selon l'écran courant. */
export function renderMap(state) {
  if (!map) return;

  markersLayer.clearLayers();
  stopMarkers.clear();
  lastBounds = null;

  const historyTour = state.screen === 'history' ? state.historyDetail : null;
  const archiveTour = historyTour ?? state.summaryTour;
  const depot = archiveTour?.depot ?? state.depot;
  const depotLng = depot?.lng ?? depot?.lon;
  if (depot && Number.isFinite(depot.lat) && Number.isFinite(depotLng)) {
    const depotPoint = [depot.lat, depotLng];
    L.marker(depotPoint, { icon: depotIcon(), keyboard: false }).addTo(markersLayer);
    lastBounds = L.latLngBounds([depotPoint]);
  }

  const activePlan = historyTour?.plan
    ?? (state.screen === 'live' ? state.liveTour?.plan
      : state.screen === 'summary' ? state.summaryTour?.plan
        : state.tour);
  const showPlan = ['tour', 'live', 'summary', 'history'].includes(state.screen) && activePlan?.order?.length;
  const orderedStops = showPlan
    ? activePlan.order
      .map((id) => state.stops.find((stop) => stop.id === id)
        ?? archiveTour?.stops.find((stop) => stop.id === id))
      .filter(Boolean)
      .map((stop) => (Number.isFinite(stop.lng) ? stop : { ...stop, lng: stop.lon }))
    : state.stops;
  const tourForSegments = state.screen === 'live'
    ? state.liveTour
    : state.screen === 'summary' || state.screen === 'history' ? archiveTour : null;
  const statusStops = Array.isArray(tourForSegments?.stops) ? tourForSegments.stops : [];

  orderedStops.forEach((stop, index) => {
    if (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) return;
    const liveStop = statusStops.find((item) => item.id === stop.id);
    const visual = liveStop ? stopVisualState(liveStop) : 'pending';
    const marker = L.marker([stop.lat, stop.lng], {
      icon: stopIcon(index + 1, state.highlightedStopId === stop.id, index * 40, visual),
      keyboard: false,
    }).addTo(markersLayer);
    stopMarkers.set(stop.id, marker);
    if (lastBounds) lastBounds.extend([stop.lat, stop.lng]);
    else lastBounds = L.latLngBounds([[stop.lat, stop.lng]]);
  });

  if (showPlan && activePlan) {
    drawSegments(activePlan, orderedStops, tourForSegments, depot);
    if (activePlan.geometry?.coordinates?.length) {
      const points = activePlan.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const routeBounds = L.latLngBounds(points);
      if (!lastBounds) lastBounds = routeBounds;
      else lastBounds.extend(routeBounds);
    }
  } else {
    clearSegments();
  }

  const insets = mapInsets();
  const fitKey = `${state.screen}:${state.fitToken}:${state.stops.length}:${archiveTour?.id ?? ''}:${insets.paddingBottomRight[1]}`;
  if (lastBounds && fitKey !== lastFitKey) {
    lastFitKey = fitKey;
    map.fitBounds(lastBounds, { ...insets, maxZoom: 15, animate: true });
  }

  if (state.highlightedStopId) {
    const marker = stopMarkers.get(state.highlightedStopId);
    if (marker) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      map.panTo(marker.getLatLng(), { animate: smooth, duration: smooth ? 0.5 : 0 });
    }
  }
}

/** Recentrage manuel demandé par le bouton flottant, avec un glissement doux. */
export function fitCurrentBounds() {
  if (!lastBounds || !map) return;
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  map.fitBounds(lastBounds, {
    ...mapInsets(),
    maxZoom: 15,
    animate: smooth,
    duration: smooth ? 0.6 : 0,
  });
}
