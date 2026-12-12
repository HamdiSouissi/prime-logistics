// V1.3.3 — Barre de menus macOS du bureau (admin / dispatcher, ordinateur).
// Structure, ouverture/fermeture, navigation clavier et cadrage des panneaux.

import { el } from './ui/dom.js';
import { getApercu } from './auth.js';

const DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 600px)';

const SVG_EPINGLE_APPLI = '<svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="#fff"><path d="M12 22s-7-6.3-7-12a7 7 0 0 1 14 0c0 5.7-7 12-7 12z"/></svg>';

// Titres des 8 menus de gauche (le contenu complet est branché au lot 4).
const MENUS_GAUCHE = [
  { id: 'appli', titre: 'Prime Logistics', gras: true, items: () => [] },
  { id: 'fichier', titre: 'Fichier', items: () => [] },
  { id: 'planning', titre: 'Planning', items: () => [] },
  { id: 'tournees', titre: 'Tournées', items: () => [] },
  { id: 'points', titre: 'Points', items: () => [] },
  { id: 'affichage', titre: 'Affichage', items: () => [] },
  { id: 'fenetre', titre: 'Fenêtre', items: () => [] },
  { id: 'aide', titre: 'Aide', items: () => [] },
];

let nav = null;
let zoneGauche = null;
let zoneDroite = null;
let panneauOuvert = null; // { id, bouton, panneau, estMenuGauche, onFermer }
const entreesMenusGauche = []; // [{ id, wrap, bouton, panneau, def }]

function estBarreVisible() {
  if (!nav || nav.hidden) return false;
  if (!document.body?.classList.contains('role-bureau')) return false;
  return Boolean(window.matchMedia?.(DESKTOP_QUERY)?.matches);
}

/** Recale un panneau s'il dépasse à droite de l'écran (marge 8 px). */
export function calerPanneauDansEcran(panneau) {
  if (!panneau || panneau.hidden) return;
  panneau.style.transform = '';
  const rect = panneau.getBoundingClientRect();
  const maxDroite = window.innerWidth - 8;
  if (rect.right > maxDroite) {
    panneau.style.transform = `translateX(${Math.round(maxDroite - rect.right)}px)`;
  }
  const rectApres = panneau.getBoundingClientRect();
  if (rectApres.left < 8) {
    const decalageActuel = Number.parseFloat(panneau.style.transform.replace(/[^-\d.]/g, '')) || 0;
    panneau.style.transform = `translateX(${Math.round(decalageActuel + (8 - rectApres.left))}px)`;
  }
}

export function fermerPanneauBarre({ rendreFocus = false } = {}) {
  if (!panneauOuvert) return;
  const { bouton, panneau, onFermer } = panneauOuvert;
  panneauOuvert = null;
  bouton.classList.remove('is-open');
  bouton.setAttribute('aria-expanded', 'false');
  panneau.hidden = true;
  panneau.style.transform = '';
  onFermer?.();
  if (rendreFocus && bouton.isConnected) {
    bouton.focus({ preventScroll: true });
  }
}

function itemsActifsMenu(panneau) {
  return [...panneau.querySelectorAll('.pl-menu__item:not([aria-disabled="true"])')];
}

function construireContenuMenu(panneau, items) {
  panneau.replaceChildren();
  for (const item of items) {
    if (item.sep) {
      panneau.append(el('div', { className: 'pl-menu__sep', attrs: { role: 'separator' } }));
      continue;
    }
    const disabled = Boolean(item.disabled);
    const btn = el('button', {
      type: 'button',
      className: 'pl-mi pl-menu__item',
      attrs: {
        role: 'menuitem',
        ...(disabled ? { 'aria-disabled': 'true' } : {}),
      },
      on: {
        click: (event) => {
          event.stopPropagation();
          if (disabled) return;
          fermerPanneauBarre();
          item.action?.();
        },
      },
    }, [
      el('span', { className: 'pl-menu__coche', text: item.coche ? '✓' : '' }),
      el('span', { className: 'pl-menu__libelle', text: item.libelle ?? '' }),
      el('span', { className: 'pl-menu__raccourci', text: item.raccourci ?? '' }),
    ]);
    panneau.append(btn);
  }
}

export function ouvrirPanneauBarre({ id, bouton, panneau, estMenuGauche = false, onOuvrir = null, onFermer = null, focusPremier = false }) {
  if (panneauOuvert?.id === id) {
    fermerPanneauBarre();
    return;
  }
  fermerPanneauBarre();
  onOuvrir?.(panneau);
  panneau.hidden = false;
  bouton.classList.add('is-open');
  bouton.setAttribute('aria-expanded', 'true');
  panneauOuvert = { id, bouton, panneau, estMenuGauche, onFermer };
  calerPanneauDansEcran(panneau);
  if (focusPremier) {
    itemsActifsMenu(panneau)[0]?.focus({ preventScroll: true });
  }
}

