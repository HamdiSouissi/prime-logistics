// V1.1 — Détail d'une tournée type : glisser pour sauter/retirer, charger, renommer (maquette T2).
import { clear, el, icon } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { estBureau } from '../liquid-glass.js';
import { showToast } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';
import { show } from '../ui/island.js';
import { SCREENS, getState, setState } from '../state.js';
import {
  primaryButton, secondaryButton, sectionTitle, sheetHeader, splitLabel,
} from '../ui/clarte.js';
import { createStats } from '../ui/stats.js';
import { formatDistance, formatDuration } from '../ui/format.js';
import {
  couleurTournee,
  formaterDureeEstimee,
  nomCourt,
} from '../bureau-format.js';
import {
  getTourTypesAffichage,
  enseigneColor, enseigneLabel, isUnusualPhone, isValidEmail, learnedDurationMin, normalizeContact, normalizePlaceName,
  resolveTourTypePlaces, stopDurationMin,
} from '../v11.js';
import { loadSettings, putPlace } from '../storage.js';
import { apiRequest } from '../api.js';
import { getUtilisateur } from '../auth.js';
import { windowLabel } from '../ui/format.js';
import {
  loadTourType, openTourTypeDetail, optimiserOrdreTourType, removeFromTourType, renameTourType, removeTourType,
  restoreTourTypePlaceToday, skipTourTypePlaceToday, tourTypeStats, undoRemoveFromTourType,
} from '../tourtype-actions.js';
import { getEntreprise } from '../auth.js';

const environment = document.body.dataset.env === 'prod' ? 'prod' : 'dev';

/** Confirme puis retire le lieu ; le toast propose d'annuler. */
async function removeWithUndo(tourType, place) {
  const ok = await confirmDialog({
    title: `Retirer ${place.label} de ${tourType.name} ?`,
    message: 'Le lieu reste dans le carnet ; vous pourrez le rajouter.',
    confirmLabel: 'Retirer',
    danger: true,
  });
  if (!ok) return;
  const record = await removeFromTourType(tourType, place.id);
  if (record) {
    showToast(`${place.label} retiré`, {
      actionLabel: 'Annuler',
      onAction: async () => {
        await undoRemoveFromTourType(record, place.id);
      },
    });
  }
}

/** Export d'une tournée type au format du modèle (réimportable tel quel). */
function exportTourType(tourType) {
  import('../tourtype-actions.js').then(async ({ resolveTourTypePlaces }) => {
    const resolved = (await resolveTourTypePlaces(tourType)).filter(Boolean);
    const rows = [[
      'Tournée', 'Nom', 'Adresse', 'Type', 'Enseigne', 'Créneau début', 'Créneau fin',
      'Téléphone', 'E-mail', 'Informations',
    ]];
    resolved.forEach((place, index) => {
      rows.push([
        tourType.name,
        place.nom || splitLabel(place.label ?? '')[0],
        place.label ?? '',
        place.type === 'boutique' ? 'Boutique' : 'Magasin',
        place.type === 'boutique' ? '' : enseigneLabel(place.enseigne),
        place.window?.start ?? '',
        place.window?.end ?? '',
        place.telephone ?? '',
        place.email ?? '',
        place.informations ?? '',
      ]);
    });
    const { exportRowsWithFormatPicker } = await import('../import-actions.js');
    const saved = await exportRowsWithFormatPicker(rows, `tournee-type-${index0(tourType.name)}`, { showToast });
    if (saved) show({ icon: 'check', title: 'Tournée type exportée', duration: 3000 });
  });
}

/** Nom de fichier sûr. */
function index0(name) {
  return String(name ?? 'tournee').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'tournee';
}

