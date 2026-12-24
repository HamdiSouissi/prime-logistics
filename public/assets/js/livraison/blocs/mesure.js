// Bloc « mesure » : une température comparée à un seuil, avec photo et décision au-delà.

import { el } from '../../ui/dom.js';
import { formaterHeure, iconeLv } from '../ui.js';
import { chargerUrlMedia, mediasUrls, titreSection, ligneRadio } from './commun.js';

export const VALEUR_MIN = -60;
export const VALEUR_MAX = 60;

/** « 3,2 », « 3.2 » ou « −18 » → nombre à une décimale ; null si illisible ou hors bornes. */
export function lireMesure(texte) {
  const propre = String(texte ?? '').trim().replace(',', '.').replace('−', '-');
  if (!/^-?\d{1,2}(\.\d*)?$/.test(propre)) return null;
  const n = Math.round(Number(propre) * 10) / 10;
  return n >= VALEUR_MIN && n <= VALEUR_MAX ? n : null;
}

/** « 3,2 » / « −19,4 » pour l'affichage. */
export const formaterMesure = (v) => (typeof v === 'number' ? String(v).replace('.', ',').replace('-', '−') : '');

export const depasse = (action, valeur) => typeof valeur === 'number' && valeur > Number(action.seuil_max);

const texteSeuil = (action) => `Seuil : ${formaterMesure(Number(action.seuil_max))} °C maximum`;

const LIBELLES_DECISION = { reserve: 'Accepté avec réserve', refuse: 'Refusé par le client' };
export const libelleDecision = (action, decision) => action.choix?.[decision] ?? LIBELLES_DECISION[decision] ?? '';

