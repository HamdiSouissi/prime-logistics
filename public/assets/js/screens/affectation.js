// V1.3 Design LG — feuille « Affecter une tournée » fidèle à docs/maquettes/mobile-dispatcher/Affecter.html.

import { getState } from '../state.js';
import { getUtilisateur } from '../auth.js';
import { clear, el, icon } from '../ui/dom.js';
import {
  couleurTournee,
  formaterDureeEstimee,
  heureFinEstimee,
  initialesNom,
  nomCourt,
  prenomDe,
} from '../bureau-format.js';
import {
  enregistrerAffectation,
  fermerAffectation,
  patchAffectation,
  rechargerOptions,
  retirerAffectation,
} from '../planning-actions.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function libelleDateComplete(dateIso) {
  const date = new Date(`${dateIso}T12:00:00`);
  const texte = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  return texte.charAt(0).toUpperCase() + texte.slice(1);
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

function conflitsParAffectationId(affectations) {
  const parChauffeur = new Map();
  for (const aff of affectations) {
    const k = String(aff.chauffeur_id);
    const arr = parChauffeur.get(k) ?? [];
    arr.push(aff);
    parChauffeur.set(k, arr);
  }
  const set = new Set();
  for (const arr of parChauffeur.values()) {
    if (arr.length < 2) continue;
    for (let i = 1; i < arr.length; i += 1) {
      set.add(String(arr[i].id));
    }
  }
  return set;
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

function raisonTourneeType(tt, affectationsJour, conflitsSet) {
  const affs = affectationsJour.filter((a) => String(a.tourtype_id) === String(tt.id));
  const nbPoints = Number(tt.points_actifs) || 0;
  const duree = formaterDureeEstimee(tt.duree_estimee_s);
  if (affs.length === 0) {
    const morceaux = [];
    if (nbPoints > 0) morceaux.push(`${nbPoints} point${nbPoints > 1 ? 's' : ''}`);
    if (duree !== '') morceaux.push(duree);
    morceaux.push('sans chauffeur');
    return { texte: morceaux.join(' · '), priorite: 1 };
  }
  if (affs.some((a) => conflitsSet.has(String(a.id)))) {
    return { texte: 'À régler · conflit de chauffeur', priorite: 2 };
  }
  return { texte: `Déjà affectée à ${nomCourt(affs[0].chauffeur_nom)}`, priorite: 3 };
}

function etatChauffeur(compte, sheet, affectationsJour, tourtypeSelectionne, moi) {
  const autre = affectationsJour.find((a) => String(a.chauffeur_id) === String(compte.id)
    && String(a.id) !== String(sheet.affectationId ?? ''));
  if (autre) {
    return {
      texte: `Déjà sur la ${autre.tourtype_nom}`,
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
  const conflitsSet = conflitsParAffectationId(affectationsJour);

  const enfants = [
    el('h2', { className: 'affecter-title', attrs: { id: 'affecter-ttl' }, text: 'Affecter une tournée' }),
    el('p', { className: 'sub affecter-date', text: sheet ? libelleDateComplete(sheet.date) : '' }),
  ];

  if (chargement) {
    enfants.push(
      el('p', { className: 'cap', text: 'TOURNÉE TYPE' }),
      lignesChargement(3),
      el('p', { className: 'cap', text: 'CHAUFFEUR' }),
      lignesChargement(4),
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
  } else {
    const nomsTries = options.tourtypes.map((t) => t.nom);
    const tourtypesOrdonnes = [...options.tourtypes]
      .map((tt) => ({ tt, info: raisonTourneeType(tt, affectationsJour, conflitsSet) }))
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
          el('span', { className: 'sub num', text: info.texte }),
        ]),
        sel ? iconeCoche() : null,
      ]));
    }

    const tourtypeSelectionne = options.tourtypes.find((t) => String(t.id) === String(sheet?.tourtypeId)) ?? null;
    const comptesOrdonnes = [...options.comptes]
      .map((c) => ({ compte: c, etat: etatChauffeur(c, sheet, affectationsJour, tourtypeSelectionne, moi) }))
      .sort((a, b) => {
        const selA = String(a.compte.id) === String(sheet?.chauffeurId) ? 0 : 1;
        const selB = String(b.compte.id) === String(sheet?.chauffeurId) ? 0 : 1;
        if (selA !== selB) return selA - selB;
        if (a.etat.priorite !== b.etat.priorite) return a.etat.priorite - b.etat.priorite;
        return String(a.compte.nom).localeCompare(String(b.compte.nom), 'fr');
      });

    const chGroupe = el('div', { className: 'gc affecter-drivers', attrs: { role: 'radiogroup', 'aria-label': 'Chauffeur' } });
    for (const { compte, etat } of comptesOrdonnes) {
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
          el('span', { className: etat.classe, text: etat.texte }),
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
        el('input', {
          className: 'num affecter-depart-inp',
          attrs: {
            id: 'affectation-depart',
            type: 'text',
            inputmode: 'numeric',
            maxlength: '5',
            size: '5',
            value: sheet?.depart ?? '05:00',
            'aria-label': 'Heure de départ',
          },
          on: {
            change: (event) => {
              const val = event.currentTarget.value.trim();
              const ok = /^([01]\d|2[0-3]):[0-5]\d$/.test(val);
              patchAffectation({ depart: ok ? val : (sheet?.departDefaut ?? '05:00') });
            },
          },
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
          text: libelleSubmit,
          attrs: { disabled: !sheet?.tourtypeId || !sheet?.chauffeurId || Boolean(sheet?.saving) },
          on: { click: () => void enregistrerAffectation() },
        }),
      ]),
      sheet?.affectationId
        ? el('button', {
          type: 'button',
          className: 'pill affecter-remove',
          text: 'Retirer l’affectation',
          attrs: { disabled: Boolean(sheet?.saving) },
          on: { click: () => void retirerAffectation() },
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
