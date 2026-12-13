// File d'attente unique et séquentielle des preuves et médias hors ligne (V1.4, Lot 9 §9.4).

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
  listerOperations,
  listerPhotosEnAttente,
  majOperation,
  purgerPhotosEnvoyeesAnciennes,
  sauverChargement,
  sauverLivraison,
  sauverPhotoBlob,
  supprimerOperation,
} from './stockage.js';

const PALIERS_RETRY_MS = [5000, 15000, 60000];
const PERIODE_SURVEILLANCE_MS = 30000;
const CODES_404_TRANSITOIRES = new Set(['TOUR_NOT_FOUND', 'STOP_NOT_FOUND', 'DELIVERY_NOT_FOUND']);
const MAX_OPERATIONS_REJETEES = 50;

let enCours = null;
let relancerApres = false;
let derniereErreur = null;
let minuterieRetry = 0;
let minuterieFond = 0;
let demarre = false;
let desabonnerConnectivite = null;
const alertesObligations = new Set();
const parentsDeclares = new Set();

function notifierChangement() {
  globalThis.window?.dispatchEvent?.(new CustomEvent('pl-livraison-sync'));
}

function planifierReessai(essais) {
  window.clearTimeout(minuterieRetry);
  const delai = PALIERS_RETRY_MS[Math.min(Math.max(0, essais), PALIERS_RETRY_MS.length - 1)] ?? 60000;
  minuterieRetry = window.setTimeout(() => {
    void traiterFileLivraison();
  }, delai);
}

/** Enregistre une opération (`chargement.enregistrer`, `livraison.enregistrer`, `livraison.verrouiller`, `produits.save`). */
export async function enregistrerOperation({ type, action, payload } = {}) {
  const act = action || type;
  if (!act || !payload) return;

  if ((act === 'livraison.enregistrer' || act === 'livraison.verrouiller') && payload.id) {
    const existantes = await listerOperations();
    const precedente = existantes.find((o) => o.action === act && o.payload?.id === payload.id);
    if (precedente) {
      await majOperation({ ...precedente, payload, cree_le: new Date().toISOString() });
      notifierChangement();
      if (enCours) relancerApres = true;
      if (estEnLigne()) void traiterFileLivraison();
      return;
    }
  }
  if (act === 'chargement.enregistrer' && payload.tournee_id) {
    const existantes = await listerOperations();
    const precedente = existantes.find((o) => o.action === 'chargement.enregistrer' && o.payload?.tournee_id === payload.tournee_id);
    if (precedente) {
      await majOperation({ ...precedente, payload, cree_le: new Date().toISOString() });
      notifierChangement();
      if (enCours) relancerApres = true;
      if (estEnLigne()) void traiterFileLivraison();
      return;
    }
  }

  await ajouterOperation({ action: act, payload, cree_le: new Date().toISOString(), essais: 0 });
  notifierChangement();
  if (enCours) relancerApres = true;
  if (estEnLigne()) void traiterFileLivraison();
}

