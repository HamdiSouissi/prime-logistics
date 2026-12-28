// V1.1 — Détail d'une tournée type : glisser pour sauter/retirer, charger, renommer (maquette T2).
import { clear, el, icon } from '../ui/dom.js';
import { initSheet } from '../ui/sheet.js';
import { barreTitre, estBureau, notifierBureau } from '../liquid-glass.js';
import { estMouvementReduit } from '../lg-animations.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { ouvrirPanneau } from '../ui/lg-panel.js';
import { ouvrirDeplacementPoints } from '../ui/deplacer-points.js';
import { ouvrirModificationPoint } from '../ui/lg-edit-place.js';
import {
  clearTourTypePickerLayer,
  getMapInstance,
  getTourTypePickerLayer,
} from '../map.js';
import { creerControleurLasso, pointDansPolygone } from '../map-lasso.js';
import { cadrerFenetreBureau } from '../live-direct.js';
import { showToast } from '../ui/toast.js';
import { confirmDialog } from '../ui/dialog.js';
import { show } from '../ui/island.js';
import { SCREENS, getState, setState } from '../state.js';
import {
  primaryButton, secondaryButton, sectionTitle, sheetHeader, splitLabel,
} from '../ui/clarte.js';
import { createStats } from '../ui/stats.js';
import { dateLocaleIso, formatDistance, formatDuration, accord } from '../ui/format.js';
import {
  couleurTournee,
  formaterDureeEstimee,
  nomCourt,
} from '../bureau-format.js';
import {
  chargerTourtypesEntreprise,
  getTourTypesAffichage,
  enseigneColor, enseigneLabel, isUnusualPhone, isValidEmail, learnedDurationMin, normalizeContact, normalizePlaceName,
  resolveTourTypePlaces, stopDurationMin, synchroniserCarnetLieux,
} from '../v11.js';
import {
  construireSectionArchives, creerActionsArchive,
} from '../ui/lg-archived-places.js';
import { distanceMeters, getPlaces, loadSettings, putPlace } from '../storage.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { getUtilisateur } from '../auth.js';
import { windowLabel } from '../ui/format.js';
import {
  loadTourType, movePlacesToTourType, openTourTypeDetail, optimiserOrdreTourType, removeFromTourType, renameTourType, removeTourType,
  restoreTourTypePlaceToday, sauvegarderOrdreTourType, skipTourTypePlaceToday, tourTypeStats, undoRemoveFromTourType,
} from '../tourtype-actions.js';
import { getEntreprise } from '../auth.js';
import { attachDrag, gripButton } from '../ui/reorder-list.js';
import { moveItem } from '../tour-reorder.js';
import { aEnseigne, libelleTypePoint, compteType } from '../activite-config.js';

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
        libelleTypePoint(place.type),
        place.type === 'boutique' || !aEnseigne() ? '' : enseigneLabel(place.enseigne),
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

/** Fenêtre Apple Liquid Glass centrée « Modifier la tournée » (bureau). */
function ouvrirModifierTournee(tourType) {
  const nbPoints = Array.isArray(tourType.placeIds) ? tourType.placeIds.length : 0;
  const nomInitial = String(tourType.name ?? '').trim();
  let listeExistante = [];
  let enCours = false;
  let alerteAbandonOuverte = false;
  let jourPrevuPromise = prochainJourPlanifie(tourType.id);

  let panneauApi = null;
  let inputNom = null;
  let erreurMsg = null;

  const estDoublon = (val) => {
    const cible = val.toLowerCase();
    return listeExistante.some(
      (item) => String(item.id) !== String(tourType.id)
        && String(item?.name ?? item?.nom ?? '').trim().toLowerCase() === cible,
    );
  };

  const aModifie = () => {
    if (!inputNom) return false;
    return inputNom.value.trim() !== nomInitial;
  };

  const majEtat = () => {
    if (!panneauApi || !inputNom || !erreurMsg) return;
    const val = inputNom.value.trim();
    const doublon = val !== '' && estDoublon(val);
    erreurMsg.hidden = !doublon;
    inputNom.setAttribute('aria-invalid', String(doublon));
    const valide = val.length >= 1 && val !== nomInitial && !doublon;
    panneauApi.majAction({ desactive: enCours || !valide });
  };

  const enregistrer = async () => {
    if (enCours || !panneauApi || !inputNom) return;
    const val = inputNom.value.trim();
    if (val.length < 1 || val === nomInitial || estDoublon(val)) return;
    enCours = true;
    panneauApi.majAction({ chargement: true });
    const maj = await renameTourType(tourType, val);
    enCours = false;
    if (maj) {
      setState({ tourTypeDetail: { ...(getState().tourTypeDetail ?? {}), name: maj.name } });
      notifierBureau('Tournée enregistrée');
      panneauApi.fermer({ forcer: true });
    } else {
      panneauApi.majAction({ chargement: false });
      majEtat();
    }
  };

  const ouvrirSuppression = async () => {
    const jourPrevu = await jourPrevuPromise;
    const titreSuppr = `Supprimer ${/^tournée\b/i.test(nomInitial) ? `la ${nomInitial}` : nomInitial} ?`;
    let msgPoints = 'Cette tournée ne contient aucun point.';
    if (nbPoints === 1) msgPoints = 'Son point reste dans vos Points.';
    else if (nbPoints > 1) msgPoints = `Ses ${nbPoints} points restent dans vos Points.`;
    if (jourPrevu) {
      msgPoints += jourPrevu === 'aujourd’hui'
        ? ' Elle est prévue au planning aujourd’hui.'
        : ` Elle est prévue au planning ${jourPrevu}.`;
    }
    ouvrirAlerte({
      icone: 'trash',
      titre: titreSuppr,
      message: msgPoints,
      boutons: [
        { libelle: 'Annuler', role: 'cancel' },
        {
          libelle: 'Supprimer',
          role: 'destructive',
          onClick: async () => {
            const ok = await removeTourType(tourType);
            if (ok) panneauApi?.fermer({ forcer: true });
          },
        },
      ],
    });
  };

  const construire = (body, api) => {
    panneauApi = api;

    const lblNom = el('label', {
      className: 'lg-panel__label',
      attrs: { for: 'lg-tt-edit-name' },
      text: 'NOM',
    });

    inputNom = el('input', {
      className: 'lg-tt-inline-input',
      attrs: {
        type: 'text',
        id: 'lg-tt-edit-name',
        value: nomInitial,
        maxlength: '60',
        autocomplete: 'off',
      },
    });
    inputNom.addEventListener('input', majEtat);
    inputNom.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      void enregistrer();
    });

    const carteNom = el('div', { className: 'lg-panel__card' }, [
      el('div', { className: 'lg-panel__row' }, [inputNom]),
    ]);

    erreurMsg = el('p', {
      className: 'lg-tt-field-error',
      attrs: { role: 'alert' },
      text: 'Ce nom existe déjà',
    });
    erreurMsg.hidden = true;

    const lblFichier = el('p', { className: 'lg-panel__label', text: 'FICHIER' });
    const btnExporter = el('button', {
      className: 'lg-panel__row',
      attrs: { type: 'button' },
      on: {
        click: () => {
          void exportTourType(getState().tourTypeDetail ?? tourType);
        },
      },
    }, [
      el('span', { text: 'Exporter la tournée' }),
      el('span', { className: 'lg-panel__row-val', text: 'JSON' }),
    ]);
    const carteFichier = el('div', { className: 'lg-panel__card' }, [btnExporter]);

    const carteSuppr = el('div', { className: 'lg-panel__card lg-tt-danger-card' }, [
      el('button', {
        className: 'lg-panel__row lg-tt-danger-row',
        attrs: { type: 'button' },
        text: 'Supprimer la tournée',
        on: { click: () => void ouvrirSuppression() },
      }),
    ]);

    body.append(lblNom, carteNom, erreurMsg, lblFichier, carteFichier, carteSuppr);
    majEtat();

    void getTourTypesAffichage().then((liste) => {
      if (!inputNom?.isConnected || !Array.isArray(liste)) return;
      listeExistante = liste;
      const nomsTries = liste.map((t) => t.name);
      const couleur = couleurTournee({ id: tourType?.id, nom: nomInitial, couleur: tourType?.couleur }, nomsTries);
      api.majSousTitre(`${nomInitial} · ${nbPoints} point${nbPoints > 1 ? 's' : ''}`, couleur);
      majEtat();
    });
  };

  ouvrirPanneau({
    titre: 'Modifier la tournée',
    sousTitre: `${nomInitial} · ${nbPoints} point${nbPoints > 1 ? 's' : ''}`,
    pointCouleur: couleurTournee({ id: tourType?.id, nom: nomInitial, couleur: tourType?.couleur }),
    largeur: 420,
    action: {
      libelle: 'Enregistrer',
      desactive: true,
      onClick: enregistrer,
    },
    avantFermer: (api) => {
      if (!aModifie()) return true;
      if (alerteAbandonOuverte) return false;
      alerteAbandonOuverte = true;
      ouvrirAlerte({
        icone: 'warning',
        titre: 'Abandonner les modifications ?',
        message: 'Vos changements non enregistrés seront perdus.',
        onFermer: () => { alerteAbandonOuverte = false; },
        boutons: [
          { libelle: 'Continuer', role: 'cancel' },
          {
            libelle: 'Abandonner',
            role: 'destructive',
            onClick: () => {
              api.fermer({ forcer: true });
            },
          },
        ],
      });
      return false;
    },
    construire,
  });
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
  const kindLabel = `${libelleTypePoint(place.type)} · ${duration} min`;
  const label = windowLabel(place.window) || null;
  // Design LG : l'enseigne complète la ligne et le saut est nommé.
  const enseigne = estBureau() && aEnseigne() && place.enseigne ? enseigneLabel(place.enseigne) : null;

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
        onClick: async (event) => {
          await optimiserOrdreTourType(getState().tourTypeDetail ?? tourType, {
            bouton: event?.currentTarget ?? null,
            conteneurVerrou: scroller,
          });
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
  if (mag > 0) parties.push(compteType(mag, 'magasin'));
  if (bout > 0) parties.push(compteType(bout, 'boutique'));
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
      // Ouverte depuis le Planning : le retour y ramène ; sinon, liste des tournées types.
      attrs: { 'aria-label': getState().tourTypeOrigine === 'planning' ? 'Retour au planning' : 'Retour aux tournées types' },
      on: {
        click: async () => {
          if (getState().tourTypeOrigine === 'planning') {
            setState({ tourTypeOrigine: null });
            const { openPlanning } = await import('../planning-actions.js');
            openPlanning();
            return;
          }
          setState({ screen: SCREENS.TOURTYPES, fitToken: getState().fitToken + 1 });
        },
      },
    }, [svgBackChevron(), document.createTextNode(getState().tourTypeOrigine === 'planning' ? 'Planning' : 'Tournées types')]),
    el('button', {
      type: 'button',
      className: 'lg pill tt-float-edit',
      text: 'Modifier',
      on: { click: () => ouvrirModifierTournee(getState().tourTypeDetail ?? tourType) },
    }),
  );
}

