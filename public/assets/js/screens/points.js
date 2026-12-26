// V1.3 Design LG — écran « Points de livraison » (liste + fiche d'édition/création).
// Sans maquette dédiée : utilise les composants exacts de TourneesTypes / TourneeType / Utilisateur.

import { apiRequest, formaterErreurApi } from '../api.js';
import { createAutocomplete } from '../autocomplete.js';
import { getEntreprise } from '../auth.js';
import {
  getAfficherArchivesCarte, invaliderPointsCarte, setAfficherArchivesCarte,
  setProvisionalPin,
} from '../map.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { animerContenuFenetre, arreterRebondDock, demarrerRebondDock } from '../lg-animations.js';
import { getState, SCREENS } from '../state.js';
import { clear, el, icon } from '../ui/dom.js';
import { dateLocaleIso } from '../ui/format.js';
import { ouvrirPanneau } from '../ui/lg-panel.js';
import { ouvrirDeplacementPoints } from '../ui/deplacer-points.js';
import { badgeNumero } from '../livraison/ui.js';
import { creerChampHeure } from '../ui/heure-24h.js';
import { showToast } from '../ui/toast.js';
import { openActionSheet } from '../ui/action-sheet.js';
import { enseigneColor, enseigneLabel, synchroniserCarnetLieux } from '../v11.js';
import {
  confirmerArchivagePoint, confirmerSuppressionPoint, construireSectionArchives, creerActionsArchive, reactiverPoint,
} from '../ui/lg-archived-places.js';
import { aEnseigne, etatModule, libelleTypePoint } from '../activite-config.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ENSEIGNES = [
  ['carrefour-city', 'Carrefour City'],
  ['franprix', 'Franprix'],
  ['monoprix', 'Monoprix'],
  ['intermarche', 'Intermarché'],
  ['g20', 'G20'],
  ['auchan', 'Auchan'],
  ['autre', 'Autre'],
];

function svgElement(width, height, viewBox, build) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  build(svg);
  return svg;
}

function svgPlus() {
  return svgElement(14, 14, '0 0 24 24', (svg) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M12 5v14M5 12h14');
    p.setAttribute('stroke', '#fff');
    p.setAttribute('stroke-width', '2.6');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(p);
  });
}

function svgLoupe() {
  return svgElement(16, 16, '0 0 24 24', (svg) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '10.5');
    c.setAttribute('cy', '10.5');
    c.setAttribute('r', '6.5');
    c.setAttribute('fill', 'none');
    c.setAttribute('stroke', '#545458');
    c.setAttribute('stroke-width', '2.2');
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M15.5 15.5L20 20');
    p.setAttribute('stroke', '#545458');
    p.setAttribute('stroke-width', '2.2');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(c, p);
  });
}

function svgChevron() {
  return svgElement(9, 14, '0 0 10 16', (svg) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M2 2l6 6-6 6');
    p.setAttribute('stroke', '#8E8E93');
    p.setAttribute('stroke-width', '2.2');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(p);
  });
}

function svgRetour() {
  return svgElement(18, 18, '0 0 24 24', (svg) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M15 5l-7 7 7 7');
    p.setAttribute('stroke', '#0A0A0A');
    p.setAttribute('stroke-width', '2.4');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(p);
  });
}

function libelleCreneau(lieu) {
  const deb = lieu.creneau_debut ?? '';
  const fin = lieu.creneau_fin ?? '';
  if (!deb && !fin) return '';
  if (!deb && fin) {
    const m = /^0?(\d{1,2}):00/.exec(fin);
    return m ? `Avant ${m[1]}h` : `Avant ${fin}`;
  }
  if (deb && !fin) return `Dès ${deb}`;
  return `${deb}–${fin}`;
}

function sousLignePoint(lieu) {
  const typeTxt = lieu.type === 'boutique'
    ? libelleTypePoint('boutique')
    : (lieu.enseigne && aEnseigne() ? enseigneLabel(lieu.enseigne) : libelleTypePoint('magasin'));
  const creneau = libelleCreneau(lieu);
  return [typeTxt, lieu.adresse, creneau].filter(Boolean).join(' · ');
}

function lignesChargement(nb = 5) {
  const carte = el('div', { className: 'gc', attrs: { 'aria-hidden': 'true' } });
  for (let i = 0; i < nb; i += 1) {
    carte.append(el('div', { className: 'row' }, [
      el('i', { className: 'lg-skel-dot' }),
      el('div', { className: 'pt-row__body' }, [
        el('div', { className: 'lg-skeleton-line', style: { width: `${45 + (i % 3) * 14}%` } }),
        el('div', { className: 'lg-skeleton-line lg-skeleton-line--short', style: { marginTop: '6px' } }),
      ]),
    ]));
  }
  return carte;
}

