# Administration Prime Logistics (V1.7)

## Donner le droit
```
php scripts/definir-proprietaire.php --email=adresse@exemple.fr
```
Seul moyen. Refusé si l'adresse existe dans plusieurs entreprises. Le droit est relu en base
à chaque action et n'agit pas en « Voir en tant que ». L'icône « Administration » apparaît
dans le Dock après une nouvelle connexion ou un rechargement.

## Actions
- Entreprises : liste, filtres, fiche, modification des données (dont le SIREN).
- Donner un forfait (gratuit), prolonger un essai de 7 jours (une fois).
- Désactiver (motif, arrêt Stripe en option) et réactiver.
- Créer une entreprise avec ses comptes.
- Comptes : ajouter, lien de mot de passe (5 par heure), désactiver, réactiver, changer d'entreprise.

## Changement d'entreprise
Un nouveau compte est créé dans la nouvelle entreprise et l'ancien est désactivé ;
`entreprise_id` n'est jamais modifié. Les tournées et lettres de voiture restent chez l'ancienne.
Refusé pendant une tournée en cours, pour le dernier administrateur ou au-delà de la limite
de chauffeurs. Sur le téléphone, les données locales et les envois en attente de l'ancien
compte sont mis de côté, jamais envoyés dans la nouvelle entreprise.

## Journal
Table `administration_journal`. Si un e-mail ne part pas : « Renvoyer » depuis la fiche.
