// V1.7.0.1 — Écran « Colis » du bureau : colis d'un jour, ajout, replanification.
import { apiRequest } from '../api.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { SCREENS, getState, setState } from '../state.js';
import { clear, el } from '../ui/dom.js';
import { dateLocaleIso } from '../ui/format.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { enteteFeuille, fermerFeuille, iconeLv, ouvrirFeuille } from '../livraison/ui.js';
import { ouvrirScanner } from '../livraison/scan.js';
import { LIBELLES_STATUT } from '../livraison/unites.js';
import { libelleTypePoint } from '../activite-config.js';

const FILTRES = [
  ['', 'Tous'], ['attendu', 'À charger'], ['charge', 'Chargés'], ['livre', 'Remis'],
  ['ramener', 'À ramener'], ['manquant', 'Manquants'],
];
const A_RAMENER = ['retour', 'refuse', 'avarie'];

let racine = null;
let jour = dateLocaleIso(new Date());
let donnees = null;
let erreur = '';
let chargeLe = 0;
let recherche = '';
let filtre = '';
const aReplanifier = new Set();

function demain() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return dateLocaleIso(d);
}

function notifier(message, ton = 'success') {
  notifierBureau(message, { ton });
}

function sansAccents(texte) {
  return String(texte ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

async function charger() {
  chargeLe = Date.now();
  const demande = jour;
  try {
    const reponse = await apiRequest('unites.liste', { date: demande });
    if (demande !== jour) return;
    donnees = reponse;
    erreur = '';
  } catch (e) {
    donnees = null;
    erreur = e?.message ?? 'Impossible de charger les colis.';
  }
  if (racine && !racine.hidden) dessiner();
}

/** Ouvre l'écran Colis, à une date donnée (après un import par exemple). */
export function ouvrirColis(date = null) {
  if (date) jour = date;
  donnees = null;
  chargeLe = 0;
  setState({ screen: SCREENS.COLIS });
  if (racine) { dessiner(); void charger(); }
}

function changerJour(date) {
  jour = date;
  donnees = null;
  dessiner();
  void charger();
}

function statutColis(unite) {
  const etat = LIBELLES_STATUT[unite.statut] ?? LIBELLES_STATUT.attendu;
  return el('span', { className: `lv-tag ${etat.ton}`, text: etat.texte });
}

function correspond(unite) {
  if (filtre === 'ramener' ? !A_RAMENER.includes(unite.statut) : (filtre && unite.statut !== filtre)) return false;
  const q = sansAccents(recherche.trim());
  if (!q) return true;
  return sansAccents(`${unite.code} ${unite.point?.nom ?? ''} ${unite.point?.adresse ?? ''}`).includes(q);
}

async function ouvrirColisChoisi(unite) {
  if (unite.arret_id && unite.statut !== 'attendu' && unite.statut !== 'charge') {
    const { ouvrirFicheLivraison } = await import('../livraison/fiche.js');
    void ouvrirFicheLivraison({ arretId: unite.arret_id });
    return;
  }
  if (unite.statut !== 'attendu') {
    notifier('Ce colis est déjà chargé : il ne peut plus être modifié.', 'danger');
    return;
  }
  void ouvrirFeuilleAjout(unite);
}

function ligneColis(unite) {
  const point = unite.point;
  const detail = [unite.tournee_nom, unite.chauffeur_nom].filter(Boolean).join(' · ');
  return el('button', {
    type: 'button',
    className: 'lv-row',
    style: { width: '100%', border: '0', background: 'transparent', textAlign: 'left', cursor: 'pointer' },
    on: { click: () => void ouvrirColisChoisi(unite) },
  }, [
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'lv-mono', text: unite.code }),
      el('div', { className: 'lv-ttl', style: { fontWeight: '500' }, text: point?.nom || point?.adresse || 'Point supprimé' }),
      el('div', { className: 'lv-sub', text: point?.adresse ?? '' }),
    ]),
    detail
      ? el('span', { className: 'lv-sub', text: detail })
      : el('span', { className: 'lv-tag t-o', text: 'Non affecté' }),
    statutColis(unite),
  ]);
}

async function creerTournees() {
  const ids = donnees?.points_non_affectes ?? [];
  const { preparerRepartition } = await import('./repartition.js');
  preparerRepartition(jour, ids.slice(0, 99));
  setState({ screen: SCREENS.REPARTITION });
  if (ids.length > 99) notifierBureau(`99 points sur ${ids.length} sélectionnés. Relancez pour les suivants.`, { ton: 'danger' });
}

