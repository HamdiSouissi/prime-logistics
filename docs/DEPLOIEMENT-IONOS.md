# Déploiement sur IONOS (V1.3.1)

Ce document prépare la mise en ligne. **Rien n'est déployé par ce document** :
la mise en ligne se fait après validation.

## 1. Prérequis

- Hébergement IONOS avec PHP **8.2 ou plus**, HTTPS actif (certificat).
- Extensions : `pdo_mysql`, `curl`, `zip`, `mbstring`, `openssl`.
- Une base MySQL créée dans l'espace client IONOS (nom, utilisateur, mot de passe notés à part).

## 2. Créer la base

Dans l'espace client IONOS : **Bases de données MySQL** → créer une base et un utilisateur
ayant tous les droits sur cette base. Noter l'hôte, le nom, l'utilisateur et le mot de passe.

## 3. Envoyer les fichiers

Envoyer le dépôt par FTP/SFTP ou par le gestionnaire de fichiers, **sauf** :
`.git/`, `tests/`, `docs/preuves/`, `tests/output/`.

Arborescence attendue :

```
prime-logistics/          (hors du dossier web)
├── config/
├── database/
├── scripts/
├── src/
├── storage/              (doit être accessible en écriture)
└── public/               (document root du domaine)
```

Le **document root** du domaine doit pointer sur `public/`. Sans cela, `config/`
et `storage/` seraient accessibles depuis le web : ne pas le laisser ainsi.

## 4. Configurer

Copier `config/config.example.php` en `config/config.php` puis renseigner la section `db`
(hôte, nom, utilisateur, mot de passe) et les clés des services externes (TomTom, Groq,
Gemini) si elles sont utilisées. Ne jamais publier ce fichier.

## 5. Vérifier l'hébergement

```
php scripts/check-server.php --url=https://votre-domaine.fr
```

Chaque ligne doit afficher **OK**. Un **ÉCHEC** indique le point à corriger
(version PHP, extension manquante, base injoignable, dossier `storage/` non accessible en écriture,
service externe injoignable). Le script n'affiche aucune clé.

## 6. Créer la base et le premier administrateur

```
php scripts/migrate.php
php scripts/create-admin.php
```

`migrate.php` applique les migrations de `database/migrations/` dans l'ordre et les trace
dans `schema_migrations` ; il peut être relancé sans risque. `create-admin.php` crée le compte
administrateur de l'entreprise.

## 6 bis. Migrations à appliquer (v1.5-perf)

À comparer avec la table `schema_migrations` de la base IONOS (`SELECT * FROM schema_migrations ORDER BY 1;`).
« Idempotente » = le fichier peut être rejoué sans erreur ; `migrate.php` ne rejoue de toute façon jamais une
migration déjà tracée dans `schema_migrations`.

| N° | Fichier | Idempotente | Remarque |
|---|---|---|---|
| 001 | `001_init.sql` | non | structure initiale (CREATE TABLE sans IF NOT EXISTS) |
| 002 | `002_lieux_contact.sql` | oui | UPDATE rejouables ; **tronque `lieux.nom` à 60 caractères** (sauvegarde avant) |
| 003 | `003_suivi_direct.sql` | non | ADD COLUMN |
| 004 | `004_repartition_ponctuelle.sql` | non | ADD COLUMN |
| 005 | `005_voir_en_tant_que.sql` | non | ADD COLUMN + clé étrangère |
| 006 | `006_index_performance.sql` | non | ADD KEY |
| 007 | `007_affectations_ordre_chauffeur.sql` | non | ADD COLUMN |
| 008 | `008_notifications.sql` | non | CREATE TABLE sans IF NOT EXISTS |
| 009 | `009_index_performance_v13.sql` | non | ADD KEY |
| 010 | `010_lieux_archive_et_suppression.sql` | oui | contrôles information_schema |
| 011 | `011_tournees_reouverture_historique.sql` | oui | contrôles information_schema |
| 012 | `012_utilisateurs_domicile.sql` | oui | contrôles information_schema |
| 013 | `013_push_abonnements.sql` | oui | CREATE TABLE IF NOT EXISTS |
| 014 | — | — | **numéro absent du dépôt** (aucun fichier, jamais livré) : ne pas le chercher |
| 015 | `015_conflits_ignores.sql` | oui | contrôles information_schema |
| 016 | `016_planning_exclusions.sql` | oui | CREATE TABLE IF NOT EXISTS |
| 017 | `017_statut_unique_tournees.sql` | oui | `statut` et `incomplete` sur `tournees` ; le recalage initial ne touche que les lignes « planifiee » |
| 018 | `018_correction_statuts_tournees.sql` | oui | correction de données (clôture des tournées restées ouvertes) ; **après 017** |
| 019 | `019_tournees_supprimees.sql` | oui | CREATE TABLE IF NOT EXISTS |
| 020 | `020_livraison_preuves.sql` | oui | livraison & preuves V1.4 (protocoles, livraisons, médias, préparations, produits) |
| 021 | `021_statistiques.sql` | oui | CREATE TABLE IF NOT EXISTS |
| 022 | `022_index_statistiques.sql` | oui | **seule migration de la v1.5-perf** (lot 6) : 2 index sur `preparations` |

