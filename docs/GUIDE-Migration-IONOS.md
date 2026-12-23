# Migrer Prime Logistics vers le nouvel hébergement IONOS

| | Avant | Après |
|---|---|---|
| Adresse de l'application | `https://logistics.primevisionsolutions.fr` | `https://app.prime-logistics.fr` |
| Dossier sur le serveur | `~/clickandbuilds/prime-logistics` | `~/app-prime-logistics` |
| Site vitrine | – | `https://prime-logistics.fr` |
| PHP | 8.3 | 8.5 |
| Base de données | base actuelle | MariaDB 11 |

**Principe.** On copie d'abord la version actuelle sans la modifier. On vérifie qu'elle marche. Ensuite seulement, GitHub installe la V1.7. Si un problème apparaît, on sait d'où il vient.

**Dans les commandes, remplace** `ANCIEN_USER`, `ANCIEN_HOTE`, `NOUVEAU_USER`, `NOUVEAU_HOTE` par les accès SSH donnés par IONOS. Ne mets jamais un mot de passe dans une commande : il est demandé à l'écran.

Les noms de menus IONOS peuvent varier un peu.

---

## Partie A. Préparer (l'application actuelle continue de tourner)

### A1. Dans l'espace client IONOS du nouvel hébergement
1. **SSH** : crée ou active l'accès SSH. Note l'hôte et l'utilisateur.
2. **Base de données** : crée une base MariaDB 11. Note l'hôte, le nom, l'utilisateur et le mot de passe.
3. **PHP** : garde PHP **8.5** pour le domaine et le sous-domaine.

### A2. Contrôler le nouveau serveur
```bash
ssh NOUVEAU_USER@NOUVEAU_HOTE
which rsync ssh tar
php8.5 -v
php8.5 -m | grep -iE 'pdo_mysql|curl|zip|mbstring|gd|simplexml'
ls -la ~
```
`rsync`, `ssh`, `tar` et PHP 8.5 doivent répondre, et les 6 extensions doivent s'afficher. **Si `rsync` manque, arrête-toi** : le déploiement automatique ne marchera pas.

`ls` montre aussi où se trouve le site vitrine. L'application ira dans un dossier séparé, `app-prime-logistics`.

### A3. Copier les fichiers actuels
Sur le **nouveau** serveur :
```bash
mkdir -p ~/app-prime-logistics
ssh ANCIEN_USER@ANCIEN_HOTE "tar -C ~/clickandbuilds/prime-logistics --exclude=./storage/cache --exclude=./storage/logs -czf - ." | tar -xzf - -C ~/app-prime-logistics
cd ~/app-prime-logistics
mkdir -p storage/cache storage/logs storage/medias storage/backups
ls
```
Tu dois voir `config`, `database`, `public`, `scripts`, `src` et `storage`.

Si la connexion entre les deux serveurs est refusée : télécharge le dossier avec FileZilla, puis envoie-le sur le nouveau.

### A4. Adapter la configuration
```bash
nano ~/app-prime-logistics/config/config.php
```
Change seulement ces valeurs. Garde tout le reste, surtout les clés `push.vapid_*`, `backup.key`, TomTom, Groq et Gemini.

```php
'app' => [
    'env' => 'prod',
    'allowed_origins' => ['https://app.prime-logistics.fr'],
    'allow_test_tunnels' => false,
    'public_url' => 'https://app.prime-logistics.fr',
    // … le reste sans changement
],
'db' => [
    'host' => '…',      // nouvelle base
    'port' => 3306,
    'name' => '…',
    'user' => '…',
    'password' => '…',
],
```
Ajoute ces blocs de la V1.7 s'ils n'existent pas :
```php
'inscription' => ['ouverte' => false],
'legal' => [
    'cgv'             => 'https://prime-logistics.fr/conditions-de-vente',
    'confidentialite' => 'https://prime-logistics.fr/donnees-personnelles',
    'mentions'        => 'https://prime-logistics.fr/mentions-legales',
    'cgv_version'     => '2026-12-23',
    'contact'         => 'contact@primevisionsolutions.fr',
],
```
Vérifie : `php8.5 -l config/config.php` doit répondre « No syntax errors ».

### A5. Créer le sous-domaine
1. IONOS → Domaines → `prime-logistics.fr` → Sous-domaines → crée `app`.
2. Destination : espace web, dossier **`/app-prime-logistics/public`**. Le `/public` est obligatoire. Le dossier `public` n'apparaît qu'après la copie (A3).
3. Active le certificat SSL pour `app.prime-logistics.fr`.
4. Ouvre `https://app.prime-logistics.fr/ping.txt` : la page doit afficher `ok`.