function sectionReplanifier() {
  const liste = donnees?.a_replanifier ?? [];
  if (liste.length === 0) return [];
  const ids = new Set(liste.map((u) => u.id));
  for (const id of aReplanifier) if (!ids.has(id)) aReplanifier.delete(id);
  const champDate = el('input', { attrs: { type: 'date', value: demain(), min: dateLocaleIso(new Date()), 'aria-label': 'Nouvelle date' } });
  const bouton = el('button', {
    type: 'button',
    className: `lv-pill sm ${aReplanifier.size ? 'k' : 'off'}`,
    text: 'Replanifier',
    on: {
      click: async () => {
        if (aReplanifier.size === 0) return;
        try {
          const r = await apiRequest('unites.replanifier', { ids: [...aReplanifier].slice(0, 200), date: champDate.value });
          notifier(`${r.crees} colis replanifié${r.crees > 1 ? 's' : ''}${r.refus?.length ? ` · ${r.refus.length} refusé${r.refus.length > 1 ? 's' : ''}` : ''}`);
          aReplanifier.clear();
          await charger();
        } catch (e) {
          notifier(e?.message ?? 'Replanification impossible.', 'danger');
        }
      },
    },
  });
  return [
    el('div', { className: 'lv-cap' }, [el('span', { text: 'À REPLANIFIER' }), el('span', { text: String(liste.length) })]),
    el('div', { className: 'lv-card', style: { overflow: 'hidden' } }, liste.map((unite) => {
      const case_ = el('input', { attrs: { type: 'checkbox', 'aria-label': `Choisir le colis ${unite.code}` } });
      case_.checked = aReplanifier.has(unite.id);
      case_.addEventListener('change', () => {
        if (case_.checked) aReplanifier.add(unite.id); else aReplanifier.delete(unite.id);
        bouton.className = `lv-pill sm ${aReplanifier.size ? 'k' : 'off'}`;
      });
      return el('label', { className: 'lv-row' }, [
        case_,
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'lv-mono', text: unite.code }),
          el('div', { className: 'lv-sub', text: `${unite.point?.nom ?? ''} · ${unite.date.split('-').reverse().join('/')}` }),
        ]),
        statutColis(unite),
      ]);
    })),
    el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, [
      el('label', { className: 'lv-field' }, [champDate]),
      bouton,
    ]),
  ];
}

