// V1.7.0.4 — Bureau des palettes : attente à quai, liste des réserves et traitement d'une réserve.
import { apiRequest } from '../api.js';
import { notifierBureau } from '../liquid-glass.js';
import { el } from '../ui/dom.js';
import { enteteFeuille, fermerFeuille, ouvrirFeuille } from '../livraison/ui.js';
import { formaterDuree } from '../livraison/blocs/attente.js';
import { STATUTS_SIGNALEMENT, momentSignalement } from '../livraison/signalements.js';
import { codeCourt } from '../livraison/sscc.js';
import { exporterSignalements } from './signalements.js';

const instant = (texte) => Date.parse(String(texte ?? '').replace(' ', 'T'));
const heure = (texte) => momentSignalement(texte, '');

/** Minutes d'attente d'un arrêt : jusqu'au début du déchargement, sinon jusqu'à maintenant s'il reste à livrer. */
function minutesArret(arret) {
  const arrivee = instant(arret.arrive_le);
  const debut = arret.debut_dechargement ? instant(arret.debut_dechargement) : (arret.statut === 'a_venir' ? Date.now() : NaN);
  return Number.isFinite(arrivee) && Number.isFinite(debut) ? Math.max(0, Math.floor((debut - arrivee) / 60000)) : 0;
}

/** Chauffeurs qui attendent au-delà du seuil, la plus longue attente d'abord. Calculé ici : vrai même sur une réponse inchangée. */
export function attentesEnCours(donnees) {
  const seuil = Number(donnees?.attente_alerte_min);
  if (!seuil) return [];
  return (donnees.tours ?? []).filter((t) => t.statut === 'en_cours').flatMap((tour) => (tour.arrets ?? [])
    .filter((a) => a.statut === 'a_venir' && a.arrive_le && !a.debut_dechargement)
    .map((arret) => ({ tour, arret, minutes: minutesArret(arret) })))
    .filter((x) => x.minutes >= seuil)
    .sort((a, b) => b.minutes - a.minutes);
}

/** Attente cumulée du jour : finies et en cours. */
export const attenteDuJour = (donnees) => (donnees?.tours ?? [])
  .flatMap((t) => t.arrets ?? []).reduce((somme, a) => somme + minutesArret(a), 0);

/** Encadré orange de la plus longue attente ; null sous le seuil. */
export function encadreAttente(donnees) {
  const liste = attentesEnCours(donnees);
  if (!liste.length) return null;
  const { tour, arret, minutes } = liste[0];
  const tel = String(tour.chauffeur?.telephone ?? '').replace(/[^\d+]/g, '');
  const quai = arret.quai ? `quai ${arret.quai}` : (arret.sans_quai ? 'sans quai' : 'quai pas encore attribué');
  const titre = liste.length > 1
    ? `${liste.length} chauffeurs attendent`
    : `${tour.chauffeur?.nom ?? 'Le chauffeur'} attend depuis ${formaterDuree(minutes)}`;
  return el('div', { className: 'pa-alerte', attrs: { role: 'alert' } }, [
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'pa-alerte__titre', text: titre }),
      el('div', { className: 'pa-alerte__sous', text: [liste.length > 1 ? `${tour.chauffeur?.nom ?? ''} · ${formaterDuree(minutes)}` : null, arret.nom, quai].filter(Boolean).join(' · ') }),
    ]),
    tel ? el('a', { className: 'lv-pill w', text: 'Appeler', attrs: { href: `tel:${tel}` } }) : null,
  ].filter(Boolean));
}

const pastille = (s) => {
  const texte = { nouveau: 'Nouvelle', en_cours: 'En cours', clos: 'Close' }[s.statut] ?? 'Nouvelle';
  return el('span', { className: `lv-tag ${(STATUTS_SIGNALEMENT[s.statut] ?? STATUTS_SIGNALEMENT.nouveau)[1]}`, text: texte });
};

const titreReserve = (s) => [s.motif || 'Réserve', codeCourt(s.bacs?.[0] ?? '')].filter(Boolean).join(' · ');

/** Onglet « Réserves » : à traiter, traitées, export. */
export function vueReserves({ liste, suite, erreur }, { surChangement, surPlus }) {
  if (liste === null) return [el('p', { className: 'lv-sub co-vide-bureau', attrs: { role: 'status' }, text: erreur || 'Chargement…' })];
  if (!liste.length) return [el('p', { className: 'lv-sub co-vide-bureau', text: 'Aucune réserve.' })];
  const carte = (s) => el('button', {
    type: 'button', className: 'lv-card co-carte ph-signalement', on: { click: () => void ouvrirReserveBureau(s.id, surChangement) },
  }, [
    el('span', { className: 'ph-signalement__corps' }, [
      el('b', { className: s.statut === 'clos' ? '' : 'ph-signalement__titre', text: titreReserve(s) }),
      el('span', { className: 'pa-une-ligne', text: [s.lieu_nom, s.note].filter(Boolean).join(' · ') }),
      el('span', { className: 'lv-sub', text: [momentSignalement(s.releve_le), s.chauffeur_nom].filter(Boolean).join(' · ') }),
    ]),
    pastille(s),
  ]);
  const section = (titre, rangs) => (rangs.length ? [el('div', { className: 'co-titre' }, [el('span', { text: titre })]), ...rangs.map(carte)] : []);
  const aTraiter = liste.filter((s) => s.statut !== 'clos');
  return [
    ...section(`À TRAITER ${aTraiter.length}`, aTraiter),
    ...section('TRAITÉES', liste.filter((s) => s.statut === 'clos')),
    suite ? el('button', { type: 'button', className: 'lv-pill w', text: 'Afficher plus', on: { click: surPlus } }) : null,
    el('button', { type: 'button', className: 'lv-pill w', text: 'Exporter les réserves', on: { click: () => void exporterSignalements() } }),
  ].filter(Boolean);
}

