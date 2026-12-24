// V1.4 — Feuille « Chargement au dépôt » (obligatoire au démarrage si l'activité est choisie).
import { clear, el } from '../ui/dom.js';
import { getConfigLivraison } from '../auth.js';
import { getState, setState } from '../state.js';
import { show } from '../ui/island.js';
import { obligationsEtapeSatisfaite } from './moteur.js';
import { aideEtape } from './aides-etapes.js';
import {
  badgeNumero, compteur, enteteFeuille, fermerFeuille, formaterHeure,
  iconeLv, ouvrirFeuille, tuilePhoto, confirmerAction,
} from './ui.js';
import {
  LIBELLES_STATUT, chargerUnites, detailColis, majUnite, unitesDuPoint, unitesPourEnvoi, colisConcerne,
} from './unites.js';
import { ouvrirScannerSerie } from './scan.js';

// Cache mémoire du chargement courant + pont vers stockage/photo/envoi (Lot 9).
const chargementsMemoire = new Map(); // tournee_id -> chargement
let entreeActive = null;
let tourneeOuverteId = null;

async function moduleStockage() {
  try { return await import('./stockage.js'); } catch { return null; }
}
async function modulePhoto() {
  try { return await import('./photo.js'); } catch { return null; }
}
async function moduleEnvoi() {
  try { return await import('./envoi.js'); } catch { return null; }
}

export async function obtenirChargement(tourneeId) {
  if (!tourneeId) return null;
  if (chargementsMemoire.has(tourneeId)) return chargementsMemoire.get(tourneeId);
  const st = await moduleStockage();
  if (st?.lireChargement) {
    const ch = await st.lireChargement(tourneeId);
    if (ch) {
      chargementsMemoire.set(tourneeId, ch);
      return ch;
    }
  }
  return null;
}

async function sauvegarderChargement(chargement, { envoyer = true } = {}) {
  chargementsMemoire.set(chargement.tournee_id, chargement);
  const st = await moduleStockage();
  if (st?.ecrireChargement) {
    await st.ecrireChargement(chargement);
  }
  if (envoyer) {
    const env = await moduleEnvoi();
    if (env?.enfilerChargement) {
      await env.enfilerChargement(chargement);
    }
  }
}

/** Protocole d'un chargement : sa propre définition d'abord, sinon celle de la configuration. */
function protocoleChargement(ch) {
  if (ch?.definition) return { id: ch.protocole_id, definition: ch.definition };
  const cfg = getConfigLivraison();
  return cfg?.activite ? cfg.protocoles?.chargement ?? null : null;
}

export function estChargementRequisNonValide(liveTour) {
  if (!liveTour?.id || !protocoleChargement(chargementsMemoire.get(liveTour.id))) return false;
  if (liveTour.loadingDoneAt) return false;
  const ch = chargementsMemoire.get(liveTour.id);
  if (ch?.statut === 'valide') return false;
  return true;
}