/** Ajout ou correction d'un colis (point existant ou nouveau point). */
async function ouvrirFeuilleAjout(unite = null) {
  let lieux = [];
  try {
    const data = await apiRequest('places.list', {});
    lieux = (data.places ?? []).filter((p) => !p.archive);
  } catch (e) {
    notifier(e?.message ?? 'Points indisponibles.', 'danger');
    return;
  }
  const nomLieu = (p) => [p.nom || p.label, p.adresse ?? p.secondary].filter(Boolean).join(' · ');
  let entree = null;
  let nouveau = false;
  const champ = (attrs) => el('input', { attrs: { type: 'text', ...attrs } });
  const code = champ({ maxlength: '64', 'aria-label': 'Code du colis', placeholder: 'Code du colis (généré si vide)' });
  code.value = unite?.code ?? '';
  const contenu = champ({ maxlength: '160', 'aria-label': 'Contenu', placeholder: 'Contenu (facultatif)' });
  contenu.value = unite?.libelle ?? '';
  const poids = champ({ inputmode: 'decimal', 'aria-label': 'Poids en kilos', placeholder: 'Poids en kg (facultatif)' });
  poids.value = unite?.poids_g != null ? String(unite.poids_g / 1000).replace('.', ',') : '';
  const choixLieu = el('select', { className: 'pt-select', attrs: { 'aria-label': 'Point de livraison' } }, [
    el('option', { attrs: { value: '' }, text: 'Choisir un point…' }),
    ...lieux.map((p) => el('option', { attrs: { value: p.id }, text: nomLieu(p) })),
  ]);
  choixLieu.value = unite?.lieu_id ?? '';
  const nom = champ({ maxlength: '120', 'aria-label': 'Nom du destinataire', placeholder: 'Nom du destinataire' });
  const adresse = champ({ maxlength: '200', 'aria-label': 'Adresse complète', placeholder: 'Numéro, rue, code postal, ville' });
  const type = el('select', { className: 'pt-select', attrs: { 'aria-label': 'Type de point' } }, ['boutique', 'magasin'].map((t) => (
    el('option', { attrs: { value: t }, text: libelleTypePoint(t) })
  )));
  const zoneNouveau = el('div', { style: { display: 'none', flexDirection: 'column', gap: '8px' } }, [
    el('label', { className: 'lv-field' }, [nom]),
    el('label', { className: 'lv-field' }, [adresse]),
    type,
  ]);
  const messageErreur = el('p', { className: 'lv-sub', style: { color: '#A4262C', fontWeight: '600' } });
  const bascule = el('button', {
    type: 'button',
    className: 'lv-scan__lien',
    text: 'Nouveau point',
    on: {
      click: () => {
        nouveau = !nouveau;
        zoneNouveau.style.display = nouveau ? 'flex' : 'none';
        choixLieu.style.display = nouveau ? 'none' : '';
        bascule.textContent = nouveau ? 'Point existant' : 'Nouveau point';
      },
    },
  });

  const enregistrer = async () => {
    messageErreur.textContent = '';
    const kg = Number(poids.value.trim().replace(',', '.'));
    const colis = {
      code: code.value.trim(),
      libelle: contenu.value.trim(),
      poids_g: poids.value.trim() && Number.isFinite(kg) ? Math.round(kg * 1000) : null,
    };
    try {
      if (nouveau) {
        if (!nom.value.trim() || !adresse.value.trim()) throw new Error('Saisissez le nom et l’adresse.');
        const data = await apiRequest('import.localiser', { lignes: [{ cle: '0', adresse: adresse.value.trim(), lat: null, lng: null }] });
        const reponse = data.lignes?.[0];
        if (reponse?.statut !== 'trouvee' || !reponse.position) throw new Error('Adresse introuvable : précisez le numéro et le code postal.');
        const bilan = await apiRequest('places.import', {
          date_colis: jour,
          lignes: [{
            nom: nom.value.trim(), adresse: reponse.position.adresse, type: type.value,
            lat: Number(reponse.position.lat), lng: Number(reponse.position.lng), colis: [colis],
          }],
        });
        if (bilan.colis_doublons?.length) throw new Error('Ce code existe déjà ce jour-là.');
        if (bilan.colis_sans_point?.length) throw new Error('Ce point est archivé.');
      } else {
        if (!choixLieu.value) throw new Error('Choisissez un point de livraison.');
        await apiRequest('unites.save', { ...colis, id: unite?.id ?? null, date: unite?.date ?? jour, lieu_id: choixLieu.value });
      }
      fermerFeuille(entree);
      notifier(unite ? 'Colis modifié' : 'Colis ajouté');
      await charger();
    } catch (e) {
      messageErreur.textContent = e?.message ?? 'Enregistrement impossible.';
    }
  };

  const scanner = el('button', {
    type: 'button',
    className: 'lv-sq',
    attrs: { 'aria-label': 'Scanner un code' },
    on: {
      click: async () => {
        const lu = await ouvrirScanner({ verifierCatalogue: false });
        if (lu) code.value = lu;
      },
    },
  }, [iconeLv('scanner', { taille: 22, couleur: '#fff', epaisseur: 2 })]);

  const corps = el('div', { className: 'lv-body' }, [
    el('div', { style: { display: 'flex', gap: '8px' } }, [el('label', { className: 'lv-field lv-grow' }, [code]), scanner]),
    el('button', {
      type: 'button',
      className: 'lv-scan__lien',
      text: 'Générer un code',
      // Un code vide est généré par le serveur, au format PL-AAMMJJ-0001.
      on: { click: () => { code.value = ''; code.placeholder = `Code généré : PL-${jour.slice(2).replaceAll('-', '')}-…`; } },
    }),
    choixLieu,
    zoneNouveau,
    unite ? null : bascule,
    el('label', { className: 'lv-field' }, [contenu]),
    el('label', { className: 'lv-field' }, [poids]),
    messageErreur,
  ]);
  const pied = el('div', { className: 'lv-foot' }, [
    unite ? el('button', {
      type: 'button',
      className: 'lv-pill w red',
      text: 'Supprimer',
      on: {
        click: () => ouvrirAlerte({
          titre: 'Supprimer ce colis ?',
          message: unite.code,
          boutons: [
            { libelle: 'Annuler', role: 'cancel' },
            {
              libelle: 'Supprimer',
              role: 'destructive',
              onClick: async () => {
                await apiRequest('unites.supprimer', { ids: [unite.id] }).catch((e) => notifier(e?.message ?? 'Suppression impossible.', 'danger'));
                fermerFeuille(entree);
                await charger();
              },
            },
          ],
        }),
      },
    }) : null,
    el('button', { type: 'button', className: 'lv-pill k', text: 'Enregistrer', on: { click: () => void enregistrer() } }),
  ]);
  const titre = unite ? 'Modifier le colis' : 'Ajouter un colis';
  entree = ouvrirFeuille([enteteFeuille(titre, { fermer: () => fermerFeuille(entree) }), corps, pied], { label: titre, fermable: true });
}

