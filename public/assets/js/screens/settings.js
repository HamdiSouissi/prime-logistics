// Écran Réglages (DESIGN §5.9). « Actualiser », « À propos » et « Lieux connus »
// sont actifs ; les autres lignes restent en place et explicitement désactivées.
import { clear, el, icon } from '../ui/dom.js';
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { openActionSheet } from '../ui/action-sheet.js';
import { createStats } from '../ui/stats.js';
import { confirmDialog } from '../ui/dialog.js';
import { playIconFeedback } from '../ui/motion.js';
import { show } from '../ui/island.js';
import { showToast } from '../ui/toast.js';
import { openRefreshSheet } from '../refresh.js';
import { listTours } from '../history-store.js';
import { historyExportTable, exportRowsWithFormatPicker } from '../import-actions.js';
import { apiRequest, derniereSynchro } from '../api.js';
import { getUtilisateur, getEntreprise, majEntrepriseReglages, apresDeconnexion } from '../auth.js';
import { ouvrirEquipe } from '../equipe-actions.js';
import { createAutocomplete } from '../autocomplete.js';
import { getGeocodeBias } from '../geo.js';
import { plannedDeparture } from '../core/prediction.js';
import {
  buildBackupPayload, exportBackupDownload, importBackupFromFile, openExportBackup, openImportBackupSheet,
} from '../backup.js';
import { getRecord, putRecord } from '../storage.js';
import { SCREENS, getState, setState, updateQuietly } from '../state.js';
import {
  clearPlaces, deletePlace, getPlaces, isMemoryFallback, loadSettings, loadNavProvider,
  putPlace, rememberPlace, saveNavProvider, saveSettings,
} from '../storage.js';
import {
  sectionTitle, sheetHeader, splitLabel,
} from '../ui/clarte.js';
import { nombreEnAttente, synchroniser, viderCache } from '../sync-queue.js';
import { estBureau } from '../liquid-glass.js';
import { openInstallGuide } from '../install.js';
import { isStandalone } from '../pwa.js';
import { initialesNom } from '../bureau-format.js';

// V1.1 : sous-titre du panneau pendant cette version.
const V11_SUBTITLE = 'Nouveautés V1.1 : dépôt, retour, durées';

/** Ligne de réglage V1.1 : carré d'icône 30 px, titre 16 px, sous-ligne 13 px, chevron › 22 px. */
function v11Row({ glyph, tone, title, detail, right = null, onActivate, last = false, chevron = true, danger = false }) {
  // Ligne avec contrôle intégré (switch, stepper) et sans action de ligne :
  // une div, car un <button disabled> désactiverait aussi son contrôle enfant.
  const interactive = typeof onActivate === 'function';
  const node = el(right !== null && !interactive ? 'div' : 'button', {
    type: right !== null && !interactive ? null : 'button',
    className: 'pl-vrow',
    attrs: interactive ? {} : (right !== null ? {} : { disabled: true, 'aria-disabled': 'true' }),
    on: interactive ? { click: onActivate } : {},
  }, [
    el('span', { className: `pl-set__tile pl-vrow__tile pl-set__tile--${tone}` }, [icon(glyph, 16, { stroke: 2.2 })]),
    el('span', { className: 'pl-vrow__copy' }, [
      el('span', { className: 'pl-vrow__title', text: title }),
      detail ? el('span', { className: 'pl-vrow__sub', text: detail }) : null,
    ]),
    right,
    chevron ? el('span', { className: 'pl-vrow__chevron' }, [icon('chevron', 22, { stroke: 2.2 })]) : null,
  ]);
  if (last) node.classList.add('pl-vrow--last');
  if (danger) node.classList.add('pl-vrow--danger');
  return node;
}

/** Switch iOS 51 × 31 : actif vert, bouton blanc 27 px à droite. */
function switchControl(checked, onChange, label) {
  const control = el('button', {
    type: 'button',
    className: `pl-switch${checked ? ' is-on' : ''}`,
    attrs: {
      role: 'switch',
      'aria-checked': String(checked === true),
      'aria-label': label,
    },
    on: {
      click: () => {
        const next = control.getAttribute('aria-checked') !== 'true';
        control.classList.toggle('is-on', next);
        control.setAttribute('aria-checked', String(next));
        onChange(next);
      },
    },
  });
  return control;
}

/** Stepper − / + : deux boutons 36 × 32, séparés par un trait vertical. */
function stepperControl(value, onChange, label) {
  const display = el('span', { className: 'pl-stepper__value', text: `${value} min` });
  const minus = el('button', {
    type: 'button',
    className: 'pl-stepper__button',
    text: '−',
    attrs: { 'aria-label': `Réduire ${label}` },
    on: { click: () => onChange(value - 1) },
  });
  const plus = el('button', {
    type: 'button',
    className: 'pl-stepper__button',
    text: '+',
    attrs: { 'aria-label': `Augmenter ${label}` },
    on: { click: () => onChange(value + 1) },
  });
  const control = el('div', { className: 'pl-stepper' }, [minus, plus]);
  const wrap = el('div', { className: 'pl-stepper__wrap' }, [display, control]);
  wrap.update = (next) => {
    value = next;
    display.textContent = `${value} min`;
    minus.disabled = value <= 1;
    plus.disabled = value >= 90;
  };
  wrap.update(value);
  return wrap;
}

const NAV_LABEL = { auto: 'Navigation auto', waze: 'Waze', apple: 'Plans', google: 'Google Maps' };

