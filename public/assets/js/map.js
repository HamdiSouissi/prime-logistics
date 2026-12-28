import { el, icon } from './ui/dom.js';
import { getEntreprise } from './auth.js';
import { apiRequest } from './api.js';
import {
  cheminRoutier, demanderTracesRoutiers, reessayerTraces, statutTraces,
  surTracesRoutiers, tronconRoutier, tronconsRoutiers,
} from './road-routes.js';
import { obtenirCoucheFleches } from './route-arrows.js';
import { creerMarqueurArret } from './map-stop-marker.js';
import { attacherPopupArret, chargerInfosJour, dateAujourdhuiIso } from './map-stop-popup.js';
import { pointsOf, segmentStyles } from './route-style.js';

const MAP_TILES_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}{r}.png';
const MAP_TILES_ATTRIBUTION = '© OpenStreetMap © CARTO';

let map = null;
let sharedTileLayer = null;
let trafficTileLayer = null;
let trafficLayerActif = false;
let trafficRefreshTimer = 0;
let trafficIndisponibleCb = null;
let trafficProbeEnCours = false;
let markersLayer = null;
let routeLayer = null;
let userLayer = null;
let bureauLiveLayer = null;
let repartitionLayer = null;
let tourTypePickerLayer = null;
let provisionalLayer = null;
let userMarker = null;
let accuracyCircle = null;
let lastBounds = null;
let lastDepotPoint = null;
let lastFitKey = '';
let lastScreen = '';
let homeRoute = null;
let lastUserPosition = null;
const stopMarkers = new Map();
// Les polylignes survivent aux rendus : setStyle() rend le fondu CSS de 300 ms possible.
const segmentLines = [];
const segmentKeys = [];
const haloLines = [];
const haloKeys = [];
let traceCapsuleDismiss = null;
let traceCapsuleMode = null;
let followUser = false;
let programmaticMove = false;
let programmaticTimer = 0;
// V1.29 : après un glisser/zoom manuel, plus de recadrage automatique jusqu'au
// prochain changement de fitToken ou d'écran, ou un appui sur « Recentrer ».
let cadrageBloqueParUtilisateur = false;

// Ordinateur admin/dispatcher : la carte est cadrée UNE fois à 100 km autour du dépôt puis ne bouge
// plus toute seule (ni au clic sur le Dock, ni à l'ouverture d'une fenêtre). L'utilisateur la déplace
// à la main ; « Tout voir » la ramène sur le dépôt.
const RAYON_VUE_BUREAU_M = 15000;
let vueBureauFixee = false;

/** Vrai quand la carte du bureau ordinateur est figée : aucun recadrage automatique ne doit s'exécuter. */
export function vueBureauGelee() {
  return vueBureauFixee && estBureauOrdinateur();
}

// Garde-fou : tant que la vue est figée, tout déplacement automatique de la carte (setView, fitBounds,
// flyTo…) est ignoré. Seuls passent un geste sur la carte (glisser, molette, boutons, clavier) et les
// actions manuelles encadrées par autoriserMouvement().
let mouvementAutorise = 0;
let dernierGesteCarte = 0;
const DUREE_GESTE_MS = 1500;
const METHODES_DEPLACEMENT = ['setView', 'fitBounds', 'flyTo', 'flyToBounds', 'panTo', 'panBy', 'setZoom', 'setZoomAround', 'fitWorld'];

/** Exécute un déplacement voulu par l'utilisateur (bouton, menu) même si la vue est figée. */
export function autoriserMouvement(action) {
  mouvementAutorise += 1;
  try { return action(); } finally { mouvementAutorise -= 1; }
}

function installerGardeFouCarte(carte) {
  const conteneur = carte.getContainer();
  const geste = () => { dernierGesteCarte = Date.now(); };
  ['pointerdown', 'pointerup', 'wheel', 'keydown', 'touchstart', 'touchend', 'dblclick'].forEach((nom) => {
    conteneur.addEventListener(nom, geste, { capture: true, passive: true });
  });
  METHODES_DEPLACEMENT.forEach((nom) => {
    const original = carte[nom];
    if (typeof original !== 'function') return;
    carte[nom] = function deplacementGarde(...args) {
      const bloque = vueBureauGelee() && mouvementAutorise === 0 && Date.now() - dernierGesteCarte > DUREE_GESTE_MS;
      if (bloque) return this;
      return original.apply(this, args);
    };
  });
}

/** Dépôt de l'entreprise (réglages), sinon dépôt de l'état. */
function depotVueBureau(state) {
  const r = getEntreprise()?.reglages ?? null;
  if (Number.isFinite(r?.depotLat) && Number.isFinite(r?.depotLng)) return L.latLng(r.depotLat, r.depotLng);
  const d = state?.depot;
  const lng = d?.lng ?? d?.lon;
  if (Number.isFinite(d?.lat) && Number.isFinite(lng)) return L.latLng(d.lat, lng);
  return null;
}

/** Bureau ordinateur : premier cadrage à 100 km autour du dépôt, depuis N'IMPORTE QUEL écran (toutes les
 *  pages partagent alors la même vue, celle de Points / Tournées / Planning), puis la vue reste figée. */
function figerVueBureauSiBesoin(state) {
  if (vueBureauFixee || !estBureauOrdinateur()) return;
  const centre = depotVueBureau(state);
  if (centre && cadrerRayonDepot(centre)) vueBureauFixee = true;
}

/** Cadre un disque de 100 km de rayon autour du dépôt (sans animation). */
function cadrerRayonDepot(centre, animer = false) {
  const taille = map.getSize();
  if (!taille.x || !taille.y) return false; // carte pas encore dimensionnée : on réessaiera
  mouvementProgramme(() => autoriserMouvement(() => map.fitBounds(centre.toBounds(RAYON_VUE_BUREAU_M * 2), {
    animate: animer && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    duration: 0.5,
    padding: [0, 0],
  })));
  return true;
}
let dernierFitTokenVvu = null;
let dernierSurlignageVvu = null;
// Marges hautes/basses au dernier cadrage — pour le recadrage unique anti-rebond.
let dernierCadrageHaut = null;
let dernierCadrageBas = null;
let timerRecadrageMarges = 0;

function token(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

// fitBounds place le centre du marqueur sur le bord de la marge : il faut la demi-hauteur de l'icône.
const MARKER_EDGE = 18;
const TOP_INSET_FALLBACK = 96;

/** Bas réel des barres hautes : capsule d'installation et en-tête, y compris la barre en verre.
 *  V1.29 : les notifications temporaires (#island-root .island) ne sont plus comptées —
 *  leur arrivée et leur départ recadraient la carte à chaque fois. */
function topCovered(mapRect) {
  const bars = [document.getElementById('app-header')];
  const bottom = bars.reduce((max, node) => {
    if (!node || node.closest('[hidden]')) return max;
    const rect = node.getBoundingClientRect();
    return rect.height > 0 ? Math.max(max, rect.bottom - mapRect.top) : max;
  }, 0);
  return Math.round(bottom);
}

function bodyHasClass(cls) {
  return typeof document !== 'undefined'
    && typeof document.body?.classList?.contains === 'function'
    && document.body.classList.contains(cls);
}

/** Ordinateur : la fenêtre du bureau flotte (déplaçable) ; on cadre la carte dans la plus grande zone libre à côté. */
const BUREAU_DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 600px)';
function estBureauOrdinateur() {
  return bodyHasClass('role-bureau')
    && Boolean(window.matchMedia?.(BUREAU_DESKTOP_QUERY)?.matches);
}

export function insetsFenetreBureau(mapRect, winEl, top = 60) {
  if (!mapRect || !winEl || winEl.hidden || winEl.classList.contains('lg-win-cache')) {
    return { paddingTopLeft: [60, top], paddingBottomRight: [60, 130] };
  }
  const winRect = winEl.getBoundingClientRect();
  if (winRect.width <= 0 || winRect.width > mapRect.width * 0.75) {
    return { paddingTopLeft: [60, top], paddingBottomRight: [60, 130] };
  }
  const libreGauche = winRect.left - mapRect.left;
  const libreDroite = mapRect.right - winRect.right;
  if (libreDroite >= libreGauche) {
    return { paddingTopLeft: [Math.round(winRect.right - mapRect.left) + 40, top], paddingBottomRight: [40, 130] };
  }
  return { paddingTopLeft: [40, top], paddingBottomRight: [Math.round(mapRect.right - winRect.left) + 40, 130] };
}

function fenetreBureauVisible() {
  return document.querySelector('#bureau-root > .win:not([hidden]):not(.lg-anim-exit)');
}