### A6. Autoriser la nouvelle adresse pour la carte
Si ta clé CARTO est limitée à un domaine, ajoute `app.prime-logistics.fr` dans ton compte CARTO.

---

## Partie B. Le jour du changement (un soir, sans tournée en cours)

### B1. Vider les téléphones
Chaque chauffeur ouvre **l'ancienne** application avec du réseau. L'écran **Envois** doit être vide et la synchronisation « À jour ».

**Ne continue pas tant qu'un téléphone a des envois en attente** : ils ne partiraient plus.

### B2. Fermer l'ancienne application
Sur l'**ancien** serveur :
```bash
cd ~/clickandbuilds/prime-logistics
mv public public-ancien
mkdir public
```
Avec FileZilla, dépose dans ce nouveau dossier `public` les 3 fichiers de `docs/ancien-domaine/` : `index.html`, `sw.js` et `.htaccess`.

Ouvre l'ancienne adresse : elle affiche « Prime Logistics a changé d'adresse ». Plus personne ne peut écrire dans l'ancienne base.

### B3. Sauvegarder et compter
Colle d'abord ceci sur **les deux** serveurs. Le script compte les lignes de chaque table, sans rien modifier.
```bash
cat > ~/compter.php <<'FIN'
<?php
require getcwd() . '/src/bootstrap.php';
$pdo = PrimeLogistics\Support\Database::get(PrimeLogistics\Config::all());
foreach ($pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) as $t) {
    echo str_pad($t, 35), $pdo->query("SELECT COUNT(*) FROM `$t`")->fetchColumn(), "\n";
}
FIN
```
Puis, sur l'**ancien** serveur :
```bash
cd ~/clickandbuilds/prime-logistics
php8.3 scripts/backup-db.php
php8.3 ~/compter.php > ~/avant.txt
```
L'ancien serveur garde `php8.3`. Si la commande est introuvable, essaie `php8.3-cli`.

### B4. Copier la sauvegarde et les photos, puis restaurer
Sur le **nouveau** serveur :
```bash
cd ~/app-prime-logistics
ssh ANCIEN_USER@ANCIEN_HOTE "tar -C ~/clickandbuilds/prime-logistics -czf - storage/medias storage/backups" | tar -xzf - -C ~/app-prime-logistics
scp ANCIEN_USER@ANCIEN_HOTE:avant.txt ~/avant.txt
f=$(ls -t storage/backups/db-* | head -1)
echo "$f"
php8.5 scripts/restore-db.php "$f"
```
Lis la ligne « Base cible » : ce doit être la **nouvelle** base. Si c'est bon :
```bash
php8.5 scripts/restore-db.php "$f" --oui
php8.5 ~/compter.php > ~/apres.txt
diff ~/avant.txt ~/apres.txt && echo IDENTIQUE
```
**Le résultat doit être `IDENTIQUE`.** Sinon, arrête-toi et envoie-moi les différences.

### B5. Retirer les anciens abonnements aux notifications
Ils sont liés à l'ancienne adresse et ne servent plus. Dans phpMyAdmin, sur la **nouvelle** base :
```sql
DELETE FROM push_abonnements;
```

### B6. Essayer la nouvelle adresse
Sur `https://app.prime-logistics.fr` :
- [ ] connexion administrateur, puis chauffeur, avec les mots de passe habituels
- [ ] planning, points et historique présents
- [ ] carte affichée, et calcul d'une tournée
- [ ] une ancienne photo de livraison s'ouvre
- [ ] une nouvelle photo s'envoie

À ce stade, c'est encore la version actuelle : c'est normal.

---

## Partie C. Brancher GitHub sur le nouveau serveur

### C1. Nouvelle clé
Dans PowerShell, sur ton PC :
```powershell
cd $env:USERPROFILE
ssh-keygen -t ed25519 -f prime-deploy-2 -N '""'
Get-Content prime-deploy-2.pub
ssh-keyscan -p 22 NOUVEAU_HOTE
```
Sur le **nouveau** serveur, ajoute la clé publique (la ligne qui commence par `ssh-ed25519`) :
```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
nano ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```
Teste depuis ton PC. Aucun mot de passe ne doit être demandé :
```powershell
ssh -i prime-deploy-2 NOUVEAU_USER@NOUVEAU_HOTE "ls ~/app-prime-logistics"
```

