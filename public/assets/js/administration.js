// V1.7 — Administration Prime Logistics (réservée au propriétaire, vérifiée par le serveur).

import { accord } from './ui/format.js';
import { el } from './ui/dom.js';
import { apiRequest } from './api.js';
import { showToast } from './ui/toast.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { ouvrirFenetre } from './forfait.js';

const COULEURS = { G: '#1E6B32', N: '#1C1C1E', B: '#0A55B0', O: '#8A5200', R: '#A3141E' };
const FILTRES = [['toutes', 'Toutes'], ['essai', 'Essai'], ['payant', 'Payant'], ['gratuit', 'Gratuit'], ['regler', 'Paiement à régler'], ['desactivee', 'Désactivée']];
const PLANS = [['essentiel', 'Essentiel', 'Planning et suivi'], ['pro', 'Pro', 'Preuves et statistiques'], ['frais', 'Frais & Magasins', 'Toutes les fonctions']];
const DUREES = [['1', '1 mois'], ['3', '3 mois'], ['6', '6 mois'], ['12', '12 mois'], ['illimite', 'Illimité'], ['date', 'Date précise']];
const ROLES = [['chauffeur', 'Chauffeur'], ['dispatcher', 'Dispatcher'], ['preparateur', 'Préparateur'], ['admin', 'Administrateur']];
const MOTIFS = [['paiement', 'Paiement non reçu'], ['demande', 'Demande du client'], ['usage', 'Usage non conforme'], ['autre', 'Autre motif']];

let corps = null;
let etat = null;

const mobile = () => window.matchMedia('(max-width: 767px)').matches;
const bouton = (classe, texte, clic, attrs = {}) => el('button', { type: 'button', className: classe, text: texte, attrs, on: { click: clic } });
const noir = (texte, clic, attrs) => bouton('pf-btn pf-btn--noir', texte, clic, attrs);
const gris = (texte, clic, attrs) => bouton('pf-btn', texte, clic, attrs);
const etatPuce = (texte, couleur) => {
  const noeud = el('span', { className: 'pa-etat', text: texte });
  noeud.style.color = COULEURS[couleur] ?? COULEURS.N;
  return noeud;
};
const champ = (libelle, attrs = {}) => {
  const saisie = el('input', { className: 'pf-saisie', attrs: { type: 'text', ...attrs } });
  saisie.value = attrs.value ?? '';
  return { noeud: el('label', { className: 'pa-champ' }, [el('span', { text: libelle }), saisie]), saisie };
};
const liste = (libelle, options, valeur) => {
  const saisie = el('select', { className: 'pf-saisie' }, options.map(([v, t]) => el('option', { text: t, attrs: { value: v } })));
  if (valeur) saisie.value = valeur;
  return { noeud: el('label', { className: 'pa-champ' }, [el('span', { text: libelle }), saisie]), saisie };
};

/** Appel serveur : le message de refus est affiché tel quel ; null en cas d'échec. */
async function appel(action, donnees = {}) {
  try {
    return await apiRequest(action, donnees);
  } catch (erreur) {
    showToast(erreur?.message ?? 'Une erreur est survenue. Réessayez.');
    return null;
  }
}

/** Après une écriture : confirmation, ou « Renvoyer » si l'e-mail n'est pas parti. */
function annoncer(resultat, message) {
  if (!resultat) return;
  if (resultat.email === false) {
    ouvrirAlerte({
      icone: 'warning',
      titre: 'C’est fait, mais l’e-mail n’est pas parti.',
      message,
      boutons: [
        { libelle: 'Fermer', role: 'cancel' },
        { libelle: 'Renvoyer', onClick: async () => annoncer(await appel('proprio.email.renvoyer', { journal: resultat.journal }), 'E-mail envoyé.') },
      ],
    });
  } else {
    showToast(message);
  }
  if (resultat.stripeEchec) signalerStripe();
}

