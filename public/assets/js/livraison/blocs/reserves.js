// Bloc « reserves » : une réserve par palette (type, description, photo).

import { el } from '../../ui/dom.js';
import { enteteFeuille, fermerFeuille, formaterHeure, ouvrirFeuille } from '../ui.js';
import { chargerUrlMedia, genererUuid, mediasUrls, modulePhoto, titreSection } from './commun.js';
import { codeCourt } from '../sscc.js';

/** Action « reserves » d'une étape, ou null. */
export const actionReserves = (etape) => (etape?.actions ?? []).find((a) => a.bloc === 'reserves') ?? null;

/** Formule passe-partout : « sous réserve de déballage » seul ne dit rien. */
export function reserveVague(description) {
  const plat = String(description ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'");
  const mots = plat.replace(/sous reserves?|de deballage|de controle|de verification|d'usage/g, ' ').split(/[^a-z0-9]+/).filter(Boolean);
  return mots.length < 3 || mots.join(' ').length < 12;
}

/** Réserve d'une palette : par identifiant, puis par code. Renvoie [clé, réserve] ou null. */
function entree(palettes, unite) {
  if (palettes?.[unite.id]) return [unite.id, palettes[unite.id]];
  return Object.entries(palettes ?? {}).find(([, r]) => r?.code === unite.code) ?? null;
}

/** Réserve de la palette sur la feuille en cours, ou null. */
export function reserveDe(contexte, unite) {
  const action = actionReserves(contexte.etape);
  return action ? entree(contexte.liv.reponses?.[contexte.etape.code]?.[action.code]?.palettes, unite)?.[1] ?? null : null;
}

/** Toutes les réserves d'une réponse, dans l'ordre où elles ont été notées. */
export const listeReserves = (reponse) => Object.values(reponse?.palettes ?? {}).sort((a, b) => String(a.le).localeCompare(String(b.le)));

export function reservesDe(definition, liv) {
  for (const etape of definition?.etapes ?? []) {
    const action = actionReserves(etape);
    if (action) return listeReserves(liv?.reponses?.[etape.code]?.[action.code]);
  }
  return [];
}

async function oublierPhoto(liv, mediaId, modeEssai = false) {
  if (!mediaId) return;
  liv.medias = (liv.medias ?? []).filter((m) => m.id !== mediaId);
  mediasUrls.delete(mediaId);
  if (modeEssai) return;
  const modPhoto = await modulePhoto();
  await modPhoto?.supprimerPhotoLocale?.(mediaId);
}

/** Palette refusée ou remise sans réserve : la réserve et sa photo disparaissent. */
export async function retirerReserve(contexte, unite) {
  const action = actionReserves(contexte.etape);
  if (!action) return;
  const reponse = contexte.reponseEtape(contexte.etape.code)[action.code];
  const trouvee = entree(reponse?.palettes, unite);
  if (!trouvee) return;
  delete reponse.palettes[trouvee[0]];
  await oublierPhoto(contexte.liv, trouvee[1].media_id);
  await contexte.sauverLivraisonLocale(contexte.liv);
}

/**
 * Feuille « Réserve » : rien n'est enregistré sans le bouton ; la croix supprime la photo prise.
 * `absente` : palette entière manquante, sans photo demandée.
 * @returns {Promise<boolean>} vrai si la réserve est enregistrée
 */
export function ouvrirReserve(contexte, unite, { absente = false } = {}) {
  const { liv, etape, nomDuPoint, reponseEtape } = contexte;
  const action = actionReserves(etape);
  if (!action) return Promise.resolve(false);
  const ancienne = entree(liv.reponses?.[etape.code]?.[action.code]?.palettes, unite)?.[1] ?? null;
  const types = (action.types ?? []).filter((t) => t.actif !== false);
  // Une réserve d'absence et une réserve sur palette livrée ne se reprennent pas l'une l'autre.
  const reprise = ancienne && Boolean(ancienne.absente) === absente ? ancienne : null;
  let type = absente ? 'manquant' : reprise?.type ?? null;
  let description = reprise?.description ?? '';
  let media = reprise?.media_id ? (liv.medias ?? []).find((m) => m.id === reprise.media_id) ?? null : null;
  const prises = []; // photos prises dans cette feuille
  let sortiDuChamp = false;
  let enregistree = false;
  let modale = null;
  const avecPhoto = !absente;
  const libelleType = () => types.find((t) => t.code === type)?.libelle
    ?? (type === 'manquant' ? 'Manquant' : ancienne?.libelle ?? '');

  return new Promise((resolve) => {
    const bouton = el('button', { type: 'button', className: 'lv-pill k co-pill', text: 'Enregistrer la réserve' });
    const alerte = el('div', { className: 'pa-vague', attrs: { role: 'alert' } }, [
      el('b', { text: 'Réserve trop vague.' }),
      el('span', { text: 'Écrivez ce qui est abîmé, combien et où. Ex. : 2 cartons mouillés, rang du bas.' }),
    ]);
    const vague = () => Boolean(action.description_precise) && reserveVague(description);
    const pret = () => Boolean(type) && description.trim() !== '' && !vague()
      && (!avecPhoto || !action.photo_obligatoire || Boolean(media));
    const maj = () => {
      // Le message apparaît à la sortie du champ et disparaît dès que le texte convient.
      alerte.hidden = !(sortiDuChamp && description.trim() !== '' && vague());
      champ.classList.toggle('is-vague', !alerte.hidden);
      bouton.disabled = !pret();
      bouton.className = `lv-pill co-pill ${pret() ? 'k' : 'off'}`;
    };

    const puces = el('div', { className: 'co-motifs', attrs: { role: 'group', 'aria-label': 'Type de réserve' } });
    const dessinerPuces = () => puces.replaceChildren(...types.map((t) => el('button', {
      type: 'button', className: `lv-chip co-chip${type === t.code ? ' sel' : ''}`, text: t.libelle,
      attrs: { 'aria-pressed': String(type === t.code) },
      on: { click: () => { type = t.code; dessinerPuces(); maj(); } },
    })));

    const champ = el('textarea', { className: 'pa-description', attrs: { rows: '3', maxlength: '200', 'aria-label': 'Description précise' } });
    champ.value = description;
    champ.addEventListener('input', () => { description = champ.value; maj(); });
    champ.addEventListener('blur', () => { sortiDuChamp = true; maj(); });

    const zonePhoto = el('div', { className: 'pa-photo-zone' });
    const prendre = async () => {
      const modPhoto = await modulePhoto();
      const capture = await modPhoto?.capturerPhoto?.({ parentType: 'livraison', parentId: liv.id, etape: etape.code, action: 'photo_reserve' });
      if (!capture) return;
      mediasUrls.set(capture.id, URL.createObjectURL(capture.blob));
      media = { id: capture.id, etape: etape.code, action: 'photo_reserve', type: 'photo', temperature: null, pris_le: capture.pris_le, lat: capture.lat, lng: capture.lng };
      prises.push(media);
      dessinerPhoto();
      maj();
    };
    const dessinerPhoto = () => {
      if (!media) {
        zonePhoto.replaceChildren(el('button', { type: 'button', className: 'lv-pill w co-pill lv-pill--bloc', text: 'Prendre la photo', on: { click: () => void prendre() } }));
        return;
      }
      const url = mediasUrls.get(media.id) || media.blobUrl || null;
      if (!url) void chargerUrlMedia(media.id).then((u) => { if (u) dessinerPhoto(); });
      zonePhoto.replaceChildren(el('div', { className: 'co-photo' }, [
        el('div', { className: 'co-photo__voir' }, url ? [el('img', { attrs: { src: url, alt: 'Photo de la réserve' } })] : []),
        el('span', { className: 'co-photo__heure', text: `Prise à ${formaterHeure(media.pris_le)}` }),
        el('button', { type: 'button', className: 'co-photo__reprendre', text: 'Reprendre', on: { click: () => void prendre() } }),
      ]));
    };

    bouton.addEventListener('click', async () => {
      if (!pret() || enregistree) return;
      enregistree = true;
      const rep = reponseEtape(etape.code);
      const palettes = { ...(rep[action.code]?.palettes ?? {}) };
      const trouvee = entree(palettes, unite);
      if (trouvee) delete palettes[trouvee[0]];
      const gardee = avecPhoto ? media : null;
      palettes[unite.id] = {
        id: ancienne?.id ?? genererUuid(), code: unite.code, type, libelle: libelleType(),
        description: description.trim().slice(0, 200), media_id: gardee?.id ?? null, le: ancienne?.le ?? new Date().toISOString(),
        ...(absente ? { absente: true } : {}),
      };
      rep[action.code] = { palettes };
      if (ancienne?.media_id && ancienne.media_id !== gardee?.id) await oublierPhoto(liv, ancienne.media_id);
      if (gardee && !(liv.medias ?? []).some((m) => m.id === gardee.id)) liv.medias = [...(liv.medias ?? []), gardee];
      contexte.invaliderSiModifiee(etape.code);
      await contexte.sauverLivraisonLocale(liv);
      fermerFeuille(modale);
    });

    const codes = (contexte.colisDuPoint?.() ?? []).map((u) => u.code);
    const titre = `Réserve · ${codeCourt(unite.code, codes)}`;
    const poids = Number(unite.poids_g) > 0 ? `${Math.round(unite.poids_g / 1000).toLocaleString('fr-FR')} kg` : null;
    dessinerPuces();
    dessinerPhoto();
    modale = ouvrirFeuille([
      enteteFeuille(titre, { fermer: () => fermerFeuille(modale) }),
      el('div', { className: 'lv-body' }, [
        el('div', { className: 'lv-sub co-resume', text: [poids, nomDuPoint].filter(Boolean).join(' · ') }),
        ...(absente ? [] : [titreSection('TYPE', 'Obligatoire'), puces]),
        el('label', { className: 'co-bloc' }, [titreSection('DESCRIPTION PRÉCISE', 'Obligatoire'), champ]),
        alerte,
        ...(avecPhoto ? [titreSection('PHOTO', action.photo_obligatoire ? 'Obligatoire' : 'Facultatif'), zonePhoto] : []),
      ]),
      el('div', { className: 'lv-foot' }, [bouton]),
    ], {
      label: titre,
      fermable: true,
      surFermer: () => {
        // Photos prises ici et non retenues : supprimées.
        const gardee = enregistree && avecPhoto ? media?.id : null;
        for (const prise of prises) if (prise.id !== gardee) void oublierPhoto(liv, prise.id, contexte.modeEssai);
        resolve(enregistree);
      },
    });
    modale.sheet.classList.add('co-feuille');
    maj();
  });
}

/** Feuille d'ajout/modification d'une réserve en mode « ensemble » (sans palette obligatoire). */
function ouvrirReserveEnsemble(contexte, action, existante = null) {
  const { liv, etape, nomDuPoint, reponseEtape } = contexte;
  const types = (action.types ?? []).filter((t) => t.actif !== false);
  const unites = contexte.colisDuPoint?.() ?? [];
  let codeUnite = existante?.code ?? '';
  let type = existante?.type ?? null;
  let description = existante?.description ?? '';
  let media = existante?.media_id ? (liv.medias ?? []).find((m) => m.id === existante.media_id) ?? null : null;
  const prises = [];
  let sortiDuChamp = false;
  let enregistree = false;
  let modale = null;
  const libelleType = () => types.find((t) => t.code === type)?.libelle ?? existante?.libelle ?? '';

  return new Promise((resolve) => {
    const bouton = el('button', { type: 'button', className: 'lv-pill k co-pill', text: 'Enregistrer la réserve' });
    const alerte = el('div', { className: 'pa-vague', attrs: { role: 'alert' } }, [
      el('b', { text: 'Réserve trop vague.' }),
      el('span', { text: 'Écrivez ce qui est abîmé, combien et où. Ex. : 2 cartons mouillés, rang du bas.' }),
    ]);
    const vague = () => Boolean(action.description_precise) && reserveVague(description);
    const pret = () => Boolean(type) && description.trim() !== '' && !vague()
      && (!action.photo_obligatoire || Boolean(media));
    const maj = () => {
      alerte.hidden = !(sortiDuChamp && description.trim() !== '' && vague());
      champ.classList.toggle('is-vague', !alerte.hidden);
      bouton.disabled = !pret();
      bouton.className = `lv-pill co-pill ${pret() ? 'k' : 'off'}`;
    };

    const puces = el('div', { className: 'co-motifs', attrs: { role: 'group', 'aria-label': 'Type de réserve' } });
    const dessinerPuces = () => puces.replaceChildren(...types.map((t) => el('button', {
      type: 'button', className: `lv-chip co-chip${type === t.code ? ' sel' : ''}`, text: t.libelle,
      attrs: { 'aria-pressed': String(type === t.code) },
      on: { click: () => { type = t.code; dessinerPuces(); maj(); } },
    })));

    let selecteurUnite = null;
    if (unites.length) {
      const sel = el('select', { className: 'co-champ', attrs: { 'aria-label': 'Unité concernée (facultatif)' } }, [
        el('option', { attrs: { value: '' }, text: 'Aucune unité en particulier' }),
        ...unites.map((u) => el('option', { attrs: { value: u.code }, text: u.libelle ? `${u.code} · ${u.libelle}` : u.code })),
      ]);
      sel.value = codeUnite;
      sel.addEventListener('change', () => { codeUnite = sel.value; });
      selecteurUnite = el('label', { className: 'co-bloc' }, [titreSection('UNITÉ CONCERNÉE', 'Facultatif'), sel]);
    }

    const champ = el('textarea', { className: 'pa-description', attrs: { rows: '3', maxlength: '200', 'aria-label': 'Description précise' } });
    champ.value = description;
    champ.addEventListener('input', () => { description = champ.value; maj(); });
    champ.addEventListener('blur', () => { sortiDuChamp = true; maj(); });

    const zonePhoto = el('div', { className: 'pa-photo-zone' });
    const prendre = async () => {
      if (typeof contexte.capturerPhotoLibreTest === 'function') {
        const cap = await contexte.capturerPhotoLibreTest(etape.code, 'photo_reserve');
        if (!cap) return;
        media = cap;
        prises.push(media);
        dessinerPhoto();
        maj();
        return;
      }
      const modPhoto = await modulePhoto();
      const capture = await modPhoto?.capturerPhoto?.({ parentType: 'livraison', parentId: liv.id, etape: etape.code, action: 'photo_reserve' });
      if (!capture) return;
      mediasUrls.set(capture.id, URL.createObjectURL(capture.blob));
      media = { id: capture.id, etape: etape.code, action: 'photo_reserve', type: 'photo', temperature: null, pris_le: capture.pris_le, lat: capture.lat, lng: capture.lng };
      prises.push(media);
      dessinerPhoto();
      maj();
    };
    const dessinerPhoto = () => {
      if (!media) {
        zonePhoto.replaceChildren(el('button', { type: 'button', className: 'lv-pill w co-pill lv-pill--bloc', text: 'Prendre la photo', on: { click: () => void prendre() } }));
        return;
      }
      const url = mediasUrls.get(media.id) || media.blobUrl || null;
      if (!url) void chargerUrlMedia(media.id).then((u) => { if (u) dessinerPhoto(); });
      zonePhoto.replaceChildren(el('div', { className: 'co-photo' }, [
        el('div', { className: 'co-photo__voir' }, url ? [el('img', { attrs: { src: url, alt: 'Photo de la réserve' } })] : []),
        el('span', { className: 'co-photo__heure', text: `Prise à ${formaterHeure(media.pris_le)}` }),
        el('button', { type: 'button', className: 'co-photo__reprendre', text: 'Reprendre', on: { click: () => void prendre() } }),
      ]));
    };

    bouton.addEventListener('click', async () => {
      if (!pret() || enregistree) return;
      enregistree = true;
      const rep = reponseEtape(etape.code);
      const palettes = { ...(rep[action.code]?.palettes ?? {}) };
      const id = existante?.id ?? genererUuid();
      palettes[id] = {
        id,
        code: codeUnite,
        type,
        libelle: libelleType(),
        description: description.trim().slice(0, 200),
        media_id: media?.id ?? null,
        le: existante?.le ?? new Date().toISOString(),
      };
      rep[action.code] = { palettes };
      if (existante?.media_id && existante.media_id !== media?.id) await oublierPhoto(liv, existante.media_id, contexte.modeEssai);
      if (media && !(liv.medias ?? []).some((m) => m.id === media.id)) liv.medias = [...(liv.medias ?? []), media];
      contexte.invaliderSiModifiee(etape.code);
      await contexte.sauverLivraisonLocale(liv);
      fermerFeuille(modale);
    });

    const titre = existante ? 'Modifier la réserve' : 'Ajouter une réserve';
    dessinerPuces();
    dessinerPhoto();
    modale = ouvrirFeuille([
      enteteFeuille(titre, { fermer: () => fermerFeuille(modale) }),
      el('div', { className: 'lv-body' }, [
        nomDuPoint ? el('div', { className: 'lv-sub co-resume', text: nomDuPoint }) : null,
        selecteurUnite,
        titreSection('TYPE', 'Obligatoire'),
        puces,
        el('label', { className: 'co-bloc' }, [titreSection('DESCRIPTION PRÉCISE', 'Obligatoire'), champ]),
        alerte,
        titreSection('PHOTO', action.photo_obligatoire ? 'Obligatoire' : 'Facultatif'),
        zonePhoto,
      ]),
      el('div', { className: 'lv-foot' }, [bouton]),
    ], {
      label: titre,
      fermable: true,
      surFermer: () => {
        const gardee = enregistree ? media?.id : null;
        for (const prise of prises) if (prise.id !== gardee) void oublierPhoto(liv, prise.id, contexte.modeEssai);
        resolve(enregistree);
      },
    });
    modale.sheet.classList.add('co-feuille');
    maj();
  });
}

export default {
  type: 'reserves',

  satisfait(action, reponse) {
    const liste = listeReserves(reponse);
    if (action.mode === 'ensemble' && action.obligatoire && liste.length === 0) return false;
    return liste.every((r) => Boolean(r.type) && String(r.description ?? '').trim() !== ''
      && (!action.photo_obligatoire || r.absente === true || Boolean(r.media_id)));
  },

  /** En mode palette : saisie depuis la feuille de chaque palette. En mode « ensemble » : liste + bouton. */
  rendre(action, contexte) {
    if (action.mode !== 'ensemble') {
      return document.createDocumentFragment();
    }
    const { etape, liv, reponseEtape, invaliderSiModifiee, sauverLivraisonLocale, redessiner, majBoutonsPied } = contexte;
    const rep = reponseEtape(etape.code);
    const liste = listeReserves(rep[action.code]);
    const frag = document.createDocumentFragment();
    frag.append(titreSection(
      (action.libelle || 'Réserves').toLocaleUpperCase('fr-FR'),
      action.obligatoire ? 'Obligatoire' : (liste.length ? `${liste.length} / 20` : 'Facultatif'),
    ));
    if (liste.length) {
      frag.append(el('div', { className: 'lv-card co-carte' }, liste.map((r) => el('div', { className: 'lv-row pa-reserve' }, [
        el('div', { className: 'lv-grow' }, [
          el('div', {}, [
            el('b', { text: r.libelle || 'Réserve' }),
            r.code ? el('span', { className: 'co-code', text: ` · ${r.code}` }) : null,
          ]),
          el('div', { className: 'lv-sub', text: r.description }),
        ]),
        el('button', {
          type: 'button',
          className: 'co-lien',
          text: 'Modifier',
          on: {
            click: () => void ouvrirReserveEnsemble(contexte, action, r).then((ok) => {
              if (ok) { redessiner(); majBoutonsPied(); }
            }),
          },
        }),
        el('button', {
          type: 'button',
          className: 'co-lien pe-suppr-lien',
          text: 'Retirer',
          on: {
            click: async () => {
              const palettes = { ...(rep[action.code]?.palettes ?? {}) };
              delete palettes[r.id];
              rep[action.code] = { palettes };
              await oublierPhoto(liv, r.media_id, contexte.modeEssai);
              invaliderSiModifiee(etape.code);
              await sauverLivraisonLocale(liv);
              redessiner();
              majBoutonsPied();
            },
          },
        }),
      ]))));
    }
    if (liste.length < 20) {
      frag.append(el('button', {
        type: 'button',
        className: 'lv-pill w co-pill lv-pill--bloc',
        text: 'Ajouter une réserve',
        on: {
          click: () => void ouvrirReserveEnsemble(contexte, action, null).then((ok) => {
            if (ok) { redessiner(); majBoutonsPied(); }
          }),
        },
      }));
    }
    return frag;
  },

  resumer(action, contexte) {
    const liste = reservesDe(contexte.def, contexte.liv);
    const frag = document.createDocumentFragment();
    if (!liste.length) return frag;
    const codes = (contexte.colisDuPoint?.() ?? []).map((u) => u.code);
    frag.append(titreSection('RÉSERVES', String(liste.length)), el('div', { className: 'lv-card co-carte' }, liste.map((r) => el('div', { className: 'lv-row pa-reserve' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', {}, [
          el('b', { text: r.code ? `${r.libelle} · ` : r.libelle }),
          r.code ? el('span', { className: 'co-code', text: codeCourt(r.code, codes) }) : null,
        ]),
        el('div', { className: 'lv-sub', text: r.description }),
      ]),
      r.media_id ? el('span', { className: 'lv-tag t-n', text: '1 photo' }) : null,
    ]))));
    return frag;
  },

  fiche(action, { liv, etape }, support) {
    if (support !== 'preuve') return null;
    const liste = listeReserves(liv.reponses?.[etape.code]?.[action.code]);
    return liste.length ? { genre: 'reserves', reserves: liste } : null;
  },
};
