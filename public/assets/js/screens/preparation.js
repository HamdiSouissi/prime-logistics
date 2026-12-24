// V1.4 — Écran « Préparation » et feuille « Préparer le point » (rôle Préparateur, admin, dispatcher).
import { clear, el, icon } from '../ui/dom.js';
import { sectionTitle, sheetHeader } from '../ui/clarte.js';
import { createStats } from '../ui/stats.js';
import { initSheet } from '../ui/sheet.js';
import { apiRequest, formaterErreurApi } from '../api.js';
import { getEntreprise } from '../auth.js';
import { couleurTournee, nomCourt, prenomDe } from '../bureau-format.js';
import { show } from '../ui/island.js';
import { ouvrirAlerte } from '../ui/lg-alert.js';
import { getState, updateQuietly } from '../state.js';
import { renderMap } from '../map.js';
import {
  badgeNumero, compteur, enteteFeuille, fermerFeuille, formaterCode, formaterHeure,
  iconeLv, ouvrirFeuille,
} from '../livraison/ui.js';
import { ouvrirScanner } from '../livraison/scan.js';
import { ouvrirNouveauProduit, rechercherProduits, trouverParCode } from '../livraison/produits.js';
import { etatModule, titreUnite, uniteActivite } from '../activite-config.js';


// Pont vers IndexedDB (branché au Lot 9 par stockage.js).
let pontBrouillon = null;
let brouillonMemoire = null;

export function brancherBrouillonPreparation(pont) {
  pontBrouillon = pont;
}

async function lireBrouillon() {
  if (pontBrouillon?.lire) {
    try {
      brouillonMemoire = await pontBrouillon.lire();
    } catch {
      // repli mémoire
    }
  }
  return brouillonMemoire;
}

async function ecrireBrouillon(val) {
  brouillonMemoire = val;
  if (pontBrouillon?.ecrire) {
    try {
      await pontBrouillon.ecrire(val);
    } catch {
      // repli mémoire
    }
  }
}

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseIso(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function ajouterJours(iso, delta) {
  const d = parseIso(iso);
  d.setDate(d.getDate() + delta);
  return isoDate(d);
}

function lundiDe(iso) {
  const d = parseIso(iso);
  const day = d.getDay(); // 0=dim, 1=lun
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return isoDate(d);
}

function numeroSemaineIso(iso) {
  const d = parseIso(iso);
  const target = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
}

function jourParDefaut() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return isoDate(d);
}

function formaterDateLongueMaj(iso) {
  const txt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(parseIso(iso));
  return txt.toUpperCase();
}

function formaterDateCourte(iso) {
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(parseIso(iso));
}

function formaterJourMois(iso) {
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(parseIso(iso)).replace('.', '');
}

let dateSelectionnee = jourParDefaut();
let lundiCourant = lundiDe(dateSelectionnee);
let semaineData = null; // { lundi, jours }
let cleDepliee = null;
let chargement = false;
let racineCourante = null;

function majCarteTourneeDepliee() {
  const jour = (semaineData?.jours || []).find((j) => j.date === dateSelectionnee);
  const tournee = cleDepliee && jour ? (jour.tournees || []).find((t) => t.cle === cleDepliee) : null;
  const depotEnt = getEntreprise()?.reglages;
  const depot = Number.isFinite(depotEnt?.depotLat) && Number.isFinite(depotEnt?.depotLng)
    ? { label: depotEnt.depotLabel ?? 'Dépôt', lat: depotEnt.depotLat, lng: depotEnt.depotLng }
    : getState().depot;

  if (!tournee || !Array.isArray(tournee.points)) {
    updateQuietly({ mapPreview: depot ? { depot, stops: [] } : null });
    renderMap(getState());
    return;
  }

  const stops = tournee.points
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .map((p, idx) => ({
      id: p.lieu_id,
      order: idx + 1,
      label: p.nom,
      nom: p.nom,
      lat: p.lat,
      lng: p.lng,
      type: p.type,
    }));
  updateQuietly({ mapPreview: { depot, stops } });
  renderMap(getState());
}