function signalerStripe() {
  const id = etat.fiche;
  ouvrirAlerte({
    icone: 'warning',
    titre: 'L’abonnement Stripe n’a pas été arrêté.',
    message: 'L’entreprise est bien désactivée.',
    boutons: [
      { libelle: 'Fermer', role: 'cancel' },
      {
        libelle: 'Réessayer',
        onClick: async () => {
          const r = await appel('proprio.stripe.arreter', { id });
          if (r?.arrete) showToast('Abonnement arrêté.');
          else if (r) signalerStripe();
        },
      },
    ],
  });
}

/* ---------------------------------------------------------------- dialogues */

function dialogue(titre, classe = '') {
  const contenu = el('div', { className: 'pa-dialogue__corps' });
  const fond = el('div', { className: 'pa-fond' }, [
    el('section', { className: `pa-dialogue ${classe}`, attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': titre } }, [
      el('h1', { text: titre }), contenu,
    ]),
  ]);
  const fermer = () => fond.remove();
  fond.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermer(); });
  corps.closest('.pf-couche').append(fond);
  return { contenu, fermer, titrer: (t) => { fond.querySelector('h1').textContent = t; } };
}

/** Choix forfait + durée + chauffeurs, partagé entre « Donner un forfait » et la création. */
function choixForfait(choix, minimum) {
  const noeud = el('div', { className: 'pa-choix' });
  const radio = (options, cle, classe) => el('div', { className: classe, attrs: { role: 'radiogroup' } }, options.map(([v, t, d]) => el('button', {
    type: 'button', className: 'pa-radio', attrs: { role: 'radio', 'aria-checked': String(choix[cle] === v) },
    on: { click: () => { choix[cle] = v; peindre(); } },
  }, [el('strong', { text: t }), d ? el('span', { text: d }) : null])));

  const peindre = () => {
    const date = champ('Jusqu’au', { type: 'date', value: choix.date });
    date.saisie.addEventListener('change', () => { choix.date = date.saisie.value; peindre(); });
    const nom = PLANS.find(([v]) => v === choix.forfait)[1];
    let jusquAu = 'sans date de fin';
    if (choix.duree === 'date') jusquAu = choix.date ? `jusqu’au ${new Date(`${choix.date}T12:00`).toLocaleDateString('fr-FR', { dateStyle: 'long' })}` : 'date à choisir';
    else if (choix.duree !== 'illimite') {
      const fin = new Date();
      fin.setMonth(fin.getMonth() + Number(choix.duree));
      jusquAu = `jusqu’au ${fin.toLocaleDateString('fr-FR', { dateStyle: 'long' })}`;
    }
    const pas = (delta) => { choix.chauffeurs = Math.min(Math.max(20, minimum), Math.max(minimum, choix.chauffeurs + delta)); peindre(); };
    noeud.replaceChildren(
      el('span', { className: 'pa-titre', text: 'Forfait' }),
      radio(PLANS, 'forfait', 'pa-plans'),
      el('span', { className: 'pa-titre', text: 'Durée' }),
      radio(DUREES, 'duree', 'pa-durees'),
      ...(choix.duree === 'date' ? [date.noeud] : []),
      el('div', { className: 'pa-ligne' }, [
        el('strong', { text: 'Chauffeurs' }),
        el('div', { className: 'pf-compteur' }, [
          bouton('pf-btn pf-rond', '−', () => pas(-1), { 'aria-label': 'Un chauffeur de moins' }),
          el('strong', { text: String(choix.chauffeurs), attrs: { 'aria-live': 'polite' } }),
          bouton('pf-btn pf-rond', '+', () => pas(1), { 'aria-label': 'Un chauffeur de plus' }),
        ]),
      ]),
      el('div', { className: 'pf-carte pa-ligne pa-resume' }, [
        el('span', { text: `${nom}, ${choix.chauffeurs} chauffeur${choix.chauffeurs > 1 ? 's' : ''}, ${jusquAu}` }),
        el('strong', { text: '0 €' }),
      ]),
    );
  };
  peindre();
  return noeud;
}

const choixInitial = (chauffeurs) => ({ forfait: 'pro', duree: '3', date: '', chauffeurs });

