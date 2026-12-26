// V1.3.x — Lot C : fenêtre « Tournée libre » style Apple (admin, dispatcher).
// Création ponctuelle, réutilisation depuis l'Historique et alerte de renommage.

import { clear, el } from '../ui/dom.js';
import { creerChampHeure } from '../ui/heure-24h.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { getEntreprise } from '../auth.js';
import { initialesNom, prenomDe } from '../bureau-format.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { clearRepartitionLayer, getMapInstance, getRepartitionLayer } from '../map.js';
import { chargerPlanning, viderCachePlanning } from '../planning-actions.js';
import { getState, SCREENS, setState } from '../state.js';
import { nomArret } from '../v11.js';
import { creerIndicateurActivite } from '../ui/lg-activity.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { estLibreSurCreneau, ouvrirAlerteConflitHoraire, pulserElement } from '../ui/conflit-horaire.js';
import { enregistrerGardeFermeture } from '../lg-windows.js';
import { fermerSelecteurPoints, ouvrirSelecteurPoints } from './tournee-libre-points.js';
import { aEnseigne, libelleTypesPoints } from '../activite-config.js';

const MAX_POINTS = 50;
const HEURE_DEFAUT = '05:30';
const SVG_NS = 'http://www.w3.org/2000/svg';

function aujourdHuiIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function ajouterJoursIso(dateIso, jours) {
  const d = new Date(`${dateIso}T12:00:00`);
  d.setDate(d.getDate() + jours);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nomDefautPourDate(dateIso) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(dateIso ?? ''));
  if (!m) return 'Tournée libre';
  return `Tournée libre ${m[2]}/${m[1]}`;
}

function formaterDateCourte(dateIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateIso ?? ''))) return '';
  const d = new Date(`${dateIso}T12:00:00`);
  return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
}

function libellePoint(point) {
  return nomArret({
    nom: point?.nom ?? '',
    label: point?.adresse ?? point?.label ?? '',
    enseigne: point?.enseigne ?? '',
  });
}

function svgCrayon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z');
  svg.append(p);
  return svg;
}

function svgEpingle() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '28');
  svg.setAttribute('height', '28');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M12 21s-6-5.6-6-10.5a6 6 0 1 1 12 0C18 15.4 12 21 12 21z');
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', '12');
  c.setAttribute('cy', '10.5');
  c.setAttribute('r', '2.2');
  svg.append(p, c);
  return svg;
}

function svgPlus() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M12 5v14M5 12h14');
  svg.append(p);
  return svg;
}

/** Vérifie si les 4 champs obligatoires d'une tournée libre sont renseignés. */
export function estFormulaireValide(etatForm, aujourdHui = aujourdHuiIso()) {
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(String(etatForm?.date ?? '')) && etatForm.date >= aujourdHui;
  const heureOk = /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(etatForm?.heureDepart ?? ''));
  const chauffeurOk = String(etatForm?.chauffeurId ?? '').trim() !== '';
  const nbPoints = Array.isArray(etatForm?.points) ? etatForm.points.length : 0;
  const pointsOk = etatForm?.mode === 'reutiliser'
    ? nbPoints >= 1
    : nbPoints >= 1 && nbPoints <= MAX_POINTS;
  return Boolean(dateOk && heureOk && chauffeurOk && pointsOk);
}

/** Construit l'action et le payload API pour « Affecter ». */
export function construirePayload(etatForm) {
  const nomNettoye = typeof etatForm?.nom === 'string'
    ? etatForm.nom.replace(/[\r\n\t]+/g, ' ').trim()
    : '';

  if (etatForm?.mode === 'reutiliser') {
    const payload = {
      tournee_id: String(etatForm.tourneeId ?? ''),
      date: String(etatForm.date ?? ''),
      heure_depart: String(etatForm.heureDepart ?? HEURE_DEFAUT),
      chauffeur_id: String(etatForm.chauffeurId ?? ''),
    };
    if (nomNettoye !== '') {
      payload.nom = nomNettoye;
    }
    const pts = Array.isArray(etatForm?.points) ? etatForm.points : [];
    const tousReels = pts.length > 0 && pts.every((p) => p?.id && !String(p.id).startsWith('reutil-'));
    if (etatForm?.pointsModifies && tousReels) {
      payload.point_ids = pts.map((p) => String(p.id));
    }
    return {
      action: 'tourneelibre.reutiliser',
      payload,
    };
  }

  const payload = {
    date: String(etatForm?.date ?? ''),
    heure_depart: String(etatForm?.heureDepart ?? HEURE_DEFAUT),
    chauffeur_id: String(etatForm?.chauffeurId ?? ''),
    point_ids: (etatForm?.points ?? []).map((p) => String(p.id)),
  };
  if (nomNettoye !== '') {
    payload.nom = nomNettoye;
  }
  return {
    action: 'tourneelibre.creer',
    payload,
  };
}