// V1.2 M4d — Étiquettes des rôles pour l'écran Réglages.
const ROLES = { chauffeur: 'Chauffeur', dispatcher: 'Dispatcher', admin: 'Administrateur' };

function rondInitiales(nom) {
  const initiales = String(nom ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((mot) => mot[0].toUpperCase())
    .join('') || '·';
  return el('span', { className: 'equipe-avatar', text: initiales });
}

/** Ligne « Synchronisation » : « À jour · 04:12 » (heure de la dernière réponse serveur). */
function sousLigneSynchronisation() {
  const moment = derniereSynchro();
  if (moment === null) return 'À jour';
  const heure = new Date(moment).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return `À jour · ${heure}`;
}

/** « Se déconnecter » : confirmation, auth.logout, écran Connexion. */
/** V1.2 M6 : résultat de la reprise (lieux, tournées types, tournées). */
function feuilleImportTelephone(resultat) {
  const rapproches = Number(resultat?.rapproches ?? 0);
  openActionSheet({
    title: 'Données importées',
    build(body, close) {
      body.append(createStats([
        { label: 'Lieux', value: String(resultat?.lieux ?? 0) },
        { label: 'Tournées types', value: String(resultat?.tourneesTypes ?? 0) },
        { label: 'Tournées', value: String(resultat?.tournees ?? 0) },
      ]));
      if (rapproches > 0) {
        body.append(el('p', {
          className: 'action-sheet__description',
          text: rapproches > 1
            ? `${rapproches} lieux déjà présents, rapprochés`
            : '1 lieu déjà présent, rapproché',
        }));
      }
      body.append(el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Fermer',
        on: { click: () => close() },
      }));
    },
  });
}

/** V1.2 M6 : reprise des lieux, tournées types et tournées du téléphone (jamais le domicile). */
async function importerDonneesTelephone() {
  try {
    const sauvegarde = await buildBackupPayload();
    const resultat = await apiRequest('migration.import_device', {
      places: sauvegarde.places ?? [],
      tourTypes: sauvegarde.tourTypes ?? [],
      tours: sauvegarde.tours ?? [],
    });
    feuilleImportTelephone(resultat);
  } catch (error) {
    show({ icon: 'warning', title: 'Import impossible', detail: error?.message ?? '', duration: 6000 });
  }
}

function deconnexion() {
  void confirmDialog({
    title: 'Se déconnecter ?',
    message: 'Les actions en attente seront envoyées avant.',
    confirmLabel: 'Se déconnecter',
    danger: true,
  }).then(async (ok) => {
    if (!ok) return;
    // V1.2 M5 : refus tant que des actions ne sont pas parties vers le serveur.
    await synchroniser();
    const enAttente = await nombreEnAttente();
    if (enAttente > 0) {
      const { show } = await import('../ui/island.js');
      show({
        icon: 'warning',
        title: `${enAttente} action${enAttente > 1 ? 's' : ''} non envoyée${enAttente > 1 ? 's' : ''}`,
        detail: 'Reconnectez-vous au réseau avant de vous déconnecter.',
        duration: 6000,
      });
      return;
    }
    apiRequest('auth.logout')
      .catch(() => undefined)
      .then(() => viderCache().catch(() => undefined))
      .then(() => apresDeconnexion());
  });
}

/** Sections de tête en mode connecté : COMPTE, ÉQUIPE (admin), DONNÉES. */
function sectionsSession() {
  const utilisateur = getUtilisateur();
  const entreprise = getEntreprise();
  const estAdmin = utilisateur?.role === 'admin';
  // V1.2 Design LG : le profil affiche l'e-mail (bureau) sinon l'entreprise.
  const sousTitreProfil = estBureau()
    ? `${ROLES[utilisateur.role] ?? utilisateur.role} · ${utilisateur.email ?? ''}`
    : `${ROLES[utilisateur.role] ?? utilisateur.role} · ${entreprise?.nom ?? ''}`;
  return [
    sectionTitle('Compte'),
    el('div', { className: 'pl-group' }, [
      el('div', { className: 'pl-vrow settings-compte-row' }, [
        rondInitiales(utilisateur.nom),
        el('span', { className: 'pl-vrow__copy' }, [
          el('span', { className: 'pl-vrow__title', text: String(utilisateur.nom ?? '') }),
          el('span', { className: 'pl-vrow__sub', text: sousTitreProfil }),
        ]),
      ]),
      v11Row({
        glyph: 'refresh2', tone: 'dark', title: 'Synchronisation',
        detail: sousLigneSynchronisation(), chevron: false,
      }),
      // V1.2 Design LG (Lot 5) : changement volontaire du mot de passe (bureau).
      ...(estBureau()
        ? [v11Row({
          glyph: 'lock', tone: 'gray', title: 'Mot de passe',
          onActivate: () => setState({ screen: SCREENS.PASSWORD, passwordChange: true }),
        })]
        : []),
      v11Row({
        glyph: 'power', tone: 'red', title: 'Se déconnecter',
        last: true, chevron: false, danger: true, onActivate: deconnexion,
      }),
    ]),
    ...(estAdmin ? [sectionTitle('Équipe'), el('div', { className: 'pl-group' }, [
      v11Row({
        glyph: 'person', tone: 'black', title: 'Utilisateurs',
        detail: 'Comptes de l’entreprise', last: true,
        onActivate: () => ouvrirEquipe(),
      }),
    ])] : []),
    sectionTitle('Données'),
    el('div', { className: 'pl-group' }, [
      v11Row({
        glyph: 'lock', tone: 'gray', title: 'Données et géolocalisation',
        onActivate: () => setState({ screen: SCREENS.RGPD }),
      }),
      // Recette M4e : l'export d'historique quitte le pied fixe pour devenir
      // une ligne du groupe DONNÉES (rien ne recouvre plus la section DÉPÔT).
      v11Row({
        glyph: 'downloadTray', tone: 'green', title: 'Exporter l’historique · CSV / Excel',
        last: true,
        onActivate: () => void exportHistory(),
      }),
    ]),
    // M6 ajoutera ici « Importer les données de ce téléphone » (admin, dispatcher) :
    // masquée tant que le rapprochement serveur n'existe pas (recette M4d).
  ];
}

