// Écran Réglages (DESIGN §5.9). « Actualiser », « À propos » et « Lieux connus »
// sont actifs ; les autres lignes restent en place et explicitement désactivées.
import { clear, el, icon } from '../ui/dom.js';
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { openActionSheet } from '../ui/action-sheet.js';
import { confirmDialog } from '../ui/dialog.js';
import { playIconFeedback } from '../ui/motion.js';
import { show } from '../ui/island.js';
import { showToast } from '../ui/toast.js';
import { openRefreshSheet } from '../refresh.js';
import { apiRequest } from '../api.js';
import { createAutocomplete } from '../autocomplete.js';
import { getGeocodeBias } from '../geo.js';
import { plannedDeparture } from '../core/prediction.js';
import {
  exportBackupDownload, importBackupFromFile, openExportBackup, openImportBackupSheet,
} from '../backup.js';
import { getRecord, putRecord } from '../storage.js';
import { SCREENS, getState, setState, updateQuietly } from '../state.js';
import {
  clearPlaces, deletePlace, getPlaces, isMemoryFallback, loadSettings, loadNavProvider,
  putPlace, rememberPlace, saveNavProvider, saveSettings,
} from '../storage.js';
import { sectionTitle, sheetHeader, splitLabel } from '../ui/clarte.js';


const NAV_OPTIONS = [
  { id: 'auto', label: 'Auto' },
  { id: 'waze', label: 'Waze' },
  { id: 'apple', label: 'Plans' },
  { id: 'google', label: 'Google Maps' },
];

const NAV_LABEL = { auto: 'Navigation auto', waze: 'Waze', apple: 'Plans', google: 'Google Maps' };

const VERSION = '1.0';

function tile(name, tone) {
  return el('span', { className: `settings-tile settings-tile--${tone}` }, [icon(name, 18)]);
}

function row({ label, detail, glyph, tone = 'black', active = false, onActivate, badge }) {
  const copy = el('span', { className: 'settings-row__copy' }, [
    el('span', { className: 'settings-row__label', text: label }),
  ]);
  if (detail) copy.append(el('span', { className: 'settings-row__detail', text: detail }));

  const node = el('button', {
    type: 'button',
    className: `settings-row${active ? '' : ' settings-row--soon'}`,
    attrs: active ? {} : { disabled: true, 'aria-disabled': 'true' },
    on: active && typeof onActivate === 'function' ? { click: onActivate } : {},
  }, [tile(glyph, tone), copy]);

  if (!active) {
    node.append(el('span', { className: 'settings-row__soon', text: badge ?? 'Bientôt' }));
  } else {
    node.append(icon('chevron', 18));
  }
  return node;
}

function group(title, rows) {
  return el('section', { className: 'settings-group' }, [
    el('h3', { className: 'settings-group__title', text: title }),
    el('div', { className: 'settings-group__list' }, rows),
  ]);
}

function openAbout() {
  openActionSheet({
    title: 'À propos',
    build: (body) => {
      body.append(el('div', { className: 'settings-about' }, [
        el('img', {
          attrs: { src: 'assets/brand/prime-logo.svg', alt: 'Prime Logistics', width: '180' },
        }),
        el('p', { text: `Version ${VERSION}` }),
        el('p', {
          className: 'action-sheet__description',
          text: 'Planification de tournées de livraison, directement sur votre téléphone.',
        }),
        el('p', { className: 'field-hint', text: 'Développé par Prime Vision Solutions · 2026' }),
      ]));
    },
  });
}

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}

/** Heure de départ habituelle, avec validation explicite du champ. */
function editDepartTime() {
  const settings = loadSettings(environment());
  openActionSheet({
    title: 'Heure de départ habituelle',
    description: 'Pré-remplit le champ Départ de l’accueil.',
    build(body, close) {
      const input = el('input', {
        attrs: { type: 'time', id: 'setting-depart', value: settings.departTime },
      });
      const save = el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Enregistrer',
        on: {
          click: () => {
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.value)) {
              showToast('Choisissez une heure valide.');
              return;
            }
            const next = saveSettings(environment(), { departTime: input.value });
            setState({ settings: next, departAt: plannedDeparture(new Date(), next.departTime), tour: null });
            show({ icon: 'check', title: `Départ ${input.value}`, duration: 3000 });
            close();
          },
        },
      });
      body.append(el('label', { className: 'field-label', attrs: { for: 'setting-depart' }, text: 'Départ' }), input, save);
    },
  });
}

