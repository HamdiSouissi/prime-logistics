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
let lastScreen = '';
const stopMarkers = new Map();
// Les polylignes survivent aux rendus : setStyle() rend le fondu CSS de 300 ms possible.
const segmentLines = [];
const segmentKeys = [];
const haloLines = [];
const haloKeys = [];

function token(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

// fitBounds place le centre du marqueur sur le bord de la marge : il faut la demi-hauteur de l'icône.
const MARKER_EDGE = 18;
const TOP_INSET_FALLBACK = 96;

/** Bas réel des barres hautes : capsule d'installation et en-tête, y compris la barre en verre. */
function topCovered(mapRect) {
  const bars = [document.getElementById('app-header'), document.querySelector('#island-root .island')];
  const bottom = bars.reduce((max, node) => {
    if (!node || node.closest('[hidden]')) return max;
    const rect = node.getBoundingClientRect();
    return rect.height > 0 ? Math.max(max, rect.bottom - mapRect.top) : max;
  }, 0);
  return Math.round(bottom);
}

/** Marge de cadrage : bas réel des barres en haut, seule la partie visible du panneau en bas. */
function mapInsets() {
  const sheet = Array.from(document.querySelectorAll('.sheet'))
    .find((node) => !node.closest('[hidden]'));
  const mapRect = map?.getContainer().getBoundingClientRect();
  let covered = 0;

  const visibleHeight = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--sheet-visible-height')
  );

  if (sheet && mapRect) {
    const sheetRect = sheet.getBoundingClientRect();
    covered = Math.max(
      0,
      Math.min(mapRect.bottom, sheetRect.bottom) - Math.max(mapRect.top, sheetRect.top)
    );
  }

  if (Number.isFinite(visibleHeight) && visibleHeight > 0) {
    covered = Math.max(covered, Math.round(visibleHeight));
  }

  // Le marqueur dépasse aussi sous son centre : son icône doit rester au-dessus du panneau.
  covered += MARKER_EDGE;

  const top = mapRect ? topCovered(mapRect) + MARKER_EDGE : TOP_INSET_FALLBACK + MARKER_EDGE;
  map?.getContainer().setAttribute('data-top-inset', String(top));

  return {
    paddingTopLeft: [48, top],
    paddingBottomRight: [48, Math.round(covered)],
  };
}

/** Coordonnées d'un appui long sur la carte, pour poser un point sans géocodage. */
export function latLngFromPointer(event) {
  if (!map) return null;
  const point = map.mouseEventToContainerPoint(event);
  const latLng = map.containerPointToLatLng(point);
  return { lat: latLng.lat, lng: latLng.lng };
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
  // L'arrivée ou le retrait de la capsule change l'inset haut : recadrer sans attendre un changement d'écran.
  const islandRoot = document.getElementById('island-root');
  if (islandRoot) new MutationObserver(() => refreshMapInsets()).observe(islandRoot, { childList: true });
  return map;
}

