// Lot C — Fenêtre / feuille « Problèmes à régler » (admin, dispatcher).
import { SCREENS, getState, setState } from '../state.js';
import { apiRequest, formaterErreurApi, invaliderCacheApi } from '../api.js';
import { clear, el } from '../ui/dom.js';
import { barreTitre, appliquerCompteursDock, notifierBureau } from '../liquid-glass.js';
import { enregistrerGardeFermeture } from '../lg-windows.js';
import { couleurTournee, initialesNom, nomCourt, prenomDe } from '../bureau-format.js';
import { creerChampHeure, validerHeure24 } from '../ui/heure-24h.js';
import { creerIndicateurActivite } from '../ui/lg-activity.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { creerControleSegmente } from '../ui/lg-panel.js';
import { creerMiniFrise, estLibreSurCreneau } from '../ui/conflit-horaire.js';
import { chargerPlanning, chargerProblemes, viderCachePlanning } from '../planning-actions.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// État local d'édition par identifiant de problème.
const editionParProbleme = new Map();
let chargementEnCours = false;
let chauffeursCache = null;

function aujourdHuiIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function legendeDateMajuscules(dateIso) {
  const d = new Date(`${dateIso}T12:00:00`);
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
    .format(d)
    .toLocaleUpperCase('fr-FR');
}

function formaterDateCourte(dateIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateIso ?? ''))) return '';
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(`${dateIso}T12:00:00`));
}

function svgTriangleOrange(taille = 20) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M12 3.2 2.4 20h19.2L12 3.2Z');
  p.setAttribute('fill', '#FF9F0A');
  const b = document.createElementNS(SVG_NS, 'rect');
  b.setAttribute('x', '11.1');
  b.setAttribute('y', '9.5');
  b.setAttribute('width', '1.8');
  b.setAttribute('height', '5.5');
  b.setAttribute('rx', '0.9');
  b.setAttribute('fill', '#FFFFFF');
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', '12');
  c.setAttribute('cy', '17.3');
  c.setAttribute('r', '1');
  c.setAttribute('fill', '#FFFFFF');
  svg.append(p, b, c);
  return svg;
}

function svgPersonneBarree(taille = 20) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', '#FF3B30');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const head = document.createElementNS(SVG_NS, 'circle');
  head.setAttribute('cx', '10');
  head.setAttribute('cy', '7.5');
  head.setAttribute('r', '3.5');
  const body = document.createElementNS(SVG_NS, 'path');
  body.setAttribute('d', 'M3.5 19.5c.8-3.5 3.3-5 6.5-5 1.8 0 3.3.5 4.4 1.3');
  const slash = document.createElementNS(SVG_NS, 'path');
  slash.setAttribute('d', 'M4 4l16 16');
  svg.append(head, body, slash);
  return svg;
}

function svgEpingleBarree(taille = 20) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', '#FF3B30');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const pin = document.createElementNS(SVG_NS, 'path');
  pin.setAttribute('d', 'M12 21s-6-5.3-6-10.2a6 6 0 1 1 12 0C18 15.7 12 21 12 21Z');
  const slash = document.createElementNS(SVG_NS, 'path');
  slash.setAttribute('d', 'M4 4l16 16');
  svg.append(pin, slash);
  return svg;
}

function svgCocheVerte(taille = 40) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('aria-hidden', 'true');
  const bg = document.createElementNS(SVG_NS, 'circle');
  bg.setAttribute('cx', '20');
  bg.setAttribute('cy', '20');
  bg.setAttribute('r', '19');
  bg.setAttribute('fill', '#34C759');
  const ck = document.createElementNS(SVG_NS, 'path');
  ck.setAttribute('d', 'M12.5 20.5l5 5 10-10');
  ck.setAttribute('fill', 'none');
  ck.setAttribute('stroke', '#FFFFFF');
  ck.setAttribute('stroke-width', '3.2');
  ck.setAttribute('stroke-linecap', 'round');
  ck.setAttribute('stroke-linejoin', 'round');
  svg.append(bg, ck);
  return svg;
}

