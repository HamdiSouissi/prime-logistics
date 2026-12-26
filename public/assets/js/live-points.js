// V1.6 — Points d'une tournée en cours : relus toutes les 60 s, au retour au premier plan, au retour
// du réseau et à la réception d'un push. Indépendant du GPS (ne passe pas par tours.position).
import { apiRequest } from './api.js';
import { getState, setState } from './state.js';
import { recomputeTotals, toStop } from './live-tour.js';
import { nombreEnAttente, synchroniser } from './sync-queue.js';
import { notifierIle } from './ui/ile-bureau.js';

const PAS_MS = 60_000;
const FIGES = new Set(['arrived', 'done', 'failed', 'skipped']);

let minuteur = 0;
let revision = -1;
let tourSuivi = null;
let enCours = false;
let branche = false;

function tourActif() {
  const t = getState().liveTour;
  return t && ['in_progress', 'paused'].includes(t.status) ? t : null;
}

/** Une feuille de livraison ou « Réorganiser » est ouverte : on attend sa fermeture. */
export function interfaceOccupee() {
  const st = getState();
  if (st.liveEdit || st.tourEdit) return true;
  if (typeof document === 'undefined') return false;
  if (document.body?.classList?.contains('lv-feuille-ouverte')) return true;
  return Boolean(document.querySelector('.lg-panel-backdrop, .lv-sheet'));
}

function stopDepuisArret(arret, ordre) {
  const lieu = arret.lieu ?? {};
  return toStop({
    id: arret.id,
    placeId: lieu.id ?? arret.lieu_id,
    nom: lieu.nom,
    telephone: lieu.telephone,
    email: lieu.email,
    informations: lieu.informations,
    label: lieu.adresse ?? lieu.nom,
    secondary: lieu.nom,
    lat: lieu.lat,
    lng: lieu.lng,
    type: lieu.type,
    enseigne: lieu.enseigne,
    numero: lieu.numero ?? null,
    preparation: arret.preparation ?? null,
    window: lieu.creneau_debut && lieu.creneau_fin ? { start: lieu.creneau_debut, end: lieu.creneau_fin } : null,
  }, ordre);
}

/**
 * Fusion par identifiant d'arrêt : ne retire que les arrêts explicitement déplacés par le bureau
 * (`retiresServeur`) s'ils sont « pending » ou « en_route », ajoute les nouveaux à leur position,
 * et ne touche JAMAIS à un arrêt arrived/done/failed/skipped.
 */
export function fusionnerArrets(tour, arretsServeur, retiresServeur = []) {
  const retiresIds = new Set((Array.isArray(retiresServeur) ? retiresServeur : []).map(String));
  const retires = [];
  const ajoutes = [];
  const gardes = tour.stops.filter((stop) => {
    if (!retiresIds.has(String(stop.id)) || FIGES.has(stop.status)) return true;
    retires.push(stop);
    return false;
  });
  const connus = new Set(gardes.map((s) => String(s.id)));
  const resultat = [...gardes];
  for (const arret of arretsServeur) {
    if (connus.has(String(arret.id))) continue;
    if (arret.statut && arret.statut !== 'prevu') continue; // un arrêt déjà réglé côté serveur n'est pas à refaire
    const nouveau = stopDepuisArret(arret, 0);
    // Position : avant le premier arrêt déjà présent qui suit celui-ci côté serveur.
    const suivants = new Set(arretsServeur.filter((a) => a.position > arret.position).map((a) => String(a.id)));
    let idx = resultat.findIndex((s) => suivants.has(String(s.id)) && !FIGES.has(s.status));
    if (idx < 0) idx = resultat.length;
    resultat.splice(idx, 0, nouveau);
    ajoutes.push(nouveau);
  }
  const stops = resultat.map((s, i) => ({ ...s, order: i }));

  return { stops, retires, ajoutes };
}

async function verifier() {
  if (enCours) return;
  const tour = tourActif();
  if (!tour || !tour.id) return;
  if (tourSuivi !== tour.id) {
    tourSuivi = tour.id;
    revision = -1;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  enCours = true;
  try {
    // D'abord la file d'événements ; s'il en reste en attente, rien n'est appliqué (nouvel essai au passage suivant).
    try {
      await synchroniser({ automatique: true });
    } catch {
      return;
    }
    if ((await nombreEnAttente()) > 0) return;
    // V1.7.0.1 : les colis de la tournée suivent le même rythme que les points.
    void import('./livraison/unites.js').then((m) => m.chargerUnites(tour)).catch(() => {});
    if (interfaceOccupee()) return;
    const data = await apiRequest('tours.points', { tour_id: tour.id, revision });
    if (!data || data.inchange) return;
    const courant = tourActif();
    if (!courant || courant.id !== tour.id) return;
    const { stops, retires, ajoutes } = fusionnerArrets(
      courant,
      Array.isArray(data.arrets) ? data.arrets : [],
      Array.isArray(data.retires) ? data.retires : [],
    );
    revision = Number(data.revision) || 0;
    if (retires.length === 0 && ajoutes.length === 0) return;
    setState({ liveTour: recomputeTotals({ ...courant, stops }) });
    // M11 : recalcule le tracé, les heures de passage et la fin prévue après ajout ou retrait.
    import('./live-actions.js')
      .then((m) => m.recalculerApresModificationPoints?.())
      .catch(() => {});
    for (const s of retires) {
      notifierIle({ type: 'info', titre: `Point retiré · ${s.nom || s.secondary || s.label}`, duree: 5000 });
    }
    for (const s of ajoutes) {
      notifierIle({ type: 'info', titre: `Point ajouté · ${s.nom || s.secondary || s.label}`, duree: 5000 });
    }
  } catch {
    // Hors ligne ou erreur serveur : on réessaie au prochain passage, sans bruit.
  } finally {
    enCours = false;
  }
}

/** Démarre le suivi des points (appelé au démarrage ou à la reprise d'une tournée). */
export function demarrerSuiviPoints() {
  if (!branche) {
    branche = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void verifier();
    });
    window.addEventListener('online', () => { void verifier(); });
    navigator.serviceWorker?.addEventListener?.('message', (event) => {
      if (event.data?.type === 'pl-points-maj') void verifier();
    });
  }
  if (minuteur) return;
  minuteur = window.setInterval(() => { void verifier(); }, PAS_MS);
  void verifier();
}

export function arreterSuiviPoints() {
  if (minuteur) window.clearInterval(minuteur);
  minuteur = 0;
  revision = -1;
  tourSuivi = null;
}