### C2. Remplacer les secrets
GitHub → `prime-logistics` → Settings → Secrets and variables → Actions. Si les secrets sont dans l'environnement `production`, change-les là.

| Secret | Nouvelle valeur |
|---|---|
| `IONOS_SSH_HOST` | `NOUVEAU_HOTE` |
| `IONOS_SSH_PORT` | `22` |
| `IONOS_SSH_USER` | `NOUVEAU_USER` |
| `IONOS_SSH_KEY` | tout le contenu du fichier `prime-deploy-2` |
| `IONOS_KNOWN_HOSTS` | les lignes de `ssh-keyscan` qui ne commencent pas par `#` |

Puis supprime `prime-deploy-2` de ton PC.

Sécurité : si un secret est oublié, le déploiement s'arrête avant d'écrire, car le dossier `app-prime-logistics` n'existe pas sur l'ancien serveur.

### C3. Essai à blanc
La V1.7 est déjà dans `master` (fusion du 23/12/2026, déploiement arrêté en erreur). Le nom du dossier est corrigé dans la branche `ci-dossier-serveur`.

Si le workflow est désactivé, réactive-le : Actions → Déploiement → Enable workflow. Puis Run workflow → branche **`ci-dossier-serveur`**, case **essai cochée**.

Lis la liste « Fichiers qui seraient SUPPRIMÉS ». Si un fichier important y figure, arrête-toi. `config/config.php` et `storage/` ne sont jamais touchés.

### C4. Installer la V1.7
1. Seulement si les parties A et B et l'essai C3 sont réussis : ouvre une pull request `ci-dossier-serveur` → `master`, puis fusionne-la. **La fusion lance le vrai déploiement.**
2. Le résumé doit finir par « Tout est OK ». Les lignes « À REMPLIR » (e-mails, Stripe) sont normales tant que l'inscription est fermée.
3. Dans phpMyAdmin, vérifie que ton entreprise n'est pas limitée. Le résultat doit être `interne` :
```sql
SELECT forfait, COUNT(*) FROM abonnements GROUP BY forfait;
```
4. Donne-toi les droits de propriétaire, sur le nouveau serveur :
```bash
cd ~/app-prime-logistics
php8.5 scripts/definir-proprietaire.php --email=TON_EMAIL
```

---

## Partie D. Terminer

### D1. Tâches planifiées
Regarde celles de l'ancien serveur (`crontab -l` ou menu IONOS), recrée-les sur le nouveau, puis supprime les anciennes. Remplace `DOSSIER` par le chemin complet affiché par `cd ~/app-prime-logistics && pwd`. Il faut au moins :

| Heure | Commande |
|---|---|
| 02:30 | `/usr/bin/php8.5 DOSSIER/scripts/backup-db.php` |
| 03:00 | `/usr/bin/php8.5 DOSSIER/scripts/purge.php` |
| 06:00 | `/usr/bin/php8.5 DOSSIER/scripts/forfaits-quotidien.php` |

### D2. Site vitrine
Dans `config/config.php` du **site** sur le serveur :
```php
'site_url'  => 'https://prime-logistics.fr',
'app_url'   => 'https://app.prime-logistics.fr',
'essai_url' => 'https://app.prime-logistics.fr/inscription',
```
Laisse `essai_ouvert` à `false`. Puis contrôle :
- [ ] « Se connecter » ouvre `app.prime-logistics.fr`
- [ ] `https://prime-logistics.fr/config/config.php` répond 403 ou 404
- [ ] `https://prime-logistics.fr/.git/config` répond 403 ou 404
- [ ] les 3 pages légales s'ouvrent

### D3. Téléphones
Chaque personne ouvre la nouvelle adresse, installe la nouvelle icône, se connecte, accepte les notifications, puis supprime l'ancienne icône. Une application installée reste liée à son adresse : ce n'est pas automatique.

Envoie une notification de test sur un iPhone et un Android.

### D4. Ancien hébergement
- Garde-le au moins **30 jours**, avec la page « a changé d'adresse ».
- Avant de le résilier, vérifie qu'il n'héberge pas aussi `primevisionsolutions.fr` ou d'autres sites.

---

## Revenir en arrière
Tant que personne n'a travaillé sur la nouvelle adresse, sur l'**ancien** serveur :
```bash
cd ~/clickandbuilds/prime-logistics
mv public public-page-demenagement
mv public-ancien public
```
L'ancienne application repart avec ses données. Si des tournées ont déjà été faites sur la nouvelle adresse, ne fais pas ce retour : elles seraient absentes de l'ancienne base.
