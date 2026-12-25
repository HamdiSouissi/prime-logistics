// Consultation des fiches de livraison : mobile (§10.2), bureau 720 px et export PDF (§10.3).

import { boutonLettreVoiture } from '../lettre-voiture.js';
import { ouvrirDeplacementPoints } from '../ui/deplacer-points.js';
import { el } from '../ui/dom.js';
import { rendreFenetreLibre } from '../ui/fenetre-libre.js';
import { apiRequest } from '../api.js';
import { estEnLigne } from '../connectivite.js';
import { SCREENS, getState } from '../state.js';
import { marquerFicheVue } from '../ui/alertes-vues.js';
import { show } from '../ui/island.js';
import {
  badgeNumero,
  enteteFeuille,
  entetePoint,
  fermerFeuille,
  formaterHeure,
  iconeLv,
  ouvrirFeuille,
  tuilePhoto, enteteColis,
} from './ui.js';
import { libelleActivite } from '../activite-config.js';
import { motifCourt, totauxLivraison } from './moteur.js';
import { actionApplicable } from './regles.js';
import { bloc, utiliseBloc } from './blocs/index.js';
import { tableauConsignes } from './blocs/compteur_liste.js';
import { formaterDuree } from './blocs/attente.js';
import { formaterMesure, depasse } from './blocs/mesure.js';
import { listeReserves, reservesDe } from './blocs/reserves.js';
import { codeCourt } from './sscc.js';
import { nomCourtPrenomInit } from './blocs/pdf.js';
import { dateLocaleIso } from '../ui/format.js';
import { accord, activiteCourante, aEnseigne, estSensCollecte, estUniteFaite, libelleTypePoint, titreUnite, uniteActivite, motUnite } from '../activite-config.js';
import { extraireDefautsParUnite } from './code-collecte.js';
import { mediaSignature } from './blocs/signature.js';
import { zonesDe } from './zones.js';
import { encadreSignalement } from './signalements.js';

/** Activité de la tournée consultée ; les tournées d'avant 1.7.0.1 sans activité suivent l'actuelle. */
const activiteDeLaFiche = (fiche) => fiche.tournee?.activite_def ?? activiteCourante();

/** Extrait un texte d'une valeur d'échec pouvant être une chaîne ou un objet { valeur / texte } renvoyé par le serveur. */
function texteEchec(valeur) {
  if (typeof valeur === 'string') return valeur.trim();
  if (valeur && typeof valeur === 'object') {
    const v = valeur.valeur ?? valeur.texte ?? '';
    return typeof v === 'string' ? v.trim() : '';
  }
  return '';
}

function infosEchec(arret, liv) {
  return {
    motif: texteEchec(arret?.motif_echec) || texteEchec(liv?.reponses?._echec?.motif),
    note: texteEchec(arret?.note) || texteEchec(liv?.reponses?._echec?.note),
  };
}

function construireCarteEchec(arret, liv, classe = 'lv-card') {
  const { motif, note } = infosEchec(arret, liv);
  return el('div', { className: classe }, [
    el('div', { className: 'lv-row' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'lv-ttl', text: `Motif : ${motif || 'Échec'}` }),
        note ? el('div', { className: 'lv-sub', text: note }) : null,
      ]),
    ]),
  ]);
}

/** « 3 cagettes » : quantité chargée pour le point, dans l'unité de l'activité de la tournée. */
function texteQuantite(fiche, nombre) {
  const unite = uniteActivite(activiteDeLaFiche(fiche));
  return `${nombre} ${nombre > 1 ? unite.pluriel : unite.singulier}`;
}

let fenetreBureauActive = null;
const urlsBlobsFiches = [];

function viderUrlsBlobs() {
  while (urlsBlobsFiches.length > 0) {
    try { URL.revokeObjectURL(urlsBlobsFiches.pop()); } catch {}
  }
}

export function fermerFicheBureau() {
  for (const p of document.querySelectorAll('.lg-fiche-reduite')) p.remove();
  if (fenetreBureauActive) {
    fenetreBureauActive._detruireFenetreLibre?.();
    const cb = fenetreBureauActive._surFermer;
    fenetreBureauActive.remove();
    fenetreBureauActive = null;
    if (typeof cb === 'function') cb();
  }
  viderUrlsBlobs();
}

function estBureau() {
  return document.body.classList.contains('role-bureau') && Boolean(document.getElementById('bureau-root'));
}

