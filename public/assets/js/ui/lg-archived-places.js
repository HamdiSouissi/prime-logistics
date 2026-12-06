// Composant partagé pour les points archivés (section repliable, réactivation, suppression définitive).
import { apiRequest } from '../api.js';
import { notifierBureau } from '../liquid-glass.js';
import { invaliderPointsCarte } from '../map.js';
import { deletePlace, getPlaces, putPlace } from '../storage.js';
import { clear, el } from './dom.js';
import { ouvrirAlerte } from './lg-alert.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function chevronToggleSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'lg-archived-toggle__chev');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M3 4.5L6 7.5L9 4.5');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

async function invaliderCachesLieux() {
  invaliderPointsCarte();
  try {
    const { invaliderVuesTourtypes } = await import('../tourtype-actions.js');
    invaliderVuesTourtypes();
  } catch { /* module non chargé */ }
  try {
    const { invaliderCacheRepartition } = await import('../screens/repartition.js');
    invaliderCacheRepartition();
  } catch { /* module non chargé */ }
}

/**
 * Anime le repli d'une ligne supprimée (hauteur -> 0 en 220 ms) avant suppression du DOM.
 * @param {HTMLElement|null|undefined} rowEl
 */
export function animerRepliLigne(rowEl) {
  if (!(rowEl instanceof HTMLElement) || !rowEl.isConnected) return Promise.resolve();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    rowEl.remove();
    return Promise.resolve();
  }
  const hauteur = rowEl.getBoundingClientRect().height;
  rowEl.style.height = `${hauteur}px`;
  rowEl.classList.add('lg-row-collapse');
  // Force un reflow avant de passer la hauteur à 0.
  void rowEl.offsetHeight;
  rowEl.style.height = '0px';
  rowEl.style.opacity = '0';
  rowEl.style.paddingTop = '0px';
  rowEl.style.paddingBottom = '0px';
  rowEl.style.marginTop = '0px';
  rowEl.style.marginBottom = '0px';
  return new Promise((resolve) => {
    window.setTimeout(() => {
      rowEl.remove();
      resolve();
    }, 220);
  });
}

function formaterListeEt(noms) {
  if (noms.length === 0) return '';
  if (noms.length === 1) return noms[0];
  if (noms.length === 2) return `${noms[0]} et ${noms[1]}`;
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}

/**
 * Demande confirmation avant d'archiver un point, en listant les tournées types
 * non ponctuelles d'où il sera retiré (`places.usage`).
 * @param {object} lieu
 * @param {{ onArchive?: (place: object|null) => void }} [options]
 */
export async function confirmerArchivagePoint(lieu, { onArchive = null } = {}) {
  let tourtypes = [];
  try {
    const usage = await apiRequest('places.usage', { id: lieu.id });
    tourtypes = Array.isArray(usage?.tourtypes) ? usage.tourtypes : [];
  } catch (err) {
    notifierBureau(err?.message || 'Impossible de vérifier les tournées liées.', { ton: 'danger' });
    return false;
  }

  const noms = tourtypes.map((t) => String(t?.nom ?? '').trim()).filter(Boolean);
  const nomPoint = String(lieu?.nom ?? 'Ce point').trim() || 'Ce point';
  const message = noms.length > 0
    ? `« ${nomPoint} » sera retiré de : ${noms.join(', ')}. Vous pourrez le réactiver plus tard.`
    : 'Il n’est utilisé dans aucune tournée type.';

  return new Promise((resolve) => {
    let resolu = false;
    let enCours = false;
    const finir = (val) => {
      if (resolu) return;
      resolu = true;
      resolve(val);
    };

    ouvrirAlerte({
      icone: 'warning',
      titre: 'Archiver ce point ?',
      message,
      onFermer: () => finir(false),
      boutons: [
        {
          libelle: 'Annuler',
          role: 'default',
          onClick: () => !enCours,
        },
        {
          libelle: 'Archiver',
          role: 'destructive',
          onClick: async ({ fermer, bouton }) => {
            if (enCours) return false;
            enCours = true;
            const contenuAvant = bouton ? Array.from(bouton.childNodes) : [];
            const tousBoutons = bouton?.closest('.tt-alert__actions')?.querySelectorAll('button') ?? [];
            for (const b of tousBoutons) b.disabled = true;
            if (bouton) {
              bouton.replaceChildren(
                el('span', { className: 'lg-spinner', attrs: { 'aria-hidden': 'true' } }),
                el('span', { text: 'Archivage…' }),
              );
            }
            try {
              const data = await apiRequest('places.archive', { id: lieu.id, archive: true });
              const placesLocales = await getPlaces();
              const existant = placesLocales.find((p) => String(p.id) === String(lieu.id));
              if (existant) {
                await putPlace({ ...existant, archive: true, favori: false });
              }
              await invaliderCachesLieux();
              resolu = true;
              fermer();
              notifierBureau('Point archivé');
              onArchive?.(data?.place ?? { ...lieu, archive: true });
              resolve(true);
            } catch (err) {
              enCours = false;
              for (const b of tousBoutons) b.disabled = false;
              if (bouton) bouton.replaceChildren(...contenuAvant);
              notifierBureau(err?.message || 'Archivage impossible.', { ton: 'danger' });
              return false;
            }
            return false;
          },
        },
      ],
    });
  });
}

