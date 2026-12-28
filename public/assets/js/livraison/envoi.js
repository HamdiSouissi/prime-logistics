// File d'attente unique et séquentielle des preuves et médias hors ligne (V1.4, Lot 9 §9.4).

import { accord } from '../ui/format.js';
import { apiRequest, getCsrfToken } from '../api.js';
import { getApercu, getUtilisateur } from '../auth.js';
import { estEnLigne, surConnectivite } from '../connectivite.js';
import { nombreEnAttente, synchroniser } from '../sync-queue.js';
import { show } from '../ui/island.js';
import {
  ajouterOperation,
  compterOperationsEnAttente,
  compterPhotosEnAttente,
  ecrireMeta,
  lireChargement,
  lireLivraison,
  lireMeta,
  listerChargements,
  listerLivraisons,
  listerOperations,
  listerPhotosEnAttente,
  listerToutesPhotos,
  majOperation,
  purgerPhotosEnvoyeesAnciennes,
  sauverChargement,
  sauverLivraison,
  sauverPhotoBlob,
  supprimerOperation,
  testerStockage,
} from './stockage.js';

const PALIERS_RETRY_MS = [5000, 15000, 60000];
const PERIODE_SURVEILLANCE_MS = 30000;
const CODES_404_TRANSITOIRES = new Set(['TOUR_NOT_FOUND', 'STOP_NOT_FOUND', 'DELIVERY_NOT_FOUND']);
const MAX_OPERATIONS_REJETEES = 50;
const MAX_JOURNAL_ENVOIS = 100;
const CLE_META_JOURNAL = 'journal_envois';
const CLE_META_COMPTEUR = 'compteur_envois';

let enCours = null;
let opEnVolId = null;
let relancerApres = false;
let derniereErreur = null;
let dernierSuccesMemo = null;
let derniereSortie = null;
let sortiesConsecutives = { cle: null, raison: '', count: 0, at: null };
let journalChain = Promise.resolve();
let compteurChain = Promise.resolve();
let minuterieRetry = 0;
let minuterieFond = 0;
let demarre = false;
let desabonnerConnectivite = null;
const alertesObligations = new Set();
const parentsDeclares = new Set();