function ligneSuivi(l) {
  const qui = l.auteur_nom ? ` par ${l.auteur_nom}` : '';
  const texte = {
    signale: `Réserve notée${qui}`,
    signe: 'Livraison signée, réserve verrouillée',
    lettre: 'Ajoutée à la lettre de voiture',
    prevenu: 'Bureau prévenu',
    ouvert: `Ouverte${qui}`,
    clos: `Close${qui}`,
  }[l.genre] ?? l.genre;
  return el('div', { className: 'lv-row' }, [
    el('span', { className: 'lv-sub', text: heure(l.fait_le) }),
    el('span', { className: 'lv-grow', text: texte }),
  ]);
}

/** Feuille « Traiter » d'une réserve ; en lecture seule une fois close. */
export async function ouvrirReserveBureau(id, surChangement = null) {
  let data;
  try {
    data = await apiRequest('signalements.ouvrir', { id });
  } catch (e) {
    notifierBureau(e?.message ?? 'Réserve indisponible.', { ton: 'danger' });
    return;
  }
  const s = data.signalement;
  const clos = s.statut === 'clos';
  let feuille = null;
  const fermer = () => {
    fermerFeuille(feuille);
    surChangement?.();
  };

  let photo = null;
  if (s.media_id) {
    const image = el('img', { attrs: { src: `api/?action=medias.get&id=${encodeURIComponent(s.media_id)}`, alt: 'Photo de la réserve' } });
    photo = el('div', { className: 'pa-fiche-photo pa-fiche-photo--bureau' }, [image, el('span', { text: `Prise à ${heure(s.releve_le)}` })]);
    image.addEventListener('error', () => photo.replaceWith(el('p', { className: 'lv-sub', text: 'Photo indisponible : pas encore reçue, ou effacée.' })));
  }
  const rang = (libelle, valeur) => (valeur ? el('div', { className: 'lv-row' }, [
    el('span', { className: 'lv-sub', text: libelle }),
    el('span', { className: 'lv-grow ph-signalement__valeur', text: valeur }),
  ]) : null);
  const signee = (data.suivi ?? []).find((l) => l.genre === 'signe');
  const arret = s.arret_position === null ? '' : `arrêt ${s.arret_position + 1}`;

  const suite = el('textarea', {
    className: 'co-champ ph-signalement__suite',
    attrs: { rows: '3', maxlength: '500', 'aria-label': 'Suite donnée', placeholder: 'Ex. : avoir de 2 cartons, assurance prévenue' },
  });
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
      notifierBureau('Réserve close', { ton: 'success' });
      fermer();
    } catch (e) {
      erreur.textContent = e?.message ?? 'Clôture impossible.';
    }
  };

  const corps = el('div', { className: 'lv-body' }, [
    photo,
    el('div', { className: 'lv-card co-carte' }, [
      rang('Client', [s.lieu_nom, [arret, data.quai ? `quai ${data.quai}` : ''].filter(Boolean).join(', ')].filter(Boolean).join(' · ')),
      rang('Type', s.motif),
      rang('Description', s.note),
      rang('Chauffeur', [s.chauffeur_nom, s.tournee_nom].filter(Boolean).join(' · ')),
      rang('Signée par', signee ? [signee.auteur_nom, heure(signee.fait_le)].filter(Boolean).join(' · ') : ''),
    ].filter(Boolean)),
    el('p', { className: 'lv-cap', text: 'SUIVI' }),
    el('div', { className: 'lv-card co-carte' }, (data.suivi ?? []).map(ligneSuivi)),
    el('p', { className: 'lv-cap', text: clos ? 'SUITE DONNÉE' : 'SUITE DONNÉE · Obligatoire pour clore' }),
    clos
      ? el('div', { className: 'lv-card co-carte' }, [el('div', { className: 'lv-row' }, [el('div', { className: 'lv-grow' }, [
        el('div', { text: s.suite ?? '' }),
        el('div', { className: 'lv-sub', text: [s.clos_par_nom, s.clos_le ? heure(s.clos_le) : ''].filter(Boolean).join(' · ') }),
      ])])])
      : suite,
    erreur,
    el('p', { className: 'lv-sub', text: 'Le destinataire a trois jours après la réception, hors jours fériés, pour confirmer ses réserves au transporteur (code de commerce, article L133-3).' }),
  ].filter(Boolean));

  const lettre = data.lettre ? el('button', {
    type: 'button', className: 'lv-pill w', text: 'Lettre de voiture',
    on: { click: async () => { const m = await import('../lettre-voiture.js'); m.ouvrirLettreVoiture(data.lettre); } },
  }) : null;
  const pied = el('div', { className: 'lv-foot' }, [
    lettre,
    clos
      ? el('button', { type: 'button', className: 'lv-pill k', text: 'Fermer', on: { click: fermer } })
      : el('button', { type: 'button', className: 'lv-pill k', text: 'Clore la réserve', on: { click: () => void clore() } }),
  ].filter(Boolean));

  const titre = `Réserve · palette ${codeCourt(s.bacs[0] ?? '')}`;
  feuille = ouvrirFeuille([enteteFeuille(titre, { tag: pastille(s), fermer }), corps, pied], { label: titre, fermable: true });
  feuille.sheet.classList.add('co-modale');
}
