// V1.4 — Écran administrateur « Paramètres de livraison ».
import { clear, el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { getConfigLivraison, setConfigLivraison } from '../auth.js';
import { notifierBureau } from '../liquid-glass.js';
import { demanderTexte, iconeLv } from '../livraison/ui.js';
import { openActionSheet } from '../ui/action-sheet.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { SCREENS, setState } from '../state.js';

const BLOCS_MODIFIABLES = new Set(['photo', 'compteur_par_point', 'saisie_produits', 'liste_bl_modifiable', 'compteur_liste']);

let donnees = null;
const controlesModifies = {};

/** Protocoles de l'activité, dans l'ordre reçu du serveur : [{ code, type, titre }]. */
function protocolesAffiches() {
  return Object.entries(donnees?.protocoles ?? {})
    .filter(([, proto]) => proto?.definition)
    .map(([code, proto]) => ({
      code,
      type: proto.type,
      nom: proto.definition.nom ?? proto.nom,
      etapes: (proto.definition.etapes || []).length,
      libelle: proto.titre ?? code,
      titre: proto.type === 'chargement' ? 'CHARGEMENT' : `LIVRAISON ${String(proto.titre ?? code).toUpperCase()}`,
    }));
}
let etapeOuverte = null; // clé `${codeProtocole}:${codeEtape}`
let etatSave = 'ok'; // 'ok' | 'saving' | 'error'
let timerSave = 0;
let ajoutMotifOuvert = false;
let chargementEnCours = false;
let racineCourante = null;
let ajoutContenantOuvert = false;

function libelleAction(action) {
  if (action.bloc === 'resume') return 'Résumé';
  if (action.bloc === 'texte') return action.code === 'responsable' ? 'Nom du responsable' : String(action.libelle || 'Texte');
  if (action.bloc === 'signature') return 'Signature';
  const raw = String(action.libelle || '');
  if (action.bloc === 'photo') {
    const bas = raw ? raw[0].toLowerCase() + raw.slice(1) : '';
    return `Photo · ${bas}`;
  }
  return raw;
}

function sousTitreEtape(etape, toutesEtapes) {
  const nb = (etape.actions || []).length;
  const pluriel = `${nb} action${nb > 1 ? 's' : ''}`;
  switch (etape.regle) {
    case 'ouverture':
      return `Toujours en premier · ${pluriel}`;
    case 'groupe_libre': {
      const autres = (toutesEtapes || [])
        .filter((e) => e.regle === 'groupe_libre' && e.code !== etape.code)
        .map((e) => e.code);
      const ref = autres.length > 0 ? ` avec ${autres.join(', ')}` : '';
      return `Ordre libre${ref} · ${pluriel}`;
    }
    case 'sequence':
      return `Après l’étape précédente · ${pluriel}`;
    case 'cloture':
      return `Verrouille la livraison · ${pluriel}`;
    default:
      return pluriel;
  }
}

function tagEtatSave() {
  if (etatSave === 'saving') return el('span', { className: 'lv-tag t-n', text: 'Enregistrement…' });
  if (etatSave === 'error') return el('span', { className: 'lv-tag t-r', text: 'Non enregistré' });
  return el('span', { className: 'lv-tag t-g', text: 'Enregistré' });
}

function planifierSauvegarde() {
  etatSave = 'saving';
  if (racineCourante && !racineCourante.hidden) dessiner(racineCourante);
  window.clearTimeout(timerSave);
  timerSave = window.setTimeout(() => {
    void executerSauvegarde();
  }, 600);
}

async function executerSauvegarde() {
  if (!donnees) return;
  const obligatoires = {};
  for (const { code } of protocolesAffiches()) {
    const proto = donnees.protocoles?.[code];
    if (!proto?.definition) continue;
    obligatoires[code] = {};
    for (const etape of proto.definition.etapes || []) {
      for (const action of etape.actions || []) {
        if (BLOCS_MODIFIABLES.has(action.bloc)) {
          obligatoires[code][action.code] = Boolean(action.obligatoire);
        }
      }
    }
  }

  try {
    const res = await apiRequest('protocoles.parametres.save', {
      obligatoires,
      motifs_bl: donnees.motifs_bl,
      photos_conservation_j: donnees.photos_conservation_j,
      ...reglagesActivite(),
    });
    if (res?.protocoles) {
      donnees.protocoles = res.protocoles;
    }
    if (Array.isArray(res?.motifs_bl)) donnees.motifs_bl = res.motifs_bl;
    if (Array.isArray(res?.zones)) donnees.zones = res.zones;
    if (Number.isFinite(Number(res?.photos_conservation_j))) {
      donnees.photos_conservation_j = Number(res.photos_conservation_j);
    }
    // Met à jour la config en mémoire aussi.
    const cfg = getConfigLivraison();
    if (cfg) {
      setConfigLivraison({
        ...cfg,
        protocoles: Object.fromEntries(['chargement', 'magasin', 'boutique'].map((type) => [
          type,
          Object.values(res?.protocoles ?? {}).find((proto) => proto?.type === type) ?? cfg.protocoles?.[type] ?? null,
        ])),
        motifs_bl: donnees.motifs_bl,
        photos_conservation_j: donnees.photos_conservation_j,
        ...(donnees.zones ? { zones: donnees.zones } : {}),
      });
    }
    etatSave = 'ok';
  } catch {
    etatSave = 'error';
    notifierBureau('Impossible d’enregistrer les paramètres.', { ton: 'danger' });
  }
  if (racineCourante && !racineCourante.hidden) dessiner(racineCourante);
}

/** Actions des protocoles affichés dont le bloc est `bloc`. */
function actionsDuBloc(bloc) {
  return protocolesAffiches().flatMap(({ code }) => (donnees.protocoles[code].definition.etapes ?? [])
    .flatMap((etape) => (etape.actions ?? []).filter((a) => a.bloc === bloc)));
}

/** Photo du thermomètre et consignes : réglées depuis « Étapes obligatoires ». */
function actionsPhotoThermometre() {
  return actionsDuBloc('photo').filter((a) => a.code === 'photo_thermometre');
}

/** Seuils, contenants et photo du thermomètre à envoyer, selon ce que l'activité possède. */
function reglagesActivite() {
  const resultat = {};
  const seuils = Object.fromEntries(actionsDuBloc('mesure').map((a) => [a.code, a.seuil_max]));
  if (Object.keys(seuils).length) resultat.seuils = seuils;
  const liste = actionsDuBloc('compteur_liste')[0];
  if (liste) resultat.contenants = liste.articles ?? [];
  const photo = actionsPhotoThermometre()[0];
  if (photo) resultat.photo_thermometre = Boolean(photo.obligatoire);
  const attente = actionsDuBloc('attente')[0];
  if (attente) resultat.attente = { alerte_min: attente.alerte_min ?? 45, sur_fiche: Boolean(attente.sur_fiche) };
  const reserves = actionsDuBloc('reserves')[0];
  if (reserves) {
    resultat.reserves = {
      types: reserves.types ?? [],
      photo_obligatoire: Boolean(reserves.photo_obligatoire),
      description_precise: Boolean(reserves.description_precise),
    };
  }
  if (donnees.zones) {
    delete resultat.seuils;
    resultat.zones = donnees.zones;
    resultat.fiches_conservation_ans = donnees.fiches_conservation_ans;
    if (Object.keys(controlesModifies).length) resultat.controles = { ...controlesModifies };
  }
  const bord = actionsDuBloc('bordereau')[0];
  if (bord) {
    const enl = actionsDuBloc('scan_unites').find((a) => a.mode === 'enlevement');
    const dep = actionsDuBloc('scan_unites').find((a) => a.mode === 'depot');
    resultat.collecte = {
      ...(enl ? { scan_unites_attendues: enl.scan_unites_attendues !== false, imprevues: enl.imprevues !== false } : {}),
      ...(dep ? { depot_obligatoire: dep.obligatoire !== false, prevenir_bureau: dep.prevenir_bureau !== false } : {}),
      envoi_email: bord.envoi_email !== false,
      photos_pdf: Boolean(bord.photos_pdf),
    };
    if (Array.isArray(donnees.activite_def?.motifs_echec)) {
      resultat.motifs_echec = donnees.activite_def.motifs_echec;
    }
  }
  return resultat;
}

function interrupteur(actif, libelle, surClic) {
  return el('button', {
    type: 'button',
    className: `lv-sw${actif ? '' : ' off'}`,
    attrs: { role: 'switch', 'aria-checked': String(actif), 'aria-label': libelle },
    on: { click: surClic },
  });
}

/** V1.7.0.2 — Seuils de température, lus dans les définitions. */
function construireSeuils() {
  const mesures = actionsDuBloc('mesure');
  const codes = [...new Set(mesures.map((a) => a.code))];
  if (!codes.length) return [];
  const rangs = codes.map((code) => {
    const action = mesures.find((a) => a.code === code);
    const champ = el('input', {
      className: 'ch-seuil',
      attrs: { type: 'number', min: '-40', max: '25', step: '1', value: String(action.seuil_max), 'aria-label': `Maximum accepté, ${action.libelle}` },
    });
    champ.addEventListener('change', () => {
      const valeur = Number(champ.value);
      if (champ.value.trim() === '' || !Number.isFinite(valeur) || valeur < -40 || valeur > 25) {
        champ.value = String(action.seuil_max);
        notifierBureau('Le seuil doit être compris entre −40 et 25 °C.', { ton: 'danger' });
        return;
      }
      for (const a of mesures.filter((m) => m.code === code)) a.seuil_max = valeur;
      planifierSauvegarde();
    });
    return el('div', { className: 'lv-row' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'lv-ttl', text: action.libelle }),
        el('div', { className: 'lv-sub', text: 'Maximum accepté' }),
      ]),
      champ,
      el('span', { text: '°C' }),
    ]);
  });
  return [
    el('p', { className: 'lv-cap', text: 'SEUILS DE TEMPÉRATURE' }),
    el('div', { className: 'lv-card' }, rangs),
    el('p', { className: 'lv-sub', text: 'Réglez les seuils selon vos produits et vos contrats. Au-delà, le chauffeur choisit la décision du client et écrit une note.' }),
  ];
}

