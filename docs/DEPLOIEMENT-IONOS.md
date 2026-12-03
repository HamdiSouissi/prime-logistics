# Déploiement sur IONOS (V1.2)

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

## 7. Tâche planifiée (purge quotidienne)

Dans IONOS : **Tâches cron** → une tâche quotidienne, par exemple à 03:00 :

```
php /chemin/vers/prime-logistics/scripts/purge.php
```

La purge efface les positions de plus de 12 mois, les sessions expirées et les tentatives de
connexion de plus de 30 jours.

## 8. Vérification finale

- Ouvrir `https://votre-domaine.fr` : l'écran de connexion s'affiche, en HTTPS.
- Se connecter avec le compte administrateur, vérifier l'écran Données et géolocalisation.
- Ouvrir une tournée : la carte et l'optimisation répondent.

## 9. Retour arrière

- Garder une copie de la base avant chaque migration (export depuis l'espace IONOS).
- Pour revenir en arrière : remettre les fichiers de la version précédente, restaurer la base
  si une migration a été appliquée (la migration `002_lieux_contact` modifie la colonne `nom` des lieux).
- Supprimer la tâche cron si elle ne doit plus tourner.
