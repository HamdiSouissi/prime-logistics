// V1.7 — Forfait dans l'application : pastille, cadenas, « Mon forfait », « Bien démarrer »,
// messages de limite, lecture seule, entreprise désactivée et données de l'entreprise.
// Le serveur décide de tout ; ce module n'affiche que ce qu'il renvoie.

import { accord } from './ui/format.js';
import { el } from './ui/dom.js';
import { apiRequest } from './api.js';
import { getApercu, getEntreprise, getUtilisateur } from './auth.js';
import { SCREENS, getState, setState } from './state.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { showToast } from './ui/toast.js';

/** « Bien démarrer » : « 1 chauffeur et 2 autres comptes bureau possibles ». */
export function texteComptesRestants(chauffeurs, bureau) {
  const comptes = accord(bureau, 'autre compte bureau', 'autres comptes bureau');
  return `Encore possible : ${accord(chauffeurs, 'chauffeur')}, ${comptes}`;
}

const NOMS = { essentiel: 'Essentiel', pro: 'Pro', frais: 'Frais & Magasins' };
const RANG = { essentiel: 0, pro: 1, frais: 2 };
const AVANTAGES = {
  essentiel: ['Planning et tournées types', 'Optimisation avec le trafic', 'Appli chauffeur, même hors ligne', 'Suivi en direct', '25 arrêts, 500 points'],
  pro: ['Tout Essentiel', 'Répartition automatique', 'Photos, bon et signature', 'Lettre de voiture', 'Statistiques', '50 arrêts, 2 000 points'],
  frais: ['Tout Pro', 'Périmés et mise en rayon', 'Espace préparateur', 'Produits et codes-barres', 'Recommandations', '50 arrêts, points illimités'],
};
const VERROUS = {
  repartition: ['Répartition automatique', 'pro', 'Répartissez vos points en un clic.', 'Choisissez les points et les chauffeurs : une tournée équilibrée est créée pour chacun.'],
  preuves: ['Preuves de livraison', 'pro', 'Chaque livraison a sa preuve.', 'Photos, bon de livraison modifiable et signature, même sans réseau.'],
  lettre_voiture: ['Lettre de voiture', 'pro', 'Vos lettres de voiture, déjà remplies.', 'En ligne et en PDF, pour la tournée entière ou un seul point.'],
  statistiques: ['Statistiques', 'pro', 'Voyez où passe le temps.', 'Durées, retards et livraisons par tournée et par chauffeur, avec export.'],
  preparation: ['Préparation', 'frais', 'Préparez les tournées la veille.', 'Un espace pour vos préparateurs, avec produits, quantités et cagettes.'],
  magasin: ['Périmés en magasin', 'frais', 'Suivez les périmés, magasin par magasin.', 'Scan des codes-barres, produits retirés et mise en rayon, avec photos.'],
  scan_adresse: ['Scan d’adresse', 'pro', 'Photographiez l’étiquette, l’adresse se remplit.', ''],
  produits_saisie: ['Produits', 'pro', 'Ajoutez les produits de chaque livraison.', ''],
};
const ALIAS = { stats_magasin: 'statistiques', recommandations: 'magasin', produits_import: 'preparation' };
const MOTIFS = { paiement: 'paiement non reçu', demande: 'à votre demande', usage: 'conditions d’utilisation', autre: 'autre' };
const CONTACT = 'contact@primevisionsolutions.fr';

// `location` absent hors navigateur : le module reste importable par les tests Node.
const parametres = new URLSearchParams(globalThis.location?.search ?? '');
let forfaitDemande = NOMS[parametres.get('forfait')] ? parametres.get('forfait') : null;
let retourPaiement = parametres.get('paiement') === 'retour';
if (parametres.has('forfait') || parametres.has('paiement')) {
  history.replaceState(null, '', location.pathname);
}

let fenetre = null; // fenêtre ouverte : { type, noeud }
let voile = null; // écran « désactivée »
let bandeau = null;
let initialise = false;
let compteCharge = null; // identifiant du compte déjà chargé

const forfait = () => getEntreprise()?.forfait ?? null;
const role = () => getUtilisateur()?.role ?? null;
const encadrement = () => role() === 'admin' || role() === 'dispatcher';
const mobile = () => window.matchMedia('(max-width: 767px)').matches;

export function fonctionOuverte(nom) {
  const liste = forfait()?.fonctions;
  return !Array.isArray(liste) || liste.includes(nom);
}

/* ------------------------------------------------------------------ formats */

const euros = (centimes) => (centimes / 100).toLocaleString('fr-FR', {
  minimumFractionDigits: centimes % 100 ? 2 : 0,
  maximumFractionDigits: 2,
}) + ' €';