**Migration 022 — à lire avant de l'appliquer.** Elle ajoute `idx_preparation_tournee` et `idx_preparation_affectation`
sur la table `preparations`. **Si la table `preparations` n'existe pas, la migration ne fait rien** (elle réussit sans
rien créer, et sera tracée comme appliquée). La table `preparations` vient de la migration 020 (V1.4) : sur une base IONOS
qui n'a pas encore reçu les migrations V1.4 (020 et 021), **appliquer d'abord ces migrations V1.4**, puis la 022 ; sinon les
index manqueront définitivement (la 022, déjà tracée, ne sera pas rejouée : en ce cas, retirer sa ligne de `schema_migrations`
et relancer `php scripts/migrate.php`, ou ajouter les deux index à la main).

Procédure : `php scripts/backup-db.php`, puis `php scripts/migrate.php`.

## 7. Tâches planifiées (purge et sauvegarde quotidiennes)

Dans IONOS : **Tâches cron** → deux tâches quotidiennes, par exemple :

```
# 02:30 — sauvegarde MySQL compressée (et chiffrée si backup.key est renseignée)
php /chemin/vers/prime-logistics/scripts/backup-db.php
# 03:00 — purge RGPD + fichiers de cache et journaux
php /chemin/vers/prime-logistics/scripts/purge.php
```

La purge efface les positions de plus de 12 mois (arrêts, événements, tracés des départs,
dernière position des tournées jamais terminées), les sessions expirées, les tentatives de
connexion de plus de 30 jours, passe en « non faite » les affectations passées jamais
démarrées, et supprime les caches expirés, les compteurs de limitation obsolètes et les
journaux de plus de 30 jours (quota d'inodes de l'hébergement mutualisé).

La sauvegarde écrit `storage/backups/db-<base>-<date>.sql.gz` (ou `.sql.gz.enc` chiffré
AES-256-GCM) et garde les 14 dernières (`backup.keep`). **Copier régulièrement ces fichiers
hors du serveur** (téléchargement SFTP), et conserver `backup.key` à part : sans elle, une
sauvegarde chiffrée ne peut pas être restaurée.

## 7 bis. Sauvegarde et reprise

- Restaurer (simulation d'abord, puis avec `--oui`) :

  ```
  php scripts/restore-db.php storage/backups/db-prime_logistics-20261206-023000.sql.gz.enc
  php scripts/restore-db.php storage/backups/db-prime_logistics-20261206-023000.sql.gz.enc --oui
  ```

  `--name=autre_base` restaure dans une base de test pour vérifier une sauvegarde sans toucher
  à la production (à faire une fois par mois).
- Objectif de reprise : perte maximale d'une journée de données (sauvegarde quotidienne) ;
  les téléphones gardent leurs événements non envoyés dans leur file et les renvoient.

## 7 ter. Routage de secours (OSRM)

`osrm.base_url` pointe par défaut sur le serveur de démonstration public
`router.project-osrm.org`, **sans garantie de service** ni de disponibilité. En production :
prévoir une instance OSRM dédiée (VPS avec l'extrait OpenStreetMap France) ou un second
fournisseur, et renseigner son adresse dans `osrm.base_url`. TomTom reste le fournisseur
principal avec trafic ; OSRM ne sert qu'au calcul des matrices et en secours.

## 8. Vérification finale

- Ouvrir `https://votre-domaine.fr` : l'écran de connexion s'affiche, en HTTPS.
- Se connecter avec le compte administrateur, vérifier l'écran Données et géolocalisation.
- Ouvrir une tournée : la carte et l'optimisation répondent.

## 9. Retour arrière

- **Avant chaque mise à jour** : `php scripts/backup-db.php` (sauvegarde horodatée), puis
  seulement `php scripts/migrate.php`.
- Pour revenir en arrière : remettre les fichiers de la version précédente, puis restaurer la
  sauvegarde prise juste avant la migration (`scripts/restore-db.php … --oui`). Les migrations
  ne sont pas réversibles automatiquement :
  - `002_lieux_contact` tronque `lieux.nom` à 60 caractères (perte définitive sans sauvegarde) ;
  - `003` à `006` ajoutent seulement des colonnes ou des index : l'ancienne version du code
    fonctionne avec, une restauration n'est pas obligatoire.
- Supprimer les tâches cron si elles ne doivent plus tourner.

## 10. Réglages de sécurité de production (audit V1.3.1)

Dans `config/config.php` :

- `'env' => 'prod'`, `'allow_test_tunnels' => false`, `'allowed_origins' => ['https://votre-domaine.fr']` ;
- `'trust_proxy_headers' => true` **seulement** si un proxy (Cloudflare, reverse proxy IONOS)
  termine le HTTPS devant Apache : le cookie de session est alors posé avec `Secure` et HSTS est émis ;
- `'trust_cf_header'` : laisser `null` (faux en prod) sauf tunnel cloudflared local ;
- base injoignable : l'API répond désormais `503` (plus aucun mode sans compte de secours).
