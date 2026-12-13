// V1.3 Design LG — feuille « Affecter une tournée » fidèle à docs/maquettes/mobile-dispatcher/Affecter.html.

import { getState } from '../state.js';
import { getUtilisateur } from '../auth.js';
import { clear, el, icon } from '../ui/dom.js';
import { creerChampHeure, validerHeure24 } from '../ui/heure-24h.js';
import { creerIndicateurActivite } from '../ui/lg-activity.js';
import { estLibreSurCreneau } from '../ui/conflit-horaire.js';
import { notifierBureau } from '../liquid-glass.js';
import {
  couleurTournee,
  formaterDureeEstimee,
  heureFinEstimee,
  initialesNom,
  nomCourt,
  prenomDe,
} from '../bureau-format.js';
import {
  affectationsPourDate,
  assurerSemaineEnCache,
  enregistrerAffectation,
  fermerAffectation,
  ouvrirConfirmationSuppressionPlanning,
  patchAffectation,
  patchAffectationSilencieux,
  rechargerOptions,
} from '../planning-actions.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function libelleDateComplete(dateIso) {
  const date = new Date(`${dateIso}T12:00:00`);
  const texte = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

function formaterDateCourte(dateIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateIso ?? ''))) return '';
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(`${dateIso}T12:00:00`));
}

function aujourdHuiIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function svgChevronDroit() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M9 5l7 7-7 7');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2.4');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function iconeCoche() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M5 12.5l4.5 4.5L19 7');
  path.setAttribute('stroke', '#0A0A0A');
  path.setAttribute('stroke-width', '2.6');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function chevauchementsParAffectationId(planningProblemes) {
  const liste = Array.isArray(planningProblemes?.problemes) ? planningProblemes.problemes : [];
  const map = new Map();
  for (const p of liste) {
    if (p?.type !== 'chevauchement') continue;
    const affs = Array.isArray(p.affectations) ? p.affectations : [];
    for (const aff of affs) {
      const id = String(aff?.id ?? '');
      if (id === '' || map.has(id)) continue;
      const autre = affs.find((a) => String(a?.id ?? '') !== id) ?? null;
      map.set(id, { probleme: p, autre });
    }
  }
  return map;
}

function phrasePret(sheet, options) {
  const chauffeur = options?.comptes?.find((c) => c.id === String(sheet?.chauffeurId));
  const nom = prenomDe(chauffeur?.nom);
  if (nom === '') return '';
  const today = new Date().toISOString().slice(0, 10);
  const demain = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  let quand;
  if (sheet.date === today) quand = 'ce matin';
  else if (sheet.date === demain) quand = 'demain matin';
  else quand = `${new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(new Date(`${sheet.date}T12:00:00`))} matin`;
  return `${nom} trouvera sa tournée prête ${quand}.`;
}

function raisonTourneeType(tt, affectationsJour, chevauchementParAffId) {
  const affs = affectationsJour.filter((a) => String(a.tourtype_id) === String(tt.id));
  const nbPoints = Number(tt.points_actifs) || 0;
  const duree = formaterDureeEstimee(tt.duree_estimee_s);
  if (affs.length === 0) {
    const morceaux = [];
    if (nbPoints > 0) morceaux.push(`${nbPoints} point${nbPoints > 1 ? 's' : ''}`);
    if (duree !== '') morceaux.push(duree);
    morceaux.push('sans chauffeur');
    return { texte: morceaux.join(' · '), priorite: 1, classe: 'sub num' };
  }
  for (const aff of affs) {
    const chevauchement = chevauchementParAffId.get(String(aff.id));
    if (chevauchement) {
      const autre = chevauchement.autre;
      const texte = autre
        ? `Chevauche ${autre.nom} · ${autre.debut} → ${autre.fin}`
        : String(chevauchement.probleme?.message || 'Chevauchement d’horaires');
      return { texte, priorite: 2, classe: 'affecter-opt__state--overlap num' };
    }
  }
  return { texte: `Déjà affectée à ${nomCourt(affs[0].chauffeur_nom)}`, priorite: 3, classe: 'sub num' };
}

