// Fenêtre Apple Liquid Glass « Modifier le point » (bureau).
import { el } from './dom.js';
import { ouvrirAlerte } from './lg-alert.js';
import { animerFermetureAlerte, animerOuvertureAlerte, estMouvementReduit } from '../lg-animations.js';
import { createAutocomplete } from '../autocomplete.js';
import { apiRequest } from '../api.js';
import { getEntreprise, getUtilisateur } from '../auth.js';
import { notifierBureau } from '../liquid-glass.js';
import { getState } from '../state.js';
import { getPlaces, putPlace } from '../storage.js';
import { openTourTypeDetail } from '../tourtype-actions.js';
import { ENSEIGNES, chargerTourtypesEntreprise, getTourTypesAffichage } from '../v11.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TILES_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}{r}.png';

let modaleActive = null;

function svgLoupe() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '11');
  circle.setAttribute('cy', '11');
  circle.setAttribute('r', '7');
  const line = document.createElementNS(SVG_NS, 'path');
  line.setAttribute('d', 'M20 20l-3.5-3.5');
  svg.append(circle, line);
  return svg;
}

function svgEffacer() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M6 6l12 12M18 6 6 18');
  svg.append(p);
  return svg;
}

function libelleArticle(nom) {
  const n = String(nom ?? '').trim();
  return /^tourn/i.test(n) ? `la ${n}` : `« ${n} »`;
}

function heureValide(val) {
  const s = String(val ?? '').trim().slice(0, 5);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : '';
}

function depotRef() {
  const reglages = getEntreprise()?.reglages ?? null;
  if (Number.isFinite(Number(reglages?.depotLat)) && Number.isFinite(Number(reglages?.depotLng))) {
    return { lat: Number(reglages.depotLat), lng: Number(reglages.depotLng) };
  }
  const state = getState();
  const dep = state.settings?.depot ?? state.depot;
  if (dep && Number.isFinite(Number(dep.lat)) && Number.isFinite(Number(dep.lng ?? dep.lon))) {
    return { lat: Number(dep.lat), lng: Number(dep.lng ?? dep.lon) };
  }
  return null;
}

/**
 * Ouvre la fenêtre « Modifier le point » façon Réglages d'Apple dans `document.body`.
 * @param {object} place
 * @param {object} tourType
 * @param {{ onSaved?: (saved: object) => void }} [options]
 */
