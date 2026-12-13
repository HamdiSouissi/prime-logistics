// V1.3.1 — « Voir en tant que » (admin : tous les comptes ; dispatcher : les chauffeurs).
// Le serveur affiche l'application comme pour le compte choisi, en LECTURE SEULE ;
// un bouton « Revenir » (maison) reste en haut de l'écran pendant tout l'aperçu.
// Changement de compte = rechargement complet : chaque rôle retrouve son interface propre.

import { apiRequest } from './api.js';
import { getApercu } from './auth.js';
import { el } from './ui/dom.js';

const ROLES = {
  chauffeur: { titre: 'CHAUFFEURS', nom: 'Chauffeur' },
  preparateur: { titre: 'PRÉPARATEURS', nom: 'Préparateur' },
  dispatcher: { titre: 'DISPATCHERS', nom: 'Dispatcher' },
  admin: { titre: 'ADMINISTRATEURS', nom: 'Administrateur' },
};

const ICONE_MAISON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h4.5v-5.5h4V20h4.5V9.5"/></svg>';
const ICONE_FERMER = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const ICONE_CHEVRON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';

function icone(svg, className) {
  const span = el('span', { className, attrs: { 'aria-hidden': 'true' } });
  span.innerHTML = svg; // SVG statique
  return span;
}

function initiales(nom) {
  const mots = String(nom || '').trim().split(/\s+/).filter(Boolean);
  return (mots.slice(0, 2).map((m) => m[0]).join('') || '?').toUpperCase();
}

function sansAccents(texte) {
  return String(texte || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

let voileOuvert = null;
let toucheEchap = null;

function fermerSelecteur() {
  if (!voileOuvert) return;
  const voile = voileOuvert;
  voileOuvert = null;
  if (toucheEchap) window.removeEventListener('keydown', toucheEchap);
  toucheEchap = null;
  voile.classList.add('is-closing');
  window.setTimeout(() => voile.remove(), 200);
}

/** Ouvre la feuille de choix du compte à afficher. */
export async function ouvrirSelecteurApercu() {
  if (voileOuvert) return;
  const liste = el('div', { className: 'vtq-list' }, [
    el('div', { className: 'vtq-state', text: 'Chargement des comptes…' }),
  ]);
  const recherche = el('input', {
    className: 'vtq-search',
    attrs: { type: 'search', placeholder: 'Rechercher un nom ou un e-mail', 'aria-label': 'Rechercher un compte', hidden: true },
  });
  const feuille = el('div', {
    className: 'vtq-sheet',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'vtq-titre' },
    on: { click: (e) => e.stopPropagation() },
  }, [
    el('div', { className: 'vtq-head' }, [
      el('h2', { className: 'vtq-title', text: 'Voir en tant que', attrs: { id: 'vtq-titre' } }),
      el('button', {
        type: 'button',
        className: 'vtq-close',
        attrs: { type: 'button', 'aria-label': 'Fermer' },
        on: { click: fermerSelecteur },
      }, [icone(ICONE_FERMER, 'vtq-close__ic')]),
    ]),
    el('p', { className: 'vtq-sub', text: 'L’application s’affiche exactement comme pour ce compte, en lecture seule.' }),
    recherche,
    liste,
  ]);
  const voile = el('div', { className: 'vtq-voile', on: { click: fermerSelecteur } }, [feuille]);
  document.body.append(voile);
  voileOuvert = voile;
  toucheEchap = (e) => { if (e.key === 'Escape') fermerSelecteur(); };
  window.addEventListener('keydown', toucheEchap);

  let comptes = [];
  try {
    const res = await apiRequest('auth.apercu.comptes', {});
    comptes = Array.isArray(res?.comptes) ? res.comptes : [];
  } catch (err) {
    liste.replaceChildren(el('div', { className: 'vtq-state is-error', text: err?.message || 'Impossible de charger les comptes.' }));
    return;
  }

  const dessiner = () => {
    const q = sansAccents(recherche.value);
    const filtres = comptes.filter((c) => !q || sansAccents(c.nom).includes(q) || sansAccents(c.email).includes(q));
    if (filtres.length === 0) {
      liste.replaceChildren(el('div', { className: 'vtq-state', text: comptes.length === 0 ? 'Aucun compte à afficher.' : 'Aucun compte trouvé.' }));
      return;
    }
    const blocs = [];
    for (const role of ['chauffeur', 'preparateur', 'dispatcher', 'admin']) {
      const duRole = filtres.filter((c) => c.role === role);
      if (duRole.length === 0) continue;
      blocs.push(el('p', { className: 'vtq-cap', text: `${ROLES[role].titre} (${duRole.length})` }));
      blocs.push(el('div', { className: 'vtq-card' }, duRole.map((c) => el('button', {
        type: 'button',
        className: 'vtq-row',
        attrs: { type: 'button', 'aria-label': `Voir en tant que ${c.nom}, ${ROLES[role].nom}` },
        on: { click: (e) => void choisir(c, e.currentTarget) },
      }, [
        el('span', { className: `vtq-av vtq-av--${role}`, text: initiales(c.nom), attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'vtq-row__txt' }, [
          el('strong', { text: c.nom }),
          el('span', { text: c.email }),
        ]),
        icone(ICONE_CHEVRON, 'vtq-row__chev'),
      ]))));
    }
    liste.replaceChildren(...blocs);
  };
  if (comptes.length > 8) {
    recherche.hidden = false;
    recherche.addEventListener('input', dessiner);
  }
  dessiner();
}

async function choisir(compte, ligne) {
  if (ligne.classList.contains('is-loading')) return;
  ligne.classList.add('is-loading');
  try {
    await apiRequest('auth.apercu.start', { utilisateur_id: compte.id });
    window.location.reload();
  } catch (err) {
    ligne.classList.remove('is-loading');
    const sheet = ligne.closest('.vtq-sheet');
    sheet?.querySelector('.vtq-erreur')?.remove();
    sheet?.querySelector('.vtq-sub')?.after(el('p', { className: 'vtq-erreur', text: err?.message || 'Impossible d’afficher ce compte.' }));
  }
}

/** Affiche (ou retire) le bouton « Revenir » selon l'état de la session. Appelé à chaque rendu. */
export function majBandeauApercu() {
  const apercu = getApercu();
  let bouton = document.getElementById('vtq-revenir');
  document.body.classList.toggle('apercu-actif', apercu !== null);
  if (apercu === null) {
    bouton?.remove();
    return;
  }
  if (bouton) return;
  const compte = apercu.compte ?? {};
  bouton = el('button', {
    type: 'button',
    className: 'vtq-revenir',
    attrs: {
      id: 'vtq-revenir',
      type: 'button',
      'aria-label': `Revenir à mon compte. Vous voyez l’application comme ${compte.nom || 'ce compte'}.`,
    },
    on: {
      click: async () => {
        if (bouton.classList.contains('is-loading')) return;
        bouton.classList.add('is-loading');
        try {
          await apiRequest('auth.apercu.stop', {});
        } catch {
          // Même en cas d'échec réseau, le rechargement relit l'état réel de la session.
        }
        window.location.reload();
      },
    },
  }, [
    icone(ICONE_MAISON, 'vtq-revenir__ic'),
    el('span', { className: 'vtq-revenir__txt', text: 'Revenir' }),
    el('span', { className: 'vtq-revenir__qui', text: `${compte.nom || ''} · ${ROLES[compte.role]?.nom || ''}` }),
  ]);
  document.body.append(bouton);
}
