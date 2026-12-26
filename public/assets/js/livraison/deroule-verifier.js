// V1.7.0.6 — Vérification (identique à DerouleService::verifier), compilation en mémoire
// pour l'aperçu/essai chauffeur, et comparaison de versions par identifiants stables.

export const LETTRES = ['A', 'B', 'C', 'D', 'E', 'F'];
export const ETAPES_MIN = 2;
export const ETAPES_MAX = 6;
export const BLOCS_MAX_PAR_ETAPE = 8;
export const BLOCS_UNIQUES = new Set(['liste_bl_modifiable', 'scan_unites', 'reserves', 'signature', 'resume']);

/**
 * Vérification complète du contenu d'éditeur (mêmes codes et règles que DerouleService::verifier).
 * @returns {Array<{code: string, type: ?string, etape_id: ?string, bloc_id: ?string, texte: string, action: string}>}
 */
export function verifierDeroule(contenu) {
  const erreurs = [];
  const ajouter = (code, type, etapeId, blocId, texte, action) => {
    erreurs.push({ code, type, etape_id: etapeId, bloc_id: blocId, texte, action });
  };

  const mots = contenu?.mots && typeof contenu.mots === 'object' ? contenu.mots : {};
  const nomMag = String(mots.magasin?.nom ?? '').trim();
  const nomBou = String(mots.boutique?.nom ?? '').trim();
  const durMag = Number(mots.magasin?.duree ?? 0);
  const durBou = Number(mots.boutique?.duree ?? 0);

  if (!nomMag || nomMag.length > 30 || !nomBou || nomBou.length > 30) {
    ajouter('NOMS_TYPES', null, null, null, 'Donnez un nom aux deux types de points (1 à 30 caractères).', 'ouvrir_types');
  } else if (nomMag.toLocaleLowerCase('fr-FR') === nomBou.toLocaleLowerCase('fr-FR')) {
    ajouter('NOMS_TYPES_IDENTIQUES', null, null, null, 'Les deux types de points doivent porter des noms différents.', 'ouvrir_types');
  }
  if (!Number.isFinite(durMag) || durMag < 1 || durMag > 240 || !Number.isFinite(durBou) || durBou < 1 || durBou > 240) {
    ajouter('DUREE_INVALIDE', null, null, null, 'La durée par point doit être comprise entre 1 et 240 minutes.', 'ouvrir_types');
  }

  const motifs = Array.isArray(contenu?.motifs_echec) ? contenu.motifs_echec : [];
  const aAutre = motifs.some((m) => m && (m.id === 'other' || String(m.label ?? '').trim().toLocaleLowerCase('fr-FR') === 'autre'));
  if (motifs.length < 1 || motifs.length > 10 || !aAutre) {
    ajouter('MOTIFS_ECHEC', null, null, null, 'Gardez de 1 à 10 motifs d’échec, dont « Autre ».', 'ouvrir_motifs');
  }

  let aUnScan = false;
  for (const type of ['magasin', 'boutique']) {
    const nomType = type === 'magasin' ? (nomMag || 'Point principal') : (nomBou || 'Point secondaire');
    const etapes = Array.isArray(contenu?.deroules?.[type]) ? contenu.deroules[type] : [];

    if (etapes.length < ETAPES_MIN) {
      ajouter('TROP_PEU_ETAPES', type, null, null, `${nomType} : ajoutez au moins 2 étapes.`, 'ajouter_etape');
    }
    if (etapes.length > ETAPES_MAX) {
      ajouter('TROP_ETAPES', type, null, null, `${nomType} : 6 étapes au maximum.`, 'ouvrir_type');
    }

    const compteurUniques = new Map();
    const blocsPrecedents = new Map();
    const tousBlocs = new Map();
    for (const e of etapes) {
      for (const b of e?.blocs || []) {
        if (b?.id) tousBlocs.set(b.id, b);
      }
    }

    etapes.forEach((etape, idx) => {
      const eId = String(etape?.id ?? '');
      const eNom = String(etape?.nom ?? '').trim();
      const lettre = LETTRES[idx] ?? String(idx + 1);
      const blocs = Array.isArray(etape?.blocs) ? etape.blocs : [];

      if (!eNom || eNom.length > 20) {
        ajouter('ETAPE_NOM', type, eId, null, `${nomType} · étape ${lettre} : donnez un nom (1 à 20 caractères).`, 'ouvrir_etape');
      }
      if (!blocs.length) {
        ajouter('ETAPE_VIDE', type, eId, null, `${nomType} · ${eNom || `étape ${lettre}`} : ajoutez au moins un bloc.`, 'ajouter_bloc');
      }
      if (blocs.length > BLOCS_MAX_PAR_ETAPE) {
        ajouter('TROP_BLOCS', type, eId, null, `${nomType} · ${eNom || `étape ${lettre}`} : 8 blocs au maximum.`, 'ouvrir_etape');
      }

      const estDerniere = idx === etapes.length - 1;
      let aResume = false;

      for (const bloc of blocs) {
        const bId = String(bloc?.id ?? '');
        const bType = String(bloc?.type ?? '');
        const bLib = String(bloc?.libelle ?? '').trim();
        const reglages = bloc?.reglages && typeof bloc.reglages === 'object' ? bloc.reglages : {};

        if (bType === 'scan_unites') aUnScan = true;
        if (bType === 'resume') {
          aResume = true;
          if (!estDerniere) {
            ajouter('RESUME_POSITION', type, eId, bId, `${nomType} : le résumé doit rester dans la dernière étape.`, 'ouvrir_etape');
          }
        }

        if (BLOCS_UNIQUES.has(bType)) {
          const n = (compteurUniques.get(bType) ?? 0) + 1;
          compteurUniques.set(bType, n);
          if (n === 2) {
            ajouter('BLOC_EN_DOUBLE', type, eId, bId, `${nomType} : un seul bloc de ce type est autorisé par type de point.`, 'ouvrir_bloc');
          }
        }

        if (bType !== 'resume' && bType !== 'signature' && !bLib) {
          ajouter('LIBELLE_MANQUANT', type, eId, bId, `${nomType} · ${eNom || lettre} : renseignez la question ou le libellé du bloc.`, 'ouvrir_bloc');
        }
        if (bType === 'signature' && !String(reglages.libelle_nom ?? bLib).trim()) {
          ajouter('LIBELLE_MANQUANT', type, eId, bId, `${nomType} · ${eNom || lettre} : renseignez le libellé du nom pour la signature.`, 'ouvrir_bloc');
        }

        if (bType === 'choix') {
          const opts = Array.isArray(reglages.options) ? reglages.options : [];
          const vus = new Set();
          let okOpts = 0;
          let doublon = false;
          let videOpt = false;
          for (const o of opts) {
            const lbl = String(o?.label ?? '').trim();
            if (!lbl) {
              videOpt = true;
              continue;
            }
            const cle = lbl.toLocaleLowerCase('fr-FR');
            if (vus.has(cle)) doublon = true;
            vus.add(cle);
            okOpts++;
          }
          if (videOpt || okOpts < 2 || okOpts > 8 || doublon) {
            ajouter('CHOIX_OPTIONS', type, eId, bId, `${nomType} · « ${bLib || 'Choix'} » : saisissez 2 à 8 réponses non vides et distinctes.`, 'ouvrir_bloc');
          }
        }

        if (bType === 'compteur') {
          const lignes = Array.isArray(reglages.lignes) ? reglages.lignes : [];
          const cols = Array.isArray(reglages.colonnes) ? reglages.colonnes : [];
          const maxC = Number(reglages.max ?? 0);
          const vusL = new Set();
          let ligneInvalide = false;
          for (const l of lignes) {
            const lbl = String(l?.label ?? '').trim();
            const cle = lbl.toLocaleLowerCase('fr-FR');
            if (!lbl || lbl.length > 40 || vusL.has(cle)) ligneInvalide = true;
            vusL.add(cle);
          }
          const colInvalide = cols.some((col) => typeof col !== 'string' || !col.trim() || col.trim().length > 24);
          if (lignes.length < 1 || lignes.length > 12 || ligneInvalide || cols.length < 1 || cols.length > 2 || colInvalide || !Number.isFinite(maxC) || maxC < 1 || maxC > 999) {
            ajouter('COMPTEUR_LIGNES', type, eId, bId, `${nomType} · « ${bLib || 'Compteur'} » : 1 à 12 lignes non vides et distinctes, 1 ou 2 colonnes nommées.`, 'ouvrir_bloc');
          }
        }

        if (bType === 'reserves') {
          const typesRes = Array.isArray(reglages.types) ? reglages.types : [];
          const vusR = new Set();
          let resInvalide = false;
          for (const tRes of typesRes) {
            const lbl = String(tRes ?? '').trim();
            const cle = lbl.toLocaleLowerCase('fr-FR');
            if (!lbl || lbl.length > 40 || vusR.has(cle)) resInvalide = true;
            vusR.add(cle);
          }
          if (typesRes.length < 1 || typesRes.length > 12 || resInvalide) {
            ajouter('RESERVES_TYPES', type, eId, bId, `${nomType} · « ${bLib || 'Réserves'} » : indiquez 1 à 12 types de réserve non vides et distincts.`, 'ouvrir_bloc');
          }
        }

        const si = bloc?.si;
        if (si && typeof si === 'object') {
          const cibleId = String(si.bloc_id ?? '');
          const valeurs = Array.isArray(si.valeurs) ? [...new Set(si.valeurs.map(String))] : [];
          if (!cibleId || !tousBlocs.has(cibleId)) {
            ajouter('CONDITION_CIBLE', type, eId, bId, `${nomType} · « ${bLib || bType} » : la question de condition n’existe plus.`, 'ouvrir_bloc');
          } else if (!blocsPrecedents.has(cibleId)) {
            ajouter('CONDITION_ORDRE', type, eId, bId, `${nomType} · « ${bLib || bType} » dépend d’une question placée après lui.`, 'ouvrir_bloc');
          } else {
            const prec = blocsPrecedents.get(cibleId);
            if (prec.type !== 'choix') {
              ajouter('CONDITION_TYPE', type, eId, bId, `${nomType} · « ${bLib || bType} » : une condition ne peut porter que sur un choix.`, 'ouvrir_bloc');
            } else if (prec.aSi) {
              ajouter('CONDITION_CHAINE', type, eId, bId, `${nomType} · « ${bLib || bType} » dépend d’une question elle-même conditionnelle.`, 'ouvrir_bloc');
            } else {
              const valides = valeurs.filter((v) => prec.options.includes(v));
              if (!valides.length || valides.length >= prec.options.length) {
                ajouter('CONDITION_VALEURS', type, eId, bId, `${nomType} · « ${bLib || bType} » : choisissez au moins une réponse, mais pas toutes.`, 'ouvrir_bloc');
              }
            }
          }
        }

        const optIds = bType === 'choix' && Array.isArray(reglages.options)
          ? reglages.options.map((o) => String(o?.id ?? '')).filter(Boolean)
          : [];
        blocsPrecedents.set(bId, { type: bType, aSi: Boolean(bloc?.si), options: optIds });
      }

      if (estDerniere && !aResume) {
        ajouter('RESUME_MANQUANT', type, eId, null, `${nomType} : le bloc Résumé manque dans la dernière étape.`, 'ajouter_resume');
      }
    });
  }

  if (aUnScan) {
    const sing = String(mots.unite?.singulier ?? '').trim();
    const plur = String(mots.unite?.pluriel ?? '').trim();
    if (!sing || !plur) {
      ajouter('UNITE_NOM', null, null, null, 'Indiquez le nom au singulier et au pluriel de l’unité scannée.', 'ouvrir_types');
    }
  }

  return erreurs;
}