function dateJourLocale() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const j = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${j}`;
}

function ecrireJournal({ action = 'file', resultat = 'ok', code = null, status = 0, detail = '' } = {}) {
  const entree = {
    at: new Date().toISOString(),
    action: String(action || 'file'),
    resultat,
    code: code ? String(code) : null,
    status: Number(status) || 0,
    detail: String(detail || ''),
  };
  journalChain = journalChain.then(async () => {
    try {
      const existant = await lireMeta(CLE_META_JOURNAL);
      const liste = Array.isArray(existant) ? [...existant, entree] : [entree];
      await ecrireMeta(CLE_META_JOURNAL, liste.slice(-MAX_JOURNAL_ENVOIS));
    } catch {
      // Le journal ne doit jamais bloquer la file d'envoi.
    }
  });
  return journalChain;
}

/**
 * V1.7.2 : supprime de la file d'envoi toutes les opérations en attente liées à un arrêt
 * ou une livraison (lors d'une annulation d'arrivée).
 */
export async function annulerEnvoisPourArret(arretId, livraisonId = null) {
  if (!arretId && !livraisonId) return { retires: 0, enVol: false };
  const ops = await listerOperations().catch(() => []);
  let retires = 0;
  let enVol = false;
  for (const op of ops) {
    const p = op?.payload ?? {};
    const correspond = (arretId && String(p.arret_id ?? '') === String(arretId))
      || (livraisonId && (String(p.livraison_id ?? '') === String(livraisonId) || String(p.id ?? '') === String(livraisonId)));
    if (!correspond) continue;
    if (op.op_id !== undefined && op.op_id !== null && op.op_id === opEnVolId) {
      // Déjà en cours d'envoi HTTP vers le serveur : l'annulation devra aussi être transmise.
      enVol = true;
      continue;
    }
    if (op.op_id !== undefined && op.op_id !== null) {
      await supprimerOperation(op.op_id).catch(() => {});
      retires += 1;
    }
  }
  if (retires > 0) notifierChangement();
  return { retires, enVol };
}

/** Journalise une erreur de stockage local (photo ou signature refusée par le téléphone). */
export function journaliserErreurStockage(detail = 'écriture photo refusée') {
  return ecrireJournal({ action: 'stockage', resultat: 'erreur', detail });
}

function lireCompteurNormalise(brut) {
  const aujourdhui = dateJourLocale();
  if (!brut || typeof brut !== 'object' || brut.date !== aujourdhui) {
    return { date: aujourdhui, operations: 0, photos: 0, dernierSucces: null };
  }
  return {
    date: aujourdhui,
    operations: Math.max(0, Number(brut.operations) || 0),
    photos: Math.max(0, Number(brut.photos) || 0),
    dernierSucces: typeof brut.dernierSucces === 'string' ? brut.dernierSucces : null,
  };
}

function incrementerCompteurEnvois(champ) {
  const now = new Date().toISOString();
  dernierSuccesMemo = now;
  compteurChain = compteurChain.then(async () => {
    try {
      const courant = lireCompteurNormalise(await lireMeta(CLE_META_COMPTEUR));
      if (champ === 'operations') courant.operations += 1;
      else if (champ === 'photos') courant.photos += 1;
      courant.dernierSucces = now;
      await ecrireMeta(CLE_META_COMPTEUR, courant);
    } catch {
      // Le compteur ne doit jamais bloquer la file d'envoi.
    }
  });
  return compteurChain;
}

function reinitialiserBlocageFile() {
  sortiesConsecutives = { cle: null, raison: '', count: 0, at: null };
}

async function enregistrerSortieAnticipee(raison, { cle = raison, compterBlocage = true, action = 'file', code = null, status = 0 } = {}) {
  const at = new Date().toISOString();
  derniereSortie = { at, raison };
  if (compterBlocage) {
    if (sortiesConsecutives.cle === cle) {
      sortiesConsecutives = { cle, raison, count: sortiesConsecutives.count + 1, at };
    } else {
      sortiesConsecutives = { cle, raison, count: 1, at };
    }
  }
  await ecrireJournal({ action, resultat: 'arret', code, status, detail: raison });
}

function notifierChangement() {
  globalThis.window?.dispatchEvent?.(new CustomEvent('pl-livraison-sync'));
}

function appartientAUtilisateur(item, userId) {
  if (!userId) return false;
  if (item?.utilisateur_id === undefined || item?.utilisateur_id === null || item?.utilisateur_id === '') {
    return true;
  }
  return String(item.utilisateur_id) === String(userId);
}

function construirePayloadLivraison(liv) {
  return {
    id: liv.id,
    arret_id: liv.arret_id,
    protocole_id: liv.protocole_id,
    protocole_version: liv.protocole_version,
    statut: liv.statut === 'echec' ? 'echec' : 'en_cours',
    etape_courante: liv.etape_courante,
    etapes_validees: liv.etapes_validees ?? [],
    ouverte_le: liv.ouverte_le,
    responsable_nom: liv.responsable_nom ?? null,
    reponses: liv.reponses ?? {},
    ...(liv.unites?.length ? { unites: liv.unites } : {}),
    lignes: (liv.lignes ?? []).map((l, idx) => ({
      id: l.id,
      type: l.type,
      produit_id: l.produit_id ?? null,
      code_barres: l.code_barres ?? null,
      libelle: l.libelle,
      qte_initiale: l.qte_initiale ?? null,
      qte_finale: l.qte_finale,
      motif: l.motif ?? null,
      note: l.note ?? null,
      source: l.source ?? 'ajout',
      position: idx,
    })),
    medias: (liv.medias ?? []).map((m) => ({
      id: m.id,
      etape: m.etape,
      action: m.action,
      type: m.type === 'signature' ? 'signature' : 'photo',
      temperature: m.temperature ?? null,
      pris_le: m.pris_le,
      lat: m.lat ?? null,
      lng: m.lng ?? null,
    })),
  };
}

async function marquerLivraisonVerrouilleeServeur(livId, arretId, bordereau = null) {
  let liv = arretId ? await lireLivraison(arretId) : null;
  if (!liv && livId) {
    const livs = await listerLivraisons();
    liv = livs.find((l) => l.id === livId) || null;
  }
  if (liv && (liv.verrouillee_serveur !== true || (bordereau && !liv.bordereau?.numero))) {
    await sauverLivraison({ ...liv, verrouillee_serveur: true, ...(bordereau ? { bordereau } : {}) });
  }
}

async function propagerIdServeur(ancienId, idServeur, arretId, opCouranteId, opsEnMemoire) {
  let liv = arretId ? await lireLivraison(arretId) : null;
  if (!liv && ancienId) {
    const livs = await listerLivraisons();
    liv = livs.find((l) => l.id === ancienId) || null;
  }
  if (liv) {
    await sauverLivraison({ ...liv, id: idServeur, envoye: true });
  }

  const photos = await listerToutesPhotos();
  for (const photo of photos) {
    if (photo?.livraison_id === ancienId) {
      await sauverPhotoBlob({ ...photo, livraison_id: idServeur }).catch(() => {});
    }
  }

  const ops = await listerOperations();
  for (const op of ops) {
    if (op.op_id === opCouranteId) continue;
    const p = op.payload;
    if (!p || (p.id !== ancienId && p.livraison_id !== ancienId)) continue;
    const nextPayload = {
      ...p,
      ...(p.id === ancienId ? { id: idServeur } : {}),
      ...(p.livraison_id === ancienId ? { livraison_id: idServeur } : {}),
    };
    await majOperation({ ...op, payload: nextPayload });
  }

  if (Array.isArray(opsEnMemoire)) {
    for (const op of opsEnMemoire) {
      if (op.op_id === opCouranteId) continue;
      const p = op.payload;
      if (!p || (p.id !== ancienId && p.livraison_id !== ancienId)) continue;
      op.payload = {
        ...p,
        ...(p.id === ancienId ? { id: idServeur } : {}),
        ...(p.livraison_id === ancienId ? { livraison_id: idServeur } : {}),
      };
    }
  }
}

function planifierReessai(essais) {
  window.clearTimeout(minuterieRetry);
  const delai = PALIERS_RETRY_MS[Math.min(Math.max(0, essais), PALIERS_RETRY_MS.length - 1)] ?? 60000;
  minuterieRetry = window.setTimeout(() => {
    void traiterFileLivraison();
  }, delai);
}

/** Enregistre une opération (`chargement.enregistrer`, `livraison.enregistrer`, `livraison.verrouiller`, `produits.save`). */
export async function enregistrerOperation({ type, action, payload } = {}, { declencher = true } = {}) {
  const act = action || type;
  if (!act || !payload) return;
  const utilisateurId = getUtilisateur()?.id ?? null;

  if ((act === 'livraison.enregistrer' || act === 'livraison.verrouiller') && payload.id) {
    const existantes = await listerOperations();
    const precedente = existantes.find((o) =>
      o.op_id !== opEnVolId
      && o.action === act
      && o.payload?.id === payload.id
      && (!utilisateurId || appartientAUtilisateur(o, utilisateurId))
    );
    if (precedente) {
      await majOperation({
        ...precedente,
        payload,
        utilisateur_id: precedente.utilisateur_id ?? utilisateurId,
        cree_le: new Date().toISOString(),
      });
      notifierChangement();
      if (declencher) {
        if (enCours) relancerApres = true;
        if (estEnLigne()) void traiterFileLivraison();
      }
      return;
    }
  }
  if (act === 'chargement.enregistrer' && payload.tournee_id) {
    const existantes = await listerOperations();
    const typeOp = payload.type || 'depart';
    const precedente = existantes.find((o) =>
      o.op_id !== opEnVolId
      && o.action === 'chargement.enregistrer'
      && o.payload?.tournee_id === payload.tournee_id
      && (o.payload?.type || 'depart') === typeOp
      && (!utilisateurId || appartientAUtilisateur(o, utilisateurId))
    );
    if (precedente) {
      await majOperation({
        ...precedente,
        payload,
        utilisateur_id: precedente.utilisateur_id ?? utilisateurId,
        cree_le: new Date().toISOString(),
      });
      notifierChangement();
      if (declencher) {
        if (enCours) relancerApres = true;
        if (estEnLigne()) void traiterFileLivraison();
      }
      return;
    }
  }

  await ajouterOperation({
    action: act,
    payload,
    utilisateur_id: utilisateurId,
    cree_le: new Date().toISOString(),
    essais: 0,
  });
  notifierChangement();
  if (declencher) {
    if (enCours) relancerApres = true;
    if (estEnLigne()) void traiterFileLivraison();
  }
}

/** Enfile un instantané de chargement (compatible avec `chargement.js`). */
export async function enfilerChargement(ch, options) {
  if (!ch?.id || !ch?.tournee_id) return;
  const payload = {
    id: ch.id,
    tournee_id: ch.tournee_id,
    ...(ch.type === 'retour' ? { type: 'retour' } : {}),
    protocole_id: ch.protocole_id,
    debut: ch.debut,
    fin: ch.fin ?? null,
    statut: ch.statut || 'en_cours',
    cagettes: ch.cagettes || {},
    ...(ch.reponses && Object.keys(ch.reponses).length ? { reponses: ch.reponses } : {}),
    ...(ch.unites?.length ? { unites: ch.unites } : {}),
    medias: (ch.medias || []).map((m) => ({
      id: m.id,
      etape: m.etape || 'CH',
      action: m.action,
      type: 'photo',
      temperature: m.temperature ?? null,
      pris_le: m.pris_le,
      lat: m.lat ?? null,
      lng: m.lng ?? null,
    })),
  };
  await enregistrerOperation({ action: 'chargement.enregistrer', payload }, options);
}

async function televerserPhoto(photo) {
  const form = new FormData();
  form.append('id', photo.id);
  const ext = photo.type === 'signature' ? 'png' : 'jpg';
  const fichierBlob = photo.blob instanceof Blob
    ? photo.blob
    : new Blob([photo.blob], { type: photo.mime || (photo.type === 'signature' ? 'image/png' : 'image/jpeg') });
  form.append('fichier', fichierBlob, photo.type === 'signature' ? `signature.${ext}` : `photo.${ext}`);

  const headers = { 'X-Requested-With': 'PrimeLogistics' };
  const csrf = getCsrfToken();
  if (csrf) headers['X-CSRF-Token'] = csrf;

  const res = await fetch('api/?action=medias.upload', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: form,
  });

  if (res.ok) return;
  let data = null;
  try { data = await res.json(); } catch {}
  const apiErr = data?.error || data || {};
  const err = new Error(apiErr.message || `HTTP ${res.status}`);
  err.status = res.status;
  err.code = apiErr.code || null;
  throw err;
}

async function parentEstDeclare(photo, userId) {
  if (photo.livraison_id) {
    if (parentsDeclares.has(`liv:${photo.livraison_id}`)) return true;
    const ops = await listerOperations();
    const enAttente = ops.some((o) =>
      appartientAUtilisateur(o, userId)
      && o.action === 'livraison.enregistrer'
      && o.payload?.id === photo.livraison_id
    );
    return !enAttente;
  }
  if (photo.chargement_id) {
    if (parentsDeclares.has(`ch:${photo.chargement_id}`)) return true;
    const ops = await listerOperations();
    const enAttente = ops.some((o) =>
      appartientAUtilisateur(o, userId)
      && o.action === 'chargement.enregistrer'
      && o.payload?.id === photo.chargement_id
    );
    return !enAttente;
  }
  return false;
}

async function archiverOperationRejetee(op, err, { essais = null, now = null } = {}) {
  const existantes = await lireMeta('operations_rejetees').catch(() => null);
  const liste = Array.isArray(existantes) ? [...existantes] : [];
  const horodatage = now || new Date().toISOString();
  const status = Number(err?.status || 0);
  const code = err?.code ?? null;
  const message = err?.message ?? '';
  const details = err?.details ?? null;
  liste.push({
    action: op.action,
    payload: op.payload,
    utilisateur_id: op.utilisateur_id ?? null,
    code,
    status,
    message,
    details,
    essais: essais ?? ((Number(op.essais) || 0) + 1),
    derniere_tentative: horodatage,
    derniere_erreur: { code, status, message, details },
    rejete_le: horodatage,
  });
  await ecrireMeta('operations_rejetees', liste.slice(-MAX_OPERATIONS_REJETEES));
}

function memeRefus(a, b) {
  if (!a || !b) return false;
  return (a.rejete_le || null) === (b.rejete_le || null)
    && a.action === b.action
    && (a.payload?.id || null) === (b.payload?.id || null)
    && (a.payload?.arret_id || null) === (b.payload?.arret_id || null)
    && (a.payload?.tournee_id || null) === (b.payload?.tournee_id || null);
}

/** Retire une entrée de la liste des opérations rejetées sans modifier les données serveur. */
export async function retirerOperationRejetee(entry) {
  if (!entry) return;
  const existantes = await lireMeta('operations_rejetees').catch(() => null);
  if (!Array.isArray(existantes) || existantes.length === 0) return;
  const idx = Number.isInteger(entry._idxRaw) && memeRefus(existantes[entry._idxRaw], entry)
    ? entry._idxRaw
    : existantes.findIndex((item) => memeRefus(item, entry));
  if (idx < 0) return;
  const suivantes = existantes.filter((_, i) => i !== idx);
  await ecrireMeta('operations_rejetees', suivantes);
  notifierChangement();
}

/** Ré-enfile une opération refusée à partir des données locales les plus récentes, puis lance l'envoi. */
export async function renvoyerOperationRejetee(entry) {
  if (!entry?.action) return;
  if (entry.action === 'livraison.enregistrer' || entry.action === 'livraison.verrouiller') {
    const arretId = entry.payload?.arret_id ?? null;
    const livId = entry.payload?.id ?? null;
    let liv = arretId ? await lireLivraison(arretId) : null;
    if (!liv && livId) {
      const toutes = await listerLivraisons();
      liv = toutes.find((l) => l.id === livId) || null;
    }
    if (entry.action === 'livraison.verrouiller') {
      if (liv) {
        await enregistrerOperation({
          action: 'livraison.enregistrer',
          payload: construirePayloadLivraison(liv),
        }, { declencher: false });
        await enregistrerOperation({
          action: 'livraison.verrouiller',
          payload: {
            id: liv.id,
            arret_id: liv.arret_id,
            verrouille_le: entry.payload?.verrouille_le || liv.cloturee_le || new Date().toISOString(),
          },
        }, { declencher: false });
      } else if (entry.payload) {
        await enregistrerOperation({ action: 'livraison.verrouiller', payload: entry.payload }, { declencher: false });
      }
    } else if (liv) {
      await enregistrerOperation({
        action: 'livraison.enregistrer',
        payload: construirePayloadLivraison(liv),
      }, { declencher: false });
    } else if (entry.payload) {
      await enregistrerOperation({ action: 'livraison.enregistrer', payload: entry.payload }, { declencher: false });
    }
  } else if (entry.action === 'chargement.enregistrer') {
    const tourneeId = entry.payload?.tournee_id ?? null;
    const ch = tourneeId ? await lireChargement(tourneeId) : null;
    if (ch) {
      await enfilerChargement(ch, { declencher: false });
    } else if (entry.payload) {
      await enregistrerOperation({ action: 'chargement.enregistrer', payload: entry.payload }, { declencher: false });
    }
  } else if (entry.payload) {
    await enregistrerOperation({ action: entry.action, payload: entry.payload }, { declencher: false });
  }

  await retirerOperationRejetee(entry);
  if (estEnLigne()) {
    await traiterFileLivraison();
  }
}

async function oublierRefusDe(op) {
  try {
    if (op?.action !== 'livraison.enregistrer' && op?.action !== 'chargement.enregistrer') return;
    const existantes = await lireMeta('operations_rejetees');
    if (!Array.isArray(existantes) || existantes.length === 0) return;
    const p = op.payload || {};
    const filtrees = existantes.filter((entry) => {
      const ep = entry?.payload || {};
      if (p.id && ep.id === p.id) return false;
      if (op.action === 'livraison.enregistrer' && p.arret_id && ep.arret_id === p.arret_id) return false;
      if (op.action === 'chargement.enregistrer' && p.tournee_id && ep.tournee_id === p.tournee_id) return false;
      return true;
    });
    if (filtrees.length !== existantes.length) {
      await ecrireMeta('operations_rejetees', filtrees);
    }
  } catch {
    // une erreur ne doit jamais bloquer la file
  }
}

/** Indique si la file de livraison est en cours de traitement. */
export function envoiEnCours() {
  return enCours !== null;
}

/** Retourne la dernière erreur rencontrée lors de la synchronisation, ou null. */
export function derniereErreurEnvoi() {
  return derniereErreur;
}

/** Retourne les dernières lignes du journal circulaire des envois (100 max). */
export async function lireJournalEnvois() {
  try {
    const liste = await lireMeta(CLE_META_JOURNAL);
    return Array.isArray(liste) ? liste : [];
  } catch {
    return [];
  }
}

/** Retourne le compteur journalier des envois réussis (remis à zéro chaque jour). */
export async function lireCompteurEnvois() {
  try {
    const brut = await lireMeta(CLE_META_COMPTEUR);
    const norm = lireCompteurNormalise(brut);
    if (norm.dernierSucces && !dernierSuccesMemo) {
      dernierSuccesMemo = norm.dernierSucces;
    }
    return norm;
  } catch {
    return lireCompteurNormalise(null);
  }
}

/** Retourne l'état instantané de la file d'envoi. */
export function etatFile() {
  return {
    enCours: enCours !== null,
    derniereSortie,
    dernierSucces: dernierSuccesMemo,
    blocage: sortiesConsecutives.count >= 3
      ? {
        cle: sortiesConsecutives.cle,
        raison: sortiesConsecutives.raison,
        count: sortiesConsecutives.count,
        at: sortiesConsecutives.at,
      }
      : null,
  };
}

/** Exécute séquentiellement les opérations en attente puis les photos/signatures. */
export function traiterFileLivraison() {
  if (enCours) {
    void ecrireJournal({ action: 'file', resultat: 'arret', detail: 'file déjà en cours' });
    return enCours;
  }
  relancerApres = false;
  enCours = (async () => {
    try {
      if (!estEnLigne()) {
        await enregistrerSortieAnticipee('hors ligne', { compterBlocage: false });
        return;
      }
      const utilisateur = getUtilisateur();
      if (!utilisateur?.id) {
        await enregistrerSortieAnticipee("pas d'utilisateur", { compterBlocage: false });
        return;
      }
      if (getApercu() !== null) {
        await enregistrerSortieAnticipee('mode Voir en tant que', { compterBlocage: false });
        return;
      }
      const userId = String(utilisateur.id);

      let envoyes = 0;
      const [nbMisesAJour, opsInit, photosInit] = await Promise.all([
        nombreEnAttente(),
        listerOperations(),
        listerPhotosEnAttente(),
      ]);
      const nbInfos = opsInit.filter((o) => appartientAUtilisateur(o, userId)).length;
      const nbPhotos = photosInit.filter((p) => appartientAUtilisateur(p, userId)).length;
      await ecrireJournal({
        action: 'file',
        resultat: 'ok',
        detail: `début · ${accord(nbInfos, 'information')} · ${accord(nbPhotos, 'photo')} · ${accord(nbMisesAJour, 'mise', 'mises')} à jour de tournée`,
      });

      if (nbMisesAJour > 0) {
        await synchroniser();
        const nbRestant = await nombreEnAttente();
        envoyes += Math.max(0, nbMisesAJour - nbRestant);
        if (nbRestant > 0) {
          await enregistrerSortieAnticipee(
            `${nbRestant} mise${nbRestant > 1 ? 's' : ''} à jour de tournée encore en attente`,
            { cle: 'sync_queue_bloquee', compterBlocage: true }
          );
          planifierReessai(0);
          return;
        }
      }

      const ops = await listerOperations();
      const livraisonsSautees = new Set();
      for (const op of ops) {
        if (!estEnLigne()) {
          await enregistrerSortieAnticipee('hors ligne', { compterBlocage: false });
          return;
        }
        if (!appartientAUtilisateur(op, userId)) continue;
        const idLiv = (op.action === 'livraison.enregistrer' || op.action === 'livraison.verrouiller')
          ? op.payload?.id
          : null;
        if (idLiv && livraisonsSautees.has(idLiv)) continue;

        const now = new Date().toISOString();
        const essais = (Number(op.essais) || 0) + 1;
        opEnVolId = op.op_id;
        try {
          const resultat = await apiRequest(op.action, op.payload);
          derniereErreur = null;
          reinitialiserBlocageFile();
          if (op.action === 'chargement.enregistrer' && op.payload?.tournee_id) {
            parentsDeclares.add(`ch:${op.payload.id}`);
            const ch = await lireChargement(op.payload.tournee_id, op.payload.type || 'depart');
            if (ch) await sauverChargement({ ...ch, envoye: true });
          } else if (op.action === 'livraison.enregistrer') {
            const ancienId = op.payload?.id || null;
            const idServeur = (typeof resultat?.id === 'string' && resultat.id !== '') ? resultat.id : ancienId;
            if (idServeur) parentsDeclares.add(`liv:${idServeur}`);
            if (ancienId && idServeur && idServeur !== ancienId) {
              await propagerIdServeur(ancienId, idServeur, op.payload?.arret_id, op.op_id, ops);
            } else if (op.payload?.arret_id) {
              const liv = await lireLivraison(op.payload.arret_id);
              if (liv) await sauverLivraison({ ...liv, envoye: true });
            }
          } else if (op.action === 'livraison.verrouiller') {
            await marquerLivraisonVerrouilleeServeur(op.payload?.id, op.payload?.arret_id, resultat?.bordereau ?? null);
          }
          await oublierRefusDe(op);
          await supprimerOperation(op.op_id);
          envoyes += 1;
          await incrementerCompteurEnvois('operations');
          await ecrireJournal({ action: op.action, resultat: 'ok', status: 200, detail: 'OK' });
          notifierChangement();
        } catch (err) {
          const status = Number(err?.status || 0);
          const code = String(err?.code || '');
          const derniereErreurObj = {
            code: code || null,
            status,
            message: String(err?.message || ''),
          };
          if (status === 401 || code === 'UNAUTHENTICATED') {
            derniereErreur = `${op.action} : ${code || `HTTP ${status}`} — ${err?.message || ''}`.trim();
            await majOperation({ ...op, essais, derniere_tentative: now, derniere_erreur: derniereErreurObj });
            await ecrireJournal({ action: op.action, resultat: 'erreur', code, status, detail: err?.message || code || `HTTP ${status}` });
            await enregistrerSortieAnticipee(code || `HTTP ${status}`, { cle: 'session_expiree', compterBlocage: true, action: op.action, code, status });
            return;
          }
          if (status === 403) {
            derniereErreur = `${op.action} : ${code || `HTTP ${status}`} — ${err?.message || ''}`.trim();
            await majOperation({ ...op, essais, derniere_tentative: now, derniere_erreur: derniereErreurObj });
            await ecrireJournal({ action: op.action, resultat: 'erreur', code, status, detail: err?.message || code || `HTTP ${status}` });
            await enregistrerSortieAnticipee(code || `HTTP ${status}`, { cle: `op_${code || status}`, compterBlocage: true, action: op.action, code, status });
            return;
          }
          if (status === 409 && code === 'LIVRAISON_VERROUILLEE') {
            await marquerLivraisonVerrouilleeServeur(op.payload?.id, op.payload?.arret_id);
            await supprimerOperation(op.op_id);
            await ecrireJournal({ action: op.action, resultat: 'ignore', code, status, detail: 'déjà verrouillée' });
            notifierChangement();
            continue;
          }
          if (status === 409 && code === 'OBLIGATIONS_MANQUANTES') {
            await archiverOperationRejetee(op, err, { essais, now });
            await supprimerOperation(op.op_id);
            await ecrireJournal({ action: op.action, resultat: 'erreur', code, status, detail: err?.message || code });
            notifierChangement();
            const key = op.payload?.id || String(op.op_id);
            if (!alertesObligations.has(key)) {
              alertesObligations.add(key);
              show({ icon: 'warning', title: 'Livraison incomplète : rouvrez le point', duration: 5000 });
            }
            if (op.payload?.id) livraisonsSautees.add(op.payload.id);
            continue;
          }
          if (status === 404 && CODES_404_TRANSITOIRES.has(code)) {
            await majOperation({ ...op, essais, derniere_tentative: now, derniere_erreur: derniereErreurObj });
            await ecrireJournal({ action: op.action, resultat: 'erreur', code, status, detail: err?.message || code });
            planifierReessai(essais - 1);
            if (idLiv) livraisonsSautees.add(idLiv);
            continue;
          }
          if (status === 400 && code.startsWith('INVALID_')) {
            derniereErreur = `${op.action} : ${code || `HTTP ${status}`} — ${err?.message || ''}`.trim();
            await archiverOperationRejetee(op, err, { essais, now });
            await ecrireJournal({ action: op.action, resultat: 'erreur', code, status, detail: err?.message || code });
            console.warn('[livraison]', op.action, err);
            await supprimerOperation(op.op_id);
            notifierChangement();
            continue;
          }
          derniereErreur = `${op.action} : ${code || `HTTP ${status || 'réseau'}`} — ${err?.message || ''}`.trim();
          await majOperation({ ...op, essais, derniere_tentative: now, derniere_erreur: derniereErreurObj });
          await ecrireJournal({ action: op.action, resultat: 'erreur', code: code || null, status, detail: err?.message || (status === 0 ? 'erreur réseau' : `HTTP ${status}`) });
          await enregistrerSortieAnticipee(
            status === 0 ? 'erreur réseau' : (code || `HTTP ${status}`),
            { cle: status === 0 ? 'erreur_reseau' : `op_${code || status}`, compterBlocage: true, action: op.action, code, status }
          );
          planifierReessai(essais - 1);
          return;
        } finally {
          opEnVolId = null;
        }
      }

      const photos = await listerPhotosEnAttente();
      for (const photo of photos) {
        if (!estEnLigne()) {
          await enregistrerSortieAnticipee('hors ligne', { compterBlocage: false });
          return;
        }
        if (!appartientAUtilisateur(photo, userId)) continue;
        if (!(await parentEstDeclare(photo, userId))) {
          await ecrireJournal({ action: 'medias.upload', resultat: 'ignore', detail: 'parent pas encore déclaré' });
          continue;
        }
        const now = new Date().toISOString();
        const essais = (Number(photo.essais) || 0) + 1;
        try {
          await televerserPhoto(photo);
          derniereErreur = null;
          reinitialiserBlocageFile();
          await sauverPhotoBlob({
            ...photo,
            envoye: true,
            envoye_le: now,
            essais,
            derniere_tentative: now,
            derniere_erreur: null,
          }).catch(() => {});
          envoyes += 1;
          await incrementerCompteurEnvois('photos');
          await ecrireJournal({ action: 'medias.upload', resultat: 'ok', status: 200, detail: 'OK' });
          notifierChangement();
        } catch (err) {
          const status = Number(err?.status || 0);
          const code = String(err?.code || '');
          const derniereErreurObj = {
            code: code || null,
            status,
            message: String(err?.message || ''),
          };
          if (status === 401 || code === 'UNAUTHENTICATED' || status === 403) {
            derniereErreur = `Photo : ${code || `HTTP ${status}`} — ${err?.message || ''}`.trim();
            await sauverPhotoBlob({ ...photo, essais, derniere_tentative: now, derniere_erreur: derniereErreurObj }).catch(() => {});
            await ecrireJournal({ action: 'medias.upload', resultat: 'erreur', code, status, detail: err?.message || code || `HTTP ${status}` });
            await enregistrerSortieAnticipee(code || `HTTP ${status}`, { cle: `media_${code || status}`, compterBlocage: true, action: 'medias.upload', code, status });
            return;
          }
          if (status === 404 && code === 'MEDIA_NOT_FOUND') {
            derniereErreur = `Photo non déclarée (${code})`;
            const essaisMedia = (Number(photo.essais_media) || 0) + 1;
            await sauverPhotoBlob({
              ...photo,
              essais,
              essais_media: essaisMedia,
              derniere_tentative: now,
              derniere_erreur: derniereErreurObj,
            }).catch(() => {});
            await ecrireJournal({ action: 'medias.upload', resultat: 'erreur', code, status, detail: code });
            if (photo.livraison_id) {
              const livs = await listerLivraisons();
              const liv = livs.find((l) => l.id === photo.livraison_id);
              if (liv && liv.verrouillee_serveur !== true) {
                parentsDeclares.delete(`liv:${liv.id}`);
                await enregistrerOperation({
                  action: 'livraison.enregistrer',
                  payload: construirePayloadLivraison(liv),
                }, { declencher: false });
              }
            } else if (photo.chargement_id) {
              const chs = await listerChargements();
              const ch = chs.find((c) => c.id === photo.chargement_id);
              if (ch) {
                parentsDeclares.delete(`ch:${ch.id}`);
                await enfilerChargement(ch, { declencher: false });
              }
            }
            planifierReessai(essaisMedia - 1);
            notifierChangement();
            continue;
          }
          if ((status === 400 && code.startsWith('INVALID_')) || status === 413) {
            derniereErreur = `Photo : ${code || `HTTP ${status}`} — ${err?.message || ''}`.trim();
            console.warn('[livraison] medias.upload', err);
            await sauverPhotoBlob({
              ...photo,
              essais,
              derniere_tentative: now,
              derniere_erreur: derniereErreurObj,
              rejetee: true,
              rejet_code: code || `HTTP_${status}`,
            }).catch(() => {});
            await ecrireJournal({ action: 'medias.upload', resultat: 'erreur', code: code || `HTTP_${status}`, status, detail: err?.message || code || `HTTP ${status}` });
            notifierChangement();
            continue;
          }
          derniereErreur = `Photo : ${code || `HTTP ${status || 'réseau'}`} — ${err?.message || ''}`.trim();
          await sauverPhotoBlob({ ...photo, essais, derniere_tentative: now, derniere_erreur: derniereErreurObj }).catch(() => {});
          await ecrireJournal({ action: 'medias.upload', resultat: 'erreur', code: code || null, status, detail: err?.message || (status === 0 ? 'erreur réseau' : `HTTP ${status}`) });
          await enregistrerSortieAnticipee(
            status === 0 ? 'erreur réseau' : (code || `HTTP ${status}`),
            { cle: status === 0 ? 'erreur_reseau' : `media_${code || status}`, compterBlocage: true, action: 'medias.upload', code, status }
          );
          planifierReessai(0);
          return;
        }
      }

      reinitialiserBlocageFile();
      await ecrireJournal({
        action: 'file',
        resultat: 'ok',
        detail: `fin · ${envoyes} envoyés`,
      });
      await purgerPhotosEnvoyeesAnciennes(24 * 3600 * 1000);
    } finally {
      enCours = null;
      notifierChangement();
      if (relancerApres && estEnLigne()) {
        relancerApres = false;
        void traiterFileLivraison();
      }
    }
  })();
  notifierChangement();
  return enCours;
}

export async function nombreDonneesLivraisonEnAttente() {
  const userId = getUtilisateur()?.id ?? null;
  if (!userId) {
    const [ops, photos] = await Promise.all([
      compterOperationsEnAttente(),
      compterPhotosEnAttente(),
    ]);
    return { operations: ops, photos, total: ops + photos };
  }
  const [opsListe, photosListe] = await Promise.all([
    listerOperations(),
    listerPhotosEnAttente(),
  ]);
  const ops = opsListe.filter((o) => appartientAUtilisateur(o, userId)).length;
  const photos = photosListe.filter((p) => appartientAUtilisateur(p, userId)).length;
  return { operations: ops, photos, total: ops + photos };
}

async function reconcilierLivraisonsAvecPhotosEnAttente() {
  const utilisateur = getUtilisateur();
  if (!utilisateur?.id || getApercu() !== null) return;
  const userId = String(utilisateur.id);
  const [photos, livs, ops] = await Promise.all([
    listerPhotosEnAttente(),
    listerLivraisons(),
    listerOperations(),
  ]);
  const livIdsPhotos = new Set(
    photos
      .filter((p) => p?.livraison_id && appartientAUtilisateur(p, userId))
      .map((p) => p.livraison_id)
  );
  if (livIdsPhotos.size === 0) return;

  for (const liv of livs) {
    if (!liv?.id || !liv?.arret_id || liv.verrouillee_serveur === true) continue;
    if (!livIdsPhotos.has(liv.id)) continue;
    const dejaEnFile = ops.some((o) =>
      appartientAUtilisateur(o, userId)
      && o.action === 'livraison.enregistrer'
      && (o.payload?.id === liv.id || o.payload?.arret_id === liv.arret_id)
    );
    if (dejaEnFile) continue;

    await enregistrerOperation({
      action: 'livraison.enregistrer',
      payload: construirePayloadLivraison(liv),
    }, { declencher: false });

    const opsVerrou = ops.filter((o) =>
      appartientAUtilisateur(o, userId)
      && o.action === 'livraison.verrouiller'
      && o.payload?.id === liv.id
    );
    for (const opVerrou of opsVerrou) {
      await supprimerOperation(opVerrou.op_id);
      await ajouterOperation({
        action: opVerrou.action,
        payload: opVerrou.payload,
        utilisateur_id: opVerrou.utilisateur_id ?? userId,
        cree_le: opVerrou.cree_le || new Date().toISOString(),
        essais: Number(opVerrou.essais) || 0,
      });
    }
  }
}

function surVisibilite() {
  if (document.visibilityState === 'visible' && estEnLigne()) {
    void traiterFileLivraison();
  }
}

export function demarrerEnvoiLivraison() {
  if (demarre) return;
  demarre = true;
  void testerStockage().then((st) => {
    if (st?.fragile) notifierChangement();
  }).catch(() => {});
  void lireCompteurEnvois();
  desabonnerConnectivite = surConnectivite((enLigne) => {
    if (enLigne) void traiterFileLivraison();
  });
  document.addEventListener('visibilitychange', surVisibilite);
  minuterieFond = window.setInterval(async () => {
    if (!estEnLigne()) return;
    const { total } = await nombreDonneesLivraisonEnAttente();
    if (total > 0) void traiterFileLivraison();
  }, PERIODE_SURVEILLANCE_MS);
  void reconcilierLivraisonsAvecPhotosEnAttente()
    .catch(() => {})
    .finally(() => {
      if (demarre && estEnLigne()) void traiterFileLivraison();
    });
}

export function arreterEnvoiLivraison() {
  demarre = false;
  relancerApres = false;
  parentsDeclares.clear();
  desabonnerConnectivite?.();
  desabonnerConnectivite = null;
  document.removeEventListener('visibilitychange', surVisibilite);
  window.clearInterval(minuterieFond);
  window.clearTimeout(minuterieRetry);
}