function libelleOccupationChauffeur(aff, statsListe) {
  if (!aff) return '';
  const debut = aff.depart_prevu ? String(aff.depart_prevu).slice(0, 5) : '';
  const tt = Array.isArray(statsListe) ? statsListe.find((t) => String(t.id) === String(aff.tourtype_id)) : null;
  const dureeS = Number(aff.duree_estimee_s || tt?.duree_estimee_s || 0);
  const fin = aff.fin_estimee || (debut && dureeS > 0 ? heureFinEstimee(debut, dureeS) : '');
  return `A déjà ${aff.tourtype_nom}${debut ? ` · ${debut}${fin ? ` → ${fin}` : ''}` : ''}`;
}

function etatChauffeur(compte, sheet, affectationsJour, tourtypeSelectionne, moi, statsListe) {
  const autre = affectationsJour.find((a) => String(a.chauffeur_id) === String(compte.id)
    && String(a.id) !== String(sheet.affectationId ?? ''));
  if (autre) {
    return {
      texte: libelleOccupationChauffeur(autre, statsListe),
      classe: 'affecter-opt__state--brown',
      priorite: 3,
      estMoi: false,
    };
  }
  if (moi && String(compte.id) === String(moi.id)) {
    return {
      texte: 'Peut faire la tournée',
      classe: 'sub',
      priorite: 4,
      estMoi: true,
    };
  }
  const habituels = Array.isArray(tourtypeSelectionne?.chauffeurs_habituels) ? tourtypeSelectionne.chauffeurs_habituels : [];
  const connait = habituels.some((h) => String(h.id) === String(compte.id));
  if (connait && tourtypeSelectionne) {
    return {
      texte: `Libre · connaît déjà la ${tourtypeSelectionne.nom}`,
      classe: 'affecter-opt__state--green',
      priorite: 1,
      estMoi: false,
    };
  }
  return {
    texte: 'Libre · ne connaît pas cette tournée',
    classe: 'sub',
    priorite: 2,
    estMoi: false,
  };
}

function lignesChargement(nb) {
  const wrap = el('div', { className: 'gc' });
  for (let i = 0; i < nb; i += 1) {
    wrap.append(el('div', { className: 'opt' }, [el('span', { className: 'affecter-skel-bar' })]));
  }
  return wrap;
}

function ajusterHauteurListe(liste, maxLignes) {
  if (!liste) return true;
  const lignes = liste.querySelectorAll('.opt');
  const nb = Math.min(maxLignes, lignes.length);
  if (nb === 0) return true;
  let somme = 0;
  for (let i = 0; i < nb; i += 1) {
    const h = lignes[i].getBoundingClientRect().height;
    if (i === nb - 1 && nb < lignes.length) {
      const bord = parseFloat(getComputedStyle(lignes[i]).borderBottomWidth) || 0;
      const minH = parseFloat(getComputedStyle(lignes[i]).minHeight) || 0;
      somme += Math.max(minH, h - bord);
    } else {
      somme += h;
    }
  }
  if (somme <= 0) return false;
  liste.style.maxHeight = `${Math.round(somme)}px`;
  return true;
}

function ajusterHauteurListes(root) {
  const okTypes = ajusterHauteurListe(root.querySelector('.affecter-types'), 3);
  const okDrivers = ajusterHauteurListe(root.querySelector('.affecter-drivers'), 4);
  if (!okTypes || !okDrivers) {
    requestAnimationFrame(() => {
      ajusterHauteurListe(root.querySelector('.affecter-types'), 3);
      ajusterHauteurListe(root.querySelector('.affecter-drivers'), 4);
    });
  }
}