function svgIconeAction(paths, { viewBox = '0 0 24 24', size = 15, fill = false } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', fill ? 'currentColor' : 'none');
  svg.setAttribute('stroke', fill ? 'none' : 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

const ICONE_CRAYON = ['M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z', 'M13.5 7.5l3 3'];
const ICONE_LUNE = ['M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z'];
const ICONE_RETOUR = ['M9 14L4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11'];
const ICONE_CORBEILLE = ['M4 7h16', 'M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7', 'M6 7l1 12.5A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5L18 7', 'M10 11v6', 'M14 11v6'];
const ICONE_POINTS = ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'];

let tooltipActif = null;
let tooltipTimer = 0;
let menuActionsActif = null;

function masquerInfobulle() {
  if (tooltipTimer) {
    window.clearTimeout(tooltipTimer);
    tooltipTimer = 0;
  }
  tooltipActif?.remove();
  tooltipActif = null;
}

function attacherInfobulle(btn, libelle) {
  const afficher = () => {
    masquerInfobulle();
    if (!btn.isConnected) return;
    const tip = el('div', {
      className: 'tt-tooltip',
      attrs: { role: 'tooltip' },
      text: libelle,
    });
    document.body.append(tip);
    const rect = btn.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - tipRect.width - 8, rect.left + (rect.width - tipRect.width) / 2));
    const top = Math.max(8, rect.top - tipRect.height - 6);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
    tooltipActif = tip;
  };

  btn.addEventListener('pointerenter', (event) => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    masquerInfobulle();
    tooltipTimer = window.setTimeout(() => {
      tooltipTimer = 0;
      afficher();
    }, 500);
  });
  btn.addEventListener('pointerleave', masquerInfobulle);
  btn.addEventListener('pointerdown', masquerInfobulle);
  btn.addEventListener('blur', masquerInfobulle);
}

function animerPressionBouton(btn) {
  if (estMouvementReduit() || typeof btn.animate !== 'function') return;
  btn.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(.88)', offset: 0.45 },
      { transform: 'scale(1)' },
    ],
    { duration: 180, easing: 'cubic-bezier(.3, 1.6, .5, 1)' },
  );
}

function fermerMenuActionsPoint() {
  if (!menuActionsActif) return;
  menuActionsActif.nettoyer();
  menuActionsActif = null;
}

function ouvrirMenuActionsPoint(ancre, { nom, skipped, onModifier, onSaut, onDeplacer, onRetirer }) {
  fermerMenuActionsPoint();
  masquerInfobulle();

  const precedent = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const menu = el('div', {
    className: 'tt-stop-menu',
    attrs: { role: 'menu', 'aria-label': `Actions pour ${nom}` },
  }, [
    el('button', {
      className: 'tt-stop-menu__item',
      attrs: { type: 'button', role: 'menuitem' },
      on: {
        click: () => {
          fermerMenuActionsPoint();
          onModifier();
        },
      },
    }, [svgIconeAction(ICONE_CRAYON, { size: 16 }), el('span', { text: 'Modifier' })]),
    el('button', {
      className: 'tt-stop-menu__item',
      attrs: { type: 'button', role: 'menuitem' },
      on: {
        click: () => {
          fermerMenuActionsPoint();
          onSaut();
        },
      },
    }, [svgIconeAction(skipped ? ICONE_RETOUR : ICONE_LUNE, { size: 16 }), el('span', { text: skipped ? 'Remettre aujourd’hui' : 'Pas aujourd’hui' })]),
    onDeplacer ? el('button', {
      className: 'tt-stop-menu__item',
      attrs: { type: 'button', role: 'menuitem' },
      on: {
        click: () => {
          fermerMenuActionsPoint();
          onDeplacer();
        },
      },
    }, [el('span', { text: '⇄', attrs: { 'aria-hidden': 'true' } }), el('span', { text: 'Déplacer vers une autre tournée' })]) : null,
    el('div', { className: 'tt-stop-menu__sep', attrs: { role: 'separator' } }),
    el('button', {
      className: 'tt-stop-menu__item tt-stop-menu__item--danger',
      attrs: { type: 'button', role: 'menuitem' },
      on: {
        click: () => {
          fermerMenuActionsPoint();
          onRetirer();
        },
      },
    }, [svgIconeAction(ICONE_CORBEILLE, { size: 16 }), el('span', { text: 'Retirer' })]),
  ]);

  document.body.append(menu);
  const rect = ancre.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(window.innerWidth - menuRect.width - 8, rect.right - menuRect.width));
  const spaceBelow = window.innerHeight - rect.bottom - 8;
  const top = spaceBelow >= menuRect.height
    ? rect.bottom + 6
    : Math.max(8, rect.top - menuRect.height - 6);
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;

  const onOutside = (event) => {
    if (menu.contains(event.target) || ancre.contains(event.target)) return;
    fermerMenuActionsPoint();
  };
  const onKey = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    fermerMenuActionsPoint();
    if (precedent && precedent.isConnected) precedent.focus({ preventScroll: true });
  };
  const onScroll = () => fermerMenuActionsPoint();

  window.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', onScroll, true);

  menuActionsActif = {
    nettoyer: () => {
      window.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      menu.remove();
    },
  };

  menu.querySelector('button')?.focus({ preventScroll: true });
}