function titreProbleme(prob) {
  const prenom = prenomDe(prob?.chauffeur?.nom) || 'Chauffeur';
  if (prob.type === 'chevauchement') return `Chevauchement · ${prenom}`;
  if (prob.type === 'chauffeur_inactif') return `Chauffeur désactivé · ${prenom}`;
  const nomT = prob.affectations?.[0]?.nom || 'Tournée';
  return `Tournée sans point · ${nomT}`;
}

function iconeProbleme(type) {
  if (type === 'chevauchement') return svgTriangleOrange(20);
  if (type === 'chauffeur_inactif') return svgPersonneBarree(20);
  return svgEpingleBarree(20);
}

async function chargerChauffeursDisponibles(date) {
  try {
    const res = await apiRequest('repartition.disponibles', { date });
    if (Array.isArray(res?.chauffeurs)) {
      chauffeursCache = { date, liste: res.chauffeurs };
      return res.chauffeurs;
    }
  } catch {
    // repli sur users.list
  }
  const usersRes = await apiRequest('users.list', {});
  const liste = (Array.isArray(usersRes?.users) ? usersRes.users : [])
    .filter((u) => u.actif && u.role === 'chauffeur')
    .map((u) => ({
      id: String(u.id),
      nom: String(u.nom),
      initiales: initialesNom(u.nom),
      deja_affecte: false,
      affectations: [],
    }));
  chauffeursCache = { date, liste };
  return liste;
}

function animerDisparitionCarte(carte, problemeId, onApres) {
  editionParProbleme.delete(problemeId);
  const reduit = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!carte || reduit) {
    onApres();
    return;
  }
  carte.style.overflow = 'hidden';
  carte.style.maxHeight = `${carte.offsetHeight}px`;
  carte.style.transition = 'max-height 240ms ease, opacity 240ms ease, margin 240ms ease, padding 240ms ease';
  window.requestAnimationFrame(() => {
    carte.style.maxHeight = '0px';
    carte.style.opacity = '0';
    carte.style.marginTop = '0px';
    carte.style.marginBottom = '0px';
    carte.style.paddingTop = '0px';
    carte.style.paddingBottom = '0px';
  });
  window.setTimeout(onApres, 240);
}

function retirerLocalementEtRafraichir(probId) {
  const courant = getState().planningProblemes;
  if (courant && Array.isArray(courant.problemes)) {
    const restants = courant.problemes.filter((p) => p.id !== probId);
    setState({
      planningProblemes: {
        total: restants.length,
        problemes: restants,
      },
    });
    appliquerCompteursDock({ problemes: restants.length });
  }
  viderCachePlanning();
  invaliderCacheApi('tourtypes.stats');
  void chargerPlanning(true, { silencieux: true });
}

