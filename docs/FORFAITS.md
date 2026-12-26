# Forfaits, paiement et factures (V1.7)

## Règles
- Forfaits : essai (14 jours), Essentiel, Pro, Frais & Magasins, et « interne » (jamais limité).
  Prix et limites : `src/Services/Forfaits/CatalogueForfaits.php`.
- Toutes les entreprises existantes sont « internes » (migration 025).
- Le serveur contrôle les limites ; `tours.sync` n'est jamais limité (aucune donnée de terrain perdue).
- Le forfait payant s'active seulement quand Stripe confirme. Prélèvement SEPA : accès ouvert
  dès le mandat validé, avec « Prélèvement en cours ».
- Échec de paiement : 7 jours de tolérance, puis lecture seule. Contestation : alerte, pas de coupure.
- Montée de forfait : immédiate. Descente : à la fin de la période.
- Une facture par paiement (`PL-AAAA-0001`), avoir `PL-AV-AAAA-0001` en cas de remboursement.

## Activités et forfaits (V1.7.0.1)
Deux principes :
1. **L'activité dit comment livrer** : libellés, durées, motifs, étapes, modules. Toute entreprise choisit
   toute activité disponible, quel que soit son forfait.
2. **Le forfait dit combien et avec quelles fonctions.** Il ne change jamais l'activité, et aucun écran
   ne compare un nom de forfait.

Module non utilisé par l'activité : absent. Utilisé mais non ouvert par le forfait : visible avec un
cadenas qui ouvre « Mon forfait ». Sinon : disponible. Table dans
`src/Services/Livraison/ConfigurationLivraison.php` :

| Module | Fonction du forfait | Activités qui l'utilisent |
|---|---|---|
| `unites` (colis, bacs, palettes, unités) | `preuves` | Colis, Pharmacie & santé, Messagerie palettes, Collecte & enlèvement, Personnalisé (si bloc Scan) |
| `demandes` | `preuves` | Collecte & enlèvement |
| `signalements` | `preuves` | Pharmacie & santé |
| `reserves` | `preuves` | Messagerie palettes, Personnalisé (si bloc Réserve) |
| `consignes` | `preuves` | Restauration / CHR, Messagerie palettes |
| `produits` | `produits_saisie` | Produits frais, Dépose, Restauration / CHR, Personnalisé (si bloc Bon de livraison) |
| `preparation` | `preparation` | Produits frais, Restauration / CHR |
| `perimes` | `magasin` | Produits frais |

Déroulé suivi : sans `preuves`, « Livré » ou « Échec » avec les mots de l'activité ; avec `preuves` sans
`magasin`, Produits frais suit la dépose avec bon de livraison ; sinon les protocoles de l'activité.
L'éditeur de déroulé « Personnalisé » (`deroule.*`) demande le rôle `admin` et la fonction `preuves` (Pro).
Une tournée commencée garde le déroulé avec lequel elle a commencé. Aucun envoi du téléphone n'est
refusé à cause de l'activité ou du forfait.

Pharmacie & santé : les fiches et signalements sont conservés 5 ans (réglable 5, 6, 8 ou 10 ans), mais la
durée d'historique **affichée** dans l'application dépend toujours du forfait.

## Réglages dans `config/config.php`
Voir `config/config.example.php` : `app.public_url`, `mail`, `inscription.ouverte`, `stripe`,
`facturation`, `legal`. **Tant que `facturation.capital`, `rcs_ville` ou `penalites_taux` est
vide, tout paiement réel est refusé.** `tva_taux = 0` : mention art. 293 B du CGI.

## Stripe, en mode test d'abord
1. Tableau de bord Stripe, mode test : copier la clé secrète `sk_test_…` dans `stripe.cle_secrete`.
2. Activer le prélèvement SEPA et la carte (Réglages > Moyens de paiement).
3. `php scripts/stripe-configurer.php` : crée produits, prix, TVA et coupon fondateur.
   Reporter `stripe.taux_tva_id`.
4. Portail client : autoriser la mise à jour du moyen de paiement.
5. Couper les e-mails de Stripe aux clients (factures, reçus, rappels) : les nôtres les remplacent.
6. Créer le webhook vers `https://<domaine>/stripe-webhook.php`, version d'API
   `2026-12-16.endive`, et copier son secret `whsec_…` dans `stripe.secret_webhook`.

Événements à cocher : `checkout.session.completed`, `checkout.session.async_payment_failed`,
`customer.updated`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`,
`invoice.finalized`, `invoice.finalization_failed`, `invoice.paid`, `invoice.payment_failed`,
`invoice.payment_action_required`, `charge.refunded`, `charge.dispute.created`.

En local : `stripe listen --forward-to http://localhost/…/public/stripe-webhook.php`.

## Version de l'API Stripe
`Stripe-Version: 2026-12-16.endive`. Depuis 2025, l'abonnement d'une facture est dans
`parent.subscription_details.subscription` et la fin de période sur `items.data[]`.

## Passage en réel
Remplir `facturation`, mettre la clé `sk_live_…` (`app.env = prod`), relancer
`stripe-configurer.php` (confirmation demandée), recréer le webhook en mode réel.

## Tâche planifiée (IONOS), une fois par jour
```
php scripts/forfaits-quotidien.php
```
La suppression des essais abandonnés est simulée. Ajouter `--supprimer` après avoir lu
quelques simulations (5 entreprises au plus par passage).

## Autres scripts
- `scripts/forfait-manuel.php` : forfait réglé hors Stripe (simulation sans `--appliquer`).
- `scripts/remise-fondateur.php --siren=…` : 10 entreprises au plus.
- `scripts/check-server.php` : contrôle de la configuration et des pages légales.

## Mise en production, dans cet ordre
1. Sauvegarde de la base et des fichiers.
2. Migration 025.
3. Vérifier que toutes les entreprises existantes sont internes :
   `SELECT forfait, COUNT(*) FROM abonnements GROUP BY forfait;`
4. Envoyer les fichiers, puis `php scripts/check-server.php`.
5. `php scripts/definir-proprietaire.php --email=…`
6. N'ouvrir l'inscription qu'une fois les trois pages légales en ligne.