function formaterJourCourt(dateIso) {
  if (!dateIso) return '';
  const d = new Date(dateIso.includes('T') ? dateIso : `${dateIso.replace(' ', 'T')}`);
  if (Number.isNaN(d.getTime())) return '';
  const txt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

function dureeMinutes(debutIso, finIso) {
  if (!debutIso || !finIso) return null;
  const t1 = Date.parse(String(debutIso).replace(' ', 'T'));
  const t2 = Date.parse(String(finIso).replace(' ', 'T'));
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
  return Math.max(0, Math.round((t2 - t1) / 60000));
}

async function ouvrirVisionneuseFiche(src, titre) {
  if (!src) return;
  const mod = await import('./photo.js').catch(() => null);
  mod?.ouvrirVisionneuse?.({ url: src, legende: titre, peutReprendre: false });
}

async function resoudreSrcMedia(media, blobsLocaux) {
  if (!media) return null;
  if (media.recu) {
    return `api/?action=medias.get&id=${encodeURIComponent(media.id)}`;
  }
  const local = blobsLocaux.get(media.id);
  if (local?.blob) {
    const u = URL.createObjectURL(local.blob);
    urlsBlobsFiches.push(u);
    return u;
  }
  return null;
}

function estAuDelaConservation(dateIso, conservationJ = 90) {
  if (!dateIso) return false;
  const ms = Date.parse(dateIso);
  if (!Number.isFinite(ms)) return false;
  const jours = Math.max(1, Number(conservationJ) || 90);
  return (Date.now() - ms) > jours * 86400 * 1000;
}

function numeroArret(arret) {
  const p = Number(arret?.position);
  return Number.isFinite(p) ? String(p + 1) : '';
}

/**
 * Reconstruit une liste ordonnée des tuiles photos attendues selon le protocole + médias reçus/purgés.
 */
async function preparerTuilesPhotos(def, reponses, medias, blobsLocaux, { modeChargement = false, estValideOuVerrouillee = false, conservationJ = 90, dateRef = null, separerLibres = false } = {}) {
  const tuiles = [];
  const tuilesLibres = [];
  const parId = new Map((medias || []).map((m) => [m.id, m]));
  const parAction = new Map((medias || []).map((m) => [`${m.etape}:${m.action}`, m]));
  const etapes = def?.etapes || [];

  const libellesChargement = {
    photo_temp_camion: 'Camion',
    photo_cagettes: 'Cagettes',
    photo_plaque: 'Plaque',
    photo_thermometre: 'Thermomètre',
    photo_arrimage: 'Arrimage',
  };

  if (etapes.length > 0) {
    for (const etape of etapes) {
      for (const action of etape.actions || []) {
        if (action.bloc !== 'photo') continue;
        const rep = reponses?.[etape.code]?.[action.code] || null;
        const mediaId = rep?.media_id || null;
        const media = (mediaId && parId.get(mediaId)) || parAction.get(`${etape.code}:${action.code}`) || null;
        if (!media && !mediaId) continue;

        const libBase = modeChargement
          ? (libellesChargement[action.code] || action.libelle_fiche || action.libelle_court || action.libelle)
          : `${etape.code} · ${action.libelle_fiche || action.libelle_court || action.libelle}`;

        if (!media && mediaId && estValideOuVerrouillee && estAuDelaConservation(dateRef, conservationJ)) {
          tuiles.push({ purgee: true, conservationJ, libelle: libBase });
          continue;
        }
        const src = await resoudreSrcMedia(media, blobsLocaux);
        tuiles.push({
          purgee: false,
          enAttente: !src,
          src,
          media,
          temperature: rep?.temperature ?? media?.temperature ?? null,
          heure: media?.pris_le ? formaterHeure(media.pris_le) : '',
          libelle: libBase,
        });
      }
      const libresIds = reponses?.[etape.code]?._photos_libres?.media_ids;
      if (Array.isArray(libresIds)) {
        for (const mediaId of libresIds) {
          const media = (mediaId && parId.get(mediaId)) || null;
          if (!media && !mediaId) continue;
          const libBase = separerLibres
            ? `Photo en plus · étape ${etape.code}`
            : `${etape.code} · Photo en plus`;
          const cible = separerLibres ? tuilesLibres : tuiles;
          if (!media && mediaId && estValideOuVerrouillee && estAuDelaConservation(dateRef, conservationJ)) {
            cible.push({ purgee: true, conservationJ, libelle: libBase });
            continue;
          }
          const src = await resoudreSrcMedia(media, blobsLocaux);
          cible.push({
            purgee: false,
            enAttente: !src,
            src,
            media,
            temperature: null,
            heure: media?.pris_le ? formaterHeure(media.pris_le) : '',
            libelle: libBase,
          });
        }
      }
    }
  } else {
    for (const m of medias || []) {
      if (m.type === 'signature') continue;
      const src = await resoudreSrcMedia(m, blobsLocaux);
      const libBase = modeChargement
        ? (libellesChargement[m.action] || m.action)
        : `${m.etape} · ${m.action}`;
      tuiles.push({
        purgee: false,
        enAttente: !src,
        src,
        media: m,
        temperature: m.temperature ?? null,
        heure: m.pris_le ? formaterHeure(m.pris_le) : '',
        libelle: libBase,
      });
    }
  }
  return separerLibres ? [...tuiles, ...tuilesLibres] : tuiles;
}

function creerTuileDom(item, { ratio = '4/3', tempTop = '22%', tempSize = '15px' } = {}) {
  if (item.purgee) {
    const t = el('div', {
      className: 'lv-shot purged',
      text: `Photo supprimée (conservation ${item.conservationJ} jours)`,
    });
    t.style.aspectRatio = ratio;
    return t;
  }
  if (item.enAttente) {
    const ico = iconeLv('fleche-haut', { taille: 12, couleur: '#fff', epaisseur: 2.4 });
    ico.classList.add('lv-sync-arrow');
    const msg = el('span', { className: 'lv-sub' }, [ico, document.createTextNode('Envoi en cours…')]);
    msg.style.cssText = 'color:#fff;font-size:11px;margin-bottom:2px;display:inline-flex;align-items:center;gap:4px';
    const titre = el('span', { text: item.libelle });
    const t = el('div', { className: 'lv-shot' }, [msg, titre]);
    t.style.aspectRatio = ratio;
    t.style.cursor = 'default';
    return t;
  }
  const tuile = tuilePhoto({
    libelle: item.libelle,
    media: item.media,
    src: item.src,
    temperature: item.temperature,
    heure: item.heure,
    enAttente: false,
    vide: false,
    surClic: () => void ouvrirVisionneuseFiche(item.src, `${item.libelle}${item.heure ? ` · ${item.heure}` : ''}`),
  });
  tuile.style.aspectRatio = ratio;
  const big = tuile.querySelector('.big');
  if (big) {
    big.style.fontSize = tempSize;
    big.style.top = tempTop;
  }
  return tuile;
}

function construireStatutTag(livraison, arret, { avecHeure = false } = {}) {
  const statutLiv = livraison?.statut || (arret?.statut === 'echec' ? 'echec' : null);
  if (statutLiv === 'echec' || arret?.statut === 'echec') {
    return el('span', { className: 'lv-tag t-r', text: 'Échec' });
  }
  if (statutLiv === 'verrouillee') {
    const h = avecHeure && livraison?.verrouille_le ? ` ${formaterHeure(livraison.verrouille_le)}` : '';
    return el('span', { className: 'lv-tag t-g' }, [
      iconeLv('cadenas', { taille: 11, stroke: '#1E6B32' }),
      document.createTextNode(`Verrouillée${h}`),
    ]);
  }
  if (statutLiv === 'en_cours') {
    return el('span', { className: 'lv-tag t-o', text: `En cours · étape ${livraison?.etape_courante || 'A'}` });
  }
  return el('span', { className: 'lv-tag t-n', text: 'Livraison' });
}

function aTableauPerimes(fiche) {
  if (fiche.point?.type === 'boutique') return false;
  const etapes = fiche.livraison?.definition?.etapes || [];
  for (const e of etapes) {
    for (const a of e.actions || []) {
      if (a.bloc === 'resume' && Array.isArray(a.tableaux)) {
        return a.tableaux.includes('perimes');
      }
    }
  }
  return fiche.point?.type !== 'boutique';
}

function construireCarteStats(lignes, inclutPerimes) {
  const tot = totauxLivraison(lignes);
  const bLiv = el('b', { text: String(tot.totalBlLivre) });
  bLiv.style.color = '#1E6B32';
  const blocLiv = el('div', {}, [el('small', { text: 'Produits livrés' }), bLiv]);

  if (!inclutPerimes) {
    const stats = el('div', { className: 'lv-stats' }, [blocLiv]);
    stats.style.gridTemplateColumns = '1fr';
    return stats;
  }
  const bPer = el('b', { text: String(tot.totalPerimes) });
  bPer.style.color = '#A4262C';
  return el('div', { className: 'lv-stats c2' }, [
    el('div', {}, [el('small', { text: 'Périmés retirés' }), bPer]),
    blocLiv,
  ]);
}

function extraireCommentaire(liv) {
  const reponses = liv?.reponses;
  if (!reponses || typeof reponses !== 'object') return '';
  for (const rep of Object.values(reponses)) {
    const txt = rep?._commentaire?.texte;
    if (typeof txt === 'string' && txt.trim() !== '') return txt.trim();
  }
  return '';
}

function construireBlocCommentaire(liv) {
  const texte = extraireCommentaire(liv);
  if (!texte) return null;
  const frag = document.createDocumentFragment();
  frag.append(el('div', { className: 'lv-cap' }, [el('span', { text: 'COMMENTAIRE DU CHAUFFEUR' })]));
  const ligne = el('div', { className: 'lv-row', text: texte });
  ligne.style.cssText = 'font-size:14px;white-space:pre-wrap;min-height:0;padding:10px 12px';
  frag.append(el('div', { className: 'lv-card' }, [ligne]));
  return frag;
}

/** V1.7.0.6 : fiche par étapes (déroulé personnalisé, S13). */
function estFicheEtapes(fiche) {
  return fiche?.livraison?.definition?.fiche === 'etapes';
}

/** V1.7.0.1 : fiche d'une remise de colis (tableau des colis à la place du BL). */
function estFicheColis(fiche) {
  if (estFicheEtapes(fiche)) return false;
  // Fiche des colis : liée au bloc de scan, pas au style « cartes » que d'autres activités partagent.
  if (utiliseBloc(fiche.livraison?.definition, 'scan_unites')) return true;
  return Boolean(fiche.unites?.length) && !(fiche.livraison?.lignes ?? []).length;
}

/** Mode de remise, précision et absence de signature, lus dans la définition enregistrée avec la livraison. */
function remiseColis(liv) {
  const resultat = { mode: '', precision: '', sansSignature: false };
  for (const etape of liv?.definition?.etapes ?? []) {
    for (const action of etape.actions ?? []) {
      Object.assign(resultat, bloc(action.bloc).fiche?.(action, { liv, etape }, 'remise') ?? {});
    }
  }
  return resultat;
}

const texteSansSignature = (mode) => `Déposé sans signature${mode ? ` · ${mode}` : ''}`;

/** Carte de signature de la fiche, rendue par le bloc « signature ». */
async function construireBlocSignature(fiche, blobsLocaux, format) {
  if (!fiche.livraison) return null;
  return bloc('signature').fiche(null, {
    fiche, blobsLocaux, format, resoudreSrcMedia, estAuDelaConservation, remise: remiseColis(fiche.livraison),
  }, 'carte');
}

/** Tableaux en lecture de la fiche téléphone, chaque bloc apportant le sien. */
function construireTableauxResumeLecture(lignes, inclutPerimes, aPrepa) {
  const wrap = el('div', {});
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:12px';
  const donnees = { lignes, aPrepa };
  if (inclutPerimes) wrap.append(bloc('saisie_produits').fiche(null, donnees, 'telephone'));
  wrap.append(bloc('liste_bl_modifiable').fiche(null, donnees, 'telephone'));
  return wrap;
}

/** V1.7.0.2 — Fiche d'une activité à mesures ou à consignes : liée aux blocs, pas à l'activité. */
function estFicheControle(fiche) {
  if (estFicheEtapes(fiche)) return false;
  const def = fiche.livraison?.definition;
  return utiliseBloc(def, 'mesure') || utiliseBloc(def, 'compteur_liste');
}

/**
 * V1.7.0.6 — Construit les sections par étape (S13) : dans l'ordre, photos, réponses, puis signature.
 * Utilisé à l'identique sur mobile, bureau et PDF. Respecte visible_fiche, conditions « si » et definition.mots.
 */
async function construireSectionsEtapes(fiche, blobsLocaux, { pourPdf = false } = {}) {
  const liv = fiche.livraison;
  const def = liv?.definition;
  const mots = def?.mots ?? null;
  const frag = document.createDocumentFragment();
  if (!def?.etapes?.length) return frag;

  const textesDeChoix = new Map();
  const textesConsommes = new Set();
  for (const e of def.etapes) {
    for (const a of e.actions || []) {
      if (a.bloc === 'texte' && a.si && a.visible_fiche !== false && actionApplicable(a, liv.reponses)) {
        const val = String(liv.reponses?.[e.code]?.[a.code]?.texte ?? '').trim();
        if (val) {
          const cle = `${a.si.etape}:${a.si.action}`;
          if (!textesDeChoix.has(cle)) textesDeChoix.set(cle, []);
          textesDeChoix.get(cle).push({ cle: `${e.code}:${a.code}`, texte: val });
        }
      }
    }
  }

  for (const etape of def.etapes) {
    const repE = liv.reponses?.[etape.code] ?? {};
    const photosNoeuds = [];
    const lignesNoeuds = [];
    const casesCochees = [];
    let aSignature = false;

    const viderCases = () => {
      if (!casesCochees.length) return;
      lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
        el('span', { className: 'lv-grow pa-fort', text: casesCochees.join(', ') }),
        el('span', { className: 'pe-res-ok' }, [iconeLv('coche', { taille: 17, epaisseur: 3 })]),
      ]));
      casesCochees.length = 0;
    };

    for (const a of etape.actions || []) {
      if (a.bloc === 'resume' || a.role === 'nom') continue;
      if (!actionApplicable(a, liv.reponses)) continue;
      const rep = repE[a.code] ?? {};

      if (a.bloc === 'signature') {
        aSignature = true;
        continue;
      }

      if (a.bloc === 'photo') {
        if (a.visible_fiche === false || !rep.media_id) continue;
        const media = (liv.medias || []).find((m) => m.id === rep.media_id);
        const src = media ? await resoudreSrcMedia(media, blobsLocaux) : null;
        if (src) {
          photosNoeuds.push(el('div', { className: 'pe-fiche-photo' }, [
            el('img', { attrs: { src, alt: a.libelle_fiche || a.libelle || 'Photo' } }),
            el('div', { className: 'pe-fiche-photo__cap', text: [a.libelle_fiche || a.libelle, media?.pris_le ? `Prise à ${formaterHeure(media.pris_le)}` : ''].filter(Boolean).join(' · ') }),
          ]));
        }
        continue;
      }

      if (a.visible_fiche === false) continue;

      if (a.bloc === 'case') {
        if (rep.coche === true) casesCochees.push(a.libelle);
        continue;
      }
      viderCases();

      if (a.bloc === 'choix') {
        const opt = (a.options || []).find((o) => o.code === rep.valeur);
        if (!opt) continue;
        const rattaches = textesDeChoix.get(`${etape.code}:${a.code}`) ?? [];
        for (const r of rattaches) textesConsommes.add(r.cle);
        const sous = rattaches.map((r) => r.texte).join(' · ');
        lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
          el('span', { className: 'lv-grow' }, [
            el('span', { className: 'pa-fort', text: a.libelle }),
            sous ? el('span', { className: 'lv-sub co-bloc', text: sous }) : null,
          ]),
          el('span', { className: `lv-tag ${rattaches.length ? 't-o' : 't-n'}`, text: opt.libelle }),
        ]));
      } else if (a.bloc === 'texte') {
        if (textesConsommes.has(`${etape.code}:${a.code}`)) continue;
        const val = String(rep.texte ?? '').trim();
        if (!val) continue;
        lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
          el('span', { className: 'lv-grow' }, [
            el('span', { className: 'pa-fort', text: a.libelle }),
            el('span', { className: 'lv-sub co-bloc', text: val }),
          ]),
        ]));
      } else if (a.bloc === 'mesure') {
        if (typeof rep.valeur !== 'number') continue;
        if (rep.media_id) {
          const media = (liv.medias || []).find((m) => m.id === rep.media_id);
          const src = media ? await resoudreSrcMedia(media, blobsLocaux) : null;
          if (src) {
            photosNoeuds.push(el('div', { className: 'pe-fiche-photo' }, [
              el('img', { attrs: { src, alt: a.libelle || 'Température' } }),
              el('div', { className: 'pe-fiche-photo__cap', text: `${a.libelle} · ${formaterMesure(rep.valeur)} °C` }),
            ]));
          }
        }
        const haut = depasse(a, rep.valeur);
        lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
          el('span', { className: 'lv-grow' }, [
            el('span', { className: 'pa-fort', text: a.libelle }),
            rep.note ? el('span', { className: 'lv-sub co-bloc', text: String(rep.note) }) : null,
          ]),
          el('span', { className: `lv-tag ${haut ? 't-r' : 't-g'}`, text: `${formaterMesure(rep.valeur)} °C` }),
        ]));
      } else if (a.bloc === 'compteur') {
        const cols = Array.isArray(a.colonnes) && a.colonnes.length ? a.colonnes : ['Quantité'];
        if (rep.aucun === true) {
          lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
            el('span', { className: 'lv-grow pa-fort', text: a.libelle }),
            el('span', { className: 'lv-sub', text: 'Aucun' }),
          ]));
        } else {
          for (const l of a.lignes || []) {
            const vals = Array.isArray(rep.lignes?.[l.code]) ? rep.lignes[l.code] : [];
            if (!vals.some((v) => Number(v) > 0)) continue;
            const txtVal = cols.length > 1
              ? cols.map((c, idx) => `${c} ${vals[idx] ?? 0}`).join(' · ')
              : String(vals[0] ?? 0);
            lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
              el('span', { className: 'lv-grow pa-fort', text: l.libelle }),
              el('b', { text: txtVal }),
            ]));
          }
        }
      } else if (a.bloc === 'scan_unites') {
        const unites = fiche.unites || [];
        if (unites.length) {
          const livrees = unites.filter((u) => u.statut === 'livre' || u.statut === 'collecte').length;
          const plur = mots?.unite?.pluriel || 'unités';
          lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
            el('span', { className: 'lv-grow pa-fort', text: `${plur.charAt(0).toLocaleUpperCase('fr-FR')}${plur.slice(1)}` }),
            el('b', { text: `${livrees} sur ${unites.length}` }),
          ]));
          // D2 : lister les unités non livrées (code, motif, statut accordé).
          const nonLivrees = unites.filter((u) => u.statut !== 'livre' && u.statut !== 'collecte');
          const fem = mots?.unite?.genre === 'f';
          const libStatut = {
            refuse: fem ? 'Refusée' : 'Refusé',
            avarie: fem ? 'Endommagée' : 'Endommagé',
            retour: 'Retour dépôt',
            manquant: fem ? 'Manquante' : 'Manquant',
            attendu: fem ? 'Attendue' : 'Attendu',
            charge: fem ? 'Chargée' : 'Chargé',
          };
          for (const u of nonLivrees) {
            const detail = [u.motif, u.note].filter(Boolean).join(' · ');
            lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
              el('span', { className: 'lv-grow' }, [
                el('span', { className: 'mono', text: u.code }),
                detail ? el('span', { className: 'lv-sub co-bloc', text: detail }) : null,
              ]),
              el('span', { className: 'lv-tag t-o', text: libStatut[u.statut] || u.statut }),
            ]));
          }
        }
      } else if (a.bloc === 'liste_bl_modifiable') {
        const bl = (liv.lignes || []).filter((l) => l.type === 'bl');
        if (bl.length) {
          const estEcart = (l) => l.qte_initiale === null || l.qte_initiale === undefined || Number(l.qte_finale) !== Number(l.qte_initiale);
          const ecarts = bl.filter(estEcart);
          lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
            el('span', { className: 'lv-grow pa-fort', text: a.libelle || 'Bon de livraison' }),
            el('b', { text: ecarts.length ? `${ecarts.length} écart${ecarts.length > 1 ? 's' : ''}` : `${bl.length} ligne${bl.length > 1 ? 's' : ''}` }),
          ]));
          // D2 : lister les produits en écart (prévu, livré, motif).
          for (const l of ecarts) {
            const qTexte = l.qte_initiale !== null && l.qte_initiale !== undefined
              ? `Prévu ${l.qte_initiale} · livré ${l.qte_finale}`
              : `Ajouté · livré ${l.qte_finale}`;
            const sous = [qTexte, l.motif, l.note].filter(Boolean).join(' · ');
            lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
              el('span', { className: 'lv-grow' }, [
                el('span', { text: l.libelle }),
                el('span', { className: 'lv-sub co-bloc', text: sous }),
              ]),
            ]));
          }
        }
      } else if (a.bloc === 'reserves') {
        for (const r of listeReserves(rep)) {
          if (r.media_id) {
            const media = (liv.medias || []).find((m) => m.id === r.media_id);
            const src = media ? await resoudreSrcMedia(media, blobsLocaux) : null;
            if (src) {
              photosNoeuds.push(el('div', { className: 'pe-fiche-photo' }, [
                el('img', { attrs: { src, alt: r.libelle || 'Réserve' } }),
                el('div', { className: 'pe-fiche-photo__cap', text: [r.libelle, r.code].filter(Boolean).join(' · ') }),
              ]));
            }
          }
          lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
            el('span', { className: 'lv-grow' }, [
              el('span', { className: 'pa-fort', text: [r.libelle || 'Réserve', r.code].filter(Boolean).join(' · ') }),
              el('span', { className: 'lv-sub co-bloc', text: r.description }),
            ]),
          ]));
        }
      }
    }
    viderCases();

    for (const mid of Array.isArray(repE._photos_libres?.media_ids) ? repE._photos_libres.media_ids : []) {
      const media = (liv.medias || []).find((m) => m.id === mid);
      const src = media ? await resoudreSrcMedia(media, blobsLocaux) : null;
      if (src) {
        photosNoeuds.push(el('div', { className: 'pe-fiche-photo' }, [
          el('img', { attrs: { src, alt: 'Photo en plus' } }),
          el('div', { className: 'pe-fiche-photo__cap', text: `Photo en plus${media?.pris_le ? ` · ${formaterHeure(media.pris_le)}` : ''}` }),
        ]));
      }
    }

    const com = String(repE._commentaire?.texte ?? '').trim();
    if (com) {
      lignesNoeuds.push(el('div', { className: 'lv-row pe-res-row' }, [
        el('span', { className: 'lv-grow' }, [
          el('span', { className: 'pa-fort', text: 'Commentaire' }),
          el('span', { className: 'lv-sub co-bloc', text: com }),
        ]),
      ]));
    }

    const estEchecFiche = fiche.arret?.statut === 'echec' || liv?.statut === 'echec';
    const cardSig = aSignature && !estEchecFiche
      ? await construireBlocSignature(fiche, blobsLocaux, { w: pourPdf ? 110 : 96, h: 46, complet: true })
      : null;

    if (!photosNoeuds.length && !lignesNoeuds.length && !cardSig) continue;

    const titreSec = `${etape.code} · ${(etape.nom || '').toLocaleUpperCase('fr-FR')}`;
    const enfants = [];
    if (photosNoeuds.length) {
      enfants.push(el('div', { className: 'pe-fiche-photos', style: { padding: '8px' } }, photosNoeuds));
    }
    enfants.push(...lignesNoeuds);

    const section = el('div', { className: 'pe-fiche-section' }, [
      pourPdf
        ? el('div', { className: 'imp-sec-head' }, [el('h2', { text: titreSec })])
        : el('div', { className: 'lv-cap' }, [el('span', { text: titreSec })]),
      enfants.length ? el('div', { className: 'lv-card' }, enfants) : null,
      cardSig,
    ]);
    frag.append(section);
  }

  return frag;
}