async function prochainJourPlanifie(tourTypeId) {
  if (getUtilisateur() === null) return null;
  const aujourdhui = dateLocaleIso(0);
  const cibleId = String(tourTypeId);
  const semaines = [aujourdhui, dateLocaleIso(7)];
  try {
    for (const dateRef of semaines) {
      const resp = await apiRequest('planning.week', { date: dateRef }).catch(() => null);
      const days = Array.isArray(resp?.days) ? resp.days : [];
      for (const day of days) {
        if (!day?.date || day.date < aujourdhui) continue;
        const affs = Array.isArray(day.affectations) ? day.affectations : [];
        const trouvee = affs.some((a) => String(a.tourtype_id) === cibleId && a.statut !== 'annulee');
        if (trouvee) {
          return day.date === aujourdhui ? 'aujourd’hui' : String(day.label ?? '').toLowerCase();
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function animerSortieLignePoint(rowEl) {
  if (!rowEl || !rowEl.isConnected) return Promise.resolve();
  if (estMouvementReduit() || typeof rowEl.animate !== 'function') {
    if (typeof rowEl.animate === 'function') {
      return new Promise((resolve) => {
        const anim = rowEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
        anim.addEventListener('finish', () => resolve(), { once: true });
        anim.addEventListener('cancel', () => resolve(), { once: true });
      });
    }
    return Promise.resolve();
  }
  const hauteur = rowEl.getBoundingClientRect().height;
  rowEl.style.overflow = 'hidden';
  return new Promise((resolve) => {
    const anim = rowEl.animate(
      [
        { height: `${hauteur}px`, opacity: 1, paddingTop: '6px', paddingBottom: '6px' },
        { height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px' },
      ],
      { duration: 220, easing: 'ease-in', fill: 'forwards' },
    );
    anim.addEventListener('finish', () => resolve(), { once: true });
    anim.addEventListener('cancel', () => resolve(), { once: true });
  });
}

function libelleCourtPoint(place) {
  const [street] = splitLabel(place?.label ?? '');
  return place?.nom || street || place?.label || 'Ce point';
}

function lancerModificationPoint(tourType, place) {
  ouvrirModificationPoint(place, tourType);
}

async function lancerSautPoint(tourType, place, skipped) {
  const nom = libelleCourtPoint(place);
  if (skipped) {
    const record = await restoreTourTypePlaceToday(tourType, place.id);
    if (record) notifierBureau(`${nom} remis aujourd’hui`);
    return;
  }
  ouvrirAlerte({
    icone: 'moon',
    titre: `Ne pas livrer ${nom} aujourd’hui ?`,
    message: `Le point reste dans ${libelleArticleTournee(tourType.name)} et revient automatiquement demain.`,
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: 'Pas aujourd’hui',
        role: 'default',
        onClick: async () => {
          const record = await skipTourTypePlaceToday(tourType, place.id);
          if (record) notifierBureau(`${nom} : pas aujourd’hui`);
        },
      },
    ],
  });
}

async function lancerRetraitPoint(tourType, place, { rowEl = null, promessePlanning = null } = {}) {
  const nom = libelleCourtPoint(place);
  const jourPrevu = promessePlanning ? await promessePlanning : await prochainJourPlanifie(tourType.id);
  const libTournee = libelleArticleTournee(tourType.name);
  const lignes = [
    el('span', {
      className: 'tt-alert__hint',
      text: 'Le point reste enregistré dans vos Points. Vous pourrez l’ajouter de nouveau.',
    }),
  ];
  if (jourPrevu) {
    lignes.push(el('span', {
      className: 'tt-alert__hint',
      text: `Cette tournée est prévue ${jourPrevu}.`,
    }));
  }

  ouvrirAlerte({
    icone: 'trash',
    titre: `Retirer ${nom} de ${libTournee} ?`,
    message: lignes,
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: 'Retirer',
        role: 'destructive',
        onClick: async ({ fermer }) => {
          fermer();
          await animerSortieLignePoint(rowEl);
          const record = await removeFromTourType(tourType, place.id);
          if (record) {
            notifierBureau(`Retiré de ${libTournee}`, {
              duree: 5000,
              actionLabel: 'Annuler',
              onAction: async () => {
                await undoRemoveFromTourType(record, place.id);
              },
            });
          }
        },
      },
    ],
  });
}

/** Fenêtre Apple Liquid Glass centrée d'actions sur un point de la tournée (bureau). */
function ouvrirActionsPointBureau({ nom, sousTxt, couleur, skipped, onModifier, onSaut, onDeplacer, onRetirer }) {
  const libelleSaut = skipped ? 'Remettre aujourd’hui' : 'Pas aujourd’hui';
  ouvrirPanneau({
    titre: nom,
    sousTitre: sousTxt,
    pointCouleur: skipped ? '#8E8E93' : couleur,
    largeur: 360,
    construire(body, api) {
      const btnModifier = el('button', {
        className: 'lg-panel__row lg-tt-action-row',
        attrs: { type: 'button' },
        on: {
          click: () => {
            api.fermer({ sansAnimation: true });
            onModifier();
          },
        },
      }, [
        svgIconeAction(ICONE_CRAYON, { size: 17 }),
        el('span', { text: 'Modifier le point' }),
      ]);

      const btnSaut = el('button', {
        className: 'lg-panel__row lg-tt-action-row',
        attrs: { type: 'button' },
        on: {
          click: () => {
            api.fermer();
            onSaut();
          },
        },
      }, [
        svgIconeAction(skipped ? ICONE_RETOUR : ICONE_LUNE, { size: 17 }),
        el('span', { text: libelleSaut }),
      ]);

      const btnDeplacer = onDeplacer ? el('button', {
        className: 'lg-panel__row lg-tt-action-row',
        attrs: { type: 'button' },
        on: {
          click: () => {
            api.fermer({ sansAnimation: true });
            onDeplacer();
          },
        },
      }, [
        el('span', { text: '⇄', attrs: { 'aria-hidden': 'true' } }),
        el('span', { text: 'Déplacer vers une autre tournée' }),
      ]) : null;

      const carteActions = el('div', { className: 'lg-panel__card' }, [btnModifier, btnSaut, btnDeplacer].filter(Boolean));

      const carteRetirer = el('div', { className: 'lg-panel__card lg-tt-danger-card' }, [
        el('button', {
          className: 'lg-panel__row lg-tt-danger-row',
          attrs: { type: 'button' },
          text: 'Retirer de la tournée',
          on: {
            click: () => {
              api.fermer({ sansAnimation: true });
              onRetirer();
            },
          },
        }),
      ]);

      body.append(carteActions, carteRetirer);
    },
  });
}

function renderTourTypeDetailBureau(root, state) {
  clear(root);
  masquerInfobulle();
  fermerMenuActionsPoint();
  const tourType = state.tourTypeDetail;
  if (!tourType) {
    reinitialiserPicker();
    setState({ screen: SCREENS.TOURTYPES });
    return;
  }
  assurerNettoyageNavigationPicker();
  if (picker.actif && String(picker.tourTypeId) === String(tourType.id)) {
    monterBarreFlottante(tourType);
    rendreModeAjout(root, tourType);
    return;
  }
  if (picker.actif) {
    reinitialiserPicker();
  }
  monterBarreFlottante(tourType);

  const settings = state.settings ?? loadSettings(environment);
  const reglages = getEntreprise()?.reglages ?? null;
  const departBrut = typeof reglages?.heureDepartHabituelle === 'string' && reglages.heureDepartHabituelle !== ''
    ? reglages.heureDepartHabituelle
    : (settings.departTime || '05:00');
  const depart = departBrut.slice(0, 5);
  const finLabel = settings.returnToDepot !== false ? 'Dépôt' : 'Dernier';

  const dot = el('i', { className: 'dot', style: { background: couleurTournee(tourType) }, attrs: { 'aria-hidden': 'true' } });
  const countsSpan = el('span', { className: 'sub tt-tb-counts', text: accord((tourType.placeIds ?? []).length, 'point') });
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

  const listePoints = el('div', { className: 'gc pl-group--editing' });
  const capPoints = el('p', { className: 'cap', text: 'POINTS · GLISSER OU ↑ ↓ POUR RÉORGANISER' });
  const body = el('div', { className: 'win-body' }, [
    kpiCard,
    metaCard,
    capPoints,
    listePoints,
  ]);

  const foot = el('div', { className: 'tt-foot' }, [
    el('button', {
      type: 'button',
      className: 'pill pg',
      text: 'Optimiser l’ordre',
      on: {
        click: async (event) => {
          await optimiserOrdreTourType(getState().tourTypeDetail ?? tourType, {
            bouton: event?.currentTarget ?? null,
            conteneurVerrou: root,
          });
        },
      },
    }),
    el('button', {
      className: 'pill pk',
      attrs: { type: 'button' },
      text: 'Ajouter un point',
      on: {
        click: () => {
          void ouvrirModeAjout(getState().tourTypeDetail ?? tourType, root);
        },
      },
    }),
  ]);

  root.append(tb, body, foot);

  void (async () => {
    const promessePlanning = prochainJourPlanifie(tourType.id);
    const [tourTypes, statsResp, resolvedRaw] = await Promise.all([
      getTourTypesAffichage(),
      apiRequest('tourtypes.stats', {}).catch(() => null),
      resolveTourTypePlaces(tourType),
    ]);
    if (!root.isConnected || getState().screen !== SCREENS.TOURTYPE) return;

    const resolved = resolvedRaw.filter(Boolean);
    const nomsTries = tourTypes.map((t) => t.name);
    const couleur = couleurTournee(tourType, nomsTries);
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

    let ordrePlaces = [...resolved].filter((p) => !p?.archive);
    let archivesDansTour = [...resolved].filter((p) => Boolean(p?.archive));
    let archivesTourOuvertes = false;
    const skippedSet = new Set(tourType.skippedToday ?? []);
    const depotRef = Number.isFinite(Number(reglages?.depotLat)) && Number.isFinite(Number(reglages?.depotLng))
      ? { lat: Number(reglages.depotLat), lng: Number(reglages.depotLng) }
      : (settings.depot && Number.isFinite(Number(settings.depot.lat)) && Number.isFinite(Number(settings.depot.lng))
        ? { lat: Number(settings.depot.lat), lng: Number(settings.depot.lng) }
        : null);
    const depotLabel = reglages?.depotLabel || settings.depot?.label || 'Dépôt';

    const majDistance = () => {
      const pointsActifs = ordrePlaces
        .filter((p) => !skippedSet.has(p.id) && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)));
      const etapes = [
        ...(depotRef ? [depotRef] : []),
        ...pointsActifs,
        ...(depotRef && settings.returnToDepot !== false ? [depotRef] : []),
      ];
      let distanceM = 0;
      if (pointsActifs.length > 0 && etapes.length >= 2) {
        for (let i = 0; i < etapes.length - 1; i += 1) {
          distanceM += distanceMeters(etapes[i], etapes[i + 1]);
        }
      }
      valDistance.textContent = distanceM > 0 ? formatDistance(distanceM) : '—';
    };

    let rendreListePoints = () => {};
    let sauvegardeTimer = 0;
    const appliquerNouvelOrdre = (nextIds) => {
      const parId = new Map(ordrePlaces.map((p) => [String(p.id), p]));
      const suivants = nextIds.map((id) => parId.get(String(id))).filter(Boolean);
      if (suivants.length !== ordrePlaces.length) return;
      ordrePlaces = suivants;
      rendreListePoints();
      majDistance();
      window.clearTimeout(sauvegardeTimer);
      sauvegardeTimer = window.setTimeout(() => {
        void sauvegarderOrdreTourType(tourType, nextIds, ordrePlaces).catch(() => {
          notifierBureau('Impossible d’enregistrer le nouvel ordre', { ton: 'danger' });
        });
      }, 220);
    };

    rendreListePoints = () => {
      clear(listePoints);
      if (ordrePlaces.length === 0) {
        listePoints.append(el('p', { className: 'tt-empty', text: 'Aucun point dans cette tournée type.' }));
        return;
      }
      listePoints.append(el('div', { className: 'row tt-stop-row tt-stop-row--locked' }, [
        el('span', { className: 'n tt-stop-depot', text: 'D' }),
        el('span', { className: 'tt-stop-body' }, [
          el('span', { className: 'ell tt-stop-name', text: depotLabel }),
          el('span', { className: 'sub ell tt-stop-sub', text: 'Départ du dépôt (fixe)' }),
        ]),
      ]));

      const total = ordrePlaces.length;
      ordrePlaces.forEach((place, idx) => {
        const skipped = skippedSet.has(place.id);
        const [street] = splitLabel(place.label);
        const nom = place.nom || street || place.label;
        const typeTxt = libelleTypePoint(place.type);
        const adresse = place.secondary || place.label || '';
        const sousTxt = [typeTxt, adresse].filter(Boolean).join(' · ');
        const tagTxt = !skipped ? libelleCreneauCourt(place.window) : '';

        let rowEl = null;
        const onModifier = () => lancerModificationPoint(tourType, place);
        const onSaut = () => { void lancerSautPoint(tourType, place, skipped); };
        const onDeplacer = () => {
          let jour = dateLocaleIso();
          const champDate = el('input', {
            className: 'dp-date',
            attrs: { type: 'date', value: jour, min: dateLocaleIso(), 'aria-label': 'Date de la tournée à modifier' },
          });
          const zoneContenu = el('div', { className: 'dp-corps' });
          let panneauApi = null;

          const ouvrirDeplacementPermanent = async () => {
            zoneContenu.replaceChildren(el('p', { className: 'sub', text: 'Chargement des tournées types…' }));
            try {
              const res = await apiRequest('tourtypes.list', {});
              const autres = (res?.tourtypes ?? []).filter((tt) => String(tt.id) !== String(tourType.id) && !tt.ponctuelle);
              if (autres.length === 0) {
                zoneContenu.replaceChildren(el('p', { className: 'dp-vide', text: 'Aucune autre tournée type permanente disponible.' }));
                return;
              }
              zoneContenu.replaceChildren(
                el('p', { className: 'sub', text: 'Choisissez la tournée type de destination (déplacement permanent) :' }),
                el('div', { className: 'gc' }, autres.map((tt) => el('button', {
                  type: 'button',
                  className: 'row',
                  text: tt.nom,
                  on: {
                    click: async () => {
                      try {
                        await apiRequest('tourtypes.move_places', { to: tt.id, places: [place.id] });
                        panneauApi?.fermer();
                        notifierBureau(`${nom} déplacé vers ${tt.nom}`);
                        const { openTourTypeDetail } = await import('../tourtype-actions.js');
                        await openTourTypeDetail(tourType.id);
                      } catch (err) {
                        zoneContenu.prepend(el('p', { className: 'dp-erreur', attrs: { role: 'alert' }, text: formaterErreurApi(err, 'Déplacement permanent impossible.') }));
                      }
                    },
                  },
                }))),
              );
            } catch (err) {
              zoneContenu.replaceChildren(el('p', { className: 'dp-erreur', attrs: { role: 'alert' }, text: formaterErreurApi(err, 'Impossible de charger les tournées types.') }));
            }
          };

          const chargerPourDate = async () => {
            zoneContenu.replaceChildren(el('p', { className: 'sub', text: 'Recherche des tournées planifiées…' }));
            try {
              const res = await apiRequest('points.tournees_cibles', { date: jour });
              const cibles = Array.isArray(res?.tournees) ? res.tournees : [];
              const affs = cibles.filter((t) => String(t.tournee_type_id) === String(tourType.id)
                && (t.lieu_ids ?? []).map(String).includes(String(place.id)));
              if (affs.length === 1) {
                const t = affs[0];
                zoneContenu.replaceChildren(
                  el('p', { className: 'sub', text: `Tournée planifiée : ${t.nom} · ${t.chauffeur_nom}${t.depart_prevu ? ` (${t.depart_prevu})` : ''}` }),
                  el('button', {
                    type: 'button',
                    className: 'lv-btn lv-btn--principal',
                    text: 'Continuer',
                    on: {
                      click: () => {
                        panneauApi?.fermer({ sansAnimation: true });
                        ouvrirDeplacementPoints({
                          lieux: [{ id: place.id, nom }],
                          source: {
                            affectation_id: t.affectation_id,
                            tournee_id: t.tournee_id ?? undefined,
                            nom: t.nom,
                            chauffeur_nom: t.chauffeur_nom,
                            statut: t.statut,
                            ponctuelle: t.ponctuelle,
                          },
                          date: jour,
                          onFini: async () => {
                            const { openTourTypeDetail } = await import('../tourtype-actions.js');
                            await openTourTypeDetail(tourType.id);
                          },
                        });
                      },
                    },
                  }),
                );
                return;
              }
              if (affs.length > 1) {
                zoneContenu.replaceChildren(
                  el('p', { className: 'sub', text: 'Plusieurs affectations existent à cette date. Choisissez la tournée d’origine :' }),
                  el('div', { className: 'gc' }, affs.map((t) => el('button', {
                    type: 'button',
                    className: 'row',
                    text: `${t.nom} · ${t.chauffeur_nom}${t.depart_prevu ? ` (${t.depart_prevu})` : ''}`,
                    on: {
                      click: () => {
                        panneauApi?.fermer({ sansAnimation: true });
                        ouvrirDeplacementPoints({
                          lieux: [{ id: place.id, nom }],
                          source: {
                            affectation_id: t.affectation_id,
                            tournee_id: t.tournee_id ?? undefined,
                            nom: t.nom,
                            chauffeur_nom: t.chauffeur_nom,
                            statut: t.statut,
                            ponctuelle: t.ponctuelle,
                          },
                          date: jour,
                          onFini: async () => {
                            const { openTourTypeDetail } = await import('../tourtype-actions.js');
                            await openTourTypeDetail(tourType.id);
                          },
                        });
                      },
                    },
                  }))),
                );
                return;
              }
              // Aucune affectation de cette tournée type à cette date : on n'ajoute pas sans retirer !
              zoneContenu.replaceChildren(
                el('p', { className: 'dp-encadre', text: 'Cette tournée type n’est pas planifiée à cette date. Changez de date ou déplacez le point définitivement vers une autre tournée type.' }),
                el('button', {
                  type: 'button',
                  className: 'lv-btn lv-btn--principal',
                  text: 'Déplacer définitivement (toutes les semaines)',
                  on: { click: () => { void ouvrirDeplacementPermanent(); } },
                }),
              );
            } catch (err) {
              zoneContenu.replaceChildren(el('p', { className: 'dp-erreur', attrs: { role: 'alert' }, text: formaterErreurApi(err, 'Impossible de vérifier le planning.') }));
            }
          };

          champDate.addEventListener('change', () => {
            if (!champDate.value) return;
            jour = champDate.value;
            void chargerPourDate();
          });

          ouvrirPanneau({
            titre: `Déplacer ${nom}`,
            sousTitre: `Tournée type : ${tourType.name}`,
            largeur: 440,
            construire: (corps, api) => {
              panneauApi = api;
              corps.append(
                el('label', { className: 'dp-date-ligne' }, [
                  el('span', { className: 'dp-date-lib', text: 'Date concernée' }),
                  champDate,
                ]),
                zoneContenu,
              );
              void chargerPourDate();
            },
          });
        };
        const onRetirer = () => { void lancerRetraitPoint(tourType, place, { rowEl, promessePlanning }); };

        const btnModifier = el('button', {
          className: 'tt-stop-act',
          attrs: { type: 'button', 'aria-label': `Modifier ${nom}` },
          on: {
            click: (event) => {
              event.stopPropagation();
              animerPressionBouton(btnModifier);
              onModifier();
            },
          },
        }, [svgIconeAction(ICONE_CRAYON)]);
        attacherInfobulle(btnModifier, 'Modifier');

        const libelleSaut = skipped ? 'Remettre aujourd’hui' : 'Pas aujourd’hui';
        const btnSaut = el('button', {
          className: 'tt-stop-act',
          attrs: { type: 'button', 'aria-label': `${libelleSaut} : ${nom}` },
          on: {
            click: (event) => {
              event.stopPropagation();
              animerPressionBouton(btnSaut);
              onSaut();
            },
          },
        }, [svgIconeAction(skipped ? ICONE_RETOUR : ICONE_LUNE)]);
        attacherInfobulle(btnSaut, libelleSaut);

        const btnRetirer = el('button', {
          className: 'tt-stop-act tt-stop-act--danger',
          attrs: { type: 'button', 'aria-label': `Retirer ${nom}` },
          on: {
            click: (event) => {
              event.stopPropagation();
              animerPressionBouton(btnRetirer);
              onRetirer();
            },
          },
        }, [svgIconeAction(ICONE_CORBEILLE)]);
        attacherInfobulle(btnRetirer, 'Retirer');

        const btnMore = el('button', {
          className: 'tt-stop-more',
          attrs: { type: 'button', 'aria-label': `Actions pour ${nom}` },
          on: {
            click: (event) => {
              event.stopPropagation();
              ouvrirMenuActionsPoint(btnMore, { nom, skipped, onModifier, onSaut, onDeplacer, onRetirer });
            },
          },
        }, [svgIconeAction(ICONE_POINTS)]);

        const btnMonter = el('button', {
          className: 'tt-stop-move',
          attrs: { type: 'button', 'aria-label': `Monter ${nom}` },
          text: '↑',
          on: {
            click: (event) => {
              event.stopPropagation();
              if (idx <= 0) return;
              appliquerNouvelOrdre(moveItem(ordrePlaces.map((p) => String(p.id)), idx, idx - 1));
            },
          },
        });
        if (idx === 0) btnMonter.disabled = true;

        const btnDescendre = el('button', {
          className: 'tt-stop-move',
          attrs: { type: 'button', 'aria-label': `Descendre ${nom}` },
          text: '↓',
          on: {
            click: (event) => {
              event.stopPropagation();
              if (idx >= total - 1) return;
              appliquerNouvelOrdre(moveItem(ordrePlaces.map((p) => String(p.id)), idx, idx + 1));
            },
          },
        });
        if (idx === total - 1) btnDescendre.disabled = true;

        const handle = gripButton(nom, idx, total);
        handle.addEventListener('click', (event) => event.stopPropagation());

        rowEl = el('div', {
          className: `row tt-stop-row pl-order--editable${skipped ? ' is-skipped' : ''}`,
          dataset: { placeId: String(place.id), stopId: String(place.id), index: String(idx) },
        }, [
          el('button', {
            className: 'tt-stop-main',
            attrs: { type: 'button' },
            on: { click: () => ouvrirActionsPointBureau({ nom, sousTxt, couleur, skipped, onModifier, onSaut, onDeplacer, onRetirer }) },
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
            skipped
              ? el('span', { className: 'tag tt-stop-tag--skipped', text: 'Pas aujourd’hui' })
              : (tagTxt !== '' ? el('span', { className: 'tag', text: tagTxt }) : null),
          ]),
          total > 1 ? el('div', { className: 'tt-stop-arrows' }, [btnMonter, btnDescendre, handle]) : null,
          el('div', { className: 'tt-stop-actions' }, [btnModifier, btnSaut, btnRetirer]),
          btnMore,
        ]);
        listePoints.append(rowEl);
      });

      if (settings.returnToDepot !== false) {
        listePoints.append(el('div', { className: 'row tt-stop-row tt-stop-row--locked' }, [
          el('span', { className: 'n tt-stop-depot', text: 'D' }),
          el('span', { className: 'tt-stop-body' }, [
            el('span', { className: 'ell tt-stop-name', text: depotLabel }),
            el('span', { className: 'sub ell tt-stop-sub', text: 'Retour au dépôt (fixe)' }),
          ]),
        ]));
      }

      const blocArchives = construireSectionArchives({
        archives: archivesDansTour,
        ouvert: archivesTourOuvertes,
        onToggle: (o) => { archivesTourOuvertes = o; },
        renderRow: (place) => {
          let rowArchive = null;
          const nom = place.nom || place.label || 'Point';
          rowArchive = el('div', { className: 'row tt-stop-row lg-place-archived lg-archived-row' }, [
            el('div', { className: 'lg-archived-row__head' }, [
              el('span', { className: 'n', style: { background: '#8E8E93' }, text: '—' }),
              el('span', { className: 'tt-stop-body' }, [
                el('span', { className: 'ell tt-stop-name', text: nom }),
                place.adresse ? el('span', { className: 'sub ell tt-stop-sub', text: place.adresse }) : null,
              ]),
              el('span', { className: 'lg-badge-archived', text: 'Archivé' }),
            ]),
            creerActionsArchive({
              lieu: place,
              getRowEl: () => rowArchive,
              onReactive: () => {
                archivesDansTour = archivesDansTour.filter((item) => String(item.id) !== String(place.id));
                rendreListePoints();
              },
              onSupprime: () => {
                archivesDansTour = archivesDansTour.filter((item) => String(item.id) !== String(place.id));
                rendreListePoints();
              },
            }),
          ]);
          return rowArchive;
        },
      });
      if (blocArchives) listePoints.append(blocArchives);
    };

    majDistance();
    rendreListePoints();
    attachDrag(listePoints, body, {
      getOrder: () => ordrePlaces.map((p) => String(p.id)),
      apply: appliquerNouvelOrdre,
    });
  })();
}

