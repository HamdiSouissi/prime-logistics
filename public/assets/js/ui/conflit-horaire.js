// Composants partagés pour la détection et l'affichage des conflits d'horaires (Lots B, C & V1.3.x).
import { el } from './dom.js';
import { trapFocus } from './focus-trap.js';
import { couleurTournee } from '../bureau-format.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
let conflitIdSeq = 0;

/** Convertit « HH:MM » ou « ~HH:MM » en minutes depuis minuit. */
export function heureEnMinutes(hhmm) {
  const m = /(\d{2}):(\d{2})/.exec(String(hhmm ?? ''));
  if (!m) return 300;
  return Number(m[1]) * 60 + Number(m[2]);
}

function minutesEnHeure(min) {
  const mod = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(mod / 60);
  const m = mod % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function nettoyerHeure(hhmm) {
  return String(hhmm ?? '').replace(/^~/, '').trim();
}

/** Indique si deux plages horaires [debut1, fin1] et [debut2, fin2] se chevauchent. */
export function plagesSeChevauchent(d1, f1, d2, f2) {
  return d1 < f2 && d2 < f1;
}

/**
 * Indique si un chauffeur est libre sur le créneau demandé [debutStr, finStr].
 * `affectationsChauffeur` contient `{ debut, fin }`.
 */
export function estLibreSurCreneau(affectationsChauffeur, debutStr, finStr) {
  if (!Array.isArray(affectationsChauffeur) || affectationsChauffeur.length === 0) return true;
  const d1 = heureEnMinutes(debutStr);
  const f1 = Math.max(d1 + 1, heureEnMinutes(finStr));
  for (const aff of affectationsChauffeur) {
    const d2 = heureEnMinutes(aff?.debut ?? aff?.depart_prevu);
    const f2 = Math.max(d2 + 1, heureEnMinutes(aff?.fin ?? aff?.fin_estimee ?? aff?.debut));
    if (plagesSeChevauchent(d1, f1, d2, f2)) return false;
  }
  return true;
}

/**
 * Construit la mini frise horaire (hauteur 34 px) :
 * graduations aux extrémités, barres grises existantes, barre noire nouvelle,
 * et zone orange 35 % sur le chevauchement éventuel.
 */
export function creerMiniFrise({ nouvelle, autres = [], afficherChevauchement = true } = {}) {
  const plages = [];
  const dNouv = heureEnMinutes(nouvelle?.debut);
  const fNouv = Math.max(dNouv + 15, heureEnMinutes(nouvelle?.fin));
  plages.push({ d: dNouv, f: fNouv, nouvelle: true });

  for (const a of autres) {
    const d = heureEnMinutes(a?.debut);
    const f = Math.max(d + 15, heureEnMinutes(a?.fin));
    plages.push({ d, f, nouvelle: false, chevauche: Boolean(a?.chevauche) });
  }

  let minT = Math.min(...plages.map((p) => p.d));
  let maxT = Math.max(...plages.map((p) => p.f));
  if (maxT - minT < 60) maxT = minT + 60;
  // Arrondi léger à la demi-heure pour des graduations propres.
  const minGrad = Math.floor(minT / 30) * 30;
  const maxGrad = Math.ceil(maxT / 30) * 30;
  const span = Math.max(30, maxGrad - minGrad);
  const pct = (t) => Math.max(0, Math.min(100, ((t - minGrad) / span) * 100));

  const piste = el('div', { className: 'pl-frise__track' });

  for (const p of plages) {
    if (p.nouvelle) continue;
    const left = pct(p.d);
    const width = Math.max(3, pct(p.f) - left);
    piste.append(el('span', {
      className: 'pl-frise__bar pl-frise__bar--exist',
      style: { left: `${left}%`, width: `${width}%` },
    }));

    if (afficherChevauchement) {
      const ovStart = Math.max(dNouv, p.d);
      const ovEnd = Math.min(fNouv, p.f);
      if (ovStart < ovEnd) {
        const oLeft = pct(ovStart);
        const oWidth = Math.max(2, pct(ovEnd) - oLeft);
        piste.append(el('span', {
          className: 'pl-frise__overlap',
          style: { left: `${oLeft}%`, width: `${oWidth}%` },
        }));
      }
    }
  }

  const nLeft = pct(dNouv);
  const nWidth = Math.max(3, pct(fNouv) - nLeft);
  piste.append(el('span', {
    className: 'pl-frise__bar pl-frise__bar--new',
    style: { left: `${nLeft}%`, width: `${nWidth}%` },
  }));

  return el('div', { className: 'pl-frise', attrs: { 'aria-hidden': 'true' } }, [
    piste,
    el('div', { className: 'pl-frise__labels num' }, [
      el('span', { text: minutesEnHeure(minGrad) }),
      el('span', { text: minutesEnHeure(maxGrad) }),
    ]),
  ]);
}

function formaterSousTitreDate(prenom, dateIso) {
  const qui = String(prenom || 'Ce chauffeur').trim();
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateIso))) return qui;
  const dt = new Date(`${dateIso}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return qui;
  const jour = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(dt);
  return `${qui} · ${jour}`;
}

function maxChevauchementMinutes(nouvelle, autres) {
  const dNouv = heureEnMinutes(nouvelle?.debut);
  const fNouv = Math.max(dNouv, heureEnMinutes(nouvelle?.fin));
  let maxMin = 0;
  for (const a of autres) {
    const d = heureEnMinutes(a?.debut);
    const f = Math.max(d, heureEnMinutes(a?.fin));
    const ov = Math.min(fNouv, f) - Math.max(dNouv, d);
    if (ov > maxMin) maxMin = ov;
  }
  return maxMin;
}

function formaterDureeChevauchement(minutes) {
  const total = Math.max(1, Math.round(minutes));
  if (total < 60) return `Chevauchement de ${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0
    ? `Chevauchement de ${h} h ${String(m).padStart(2, '0')}`
    : `Chevauchement de ${h} h`;
}

function creerPastilleEntete(estChevauchement) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  if (estChevauchement) {
    svg.setAttribute('stroke', '#FF9500');
    svg.setAttribute('stroke-width', '2.1');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const tri = document.createElementNS(SVG_NS, 'path');
    tri.setAttribute('d', 'M12 3.5 2.5 20h19L12 3.5Z');
    const barre = document.createElementNS(SVG_NS, 'path');
    barre.setAttribute('d', 'M12 9.5v4.5');
    const point = document.createElementNS(SVG_NS, 'circle');
    point.setAttribute('cx', '12');
    point.setAttribute('cy', '17.2');
    point.setAttribute('r', '0.8');
    point.setAttribute('fill', '#FF9500');
    point.setAttribute('stroke', 'none');
    svg.append(tri, barre, point);
  } else {
    svg.setAttribute('stroke', '#0A84FF');
    svg.setAttribute('stroke-width', '2.1');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const cercle = document.createElementNS(SVG_NS, 'circle');
    cercle.setAttribute('cx', '12');
    cercle.setAttribute('cy', '12');
    cercle.setAttribute('r', '9');
    const barre = document.createElementNS(SVG_NS, 'path');
    barre.setAttribute('d', 'M12 11v6');
    const point = document.createElementNS(SVG_NS, 'circle');
    point.setAttribute('cx', '12');
    point.setAttribute('cy', '7.5');
    point.setAttribute('r', '1');
    point.setAttribute('fill', '#0A84FF');
    point.setAttribute('stroke', 'none');
    svg.append(cercle, barre, point);
  }

  return el('div', {
    className: `pl-conflit-badge ${estChevauchement ? 'pl-conflit-badge--warn' : 'pl-conflit-badge--info'}`,
    attrs: { 'aria-hidden': 'true' },
  }, [svg]);
}

