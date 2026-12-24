// Échec de livraison — écran dédié (DESIGN §5.4, arbitrage A8).
// La carte est assombrie ; l'arrêt en cours est mis en avant. Le motif est un
// radiogroup, la note est facultative, l'annulation reste possible.

import { clear, el, icon } from '../ui/dom.js';
import { initSheet, sheetHandle } from '../ui/sheet.js';
import { SCREENS, getState, setState } from '../state.js';
import { formatDuration } from '../ui/format.js';
import { clockLabel } from '../core/prediction.js';
import { applyStopAction, nextStop } from '../live-tour.js';
import { attendRetourDepot, finishLiveTour } from '../live-actions.js';
import { arretPourSync, enregistrerEvenement, retirerEvenement } from '../sync-queue.js';
import { showToast } from '../ui/toast.js';
import { primaryButton, sectionTitle, sheetHeader } from '../ui/clarte.js';
import { nomArret } from '../v11.js';
import { accord, activiteCourante, estUniteFaite, motUnite, motifsEchec } from '../activite-config.js';
import { capturerPhoto, supprimerPhotoLocale } from '../livraison/photo.js';
import { genererUuid } from '../livraison/blocs/commun.js';
import { chargerUnites, colisConcerne, unitesDeLArret } from '../livraison/unites.js';
import { formaterHeure } from '../livraison/ui.js';

/** Radiogroup « MOTIF » : choix en gras + coche noire à droite (maquette D7). */
function reasonsGroup(initial, onChange, type) {
  const group = el('div', { className: 'pl-group pl-radio', attrs: { role: 'radiogroup', 'aria-label': 'Motif de l’échec' } });
  const paint = (value) => {
    group.querySelectorAll('.pl-radio__item').forEach((item) => {
      const chosen = item.dataset.value === value;
      item.setAttribute('aria-checked', String(chosen));
      item.classList.toggle('is-chosen', chosen);
    });
  };
  motifsEchec(type).forEach((reason) => {
    group.append(el('button', {
      type: 'button',
      className: 'pl-radio__item',
      dataset: { value: reason.id },
      attrs: { role: 'radio', 'aria-checked': String(initial === reason.id) },
      on: { click: () => { paint(reason.id); onChange(reason.id); } },
    }, [
      el('span', { className: 'pl-radio__row' }, [
        el('span', { text: reason.label }),
        el('span', { className: 'pl-radio__check' }, [icon('check2', 18, { stroke: 2.6 })]),
      ]),
    ]));
  });
  paint(initial);
  return group;
}

/** Construit l'écran Échec de livraison (maquette D7). */
export function renderFailure(root, state) {
  clear(root);
  const draft = state.failureDraft;
  const stop = draft?.stop ?? null;
  const liveTour = state.liveTour;
  if (!draft || !stop || !liveTour) {
    root.append(el('div', { className: 'sheet pl-sheet' }, [
      el('p', { className: 'home-sheet__intro', text: 'Aucun échec en cours.' }),
    ]));
    return;
  }

  const { nom } = nomArret(stop);
  // Activité dont l'échec a sa propre présentation (encadré, photo).
  const echec = activiteCourante().echec ?? null;
  const header = sheetHeader({
    title: echec?.titre ?? 'Échec de livraison',
    subtitle: `Arrêt ${stop.order ?? ''} · ${nom}`,
    onClose: () => cancelFailure(),
  });
  header.querySelector('.pl-close')?.setAttribute('aria-label', 'Annuler l’échec');

  const note = el('textarea', {
    className: 'pl-textarea',
    attrs: { id: 'failure-note', maxlength: '200', rows: '2', placeholder: 'Ex. : interphone en panne, avis laissé' },
  });
  note.value = draft.note ?? '';

  let reason = draft.reason ?? (motifsEchec().some((m) => m.id === 'absent') ? 'absent' : null);
  const validate = primaryButton(echec ? 'Déclarer l’échec' : 'Enregistrer l’échec', {
    iconName: 'xCircle',
    danger: true,
    onClick: () => { if (reason) confirmFailure(reason, note.value.trim().slice(0, 200)); },
  });
  validate.disabled = !reason;
  const group = reasonsGroup(reason, (value) => { reason = value; draft.reason = value; validate.disabled = !reason; }, stop.type);
  note.addEventListener('input', () => { draft.note = note.value; });

  const content = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush' }, [
    echec && !echec.sans_camion ? encadre(echec, liveTour, stop) : null,
    sectionTitle('Motif'),
    group,
    el('label', { className: 'pl-section pl-section__title pl-label', attrs: { for: 'failure-note' }, text: 'Note (facultatif)' }),
    note,
    echec ? boutonPhoto(echec, draft, stop) : null,
  ]);

  const sheet = el('section', {
    className: 'sheet failure-sheet pl-sheet',
    attrs: { 'aria-label': 'Échec de livraison' },
  }, [
    header,
    content,
    el('div', { className: 'sheet-footer pl-footer' }, [
      echec ? el('button', { type: 'button', className: 'pl-btn pl-btn--secondary ph-retour', text: 'Retour', on: { click: () => cancelFailure() } }) : null,
      validate,
      el('p', { className: 'pl-footer__note', text: 'Vous pourrez annuler pendant 5 secondes' }),
    ]),
  ]);

  initSheet(sheet, { header, scroller: content });
  root.append(sheet);
}