async function executerReactivation(lieu, restoreTourtypes, onReactive) {
  const data = await apiRequest('places.archive', {
    id: lieu.id,
    archive: false,
    restore_tourtypes: Boolean(restoreTourtypes),
  });
  const placesLocales = await getPlaces();
  const existant = placesLocales.find((p) => String(p.id) === String(lieu.id));
  if (existant) {
    await putPlace({ ...existant, archive: false });
  }
  await invaliderCachesLieux();
  notifierBureau('Point réactivé', { ton: 'success' });
  onReactive?.(data?.place ?? { ...lieu, archive: false });
  return true;
}

/**
 * Réactive un point archivé (`places.archive` avec `archive: false`).
 * Si le point appartenait à des tournées types, propose de l'y remettre ou de seulement le réactiver.
 * @param {object} lieu
 * @param {{ onReactive?: (place: object|null) => void }} [options]
 */
export async function reactiverPoint(lieu, { onReactive = null } = {}) {
  let tourtypes = [];
  try {
    const usage = await apiRequest('places.usage', { id: lieu.id });
    tourtypes = Array.isArray(usage?.tourtypes) ? usage.tourtypes : [];
  } catch (err) {
    notifierBureau(err?.message || 'Réactivation impossible.', { ton: 'danger' });
    return false;
  }

  const noms = tourtypes.map((t) => String(t?.nom ?? '').trim()).filter(Boolean);
  if (noms.length === 0) {
    try {
      return await executerReactivation(lieu, false, onReactive);
    } catch (err) {
      notifierBureau(err?.message || 'Réactivation impossible.', { ton: 'danger' });
      return false;
    }
  }

  return new Promise((resolve) => {
    let resolu = false;
    let enCours = false;
    const finir = (val) => {
      if (resolu) return;
      resolu = true;
      resolve(val);
    };

    const lancerChoix = async (restoreTourtypes, fermer, bouton) => {
      if (enCours) return false;
      enCours = true;
      const contenuAvant = bouton ? Array.from(bouton.childNodes) : [];
      const tousBoutons = bouton?.closest('.tt-alert__actions')?.querySelectorAll('button') ?? [];
      for (const b of tousBoutons) b.disabled = true;
      if (bouton) {
        bouton.replaceChildren(
          el('span', { className: 'lg-spinner', attrs: { 'aria-hidden': 'true' } }),
          el('span', { text: 'Réactivation…' }),
        );
      }
      try {
        await executerReactivation(lieu, restoreTourtypes, onReactive);
        resolu = true;
        fermer();
        resolve(true);
      } catch (err) {
        enCours = false;
        for (const b of tousBoutons) b.disabled = false;
        if (bouton) bouton.replaceChildren(...contenuAvant);
        notifierBureau(err?.message || 'Réactivation impossible.', { ton: 'danger' });
        return false;
      }
      return false;
    };

    ouvrirAlerte({
      icone: 'refresh',
      titre: 'Réactiver le point',
      message: `Le remettre dans ${formaterListeEt(noms)} ?`,
      largeur: 320,
      onFermer: () => finir(false),
      boutons: [
        {
          libelle: 'Seulement réactiver',
          role: 'cancel',
          onClick: ({ fermer, bouton }) => lancerChoix(false, fermer, bouton),
        },
        {
          libelle: 'Remettre dans les tournées',
          role: 'default',
          onClick: ({ fermer, bouton }) => lancerChoix(true, fermer, bouton),
        },
      ],
    });
  });
}

/**
 * Ouvre l'alerte Apple de confirmation avant suppression définitive (`places.delete`).
 * @param {object} lieu
 * @param {{ rowEl?: HTMLElement|null, onSupprime?: () => void }} [options]
 */