/** Durée moyenne d'un arrêt, en minutes. */
function editServiceTime() {
  const settings = loadSettings(environment());
  openActionSheet({
    title: "Durée moyenne d'un arrêt",
    description: 'Utilisée tant que la durée apprise est insuffisante.',
    build(body, close) {
      const input = el('input', {
        attrs: {
          type: 'number', id: 'setting-service', min: '5', max: '120', step: '5',
          value: String(Math.round(settings.serviceS / 60)),
        },
      });
      const save = el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Enregistrer',
        on: {
          click: () => {
            const minutes = Number(input.value);
            if (!Number.isFinite(minutes) || minutes < 5 || minutes > 120) {
              showToast('Choisissez une durée entre 5 et 120 minutes.');
              return;
            }
            const next = saveSettings(environment(), { serviceS: Math.round(minutes * 60) });
            setState({ settings: next, tour: null });
            show({ icon: 'check', title: `${minutes} min par arrêt`, duration: 3000 });
            close();
          },
        },
      });
      body.append(el('label', { className: 'field-label', attrs: { for: 'setting-service' }, text: 'Minutes' }), input, save);
    },
  });
}

/** Domicile : carnet puis recherche explicite, jamais de géocodage pendant la frappe. */
function manageHome() {
  const current = loadSettings(environment()).home;
  openActionSheet({
    title: 'Mon domicile',
    description: 'Adresse de retour en fin de tournée, conservée sur ce téléphone.',
    build(body, close) {
      const input = el('input', {
        className: 'input',
        attrs: {
          type: 'search', id: 'home-address', placeholder: 'Adresse du domicile',
          value: current?.label ?? '',
        },
      });
      const suggestions = el('div', { className: 'autocomplete' });
      let chosen = null;
      createAutocomplete(input, suggestions, (suggestion) => {
        chosen = suggestion.free ? null : suggestion;
      }, getGeocodeBias);

      const save = el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Enregistrer le domicile',
        on: {
          click: async () => {
            let address = chosen;
            if (!address && input.value.trim().length >= 3) {
              try {
                const data = await apiRequest('resolve_address', {
                  query: input.value.trim(),
                  depot: getGeocodeBias(),
                });
                address = data.results?.[0] ?? null;
              } catch {
                address = null;
              }
            }
            if (!address || !Number.isFinite(Number(address.lat)) || !Number.isFinite(Number(address.lng))) {
              showToast('Choisissez une adresse dans les suggestions.');
              return;
            }
            const place = await rememberPlace({
              label: address.full_label ?? address.label,
              secondary: address.secondary ?? '',
              lat: address.lat,
              lng: address.lng,
              source: 'home',
              pinned: true,
            });
            const next = saveSettings(environment(), {
              home: {
                label: place.place.label,
                lat: place.place.lat,
                lng: place.place.lng,
              },
            });
            setState({ settings: next });
            show({ icon: 'home', title: 'Domicile enregistré', duration: 3000 });
            close();
          },
        },
      });
      body.append(input, suggestions, save);

      if (current) {
        body.append(el('button', {
          type: 'button',
          className: 'btn btn--quiet btn--danger-text btn--block',
          text: 'Supprimer le domicile',
          on: {
            click: async () => {
              const ok = await confirmDialog({
                title: 'Supprimer le domicile ?',
                message: 'Le retour à la maison ne sera plus proposé.',
                confirmLabel: 'Supprimer',
                danger: true,
              });
              if (!ok) return;
              const next = saveSettings(environment(), { home: null });
              setState({ settings: next });
              close();
            },
          },
        }));
      }
    },
  });
}