const VERSION = '1.3.2';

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
    build: (body, close) => {
      const enfants = [
        el('img', {
          attrs: { src: 'assets/brand/prime-logo.svg', alt: 'Prime Logistics', width: '180' },
        }),
        el('p', { text: `Version ${VERSION}` }),
        el('p', {
          className: 'action-sheet__description',
          text: 'Planification de tournées de livraison, directement sur votre téléphone.',
        }),
        el('p', { className: 'field-hint', text: 'Développé par Prime Vision Solutions · 2026' }),
      ];
      if (!isStandalone()) {
        enfants.push(el('button', {
          type: 'button',
          className: 'btn btn--primary btn--block',
          text: 'Installer sur l’écran d’accueil',
          on: {
            click: () => {
              close();
              openInstallGuide();
            },
          },
        }));
      }
      body.append(el('div', { className: 'settings-about' }, enfants));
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
    const texte = !estBureau(); // V1.3.2 : « Waze | Plans | Google Maps » côté chauffeur
    control.append(el('button', {
      type: 'button',
      className: `pl-segment__item${texte ? ' pl-segment__item--text' : ' pl-segment__item--icon'}`,
      dataset: { id: app.id },
      attrs: { role: 'radio', 'aria-label': app.label, title: app.label },
      on: {
        click: () => {
          saveNavProvider(environment(), app.id);
          paint(app.id);
        },
      },
    }, [texte ? document.createTextNode(app.label) : icon(app.glyph, 20, app.glyph === 'navigate' ? { fill: true } : { stroke: 2 })]));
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
  if (estBureau()) {
    renderSettingsBureau(root);
    return;
  }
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
  // V1.1 : le dépôt s'édite avec la même recherche d'adresse que les points.
  const openDepot = () => setState({
    screen: SCREENS.ADD, addMode: 'depot', addTab: 'single', returnScreen: SCREENS.SETTINGS,
    singleQuery: '', singleResults: [], singleStatus: 'idle', selectedResult: null, scan: null, error: null,
  });

  // V1.1 — Durée d'arrêt par type (remplace « Durée moyenne d'un arrêt »).
  // V1.2 M4d : compte connecté, l'encadrement enregistre aussi la durée dans
  // les réglages de l'entreprise (settings.company.save) ; l'affichage suit.
  const champEntreprise = { durationMagasin: 'dureeMagasinMin', durationBoutique: 'dureeBoutiqueMin' };
  const changeDuration = (kind) => (value) => {
    const clamped = Math.max(1, Math.min(90, Math.round(Number(value))));
    if (!Number.isFinite(clamped) || clamped === settings[kind]) return;
    const next = saveSettings(environment(), { [kind]: clamped });
    setState({ settings: next, tour: null });
    if (utilisateur !== null) {
      const champ = champEntreprise[kind];
      apiRequest('settings.company.save', { [champ === 'dureeMagasinMin' ? 'duree_magasin_min' : 'duree_boutique_min']: clamped })
        .then(() => {
          majEntrepriseReglages({ [champ]: clamped });
          setState({}); // l'affichage suit la valeur enregistrée
        })
        .catch(() => undefined);
    }
  };

  // V1.2 M4d : compte connecté → sections COMPTE / ÉQUIPE / DONNÉES en tête
  // et valeurs de l'entreprise (dépôt, durées). Mode V1.1 sans compte : inchangé.
  const utilisateur = getUtilisateur();
  const entreprise = getEntreprise();
  const reglagesEntreprise = entreprise?.reglages ?? null;
  const estChauffeur = utilisateur?.role === 'chauffeur';

  // V1.3.2 (maquette chauffeur Liquid Glass) : profil · navigation · tournée · application ·
  // se déconnecter. Les autres réglages (dépôt sans compte, données, sauvegarde) sont conservés.
  const groupeDuree = [
    !estChauffeur
      ? v11Row({
        glyph: 'basket', tone: 'blue', title: 'Magasin', detail: 'Durée d’un arrêt',
        right: stepperControl(reglagesEntreprise?.dureeMagasinMin ?? settings.durationMagasin, changeDuration('durationMagasin'), 'Magasin'),
      })
      : v11Row({
        glyph: 'basket', tone: 'blue', title: 'Durée · magasin',
        detail: `${reglagesEntreprise?.dureeMagasinMin ?? settings.durationMagasin} min`, chevron: false,
      }),
    !estChauffeur
      ? v11Row({
        glyph: 'box', tone: 'dark', title: 'Boutique', detail: 'Durée d’un arrêt',
        right: stepperControl(reglagesEntreprise?.dureeBoutiqueMin ?? settings.durationBoutique, changeDuration('durationBoutique'), 'Boutique'),
      })
      : v11Row({
        glyph: 'box', tone: 'dark', title: 'Durée · boutique',
        detail: `${reglagesEntreprise?.dureeBoutiqueMin ?? settings.durationBoutique} min`, chevron: false,
      }),
  ];
  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush pl-settings' }, [
    // Profil (compte connecté) : initiales, nom, « Chauffeur · e-mail ».
    utilisateur !== null
      ? el('div', { className: 'pl-group ch-profil' }, [
        el('div', { className: 'pl-vrow settings-compte-row' }, [
          rondInitiales(utilisateur.nom),
          el('span', { className: 'pl-vrow__copy' }, [
            el('span', { className: 'pl-vrow__title', text: String(utilisateur.nom ?? '') }),
            el('span', { className: 'pl-vrow__sub', text: `${ROLES[utilisateur.role] ?? utilisateur.role} · ${utilisateur.email ?? ''}` }),
          ]),
        ]),
      ])
      : null,
    sectionTitle('Application de navigation'),
    ...navSegment(),
    sectionTitle('Tournée'),
    el('div', { className: 'pl-group' }, [
      settings.home
        ? v11Row({
          glyph: 'house', tone: 'black', title: 'Domicile',
          detail: settings.home.label || [homeStreet, homeCity].filter(Boolean).join(', '), onActivate: openHome,
        })
        : v11Row({
          glyph: 'house', tone: 'black', title: 'Ajouter mon domicile',
          detail: 'Fin de tournée, jamais compté', onActivate: openHome,
        }),
      // Dépôt : réglé par le responsable (compte) ; modifiable sans compte (V1.1).
      v11Row({
        glyph: 'building', tone: 'black', title: 'Dépôt',
        detail: utilisateur === null
          ? (settings.depot ? settings.depot.label : 'Régler le dépôt')
          : ((reglagesEntreprise?.depotLabel ? reglagesEntreprise.depotLabel : (settings.depot ? settings.depot.label : 'Réglé par votre responsable'))),
        chevron: !estChauffeur,
        onActivate: estChauffeur ? null : openDepot,
      }),
      v11Row({
        glyph: 'arrowToBar', tone: 'red', title: 'Retour au dépôt', chevron: false,
        right: switchControl(settings.returnToDepot !== false, (on) => {
          const next = saveSettings(environment(), { returnToDepot: on });
          setState({ settings: next, tour: null });
        }, 'Retour au dépôt'),
      }),
      ...groupeDuree,
      settingRow({ glyph: 'clock2', tone: 'black', label: 'Heure de départ habituelle', value: settings.departTime, onActivate: editDepartTime }),
      ...(utilisateur !== null
        ? [v11Row({
          glyph: 'pinOutline', tone: 'blue', title: 'Position partagée',
          detail: 'Seulement pendant une tournée démarrée', chevron: false, last: true,
        })]
        : []),
    ]),
    el('p', { className: 'pl-vrow-note', text: estChauffeur ? 'Dépôt et durées réglés par votre responsable.' : 'Durées affinées ensuite lieu par lieu avec vos tournées.' }),
    sectionTitle('Application'),
    el('div', { className: 'pl-group' }, [
      settingRow({
        glyph: 'refresh2', tone: 'green', label: 'Actualiser l’application',
        onActivate: async (event) => {
          await playIconFeedback(event.currentTarget, 'icon-button--refreshing', 600);
          openRefreshSheet();
        },
      }),
      settingRow({ glyph: 'info2', tone: 'gray', label: 'À propos', value: `Version ${VERSION}`, onActivate: openAbout }),
      ...(utilisateur !== null
        ? [
          v11Row({ glyph: 'refresh2', tone: 'dark', title: 'Synchronisation', detail: sousLigneSynchronisation(), chevron: false }),
          v11Row({ glyph: 'lock', tone: 'gray', title: 'Données et géolocalisation', onActivate: () => setState({ screen: SCREENS.RGPD }) }),
          v11Row({ glyph: 'downloadTray', tone: 'green', title: 'Exporter l’historique · CSV / Excel', onActivate: () => void exportHistory() }),
        ]
        : []),
    ]),
    sectionTitle('Données sur ce téléphone'),
    el('div', { className: 'pl-group' }, [
      placesRow,
      settingRow({ glyph: 'downloadTray', tone: 'green', label: 'Exporter la sauvegarde', onActivate: () => openExportBackup() }),
      settingRow({ glyph: 'uploadTray', tone: 'dark', label: 'Importer une sauvegarde', onActivate: () => openImportBackup() }),
      ...(['admin', 'dispatcher'].includes(utilisateur?.role)
        ? [settingRow({ glyph: 'uploadTray', tone: 'green', label: 'Importer les données de ce téléphone', onActivate: () => importerDonneesTelephone() })]
        : []),
    ]),
    utilisateur !== null
      ? el('button', { type: 'button', className: 'ch-logout', text: 'Se déconnecter', on: { click: deconnexion } })
      : null,
    el('p', { className: 'pl-credit', text: 'Développé par Prime Vision Solutions · 2026' }),
  ]);

  // Recette M4e : plus de sous-titre « Nouveautés V1.2 » (le mode sans compte
  // garde le sous-titre V1.1).
  const header = sheetHeader({
    title: 'Réglages', subtitle: getUtilisateur() === null ? V11_SUBTITLE : '',
    onClose: estBureau() ? null : () => setState({ screen: SCREENS.HOME }),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Fermer les réglages');

  const sheet = el('section', {
    className: 'sheet settings-sheet pl-sheet',
    attrs: { 'aria-label': 'Réglages' },
  }, [header, content, el('div', { className: 'pl-safe' })]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}

/** V1.2 M7 : puces de filtre (choisie = fond noir). */
function pucesGroup(options, current, onSelect, label) {
  const wrap = el('div', { className: 'pl-chips', attrs: { role: 'radiogroup', 'aria-label': label } });
  for (const option of options) {
    const chosen = option.id === current;
    const bouton = el('button', {
      type: 'button',
      className: `pl-chip${chosen ? ' is-chosen' : ''}`,
      attrs: { role: 'radio', 'aria-checked': String(chosen) },
      on: {
        click: () => {
          for (const autre of wrap.querySelectorAll('.pl-chip')) {
            autre.classList.toggle('is-chosen', autre === bouton);
            autre.setAttribute('aria-checked', String(autre === bouton));
          }
          onSelect(option.id);
        },
      },
    }, [el('span', { text: option.label })]);
    wrap.append(bouton);
  }
  return wrap;
}

/** Comptes actifs de rôle chauffeur (une puce par chauffeur). */
async function chargerChauffeursActifs() {
  try {
    const data = await apiRequest('users.list');
    return (Array.isArray(data?.users) ? data.users : [])
      .filter((user) => user.role === 'chauffeur' && user.actif)
      .map((user) => ({ id: user.id, label: user.nom }));
  } catch {
    return [];
  }
}

/** V1.2 M7 : historique du serveur filtré, colonnes V1.1.2 plus « Chauffeur ». */
async function exporterHistoriqueCompte(chauffeurId, periode) {
  try {
    const data = await apiRequest('history.list', {
      chauffeur_id: chauffeurId ?? undefined,
      periode,
    });
    const tours = (Array.isArray(data?.tours) ? data.tours : []).map((tour) => ({
      startedAt: tour.startedAt ?? tour.date,
      tourTypeName: tour.tourTypeName ?? '',
      chauffeur_nom: tour.chauffeur_nom ?? '',
      stops: tour.stops ?? [],
    }));
    if (tours.length === 0) {
      showToast('Aucune tournée dans l’historique.');
      return;
    }
    const { getPlaces } = await import('../storage.js');
    const placesById = new Map((await getPlaces()).map((place) => [String(place.id), place]));
    const table = historyExportTable(tours, placesById, { chauffeur: true });
    const saved = await exportRowsWithFormatPicker(table, 'historique', { showToast });
    if (saved) show({ icon: 'check', title: 'Historique exporté', duration: 3000 });
  } catch (error) {
    showToast(error?.message ?? 'Export indisponible.');
  }
}

/** V1.2 M7 : feuille de filtres du compte (« CHAUFFEUR » masquée pour un chauffeur). */
function openExportHistoriqueCompte() {
  const estChauffeur = getUtilisateur()?.role === 'chauffeur';
  let chauffeurChoisi = null; // « Tous »
  let periodeChoisie = 'semaine';
  openActionSheet({
    title: 'Exporter l’historique',
    build(body, close) {
      if (!estChauffeur) {
        const liste = el('div');
        body.append(sectionTitle('Chauffeur'), liste);
        void chargerChauffeursActifs().then((chauffeurs) => {
          liste.append(pucesGroup(
            [{ id: null, label: 'Tous' }, ...chauffeurs],
            null,
            (id) => { chauffeurChoisi = id; },
            'Chauffeur',
          ));
        });
      }
      body.append(sectionTitle('Période'));
      body.append(pucesGroup([
        { id: 'semaine', label: 'Cette semaine' },
        { id: 'mois', label: 'Ce mois' },
        { id: 'mois_dernier', label: 'Mois dernier' },
      ], 'semaine', (id) => { periodeChoisie = id; }, 'Période'));
      body.append(el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Exporter',
        on: {
          click: async () => {
            close();
            await exporterHistoriqueCompte(chauffeurChoisi, periodeChoisie);
          },
        },
      }));
    },
  });
}