/* ------------------------------------------- Mode « Ajouter des points » (V1.3.1) */

const picker = {
  actif: false,
  tourTypeId: null,
  onglet: 'carte', // 'carte' | 'liste'
  chargement: false,
  erreur: null,
  places: [],
  tourTypes: [],
  nomsTries: [],
  placeToTourType: new Map(), // placeId -> { id, name, color }
  existingIds: new Set(),
  selectedIds: new Set(),
  aDeplacer: new Set(),
  recherche: '',
  lassoActif: false,
  afficherArchives: false,
  archivesOuvertes: false,
  carteCadree: false,
  enCours: false,
  root: null,
  tourType: null,
};

let navigationPickerEcoute = false;
let nettoyerFeuilleConflit = null;

const pickerLasso = creerControleurLasso({
  getMap: getMapInstance,
  onPolygon: (polyLatLng) => {
    const idsLasso = [];
    for (const point of picker.places) {
      if (point.archive || picker.existingIds.has(point.id)) continue;
      if (Number.isFinite(point.lat) && Number.isFinite(point.lng)
        && pointDansPolygone(point.lat, point.lng, polyLatLng)) {
        idsLasso.push(point.id);
      }
    }
    if (idsLasso.length > 0) {
      selectionnerPoints(idsLasso, { source: 'lasso' });
    }
  },
  onStateChange: (actif) => {
    picker.lassoActif = actif;
    if (picker.actif && picker.root && picker.tourType) {
      rendreModeAjout(picker.root, picker.tourType);
      dessinerCartePicker();
    }
  },
});

