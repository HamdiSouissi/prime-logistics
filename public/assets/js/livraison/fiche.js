// Consultation des fiches de livraison : mobile (§10.2), bureau 720 px et export PDF (§10.3).

import { boutonLettreVoiture } from '../lettre-voiture.js';
import { ouvrirDeplacementPoints } from '../ui/deplacer-points.js';
import { el } from '../ui/dom.js';
import { rendreFenetreLibre } from '../ui/fenetre-libre.js';
import { apiRequest } from '../api.js';
import { estEnLigne } from '../connectivite.js';
import { SCREENS, getState } from '../state.js';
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
import { actionApplicable, motifCourt, totauxLivraison } from './moteur.js';
import { LIBELLES_STATUT } from './unites.js';
import { dateLocaleIso } from '../ui/format.js';
import { aEnseigne, libelleTypePoint } from '../activite-config.js';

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

/** V1.7.0.1 : fiche d'une remise de colis (tableau des colis à la place du BL). */
function estFicheColis(fiche) {
  const definition = fiche.livraison?.definition;
  if ((definition?.etapes ?? []).some((e) => (e.actions ?? []).some((a) => a.bloc === 'scan_unites'))) return true;
  return Boolean(fiche.unites?.length) && !(fiche.livraison?.lignes ?? []).length;
}

/** Mode de remise, précision et absence de signature, lus dans la définition enregistrée avec la livraison. */
function remiseColis(liv) {
  const resultat = { mode: '', precision: '', sansSignature: false };
  for (const etape of liv?.definition?.etapes ?? []) {
    for (const action of etape.actions ?? []) {
      const reponse = liv.reponses?.[etape.code]?.[action.code];
      if (action.bloc === 'choix') {
        resultat.mode = (action.options ?? []).find((o) => o.code === reponse?.valeur)?.libelle ?? '';
      } else if (action.bloc === 'texte' && etape.regle !== 'cloture' && reponse?.texte) {
        resultat.precision = String(reponse.texte);
      } else if (action.bloc === 'signature' && action.si) {
        resultat.sansSignature = liv.statut === 'verrouillee' && !actionApplicable(action, liv.reponses);
      }
    }
  }
  return resultat;
}

const texteSansSignature = (mode) => `Déposé sans signature${mode ? ` · ${mode}` : ''}`;

function raisonColis(unite) {
  return [unite.motif, unite.note].filter(Boolean).join(' · ');
}

async function construireBlocSignature(fiche, blobsLocaux, { w = 120, h = 56, complet = true } = {}) {
  const liv = fiche.livraison;
  if (!liv) return null;
  const remise = remiseColis(liv);
  if (remise.sansSignature) {
    return el('div', { className: 'lv-card' }, [el('div', { className: 'lv-row' }, [el('span', { className: 'lv-ttl', text: texteSansSignature(remise.mode) })])]);
  }
  const sigMedia = (liv.medias || []).find((m) => m.type === 'signature' || m.action === 'signature') || null;
  const srcSig = sigMedia ? await resoudreSrcMedia(sigMedia, blobsLocaux) : null;
  const heureSig = formaterHeure(liv.verrouille_le || sigMedia?.pris_le || '');
  const nomResp = liv.responsable_nom || '—';

  const sousTxt = complet
    ? `Responsable${heureSig ? ` · signé à ${heureSig}` : ''}`
    : `Responsable${heureSig ? ` · ${heureSig}` : ''}`;

  let visuel = null;
  if (srcSig) {
    visuel = el('img', { attrs: { src: srcSig, alt: 'Signature' } });
    visuel.style.cssText = `width:${w}px;height:${h}px;object-fit:contain;flex:none;background:#fff;border-radius:8px;border:.5px solid rgba(0,0,0,.1)`;
  } else if (liv.statut === 'verrouillee') {
    const conservationJ = fiche.photos_conservation_j ?? 90;
    if (!sigMedia && estAuDelaConservation(liv.verrouille_le, conservationJ)) {
      visuel = el('div', {
        className: 'lv-sub',
        text: `Signature supprimée (conservation ${conservationJ} jours)`,
      });
      visuel.style.cssText = `width:${w}px;font-size:11px;flex:none`;
    } else {
      const ico = iconeLv('fleche-haut', { taille: 12, couleur: '#6C6C70', epaisseur: 2.4 });
      ico.classList.add('lv-sync-arrow');
      visuel = el('div', { className: 'lv-sub' }, [ico, document.createTextNode('Envoi en cours…')]);
      visuel.style.cssText = `width:${w}px;font-size:11px;flex:none;display:inline-flex;align-items:center;gap:4px`;
    }
  }

  const card = el('div', { className: 'lv-card' }, [
    visuel,
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'lv-ttl', text: nomResp }),
      el('div', { className: 'lv-sub', text: sousTxt, attrs: { style: 'font-size:12px' } }),
    ]),
  ]);
  card.style.cssText = 'display:flex;align-items:center;gap:12px;padding:10px 12px';
  return card;
}

