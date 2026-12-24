// Bloc « mesure » : une température comparée à un seuil, avec photo et décision au-delà.

import { el } from '../../ui/dom.js';
import { enteteFeuille, fermerFeuille, formaterHeure, iconeLv, ouvrirFeuille } from '../ui.js';
import { libelleTypePoint } from '../../activite-config.js';
import { bacsDeZone, duLieu, etiquettePlage, horsPlage, zonesDe } from '../zones.js';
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

export const depasse = (action, valeur) => horsPlage(action, valeur);

const plage = (action) => `${formaterMesure(Number(action.seuil_min))} à ${formaterMesure(Number(action.seuil_max))} °C`;
const texteSeuil = (action) => (action.zone ? `Plage : ${plage(action)}` : `Seuil : ${formaterMesure(Number(action.seuil_max))} °C maximum`);
const titreZone = (action) => `Bacs ${etiquettePlage({ min: action.seuil_min, max: action.seuil_max })}`;
const titreAction = (action) => (action.zone ? titreZone(action) : action.libelle);

/** Libellés hors / dans les limites : une zone a une plage, une mesure simple un seuil. */
const texteLimite = (action, trop) => {
  if (action.zone) return trop ? 'Hors plage' : 'Dans la plage';
  return trop ? 'Au-dessus du seuil' : 'Dans le seuil';
};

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
    text: texteLimite(action, haut),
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