function creerEtatInitial(dateInit = aujourdHuiIso()) {
  return {
    mode: 'creer', // 'creer' | 'reutiliser'
    tourneeId: null,
    ecranRetour: SCREENS.PLANNING,
    nom: '',
    nomModifie: false,
    nomDejaSelectionne: false,
    date: dateInit,
    heureDepart: HEURE_DEFAUT,
    chauffeurId: '',
    points: [],
    pointsModifies: false,
    ignores: 0,
    places: [],
    placesChargees: false,
    placesChargement: false,
    placesErreur: null,
    chauffeurs: [],
    chauffeursChargement: false,
    chauffeursErreur: null,
    envoiEnCours: false,
    selecteurOuvert: false,
    trierLibresSurCreneau: null,
  };
}

let tl = creerEtatInitial();
let rootCourant = null;

function rafraichir() {
  if (rootCourant && getState().screen === SCREENS.TOURNEE_LIBRE) {
    renderTourneeLibre(rootCourant, getState());
  }
}

async function chargerPlaces() {
  if (tl.placesChargees || tl.placesChargement) return;
  tl.placesChargement = true;
  tl.placesErreur = null;
  try {
    const resp = await apiRequest('places.list', {});
    tl.places = Array.isArray(resp?.places) ? resp.places.filter((p) => !p?.archive) : [];
    tl.placesChargees = true;
  } catch (err) {
    tl.placesErreur = formaterErreurApi(err, 'Impossible de charger les points.');
  } finally {
    tl.placesChargement = false;
    rafraichir();
  }
}

async function chargerPointsReutilisation(tourTypeId) {
  if (!tourTypeId) return;
  try {
    const data = await apiRequest('tourtypes.get', { id: tourTypeId });
    const places = Array.isArray(data?.tourtype?.places) ? data.tourtype.places : [];
    if (places.length > 0 && tl.mode === 'reutiliser' && !tl.pointsModifies) {
      const actives = places.filter((p) => !p?.archive);
      const nbIgnores = places.length - actives.length;
      if (actives.length > 0) {
        tl.points = actives;
      }
      if (nbIgnores > 0) {
        tl.ignores = Math.max(tl.ignores, nbIgnores);
      }
      rafraichir();
    }
  } catch {
    // La liste issue du détail reste affichée en repli.
  }
}

async function chargerChauffeurs(date) {
  tl.chauffeursChargement = true;
  tl.chauffeursErreur = null;
  try {
    const data = await apiRequest('repartition.disponibles', { date });
    tl.chauffeurs = Array.isArray(data?.chauffeurs) ? data.chauffeurs : [];
  } catch (err) {
    tl.chauffeursErreur = formaterErreurApi(err, 'Impossible de charger les chauffeurs.');
  } finally {
    tl.chauffeursChargement = false;
    rafraichir();
  }
}

