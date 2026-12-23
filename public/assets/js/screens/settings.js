// Écran Réglages (DESIGN §5.9). « Actualiser », « À propos » et « Lieux connus »
// sont actifs ; les autres lignes restent en place et explicitement désactivées.
import { clear, el, icon } from '../ui/dom.js';
import { sheetHandle, initSheet } from '../ui/sheet.js';
import { createStats } from '../ui/stats.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { creerControleSegmente, ouvrirPanneau } from '../ui/lg-panel.js';
import { ouvrirHeureDepart } from '../ui/lg-depart.js';
import { ouvrirRgpd } from './rgpd.js';
import { playIconFeedback } from '../ui/motion.js';
import { show } from '../ui/island.js';
import { showToast } from '../ui/toast.js';
import { lancerMiseAJourSilencieuse, openRefreshSheet } from '../refresh.js';
import { lireVersionServiceWorker } from '../pwa.js';
import { dayKey, listTours } from '../history-store.js';
import { exportRows, historyExportTable } from '../import-actions.js';
import { apiRequest, derniereSynchro, formaterErreurApi } from '../api.js';
import { getUtilisateur, getEntreprise, getApercu, getConfigLivraison, majEntrepriseReglages, apresDeconnexion, purgerDonneesLocales } from '../auth.js';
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
import { enregistrerEvenement, nombreEnAttente, synchroniser, viderCache } from '../sync-queue.js';
import { ouvrirProfilTransport, sectionLettreVoitureChauffeur } from '../ui/profil-transport.js';
import { estBureau } from '../liquid-glass.js';
import { formatHeure24, accord } from '../ui/format.js';
import { VERSION_APPLI } from '../version.js';
import { openInstallGuide } from '../install.js';
import {
  activerNotifications, desactiverNotifications, endpointPushActuel,
  etatPush, synchroniserAbonnementPush, testerNotificationPush,
} from '../push.js';
import { creerIndicateurActivite } from '../ui/lg-activity.js';
import { ouvrirPartage } from '../share.js';
import { isStandalone } from '../pwa.js';
import { initialesNom } from '../bureau-format.js';
import { activiteCourante, libelleTypePoint } from '../activite-config.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function creerSvg(viewBox, w, h, enfants, extra = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  svg.setAttribute('aria-hidden', 'true');
  for (const [k, v] of Object.entries(extra)) svg.setAttribute(k, v);
  for (const spec of enfants) {
    const node = document.createElementNS(SVG_NS, spec.tag);
    for (const [k, v] of Object.entries(spec.attrs)) node.setAttribute(k, v);
    svg.append(node);
  }
  return svg;
}