function construireZoneEdition(prob, ed, carte, rafraichirCarte) {
  const zone = el('div', { className: 'prob-edit' });
  const affs = Array.isArray(prob.affectations) ? prob.affectations : [];
  const cibleAff = affs.find((a) => String(a.id) === String(ed.cibleId)) ?? affs[0];
  if (!cibleAff) return null;

  if (prob.type === 'chevauchement' && affs.length >= 2) {
    zone.append(
      el('div', { className: 'prob-edit__target' }, [
        el('span', { className: 'prob-edit__lbl', text: 'Tournée à modifier' }),
        creerControleSegmente({
          options: affs.map((a) => ({ id: String(a.id), label: String(a.nom) })),
          valeur: String(cibleAff.id),
          ariaLabel: 'Tournée à modifier',
          onChange: (nouvelId) => {
            const choisie = affs.find((a) => String(a.id) === nouvelId);
            ed.cibleId = nouvelId;
            ed.heure = choisie?.debut || '05:00';
            ed.erreur = '';
            rafraichirCarte();
          },
        }),
      ]),
    );
  }

  let contenuSpecifique = null;

  if (ed.mode === 'chauffeur') {
    const listeWrap = el('div', { className: 'prob-drivers' });
    if (ed.chauffeursChargement) {
      listeWrap.append(el('div', { className: 'prob-drivers__load' }, [
        creerIndicateurActivite({ taille: 16 }),
        el('span', { text: 'Chargement des chauffeurs…' }),
      ]));
    } else if (!Array.isArray(ed.chauffeurs) || ed.chauffeurs.length === 0) {
      listeWrap.append(el('p', { className: 'sub', text: 'Aucun chauffeur actif disponible.' }));
    } else {
      const tries = [...ed.chauffeurs]
        .map((c) => ({
          c,
          libre: estLibreSurCreneau(c.affectations, cibleAff.debut, cibleAff.fin),
        }))
        .sort((a, b) => Number(b.libre) - Number(a.libre));

      for (const { c, libre } of tries) {
        const cid = String(c.id);
        const coche = String(ed.chauffeurId) === cid;
        const radio = el('input', {
          className: 'rep-cb',
          attrs: {
            type: 'radio',
            name: `prob-ch-${prob.id}`,
            value: cid,
            checked: coche,
            'aria-label': nomCourt(c.nom),
          },
          on: {
            change: () => {
              ed.chauffeurId = cid;
              ed.erreur = '';
            },
          },
        });
        const detail = libre
          ? el('span', { className: 'pl-libre-creneau', text: 'Libre sur ce créneau' })
          : (c.tournee_nom
            ? el('span', { className: 'sub num', text: `A déjà ${c.tournee_nom}${c.depart_prevu ? ` · ${c.depart_prevu}${c.fin_estimee ? ` → ${c.fin_estimee}` : ''}` : ''}` })
            : null);

        listeWrap.append(el('label', { className: 'row prob-driver-row' }, [
          el('span', { className: 'av', attrs: { 'aria-hidden': 'true' }, text: String(c.initiales || initialesNom(c.nom)) }),
          el('span', { className: 'prob-driver-info' }, [
            el('span', { className: 'prob-driver-nom ell', text: nomCourt(c.nom) }),
            detail,
          ]),
          radio,
        ]));
      }
    }
    contenuSpecifique = listeWrap;
  } else if (ed.mode === 'heure') {
    const champH = creerChampHeure({
      valeur: ed.heure || cibleAff.debut || '05:00',
      id: `prob-heure-${prob.id}`,
      ariaLabel: 'Nouvelle heure de départ',
      className: 'pt-input pt-input--time num prob-heure-inp',
      onInput: (v) => {
        ed.heure = v;
        ed.erreur = '';
      },
      onChange: (v) => {
        ed.heure = v || cibleAff.debut || '05:00';
      },
    });
    contenuSpecifique = el('div', { className: 'row prob-field-row' }, [
      el('label', { className: 'prob-field-lbl', attrs: { for: `prob-heure-${prob.id}` }, text: 'Nouveau départ' }),
      champH,
    ]);
  } else if (ed.mode === 'date') {
    const auj = aujourdHuiIso();
    const inpDate = el('input', {
      className: 'prob-date-input',
      attrs: {
        id: `prob-date-${prob.id}`,
        type: 'date',
        min: auj,
        value: ed.date || prob.date,
        'aria-label': 'Nouvelle date',
      },
      on: {
        change: (e) => {
          ed.date = e.target.value;
          ed.erreur = '';
        },
      },
    });
    contenuSpecifique = el('div', { className: 'row prob-field-row' }, [
      el('label', { className: 'prob-field-lbl', attrs: { for: `prob-date-${prob.id}` }, text: 'Nouvelle date' }),
      inpDate,
    ]);
  }

  const texteErreur = typeof ed.erreur === 'string' ? ed.erreur.trim() : '';
  const erreurNode = texteErreur !== ''
    ? el('p', { className: 'prob-edit__err', text: texteErreur, attrs: { role: 'alert' } })
    : null;

  const btnValider = el('button', {
    type: 'button',
    className: 'pill pk prob-edit__submit',
    attrs: { disabled: Boolean(ed.saving) },
    on: {
      click: async () => {
        if (ed.saving) return;
        const nouvelleDate = ed.mode === 'date' ? String(ed.date || prob.date) : String(prob.date);
        const nouvelleHeure = ed.mode === 'heure' ? String(ed.heure || '') : String(cibleAff.debut || '05:00');
        const nouveauChauffeur = ed.mode === 'chauffeur' ? String(ed.chauffeurId || '') : String(prob.chauffeur?.id || '');

        if (!validerHeure24(nouvelleHeure)) {
          ed.erreur = 'Heure invalide (format 00:00 – 23:59).';
          rafraichirCarte();
          return;
        }
        if (nouvelleDate < aujourdHuiIso()) {
          ed.erreur = 'Choisissez une date à partir d’aujourd’hui.';
          rafraichirCarte();
          return;
        }
        if (!nouveauChauffeur) {
          ed.erreur = 'Sélectionnez un chauffeur.';
          rafraichirCarte();
          return;
        }

        ed.saving = true;
        ed.erreur = '';
        rafraichirCarte();

        try {
          const verif = await apiRequest('planning.verifier', {
            date: nouvelleDate,
            chauffeur_id: nouveauChauffeur,
            depart_prevu: nouvelleHeure,
            tourtype_id: cibleAff.tourtype_id,
            affectation_id: cibleAff.id,
          });
          if (verif?.niveau === 'chevauchement') {
            const enConflit = verif.autres?.find((a) => a.chevauche) ?? verif.autres?.[0];
            ed.saving = false;
            ed.erreur = `Toujours en conflit avec ${enConflit?.nom || 'une autre tournée'}`;
            rafraichirCarte();
            return;
          }

          await apiRequest('planning.modifier', {
            affectation_id: cibleAff.id,
            date: nouvelleDate,
            depart_prevu: nouvelleHeure,
            chauffeur_id: nouveauChauffeur,
          });

          notifierBureau('Problème réglé');
          animerDisparitionCarte(carte, prob.id, () => retirerLocalementEtRafraichir(prob.id));
        } catch (err) {
          ed.saving = false;
          if (err?.code === 'CONFLIT_HORAIRE') {
            const enConflit = err?.details?.autres?.find((a) => a.chevauche) ?? err?.details?.autres?.[0];
            ed.erreur = `Toujours en conflit avec ${enConflit?.nom || 'une autre tournée'}`;
          } else {
            ed.erreur = formaterErreurApi(err);
          }
          rafraichirCarte();
        }
      },
    },
  }, ed.saving
    ? [creerIndicateurActivite({ taille: 16, clair: true }), document.createTextNode(' Validation…')]
    : [document.createTextNode('Valider')]);

  if (contenuSpecifique) zone.append(contenuSpecifique);
  if (erreurNode) zone.append(erreurNode);
  zone.append(
    el('div', { className: 'prob-edit__foot' }, [
      el('button', {
        type: 'button',
        className: 'pill pg prob-edit__cancel',
        text: 'Fermer',
        on: {
          click: () => {
            editionParProbleme.delete(prob.id);
            rafraichirCarte();
          },
        },
      }),
      btnValider,
    ]),
  );

  return zone;
}

