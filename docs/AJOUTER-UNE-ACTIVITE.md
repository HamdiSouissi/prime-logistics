# Ajouter une activité de livraison

## 1. Définition (`src/Services/Livraison/Activites.php`)
Remplacer la ligne `aVenir(...)` par une méthode complète, sur le modèle de `colis()` :
`code`, `nom`, `types` (deux noms et durées, stockés `magasin` et `boutique`), `type_defaut`, `enseigne`,
`protocoles` (chargement, magasin, boutique), `variantes` (déroulé quand une fonction du forfait manque),
`motifs_echec`, `motifs_bl`, `modules`, `unite`, `inclus`, `inclus_fonctions`, `disponible`.

## 2. Protocoles (`src/Services/Livraison/Definitions/`)
Un fichier par activité, relié à `Protocoles::defaut()`. Chaque étape porte son `aide`, sa
`presentation` et, si besoin, son `libelle_validation` ; chaque photo son `titre_photo`.
Une modification du modèle crée seule une nouvelle version chez chaque entreprise.

## 3. Blocs, seulement si les blocs existants ne suffisent pas
- Téléphone : un fichier dans `public/assets/js/livraison/blocs/`, enregistré dans `blocs/index.js`
  (`satisfait` sans DOM, `rendre`, `resumer`, `fiche`, `charger`). Un bloc n'importe jamais la feuille.
- Serveur : une classe dans `src/Services/Livraison/Blocs/`, ajoutée à `Registre.php`
  (`valider`, `satisfait`).
- Tout nouveau fichier entre dans `SHELL_ASSETS` de `public/sw.js`, et la version des assets avance.

## 4. Module, seulement pour une fonction nouvelle
Ajouter sa fonction à la table `MODULES` de `ConfigurationLivraison.php` et au catalogue des forfaits.
Les écrans lisent `etatModule()` : `absent`, `verrouille` ou `ouvert`.

## 5. Écran
Libellés par `libelleTypePoint()`, unité par `uniteActivite()` (`activite-config.js`). Une fiche ancienne
prend les mots de `tournees.activite`, jamais ceux de l'activité actuelle.

## 6. Migration, seulement pour une donnée nouvelle
Idempotente, avec les tests `information_schema`, exécutée deux fois sur la base de test.

## Ne jamais modifier
- Le code d'une activité, d'un protocole, d'une étape ou d'une action déjà publiés.
- Une version de protocole existante : les livraisons enregistrées la relisent.
- Les valeurs stockées `magasin` et `boutique`, et `tournees.activite` après la création de la tournée.
- Le forfait ne décide jamais de l'activité.