async function chargerSemaine(lundi) {
  chargement = true;
  if (racineCourante && !racineCourante.hidden) await dessiner(racineCourante);
  try {
    const res = await apiRequest('preparation.semaine', { date: lundi });
    semaineData = res;
  } catch (err) {
    show({ icon: 'warning', title: formaterErreurApi(err, 'Chargement impossible.'), duration: 3000 });
  } finally {
    chargement = false;
    majCarteTourneeDepliee();
    if (racineCourante && !racineCourante.hidden) await dessiner(racineCourante);
  }
}

async function ouvrirFeuillePreparerPoint({ cle, lieuId, date, brouillonInitial = null }) {
  let detail;
  try {
    detail = await apiRequest('preparation.point', { cle, lieu_id: lieuId, date });
  } catch (err) {
    show({ icon: 'warning', title: formaterErreurApi(err, 'Impossible d’ouvrir le point.'), duration: 3000 });
    return;
  }

  const point = detail.point;
  const tournee = detail.tournee;
  const verrouillee = Boolean(detail.verrouillee);
  const motifVerrou = detail.motif_verrou ?? (verrouillee ? 'demarree' : null);
  const prep = detail.preparation;
  const derniere = detail.derniere;

  let lignes = brouillonInitial
    ? brouillonInitial.lignes.map((l) => ({ ...l }))
    : (prep?.lignes || []).map((l) => ({ ...l }));
  let cagettes = brouillonInitial
    ? (brouillonInitial.cagettes ?? null)
    : (prep?.cagettes ?? null);
  let modifie = Boolean(brouillonInitial);
  let rechercheProd = '';
  let entree = null;
  let enValidation = false;

  const sauvegarderBrouillon = () => {
    if (verrouillee) return;
    if (!modifie) return;
    void ecrireBrouillon({
      cle,
      lieu_id: lieuId,
      date,
      lignes: lignes.map((l) => ({ ...l })),
      cagettes,
    });
  };

  const corps = el('div', { className: 'lv-body' });
  const pied = el('div', { className: 'lv-foot' });

  const tenterFermer = () => {
    if (verrouillee || !modifie) {
      fermerFeuille(entree);
      return;
    }
    ouvrirAlerte({
      icone: 'warning',
      titre: 'Abandonner cette préparation ?',
      boutons: [
        { libelle: 'Continuer', role: 'cancel' },
        {
          libelle: 'Abandonner',
          role: 'destructive',
          onClick: async () => {
            await ecrireBrouillon(null);
            fermerFeuille(entree);
            if (racineCourante && !racineCourante.hidden) await dessiner(racineCourante);
          },
        },
      ],
    });
  };

  const ajouterProduitAuBl = (prod) => {
    if (verrouillee) return;
    const existant = lignes.find((l) => (
      (prod.id && l.produit_id && l.produit_id === prod.id)
      || (prod.code_barres && l.code_barres && l.code_barres === prod.code_barres)
    ));
    if (existant) {
      existant.quantite = Math.min(999, Number(existant.quantite || 0) + 1);
    } else {
      lignes.push({
        produit_id: prod.id || null,
        code_barres: prod.code_barres || null,
        libelle: prod.libelle,
        quantite: 1,
      });
    }
    modifie = true;
    rechercheProd = '';
    sauvegarderBrouillon();
    dessinerFeuille();
  };

  const dessinerFeuille = () => {
    clear(corps);
    clear(pied);

    // 1. En-tête du point
    const metaSous = `${tournee.nom} · arrêt ${tournee.position} · ${formaterDateCourte(date)}`;
    const infoPrep = prep?.prepare_par
      ? el('div', {
        className: 'lv-sub',
        style: { fontSize: '12px' },
        text: `Préparé par ${prenomDe(prep.prepare_par)} à ${formaterHeure(prep.prepare_le)}`,
      })
      : null;

    corps.append(el('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', padding: '0 4px' } }, [
      badgeNumero(point, 'prep'),
      el('div', { className: 'lv-grow' }, [
        el('div', { className: 'lv-ttl', style: { fontSize: '18px', fontWeight: '700' }, text: point.nom }),
        el('div', { className: 'lv-sub', text: metaSous }),
        infoPrep,
      ].filter(Boolean)),
    ]));

    if (verrouillee) {
      corps.append(el('div', {
        className: 'lv-card',
        style: { padding: '9px 12px', display: 'flex', gap: '10px', alignItems: 'center' },
      }, [
        iconeLv('cadenas', { taille: 18, couleur: '#545458', epaisseur: 2.2 }),
        el('span', {
          className: 'lv-sub',
          text: motifVerrou === 'jour'
            ? 'Jour passé : préparation fermée, consultation seule.'
            : 'Tournée démarrée : préparation verrouillée.',
        }),
      ]));
    } else {
      // 2. Reprendre la dernière préparation
      if (derniere && Array.isArray(derniere.lignes) && derniere.lignes.length > 0) {
        corps.append(el('button', {
          type: 'button',
          className: 'lv-pill w',
          style: { flex: 'none', gap: '8px' },
          on: {
            click: () => {
              const appliquer = () => {
                lignes = derniere.lignes.map((l) => ({ ...l }));
                modifie = true;
                sauvegarderBrouillon();
                dessinerFeuille();
              };
              if (lignes.length > 0) {
                ouvrirAlerte({
                  icone: 'refresh',
                  titre: 'Remplacer les lignes actuelles ?',
                  boutons: [
                    { libelle: 'Annuler', role: 'cancel' },
                    { libelle: 'Remplacer', role: 'default', onClick: appliquer },
                  ],
                });
              } else {
                appliquer();
              }
            },
          },
        }, [
          iconeLv('reprendre', { taille: 16, couleur: '#1C1C1E', epaisseur: 2.2 }),
          document.createTextNode(`Reprendre la préparation du ${formaterJourMois(derniere.date)}`),
        ]));
      }

      // 3. Recherche & scanner
      const inputRech = el('input', {
        attrs: {
          type: 'search',
          placeholder: 'Produit ou code-barres',
          'aria-label': 'Rechercher un produit',
          value: rechercheProd,
        },
      });
      const zoneRes = el('div');

      const majResultats = () => {
        clear(zoneRes);
        const q = rechercheProd.trim();
        if (q.length < 2) return;
        const trouves = rechercherProduits(q, 6);
        if (trouves.length === 0) {
          zoneRes.append(el('div', { className: 'lv-card' }, [
            el('div', { className: 'lv-row' }, [el('span', { className: 'lv-sub', text: 'Aucun produit trouvé' })]),
          ]));
          return;
        }
        zoneRes.append(el('div', { className: 'lv-card', style: { overflow: 'hidden' } }, trouves.map((p) => el('button', {
          type: 'button',
          className: 'lv-row',
          style: { width: '100%', border: '0', background: 'transparent', textAlign: 'left', cursor: 'pointer' },
          on: { click: () => ajouterProduitAuBl(p) },
        }, [
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'lv-ttl', style: { fontWeight: '500' }, text: p.libelle }),
            el('div', { className: 'lv-mono', text: formaterCode(p.code_barres) }),
          ]),
        ]))));
      };

      inputRech.addEventListener('input', () => {
        rechercheProd = inputRech.value;
        majResultats();
      });

      const btnScan = el('button', {
        type: 'button',
        className: 'lv-sq',
        attrs: { 'aria-label': 'Scanner un code-barres' },
        on: {
          click: async () => {
            const code = await ouvrirScanner();
            if (!code) return;
            const prod = trouverParCode(code) ?? await ouvrirNouveauProduit(code);
            if (prod) ajouterProduitAuBl(prod);
          },
        },
      }, [iconeLv('scanner', { taille: 22, couleur: '#fff', epaisseur: 2 })]);

      corps.append(
        el('div', { style: { display: 'flex', gap: '8px' } }, [
          el('div', { className: 'lv-field' }, [
            iconeLv('loupe', { taille: 16, couleur: '#6C6C70', epaisseur: 2.2 }),
            inputRech,
          ]),
          btnScan,
        ]),
        zoneRes,
      );
      majResultats();
    }

    // 4. Cap BL
    const totalArticles = lignes.reduce((acc, l) => acc + Number(l.quantite || 0), 0);
    corps.append(el('div', { className: 'lv-cap' }, [
      el('span', { text: `BL · ${lignes.length} LIGNE${lignes.length > 1 ? 'S' : ''}` }),
      el('span', { text: `${totalArticles} ARTICLE${totalArticles > 1 ? 'S' : ''}` }),
    ]));

    // 5. Liste BL
    if (lignes.length === 0) {
      corps.append(el('div', { className: 'lv-card' }, [
        el('div', { className: 'lv-row', style: { justifyContent: 'center' } }, [
          el('span', { className: 'lv-sub', text: 'Ajoutez les produits du BL.' }),
        ]),
      ]));
    } else {
      corps.append(el('div', { className: 'lv-card' }, lignes.map((ligne, idx) => el('div', { className: 'lv-row' }, [
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'lv-ttl', style: { fontWeight: '500' }, text: ligne.libelle }),
          ligne.code_barres ? el('div', { className: 'lv-mono', text: formaterCode(ligne.code_barres) }) : null,
        ].filter(Boolean)),
        verrouillee
          ? el('b', { text: String(ligne.quantite) })
          : compteur(ligne.quantite, {
            min: 0,
            surChange: (v) => {
              if (v <= 0) lignes.splice(idx, 1);
              else ligne.quantite = Math.min(999, v);
              modifie = true;
              sauvegarderBrouillon();
              dessinerFeuille();
            },
          }),
      ]))));
    }

    // 6. Cagettes préparées
    corps.append(el('div', { className: 'lv-card' }, [
      el('div', { className: 'lv-row' }, [
        el('div', { className: 'lv-grow' }, [
          el('div', { className: 'lv-ttl', text: `${titreUnite()} ${uniteActivite().nature === 'colis' ? 'préparés' : 'préparées'}` }),
          el('div', { className: 'lv-sub', style: { fontSize: '12px' }, text: 'Facultatif · signale un écart au chargement' }),
        ]),
        verrouillee
          ? el('b', { text: cagettes === null ? '–' : String(cagettes) })
          : compteur(cagettes, {
            min: 0,
            surChange: (v) => {
              cagettes = v;
              modifie = true;
              sauvegarderBrouillon();
              dessinerFeuille();
            },
          }),
      ]),
    ]));

    // Pied
    if (verrouillee) {
      pied.append(el('button', {
        type: 'button',
        className: 'lv-pill w',
        text: 'Fermer',
        on: { click: () => fermerFeuille(entree) },
      }));
    } else {
      const peutValider = lignes.length > 0 && !enValidation;
      pied.append(
        el('button', {
          type: 'button',
          className: 'lv-pill w',
          style: { flex: 'none', padding: '0 18px' },
          text: 'Annuler',
          on: { click: tenterFermer },
        }),
        el('button', {
          type: 'button',
          className: peutValider ? 'lv-pill k' : 'lv-pill off',
          attrs: peutValider ? {} : { disabled: 'disabled' },
          text: 'Valider la préparation',
          on: {
            click: async () => {
              if (lignes.length === 0 || enValidation) return;
              enValidation = true;
              dessinerFeuille();
              try {
                await apiRequest('preparation.point.save', {
                  cle,
                  lieu_id: lieuId,
                  date,
                  cagettes,
                  lignes: lignes.map((l) => ({
                    produit_id: l.produit_id || null,
                    code_barres: l.code_barres || null,
                    libelle: l.libelle,
                    quantite: l.quantite,
                  })),
                });
                await ecrireBrouillon(null);
                fermerFeuille(entree);
                show({ icon: 'check', title: `Point préparé · ${point.nom}`, duration: 2800 });
                await chargerSemaine(lundiCourant);
              } catch (err) {
                enValidation = false;
                dessinerFeuille();
                show({ icon: 'warning', title: formaterErreurApi(err, 'Enregistrement impossible.'), duration: 3200 });
              }
            },
          },
        }),
      );
    }
  };

  dessinerFeuille();
  entree = ouvrirFeuille([
    enteteFeuille('Préparer le point', { fermer: tenterFermer }),
    corps,
    pied,
  ], {
    label: 'Préparer le point',
    fermable: verrouillee || !modifie,
  });
}