function dialogueOffrir(f) {
  const d = dialogue(`Donner un forfait à ${f.nom}`);
  const minimum = Math.max(1, f.chauffeursActifs);
  const choix = choixInitial(Math.max(minimum, 3));
  const donner = async (confirmerStripe = false) => {
    const r = await appel('proprio.forfait.offrir', { id: f.id, ...choix, confirmerStripe });
    if (!r) return;
    if (r.confirmation) {
      ouvrirAlerte({
        icone: 'warning',
        titre: 'Abonnement en cours',
        message: r.confirmation,
        boutons: [{ libelle: 'Annuler', role: 'cancel' }, { libelle: 'Continuer', onClick: () => void donner(true) }],
      });
      return;
    }
    d.fermer();
    annoncer(r, `Le forfait est actif chez ${f.nom}.`);
    await montrerFiche(f.id);
  };
  d.contenu.append(
    choixForfait(choix, minimum),
    el('p', { className: 'pa-mail', text: `${f.contact?.nom ?? 'L’administrateur'} reçoit un e-mail avec le forfait et sa durée.` }),
    el('div', { className: 'pf-actions' }, [gris('Annuler', d.fermer), el('div', { className: 'pa-pousse' }, [noir('Activer gratuitement', () => void donner())])]),
  );
}

function dialogueDesactiver(f) {
  const d = dialogue(`Désactiver ${f.nom} ?`);
  let motif = 'paiement';
  const motifs = el('div', { className: 'pa-motifs', attrs: { role: 'radiogroup', 'aria-label': 'Motif' } });
  const peindre = () => motifs.replaceChildren(...MOTIFS.map(([v, t]) => el('button', {
    type: 'button', className: 'pa-radio', attrs: { role: 'radio', 'aria-checked': String(motif === v) },
    on: { click: () => { motif = v; peindre(); } },
  }, [el('strong', { text: t })])));
  peindre();
  const message = el('textarea', { className: 'pf-saisie', attrs: { rows: '3', placeholder: 'Facultatif, ajouté à l’e-mail', maxlength: '500' } });
  const stop = el('input', { attrs: { type: 'checkbox' } });
  stop.checked = true;
  d.contenu.append(
    motifs,
    el('label', { className: 'pa-champ' }, [el('span', { text: 'Message au client' }), message]),
    el('div', { className: 'pf-carte pa-encart' }, [
      el('strong', { text: 'Ses comptes n’ont plus accès à l’application.' }),
      el('div', { text: 'Une tournée déjà commencée peut se terminer. Rien n’est supprimé.' }),
    ]),
    ...(f.stripeActif ? [el('label', { className: 'pa-case' }, [stop, el('span', { text: 'Arrêter aussi son abonnement Stripe' })])] : []),
    el('p', { className: 'pa-mail', text: `${f.contact?.nom ?? 'L’administrateur'} reçoit un e-mail avec le motif.` }),
    el('div', { className: 'pf-actions' }, [
      gris('Annuler', d.fermer),
      el('div', { className: 'pa-pousse' }, [bouton('pf-btn pf-btn--noir pa-danger', 'Désactiver l’entreprise', async () => {
        const r = await appel('proprio.entreprise.desactiver', { id: f.id, motif, message: message.value, arreterStripe: f.stripeActif && stop.checked });
        if (!r) return;
        d.fermer();
        await montrerFiche(f.id);
        annoncer(r, `${f.nom} est désactivée.`);
      })]),
    ]),
  );
}

function champsEntreprise(valeurs = {}) {
  const c = {
    siren: champ('Numéro SIREN', { value: valeurs.siren ?? '', placeholder: '9 chiffres', inputmode: 'numeric' }),
    nom: champ('Nom de l’entreprise', { value: valeurs.nom ?? '' }),
    adresse: champ('Adresse du siège', { value: valeurs.adresse ?? '', placeholder: 'Remplie avec le SIREN' }),
    telephone: champ('Téléphone', { type: 'tel', value: valeurs.telephone ?? '', placeholder: 'Facultatif' }),
    emailFacturation: champ('E-mail des factures', { type: 'email', value: valeurs.emailFacturation ?? '', placeholder: 'Facultatif' }),
  };
  c.adresse.noeud.classList.add('pa-large');
  return {
    noeud: el('div', { className: 'pa-grille' }, Object.values(c).map((x) => x.noeud)),
    champs: c,
    valeurs: () => Object.fromEntries(Object.entries(c).map(([k, x]) => [k, x.saisie.value.trim()])),
  };
}