/** Feuille du titre : renommer, supprimer. */
function openTitleSheet(tourType) {
  import('../ui/action-sheet.js').then(({ openActionSheet }) => {
    openActionSheet({
      title: tourType.name,
      build(body, close) {
        const exportButton = el('button', {
          type: 'button',
          className: 'btn btn--secondary btn--block',
          text: 'Exporter',
          on: {
            click: async () => {
              close();
              void exportTourType(tourType);
            },
          },
        });
        const rename = el('button', {
          type: 'button',
          className: 'btn btn--secondary btn--block',
          text: 'Renommer',
          on: {
            click: async () => {
              close();
              renameSheet(tourType);
            },
          },
        });
        const remove = el('button', {
          type: 'button',
          className: 'btn btn--quiet btn--danger-text btn--block',
          text: 'Supprimer la tournée type',
          on: {
            click: async () => {
              const ok = await confirmDialog({
                title: `Supprimer ${tourType.name} ?`,
                message: 'Les lieux du carnet ne sont pas touchés ; l’historique garde le nom.',
                confirmLabel: 'Supprimer',
                danger: true,
              });
              if (!ok) return;
              close();
              await removeTourType(tourType);
              show({ icon: 'check', title: 'Tournée type supprimée', duration: 3000 });
            },
          },
        });
        body.append(exportButton, rename, remove);
      },
    });
  });
}

/** Renommage en feuille. */
function renameSheet(tourType) {
  import('../ui/action-sheet.js').then(({ openActionSheet }) => {
    openActionSheet({
      title: 'Renommer la tournée',
      build(body, close) {
        const input = el('input', {
          className: 'input',
          attrs: { type: 'text', id: 'tourtype-rename', value: tourType.name, maxlength: '60' },
        });
        const save = el('button', {
          type: 'button',
          className: 'btn btn--primary btn--block',
          text: 'Enregistrer',
          on: {
            click: async () => {
              const value = input.value.trim();
              if (!value) {
                showToast('Donnez un nom à la tournée.');
                return;
              }
              close();
              await renameTourType(tourType, value);
              setState({ tourTypeDetail: { ...(getState().tourTypeDetail ?? {}), name: value } });
            },
          },
        });
        body.append(input, save);
      },
    });
  });
}

/** Deux choix d'une ligne : sauter aujourd'hui, retirer de la tournée. */
/** Champ libellé + saisie, au style de la popup « Ajouter un point ». */
function contactField(label, input, hint = null) {
  return el('div', {}, [
    el('p', { className: 'pl-ap__label', text: label }),
    input.tagName === 'TEXTAREA' ? input : el('div', { className: 'pl-ap__field' }, [input]),
    hint,
  ]);
}

/** V1.1.2 D3 : nom et contact d'un point modifiables depuis le détail d'une tournée type. */
function editPlaceContact(tourType, place) {
  import('../ui/action-sheet.js').then(({ openActionSheet }) => {
    openActionSheet({
      title: 'Modifier le point',
      build(body, close) {
        const input = (type, value, attrs) => {
          const node = el('input', { className: 'pl-ap__contact-input', attrs: { type, ...attrs } });
          node.value = value ?? '';
          return node;
        };
        const name = input('text', place.nom, { maxlength: '60', autocomplete: 'off', 'aria-label': 'Nom du point' });
        const phone = input('tel', place.telephone, { inputmode: 'tel', maxlength: '40', 'aria-label': 'Téléphone' });
        const email = input('email', place.email, { inputmode: 'email', maxlength: '120', 'aria-label': 'E-mail' });
        const notes = el('textarea', { className: 'pl-ap__notes', attrs: { rows: '3', maxlength: '500', 'aria-label': 'Informations' } });
        notes.value = place.informations ?? '';
        const nameError = el('p', { className: 'pl-ap__error', attrs: { role: 'alert', hidden: '' }, text: 'Donnez un nom au point' });
        const phoneHint = el('p', { className: 'pl-ap__hint', attrs: { hidden: '' }, text: 'Numéro inhabituel' });
        const emailHint = el('p', { className: 'pl-ap__hint', attrs: { hidden: '' }, text: 'Adresse e-mail inhabituelle' });
        phone.addEventListener('input', () => { phoneHint.hidden = !isUnusualPhone(phone.value); });
        email.addEventListener('input', () => { emailHint.hidden = isValidEmail(email.value); });
        const save = primaryButton('Enregistrer', {
          onClick: async () => {
            const nom = normalizePlaceName(name.value);
            nameError.hidden = nom !== '';
            if (!nom) {
              name.focus({ preventScroll: true });
              return;
            }
            const contact = normalizeContact({ telephone: phone.value, email: email.value, informations: notes.value });
            // R : compte connecté = le lieu est enregistré sur le serveur (places.save).
            if (getUtilisateur() !== null) {
              try {
                await apiRequest('places.save', { place: { ...place, nom, ...contact } });
              } catch (error) {
                show({ icon: 'warning', title: error?.message ?? 'Enregistrement impossible', duration: 4000 });
                return;
              }
            } else {
              await putPlace({ ...place, nom, ...contact });
            }
            close();
            show({ icon: 'check', title: 'Point modifié', detail: nom, duration: 3000 });
            await openTourTypeDetail(tourType.id);
          },
        });
        body.append(
          el('div', { className: 'pl-ap pl-tt-edit' }, [
            contactField('Nom du point', name, nameError),
            contactField('Téléphone', phone, phoneHint),
            contactField('E-mail', email, emailHint),
            contactField('Informations', notes),
          ]),
          save,
        );
      },
    });
  });
}