export async function demarrerChargementSiRequis(liveTour) {
  const cfg = getConfigLivraison();
  if (!cfg?.activite || !cfg?.protocoles?.chargement || !liveTour?.id) return null;

  let ch = await obtenirChargement(liveTour.id);
  if (!ch) {
    const uuid = globalThis.crypto?.randomUUID?.() ?? `ch-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    ch = {
      id: uuid,
      tournee_id: liveTour.id,
      protocole_id: cfg.protocoles.chargement.id,
      definition: cfg.protocoles.chargement.definition,
      debut: liveTour.startedAt || new Date().toISOString(),
      fin: null,
      statut: 'en_cours',
      cagettes: {},
      medias: [],
      envoye: false,
    };
    await sauvegarderChargement(ch);
  }
  if (ch.statut !== 'valide') {
    await ouvrirFeuilleChargement(liveTour);
  }
  return ch;
}

export async function rouvrirChargementSiEnCours(liveTour) {
  if (!liveTour?.id) return;
  if (liveTour.status !== 'in_progress' || liveTour.loadingDoneAt) return;
  const ch = await obtenirChargement(liveTour.id);
  if (!protocoleChargement(ch)) return;
  if (ch && ch.statut !== 'valide') {
    await ouvrirFeuilleChargement(liveTour);
  } else if (!ch && liveTour.stops?.every((s) => s.status === 'pending')) {
    await demarrerChargementSiRequis(liveTour);
  }
}

export async function ouvrirFeuilleChargement(liveTourArg = null) {
  const liveTour = liveTourArg ?? getState().liveTour;
  if (!liveTour) return;
  if (entreeActive && tourneeOuverteId === liveTour.id) return;

  const existant = await obtenirChargement(liveTour.id);
  const proto = protocoleChargement(existant);
  if (!proto) return;
  const def = proto.definition;
  const etape = def?.etapes?.[0];
  if (!etape) return;

  let ch = await obtenirChargement(liveTour.id);
  if (!ch) {
    ch = {
      id: globalThis.crypto?.randomUUID?.() ?? `ch-${Date.now()}`,
      tournee_id: liveTour.id,
      protocole_id: proto.id,
      definition: proto.definition,
      debut: liveTour.startedAt || new Date().toISOString(),
      fin: null,
      statut: 'en_cours',
      cagettes: {},
      medias: [],
      envoye: false,
    };
    await sauvegarderChargement(ch);
  }
  if (ch.statut === 'valide') return;

  const stops = Array.isArray(liveTour.stops) ? liveTour.stops : [];
  const stopIds = stops.map((s) => s.id);
  const actionsPhoto = (etape.actions || []).filter((a) => a.bloc === 'photo');
  // V1.7.0.1 : les sections affichées suivent les blocs de l'étape.
  const avecCagettes = (etape.actions || []).some((a) => a.bloc === 'compteur_par_point');
  const avecColis = (etape.actions || []).some((a) => a.bloc === 'scan_unites');
  const arretsOuverts = new Set();
  if (avecColis) await chargerUnites(liveTour, { attendre: true });
  // Comptés et exigés ; les colis d'un autre camion restent affichés et scannables.
  const colisDe = (stop) => unitesDuPoint(liveTour, stop.placeId).filter((u) => colisConcerne(u, stop.id));
  const colisAffiches = (stop) => unitesDuPoint(liveTour, stop.placeId).filter((u) => u.autre_camion || colisConcerne(u, stop.id));
  const tousLesColis = () => (avecColis ? [...new Set(stops.flatMap(colisDe))] : []);
  // Position de défilement de la liste des cagettes, gardée entre deux rendus (chaque −/+ redessine).
  let scrollCagettes = 0;
  // Étape ouverte de l'accordéon : null = choisie automatiquement, 'aucune' = tout replié.
  let sectionOuverte = null;
  let enValidation = false;

  const corps = el('div', { className: 'lv-body' });
  const pied = el('div', { className: avecColis ? 'lv-foot co-pied' : 'lv-foot' });
  let feuillePhotos = null; // Colis : les photos s'ouvrent dans une feuille à part.

  const mediaUrl = new Map(); // media_id -> objectURL / src
  const chargerApercus = async () => {
    const modP = await modulePhoto();
    if (!modP?.urlApercuMedia) return;
    for (const m of ch.medias || []) {
      if (!mediaUrl.has(m.id)) {
        const u = await modP.urlApercuMedia(m.id);
        if (u) mediaUrl.set(m.id, u);
      }
    }
  };

  const reponsesPourMoteur = () => {
    const rep = { cagettes: ch.cagettes || {} };
    for (const a of actionsPhoto) {
      const m = (ch.medias || []).find((x) => x.action === a.code);
      if (m) rep[a.code] = { media_id: m.id, temperature: m.temperature ?? null };
    }
    return { [etape.code]: rep };
  };

  const sauverColis = async () => {
    ch.unites = unitesPourEnvoi(liveTour, { chargement: true });
    await sauvegarderChargement(ch);
  };

  const pointerColis = async (unite, statut) => {
    await majUnite(liveTour, unite, { statut });
    await sauverColis();
    dessiner();
  };

  const compteurColis = () => {
    const liste = tousLesColis();
    return `${liste.filter((u) => u.statut !== 'attendu' && u.statut !== 'manquant').length} sur ${liste.length}`;
  };

  const scannerColis = async () => {
    await ouvrirScannerSerie({
      titre: 'Scanner les colis',
      compteur: compteurColis,
      surCode: async (code) => {
        const stop = stops.find((s) => unitesDuPoint(liveTour, s.placeId).some((u) => u.code === code));
        if (!stop) {
          return { ton: 'erreur', titre: 'Pas dans votre tournée', actions: [{ libelle: 'Scanner un autre colis', principal: true }] };
        }
        const unite = unitesDuPoint(liveTour, stop.placeId).find((u) => u.code === code);
        const lieu = `Arrêt ${stops.indexOf(stop) + 1} · ${stop.nom || stop.label || ''}`;
        if (!unite.autre_camion && unite.statut !== 'attendu' && unite.statut !== 'manquant') {
          return { ton: 'alerte', titre: 'Déjà chargé', detail: lieu, pastille: 'deja' };
        }
        await majUnite(liveTour, unite, { statut: 'charge' });
        await sauverColis();
        return { ton: 'ok', titre: 'Chargé', detail: lieu };
      },
    });
    dessiner();
  };

  const colisCharge = (u) => u.statut !== 'attendu' && u.statut !== 'manquant';

  const marquerRestantsManquants = async (restants, texte) => {
    const oui = await confirmerAction({ titre: `${texte} ?`, texte: 'Vous pourrez encore les pointer chargés.', labelConfirmer: 'Marquer manquants' });
    if (!oui) return;
    for (const unite of restants) await majUnite(liveTour, unite, { statut: 'manquant' });
    await sauverColis();
    dessiner();
  };

  /** Carte de progression : nombre chargé, barre, boutons « Scanner » et « Photo ». */
  const carteProgression = (photosPrises) => {
    const liste = tousLesColis();
    const charges = liste.filter(colisCharge).length;
    const part = liste.length > 0 ? Math.round((charges / liste.length) * 100) : 0;
    const barre = el('i');
    barre.style.width = `${part}%`;
    const vide = liste.length === 0 && stops.every((s) => colisAffiches(s).length === 0);
    return el('div', { className: 'lv-card co-carte co-prog' }, [
      el('div', { className: 'co-prog__nb', attrs: { role: 'status' } }, [
        el('strong', { text: String(charges) }),
        el('span', { text: `sur ${liste.length} colis chargés` }),
      ]),
      el('div', { className: 'co-barre', attrs: { 'aria-hidden': 'true' } }, [barre]),
      vide ? el('p', { className: 'lv-sub co-vide', text: 'Aucun colis annoncé. Vous pourrez les scanner à chaque arrêt.' }) : null,
      el('div', { className: 'co-duo' }, [
        vide ? null : el('button', {
          type: 'button', className: 'lv-pill k co-pill', on: { click: () => void scannerColis() },
        }, [iconeLv('scanner', { taille: 20, couleur: '#fff', epaisseur: 2 }), document.createTextNode('Scanner les colis')]),
        actionsPhoto.length > 0 ? el('button', {
          type: 'button', className: `lv-pill w co-pill${vide ? '' : ' co-pill--photo'}`, on: { click: () => ouvrirPhotos() },
        }, [iconeLv('camera', { taille: 19, couleur: '#1C1C1E', epaisseur: 2 }), document.createTextNode(photosPrises > 0 ? `Photo · ${photosPrises}` : 'Photo')]) : null,
      ].filter(Boolean)),
    ].filter(Boolean));
  };

  /** Colis par arrêt, du dernier au premier (ordre de rangement). */
  const listeParArret = () => {
    const carte = el('div', { className: 'lv-card co-carte' });
    [...stops].reverse().forEach((stop) => {
      const colis = colisDe(stop);
      const affiches = colisAffiches(stop);
      if (affiches.length === 0) return;
      const faits = colis.filter(colisCharge).length;
      const complet = faits === colis.length;
      const ouvert = arretsOuverts.has(stop.id);
      carte.append(el('button', {
        type: 'button',
        className: 'lv-row co-ligne',
        attrs: { 'aria-expanded': String(ouvert) },
        on: {
          click: () => {
            if (ouvert) arretsOuverts.delete(stop.id); else arretsOuverts.add(stop.id);
            dessiner();
          },
        },
      }, [
        el('span', { className: `co-num${complet ? ' is-ok' : ''}`, text: String(stops.indexOf(stop) + 1) }),
        el('span', { className: 'lv-grow lv-ttl', text: stop.nom || stop.label || '' }),
        el('span', { className: `lv-tag ${complet ? 't-g' : (faits > 0 ? 't-o' : 't-n')}`, text: `${faits} sur ${colis.length}` }),
      ]));
      if (!ouvert) return;
      for (const unite of affiches) {
        const etat = LIBELLES_STATUT[unite.statut] ?? LIBELLES_STATUT.attendu;
        const detail = detailColis(unite);
        carte.append(el('button', {
          type: 'button',
          className: `lv-row co-ligne co-ligne--colis${unite.autre_camion ? ' is-ailleurs' : ''}`,
          attrs: { 'aria-label': `Colis ${unite.code} : ${unite.autre_camion ? 'Autre camion' : etat.texte}. Changer le statut` },
          on: { click: () => void pointerColis(unite, unite.statut === 'charge' && !unite.autre_camion ? 'manquant' : 'charge') },
        }, [
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'co-code', text: unite.code }),
            detail ? el('div', { className: 'lv-sub', text: detail }) : null,
          ]),
          unite.autre_camion
            ? el('span', { className: 'lv-tag t-n', text: 'Autre camion' })
            : el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte }),
        ]));
      }
    });
    return carte;
  };

  /** Tuiles des photos du chargement, avec la température lue. */
  const contenuPhotos = () => {
    const blocs = [];
    const grillePhotos = el('div', { className: 'lv-shots c3' });
    for (const action of actionsPhoto) {
      const media = (ch.medias || []).find((m) => m.action === action.code) || null;
      const libelleVide = action.code === 'photo_plaque'
        ? 'Plaque<br>d’immatriculation'
        : (action.libelle_court || action.libelle);
      grillePhotos.append(tuilePhoto({
        libelle: media ? (action.libelle_court || action.libelle) : libelleVide,
        media,
        src: media ? (mediaUrl.get(media.id) || `api/?action=medias.get&id=${encodeURIComponent(media.id)}`) : null,
        temperature: media?.temperature ?? null,
        heure: media ? formaterHeure(media.pris_le) : '',
        enAttente: Boolean(media && !media.envoye),
        tailleIcone: 22,
        surClic: () => void prendreOuVoirPhoto(action),
        surSupprimer: media ? () => void supprimerPhoto(action) : null,
      }));
    }
    blocs.push(grillePhotos);

    // Champ température si photo température camion prise
    const actionTemp = actionsPhoto.find((a) => a.temperature);
    const mediaTemp = actionTemp ? (ch.medias || []).find((m) => m.action === actionTemp.code) : null;
    if (mediaTemp) {
      const inputTemp = el('input', {
        attrs: {
          type: 'text',
          inputmode: 'decimal',
          placeholder: 'facultatif',
          'aria-label': 'Température lue en degrés',
          value: mediaTemp.temperature !== null && mediaTemp.temperature !== undefined
            ? String(mediaTemp.temperature).replace('.', ',')
            : '',
        },
      });
      inputTemp.addEventListener('change', () => {
        const brut = inputTemp.value.trim().replace(',', '.');
        if (brut === '') {
          mediaTemp.temperature = null;
        } else {
          const n = Number(brut);
          if (Number.isFinite(n) && n >= -30 && n <= 30) {
            mediaTemp.temperature = Math.round(n * 10) / 10;
          }
        }
        void sauvegarderChargement(ch);
        dessiner();
      });
      blocs.push(el('div', { className: 'lv-field', style: { flex: 'none' } }, [
        el('span', { className: 'lv-sub', style: { flex: 'none' }, text: 'Température lue' }),
        inputTemp,
        el('span', { className: 'lv-sub', text: '°C' }),
      ]));
    }
    return blocs;
  };

  const dessinerPhotos = () => {
    feuillePhotos?.corps.replaceChildren(
      ...contenuPhotos(),
      el('p', { className: 'lv-sub co-note', text: 'Les photos gardent l’heure et la position.' }),
    );
  };

  const ouvrirPhotos = () => {
    if (feuillePhotos) return;
    const corpsPhotos = el('div', { className: 'lv-body' });
    const entree = ouvrirFeuille([
      enteteFeuille('Photos du chargement', { fermer: () => fermerFeuille(entree) }),
      corpsPhotos,
    ], { label: 'Photos du chargement', fermable: true, surFermer: () => { feuillePhotos = null; } });
    entree.sheet.classList.add('co-feuille');
    feuillePhotos = { corps: corpsPhotos };
    dessinerPhotos();
  };

  const prendreOuVoirPhoto = async (action) => {
    const existant = (ch.medias || []).find((m) => m.action === action.code);
    const modP = await modulePhoto();
    if (existant && modP?.ouvrirVisionneuse) {
      modP.ouvrirVisionneuse({
        media: existant,
        src: mediaUrl.get(existant.id) || `api/?action=medias.get&id=${encodeURIComponent(existant.id)}`,
        titre: `${action.libelle_court || action.libelle} · ${formaterHeure(existant.pris_le)}`,
        peutReprendre: true,
        surReprendre: async () => {
          await capturerPhoto(action, existant.id);
        },
      });
      return;
    }
    await capturerPhoto(action, existant?.id ?? null);
  };

  const supprimerPhoto = async (action) => {
    const existant = (ch.medias || []).find((m) => m.action === action.code);
    if (!existant) return;
    ch.medias = (ch.medias || []).filter((m) => m.id !== existant.id);
    const url = mediaUrl.get(existant.id);
    if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
    mediaUrl.delete(existant.id);
    const modP = await modulePhoto();
    await modP?.supprimerPhotoLocale?.(existant.id);
    await sauvegarderChargement(ch);
    sectionOuverte = 'photos';
    dessiner();
  };

  const capturerPhoto = async (action, ancienId) => {
    const modP = await modulePhoto();
    let pris = null;
    if (modP?.prendrePhoto) {
      pris = await modP.prendrePhoto({
        etape: etape.code,
        action: action.code,
        chargementId: ch.id,
        ancienMediaId: ancienId,
      });
    }
    if (!pris) return;
    ch.medias = (ch.medias || []).filter((m) => m.action !== action.code);
    ch.medias.push({
      id: pris.id,
      etape: etape.code,
      action: action.code,
      type: 'photo',
      temperature: null,
      pris_le: pris.pris_le,
      lat: pris.lat ?? null,
      lng: pris.lng ?? null,
      envoye: false,
    });
    if (pris.url) mediaUrl.set(pris.id, pris.url);
    await sauvegarderChargement(ch);
    dessiner();
  };

  const dessiner = () => {
    clear(corps);
    clear(pied);

    const nomTournee = liveTour.tourTypeName || 'Tournée';
    const heureDebut = formaterHeure(ch.debut);

    const texteAideCharg = aideEtape(def?.code ?? 'chargement_depot', etape);
    const aide = texteAideCharg ? el('div', { className: 'lv-aide' }, [
      el('i', { className: 'lv-aide__i', text: 'i', attrs: { 'aria-hidden': 'true' } }),
      el('span', { text: texteAideCharg }),
    ]) : null;
    if (aide && !avecColis) corps.append(aide);

    // 1. Bandeau cadenas rouge
    if (!avecColis) corps.append(el('div', {
      className: 'lv-card',
      style: { padding: '9px 12px', display: 'flex', gap: '10px', alignItems: 'center' },
    }, [
      iconeLv('cadenas', { taille: 18, couleur: '#C2312B', epaisseur: 2.2 }),
      el('span', {
        className: 'lv-sub',
        style: { color: '#1C1C1E' },
        text: `${nomTournee} démarrée à ${heureDebut}. « Y aller » se débloque une fois le chargement validé.`,
      }),
    ]));

    // 2 et 3. Étapes du chargement en accordéon : une seule ouverte à la fois.
    const nbComptes = stopIds.filter((id) => ch.cagettes?.[id] !== undefined && ch.cagettes?.[id] !== null).length;
    const cagettesCompletes = stops.length === 0 || nbComptes === stops.length;
    const photosPrises = actionsPhoto.filter((a) => (ch.medias || []).some((m) => m.action === a.code)).length;
    const photosCompletes = actionsPhoto
      .filter((a) => a.obligatoire)
      .every((a) => (ch.medias || []).some((m) => m.action === a.code));
    const colis = tousLesColis();
    const colisPointes = colis.filter((u) => u.statut !== 'attendu').length;
    const colisComplets = colisPointes === colis.length;
    if (sectionOuverte === null) {
      const premiere = avecColis && !colisComplets ? 'colis' : (avecCagettes && !cagettesCompletes ? 'cagettes' : (!photosCompletes ? 'photos' : null));
      sectionOuverte = premiere ?? (avecColis ? 'colis' : (avecCagettes ? 'cagettes' : 'photos'));
    }
    let numeroSection = 0;

    const section = ({ cle, numero, titre, compte, complet, contenu }) => {
      const ouverte = sectionOuverte === cle;
      const tete = el('button', {
        type: 'button',
        className: `lv-acc__tete${ouverte ? ' is-open' : ''}`,
        attrs: { 'aria-expanded': String(ouverte), 'aria-controls': `lv-acc-${cle}` },
        on: {
          click: () => {
            sectionOuverte = ouverte ? 'aucune' : cle;
            dessiner();
          },
        },
      }, [
        el('span', { className: `lv-acc__num${complet ? ' is-ok' : ''}` }, [
          complet ? iconeLv('coche', { taille: 12, couleur: '#fff', epaisseur: 3.5 }) : document.createTextNode(String(numero)),
        ]),
        el('span', { className: 'lv-acc__titre', text: titre }),
        el('span', { className: `lv-acc__etat${complet ? ' is-ok' : ''}`, text: complet ? 'Terminé' : compte }),
        el('span', { className: 'lv-acc__chev', attrs: { 'aria-hidden': 'true' } }, [
          iconeLv('chevron-droit', { taille: 12, couleur: '#8A8A8E', epaisseur: 2.6 }),
        ]),
      ]);
      const carte = el('div', { className: `lv-card lv-acc${ouverte ? ' is-open' : ''}${complet ? ' is-ok' : ''}` }, [tete]);
      if (ouverte) carte.append(el('div', { className: 'lv-acc__corps', attrs: { id: `lv-acc-${cle}` } }, contenu()));
      return carte;
    };

    if (avecColis) {
      corps.append(carteProgression(photosPrises));
      corps.append(el('p', { className: 'lv-sub co-note', text: 'Validez le chargement pour débloquer la navigation.' }));
      if (stops.some((s) => colisAffiches(s).length > 0)) {
        corps.append(el('div', { className: 'co-titre' }, [
          el('span', { text: 'COLIS PAR ARRÊT' }),
          el('span', { text: 'Dernier arrêt au fond du camion' }),
        ]));
        corps.append(listeParArret());
      }
    }

    // Étape 1 : cagettes par point (liste qui défile).
    let listeCagettes = null;
    if (avecCagettes) corps.append(section({
      cle: 'cagettes',
      numero: ++numeroSection,
      titre: 'Cagettes trouvées par point',
      compte: `${nbComptes} / ${stops.length}`,
      complet: cagettesCompletes,
      contenu: () => {
        listeCagettes = el('div', {
          className: 'lv-cag-liste',
          attrs: { role: 'list', 'aria-label': 'Cagettes trouvées par point' },
          on: { scroll: () => { scrollCagettes = listeCagettes.scrollTop; } },
        });
        for (const stop of stops) {
          const val = ch.cagettes?.[stop.id] ?? null;
          const prepCag = stop.preparation?.cagettes;
          const aEcart = prepCag !== null && prepCag !== undefined && val !== null && Number(val) !== Number(prepCag);
          const ecart = aEcart ? Math.abs(Number(val) - Number(prepCag)) : 0;
          listeCagettes.append(el('div', {
            className: `lv-row${val === null ? ' lv-cag-manquant' : ''}`,
            style: aEcart ? { background: 'rgba(255,240,214,.6)' } : undefined,
            attrs: { role: 'listitem', 'data-arret': String(stop.id) },
          }, [
            badgeNumero(stop),
            el('div', { className: 'lv-grow' }, [
              el('div', { className: 'lv-ttl', style: { fontWeight: '500' }, text: stop.nom || stop.label || '' }),
              aEcart
                ? el('div', {
                  style: { fontSize: '12px', fontWeight: '600', color: '#7A4A00' },
                  text: `Préparé : ${prepCag} · écart de ${ecart}`,
                })
                : null,
            ].filter(Boolean)),
            compteur(val, {
              min: 0,
              alerte: val === null,
              surChange: (v) => {
                const avant = stopIds.every((id) => ch.cagettes?.[id] !== undefined && ch.cagettes?.[id] !== null);
                ch.cagettes = { ...(ch.cagettes || {}), [stop.id]: v };
                const apres = stopIds.every((id) => ch.cagettes?.[id] !== undefined && ch.cagettes?.[id] !== null);
                // Dernier point compté : on passe directement aux photos s'il en manque.
                if (!avant && apres && !photosCompletes) sectionOuverte = 'photos';
                void sauvegarderChargement(ch);
                dessiner();
              },
            }),
          ]));
        }
        const contenu = [listeCagettes];
        if (stops.length > 5) {
          contenu.push(el('div', { className: 'lv-cag-pied' }, [
            el('span', { text: `↕ Faites défiler pour voir les ${stops.length} points` }),
          ]));
        }
        return contenu;
      },
    }));
    if (listeCagettes) {
      const liste = listeCagettes;
      requestAnimationFrame(() => { liste.scrollTop = scrollCagettes; });
    }

    // Étape 2 : photos du chargement (+ température lue).
    if (!avecColis) corps.append(section({
      cle: 'photos',
      numero: ++numeroSection,
      titre: 'Photos du chargement',
      compte: `${photosPrises} / ${actionsPhoto.length}`,
      complet: photosCompletes,
      contenu: contenuPhotos,
    }));

    // 4. Récapitulatif restant
    const manquePoints = avecCagettes ? Math.max(0, stops.length - nbComptes) : 0;
    const obligPhotos = actionsPhoto.filter((a) => a.obligatoire);
    const manquePhotos = obligPhotos.filter((a) => !(ch.medias || []).some((m) => m.action === a.code)).length;
    const partiesRestantes = [];
    const manqueColis = colis.length - colisPointes;
    if (manqueColis > 0) partiesRestantes.push(`${manqueColis} colis à pointer`);
    if (manquePoints > 0) partiesRestantes.push(`${manquePoints} point${manquePoints > 1 ? 's' : ''} à compter`);
    if (manquePhotos > 0) partiesRestantes.push(`${manquePhotos} photo${manquePhotos > 1 ? 's' : ''}`);

    const texteRecap = partiesRestantes.length > 0
      ? `Il reste : ${partiesRestantes.join(' · ')}. Les photos gardent l’heure et la position.`
      : 'Tout est prêt. Les photos gardent l’heure et la position.';

    if (!avecColis) {
      corps.append(el('p', { className: 'lv-sub', style: { fontSize: '12px', margin: '0 4px' }, text: texteRecap }));
    } else {
      // Les colis à pointer sont déjà annoncés par le bouton : seuls les autres manques restent écrits.
      const autres = partiesRestantes.filter((p) => !p.endsWith('colis à pointer'));
      if (autres.length > 0) corps.append(el('p', { className: 'lv-sub co-note', text: `Il reste : ${autres.join(' · ')}.` }));
      if (aide) corps.append(aide);
    }

    // Pied
    const ok = obligationsEtapeSatisfaite(def, etape.code, reponsesPourMoteur(), [], stopIds, tousLesColis());
    const aPointer = avecColis ? colis.filter((u) => u.statut === 'attendu') : [];
    if (aPointer.length > 0) {
      const n = aPointer.length;
      const texte = n > 1 ? `Marquer les ${n} restants manquants` : 'Marquer le colis restant manquant';
      pied.append(el('button', {
        type: 'button', className: 'co-lien', text: texte,
        on: { click: () => void marquerRestantsManquants(aPointer, texte) },
      }));
    }
    const btnValider = el('button', {
      type: 'button',
      className: `${ok && !enValidation ? 'lv-pill k' : 'lv-pill off'}${avecColis ? ' co-pill' : ''}`,
      attrs: ok && !enValidation ? {} : { 'aria-disabled': 'true' },
      text: aPointer.length > 0 ? `Valider · ${aPointer.length} colis à pointer` : 'Valider le chargement',
      on: {
        click: async () => {
          if (!ok && avecColis) {
            const premier = [...stops].reverse().find((s) => colisDe(s).some((u) => u.statut === 'attendu'));
            if (premier) { arretsOuverts.add(premier.id); dessiner(); return; }
            const photoManque = actionsPhoto.some((a) => a.obligatoire && !(ch.medias || []).some((m) => m.action === a.code));
            if (photoManque) { ouvrirPhotos(); return; }
          }
          if (!ok) {
            // Ouvre l'étape incomplète et amène le premier point pas encore compté.
            const manqueCagettes = avecCagettes && stopIds.some((id) => ch.cagettes?.[id] === undefined || ch.cagettes?.[id] === null);
            const cible = tousLesColis().some((u) => u.statut === 'attendu') ? 'colis' : (manqueCagettes ? 'cagettes' : 'photos');
            if (sectionOuverte !== cible) {
              sectionOuverte = cible;
              dessiner();
            }
            const liste = corps.querySelector('.lv-cag-liste');
            const manquant = liste?.querySelector('.lv-cag-manquant');
            if (liste && manquant) {
              liste.scrollTo({ top: Math.max(0, manquant.offsetTop - 8), behavior: 'smooth' });
              manquant.querySelector('.lv-stp')?.animate?.(
                [{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }],
                { duration: 380 },
              );
            }
            return;
          }
          if (enValidation) return;
          enValidation = true;
          dessiner();

          const finIso = new Date().toISOString();
          ch.statut = 'valide';
          ch.fin = finIso;
          await sauvegarderChargement(ch);

          const debutMs = Date.parse(ch.debut);
          const finMs = Date.parse(finIso);
          const dureeMin = Number.isFinite(debutMs) && Number.isFinite(finMs)
            ? Math.max(1, Math.round((finMs - debutMs) / 60000))
            : 0;

          const courant = getState().liveTour;
          if (courant && courant.id === ch.tournee_id) {
            setState({ liveTour: { ...courant, loadingDoneAt: finIso } });
          }

          fermerFeuille(entreeActive);
          entreeActive = null;
          tourneeOuverteId = null;
          show({ icon: 'check', title: `Chargement validé · ${dureeMin} min`, duration: 3200 });
        },
      },
    });
    pied.append(btnValider);
    dessinerPhotos();
  };

  await chargerApercus();
  dessiner();

  tourneeOuverteId = liveTour.id;
  entreeActive = ouvrirFeuille([
    enteteFeuille('Chargement au dépôt', {
      tag: el('span', { className: 'lv-tag t-r', text: `● ${formaterHeure(ch.debut)}` }),
    }),
    corps,
    pied,
  ], {
    label: 'Chargement au dépôt',
    fermable: false,
    surFermer: () => {
      entreeActive = null;
      tourneeOuverteId = null;
    },
  });
}
