// V1.2 Design LG — socle « Liquid Glass » de l'encadrement (admin, dispatcher).
// Pose body.role-bureau (écrans de bureau, fenêtre au-dessus de la carte) et
// body.lg-auth (écran Connexion, commun aux trois rôles), construit le Dock des
// 9 destinations de la spécification. Le chauffeur et le mode sans compte ne
// reçoivent aucune classe : leur design V1.1 (« Clarté ») reste inchangé.

import { el } from './ui/dom.js';
import { getUtilisateur } from './auth.js';
import { pickImportFile } from './import-actions.js';
import { SCREENS, setState } from './state.js';

/** Écrans présentés dans la fenêtre « bureau » (design LG). */
export const ECRANS_BUREAU = new Set([
  SCREENS.PLANNING,
  SCREENS.AFFECTATION,
  SCREENS.TOURTYPES,
  SCREENS.TOURTYPE,
  SCREENS.ADDPOINT,
  SCREENS.IMPORTREVIEW,
  SCREENS.EQUIPE,
  SCREENS.RGPD,
  SCREENS.SETTINGS,
  SCREENS.EN_DIRECT,
  SCREENS.STATISTIQUES,
  SCREENS.POINTS,
]);

/** L'utilisateur connecté est un administrateur ou un dispatcher. */
export function estBureau() {
  const utilisateur = getUtilisateur();
  return utilisateur !== null && utilisateur.role !== 'chauffeur';
}

/** Glyphe d'une case du Dock (SVG inline, blanc sauf camionnette noire). */
const GLYPHES = {
  calendrier: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8 3v4M16 3v4M8 14h3M8 17h8"/></svg>',
  epingle: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s6-5.8 6-10a6 6 0 1 0-12 0c0 4.2 6 10 6 10Z"/><circle cx="12" cy="11" r="2.4"/></svg>',
  trace: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 18c4-1 5-4 4-7s2-5 6-5"/><circle cx="5" cy="18.5" r="2.2"/><circle cx="15.5" cy="5.5" r="2.2"/><circle cx="15.5" cy="5.5" r="1" fill="#E5202E" stroke="none"/></svg>',
  silhouettes: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="16.8" cy="9.5" r="2.4"/><path d="M15 15.4A4.8 4.8 0 0 1 21 19"/></svg>',
  barres: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 20v-6M12 20V8M18 20v-9"/></svg>',
  devanture: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h16v11H4z"/><path d="M3.5 9 5 4h14l1.5 5"/><path d="M9.5 20v-6h5v6"/></svg>',
  document: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M9 12h6M9 16h6"/></svg>',
  camionnette: '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M2 7h12v9H2z" fill="none" stroke="#111113" stroke-width="1.9" stroke-linejoin="round"/><path d="M14 10h4l3 3.2V16h-7z" fill="none" stroke="#111113" stroke-width="1.9" stroke-linejoin="round"/><circle cx="6.5" cy="17.6" r="1.9" fill="none" stroke="#111113" stroke-width="1.9"/><circle cx="17.3" cy="17.6" r="1.9" fill="none" stroke="#111113" stroke-width="1.9"/><circle cx="8.4" cy="11.4" r="1.6" fill="#E5202E"/><circle cx="12" cy="11.4" r="1.6" fill="#E5202E"/></svg>',
  roue: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.4 5.4 7.2 7.2M16.8 16.8l1.8 1.8M18.6 5.4 16.8 7.2M7.2 16.8 5.4 18.6"/></svg>',
};

/** Destinations du Dock, dans l'ordre de la spécification. */
const DESTINATIONS = [
  {
    cle: 'planning', nom: 'Planning', ecran: SCREENS.PLANNING, glyphe: GLYPHES.calendrier,
    fond: 'linear-gradient(180deg, #5AB0FF, #0A6CE0)',
  },
  {
    cle: 'endirect', nom: 'En direct', ecran: SCREENS.EN_DIRECT, glyphe: GLYPHES.epingle,
    fond: 'linear-gradient(180deg, #FF6B6B, #D11F2B 55%, #B3141F)',
  },
  {
    cle: 'tournees', nom: 'Tournées', ecran: SCREENS.TOURTYPES, glyphe: GLYPHES.trace,
    fond: 'linear-gradient(180deg, #4A4A4F, #111113)',
  },
  {
    cle: 'equipe', nom: 'Équipe', ecran: SCREENS.EQUIPE, glyphe: GLYPHES.silhouettes,
    fond: 'linear-gradient(180deg, #8E8CF5, #5856D6)',
  },
  {
    cle: 'stats', nom: 'Statistiques', ecran: SCREENS.STATISTIQUES, glyphe: GLYPHES.barres,
    fond: 'linear-gradient(180deg, #5AD8E6, #0E8F9C)',
  },
  {
    cle: 'points', nom: 'Points', ecran: SCREENS.POINTS, glyphe: GLYPHES.devanture,
    fond: 'linear-gradient(180deg, #FFD866, #F59E0B)',
  },
  {
    cle: 'importer', nom: 'Importer', ecran: SCREENS.IMPORTREVIEW, glyphe: GLYPHES.document,
    fond: 'linear-gradient(180deg, #5FDB7E, #1E9E43)',
  },
  {
    cle: 'matournee', nom: 'Ma tournée', ecran: SCREENS.HOME, glyphe: GLYPHES.camionnette,
    fond: 'linear-gradient(180deg, #FFFFFF, #E7E9EE)',
  },
  {
    cle: 'reglages', nom: 'Réglages', ecran: SCREENS.SETTINGS, glyphe: GLYPHES.roue,
    fond: 'linear-gradient(180deg, #C7C7CC, #7C7C82)',
  },
];