function dialogueModifier(f) {
  const d = dialogue('Modifier les données');
  const form = champsEntreprise(f);
  const tva = champ('Numéro de TVA', { value: f.tva ?? '', placeholder: 'Facultatif' });
  form.noeud.append(tva.noeud);
  d.contenu.append(form.noeud, el('div', { className: 'pf-actions pf-actions--fin' }, [
    gris('Annuler', d.fermer),
    noir('Enregistrer', async () => {
      const r = await appel('proprio.entreprise.modifier', { id: f.id, ...form.valeurs(), tva: tva.saisie.value });
      if (!r) return;
      d.fermer();
      annoncer(r, 'Données enregistrées.');
      await montrerFiche(f.id);
    }),
  ]));
}

function formulaireCompte() {
  const nom = champ('Nom');
  const email = champ('E-mail', { type: 'email' });
  const role = liste('Rôle', ROLES, 'chauffeur');
  return {
    noeud: el('div', { className: 'pa-grille' }, [nom.noeud, email.noeud, role.noeud]),
    valeurs: () => ({ nom: nom.saisie.value.trim(), email: email.saisie.value.trim(), role: role.saisie.value }),
  };
}

function dialogueCompte(f) {
  const d = dialogue('Ajouter un compte');
  const form = formulaireCompte();
  d.contenu.append(
    form.noeud,
    el('p', { className: 'pa-mail', text: 'La personne reçoit un lien pour choisir son mot de passe.' }),
    el('div', { className: 'pf-actions pf-actions--fin' }, [
      gris('Annuler', d.fermer),
      noir('Créer le compte', async () => {
        const r = await appel('proprio.compte.ajouter', { entrepriseId: f.id, ...form.valeurs() });
        if (!r) return;
        d.fermer();
        annoncer(r, 'Compte créé.');
        await montrerFiche(f.id);
      }),
    ]),
  );
}

/* -------------------------------------------------- création d'entreprise */

