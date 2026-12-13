// Fenêtre Apple Liquid Glass « Modifier le point » (bureau).
import { el } from './dom.js';
import { ouvrirAlerte } from './lg-alert.js';
import { estMouvementReduit } from '../lg-animations.js';
import { createAutocomplete } from '../autocomplete.js';
import { apiRequest } from '../api.js';
import { getEntreprise, getUtilisateur } from '../auth.js';
import { notifierBureau } from '../liquid-glass.js';
import { tuilesBureau } from '../map.js';
import { getState } from '../state.js';
import { getPlaces, putPlace } from '../storage.js';
import { openTourTypeDetail } from '../tourtype-actions.js';
import { ENSEIGNES, chargerTourtypesEntreprise, getTourTypesAffichage } from '../v11.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

let modaleActive = null;

function svgLoupe() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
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
  svg.setAttribute('width', '10');
  svg.setAttribute('height', '10');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M4 4l16 16M20 4 4 20');
  svg.append(p);
  return svg;
}

function svgChevron() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M6 9l6 6 6-6');
  svg.append(p);
  return svg;
}

function svgDeplacer() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3');
  svg.append(p);
  return svg;
}

function svgInfo() {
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
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', '12');
  c.setAttribute('cy', '12');
  c.setAttribute('r', '9.5');
  const l = document.createElementNS(SVG_NS, 'path');
  l.setAttribute('d', 'M12 11v5M12 7.5h.01');
  svg.append(c, l);
  return svg;
}

function svgEpingle() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 30 38');
  svg.setAttribute('width', '30');
  svg.setAttribute('height', '38');
  svg.setAttribute('aria-hidden', 'true');
  const drop = document.createElementNS(SVG_NS, 'path');
  drop.setAttribute('d', 'M15 2 C8 2 2.5 7.5 2.5 14.5 C2.5 23.5 15 36 15 36 C15 36 27.5 23.5 27.5 14.5 C27.5 7.5 22 2 15 2 Z');
  drop.setAttribute('fill', '#D11F2B');
  drop.setAttribute('stroke', '#FFFFFF');
  drop.setAttribute('stroke-width', '2');
  drop.setAttribute('stroke-linejoin', 'round');
  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', '15');
  dot.setAttribute('cy', '14.5');
  dot.setAttribute('r', '4.5');
  dot.setAttribute('fill', '#FFFFFF');
  svg.append(drop, dot);
  return svg;
}

function formaterListeTournees(autres) {
  const labels = autres.map((t) => libelleArticle(t.name));
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(', ')} et ${labels[labels.length - 1]}`;
}

function estMobile() {
  return Boolean(globalThis.window?.matchMedia?.('(max-width: 600px)')?.matches);
}

function animerEntreeModale(modalEl, backdropEl) {
  const reduit = estMouvementReduit();
  if (typeof backdropEl?.animate === 'function') {
    backdropEl.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: reduit ? 120 : 160, easing: 'ease-out' },
    );
  }
  if (typeof modalEl?.animate === 'function') {
    const mobile = estMobile();
    const keyframes = reduit
      ? [{ opacity: 0 }, { opacity: 1 }]
      : mobile
        ? [{ transform: 'translateY(100%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }]
        : [{ transform: 'scale(.96)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }];
    modalEl.animate(keyframes, {
      duration: reduit ? 120 : 240,
      easing: reduit ? 'ease-out' : 'cubic-bezier(.2, 1.1, .3, 1)',
    });
  }
}

function animerSortieModale(modalEl, backdropEl, onDone) {
  const reduit = estMouvementReduit();
  const duration = reduit ? 120 : 140;
  let fini = false;
  const terminer = () => {
    if (fini) return;
    fini = true;
    onDone?.();
  };
  if (typeof backdropEl?.animate === 'function') {
    backdropEl.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration, easing: 'ease-in', fill: 'forwards' },
    );
  }
  if (typeof modalEl?.animate === 'function') {
    const mobile = estMobile();
    const departTransform = modalEl.style.transform || (mobile ? 'translateY(0)' : 'scale(1)');
    const keyframes = reduit
      ? [{ opacity: 1 }, { opacity: 0 }]
      : mobile
        ? [{ transform: departTransform, opacity: 1 }, { transform: 'translateY(100%)', opacity: 0 }]
        : [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.96)', opacity: 0 }];
    const anim = modalEl.animate(keyframes, { duration, easing: 'ease-in', fill: 'forwards' });
    anim.addEventListener('finish', terminer, { once: true });
    anim.addEventListener('cancel', terminer, { once: true });
  } else {
    terminer();
  }
}

function libelleArticle(nom) {
  const n = String(nom ?? '').trim();
  return /^tourn/i.test(n) ? `la ${n}` : `« ${n} »`;
}

function heureValide(val) {
  const s = String(val ?? '').trim().slice(0, 5);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : '';
}

function formaterSaisieHeure(raw, estSuppression = false) {
  const texte = String(raw ?? '');
  if (!estSuppression) {
    const court = texte.trim().match(/^(\d):(\d{0,2})$/);
    if (court) return `0${court[1]}:${court[2]}`;
  }
  const digits = texte.replace(/\D/g, '').slice(0, 4);
  if (digits.length === 0) return '';
  if (estSuppression) {
    return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
  }
  if (digits.length === 1) {
    return Number(digits) >= 3 ? `0${digits}:` : digits;
  }
  if (digits.length === 2) {
    return `${digits}:`;
  }
  return `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
}

