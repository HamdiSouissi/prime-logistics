// V1.3.3 — Tests unitaires de la barre de menus (fonctions pures + notifications).
// Exécution : node tests/menubar.test.mjs

import {
  formaterDateBarre,
  formaterIlYa,
  nomCourtTournee,
  resumeLive,
} from '../public/assets/js/menubar-donnees.js';
import {
  calculerNouvellesNotifs,
  initialesUtilisateur,
} from '../public/assets/js/menubar-notifs.js';

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.log(`ÉCHEC ${label}${detail ? ` — ${detail}` : ''}`);
    return;
  }
  console.log(`OK ${label}`);
}

// 1. nomCourtTournee
check('nomCourtTournee("Tournée 1") → "T1"', nomCourtTournee('Tournée 1') === 'T1', nomCourtTournee('Tournée 1'));
check('nomCourtTournee("Tournee 12") → "T12"', nomCourtTournee('Tournee 12') === 'T12', nomCourtTournee('Tournee 12'));
check('nomCourtTournee("Centre-Ville") → "Centre-Ville"', nomCourtTournee('Centre-Ville') === 'Centre-Ville');
check(
  'nomCourtTournee("Livraison Express Lyon Sud") tronqué à 14 + …',
  nomCourtTournee('Livraison Express Lyon Sud') === 'Livraison Expr…',
  nomCourtTournee('Livraison Express Lyon Sud'),
);

// 2. formaterDateBarre (sam. 12 déc.\u00A0 10:52, 24 h)
const dSam = new Date(2026, 11, 12, 10, 52, 0);
const txtDate = formaterDateBarre(dSam);
check(
  'formaterDateBarre(2026-12-12 10:52) contient « sam. 12 déc.\\u00A0 10:52 »',
  txtDate === 'sam. 12 déc.\u00A0 10:52',
  JSON.stringify(txtDate),
);
const dMinuit = new Date(2026, 11, 12, 0, 5, 0);
check(
  'formaterDateBarre 24 h à 00:05',
  formaterDateBarre(dMinuit).endsWith('\u00A0 00:05'),
  JSON.stringify(formaterDateBarre(dMinuit)),
);

// 3. formaterIlYa
check('formaterIlYa(20 s) → "à l\'instant"', formaterIlYa(20_000) === "à l'instant");
check('formaterIlYa(4 min) → "il y a 4 min"', formaterIlYa(4 * 60_000) === 'il y a 4 min');
check('formaterIlYa(3 h) → "il y a 3 h"', formaterIlYa(3 * 3_600_000) === 'il y a 3 h');
check('formaterIlYa(30 h) → "hier"', formaterIlYa(30 * 3_600_000) === 'hier');

// 4. resumeLive
const maintenant = Date.now();
const tours = [
  {
    id: 't2',
    statut: 'en_cours',
    en_pause: false,
    ecart_min: 12,
    compteurs: { total: 10, livres: 5, echecs: 1, sautes: 0 },
    chauffeur: { nom: 'Karim Benali' },
    tournee_type: { nom: 'Tournée 2' },
    plan: { trafficDelayS: 510 }, // 8.5 min
    position: { lat: 45.75, lng: 4.85 },
  },
  {
    id: 't1',
    statut: 'en_cours',
    en_pause: true,
    pause_depuis: null,
    ecart_min: 20, // en pause : ne compte pas dans retards !
    compteurs: { total: 8, livres: 3, echecs: 0, sautes: 1 },
    chauffeur: { nom: 'Sofia Rossi' },
    tournee_type: { nom: 'Tournée 1' },
    plan: {}, // sans trafficDelayS : ne compte pas dans la moyenne trafic
  },
  {
    id: 't3',
    statut: 'en_cours',
    en_pause: false,
    ecart_min: -4,
    compteurs: { total: 6, livres: 2, echecs: 0, sautes: 0 },
    chauffeur: { nom: 'Inès Durand' },
    tournee_type: { nom: 'Tournée 3' },
    plan: { prediction: { trafficDelayS: 600 } }, // 10 min -> moyenne (510+600)/2 = 555 s -> 9 min
  },
  {
    id: 't4',
    statut: 'terminee',
    en_pause: false,
    ecart_min: 0,
    compteurs: { total: 5, livres: 4, echecs: 1, sautes: 0 },
    chauffeur: { nom: 'Luc Martin' },
    tournee_type: { nom: 'Tournée 4' },
    plan: { trafficDelayS: 9999 }, // terminée : ne compte pas dans le trafic en cours
  },
  {
    id: 't5',
    statut: 'pas_partie',
    depart_prevu: '2026-12-12 06:30:00',
    compteurs: { total: 4, livres: 0, echecs: 0, sautes: 0 },
    chauffeur: { nom: 'Paul Petit' },
    tournee_type: { nom: 'Tournée 5' },
  },
];

