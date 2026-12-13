// V1.4 — Écran « Envois » du chauffeur (indépendant de liveTour, alimenté par IndexedDB).

import { apiRequest } from '../api.js';
import { apresDeconnexion, getUtilisateur } from '../auth.js';
import { estEnLigne } from '../connectivite.js';
import { listTours } from '../history-store.js';
import { SCREENS, getState, setState } from '../state.js';
import { nombreEnAttente, synchroniser } from '../sync-queue.js';
import { sheetHeader } from '../ui/clarte.js';
import { clear, el } from '../ui/dom.js';
import { show } from '../ui/island.js';
import {
  etatFile,
  lireCompteurEnvois,
  lireJournalEnvois,
  renvoyerOperationRejetee,
  retirerOperationRejetee,
  traiterFileLivraison,
} from '../livraison/envoi.js';
import { ouvrirFeuilleLivraison } from '../livraison/feuille-livraison.js';
import { ouvrirVisionneuse } from '../livraison/photo.js';
import {
  etatStockage,
  lireConfig,
  lireMeta,
  listerChargements,
  listerLivraisons,
  listerOperations,
  listerToutesPhotos,
} from '../livraison/stockage.js';
import { badgeNumero, confirmerAction, iconeLv } from '../livraison/ui.js';

const VINGT_QUATRE_H_MS = 24 * 3600 * 1000;
const INTERVALLE_RAFRAICHISSEMENT_MS = 3000;
const SVG_NS = 'http://www.w3.org/2000/svg';

const LABELS_ACTIONS = {
  vitrine_avant: 'Vitrine avant',
  vitrine_apres: 'Vitrine après',
  vitrine: 'Vitrine',
  temperature_camion: 'Température camion',
  cagettes_chargees: 'Cagettes chargées',
  plaque: 'Plaque',
  signature: 'Signature',
  perimes: 'Périmés',
  produits: 'Produits',
  autre: 'Photo en plus',
};

let racineCourante = null;
let corpsCourant = null;
let minuterie = 0;
let ecouteursBranches = false;
let enRendu = false;
let relanceRendu = false;
let ouvertEnvoyes = false;
let ouvertTech = false;
let dernierDigest = '';
const cacheUrls = new Map(); // id -> { blob, url }

function appartientAUtilisateur(item, userId) {
  if (!userId) return true;
  if (item?.utilisateur_id === undefined || item?.utilisateur_id === null || item?.utilisateur_id === '') {
    return true;
  }
  return String(item.utilisateur_id) === String(userId);
}