/** Ouvre la fiche d'édition ou de création d'un point (gabarit Utilisateur.html). */
function renderFichePoint(root, lieuInitial, onRetour) {
  clear(root);
  const estNouveau = !lieuInitial;
  const estArchive = Boolean(lieuInitial?.archive);
  const etat = {
    id: lieuInitial?.id ?? null,
    nom: lieuInitial?.nom ?? '',
    numero: lieuInitial?.numero ?? '',
    type: lieuInitial?.type === 'boutique' ? 'boutique' : 'magasin',
    enseigne: lieuInitial?.enseigne ?? 'autre',
    adresse: lieuInitial?.adresse ?? '',
    lat: Number.isFinite(Number(lieuInitial?.lat)) ? Number(lieuInitial.lat) : null,
    lng: Number.isFinite(Number(lieuInitial?.lng)) ? Number(lieuInitial.lng) : null,
    creneau_debut: lieuInitial?.creneau_debut ?? '',
    creneau_fin: lieuInitial?.creneau_fin ?? '',
    telephone: lieuInitial?.telephone ?? '',
    email: lieuInitial?.email ?? '',
    informations: lieuInitial?.informations ?? '',
  };

  if (estArchive) {
    const tbArchive = el('div', { className: 'tb pt-sheet-tb' }, [
      el('button', {
        type: 'button',
        className: 'pt-back-btn',
        attrs: { 'aria-label': 'Retour à la liste des points' },
        on: { click: onRetour },
      }, [svgRetour(), document.createTextNode('Points')]),
      el('span', { className: 'pt-sheet-title ell', text: etat.nom || 'Point' }),
      el('span', { className: 'lg-badge-archived', text: 'Archivé' }),
    ]);

    const details = [
      ['Nom', etat.nom || '—'],
      ['Type', etat.type === 'boutique' ? libelleTypePoint('boutique') : (etat.enseigne && aEnseigne() ? enseigneLabel(etat.enseigne) : libelleTypePoint('magasin'))],
      ['Adresse', etat.adresse || '—'],
      libelleCreneau(etat) ? ['Créneau', libelleCreneau(etat)] : null,
    ].filter(Boolean);

    const bodyArchive = el('div', { className: 'win-body pt-sheet-body' }, [
      el('p', { className: 'cap', text: 'POINT ARCHIVÉ (LECTURE SEULE)' }),
      el('div', { className: 'gc lg-place-archived' }, details.map(([lbl, val]) => el('div', { className: 'row' }, [
        el('span', { className: 'pt-field-lbl', text: lbl }),
        el('span', { className: 'ell', text: val }),
      ]))),
      el('div', { className: 'gc pt-sheet-readonly-card' }, [
        el('button', {
          type: 'button',
          className: 'row',
          style: { color: '#0A84FF', fontWeight: '600', justifyContent: 'center' },
          text: 'Réactiver',
          on: {
            click: () => {
              void reactiverPoint(lieuInitial, {
                onReactive: () => {
                  derniersLieux = null;
                  onRetour();
                },
              });
            },
          },
        }),
        el('button', {
          type: 'button',
          className: 'row pt-danger-row',
          text: 'Supprimer définitivement',
          on: {
            click: () => {
              confirmerSuppressionPoint(lieuInitial, {
                onSupprime: () => {
                  derniersLieux = null;
                  onRetour();
                },
              });
            },
          },
        }),
      ]),
    ]);
    root.append(tbArchive, bodyArchive);
    return;
  }

  const retourPropre = () => {
    acAdresse?.destroy?.();
    setProvisionalPin(null);
    onRetour();
  };

  const tb = el('div', { className: 'tb pt-sheet-tb' }, [
    el('button', {
      type: 'button',
      className: 'pt-back-btn',
      attrs: { 'aria-label': 'Retour à la liste des points' },
      on: { click: retourPropre },
    }, [svgRetour(), document.createTextNode('Points')]),
    el('span', { className: 'pt-sheet-title ell', text: estNouveau ? 'Nouveau point' : (etat.nom || 'Point') }),
  ]);

  const inputNom = el('input', {
    className: 'pt-input',
    attrs: { id: 'pt-nom', type: 'text', maxlength: '60', placeholder: aEnseigne() ? 'Nom du magasin ou client' : 'Nom du point', value: etat.nom },
  });
  const inputNumero = el('input', {
    className: 'pt-input',
    attrs: {
      id: 'pt-numero',
      type: 'text',
      maxlength: '30',
      placeholder: 'Ex. 1042',
      autocapitalize: 'characters',
      value: etat.numero,
    },
  });

  const btnMagasin = el('button', {
    type: 'button',
    className: `pt-seg__btn${etat.type === 'magasin' ? ' lens' : ''}`,
    attrs: { role: 'radio', 'aria-checked': String(etat.type === 'magasin') },
    text: libelleTypePoint('magasin'),
  });
  const btnBoutique = el('button', {
    type: 'button',
    className: `pt-seg__btn${etat.type === 'boutique' ? ' lens' : ''}`,
    attrs: { role: 'radio', 'aria-checked': String(etat.type === 'boutique') },
    text: libelleTypePoint('boutique'),
  });

  const selectEnseigne = el('select', { className: 'pt-select', attrs: { id: 'pt-enseigne' } }, ENSEIGNES.map(([val, lbl]) => {
    const opt = el('option', { attrs: { value: val }, text: lbl });
    if (etat.enseigne === val) opt.selected = true;
    return opt;
  }));
  const rowEnseigne = el('div', { className: 'row' }, [
    el('label', { className: 'pt-field-lbl', attrs: { for: 'pt-enseigne' }, text: 'Enseigne' }),
    selectEnseigne,
  ]);
  rowEnseigne.hidden = etat.type === 'boutique' || !aEnseigne();

  const majType = (nouveauType) => {
    etat.type = nouveauType;
    const isMag = nouveauType === 'magasin';
    btnMagasin.classList.toggle('lens', isMag);
    btnMagasin.setAttribute('aria-checked', String(isMag));
    btnBoutique.classList.toggle('lens', !isMag);
    btnBoutique.setAttribute('aria-checked', String(!isMag));
    rowEnseigne.hidden = !isMag || !aEnseigne();
  };
  btnMagasin.addEventListener('click', () => majType('magasin'));
  btnBoutique.addEventListener('click', () => majType('boutique'));

  const inputAdresse = el('input', {
    className: 'pt-input',
    attrs: { id: 'pt-adresse', type: 'text', maxlength: '220', placeholder: 'Numéro, rue, ville', value: etat.adresse },
  });
  const suggestionsBox = el('div', { className: 'autocomplete pt-suggestions' });
  const getDepotBias = () => {
    const r = getEntreprise()?.reglages;
    return Number.isFinite(Number(r?.depotLat)) && Number.isFinite(Number(r?.depotLng))
      ? { lat: Number(r.depotLat), lng: Number(r.depotLng) }
      : null;
  };
  const acAdresse = createAutocomplete(
    inputAdresse,
    suggestionsBox,
    (item) => {
      inputAdresse.value = item.full_label || item.label || inputAdresse.value;
      etat.lat = Number(item.lat);
      etat.lng = Number(item.lng ?? item.lon);
      setProvisionalPin(null);
    },
    getDepotBias,
    {
      allowFree: false,
      disableSwipeActions: true,
      maxResults: 4,
      idPrefix: 'pt-addr',
      onPreview: (best) => setProvisionalPin(best),
    }
  );
  inputAdresse.addEventListener('input', () => {
    acAdresse.handleInput(inputAdresse.value);
  });

  const inputDebut = creerChampHeure({
    valeur: etat.creneau_debut,
    id: 'pt-deb',
    ariaLabel: 'Début du créneau',
    autoriserVide: true,
  });
  const inputFin = creerChampHeure({
    valeur: etat.creneau_fin,
    id: 'pt-fin',
    ariaLabel: 'Fin du créneau',
    autoriserVide: true,
  });
  const inputTel = el('input', {
    className: 'pt-input',
    attrs: { id: 'pt-tel', type: 'tel', maxlength: '40', placeholder: '06 …', value: etat.telephone },
  });
  const inputEmail = el('input', {
    className: 'pt-input',
    attrs: { id: 'pt-email', type: 'email', maxlength: '120', placeholder: 'contact@…', value: etat.email },
  });
  const inputInfos = el('input', {
    className: 'pt-input',
    attrs: { id: 'pt-infos', type: 'text', maxlength: '500', placeholder: 'Digicode, quai, consigne…', value: etat.informations },
  });

  const btnEnregistrer = el('button', {
    type: 'button',
    className: 'pill pk pt-save-btn',
    text: 'Enregistrer',
    on: {
      click: async () => {
        const nom = inputNom.value.trim();
        const adresse = inputAdresse.value.trim();
        if (nom === '') {
          showToast('Renseignez le nom du point.');
          return;
        }
        if (etat.lat === null || etat.lng === null) {
          if (adresse === '') {
            showToast('Renseignez et choisissez une adresse.');
            return;
          }
          try {
            const geo = await apiRequest('geocode', { query: adresse });
            const first = geo?.results?.[0];
            if (first && Number.isFinite(Number(first.lat)) && Number.isFinite(Number(first.lng ?? first.lon))) {
              etat.lat = Number(first.lat);
              etat.lng = Number(first.lng ?? first.lon);
            }
          } catch { /* géré ci-dessous */ }
        }
        if (!Number.isFinite(etat.lat) || !Number.isFinite(etat.lng)) {
          showToast('Choisissez une adresse dans la liste pour la localiser.');
          return;
        }
        btnEnregistrer.disabled = true;
        try {
          invaliderPointsCarte();
          await apiRequest('places.save', {
            place: {
              id: etat.id,
              nom,
              numero: inputNumero.value.trim() || null,
              type: etat.type,
              enseigne: etat.type === 'magasin' ? selectEnseigne.value : null,
              adresse: adresse || null,
              lat: etat.lat,
              lng: etat.lng,
              creneau_debut: inputDebut.value || null,
              creneau_fin: inputFin.value || null,
              telephone: inputTel.value.trim() || null,
              email: inputEmail.value.trim() || null,
              informations: inputInfos.value.trim() || null,
            },
          });
          notifierBureau(estNouveau ? 'Point ajouté' : 'Point enregistré', {
            ton: 'success',
            detail: inputNom.value.trim(),
          });
          retourPropre();
        } catch (err) {
          showToast(err?.message ?? 'Enregistrement impossible.');
        } finally {
          btnEnregistrer.disabled = false;
        }
      },
    },
  });

  const body = el('div', { className: 'win-body pt-sheet-body' }, [
    el('p', { className: 'cap', text: 'IDENTITÉ' }),
    el('div', { className: 'gc' }, [
      el('div', { className: 'row' }, [
        el('label', { className: 'pt-field-lbl', attrs: { for: 'pt-nom' }, text: 'Nom' }),
        inputNom,
      ]),
      el('div', { className: 'row' }, [
        el('label', { className: 'pt-field-lbl', attrs: { for: 'pt-numero' }, text: aEnseigne() ? 'N° de magasin' : 'N° du point' }),
        inputNumero,
      ]),
      rowEnseigne,
      el('div', { className: 'row' }, [
        el('label', { className: 'pt-field-lbl', attrs: { for: 'pt-adresse' }, text: 'Adresse' }),
        inputAdresse,
      ]),
    ]),
    suggestionsBox,
    el('p', { className: 'cap', text: 'TYPE' }),
    el('div', { className: 'lg pt-seg', attrs: { role: 'radiogroup', 'aria-label': 'Type de point' } }, [
      btnMagasin,
      btnBoutique,
    ]),
    el('p', { className: 'cap', text: 'CRÉNEAU ET CONTACT' }),
    el('div', { className: 'gc' }, [
      el('div', { className: 'row' }, [
        el('label', { className: 'pt-field-lbl', attrs: { for: 'pt-deb' }, text: 'Créneau début' }),
        inputDebut,
      ]),
      el('div', { className: 'row' }, [
        el('label', { className: 'pt-field-lbl', attrs: { for: 'pt-fin' }, text: 'Créneau fin' }),
        inputFin,
      ]),
      el('div', { className: 'row' }, [
        el('label', { className: 'pt-field-lbl', attrs: { for: 'pt-tel' }, text: 'Téléphone' }),
        inputTel,
      ]),
      el('div', { className: 'row' }, [
        el('label', { className: 'pt-field-lbl', attrs: { for: 'pt-email' }, text: 'E-mail' }),
        inputEmail,
      ]),
      el('div', { className: 'row' }, [
        el('label', { className: 'pt-field-lbl', attrs: { for: 'pt-infos' }, text: 'Infos' }),
        inputInfos,
      ]),
    ]),
    el('div', { className: 'pt-actions' }, [btnEnregistrer]),
  ]);

  if (!estNouveau) {
    const ouvrirDeplacementDepuisFiche = () => {
      let jour = dateLocaleIso();
      const lieuObj = { id: etat.id, nom: etat.nom };
      const onDeplacementFini = () => {
        derniersLieux = null;
        void synchroniserCarnetLieux().catch(() => {});
        notifierBureau('Tournée mise à jour');
      };
      const champDate = el('input', {
        className: 'dp-date',
        attrs: { type: 'date', value: jour, min: dateLocaleIso(), 'aria-label': 'Date d’origine' },
      });
      const zoneContenu = el('div', { className: 'dp-corps' });
      let panneauApi = null;

      const chargerOrigine = async () => {
        zoneContenu.replaceChildren(el('p', { className: 'sub', text: 'Recherche des tournées…' }));
        let cibles;
        try {
          const res = await apiRequest('points.tournees_cibles', { date: jour });
          cibles = Array.isArray(res?.tournees) ? res.tournees : [];
        } catch (err) {
          // Point 3 : en cas d'erreur réseau/API, on affiche l'erreur et on s'arrête (jamais source: null !).
          zoneContenu.replaceChildren(el('p', {
            className: 'dp-erreur',
            attrs: { role: 'alert' },
            text: formaterErreurApi(err, 'Impossible de charger les tournées de cette date.'),
          }));
          return;
        }
        const contenant = cibles.filter((t) => (t.lieu_ids ?? []).map(String).includes(String(etat.id)));
        if (contenant.length === 0) {
          zoneContenu.replaceChildren(
            el('p', { className: 'sub', text: 'Ce point n’est dans aucune tournée ce jour-là.' }),
            el('button', {
              type: 'button',
              className: 'lv-btn lv-btn--principal',
              text: 'Ajouter à une tournée',
              on: {
                click: () => {
                  panneauApi?.fermer({ sansAnimation: true });
                  ouvrirDeplacementPoints({
                    lieux: [lieuObj],
                    source: null,
                    date: jour,
                    libelleAction: 'Ajouter',
                    onFini: onDeplacementFini,
                  });
                },
              },
            }),
          );
          return;
        }
        if (contenant.length === 1) {
          const t = contenant[0];
          zoneContenu.replaceChildren(
            el('p', { className: 'sub', text: `Présent dans : ${t.nom} · ${t.chauffeur_nom}` }),
            el('button', {
              type: 'button',
              className: 'lv-btn lv-btn--principal',
              text: 'Déplacer vers une autre tournée',
              on: {
                click: () => {
                  panneauApi?.fermer({ sansAnimation: true });
                  ouvrirDeplacementPoints({
                    lieux: [lieuObj],
                    source: { affectation_id: t.affectation_id, tournee_id: t.tournee_id ?? undefined, nom: t.nom, chauffeur_nom: t.chauffeur_nom, statut: t.statut, ponctuelle: t.ponctuelle },
                    date: jour,
                    onFini: onDeplacementFini,
                  });
                },
              },
            }),
          );
          return;
        }
        zoneContenu.replaceChildren(
          el('p', { className: 'sub', text: 'Ce point est présent dans plusieurs tournées. Choisissez la tournée d’origine :' }),
          el('div', { className: 'gc' }, contenant.map((t) => el('button', {
            type: 'button',
            className: 'row',
            text: `${t.nom} · ${t.chauffeur_nom}`,
            on: {
              click: () => {
                panneauApi?.fermer({ sansAnimation: true });
                ouvrirDeplacementPoints({
                  lieux: [lieuObj],
                  source: { affectation_id: t.affectation_id, tournee_id: t.tournee_id ?? undefined, nom: t.nom, chauffeur_nom: t.chauffeur_nom, statut: t.statut, ponctuelle: t.ponctuelle },
                  date: jour,
                  onFini: onDeplacementFini,
                });
              },
            },
          }))),
        );
      };

      champDate.addEventListener('change', () => {
        if (!champDate.value) return;
        jour = champDate.value;
        void chargerOrigine();
      });

      ouvrirPanneau({
        titre: `Tournée pour ${etat.nom}`,
        sousTitre: 'Choisissez la date d’origine',
        largeur: 440,
        construire: (corpsPan, api) => {
          panneauApi = api;
          corpsPan.append(
            el('label', { className: 'dp-date-ligne' }, [
              el('span', { className: 'dp-date-lib', text: 'Date d’origine' }),
              champDate,
            ]),
            zoneContenu,
          );
          void chargerOrigine();
        },
      });
    };
    body.append(el('div', { className: 'gc' }, [
      el('button', {
        type: 'button',
        className: 'row',
        text: '⇄ Déplacer ou ajouter à une tournée',
        on: { click: () => { ouvrirDeplacementDepuisFiche(); } },
      }),
    ]));
    if (etatModule('consignes') === 'ouvert') {
      body.append(el('div', { className: 'gc' }, [
        el('button', {
          type: 'button',
          className: 'row',
          text: 'Voir ses consignes',
          on: { click: () => void import('./consignes.js').then((m) => m.ouvrirConsignesClient(etat.id)) },
        }),
      ]));
    }
    body.append(el('div', { className: 'gc pt-danger-gc' }, [
      el('button', {
        type: 'button',
        className: 'row pt-danger-row',
        text: 'Archiver le point',
        on: {
          click: () => {
            void confirmerArchivagePoint({ id: etat.id, nom: etat.nom }, {
              onArchive: () => {
                derniersLieux = null;
                onRetour();
              },
            });
          },
        },
      }),
    ]));
  }

  root.append(tb, body);
}