export function renderAffectation(root, state) {
  clear(root);
  const sheet = state.affectationSheet;
  const options = state.affectationOptions;
  const chargement = Boolean(state.affectationLoading);
  const moi = getUtilisateur();

  root.onclick = (event) => {
    if (event.target === root) fermerAffectation();
  };

  const jours = state.planningWeek?.days ?? [];
  const jour = sheet ? jours.find((d) => d.date === sheet.date) : null;
  const affectationsJour = jour?.affectations ?? [];
  const chevauchementParAffId = chevauchementsParAffectationId(state.planningProblemes);
  const estModification = Boolean(sheet?.affectationId);
  const estLectureSeule = estModification && Boolean(sheet?.statut && sheet.statut !== 'prevue');

  const enfants = [
    el('h2', {
      className: 'affecter-title',
      attrs: { id: 'affecter-ttl' },
      text: estModification ? 'Modifier la tournée' : 'Affecter une tournée',
    }),
    el('p', {
      className: 'sub affecter-date',
      text: estModification
        ? (sheet?.tourtypeNom || '')
        : (sheet ? libelleDateComplete(sheet.date) : ''),
    }),
  ];

  if (estLectureSeule) {
    const chauffeurNom = nomCourt(options?.comptes?.find((c) => c.id === String(sheet?.chauffeurId))?.nom || '');
    const msgStatut = sheet.statut === 'en_cours'
      ? `Tournée commencée à ${sheet.depart || '—'}`
      : (sheet.statut === 'terminee' ? 'Tournée terminée' : 'Tournée non faite');
    enfants.push(
      el('div', { className: 'notice notice--warning affecter-error' }, [
        icon('warning', 16),
        el('span', { text: msgStatut }),
      ]),
      el('div', { className: 'gc affecter-mod-gc' }, [
        el('div', { className: 'opt affecter-mod-row' }, [
          el('span', { className: 'affecter-depart-label', text: 'Date' }),
          el('span', { className: 'sub num', text: formaterDateCourte(sheet.date) }),
        ]),
        el('div', { className: 'opt affecter-mod-row' }, [
          el('span', { className: 'affecter-depart-label', text: 'Départ' }),
          el('span', { className: 'sub num', text: sheet.depart || '—' }),
        ]),
        chauffeurNom ? el('div', { className: 'opt affecter-mod-row' }, [
          el('span', { className: 'affecter-depart-label', text: 'Chauffeur' }),
          el('span', { className: 'sub', text: chauffeurNom }),
        ]) : null,
      ].filter(Boolean)),
      el('div', { className: 'affecter-actions' }, [
        el('button', {
          type: 'button',
          className: 'pill pk affecter-submit',
          text: 'Fermer',
          on: { click: () => fermerAffectation() },
        }),
      ]),
    );
  } else if (chargement) {
    enfants.push(
      el('p', { className: 'cap', text: estModification ? 'PARAMÈTRES' : 'TOURNÉE TYPE' }),
      lignesChargement(estModification ? 3 : 3),
      ...(estModification ? [] : [
        el('p', { className: 'cap', text: 'CHAUFFEUR' }),
        lignesChargement(4),
      ]),
    );
  } else if (!options) {
    enfants.push(
      el('div', { className: 'notice notice--warning affecter-error' }, [
        icon('warning', 16),
        el('span', { text: 'Listes indisponibles. Vérifiez votre connexion puis réessayez.' }),
      ]),
      el('div', { className: 'affecter-actions' }, [
        el('button', { type: 'button', className: 'pill pg affecter-cancel', text: 'Annuler', on: { click: () => fermerAffectation() } }),
        el('button', { type: 'button', className: 'pill pk affecter-submit', text: 'Réessayer', on: { click: () => void rechargerOptions() } }),
      ]),
    );
  } else if (estModification) {
    const tourtypeSelectionne = options.tourtypes.find((t) => String(t.id) === String(sheet?.tourtypeId)) ?? null;
    if (!sheet.tourtypeNom && tourtypeSelectionne?.nom) {
      enfants[1].textContent = tourtypeSelectionne.nom;
    }
    const chauffeursActifs = options.comptes.filter((c) => c.role === 'chauffeur' || String(c.id) === String(sheet?.chauffeurId));
    const chauffeurSel = options.comptes.find((c) => c.id === String(sheet?.chauffeurId));
    const affectationsDateCible = affectationsPourDate(sheet.date);
    const aujourdhui = aujourdHuiIso();

    const inputDateCache = el('input', {
      className: 'tl-date-native',
      attrs: {
        id: 'affectation-date',
        type: 'date',
        value: sheet.date,
        min: aujourdhui,
        'aria-label': 'Date de la tournée',
      },
      on: {
        change: (e) => {
          const val = e.target.value;
          if (!val || val < aujourdhui) {
            notifierBureau('Choisissez une date à partir d’aujourd’hui.', { ton: 'danger' });
            e.target.value = sheet.date;
            return;
          }
          if (val !== sheet.date) {
            patchAffectation({ date: val });
            void assurerSemaineEnCache(val);
          }
        },
      },
    });

    const btnDate = el('button', {
      type: 'button',
      className: 'affecter-mod-val',
      text: formaterDateCourte(sheet.date),
      on: {
        click: () => {
          if (typeof inputDateCache.showPicker === 'function') {
            try {
              inputDateCache.showPicker();
              return;
            } catch {
              // Repli clic/focus.
            }
          }
          inputDateCache.focus();
          inputDateCache.click();
        },
      },
    });

    let btnSubmit = null;
    const calculerDesactive = (departVal) => {
      const aChange = sheet.date !== sheet.initialDate
        || departVal !== sheet.initialDepart
        || String(sheet.chauffeurId ?? '') !== String(sheet.initialChauffeurId ?? '');
      return !aChange || !sheet.chauffeurId || !validerHeure24(departVal) || Boolean(sheet.saving);
    };

    const champHeure = creerChampHeure({
      valeur: sheet.depart ?? '05:00',
      id: 'affectation-depart',
      ariaLabel: 'Heure de départ',
      className: 'pt-input pt-input--time num affecter-depart-inp',
      onInput: (val) => {
        patchAffectationSilencieux({ depart: val });
        if (btnSubmit) btnSubmit.disabled = calculerDesactive(val);
      },
      onChange: (val) => {
        patchAffectation({ depart: val });
      },
    });

    const carteModif = el('div', { className: 'gc affecter-mod-gc' }, [
      el('div', { className: 'opt affecter-mod-row affecter-mod-date-wrap' }, [
        el('label', { className: 'affecter-depart-label', attrs: { for: 'affectation-date' }, text: 'Date' }),
        btnDate,
        inputDateCache,
      ]),
      el('label', { className: 'opt affecter-mod-row', attrs: { for: 'affectation-depart' } }, [
        el('span', { className: 'affecter-depart-label', text: 'Départ' }),
        champHeure,
      ]),
      el('button', {
        type: 'button',
        className: 'opt affecter-mod-row affecter-mod-driver-btn',
        attrs: { 'aria-expanded': String(Boolean(sheet.chauffeurPickerOpen)) },
        on: { click: () => patchAffectation({ chauffeurPickerOpen: !sheet.chauffeurPickerOpen }) },
      }, [
        el('span', { className: 'affecter-depart-label', text: 'Chauffeur' }),
        el('span', { className: 'affecter-mod-driver-val' }, [
          el('span', { text: nomCourt(chauffeurSel?.nom) || 'Choisir' }),
          svgChevronDroit(),
        ]),
      ]),
    ]);

    let listeChauffeurs = null;
    if (sheet.chauffeurPickerOpen) {
      listeChauffeurs = el('div', {
        className: 'gc affecter-drivers affecter-mod-drivers',
        attrs: { role: 'radiogroup', 'aria-label': 'Chauffeur' },
      });
      const statsListe = options.tourtypes ?? [];
      const creneau = sheet.trierLibresSurCreneau ? sheet.creneauConflit : null;
      const comptesTries = [...chauffeursActifs]
        .map((compte) => {
          const affs = affectationsDateCible.filter((a) => String(a.chauffeur_id) === String(compte.id)
            && String(a.id) !== String(sheet.affectationId)
            && (a.statut === 'prevue' || a.statut === 'en_cours'));
          const plages = affs.map((a) => {
            const d = a.depart_prevu ? String(a.depart_prevu).slice(0, 5) : '05:00';
            const tt = statsListe.find((t) => String(t.id) === String(a.tourtype_id));
            const f = a.fin_estimee || heureFinEstimee(d, Number(a.duree_estimee_s || tt?.duree_estimee_s || 0)) || d;
            return { debut: d, fin: f };
          });
          const libre = creneau ? estLibreSurCreneau(plages, creneau.debut, creneau.fin) : false;
          return { compte, autre: affs[0] ?? null, libre };
        })
        .sort((a, b) => {
          if (creneau && a.libre !== b.libre) return Number(b.libre) - Number(a.libre);
          return String(a.compte.nom).localeCompare(String(b.compte.nom), 'fr');
        });
      for (const { compte, autre, libre } of comptesTries) {
        const sel = String(compte.id) === String(sheet?.chauffeurId);
        const mentionOccupe = autre ? libelleOccupationChauffeur(autre, statsListe) : '';
        const radio = el('input', {
          className: 'rep-cb',
          attrs: {
            type: 'radio',
            name: 'affecter-chauffeur',
            value: String(compte.id),
            checked: sel,
            'aria-label': nomCourt(compte.nom),
          },
          on: {
            change: () => {
              patchAffectation({ chauffeurId: String(compte.id) });
            },
          },
        });
        const sousNode = creneau && libre
          ? el('span', { className: 'pl-libre-creneau', text: 'Libre sur ce créneau' })
          : (mentionOccupe ? el('span', { className: 'sub num', text: mentionOccupe }) : null);
        listeChauffeurs.append(el('label', { className: `opt${sel ? ' sel' : ''}` }, [
          el('span', { className: 'av', attrs: { 'aria-hidden': 'true' }, text: initialesNom(compte.nom) }),
          el('span', { className: 'affecter-opt__body' }, [
            el('span', { className: 'affecter-opt__title', text: nomCourt(compte.nom) }),
            sousNode,
          ]),
          radio,
        ]));
      }
    }

    btnSubmit = el('button', {
      type: 'button',
      className: 'pill pk affecter-submit',
      attrs: { disabled: calculerDesactive(sheet.depart) },
      on: { click: () => void enregistrerAffectation() },
    }, sheet?.saving
      ? [creerIndicateurActivite({ taille: 16, clair: true }), document.createTextNode(' Enregistrement…')]
      : [document.createTextNode('Enregistrer')]);

    enfants.push(
      carteModif,
      listeChauffeurs,
      sheet?.error
        ? el('div', { className: 'notice notice--error affecter-error' }, [icon('warning', 16), el('span', { text: sheet.error })])
        : null,
      el('div', { className: 'affecter-actions' }, [
        el('button', {
          type: 'button',
          className: 'pill pg affecter-cancel',
          text: 'Annuler',
          on: { click: () => fermerAffectation() },
        }),
        btnSubmit,
      ]),
      el('button', {
        type: 'button',
        className: 'pill affecter-remove',
        text: 'Supprimer du planning',
        attrs: { disabled: Boolean(sheet?.saving) },
        on: {
          click: () => {
            ouvrirConfirmationSuppressionPlanning(
              { id: sheet.tourtypeId, nom: sheet.tourtypeNom, ponctuelle: Boolean(sheet.ponctuelle) },
              { id: sheet.affectationId, chauffeur_nom: sheet.chauffeurNom || '', ponctuelle: Boolean(sheet.ponctuelle) },
              sheet.date,
              { onConfirme: () => fermerAffectation() },
            );
          },
        },
      }),
    );
  } else {
    const nomsTries = options.tourtypes.map((t) => t.nom);
    const tourtypesOrdonnes = [...options.tourtypes]
      .map((tt) => ({ tt, info: raisonTourneeType(tt, affectationsJour, chevauchementParAffId) }))
      .sort((a, b) => {
        const selA = String(a.tt.id) === String(sheet?.tourtypeId) ? 0 : 1;
        const selB = String(b.tt.id) === String(sheet?.tourtypeId) ? 0 : 1;
        if (selA !== selB) return selA - selB;
        if (a.info.priorite !== b.info.priorite) return a.info.priorite - b.info.priorite;
        return String(a.tt.nom).localeCompare(String(b.tt.nom), 'fr', { numeric: true });
      });

    const ttGroupe = el('div', { className: 'gc affecter-types', attrs: { role: 'radiogroup', 'aria-label': 'Tournée type' } });
    for (const { tt, info } of tourtypesOrdonnes) {
      const sel = String(tt.id) === String(sheet?.tourtypeId);
      ttGroupe.append(el('button', {
        type: 'button',
        className: `opt${sel ? ' sel' : ''}`,
        attrs: { role: 'radio', 'aria-checked': String(sel) },
        on: { click: () => { if (!sel) patchAffectation({ tourtypeId: tt.id }); } },
      }, [
        el('i', { className: 'dot', style: { background: couleurTournee(tt.nom, nomsTries) }, attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'affecter-opt__body' }, [
          el('span', { className: 'affecter-opt__title', text: tt.nom }),
          el('span', { className: info.classe || 'sub num', text: info.texte }),
        ]),
        sel ? iconeCoche() : null,
      ]));
    }

    const tourtypeSelectionne = options.tourtypes.find((t) => String(t.id) === String(sheet?.tourtypeId)) ?? null;
    const creneau = sheet?.trierLibresSurCreneau ? sheet?.creneauConflit : null;
    const comptesOrdonnes = [...options.comptes]
      .map((c) => {
        const etat = etatChauffeur(c, sheet, affectationsJour, tourtypeSelectionne, moi, options.tourtypes);
        const affs = affectationsJour.filter((a) => String(a.chauffeur_id) === String(c.id)
          && String(a.id) !== String(sheet.affectationId ?? '')
          && (a.statut === 'prevue' || a.statut === 'en_cours'));
        const plages = affs.map((a) => {
          const d = a.depart_prevu ? String(a.depart_prevu).slice(0, 5) : '05:00';
          const tt = options.tourtypes.find((t) => String(t.id) === String(a.tourtype_id));
          const f = a.fin_estimee || heureFinEstimee(d, Number(a.duree_estimee_s || tt?.duree_estimee_s || 0)) || d;
          return { debut: d, fin: f };
        });
        const libre = creneau ? estLibreSurCreneau(plages, creneau.debut, creneau.fin) : false;
        return { compte: c, etat, libre };
      })
      .sort((a, b) => {
        if (creneau && a.libre !== b.libre) return Number(b.libre) - Number(a.libre);
        const selA = String(a.compte.id) === String(sheet?.chauffeurId) ? 0 : 1;
        const selB = String(b.compte.id) === String(sheet?.chauffeurId) ? 0 : 1;
        if (selA !== selB) return selA - selB;
        if (a.etat.priorite !== b.etat.priorite) return a.etat.priorite - b.etat.priorite;
        return String(a.compte.nom).localeCompare(String(b.compte.nom), 'fr');
      });

    const chGroupe = el('div', { className: 'gc affecter-drivers', attrs: { role: 'radiogroup', 'aria-label': 'Chauffeur' } });
    for (const { compte, etat, libre } of comptesOrdonnes) {
      const sel = String(compte.id) === String(sheet?.chauffeurId);
      const nomAffiche = `${nomCourt(compte.nom)}${etat.estMoi ? ' (vous)' : ''}`;
      chGroupe.append(el('button', {
        type: 'button',
        className: `opt${sel ? ' sel' : ''}`,
        attrs: { role: 'radio', 'aria-checked': String(sel) },
        on: { click: () => { if (!sel) patchAffectation({ chauffeurId: compte.id }); } },
      }, [
        el('span', { className: 'av', attrs: { 'aria-hidden': 'true' }, text: initialesNom(compte.nom) }),
        el('span', { className: 'affecter-opt__body' }, [
          el('span', { className: 'affecter-opt__title', text: nomAffiche }),
          creneau && libre
            ? el('span', { className: 'pl-libre-creneau', text: 'Libre sur ce créneau' })
            : el('span', { className: etat.classe, text: etat.texte }),
        ]),
        sel ? iconeCoche() : null,
      ]));
    }

    const fin = tourtypeSelectionne
      ? heureFinEstimee(sheet?.depart, tourtypeSelectionne.duree_estimee_s)
      : '';

    const departGroupe = el('div', { className: 'gc affecter-depart-gc' }, [
      el('div', { className: 'opt' }, [
        el('label', { className: 'affecter-depart-label', attrs: { for: 'affectation-depart' }, text: 'Heure de départ' }),
        fin !== '' ? el('span', { className: 'num sub affecter-depart-fin', text: `fin ${fin}` }) : null,
        creerChampHeure({
          valeur: sheet?.depart ?? '05:00',
          id: 'affectation-depart',
          ariaLabel: 'Heure de départ',
          className: 'pt-input pt-input--time num affecter-depart-inp',
          onInput: (val) => patchAffectationSilencieux({ depart: val }),
          onChange: (val) => patchAffectation({ depart: val }),
        }),
      ]),
    ]);

    const chauffeurSel = options.comptes.find((c) => c.id === String(sheet?.chauffeurId));
    const libelleSubmit = sheet?.affectationId
      ? 'Enregistrer'
      : `Affecter à ${nomCourt(chauffeurSel?.nom) || '—'}`;
    const note = phrasePret(sheet, options);

    enfants.push(
      el('p', { className: 'cap', text: 'TOURNÉE TYPE' }),
      ttGroupe,
      el('p', { className: 'cap', text: 'CHAUFFEUR' }),
      chGroupe,
      departGroupe,
      sheet?.error
        ? el('div', { className: 'notice notice--error affecter-error' }, [icon('warning', 16), el('span', { text: sheet.error })])
        : null,
      el('div', { className: 'affecter-actions' }, [
        el('button', {
          type: 'button',
          className: 'pill pg affecter-cancel',
          text: 'Annuler',
          on: { click: () => fermerAffectation() },
        }),
        el('button', {
          type: 'button',
          className: 'pill pk affecter-submit',
          attrs: { disabled: !sheet?.tourtypeId || !sheet?.chauffeurId || Boolean(sheet?.saving) },
          on: { click: () => void enregistrerAffectation() },
        }, sheet?.saving
          ? [creerIndicateurActivite({ taille: 16, clair: true }), document.createTextNode(' Vérification…')]
          : [document.createTextNode(libelleSubmit)]),
      ]),
      sheet?.affectationId
        ? el('button', {
          type: 'button',
          className: 'pill affecter-remove',
          text: 'Supprimer du planning',
          attrs: { disabled: Boolean(sheet?.saving) },
          on: {
            click: () => {
              const tt = options.tourtypes.find((t) => String(t.id) === String(sheet.tourtypeId));
              const ch = options.chauffeurs.find((c) => String(c.id) === String(sheet.chauffeurId));
              ouvrirConfirmationSuppressionPlanning(
                { id: sheet.tourtypeId, nom: sheet.tourtypeNom || tt?.nom || 'cette tournée', ponctuelle: Boolean(sheet.ponctuelle || tt?.ponctuelle) },
                { id: sheet.affectationId, chauffeur_nom: sheet.chauffeurNom || ch?.nom || '', ponctuelle: Boolean(sheet.ponctuelle || tt?.ponctuelle) },
                sheet.date,
                { onConfirme: () => fermerAffectation() },
              );
            },
          },
        })
        : null,
      note !== '' ? el('p', { className: 'sub affecter-note', text: note }) : null,
    );
  }

  const voile = el('div', { className: 'affecter-voile', attrs: { 'aria-hidden': 'true' } });
  const dialog = el('div', {
    className: 'lg affecter-dialog',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'affecter-ttl' },
  }, enfants.filter(Boolean));

  root.append(voile, dialog);
  ajusterHauteurListes(root);
}
