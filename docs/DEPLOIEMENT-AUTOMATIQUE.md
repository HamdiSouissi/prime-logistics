# Déploiement automatique (GitHub Actions → IONOS)

À chaque push sur `master` (donc à chaque fusion de pull request), GitHub contrôle le code puis l'envoie sur le serveur IONOS. Le fichier du workflow est `.github/workflows/deploiement.yml`.

Serveur visé depuis la migration : hébergement IONOS de `prime-logistics.fr`, dossier `~/app-prime-logistics`, adresse `https://app.prime-logistics.fr`. Voir `docs/GUIDE-Migration-IONOS.md`.

Ce que fait un déploiement, dans l'ordre : contrôle du code → sauvegarde de la base → archive du code actuel (`~/sauvegardes-code`, 5 gardées) → rsync → migration → `check-server`. Si une étape échoue, la suivante ne part pas.

## Ordre de mise en route (à suivre une seule fois)

1. Sur le serveur (SSH), taper : `which rsync`. La commande doit afficher un chemin. Si elle n'affiche rien, ne pas continuer : le déploiement par rsync est impossible tel quel.
2. **AVANT** de fusionner `ci-deploiement` dans `master` : GitHub → Settings → Environments → New environment, nom « production » → cocher « Required reviewers » et ajouter son propre compte → Save protection rules. Raison : dès que le fichier arrive dans `master`, la fusion elle-même lance un vrai déploiement ; avec l'approbation obligatoire, il attend.
3. Créer la clé SSH, la poser sur le serveur et saisir les 5 secrets (sections 1 à 4 ci-dessous).
4. Fusionner `ci-deploiement` dans `master` (pull request). Dans l'onglet Actions, le déploiement lancé par la fusion attend une approbation : le refuser (Review deployments → Reject).
5. Lancer l'essai : Actions → Déploiement → Run workflow → branche `master`, case « essai » cochée → Run, puis approuver. Lire le résumé, surtout « Fichiers qui seraient SUPPRIMÉS sur le serveur ».
6. Si cette liste ne contient que des fichiers sans importance, les prochaines fusions dans `master` déploieront après approbation. L'approbation obligatoire pourra être retirée plus tard.

## 1. Créer la paire de clés (sous Windows, PowerShell)

```powershell
ssh-keygen -t ed25519 -f prime-deploy -N ""
```

Cela crée deux fichiers : `prime-deploy` (clé **privée**, secrète) et `prime-deploy.pub` (clé publique). Ne mets jamais la clé privée dans le dépôt Git ; supprime-la de ton PC une fois copiée dans GitHub.

## 2. Ajouter la clé publique sur le serveur

Connecte-toi en SSH, puis :

```bash
mkdir -p ~/.ssh
chmod 700 ~/.ssh
nano ~/.ssh/authorized_keys     # colle le contenu de prime-deploy.pub sur une nouvelle ligne
chmod 600 ~/.ssh/authorized_keys
```

Si IONOS refuse les clés SSH, une variante avec mot de passe est décrite en commentaire à la fin de `deploiement.yml` (moins sûre, à éviter si possible).

## 3. Obtenir la ligne known_hosts

Elle sert à vérifier que GitHub parle bien à ton vrai serveur (jamais de `StrictHostKeyChecking=no`).

```powershell
ssh-keyscan -p 22 <hôte>
```

Remplace `<hôte>` par l'adresse SSH IONOS. Copie **toutes** les lignes obtenues (celles qui ne commencent pas par `#`). Vérifie l'empreinte avec celle affichée par ta première connexion SSH réelle.

## 4. Saisir les secrets dans GitHub

Dépôt GitHub → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.

| Secret | Contenu |
|---|---|
| `IONOS_SSH_HOST` | adresse du serveur SSH |
| `IONOS_SSH_PORT` | `22` (peut être laissé vide : 22 par défaut) |
| `IONOS_SSH_USER` | identifiant SSH IONOS |
| `IONOS_SSH_KEY` | contenu complet du fichier `prime-deploy` (de `-----BEGIN` à `-----END ... -----`) |
| `IONOS_KNOWN_HOSTS` | les lignes obtenues avec `ssh-keyscan` |

## 5. Créer l'environnement « production »

**Settings** → **Environments** → **New environment** → nom exact : `production`.
En option : coche **Required reviewers** et ajoute-toi. Chaque déploiement attendra alors ton clic sur « Approve » avant de toucher au serveur.

## 6. Vérifier que rsync existe sur le serveur

En SSH :

```bash
which rsync
```

Si rien ne s'affiche, rsync n'est pas installé sur l'hébergement : le déploiement ne pourra pas fonctionner tel quel (préviens-moi).

## 7. Premier essai (obligatoire)

1. Le fichier doit d'abord être sur `master` (fusionne la branche `ci-deploiement`).
2. Onglet **Actions** → **Déploiement** → **Run workflow** → laisse **essai** coché → **Run workflow**.
3. Ouvre le job « Déploiement IONOS », étape « Synchronisation rsync » : la liste des fichiers envoyés et **supprimés** s'affiche (rien n'est modifié, pas de sauvegarde ni de migration).
4. Relis surtout les lignes `*deleting` : ce sont les fichiers du serveur qui n'existent pas dans le dépôt et qui seraient effacés (par exemple un dossier d'envois ajouté à la main). Si un fichier à garder apparaît, ne laisse pas déployer : ajoute-le aux `--exclude` du workflow.
5. Seulement quand la liste te convient, les push sur `master` peuvent déployer pour de vrai.

Ne sont jamais envoyés ni supprimés : `config/config.php`, `storage/`, `tests/`, `docs/`, `tools/`, `*.md`, `.git/`, `.github/`, etc. (liste complète dans le workflow).

## 8. Revenir en arrière

En SSH sur le serveur :

```bash
ls -1t ~/sauvegardes-code/            # choisir la dernière archive saine
cd ~/app-prime-logistics
tar -xzf ~/sauvegardes-code/code-AAAAMMJJ-HHMM.tar.gz
```

L'archive contient `public`, `src`, `scripts` et `database` : les fichiers sont remis tels qu'avant. Un fichier ajouté par le déploiement fautif reste en place : supprime-le à la main si besoin.

Si la base doit aussi être remise (la migration a mal tourné) :

```bash
cd ~/app-prime-logistics
ls -1t storage/backups/ | head      # la sauvegarde faite juste avant le déploiement
php8.5 scripts/restore-db.php storage/backups/<fichier> --oui
```

Pour empêcher un nouveau déploiement automatique le temps de corriger : désactive le workflow (Actions → Déploiement → « … » → Disable workflow).
