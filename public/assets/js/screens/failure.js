// Échec de livraison — écran dédié (DESIGN §5.4, arbitrage A8).
// La carte est assombrie ; l'arrêt en cours est mis en avant. Le motif est un
// radiogroup, la note est facultative, l'annulation reste possible.

import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { SCREENS, getState, setState } from '../state.js';
import { formatDuration } from '../ui/format.js';
import { clockLabel } from '../core/prediction.js';
import { applyStopAction } from '../live-tour.js';
import { showToast } from '../ui/toast.js';

export const FAILURE_REASONS = [
  { id: 'absent', label: 'Absent' },
  { id: 'address', label: 'Adresse introuvable' },
  { id: 'access', label: 'Accès impossible' },
  { id: 'refused', label: 'Refusé' },
  { id: 'other', label: 'Autre' },
];

/** Construit le radiogroup « MOTIF » : texte en gras + coche noire à droite. */
function reasonsGroup(draft, onChange) {
  const group = el('div', {
    className: 'failure-reasons',
    attrs: { role: 'radiogroup', 'aria-label': 'Motif de l’échec' },
  });
  FAILURE_REASONS.forEach((reason, index) => {
    const checked = draft.reason === reason.id;
    const input = el('input', {
      attrs: {
        type: 'radio',
        name: 'failure-reason',
        id: `failure-reason-${index}`,
        value: reason.id,
        checked: checked ? 'checked' : null,
      },
      on: {
        change: () => {
          onChange(reason.id);
        },
      },
    });
    group.append(el('label', { className: 'failure-reason', attrs: { for: input.id } }, [
      input,
      el('span', { className: 'failure-reason__label', text: reason.label }),
      checked ? el('span', { className: 'failure-reason__check' }, [icon('check', 18)]) : null,
    ]));
  });
  return group;
}

/** Construit l'écran Échec de livraison. */
export function renderFailure(root, state) {
  clear(root);
  const draft = state.failureDraft;
  const stop = draft?.stop ?? null;
  const liveTour = state.liveTour;
  if (!draft || !stop || !liveTour) {
    root.append(el('div', { className: 'sheet' }, [
      el('p', { className: 'home-sheet__intro', text: 'Aucun échec en cours.' }),
    ]));
    return;
  }

  const index = stop.order ?? 0;
  const elapsedS = stop.arrivedAt
    ? Math.max(0, Math.round((Date.now() - Date.parse(stop.arrivedAt)) / 1000))
    : Math.max(0, Math.round((Date.now() - Date.parse(liveTour.startedAt ?? liveTour.createdAt)) / 1000));

  const header = el('div', { className: 'sheet-drag-header' }, [
    sheetHandle(),
    el('div', { className: 'failure-sheet__head' }, [
      el('h2', { text: 'Échec de livraison' }),
      el('span', { className: 'failure-sheet__stop', text: `Arrêt ${index} · ${stop.label}` }),
    ]),
    el('button', {
      type: 'button',
      className: 'icon-button sheet-close',
      attrs: { 'aria-label': 'Annuler l’échec', title: 'Annuler' },
      on: { click: () => cancelFailure() },
    }, [icon('close', 20)]),
  ]);

  const note = el('textarea', {
    className: 'textarea',
    attrs: {
      id: 'failure-note',
      maxlength: '200',
      rows: '2',
      placeholder: 'Précision facultative (200 caractères maximum)',
      'aria-label': 'Précision facultative',
    },
  });
  note.value = draft.note ?? '';

  let reason = draft.reason;
  const onChange = (value) => {
    reason = value;
    group.querySelectorAll('.failure-reason').forEach((row, rowIndex) => {
      const isChosen = FAILURE_REASONS[rowIndex].id === value;
      row.classList.toggle('is-chosen', isChosen);
      const check = row.querySelector('.failure-reason__check');
      if (isChosen && !check) {
        row.append(el('span', { className: 'failure-reason__check' }, [icon('check', 18)]));
      } else if (!isChosen && check) {
        row.removeChild(check);
      }
      row.querySelector('input')?.setAttribute('aria-checked', String(isChosen));
    });
    validate.disabled = !reason;
  };
  const group = reasonsGroup({ reason }, onChange);

  const validate = el('button', {
    type: 'button',
    className: 'btn btn--danger btn--block',
    text: 'Enregistrer l’échec',
    on: {
      click: () => {
        if (!reason) return;
        confirmFailure(reason, note.value.trim().slice(0, 200));
      },
    },
  });
  validate.disabled = !reason;

  const content = el('div', { className: 'sheet-scroll' }, [
    el('p', { className: 'eyebrow' }, [
      document.createTextNode(`Chrono ${formatDuration(elapsedS)} · dès l’arrivée`),
    ]),
    el('p', { className: 'field-label', text: 'Motif' }),
    group,
    el('label', { className: 'field-label', attrs: { for: 'failure-note' }, text: 'Précision (facultative)' }),
    note,
    validate,
    el('p', { className: 'field-hint', text: 'Vous pourrez annuler pendant 5 secondes après l’enregistrement.' }),
  ]);

  const sheet = el('section', {
    className: 'sheet failure-sheet',
    attrs: { 'aria-label': 'Échec de livraison' },
  }, [header, content]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}

/** Annule l'échec : l'arrêt redevient « En route ». */
export function cancelFailure() {
  setState({ screen: SCREENS.LIVE, failureDraft: null, fitToken: getState().fitToken + 1 });
}

/** Enregistre l'échec et revient à la tournée avec la capsule d'annulation. */
export function confirmFailure(reasonId, note) {
  const current = getState();
  const draft = current.failureDraft;
  const stop = draft?.stop;
  const liveTour = current.liveTour;
  if (!stop || !liveTour) return;

  const reason = FAILURE_REASONS.find((item) => item.id === reasonId);
  const snapshot = liveTour;
  const updated = applyStopAction(liveTour, stop.id, 'failed', {
    reason: reason?.label ?? reasonId,
    reasonId,
    note,
  });
  if (updated === snapshot) return;

  setState({
    liveTour: updated,
    failureDraft: null,
    screen: SCREENS.LIVE,
    highlightedStopId: null,
    fitToken: current.fitToken + 1,
  });
  showToast('Échec enregistré', {
    actionLabel: 'Annuler',
    duration: 5000,
    onAction: () => setState({ liveTour: snapshot, fitToken: getState().fitToken + 1 }),
  });
}

/** Heure de fin prévue affichée si besoin ; conservée pour la cohérence avec le récapitulatif. */
export function failureClock(value) {
  return clockLabel(value);
}