/** V1.7.0.2 — Liste des contenants consignés ; un contenant jamais utilisé et désactivé reste disponible. */
function construireContenants() {
  const listes = actionsDuBloc('compteur_liste');
  if (!listes.length) return [];
  // Un article sans retour (« Perdues ») n'est pas un support à suivre : il ne se règle pas ici.
  const tous = listes[0].articles ?? [];
  const articles = tous.filter((a) => !a.sans_retour);
  const palettes = actionsDuBloc('reserves').length > 0;
  const appliquer = (suite) => {
    const fixes = tous.filter((a) => a.sans_retour);
    for (const a of listes) a.articles = [...suite, ...fixes];
    planifierSauvegarde();
  };
  const rangs = articles.map((article) => el('div', { className: 'lv-row' }, [
    el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: article.libelle })]),
    interrupteur(Boolean(article.actif), `Proposer : ${article.libelle}`, () => {
      appliquer(articles.map((a) => (a === article ? { ...a, actif: !a.actif } : a)));
    }),
  ]));
  if (ajoutContenantOuvert) {
    const nomChamp = palettes ? 'Nom du support' : 'Nom du contenant';
    const input = el('input', { attrs: { type: 'text', placeholder: nomChamp, maxlength: '40', 'aria-label': nomChamp } });
    const valider = () => {
      const nom = input.value.trim();
      if (nom && articles.some((a) => a.libelle.toLowerCase() === nom.toLowerCase())) {
        notifierBureau('Ce contenant existe déjà.', { ton: 'danger' });
        return;
      }
      // Les articles sans retour sont cachés ici mais comptent dans la liste.
      const fixes = tous.filter((a) => a.sans_retour);
      const double = nom && fixes.find((a) => a.libelle.toLowerCase() === nom.toLowerCase());
      if (double) {
        notifierBureau(`Ce support existe déjà : ${double.libelle}`, { ton: 'danger' });
        return;
      }
      if (nom && fixes.length && articles.length + fixes.length >= 12) {
        notifierBureau(`Douze supports au plus, « ${fixes.map((a) => a.libelle).join(' », « ')} » compris`, { ton: 'danger' });
        return;
      }
      ajoutContenantOuvert = false;
      if (nom) appliquer([...articles, { code: '', libelle: nom, actif: true }]);
      else if (racineCourante) dessiner(racineCourante);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); valider(); }
      if (e.key === 'Escape') { e.preventDefault(); ajoutContenantOuvert = false; if (racineCourante) dessiner(racineCourante); }
    });
    rangs.push(el('div', { className: 'lv-row' }, [
      el('div', { className: 'lv-field lv-grow' }, [input]),
      el('button', { type: 'button', className: 'lv-chip sel', text: 'Ajouter', on: { click: valider } }),
    ]));
    queueMicrotask(() => input.focus());
  } else if (articles.length < 12) {
    rangs.push(el('div', { className: 'lv-row' }, [el('button', {
      type: 'button',
      className: 'lv-link',
      text: palettes ? 'Ajouter un support' : 'Ajouter un contenant',
      on: { click: () => { ajoutContenantOuvert = true; if (racineCourante) dessiner(racineCourante); } },
    })]));
  }
  return [el('p', { className: 'lv-cap', text: palettes ? 'SUPPORTS SUIVIS' : 'CONTENANTS CONSIGNÉS' }), el('div', { className: 'lv-card' }, rangs)];
}