/** Export de l'historique : une ligne par arrêt, mise en forme par le serveur. */
async function exportHistory() {
  // V1.2 M7 : en mode compte, chauffeur et période ; sans compte, export V1.1.2 inchangé.
  if (getUtilisateur() !== null) {
    openExportHistoriqueCompte();
    return;
  }
  const tours = await listTours();
  if (tours.length === 0) {
    showToast('Aucune tournée dans l’historique.');
    return;
  }
  const { getPlaces } = await import('../storage.js');
  const placesById = new Map((await getPlaces()).map((place) => [String(place.id), place]));
  const table = historyExportTable(tours, placesById);
  const saved = await exportRowsWithFormatPicker(table, 'historique', { showToast });
  if (saved) show({ icon: 'check', title: 'Historique exporté', duration: 3000 });
}

/* ------------------------------------------------------------------ Bureau V1.3 */

function svgReglage(markup) {
  const gabarit = document.createElement('template');
  gabarit.innerHTML = markup.trim();
  return gabarit.content.firstElementChild;
}

const SVG_RG_DEPOT = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" fill="#fff"/></svg>';
const SVG_RG_NOTIF = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6zM10 19a2 2 0 0 0 4 0" fill="#fff"/></svg>';
const SVG_RG_HORLOGE = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="#fff" stroke-width="2.2"/><path d="M12 7v5l3 2" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>';
const SVG_RG_CADENAS = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2.5" fill="#fff"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="#fff" stroke-width="2.2"/></svg>';
const SVG_RG_INFO = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="#fff" stroke-width="2.2"/><path d="M12 11v6M12 7.5v.5" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
const SVG_RG_EXPORT = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SVG_RG_CHEVRON = '<svg class="rg-chev" width="9" height="14" viewBox="0 0 10 16" aria-hidden="true"><path d="M2 2l6 6-6 6" stroke="#8E8E93" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>';
const SVG_RG_ECRAN = '<svg class="rg-astuce__ic" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2" fill="none" stroke="#545458" stroke-width="2"/><path d="M8 20h8M12 16v4" stroke="#545458" stroke-width="2" stroke-linecap="round"/></svg>';

