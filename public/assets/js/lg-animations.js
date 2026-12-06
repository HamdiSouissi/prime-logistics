// V1.3 Design LG — Animations façon macOS (Web Animations API uniquement).
// Règles : uniquement transform, opacity, filter, clip-path ; will-change
// posé uniquement pendant l'animation ; toute navigation qui en interrompt une
// autre termine la précédente (animation.finish()) ; prefers-reduced-motion =
// simple fondu de 120 ms ; aucun effet côté chauffeur.

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
const HOVER_QUERY = '(hover: hover) and (pointer: fine)';

const willChangeCounts = new WeakMap();
const navActives = new Set();
const appuiParIcone = new WeakMap();
const rebondsActifs = new Map();
const glisserEtat = new WeakMap();
const hoverTimers = new WeakMap();

let entreeDepuisConnexion = false;

/** Indique si l'utilisateur demande la réduction des animations. */
export function estMouvementReduit() {
  return Boolean(globalThis.window?.matchMedia?.(REDUCED_QUERY)?.matches);
}

/** Indique si un élément de fenêtre ou feuille est en cours d'animation de sortie. */
export function estEnSortieBureau(node) {
  return Boolean(node?.classList?.contains('lg-anim-exit'));
}

function ajouterWillChange(el, props) {
  if (!el || !props || props.length === 0) return;
  let counts = willChangeCounts.get(el);
  if (!counts) {
    counts = new Map();
    willChangeCounts.set(el, counts);
  }
  for (const prop of props) {
    counts.set(prop, (counts.get(prop) ?? 0) + 1);
  }
  el.style.willChange = Array.from(counts.keys()).join(', ');
}

function retirerWillChange(el, props) {
  if (!el || !props || props.length === 0) return;
  const counts = willChangeCounts.get(el);
  if (!counts) return;
  for (const prop of props) {
    const next = (counts.get(prop) ?? 0) - 1;
    if (next <= 0) counts.delete(prop);
    else counts.set(prop, next);
  }
  if (counts.size === 0) {
    willChangeCounts.delete(el);
    el.style.willChange = '';
  } else {
    el.style.willChange = Array.from(counts.keys()).join(', ');
  }
}

function lancerAnimation(el, keyframes, options, { props = [], groupe = 'nav', onDone = null } = {}) {
  if (!el || typeof el.animate !== 'function') {
    onDone?.();
    return null;
  }
  ajouterWillChange(el, props);
  // Fluidité : pendant qu'une fenêtre se déplace ou change d'échelle, le flou d'arrière-plan
  // (recalculé à chaque image) est remplacé par un verre opaque équivalent (classe lg-en-vol).
  const vol = props.includes('transform') && el.classList?.contains('win');
  if (vol) el.classList.add('lg-en-vol');
  let anim;
  try {
    anim = el.animate(keyframes, options);
  } catch {
    if (vol) el.classList.remove('lg-en-vol');
    retirerWillChange(el, props);
    onDone?.();
    return null;
  }

  let terminee = false;
  let entry = null;

  const nettoyer = () => {
    if (terminee) return;
    terminee = true;
    if (vol) el.classList.remove('lg-en-vol');
    retirerWillChange(el, props);
    if (entry) navActives.delete(entry);
    onDone?.(anim);
  };

  entry = {
    anim,
    finalize: () => {
      if (terminee) return;
      try {
        anim.finish();
      } catch {
        try {
          anim.cancel();
        } catch {
          // animation déjà arrêtée
        }
      }
      nettoyer();
    },
  };

  if (groupe === 'nav') {
    navActives.add(entry);
  }

  anim.addEventListener('finish', nettoyer, { once: true });
  anim.addEventListener('cancel', nettoyer, { once: true });
  return anim;
}

/** Termine immédiatement toute animation de navigation en cours (animation.finish()). */
export function terminerNavigationEnCours() {
  const liste = Array.from(navActives);
  for (const entry of liste) {
    entry.finalize();
  }
}