export function confirmerSuppressionPoint(lieu, { rowEl = null, onSupprime = null } = {}) {
  const nomPoint = String(lieu?.nom ?? 'Ce point').trim() || 'Ce point';
  let enCours = false;
  let alerte = null;

  alerte = ouvrirAlerte({
    icone: 'trash',
    titre: 'Supprimer définitivement ce point ?',
    message: `« ${nomPoint} » sera supprimé pour toujours. Cette action est irréversible. Les tournées déjà effectuées gardent leur historique.`,
    boutons: [
      {
        libelle: 'Annuler',
        role: 'default',
        onClick: () => !enCours,
      },
      {
        libelle: 'Supprimer',
        role: 'destructive',
        onClick: async ({ fermer, bouton }) => {
          if (enCours) return false;
          enCours = true;
          const contenuAvant = bouton ? Array.from(bouton.childNodes) : [];
          const tousBoutons = bouton?.closest('.tt-alert__actions')?.querySelectorAll('button') ?? [];
          for (const b of tousBoutons) b.disabled = true;
          if (bouton) {
            bouton.replaceChildren(
              el('span', { className: 'lg-spinner', attrs: { 'aria-hidden': 'true' } }),
              el('span', { text: 'Suppression…' }),
            );
          }
          try {
            await apiRequest('places.delete', { id: lieu.id });
            await deletePlace(lieu.id).catch(() => undefined);
            await invaliderCachesLieux();
            fermer();
            notifierBureau('Point supprimé', { ton: 'success' });
            await animerRepliLigne(rowEl);
            onSupprime?.();
          } catch (err) {
            enCours = false;
            for (const b of tousBoutons) b.disabled = false;
            if (bouton) bouton.replaceChildren(...contenuAvant);
            notifierBureau(err?.message || 'Suppression impossible.', { ton: 'danger' });
            return false;
          }
          return false;
        },
      },
    ],
  });

  return alerte;
}

/**
 * Construit le titre repliable « ARCHIVÉS (n) » (replié par défaut) + carte des points archivés.
 * @param {{
 *   archives: Array<object>,
 *   ouvert: boolean,
 *   onToggle: (prochainEtat: boolean) => void,
 *   renderRow: (lieu: object) => HTMLElement,
 *   cardClassName?: string,
 * }} options
 * @returns {DocumentFragment|null}
 */
export function construireSectionArchives({
  archives,
  ouvert,
  onToggle,
  renderRow,
  cardClassName = 'gc',
}) {
  if (!Array.isArray(archives) || archives.length === 0) return null;

  const frag = document.createDocumentFragment();
  const listeCarte = el('div', { className: cardClassName });
  listeCarte.hidden = !ouvert;

  const remplir = () => {
    clear(listeCarte);
    for (const lieu of archives) {
      listeCarte.append(renderRow(lieu));
    }
  };
  if (ouvert) remplir();

  const btnToggle = el('button', {
    type: 'button',
    className: `cap lg-archived-toggle${ouvert ? ' is-open' : ''}`,
    attrs: { 'aria-expanded': String(Boolean(ouvert)) },
    on: {
      click: () => {
        const prochain = listeCarte.hidden;
        listeCarte.hidden = !prochain;
        btnToggle.classList.toggle('is-open', prochain);
        btnToggle.setAttribute('aria-expanded', String(prochain));
        if (prochain && listeCarte.childElementCount === 0) remplir();
        onToggle?.(prochain);
      },
    },
  }, [
    el('span', { text: `ARCHIVÉS (${archives.length})` }),
    chevronToggleSvg(),
  ]);

  frag.append(btnToggle, listeCarte);
  return frag;
}

/** Crée les deux seules actions autorisées sur un point archivé : Réactiver / Supprimer définitivement. */
export function creerActionsArchive({ lieu, getRowEl = null, onReactive = null, onSupprime = null }) {
  return el('div', { className: 'lg-archived-actions' }, [
    el('button', {
      type: 'button',
      className: 'lg-archived-btn lg-archived-btn--reactivate',
      text: 'Réactiver',
      on: {
        click: (e) => {
          e.stopPropagation();
          void reactiverPoint(lieu, { onReactive });
        },
      },
    }),
    el('button', {
      type: 'button',
      className: 'lg-archived-btn lg-archived-btn--delete',
      text: 'Supprimer définitivement',
      on: {
        click: (e) => {
          e.stopPropagation();
          confirmerSuppressionPoint(lieu, {
            rowEl: typeof getRowEl === 'function' ? getRowEl() : null,
            onSupprime,
          });
        },
      },
    }),
  ]);
}
