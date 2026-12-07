// V1.3.x — Écran « Tournée libre » (admin, dispatcher) : création ponctuelle et réutilisation depuis l'Historique.
import { clear, el } from '../ui/dom.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { getEntreprise } from '../auth.js';
import { initialesNom, prenomDe } from '../bureau-format.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { clearRepartitionLayer, getMapInstance, getRepartitionLayer } from '../map.js';
import { chargerPlanning, viderCachePlanning } from '../planning-actions.js';
import { getState, SCREENS, setState } from '../state.js';
import { nomArret } from '../v11.js';

const MAX_POINTS = 50;
const HEURE_DEFAUT = '05:30';

function aujourdHuiIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normaliserTexte(texte) {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function libellePoint(point) {
  const base = {
    nom: point?.nom ?? '',
    label: point?.adresse ?? point?.label ?? '',
    enseigne: point?.enseigne ?? '',
  };
  return nomArret(base);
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
  if (etatForm?.mode === 'reutiliser') {
    return {
      action: 'tourneelibre.reutiliser',
      payload: {
        tournee_id: String(etatForm.tourneeId ?? ''),
        date: String(etatForm.date ?? ''),
        heure_depart: String(etatForm.heureDepart ?? HEURE_DEFAUT),
        chauffeur_id: String(etatForm.chauffeurId ?? ''),
      },
    };
  }
  return {
    action: 'tourneelibre.creer',
    payload: {
      date: String(etatForm?.date ?? ''),
      heure_depart: String(etatForm?.heureDepart ?? HEURE_DEFAUT),
      chauffeur_id: String(etatForm?.chauffeurId ?? ''),
      point_ids: (etatForm?.points ?? []).map((p) => String(p.id)),
    },
  };
}

function creerEtatInitial() {
  return {
    mode: 'creer', // 'creer' | 'reutiliser'
    tourneeId: null,
    ecranRetour: SCREENS.PLANNING,
    date: aujourdHuiIso(),
    heureDepart: HEURE_DEFAUT,
    chauffeurId: '',
    points: [],
    recherche: '',
    places: [],
    placesChargees: false,
    placesChargement: false,
    placesErreur: null,
    chauffeurs: [],
    chauffeursChargement: false,
    chauffeursErreur: null,
    envoiEnCours: false,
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
  const carte = getMapInstance();
  const calque = getRepartitionLayer();
  if (!carte || !calque || !window.L) return;

  calque.clearLayers();
  const coords = [];
  const reglages = getEntreprise()?.reglages;
  if (Number.isFinite(Number(reglages?.depotLat)) && Number.isFinite(Number(reglages?.depotLng))) {
    coords.push([Number(reglages.depotLat), Number(reglages.depotLng)]);
  }
  for (const pt of tl.points) {
    const lat = Number(pt?.lat);
    const lng = Number(pt?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const ll = [lat, lng];
    coords.push(ll);
    window.L.marker(ll, {
      icon: window.L.divIcon({
        className: '',
        html: '<div class="rep-map-dot is-selected"></div>',
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      }),
      zIndexOffset: 200,
      keyboard: false,
      interactive: false,
    }).addTo(calque);
  }
  if (coords.length >= 2) {
    try {
      carte.fitBounds(window.L.latLngBounds(coords), { padding: [50, 50], maxZoom: 13, animate: false });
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
  tl = creerEtatInitial();
  tl.mode = 'creer';
  tl.ecranRetour = SCREENS.PLANNING;
  tl.date = dateInit;
  setState({ screen: SCREENS.TOURNEE_LIBRE });
  void chargerPlaces();
  void chargerChauffeurs(tl.date);
}

/** Ouvre la fenêtre « Réutiliser la tournée » depuis le détail d'une tournée ponctuelle terminée. */
export function ouvrirReutilisationTournee(detail) {
  tl = creerEtatInitial();
  tl.mode = 'reutiliser';
  tl.tourneeId = String(detail?.id ?? '');
  tl.ecranRetour = SCREENS.HISTORIQUE;
  tl.date = aujourdHuiIso();
  tl.points = (Array.isArray(detail?.arrets) ? detail.arrets : []).map((a, idx) => ({
    id: `reutil-${idx}`,
    nom: a?.nom ?? '',
    adresse: a?.adresse ?? '',
    lat: a?.lat ?? null,
    lng: a?.lng ?? null,
    supprime: Boolean(a?.supprime),
  }));
  setState({ screen: SCREENS.TOURNEE_LIBRE });
  void chargerChauffeurs(tl.date);
}

/** Nettoie les marqueurs temporaires quand on quitte l'écran. */
export function quitterTourneeLibre() {
  clearRepartitionLayer();
}

function construireBlocPoints(majBoutonAffecter) {
  const estReutil = tl.mode === 'reutiliser';
  const bloc = el('div', { className: 'tl-section' });
  const titrePts = el('div', { className: 'tl-head' }, [
    el('p', { className: 'cap', text: 'POINTS' }),
    el('span', { className: 'tl-count num', text: `${tl.points.length} point${tl.points.length > 1 ? 's' : ''}` }),
  ]);
  bloc.append(titrePts);

  if (!estReutil) {
    const resultatsBox = el('div', { className: 'gc tl-results', attrs: { hidden: true } });
    const inputRecherche = el('input', {
      className: 'tl-search__input',
      attrs: {
        id: 'tl-point-search',
        type: 'search',
        placeholder: 'Rechercher un point',
        value: tl.recherche,
        autocomplete: 'off',
        'aria-label': 'Rechercher un point',
      },
    });
    const majResultats = () => {
      clear(resultatsBox);
      const q = normaliserTexte(tl.recherche);
      if (tl.placesChargement) {
        resultatsBox.hidden = false;
        resultatsBox.append(el('div', { className: 'tl-empty', text: 'Chargement des points…' }));
        return;
      }
      if (tl.placesErreur) {
        resultatsBox.hidden = false;
        resultatsBox.append(el('div', { className: 'tl-empty', text: tl.placesErreur }));
        return;
      }
      if (q === '') {
        resultatsBox.hidden = true;
        return;
      }
      const deja = new Set(tl.points.map((p) => String(p.id)));
      const matches = tl.places.filter((p) => {
        if (deja.has(String(p.id))) return false;
        return normaliserTexte(p.nom).includes(q)
          || normaliserTexte(p.adresse).includes(q)
          || normaliserTexte(p.enseigne).includes(q);
      }).slice(0, 12);
      resultatsBox.hidden = false;
      if (matches.length === 0) {
        resultatsBox.append(el('div', { className: 'tl-empty', text: 'Aucun point trouvé.' }));
        return;
      }
      for (const p of matches) {
        const { nom, adresse } = libellePoint(p);
        resultatsBox.append(el('button', {
          type: 'button',
          className: 'row tl-result-row',
          on: {
            click: () => {
              if (tl.points.length >= MAX_POINTS) {
                notifierBureau(`Maximum ${MAX_POINTS} points par tournée libre.`, { ton: 'danger' });
                return;
              }
              tl.points.push(p);
              tl.recherche = '';
              rafraichir();
            },
          },
        }, [
          el('div', { className: 'tl-point-txt' }, [
            el('strong', { className: 'tl-point-nom ell', text: nom }),
            adresse ? el('span', { className: 'tl-point-adr ell', text: adresse }) : null,
          ]),
        ]));
      }
    };
    inputRecherche.addEventListener('input', (e) => {
      tl.recherche = e.target.value;
      majResultats();
    });
    bloc.append(el('label', { className: 'tl-search', attrs: { for: 'tl-point-search' } }, [inputRecherche]), resultatsBox);
    if (tl.recherche.trim() !== '' || tl.placesErreur) majResultats();
  }

  const listeCarte = el('div', { className: 'gc tl-points-card' });
  if (tl.points.length === 0) {
    listeCarte.append(el('div', { className: 'tl-empty', text: 'Aucun point sélectionné.' }));
  } else {
    for (const p of tl.points) {
      const { nom, adresse } = libellePoint(p);
      listeCarte.append(el('div', { className: 'row tl-point-row' }, [
        el('div', { className: 'tl-point-txt' }, [
          el('strong', { className: 'tl-point-nom ell', text: nom }),
          adresse ? el('span', { className: 'tl-point-adr ell', text: adresse }) : null,
        ]),
        !estReutil
          ? el('button', {
            type: 'button',
            className: 'tl-remove-btn',
            attrs: { 'aria-label': `Retirer ${nom}` },
            text: '×',
            on: {
              click: () => {
                tl.points = tl.points.filter((item) => String(item.id) !== String(p.id));
                majBoutonAffecter();
                rafraichir();
              },
            },
          })
          : null,
      ]));
    }
  }
  bloc.append(listeCarte);
  return bloc;
}

async function envoyerTourneeLibre() {
  if (tl.envoiEnCours || !estFormulaireValide(tl)) return;
  tl.envoiEnCours = true;
  rafraichir();

  try {
    const { action, payload } = construirePayload(tl);
    const data = await apiRequest(action, payload);
    const chauffeur = tl.chauffeurs.find((c) => String(c.id) === String(tl.chauffeurId));
    const prenom = prenomDe(chauffeur?.nom || data?.affectation?.chauffeur_nom || 'le chauffeur');
    const ignores = Number(data?.ignores ?? 0);
    const detail = ignores > 0
      ? `${ignores} point${ignores > 1 ? 's' : ''} n’existent plus et ont été retirés.`
      : undefined;
    notifierBureau(`Tournée libre affectée à ${prenom}`, detail ? { detail } : {});

    const retour = tl.ecranRetour || SCREENS.PLANNING;
    tl = creerEtatInitial();
    viderCachePlanning();
    setState({ screen: retour });
    if (retour === SCREENS.PLANNING) void chargerPlanning(true);
  } catch (err) {
    tl.envoiEnCours = false;
    notifierBureau(formaterErreurApi(err, 'Impossible d’affecter la tournée.'), { ton: 'danger', duree: 4500 });
    rafraichir();
  }
}

/** Rendu de la fenêtre « Tournée libre » / « Réutiliser la tournée ». */
export function renderTourneeLibre(root) {
  rootCourant = root;
  const estReutil = tl.mode === 'reutiliser';
  const ancienCorps = root.querySelector('.tl-body');
  const defilement = ancienCorps ? ancienCorps.scrollTop : 0;

  clear(root);
  const header = barreTitre({ titre: estReutil ? 'Réutiliser la tournée' : 'Tournée libre' });
  const minDate = aujourdHuiIso();

  const btnAffecter = el('button', {
    type: 'button',
    className: 'pill pk tl-submit-btn',
    text: tl.envoiEnCours ? 'Affectation…' : 'Affecter',
    attrs: { disabled: tl.envoiEnCours || !estFormulaireValide(tl) },
    on: { click: () => { void envoyerTourneeLibre(); } },
  });
  const majBoutonAffecter = () => {
    btnAffecter.disabled = tl.envoiEnCours || !estFormulaireValide(tl);
  };

  // 1. Date
  const inputDate = el('input', {
    className: 'tl-input',
    attrs: { id: 'tl-date', type: 'date', value: tl.date, min: minDate },
    on: {
      change: (e) => {
        const val = e.target.value;
        if (!val || val < minDate) {
          notifierBureau('Choisissez une date à partir d’aujourd’hui.', { ton: 'danger' });
          e.target.value = tl.date;
          return;
        }
        tl.date = val;
        majBoutonAffecter();
      },
    },
  });
  const blocDate = el('div', { className: 'tl-section' }, [
    el('p', { className: 'cap', text: 'DATE' }),
    el('div', { className: 'gc' }, [
      el('label', { className: 'row tl-field-row', attrs: { for: 'tl-date' } }, [
        el('span', { className: 'tl-field-lbl', text: 'Date' }),
        inputDate,
      ]),
    ]),
  ]);

  // 2. Points
  const blocPoints = construireBlocPoints(majBoutonAffecter);

  // 3. Heure de départ (composant 24 h identique à CRÉNEAU)
  const inputHeure = el('input', {
    className: 'pt-input pt-input--time tl-input--time',
    attrs: { id: 'tl-heure', type: 'time', value: tl.heureDepart },
    on: {
      change: (e) => {
        tl.heureDepart = e.target.value || HEURE_DEFAUT;
        majBoutonAffecter();
      },
      input: (e) => {
        tl.heureDepart = e.target.value;
        majBoutonAffecter();
      },
    },
  });
  const blocHeure = el('div', { className: 'tl-section' }, [
    el('p', { className: 'cap', text: 'HEURE DE DÉPART' }),
    el('div', { className: 'gc' }, [
      el('label', { className: 'row tl-field-row', attrs: { for: 'tl-heure' } }, [
        el('span', { className: 'tl-field-lbl', text: 'Départ' }),
        inputHeure,
      ]),
    ]),
  ]);

  // 4. Chauffeur (boutons radio)
  const listeChauffeurs = el('div', { className: 'gc tl-drivers-card', attrs: { role: 'radiogroup', 'aria-label': 'Chauffeur' } });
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
    for (const ch of tl.chauffeurs) {
      const cid = String(ch.id);
      const coche = tl.chauffeurId === cid;
      listeChauffeurs.append(el('label', { className: 'row tl-driver-row' }, [
        el('input', {
          className: 'tl-radio',
          attrs: {
            type: 'radio',
            name: 'tl-chauffeur',
            value: cid,
            checked: coche,
          },
          on: {
            change: () => {
              tl.chauffeurId = cid;
              majBoutonAffecter();
            },
          },
        }),
        el('span', { className: 'av', text: String(ch.initiales || initialesNom(ch.nom)) }),
        el('span', { className: 'tl-driver-nom ell', text: String(ch.nom || '') }),
      ]));
    }
  }
  const blocChauffeur = el('div', { className: 'tl-section' }, [
    el('p', { className: 'cap', text: 'CHAUFFEUR' }),
    listeChauffeurs,
  ]);

  const body = el('div', { className: 'win-body tl-body' }, [
    blocDate,
    blocPoints,
    blocHeure,
    blocChauffeur,
  ]);

  const pied = el('div', { className: 'tl-foot' }, [
    el('button', {
      type: 'button',
      className: 'tl-foot__back',
      text: 'Annuler',
      attrs: { disabled: tl.envoiEnCours },
      on: {
        click: () => {
          const retour = tl.ecranRetour || SCREENS.PLANNING;
          tl = creerEtatInitial();
          setState({ screen: retour });
        },
      },
    }),
    btnAffecter,
  ]);

  root.append(header, body, pied);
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