function reinitialiserPicker() {
  nettoyerFeuilleConflit?.();
  pickerLasso.desactiver({ silent: true });
  clearTourTypePickerLayer();
  picker.actif = false;
  picker.tourTypeId = null;
  picker.onglet = 'carte';
  picker.chargement = false;
  picker.erreur = null;
  picker.places = [];
  picker.tourTypes = [];
  picker.nomsTries = [];
  picker.placeToTourType = new Map();
  picker.existingIds = new Set();
  picker.selectedIds = new Set();
  picker.aDeplacer = new Set();
  picker.recherche = '';
  picker.lassoActif = false;
  picker.afficherArchives = false;
  picker.archivesOuvertes = false;
  picker.carteCadree = false;
  picker.enCours = false;
  picker.root = null;
  picker.tourType = null;
}

function assurerNettoyageNavigationPicker() {
  if (navigationPickerEcoute) return;
  navigationPickerEcoute = true;
  window.addEventListener('prime:screen-change', () => {
    if (picker.actif && getState().screen !== SCREENS.TOURTYPE) {
      reinitialiserPicker();
    }
  });
}

function normaliserPointPicker(raw) {
  const lat = Number(raw?.lat);
  const lng = Number(raw?.lng ?? raw?.lon);
  const adresse = String(raw?.adresse ?? raw?.secondary ?? raw?.label ?? '').trim();
  const nom = String(raw?.nom ?? '').trim() || splitLabel(adresse)[0] || 'Point';
  return {
    id: String(raw?.id ?? ''),
    nom,
    adresse,
    enseigne: raw?.enseigne ? String(raw.enseigne) : '',
    type: raw?.type === 'boutique' ? 'boutique' : 'magasin',
    archive: Boolean(raw?.archive),
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };
}

function iconePinPicker({ couleurBord, selectionne, existant, anneauDeplacement = null }) {
  const node = el('div', {
    className: `tt-pick-pin${selectionne ? ' is-selected' : ''}${selectionne && anneauDeplacement ? ' is-moving' : ''}${existant ? ' is-existing' : ''}`,
    style: selectionne ? {} : { borderColor: couleurBord || '#AEAEB2' },
    attrs: { 'aria-hidden': 'true' },
  });
  if (selectionne && anneauDeplacement) {
    node.style.setProperty('--tt-move-ring', anneauDeplacement);
  }
  if (selectionne) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', '#FFFFFF');
    svg.setAttribute('stroke-width', '3.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M5 12.5l4.5 4.5L19 7.5');
    svg.append(path);
    node.append(svg);
  }
  return window.L.divIcon({
    html: node,
    className: '',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

function dessinerCartePicker() {
  const carte = getMapInstance();
  const calque = getTourTypePickerLayer();
  if (!carte || !calque || !window.L || !picker.actif) return;

  calque.clearLayers();
  const couleurCourante = couleurTournee(picker.tourType ?? '', picker.nomsTries);
  const coords = [];

  for (const point of picker.places) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) continue;
    if (point.archive) {
      if (!picker.afficherArchives) continue;
      const pinArch = el('div', { className: 'tt-pick-pin tt-pick-pin--archived', attrs: { 'aria-hidden': 'true' } });
      window.L.marker([point.lat, point.lng], {
        icon: window.L.divIcon({
          html: pinArch,
          className: '',
          iconSize: [12, 12],
          iconAnchor: [6, 6],
        }),
        zIndexOffset: 100,
        keyboard: false,
        interactive: false,
      }).addTo(calque);
      continue;
    }
    const ll = [point.lat, point.lng];
    coords.push(ll);

    const existant = picker.existingIds.has(point.id);
    const selectionne = picker.selectedIds.has(point.id);
    const autre = picker.placeToTourType.get(point.id) ?? null;
    const couleurBord = existant ? couleurCourante : (autre?.color ?? '#AEAEB2');
    const anneauDeplacement = (selectionne && picker.aDeplacer.has(point.id) && autre) ? autre.color : null;

    const marker = window.L.marker(ll, {
      icon: iconePinPicker({ couleurBord, selectionne, existant, anneauDeplacement }),
      zIndexOffset: selectionne ? 650 : (existant ? 350 : 500),
      keyboard: !existant,
      interactive: !existant,
    });
    if (!existant) {
      marker.on('click', () => {
        if (picker.selectedIds.has(point.id)) {
          picker.selectedIds.delete(point.id);
          picker.aDeplacer.delete(point.id);
          dessinerCartePicker();
          if (picker.root && picker.tourType) {
            rendreModeAjout(picker.root, picker.tourType);
          }
        } else {
          selectionnerPoints([point.id], { source: 'carte' });
        }
      });
    }
    marker.addTo(calque);
  }

  if (!picker.carteCadree && coords.length > 0 && picker.root) {
    picker.carteCadree = true;
    cadrerFenetreBureau(carte, coords, { fenetreEl: picker.root, animate: false });
  }
}