function construireTableauxResumeLecture(lignes, inclutPerimes, aPrepa) {
  const wrap = el('div', {});
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:12px';
  const tot = totauxLivraison(lignes);

  if (inclutPerimes) {
    const perimes = lignes.filter((l) => l.type === 'perime');
    wrap.append(el('div', { className: 'lv-cap' }, [el('span', { text: 'PRODUITS RETIRÉS · PÉRIMÉS' }), el('span', { text: 'QTÉ' })]));
    const cP = el('div', { className: 'lv-card' });
    if (perimes.length === 0) {
      cP.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [el('span', { className: 'lv-sub', text: 'Aucun périmé' })]));
    } else {
      for (const l of perimes) {
        cP.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [
          el('span', { className: 'lv-grow lv-ttl', text: l.libelle, attrs: { style: 'font-weight:500;font-size:14px' } }),
          el('b', { text: String(l.qte_finale) }),
        ]));
      }
    }
    cP.append(el('div', {
      className: 'lv-row',
      attrs: { style: 'min-height:42px;border-top:1px solid rgba(0,0,0,.25);background:rgba(255,228,228,.6);border-radius:0 0 14px 14px' },
    }, [
      el('span', { className: 'lv-grow lv-ttl', text: 'Total retiré' }),
      el('b', { text: String(tot.totalPerimes), attrs: { style: 'font-size:17px;color:#A4262C' } }),
    ]));
    wrap.append(cP);
  }

  const bl = lignes.filter((l) => l.type === 'bl');
  wrap.append(el('div', { className: 'lv-cap' }, [el('span', { text: 'PRODUITS LIVRÉS · BL' }), el('span', { text: 'QTÉ' })]));
  const cB = el('div', { className: 'lv-card' });
  for (const l of bl) {
    const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
    const ecart = !ajoutee && Number(l.qte_finale) !== Number(l.qte_initiale);
    const badge = ajoutee
      ? el('span', { className: 'lv-tag t-o', text: 'Ajouté' })
      : ecart
        ? el('span', { className: 'lv-tag t-o' }, [
          el('span', { className: 'lv-strike', text: String(l.qte_initiale) }),
          document.createTextNode(` → ${l.qte_finale}${l.motif ? ` · ${l.motif_court || motifCourt(l.motif)}` : ''}`),
        ])
        : null;
    cB.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [
      el('span', { className: 'lv-grow lv-ttl', text: l.libelle, attrs: { style: 'font-weight:500;font-size:14px' } }),
      badge,
      el('b', { text: String(l.qte_finale), attrs: { style: 'min-width:18px;text-align:right' } }),
    ]));
  }
  cB.append(el('div', {
    className: 'lv-row',
    attrs: { style: 'min-height:42px;border-top:1px solid rgba(0,0,0,.25);background:rgba(230,244,234,.7);border-radius:0 0 14px 14px' },
  }, [
    el('span', { className: 'lv-grow lv-ttl', text: 'Total livré' }),
    aPrepa ? el('span', { className: 'lv-sub', text: `prévu ${tot.totalBlPrevu}`, attrs: { style: 'font-size:12px' } }) : null,
    el('b', { text: String(tot.totalBlLivre), attrs: { style: 'font-size:17px;color:#1E6B32' } }),
  ]));
  wrap.append(cB);
  return wrap;
}

