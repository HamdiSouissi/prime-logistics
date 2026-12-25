// V1.7.0.6 — Éditeur de déroulé « Personnalisé » (S2 bureau, S9 téléphone du bureau)
// et aperçu / essai chauffeur en mémoire avec les mêmes blocs que le terrain.
import { clear, el } from '../ui/dom.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { chargerConfigLivraison, setConfigLivraison } from '../auth.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { barreEtapes, enteteColis, enteteFeuille, fermerFeuille, fermerToutesFeuilles, iconeLv, ouvrirFeuille } from '../livraison/ui.js';
import { bloc, rendreEtape } from '../livraison/blocs/index.js';
import { rendreCommentaire } from '../livraison/blocs/resume.js';
import { actionApplicable } from '../livraison/regles.js';
import {
  BLOCS_MAX_PAR_ETAPE,
  ETAPES_MAX,
  LETTRES,
  comparerContenus,
  compilerPourApercu,
  verifierDeroule,
} from '../livraison/deroule-verifier.js';
import {
  META_BLOC,
  libellesCondition,
  ouvrirBibliotheque,
  ouvrirChoixModele,
  ouvrirMotifsEchec,
  ouvrirPublication,
  ouvrirReglageBloc,
  ouvrirTypesPoints,
  ouvrirVerification,
  ouvrirVersions,
  resumeBloc,
} from './deroule-blocs.js';
import { SCREENS, setState } from '../state.js';

const PHOTO_EXEMPLE_URL = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">'
  + '<rect width="320" height="180" fill="#D8D8DC"/>'
  + '<text x="160" y="96" text-anchor="middle" font-family="-apple-system,sans-serif" font-size="18" font-weight="600" fill="#545458">Exemple</text>'
  + '</svg>',
);

const etat = {
  charge: false,
  ecranActif: false,
  ecouteurReseau: false,
  chargementEnCours: false,
  brouillon: null,
  revision: null,
  baseVersion: null,
  majLe: null,
  majParNom: null,
  versions: [],
  versionUtilisee: null,
  contenuPublie: null,
  activiteCourante: null,
  typeCourant: 'magasin',
  etapeIndex: 0,
  blocSelectionneId: null,
  statutSave: 'ok', // 'ok' | 'encours' | 'erreur'
  minuterieSave: 0,
  enEnvoi: false,
  replanifierEnvoi: false,
  promesseEnvoi: null,
  livEssai: null,
  menuOuvert: null,
};

let racine = null;

function estMobile() {
  return window.innerWidth < 900;
}

function fermerMenu() {
  if (etat.menuOuvert) {
    etat.menuOuvert.remove();
    etat.menuOuvert = null;
  }
}

function ouvrirMenu(ancre, items) {
  fermerMenu();
  const rect = ancre.getBoundingClientRect();
  const pop = el('div', { className: 'pe-menu-pop', attrs: { role: 'menu' } }, items.map((it) => {
    const b = el('button', {
      type: 'button',
      className: `pe-menu-item${it.danger ? ' pe-menu-item--danger' : ''}`,
      text: it.label,
      attrs: { role: 'menuitem' },
      on: {
        click: () => {
          fermerMenu();
          it.action();
        },
      },
    });
    b.disabled = Boolean(it.disabled);
    return b;
  }));
  document.body.append(pop);
  const top = Math.min(window.innerHeight - pop.offsetHeight - 12, rect.bottom + 4);
  const left = Math.min(window.innerWidth - pop.offsetWidth - 12, Math.max(12, rect.right - pop.offsetWidth));
  pop.style.top = `${top}px`;
  pop.style.left = `${left}px`;
  etat.menuOuvert = pop;
  const onDoc = (ev) => {
    if (!pop.contains(ev.target) && ev.target !== ancre) {
      fermerMenu();
      document.removeEventListener('pointerdown', onDoc);
    }
  };
  window.setTimeout(() => document.addEventListener('pointerdown', onDoc), 0);
}

function nouvelId(prefixe) {
  return `${prefixe}_${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`;
}

function majBadgeStatut() {
  const badge = racine?.querySelector('[data-pe-statut]');
  if (!badge) return;
  if (etat.statutSave === 'encours') {
    badge.className = 'lv-tag t-n pe-statut';
    badge.textContent = 'Enregistrement…';
  } else if (etat.statutSave === 'erreur') {
    badge.className = 'lv-tag pe-statut pe-statut--err';
    badge.textContent = 'Non enregistré · Réessayer';
  } else {
    badge.className = 'lv-tag t-n pe-statut';
    badge.textContent = 'Brouillon enregistré';
  }
}

function planifierSauvegarde() {
  if (!etat.brouillon || !etat.revision) return;
  window.clearTimeout(etat.minuterieSave);
  etat.statutSave = 'encours';
  majBadgeStatut();
  etat.minuterieSave = window.setTimeout(() => {
    etat.minuterieSave = 0;
    void envoyerSauvegarde();
  }, 800);
}

async function envoyerSauvegarde() {
  if (!etat.brouillon || !etat.revision) return;
  if (etat.enEnvoi) {
    etat.replanifierEnvoi = true;
    return etat.promesseEnvoi;
  }
  etat.enEnvoi = true;
  etat.statutSave = 'encours';
  majBadgeStatut();

  const exec = (async () => {
    try {
      const res = await apiRequest('deroule.enregistrer', {
        contenu: etat.brouillon,
        revision: etat.revision,
      });
      etat.revision = res.revision;
      etat.majLe = res.maj_le;
      etat.majParNom = res.maj_par_nom;
      etat.statutSave = 'ok';
      majBadgeStatut();
    } catch (err) {
      if (err?.code === 'BROUILLON_MODIFIE' && err?.details) {
        etat.statutSave = 'erreur';
        majBadgeStatut();
        gererConflit(err.details);
        return;
      }
      etat.statutSave = 'erreur';
      majBadgeStatut();
    } finally {
      etat.enEnvoi = false;
      if (etat.replanifierEnvoi) {
        etat.replanifierEnvoi = false;
        void envoyerSauvegarde();
      }
    }
  })();

  etat.promesseEnvoi = exec;
  return exec;
}

function gererConflit(details) {
  const heure = details.maj_le
    ? new Date(String(details.maj_le).replace(' ', 'T')).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : '';
  const qui = details.maj_par_nom || 'un autre administrateur';
  ouvrirAlerte({
    icone: 'aucune',
    titre: `Modifié par ${qui}${heure ? ` à ${heure}` : ''}`,
    message: 'Un autre administrateur a modifié ce brouillon en même temps que vous. Choisissez la version à conserver.',
    corps: [],
    largeur: 440,
    boutons: [
      {
        libelle: 'Reprendre sa version',
        role: 'cancel',
        onClick: () => {
          fermerToutesFeuilles();
          etat.brouillon = details.brouillon;
          etat.revision = details.revision;
          etat.baseVersion = details.base_version;
          etat.majLe = details.maj_le;
          etat.majParNom = details.maj_par_nom;
          etat.blocSelectionneId = null;
          etat.statutSave = 'ok';
          dessiner();
        },
      },
      {
        libelle: 'Garder la mienne',
        role: 'default',
        onClick: () => {
          etat.revision = details.revision;
          void envoyerSauvegarde();
        },
      },
    ],
  });
}

