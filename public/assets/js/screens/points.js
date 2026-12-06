// V1.3 Design LG — écran « Points de livraison » (liste + fiche d'édition/création).
// Sans maquette dédiée : utilise les composants exacts de TourneesTypes / TourneeType / Utilisateur.

import { apiRequest } from '../api.js';
import { invaliderPointsCarte } from '../map.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { animerContenuFenetre, arreterRebondDock, demarrerRebondDock } from '../lg-animations.js';
import { getState, SCREENS } from '../state.js';
import { clear, el } from '../ui/dom.js';
import { confirmDialog } from '../ui/dialog.js';
import { showToast } from '../ui/toast.js';
import { enseigneColor, enseigneLabel } from '../v11.js';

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
    ? 'Boutique'
    : (lieu.enseigne ? enseigneLabel(lieu.enseigne) : 'Magasin');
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
  const etat = {
    id: lieuInitial?.id ?? null,
    nom: lieuInitial?.nom ?? '',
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

  const tb = el('div', { className: 'tb pt-sheet-tb' }, [
    el('button', {
      type: 'button',
      className: 'pt-back-btn',
      attrs: { 'aria-label': 'Retour à la liste des points' },
      on: { click: onRetour },
    }, [svgRetour(), document.createTextNode('Points')]),
    el('span', { className: 'pt-sheet-title ell', text: estNouveau ? 'Nouveau point' : (etat.nom || 'Point') }),
  ]);

  const inputNom = el('input', {
    className: 'pt-input',
    attrs: { id: 'pt-nom', type: 'text', maxlength: '60', placeholder: 'Nom du magasin ou client', value: etat.nom },
  });

  const btnMagasin = el('button', {
    type: 'button',
    className: `pt-seg__btn${etat.type === 'magasin' ? ' lens' : ''}`,
    attrs: { role: 'radio', 'aria-checked': String(etat.type === 'magasin') },
    text: 'Magasin',
  });
  const btnBoutique = el('button', {
    type: 'button',
    className: `pt-seg__btn${etat.type === 'boutique' ? ' lens' : ''}`,
    attrs: { role: 'radio', 'aria-checked': String(etat.type === 'boutique') },
    text: 'Boutique',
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
  rowEnseigne.hidden = etat.type === 'boutique';

  const majType = (nouveauType) => {
    etat.type = nouveauType;
    const isMag = nouveauType === 'magasin';
    btnMagasin.classList.toggle('lens', isMag);
    btnMagasin.setAttribute('aria-checked', String(isMag));
    btnBoutique.classList.toggle('lens', !isMag);
    btnBoutique.setAttribute('aria-checked', String(!isMag));
    rowEnseigne.hidden = !isMag;
  };
  btnMagasin.addEventListener('click', () => majType('magasin'));
  btnBoutique.addEventListener('click', () => majType('boutique'));

  const inputAdresse = el('input', {
    className: 'pt-input',
    attrs: { id: 'pt-adresse', type: 'text', maxlength: '220', placeholder: 'Numéro, rue, ville', value: etat.adresse },
  });
  const suggestionsBox = el('div', { className: 'gc pt-suggestions' });
  suggestionsBox.hidden = true;
  let timerAdresse = 0;

  inputAdresse.addEventListener('input', () => {
    const q = inputAdresse.value.trim();
    window.clearTimeout(timerAdresse);
    if (q.length < 4) {
      suggestionsBox.hidden = true;
      clear(suggestionsBox);
      return;
    }
    timerAdresse = window.setTimeout(async () => {
      try {
        // Le serveur attend « query » (et non « q ») ; recherche fusionnée IGN + Photon, meilleure pour la France.
        const res = await apiRequest('search_addresses', { query: q });
        const liste = Array.isArray(res?.results) ? res.results.slice(0, 4) : [];
        clear(suggestionsBox);
        if (liste.length === 0) {
          suggestionsBox.hidden = true;
          return;
        }
        for (const item of liste) {
          suggestionsBox.append(el('button', {
            type: 'button',
            className: 'row pt-suggestion',
            on: {
              click: () => {
                inputAdresse.value = item.full_label || item.label || q;
                etat.lat = Number(item.lat);
                etat.lng = Number(item.lng ?? item.lon);
                suggestionsBox.hidden = true;
              },
            },
          }, [
            el('span', { className: 'ell', text: item.full_label || item.label || q }),
          ]));
        }
        suggestionsBox.hidden = false;
      } catch {
        suggestionsBox.hidden = true;
      }
    }, 280);
  });

  const inputDebut = el('input', {
    className: 'pt-input pt-input--time',
    attrs: { id: 'pt-deb', type: 'time', value: etat.creneau_debut },
  });
  const inputFin = el('input', {
    className: 'pt-input pt-input--time',
    attrs: { id: 'pt-fin', type: 'time', value: etat.creneau_fin },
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
          notifierBureau(estNouveau ? 'Point ajouté' : 'Point enregistré');
          onRetour();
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
    body.append(el('div', { className: 'gc pt-danger-gc' }, [
      el('button', {
        type: 'button',
        className: 'row pt-danger-row',
        text: 'Archiver le point',
        on: {
          click: async () => {
            const ok = await confirmDialog({
              title: `Archiver ${etat.nom} ?`,
              message: 'Ce point ne sera plus proposé lors des prochains ajouts.',
              confirmLabel: 'Archiver',
              danger: true,
            });
            if (!ok) return;
            try {
              await apiRequest('places.archive', { id: etat.id });
              invaliderPointsCarte();
              notifierBureau('Point archivé');
              onRetour();
            } catch (err) {
              showToast(err?.message ?? 'Archivage impossible.');
            }
          },
        },
      }),
    ]));
  }

  root.append(tb, body);
}

/** Construit l'écran « Points de livraison » (V1.3 Lot D). */
export function renderPoints(root) {
  clear(root);

  let lieux = [];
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

  const tb = barreTitre({ titre: 'Points de livraison', droite: btnAjouter });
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

  const zoneListe = el('div');
  zoneListe.append(
    el('p', { className: 'cap', text: 'POINTS' }),
    lignesChargement(5),
  );

  const body = el('div', { className: 'win-body' }, [champRecherche, zoneListe]);
  root.append(tb, body);

  void (async () => {
    demarrerRebondDock('points');
    try {
      const data = await apiRequest('places.list', {});
      lieux = Array.isArray(data?.places) ? data.places : [];
    } catch {
      lieux = [];
    } finally {
      arreterRebondDock('points');
    }
    if (!root.isConnected || getState().screen !== SCREENS.POINTS) return;

    const afficher = (recherche = '') => {
      clear(zoneListe);
      const q = recherche.trim().toLowerCase();
      const visibles = q === ''
        ? lieux
        : lieux.filter((l) => [l.nom, l.adresse, l.enseigne ? enseigneLabel(l.enseigne) : '']
          .some((val) => String(val ?? '').toLowerCase().includes(q)));

      zoneListe.append(el('p', {
        className: 'cap',
        text: `${visibles.length} POINT${visibles.length > 1 ? 'S' : ''}`,
      }));

      const carte = el('div', { className: 'gc' });
      if (visibles.length === 0) {
        carte.append(el('p', {
          className: 'pt-empty',
          text: lieux.length === 0 ? 'Aucun point enregistré pour l’instant.' : 'Aucun point ne correspond à cette recherche.',
        }));
      } else {
        for (const lieu of visibles) {
          const couleur = enseigneColor(lieu);
          carte.append(el('button', {
            type: 'button',
            className: 'row',
            on: { click: () => ouvrirFiche(lieu) },
          }, [
            el('i', { className: 'dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
            el('span', { className: 'pt-row__body' }, [
              el('span', { className: 'pt-row__name ell', text: lieu.nom }),
              el('span', { className: 'sub ell pt-row__sub', text: sousLignePoint(lieu) }),
            ]),
            svgChevron(),
          ]));
        }
      }
      zoneListe.append(carte);
    };

    inputRecherche.addEventListener('input', (event) => {
      afficher(event.currentTarget.value ?? '');
    });
    afficher('');
  })();
}