export function ouvrirAjoutColis() {
  void ouvrirFeuilleAjout(null);
}

function dessiner() {
  if (!racine) return;
  const champFocus = document.activeElement?.id === 'lg-colis-search';
  clear(racine);

  const champJour = el('input', { className: 'pt-select', attrs: { type: 'date', value: jour, 'aria-label': 'Jour' } });
  champJour.addEventListener('change', () => { if (champJour.value) changerJour(champJour.value); });
  const barre = barreTitre({
    titre: 'Colis',
    droite: el('div', { style: { display: 'flex', gap: '8px', marginLeft: 'auto', alignItems: 'center' } }, [
      champJour,
      el('button', {
        type: 'button',
        className: 'lv-pill w sm',
        text: 'Importer',
        on: { click: () => void import('../import-actions.js').then((m) => m.pickImportFile()) },
      }),
      el('button', { type: 'button', className: 'lv-pill k sm', text: '+ Ajouter', on: { click: ouvrirAjoutColis } }),
    ]),
  });

  const totaux = donnees?.totaux ?? {};
  const chiffres = [
    ['Attendus', donnees?.total ?? 0],
    ['Remis', totaux.livre ?? 0],
    ['À ramener', A_RAMENER.reduce((n, s) => n + (totaux[s] ?? 0), 0)],
    ['Manquants', totaux.manquant ?? 0],
  ];
  const champRecherche = el('input', {
    attrs: { id: 'lg-colis-search', type: 'search', placeholder: 'Code, destinataire, adresse', 'aria-label': 'Rechercher un colis', value: recherche },
  });
  const zoneListe = el('div', {});
  const majListe = () => {
    clear(zoneListe);
    if (erreur) {
      zoneListe.append(el('p', { className: 'lv-sub', text: erreur }));
      return;
    }
    if (!donnees) {
      zoneListe.append(el('p', { className: 'lv-sub', text: 'Chargement…' }));
      return;
    }
    const liste = donnees.unites.filter(correspond);
    if (liste.length === 0) {
      zoneListe.append(el('div', { className: 'lv-card' }, [el('div', { className: 'lv-row', style: { justifyContent: 'center' } }, [
        el('span', {
          className: 'lv-sub',
          text: donnees.total === 0 ? 'Aucun colis ce jour-là. Importez votre fichier ou ajoutez un colis.' : 'Aucun colis trouvé.',
        }),
      ])]));
      return;
    }
    zoneListe.append(el('div', { className: 'lv-card', style: { overflow: 'hidden' } }, liste.map(ligneColis)));
  };
  champRecherche.addEventListener('input', () => { recherche = champRecherche.value; majListe(); });

  const corps = el('div', { className: 'win-body lv-body' }, [
    el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' } }, chiffres.map(([libelle, valeur]) => (
      el('div', { className: 'lv-card', style: { padding: '10px 12px' } }, [
        el('div', { className: 'lv-sub', text: libelle }),
        el('div', { style: { fontSize: '24px', fontWeight: '700' }, text: String(valeur) }),
      ])
    ))),
    jour >= dateLocaleIso(new Date()) && donnees?.points_non_affectes?.length
      ? el('button', { type: 'button', className: 'lv-pill k', style: { flex: 'none' }, text: 'Créer les tournées', on: { click: () => void creerTournees() } })
      : null,
    el('label', { className: 'lv-field' }, [iconeLv('loupe', { taille: 16, couleur: '#6C6C70', epaisseur: 2.2 }), champRecherche]),
    el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, FILTRES.map(([cle, libelle]) => el('button', {
      type: 'button',
      className: `lv-chip${filtre === cle ? ' sel' : ''}`,
      text: libelle,
      on: { click: () => { filtre = cle; dessiner(); } },
    }))),
    zoneListe,
    ...sectionReplanifier(),
  ]);

  majListe();
  racine.append(barre, corps);
  if (champFocus) champRecherche.focus();
}

export function renderColis(root) {
  racine = root;
  dessiner();
  if (Date.now() - chargeLe > 15000 && getState().screen === SCREENS.COLIS) void charger();
}