/** V1.7.0.4 — Attente à quai : seuil d'alerte et présence sur la fiche. */
function construireAttente() {
  const actions = actionsDuBloc('attente');
  if (!actions.length) return [];
  const minutes = Number(actions[0].alerte_min ?? 45);
  const regler = (valeur) => {
    for (const a of actions) a.alerte_min = Math.max(15, Math.min(180, valeur));
    planifierSauvegarde();
  };
  const pas = (texte, libelle, valeur, inactif) => el('button', {
    type: 'button', className: 'lv-pill w sm', text: texte,
    attrs: { 'aria-label': libelle, ...(inactif ? { disabled: '' } : {}) }, on: { click: () => regler(valeur) },
  });
  const surFiche = Boolean(actions[0].sur_fiche);
  return [
    el('p', { className: 'lv-cap', text: 'ATTENTE À QUAI' }),
    el('div', { className: 'lv-card' }, [
      el('div', { className: 'lv-row' }, [
        el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: 'Prévenir le bureau après' })]),
        pas('−', 'Retirer : attente', minutes - 5, minutes <= 15),
        el('strong', { text: `${minutes} min` }),
        pas('+', 'Ajouter : attente', minutes + 5, minutes >= 180),
      ]),
      el('div', { className: 'lv-row' }, [
        el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: 'Attente sur la fiche et le PDF' })]),
        interrupteur(surFiche, 'Attente sur la fiche et le PDF', () => {
          for (const a of actions) a.sur_fiche = !surFiche;
          planifierSauvegarde();
        }),
      ]),
    ]),
  ];
}