const res = resumeLive(tours, maintenant);
check('resumeLive enCours = 3', res.enCours === 3, String(res.enCours));
check('resumeLive retards = 1 (tournée en pause exclue)', res.retards === 1, String(res.retards));
check('resumeLive livres = 14', res.livres === 14, String(res.livres));
check('resumeLive total = 33', res.total === 33, String(res.total));
check('resumeLive echecs = 2', res.echecs === 2, String(res.echecs));
check('resumeLive traficMin = 9 (moyenne sans tournée sans valeur ni terminée)', res.traficMin === 9, String(res.traficMin));
check(
  'resumeLive ordre lignes : en_cours triées (T1, T2, T3), puis pas_partie (T5), puis terminee (T4)',
  res.lignes.map((l) => l.nomTournee).join(',') === 'T1,T2,T3,T5,T4',
  res.lignes.map((l) => l.nomTournee).join(','),
);
check('resumeLive sans trafficDelayS → traficMin null', resumeLive([{ statut: 'en_cours', compteurs: {} }]).traficMin === null);
check(
  'resumeLive plan { legs: [], trafficDelayS: 540 } → traficMin = 9',
  resumeLive([{ statut: 'en_cours', compteurs: {}, plan: { legs: [], trafficDelayS: 540 } }]).traficMin === 9,
);

// C3 : heureCourte et pastille pas_partie (datetime, TIME, null / vide)
const resPasPartie = resumeLive([
  { id: 'p1', statut: 'pas_partie', depart_prevu: '2026-12-12 06:30:00', compteurs: {}, tournee_type: { nom: 'Tournée 1' } },
  { id: 'p2', statut: 'pas_partie', depart_prevu: '05:30:00', compteurs: {}, tournee_type: { nom: 'Tournée 2' } },
  { id: 'p3', statut: 'pas_partie', depart_prevu: null, compteurs: {}, tournee_type: { nom: 'Tournée 3' } },
  { id: 'p4', statut: 'pas_partie', depart_prevu: '', compteurs: {}, tournee_type: { nom: 'Tournée 4' } },
]);
check(
  'pas_partie datetime → Départ 06:30',
  resPasPartie.lignes.find((l) => l.id === 'p1')?.etat?.texte === 'Départ 06:30',
  JSON.stringify(resPasPartie.lignes.find((l) => l.id === 'p1')?.etat),
);
check(
  'pas_partie TIME (05:30:00) → Départ 05:30',
  resPasPartie.lignes.find((l) => l.id === 'p2')?.etat?.texte === 'Départ 05:30',
  JSON.stringify(resPasPartie.lignes.find((l) => l.id === 'p2')?.etat),
);
const etatSansHeure = resPasPartie.lignes.find((l) => l.id === 'p3')?.etat;
check(
  'pas_partie null → Pas partie avec mêmes couleurs',
  etatSansHeure?.texte === 'Pas partie' && etatSansHeure?.couleur === '#6E6E73' && etatSansHeure?.fond === 'rgba(0, 0, 0, .05)',
  JSON.stringify(etatSansHeure),
);
check(
  'pas_partie vide → Pas partie',
  resPasPartie.lignes.find((l) => l.id === 'p4')?.etat?.texte === 'Pas partie',
  JSON.stringify(resPasPartie.lignes.find((l) => l.id === 'p4')?.etat),
);