/** S13 — Fiche mobile par étapes. */
async function ouvrirFicheMobileEtapes(fiche, blobsLocaux, surFermer) {
  let feuille = null;
  const liv = fiche.livraison;
  const arret = fiche.arret || {};
  const point = fiche.point || {};
  const hArr = formaterHeure(liv?.ouverte_le || arret.arrivee_reelle);
  const hFin = formaterHeure(liv?.verrouille_le || arret.fin_sur_place);
  const dur = dureeMinutes(liv?.ouverte_le || arret.arrivee_reelle, liv?.verrouille_le || arret.fin_sur_place);
  const jour = formaterJourCourt(fiche.tournee?.date || liv?.ouverte_le);
  const sousPoint = [jour, hArr && hFin ? `${hArr} → ${hFin}` : (hArr || hFin)].filter(Boolean).join(' · ');

  const sections = await construireSectionsEtapes(fiche, blobsLocaux, { pourPdf: false });
  const estEchec = arret.statut === 'echec' || liv?.statut === 'echec';
  const carteEchec = estEchec ? construireCarteEchec(arret, liv) : null;
  const tagVerrou = liv?.statut === 'verrouillee'
    ? el('span', { className: 'lv-tag t-g' }, [iconeLv('cadenas', { taille: 12 }), document.createTextNode('Verrouillée')])
    : (estEchec ? el('span', { className: 'lv-tag t-r', text: 'Échec' }) : null);

  feuille = ouvrirFeuille([
    enteteFeuille(`Livraison · arrêt ${numeroArret(arret)}`, { tag: tagVerrou, fermer: () => fermerFeuille(feuille) }),
    el('div', { className: 'lv-body' }, [
      enteteColis({
        numero: numeroArret(arret),
        nom: point.nom || 'Point',
        sous: sousPoint,
        pastille: dur !== null ? `${dur} min` : false,
      }),
      carteEchec,
      sections,
    ]),
    el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Fermer', on: { click: () => fermerFeuille(feuille) } }),
    ]),
  ], {
    label: `Livraison · arrêt ${numeroArret(arret)}`,
    fermable: true,
    surFermer: () => {
      viderUrlsBlobs();
      surFermer?.();
    },
  });
}

/** Ce que chaque bloc de mesure ou de consignes apporte à la fiche, lu dans la définition enregistrée. */
function preuvesControle(liv) {
  const preuves = [];
  for (const etape of liv?.definition?.etapes ?? []) {
    for (const action of (etape.actions ?? []).filter((a) => a.bloc === 'mesure' || a.bloc === 'compteur_liste')) {
      const preuve = bloc(action.bloc).fiche?.(action, { liv, etape, reponse: liv.reponses?.[etape.code]?.[action.code] }, 'preuve');
      if (preuve) preuves.push(preuve);
    }
  }
  return preuves;
}

/** V1.7.0.3 — Preuves d'une activité à zones : températures, bacs surveillés, reprises. */
/** Les réponses du chargement sont rangées par action, sans le niveau « étape » : on le rétablit. */
function chargementParEtape(charg) {
  return charg && {
    ...charg,
    reponses: Object.fromEntries((charg.definition?.etapes ?? []).map((e) => [e.code, charg.reponses?.[e.code] ?? charg.reponses ?? {}])),
  };
}

/** V1.7.0.3 — Encadrés rouges des signalements de la fiche (absents hors ligne). */
function encadresSignalements(fiche) {
  return (fiche.signalements ?? []).map((s) => encadreSignalement(s, (n) => motUnite(n, activiteDeLaFiche(fiche))));
}

async function sectionsZones(fiche, blobsLocaux) {
  const liv = fiche.livraison;
  const activite = activiteDeLaFiche(fiche);
  const preuvesDe = (porteur) => (porteur?.definition?.etapes ?? []).flatMap((etape) => (etape.actions ?? [])
    .filter((a) => ['mesure', 'remise_surveillee', 'reprises', 'case'].includes(a.bloc))
    .map((a) => bloc(a.bloc).fiche?.(a, { liv: porteur, etape, reponse: porteur.reponses?.[etape.code]?.[a.code] }, 'preuve'))
    .filter(Boolean));
  const preuves = preuvesDe(liv);
  const porteurChargement = chargementParEtape(fiche.chargement);
  const chargement = preuvesDe(porteurChargement);
  const titre = (texte, droite = '') => el('div', { className: 'lv-cap' }, [el('span', { text: texte }), el('span', { text: droite })]);

  const temperatures = [];
  for (const [libelle, liste, porteur] of [['TEMPÉRATURES DU CAMION', chargement, porteurChargement], ['TEMPÉRATURES', preuves, liv]]) {
    const relevees = liste.filter((p) => p.genre === 'temperature');
    if (relevees.length) temperatures.push(titre(libelle, 'Touchez pour voir la photo'), await cartesTemperatures(relevees, porteur, fiche, blobsLocaux));
  }

  const surveilles = [];
  const medias = new Map((liv?.medias || []).map((m) => [m.id, m]));
  // Seulement les bacs réellement remis (un bac refusé ou repris n'a plus de signature à montrer).
  const remis = new Set((fiche.unites ?? []).filter((u) => estUniteFaite(u, activite)).map((u) => u.code));
  const signatures = preuves.filter((p) => p.genre === 'surveilles').flatMap((p) => p.signatures)
    .filter((s) => !fiche.unites?.length || remis.has(s.code));
  for (const signature of signatures) {
    const media = medias.get(signature.mediaId);
    const src = media ? await resoudreSrcMedia(media, blobsLocaux) : null;
    surveilles.push(titre(`Bac surveillé ${signature.code}`), el('div', { className: 'lv-card ph-signature' }, [
      src ? el('img', { attrs: { src, alt: `Signature pour le bac ${signature.code}` } }) : null,
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'lv-ttl', text: signature.nom }),
        el('div', { className: 'lv-sub', text: [signature.qualite, formaterHeure(signature.signeLe ?? '')].filter(Boolean).join(' · ') }),
      ]),
    ]));
  }

  const autres = [];
  for (const p of [...chargement, ...preuves]) {
    if (p.genre === 'reprises') {
      autres.push(titre('REPRIS'), el('div', { className: 'lv-card co-carte' }, [el('div', { className: 'lv-row' }, [
        el('div', { className: 'lv-grow' }, [el('div', { text: p.valeur }), p.retours.length ? el('div', { className: 'lv-sub co-code', text: p.retours.join(', ') }) : null]),
      ])]));
    }
    if (p.genre === 'case') autres.push(el('div', { className: 'lv-card co-carte' }, [el('div', { className: 'lv-row' }, [el('span', { text: `✓ ${p.libelle}` })])]));
  }
  // Les photos de thermomètre sont déjà dans les cartes de température.
  const thermometres = new Set([...chargement, ...preuves].filter((p) => p.genre === 'temperature').map((p) => p.mediaId).filter(Boolean));
  return { temperatures, surveilles, autres, thermometres };
}

/** Cartes des températures, avec la photo, le seuil appliqué et, au-delà, la décision et la note. */
async function cartesTemperatures(temperatures, liv, fiche, blobsLocaux) {
  const medias = new Map((liv?.medias || []).map((m) => [m.id, m]));
  const cartes = [];
  for (const t of temperatures) {
    const media = t.mediaId ? medias.get(t.mediaId) : null;
    const src = media ? await resoudreSrcMedia(media, blobsLocaux) : null;
    const purgee = !media && t.mediaId && estAuDelaConservation(liv.verrouille_le, fiche.photos_conservation_j ?? 90);
    cartes.push(el('button', {
      type: 'button',
      className: `ch-fiche-temp${t.haut ? ' is-haut' : ''}`,
      on: { click: () => void ouvrirVisionneuseFiche(src, `${t.libelle} · ${t.valeur}`) },
    }, [
      src ? el('img', { attrs: { src, alt: `Photo du thermomètre : ${t.valeur}` } }) : null,
      !src && t.mediaId ? el('span', { className: 'lv-sub', text: purgee ? 'Photo supprimée' : 'Photo en attente d’envoi' }) : null,
      el('span', { className: 'lv-sub', text: `${t.libelle} · ${t.seuil}` }),
      el('b', { text: t.valeur }),
      t.suite ? el('span', { className: 'ch-fiche-temp__suite', text: t.suite }) : null,
    ]));
  }
  return el('div', { className: 'ch-fiche-temps' }, cartes);
}

/** Tableau Produit / Prévu / Livré / Motif (bureau et PDF). */
function tableProduits(bl) {
  const rang = (cellules, classe = '') => el('div', { className: `ch-tab__rang${classe}` }, cellules.map((c) => el('span', { text: c })));
  return el('div', { className: 'lv-card ch-tab ch-tab--produits', attrs: { role: 'table' } }, [
    rang(['Produit', 'Prévu', 'Livré', 'Motif'], ' is-tete'),
    ...bl.map((l) => {
      const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
      const ecart = ajoutee || Number(l.qte_finale) !== Number(l.qte_initiale);
      return rang([l.libelle, ajoutee ? '—' : String(l.qte_initiale), String(l.qte_finale), ajoutee ? 'Ajouté' : (ecart ? l.motif || '' : '')], ecart ? ' is-ecart' : '');
    }),
  ]);
}

/** V1.7.0.2 — Colonnes de la fiche bureau d'une livraison à mesures ou à consignes. */
async function colonnesControle(fiche, blobsLocaux, colG, colD) {
  const liv = fiche.livraison;
  const arret = fiche.arret || {};
  const titreSection = (texte, droite = '') => el('div', { className: 'lv-cap' }, [el('span', { text: texte }), el('span', { text: droite })]);
  const charg = fiche.chargement;
  if (charg?.definition) {
    const duChargement = preuvesControle(charg).filter((p) => p.genre === 'temperature');
    if (duChargement.length) {
      colG.append(titreSection('TEMPÉRATURES DU CAMION'), await cartesTemperatures(duChargement, charg, fiche, blobsLocaux));
    }
  }
  const preuves = preuvesControle(liv);
  const temperatures = preuves.filter((p) => p.genre === 'temperature');
  if (temperatures.length) {
    colG.append(titreSection('TEMPÉRATURES À LA LIVRAISON'), await cartesTemperatures(temperatures, liv, fiche, blobsLocaux));
  }

  const bl = (liv?.lignes ?? []).filter((l) => l.type === 'bl');
  const prevu = bl.reduce((n, l) => n + (Number(l.qte_initiale) || 0), 0);
  const livre = bl.reduce((n, l) => n + (Number(l.qte_finale) || 0), 0);
  const aRamener = bl.reduce((n, l) => n + Math.max(0, (Number(l.qte_initiale) || 0) - (Number(l.qte_finale) || 0)), 0);
  const duree = dureeMinutes(liv?.ouverte_le || arret.arrivee_reelle, liv?.verrouille_le || arret.fin_sur_place);
  const chiffre = (libelle, valeur) => el('div', {}, [el('small', { text: libelle }), el('b', { text: valeur })]);
  colD.append(el('div', { className: 'lv-card co-carte co-chiffres' }, [
    chiffre('Produits livrés', `${livre} sur ${prevu}`),
    chiffre('À ramener', String(aRamener)),
    chiffre('Sur place', duree !== null ? `${duree} min` : '—'),
  ]));
  if (bl.length) colD.append(tableProduits(bl));
  for (const consignes of preuves.filter((p) => p.genre === 'consignes')) {
    colD.append(titreSection(consignes.action?.titre_resume ?? 'CONSIGNES'), tableauConsignes(consignes.lignes, fiche.consignes_soldes ?? null, consignes.action));
  }
}