/** Encadré rouge : rien n'est déposé, les unités de l'arrêt reviennent au dépôt. */
function encadre(echec, tour, stop) {
  const detail = el('div', { className: 'ph-encadre__detail' });
  void chargerUnites(tour).then(() => {
    const n = unitesDeLArret(tour, stop).filter((u) => colisConcerne(u, stop.id) && u.statut !== 'manquant' && !estUniteFaite(u)).length;
    if (!n) return;
    detail.textContent = n > 1
      ? `Les ${n} ${motUnite(n)} restent dans le camion et reviennent au dépôt.`
      : `${accord('Le', 'La')} ${motUnite(1)} reste dans le camion et revient au dépôt.`;
  });
  return el('div', { className: 'ph-encadre' }, [el('b', { text: echec.encadre }), detail]);
}

/** Photo facultative jointe à la livraison en échec. */
function boutonPhoto(echec, draft, stop) {
  const texte = () => (draft.photo ? `${echec.photo} · prise à ${formaterHeure(draft.photo.pris_le)}` : `${echec.photo} · facultatif`);
  const bouton = el('button', {
    type: 'button', className: 'ph-photo-echec', text: texte(),
    on: {
      click: async () => {
        const { lireLivraisonLocale } = await import('../livraison/feuille-livraison.js');
        draft.livraisonId ??= (await lireLivraisonLocale(stop.id))?.id ?? genererUuid();
        const prise = await capturerPhoto({
          remplacerMediaId: draft.photo?.id ?? null, parentType: 'livraison', parentId: draft.livraisonId, etape: 'A', action: 'photo_echec',
        });
        if (!prise) return;
        draft.photo = { id: prise.id, pris_le: prise.pris_le, lat: prise.lat, lng: prise.lng };
        bouton.textContent = texte();
      },
    },
  });
  return bouton;
}

/** Annule l'échec : l'arrêt redevient « En route ». */
export function cancelFailure() {
  const photo = getState().failureDraft?.photo;
  if (photo) void supprimerPhotoLocale(photo.id);
  setState({ screen: SCREENS.LIVE, failureDraft: null, fitToken: getState().fitToken + 1 });
}

/** Enregistre l'échec et revient à la tournée avec la capsule d'annulation. */
export async function confirmFailure(reasonId, note) {
  const current = getState();
  const draft = current.failureDraft;
  const stop = draft?.stop;
  const liveTour = current.liveTour;
  if (!stop || !liveTour) return;

  const reason = motifsEchec(stop.type).find((item) => item.id === reasonId);
  const snapshot = liveTour;
  const updated = applyStopAction(liveTour, stop.id, 'failed', {
    reason: reason?.label ?? reasonId,
    reasonId,
    note,
  });
  if (updated === snapshot) return;
  await enregistrerEvenement({
    type: 'echec',
    tourId: liveTour.id,
    stopId: stop.id,
    data: { ...arretPourSync(liveTour, stop.id), motif: reason?.label ?? reasonId, note },
  });
  const marquage = import('../livraison/feuille-livraison.js').then((m) =>
    m.marquerLivraisonEchec(stop, reason?.label ?? reasonId, note, { livraisonId: draft.livraisonId, photo: draft.photo ?? null }));

  setState({
    liveTour: updated,
    failureDraft: null,
    screen: SCREENS.LIVE,
    highlightedStopId: null,
    fitToken: current.fitToken + 1,
  });
  // Clôture automatique (V1.3.x) : dernier point non annulé traité → la tournée
  // passe « Terminée » (pas de « Fin de tournée » à cliquer, sans rechargement).
  // Pas de capsule « Annuler » : aucun retour en arrière depuis terminee.
  if (nextStop(updated) === null && !attendRetourDepot(updated)) {
    await finishLiveTour();
    return;
  }
  showToast(`Échec enregistré · ${reason?.label ?? ''}`.trim(), {
    actionLabel: 'Annuler',
    duration: 5000,
    onAction: () => annulerEchec(snapshot, stop, marquage),
  });
}

/** Annule un échec : retire l'événement s'il n'est pas encore parti, sinon envoie une annulation. */
async function annulerEchec(snapshot, stop, marquage) {
  const stopId = stop.id;
  const retires = await retirerEvenement({ type: 'echec', tourId: snapshot.id, stopId });
  if (retires === 0) {
    await enregistrerEvenement({ type: 'annulation', tourId: snapshot.id, stopId, data: { de: 'echec' } });
  }
  setState({ liveTour: snapshot, fitToken: getState().fitToken + 1 });
  await marquage.catch(() => {});
  const { retablirColisEchec } = await import('../livraison/feuille-livraison.js');
  await retablirColisEchec(stop);
}

/** Heure de fin prévue affichée si besoin ; conservée pour la cohérence avec le récapitulatif. */
export function failureClock(value) {
  return clockLabel(value);
}