function construireCarteProbleme(prob, nomsTries) {
  const carte = el('div', { className: 'gc prob-card' });

  const remplirCarte = () => {
    clear(carte);
    const ed = editionParProbleme.get(prob.id) ?? null;
    const affs = Array.isArray(prob.affectations) ? prob.affectations : [];

    carte.append(el('div', { className: 'prob-card__head' }, [
      el('span', { className: 'prob-card__ic' }, [iconeProbleme(prob.type)]),
      el('div', { className: 'prob-card__titles' }, [
        el('div', { className: 'prob-card__title', text: titreProbleme(prob) }),
        el('div', { className: 'prob-card__msg', text: String(prob.message || '') }),
      ]),
    ]));

    if (prob.type === 'chevauchement' && affs.length >= 2) {
      const blocTours = el('div', { className: 'prob-tours' });
      for (const a of affs) {
        blocTours.append(el('div', { className: 'row prob-tour-row' }, [
          el('i', { className: 'dot', style: { background: couleurTournee(a.nom, nomsTries) }, attrs: { 'aria-hidden': 'true' } }),
          el('span', { className: 'prob-tour-row__nom ell', text: String(a.nom) }),
          el('span', { className: 'prob-tour-row__hor num', text: `${a.debut} → ${a.fin}` }),
        ]));
      }
      const friseWrap = el('div', { className: 'prob-frise-wrap' }, [
        creerMiniFrise({
          nouvelle: { debut: affs[1].debut, fin: affs[1].fin },
          autres: [{ debut: affs[0].debut, fin: affs[0].fin, chevauche: true }],
          afficherChevauchement: true,
        }),
      ]);
      carte.append(blocTours, friseWrap);
    }

    const ouvrirMode = async (mode) => {
      const courant = editionParProbleme.get(prob.id);
      if (courant && courant.mode === mode) {
        editionParProbleme.delete(prob.id);
        remplirCarte();
        return;
      }
      const cibleDefaut = affs[affs.length - 1] ?? affs[0];
      const etat = {
        mode,
        cibleId: String(cibleDefaut?.id ?? ''),
        date: prob.date,
        heure: cibleDefaut?.debut || '05:00',
        chauffeurId: prob.type === 'chauffeur_inactif' ? '' : String(prob.chauffeur?.id ?? ''),
        chauffeurs: chauffeursCache?.date === prob.date ? chauffeursCache.liste : null,
        chauffeursChargement: mode === 'chauffeur' && !(chauffeursCache?.date === prob.date),
        saving: false,
        erreur: '',
      };
      editionParProbleme.set(prob.id, etat);
      remplirCarte();
      if (mode === 'chauffeur' && etat.chauffeursChargement) {
        etat.chauffeurs = await chargerChauffeursDisponibles(prob.date);
        etat.chauffeursChargement = false;
        remplirCarte();
      }
    };

    const retirerDuPlanning = () => {
      const aff = affs[0];
      if (!aff) return;
      ouvrirAlerte({
        icone: 'trash',
        titre: 'Retirer du planning ?',
        message: `${aff.nom} sera retirée du ${formaterDateCourte(prob.date)}.`,
        boutons: [
          { libelle: 'Annuler', role: 'cancel' },
          {
            libelle: 'Retirer',
            role: 'destructive',
            onClick: async () => {
              try {
                await apiRequest('planning.unassign', { id: aff.id });
                notifierBureau('Problème réglé');
                animerDisparitionCarte(carte, prob.id, () => retirerLocalementEtRafraichir(prob.id));
              } catch (err) {
                notifierBureau(formaterErreurApi(err), { ton: 'danger' });
              }
            },
          },
        ],
      });
    };

    const garderAinsi = async () => {
      try {
        await apiRequest('planning.ignorer_probleme', {
          affectation_ids: affs.map((a) => a.id),
        });
        notifierBureau('Problème réglé');
        animerDisparitionCarte(carte, prob.id, () => retirerLocalementEtRafraichir(prob.id));
      } catch (err) {
        notifierBureau(formaterErreurApi(err), { ton: 'danger' });
      }
    };

    const actions = el('div', { className: 'prob-actions' });
    if (prob.type === 'chevauchement') {
      actions.append(
        el('button', {
          type: 'button',
          className: `pill pg prob-act-btn${ed?.mode === 'chauffeur' ? ' is-active' : ''}`,
          text: 'Changer de chauffeur',
          on: { click: () => void ouvrirMode('chauffeur') },
        }),
        el('button', {
          type: 'button',
          className: `pill pg prob-act-btn${ed?.mode === 'heure' ? ' is-active' : ''}`,
          text: 'Changer l’heure',
          on: { click: () => void ouvrirMode('heure') },
        }),
        el('button', {
          type: 'button',
          className: `pill pg prob-act-btn${ed?.mode === 'date' ? ' is-active' : ''}`,
          text: 'Changer la date',
          on: { click: () => void ouvrirMode('date') },
        }),
        el('button', {
          type: 'button',
          className: 'prob-link prob-link--gris',
          text: 'Garder ainsi',
          on: { click: () => void garderAinsi() },
        }),
      );
    } else if (prob.type === 'chauffeur_inactif') {
      actions.append(
        el('button', {
          type: 'button',
          className: `pill pg prob-act-btn${ed?.mode === 'chauffeur' ? ' is-active' : ''}`,
          text: 'Changer de chauffeur',
          on: { click: () => void ouvrirMode('chauffeur') },
        }),
        el('button', {
          type: 'button',
          className: 'prob-link prob-link--rouge',
          text: 'Retirer du planning',
          on: { click: retirerDuPlanning },
        }),
      );
    } else {
      actions.append(
        el('button', {
          type: 'button',
          className: 'pill pg prob-act-btn',
          text: 'Modifier la tournée',
          on: async () => {
            const aff = affs[0];
            if (!aff) return;
            const { openTourTypeDetail } = await import('../tourtype-actions.js');
            setState({ tourTypeOrigine: 'planning' });
            await openTourTypeDetail(aff.tourtype_id);
          },
        }),
        el('button', {
          type: 'button',
          className: 'prob-link prob-link--rouge',
          text: 'Retirer du planning',
          on: { click: retirerDuPlanning },
        }),
      );
    }
    carte.append(actions);

    if (ed) {
      const zoneEd = construireZoneEdition(prob, ed, carte, remplirCarte);
      if (zoneEd) carte.append(zoneEd);
    }
  };

  remplirCarte();
  return carte;
}