/** V1.7.0.4 — Types de réserve : 1 à 12, « Autre » toujours présent. */
function construireTypesReserve() {
  const actions = actionsDuBloc('reserves');
  if (!actions.length) return [];
  const types = (actions[0].types ?? []).filter((t) => t.actif !== false);
  const appliquer = (suite) => {
    for (const a of actions) a.types = suite;
    planifierSauvegarde();
  };
  const carte = el('div', { className: 'lv-card lv-motifs' }, types.map((type) => el('button', {
    type: 'button',
    className: type.code === 'autre' ? 'lv-chip lv-chip--fixe' : 'lv-chip',
    text: type.libelle,
    attrs: type.code === 'autre' ? {} : { 'aria-label': `Retirer ${type.libelle}` },
    on: type.code === 'autre' ? {} : {
      click: () => ouvrirAlerte({
        icone: 'trash',
        titre: `Retirer le type « ${type.libelle} » ?`,
        boutons: [
          { libelle: 'Annuler', role: 'cancel' },
          { libelle: 'Retirer', role: 'destructive', onClick: () => appliquer(types.filter((t) => t !== type)) },
        ],
      }),
    },
  })));
  if (ajoutMotifOuvert) {
    const input = el('input', { attrs: { type: 'text', placeholder: 'Nouveau type', maxlength: '40', 'aria-label': 'Nouveau type' } });
    const valider = () => {
      const nom = input.value.trim();
      if (nom && types.some((t) => t.libelle.toLowerCase() === nom.toLowerCase())) {
        notifierBureau('Ce type existe déjà.', { ton: 'danger' });
        return;
      }
      ajoutMotifOuvert = false;
      if (!nom) { if (racineCourante) dessiner(racineCourante); return; }
      appliquer([...types.filter((t) => t.code !== 'autre'), { code: '', libelle: nom, actif: true }, ...types.filter((t) => t.code === 'autre')]);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); valider(); }
      if (e.key === 'Escape') { e.preventDefault(); ajoutMotifOuvert = false; if (racineCourante) dessiner(racineCourante); }
    });
    carte.append(el('div', { className: 'lv-field lv-motifs__saisie' }, [input]), el('button', { type: 'button', className: 'lv-chip sel', text: 'Ajouter', on: { click: valider } }));
    queueMicrotask(() => input.focus());
  } else if (types.length < 12) {
    carte.append(el('button', {
      type: 'button', className: 'lv-chip lv-chip--ajout', text: '+ Ajouter',
      on: { click: () => { ajoutMotifOuvert = true; if (racineCourante) dessiner(racineCourante); } },
    }));
  }
  return [el('p', { className: 'lv-cap', text: 'TYPES DE RÉSERVE' }), carte];
}

/** V1.7.0.4 — Les quatre contrôles des palettes. */
function construireControlesPalettes() {
  const rang = (libelle, actions, champ) => (actions.length ? el('div', { className: 'lv-row' }, [
    el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: libelle })]),
    interrupteur(Boolean(actions[0][champ]), libelle, () => {
      const suite = !actions[0][champ];
      for (const a of actions) a[champ] = suite;
      planifierSauvegarde();
    }),
  ]) : null);
  const reserves = actionsDuBloc('reserves');
  return [
    el('p', { className: 'lv-cap', text: 'ÉTAPES OBLIGATOIRES' }),
    el('div', { className: 'lv-card' }, [
      rang('Photo de l’arrimage', actionsDuBloc('photo').filter((a) => a.code === 'photo_arrimage'), 'obligatoire'),
      rang('Photo de chaque réserve', reserves, 'photo_obligatoire'),
      rang('Description précise des réserves', reserves, 'description_precise'),
      rang('Supports à chaque arrêt', actionsDuBloc('compteur_liste'), 'obligatoire'),
    ].filter(Boolean)),
  ];
}

/** Ligne « Conservation des photos ». */
function carteConservation() {
  return el('div', { className: 'lv-card' }, [
    el('button', {
      type: 'button',
      className: 'lv-row',
      style: { width: '100%', border: '0', background: 'transparent', textAlign: 'left', cursor: 'pointer' },
      on: {
        click: () => {
          openActionSheet({
            title: 'Conservation des photos',
            description: 'Les photos et signatures plus anciennes sont supprimées automatiquement.',
            build(body, close) {
              body.append(...[30, 90, 180, 365].map((jours) => el('button', {
                type: 'button',
                className: 'btn btn--secondary btn--block',
                text: `${jours} jours`,
                on: {
                  click: () => {
                    close();
                    donnees.photos_conservation_j = jours;
                    planifierSauvegarde();
                  },
                },
              })));
            },
          });
        },
      },
    }, [
      el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: 'Conservation des photos' })]),
      el('span', { className: 'lv-sub', text: `${donnees.photos_conservation_j ?? 90} jours` }),
      iconeLv('chevron-droit', { taille: 12, couleur: '#8A8A8E', epaisseur: 2.6 }),
    ]),
  ]);
}

function construireEtapesObligatoires() {
  const reglages = [
    ['Photo du thermomètre', 'Au chargement du camion', actionsPhotoThermometre()],
    ['Consignes à chaque arrêt', '', actionsDuBloc('compteur_liste')],
  ].filter(([, , actions]) => actions.length);
  if (!actionsDuBloc('mesure').length && !actionsDuBloc('compteur_liste').length) return [];
  return [
    el('p', { className: 'lv-cap', text: 'ÉTAPES OBLIGATOIRES' }),
    el('div', { className: 'lv-card' }, reglages.map(([libelle, detail, actions]) => el('div', { className: 'lv-row' }, [
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'lv-ttl', text: libelle }),
        detail ? el('div', { className: 'lv-sub', text: detail }) : null,
      ]),
      interrupteur(Boolean(actions[0].obligatoire), libelle, () => {
        const suite = !actions[0].obligatoire;
        for (const a of actions) a.obligatoire = suite;
        planifierSauvegarde();
      }),
    ]))),
  ];
}

