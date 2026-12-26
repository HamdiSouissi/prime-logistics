// V1.3.x — Lot D : mini-fenêtre « Ajouter des points » pour Tournée libre.
// Ordinateur : panneau de verre 420 px à droite de Tournée libre.
// Mobile : feuille de verre par-dessus Tournée libre (90 % de hauteur).

import { clear, el } from '../ui/dom.js';
import { basUtile, bornerFenetre } from '../ui/zone-bureau.js';
import { getMapInstance, getRepartitionLayer } from '../map.js';
import { notifierBureau } from '../liquid-glass.js';
import { normalizeSearchKey } from '../storage.js';
import { enseigneColor, enseigneLabel, nomArret } from '../v11.js';
import { libelleTypesPoints } from '../activite-config.js';

const DESKTOP_QUERY = '(min-width: 1024px) and (min-height: 600px)';
const MAX_POINTS = 50;
const TRANCHE_RENDU = 150;
const DELAI_RECHERCHE_MS = 120;
const SVG_NS = 'http://www.w3.org/2000/svg';

let etatPopup = null;

function estOrdinateur() {
  return Boolean(globalThis.window?.matchMedia?.(DESKTOP_QUERY)?.matches);
}

function iconeLoupe() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', '11');
  c.setAttribute('cy', '11');
  c.setAttribute('r', '7');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M20 20l-3.8-3.8');
  svg.append(c, p);
  return svg;
}

/** Retourne le nom et l'adresse normalisés pour l'affichage. */
function libellePoint(point) {
  return nomArret({
    nom: point?.nom ?? '',
    label: point?.adresse ?? point?.label ?? '',
    enseigne: point?.enseigne ?? '',
  });
}