/* ------------------------------------------------------------------
   Calendrier « Préparation » : même fenêtre de verre et mêmes composants
   que le Calendrier du chauffeur (en-tête, ‹ Sem. › , bande des jours,
   chiffres, listes groupées).
------------------------------------------------------------------ */

const JOURS_BANDE = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];

/** État de préparation d'une tournée : { cle, texte, nb, tot }. */
function etatTournee(t) {
  const pts = t.points || [];
  const nb = pts.filter((p) => p.statut === 'prepare').length;
  const tot = pts.length;
  if (t.demarree) return { cle: 'demarree', texte: 'Démarrée', nb, tot };
  // Jours passés : lecture seule (aujourd'hui reste préparable tant que la tournée n'est pas démarrée).
  if (t.preparable === false) return { cle: 'fermee', texte: tot > 0 && nb === tot ? 'Prête · lecture seule' : 'Lecture seule', nb, tot };
  if (tot > 0 && nb === tot) return { cle: 'prete', texte: 'Prête', nb, tot };
  if (nb > 0) return { cle: 'encours', texte: `En préparation · ${nb}/${tot}`, nb, tot };
  return { cle: 'apreparer', texte: 'À préparer', nb, tot };
}

function couleurJour(tournees) {
  if (tournees.length === 0) return null;
  const etats = tournees.map(etatTournee);
  if (etats.every((e) => e.cle === 'demarree' || (e.tot > 0 && e.nb === e.tot))) return '#34C759';
  if (etats.some((e) => e.nb > 0)) return '#FF9F0A';
  return '#B9B9BE';
}