/** V1.7.0.1 — Fiche sur téléphone d'une remise de colis. */
async function ouvrirFicheMobileColis(fiche, blobsLocaux, surFermer) {
  let feuille = null;
  const liv = fiche.livraison;
  const arret = fiche.arret || {};
  const point = fiche.point || {};
  const unites = fiche.unites ?? [];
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

  const corps = el('div', { className: 'lv-body' }, [
    enteteColis({ numero: numeroArret(arret), nom: point.nom || '', sous, nombre: unites.length }),
    el('div', { className: 'lv-card co-carte co-chiffres c2' }, [
      chiffre('Colis remis', `${unites.filter((u) => u.statut === 'livre').length} sur ${unites.length}`, 'is-vert'),
      chiffre('À ramener', String(unites.filter((u) => ['retour', 'refuse', 'avarie'].includes(u.statut)).length), 'is-rouge'),
    ]),
  ]);

  if (arret.statut === 'echec' || liv?.statut === 'echec') {
    const motif = arret.motif_echec || liv?.reponses?._echec?.motif || 'Échec';
    const note = arret.note || liv?.reponses?._echec?.note || '';
    corps.append(el('div', { className: 'lv-card co-carte' }, [
      el('div', { className: 'lv-row' }, [
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'lv-ttl', text: `Motif : ${motif}` }),
          note ? el('div', { className: 'lv-sub', text: note }) : null,
        ]),
      ]),
    ]));
  }

  // Remise : photo, mode, signature. Les autres photos suivent la photo principale.
  const tuiles = await preparerTuilesPhotos(liv?.definition, liv?.reponses, liv?.medias || [], blobsLocaux, {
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

  const carteColis = el('div', { className: 'lv-card co-carte' });
  if (unites.length === 0) {
    carteColis.append(el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun colis' })]));
  }
  for (const u of unites) {
    const etat = LIBELLES_STATUT[u.statut] ?? LIBELLES_STATUT.attendu;
    const raison = raisonColis(u);
    carteColis.append(el('div', { className: 'lv-row' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'co-code', text: u.code }),
        u.libelle ? el('div', { className: 'lv-sub', text: u.libelle }) : null,
        raison ? el('div', { className: 'lv-sub', text: raison }) : null,
      ]),
      el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte }),
    ]));
  }
  corps.append(titreSection('COLIS'), carteColis);

  const blocCom = construireBlocCommentaire(liv);
  if (blocCom) corps.append(blocCom);

  const contenu = el('div', { className: 'lv-sheet-inner' }, [
    enteteFeuille(`Livraison · arrêt ${numeroArret(arret)}`, { tag: construireStatutTag(liv, arret), fermer }),
    corps,
    el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w co-pill', text: 'Fermer', on: { click: fermer } }),
    ]),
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
  if (estFicheColis(fiche)) return ouvrirFicheMobileColis(fiche, blobsLocaux, surFermer);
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
    const motif = arret.motif_echec || liv?.reponses?._echec?.motif || 'Échec';
    const note = arret.note || liv?.reponses?._echec?.note || '';
    corps.append(el('div', { className: 'lv-card' }, [
      el('div', { className: 'lv-row' }, [
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'lv-ttl', text: `Motif : ${motif}` }),
          note ? el('div', { className: 'lv-sub', text: note }) : null,
        ]),
      ]),
    ]));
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

function nomCourtPrenomInit(nom) {
  const parties = String(nom || '').trim().split(/\s+/).filter(Boolean);
  if (parties.length <= 1) return parties[0] || '';
  return `${parties[0]} ${parties[parties.length - 1].charAt(0).toUpperCase()}.`;
}