function normaliserHeureBlur(raw) {
  const s = String(raw ?? '').trim();
  if (s === '') return { valide: true, valeur: '' };
  const heureSeule = s.match(/^(\d{1,2}):?$/);
  if (heureSeule) {
    const h = Number(heureSeule[1]);
    if (h >= 0 && h <= 23) {
      return { valide: true, valeur: `${String(h).padStart(2, '0')}:00` };
    }
    return { valide: false, valeur: s };
  }
  const court = s.match(/^(\d):(\d{2})$/);
  if (court) {
    const h = Number(court[1]);
    const m = Number(court[2]);
    if (h >= 0 && h <= 9 && m >= 0 && m <= 59) {
      return { valide: true, valeur: `0${h}:${court[2]}` };
    }
    return { valide: false, valeur: s };
  }
  const complet = s.match(/^(\d{2}):(\d{2})$/);
  if (complet) {
    const h = Number(complet[1]);
    const m = Number(complet[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return { valide: true, valeur: s };
    }
  }
  return { valide: false, valeur: s };
}

function decalerHeure(raw, deltaMin, defautMinutes) {
  const norm = normaliserHeureBlur(raw);
  let total = defautMinutes;
  if (norm.valide && norm.valeur !== '') {
    const [hh, mm] = norm.valeur.split(':').map(Number);
    total = hh * 60 + mm;
  }
  const next = ((total + deltaMin) % 1440 + 1440) % 1440;
  const h = String(Math.floor(next / 60)).padStart(2, '0');
  const m = String(next % 60).padStart(2, '0');
  return `${h}:${m}`;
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
  const numeroInitial = String(place?.numero ?? '').trim();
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
  let focusTimer = 0;

  // --- Champs ---
  const inputNom = el('input', {
    className: 'lg-edit-input lg-edit-input--name',
    attrs: { id: 'lg-edit-nom', type: 'text', maxlength: '60', autocomplete: 'off', placeholder: 'Nom du point' },
  });
  inputNom.value = nomInitial;
  const errNom = el('p', { className: 'lg-edit-error', attrs: { role: 'alert', hidden: '' } });

  const inputNumero = el('input', {
    className: 'lg-edit-input lg-edit-input--name',
    attrs: {
      id: 'lg-edit-numero',
      type: 'text',
      maxlength: '30',
      autocomplete: 'off',
      autocapitalize: 'characters',
      placeholder: 'Ex. 1042',
    },
  });
  inputNumero.value = numeroInitial;

  const btnMagasin = el('button', {
    className: `lg-edit-seg-btn${etat.type === 'magasin' ? ' is-active' : ''}`,
    attrs: { type: 'button', 'aria-pressed': String(etat.type === 'magasin') },
    text: 'Magasin',
  });
  const btnBoutique = el('button', {
    className: `lg-edit-seg-btn${etat.type === 'boutique' ? ' is-active' : ''}`,
    attrs: { type: 'button', 'aria-pressed': String(etat.type === 'boutique') },
    text: 'Boutique',
  });
  const segType = el('div', {
    className: 'lg-edit-seg',
    attrs: { role: 'group', 'aria-labelledby': 'lg-edit-type-lbl' },
  }, [btnMagasin, btnBoutique]);

  const selectEnseigne = el('select', {
    className: 'lg-edit-input lg-edit-select',
    attrs: { id: 'lg-edit-enseigne' },
  }, ENSEIGNES.map((item) => el('option', {
    attrs: { value: item.id },
    text: item.label,
  })));
  selectEnseigne.value = etat.enseigne;
  selectEnseigne.disabled = etat.type === 'boutique';
  const selectWrap = el('div', {
    className: `lg-edit-select-wrap${etat.type === 'boutique' ? ' is-disabled' : ''}`,
  }, [
    selectEnseigne,
    el('span', { className: 'lg-edit-select-chevron', attrs: { 'aria-hidden': 'true' } }, [svgChevron()]),
  ]);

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
  const mapAttr = el('span', { className: 'lg-edit-map-attr', text: '© OpenStreetMap © CARTO' });
  const icoAjuster = el('span', { className: 'lg-edit-map-btn-ico', attrs: { 'aria-hidden': 'true' } }, [svgDeplacer()]);
  const labelAjuster = el('span', { text: 'Ajuster l’épingle' });
  const btnAjusterCarte = el('button', {
    className: 'lg-edit-map-btn',
    attrs: { type: 'button' },
  }, [icoAjuster, labelAjuster]);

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
    attrs: {
      id: 'lg-edit-deb',
      type: 'text',
      inputmode: 'numeric',
      autocomplete: 'off',
      maxlength: '5',
      placeholder: '--:--',
      'aria-label': 'Heure de début',
    },
  });
  inputDebut.value = debutInitial;

  const inputFin = el('input', {
    className: 'lg-edit-input lg-edit-time',
    attrs: {
      id: 'lg-edit-fin',
      type: 'text',
      inputmode: 'numeric',
      autocomplete: 'off',
      maxlength: '5',
      placeholder: '--:--',
      'aria-label': 'Heure de fin',
    },
  });
  inputFin.value = finInitial;

  const btnAucunCreneau = el('button', {
    className: 'lg-edit-clear-time',
    attrs: { type: 'button' },
    text: 'Aucun',
  });
  const errCreneau = el('p', { className: 'lg-edit-error', attrs: { role: 'alert', hidden: '' } });

  const inputInfos = el('textarea', {
    className: 'lg-edit-input lg-edit-textarea',
    attrs: {
      id: 'lg-edit-infos',
      rows: '3',
      maxlength: '500',
      placeholder: 'Ex. : entrée par l’arrière, code 1234, demander Karim',
    },
  });
  inputInfos.value = infosInitiales;
  const compteurInfos = el('span', {
    className: 'lg-edit-counter',
    text: `${infosInitiales.length} / 500`,
  });
  const errInfos = el('p', { className: 'lg-edit-error', attrs: { role: 'alert', hidden: '' } });
  const errGeneral = el('p', { className: 'lg-edit-error lg-edit-error--global', attrs: { role: 'alert', hidden: '' } });

  const notePartageText = el('span', { className: 'lg-edit-shared-txt' });
  const notePartage = el('div', {
    className: 'lg-edit-shared lg-edit-f-shared',
    attrs: { hidden: '' },
  }, [
    el('span', { className: 'lg-edit-shared-ico', attrs: { 'aria-hidden': 'true' } }, [svgInfo()]),
    notePartageText,
  ]);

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

  const etatCreneau = () => {
    const rDeb = normaliserHeureBlur(inputDebut.value);
    const rFin = normaliserHeureBlur(inputFin.value);
    const debOk = rDeb.valide;
    const finOk = rFin.valide;
    const ordreOk = !(debOk && finOk && rDeb.valeur !== '' && rFin.valeur !== '' && rDeb.valeur >= rFin.valeur);
    return { rDeb, rFin, debOk, finOk, ordreOk, valide: debOk && finOk && ordreOk };
  };

  const estModifie = () => {
    const nom = inputNom.value.trim();
    const tel = inputTel.value.trim();
    const { rDeb, rFin } = etatCreneau();
    const deb = rDeb.valide ? rDeb.valeur : inputDebut.value.trim();
    const fin = rFin.valide ? rFin.valeur : inputFin.value.trim();
    const infos = inputInfos.value.trim();
    if (nom !== nomInitial) return true;
    if (inputNumero.value.trim() !== numeroInitial) return true;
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
    for (const field of [inputNom, inputTel, inputAdresse, inputDebut, inputFin, inputInfos]) {
      field.classList.remove('is-invalid');
    }
  };

  const majEtatBouton = () => {
    const nomVide = inputNom.value.trim() === '';
    const creneauOk = etatCreneau().valide;
    btnEnregistrer.disabled = etat.saving || nomVide || !creneauOk || !estModifie();
    btnEffacerAdresse.hidden = inputAdresse.value === '';
    const texteAdresse = inputAdresse.value.trim();
    aideAdresse.hidden = texteAdresse === '' || texteAdresse === etat.adresse;
    compteurInfos.textContent = `${inputInfos.value.length} / 500`;
  };

  const validerCreneau = () => {
    const rDeb = normaliserHeureBlur(inputDebut.value);
    const rFin = normaliserHeureBlur(inputFin.value);
    if (rDeb.valide) inputDebut.value = rDeb.valeur;
    if (rFin.valide) inputFin.value = rFin.valeur;
    inputDebut.classList.toggle('is-invalid', !rDeb.valide);
    inputFin.classList.toggle('is-invalid', !rFin.valide);
    if (!rDeb.valide || !rFin.valide) {
      errCreneau.textContent = 'Heure invalide (ex. 05:30)';
      errCreneau.hidden = false;
      majEtatBouton();
      return false;
    }
    if (rDeb.valeur !== '' && rFin.valeur !== '' && rDeb.valeur >= rFin.valeur) {
      inputDebut.classList.add('is-invalid');
      inputFin.classList.add('is-invalid');
      errCreneau.textContent = 'La fin doit être après le début';
      errCreneau.hidden = false;
      majEtatBouton();
      return false;
    }
    errCreneau.hidden = true;
    errCreneau.textContent = '';
    majEtatBouton();
    return true;
  };

  const gererSaisieHeure = (input, autre, event) => {
    const estSuppression = Boolean(event?.inputType?.startsWith('delete'));
    input.value = formaterSaisieHeure(input.value, estSuppression);
    input.classList.remove('is-invalid');
    const c = etatCreneau();
    if (c.debOk && c.finOk && !c.ordreOk) {
      inputDebut.classList.add('is-invalid');
      inputFin.classList.add('is-invalid');
      errCreneau.textContent = 'La fin doit être après le début';
      errCreneau.hidden = false;
    } else if (!autre.classList.contains('is-invalid')) {
      errCreneau.hidden = true;
      errCreneau.textContent = '';
    }
    majEtatBouton();
  };

  const gererFlechesHeure = (input, defautMinutes, event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const pas = event.shiftKey ? 60 : 15;
    const delta = event.key === 'ArrowUp' ? pas : -pas;
    input.value = decalerHeure(input.value, delta, defautMinutes);
    validerCreneau();
  };

  const setType = (nouveauType) => {
    etat.type = nouveauType;
    btnMagasin.classList.toggle('is-active', nouveauType === 'magasin');
    btnMagasin.setAttribute('aria-pressed', String(nouveauType === 'magasin'));
    btnBoutique.classList.toggle('is-active', nouveauType === 'boutique');
    btnBoutique.setAttribute('aria-pressed', String(nouveauType === 'boutique'));
    const estBoutique = nouveauType === 'boutique';
    selectEnseigne.disabled = estBoutique;
    selectWrap.classList.toggle('is-disabled', estBoutique);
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
    inputNom.classList.remove('is-invalid');
    majEtatBouton();
  });
  inputTel.addEventListener('input', () => {
    errTel.hidden = true;
    inputTel.classList.remove('is-invalid');
    majEtatBouton();
  });
  inputDebut.addEventListener('input', (event) => gererSaisieHeure(inputDebut, inputFin, event));
  inputDebut.addEventListener('blur', validerCreneau);
  inputDebut.addEventListener('keydown', (event) => gererFlechesHeure(inputDebut, 8 * 60, event));
  inputFin.addEventListener('input', (event) => gererSaisieHeure(inputFin, inputDebut, event));
  inputFin.addEventListener('blur', validerCreneau);
  inputFin.addEventListener('keydown', (event) => gererFlechesHeure(inputFin, 12 * 60, event));
  btnAucunCreneau.addEventListener('click', () => {
    inputDebut.value = '';
    inputFin.value = '';
    errCreneau.hidden = true;
    errCreneau.textContent = '';
    inputDebut.classList.remove('is-invalid');
    inputFin.classList.remove('is-invalid');
    majEtatBouton();
  });
  inputInfos.addEventListener('input', () => {
    errInfos.hidden = true;
    inputInfos.classList.remove('is-invalid');
    majEtatBouton();
  });

  btnEffacerAdresse.addEventListener('click', () => {
    inputAdresse.value = '';
    inputAdresse.classList.remove('is-invalid');
    ac?.handleInput('');
    inputAdresse.focus({ preventScroll: true });
    majEtatBouton();
  });

  // --- Construction de la fenêtre ---
  const ordreArret = (tourType?.placeIds ?? []).findIndex((id) => String(id) === String(place?.id)) + 1;
  const nomTournee = String(tourType?.name ?? '').trim();
  const texteSousTitre = ordreArret > 0 && nomTournee
    ? `${nomTournee} · arrêt ${ordreArret}`
    : (nomTournee || (ordreArret > 0 ? `Arrêt ${ordreArret}` : ''));

  const headCenter = el('div', { className: 'lg-edit-head-center' }, [
    el('h2', { className: 'lg-edit-title', attrs: { id: 'lg-edit-title' }, text: 'Modifier le point' }),
    ...(texteSousTitre ? [el('p', { className: 'lg-edit-sub' }, [
      el('span', {
        className: 'lg-edit-sub-dot',
        attrs: { 'aria-hidden': 'true' },
        style: { background: tourType?.color || '#0A0A0A' },
      }),
      el('span', { text: texteSousTitre }),
    ])] : []),
  ]);

  const colLeft = el('div', { className: 'lg-edit-col-left' }, [
    el('div', { className: 'lg-edit-field lg-edit-f-nom' }, [
      el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-nom' }, text: 'Nom du point' }),
      inputNom,
      errNom,
    ]),
    el('div', { className: 'lg-edit-field' }, [
      el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-numero' }, text: 'N° de magasin' }),
      inputNumero,
    ]),
    el('div', { className: 'lg-edit-grid2 lg-edit-f-type-ens' }, [
      el('div', { className: 'lg-edit-field' }, [
        el('span', { className: 'lg-edit-lbl', attrs: { id: 'lg-edit-type-lbl' }, text: 'Type' }),
        segType,
      ]),
      el('div', { className: 'lg-edit-field' }, [
        el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-enseigne' }, text: 'Enseigne' }),
        selectWrap,
      ]),
    ]),
    el('div', { className: 'lg-edit-grid2 lg-edit-grid2--contact lg-edit-f-tel-time' }, [
      el('div', { className: 'lg-edit-field' }, [
        el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-tel' }, text: 'Téléphone' }),
        inputTel,
        errTel,
      ]),
      el('div', { className: 'lg-edit-field' }, [
        el('div', { className: 'lg-edit-lbl-row' }, [
          el('span', { className: 'lg-edit-lbl', attrs: { id: 'lg-edit-time-lbl' }, text: 'Créneau' }),
          btnAucunCreneau,
        ]),
        el('div', {
          className: 'lg-edit-time-pair',
          attrs: { role: 'group', 'aria-label': 'Créneau de livraison' },
        }, [
          inputDebut,
          el('span', { className: 'lg-edit-time-sep', attrs: { 'aria-hidden': 'true' }, text: 'à' }),
          inputFin,
        ]),
        errCreneau,
      ]),
    ]),
    el('div', { className: 'lg-edit-field lg-edit-f-infos' }, [
      el('div', { className: 'lg-edit-lbl-row' }, [
        el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-infos' }, text: 'Instructions pour la livraison' }),
        compteurInfos,
      ]),
      inputInfos,
      errInfos,
    ]),
  ]);

  const colRight = el('div', { className: 'lg-edit-col-right' }, [
    el('div', { className: 'lg-edit-field lg-edit-f-adresse' }, [
      el('label', { className: 'lg-edit-lbl', attrs: { for: 'lg-edit-adresse' }, text: 'Adresse' }),
      el('div', { className: 'lg-edit-search-box' }, [
        el('div', { className: 'lg-edit-search' }, [
          el('span', { className: 'lg-edit-search-ico', attrs: { 'aria-hidden': 'true' } }, [svgLoupe()]),
          inputAdresse,
          btnEffacerAdresse,
        ]),
        acContainer,
      ]),
      aideAdresse,
      errAdresse,
    ]),
    el('div', { className: 'lg-edit-map-wrap lg-edit-f-map' }, [
      mapBox,
      mapAttr,
      btnAjusterCarte,
    ]),
    notePartage,
  ]);

  const bodyEl = el('div', { className: 'lg-edit-body' }, [
    errGeneral,
    colLeft,
    colRight,
  ]);

  const handleZone = el('div', {
    className: 'lg-edit-handle-zone',
    attrs: { 'aria-hidden': 'true' },
  }, [
    el('div', { className: 'lg-edit-handle' }),
  ]);

  const modal = el('div', { className: 'lg-edit-modal' }, [
    handleZone,
    el('header', { className: 'lg-edit-head' }, [
      btnAnnuler,
      headCenter,
      btnEnregistrer,
    ]),
    bodyEl,
  ]);

  // --- Glisser la poignée vers le bas (mobile) ---
  let dragStartY = 0;
  let dragStartTime = 0;
  let dragDy = 0;
  let dragPointerId = null;

  handleZone.addEventListener('pointerdown', (event) => {
    if (!estMobile() || etat.saving || alerteAbandonOuverte) return;
    dragPointerId = event.pointerId;
    dragStartY = event.clientY;
    dragStartTime = event.timeStamp;
    dragDy = 0;
    modal.style.transition = '';
    handleZone.setPointerCapture?.(event.pointerId);
  });

  handleZone.addEventListener('pointermove', (event) => {
    if (dragPointerId !== event.pointerId) return;
    dragDy = Math.max(0, event.clientY - dragStartY);
    modal.style.transform = `translateY(${dragDy}px)`;
  });

  const finGlisser = (event) => {
    if (dragPointerId !== event.pointerId) return;
    handleZone.releasePointerCapture?.(event.pointerId);
    dragPointerId = null;
    const dt = Math.max(1, event.timeStamp - dragStartTime);
    const vitesse = dragDy / dt;
    if (dragDy > 80 || (dragDy > 32 && vitesse > 0.45)) {
      if (estModifie()) {
        modal.style.transition = estMouvementReduit() ? '' : 'transform 180ms ease-out';
        modal.style.transform = '';
      }
      tenterFermer();
      if (!estModifie()) return;
      window.setTimeout(() => {
        if (!fermee) modal.style.transition = '';
      }, 200);
      return;
    }
    modal.style.transition = estMouvementReduit() ? '' : 'transform 200ms cubic-bezier(.2, 1, .3, 1)';
    modal.style.transform = '';
    window.setTimeout(() => {
      if (!fermee) modal.style.transition = '';
    }, 220);
  };
  handleZone.addEventListener('pointerup', finGlisser);
  handleZone.addEventListener('pointercancel', finGlisser);

  // --- Clavier virtuel mobile : garder le champ actif visible ---
  bodyEl.addEventListener('focusin', (event) => {
    if (!estMobile()) return;
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) {
      return;
    }
    if (focusTimer) window.clearTimeout(focusTimer);
    focusTimer = window.setTimeout(() => {
      focusTimer = 0;
      if (fermee || !target.isConnected) return;
      target.scrollIntoView({
        block: 'center',
        behavior: estMouvementReduit() ? 'auto' : 'smooth',
      });
    }, 120);
  });

  const nettoyerRessources = () => {
    if (carteTimer) {
      window.clearTimeout(carteTimer);
      carteTimer = 0;
    }
    if (focusTimer) {
      window.clearTimeout(focusTimer);
      focusTimer = 0;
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
    animerSortieModale(modal, backdrop, () => {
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
      return;
    }
    if (event.key === 'Tab') {
      const ordreTab = [
        btnAnnuler,
        inputNom,
        inputNumero,
        btnMagasin,
        btnBoutique,
        selectEnseigne,
        inputTel,
        inputDebut,
        inputFin,
        btnAucunCreneau,
        inputInfos,
        inputAdresse,
        btnEffacerAdresse,
        btnAjusterCarte,
        btnEnregistrer,
      ].filter((node) => node && !node.disabled && !node.hidden && node.offsetParent !== null);
      if (ordreTab.length > 0) {
        const idx = ordreTab.indexOf(document.activeElement);
        const delta = event.shiftKey ? -1 : 1;
        const nextIdx = idx === -1
          ? (event.shiftKey ? ordreTab.length - 1 : 0)
          : (idx + delta + ordreTab.length) % ordreTab.length;
        event.preventDefault();
        ordreTab[nextIdx].focus({ preventScroll: true });
      }
      return;
    }
    if (event.key === 'Enter' && !event.isComposing) {
      const target = event.target;
      const estChamp = target instanceof HTMLInputElement || target instanceof HTMLSelectElement;
      if (estChamp && acContainer.hidden && modal.contains(target)) {
        event.preventDefault();
        if (!btnEnregistrer.disabled) btnEnregistrer.click();
      }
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
      inputAdresse.classList.remove('is-invalid');
      if (marker && miniMap) {
        marker.getElement()?.classList.remove('is-provisional');
        marker.setLatLng([nLat, nLng]);
        miniMap.flyTo([nLat, nLng], 16, { duration: estMouvementReduit() ? 0 : 0.6 });
      }
      majEtatBouton();
    },
    depotRef,
    {
      getPlaces,
      allowFree: false,
      disableSwipeActions: true,
      maxResults: 5,
      idPrefix: 'lg-edit-addr',
      ariaDescribedBy: 'lg-edit-addr-hint lg-edit-addr-status',
      onPreview: (best) => {
        if (!best || etat.ajustementCarte || !marker || !miniMap) return;
        marker.getElement()?.classList.add('is-provisional');
        marker.setLatLng([best.lat, best.lng]);
        miniMap.flyTo([best.lat, best.lng], 16, { duration: estMouvementReduit() ? 0 : 0.6 });
      },
    },
  );
  inputAdresse.addEventListener('input', () => {
    errAdresse.hidden = true;
    inputAdresse.classList.remove('is-invalid');
    ac?.handleInput(inputAdresse.value);
    majEtatBouton();
  });

  // --- Initialisation mini-carte Leaflet ---
  const L = globalThis.L;
  if (L) {
    miniMap = L.map(mapBox, {
      center: [etat.lat, etat.lng],
      zoom: 16,
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      touchZoom: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
    });
    const tuiles = tuilesBureau();
    mapAttr.textContent = tuiles.attribution || '© OpenStreetMap © CARTO';
    L.tileLayer(tuiles.url, {
      subdomains: tuiles.url.includes('{s}') ? 'abcd' : '',
      maxZoom: 19,
      crossOrigin: true,
    }).addTo(miniMap);
    marker = L.marker([etat.lat, etat.lng], {
      icon: L.divIcon({
        className: 'lg-edit-pin',
        html: '',
        iconSize: [30, 38],
        iconAnchor: [15, 38],
      }),
      interactive: false,
    }).addTo(miniMap);
    marker.getElement()?.replaceChildren(svgEpingle());

    miniMap.on('click', (event) => {
      if (!etat.ajustementCarte) return;
      etat.lat = Number(event.latlng.lat.toFixed(6));
      etat.lng = Number(event.latlng.lng.toFixed(6));
      marker?.setLatLng([etat.lat, etat.lng]);
      miniMap?.panTo([etat.lat, etat.lng], { animate: !estMouvementReduit() });
      errAdresse.hidden = true;
      inputAdresse.classList.remove('is-invalid');
      majEtatBouton();
    });
  } else {
    btnAjusterCarte.hidden = true;
  }

  btnAjusterCarte.addEventListener('click', () => {
    if (!miniMap) return;
    etat.ajustementCarte = !etat.ajustementCarte;
    mapBox.classList.toggle('is-adjusting', etat.ajustementCarte);
    btnAjusterCarte.classList.toggle('is-active', etat.ajustementCarte);
    icoAjuster.hidden = etat.ajustementCarte;
    labelAjuster.textContent = etat.ajustementCarte ? 'Terminé' : 'Ajuster l’épingle';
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
      inputNom.classList.add('is-invalid');
      inputNom.focus({ preventScroll: true });
    } else if (lower.includes('téléphone') || lower.includes('telephone')) {
      errTel.textContent = msg;
      errTel.hidden = false;
      inputTel.classList.add('is-invalid');
      inputTel.focus({ preventScroll: true });
    } else if (lower.includes('adresse') || lower.includes('latitude') || lower.includes('longitude')) {
      errAdresse.textContent = msg;
      errAdresse.hidden = false;
      inputAdresse.classList.add('is-invalid');
      inputAdresse.focus({ preventScroll: true });
    } else if (lower.includes('créneau') || lower.includes('creneau') || lower.includes('heure')) {
      errCreneau.textContent = msg;
      errCreneau.hidden = false;
      inputDebut.classList.add('is-invalid');
      inputFin.classList.add('is-invalid');
    } else if (lower.includes('information')) {
      errInfos.textContent = msg;
      errInfos.hidden = false;
      inputInfos.classList.add('is-invalid');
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
    if (!validerCreneau()) {
      const firstInvalid = inputDebut.classList.contains('is-invalid') ? inputDebut : inputFin;
      firstInvalid.focus({ preventScroll: true });
      return;
    }
    const debut = heureValide(inputDebut.value);
    const fin = heureValide(inputFin.value);
    const tel = inputTel.value.trim();
    const numero = inputNumero.value.trim();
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
            numero: numero || null,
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
          numero: numero || null,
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
    notePartageText.textContent = autres.length === 1
      ? `Ce point est aussi dans ${libelleArticle(autres[0].name)}. La modification s’applique aux deux.`
      : `Ce point est aussi dans ${formaterListeTournees(autres)}. La modification s’applique à toutes.`;
    notePartage.hidden = false;
  });

  modaleActive = { fermerImmediat };
  document.body.append(backdrop);
  animerEntreeModale(modal, backdrop);
  carteTimer = window.setTimeout(() => {
    carteTimer = 0;
    miniMap?.invalidateSize();
  }, 260);
  inputNom.focus({ preventScroll: true });
}
