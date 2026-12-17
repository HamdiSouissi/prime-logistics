// Briques visuelles « D · Clarté iOS » partagées par tous les écrans.
// Chaque fonction reproduit un élément des maquettes (DESIGN-D-Clarte-iOS.md).
import { el, icon } from './dom.js';
import { setSheetPosition, sheetHandle } from './sheet.js';

/** « 8 place Bellecour, 69002 Lyon » → ["8 place Bellecour", "69002 Lyon"]. */
export function splitLabel(label) {
  const text = String(label ?? '').trim();
  const comma = text.indexOf(',');
  if (comma <= 0) return [text, ''];
  return [text.slice(0, comma).trim(), text.slice(comma + 1).trim()];
}

/**
 * V1.1.2 D3 : contenu d'une ligne d'arrêt. Avec un nom : ligne 1 = nom (16 px), ligne 2 =
 * adresse (13 px gris). Sans nom (anciennes données) : rue puis ville sur la même ligne.
 */
export function stopLabelContent(label, name = '', numero = '', etiquette = false) {
  const nom = String(name ?? '').trim();
  const num = String(numero ?? '').trim();
  if (nom) {
    // V1.5 : `etiquette` = numéro en petite étiquette avant le nom (liste de la tournée en cours).
    return [
      etiquette && num ? el('span', { className: `pl-order__tag${num === 'B' ? ' pl-order__tag--b' : ''}`, text: num }) : null,
      document.createTextNode(nom),
      !etiquette && num ? el('span', { className: 'pl-order__num', text: ` · N° ${num}` }) : null,
      label ? el('span', { className: 'pl-order__addr', text: label }) : null,
    ];
  }
  const [street, city] = splitLabel(label);
  return [document.createTextNode(`${street} `), city ? el('span', { className: 'pl-order__city', text: city }) : null];
}

/** Dernier segment d'un libellé : « …, 69002 Lyon » → « 69002 Lyon ». */
export function cityOf(label) {
  const parts = String(label ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

/** Date du jour au format des maquettes : « Samedi 28 nov. ». */
export function dayLabel(date = new Date()) {
  const text = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * En-tête de panneau : poignée, titre 22 px, sous-titre gris, et à droite
 * un badge, un bouton fermer (rond gris) ou le chevron réduire/agrandir.
 */
export function sheetHeader({ title, subtitle = '', reducedSubtitle = null, badge = null, onClose = null, chevron = false, eyebrow = null, info = null }) {
  const right = [];
  // V1.3.2 : information de la barre de titre (date en rouge, compteur…), à droite.
  if (info) right.push(typeof info === 'string' ? el('span', { className: 'pl-head__info', text: info }) : info);
  if (badge) right.push(badge);
  if (onClose) {
    right.push(el('button', {
      type: 'button',
      className: 'pl-close',
      attrs: { 'aria-label': 'Fermer' },
      on: { click: onClose },
    }, [icon('close', 13, { stroke: 3 })]));
  }
  if (chevron) {
    right.push(el('button', {
      type: 'button',
      className: 'pl-chevron',
      attrs: { 'aria-label': 'Réduire ou agrandir le panneau' },
      on: {
        click: (event) => {
          const sheet = event.currentTarget.closest('.sheet');
          setSheetPosition(sheet?.classList.contains('is-reduced') ? 'full' : 'reduced');
        },
      },
    }, [icon('chevronDown', 16, { stroke: 2.4 })]));
  }

  const copy = [];
  if (eyebrow) copy.push(eyebrow);
  copy.push(el('h2', { className: 'pl-title', text: title }));
  if (subtitle) copy.push(el('p', { className: `pl-subtitle${reducedSubtitle ? ' pl-subtitle--full' : ''}`, text: subtitle }));
  if (reducedSubtitle) copy.push(el('p', { className: 'pl-subtitle pl-subtitle--reduced', text: reducedSubtitle }));

  return el('div', { className: 'sheet-drag-header pl-head' }, [
    sheetHandle(),
    el('div', { className: 'pl-head__row' }, [
      el('div', { className: 'pl-head__copy' }, copy),
      right.length ? el('div', { className: 'pl-head__right' }, right) : null,
    ]),
  ]);
}

/** Bouton noir plein (50 px, rayon 14) avec icône facultative. */
export function primaryButton(text, { iconName = null, onClick = null, disabled = false, className = '', danger = false } = {}) {
  return el('button', {
    type: 'button',
    className: `pl-btn ${danger ? 'pl-btn--danger' : 'pl-btn--primary'} ${className}`.trim(),
    attrs: { disabled },
    on: onClick ? { click: onClick } : {},
  }, [iconName ? icon(iconName, 19, { stroke: 2.2 }) : null, document.createTextNode(text)]);
}

/** Bouton blanc ou gris secondaire, même gabarit. */
export function secondaryButton(text, { iconName = null, onClick = null, disabled = false, className = '', gray = false } = {}) {
  return el('button', {
    type: 'button',
    className: `pl-btn ${gray ? 'pl-btn--gray' : 'pl-btn--secondary'} ${className}`.trim(),
    attrs: { disabled },
    on: onClick ? { click: onClick } : {},
  }, [iconName ? icon(iconName, 19, { stroke: 2.2 }) : null, document.createTextNode(text)]);
}

/** Titre de section en capitales (« ORDRE OPTIMISÉ ») avec légende à droite. */
export function sectionTitle(text, aside = '') {
  return el('div', { className: 'pl-section' }, [
    el('span', { className: 'pl-section__title', text }),
    aside ? el('span', { className: 'pl-section__aside', text: aside }) : null,
  ]);
}

/** Groupe de liste blanc à coins 12 px. */
export function listGroup(rows, className = '') {
  return el('div', { className: `pl-group ${className}`.trim() }, rows);
}

/** Pastille ronde 30 px (numéro d'arrêt, coche, maison…). */
export function badgeDot(kind, content = '') {
  const node = el('span', { className: `pl-dot pl-dot--${kind}`, attrs: { 'aria-hidden': 'true' } });
  if (content instanceof Node) node.append(content);
  else if (content !== '') node.textContent = String(content);
  return node;
}

/** Carré noir 30 px avec maison blanche (dépôt, domicile). */
export function houseTile(small = false) {
  return el('span', { className: `pl-tile${small ? ' pl-tile--small' : ''}`, attrs: { 'aria-hidden': 'true' } }, [
    icon('houseFill', small ? 12 : 14, { fill: true }),
  ]);
}