function mettreAJourAppartenancesPicker(tourTypes, tourType) {
  const nomsTries = tourTypes.map((t) => t.name);
  const cible = tourTypes.find((t) => String(t.id) === String(tourType.id));
  const existingIds = new Set((cible?.placeIds ?? tourType.placeIds ?? []).map((id) => String(id)));
  const placeToTourType = new Map();

  for (const tt of tourTypes) {
    if (String(tt.id) === String(tourType.id)) {
      for (const pid of tt.placeIds ?? []) existingIds.add(String(pid));
      continue;
    }
    const couleur = couleurTournee(tt, nomsTries);
    for (const pid of tt.placeIds ?? []) {
      placeToTourType.set(String(pid), { id: String(tt.id), name: tt.name, color: couleur });
    }
  }

  picker.tourTypes = tourTypes;
  picker.nomsTries = nomsTries;
  picker.existingIds = existingIds;
  picker.placeToTourType = placeToTourType;
}

async function ouvrirModeAjout(tourType, root) {
  picker.actif = true;
  picker.tourTypeId = tourType.id;
  picker.tourType = tourType;
  picker.root = root;
  picker.onglet = 'carte';
  picker.chargement = true;
  picker.erreur = null;
  picker.selectedIds = new Set();
  picker.aDeplacer = new Set();
  picker.recherche = '';
  picker.carteCadree = false;
  picker.enCours = false;
  rendreModeAjout(root, tourType);

  try {
    const [tourTypes, placesBrutes] = await Promise.all([
      getTourTypesAffichage(),
      getUtilisateur() !== null
        ? apiRequest('places.list', {}).then((r) => (Array.isArray(r?.places) ? r.places : []))
        : getPlaces(),
    ]);
    if (!picker.actif || String(picker.tourTypeId) !== String(tourType.id)) return;

    mettreAJourAppartenancesPicker(tourTypes, tourType);
    if (getUtilisateur() !== null) {
      void synchroniserCarnetLieux(placesBrutes).catch(() => undefined);
    }
    picker.places = placesBrutes.map(normaliserPointPicker).filter((p) => p.id !== '');
    picker.chargement = false;
    rendreModeAjout(root, tourType);
    dessinerCartePicker();
  } catch (err) {
    if (!picker.actif) return;
    picker.chargement = false;
    picker.erreur = err?.message || 'Impossible de charger les points.';
    rendreModeAjout(root, tourType);
  }
}

function fermerModeAjout(root, tourType) {
  reinitialiserPicker();
  void openTourTypeDetail(tourType.id);
}

function iconeLassoSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M7 22a5 5 0 0 1-2-4c0-2.5 2-4.5 5-4.5s6 1.5 8.5-.5c2.2-1.8 2.5-5.5 0-7.5-3-2.3-9-2-12.5 1-3 2.6-3.2 6.8-.5 9.2');
  const dot = document.createElementNS(SVG_NS, 'circle');
  dot.setAttribute('cx', '7');
  dot.setAttribute('cy', '18');
  dot.setAttribute('r', '2');
  svg.append(path, dot);
  return svg;
}

function libelleDansTournee(nom) {
  const n = String(nom ?? '').trim();
  return /^tourn/i.test(n) ? `dans la ${n}` : `dans « ${n} »`;
}

async function executerAjoutPoints(tourType, placeIds, root) {
  if (placeIds.length === 0 || picker.enCours) return;
  picker.enCours = true;
  rendreModeAjout(root, tourType);
  try {
    const result = await movePlacesToTourType(tourType, placeIds);
    const n = result.addedCount;
    const parts = [`${n} point${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} à ${tourType.name}`];
    if (result.warnings.length > 0) {
      const avertisNoms = new Set();
      for (const rem of result.removedFrom) {
        if (rem.future_dates?.length > 0) avertisNoms.add(rem.nom);
        else parts.push(`${rem.count} retiré${rem.count > 1 ? 's' : ''} de ${rem.nom}`);
      }
      parts.push(...result.warnings);
      void avertisNoms;
    } else {
      for (const rem of result.removedFrom) {
        parts.push(`${rem.count} retiré${rem.count > 1 ? 's' : ''} de ${rem.nom}`);
      }
    }
    reinitialiserPicker();
    await openTourTypeDetail(tourType.id);
    notifierBureau(parts.join(' · '));
  } catch (err) {
    picker.enCours = false;
    rendreModeAjout(root, tourType);
    notifierBureau(err?.message || 'Impossible d’ajouter ces points.', { ton: 'danger' });
  }
}

function libelleArticleTournee(nom) {
  const n = String(nom ?? '').trim();
  return /^tourn/i.test(n) ? `la ${n}` : `« ${n} »`;
}

function ouvrirFeuilleConflit(tourType, conflits, { onDecision } = {}) {
  nettoyerFeuilleConflit?.();
  document.querySelector('.lg-alert-backdrop')?.remove();

  const elementPrecedent = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const placeIdFocus = elementPrecedent?.dataset?.placeId ?? null;
  const estBoutonSubmit = elementPrecedent?.classList?.contains('tt-pick-submit') ?? false;

  const restaurerFocus = () => {
    if (elementPrecedent && elementPrecedent.isConnected) {
      elementPrecedent.focus({ preventScroll: true });
      return;
    }
    if (placeIdFocus && picker.root) {
      const cb = [...picker.root.querySelectorAll('.tt-pick-cb')]
        .find((elCb) => elCb.dataset?.placeId === placeIdFocus);
      if (cb) {
        cb.focus({ preventScroll: true });
        return;
      }
    }
    if (estBoutonSubmit) {
      picker.root?.querySelector('.tt-pick-submit')?.focus({ preventScroll: true });
    }
  };

  const decisionsGarder = () => new Map(conflits.map((c) => [c.place.id, 'garder']));
  const decisions = decisionsGarder();
  const estUnique = conflits.length === 1;
  let resultatEnvoye = false;
  let resultatFinal = null;

  const livrerDecision = (resultat) => {
    if (resultatEnvoye) return;
    resultatEnvoye = true;
    nettoyerFeuilleConflit = null;
    onDecision?.(resultat);
  };

  let alerte;

  if (estUnique) {
    const { place, autre } = conflits[0];
    const nomTour = String(autre.name ?? '').trim();
    const avecLa = /^tourn/i.test(nomTour);

    alerte = ouvrirAlerte({
      icone: 'warning',
      titre: [
        document.createTextNode(avecLa ? 'Ce point est déjà dans la ' : 'Ce point est déjà dans « '),
        el('i', { className: 'tt-alert__dot', style: { background: autre.color }, attrs: { 'aria-hidden': 'true' } }),
        document.createTextNode(avecLa ? nomTour : `${nomTour} »`),
      ],
      message: [
        el('span', {
          className: 'tt-alert__place',
          text: place.adresse ? `${place.nom} · ${place.adresse}` : place.nom,
        }),
        el('span', {
          className: 'tt-alert__hint',
          text: `Le déplacer le retirera de ${libelleArticleTournee(autre.name)}.`,
        }),
      ],
      boutons: [
        {
          libelle: 'Garder',
          role: 'cancel',
          ariaLabel: `Garder sur ${autre.name}`,
          onClick: () => {
            decisions.set(place.id, 'garder');
            resultatFinal = decisions;
          },
        },
        {
          libelle: 'Déplacer',
          role: 'default',
          ariaLabel: `Déplacer vers ${tourType.name}`,
          onClick: () => {
            decisions.set(place.id, 'deplacer');
            resultatFinal = decisions;
          },
        },
      ],
      restaurerFocus,
      onFermer: () => {
        livrerDecision(resultatFinal ?? decisionsGarder());
      },
    });
  } else {
    const segButtons = new Map();
    const majSegment = (placeId, choix) => {
      decisions.set(placeId, choix);
      const pair = segButtons.get(placeId);
      if (!pair) return;
      pair.seg.classList.toggle('is-move', choix === 'deplacer');
      pair.garder.classList.toggle('is-active', choix === 'garder');
      pair.garder.setAttribute('aria-pressed', String(choix === 'garder'));
      pair.deplacer.classList.toggle('is-active', choix === 'deplacer');
      pair.deplacer.setAttribute('aria-pressed', String(choix === 'deplacer'));
    };

    const liste = el('div', { className: 'tt-alert__list' });
    for (const { place, autre } of conflits) {
      const btnGarder = el('button', {
        className: 'tt-alert__seg-btn is-active',
        attrs: { type: 'button', 'aria-pressed': 'true' },
        text: 'Garder',
        on: { click: () => majSegment(place.id, 'garder') },
      });
      const btnDeplacer = el('button', {
        className: 'tt-alert__seg-btn',
        attrs: { type: 'button', 'aria-pressed': 'false' },
        text: 'Déplacer',
        on: { click: () => majSegment(place.id, 'deplacer') },
      });
      const seg = el('div', {
        className: 'tt-alert__seg',
        attrs: { role: 'group', 'aria-label': `Choix pour ${place.nom}` },
      }, [
        el('span', { className: 'tt-alert__seg-thumb', attrs: { 'aria-hidden': 'true' } }),
        btnGarder,
        btnDeplacer,
      ]);
      segButtons.set(place.id, { seg, garder: btnGarder, deplacer: btnDeplacer });

      liste.append(el('div', { className: 'tt-alert__row' }, [
        el('div', { className: 'tt-alert__info' }, [
          el('span', { className: 'tt-alert__name', text: place.nom }),
          el('span', { className: 'tt-alert__tour' }, [
            el('i', { className: 'tt-alert__tour-dot', style: { background: autre.color }, attrs: { 'aria-hidden': 'true' } }),
            document.createTextNode(autre.name),
          ]),
        ]),
        seg,
      ]));
    }

    const bulk = el('div', { className: 'tt-alert__bulk' }, [
      el('button', {
        className: 'tt-alert__link',
        attrs: { type: 'button' },
        text: 'Tout garder',
        on: {
          click: () => {
            for (const c of conflits) majSegment(c.place.id, 'garder');
          },
        },
      }),
      el('span', { className: 'tt-alert__sep', attrs: { 'aria-hidden': 'true' }, text: '·' }),
      el('button', {
        className: 'tt-alert__link',
        attrs: { type: 'button' },
        text: 'Tout déplacer',
        on: {
          click: () => {
            for (const c of conflits) majSegment(c.place.id, 'deplacer');
          },
        },
      }),
    ]);

    alerte = ouvrirAlerte({
      icone: 'warning',
      largeur: 360,
      actionsAlign: 'end',
      titre: conflits.length > 1 ? `${conflits.length} points sont déjà dans d'autres tournées` : "1 point est déjà dans une autre tournée",
      message: `Choisissez ceux à déplacer vers ${libelleArticleTournee(tourType.name)}. Les autres resteront dans leur tournée.`,
      corps: [liste, bulk],
      boutons: [
        {
          libelle: 'Annuler',
          role: 'cancel',
          onClick: () => {
            resultatFinal = decisionsGarder();
          },
        },
        {
          libelle: 'Valider',
          role: 'default',
          onClick: () => {
            resultatFinal = decisions;
          },
        },
      ],
      restaurerFocus,
      onFermer: () => {
        livrerDecision(resultatFinal ?? decisionsGarder());
      },
    });
  }

  nettoyerFeuilleConflit = () => {
    resultatEnvoye = true;
    nettoyerFeuilleConflit = null;
    alerte?.fermer(true);
  };
}