function dialogueCreer() {
  const d = dialogue('Créer une entreprise');
  const form = champsEntreprise();
  const comptes = [];
  const choix = choixInitial(3);
  const avis = el('p', { className: 'pf-erreur', attrs: { role: 'alert' } });

  form.champs.siren.saisie.addEventListener('change', async () => {
    avis.replaceChildren();
    const siren = form.champs.siren.saisie.value.replace(/\s/g, '');
    if (siren.length !== 9) return;
    const r = await appel('proprio.siren', { siren });
    if (r?.existante) {
      avis.replaceChildren(
        el('span', { text: `${r.existante.nom} utilise déjà ce SIREN. ` }),
        bouton('pf-btn', 'Ouvrir sa fiche', () => { d.fermer(); void montrerFiche(r.existante.id); }),
      );
    } else if (r?.fiche) {
      form.champs.nom.saisie.value = r.fiche.nom;
      form.champs.adresse.saisie.value = r.fiche.adresse;
    }
  });

  const etapes = (n) => el('ol', { className: 'pa-etapes' }, ['Entreprise', 'Forfait', 'Comptes'].map((t, i) => el('li', {
    className: i < n ? 'pa-fait' : '', text: t, attrs: i === n - 1 ? { 'aria-current': 'step' } : {},
  })));

  const un = () => {
    d.titrer('Créer une entreprise');
    d.contenu.replaceChildren(etapes(1), form.noeud, avis, el('div', { className: 'pf-actions pa-entre' }, [
      gris('Annuler', d.fermer),
      noir('Choisir le forfait', () => {
        const v = form.valeurs();
        if (!v.nom || v.siren.replace(/\s/g, '').length !== 9) {
          showToast('Le numéro SIREN et le nom sont obligatoires.');
          return;
        }
        deux();
      }),
    ]));
  };

  const deux = () => {
    d.titrer('Son forfait');
    const minimum = Math.max(1, comptes.filter((c) => c.role === 'chauffeur').length);
    d.contenu.replaceChildren(etapes(2), choixForfait(choix, minimum), el('div', { className: 'pf-actions pa-entre' }, [
      gris('Retour', un), noir('Ajouter les comptes', trois),
    ]));
  };

  const trois = () => {
    d.titrer('Ses comptes');
    const lignes = el('div', { className: 'pf-carte pa-comptes' }, comptes.length === 0
      ? [el('p', { className: 'pf-gris', text: 'Ajoutez au moins un administrateur.' })]
      : comptes.map((c, i) => el('div', { className: 'pa-compte' }, [
        el('div', {}, [el('strong', { text: c.nom }), el('span', { text: c.email })]),
        el('div', { className: 'pa-compte__role' }, [
          el('span', { text: ROLES.find(([v]) => v === c.role)[1] }),
          el('span', { className: 'pf-gris', text: c.type === 'existant' ? `Vient de ${c.entreprise}` : 'Nouveau compte' }),
        ]),
        bouton('pf-btn pf-rond', '×', () => { comptes.splice(i, 1); trois(); }, { 'aria-label': `Retirer ${c.nom}` }),
      ])));
    const ajout = el('div', {});
    const nouveau = () => {
      const f = formulaireCompte();
      ajout.replaceChildren(f.noeud, noir('Ajouter', () => {
        const v = f.valeurs();
        if (!v.nom || !v.email.includes('@')) {
          showToast('Vérifiez le nom et l’e-mail.');
          return;
        }
        comptes.push({ type: 'nouveau', ...v });
        trois();
      }));
    };
    const existant = () => {
      const q = champ('Nom ou e-mail');
      const role = liste('Rôle', ROLES, 'chauffeur');
      const resultats = el('div', { className: 'pf-actions pa-resultats' });
      q.saisie.addEventListener('input', async () => {
        if (q.saisie.value.trim().length < 2) return;
        const r = await appel('proprio.utilisateurs', { q: q.saisie.value });
        resultats.replaceChildren(...(r?.utilisateurs ?? []).filter((u) => u.actif && !u.proprietaire).slice(0, 5).map((u) => gris(`${u.nom}, ${u.entreprise}`, () => {
          comptes.push({ type: 'existant', id: u.id, nom: u.nom, email: u.email, entreprise: u.entreprise, role: role.saisie.value });
          trois();
        })));
      });
      ajout.replaceChildren(el('div', { className: 'pa-grille' }, [q.noeud, role.noeud]), resultats);
    };
    const creer = async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      const r = await appel('proprio.entreprise.creer', { ...form.valeurs(), ...choix, comptes });
      b.disabled = false;
      if (!r) return;
      d.fermer();
      annoncer(r, `Entreprise créée. ${r.emails} e-mail${r.emails > 1 ? 's sont partis' : ' est parti'}.`);
      await montrerEntreprises();
    };
    d.contenu.replaceChildren(
      etapes(3), lignes, ajout,
      el('div', { className: 'pf-actions' }, [el('div', { className: 'pa-pousse' }, [gris('Nouveau compte', nouveau)]), el('div', { className: 'pa-pousse' }, [gris('Compte existant', existant)])]),
      el('p', { className: 'pa-mail', text: 'Les nouveaux comptes reçoivent un lien pour choisir leur mot de passe. Les comptes déplacés sont prévenus du changement.' }),
      el('div', { className: 'pf-actions pa-entre' }, [gris('Retour', deux), noir('Créer l’entreprise', (e) => void creer(e))]),
    );
  };

  un();
}

/* --------------------------------------------------------------------- vues */

function barre(placeholder, surRecherche, extra = null) {
  const onglets = el('div', { className: 'pf-carte pf-segment', attrs: { role: 'tablist', 'aria-label': 'Administration' } },
    [['entreprises', 'Entreprises', () => montrerEntreprises()], ['utilisateurs', 'Utilisateurs', () => montrerUtilisateurs()]].map(([v, t, aller]) => bouton('', t, () => {
      etat.q = '';
      etat.page = 1;
      etat.vue = v;
      void aller();
    }, { role: 'tab', 'aria-selected': String(etat.vue === v), 'aria-pressed': String(etat.vue === v) })));
  const recherche = el('input', { className: 'pf-saisie pa-recherche', attrs: { type: 'search', placeholder, 'aria-label': placeholder } });
  recherche.value = etat.q;
  recherche.addEventListener('change', () => {
    etat.q = recherche.value;
    etat.page = 1;
    void surRecherche();
  });
  return el('div', { className: 'pa-barre' }, [onglets, el('div', { className: 'pa-barre__droite' }, [recherche, extra])]);
}

