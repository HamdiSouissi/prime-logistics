// V1.4 — Feuille « Chargement au dépôt » (obligatoire au démarrage si l'activité est choisie).
import { clear, el } from '../ui/dom.js';
import { getConfigLivraison } from '../auth.js';
import { getState, setState } from '../state.js';
import { show } from '../ui/island.js';
import { obligationsEtapeSatisfaite } from './moteur.js';
import { aideEtape } from './aides-etapes.js';
import {
  enteteFeuille, fermerFeuille, formaterHeure,
  iconeLv, ouvrirFeuille, tuilePhoto,
} from './ui.js';
import { bloc, blocConnu, chargerBlocs, styleCartes } from './blocs/index.js';
import { unitesDuPoint, colisConcerne } from './unites.js';
import { envoyerSignalements, signalementsAEnvoyer } from './signalements.js';
import { zonesDe } from './zones.js';
import './scan.js';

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
  return cfg?.protocoles?.chargement ?? null;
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
  if (!cfg?.protocoles?.chargement || !liveTour?.id) return null;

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
  // Les sections affichées suivent les blocs de l'étape ; le style, la définition.
  const cartes = styleCartes(def);
  const arretsOuverts = new Set();
  const etatBlocs = { scroll: 0 };
  await chargerBlocs(def, { tour: liveTour, attendre: true });
  // Étape ouverte de l'accordéon : null = choisie automatiquement, 'aucune' = tout replié.
  let sectionOuverte = null;
  let enValidation = false;

  const corps = el('div', { className: 'lv-body' });
  const pied = el('div', { className: cartes ? 'lv-foot co-pied' : 'lv-foot' });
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
    const rep = { cagettes: ch.cagettes || {}, ...(ch.reponses || {}) };
    for (const a of actionsPhoto) {
      const m = (ch.medias || []).find((x) => x.action === a.code);
      if (m) rep[a.code] = { media_id: m.id, temperature: m.temperature ?? null };
    }
    return { [etape.code]: rep };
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
    const defilement = corps.scrollTop;
    clear(corps);
    clear(pied);

    const nomTournee = liveTour.tourTypeName || 'Tournée';
    const heureDebut = formaterHeure(ch.debut);

    const texteAideCharg = aideEtape(def?.code ?? 'chargement_depot', etape);
    const aide = texteAideCharg ? el('div', { className: 'lv-aide' }, [
      el('i', { className: 'lv-aide__i', text: 'i', attrs: { 'aria-hidden': 'true' } }),
      el('span', { text: texteAideCharg }),
    ]) : null;
    if (aide && !cartes) corps.append(aide);

    // 1. Bandeau cadenas rouge
    if (!cartes) corps.append(el('div', {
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
    const photosPrises = actionsPhoto.filter((a) => (ch.medias || []).some((m) => m.action === a.code)).length;
    const photosCompletes = actionsPhoto
      .filter((a) => a.obligatoire)
      .every((a) => (ch.medias || []).some((m) => m.action === a.code));
    const photosPage = actionsPhoto.filter((a) => a.emplacement === 'page');
    const contexte = {
      tour: liveTour, stops, ch, arretsOuverts, etat: etatBlocs, etape, cartes, def,
      unites: () => [...new Set(stops.flatMap((s) => unitesDuPoint(liveTour, s.placeId).filter((u) => colisConcerne(u, s.id))))],
      medias: {
        trouver: (code) => (ch.medias || []).find((m) => m.action === code) ?? null,
        prendre: (action) => prendreOuVoirPhoto(action),
      },
      majPied: () => majPied(),
      // Une photo placée dans la page n'a pas de bouton sur la carte de progression.
      photos: { nombre: actionsPhoto.length - photosPage.length, prises: photosPrises, completes: photosCompletes, ouvrir: () => ouvrirPhotos() },
      sauver: () => sauvegarderChargement(ch),
      redessiner: () => dessiner(),
      ouvrirSection: (cle) => { sectionOuverte = cle; },
    };
    // Chaque bloc hors photo apporte sa vue de chargement ; un bloc inconnu le dit.
    const vues = [];
    const inconnus = [];
    for (const action of etape.actions || []) {
      if (action.bloc === 'photo') continue;
      const vue = bloc(action.bloc).vueChargement?.(action, contexte);
      if (vue) vues.push(vue);
      else if (!blocConnu(action.bloc)) inconnus.push(bloc(action.bloc).rendre(action, contexte));
    }
    const unites = vues.flatMap((v) => v.unites ?? []);
    if (sectionOuverte === null) {
      sectionOuverte = vues.find((v) => !v.complet)?.cle ?? (!photosCompletes ? 'photos' : (vues[0]?.cle ?? 'photos'));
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

    for (const vue of vues) if (vue.avant) corps.append(...vue.avant());
    for (const vue of vues) if (vue.apres) corps.append(...vue.apres());
    for (const action of photosPage) {
      const media = contexte.medias.trouver(action.code);
      corps.append(
        el('div', { className: 'co-titre' }, [
          el('span', { text: action.titre || action.libelle }),
          el('span', { text: action.obligatoire ? 'Obligatoire' : 'Facultatif' }),
        ]),
        el('button', { type: 'button', className: 'co-ajout', on: { click: () => void prendreOuVoirPhoto(action) } }, [
          iconeLv('camera', { taille: 19, couleur: '#1C1C1E' }),
          el('span', { text: media ? `${action.libelle} · prise à ${formaterHeure(media.pris_le)}` : action.libelle }),
        ]),
      );
    }
    corps.append(...inconnus);

    // Sections des blocs (cagettes par point…).
    for (const vue of vues) {
      if (!vue.contenu) continue;
      corps.append(section({ ...vue, numero: ++numeroSection }));
      vue.apresDessin?.();
    }

    // Étape 2 : photos du chargement (+ température lue).
    if (!cartes) corps.append(section({
      cle: 'photos',
      numero: ++numeroSection,
      titre: 'Photos du chargement',
      compte: `${photosPrises} / ${actionsPhoto.length}`,
      complet: photosCompletes,
      contenu: contenuPhotos,
    }));

    // 4. Récapitulatif restant
    const obligPhotos = actionsPhoto.filter((a) => a.obligatoire);
    const manquePhotos = obligPhotos.filter((a) => !(ch.medias || []).some((m) => m.action === a.code)).length;
    const partiesRestantes = vues.map((v) => v.reste).filter(Boolean);
    if (manquePhotos > 0) partiesRestantes.push(`${manquePhotos} photo${manquePhotos > 1 ? 's' : ''}`);

    const texteRecap = partiesRestantes.length > 0
      ? `Il reste : ${partiesRestantes.join(' · ')}. Les photos gardent l’heure et la position.`
      : 'Tout est prêt. Les photos gardent l’heure et la position.';

    if (!cartes) {
      corps.append(el('p', { className: 'lv-sub', style: { fontSize: '12px', margin: '0 4px' }, text: texteRecap }));
    } else {
      // Les colis à pointer sont déjà annoncés par le bouton : seuls les autres manques restent écrits.
      const autres = partiesRestantes.filter((p) => !p.endsWith('à pointer'));
      if (autres.length > 0) corps.append(el('p', { className: 'lv-sub co-note', text: `Il reste : ${autres.join(' · ')}.` }));
      if (aide) corps.append(aide);
    }

    // Photos facultatives qu'aucune vue n'affiche (style « cartes » sans feuille de photos).
    if (cartes && !vues.some((v) => v.pied)) {
      const prises = new Set(vues.flatMap((v) => v.photos ?? []));
      for (const action of actionsPhoto.filter((a) => !prises.has(a.code) && a.emplacement !== 'page')) {
        const media = contexte.medias.trouver(action.code);
        corps.append(el('button', {
          type: 'button', className: 'co-ajout', on: { click: () => void prendreOuVoirPhoto(action) },
        }, [
          iconeLv('camera', { taille: 19, couleur: '#1C1C1E' }),
          el('span', { text: media ? `${action.libelle} · prise à ${formaterHeure(media.pris_le)}` : `${action.libelle} · ${action.obligatoire ? 'obligatoire' : 'facultatif'}` }),
        ]));
      }
    }

    // Pied
    let ok = obligationsEtapeSatisfaite(def, etape.code, reponsesPourMoteur(), [], stopIds, unites);
    const majPied = () => {
      ok = obligationsEtapeSatisfaite(def, etape.code, reponsesPourMoteur(), [], stopIds, unites);
      const bouton = pied.querySelector('[data-valider]');
      if (!bouton) return;
      bouton.className = `${ok && !enValidation ? 'lv-pill k' : 'lv-pill off'}${cartes ? ' co-pill' : ''}`;
      if (ok && !enValidation) bouton.removeAttribute('aria-disabled');
      else bouton.setAttribute('aria-disabled', 'true');
    };
    // Températures hors plage relevées au dépôt : à envoyer avant de valider.
    const signalements = () => (zonesDe(def).length ? signalementsAEnvoyer({
      definition: def, etape, reponses: ch.reponses, unites: contexte.unites(),
      base: { moment: 'chargement', tournee_id: liveTour.id, arret_id: null, livraison_id: null, chargement_id: ch.id },
    }) : []);
    const aSignaler = signalements().length > 0;
    for (const vue of vues) {
      const node = vue.pied?.();
      if (node) pied.append(node);
    }
    const manqueCourt = [...vues.map((v) => v.resteCourt), manquePhotos > 0 ? `${manquePhotos} photo${manquePhotos > 1 ? 's' : ''}` : null]
      .filter(Boolean).join(', ');
    const libelleValider = (photosPage.length && manqueCourt ? `Valider · ${manqueCourt}` : null)
      ?? vues.map((v) => v.libelleValider).find(Boolean) ?? 'Valider le chargement';
    const btnValider = el('button', {
      type: 'button',
      className: `${aSignaler || (ok && !enValidation) ? 'lv-pill k' : 'lv-pill off'}${cartes ? ' co-pill' : ''}`,
      attrs: aSignaler || (ok && !enValidation) ? { 'data-valider': '' } : { 'data-valider': '', 'aria-disabled': 'true' },
      text: aSignaler ? 'Envoyer le signalement' : libelleValider,
      on: {
        click: async () => {
          const aEnvoyer = signalements();
          if (aEnvoyer.length) {
            await envoyerSignalements(aEnvoyer, liveTour.id);
            await sauvegarderChargement(ch);
            dessiner();
            return;
          }
          if (!ok && cartes) {
            if (vues.some((v) => v.montrerManque?.())) return;
            const photoManque = actionsPhoto.some((a) => a.obligatoire && !(ch.medias || []).some((m) => m.action === a.code));
            if (photoManque) { ouvrirPhotos(); return; }
          }
          if (!ok) {
            // Ouvre l'étape incomplète et amène le premier point pas encore compté.
            const incomplete = vues.find((v) => !v.complet);
            const cible = incomplete?.cle ?? 'photos';
            if (sectionOuverte !== cible) {
              sectionOuverte = cible;
              dessiner();
            }
            incomplete?.defiler?.(corps);
            return;
          }
          if (enValidation) return;
          for (const vue of vues) {
            if (vue.confirmerValidation && !(await vue.confirmerValidation())) return;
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
    corps.scrollTop = defilement;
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