// Points enregistrés de l'entreprise (places.list), affichés par défaut sur la carte du bureau.
let placesLayer = null;
let placesCache = null;
let placesChargeLe = 0;
let placesEnCours = null;
let afficherArchivesCarte = false;
let afficherPointsCarte = true;
let afficherTracesCarte = true;

function placeIcon(archive = false) {
  return L.divIcon({
    html: `<div class="${archive ? 'marker-place--archived' : 'marker-place'}" aria-hidden="true"></div>`,
    className: '',
    iconSize: archive ? [10, 10] : [14, 14],
    iconAnchor: archive ? [5, 5] : [7, 7],
  });
}

/** Indique si les points archivés sont affichés sur la carte du bureau (désactivé par défaut). */
export function getAfficherArchivesCarte() {
  return afficherArchivesCarte;
}

function appliquerVisibiliteTrace(layer) {
  if (!layer || typeof L === 'undefined' || !(layer instanceof L.Polyline)) return;
  const appliquer = () => {
    const node = layer.getElement?.() ?? layer._path;
    if (node) {
      node.style.display = afficherTracesCarte || !bodyHasClass('role-bureau') ? '' : 'none';
    }
  };
  appliquer();
  layer.once?.('add', appliquer);
}

/** Active ou masque les points enregistrés et les tracés des tournées sur la carte du bureau. */
export function setAffichageCarte({ points, traces } = {}) {
  if (typeof points === 'boolean') afficherPointsCarte = points;
  if (typeof traces === 'boolean') afficherTracesCarte = traces;
  const estBureau = bodyHasClass('role-bureau');
  if (map && placesLayer) {
    if (estBureau && !afficherPointsCarte) {
      if (map.hasLayer(placesLayer)) map.removeLayer(placesLayer);
    } else if (!map.hasLayer(placesLayer)) {
      placesLayer.addTo(map);
    }
  }
  bureauLiveLayer?.eachLayer?.((layer) => appliquerVisibiliteTrace(layer));
  tracesTourTypesLayer?.eachLayer?.((layer) => appliquerVisibiliteTrace(layer));
  const arrowsPane = map?.getPane?.('route-arrows');
  if (arrowsPane) {
    arrowsPane.style.display = !estBureau || afficherTracesCarte ? '' : 'none';
  }
  return getAffichageCarte();
}

/** Retourne l'état courant des bascules d'affichage de la carte du bureau. */
export function getAffichageCarte() {
  return { points: afficherPointsCarte, traces: afficherTracesCarte };
}
/** Active ou masque les points archivés sur la carte du bureau et rafraîchit le calque. */
export function setAfficherArchivesCarte(actif) {
  afficherArchivesCarte = Boolean(actif);
  if (placesCache && map && placesLayer && bodyHasClass('role-bureau')) {
    const depot = lastDepotPoint ? [lastDepotPoint.lat, lastDepotPoint.lng] : null;
    afficherPlaces(placesCache, depot);
  }
}

/** Oublie le cache des points (après un ajout, une modification ou une archive). */
export function invaliderPointsCarte() {
  placesCache = null;
  placesChargeLe = 0;
}

async function chargerPlaces() {
  if (placesCache && Date.now() - placesChargeLe < 60000) return placesCache;
  if (placesEnCours) return placesEnCours;
  placesEnCours = (async () => {
    try {
      const data = await apiRequest('places.list', {});
      placesCache = (Array.isArray(data?.places) ? data.places : [])
        .map((p) => ({
          id: String(p?.id ?? ''),
          nom: String(p?.nom ?? ''),
          adresse: String(p?.adresse ?? ''),
          lat: Number(p?.lat),
          lng: Number(p?.lng),
          archive: Boolean(p?.archive),
        }))
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
      placesChargeLe = Date.now();
    } catch {
      placesCache = placesCache ?? [];
    } finally {
      placesEnCours = null;
    }
    return placesCache;
  })();
  return placesEnCours;
}

let appartenancesParLieu = new Map(); // placeId -> [{ id, nom, couleur, numero, total }]

export function obtenirAppartenancesLieu(placeId) {
  return appartenancesParLieu.get(String(placeId)) ?? [];
}

function afficherPlaces(places, depotPoint) {
  if (!map || !placesLayer) return;
  placesLayer.clearLayers();
  const aujourdhui = dateAujourdhuiIso();
  void chargerInfosJour(aujourdhui);
  const coords = depotPoint ? [depotPoint] : [];
  for (const place of places) {
    if (place.archive && !afficherArchivesCarte) continue;
    const apps = place.archive ? [] : (appartenancesParLieu.get(String(place.id)) ?? []);
    const premiere = apps[0] ?? null;
    const marker = creerMarqueurArret([place.lat, place.lng], {
      couleur: premiere?.couleur ?? null,
      numero: premiere?.numero ?? null,
      etat: 'normal',
      archive: Boolean(place.archive),
      keyboard: false,
    });
    const bulle = document.createElement('span');
    bulle.textContent = place.nom || place.adresse;
    if (bulle.textContent) marker.bindTooltip(bulle, { direction: 'top', offset: [0, -10], className: 'place-tooltip' });
    attacherPopupArret(marker, {
      point: { id: place.id, nom: place.nom, adresse: place.adresse },
      tournees: apps,
      dateIso: aujourdhui,
      map,
    });
    marker.addTo(placesLayer);
    if (!place.archive) coords.push([place.lat, place.lng]);
  }
  if (coords.length > 1) {
    lastBounds = L.latLngBounds(coords);
    const insets = estBureauOrdinateur()
      ? insetsFenetreBureau(map.getContainer().getBoundingClientRect(), fenetreBureauVisible())
      : { paddingTopLeft: [40, 60], paddingBottomRight: [40, 130] };
    if (!vueBureauGelee()) map.fitBounds(lastBounds, { ...insets, maxZoom: 15, animate: false });
  }
}

/** Recadre sur tous les points enregistrés (après un déplacement ou un redimensionnement de fenêtre). */
export function recadrerPointsBureau() {
  if (!map || !lastBounds || !bodyHasClass('role-bureau') || vueBureauGelee()) return;
  const screen = document.body.dataset.screen;
  if (screen === 'endirect' || screen === 'tourtype' || screen === 'repartition') return;
  const insets = estBureauOrdinateur()
    ? insetsFenetreBureau(map.getContainer().getBoundingClientRect(), fenetreBureauVisible())
    : { paddingTopLeft: [40, 60], paddingBottomRight: [40, 130] };
  map.fitBounds(lastBounds, { ...insets, maxZoom: 15, animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches, duration: 0.45 });
}