function calculerDeltaVersIcone(winEl, dockEl, cle) {
  if (!winEl || !dockEl || !cle) return null;
  const winRect = winEl.getBoundingClientRect();
  if (winRect.width <= 0 || winRect.height <= 0) return null;

  const icone = dockEl.querySelector(`.di[data-cle="${cle}"] .ic`);
  const dockRect = dockEl.getBoundingClientRect();
  if (!icone || dockRect.width <= 0) return null;

  const icRect = icone.getBoundingClientRect();
  const minX = dockRect.left + 32;
  const maxX = dockRect.right - 32;
  const icCenterX = Math.max(minX, Math.min(maxX, icRect.left + icRect.width / 2));
  const icCenterY = icRect.top + icRect.height / 2;

  const winCenterX = winRect.left + winRect.width / 2;
  const winCenterY = winRect.top + winRect.height / 2;

  return {
    dx: Math.round((icCenterX - winCenterX) * 10) / 10,
    dy: Math.round((icCenterY - winCenterY) * 10) / 10,
  };
}

function estHoverOrdi() {
  return Boolean(globalThis.window?.matchMedia?.(HOVER_QUERY)?.matches);
}

function poserWillChangeSurvol(ic, actif) {
  if (!ic) return;
  const precedent = hoverTimers.get(ic);
  if (precedent) {
    clearTimeout(precedent);
    hoverTimers.delete(ic);
  }
  if (actif) {
    if (!ic.dataset.lgHoverWc) {
      ic.dataset.lgHoverWc = '1';
      ajouterWillChange(ic, ['transform']);
    }
    return;
  }
  const timer = window.setTimeout(() => {
    hoverTimers.delete(ic);
    if (ic.dataset.lgHoverWc === '1') {
      delete ic.dataset.lgHoverWc;
      retirerWillChange(ic, ['transform']);
    }
  }, 140);
  hoverTimers.set(ic, timer);
}

/** B1 (appui / relâché) et B8 (will-change temporaire au survol ordinateur) sur le Dock. */
export function attacherInteractionsDock(dock) {
  if (!dock || dock.dataset.lgAnimDock === '1') return;
  dock.dataset.lgAnimDock = '1';

  const relacher = (item) => {
    const ic = item?.querySelector('.ic');
    if (!ic) return;
    const prev = appuiParIcone.get(ic);
    if (!prev) return;
    appuiParIcone.delete(ic);
    const courant = getComputedStyle(ic).transform;
    const depart = courant && courant !== 'none' ? courant : 'scale(.88)';
    try {
      prev.cancel();
    } catch {
      // déjà annulée
    }
    if (estMouvementReduit()) return;
    lancerAnimation(
      ic,
      [{ transform: depart }, { transform: 'scale(1)' }],
      { duration: 240, easing: 'cubic-bezier(.34, 1.56, .64, 1)' },
      { props: ['transform'], groupe: 'dock-press' },
    );
  };

  dock.addEventListener('pointerdown', (event) => {
    if (estMouvementReduit()) return;
    const item = event.target?.closest?.('.di');
    const ic = item?.querySelector('.ic');
    if (!ic) return;
    if (estHoverOrdi() && event.pointerType === 'mouse') {
      ic.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(.72)', offset: 0.35 }, { filter: 'brightness(1)' }], { duration: 260, easing: 'ease-out' });
      return;
    }
    const prev = appuiParIcone.get(ic);
    if (prev) {
      try {
        prev.cancel();
      } catch {
        // déjà annulée
      }
    }
    const anim = lancerAnimation(
      ic,
      [{ transform: 'scale(1)' }, { transform: 'scale(.88)' }],
      { duration: 90, easing: 'ease-out', fill: 'forwards' },
      { props: ['transform'], groupe: 'dock-press' },
    );
    if (anim) appuiParIcone.set(ic, anim);
  });

  dock.addEventListener('pointerup', (event) => {
    relacher(event.target?.closest?.('.di'));
  });
  dock.addEventListener('pointercancel', (event) => {
    relacher(event.target?.closest?.('.di'));
  });
  dock.addEventListener('pointerleave', (event) => {
    if (event.target instanceof Element) {
      const item = event.target.closest('.di');
      if (item) relacher(item);
    }
  }, true);

  dock.addEventListener('pointerenter', (event) => {
    if (!estHoverOrdi() || estMouvementReduit()) return;
    const item = event.target instanceof Element ? event.target.closest('.di') : null;
    if (!item) return;
    poserWillChangeSurvol(item.querySelector('.ic'), true);
  }, true);

  dock.addEventListener('pointerleave', (event) => {
    if (!estHoverOrdi()) return;
    const item = event.target instanceof Element ? event.target.closest('.di') : null;
    if (!item) return;
    poserWillChangeSurvol(item.querySelector('.ic'), false);
  }, true);
}

