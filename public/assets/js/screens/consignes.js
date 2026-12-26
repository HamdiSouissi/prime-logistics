// V1.7.0.2 — Écran « Consignes » du bureau : soldes par client, mouvements, correction, export.
import { apiRequest, getCsrfToken } from '../api.js';
import { barreTitre, notifierBureau } from '../liquid-glass.js';
import { SCREENS, getState, setState } from '../state.js';
import { estOuvert } from '../activite-config.js';
import { clear, el } from '../ui/dom.js';
import { enteteFeuille, fermerFeuille, iconeLv, ouvrirFeuille } from '../livraison/ui.js';

const VIDE = 'Aucun contenant chez vos clients. Les consignes apparaîtront après la première livraison.';

let racine = null;
let donnees = null;
let erreur = '';
let chargeLe = 0;
let recherche = '';
let aRelancerSeuls = false;
/** Client ouvert : { id, donnees, erreur } ; null pour la liste. */
let client = null;
/** Écran qui affiche la liste comme onglet « Supports » (palettes), à redessiner avec elle. */
let hote = null;

const supports = () => estOuvert('reserves') && estOuvert('consignes');

const sansAccents = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const enDate = (sql) => new Date(String(sql).replace(' ', 'T'));
const signe = (n) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;

/** « Fût 30 L » → « Fûts », pour les chiffres du haut et le résumé d'un client. */
function nomCourt(libelle) {
  const mot = String(libelle).trim().split(/\s+/)[0] ?? '';
  // « Europe 80 × 120 » reste « Europe ».
  return /[sx]$/i.test(mot) || supports() ? mot : `${mot}s`;
}

async function charger() {
  chargeLe = Date.now();
  try {
    donnees = await apiRequest('consignes.soldes', {});
    erreur = '';
  } catch (e) {
    erreur = e?.message ?? 'Impossible de charger les consignes.';
  }
  if (racine && !racine.hidden && !client) dessiner();
  hote?.();
}

/** Onglet « Supports » : la même liste, les mêmes soldes. */
export function vueSupports(redessiner) {
  hote = redessiner;
  if (Date.now() - chargeLe > 15000) void charger();
  return vueListe();
}

async function chargerClient(avant = null) {
  const demande = client;
  if (!demande) return;
  try {
    const reponse = await apiRequest('consignes.client', { lieu_id: demande.id, ...(avant ? { avant } : {}) });
    if (client !== demande) return;
    const anciens = avant ? demande.donnees?.mouvements ?? [] : [];
    demande.donnees = { ...reponse, mouvements: [...anciens, ...reponse.mouvements] };
    demande.erreur = '';
  } catch (e) {
    demande.erreur = e?.message ?? 'Impossible de charger ce client.';
  }
  if (racine && !racine.hidden && client === demande) dessiner();
}

function ouvrirClient(id) {
  client = { id, donnees: null, erreur: '' };
  dessiner();
  void chargerClient();
}

/** Ouvre les consignes d'un client (lien de la fiche d'un point). */
export function ouvrirConsignesClient(lieuId) {
  client = { id: lieuId, donnees: null, erreur: '' };
  setState({ screen: SCREENS.CONSIGNES });
  if (racine) dessiner();
  void chargerClient();
}

function chiffres(cases) {
  return el('div', { className: `lv-card co-carte co-chiffres c${cases.length}` }, cases.map(([libelle, valeur]) => el('div', {}, [
    el('small', { text: libelle }),
    el('b', { text: String(valeur) }),
  ])));
}

function message(texte) {
  return el('p', { className: 'lv-sub co-vide-bureau', attrs: { role: 'status' }, text: texte });
}

function dateReprise(c) {
  if (c.a_relancer) {
    const jours = Math.floor((Date.now() - enDate(c.derniere_reprise ?? c.premier_mouvement)) / 86400000);
    return supports() ? `Aucun retour depuis ${jours} j` : `Aucune reprise depuis ${jours} j`;
  }
  if (!c.derniere_reprise) return supports() ? 'Aucun retour' : 'Aucune reprise';
  if (supports() && enDate(c.derniere_reprise).toDateString() === new Date().toDateString()) return 'Rendu aujourd’hui';
  return `${supports() ? 'Rendu' : 'Repris'} le ${enDate(c.derniere_reprise).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`;
}

function ligneClient(c) {
  const ouvrir = () => (getState().screen === SCREENS.CONSIGNES ? ouvrirClient(c.lieu_id) : ouvrirConsignesClient(c.lieu_id));
  return el('button', { type: 'button', className: 'lv-row co-ligne-bureau', on: { click: ouvrir } }, [
    el('span', { className: 'lv-grow' }, [
      el('span', { className: 'co-nom', text: c.nom }),
      el('span', { className: 'co-ligne2', text: c.articles.map((a) => `${nomCourt(a.libelle)} ${a.solde}`).join(' · ') }),
    ]),
    el('span', { className: 'co-etat' }, [
      el('b', { className: 'ch-solde', text: String(c.total) }),
      el('span', { className: c.a_relancer ? 'ch-relance' : 'co-tournee', text: dateReprise(c) }),
    ]),
  ]);
}