function chooseAction(tourType, place) {
  import('../ui/action-sheet.js').then(({ openActionSheet }) => {
    openActionSheet({
      title: place.nom || place.label,
      build(body, close) {
        const edit = el('button', {
          type: 'button',
          className: 'btn btn--secondary btn--block',
          text: 'Modifier le nom et le contact',
          on: {
            click: () => {
              close();
              editPlaceContact(tourType, place);
            },
          },
        });
        const skip = el('button', {
          type: 'button',
          className: 'btn btn--secondary btn--block',
          text: 'Pas aujourd’hui',
          on: {
            click: async () => {
              close();
              await skipTourTypePlaceToday(tourType, place.id);
            },
          },
        });
        const remove = el('button', {
          type: 'button',
          className: 'btn btn--quiet btn--danger-text btn--block',
          text: 'Retirer de la tournée',
          on: {
            click: async () => {
              await removeWithUndo(tourType, place);
              close();
            },
          },
        });
        body.append(edit, skip, remove);
      },
    });
  });
}

/** Ligne de point, avec glissement vers la gauche (geste iOS). */
function pointRow(tourType, place, index, total, settings) {
  const skipped = (tourType.skippedToday ?? []).includes(place.id);
  const number = (tourType.placeIds ?? []).indexOf(place.id) + 1;
  const [street, city] = splitLabel(place.label);
  const duration = stopDurationMin(place, settings);
  const learned = learnedDurationMin(place);
  const kindLabel = place.type === 'boutique' ? `Boutique · ${duration} min` : `Magasin · ${duration} min`;
  const label = windowLabel(place.window) || null;
  // Design LG : l'enseigne complète la ligne et le saut est nommé.
  const enseigne = estBureau() && place.enseigne ? enseigneLabel(place.enseigne) : null;

  const copy = el('span', { className: 'pl-tp__copy' }, [
    el('span', { className: 'pl-tp__name', text: place.nom || street || place.label }),
    (place.nom ? place.label : (city || place.secondary)) ? el('span', { className: 'pl-tp__address', text: place.nom ? place.label : [place.secondary, city].filter(Boolean).join(', ') }) : null,
    el('span', {
      className: 'pl-tp__meta',
      text: [enseigne, kindLabel, learned !== null ? `appris : ${learned} min` : null, skipped ? 'Sauté aujourd’hui' : null]
        .filter(Boolean).join(' · '),
    }),
  ]);

  const content = el('div', {
    className: `pl-tp${skipped ? ' is-skipped' : ''}${index === total - 1 ? ' pl-tp--last' : ''}`,
  }, [
    el('span', {
      className: `pl-tp__dot${skipped ? ' pl-tp__dot--skipped' : ''}`,
      attrs: { 'aria-hidden': 'true' },
      style: { background: skipped ? '' : place.color },
    }, [String(number)]),
    copy,
    skipped
      ? el('button', {
        type: 'button',
        className: 'pl-tp__restore',
        text: 'Rétablir',
        attrs: { 'aria-label': `Rétablir ${place.label}` },
        on: { click: () => restoreTourTypePlaceToday(tourType, place.id) },
      })
      : el('span', { className: 'pl-tp__right' }, [
        label ? el('span', { className: 'pl-label-chip', text: label }) : null,
      ]),
  ]);

  const skipButton = el('button', {
    type: 'button',
    className: 'pl-tp__action pl-tp__action--skip',
    attrs: { 'aria-label': `Ne pas livrer ${place.label} aujourd’hui` },
  });
  skipButton.append(el('span', { text: 'Pas' }), el('span', { text: 'aujourd’hui' }));
  skipButton.addEventListener('click', async () => {
    await skipTourTypePlaceToday(tourType, place.id);
    closeSwipe();
  });
  const removeButton = el('button', {
    type: 'button',
    className: 'pl-tp__action pl-tp__action--remove',
    attrs: { 'aria-label': `Retirer ${place.label} de la tournée` },
  });
  removeButton.append(el('span', { text: 'Retirer de la' }), el('span', { text: 'tournée' }));
  removeButton.addEventListener('click', async () => {
    await removeWithUndo(tourType, place);
  });

  const actions = el('div', { className: 'pl-tp__actions' }, [skipButton, removeButton]);
  const wrap = el('div', { className: `pl-tp-wrap${skipped ? ' is-skipped' : ''}` }, [actions, content]);

  let startX = 0;
  let startY = 0;
  let dx = 0;
  let tracking = false;
  let open = false;
  const setOffset = (value, animate) => {
    content.style.transition = animate ? 'transform 260ms cubic-bezier(.32,.72,0,1)' : 'none';
    content.style.transform = value ? `translateX(${value}px)` : '';
  };
  const closeSwipe = () => {
    open = false;
    setOffset(0, true);
  };
  content.addEventListener('pointerdown', (event) => {
    startX = event.clientX;
    startY = event.clientY;
    dx = 0;
    tracking = true;
  });
  content.addEventListener('pointermove', (event) => {
    if (!tracking) return;
    const moveX = event.clientX - startX;
    const moveY = event.clientY - startY;
    if (Math.abs(moveY) > Math.abs(moveX) && Math.abs(dx) < 6) {
      tracking = false;
      return;
    }
    dx = Math.max(-180, Math.min(0, moveX + (open ? -172 : 0)));
    if (Math.abs(moveX) > 6) setOffset(dx, false);
  });
  const end = () => {
    if (!tracking) return;
    tracking = false;
    open = dx < -88;
    setOffset(open ? -172 : 0, true);
    if (Math.abs(dx) > 6) content.dataset.dragged = '1';
  };
  content.addEventListener('pointerup', end);
  content.addEventListener('pointercancel', end);
  content.addEventListener('click', () => {
    if (content.dataset.dragged) {
      delete content.dataset.dragged;
      return;
    }
    if (open) {
      closeSwipe();
      return;
    }
    chooseAction(tourType, place);
  });

  // « Actions » invisible mais accessible au clavier et au lecteur d'écran.
  wrap.append(el('button', {
    type: 'button',
    className: 'visually-hidden',
    text: `Actions pour ${place.label}`,
    on: { click: () => chooseAction(tourType, place) },
  }));
  return wrap;
}