/** Gestion du carnet : épinglage, suppression unitaire, tout effacer. */
function managePlaces() {
  const renderList = async (body, close) => {
    const places = await getPlaces();
    const fallback = isMemoryFallback();
    clear(body);
    body.append(el('p', {
      className: 'settings-places__hint',
      text: fallback
        ? 'Stockage temporaire indisponible : ce carnet sera perdu au rechargement.'
        : `${places.length} lieu${places.length > 1 ? 'x' : ''} conservé${places.length > 1 ? 's' : ''} sur ce téléphone.`,
    }));

    if (places.length === 0) {
      body.append(el('p', {
        className: 'settings-places__empty',
        text: 'Ajoutez une adresse pour la retrouver ici hors ligne.',
      }));
      return;
    }

    const list = el('ul', { className: 'settings-places__list' });
    const sorted = [...places].sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true)
      || (b.useCount || 0) - (a.useCount || 0));
    for (const place of sorted) {
      const pinButton = el('button', {
        type: 'button',
        className: `icon-button settings-places__pin${place.pinned ? ' is-pinned' : ''}`,
        attrs: {
          'aria-label': place.pinned ? `Retirer ${place.label} des favoris` : `Épingler ${place.label}`,
          'aria-pressed': String(place.pinned === true),
        },
        on: {
          click: async () => {
            await putPlace({ ...place, pinned: place.pinned !== true });
            await renderList(body, close);
          },
        },
      }, [icon('star', 18)]);
      const removeButton = el('button', {
        type: 'button',
        className: 'icon-button settings-places__remove',
        attrs: { 'aria-label': `Supprimer ${place.label}` },
        on: {
          click: async () => {
            const ok = await confirmDialog({
              title: 'Supprimer ce lieu ?',
              message: place.label,
              confirmLabel: 'Supprimer',
              danger: true,
            });
            if (!ok) return;
            await deletePlace(place.id);
            await renderList(body, close);
            show({ icon: 'check', title: 'Lieu supprimé', duration: 3000 });
          },
        },
      }, [icon('close', 18)]);
      list.append(el('li', { className: 'settings-places__item' }, [
        el('span', { className: 'settings-places__copy' }, [
          el('span', { className: 'settings-places__label', text: place.label }),
          el('span', {
            className: 'settings-places__detail',
            text: [place.secondary, place.pinned ? 'Favori' : `${place.useCount || 1} utilisation${place.useCount > 1 ? 's' : ''}`]
              .filter(Boolean).join(' · '),
          }),
        ]),
        pinButton,
        removeButton,
      ]));
    }
    body.append(list);

    body.append(el('button', {
      type: 'button',
      className: 'btn btn--secondary btn--block settings-places__clear',
      text: 'Tout effacer',
      on: {
        click: async () => {
          const ok = await confirmDialog({
            title: 'Effacer tous les lieux connus ?',
            message: 'Les favoris et l’historique d’utilisation seront supprimés de ce téléphone.',
            confirmLabel: 'Tout effacer',
            danger: true,
          });
          if (!ok) return;
          await clearPlaces();
          await renderList(body, close);
          show({ icon: 'check', title: 'Carnet effacé', duration: 3000 });
        },
      },
    }));
  };

  openActionSheet({
    title: 'Lieux connus',
    description: 'Retrouvez vos adresses même sans réseau.',
    build: (body, close) => { void renderList(body, close); },
  });
}

/** Ligne « Prévisions » : nombre de tournées apprises, avec réinitialisation confirmée (Phase 11, point 3). */
function learningRow() {
  const learn = getState().learning ?? { tours: 0 };
  return row({
    label: 'Prévisions', detail: `${learn.tours || 0} tournées apprises`, glyph: 'sparkle',
    tone: 'green', active: false, badge: 'Bientôt',
  });
}

async function resetLearning() {
  const confirmed = await confirmDialog({
    title: 'Réinitialiser l’apprentissage ?',
    message: 'Les durées et facteurs appris à partir de vos tournées seront remis à zéro.',
    confirmLabel: 'Réinitialiser',
    danger: true,
  });
  if (!confirmed) return;
  await putRecord('learning', { id: 'local', serviceSamples: [], legFactors: {}, tours: 0 });
  setState({ learning: { tours: 0 }, fitToken: getState().fitToken + 1 });
  show({ icon: 'check', title: 'Apprentissage réinitialisé', duration: 3000 });
}

