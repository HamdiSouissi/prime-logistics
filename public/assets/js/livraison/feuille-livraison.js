// Feuilles de livraison Magasin et Boutique (V1.4, Lot 8 §8.1-§8.8).
// Conçoit le flux par étapes piloté par la définition de protocole de l'entreprise.

import { el } from '../ui/dom.js';
import { getState } from '../state.js';
import { getConfigLivraison, getUtilisateur } from '../auth.js';
import { estEnLigne } from '../connectivite.js';
import { apiRequest } from '../api.js';
import { nomArret } from '../v11.js';
import { show } from '../ui/island.js';
import {
  barreEtapes,
  compteur,
  enteteFeuille,
  entetePoint,
  fermerFeuille,
  formaterCode,
  formaterHeure,
  formaterTemp,
  iconeLv,
  ouvrirFeuille,
  tuilePhoto,
} from './ui.js';
import { actionApplicable,
  etatsEtapes,
  motifCourt,
  obligationsEtapeSatisfaite,
  prochaineEtapeDisponible,
  totauxLivraison,
} from './moteur.js';
import {
  chargerCatalogueLocal,
  ouvrirNouveauProduit,
  rechercherProduits,
  trouverParCode,
} from './produits.js';
import { ouvrirScanner, ouvrirScannerSerie } from './scan.js';
import { confirmerAction, enteteColis } from './ui.js';
import {
  LIBELLES_STATUT, MOTIFS_AVEC_RAISON, ajouterUnite, chargerUnites, chercherParCode, detailColis, majUnite,
  unitesDuPoint, unitesDeLArret, unitesPourEnvoi, colisConcerne,
} from './unites.js';
import { construireVueSignature } from './signature.js';
import { aideEtape } from './aides-etapes.js';
import { activiteCourante, libelleTypePoint } from '../activite-config.js';

const livraisonsMemo = new Map();
const mediasUrls = new Map();
const responsablesMemo = {};
let minuterieEnvoi = 0;
let envoiEnAttente = null;