/** V1.7.0.2 — Fiche sur téléphone : températures, marchandise, consignes, signature ou photos. */
async function ouvrirFicheMobileControle(fiche, blobsLocaux, surFermer) {
  let feuille = null;
  const liv = fiche.livraison;
  const arret = fiche.arret || {};
  const point = fiche.point || {};
  const lignes = liv?.lignes || [];
  const hArr = formaterHeure(liv?.ouverte_le || arret.arrivee_reelle);
  const hFin = formaterHeure(liv?.verrouille_le || arret.fin_sur_place);
  const duree = dureeMinutes(liv?.ouverte_le || arret.arrivee_reelle, liv?.verrouille_le || arret.fin_sur_place);
  const sous = [
    formaterJourCourt(fiche.tournee?.date || liv?.ouverte_le),
    hArr && hFin ? `${hArr} → ${hFin}` : (hArr || hFin),
    duree !== null ? `${duree} min` : '',
  ].filter(Boolean).join(' · ');
  const fermer = () => {
    fermerFeuille(feuille);
    surFermer?.();
  };
  const titreSection = (texte, droite = '') => el('div', { className: 'lv-cap' }, [el('span', { text: texte }), el('span', { text: droite })]);
  const corps = el('div', { className: 'lv-body' }, [entetePoint(point, sous)]);

  if (arret.statut === 'echec' || liv?.statut === 'echec') {
    corps.append(construireCarteEchec(arret, liv));
  }

  const preuves = preuvesControle(liv);
  const temperatures = preuves.filter((p) => p.genre === 'temperature');
  if (temperatures.length) {
    corps.append(titreSection('TEMPÉRATURES'), await cartesTemperatures(temperatures, liv, fiche, blobsLocaux));
  }

  const bl = lignes.filter((l) => l.type === 'bl');
  if (bl.length) {
    const ajoutee = (l) => l.qte_initiale === null || l.qte_initiale === undefined;
    const ecarts = bl.filter((l) => ajoutee(l) || Number(l.qte_finale) !== Number(l.qte_initiale));
    const prevu = bl.reduce((s, l) => s + (Number(l.qte_initiale) || 0), 0);
    const livre = bl.reduce((s, l) => s + (Number(l.qte_finale) || 0), 0);
    const carte = el('div', { className: 'lv-card' }, ecarts.map((l) => el('div', { className: 'lv-row' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'lv-ttl', text: l.libelle }),
        el('div', { className: 'lv-sub', text: ajoutee(l) ? 'Ajouté' : (l.motif || '') }),
      ]),
      ajoutee(l) ? el('span', { className: 'lv-tag t-o', text: `+${l.qte_finale}` }) : el('span', { className: 'lv-tag t-n' }, [
        el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
        document.createTextNode(' → '),
        el('b', { text: String(l.qte_finale) }),
      ]),
    ])));
    const detail = el('div', {});
    detail.hidden = true;
    const texte = `Voir ${bl.length > 1 ? `les ${bl.length} produits` : 'le produit'}`;
    const lien = el('button', { type: 'button', className: 'lv-link', text: texte, on: { click: () => {
      if (!detail.childElementCount) detail.append(construireTableauxResumeLecture(lignes, false, Boolean(fiche.preparation)));
      detail.hidden = !detail.hidden;
      lien.textContent = detail.hidden ? texte : 'Masquer le détail';
    } } });
    const rangLien = el('div', { className: 'lv-row' }, [lien]);
    rangLien.style.cssText = 'justify-content:center;min-height:44px';
    carte.append(rangLien);
    corps.append(titreSection('MARCHANDISE', `${livre} sur ${prevu}`), carte, detail);
  }

  for (const consignes of preuves.filter((p) => p.genre === 'consignes')) {
    corps.append(titreSection(consignes.action?.titre_resume ?? 'CONSIGNES'), tableauConsignes(consignes.lignes, fiche.consignes_soldes ?? null, consignes.action));
  }

  const tuiles = await preparerTuilesPhotos(liv?.definition, liv?.reponses, liv?.medias || [], blobsLocaux, {
    estValideOuVerrouillee: liv?.statut === 'verrouillee',
    conservationJ: fiche.photos_conservation_j ?? 90,
    dateRef: liv?.verrouille_le || liv?.cloturee_le || null,
  });
  if (tuiles.length) {
    corps.append(titreSection('PHOTOS'), el('div', { className: 'lv-shots c3' },
      tuiles.map((item) => creerTuileDom(item, { ratio: '4/3', tempTop: '22%', tempSize: '15px' }))));
  }
  const remise = remiseColis(liv);
  if (utiliseBloc(liv.definition, 'signature') && !remise.sansSignature) {
    const carte = await construireBlocSignature(fiche, blobsLocaux, { w: 110, h: 46, complet: true });
    if (carte) corps.append(carte);
  }
  const commentaire = construireBlocCommentaire(liv);
  if (commentaire) corps.append(commentaire);

  const contenu = el('div', { className: 'lv-sheet-inner' }, [
    enteteFeuille(`Livraison · arrêt ${numeroArret(arret)}`, { tag: construireStatutTag(liv, arret), fermer }),
    corps,
    el('div', { className: 'lv-foot' }, [el('button', { type: 'button', className: 'lv-pill w', text: 'Fermer', on: { click: fermer } })]),
  ]);
  contenu.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
  feuille = ouvrirFeuille(contenu, {
    label: `Livraison · ${point.nom || 'Arrêt'}`,
    fermable: true,
    surFermer: () => {
      viderUrlsBlobs();
      surFermer?.();
    },
  });
}

/** Unités pesées : quai, attente et supports, lus dans la définition enregistrée avec la livraison. */
function preuvesPesees(liv) {
  return (liv?.definition?.etapes ?? []).flatMap((etape) => (etape.actions ?? [])
    .filter((a) => ['quai', 'attente', 'compteur_liste'].includes(a.bloc))
    .map((a) => bloc(a.bloc).fiche?.(a, { liv, etape, reponse: liv.reponses?.[etape.code]?.[a.code] }, 'preuve'))
    .filter(Boolean));
}

/** Une carte par réserve : sa photo, son type, le code court et la description. */
async function cartesReserves(liv, unites, blobsLocaux) {
  const reserves = reservesDe(liv?.definition, liv);
  if (!reserves.length) return [];
  const codes = unites.map((u) => u.code);
  const medias = new Map((liv?.medias || []).map((m) => [m.id, m]));
  const cartes = [];
  for (const r of reserves) {
    const media = r.media_id ? medias.get(r.media_id) : null;
    const src = media ? await resoudreSrcMedia(media, blobsLocaux) : null;
    cartes.push(el('div', { className: 'lv-card pa-fiche-reserve' }, [
      src ? el('div', { className: 'pa-fiche-photo' }, [
        el('img', { attrs: { src, alt: `Réserve : ${r.libelle}` } }),
        media.pris_le ? el('span', { text: `Prise à ${formaterHeure(media.pris_le)}` }) : null,
      ].filter(Boolean)) : null,
      el('div', { className: 'pa-fiche-reserve__texte' }, [
        el('div', {}, [el('b', { text: `${r.libelle} · ` }), el('span', { className: 'co-code', text: codeCourt(r.code, codes) })]),
        el('div', { className: 'lv-sub', text: r.description }),
      ]),
    ].filter(Boolean)));
  }
  return [el('div', { className: 'co-titre' }, [el('span', { text: reserves.length > 1 ? 'RÉSERVES' : 'RÉSERVE' })]), ...cartes];
}

/** « Voir les 6 palettes · 2 955 kg » : la liste s'ouvre sur place. */
const fmtKg = (g) => `${(Number(g) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} kg`;

function listeRepliee(liste, nombre, poidsG, unite) {
  const contenu = el('div', { className: 'pa-replie', attrs: { hidden: '' } }, [liste]);
  const libelle = `Voir les ${nombre} ${nombre > 1 ? unite.pluriel : unite.singulier}`;
  const bouton = el('button', { type: 'button', className: 'lv-card lv-row', attrs: { 'aria-expanded': 'false' } }, [
    el('b', { className: 'lv-grow', text: libelle }),
    poidsG > 0 ? el('span', { className: 'lv-sub', text: `${Math.round(poidsG / 1000).toLocaleString('fr-FR')} kg` }) : null,
  ].filter(Boolean));
  bouton.addEventListener('click', () => {
    contenu.hidden = !contenu.hidden;
    bouton.setAttribute('aria-expanded', String(!contenu.hidden));
  });
  return [bouton, contenu];
}

/** V1.7.0.1 — Fiche sur téléphone d'une remise de colis. */
async function ouvrirFicheMobileColis(fiche, blobsLocaux, surFermer) {
  let feuille = null;
  const liv = fiche.livraison;
  const arret = fiche.arret || {};
  const point = fiche.point || {};
  const unites = fiche.unites ?? [];
  const activite = activiteDeLaFiche(fiche);
  const zones = zonesDe(liv?.definition).length ? await sectionsZones(fiche, blobsLocaux) : null;
  const mediasRemise = (liv?.medias || []).filter((m) => !zones?.thermometres.has(m.id));
  const hArr = formaterHeure(liv?.ouverte_le || arret.arrivee_reelle);
  const hFin = formaterHeure(liv?.verrouille_le || arret.fin_sur_place);
  const sous = [
    formaterJourCourt(fiche.tournee?.date || liv?.ouverte_le),
    hArr && hFin ? `${hArr} → ${hFin}` : (hArr || hFin),
  ].filter(Boolean).join(' · ');
  const fermer = () => {
    fermerFeuille(feuille);
    surFermer?.();
  };
  const titreSection = (texte) => el('div', { className: 'co-titre' }, [el('span', { text: texte })]);
  const chiffre = (libelle, valeur, classe) => el('div', {}, [
    el('small', { text: libelle }),
    el('b', { className: classe, text: valeur }),
  ]);

  const unite = uniteActivite(activite);
  const collecte = estSensCollecte(activite);
  const pesees = Boolean(unite.poids) && !collecte;
  const preuves = pesees ? preuvesPesees(liv) : [];
  const quai = preuves.find((p) => p.genre === 'quai');
  const attente = preuves.find((p) => p.genre === 'attente');
  const remises = unites.filter((u) => estUniteFaite(u, activite));
  const duree = (pesees || collecte) ? dureeMinutes(liv?.ouverte_le || arret.arrivee_reelle, liv?.verrouille_le || arret.fin_sur_place) : null;
  const poidsCollecteG = collecte ? remises.reduce((s, u) => s + (Number(u.poids_g) || 0), 0) : 0;
  const dechargeesDepot = collecte ? remises.filter((u) => u.depot_etat === 'decharge').length : 0;
  const aDechargement = collecte && remises.some((u) => Boolean(u.depot_etat));
  const chiffres = collecte ? [
    chiffre('Enlevées', String(remises.length), 'is-vert'),
    chiffre('Poids', poidsCollecteG > 0 ? fmtKg(poidsCollecteG) : '—'),
    aDechargement ? chiffre('Au dépôt', `${dechargeesDepot} sur ${remises.length}`, dechargeesDepot === remises.length ? 'is-vert' : 'is-rouge') : null,
  ].filter(Boolean) : (pesees ? [
    chiffre(titreUnite(activite), `${remises.length} sur ${unites.length}`, remises.length === unites.length ? 'is-vert' : 'is-rouge'),
    quai ? chiffre('Quai', String(quai.numero)) : null,
    attente ? chiffre('Attente', formaterDuree(attente.minutes), 'is-ambre') : null,
  ].filter(Boolean) : [
    chiffre(`${titreUnite(activite)} ${accord('remis', 'livrées', activite)}`, `${remises.length} sur ${unites.length}`, 'is-vert'),
    chiffre('À ramener', String(unites.filter((u) => ['retour', 'refuse', 'avarie'].includes(u.statut)).length), 'is-rouge'),
  ]);
  const carteChiffres = el('div', { className: 'lv-card co-carte co-chiffres' }, chiffres);
  carteChiffres.style.gridTemplateColumns = `repeat(${chiffres.length}, minmax(0, 1fr))`;

  const corps = el('div', { className: 'lv-body' }, [
    enteteColis({
      numero: numeroArret(arret), nom: point.nom || '',
      sous: [sous, duree !== null ? `${duree} min` : null].filter(Boolean).join(' · '), nombre: unites.length,
    }),
    carteChiffres,
  ]);

  if (arret.statut === 'echec' || liv?.statut === 'echec') {
    corps.append(construireCarteEchec(arret, liv, 'lv-card co-carte'));
  }

  // Avec des réserves, elles sont rendues en cartes : pas d'encadrés de signalement en plus.
  if (!utiliseBloc(liv?.definition, 'reserves')) corps.append(...encadresSignalements(fiche));
  if (zones) corps.append(...zones.temperatures);
  if (collecte && unites.length) {
    const repB = Object.values(liv?.reponses ?? {}).find((r) => r?.defaut || r?.emballage) ?? {};
    const defauts = extraireDefautsParUnite(String(repB.defaut?.texte ?? ''), unites.map((u) => u.code));
    const aSignaler = [];
    const normales = [];
    for (const u of unites) {
      const res = defauts.par_unite[u.code];
      if (res) aSignaler.push({ u, tag: { txt: 'Réserve', cl: 't-o' }, sous: [u.libelle, res].filter(Boolean).join(' · ') });
      else if (u.depot_etat === 'introuvable') aSignaler.push({ u, tag: { txt: 'Introuvable', cl: 't-r' }, sous: [u.libelle, u.poids_g ? fmtKg(u.poids_g) : null].filter(Boolean).join(' · ') });
      else if (u.depot_etat === 'remis_tiers') aSignaler.push({ u, tag: { txt: 'Remise à un tiers', cl: 't-o' }, sous: [u.libelle, u.poids_g ? fmtKg(u.poids_g) : null].filter(Boolean).join(' · ') });
      else if (u.statut === 'manquant') aSignaler.push({ u, tag: { txt: 'Pas prête', cl: 't-n' }, sous: [u.libelle, u.poids_g ? fmtKg(u.poids_g) : null].filter(Boolean).join(' · ') });
      else normales.push({ u, tag: { txt: 'Enlevée', cl: 't-g' }, sous: [u.libelle, u.poids_g ? fmtKg(u.poids_g) : null].filter(Boolean).join(' · ') });
    }
    const carteUnites = el('div', { className: 'lv-card co-carte' });
    const rendreLigne = ({ u, tag, sous: s }) => el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-grow' }, [
        el('span', { className: 'co-code', text: u.code }),
        s ? el('span', { className: 'lv-sub co-bloc', text: s }) : null,
      ]),
      el('span', { className: `lv-tag ${tag.cl}`, text: tag.txt }),
    ]);
    let toutVoir = aSignaler.length === 0;
    const peindreUnites = () => {
      const affichees = toutVoir ? [...aSignaler, ...normales] : aSignaler;
      const enfants = [...affichees.map(rendreLigne)];
      if (!toutVoir && normales.length > 0) {
        enfants.push(el('button', {
          type: 'button',
          className: 'lv-row en-ajout-imprevue',
          text: `Voir les ${unites.length} unités`,
          on: { click: () => { toutVoir = true; peindreUnites(); } },
        }));
      }
      carteUnites.replaceChildren(...enfants);
    };
    peindreUnites();
    corps.append(titreSection('UNITÉS'), carteUnites);
  }
  if (pesees) {
    corps.append(...await cartesReserves(liv, unites, blobsLocaux));
    if (unites.length) {
      corps.append(...listeRepliee(
        bloc('scan_unites').fiche(null, { unites, definition: liv?.definition, activite }, 'telephone'),
        unites.length, unites.reduce((somme, u) => somme + (Number(u.poids_g) || 0), 0), unite,
      ));
    }
    for (const consignes of preuves.filter((p) => p.genre === 'consignes')) {
      corps.append(titreSection(consignes.action?.titre_resume ?? 'CONSIGNES'), tableauConsignes(consignes.lignes, fiche.consignes_soldes ?? null, consignes.action));
    }
  }

  // Remise : photo, mode, signature. Les autres photos suivent la photo principale.
  const tuiles = await preparerTuilesPhotos(liv?.definition, liv?.reponses, mediasRemise, blobsLocaux, {
    estValideOuVerrouillee: liv?.statut === 'verrouillee',
    conservationJ: fiche.photos_conservation_j ?? 90,
    dateRef: liv?.verrouille_le || liv?.cloturee_le || null,
  });
  const remise = remiseColis(liv);
  const situee = (liv?.medias || []).some((m) => m.type !== 'signature' && m.lat !== null && m.lat !== undefined);
  if (tuiles.length > 0 || remise.mode) {
    const carte = el('div', { className: 'lv-card co-carte co-remise' });
    if (tuiles.length > 0) {
      const principale = creerTuileDom(tuiles[0], { ratio: 'auto', tempTop: '22%', tempSize: '15px' });
      principale.classList.add('co-fiche-photo');
      carte.append(principale);
    }
    if (tuiles.length > 1) {
      carte.append(el('div', { className: 'lv-shots c3 co-fiche-autres' },
        tuiles.slice(1).map((item) => creerTuileDom(item, { ratio: '4/3', tempTop: '22%', tempSize: '15px' }))));
    }
    const mentions = [
      remise.precision || null,
      remise.sansSignature ? 'Déposé sans signature' : null,
      situee ? 'position enregistrée' : null,
    ].filter(Boolean).join(' · ');
    carte.append(el('div', { className: 'co-remise__texte' }, [
      remise.mode ? el('div', { className: 'co-remise__mode', text: remise.mode }) : null,
      mentions ? el('div', { className: 'lv-sub', text: mentions }) : null,
    ]));
    corps.append(titreSection('REMISE'), carte);
  }
  const cardSig = remise.sansSignature ? null : await construireBlocSignature(fiche, blobsLocaux, { w: 120, h: 56, complet: true });
  if (cardSig) corps.append(cardSig);
  if (zones) corps.append(...zones.surveilles);

  if (!pesees && !collecte) corps.append(bloc('scan_unites').fiche(null, { unites, definition: liv?.definition, activite }, 'telephone'));
  if (zones) corps.append(...zones.autres);

  const blocCom = construireBlocCommentaire(liv);
  if (blocCom) corps.append(blocCom);

  const btnBordereau = collecte && remises.length > 0
    ? el('button', {
      type: 'button',
      className: 'lv-pill k',
      text: 'Bordereau',
      on: {
        click: async () => {
          if (fiche.bordereau?.id && navigator.onLine) {
            window.open(`api/index.php?action=bordereaux.pdf&id=${encodeURIComponent(fiche.bordereau.id)}`, '_blank', 'noopener');
            return;
          }
          const { ouvrirBordereauCollecte } = await import('./collecte-bordereau.js');
          void ouvrirBordereauCollecte({
            liv: { ...liv, bordereau: fiche.bordereau ?? null },
            arret: { ...arret, label: point.nom, address: point.adresse },
            tour: fiche.tournee,
            unites,
            labelSuivant: 'Fermer',
          });
        },
      },
    })
    : null;
  const contenu = el('div', { className: 'lv-sheet-inner' }, [
    enteteFeuille(`${collecte ? 'Collecte' : 'Livraison'} · arrêt ${numeroArret(arret)}`, { tag: construireStatutTag(liv, arret), fermer }),
    corps,
    el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w co-pill', text: 'Fermer', on: { click: fermer } }),
      btnBordereau,
    ].filter(Boolean)),
  ]);
  contenu.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
  feuille = ouvrirFeuille(contenu, {
    label: `Livraison · ${point.nom || 'Arrêt'}`,
    fermable: true,
    surFermer: () => {
      viderUrlsBlobs();
      surFermer?.();
    },
  });
}