function dessinerCarteTourneeLibre() {
  if (tl.selecteurOuvert) return;
  const carte = getMapInstance();
  const calque = getRepartitionLayer();
  if (!carte || !calque || !window.L) return;

  calque.clearLayers();
  const coords = [];
  const reglages = getEntreprise()?.reglages;
  if (Number.isFinite(Number(reglages?.depotLat)) && Number.isFinite(Number(reglages?.depotLng))) {
    coords.push([Number(reglages.depotLat), Number(reglages.depotLng)]);
  }
  tl.points.forEach((pt, idx) => {
    const lat = Number(pt?.lat);
    const lng = Number(pt?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const ll = [lat, lng];
    coords.push(ll);
    window.L.marker(ll, {
      icon: window.L.divIcon({
        className: '',
        html: `<span class="tl-map-num">${idx + 1}</span>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      }),
      zIndexOffset: 220,
      keyboard: false,
      interactive: false,
    }).addTo(calque);
  });
  if (coords.length >= 2) {
    try {
      carte.fitBounds(window.L.latLngBounds(coords), { padding: [50, 50], maxZoom: 13, animate: false });
    } catch {
      // Carte non prête.
    }
  } else if (coords.length === 1) {
    try {
      carte.panTo(coords[0], { animate: false });
    } catch {
      // Carte non prête.
    }
  }
}

/** Ouvre la fenêtre « Tournée libre » en mode création. */
export function ouvrirTourneeLibre({ date } = {}) {
  const aujourdhui = aujourdHuiIso();
  const dateInit = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= aujourdhui
    ? date
    : aujourdhui;
  tl = creerEtatInitial(dateInit);
  tl.mode = 'creer';
  tl.nom = nomDefautPourDate(dateInit);
  tl.ecranRetour = SCREENS.PLANNING;
  setState({ screen: SCREENS.TOURNEE_LIBRE });
  void chargerPlaces();
  void chargerChauffeurs(tl.date);
}

/** Ouvre la fenêtre « Réutiliser la tournée » depuis le détail d'une tournée ponctuelle terminée. */
export function ouvrirReutilisationTournee(detail) {
  const aujourdhui = aujourdHuiIso();
  tl = creerEtatInitial(aujourdhui);
  tl.mode = 'reutiliser';
  tl.tourneeId = String(detail?.id ?? '');
  tl.ecranRetour = SCREENS.HISTORIQUE;
  tl.nom = String(detail?.tournee?.nom ?? '').trim() || nomDefautPourDate(aujourdhui);
  const arretsBruts = Array.isArray(detail?.arrets) ? detail.arrets : [];
  let supprimes = 0;
  tl.points = [];
  arretsBruts.forEach((a, idx) => {
    if (a?.supprime) {
      supprimes++;
      return;
    }
    tl.points.push({
      id: a?.lieu_id ? String(a.lieu_id) : `reutil-${idx}`,
      nom: a?.nom ?? '',
      adresse: a?.adresse ?? '',
      lat: a?.lat ?? null,
      lng: a?.lng ?? null,
    });
  });
  tl.ignores = supprimes;
  setState({ screen: SCREENS.TOURNEE_LIBRE });
  void chargerPlaces();
  void chargerPointsReutilisation(detail?.tournee?.id);
  void chargerChauffeurs(tl.date);
}

/** Nettoie les marqueurs temporaires et ferme le sélecteur quand on quitte l'écran. */
export function quitterTourneeLibre() {
  tl.selecteurOuvert = false;
  fermerSelecteurPoints();
  clearRepartitionLayer();
  // La feuille n'est plus ouverte : le Dock réapparaît (mobile).
  document.body.classList.remove('tournee-libre-ouverte');
}

/** Ouvre l'alerte Liquid Glass de renommage d'une tournée libre. */
export function ouvrirRenommageTourneeLibre({ nomInitial = '', onValider } = {}) {
  const input = el('input', {
    className: 'tl-rename-input',
    attrs: {
      type: 'text',
      maxlength: '60',
      value: String(nomInitial ?? ''),
      placeholder: 'Nom de la tournée',
      'aria-label': 'Nom de la tournée libre',
      autocomplete: 'off',
    },
  });
  const erreurEl = el('p', { className: 'tl-rename-err', attrs: { hidden: true } });

  ouvrirAlerte({
    icone: 'pencil',
    titre: 'Renommer la tournée',
    corps: el('div', { className: 'tl-rename-box' }, [input, erreurEl]),
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: 'Renommer',
        role: 'default',
        onClick: async ({ fermer, bouton }) => {
          const nom = String(input.value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
          if (nom.length < 1 || nom.length > 60) {
            erreurEl.textContent = 'Le nom doit faire entre 1 et 60 caractères.';
            erreurEl.hidden = false;
            input.focus();
            return false;
          }
          erreurEl.hidden = true;
          if (bouton) {
            bouton.disabled = true;
            bouton.replaceChildren(creerIndicateurActivite({ taille: 16 }), document.createTextNode(' Enregistrement…'));
          }
          try {
            await onValider?.(nom);
            fermer();
          } catch (err) {
            if (bouton) {
              bouton.disabled = false;
              bouton.textContent = 'Renommer';
            }
            erreurEl.textContent = formaterErreurApi(err, 'Impossible de renommer.');
            erreurEl.hidden = false;
          }
          return false;
        },
      },
    ],
  });

  window.setTimeout(() => {
    input.focus();
    input.select();
  }, 40);
}

async function ouvrirMiniFenetrePoints() {
  if (!tl.placesChargees && !tl.placesChargement) {
    await chargerPlaces();
  }
  if (tl.placesErreur) {
    notifierBureau(tl.placesErreur, { ton: 'danger' });
    return;
  }
  tl.selecteurOuvert = true;
  ouvrirSelecteurPoints({
    places: tl.places,
    selectionInitiale: tl.points,
    ancreEl: rootCourant,
    onValider: (nouveauxPoints) => {
      tl.selecteurOuvert = false;
      tl.points = nouveauxPoints;
      tl.pointsModifies = true;
      rafraichir();
      definirFocusSurDernierPoint();
    },
    onFermer: () => {
      tl.selecteurOuvert = false;
      dessinerCarteTourneeLibre();
    },
  });
}

/** Amène le dernier point ajouté dans la zone défilante et lui donne le focus. */
function definirFocusSurDernierPoint() {
  if (tl.points.length === 0) return;
  window.requestAnimationFrame(() => {
    const lignes = rootCourant?.querySelectorAll('.tl-point-row');
    const derniere = lignes?.[lignes.length - 1];
    if (!derniere) return;
    derniere.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    derniere.setAttribute('tabindex', '-1');
    derniere.focus({ preventScroll: true });
  });
}

function attacherGlisserSupprimer(row, onRetirer) {
  let startX = 0;
  let startY = 0;
  let actif = false;
  row.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    actif = true;
    row.style.transition = 'none';
  }, { passive: true });
  row.addEventListener('touchmove', (e) => {
    if (!actif || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startX;
    const dy = Math.abs(e.touches[0].clientY - startY);
    if (dy > 24 && Math.abs(dx) < dy) {
      actif = false;
      row.style.transform = '';
      return;
    }
    if (dx < 0) {
      row.style.transform = `translateX(${Math.max(-96, dx)}px)`;
    }
  }, { passive: true });
  row.addEventListener('touchend', (e) => {
    if (!actif) return;
    actif = false;
    const dx = (e.changedTouches[0]?.clientX ?? startX) - startX;
    row.style.transition = 'transform 160ms ease-out';
    if (dx <= -64) {
      row.style.transform = 'translateX(-100%)';
      window.setTimeout(onRetirer, 130);
    } else {
      row.style.transform = '';
    }
  }, { passive: true });
}

function construireGroupeNom() {
  const inputNom = el('input', {
    className: 'tl-name-input',
    attrs: {
      id: 'tl-nom',
      type: 'text',
      maxlength: '60',
      value: tl.nom,
      placeholder: nomDefautPourDate(tl.date),
      autocomplete: 'off',
      'aria-label': 'Nom de la tournée libre',
    },
    on: {
      focus: () => {
        if (!tl.nomDejaSelectionne) {
          tl.nomDejaSelectionne = true;
          window.setTimeout(() => inputNom.select(), 0);
        }
      },
      input: (e) => {
        tl.nom = e.target.value;
        tl.nomModifie = true;
      },
    },
  });

  return el('div', { className: 'tl-section' }, [
    el('p', { className: 'cap', text: 'NOM' }),
    el('div', { className: 'gc' }, [
      el('label', { className: 'row tl-name-row', attrs: { for: 'tl-nom' } }, [
        inputNom,
        el('span', { className: 'tl-name-icon', attrs: { 'aria-hidden': 'true' } }, [svgCrayon()]),
      ]),
    ]),
  ]);
}

function construireGroupeQuand(majPied) {
  const aujourdhui = aujourdHuiIso();
  const demain = ajouterJoursIso(aujourdhui, 1);
  const estAuj = tl.date === aujourdhui;
  const estDem = tl.date === demain;
  const estAutre = !estAuj && !estDem;

  const inputDateCache = el('input', {
    className: 'tl-date-native',
    attrs: {
      type: 'date',
      value: tl.date,
      min: aujourdhui,
      'aria-label': 'Choisir une autre date',
    },
    on: {
      change: (e) => {
        const val = e.target.value;
        if (!val || val < aujourdhui) {
          notifierBureau('Choisissez une date à partir d’aujourd’hui.', { ton: 'danger' });
          e.target.value = tl.date;
          return;
        }
        changerDate(val);
      },
    },
  });

  function changerDate(nouvelleDate) {
    if (nouvelleDate === tl.date) return;
    tl.date = nouvelleDate;
    if (!tl.nomModifie && tl.mode === 'creer') {
      tl.nom = nomDefautPourDate(nouvelleDate);
    }
    void chargerChauffeurs(nouvelleDate);
    rafraichir();
  }

  const segDate = el('div', { className: 'tl-seg tl-date-seg', attrs: { role: 'group', 'aria-label': 'Date de la tournée' } }, [
    el('button', {
      type: 'button',
      className: `tl-seg__btn${estAuj ? ' is-active' : ''}`,
      text: 'Aujourd’hui',
      attrs: { 'aria-pressed': String(estAuj) },
      on: { click: () => changerDate(aujourdhui) },
    }),
    el('button', {
      type: 'button',
      className: `tl-seg__btn${estDem ? ' is-active' : ''}`,
      text: 'Demain',
      attrs: { 'aria-pressed': String(estDem) },
      on: { click: () => changerDate(demain) },
    }),
    el('button', {
      type: 'button',
      className: `tl-seg__btn tl-seg__btn--autre${estAutre ? ' is-active' : ''}`,
      text: estAutre ? formaterDateCourte(tl.date) : 'Autre…',
      attrs: { 'aria-pressed': String(estAutre) },
      on: {
        click: () => {
          if (typeof inputDateCache.showPicker === 'function') {
            try {
              inputDateCache.showPicker();
              return;
            } catch {
              // Repli sur clic / focus.
            }
          }
          inputDateCache.focus();
          inputDateCache.click();
        },
      },
    }),
  ]);

  const inputHeure = creerChampHeure({
    valeur: tl.heureDepart,
    id: 'tl-heure',
    ariaLabel: 'Heure de départ',
    onInput: (val) => {
      tl.heureDepart = val;
      majPied();
    },
    onChange: (val) => {
      tl.heureDepart = val || HEURE_DEFAUT;
      majPied();
    },
  });

  return el('div', { className: 'tl-section' }, [
    el('p', { className: 'cap', text: 'QUAND' }),
    el('div', { className: 'gc tl-quand-card' }, [
      el('div', { className: 'row tl-quand-row' }, [
        el('span', { className: 'tl-field-lbl', text: 'Date' }),
        el('div', { className: 'tl-date-wrap' }, [segDate, inputDateCache]),
      ]),
      el('label', { className: 'row tl-quand-row', attrs: { for: 'tl-heure' } }, [
        el('span', { className: 'tl-field-lbl', text: 'Départ' }),
        inputHeure,
      ]),
    ]),
  ]);
}

function construireGroupePoints() {
  const n = tl.points.length;
  const bloc = el('div', { className: 'tl-section' }, [
    el('div', { className: 'tl-head' }, [
      el('p', { className: 'cap', text: 'POINTS' }),
      el('span', { className: 'tl-count num', text: `${n} point${n > 1 ? 's' : ''}` }),
    ]),
  ]);

  if (tl.mode === 'reutiliser' && tl.ignores > 0) {
    bloc.append(el('div', {
      className: 'tl-ignores-banner',
      text: `${tl.ignores} point${tl.ignores > 1 ? 's' : ''} n’existent plus et ont été retirés`,
    }));
  }

  const carte = el('div', { className: 'gc tl-points-card' });
  if (n === 0) {
    carte.append(el('div', { className: 'tl-empty tl-empty--points' }, [
      el('span', { className: 'tl-empty__ico', attrs: { 'aria-hidden': 'true' } }, [svgEpingle()]),
      el('strong', { className: 'tl-empty__titre', text: 'Aucun point' }),
      el('span', { className: 'tl-empty__sub', text: `Ajoutez les ${aEnseigne() ? libelleTypesPoints('magasin').toLocaleLowerCase('fr-FR') : 'points'} à livrer` }),
    ]));
  } else {
    tl.points.forEach((p, idx) => {
      const { nom, adresse } = libellePoint(p);
      const retirer = () => {
        tl.points = tl.points.filter((item) => String(item.id) !== String(p.id));
        tl.pointsModifies = true;
        rafraichir();
      };
      const row = el('div', { className: 'row tl-point-row' }, [
        el('span', { className: 'tl-point-num num', text: String(idx + 1), attrs: { 'aria-hidden': 'true' } }),
        el('div', { className: 'tl-point-txt' }, [
          el('strong', { className: 'tl-point-nom ell', text: nom }),
          adresse ? el('span', { className: 'tl-point-adr ell', text: adresse }) : null,
        ]),
        el('button', {
          type: 'button',
          className: 'tl-remove-btn',
          attrs: { 'aria-label': `Retirer ${nom}` },
          text: '×',
          on: { click: retirer },
        }),
      ]);
      attacherGlisserSupprimer(row, retirer);
      carte.append(row);
    });
  }

  bloc.append(carte);
  return bloc;
}

/** Bouton « Ajouter des points » — désormais dans le pied figé de la feuille. */
function construireBoutonAjouterPoints() {
  return el('button', {
    type: 'button',
    className: 'row tl-add-points-btn',
    on: { click: () => { void ouvrirMiniFenetrePoints(); } },
  }, [
    svgPlus(),
    el('span', { text: 'Ajouter des points' }),
  ]);
}

function construireGroupeChauffeur(majPied) {
  const listeChauffeurs = el('div', {
    className: 'gc tl-drivers-card',
    attrs: { role: 'radiogroup', 'aria-label': 'Chauffeur' },
  });

  if (tl.chauffeursChargement) {
    listeChauffeurs.append(el('div', { className: 'tl-empty', text: 'Chargement des chauffeurs…' }));
  } else if (tl.chauffeursErreur) {
    listeChauffeurs.append(el('div', { className: 'tl-empty' }, [
      el('span', { text: tl.chauffeursErreur }),
      el('button', {
        type: 'button',
        className: 'pill pg',
        text: 'Réessayer',
        on: { click: () => { void chargerChauffeurs(tl.date); } },
      }),
    ]));
  } else if (tl.chauffeurs.length === 0) {
    listeChauffeurs.append(el('div', { className: 'tl-empty', text: 'Aucun chauffeur actif trouvé.' }));
  } else {
    const creneau = tl.trierLibresSurCreneau;
    const listeTriee = [...tl.chauffeurs].map((ch) => ({
      ch,
      libre: creneau ? estLibreSurCreneau(ch.affectations, creneau.debut, creneau.fin) : !ch.deja_affecte,
    }));
    if (creneau) {
      listeTriee.sort((a, b) => Number(b.libre) - Number(a.libre));
    }

    for (const { ch, libre } of listeTriee) {
      const cid = String(ch.id);
      const coche = tl.chauffeurId === cid;
      const sous = ch.deja_affecte && ch.tournee_nom
        ? `A déjà ${ch.tournee_nom}${ch.depart_prevu ? ` · ${ch.depart_prevu}${ch.fin_estimee ? ` → ${ch.fin_estimee}` : ''}` : ''}`
        : '';

      const radio = el('input', {
        className: 'rep-cb tl-driver-cb',
        attrs: {
          type: 'radio',
          name: 'tl-chauffeur',
          value: cid,
          checked: coche,
          'aria-label': String(ch.nom || ''),
        },
        on: {
          change: () => {
            tl.chauffeurId = cid;
            majPied();
          },
        },
      });

      const subNode = creneau && libre
        ? el('span', { className: 'pl-libre-creneau ell', text: 'Libre sur ce créneau' })
        : (sous ? el('span', { className: 'tl-driver-sub ell', text: sous }) : null);

      listeChauffeurs.append(el('label', { className: 'row tl-driver-row' }, [
        el('span', { className: 'tl-av', text: String(ch.initiales || initialesNom(ch.nom)), attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'tl-driver-info' }, [
          el('span', { className: 'tl-driver-nom ell', text: String(ch.nom || '') }),
          subNode,
        ]),
        radio,
      ]));
    }
  }

  return el('div', { className: 'tl-section' }, [
    el('p', { className: 'cap', text: 'CHAUFFEUR' }),
    listeChauffeurs,
  ]);
}

async function envoyerTourneeLibre({ confirmerConflit = false, alerteConflit = null } = {}) {
  if (tl.envoiEnCours || !estFormulaireValide(tl)) return;
  tl.envoiEnCours = true;
  if (alerteConflit) {
    alerteConflit.setErreur(null);
    alerteConflit.setEnvoi(true);
  } else {
    rafraichir();
  }

  try {
    const chauffeur = tl.chauffeurs.find((c) => String(c.id) === String(tl.chauffeurId));
    const prenom = prenomDe(chauffeur?.nom || 'le chauffeur');
    const nomTournee = tl.nom.trim() || nomDefautPourDate(tl.date);

    if (!confirmerConflit) {
      const pointIdsReels = (tl.points ?? [])
        .map((p) => String(p?.id ?? ''))
        .filter((id) => id !== '' && !id.startsWith('reutil-'));
      let verif = null;
      try {
        verif = await apiRequest('planning.verifier', {
          date: tl.date,
          chauffeur_id: tl.chauffeurId,
          depart_prevu: tl.heureDepart,
          ...(pointIdsReels.length > 0 ? { point_ids: pointIdsReels } : {}),
        });
      } catch {
        verif = null;
      }
      if (verif && (verif.niveau === 'chevauchement' || verif.niveau === 'meme_jour')) {
        tl.envoiEnCours = false;
        rafraichir();
        ouvrirAlerteConflitHoraire({
          prenom,
          date: tl.date,
          nomNouvelle: nomTournee,
          resultat: verif,
          onChangerChauffeur: () => {
            tl.trierLibresSurCreneau = verif.nouvelle;
            rafraichir();
            window.requestAnimationFrame(() => {
              pulserElement(rootCourant?.querySelector('.tl-drivers-card'));
            });
          },
          onChangerDateHeure: () => {
            window.requestAnimationFrame(() => {
              pulserElement(rootCourant?.querySelector('.tl-quand-card'), {
                focusTarget: document.getElementById('tl-heure'),
              });
            });
          },
          onConfirmer: (alerte) => {
            void envoyerTourneeLibre({ confirmerConflit: true, alerteConflit: alerte });
          },
        });
        return;
      }
    }

    const { action, payload } = construirePayload(tl);
    const data = await apiRequest(action, confirmerConflit ? { ...payload, confirmer_conflit: true } : payload);
    const nomEffectif = data?.affectation?.tourtype_nom || nomTournee;
    const ignores = Number(data?.ignores ?? 0);
    const detail = ignores > 0
      ? `${ignores} point${ignores > 1 ? 's' : ''} n’existent plus et ont été retirés.`
      : undefined;
    alerteConflit?.fermer();
    notifierBureau(`${nomEffectif} affectée à ${prenomDe(chauffeur?.nom || data?.affectation?.chauffeur_nom || 'le chauffeur')}`, detail ? { detail } : {});

    fermerSelecteurPoints();
    const retour = tl.ecranRetour || SCREENS.PLANNING;
    tl = creerEtatInitial();
    viderCachePlanning();
    setState({ screen: retour });
    if (retour === SCREENS.PLANNING) void chargerPlanning(true);
  } catch (err) {
    tl.envoiEnCours = false;
    if (err?.code === 'CONFLIT_HORAIRE' && err?.details) {
      alerteConflit?.fermer();
      const chauffeur = tl.chauffeurs.find((c) => String(c.id) === String(tl.chauffeurId));
      const nomTournee = tl.nom.trim() || nomDefautPourDate(tl.date);
      rafraichir();
      ouvrirAlerteConflitHoraire({
        prenom: prenomDe(chauffeur?.nom || 'le chauffeur'),
        date: tl.date,
        nomNouvelle: nomTournee,
        resultat: err.details,
        onChangerChauffeur: () => {
          tl.trierLibresSurCreneau = err.details.nouvelle;
          rafraichir();
          window.requestAnimationFrame(() => pulserElement(rootCourant?.querySelector('.tl-drivers-card')));
        },
        onChangerDateHeure: () => {
          window.requestAnimationFrame(() => pulserElement(rootCourant?.querySelector('.tl-quand-card'), {
            focusTarget: document.getElementById('tl-heure'),
          }));
        },
        onConfirmer: (alerte) => {
          void envoyerTourneeLibre({ confirmerConflit: true, alerteConflit: alerte });
        },
      });
      return;
    }
    const msg = formaterErreurApi(err, 'Impossible d’affecter la tournée.');
    if (alerteConflit) {
      alerteConflit.setEnvoi(false);
      alerteConflit.setErreur(msg);
    } else {
      notifierBureau(msg, { ton: 'danger', duree: 4500 });
      rafraichir();
    }
  }
}

/** Rendu de la fenêtre « Tournée libre » / « Réutiliser la tournée ». */
export function renderTourneeLibre(root) {
  rootCourant = root;
  const estReutil = tl.mode === 'reutiliser';
  const ancienCorps = root.querySelector('.tl-body');
  const defilement = ancienCorps ? ancienCorps.scrollTop : 0;

  clear(root);

  // Mobile : le Dock (nav du bas) est masqué tant que la feuille est ouverte.
  document.body.classList.add('tournee-libre-ouverte');
  // La pastille rouge de fermeture doit ramener à l'écran précédent : sans Dock
  // visible, masquer la feuille laisserait la carte seule à l'écran (piège).
  enregistrerGardeFermeture('tourneelibre-screen', () => {
    const ordinateur = window.matchMedia?.('(min-width: 1024px) and (min-height: 600px)')?.matches === true;
    if (ordinateur) return true; // Ordinateur : comportement actuel (la fenêtre se cache, le Dock reste).
    setState({ screen: tl.ecranRetour || SCREENS.PLANNING });
    return false;
  });

  const poignee = el('div', { className: 'tl-handle', attrs: { 'aria-hidden': 'true' } });
  const header = barreTitre({ titre: estReutil ? 'Réutiliser la tournée' : 'Tournée libre' });

  const resumePied = el('p', { className: 'tl-foot__resume num' });
  const btnAffecter = el('button', {
    type: 'button',
    className: 'pill pk tl-submit-btn',
    on: { click: () => { void envoyerTourneeLibre(); } },
  });

  const majPied = () => {
    const ch = tl.chauffeurs.find((c) => String(c.id) === String(tl.chauffeurId));
    const prenom = ch ? prenomDe(ch.nom) : '';
    const morceauPoints = tl.points.length > 0 ? `${tl.points.length} point${tl.points.length > 1 ? 's' : ''}` : '';
    const morceauDate = tl.date ? formaterDateCourte(tl.date) : '';
    const morceauHeure = /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(tl.heureDepart ?? '')) ? tl.heureDepart : '';
    const morceaux = [morceauPoints, prenom, morceauDate, morceauHeure].filter(Boolean);
    resumePied.textContent = morceaux.join(' · ');
    resumePied.hidden = morceaux.length === 0;

    btnAffecter.disabled = tl.envoiEnCours || !estFormulaireValide(tl);
    if (tl.envoiEnCours) {
      btnAffecter.replaceChildren(
        creerIndicateurActivite({ taille: 16, clair: true }),
        document.createTextNode(' Affectation…'),
      );
    } else {
      btnAffecter.textContent = prenom ? `Affecter à ${prenom}` : 'Affecter';
    }
  };

  // En-tête figé : titre + champs de la tournée (nom, date, départ).
  const entete = el('div', { className: 'tl-entete' }, [
    construireGroupeNom(),
    construireGroupeQuand(majPied),
  ]);

  // Seule zone qui défile : liste des points, puis choix du chauffeur.
  const body = el('div', { className: 'win-body tl-body' }, [
    construireGroupePoints(),
    construireGroupeChauffeur(majPied),
  ]);

  // Pied figé : résumé, bouton d'ajout de points, action principale.
  const pied = el('div', { className: 'tl-foot' }, [
    resumePied,
    construireBoutonAjouterPoints(),
    btnAffecter,
  ]);
  majPied();

  root.append(poignee, header, entete, body, pied);
  if (defilement > 0) body.scrollTop = defilement;
  dessinerCarteTourneeLibre();
}

export const _test = {
  getEtat: () => tl,
  setEtat: (partiel) => { tl = { ...tl, ...partiel }; },
  reset: () => { tl = creerEtatInitial(); },
  estFormulaireValide,
  construirePayload,
};