/**
 * Compile un contenu d'éditeur en définition de protocole côté navigateur,
 * pour l'aperçu en direct et l'essai chauffeur en mémoire (sans appel serveur).
 */
export function compilerPourApercu(contenu, type = 'magasin') {
  const t = type === 'boutique' ? 'boutique' : 'magasin';
  const etapesSrc = Array.isArray(contenu?.deroules?.[t]) ? contenu.deroules[t] : [];
  const mots = contenu?.mots ?? {};
  const indexBlocs = new Map();
  const utilises = new Set();

  const codeDepuisId = (blocId) => {
    let base = String(blocId || 'bloc').toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'bloc';
    base = base.slice(0, 34);
    let cand = base;
    let n = 2;
    while (utilises.has(cand)) {
      cand = `${base.slice(0, 30)}_${n++}`;
    }
    utilises.add(cand);
    return cand;
  };

  etapesSrc.forEach((etape, idx) => {
    const lettre = LETTRES[idx] ?? String.fromCharCode(65 + idx);
    for (const bloc of etape?.blocs || []) {
      const code = codeDepuisId(bloc.id);
      indexBlocs.set(bloc.id, { etape: lettre, code, type: bloc.type });
    }
  });

  const etapes = etapesSrc.map((etape, idx) => {
    const lettre = LETTRES[idx] ?? String.fromCharCode(65 + idx);
    const regle = idx === 0 ? 'ouverture' : (idx === etapesSrc.length - 1 ? 'cloture' : 'sequence');
    const actions = [];
    for (const bloc of etape?.blocs || []) {
      const info = indexBlocs.get(bloc.id);
      const baseCode = info?.code ?? codeDepuisId(bloc.id);
      const reg = bloc.reglages ?? {};
      let si = null;
      if (bloc.si?.bloc_id && indexBlocs.has(bloc.si.bloc_id) && Array.isArray(bloc.si.valeurs) && bloc.si.valeurs.length) {
        const c = indexBlocs.get(bloc.si.bloc_id);
        si = { etape: c.etape, action: c.code, valeurs: bloc.si.valeurs.map(String) };
      }
      const commun = { bloc_id: bloc.id, visible_fiche: bloc.visible_fiche !== false, ...(si ? { si } : {}) };
      if (bloc.type === 'photo') {
        const nb = Math.max(1, Math.min(4, Number(reg.nombre) || 1));
        for (let i = 1; i <= nb; i++) {
          actions.push({
            ...commun,
            code: i === 1 ? baseCode : `${baseCode.slice(0, 38)}_${i}`,
            bloc: 'photo',
            libelle: nb > 1 ? `${bloc.libelle} (${i}/${nb})` : bloc.libelle,
            libelle_court: bloc.libelle,
            libelle_fiche: bloc.libelle,
            obligatoire: Boolean(bloc.obligatoire),
            temperature: false,
            groupe_photo: baseCode,
            groupe_index: i,
            groupe_total: nb,
          });
        }
      } else if (bloc.type === 'case') {
        actions.push({ ...commun, code: baseCode, bloc: 'case', libelle: bloc.libelle, obligatoire: Boolean(bloc.obligatoire) });
      } else if (bloc.type === 'choix') {
        const options = (reg.options || []).map((o, i) => ({
          code: /^o[1-9]\d*$/.test(String(o?.id ?? '')) ? o.id : `o${i + 1}`,
          libelle: String(o?.label ?? '').trim(),
        })).filter((o) => o.libelle);
        actions.push({ ...commun, code: baseCode, bloc: 'choix', emplacement: 'question', libelle: bloc.libelle, obligatoire: Boolean(bloc.obligatoire), options });
      } else if (bloc.type === 'texte') {
        actions.push({ ...commun, code: baseCode, bloc: 'texte', libelle: bloc.libelle, exemple: String(reg.exemple ?? ''), obligatoire: Boolean(bloc.obligatoire) });
      } else if (bloc.type === 'mesure') {
        actions.push({
          ...commun,
          code: baseCode,
          bloc: 'mesure',
          libelle: bloc.libelle || 'Température',
          unite: '°C',
          seuil_max: Number.isFinite(Number(reg.seuil_max)) ? Number(reg.seuil_max) : 4,
          photo_obligatoire: Boolean(reg.photo_obligatoire),
          obligatoire: Boolean(bloc.obligatoire),
        });
      } else if (bloc.type === 'compteur') {
        const lignes = (reg.lignes || []).map((l, i) => ({ code: l.id || `l${i + 1}`, libelle: String(l.label ?? '').trim() })).filter((l) => l.libelle);
        const colonnes = Array.isArray(reg.colonnes) && reg.colonnes.length ? reg.colonnes.slice(0, 2) : ['Quantité'];
        actions.push({ ...commun, code: baseCode, bloc: 'compteur', libelle: bloc.libelle || 'Compteur', obligatoire: Boolean(bloc.obligatoire), lignes, colonnes, max: Number(reg.max) || 99 });
      } else if (bloc.type === 'liste_bl_modifiable') {
        actions.push({ ...commun, code: baseCode, bloc: 'liste_bl_modifiable', libelle: bloc.libelle || 'Bon de livraison', obligatoire: Boolean(bloc.obligatoire) });
      } else if (bloc.type === 'scan_unites') {
        actions.push({ ...commun, code: baseCode, bloc: 'scan_unites', mode: 'remise', libelle: bloc.libelle || 'Scan des unités', obligatoire: Boolean(bloc.obligatoire) });
      } else if (bloc.type === 'reserves') {
        const types = (reg.types || []).map((lbl, i) => ({ code: `r${i + 1}`, libelle: String(lbl ?? '').trim(), actif: true })).filter((x) => x.libelle);
        actions.push({
          ...commun,
          code: baseCode,
          bloc: 'reserves',
          mode: 'ensemble',
          libelle: bloc.libelle || 'Réserves',
          obligatoire: Boolean(bloc.obligatoire),
          types: types.length ? types : [{ code: 'autre', libelle: 'Autre', actif: true }],
          photo_obligatoire: Boolean(reg.photo_obligatoire),
          description_precise: Boolean(reg.description_precise),
        });
      } else if (bloc.type === 'resume') {
        actions.push({ code: baseCode, bloc: 'resume', bloc_id: bloc.id, tableaux: ['reponses'] });
      } else if (bloc.type === 'signature') {
        actions.push(
          { ...commun, code: `${baseCode.slice(0, 36)}_nom`, bloc: 'texte', role: 'nom', emplacement: 'resume', libelle: String(reg.libelle_nom || bloc.libelle || 'Nom du destinataire'), obligatoire: Boolean(bloc.obligatoire) },
          { ...commun, code: baseCode, bloc: 'signature', libelle: 'Signature', obligatoire: Boolean(bloc.obligatoire) },
        );
      }
    }
    return { id: etape.id, code: lettre, nom: etape.nom || `Étape ${lettre}`, regle, presentation: 'blocs', actions };
  });

  return {
    code: t === 'boutique' ? 'personnalise_boutique' : 'personnalise_magasin',
    nom: mots[t]?.nom || (t === 'boutique' ? 'Point secondaire' : 'Point principal'),
    presentation: 'cartes',
    fiche: 'etapes',
    resume_en_premier: true,
    mots,
    aide: null,
    aide_etapes: [],
    etapes,
  };
}