/** B2 : Rebond de lancement d'une icône du Dock pendant le chargement des données. */
export function demarrerRebondDock(cle, dock = document.getElementById('lg-dock')) {
  if (!cle || !dock || estMouvementReduit()) return;
  const ic = dock.querySelector(`.di[data-cle="${cle}"] .ic`);
  if (!ic) return;
  const existant = rebondsActifs.get(cle);
  if (existant?.loading) return;

  const etat = { loading: true, cycles: 0, anim: null, ic };
  rebondsActifs.set(cle, etat);

  const jouerCycle = () => {
    if (rebondsActifs.get(cle) !== etat || !etat.loading || etat.cycles >= 10 || !ic.isConnected) {
      if (rebondsActifs.get(cle) === etat) rebondsActifs.delete(cle);
      return;
    }
    etat.cycles += 1;
    etat.anim = lancerAnimation(
      ic,
      [
        { transform: 'translateY(0)' },
        { transform: 'translateY(-14px)', offset: 0.3 },
        { transform: 'translateY(0)', offset: 0.58 },
        { transform: 'translateY(-7px)', offset: 0.78 },
        { transform: 'translateY(0)', offset: 1 },
      ],
      { duration: 700, easing: 'ease-in-out' },
      {
        props: ['transform'],
        groupe: 'rebond',
        onDone: () => {
          if (rebondsActifs.get(cle) !== etat) return;
          if (etat.loading && etat.cycles < 10 && !estMouvementReduit()) {
            jouerCycle();
          } else {
            rebondsActifs.delete(cle);
          }
        },
      },
    );
  };

  jouerCycle();
}

/** Arrête le rebond de lancement à la fin du cycle en cours (ou immédiatement). */
export function arreterRebondDock(cle, { immediat = false } = {}) {
  const etat = rebondsActifs.get(cle);
  if (!etat) return;
  etat.loading = false;
  if (immediat) {
    rebondsActifs.delete(cle);
    try {
      etat.anim?.finish();
    } catch {
      try {
        etat.anim?.cancel();
      } catch {
        // déjà terminée
      }
    }
  }
}