function ouvrirMenuGauche(entree, { focusPremier = false } = {}) {
  ouvrirPanneauBarre({
    id: `menu:${entree.id}`,
    bouton: entree.bouton,
    panneau: entree.panneau,
    estMenuGauche: true,
    onOuvrir: (p) => construireContenuMenu(p, entree.def.items()),
    focusPremier,
  });
}

function ouvrirMenuGaucheVoisin(delta) {
  if (!panneauOuvert?.estMenuGauche || entreesMenusGauche.length === 0) return;
  const idx = entreesMenusGauche.findIndex((e) => `menu:${e.id}` === panneauOuvert.id);
  if (idx < 0) return;
  const prochain = entreesMenusGauche[(idx + delta + entreesMenusGauche.length) % entreesMenusGauche.length];
  ouvrirMenuGauche(prochain, { focusPremier: true });
}

function gererClavierMenu(event, panneau, { avecMenusVoisins = false } = {}) {
  const actifs = itemsActifsMenu(panneau);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (actifs.length === 0) return;
    const i = actifs.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const cible = i < 0 ? (step > 0 ? 0 : actifs.length - 1) : (i + step + actifs.length) % actifs.length;
    actifs[cible]?.focus({ preventScroll: true });
    return;
  }
  if (avecMenusVoisins && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
    event.preventDefault();
    ouvrirMenuGaucheVoisin(event.key === 'ArrowRight' ? 1 : -1);
    return;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    const courant = document.activeElement;
    if (courant instanceof HTMLElement && panneau.contains(courant) && courant.classList.contains('pl-menu__item')) {
      event.preventDefault();
      courant.click();
    }
  }
}

function construireMenusGauche() {
  entreesMenusGauche.length = 0;
  zoneGauche.replaceChildren();
  for (const def of MENUS_GAUCHE) {
    const iconeAppli = def.gras ? el('span', { className: 'pl-mb-app-ic', attrs: { 'aria-hidden': 'true' } }) : null;
    if (iconeAppli) iconeAppli.innerHTML = SVG_EPINGLE_APPLI;
    const bouton = el('button', {
      type: 'button',
      className: `pl-mi pl-mb-titre${def.gras ? ' pl-mb-titre--appli' : ''}`,
      attrs: {
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
      },
      on: {
        click: (event) => {
          event.stopPropagation();
          if (panneauOuvert?.id === `menu:${def.id}`) fermerPanneauBarre();
          else ouvrirMenuGauche(entree);
        },
        mouseenter: () => {
          if (panneauOuvert?.estMenuGauche && panneauOuvert.id !== `menu:${def.id}`) {
            ouvrirMenuGauche(entree);
          }
        },
        keydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
            event.preventDefault();
            ouvrirMenuGauche(entree, { focusPremier: true });
          } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            if (panneauOuvert?.estMenuGauche) {
              event.preventDefault();
              ouvrirMenuGaucheVoisin(event.key === 'ArrowRight' ? 1 : -1);
            }
          }
        },
      },
    }, [iconeAppli, document.createTextNode(def.titre)]);

    const panneau = el('div', {
      className: 'pl-menu pl-verre',
      attrs: {
        role: 'menu',
        'aria-label': def.titre,
        hidden: 'hidden',
      },
      on: {
        keydown: (event) => gererClavierMenu(event, panneau, { avecMenusVoisins: true }),
      },
    });

    const wrap = el('div', { className: 'pl-mb-wrap' }, [bouton, panneau]);
    const entree = { id: def.id, wrap, bouton, panneau, def };
    entreesMenusGauche.push(entree);
    zoneGauche.append(wrap);
  }
}

/** Crée et monte la barre de menus en premier enfant de #bureau-root. */
export function initBarreMenus() {
  const bureauRoot = document.getElementById('bureau-root');
  if (!bureauRoot || document.getElementById('pl-menubar')) return;

  zoneGauche = el('div', { className: 'pl-mb-gauche', attrs: { role: 'menubar' } });
  zoneDroite = el('div', { className: 'pl-mb-droite' });
  nav = el('nav', {
    className: 'pl-menubar',
    attrs: {
      id: 'pl-menubar',
      'aria-label': 'Barre de menus',
      hidden: 'hidden',
    },
  }, [zoneGauche, zoneDroite]);

  construireMenusGauche();
  bureauRoot.prepend(nav);

  // Clic ailleurs (y compris sur la carte) : ferme le panneau ouvert.
  document.addEventListener('pointerdown', (event) => {
    if (!panneauOuvert) return;
    if (nav && event.target instanceof Node && nav.contains(event.target)) return;
    fermerPanneauBarre();
  }, true);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && panneauOuvert && estBarreVisible()) {
      event.preventDefault();
      event.stopPropagation();
      fermerPanneauBarre({ rendreFocus: true });
    }
  });
}

/** Met à jour la visibilité et l'état de la barre de menus. */
export function majBarreMenus() {
  if (!nav) return;
  const bureau = Boolean(document.body?.classList.contains('role-bureau'));
  const apercu = getApercu() !== null;
  const afficher = bureau && !apercu;
  nav.hidden = !afficher;
  if (!afficher) {
    fermerPanneauBarre();
  }
}