function dateLongue(valeur, heure = false) {
  if (!valeur) return '';
  const d = new Date(String(valeur).replace(' ', 'T'));
  const jour = d.getDate() === 1 ? '1er' : String(d.getDate());
  const texte = `${jour} ${d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}`;
  return heure ? `${texte}, ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : texte;
}

function svg(chemins, { boite = '0 0 24 24', largeur = 18, hauteur = 18 } = {}) {
  const modele = document.createElement('template');
  modele.innerHTML = `<svg width="${largeur}" height="${hauteur}" viewBox="${boite}" aria-hidden="true">${chemins}</svg>`;
  return modele.content.firstElementChild;
}

const cadenas = (largeur, hauteur, couleur = '#1C1C1E') => svg(
  `<rect x="1.5" y="8.5" width="15" height="10.5" rx="3" fill="${couleur}"/><path d="M5 8.5V6a4 4 0 0 1 8 0v2.5" fill="none" stroke="${couleur}" stroke-width="2.4"/>`,
  { boite: '0 0 18 20', largeur, hauteur },
);
const coche = () => svg('<path d="m2 7.5 3.3 3.3L12 3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>', { boite: '0 0 14 14', largeur: 14, hauteur: 14 });

const bouton = (classe, texte, clic, attrs = {}) => el('button', {
  type: 'button', className: classe, text: texte, attrs, on: { click: clic },
});

/** Liens CGV, Confidentialité et Mentions légales (adresses de la configuration). */
export function liensLegaux() {
  const legal = getEntreprise()?.legal ?? {};
  const liens = [['CGV', legal.cgv], ['Confidentialité', legal.confidentialite], ['Mentions légales', legal.mentions]]
    .filter(([, url]) => typeof url === 'string' && url !== '');
  if (liens.length === 0) return null;
  return el('nav', { className: 'pf-legal', attrs: { 'aria-label': 'Informations légales' } }, liens.map(([texte, url]) => (
    el('a', { text: texte, attrs: { href: url, target: '_blank', rel: 'noopener' } })
  )));
}

/* ----------------------------------------------------------------- fenêtres */

function fermerFenetre() {
  if (!fenetre) return;
  fenetre.noeud.remove();
  fenetre = null;
}

/** Fenêtre de verre ; sur téléphone, feuille ou fenêtre pleine largeur (CSS). */
export function ouvrirFenetre(type, { titre, classe = '', fond = false, surFermeture = null }) {
  fermerFenetre();
  const corps = el('div', { className: 'pf-corps' });
  const croix = bouton('pf-fermer', '', () => {
    fermerFenetre();
    surFermeture?.();
  }, { 'aria-label': 'Fermer' });
  croix.append(el('i'));
  const section = el('section', { className: `pf-win pf-win--${type} ${classe}`, attrs: { role: 'dialog', 'aria-label': titre } }, [
    el('div', { className: 'pf-tb' }, [el('strong', { text: titre }), croix]),
    corps,
  ]);
  const noeud = el('div', { className: `pf-couche${fond ? ' pf-couche--fond' : ''}` }, [section]);
  if (voile) noeud.style.zIndex = '1120'; // factures et paiement restent accessibles compte désactivé
  document.body.append(noeud);
  fenetre = { type, noeud };
  return corps;
}

export function fermerFenetresForfait() {
  fermerFenetre();
}

/* -------------------------------------------------------------- chargement */

/** Relit l'état du forfait (encadrement) et le range dans l'entreprise en mémoire. */
export async function rafraichirForfait() {
  if (!encadrement()) return forfait();
  const etat = await apiRequest('forfait.etat', {});
  const entreprise = getEntreprise();
  if (entreprise) entreprise.forfait = etat;
  majForfait();
  return etat;
}

/* ------------------------------------------------------------ Mon forfait */

export async function ouvrirMonForfait({ choisi = null, notice = '' } = {}) {
  if (!encadrement()) return;
  let etat;
  try {
    etat = await rafraichirForfait();
  } catch (erreur) {
    showToast(erreur?.message ?? 'Une erreur est survenue. Réessayez.');
    return;
  }
  const admin = role() === 'admin';
  const paye = NOMS[etat.code] !== undefined;
  const facturation = etat.facturation ?? {};
  const actifs = etat.usage?.chauffeurs ?? 0;
  const minimum = Math.max(2, actifs);
  const choix = {
    n: Math.min(20, Math.max(minimum, facturation.chauffeurs ?? 3)),
    annuel: facturation.periodicite === 'annuel',
    onglet: choisi ?? (paye ? etat.code : 'pro'),
  };
  const corps = ouvrirFenetre('forfait', { titre: 'Mon forfait' });

  const prixParMois = (code) => (choix.annuel ? Math.round(etat.prix[code].annuel / 12) : etat.prix[code].mensuel);
  const identique = (code) => code === etat.code && (!facturation.abonnementStripe
    || (choix.n === facturation.chauffeurs && choix.annuel === (facturation.periodicite === 'annuel')));
  const libelle = (code) => {
    if (identique(code)) return 'Forfait actuel';
    if (paye && code === etat.code) return 'Enregistrer';
    if (paye && RANG[code] < RANG[etat.code]) return `Revenir à ${NOMS[code]}`;
    return 'Choisir';
  };
  const choisir = (code) => ouvrirCommande(etat, { forfait: code, chauffeurs: choix.n, periodicite: choix.annuel ? 'annuel' : 'mensuel' });

  const entete = () => {
    if (etat.statut === 'lecture_seule' && etat.essaiRefuse) return ['Cette entreprise a déjà utilisé son essai gratuit.', 'Choisissez un forfait pour commencer.'];
    if (etat.statut === 'lecture_seule' && etat.code === 'essai') return ['Votre essai est terminé.', `Vos données sont gardées jusqu’au ${dateLongue(etat.donneesJusquau)}. Choisissez un forfait pour reprendre.`];
    if (etat.statut === 'lecture_seule') return ['Votre forfait est terminé.', 'Choisissez un forfait pour reprendre.'];
    if (etat.code === 'essai') {
      const j = etat.joursRestants ?? 0;
      return [`Il vous reste ${j} jour${j > 1 ? 's' : ''}.`, `Essai gratuit jusqu’au ${dateLongue(etat.finLe, true)}.`];
    }
    if (facturation.impayeDepuis) return [NOMS[etat.code], 'Paiement à régler.'];
    let detail = 'Actif.';
    if (etat.finLe) detail = facturation.abonnementStripe ? `Actif. Prochaine échéance le ${dateLongue(etat.finLe)}.` : `Offert jusqu’au ${dateLongue(etat.finLe)}.`;
    else if (facturation.mode === 'offert') detail = 'Offert, sans date de fin.';
    if (facturation.resiliationLe) detail = `Résilié. Accès jusqu’au ${dateLongue(facturation.resiliationLe)}.`;
    if (facturation.prelevementEnCours) detail += ' Prélèvement en cours.';
    return [NOMS[etat.code] ?? etat.nom, detail];
  };

  const lignesUsage = () => {
    const u = etat.usage ?? {};
    const limite = etat.limites ?? {};
    const lignes = [['Chauffeurs', u.chauffeurs, limite.chauffeurs]];
    if (etat.code === 'essai') {
      lignes.push(['Comptes bureau', u.comptes_bureau, limite.comptes_bureau], ['Tournées créées', u.tournees, limite.tournees]);
    }
    lignes.push(['Points', u.points, limite.points]);
    return el('div', { className: 'pf-carte pf-usage' }, lignes.map(([nom, valeur, max]) => {
      const part = max ? Math.min(1, (valeur ?? 0) / max) : 0.06;
      const ton = max && part >= 1 ? ' pf-jauge--rouge' : max && part >= 0.8 ? ' pf-jauge--orange' : '';
      return el('div', { className: 'pf-usage__ligne' }, [
        el('div', {}, [
          el('span', { text: nom }),
          el('strong', { text: max ? `${valeur ?? 0} sur ${max.toLocaleString('fr-FR')}` : `${valeur ?? 0}, illimité` }),
        ]),
        el('div', { className: `pf-jauge${ton}` }, [el('i', { style: { width: `${part * 100}%` } })]),
      ]);
    }));
  };

  const compteur = () => el('div', { className: 'pf-compteur' }, [
    el('span', { text: 'Chauffeurs' }),
    bouton('pf-btn pf-rond', '−', () => { choix.n = Math.max(minimum, choix.n - 1); dessiner(); }, { 'aria-label': 'Un chauffeur de moins' }),
    el('strong', { text: String(choix.n), attrs: { 'aria-live': 'polite' } }),
    bouton('pf-btn pf-rond', '+', () => { choix.n = Math.min(20, choix.n + 1); dessiner(); }, { 'aria-label': 'Un chauffeur de plus' }),
  ]);

  const periodicite = () => el('div', { className: 'pf-carte pf-segment', attrs: { role: 'group', 'aria-label': 'Facturation' } }, [
    bouton('', 'Mensuel', () => { choix.annuel = false; dessiner(); }, { 'aria-pressed': String(!choix.annuel) }),
    bouton('', 'Annuel, -10 %', () => { choix.annuel = true; dessiner(); }, { 'aria-pressed': String(choix.annuel) }),
  ]);

  const avantages = (code) => el('div', { className: 'pf-avantages' }, AVANTAGES[code].map((texte) => el('div', {}, [coche(), el('span', { text: texte })])));

  const carte = (code) => {
    const actuel = code === etat.code;
    const enAvant = code === (paye ? etat.code : 'pro');
    const etiquette = actuel ? 'Actuel' : (!paye && code === 'pro' ? 'Recommandé' : '');
    return el('article', { className: `pf-carte pf-plan${enAvant ? ' pf-plan--fort' : ''}` }, [
      el('div', { className: 'pf-plan__tete' }, [
        el('h2', { text: NOMS[code] }),
        etiquette ? el('span', { className: `pf-etiquette${actuel ? ' pf-etiquette--actuel' : ''}`, text: etiquette }) : null,
      ]),
      admin ? el('div', { className: 'pf-prix', text: euros(prixParMois(code)) }) : null,
      admin ? el('div', { className: 'pf-sous', text: 'HT par chauffeur et par mois' }) : null,
      admin ? el('div', { className: 'pf-total' }, [el('strong', { text: `${euros(prixParMois(code) * choix.n)} HT par mois` })]) : null,
      avantages(code),
      admin
        ? bouton('pf-plan__bouton', libelle(code), () => choisir(code), identique(code) ? { disabled: 'disabled' } : {})
        : null,
    ]);
  };

  function dessiner() {
    const [titre, detail] = entete();
    const actions = [];
    if (admin && etat.prevu) {
      actions.push(el('p', { className: 'pf-note', text: `${etat.prevu.nom} prendra le relais le ${dateLongue(etat.prevu.le)}.` }));
      actions.push(bouton('pf-btn', 'Annuler ce changement', () => agir('forfait.changement.annuler')));
    }
    if (admin && facturation.impayeDepuis) actions.push(bouton('pf-btn pf-btn--noir', 'Régler le paiement', () => reglerPaiement()));
    const demander = admin ? null : el('p', { className: 'pf-note', text: 'Demandez à votre administrateur.' });
    const factures = admin && (paye || facturation.abonnementStripe)
      ? bouton('pf-btn', 'Factures et paiement', () => import('./factures.js').then((m) => m.ouvrirFactures()))
      : null;

    if (mobile()) {
      const code = choix.onglet;
      corps.replaceChildren(...[
        el('div', { className: 'pf-entete' }, [el('h1', { text: titre }), el('div', { text: detail })]),
        ...actions,
        el('div', { className: 'pf-carte pf-segment pf-onglets', attrs: { role: 'group', 'aria-label': 'Forfaits' } }, Object.keys(NOMS).map((c) => (
          bouton('', NOMS[c], () => { choix.onglet = c; dessiner(); }, { 'aria-pressed': String(c === code) })
        ))),
        el('div', { className: 'pf-carte pf-plan pf-plan--mobile' }, [
          admin ? el('div', { className: 'pf-prix', text: euros(prixParMois(code)) }) : null,
          admin ? el('div', { className: 'pf-sous', text: 'HT par chauffeur et par mois' }) : null,
          avantages(code),
          admin ? periodicite() : null,
          admin ? compteur() : null,
        ]),
        admin
          ? bouton('pf-btn pf-btn--noir pf-btn--plein', identique(code) ? 'Forfait actuel' : `Choisir, ${euros(prixParMois(code) * choix.n)} HT par mois`, () => choisir(code), identique(code) ? { disabled: 'disabled' } : {})
          : demander,
        lignesUsage(),
        factures,
        liensLegaux(),
      ].filter(Boolean));
      return;
    }

    corps.replaceChildren(
      el('div', { className: 'pf-gauche' }, [
        el('div', { className: 'pf-entete' }, [el('h1', { text: titre }), el('div', { text: detail })]),
        lignesUsage(),
        ...actions,
        demander,
        factures,
        el('div', { className: 'pf-mention' }, [
          document.createTextNode('Comptes administrateur, dispatcher et préparateur inclus. Plus de 20 chauffeurs : sur devis.'),
          liensLegaux(),
        ]),
      ]),
      el('div', { className: 'pf-droite' }, [
        admin ? el('div', { className: 'pf-reglages' }, [compteur(), periodicite()]) : null,
        el('div', { className: 'pf-plans' }, Object.keys(NOMS).map(carte)),
      ]),
    );
  }

  dessiner();
  if (notice) notifier(notice);
}

async function agir(action, corps = {}) {
  try {
    await apiRequest(action, corps);
    await ouvrirMonForfait();
  } catch (erreur) {
    showToast(erreur?.message ?? 'Une erreur est survenue. Réessayez.');
  }
}

/** Ouvre la facture à régler sur la page de Stripe, sinon « Mon forfait ». */
async function reglerPaiement() {
  try {
    const data = await apiRequest('forfait.regler', {});
    if (data?.url) {
      location.assign(data.url);
      return;
    }
  } catch (erreur) {
    showToast(erreur?.message ?? 'Une erreur est survenue. Réessayez.');
  }
  void ouvrirMonForfait();
}

function notifier(message) {
  const noeud = el('div', { className: 'pf-notice', attrs: { role: 'status' } }, [
    svg('<circle cx="13" cy="13" r="13" fill="#1E7B36"/><path d="m8 13.5 3.5 3.5 7-7.5" fill="none" stroke="#FFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>', { boite: '0 0 26 26', largeur: 26, hauteur: 26 }),
    el('span', { text: message }),
  ]);
  document.body.append(noeud);
  window.setTimeout(() => noeud.remove(), 6000);
}

/* --------------------------------------------------------------- commande */

async function ouvrirCommande(etat, choix) {
  const nom = NOMS[choix.forfait];
  const changement = etat.facturation?.abonnementStripe === true;
  let apercu = null;
  if (changement) {
    try {
      apercu = await apiRequest('forfait.changement.apercu', choix);
    } catch (erreur) {
      showToast(erreur?.message ?? 'Une erreur est survenue. Réessayez.');
      return;
    }
  }
  const annuel = choix.periodicite === 'annuel';
  const unitaire = etat.prix[choix.forfait][choix.periodicite];
  const ht = unitaire * choix.chauffeurs;
  const taux = Number(etat.tauxTva ?? 20);
  const tva = Math.round((ht * taux) / 100);
  const reduction = apercu !== null && apercu.immediat === false;
  const verbe = reduction ? 'Revenir à ' : 'Passer à ';
  const corps = ouvrirFenetre('commande', { titre: `${verbe}${nom}`, fond: true, surFermeture: () => void ouvrirMonForfait() });
  let moyen = 'sepa_debit';

  const ligne = (a, b, fort = false) => el('div', { className: fort ? 'pf-ligne pf-ligne--fort' : 'pf-ligne' }, [el('span', { text: a }), el('span', { text: b })]);
  const facture = [
    ligne(annuel
      ? `${accord(choix.chauffeurs, 'chauffeur')} × ${euros(Math.round(unitaire / 12))} × 12 mois`
      : `${accord(choix.chauffeurs, 'chauffeur')} × ${euros(unitaire)}`, `${euros(ht)} HT`),
    ligne(`TVA ${taux.toLocaleString('fr-FR')} %`, euros(tva)),
    ligne(annuel ? 'Total pour 12 mois' : 'Total par mois', `${euros(ht + tva)} TTC`, true),
  ];
  if (apercu?.immediat && apercu.ttc !== undefined) facture.push(ligne('À payer aujourd’hui', `${euros(apercu.ttc)} TTC`, true));

  const moyens = el('div', { className: 'pf-moyens', attrs: { role: 'radiogroup', 'aria-label': 'Moyen de paiement' } });
  const majMoyens = () => moyens.replaceChildren(...[['sepa_debit', 'Prélèvement SEPA', 'Avec votre IBAN'], ['card', 'Carte bancaire', 'Visa, Mastercard, CB']].map(([id, titre, detail]) => (
    el('button', {
      type: 'button', className: 'pf-carte pf-moyen', attrs: { role: 'radio', 'aria-checked': String(moyen === id) },
      on: { click: () => { moyen = id; majMoyens(); } },
    }, [el('strong', { text: titre }), el('span', { text: detail })])
  )));
  majMoyens();

  const phrase = (fort, texte) => el('div', {}, [el('strong', { text: fort }), document.createTextNode(` ${texte}`)]);
  const textes = reduction
    ? [phrase(`Le ${dateLongue(apercu.date)}.`, `Vous gardez ${NOMS[etat.code]} jusque-là. Rien n’est supprimé.`)]
    : [phrase('Ouvert tout de suite.', 'Vos points, tournées et comptes restent en place.')];
  if (!changement) {
    textes.push(
      phrase('Une facture à chaque paiement,', 'envoyée par e-mail et gardée dans l’application.'),
      phrase('Sans engagement.', 'Renouvelé à chaque échéance, résiliable avant la suivante.'),
    );
  }

  const payer = bouton('pf-btn pf-btn--noir pf-btn--plein', changement ? 'Confirmer' : `Payer ${euros(ht + tva)} TTC`, async () => {
    payer.disabled = true;
    try {
      if (changement) {
        const reponse = await apiRequest('forfait.changer', { ...choix, proration_date: apercu?.prorationDate });
        // La banque demande une confirmation : page Stripe de la facture.
        if (reponse?.url) { location.assign(reponse.url); return; }
        await ouvrirMonForfait({ notice: reduction ? `${nom} prendra le relais le ${dateLongue(apercu.date)}.` : `${nom} est actif. Votre facture arrive par e-mail.` });
        return;
      }
      const data = await apiRequest('forfait.payer', { ...choix, moyen });
      location.assign(data.url);
    } catch (erreur) {
      payer.disabled = false;
      showToast(erreur?.message ?? 'Une erreur est survenue. Réessayez.', { tone: 'error' });
    }
  });

  const legal = getEntreprise()?.legal ?? {};
  corps.replaceChildren(
    el('h1', { text: `${verbe}${nom}` }),
    el('div', { className: 'pf-carte pf-lignes' }, facture),
    ...(changement ? [] : [moyens]),
    el('div', { className: 'pf-textes' }, textes),
    el('div', { className: 'pf-actions' }, [bouton('pf-btn', 'Annuler', () => void ouvrirMonForfait()), payer]),
    ...(changement ? [] : [el('p', { className: 'pf-note' }, [
      document.createTextNode('Paiement sécurisé sur la page de Stripe. En payant, vous acceptez les '),
      el('a', { text: 'conditions générales de vente', attrs: { href: legal.cgv ?? '#', target: '_blank', rel: 'noopener' } }),
      document.createTextNode('.'),
    ])]),
  );
}

/** Retour de Stripe : rien n'est activé ici, on attend que le serveur l'ait confirmé. */
async function attendrePaiement() {
  const corps = ouvrirFenetre('commande', { titre: 'Paiement', fond: true });
  corps.replaceChildren(el('h1', { text: 'Nous vérifions votre paiement…' }));
  for (let essai = 0; essai < 40 && fenetre?.type === 'commande'; essai += 1) {
    const etat = await rafraichirForfait().catch(() => null);
    if (etat && NOMS[etat.code] && etat.facturation?.abonnementStripe) {
      await ouvrirMonForfait({ notice: `${NOMS[etat.code]} est actif. Votre facture arrive par e-mail.` });
      return;
    }
    await new Promise((suite) => { window.setTimeout(suite, 3000); });
  }
  if (fenetre?.type === 'commande') {
    corps.append(el('p', { className: 'pf-note', text: 'La confirmation prend plus de temps que prévu. Votre forfait s’activera dès sa réception.' }));
  }
}

/* -------------------------------------------------------------- cadenas */

export function ouvrirVerrou(fonction) {
  const cle = VERROUS[fonction] ? fonction : ALIAS[fonction];
  if (!VERROUS[cle] || !encadrement()) return;
  const [titre, plan, accroche, detail] = VERROUS[cle];
  const admin = role() === 'admin';
  const corps = ouvrirFenetre('verrou', { titre, fond: mobile() });
  const prix = forfait()?.prix?.[plan]?.mensuel;
  const flou = el('div', { className: 'pf-flou', attrs: { 'aria-hidden': 'true' } }, Array.from({ length: 6 }, () => el('div', { className: 'pf-carte' }, [el('i'), el('i')])));
  const carte = el('div', { className: 'pf-verrou' }, [
    el('div', { className: 'pf-verrou__icone' }, [cadenas(28, 32, '#FFFFFF')]),
    el('h1', { text: accroche }),
    detail ? el('p', { text: detail }) : null,
    admin && prix ? el('div', { className: 'pf-verrou__prix' }, [el('strong', { text: euros(prix) }), el('span', { text: 'HT par chauffeur et par mois' })]) : null,
    admin
      ? el('div', { className: 'pf-actions' }, [
        bouton('pf-btn pf-btn--noir pf-btn--plein', `Passer à ${NOMS[plan]}`, () => void ouvrirMonForfait({ choisi: plan })),
        mobile()
          ? bouton('pf-btn pf-btn--texte', 'Plus tard', fermerFenetre)
          : bouton('pf-btn', 'Comparer', () => void ouvrirMonForfait()),
      ])
      : el('p', { className: 'pf-note', text: 'Demandez à votre administrateur.' }),
  ]);
  corps.replaceChildren(flou, carte);
}

/* ---------------------------------------------------------- Bien démarrer */

function ouvrirDepot() {
  setState({
    screen: SCREENS.ADD, addMode: 'depot', addTab: 'single', returnScreen: SCREENS.SETTINGS,
    singleQuery: '', singleResults: [], singleStatus: 'idle', selectedResult: null, scan: null, error: null,
  });
}

export async function ouvrirBienDemarrer() {
  if (role() !== 'admin') return;
  let etat;
  try {
    etat = await rafraichirForfait();
  } catch (erreur) {
    showToast(erreur?.message ?? 'Une erreur est survenue. Réessayez.');
    return;
  }
  const d = etat.demarrage;
  if (!d) return;
  const fermerPourDeBon = () => void apiRequest('forfait.demarrage.fermer', {}).catch(() => {});
  const corps = ouvrirFenetre('demarrage', { titre: 'Bien démarrer', surFermeture: fermerPourDeBon });
  const essai = etat.code === 'essai';
  const limite = etat.limites ?? {};
  const usage = etat.usage ?? {};
  const restantChauffeurs = limite.chauffeurs ? Math.max(0, limite.chauffeurs - (usage.chauffeurs ?? 0)) : null;
  const restantBureau = limite.comptes_bureau ? Math.max(0, limite.comptes_bureau - (usage.comptes_bureau ?? 0)) : null;
  const aller = (suite) => () => {
    fermerFenetre();
    suite();
  };

  const taches = [
    [d.depot, 'Votre dépôt', d.depotAdresse ?? 'Là d’où partent vos tournées', 'Renseigner', aller(ouvrirDepot)],
    [d.comptes, 'Ajoutez vos comptes', restantChauffeurs === null ? 'Chauffeurs, dispatchers, préparateurs' : texteComptesRestants(restantChauffeurs, restantBureau), 'Inviter', aller(() => import('./equipe-actions.js').then((m) => m.ouvrirEquipe()))],
    [d.points, 'Ajoutez vos points', limite.points ? `Jusqu’à ${limite.points.toLocaleString('fr-FR')}, un par un ou depuis Excel` : 'Un par un ou depuis Excel', 'Ajouter', aller(() => setState({ screen: SCREENS.POINTS }))],
    [d.tournee, 'Créez votre première tournée', essai ? `${limite.tournees} tournées pendant l’essai, ${limite.arrets} arrêts par tournée` : 'Vos tournées types', 'Créer', aller(() => setState({ screen: SCREENS.TOURTYPES }))],
  ];
  const suivante = taches.findIndex(([fait]) => !fait);
  const restants = etat.joursRestants ?? 0;
  const verrous = ['repartition', 'preuves', 'lettre_voiture', 'statistiques', 'preparation', 'magasin'].filter((f) => !fonctionOuverte(f));

  corps.replaceChildren(...[
    el('h1', { text: `Bienvenue, ${String(getUtilisateur()?.nom ?? '').split(' ')[0]}.` }),
    essai ? el('div', { className: 'pf-carte pf-essai' }, [
      el('div', {}, [el('strong', { text: '14 jours d’essai' }), el('span', { text: `jusqu’au ${dateLongue(etat.finLe, true)}` })]),
      el('div', { className: 'pf-jours', attrs: { 'aria-hidden': 'true' } }, Array.from({ length: 14 }, (_, i) => el('i', { className: i < 14 - restants ? 'pf-jour--passe' : '' }))),
    ]) : null,
    el('div', { className: 'pf-carte pf-taches' }, taches.map(([fait, titre, detail, action, clic], i) => el('div', { className: 'pf-tache' }, [
      el('span', { className: `pf-puce${fait ? ' pf-puce--faite' : i === suivante ? ' pf-puce--active' : ''}`, text: fait ? '✓' : String(i + 1) }),
      el('div', {}, [el('strong', { text: titre }), el('span', { text: detail })]),
      fait ? null : bouton(i === suivante ? 'pf-btn pf-btn--noir' : 'pf-btn', action, clic),
    ]))),
    verrous.length === 0 ? null : el('div', {}, [
      el('div', { className: 'pf-sous-titre', text: 'À débloquer avec un forfait' }),
      el('div', { className: 'pf-verrouilles' }, verrous.map((f) => el('button', {
        type: 'button', className: 'pf-carte', on: { click: () => ouvrirVerrou(f) },
      }, [cadenas(18, 20), el('span', {}, [el('strong', { text: VERROUS[f][0] }), el('small', { text: NOMS[VERROUS[f][1]] })])]))),
    ]),
  ].filter(Boolean));
}

/* ------------------------------------------------------------- Entreprise */

const LIVRAISONS = [['magasins', 'Magasins'], ['boutiques', 'Boutiques'], ['les_deux', 'Les deux']];

export async function ouvrirEntreprise() {
  if (role() !== 'admin') return;
  let donnees;
  try {
    donnees = await apiRequest('entreprise.lire', {});
  } catch (erreur) {
    showToast(erreur?.message ?? 'Une erreur est survenue. Réessayez.');
    return;
  }
  const corps = ouvrirFenetre('entreprise', { titre: 'Entreprise' });

  const sirenAffiche = (siren) => el('span', { className: 'pf-siren' }, [
    document.createTextNode(String(siren).replace(/(\d{3})(?=\d)/g, '$1 ')),
    cadenas(14, 16, '#55555B'),
  ]);

  const voir = () => {
    const ligne = (nom, valeur) => el('div', { className: 'pf-info' }, [el('span', { text: nom }), typeof valeur === 'string' ? el('span', { text: valeur }) : valeur]);
    const groupe = (titre, lignes) => el('div', {}, [el('h2', { text: titre }), el('div', { className: 'pf-carte pf-infos' }, lignes)]);
    const depot = el('button', {
      type: 'button', className: 'pf-info pf-info--lien',
      on: { click: () => { fermerFenetre(); ouvrirDepot(); } },
    }, [el('span', { text: 'Dépôt' }), el('span', { text: donnees.depot_label || 'À renseigner' })]);
    corps.replaceChildren(
      el('div', { className: 'pf-titre' }, [el('h1', { text: donnees.nom ?? '' }), bouton('pf-btn pf-btn--noir', 'Modifier', modifier)]),
      groupe('Identité', [
        ligne('Numéro SIREN', donnees.siren ? sirenAffiche(donnees.siren) : 'Non renseigné'),
        ligne('Adresse du siège', donnees.adresse_siege || 'Non renseignée'),
        ligne('TVA intracommunautaire', donnees.tva_intra || 'Non renseignée'),
      ]),
      groupe('Contact', [
        ligne('Téléphone', donnees.telephone || 'Non renseigné'),
        ligne('E-mail des factures', donnees.email_facturation || String(getUtilisateur()?.email ?? '')),
      ]),
      groupe('Activité', [depot, ligne('Livraisons', (LIVRAISONS.find(([id]) => id === donnees.type_livraison)?.[1] === 'Les deux' ? 'Magasins et boutiques' : LIVRAISONS.find(([id]) => id === donnees.type_livraison)?.[1]) ?? 'Non renseigné')]),
    );
  };

  function modifier() {
    let type = donnees.type_livraison;
    const champs = {};
    const champ = (cle, libelle, { type: genre = 'text', indice = '', large = false } = {}) => {
      champs[cle] = el('input', { className: 'pf-saisie', attrs: { type: genre, value: donnees[cle] ?? '', placeholder: indice } });
      return el('label', { className: large ? 'pf-champ pf-champ--large' : 'pf-champ' }, [el('span', { text: libelle }), champs[cle]]);
    };
    const siren = donnees.siren
      ? el('div', { className: 'pf-champ' }, [
        el('span', { text: 'Numéro SIREN' }),
        el('div', { className: 'pf-fige' }, [sirenAffiche(donnees.siren), el('a', { text: 'Nous écrire', attrs: { href: `mailto:${CONTACT}` } })]),
      ])
      : champ('siren', 'Numéro SIREN');
    const radios = el('div', { className: 'pf-radios', attrs: { role: 'radiogroup', 'aria-label': 'Vous livrez' } });
    const majRadios = () => radios.replaceChildren(...LIVRAISONS.map(([id, libelle]) => (
      bouton('pf-radio', libelle, () => { type = id; majRadios(); }, { role: 'radio', 'aria-checked': String(type === id) })
    )));
    majRadios();
    const erreurTexte = el('p', { className: 'pf-erreur', attrs: { role: 'alert' } });
    const enregistrer = bouton('pf-btn pf-btn--noir', 'Enregistrer', async () => {
      enregistrer.disabled = true;
      const envoi = { type_livraison: type };
      for (const [cle, entree] of Object.entries(champs)) envoi[cle] = entree.value;
      try {
        const data = await apiRequest('entreprise.modifier', envoi);
        donnees = data.entreprise;
        const entreprise = getEntreprise();
        if (entreprise) entreprise.nom = donnees.nom;
        voir();
        notifier(data.emailEnvoye
          ? 'Informations enregistrées. Une confirmation est envoyée par e-mail.'
          : 'C’est fait, mais l’e-mail n’est pas parti.');
      } catch (erreur) {
        erreurTexte.textContent = erreur?.message ?? 'Une erreur est survenue. Réessayez.';
        enregistrer.disabled = false;
      }
    });
    corps.replaceChildren(
      el('h1', { text: 'Modifier l’entreprise' }),
      el('div', { className: 'pf-formulaire' }, [
        champ('nom', 'Nom de l’entreprise'),
        siren,
        champ('adresse_siege', 'Adresse du siège', { large: true }),
        champ('tva_intra', 'TVA intracommunautaire', { indice: 'Facultatif' }),
        champ('telephone', 'Téléphone', { type: 'tel' }),
        champ('email_facturation', 'E-mail des factures', { type: 'email', large: true }),
      ]),
      el('div', { className: 'pf-champ' }, [el('span', { text: 'Vous livrez' }), radios]),
      el('p', { className: 'pf-note', text: 'Les prochaines factures prendront ces informations. Les factures déjà émises ne changent pas.' }),
      erreurTexte,
      el('div', { className: 'pf-actions pf-actions--fin' }, [bouton('pf-btn', 'Annuler', voir), enregistrer]),
    );
  }

  voir();
}

/* ------------------------------------------------- pastille, cadenas, états */

function pastille(etat) {
  if (!etat || !encadrement() || getApercu() !== null) return null;
  if (etat.code === 'interne') return getUtilisateur()?.proprietaire ? ['Accès illimité', '#1E7B36'] : null;
  if (etat.facturation?.impayeDepuis || etat.statut === 'tolerance') return ['Paiement à régler', '#C77700'];
  if (etat.statut === 'lecture_seule') return [etat.code === 'essai' ? 'Essai terminé' : 'Forfait terminé', '#D11F2B'];
  if (etat.code === 'essai') {
    const j = etat.joursRestants ?? 0;
    return [`Essai, ${j} jour${j > 1 ? 's' : ''}`, '#1C1C1E'];
  }
  return [NOMS[etat.code] ?? etat.nom, '#1E7B36'];
}

function majPastilles(etat) {
  const contenu = pastille(etat);
  const bureau = document.body.classList.contains('role-bureau');
  const cibles = [
    ['pf-pastille-barre', document.querySelector('#pl-menubar .pl-mb-droite'), 'pf-pill'],
    ['pf-pastille-mobile', document.getElementById('bureau-root'), 'pf-pill pf-pill--mobile'],
  ];
  for (const [id, parent, classe] of cibles) {
    let noeud = document.getElementById(id);
    if (!contenu || !bureau || !parent) {
      noeud?.remove();
      continue;
    }
    if (!noeud) {
      noeud = el('button', {
        type: 'button', className: classe, attrs: { id }, on: {
          click: () => {
            if (forfait()?.code === 'interne') void import('./administration.js').then((m) => m.ouvrirAdministration());
            else void ouvrirMonForfait();
          },
        },
      }, [el('i'), el('span')]);
      parent.prepend(noeud);
    }
    noeud.querySelector('i').style.background = contenu[1];
    const texte = noeud.querySelector('span');
    if (texte.textContent !== contenu[0]) texte.textContent = contenu[0];
  }
}

const DOCK_VERROUS = { repartition: 'repartition', stats: 'statistiques', produits: 'produits_saisie', colis: 'preuves', consignes: 'preuves' };

function majCadenasDock() {
  for (const [cle, fonction] of Object.entries(DOCK_VERROUS)) {
    const item = document.querySelector(`#lg-dock .di[data-cle="${cle}"]`);
    if (!item) continue;
    const verrouille = encadrement() && !fonctionOuverte(fonction);
    let marque = item.querySelector('.pf-marque');
    if (verrouille && !marque) {
      marque = el('span', { className: 'pf-marque', attrs: { 'aria-hidden': 'true' } }, [cadenas(12, 13, '#0A0A0A')]);
      item.querySelector('.ic')?.after(marque);
    } else if (!verrouille) {
      marque?.remove();
    }
    item.dataset.verrou = verrouille ? fonction : '';
  }
}

