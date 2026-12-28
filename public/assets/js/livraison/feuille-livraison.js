// Feuilles de livraison Magasin et Boutique (V1.4, Lot 8 §8.1-§8.8).
// Conçoit le flux par étapes piloté par la définition de protocole de l'entreprise.

import { nomEtape } from './regles.js';
import { el } from '../ui/dom.js';
import { getState } from '../state.js';
import { getConfigLivraison, getUtilisateur } from '../auth.js';
import { estEnLigne } from '../connectivite.js';
import { apiRequest } from '../api.js';
import { nomArret } from '../v11.js';
import { show } from '../ui/island.js';
import {
  barreEtapes,
  enteteColis,
  enteteFeuille,
  entetePoint,
  fermerFeuille,
  formaterHeure,
  iconeLv,
  ouvrirFeuille,
  tuilePhoto,
} from './ui.js';
import { actionApplicable,
  etatsEtapes,
  obligationsEtapeSatisfaite,
  prochaineEtapeDisponible,
} from './moteur.js';
import { chargerCatalogueLocal } from './produits.js';
import { chargerUnites, majUnite, unitesDuPoint, unitesDeLArret, unitesPourEnvoi, unitesRetireesPourEnvoi, colisConcerne } from './unites.js';
import { aideEtape } from './aides-etapes.js';
import { libelleTypePoint, libelleActivite, activiteCourante, estSensCollecte, estUniteFaite } from '../activite-config.js';
import { noterRefusAutomatiques, refusAAppliquer, refusAutomatiques, zonesDe } from './zones.js';
import { oublierSurveille } from './blocs/remise_surveillee.js';
import { envoyerSignalements, signalementsAEnvoyer } from './signalements.js';
import { bloc, blocConnu, chargerBlocs, presentationEtape, rendreEtape, styleCartes, utiliseBloc } from './blocs/index.js';
import { rendreCommentaire } from './blocs/resume.js';
import {
  chargerUrlMedia, formaterCoords, genererUuid, libelleCourtPhoto, mediasUrls, modulePhoto, moduleStockage,
} from './blocs/commun.js';

const livraisonsMemo = new Map();
const responsablesMemo = {};
let minuterieEnvoi = 0;
let envoiEnAttente = null;
let envoiEnAttenteArretId = null;

function viderEnvoiEnAttente() {
  if (minuterieEnvoi) {
    window.clearTimeout(minuterieEnvoi);
    minuterieEnvoi = 0;
  }
  const fn = envoiEnAttente;
  envoiEnAttente = null;
  envoiEnAttenteArretId = null;
  if (fn) void fn();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') viderEnvoiEnAttente();
  });
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    viderEnvoiEnAttente();
  });
}

async function moduleEnvoi() {
  try { return await import('./envoi.js'); } catch { return null; }
}

export async function lireLivraisonLocale(arretId) {
  if (!arretId) return null;
  const stock = await moduleStockage();
  if (stock?.lireLivraison) {
    const enIdb = await stock.lireLivraison(arretId).catch(() => null);
    if (enIdb) {
      livraisonsMemo.set(arretId, enIdb);
      return enIdb;
    }
  }
  return livraisonsMemo.get(arretId) ?? null;
}

async function sauverLivraisonLocale(liv, { immediateEnvoi = false } = {}) {
  if (!liv?.arret_id) return;
  livraisonsMemo.set(liv.arret_id, liv);
  const stock = await moduleStockage();
  if (stock?.sauverLivraison) {
    await stock.sauverLivraison(liv).catch(() => {});
  }
  const envoi = await moduleEnvoi();
  if (!envoi?.enregistrerOperation) return;

  const envoyer = () => envoi.enregistrerOperation({
    type: 'livraison.enregistrer',
    payload: construirePayloadServeur(liv),
  });
  if (immediateEnvoi) {
    window.clearTimeout(minuterieEnvoi);
    minuterieEnvoi = 0;
    envoiEnAttente = null;
    envoiEnAttenteArretId = null;
    await envoyer();
  } else {
    window.clearTimeout(minuterieEnvoi);
    envoiEnAttente = envoyer;
    envoiEnAttenteArretId = liv.arret_id;
    minuterieEnvoi = window.setTimeout(() => {
      minuterieEnvoi = 0;
      const fn = envoiEnAttente;
      envoiEnAttente = null;
      envoiEnAttenteArretId = null;
      if (fn) void fn();
    }, 2000);
  }
}

