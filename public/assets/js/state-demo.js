// Données factices de démonstration : ce fichier n'est importé qu'en environnement dev.
import { SCREENS, getState, installDemo, resetState, setState } from './state.js';

const DEMO_DEPOT = {
  label: '12 rue de la République, 69002 Lyon',
  lat: 45.7574,
  lng: 4.8352,
};

const DEMO_STOPS = [
  { id: 's1', label: '34 cours Lafayette, 69003 Lyon', lat: 45.7597, lng: 4.8519 },
  { id: 's2', label: '8 avenue Jean Jaurès, 69007 Lyon', lat: 45.7468, lng: 4.8482 },
  { id: 's3', label: '15 quai Rambaud, 69002 Lyon', lat: 45.7438, lng: 4.8224 },
];

// Tracé factice : Bellecour → Part-Dieu → Jean Jaurès → Confluence → dépôt.
const DEMO_GEOMETRY = {
  type: 'LineString',
  coordinates: [
    [4.8352, 45.7574], [4.8385, 45.7556], [4.8428, 45.7531], [4.8471, 45.7518],
    [4.8519, 45.7597], [4.8505, 45.7551], [4.8482, 45.7468], [4.8361, 45.7449],
    [4.8224, 45.7438], [4.8276, 45.7491], [4.8340, 45.7534], [4.8352, 45.7574],
  ],
};

const DEMO_TOUR = {
  order: ['s2', 's1', 's3'],
  legs: [
    { from: 'depot', to: 's2', duration_s: 540, distance_m: 3100 },
    { from: 's2', to: 's1', duration_s: 420, distance_m: 2600 },
    { from: 's1', to: 's3', duration_s: 780, distance_m: 5100 },
    { from: 's3', to: 'depot', duration_s: 600, distance_m: 3900 },
  ],
  total_duration_s: 2340,
  total_distance_m: 14700,
  geometry: DEMO_GEOMETRY,
  traffic: false,
  algorithm: 'exact',
  summary: 'La Presqu’île d’abord, Lyon 7 en dernier.',
};

const SCENARIOS = [
  ['Accueil · 3 arrêts', 'default'],
  ['Dépôt sans adresse', 'depot-only'],
  ['Premier lancement', 'empty'],
  ['Ajouter une adresse', 'add-single'],
  ['Adresse du dépôt', 'depot-add'],
  ['Coller une liste', 'add'],
  ['Calcul en cours', 'loading'],
  ['Erreur de service', 'error'],
  ['Hors ligne', 'offline'],
  ['Tournée optimisée', 'tour'],
];

function apply(name) {
  resetState();

  if (name === 'empty') {
    setState({ depot: null, stops: [], tour: null });
    return;
  }
  if (name === 'depot-only') {
    setState({ stops: [], tour: null });
    return;
  }
  if (name === 'loading') {
    setState({ loading: 'optimize' });
    return;
  }
  if (name === 'error') {
    setState({
      error: {
        code: 'ROUTING_UNAVAILABLE',
        message: 'Le service de calcul est momentanément indisponible. Réessayez dans un instant.',
      },
    });
    return;
  }
  if (name === 'offline') {
    setState({ offline: true });
    return;
  }
  if (name === 'add') {
    setState({ screen: SCREENS.ADD, addMode: 'addresses', addTab: 'paste' });
    return;
  }
  if (name === 'add-single') {
    setState({ screen: SCREENS.ADD, addMode: 'addresses', addTab: 'single' });
    return;
  }
  if (name === 'depot-add') {
    setState({ screen: SCREENS.ADD, addMode: 'depot', addTab: 'single' });
    return;
  }
  if (name === 'tour') {
    setState({ screen: SCREENS.TOUR, tour: DEMO_TOUR, fitToken: getState().fitToken + 1 });
    return;
  }

  setState({
    depot: { ...DEMO_DEPOT },
    stops: DEMO_STOPS.map((stop) => ({ ...stop })),
    tour: null,
  });
}

installDemo({ tour: DEMO_TOUR, scenarios: SCENARIOS, apply });