/** Extrait la ville (ou arrondissement pour Lyon/Paris/Marseille) pour le résumé Réglages. */
function resumeVilleDepot(label) {
  const txt = String(label ?? '').trim();
  if (txt === '') return 'À définir';
  const cpVille = /(\d{5})\s+([^,]+)/.exec(txt);
  if (cpVille) {
    const cp = cpVille[1];
    const ville = cpVille[2].trim();
    if (/^(6900[1-9]|750(0[1-9]|1\d|20)|130(0[1-9]|1[0-6]))$/.test(cp)) {
      const arr = Number(cp.slice(3));
      const suffixe = arr === 1 ? '1er' : `${arr}e`;
      return `${ville} ${suffixe}`;
    }
    return ville;
  }
  const morceaux = txt.split(',').map((m) => m.trim()).filter(Boolean);
  return morceaux.length > 1 ? morceaux[morceaux.length - 1] : txt;
}

function resumeNotifications(settings) {
  const echecs = settings.notifEchecs !== false;
  const retards = settings.notifRetards !== false;
  if (echecs && retards) return 'Échecs, retards';
  if (echecs) return 'Échecs';
  if (retards) return 'Retards';
  return 'Désactivées';
}

function openDepotBureau({ depotLabel, settings, openDepot }) {
  openActionSheet({
    title: 'Dépôt',
    description: depotLabel || 'Aucun dépôt enregistré.',
    build(body, close) {
      const retourLigne = el('div', { className: 'pl-vrow pl-vrow--last' }, [
        el('span', { className: 'pl-vrow__copy' }, [
          el('span', { className: 'pl-vrow__title', text: 'Retour au dépôt' }),
          el('span', { className: 'pl-vrow__sub', text: 'Fin de tournée au dépôt par défaut' }),
        ]),
        switchControl(settings.returnToDepot !== false, (on) => {
          const next = saveSettings(environment(), { returnToDepot: on });
          setState({ settings: next, tour: null });
          apiRequest('settings.company.save', { retour_depot_defaut: on })
            .then(() => majEntrepriseReglages({ retourDepotDefaut: on }))
            .catch(() => undefined);
        }, 'Retour au dépôt'),
      ]);
      body.append(
        el('div', { className: 'pl-group' }, [retourLigne]),
        el('button', {
          type: 'button',
          className: 'btn btn--primary btn--block',
          text: 'Modifier l’adresse du dépôt',
          on: {
            click: () => {
              close();
              // Bureau : saisie dans un popup Liquid Glass (plus d'écran chauffeur « Ajouter »).
              window.setTimeout(() => openDepotAdresseBureau({ depotLabel }), 200);
            },
          },
        }),
      );
    },
  });
}