function construireBlocProtocole({ code, titre }) {
  const proto = donnees?.protocoles?.[code];
  if (!proto?.definition) return null;

  const cap = el('div', { className: 'lv-cap' }, [
    el('span', { text: titre }),
    el('span', { text: `v${proto.version ?? 1}` }),
  ]);

  const etapes = proto.definition.etapes || [];
  const carte = el('div', { className: 'lv-card', style: { overflow: 'hidden' } });

  for (const etape of etapes) {
    const cle = `${code}:${etape.code}`;
    const ouverte = etapeOuverte === cle;
    const ligne = el('button', {
      type: 'button',
      className: 'lv-row',
      style: {
        width: '100%',
        border: '0',
        background: ouverte ? 'rgba(255,255,255,.5)' : 'transparent',
        textAlign: 'left',
        cursor: 'pointer',
      },
      attrs: { 'aria-expanded': String(ouverte) },
      on: {
        click: () => {
          etapeOuverte = ouverte ? null : cle;
          if (racineCourante) dessiner(racineCourante);
        },
      },
    }, [
      el('span', { className: 'lv-num', style: { minWidth: '28px' }, text: etape.code }),
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'lv-ttl', text: etape.nom }),
        el('div', { className: 'lv-sub', style: { fontSize: '12px' }, text: sousTitreEtape(etape, etapes) }),
      ]),
      iconeLv(ouverte ? 'chevron-bas' : 'chevron-droit', { taille: 12, couleur: '#8A8A8E', epaisseur: 2.6 }),
    ]);

    carte.append(ligne);

    if (ouverte) {
      const blocActions = el('div', { className: 'lv-actions' });
      const actions = etape.actions || [];
      actions.forEach((action, idx) => {
        const estModifiable = BLOCS_MODIFIABLES.has(action.bloc);
        const ligneAct = el('div', { className: 'lv-act' }, [
          el('span', { className: 'lv-act__lib', text: libelleAction(action) }),
          estModifiable
            ? el('button', {
              type: 'button',
              className: `lv-sw${action.obligatoire ? '' : ' off'}`,
              attrs: {
                role: 'switch',
                'aria-checked': String(Boolean(action.obligatoire)),
                'aria-label': `Obligatoire : ${action.libelle}`,
              },
              on: {
                click: () => {
                  action.obligatoire = !action.obligatoire;
                  planifierSauvegarde();
                },
              },
            })
            : el('span', { className: 'lv-act__fixe', text: 'Toujours' }),
        ]);
        blocActions.append(ligneAct);
      });
      carte.append(blocActions);
    }
  }

  return [cap, carte];
}

function construireCarteMotifs() {
  const motifs = donnees?.motifs_bl || [];
  const carte = el('div', {
    className: 'lv-card lv-motifs',
  });

  const proteges = donnees?.activite_def?.motifs_proteges ?? [];
  for (const motif of motifs) {
    const estAutre = motif === 'Autre' || proteges.includes(motif);
    carte.append(el('button', {
      type: 'button',
      className: estAutre ? 'lv-chip lv-chip--fixe' : 'lv-chip',
      text: motif,
      on: estAutre ? {} : {
        click: () => {
          ouvrirAlerte({
            icone: 'trash',
            titre: `Supprimer le motif « ${motif} » ?`,
            boutons: [
              { libelle: 'Annuler', role: 'cancel' },
              {
                libelle: 'Supprimer',
                role: 'destructive',
                onClick: () => {
                  donnees.motifs_bl = donnees.motifs_bl.filter((m) => m !== motif);
                  planifierSauvegarde();
                },
              },
            ],
          });
        },
      },
    }));
  }

  if (ajoutMotifOuvert) {
    const input = el('input', {
      attrs: { type: 'text', placeholder: 'Nouveau motif', maxlength: '40', 'aria-label': 'Nouveau motif' },
    });
    const validerAjout = () => {
      const propre = input.value.trim();
      if (!propre) {
        ajoutMotifOuvert = false;
        if (racineCourante) dessiner(racineCourante);
        return;
      }
      if (propre.toLowerCase() === 'ajouté sur place') {
        notifierBureau('Le motif « Ajouté sur place » est réservé.', { ton: 'danger' });
        return;
      }
      if (donnees.motifs_bl.some((m) => m.toLowerCase() === propre.toLowerCase())) {
        notifierBureau('Ce motif existe déjà.', { ton: 'danger' });
        return;
      }
      if (donnees.motifs_bl.length >= 12) {
        notifierBureau('Maximum 12 motifs autorisés.', { ton: 'danger' });
        return;
      }
      const sansAutre = donnees.motifs_bl.filter((m) => m !== 'Autre');
      donnees.motifs_bl = [...sansAutre, propre, 'Autre'];
      ajoutMotifOuvert = false;
      planifierSauvegarde();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        validerAjout();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        ajoutMotifOuvert = false;
        if (racineCourante) dessiner(racineCourante);
      }
    });

    carte.append(
      el('div', { className: 'lv-field lv-motifs__saisie' }, [input]),
      el('button', { type: 'button', className: 'lv-chip sel', text: 'Ajouter', on: { click: validerAjout } }),
    );
    queueMicrotask(() => input.focus());
  } else if (motifs.length < 12) {
    carte.append(el('button', {
      type: 'button',
      className: 'lv-chip lv-chip--ajout',
      text: '+ Ajouter',
      on: {
        click: () => {
          ajoutMotifOuvert = true;
          if (racineCourante) dessiner(racineCourante);
        },
      },
    }));
  }

  return carte;
}