/** Enfile un instantané de chargement (compatible avec `chargement.js`). */
export async function enfilerChargement(ch) {
  if (!ch?.id || !ch?.tournee_id) return;
  const payload = {
    id: ch.id,
    tournee_id: ch.tournee_id,
    protocole_id: ch.protocole_id,
    debut: ch.debut,
    fin: ch.fin ?? null,
    statut: ch.statut || 'en_cours',
    cagettes: ch.cagettes || {},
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
  await enregistrerOperation({ action: 'chargement.enregistrer', payload });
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

async function parentEstDeclare(photo) {
  if (photo.livraison_id) {
    if (parentsDeclares.has(`liv:${photo.livraison_id}`)) return true;
    const ops = await listerOperations();
    const enAttente = ops.some((o) => o.action === 'livraison.enregistrer' && o.payload?.id === photo.livraison_id);
    return !enAttente;
  }
  if (photo.chargement_id) {
    if (parentsDeclares.has(`ch:${photo.chargement_id}`)) return true;
    const ops = await listerOperations();
    const enAttente = ops.some((o) => o.action === 'chargement.enregistrer' && o.payload?.id === photo.chargement_id);
    return !enAttente;
  }
  return false;
}

async function archiverOperationRejetee(op, err) {
  const existantes = await lireMeta('operations_rejetees').catch(() => null);
  const liste = Array.isArray(existantes) ? [...existantes] : [];
  liste.push({
    action: op.action,
    payload: op.payload,
    code: err?.code ?? null,
    message: err?.message ?? '',
    rejete_le: new Date().toISOString(),
  });
  await ecrireMeta('operations_rejetees', liste.slice(-MAX_OPERATIONS_REJETEES));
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

/** Exécute séquentiellement les opérations en attente puis les photos/signatures. */
export function traiterFileLivraison() {
  if (enCours) return enCours;
  relancerApres = false;
  enCours = (async () => {
    try {
      if (!estEnLigne()) return;
      if (getUtilisateur() === null || getApercu() !== null) return;

      if ((await nombreEnAttente()) > 0) {
        await synchroniser();
        if ((await nombreEnAttente()) > 0) {
          planifierReessai(0);
          return;
        }
      }

      const ops = await listerOperations();
      const livraisonsSautees = new Set();
      for (const op of ops) {
        if (!estEnLigne()) return;
        const idLiv = (op.action === 'livraison.enregistrer' || op.action === 'livraison.verrouiller')
          ? op.payload?.id
          : null;
        if (idLiv && livraisonsSautees.has(idLiv)) continue;

        try {
          await apiRequest(op.action, op.payload);
          derniereErreur = null;
          if (op.action === 'chargement.enregistrer' && op.payload?.tournee_id) {
            parentsDeclares.add(`ch:${op.payload.id}`);
            const ch = await lireChargement(op.payload.tournee_id);
            if (ch) await sauverChargement({ ...ch, envoye: true });
          } else if (op.action === 'livraison.enregistrer' && op.payload?.arret_id) {
            parentsDeclares.add(`liv:${op.payload.id}`);
            const liv = await lireLivraison(op.payload.arret_id);
            if (liv) await sauverLivraison({ ...liv, envoye: true });
          }
          await oublierRefusDe(op);
          await supprimerOperation(op.op_id);
          notifierChangement();
        } catch (err) {
          const status = Number(err?.status || 0);
          const code = String(err?.code || '');
          if (status === 409 && code === 'LIVRAISON_VERROUILLEE') {
            await supprimerOperation(op.op_id);
            notifierChangement();
            continue;
          }
          if (status === 409 && code === 'OBLIGATIONS_MANQUANTES') {
            await archiverOperationRejetee(op, err);
            await supprimerOperation(op.op_id);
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
            const essais = (Number(op.essais) || 0) + 1;
            await majOperation({ ...op, essais });
            planifierReessai(essais - 1);
            if (idLiv) livraisonsSautees.add(idLiv);
            continue;
          }
          if (status >= 400 && status < 500 && status !== 429) {
            derniereErreur = `${op.action} : ${code || `HTTP ${status}`} — ${err?.message || ''}`.trim();
            await archiverOperationRejetee(op, err);
            console.warn('[livraison]', op.action, err);
            await supprimerOperation(op.op_id);
            notifierChangement();
            continue;
          }
          derniereErreur = `${op.action} : ${code || `HTTP ${status || 'réseau'}`} — ${err?.message || ''}`.trim();
          const essais = (Number(op.essais) || 0) + 1;
          await majOperation({ ...op, essais });
          planifierReessai(essais - 1);
          return;
        }
      }

      const photos = await listerPhotosEnAttente();
      for (const photo of photos) {
        if (!estEnLigne()) return;
        if (!(await parentEstDeclare(photo))) continue;
        try {
          await televerserPhoto(photo);
          derniereErreur = null;
          await sauverPhotoBlob({ ...photo, envoye: true, envoye_le: new Date().toISOString() });
          notifierChangement();
        } catch (err) {
          const status = Number(err?.status || 0);
          const code = String(err?.code || '');
          if (status === 404 && code === 'MEDIA_NOT_FOUND') {
            derniereErreur = `Photo non déclarée (${code})`;
            // La livraison/chargement n'est peut-être pas encore envoyé : on réessaiera.
            planifierReessai(1);
            return;
          }
          if (status >= 400 && status < 500 && status !== 429) {
            derniereErreur = `Photo : ${code || `HTTP ${status}`} — ${err?.message || ''}`.trim();
            console.warn('[livraison] medias.upload', err);
            await sauverPhotoBlob({
              ...photo,
              rejetee: true,
              rejet_code: code || `HTTP_${status}`,
            });
            notifierChangement();
            continue;
          }
          derniereErreur = `Photo : ${code || `HTTP ${status || 'réseau'}`} — ${err?.message || ''}`.trim();
          planifierReessai(0);
          return;
        }
      }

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
  const [ops, photos] = await Promise.all([
    compterOperationsEnAttente(),
    compterPhotosEnAttente(),
  ]);
  return { operations: ops, photos, total: ops + photos };
}

export function demarrerEnvoiLivraison() {
  if (demarre) return;
  demarre = true;
  desabonnerConnectivite = surConnectivite((enLigne) => {
    if (enLigne) void traiterFileLivraison();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && estEnLigne()) {
      void traiterFileLivraison();
    }
  });
  minuterieFond = window.setInterval(async () => {
    if (!estEnLigne()) return;
    const { total } = await nombreDonneesLivraisonEnAttente();
    if (total > 0) void traiterFileLivraison();
  }, PERIODE_SURVEILLANCE_MS);
  if (estEnLigne()) void traiterFileLivraison();
}

export function arreterEnvoiLivraison() {
  demarre = false;
  desabonnerConnectivite?.();
  desabonnerConnectivite = null;
  window.clearInterval(minuterieFond);
  window.clearTimeout(minuterieRetry);
}