/** Popup « Adresse du dépôt » (bureau) : recherche, choix, enregistrement pour toute l'entreprise. */
function openDepotAdresseBureau({ depotLabel }) {
  let choix = null;
  let timer = 0;
  let requete = 0;
  openActionSheet({
    className: 'action-sheet--large',
    title: 'Adresse du dépôt',
    description: 'Point de départ et de retour des tournées de l’entreprise.',
    build(body, close) {
      const input = el('input', {
        className: 'lg-pop-input',
        attrs: {
          id: 'depot-adresse-bureau', type: 'search', maxlength: '220', autocomplete: 'off',
          placeholder: 'Numéro, rue, ville', value: depotLabel || '', 'aria-label': 'Adresse du dépôt',
        },
      });
      const liste = el('div', { className: 'lg-pop-results', attrs: { role: 'listbox', 'aria-label': 'Adresses proposées' } });
      liste.hidden = true;
      const enregistrer = el('button', {
        type: 'button',
        className: 'btn btn--primary btn--block',
        text: 'Enregistrer',
        attrs: { disabled: 'disabled' },
      });
      const annuler = el('button', { type: 'button', className: 'btn btn--secondary btn--block', text: 'Annuler', on: { click: () => close() } });

      const choisir = (item, bouton) => {
        choix = {
          label: String(item.full_label || item.label || input.value.trim()),
          lat: Number(item.lat),
          lng: Number(item.lng ?? item.lon),
        };
        input.value = choix.label;
        for (const b of liste.querySelectorAll('.lg-pop-result')) b.setAttribute('aria-selected', b === bouton ? 'true' : 'false');
        enregistrer.disabled = !(Number.isFinite(choix.lat) && Number.isFinite(choix.lng));
      };

      input.addEventListener('input', () => {
        choix = null;
        enregistrer.disabled = true;
        const q = input.value.trim();
        window.clearTimeout(timer);
        if (q.length < 4) {
          liste.hidden = true;
          clear(liste);
          return;
        }
        timer = window.setTimeout(async () => {
          const numero = ++requete;
          try {
            const res = await apiRequest('search_addresses', { query: q });
            if (numero !== requete) return;
            const resultats = (Array.isArray(res?.results) ? res.results : [])
              .filter((r) => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng ?? r.lon)))
              .slice(0, 5);
            clear(liste);
            for (const item of resultats) {
              const bouton = el('button', {
                type: 'button',
                className: 'lg-pop-result',
                attrs: { role: 'option', 'aria-selected': 'false' },
              }, [el('span', { className: 'ell', text: item.full_label || item.label || q })]);
              bouton.addEventListener('click', () => choisir(item, bouton));
              liste.append(bouton);
            }
            if (resultats.length === 0) liste.append(el('p', { className: 'lg-pop-empty', text: 'Aucune adresse trouvée.' }));
            liste.hidden = false;
          } catch {
            liste.hidden = true;
          }
        }, 260);
      });

      enregistrer.addEventListener('click', async () => {
        if (!choix) return;
        enregistrer.disabled = true;
        try {
          await apiRequest('settings.company.save', { depot_label: choix.label, depot_lat: choix.lat, depot_lng: choix.lng });
          majEntrepriseReglages({ depotLabel: choix.label, depotLat: choix.lat, depotLng: choix.lng });
          setState({ fitToken: getState().fitToken + 1 });
          close();
          showToast('Adresse du dépôt enregistrée');
        } catch (err) {
          enregistrer.disabled = false;
          showToast(err?.message ?? 'Enregistrement impossible.');
        }
      });

      body.append(input, liste, el('div', { className: 'lg-pop-actions' }, [annuler, enregistrer]));
      window.setTimeout(() => {
        input.focus();
        input.select();
      }, 50);
    },
  });
}

