// V1.4 — Écran administrateur « Paramètres de livraison ».
import { clear, el } from '../ui/dom.js';
import { apiRequest } from '../api.js';
import { getConfigLivraison, setConfigLivraison } from '../auth.js';
import { notifierBureau } from '../liquid-glass.js';
import { iconeLv } from '../livraison/ui.js';
import { openActionSheet } from '../ui/action-sheet.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { SCREENS, setState } from '../state.js';

const BLOCS_MODIFIABLES = new Set(['photo', 'compteur_par_point', 'saisie_produits', 'liste_bl_modifiable']);

let donnees = null;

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
    });
    if (res?.protocoles) {
      donnees.protocoles = res.protocoles;
    }
    if (Array.isArray(res?.motifs_bl)) donnees.motifs_bl = res.motifs_bl;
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
      });
    }
    etatSave = 'ok';
  } catch {
    etatSave = 'error';
    notifierBureau('Impossible d’enregistrer les paramètres.', { ton: 'danger' });
  }
  if (racineCourante && !racineCourante.hidden) dessiner(racineCourante);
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

  for (const motif of motifs) {
    const estAutre = motif === 'Autre';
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

  const corps = el('div', { className: 'win-body lv-body' }, [
    el('p', { className: 'lv-cap', text: 'PROTOCOLE PAR TYPE DE POINT' }),
    el('div', { className: 'lv-card' }, protocolesAffiches()
      .filter((item) => item.type !== 'chargement')
      .map((item) => el('div', { className: 'lv-row' }, [
        el('span', { className: `lv-tag ${item.type === 'magasin' ? 't-k' : 't-n'}`, text: item.libelle }),
        el('div', { className: 'lv-grow' }, [el('div', { className: 'lv-ttl', text: item.nom })]),
        el('span', { className: 'lv-sub', text: `${item.etapes} étapes` }),
      ]))),
  ]);

  for (const item of protocolesAffiches()) {
    const bloc = construireBlocProtocole(item);
    if (bloc) corps.append(...bloc);
  }

  // Les motifs d'écart du BL n'existent que pour les activités avec des produits.
  if (donnees.activite_def?.modules?.produits !== false) {
    corps.append(el('p', { className: 'lv-cap', text: 'MOTIFS D’ÉCART DU BL' }), construireCarteMotifs());
  }
  corps.append(
    el('div', { className: 'lv-card' }, [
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
    ]),
  );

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