/** Ce que le bouton annonce : les relevés vides d’abord, puis ce qui manque au premier relevé saisi. */
function texteManque(manquantes, rep) {
  if (!manquantes.length) return null;
  const vides = manquantes.filter((a) => typeof rep(a).valeur !== 'number').length;
  if (vides) return `${vides} température${vides > 1 ? 's' : ''} à relever`;
  const [action] = manquantes;
  const r = rep(action);
  const haut = depasse(action, r.valeur);
  const manque = [
    action.photo_obligatoire && !r.media_id ? 'photo' : null,
    haut && !String(r.note ?? '').trim() ? 'note' : null,
    haut && action.decision && !r.decision ? 'décision' : null,
  ].filter(Boolean);
  return `${haut ? 'Hors plage' : titreZone(action)} : ${manque.join(', ')} à ajouter`;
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
  const autreDepasse = !action.zone && (etape.actions || []).some((a) => a.bloc === 'mesure' && a.code !== action.code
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
    tag.textContent = texteLimite(action, trop);
    suite.hidden = !trop;
    ecrire({ valeur: v, pris_le: new Date().toISOString(), ...(trop ? {} : { decision: null, note: null }) });
    if (action.zone) { majSignalement(); void contexte.appliquerRefus().then(majBoutonsPied); }
  });
  champ.querySelector('input').classList.toggle('is-haut', haut);

  boite.append(
    el('div', { className: 'ch-temp__tete' }, [
      el('div', { className: 'lv-grow' }, [el('b', { text: titreAction(action) }), el('div', { className: 'lv-sub', text: texteSeuil(action) })]),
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

  // Zone hors plage : le signalement (heure, bacs, ce qui s'est passé, décision).
  const decision = rep().decision ?? null;
  const bacs = action.zone ? bacsDeZone(contexte.colisDuPoint(), action.zone) : [];
  const heure = el('span');
  const majSignalement = () => { heure.textContent = formaterHeure(rep().releve_le ?? rep().pris_le ?? '') || '–'; };
  if (action.zone) {
    majSignalement();
    const lieu = duLieu(libelleTypePoint(contexte.arret.type));
    suite.append(
      titreSection('SIGNALEMENT', 'Obligatoire'),
      el('div', { className: 'lv-card co-carte' }, [
        el('div', { className: 'lv-row' }, [el('span', { className: 'lv-grow', text: 'Relevé à' }), heure]),
        el('div', { className: 'lv-row' }, [el('span', { className: 'lv-grow', text: 'Bacs concernés' }), el('span', { className: 'co-code', text: bacs.map((u) => u.code).join(', ') })]),
      ]),
      champNote('Que s’est-il passé ?', true, rep().note, (note) => ecrire({ note: note || null })),
    );
    if (action.decision) {
      suite.append(
        titreSection(`DÉCISION ${lieu}`, 'Obligatoire'),
        el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': `Décision ${lieu.toLocaleLowerCase('fr-FR')}` } },
          [['refuse', 'Ils repartent au dépôt'], ['accepte', 'Le bureau est prévenu dès l’envoi.']].map(([code, detail]) =>
            ligneRadio(libelleDecision(action, code), detail, decision === code, async () => {
              reponseEtape(etape.code)[action.code] = { ...rep(), decision: code };
              await contexte.appliquerRefus();
              ecrire({ decision: code }, { redessin: true });
            }))),
      );
    }
  } else if (action.decision) {
    const question = action.question ?? 'Que décide le client ?';
    suite.append(
      titreSection(question.toLocaleUpperCase('fr-FR'), 'Obligatoire'),
      el('div', { className: 'lv-card co-carte', attrs: { role: 'radiogroup', 'aria-label': question } },
        [['reserve', 'La note figure sur la fiche'], ['refuse', 'Produits froids à zéro sur le bon']].map(([code, detail]) =>
          ligneRadio(libelleDecision(action, code), detail, decision === code, () => ecrire({ decision: code }, { redessin: true })))),
    );
  }
  if (!action.zone) {
    suite.append(champNote(
      action.decision ? 'Note de réserve' : 'Ce que vous avez fait',
      !action.decision || decision !== 'refuse',
      rep().note,
      (note) => ecrire({ note: note || null }),
    ));
  }

  const frag = document.createDocumentFragment();
  frag.append(boite, suite);
  return frag;
}

/** Chargement par zones : une ligne dans la carte « Camion », la saisie dans une feuille. */
function vueZones(action, contexte, blocMesure) {
  const { ch, etape, medias, sauver, redessiner } = contexte;
  const unites = contexte.unites();
  const mesures = (etape.actions || []).filter((a) => a.bloc === 'mesure' && a.zone && bacsDeZone(unites, a.zone).length);
  if ((etape.actions || []).find((a) => a.bloc === 'mesure' && a.zone)?.code !== action.code || !mesures.length) {
    return { cle: action.code, complet: true, reste: null };
  }
  const rep = (a) => {
    const actuel = ch.reponses?.[a.code] ?? {};
    const media = medias.trouver(a.code);
    // La photo du thermomètre est liée à sa zone par le code de l'action.
    return media ? { ...actuel, media_id: media.id } : actuel;
  };
  const ecrire = (a, maj) => {
    const suite = { ...rep(a), ...maj };
    for (const [cle, v] of Object.entries(suite)) if (v === null || v === undefined) delete suite[cle];
    ch.reponses = { ...(ch.reponses || {}), [a.code]: suite };
    void sauver();
  };
  for (const a of mesures) if (rep(a).media_id && ch.reponses?.[a.code]?.media_id !== rep(a).media_id) ecrire(a, {});
  const relevees = mesures.filter((a) => typeof rep(a).valeur === 'number').length;
  const manquantes = mesures.filter((a) => !blocMesure.satisfait(a, rep(a), { unites }));
  const complet = manquantes.length === 0;
  const trop = mesures.some((a) => depasse(a, rep(a).valeur));
  const photos = mesures.filter((a) => medias.trouver(a.code)).length;

  const ouvrirSaisie = () => {
    const corps = el('div', { className: 'lv-body' });
    let entree = null;
    const rendre = () => {
      corps.replaceChildren(...mesures.map((a) => {
        const tag = etiquette(a, rep(a).valeur);
        const note = champNote(`Ce que vous avez fait · ${titreZone(a)}`, true, rep(a).note, (n) => ecrire(a, { note: n || null }));
        note.hidden = !depasse(a, rep(a).valeur);
        const champ = saisie(a, rep(a).valeur ?? null, (v, noeud) => {
          const haut = depasse(a, v);
          ecrire(a, { valeur: v, pris_le: new Date().toISOString(), ...(haut ? {} : { note: null }) });
          note.hidden = !haut;
          noeud.classList.toggle('is-haut', haut);
          tag.hidden = v === null;
          tag.className = `lv-tag ${haut ? 't-r' : 't-g'}`;
          tag.textContent = texteLimite(a, haut);
        }, { grande: false });
        const media = medias.trouver(a.code);
        return el('div', { className: 'lv-card ch-temp' }, [
          el('div', { className: 'ch-temp__tete' }, [el('div', { className: 'lv-grow' }, [el('b', { text: titreZone(a) }), el('div', { className: 'lv-sub', text: texteSeuil(a) })]), tag]),
          champ,
          el('button', {
            type: 'button', className: 'co-ajout ch-camion__photo',
            on: { click: async () => { await medias.prendre(a); const m = medias.trouver(a.code); if (m) ecrire(a, { media_id: m.id }); rendre(); redessiner(); } },
          }, [iconeLv('camera', { taille: 18, couleur: '#1C1C1E' }), el('span', { text: media ? `Photo prise à ${formaterHeure(media.pris_le)}` : 'Photo du thermomètre' })]),
          note,
        ]);
      }));
    };
    rendre();
    entree = ouvrirFeuille([
      enteteFeuille('Températures du camion', { fermer: () => fermerFeuille(entree) }),
      corps,
      el('div', { className: 'lv-foot' }, [el('button', { type: 'button', className: 'lv-pill k co-pill', text: 'Terminé', on: { click: () => fermerFeuille(entree) } })]),
    ], { label: 'Températures du camion', fermable: true, surFermer: () => redessiner() });
    entree.sheet.classList.add('co-feuille');
  };

  return {
    cle: 'temperatures',
    complet,
    reste: texteManque(manquantes, rep),
    photos: mesures.map((a) => a.code),
    avant: () => {
      const carte = el('div', { className: 'lv-card co-carte' }, [
        el('button', { type: 'button', className: 'lv-row ph-camion', on: { click: ouvrirSaisie } }, [
          el('span', { className: `co-num${complet ? ' is-ok' : ''}`, text: `${relevees} sur ${mesures.length}` }),
          el('span', { className: 'lv-grow' }, [
            el('span', { className: 'co-bloc', text: 'Températures relevées' }),
            el('span', { className: 'lv-sub co-bloc', text: `${mesures.length} zone${mesures.length > 1 ? 's' : ''}, ${photos} photo${photos > 1 ? 's' : ''}` }),
          ]),
          trop ? el('span', { className: 'lv-tag t-r', text: 'Hors plage' }) : null,
          iconeLv('chevron-droit', { taille: 13, couleur: '#8A8A8E' }),
        ]),
      ]);
      contexte.carteCamion = carte;
      return [titreSection('CAMION'), carte];
    },
  };
}

export default {
  type: 'mesure',

  satisfait(action, reponse, contexte) {
    // Zone sans bac à contrôler : rien à relever.
    if (action.zone && contexte?.unites && !bacsDeZone(contexte.unites, action.zone).length) return true;
    if (action.peut_absent && reponse?.absent === true) return true;
    const valeur = reponse?.valeur;
    // Zone facultative : elle peut rester vide ; une valeur hors plage exige note, décision et photo.
    if (action.zone && !action.obligatoire && (typeof valeur !== 'number' || !depasse(action, valeur))) return true;
    if (typeof valeur !== 'number' || valeur < VALEUR_MIN || valeur > VALEUR_MAX) return false;
    if (action.photo_obligatoire && !(typeof reponse.media_id === 'string' && reponse.media_id.trim() !== '')) return false;
    if (!depasse(action, valeur)) return true;
    const note = String(reponse.note ?? '').trim();
    if (!action.decision) return note !== '';
    if (action.zone) return note !== '' && (reponse.decision === 'refuse' || reponse.decision === 'accepte');
    return reponse.decision === 'refuse' || (reponse.decision === 'reserve' && note !== '');
  },

  libelleManque(action, contexte) {
    const rep = (a) => contexte.liv.reponses?.[contexte.etape.code]?.[a.code] ?? {};
    const manquantes = (contexte.etape.actions || []).filter((a) => a.bloc === 'mesure' && a.zone
      && !this.satisfait(a, rep(a), { unites: contexte.colisDuPoint() }));
    return texteManque(manquantes, rep);
  },

  rendre(action, contexte) {
    if (action.zone) {
      return bacsDeZone(contexte.colisDuPoint(), action.zone).length ? carte(action, contexte) : document.createDocumentFragment();
    }
    const mesures = (contexte.etape.actions || []).filter((a) => a.bloc === 'mesure');
    const frag = document.createDocumentFragment();
    if (mesures[0]?.code === action.code) frag.append(titreSection('TEMPÉRATURE À LA LIVRAISON', action.obligatoire ? 'Obligatoire' : ''));
    frag.append(carte(action, contexte));
    return frag;
  },

  /** Lignes du récapitulatif « Températures et reprises ». */
  lignesResume(action, contexte) {
    const rep = contexte.liv.reponses?.[contexte.etapeAction.code]?.[action.code];
    if (typeof rep?.valeur !== 'number') return [];
    return [el('div', { className: 'lv-row' }, [
      el('b', { className: 'lv-grow', text: action.zone ? etiquettePlage({ min: action.seuil_min, max: action.seuil_max }) : action.libelle }),
      el('b', { className: depasse(action, rep.valeur) ? 'ch-haut' : 'ch-ok', text: `${formaterMesure(rep.valeur)} °C` }),
    ])];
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
          el('span', { className: `lv-tag ${haut ? 't-r' : 't-g'}`, text: haut ? libelleDecision(a, rep.decision) || texteLimite(a, true) : texteLimite(a, false) }),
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
    if (action.zone) return vueZones(action, contexte, this);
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
      libelle: action.zone ? titreZone(action) : action.libelle,
      seuil: action.zone ? `Plage ${plage(action)}` : `Seuil ${formaterMesure(Number(action.seuil_max))} °C`,
      valeur: rep.absent ? 'Aucun produit' : `${formaterMesure(rep.valeur)} °C`,
      haut,
      suite: haut ? [libelleDecision(action, rep.decision), rep.note].filter(Boolean).join(' · ') : '',
      mediaId: rep.media_id ?? null,
    };
  },
};