function pagination(total, parPage, recharger) {
  const pages = Math.ceil(total / parPage);
  if (pages <= 1) return null;
  const aller = (n) => { etat.page = n; void recharger(); };
  return el('div', { className: 'pf-actions pf-actions--fin' }, [
    gris('Précédent', () => aller(Math.max(1, etat.page - 1))),
    el('span', { className: 'pa-page', text: `${etat.page} sur ${pages}` }),
    gris('Suivant', () => aller(Math.min(pages, etat.page + 1))),
  ]);
}

const aucun = () => el('p', { className: 'pf-gris', text: 'Aucun résultat. Essayez un autre nom.' });
const table = (titres, lignes) => el('table', { className: 'pf-table pa-table' }, [
  el('thead', {}, [el('tr', {}, titres.map((t) => el('th', { text: t, attrs: { scope: 'col' } })))]),
  el('tbody', {}, lignes),
]);
const personne = (nom, detail, clic) => el(clic ? 'button' : 'div', { className: 'pa-personne', ...(clic ? { type: 'button', on: { click: clic } } : {}) }, [
  el('strong', { text: nom }), el('span', { text: detail }),
]);

async function montrerEntreprises() {
  etat.vue = 'entreprises';
  etat.fiche = null;
  const r = await appel('proprio.entreprises', { q: etat.q, filtre: etat.filtre, page: etat.page });
  if (!r) return;
  const filtres = el('div', { className: 'pa-filtres', attrs: { role: 'group', 'aria-label': 'Filtrer' } }, FILTRES.map(([v, t]) => bouton('pa-filtre', `${t} ${r.compteurs[v]}`, () => {
    etat.filtre = v;
    etat.page = 1;
    void montrerEntreprises();
  }, { 'aria-pressed': String(etat.filtre === v) })));
  let contenu;
  if (r.entreprises.length === 0) contenu = aucun();
  else if (mobile()) {
    contenu = el('div', {}, r.entreprises.map((e) => el('button', { type: 'button', className: 'pa-rangee', on: { click: () => void montrerFiche(e.id) } }, [
      personne(e.nom, e.forfait), etatPuce(e.etat, e.couleur),
    ])));
  } else {
    contenu = table(['Entreprise', 'Forfait', 'État', 'Échéance', 'Chauffeurs', 'Dernière visite'], r.entreprises.map((e) => el('tr', {}, [
      el('td', {}, [personne(e.nom, e.contact, () => void montrerFiche(e.id))]),
      el('td', { text: e.forfait }),
      el('td', {}, [etatPuce(e.etat, e.couleur)]),
      el('td', { text: e.echeance }),
      el('td', { text: e.chauffeurs }),
      el('td', { text: e.visite }),
    ])));
  }
  corps.replaceChildren(
    barre('Rechercher une entreprise', montrerEntreprises, noir('Créer une entreprise', dialogueCreer)),
    filtres,
    el('div', { className: 'pf-carte pa-zone' }, [contenu]),
    pagination(r.total, r.parPage, montrerEntreprises) ?? el('span'),
  );
}

async function envoyerLien(id) {
  const r = await appel('proprio.compte.lien', { id });
  if (r) annoncer(r, `Lien envoyé à ${r.adresse}.`);
}