function creerCarteTournee({ etiquette, nom, debut, fin, couleur }) {
  const horaire = `${nettoyerHeure(debut)} → ${nettoyerHeure(fin)}`;
  return el('div', { className: 'pl-conflit-card' }, [
    el('div', { className: 'pl-conflit-card__tag', text: etiquette }),
    el('div', { className: 'pl-conflit-card__row' }, [
      el('span', { className: 'pl-conflit-card__dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'pl-conflit-card__name', text: String(nom || 'Tournée') }),
      el('span', { className: 'pl-conflit-card__time num', text: horaire }),
    ]),
  ]);
}

/**
 * Ouvre l'alerte de conflit horaire Liquid Glass (« Conflit d'horaires » ou « Déjà une tournée ce jour-là »).
 * Retourne `{ fermer, setEnvoi, setErreur }`.
 */
export function ouvrirAlerteConflitHoraire({
  prenom,
  date = '',
  nomNouvelle = 'Nouvelle tournée',
  resultat,
  nomsTries = [],
  onChangerChauffeur,
  onChangerDateHeure,
  onConfirmer,
} = {}) {
  conflitIdSeq += 1;
  const titleId = `pl-conflit-title-${conflitIdSeq}`;
  const descId = `pl-conflit-desc-${conflitIdSeq}`;
  const estChevauchement = resultat?.niveau === 'chevauchement';
  const nouvelle = resultat?.nouvelle ?? { debut: '05:00', fin: '08:00' };
  const autres = Array.isArray(resultat?.autres) ? resultat.autres : [];

  const triesExistants = estChevauchement
    ? [...autres.filter((a) => a.chevauche), ...autres.filter((a) => !a.chevauche)]
    : autres;
  const visibles = triesExistants.slice(0, 3);
  const surplus = Math.max(0, triesExistants.length - 3);

  const cartesExist = visibles.map((a) => creerCarteTournee({
    etiquette: 'DÉJÀ PRÉVUE',
    nom: a.nom,
    debut: a.debut,
    fin: a.fin,
    couleur: couleurTournee(a.nom, nomsTries),
  }));

  const ligneSurplus = surplus > 0
    ? el('p', {
      className: 'pl-conflit-surplus',
      text: `+ ${surplus} autre${surplus > 1 ? 's' : ''} tournée${surplus > 1 ? 's' : ''} ce jour-là`,
    })
    : null;

  let ligneChevauchement = null;
  if (estChevauchement) {
    const chevMin = maxChevauchementMinutes(nouvelle, visibles);
    if (chevMin > 0) {
      ligneChevauchement = el('p', {
        className: 'pl-conflit-overlap-msg',
        text: formaterDureeChevauchement(chevMin),
      });
    }
  }

  const carteNouvelle = creerCarteTournee({
    etiquette: 'NOUVELLE',
    nom: nomNouvelle || 'Nouvelle tournée',
    debut: nouvelle.debut,
    fin: nouvelle.fin,
    couleur: '#1C1C1E',
  });

  const erreurNode = el('p', {
    className: 'pl-conflit-erreur',
    attrs: { hidden: 'hidden', role: 'alert' },
  });

  let fermee = false;
  let envoiEnCours = false;
  let backdrop = null;
  let dialog = null;
  let libererFocus = null;
  const precedentFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const fermer = () => {
    if (fermee) return;
    fermee = true;
    libererFocus?.();
    const reduit = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const finir = () => {
      backdrop?.remove();
    };
    if (!dialog || !backdrop || typeof dialog.animate !== 'function') {
      finir();
      return;
    }
    const duree = 160;
    const opts = { duration: duree, easing: 'ease-in', fill: 'forwards' };
    backdrop.animate([{ opacity: 1 }, { opacity: 0 }], opts);
    const anim = dialog.animate(
      reduit
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.97)' }],
      opts
    );
    anim.finished.then(finir, finir);
  };

  const api = {
    fermer,
    setEnvoi,
    setErreur,
  };

  const libelleConfirmer = estChevauchement ? 'Affecter quand même' : 'Confirmer';

  const btnChangerChauffeur = el('button', {
    type: 'button',
    className: 'pl-conflit-btn pl-conflit-btn--primary',
    text: 'Changer de chauffeur',
    on: {
      click: () => {
        if (envoiEnCours) return;
        fermer();
        onChangerChauffeur?.();
      },
    },
  });

  const btnChangerDateHeure = estChevauchement
    ? el('button', {
      type: 'button',
      className: 'pl-conflit-btn pl-conflit-btn--primary',
      text: 'Changer la date ou l’heure',
      on: {
        click: () => {
          if (envoiEnCours) return;
          fermer();
          onChangerDateHeure?.();
        },
      },
    })
    : null;

  const btnConfirmer = el('button', {
    type: 'button',
    className: `pl-conflit-btn ${estChevauchement ? 'pl-conflit-btn--danger' : 'pl-conflit-btn--bold'}`,
    text: libelleConfirmer,
    on: {
      click: () => {
        if (envoiEnCours) return;
        onConfirmer?.(api);
      },
    },
  });

  const tousBoutons = [btnChangerChauffeur, btnChangerDateHeure, btnConfirmer].filter(Boolean);

  function setEnvoi(actif) {
    envoiEnCours = Boolean(actif);
    if (fermee) return;
    if (envoiEnCours) {
      btnConfirmer.replaceChildren(
        el('span', { className: 'pl-conflit-spinner', attrs: { 'aria-hidden': 'true' } }),
        el('span', { text: 'Enregistrement…' })
      );
      btnConfirmer.classList.add('is-sending');
      for (const b of tousBoutons) {
        b.disabled = true;
        if (b !== btnConfirmer) b.classList.add('is-muted');
      }
    } else {
      btnConfirmer.textContent = libelleConfirmer;
      btnConfirmer.classList.remove('is-sending');
      for (const b of tousBoutons) {
        b.disabled = false;
        b.classList.remove('is-muted');
      }
    }
  }

  function setErreur(texte) {
    if (fermee) return;
    if (texte) {
      erreurNode.textContent = String(texte);
      erreurNode.hidden = false;
    } else {
      erreurNode.textContent = '';
      erreurNode.hidden = true;
    }
  }

  const actions = el('div', {
    className: `pl-conflit-actions ${estChevauchement ? 'pl-conflit-actions--stack' : 'pl-conflit-actions--split'}`,
  }, tousBoutons);

  dialog = el('div', {
    className: 'pl-conflit-dialog',
    attrs: {
      role: 'alertdialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      'aria-describedby': descId,
      tabindex: '-1',
    },
  }, [
    el('div', { className: 'pl-conflit-head' }, [
      creerPastilleEntete(estChevauchement),
      el('h2', {
        className: 'pl-conflit-title',
        attrs: { id: titleId },
        text: estChevauchement ? 'Conflit d’horaires' : 'Déjà une tournée ce jour-là',
      }),
      el('p', {
        className: 'pl-conflit-sub',
        attrs: { id: descId },
        text: formaterSousTitreDate(prenom, date),
      }),
    ]),
    el('div', { className: 'pl-conflit-list' }, [
      ...cartesExist,
      ligneSurplus,
      ligneChevauchement,
      carteNouvelle,
    ].filter(Boolean)),
    creerMiniFrise({ nouvelle, autres, afficherChevauchement: estChevauchement }),
    erreurNode,
    actions,
  ]);

  backdrop = el('div', {
    className: 'pl-conflit-backdrop',
    on: {
      click: (event) => {
        if (event.target === backdrop && !envoiEnCours) fermer();
      },
    },
  }, [dialog]);

  dialog.addEventListener('dialogclose', () => {
    if (!envoiEnCours) fermer();
  });

  document.body.append(backdrop);

  const reduit = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (typeof dialog.animate === 'function') {
    backdrop.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    dialog.animate(
      reduit
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [{ opacity: 0, transform: 'scale(0.94)' }, { opacity: 1, transform: 'scale(1)' }],
      { duration: 220, easing: 'cubic-bezier(.2,.9,.3,1.2)' }
    );
  }

  libererFocus = trapFocus(dialog, precedentFocus);
  btnConfirmer.focus({ preventScroll: true });

  return api;
}

/** Défile vers un élément et lance une brève pulsation bleue (600 ms). */
export function pulserElement(element, { focusTarget = null } = {}) {
  if (!element || typeof element.scrollIntoView !== 'function') return;
  const reduit = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ behavior: reduit ? 'auto' : 'smooth', block: 'center' });
  element.classList.remove('pl-pulse-focus');
  void element.offsetWidth;
  element.classList.add('pl-pulse-focus');
  window.setTimeout(() => {
    element.classList.remove('pl-pulse-focus');
  }, 620);
  if (focusTarget && typeof focusTarget.focus === 'function') {
    window.setTimeout(() => {
      focusTarget.focus({ preventScroll: true });
    }, reduit ? 0 : 120);
  }
}