async function ouvrirFicheMobile(fiche, blobsLocaux, surFermer) {
  if (estFicheEtapes(fiche)) return ouvrirFicheMobileEtapes(fiche, blobsLocaux, surFermer);
  if (estFicheColis(fiche)) return ouvrirFicheMobileColis(fiche, blobsLocaux, surFermer);
  if (estFicheControle(fiche)) return ouvrirFicheMobileControle(fiche, blobsLocaux, surFermer);
  let feuille = null;
  const liv = fiche.livraison;
  const arret = fiche.arret || {};
  const point = fiche.point || {};
  const lignes = liv?.lignes || [];
  const inclutPerimes = aTableauPerimes(fiche);
  const aPrepa = Boolean(fiche.preparation || lignes.some((l) => l.source === 'preparation'));

  const hArr = formaterHeure(liv?.ouverte_le || arret.arrivee_reelle);
  const hFin = formaterHeure(liv?.verrouille_le || arret.fin_sur_place);
  const dur = dureeMinutes(liv?.ouverte_le || arret.arrivee_reelle, liv?.verrouille_le || arret.fin_sur_place);
  const jour = formaterJourCourt(fiche.tournee?.date || liv?.ouverte_le);
  const sousPoint = [
    jour,
    hArr && hFin ? `${hArr} → ${hFin}` : (hArr || hFin),
    dur !== null ? `${dur} min` : '',
  ].filter(Boolean).join(' · ');

  const entete = enteteFeuille(`Livraison · arrêt ${numeroArret(arret)}`, {
    tag: construireStatutTag(liv, arret),
    fermer: () => {
      fermerFeuille(feuille);
      surFermer?.();
    },
  });

  const corps = el('div', { className: 'lv-body' }, [
    entetePoint(point, sousPoint),
    construireCarteStats(lignes, inclutPerimes),
  ].filter(Boolean));

  if (arret.statut === 'echec' || liv?.statut === 'echec') {
    corps.append(construireCarteEchec(arret, liv));
  }

  const tuiles = await preparerTuilesPhotos(
    liv?.definition,
    liv?.reponses,
    liv?.medias || [],
    blobsLocaux,
    {
      estValideOuVerrouillee: liv?.statut === 'verrouillee',
      conservationJ: fiche.photos_conservation_j ?? 90,
      dateRef: liv?.verrouille_le || liv?.cloturee_le || null,
    },
  );
  if (tuiles.length > 0) {
    corps.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: 'PHOTOS' }),
      el('span', { text: `${tuiles.length} · TOUCHEZ POUR AGRANDIR` }),
    ]));
    const grid = el('div', { className: 'lv-shots c3' });
    for (const item of tuiles) {
      grid.append(creerTuileDom(item, { ratio: '4/3', tempTop: '22%', tempSize: '15px' }));
    }
    corps.append(grid);
  }

  const bl = lignes.filter((l) => l.type === 'bl');
  const ecarts = bl.filter((l) => l.qte_initiale === null || l.qte_initiale === undefined || Number(l.qte_finale) !== Number(l.qte_initiale));
  const totalPerimes = totauxLivraison(lignes).totalPerimes;

  corps.append(el('div', { className: 'lv-cap' }, [
    el('span', { text: 'ÉCARTS DU BL' }),
    el('span', { text: `${bl.length} LIGNE${bl.length > 1 ? 'S' : ''}` }),
  ]));

  const cardEcarts = el('div', { className: 'lv-card' });
  if (ecarts.length === 0) {
    cardEcarts.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun écart' })]));
  } else {
    for (const l of ecarts) {
      const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
      const ttl = el('span', { className: 'lv-grow lv-ttl', text: l.libelle, attrs: { style: 'font-weight:500' } });
      const tagQte = ajoutee
        ? null
        : el('span', { className: 'lv-tag t-n' }, [
          el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
          document.createTextNode(' → '),
          el('b', { text: String(l.qte_finale) }),
        ]);
      const tagMotif = el('span', {
        className: 'lv-tag t-o',
        text: ajoutee ? 'Ajouté' : (l.motif_court || motifCourt(l.motif)),
      });
      cardEcarts.append(el('div', { className: 'lv-row' }, [ttl, tagQte, tagMotif]));
    }
  }

  const zoneDetail = el('div', {});
  zoneDetail.hidden = true;
  const texteDetail = inclutPerimes ? `Voir le BL et les ${totalPerimes} périmés` : 'Voir le BL';
  const lienDetail = el('button', {
    type: 'button',
    className: 'lv-link',
    text: texteDetail,
    on: {
      click: () => {
        const ouvert = !zoneDetail.hidden;
        if (ouvert) {
          zoneDetail.hidden = true;
          lienDetail.textContent = texteDetail;
        } else {
          if (zoneDetail.childElementCount === 0) {
            zoneDetail.append(construireTableauxResumeLecture(lignes, inclutPerimes, aPrepa));
          }
          zoneDetail.hidden = false;
          lienDetail.textContent = 'Masquer le détail';
        }
      },
    },
  });
  const rowLien = el('div', { className: 'lv-row' }, [lienDetail]);
  rowLien.style.cssText = 'justify-content:center;min-height:40px';
  cardEcarts.append(rowLien);
  corps.append(cardEcarts, zoneDetail);

  const blocCom = construireBlocCommentaire(liv);
  if (blocCom) corps.append(blocCom);
  const cardSig = await construireBlocSignature(fiche, blobsLocaux, { w: 120, h: 56, complet: true });
  if (cardSig) corps.append(cardSig);

  const pied = el('div', { className: 'lv-foot' }, [
    el('button', {
      type: 'button',
      className: 'lv-pill w',
      text: 'Fermer',
      on: {
        click: () => {
          fermerFeuille(feuille);
          surFermer?.();
        },
      },
    }),
  ]);

  const contenu = el('div', { className: 'lv-sheet-inner' }, [entete, corps, pied]);
  contenu.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
  feuille = ouvrirFeuille(contenu, {
    label: `Livraison · ${point.nom || 'Arrêt'}`,
    fermable: true,
    surFermer: () => {
      viderUrlsBlobs();
      surFermer?.();
    },
  });
}

function formaterDateFr(dateIso) {
  if (!dateIso) return '—';
  const s = String(dateIso).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(s.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return s;
  const jj = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${jj}/${mm}/${d.getFullYear()}`;
}

function formaterTempFr(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '';
  return String(n).replace('.', ',');
}

function formaterDateHeureFr(val) {
  const d = val instanceof Date
    ? val
    : val ? new Date(String(val).trim().replace(' ', 'T')) : null;
  if (!d || Number.isNaN(d.getTime())) return '—';
  const jj = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${jj}/${mm}/${d.getFullYear()} à ${hh}:${mi}`;
}

function nomFichierPdf(point, tour) {
  const baseBrute = point?.numero ? String(point.numero) : String(point?.nom || 'Point');
  const base = baseBrute
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '')
    .replace(/[^A-Za-z0-9_-]/g, '');
  const date = /^\d{4}-\d{2}-\d{2}/.test(String(tour?.date || ''))
    ? String(tour.date).slice(0, 10)
    : dateLocaleIso();
  return `Fiche-livraison_${base || 'Point'}_${date}`;
}

async function attendreImages(conteneur, delaiMaxMs = 5000) {
  const imgs = [...conteneur.querySelectorAll('img')];
  if (imgs.length === 0) return;
  const toutDecoder = Promise.all(imgs.map((img) => {
    if (img.complete && img.naturalWidth > 0) {
      return img.decode?.().catch(() => {}) ?? Promise.resolve();
    }
    return new Promise((resolve) => {
      const fin = () => {
        if (typeof img.decode === 'function') {
          img.decode().catch(() => {}).finally(resolve);
        } else {
          resolve();
        }
      };
      img.addEventListener('load', fin, { once: true });
      img.addEventListener('error', resolve, { once: true });
    });
  }));
  await Promise.race([
    toutDecoder,
    new Promise((resolve) => setTimeout(resolve, delaiMaxMs)),
  ]);
}