async function montrerFiche(id) {
  etat.vue = 'entreprises';
  etat.fiche = id;
  const f = await appel('proprio.entreprise', { id });
  if (!f) return;
  const titre = el('div', { className: 'pa-fiche__titre' }, [etatPuce(f.titre, f.couleur), el('div', { className: 'pf-gris', text: f.detail })]);
  const actions = el('div', { className: 'pf-actions' }, [
    f.essaiProlongeable ? gris('Prolonger de 7 jours', async () => {
      const r = await appel('proprio.essai.prolonger', { id });
      if (!r) return;
      annoncer(r, 'Essai prolongé de 7 jours.');
      await montrerFiche(id);
    }) : null,
    !f.desactivee && !f.proprietaire ? noir('Donner un forfait', () => dialogueOffrir(f)) : null,
    f.desactivee ? noir('Réactiver l’entreprise', async () => {
      const r = await appel('proprio.entreprise.reactiver', { id });
      if (!r) return;
      annoncer(r, `${f.nom} est réactivée.`);
      await montrerFiche(id);
    }) : null,
  ]);
  const comptes = f.comptes.map((c) => {
    const lien = c.actif ? bouton('pf-btn pf-btn--texte pa-lien', 'Envoyer un lien', () => void envoyerLien(c.id)) : null;
    if (mobile()) {
      return el('div', { className: 'pa-rangee' }, [personne(c.nom, `${c.roleNom}, ${c.etat.toLowerCase()}`), lien]);
    }
    return el('tr', {}, [
      el('td', {}, [personne(c.nom, c.email)]), el('td', { text: c.roleNom }),
      el('td', {}, [etatPuce(c.etat, c.couleur)]), el('td', {}, [lien]),
    ]);
  });
  const contact = f.contact ? [f.contact.nom, f.contact.email, f.contact.telephone].filter(Boolean) : ['Aucun administrateur actif'];

  corps.replaceChildren(el('div', { className: 'pa-fiche' }, [
    el('div', { className: 'pf-gauche' }, [
      bouton('pf-btn pf-btn--texte pa-retour', mobile() ? '‹ Entreprises' : '‹ Toutes les entreprises', () => void montrerEntreprises()),
      el('h1', { text: f.nom }),
      el('div', { className: 'pf-carte pf-bloc' }, [
        ...contact.map((t, i) => el(i === 0 ? 'strong' : 'div', { text: t })),
        el('div', { className: 'pa-separe', text: `SIREN ${f.siren ?? 'non renseigné'}` }),
        f.adresse ? el('div', { text: f.adresse }) : null,
        gris('Modifier les données', () => dialogueModifier(f)),
      ]),
      el('div', { className: 'pf-carte pf-bloc pa-historique' }, [
        el('strong', { text: 'Historique' }),
        ...f.historique.map((h) => el('div', { className: 'pa-histo' }, [
          el('span', { className: 'pf-gris', text: h.date }),
          el('span', { text: h.texte }),
          h.renvoyer ? bouton('pf-btn pf-btn--texte pa-lien', 'Renvoyer', async () => annoncer(await appel('proprio.email.renvoyer', { journal: h.renvoyer }), 'E-mail envoyé.')) : null,
        ])),
      ]),
    ]),
    el('div', { className: 'pf-droite' }, [
      el('div', { className: 'pf-carte pa-plan' }, [titre, actions]),
      el('div', { className: 'pf-carte pa-zone' }, [
        el('div', { className: 'pa-ligne' }, [el('strong', { text: 'Comptes' }), gris('Ajouter un compte', () => dialogueCompte(f))]),
        mobile() ? el('div', {}, comptes) : table(['Nom', 'Rôle', 'État', ''], comptes),
      ]),
      el('div', { className: 'pa-ligne' }, [
        el('span', { className: 'pf-gris', text: 'Vous voyez les comptes et le forfait, jamais les tournées du client.' }),
        !f.desactivee && !f.proprietaire ? gris('Désactiver l’entreprise', () => dialogueDesactiver(f), { 'data-danger': '1' }) : null,
      ]),
    ]),
  ]));
}

