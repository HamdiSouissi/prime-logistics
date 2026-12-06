// Composant « panneau Apple » Liquid Glass réutilisable (bureau & chauffeur).
import { el } from './dom.js';
import { estMouvementReduit } from '../lg-animations.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
let compteurPanneau = 0;

function creerSvgCroixFermeture() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 10 10');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p1 = document.createElementNS(SVG_NS, 'path');
  p1.setAttribute('d', 'M2.2 2.2l5.6 5.6');
  const p2 = document.createElementNS(SVG_NS, 'path');
  p2.setAttribute('d', 'M7.8 2.2l-5.6 5.6');
  svg.append(p1, p2);
  return svg;
}

function creerSvgChevronRetour() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 17 17');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M10.75 3.5L5.75 8.5l5 5');
  svg.append(p);
  return svg;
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
    const keyframes = reduit
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }];
    panelEl.animate(keyframes, {
      duration: reduit ? 120 : 260,
      easing: reduit ? 'ease-out' : 'cubic-bezier(.2, 1.1, .3, 1)',
    });
  }
}

function animerSortie(panelEl, backdropEl, { glisserDroite = false } = {}, onDone) {
  const reduit = estMouvementReduit();
  const duration = reduit ? 120 : glisserDroite ? 200 : 140;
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
    const keyframes = reduit
      ? [{ opacity: 1 }, { opacity: 0 }]
      : glisserDroite
        ? [{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(28px)', opacity: 0 }]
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
 * Ouvre une fenêtre Apple Liquid Glass centrée sur tous les écrans.
 * Toujours ajoutée dans `document.body` avec `pointer-events: auto`.
 */
export function ouvrirPanneau({
  titre,
  sousTitre = '',
  pointCouleur = null,
  grandTitre = false,
  largeur = 440,
  retour = null,
  action = null,
  avantFermer = null,
  onFermer = null,
  construire,
} = {}) {
  const precedent = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const titleId = `lg-panel-title-${++compteurPanneau}`;

  let fermee = false;

  const headLeft = retour
    ? el('button', {
      className: 'lg-panel__back',
      attrs: {
        type: 'button',
        'aria-label': retour.ariaLabel ?? retour.libelle ?? 'Retour',
      },
      on: {
        click: () => {
          if (fermee) return;
          if (typeof retour.onClick === 'function') {
            retour.onClick(api);
          } else {
            fermer({ glisserDroite: true });
          }
        },
      },
    }, [creerSvgChevronRetour(), el('span', { text: retour.libelle ?? 'Retour' })])
    : el('span', { className: 'lg-panel__head-slot', attrs: { 'aria-hidden': 'true' } });

  const titreTexte = String(titre ?? '');
  const titreLong = titreTexte.length > 22 ? ' lg-panel__title--long' : '';
  const titreNode = grandTitre
    ? el('span', {
      className: `lg-panel__title lg-panel__title--fade${titreLong}`,
      attrs: { 'aria-hidden': 'true' },
      text: titreTexte,
    })
    : el('h2', {
      className: `lg-panel__title${titreLong}`,
      attrs: { id: titleId },
      text: titreTexte,
    });

  const sousTitreDot = el('span', {
    className: 'lg-panel__sub-dot',
    style: pointCouleur ? { background: pointCouleur } : undefined,
    attrs: { 'aria-hidden': 'true' },
  });
  sousTitreDot.hidden = !pointCouleur;
  const sousTitreTexte = el('span', { text: sousTitre ?? '' });
  const sousTitreNode = el('p', {
    className: 'lg-panel__sub',
  }, [sousTitreDot, sousTitreTexte]);
  sousTitreNode.hidden = !sousTitre;

  const headCenter = el('div', { className: 'lg-panel__head-center' }, [
    titreNode,
    sousTitreNode,
  ]);

  const btnFermer = el('button', {
    className: 'lg-panel__close',
    attrs: { type: 'button', 'aria-label': 'Fermer' },
    on: { click: () => fermer() },
  }, [
    el('span', { className: 'lg-panel__close-dot', attrs: { 'aria-hidden': 'true' } }, [
      creerSvgCroixFermeture(),
    ]),
  ]);

  const head = el('header', { className: 'lg-panel__head' }, [
    headLeft,
    headCenter,
    btnFermer,
  ]);

  const corps = el('div', { className: 'lg-panel__body' });
  let largeTitle = null;
  let majScroll = null;
  if (grandTitre) {
    largeTitle = el('h2', {
      className: 'lg-panel__large-title',
      attrs: { id: titleId },
      text: titreTexte,
    });
    corps.append(largeTitle);
    majScroll = (forcer = false) => {
      const actif = forcer || corps.scrollTop > 30;
      head.classList.toggle('is-scrolled', actif);
      titreNode.setAttribute('aria-hidden', String(!actif));
    };
    corps.addEventListener('scroll', () => majScroll(), { passive: true });
  }

  let btnAction = null;
  let actionTexte = null;
  let actionSpinner = null;
  let pied = null;
  const actionCfg = action ? { ...action } : null;

  if (actionCfg) {
    const btnAnnuler = el('button', {
      className: 'lg-panel__btn-cancel',
      attrs: { type: 'button' },
      text: 'Annuler',
      on: { click: () => fermer() },
    });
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
    pied = el('footer', { className: 'lg-panel__foot' }, [btnAnnuler, btnAction]);
  }

  const panel = el('div', {
    className: 'lg-panel',
    style: largeur ? { width: `${largeur}px` } : undefined,
    attrs: { tabindex: '-1' },
  }, [
    head,
    corps,
    pied,
  ]);

  const vv = globalThis.window?.visualViewport ?? null;
  const ajusterViewport = () => {
    if (!vv || fermee) return;
    backdrop.style.top = `${vv.offsetTop}px`;
    backdrop.style.height = `${vv.height}px`;
    backdrop.style.bottom = 'auto';
    panel.style.maxHeight = `${Math.max(200, Math.round(vv.height - 32))}px`;
  };
  let timerFocus = 0;

  let observateurTitre = null;
  const fermer = (option = false) => {
    if (fermee) return;
    const opts = typeof option === 'object' && option !== null
      ? option
      : { sansAnimation: Boolean(option) };
    if (!opts.forcer && typeof avantFermer === 'function' && avantFermer(api) === false) {
      return;
    }
    fermee = true;
    window.removeEventListener('keydown', onKey, true);
    window.clearTimeout(timerFocus);
    observateurTitre?.disconnect();
    if (vv) {
      vv.removeEventListener('resize', ajusterViewport);
      vv.removeEventListener('scroll', ajusterViewport);
    }
    onFermer?.();
    const restituer = () => {
      backdrop.remove();
      if (precedent && precedent.isConnected) {
        precedent.focus({ preventScroll: true });
      }
    };
    if (opts.sansAnimation) {
      restituer();
      return;
    }
    animerSortie(panel, backdrop, { glisserDroite: Boolean(opts.glisserDroite) }, restituer);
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

  const majSousTitre = (texte, couleur) => {
    const val = String(texte ?? '').trim();
    sousTitreTexte.textContent = val;
    if (couleur === null) {
      sousTitreDot.hidden = true;
    } else if (typeof couleur === 'string' && couleur !== '') {
      sousTitreDot.style.background = couleur;
      sousTitreDot.hidden = false;
    }
    sousTitreNode.hidden = val === '';
  };

  const api = { fermer, majAction, majSousTitre, element: panel };

  corps.addEventListener('focusin', (event) => {
    const cible = event.target;
    if (!(cible instanceof HTMLElement)) return;
    if (!cible.matches('input, textarea, select')) return;
    window.clearTimeout(timerFocus);
    timerFocus = window.setTimeout(() => {
      ajusterViewport();
      cible.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 90);
  });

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
  if (vv) {
    vv.addEventListener('resize', ajusterViewport);
    vv.addEventListener('scroll', ajusterViewport);
  }

  construire?.(corps, api);
  if (largeTitle && !largeTitle.isConnected) {
    corps.prepend(largeTitle);
  }
  if (largeTitle && typeof IntersectionObserver === 'function') {
    observateurTitre = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const cacheEnHaut = !entry.isIntersecting && entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0) + 4;
      majScroll?.(cacheEnHaut);
    }, { root: corps, threshold: 0 });
    observateurTitre.observe(largeTitle);
  }

  document.body.append(backdrop);
  ajusterViewport();
  animerEntree(panel, backdrop);

  const premierChamp = corps.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
  if (premierChamp instanceof HTMLElement) {
    premierChamp.focus({ preventScroll: true });
  } else {
    btnFermer.focus({ preventScroll: true });
  }

  return api;
}
