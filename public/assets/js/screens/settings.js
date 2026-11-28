// Écran Réglages (DESIGN §5.9). Seules « Actualiser » et « À propos » sont actives
// dans cette phase ; les autres lignes sont en place et explicitement désactivées.
import { clear, el, icon } from '../ui/dom.js';
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { openActionSheet } from '../ui/action-sheet.js';
import { playIconFeedback } from '../ui/motion.js';
import { openRefreshSheet } from '../refresh.js';
import { SCREENS, setState } from '../state.js';

const VERSION = '0.11';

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

/** Construit l'écran Réglages à partir de l'état courant. */
export function renderSettings(root) {
  clear(root);
  const content = el('div', { className: 'sheet-scroll settings-scroll' }, [
    group('APPLICATION DE NAVIGATION', [
      row({ label: 'Application de navigation', detail: 'Waze · Plans · Google Maps', glyph: 'route' }),
    ]),
    group('DOMICILE', [
      row({ label: 'Ajouter mon domicile', detail: 'Adresse de retour en fin de tournée', glyph: 'home', tone: 'black' }),
    ]),
    group('TOURNÉE', [
      row({ label: 'Heure de départ habituelle', detail: '05:00', glyph: 'clock' }),
      row({ label: "Durée moyenne d'un arrêt", detail: '20 min', glyph: 'person', tone: 'grey' }),
      el('p', {
        className: 'settings-group__note',
        text: 'Utilisées pour prédire l’heure de fin. Ajustées automatiquement avec vos tournées.',
      }),
    ]),
    group('DONNÉES SUR CE TÉLÉPHONE', [
      row({ label: 'Lieux connus', detail: 'Carnet local', glyph: 'search', tone: 'green' }),
      row({ label: 'Exporter la sauvegarde', glyph: 'download', tone: 'green' }),
      row({ label: 'Importer une sauvegarde', glyph: 'doc', tone: 'grey' }),
    ]),
    group('APPLICATION', [
      row({
        label: "Actualiser l'application",
        detail: 'Recharger ou effacer les données',
        glyph: 'refresh',
        active: true,
        onActivate: async (event) => {
          await playIconFeedback(event.currentTarget, 'icon-button--refreshing', 600);
          openRefreshSheet();
        },
      }),
      row({
        label: 'À propos',
        detail: `Version ${VERSION}`,
        glyph: 'info',
        tone: 'red',
        active: true,
        onActivate: openAbout,
      }),
    ]),
    el('p', {
      className: 'settings-credit',
      text: 'Développé par Prime Vision Solutions · 2026',
    }),
  ]);

  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'sheet-title' }, [
      el('h2', { text: 'Réglages' }),
      el('button', {
        type: 'button',
        className: 'icon-button',
        attrs: { 'aria-label': 'Fermer les réglages' },
        on: { click: () => setState({ screen: SCREENS.HOME }) },
      }, [icon('close', 20)]),
    ]),
  ]);

  const sheet = el('section', {
    className: 'sheet settings-sheet',
    attrs: { 'aria-label': 'Réglages' },
  }, [header, content]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}