function majBandeau(etat) {
  const visible = etat?.statut === 'lecture_seule' && encadrement() && document.body.classList.contains('role-bureau');
  if (!visible) {
    bandeau?.remove();
    bandeau = null;
    return;
  }
  const texte = etat.code === 'essai' || !etat.code
    ? 'Essai terminé : consultation et export seulement.'
    : 'Forfait terminé : consultation et export seulement.';
  if (!bandeau) {
    bandeau = el('div', { className: 'pf-bandeau', attrs: { role: 'status' } });
    document.body.append(bandeau);
  }
  if (bandeau.textContent !== texte) bandeau.textContent = texte;
}

function tourneeEnCours() {
  return ['in_progress', 'paused'].includes(getState().liveTour?.status);
}

async function reessayer() {
  try {
    const data = await apiRequest('auth.me', {});
    if (data?.entreprise?.forfait?.statut !== 'desactivee') location.reload();
    else showToast('L’accès est toujours en pause.');
  } catch (erreur) {
    showToast(erreur?.message ?? 'Une erreur est survenue. Réessayez.');
  }
}

export const MESSAGE_PAUSE = 'Compte en pause. Contactez votre responsable.';

/** Chauffeur en lecture seule sans tournée commencée : rien ne se prépare ni ne se calcule. */
export function chauffeurEnPause() {
  return role() === 'chauffeur' && forfait()?.statut === 'lecture_seule' && !tourneeEnCours();
}