function appliquerDecisionsConflit(decisions) {
  for (const [id, choix] of decisions) {
    if (choix === 'deplacer') {
      picker.selectedIds.add(id);
      picker.aDeplacer.add(id);
    } else {
      picker.selectedIds.delete(id);
      picker.aDeplacer.delete(id);
    }
  }
}

function selectionnerPoints(ids, { source } = {}) {
  void source;
  if (!picker.actif || !picker.tourType) return;

  const byId = new Map(picker.places.map((p) => [p.id, p]));
  const libres = [];
  const conflits = [];
  for (const rawId of ids) {
    const id = String(rawId ?? '');
    if (!id || picker.existingIds.has(id) || picker.selectedIds.has(id)) continue;
    const autre = picker.placeToTourType.get(id);
    const place = byId.get(id);
    if (autre && place) {
      conflits.push({ place, autre });
    } else {
      libres.push(id);
    }
  }

  for (const id of libres) {
    picker.selectedIds.add(id);
  }

  if (conflits.length === 0) {
    if (libres.length > 0) {
      dessinerCartePicker();
      if (picker.root && picker.tourType) {
        rendreModeAjout(picker.root, picker.tourType);
      }
    }
    return;
  }

  if (libres.length > 0) {
    dessinerCartePicker();
    if (picker.root && picker.tourType) {
      rendreModeAjout(picker.root, picker.tourType);
    }
  }

  ouvrirFeuilleConflit(picker.tourType, conflits, {
    onDecision: (decisions) => {
      appliquerDecisionsConflit(decisions);
      dessinerCartePicker();
      if (picker.root && picker.tourType) {
        rendreModeAjout(picker.root, picker.tourType);
      }
    },
  });
}

async function validerSelectionPicker(tourType, root) {
  if (picker.enCours) return;
  const idsInitiaux = [...picker.selectedIds].filter((id) => !picker.existingIds.has(id));
  if (idsInitiaux.length === 0) return;

  picker.enCours = true;
  rendreModeAjout(root, tourType);

  try {
    if (getUtilisateur() !== null) {
      const frais = await chargerTourtypesEntreprise(true);
      if (!picker.actif || String(picker.tourTypeId) !== String(tourType.id)) return;
      if (Array.isArray(frais)) {
        mettreAJourAppartenancesPicker(frais, tourType);
      }
    }

    const idsActuels = [...picker.selectedIds].filter((id) => !picker.existingIds.has(id));
    const byId = new Map(picker.places.map((p) => [p.id, p]));
    const nouveauxConflits = [];
    for (const id of idsActuels) {
      if (picker.aDeplacer.has(id)) continue;
      const autre = picker.placeToTourType.get(id);
      const place = byId.get(id);
      if (autre && place) {
        nouveauxConflits.push({ place, autre });
      }
    }

    picker.enCours = false;

    if (nouveauxConflits.length > 0) {
      dessinerCartePicker();
      rendreModeAjout(root, tourType);
      ouvrirFeuilleConflit(tourType, nouveauxConflits, {
        onDecision: (decisions) => {
          appliquerDecisionsConflit(decisions);
          const idsFinaux = [...picker.selectedIds].filter((id) => !picker.existingIds.has(id));
          if (idsFinaux.length > 0) {
            void executerAjoutPoints(tourType, idsFinaux, root);
          } else {
            dessinerCartePicker();
            rendreModeAjout(root, tourType);
          }
        },
      });
      return;
    }

    if (idsActuels.length > 0) {
      await executerAjoutPoints(tourType, idsActuels, root);
    } else {
      dessinerCartePicker();
      rendreModeAjout(root, tourType);
    }
  } catch (err) {
    picker.enCours = false;
    rendreModeAjout(root, tourType);
    notifierBureau(err?.message || 'Impossible de vérifier les points.', { ton: 'danger' });
  }
}