/** Contexte d'essai chauffeur 100 % en mémoire (aucun IndexedDB, aucun appel serveur, aucune caméra). */
function creerLivEssai(def, etapeCode) {
  return {
    id: 'apercu_memoire',
    protocole_id: 'apercu',
    statut: 'en_cours',
    etape_courante: etapeCode,
    etapes_validees: [],
    reponses: {},
    lignes: [
      { id: 'bl1', type: 'bl', libelle: 'Article exemple 1', qte_initiale: 2, qte_finale: 2, motif: null },
    ],
    medias: [],
    responsable_nom: '',
    definition: def,
  };
}

function construireApercuTelephone(contenu, type, etapeIndex, {
  interactif = true,
  blocFocusId = null,
  livExterne = null,
  sousVue = 'resume',
  surChangerEtape = null,
  surChangerSousVue = null,
  surTerminer = null,
  exigerObligations = false,
} = {}) {
  const def = compilerPourApercu(contenu, type);
  const etapes = def.etapes || [];
  const idx = Math.max(0, Math.min(etapes.length - 1, etapeIndex));
  const etapeDef = etapes[idx];
  if (!etapeDef) {
    return el('div', { className: 'lv-sub', text: 'Ajoutez une étape pour voir l’aperçu.' });
  }

  let liv = livExterne;
  if (!liv) {
    if (!etat.livEssai || etat.livEssai.definition?.code !== def.code) {
      etat.livEssai = creerLivEssai(def, etapeDef.code);
    }
    liv = etat.livEssai;
  }
  liv.definition = def;
  liv.etape_courante = etapeDef.code;

  const unitesTest = liv._unitesEssai ?? (liv._unitesEssai = [
    { id: 'u1', code: 'EX-0001', libelle: 'Unité exemple 1', statut: 'attendu', poids_g: 1500 },
    { id: 'u2', code: 'EX-0002', libelle: 'Unité exemple 2', statut: 'attendu', poids_g: 2200 },
  ]);

  const corps = el('div', { className: 'pe-tel-corps' });
  const etatVue = {};
  let btnPied = null;
  let btnPiedSec = null;

  const reponseEtape = (code) => {
    if (!liv.reponses[code]) liv.reponses[code] = {};
    return liv.reponses[code];
  };

  const etapeEstSatisfaite = (eDef) => {
    const repE = liv.reponses?.[eDef.code] ?? {};
    return (eDef.actions || []).every((a) => {
      if (!a.obligatoire || !actionApplicable(a, liv.reponses)) return true;
      if (eDef.regle === 'cloture' && (a.bloc === 'signature' || a.bloc === 'resume')) return true;
      return bloc(a.bloc).satisfait(a, repE[a.code] ?? {}, { lignes: liv.lignes, reponses: liv.reponses, unites: unitesTest });
    });
  };

  const majPied = () => {
    if (!btnPied || !exigerObligations) return;
    if (etapeDef.regle === 'cloture' && sousVue === 'signature') {
      const pret = Boolean(etatVue.vueSignature?.obtenirNom()) && Boolean(etatVue.vueSignature?.aSignature());
      btnPied.disabled = !pret;
      btnPied.className = `lv-pill ${pret ? 'k' : 'off'}`;
      return;
    }
    const ok = etapeEstSatisfaite(etapeDef);
    btnPied.disabled = !ok;
    btnPied.className = `lv-pill ${ok ? 'k' : 'off'}`;
    if (btnPiedSec) btnPiedSec.disabled = !ok;
    if (etapeDef.regle !== 'cloture') {
      const restant = !ok && (etapeDef.actions || []).map((a) => bloc(a.bloc).libelleRestant?.(a, ctx)).find(Boolean);
      btnPied.textContent = restant || 'Valider l’étape';
    }
  };

  const redessinerApercu = () => {
    remplirCorps();
    majPied();
  };

  const changerVers = (nouvelIdx) => {
    if (surChangerEtape) surChangerEtape(nouvelIdx);
    else {
      etat.etapeIndex = nouvelIdx;
      dessiner();
    }
  };

  const ctx = {
    def,
    etape: etapeDef,
    liv,
    tour: { id: 'apercu', unites: unitesTest },
    arret: { id: 'arret_apercu', placeName: 'Camille Roche', address: '18 rue des Tilleuls', type },
    nomDuPoint: 'Camille Roche',
    cartes: true,
    presentation: 'blocs',
    etat: etatVue,
    reponseEtape,
    trouverMedia: (id) => (liv.medias || []).find((m) => m.id === id) ?? null,
    mediaEnAttente: () => false,
    invaliderSiModifiee: () => {},
    sauverLivraisonLocale: async () => {},
    redessiner: redessinerApercu,
    majBoutonsPied: majPied,
    aller: (code) => {
      const i = etapes.findIndex((e) => e.code === code);
      if (i >= 0) changerVers(i);
    },
    colisDuPoint: () => unitesTest,
    colisAutreCamion: () => [],
    unitesDuPoint: () => unitesTest,
    cfg: { activite_def: { unite: contenu.mots?.unite ?? { singulier: 'colis', pluriel: 'colis', genre: 'm' } } },
    motifsEntreprise: ['Produit manquant', 'Refusé', 'Autre'],
    sauverColis: async () => {},
    photoDeLigne: () => null,
    retirerPhoto: async () => {},
    modeEssai: true,
    sectionPhotosLibres: () => document.createDocumentFragment(),
    resumerBloc: () => null,
    lignesResume: () => [],
    capturerEtAssocierPhoto: async (codeEtape, action) => {
      const id = nouvelId('ph');
      const media = { id, etape: codeEtape, action: action.code, type: 'photo', pris_le: new Date().toISOString(), blobUrl: PHOTO_EXEMPLE_URL };
      liv.medias.push(media);
      reponseEtape(codeEtape)[action.code] = { ...(reponseEtape(codeEtape)[action.code] ?? {}), media_id: id };
      redessinerApercu();
    },
    capturerPhotoLibreTest: async (codeEtape, actionCode) => {
      const id = nouvelId('ph');
      const media = { id, etape: codeEtape, action: actionCode, type: 'photo', pris_le: new Date().toISOString(), blobUrl: PHOTO_EXEMPLE_URL };
      liv.medias.push(media);
      return media;
    },
    supprimerPhotoEtape: async (codeEtape, action) => {
      const rep = reponseEtape(codeEtape)[action.code];
      if (rep?.media_id) {
        liv.medias = liv.medias.filter((m) => m.id !== rep.media_id);
        delete rep.media_id;
      }
      redessinerApercu();
    },
    ouvrirVisionneuseOuCapture: (codeEtape, action) => ctx.capturerEtAssocierPhoto(codeEtape, action),
  };

  const remplirCorps = () => {
    corps.replaceChildren();
    const aScan = etapes.some((e) => (e.actions || []).some((a) => a.bloc === 'scan_unites'));
    const aBl = etapes.some((e) => (e.actions || []).some((a) => a.bloc === 'liste_bl_modifiable'));
    const pastille = aScan
      ? `2 ${contenu.mots?.unite?.pluriel || 'colis'}`
      : (aBl ? '1 produit' : false);

    // C4 : vrais composants chauffeur enteteColis, barreEtapes et rendreEtape.
    corps.append(enteteColis({
      numero: 3,
      nom: 'Camille Roche',
      sous: '18 rue des Tilleuls',
      pastille,
    }));

    const etatsBarre = Object.fromEntries(etapes.map((e, i) => [
      e.code,
      i < idx ? 'validee' : (i === idx ? 'ouverte' : (interactif && !exigerObligations ? 'ouverte' : 'verrouillee')),
    ]));
    const barre = barreEtapes(def, etatsBarre, etapeDef.code, (code) => {
      if (!interactif) return;
      const i = etapes.findIndex((e) => e.code === code);
      if (i >= 0 && (!exigerObligations || i <= idx || liv.etapes_validees.includes(code))) {
        surChangerSousVue?.('resume');
        changerVers(i);
      }
    });
    barre.classList.add('co-steps');
    corps.append(barre);

    if (etapeDef.regle === 'cloture') {
      if (sousVue === 'signature') {
        const actSig = (etapeDef.actions || []).find((a) => a.bloc === 'signature');
        corps.append(bloc('signature').rendre(actSig, ctx));
      } else {
        const actRes = (etapeDef.actions || []).find((a) => a.bloc === 'resume');
        if (actRes) corps.append(bloc('resume').rendre(actRes, { ...ctx, commentaireApresCloture: true }));
        const autres = (etapeDef.actions || []).filter((a) => !['resume', 'signature'].includes(a.bloc) && actionApplicable(a, liv.reponses));
        corps.append(rendreEtape({ ...ctx, etape: { ...etapeDef, actions: autres } }));
        corps.append(rendreCommentaire(ctx));
      }
    } else {
      corps.append(rendreEtape(ctx));
    }

    if (blocFocusId) {
      window.requestAnimationFrame(() => {
        const cible = corps.querySelector(`[data-pe-bloc="${CSS.escape(blocFocusId)}"]`);
        cible?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
  };
  remplirCorps();

  const actSig = (etapeDef.actions || []).find((a) => a.bloc === 'signature');
  const avecSignature = Boolean(actSig) && actionApplicable(actSig, liv.reponses);
  const piedBoutons = [];
  const sigFacultativePied = etapeDef.regle === 'cloture' && sousVue !== 'signature' && avecSignature && !actSig.obligatoire;
  if (etapeDef.regle === 'cloture' && sousVue === 'signature') {
    btnPied = el('button', {
      type: 'button',
      className: 'lv-pill off',
      text: 'Valider et terminer la livraison',
      on: { click: () => { if (!btnPied.disabled) surTerminer?.(); } },
    });
    btnPied.disabled = exigerObligations;
    piedBoutons.push(btnPied);
  } else {
    if (etapeDef.regle !== 'cloture') {
      piedBoutons.push(el('button', { type: 'button', className: 'lv-pill w', style: { flex: 'none', padding: '0 18px', color: '#A4262C' }, text: 'Échec' }));
    }
    const txtPied = etapeDef.regle === 'cloture'
      ? (avecSignature ? 'Passer à la signature' : 'Terminer la livraison')
      : 'Valider l’étape';
    btnPied = el('button', {
      type: 'button',
      className: 'lv-pill k',
      text: txtPied,
      on: {
        click: () => {
          if (!interactif || btnPied.disabled) return;
          if (idx < etapes.length - 1) {
            if (!liv.etapes_validees.includes(etapeDef.code)) liv.etapes_validees.push(etapeDef.code);
            changerVers(idx + 1);
          } else if (avecSignature && surChangerSousVue) {
            surChangerSousVue('signature');
          } else {
            surTerminer?.();
          }
        },
      },
    });
    piedBoutons.push(btnPied);
    if (sigFacultativePied) {
      btnPiedSec = el('button', {
        type: 'button',
        className: 'lv-pill w',
        text: 'Terminer sans signature',
        on: { click: () => { if (!btnPiedSec.disabled) surTerminer?.(); } },
      });
      piedBoutons.push(btnPiedSec);
    }
  }
  majPied();

  return el('section', { className: 'pe-tel-feuille', attrs: { 'aria-label': 'Aperçu chauffeur' } }, [
    el('div', { className: 'lv-tb' }, [
      el('strong', { className: 'lv-grow', text: 'Livraison · arrêt 3 sur 6' }),
      el('span', { className: 'lv-tag t-n', text: exigerObligations ? 'Essai' : 'Aperçu' }),
    ]),
    corps,
    el('div', { className: sigFacultativePied ? 'lv-foot lv-foot--pile' : 'lv-foot' }, piedBoutons),
  ]);
}

function ouvrirEssaiModale(contenu, type) {
  let etapeIdx = 0;
  let sousVue = 'resume';
  const defInit = compilerPourApercu(contenu, type);
  const livEssaiIndep = creerLivEssai(defInit, defInit.etapes?.[0]?.code ?? 'A');
  let modale = null;
  const conteneur = el('div', { style: { height: '620px', display: 'flex', 'flex-direction': 'column' } });
  const maj = () => {
    const feuille = construireApercuTelephone(contenu, type, etapeIdx, {
      interactif: true,
      livExterne: livEssaiIndep,
      sousVue,
      exigerObligations: true,
      surChangerEtape: (nv) => { etapeIdx = nv; sousVue = 'resume'; maj(); },
      surChangerSousVue: (sv) => { sousVue = sv; maj(); },
      surTerminer: () => {
        fermerFeuille(modale);
        notifierBureau('Fin de l’essai : aucune donnée enregistrée.');
      },
    });
    conteneur.replaceChildren(feuille);
  };
  maj();
  modale = ouvrirFeuille([
    enteteFeuille('Essai comme un chauffeur', { fermer: () => fermerFeuille(modale) }),
    el('div', { className: 'lv-body', style: { padding: '10px' } }, [conteneur]),
  ], { label: 'Essai comme un chauffeur', fermable: true });
  modale.sheet.classList.add('pe-dialog');
  modale.sheet.style.maxWidth = '420px';
  modale.sheet.style.width = 'min(420px, calc(100vw - 24px))';
}

function supprimerBlocAvecVerification(etapes, etape, bIdx) {
  const b = etape.blocs[bIdx];
  if (!b || b.type === 'resume') return;
  const dependants = [];
  if (b.type === 'choix') {
    for (const e of etapes) {
      for (const autre of e.blocs || []) {
        if (autre.si?.bloc_id === b.id) dependants.push(autre);
      }
    }
  }
  const executer = () => {
    etape.blocs.splice(bIdx, 1);
    for (const dep of dependants) dep.si = null;
    if (etat.blocSelectionneId === b.id) etat.blocSelectionneId = null;
    planifierSauvegarde();
    dessiner();
  };
  if (dependants.length) {
    const noms = dependants.map((d) => `« ${d.libelle || d.type} »`).join(', ');
    ouvrirAlerte({
      icone: 'aucune',
      titre: `Supprimer « ${b.libelle || 'Choix'} » ?`,
      message: `${dependants.length > 1 ? 'Ces blocs dépendent' : 'Ce bloc dépend'} de cette question : ${noms}. ${dependants.length > 1 ? 'Ils passeront' : 'Il passera'} à « Toujours affiché ».`,
      corps: [],
      largeur: 420,
      boutons: [
        { libelle: 'Annuler', role: 'cancel' },
        { libelle: 'Supprimer', role: 'destructive', onClick: executer },
      ],
    });
  } else {
    executer();
  }
}

function supprimerEtapeAvecVerification(etapes, idx) {
  const etape = etapes[idx];
  if (!etape || etapes.length <= 2 || idx === etapes.length - 1) return;
  const choixIds = new Set((etape.blocs || []).filter((b) => b.type === 'choix').map((b) => b.id));
  const dependants = [];
  if (choixIds.size) {
    for (let i = 0; i < etapes.length; i++) {
      if (i === idx) continue;
      for (const autre of etapes[i].blocs || []) {
        if (autre.si?.bloc_id && choixIds.has(autre.si.bloc_id)) dependants.push(autre);
      }
    }
  }
  const executer = () => {
    etapes.splice(idx, 1);
    for (const dep of dependants) dep.si = null;
    etat.etapeIndex = Math.max(0, Math.min(etat.etapeIndex, etapes.length - 1));
    etat.blocSelectionneId = null;
    planifierSauvegarde();
    dessiner();
  };
  if (dependants.length) {
    const noms = dependants.map((d) => `« ${d.libelle || d.type} »`).join(', ');
    ouvrirAlerte({
      icone: 'aucune',
      titre: `Supprimer l’étape « ${etape.nom || LETTRES[idx]} » ?`,
      message: `${dependants.length > 1 ? 'Ces blocs dépendent' : 'Ce bloc dépend'} d’une question de cette étape : ${noms}. ${dependants.length > 1 ? 'Ils passeront' : 'Il passera'} à « Toujours affiché ».`,
      corps: [],
      largeur: 420,
      boutons: [
        { libelle: 'Annuler', role: 'cancel' },
        { libelle: 'Supprimer', role: 'destructive', onClick: executer },
      ],
    });
  } else {
    executer();
  }
}

async function lancerPublication(note) {
  // B2 : tant que tout n'est pas enregistré (y compris un envoi replanifié), rien n'est publié.
  let tentatives = 0;
  while (etat.minuterieSave || etat.enEnvoi || etat.replanifierEnvoi || etat.statutSave !== 'ok') {
    if (etat.minuterieSave) {
      window.clearTimeout(etat.minuterieSave);
      etat.minuterieSave = 0;
      await envoyerSauvegarde();
    } else if (etat.enEnvoi && etat.promesseEnvoi) {
      await etat.promesseEnvoi;
    } else if (etat.statutSave !== 'ok') {
      if (tentatives >= 1) {
        notifierBureau('Enregistrez d’abord vos modifications avant de publier.', { ton: 'danger' });
        return false;
      }
      tentatives++;
      await envoyerSauvegarde();
    }
    if (etat.statutSave === 'erreur' && !etat.enEnvoi && !etat.replanifierEnvoi) {
      notifierBureau('Enregistrez d’abord vos modifications avant de publier.', { ton: 'danger' });
      return false;
    }
  }

  try {
    const res = await apiRequest('deroule.publier', {
      revision: etat.revision,
      note,
    });
    etat.revision = res.revision;
    etat.baseVersion = res.base_version;
    etat.versions = res.versions || [];
    etat.contenuPublie = res.contenu_publie;
    if (!etat.replanifierEnvoi && !etat.minuterieSave && res.contenu_publie) {
      fermerToutesFeuilles();
      etat.brouillon = structuredClone(res.contenu_publie);
      etat.blocSelectionneId = null;
    }
    etat.versionUtilisee = etat.versions.find((v) => v.numero === res.numero) ?? { numero: res.numero };
    etat.activiteCourante = res.activite_courante;
    await chargerConfigLivraison().catch(() => {});
    notifierBureau(`Version ${res.numero} publiée.`);
    dessiner();

    if (!res.deja_active) {
      ouvrirAlerte({
        icone: 'aucune',
        titre: `Version ${res.numero} publiée`,
        message: 'Votre déroulé est prêt, mais votre entreprise utilise encore une autre activité. Voulez-vous utiliser ce déroulé maintenant ?',
        corps: [],
        largeur: 430,
        boutons: [
          { libelle: 'Plus tard', role: 'cancel' },
          {
            libelle: 'Utiliser ce déroulé',
            role: 'default',
            onClick: async () => {
              try {
                const maj = await apiRequest('activite.choisir', { activite: 'personnalise' });
                setConfigLivraison(maj);
                etat.activiteCourante = 'personnalise';
                notifierBureau('Activité « Personnalisé » activée.');
              } catch (err) {
                notifierBureau(formaterErreurApi(err, 'Impossible d’activer ce déroulé.'), { ton: 'danger' });
              }
            },
          },
        ],
      });
    }
    return true;
  } catch (err) {
    if (err?.code === 'DEROULE_INVALIDE' && Array.isArray(err?.details?.erreurs)) {
      ouvrirVerification({
        contenu: etat.brouillon,
        erreurs: err.details.erreurs,
        surAction: naviguerVersErreur,
        surPublier: () => {},
      });
      return false;
    }
    if (err?.code === 'BROUILLON_MODIFIE' && err?.details) {
      gererConflit(err.details);
      return false;
    }
    notifierBureau(formaterErreurApi(err, 'Publication impossible.'), { ton: 'danger' });
    return false;
  }
}

function naviguerVersErreur(err) {
  if (err.action === 'ouvrir_types') {
    ouvrirTypesPoints({
      contenu: etat.brouillon,
      surEnregistrer: (mots) => { etat.brouillon.mots = mots; planifierSauvegarde(); dessiner(); },
    });
    return;
  }
  if (err.action === 'ouvrir_motifs') {
    ouvrirMotifsEchec({
      motifs: etat.brouillon.motifs_echec,
      surEnregistrer: (motifs) => { etat.brouillon.motifs_echec = motifs; planifierSauvegarde(); dessiner(); },
    });
    return;
  }
  if (err.type === 'magasin' || err.type === 'boutique') {
    etat.typeCourant = err.type;
  }
  const etapes = etat.brouillon.deroules[etat.typeCourant] || [];
  if (err.action === 'ajouter_etape' && etapes.length < ETAPES_MAX) {
    const pos = Math.max(0, etapes.length - 1);
    etapes.splice(pos, 0, { id: nouvelId('e'), nom: 'Nouvelle étape', blocs: [] });
    etat.etapeIndex = pos;
    planifierSauvegarde();
    dessiner();
    return;
  }
  if (err.etape_id) {
    const idx = etapes.findIndex((e) => e.id === err.etape_id);
    if (idx >= 0) etat.etapeIndex = idx;
  }
  const etape = etapes[etat.etapeIndex];
  if (err.action === 'ajouter_resume' && etape) {
    etape.blocs.unshift({ id: nouvelId('b'), type: 'resume', libelle: 'Résumé', obligatoire: false, visible_fiche: true, si: null, reglages: {} });
    planifierSauvegarde();
    dessiner();
    return;
  }
  if (err.action === 'ajouter_bloc' && etape) {
    dessiner();
    ouvrirAjoutBloc(etapes, etape);
    return;
  }
  if (err.bloc_id && etape) {
    const b = (etape.blocs || []).find((x) => x.id === err.bloc_id);
    if (b) {
      etat.blocSelectionneId = b.id;
      dessiner();
      ouvrirEditionBloc(etapes, etape, b);
      return;
    }
  }
  dessiner();
}

function ouvrirAjoutBloc(etapes, etape) {
  const estDerniere = etapes[etapes.length - 1]?.id === etape.id;
  const typesExistants = new Set(etapes.flatMap((e) => (e.blocs || []).map((b) => b.type)));
  ouvrirBibliotheque({
    etapeNom: etape.nom,
    estDerniere,
    typesExistants,
    surChoisir: (type) => {
      const meta = META_BLOC.get(type);
      const def = meta?.defaut?.() ?? { libelle: type, obligatoire: false, reglages: {} };
      const nouveau = {
        id: nouvelId('b'),
        type,
        libelle: def.libelle,
        obligatoire: def.obligatoire,
        visible_fiche: true,
        si: null,
        reglages: def.reglages,
      };
      etape.blocs.push(nouveau);
      etat.blocSelectionneId = nouveau.id;
      planifierSauvegarde();
      dessiner();
      if (type !== 'resume') {
        ouvrirEditionBloc(etapes, etape, nouveau);
      }
    },
  });
}

function ouvrirEditionBloc(etapes, etape, blocObj) {
  if (blocObj.type === 'resume') return;
  ouvrirReglageBloc({
    bloc: blocObj,
    etapes,
    mots: etat.brouillon.mots,
    surValider: (modifie, motsUnite) => {
      const idx = etape.blocs.findIndex((x) => x.id === blocObj.id);
      if (idx >= 0) etape.blocs[idx] = modifie;
      if (motsUnite) etat.brouillon.mots.unite = motsUnite;
      planifierSauvegarde();
      dessiner();
    },
  });
}

/** S9 : Téléphone du bureau (lecture seule + Essayer comme un chauffeur). */
function dessinerMobile(root) {
  clear(root);
  const v = etat.versionUtilisee;
  const tb = barreTitre({ titre: 'Mon déroulé' });
  if (v) {
    tb.querySelector('.tb-title')?.append(el('span', { className: 'lv-tag t-g', style: { 'margin-left': '8px' }, text: `Version ${v.numero}` }));
  }

  const corps = el('div', { className: 'pe-s9-corps' });
  if (!etat.contenuPublie) {
    corps.append(
      el('div', { className: 'lv-card pe-s9-info' }, [
        iconeLv('alerte', { taille: 22 }),
        el('div', { className: 'lv-grow' }, [
          el('b', { text: 'Aucun déroulé publié' }),
          el('div', { className: 'lv-sub', text: 'Créez et publiez votre déroulé depuis un ordinateur. Il apparaîtra ici dès sa publication.' }),
        ]),
      ]),
    );
    root.append(tb, corps);
    return;
  }

  const c = etat.contenuPublie;
  corps.append(
    el('div', { className: 'lv-card pe-s9-info' }, [
      iconeLv('oeil', { taille: 22 }),
      el('div', { className: 'lv-grow' }, [
        el('b', { text: 'Modification sur ordinateur' }),
        el('div', { className: 'lv-sub', text: 'Ici, vous consultez et vous essayez.' }),
      ]),
    ]),
    el('div', { className: 'pe-seg' }, ['magasin', 'boutique'].map((t) => el('button', {
      type: 'button',
      className: 'pe-seg__btn',
      text: c.mots?.[t]?.nom || t,
      attrs: { 'aria-pressed': String(etat.typeCourant === t) },
      on: { click: () => { etat.typeCourant = t; dessiner(); } },
    }))),
  );

  const etapes = c.deroules?.[etat.typeCourant] || [];
  etapes.forEach((etape, idx) => {
    const lettre = LETTRES[idx] ?? String(idx + 1);
    corps.append(el('div', { className: 'lv-cap' }, [el('span', { text: `${lettre} · ${(etape.nom || '').toLocaleUpperCase('fr-FR')}` })]));
    corps.append(el('div', { className: 'lv-card' }, (etape.blocs || []).map((b) => {
      const meta = META_BLOC.get(b.type) ?? { icone: 'liste', nom: b.type };
      return el('div', { className: 'lv-row' }, [
        el('span', { className: 'pe-bloc-ico' }, [iconeLv(meta.icone, { taille: 17, couleur: '#fff' })]),
        el('span', { className: 'lv-grow' }, [
          el('b', { text: b.libelle || meta.nom }),
          el('div', { className: 'lv-sub', text: b.obligatoire ? 'Obligatoire' : 'Facultatif' }),
        ]),
      ]);
    })));
  });

  corps.append(el('button', {
    type: 'button',
    className: 'lv-pill w lv-pill--bloc',
    on: { click: () => ouvrirEssaiModale(c, etat.typeCourant) },
  }, [iconeLv('oeil', { taille: 18 }), document.createTextNode('Essayer comme un chauffeur')]));

  root.append(tb, corps);
}

/** S2 : Éditeur du déroulé (bureau >= 900px). */
function dessinerBureau(root) {
  clear(root);
  const c = etat.brouillon;
  const tb = barreTitre({ titre: 'Mon déroulé' });
  const statutBtn = el('button', {
    type: 'button',
    className: 'lv-tag t-n pe-statut',
    style: { 'margin-left': '8px' },
    attrs: { 'data-pe-statut': '1' },
    text: 'Brouillon enregistré',
    on: { click: () => { if (etat.statutSave === 'erreur') void envoyerSauvegarde(); } },
  });

  const btnApercuMob = el('button', {
    type: 'button',
    className: 'pe-btn-barre pe-btn-barre--sec pe-btn-apercu-mobile',
    text: 'Aperçu',
    on: { click: () => ouvrirEssaiModale(c, etat.typeCourant) },
  });
  const btnVerifier = el('button', {
    type: 'button',
    className: 'pe-btn-barre pe-btn-barre--sec',
    text: 'Vérifier',
    on: {
      click: () => {
        const erreurs = verifierDeroule(c);
        ouvrirVerification({
          contenu: c,
          erreurs,
          surAction: naviguerVersErreur,
          surPublier: () => ouvrirPublication({
            contenu: c,
            contenuPublie: etat.contenuPublie,
            versionCourante: etat.versionUtilisee,
            surPublier: lancerPublication,
          }),
        });
      },
    },
  });
  const btnPublier = el('button', {
    type: 'button',
    className: 'pe-btn-barre pe-btn-barre--pri',
    text: 'Publier',
    on: {
      click: () => {
        const erreurs = verifierDeroule(c);
        if (erreurs.length) {
          ouvrirVerification({
            contenu: c,
            erreurs,
            surAction: naviguerVersErreur,
            surPublier: () => {},
          });
          return;
        }
        ouvrirPublication({
          contenu: c,
          contenuPublie: etat.contenuPublie,
          versionCourante: etat.versionUtilisee,
          surPublier: lancerPublication,
        });
      },
    },
  });

  const titleEl = tb.querySelector('.tb-title');
  if (titleEl) {
    titleEl.append(statutBtn);
  }
  const actionsBar = el('div', { className: 'pe-tb-actions' }, [btnApercuMob, btnVerifier, btnPublier]);
  tb.insertBefore(actionsBar, tb.querySelector('.lg-tl') ?? null);

  if (!c) {
    root.append(tb, el('div', { className: 'lv-body', style: { padding: '24px' } }, [
      el('div', { className: 'lv-sub', text: 'Chargement du déroulé…' }),
    ]));
    return;
  }

  const etapes = c.deroules?.[etat.typeCourant] || [];
  if (etat.etapeIndex >= etapes.length) etat.etapeIndex = Math.max(0, etapes.length - 1);
  const etapeCourante = etapes[etat.etapeIndex];

  // --- Colonne gauche : switcher types, étapes, réglages ---
  const seg = el('div', { className: 'pe-seg' }, ['magasin', 'boutique'].map((t) => el('button', {
    type: 'button',
    className: 'pe-seg__btn',
    text: c.mots?.[t]?.nom || t,
    attrs: { 'aria-pressed': String(etat.typeCourant === t) },
    on: { click: () => { etat.typeCourant = t; etat.etapeIndex = 0; etat.blocSelectionneId = null; dessiner(); } },
  })));

  let dragEtapeIdx = null;
  const carteEtapes = el('div', { className: 'lv-card' }, [
    ...etapes.map((e, idx) => {
      const lettre = LETTRES[idx] ?? String(idx + 1);
      const estDerniere = idx === etapes.length - 1;
      const row = el('div', {
        className: `lv-row pe-etape-row${idx === etat.etapeIndex ? ' is-active' : ''}`,
        attrs: { draggable: String(!estDerniere) },
      }, [
        el('button', {
          type: 'button',
          className: 'pe-grip',
          attrs: { 'aria-label': `Déplacer l’étape ${lettre}` },
        }, [iconeLv('grip', { taille: 16 })]),
        el('button', {
          type: 'button',
          className: 'pe-etape-btn',
          on: { click: () => { etat.etapeIndex = idx; etat.blocSelectionneId = null; dessiner(); } },
        }, [
          el('span', { className: 'pe-lettre', text: lettre }),
          el('span', { className: 'lv-grow' }, [
            el('b', { text: e.nom || `Étape ${lettre}` }),
            el('br'),
            el('span', { className: 'lv-sub', text: `${(e.blocs || []).length} bloc${(e.blocs || []).length > 1 ? 's' : ''}` }),
          ]),
        ]),
        el('button', {
          type: 'button',
          className: 'pe-menu-btn',
          attrs: { 'aria-label': `Options de l’étape ${lettre}` },
          on: {
            click: (ev) => ouvrirMenu(ev.currentTarget, [
              {
                label: 'Monter',
                disabled: idx === 0 || estDerniere,
                action: () => {
                  const [m] = etapes.splice(idx, 1);
                  etapes.splice(idx - 1, 0, m);
                  etat.etapeIndex = idx - 1;
                  planifierSauvegarde();
                  dessiner();
                },
              },
              {
                label: 'Descendre',
                disabled: idx >= etapes.length - 2,
                action: () => {
                  const [m] = etapes.splice(idx, 1);
                  etapes.splice(idx + 1, 0, m);
                  etat.etapeIndex = idx + 1;
                  planifierSauvegarde();
                  dessiner();
                },
              },
              {
                label: 'Dupliquer',
                disabled: etapes.length >= ETAPES_MAX || estDerniere,
                action: () => {
                  const copie = structuredClone(e);
                  copie.id = nouvelId('e');
                  copie.blocs = (copie.blocs || []).filter((b) => !['liste_bl_modifiable', 'scan_unites', 'reserves', 'signature', 'resume'].includes(b.type))
                    .map((b) => ({ ...b, id: nouvelId('b'), si: null }));
                  etapes.splice(idx + 1, 0, copie);
                  etat.etapeIndex = idx + 1;
                  planifierSauvegarde();
                  dessiner();
                },
              },
              {
                label: 'Supprimer',
                danger: true,
                disabled: etapes.length <= 2 || estDerniere,
                action: () => supprimerEtapeAvecVerification(etapes, idx),
              },
            ]),
          },
        }, [iconeLv('points', { taille: 17 })]),
      ]);

      if (!estDerniere) {
        row.addEventListener('dragstart', () => { dragEtapeIdx = idx; });
        row.addEventListener('dragover', (ev) => { ev.preventDefault(); row.classList.add('is-drop'); });
        row.addEventListener('dragleave', () => row.classList.remove('is-drop'));
        row.addEventListener('drop', (ev) => {
          ev.preventDefault();
          row.classList.remove('is-drop');
          if (dragEtapeIdx === null || dragEtapeIdx === idx) return;
          const [m] = etapes.splice(dragEtapeIdx, 1);
          etapes.splice(idx, 0, m);
          etat.etapeIndex = idx;
          dragEtapeIdx = null;
          planifierSauvegarde();
          dessiner();
        });
      }
      return row;
    }),
    (() => {
      const btn = el('button', {
        type: 'button',
        className: 'lv-row pe-ajout-etape',
        on: {
          click: () => {
            if (etapes.length >= ETAPES_MAX) return;
            const pos = Math.max(0, etapes.length - 1);
            etapes.splice(pos, 0, { id: nouvelId('e'), nom: 'Nouvelle étape', blocs: [] });
            etat.etapeIndex = pos;
            planifierSauvegarde();
            dessiner();
          },
        },
      }, [iconeLv('plus', { taille: 16 }), document.createTextNode('Ajouter une étape')]);
      btn.disabled = etapes.length >= ETAPES_MAX;
      return btn;
    })(),
  ]);

  const nbChangements = etat.contenuPublie ? comparerContenus(etat.contenuPublie, c).length : 0;
  const carteReglages = el('div', { className: 'lv-card' }, [
    el('button', {
      type: 'button',
      className: 'lv-row',
      on: {
        click: () => ouvrirTypesPoints({
          contenu: c,
          surEnregistrer: (mots) => { c.mots = mots; planifierSauvegarde(); dessiner(); },
        }),
      },
    }, [
      el('span', { className: 'lv-grow' }, [
        el('b', { text: 'Types de points' }),
        el('div', { className: 'lv-sub', text: `${c.mots?.magasin?.duree ?? 10} min et ${c.mots?.boutique?.duree ?? 5} min sur place` }),
      ]),
      iconeLv('chevron-droit', { taille: 14, couleur: '#6C6C70' }),
    ]),
    el('button', {
      type: 'button',
      className: 'lv-row',
      on: {
        click: () => ouvrirMotifsEchec({
          motifs: c.motifs_echec,
          surEnregistrer: (motifs) => { c.motifs_echec = motifs; planifierSauvegarde(); dessiner(); },
        }),
      },
    }, [
      el('span', { className: 'lv-grow' }, [
        el('b', { text: 'Motifs d’échec' }),
        el('div', { className: 'lv-sub', text: `${(c.motifs_echec || []).length} motifs` }),
      ]),
      iconeLv('chevron-droit', { taille: 14, couleur: '#6C6C70' }),
    ]),
    el('button', {
      type: 'button',
      className: 'lv-row',
      on: {
        click: () => ouvrirVersions({
          versions: etat.versions,
          versionUtilisee: etat.versionUtilisee,
          nbChangements,
          majLe: etat.majLe,
          surReprendre: (numero) => {
            const faire = async () => {
              try {
                const res = await apiRequest('deroule.reprendre', { numero, revision: etat.revision });
                fermerToutesFeuilles();
                etat.brouillon = res.brouillon;
                etat.revision = res.revision;
                etat.baseVersion = res.base_version;
                etat.majLe = res.maj_le;
                etat.etapeIndex = 0;
                etat.blocSelectionneId = null;
                notifierBureau(`Version ${numero} copiée dans le brouillon.`);
                dessiner();
              } catch (err) {
                if (err?.code === 'BROUILLON_MODIFIE' && err?.details) {
                  gererConflit(err.details);
                  return;
                }
                notifierBureau(formaterErreurApi(err, 'Impossible de reprendre cette version.'), { ton: 'danger' });
              }
            };
            if (nbChangements > 0) {
              ouvrirAlerte({
                icone: 'aucune',
                titre: `Reprendre la version ${numero} ?`,
                message: `Votre brouillon contient ${nbChangements} changement${nbChangements > 1 ? 's' : ''} non publié${nbChangements > 1 ? 's' : ''}. Ils seront remplacés.`,
                corps: [],
                largeur: 420,
                boutons: [
                  { libelle: 'Annuler', role: 'cancel' },
                  { libelle: 'Reprendre', role: 'default', onClick: () => void faire() },
                ],
              });
            } else {
              void faire();
            }
          },
        }),
      },
    }, [
      el('span', { className: 'lv-grow' }, [
        el('b', { text: 'Versions' }),
        el('div', { className: 'lv-sub', text: etat.versionUtilisee ? `Version ${etat.versionUtilisee.numero} utilisée` : 'Pas encore publié' }),
      ]),
      iconeLv('chevron-droit', { taille: 14, couleur: '#6C6C70' }),
    ]),
  ]);

  const colGauche = el('div', { className: 'pe-col-gauche' }, [
    seg,
    el('div', { className: 'lv-cap' }, [el('span', { text: 'ÉTAPES' }), el('span', { text: `${etapes.length} sur ${ETAPES_MAX}` })]),
    carteEtapes,
    el('div', { className: 'lv-cap' }, [el('span', { text: 'RÉGLAGES' })]),
    carteReglages,
  ]);

  // --- Colonne centrale : nom de l'étape + blocs ---
  const colCentre = el('div', { className: 'pe-col-centre' });
  if (etapeCourante) {
    const lettre = LETTRES[etat.etapeIndex] ?? String(etat.etapeIndex + 1);
    const inpNomEtape = el('input', {
      className: 'pe-etape-nom',
      attrs: { type: 'text', maxlength: '20', 'aria-label': 'Nom de l’étape', value: etapeCourante.nom || '' },
    });
    inpNomEtape.addEventListener('input', () => {
      etapeCourante.nom = inpNomEtape.value.slice(0, 20);
      planifierSauvegarde();
      // Mise à jour légère du titre dans la colonne gauche sans perdre le focus
      const actifBtn = colGauche.querySelector('.pe-etape-row.is-active b');
      if (actifBtn) actifBtn.textContent = etapeCourante.nom || `Étape ${lettre}`;
    });
    colCentre.append(el('div', { className: 'pe-etape-tete' }, [
      el('span', { className: 'pe-lettre pe-lettre--grande', text: lettre }),
      inpNomEtape,
      el('span', { className: 'lv-sub', text: `${(etapeCourante.blocs || []).length} bloc${(etapeCourante.blocs || []).length > 1 ? 's' : ''} sur ${BLOCS_MAX_PAR_ETAPE}` }),
    ]));

    let dragBlocIdx = null;
    (etapeCourante.blocs || []).forEach((b, bIdx) => {
      const meta = META_BLOC.get(b.type) ?? { icone: 'liste', nom: b.type };
      const fixe = b.type === 'resume';
      const labelsSi = libellesCondition(b.si, etapes);
      const carte = el('div', {
        className: `pe-bloc-carte${b.si?.bloc_id ? ' is-si' : ''}${etat.blocSelectionneId === b.id ? ' is-sel' : ''}`,
        attrs: { draggable: String(!fixe) },
      }, [
        el('button', {
          type: 'button',
          className: 'pe-grip',
          attrs: { 'aria-label': `Déplacer le bloc ${b.libelle || meta.nom}` },
          style: { visibility: fixe ? 'hidden' : 'visible' },
        }, [iconeLv('grip', { taille: 16 })]),
        el('span', { className: 'pe-bloc-ico' }, [iconeLv(meta.icone, { taille: 17, couleur: '#fff' })]),
        el('button', {
          type: 'button',
          className: 'pe-bloc-corps',
          on: {
            click: () => {
              etat.blocSelectionneId = b.id;
              dessiner();
            },
            dblclick: () => { if (!fixe) ouvrirEditionBloc(etapes, etapeCourante, b); },
          },
        }, [
          el('b', { text: b.libelle || meta.nom }),
          el('span', { text: resumeBloc(b, etapes) }),
        ]),
        labelsSi.length ? el('span', { className: 'lv-tag t-o', text: `Si « ${labelsSi[0]} »` }) : null,
        !fixe ? el('span', { className: 'lv-tag t-n', text: b.obligatoire ? 'Obligatoire' : 'Facultatif' }) : null,
        !fixe ? el('button', {
          type: 'button',
          className: 'pe-menu-btn',
          attrs: { 'aria-label': `Options du bloc ${b.libelle || meta.nom}` },
          on: {
            click: (ev) => ouvrirMenu(ev.currentTarget, [
              { label: 'Régler', action: () => ouvrirEditionBloc(etapes, etapeCourante, b) },
              {
                label: 'Monter',
                disabled: bIdx === 0 || etapeCourante.blocs[bIdx - 1]?.type === 'resume',
                action: () => {
                  const [m] = etapeCourante.blocs.splice(bIdx, 1);
                  etapeCourante.blocs.splice(bIdx - 1, 0, m);
                  planifierSauvegarde();
                  dessiner();
                },
              },
              {
                label: 'Descendre',
                disabled: bIdx >= etapeCourante.blocs.length - 1,
                action: () => {
                  const [m] = etapeCourante.blocs.splice(bIdx, 1);
                  etapeCourante.blocs.splice(bIdx + 1, 0, m);
                  planifierSauvegarde();
                  dessiner();
                },
              },
              {
                label: 'Dupliquer',
                disabled: etapeCourante.blocs.length >= BLOCS_MAX_PAR_ETAPE || ['liste_bl_modifiable', 'scan_unites', 'reserves', 'signature', 'resume'].includes(b.type),
                action: () => {
                  const copie = structuredClone(b);
                  copie.id = nouvelId('b');
                  etapeCourante.blocs.splice(bIdx + 1, 0, copie);
                  etat.blocSelectionneId = copie.id;
                  planifierSauvegarde();
                  dessiner();
                },
              },
              {
                label: 'Supprimer',
                danger: true,
                action: () => supprimerBlocAvecVerification(etapes, etapeCourante, bIdx),
              },
            ]),
          },
        }, [iconeLv('points', { taille: 17 })]) : null,
      ]);

      if (!fixe) {
        carte.addEventListener('dragstart', () => { dragBlocIdx = bIdx; });
        carte.addEventListener('dragover', (ev) => { ev.preventDefault(); carte.classList.add('is-drop'); });
        carte.addEventListener('dragleave', () => carte.classList.remove('is-drop'));
        carte.addEventListener('drop', (ev) => {
          ev.preventDefault();
          carte.classList.remove('is-drop');
          if (dragBlocIdx === null || dragBlocIdx === bIdx) return;
          const [m] = etapeCourante.blocs.splice(dragBlocIdx, 1);
          etapeCourante.blocs.splice(bIdx, 0, m);
          dragBlocIdx = null;
          planifierSauvegarde();
          dessiner();
        });
      }
      colCentre.append(carte);
    });

    const btnAjoutBloc = el('button', {
      type: 'button',
      className: 'pe-ajout-bloc',
      on: { click: () => ouvrirAjoutBloc(etapes, etapeCourante) },
    }, [iconeLv('plus', { taille: 17 }), document.createTextNode('Ajouter un bloc')]);
    btnAjoutBloc.disabled = (etapeCourante.blocs || []).length >= BLOCS_MAX_PAR_ETAPE;
    colCentre.append(btnAjoutBloc);
  }

  // --- Colonne droite : aperçu chauffeur en direct ---
  let apercuNoeud = null;
  try {
    apercuNoeud = construireApercuTelephone(c, etat.typeCourant, etat.etapeIndex, {
      interactif: true,
      blocFocusId: etat.blocSelectionneId,
    });
  } catch {
    apercuNoeud = el('div', { className: 'pe-tel-feuille', style: { padding: '20px' } }, [
      el('div', { className: 'lv-sub', text: 'Aperçu indisponible pour cette étape.' }),
    ]);
  }
  const colDroite = el('div', { className: 'pe-col-droite' }, [
    el('div', { className: 'pe-apercu-tete' }, [
      el('span', { text: 'APERÇU DU CHAUFFEUR' }),
      el('span', { text: 'Mis à jour en direct' }),
    ]),
    el('div', { className: 'pe-tel-cadre' }, [
      el('div', { className: 'pe-tel-ecran' }, [apercuNoeud]),
    ]),
  ]);

  root.append(tb, el('div', { className: 'pe-editeur' }, [colGauche, colCentre, colDroite]));
  majBadgeStatut();
}

function dessiner() {
  if (!racine || racine.hidden) return;
  if (estMobile()) dessinerMobile(racine);
  else dessinerBureau(racine);
}

async function charger() {
  if (etat.chargementEnCours) return;
  etat.chargementEnCours = true;
  try {
    const res = await apiRequest('deroule.lire', {});
    etat.brouillon = res.brouillon;
    etat.revision = res.revision;
    etat.baseVersion = res.base_version;
    etat.majLe = res.maj_le;
    etat.majParNom = res.maj_par_nom;
    etat.versions = res.versions || [];
    etat.versionUtilisee = res.version_utilisee;
    etat.contenuPublie = res.contenu_publie;
    etat.activiteCourante = res.activite_courante;
    etat.charge = true;
    etat.statutSave = 'ok';

    // S1 s'ouvre seulement sans brouillon ni version (sur ordinateur).
    if (!etat.brouillon && !etat.versionUtilisee && !estMobile()) {
      dessiner();
      ouvrirChoixModele({
        surChoisir: async (modele) => {
          try {
            const cree = await apiRequest('deroule.creer', { modele });
            etat.brouillon = cree.brouillon;
            etat.revision = cree.revision;
            etat.baseVersion = cree.base_version;
            etat.majLe = cree.maj_le;
            dessiner();
          } catch (err) {
            notifierBureau(formaterErreurApi(err, 'Impossible de créer le brouillon.'), { ton: 'danger' });
          }
        },
        surAnnuler: () => setState({ screen: SCREENS.ACTIVITE }),
      });
      return;
    }

    dessiner();
  } catch (err) {
    notifierBureau(formaterErreurApi(err, 'Impossible de charger Mon déroulé.'), { ton: 'danger' });
  } finally {
    etat.chargementEnCours = false;
  }
}

export function renderDeroule(root) {
  racine = root;
  if (!etat.ecouteurReseau) {
    etat.ecouteurReseau = true;
    window.addEventListener('online', () => {
      if (etat.brouillon && etat.statutSave === 'erreur' && !etat.enEnvoi) {
        void envoyerSauvegarde();
      }
    });
    window.matchMedia?.('(max-width: 767.98px)')?.addEventListener?.('change', () => {
      if (etat.ecranActif && racine && !racine.hidden) dessiner();
    });
  }
  const entree = !etat.ecranActif;
  etat.ecranActif = true;
  // B1 : ne pas redessiner pendant une saisie en cours, ni recharger s'il reste des modifications locales.
  const champActif = root.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  if (!champActif) dessiner();
  const aModifLocale = Boolean(etat.minuterieSave || etat.enEnvoi || etat.replanifierEnvoi || etat.statutSave !== 'ok');
  if ((entree || !etat.charge) && !aModifLocale) {
    void charger();
  }
}

/** Appelé quand on quitte l'écran : attend la fin d'un enregistrement en cours. */
export async function quitterDeroule() {
  etat.ecranActif = false;
  fermerMenu();
  if (etat.minuterieSave) {
    window.clearTimeout(etat.minuterieSave);
    etat.minuterieSave = 0;
    await envoyerSauvegarde();
  } else if (etat.enEnvoi && etat.promesseEnvoi) {
    await etat.promesseEnvoi;
  }
}
