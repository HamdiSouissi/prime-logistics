// V1.7.0.3 — Signalements du bureau : liste, traitement et clôture, export.
import { apiRequest, getCsrfToken } from '../api.js';
import { motUnite, titreUnite } from '../activite-config.js';
import { notifierBureau } from '../liquid-glass.js';
import { el } from '../ui/dom.js';
import { enteteFeuille, fermerFeuille, ouvrirFeuille } from '../livraison/ui.js';
import {
  STATUTS_SIGNALEMENT, momentSignalement, plageSignalement, texteSignalement, valeurSignalement,
} from '../livraison/signalements.js';

const GENRES_SUIVI = {
  signale: 'Signalé', prevenu: 'Bureau prévenu', ouvert: 'Ouvert', corrige: 'Corrigé', clos: 'Clos',
};
const DECISIONS = {
  refuse: (n) => `${titreUnite()} refusé${n > 1 ? 's' : ''} à la réception`,
  accepte: () => 'Accepté avec signalement',
  laisse: () => 'Laissé au dépôt',
};

const pastilleStatut = (s) => {
  const [texte, ton] = STATUTS_SIGNALEMENT[s.statut] ?? STATUTS_SIGNALEMENT.nouveau;
  return el('span', { className: `lv-tag ${ton}`, text: texte });
};

/** Encadré rouge du signalement « nouveau » le plus récent ; null s'il n'y en a pas. */
export function encadreNouveau(signalements, nombre, surTraiter) {
  const nouveaux = (signalements ?? []).filter((s) => s.statut === 'nouveau');
  if (nouveaux.length === 0) return null;
  const s = nouveaux.reduce((a, b) => (String(a.releve_le) >= String(b.releve_le) ? a : b));
  const t = texteSignalement(s, motUnite);
  const total = Math.max(nombre ?? 0, nouveaux.length);
  const titre = total > 1
    ? `${total} signalements à traiter`
    : `${s.type === 'temperature' ? valeurSignalement(s) : t.titre} à ${t.lieu}`;
  const sous = total > 1
    ? `Dernier : ${s.type === 'temperature' ? valeurSignalement(s) : t.titre} à ${t.lieu}`
    : [[t.detail, s.type === 'temperature' ? plageSignalement(s) : ''].filter(Boolean).join(' · '), momentSignalement(s.releve_le, '')].filter(Boolean).join(' · ');
  return el('div', { className: 'ch-alerte', attrs: { role: 'alert' } }, [
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'ch-alerte__titre', text: titre }),
      el('div', { className: 'ch-alerte__sous', text: sous }),
    ]),
    el('button', { type: 'button', className: 'lv-pill w', text: 'Traiter', on: { click: () => surTraiter(s.id) } }),
  ]);
}

function carteSignalement(s, surChangement) {
  const t = texteSignalement(s, motUnite);
  return el('button', {
    type: 'button',
    className: 'lv-card co-carte ph-signalement',
    on: { click: () => void ouvrirSignalement(s.id, surChangement) },
  }, [
    el('span', { className: 'ph-signalement__corps' }, [
      el('b', { className: s.statut === 'clos' ? '' : 'ph-signalement__titre', text: t.titre }),
      el('span', { text: [t.lieu, t.detail].filter(Boolean).join(' · ') }),
      el('span', { className: 'lv-sub', text: [momentSignalement(s.releve_le), s.chauffeur_nom].filter(Boolean).join(' · ') }),
    ]),
    pastilleStatut(s),
  ]);
}

/** Onglet « Signalements » : à traiter puis traités, et export. */
export function blocsSignalements({ liste, suite, erreur }, { surChangement, surPlus }) {
  if (liste === null) return [el('p', { className: 'lv-sub co-vide-bureau', attrs: { role: 'status' }, text: erreur || 'Chargement…' })];
  if (liste.length === 0) return [el('p', { className: 'lv-sub co-vide-bureau', text: 'Aucun signalement.' })];
  const aTraiter = liste.filter((s) => s.statut !== 'clos');
  const traites = liste.filter((s) => s.statut === 'clos');
  const section = (titre, rangs) => (rangs.length ? [
    el('div', { className: 'co-titre' }, [el('span', { text: titre })]),
    ...rangs.map((s) => carteSignalement(s, surChangement)),
  ] : []);
  return [
    ...section(`À TRAITER ${aTraiter.length}`, aTraiter),
    ...section('TRAITÉS', traites),
    suite ? el('button', { type: 'button', className: 'lv-pill w', text: 'Afficher plus', on: { click: surPlus } }) : null,
    el('button', { type: 'button', className: 'lv-pill w', text: 'Exporter les signalements', on: { click: () => void exporterSignalements() } }),
  ].filter(Boolean);
}

export async function exporterSignalements() {
  try {
    const reponse = await fetch('api/?action=signalements.export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PrimeLogistics', ...(getCsrfToken() ? { 'X-CSRF-Token': getCsrfToken() } : {}) },
      body: '{}',
    });
    if (!reponse.ok) {
      const corps = await reponse.json().catch(() => null);
      throw new Error(corps?.error?.message ?? 'Export indisponible.');
    }
    const nom = reponse.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'signalements.xlsx';
    const url = URL.createObjectURL(await reponse.blob());
    const lien = el('a', { attrs: { href: url, download: nom } });
    document.body.append(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (e) {
    notifierBureau(e?.message ?? 'Export indisponible.', { ton: 'danger' });
  }
}