/** V1.7.0.3 — Zones de température : nom, plage au degré près, désactivation. */
function construireZones() {
  const zones = donnees.zones ?? [];
  const champNombre = (zone, cle, libelle) => {
    const champ = el('input', { className: 'ch-seuil', attrs: { type: 'number', min: '-40', max: '40', step: '1', value: String(zone[cle]), 'aria-label': `${libelle}, zone ${zone.libelle}` } });
    champ.addEventListener('change', () => {
      const v = Number(champ.value);
      const suite = { ...zone, [cle]: v };
      if (champ.value.trim() === '' || !Number.isInteger(v) || v < -40 || v > 40 || suite.min >= suite.max) {
        champ.value = String(zone[cle]);
        notifierBureau('Plage invalide : des degrés entiers, le minimum sous le maximum.', { ton: 'danger' });
        return;
      }
      zone[cle] = v;
      planifierSauvegarde();
    });
    return champ;
  };
  const rangs = zones.map((zone) => {
    const nom = el('input', { className: 'ph-zone-nom', attrs: { type: 'text', maxlength: '40', value: zone.libelle, 'aria-label': 'Nom de la zone' } });
    nom.addEventListener('change', () => {
      const texte = nom.value.trim();
      if (!texte || zones.some((z) => z !== zone && z.libelle.toLowerCase() === texte.toLowerCase())) {
        nom.value = zone.libelle;
        notifierBureau('Donnez à cette zone un nom unique.', { ton: 'danger' });
        return;
      }
      zone.libelle = texte;
      planifierSauvegarde();
    });
    return el('div', { className: 'lv-row ph-zone-rang' }, [
      nom, champNombre(zone, 'min', 'Minimum'), el('span', { text: '°C à' }), champNombre(zone, 'max', 'Maximum'), el('span', { text: '°C' }),
      interrupteur(Boolean(zone.actif), `Zone active : ${zone.libelle}`, () => {
        if (zone.actif && zones.filter((z) => z.actif).length === 1) {
          notifierBureau('Gardez au moins une zone active.', { ton: 'danger' });
          return;
        }
        zone.actif = !zone.actif;
        planifierSauvegarde();
      }),
    ]);
  });
  if (zones.length < 6) {
    rangs.push(el('div', { className: 'lv-row' }, [el('button', {
      type: 'button', className: 'lv-link', text: 'Ajouter une zone',
      on: {
        click: () => {
          let n = zones.length + 1;
          while (zones.some((z) => z.libelle === `Zone ${n}`)) n += 1;
          donnees.zones = [...zones, { code: '', libelle: `Zone ${n}`, min: 2, max: 8, actif: true }];
          planifierSauvegarde();
        },
      },
    })]));
  }
  return [el('p', { className: 'lv-cap', text: 'ZONES DE TEMPÉRATURE' }), el('div', { className: 'lv-card' }, rangs)];
}

/** V1.7.0.3 — Contrôles, bacs surveillés et conservation d'une activité à zones. */
function construireControles() {
  const livraisons = protocolesAffiches().filter((p) => p.type !== 'chargement')
    .flatMap(({ code }) => donnees.protocoles[code].definition.etapes.flatMap((e) => e.actions ?? []));
  const rang = (libelle, cle, filtre, champ) => {
    const actions = livraisons.filter(filtre);
    if (!actions.length) return null;
    const actif = Boolean(actions[0][champ]);
    return el('div', { className: 'lv-row' }, [
      el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: libelle })]),
      interrupteur(actif, libelle, () => {
        for (const a of actions) a[champ] = !actif;
        controlesModifies[cle] = !actif;
        planifierSauvegarde();
      }),
    ]);
  };
  const zone = (a) => a.bloc === 'mesure' && a.zone;
  const surveille = (a) => a.bloc === 'remise_surveillee';
  const duree = (titre, valeur, choix, unite, surChoix) => el('button', {
    type: 'button', className: 'lv-row ph-duree',
    on: {
      click: () => openActionSheet({
        title: titre,
        build(body, close) {
          body.append(...choix.map((v) => el('button', {
            type: 'button', className: 'btn btn--secondary btn--block', text: `${v} ${unite}`,
            on: { click: () => { close(); surChoix(v); planifierSauvegarde(); } },
          })));
        },
      }),
    },
  }, [
    el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: titre })]),
    el('span', { className: 'lv-sub', text: `${valeur} ${unite}` }),
    iconeLv('chevron-droit', { taille: 12, couleur: '#8A8A8E', epaisseur: 2.6 }),
  ]);
  return [
    el('p', { className: 'lv-cap', text: 'CONTRÔLES OBLIGATOIRES' }),
    el('div', { className: 'lv-card' }, [
      rang('Température à chaque arrêt', 'temperature_arret', zone, 'obligatoire'),
      rang('Photo du thermomètre', 'photo_zone', zone, 'photo_obligatoire'),
      rang('Scellé de chaque bac', 'scelle_bac', (a) => a.bloc === 'scelles', 'obligatoire'),
      rang('Qualité du réceptionnaire', 'qualite_receptionnaire', (a) => a.code?.startsWith('qualite'), 'obligatoire'),
    ].filter(Boolean)),
    el('p', { className: 'lv-cap', text: 'BACS SURVEILLÉS' }),
    el('div', { className: 'lv-card' }, [
      rang('Deuxième confirmation', 'surveille_confirmation', surveille, 'confirmation'),
      rang('Signature séparée', 'surveille_signature', surveille, 'signature'),
    ].filter(Boolean)),
    el('p', { className: 'lv-cap', text: 'CONSERVATION DES PREUVES' }),
    el('div', { className: 'lv-card' }, [
      duree('Fiches et signalements', donnees.fiches_conservation_ans ?? 5, [5, 6, 8, 10], 'ans', (v) => { donnees.fiches_conservation_ans = v; }),
      duree('Photos', donnees.photos_conservation_j ?? 90, [30, 90, 180, 365], 'jours', (v) => { donnees.photos_conservation_j = v; }),
    ]),
    el('p', { className: 'lv-sub', text: 'Fixez ces durées avec votre pharmacien responsable.' }),
  ];
}

