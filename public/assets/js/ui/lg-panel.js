// Composant « panneau Apple » Liquid Glass réutilisable (bureau & chauffeur).
import { el } from './dom.js';
import { estMouvementReduit } from '../lg-animations.js';

let compteurPanneau = 0;

function estMobile() {
  return Boolean(globalThis.window?.matchMedia?.('(max-width: 600px)')?.matches);
}

function animerEntree(panelEl, backdropEl) {
  const reduit = estMouvementReduit();
  if (typeof backdropEl?.animate === 'function') {
    backdropEl.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: reduit ? 120 : 160, easing: 'ease-out' },
    );
  }
  if (typeof panelEl?.animate === 'function') {
    const mobile = estMobile();
    const keyframes = reduit
      ? [{ opacity: 0 }, { opacity: 1 }]
      : mobile
        ? [{ transform: 'translateY(100%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }]
        : [{ transform: 'scale(.96)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }];
    panelEl.animate(keyframes, {
      duration: reduit ? 120 : 240,
      easing: reduit ? 'ease-out' : 'cubic-bezier(.2, 1.1, .3, 1)',
    });
  }
}

function animerSortie(panelEl, backdropEl, onDone) {
  const reduit = estMouvementReduit();
  const duration = reduit ? 120 : 140;
  let fini = false;
  const terminer = () => {
    if (fini) return;
    fini = true;
    onDone?.();
  };
  if (typeof backdropEl?.animate === 'function') {
    backdropEl.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration, easing: 'ease-in', fill: 'forwards' },
    );
  }
  if (typeof panelEl?.animate === 'function') {
    const mobile = estMobile();
    const depart = panelEl.style.transform || (mobile ? 'translateY(0)' : 'scale(1)');
    const keyframes = reduit
      ? [{ opacity: 1 }, { opacity: 0 }]
      : mobile
        ? [{ transform: depart, opacity: 1 }, { transform: 'translateY(100%)', opacity: 0 }]
        : [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.96)', opacity: 0 }];
    const anim = panelEl.animate(keyframes, { duration, easing: 'ease-in', fill: 'forwards' });
    anim.addEventListener('finish', terminer, { once: true });
    anim.addEventListener('cancel', terminer, { once: true });
  } else {
    terminer();
  }
}

function focusablesDans(conteneur) {
  const selecteur = [
    'button:not([disabled])',
    'a[href]',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  return Array.from(conteneur.querySelectorAll(selecteur)).filter((node) => (
    node instanceof HTMLElement
    && !node.hidden
    && node.offsetParent !== null
  ));
}

/**
 * Contrôle segmenté Apple à pastille noire.
 * @param {{ options: Array<{ id: string, label: string }>, valeur: string, ariaLabel?: string, onChange: (id: string) => void }} config
 */
export function creerControleSegmente({ options = [], valeur, ariaLabel = '', onChange }) {
  const wrap = el('div', {
    className: 'lg-panel__seg',
    attrs: {
      role: 'radiogroup',
      ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
    },
  });
  let courant = valeur;
  const boutons = options.map((opt) => {
    const actif = opt.id === courant;
    const btn = el('button', {
      className: `lg-panel__seg-btn${actif ? ' is-active' : ''}`,
      attrs: {
        type: 'button',
        role: 'radio',
        'aria-checked': String(actif),
      },
      text: opt.label,
      on: {
        click: () => {
          if (courant === opt.id) return;
          courant = opt.id;
          maj();
          onChange?.(courant);
        },
      },
    });
    wrap.append(btn);
    return { id: opt.id, btn };
  });

  const maj = () => {
    for (const item of boutons) {
      const actif = item.id === courant;
      item.btn.classList.toggle('is-active', actif);
      item.btn.setAttribute('aria-checked', String(actif));
    }
  };

  wrap.majValeur = (id) => {
    courant = id;
    maj();
  };
  return wrap;
}

/**
 * Ouvre un panneau Apple Liquid Glass centré (ordinateur) ou en feuille du bas (mobile).
 * Toujours ajouté dans `document.body` avec `pointer-events: auto`.
 */
export function ouvrirPanneau({
  titre,
  sousTitre = '',
  largeur = 440,
  annuler = 'Fermer',
  action = null,
  onFermer = null,
  construire,
} = {}) {
  const precedent = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const titleId = `lg-panel-title-${++compteurPanneau}`;

  let fermee = false;

  const btnAnnuler = el('button', {
    className: 'lg-panel__cancel',
    attrs: { type: 'button' },
    text: annuler,
    on: { click: () => fermer() },
  });

  const titreNode = el('h2', {
    className: 'lg-panel__title',
    attrs: { id: titleId },
    text: titre ?? '',
  });
  const sousTitreNode = el('p', {
    className: 'lg-panel__sub',
    text: sousTitre ?? '',
  });
  sousTitreNode.hidden = !sousTitre;

  const headCenter = el('div', { className: 'lg-panel__head-center' }, [
    titreNode,
    sousTitreNode,
  ]);

  let btnAction = null;
  let actionTexte = null;
  let actionSpinner = null;
  let actionCfg = action ? { ...action } : null;

  if (actionCfg) {
    actionSpinner = el('span', { className: 'lg-spinner', attrs: { 'aria-hidden': 'true' } });
    actionSpinner.hidden = true;
    actionTexte = el('span', { text: actionCfg.libelle ?? 'OK' });
    const classeDestructive = actionCfg.role === 'destructive' ? ' lg-panel__action--destructive' : '';
    btnAction = el('button', {
      className: `lg-panel__action${classeDestructive}`,
      attrs: { type: 'button' },
      on: {
        click: () => {
          if (fermee || btnAction.disabled) return;
          void actionCfg.onClick?.(api);
        },
      },
    }, [actionSpinner, actionTexte]);
    btnAction.disabled = Boolean(actionCfg.desactive);
  }

  const headRight = btnAction ?? el('span', { className: 'lg-panel__spacer', attrs: { 'aria-hidden': 'true' } });

  const handleZone = el('div', {
    className: 'lg-panel__handle-zone',
    attrs: { 'aria-hidden': 'true' },
  }, [el('div', { className: 'lg-panel__handle' })]);

  const corps = el('div', { className: 'lg-panel__body' });

  const panel = el('div', {
    className: 'lg-panel',
    style: largeur ? { width: `${largeur}px` } : undefined,
    attrs: { tabindex: '-1' },
  }, [
    handleZone,
    el('header', { className: 'lg-panel__head' }, [
      btnAnnuler,
      headCenter,
      headRight,
    ]),
    corps,
  ]);

  const fermer = (sansAnimation = false) => {
    if (fermee) return;
    fermee = true;
    window.removeEventListener('keydown', onKey, true);
    onFermer?.();
    const restituer = () => {
      backdrop.remove();
      if (precedent && precedent.isConnected) {
        precedent.focus({ preventScroll: true });
      }
    };
    if (sansAnimation) {
      restituer();
      return;
    }
    animerSortie(panel, backdrop, restituer);
  };

  const majAction = ({ libelle, desactive, chargement } = {}) => {
    if (!btnAction) return;
    if (typeof libelle === 'string' && actionTexte) actionTexte.textContent = libelle;
    if (typeof desactive === 'boolean') btnAction.disabled = desactive;
    if (typeof chargement === 'boolean' && actionSpinner) {
      actionSpinner.hidden = !chargement;
      if (chargement) btnAction.disabled = true;
    }
  };

  const majSousTitre = (texte) => {
    const val = String(texte ?? '').trim();
    sousTitreNode.textContent = val;
    sousTitreNode.hidden = val === '';
  };

  const api = { fermer, majAction, majSousTitre, element: panel };

  // Glisser la poignée vers le bas sur mobile.
  let dragStartY = 0;
  let dragStartTime = 0;
  let dragDy = 0;
  let dragPointerId = null;

  handleZone.addEventListener('pointerdown', (event) => {
    if (!estMobile()) return;
    dragPointerId = event.pointerId;
    dragStartY = event.clientY;
    dragStartTime = event.timeStamp;
    dragDy = 0;
    panel.style.transition = '';
    handleZone.setPointerCapture?.(event.pointerId);
  });

  handleZone.addEventListener('pointermove', (event) => {
    if (dragPointerId !== event.pointerId) return;
    dragDy = Math.max(0, event.clientY - dragStartY);
    panel.style.transform = `translateY(${dragDy}px)`;
  });

  const finGlisser = (event) => {
    if (dragPointerId !== event.pointerId) return;
    handleZone.releasePointerCapture?.(event.pointerId);
    dragPointerId = null;
    const dt = Math.max(1, event.timeStamp - dragStartTime);
    const vitesse = dragDy / dt;
    if (dragDy > 80 || (dragDy > 32 && vitesse > 0.45)) {
      fermer();
      return;
    }
    panel.style.transition = estMouvementReduit() ? '' : 'transform 200ms cubic-bezier(.2, 1, .3, 1)';
    panel.style.transform = '';
    window.setTimeout(() => {
      if (!fermee) panel.style.transition = '';
    }, 220);
  };
  handleZone.addEventListener('pointerup', finGlisser);
  handleZone.addEventListener('pointercancel', finGlisser);

  const backdrop = el('div', {
    className: 'lg-panel-backdrop',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    on: {
      click: (event) => {
        if (event.target === backdrop) fermer();
      },
    },
  }, [panel]);

  const onKey = (event) => {
    if (document.querySelector('.lg-alert-backdrop')) return;
    const backdrops = document.querySelectorAll('.lg-panel-backdrop');
    if (backdrops[backdrops.length - 1] !== backdrop) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      fermer();
      return;
    }
    if (event.key === 'Tab') {
      const liste = focusablesDans(panel);
      if (liste.length === 0) {
        event.preventDefault();
        return;
      }
      const premier = liste[0];
      const dernier = liste[liste.length - 1];
      if (event.shiftKey) {
        if (document.activeElement === premier || !panel.contains(document.activeElement)) {
          event.preventDefault();
          dernier.focus();
        }
      } else if (document.activeElement === dernier || !panel.contains(document.activeElement)) {
        event.preventDefault();
        premier.focus();
      }
    }
  };
  window.addEventListener('keydown', onKey, true);

  construire?.(corps, api);

  document.body.append(backdrop);
  animerEntree(panel, backdrop);

  const premierChamp = corps.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
  if (premierChamp instanceof HTMLElement) {
    premierChamp.focus({ preventScroll: true });
  } else {
    btnAnnuler.focus({ preventScroll: true });
  }

  return api;
}