/** Marge de cadrage : bas réel des barres en haut, seule la partie visible du panneau en bas. */
function mapInsets() {
  if (bodyHasClass('role-bureau') && document.body?.dataset?.screen === 'tourtype') {
    const mapRect = map?.getContainer().getBoundingClientRect();
    const winEl = document.getElementById('tourtype-screen');
    const barEl = document.querySelector('#bureau-root .tt-float-bar');
    let top = 106;
    if (mapRect && barEl && !barEl.hidden && !barEl.closest('[hidden]')) {
      const barRect = barEl.getBoundingClientRect();
      if (barRect.height > 0) top = Math.max(40, Math.round(barRect.bottom - mapRect.top) + 8);
    }
    let bottom = Math.max(120, Math.round((document.documentElement.clientHeight || window.innerHeight) - 236 + 16));
    if (mapRect && winEl && !winEl.hidden) {
      const winRect = winEl.getBoundingClientRect();
      if (winRect.top > 0) bottom = Math.max(120, Math.round(mapRect.bottom - winRect.top) + 16);
    }
    // Ordinateur : fenêtre flottante ; tracé cadré dans la plus grande zone libre.
    if (estBureauOrdinateur() && mapRect) {
      const ins = insetsFenetreBureau(mapRect, winEl, top);
      if (ins.paddingBottomRight[1] === 130) return ins;
    }
    return {
      paddingTopLeft: [40, top],
      paddingBottomRight: [40, bottom],
    };
  }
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

/** Mémorise les marges utilisées au dernier cadrage réel de la carte. */
function marquerCadrage(insets) {
  dernierCadrageHaut = insets.paddingTopLeft[1];
  dernierCadrageBas = insets.paddingBottomRight[1];
}

/** Vrai si la marge haute ou basse a bougé de plus de 24 px depuis le dernier cadrage. */
function margesOntChange(insets) {
  if (dernierCadrageHaut === null || dernierCadrageBas === null) return true;
  return Math.abs(insets.paddingTopLeft[1] - dernierCadrageHaut) > 24
    || Math.abs(insets.paddingBottomRight[1] - dernierCadrageBas) > 24;
}

/**
 * V1.29 : quand les marges changent (fenêtre qui s'ouvre, se réduit, s'agrandit),
 * recadrer une seule fois quand elles sont stables — anti-rebond de 350 ms après
 * le dernier changement, et seulement si la marge haute ou basse a bougé de plus
 * de 24 px depuis le dernier cadrage. Un seul fitBounds animé (0,35 s).
 */
function planifierRecadrageMarges() {
  if (!map || !lastBounds || cadrageBloqueParUtilisateur || vueBureauGelee()) return;
  if (!margesOntChange(mapInsets())) return;
  window.clearTimeout(timerRecadrageMarges);
  timerRecadrageMarges = window.setTimeout(() => {
    timerRecadrageMarges = 0;
    if (!map || !lastBounds || cadrageBloqueParUtilisateur || vueBureauGelee()) return;
    const ins = mapInsets();
    if (!margesOntChange(ins)) return;
    const fluide = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    mouvementProgramme(() => map.fitBounds(lastBounds, {
      ...ins,
      maxZoom: 15,
      animate: fluide,
      duration: 0.35,
    }));
    marquerCadrage(ins);
  }, 350);
}

/** Recalcule les marges après un changement de cran ; recadrage unique une fois stabilisées. */
export function refreshMapInsets() {
  if (!map) return;
  map.invalidateSize({ animate: false, pan: false });
  planifierRecadrageMarges();
}

/** Configuration unique des tuiles partagée par chauffeur et bureau. */
export function resolveTiles(dataset = (typeof document !== 'undefined' ? document.body?.dataset : null) ?? {}) {
  const raw = String(dataset?.tilesUrl || '');
  try {
    const parsed = new URL(raw.replace('{s}', 'a'));
    const key = parsed.searchParams.get('key');
    if (key) {
      return {
        url: `${MAP_TILES_URL}?key=${encodeURIComponent(key)}`,
        attribution: MAP_TILES_ATTRIBUTION,
      };
    }
    if (parsed.hostname.endsWith('cartocdn.com')) {
      return {
        url: MAP_TILES_URL,
        attribution: MAP_TILES_ATTRIBUTION,
      };
    }
  } catch {
    // Repli sur l'URL de tuiles configurée par PHP (fallback_url sans clé CARTO).
  }
  return {
    url: raw || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: dataset?.attribution || MAP_TILES_ATTRIBUTION,
  };
}

/** Retourne l'URL et l'attribution des tuiles (alias conservé pour les mini-cartes bureau). */
export function tuilesBureau() {
  return resolveTiles(document.body?.dataset ?? {});
}

/**
 * Boutons de navigation de la carte (zoom +, zoom −, tout voir) pour l'ordinateur admin/dispatcher.
 * Toujours créés ; le CSS ne les affiche que sur le bureau (body.role-bureau, grand écran).
 */
function ajouterControlesBureau() {
  const Controle = L.Control.extend({
    options: { position: 'bottomright' },
    onAdd() {
      const boite = L.DomUtil.create('div', 'pl-map-ctrl leaflet-bar');
      const bouton = (classe, etiquette, contenu, action) => {
        const b = L.DomUtil.create('button', `pl-map-ctrl__btn ${classe}`, boite);
        b.type = 'button';
        b.setAttribute('aria-label', etiquette);
        b.title = etiquette;
        b.innerHTML = contenu; // glyphes constants du code
        L.DomEvent.on(b, 'click', (event) => {
          L.DomEvent.stop(event);
          action();
        });
        return b;
      };
      bouton('pl-map-ctrl__zoom', 'Zoom avant', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>', () => map.zoomIn());
      bouton('pl-map-ctrl__zoom', 'Zoom arrière', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>', () => map.zoomOut());
      bouton('pl-map-ctrl__fit', 'Tout voir', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>', () => fitCurrentBounds());
      L.DomEvent.disableClickPropagation(boite);
      L.DomEvent.disableScrollPropagation(boite);
      return boite;
    },
  });
  new Controle().addTo(map);
}

/** Initialise la carte avec un fond unifié pour tous les rôles (CARTO Voyager avec clé, sinon OSM). */
export function initMap(dataset) {
  const tiles = resolveTiles(dataset);

  map = L.map('map', {
    zoomControl: false,
    attributionControl: true,
    minZoom: 3,
    maxZoom: 19,
  }).setView([46.6, 2.4], 5);
  map.attributionControl?.setPrefix(false);
  installerGardeFouCarte(map);
  ajouterControlesBureau();

  sharedTileLayer = L.tileLayer(tiles.url, {
    attribution: tiles.attribution,
    maxZoom: 19,
    subdomains: tiles.url.includes('{s}') ? 'abcd' : '',
    crossOrigin: true,
  }).addTo(map);

  markersLayer = L.layerGroup().addTo(map);
  routeLayer = L.layerGroup().addTo(map);
  // Couche séparée : le marqueur GPS survit aux redessins liés aux adresses.
  userLayer = L.layerGroup().addTo(map);
  bureauLiveLayer = L.featureGroup().addTo(map);
  bureauLiveLayer.on('layeradd', ({ layer }) => appliquerVisibiliteTrace(layer));
  tracesTourTypesLayer = L.featureGroup().addTo(map);
  tracesTourTypesLayer.on('layeradd', ({ layer }) => appliquerVisibiliteTrace(layer));
  repartitionLayer = L.layerGroup().addTo(map);
  tourTypePickerLayer = L.layerGroup().addTo(map);
  placesLayer = L.layerGroup();
  if (!bodyHasClass('role-bureau') || afficherPointsCarte) {
    placesLayer.addTo(map);
  }
  provisionalLayer = L.layerGroup().addTo(map);
  // Un tracé routier vient d'arriver : la carte se redessine (sans recadrage).
  surTracesRoutiers(() => {
    import('./state.js').then(({ getState }) => renderMap(getState()));
  });

  // V1.1.2 D2 : déplacer ou zoomer la carte à la main quitte le mode « Suivi » ;
  // les recentrages programmés du suivi lui-même ne le quittent pas.
  // V1.29 : un geste manuel bloque aussi tout recadrage automatique jusqu'au
  // prochain changement de fitToken/d'écran ou un appui sur « Recentrer ».
  map.on('dragstart', () => {
    stopFollowUser();
    cadrageBloqueParUtilisateur = true;
  });
  // Perf (lot 2) : classe posée sur <html> pendant le glisser et le zoom (fenêtres de verre allégées).
  map.on('movestart zoomstart', () => document.documentElement.classList.add('carte-en-mouvement'));
  map.on('moveend zoomend', () => document.documentElement.classList.remove('carte-en-mouvement'));
  map.on('zoomstart', () => {
    if (!programmaticMove) {
      stopFollowUser();
      cadrageBloqueParUtilisateur = true;
    }
  });
  window.addEventListener('resize', () => map?.invalidateSize());
  // V1.29 : l'îlot ne compte plus dans l'inset haut (topCovered) — son arrivée et
  // son retrait ne recadrent plus la carte ; l'observateur ne rafraîchit que la
  // géométrie, le recadrage anti-rebond ne partant que si une marge a bougé.
  const islandRoot = document.getElementById('island-root');
  if (islandRoot) new MutationObserver(() => refreshMapInsets()).observe(islandRoot, { childList: true });
  return map;
}

function depotIcon() {
  const node = el('div', { className: 'marker-depot' }, [icon('houseFill', 14, { fill: true })]);
  return L.divIcon({
    html: node.outerHTML,
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

/** V1.1 L8 : dernier arrêt visité = rond noir 14 px, numéro blanc. */
function lastStopIcon(number) {
  const node = el('div', { className: 'marker-last' }, [el('span', { text: String(number) })]);
  return L.divIcon({ html: node.outerHTML, className: '', iconSize: [34, 34], iconAnchor: [17, 17] });
}

function homeIcon() {
  const chauffeurLg = bodyHasClass('lg-chauffeur');
  const node = el('div', { className: 'marker-home' }, [icon('houseFill', 14, { fill: true })]);
  return L.divIcon({
    html: node.outerHTML,
    className: '',
    iconSize: chauffeurLg ? [28, 28] : [34, 34],
    iconAnchor: chauffeurLg ? [14, 14] : [17, 17],
  });
}

/** Épingle rouge du point proposé, bulle du nom au-dessus (popup « Ajouter un point », maquette P1). */
function addPointIcon(label) {
  const node = el('div', { className: 'marker-ap' }, [
    label ? el('span', { className: 'marker-ap__bubble', text: label }) : null,
    el('span', { className: 'marker-ap__pin' }, [el('span', { className: 'marker-ap__core' })]),
  ]);
  return L.divIcon({
    html: node.outerHTML,
    className: '',
    iconSize: [220, 74],
    iconAnchor: [110, 74],
  });
}

/** Trajet de retour à la maison (écran Fin de tournée), fourni par summary.js. */
export function setHomeRoute(route) {
  homeRoute = route && Array.isArray(route.coordinates) ? route : null;
  if (map && document.body.dataset.screen === 'summary') {
    import('./state.js').then(({ getState }) => renderMap(getState()));
  }
}

/**
 * V1.29 : marque un mouvement de carte comme programmé — le drapeau couvre toute
 * l'animation (zoomstart peut arriver après) et le geste ne compte pas comme
 * manuel : ni « Suivi » quitté, ni recadrage automatique bloqué.
 */
function mouvementProgramme(deplacer) {
  programmaticMove = true;
  window.clearTimeout(programmaticTimer);
  deplacer();
  map.once('moveend', () => { programmaticMove = false; });
  programmaticTimer = window.setTimeout(() => { programmaticMove = false; }, 900);
}

/** Centre un point dans la partie de carte visible au-dessus du panneau. */
function panToVisible(latLng, zoom = map.getZoom(), animate = true) {
  const insets = mapInsets();
  const projected = map.project(latLng, zoom);
  const shiftX = (insets.paddingBottomRight[0] - insets.paddingTopLeft[0]) / 2;
  const shiftY = (insets.paddingBottomRight[1] - insets.paddingTopLeft[1]) / 2;
  const center = map.unproject(L.point(projected.x + shiftX, projected.y + shiftY), zoom);
  mouvementProgramme(() => map.setView(center, zoom, { animate, duration: animate ? 0.5 : 0 }));
}

/** Marqueur numéroté compact pour le bureau (TourneeType.html : 22 px + bordure 2,5 px). */
function bureauTourTypeStopIcon(number, color, skipped) {
  const node = el('div', {
    className: 'marker-bureau-stop',
    style: { background: skipped ? '#B9B9BE' : (color || '#D11F2B') },
    text: String(number),
  });
  return L.divIcon({
    html: node.outerHTML,
    className: '',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

/** Marqueur d'adresse : état visuel issu du DESIGN §4, sans dépendance au thème orange. */
function stopIcon(number, active, delay = 0, state = 'pending', moved = false, color = null, late = null) {
  const className = `marker-stop marker-stop--${state}${active ? ' marker-stop--active' : ''}${moved ? ' marker-stop--moved' : ''}${late ? ` marker-stop--${late}` : ''}`;
  const node = el('div', { className });
  if (state === 'done') node.append(icon('check', 13));
  else if (state === 'failed') node.append(icon('close', 13));
  else if (state === 'skipped') node.append(el('span', { className: 'marker-stop__skip' }));
  else node.textContent = String(number);
  // V1.1 : tournées types — marqueurs numérotés à la couleur de l'enseigne.
  if (color) {
    node.style.background = color;
    node.classList.add('marker-stop--enseigne');
  }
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

function fermerCapsuleTrace() {
  if (traceCapsuleDismiss) {
    traceCapsuleDismiss();
    traceCapsuleDismiss = null;
  }
  traceCapsuleMode = null;
}

function majCapsuleTrace(suite) {
  if (!suite || suite.length < 2) {
    fermerCapsuleTrace();
    return;
  }
  const statut = statutTraces(suite);
  if (statut === 'pret') {
    fermerCapsuleTrace();
    return;
  }
  if (traceCapsuleMode === statut) return;
  fermerCapsuleTrace();
  traceCapsuleMode = statut;
  void import('./ui/island.js').then(({ show }) => {
    if (traceCapsuleMode !== statut) return;
    if (statut === 'chargement') {
      traceCapsuleDismiss = show({ icon: 'refresh2', title: 'Tracé en cours…', duration: 0 });
    } else if (statut === 'indisponible') {
      traceCapsuleDismiss = show({
        icon: 'warning',
        title: 'Tracé indisponible',
        action: { label: 'Réessayer', onClick: () => reessayerTraces(suite) },
        duration: 0,
      });
    }
  });
}

function clearSegments() {
  segmentLines.splice(0).forEach((line) => { if (line) routeLayer.removeLayer(line); });
  haloLines.splice(0).forEach((line) => { if (line) routeLayer.removeLayer(line); });
  routeLayer?.clearLayers();
  segmentKeys.length = 0;
  haloKeys.length = 0;
  obtenirCoucheFleches(map).vider();
  fermerCapsuleTrace();
}

/** Tracé découpé : parcouru gris, en cours noir sur halo blanc, reste en pointillés ; jamais de ligne droite hors édition. */
function drawSegments(plan, stops, tour, depot) {
  const styles = segmentStyles(plan, stops, tour, depot, { roadLeg: tronconRoutier });
  const aDesManquants = !plan?.draft && styles.some((seg) => seg.kind === 'approximate');
  const suite = [];
  if (aDesManquants) {
    for (const seg of styles) {
      if (seg.points.length < 2) continue;
      if (suite.length === 0) suite.push(seg.points[0]);
      suite.push(seg.points[seg.points.length - 1]);
    }
    demanderTracesRoutiers(suite);
    majCapsuleTrace(suite);
  } else {
    fermerCapsuleTrace();
  }

  const arrowSegments = [];
  styles.forEach((segment, index) => {
    const omettre = !plan?.draft && segment.kind === 'approximate';
    const key = omettre ? '' : JSON.stringify(segment.points);
    let line = segmentLines[index];
    let halo = haloLines[index];

    if (omettre || segment.points.length < 2) {
      if (line) routeLayer.removeLayer(line);
      if (halo) routeLayer.removeLayer(halo);
      segmentLines[index] = undefined;
      segmentKeys[index] = undefined;
      haloLines[index] = undefined;
      haloKeys[index] = undefined;
      return;
    }

    if (!plan?.draft) {
      arrowSegments.push({ points: segment.points, done: segment.kind === 'done' });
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

  const arretsPts = (Array.isArray(stops) ? stops : [])
    .filter((s) => Number.isFinite(Number(s?.lat)) && Number.isFinite(Number(s?.lng ?? s?.lon)))
    .map((s) => [Number(s.lat), Number(s.lng ?? s.lon)]);
  if (depot && Number.isFinite(Number(depot.lat)) && Number.isFinite(Number(depot.lng ?? depot.lon))) {
    arretsPts.push([Number(depot.lat), Number(depot.lng ?? depot.lon)]);
  }
  obtenirCoucheFleches(map).maj(arrowSegments, arretsPts);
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

/** Dernière position affichée, sans demander la permission. */
export function getPosition() {
  return lastUserPosition ? { lat: lastUserPosition.lat, lng: lastUserPosition.lng } : null;
}

/** Place ou déplace la position courante ; aucun appel réseau ni écriture locale ici. */
export function setUserLocation(position) {
  if (!map || !userLayer) return;
  if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lng)) return;

  lastUserPosition = { lat: position.lat, lng: position.lng };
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
  // V1.1.2 D2 : en mode « Suivi », la carte suit chaque nouvelle position du point bleu.
  if (followUser) followCenter();
}

/** Recentrage du suivi : le drapeau couvre toute l'animation (zoomstart peut arriver après). */
function followCenter() {
  programmaticMove = true;
  window.clearTimeout(programmaticTimer);
  centerOnUser();
  map.once('moveend', () => {
    programmaticMove = false;
  });
  programmaticTimer = window.setTimeout(() => {
    programmaticMove = false;
  }, 900);
}

function emitFollowState() {
  document.dispatchEvent(new CustomEvent('prime:follow-change', { detail: { following: followUser } }));
}

/** V1.1.2 D2 : mode « Suivi » jusqu'au prochain déplacement manuel de la carte. */
export function startFollowUser() {
  if (!map || !userMarker) return false;
  followUser = true;
  followCenter();
  emitFollowState();
  return true;
}

export function stopFollowUser() {
  if (!followUser) return;
  followUser = false;
  emitFollowState();
}

export function isFollowingUser() {
  return followUser;
}

/** Recentrage sur la position courante, décalée au centre de la carte réellement visible. */
export function centerOnUser() {
  if (!map || !userMarker) return false;
  const zoom = 15;
  const insets = mapInsets();
  const projected = map.project(userMarker.getLatLng(), zoom);
  const shiftX = (insets.paddingBottomRight[0] - insets.paddingTopLeft[0]) / 2;
  const shiftY = (insets.paddingBottomRight[1] - insets.paddingTopLeft[1]) / 2;
  const center = map.unproject(L.point(projected.x + shiftX, projected.y + shiftY), zoom);
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  autoriserMouvement(() => map.setView(center, zoom, {
    animate: smooth,
    duration: smooth ? 0.6 : 0,
  }));
  return true;
}

function setMapInteractive(enabled) {
  if (!map) return;
  const method = enabled ? 'enable' : 'disable';
  for (const key of ['dragging', 'touchZoom', 'doubleClickZoom', 'scrollWheelZoom', 'boxZoom', 'keyboard', 'tap']) {
    map[key]?.[method]?.();
  }
}

function syncTileLayer(modeBureauCarte = bodyHasClass('role-bureau')) {
  if (!map || !sharedTileLayer) return;
  if (!map.hasLayer(sharedTileLayer)) sharedTileLayer.addTo(map);
  if (!modeBureauCarte && trafficLayerActif) {
    setTraficCarte(false);
  }
  if (placesLayer) {
    if (modeBureauCarte && !afficherPointsCarte) {
      if (map.hasLayer(placesLayer)) map.removeLayer(placesLayer);
    } else if (!map.hasLayer(placesLayer)) {
      placesLayer.addTo(map);
    }
  }
  const arrowsPane = map?.getPane?.('route-arrows');
  if (arrowsPane && !modeBureauCarte) {
    arrowsPane.style.display = '';
  }
}

function assurerTrafficTileLayer() {
  if (trafficTileLayer || typeof L === 'undefined') return trafficTileLayer;
  trafficTileLayer = L.tileLayer('/api/index.php?action=traffic.tile&z={z}&x={x}&y={y}', {
    opacity: 0.75,
    zIndex: 5,
    minZoom: 10,
    maxZoom: 18,
    updateWhenIdle: true,
  });
  trafficTileLayer.on('tileerror', (ev) => {
    if (!trafficLayerActif || trafficProbeEnCours) return;
    const url = ev?.tile?.src;
    if (!url) return;
    trafficProbeEnCours = true;
    void fetch(url, { credentials: 'same-origin' })
      .then((res) => {
        if (res.status === 204 && trafficLayerActif) {
          const cb = trafficIndisponibleCb;
          setTraficCarte(false);
          cb?.();
        }
      })
      .catch(() => {})
      .finally(() => {
        trafficProbeEnCours = false;
      });
  });
  return trafficTileLayer;
}

/** Active ou masque le calque Traffic Flow TomTom sur la carte du bureau. */
export function setTraficCarte(actif, { onIndisponible } = {}) {
  if (typeof onIndisponible === 'function') trafficIndisponibleCb = onIndisponible;
  const vouloir = Boolean(actif) && bodyHasClass('role-bureau');
  trafficLayerActif = vouloir;
  if (trafficRefreshTimer) {
    window.clearInterval(trafficRefreshTimer);
    trafficRefreshTimer = 0;
  }
  if (!map) return trafficLayerActif;
  if (vouloir) {
    const couche = assurerTrafficTileLayer();
    if (couche && !map.hasLayer(couche)) couche.addTo(map);
    trafficRefreshTimer = window.setInterval(() => {
      if (!trafficLayerActif || !trafficTileLayer || !map || !bodyHasClass('role-bureau')) return;
      if (document.visibilityState === 'visible') trafficTileLayer.redraw();
    }, 120_000);
    trafficRefreshTimer?.unref?.();
  } else if (trafficTileLayer && map.hasLayer(trafficTileLayer)) {
    map.removeLayer(trafficTileLayer);
  }
  return trafficLayerActif;
}

/** Indique si le calque trafic est actif sur la carte du bureau. */
export function getTraficCarte() {
  return trafficLayerActif;
}

export function getMapInstance() {
  return map;
}

export function getBureauLiveLayer() {
  return bureauLiveLayer;
}

export function clearBureauLiveLayer() {
  bureauLiveLayer?.clearLayers();
}

export function getRepartitionLayer() {
  return repartitionLayer;
}

export function clearRepartitionLayer() {
  repartitionLayer?.clearLayers();
}

export function getTourTypePickerLayer() {
  return tourTypePickerLayer;
}

export function clearTourTypePickerLayer() {
  tourTypePickerLayer?.clearLayers();
}

export function invalidateMapSize() {
  map?.invalidateSize({ animate: false, pan: false });
}

/** Place ou retire l'épingle provisoire sur la carte pendant la saisie d'adresse. */
export function setProvisionalPin(point) {
  if (!map || !provisionalLayer) return;
  provisionalLayer.clearLayers();
  const lat = Number(point?.lat);
  const lng = Number(point?.lng ?? point?.lon);
  if (!point || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const node = el('div', { className: 'pl-pin-provisional' }, [
    el('span', { className: 'pl-pin-provisional__pulse' }),
    el('span', { className: 'pl-pin-provisional__dot' }),
  ]);
  L.marker([lat, lng], {
    icon: L.divIcon({
      html: node.outerHTML,
      className: '',
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    }),
    interactive: false,
    keyboard: false,
    zIndexOffset: 1100,
  }).addTo(provisionalLayer);
  autoriserMouvement(() => {
    if (typeof map.flyTo === 'function') map.flyTo([lat, lng], 16, { duration: reduced ? 0 : 0.6 });
    else map.setView([lat, lng], 16);
  });
}

// V1.4 — Accueil du bureau (onglet Tournées) : le tracé routier de chaque tournée type,
// à la couleur de la tournée (même couleur que dans la liste), du dépôt au dépôt.
let tracesTourTypesLayer = null;
let tracesTourTypesDonnees = null; // [{ couleur, suite: [lat, lng][] }]
let tracesTourTypesCle = '';
let tracesTourTypesChargeLe = 0;
let tracesTourTypesEnCours = null;
const DUREE_TRACES_TOURTYPES_MS = 60_000;

function chargerTracesTourTypes(depot, retourDepot, cle) {
  if (tracesTourTypesEnCours) return tracesTourTypesEnCours;
  tracesTourTypesEnCours = (async () => {
    try {
      const { getTourTypesAffichage, resolveTourTypePlaces } = await import('./v11.js');
      const { couleurTournee } = await import('./bureau-format.js');
      const tourTypes = await getTourTypesAffichage();
      const noms = tourTypes.map((t) => t.name);
      const donnees = [];
      const nouvAppartenances = new Map();
      for (const tt of tourTypes) {
        const lieux = (await resolveTourTypePlaces(tt))
          .filter((p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)));
        if (lieux.length === 0) continue;
        const couleur = couleurTournee(tt, noms);
        const total = lieux.length;
        lieux.forEach((p, idx) => {
          const pid = String(p.id);
          const liste = nouvAppartenances.get(pid) ?? [];
          liste.push({ id: String(tt.id), nom: tt.name, couleur, numero: idx + 1, total });
          nouvAppartenances.set(pid, liste);
        });
        const suite = [[depot.lat, depot.lng], ...lieux.map((p) => [Number(p.lat), Number(p.lng)])];
        if (retourDepot) suite.push([depot.lat, depot.lng]);
        donnees.push({ id: tt.id, nom: tt.name, couleur, suite, lieux });
      }
      appartenancesParLieu = nouvAppartenances;
      tracesTourTypesDonnees = donnees;
      tracesTourTypesCle = cle;
      tracesTourTypesChargeLe = Date.now();
    } catch {
      tracesTourTypesDonnees = tracesTourTypesDonnees ?? [];
    } finally {
      tracesTourTypesEnCours = null;
    }
  })();
  return tracesTourTypesEnCours;
}

/** Halos blancs d'abord, puis les traits de couleur, pour qu'un tracé ne coupe pas les autres. */
function dessinerTracesTourTypes() {
  if (!tracesTourTypesLayer) return;
  tracesTourTypesLayer.clearLayers();
  if (!Array.isArray(tracesTourTypesDonnees)) return;
  const lignes = [];
  for (const { couleur, suite } of tracesTourTypesDonnees) {
    for (const coords of tronconsRoutiers(suite)) {
      if (coords.length >= 2) lignes.push({ couleur, coords });
    }
  }
  for (const { coords } of lignes) {
    L.polyline(coords, {
      color: '#FFFFFF', weight: 8, opacity: 0.9, lineCap: 'round', lineJoin: 'round', interactive: false,
    }).addTo(tracesTourTypesLayer);
  }
  for (const { couleur, coords } of lignes) {
    L.polyline(coords, {
      color: couleur, weight: 4, opacity: 0.95, lineCap: 'round', lineJoin: 'round', interactive: false,
    }).addTo(tracesTourTypesLayer);
  }
}

function majTracesTourTypes(state, depot) {
  const retourDepot = state.settings?.returnToDepot !== false;
  const cle = `${depot.lat},${depot.lng},${retourDepot}`;
  const perime = !tracesTourTypesDonnees
    || cle !== tracesTourTypesCle
    || lastScreen !== state.screen
    || Date.now() - tracesTourTypesChargeLe > DUREE_TRACES_TOURTYPES_MS;
  if (perime) {
    void chargerTracesTourTypes(depot, retourDepot, cle).then(() => {
      if (document.body?.dataset?.screen === 'tourtypes' && bodyHasClass('role-bureau')) {
        dessinerTracesTourTypes();
        if (placesCache) afficherPlaces(placesCache, lastDepotPoint ? [lastDepotPoint.lat, lastDepotPoint.lng] : null);
      }
    });
  }
  dessinerTracesTourTypes();
}

/** Force la relecture des tracés des tournées types au prochain affichage de la carte. */
export function invaliderTracesTourTypes() {
  tracesTourTypesDonnees = null;
  tracesTourTypesChargeLe = 0;
  appartenancesParLieu = new Map();
  if (document.body?.dataset?.screen === 'tourtypes' && bodyHasClass('role-bureau') && lastDepotPoint) {
    const cle = `${lastDepotPoint.lat},${lastDepotPoint.lng},true`;
    void chargerTracesTourTypes(lastDepotPoint, true, cle).then(() => {
      if (document.body?.dataset?.screen === 'tourtypes' && bodyHasClass('role-bureau')) {
        dessinerTracesTourTypes();
        if (placesCache) afficherPlaces(placesCache, [lastDepotPoint.lat, lastDepotPoint.lng]);
      }
    });
  }
}

/** Redessine marqueurs et tracé selon l'écran courant. */
export function renderMap(state) {
  if (!map) return;

  const modeBureauCarte = bodyHasClass('role-bureau')
    || bodyHasClass('lg-auth');
  map.options.zoomSnap = modeBureauCarte ? 0.1 : 1;
  syncTileLayer(modeBureauCarte);

  const bureauInteractif = state.screen === 'endirect' || state.screen === 'tourtype' || state.screen === 'repartition';
  setMapInteractive(!modeBureauCarte || bureauInteractif || estBureauOrdinateur());

  figerVueBureauSiBesoin(state);

  markersLayer.clearLayers();
  if (!(modeBureauCarte && bodyHasClass('role-bureau') && state.screen === 'tourtypes')) tracesTourTypesLayer?.clearLayers();
  // V1.3.x : l'Historique dessine son propre tracé (comme En direct) : pas de points enregistrés.
  if (!modeBureauCarte || state.screen === 'tourtype' || state.screen === 'endirect' || state.screen === 'historique' || state.screen === 'repartition') placesLayer?.clearLayers();
  stopMarkers.clear();
  lastDepotPoint = null;
  lastBounds = null;
  let addPointPoint = null;

  if (modeBureauCarte) {
    if (state.screen !== 'endirect' && state.screen !== 'historique') {
      clearBureauLiveLayer();
    }
    if (state.screen !== 'repartition') {
      clearRepartitionLayer();
    }
    if (state.screen !== 'tourtype') {
      clearTourTypePickerLayer();
    }
    if (state.screen !== 'tourtype') {
      clearSegments();
      const depotEntreprise = getEntreprise()?.reglages ?? null;
      const depot = Number.isFinite(depotEntreprise?.depotLat) && Number.isFinite(depotEntreprise?.depotLng)
        ? { label: depotEntreprise.depotLabel ?? 'Dépôt', lat: depotEntreprise.depotLat, lng: depotEntreprise.depotLng }
        : (state.depot && Number.isFinite(state.depot.lat) ? state.depot : { lat: 45.7390, lng: 4.8700 });
      const depotLng = depot.lng ?? depot.lon;
      if (Number.isFinite(depot.lat) && Number.isFinite(depotLng)) {
        const depotPoint = [depot.lat, depotLng];
        L.marker(depotPoint, { icon: depotIcon(), keyboard: false }).addTo(markersLayer);
        lastDepotPoint = { lat: depotPoint[0], lng: depotPoint[1] };
        lastBounds = L.latLngBounds([depotPoint]);
        if (state.screen !== 'endirect' && state.screen !== 'historique' && state.screen !== 'repartition' && lastScreen !== state.screen && !vueBureauGelee()) {
          map.setView(depotPoint, 13, { animate: false });
        }
        if (state.screen === 'tourtypes' && bodyHasClass('role-bureau')) {
          majTracesTourTypes(state, { lat: depot.lat, lng: depotLng });
        }
      }
      // Par défaut : tous les points enregistrés sur la carte (sauf En direct et Répartition, qui ont leurs propres tracés).
      const ecranAvecPoints = bodyHasClass('role-bureau')
        && state.screen !== 'endirect'
        && state.screen !== 'historique'
        && state.screen !== 'repartition';
      if (ecranAvecPoints) {
        const depotPourCadre = lastDepotPoint ? [lastDepotPoint.lat, lastDepotPoint.lng] : null;
        const ecranDemande = state.screen;
        if (placesCache && Date.now() - placesChargeLe < 60000) {
          if (lastScreen !== ecranDemande || placesLayer?.getLayers().length === 0) afficherPlaces(placesCache, depotPourCadre);
          else if (placesCache.length > 0) lastBounds = L.latLngBounds([...(depotPourCadre ? [depotPourCadre] : []), ...placesCache.map((p) => [p.lat, p.lng])]);
        } else {
          void chargerPlaces().then((places) => {
            if (document.body?.dataset?.screen !== ecranDemande || !bodyHasClass('role-bureau')) return;
            afficherPlaces(places, depotPourCadre);
          });
        }
      } else {
        placesLayer?.clearLayers();
      }
      lastScreen = state.screen;
      return;
    }
  } else {
    clearBureauLiveLayer();
    clearRepartitionLayer();
    clearTourTypePickerLayer();
  }

  const historyTour = state.screen === 'history' ? state.historyDetail : null;
  const archiveTour = historyTour ?? state.summaryTour;
  // V1.1 : aperçu des tournées types ou tournée à venir du calendrier chauffeur.
  const preview = state.screen === 'tourtypes'
    || state.screen === 'tourtype'
    || state.screen === 'preparation'
    || (state.screen === 'history' && Boolean(state.historyPlanned))
    ? state.mapPreview
    : null;
  // V1.2 M4c : Planning et Affectation = carte « dépôt seul » — le marqueur du
  // dépôt de l'entreprise (ou celui du téléphone) est seul sur la carte, qui se
  // centre dessus. Aucun arrêt ni tracé de tournée sur ces écrans.
  const planningSeul = state.screen === 'planning' || state.screen === 'affectation';
  // M4f : une tournée chargée impose son dépôt réel (entreprise ou téléphone
  // selon le calcul) ; le dépôt du téléphone ne sert que sans tournée (Accueil).
  const tourDepot = archiveTour?.depot
  ?? (state.screen === 'live' ? state.liveTour?.depot : null)
  ?? (state.screen === 'tour' ? state.tour?.depot : null);
  let depot = preview?.depot ?? tourDepot ?? state.depot;
  if (planningSeul) {
    const depotEntreprise = getEntreprise()?.reglages ?? null;
    depot = Number.isFinite(depotEntreprise?.depotLat) && Number.isFinite(depotEntreprise?.depotLng)
      ? { label: depotEntreprise.depotLabel ?? 'Dépôt', lat: depotEntreprise.depotLat, lng: depotEntreprise.depotLng }
      : state.depot;
  }
  const depotLng = depot?.lng ?? depot?.lon;
  if (depot && Number.isFinite(depot.lat) && Number.isFinite(depotLng)) {
    const depotPoint = [depot.lat, depotLng];
    L.marker(depotPoint, { icon: depotIcon(), keyboard: false }).addTo(markersLayer);
    lastDepotPoint = { lat: depotPoint[0], lng: depotPoint[1] };
    lastBounds = L.latLngBounds([depotPoint]);
  }

  // V1.1 : popup « Ajouter un point » — épingle rouge à l'adresse choisie, sinon
  // au centre de la bande visible entre les barres du haut et le panneau, pour
  // rester visible quand le clavier relève le panneau.
  // V1.1 : popup « Ajouter un point » — épingle rouge à l'adresse choisie,
  // sinon au centre de la carte (les insets du recadrage la garde dans la bande
  // visible entre les barres du haut et le panneau).
  if (state.screen === 'addpoint' && state.addPoint) {
    const selected = state.addPoint.selected;
    const pinPos = selected && Number.isFinite(Number(selected.lat)) && Number.isFinite(Number(selected.lng))
      ? [Number(selected.lat), Number(selected.lng)]
      : (map.getCenter ? [map.getCenter().lat, map.getCenter().lng] : null);
    if (pinPos) {
      addPointPoint = pinPos;
      L.marker(pinPos, { icon: addPointIcon(selected?.label ?? ''), keyboard: false }).addTo(markersLayer);
      lastBounds = L.latLngBounds([pinPos]);
    }
  }

  const liveSource = state.screen === 'live'
    ? state.liveTour
    : state.screen === 'summary'
      ? state.summaryTour
      : state.screen === 'history'
        ? state.historyDetail
        : null;
  // « Réorganiser » : la carte lit le même tableau d'ordre que la liste, tracé provisoire en pointillés.
  const editing = state.screen === 'tour' && state.tourEdit && state.tour;
  // Tournée en cours : arrêts verrouillés (livrés, échecs, arrivé) puis arrêts restants dans le nouvel ordre.
  const liveEditing = state.screen === 'live' && state.liveEdit && state.liveTour;
  const liveFullOrder = liveEditing ? [
    ...state.liveTour.stops.filter((stop) => ['done', 'failed', 'skipped', 'arrived'].includes(stop.status)).map((stop) => stop.id),
    ...state.liveEdit.order,
  ] : null;
  const liveDraft = liveEditing ? {
    order: liveFullOrder,
    legs: ['depot', ...liveFullOrder].map((from, index, list) => ({ from, to: index + 1 < list.length ? list[index + 1] : 'depot' })),
    draft: true,
  } : null;
  const draftPlan = editing ? {
    order: state.tourEdit.order,
    legs: ['depot', ...state.tourEdit.order, 'depot'].slice(0, -1)
      .map((from, index, list) => ({ from, to: index + 1 < list.length ? list[index + 1] : 'depot' })),
    draft: true,
  } : null;
  const activePlan = historyTour?.plan
    ?? liveDraft
    ?? liveSource?.plan
    ?? draftPlan
    ?? state.tour;
 const planStops = Array.isArray(liveSource?.stops) ? liveSource.stops : [];
  // V1.1 L8 : à la fin de tournée, la carte garde la tournée (tronçons faits gris,
  // dernier arrêt en noir) PLUS le trajet domicile en pointillés (maquette L8).
  const showPlan = !planningSeul && ['tour', 'live', 'summary', 'history'].includes(state.screen)
    && Boolean(activePlan?.order?.length || activePlan?.legs?.length || activePlan?.geometry);
  const orderedStops = planningSeul
    ? [] // M4c : carte « dépôt seul », aucun marqueur d'arrêt
    : preview
    ? preview.stops
    : showPlan
      ? activePlan.order
        .map((id) => planStops.find((stop) => stop.id === id)
          ?? state.stops.find((stop) => stop.id === id)
          ?? archiveTour?.stops.find((stop) => stop.id === id))
        .filter(Boolean)
        .map((stop) => (Number.isFinite(stop.lng) ? stop : { ...stop, lng: stop.lon }))
      : (state.screen === 'summary' ? [] : state.stops);
  const tourForSegments = state.screen === 'live'
    ? state.liveTour
    : state.screen === 'summary' || state.screen === 'history' ? archiveTour : null;
  const statusStops = Array.isArray(tourForSegments?.stops) ? tourForSegments.stops : [];

  // V1.1 L8 : à la fin de tournée, le dernier arrêt visité porte un rond noir dédié.
  const lastDoneId = state.screen === 'summary' && Array.isArray(statusStops)
    ? [...statusStops].filter((stop) => ['done', 'failed'].includes(stop.status))
      .sort((a, b) => String(a.doneAt ?? a.failedAt ?? '').localeCompare(String(b.doneAt ?? b.failedAt ?? '')))
      .pop()?.id ?? null
    : null;
  orderedStops.forEach((stop, index) => {
    if (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lng)) return;
    const liveStop = statusStops.find((item) => item.id === stop.id);
    const active = state.highlightedStopId === stop.id;
    const visual = liveStop
      ? stopVisualState(liveStop, state.screen === 'live' && !active)
      : stopVisualState(stop, false);
    const moved = (Boolean(editing) && state.tourEdit.initial?.[index] !== stop.id)
      || (Boolean(liveEditing) && state.liveEdit.fullInitial?.[index] !== stop.id);
    // V1.1 : arrêt en retard sur son créneau = marqueur orange, chiffre noir.
    const lateHere = state.screen === 'tour' && Array.isArray(state.tour?.lateStops)
      && state.tour.lateStops.includes(stop.id);
    const isBureauTourType = bodyHasClass('role-bureau') && state.screen === 'tourtype';
    const marker = L.marker([stop.lat, stop.lng], {
      icon: isBureauTourType
        ? bureauTourTypeStopIcon(stop.order ?? index + 1, stop.tourColor ?? '#D11F2B', Boolean(stop.skipped))
        : (stop.id === lastDoneId
          ? lastStopIcon(stop.order ?? index + 1)
          : stopIcon(
            preview ? (stop.order ?? index + 1) : index + 1,
            active,
            editing || liveEditing ? 0 : index * 40,
            preview && stop.skipped ? 'skipped' : visual,
            moved,
            preview ? (stop.color ?? null) : null,
            lateHere ? 'late' : null
          )),
      zIndexOffset: moved ? 200 : (isBureauTourType && !stop.skipped ? 100 : 0),
      keyboard: false,
    }).addTo(markersLayer);
    stopMarkers.set(stop.id, marker);
    // V1.1.2 D3 : toucher un marqueur ouvre la fiche du point (Tournée prête, en cours).
    if (state.screen === 'tour' || state.screen === 'live') {
      // map.js n'importe pas l'état (dépendance circulaire évitée) : lecture au toucher.
      const etaAt = liveStop?.etaAt ?? state.tour?.eta?.[stop.id] ?? '';
      marker.on('click', () => {
        void import('./point-sheet.js').then((module) => module.openPointSheet(liveStop ?? stop, {
          etaAt, settings: state.settings,
        }));
      });
    }
    if (lastBounds) lastBounds.extend([stop.lat, stop.lng]);
    else lastBounds = L.latLngBounds([[stop.lat, stop.lng]]);
  });

  // Domicile : visible sur tous les écrans chauffeur dont la carte est visible (sous les arrêts numérotés).
  // Le trajet de retour en pointillés reste réservé à l'écran de fin de tournée.
  const home = state.settings?.home;
  const carteVisibleChauffeur = !modeBureauCarte && !['login', 'password'].includes(state.screen);
  if (home && Number.isFinite(Number(home.lat)) && Number.isFinite(Number(home.lng)) && carteVisibleChauffeur) {
    const homePoint = [Number(home.lat), Number(home.lng)];
    const markerHome = L.marker(homePoint, { icon: homeIcon(), keyboard: false, zIndexOffset: -50 }).addTo(markersLayer);
    const popupHome = el('div', { className: 'ch-home-popup__body' }, [
      el('strong', { className: 'ch-home-popup__title', text: 'Domicile' }),
      home.label ? el('span', { className: 'ch-home-popup__addr', text: String(home.label) }) : null,
    ]);
    markerHome.bindPopup(popupHome, { closeButton: false, className: 'ch-home-popup', offset: [0, -10] });

    if (state.screen === 'home' && !state.tour && state.stops.length === 0) {
      lastBounds = lastBounds ? lastBounds.extend(homePoint) : L.latLngBounds([homePoint]);
    } else if (state.screen === 'summary') {
      const routeRetour = !homeRoute?.coordinates?.length && depot ? cheminRoutier([[depot.lat, depotLng], homePoint]) : null;
      const coords = homeRoute?.coordinates?.length && !homeRoute?.approximate
        ? homeRoute.coordinates.map(([lng, lat]) => [lat, lng])
        : (routeRetour && routeRetour.length >= 2 ? routeRetour : null);
      if (coords) {
        L.polyline(coords, { color: '#FFFFFF', weight: 10, opacity: 1, interactive: false }).addTo(markersLayer);
        L.polyline(coords, { color: '#0A0A0A', weight: 4, opacity: 1, dashArray: '2 9', lineCap: 'round', interactive: false }).addTo(markersLayer);
      }
      lastBounds = lastBounds ? lastBounds.extend(homePoint) : L.latLngBounds([homePoint]);
    }
  }

  // Aperçu de l'adresse sélectionnée sur l'écran Ajouter : épingle rouge à halo.
  if (state.screen === 'add' && state.selectedResult !== null && state.selectedResult !== undefined) {
    const chosen = state.singleResults?.[state.selectedResult];
    const lng = chosen?.lng ?? chosen?.lon;
    if (chosen && Number.isFinite(chosen.lat) && Number.isFinite(lng)) {
      // Maquette D3 : épingle rouge à halo avec « + », étiquette blanche dessous.
      const preview = el('div', { className: 'pl-pin' }, [
        el('span', { className: 'pl-pin__halo' }),
        el('span', { className: 'pl-pin__shape' }, [icon('plus', 16, { stroke: 3 })]),
        el('span', { className: 'pl-pin__label', text: String(chosen.label ?? '').split(',').slice(0, 2).join(',') }),
      ]);
      L.marker([chosen.lat, lng], {
        icon: L.divIcon({
          html: preview.outerHTML,
          className: '',
          iconSize: [40, 48],
          iconAnchor: [20, 46],
        }),
        keyboard: false,
        zIndexOffset: 1000,
      }).addTo(markersLayer);
      lastBounds = lastBounds ?? L.latLngBounds([[chosen.lat, lng]]);
      lastBounds.extend([chosen.lat, lng]);
    }
  }

  const previewPlanifieeChauffeur = state.screen === 'history' && Boolean(state.historyPlanned) && Boolean(preview);
  if ((bodyHasClass('role-bureau') && state.screen === 'tourtype' && preview) || previewPlanifieeChauffeur) {
    clearSegments();
    const actifs = orderedStops.filter((stop) => !stop.skipped && Number.isFinite(stop.lat) && Number.isFinite(stop.lng));
    const couleur = preview.tourColor ?? (previewPlanifieeChauffeur ? '#0A0A0A' : '#D11F2B');
    const hasDepot = depot && Number.isFinite(depot.lat) && Number.isFinite(depotLng);
    const retourDepot = state.settings?.returnToDepot !== false;
    let polylignes = [];
    let suitePreview = [];
    if (Array.isArray(preview.geometry?.coordinates) && preview.geometry.coordinates.length >= 2) {
      polylignes = [preview.geometry.coordinates.map(([lng, lat]) => [lat, lng])];
    } else if (hasDepot && actifs.length > 0) {
      suitePreview = [[depot.lat, depotLng], ...actifs.map((s) => [s.lat, s.lng])];
      if (retourDepot) suitePreview.push([depot.lat, depotLng]);
      polylignes = tronconsRoutiers(suitePreview);
    } else if (actifs.length >= 2) {
      suitePreview = actifs.map((s) => [s.lat, s.lng]);
      polylignes = tronconsRoutiers(suitePreview);
    }
    if (suitePreview.length >= 2) majCapsuleTrace(suitePreview);
    for (const coords of polylignes) {
      if (coords.length < 2) continue;
      L.polyline(coords, {
        color: '#FFFFFF', weight: 10, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false,
      }).addTo(routeLayer);
      L.polyline(coords, {
        color: couleur, weight: 5, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false,
      }).addTo(routeLayer);
    }
    if (polylignes.length > 0) {
      const arretsPreview = [
        ...actifs.map((s) => [s.lat, s.lng]),
        ...(hasDepot ? [[depot.lat, depotLng]] : []),
      ];
      obtenirCoucheFleches(map).maj(
        polylignes.map((points) => ({ points, done: false })),
        arretsPreview,
      );
    }
  } else if (showPlan && activePlan) {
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

  // Bureau ordinateur : premier cadrage à 100 km autour du dépôt, puis la vue reste figée.
  if (estBureauOrdinateur() && !vueBureauFixee) {
    const centre = depotVueBureau(state);
    if (centre && cadrerRayonDepot(centre)) vueBureauFixee = true;
  }

  const insets = mapInsets();
  const homeKey = (state.screen === 'home' || state.screen === 'summary') && home ? `${home.lat},${home.lng}` : '';
  // V1.29 : les marges ne font plus partie de la clé — l'ouverture, la réduction
  // ou l'agrandissement d'une fenêtre ne déclenchent plus de recadrage ici ;
  // planifierRecadrageMarges() s'en charge une fois les marges stabilisées.
  const fitKey = `${state.screen}:${state.fitToken}:${state.stops.length}:${state.tourTypeDetail?.id ?? ''}:${state.historyPlanned?.affectation?.id ?? ''}:${preview?.stops?.length ?? 0}:${preview?.tourColor ?? ''}:${archiveTour?.id ?? ''}:${homeKey}`;
  const screenChanged = lastScreen !== state.screen;
  const fitTokenChanged = dernierFitTokenVvu !== state.fitToken;
  // Un changement de fitToken ou d'écran lève le blocage laissé par un geste manuel.
  if (screenChanged || fitTokenChanged) cadrageBloqueParUtilisateur = false;
  let vientDeCadre = false;
  if (state.screen === 'addpoint' && addPointPoint) {
    // V1.1.2 D3 : formulaire plus haut ; l'épingle reste au centre de la bande de carte libre.
    lastFitKey = fitKey;
    panToVisible(L.latLng(addPointPoint), 15, !screenChanged);
    vientDeCadre = true;
    // La feuille finit de monter après le premier cadrage : recadrage une fois en place.
    if (screenChanged) {
      window.setTimeout(() => {
        if (document.body.dataset.screen === 'addpoint') refreshMapInsets();
      }, 280);
    }
  } else if (lastBounds && (fitKey !== lastFitKey || screenChanged)) {
    lastFitKey = fitKey;
    // Geste manuel en cours : aucun recadrage automatique (la clé reste synchronisée
    // pour éviter un second cadrage à la levée du blocage).
    if (!(cadrageBloqueParUtilisateur && !screenChanged) && !vueBureauGelee()) {
      const isBureauTourType = bodyHasClass('role-bureau') && state.screen === 'tourtype';
      const centreActuel = typeof map.getCenter === 'function' ? map.getCenter() : null;
      const grandSaut = !centreActuel || centreActuel.distanceTo(lastBounds.getCenter()) > 20000;
      mouvementProgramme(() => map.fitBounds(lastBounds, { ...insets, maxZoom: 15, animate: !screenChanged && !isBureauTourType && !grandSaut }));
      vientDeCadre = true;
      marquerCadrage(insets);
    }
  } else if (!lastBounds && (fitKey !== lastFitKey || screenChanged)) {
    lastFitKey = fitKey;
    if (!(cadrageBloqueParUtilisateur && !screenChanged) && !vueBureauGelee()) {
      // Aucun point : recentrage sur Paris plutôt qu'une carte vide.
      // Aucun point : la carte se centre sur la position actuelle (zoom rue), sinon sur Paris.
      if (lastUserPosition) panToVisible(L.latLng(lastUserPosition.lat, lastUserPosition.lng), 15, false);
      else map.setView([48.8566, 2.3522], 12, { animate: false });
      vientDeCadre = true;
    }
  }

  lastScreen = state.screen;
  dernierFitTokenVvu = state.fitToken;

  // À l'entrée d'un écran, le surlignage ne doit pas écraser le cadrage de la tournée
  // en centrant le marqueur sous le panneau : le recentrage manuel reste disponible.
  // V1.29 : le recentrage sur l'arrêt surligné n'a lieu que quand le surlignage CHANGE
  // par rapport au rendu précédent, et jamais dans un rendu qui vient de faire un fitBounds.
  const surlignageChange = state.highlightedStopId !== dernierSurlignageVvu;
  dernierSurlignageVvu = state.highlightedStopId;
  if (state.highlightedStopId && !screenChanged && surlignageChange && !vientDeCadre && !vueBureauGelee()) {
    const marker = stopMarkers.get(state.highlightedStopId);
    if (marker) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      panToVisible(marker.getLatLng(), map.getZoom(), smooth);
    }
  }
}

/** Réservé aux tests : centre et zoom courants de la carte (vérification « dépôt seul »). */
export function cartePourTest() {
  if (!map) return null;
  const center = map.getCenter();
  return {
 lat: Number(center.lat.toFixed(5)), lng: Number(center.lng.toFixed(5)), zoom: map.getZoom(),
 depot: lastDepotPoint ? { lat: lastDepotPoint.lat, lng: lastDepotPoint.lng } : null,
 };
}

/** Recentrage manuel demandé par le bouton flottant, avec un glissement doux.
 *  V1.29 : appui sur « Recentrer » — lève le blocage laissé par un geste manuel
 *  et mémorise les marges utilisées pour le prochain cadrage anti-rebond. */
export function fitCurrentBounds() {
  if (!map) return;
  if (vueBureauGelee()) {
    // Bureau ordinateur : « Tout voir » = retour sur les 100 km autour du dépôt.
    const centre = lastDepotPoint ? L.latLng(lastDepotPoint.lat, lastDepotPoint.lng) : null;
    if (centre) { cadrerRayonDepot(centre, true); return; }
  }
  if (!lastBounds) return;
  cadrageBloqueParUtilisateur = false;
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const insets = mapInsets();
  mouvementProgramme(() => autoriserMouvement(() => map.fitBounds(lastBounds, {
    ...insets,
    maxZoom: 15,
    animate: smooth,
    duration: smooth ? 0.6 : 0,
  })));
  marquerCadrage(insets);
}