async function montrerUtilisateurs(choisi = null) {
  etat.vue = 'utilisateurs';
  etat.fiche = null;
  const r = await appel('proprio.utilisateurs', { q: etat.q, page: etat.page });
  if (!r) return;
  const courant = r.utilisateurs.find((u) => u.id === choisi) ?? (mobile() ? null : r.utilisateurs[0] ?? null);

  const detail = (u) => {
    if (!u) return null;
    const zone = el('aside', { className: 'pf-carte pf-bloc pa-detail', attrs: { 'aria-label': 'Compte choisi' } });
    const rafraichir = () => montrerUtilisateurs(u.id);
    const activer = async () => {
      const res = await appel(u.actif ? 'proprio.compte.desactiver' : 'proprio.compte.reactiver', { id: u.id });
      if (!res) return;
      annoncer(res, u.actif ? `Compte désactivé. ${u.nom} est prévenu par e-mail.` : `Compte réactivé. ${u.nom} est prévenu par e-mail.`);
      await rafraichir();
    };
    const affecter = () => {
      const cible = liste('Nouvelle entreprise', r.entreprises.filter((e) => e.id !== u.entrepriseId).map((e) => [e.id, e.nom]));
      const role = liste('Rôle', ROLES, u.role);
      actions.replaceChildren(
        cible.noeud, role.noeud,
        el('p', { className: 'pf-note', text: `Ses anciennes tournées restent chez ${u.entreprise}. Impossible pendant une tournée en cours.` }),
        noir('Changer d’entreprise', async () => {
          const res = await appel('proprio.compte.deplacer', { id: u.id, entrepriseId: cible.saisie.value, role: role.saisie.value });
          if (!res) return;
          const suite = res.aVenir ? ` ${accord(res.aVenir, 'tournée')} à venir ${res.aVenir > 1 ? 'restent' : 'reste'} à réaffecter chez ${u.entreprise}.` : '';
          annoncer(res, `${u.nom} change d’entreprise.${suite}`);
          await montrerUtilisateurs();
        }),
        gris('Annuler', () => void rafraichir()),
      );
    };
    const actions = el('div', { className: 'pa-actions-compte' }, [
      u.actif ? noir('Envoyer un lien de mot de passe', () => void envoyerLien(u.id)) : null,
      u.actif && !u.proprietaire ? gris('Changer d’entreprise', affecter) : null,
      u.proprietaire ? null : gris(u.actif ? 'Désactiver le compte' : 'Réactiver le compte', () => void activer()),
      el('p', { className: 'pf-note', text: 'Le lien est valable 1 heure et ne sert qu’une fois. Vous ne voyez jamais le mot de passe.' }),
    ]);
    zone.append(
      personne(u.nom, `${u.roleNom}, ${u.entreprise}`),
      el('div', { className: 'pa-separe', text: u.email }),
      el('div', { text: u.visite }),
      actions,
    );
    return zone;
  };

  let contenu;
  if (r.utilisateurs.length === 0) contenu = aucun();
  else if (mobile()) {
    contenu = el('div', {}, r.utilisateurs.map((u) => el('button', { type: 'button', className: 'pa-rangee', on: { click: () => void montrerUtilisateurs(u.id) } }, [
      personne(u.nom, `${u.roleNom}, ${u.entreprise}`), etatPuce(u.etat, u.couleur),
    ])));
  } else {
    contenu = table(['Compte', 'Entreprise', 'Rôle', 'État'], r.utilisateurs.map((u) => el('tr', { className: u.id === courant?.id ? 'pa-choisi' : '' }, [
      el('td', {}, [personne(u.nom, u.email, () => void montrerUtilisateurs(u.id))]),
      el('td', { text: u.entreprise }), el('td', { text: u.roleNom }), el('td', {}, [etatPuce(u.etat, u.couleur)]),
    ])));
  }
  corps.replaceChildren(
    barre('Nom ou e-mail', montrerUtilisateurs),
    el('div', { className: 'pa-users' }, mobile() && courant
      ? [el('div', {}, [bouton('pf-btn pf-btn--texte pa-retour', '‹ Utilisateurs', () => void montrerUtilisateurs()), detail(courant)])]
      : [el('div', { className: 'pf-carte pa-zone' }, [contenu]), detail(courant)]),
    pagination(r.total, r.parPage, montrerUtilisateurs) ?? el('span'),
  );
}

export async function ouvrirAdministration() {
  corps = ouvrirFenetre('administration', { titre: 'Administration' });
  etat = { vue: 'entreprises', q: '', filtre: 'toutes', page: 1, fiche: null };
  await montrerEntreprises();
}