function depotIcon() {
  const node = el('div', { className: 'marker-depot' }, [icon('home', 19)]);
  return L.divIcon({
    html: node.outerHTML,
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

/** Marqueur d'adresse : état visuel issu du DESIGN §4, sans dépendance au thème orange. */
function stopIcon(number, active, delay = 0, state = 'pending') {
  const className = `marker-stop marker-stop--${state}${active ? ' marker-stop--active' : ''}`;
  const node = el('div', { className });
  if (state === 'done') node.append(icon('check', 13));
  else if (state === 'failed') node.append(icon('close', 13));
  else if (state === 'skipped') node.append(el('span', { className: 'marker-stop__skip' }));
  else node.textContent = String(number);
  node.style.animationDelay = `${delay}ms`;
  return L.divIcon({
    html: node.outerHTML,
    className: '',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

function stopVisualState(stop, upcoming = false) {
  if (stop?.status === 'done') return 'done';
  if (stop?.status === 'skipped') return 'skipped';
  if (stop?.status === 'failed') return 'failed';
  if (stop?.needsCheck || stop?.status === 'to_verify'
    || (Array.isArray(stop?.candidates) && stop.candidates.length > 1)) return 'verify';
  return upcoming ? 'next' : 'pending';
}

function clearSegments() {
  segmentLines.splice(0).forEach((line) => { if (line) routeLayer.removeLayer(line); });
  haloLines.splice(0).forEach((line) => { if (line) routeLayer.removeLayer(line); });
  segmentKeys.length = 0;
  haloKeys.length = 0;
}

/** Tracé découpé : parcouru gris, en cours noir sur halo blanc, reste en pointillés. */
function drawSegments(plan, stops, tour, depot) {
  const styles = segmentStyles(plan, stops, tour, depot);

  styles.forEach((segment, index) => {
    const key = JSON.stringify(segment.points);
    let line = segmentLines[index];
    let halo = haloLines[index];

    if (segment.points.length < 2) {
      if (line) routeLayer.removeLayer(line);
      if (halo) routeLayer.removeLayer(halo);
      segmentLines[index] = undefined;
      segmentKeys[index] = undefined;
      haloLines[index] = undefined;
      haloKeys[index] = undefined;
      return;
    }

    if (segment.halo) {
      if (!halo) {
        halo = L.polyline(segment.points, {
          color: segment.halo,
          weight: segment.haloWeight,
          opacity: 1,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
          className: 'route-segment route-halo',
        }).addTo(routeLayer);
        halo.bringToBack();
        haloLines[index] = halo;
        haloKeys[index] = key;
      } else {
        if (haloKeys[index] !== key) {
          halo.setLatLngs(segment.points);
          haloKeys[index] = key;
        }
        halo.setStyle({ color: segment.halo, weight: segment.haloWeight, opacity: 1 });
      }
    } else if (halo) {
      routeLayer.removeLayer(halo);
      haloLines[index] = undefined;
      haloKeys[index] = undefined;
    }

    if (!line) {
      line = L.polyline(segment.points, {
        color: segment.color,
        weight: segment.weight,
        opacity: segment.opacity,
        dashArray: segment.dashArray ?? null,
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
    line.setStyle({
      color: segment.color,
      weight: segment.weight,
      opacity: segment.opacity,
      dashArray: segment.dashArray ?? null,
    });
  });

  for (let index = styles.length; index < segmentLines.length; index += 1) {
    if (segmentLines[index]) routeLayer.removeLayer(segmentLines[index]);
    if (haloLines[index]) routeLayer.removeLayer(haloLines[index]);
  }
  segmentLines.length = styles.length;
  segmentKeys.length = styles.length;
  haloLines.length = styles.length;
  haloKeys.length = styles.length;
}

/** Point bleu cerclé de blanc, distinct du dépôt noir et des arrêts rouges. */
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
      color: token('--color-user', '#007AFF'),
      weight: 1,
      opacity: 0.5,
      fillColor: token('--color-user', '#007AFF'),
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

  const liveSource = state.screen === 'live'
    ? state.liveTour
    : state.screen === 'summary'
      ? state.summaryTour
      : state.screen === 'history'
        ? state.historyDetail
        : null;
  const activePlan = historyTour?.plan
    ?? liveSource?.plan
    ?? state.tour;
  const planStops = Array.isArray(liveSource?.stops) ? liveSource.stops : [];
  const showPlan = ['tour', 'live', 'summary', 'history'].includes(state.screen)
    && Boolean(activePlan?.order?.length || activePlan?.legs?.length || activePlan?.geometry);
  const orderedStops = showPlan
    ? activePlan.order
      .map((id) => planStops.find((stop) => stop.id === id)
        ?? state.stops.find((stop) => stop.id === id)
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
    const active = state.highlightedStopId === stop.id;
    const visual = liveStop
      ? stopVisualState(liveStop, state.screen === 'live' && !active)
      : stopVisualState(stop, false);
    const marker = L.marker([stop.lat, stop.lng], {
      icon: stopIcon(index + 1, active, index * 40, visual),
      keyboard: false,
    }).addTo(markersLayer);
    stopMarkers.set(stop.id, marker);
    if (lastBounds) lastBounds.extend([stop.lat, stop.lng]);
    else lastBounds = L.latLngBounds([[stop.lat, stop.lng]]);
  });

  // Aperçu de l'adresse sélectionnée sur l'écran Ajouter : épingle rouge à halo.
  if (state.screen === 'add' && state.selectedResult !== null && state.selectedResult !== undefined) {
    const chosen = state.singleResults?.[state.selectedResult];
    const lng = chosen?.lng ?? chosen?.lon;
    if (chosen && Number.isFinite(chosen.lat) && Number.isFinite(lng)) {
      const preview = el('div', { className: 'marker-preview' }, [icon('pin', 20)]);
      L.marker([chosen.lat, lng], {
        icon: L.divIcon({
          html: preview.outerHTML,
          className: '',
          iconSize: [38, 46],
          iconAnchor: [19, 42],
        }),
        keyboard: false,
        zIndexOffset: 1000,
      }).addTo(markersLayer);
      lastBounds = lastBounds ?? L.latLngBounds([[chosen.lat, lng]]);
      lastBounds.extend([chosen.lat, lng]);
    }
  }

  if (showPlan && activePlan) {
    if (!activePlan.legs?.length && activePlan.geometry?.coordinates?.length) {
      // Repli : un plan sans jambes détaillées trace la géométrie globale en noir.
      drawSegments({ legs: [{ from: 'depot', to: 'depot', geometry: { coordinates: activePlan.geometry.coordinates } }] },
        orderedStops, tourForSegments, depot);
    } else {
      drawSegments(activePlan, orderedStops, tourForSegments, depot);
    }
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
  const fitKey = `${state.screen}:${state.fitToken}:${state.stops.length}:${archiveTour?.id ?? ''}:${insets.paddingTopLeft[1]}:${insets.paddingBottomRight[1]}`;
  const screenChanged = lastScreen !== state.screen;
  if (lastBounds && (fitKey !== lastFitKey || screenChanged)) {
    lastFitKey = fitKey;
    map.fitBounds(lastBounds, { ...insets, maxZoom: 15, animate: true });
  } else if (!lastBounds && (fitKey !== lastFitKey || screenChanged)) {
    // Aucun point : recentrage sur Paris plutôt qu'une carte vide.
    lastFitKey = fitKey;
    map.setView([48.8566, 2.3522], 11, { ...insets, animate: false });
  }

  lastScreen = state.screen;

  // À l'entrée d'un écran, le surlignage ne doit pas écraser le cadrage de la tournée
  // en centrant le marqueur sous le panneau : le recentrage manuel reste disponible.
  if (state.highlightedStopId && !screenChanged) {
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