/** B2 / B10 : Effet Échelle à l'ouverture d'une fenêtre (ou fondu 120 ms en reduced-motion). */
export function animerOuvertureEchelle(winEl, dockEl, cle, { delay = 0, deltaOverride = null } = {}) {
  if (!winEl) return;

  if (estMouvementReduit()) {
    lancerAnimation(
      winEl,
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 120, easing: 'ease-out' },
      { props: ['opacity'], groupe: 'nav' },
    );
    return;
  }

  const delta = deltaOverride ?? calculerDeltaVersIcone(winEl, dockEl, cle);
  if (!delta) {
    lancerAnimation(
      winEl,
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 120, easing: 'ease-out' },
      { props: ['opacity'], groupe: 'nav' },
    );
    return;
  }

  const depart = `translate(${delta.dx}px, ${delta.dy}px) scale(.12)`;
  const keyframes = delay > 0
    ? [
      { transform: depart, opacity: 0, offset: 0 },
      { transform: depart, opacity: 0.3, offset: 0.01 },
      { transform: 'none', opacity: 1, offset: 1 },
    ]
    : [
      { transform: depart, opacity: 0.3 },
      { transform: 'none', opacity: 1 },
    ];

  lancerAnimation(
    winEl,
    keyframes,
    {
      duration: 420,
      delay,
      easing: 'cubic-bezier(.32, .72, 0, 1)',
      fill: delay > 0 ? 'backwards' : 'none',
    },
    { props: ['transform', 'opacity'], groupe: 'nav' },
  );

  const corps = winEl.querySelector('.win-body');
  if (corps) {
    lancerAnimation(
      corps,
      [
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: 0.4 },
        { opacity: 1, offset: 1 },
      ],
      {
        duration: 300,
        delay,
        easing: 'ease-out',
        fill: delay > 0 ? 'backwards' : 'none',
      },
      { props: ['opacity'], groupe: 'nav' },
    );
  }
}

/** B3 + B2 : Quitter un écran (effet Génie) puis ouvrir le suivant (effet Échelle à +120 ms). */
export function animerTransitionDock({ dock, oldRoot, oldCle, newRoot, newCle }) {
  terminerNavigationEnCours();
  if (oldCle) arreterRebondDock(oldCle, { immediat: true });
  if (!newRoot) return;

  if (estMouvementReduit()) {
    if (oldRoot && oldRoot !== newRoot) {
      oldRoot.classList.remove('lg-anim-exit');
      oldRoot.hidden = true;
    }
    animerOuvertureEchelle(newRoot, dock, newCle);
    return;
  }

  if (oldRoot && oldRoot !== newRoot) {
    oldRoot.hidden = false;
    oldRoot.classList.add('lg-anim-exit');
    const deltaSortie = calculerDeltaVersIcone(oldRoot, dock, oldCle);
    if (deltaSortie) {
      const skew = deltaSortie.dx >= 0 ? -6 : 6;
      lancerAnimation(
        oldRoot,
        [
          { transform: 'none', opacity: 1, offset: 0 },
          {
            transform: `translate(${(deltaSortie.dx * 0.4).toFixed(1)}px, ${(deltaSortie.dy * 0.4).toFixed(1)}px) scale(.7, .55) skewX(${skew}deg)`,
            opacity: 0.9,
            offset: 0.45,
          },
          {
            transform: `translate(${deltaSortie.dx.toFixed(1)}px, ${deltaSortie.dy.toFixed(1)}px) scale(.06, .03)`,
            opacity: 0,
            offset: 1,
          },
        ],
        { duration: 380, easing: 'cubic-bezier(.5, 0, .2, 1)', fill: 'forwards' },
        {
          props: ['transform', 'opacity'],
          groupe: 'nav',
          onDone: (anim) => {
            if (oldRoot.classList.contains('lg-anim-exit')) {
              oldRoot.classList.remove('lg-anim-exit');
              if (oldRoot !== newRoot) oldRoot.hidden = true;
            }
            try {
              anim?.cancel();
            } catch {
              // déjà annulée
            }
          },
        },
      );
    } else {
      oldRoot.classList.remove('lg-anim-exit');
      oldRoot.hidden = true;
    }
  }

  animerOuvertureEchelle(newRoot, dock, newCle, { delay: 120 });
}