export async function lancerImpressionPdf(fiche, blobsLocaux = new Map()) {
  const precedent = document.getElementById('lv-impression');
  precedent?.remove();

  const point = fiche.point || {};
  const arret = fiche.arret || {};
  const tour = fiche.tournee || {};
  const liv = fiche.livraison;
  const charg = fiche.chargement || null;
  const prep = fiche.preparation || null;
  const lignes = liv?.lignes || [];
  const perimes = lignes.filter((l) => l.type === 'perime');
  const tot = totauxLivraison(lignes);
  const inclutPerimes = aTableauPerimes(fiche);
  const ref8 = String(liv?.id || arret?.id || '').slice(0, 8).toUpperCase() || '—';

  const hArr = formaterHeure(liv?.ouverte_le || arret.arrivee_reelle);
  const hFin = formaterHeure(liv?.verrouille_le || arret.fin_sur_place);
  const dur = dureeMinutes(liv?.ouverte_le || arret.arrivee_reelle, liv?.verrouille_le || arret.fin_sur_place);

  const conservationJ = fiche.photos_conservation_j ?? 90;
  // Activités à zones : les photos de thermomètre du camion sont jointes à leur température.
  const chargZones = zonesDe(charg?.definition).length ? chargementParEtape(charg) : null;
  const thermoCamion = new Set(chargZones ? preuvesControle(chargZones).map((t) => t.mediaId) : []);
  const photosCharg = charg
    ? await preparerTuilesPhotos(null, {}, (charg.medias || []).filter((m) => !thermoCamion.has(m.id)), blobsLocaux, {
      modeChargement: true,
      estValideOuVerrouillee: true,
      conservationJ,
      dateRef: charg.fin || charg.debut || null,
    })
    : [];
  for (const t of photosCharg) {
    if (!String(t.libelle || '').startsWith('Chargement')) {
      t.libelle = `Chargement · ${t.libelle}`;
    }
  }
  const photosLiv = await preparerTuilesPhotos(liv?.definition, liv?.reponses, liv?.medias || [], blobsLocaux, {
    estValideOuVerrouillee: liv?.statut === 'verrouillee',
    conservationJ,
    dateRef: liv?.verrouille_le || liv?.cloturee_le || null,
    separerLibres: true,
  });
  const toutesPhotos = [...photosCharg, ...photosLiv];
  const controle = estFicheControle(fiche);
  const preuves = controle ? preuvesControle(liv) : [];
  const temperatures = [
    ...(controle && charg?.definition ? preuvesControle(chargZones ?? charg).map((t) => ({ ...t, libelle: `Camion · ${t.libelle}`, medias: charg.medias })) : []),
    ...preuves.map((t) => ({ ...t, medias: liv?.medias })),
  ].filter((t) => t.genre === 'temperature');
  for (const t of temperatures) {
    const media = (t.medias || []).find((m) => m.id === t.mediaId);
    if (!media) continue;
    const src = await resoudreSrcMedia(media, blobsLocaux);
    toutesPhotos.push({ src, libelle: `${t.libelle} · ${t.valeur}`, heure: media.pris_le ? formaterHeure(media.pris_le) : '' });
  }

  const wrap = el('div', { attrs: { id: 'lv-impression' } });
  const corpsImpression = el('div', { className: 'imp-corps' });

  // 2.2 En-tête
  const statutLiv = liv?.statut || (arret?.statut === 'echec' ? 'echec' : null);
  let pastille;
  if (statutLiv === 'verrouillee') {
    pastille = el('span', {
      className: 'imp-badge imp-badge--ok',
      text: `Validée et verrouillée${hFin ? ` · ${hFin}` : ''}`,
    });
  } else if (statutLiv === 'echec' || arret?.statut === 'echec') {
    const { motif: motifEchec } = infosEchec(arret, liv);
    pastille = el('span', {
      className: 'imp-badge imp-badge--ko',
      text: `${libelleActivite('echec', 'Échec de livraison')}${motifEchec ? ` · ${motifEchec}` : ''}`,
    });
  } else {
    pastille = el('span', { className: 'imp-badge imp-badge--neutre', text: 'Non terminée' });
  }

  const logoSrc = new URL('assets/brand/prime-logo.svg', document.baseURI).href;
  const entete = el('header', { className: 'imp-head' }, [
    el('img', { className: 'imp-logo', attrs: { src: logoSrc, alt: 'Prime Logistics' } }),
    el('div', { className: 'imp-head-droite' }, [
      el('div', { className: 'imp-titre', text: 'FICHE DE LIVRAISON' }),
      el('div', { className: 'imp-ref', text: `N° ${ref8}` }),
      pastille,
    ]),
  ]);
  corpsImpression.append(entete);

  // 2.3 Deux cartes d'identité côte à côte
  const activite = activiteDeLaFiche(fiche);
  const typeTexte = point.type === 'boutique'
    ? libelleTypePoint('boutique', activite)
    : (point.enseigne && aEnseigne(activite) ? `${libelleTypePoint('magasin', activite)} · ${point.enseigne}` : libelleTypePoint('magasin', activite));
  const cartePoint = el('div', { className: 'imp-card' }, [
    el('div', { className: 'imp-card-cap', text: 'POINT DE LIVRAISON' }),
    el('div', { className: 'imp-point-titre' }, [
      point.numero ? el('span', { className: 'imp-point-num', text: String(point.numero) }) : null,
      el('span', { className: 'imp-point-nom', text: point.nom || 'Point' }),
    ]),
    point.adresse ? el('div', { className: 'imp-point-adr', text: point.adresse }) : null,
    el('div', { className: 'imp-point-type', text: typeTexte }),
  ]);

  const lignesTournee = [
    ['Date', formaterDateFr(tour.date)],
    ['Tournée', tour.nom || '—'],
    ['Chauffeur', tour.chauffeur_nom || '—'],
    ...(prep?.prepare_par ? [['Préparé par', nomCourtPrenomInit(prep.prepare_par)]] : []),
    ['Arrivée → fin', hArr && hFin ? `${hArr} → ${hFin}` : (hArr || hFin || '—')],
    ['Temps sur place', dur !== null ? `${dur} min` : '—'],
  ];
  const carteTournee = el('div', { className: 'imp-card' }, [
    el('div', { className: 'imp-card-cap', text: 'TOURNÉE' }),
    el('table', { className: 'imp-meta-tbl' }, [
      el('tbody', {}, lignesTournee.map(([k, v]) => el('tr', {}, [
        el('td', { className: 'imp-meta-lbl', text: k }),
        el('td', { className: 'imp-meta-val', text: v }),
      ]))),
    ]),
  ]);
  corpsImpression.append(el('section', { className: 'imp-cards' }, [cartePoint, carteTournee]));

  // 2.4 Bandeau de chiffres
  const kpis = [
    el('div', { className: 'imp-kpi' }, [
      el('div', { className: 'imp-kpi-lbl', text: 'PRODUITS LIVRÉS' }),
      el('div', { className: 'imp-kpi-val', text: String(tot.totalBlLivre) }),
    ]),
    el('div', { className: 'imp-kpi' }, [
      el('div', { className: 'imp-kpi-lbl', text: 'ÉCARTS BL' }),
      el('div', { className: `imp-kpi-val ${tot.totalEcarts > 0 ? 'is-rouge' : 'is-vert'}`, text: String(tot.totalEcarts) }),
    ]),
  ];
  if (inclutPerimes) {
    kpis.push(el('div', { className: 'imp-kpi' }, [
      el('div', { className: 'imp-kpi-lbl', text: 'PÉRIMÉS RETIRÉS' }),
      el('div', { className: 'imp-kpi-val', text: String(tot.totalPerimes) }),
    ]));
  }
  kpis.push(el('div', { className: 'imp-kpi' }, [
    el('div', { className: 'imp-kpi-lbl', text: 'PHOTOS' }),
    el('div', { className: 'imp-kpi-val', text: String(toutesPhotos.length) }),
  ]));
  if (estFicheEtapes(fiche)) {
    if (statutLiv === 'echec' || arret?.statut === 'echec') {
      corpsImpression.append(construireCarteEchec(arret, liv));
    }
    const sectionsPdf = await construireSectionsEtapes(fiche, blobsLocaux, { pourPdf: true });
    corpsImpression.append(sectionsPdf);
  } else {
    const estColis = estFicheColis(fiche);
    if (statutLiv === 'echec' || arret?.statut === 'echec') {
      corpsImpression.append(construireCarteEchec(arret, liv));
    }
  const remise = remiseColis(liv);
  if (!estColis) corpsImpression.append(el('section', { className: `imp-kpis ${inclutPerimes ? 'c4' : 'c3'}` }, kpis));

  if (temperatures.length) {
    const rang = (cellules, classe = '') => el('div', { className: `ch-tab__rang${classe}` }, cellules.map((c) => el('span', { text: c })));
    corpsImpression.append(
      el('div', { className: 'imp-sec-head' }, [el('h2', { text: 'Températures' })]),
      el('div', { className: 'ch-tab ch-tab--temp' }, [
        rang(['Relevé', 'Seuil', 'Valeur', 'Décision et note'], ' is-tete'),
        ...temperatures.map((t) => rang([t.libelle, t.seuil.replace('Seuil ', ''), t.valeur, t.suite], t.haut ? ' is-haut' : '')),
      ]),
    );
  }
  for (const consignes of preuves.filter((p) => p.genre === 'consignes')) {
    corpsImpression.append(
      el('div', { className: 'imp-sec-head' }, [el('h2', { text: consignes.action?.titre_resume === 'SUPPORTS' ? 'Supports' : 'Consignes' })]),
      tableauConsignes(consignes.lignes, fiche.consignes_soldes ?? null, consignes.action),
    );
  }

  // 2.5 Bon de livraison, ou colis
  const blocDetail = bloc(estColis ? 'scan_unites' : 'liste_bl_modifiable');
  corpsImpression.append(blocDetail.fiche(null, {
    lignes: liv?.lignes || [], unites: fiche.unites ?? [], preparation: prep, remise, definition: liv?.definition, activite, reservees: codesReserves(liv),
  }, 'pdf'));

  if (estColis && uniteActivite(activite).poids) {
    const heuresSuivies = heuresPesees(liv, arret);
    const attente = preuvesPesees(liv).find((p) => p.genre === 'attente');
    if (heuresSuivies.length) {
      corpsImpression.append(
        el('div', { className: 'imp-sec-head' }, [el('h2', { text: 'Heures' })]),
        el('p', { className: 'imp-charg-ligne', text: [
          ...heuresSuivies.map(([quand, libelle]) => `${quand} ${libelle}`),
          attente ? `Attente à quai ${formaterDuree(attente.minutes)}` : null,
        ].filter(Boolean).join(' · ') }),
      );
    }
    const reserves = reservesDe(liv?.definition, liv);
    if (reserves.length) {
      const medias = new Map((liv?.medias || []).map((m) => [m.id, m]));
      const vignettes = [];
      for (const r of reserves) {
        const media = r.media_id ? medias.get(r.media_id) : null;
        const src = media ? await resoudreSrcMedia(media, blobsLocaux) : null;
        vignettes.push(el('div', { className: 'imp-shot' }, [
          src ? el('div', { className: 'imp-shot-media' }, [el('img', { attrs: { src, alt: `Réserve : ${r.libelle}` } })]) : null,
          el('div', { className: 'imp-shot-l1', text: `${r.libelle} · ${r.code}` }),
          el('div', { className: 'imp-shot-l2', text: r.description }),
        ].filter(Boolean)));
      }
      const grille = el('div', { className: 'imp-grid' });
      for (let i = 0; i < vignettes.length; i += 3) grille.append(el('div', { className: 'imp-grid-row' }, vignettes.slice(i, i + 3)));
      corpsImpression.append(el('div', { className: 'imp-sec-head' }, [el('h2', { text: 'Réserves' })]), grille);
    }
  }

  if (zonesDe(liv?.definition).length) {
    const { surveilles, autres } = await sectionsZones(fiche, blobsLocaux);
    corpsImpression.append(...surveilles, ...autres);
  }
  if (!utiliseBloc(liv?.definition, 'reserves')) corpsImpression.append(...encadresSignalements(fiche));

  // 2.6 Périmés retirés
  if (inclutPerimes && perimes.length > 0) corpsImpression.append(bloc('saisie_produits').fiche(null, { lignes: liv?.lignes || [] }, 'pdf'));

  // 2.7 Chargement au dépôt
  if (charg) {
    const hDeb = formaterHeure(charg.debut);
    const hFinC = formaterHeure(charg.fin);
    const mediaTemp = (charg.medias || []).find((m) => m.action === 'photo_temp_camion' && m.temperature !== null && m.temperature !== undefined)
      || (charg.medias || []).find((m) => m.temperature !== null && m.temperature !== undefined);
    const partiesCharg = [];
    if (hDeb && hFinC) partiesCharg.push(`Chargé de ${hDeb} à ${hFinC}`);
    else if (hDeb) partiesCharg.push(`Chargé à ${hDeb}`);
    if (charg.cagettes !== null && charg.cagettes !== undefined) {
      partiesCharg.push(`${texteQuantite(fiche, charg.cagettes)} pour ce point`);
    }
    if (mediaTemp) {
      partiesCharg.push(`Camion ${formaterTempFr(mediaTemp.temperature)} °C`);
    }
    if (partiesCharg.length > 0) {
      corpsImpression.append(
        el('div', { className: 'imp-sec-head' }, [el('h2', { text: 'Chargement au dépôt' })]),
        el('p', { className: 'imp-charg-ligne', text: partiesCharg.join(' · ') }),
      );
    }
  }

  // 2.8 Photos
  if (toutesPhotos.length > 0) {
    corpsImpression.append(el('div', { className: 'imp-sec-head' }, [el('h2', { text: 'Photos' })]));
    const grid = el('div', { className: 'imp-grid' });
    for (let i = 0; i < toutesPhotos.length; i += 3) {
      const rangee = el('div', { className: 'imp-grid-row' });
      for (const t of toutesPhotos.slice(i, i + 3)) {
        const visuel = t.src
          ? el('div', { className: 'imp-shot-media' }, [el('img', { attrs: { src: t.src, alt: t.libelle } })])
          : el('div', {
            className: 'imp-shot-placeholder',
            text: t.purgee
              ? `Photo supprimée (conservation ${t.conservationJ} jours)`
              : "Photo en cours d'envoi",
          });
        const metaParties = [
          t.heure || '',
          t.temperature !== null && t.temperature !== undefined ? `${formaterTempFr(t.temperature)} °C` : '',
        ].filter(Boolean);
        rangee.append(el('div', { className: 'imp-shot' }, [
          visuel,
          el('div', { className: 'imp-shot-l1', text: t.libelle }),
          metaParties.length > 0 ? el('div', { className: 'imp-shot-l2', text: metaParties.join(' · ') }) : null,
        ]));
      }
      grid.append(rangee);
    }
    corpsImpression.append(grid);
  }

  // 2.9 Bloc final Validation
  const commentairePdf = extraireCommentaire(liv);
  const sigMedia = mediaSignature(liv);
  const srcSig = sigMedia ? await resoudreSrcMedia(sigMedia, blobsLocaux) : null;
  const dateSig = liv?.verrouille_le || sigMedia?.pris_le || '';

  const sansSignataire = controle && !utiliseBloc(liv?.definition, 'signature');
  let sigBoxContenu;
  if (sansSignataire) {
    sigBoxContenu = el('span', { className: 'imp-sec', text: 'Dépose sans présence' });
  } else if (remise.sansSignature) {
    sigBoxContenu = el('span', { className: 'imp-sec', text: texteSansSignature(remise.mode) });
  } else if (srcSig) {
    sigBoxContenu = el('img', { className: 'imp-sig-img', attrs: { src: srcSig, alt: 'Signature du responsable' } });
  } else if (liv?.statut === 'verrouillee' && !sigMedia && estAuDelaConservation(liv?.verrouille_le, conservationJ)) {
    sigBoxContenu = el('span', { className: 'imp-sec', text: `Signature supprimée (conservation ${conservationJ} jours)` });
  } else {
    sigBoxContenu = el('span', { className: 'imp-sec', text: "Signature en cours d'envoi" });
  }

  const blocValidation = el('section', { className: 'imp-validation' }, [
    el('div', { className: 'imp-val-col' }, [
      el('div', { className: 'imp-val-cap', text: 'COMMENTAIRE' }),
      el('div', {
        className: `imp-comment-box${commentairePdf ? '' : ' is-vide'}`,
        text: commentairePdf || 'Aucun commentaire',
      }),
    ]),
    el('div', { className: 'imp-val-col' }, [
      el('div', { className: 'imp-val-cap', text: 'SIGNATURE DU RESPONSABLE' }),
      el('div', { className: 'imp-sig-box' }, [sigBoxContenu]),
      el('div', { className: 'imp-sig-nom', text: `Nom : ${liv?.responsable_nom || '—'}` }),
      dateSig ? el('div', { className: 'imp-sig-date', text: `Signé le ${formaterDateHeureFr(dateSig)}` }) : null,
    ]),
  ]);
  corpsImpression.append(blocValidation);
  }

  // 2.10 Pied de page fixe
  wrap.append(
    corpsImpression,
    el('footer', { className: 'imp-footer' }, [
      el('span', { text: `Prime Logistics · fiche n° ${ref8}` }),
      el('span', { text: `Document généré le ${formaterDateHeureFr(new Date())}` }),
    ]),
  );

  document.body.append(wrap);
  document.body.classList.add('lv-impression');

  await attendreImages(wrap, 5000);

  const ancienTitre = document.title;
  document.title = nomFichierPdf(point, tour);

  const nettoyerImpression = () => {
    document.title = ancienTitre;
    document.body.classList.remove('lv-impression');
    wrap.remove();
  };
  window.addEventListener('afterprint', nettoyerImpression, { once: true });
  window.print();
}