/** Saisie d'une température : grand champ et bouton « ± » (certains claviers n'ont pas le signe moins). */
function saisie(action, valeur, surSaisie, { grande = true } = {}) {
  const champ = el('input', {
    className: 'ch-temp__champ',
    attrs: { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': `Température ${action.libelle}`, placeholder: '–' },
  });
  champ.value = formaterMesure(valeur);
  const lire = () => surSaisie(lireMesure(champ.value), champ);
  champ.addEventListener('input', lire);
  const signe = el('button', {
    type: 'button',
    className: 'ch-temp__signe',
    text: '±',
    attrs: { 'aria-label': `Changer le signe · ${action.libelle}` },
    on: {
      click: () => {
        champ.value = /^\s*[-−]/.test(champ.value) ? champ.value.replace(/^\s*[-−]/, '') : `−${champ.value.trim()}`;
        lire();
      },
    },
  });
  return el('label', { className: `ch-temp__saisie${grande ? ' is-grande' : ''}` }, [
    signe, champ, el('span', { className: 'ch-temp__unite', text: '°C' }),
  ]);
}

function etiquette(action, valeur, absent = false) {
  if (absent) return el('span', { className: 'lv-tag t-n', text: 'Aucun produit' });
  const haut = depasse(action, valeur);
  const tag = el('span', {
    className: `lv-tag ${haut ? 't-r' : 't-g'}`,
    text: haut ? 'Au-dessus du seuil' : 'Dans le seuil',
  });
  tag.hidden = typeof valeur !== 'number';
  return tag;
}

function champNote(libelle, obligatoire, valeur, surSaisie) {
  const champ = el('input', { className: 'ch-note', attrs: { type: 'text', maxlength: '200', 'aria-label': libelle } });
  champ.value = valeur ?? '';
  champ.addEventListener('input', () => surSaisie(champ.value.slice(0, 200)));
  return el('label', { className: 'ch-note__bloc' }, [titreSection(libelle.toLocaleUpperCase('fr-FR'), obligatoire ? 'Obligatoire' : 'Facultatif'), champ]);
}

/** Carte d'une mesure à la livraison : valeur, photo, puis décision au-delà du seuil. */
function carte(action, contexte) {
  const {
    etape, reponseEtape, trouverMedia, redessiner, sauverLivraisonLocale, liv,
    capturerEtAssocierPhoto, supprimerPhotoEtape, ouvrirVisionneuseOuCapture, invaliderSiModifiee, majBoutonsPied,
  } = contexte;
  const rep = () => reponseEtape(etape.code)[action.code] ?? {};
  const ecrire = (maj, { redessin = false } = {}) => {
    const suite = { ...rep(), ...maj };
    for (const [cle, v] of Object.entries(suite)) if (v === null || v === undefined) delete suite[cle];
    reponseEtape(etape.code)[action.code] = suite;
    invaliderSiModifiee(etape.code);
    void sauverLivraisonLocale(liv);
    if (redessin) redessiner();
    else majBoutonsPied();
  };

  if (rep().absent) {
    return el('div', { className: 'lv-card ch-temp' }, [
      el('div', { className: 'ch-temp__tete' }, [
        el('div', { className: 'lv-grow' }, [el('b', { text: action.libelle }), el('div', { className: 'lv-sub', text: action.libelle_absent })]),
        etiquette(action, null, true),
      ]),
      el('button', { type: 'button', className: 'co-lien', text: 'Relever la température', on: { click: () => ecrire({ absent: null }, { redessin: true }) } }),
    ]);
  }

  const valeur = rep().valeur ?? null;
  // Une autre mesure de l'étape dépasse : celle qui est en règle se replie sur une ligne.
  const autreDepasse = (etape.actions || []).some((a) => a.bloc === 'mesure' && a.code !== action.code
    && depasse(a, reponseEtape(etape.code)[a.code]?.valeur));
  if (autreDepasse && typeof valeur === 'number' && !depasse(action, valeur) && (!action.photo_obligatoire || rep().media_id)) {
    return el('div', { className: 'lv-card ch-temp ch-temp--ligne' }, [
      el('b', { className: 'lv-grow', text: action.libelle }),
      el('b', { className: 'ch-ok', text: `${formaterMesure(valeur)} °C` }),
      etiquette(action, valeur),
    ]);
  }

  const mediaId = rep().media_id ?? null;
  const media = trouverMedia(mediaId);
  const url = media ? (mediasUrls.get(mediaId) || media.blobUrl || null) : null;
  if (media && !url) void chargerUrlMedia(mediaId).then((ok) => { if (ok) redessiner(); });

  const vignette = media
    ? el('button', {
      type: 'button', className: 'ch-temp__photo', attrs: { 'aria-label': `Voir la photo du thermomètre · ${action.libelle}` },
      on: { click: () => ouvrirVisionneuseOuCapture(etape.code, action) },
    }, url ? [el('img', { attrs: { src: url, alt: '' } })] : [el('span', { text: formaterHeure(media.pris_le) })])
    : el('button', {
      type: 'button', className: 'ch-temp__photo is-vide', on: { click: () => void capturerEtAssocierPhoto(etape.code, action) },
    }, [iconeLv('camera', { taille: 22 }), el('span', { text: action.photo_obligatoire ? 'Photo' : 'Photo · facultatif' })]);

  const haut = depasse(action, valeur);
  const tag = etiquette(action, valeur);
  const boite = el('div', { className: `lv-card ch-temp${haut ? ' is-haut' : ''}` });
  const suite = el('div', { className: 'ch-temp__suite' });
  suite.hidden = !haut;

  const champ = saisie(action, valeur, (v, noeud) => {
    const trop = depasse(action, v);
    boite.classList.toggle('is-haut', trop);
    noeud.classList.toggle('is-haut', trop);
    tag.hidden = v === null;
    tag.className = `lv-tag ${trop ? 't-r' : 't-g'}`;
    tag.textContent = trop ? 'Au-dessus du seuil' : 'Dans le seuil';
    suite.hidden = !trop;
    ecrire({ valeur: v, pris_le: new Date().toISOString(), ...(trop ? {} : { decision: null, note: null }) });
  });
  champ.querySelector('input').classList.toggle('is-haut', haut);

  boite.append(
    el('div', { className: 'ch-temp__tete' }, [
      el('div', { className: 'lv-grow' }, [el('b', { text: action.libelle }), el('div', { className: 'lv-sub', text: texteSeuil(action) })]),
      tag,
    ]),
    el('div', { className: 'ch-temp__rang' }, [champ, vignette]),
  );
  if (action.peut_absent) {
    boite.append(el('button', {
      type: 'button', className: 'co-lien', text: action.libelle_absent,
      on: {
        click: async () => {
          if (rep().media_id) await supprimerPhotoEtape(etape.code, action);
          reponseEtape(etape.code)[action.code] = {};
          ecrire({ absent: true }, { redessin: true });
        },
      },
    }));
  }

  // Au-delà du seuil : la décision du client, puis la note.
  const decision = rep().decision ?? null;
  if (action.decision) {
    const question = action.question ?? 'Que décide le client ?';
    suite.append(
      titreSection(question.toLocaleUpperCase('fr-FR'), 'Obligatoire'),
      el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': question } },
        [['reserve', 'La note figure sur la fiche'], ['refuse', 'Produits froids à zéro sur le bon']].map(([code, detail]) =>
          ligneRadio(libelleDecision(action, code), detail, decision === code, () => ecrire({ decision: code }, { redessin: true })))),
    );
  }
  suite.append(champNote(
    action.decision ? 'Note de réserve' : 'Ce que vous avez fait',
    !action.decision || decision !== 'refuse',
    rep().note,
    (note) => ecrire({ note: note || null }),
  ));

  const frag = document.createDocumentFragment();
  frag.append(boite, suite);
  return frag;
}

