// Indicateur d'activité iOS et capsule de verre partagés (Liquid Glass).
import { el } from './dom.js';
import { ileBureauActive, activiteIle } from './ile-bureau.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DELAI_APPARITION_MS = 150;
const DUREE_MIN_AFFICHAGE_MS = 400;
const DUREE_SORTIE_MS = 180;
const DUREE_SUCCES_MS = 600;
const TIMEOUT_DEFAUT_MS = 20_000;

function attente(ms) {
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

/**
 * Crée l'indicateur d'activité iOS à 12 traits (2 × 7 px arrondis, rotation steps(12) sur 1 s).
 * @param {{ taille?: number, couleur?: string|null, className?: string }} [options]
 */
export function creerIndicateurActivite({ taille = 28, couleur = null, className = '' } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', `lg-act-spin${className ? ` ${className}` : ''}`);
  svg.setAttribute('viewBox', '0 0 28 28');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  svg.setAttribute('aria-hidden', 'true');
  if (couleur) svg.style.color = couleur;

  for (let i = 0; i < 12; i += 1) {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', '13');
    rect.setAttribute('y', '1');
    rect.setAttribute('width', '2');
    rect.setAttribute('height', '7');
    rect.setAttribute('rx', '1');
    rect.setAttribute('fill', 'currentColor');
    rect.setAttribute('transform', `rotate(${i * 30} 14 14)`);
    // Dégradé d'opacité circulaire iOS (du trait de tête plein aux traits de traîne).
    const opacite = (0.16 + ((11 - i) / 11) * 0.84).toFixed(2);
    rect.setAttribute('opacity', opacite);
    svg.append(rect);
  }
  return svg;
}

function creerCocheVerte(taille = 28) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'lg-act-check');
  svg.setAttribute('viewBox', '0 0 28 28');
  svg.setAttribute('width', String(taille));
  svg.setAttribute('height', String(taille));
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M6.5 14.5l5 5 10-10.5');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

/**
 * Désactive un bouton et remplace son contenu par l'indicateur 16 px + un libellé,
 * en figeant sa largeur initiale pour éviter tout saut de mise en page.
 * @param {HTMLButtonElement|null|undefined} bouton
 * @param {string} [texte]
 * @returns {() => void} fonction de restauration
 */
export function verrouillerBoutonActivite(bouton, texte = 'Optimisation…') {
  if (!(bouton instanceof HTMLElement)) return () => {};
  const largeurInitiale = Math.ceil(bouton.getBoundingClientRect().width);
  const minWidthPrecedent = bouton.style.minWidth;
  const disabledPrecedent = Boolean(bouton.disabled);
  const contenuPrecedent = Array.from(bouton.childNodes);

  if (largeurInitiale > 0) {
    bouton.style.minWidth = `${largeurInitiale}px`;
  }
  bouton.disabled = true;
  bouton.setAttribute('aria-busy', 'true');
  bouton.classList.add('lg-act-btn-busy');
  bouton.replaceChildren(el('span', { className: 'lg-act-btn-inner' }, [
    creerIndicateurActivite({ taille: 16 }),
    el('span', { text: texte }),
  ]));

  let restaure = false;
  return () => {
    if (restaure) return;
    restaure = true;
    bouton.style.minWidth = minWidthPrecedent;
    bouton.disabled = disabledPrecedent;
    bouton.removeAttribute('aria-busy');
    bouton.classList.remove('lg-act-btn-busy');
    bouton.replaceChildren(...contenuPrecedent);
  };
}

/**
 * Crée un AbortController armé pour `ms` millisecondes (20 s par défaut).
 * @param {number} [ms]
 */
export function creerTimeoutAbort(ms = TIMEOUT_DEFAUT_MS) {
  const controller = new AbortController();
  let timedOut = false;
  const timerId = window.setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Délai dépassé', 'TimeoutError'));
  }, ms);

  return {
    controller,
    signal: controller.signal,
    nettoyer: () => window.clearTimeout(timerId),
    estTimeout: () => timedOut,
  };
}

/**
 * Affiche une capsule d'activité en verre centrée (après `delaiMs` = 150 ms).
 * Reste visible au moins `dureeMinMs` = 400 ms dès qu'elle est apparue.
 * @param {{ titre?: string, detail?: string, delaiMs?: number, dureeMinMs?: number }} [options]
 */
export function afficherCapsuleActivite({
  titre = 'Optimisation de l’ordre…',
  detail = '',
  delaiMs = DELAI_APPARITION_MS,
  dureeMinMs = DUREE_MIN_AFFICHAGE_MS,
} = {}) {
  if (ileBureauActive()) {
    return activiteIle({ titre, detail, delaiMs, dureeMinMs });
  }
  let annulee = false;
  let affichee = false;
  let fermee = false;
  let afficheeLe = 0;

  const iconeWrap = el('div', { className: 'lg-act-icon-wrap' }, [
    creerIndicateurActivite({ taille: 28 }),
  ]);
  const titleEl = el('div', { className: 'lg-act-title', text: titre });
  const detailEl = detail ? el('div', { className: 'lg-act-detail', text: detail }) : null;

  const capsule = el('div', {
    className: 'lg-act-capsule',
    attrs: {
      role: 'status',
      'aria-live': 'polite',
      'aria-atomic': 'true',
    },
  }, [iconeWrap, titleEl, detailEl]);

  const overlay = el('div', { className: 'lg-act-overlay' }, [capsule]);

  const timerApparition = window.setTimeout(() => {
    if (annulee || fermee) return;
    affichee = true;
    afficheeLe = Date.now();
    document.body.append(overlay);
    // Double rAF pour déclencher la transition CSS fondu + scale(.96 -> 1).
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!fermee) capsule.classList.add('is-visible');
      });
    });
  }, delaiMs);

  const assurerDureeMin = async () => {
    if (!affichee) return;
    const ecoule = Date.now() - afficheeLe;
    if (ecoule < dureeMinMs) {
      await attente(dureeMinMs - ecoule);
    }
  };

  const disparaitre = async () => {
    if (fermee) return;
    fermee = true;
    if (!affichee) {
      annulee = true;
      window.clearTimeout(timerApparition);
      overlay.remove();
      return;
    }
    capsule.classList.remove('is-visible');
    capsule.classList.add('is-leaving');
    await attente(DUREE_SORTIE_MS);
    overlay.remove();
  };

  return {
    /** Passe brièvement à la coche verte ✓ puis disparaît. */
    async succes(texteSucces = 'Ordre optimisé', dureeSuccesMs = DUREE_SUCCES_MS) {
      if (fermee) return;
      if (!affichee) {
        annulee = true;
        window.clearTimeout(timerApparition);
        return;
      }
      await assurerDureeMin();
      if (fermee) return;
      iconeWrap.replaceChildren(creerCocheVerte(28));
      titleEl.textContent = texteSucces;
      if (detailEl) detailEl.hidden = true;
      capsule.classList.add('is-success');
      await attente(dureeSuccesMs);
      await disparaitre();
    },

    /** Ferme la capsule (respecte la durée minimale de 400 ms si déjà visible). */
    async fermer() {
      if (fermee) return;
      if (!affichee) {
        annulee = true;
        window.clearTimeout(timerApparition);
        return;
      }
      await assurerDureeMin();
      await disparaitre();
    },
  };
}