/**
 * Compare deux contenus par identifiants stables (jamais par lettres ni libellés).
 * Retourne la liste des changements : Ajouté, Retiré, Modifié, Déplacé.
 * @returns {Array<{genre: 'ajoute'|'retire'|'modifie'|'deplace', contexte: string, texte: string}>}
 */
export function comparerContenus(ancien, nouveau) {
  if (!ancien || !nouveau) return [];
  const changements = [];

  for (const t of ['magasin', 'boutique']) {
    const aM = ancien.mots?.[t] ?? {};
    const nM = nouveau.mots?.[t] ?? {};
    if (aM.nom !== nM.nom) {
      changements.push({ genre: 'modifie', contexte: 'Types de points', texte: `Nom « ${aM.nom || t} » → « ${nM.nom || t} »` });
    }
    if (Number(aM.duree) !== Number(nM.duree)) {
      changements.push({ genre: 'modifie', contexte: nM.nom || t, texte: `Durée ${aM.duree} min → ${nM.duree} min` });
    }
  }
  const aU = ancien.mots?.unite ?? {};
  const nU = nouveau.mots?.unite ?? {};
  if (aU.singulier !== nU.singulier || aU.pluriel !== nU.pluriel || aU.genre !== nU.genre) {
    changements.push({ genre: 'modifie', contexte: 'Unité scannée', texte: `${aU.singulier || 'colis'} → ${nU.singulier || 'colis'}` });
  }

  const aMot = new Map((ancien.motifs_echec || []).map((m) => [m.id, m.label]));
  const nMot = new Map((nouveau.motifs_echec || []).map((m) => [m.id, m.label]));
  for (const [id, lbl] of nMot) {
    if (!aMot.has(id)) changements.push({ genre: 'ajoute', contexte: 'Motifs d’échec', texte: lbl });
    else if (aMot.get(id) !== lbl) changements.push({ genre: 'modifie', contexte: 'Motifs d’échec', texte: `« ${aMot.get(id)} » → « ${lbl} »` });
  }
  for (const [id, lbl] of aMot) {
    if (!nMot.has(id)) changements.push({ genre: 'retire', contexte: 'Motifs d’échec', texte: lbl });
  }

  for (const t of ['magasin', 'boutique']) {
    const nomType = nouveau.mots?.[t]?.nom || (t === 'magasin' ? 'Point principal' : 'Point secondaire');
    const aEtapes = ancien.deroules?.[t] || [];
    const nEtapes = nouveau.deroules?.[t] || [];
    const aEtMap = new Map(aEtapes.map((e, i) => [e.id, { e, i }]));
    const nEtMap = new Map(nEtapes.map((e, i) => [e.id, { e, i }]));

    for (const [id, { e, i }] of nEtMap) {
      if (!aEtMap.has(id)) {
        changements.push({ genre: 'ajoute', contexte: nomType, texte: `Étape « ${e.nom} »` });
      } else {
        const prev = aEtMap.get(id);
        if (prev.e.nom !== e.nom) {
          changements.push({ genre: 'modifie', contexte: nomType, texte: `Étape « ${prev.e.nom} » renommée en « ${e.nom} »` });
        }
        if (prev.i !== i) {
          changements.push({ genre: 'deplace', contexte: nomType, texte: `Étape « ${e.nom} » (${LETTRES[prev.i] ?? prev.i + 1} → ${LETTRES[i] ?? i + 1})` });
        }
      }
    }
    for (const [id, { e }] of aEtMap) {
      if (!nEtMap.has(id)) {
        changements.push({ genre: 'retire', contexte: nomType, texte: `Étape « ${e.nom} »` });
      }
    }

    const indexBlocs = (etapes) => {
      const m = new Map();
      etapes.forEach((e, eIdx) => {
        (e.blocs || []).forEach((b, bIdx) => m.set(b.id, { b, etapeId: e.id, etapeNom: e.nom, eIdx, bIdx }));
      });
      return m;
    };
    const aBlocs = indexBlocs(aEtapes);
    const nBlocs = indexBlocs(nEtapes);

    for (const [id, nv] of nBlocs) {
      if (!aBlocs.has(id)) {
        changements.push({ genre: 'ajoute', contexte: `${nomType} · ${nv.etapeNom}`, texte: nv.b.libelle || nv.b.type });
        continue;
      }
      const av = aBlocs.get(id);
      if (av.etapeId !== nv.etapeId || av.bIdx !== nv.bIdx) {
        changements.push({ genre: 'deplace', contexte: `${nomType} · ${nv.etapeNom}`, texte: nv.b.libelle || nv.b.type });
      }
      const trier = (val) => {
        if (Array.isArray(val)) return val.map(trier);
        if (val && typeof val === 'object') {
          const out = {};
          for (const k of Object.keys(val).sort()) out[k] = trier(val[k]);
          return out;
        }
        return val;
      };
      const normReglages = (reg) => (reg && typeof reg === 'object' && !Array.isArray(reg) ? trier(reg) : {});
      const cleComparaison = (b) => JSON.stringify({
        type: b.type,
        libelle: String(b.libelle ?? ''),
        obligatoire: Boolean(b.obligatoire),
        visible_fiche: b.visible_fiche !== false,
        si: b.si?.bloc_id ? { bloc_id: String(b.si.bloc_id), valeurs: [...(b.si.valeurs || [])].map(String).sort() } : null,
        reglages: normReglages(b.reglages),
      });
      if (cleComparaison(av.b) !== cleComparaison(nv.b)) {
        changements.push({ genre: 'modifie', contexte: `${nomType} · ${nv.etapeNom}`, texte: nv.b.libelle || nv.b.type });
      }
    }
    for (const [id, av] of aBlocs) {
      if (!nBlocs.has(id)) {
        changements.push({ genre: 'retire', contexte: `${nomType} · ${av.etapeNom}`, texte: av.b.libelle || av.b.type });
      }
    }
  }

  return changements;
}