export function ouvrirModificationPoint(place, tourType, { onSaved } = {}) {
  modaleActive?.fermerImmediat?.();

  const precedent = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const nomInitial = String(place?.nom || place?.label || '').trim();
  const typeInitial = place?.type === 'boutique' ? 'boutique' : 'magasin';
  const enseigneInitiale = ENSEIGNES.some((e) => e.id === place?.enseigne)
    ? place.enseigne
    : ENSEIGNES[0].id;
  const adresseInitiale = String(place?.adresse ?? place?.secondary ?? '').trim();
  const latInitiale = Number.isFinite(Number(place?.lat)) ? Number(place.lat) : 45.764;
  const lngInitiale = Number.isFinite(Number(place?.lng)) ? Number(place.lng) : 4.8357;
  const telInitial = String(place?.telephone ?? '').trim();
  const debutInitial = heureValide(place?.window?.start ?? place?.creneau_debut);
  const finInitial = heureValide(place?.window?.end ?? place?.creneau_fin);
  const infosInitiales = String(place?.informations ?? '').trim();

  const etat = {
    type: typeInitial,
    enseigne: enseigneInitiale,
    adresse: adresseInitiale,
    lat: latInitiale,
    lng: lngInitiale,
    saving: false,
    ajustementCarte: false,
  };

  let fermee = false;
  let alerteAbandonOuverte = false;
  let miniMap = null;
  let marker = null;
  let ac = null;
  let carteTimer = 0;

  // --- Champs ---
  const inputNom = el('input', {
    className: 'lg-edit-input',
    attrs: { id: 'lg-edit-nom', type: 'text', maxlength: '60', autocomplete: 'off', placeholder: 'Nom du point' },
  });
  inputNom.value = nomInitial;
  const errNom = el('p', { className: 'lg-edit-error', attrs: { role: 'alert', hidden: '' } });

  const btnMagasin = el('button', {
    className: `tt-alert__seg-btn${etat.type === 'magasin' ? ' is-active' : ''}`,
    attrs: { type: 'button', 'aria-pressed': String(etat.type === 'magasin') },
    text: 'Magasin',
  });
  const btnBoutique = el('button', {
    className: `tt-alert__seg-btn${etat.type === 'boutique' ? ' is-active' : ''}`,
    attrs: { type: 'button', 'aria-pressed': String(etat.type === 'boutique') },
    text: 'Boutique',
  });
  const segType = el('div', {
    className: `tt-alert__seg lg-edit-seg${etat.type === 'boutique' ? ' is-move' : ''}`,
    attrs: { role: 'group', 'aria-label': 'Type de point' },
  }, [
    el('span', { className: 'tt-alert__seg-thumb', attrs: { 'aria-hidden': 'true' } }),
    btnMagasin,
    btnBoutique,
  ]);

  const selectEnseigne = el('select', {
    className: 'lg-edit-input lg-edit-select',
    attrs: { id: 'lg-edit-enseigne' },
  }, ENSEIGNES.map((item) => el('option', {
    attrs: { value: item.id },
    text: item.label,
  })));
  selectEnseigne.value = etat.enseigne;
  const rowEnseigne = el('div', { className: 'lg-edit-row' }, [
    el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-enseigne' }, text: 'Enseigne' }),
    selectEnseigne,
  ]);
  rowEnseigne.hidden = etat.type === 'boutique';

  // --- Adresse + Autocomplete + Mini-carte ---
  const inputAdresse = el('input', {
    className: 'lg-edit-input lg-edit-input--search',
    attrs: {
      id: 'lg-edit-adresse',
      type: 'text',
      autocomplete: 'off',
      placeholder: 'Rechercher une adresse…',
    },
  });
  inputAdresse.value = etat.adresse;

  const btnEffacerAdresse = el('button', {
    className: 'lg-edit-clear',
    attrs: { type: 'button', 'aria-label': 'Effacer l’adresse' },
  }, [svgEffacer()]);
  btnEffacerAdresse.hidden = etat.adresse === '';

  const acContainer = el('div', { className: 'lg-edit-ac' });
  const aideAdresse = el('p', {
    className: 'lg-edit-hint',
    attrs: { id: 'lg-edit-addr-hint', hidden: '' },
    text: 'Choisissez un résultat dans la liste pour valider la nouvelle adresse.',
  });
  const errAdresse = el('p', { className: 'lg-edit-error', attrs: { role: 'alert', hidden: '' } });

  const mapBox = el('div', {
    className: 'lg-edit-map',
    attrs: { 'aria-label': 'Aperçu de la position sur la carte' },
  });
  const btnAjusterCarte = el('button', {
    className: 'lg-edit-link',
    attrs: { type: 'button' },
    text: 'Ajuster sur la carte',
  });

  // --- Contact ---
  const inputTel = el('input', {
    className: 'lg-edit-input',
    attrs: { id: 'lg-edit-tel', type: 'tel', inputmode: 'tel', maxlength: '40', placeholder: '06 12 34 56 78' },
  });
  inputTel.value = telInitial;
  const errTel = el('p', { className: 'lg-edit-error', attrs: { role: 'alert', hidden: '' } });

  // --- Livraison ---
  const inputDebut = el('input', {
    className: 'lg-edit-input lg-edit-time',
    attrs: { id: 'lg-edit-deb', type: 'time' },
  });
  inputDebut.value = debutInitial;

  const inputFin = el('input', {
    className: 'lg-edit-input lg-edit-time',
    attrs: { id: 'lg-edit-fin', type: 'time' },
  });
  inputFin.value = finInitial;

  const btnAucunCreneau = el('button', {
    className: 'lg-edit-link',
    attrs: { type: 'button' },
    text: 'Aucun créneau',
  });
  const errCreneau = el('p', { className: 'lg-edit-error', attrs: { role: 'alert', hidden: '' } });

  const inputInfos = el('textarea', {
    className: 'lg-edit-input lg-edit-textarea',
    attrs: {
      id: 'lg-edit-infos',
      rows: '3',
      maxlength: '500',
      placeholder: 'Digicode, quai, personne à contacter…',
    },
  });
  inputInfos.value = infosInitiales;
  const compteurInfos = el('span', {
    className: 'lg-edit-counter',
    text: `${infosInitiales.length} / 500`,
  });
  const errInfos = el('p', { className: 'lg-edit-error', attrs: { role: 'alert', hidden: '' } });
  const errGeneral = el('p', { className: 'lg-edit-error lg-edit-error--global', attrs: { role: 'alert', hidden: '' } });

  const notePartage = el('p', { className: 'lg-edit-shared', attrs: { hidden: '' } });

  // --- En-tête ---
  const labelSave = el('span', { text: 'Enregistrer' });
  const spinner = el('span', { className: 'lg-edit-spinner', attrs: { 'aria-hidden': 'true', hidden: '' } });
  const btnEnregistrer = el('button', {
    className: 'lg-edit-save',
    attrs: { type: 'button', disabled: true },
  }, [spinner, labelSave]);
  const btnAnnuler = el('button', {
    className: 'lg-edit-cancel',
    attrs: { type: 'button' },
    text: 'Annuler',
  });

  const estModifie = () => {
    const nom = inputNom.value.trim();
    const tel = inputTel.value.trim();
    const deb = heureValide(inputDebut.value);
    const fin = heureValide(inputFin.value);
    const infos = inputInfos.value.trim();
    if (nom !== nomInitial) return true;
    if (etat.type !== typeInitial) return true;
    if (etat.type === 'magasin' && etat.enseigne !== enseigneInitiale) return true;
    if (etat.adresse !== adresseInitiale) return true;
    if (Math.abs(etat.lat - latInitiale) > 1e-6 || Math.abs(etat.lng - lngInitiale) > 1e-6) return true;
    if (tel !== telInitial) return true;
    if (deb !== debutInitial || fin !== finInitial) return true;
    if (infos !== infosInitiales) return true;
    return false;
  };

  const effacerErreurs = () => {
    for (const node of [errNom, errAdresse, errTel, errCreneau, errInfos, errGeneral]) {
      node.hidden = true;
      node.textContent = '';
    }
  };

  const majEtatBouton = () => {
    const nomVide = inputNom.value.trim() === '';
    btnEnregistrer.disabled = etat.saving || nomVide || !estModifie();
    btnEffacerAdresse.hidden = inputAdresse.value === '';
    const texteAdresse = inputAdresse.value.trim();
    aideAdresse.hidden = texteAdresse === '' || texteAdresse === etat.adresse;
    compteurInfos.textContent = `${inputInfos.value.length} / 500`;
  };

  const setType = (nouveauType) => {
    etat.type = nouveauType;
    segType.classList.toggle('is-move', nouveauType === 'boutique');
    btnMagasin.classList.toggle('is-active', nouveauType === 'magasin');
    btnMagasin.setAttribute('aria-pressed', String(nouveauType === 'magasin'));
    btnBoutique.classList.toggle('is-active', nouveauType === 'boutique');
    btnBoutique.setAttribute('aria-pressed', String(nouveauType === 'boutique'));
    rowEnseigne.hidden = nouveauType === 'boutique';
    majEtatBouton();
  };

  btnMagasin.addEventListener('click', () => setType('magasin'));
  btnBoutique.addEventListener('click', () => setType('boutique'));
  selectEnseigne.addEventListener('change', () => {
    etat.enseigne = selectEnseigne.value;
    majEtatBouton();
  });
  inputNom.addEventListener('input', () => {
    errNom.hidden = true;
    majEtatBouton();
  });
  inputTel.addEventListener('input', () => {
    errTel.hidden = true;
    majEtatBouton();
  });
  inputDebut.addEventListener('input', () => {
    errCreneau.hidden = true;
    majEtatBouton();
  });
  inputFin.addEventListener('input', () => {
    errCreneau.hidden = true;
    majEtatBouton();
  });
  btnAucunCreneau.addEventListener('click', () => {
    inputDebut.value = '';
    inputFin.value = '';
    errCreneau.hidden = true;
    majEtatBouton();
  });
  inputInfos.addEventListener('input', () => {
    errInfos.hidden = true;
    majEtatBouton();
  });

  btnEffacerAdresse.addEventListener('click', () => {
    inputAdresse.value = '';
    ac?.handleInput('');
    inputAdresse.focus({ preventScroll: true });
    majEtatBouton();
  });

  // --- Construction de la fenêtre ---
  const modal = el('div', { className: 'lg-edit-modal' }, [
    el('div', { className: 'lg-edit-handle', attrs: { 'aria-hidden': 'true' } }),
    el('header', { className: 'lg-edit-head' }, [
      btnAnnuler,
      el('h2', { className: 'lg-edit-title', attrs: { id: 'lg-edit-title' }, text: 'Modifier le point' }),
      btnEnregistrer,
    ]),
    el('div', { className: 'lg-edit-body' }, [
      errGeneral,
      el('div', { className: 'lg-edit-group' }, [
        el('div', { className: 'lg-edit-row' }, [
          el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-nom' }, text: 'Nom du point' }),
          inputNom,
          errNom,
        ]),
        el('div', { className: 'lg-edit-row' }, [
          el('span', { className: 'lg-edit-lbl', text: 'Type' }),
          segType,
        ]),
        rowEnseigne,
      ]),
      el('div', { className: 'lg-edit-group' }, [
        el('div', { className: 'lg-edit-row' }, [
          el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-adresse' }, text: 'Adresse' }),
          el('div', { className: 'lg-edit-search' }, [
            el('span', { className: 'lg-edit-search-ico', attrs: { 'aria-hidden': 'true' } }, [svgLoupe()]),
            inputAdresse,
            btnEffacerAdresse,
          ]),
          acContainer,
          aideAdresse,
          errAdresse,
          el('div', { className: 'lg-edit-map-wrap' }, [
            mapBox,
            el('div', { className: 'lg-edit-map-foot' }, [btnAjusterCarte]),
          ]),
        ]),
      ]),
      el('div', { className: 'lg-edit-group' }, [
        el('div', { className: 'lg-edit-row' }, [
          el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-tel' }, text: 'Téléphone' }),
          inputTel,
          errTel,
        ]),
      ]),
      el('div', { className: 'lg-edit-group' }, [
        el('div', { className: 'lg-edit-row' }, [
          el('span', { className: 'lg-edit-lbl', text: 'Horaire de livraison' }),
          el('div', { className: 'lg-edit-times' }, [
            el('label', { className: 'lg-edit-time-field' }, [
              el('span', { className: 'lg-edit-time-lbl', text: 'De' }),
              inputDebut,
            ]),
            el('label', { className: 'lg-edit-time-field' }, [
              el('span', { className: 'lg-edit-time-lbl', text: 'À' }),
              inputFin,
            ]),
            btnAucunCreneau,
          ]),
          errCreneau,
        ]),
        el('div', { className: 'lg-edit-row' }, [
          el('div', { className: 'lg-edit-lbl-row' }, [
            el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-infos' }, text: 'Instructions pour la livraison' }),
            compteurInfos,
          ]),
          inputInfos,
          el('p', {
            className: 'lg-edit-hint',
            text: 'Ex. : entrée par l’arrière, code 1234, demander Karim',
          }),
          errInfos,
        ]),
      ]),
      notePartage,
    ]),
  ]);

  const nettoyerRessources = () => {
    if (carteTimer) {
      window.clearTimeout(carteTimer);
      carteTimer = 0;
    }
    window.removeEventListener('keydown', onKey, true);
    ac?.destroy();
    ac = null;
    if (miniMap) {
      try {
        miniMap.remove();
      } catch {
        // carte déjà démontée
      }
      miniMap = null;
    }
    marker = null;
    if (modaleActive?.fermerImmediat === fermerImmediat) {
      modaleActive = null;
    }
  };

  const fermerImmediat = () => {
    if (fermee) return;
    fermee = true;
    nettoyerRessources();
    backdrop.remove();
  };

  const fermerFinal = () => {
    if (fermee) return;
    fermee = true;
    nettoyerRessources();
    animerFermetureAlerte(modal, backdrop, () => {
      backdrop.remove();
      if (precedent && precedent.isConnected) precedent.focus({ preventScroll: true });
    });
  };

  const tenterFermer = () => {
    if (fermee || etat.saving || alerteAbandonOuverte) return;
    if (!estModifie()) {
      fermerFinal();
      return;
    }
    alerteAbandonOuverte = true;
    ouvrirAlerte({
      icone: 'warning',
      titre: 'Abandonner les modifications ?',
      message: 'Les changements saisis pour ce point ne seront pas enregistrés.',
      boutons: [
        { libelle: 'Continuer la modification', role: 'cancel' },
        {
          libelle: 'Abandonner',
          role: 'destructive',
          onClick: ({ fermer }) => {
            fermer();
            fermerFinal();
          },
        },
      ],
      onFermer: () => {
        alerteAbandonOuverte = false;
      },
    });
  };

  const backdrop = el('div', {
    className: 'lg-edit-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lg-edit-title' },
    on: {
      click: (event) => {
        if (event.target === backdrop) tenterFermer();
      },
    },
  }, [modal]);

  const onKey = (event) => {
    if (alerteAbandonOuverte) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      tenterFermer();
    }
  };
  window.addEventListener('keydown', onKey, true);

  btnAnnuler.addEventListener('click', tenterFermer);

  // --- Initialisation autocomplétion ---
  ac = createAutocomplete(
    inputAdresse,
    acContainer,
    (chosen) => {
      const nouvelleAdresse = String(chosen.full_label || chosen.label || '').trim();
      const nLat = Number(chosen.lat);
      const nLng = Number(chosen.lng ?? chosen.lon);
      if (nouvelleAdresse === '' || !Number.isFinite(nLat) || !Number.isFinite(nLng)) return;
      etat.adresse = nouvelleAdresse;
      etat.lat = nLat;
      etat.lng = nLng;
      inputAdresse.value = nouvelleAdresse;
      errAdresse.hidden = true;
      if (marker && miniMap) {
        marker.setLatLng([nLat, nLng]);
        miniMap.setView([nLat, nLng], Math.max(miniMap.getZoom(), 15), { animate: !estMouvementReduit() });
      }
      majEtatBouton();
    },
    depotRef,
    {
      getPlaces,
      allowFree: false,
      disableSwipeActions: true,
      idPrefix: 'lg-edit-addr',
      ariaDescribedBy: 'lg-edit-addr-hint lg-edit-addr-status',
    },
  );
  inputAdresse.addEventListener('input', () => {
    errAdresse.hidden = true;
    ac?.handleInput(inputAdresse.value);
    majEtatBouton();
  });

  // --- Initialisation mini-carte Leaflet ---
  const L = globalThis.L;
  if (L) {
    miniMap = L.map(mapBox, {
      center: [etat.lat, etat.lng],
      zoom: 15,
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      touchZoom: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
    });
    L.tileLayer(TILES_URL, { subdomains: 'abcd', maxZoom: 19 }).addTo(miniMap);
    marker = L.circleMarker([etat.lat, etat.lng], {
      radius: 8,
      color: '#FFFFFF',
      weight: 2.5,
      fillColor: '#D11F2B',
      fillOpacity: 1,
    }).addTo(miniMap);

    miniMap.on('click', (event) => {
      if (!etat.ajustementCarte) return;
      etat.lat = Number(event.latlng.lat.toFixed(6));
      etat.lng = Number(event.latlng.lng.toFixed(6));
      marker?.setLatLng([etat.lat, etat.lng]);
      miniMap?.panTo([etat.lat, etat.lng], { animate: !estMouvementReduit() });
      errAdresse.hidden = true;
      majEtatBouton();
    });
  } else {
    btnAjusterCarte.hidden = true;
  }

  btnAjusterCarte.addEventListener('click', () => {
    if (!miniMap) return;
    etat.ajustementCarte = !etat.ajustementCarte;
    mapBox.classList.toggle('is-adjusting', etat.ajustementCarte);
    btnAjusterCarte.textContent = etat.ajustementCarte ? 'Terminer l’ajustement' : 'Ajuster sur la carte';
    if (etat.ajustementCarte) {
      miniMap.dragging.enable();
      miniMap.touchZoom.enable();
      miniMap.scrollWheelZoom.enable();
      miniMap.doubleClickZoom.enable();
    } else {
      miniMap.dragging.disable();
      miniMap.touchZoom.disable();
      miniMap.scrollWheelZoom.disable();
      miniMap.doubleClickZoom.disable();
    }
  });

  // --- Enregistrement ---
  const afficherErreurChamp = (message) => {
    const msg = String(message || 'Enregistrement impossible.');
    const lower = msg.toLowerCase();
    if (lower.includes('nom')) {
      errNom.textContent = msg;
      errNom.hidden = false;
      inputNom.focus({ preventScroll: true });
    } else if (lower.includes('téléphone') || lower.includes('telephone')) {
      errTel.textContent = msg;
      errTel.hidden = false;
      inputTel.focus({ preventScroll: true });
    } else if (lower.includes('adresse') || lower.includes('latitude') || lower.includes('longitude')) {
      errAdresse.textContent = msg;
      errAdresse.hidden = false;
      inputAdresse.focus({ preventScroll: true });
    } else if (lower.includes('créneau') || lower.includes('creneau') || lower.includes('heure')) {
      errCreneau.textContent = msg;
      errCreneau.hidden = false;
    } else if (lower.includes('information')) {
      errInfos.textContent = msg;
      errInfos.hidden = false;
      inputInfos.focus({ preventScroll: true });
    } else {
      errGeneral.textContent = msg;
      errGeneral.hidden = false;
    }
  };

  btnEnregistrer.addEventListener('click', async () => {
    if (etat.saving) return;
    effacerErreurs();

    const nom = inputNom.value.trim();
    if (nom === '') {
      afficherErreurChamp('Le nom du point est obligatoire.');
      return;
    }
    const texteAdresse = inputAdresse.value.trim();
    if (texteAdresse !== '' && texteAdresse !== etat.adresse) {
      afficherErreurChamp('Choisissez une adresse dans la liste pour la localiser.');
      return;
    }
    const debut = heureValide(inputDebut.value);
    const fin = heureValide(inputFin.value);
    if (debut !== '' && fin !== '' && debut > fin) {
      afficherErreurChamp('L’heure de fin doit suivre l’heure de début.');
      return;
    }
    const tel = inputTel.value.trim();
    const infos = inputInfos.value.trim();

    const positionModifiee = etat.adresse !== adresseInitiale
      || Math.abs(etat.lat - latInitiale) > 1e-6
      || Math.abs(etat.lng - lngInitiale) > 1e-6;

    etat.saving = true;
    spinner.hidden = false;
    labelSave.textContent = 'Enregistrement…';
    btnAnnuler.disabled = true;
    majEtatBouton();

    try {
      let savedPlace = null;
      if (getUtilisateur() !== null) {
        const resp = await apiRequest('places.save', {
          place: {
            id: place.id,
            nom,
            type: etat.type,
            enseigne: etat.type === 'magasin' ? etat.enseigne : null,
            adresse: etat.adresse || null,
            lat: etat.lat,
            lng: etat.lng,
            telephone: tel || null,
            email: place.email || null,
            creneau_debut: debut || null,
            creneau_fin: fin || null,
            informations: infos || null,
            favori: Boolean(place.favori ?? place.pinned),
          },
        });
        savedPlace = resp?.place ?? null;
        await chargerTourtypesEntreprise(true);
      } else {
        savedPlace = await putPlace({
          ...place,
          nom,
          label: nom,
          secondary: etat.adresse,
          type: etat.type,
          enseigne: etat.type === 'magasin' ? etat.enseigne : null,
          lat: etat.lat,
          lng: etat.lng,
          telephone: tel,
          informations: infos,
          window: (debut || fin) ? { start: debut || null, end: fin || null } : null,
        });
      }

      fermerFinal();
      const notifMsg = positionModifiee
        ? `${nom} modifié · Pensez à optimiser l’ordre`
        : `${nom} modifié`;
      notifierBureau(notifMsg);
      await openTourTypeDetail(tourType.id);
      onSaved?.(savedPlace);
    } catch (error) {
      etat.saving = false;
      spinner.hidden = true;
      labelSave.textContent = 'Enregistrer';
      btnAnnuler.disabled = false;
      majEtatBouton();
      afficherErreurChamp(error?.message ?? 'Enregistrement impossible.');
    }
  });

  // --- Mention de point partagé ---
  void getTourTypesAffichage().then((liste) => {
    if (fermee || !notePartage.isConnected) return;
    const autres = (liste ?? []).filter((t) => String(t.id) !== String(tourType.id)
      && (t.placeIds ?? []).some((id) => String(id) === String(place.id)));
    if (autres.length === 0) return;
    notePartage.textContent = `Ce point est aussi utilisé dans ${autres.map((t) => libelleArticle(t.name)).join(', ')}.`;
    notePartage.hidden = false;
  });

  modaleActive = { fermerImmediat };
  document.body.append(backdrop);
  animerOuvertureAlerte(modal, backdrop);
  carteTimer = window.setTimeout(() => {
    carteTimer = 0;
    miniMap?.invalidateSize();
  }, 280);
  inputNom.focus({ preventScroll: true });
}