function changerSemaine(root, delta) {
  lundiCourant = ajouterJours(lundiCourant, 7 * delta);
  const demain = jourParDefaut();
  dateSelectionnee = lundiDe(demain) === lundiCourant ? demain : lundiCourant;
  cleDepliee = null;
  void chargerSemaine(lundiCourant);
}

function navigationSemainePrep(root) {
  return el('span', { className: 'ch-cal-nav' }, [
    el('button', {
      type: 'button', className: 'ch-cal-nav__b', attrs: { 'aria-label': 'Semaine précédente' },
      on: { click: () => changerSemaine(root, -1) },
    }, [icon('chevronLeft', 16, { stroke: 2.6 })]),
    el('span', { className: 'ch-cal-nav__t', text: `Sem. ${numeroSemaineIso(lundiCourant)}` }),
    el('button', {
      type: 'button', className: 'ch-cal-nav__b', attrs: { 'aria-label': 'Semaine suivante' },
      on: { click: () => changerSemaine(root, 1) },
    }, [icon('chevron', 16, { stroke: 2.6 })]),
  ]);
}

function ligneInfo(texte) {
  return el('div', { className: 'pl-group' }, [
    el('div', { className: 'ch-cal-row is-rest' }, [
      el('span', { className: 'ch-cal-row__dot is-empty', attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'ch-cal-row__txt' }, [el('strong', { text: texte })]),
    ]),
  ]);
}