/** Feuille « Traiter » : détail, suivi et suite donnée (lecture seule une fois clos). */
export async function ouvrirSignalement(id, surChangement = null) {
  let data;
  try {
    data = await apiRequest('signalements.ouvrir', { id });
  } catch (e) {
    notifierBureau(e?.message ?? 'Signalement indisponible.', { ton: 'danger' });
    return;
  }
  const s = data.signalement;
  const clos = s.statut === 'clos';
  const temperature = s.type === 'temperature';
  const titre = temperature ? 'Signalement de température' : 'Signalement de scellé';
  let feuille = null;
  const fermer = () => {
    fermerFeuille(feuille);
    surChangement?.();
  };

  let photo = null;
  if (temperature && s.media_id) {
    photo = el('img', { className: 'ph-signalement__photo', attrs: { src: `api/?action=medias.get&id=${encodeURIComponent(s.media_id)}`, alt: 'Photo du thermomètre' } });
    photo.addEventListener('error', () => photo.replaceWith(el('p', { className: 'lv-sub', text: 'Photo indisponible : pas encore reçue, ou effacée.' })));
  }
  const rang = (libelle, valeur) => (valeur ? el('div', { className: 'lv-row' }, [
    el('span', { className: 'lv-sub', text: libelle }),
    el('span', { className: 'lv-grow ph-signalement__valeur', text: valeur }),
  ]) : null);
  const date = new Date(String(s.releve_le).replace(' ', 'T'));
  const releve = Number.isNaN(date.getTime()) ? '' : `${date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} à ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

  const suite = el('textarea', { className: 'co-champ ph-signalement__suite', attrs: { rows: '3', maxlength: '500', 'aria-label': 'Suite donnée' } });
  const erreur = el('p', { className: 'co-erreur', attrs: { role: 'alert' } });
  const clore = async () => {
    const texte = suite.value.trim();
    if (texte.length < 3) {
      erreur.textContent = 'Décrivez la suite donnée avant de clore.';
      suite.focus();
      return;
    }
    try {
      await apiRequest('signalements.clore', { id, suite: texte });
      notifierBureau('Signalement clos', { ton: 'success' });
      fermer();
    } catch (e) {
      erreur.textContent = e?.message ?? 'Clôture impossible.';
    }
  };

  const corps = el('div', { className: 'lv-body' }, [
    photo,
    temperature ? el('div', { className: 'ph-encadre' }, [
      el('b', { text: `${titreUnite()} ${plageSignalement(s) || s.zone_libelle || ''} · ${valeurSignalement(s)}` }),
      s.seuil_min === null ? null : el('span', { text: `Plage : ${String(s.seuil_min).replace('.', ',')} à ${String(s.seuil_max).replace('.', ',')} °C` }),
    ]) : null,
    el('div', { className: 'lv-card co-carte' }, [
      rang('Point', [s.lieu_nom || 'Dépôt', s.arret_position === null ? '' : `arrêt ${s.arret_position + 1}`].filter(Boolean).join(' · ')),
      rang('Relevé', releve),
      rang('Chauffeur', [s.chauffeur_nom, s.tournee_nom].filter(Boolean).join(' · ')),
      rang(titreUnite(), s.bacs.join(', ')),
      rang('Décision', DECISIONS[s.decision]?.(s.bacs.length) ?? ''),
      rang('Note', s.note),
    ].filter(Boolean)),
    el('p', { className: 'lv-cap', text: 'SUIVI' }),
    el('div', { className: 'lv-card co-carte' }, (data.suivi ?? []).map((l) => el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-sub', text: momentSignalement(l.fait_le, '') }),
      el('span', { className: 'lv-grow', text: [
        l.genre === 'signale' || l.genre === 'ouvert' || l.genre === 'clos'
          ? `${GENRES_SUIVI[l.genre]}${l.auteur_nom ? ` par ${l.auteur_nom}` : ''}`
          : GENRES_SUIVI[l.genre] ?? l.genre,
        l.genre === 'corrige' ? l.detail : '',
      ].filter(Boolean).join(' : ') }),
    ]))),
    el('p', { className: 'lv-cap', text: clos ? 'SUITE DONNÉE' : 'SUITE DONNÉE · Obligatoire pour clore' }),
    clos
      ? el('div', { className: 'lv-card co-carte' }, [el('div', { className: 'lv-row' }, [el('div', { className: 'lv-grow' }, [
        el('div', { text: s.suite ?? '' }),
        el('div', { className: 'lv-sub', text: [s.clos_par_nom, s.clos_le ? momentSignalement(s.clos_le, '') : ''].filter(Boolean).join(' · ') }),
      ])])])
      : suite,
    erreur,
  ].filter(Boolean));

  const appeler = s.chauffeur_tel
    ? el('a', { className: 'lv-pill w', text: 'Appeler le chauffeur', attrs: { href: `tel:${String(s.chauffeur_tel).replace(/[^\d+]/g, '')}` } })
    : null;
  const pied = el('div', { className: 'lv-foot' }, [
    appeler,
    clos
      ? el('button', { type: 'button', className: 'lv-pill k', text: 'Fermer', on: { click: fermer } })
      : el('button', { type: 'button', className: 'lv-pill k', text: 'Clore le signalement', on: { click: () => void clore() } }),
  ].filter(Boolean));

  feuille = ouvrirFeuille([enteteFeuille(titre, { tag: pastilleStatut(s), fermer }), corps, pied], { label: titre, fermable: true });
  feuille.sheet.classList.add('co-modale');
}