let dock = null;
let depotDock = true;

/** Marque les sections d'écran comme fenêtres (styles sous body.role-bureau). */
function marquerFenetres() {
  for (const section of document.querySelectorAll('section.screen')) {
    section.classList.add('win');
  }
}

/** Construit le Dock une fois pour toutes (9 icônes dans l'ordre de la spec). */
function construireDock() {
  const track = el('div', { className: 'lg-dock__track' });
  for (const destination of DESTINATIONS) {
    const item = el('button', {
      type: 'button',
      className: 'lg-dock__item',
      dataset: { cle: destination.cle },
      attrs: { 'aria-label': destination.nom },
      on: {
        click: () => {
          // « Importer » lance le choix de fichier ; les autres ouvrent l'écran.
          if (destination.cle === 'importer') {
            pickImportFile();
            return;
          }
          setState({ screen: destination.ecran });
        },
      },
    }, [
      el('span', { className: 'lg-dock__icon', style: { background: destination.fond } }, [
        glyphe(destination.glyphe),
      ]),
      el('span', { className: 'lg-dock__name', text: destination.nom }),
      el('span', { className: 'lg-dock__dot', attrs: { 'aria-hidden': 'true' } }),
    ]);
    track.append(item);
  }
  dock = el('nav', { className: 'lg', attrs: { id: 'lg-dock', 'aria-label': 'Navigation du bureau' } }, [track]);
  document.body.append(dock);
}

/** Rend un SVG de glyphe à partir de son balisage inline (contenu statique). */
function glyphe(balisage) {
  const boite = el('span', { attrs: { 'aria-hidden': 'true' } });
  boite.innerHTML = balisage;
  return boite;
}

/** Met le point sur l'écran ouvert et fait défiler le Dock jusqu'à son icône. */
function majDock(ecran) {
  if (dock === null) return;
  const cle = DESTINATIONS.find((destination) => destination.ecran === ecran)
    ?? (ecran === SCREENS.AFFECTATION ? DESTINATIONS.find((d) => d.cle === 'planning') : null)
    ?? (ecran === SCREENS.TOURTYPE || ecran === SCREENS.ADDPOINT ? DESTINATIONS.find((d) => d.cle === 'tournees') : null);
  for (const item of dock.querySelectorAll('.lg-dock__item')) {
    item.classList.toggle('is-active', cle !== null && item.dataset.cle === cle.cle);
    item.setAttribute('aria-current', cle !== null && item.dataset.cle === cle.cle ? 'page' : 'false');
  }
  const actif = cle === null ? null : dock.querySelector(`.lg-dock__item[data-cle="${cle.cle}"]`);
  const track = dock.querySelector('.lg-dock__track');
  if (actif === null || track === null) return;
  const cible = actif.offsetLeft - (track.clientWidth - actif.offsetWidth) / 2;
  const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Ouverture du Dock : défilé immédiat jusqu'à l'icône active (jamais au-delà).
  track.scrollTo({ left: Math.max(0, cible), behavior: depotDock || reduit ? 'auto' : 'smooth' });
  depotDock = false;
}

/** Branche le socle (une fois) : fenêtres + Dock. */
export function initLiquidGlass() {
  marquerFenetres();
  construireDock();
}

/** Applique le mode courant : classes de rôle et Dock. */
export function majModeBureau(state) {
  const bureau = estBureau() && ECRANS_BUREAU.has(state.screen);
  document.body.classList.toggle('role-bureau', bureau);
  document.body.classList.toggle('lg-auth', state.screen === SCREENS.LOGIN);
  if (!bureau) {
    return;
  }
  majDock(state.screen);
}