/** Popup « Changer le mot de passe » (bureau) : actuel, nouveau (10 caractères min.), confirmation. */
function openMotDePasseBureau() {
  let enCours = false;
  openActionSheet({
    className: 'action-sheet--large',
    title: 'Changer le mot de passe',
    description: 'Au moins 10 caractères.',
    build(body, close) {
      const champ = (id, label, autocomplete) => {
        const input = el('input', {
          className: 'lg-pop-input',
          attrs: { id, type: 'password', autocomplete, maxlength: '200' },
        });
        return { input, bloc: el('div', { className: 'lg-pop-field' }, [el('label', { className: 'lg-pop-label', attrs: { for: id }, text: label }), input]) };
      };
      const actuel = champ('mdp-actuel-bureau', 'Mot de passe actuel', 'current-password');
      const nouveau = champ('mdp-nouveau-bureau', 'Nouveau mot de passe', 'new-password');
      const confirmation = champ('mdp-confirmation-bureau', 'Confirmer le nouveau mot de passe', 'new-password');
      const erreur = el('p', { className: 'lg-pop-error', attrs: { role: 'alert' } });
      erreur.hidden = true;
      const montrer = (texte) => {
        erreur.textContent = texte;
        erreur.hidden = false;
      };

      const enregistrer = el('button', { type: 'button', className: 'btn btn--primary btn--block', text: 'Enregistrer', attrs: { disabled: 'disabled' } });
      const annuler = el('button', { type: 'button', className: 'btn btn--secondary btn--block', text: 'Annuler', on: { click: () => close() } });
      const maj = () => {
        enregistrer.disabled = enCours || actuel.input.value === '' || nouveau.input.value === '' || confirmation.input.value === '';
      };
      for (const c of [actuel, nouveau, confirmation]) {
        c.input.addEventListener('input', () => {
          erreur.hidden = true;
          maj();
        });
        c.input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && !enregistrer.disabled) enregistrer.click();
        });
      }

      enregistrer.addEventListener('click', async () => {
        if (enCours) return;
        if (nouveau.input.value.length < 10) {
          montrer('Le nouveau mot de passe doit faire au moins 10 caractères.');
          nouveau.input.focus();
          return;
        }
        if (nouveau.input.value !== confirmation.input.value) {
          montrer('Les deux mots de passe sont différents.');
          confirmation.input.focus();
          return;
        }
        enCours = true;
        maj();
        try {
          await apiRequest('auth.password', { current: actuel.input.value, password: nouveau.input.value });
          close();
          showToast('Mot de passe modifié');
        } catch (error) {
          if (error?.code === 'PASSWORD_REFUSED' || error?.status === 403) {
            montrer('Mot de passe actuel incorrect.');
            actuel.input.focus();
            actuel.input.select();
          } else {
            montrer(typeof error?.message === 'string' && error.message !== '' ? error.message : 'Pas de réseau. Réessayez.');
          }
        } finally {
          enCours = false;
          maj();
        }
      });

      body.append(actuel.bloc, nouveau.bloc, confirmation.bloc, erreur, el('div', { className: 'lg-pop-actions' }, [annuler, enregistrer]));
      window.setTimeout(() => actuel.input.focus(), 50);
    },
  });
}

function openNotificationsBureau() {
  const courant = loadSettings(environment());
  openActionSheet({
    title: 'Notifications',
    description: 'Alertes affichées sur cet appareil dans En direct.',
    build(body, close) {
      const grp = el('div', { className: 'pl-group' }, [
        el('div', { className: 'pl-vrow' }, [
          el('span', { className: 'pl-vrow__copy' }, [
            el('span', { className: 'pl-vrow__title', text: 'Échecs de livraison' }),
          ]),
          switchControl(courant.notifEchecs !== false, (on) => {
            const next = saveSettings(environment(), { notifEchecs: on });
            setState({ settings: next });
          }, 'Notifications d’échecs'),
        ]),
        el('div', { className: 'pl-vrow pl-vrow--last' }, [
          el('span', { className: 'pl-vrow__copy' }, [
            el('span', { className: 'pl-vrow__title', text: 'Retards signalés' }),
          ]),
          switchControl(courant.notifRetards !== false, (on) => {
            const next = saveSettings(environment(), { notifRetards: on });
            setState({ settings: next });
          }, 'Notifications de retards'),
        ]),
      ]);
      body.append(
        grp,
        el('button', { type: 'button', className: 'btn btn--primary btn--block', text: 'Terminé', on: { click: () => close() } }),
      );
    },
  });
}