/** Unités pesées : les heures de la livraison ; « À quai » manque pour un arrêt sans quai. */
function heuresPesees(liv, arret) {
  const quai = preuvesPesees(liv).find((p) => p.genre === 'quai');
  const debut = (liv?.definition?.etapes ?? []).flatMap((e) => (e.actions ?? []).filter((a) => a.bloc === 'attente')
    .map((a) => liv.reponses?.[e.code]?.[a.code]?.debut_le)).find(Boolean);
  return [
    [liv?.ouverte_le || arret.arrivee_reelle, 'Arrivé sur le site'],
    [quai?.le, `À quai, quai ${quai?.numero}`],
    [debut, 'Début du déchargement'],
    [liv?.verrouille_le, 'Signature'],
  ].filter(([quand]) => quand).map(([quand, libelle]) => [formaterHeure(quand), libelle]);
}

const codesReserves = (liv) => new Set(reservesDe(liv?.definition, liv).map((r) => r.code));

/** V1.7.0.1 : fiche d'un point livré en colis, sur le bureau. */
async function ouvrirFicheBureauColis(root, fiche, blobsLocaux, surFermer) {
  const point = fiche.point || {};
  const arret = fiche.arret || {};
  const tournee = fiche.tournee || {};
  const liv = fiche.livraison;
  const charg = fiche.chargement;
  const unites = fiche.unites ?? [];
  const activite = activiteDeLaFiche(fiche);
  const zones = zonesDe(liv?.definition).length ? await sectionsZones(fiche, blobsLocaux) : null;
  const mediasRemise = (liv?.medias || []).filter((m) => !zones?.thermometres.has(m.id));
  const hArr = formaterHeure(liv?.ouverte_le || arret.arrivee_reelle);
  const hFin = formaterHeure(liv?.verrouille_le || arret.fin_sur_place);
  const heures = hArr && hFin ? `${hArr} → ${hFin}` : (hArr || hFin || '');
  const debutMs = Date.parse(String(liv?.ouverte_le || arret.arrivee_reelle || '').replace(' ', 'T'));
  const finMs = Date.parse(String(liv?.verrouille_le || arret.fin_sur_place || '').replace(' ', 'T'));
  const surPlace = Number.isFinite(debutMs) && Number.isFinite(finMs) && finMs >= debutMs
    ? `${Math.max(1, Math.round((finMs - debutMs) / 60000))} min` : '—';
  const type = point.type ? libelleTypePoint(point.type, activite) : '';
  const unite = uniteActivite(activite);
  const collecte = estSensCollecte(activite);
  const pesees = Boolean(unite.poids) && !collecte;

  const win = el('section', { className: 'lg win lg-fiche co-fb', attrs: { role: 'dialog', 'aria-label': collecte ? 'Fiche de collecte' : 'Fiche de livraison' } });
  win.style.cssText = 'position:fixed;display:flex;flex-direction:column;z-index:481';
  win._surFermer = surFermer;

  const tb = el('div', { className: 'tb' }, [
    el('span', { className: 'tb-title ell', text: `${collecte ? 'Collecte' : 'Livraison'} · arrêt ${numeroArret(arret)}` }),
    construireStatutTag(liv, arret),
  ].filter(Boolean));
  tb.style.height = '52px';

  const entete = el('div', { className: 'co-fb__tete' }, [
    el('span', { className: 'co-fb__num', text: String(numeroArret(arret)), attrs: { 'aria-hidden': 'true' } }),
    el('div', { className: 'co-fb__qui' }, [
      el('div', { className: 'co-fb__nom', text: point.nom || 'Point' }),
      el('div', { className: 'co-fb__adresse', text: [point.adresse, type].filter(Boolean).join(' · ') }),
    ]),
    el('div', { className: 'co-fb__quand' }, [
      el('div', { text: [tournee.nom, tournee.chauffeur_nom].filter(Boolean).join(' · ') }),
      el('span', { text: [formaterJourCourt(tournee.date || liv?.ouverte_le), heures].filter(Boolean).join(' · ') }),
    ]),
  ]);

  // Colonne gauche : remise, signature, autres photos, puis chargement et commentaire.
  const gauche = el('div', { className: 'co-fb__col' });
  const tuiles = await preparerTuilesPhotos(liv?.definition, liv?.reponses, mediasRemise, blobsLocaux, {
    estValideOuVerrouillee: liv?.statut === 'verrouillee',
    conservationJ: fiche.photos_conservation_j ?? 90,
    dateRef: liv?.verrouille_le || liv?.cloturee_le || null,
  });
  const remise = remiseColis(liv);
  const situee = (liv?.medias || []).some((m) => m.type !== 'signature' && m.lat !== null && m.lat !== undefined);
  if (tuiles.length > 0 || remise.mode) {
    const carte = el('div', { className: 'lv-card co-fb__remise' });
    if (tuiles.length > 0) {
      const principale = creerTuileDom(tuiles[0], { ratio: 'auto', tempTop: '22%', tempSize: '15px' });
      principale.classList.add('co-fb__photo');
      carte.append(principale);
    }
    const mentions = [
      remise.precision || null,
      remise.sansSignature ? 'Déposé sans signature' : null,
      situee ? 'position enregistrée' : null,
    ].filter(Boolean).join(' · ');
    if (remise.mode || mentions) {
      carte.append(el('div', { className: 'co-fb__mode' }, [
        remise.mode ? el('b', { text: remise.mode }) : null,
        mentions ? el('span', { text: mentions }) : null,
      ]));
    }
    gauche.append(carte);
  }
  const cardSig = remise.sansSignature ? null : await construireBlocSignature(fiche, blobsLocaux, { w: 110, h: 50, complet: false });
  if (cardSig) gauche.append(cardSig);
  const titreSection = (texte, droite = '') => el('div', { className: 'lv-cap' }, [el('span', { text: texte }), el('span', { text: droite })]);
  if (!utiliseBloc(liv?.definition, 'reserves')) gauche.prepend(...encadresSignalements(fiche));
  if (pesees) {
    const heuresSuivies = heuresPesees(liv, arret);
    const chronologie = heuresSuivies.length ? el('div', { className: 'lv-card co-carte' }, heuresSuivies.map(([quand, libelle]) => el('div', { className: 'lv-row' }, [
      el('span', { className: 'lv-sub', text: quand }),
      el('span', { className: 'lv-grow', text: libelle }),
    ]))) : null;
    gauche.prepend(...await cartesReserves(liv, unites, blobsLocaux), ...(chronologie ? [chronologie] : []));
  }
  if (zones) gauche.append(...zones.surveilles, ...zones.temperatures, ...zones.autres);
  if (tuiles.length > 1) {
    gauche.append(el('div', { className: 'lv-shots c3' },
      tuiles.slice(1).map((item) => creerTuileDom(item, { ratio: '4/3', tempTop: '20%', tempSize: '14px' }))));
  }
  if (charg) {
    const hDeb = formaterHeure(charg.debut);
    const hFinC = formaterHeure(charg.fin);
    gauche.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: `CHARGEMENT · ${hDeb || '—'}${hFinC ? ` → ${hFinC}` : ''}` }),
      el('span', { text: charg.cagettes !== null && charg.cagettes !== undefined ? texteQuantite(fiche, charg.cagettes).toLocaleUpperCase('fr-FR') : '' }),
    ]));
    const tuilesCh = await preparerTuilesPhotos(null, {}, (charg.medias || []).filter((m) => !zones?.thermometres.has(m.id)), blobsLocaux, {
      modeChargement: true,
      dateRef: charg.fin || charg.debut || null,
    });
    if (tuilesCh.length > 0) {
      gauche.append(el('div', { className: 'lv-shots c3' },
        tuilesCh.map((item) => creerTuileDom(item, { ratio: '4/3', tempTop: '20%', tempSize: '14px' }))));
    }
  }
  const commentaire = construireBlocCommentaire(liv);
  if (commentaire) gauche.append(commentaire);

  // Colonne droite : chiffres, échec éventuel, tableau des colis.
  const chiffre = (libelle, valeur, classe = '') => el('div', {}, [
    el('small', { text: libelle }),
    el('b', { className: classe, text: valeur }),
  ]);
  const preuves = pesees ? preuvesPesees(liv) : [];
  const attente = preuves.find((p) => p.genre === 'attente');
  const remises = unites.filter((u) => estUniteFaite(u, activite));
  const grammes = remises.reduce((somme, u) => somme + (Number(u.poids_g) || 0), 0);
  const dechargeesDepot = collecte ? remises.filter((u) => u.depot_etat === 'decharge').length : 0;
  const aDechargement = collecte && remises.some((u) => Boolean(u.depot_etat));
  const cases = collecte ? [
    chiffre('Enlevées', String(remises.length), 'is-vert'),
    chiffre('Poids', grammes > 0 ? fmtKg(grammes) : '—'),
    aDechargement ? chiffre('Au dépôt', `${dechargeesDepot} sur ${remises.length}`, dechargeesDepot === remises.length ? 'is-vert' : 'is-rouge') : null,
  ].filter(Boolean) : (pesees ? [
    chiffre(titreUnite(activite), `${remises.length} sur ${unites.length}`, remises.length === unites.length ? 'is-vert' : 'is-rouge'),
    grammes > 0 ? chiffre('Poids', `${Math.round(grammes / 1000).toLocaleString('fr-FR')} kg`) : null,
    attente ? chiffre('Attente à quai', formaterDuree(attente.minutes), 'is-ambre') : null,
  ].filter(Boolean) : [
    chiffre(`${titreUnite(activite)} ${accord('remis', 'livrées', activite)}`, `${remises.length} sur ${unites.length}`, 'is-vert'),
    chiffre('À ramener', String(unites.filter((u) => ['retour', 'refuse', 'avarie'].includes(u.statut)).length), 'is-rouge'),
    chiffre('Sur place', surPlace),
  ]);
  const carteCases = el('div', { className: 'lv-card co-chiffres' }, cases);
  carteCases.style.gridTemplateColumns = `repeat(${cases.length}, minmax(0, 1fr))`;
  const droite = el('div', { className: 'co-fb__col' }, [carteCases]);
  const estEchec = arret.statut === 'echec' || liv?.statut === 'echec';
  if (estEchec) {
    const { motif, note } = infosEchec(arret, liv);
    droite.append(el('div', { className: 'lv-card co-fb__echec' }, [
      el('b', { text: `Motif : ${motif || 'Échec'}` }),
      note ? el('span', { text: note }) : null,
    ]));
  }
  if (collecte) {
    if (unites.length) {
      const repB = Object.values(liv?.reponses ?? {}).find((r) => r?.defaut || r?.emballage) ?? {};
      const defauts = extraireDefautsParUnite(String(repB.defaut?.texte ?? ''), unites.map((u) => u.code));
      const aSignaler = [];
      const normales = [];
      for (const u of unites) {
        const res = defauts.par_unite[u.code];
        if (res) aSignaler.push({ u, tag: { txt: 'Réserve', cl: 't-o' }, sous: [u.libelle, res].filter(Boolean).join(' · ') });
        else if (u.depot_etat === 'introuvable') aSignaler.push({ u, tag: { txt: 'Introuvable', cl: 't-r' }, sous: [u.libelle, u.poids_g ? fmtKg(u.poids_g) : null].filter(Boolean).join(' · ') });
        else if (u.depot_etat === 'remis_tiers') aSignaler.push({ u, tag: { txt: 'Remise à un tiers', cl: 't-o' }, sous: [u.libelle, u.poids_g ? fmtKg(u.poids_g) : null].filter(Boolean).join(' · ') });
        else if (u.statut === 'manquant') aSignaler.push({ u, tag: { txt: 'Pas prête', cl: 't-n' }, sous: [u.libelle, u.poids_g ? fmtKg(u.poids_g) : null].filter(Boolean).join(' · ') });
        else normales.push({ u, tag: { txt: 'Enlevée', cl: 't-g' }, sous: [u.libelle, u.poids_g ? fmtKg(u.poids_g) : null].filter(Boolean).join(' · ') });
      }
      const carteUnites = el('div', { className: 'lv-card co-carte' });
      const rendreLigne = ({ u, tag, sous: s }) => el('div', { className: 'lv-row' }, [
        el('span', { className: 'lv-grow' }, [
          el('span', { className: 'co-code', text: u.code }),
          s ? el('span', { className: 'lv-sub co-bloc', text: s }) : null,
        ]),
        el('span', { className: `lv-tag ${tag.cl}`, text: tag.txt }),
      ]);
      let toutVoir = aSignaler.length === 0;
      const peindreUnites = () => {
        const affichees = toutVoir ? [...aSignaler, ...normales] : aSignaler;
        const enfants = [...affichees.map(rendreLigne)];
        if (!toutVoir && normales.length > 0) {
          enfants.push(el('button', {
            type: 'button',
            className: 'lv-row en-ajout-imprevue',
            text: `Voir les ${unites.length} unités`,
            on: { click: () => { toutVoir = true; peindreUnites(); } },
          }));
        }
        carteUnites.replaceChildren(...enfants);
      };
      peindreUnites();
      droite.append(titreSection('UNITÉS'), carteUnites);
    }
  } else {
    droite.append(bloc('scan_unites').fiche(null, { unites, definition: liv?.definition, activite, reservees: codesReserves(liv) }, 'bureau'));
  }
  for (const consignes of preuves.filter((p) => p.genre === 'consignes')) {
    droite.append(el('div', { className: 'lv-cap' }, [el('span', { text: consignes.action?.titre_resume ?? 'CONSIGNES' })]),
      tableauConsignes(consignes.lignes, fiche.consignes_soldes ?? null, consignes.action));
  }

  const corps = el('div', { className: 'win-body co-fb__corps' }, [
    entete,
    el('div', { className: 'co-fb__cols' }, [gauche, droite]),
  ]);

  const deplacer = estEchec && point.id && (tournee.id || tournee.affectation_id)
    ? el('button', {
      type: 'button',
      className: 'lv-pill w sm',
      text: '⇄ Déplacer',
      attrs: { 'aria-label': `Déplacer ${point.nom || 'ce point'} vers une autre tournée`, title: 'Déplacer vers une autre tournée' },
      on: {
        click: () => ouvrirDeplacementPoints({
          lieux: [{ id: point.id, nom: point.nom || 'Point' }],
          source: {
            tournee_id: tournee.id ?? undefined,
            affectation_id: tournee.affectation_id ?? undefined,
            nom: tournee.nom ?? '',
            chauffeur_nom: tournee.chauffeur_nom ?? '',
            statut: tournee.statut ?? 'en_cours',
          },
          date: tournee.date ?? null,
          onFini: () => {
            fermerFicheBureau();
            if (getState().screen === SCREENS.HISTORIQUE) {
              void import('../screens/historique.js').then((m) => m.rafraichirHistorique?.()).catch(() => {});
            }
            void import('../live-direct.js').then((m) => m.chargerEnDirect?.({ initial: false })).catch(() => {});
          },
        }),
      },
    })
    : null;
  const btnBordereau = collecte && remises.length > 0
    ? el('button', {
      type: 'button',
      className: 'lv-pill w sm',
      text: 'Bordereau',
      on: {
        click: async () => {
          if (fiche.bordereau?.id && navigator.onLine) {
            window.open(`api/index.php?action=bordereaux.pdf&id=${encodeURIComponent(fiche.bordereau.id)}`, '_blank', 'noopener');
            return;
          }
          const { ouvrirBordereauCollecte } = await import('./collecte-bordereau.js');
          void ouvrirBordereauCollecte({
            liv: { ...liv, bordereau: fiche.bordereau ?? null },
            arret: { ...arret, label: point.nom, address: point.adresse },
            tour: fiche.tournee,
            unites,
            labelSuivant: 'Fermer',
          });
        },
      },
    })
    : null;
  const pied = el('div', { className: 'co-fb__pied' }, [
    deplacer,
    boutonLettreVoiture({ type: 'point', tourneeId: tournee.id ?? null, affectationId: tournee.affectation_id ?? null, lieuId: point.id ?? null, classe: 'lv-pill w sm' }),
    btnBordereau,
    el('button', { type: 'button', className: 'lv-pill w sm', text: 'Exporter en PDF', on: { click: () => void lancerImpressionPdf(fiche, blobsLocaux) } }),
  ].filter(Boolean));

  win.append(tb, corps, pied);
  root.append(win);
  fenetreBureauActive = win;
  rendreFenetreLibre(win, {
    cleGeo: 'pl.bureau.fiche-colis.v1',
    titreReduit: `${point.nom || 'Point'} · arrêt ${numeroArret(arret)}`,
    geoDefaut: () => {
      const w = Math.min(760, window.innerWidth - 40);
      return { x: Math.max(20, Math.min(340, window.innerWidth - w - 20)), y: 112, w, h: window.innerHeight - 212 };
    },
    surFermer: fermerFicheBureau,
  });
}