function formaterTempFr(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '';
  return String(n).replace('.', ',');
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

function celluleEcartPdf(ecart) {
  if (ecart < 0) return el('td', { className: 'imp-num imp-ecart-neg', text: `−${Math.abs(ecart)}` });
  if (ecart > 0) return el('td', { className: 'imp-num imp-ecart-pos', text: `+${ecart}` });
  return el('td', { className: 'imp-num imp-ecart-nul', text: '—' });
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
  const bl = lignes.filter((l) => l.type === 'bl');
  const perimes = lignes.filter((l) => l.type === 'perime');
  const tot = totauxLivraison(lignes);
  const inclutPerimes = aTableauPerimes(fiche);
  const ref8 = String(liv?.id || arret?.id || '').slice(0, 8).toUpperCase() || '—';

  const hArr = formaterHeure(liv?.ouverte_le || arret.arrivee_reelle);
  const hFin = formaterHeure(liv?.verrouille_le || arret.fin_sur_place);
  const dur = dureeMinutes(liv?.ouverte_le || arret.arrivee_reelle, liv?.verrouille_le || arret.fin_sur_place);

  const conservationJ = fiche.photos_conservation_j ?? 90;
  const photosCharg = charg
    ? await preparerTuilesPhotos(null, {}, charg.medias || [], blobsLocaux, {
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
    const motifEchec = arret.motif_echec || liv?.reponses?._echec?.motif || '';
    pastille = el('span', {
      className: 'imp-badge imp-badge--ko',
      text: `Échec de livraison${motifEchec ? ` · ${motifEchec}` : ''}`,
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
  const typeTexte = point.type === 'boutique'
    ? libelleTypePoint('boutique')
    : (point.enseigne && aEnseigne() ? `${libelleTypePoint('magasin')} · ${point.enseigne}` : libelleTypePoint('magasin'));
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
  const nbEcarts = bl.filter((l) => l.qte_initiale === null || l.qte_initiale === undefined || Number(l.qte_finale) !== Number(l.qte_initiale)).length;
  const kpis = [
    el('div', { className: 'imp-kpi' }, [
      el('div', { className: 'imp-kpi-lbl', text: 'PRODUITS LIVRÉS' }),
      el('div', { className: 'imp-kpi-val', text: String(tot.totalBlLivre) }),
    ]),
    el('div', { className: 'imp-kpi' }, [
      el('div', { className: 'imp-kpi-lbl', text: 'ÉCARTS BL' }),
      el('div', { className: `imp-kpi-val ${nbEcarts > 0 ? 'is-rouge' : 'is-vert'}`, text: String(nbEcarts) }),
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
  const estColis = estFicheColis(fiche);
  const remise = remiseColis(liv);
  if (!estColis) corpsImpression.append(el('section', { className: `imp-kpis ${inclutPerimes ? 'c4' : 'c3'}` }, kpis));

  // 2.5 Bon de livraison
  const prepaDroite = prep?.prepare_par
    ? `Préparé par ${nomCourtPrenomInit(prep.prepare_par)}${prep.prepare_le ? ` · ${formaterHeure(prep.prepare_le)}` : ''}`
    : '';
  if (!estColis) corpsImpression.append(el('div', { className: 'imp-sec-head' }, [
    el('h2', { text: 'Bon de livraison' }),
    prepaDroite ? el('span', { className: 'imp-sec-sub', text: prepaDroite }) : null,
  ]));

  if (estColis) {
    const unites = fiche.unites ?? [];
    corpsImpression.append(
      el('div', { className: 'imp-sec-head' }, [
        el('h2', { text: 'Colis' }),
        remise.mode ? el('span', { className: 'imp-sec-sub', text: [remise.mode, remise.precision].filter(Boolean).join(' · ') }) : null,
      ]),
      el('table', { className: 'imp-tbl' }, [
        el('thead', {}, [el('tr', {}, ['Code', 'Contenu', 'Statut', 'Motif'].map((t) => el('th', { text: t })))]),
        el('tbody', {}, unites.map((u) => el('tr', {}, [
          el('td', { className: 'imp-cb', text: u.code }),
          el('td', { text: u.libelle || '—' }),
          el('td', { text: (LIBELLES_STATUT[u.statut] ?? LIBELLES_STATUT.attendu).texte }),
          el('td', { text: raisonColis(u) }),
        ]))),
      ]),
    );
  } else if (bl.length === 0) {
    corpsImpression.append(el('p', { className: 'imp-vide', text: 'Aucune ligne sur le bon de livraison.' }));
  } else {
    const ecartTotal = tot.totalBlLivre - tot.totalBlPrevu;
    const tableBl = el('table', { className: 'imp-tbl imp-tbl--bl' }, [
      el('thead', {}, [el('tr', {}, [
        el('th', { text: 'Produit' }),
        el('th', { className: 'imp-col-cb', text: 'Code-barres' }),
        el('th', { className: 'imp-col-qte imp-num', text: 'Prévu' }),
        el('th', { className: 'imp-col-qte imp-num', text: 'Livré' }),
        el('th', { className: 'imp-col-qte imp-num', text: 'Écart' }),
        el('th', { className: 'imp-col-motif', text: 'Motif' }),
      ])]),
      el('tbody', {}, [
        ...bl.map((l) => {
          const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
          const qFin = Number(l.qte_finale || 0);
          const qInit = ajoutee ? 0 : Number(l.qte_initiale || 0);
          const ecart = ajoutee ? qFin : (qFin - qInit);
          const motifTxt = ajoutee
            ? 'Ajouté sur place'
            : (l.motif ? (l.motif === 'Autre' && l.note ? `${l.motif} · ${l.note}` : l.motif) : '');
          return el('tr', {}, [
            el('td', { text: l.libelle || '—' }),
            el('td', { className: 'imp-cb', text: l.code_barres || '—' }),
            el('td', { className: `imp-num${ajoutee ? ' imp-sec' : ''}`, text: ajoutee ? 'Ajouté' : String(qInit) }),
            el('td', { className: 'imp-num imp-gras', text: String(qFin) }),
            celluleEcartPdf(ecart),
            el('td', { text: motifTxt }),
          ]);
        }),
        el('tr', { className: 'imp-total-row' }, [
          el('td', { attrs: { colspan: '2' }, text: 'Total' }),
          el('td', { className: 'imp-num', text: String(tot.totalBlPrevu) }),
          el('td', { className: 'imp-num', text: String(tot.totalBlLivre) }),
          celluleEcartPdf(ecartTotal),
          el('td', { text: '' }),
        ]),
      ]),
    ]);
    corpsImpression.append(tableBl);
  }

  // 2.6 Périmés retirés
  if (inclutPerimes && perimes.length > 0) {
    corpsImpression.append(el('div', { className: 'imp-sec-head' }, [
      el('h2', { text: 'Périmés retirés' }),
    ]));
    const tablePer = el('table', { className: 'imp-tbl imp-tbl--per' }, [
      el('thead', {}, [el('tr', {}, [
        el('th', { text: 'Produit' }),
        el('th', { className: 'imp-col-cb', text: 'Code-barres' }),
        el('th', { className: 'imp-col-saisie', text: 'Saisie' }),
        el('th', { className: 'imp-col-qte imp-num', text: 'Quantité' }),
      ])]),
      el('tbody', {}, [
        ...perimes.map((l) => el('tr', {}, [
          el('td', { text: l.libelle || '—' }),
          el('td', { className: 'imp-cb', text: l.code_barres || '—' }),
          el('td', { text: l.source === 'scan' ? 'Scanné' : 'Recherche' }),
          el('td', { className: 'imp-num imp-gras', text: String(l.qte_finale) }),
        ])),
        el('tr', { className: 'imp-total-row' }, [
          el('td', { attrs: { colspan: '3' }, text: 'Total' }),
          el('td', { className: 'imp-num', text: String(tot.totalPerimes) }),
        ]),
      ]),
    ]);
    corpsImpression.append(tablePer);
  }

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
      partiesCharg.push(`${charg.cagettes} cagette${charg.cagettes > 1 ? 's' : ''} pour ce point`);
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
  const sigMedia = (liv?.medias || []).find((m) => m.type === 'signature' || m.action === 'signature') || null;
  const srcSig = sigMedia ? await resoudreSrcMedia(sigMedia, blobsLocaux) : null;
  const dateSig = liv?.verrouille_le || sigMedia?.pris_le || '';

  let sigBoxContenu;
  if (remise.sansSignature) {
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

/** V1.7.0.1 : fiche d'un point livré en colis, sur le bureau. */
async function ouvrirFicheBureauColis(root, fiche, blobsLocaux, surFermer) {
  const point = fiche.point || {};
  const arret = fiche.arret || {};
  const tournee = fiche.tournee || {};
  const liv = fiche.livraison;
  const charg = fiche.chargement;
  const unites = fiche.unites ?? [];
  const hArr = formaterHeure(liv?.ouverte_le || arret.arrivee_reelle);
  const hFin = formaterHeure(liv?.verrouille_le || arret.fin_sur_place);
  const heures = hArr && hFin ? `${hArr} → ${hFin}` : (hArr || hFin || '');
  const debutMs = Date.parse(String(liv?.ouverte_le || arret.arrivee_reelle || '').replace(' ', 'T'));
  const finMs = Date.parse(String(liv?.verrouille_le || arret.fin_sur_place || '').replace(' ', 'T'));
  const surPlace = Number.isFinite(debutMs) && Number.isFinite(finMs) && finMs >= debutMs
    ? `${Math.max(1, Math.round((finMs - debutMs) / 60000))} min` : '—';
  const type = point.type ? libelleTypePoint(point.type) : '';

  const win = el('section', { className: 'lg win lg-fiche co-fb', attrs: { role: 'dialog', 'aria-label': 'Fiche de livraison' } });
  win.style.cssText = 'position:fixed;display:flex;flex-direction:column;z-index:481';
  win._surFermer = surFermer;

  const tb = el('div', { className: 'tb' }, [
    el('span', { className: 'tb-title ell', text: `Livraison · arrêt ${numeroArret(arret)}` }),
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
  const tuiles = await preparerTuilesPhotos(liv?.definition, liv?.reponses, liv?.medias || [], blobsLocaux, {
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
  if (tuiles.length > 1) {
    gauche.append(el('div', { className: 'lv-shots c3' },
      tuiles.slice(1).map((item) => creerTuileDom(item, { ratio: '4/3', tempTop: '20%', tempSize: '14px' }))));
  }
  if (charg) {
    const hDeb = formaterHeure(charg.debut);
    const hFinC = formaterHeure(charg.fin);
    gauche.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: `CHARGEMENT · ${hDeb || '—'}${hFinC ? ` → ${hFinC}` : ''}` }),
      el('span', { text: charg.cagettes !== null && charg.cagettes !== undefined ? `${charg.cagettes} CAGETTE${charg.cagettes > 1 ? 'S' : ''}` : '' }),
    ]));
    const tuilesCh = await preparerTuilesPhotos(null, {}, charg.medias || [], blobsLocaux, {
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
  const droite = el('div', { className: 'co-fb__col' }, [
    el('div', { className: 'lv-card co-chiffres' }, [
      chiffre('Colis remis', `${unites.filter((u) => u.statut === 'livre').length} sur ${unites.length}`, 'is-vert'),
      chiffre('À ramener', String(unites.filter((u) => ['retour', 'refuse', 'avarie'].includes(u.statut)).length), 'is-rouge'),
      chiffre('Sur place', surPlace),
    ]),
  ]);
  const estEchec = arret.statut === 'echec' || liv?.statut === 'echec';
  if (estEchec) {
    const motif = arret.motif_echec || liv?.reponses?._echec?.motif || 'Échec';
    const note = arret.note || liv?.reponses?._echec?.note || '';
    droite.append(el('div', { className: 'lv-card co-fb__echec' }, [
      el('b', { text: `Motif : ${motif}` }),
      note ? el('span', { text: note }) : null,
    ]));
  }
  const lignesColis = unites.map((u) => {
    const etat = LIBELLES_STATUT[u.statut] ?? LIBELLES_STATUT.attendu;
    const raison = raisonColis(u);
    return el('tr', {}, [
      el('td', { className: 'co-code', text: u.code }),
      el('td', { text: u.libelle || '—' }),
      el('td', {}, [
        el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte }),
        raison ? el('div', { className: 'co-fb__motif', text: raison }) : null,
      ]),
    ]);
  });
  if (lignesColis.length === 0) lignesColis.push(el('tr', {}, [el('td', { text: 'Aucun colis', attrs: { colspan: '3' } })]));
  droite.append(el('div', { className: 'lv-card co-fb__table' }, [el('table', {}, [
    el('thead', {}, [el('tr', {}, ['Colis', 'Contenu', 'Statut'].map((texte) => el('th', { text: texte, attrs: { scope: 'col' } })))]),
    el('tbody', {}, lignesColis),
  ])]));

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
  const pied = el('div', { className: 'co-fb__pied' }, [
    deplacer,
    boutonLettreVoiture({ type: 'point', tourneeId: tournee.id ?? null, affectationId: tournee.affectation_id ?? null, lieuId: point.id ?? null, classe: 'lv-pill w sm' }),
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
      el('span', { text: charg.cagettes !== null && charg.cagettes !== undefined ? `${charg.cagettes} CAGETTE${charg.cagettes > 1 ? 'S' : ''}` : '' }),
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
  const cardSig = await construireBlocSignature(fiche, blobsLocaux, { w: 110, h: 50, complet: false });
  if (cardSig) colG.append(cardSig);

  colD.append(construireCarteStats(lignes, inclutPerimes));

  const bl = lignes.filter((l) => l.type === 'bl');
  const nbEcarts = bl.filter((l) => l.qte_initiale !== null && Number(l.qte_finale) !== Number(l.qte_initiale)).length;
  const prepaTxt = fiche.preparation?.prepare_par
    ? `BON DE LIVRAISON · PRÉPARÉ PAR ${String(fiche.preparation.prepare_par).toUpperCase()}${fiche.preparation.prepare_le ? ` ${formaterHeure(fiche.preparation.prepare_le)}` : ''}`
    : 'BON DE LIVRAISON';
  colD.append(el('div', { className: 'lv-cap' }, [
    el('span', { text: prepaTxt }),
    el('span', { text: `${nbEcarts} ÉCART${nbEcarts > 1 ? 'S' : ''}` }),
  ]));

  const cardTab = el('div', { className: 'lv-card' });
  cardTab.style.overflow = 'hidden';
  const thStyle = 'font-size:12px;font-weight:600;color:#545458;padding:6px 10px';
  const tbody = el('tbody');
  let depliesConformes = false;

  const remplirTableauBl = () => {
    tbody.replaceChildren();
    const conformes = bl.filter((l) => l.qte_initiale !== null && Number(l.qte_finale) === Number(l.qte_initiale));
    const nonConformes = bl.filter((l) => l.qte_initiale === null || Number(l.qte_finale) !== Number(l.qte_initiale));
    const ordonnes = [...nonConformes, ...conformes];
    const visibles = depliesConformes ? ordonnes : ordonnes.slice(0, 5);
    const cachesCount = Math.max(0, ordonnes.length - visibles.length);

    for (const l of visibles) {
      const ajoutee = l.qte_initiale === null || l.qte_initiale === undefined;
      const ecart = !ajoutee && Number(l.qte_finale) !== Number(l.qte_initiale);
      const tr = el('tr');
      if (ecart || ajoutee) tr.style.background = 'rgba(255,240,214,.5)';
      const tdStyle = 'padding:7px 10px;font-size:13px;border-top:.5px solid rgba(0,0,0,.08)';
      const tdNom = el('td', { text: l.libelle, attrs: { style: tdStyle } });
      const tdPrev = el('td', {
        attrs: { style: `${tdStyle};text-align:right` },
      }, ajoutee
        ? [document.createTextNode('—')]
        : ecart
          ? [el('span', { className: 'lv-strike', text: String(l.qte_initiale) })]
          : [document.createTextNode(String(l.qte_initiale))]);
      const tdLiv = el('td', {
        text: String(l.qte_finale),
        attrs: { style: `${tdStyle};text-align:right;font-weight:${ecart ? '700' : '600'}` },
      });
      const motifComplet = ajoutee
        ? 'Ajouté sur place'
        : ecart
          ? (l.motif === 'Autre' && l.note ? `${l.motif} · ${l.note}` : (l.motif || ''))
          : '';
      const tdMot = el('td', { attrs: { style: tdStyle } }, motifComplet
        ? [el('span', { className: 'lv-tag t-o', text: motifComplet })]
        : []);
      tr.append(tdNom, tdPrev, tdLiv, tdMot);
      tbody.append(tr);
    }

    if (cachesCount > 0) {
      const tdMore = el('td', {
        attrs: { colspan: '4', style: 'padding:8px 10px;font-size:13px;border-top:.5px solid rgba(0,0,0,.08);text-align:center' },
      }, [
        el('button', {
          type: 'button',
          className: 'lv-link',
          text: `+ ${cachesCount} autre${cachesCount > 1 ? 's' : ''} ligne${cachesCount > 1 ? 's' : ''} conforme${cachesCount > 1 ? 's' : ''}`,
          on: { click: () => { depliesConformes = true; remplirTableauBl(); } },
        }),
      ]);
      tbody.append(el('tr', {}, [tdMore]));
    }
  };
  remplirTableauBl();

  const table = el('table', { attrs: { style: 'width:100%;border-collapse:collapse' } }, [
    el('thead', {}, [el('tr', {}, [
      el('th', { text: 'Produit', attrs: { style: `${thStyle};text-align:left` } }),
      el('th', { text: 'Prévu', attrs: { style: `${thStyle};text-align:right` } }),
      el('th', { text: 'Livré', attrs: { style: `${thStyle};text-align:right` } }),
      el('th', { text: 'Motif', attrs: { style: `${thStyle};text-align:left` } }),
    ])]),
    tbody,
  ]);
  cardTab.append(table);
  colD.append(cardTab);

  if (inclutPerimes) {
    const perimes = lignes.filter((l) => l.type === 'perime');
    const totalPerimes = totauxLivraison(lignes).totalPerimes;
    colD.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: 'PÉRIMÉS RETIRÉS' }),
      el('span', { text: `${totalPerimes} ARTICLE${totalPerimes > 1 ? 'S' : ''}` }),
    ]));
    const cardPer = el('div', { className: 'lv-card' });
    if (perimes.length === 0) {
      cardPer.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [el('span', { className: 'lv-sub', text: 'Aucun périmé' })]));
    } else {
      for (const l of perimes) {
        const ttl = el('span', { className: 'lv-grow', text: l.libelle });
        ttl.style.fontSize = '13px';
        cardPer.append(el('div', { className: 'lv-row', attrs: { style: 'min-height:38px' } }, [
          ttl,
          el('span', { className: 'lv-mono', text: l.source === 'scan' ? 'scanné' : 'recherche' }),
          el('b', { text: String(l.qte_finale), attrs: { style: 'width:24px;text-align:right' } }),
        ]));
      }
    }
    colD.append(cardPer);
  }

  const corps = el('div', { className: 'win-body lg-fiche__cols' }, [colG, colD]);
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
            motif_echec: stop?.failReason ?? livLocale.reponses?._echec?.motif ?? null,
            note: stop?.failNote ?? livLocale.reponses?._echec?.note ?? null,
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
    await ouvrirFicheBureau(fiche, blobsLocaux, surFermer);
  } else {
    await ouvrirFicheMobile(fiche, blobsLocaux, surFermer);
  }
  return true;
}