let derniersLieux = null;
let archivesOuvertes = false;

/** Icône du bouton « Sélectionner » sur petit écran. */
function svgSelectionner() {
  return svgElement(15, 15, '0 0 24 24', (svg) => {
    svg.classList.add('tt-sel-ico');
    const rond = document.createElementNS(SVG_NS, 'circle');
    for (const [nom, valeur] of Object.entries({ cx: '12', cy: '12', r: '8.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' })) {
      rond.setAttribute(nom, valeur);
    }
    const coche = document.createElementNS(SVG_NS, 'path');
    for (const [nom, valeur] of Object.entries({ d: 'M8.5 12.2l2.3 2.3 4.7-4.8', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) {
      coche.setAttribute(nom, valeur);
    }
    svg.append(rond, coche);
  });
}

/** Rond de sélection 22 px, identique aux Tournées types. */
function rondSelection(cochee) {
  const coche = svgElement(12, 12, '0 0 12 12', (svg) => {
    const trait = document.createElementNS(SVG_NS, 'path');
    for (const [nom, valeur] of Object.entries({ d: 'M2.5 6.2 4.9 8.6 9.5 3.7', fill: 'none', stroke: '#fff', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) {
      trait.setAttribute(nom, valeur);
    }
    svg.append(trait);
  });
  return el('span', {
    className: `hi-sel-rond${cochee ? ' is-cochee' : ''}`,
    attrs: { 'aria-hidden': 'true' },
  }, cochee ? [coche] : []);
}

/** Construit l'écran « Points de livraison » (V1.3 Lot D). */
export function renderPoints(root) {
  clear(root);

  let lieux = derniersLieux ?? [];
  const ouvrirFiche = (lieu = null) => {
    renderFichePoint(root, lieu, () => {
      renderPoints(root);
      animerContenuFenetre(root, 'retour');
    });
    animerContenuFenetre(root, 'avant');
  };

  const btnAjouter = el('button', {
    type: 'button',
    className: 'pt-add-btn',
    attrs: { 'aria-label': 'Ajouter un point' },
    on: { click: () => ouvrirFiche(null) },
  }, [svgPlus(), document.createTextNode('Ajouter')]);

  // Sélection multiple pour « Changer le type » ; null hors du mode sélection.
  // Proposée seulement si l'activité distingue deux types de points.
  let selection = null;
  const deuxTypes = libelleTypePoint('magasin') !== libelleTypePoint('boutique');
  root.classList.remove('hi-selection');

  const actionsDroite = () => {
    if (selection !== null) {
      const tout = idsSelectionnables().every((id) => selection.has(id));
      return el('div', { className: 'hi-tb-actions' }, [
        el('button', {
          type: 'button',
          className: 'hi-tout',
          text: tout ? 'Tout désélectionner' : 'Tout sélectionner',
          on: {
            click: () => {
              for (const id of idsSelectionnables()) {
                if (tout) selection.delete(id);
                else selection.add(id);
              }
              rafraichir();
            },
          },
        }),
        el('button', {
          type: 'button',
          className: 'hi-termine',
          text: 'Terminé',
          on: { click: () => { selection = null; rafraichir(); } },
        }),
      ]);
    }
    if (!deuxTypes || !lieux.some((l) => !l.archive)) return btnAjouter;
    return el('div', { className: 'hi-tb-actions' }, [
      el('button', {
        type: 'button',
        className: 'hi-export',
        attrs: { 'aria-label': 'Sélectionner', title: 'Sélectionner' },
        on: { click: () => { selection = new Set(); rafraichir(); } },
      }, [svgSelectionner(), el('span', { className: 'tt-btn-lbl', text: 'Sélectionner' })]),
      btnAjouter,
    ]);
  };

  const tb = barreTitre({ titre: 'Points de livraison', droite: btnAjouter });
  const titreTb = tb.firstElementChild;
  const inputRecherche = el('input', {
    className: 'pt-search__input',
    attrs: {
      type: 'search',
      id: 'lg-points-search',
      placeholder: 'Nom, enseigne, adresse',
      'aria-label': 'Rechercher un point de livraison',
    },
  });
  const champRecherche = el('label', { className: 'pt-search', attrs: { for: 'lg-points-search' } }, [
    svgLoupe(),
    inputRecherche,
  ]);

  const btnFiltreArchives = el('button', {
    type: 'button',
    className: `lg-archived-filter${getAfficherArchivesCarte() ? ' is-active' : ''}`,
    attrs: { 'aria-pressed': String(getAfficherArchivesCarte()) },
    text: 'Afficher les archivés sur la carte',
    on: {
      click: () => {
        const prochain = !getAfficherArchivesCarte();
        setAfficherArchivesCarte(prochain);
        btnFiltreArchives.classList.toggle('is-active', prochain);
        btnFiltreArchives.setAttribute('aria-pressed', String(prochain));
      },
    },
  });

  const zoneListe = el('div');
  const body = el('div', { className: 'win-body' }, [
    champRecherche,
    el('div', { style: { marginBottom: '8px' } }, [btnFiltreArchives]),
    zoneListe,
  ]);
  root.append(tb, body);

  let pointsVisibles = [];
  const idsSelectionnables = () => pointsVisibles.map((l) => String(l.id));
  const rafraichir = () => afficher(inputRecherche.value ?? '');

  const changerType = (type) => {
    const ids = [...selection];
    void (async () => {
      // places.type refuse plus de 1000 identifiants : envoi par lots, l'un après l'autre.
      const modifies = new Set();
      let echec = null;
      for (let debut = 0; debut < ids.length; debut += 500) {
        const lot = ids.slice(debut, debut + 500);
        try {
          await apiRequest('places.type', { ids: lot, type });
        } catch (error) {
          echec = error;
          break;
        }
        lot.forEach((id) => modifies.add(id));
      }
      if (modifies.size > 0) {
        lieux = lieux.map((item) => (modifies.has(String(item.id)) ? { ...item, type } : item));
        derniersLieux = lieux;
        void synchroniserCarnetLieux(lieux).catch(() => undefined);
        invaliderPointsCarte();
      }
      if (echec) {
        if (modifies.size > 0 && root.isConnected) rafraichir();
        notifierBureau(formaterErreurApi(echec), { ton: 'warning', duree: 3500 });
        return;
      }
      selection = null;
      if (root.isConnected) rafraichir();
      showToast(ids.length > 1 ? `${ids.length} points modifiés.` : 'Point modifié.');
    })();
  };

  const majBarreSelection = () => {
    root.classList.toggle('hi-selection', selection !== null);
    root.querySelector('.hi-barre-selection')?.remove();
    if (selection === null) return;
    const nombre = selection.size;
    root.append(el('div', {
      className: 'hi-barre-selection',
      attrs: { role: 'region', 'aria-label': 'Sélection' },
    }, [
      el('span', {
        className: 'hi-barre-selection__compte num',
        attrs: { 'aria-live': 'polite' },
        text: `${nombre} sélectionné${nombre > 1 ? 's' : ''}`,
      }),
      el('button', {
        type: 'button',
        className: 'pt-type-btn',
        text: 'Changer le type',
        attrs: nombre === 0 ? { disabled: true } : {},
        on: {
          click: () => {
            openActionSheet({
              title: 'Changer le type',
              description: nombre > 1 ? `${nombre} points` : '1 point',
              build(body, close) {
                body.append(...['magasin', 'boutique'].map((type) => el('button', {
                  type: 'button',
                  className: 'btn btn--secondary btn--block',
                  text: libelleTypePoint(type),
                  on: { click: () => { close(); changerType(type); } },
                })));
              },
            });
          },
        },
      }),
    ]));
  };

  const afficher = (recherche = '') => {
    clear(zoneListe);
    const q = recherche.trim().toLowerCase();
    const visibles = q === ''
      ? lieux
      : lieux.filter((l) => [l.nom, l.numero, l.adresse, l.enseigne ? enseigneLabel(l.enseigne) : '']
        .some((val) => String(val ?? '').toLowerCase().includes(q)));

    const actifs = visibles.filter((l) => !l.archive);
    const archives = visibles.filter((l) => Boolean(l.archive));

    pointsVisibles = actifs;
    tb.replaceChildren(titreTb, actionsDroite());

    zoneListe.append(el('p', {
      className: 'cap',
      text: `${actifs.length} POINT${actifs.length > 1 ? 'S' : ''}`,
    }));

    const carte = el('div', { className: 'gc' });
    if (actifs.length === 0) {
      carte.append(el('p', {
        className: 'pt-empty',
        text: lieux.length === 0 ? 'Aucun point enregistré pour l’instant.' : 'Aucun point actif ne correspond à cette recherche.',
      }));
    } else {
      for (const lieu of actifs) {
        const couleur = enseigneColor(lieu);
        const id = String(lieu.id);
        const cochee = selection?.has(id) === true;
        carte.append(el('button', {
          type: 'button',
          className: `row${cochee ? ' is-cochee' : ''}`,
          attrs: selection === null ? {} : { 'aria-pressed': String(cochee) },
          on: {
            click: () => {
              if (selection === null) {
                ouvrirFiche(lieu);
                return;
              }
              if (selection.has(id)) selection.delete(id);
              else selection.add(id);
              rafraichir();
            },
          },
        }, [
          selection === null ? null : rondSelection(cochee),
          el('i', { className: 'dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
          lieu.numero ? badgeNumero(lieu) : null,
          el('span', { className: 'pt-row__body' }, [
            el('span', { className: 'pt-row__name ell', text: lieu.nom }),
            el('span', { className: 'sub ell pt-row__sub', text: sousLignePoint(lieu) }),
          ]),
          selection === null ? svgChevron() : null,
        ]));
      }
    }
    zoneListe.append(carte);
    majBarreSelection();
    if (selection !== null) return;

    const sectionArchives = construireSectionArchives({
      archives,
      ouvert: archivesOuvertes,
      onToggle: (ouvert) => { archivesOuvertes = ouvert; },
      renderRow: (lieu) => {
        let rowEl = null;
        const onReactive = () => {
          lieux = lieux.map((item) => (String(item.id) === String(lieu.id) ? { ...item, archive: false } : item));
          derniersLieux = lieux;
          afficher(inputRecherche.value ?? '');
        };
        const onSupprime = () => {
          lieux = lieux.filter((item) => String(item.id) !== String(lieu.id));
          derniersLieux = lieux;
          afficher(inputRecherche.value ?? '');
        };
        rowEl = el('div', { className: 'row lg-place-archived lg-archived-row' }, [
          el('div', {
            className: 'lg-archived-row__head',
            style: { cursor: 'pointer' },
            on: { click: () => ouvrirFiche(lieu) },
          }, [
            el('i', { className: 'dot', style: { background: '#8E8E93' }, attrs: { 'aria-hidden': 'true' } }),
            el('span', { className: 'pt-row__body' }, [
              el('span', { className: 'pt-row__name ell', text: lieu.nom }),
              el('span', { className: 'sub ell pt-row__sub', text: sousLignePoint(lieu) }),
            ]),
            el('span', { className: 'lg-badge-archived', text: 'Archivé' }),
          ]),
          creerActionsArchive({ lieu, getRowEl: () => rowEl, onReactive, onSupprime }),
        ]);
        return rowEl;
      },
    });
    if (sectionArchives) zoneListe.append(sectionArchives);
  };

  if (derniersLieux !== null) {
    afficher('');
    inputRecherche.oninput = (event) => { afficher(event.currentTarget.value ?? ''); };
  } else {
    zoneListe.append(
      el('p', { className: 'cap', text: 'POINTS' }),
      lignesChargement(5),
    );
  }

  void (async () => {
    const dejaAffiche = derniersLieux !== null;
    if (!dejaAffiche) demarrerRebondDock('points');
    try {
      const data = await apiRequest('places.list', {});
      lieux = Array.isArray(data?.places) ? data.places : [];
      derniersLieux = lieux;
      void synchroniserCarnetLieux(lieux).catch(() => undefined);
    } catch (error) {
      if (!root.isConnected || getState().screen !== SCREENS.POINTS) return;
      const motif = formaterErreurApi(error);
      if (derniersLieux !== null) {
        notifierBureau(motif, { ton: 'warning', duree: 3500 });
        return;
      }
      clear(zoneListe);
      zoneListe.append(
        el('div', { className: 'notice notice--warning' }, [
          icon('warning', 16),
          el('span', { text: motif }),
        ]),
        el('button', {
          type: 'button',
          className: 'pill pg',
          text: 'Réessayer',
          on: { click: () => renderPoints(root) },
        }),
      );
      return;
    } finally {
      if (!dejaAffiche) arreterRebondDock('points');
    }
    if (!root.isConnected || getState().screen !== SCREENS.POINTS) return;

    inputRecherche.oninput = (event) => {
      afficher(event.currentTarget.value ?? '');
    };
    afficher(inputRecherche.value ?? '');
  })();
}