/** B4 : Ouverture d'une feuille (Affecter, Mot de passe oublié). */
export function animerOuvertureFeuille(sheetEl, backdropEl = null) {
  terminerNavigationEnCours();
  if (estMouvementReduit()) {
    if (backdropEl) {
      lancerAnimation(backdropEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' }, { props: ['opacity'], groupe: 'nav' });
    }
    if (sheetEl) {
      lancerAnimation(sheetEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' }, { props: ['opacity'], groupe: 'nav' });
    }
    return;
  }

  if (backdropEl) {
    lancerAnimation(
      backdropEl,
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 200, easing: 'ease-out' },
      { props: ['opacity'], groupe: 'nav' },
    );
  }
  if (sheetEl) {
    lancerAnimation(
      sheetEl,
      [
        { transform: 'translateY(-24px) scaleY(.96)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 260, easing: 'cubic-bezier(.2, .9, .3, 1)' },
      { props: ['transform', 'opacity'], groupe: 'nav' },
    );
  }
}

/** B4 : Fermeture d'une feuille (180 ms inverse, ou fondu 120 ms en reduced-motion). */
export function animerFermetureFeuille(sheetEl, backdropEl = null, onDone = null) {
  terminerNavigationEnCours();
  if (!sheetEl && !backdropEl) {
    onDone?.();
    return;
  }

  const duree = estMouvementReduit() ? 120 : 180;
  let fait = false;
  const finir = (anim) => {
    if (!fait) {
      fait = true;
      onDone?.();
    }
    try {
      anim?.cancel();
    } catch {
      // déjà annulée
    }
  };

  if (backdropEl) {
    lancerAnimation(
      backdropEl,
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: duree, easing: 'ease-in', fill: 'forwards' },
      {
        props: ['opacity'],
        groupe: 'nav',
        onDone: (anim) => {
          if (!sheetEl) finir(anim);
          else {
            try {
              anim?.cancel();
            } catch {
              // déjà annulée
            }
          }
        },
      },
    );
  }

  if (sheetEl) {
    const keyframes = estMouvementReduit()
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
        { transform: 'none', opacity: 1 },
        { transform: 'translateY(-24px) scaleY(.96)', opacity: 0 },
      ];
    lancerAnimation(
      sheetEl,
      keyframes,
      { duration: duree, easing: 'ease-in', fill: 'forwards' },
      {
        props: estMouvementReduit() ? ['opacity'] : ['transform', 'opacity'],
        groupe: 'nav',
        onDone: finir,
      },
    );
  }
}

/** Alerte Apple : fondu du voile (160 ms) et ressort de la carte (.92 → 1 en 260 ms). */
export function animerOuvertureAlerte(alertEl, backdropEl = null) {
  terminerNavigationEnCours();
  if (estMouvementReduit()) {
    if (backdropEl) {
      lancerAnimation(backdropEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' }, { props: ['opacity'], groupe: 'nav' });
    }
    if (alertEl) {
      lancerAnimation(alertEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' }, { props: ['opacity'], groupe: 'nav' });
    }
    return;
  }

  if (backdropEl) {
    lancerAnimation(
      backdropEl,
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 160, easing: 'ease-out' },
      { props: ['opacity'], groupe: 'nav' },
    );
  }
  if (alertEl) {
    lancerAnimation(
      alertEl,
      [
        { transform: 'scale(.92)', opacity: 0 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: 260, easing: 'cubic-bezier(.2, 1.1, .3, 1)' },
      { props: ['transform', 'opacity'], groupe: 'nav' },
    );
  }
}

/** Alerte Apple : fermeture (140 ms ease-in, ou fondu 120 ms en reduced-motion). */
export function animerFermetureAlerte(alertEl, backdropEl = null, onDone = null) {
  terminerNavigationEnCours();
  if (!alertEl && !backdropEl) {
    onDone?.();
    return;
  }

  const duree = estMouvementReduit() ? 120 : 140;
  let fait = false;
  const finir = (anim) => {
    if (!fait) {
      fait = true;
      onDone?.();
    }
    try {
      anim?.cancel();
    } catch {
      // déjà annulée
    }
  };

  if (backdropEl) {
    lancerAnimation(
      backdropEl,
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: duree, easing: 'ease-in', fill: 'forwards' },
      {
        props: ['opacity'],
        groupe: 'nav',
        onDone: (anim) => {
          if (!alertEl) finir(anim);
          else {
            try {
              anim?.cancel();
            } catch {
              // déjà annulée
            }
          }
        },
      },
    );
  }

  if (alertEl) {
    const keyframes = estMouvementReduit()
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
        { transform: 'scale(1)', opacity: 1 },
        { transform: 'scale(.96)', opacity: 0 },
      ];
    lancerAnimation(
      alertEl,
      keyframes,
      { duration: duree, easing: 'ease-in', fill: 'forwards' },
      {
        props: estMouvementReduit() ? ['opacity'] : ['transform', 'opacity'],
        groupe: 'nav',
        onDone: finir,
      },
    );
  }
}

/** B5 : Entrée d'une notification Liquid Glass. */
export function animerEntreeNotification(notifEl) {
  if (!notifEl) return;
  if (estMouvementReduit()) {
    lancerAnimation(
      notifEl,
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 120, easing: 'ease-out' },
      { props: ['opacity'], groupe: 'notif' },
    );
    return;
  }
  lancerAnimation(
    notifEl,
    [
      { transform: 'translateY(-20px) scale(.96)', opacity: 0 },
      { transform: 'translateY(0) scale(1)', opacity: 1 },
    ],
    { duration: 380, easing: 'cubic-bezier(.2, .9, .3, 1.2)' },
    { props: ['transform', 'opacity'], groupe: 'notif' },
  );
}