export default {
  type: 'mesure',

  satisfait(action, reponse) {
    if (action.peut_absent && reponse?.absent === true) return true;
    const valeur = reponse?.valeur;
    if (typeof valeur !== 'number' || valeur < VALEUR_MIN || valeur > VALEUR_MAX) return false;
    if (action.photo_obligatoire && !(typeof reponse.media_id === 'string' && reponse.media_id.trim() !== '')) return false;
    if (!depasse(action, valeur)) return true;
    const note = String(reponse.note ?? '').trim();
    if (!action.decision) return note !== '';
    return reponse.decision === 'refuse' || (reponse.decision === 'reserve' && note !== '');
  },

  rendre(action, contexte) {
    const mesures = (contexte.etape.actions || []).filter((a) => a.bloc === 'mesure');
    const frag = document.createDocumentFragment();
    if (mesures[0]?.code === action.code) frag.append(titreSection('TEMPÉRATURE À LA LIVRAISON', action.obligatoire ? 'Obligatoire' : ''));
    frag.append(carte(action, contexte));
    return frag;
  },

  /** Clôture : une ligne par température relevée. */
  resumer(action, contexte) {
    const { def, liv } = contexte;
    const lignes = [];
    for (const etape of def.etapes || []) {
      for (const a of (etape.actions || []).filter((x) => x.bloc === 'mesure')) {
        const rep = liv.reponses?.[etape.code]?.[a.code];
        if (typeof rep?.valeur !== 'number') continue;
        const haut = depasse(a, rep.valeur);
        lignes.push(el('div', { className: 'lv-row' }, [
          el('b', { className: 'lv-grow', text: a.libelle }),
          el('b', { className: haut ? 'ch-haut' : 'ch-ok', text: `${formaterMesure(rep.valeur)} °C` }),
          el('span', { className: `lv-tag ${haut ? 't-r' : 't-g'}`, text: haut ? libelleDecision(a, rep.decision) || 'Au-dessus du seuil' : 'Dans le seuil' }),
        ]));
      }
    }
    const frag = document.createDocumentFragment();
    frag.append(titreSection('TEMPÉRATURES'), el('div', { className: 'lv-card co-carte' }, lignes.length ? lignes : [
      el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucune température relevée' })]),
    ]));
    return frag;
  },

  /** Chargement au dépôt : toutes les températures du camion dans une carte, avec la photo du thermomètre. */
  vueChargement(action, contexte) {
    const { ch, etape, medias, sauver, redessiner, majPied } = contexte;
    const mesures = (etape.actions || []).filter((a) => a.bloc === 'mesure');
    if (mesures[0]?.code !== action.code) return null;
    const actPhoto = (etape.actions || []).find((a) => a.bloc === 'photo' && a.code === action.photo);
    const rep = (a) => ch.reponses?.[a.code] ?? {};
    const faites = () => mesures.every((a) => this.satisfait(a, rep(a)));
    const ecrire = (a, maj) => {
      const suite = { ...rep(a), ...maj };
      for (const [cle, v] of Object.entries(suite)) if (v === null || v === undefined) delete suite[cle];
      ch.reponses = { ...(ch.reponses || {}), [a.code]: suite };
      void sauver();
    };

    const carteCamion = () => {
      const tag = el('span', { className: 'lv-tag' });
      const majTag = () => {
        const valeurs = mesures.filter((a) => typeof rep(a).valeur === 'number');
        const trop = valeurs.some((a) => depasse(a, rep(a).valeur));
        tag.hidden = valeurs.length === 0;
        tag.className = `lv-tag ${trop ? 't-r' : 't-g'}`;
        tag.textContent = trop ? 'Au-dessus du seuil' : 'Dans les seuils';
      };
      majTag();
      const suites = [];
      const champs = mesures.map((a) => {
        const corps = el('div', { className: 'ch-camion__col' }, [el('span', { className: 'lv-sub', text: a.libelle_court || a.libelle })]);
        if (rep(a).absent) {
          corps.append(el('button', { type: 'button', className: 'co-lien', text: 'Relever', on: { click: () => { ecrire(a, { absent: null }); redessiner(); } } }));
          return corps;
        }
        const note = champNote(`Ce que vous avez fait · ${a.libelle_court || a.libelle}`, true, rep(a).note, (n) => { ecrire(a, { note: n || null }); majPied(); });
        note.hidden = !depasse(a, rep(a).valeur);
        suites.push(note);
        const champ = saisie(a, rep(a).valeur ?? null, (v, noeud) => {
          ecrire(a, { valeur: v, pris_le: new Date().toISOString(), ...(depasse(a, v) ? {} : { note: null }) });
          note.hidden = !depasse(a, v);
          noeud.classList.toggle('is-haut', depasse(a, v));
          majTag();
          majPied();
        }, { grande: false });
        champ.querySelector('input').classList.toggle('is-haut', depasse(a, rep(a).valeur));
        corps.append(champ);
        if (a.peut_absent) {
          corps.append(el('button', { type: 'button', className: 'co-lien ch-camion__absent', text: `Pas de ${String(a.libelle_court || a.libelle).toLocaleLowerCase('fr-FR')}`, on: { click: () => { ch.reponses = { ...(ch.reponses || {}), [a.code]: { absent: true } }; void sauver(); redessiner(); } } }));
        }
        return corps;
      });
      const media = actPhoto ? medias.trouver(actPhoto.code) : null;
      return el('div', { className: 'lv-card ch-camion' }, [
        el('div', { className: 'ch-temp__tete' }, [el('b', { className: 'lv-grow', text: 'Température du camion' }), tag]),
        el('div', { className: 'ch-camion__cols' }, champs),
        ...suites,
        actPhoto ? el('button', {
          type: 'button', className: 'co-ajout ch-camion__photo', on: { click: () => void medias.prendre(actPhoto) },
        }, [
          iconeLv('camera', { taille: 18, couleur: '#1C1C1E' }),
          el('span', { text: media ? `${actPhoto.libelle} · prise à ${formaterHeure(media.pris_le)}` : actPhoto.libelle }),
        ]) : null,
      ]);
    };

    return {
      cle: 'temperatures',
      complet: faites(),
      reste: faites() ? null : 'températures du camion',
      photos: actPhoto ? [actPhoto.code] : [],
      avant: () => [carteCamion()],
    };
  },

  /** Fiche : valeur, seuil appliqué et photo (définition enregistrée avec la livraison). */
  fiche(action, donnees, support) {
    if (support !== 'preuve') return null;
    const rep = donnees.reponse;
    if (!rep || (!rep.absent && typeof rep.valeur !== 'number')) return null;
    const haut = depasse(action, rep.valeur);
    return {
      genre: 'temperature',
      libelle: action.libelle,
      seuil: `Seuil ${formaterMesure(Number(action.seuil_max))} °C`,
      valeur: rep.absent ? 'Aucun produit' : `${formaterMesure(rep.valeur)} °C`,
      haut,
      suite: haut ? [libelleDecision(action, rep.decision), rep.note].filter(Boolean).join(' · ') : '',
      mediaId: rep.media_id ?? null,
    };
  },
};