/** Contrôle segmenté iOS : un bouton par choix, la sélection en fond noir (DESIGN §5.9). */
function segmentedControl(options, current, onSelect) {
  const control = el('div', {
    className: 'segmented',
    attrs: { role: 'radiogroup', 'aria-label': 'Application de navigation' },
  });
  const buttons = [];
  options.forEach((option, index) => {
    const chosen = option.id === current;
    const button = el('button', {
      type: 'button',
      className: `segmented__button${chosen ? ' is-chosen' : ''}`,
      attrs: {
        role: 'radio',
        'aria-checked': String(chosen),
        'aria-label': option.label,
        tabindex: String(chosen ? '0' : '-1'),
      },
      on: {
        click: () => {
          onSelect(option.id);
        },
      },
    }, [el('span', { className: 'segmented__label', text: option.label })]);
    buttons.push({ id: option.id, button });
    control.append(button);
  });

  // Navigation clavier : flèches et Entrée sur le radiogroup.
  control.addEventListener('keydown', (event) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const position = buttons.findIndex((item) => item.id === current);
    const next = event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? (position + 1) % buttons.length
      : (position - 1 + buttons.length) % buttons.length;
    buttons.forEach((item, index) => {
      const chosen = index === next;
      item.button.classList.toggle('is-chosen', chosen);
      item.button.setAttribute('aria-checked', String(chosen));
      item.button.setAttribute('tabindex', String(chosen ? '0' : '-1'));
    });
    onSelect(buttons[next].id);
    buttons[next].button.focus();
  });
  return control;
}

/** Ligne de réglage iOS : pastille 30 px colorée, libellé, valeur grise à droite, chevron. */
function settingRow({ glyph, tone, label, value = '', onActivate, fill = false }) {
  return el('button', {
    type: 'button',
    className: 'pl-set',
    on: typeof onActivate === 'function' ? { click: onActivate } : {},
  }, [
    el('span', { className: `pl-set__tile pl-set__tile--${tone}` }, [icon(glyph, 17, fill ? { fill: true } : { stroke: 2.2 })]),
    el('span', { className: 'pl-set__body' }, [
      el('span', { className: 'pl-set__label', text: label }),
      value ? el('span', { className: 'pl-set__value', text: value }) : null,
      el('span', { className: 'pl-set__chevron' }, [icon('chevron', 15, { stroke: 2.4 })]),
    ]),
  ]);
}

function openImportBackup() {
  return openImportBackupSheet();
}

/** Pictogrammes génériques des applis de navigation (pas les logos officiels). */
const NAV_APPS = [
  { id: 'waze', label: 'Waze', glyph: 'truck' },
  { id: 'apple', label: 'Plans', glyph: 'navigate' },
  { id: 'google', label: 'Google Maps', glyph: 'pinOutline' },
];