/** B5 : Sortie d'une notification vers le haut. */
export function animerSortieNotification(notifEl, onDone = null, departY = 0) {
  if (!notifEl) {
    onDone?.();
    return;
  }
  const keyframes = estMouvementReduit()
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
      { transform: `translateY(${departY}px)`, opacity: 1 },
      { transform: 'translateY(-20px) scale(.96)', opacity: 0 },
    ];
  lancerAnimation(
    notifEl,
    keyframes,
    { duration: estMouvementReduit() ? 120 : 220, easing: 'ease-in', fill: 'forwards' },
    {
      props: estMouvementReduit() ? ['opacity'] : ['transform', 'opacity'],
      groupe: 'notif',
      onDone: (anim) => {
        notifEl.style.transform = '';
        onDone?.();
        try {
          anim?.cancel();
        } catch {
          // déjà annulée
        }
      },
    },
  );
}

/** B5 : Glisser vers le haut pour fermer une notification En direct. */
export function attacherGlisserNotification(notifEl, onDismiss) {
  if (!notifEl) return;
  const existant = glisserEtat.get(notifEl);
  if (existant) {
    existant.onDismiss = onDismiss;
    return;
  }
  const etat = {
    onDismiss,
    actif: false,
    pointerId: null,
    departY: 0,
    dy: 0,
  };
  glisserEtat.set(notifEl, etat);

  const reinitialiser = () => {
    etat.actif = false;
    etat.pointerId = null;
    if (etat.dy !== 0) {
      if (estMouvementReduit()) {
        notifEl.style.transform = '';
      } else {
        const dyCourant = etat.dy;
        notifEl.style.transform = '';
        lancerAnimation(
          notifEl,
          [{ transform: `translateY(${dyCourant}px)` }, { transform: 'translateY(0)' }],
          { duration: 180, easing: 'ease-out' },
          { props: ['transform'], groupe: 'notif' },
        );
      }
    }
    etat.dy = 0;
  };

  notifEl.addEventListener('pointerdown', (event) => {
    if (event.target?.closest?.('button')) return;
    etat.actif = true;
    etat.pointerId = event.pointerId;
    etat.departY = event.clientY;
    etat.dy = 0;
    try {
      notifEl.setPointerCapture(event.pointerId);
    } catch {
      // capture non disponible
    }
  });

  notifEl.addEventListener('pointermove', (event) => {
    if (!etat.actif || event.pointerId !== etat.pointerId) return;
    const brut = event.clientY - etat.departY;
    etat.dy = Math.min(0, brut);
    if (!estMouvementReduit()) {
      notifEl.style.transform = `translateY(${etat.dy}px)`;
    }
  });

  notifEl.addEventListener('pointerup', (event) => {
    if (!etat.actif || event.pointerId !== etat.pointerId) return;
    const dyFinal = etat.dy;
    etat.actif = false;
    etat.pointerId = null;
    etat.dy = 0;
    if (dyFinal <= -28) {
      notifEl.style.transform = '';
      animerSortieNotification(notifEl, () => etat.onDismiss?.(), dyFinal);
      return;
    }
    etat.dy = dyFinal;
    reinitialiser();
  });

  notifEl.addEventListener('pointercancel', () => {
    if (!etat.actif) return;
    reinitialiser();
  });
}