function viderEnvoiEnAttente() {
  if (minuterieEnvoi) {
    window.clearTimeout(minuterieEnvoi);
    minuterieEnvoi = 0;
  }
  const fn = envoiEnAttente;
  envoiEnAttente = null;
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

function genererUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

async function moduleStockage() {
  try { return await import('./stockage.js'); } catch { return null; }
}
async function modulePhoto() {
  try { return await import('./photo.js'); } catch { return null; }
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
    await envoyer();
  } else {
    window.clearTimeout(minuterieEnvoi);
    envoiEnAttente = envoyer;
    minuterieEnvoi = window.setTimeout(() => {
      minuterieEnvoi = 0;
      const fn = envoiEnAttente;
      envoiEnAttente = null;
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
export async function marquerLivraisonEchec(stop, motif, note) {
  if (!stop?.id) return;
  const liv = await lireLivraisonLocale(stop.id);
  if (liv?.statut === 'verrouillee') return;
  // V1.7.0.1 : les colis pas encore remis repartent au dépôt.
  const tour = getState().liveTour;
  await chargerUnites(tour);
  const anciens = {};
  for (const unite of unitesDeLArret(tour, stop).filter((u) => colisConcerne(u, stop.id))) {
    if (unite.statut !== 'attendu' && unite.statut !== 'charge') continue;
    anciens[unite.id] = unite.statut;
    await majUnite(tour, unite, { statut: 'retour' });
  }
  // Mémorisés pour que l'annulation rétablisse exactement ceux-là.
  const stock = await moduleStockage();
  await stock?.ecrireMeta?.(`echec-colis:${stop.id}`, anciens).catch(() => {});
  if (!liv) return;
  liv.unites = unitesPourEnvoi(tour, { lieuId: stop.placeId, arretId: stop.id });
  liv.statut = 'echec';
  liv.reponses = liv.reponses || {};
  liv.reponses._echec = { motif: motif || null, note: note || null };
  await sauverLivraisonLocale(liv, { immediateEnvoi: true });
}

/** Annulation d'un échec : rétablit les colis que l'échec avait passés « à ramener ». */
export async function retablirColisEchec(stop) {
  const stock = await moduleStockage();
  const cle = `echec-colis:${stop?.id}`;
  const anciens = await stock?.lireMeta?.(cle).catch(() => null);
  if (!anciens) return;
  const tour = getState().liveTour;
  await chargerUnites(tour);
  for (const unite of unitesDeLArret(tour, stop)) {
    if (anciens[unite.id] && unite.statut === 'retour') await majUnite(tour, unite, { statut: anciens[unite.id] });
  }
  await stock.ecrireMeta(cle, null).catch(() => {});
  const liv = await lireLivraisonLocale(stop.id);
  if (liv?.statut !== 'echec') return;
  // L'envoi encore en attente ne doit pas renvoyer « à ramener ».
  liv.unites = unitesPourEnvoi(tour, { lieuId: stop.placeId, arretId: stop.id });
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

function formaterCoords(lat, lng) {
  // Sans position, `Number(null)` vaudrait 0 : on n'affiche rien.
  if (lat === null || lng === null || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return '';
  const f = (v) => Math.abs(Number(v)).toFixed(4).replace('.', ',');
  const ns = Number(lat) >= 0 ? 'N' : 'S';
  const ew = Number(lng) >= 0 ? 'E' : 'O';
  return `${f(lat)} ${ns}, ${f(lng)} ${ew}`;
}

function libelleCourtPhoto(action) {
  return action.libelle_court || action.libelle || 'Photo';
}

function parseTemperature(valeur) {
  const texte = String(valeur ?? '').trim().replace(',', '.');
  if (texte === '') return null;
  const n = Number(texte);
  if (!Number.isFinite(n) || n < -30 || n > 30) return null;
  return Math.round(n * 10) / 10;
}

async function chargerUrlMedia(mediaId) {
  if (!mediaId) return null;
  if (mediasUrls.has(mediaId)) return mediasUrls.get(mediaId);
  const stock = await moduleStockage();
  if (stock?.lirePhotoBlob) {
    const rec = await stock.lirePhotoBlob(mediaId).catch(() => null);
    if (rec?.blob) {
      const url = URL.createObjectURL(rec.blob);
      mediasUrls.set(mediaId, url);
      return url;
    }
  }
  return null;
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
    : ['Produit manquant', 'Étagère trop pleine', 'Refus magasin', 'Autre'];

  let liv = await lireLivraisonLocale(arret.id);
  if (!liv) {
    const premierCode = proto.definition.etapes?.[0]?.code ?? 'A';
    liv = {
      id: genererUuid(),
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
    await sauverLivraisonLocale(liv, { immediateEnvoi: false });
  }

  void chargerCatalogueLocal();

  const def = proto.definition;
  const avecColis = (def.etapes || []).some((e) => (e.actions || []).some((a) => a.bloc === 'scan_unites'));
  if (avecColis) await chargerUnites(tour);
  const colisDuPoint = () => (avecColis ? unitesDeLArret(tour, arret).filter((u) => colisConcerne(u, arret.id)) : []);
  const colisAutreCamion = () => (avecColis ? unitesDuPoint(tour, arret.placeId).filter((u) => u.autre_camion) : []);
  const etapeSatisfaite = (code) => obligationsEtapeSatisfaite(def, code, liv.reponses, liv.lignes, [], colisDuPoint());
  let etapeAffichee = liv.etape_affichee || liv.etape_courante || def.etapes?.[0]?.code || 'A';
  let sousVueCloture = 'resume'; // 'resume' | 'signature'
  let ligneBlEditee = null;
  let vueSignature = null;
  let feuille = null;
  let enValidationFinale = false;

  let aPrepare = Boolean(arret.preparation && Array.isArray(arret.preparation.lignes) && arret.preparation.lignes.length > 0);
  let nomPreparateur = arret.preparation?.prepare_par || liv.point_snapshot?.prepare_par || null;
  const indexArret = Math.max(1, (tour?.stops?.findIndex((s) => s.id === arret.id) ?? 0) + 1);
  const totalArrets = Math.max(1, tour?.stops?.length ?? 1);
  const nomDuPoint = nomArret(arret).nom;
  const adresseDuPoint = nomArret(arret).adresse;
  const libTypePoint = libelleTypePoint(arret.type);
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
    const idx = liv.etapes_validees.indexOf(codeEtape);
    if (idx >= 0 && !etapeSatisfaite(codeEtape)) {
      liv.etapes_validees.splice(idx, 1);
    }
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

  let minuterieCommentaire = 0;
  let flushCommentaire = null;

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

  function ouvrirRechercheAjoutBl() {
    const conteneur = el('div', { className: 'lv-sheet-inner' });
    conteneur.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
    let modale = null;
    let requete = '';

    const champ = el('input', {
      attrs: { type: 'text', placeholder: 'Produit ou code-barres', 'aria-label': 'Rechercher un produit à ajouter' },
    });
    const boiteRes = el('div', { className: 'lv-card' });
    boiteRes.hidden = true;

    const ajouterAuBl = (produit, source) => {
      const code = produit.code_barres || null;
      const existant = liv.lignes.find(
        (l) => l.type === 'bl' && ((produit.id && l.produit_id === produit.id) || (code && l.code_barres === code))
      );
      if (existant) {
        existant.qte_finale = Math.min(999, (Number(existant.qte_finale) || 0) + 1);
      } else {
        liv.lignes.push({
          id: genererUuid(),
          type: 'bl',
          produit_id: produit.id ?? null,
          code_barres: code,
          libelle: produit.libelle,
          qte_initiale: null,
          qte_finale: 1,
          motif: aPrepare ? 'Ajouté sur place' : null,
          note: null,
          source,
        });
      }
      void sauverLivraisonLocale(liv);
      if (modale) fermerFeuille(modale);
      dessiner();
    };

    const majResultats = () => {
      boiteRes.replaceChildren();
      if (requete.trim().length < 2) {
        boiteRes.hidden = true;
        return;
      }
      const res = rechercherProduits(requete, 6);
      boiteRes.hidden = false;
      if (res.length === 0) {
        boiteRes.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun produit trouvé' })]));
        return;
      }
      for (const p of res) {
        const ligne = el('button', {
          type: 'button',
          className: 'lv-row',
          on: { click: () => ajouterAuBl(p, 'recherche') },
        }, [
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'lv-ttl', text: p.libelle }),
            p.code_barres ? el('div', { className: 'lv-mono', text: formaterCode(p.code_barres) }) : null,
          ]),
          iconeLv('chevron-droit', { taille: 12, couleur: '#8A8A8E' }),
        ]);
        ligne.firstElementChild.nextSibling || null;
        ligne.querySelector('.lv-ttl').style.fontWeight = '500';
        boiteRes.append(ligne);
      }
    };

    champ.addEventListener('input', () => {
      requete = champ.value;
      majResultats();
    });

    const btnScan = el('button', {
      type: 'button',
      className: 'lv-sq',
      attrs: { 'aria-label': 'Scanner un code-barres' },
      on: {
        click: async () => {
          const code = await ouvrirScanner();
          if (!code) return;
          const connu = trouverParCode(code);
          if (connu) {
            ajouterAuBl(connu, 'scan');
            return;
          }
          const cree = await ouvrirNouveauProduit(code);
          if (cree) ajouterAuBl(cree, 'scan');
        },
      },
    }, [iconeLv('scanner', { taille: 22, couleur: '#fff', epaisseur: 2 })]);

    const ligneRech = el('div', {}, [
      el('label', { className: 'lv-field lv-grow' }, [iconeLv('loupe', { taille: 16 }), champ]),
      btnScan,
    ]);
    ligneRech.style.cssText = 'display:flex;gap:8px;align-items:center';

    const corps = el('div', { className: 'lv-body' }, [ligneRech, boiteRes]);
    conteneur.append(
      enteteFeuille('Ajouter un produit', { fermer: () => modale && fermerFeuille(modale) }),
      corps,
    );
    modale = ouvrirFeuille(conteneur, {
      label: 'Ajouter un produit',
      fermable: true,
      surFermer: () => {},
    });
    requestAnimationFrame(() => champ.focus());
  }

  function construireEtapePhotoSeule(etapeDef) {
    const frag = document.createDocumentFragment();
    const photos = (etapeDef.actions || []).filter((a) => a.bloc === 'photo');
    const rep = reponseEtape(etapeDef.code);
    const oblPhotos = photos.filter((a) => a.obligatoire);
    const prisesObl = oblPhotos.filter((a) => rep[a.code]?.media_id).length;

    const cap = el('div', { className: 'lv-cap' }, [
      el('span', { text: `ÉTAPE ${etapeDef.code} · ${String(etapeDef.nom || 'ARRIVÉE').toUpperCase()}` }),
      el('span', { text: `${prisesObl} / ${oblPhotos.length || photos.length}` }),
    ]);
    frag.append(cap);

    for (const action of photos) {
      const mediaId = rep[action.code]?.media_id ?? null;
      const media = trouverMedia(mediaId);
      const url = media ? (mediasUrls.get(mediaId) || media.blobUrl || null) : null;
      if (media && !url) {
        void chargerUrlMedia(mediaId).then((loaded) => { if (loaded) dessiner(); });
      }
      const tempVal = rep[action.code]?.temperature ?? media?.temperature ?? null;
      const coordsTxt = media ? formaterCoords(media.lat, media.lng) : '';
      const heureTxt = media ? [formaterHeure(media.pris_le), coordsTxt].filter(Boolean).join(' · ') : '';

      const tuile = tuilePhoto({
        libelle: media ? action.libelle : `Prendre la photo · ${action.libelle}`,
        sousLibelle: !media && action.obligatoire !== false ? 'Obligatoire pour valider l’étape' : '',
        media,
        src: url,
        temperature: tempVal,
        heure: heureTxt,
        enAttente: mediaEnAttente(media),
        vide: !media,
        grande: true,
        tailleIcone: 34,
        surClic: () => (media ? ouvrirVisionneuseOuCapture(etapeDef.code, action) : void capturerEtAssocierPhoto(etapeDef.code, action)),
        surSupprimer: media ? () => void supprimerPhotoEtape(etapeDef.code, action) : null,
      });
      frag.append(tuile);

      if (action.temperature) {
        const inputTemp = el('input', {
          attrs: {
            type: 'text',
            inputmode: 'decimal',
            placeholder: 'facultatif',
            'aria-label': 'Température lue en degrés',
          },
        });
        inputTemp.value = tempVal !== null && tempVal !== undefined ? String(tempVal).replace('.', ',') : '';
        inputTemp.addEventListener('change', () => {
          const t = parseTemperature(inputTemp.value);
          rep[action.code] = { ...(rep[action.code] || {}), temperature: t };
          if (media) media.temperature = t;
          inputTemp.value = t !== null ? String(t).replace('.', ',') : '';
          void sauverLivraisonLocale(liv);
          dessiner();
        });
        const champ = el('label', { className: 'lv-field' }, [
          el('span', { className: 'lv-sub', text: 'Température lue' }),
          inputTemp,
          el('span', { className: 'lv-sub', text: '°C' }),
        ]);
        champ.style.flex = 'none';
        champ.firstElementChild.style.flex = 'none';
        frag.append(champ);
      }

      if (media) {
        const btnReprendre = el('button', {
          type: 'button',
          className: 'lv-pill w',
          on: { click: () => void capturerEtAssocierPhoto(etapeDef.code, action) },
        }, [iconeLv('camera', { taille: 18 }), document.createTextNode('Reprendre la photo')]);
        btnReprendre.style.flex = 'none';
        frag.append(btnReprendre);
      }
    }

    frag.append(sectionPhotosLibres(etapeDef.code));
    return frag;
  }

  function construireEtapePerimes(etapeDef) {
    const frag = document.createDocumentFragment();
    const rep = reponseEtape(etapeDef.code);
    const photos = (etapeDef.actions || []).filter((a) => a.bloc === 'photo');
    const prises = photos.filter((a) => rep[a.code]?.media_id).length;

    frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: `PHOTOS · ÉTAPE ${etapeDef.code}` }),
      el('span', { text: `${prises} / ${photos.length}` }),
    ]));

    const grille = el('div', { className: 'lv-shots' });
    let tempActionPrise = null;
    for (const action of photos) {
      const mediaId = rep[action.code]?.media_id ?? null;
      const media = trouverMedia(mediaId);
      const url = media ? (mediasUrls.get(mediaId) || media.blobUrl || null) : null;
      if (media && !url) {
        void chargerUrlMedia(mediaId).then((loaded) => { if (loaded) dessiner(); });
      }
      if (action.temperature && media) tempActionPrise = { action, media };
      const tuile = tuilePhoto({
        libelle: libelleCourtPhoto(action),
        media,
        src: url,
        temperature: rep[action.code]?.temperature ?? media?.temperature ?? null,
        heure: media ? formaterHeure(media.pris_le) : '',
        enAttente: mediaEnAttente(media),
        vide: !media,
        tailleIcone: 22,
        surClic: () => (media ? ouvrirVisionneuseOuCapture(etapeDef.code, action) : void capturerEtAssocierPhoto(etapeDef.code, action)),
        surSupprimer: media ? () => void supprimerPhotoEtape(etapeDef.code, action) : null,
      });
      if (!media) tuile.style.fontSize = '11px';
      grille.append(tuile);
    }
    frag.append(grille);

    if (tempActionPrise) {
      const { action, media } = tempActionPrise;
      const tempVal = rep[action.code]?.temperature ?? media?.temperature ?? null;
      const inputTemp = el('input', {
        attrs: {
          type: 'text',
          inputmode: 'decimal',
          placeholder: 'facultatif',
          'aria-label': 'Température vitrine lue en degrés',
        },
      });
      inputTemp.value = tempVal !== null && tempVal !== undefined ? String(tempVal).replace('.', ',') : '';
      inputTemp.addEventListener('change', () => {
        const t = parseTemperature(inputTemp.value);
        rep[action.code] = { ...(rep[action.code] || {}), temperature: t };
        media.temperature = t;
        inputTemp.value = t !== null ? String(t).replace('.', ',') : '';
        void sauverLivraisonLocale(liv);
        dessiner();
      });
      const champ = el('label', { className: 'lv-field' }, [
        el('span', { className: 'lv-sub', text: 'Température vitrine lue' }),
        inputTemp,
        el('span', { className: 'lv-sub', text: '°C' }),
      ]);
      champ.style.flex = 'none';
      champ.firstElementChild.style.flex = 'none';
      frag.append(champ);
    }

    const actionSaisie = (etapeDef.actions || []).find((a) => a.bloc === 'saisie_produits');
    const codeSaisie = actionSaisie?.code || 'saisie_perimes';
    const perimes = liv.lignes.filter((l) => l.type === 'perime');
    const totalArticles = perimes.reduce((s, l) => s + (Number(l.qte_finale) || 0), 0);

    frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: 'PRODUITS PÉRIMÉS RETIRÉS' }),
      el('span', { text: `${perimes.length} LIGNE${perimes.length > 1 ? 'S' : ''} · ${totalArticles} ARTICLE${totalArticles > 1 ? 'S' : ''}` }),
    ]));

    let requete = '';
    const boiteRes = el('div', { className: 'lv-card' });
    boiteRes.hidden = true;
    const champRech = el('input', {
      attrs: { type: 'text', placeholder: 'Rechercher un produit', 'aria-label': 'Rechercher un produit périmé' },
    });

    const ajouterPerime = (produit, source) => {
      const code = produit.code_barres || null;
      const existant = liv.lignes.find(
        (l) => l.type === 'perime' && ((produit.id && l.produit_id === produit.id) || (code && l.code_barres === code))
      );
      if (existant) {
        existant.qte_finale = Math.min(999, (Number(existant.qte_finale) || 0) + 1);
      } else {
        liv.lignes.push({
          id: genererUuid(),
          type: 'perime',
          produit_id: produit.id ?? null,
          code_barres: code,
          libelle: produit.libelle,
          qte_initiale: null,
          qte_finale: 1,
          motif: null,
          note: null,
          source,
        });
      }
      rep[codeSaisie] = { ...(rep[codeSaisie] || {}), aucun: false };
      invaliderSiModifiee(etapeDef.code);
      void sauverLivraisonLocale(liv);
      dessiner();
    };

    const majResultats = () => {
      boiteRes.replaceChildren();
      if (requete.trim().length < 2) {
        boiteRes.hidden = true;
        return;
      }
      const res = rechercherProduits(requete, 6);
      boiteRes.hidden = false;
      if (res.length === 0) {
        boiteRes.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun produit trouvé' })]));
        return;
      }
      for (const p of res) {
        const row = el('button', {
          type: 'button',
          className: 'lv-row',
          on: { click: () => ajouterPerime(p, 'recherche') },
        }, [
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'lv-ttl', text: p.libelle }),
            p.code_barres ? el('div', { className: 'lv-mono', text: formaterCode(p.code_barres) }) : null,
          ]),
          iconeLv('plus', { taille: 16 }),
        ]);
        row.querySelector('.lv-ttl').style.fontWeight = '500';
        boiteRes.append(row);
      }
    };

    champRech.addEventListener('input', () => {
      requete = champRech.value;
      majResultats();
    });

    const btnScan = el('button', {
      type: 'button',
      className: 'lv-sq',
      attrs: { 'aria-label': 'Scanner un code-barres' },
      on: {
        click: async () => {
          const code = await ouvrirScanner();
          if (!code) return;
          const connu = trouverParCode(code);
          if (connu) {
            ajouterPerime(connu, 'scan');
            return;
          }
          const cree = await ouvrirNouveauProduit(code);
          if (cree) ajouterPerime(cree, 'scan');
        },
      },
    }, [iconeLv('scanner', { taille: 22, couleur: '#fff', epaisseur: 2 })]);

    const ligneRech = el('div', {}, [
      el('label', { className: 'lv-field lv-grow' }, [iconeLv('loupe', { taille: 16 }), champRech]),
      btnScan,
    ]);
    ligneRech.style.cssText = 'display:flex;gap:8px;align-items:center';
    frag.append(ligneRech, boiteRes);

    const carteLignes = el('div', { className: 'lv-card' });
    if (perimes.length === 0) {
      const estAucun = rep[codeSaisie]?.aucun === true;
      const chipAucun = el('button', {
        type: 'button',
        className: `lv-chip${estAucun ? ' sel' : ''}`,
        text: 'Aucun périmé',
        on: {
          click: () => {
            rep[codeSaisie] = { ...(rep[codeSaisie] || {}), aucun: !estAucun };
            invaliderSiModifiee(etapeDef.code);
            void sauverLivraisonLocale(liv);
            dessiner();
          },
        },
      });
      const videTxt = el('span', { className: 'lv-sub', text: 'Aucun périmé saisi' });
      videTxt.style.flex = '1';
      carteLignes.append(el('div', { className: 'lv-row' }, [videTxt, chipAucun]));
    } else {
      for (const l of perimes) {
        const sousTxt = l.source === 'scan' && l.code_barres
          ? `scanné · ${formaterCode(l.code_barres)}`
          : 'recherche manuelle';
        const ttl = el('div', { className: 'lv-ttl', text: l.libelle });
        ttl.style.fontWeight = '500';
        const stp = compteur(l.qte_finale, {
          min: 0,
          surChange: (v) => {
            if (v <= 0) {
              liv.lignes = liv.lignes.filter((x) => x.id !== l.id);
            } else {
              l.qte_finale = Math.min(999, v);
            }
            invaliderSiModifiee(etapeDef.code);
            void sauverLivraisonLocale(liv);
            dessiner();
          },
        });
        carteLignes.append(el('div', { className: 'lv-row' }, [
          el('div', { className: 'lv-grow' }, [ttl, el('div', { className: 'lv-mono', text: sousTxt })]),
          stp,
        ]));
      }
    }
    frag.append(carteLignes);
    frag.append(sectionPhotosLibres(etapeDef.code));
    return frag;
  }

  function construireEtapeBl(etapeDef) {
    const frag = document.createDocumentFragment();
    const rep = reponseEtape(etapeDef.code);
    const estBoutique = arret.type === 'boutique';
    const photos = (etapeDef.actions || []).filter((a) => a.bloc === 'photo');

    for (const action of photos) {
      const mediaId = rep[action.code]?.media_id ?? null;
      const media = trouverMedia(mediaId);
      const url = media ? (mediasUrls.get(mediaId) || media.blobUrl || null) : null;
      if (media && !url) {
        void chargerUrlMedia(mediaId).then((loaded) => { if (loaded) dessiner(); });
      }
      frag.append(el('div', { className: 'lv-cap' }, [
        el('span', { text: estBoutique ? 'PHOTO DES CARTONS' : 'PHOTO APRÈS MISE EN RAYON' }),
        el('span', { text: `${media ? 1 : 0} / 1` }),
      ]));

      const coordsTxt = media ? formaterCoords(media.lat, media.lng) : '';
      const heureTxt = media ? [formaterHeure(media.pris_le), coordsTxt].filter(Boolean).join(' · ') : '';
      const tuile = tuilePhoto({
        libelle: media ? '' : (estBoutique ? 'Prendre la photo des cartons' : 'Prendre la photo de la vitrine'),
        sousLibelle: !media && action.obligatoire !== false ? 'Obligatoire pour valider l’étape' : '',
        media,
        src: url,
        heure: heureTxt,
        enAttente: mediaEnAttente(media),
        vide: !media,
        grande: true,
        tailleIcone: 34,
        surClic: () => (media ? ouvrirVisionneuseOuCapture(etapeDef.code, action) : void capturerEtAssocierPhoto(etapeDef.code, action)),
        surSupprimer: media ? () => void supprimerPhotoEtape(etapeDef.code, action) : null,
      });
      frag.append(tuile);
    }

    const lignesBl = liv.lignes.filter((l) => l.type === 'bl');
    const nbEcarts = lignesBl.filter((l) => l.qte_initiale !== null && Number(l.qte_finale) !== Number(l.qte_initiale)).length;
    const capGauche = nomPreparateur ? `BL · PRÉPARÉ PAR ${String(nomPreparateur).toUpperCase()}` : 'BL';
    const capDroite = aPrepare
      ? `${lignesBl.length} LIGNE${lignesBl.length > 1 ? 'S' : ''} · ${nbEcarts} ÉCART${nbEcarts > 1 ? 'S' : ''}`
      : `${lignesBl.length} LIGNE${lignesBl.length > 1 ? 'S' : ''}`;

    frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: capGauche }),
      el('span', { text: capDroite }),
    ]));

    const carteBl = el('div', { className: 'lv-card' });
    for (const l of lignesBl) {
      const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
      const modifiee = !ajoutee && Number(l.qte_finale) !== Number(l.qte_initiale);
      const manqueMotif = modifiee && (!l.motif || (l.motif === 'Autre' && !String(l.note ?? '').trim()));
      const enEdition = ligneBlEditee === l.id || manqueMotif;

      const surChangeQte = (v) => {
        const min = ajoutee ? 0 : 0;
        const nouvelleQte = Math.max(min, Math.min(999, v));
        if (ajoutee && nouvelleQte === 0) {
          liv.lignes = liv.lignes.filter((x) => x.id !== l.id);
          if (ligneBlEditee === l.id) ligneBlEditee = null;
        } else {
          l.qte_finale = nouvelleQte;
          if (!ajoutee && nouvelleQte === Number(l.qte_initiale)) {
            l.motif = null;
            l.note = null;
            if (ligneBlEditee === l.id) ligneBlEditee = null;
          } else if (!ajoutee) {
            ligneBlEditee = l.id;
          }
        }
        invaliderSiModifiee(etapeDef.code);
        void sauverLivraisonLocale(liv);
        dessiner();
      };

      const stp = compteur(l.qte_finale, {
        min: ajoutee ? 0 : 0,
        actif: enEdition,
        surChange: surChangeQte,
      });

      if (!ajoutee && enEdition) {
        const bloc = el('div', {});
        bloc.style.cssText = 'border-top:.5px solid rgba(0,0,0,.1);background:rgba(255,255,255,.55);padding:10px 12px;display:flex;flex-direction:column;gap:8px';
        const ttl = el('div', { className: 'lv-ttl', text: l.libelle });
        ttl.style.fontWeight = '500';
        const tagEcart = el('span', { className: 'lv-tag t-o' }, [
          el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
          document.createTextNode(` → ${l.qte_finale}`),
        ]);
        const colEd = el('div', { className: 'lv-grow' }, [ttl, tagEcart]);
        colEd.style.cssText = 'display:flex;flex-direction:column;gap:4px;align-items:flex-start';
        const enteteL = el('div', {}, [colEd, stp]);
        enteteL.style.cssText = 'display:flex;align-items:center;gap:10px';
        bloc.append(enteteL);

        const reqTxt = el('div', { text: 'Motif obligatoire' });
        reqTxt.style.cssText = 'font-size:12px;font-weight:600;color:#A4262C';
        bloc.append(reqTxt);

        const chips = el('div', {});
        chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px';
        for (const motif of motifsEntreprise) {
          const sel = l.motif === motif;
          chips.append(el('button', {
            type: 'button',
            className: `lv-chip${sel ? ' sel' : ''}`,
            text: motif,
            on: {
              click: () => {
                l.motif = motif;
                if (motif !== 'Autre') {
                  l.note = null;
                  ligneBlEditee = null;
                }
                invaliderSiModifiee(etapeDef.code);
                void sauverLivraisonLocale(liv);
                dessiner();
              },
            },
          }));
        }
        bloc.append(chips);

        if (l.motif === 'Autre') {
          const inputAutre = el('input', {
            attrs: {
              type: 'text',
              maxlength: '200',
              placeholder: 'Précisez le motif',
              'aria-label': 'Précisez le motif',
            },
          });
          inputAutre.value = l.note ?? '';
          inputAutre.addEventListener('input', () => {
            l.note = inputAutre.value.trim().slice(0, 200);
            invaliderSiModifiee(etapeDef.code);
            void sauverLivraisonLocale(liv);
            majBoutonsPied();
          });
          inputAutre.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && l.note) {
              ligneBlEditee = null;
              dessiner();
            }
          });
          bloc.append(el('label', { className: 'lv-field' }, [inputAutre]));
        }
        carteBl.append(bloc);
      } else if (modifiee) {
        const ttl = el('div', { className: 'lv-ttl', text: l.libelle });
        ttl.style.fontWeight = '500';
        const col = el('div', { className: 'lv-grow' }, [
          ttl,
          el('div', { attrs: { style: 'display:flex;gap:6px;flex-wrap:wrap' } }, [
            el('span', { className: 'lv-tag t-n' }, [
              el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
              document.createTextNode(' → '),
              el('b', { text: String(l.qte_finale) }),
            ]),
            el('button', {
              type: 'button',
              className: 'lv-tag t-o',
              text: l.motif === 'Autre' && l.note ? `${l.motif} · ${l.note}` : l.motif,
              on: {
                click: () => {
                  ligneBlEditee = l.id;
                  dessiner();
                },
              },
            }),
          ]),
        ]);
        col.style.cssText = 'display:flex;flex-direction:column;gap:6px';
        const row = el('div', { className: 'lv-row' }, [col, stp]);
        row.style.cssText = 'align-items:flex-start;padding-top:10px;padding-bottom:10px';
        carteBl.append(row);
      } else {
        const ttl = el('div', { className: 'lv-ttl', text: l.libelle });
        ttl.style.fontWeight = '500';
        const info = ajoutee
          ? (aPrepare
            ? el('span', { className: 'lv-tag t-o', text: 'Ajouté sur place' })
            : el('div', { className: 'lv-sub', text: 'Saisi sur place' }))
          : el('div', { className: 'lv-sub', text: 'Conforme' });
        if (!ajoutee || !aPrepare) info.style.fontSize = '12px';
        carteBl.append(el('div', { className: 'lv-row' }, [
          el('div', { className: 'lv-grow' }, [ttl, info]),
          stp,
        ]));
      }
    }

    const txtAjout = el('span', {
      className: 'lv-grow',
      text: aPrepare ? 'Ajouter un produit non prévu' : 'Ajouter un produit',
    });
    txtAjout.style.cssText = 'font-size:14px;font-weight:600;color:#0A6CE0';
    const rowAjout = el('button', {
      type: 'button',
      className: 'lv-row',
      on: { click: () => ouvrirRechercheAjoutBl() },
    }, [iconeLv('plus', { taille: 16, stroke: '#0A6CE0' }), txtAjout]);
    rowAjout.style.minHeight = '44px';
    carteBl.append(rowAjout);

    frag.append(carteBl);
    frag.append(sectionPhotosLibres(etapeDef.code));
    return frag;
  }

  function construireEtapeResume(etapeDef) {
    const frag = document.createDocumentFragment();
    const actResume = (etapeDef.actions || []).find((a) => a.bloc === 'resume');
    const tableaux = Array.isArray(actResume?.tableaux) ? actResume.tableaux : ['bl'];
    const totaux = totauxLivraison(liv.lignes);

    if (tableaux.includes('perimes')) {
      const perimes = liv.lignes.filter((l) => l.type === 'perime');
      frag.append(el('div', { className: 'lv-cap' }, [
        el('span', { text: 'PRODUITS RETIRÉS · PÉRIMÉS' }),
        el('span', { text: 'QTÉ' }),
      ]));
      const cardPerimes = el('div', { className: 'lv-card' });
      if (perimes.length === 0) {
        const vide = el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun périmé' })]);
        vide.style.minHeight = '38px';
        cardPerimes.append(vide);
      } else {
        for (const l of perimes) {
          const ttl = el('span', { className: 'lv-grow lv-ttl', text: l.libelle });
          ttl.style.cssText = 'font-weight:500;font-size:14px';
          const row = el('div', { className: 'lv-row' }, [ttl, el('b', { text: String(l.qte_finale) })]);
          row.style.minHeight = '38px';
          cardPerimes.append(row);
        }
      }
      const totalVal = el('b', { text: String(totaux.totalPerimes) });
      totalVal.style.cssText = 'font-size:17px;color:#A4262C';
      const totalRow = el('div', { className: 'lv-row' }, [
        el('span', { className: 'lv-grow lv-ttl', text: 'Total retiré' }),
        totalVal,
      ]);
      totalRow.style.cssText = 'min-height:42px;border-top:1px solid rgba(0,0,0,.25);background:rgba(255,228,228,.6);border-radius:0 0 14px 14px';
      cardPerimes.append(totalRow);
      frag.append(cardPerimes);
    }

    if (tableaux.includes('unites')) {
      const mode = carteModeRemise();
      if (mode) frag.append(mode);
      frag.append(tableauColis());
    }

    const bl = liv.lignes.filter((l) => l.type === 'bl');
    const avecBl = !tableaux.includes('unites') || tableaux.includes('bl');
    if (avecBl) frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: 'PRODUITS LIVRÉS · BL' }),
      el('span', { text: 'QTÉ' }),
    ]));
    const cardBl = el('div', { className: 'lv-card' });
    for (const l of bl) {
      const ttl = el('span', { className: 'lv-grow lv-ttl', text: l.libelle });
      ttl.style.cssText = 'font-weight:500;font-size:14px';
      const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
      const ecart = !ajoutee && Number(l.qte_finale) !== Number(l.qte_initiale);
      let badge = null;
      if (ajoutee) {
        badge = el('span', { className: 'lv-tag t-o', text: 'Ajouté' });
      } else if (ecart) {
        badge = el('span', { className: 'lv-tag t-o' }, [
          el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
          document.createTextNode(` → ${l.qte_finale}${l.motif ? ` · ${motifCourt(l.motif)}` : ''}`),
        ]);
      }
      const qte = el('b', { text: String(l.qte_finale) });
      qte.style.cssText = 'min-width:18px;text-align:right';
      const row = el('div', { className: 'lv-row' }, [ttl, badge, qte]);
      row.style.minHeight = '38px';
      cardBl.append(row);
    }
    const prevuSub = aPrepare ? el('span', { className: 'lv-sub', text: `prévu ${totaux.totalBlPrevu}` }) : null;
    if (prevuSub) prevuSub.style.fontSize = '12px';
    const totalBlVal = el('b', { text: String(totaux.totalBlLivre) });
    totalBlVal.style.cssText = 'font-size:17px;color:#1E6B32';
    const totalBlRow = el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow lv-ttl', text: 'Total livré' }),
      prevuSub,
      totalBlVal,
    ]);
    totalBlRow.style.cssText = 'min-height:42px;border-top:1px solid rgba(0,0,0,.25);background:rgba(230,244,234,.7);border-radius:0 0 14px 14px';
    cardBl.append(totalBlRow);
    if (avecBl) frag.append(cardBl);

    const repResume = reponseEtape(etapeDef.code);
    const valInitCom = String(repResume._commentaire?.texte || '');
    const compteurCom = el('span', { text: `${valInitCom.length} / 500` });
    frag.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: 'COMMENTAIRE · FACULTATIF' }),
      compteurCom,
    ]));
    const taCom = el('textarea', {
      attrs: {
        rows: '3',
        maxlength: '500',
        placeholder: 'Ex. : quai encombré, responsable absent à l’arrivée, produit abîmé…',
        'aria-label': 'Commentaire sur la livraison (facultatif)',
      },
    });
    taCom.style.cssText = 'width:100%;box-sizing:border-box;border:0;background:transparent;font:inherit;font-size:15px;color:#1C1C1E;padding:10px 12px;resize:none;outline:none;min-height:76px';
    taCom.value = valInitCom;
    const sauverCommentaire = () => {
      const texte = taCom.value.trim().slice(0, 500);
      if (texte) reponseEtape(etapeDef.code)._commentaire = { texte };
      else delete reponseEtape(etapeDef.code)._commentaire;
      void sauverLivraisonLocale(liv);
    };
    flushCommentaire = () => {
      if (minuterieCommentaire) {
        window.clearTimeout(minuterieCommentaire);
        minuterieCommentaire = 0;
        sauverCommentaire();
      }
    };
    taCom.addEventListener('input', () => {
      compteurCom.textContent = `${taCom.value.length} / 500`;
      window.clearTimeout(minuterieCommentaire);
      minuterieCommentaire = window.setTimeout(() => {
        minuterieCommentaire = 0;
        sauverCommentaire();
      }, 400);
    });
    frag.append(el('div', { className: 'lv-card' }, [taCom]));
    if (avecColis) {
      frag.append(el('div', { className: 'co-verrou' }, [
        iconeLv('cadenas', { taille: 16, couleur: '#545458' }),
        el('span', { text: 'Une fois terminée, la livraison ne peut plus être modifiée.' }),
      ]));
    }

    frag.append(sectionPhotosLibres(etapeDef.code));
    return frag;
  }

  function construireEtapeSignature(etapeDef) {
    const frag = document.createDocumentFragment();
    const texteCom = String(reponseEtape(etapeDef.code)._commentaire?.texte || '').trim();
    if (texteCom) {
      const ligneCom = el('div', { className: 'lv-sub', text: `Commentaire : ${texteCom}` });
      ligneCom.style.fontSize = '13px';
      frag.append(ligneCom);
    }
    const actTexte = (etapeDef.actions || []).find((a) => a.bloc === 'texte');
    vueSignature?.detruire?.();
    vueSignature = construireVueSignature({
      libelleResponsable: actTexte?.libelle || 'Responsable',
      nomInitial: liv.responsable_nom || nomRespInitial || '',
      surChangementNom: (nom) => {
        liv.responsable_nom = nom;
        if (actTexte) {
          reponseEtape(etapeDef.code)[actTexte.code] = { texte: nom };
        }
        majBoutonsPied();
      },
      surEtatSignature: () => {
        majBoutonsPied();
      },
    });
    frag.append(vueSignature.element);
    return frag;
  }

  /* ---------------- V1.7.0.1 : étapes rendues bloc par bloc (colis) ---------------- */

  function aucunColisRemis(etapeDef) {
    if (!(etapeDef.actions || []).some((a) => a.bloc === 'scan_unites')) return false;
    const colis = colisDuPoint();
    return colis.length > 0 && !colis.some((u) => u.statut === 'livre')
      && colis.every((u) => u.statut !== 'attendu' && u.statut !== 'charge');
  }

  async function declarerEchec() {
    vueSignature?.detruire?.();
    if (feuille) fermerFeuille(feuille);
    const { markFailed } = await import('../live-actions.js');
    void markFailed(arret.id);
  }

  async function sauverColis() {
    liv.unites = unitesPourEnvoi(tour, { lieuId: arret.placeId, arretId: arret.id });
    for (const e of def.etapes || []) invaliderSiModifiee(e.code);
    await sauverLivraisonLocale(liv, { immediateEnvoi: true });
  }

  async function changerColis(unite, champs) {
    await majUnite(tour, unite, { ...champs, arret_id: arret.id });
    await sauverColis();
    dessiner();
  }

  function tagColis(unite) {
    // « Chargé » ou « attendu » = encore à remettre sur cette feuille.
    if (unite.statut === 'attendu' || unite.statut === 'charge') return el('span', { className: 'lv-tag t-n', text: 'À remettre' });
    const etat = LIBELLES_STATUT[unite.statut] ?? LIBELLES_STATUT.attendu;
    return el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte });
  }

  /** Lecture d'un code pendant la remise. */
  async function surCodeColis(code) {
    const stops = tour?.stops ?? [];
    const lieuArret = () => `Arrêt ${stops.findIndex((s) => s.id === arret.id) + 1} · ${nomDuPoint}`;
    const unite = chercherParCode(tour, code);
    if (unite && (unite.lieu_id === arret.placeId || unite.arret_id === arret.id)) {
      if (unite.statut === 'livre') return { ton: 'alerte', titre: 'Déjà remis', detail: lieuArret(), pastille: 'deja' };
      await majUnite(tour, unite, { statut: 'livre', arret_id: arret.id });
      await sauverColis();
      return { ton: 'ok', titre: 'Remis', detail: lieuArret() };
    }
    if (unite?.lieu_id) {
      const index = stops.findIndex((s) => s.placeId === unite.lieu_id);
      const autre = stops[index];
      return {
        ton: 'erreur',
        titre: 'Pas pour cet arrêt',
        detail: autre ? `Arrêt ${index + 1} · ${nomArret(autre).nom}` : 'Ce colis est pour un autre point',
        actions: [{ libelle: 'Scanner un autre colis', principal: true }],
      };
    }
    const inconnu = { ton: 'alerte', titre: 'Colis inconnu', detail: 'Absent de votre liste du jour', pastille: 'inconnu' };
    if (!arret.placeId) return { ...inconnu, actions: [{ libelle: 'Rescanner', principal: true }] };
    return {
      ...inconnu,
      actions: [
        { libelle: 'Rescanner' },
        {
          libelle: 'Ajouter à cet arrêt',
          principal: true,
          onClick: async () => {
            await ajouterUnite(tour, { code, lieuId: arret.placeId, statut: 'livre', arretId: arret.id });
            await sauverColis();
            return { ton: 'ok', titre: 'Ajouté et remis', detail: lieuArret() };
          },
        },
      ],
    };
  }

  /** Feuille d'un colis : un appui choisit, « Enregistrer » applique. */
  function ouvrirFeuilleColis(unite) {
    // Motifs actifs de l'entreprise ; un cache d'avant 1.7.0.1 les tirait de l'activité.
    const actifs = cfg.modules ? cfg.motifs_bl : activiteCourante().motifs_bl;
    const motifs = actifs?.length
      ? actifs
      : ['Refusé par le destinataire', 'Emballage abîmé', 'Erreur de commande', 'Autre'];
    const statuts = [
      ['livre', 'Remis', null], ['refuse', 'Refusé', 'Par le destinataire'],
      ['avarie', 'Abîmé', null], ['retour', 'À ramener', 'Pas remis aujourd’hui'],
    ];
    const corps = el('div', { className: 'lv-body' });
    const pied = el('div', { className: 'lv-foot' });
    let modale = null;
    let choisi = statuts.some(([s]) => s === unite.statut) ? unite.statut : null;
    let motif = unite.motif ?? null;
    let note = unite.note ?? '';

    const pret = () => {
      if (!choisi) return false;
      if (!MOTIFS_AVEC_RAISON.includes(choisi)) return true;
      return Boolean(motif) && (motif !== 'Autre' || Boolean(note.trim()));
    };
    const enregistrer = el('button', {
      type: 'button',
      className: 'lv-pill co-pill',
      text: 'Enregistrer',
      on: {
        click: async () => {
          if (!pret()) return;
          const champs = MOTIFS_AVEC_RAISON.includes(choisi)
            ? { statut: choisi, motif, note: note.trim().slice(0, 200) || null }
            : { statut: choisi };
          fermerFeuille(modale);
          await changerColis(unite, champs);
        },
      },
    });
    const majEnregistrer = () => {
      enregistrer.className = `lv-pill co-pill ${pret() ? 'k' : 'off'}`;
      enregistrer.disabled = !pret();
    };
    pied.append(enregistrer);

    const rendre = () => {
      const carte = el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': 'Statut' } });
      for (const [statut, libelle, detail] of statuts) {
        carte.append(ligneRadio(libelle, detail, choisi === statut, () => {
          choisi = statut;
          rendre();
        }));
      }
      const resume = [detailColis(unite), nomDuPoint].filter(Boolean).join(' · ');
      const blocs = [el('div', { className: 'lv-sub co-resume', text: resume }), carte];
      if (MOTIFS_AVEC_RAISON.includes(choisi)) {
        blocs.push(titreSection(choisi === 'refuse' ? 'MOTIF DU REFUS' : 'MOTIF', 'Obligatoire'));
        blocs.push(el('div', { className: 'co-motifs' }, motifs.map((m) => el('button', {
          type: 'button',
          className: `lv-chip co-chip${motif === m ? ' sel' : ''}`,
          text: m,
          attrs: { 'aria-pressed': String(motif === m) },
          on: { click: () => { motif = m; rendre(); } },
        }))));
        const champ = el('input', { className: 'co-champ', attrs: { type: 'text', maxlength: '200' } });
        champ.value = note;
        champ.addEventListener('input', () => { note = champ.value; majEnregistrer(); });
        blocs.push(el('label', { className: 'co-bloc' }, [
          titreSection(motif === 'Autre' ? 'NOTE' : 'NOTE · FACULTATIF', motif === 'Autre' ? 'Obligatoire' : ''),
          champ,
        ]));
      }
      corps.replaceChildren(...blocs);
      majEnregistrer();
    };

    rendre();
    modale = ouvrirFeuille([
      enteteFeuille(`Colis ${unite.code}`, { fermer: () => modale && fermerFeuille(modale) }),
      corps,
      pied,
    ], { label: `Colis ${unite.code}`, fermable: true });
    modale.sheet.classList.add('co-feuille');
  }

  /** Titre de section : libellé à gauche, précision à droite. */
  function titreSection(libelle, precision = '') {
    return el('span', { className: 'co-titre' }, [
      el('span', { text: libelle }),
      precision ? el('span', { text: precision }) : null,
    ]);
  }

  /** Ligne à choix unique : rond coché à droite. */
  function ligneRadio(libelle, detail, coche, surClic) {
    return el('button', {
      type: 'button',
      className: `lv-row co-radio${coche ? ' is-choisi' : ''}`,
      attrs: { role: 'radio', 'aria-checked': String(coche) },
      on: { click: surClic },
    }, [
      el('span', { className: 'lv-grow' }, [
        el('span', { className: 'co-radio__lib', text: libelle }),
        detail ? el('span', { className: 'lv-sub co-radio__detail', text: detail }) : null,
      ]),
      el('span', { className: 'co-rondchoix', attrs: { 'aria-hidden': 'true' } }, [
        coche ? iconeLv('coche', { taille: 13, couleur: '#fff', epaisseur: 3.5 }) : null,
      ].filter(Boolean)),
    ]);
  }

  /** Ligne d'un colis de l'arrêt : code, contenu et poids, statut. */
  function ligneColis(unite, { ailleurs = false } = {}) {
    const barre = unite.statut === 'manquant' && !ailleurs;
    const detail = detailColis(unite);
    return el('button', {
      type: 'button',
      className: `lv-row co-colis${ailleurs ? ' is-ailleurs' : ''}`,
      on: { click: () => ouvrirFeuilleColis(unite) },
    }, [
      el('span', { className: 'lv-grow' }, [
        el('span', { className: `co-code co-bloc${barre ? ' lv-strike' : ''}`, text: unite.code }),
        detail ? el('span', { className: `lv-sub co-bloc${barre ? ' lv-strike' : ''}`, text: detail }) : null,
        unite.motif && !ailleurs
          ? el('span', { className: 'lv-sub co-bloc', text: unite.note ? `${unite.motif} · ${unite.note}` : unite.motif })
          : null,
      ]),
      ailleurs ? el('span', { className: 'lv-tag t-n', text: 'Autre camion' }) : tagColis(unite),
      iconeLv('chevron-droit', { taille: 13, couleur: '#8A8A8E' }),
    ]);
  }

  function blocColis() {
    const frag = document.createDocumentFragment();
    const colis = colisDuPoint();
    frag.append(el('button', {
      type: 'button',
      className: 'lv-pill k co-pill co-fixe',
      on: {
        click: async () => {
          await ouvrirScannerSerie({
            titre: 'Remettre les colis',
            compteur: () => `${colisDuPoint().filter((u) => u.statut === 'livre').length} sur ${colisDuPoint().length}`,
            surCode: surCodeColis,
          });
          dessiner();
        },
      },
    }, [iconeLv('scanner', { taille: 20, couleur: '#fff', epaisseur: 2 }), document.createTextNode('Scanner un colis')]));
    frag.append(titreSection('COLIS DE L’ARRÊT', `${colis.filter((u) => u.statut === 'livre').length} remis sur ${colis.length}`));
    const carte = el('div', { className: 'lv-card co-carte' });
    if (colis.length === 0 && colisAutreCamion().length === 0) {
      carte.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun colis annoncé. Scannez les colis remis.' })]));
    }
    for (const unite of colis) carte.append(ligneColis(unite));
    // Colis chargés dans un autre camion : visibles en gris, ni exigés ni comptés.
    for (const unite of colisAutreCamion()) carte.append(ligneColis(unite, { ailleurs: true }));
    frag.append(carte);
    const consigne = String(arret.informations ?? '').trim();
    if (consigne) {
      frag.append(el('div', { className: 'lv-card co-attention' }, [
        iconeLv('alerte', { taille: 20, couleur: '#7A4A00' }),
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'co-attention__titre', text: consigne }),
          el('div', { className: 'lv-sub', text: 'Consigne du destinataire' }),
        ]),
      ]));
    }
    return frag;
  }

  /** Modes de remise qui demandent un nom et une signature à la clôture. */
  function modeAvecSignature(code) {
    return (def.etapes || []).some((e) => (e.actions || []).some((a) => a.bloc === 'signature' && a.si?.valeurs?.includes(code)));
  }

  /** Libellé du champ de précision, selon le mode choisi. */
  function libellePrecision(etapeDef, action) {
    const mode = (etapeDef.actions || []).find((a) => a.bloc === 'choix');
    const valeur = mode ? reponseEtape(etapeDef.code)[mode.code]?.valeur : null;
    return {
      voisin: 'NOM DU VOISIN ET ÉTAGE', relais: 'NOM DU POINT RELAIS', lieu_sur: 'ENDROIT EXACT',
    }[valeur] ?? action.libelle;
  }

  /** Photo d'une remise avec colis : grande vignette, ou zone à remplir. */
  function blocPhotoColis(etapeDef, action) {
    const frag = document.createDocumentFragment();
    const mediaId = reponseEtape(etapeDef.code)[action.code]?.media_id ?? null;
    const media = trouverMedia(mediaId);
    const prendre = () => void capturerEtAssocierPhoto(etapeDef.code, action);
    if (!media) {
      if (!action.obligatoire) {
        frag.append(el('button', { type: 'button', className: 'co-ajout', on: { click: prendre } }, [
          iconeLv('camera', { taille: 19, couleur: '#1C1C1E' }),
          document.createTextNode('Ajouter une photo · facultatif'),
        ]));
        return frag;
      }
      frag.append(titreSection(action.libelle.toLocaleUpperCase('fr-FR'), 'Obligatoire'));
      frag.append(el('button', { type: 'button', className: 'co-photo co-photo--vide', on: { click: prendre } }, [
        iconeLv('camera', { taille: 30, couleur: '#3A3A3C', epaisseur: 1.9 }),
        document.createTextNode('Prendre la photo'),
      ]));
      return frag;
    }
    frag.append(titreSection(action.libelle.toLocaleUpperCase('fr-FR'), action.obligatoire ? 'Obligatoire' : ''));
    frag.append(vignetteColis(media, {
      libelle: action.libelle,
      surVoir: () => ouvrirVisionneuseOuCapture(etapeDef.code, action),
      surReprendre: prendre,
      surSupprimer: () => void supprimerPhotoEtape(etapeDef.code, action),
    }));
    const coords = formaterCoords(media.lat, media.lng);
    if (coords) frag.append(el('div', { className: 'lv-sub co-note', text: coords }));
    return frag;
  }

  function vignetteColis(media, { libelle, surVoir, surReprendre, surSupprimer }) {
    const url = mediasUrls.get(media.id) || media.blobUrl || null;
    if (!url) void chargerUrlMedia(media.id).then((loaded) => { if (loaded) dessiner(); });
    return el('div', { className: 'co-photo' }, [
      el('button', { type: 'button', className: 'co-photo__voir', attrs: { 'aria-label': `Voir la photo · ${libelle}` }, on: { click: surVoir } },
        url ? [el('img', { attrs: { src: url, alt: '', decoding: 'async' } })] : []),
      el('span', { className: 'co-photo__heure', text: `Prise à ${formaterHeure(media.pris_le)}${mediaEnAttente(media) ? ' · en attente' : ''}` }),
      el('button', { type: 'button', className: 'co-photo__reprendre', text: 'Reprendre', on: { click: surReprendre } }),
      el('button', { type: 'button', className: 'co-photo__suppr', attrs: { 'aria-label': `Supprimer la photo · ${libelle}` }, on: { click: surSupprimer } },
        [iconeLv('fermer', { taille: 13, couleur: '#1C1C1E' })]),
    ]);
  }

  /** Changer de mode efface les réponses et photos des actions devenues inapplicables. */
  async function choisirOption(etapeDef, action, code) {
    const rep = reponseEtape(etapeDef.code);
    if (rep[action.code]?.valeur === code) return;
    const essai = { ...liv.reponses, [etapeDef.code]: { ...rep, [action.code]: { valeur: code } } };
    const perimees = [];
    for (const e of def.etapes || []) {
      for (const a of e.actions || []) {
        const reponse = liv.reponses?.[e.code]?.[a.code];
        const rempli = reponse?.media_id || String(reponse?.texte ?? '').trim();
        if (a.si && rempli && !actionApplicable(a, essai)) perimees.push({ etape: e.code, action: a, reponse });
      }
    }
    if (perimees.length) {
      const oui = await confirmerAction({
        titre: 'Changer de mode ?',
        texte: 'Changer de mode efface la photo ou le nom déjà saisi.',
        labelConfirmer: 'Changer',
      });
      if (!oui) return;
    }
    rep[action.code] = { valeur: code };
    for (const perimee of perimees) {
      delete liv.reponses[perimee.etape][perimee.action.code];
      if (!perimee.reponse.media_id) continue;
      liv.medias = (liv.medias ?? []).filter((m) => m.id !== perimee.reponse.media_id);
      mediasUrls.delete(perimee.reponse.media_id);
      const modPhoto = await modulePhoto();
      await modPhoto?.supprimerPhotoLocale?.(perimee.reponse.media_id);
    }
    for (const e of def.etapes || []) invaliderSiModifiee(e.code);
    await sauverLivraisonLocale(liv);
    dessiner();
  }

  function blocPhoto(etapeDef, action) {
    const rep = reponseEtape(etapeDef.code);
    const mediaId = rep[action.code]?.media_id ?? null;
    const media = trouverMedia(mediaId);
    const url = media ? (mediasUrls.get(mediaId) || media.blobUrl || null) : null;
    if (media && !url) {
      void chargerUrlMedia(mediaId).then((loaded) => { if (loaded) dessiner(); });
    }
    return tuilePhoto({
      libelle: media ? action.libelle : `Prendre la photo · ${action.libelle}`,
      sousLibelle: !media && action.obligatoire ? 'Obligatoire pour valider l’étape' : '',
      media,
      src: url,
      heure: media ? [formaterHeure(media.pris_le), formaterCoords(media.lat, media.lng)].filter(Boolean).join(' · ') : '',
      enAttente: mediaEnAttente(media),
      vide: !media,
      grande: true,
      tailleIcone: 34,
      surClic: () => (media ? ouvrirVisionneuseOuCapture(etapeDef.code, action) : void capturerEtAssocierPhoto(etapeDef.code, action)),
      surSupprimer: media ? () => void supprimerPhotoEtape(etapeDef.code, action) : null,
    });
  }

  function construireEtapeBlocs(etapeDef) {
    const frag = document.createDocumentFragment();
    const rep = reponseEtape(etapeDef.code);
    for (const action of etapeDef.actions || []) {
      if (!actionApplicable(action, liv.reponses)) continue;
      if (action.bloc === 'scan_unites') {
        frag.append(blocColis());
      } else if (action.bloc === 'choix' && avecColis) {
        frag.append(titreSection(action.code === 'mode' ? 'À QUI REMETTEZ-VOUS ?' : action.libelle.toLocaleUpperCase('fr-FR')));
        frag.append(el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': action.libelle } },
          (action.options || []).map((option) => {
            const choisi = rep[action.code]?.valeur === option.code;
            const detail = option.detail ?? (choisi && modeAvecSignature(option.code) ? 'Nom et signature demandés' : null);
            return ligneRadio(option.libelle, detail, choisi, () => void choisirOption(etapeDef, action, option.code));
          })));
      } else if (action.bloc === 'choix') {
        frag.append(el('div', { className: 'lv-cap' }, [el('span', { text: action.libelle })]));
        frag.append(el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': action.libelle } },
          (action.options || []).map((option) => ligneRadio(
            option.libelle,
            option.detail ?? null,
            rep[action.code]?.valeur === option.code,
            () => void choisirOption(etapeDef, action, option.code),
          ))));
      } else if (action.bloc === 'texte') {
        const champ = el('input', { attrs: { type: 'text', maxlength: '120', 'aria-label': action.libelle } });
        champ.value = rep[action.code]?.texte ?? '';
        champ.addEventListener('input', () => {
          const texte = champ.value.trim().slice(0, 120);
          if (texte) rep[action.code] = { texte };
          else delete rep[action.code];
          invaliderSiModifiee(etapeDef.code);
          void sauverLivraisonLocale(liv);
          majBoutonsPied();
        });
        if (avecColis) {
          champ.className = 'co-champ';
          frag.append(el('label', { className: 'co-bloc' }, [
            titreSection(libellePrecision(etapeDef, action), action.obligatoire ? 'Obligatoire' : ''),
            champ,
          ]));
        } else {
          frag.append(el('div', { className: 'lv-cap' }, [el('span', { text: action.libelle })]));
          frag.append(el('label', { className: 'lv-field', style: { flex: 'none' } }, [champ]));
        }
      } else if (action.bloc === 'photo') {
        frag.append(avecColis ? blocPhotoColis(etapeDef, action) : blocPhoto(etapeDef, action));
      }
    }
    return frag;
  }

  /** Récapitulatif « COLIS » de la clôture. */
  function tableauColis() {
    const frag = document.createDocumentFragment();
    const colis = colisDuPoint();
    frag.append(titreSection('COLIS', 'Statut'));
    const carte = el('div', { className: 'lv-card co-carte' });
    for (const unite of colis) {
      carte.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-grow co-code', text: unite.code }), tagColis(unite)]));
    }
    carte.append(el('div', { className: 'lv-row co-total' }, [
      el('span', { className: 'lv-grow', text: 'Total remis' }),
      el('strong', { text: `${colis.filter((u) => u.statut === 'livre').length} sur ${colis.length}` }),
    ]));
    frag.append(carte);
    return frag;
  }

  /** Clôture avec colis : le mode de remise choisi, et « Modifier » pour revenir à l'étape. */
  function carteModeRemise() {
    for (const etape of def.etapes || []) {
      const action = (etape.actions || []).find((a) => a.bloc === 'choix');
      if (!action) continue;
      const valeur = liv.reponses?.[etape.code]?.[action.code]?.valeur;
      const option = (action.options || []).find((o) => o.code === valeur);
      if (!option) return null;
      const rep = liv.reponses[etape.code];
      const precision = (etape.actions || []).filter((a) => a.bloc === 'texte' && actionApplicable(a, liv.reponses))
        .map((a) => String(rep[a.code]?.texte ?? '').trim()).filter(Boolean).join(' · ');
      const photo = (etape.actions || []).filter((a) => a.bloc === 'photo')
        .map((a) => trouverMedia(rep[a.code]?.media_id)).find(Boolean);
      const sous = precision || [
        photo ? `Photo à ${formaterHeure(photo.pris_le)}` : null,
        modeAvecSignature(valeur) ? 'signature à l’étape suivante' : 'sans signature',
      ].filter(Boolean).join(' · ');
      return el('div', { className: 'lv-card co-carte co-mode' }, [
        el('span', { className: 'co-mode__ico' }, [iconeLv('colis', { taille: 22, couleur: '#fff' })]),
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'co-mode__nom', text: option.libelle }),
          el('div', { className: 'lv-sub', text: sous }),
        ]),
        el('button', {
          type: 'button',
          className: 'co-lien',
          text: 'Modifier',
          on: {
            click: () => {
              flushCommentaire?.();
              etapeAffichee = etape.code;
              liv.etape_affichee = etape.code;
              liv.etape_courante = etape.code;
              sousVueCloture = 'resume';
              void sauverLivraisonLocale(liv);
              dessiner();
            },
          },
        }),
      ]);
    }
    return null;
  }

  let btnPrincipalPied = null;

  function majBoutonsPied() {
    if (!btnPrincipalPied) return;
    const etapeDef = (def.etapes || []).find((e) => e.code === etapeAffichee);
    if (!etapeDef) return;
    if (etapeDef.regle === 'cloture') {
      if (sousVueCloture === 'signature') {
        const pret = Boolean(vueSignature?.obtenirNom()) && Boolean(vueSignature?.aSignature()) && !enValidationFinale;
        btnPrincipalPied.className = `lv-pill ${pret ? 'k' : 'off'}`;
        btnPrincipalPied.disabled = !pret;
      }
      return;
    }
    if (aucunColisRemis(etapeDef)) {
      btnPrincipalPied.className = 'lv-pill k';
      btnPrincipalPied.disabled = false;
      btnPrincipalPied.textContent = 'Aucun colis remis · déclarer un échec';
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
      btnPrincipalPied.textContent = libelleValidation(etapeDef, satisfaite);
    }
  }

  function libelleValidation(etapeDef, satisfaite) {
    if (!avecColis) return 'Valider l’étape';
    if ((etapeDef.actions || []).some((a) => a.bloc === 'choix')) return 'Valider la remise';
    if (!satisfaite) {
      const restants = colisDuPoint().filter((u) => u.statut === 'attendu' || u.statut === 'charge').length;
      if (restants > 0) return `${restants} colis à traiter`;
    }
    return 'Valider l’étape';
  }

  async function validerEtTerminer(etapeDef) {
    if (enValidationFinale || !vueSignature) return;
    const nom = vueSignature.obtenirNom();
    if (!nom || !vueSignature.aSignature()) return;
    enValidationFinale = true;
    majBoutonsPied();

    try {
      const pngBlob = await vueSignature.exporterPng();
      if (!pngBlob) {
        enValidationFinale = false;
        majBoutonsPied();
        return;
      }

      const maintenantIso = new Date().toISOString();
      const actTexte = (etapeDef.actions || []).find((a) => a.bloc === 'texte');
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
      if (action.bloc === 'signature' || action.bloc === 'texte') delete rep[action.code];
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
    if (avecColis) liv.unites = unitesPourEnvoi(tour, { lieuId: arret.placeId, arretId: arret.id });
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

    vueSignature?.detruire?.();
    vueSignature = null;
    if (feuille) fermerFeuille(feuille);

    const { markDone } = await import('../live-actions.js');
    await markDone(arret.id, { now: Date.parse(maintenantIso), verrouillee: true });
    show({ tone: 'success', icon: 'check', title: `Livraison terminée · ${nomDuPoint}`, duration: 3500 });
  }

  function dessiner() {
    vueSignature?.detruire?.();
    vueSignature = null;
    racine.replaceChildren();

    const etapeDef = (def.etapes || []).find((e) => e.code === etapeAffichee) ?? def.etapes?.[0];
    const tagArrivee = el('span', { className: 'lv-tag t-n', text: `Arrivé ${formaterHeure(liv.ouverte_le)}` });
    const entete = enteteFeuille(`Livraison · arrêt ${indexArret} sur ${totalArrets}`, { tag: tagArrivee, fermer: false });

    const etats = etatsEtapes(def, liv.etapes_validees);
    const barre = barreEtapes(def, etats, etapeAffichee, (code) => {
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
    if (avecColis) barre.classList.add('co-steps');
    const enRemise = etapeDef?.actions?.some((a) => a.bloc === 'choix');
    const corps = el('div', { className: 'lv-body' }, [
      avecColis
        ? enteteColis({
          numero: indexArret,
          nom: nomDuPoint,
          sous: [adresseDuPoint, libTypePoint, numeroPoint ? `N° ${numeroPoint}` : null].filter(Boolean).join(' · '),
          nombre: colisDuPoint().filter((u) => !enRemise || u.statut === 'livre').length,
        })
        : entetePoint({ numero: numeroPoint, type: arret.type, nom: nomDuPoint }, `${adresseDuPoint} · ${libTypePoint}`, { pastilles: { cagettes: cagettesDuPoint } }),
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
    if (!avecColis) corps.append(...aides);

    if (etapeDef) {
      if (etapeDef.regle === 'cloture') {
        if (sousVueCloture === 'signature') corps.append(construireEtapeSignature(etapeDef));
        else corps.append(construireEtapeResume(etapeDef));
      } else if (etapeDef.actions?.some((a) => ['scan_unites', 'choix', 'texte'].includes(a.bloc) || a.si)) {
        corps.append(construireEtapeBlocs(etapeDef));
      } else if (etapeDef.actions?.some((a) => a.bloc === 'saisie_produits')) {
        corps.append(construireEtapePerimes(etapeDef));
      } else if (etapeDef.actions?.some((a) => a.bloc === 'liste_bl_modifiable')) {
        corps.append(construireEtapeBl(etapeDef));
      } else {
        corps.append(construireEtapePhotoSeule(etapeDef));
      }
    }
    if (avecColis) corps.append(...aides);

    const pied = el('div', { className: 'lv-foot' });
    if (etapeDef?.regle === 'cloture') {
      if (sousVueCloture === 'signature') {
        btnPrincipalPied = el('button', {
          type: 'button',
          className: 'lv-pill off',
          text: 'Valider et terminer la livraison',
          on: { click: () => void validerEtTerminer(etapeDef) },
        });
        btnPrincipalPied.disabled = true;
        pied.append(btnPrincipalPied);
      } else {
        const actSig = (etapeDef.actions || []).find((a) => a.bloc === 'signature');
        const avecSignature = Boolean(actSig) && actionApplicable(actSig, liv.reponses);
        btnPrincipalPied = el('button', {
          type: 'button',
          className: 'lv-pill k',
          on: {
            click: () => {
              flushCommentaire?.();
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
          : [document.createTextNode('Terminer la livraison')]);
        pied.append(btnPrincipalPied);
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

      if (avecColis) pied.classList.add('co-pied-duo');

      btnPrincipalPied = el('button', {
        type: 'button',
        className: 'lv-pill off',
        text: 'Valider l’étape',
        on: {
          click: () => {
            if (aucunColisRemis(etapeDef)) {
              void declarerEchec();
              return;
            }
            if (!etapeSatisfaite(etapeDef.code)) return;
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

    if (avecColis) pied.querySelectorAll('.lv-pill').forEach((b) => b.classList.add('co-pill'));
    racine.append(entete, corps, pied);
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
  return true;
}