/** Range le statut reçu du serveur et redessine l'écran. */
function rangerStatut(etat) {
  const entreprise = getEntreprise();
  if (!entreprise || !etat) return;
  entreprise.forfait = etat;
  setState({});
}

let relecturePause = null;
/** En pause, le statut est relu : tout se débloque dès que le serveur le redit actif. */
function relirePause() {
  if (!chauffeurEnPause() || relecturePause) return;
  relecturePause = apiRequest('auth.me', {})
    .then((data) => rangerStatut(data?.entreprise?.forfait))
    .catch(() => {})
    .finally(() => { relecturePause = null; });
}

/** Entreprise désactivée : seul cet écran reste, sans fermer la session ni vider la file d'envoi. */
function majVoileDesactive(etat) {
  const bloque = etat?.statut === 'desactivee' && getUtilisateur() !== null
    && !(role() === 'chauffeur' && tourneeEnCours());
  if (!bloque) {
    voile?.remove();
    voile = null;
    return;
  }
  if (voile) return;
  fermerFenetre();
  const admin = role() === 'admin';
  const motif = etat.desactive?.motif ?? 'autre';
  const paiement = motif === 'paiement';
  const plein = (classe, texte, clic) => bouton(`pf-btn pf-btn--plein ${classe}`, texte, clic);
  const sortir = bouton('pf-btn pf-btn--texte', 'Se déconnecter', () => void import('./screens/settings.js').then((m) => m.deconnexion()));
  const contenu = admin
    ? [
      el('h1', { text: `L’accès ${getEntreprise()?.nom ? `de ${getEntreprise().nom}` : 'de votre entreprise'} est désactivé.` }),
      el('p', { text: `Motif : ${MOTIFS[motif] ?? motif}. Vos données sont gardées${paiement ? ' et tout se rouvre dès que le paiement est réglé' : ''}.` }),
      etat.desactive?.message ? el('p', { text: etat.desactive.message }) : null,
      paiement ? plein('pf-btn--noir', 'Régler le paiement', () => void reglerPaiement()) : null,
      paiement ? plein('', 'Voir les factures', () => void import('./factures.js').then((m) => m.ouvrirFactures())) : null,
      el('a', { className: 'pf-btn pf-btn--plein', text: 'Nous écrire', attrs: { href: `mailto:${CONTACT}` } }),
      sortir,
    ]
    : [
      el('h1', { text: 'L’application est en pause.' }),
      el('p', { text: 'Votre entreprise n’a plus accès à Prime Logistics pour le moment. Contactez votre responsable.' }),
      plein('pf-btn--noir', 'Réessayer', () => void reessayer()),
      sortir,
    ];
  voile = el('div', { className: 'pf-bloque', attrs: { role: 'alertdialog', 'aria-label': 'Accès désactivé' } }, [
    el('img', { attrs: { src: 'assets/brand/prime-logo.svg', alt: 'Prime Logistics' } }),
    el('div', { className: 'pf-bloque__contenu' }, contenu),
  ]);
  document.body.append(voile);
}