async function exporter() {
  try {
    const csrf = getCsrfToken();
    const resp = await fetch('api/?action=consignes.export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PrimeLogistics', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
      body: '{}',
    });
    if (!resp.ok) throw new Error('Export indisponible.');
    const url = URL.createObjectURL(await resp.blob());
    const lien = el('a', { attrs: { href: url, download: 'consignes.xlsx' } });
    document.body.append(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    notifierBureau(e?.message ?? 'Export indisponible.', { ton: 'danger' });
  }
}

function vueListe() {
  if (!donnees) return { total: null, blocs: [message(erreur || 'Chargement…')], pied: null };
  if (!donnees.clients.length) return { total: 0, blocs: [message(erreur || VIDE)], pied: null };

  const trois = donnees.totaux.slice(0, 3);
  const autres = donnees.totaux.slice(3).reduce((n, t) => n + t.solde, 0);
  const cases = [[supports() ? 'Supports dus' : 'Total', donnees.total], ...trois.map((t) => [nomCourt(t.libelle), t.solde])];
  if (donnees.totaux.length > 3) cases.push(['Autres', autres]);

  if (!donnees.a_relancer) aRelancerSeuls = false;
  const relance = donnees.a_relancer ? el('div', { className: 'co-sans' }, [
    el('div', { className: 'lv-grow' }, [
      el('div', { className: 'co-sans__titre', text: `${donnees.a_relancer} client${donnees.a_relancer > 1 ? 's' : ''} à relancer` }),
      el('div', { className: 'co-sans__sous', text: supports() ? 'Aucun support rendu depuis plus de 30 jours' : 'Aucune reprise depuis plus de 30 jours' }),
    ]),
    el('button', {
      type: 'button',
      className: 'lv-pill w',
      text: aRelancerSeuls ? 'Tout voir' : 'Voir',
      attrs: { 'aria-pressed': String(aRelancerSeuls) },
      on: { click: () => { aRelancerSeuls = !aRelancerSeuls; if (getState().screen === SCREENS.CONSIGNES) dessiner(); else hote?.(); } },
    }),
  ]) : null;

  const champ = el('input', { attrs: { id: 'lg-consignes-search', type: 'search', placeholder: 'Rechercher un client', 'aria-label': 'Rechercher un client', value: recherche } });
  const zone = el('div', { className: 'co-zone' });
  const majListe = () => {
    clear(zone);
    const q = sansAccents(recherche.trim());
    const liste = donnees.clients.filter((c) => (!aRelancerSeuls || c.a_relancer) && (!q || sansAccents(c.nom).includes(q)));
    zone.append(liste.length ? el('div', { className: 'lv-card co-carte' }, liste.map(ligneClient)) : message('Aucun client trouvé.'));
  };
  champ.addEventListener('input', () => { recherche = champ.value; majListe(); });
  majListe();

  return {
    total: donnees.total,
    blocs: [
      erreur ? message(erreur) : null,
      chiffres(cases),
      relance,
      el('label', { className: 'co-recherche' }, [iconeLv('loupe', { taille: 16, couleur: '#6C6C70', epaisseur: 2.2 }), champ]),
      zone,
    ],
    pied: el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill w', text: 'Exporter en Excel', on: { click: () => void exporter() } }),
    ]),
  };
}

function ligneMouvement(m) {
  const date = enDate(m.fait_le).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const correction = m.source === 'correction';
  const qui = correction
    ? ['Correction', m.auteur_nom || 'bureau']
    : [m.tournee_nom, m.auteur_nom];
  return el('div', { className: 'lv-row ch-mouvement' }, [
    el('span', { className: 'lv-grow' }, [
      el('span', { className: 'co-nom', text: date.charAt(0).toLocaleUpperCase('fr-FR') + date.slice(1) }),
      el('span', { className: 'co-ligne2', text: qui.filter(Boolean).join(' · ') }),
    ]),
    el('span', { className: 'ch-mouvement__qte' }, m.lignes.map((l) => el('span', {}, [
      document.createTextNode(`${nomCourt(l.libelle)} `),
      el('b', {
        text: correction
          ? signe(l.correction)
          : [l.livre ? `+${l.livre}` : '', l.repris ? `−${l.repris}` : ''].filter(Boolean).join(' '),
      }),
      l.note ? el('small', { text: l.note }) : null,
    ]))),
  ]);
}

