// Bloc « photo » : prise, vignette, température.

import { el } from '../../ui/dom.js';
import { formaterHeure, iconeLv, tuilePhoto } from '../ui.js';
import {
  chargerUrlMedia, formaterCoords, libelleCourtPhoto, mediasUrls, parseTemperature, titreSection,
} from './commun.js';

function vignetteColis(contexte, media, { libelle, surVoir, surReprendre, surSupprimer }) {
  const { redessiner: dessiner, mediaEnAttente } = contexte;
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

/** Étape « arrivée » : grande tuile, température et reprise. */
function rendreArrivee(action, contexte) {
  const {
    etape: etapeDef, reponseEtape, trouverMedia, mediaEnAttente, redessiner: dessiner, sauverLivraisonLocale, liv,
    capturerEtAssocierPhoto, supprimerPhotoEtape, ouvrirVisionneuseOuCapture,
  } = contexte;
  const rep = reponseEtape(etapeDef.code);
  const frag = document.createDocumentFragment();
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
  return frag;
}

/** Relevé : tuile d'une grille de photos. */
function rendreGrille(action, contexte) {
  const {
    etape: etapeDef, reponseEtape, trouverMedia, mediaEnAttente, redessiner: dessiner, sauverLivraisonLocale, liv,
    capturerEtAssocierPhoto, supprimerPhotoEtape, ouvrirVisionneuseOuCapture,
  } = contexte;
  const rep = reponseEtape(etapeDef.code);
  const mediaId = rep[action.code]?.media_id ?? null;
  const media = trouverMedia(mediaId);
  const url = media ? (mediasUrls.get(mediaId) || media.blobUrl || null) : null;
  if (media && !url) {
    void chargerUrlMedia(mediaId).then((loaded) => { if (loaded) dessiner(); });
  }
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
  return tuile;
}

/** Photo au-dessus du bon de livraison : textes portés par l'action, sinon déduits du point. */
function rendreAvecTitre(action, contexte) {
  const {
    etape: etapeDef, reponseEtape, trouverMedia, mediaEnAttente, redessiner: dessiner, sauverLivraisonLocale, liv,
    capturerEtAssocierPhoto, supprimerPhotoEtape, ouvrirVisionneuseOuCapture,
  } = contexte;
  const rep = reponseEtape(etapeDef.code);
  const boutique = contexte.arret.type === 'boutique';
  const titre = action.titre_photo ?? (boutique ? 'PHOTO DES CARTONS' : 'PHOTO APRÈS MISE EN RAYON');
  const invite = action.invite_photo ?? (boutique ? 'Prendre la photo des cartons' : 'Prendre la photo de la vitrine');
  const frag = document.createDocumentFragment();
  const mediaId = rep[action.code]?.media_id ?? null;
  const media = trouverMedia(mediaId);
  const url = media ? (mediasUrls.get(mediaId) || media.blobUrl || null) : null;
  if (media && !url) {
    void chargerUrlMedia(mediaId).then((loaded) => { if (loaded) dessiner(); });
  }
  frag.append(el('div', { className: 'lv-cap' }, [
    el('span', { text: titre }),
    el('span', { text: `${media ? 1 : 0} / 1` }),
  ]));

  const coordsTxt = media ? formaterCoords(media.lat, media.lng) : '';
  const heureTxt = media ? [formaterHeure(media.pris_le), coordsTxt].filter(Boolean).join(' · ') : '';
  const tuile = tuilePhoto({
    libelle: media ? '' : (invite),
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
  return frag;
}

/** Photo d'une remise avec colis : grande vignette, ou zone à remplir. */
function rendreCarte(action, contexte) {
  const {
    etape: etapeDef, reponseEtape, trouverMedia, mediaEnAttente, redessiner: dessiner, sauverLivraisonLocale, liv,
    capturerEtAssocierPhoto, supprimerPhotoEtape, ouvrirVisionneuseOuCapture,
  } = contexte;
  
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
  frag.append(vignetteColis(contexte, media, {
    libelle: action.libelle,
    surVoir: () => ouvrirVisionneuseOuCapture(etapeDef.code, action),
    surReprendre: prendre,
    surSupprimer: () => void supprimerPhotoEtape(etapeDef.code, action),
  }));
  const coords = formaterCoords(media.lat, media.lng);
  if (coords) frag.append(el('div', { className: 'lv-sub co-note', text: coords }));
  return frag;
}

function rendreSimple(action, contexte) {
  const {
    etape: etapeDef, reponseEtape, trouverMedia, mediaEnAttente, redessiner: dessiner, sauverLivraisonLocale, liv,
    capturerEtAssocierPhoto, supprimerPhotoEtape, ouvrirVisionneuseOuCapture,
  } = contexte;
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

export default {
  type: 'photo',

  satisfait(action, reponse) {
    return typeof reponse?.media_id === 'string' && reponse.media_id.trim() !== '';
  },

  rendre(action, contexte) {
    switch (contexte.presentation) {
      case 'arrivee': return rendreArrivee(action, contexte);
      case 'releve': return rendreGrille(action, contexte);
      case 'bl': return rendreAvecTitre(action, contexte);
      default: return contexte.cartes ? rendreCarte(action, contexte) : rendreSimple(action, contexte);
    }
  },

  /** Titre de section et compte des photos prises, avant les tuiles. */
  entete(actions, contexte) {
    const { etape, reponseEtape } = contexte;
    const rep = reponseEtape(etape.code);
    if (contexte.presentation === 'arrivee') {
      const obligatoires = actions.filter((a) => a.obligatoire);
      return el('div', { className: 'lv-cap' }, [
        el('span', { text: `ÉTAPE ${etape.code} · ${String(etape.nom || 'ARRIVÉE').toUpperCase()}` }),
        el('span', { text: `${obligatoires.filter((a) => rep[a.code]?.media_id).length} / ${obligatoires.length || actions.length}` }),
      ]);
    }
    return el('div', { className: 'lv-cap' }, [
      el('span', { text: `PHOTOS · ÉTAPE ${etape.code}` }),
      el('span', { text: `${actions.filter((a) => rep[a.code]?.media_id).length} / ${actions.length}` }),
    ]);
  },

  /** Champ de température sous la grille, pour la dernière photo prise qui en demande une. */
  apresGrille(actions, contexte) {
    const {
      etape: etapeDef, reponseEtape, trouverMedia, mediaEnAttente, redessiner: dessiner, sauverLivraisonLocale, liv,
      capturerEtAssocierPhoto, supprimerPhotoEtape, ouvrirVisionneuseOuCapture,
    } = contexte;
    const rep = reponseEtape(etapeDef.code);
    const prises = actions.filter((a) => a.temperature && trouverMedia(rep[a.code]?.media_id));
    if (prises.length === 0) return null;
    const action = prises[prises.length - 1];
    const media = trouverMedia(rep[action.code].media_id);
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
    return champ;
  },
};
