// V1.4 — Écran « Préparation » et feuille « Préparer le point » (rôle Préparateur, admin, dispatcher).
import { clear, el } from '../ui/dom.js';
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

const JOURS_COURTS = ['LUN.', 'MAR.', 'MER.', 'JEU.', 'VEN.', 'SAM.'];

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
  if (d.getDay() === 0) d.setDate(d.getDate() + 1); // dimanche → lundi suivant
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
      actions: [
        { libelle: 'Continuer', role: 'annuler' },
        {
          libelle: 'Abandonner',
          role: 'destructive',
          action: async () => {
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
        el('span', { className: 'lv-sub', text: 'Tournée démarrée : préparation verrouillée.' }),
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
                  actions: [
                    { libelle: 'Annuler', role: 'annuler' },
                    { libelle: 'Remplacer', role: 'confirmer', action: appliquer },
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
          el('div', { className: 'lv-ttl', text: 'Cagettes préparées' }),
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

async function dessiner(root) {
  clear(root);

  const numSem = numeroSemaineIso(lundiCourant);
  const selecteurSemaine = el('div', {
    style: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '14px', fontWeight: '600' },
  }, [
    el('button', {
      type: 'button',
      className: 'lv-xbtn',
      attrs: { 'aria-label': 'Semaine précédente' },
      on: {
        click: () => {
          lundiCourant = ajouterJours(lundiCourant, -7);
          dateSelectionnee = lundiCourant;
          cleDepliee = null;
          void chargerSemaine(lundiCourant);
        },
      },
    }, [iconeLv('chevron-gauche', { taille: 12, couleur: '#1C1C1E', epaisseur: 2.6 })]),
    el('span', { text: `Sem. ${numSem}` }),
    el('button', {
      type: 'button',
      className: 'lv-xbtn',
      attrs: { 'aria-label': 'Semaine suivante' },
      on: {
        click: () => {
          lundiCourant = ajouterJours(lundiCourant, 7);
          dateSelectionnee = lundiCourant;
          cleDepliee = null;
          void chargerSemaine(lundiCourant);
        },
      },
    }, [iconeLv('chevron-droit', { taille: 12, couleur: '#1C1C1E', epaisseur: 2.6 })]),
  ]);

  const tb = el('div', { className: 'tb', style: { gap: '8px' } }, [
    el('span', { className: 'tb-title', text: 'Préparation' }),
    selecteurSemaine,
  ]);

  const corps = el('div', { className: 'sheet-scroll lv-body' });

  // Bouton reprise brouillon local
  const brouillon = await lireBrouillon();
  if (brouillon?.cle && brouillon?.lieu_id && brouillon?.date) {
    corps.append(el('button', {
      type: 'button',
      className: 'lv-pill w',
      style: { flex: 'none', alignSelf: 'flex-start' },
      on: {
        click: () => void ouvrirFeuillePreparerPoint({
          cle: brouillon.cle,
          lieuId: brouillon.lieu_id,
          date: brouillon.date,
          brouillonInitial: brouillon,
        }),
      },
    }, [
      iconeLv('reprendre', { taille: 16, couleur: '#1C1C1E', epaisseur: 2.2 }),
      document.createTextNode('Reprendre la dernière préparation'),
    ]));
  }

  // 1. Bande des jours (lundi -> samedi)
  const aujourdhui = isoDate(new Date());
  const demain = ajouterJours(aujourdhui, 1);
  const joursMap = new Map((semaineData?.jours || []).map((j) => [j.date, j.tournees || []]));

  const bandeJours = el('div', {
    style: { display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0,1fr))', gap: '4px', textAlign: 'center' },
  });

  for (let i = 0; i < 6; i += 1) {
    const date = ajouterJours(lundiCourant, i);
    const tourneesJour = joursMap.get(date) || [];
    const sel = date === dateSelectionnee;
    const estDemain = date === demain;
    const estAuj = date === aujourdhui;
    const libJour = estDemain ? 'DEMAIN' : (estAuj ? 'AUJ.' : JOURS_COURTS[i]);
    const couleurLib = (estDemain || estAuj) ? '#C2312B' : '#545458';
    const poidsLib = (estDemain || estAuj) ? '700' : '600';

    let couleurPoint = null;
    if (tourneesJour.length > 0) {
      let pretCount = 0;
      let enCoursCount = 0;
      for (const t of tourneesJour) {
        const nbPrep = (t.points || []).filter((p) => p.statut === 'prepare').length;
        const tot = (t.points || []).length;
        if (tot > 0 && nbPrep === tot) pretCount += 1;
        else if (nbPrep > 0) enCoursCount += 1;
      }
      if (pretCount === tourneesJour.length) couleurPoint = '#34C759';
      else if (enCoursCount > 0 || pretCount > 0) couleurPoint = '#C77700';
      else couleurPoint = '#B9B9BE';
    }

    const numJour = parseIso(date).getDate();
    bandeJours.append(el('button', {
      type: 'button',
      style: {
        border: '0',
        background: 'none',
        padding: '2px 0',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '3px',
        cursor: 'pointer',
      },
      on: {
        click: () => {
          dateSelectionnee = date;
          cleDepliee = null;
          majCarteTourneeDepliee();
          void dessiner(root);
        },
      },
    }, [
      el('span', { style: { fontSize: '11px', fontWeight: poidsLib, color: couleurLib }, text: libJour }),
      el('span', {
        style: {
          width: '36px',
          height: '36px',
          borderRadius: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '15px',
          fontWeight: sel ? '700' : '600',
          background: sel ? '#1C1C1E' : 'transparent',
          color: sel ? '#fff' : (tourneesJour.length === 0 ? '#8A8A8E' : '#1C1C1E'),
        },
        text: String(numJour),
      }),
      el('span', {
        style: {
          width: '6px',
          height: '6px',
          borderRadius: '3px',
          background: couleurPoint || 'transparent',
        },
      }),
    ]));
  }
  corps.append(bandeJours);

  const tourneesDuJour = joursMap.get(dateSelectionnee) || [];

  // 2. Chiffres
  let tourneesPretes = 0;
  let ptsPrepares = 0;
  let ptsTotal = 0;
  let plusTotDepart = null;

  for (const t of tourneesDuJour) {
    const pts = t.points || [];
    const nb = pts.filter((p) => p.statut === 'prepare').length;
    ptsPrepares += nb;
    ptsTotal += pts.length;
    if (pts.length > 0 && nb === pts.length) tourneesPretes += 1;
    if (t.depart && (!plusTotDepart || t.depart < plusTotDepart)) plusTotDepart = t.depart;
  }

  corps.append(el('div', { className: 'lv-stats' }, [
    el('div', {}, [el('small', { text: 'Tournées' }), el('b', { text: String(tourneesDuJour.length) })]),
    el('div', {}, [el('small', { text: 'Prêtes' }), el('b', { style: { color: '#1E6B32' }, text: String(tourneesPretes) })]),
    el('div', {}, [el('small', { text: 'Points préparés' }), el('b', { text: `${ptsPrepares} / ${ptsTotal}` })]),
  ]));

  // 3. Cap date longue
  corps.append(el('div', { className: 'lv-cap' }, [
    el('span', { text: formaterDateLongueMaj(dateSelectionnee) }),
    plusTotDepart ? el('span', { text: `départs dès ${plusTotDepart}` }) : null,
  ].filter(Boolean)));

  // 4. Tournées
  if (chargement && !semaineData) {
    corps.append(el('div', { className: 'lv-card' }, [
      el('div', { className: 'lv-row', style: { justifyContent: 'center' } }, [
        el('span', { className: 'lv-sub', text: 'Chargement de la semaine…' }),
      ]),
    ]));
  } else if (tourneesDuJour.length === 0) {
    corps.append(el('div', { className: 'lv-card' }, [
      el('div', { className: 'lv-row', style: { justifyContent: 'center' } }, [
        el('span', { className: 'lv-sub', text: 'Aucune tournée planifiée ce jour-là.' }),
      ]),
    ]));
  } else {
    const nomsTournees = tourneesDuJour.map((t) => t.nom);
    for (const t of tourneesDuJour) {
      const pts = t.points || [];
      const nbPrep = pts.filter((p) => p.statut === 'prepare').length;
      const tot = pts.length;
      const estPrete = tot > 0 && nbPrep === tot;
      const pct = tot > 0 ? Math.round((nbPrep / tot) * 100) : 0;
      const depliee = cleDepliee === t.cle;
      const couleur = t.couleur || couleurTournee(t.nom, nomsTournees);

      let tagEtat;
      if (t.demarree) {
        tagEtat = el('span', { className: 'lv-tag t-n' }, [
          iconeLv('cadenas', { taille: 11, couleur: '#3A3A3C', epaisseur: 2.2 }),
          document.createTextNode('Démarrée'),
        ]);
      } else if (nbPrep === 0) {
        tagEtat = el('span', { className: 'lv-tag t-n', text: 'À préparer' });
      } else if (estPrete) {
        tagEtat = el('span', { className: 'lv-tag t-g', text: 'Prête' });
      } else {
        tagEtat = el('span', { className: 'lv-tag t-o', text: `En préparation · ${nbPrep}/${tot}` });
      }

      const enteteCarte = el('div', {
        style: { display: 'flex', flexDirection: 'column', gap: '8px', cursor: 'pointer', ...(depliee ? { padding: '10px 12px' } : {}) },
        on: {
          click: () => {
            cleDepliee = depliee ? null : t.cle;
            majCarteTourneeDepliee();
            void dessiner(root);
          },
        },
      }, [
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, [
          el('span', { className: 'lv-dot', style: { background: couleur } }),
          el('div', { className: 'lv-grow' }, [
            el('div', { className: 'lv-ttl', text: t.nom }),
            el('div', {
              className: 'lv-sub',
              text: `${nomCourt(t.chauffeur_nom)} · ${t.depart || '—'} · ${tot} point${tot > 1 ? 's' : ''}`,
            }),
          ]),
          tagEtat,
        ]),
        el('div', { className: 'lv-bar' }, [
          el('i', { style: { width: `${pct}%`, background: estPrete ? '#34C759' : '#E89B0C' } }),
        ]),
      ]);

      const carte = el('div', {
        className: 'lv-card',
        style: depliee
          ? { overflow: 'hidden', boxShadow: 'inset 0 0 0 1.5px rgba(10,10,10,.85)' }
          : { padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' },
      }, [enteteCarte]);

      if (depliee) {
        for (const pt of pts) {
          const pret = pt.statut === 'prepare';
          carte.append(el('button', {
            type: 'button',
            className: 'lv-row',
            style: {
              width: '100%',
              minHeight: '44px',
              border: '0',
              borderTop: '.5px solid rgba(0,0,0,.1)',
              background: 'transparent',
              textAlign: 'left',
              cursor: 'pointer',
            },
            on: {
              click: (e) => {
                e.stopPropagation();
                void ouvrirFeuillePreparerPoint({ cle: t.cle, lieuId: pt.lieu_id, date: dateSelectionnee });
              },
            },
          }, [
            badgeNumero(pt),
            el('span', { className: 'lv-ttl lv-grow', style: { fontWeight: '500' }, text: pt.nom }),
            pret
              ? el('span', { className: 'lv-tag t-g', text: '✓ Préparé' })
              : el('span', { className: 'lv-tag t-n', text: 'À préparer' }),
          ]));
        }
      }

      corps.append(carte);
    }
  }

  const sheet = el('section', { className: 'sheet pl-sheet', attrs: { 'aria-label': 'Préparation' } }, [
    tb,
    corps,
  ]);
  root.append(sheet);
}

export function renderPreparation(root) {
  racineCourante = root;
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