/** Lettre d'en-tête iOS (A-Z ou '#'). */
function initialeSection(nom) {
  const brut = String(nom ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const c = brut.charAt(0);
  return c >= 'A' && c <= 'Z' ? c : '#';
}

/**
 * Filtre et trie les points non archivés selon la recherche (sans accents, mots dans le désordre)
 * et le filtre de type ('tous' | 'magasin' | 'boutique').
 */
export function filtrerPoints(places, recherche = '', filtreType = 'tous') {
  const liste = Array.isArray(places) ? places.filter((p) => !p?.archive) : [];
  const mots = normalizeSearchKey(recherche).split(' ').filter(Boolean);

  const filtres = liste.filter((p) => {
    if (filtreType === 'magasin' && p?.type === 'boutique') return false;
    if (filtreType === 'boutique' && p?.type !== 'boutique') return false;
    if (mots.length === 0) return true;
    const ens = p?.enseigne ? enseigneLabel(p.enseigne) : '';
    const cle = normalizeSearchKey(`${p?.nom ?? ''} ${p?.adresse ?? ''} ${p?.label ?? ''} ${p?.ville ?? ''} ${p?.enseigne ?? ''} ${ens}`);
    return mots.every((mot) => cle.includes(mot));
  });

  return filtres.sort((a, b) => libellePoint(a).nom.localeCompare(libellePoint(b).nom, 'fr', { sensitivity: 'base' }));
}

/**
 * Calcule la liste finale des points après validation :
 * conserve les points initiaux encore cochés dans leur ordre, puis ajoute les nouveaux dans l'ordre de coche.
 */
export function fusionnerSelectionPoints(pointsInitiaux, selectionOrdonneeIds, placesById) {
  const retenus = new Set(selectionOrdonneeIds.map((id) => String(id)));
  const resultat = [];
  const vus = new Set();

  for (const pt of Array.isArray(pointsInitiaux) ? pointsInitiaux : []) {
    const pid = String(pt?.id ?? '');
    if (pid === '' || !retenus.has(pid) || vus.has(pid)) continue;
    vus.add(pid);
    resultat.push(placesById.get(pid) ?? pt);
  }
  for (const rawId of selectionOrdonneeIds) {
    const pid = String(rawId);
    if (vus.has(pid)) continue;
    const pt = placesById.get(pid);
    if (!pt) continue;
    vus.add(pid);
    resultat.push(pt);
  }
  return resultat;
}

/** Ferme la mini-fenêtre sans valider. */
export function fermerSelecteurPoints() {
  if (!etatPopup) return;
  const { panneau, minuteur, onKey, onResize, onFermer, suivi } = etatPopup;
  if (minuteur) window.clearTimeout(minuteur);
  suivi?.disconnect();
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', onResize);
  panneau.remove();
  etatPopup = null;
  onFermer?.();
}

/**
 * Ouvre la mini-fenêtre « Ajouter des points ».
 * @param {object} opts
 * @param {Array} opts.places
 * @param {Array} opts.selectionInitiale
 * @param {HTMLElement|null} opts.ancreEl
 * @param {(points: Array) => void} opts.onValider
 * @param {() => void} [opts.onFermer]
 */
export function ouvrirSelecteurPoints({ places = [], selectionInitiale = [], ancreEl = null, onValider, onFermer } = {}) {
  fermerSelecteurPoints();

  const bureauRoot = document.getElementById('bureau-root');
  if (!bureauRoot) return;

  const placesActives = Array.isArray(places) ? places.filter((p) => !p?.archive) : [];
  const placesById = new Map(placesActives.map((p) => [String(p.id), p]));
  for (const pt of selectionInitiale) {
    const pid = String(pt?.id ?? '');
    if (pid !== '' && !placesById.has(pid)) placesById.set(pid, pt);
  }

  const initIds = new Set(selectionInitiale.map((p) => String(p?.id ?? '')).filter(Boolean));
  const selectionOrdre = [...initIds];
  const selectionSet = new Set(selectionOrdre);

  let recherche = '';
  let filtreType = 'tous';
  let limiteRendue = TRANCHE_RENDU;
  let filtresCourants = filtrerPoints(placesActives, recherche, filtreType);

  const panneau = el('section', {
    className: 'win tl-pts-win',
    attrs: {
      id: 'tourneelibre-points-win',
      role: 'dialog',
      'aria-label': 'Ajouter des points',
      'aria-modal': estOrdinateur() ? 'false' : 'true',
    },
  });

  const positionnerPanneau = () => {
    if (!estOrdinateur()) {
      panneau.classList.add('is-mobile');
      panneau.style.left = '';
      panneau.style.top = '';
      panneau.style.width = '';
      panneau.style.height = '';
      return;
    }
    panneau.classList.remove('is-mobile');
    const rect = ancreEl?.getBoundingClientRect();
    const largeur = 420;
    const left = rect
      ? Math.min(Math.round(rect.right + 12), Math.max(16, window.innerWidth - largeur - 16))
      : 420;
    const top = rect ? Math.round(rect.top) : 44;
    const g = bornerFenetre(
      { x: left, y: top, w: largeur, h: rect ? Math.round(rect.height) : Math.max(320, basUtile() - top) },
      { largeurMin: largeur, hauteurMin: 280, hautMin: 40 },
    );
    panneau.style.left = `${left}px`;
    panneau.style.top = `${g.y}px`;
    panneau.style.width = `${largeur}px`;
    panneau.style.height = `${g.h}px`;
  };

  // Poignée mobile + barre de titre avec uniquement la pastille fermer.
  const poignee = el('div', { className: 'tl-pts-handle', attrs: { 'aria-hidden': 'true' } });
  const pastilleFermer = el('button', {
    type: 'button',
    className: 'lg-tl__b lg-tl__b--fermer tl-pts-close',
    attrs: { 'aria-label': 'Fermer' },
    on: { click: () => fermerSelecteurPoints() },
  });
  const enTete = el('div', { className: 'tb tl-pts-tb' }, [
    el('span', { className: 'tb-title', text: 'Ajouter des points' }),
    pastilleFermer,
  ]);

  // Recherche
  const inputRecherche = el('input', {
    className: 'tt-search__input',
    attrs: {
      type: 'search',
      id: 'tl-pts-search',
      placeholder: 'Rechercher un nom, une adresse, une enseigne, une ville',
      autocomplete: 'off',
      'aria-label': 'Rechercher un point',
    },
  });
  const champRecherche = el('label', { className: 'tt-search tl-pts-search', attrs: { for: 'tl-pts-search' } }, [
    iconeLoupe(),
    inputRecherche,
  ]);

  // Segmenté Tous · Magasins · Boutiques
  const seg = el('div', { className: 'tl-seg tl-pts-seg', attrs: { role: 'tablist', 'aria-label': 'Filtrer par type' } });
  const segBoutons = [
    ['tous', 'Tous'],
    ['magasin', libelleTypesPoints('magasin')],
    ['boutique', libelleTypesPoints('boutique')],
  ].map(([cle, label]) => el('button', {
    type: 'button',
    className: `tl-seg__btn${filtreType === cle ? ' is-active' : ''}`,
    dataset: { filtre: cle },
    attrs: { role: 'tab', 'aria-selected': String(filtreType === cle) },
    text: label,
    on: {
      click: () => {
        if (filtreType === cle) return;
        filtreType = cle;
        for (const b of segBoutons) {
          const actif = b.dataset.filtre === filtreType;
          b.classList.toggle('is-active', actif);
          b.setAttribute('aria-selected', String(actif));
        }
        limiteRendue = TRANCHE_RENDU;
        appliquerFiltre();
      },
    },
  }));
  seg.append(...segBoutons);

  const corps = el('div', { className: 'win-body tl-pts-body' });
  const listeWrap = el('div', { className: 'tl-pts-list' });
  corps.append(champRecherche, seg, listeWrap);

  // Pied fixe
  const lblCompte = el('span', { className: 'tl-pts-count num' });
  const btnEffacer = el('button', {
    type: 'button',
    className: 'tl-pts-clear',
    text: 'Tout effacer',
    on: {
      click: () => {
        selectionSet.clear();
        selectionOrdre.length = 0;
        synchroniserCasesEtPied();
        dessinerCarteSelecteur();
      },
    },
  });
  const btnValider = el('button', {
    type: 'button',
    className: 'pill pk tl-pts-valider',
    on: {
      click: () => {
        const finale = fusionnerSelectionPoints(selectionInitiale, selectionOrdre, placesById);
        fermerSelecteurPoints();
        onValider?.(finale);
      },
    },
  });
  const pied = el('div', { className: 'tl-pts-foot' }, [
    el('div', { className: 'tl-pts-foot__left' }, [lblCompte, btnEffacer]),
    btnValider,
  ]);

  panneau.append(poignee, enTete, corps, pied);
  bureauRoot.append(panneau);
  positionnerPanneau();

  const togglePoint = (pid, { scrollSiCoche = false } = {}) => {
    const id = String(pid);
    if (selectionSet.has(id)) {
      selectionSet.delete(id);
      const idx = selectionOrdre.indexOf(id);
      if (idx >= 0) selectionOrdre.splice(idx, 1);
    } else {
      if (selectionSet.size >= MAX_POINTS) {
        notifierBureau(`Maximum ${MAX_POINTS} points par tournée libre.`, { ton: 'danger' });
        synchroniserCasesEtPied();
        return;
      }
      selectionSet.add(id);
      selectionOrdre.push(id);
    }
    synchroniserCasesEtPied();
    dessinerCarteSelecteur();
    if (scrollSiCoche) {
      scrollerVersPoint(id);
    }
  };

  function synchroniserCasesEtPied() {
    const n = selectionSet.size;
    lblCompte.textContent = n <= 1 ? `${n} sélectionné` : `${n} sélectionnés`;
    btnEffacer.hidden = n === 0;

    let ajoutes = 0;
    let retires = 0;
    for (const id of selectionSet) {
      if (!initIds.has(id)) ajoutes++;
    }
    for (const id of initIds) {
      if (!selectionSet.has(id)) retires++;
    }
    if (ajoutes > 0) {
      btnValider.textContent = `Ajouter (${ajoutes})`;
    } else if (retires > 0 || n > 0) {
      btnValider.textContent = 'Valider';
    } else {
      btnValider.textContent = 'Ajouter (0)';
    }
    btnValider.disabled = n === 0 && retires === 0;

    for (const cb of listeWrap.querySelectorAll('input.rep-cb[data-point-id]')) {
      cb.checked = selectionSet.has(String(cb.dataset.pointId));
    }
  }

  function scrollerVersPoint(pid) {
    const idx = filtresCourants.findIndex((p) => String(p.id) === String(pid));
    if (idx < 0) return;
    if (idx >= limiteRendue) {
      limiteRendue = idx + TRANCHE_RENDU;
      rendreListe();
    }
    const row = listeWrap.querySelector(`[data-point-row="${CSS.escape(String(pid))}"]`);
    row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }

  function rendreListe() {
    clear(listeWrap);
    if (filtresCourants.length === 0) {
      const msg = recherche.trim() !== ''
        ? `Aucun point ne correspond à « ${recherche.trim()} »`
        : 'Aucun point disponible.';
      listeWrap.append(el('div', { className: 'tl-empty', text: msg }));
      return;
    }

    const visibles = filtresCourants.slice(0, limiteRendue);
    let lettreCourante = null;
    let carteCourante = null;

    for (const p of visibles) {
      const pid = String(p.id);
      const { nom, adresse } = libellePoint(p);
      const lettre = initialeSection(nom);
      if (lettre !== lettreCourante) {
        lettreCourante = lettre;
        listeWrap.append(el('div', { className: 'tl-pts-letter', text: lettre }));
        carteCourante = el('div', { className: 'gc tl-pts-group' });
        listeWrap.append(carteCourante);
      }

      const cb = el('input', {
        className: 'rep-cb tl-cb',
        attrs: { type: 'checkbox', checked: selectionSet.has(pid), 'aria-label': `Sélectionner ${nom}` },
        dataset: { pointId: pid },
        on: {
          change: () => togglePoint(pid),
        },
      });

      const pastille = el('span', {
        className: 'tl-pts-dot',
        style: { background: enseigneColor(p) },
        attrs: { 'aria-hidden': 'true' },
      });

      const ligne = el('label', {
        className: 'row rep-check-row tl-pts-row',
        dataset: { pointRow: pid },
      }, [
        cb,
        pastille,
        el('span', { className: 'rep-check-row__txt' }, [
          el('strong', { className: 'rep-check-row__nom', text: nom }),
          adresse ? el('span', { className: 'rep-check-row__adr', text: adresse }) : null,
        ]),
      ]);
      carteCourante.append(ligne);
    }

    if (filtresCourants.length > visibles.length) {
      const restants = filtresCourants.length - visibles.length;
      listeWrap.append(el('button', {
        type: 'button',
        className: 'tl-pts-more',
        text: restants > 1 ? `Afficher les ${restants} points suivants` : 'Afficher le point suivant',
        on: {
          click: () => {
            limiteRendue += TRANCHE_RENDU;
            rendreListe();
          },
        },
      }));
    }
  }

  function dessinerCarteSelecteur() {
    const carte = getMapInstance();
    const calque = getRepartitionLayer();
    if (!carte || !calque || !window.L) return;

    calque.clearLayers();
    const interactif = estOrdinateur();

    for (const p of filtresCourants) {
      const lat = Number(p?.lat);
      const lng = Number(p?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const pid = String(p.id);
      const coche = selectionSet.has(pid);
      const marker = window.L.marker([lat, lng], {
        icon: window.L.divIcon({
          className: '',
          html: `<div class="tl-map-dot${coche ? ' is-selected' : ''}"></div>`,
          iconSize: [coche ? 16 : 12, coche ? 16 : 12],
          iconAnchor: [coche ? 8 : 6, coche ? 8 : 6],
        }),
        zIndexOffset: coche ? 240 : 100,
        keyboard: false,
        interactive: interactif,
      });
      if (interactif) {
        marker.on('click', () => togglePoint(pid, { scrollSiCoche: true }));
      }
      marker.addTo(calque);
    }
  }

  function appliquerFiltre() {
    filtresCourants = filtrerPoints(placesActives, recherche, filtreType);
    rendreListe();
    dessinerCarteSelecteur();
  }

  // Chargement paresseux au défilement si > TRANCHE_RENDU.
  corps.addEventListener('scroll', () => {
    if (filtresCourants.length <= limiteRendue) return;
    if (corps.scrollTop + corps.clientHeight >= corps.scrollHeight - 180) {
      limiteRendue += TRANCHE_RENDU;
      rendreListe();
    }
  });

  inputRecherche.addEventListener('input', () => {
    recherche = inputRecherche.value;
    if (etatPopup?.minuteur) window.clearTimeout(etatPopup.minuteur);
    const t = window.setTimeout(() => {
      limiteRendue = TRANCHE_RENDU;
      appliquerFiltre();
    }, DELAI_RECHERCHE_MS);
    if (etatPopup) etatPopup.minuteur = t;
  });

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      fermerSelecteurPoints();
    }
  };
  const onResize = () => positionnerPanneau();

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  // Suit la fenêtre parente quand elle bouge ou change de taille.
  let suivi = null;
  if (ancreEl && typeof MutationObserver === 'function') {
    suivi = new MutationObserver(() => positionnerPanneau());
    suivi.observe(ancreEl, { attributes: true, attributeFilter: ['style', 'class'] });
  }

  etatPopup = { panneau, minuteur: 0, onKey, onResize, onFermer, suivi };

  appliquerFiltre();
  synchroniserCasesEtPied();
  window.setTimeout(() => inputRecherche.focus({ preventScroll: true }), 30);
}
