// V1.7 — « Factures et paiement » (administrateur).

import { el } from './ui/dom.js';
import { apiRequest } from './api.js';
import { showToast } from './ui/toast.js';
import { ouvrirAlerte } from './ui/lg-alert.js';
import { liensLegaux, ouvrirFenetre } from './forfait.js';

const ETATS = { en_cours: 'En cours de prélèvement', payee: 'Payée', echec: 'Échec', annulee: 'Annulée' };

const montant = (centimes) => (centimes / 100).toLocaleString('fr-FR', { minimumFractionDigits: centimes % 100 ? 2 : 0 }) + ' €';
const montantExact = (centimes) => (centimes / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

function dateLongue(valeur) {
  if (!valeur) return '';
  const d = new Date(String(valeur).replace(' ', 'T'));
  const jour = d.getDate() === 1 ? '1er' : String(d.getDate());
  return `${jour} ${d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}`;
}

const bouton = (classe, texte, clic) => el('button', { type: 'button', className: classe, text: texte, on: { click: clic } });
const lienPdf = (facture, texte) => el('a', {
  className: 'pf-btn pf-pdf',
  text: texte,
  attrs: {
    href: `api/?action=facture.pdf&id=${encodeURIComponent(facture.id)}`,
    target: '_blank',
    rel: 'noopener',
    'aria-label': `Voir la facture ${facture.numero}`,
  },
});

const erreur = (e) => showToast(e?.message ?? 'Une erreur est survenue. Réessayez.');

export async function ouvrirFactures() {
  let donnees;
  try {
    donnees = await apiRequest('facture.liste', {});
  } catch (e) {
    erreur(e);
    return;
  }
  const corps = ouvrirFenetre('factures', { titre: 'Factures et paiement' });

  const modifierPaiement = async () => {
    try {
      const data = await apiRequest('forfait.portail', {});
      location.assign(data.url);
    } catch (e) {
      erreur(e);
    }
  };

  const changerResiliation = async (action) => {
    try {
      await apiRequest(action, {});
      await ouvrirFactures();
    } catch (e) {
      erreur(e);
    }
  };

  const resilier = () => ouvrirAlerte({
    icone: 'warning',
    titre: 'Résilier l’abonnement ?',
    message: 'Votre accès reste ouvert jusqu’à la fin de la période payée. Rien n’est supprimé.',
    boutons: [
      { libelle: 'Annuler', role: 'cancel' },
      { libelle: 'Résilier', role: 'destructive', onClick: () => void changerResiliation('forfait.resilier') },
    ],
  });

  const carteEmail = () => {
    const carte = el('div', { className: 'pf-carte pf-bloc' });
    const afficher = () => carte.replaceChildren(
      el('strong', { text: 'Envoi des factures' }),
      el('div', { className: 'pf-gris', text: donnees.email }),
      bouton('pf-btn pf-btn--plein', 'Modifier l’adresse', saisir),
    );
    const saisir = () => {
      const champ = el('input', { className: 'pf-saisie', attrs: { type: 'email', value: donnees.email, 'aria-label': 'Adresse d’envoi des factures' } });
      carte.replaceChildren(
        el('strong', { text: 'Envoi des factures' }),
        champ,
        bouton('pf-btn pf-btn--noir pf-btn--plein', 'Enregistrer', async () => {
          try {
            const data = await apiRequest('facture.email', { email: champ.value });
            donnees.email = data.email;
            afficher();
          } catch (e) {
            erreur(e);
          }
        }),
      );
    };
    afficher();
    return carte;
  };

  const prochain = donnees.prochain ? el('div', { className: 'pf-carte pf-bloc' }, [
    el('strong', { text: 'Prochain paiement' }),
    el('div', { className: 'pf-montant', text: `${montant(donnees.prochain.ttc)} TTC` }),
    el('div', { className: 'pf-gris', text: `le ${dateLongue(donnees.prochain.le)}` }),
  ]) : null;
  const [titreMoyen, detailMoyen] = String(donnees.moyenPaiement ?? '').split(', ');
  const paiement = donnees.abonnement ? el('div', { className: 'pf-carte pf-bloc' }, [
    el('strong', { text: titreMoyen || 'Moyen de paiement' }),
    detailMoyen ? el('div', { className: 'pf-gris', text: detailMoyen.charAt(0).toUpperCase() + detailMoyen.slice(1) }) : null,
    bouton('pf-btn pf-btn--plein', 'Modifier le paiement', () => void modifierPaiement()),
  ]) : null;
  let fin = null;
  if (donnees.abonnement) {
    fin = donnees.resiliationLe
      ? el('div', { className: 'pf-carte pf-bloc' }, [
        el('div', { className: 'pf-gris', text: `Résilié. Accès jusqu’au ${dateLongue(donnees.resiliationLe)}.` }),
        bouton('pf-btn pf-btn--plein', 'Reprendre l’abonnement', () => void changerResiliation('forfait.reprendre')),
      ])
      : bouton('pf-btn pf-btn--texte pf-resilier', 'Résilier l’abonnement', resilier);
  }

  const aucune = donnees.factures.length === 0 ? el('p', { className: 'pf-gris', text: 'Aucune facture pour le moment.' }) : null;

  if (window.matchMedia('(max-width: 767px)').matches) {
    // replaceChildren écrirait « null » pour un bloc absent.
    corps.replaceChildren(...[
      el('h1', { text: 'Vos factures' }),
      prochain,
      aucune ?? el('div', { className: 'pf-carte pf-infos' }, donnees.factures.map((f) => el('div', { className: 'pf-facture' }, [
        el('div', {}, [
          el('strong', { text: dateLongue(f.emiseLe) }),
          el('span', { text: `${f.numero}, ${f.type === 'avoir' ? 'avoir' : ETATS[f.statut].toLowerCase()}` }),
        ]),
        lienPdf(f, 'PDF'),
      ]))),
      paiement,
      carteEmail(),
      fin,
      liensLegaux(),
    ].filter(Boolean));
    return;
  }

  const tableau = el('table', { className: 'pf-table' }, [
    el('thead', {}, [el('tr', {}, ['Facture', 'Date', 'Montant TTC', 'État', 'Télécharger'].map((t) => el('th', { text: t, attrs: { scope: 'col' } })))]),
    el('tbody', {}, donnees.factures.map((f) => el('tr', {}, [
      el('td', { text: f.numero }),
      el('td', { text: dateLongue(f.emiseLe) }),
      el('td', { text: (f.type === 'avoir' ? '- ' : '') + montantExact(f.ttc) }),
      el('td', { className: `pf-etat--${f.statut}`, text: f.type === 'avoir' ? 'Avoir' : ETATS[f.statut] }),
      el('td', {}, [lienPdf(f, 'Voir le PDF')]),
    ]))),
  ]);

  corps.replaceChildren(
    el('div', { className: 'pf-gauche' }, [el('h1', { text: 'Vos factures' }), prochain, paiement, carteEmail(), fin, liensLegaux()]),
    el('div', { className: 'pf-carte pf-infos' }, [aucune ?? tableau]),
  );
}
