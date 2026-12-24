// V1.1.2 D3 : fiche d'un point de livraison, ouverte depuis un marqueur ou une ligne d'arrêt
// (Tournée prête, Tournée en cours). Feuille posée par-dessus le panneau, sans changer d'écran.

import { boutonLettreVoiture } from './lettre-voiture.js';
import { el, icon } from './ui/dom.js';
import { splitLabel } from './ui/clarte.js';
import { formatHeure24, windowLabel } from './ui/format.js';
import { enseigneLabel, nomArret, stopDurationMin } from './v11.js';
import { getPlaces, loadSettings, saveLiveTour } from './storage.js';
import { getState, setState } from './state.js';
import { compteur } from './livraison/ui.js';
import { openNavigationTo } from './live-actions.js';
import { aEnseigne, libelleTypePoint, titreUnite, uniteActivite } from './activite-config.js';

const STATUS_TEXT = {
  pending: 'À livrer',
  en_route: 'En route',
  arrived: 'Sur place',
  done: 'Livré',
  failed: 'Échec',
  skipped: 'Non visité',
};

const CLOSE_DRAG_PX = 80;
let active = null;

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}

/** « 07:42 » depuis une date ISO ; texte vide si la date est absente ou invalide. */
function clock(value) {
  return formatHeure24(value);
}

function close() {
  if (!active) return;
  const { root, previousFocus, onKey } = active;
  active = null;
  document.removeEventListener('keydown', onKey);
  root.hidden = true;
  root.replaceChildren();
  previousFocus?.focus?.({ preventScroll: true });
}

/** Ligne « libellé · valeur », avec un bouton rond d'action facultatif (Appeler, Écrire). */
function infoRow(label, value, action = null) {
  return el('div', { className: 'pl-ps__row' }, [
    el('span', { className: 'pl-ps__label', text: label }),
    el('span', { className: 'pl-ps__value', text: value }),
    action ? el('a', {
      className: 'pl-ps__round',
      attrs: { href: action.href, 'aria-label': action.label, title: action.label },
    }, [icon(action.icon, 17, { stroke: 2.2 })]) : null,
  ]);
}

function group(title, rows) {
  const filled = rows.filter(Boolean);
  if (filled.length === 0) return null;
  return el('section', { className: 'pl-ps__group' }, [
    el('h3', { className: 'pl-ps__group-title', text: title }),
    el('div', { className: 'pl-ps__card' }, filled),
  ]);
}

/** Complète un arrêt avec le lieu du carnet (type, enseigne, créneau, contact à jour). */
async function withPlace(stop) {
  try {
    const places = await getPlaces();
    const place = places.find((item) => item.id === (stop.placeId ?? stop.id));
    if (!place) return stop;
    const merged = { ...place, ...stop };
    for (const key of ['nom', 'telephone', 'email', 'informations', 'type', 'enseigne', 'window']) {
      if (!stop[key] && place[key]) merged[key] = place[key];
    }
    return merged;
  } catch {
    return stop;
  }
}

