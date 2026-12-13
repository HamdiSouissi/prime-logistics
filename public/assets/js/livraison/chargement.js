// V1.4 — Feuille « Chargement au dépôt » (obligatoire au démarrage si l'activité est choisie).
import { clear, el } from '../ui/dom.js';
import { getConfigLivraison } from '../auth.js';
import { getState, setState } from '../state.js';
import { show } from '../ui/island.js';
import { obligationsEtapeSatisfaite } from './moteur.js';
import {
  badgeNumero, compteur, enteteFeuille, fermerFeuille, formaterHeure,
  iconeLv, ouvrirFeuille, tuilePhoto,
} from './ui.js';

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

export function estChargementRequisNonValide(liveTour) {
  const cfg = getConfigLivraison();
  if (!cfg?.activite || !cfg?.protocoles?.chargement || !liveTour?.id) return false;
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
  const cfg = getConfigLivraison();
  if (!cfg?.activite || !cfg?.protocoles?.chargement || !liveTour?.id) return;
  if (liveTour.status !== 'in_progress' || liveTour.loadingDoneAt) return;
  const ch = await obtenirChargement(liveTour.id);
  if (ch && ch.statut !== 'valide') {
    await ouvrirFeuilleChargement(liveTour);
  } else if (!ch && liveTour.stops?.every((s) => s.status === 'pending')) {
    await demarrerChargementSiRequis(liveTour);
  }
}

export async function ouvrirFeuilleChargement(liveTourArg = null) {
  const liveTour = liveTourArg ?? getState().liveTour;
  const cfg = getConfigLivraison();
  if (!liveTour || !cfg?.activite || !cfg?.protocoles?.chargement) return;
  if (entreeActive && tourneeOuverteId === liveTour.id) return;

  const proto = cfg.protocoles.chargement;
  const def = proto.definition;
  const etape = def?.etapes?.[0];
  if (!etape) return;

  let ch = await obtenirChargement(liveTour.id);
  if (!ch) {
    ch = {
      id: globalThis.crypto?.randomUUID?.() ?? `ch-${Date.now()}`,
      tournee_id: liveTour.id,
      protocole_id: proto.id,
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
  let toutAfficher = false;
  let enValidation = false;

  const corps = el('div', { className: 'lv-body' });
  const pied = el('div', { className: 'lv-foot' });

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

    // 1. Bandeau cadenas rouge
    corps.append(el('div', {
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

    // 2. Cagettes par point
    const nbComptes = stopIds.filter((id) => ch.cagettes?.[id] !== undefined && ch.cagettes?.[id] !== null).length;
    corps.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: '1 · CAGETTES TROUVÉES PAR POINT' }),
      el('span', { text: `${nbComptes} / ${stops.length}` }),
    ]));

    const affiches = toutAfficher ? stops : stops.slice(0, 4);
    const carteCagettes = el('div', { className: 'lv-card', style: { overflow: 'hidden' } });
    for (const stop of affiches) {
      const val = ch.cagettes?.[stop.id] ?? null;
      const prepCag = stop.preparation?.cagettes;
      const aEcart = prepCag !== null && prepCag !== undefined && val !== null && Number(val) !== Number(prepCag);
      const ecart = aEcart ? Math.abs(Number(val) - Number(prepCag)) : 0;

      carteCagettes.append(el('div', {
        className: 'lv-row',
        style: aEcart ? { background: 'rgba(255,240,214,.6)' } : undefined,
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
            ch.cagettes = { ...(ch.cagettes || {}), [stop.id]: v };
            void sauvegarderChargement(ch);
            dessiner();
          },
        }),
      ]));
    }

    if (!toutAfficher && stops.length > 4) {
      carteCagettes.append(el('div', {
        className: 'lv-row',
        style: { justifyContent: 'center', minHeight: '40px' },
      }, [
        el('button', {
          type: 'button',
          className: 'lv-link',
          text: `Voir les ${stops.length - 4} autres points`,
          on: {
            click: () => {
              toutAfficher = true;
              dessiner();
            },
          },
        }),
      ]));
    }
    corps.append(carteCagettes);

    // 3. Photos du chargement
    const photosPrises = actionsPhoto.filter((a) => (ch.medias || []).some((m) => m.action === a.code)).length;
    corps.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: '2 · PHOTOS DU CHARGEMENT' }),
      el('span', { text: `${photosPrises} / ${actionsPhoto.length}` }),
    ]));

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
      }));
    }
    corps.append(grillePhotos);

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
      corps.append(el('div', { className: 'lv-field', style: { flex: 'none' } }, [
        el('span', { className: 'lv-sub', style: { flex: 'none' }, text: 'Température lue' }),
        inputTemp,
        el('span', { className: 'lv-sub', text: '°C' }),
      ]));
    }

    // 4. Récapitulatif restant
    const manquePoints = Math.max(0, stops.length - nbComptes);
    const obligPhotos = actionsPhoto.filter((a) => a.obligatoire);
    const manquePhotos = obligPhotos.filter((a) => !(ch.medias || []).some((m) => m.action === a.code)).length;
    const partiesRestantes = [];
    if (manquePoints > 0) partiesRestantes.push(`${manquePoints} point${manquePoints > 1 ? 's' : ''} à compter`);
    if (manquePhotos > 0) partiesRestantes.push(`${manquePhotos} photo${manquePhotos > 1 ? 's' : ''}`);

    const texteRecap = partiesRestantes.length > 0
      ? `Il reste : ${partiesRestantes.join(' · ')}. Les photos gardent l’heure et la position.`
      : 'Tout est prêt. Les photos gardent l’heure et la position.';

    corps.append(el('p', { className: 'lv-sub', style: { fontSize: '12px', margin: '0 4px' }, text: texteRecap }));

    // Pied
    const ok = obligationsEtapeSatisfaite(def, etape.code, reponsesPourMoteur(), [], stopIds);
    const btnValider = el('button', {
      type: 'button',
      className: ok && !enValidation ? 'lv-pill k' : 'lv-pill off',
      attrs: ok && !enValidation ? {} : { 'aria-disabled': 'true' },
      text: 'Valider le chargement',
      on: {
        click: async () => {
          if (!ok) {
            const pointCacheManquant = stops.slice(4).some((s) => ch.cagettes?.[s.id] === undefined || ch.cagettes?.[s.id] === null);
            if (!toutAfficher && pointCacheManquant) {
              toutAfficher = true;
              dessiner();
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