/** Appelé à chaque rendu : tout est idempotent et ne touche au DOM que si nécessaire. */
export function majForfait() {
  const etat = forfait();
  majPastilles(etat);
  majCadenasDock();
  majBandeau(etat);
  majVoileDesactive(etat);

  const utilisateur = getUtilisateur();
  if (!utilisateur) {
    compteCharge = null;
    fermerFenetre();
    return;
  }
  if (compteCharge === utilisateur.id || !encadrement() || getApercu() !== null
    || !document.body.classList.contains('role-bureau')) return;
  compteCharge = utilisateur.id;
  void premiereVisite();
}

async function premiereVisite() {
  const etat = await rafraichirForfait().catch(() => null);
  if (!etat || etat.statut === 'desactivee' || etat.code === 'interne') return;
  if (retourPaiement) {
    retourPaiement = false;
    void attendrePaiement();
  } else if (forfaitDemande) {
    const choisi = forfaitDemande;
    forfaitDemande = null;
    void ouvrirMonForfait({ choisi });
  } else if (etat.essaiRefuse && etat.statut === 'lecture_seule') {
    void ouvrirMonForfait();
  } else if (etat.demarrage?.afficher) {
    void ouvrirBienDemarrer();
  }
}

/** Message d'une limite ou d'une lecture seule : la saisie en cours n'est pas touchée. */
function alerteRefus(titre) {
  const admin = role() === 'admin';
  ouvrirAlerte({
    icone: 'warning',
    titre,
    message: admin ? null : 'Demandez à votre administrateur.',
    boutons: admin
      ? [
        { libelle: 'Fermer', role: 'cancel' },
        { libelle: 'Voir les forfaits', role: 'default', onClick: () => void ouvrirMonForfait() },
      ]
      : [{ libelle: 'Fermer', role: 'cancel' }],
  });
}