async function ouvrirFicheBureau(fiche, blobsLocaux, surFermer) {
  fermerFicheBureau();
  const root = document.getElementById('bureau-root');
  if (!root) return ouvrirFicheMobile(fiche, blobsLocaux, surFermer);

  const point = fiche.point || {};
  const arret = fiche.arret || {};
  const liv = fiche.livraison;
  const charg = fiche.chargement;
  if (estFicheColis(fiche)) {
    await ouvrirFicheBureauColis(root, fiche, blobsLocaux, surFermer);
    return;
  }
  const lignes = liv?.lignes || [];
  const inclutPerimes = aTableauPerimes(fiche);

  const win = el('section', {
    className: 'lg win lg-fiche',
    attrs: { role: 'dialog', 'aria-label': 'Fiche de livraison' },
  });
  win.style.cssText = 'position:fixed;display:flex;flex-direction:column;z-index:481';
  win._surFermer = surFermer;

  const badgeNum = badgeNumero(point);

  const btnPdf = el('button', {
    type: 'button',
    className: 'lv-pill w sm',
    text: 'Exporter PDF',
    on: { click: () => void lancerImpressionPdf(fiche, blobsLocaux) },
  });
  btnPdf.style.flex = 'none';
  // V1.6 : lettre de voiture de ce seul point (masquée si la tournée est inconnue).
  const btnLettre = boutonLettreVoiture({
    type: 'point', tourneeId: fiche.tournee?.id ?? null, affectationId: fiche.tournee?.affectation_id ?? null, lieuId: point.id ?? null, classe: 'lv-pill w sm',
  });
  if (btnLettre) btnLettre.style.flex = 'none';
  // V1.6 (M4) : si l'arrêt est en échec, bouton « ⇄ Déplacer » pour replanifier le point.
  const estEchec = arret?.statut === 'echec' || liv?.statut === 'echec';
  const btnDeplacer = estEchec && point?.id && (fiche.tournee?.id || fiche.tournee?.affectation_id)
    ? el('button', {
      type: 'button',
      className: 'lv-pill w sm',
      attrs: { 'aria-label': `Déplacer ${point.nom || 'ce point'} vers une autre tournée`, title: 'Déplacer vers une autre tournée' },
      text: '⇄ Déplacer',
      on: {
        click: () => {
          ouvrirDeplacementPoints({
            lieux: [{ id: point.id, nom: point.nom || 'Point' }],
            source: {
              tournee_id: fiche.tournee?.id ?? undefined,
              affectation_id: fiche.tournee?.affectation_id ?? undefined,
              nom: fiche.tournee?.nom ?? '',
              chauffeur_nom: fiche.tournee?.chauffeur_nom ?? '',
              statut: fiche.tournee?.statut ?? 'en_cours',
            },
            date: fiche.tournee?.date ?? null,
            onFini: () => {
              fermerFicheBureau();
              if (getState().screen === SCREENS.HISTORIQUE) {
                void import('../screens/historique.js').then((m) => m.rafraichirHistorique?.()).catch(() => {});
              }
              void import('../live-direct.js').then((m) => m.chargerEnDirect?.({ initial: false })).catch(() => {});
            },
          });
        },
      },
    })
    : null;
  if (btnDeplacer) btnDeplacer.style.flex = 'none';

  const titre = el('span', { className: 'tb-title ell', text: `${point.nom || 'Point'} · arrêt ${numeroArret(arret)}` });
  const tb = el('div', { className: 'tb' }, [
    badgeNum,
    titre,
    construireStatutTag(liv, arret, { avecHeure: true }),
    btnDeplacer,
    btnLettre,
    btnPdf,
  ].filter(Boolean));
  tb.style.height = '52px';

  const colG = el('div', {});
  colG.style.cssText = 'display:flex;flex-direction:column;gap:12px;min-width:0';
  const colD = el('div', {});
  colD.style.cssText = 'display:flex;flex-direction:column;gap:12px;min-width:0';

  if (charg) {
    const hDeb = formaterHeure(charg.debut);
    const hFinC = formaterHeure(charg.fin);
    colG.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: `CHARGEMENT · ${hDeb || '—'}${hFinC ? ` → ${hFinC}` : ''}` }),
      el('span', { text: charg.cagettes !== null && charg.cagettes !== undefined ? texteQuantite(fiche, charg.cagettes).toLocaleUpperCase('fr-FR') : '' }),
    ]));
    const tuilesCh = await preparerTuilesPhotos(null, {}, charg.medias || [], blobsLocaux, {
      modeChargement: true,
      dateRef: charg?.fin || charg?.debut || null,
    });
    if (tuilesCh.length > 0) {
      const gCh = el('div', { className: 'lv-shots c3' });
      for (const t of tuilesCh) gCh.append(creerTuileDom(t, { ratio: '4/3', tempTop: '20%', tempSize: '14px' }));
      colG.append(gCh);
    }
  }

  if (estFicheEtapes(fiche)) {
    const sectionsBureau = await construireSectionsEtapes(fiche, blobsLocaux, { pourPdf: false });
    const corpsEtapes = el('div', { className: 'win-body' }, [
      estEchec ? construireCarteEchec(arret, liv) : null,
      sectionsBureau,
    ]);
    corpsEtapes.style.cssText = 'display:flex;flex-direction:column;gap:12px;padding:14px;overflow-y:auto;flex:1;min-height:0';
    win.append(tb, corpsEtapes);
    root.append(win);
    fenetreBureauActive = win;
    rendreFenetreLibre(win, {
      cleGeo: 'pl.bureau.fiche.v1',
      titreReduit: `${point.nom || 'Point'} · arrêt ${numeroArret(arret)}`,
      geoDefaut: () => ({ x: 424, y: 44, w: Math.min(720, window.innerWidth - 440), h: window.innerHeight - 144 }),
      surFermer: fermerFicheBureau,
    });
    return;
  }

  const hArr = formaterHeure(liv?.ouverte_le || arret.arrivee_reelle);
  const hFin = formaterHeure(liv?.verrouille_le || arret.fin_sur_place);
  const tuilesLiv = await preparerTuilesPhotos(liv?.definition, liv?.reponses, liv?.medias || [], blobsLocaux, {
    estValideOuVerrouillee: liv?.statut === 'verrouillee',
    conservationJ: fiche.photos_conservation_j ?? 90,
    dateRef: liv?.verrouille_le || liv?.cloturee_le || null,
  });
  colG.append(el('div', { className: 'lv-cap' }, [
    el('span', { text: `LIVRAISON · ${hArr || '—'}${hFin ? ` → ${hFin}` : ''}` }),
    el('span', { text: `${tuilesLiv.length} PHOTO${tuilesLiv.length > 1 ? 'S' : ''}` }),
  ]));
  if (tuilesLiv.length > 0) {
    const gLiv = el('div', { className: 'lv-shots c3' });
    for (const t of tuilesLiv) gLiv.append(creerTuileDom(t, { ratio: '4/3', tempTop: '20%', tempSize: '14px' }));
    colG.append(gLiv);
  }
  const blocComBureau = construireBlocCommentaire(liv);
  if (blocComBureau) colG.append(blocComBureau);
  const sansSignataire = estFicheControle(fiche) && !utiliseBloc(liv?.definition, 'signature');
  const cardSig = sansSignataire ? null : await construireBlocSignature(fiche, blobsLocaux, { w: 110, h: 50, complet: false });
  if (cardSig) colG.append(cardSig);

  if (estFicheControle(fiche)) {
    await colonnesControle(fiche, blobsLocaux, colG, colD);
  } else {
    colD.append(construireCarteStats(lignes, inclutPerimes));
  }

  const donneesBloc = { lignes, preparation: fiche.preparation };
  if (!estFicheControle(fiche)) colD.append(bloc('liste_bl_modifiable').fiche(null, donneesBloc, 'bureau'));
  if (inclutPerimes) colD.append(bloc('saisie_produits').fiche(null, donneesBloc, 'bureau'));

  const corps = el('div', { className: 'win-body lg-fiche__cols' }, [colG, colD]);
  if (estEchec) colD.prepend(construireCarteEchec(arret, liv));
  corps.style.cssText = 'gap:14px;padding:14px;overflow-y:auto;align-items:start;flex:1;min-height:0';

  win.append(tb, corps);
  root.append(win);
  fenetreBureauActive = win;
  rendreFenetreLibre(win, {
    cleGeo: 'pl.bureau.fiche.v1',
    titreReduit: `${point.nom || 'Point'} · arrêt ${numeroArret(arret)}`,
    geoDefaut: () => ({ x: 424, y: 44, w: Math.min(720, window.innerWidth - 440), h: window.innerHeight - 144 }),
    surFermer: fermerFicheBureau,
  });
}

/**
 * Ouvre la fiche de consultation d'un arrêt (chauffeur, admin ou dispatcher).
 */
export async function ouvrirFicheLivraison({ arretId, stop = null, tour = null, surFermer = null } = {}) {
  if (!arretId) return false;
  viderUrlsBlobs();

  let fiche = null;
  if (estEnLigne()) {
    try {
      fiche = await apiRequest('livraison.fiche', { arret_id: arretId });
    } catch {
      fiche = null;
    }
  }

  const blobsLocaux = new Map();
  if (!fiche) {
    try {
      const stock = await import('./stockage.js');
      const livLocale = await stock.lireLivraison(arretId);
      if (livLocale) {
        for (const m of livLocale.medias || []) {
          const rec = await stock.lirePhotoBlob(m.id).catch(() => null);
          if (rec) blobsLocaux.set(m.id, rec);
        }
        const chargLocal = tour?.id ? await stock.lireChargement(tour.id).catch(() => null) : null;
        fiche = {
          photos_conservation_j: 90,
          point: {
            id: stop?.placeId ?? livLocale.lieu_id ?? null,
            numero: stop?.numero ?? livLocale.point_snapshot?.numero ?? null,
            nom: stop?.nom ?? livLocale.point_snapshot?.nom ?? 'Point',
            adresse: stop?.label ?? livLocale.point_snapshot?.adresse ?? '',
            type: stop?.type ?? livLocale.point_snapshot?.type ?? 'magasin',
          },
          tournee: {
            id: tour?.id ?? livLocale.tournee_id ?? null,
            nom: tour?.tourTypeName ?? 'Tournée',
            date: dateLocaleIso(),
            chauffeur_nom: null,
          },
          arret: {
            id: arretId,
            position: Number.isInteger(stop?.order) ? Math.max(0, stop.order - 1) : 0,
            arrivee_reelle: stop?.arrivedAt ?? livLocale.ouverte_le,
            fin_sur_place: stop?.doneAt ?? stop?.failedAt ?? livLocale.cloturee_le,
            statut: stop?.status === 'failed' ? 'echec' : 'livre',
            motif_echec: texteEchec(stop?.failReason) || texteEchec(livLocale.reponses?._echec?.motif) || null,
            note: texteEchec(stop?.failNote) || texteEchec(livLocale.reponses?._echec?.note) || null,
          },
          livraison: {
            ...livLocale,
            definition: livLocale.definition ?? null,
            reponses: livLocale.reponses ?? {},
          },
          chargement: chargLocal,
          preparation: stop?.preparation ?? null,
          unites: livLocale.unites ?? [],
        };
      }
    } catch {
      fiche = null;
    }
  }

  if (!fiche) {
    show({ icon: 'warning', title: 'Fiche disponible une fois en ligne.', duration: 3500 });
    return false;
  }

  if (!fiche.livraison && fiche.arret?.statut !== 'echec') {
    show({ icon: 'info', title: 'Aucune fiche de livraison pour cet arrêt.', duration: 2800 });
    return false;
  }

  if (estBureau()) {
    marquerFicheVue(arretId);
    await ouvrirFicheBureau(fiche, blobsLocaux, surFermer);
  } else {
    await ouvrirFicheMobile(fiche, blobsLocaux, surFermer);
  }
  return true;
}