async function dessiner(root) {
  const scrollAvant = root.querySelector('.sheet-scroll')?.scrollTop ?? 0;
  const brouillon = await lireBrouillon();
  clear(root);

  const aujourdhui = isoDate(new Date());
  const demain = ajouterJours(aujourdhui, 1);
  const joursMap = new Map((semaineData?.jours || []).map((j) => [j.date, j.tournees || []]));
  const tourneesDuJour = joursMap.get(dateSelectionnee) || [];

  // Chiffres du jour choisi.
  let pretes = 0;
  let ptsPrepares = 0;
  let ptsTotal = 0;
  let plusTot = null;
  for (const t of tourneesDuJour) {
    const e = etatTournee(t);
    if (e.tot > 0 && e.nb === e.tot) pretes += 1;
    ptsPrepares += e.nb;
    ptsTotal += e.tot;
    if (t.depart && (!plusTot || t.depart < plusTot)) plusTot = t.depart;
  }

  const dateLongue = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(parseIso(dateSelectionnee));
  const titreJour = dateLongue.charAt(0).toUpperCase() + dateLongue.slice(1);
  const libelleJour = dateSelectionnee === demain ? `Demain · ${titreJour}` : (dateSelectionnee === aujourdhui ? `Aujourd’hui · ${titreJour}` : titreJour);

  const header = sheetHeader({
    title: 'Préparation',
    subtitle: plusTot ? `${libelleJour} · départs dès ${plusTot}` : libelleJour,
    info: navigationSemainePrep(root),
  });

  // Bande des jours (lundi → dimanche), composant du Calendrier chauffeur.
  const bande = el('div', { className: 'ch-cal-band', attrs: { role: 'group', 'aria-label': 'Jours de la semaine' } });
  for (let i = 0; i < 7; i += 1) {
    const date = ajouterJours(lundiCourant, i);
    const tournees = joursMap.get(date) || [];
    const couleur = couleurJour(tournees);
    const choisi = date === dateSelectionnee;
    const classes = ['ch-cal-day'];
    if (date === aujourdhui) classes.push('is-today');
    if (date === demain) classes.push('prep-demain');
    if (choisi) classes.push('is-selected');
    if (tournees.length === 0) classes.push('prep-vide');
    bande.append(el('button', {
      type: 'button',
      className: classes.join(' '),
      attrs: {
        'aria-pressed': String(choisi),
        'aria-label': new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(parseIso(date)),
      },
      on: {
        click: () => {
          if (choisi) return;
          dateSelectionnee = date;
          cleDepliee = null;
          majCarteTourneeDepliee();
          void dessiner(root);
        },
      },
    }, [
      el('span', { className: 'ch-cal-day__nom', text: date === demain ? 'Demain' : JOURS_BANDE[i] }),
      el('span', { className: 'ch-cal-day__num', text: String(parseIso(date).getDate()) }),
      el('i', { className: 'ch-cal-day__dot', style: couleur ? { background: couleur } : {}, attrs: { 'aria-hidden': 'true' } }),
    ]));
  }

  const contenu = el('div', { className: 'sheet-scroll pl-scroll pl-scroll--flush ch-cal prep-cal' });

  // Reprise d'une préparation commencée sur ce téléphone.
  if (brouillon?.cle && brouillon?.lieu_id && brouillon?.date) {
    contenu.append(el('div', { className: 'pl-group prep-reprise' }, [
      el('button', {
        type: 'button',
        className: 'ch-cal-row',
        on: {
          click: () => void ouvrirFeuillePreparerPoint({
            cle: brouillon.cle, lieuId: brouillon.lieu_id, date: brouillon.date, brouillonInitial: brouillon,
          }),
        },
      }, [
        el('span', { className: 'ch-cal-row__dot', style: { background: '#FF9F0A' }, attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'ch-cal-row__txt' }, [
          el('strong', { text: 'Reprendre la dernière préparation' }),
          el('span', { text: `Commencée sur ce téléphone · ${formaterDateCourte(brouillon.date)}` }),
        ]),
        el('span', { className: 'pl-row__chevron' }, [icon('chevron', 15, { stroke: 2.4 })]),
      ]),
    ]));
  }

  contenu.append(
    el('div', { className: 'ch-cal-card' }, [bande]),
    createStats([
      { label: 'Tournées', value: String(tourneesDuJour.length) },
      { label: 'Prêtes', value: `${pretes} sur ${tourneesDuJour.length}` },
      { label: 'Points préparés', value: `${ptsPrepares} sur ${ptsTotal}` },
    ]),
  );

  const jourFerme = dateSelectionnee < aujourdhui;
  if (jourFerme && tourneesDuJour.length > 0) {
    contenu.append(el('p', { className: 'pl-set-note prep-note-fermee' }, [
      iconeLv('cadenas', { taille: 13, couleur: '#6E6E73', epaisseur: 2.2 }),
      document.createTextNode(' Jour passé : consultation seule.'),
    ]));
  }

  if (chargement && !semaineData) {
    contenu.append(sectionTitle(titreJour), ligneInfo('Chargement de la semaine…'));
  } else if (tourneesDuJour.length === 0) {
    contenu.append(sectionTitle(titreJour), ligneInfo('Aucune tournée planifiée ce jour-là'));
  } else {
    contenu.append(sectionTitle(titreJour, `${tourneesDuJour.length} tournée${tourneesDuJour.length > 1 ? 's' : ''}`));
    const noms = tourneesDuJour.map((t) => t.nom);
    for (const t of tourneesDuJour) {
      const e = etatTournee(t);
      const ouverte = cleDepliee === t.cle;
      const couleur = t.couleur || couleurTournee(t.nom, noms);
      const pct = e.tot > 0 ? Math.round((e.nb / e.tot) * 100) : 0;

      const entete = el('button', {
        type: 'button',
        className: 'ch-cal-row prep-tour__entete',
        attrs: { 'aria-expanded': String(ouverte) },
        on: {
          click: () => {
            cleDepliee = ouverte ? null : t.cle;
            majCarteTourneeDepliee();
            void dessiner(root);
          },
        },
      }, [
        el('span', { className: 'ch-cal-row__dot', style: { background: couleur }, attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'ch-cal-row__txt' }, [
          el('strong', { text: t.nom }),
          el('span', { text: `${nomCourt(t.chauffeur_nom) || 'Sans chauffeur'} · ${t.depart || '—'} · ${e.tot} point${e.tot > 1 ? 's' : ''}` }),
        ]),
        el('span', { className: `prep-etat prep-etat--${e.cle}`, text: e.texte }),
        el('span', { className: `prep-chev${ouverte ? ' is-open' : ''}` }, [icon('chevron', 14, { stroke: 2.4 })]),
      ]);

      const barre = el('div', { className: 'prep-barre', attrs: { 'aria-hidden': 'true' } }, [
        el('i', { style: { width: `${pct}%`, background: e.cle === 'prete' ? '#34C759' : '#FF9F0A' } }),
      ]);

      const groupe = el('div', { className: `pl-group prep-tour${ouverte ? ' is-open' : ''}` }, [entete, barre]);

      if (ouverte) {
        const pts = t.points || [];
        if (pts.length === 0) {
          groupe.append(el('div', { className: 'ch-cal-row is-rest' }, [
            el('span', { className: 'ch-cal-row__txt' }, [el('strong', { text: 'Aucun point dans cette tournée' })]),
          ]));
        }
        pts.forEach((pt) => {
          const pret = pt.statut === 'prepare';
          groupe.append(el('button', {
            type: 'button',
            className: 'ch-cal-row prep-point',
            on: { click: () => void ouvrirFeuillePreparerPoint({ cle: t.cle, lieuId: pt.lieu_id, date: dateSelectionnee }) },
          }, [
            badgeNumero(pt),
            el('span', { className: 'ch-cal-row__txt' }, [
              el('strong', { text: pt.nom }),
              pret && pt.prepare_par ? el('span', { text: `Préparé par ${prenomDe(pt.prepare_par)}${pt.prepare_le ? ` à ${formaterHeure(pt.prepare_le)}` : ''}` }) : null,
            ]),
            el('span', { className: `prep-pt-etat${pret ? ' is-ok' : ''}`, text: pret ? '✓ Préparé' : 'À préparer' }),
            el('span', { className: 'pl-row__chevron' }, [icon('chevron', 15, { stroke: 2.4 })]),
          ]));
        });
      }
      contenu.append(groupe);
    }
  }

  const sheet = el('section', {
    className: 'sheet pl-sheet prep-sheet',
    attrs: { 'aria-label': 'Préparation des tournées' },
  }, [header, contenu, el('div', { className: 'pl-safe' })]);
  initSheet(sheet, { header, scroller: contenu });
  root.append(sheet);
  if (scrollAvant) contenu.scrollTop = scrollAvant;
}

export function renderPreparation(root) {
  racineCourante = root;
  if (etatModule('preparation') === 'absent') {
    clear(root);
    root.append(el('div', { className: 'sheet-scroll' }, [
      el('p', { className: 'lv-cap', style: { textAlign: 'center', padding: '24px' }, text: 'La préparation n’est pas utilisée avec cette activité.' }),
    ]));
    return;
  }
  void dessiner(root);
  if (!semaineData && !chargement) {
    void chargerSemaine(lundiCourant);
  }
}

export function reinitialiserPreparation() {
  semaineData = null;
  cleDepliee = null;
  dateSelectionnee = jourParDefaut();
  lundiCourant = lundiDe(dateSelectionnee);
}