export function initForfait() {
  if (initialise) return;
  initialise = true;
  window.addEventListener('pl-forfait-refus', (event) => {
    const { code, message, details } = event.detail ?? {};
    if (code === 'ENTREPRISE_DESACTIVEE') {
      const entreprise = getEntreprise();
      if (entreprise) entreprise.forfait = { ...(entreprise.forfait ?? {}), statut: 'desactivee' };
      majForfait();
      return;
    }
    if (code === 'FORFAIT_LECTURE_SEULE' && role() === 'chauffeur') {
      rangerStatut({ ...(forfait() ?? {}), statut: 'lecture_seule' });
      return;
    }
    // Sans geste récent (actualisation en arrière-plan), aucune fenêtre ne s'impose.
    if (!encadrement() || navigator.userActivation?.isActive === false) return;
    window.setTimeout(() => {
      if (code === 'FORFAIT_FONCTION') ouvrirVerrou(details?.fonction);
      else if (code === 'FORFAIT_LIMITE') alerteRefus(message);
      else if (code === 'FORFAIT_LECTURE_SEULE') alerteRefus('Essai terminé : consultation et export seulement.');
    }, 0);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') relirePause(); });
  window.addEventListener('online', relirePause);
  window.setInterval(relirePause, 60_000);
  // Cadenas du Dock : la fenêtre de la fonction remplace l'ouverture de l'écran.
  document.addEventListener('click', (event) => {
    const item = event.target.closest?.('#lg-dock .di[data-verrou]:not([data-verrou=""])');
    if (!item) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    ouvrirVerrou(item.dataset.verrou);
  }, true);
}