function navSegment() {
  const saved = loadNavProvider(environment());
  const resolved = saved === 'auto' || !saved
    ? (/iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'apple' : 'google')
    : saved;
  const caption = el('p', { className: 'pl-set-note pl-set-note--center' });
  const control = el('div', { className: 'pl-segment pl-segment--nav', attrs: { role: 'radiogroup', 'aria-label': 'Application de navigation' } });
  const paint = (id) => {
    control.querySelectorAll('.pl-segment__item').forEach((button) => {
      const chosen = button.dataset.id === id;
      button.setAttribute('aria-checked', String(chosen));
      button.setAttribute('aria-selected', String(chosen));
      button.tabIndex = chosen ? 0 : -1;
    });
    caption.textContent = `Itinéraires ouverts avec ${NAV_APPS.find((app) => app.id === id)?.label ?? 'le téléphone'}`;
  };
  NAV_APPS.forEach((app) => {
    control.append(el('button', {
      type: 'button',
      className: 'pl-segment__item pl-segment__item--icon',
      dataset: { id: app.id },
      attrs: { role: 'radio', 'aria-label': app.label, title: app.label },
      on: {
        click: () => {
          saveNavProvider(environment(), app.id);
          paint(app.id);
        },
      },
    }, [icon(app.glyph, 20, app.glyph === 'navigate' ? { fill: true } : { stroke: 2 })]));
  });
  control.addEventListener('keydown', (event) => {
    if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
    event.preventDefault();
    const items = [...control.querySelectorAll('.pl-segment__item')];
    const index = items.findIndex((item) => item.getAttribute('aria-checked') === 'true');
    const next = items[(index + (event.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length];
    next.click();
    next.focus();
  });
  paint(resolved);
  return [control, caption];
}

/** Construit l'écran Réglages (maquette D9). */
export function renderSettings(root) {
  clear(root);
  const settings = getState().settings ?? loadSettings(environment());
  if (!getState().settings) updateQuietly({ settings });

  const placesRow = settingRow({ glyph: 'pinOutline', tone: 'red', label: 'Lieux connus', value: '…', onActivate: managePlaces });
  void getPlaces().then((places) => {
    const value = placesRow.querySelector('.pl-set__value');
    if (value) value.textContent = String(places.length);
  }).catch(() => undefined);

  const [homeStreet, homeCity] = settings.home ? splitLabel(settings.home.label) : ['', ''];
  const openHome = () => setState({
    screen: SCREENS.ADD, addMode: 'home', addTab: 'single', returnScreen: SCREENS.SETTINGS,
    singleQuery: '', singleResults: [], singleStatus: 'idle', selectedResult: null, scan: null, error: null,
  });

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush pl-settings' }, [
    sectionTitle('Application de navigation'),
    ...navSegment(),
    sectionTitle('Domicile'),
    el('div', { className: 'pl-group' }, [
      settings.home
        ? settingRow({ glyph: 'house', tone: 'black', label: homeStreet || settings.home.label, value: homeCity, onActivate: openHome })
        : settingRow({ glyph: 'house', tone: 'black', label: 'Ajouter mon domicile', onActivate: openHome }),
    ]),
    sectionTitle('Tournée'),
    el('div', { className: 'pl-group' }, [
      settingRow({ glyph: 'clock2', tone: 'black', label: 'Heure de départ habituelle', value: settings.departTime, onActivate: editDepartTime }),
      settingRow({ glyph: 'bag', tone: 'black', label: 'Durée moyenne d’un arrêt', value: `${Math.round(settings.serviceS / 60)} min`, onActivate: editServiceTime }),
    ]),
    el('p', { className: 'pl-set-note', text: 'Utilisées pour prédire l’heure de fin. Ajustées automatiquement avec vos tournées.' }),
    sectionTitle('Données sur ce téléphone'),
    el('div', { className: 'pl-group' }, [
      placesRow,
      settingRow({ glyph: 'downloadTray', tone: 'green', label: 'Exporter la sauvegarde', onActivate: () => openExportBackup() }),
      settingRow({ glyph: 'uploadTray', tone: 'dark', label: 'Importer une sauvegarde', onActivate: () => openImportBackup() }),
    ]),
    sectionTitle('Application'),
    el('div', { className: 'pl-group' }, [
      settingRow({
        glyph: 'refresh2', tone: 'dark', label: 'Actualiser l’application',
        onActivate: async (event) => {
          await playIconFeedback(event.currentTarget, 'icon-button--refreshing', 600);
          openRefreshSheet();
        },
      }),
      settingRow({ glyph: 'info2', tone: 'gray', label: 'À propos', value: `Version ${VERSION}`, onActivate: openAbout }),
    ]),
    el('p', { className: 'pl-credit', text: 'Développé par Prime Vision Solutions · 2026' }),
  ]);

  const header = sheetHeader({ title: 'Réglages', onClose: () => setState({ screen: SCREENS.HOME }) });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer les réglages');

  const sheet = el('section', {
    className: 'sheet settings-sheet pl-sheet',
    attrs: { 'aria-label': 'Réglages' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
