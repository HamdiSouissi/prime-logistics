// Composants partagés pour la détection et l'affichage des conflits d'horaires (Lots B & C).
import { el } from './dom.js';
import { ouvrirAlerte } from './lg-alert.js';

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

/**
 * Ouvre l'alerte Apple appropriée (« Conflit d'horaires » ou « Déjà une tournée ce jour-là »).
 */
export function ouvrirAlerteConflitHoraire({
  prenom,
  resultat,
  onChangerChauffeur,
  onChangerDateHeure,
  onConfirmer,
} = {}) {
  const qui = String(prenom || 'Ce chauffeur').trim();
  const niveau = resultat?.niveau;
  const nouvelle = resultat?.nouvelle ?? { debut: '05:00', fin: '~08:00' };
  const autres = Array.isArray(resultat?.autres) ? resultat.autres : [];

  if (niveau === 'chevauchement') {
    const conflits = autres.filter((a) => a.chevauche);
    const cibles = conflits.length > 0 ? conflits : autres;
    const phrases = cibles.map((a) => (
      el('p', {
        className: 'tt-alert__msg',
        text: `${qui} a déjà ${a.nom} de ${a.debut} à ${a.fin}. La nouvelle tournée partirait à ${nouvelle.debut} (fin ${nouvelle.fin}).`,
      })
    ));
    const corps = el('div', { className: 'pl-conflit-corps' }, [
      ...phrases,
      creerMiniFrise({ nouvelle, autres, afficherChevauchement: true }),
    ]);

    return ouvrirAlerte({
      icone: 'warning',
      iconeTaille: 28,
      variante: 'apple',
      actionsAlign: 'stack',
      fermerSurBackdropSansAction: true,
      titre: 'Conflit d’horaires',
      corps,
      boutons: [
        {
          libelle: 'Changer de chauffeur',
          role: 'system',
          onClick: () => { onChangerChauffeur?.(); },
        },
        {
          libelle: 'Changer la date ou l’heure',
          role: 'system',
          onClick: () => { onChangerDateHeure?.(); },
        },
        {
          libelle: 'Affecter quand même',
          role: 'destructive-text',
          onClick: () => { onConfirmer?.(); },
        },
      ],
    });
  }

  const premiere = autres[0];
  const msg = premiere
    ? `${qui} a aussi ${premiere.nom} de ${premiere.debut} à ${premiere.fin}. Les horaires ne se chevauchent pas.`
    : `${qui} a déjà une autre tournée ce jour-là.`;

  return ouvrirAlerte({
    icone: 'info',
    iconeTaille: 28,
    variante: 'apple',
    actionsAlign: 'split',
    fermerSurBackdropSansAction: true,
    titre: 'Déjà une tournée ce jour-là',
    corps: el('div', { className: 'pl-conflit-corps' }, [
      el('p', { className: 'tt-alert__msg', text: msg }),
      creerMiniFrise({ nouvelle, autres, afficherChevauchement: false }),
    ]),
    boutons: [
      {
        libelle: 'Changer de chauffeur',
        role: 'system',
        onClick: () => { onChangerChauffeur?.(); },
      },
      {
        libelle: 'Confirmer',
        role: 'system-bold',
        onClick: () => { onConfirmer?.(); },
      },
    ],
  });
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