// 5. Notifications : dédoublonnage, retard 1x/jour, limite 50, purge 48 h
const t0 = Date.UTC(2026, 11, 12, 10, 0, 0);
const tourNotif = [
  {
    id: 'tour-a',
    statut: 'en_cours',
    en_pause: false,
    ecart_min: 15,
    chauffeur: { nom: 'Sofia Rossi' },
    tournee_type: { nom: 'Tournée 2' },
    compteurs: { total: 5, livres: 2, echecs: 1, sautes: 0 },
    arrets: [{ id: 'arr-1', nom: 'Pharmacie du Centre', statut: 'echec', motif_echec: 'client absent' }],
  },
  {
    id: 'tour-b',
    statut: 'terminee',
    fin_reelle: '2026-12-12 09:40:00',
    chauffeur: { nom: 'Inès Durand' },
    tournee_type: { nom: 'Tournée 4' },
    compteurs: { total: 11, livres: 11, echecs: 0, sautes: 0 },
    arrets: [],
  },
];

const etat1 = calculerNouvellesNotifs({ items: [], cles: [] }, tourNotif, {
  maintenant: t0,
  premierChargement: true,
  dateJour: '2026-12-12',
});
check('premier chargement : 3 notifications créées (échec, retard, terminée)', etat1.items.length === 3, String(etat1.items.length));
const notifEchec = etat1.items.find((i) => i.type === 'echec');
const notifTerm = etat1.items.find((i) => i.type === 'terminee');
check('premier chargement : échec non lu, terminée lue', notifEchec?.lu === false && notifTerm?.lu === true);
check(
  'texte échec conforme',
  notifEchec?.titre === 'Échec de livraison · T2' && notifEchec?.detail === 'Pharmacie du Centre — client absent',
  JSON.stringify(notifEchec),
);

// Même payload reçu une 2e fois -> aucune nouvelle notification
const etat2 = calculerNouvellesNotifs(etat1, tourNotif, {
  maintenant: t0 + 30_000,
  premierChargement: false,
  dateJour: '2026-12-12',
});
check('dédoublonnage : même échec et retard le même jour = toujours 3', etat2.items.length === 3, String(etat2.items.length));

// Jour suivant -> le retard peut réapparaître, pas l'échec déjà vu
const etat3 = calculerNouvellesNotifs(etat2, tourNotif, {
  maintenant: t0 + 24 * 3_600_000,
  premierChargement: false,
  dateJour: '2026-12-13',
});
check('jour suivant : 1 nouveau retard ajouté, échec non dupliqué', etat3.items.length === 4, String(etat3.items.length));

// Purge > 48 h et plafond à 50
const vieuxEtNombreux = {
  items: [
    { id: 'vieux', type: 'echec', tourId: 'x', titre: 'Vieux', detail: 'Vieux', creeLe: t0 - 49 * 3_600_000, lu: true },
    ...Array.from({ length: 55 }, (_, i) => ({
      id: `n-${i}`,
      type: 'echec',
      tourId: 'x',
      titre: `N${i}`,
      detail: `D${i}`,
      creeLe: t0 - i * 1000,
      lu: true,
    })),
  ],
  cles: [],
};
const etatPurge = calculerNouvellesNotifs(vieuxEtNombreux, [], { maintenant: t0 });
check('purge > 48 h appliquée', !etatPurge.items.some((i) => i.id === 'vieux'));
check('plafond à 50 notifications', etatPurge.items.length === 50 && etatPurge.items[0].id === 'n-0', String(etatPurge.items.length));

// initialesUtilisateur
check('initialesUtilisateur("Hamdi Souissi") → "HS"', initialesUtilisateur('Hamdi Souissi') === 'HS');
check('initialesUtilisateur("Admin") → "AD"', initialesUtilisateur('Admin') === 'AD');

console.log(`\n${checks} contrôles, ${failures} échec(s)`);
process.exit(failures > 0 ? 1 : 0);