function editDepartTimeBureau(departActuel) {
  openActionSheet({
    title: 'Heure de départ habituelle',
    description: 'Heure proposée par défaut pour les tournées de l’entreprise.',
    build(body, close) {
      const input = el('input', {
        attrs: { type: 'time', id: 'setting-depart-bureau', value: departActuel },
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
            apiRequest('settings.company.save', { heure_depart_habituelle: input.value })
              .then(() => majEntrepriseReglages({ heureDepartHabituelle: input.value }))
              .catch(() => undefined);
            close();
          },
        },
      });
      body.append(el('label', { className: 'field-label', attrs: { for: 'setting-depart-bureau' }, text: 'Départ' }), input, save);
    },
  });
}

function ligneReglageBureau({ svg, ton, titre, valeur = '', onClick }) {
  return el('button', { type: 'button', className: 'row', on: { click: onClick } }, [
    el('span', { className: `sq rg-sq--${ton}`, attrs: { 'aria-hidden': 'true' } }, [svgReglage(svg)]),
    document.createTextNode(titre),
    valeur !== ''
      ? el('span', { className: 'sub rg-val', text: valeur })
      : el('span', { className: 'rg-val' }),
    svgReglage(SVG_RG_CHEVRON),
  ]);
}

function renderSettingsBureau(root) {
  clear(root);
  const settings = getState().settings ?? loadSettings(environment());
  if (!getState().settings) updateQuietly({ settings });

  const utilisateur = getUtilisateur();
  const entreprise = getEntreprise();
  const reglagesEntreprise = entreprise?.reglages ?? null;
  const depotLabel = reglagesEntreprise?.depotLabel || settings.depot?.label || '';
  const departBrut = typeof reglagesEntreprise?.heureDepartHabituelle === 'string' && reglagesEntreprise.heureDepartHabituelle !== ''
    ? reglagesEntreprise.heureDepartHabituelle
    : settings.departTime;
  const departActuel = String(departBrut ?? '05:00').slice(0, 5);

  const openDepot = () => setState({
    screen: SCREENS.ADD, addMode: 'depot', addTab: 'single', returnScreen: SCREENS.SETTINGS,
    singleQuery: '', singleResults: [], singleStatus: 'idle', selectedResult: null, scan: null, error: null,
  });

  const tb = el('div', { className: 'tb', text: 'Réglages' });
  const corps = el('div', { className: 'win-body' }, [
    el('div', { className: 'gc rg-profil' }, [
      el('span', { className: 'rg-profil__av', text: initialesNom(utilisateur?.nom), attrs: { 'aria-hidden': 'true' } }),
      el('div', { className: 'rg-profil__info' }, [
        el('div', { className: 'rg-profil__nom', text: String(utilisateur?.nom ?? '') }),
        el('div', { className: 'sub ell', text: `${ROLES[utilisateur?.role] ?? utilisateur?.role ?? ''} · ${utilisateur?.email ?? ''}` }),
      ]),
    ]),
    el('div', { className: 'gc' }, [
      ligneReglageBureau({
        svg: SVG_RG_DEPOT,
        ton: 'depot',
        titre: 'Dépôt',
        valeur: resumeVilleDepot(depotLabel),
        onClick: () => openDepotBureau({ depotLabel, settings, openDepot }),
      }),
      ligneReglageBureau({
        svg: SVG_RG_NOTIF,
        ton: 'notif',
        titre: 'Notifications',
        valeur: resumeNotifications(settings),
        onClick: () => openNotificationsBureau(),
      }),
      ligneReglageBureau({
        svg: SVG_RG_HORLOGE,
        ton: 'depart',
        titre: 'Heure de départ habituelle',
        valeur: departActuel,
        onClick: () => editDepartTimeBureau(departActuel),
      }),
    ]),
    el('div', { className: 'gc' }, [
      ligneReglageBureau({
        svg: SVG_RG_CADENAS,
        ton: 'gris',
        titre: 'Mot de passe',
        // Bureau : popup Liquid Glass (plus d'écran « Choisir son mot de passe » de l'ancien design).
        onClick: () => openMotDePasseBureau(),
      }),
      ligneReglageBureau({
        svg: SVG_RG_INFO,
        ton: 'gris',
        titre: 'À propos',
        valeur: `Version ${VERSION}`,
        onClick: () => openAbout(),
      }),
      ligneReglageBureau({
        svg: SVG_RG_EXPORT,
        ton: 'export',
        titre: 'Exporter l’historique',
        valeur: 'CSV / Excel',
        onClick: () => void exportHistory(),
      }),
    ]),
    el('div', { className: 'gc rg-astuce' }, [
      svgReglage(SVG_RG_ECRAN),
      el('p', {
        className: 'sub rg-astuce__texte',
        text: 'Faites glisser le Dock vers la gauche pour voir Statistiques, Points, Importer et Ma tournée.',
      }),
    ]),
    el('div', { className: 'gc' }, [
      el('button', {
        type: 'button',
        className: 'row rg-logout',
        text: 'Se déconnecter',
        on: { click: () => deconnexion() },
      }),
    ]),
    el('p', { className: 'sub rg-credit', text: 'Développé par Prime Vision Solutions · 2026' }),
  ]);

  root.append(tb, corps);
}