/** V1.7.0.5 — Écran EB5 : paramètres de l'activité collecte (détecté par le bloc `bordereau`). */
function construireCollecte() {
  const enl = actionsDuBloc('scan_unites').find((a) => a.mode === 'enlevement');
  const dep = actionsDuBloc('scan_unites').find((a) => a.mode === 'depot');
  const bord = actionsDuBloc('bordereau')[0];
  const photoEns = actionsDuBloc('photo').find((a) => a.code === 'photo_ensemble');

  const rang = (libelle, actif, onToggle) => el('div', { className: 'lv-row' }, [
    el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: libelle })]),
    interrupteur(Boolean(actif), libelle, () => {
      onToggle();
      planifierSauvegarde();
    }),
  ]);

  const motifs = Array.isArray(donnees.activite_def?.motifs_echec) ? donnees.activite_def.motifs_echec : [];
  const pucesMotifs = motifs
    .filter((m) => String(m.id) !== 'other' && String(m.label).toLowerCase() !== 'autre')
    .map((m) => el('button', {
      type: 'button',
      className: 'lv-chip co-chip en-motif-chip',
      attrs: { 'aria-label': `Retirer ${m.label}` },
      on: {
        click: () => {
          donnees.activite_def.motifs_echec = motifs.filter((x) => x !== m);
          planifierSauvegarde();
        },
      },
    }, [document.createTextNode(`${m.label} ×`)]));

  if (motifs.length < 10) {
    pucesMotifs.push(el('button', {
      type: 'button',
      className: 'lv-chip co-chip en-motif-ajout',
      text: '+ Ajouter',
      on: {
        click: async () => {
          const saisie = await demanderTexte({
            titre: 'Nouveau motif d’échec',
            label: 'Libellé (1 à 40 caractères)',
            placeholder: 'Ex. : Quai occupé',
            maxlength: 40,
            texteValider: 'Ajouter',
          });
          const propre = String(saisie ?? '').trim().slice(0, 40);
          if (!propre) return;
          if (motifs.some((x) => x.label.toLowerCase() === propre.toLowerCase())) {
            notifierBureau('Ce motif existe déjà.', { ton: 'danger' });
            return;
          }
          const sansAutre = motifs.filter((x) => x.id !== 'other' && x.label.toLowerCase() !== 'autre');
          donnees.activite_def.motifs_echec = [...sansAutre, { id: '', label: propre }, { id: 'other', label: 'Autre' }];
          planifierSauvegarde();
        },
      },
    }));
  }

  return [
    el('p', { className: 'lv-cap', text: 'À L’ENLÈVEMENT' }),
    el('div', { className: 'lv-card' }, [
      enl ? rang('Scan de chaque unité attendue', enl.scan_unites_attendues !== false, () => { enl.scan_unites_attendues = !(enl.scan_unites_attendues !== false); }) : null,
      enl ? rang('Unités imprévues acceptées', enl.imprevues !== false, () => { enl.imprevues = !(enl.imprevues !== false); }) : null,
      photoEns ? rang('Photo de l’ensemble', photoEns.obligatoire !== false, () => { photoEns.obligatoire = !(photoEns.obligatoire !== false); }) : null,
      el('div', { className: 'lv-row' }, [
        el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: 'Signature de l’expéditeur' })]),
        el('span', { className: 'lv-tag t-g', text: 'Toujours exigée' }),
      ]),
    ].filter(Boolean)),
    el('p', { className: 'lv-cap', text: 'AU RETOUR' }),
    el('div', { className: 'lv-card' }, [
      dep ? rang('Déchargement au dépôt obligatoire', dep.obligatoire !== false, () => { dep.obligatoire = !(dep.obligatoire !== false); }) : null,
      dep ? rang('Bureau prévenu si une unité manque', dep.prevenir_bureau !== false, () => { dep.prevenir_bureau = !(dep.prevenir_bureau !== false); }) : null,
    ].filter(Boolean)),
    el('p', { className: 'lv-cap', text: 'BORDEREAU' }),
    el('div', { className: 'lv-card' }, [
      bord ? rang('Envoyé par e-mail à l’expéditeur', bord.envoi_email !== false, () => { bord.envoi_email = !(bord.envoi_email !== false); }) : null,
      bord ? rang('Photos jointes au PDF', Boolean(bord.photos_pdf), () => { bord.photos_pdf = !bord.photos_pdf; }) : null,
    ].filter(Boolean)),
    el('p', { className: 'lv-cap', text: 'MOTIFS D’ÉCHEC' }),
    el('div', { className: 'en-motifs-wrap' }, pucesMotifs),
    carteConservation(),
  ];
}

