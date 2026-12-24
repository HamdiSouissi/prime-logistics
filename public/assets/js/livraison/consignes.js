// V1.7.0.2 — Soldes de consignes des clients de la tournée : lus une fois, puis utilisables hors ligne.
import { apiRequest } from '../api.js';
import { estEnLigne } from '../connectivite.js';
import { etatModule } from '../activite-config.js';
import { ecrireMeta, lireMeta } from './stockage.js';

const memoire = new Map(); // cle -> { lieu_id: { code: solde } }

function cleTournee(tour) {
  const id = tour?.affectationId ?? tour?.id ?? null;
  return id ? `consignes:${id}` : null;
}

export async function chargerConsignes(tour) {
  const cle = cleTournee(tour);
  if (!cle || etatModule('consignes') !== 'ouvert') return;
  if (!memoire.has(cle)) {
    const enregistre = await lireMeta(cle).catch(() => null);
    if (enregistre?.soldes) memoire.set(cle, enregistre.soldes);
  }
  if (memoire.has(cle) || !estEnLigne()) return;
  const lecture = apiRequest('consignes.tournee', { tournee_id: tour.id, affectation_id: tour.affectationId })
    .then(async (res) => {
      if (!res?.soldes) return;
      memoire.set(cle, res.soldes);
      await ecrireMeta(cle, { soldes: res.soldes }).catch(() => {});
    })
    .catch(() => {});
  // La fiche n'attend jamais le réseau plus d'une seconde et demie.
  await Promise.race([lecture, new Promise((fin) => window.setTimeout(fin, 1500))]);
}

/** Soldes connus du client, avant la livraison en cours ; null = inconnus. */
export function soldesDuPoint(tour, lieuId) {
  const cle = cleTournee(tour);
  return (cle && lieuId && memoire.get(cle)?.[lieuId]) || null;
}

/** Au verrouillage : le téléphone applique les mouvements sans attendre le serveur. */
export async function appliquerMouvements(tour, lieuId, lignes) {
  const cle = cleTournee(tour);
  const tous = cle ? memoire.get(cle) : null;
  if (!tous?.[lieuId]) return;
  const soldes = { ...tous[lieuId] };
  for (const [code, l] of Object.entries(lignes ?? {})) {
    soldes[code] = (Number(soldes[code]) || 0) + (Number(l.livre) || 0) - (Number(l.repris) || 0);
  }
  tous[lieuId] = soldes;
  await ecrireMeta(cle, { soldes: tous }).catch(() => {});
}