function construirePayloadServeur(liv) {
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
    ...(liv.unites_retirees?.length ? { unites_retirees: liv.unites_retirees } : {}),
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

/** Retourne le protocole actif applicable à cet arrêt, ou null si l'activité n'est pas configurée. */
export function protocolePourArret(stop) {
  if (!stop) return null;
  // V1.7.0.1 : une livraison commencée garde sa définition, même si la configuration a changé.
  const locale = livraisonsMemo.get(stop.id);
  if (locale?.definition) {
    return { id: locale.protocole_id, version: locale.protocole_version, definition: locale.definition };
  }
  const cfg = getConfigLivraison();
  if (!cfg?.protocoles) return null;
  const cle = stop.type === 'boutique' ? 'boutique' : 'magasin';
  const proto = cfg.protocoles?.[cle];
  if (!proto?.id || !proto?.definition) return null;
  return proto;
}

let feuilleActive = null; // { arretId, feuille } pour pouvoir fermer depuis annulerArrivee.

/** V1.7.2 : indique si des données ont déjà été saisies dans la livraison locale d'un arrêt. */
export async function aDonneesSaisiesLivraison(arretId) {
  if (!arretId) return false;
  const liv = await lireLivraisonLocale(arretId);
  if (!liv) return false;
  if (Array.isArray(liv.medias) && liv.medias.length > 0) return true;
  if (Array.isArray(liv.lignes) && liv.lignes.some((l) => l.source !== 'preparation' || Number(l.qte_finale) !== Number(l.qte_initiale))) {
    return true;
  }
  const rep = liv.reponses && typeof liv.reponses === 'object' ? liv.reponses : {};
  for (const [cleEtape, actions] of Object.entries(rep)) {
    if (cleEtape.startsWith('_')) continue;
    if (actions && typeof actions === 'object' && Object.keys(actions).length > 0) return true;
  }
  const tour = getState().liveTour;
  const stop = tour?.stops?.find((s) => s.id === arretId);
  if (stop && Array.isArray(liv.unites) && liv.unites.some((u) => ['livre', 'refuse', 'avarie', 'collecte'].includes(u?.statut))) {
    return true;
  }
  return false;
}

/**
 * V1.7.2 : nettoie intégralement le brouillon local, les photos, les envois en attente
 * et rétablit les statuts des unités scannées lors de l'annulation d'une arrivée.
 */
export async function nettoyerLivraisonLocaleAnnulee(stop) {
  if (!stop?.id) return { avaitLivraison: false, livraisonEnvoyee: false };
  // Annule un envoi différé (debounce 2 s) éventuel avant qu'il ne parte en file.
  if (minuterieEnvoi && String(envoiEnAttenteArretId ?? '') === String(stop.id)) {
    window.clearTimeout(minuterieEnvoi);
    minuterieEnvoi = 0;
    envoiEnAttente = null;
    envoiEnAttenteArretId = null;
  }
  const stock = await moduleStockage();
  const envoi = await moduleEnvoi();
  // Relit aussi IndexedDB : `envoi.js` y pose `envoye: true` dès la confirmation serveur.
  const livStock = stock?.lireLivraison ? await stock.lireLivraison(stop.id).catch(() => null) : null;
  const liv = livStock ?? livraisonsMemo.get(stop.id) ?? null;
  const avaitLivraison = Boolean(liv);

  // 1. Photos locales liées au brouillon.
  if (liv && Array.isArray(liv.medias)) {
    const modPhoto = await modulePhoto();
    for (const m of liv.medias) {
      if (m?.id) await modPhoto?.supprimerPhotoLocale?.(m.id).catch(() => {});
    }
  }

  // 2. Opérations encore en attente dans la file locale d'envoi.
  let enVol = false;
  if (envoi?.annulerEnvoisPourArret) {
    const res = await envoi.annulerEnvoisPourArret(stop.id, liv?.id ?? null).catch(() => ({ retires: 0, enVol: false }));
    enVol = Boolean(res?.enVol);
  }

  // 3. Rétablissement des unités modifiées à cet arrêt (s'inspire de retablirColisEchec).
  const cleMeta = `arrivee-unites:${stop.id}`;
  const anciens = await stock?.lireMeta?.(cleMeta).catch(() => null);
  const tour = getState().liveTour;
  const utiliseUnites = utiliseBloc(liv?.definition ?? protocolePourArret(stop), 'scan_unites');
  if (utiliseUnites || anciens) {
    await chargerUnites(tour, { forcer: utiliseUnites }).catch(() => {});
    const collecte = estSensCollecte();
    for (const unite of unitesDeLArret(tour, stop)) {
      if (anciens && anciens[unite.id]) {
        if (unite.statut !== anciens[unite.id]) {
          await majUnite(tour, unite, { statut: anciens[unite.id], motif: null });
        }
      } else if (collecte && unite.statut === 'collecte') {
        await majUnite(tour, unite, { statut: 'attendu', motif: null });
      } else if (!collecte && ['livre', 'refuse', 'avarie'].includes(unite.statut)) {
        await majUnite(tour, unite, { statut: tour?.id ? 'charge' : 'attendu', motif: null });
      }
    }
    await stock?.ecrireMeta?.(cleMeta, null).catch(() => {});
  }

  // 4. Suppression du brouillon local (mémoire + IndexedDB) et fermeture éventuelle de la feuille.
  livraisonsMemo.delete(stop.id);
  await stock?.supprimerLivraison?.(stop.id).catch(() => {});
  if (feuilleActive && String(feuilleActive.arretId) === String(stop.id)) {
    fermerFeuille(feuilleActive.feuille);
    feuilleActive = null;
  }

  const livraisonEnvoyee = Boolean(livStock?.envoye || liv?.envoye || enVol);
  return { avaitLivraison, livraisonEnvoyee };
}

/** Vérifie si un arrêt possède déjà une livraison locale en cours. */
export async function livraisonEnCoursPourArret(arretId) {
  const liv = await lireLivraisonLocale(arretId);
  return liv?.statut === 'en_cours' ? liv : null;
}

/** Cherche une livraison `en_cours` sur la tournée courante (réouverture au redémarrage). */
export async function rouvrirLivraisonSiEnCours(tour) {
  if (!tour || tour.status !== 'in_progress') return false;
  for (const stop of tour.stops ?? []) {
    if (stop.status !== 'arrived') continue;
    const liv = await lireLivraisonLocale(stop.id);
    if (liv?.statut === 'en_cours' && (liv.definition || getConfigLivraison()?.protocoles)) {
      await ouvrirFeuilleLivraison(stop);
      return true;
    }
  }
  return false;
}

/** Passe une livraison locale en échec lors de la confirmation dans `screens/failure.js`. */
export async function marquerLivraisonEchec(stop, motif, note, { livraisonId = null, photo = null } = {}) {
  if (!stop?.id) return;
  let liv = await lireLivraisonLocale(stop.id);
  if (liv?.statut === 'verrouillee') return;
  // V1.7.0.1 / V1.7.0.5 : livraison -> retour ; collecte -> attendu devient manquant (motif de l'échec).
  const tour = getState().liveTour;
  await chargerUnites(tour, { forcer: utiliseBloc(liv?.definition ?? protocolePourArret(stop), 'scan_unites') });
  const anciens = {};
  const collecte = estSensCollecte();
  for (const unite of unitesDeLArret(tour, stop).filter((u) => colisConcerne(u, stop.id))) {
    if (collecte) {
      if (unite.statut !== 'attendu') continue;
      anciens[unite.id] = unite.statut;
      await majUnite(tour, unite, { statut: 'manquant', motif: motif || null, arret_id: stop.id });
    } else {
      if (unite.statut !== 'attendu' && unite.statut !== 'charge') continue;
      anciens[unite.id] = unite.statut;
      await majUnite(tour, unite, { statut: 'retour' });
    }
  }
  // Mémorisés pour que l'annulation rétablisse exactement ceux-là.
  const stock = await moduleStockage();
  await stock?.ecrireMeta?.(`echec-colis:${stop.id}`, anciens).catch(() => {});
  if (!liv && photo) {
    const proto = protocolePourArret(stop);
    if (proto) liv = nouvelleLivraison(stop, tour, proto, livraisonId ?? genererUuid());
  }
  if (!liv) return;
  if (photo) {
    const etape = liv.definition?.etapes?.[0]?.code ?? 'A';
    liv.medias = [...(liv.medias ?? []), {
      id: photo.id, etape, action: 'photo_echec', type: 'photo', temperature: null, pris_le: photo.pris_le, lat: photo.lat, lng: photo.lng,
    }];
    await stock?.ecrireMeta?.(`echec-photo:${stop.id}`, photo.id).catch(() => {});
  }
  liv.unites = unitesPourEnvoi(tour, { lieuId: stop.placeId, arretId: stop.id });
  liv.unites_retirees = unitesRetireesPourEnvoi(tour);
  liv.statut = 'echec';
  liv.reponses = liv.reponses || {};
  liv.reponses._echec = { motif: motif || null, note: note || null };
  await sauverLivraisonLocale(liv, { immediateEnvoi: true });
}

/** Annulation d'un échec : rétablit les colis que l'échec avait passés « à ramener ». */
export async function retablirColisEchec(stop) {
  const stock = await moduleStockage();
  const cle = `echec-colis:${stop?.id}`;
  // La photo de l'échec annulé disparaît avec lui.
  const photoId = await stock?.lireMeta?.(`echec-photo:${stop?.id}`).catch(() => null);
  if (photoId) {
    const livPhoto = await lireLivraisonLocale(stop.id);
    if (livPhoto) livPhoto.medias = (livPhoto.medias ?? []).filter((m) => m.id !== photoId);
    const modPhoto = await modulePhoto();
    await modPhoto?.supprimerPhotoLocale?.(photoId);
    await stock.ecrireMeta(`echec-photo:${stop.id}`, null).catch(() => {});
  }
  const anciens = await stock?.lireMeta?.(cle).catch(() => null);
  if (!anciens) return;
  const tour = getState().liveTour;
  const liv = await lireLivraisonLocale(stop.id);
  await chargerUnites(tour, { forcer: utiliseBloc(liv?.definition ?? protocolePourArret(stop), 'scan_unites') });
  for (const unite of unitesDeLArret(tour, stop)) {
    if (anciens[unite.id] && (unite.statut === 'retour' || (estSensCollecte() && unite.statut === 'manquant'))) {
      await majUnite(tour, unite, { statut: anciens[unite.id], motif: null });
    }
  }
  await stock.ecrireMeta(cle, null).catch(() => {});
  if (liv?.statut !== 'echec') return;
  // L'envoi encore en attente ne doit pas renvoyer « à ramener ».
  liv.unites = unitesPourEnvoi(tour, { lieuId: stop.placeId, arretId: stop.id });
  liv.unites_retirees = unitesRetireesPourEnvoi(tour);
  liv.statut = 'en_cours';
  delete liv.reponses?._echec;
  await sauverLivraisonLocale(liv, { immediateEnvoi: true });
}

function lignesInitialesDepuisPreparation(stop) {
  const prepLignes = Array.isArray(stop?.preparation?.lignes) ? stop.preparation.lignes : [];
  return prepLignes.map((l) => ({
    id: genererUuid(),
    type: 'bl',
    produit_id: l.produit_id ?? null,
    code_barres: l.code_barres ?? null,
    libelle: String(l.libelle ?? ''),
    qte_initiale: Number(l.quantite) || 0,
    qte_finale: Number(l.quantite) || 0,
    motif: null,
    note: null,
    source: 'preparation',
  }));
}

/** Livraison vierge d'un arrêt (ouverture de la feuille, ou échec avec photo). */
function nouvelleLivraison(arret, tour, proto, id) {
  const premierCode = proto.definition.etapes?.[0]?.code ?? 'A';
  return {
    id,
    arret_id: arret.id,
    tournee_id: tour?.id ?? null,
    lieu_id: arret.placeId ?? null,
    point_snapshot: {
      nom: nomArret(arret).nom,
      adresse: nomArret(arret).adresse,
      numero: arret.numero ?? null,
      type: arret.type === 'boutique' ? 'boutique' : 'magasin',
      prepare_par: arret.preparation?.prepare_par ?? null,
    },
    protocole_id: proto.id,
    protocole_version: proto.version,
    definition: proto.definition,
    statut: 'en_cours',
    etape_courante: premierCode,
    etape_affichee: premierCode,
    etapes_validees: [],
    ouverte_le: arret.arrivedAt ?? new Date().toISOString(),
    cloturee_le: null,
    reponses: {},
    lignes: lignesInitialesDepuisPreparation(arret),
    responsable_nom: null,
    medias: [],
  };
}

async function lireNomResponsableMemo(lieuId) {
  if (!lieuId) return '';
  const stock = await moduleStockage();
  if (stock?.lireMeta) {
    const map = await stock.lireMeta('responsables').catch(() => null);
    if (map && typeof map === 'object' && typeof map[lieuId] === 'string') {
      return map[lieuId];
    }
  }
  return responsablesMemo[lieuId] ?? '';
}

async function sauverNomResponsableMemo(lieuId, nom) {
  if (!lieuId || !nom) return;
  responsablesMemo[lieuId] = nom;
  const stock = await moduleStockage();
  if (stock?.lireMeta && stock?.ecrireMeta) {
    const actuel = await stock.lireMeta('responsables').catch(() => null);
    const maj = { ...(actuel && typeof actuel === 'object' ? actuel : {}), [lieuId]: nom };
    await stock.ecrireMeta('responsables', maj).catch(() => {});
  }
}

/** Ouvre (ou rouvre) la feuille de livraison pour un arrêt ayant un protocole actif. */
export async function ouvrirFeuilleLivraison(stop) {
  if (!stop) return false;
  await lireLivraisonLocale(stop.id);
  const proto = protocolePourArret(stop);
  if (!proto) return false;

  const state = getState();
  const tour = state.liveTour;
  const arret = tour?.stops?.find((s) => s.id === stop.id) ?? stop;
  const cfg = getConfigLivraison() ?? {};
  const motifsEntreprise = Array.isArray(cfg.motifs_bl) && cfg.motifs_bl.length > 0
    ? cfg.motifs_bl
    : activiteCourante().motifs_bl;

  let liv = await lireLivraisonLocale(arret.id);
  if (!liv) {
    liv = nouvelleLivraison(arret, tour, proto, genererUuid());
    await sauverLivraisonLocale(liv, { immediateEnvoi: false });
  }

  void chargerCatalogueLocal();

  const def = proto.definition;
  const avecUnites = utiliseBloc(def, 'scan_unites');
  const cartes = styleCartes(def);
  await chargerBlocs(def, { tour });
  if (avecUnites) {
    // Mémorise l'état initial des unités avant toute saisie pour un retour exact si l'arrivée est annulée.
    const stockMeta = await moduleStockage();
    const cleInit = `arrivee-unites:${arret.id}`;
    const dejaMemo = await stockMeta?.lireMeta?.(cleInit).catch(() => null);
    if (!dejaMemo) {
      const snapshot = {};
      for (const u of unitesDeLArret(tour, arret)) {
        if (u?.id) snapshot[u.id] = u.statut;
      }
      await stockMeta?.ecrireMeta?.(cleInit, snapshot).catch(() => {});
    }
  }
  const colisDuPoint = () => (avecUnites ? unitesDeLArret(tour, arret).filter((u) => colisConcerne(u, arret.id)) : []);
  const colisAutreCamion = () => (avecUnites ? unitesDuPoint(tour, arret.placeId).filter((u) => u.autre_camion) : []);
  const etapeSatisfaite = (code) => obligationsEtapeSatisfaite(def, code, liv.reponses, liv.lignes, [], colisDuPoint());
  let etapeAffichee = liv.etape_affichee || liv.etape_courante || def.etapes?.[0]?.code || 'A';
  let sousVueCloture = 'resume'; // 'resume' | 'signature'
  // État partagé avec les blocs (ligne du BL en cours de saisie, signature, commentaire).
  const etat = { ligneBlEditee: null, vueSignature: null, flushCommentaire: null, minuterieCommentaire: 0 };
  let feuille = null;
  let enValidationFinale = false;

  let aPrepare = Boolean(arret.preparation && Array.isArray(arret.preparation.lignes) && arret.preparation.lignes.length > 0);
  let nomPreparateur = arret.preparation?.prepare_par || liv.point_snapshot?.prepare_par || null;
  const indexArret = Math.max(1, (tour?.stops?.findIndex((s) => s.id === arret.id) ?? 0) + 1);
  const totalArrets = Math.max(1, tour?.stops?.length ?? 1);
  const nomDuPoint = nomArret(arret).nom;
  const adresseDuPoint = nomArret(arret).adresse;
  const libTypePoint = libelleTypePoint(arret.type);
  // Un choix en lien qui change de cas (« Pas de quai ici ») remplace le type affiché en en-tête.
  const libCas = () => {
    for (const e of def.etapes ?? []) {
      for (const a of e.actions ?? []) {
        if (a.emplacement !== 'lien') continue;
        const valeur = liv.reponses?.[e.code]?.[a.code]?.valeur;
        const option = valeur && valeur !== a.defaut ? (a.options ?? []).find((o) => o.code === valeur) : null;
        if (option) return option.libelle;
      }
    }
    return libTypePoint;
  };
  // V1.5 : cagettes du point = comptage au chargement, sinon cagettes préparées, sinon saisie sur la fiche du point.
  const cagettesDuPoint = await (async () => {
    try {
      const st = await moduleStockage();
      const ch = tour?.id ? await st?.lireChargement(tour.id) : null;
      const brut = [ch?.cagettes?.[arret.id], arret.preparation?.cagettes, arret.cagettes].find((v) => v !== null && v !== undefined && v !== '');
      return brut === undefined ? null : Number(brut);
    } catch {
      return null;
    }
  })();

  const nomRespInitial = liv.responsable_nom || (await lireNomResponsableMemo(arret.placeId));
  if (!liv.responsable_nom && nomRespInitial) {
    liv.responsable_nom = nomRespInitial;
  }

  const racine = el('div', { className: 'lv-sheet-inner' });
  racine.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';

  function reponseEtape(code) {
    liv.reponses = liv.reponses || {};
    liv.reponses[code] = liv.reponses[code] || {};
    return liv.reponses[code];
  }

  function trouverMedia(mediaId) {
    return (liv.medias ?? []).find((m) => m.id === mediaId) ?? null;
  }

  function mediaEnAttente(media) {
    return Boolean(media && media.recu !== true && !media.url);
  }

  function invaliderSiModifiee(codeEtape) {
    // Une étape qui dépend de celle-ci (refus pour température) se revalide aussi, sans rien effacer.
    const dependantes = (def.etapes || []).filter((e) => (e.actions || []).some((a) => a.refus?.etape === codeEtape)).map((e) => e.code);
    for (const code of [codeEtape, ...dependantes]) {
      const idx = liv.etapes_validees.indexOf(code);
      if (idx >= 0 && !etapeSatisfaite(code)) liv.etapes_validees.splice(idx, 1);
    }
  }

  /** Photo facultative d'une ligne du bon de livraison : renvoie son identifiant. */
  async function photoDeLigne(codeEtape) {
    const modPhoto = await modulePhoto();
    const capture = await modPhoto?.capturerPhoto?.({ parentType: 'livraison', parentId: liv.id, etape: codeEtape, action: 'photo_ligne' });
    if (!capture) return null;
    const url = URL.createObjectURL(capture.blob);
    mediasUrls.set(capture.id, url);
    liv.medias = [...(liv.medias ?? []), {
      id: capture.id, etape: codeEtape, action: 'photo_ligne', type: 'photo', temperature: null,
      pris_le: capture.pris_le, lat: capture.lat, lng: capture.lng, blobUrl: url,
    }];
    return capture.id;
  }

  async function retirerPhoto(mediaId) {
    if (!mediaId) return;
    liv.medias = (liv.medias ?? []).filter((m) => m.id !== mediaId);
    mediasUrls.delete(mediaId);
    const modPhoto = await modulePhoto();
    await modPhoto?.supprimerPhotoLocale?.(mediaId);
  }

  async function capturerEtAssocierPhoto(codeEtape, action) {
    const modPhoto = await modulePhoto();
    if (!modPhoto?.capturerPhoto) {
      show({ icon: 'warning', title: 'Appareil photo indisponible sur ce module.', duration: 3000 });
      return;
    }
    const rep = reponseEtape(codeEtape);
    const precedentId = rep[action.code]?.media_id ?? null;
    const capture = await modPhoto.capturerPhoto({
      remplacerMediaId: precedentId,
      parentType: 'livraison',
      parentId: liv.id,
      etape: codeEtape,
      action: action.code,
    });
    if (!capture) return;

    const url = URL.createObjectURL(capture.blob);
    mediasUrls.set(capture.id, url);

    const tempExistante = rep[action.code]?.temperature ?? null;
    liv.medias = (liv.medias ?? []).filter((m) => m.id !== precedentId);
    liv.medias.push({
      id: capture.id,
      etape: codeEtape,
      action: action.code,
      type: 'photo',
      temperature: tempExistante,
      pris_le: capture.pris_le,
      lat: capture.lat,
      lng: capture.lng,
      blobUrl: url,
    });
    rep[action.code] = {
      ...(rep[action.code] || {}),
      media_id: capture.id,
      ...(tempExistante !== null ? { temperature: tempExistante } : {}),
    };
    invaliderSiModifiee(codeEtape);
    await sauverLivraisonLocale(liv);
    dessiner();
  }

  /** Supprime la photo d'une action : l'étape repasse « non validée » si la photo était obligatoire. */
  async function supprimerPhotoEtape(codeEtape, action) {
    const rep = reponseEtape(codeEtape);
    const mediaId = rep[action.code]?.media_id ?? null;
    if (!mediaId) return;
    delete rep[action.code];
    liv.medias = (liv.medias ?? []).filter((m) => m.id !== mediaId);
    const url = mediasUrls.get(mediaId);
    if (url && String(url).startsWith('blob:')) URL.revokeObjectURL(url);
    mediasUrls.delete(mediaId);
    const modPhoto = await modulePhoto();
    await modPhoto?.supprimerPhotoLocale?.(mediaId);
    invaliderSiModifiee(codeEtape);
    await sauverLivraisonLocale(liv);
    dessiner();
  }

  function ouvrirVisionneuseOuCapture(codeEtape, action) {
    const rep = reponseEtape(codeEtape);
    const mediaId = rep[action.code]?.media_id ?? null;
    const media = trouverMedia(mediaId);
    if (!media) {
      void capturerEtAssocierPhoto(codeEtape, action);
      return;
    }
    void modulePhoto().then((mod) => {
      if (!mod?.ouvrirVisionneuse) {
        void capturerEtAssocierPhoto(codeEtape, action);
        return;
      }
      const url = mediasUrls.get(mediaId) || media.blobUrl;
      const infos = [
        action.libelle || libelleCourtPhoto(action),
        formaterHeure(media.pris_le),
        formaterCoords(media.lat, media.lng),
      ].filter(Boolean).join(' · ');
      mod.ouvrirVisionneuse({
        url,
        legende: infos,
        peutReprendre: liv.statut !== 'verrouillee',
        surReprendre: () => void capturerEtAssocierPhoto(codeEtape, action),
      });
    });
  }

  async function capturerPhotoLibre(codeEtape) {
    if (liv.statut === 'verrouillee') return;
    const rep = reponseEtape(codeEtape);
    const ids = Array.isArray(rep._photos_libres?.media_ids) ? rep._photos_libres.media_ids : [];
    if (ids.length >= 4) return;

    const modPhoto = await modulePhoto();
    if (!modPhoto?.capturerPhoto) {
      show({ icon: 'warning', title: 'Appareil photo indisponible sur ce module.', duration: 3000 });
      return;
    }
    const capture = await modPhoto.capturerPhoto({
      parentType: 'livraison',
      parentId: liv.id,
      etape: codeEtape,
      action: 'photo_libre',
    });
    if (!capture) return;

    const url = URL.createObjectURL(capture.blob);
    mediasUrls.set(capture.id, url);
    liv.medias = liv.medias ?? [];
    liv.medias.push({
      id: capture.id,
      etape: codeEtape,
      action: 'photo_libre',
      type: 'photo',
      temperature: null,
      pris_le: capture.pris_le,
      lat: capture.lat,
      lng: capture.lng,
      blobUrl: url,
    });
    rep._photos_libres = { media_ids: [...ids, capture.id] };
    await sauverLivraisonLocale(liv);
    dessiner();
  }

  async function supprimerPhotoLibre(codeEtape, mediaId) {
    if (liv.statut === 'verrouillee' || !mediaId) return;
    const rep = reponseEtape(codeEtape);
    const ids = Array.isArray(rep._photos_libres?.media_ids) ? rep._photos_libres.media_ids : [];
    const restants = ids.filter((id) => id !== mediaId);
    if (restants.length > 0) rep._photos_libres = { media_ids: restants };
    else delete rep._photos_libres;

    liv.medias = (liv.medias ?? []).filter((m) => m.id !== mediaId);
    const url = mediasUrls.get(mediaId);
    if (url && String(url).startsWith('blob:')) URL.revokeObjectURL(url);
    mediasUrls.delete(mediaId);
    const modPhoto = await modulePhoto();
    await modPhoto?.supprimerPhotoLocale?.(mediaId);
    await sauverLivraisonLocale(liv);
    dessiner();
  }

  function ouvrirVisionneusePhotoLibre(codeEtape, mediaId) {
    const media = trouverMedia(mediaId);
    if (!media) return;
    void modulePhoto().then((mod) => {
      if (!mod?.ouvrirVisionneuse) return;
      const url = mediasUrls.get(mediaId) || media.blobUrl;
      const infos = [
        'Photo en plus',
        formaterHeure(media.pris_le),
        formaterCoords(media.lat, media.lng),
      ].filter(Boolean).join(' · ');
      mod.ouvrirVisionneuse({
        url,
        legende: infos,
        peutReprendre: false,
      });
    });
  }

  function sectionPhotosLibres(codeEtape) {
    const frag = document.createDocumentFragment();
    const rep = reponseEtape(codeEtape);
    const ids = Array.isArray(rep._photos_libres?.media_ids) ? rep._photos_libres.media_ids : [];
    const verrouillee = liv.statut === 'verrouillee';

    frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: 'PHOTOS EN PLUS · FACULTATIF' }),
      el('span', { text: `${ids.length} / 4` }),
    ]));

    const grille = el('div', { className: 'lv-shots-mini' });
    for (const mediaId of ids) {
      const media = trouverMedia(mediaId);
      const url = media ? (mediasUrls.get(mediaId) || media.blobUrl || null) : null;
      if (media && !url) {
        void chargerUrlMedia(mediaId).then((loaded) => { if (loaded) dessiner(); });
      }
      const tuile = tuilePhoto({
        libelle: 'Photo en plus',
        media,
        src: url,
        enAttente: mediaEnAttente(media),
        vide: false,
        compact: true,
        surClic: () => ouvrirVisionneusePhotoLibre(codeEtape, mediaId),
        surSupprimer: !verrouillee ? () => void supprimerPhotoLibre(codeEtape, mediaId) : null,
      });
      grille.append(tuile);
    }
    if (!verrouillee && ids.length < 4) {
      const tuileAjout = tuilePhoto({
        libelle: 'Ajouter une photo',
        vide: true,
        compact: true,
        tailleIcone: 20,
        surClic: () => void capturerPhotoLibre(codeEtape),
      });
      grille.append(tuileAjout);
    }
    frag.append(grille);
    return frag;
  }

  /* ---------------- V1.7.0.1 : étapes rendues bloc par bloc (colis) ---------------- */

  /** Envoi des colis après une saisie (statut ou scellé) sur cette feuille. */
  async function sauverColis() {
    liv.unites = unitesPourEnvoi(tour, { lieuId: arret.placeId, arretId: arret.id });
    liv.unites_retirees = unitesRetireesPourEnvoi(tour);
    for (const e of def.etapes || []) invaliderSiModifiee(e.code);
    await sauverLivraisonLocale(liv, { immediateEnvoi: true });
  }

  /** Bacs refusés (ou de nouveau remettables) d'après les décisions saisies. */
  async function appliquerRefus() {
    if (!zonesDe(def).length) return;
    const maj = refusAAppliquer(def, liv.reponses, colisDuPoint());
    if (!maj.length) return;
    const auto = new Set(refusAutomatiques(liv.reponses));
    for (const { unite, champs } of maj) {
      if (champs.statut === 'refuse') {
        auto.add(unite.code);
        // Bac refusé après sa signature : la remise et la signature sont retirées.
        if (unite.surveille) await oublierSurveille(contexte, unite);
      } else auto.delete(unite.code);
      await majUnite(tour, unite, { ...champs, arret_id: arret.id });
    }
    noterRefusAutomatiques(liv, auto);
    for (const e of def.etapes || []) invaliderSiModifiee(e.code);
    liv.unites = unitesPourEnvoi(tour, { lieuId: arret.placeId, arretId: arret.id });
    liv.unites_retirees = unitesRetireesPourEnvoi(tour);
  }

  const signalementsDe = (etapeDef) => (zonesDe(def).length ? signalementsAEnvoyer({
    definition: def, etape: etapeDef, reponses: liv.reponses?.[etapeDef.code], unites: colisDuPoint(),
    base: { moment: 'livraison', tournee_id: tour?.id, arret_id: arret.id, livraison_id: liv.id, chargement_id: null },
  }) : []);

  async function declarerEchec() {
    etat.vueSignature?.detruire?.();
    if (feuille) {
    fermerFeuille(feuille);
    if (feuilleActive?.feuille === feuille) feuilleActive = null;
  }
    const { markFailed } = await import('../live-actions.js');
    void markFailed(arret.id);
  }

  /** Ce qu'un bloc peut lire et faire ; il n'importe jamais la feuille. */
  const contexte = {
    arret, tour, liv, def, cfg, etat, cartes, motifsEntreprise, nomDuPoint, nomRespInitial,
    etape: null,
    get presentation() { return presentationEtape(this.etape); },
    get aPrepare() { return aPrepare; },
    get nomPreparateur() { return nomPreparateur; },
    reponseEtape, trouverMedia, mediaEnAttente, invaliderSiModifiee, sauverLivraisonLocale,
    capturerEtAssocierPhoto, supprimerPhotoEtape, ouvrirVisionneuseOuCapture, sectionPhotosLibres,
    colisDuPoint, colisAutreCamion, photoDeLigne, retirerPhoto, sauverColis, appliquerRefus,
    lignesResume: (types) => (def.etapes || []).flatMap((etapeAction) => (etapeAction.actions || [])
      .filter((a) => types.includes(a.bloc))
      .flatMap((a) => bloc(a.bloc).lignesResume?.(a, { ...contexte, etapeAction }) ?? [])),
    majBoutonsPied: () => majBoutonsPied(),
    redessiner: () => dessiner(),
    prendrePhoto: (action) => capturerEtAssocierPhoto(contexte.etape.code, action),
    modifier: async () => {
      invaliderSiModifiee(contexte.etape.code);
      await sauverLivraisonLocale(liv);
      dessiner();
    },
    aller: (code) => {
      etat.flushCommentaire?.();
      etapeAffichee = code;
      liv.etape_affichee = code;
      liv.etape_courante = code;
      sousVueCloture = 'resume';
      void sauverLivraisonLocale(liv);
      dessiner();
    },
    resumerBloc: (type) => bloc(type).resumer?.(null, contexte) ?? null,
  };

  /** Premier résultat non vide d'une méthode facultative des blocs d'une étape. */
  function demanderAuxBlocs(etapeDef, methode) {
    for (const action of etapeDef.actions || []) {
      const reponse = bloc(action.bloc)[methode]?.(action, contexte);
      if (reponse) return reponse;
    }
    return null;
  }

  let btnPrincipalPied = null;
  let btnSecondaireCloture = null;

  function majBoutonsPied() {
    if (!btnPrincipalPied) return;
    const etapeDef = (def.etapes || []).find((e) => e.code === etapeAffichee);
    if (!etapeDef) return;
    if (etapeDef.regle === 'cloture') {
      if (sousVueCloture === 'signature') {
        const pret = Boolean(etat.vueSignature?.obtenirNom()) && Boolean(etat.vueSignature?.aSignature()) && !enValidationFinale;
        btnPrincipalPied.className = `lv-pill ${pret ? 'k' : 'off'}`;
        btnPrincipalPied.disabled = !pret;
      } else if (autresDeCloture(etapeDef).length) {
        const pret = autresDeCloture(etapeDef).every((a) => (!a.obligatoire && a.format !== 'email' && a.bloc !== 'liste_bl_modifiable')
          || bloc(a.bloc).satisfait(a, liv.reponses?.[etapeDef.code]?.[a.code] ?? {}, { lignes: liv.lignes, reponses: liv.reponses, unites: colisDuPoint() }));
        btnPrincipalPied.className = `lv-pill ${pret ? 'k' : 'off'}${cartes ? ' co-pill' : ''}`;
        btnPrincipalPied.disabled = !pret;
        if (btnSecondaireCloture) {
          btnSecondaireCloture.disabled = !pret;
        }
        if (def.fiche === 'etapes') {
          const restant = !pret && demanderAuxBlocs(etapeDef, 'libelleRestant');
          if (restant) {
            btnPrincipalPied.textContent = restant;
          } else {
            const actSig = (etapeDef.actions || []).find((a) => a.bloc === 'signature');
            const avecSig = Boolean(actSig) && actionApplicable(actSig, liv.reponses);
            btnPrincipalPied.replaceChildren(...(avecSig
              ? [document.createTextNode('Passer à la signature'), iconeLv('chevron-droit', { taille: 14, couleur: '#fff' })]
              : [document.createTextNode(libelleActivite('terminer', 'Terminer la livraison'))]));
          }
        }
      }
      return;
    }
    if (signalementsDe(etapeDef).length) {
      btnPrincipalPied.className = 'lv-pill k co-pill';
      btnPrincipalPied.disabled = false;
      btnPrincipalPied.textContent = 'Envoyer le signalement';
      return;
    }
    const echec = demanderAuxBlocs(etapeDef, 'echecPropose');
    if (echec) {
      btnPrincipalPied.className = 'lv-pill k';
      btnPrincipalPied.disabled = false;
      btnPrincipalPied.textContent = echec;
      return;
    }
    const validee = liv.etapes_validees.includes(etapeDef.code);
    const satisfaite = etapeSatisfaite(etapeDef.code);
    if (validee && satisfaite) {
      btnPrincipalPied.className = 'lv-pill off';
      btnPrincipalPied.disabled = true;
      btnPrincipalPied.textContent = 'Étape validée';
    } else {
      btnPrincipalPied.className = `lv-pill ${satisfaite ? 'k' : 'off'}`;
      btnPrincipalPied.disabled = !satisfaite;
      // Définitions à zones : le bouton dit ce qui manque.
      btnPrincipalPied.textContent = (!satisfaite && zonesDe(def).length && demanderAuxBlocs(etapeDef, 'libelleManque'))
        || libelleValidation(etapeDef, satisfaite);
    }
  }

  /** Actions de clôture affichées par leur bloc (le nom et la signature ont leur propre vue). */
  function autresDeCloture(etapeDef) {
    if (def.fiche === 'etapes') {
      return (etapeDef.actions || []).filter((a) => blocConnu(a.bloc)
        && !['resume', 'signature'].includes(a.bloc)
        && actionApplicable(a, liv.reponses));
    }
    const aRoleNom = (etapeDef.actions || []).some((a) => a.bloc === 'texte' && a.role === 'nom');
    return (etapeDef.actions || []).filter((a) => blocConnu(a.bloc)
      && !['resume', 'signature'].includes(a.bloc)
      && (a.bloc !== 'texte' || a.emplacement === 'resume' || (aRoleNom && a.role !== 'nom'))
      && actionApplicable(a, liv.reponses));
  }

  function libelleValidation(etapeDef, satisfaite) {
    // « 1 palette à traiter » passe avant le libellé de l'étape, si la définition le demande.
    const restant = !satisfaite && etapeDef.annonce_restant && demanderAuxBlocs(etapeDef, 'libelleRestant');
    if (restant) return restant;
    if (etapeDef.libelle_validation) return etapeDef.libelle_validation;
    if (!cartes) return 'Valider l’étape';
    // Définition enregistrée avant 1.7.0.1 : le libellé n'était pas porté par l'étape.
    if ((etapeDef.actions || []).some((a) => a.bloc === 'choix' && !a.emplacement)) return 'Valider la remise';
    return (!satisfaite && demanderAuxBlocs(etapeDef, 'libelleRestant')) || 'Valider l’étape';
  }

  async function validerEtTerminer(etapeDef) {
    if (enValidationFinale || !etat.vueSignature) return;
    const nom = etat.vueSignature.obtenirNom();
    if (!nom || !etat.vueSignature.aSignature()) return;
    enValidationFinale = true;
    majBoutonsPied();

    try {
      const pngBlob = await etat.vueSignature.exporterPng();
      if (!pngBlob) {
        enValidationFinale = false;
        majBoutonsPied();
        return;
      }

      const maintenantIso = new Date().toISOString();
      const actTexte = (etapeDef.actions || []).find((a) => a.bloc === 'texte' && a.role === 'nom')
        ?? (etapeDef.actions || []).find((a) => a.bloc === 'texte' && a.emplacement !== 'resume');
      const actSig = (etapeDef.actions || []).find((a) => a.bloc === 'signature');
      const sigId = genererUuid();

      const stock = await moduleStockage();
      const envoi = await moduleEnvoi();
      if (stock?.sauverPhotoBlob) {
        try {
          await stock.sauverPhotoBlob({
            id: sigId,
            blob: pngBlob,
            mime: 'image/png',
            type: 'signature',
            livraison_id: liv.id,
            chargement_id: null,
            utilisateur_id: getUtilisateur()?.id ?? null,
            etape: etapeDef.code,
            action: actSig?.code || 'signature',
            pris_le: maintenantIso,
            envoye: false,
          });
        } catch {
          await stock.supprimerPhotoBlob?.(sigId).catch(() => {});
          show({ icon: 'warning', title: 'Photo non enregistrée sur le téléphone, reprenez-la', duration: 4000 });
          await envoi?.journaliserErreurStockage?.('écriture photo refusée');
          enValidationFinale = false;
          majBoutonsPied();
          return;
        }
      }

      const repCloture = reponseEtape(etapeDef.code);
      if (actTexte) repCloture[actTexte.code] = { texte: nom };
      if (actSig) repCloture[actSig.code] = { media_id: sigId };

      liv.medias = (liv.medias ?? []).filter((m) => m.action !== (actSig?.code || 'signature'));
      liv.medias.push({
        id: sigId,
        etape: etapeDef.code,
        action: actSig?.code || 'signature',
        type: 'signature',
        temperature: null,
        pris_le: maintenantIso,
        lat: null,
        lng: null,
      });
      liv.responsable_nom = nom;
      await sauverNomResponsableMemo(arret.placeId, nom);
      await cloturer(etapeDef, maintenantIso);
    } catch {
      abandonnerValidation();
    }
  }

  /** Mode de remise sans signature : ni nom ni signature dans la preuve. */
  async function terminerSansSignature(etapeDef) {
    if (enValidationFinale) return;
    enValidationFinale = true;
    const rep = reponseEtape(etapeDef.code);
    for (const action of etapeDef.actions || []) {
      if (def.fiche === 'etapes') {
        // Pour un déroulé par étapes, seuls le nom et la signature non demandés sont effacés.
        if (action.bloc === 'signature' || action.role === 'nom') delete rep[action.code];
      } else if (action.bloc === 'signature' || (action.bloc === 'texte' && action.emplacement !== 'resume')) {
        delete rep[action.code];
      }
    }
    liv.medias = (liv.medias ?? []).filter((m) => m.type !== 'signature');
    liv.responsable_nom = null;
    try {
      await cloturer(etapeDef, new Date().toISOString());
    } catch {
      abandonnerValidation();
    }
  }

  /** Une étape a échoué avant le verrouillage : on rend la main au chauffeur. */
  function abandonnerValidation() {
    if (liv.statut === 'verrouillee') return;
    enValidationFinale = false;
    majBoutonsPied();
    show({ icon: 'warning', title: 'La livraison n’a pas été terminée. Réessayez.', duration: 4000 });
  }

  /** Verrouille la livraison, ferme la feuille et marque l'arrêt fait. */
  async function cloturer(etapeDef, maintenantIso) {
    for (const etape of def.etapes || []) demanderAuxBlocs(etape, 'avantCloture');
    const dejaValidee = liv.etapes_validees.includes(etapeDef.code);
    if (!dejaValidee) {
      liv.etapes_validees.push(etapeDef.code);
    }
    liv.etape_courante = etapeDef.code;
    liv.etape_affichee = etapeDef.code;
    liv.cloturee_le = maintenantIso;
    liv.statut = 'verrouillee';

    try {
      await sauverLivraisonLocale(liv, { immediateEnvoi: true });
      const envoi = await moduleEnvoi();
      if (envoi?.enregistrerOperation) {
        await envoi.enregistrerOperation({
          type: 'livraison.verrouiller',
          payload: { id: liv.id, arret_id: liv.arret_id, verrouille_le: maintenantIso },
        });
      }
    } catch (erreur) {
      liv.statut = 'en_cours';
      liv.cloturee_le = null;
      if (!dejaValidee) liv.etapes_validees = liv.etapes_validees.filter((c) => c !== etapeDef.code);
      await sauverLivraisonLocale(liv).catch(() => {});
      throw erreur;
    }

    etat.vueSignature?.detruire?.();
    etat.vueSignature = null;
    if (feuille) {
    fermerFeuille(feuille);
    if (feuilleActive?.feuille === feuille) feuilleActive = null;
  }

    const { markDone } = await import('../live-actions.js');
    await markDone(arret.id, { now: Date.parse(maintenantIso), verrouillee: true });
    if (utiliseBloc(def, 'bordereau')) {
      const { ouvrirBordereauCollecte } = await import('./collecte-bordereau.js');
      const livMaj = await lireLivraisonLocale(arret.id);
      void ouvrirBordereauCollecte({ liv: livMaj ?? liv, arret, tour, unites: colisDuPoint() });
    } else {
      show({ tone: 'success', icon: 'check', title: `Livraison terminée · ${nomDuPoint}`, duration: 3500 });
    }
  }

  function dessiner() {
    etat.vueSignature?.detruire?.();
    etat.vueSignature = null;
    const defilement = etat.etapeDessinee === etapeAffichee ? racine.querySelector('.lv-body')?.scrollTop ?? 0 : 0;
    etat.etapeDessinee = etapeAffichee;
    racine.replaceChildren();

    const etapeDef = (def.etapes || []).find((e) => e.code === etapeAffichee) ?? def.etapes?.[0];
    const tagArrivee = el('span', { className: 'lv-tag t-n', text: `Arrivé ${formaterHeure(liv.ouverte_le)}` });
    const entete = enteteFeuille(`${estSensCollecte() ? 'Collecte' : 'Livraison'} · arrêt ${indexArret} sur ${totalArrets}`, { tag: tagArrivee, fermer: false });

    const etats = etatsEtapes(def, liv.etapes_validees);
    const defAffichee = { ...def, etapes: (def.etapes || []).map((e) => ({ ...e, nom: nomEtape(e, liv.reponses) })) };
    const barre = barreEtapes(defAffichee, etats, etapeAffichee, (code) => {
      if (etapeAffichee === code && etapeDef?.regle === 'cloture' && sousVueCloture === 'signature') {
        sousVueCloture = 'resume';
        dessiner();
        return;
      }
      etapeAffichee = code;
      liv.etape_affichee = code;
      liv.etape_courante = code;
      sousVueCloture = 'resume';
      void sauverLivraisonLocale(liv);
      dessiner();
    });

    const numeroPoint = arret.numero ?? liv.point_snapshot?.numero ?? null;
    if (cartes) barre.classList.add('co-steps');
    const enRemise = etapeDef?.actions?.some((a) => a.bloc === 'choix' && !a.emplacement);
    const enLignes = (def.etapes || []).some((e) => (e.actions || []).some((a) => a.saisie === 'feuille'));
    const nbProduits = (liv.lignes || []).filter((l) => l.type === 'bl').length;
    const aScanUnites = (def.etapes || []).some((e) => (e.actions || []).some((a) => a.bloc === 'scan_unites'));
    const aBlModifiable = (def.etapes || []).some((e) => (e.actions || []).some((a) => a.bloc === 'liste_bl_modifiable'));
    const nbUnites = colisDuPoint().filter((u) => !enRemise || estUniteFaite(u)).length;
    let pastilleEntete = enLignes ? `${nbProduits} produit${nbProduits > 1 ? 's' : ''}` : null;
    if (def.fiche === 'etapes') {
      if (aScanUnites) {
        const u = def.mots?.unite;
        const motU = u ? (nbUnites > 1 ? (u.pluriel || u.singulier || 'colis') : (u.singulier || 'colis')) : null;
        pastilleEntete = motU ? `${nbUnites} ${motU}` : null;
      } else if (aBlModifiable) {
        pastilleEntete = `${nbProduits} produit${nbProduits > 1 ? 's' : ''}`;
      } else {
        pastilleEntete = false;
      }
    }
    const corps = el('div', { className: 'lv-body' }, [
      cartes
        ? enteteColis({
          pastille: pastilleEntete,
          numero: indexArret,
          nom: nomDuPoint,
          sous: [adresseDuPoint, libCas(), numeroPoint ? `N° ${numeroPoint}` : null].filter(Boolean).join(' · '),
          nombre: nbUnites,
        })
        : entetePoint({ numero: numeroPoint, type: arret.type, nom: nomDuPoint }, `${adresseDuPoint} · ${libCas()}`, { pastilles: { cagettes: cagettesDuPoint } }),
      barre,
    ]);
    // Avec des colis, les aides passent sous les éléments dessinés.
    const aides = [];

    if (def.aide && Array.isArray(def.aide_etapes) && def.aide_etapes.includes(etapeAffichee)) {
      const aide = el('p', { className: 'lv-sub', text: def.aide });
      aide.style.cssText = 'font-size:12px;margin:-4px 4px 0';
      aides.push(aide);
    }

    const texteAideEtape = aideEtape(def?.code, etapeDef);
    if (texteAideEtape) {
      aides.push(el('div', { className: 'lv-aide' }, [
        el('i', { className: 'lv-aide__i', text: 'i', attrs: { 'aria-hidden': 'true' } }),
        el('span', { text: texteAideEtape }),
      ]));
    }
    if (!cartes) corps.append(...aides);

    contexte.etape = etapeDef ?? null;
    if (etapeDef?.regle === 'cloture') {
      const type = sousVueCloture === 'signature' ? 'signature' : 'resume';
      const resumeDabord = type === 'resume' && Boolean(def.resume_en_premier || def.code === 'collecte_enlevement');
      contexte.commentaireApresCloture = resumeDabord;
      if (type === 'resume' && !resumeDabord) for (const action of autresDeCloture(etapeDef)) corps.append(bloc(action.bloc).rendre(action, contexte));
      corps.append(bloc(type).rendre((etapeDef.actions || []).find((a) => a.bloc === type), contexte));
      if (resumeDabord) {
        if (def.fiche === 'etapes') {
          corps.append(rendreEtape({ ...contexte, etape: { ...etapeDef, actions: autresDeCloture(etapeDef) }, presentation: 'blocs' }));
        } else {
          for (const action of autresDeCloture(etapeDef)) corps.append(bloc(action.bloc).rendre(action, contexte));
        }
        corps.append(rendreCommentaire(contexte));
      }
      for (const action of etapeDef.actions || []) {
        if (!blocConnu(action.bloc)) corps.append(bloc(action.bloc).rendre(action, contexte));
      }
      if (type === 'resume') corps.append(sectionPhotosLibres(etapeDef.code));
    } else if (etapeDef) {
      corps.append(rendreEtape(contexte));
    }
    if (cartes) corps.append(...aides);

    const pied = el('div', { className: 'lv-foot' });
    btnSecondaireCloture = null;
    if (etapeDef?.regle === 'cloture') {
      if (sousVueCloture === 'signature') {
        btnPrincipalPied = el('button', {
          type: 'button',
          className: 'lv-pill off',
          text: libelleActivite('valider_terminer', 'Valider et terminer la livraison'),
          on: { click: () => void validerEtTerminer(etapeDef) },
        });
        btnPrincipalPied.disabled = true;
        pied.append(btnPrincipalPied);
      } else {
        const actSig = (etapeDef.actions || []).find((a) => a.bloc === 'signature');
        const avecSignature = Boolean(actSig) && actionApplicable(actSig, liv.reponses);
        const sigFacultative = avecSignature && !actSig.obligatoire;
        btnPrincipalPied = el('button', {
          type: 'button',
          className: 'lv-pill k',
          on: {
            click: () => {
              etat.flushCommentaire?.();
              if (!avecSignature) {
                void terminerSansSignature(etapeDef);
                return;
              }
              sousVueCloture = 'signature';
              dessiner();
            },
          },
        }, avecSignature
          ? [document.createTextNode('Passer à la signature'), iconeLv('chevron-droit', { taille: 14, couleur: '#fff' })]
          : [document.createTextNode(libelleActivite('terminer', 'Terminer la livraison'))]);
        pied.append(btnPrincipalPied);
        if (sigFacultative) {
          pied.classList.add('lv-foot--pile');
          btnSecondaireCloture = el('button', {
            type: 'button',
            className: 'lv-pill w',
            text: 'Terminer sans signature',
            on: {
              click: () => {
                etat.flushCommentaire?.();
                void terminerSansSignature(etapeDef);
              },
            },
          });
          pied.append(btnSecondaireCloture);
        }
      }
    } else {
      const btnEchec = el('button', {
        type: 'button',
        className: 'lv-pill w red',
        text: 'Échec',
        on: { click: () => void declarerEchec() },
      });
      btnEchec.style.flex = 'none';
      btnEchec.style.padding = '0 18px';

      if (cartes) pied.classList.add('co-pied-duo');

      btnPrincipalPied = el('button', {
        type: 'button',
        className: 'lv-pill off',
        text: 'Valider l’étape',
        on: {
          click: async () => {
            const aSignaler = signalementsDe(etapeDef);
            if (aSignaler.length) {
              await envoyerSignalements(aSignaler, tour?.id);
              await sauverLivraisonLocale(liv);
              dessiner();
              return;
            }
            if (demanderAuxBlocs(etapeDef, 'echecPropose')) {
              void declarerEchec();
              return;
            }
            if (!etapeSatisfaite(etapeDef.code)) return;
            // Palettes : heure du début du déchargement, écrite une seule fois.
            demanderAuxBlocs(etapeDef, 'avantValidation');
            if (!liv.etapes_validees.includes(etapeDef.code)) {
              liv.etapes_validees.push(etapeDef.code);
            }
            const suivante = prochaineEtapeDisponible(def, liv.etapes_validees, etapeDef.code);
            if (suivante) {
              etapeAffichee = suivante;
              liv.etape_affichee = suivante;
              liv.etape_courante = suivante;
            }
            sousVueCloture = 'resume';
            void sauverLivraisonLocale(liv);
            dessiner();
          },
        },
      });
      pied.append(btnEchec, btnPrincipalPied);
    }

    if (cartes) pied.querySelectorAll('.lv-pill').forEach((b) => b.classList.add('co-pill'));
    const btnAnnulerArrivee = (arret.status === 'arrived' && liv.statut !== 'verrouillee')
      ? el('button', {
        type: 'button',
        className: 'lv-cancel-arrive',
        text: 'Annuler l’arrivée',
        on: {
          click: async () => {
            const { annulerArrivee } = await import('../live-actions.js');
            await annulerArrivee(arret.id);
          },
        },
      })
      : null;
    racine.append(entete, corps, pied, ...(btnAnnulerArrivee ? [btnAnnulerArrivee] : []));
    corps.scrollTop = defilement;
    majBoutonsPied();
  }

  async function fusionnerPreparation(prep) {
    if (!prep || !Array.isArray(prep.lignes) || prep.lignes.length === 0) return;
    if (liv.statut !== 'en_cours') return;
    const etapeBl = (def.etapes || []).find((e) =>
      (e.actions || []).some((a) => a.bloc === 'liste_bl_modifiable'));
    if (etapeBl && (liv.etapes_validees || []).includes(etapeBl.code)) return;
    if ((liv.lignes || []).some((l) => l.type === 'bl' && l.source === 'preparation')) return;

    liv.lignes = liv.lignes || [];
    for (const lp of prep.lignes) {
      const qInit = Number(lp.quantite) || 0;
      const existante = liv.lignes.find((l) => l.type === 'bl' && (
        (lp.produit_id && l.produit_id === lp.produit_id)
        || (lp.code_barres && l.code_barres === lp.code_barres)
      ));
      if (existante) {
        existante.qte_initiale = qInit;
        existante.source = 'preparation';
        if (existante.qte_finale === existante.qte_initiale) existante.motif = null;
      } else {
        liv.lignes.push({
          id: genererUuid(),
          type: 'bl',
          produit_id: lp.produit_id ?? null,
          code_barres: lp.code_barres ?? null,
          libelle: String(lp.libelle ?? ''),
          qte_initiale: qInit,
          qte_finale: qInit,
          motif: null,
          note: null,
          source: 'preparation',
        });
      }
    }
    arret.preparation = prep;
    aPrepare = true;
    nomPreparateur = prep.prepare_par || nomPreparateur;
    liv.point_snapshot = liv.point_snapshot || {};
    liv.point_snapshot.prepare_par = nomPreparateur;
    await sauverLivraisonLocale(liv);
    if (feuille) dessiner();
  }

  void fusionnerPreparation(arret.preparation);
  if (estEnLigne() && tour?.affectationId && arret.placeId
    && !(liv.lignes || []).some((l) => l.type === 'bl' && l.source === 'preparation')) {
    apiRequest('livraison.preparation', {
      affectation_id: tour.affectationId,
      lieu_id: arret.placeId,
    }).then((res) => fusionnerPreparation(res?.preparation)).catch(() => {});
  }

  dessiner();
  feuille = ouvrirFeuille(racine, {
    label: `Livraison · ${nomDuPoint}`,
    fermable: false,
  });
  feuilleActive = { arretId: arret.id, feuille };
  return true;
}