function dessiner(root) {
  clear(root);

  const btnRetour = el('button', {
    type: 'button',
    className: 'lv-pill w sm',
    style: { padding: '0 10px', gap: '2px' },
    on: { click: () => setState({ screen: SCREENS.ACTIVITE }) },
  }, [
    iconeLv('chevron-gauche', { taille: 14, couleur: '#1C1C1E', epaisseur: 2.6 }),
    document.createTextNode('Type'),
  ]);

  const tb = el('div', { className: 'tb lv-tb' }, [
    btnRetour,
    el('h1', { style: { textAlign: 'center' }, text: 'Paramètres' }),
    tagEtatSave(),
  ]);

  if (!donnees) {
    root.append(tb, el('div', { className: 'win-body lv-body' }, [
      el('div', { className: 'lv-card' }, [
        el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Chargement des paramètres…' })]),
      ]),
    ]));
    return;
  }

  const corps = el('div', { className: 'win-body lv-body' });
  if (donnees.zones) {
    corps.append(...construireZones(), ...construireControles());
    root.append(tb, corps);
    return;
  }
  if (actionsDuBloc('reserves').length) {
    corps.append(...construireAttente(), ...construireContenants(), ...construireTypesReserve(), ...construireControlesPalettes(), carteConservation());
    root.append(tb, corps);
    return;
  }
  if (actionsDuBloc('bordereau').length) {
    corps.append(...construireCollecte());
    root.append(tb, corps);
    return;
  }
  const reglagesControle = actionsDuBloc('mesure').length > 0 || actionsDuBloc('compteur_liste').length > 0;
  // Les motifs d'écart du BL n'existent que pour les activités avec des produits.
  const motifs = donnees.activite_def?.modules?.produits !== false
    ? [el('p', { className: 'lv-cap', text: 'MOTIFS D’ÉCART DU BL' }), construireCarteMotifs()] : [];
  if (donnees.activite_def?.protocoles?.magasin === 'personnalise_magasin') {
    corps.append(
      el('p', { className: 'lv-cap', text: 'MON DÉROULÉ' }),
      el('div', { className: 'lv-card' }, [
        el('button', {
          type: 'button',
          className: 'lv-row',
          on: { click: () => setState({ screen: SCREENS.DEROULE }) },
        }, [
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'lv-ttl', text: 'Modifier mon déroulé' }),
            el('div', { className: 'lv-sub', text: 'Étapes, blocs, types de points et motifs d’échec se règlent dans Mon déroulé.' }),
          ]),
          iconeLv('chevron-droit', { taille: 12, couleur: '#8A8A8E', epaisseur: 2.6 }),
        ]),
      ]),
      ...motifs,
      carteConservation(),
    );
    root.append(tb, corps);
    return;
  }
  if (reglagesControle) corps.append(...construireSeuils(), ...construireContenants(), ...motifs, ...construireEtapesObligatoires());

  corps.append(
    el('p', { className: 'lv-cap', text: 'PROTOCOLE PAR TYPE DE POINT' }),
    el('div', { className: 'lv-card' }, protocolesAffiches()
      .filter((item) => item.type !== 'chargement')
      .map((item) => el('div', { className: 'lv-row' }, [
        el('span', { className: `lv-tag ${item.type === 'magasin' ? 't-k' : 't-n'}`, text: item.libelle }),
        el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: item.nom })]),
        el('span', { className: 'lv-sub', text: `${item.etapes} étapes` }),
      ]))),
  );

  for (const item of protocolesAffiches()) {
    const bloc = construireBlocProtocole(item);
    if (bloc) corps.append(...bloc);
  }

  if (!reglagesControle) corps.append(...motifs);
  corps.append(carteConservation());

  root.append(tb, corps);
}

export function renderParametresLivraison(root) {
  racineCourante = root;
  dessiner(root);

  if (!chargementEnCours) {
    chargementEnCours = true;
    void apiRequest('protocoles.parametres', {})
      .then((res) => {
        donnees = res;
        etatSave = 'ok';
        if (racineCourante && !racineCourante.hidden) dessiner(racineCourante);
      })
      .catch(() => {
        notifierBureau('Impossible de charger les paramètres de livraison.', { ton: 'danger' });
      })
      .finally(() => {
        chargementEnCours = false;
      });
  }
}