function ouvrirCorrection() {
  const d = client.donnees;
  const soldes = new Map(d.soldes.map((s) => [s.code, s.solde]));
  const articles = new Map(d.articles.filter((a) => a.actif).map((a) => [a.code, a.libelle]));
  for (const s of d.soldes) if (s.solde !== 0) articles.set(s.code, s.libelle);
  if (!articles.size) {
    notifierBureau('Aucun contenant à corriger.', { ton: 'danger' });
    return;
  }
  let feuille = null;
  const choix = el('select', { attrs: { id: 'ch-corr-code' } },
    [...articles].map(([code, libelle]) => el('option', { text: libelle, attrs: { value: code } })));
  const solde = el('input', { attrs: { id: 'ch-corr-solde', type: 'number', step: '1', inputmode: 'numeric' } });
  const note = el('textarea', { attrs: { id: 'ch-corr-note', maxlength: '200', rows: '2' } });
  const majSolde = () => { solde.value = String(soldes.get(choix.value) ?? 0); };
  choix.addEventListener('change', majSolde);
  majSolde();
  const erreurZone = el('p', { className: 'ch-erreur', attrs: { role: 'alert' } });
  const champ = (libelle, controle) => el('label', { className: 'ch-champ' }, [el('span', { text: libelle }), controle]);
  const bouton = el('button', { type: 'button', className: 'lv-pill k', text: 'Enregistrer' });
  bouton.addEventListener('click', async () => {
    const valeur = Number(solde.value);
    if (solde.value.trim() === '' || !Number.isInteger(valeur)) { erreurZone.textContent = 'Indiquez le nouveau solde, en nombre entier.'; return; }
    if (!note.value.trim()) { erreurZone.textContent = 'Écrivez la raison de la correction.'; return; }
    bouton.disabled = true;
    try {
      await apiRequest('consignes.corriger', { lieu_id: client.id, article_code: choix.value, solde: valeur, note: note.value.trim() });
      fermerFeuille(feuille);
      notifierBureau('Solde corrigé.', { ton: 'success' });
      chargeLe = 0;
      donnees = null;
      await chargerClient();
    } catch (e) {
      erreurZone.textContent = e?.message ?? 'Correction impossible.';
      bouton.disabled = false;
    }
  });
  feuille = ouvrirFeuille([
    enteteFeuille('Corriger le solde', { fermer: () => fermerFeuille(feuille) }),
    el('div', { className: 'lv-body' }, [champ('Contenant', choix), champ('Nouveau solde', solde), champ('Note (obligatoire)', note), erreurZone]),
    el('div', { className: 'lv-foot' }, [bouton]),
  ], { label: 'Corriger le solde', fermable: true });
  feuille.sheet.classList.add('co-modale');
}

function vueClient() {
  const retour = el('button', {
    type: 'button',
    className: 'ch-retour',
    on: {
      click: async () => {
        client = null;
        if (supports()) { (await import('./colis.js')).ouvrirSupports(); return; }
        dessiner();
        void charger();
      },
    },
  }, [iconeLv('chevron-gauche', { taille: 16, couleur: '#0A5CC2' }), el('span', { text: supports() ? 'Supports' : 'Consignes' })]);
  const d = client.donnees;
  if (!d) return { blocs: [retour, message(client.erreur || 'Chargement…')], pied: null };

  const presents = d.soldes.filter((s) => s.solde !== 0);
  const dernier = d.mouvements[d.mouvements.length - 1];
  return {
    blocs: [
      retour,
      client.erreur ? message(client.erreur) : null,
      presents.length ? el('div', { className: 'lv-card co-carte ch-soldes' }, presents.map((s) => el('div', {}, [
        el('small', { text: s.libelle }),
        el('b', { text: String(s.solde) }),
      ]))) : message('Aucun contenant chez ce client.'),
      el('div', { className: 'lv-cap' }, [el('span', { text: 'MOUVEMENTS' }), el('span', { text: 'Livrés / repris' })]),
      d.mouvements.length
        ? el('div', { className: 'lv-card co-carte' }, d.mouvements.map(ligneMouvement))
        : message('Aucun mouvement.'),
      d.suite && dernier ? el('button', { type: 'button', className: 'lv-pill w', text: 'Afficher plus', on: { click: () => void chargerClient(dernier.fait_le) } }) : null,
      el('p', { className: 'lv-sub', text: 'Le solde se met à jour à la fin de chaque livraison.' }),
    ],
    pied: el('div', { className: 'lv-foot' }, [
      el('button', { type: 'button', className: 'lv-pill k', text: 'Corriger le solde', on: { click: ouvrirCorrection } }),
    ]),
  };
}

function dessiner() {
  if (!racine) return;
  const champFocus = document.activeElement?.id === 'lg-consignes-search';
  clear(racine);
  const vue = client ? vueClient() : vueListe();
  const barre = barreTitre({ titre: client ? client.donnees?.lieu?.nom ?? 'Consignes' : 'Consignes' });
  if (!client && vue.total !== null) barre.querySelector('.tb-title')?.append(el('span', { className: 'lv-tag t-n co-compte', text: String(vue.total) }));
  racine.append(barre, el('div', { className: 'win-body lv-body co-corps' }, vue.blocs.filter(Boolean)), ...(vue.pied ? [vue.pied] : []));
  if (champFocus) racine.querySelector('#lg-consignes-search')?.focus();
}

export function renderConsignes(root) {
  racine = root;
  // Palettes : la liste vit dans l'onglet « Supports » ; cet écran ne sert qu'au détail d'un client.
  dessiner();
  if (!client && Date.now() - chargeLe > 15000 && getState().screen === SCREENS.CONSIGNES) void charger();
}

/** On quitte l'écran : la prochaine ouverture repart de la liste. */
export function quitterConsignes() {
  if (!client || getState().screen === SCREENS.CONSIGNES) return;
  client = null;
}