/** Construit l'écran détail « Tournée 1 » (maquette T2). */
/** V1.2 Design LG : « Départ · Durée · Distance · Fin » — chiffres réels ou « — ». */
async function chiffresTourType(tourType) {
  const stats = await tourTypeStats(tourType);
  const reglages = getEntreprise()?.reglages ?? null;
  const settings = getState().settings ?? loadSettings(environment);
  const depart = typeof reglages?.heureDepartHabituelle === 'string' && reglages.heureDepartHabituelle !== ''
    ? reglages.heureDepartHabituelle
    : (settings.departTime ?? null);
  const duree = stats.averageDurationS;
  let fin = null;
  if (depart && /^([01]\d|2[0-3]):[0-5]\d$/.test(depart) && duree) {
    const [heures, minutes] = depart.split(':').map(Number);
    const total = heures * 60 + minutes + Math.round(duree / 60);
    fin = `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }
  return createStats([
    { label: 'Départ', value: depart ?? '—' },
    { label: 'Durée', value: duree ? `~${formatDuration(duree)}` : '—' },
    // Distance : uniquement quand un calcul réel la connaît (« Optimiser l'ordre »).
    ...(() => {
      const distance = getState().tourTypeDistanceM;
      return distance && distance.id === tourType.id && Number(distance.distanceM) > 0
        ? [{ label: 'Distance', value: formatDistance(Number(distance.distanceM)) }]
        : [];
    })(),
    { label: 'Fin', value: fin ? `~${fin}` : '—' },
  ]);
}

export function renderTourTypeDetail(root, state) {
  if (estBureau()) {
    renderTourTypeDetailBureau(root, state);
    return;
  }
  clear(root);
  const tourType = state.tourTypeDetail;
  if (!tourType) {
    setState({ screen: SCREENS.TOURTYPES });
    return;
  }
  const settings = state.settings ?? loadSettings(environment);

  const subtitle = `Tournée type · ${tourType.placeIds.length} point${tourType.placeIds.length > 1 ? 's' : ''}`
    + `${(tourType.skippedToday ?? []).length > 0 ? ` · ${tourType.skippedToday.length} sauté aujourd’hui` : ''}`;

  const header = sheetHeader({
    title: tourType.name,
    subtitle,
    onClose: estBureau() ? null : () => setState({ screen: SCREENS.TOURTYPES, fitToken: state.fitToken + 1 }),
  });
  // Toucher le titre ouvre la feuille Renommer / Exporter / Supprimer.
  const title = header.querySelector('.pl-title');
  if (title) {
    const titleButton = el('button', {
      type: 'button',
      className: 'pl-title-button',
      attrs: { 'aria-label': `Options de ${tourType.name}` },
      on: { click: () => openTitleSheet(tourType) },
    }, [el('span', { text: tourType.name }), icon('chevron', 22, { stroke: 2.4 })]);
    title.replaceWith(titleButton);
  }

  const scroller = el('div', { className: 'sheet-scroll pl-scroll' });
  const footer = el('div', { className: 'sheet-footer pl-footer' });
  const sheet = el('section', {
    className: 'sheet tourtype-sheet pl-sheet',
    attrs: { 'aria-label': `Détail de ${tourType.name}` },
  }, [header, scroller, footer]);
  initSheet(sheet, { header, scroller });
  root.append(sheet);

  void (async () => {
    clear(scroller);
    if (estBureau()) {
      scroller.append(await chiffresTourType(tourType));
    }
    scroller.append(el('p', {
      className: 'pl-tp-hint',
      text: 'Glissez un point vers la gauche pour le sauter aujourd’hui ou le retirer de la tournée type.',
    }));

    const resolved = (await resolveTourTypePlaces(tourType)).filter(Boolean);
    const group = el('div', { className: 'pl-group' });
    resolved.forEach((place, index) => {
      group.append(pointRow(tourType, { ...place, color: enseigneColor(place) }, index, resolved.length, settings));
    });
    scroller.append(group);

    const active = (tourType.placeIds ?? []).filter((id) => !(tourType.skippedToday ?? []).includes(id));
    if (estBureau()) {
      footer.append(secondaryButton('Optimiser l’ordre', {
        onClick: async () => {
          const ids = await optimiserOrdreTourType(getState().tourTypeDetail ?? tourType);
          if (ids) showToast('Ordre optimisé');
        },
      }));
    }
    footer.append(secondaryButton('Ajouter un point', {
      onClick: () => {
        import('./addpoint.js').then(({ openAddPoint }) => openAddPoint({
          context: 'tourtype',
          tourType: getState().tourTypeDetail,
        }));
      },
    }));
    footer.append(primaryButton(`Charger · ${active.length}`, {
      onClick: async () => {
        const { confirmReplaceIfNeeded } = await import('../tourtype-actions.js');
        const ok = await confirmReplaceIfNeeded();
        if (ok) await loadTourType(tourType);
      },
    }));
  })();
}

/* ------------------------------------------------------------------ Bureau V1.3 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const routeCache = new Map();

function svgBackChevron() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M15 5l-7 7 7 7');
  p.setAttribute('stroke', '#0A0A0A');
  p.setAttribute('stroke-width', '2.4');
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke-linecap', 'round');
  svg.append(p);
  return svg;
}

function libelleCreneauCourt(win) {
  if (!win || (!win.start && !win.end)) return '';
  if (!win.start && win.end) {
    const m = /^0?(\d{1,2}):00$/.exec(String(win.end));
    return m ? `Avant ${m[1]}h` : `Avant ${win.end}`;
  }
  if (win.start && !win.end) {
    const m = /^0?(\d{1,2}):00$/.exec(String(win.start));
    return m ? `Dès ${m[1]}h` : `Dès ${win.start}`;
  }
  return `${win.start}–${win.end}`;
}

function compterTypes(places) {
  const actifs = places.filter(Boolean);
  const mag = actifs.filter((p) => p.type !== 'boutique').length;
  const bout = actifs.filter((p) => p.type === 'boutique').length;
  const parties = [`${actifs.length} point${actifs.length > 1 ? 's' : ''}`];
  if (mag > 0) parties.push(`${mag} magasin${mag > 1 ? 's' : ''}`);
  if (bout > 0) parties.push(`${bout} boutique${bout > 1 ? 's' : ''}`);
  return parties.join(' · ');
}

function monterBarreFlottante(tourType) {
  const bureauRoot = document.getElementById('bureau-root');
  if (!bureauRoot) return;
  let bar = bureauRoot.querySelector('.tt-float-bar');
  if (!bar) {
    bar = el('div', { className: 'tt-float-bar' });
    const dock = bureauRoot.querySelector('#lg-dock');
    if (dock) bureauRoot.insertBefore(bar, dock);
    else bureauRoot.append(bar);
  }
  bar.hidden = false;
  clear(bar);
  bar.append(
    el('button', {
      type: 'button',
      className: 'lg pill tt-float-back',
      attrs: { 'aria-label': 'Retour aux tournées types' },
      on: { click: () => setState({ screen: SCREENS.TOURTYPES, fitToken: getState().fitToken + 1 }) },
    }, [svgBackChevron(), document.createTextNode('Tournées types')]),
    el('button', {
      type: 'button',
      className: 'lg pill tt-float-edit',
      text: 'Modifier',
      on: { click: () => openTitleSheet(getState().tourTypeDetail ?? tourType) },
    }),
  );
}

async function calculerRouteCache(tourType, depot, actifs) {
  if (!depot || !Number.isFinite(Number(depot.lat)) || !Number.isFinite(Number(depot.lng ?? depot.lon)) || actifs.length === 0) {
    return null;
  }
  const cle = `${tourType.id}:${actifs.map((p) => p.id).join(',')}`;
  if (routeCache.has(cle)) return routeCache.get(cle);
  const depotPt = { lat: Number(depot.lat), lng: Number(depot.lng ?? depot.lon) };
  const points = [
    depotPt,
    ...actifs.map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) })),
    depotPt,
  ];
  let distanceM = 0;
  const coords = [];
  try {
    for (let i = 0; i < points.length - 1; i += 1) {
      const res = await apiRequest('route', { from: points[i], to: points[i + 1] });
      if (res?.approximate === true || !Array.isArray(res?.geometry) || res.geometry.length < 2) {
        return null;
      }
      distanceM += Number(res.distanceM ?? res.distance ?? 0);
      const legCoords = i === 0 ? res.geometry : res.geometry.slice(1);
      coords.push(...legCoords);
    }
    const val = {
      distanceM,
      geometry: coords.length >= 2 ? { type: 'LineString', coordinates: coords } : null,
    };
    routeCache.set(cle, val);
    return val;
  } catch {
    return null;
  }
}

function renderTourTypeDetailBureau(root, state) {
  clear(root);
  const tourType = state.tourTypeDetail;
  if (!tourType) {
    setState({ screen: SCREENS.TOURTYPES });
    return;
  }
  monterBarreFlottante(tourType);

  const settings = state.settings ?? loadSettings(environment);
  const reglages = getEntreprise()?.reglages ?? null;
  const departBrut = typeof reglages?.heureDepartHabituelle === 'string' && reglages.heureDepartHabituelle !== ''
    ? reglages.heureDepartHabituelle
    : (settings.departTime || '05:00');
  const depart = departBrut.slice(0, 5);
  const finLabel = settings.returnToDepot !== false ? 'Dépôt' : 'Dernier';

  const dot = el('i', { className: 'dot', style: { background: couleurTournee(tourType.name) }, attrs: { 'aria-hidden': 'true' } });
  const countsSpan = el('span', { className: 'sub tt-tb-counts', text: `${(tourType.placeIds ?? []).length} points` });
  const tb = el('div', { className: 'tb' }, [
    dot,
    el('span', { className: 'tb-title', text: tourType.name }),
    countsSpan,
  ]);

  const valDistance = el('div', { className: 'num tt-kpi__val', text: '—' });
  const valDuree = el('div', { className: 'num tt-kpi__val', text: '—' });
  const kpiCard = el('div', { className: 'gc tt-kpis' }, [
    el('div', { className: 'tt-kpi' }, [
      el('div', { className: 'sub tt-kpi__lbl', text: 'Départ' }),
      el('div', { className: 'num tt-kpi__val', text: depart }),
    ]),
    el('div', { className: 'tt-kpi' }, [
      el('div', { className: 'sub tt-kpi__lbl', text: 'Durée' }),
      valDuree,
    ]),
    el('div', { className: 'tt-kpi' }, [
      el('div', { className: 'sub tt-kpi__lbl', text: 'Distance' }),
      valDistance,
    ]),
    el('div', { className: 'tt-kpi' }, [
      el('div', { className: 'sub tt-kpi__lbl', text: 'Fin' }),
      el('div', { className: 'tt-kpi__val', text: finLabel }),
    ]),
  ]);

  const valChauffeurs = el('span', { className: 'sub tt-meta-val', text: '—' });
  const valJours = el('span', { className: 'sub tt-meta-val', text: '—' });
  const metaCard = el('div', { className: 'gc tt-meta-gc' }, [
    el('div', { className: 'row' }, [
      el('span', { className: 'tt-meta-lbl', text: 'Chauffeurs habituels' }),
      valChauffeurs,
    ]),
    el('div', { className: 'row' }, [
      el('span', { className: 'tt-meta-lbl', text: 'Jours habituels' }),
      valJours,
    ]),
  ]);

  const listePoints = el('div', { className: 'gc' });
  const body = el('div', { className: 'win-body' }, [
    kpiCard,
    metaCard,
    el('p', { className: 'cap', text: 'POINTS · ORDRE OPTIMISÉ' }),
    listePoints,
  ]);

  const foot = el('div', { className: 'tt-foot' }, [
    el('button', {
      type: 'button',
      className: 'pill pg',
      text: 'Optimiser l’ordre',
      on: {
        click: async () => {
          const ids = await optimiserOrdreTourType(getState().tourTypeDetail ?? tourType);
          if (ids) showToast('Ordre optimisé');
        },
      },
    }),
    el('button', {
      type: 'button',
      className: 'pill pk',
      text: 'Ajouter un point',
      on: {
        click: () => {
          import('./addpoint.js').then(({ openAddPoint }) => openAddPoint({
            context: 'tourtype',
            tourType: getState().tourTypeDetail ?? tourType,
          }));
        },
      },
    }),
  ]);

  root.append(tb, body, foot);

  void (async () => {
    const [tourTypes, statsResp, resolvedRaw] = await Promise.all([
      getTourTypesAffichage(),
      apiRequest('tourtypes.stats', {}).catch(() => null),
      resolveTourTypePlaces(tourType),
    ]);
    if (!root.isConnected || getState().screen !== SCREENS.TOURTYPE) return;

    const resolved = resolvedRaw.filter(Boolean);
    const nomsTries = tourTypes.map((t) => t.name);
    const couleur = couleurTournee(tourType.name, nomsTries);
    dot.style.background = couleur;
    countsSpan.textContent = compterTypes(resolved);

    const statsList = Array.isArray(statsResp?.stats) ? statsResp.stats : (statsResp?.tourtypes ?? []);
    const stat = statsList.find((item) => String(item.id) === String(tourType.id)) ?? null;
    const duree = formaterDureeEstimee(stat?.duree_estimee_s);
    valDuree.textContent = duree !== '' ? duree : '—';
    const chauffeurs = Array.isArray(stat?.chauffeurs_habituels)
      ? stat.chauffeurs_habituels.map((c) => nomCourt(c.nom)).filter(Boolean)
      : [];
    valChauffeurs.textContent = chauffeurs.length > 0 ? chauffeurs.join(', ') : 'Aucun';
    const joursTxt = typeof stat?.jours_habituels_texte === 'string' && stat.jours_habituels_texte.trim() !== ''
      ? stat.jours_habituels_texte.trim()
      : (Array.isArray(stat?.jours_habituels) ? stat.jours_habituels.join(' · ') : '');
    valJours.textContent = joursTxt !== '' ? joursTxt : 'Aucun';

    const skippedSet = new Set(tourType.skippedToday ?? []);
    clear(listePoints);
    if (resolved.length === 0) {
      listePoints.append(el('p', { className: 'tt-empty', text: 'Aucun point dans cette tournée type.' }));
    } else {
      resolved.forEach((place, idx) => {
        const skipped = skippedSet.has(place.id);
        const [street] = splitLabel(place.label);
        const nom = place.nom || street || place.label;
        const typeTxt = place.type === 'boutique' ? 'Boutique' : 'Magasin';
        const adresse = place.secondary || place.label || '';
        const sousTxt = skipped
          ? 'Pas cette semaine'
          : [typeTxt, adresse].filter(Boolean).join(' · ');
        const tagTxt = !skipped ? libelleCreneauCourt(place.window) : '';

        listePoints.append(el('button', {
          type: 'button',
          className: `row${skipped ? ' is-skipped' : ''}`,
          on: { click: () => chooseAction(tourType, place) },
        }, [
          el('span', {
            className: 'n',
            style: { background: skipped ? '#8E8E93' : couleur },
            text: String(idx + 1),
          }),
          el('span', { className: 'tt-stop-body' }, [
            el('span', { className: 'ell tt-stop-name', text: nom }),
            el('span', { className: 'sub ell tt-stop-sub', text: sousTxt }),
          ]),
          tagTxt !== '' ? el('span', { className: 'tag', text: tagTxt }) : null,
        ]));
      });
    }

    const depot = Number.isFinite(reglages?.depotLat) && Number.isFinite(reglages?.depotLng)
      ? { lat: reglages.depotLat, lng: reglages.depotLng }
      : (settings.depot ?? state.depot);
    const actifs = resolved.filter((p) => !skippedSet.has(p.id) && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)));
    const route = await calculerRouteCache(tourType, depot, actifs);
    if (!root.isConnected || getState().screen !== SCREENS.TOURTYPE) return;

    if (route && route.distanceM > 0) {
      valDistance.textContent = `${Math.round(route.distanceM / 1000)} km`;
    } else {
      valDistance.textContent = '—';
    }
    if (route?.geometry && getState().mapPreview) {
      setState({ mapPreview: { ...getState().mapPreview, geometry: route.geometry } });
    }
  })();
}