/** B6 : Navigation dans une fenêtre (avant = +28 px, retour = -28 px). */
export function animerContenuFenetre(containerEl, direction = 'avant') {
  terminerNavigationEnCours();
  if (!containerEl) return;
  const cible = containerEl.querySelector('.win-body') ?? containerEl;

  if (estMouvementReduit()) {
    lancerAnimation(
      cible,
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 120, easing: 'ease-out' },
      { props: ['opacity'], groupe: 'nav' },
    );
    return;
  }

  const dx = direction === 'retour' ? -28 : 28;
  lancerAnimation(
    cible,
    [
      { transform: `translateX(${dx}px)`, opacity: 0 },
      { transform: 'translateX(0)', opacity: 1 },
    ],
    { duration: 240, easing: 'ease-out' },
    { props: ['transform', 'opacity'], groupe: 'nav' },
  );
}

/** B7 : Sortie de Connexion avant l'arrivée sur le bureau. */
export async function animerSortieConnexion(winEl, creditEl = null) {
  entreeDepuisConnexion = true;
  if (!winEl) return;

  const reduit = estMouvementReduit();
  const duree = reduit ? 120 : 200;
  const keyframesWin = reduit
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(.96)', opacity: 0 },
    ];

  const promesses = [];
  const animWin = lancerAnimation(
    winEl,
    keyframesWin,
    { duration: duree, easing: 'ease-in', fill: 'forwards' },
    { props: reduit ? ['opacity'] : ['transform', 'opacity'], groupe: 'auth' },
  );
  if (animWin?.finished) promesses.push(animWin.finished.catch(() => {}));

  if (creditEl) {
    const animCredit = lancerAnimation(
      creditEl,
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: duree, easing: 'ease-in', fill: 'forwards' },
      { props: ['opacity'], groupe: 'auth' },
    );
    if (animCredit?.finished) promesses.push(animCredit.finished.catch(() => {}));
  }

  await Promise.all(promesses);
}

/** Indique (et consomme) la transition en cours depuis Connexion vers le bureau. */
export function consommerEntreeDepuisConnexion() {
  const actif = entreeDepuisConnexion;
  entreeDepuisConnexion = false;
  return actif;
}

/** B7 : Entrée du bureau après Connexion (Dock monte, puis Échelle sur la fenêtre). */
export function animerEntreeBureau(dockEl, winEl, cle) {
  terminerNavigationEnCours();

  if (estMouvementReduit()) {
    if (dockEl) {
      lancerAnimation(dockEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' }, { props: ['opacity'], groupe: 'nav' });
    }
    if (winEl) {
      lancerAnimation(winEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' }, { props: ['opacity'], groupe: 'nav' });
    }
    return;
  }

  const delta = winEl && dockEl ? calculerDeltaVersIcone(winEl, dockEl, cle) : null;

  if (dockEl) {
    lancerAnimation(
      dockEl,
      [
        { transform: 'translateY(110%)', opacity: 0.6 },
        { transform: 'translateY(0)', opacity: 1 },
      ],
      { duration: 420, easing: 'cubic-bezier(.2, 1.1, .4, 1)' },
      { props: ['transform', 'opacity'], groupe: 'nav' },
    );
  }

  if (winEl) {
    animerOuvertureEchelle(winEl, dockEl, cle, { delay: 180, deltaOverride: delta });
  }
}