/** Fiche du point : Livraison puis Contact ; lignes vides masquées ; « Y aller » en bas. */
export async function openPointSheet(stop, details = {}) {
  const root = document.getElementById('point-sheet-root');
  if (!root || !stop) return;
  close();
  const data = await withPlace(stop);
  const settings = details.settings ?? loadSettings(environment());

  const { nom, adresse } = nomArret(data);
  const title = nom || 'Point de livraison';
  const isShop = data.type === 'boutique';
  const subtitle = [libelleTypePoint(data.type), isShop || !aEnseigne() ? '' : enseigneLabel(data.enseigne)]
    .filter(Boolean).join(' · ');

  const status = details.status ?? data.status ?? '';
  const arrivedAt = clock(details.arrivedAt ?? data.arrivedAt);
  const doneAt = clock(details.doneAt ?? data.doneAt);
  const planned = clock(details.etaAt ?? data.etaAt);
  const statusText = STATUS_TEXT[status] ?? '';
  const statusDetail = [statusText, arrivedAt ? `arrivé ${arrivedAt}` : '', doneAt ? `fini ${doneAt}` : '']
    .filter(Boolean).join(' · ');

  const adresseAffichee = adresse || (data.label && data.label !== title ? String(data.label) : '');
  const delivery = group('Livraison', [
    adresseAffichee ? infoRow('Adresse', String(adresseAffichee)) : null,
    windowLabel(data.window) ? infoRow('Créneau', windowLabel(data.window)) : null,
    planned ? infoRow('Arrivée prévue', planned) : null,
    infoRow('Durée sur place', `${stopDurationMin(data, settings)} min`),
    statusDetail ? infoRow('Statut', statusDetail) : null,
  ]);

  // Cagettes de ce point : saisies ici, gardées sur l'arrêt (tournée prête et en cours).
  let cagettes = Number.isFinite(Number(data.cagettes)) && data.cagettes !== null && data.cagettes !== ''
    ? Number(data.cagettes) : null;
  const cagettesBloc = el('section', { className: 'pl-ps__group' });
  const dessinerCagettes = () => {
    cagettesBloc.replaceChildren(
      el('h3', { className: 'pl-ps__group-title', text: titreUnite() }),
      el('div', { className: 'pl-ps__card' }, [
        el('div', { className: 'pl-ps__row' }, [
          el('span', { className: 'pl-ps__label', text: `Nombre de ${uniteActivite().pluriel}` }),
          compteur(cagettes, {
            min: 0,
            surChange: (valeur) => {
              cagettes = Math.min(999, Math.max(0, Number(valeur)));
              const etat = getState();
              const maj = (liste) => (Array.isArray(liste)
                ? liste.map((item) => (item.id === stop.id ? { ...item, cagettes } : item))
                : liste);
              const liveTour = etat.liveTour ? { ...etat.liveTour, stops: maj(etat.liveTour.stops) } : etat.liveTour;
              if (liveTour && liveTour !== etat.liveTour) saveLiveTour(environment(), liveTour);
              setState({ stops: maj(etat.stops), liveTour });
              dessinerCagettes();
            },
          }),
        ]),
      ]),
    );
  };
  dessinerCagettes();

  const phone = String(data.telephone ?? '').trim();
  const dial = phone.replace(/[^0-9+]/g, '');
  const email = String(data.email ?? '').trim();
  const notes = String(data.informations ?? '').trim();
  const contact = group('Contact', [
    phone ? infoRow('Téléphone', phone, dial ? { href: `tel:${dial}`, label: 'Appeler', icon: 'phone' } : null) : null,
    email ? infoRow('E-mail', email, { href: `mailto:${email}`, label: 'Écrire', icon: 'mail' }) : null,
    notes ? infoRow('Informations', notes) : null,
  ]);

  // V1.6 : lettre de voiture pour ce seul point (jamais les autres clients).
  const etatLv = getState();
  const bLv = boutonLettreVoiture({
    type: 'point',
    tourneeId: etatLv.liveTour?.id ?? null,
    affectationId: etatLv.liveTour?.affectationId ?? etatLv.tour?.affectationId ?? null,
    lieuId: data.placeId ?? stop.placeId ?? null,
  });
  const lettrePoint = bLv ? el('section', { className: 'pl-ps__group' }, [bLv]) : null;

  const closeButton = el('button', {
    type: 'button',
    className: 'pl-ps__close',
    attrs: { 'aria-label': 'Fermer' },
    on: { click: close },
  }, [icon('close', 13, { stroke: 3 })]);
  const head = el('div', { className: 'pl-ps__head' }, [
    el('span', { className: 'pl-ps__handle', attrs: { 'aria-hidden': 'true' } }),
    el('div', { className: 'pl-ps__head-row' }, [
      el('div', { className: 'pl-ps__titles' }, [
        el('h2', { className: 'pl-ps__title', text: title }),
        subtitle ? el('p', { className: 'pl-ps__subtitle', text: subtitle }) : null,
      ]),
      closeButton,
    ]),
  ]);

  const go = el('button', {
    type: 'button',
    className: 'pl-btn pl-btn--primary pl-ps__go',
    on: {
      click: () => {
        openNavigationTo(Number(data.lat), Number(data.lng ?? data.lon));
      },
    },
  }, [icon('navigate', 19, { fill: true }), el('span', { text: 'Y aller' })]);

  const card = el('div', {
    className: 'pl-ps',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
  }, [
    head,
    el('div', { className: 'pl-ps__body' }, [delivery, cagettesBloc, contact, lettrePoint]),
    el('div', { className: 'pl-ps__footer' }, [go]),
  ]);
  const backdrop = el('button', {
    type: 'button',
    className: 'pl-ps__backdrop',
    attrs: { 'aria-label': 'Fermer la fiche', tabindex: '-1' },
    on: { click: close },
  });

  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  root.replaceChildren(backdrop, card);
  root.hidden = false;
  active = { root, previousFocus: document.activeElement, onKey };
  closeButton.focus({ preventScroll: true });

  // Glisser vers le bas depuis l'en-tête : au-delà de 80 px la fiche se ferme.
  let startY = null;
  head.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.pl-ps__close')) return;
    startY = event.clientY;
    card.classList.add('is-dragging');
    head.setPointerCapture?.(event.pointerId);
  });
  head.addEventListener('pointermove', (event) => {
    if (startY === null) return;
    card.style.transform = `translateY(${Math.max(0, event.clientY - startY)}px)`;
  });
  const endDrag = (event) => {
    if (startY === null) return;
    const dy = Math.max(0, event.clientY - startY);
    startY = null;
    card.classList.remove('is-dragging');
    card.style.transform = '';
    if (dy > CLOSE_DRAG_PX) close();
  };
  head.addEventListener('pointerup', endDrag);
  head.addEventListener('pointercancel', endDrag);
}

export function closePointSheet() {
  close();
}

export function isPointSheetOpen() {
  return Boolean(active);
}