export function renderProblemes(root, state) {
  clear(root);

  if (!state.planningProblemes && !chargementEnCours) {
    chargementEnCours = true;
    void chargerProblemes()
      .catch(() => undefined)
      .finally(() => { chargementEnCours = false; });
  }

  const liste = Array.isArray(state.planningProblemes?.problemes) ? state.planningProblemes.problemes : [];
  const total = Number(state.planningProblemes?.total ?? liste.length ?? 0);
  const nomsTries = (Array.isArray(state.planningStats) ? state.planningStats : []).map((t) => t.nom);

  enregistrerGardeFermeture('problemes-screen', () => {
    if (getState().problemesOrigine === SCREENS.PLANNING) {
      setState({ screen: SCREENS.PLANNING, problemesOrigine: null });
      return false;
    }
    return true;
  });

  const header = barreTitre({ titre: 'Problèmes à régler' });
  const corps = el('div', { className: 'win-body prob-body' });

  if (total === 0) {
    corps.append(el('div', { className: 'prob-empty' }, [
      svgCocheVerte(40),
      el('div', { className: 'prob-empty__titre', text: 'Aucun problème' }),
      el('p', { className: 'prob-empty__sub', text: 'Le planning est en ordre' }),
    ]));
  } else {
    corps.append(el('p', {
      className: 'prob-subtitle',
      text: `${total} problème${total > 1 ? 's' : ''} à régler`,
    }));

    const parDate = new Map();
    for (const p of liste) {
      const d = String(p.date || '');
      const arr = parDate.get(d) ?? [];
      arr.push(p);
      parDate.set(d, arr);
    }

    for (const [dateIso, items] of parDate.entries()) {
      corps.append(el('p', { className: 'cap', text: legendeDateMajuscules(dateIso) }));
      for (const prob of items) {
        corps.append(construireCarteProbleme(prob, nomsTries));
      }
    }
  }

  root.append(header, corps);
}