const svgLoupe = () => creerSvg('0 0 24 24', 14, 14, [
  { tag: 'circle', attrs: { cx: '11', cy: '11', r: '7' } },
  { tag: 'path', attrs: { d: 'M20 20l-3.5-3.5' } },
], { fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' });

const svgEffacer = () => creerSvg('0 0 24 24', 10, 10, [
  { tag: 'path', attrs: { d: 'M5 5l14 14M19 5L5 19' } },
], { fill: 'none', stroke: 'currentColor', 'stroke-width': '2.6', 'stroke-linecap': 'round' });

const svgMaison = () => creerSvg('0 0 24 24', 16, 16, [
  { tag: 'path', attrs: { d: 'M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z' } },
], { fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linejoin': 'round' });

const svgHorloge = () => creerSvg('0 0 24 24', 16, 16, [
  { tag: 'circle', attrs: { cx: '12', cy: '12', r: '8.5' } },
  { tag: 'path', attrs: { d: 'M12 7.5v4.8l3 1.8' } },
], { fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' });

const svgEtoile = (remplie = false) => creerSvg('0 0 24 24', 15, 15, [
  { tag: 'path', attrs: { d: 'M12 3.2l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.5l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z' } },
], remplie
  ? { fill: '#FF9F0A', stroke: '#FF9F0A', 'stroke-width': '1.6', 'stroke-linejoin': 'round' }
  : { fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linejoin': 'round' });

const svgCorbeille = () => creerSvg('0 0 24 24', 14, 14, [
  { tag: 'path', attrs: { d: 'M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M7 7l1 12a1.5 1.5 0 0 0 1.5 1.5h5A1.5 1.5 0 0 0 16 19l1-12' } },
], { fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });

const svgChevronDroit = () => creerSvg('0 0 10 16', 8, 13, [
  { tag: 'path', attrs: { d: 'M2 2l6 6-6 6' } },
], { fill: 'none', stroke: '#8E8E93', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });

const svgLieuVide = () => creerSvg('0 0 24 24', 40, 40, [
  { tag: 'path', attrs: { d: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11z' } },
  { tag: 'circle', attrs: { cx: '12', cy: '10', r: '2.5' } },
], { fill: 'none', stroke: '#8E8E93', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });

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

/** Libellé de l'état de la caméra (API Permissions ; absente sur certains iPhone). */
async function etatCameraTexte() {
  try {
    const etat = (await navigator.permissions.query({ name: 'camera' })).state;
    if (etat === 'granted') return 'Autorisée · aucune demande à chaque scan';
    if (etat === 'denied') return 'Bloquée · à réactiver dans les réglages du téléphone';
  } catch {
    // API indisponible : état inconnu.
  }
  return 'Touchez pour l’autoriser une fois pour tous les scans';
}

/** « Caméra du scanner » : déclenche la demande d'autorisation une seule fois, depuis les Réglages. */
function ligneCameraScanner() {
  const ligne = v11Row({
    glyph: 'camera', tone: 'dark', title: 'Caméra du scanner', detail: 'Vérification…', chevron: false,
    onActivate: async () => {
      let flux = null;
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('indisponible');
        flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        show({
          icon: 'check', tone: 'success', title: 'Caméra autorisée',
          detail: 'Choisissez « Autoriser » (pas « cette fois ») pour ne plus être sollicité', duration: 5000,
        });
      } catch (erreur) {
        const bloquee = erreur?.name === 'NotAllowedError' || erreur?.name === 'SecurityError';
        show({
          icon: 'warning', tone: 'error',
          title: bloquee ? 'Caméra bloquée' : 'Caméra indisponible',
          detail: bloquee ? 'Réglages du téléphone › Applis › cette appli › Autorisations › Appareil photo › Autoriser' : 'Aucune caméra utilisable',
          duration: 7000,
        });
      } finally {
        flux?.getTracks().forEach((piste) => piste.stop());
        void etatCameraTexte().then((texte) => {
          const sous = ligne.querySelector('.pl-vrow__sub');
          if (sous) sous.textContent = texte;
        });
      }
    },
  });
  void etatCameraTexte().then((texte) => {
    const sous = ligne.querySelector('.pl-vrow__sub');
    if (sous) sous.textContent = texte;
  });
  return ligne;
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
const ROLES = { chauffeur: 'Chauffeur', preparateur: 'Préparateur', dispatcher: 'Dispatcher', admin: 'Administrateur' };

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
  const heure = formatHeure24(moment);
  return `À jour · ${heure}`;
}

/** « Se déconnecter » : confirmation, auth.logout, écran Connexion. */
/** V1.2 M6 : résultat de la reprise (lieux, tournées types, tournées). */
function feuilleImportTelephone(resultat) {
  const rapproches = Number(resultat?.rapproches ?? 0);
  ouvrirPanneau({
    titre: 'Données importées',
    largeur: 360,
    construire(corps) {
      corps.append(createStats([
        { label: 'Lieux', value: String(resultat?.lieux ?? 0) },
        { label: 'Tournées types', value: String(resultat?.tourneesTypes ?? 0) },
        { label: 'Tournées', value: String(resultat?.tournees ?? 0) },
      ]));
      if (rapproches > 0) {
        corps.append(el('p', {
          className: 'lg-panel__hint',
          text: rapproches > 1
            ? `${rapproches} lieux déjà présents, rapprochés`
            : '1 lieu déjà présent, rapproché',
        }));
      }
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

export async function deconnexion() {
  const enAttente = await nombreEnAttente();
  const livAttente = await import('../livraison/envoi.js')
    .then((m) => m.nombreDonneesLivraisonEnAttente())
    .catch(() => ({ total: 0 }));
  const live = getState().liveTour;
  const tourneeEnCours = Boolean(live && ['in_progress', 'paused'].includes(live.status));

  const executerDeconnexion = async () => {
    const pushEndpoint = await endpointPushActuel().catch(() => null);
    await apiRequest('auth.logout', pushEndpoint ? { push_endpoint: pushEndpoint } : {}).catch(() => undefined);
    await viderCache().catch(() => undefined);
    // Audit SEC-06 : domicile, tournées, carnet, historique et file retirés de ce navigateur.
    await purgerDonneesLocales().catch(() => undefined);
    apresDeconnexion();
    // Mémoire de l'application repartie de zéro pour le compte suivant.
    globalThis.location?.reload();
  };

  if (livAttente.total > 0) {
    ouvrirAlerte({
      icone: 'warning',
      titre: 'Données en attente',
      message: 'Des données ne sont pas encore envoyées. Se déconnecter quand même ?',
      boutons: [
        { libelle: 'Annuler', role: 'cancel' },
        {
          libelle: 'Se déconnecter',
          role: 'destructive',
          onClick: async () => {
            await executerDeconnexion();
          },
        },
      ],
    });
    return;
  }

  const corps = [];
  if (enAttente > 0) {
    corps.push(el('p', {
      className: 'tt-alert__msg lg-alert__warn',
      text: enAttente > 1
        ? `${enAttente} actions de tournée ne sont pas encore envoyées. Elles le seront avant la déconnexion.`
        : '1 action de tournée n’est pas encore envoyée. Elle le sera avant la déconnexion.',
    }));
  }
  if (tourneeEnCours) {
    corps.push(el('p', {
      className: 'tt-alert__msg',
      text: 'Votre tournée en cours sera retirée de ce téléphone : les actions déjà envoyées restent enregistrées sur le serveur.',
    }));
  }

  ouvrirAlerte({
    icone: 'power',
    titre: 'Se déconnecter ?',
    message: 'Vous devrez saisir à nouveau votre e-mail et votre mot de passe.',
    corps: corps.length > 0 ? corps : null,
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: 'Se déconnecter',
        role: 'destructive',
        onClick: async ({ fermer, bouton }) => {
          if (enAttente > 0) {
            if (bouton) {
              bouton.disabled = true;
              const spinner = el('span', { className: 'lg-spinner', attrs: { 'aria-hidden': 'true' } });
              bouton.replaceChildren(spinner, document.createTextNode('Envoi…'));
            }
            await synchroniser();
            const reste = await nombreEnAttente();
            if (reste > 0) {
              fermer();
              ouvrirAlerte({
                icone: 'warning',
                titre: 'Pas de réseau',
                message: 'Si vous vous déconnectez maintenant, ces actions seront perdues.',
                boutons: [
                  { libelle: 'Annuler', role: 'cancel' },
                  {
                    libelle: 'Se déconnecter quand même',
                    role: 'destructive',
                    onClick: async () => {
                      await executerDeconnexion();
                    },
                  },
                ],
              });
              return false;
            }
          }
          if (bouton) bouton.disabled = true;
          await executerDeconnexion();
          fermer();
        },
      },
    ],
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
        onActivate: () => ouvrirRgpd(),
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

const VERSION = VERSION_APPLI;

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
  const pageTag = (document.body.dataset.assetVersion || '').trim();
  const versionTexte = pageTag ? `Version ${VERSION} (${pageTag})` : `Version ${VERSION}`;

  ouvrirPanneau({
    titre: 'À propos',
    largeur: 340,
    construire(corps, api) {
      const versionEl = el('p', { className: 'lg-about__ver', text: versionTexte });
      const entete = el('div', { className: 'lg-about__head' }, [
        el('img', {
          className: 'lg-about__icon',
          attrs: { src: 'assets/brand/prime-icon.svg', alt: 'Prime Logistics', width: '64', height: '64' },
        }),
        el('h3', { className: 'lg-about__name', text: 'Prime Logistics' }),
        versionEl,
        el('p', { className: 'lg-about__credit', text: 'Développé par Prime Vision Solutions · 2026' }),
      ]);

      void lireVersionServiceWorker().then((swInfo) => {
        if (!versionEl.isConnected || !swInfo?.assetVersion) return;
        if (pageTag && swInfo.assetVersion !== pageTag) {
          versionEl.textContent = `Version ${VERSION} (page ${pageTag} · cache ${swInfo.assetVersion}) · Mise à jour en cours…`;
          void lancerMiseAJourSilencieuse();
        } else {
          versionEl.textContent = `Version ${VERSION} (${swInfo.assetVersion})`;
        }
      });

      const ligne = (libelle, onClick) => el('button', {
        className: 'lg-panel__row',
        attrs: { type: 'button' },
        on: { click: onClick },
      }, [
        el('span', { text: libelle }),
        svgChevronDroit(),
      ]);

      const lignes = [
        ligne('Données et géolocalisation', () => {
          api.fermer(true);
          ouvrirRgpd();
        }),
        ligne('Partager l’application', () => {
          api.fermer(true);
          ouvrirPartage();
        }),
      ];

      if (!isStandalone()) {
        lignes.push(ligne('Installer sur l’écran d’accueil', () => {
          api.fermer(true);
          openInstallGuide();
        }));
      }

      corps.append(entete, el('div', { className: 'lg-panel__card' }, lignes));
      // V1.7 : CGV, confidentialité et mentions légales.
      void import('../forfait.js').then((m) => { const liens = m.liensLegaux(); if (liens) corps.append(liens); });
    },
  });
}

function environment() {
  return document.body.dataset.env === 'prod' ? 'prod' : 'dev';
}

/** Heure de départ habituelle, avec validation explicite du champ. */
function editDepartTime() {
  const settings = loadSettings(environment());
  ouvrirHeureDepart({
    titre: 'Heure de départ',
    valeur: settings.departTime,
    aide: 'Pré-remplit le champ Départ de l’accueil.',
    onValider: (heure) => {
      const next = saveSettings(environment(), { departTime: heure });
      setState({ settings: next, departAt: plannedDeparture(new Date(), next.departTime), tour: null });
      show({ icon: 'check', title: `Départ ${heure}`, duration: 3000 });
    },
  });
}

function synchroniserDomicileServeur(payload) {
  const user = getUtilisateur();
  if (!user || getApercu() !== null) return;
  void apiRequest('compte.domicile', payload).catch((err) => {
    const status = Number(err?.status) || 0;
    if (status === 0 || err?.code === 'NETWORK_ERROR' || status >= 500) {
      void enregistrerEvenement({ type: 'compte_domicile', tourId: 'compte', data: payload });
    }
  });
}

/** Domicile : enregistrement local immédiat puis synchronisation serveur et carnet en arrière-plan. */
function manageHome() {
  const current = loadSettings(environment()).home;
  let inputNode = null;
  let chosen = null;
  ouvrirPanneau({
    titre: 'Mon domicile',
    largeur: 420,
    action: {
      libelle: 'Enregistrer',
      role: 'default',
      onClick: async (api) => {
        let address = chosen;
        if (!address && inputNode && inputNode.value.trim().length >= 3) {
          try {
            const data = await apiRequest('resolve_address', {
              query: inputNode.value.trim(),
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
        const home = {
          label: String(address.full_label ?? address.label ?? 'Domicile').trim().slice(0, 200),
          lat: Number(address.lat),
          lng: Number(address.lng),
        };
        const ownerId = getUtilisateur()?.id ?? null;
        const next = saveSettings(environment(), { home, homeOwnerId: ownerId });
        setState({ settings: next });
        show({ icon: 'home', title: 'Domicile enregistré', duration: 3000 });
        api.fermer();

        synchroniserDomicileServeur(home);
        void rememberPlace({
          label: home.label,
          secondary: address.secondary ?? '',
          lat: home.lat,
          lng: home.lng,
          source: 'home',
          pinned: true,
        }).catch(() => {});
      },
    },
    construire(corps, api) {
      inputNode = el('input', {
        className: 'lg-panel__input',
        attrs: {
          type: 'search', id: 'home-address', placeholder: 'Adresse du domicile',
          value: current?.label ?? '',
        },
      });
      const suggestions = el('div', { className: 'autocomplete' });
      createAutocomplete(inputNode, suggestions, (suggestion) => {
        chosen = suggestion.free ? null : suggestion;
      }, getGeocodeBias);

      corps.append(
        el('p', { className: 'lg-panel__hint', text: 'Adresse de retour en fin de tournée, associée à votre compte.' }),
        inputNode,
        suggestions,
      );

      if (current) {
        corps.append(el('button', {
          className: 'lg-panel__btn-danger-txt',
          attrs: { type: 'button' },
          text: 'Supprimer le domicile',
          on: {
            click: () => {
              ouvrirAlerte({
                icone: 'trash',
                titre: 'Supprimer le domicile ?',
                message: 'Le retour à la maison ne sera plus proposé.',
                boutons: [
                  { libelle: 'Annuler', role: 'cancel' },
                  {
                    libelle: 'Supprimer',
                    role: 'destructive',
                    onClick: () => {
                      const next = saveSettings(environment(), { home: null, homeOwnerId: null });
                      setState({ settings: next });
                      show({ icon: 'home', title: 'Domicile supprimé', duration: 3000 });
                      api.fermer();
                      synchroniserDomicileServeur({ supprimer: true });
                    },
                  },
                ],
              });
            },
          },
        }));
      }
    },
  });
}

/** Gestion du carnet : recherche, filtre Tous/Favoris, épinglage et suppression. */
function managePlaces() {
  ouvrirPanneau({
    titre: 'Lieux connus',
    sousTitre: 'Chargement…',
    largeur: 460,
    construire(corps, api) {
      let tousLieux = [];
      let filtre = 'all';
      let requete = '';
      let ligneGlissee = null;

      const homeLabel = loadSettings(environment()).home?.label ?? '';
      const estDomicile = (p) => p.source === 'home' || (homeLabel !== '' && p.label === homeLabel);

      const searchInput = el('input', {
        className: 'lg-places-search__input',
        attrs: {
          type: 'search',
          placeholder: 'Rechercher un lieu ou une adresse',
          'aria-label': 'Rechercher un lieu connu',
        },
      });
      const clearBtn = el('button', {
        className: 'lg-places-search__clear',
        attrs: { type: 'button', 'aria-label': 'Effacer la recherche' },
        on: {
          click: () => {
            searchInput.value = '';
            requete = '';
            clearBtn.hidden = true;
            dessinerListe();
            searchInput.focus();
          },
        },
      }, [svgEffacer()]);
      clearBtn.hidden = true;

      const searchBar = el('div', { className: 'lg-places-search' }, [
        el('span', { className: 'lg-places-search__ico' }, [svgLoupe()]),
        searchInput,
        clearBtn,
      ]);

      const seg = creerControleSegmente({
        options: [
          { id: 'all', label: 'Tous' },
          { id: 'fav', label: 'Favoris' },
        ],
        valeur: 'all',
        ariaLabel: 'Filtrer les lieux connus',
        onChange: (val) => {
          filtre = val;
          dessinerListe();
        },
      });

      const noticeFallback = el('p', {
        className: 'lg-panel__hint',
        text: 'Stockage temporaire indisponible : ce carnet sera perdu au rechargement.',
      });
      noticeFallback.hidden = !isMemoryFallback();

      const listContainer = el('div', { className: 'lg-places-zone' });

      const fermerSwipeActif = (sauf = null) => {
        if (ligneGlissee && ligneGlissee !== sauf) {
          ligneGlissee.classList.remove('is-swiped');
          const main = ligneGlissee.querySelector('.lg-place-row__main');
          if (main) main.style.transform = '';
          ligneGlissee = null;
        }
      };

      const brancherSwipe = (row, main, nbActions) => {
        let startX = 0;
        let startY = 0;
        let dx = 0;
        let actifSwipe = false;
        const maxOffset = nbActions === 1 ? 42 : 76;

        main.addEventListener('pointerdown', (event) => {
          if (event.pointerType === 'mouse') return;
          fermerSwipeActif(row);
          startX = event.clientX;
          startY = event.clientY;
          dx = 0;
          actifSwipe = true;
          main.style.transition = 'none';
        });

        main.addEventListener('pointermove', (event) => {
          if (!actifSwipe) return;
          const diffX = event.clientX - startX;
          const diffY = Math.abs(event.clientY - startY);
          if (diffY > 18 && diffY > Math.abs(diffX)) {
            actifSwipe = false;
            main.style.transition = '';
            return;
          }
          if (diffX < -6) {
            dx = Math.max(-maxOffset - 12, diffX);
            main.style.transform = `translateX(${dx}px)`;
          }
        });

        const fin = () => {
          if (!actifSwipe) return;
          actifSwipe = false;
          main.style.transition = '';
          if (dx <= -32) {
            row.classList.add('is-swiped');
            main.style.transform = `translateX(-${maxOffset}px)`;
            ligneGlissee = row;
          } else {
            row.classList.remove('is-swiped');
            main.style.transform = '';
            if (ligneGlissee === row) ligneGlissee = null;
          }
        };
        main.addEventListener('pointerup', fin);
        main.addEventListener('pointercancel', fin);
      };

      const dessinerListe = () => {
        clear(listContainer);
        ligneGlissee = null;
        const q = requete.trim().toLowerCase();
        const nbFav = tousLieux.filter((p) => p.pinned === true).length;
        api.majSousTitre(`${tousLieux.length} lieu${tousLieux.length > 1 ? 'x' : ''} · ${nbFav} favori${nbFav > 1 ? 's' : ''}`);

        const visibles = tousLieux
          .filter((p) => (filtre === 'fav' ? p.pinned === true : true))
          .filter((p) => {
            if (!q) return true;
            const hay = `${p.nom ?? ''} ${p.label ?? ''} ${p.secondary ?? ''}`.toLowerCase();
            return hay.includes(q);
          })
          .sort((a, b) => Number(estDomicile(b)) - Number(estDomicile(a))
            || Number(b.pinned === true) - Number(a.pinned === true)
            || (b.useCount || 0) - (a.useCount || 0));

        if (visibles.length === 0) {
          listContainer.append(el('div', { className: 'lg-places-empty' }, [
            svgLieuVide(),
            el('p', {
              className: 'lg-places-empty__title',
              text: tousLieux.length === 0 ? 'Aucun lieu enregistré' : 'Aucun lieu trouvé',
            }),
            el('p', {
              className: 'lg-places-empty__sub',
              text: tousLieux.length === 0
                ? 'Les adresses de vos tournées s’ajoutent ici automatiquement.'
                : 'Essayez un autre mot-clé ou affichez tous les lieux.',
            }),
          ]));
          return;
        }

        const carte = el('div', { className: 'lg-panel__card' });
        for (const place of visibles) {
          const domicile = estDomicile(place);
          const [nomDefaut, villeDefaut] = splitLabel(place.label ?? '');
          const nom = place.nom || nomDefaut || place.label || 'Lieu';
          const adresse = place.secondary || villeDefaut || place.label || '';
          const fois = `${place.useCount || 1} fois`;
          const sousLigne = [adresse && adresse !== nom ? adresse : '', fois].filter(Boolean).join(' · ');

          const iconeGauche = domicile
            ? svgMaison()
            : (place.pinned === true ? svgEtoile(true) : svgHorloge());

          const btnPin = el('button', {
            className: `lg-place-act${place.pinned ? ' is-pinned' : ''}`,
            attrs: {
              type: 'button',
              'aria-label': place.pinned ? `Retirer ${nom} des favoris` : `Épingler ${nom} aux favoris`,
              'aria-pressed': String(place.pinned === true),
              title: place.pinned ? 'Retirer des favoris' : 'Épingler',
            },
            on: {
              click: async (event) => {
                event.stopPropagation();
                await putPlace({ ...place, pinned: place.pinned !== true });
                await recharger();
              },
            },
          }, [svgEtoile(place.pinned === true)]);

          const actions = [btnPin];
          if (!domicile) {
            actions.push(el('button', {
              className: 'lg-place-act lg-place-act--danger',
              attrs: {
                type: 'button',
                'aria-label': `Supprimer ${nom}`,
                title: 'Supprimer',
              },
              on: {
                click: (event) => {
                  event.stopPropagation();
                  ouvrirAlerte({
                    icone: 'trash',
                    titre: `Supprimer « ${nom} » des lieux connus ?`,
                    boutons: [
                      { libelle: 'Annuler', role: 'cancel' },
                      {
                        libelle: 'Supprimer',
                        role: 'destructive',
                        onClick: async () => {
                          await deletePlace(place.id);
                          await recharger();
                          show({ icon: 'check', title: 'Lieu supprimé', duration: 3000 });
                        },
                      },
                    ],
                  });
                },
              },
            }, [svgCorbeille()]));
          }

          const main = el('div', { className: 'lg-place-row__main' }, [
            el('span', { className: `lg-place-row__ico${place.pinned ? ' is-fav' : ''}` }, [iconeGauche]),
            el('div', { className: 'lg-place-row__copy' }, [
              el('span', { className: 'lg-place-row__name', text: nom }),
              el('span', { className: 'lg-place-row__sub', text: sousLigne }),
            ]),
          ]);

          const actionsWrap = el('div', { className: 'lg-place-row__actions' }, actions);
          const row = el('div', { className: 'lg-place-row' }, [actionsWrap, main]);
          main.append(actionsWrap.cloneNode(false)); // place desktop actions inside main, mobile behind
          // Reconstruire proprement : un seul conteneur d'actions dans la ligne (survol desktop + révélé mobile).
          main.lastChild.remove();
          row.replaceChildren(actionsWrap, main);
          main.addEventListener('click', () => {
            if (row.classList.contains('is-swiped')) fermerSwipeActif();
          });
          brancherSwipe(row, main, actions.length);
          carte.append(row);
        }
        listContainer.append(carte);

        const supprimables = tousLieux.filter((p) => !estDomicile(p));
        if (supprimables.length > 0 && !q && filtre === 'all') {
          listContainer.append(el('button', {
            className: 'lg-panel__btn-danger-txt',
            attrs: { type: 'button' },
            text: 'Tout effacer',
            on: {
              click: () => {
                ouvrirAlerte({
                  icone: 'trash',
                  titre: 'Effacer tous les lieux connus ?',
                  message: 'Les favoris et l’historique d’utilisation seront supprimés de ce téléphone.',
                  boutons: [
                    { libelle: 'Annuler', role: 'cancel' },
                    {
                      libelle: 'Tout effacer',
                      role: 'destructive',
                      onClick: async () => {
                        await clearPlaces();
                        await recharger();
                        show({ icon: 'check', title: 'Carnet effacé', duration: 3000 });
                      },
                    },
                  ],
                });
              },
            },
          }));
        }
      };

      const recharger = async () => {
        tousLieux = await getPlaces();
        dessinerListe();
      };

      searchInput.addEventListener('input', () => {
        requete = searchInput.value;
        clearBtn.hidden = requete === '';
        dessinerListe();
      });

      corps.append(searchBar, seg, noticeFallback, listContainer);
      void recharger();
    },
  });
}

/** Ligne « Prévisions » : nombre de tournées apprises, avec réinitialisation confirmée (Phase 11, point 3). */
function learningRow() {
  const learn = getState().learning ?? { tours: 0 };
  return row({
    label: 'Prévisions', detail: accord(learn.tours || 0, 'tournée apprise', 'tournées apprises'), glyph: 'sparkle',
    tone: 'green', active: false, badge: 'Bientôt',
  });
}

function resetLearning() {
  ouvrirAlerte({
    icone: 'warning',
    titre: 'Réinitialiser l’apprentissage ?',
    message: 'Les durées et facteurs appris à partir de vos tournées seront remis à zéro.',
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      {
        libelle: 'Réinitialiser',
        role: 'destructive',
        onClick: async () => {
          await putRecord('learning', { id: 'local', serviceSamples: [], legFactors: {}, tours: 0 });
          setState({ learning: { tours: 0 }, fitToken: getState().fitToken + 1 });
          show({ icon: 'check', title: 'Apprentissage réinitialisé', duration: 3000 });
        },
      },
    ],
  });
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
        .then((res) => {
          if (res?.reglages) majEntrepriseReglages(res.reglages);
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
  const estPreparateur = utilisateur?.role === 'preparateur';
  const groupeDuree = [
    !estChauffeur
      ? v11Row({
        glyph: 'basket', tone: 'blue', title: libelleTypePoint('magasin'), detail: 'Durée d’un arrêt',
        right: stepperControl(reglagesEntreprise?.dureeMagasinMin ?? settings.durationMagasin, changeDuration('durationMagasin'), libelleTypePoint('magasin')),
      })
      : v11Row({
        glyph: 'basket', tone: 'blue', title: `Durée · ${libelleTypePoint('magasin').toLowerCase()}`,
        detail: `${reglagesEntreprise?.dureeMagasinMin ?? settings.durationMagasin} min`, chevron: false,
      }),
    !estChauffeur
      ? v11Row({
        glyph: 'box', tone: 'dark', title: libelleTypePoint('boutique'), detail: 'Durée d’un arrêt',
        right: stepperControl(reglagesEntreprise?.dureeBoutiqueMin ?? settings.durationBoutique, changeDuration('durationBoutique'), libelleTypePoint('boutique')),
      })
      : v11Row({
        glyph: 'box', tone: 'dark', title: `Durée · ${libelleTypePoint('boutique').toLowerCase()}`,
        detail: `${reglagesEntreprise?.dureeBoutiqueMin ?? settings.durationBoutique} min`, chevron: false,
      }),
  ];

  const content = estPreparateur
    ? el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush pl-settings' }, [
      el('div', { className: 'pl-group ch-profil' }, [
        el('div', { className: 'pl-vrow settings-compte-row' }, [
          rondInitiales(utilisateur.nom),
          el('span', { className: 'pl-vrow__copy' }, [
            el('span', { className: 'pl-vrow__title', text: String(utilisateur.nom ?? '') }),
            el('span', { className: 'pl-vrow__sub', text: `${ROLES[utilisateur.role] ?? utilisateur.role} · ${utilisateur.email ?? ''}` }),
          ]),
        ]),
        v11Row({
          glyph: 'lock', tone: 'gray', title: 'Mot de passe', last: true,
          onActivate: () => openMotDePasseBureau(),
        }),
      ]),
      sectionTitle('Application'),
      el('div', { className: 'pl-group' }, [
        ...(!isStandalone()
          ? [settingRow({ glyph: 'downloadTray', tone: 'blue', label: 'Installer l’application', onActivate: () => openInstallGuide() })]
          : []),
        construireLignePushChauffeur(),
        settingRow({ glyph: 'info2', tone: 'gray', label: 'À propos', value: `Version ${VERSION}`, onActivate: openAbout }),
      ]),
      el('button', { attrs: { type: 'button' }, className: 'ch-logout', text: 'Se déconnecter', on: { click: () => void deconnexion() } }),
    ])
    : el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush pl-settings' }, [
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
      ...(!isStandalone()
        ? [settingRow({ glyph: 'downloadTray', tone: 'blue', label: 'Installer l’application', onActivate: () => openInstallGuide() })]
        : []),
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
    ...(estChauffeur ? sectionLettreVoitureChauffeur(sectionTitle, icon) : []),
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
      settingRow({ glyph: 'share', tone: 'cyan', label: 'Partager l’application', onActivate: () => ouvrirPartage() }),
      ligneCameraScanner(),
      ...(utilisateur !== null
        ? [
          construireLignePushChauffeur(),
          v11Row({ glyph: 'refresh2', tone: 'dark', title: 'Synchronisation', detail: sousLigneSynchronisation(), chevron: false }),
          v11Row({ glyph: 'lock', tone: 'gray', title: 'Données et géolocalisation', onActivate: () => ouvrirRgpd() }),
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
      ? el('button', { attrs: { type: 'button' }, className: 'ch-logout', text: 'Se déconnecter', on: { click: () => void deconnexion() } })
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

function dateIsoDecalage(jours = 0) {
  const d = new Date();
  d.setDate(d.getDate() + jours);
  return dayKey(d);
}

function bornesPeriode(periode, dateDu, dateAu) {
  if (periode === '7j') return [dateIsoDecalage(-6), dateIsoDecalage(0)];
  if (periode === '30j') return [dateIsoDecalage(-29), dateIsoDecalage(0)];
  if (periode === 'custom') return [dateDu || null, dateAu || null];
  return [null, null];
}

/** Export de l'historique : panneau Apple (période, dates libres, format CSV/Excel, aperçu). */
function exportHistory() {
  const estCompte = getUtilisateur() !== null;
  const estChauffeur = getUtilisateur()?.role === 'chauffeur';
  let chauffeurChoisi = null;
  let periode = '7j';
  let format = 'csv';
  let datesLibres = false;
  let dateDu = dateIsoDecalage(-6);
  let dateAu = dateIsoDecalage(0);
  let toursPretes = [];
  let requeteNum = 0;

  ouvrirPanneau({
    titre: 'Exporter l’historique',
    largeur: 400,
    action: {
      libelle: 'Exporter',
      role: 'default',
      desactive: true,
      onClick: async (api) => {
        if (toursPretes.length === 0) return;
        api.majAction({ chargement: true });
        try {
          const placesById = new Map((await getPlaces()).map((place) => [String(place.id), place]));
          const table = historyExportTable(toursPretes, placesById, { chauffeur: estCompte });
          const saved = await exportRows(format, table, `historique.${format}`);
          if (saved) {
            show({ icon: 'check', title: 'Historique exporté', duration: 3000 });
            api.fermer();
            return;
          }
        } catch (error) {
          showToast(error?.message ?? 'Export indisponible.');
        }
        api.majAction({ chargement: false, desactive: toursPretes.length === 0 });
      },
    },
    construire(corps, api) {
      if (estCompte && !estChauffeur) {
        const liste = el('div');
        corps.append(el('p', { className: 'lg-panel__label', text: 'Chauffeur' }), liste);
        void chargerChauffeursActifs().then((chauffeurs) => {
          liste.append(pucesGroup(
            [{ id: null, label: 'Tous' }, ...chauffeurs],
            null,
            (id) => {
              chauffeurChoisi = id;
              void actualiserApercu();
            },
            'Chauffeur',
          ));
        });
      }

      const inputDu = el('input', {
        className: 'lg-panel__input',
        attrs: { type: 'date', id: 'export-hist-du', value: dateDu, 'aria-label': 'Du' },
      });
      const inputAu = el('input', {
        className: 'lg-panel__input',
        attrs: { type: 'date', id: 'export-hist-au', value: dateAu, 'aria-label': 'Au' },
      });
      const blocDates = el('div', { className: 'lg-export-dates' }, [
        el('label', { className: 'lg-export-dates__field' }, [
          el('span', { text: 'Du' }),
          inputDu,
        ]),
        el('label', { className: 'lg-export-dates__field' }, [
          el('span', { text: 'Au' }),
          inputAu,
        ]),
      ]);
      blocDates.hidden = true;

      const segPeriode = creerControleSegmente({
        options: [
          { id: '7j', label: '7 jours' },
          { id: '30j', label: '30 jours' },
          { id: 'tout', label: 'Tout' },
        ],
        valeur: '7j',
        ariaLabel: 'Période à exporter',
        onChange: (val) => {
          periode = val;
          datesLibres = false;
          blocDates.hidden = true;
          btnDates.textContent = 'Choisir des dates';
          void actualiserApercu();
        },
      });

      const btnDates = el('button', {
        className: 'lg-export-dates-toggle',
        attrs: { type: 'button' },
        text: 'Choisir des dates',
        on: {
          click: () => {
            datesLibres = !datesLibres;
            blocDates.hidden = !datesLibres;
            if (datesLibres) {
              periode = 'custom';
              btnDates.textContent = 'Masquer les dates';
            } else {
              periode = '7j';
              segPeriode.majValeur('7j');
              btnDates.textContent = 'Choisir des dates';
            }
            void actualiserApercu();
          },
        },
      });

      inputDu.addEventListener('change', () => {
        dateDu = inputDu.value;
        void actualiserApercu();
      });
      inputAu.addEventListener('change', () => {
        dateAu = inputAu.value;
        void actualiserApercu();
      });

      const segFormat = creerControleSegmente({
        options: [
          { id: 'csv', label: 'CSV' },
          { id: 'xlsx', label: 'Excel' },
        ],
        valeur: 'csv',
        ariaLabel: 'Format d’export',
        onChange: (val) => { format = val; },
      });

      const apercu = el('p', { className: 'lg-panel__hint lg-export-apercu', text: 'Calcul en cours…' });

      const actualiserApercu = async () => {
        const num = ++requeteNum;
        apercu.textContent = 'Calcul en cours…';
        api.majAction({ desactive: true });
        const [depuis, jusquA] = bornesPeriode(periode, dateDu, dateAu);
        try {
          let tours = [];
          if (estCompte) {
            const data = await apiRequest('history.list', {
              chauffeur_id: chauffeurChoisi ?? undefined,
              depuis: depuis ?? undefined,
              jusqu_a: jusquA ?? undefined,
            });
            tours = (Array.isArray(data?.tours) ? data.tours : []).map((tour) => ({
              startedAt: tour.startedAt ?? tour.date,
              tourTypeName: tour.tourTypeName ?? '',
              chauffeur_nom: tour.chauffeur_nom ?? '',
              stops: tour.stops ?? [],
            }));
          } else {
            const toutes = await listTours();
            tours = toutes.filter((tour) => {
              const jour = dayKey(tour.startedAt ?? tour.createdAt);
              if (!jour) return false;
              if (depuis && jour < depuis) return false;
              if (jusquA && jour > jusquA) return false;
              return true;
            });
          }
          if (num !== requeteNum) return;
          toursPretes = tours;
          if (tours.length === 0) {
            apercu.textContent = 'Aucune tournée sur cette période.';
            api.majAction({ desactive: true });
          } else {
            apercu.textContent = tours.length === 1
              ? '1 tournée sera exportée.'
              : `${tours.length} tournées seront exportées.`;
            api.majAction({ desactive: false });
          }
        } catch (error) {
          if (num !== requeteNum) return;
          toursPretes = [];
          apercu.textContent = error?.message ?? 'Historique indisponible.';
          api.majAction({ desactive: true });
        }
      };

      corps.append(
        el('p', { className: 'lg-panel__label', text: 'Période' }),
        segPeriode,
        btnDates,
        blocDates,
        el('p', { className: 'lg-panel__label', text: 'Format' }),
        segFormat,
        apercu,
      );
      void actualiserApercu();
    },
  });
}

/* ------------------------------------------------------------------ Bureau V1.3 */

function svgReglage(markup) {
  const gabarit = document.createElement('template');
  gabarit.innerHTML = markup.trim();
  return gabarit.content.firstElementChild;
}

const SVG_RG_ENTREPRISE = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V5h9v15M13 10h7v10M2.5 20h19M7 9h3M7 13h3M16 14h1" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SVG_RG_DEPOT = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" fill="#fff"/></svg>';
const SVG_RG_NOTIF = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6zM10 19a2 2 0 0 0 4 0" fill="#fff"/></svg>';
const SVG_RG_HORLOGE = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="#fff" stroke-width="2.2"/><path d="M12 7v5l3 2" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>';
const SVG_RG_CADENAS = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2.5" fill="#fff"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="#fff" stroke-width="2.2"/></svg>';
const SVG_RG_INFO = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="#fff" stroke-width="2.2"/><path d="M12 11v6M12 7.5v.5" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
const SVG_RG_PARTAGER = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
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

function openDepotBureau({ depotLabel, settings }) {
  ouvrirPanneau({
    titre: 'Dépôt',
    largeur: 400,
    construire(corps, api) {
      const retourLigne = el('div', { className: 'lg-panel__row' }, [
        el('div', {}, [
          el('div', { text: 'Retour au dépôt' }),
          el('div', { className: 'lg-panel__hint', style: { margin: '2px 0 0' }, text: 'Fin de tournée au dépôt par défaut' }),
        ]),
        switchControl(settings.returnToDepot !== false, (on) => {
          const next = saveSettings(environment(), { returnToDepot: on });
          setState({ settings: next, tour: null });
          apiRequest('settings.company.save', { retour_depot_defaut: on })
            .then((res) => {
              if (res?.reglages) majEntrepriseReglages(res.reglages);
            })
            .catch(() => undefined);
        }, 'Retour au dépôt'),
      ]);
      corps.append(
        el('p', { className: 'lg-panel__hint', text: depotLabel || 'Aucun dépôt enregistré.' }),
        el('div', { className: 'lg-panel__card' }, [retourLigne]),
        el('button', {
          className: 'lg-panel__btn-sec',
          attrs: { type: 'button' },
          text: 'Modifier l’adresse du dépôt',
          on: {
            click: () => {
              api.fermer();
              window.setTimeout(() => openDepotAdresseBureau({ depotLabel }), 180);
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
  ouvrirPanneau({
    titre: 'Adresse du dépôt',
    largeur: 440,
    action: {
      libelle: 'Enregistrer',
      role: 'default',
      desactive: true,
      onClick: async (api) => {
        if (!choix) return;
        api.majAction({ chargement: true });
        try {
          const res = await apiRequest('settings.company.save', { depot_label: choix.label, depot_lat: choix.lat, depot_lng: choix.lng });
          if (res?.reglages) majEntrepriseReglages(res.reglages);
          setState({ fitToken: getState().fitToken + 1 });
          api.fermer();
          showToast('Adresse du dépôt enregistrée');
        } catch (err) {
          api.majAction({ chargement: false, desactive: false });
          showToast(err?.message ?? 'Enregistrement impossible.');
        }
      },
    },
    construire(corps, api) {
      const input = el('input', {
        className: 'lg-panel__input',
        attrs: {
          id: 'depot-adresse-bureau', type: 'search', maxlength: '220', autocomplete: 'off',
          placeholder: 'Numéro, rue, ville', value: depotLabel || '', 'aria-label': 'Adresse du dépôt',
        },
      });
      const liste = el('div', { className: 'lg-pop-results', attrs: { role: 'listbox', 'aria-label': 'Adresses proposées' } });
      liste.hidden = true;

      const choisir = (item, bouton) => {
        choix = {
          label: String(item.full_label || item.label || input.value.trim()),
          lat: Number(item.lat),
          lng: Number(item.lng ?? item.lon),
        };
        input.value = choix.label;
        for (const b of liste.querySelectorAll('.lg-pop-result')) b.setAttribute('aria-selected', b === bouton ? 'true' : 'false');
        api.majAction({ desactive: !(Number.isFinite(choix.lat) && Number.isFinite(choix.lng)) });
      };

      input.addEventListener('input', () => {
        choix = null;
        api.majAction({ desactive: true });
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
                className: 'lg-pop-result',
                attrs: { type: 'button', role: 'option', 'aria-selected': 'false' },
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

      corps.append(
        el('p', { className: 'lg-panel__hint', text: 'Point de départ et de retour des tournées de l’entreprise.' }),
        input,
        liste,
      );
      window.setTimeout(() => input.select(), 50);
    },
  });
}

/** Popup « Changer le mot de passe » (bureau) : actuel, nouveau (10 caractères min.), confirmation. */
function openMotDePasseBureau() {
  let enCours = false;
  let actuel = null;
  let nouveau = null;
  let confirmation = null;
  let erreur = null;
  const montrer = (texte) => {
    if (!erreur) return;
    erreur.textContent = texte;
    erreur.hidden = false;
  };

  ouvrirPanneau({
    titre: 'Changer le mot de passe',
    sousTitre: 'Au moins 10 caractères.',
    largeur: 400,
    action: {
      libelle: 'Enregistrer',
      role: 'default',
      desactive: true,
      onClick: async (api) => {
        if (enCours || !actuel || !nouveau || !confirmation) return;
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
        api.majAction({ chargement: true });
        try {
          await apiRequest('auth.password', { current: actuel.input.value, password: nouveau.input.value });
          api.fermer();
          showToast('Mot de passe modifié');
        } catch (error) {
          if (error?.code === 'PASSWORD_REFUSED' || error?.status === 403) {
            montrer('Mot de passe actuel incorrect.');
            actuel.input.focus();
            actuel.input.select();
          } else {
            montrer(typeof error?.message === 'string' && error.message !== '' ? error.message : 'Pas de réseau. Réessayez.');
          }
          api.majAction({ chargement: false, desactive: false });
        } finally {
          enCours = false;
        }
      },
    },
    construire(corps, api) {
      const champ = (id, label, autocomplete) => {
        const input = el('input', {
          className: 'lg-panel__input',
          attrs: { id, type: 'password', autocomplete, maxlength: '200' },
        });
        return {
          input,
          bloc: el('div', { className: 'lg-pop-field' }, [
            el('label', { className: 'lg-panel__label', attrs: { for: id }, text: label }),
            input,
          ]),
        };
      };
      actuel = champ('mdp-actuel-bureau', 'Mot de passe actuel', 'current-password');
      nouveau = champ('mdp-nouveau-bureau', 'Nouveau mot de passe', 'new-password');
      confirmation = champ('mdp-confirmation-bureau', 'Confirmer le nouveau mot de passe', 'new-password');
      erreur = el('p', { className: 'lg-panel__error', attrs: { role: 'alert' } });
      erreur.hidden = true;

      const maj = () => {
        const vide = actuel.input.value === '' || nouveau.input.value === '' || confirmation.input.value === '';
        api.majAction({ desactive: enCours || vide });
      };
      for (const c of [actuel, nouveau, confirmation]) {
        c.input.addEventListener('input', () => {
          erreur.hidden = true;
          maj();
        });
      }

      corps.append(actuel.bloc, nouveau.bloc, confirmation.bloc, erreur);
    },
  });
}

function libelleAutorisationPush(etat) {
  if (!etat?.disponible || etat?.iosNonInstalle) return 'Non disponible (installez l’application)';
  if (etat.permission === 'granted') return 'Accordée';
  if (etat.permission === 'denied') return 'Refusée';
  return 'Pas encore demandée';
}

function construireBlocEtatEtTestPush() {
  const valAuth = el('span', { className: 'lg-push-row__val', text: 'Vérification…' });
  const valAbo = el('span', { className: 'lg-push-row__val', text: '…' });
  const valServeur = el('span', { className: 'lg-push-row__val', text: '…' });

  const sectionCap = el('p', { className: 'lg-panel__cap cap', text: 'ÉTAT' });
  const carteEtat = el('div', { className: 'lg-panel__card gc' }, [
    el('div', { className: 'lg-panel__row row' }, [
      el('span', { className: 'lg-push-row__lbl', text: 'Autorisation' }),
      valAuth,
    ]),
    el('div', { className: 'lg-panel__row row' }, [
      el('span', { className: 'lg-push-row__lbl', text: 'Abonnement de ce téléphone' }),
      valAbo,
    ]),
    el('div', { className: 'lg-panel__row row' }, [
      el('span', { className: 'lg-push-row__lbl', text: 'Serveur' }),
      valServeur,
    ]),
  ]);

  const majEtat = (etat) => {
    valAuth.textContent = libelleAutorisationPush(etat);
    valAbo.textContent = etat?.abonne ? 'Actif' : 'Absent';
    valServeur.textContent = etat?.enabled ? 'Prêt' : 'Non configuré';
  };

  let enCours = false;
  const btnTest = el('button', {
    type: 'button',
    className: 'pill pg lg-push-test-btn',
    text: 'Envoyer une notification de test',
    on: {
      click: async () => {
        if (enCours) return;
        enCours = true;
        btnTest.disabled = true;
        btnTest.replaceChildren(
          creerIndicateurActivite({ taille: 16 }),
          document.createTextNode(' Envoi du test…'),
        );
        try {
          const res = await testerNotificationPush();
          ouvrirAlerte({
            icone: res.ok ? 'bell' : 'warning',
            titre: 'Notification de test',
            message: res.message,
            boutons: [{ libelle: 'OK', role: 'default' }],
          });
        } catch (err) {
          ouvrirAlerte({
            icone: 'warning',
            titre: 'Notification de test',
            message: formaterErreurApi(err),
            boutons: [{ libelle: 'OK', role: 'default' }],
          });
        } finally {
          enCours = false;
          btnTest.disabled = false;
          btnTest.textContent = 'Envoyer une notification de test';
          void etatPush().then(majEtat);
        }
      },
    },
  });

  return { sectionCap, carteEtat, btnTest, majEtat };
}

function construireSwitchPushPanneau(onMajEtat, echecsPref = null) {
  const pushRow = el('div', { className: 'lg-panel__row' });
  const pushHint = el('span', { className: 'lg-panel__hint', text: 'Vérification…' });
  const pushTitle = el('div', { className: 'pl-vrow__copy' }, [
    el('span', { text: 'Recevoir les notifications sur ce téléphone' }),
    pushHint,
  ]);
  const pushSwitch = switchControl(false, async (on) => {
    pushSwitch.disabled = true;
    if (on) {
      const opts = echecsPref === null ? {} : { echecs: echecsPref() };
      const res = await activerNotifications(opts);
      pushSwitch.classList.toggle('is-on', res.ok);
      pushSwitch.setAttribute('aria-checked', String(res.ok));
      if (res.reason === 'denied') {
        pushHint.textContent = 'Refusées dans les réglages du téléphone';
        pushSwitch.style.opacity = '0.45';
        void etatPush().then((et) => onMajEtat?.(et));
        return;
      }
      pushHint.textContent = res.ok ? 'Activées sur cet appareil' : 'Désactivées';
    } else {
      await desactiverNotifications();
      pushHint.textContent = 'Désactivées';
    }
    pushSwitch.disabled = false;
    void etatPush().then((et) => onMajEtat?.(et));
  }, 'Recevoir les notifications sur ce téléphone');
  pushRow.append(pushTitle, pushSwitch);

  void etatPush().then((etat) => {
    onMajEtat?.(etat);
    if (etat.iosNonInstalle) {
      pushHint.textContent = 'Installez l’application pour recevoir les notifications';
      const aide = el('button', {
        type: 'button',
        className: 'pl-link pl-link--inline',
        text: 'Installer',
        on: { click: () => openInstallGuide() },
      });
      pushRow.replaceChildren(pushTitle, aide);
      return;
    }
    if (etat.permission === 'denied') {
      pushHint.textContent = 'Refusées dans les réglages du téléphone';
      pushSwitch.disabled = true;
      pushSwitch.style.opacity = '0.45';
      return;
    }
    if (!etat.disponible || !etat.enabled) {
      pushHint.textContent = !etat.disponible ? 'Indisponibles sur ce navigateur' : 'Non activées sur le serveur';
      pushSwitch.disabled = true;
      pushSwitch.style.opacity = '0.45';
      return;
    }
    pushHint.textContent = etat.abonne ? 'Activées sur cet appareil' : 'Désactivées';
    pushSwitch.classList.toggle('is-on', etat.abonne);
    pushSwitch.setAttribute('aria-checked', String(etat.abonne));
  });

  return pushRow;
}

function openNotificationsChauffeur(onFermer) {
  ouvrirPanneau({
    titre: 'Notifications',
    largeur: 400,
    onFermer,
    construire(corps) {
      const blocEtat = construireBlocEtatEtTestPush();
      const pushRow = construireSwitchPushPanneau((et) => blocEtat.majEtat(et));
      corps.append(
        el('p', { className: 'lg-panel__hint', text: 'Soyez prévenu dès qu’une tournée est planifiée ou modifiée.' }),
        el('div', { className: 'lg-panel__card' }, [pushRow]),
        blocEtat.sectionCap,
        blocEtat.carteEtat,
        blocEtat.btnTest,
      );
    },
  });
}

function construireLignePushChauffeur() {
  const row = v11Row({
    glyph: 'bell',
    tone: 'red',
    title: 'Notifications',
    detail: 'Vérification…',
    chevron: true,
    onActivate: () => openNotificationsChauffeur(() => { void actualiserResume(); }),
  });
  const detailNode = row.querySelector('.pl-vrow__sub');
  const actualiserResume = async () => {
    const etat = await etatPush();
    if (!detailNode) return;
    if (etat.iosNonInstalle) detailNode.textContent = 'Installez l’application pour recevoir les notifications';
    else if (etat.permission === 'denied') detailNode.textContent = 'Refusées dans les réglages du téléphone';
    else if (!etat.disponible) detailNode.textContent = 'Indisponibles sur ce navigateur';
    else if (!etat.enabled) detailNode.textContent = 'Non configurées sur le serveur';
    else detailNode.textContent = etat.abonne ? 'Activées sur cet appareil' : 'Désactivées';
  };
  void actualiserResume();
  return row;
}

function openNotificationsBureau() {
  const courant = loadSettings(environment());
  ouvrirPanneau({
    titre: 'Notifications',
    largeur: 400,
    construire(corps) {
      const blocEtat = construireBlocEtatEtTestPush();
      const pushRow = construireSwitchPushPanneau(
        (et) => blocEtat.majEtat(et),
        () => loadSettings(environment()).notifEchecs !== false,
      );

      const grp = el('div', { className: 'lg-panel__card' }, [
        pushRow,
        el('div', { className: 'lg-panel__row' }, [
          el('span', { text: 'Échecs de livraison' }),
          switchControl(courant.notifEchecs !== false, (on) => {
            const next = saveSettings(environment(), { notifEchecs: on });
            setState({ settings: next });
            void synchroniserAbonnementPush({ echecs: on, forcer: true });
          }, 'Notifications d’échecs'),
        ]),
        el('div', { className: 'lg-panel__row' }, [
          el('span', { text: 'Retards signalés' }),
          switchControl(courant.notifRetards !== false, (on) => {
            const next = saveSettings(environment(), { notifRetards: on });
            setState({ settings: next });
          }, 'Notifications de retards'),
        ]),
      ]);
      corps.append(
        el('p', { className: 'lg-panel__hint', text: 'Alertes affichées sur cet appareil et notifications push.' }),
        grp,
        blocEtat.sectionCap,
        blocEtat.carteEtat,
        blocEtat.btnTest,
      );
    },
  });
}

function formaterDateDiagnostic(isoDate) {
  if (!isoDate) return 'Jamais envoyé';
  const d = new Date(String(isoDate).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(isoDate);
  return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function ligneControleDiagnostic(libelle, ok) {
  return el('div', { className: 'lg-panel__row row' }, [
    el('span', { className: 'lg-push-row__lbl', text: libelle }),
    el('span', {
      className: `lg-diag-mark ${ok ? 'is-ok' : 'is-ko'}`,
      text: ok ? '✓' : '✕',
      attrs: { 'aria-label': ok ? 'OK' : 'Échec' },
    }),
  ]);
}

function openDiagnosticPushAdmin() {
  ouvrirPanneau({
    titre: 'Diagnostic des notifications',
    largeur: 440,
    construire(corps) {
      const chargement = el('div', { className: 'lg-diag-loading' }, [
        creerIndicateurActivite({ taille: 20 }),
        el('span', { text: 'Vérification du serveur…' }),
      ]);
      corps.append(chargement);

      void apiRequest('push.diagnostic', {}).then((diag) => {
        corps.replaceChildren();
        const cfg = diag?.config ?? {};
        const controles = el('div', { className: 'lg-panel__card gc' }, [
          ligneControleDiagnostic('Configuration activée', Boolean(cfg.enabled)),
          ligneControleDiagnostic('Clé publique VAPID valide', Boolean(cfg.cle_publique_valide)),
          ligneControleDiagnostic('Clé privée VAPID valide', Boolean(cfg.cle_privee_valide)),
          ligneControleDiagnostic('OpenSSL P-256 disponible', Boolean(diag?.openssl_ec)),
          ligneControleDiagnostic('Client cURL disponible', Boolean(diag?.curl)),
          ligneControleDiagnostic('Envoi en arrière-plan (fastcgi)', Boolean(diag?.fastcgi_finish_request)),
          el('div', { className: 'lg-panel__row row' }, [
            el('span', { className: 'lg-push-row__lbl', text: 'Expéditeur VAPID' }),
            el('span', { className: 'lg-push-row__val ell', text: String(cfg.subject || '—') }),
          ]),
        ]);

        const listeAbos = Array.isArray(diag?.abonnements) ? diag.abonnements : [];
        const carteAbos = el('div', { className: 'lg-panel__card gc' });
        if (listeAbos.length === 0) {
          carteAbos.append(el('div', { className: 'lg-panel__row row' }, [
            el('span', { className: 'lg-push-row__val', text: 'Aucun appareil abonné' }),
          ]));
        } else {
          for (const abo of listeAbos) {
            const nb = Number(abo.nombre ?? 0);
            const domaines = Array.isArray(abo.appareils)
              ? [...new Set(abo.appareils.map((a) => a.domaine).filter(Boolean))].join(', ')
              : '';
            carteAbos.append(el('div', { className: 'lg-panel__row row' }, [
              el('div', { className: 'pl-vrow__copy' }, [
                el('span', { className: 'lg-push-row__lbl', text: String(abo.nom || 'Utilisateur') }),
                el('span', {
                  className: 'lg-panel__hint',
                  style: { margin: '2px 0 0' },
                  text: `Dernier succès : ${formaterDateDiagnostic(abo.vu_le)}${domaines ? ` · ${domaines}` : ''}`,
                }),
              ]),
              el('span', {
                className: 'lg-push-row__val num',
                text: `${nb} appareil${nb > 1 ? 's' : ''}`,
              }),
            ]));
          }
        }

        corps.append(
          el('p', { className: 'lg-panel__cap cap', text: 'CONTRÔLES SERVEUR' }),
          controles,
          el('p', { className: 'lg-panel__cap cap', text: 'UTILISATEURS ABONNÉS' }),
          carteAbos,
        );
      }).catch((err) => {
        corps.replaceChildren(
          el('p', { className: 'lg-panel__error', text: formaterErreurApi(err) }),
        );
      });
    },
  });
}

function editDepartTimeBureau(departActuel) {
  ouvrirHeureDepart({
    titre: 'Heure de départ',
    valeur: departActuel,
    aide: 'Heure proposée par défaut pour les tournées de l’entreprise.',
    onValider: (heure) => {
      const next = saveSettings(environment(), { departTime: heure });
      setState({ settings: next, departAt: plannedDeparture(new Date(), next.departTime), tour: null });
      apiRequest('settings.company.save', { heure_depart_habituelle: heure })
        .then((res) => {
          if (res?.reglages) majEntrepriseReglages(res.reglages);
        })
        .catch(() => undefined);
    },
  });
}

function ligneReglageBureau({ svg, ton, titre, valeur = '', disabled = false, onClick }) {
  return el('button', {
    type: 'button',
    className: 'row',
    style: disabled ? { opacity: '.45', cursor: 'default' } : undefined,
    attrs: disabled ? { disabled: 'disabled', 'aria-disabled': 'true' } : {},
    on: disabled ? {} : { click: onClick },
  }, [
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
    // V1.7 : données de l'entreprise, première ligne, administrateur seul.
    ...(utilisateur?.role === 'admin' && getApercu() === null
      ? [el('div', { className: 'gc' }, [ligneReglageBureau({
        svg: SVG_RG_ENTREPRISE,
        ton: 'gris',
        titre: 'Entreprise',
        valeur: String(entreprise?.nom ?? ''),
        onClick: () => void import('../forfait.js').then((m) => m.ouvrirEntreprise()),
      })])]
      : []),
    el('div', { className: 'gc' }, [
      ...(!isStandalone()
        ? [ligneReglageBureau({
          svg: SVG_RG_EXPORT,
          ton: 'depart',
          titre: 'Installer l’application',
          onClick: () => openInstallGuide(),
        })]
        : []),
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
      ...(utilisateur?.role === 'admin'
        ? [ligneReglageBureau({
          svg: SVG_RG_NOTIF,
          ton: 'notif',
          titre: 'Diagnostic des notifications',
          onClick: () => openDiagnosticPushAdmin(),
        })]
        : []),
      ligneReglageBureau({
        svg: SVG_RG_HORLOGE,
        ton: 'depart',
        titre: 'Heure de départ habituelle',
        valeur: departActuel,
        onClick: () => editDepartTimeBureau(departActuel),
      }),
      ligneReglageBureau({
        svg: SVG_RG_DEPOT,
        ton: 'export',
        titre: 'Lettre de voiture · valeurs communes',
        valeur: 'Transporteur et expéditeur',
        onClick: () => { void ouvrirProfilTransport({ commun: true }); },
      }),
    ]),
    ...(utilisateur?.role === 'admin'
      ? (() => {
        const cfgLiv = getConfigLivraison();
        const activiteChoisie = Boolean(cfgLiv?.activite) && cfgLiv.activite !== 'depose';
        return [
          el('p', { className: 'cap', style: { margin: '10px 4px -4px' }, text: 'LIVRAISON' }),
          el('div', { className: 'gc' }, [
            ligneReglageBureau({
              svg: SVG_RG_DEPOT,
              ton: 'export',
              titre: 'Type d’activité',
              valeur: activiteChoisie ? activiteCourante().nom : 'À choisir',
              onClick: () => setState({ screen: SCREENS.ACTIVITE }),
            }),
            ligneReglageBureau({
              svg: SVG_RG_HORLOGE,
              ton: 'gris',
              titre: 'Paramètres de livraison',
              disabled: !activiteChoisie,
              onClick: () => setState({ screen: SCREENS.PARAMETRES_LIVRAISON }),
            }),
          ]),
        ];
      })()
      : []),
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
        svg: SVG_RG_PARTAGER,
        ton: 'partager',
        titre: 'Partager l’application',
        onClick: () => ouvrirPartage(),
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
        attrs: { type: 'button' },
        className: 'row rg-logout',
        text: 'Se déconnecter',
        on: { click: () => void deconnexion() },
      }),
    ]),
    el('p', { className: 'sub rg-credit', text: 'Développé par Prime Vision Solutions · 2026' }),
  ]);

  root.append(tb, corps);
}