function rendreModeAjout(root, tourType) {
  picker.root = root;
  picker.tourType = tourType;
  const ancienCorps = root.querySelector('.tt-pick-body');
  const defilement = ancienCorps ? ancienCorps.scrollTop : 0;
  const focusSearch = document.activeElement?.id === 'tt-pick-search';
  const focusPlaceId = document.activeElement?.classList?.contains('tt-pick-cb')
    ? document.activeElement.dataset?.placeId ?? null
    : null;

  clear(root);

  const couleur = couleurTournee(tourType, picker.nomsTries);
  const tb = el('div', { className: 'tb' }, [
    el('i', { className: 'dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
    el('span', { className: 'tb-title', text: 'Ajouter des points' }),
    el('span', { className: 'sub tt-tb-counts', text: tourType.name }),
  ]);

  const onglets = el('div', { className: 'tt-pick-tabs', attrs: { role: 'tablist', 'aria-label': 'Mode de sélection' } }, [
    el('button', {
      className: `tt-pick-tab${picker.onglet === 'carte' ? ' is-active' : ''}`,
      attrs: { type: 'button', role: 'tab', 'aria-selected': String(picker.onglet === 'carte') },
      text: 'Sur la carte',
      on: {
        click: () => {
          if (picker.onglet === 'carte') return;
          picker.onglet = 'carte';
          rendreModeAjout(root, tourType);
          dessinerCartePicker();
        },
      },
    }),
    el('button', {
      className: `tt-pick-tab${picker.onglet === 'liste' ? ' is-active' : ''}`,
      attrs: { type: 'button', role: 'tab', 'aria-selected': String(picker.onglet === 'liste') },
      text: 'Dans la liste',
      on: {
        click: () => {
          if (picker.onglet === 'liste') return;
          pickerLasso.desactiver({ silent: true });
          picker.lassoActif = false;
          picker.onglet = 'liste';
          rendreModeAjout(root, tourType);
        },
      },
    }),
  ]);

  const body = el('div', { className: 'win-body tt-pick-body' }, [onglets]);

  if (picker.chargement) {
    body.append(el('p', { className: 'tt-empty', text: 'Chargement des points…' }));
  } else if (picker.erreur) {
    body.append(el('p', { className: 'tt-empty', text: picker.erreur }));
  } else if (picker.onglet === 'carte') {
    const nbSel = picker.selectedIds.size;
    const barreCarte = el('div', { className: 'tt-pick-mapbar' }, [
      el('button', {
        className: `pill pg tt-pick-lasso${picker.lassoActif ? ' is-active' : ''}`,
        attrs: { type: 'button', 'aria-pressed': String(Boolean(picker.lassoActif)) },
        on: {
          click: () => {
            if (picker.lassoActif) pickerLasso.desactiver();
            else pickerLasso.activer();
          },
        },
      }, [
        iconeLassoSvg(),
        el('span', { text: picker.lassoActif ? 'Annuler le lasso' : 'Lasso' }),
      ]),
      el('button', {
        type: 'button',
        className: `lg-archived-filter${picker.afficherArchives ? ' is-active' : ''}`,
        attrs: { 'aria-pressed': String(Boolean(picker.afficherArchives)) },
        text: 'Afficher les archivés',
        on: {
          click: () => {
            picker.afficherArchives = !picker.afficherArchives;
            rendreModeAjout(root, tourType);
            dessinerCartePicker();
          },
        },
      }),
      el('span', {
        className: 'sub tt-pick-count',
        text: nbSel > 0 ? `${nbSel} sélectionné${nbSel > 1 ? 's' : ''}` : 'Aucun sélectionné',
      }),
      nbSel > 0
        ? el('button', {
          className: 'tt-conflict-link',
          attrs: { type: 'button' },
          text: 'Tout effacer',
          on: {
            click: () => {
              picker.selectedIds.clear();
              picker.aDeplacer.clear();
              dessinerCartePicker();
              rendreModeAjout(root, tourType);
            },
          },
        })
        : null,
    ]);
    body.append(
      barreCarte,
      el('div', { className: 'gc tt-pick-hint-card' }, [
        el('p', {
          className: 'tt-pick-hint',
          text: 'Touchez les points sur la carte ou tracez une zone avec le lasso pour les sélectionner.',
        }),
        el('div', { className: 'tt-pick-legend' }, [
          el('span', { className: 'tt-pick-legend__item' }, [
            el('i', { className: 'tt-pick-dot tt-pick-dot--free', attrs: { 'aria-hidden': 'true' } }),
            document.createTextNode('Sans tournée'),
          ]),
          el('span', { className: 'tt-pick-legend__item' }, [
            el('i', { className: 'tt-pick-dot tt-pick-dot--other', attrs: { 'aria-hidden': 'true' } }),
            document.createTextNode('Autre tournée'),
          ]),
          el('span', { className: 'tt-pick-legend__item' }, [
            el('i', { className: 'tt-pick-dot tt-pick-dot--sel', attrs: { 'aria-hidden': 'true' } }),
            document.createTextNode('Sélectionné'),
          ]),
        ]),
      ]),
    );
  } else {
    const inputRecherche = el('input', {
      className: 'tt-search__input',
      attrs: {
        type: 'search',
        id: 'tt-pick-search',
        placeholder: 'Nom, enseigne, adresse',
        'aria-label': 'Rechercher un point',
        value: picker.recherche,
      },
    });
    inputRecherche.value = picker.recherche;
    const zoneListe = el('div', { className: 'gc tt-pick-list' });

    const remplirListe = () => {
      clear(zoneListe);
      const q = picker.recherche.trim().toLowerCase();
      const filtres = picker.places.filter((p) => {
        if (q === '') return true;
        const autre = picker.placeToTourType.get(p.id)?.name ?? '';
        return [p.nom, p.enseigne, p.adresse, autre]
          .some((champ) => String(champ ?? '').toLowerCase().includes(q));
      });
      const actifs = filtres.filter((p) => !p.archive);
      const archives = filtres.filter((p) => Boolean(p.archive));
      if (actifs.length === 0 && archives.length === 0) {
        zoneListe.append(el('p', { className: 'tt-empty', text: 'Aucun point trouvé.' }));
        return;
      }
      if (actifs.length === 0) {
        zoneListe.append(el('p', { className: 'tt-empty', text: 'Aucun point actif trouvé.' }));
      }
      for (const p of actifs) {
        const existant = picker.existingIds.has(p.id);
        const selectionne = existant || picker.selectedIds.has(p.id);
        const autre = !existant ? (picker.placeToTourType.get(p.id) ?? null) : null;

        const cb = el('input', {
          className: 'rep-cb tt-pick-cb',
          attrs: {
            type: 'checkbox',
            'data-place-id': p.id,
            checked: selectionne ? 'checked' : null,
            disabled: existant ? 'disabled' : null,
            'aria-label': p.nom,
          },
        });
        cb.checked = selectionne;
        cb.disabled = existant;

        const subParts = [];
        if (p.adresse) subParts.push(el('span', { className: 'ell', text: p.adresse }));
        if (existant) {
          subParts.push(el('span', { className: 'tt-pick-badge-cur', text: 'Déjà dans cette tournée' }));
        } else if (autre && picker.aDeplacer.has(p.id)) {
          subParts.push(el('span', { className: 'tt-pick-badge-move' }, [
            document.createTextNode('Sera déplacé de '),
            el('i', { className: 'dot', style: { background: autre.color }, attrs: { 'aria-hidden': 'true' } }),
            document.createTextNode(autre.name),
          ]));
        } else if (autre) {
          subParts.push(el('span', { className: 'tt-pick-badge-other' }, [
            document.createTextNode('Actuellement : '),
            el('i', { className: 'dot', style: { background: autre.color }, attrs: { 'aria-hidden': 'true' } }),
            document.createTextNode(autre.name),
          ]));
        }

        const row = el('label', {
          className: `row tt-pick-row${existant ? ' is-existing' : ''}`,
        }, [
          cb,
          el('span', { className: 'tt-stop-body' }, [
            el('span', { className: 'ell tt-stop-name', text: p.nom }),
            subParts.length > 0 ? el('span', { className: 'sub tt-pick-sub' }, subParts) : null,
          ]),
        ]);

        if (!existant) {
          cb.addEventListener('change', () => {
            if (cb.checked) {
              selectionnerPoints([p.id], { source: 'liste' });
              if (!picker.selectedIds.has(p.id)) cb.checked = false;
            } else {
              picker.selectedIds.delete(p.id);
              picker.aDeplacer.delete(p.id);
              dessinerCartePicker();
              rendreModeAjout(root, tourType);
            }
          });
        }
        zoneListe.append(row);
      }

      const blocArchivesPicker = construireSectionArchives({
        archives,
        ouvert: picker.archivesOuvertes,
        onToggle: (o) => { picker.archivesOuvertes = o; },
        cardClassName: 'gc tt-pick-list',
        renderRow: (p) => {
          let rowArchive = null;
          rowArchive = el('div', { className: 'row tt-pick-row lg-place-archived lg-archived-row' }, [
            el('div', { className: 'lg-archived-row__head' }, [
              el('input', {
                className: 'rep-cb tt-pick-cb',
                attrs: { type: 'checkbox', disabled: 'disabled', 'aria-label': `${p.nom} (archivé)` },
              }),
              el('span', { className: 'tt-stop-body' }, [
                el('span', { className: 'ell tt-stop-name', text: p.nom }),
                p.adresse ? el('span', { className: 'sub ell tt-pick-sub', text: p.adresse }) : null,
              ]),
              el('span', { className: 'lg-badge-archived', text: 'Archivé' }),
            ]),
            creerActionsArchive({
              lieu: p,
              getRowEl: () => rowArchive,
              onReactive: () => {
                p.archive = false;
                dessinerCartePicker();
                remplirListe();
              },
              onSupprime: () => {
                picker.places = picker.places.filter((item) => String(item.id) !== String(p.id));
                dessinerCartePicker();
                remplirListe();
              },
            }),
          ]);
          return rowArchive;
        },
      });
      if (blocArchivesPicker) zoneListe.append(blocArchivesPicker);
    };

    inputRecherche.addEventListener('input', () => {
      picker.recherche = inputRecherche.value;
      remplirListe();
    });

    remplirListe();
    body.append(
      el('label', { className: 'tt-search', attrs: { for: 'tt-pick-search' } }, [
        el('span', { className: 'tt-pick-search-ic', attrs: { 'aria-hidden': 'true' } }, [icon('search', 16)]),
        inputRecherche,
      ]),
      zoneListe,
    );
  }

  const nbSelectionnes = picker.selectedIds.size;
  const foot = el('div', { className: 'tt-foot' }, [
    el('button', {
      className: 'pill pg',
      attrs: { type: 'button', disabled: picker.enCours ? 'disabled' : null },
      text: 'Annuler',
      on: { click: () => fermerModeAjout(root, tourType) },
    }),
    el('button', {
      className: 'pill pk tt-pick-submit',
      attrs: { type: 'button', disabled: (nbSelectionnes === 0 || picker.enCours) ? 'disabled' : null },
      text: picker.enCours
        ? 'Ajout…'
        : `Ajouter ${nbSelectionnes} point${nbSelectionnes > 1 ? 's' : ''}`,
      on: { click: () => validerSelectionPicker(tourType, root) },
    }),
  ]);

  root.append(tb, body, foot);
  if (defilement > 0) body.scrollTop = defilement;
  if (focusSearch) {
    const inp = root.querySelector('#tt-pick-search');
    if (inp) {
      inp.focus({ preventScroll: true });
      const len = inp.value.length;
      inp.setSelectionRange?.(len, len);
    }
  } else if (focusPlaceId && !document.querySelector('.tt-conflict-backdrop')) {
    const cb = [...root.querySelectorAll('.tt-pick-cb')]
      .find((elCb) => elCb.dataset?.placeId === focusPlaceId);
    cb?.focus({ preventScroll: true });
  }
}
