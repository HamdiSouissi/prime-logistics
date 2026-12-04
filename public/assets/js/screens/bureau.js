// V1.2 Design LG — écrans « bureau » de la fenêtre qui n'ont pas encore de
// contenu en V1.2 : En direct et Statistiques. Écrans vides propres, avec une
// phrase d'explication et aucune donnée (jamais de chiffres fictifs).
// « Points » rejoint le carnet des lieux au lot suivant du design.

import { clear, el } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { createStats } from '../ui/stats.js';
import { secondaryButton, sectionTitle, sheetHeader } from '../ui/clarte.js';
import { apiRequest } from '../api.js';
import { SCREENS, setState } from '../state.js';
import { arreterEnDirect, demarrerEnDirect, obtenirTour } from '../live-direct.js';

/** Un écran vide de la fenêtre : barre de titre + encadré d'explication. */
function renderEcranVide(root, { aria, titre, encadre, explication }) {
  clear(root);
  const content = el('div', { className: 'sheet-scroll pl-scroll' }, [
    el('div', { className: 'pl-group lg-card' }, [
      el('div', { className: 'pl-order lg-row' }, [
        el('div', { className: 'pl-order__body' }, [
          el('span', { className: 'pl-order__label', text: encadre }),
          el('span', { className: 'lg-second', text: explication }),
        ]),
      ]),
    ]),
  ]);

  const header = sheetHeader({
    title: titre,
    onClose: () => setState({ screen: SCREENS.PLANNING }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', `Fermer ${titre.toLowerCase()}`);

  const sheet = el('section', {
    className: 'sheet pl-sheet',
    attrs: { 'aria-label': aria },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}

/** « Suivi en direct » (V1.3) : carte des tournées du jour + fenêtre d'avancement. */
/** Détail d'une tournée en cours (V1.3). */
function renderDetailTournee(root, tour) {
  arreterEnDirect();
  clear(root);
  const mapElement = el('div', { className: 'lg-live-map' });
  const ecart = tour.ecart_min;
  const chiffres = createStats([
    { label: 'Livrés', value: String(Number(tour.compteurs?.livres || 0)) },
    { label: 'Fin prévue', value: tour.fin_prevue ? String(tour.fin_prevue).slice(11, 16) : '—' },
    { label: 'Écart', value: ecart === null || ecart === undefined ? '—' : `${Number(ecart) > 0 ? '+' : ''}${Math.round(Number(ecart))} min` },
  ]);

  const prenom = String(tour.chauffeur?.nom ?? '').trim().split(/\s+/)[0] || 'le chauffeur';
  const appeler = tour.chauffeur?.telephone
    ? secondaryButton(`Appeler ${prenom}`, { onClick: () => { globalThis.location.href = `tel:${tour.chauffeur.telephone}`; } })
    : null;
  const centrer = secondaryButton('Centrer', { onClick: () => centrerCarte?.() });

  // TOUS LES ARRÊTS : livrés en barrés, échec en rouge avec motif,
  // arrêt suivant « En route » rosé, à venir « ~HH:MM » depuis arrivee_prevue.
  const arrets = tour.arrets ?? [];
  const suivantIndex = arrets.findIndex((arret) => arret.statut === 'a_venir');
  const lignesArrets = arrets.map((arret, index) => {
    const livree = arret.statut === 'livre';
    const echec = arret.statut === 'echec';
    const suivant = index === suivantIndex && tour.statut === 'en_cours';
    const heure = livree || echec
      ? String(arret.fin_sur_place ?? arret.arrivee_reelle ?? '').slice(11, 16)
      : (arret.arrivee_prevue ? `~${String(arret.arrivee_prevue).slice(11, 16)}` : '—');
    return el('div', { className: `pl-order lg-row lg-live-detail-row${suivant ? ' lg-live-detail-row--suivant' : ''}` }, [
      el('div', { className: 'pl-order__body' }, [
        el('div', { className: 'lg-live-detail-row__top' }, [
          el('span', {
            className: `lg-live-detail-row__title${livree ? ' lg-live-detail-row__title--livre' : ''}`,
            text: arret.nom || `Arrêt ${index + 1}`,
          }),
          suivant
            ? el('span', { className: 'pl-badge lg-live-pill lg-live-pill--suivant', text: 'En route' })
            : el('span', {
              className: `lg-live-detail-row__heure${livree ? ' lg-live-detail-row__heure--ok' : ''}${echec ? ' lg-live-detail-row__heure--echec' : ''}`,
              text: heure,
            }),
        ]),
        echec && arret.motif_echec ? el('p', { className: 'lg-live-detail-row__motif', text: arret.motif_echec }) : null,
        arret.adresse ? el('p', { className: 'pl-order__label', text: arret.adresse }) : null,
      ]),
    ]);
  });

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
    mapElement,
    chiffres,
    el('div', { className: 'lg-live-window lg-window' }, [
      el('div', { className: 'lg-live-actions' }, [appeler, centrer].filter(Boolean)),
      sectionTitle('TOUS LES ARRÊTS'),
      el('div', { className: 'pl-group' }, lignesArrets),
    ]),
  ]);

  const header = sheetHeader({
    title: `${tour.tournee_type?.nom ?? 'Tournée'} · ${tour.chauffeur?.nom ?? '—'}`,
    subtitle: tour.en_pause ? 'En pause' : (tour.statut === 'en_cours' ? 'En cours' : 'Attente du départ'),
    onClose: () => setState({ enDirectDetailId: null }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Retour au suivi en direct');

  const sheet = el('section', {
    className: 'sheet pl-sheet',
    attrs: { 'aria-label': 'Détail de la tournée' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  // Bouton verre « ‹ En direct » sous l'en-tête (retour au suivi).
  const retour = secondaryButton('‹ En direct', { onClick: () => setState({ enDirectDetailId: null }) });
  retour.classList.add('lg-live-retour');
  header.after(retour);
  initSheet(sheet, { header, scroller: content });
  root.append(sheet);

  // Carte centrée sur la tournée (camion + tracé).
  let centrerCarte = null;
  if (globalThis.L) {
    const carte = globalThis.L.map(mapElement, { zoomControl: false, attributionControl: false });
    globalThis.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(carte);
    const trace = arrets.filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lng)).map((a) => [a.lat, a.lng]);
    const centres = [];
    if (tour.position) {
      globalThis.L.marker([tour.position.lat, tour.position.lng], {
        icon: globalThis.L.divIcon({
          className: 'lg-live-truck',
          html: `<div style="background:${tour.en_pause ? '#8E9196' : '#0A84FF'}">${tour.chauffeur?.initiales ?? ''}</div>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        }),
      }).addTo(carte);
      centres.push([tour.position.lat, tour.position.lng]);
    }
    if (trace.length > 1) globalThis.L.polyline(trace, { color: '#0A84FF', weight: 4, opacity: 0.9 }).addTo(carte);
    centres.push(...trace);
    centrerCarte = () => {
      if (centres.length > 0) carte.fitBounds(globalThis.L.latLngBounds(centres), { padding: [40, 40], maxZoom: 15 });
    };
    centrerCarte();
  }
}

/** « Suivi en direct » (V1.3) : liste des tournées, ou détail d'une tournée. */
export function renderEnDirect(root, state) {
  const detail = state?.enDirectDetailId ? obtenirTour(state.enDirectDetailId) : null;
  if (detail) {
    renderDetailTournee(root, detail);
    return;
  }
  clear(root);
  const mapContainer = el('div', { className: 'lg-live-map', attrs: { 'aria-label': 'Carte des tournées du jour' } });
  const fenetre = el('div', { className: 'lg-live-window lg-window' });
  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [mapContainer, fenetre]);

  const header = sheetHeader({
    title: 'En direct',
    onClose: () => setState({ screen: SCREENS.PLANNING }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer le suivi en direct');

  const sheet = el('section', {
    className: 'sheet pl-sheet',
    attrs: { 'aria-label': 'Suivi en direct' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
  // Rafraîchissement toutes les 20 s, arrêté à la sortie de l'écran (app.js).
  demarrerEnDirect({
    fenetre,
    mapContainer,
    onClickTour: (tourClique) => setState({ enDirectDetailId: String(tourClique.id) }),
  });
}

/** « Statistiques » : arrivent en V1.4. */
export function renderStatistiques(root) {
  renderEcranVide(root, {
    aria: 'Statistiques',
    titre: 'Statistiques',
    encadre: 'Statistiques — arrivent en V1.4',
    explication: 'Ponctualité, durées et recommandations s’afficheront ici, calculées sur votre historique réel.',
  });
}

/** V1.2 Design LG — « Points » : carnet des lieux (places.list), en lecture seule. */
export function renderPoints(root) {
  clear(root);
  const content = el('div', { className: 'sheet-scroll pl-scroll' }, [
    el('p', { className: 'pl-set-note pl-set-note--center', text: 'Chargement des points…' }),
  ]);

  const header = sheetHeader({
    title: 'Points',
    onClose: () => setState({ screen: SCREENS.PLANNING }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer les points');

  const sheet = el('section', {
    className: 'sheet pl-sheet',
    attrs: { 'aria-label': 'Points de livraison' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);

  void (async () => {
    clear(content);
    let lieux = [];
    try {
      const data = await apiRequest('places.list', {});
      lieux = Array.isArray(data?.places) ? data.places : [];
    } catch {
      lieux = [];
    }
    if (lieux.length === 0) {
      content.append(el('p', {
        className: 'pl-set-note pl-set-note--center',
        text: 'Aucun point enregistré pour l’instant.',
      }));
      return;
    }
    content.append(sectionTitle('Carnet des points', `${lieux.length} point${lieux.length > 1 ? 's' : ''}`));
    const groupe = el('div', { className: 'pl-group' });
    for (const lieu of lieux) {
      const lignes = [lieu.telephone, lieu.email, lieu.informations]
        .filter((valeur) => typeof valeur === 'string' && valeur.trim() !== '');
      groupe.append(el('div', { className: 'pl-order lg-row' }, [
        el('div', { className: 'pl-order__body' }, [
          el('span', { className: 'pl-order__label', text: lieu.nom }),
          lieu.adresse ? el('span', { className: 'lg-second', text: lieu.adresse }) : null,
          ...lignes.map((valeur) => el('span', { className: 'lg-second', text: valeur })),
        ]),
      ]));
    }
    content.append(groupe);
  })();
}