function formaterHeureSec(iso, avecSecondes = false) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (!avecSecondes) return `${hh}:${mm}`;
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formaterDateCourte(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const jj = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${jj}/${mm}`;
}

function pluriel(n, singulier, plurielMot = `${singulier}s`) {
  return `${n} ${n > 1 ? plurielMot : singulier}`;
}

function iconeNuageGrise() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '48');
  svg.setAttribute('height', '48');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', '#8E8E93');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M7 18.5h10.5a3.5 3.5 0 0 0 .4-6.98A5.5 5.5 0 0 0 7.3 10.1 4.2 4.2 0 0 0 7 18.5z"/><path d="M12 16.5v-6M9.6 12.6 12 10.2l2.4 2.4"/>';
  return svg;
}

function iconeCamion() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', '#fff');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M2 7h11v9H2z"/><path d="M13 10h4l3 3v3h-7z"/><circle cx="6" cy="17.5" r="1.5"/><circle cx="17" cy="17.5" r="1.5"/>';
  return el('span', { className: 'lv-env-camion', attrs: { 'aria-hidden': 'true' } }, [svg]);
}

function libelleMedia(photo) {
  if (photo?.type === 'signature') return 'Signature';
  const etape = photo?.etape ? ` ${photo.etape}` : '';
  const act = LABELS_ACTIONS[photo?.action] || (photo?.action ? String(photo.action).replace(/_/g, ' ') : '');
  return act ? `Photo${etape} · ${act}` : `Photo${etape}`;
}

function decrireErreur({ code, status, estRejetee = false }) {
  const c = String(code || '').toUpperCase();
  const statusAbsent = status === undefined || status === null || status === '' || (estRejetee && Number(status) === 0 && c !== 'NETWORK_ERROR');
  const st = statusAbsent ? 0 : Number(status);

  if (c === 'UNAUTHENTICATED' || st === 401 || c === 'CSRF_INVALID' || (st === 403 && c.includes('CSRF'))) {
    return {
      texte: 'Votre session a expiré. Reconnectez-vous : rien n’est perdu, l’envoi reprendra.',
      action: 'reconnecter',
      codeAffiche: null,
    };
  }
  if (c === 'FORBIDDEN' || st === 403) {
    return {
      texte: 'Cet élément appartient à un autre compte ou à une tournée qui ne vous est plus affectée. Prévenez le bureau.',
      action: null,
      codeAffiche: null,
    };
  }
  if (c === 'MEDIA_NOT_FOUND') {
    return {
      texte: 'Le bureau n’a pas encore reçu la fiche de ce point : la photo attend.',
      action: 'reessayer',
      codeAffiche: null,
    };
  }
  if (c === 'OBLIGATIONS_MANQUANTES') {
    return {
      texte: 'Il manque une étape obligatoire sur ce point.',
      action: 'rouvrir',
      codeAffiche: null,
    };
  }
  if (c === 'FILE_TOO_LARGE' || c === 'INVALID_MIME' || c === 'INVALID_FILE' || st === 413) {
    return {
      texte: 'Photo illisible ou trop lourde. Reprenez la photo.',
      action: 'rouvrir',
      codeAffiche: null,
    };
  }
  if (c === 'RATE_LIMITED' || st === 429) {
    return {
      texte: 'Trop d’envois d’un coup, nouvel essai automatique.',
      action: null,
      codeAffiche: null,
    };
  }
  if (!statusAbsent && (c === 'NETWORK_ERROR' || st === 0)) {
    return {
      texte: 'Réseau trop faible, nouvel essai automatique.',
      action: null,
      codeAffiche: null,
    };
  }
  if (st >= 500 && st < 600) {
    return {
      texte: 'Le serveur ne répond pas, nouvel essai automatique.',
      action: null,
      codeAffiche: null,
    };
  }
  return {
    texte: 'Envoi refusé par le serveur.',
    action: null,
    codeAffiche: c || (st ? `HTTP ${st}` : null),
  };
}

function obtenirUrlMiniature(photo) {
  if (!photo?.id || !photo?.blob) return null;
  const existant = cacheUrls.get(photo.id);
  if (existant && existant.blob === photo.blob) return existant.url;
  if (existant) {
    try { URL.revokeObjectURL(existant.url); } catch {}
  }
  try {
    const blob = photo.blob instanceof Blob ? photo.blob : new Blob([photo.blob]);
    const url = URL.createObjectURL(blob);
    cacheUrls.set(photo.id, { blob: photo.blob, url });
    return url;
  } catch {
    return null;
  }
}

function purgerUrlsInutiles(idsActifs) {
  for (const [id, entree] of cacheUrls.entries()) {
    if (!idsActifs.has(id)) {
      try { URL.revokeObjectURL(entree.url); } catch {}
      cacheUrls.delete(id);
    }
  }
}

function libererToutesUrls() {
  for (const entree of cacheUrls.values()) {
    try { URL.revokeObjectURL(entree.url); } catch {}
  }
  cacheUrls.clear();
}

function estDansDernieres24h(iso, maintenant) {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && maintenant - ms < VINGT_QUATRE_H_MS;
}

function formaterLigneJournal(entry) {
  const heure = formaterHeureSec(entry?.at, true) || '--:--:--';
  const action = entry?.action || 'file';
  if (entry?.resultat === 'ok') return `${heure} · ${action} · ${entry?.detail || 'OK'}`;
  if (entry?.resultat === 'arret') return `${heure} · file arrêtée : ${entry?.detail || 'raison inconnue'}`;
  if (entry?.resultat === 'ignore') return `${heure} · ${action} · ignoré (${entry?.detail || ''})`;
  const infos = [entry?.status ? String(entry.status) : '', entry?.code || '', entry?.detail || '']
    .filter(Boolean)
    .join(' ');
  return `${heure} · ${action} · ${infos || 'erreur'}`;
}

function construireIndexLibellesProtocole(configLiv) {
  const parCle = new Map();
  const parCode = new Map();
  const protos = configLiv?.protocoles;
  if (!protos || typeof protos !== 'object') return { parCle, parCode };
  for (const proto of Object.values(protos)) {
    for (const etape of proto?.definition?.etapes || []) {
      for (const act of etape?.actions || []) {
        if (!act?.code) continue;
        const lib = act.libelle || LABELS_ACTIONS[act.code] || null;
        if (!lib) continue;
        if (etape.code) parCle.set(`${etape.code}:${act.code}`, lib);
        if (!parCode.has(act.code)) parCode.set(act.code, lib);
      }
    }
  }
  return { parCle, parCode };
}

function formaterManquantes(manquantes, indexProto) {
  if (!Array.isArray(manquantes) || manquantes.length === 0) return '';
  const labels = [];
  const vus = new Set();
  for (const m of manquantes) {
    const etape = String(m?.etape || '');
    const action = String(m?.action || '');
    if (!action) continue;
    let lib = indexProto.parCle.get(`${etape}:${action}`)
      || indexProto.parCode.get(action)
      || LABELS_ACTIONS[action]
      || (action === '_validation_etape' ? `validation étape ${etape || ''}`.trim() : action);
    lib = String(lib).trim();
    if (!lib) continue;
    const min = lib.charAt(0).toLowerCase() + lib.slice(1);
    if (!vus.has(min)) {
      vus.add(min);
      labels.push(min);
    }
  }
  return labels.length > 0 ? `Manque : ${labels.join(', ')}` : '';
}

async function construireDonnees() {
  const userId = getUtilisateur()?.id ? String(getUtilisateur().id) : null;
  const maintenant = Date.now();
  const state = getState();

  const [ops, toutesPhotos, livs, chs, opsRejeteesMeta, compteur, journal, evenements, toursHist, configLiv] = await Promise.all([
    listerOperations().catch(() => []),
    listerToutesPhotos().catch(() => []),
    listerLivraisons().catch(() => []),
    listerChargements().catch(() => []),
    lireMeta('operations_rejetees').catch(() => []),
    lireCompteurEnvois(),
    lireJournalEnvois(),
    nombreEnAttente().catch(() => 0),
    listTours({ limit: 30 }).catch(() => []),
    lireConfig().catch(() => null),
  ]);

  const opsUser = (Array.isArray(ops) ? ops : []).filter((o) => appartientAUtilisateur(o, userId));
  const photosUser = (Array.isArray(toutesPhotos) ? toutesPhotos : []).filter((p) => p && appartientAUtilisateur(p, userId));
  const opsRejetees = (Array.isArray(opsRejeteesMeta) ? opsRejeteesMeta : [])
    .map((o, idx) => (o && typeof o === 'object' ? { ...o, _idxRaw: idx } : null))
    .filter((o) => o && appartientAUtilisateur(o, userId));
  const indexProto = construireIndexLibellesProtocole(configLiv);
  const livsListe = Array.isArray(livs) ? livs : [];
  const chsListe = Array.isArray(chs) ? chs : [];

  const photosEnAttente = photosUser.filter((p) => p.envoye === false && p.rejetee !== true && p.blob);
  const photosRefusees = photosUser.filter((p) => p.rejetee === true);
  const photosEnvoyees24h = photosUser.filter((p) =>
    p.envoye === true
    && p.rejetee !== true
    && p.blob
    && estDansDernieres24h(p.envoye_le || p.pris_le, maintenant)
  );

  const toursConnues = new Map();
  const arretsConnus = new Map();
  const indexerTour = (t) => {
    if (!t?.id) return;
    toursConnues.set(t.id, t);
    for (const s of (t.stops || [])) {
      if (s?.id) arretsConnus.set(s.id, { stop: s, tour: t });
    }
  };
  for (const t of (Array.isArray(toursHist) ? toursHist : [])) indexerTour(t);
  if (state.tour) indexerTour(state.tour);
  if (state.liveTour) indexerTour(state.liveTour);

  const livParId = new Map();
  const livParArret = new Map();
  for (const l of livsListe) {
    if (l?.id) livParId.set(l.id, l);
    if (l?.arret_id) livParArret.set(l.arret_id, l);
  }
  const chParId = new Map();
  const chParTour = new Map();
  for (const c of chsListe) {
    if (c?.id) chParId.set(c.id, c);
    if (c?.tournee_id) chParTour.set(c.tournee_id, c);
  }

  const nomTournee = (tourId, dateRef = null) => {
    const t = tourId ? toursConnues.get(tourId) : null;
    if (t?.tourTypeName) return t.tourTypeName;
    const ref = t?.date || t?.startedAt || dateRef;
    const jjmm = formaterDateCourte(ref);
    return jjmm ? `Tournée du ${jjmm}` : `Tournée du ${formaterDateCourte(new Date().toISOString())}`;
  };

  const infoPointParLiv = (livId, arretId = null) => {
    const liv = (livId ? livParId.get(livId) : null) || (arretId ? livParArret.get(arretId) : null);
    const aid = liv?.arret_id || arretId;
    const refArret = aid ? arretsConnus.get(aid) : null;
    const stop = refArret?.stop || null;
    const tourId = liv?.tournee_id || refArret?.tour?.id || null;
    const nom = liv?.point_snapshot?.nom || stop?.nom || stop?.label || 'Point';
    const numero = liv?.point_snapshot?.numero ?? stop?.numero ?? null;
    const type = liv?.point_snapshot?.type ?? stop?.type ?? 'magasin';
    return {
      liv,
      arretId: aid,
      tourId,
      nom,
      point: { numero, type },
      stopCourant: state.liveTour?.status === 'in_progress'
        ? (state.liveTour?.stops?.find((s) => s.id === aid) || null)
        : null,
    };
  };

  const stFile = etatFile();
  const enLigne = estEnLigne();

  // Construction de la liste des problèmes.
  const problemes = [];
  if (stFile.blocage) {
    const msgBlocage = stFile.blocage.cle === 'sync_queue_bloquee'
      ? `La file attend ${stFile.blocage.raison.replace('encore en attente', 'qui ne partent pas')}.`
      : `La file s’est arrêtée ${stFile.blocage.count} fois de suite (${stFile.blocage.raison}).`;
    problemes.push({
      titre: 'File d’envoi bloquée',
      texte: msgBlocage,
      codeAffiche: null,
      derniereTentative: stFile.blocage.at,
      essais: stFile.blocage.count,
      action: 'reessayer',
      stopCourant: null,
    });
  }

  for (const opR of opsRejetees) {
    const err = opR.derniere_erreur || { code: opR.code, status: opR.status, message: opR.message, details: opR.details };
    const desc = decrireErreur({ ...err, estRejetee: true });
    const estCharg = opR.action === 'chargement.enregistrer';
    const infoPt = estCharg ? null : infoPointParLiv(opR.payload?.id, opR.payload?.arret_id);
    const cible = estCharg ? 'Chargement au dépôt' : infoPt.nom;
    const manquantes = opR.details?.manquantes || opR.derniere_erreur?.details?.manquantes || [];
    const manqueTexte = formaterManquantes(manquantes, indexProto);
    const estFicheRejetee = ['livraison.enregistrer', 'livraison.verrouiller', 'chargement.enregistrer'].includes(opR.action);
    const codeErr = String(err?.code || opR.code || '').toUpperCase();
    const actionPrincipale = codeErr === 'OBLIGATIONS_MANQUANTES'
      ? (infoPt?.stopCourant ? 'rouvrir' : 'renvoyer')
      : (estFicheRejetee ? 'renvoyer' : desc.action);
    problemes.push({
      titre: `Fiche livraison — ${cible}`,
      texte: desc.texte,
      manqueTexte,
      codeAffiche: desc.codeAffiche,
      derniereTentative: opR.derniere_tentative || opR.rejete_le || null,
      essais: Number(opR.essais) || 1,
      action: actionPrincipale,
      peutRetirer: estFicheRejetee,
      opRejetee: opR,
      stopCourant: infoPt?.stopCourant || null,
    });
  }

  for (const ph of photosRefusees) {
    const err = ph.derniere_erreur || { code: ph.rejet_code, status: 0, message: '' };
    const desc = decrireErreur(err);
    const infoPt = ph.livraison_id ? infoPointParLiv(ph.livraison_id) : null;
    const cible = ph.chargement_id ? 'Chargement au dépôt' : (infoPt?.nom || 'Point');
    problemes.push({
      titre: `${libelleMedia(ph)} — ${cible}`,
      texte: desc.texte,
      codeAffiche: desc.codeAffiche,
      derniereTentative: ph.derniere_tentative || null,
      essais: Number(ph.essais) || 1,
      action: desc.action,
      stopCourant: infoPt?.stopCourant || null,
    });
  }

  for (const op of opsUser) {
    const essais = Number(op.essais) || 0;
    if (essais < 3) continue;
    const desc = decrireErreur(op.derniere_erreur || {});
    const estCharg = op.action === 'chargement.enregistrer';
    const infoPt = estCharg ? null : infoPointParLiv(op.payload?.id, op.payload?.arret_id);
    const cible = estCharg ? 'Chargement au dépôt' : infoPt.nom;
    problemes.push({
      titre: `${estCharg ? 'Chargement' : 'Livraison'} — ${cible}`,
      texte: desc.texte,
      codeAffiche: desc.codeAffiche,
      derniereTentative: op.derniere_tentative || null,
      essais,
      action: desc.action,
      stopCourant: infoPt?.stopCourant || null,
    });
  }

  for (const ph of photosEnAttente) {
    const essais = Number(ph.essais) || 0;
    if (essais < 3) continue;
    const desc = decrireErreur(ph.derniere_erreur || {});
    const infoPt = ph.livraison_id ? infoPointParLiv(ph.livraison_id) : null;
    const cible = ph.chargement_id ? 'Chargement au dépôt' : (infoPt?.nom || 'Point');
    problemes.push({
      titre: `${libelleMedia(ph)} — ${cible}`,
      texte: desc.texte,
      codeAffiche: desc.codeAffiche,
      derniereTentative: ph.derniere_tentative || null,
      essais,
      action: desc.action,
      stopCourant: infoPt?.stopCourant || null,
    });
  }

  // Groupes EN ATTENTE (tournée -> chargement / points).
  const groupesAttenteMap = new Map();
  const assurerGroupeAttente = (tourId, dateRef) => {
    const cle = tourId || '_sans_tournee';
    if (!groupesAttenteMap.has(cle)) {
      groupesAttenteMap.set(cle, {
        tourId,
        nomTour: nomTournee(tourId, dateRef),
        chargement: null,
        points: new Map(),
      });
    }
    return groupesAttenteMap.get(cle);
  };
  const assurerChargementAttente = (grp, chId, dateRef) => {
    if (!grp.chargement) {
      grp.chargement = {
        estChargement: true,
        id: chId,
        nom: 'Chargement au dépôt',
        opsCount: 0,
        photos: [],
        aProbleme: false,
        dateRef,
      };
    }
    return grp.chargement;
  };
  const assurerPointAttente = (grp, clePoint, infoPt) => {
    if (!grp.points.has(clePoint)) {
      grp.points.set(clePoint, {
        estChargement: false,
        nom: infoPt.nom,
        point: infoPt.point,
        opsCount: 0,
        photos: [],
        signatures: 0,
        aProbleme: false,
      });
    }
    return grp.points.get(clePoint);
  };

  for (const op of opsUser) {
    const hasProb = (Number(op.essais) || 0) >= 3;
    if (op.action === 'chargement.enregistrer') {
      const tid = op.payload?.tournee_id || chParId.get(op.payload?.id)?.tournee_id || null;
      const grp = assurerGroupeAttente(tid, op.cree_le);
      const ch = assurerChargementAttente(grp, op.payload?.id || tid, op.cree_le);
      ch.opsCount += 1;
      if (hasProb) ch.aProbleme = true;
    } else if (op.action === 'livraison.enregistrer' || op.action === 'livraison.verrouiller') {
      const infoPt = infoPointParLiv(op.payload?.id, op.payload?.arret_id);
      const grp = assurerGroupeAttente(infoPt.tourId, op.cree_le);
      const clePt = infoPt.arretId || infoPt.liv?.id || op.payload?.id || String(op.op_id);
      const pt = assurerPointAttente(grp, clePt, infoPt);
      pt.opsCount += 1;
      if (hasProb) pt.aProbleme = true;
    } else {
      const grp = assurerGroupeAttente(null, op.cree_le);
      const pt = assurerPointAttente(grp, `autre_${op.op_id}`, {
        nom: op.action || 'Opération',
        point: { numero: '—', type: 'magasin' },
      });
      pt.opsCount += 1;
      if (hasProb) pt.aProbleme = true;
    }
  }

  const photosMiniaturesAttente = [...photosEnAttente, ...photosRefusees];
  for (const ph of photosMiniaturesAttente) {
    const hasProb = ph.rejetee === true || (Number(ph.essais) || 0) >= 3;
    if (ph.chargement_id) {
      const ch = chParId.get(ph.chargement_id);
      const grp = assurerGroupeAttente(ch?.tournee_id || null, ph.pris_le);
      const item = assurerChargementAttente(grp, ph.chargement_id, ph.pris_le);
      item.photos.push(ph);
      if (hasProb) item.aProbleme = true;
    } else {
      const infoPt = infoPointParLiv(ph.livraison_id);
      const grp = assurerGroupeAttente(infoPt.tourId, ph.pris_le);
      const clePt = infoPt.arretId || infoPt.liv?.id || ph.livraison_id || ph.id;
      const pt = assurerPointAttente(grp, clePt, infoPt);
      if (ph.type === 'signature') pt.signatures += 1;
      pt.photos.push(ph);
      if (hasProb) pt.aProbleme = true;
    }
  }

  // Groupes ENVOYÉS AUJOURD'HUI (photos gardées 24h).
  const groupesEnvoyesMap = new Map();
  for (const ph of photosEnvoyees24h) {
    let tid = null;
    let estCharg = false;
    let clePt = '';
    let infoPt = null;
    if (ph.chargement_id) {
      const ch = chParId.get(ph.chargement_id);
      tid = ch?.tournee_id || null;
      estCharg = true;
      clePt = `ch_${ph.chargement_id}`;
    } else {
      infoPt = infoPointParLiv(ph.livraison_id);
      tid = infoPt.tourId;
      clePt = `pt_${infoPt.arretId || infoPt.liv?.id || ph.livraison_id || ph.id}`;
    }
    const cleGrp = tid || '_sans_tournee';
    if (!groupesEnvoyesMap.has(cleGrp)) {
      groupesEnvoyesMap.set(cleGrp, {
        tourId: tid,
        nomTour: nomTournee(tid, ph.envoye_le || ph.pris_le),
        items: new Map(),
      });
    }
    const grp = groupesEnvoyesMap.get(cleGrp);
    if (!grp.items.has(clePt)) {
      grp.items.set(clePt, {
        estChargement: estCharg,
        nom: estCharg ? 'Chargement au dépôt' : infoPt.nom,
        point: estCharg ? null : infoPt.point,
        photos: [],
        signatures: 0,
      });
    }
    const item = grp.items.get(clePt);
    if (ph.type === 'signature') item.signatures += 1;
    item.photos.push(ph);
  }

  const idsPhotosActifs = new Set([
    ...photosMiniaturesAttente.map((p) => p.id),
    ...photosEnvoyees24h.map((p) => p.id),
  ]);
  purgerUrlsInutiles(idsPhotosActifs);

  const nbPhotosAttente = photosEnAttente.length;
  const nbOpsAttente = opsUser.length;
  const nbEvenements = Number(evenements) || 0;
  const nbEnAttenteTotal = nbPhotosAttente + nbOpsAttente + nbEvenements;
  const nbRefuses = opsRejetees.length + photosRefusees.length;
  const nbEnvoyes = compteur.operations + Math.max(compteur.photos, photosEnvoyees24h.length);
  const total24h = nbEnvoyes + nbEnAttenteTotal + nbRefuses;

  const dernierSucces = stFile.dernierSucces || compteur.dernierSucces || null;
  const journalLignes = (Array.isArray(journal) ? journal : []).slice(-30);

  const estVide = nbEnAttenteTotal === 0
    && nbRefuses === 0
    && problemes.length === 0
    && photosEnvoyees24h.length === 0
    && nbEnvoyes === 0
    && !dernierSucces;

  const stockageFragile = Boolean(etatStockage().fragile);

  const digest = JSON.stringify({
    stockageFragile,
    enLigne,
    enCours: stFile.enCours,
    nbPhotosAttente,
    nbOpsAttente,
    nbEvenements,
    nbRefuses,
    nbEnvoyes,
    dernierSucces,
    probs: problemes.map((p) => `${p.titre}|${p.texte}|${p.manqueTexte || ''}|${p.essais}|${p.derniereTentative}`),
    att: Array.from(groupesAttenteMap.entries()).map(([k, g]) => [
      k,
      g.chargement ? `${g.chargement.opsCount}:${g.chargement.photos.map((p) => `${p.id}-${p.essais || 0}`).join(',')}` : '',
      Array.from(g.points.entries()).map(([pk, pt]) => `${pk}:${pt.opsCount}:${pt.photos.map((p) => `${p.id}-${p.essais || 0}`).join(',')}`),
    ]),
    env: photosEnvoyees24h.map((p) => `${p.id}:${p.envoye_le}`),
    logLen: journalLignes.length,
    logLast: journalLignes[journalLignes.length - 1]?.at || '',
  });

  return {
    digest,
    stockageFragile,
    estVide,
    enLigne,
    enCours: stFile.enCours,
    nbPhotosAttente,
    nbOpsAttente,
    nbEvenements,
    nbEnAttenteTotal,
    nbRefuses,
    nbEnvoyes,
    total24h,
    dernierSucces,
    problemes,
    groupesAttente: Array.from(groupesAttenteMap.values()),
    groupesEnvoyes: Array.from(groupesEnvoyesMap.values()),
    photosEnvoyees24h,
    journalLignes,
  };
}

function construireCarteStockageFragile() {
  const rond = el('span', { className: 'lv-env-rond', style: { background: '#FF9500' }, text: '!' });
  return el('div', { className: 'lv-card lv-env-fragile' }, [
    el('div', { className: 'lv-row' }, [
      rond,
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'lv-ttl', text: 'Photos non protégées sur ce téléphone' }),
        el('div', {
          className: 'lv-sub',
          text: 'Navigation privée ou stockage plein : les photos sont perdues si vous fermez ou actualisez la page. Ouvrez l’application installée ou un onglet normal.',
        }),
      ]),
    ]),
  ]);
}

function construireCarteEtat(d) {
  const nbProbs = d.problemes.length;
  let couleur = '#34C759';
  let icone = iconeLv('coche', { taille: 18, couleur: '#fff', epaisseur: 2.8 });
  let titre = 'Tout est envoyé';
  let sous = 'Photos et informations reçues par le bureau';

  if (nbProbs > 0) {
    couleur = '#FF3B30';
    icone = document.createTextNode('!');
    titre = 'Envoi bloqué';
    sous = d.problemes[0].texte;
  } else if (!d.enLigne) {
    couleur = '#FF9500';
    icone = iconeLv('pause', { taille: 18, couleur: '#fff', epaisseur: 2.6 });
    titre = 'Hors ligne';
    sous = d.nbEnAttenteTotal > 0
      ? `${d.nbEnAttenteTotal} ${d.nbEnAttenteTotal > 1 ? 'éléments partiront' : 'élément partira'} dès le retour du réseau`
      : 'Aucun élément en attente';
  } else if (d.nbEnAttenteTotal > 0 || d.enCours) {
    couleur = '#0A84FF';
    icone = iconeLv('fleche-haut', { taille: 18, couleur: '#fff', epaisseur: 2.6 });
    icone.classList.add('lv-sync-arrow');
    titre = 'Envoi en cours…';
    const parts = [];
    if (d.nbPhotosAttente > 0) parts.push(pluriel(d.nbPhotosAttente, 'photo'));
    const infos = d.nbOpsAttente + d.nbEvenements;
    if (infos > 0) parts.push(pluriel(infos, 'information'));
    const totalReste = d.nbPhotosAttente + infos;
    sous = parts.length > 0
      ? `${parts.join(' · ')} ${totalReste > 1 ? 'restantes' : 'restante'}`
      : 'Envoi des derniers éléments…';
  }

  const rond = el('span', { className: 'lv-env-rond', style: { background: couleur } }, [icone]);
  const ligneHaut = el('div', { className: 'lv-row' }, [
    rond,
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'lv-ttl', text: titre }),
      el('div', { className: 'lv-sub', text: sous }),
    ]),
  ]);

  const pct = d.total24h > 0 ? Math.round((d.nbEnvoyes / d.total24h) * 100) : 100;
  const barreFill = el('i', { style: { width: `${Math.min(100, Math.max(0, pct))}%`, background: couleur } });
  const heureDernier = formaterHeureSec(d.dernierSucces);
  const texteDernier = heureDernier
    ? `Dernier envoi réussi : ${heureDernier}`
    : 'Aucun envoi aujourd’hui';

  const blocProg = el('div', { className: 'lv-env-prog' }, [
    el('div', { className: 'lv-env-bar' }, [barreFill]),
    el('div', { className: 'lv-env-meta', text: `${d.nbEnvoyes} sur ${d.total24h} envoyés` }),
    el('div', { className: 'lv-env-meta', text: texteDernier }),
  ]);

  return el('div', { className: 'lv-card' }, [ligneHaut, blocProg]);
}

function construireBoutonReessayer(d) {
  const desactive = !d.enLigne || d.enCours;
  return el('button', {
    type: 'button',
    className: `lv-pill ${desactive ? 'off' : 'k'} lv-env-retry`,
    text: d.enCours ? 'Envoi…' : 'Réessayer maintenant',
    attrs: { disabled: desactive },
    on: {
      click: async () => {
        if (!estEnLigne()) return;
        await synchroniser().catch(() => {});
        await traiterFileLivraison().catch(() => {});
        void rafraichirContenu(true);
      },
    },
  });
}

function construireSectionProblemes(problemes) {
  if (problemes.length === 0) return [];
  const noeuds = [
    el('div', { className: 'lv-cap lv-env-cap-err' }, [el('span', { text: 'PROBLÈMES' })]),
  ];

  for (const prob of problemes) {
    const corps = [
      el('div', { className: 'lv-env-prob__ttl', text: prob.titre }),
      el('div', { className: 'lv-env-prob__msg', text: prob.texte }),
    ];
    if (prob.manqueTexte) {
      corps.push(el('div', { className: 'lv-env-prob__manque', text: prob.manqueTexte }));
    }
    if (prob.codeAffiche) {
      corps.push(el('div', { className: 'lv-env-prob__code', text: `(${prob.codeAffiche})` }));
    }
    const infos = [];
    const heure = formaterHeureSec(prob.derniereTentative);
    if (heure) infos.push(`Dernier essai ${heure}`);
    if (prob.essais > 0) infos.push(pluriel(prob.essais, 'essai'));
    if (infos.length > 0) {
      corps.push(el('div', { className: 'lv-env-meta', text: infos.join(' · ') }));
    }

    const actionsBtns = [];
    if (prob.action === 'reessayer') {
      actionsBtns.push(el('button', {
        type: 'button',
        className: 'lv-pill w sm',
        text: 'Réessayer',
        on: {
          click: async () => {
            await synchroniser().catch(() => {});
            await traiterFileLivraison().catch(() => {});
            void rafraichirContenu(true);
          },
        },
      }));
    } else if (prob.action === 'rouvrir' && prob.stopCourant) {
      actionsBtns.push(el('button', {
        type: 'button',
        className: 'lv-pill w sm',
        text: 'Rouvrir le point',
        on: {
          click: () => {
            void ouvrirFeuilleLivraison(prob.stopCourant);
          },
        },
      }));
    } else if (prob.action === 'renvoyer' && prob.opRejetee) {
      actionsBtns.push(el('button', {
        type: 'button',
        className: 'lv-pill w sm',
        text: 'Renvoyer',
        on: {
          click: async () => {
            await renvoyerOperationRejetee(prob.opRejetee).catch(() => {});
            void rafraichirContenu(true);
          },
        },
      }));
    } else if (prob.action === 'reconnecter') {
      actionsBtns.push(el('button', {
        type: 'button',
        className: 'lv-pill w sm',
        text: 'Me reconnecter',
        on: {
          click: async () => {
            await apiRequest('auth.logout', {}).catch(() => {});
            apresDeconnexion();
          },
        },
      }));
    }

    if (prob.peutRetirer && prob.opRejetee) {
      actionsBtns.push(el('button', {
        type: 'button',
        className: 'lv-env-btn-retirer',
        text: 'Retirer',
        on: {
          click: async () => {
            const ok = await confirmerAction({
              titre: 'Retirer ce refus de la liste ?',
              texte: 'Les données déjà reçues par le bureau ne changent pas.',
              labelConfirmer: 'Retirer',
              labelAnnuler: 'Annuler',
              danger: true,
            });
            if (!ok) return;
            await retirerOperationRejetee(prob.opRejetee).catch(() => {});
            void rafraichirContenu(true);
          },
        },
      }));
    }

    if (actionsBtns.length > 0) {
      corps.push(el('div', { className: 'lv-env-prob__act' }, actionsBtns));
    }

    noeuds.push(el('div', { className: 'lv-card lv-env-prob' }, corps));
  }
  return noeuds;
}

function construirePastilleMiniature(photo, enCours, estEnvoyee) {
  if (estEnvoyee || photo.envoye === true) {
    const ic = iconeLv('coche', { taille: 10, couleur: '#fff', epaisseur: 3 });
    return el('span', { className: 'lv-env-thumb__badge', style: { background: '#34C759' } }, [ic]);
  }
  if (photo.rejetee === true) {
    return el('span', { className: 'lv-env-thumb__badge', style: { background: '#FF3B30' }, text: '!' });
  }
  if (enCours) {
    const ic = iconeLv('fleche-haut', { taille: 10, couleur: '#fff', epaisseur: 2.8 });
    ic.classList.add('lv-sync-arrow');
    return el('span', { className: 'lv-env-thumb__badge', style: { background: '#0A84FF' } }, [ic]);
  }
  const ic = iconeLv('pause', { taille: 10, couleur: '#fff', epaisseur: 2.8 });
  return el('span', { className: 'lv-env-thumb__badge', style: { background: '#FF9500' } }, [ic]);
}

function construireMiniatures(photos, titreCible, enCours, estEnvoyee = false) {
  if (!photos || photos.length === 0) return null;
  const rangee = el('div', { className: 'lv-env-thumbs' });
  for (const ph of photos) {
    const url = obtenirUrlMiniature(ph);
    if (!url) continue;
    const legende = `${libelleMedia(ph)} — ${titreCible}`;
    const btn = el('button', {
      type: 'button',
      className: 'lv-env-thumb',
      attrs: { 'aria-label': legende },
      on: {
        click: () => {
          ouvrirVisionneuse({ url, legende });
        },
      },
    }, [
      el('img', { attrs: { src: url, alt: legende } }),
      construirePastilleMiniature(ph, enCours, estEnvoyee),
    ]);
    rangee.append(btn);
  }
  return rangee.childElementCount > 0 ? rangee : null;
}

function iconeEtatLigne({ aProbleme, enCours, estEnvoyee }) {
  if (estEnvoyee) {
    return iconeLv('coche', { taille: 18, couleur: '#34C759', epaisseur: 2.6, ariaLabel: 'Envoyé' });
  }
  if (aProbleme) {
    return el('span', { className: 'lv-env-point-err', text: '!', attrs: { 'aria-label': 'Problème' } });
  }
  if (enCours) {
    const ic = iconeLv('fleche-haut', { taille: 18, couleur: '#0A84FF', epaisseur: 2.4, ariaLabel: 'Envoi en cours' });
    ic.classList.add('lv-sync-arrow');
    return ic;
  }
  return iconeLv('pause', { taille: 18, couleur: '#FF9500', epaisseur: 2.4, ariaLabel: 'En attente' });
}

function detailItem(item) {
  const nbPhotosSeules = item.photos.filter((p) => p.type !== 'signature').length;
  const parts = [];
  if (nbPhotosSeules > 0) parts.push(pluriel(nbPhotosSeules, 'photo'));
  if (item.opsCount > 0) parts.push(pluriel(item.opsCount, 'information'));
  if (item.signatures > 0) parts.push(pluriel(item.signatures, 'signature'));
  return parts.join(' · ');
}

function construireLigneGroupe(item, enCours, estEnvoyee = false) {
  const badge = item.estChargement ? iconeCamion() : badgeNumero(item.point);
  const det = detailItem(item);
  const lig = el('div', { className: 'lv-row' }, [
    badge,
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'lv-ttl', text: item.nom }),
      det ? el('div', { className: 'lv-sub', text: det }) : null,
    ]),
    iconeEtatLigne({ aProbleme: item.aProbleme, enCours, estEnvoyee }),
  ]);
  const miniatures = construireMiniatures(item.photos, item.nom, enCours, estEnvoyee);
  return el('div', { className: 'lv-card' }, [lig, miniatures]);
}

function construireSectionAttente(d) {
  if (d.groupesAttente.length === 0 && d.nbEvenements === 0) return [];
  const noeuds = [
    el('div', { className: 'lv-cap' }, [
      el('span', { text: 'EN ATTENTE' }),
      el('span', { text: String(d.nbEnAttenteTotal) }),
    ]),
  ];

  for (const grp of d.groupesAttente) {
    noeuds.push(el('div', { className: 'lv-env-grp', text: grp.nomTour }));
    if (grp.chargement) {
      noeuds.push(construireLigneGroupe(grp.chargement, d.enCours, false));
    }
    for (const pt of grp.points.values()) {
      noeuds.push(construireLigneGroupe(pt, d.enCours, false));
    }
  }

  if (d.nbEvenements > 0) {
    const ic = d.enCours
      ? iconeLv('fleche-haut', { taille: 18, couleur: '#0A84FF', epaisseur: 2.4 })
      : iconeLv('pause', { taille: 18, couleur: '#FF9500', epaisseur: 2.4 });
    if (d.enCours) ic.classList.add('lv-sync-arrow');
    noeuds.push(el('div', { className: 'lv-card' }, [
      el('div', { className: 'lv-row' }, [
        el('div', { className: 'lv-grow' }, [
          el('div', {
            className: 'lv-ttl',
            text: `${d.nbEvenements} mise${d.nbEvenements > 1 ? 's' : ''} à jour de tournée en attente`,
          }),
        ]),
        ic,
      ]),
    ]));
  }
  return noeuds;
}

function construireAccordeon({ titre, aside = '', ouvert, surBasculer, contenu }) {
  const carte = el('div', { className: `lv-card lv-env-acc${ouvert ? ' is-open' : ''}` });
  const chev = el('span', { className: 'lv-env-acc__chev', attrs: { 'aria-hidden': 'true' } }, [
    iconeLv('chevron-droit', { taille: 14, couleur: '#8E8E93', epaisseur: 2.4 }),
  ]);
  const corps = el('div', { className: 'lv-env-acc__corps', attrs: { hidden: !ouvert } }, contenu);
  const btn = el('button', {
    type: 'button',
    className: 'lv-env-acc__btn',
    attrs: { 'aria-expanded': String(ouvert) },
    on: {
      click: () => {
        const next = surBasculer();
        carte.classList.toggle('is-open', next);
        btn.setAttribute('aria-expanded', String(next));
        corps.hidden = !next;
      },
    },
  }, [
    el('span', { text: titre }),
    el('span', { className: 'lv-env-acc__right' }, [
      aside ? el('span', { text: aside }) : null,
      chev,
    ]),
  ]);
  carte.append(btn, corps);
  return carte;
}

function construireSectionEnvoyes(d) {
  if (d.groupesEnvoyes.length === 0) return null;
  const contenu = [];
  for (const grp of d.groupesEnvoyes) {
    contenu.push(el('div', { className: 'lv-env-grp', text: grp.nomTour }));
    for (const item of grp.items.values()) {
      contenu.push(construireLigneGroupe(item, false, true));
    }
  }
  return construireAccordeon({
    titre: 'Envoyés aujourd’hui',
    aside: String(d.photosEnvoyees24h.length),
    ouvert: ouvertEnvoyes,
    surBasculer: () => {
      ouvertEnvoyes = !ouvertEnvoyes;
      return ouvertEnvoyes;
    },
    contenu,
  });
}

function construireAccordeonTechnique(lignes) {
  const textes = lignes.map(formaterLigneJournal);
  const btnCopier = el('button', {
    type: 'button',
    className: 'lv-link',
    text: 'Copier',
    on: {
      click: async () => {
        const contenu = textes.length > 0 ? textes.join('\n') : 'Aucune ligne.';
        try {
          await navigator.clipboard?.writeText?.(contenu);
          show({ icon: 'check', title: 'Journal copié', duration: 2000 });
        } catch {
          show({ icon: 'warning', title: 'Copie impossible sur ce navigateur', duration: 2500 });
        }
      },
    },
  });
  const liste = textes.length > 0
    ? textes.map((t) => el('div', { className: 'lv-mono', text: t }))
    : [el('div', { className: 'lv-mono', text: 'Aucune activité enregistrée.' })];

  return construireAccordeon({
    titre: 'Détails techniques',
    aside: textes.length > 0 ? String(textes.length) : '',
    ouvert: ouvertTech,
    surBasculer: () => {
      ouvertTech = !ouvertTech;
      return ouvertTech;
    },
    contenu: [
      el('div', { className: 'lv-env-tech-head' }, [btnCopier]),
      el('div', { className: 'lv-env-logs' }, liste),
    ],
  });
}

async function rafraichirContenu(forcer = false) {
  if (!racineCourante || !corpsCourant || racineCourante.hidden || getState().screen !== SCREENS.ENVOIS) {
    return;
  }
  if (enRendu) {
    relanceRendu = true;
    return;
  }
  enRendu = true;
  try {
    const d = await construireDonnees();
    if (!racineCourante || racineCourante.hidden || getState().screen !== SCREENS.ENVOIS) return;
    if (!forcer && d.digest === dernierDigest) return;
    dernierDigest = d.digest;

    const sheet = racineCourante.querySelector('.sheet');
    const scrollSheet = sheet ? sheet.scrollTop : 0;
    const scrollCorps = corpsCourant.scrollTop;

    const fragments = [];
    if (d.stockageFragile) {
      fragments.push(construireCarteStockageFragile());
    }
    if (d.estVide) {
      fragments.push(el('div', { className: 'lv-env-empty' }, [
        iconeNuageGrise(),
        el('div', { className: 'lv-env-empty__ttl', text: 'Rien à envoyer' }),
        el('div', { className: 'lv-env-empty__sub', text: 'Les photos et les fiches de vos livraisons apparaîtront ici.' }),
      ]));
      if (d.journalLignes.length > 0) {
        fragments.push(construireAccordeonTechnique(d.journalLignes));
      }
    } else {
      fragments.push(construireCarteEtat(d));
      fragments.push(construireBoutonReessayer(d));
      fragments.push(...construireSectionProblemes(d.problemes));
      fragments.push(...construireSectionAttente(d));
      const accEnvoyes = construireSectionEnvoyes(d);
      if (accEnvoyes) fragments.push(accEnvoyes);
      fragments.push(construireAccordeonTechnique(d.journalLignes));
    }

    corpsCourant.replaceChildren(...fragments);
    if (sheet) sheet.scrollTop = scrollSheet;
    corpsCourant.scrollTop = scrollCorps;
  } finally {
    enRendu = false;
    if (relanceRendu) {
      relanceRendu = false;
      void rafraichirContenu(true);
    }
  }
}

function surEvenementSync() {
  if (!racineCourante || racineCourante.hidden || getState().screen !== SCREENS.ENVOIS) {
    arreterSurveillance();
    return;
  }
  void rafraichirContenu(true);
}

function demarrerSurveillance() {
  if (!minuterie) {
    minuterie = window.setInterval(() => {
      if (!racineCourante || racineCourante.hidden || getState().screen !== SCREENS.ENVOIS) {
        arreterSurveillance();
        return;
      }
      void rafraichirContenu(false);
    }, INTERVALLE_RAFRAICHISSEMENT_MS);
  }
  if (!ecouteursBranches) {
    ecouteursBranches = true;
    window.addEventListener('pl-livraison-sync', surEvenementSync);
    window.addEventListener('pl-sync', surEvenementSync);
  }
}

function arreterSurveillance() {
  if (minuterie) {
    window.clearInterval(minuterie);
    minuterie = 0;
  }
  if (ecouteursBranches) {
    ecouteursBranches = false;
    window.removeEventListener('pl-livraison-sync', surEvenementSync);
    window.removeEventListener('pl-sync', surEvenementSync);
  }
  dernierDigest = '';
  libererToutesUrls();
}

/** Rendu de l'écran « Envois » du chauffeur. */
export function renderEnvois(racine) {
  racineCourante = racine;
  if (!racine.querySelector('.lv-env-shell')) {
    clear(racine);
    const header = sheetHeader({
      title: 'Envois',
      onClose: () => {
        arreterSurveillance();
        setState({ screen: SCREENS.HOME });
      },
    });
    const corps = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush lv-body lv-env-body' });
    const sheet = el('section', {
      className: 'sheet pl-sheet lv-env-shell',
      attrs: { 'aria-label': 'Envois' },
    }, [header, corps]);
    racine.append(sheet);
    corpsCourant = corps;
  } else {
    corpsCourant = racine.querySelector('.lv-env-body');
  }

  demarrerSurveillance();
  void rafraichirContenu(true);
}
