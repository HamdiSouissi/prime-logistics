# Prime Logistics — V1.4 « Livraison & preuves »

Tu travailles dans `C:\laragon\www\prime-logistics-v1.1`. Lis d'abord `AGENTS.md` et respecte-le (économie de tokens, `config/config.php` interdit, base de TEST uniquement, un commit par lot). **Une seule exception à `AGENTS.md`, autorisée par Hamdi pour l'étape 0 uniquement : tu pousses sur GitHub tous les commits locaux existants.** Après l'étape 0, plus aucun `git push`.

Tu suis ce document **pas à pas, dans l'ordre des lots**. **Tu n'inventes rien** : ni écran, ni élément, ni texte, ni couleur, ni taille, ni icône, ni règle métier en dehors de ce qui est écrit ici. Chaque valeur (px, couleur, texte, nom d'action, nom de colonne) est à reprendre **exactement**. Si une instruction ne correspond pas au code que tu trouves (nom différent, fonction déplacée), tu cherches avec `rg`, tu appliques le sens de l'instruction et tu le notes dans ton compte rendu. Si tu bloques sur une décision métier : tu t'arrêtes et tu poses UNE question courte.

**Tests : pendant toute cette version, tu n'écris, ne modifies et ne lances AUCUN test** (règle de Hamdi, voir `AGENTS.md`). La phase de tests se fera plus tard, à part. Seuls contrôles autorisés à la fin de chaque lot : `php -l <fichier>` sur chaque fichier PHP touché et `node --check <fichier>` sur chaque fichier JS touché.

Références (tu ne peux pas les ouvrir : **tout ce qu'elles contiennent est décrit ci-dessous**) : spécification validée `claude/SPEC-V1.4-Livraison-Preuves.md`, maquettes validées https://claude.ai/artifact/CTLGbkdLjHdMgzQCbPGdRi (14 écrans).

---

## Étape 0 — Pousser tout l'existant, puis ouvrir la V1.4

Dans PowerShell, à la racine du projet :

1. `git branch --show-current` → doit afficher `v1.3.3`. Sinon : tu t'arrêtes et tu me le dis.
2. `git status --short` → note la liste dans ton compte rendu.
3. S'il y a des changements non commités, ajoute **tous les fichiers touchés** sauf les fichiers interdits :
   ```powershell
   git add -A -- . ':!config/config.php' ':!storage' ':!graphify-out' ':!*.log' ':!*.zip'
   git diff --cached --stat
   ```
   Vérifie que `config/config.php` n'apparaît PAS dans `git diff --cached --stat` (sinon `git restore --staged config/config.php`). Puis :
   `git commit -m "chore: travaux V1.3.3 terminés avant la 1.4"`
   (Ce document, `docs/PROMPT-Antigravity-V1.4-Livraison-Preuves.md`, fait partie de ce commit.)
4. Pousse **tous les commits locaux de toutes les branches locales** :
   ```powershell
   git fetch origin
   git push origin --all
   ```
   Interdit : `--force`, `--force-with-lease`, `--tags`. Si un push est refusé (non fast-forward, authentification…) : tu t'arrêtes et tu me copies le message d'erreur complet.
5. Vérification : `git log origin/v1.3.3..v1.3.3 --oneline` doit être vide. Note dans le compte rendu la liste des branches poussées (`git branch -vv`).
6. `git switch -c v1.4` (nouvelle branche à partir de `v1.3.3`). **Tout le travail de la V1.4 se fait sur cette branche, qui ne sera PAS poussée** : Hamdi le fera.
7. Versions :
   - `public/index.php` : `$assetVersion = 'v134';`
   - `public/sw.js` : `const VERSION = 'prime-v134';` et `const ASSET_VERSION = 'v134';`
   - `public/assets/js/version.js` : `export const VERSION_APPLI = '1.4.0';`
   - `CHANGELOG.md` : nouvelle section tout en haut `## [1.4.0] — 2026-12-13` avec la ligne « Livraison & preuves : protocole de livraison configurable, chargement, périmés, BL modifiable, signature, rôle Préparateur, catalogue produits. Cache `prime-v134` / `v134`. Migration : `database/migrations/020_livraison_preuves.sql`. » (tu la compléteras au lot 12).
   - Dans la fenêtre « Nouveautés » de la barre de menus (`menubar.js`), le titre devient « Nouveautés de la version 1.4 » et les 3 lignes deviennent : « Déroulé de livraison avec photos, périmés, BL modifiable et signature. » · « Nouveau rôle Préparateur et catalogue de produits. » · « Fiche de livraison consultable par le chauffeur et le dispatcher. »
   - Mets aussi à jour la ligne « Branche de travail actuelle » de `AGENTS.md` : `v1.4`.
   Commit : `chore: ouverture de la version 1.4`.

**Règle de version pour la suite** : tu ne changes plus `$assetVersion` à chaque lot ; tu restes sur `v134` pendant tout le développement (une seule montée de version pour toute la 1.4). Chaque nouveau fichier CSS/JS servi est ajouté à `SHELL_ASSETS` de `public/sw.js` au moment où tu le crées.

---

## Vue d'ensemble — ce qu'on construit

1. **Un moteur de protocole** : l'application ne code pas « la livraison Franprix » ; elle code une **bibliothèque de blocs** (photo, compteur par point, saisie de produits, BL modifiable, résumé, texte, signature) et une **définition JSON stockée en base** les assemble en étapes. Hiérarchie : Entreprise → Protocole → Étapes → Actions.
2. **3 protocoles livrés** : « Chargement au dépôt » (au démarrage de la tournée), « Produits frais · Magasin » (A → B ⇄ C → D), « Dépose · Boutique » (A → B → C).
3. **Configuration par l'administrateur** : écran « Type d'activité » + écran « Paramètres de livraison ».
4. **Rôle Préparateur** : prépare le BL de chaque point la veille.
5. **Catalogue de produits** : import Excel/CSV, ajout un par un, création au scan, lecture des codes-barres (ZXing hébergé sur le serveur).
6. **Numéro de magasin** sur chaque point.
7. **Fiches de consultation** en lecture seule (chauffeur, dispatcher mobile, dispatcher ordinateur avec « Exporter PDF »).
8. **Hors ligne** : tout est enregistré d'abord sur le téléphone, puis envoyé.

**Compatibilité obligatoire** : tant que l'administrateur n'a pas choisi de type d'activité (`entreprises.activite IS NULL`), **l'application se comporte exactement comme aujourd'hui** (pas de chargement, bouton « Terminé » inchangé, aucun écran de livraison). La production a déjà des données réelles.

### Nouveaux fichiers (liste complète)

| Fichier | Rôle |
|---|---|
| `database/migrations/020_livraison_preuves.sql` | Lot 1 |
| `src/Services/Livraison/Protocoles.php` | Définitions par défaut des 3 protocoles + validation d'une définition |
| `src/Services/Livraison/MoteurProtocole.php` | Règles serveur : obligations, verrouillage |
| `src/Repositories/ProduitsRepository.php` | Catalogue |
| `src/Repositories/LivraisonsRepository.php` | Livraisons, réponses, lignes |
| `src/Repositories/ChargementsRepository.php` | Chargements + cagettes |
| `src/Repositories/PreparationsRepository.php` | Préparations + lignes |
| `src/Repositories/MediasRepository.php` | Photos et signatures |
| `src/Api/Metier/Livraison.php` | Actions `livraison.*`, `chargement.*`, `activite.*`, `protocoles.*` |
| `src/Api/Metier/Produits.php` | Actions `produits.*` |
| `src/Api/Metier/Preparation.php` | Actions `preparation.*` |
| `src/Api/Metier/Medias.php` | Actions `medias.*` |
| `public/assets/css/livraison.css` | Tout le style de la V1.4 (classes `lv-*`) |
| `public/assets/js/livraison/moteur.js` | Fonctions PURES : état des étapes, obligations, totaux |
| `public/assets/js/livraison/stockage.js` | IndexedDB du téléphone |
| `public/assets/js/livraison/envoi.js` | Envoi des données et des photos |
| `public/assets/js/livraison/photo.js` | Prise de photo, réduction, visionneuse |
| `public/assets/js/livraison/scan.js` | Lecture de codes-barres (ZXing) |
| `public/assets/js/livraison/produits.js` | Recherche locale dans le catalogue + feuille « Nouveau produit » |
| `public/assets/js/livraison/ui.js` | Composants communs (en-tête de point, barre d'étapes, tuile photo, compteur −/+, ligne de BL) |
| `public/assets/js/livraison/chargement.js` | Feuille « Chargement au dépôt » |
| `public/assets/js/livraison/feuille-livraison.js` | Feuilles de livraison Magasin et Boutique |
| `public/assets/js/livraison/signature.js` | Cadre de signature |
| `public/assets/js/livraison/fiche.js` | Fiche de livraison (mobile) + fenêtre dispatcher ordinateur |
| `public/assets/js/screens/activite.js` | Écran « Type d'activité » |
| `public/assets/js/screens/parametres-livraison.js` | Écran « Paramètres de livraison » |
| `public/assets/js/screens/produits.js` | Écran « Produits » |
| `public/assets/js/screens/preparation.js` | Écran « Préparation » + feuille « Préparer le point » |
| `public/assets/vendor/zxing/` | Lecteur de codes-barres (lot 3) |
| `scripts/purge-medias.php` | Purge des photos expirées (lot 11) |

Interface 100 % en français, commentaires en français, `textContent` pour toute donnée externe (noms de points, produits, motifs, noms de personnes). Les SVG de ce document sont des constantes du code : `innerHTML` autorisé UNIQUEMENT pour ces constantes.

---

## Lot 1 — Base de données (migration 020)

Crée `database/migrations/020_livraison_preuves.sql`, **idempotente et relançable**, exactement dans le style de `012_utilisateurs_domicile.sql` (chaque `ALTER` protégé par un test `information_schema` + `PREPARE`/`EXECUTE`), `CREATE TABLE IF NOT EXISTS` pour les tables. InnoDB, `utf8mb4_unicode_ci`, identifiants `CHAR(36)`. En-tête de commentaire : `-- Prime Logistics V1.4 — Migration 020 : livraison & preuves (protocoles, chargement, livraisons, photos, produits, préparation).`

### 1.1 Colonnes ajoutées

| Table | Colonne | Définition |
|---|---|---|
| `lieux` | `numero` | `VARCHAR(30) NULL AFTER nom` |
| `utilisateurs` | `role` | `MODIFY role ENUM('admin','dispatcher','chauffeur','preparateur') NOT NULL DEFAULT 'chauffeur'` (protégé : seulement si `COLUMN_TYPE` ne contient pas déjà `preparateur`) |
| `entreprises` | `activite` | `VARCHAR(40) NULL` (valeurs : `NULL` = pas encore choisi, `produits_frais` en V1.4) |
| `entreprises` | `motifs_bl` | `JSON NULL` (NULL = motifs par défaut) |
| `entreprises` | `photos_conservation_j` | `SMALLINT UNSIGNED NOT NULL DEFAULT 90` |

### 1.2 Tables créées

```sql
CREATE TABLE IF NOT EXISTS protocoles (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,          -- chargement_depot | produits_frais_magasin | depose_boutique
  nom VARCHAR(120) NOT NULL,
  version SMALLINT UNSIGNED NOT NULL,
  definition JSON NOT NULL,
  actif TINYINT(1) NOT NULL DEFAULT 1,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_protocole_version (entreprise_id, code, version),
  KEY idx_protocole_actif (entreprise_id, code, actif),
  CONSTRAINT fk_protocole_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS protocoles_types_points (
  entreprise_id CHAR(36) NOT NULL,
  type_point ENUM('magasin','boutique') NOT NULL,
  protocole_code VARCHAR(40) NOT NULL,
  PRIMARY KEY (entreprise_id, type_point),
  CONSTRAINT fk_ptp_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chargements (
  id CHAR(36) NOT NULL,                 -- UUID créé par le téléphone
  entreprise_id CHAR(36) NOT NULL,
  tournee_id CHAR(36) NOT NULL,
  protocole_id CHAR(36) NOT NULL,
  debut DATETIME NOT NULL,
  fin DATETIME NULL,
  statut ENUM('en_cours','valide') NOT NULL DEFAULT 'en_cours',
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_chargement_tournee (tournee_id),
  CONSTRAINT fk_chargement_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_chargement_tournee FOREIGN KEY (tournee_id) REFERENCES tournees (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chargement_cagettes (
  chargement_id CHAR(36) NOT NULL,
  arret_id CHAR(36) NOT NULL,
  nombre SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (chargement_id, arret_id),
  CONSTRAINT fk_cc_chargement FOREIGN KEY (chargement_id) REFERENCES chargements (id) ON DELETE CASCADE,
  CONSTRAINT fk_cc_arret FOREIGN KEY (arret_id) REFERENCES arrets (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS livraisons (
  id CHAR(36) NOT NULL,                 -- UUID créé par le téléphone
  entreprise_id CHAR(36) NOT NULL,
  arret_id CHAR(36) NOT NULL,
  protocole_id CHAR(36) NOT NULL,
  protocole_version SMALLINT UNSIGNED NOT NULL,
  statut ENUM('en_cours','verrouillee','echec') NOT NULL DEFAULT 'en_cours',
  etape_courante VARCHAR(10) NOT NULL,
  etapes_validees JSON NOT NULL,        -- ex. ["A","B"]
  ouverte_le DATETIME NOT NULL,
  verrouille_le DATETIME NULL,
  responsable_nom VARCHAR(120) NULL,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_livraison_arret (arret_id),
  KEY idx_livraison_entreprise (entreprise_id, statut),
  CONSTRAINT fk_livraison_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_livraison_arret FOREIGN KEY (arret_id) REFERENCES arrets (id) ON DELETE CASCADE,
  CONSTRAINT fk_livraison_protocole FOREIGN KEY (protocole_id) REFERENCES protocoles (id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS livraison_reponses (
  livraison_id CHAR(36) NOT NULL,
  etape VARCHAR(10) NOT NULL,
  action VARCHAR(40) NOT NULL,
  valeur JSON NOT NULL,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (livraison_id, etape, action),
  CONSTRAINT fk_lr_livraison FOREIGN KEY (livraison_id) REFERENCES livraisons (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS livraison_lignes (
  id CHAR(36) NOT NULL,
  livraison_id CHAR(36) NOT NULL,
  type ENUM('perime','bl') NOT NULL,
  produit_id CHAR(36) NULL,
  code_barres VARCHAR(32) NULL,
  libelle VARCHAR(160) NOT NULL,
  qte_initiale SMALLINT UNSIGNED NULL,  -- quantité préparée (BL) ; NULL = ligne ajoutée ou BL non préparé
  qte_finale SMALLINT UNSIGNED NOT NULL,
  motif VARCHAR(60) NULL,
  note VARCHAR(200) NULL,
  source ENUM('scan','recherche','preparation','ajout') NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY idx_ll_livraison (livraison_id, type, position),
  CONSTRAINT fk_ll_livraison FOREIGN KEY (livraison_id) REFERENCES livraisons (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS medias (
  id CHAR(36) NOT NULL,                 -- UUID créé par le téléphone
  entreprise_id CHAR(36) NOT NULL,
  livraison_id CHAR(36) NULL,
  chargement_id CHAR(36) NULL,
  etape VARCHAR(10) NOT NULL,
  action VARCHAR(40) NOT NULL,
  type ENUM('photo','signature') NOT NULL,
  chemin VARCHAR(255) NULL,             -- NULL tant que le fichier n'est pas reçu
  temperature DECIMAL(4,1) NULL,
  pris_le DATETIME NOT NULL,
  lat DECIMAL(9,7) NULL,
  lng DECIMAL(10,7) NULL,
  octets INT UNSIGNED NULL,
  recu_le DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_media_livraison (livraison_id),
  KEY idx_media_chargement (chargement_id),
  KEY idx_media_purge (entreprise_id, pris_le),
  CONSTRAINT fk_media_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS produits (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  code_barres VARCHAR(32) NOT NULL,
  libelle VARCHAR(160) NOT NULL,
  categorie VARCHAR(60) NULL,
  actif TINYINT(1) NOT NULL DEFAULT 1,
  cree_par_scan TINYINT(1) NOT NULL DEFAULT 0,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_produit_code (entreprise_id, code_barres),
  KEY idx_produit_maj (entreprise_id, maj_le),
  CONSTRAINT fk_produit_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS produits_imports (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  fichier VARCHAR(160) NOT NULL,
  nouveaux INT UNSIGNED NOT NULL,
  mis_a_jour INT UNSIGNED NOT NULL,
  erreurs JSON NOT NULL,
  importe_le DATETIME NOT NULL,
  importe_par CHAR(36) NULL,
  PRIMARY KEY (id),
  KEY idx_pi_entreprise (entreprise_id, importe_le),
  CONSTRAINT fk_pi_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS preparations (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  tournee_id CHAR(36) NULL,             -- tournée réelle si elle existe déjà
  affectation_id CHAR(36) NULL,         -- sinon l'affectation du planning
  lieu_id CHAR(36) NOT NULL,
  date DATE NOT NULL,
  statut ENUM('a_preparer','prepare') NOT NULL DEFAULT 'a_preparer',
  cagettes SMALLINT UNSIGNED NULL,
  prepare_par CHAR(36) NULL,
  prepare_le DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_preparation (entreprise_id, date, affectation_id, lieu_id),
  KEY idx_preparation_lieu (entreprise_id, lieu_id, date),
  CONSTRAINT fk_prep_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_prep_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS preparation_lignes (
  id CHAR(36) NOT NULL,
  preparation_id CHAR(36) NOT NULL,
  produit_id CHAR(36) NULL,
  code_barres VARCHAR(32) NULL,
  libelle VARCHAR(160) NOT NULL,
  quantite SMALLINT UNSIGNED NOT NULL,
  position SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY idx_pl_preparation (preparation_id, position),
  CONSTRAINT fk_pl_preparation FOREIGN KEY (preparation_id) REFERENCES preparations (id) ON DELETE CASCADE
);
```
(Ajoute `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci` à chaque table, comme les autres migrations.)

Avant d'écrire `preparations`, vérifie avec `rg -n "affectation" database/migrations src/Repositories/AffectationsRepository.php` comment une tournée planifiée (tournée type ou tournée libre) est identifiée pour un jour donné, et adapte **seulement le nom** de la colonne de rattachement si une autre clé est plus juste ; note-le dans le compte rendu.

### 1.3 Aucune donnée insérée par la migration

La migration n'insère **aucun** protocole. Les protocoles sont créés par le serveur au moment où l'administrateur choisit son type d'activité (lot 4). `activite` reste `NULL` pour toutes les entreprises existantes → comportement actuel conservé.

### 1.4 Rôles (`src/Security/Roles.php`)

- Nouvelles constantes :
  ```php
  public const PREPARATION = ['admin', 'dispatcher', 'preparateur'];
  public const CATALOGUE = ['admin', 'dispatcher', 'preparateur', 'chauffeur'];
  ```
  Ne modifie PAS `TOUS` (le préparateur ne doit pas accéder aux tournées, à la synchronisation, au routage).
- Ajoute `'preparateur'` aux rôles de ces actions existantes : `ping`, `auth.login`, `auth.logout`, `auth.me`, `auth.password`, `push.cle`, `push.abonner`, `push.desabonner`, `push.test`.
- Nouvelles actions (toutes dans `ACTIONS`, celles marquées ✎ aussi dans `ECRITURE`) :

| Action | Rôles | ✎ |
|---|---|---|
| `livraison.config` | `TOUS` | |
| `activite.choisir` | `['admin']` | ✎ |
| `protocoles.parametres` | `['admin']` | |
| `protocoles.parametres.save` | `['admin']` | ✎ |
| `chargement.enregistrer` | `['chauffeur']` | ✎ |
| `livraison.enregistrer` | `['chauffeur']` | ✎ |
| `livraison.verrouiller` | `['chauffeur']` | ✎ |
| `livraison.fiche` | `TOUS` | |
| `medias.upload` | `['chauffeur']` | ✎ |
| `medias.get` | `TOUS` | |
| `produits.catalogue` | `CATALOGUE` | |
| `produits.save` | `CATALOGUE` | ✎ |
| `produits.desactiver` | `PREPARATION` | ✎ |
| `produits.import.analyser` | `PREPARATION` | ✎ |
| `produits.import.valider` | `PREPARATION` | ✎ |
| `produits.modele` | `PREPARATION` | |
| `produits.dernier_import` | `PREPARATION` | |
| `preparation.semaine` | `PREPARATION` | |
| `preparation.point` | `PREPARATION` | |
| `preparation.point.save` | `PREPARATION` | ✎ |

  (`produits.save` est ouvert au chauffeur uniquement pour la création d'un produit inconnu au scan : le gestionnaire refuse au chauffeur toute modification d'un produit existant.)
- Ajoute `require __DIR__ . '/Metier/Livraison.php';`, `Produits.php`, `Preparation.php`, `Medias.php` à la fin de `src/Api/metier.php`.
- Cherche avec `rg -n "'chauffeur'" src public/assets/js --glob '!*.min.js'` les endroits qui listent les rôles (création de compte, validation du rôle, libellés « Chauffeur / Dispatcher / Administrateur », « Voir en tant que ») et ajoute `preparateur` avec le libellé **« Préparateur »**. « Voir en tant que » : l'administrateur peut afficher un préparateur ; le dispatcher non (il ne voit que les chauffeurs, règle actuelle).

Commit : `feat(livraison): migration 020 et rôles`.

---

## Lot 2 — Moteur de protocole et API serveur

### 2.1 Les blocs (bibliothèque V1.4)

| `bloc` | Paramètres de l'action | Réponse enregistrée (`valeur` JSON) | Obligation satisfaite quand… |
|---|---|---|---|
| `photo` | `libelle`, `libelle_court`, `libelle_fiche`, `obligatoire`, `temperature` (bool) | `{"media_id":"…","temperature":3.9}` (`temperature` facultative, `null` si non saisie) | `media_id` présent |
| `compteur_par_point` | `libelle`, `obligatoire`, `min` (0) | `{"<arret_id>": 3, …}` | chaque arrêt de la tournée a un nombre ≥ `min` |
| `saisie_produits` | `libelle`, `obligatoire` | `{"aucun": false}` + lignes `livraison_lignes` de type `perime` | au moins 1 ligne `perime` OU `aucun === true` |
| `liste_bl_modifiable` | `libelle`, `obligatoire` | `{}` + lignes de type `bl` | au moins 1 ligne `bl`, et chaque ligne dont `qte_finale ≠ qte_initiale` (avec `qte_initiale` non NULL) a un `motif` ; motif `Autre` → `note` non vide |
| `resume` | `tableaux` : `["perimes","bl"]` ou `["bl"]` | rien | toujours satisfaite |
| `texte` | `libelle`, `obligatoire` | `{"texte":"Mme Laurent"}` | texte non vide (après `trim`) |
| `signature` | `obligatoire` | `{"media_id":"…"}` | `media_id` présent |

### 2.2 Les règles d'enchaînement (`regle` d'une étape)

- `ouverture` : disponible tout de suite ; tant qu'elle n'est pas validée, toutes les autres étapes sont verrouillées.
- `groupe_libre` : disponible dès que toutes les étapes `ouverture` sont validées ; les étapes d'un même groupe se font dans n'importe quel ordre.
- `sequence` : disponible dès que **toutes les étapes qui la précèdent** dans la liste sont validées.
- `cloture` : disponible dès que toutes les autres étapes sont validées ; sa validation **verrouille** la livraison.
- Avant la clôture, toute étape déjà validée peut être rouverte. Si une modification rend une action obligatoire non satisfaite, l'étape perd son état « validée » (elle redevient « disponible ») et la clôture redevient verrouillée.
- Une étape est validée uniquement par le bouton « Valider l'étape », qui n'est actif que si toutes ses actions obligatoires sont satisfaites.

### 2.3 Les définitions par défaut (`src/Services/Livraison/Protocoles.php`)

`Protocoles::defaut(string $code): array` renvoie exactement ces 3 définitions (tableaux PHP équivalents à ce JSON) :

```json
{
  "code": "chargement_depot",
  "nom": "Chargement au dépôt",
  "aide": null, "aide_etapes": [],
  "etapes": [
    { "code": "CH", "nom": "Chargement", "regle": "ouverture", "actions": [
      { "code": "cagettes", "bloc": "compteur_par_point", "libelle": "Cagettes trouvées par point", "obligatoire": true, "min": 0 },
      { "code": "photo_temp_camion", "bloc": "photo", "libelle": "Température camion", "libelle_court": "Température camion", "libelle_fiche": "Camion", "obligatoire": true, "temperature": true },
      { "code": "photo_cagettes", "bloc": "photo", "libelle": "Cagettes chargées", "libelle_court": "Cagettes chargées", "libelle_fiche": "Cagettes", "obligatoire": true, "temperature": false },
      { "code": "photo_plaque", "bloc": "photo", "libelle": "Plaque d'immatriculation", "libelle_court": "Plaque d'immatriculation", "libelle_fiche": "Plaque", "obligatoire": true, "temperature": false }
    ]}
  ]
}
```

```json
{
  "code": "produits_frais_magasin",
  "nom": "Produits frais",
  "aide": "B et C dans l'ordre de votre choix, puis D pour terminer.", "aide_etapes": ["A"],
  "etapes": [
    { "code": "A", "nom": "Arrivée", "regle": "ouverture", "actions": [
      { "code": "photo_temp_camion", "bloc": "photo", "libelle": "Température du camion", "libelle_court": "Temp. camion", "libelle_fiche": "Camion", "obligatoire": true, "temperature": true }
    ]},
    { "code": "B", "nom": "Périmés", "regle": "groupe_libre", "actions": [
      { "code": "photo_temp_vitrine", "bloc": "photo", "libelle": "Température vitrine", "libelle_court": "Temp. vitrine", "libelle_fiche": "Vitrine", "obligatoire": true, "temperature": true },
      { "code": "photo_vitrine_avant", "bloc": "photo", "libelle": "Vitrine avant", "libelle_court": "Vitrine avant", "libelle_fiche": "Avant", "obligatoire": true, "temperature": false },
      { "code": "photo_vitrine_apres_retrait", "bloc": "photo", "libelle": "Vitrine après retrait", "libelle_court": "Après retrait", "libelle_fiche": "Après retrait", "obligatoire": true, "temperature": false },
      { "code": "photo_cagette_perimes", "bloc": "photo", "libelle": "Cagette de périmés", "libelle_court": "Cagette de périmés", "libelle_fiche": "Périmés", "obligatoire": false, "temperature": false },
      { "code": "saisie_perimes", "bloc": "saisie_produits", "libelle": "Saisie des périmés", "obligatoire": true }
    ]},
    { "code": "C", "nom": "Mise en rayon", "regle": "groupe_libre", "actions": [
      { "code": "photo_rayon", "bloc": "photo", "libelle": "Vitrine après mise en rayon", "libelle_court": "Mise en rayon", "libelle_fiche": "Mise en rayon", "obligatoire": true, "temperature": false },
      { "code": "bl", "bloc": "liste_bl_modifiable", "libelle": "Bon de livraison", "obligatoire": true }
    ]},
    { "code": "D", "nom": "Clôture", "regle": "cloture", "actions": [
      { "code": "resume", "bloc": "resume", "tableaux": ["perimes", "bl"] },
      { "code": "responsable", "bloc": "texte", "libelle": "Responsable du magasin", "obligatoire": true },
      { "code": "signature", "bloc": "signature", "obligatoire": true }
    ]}
  ]
}
```

```json
{
  "code": "depose_boutique",
  "nom": "Dépose",
  "aide": "Ordre imposé : A, B puis C. Retour à B possible avant la signature.", "aide_etapes": ["B"],
  "etapes": [
    { "code": "A", "nom": "Arrivée", "regle": "ouverture", "actions": [
      { "code": "photo_temp_camion", "bloc": "photo", "libelle": "Température du camion", "libelle_court": "Temp. camion", "libelle_fiche": "Camion", "obligatoire": true, "temperature": true }
    ]},
    { "code": "B", "nom": "Dépose", "regle": "sequence", "actions": [
      { "code": "photo_cartons", "bloc": "photo", "libelle": "Photo des cartons", "libelle_court": "Cartons", "libelle_fiche": "Cartons", "obligatoire": true, "temperature": false },
      { "code": "bl", "bloc": "liste_bl_modifiable", "libelle": "Bon de livraison", "obligatoire": true }
    ]},
    { "code": "C", "nom": "Signature", "regle": "cloture", "actions": [
      { "code": "resume", "bloc": "resume", "tableaux": ["bl"] },
      { "code": "responsable", "bloc": "texte", "libelle": "Responsable de la boutique", "obligatoire": true },
      { "code": "signature", "bloc": "signature", "obligatoire": true }
    ]}
  ]
}
```

`Protocoles::valider(array $def): void` lève une `InvalidArgumentException` si : un `bloc` est inconnu, un `code` d'étape ou d'action est en double, il n'y a pas exactement une étape `cloture` en dernière position, ou la première étape n'est pas `ouverture`.

**Motifs du BL par défaut** (si `entreprises.motifs_bl` est NULL) : `["Produit manquant", "Étagère trop pleine", "Refus magasin", "Autre"]`. « Autre » est toujours présent, toujours en dernier, jamais supprimable. Motif réservé, jamais affiché dans la liste de choix : « Ajouté sur place ».
**Motifs courts** (utilisés dans le résumé et la fiche) : Produit manquant → « Manquant », Étagère trop pleine → « Étagère », Refus magasin → « Refus », Autre → « Autre », Ajouté sur place → « Ajouté » ; un motif ajouté par l'administrateur s'affiche en entier.

### 2.4 `MoteurProtocole.php` (serveur)

- `obligationsSatisfaites(array $def, string $etape, array $reponses, array $lignes, array $arretsTournee): bool` — règles du tableau 2.1.
- `peutVerrouiller(...)` : toutes les étapes validées + obligations de la clôture satisfaites. Pour les photos et la signature, le serveur vérifie que le `media_id` est **déclaré** dans `medias` (ligne existante) ; le fichier lui-même peut arriver plus tard (hors ligne).

### 2.5 Actions de l'API (`src/Api/Metier/Livraison.php`)

Toutes les actions renvoient avec `Response::success(...)` / les erreurs existantes du projet (cherche comment `TourneeLibre.php` renvoie une erreur 400/403/409 et fais pareil). Toute requête SQL est préparée, toujours filtrée par `entreprise_id` de la session.

- **`livraison.config`** → 
  ```json
  { "activite": "produits_frais" | null,
    "protocoles": { "chargement": {"id":"…","version":1,"definition":{…}},
                    "magasin":    {"id":"…","version":1,"definition":{…}},
                    "boutique":   {"id":"…","version":1,"definition":{…}} },
    "motifs_bl": ["Produit manquant","Étagère trop pleine","Refus magasin","Autre"],
    "photos_conservation_j": 90 }
  ```
  Si `activite` est NULL : `protocoles` = `null`. `magasin` / `boutique` = le protocole actif dont le `code` est rattaché au type par `protocoles_types_points`. Le téléphone appelle cette action au démarrage de l'application (après `auth.me`) et la garde en IndexedDB (lot 9) pour le hors ligne.
- **`activite.choisir`** `{ "activite": "produits_frais" }` (seule valeur acceptée) : enregistre `entreprises.activite` ; si l'entreprise n'a encore aucun protocole, insère les 3 protocoles par défaut en version 1 (actifs) et les 2 lignes `protocoles_types_points` (`magasin` → `produits_frais_magasin`, `boutique` → `depose_boutique`). Idempotent.
- **`protocoles.parametres`** → les 3 définitions actives (avec `version`), `motifs_bl`, `photos_conservation_j`.
- **`protocoles.parametres.save`** `{ "obligatoires": { "produits_frais_magasin": { "photo_cagette_perimes": true, … }, … }, "motifs_bl": [...], "photos_conservation_j": 90 }` :
  - pour chaque protocole dont au moins un `obligatoire` change : nouvelle ligne `protocoles` avec `version + 1`, la nouvelle définition (seul le champ `obligatoire` des actions de bloc `photo`, `compteur_par_point`, `saisie_produits`, `liste_bl_modifiable` peut changer ; les blocs `resume`, `texte`, `signature` restent tels quels), `actif = 1`, et l'ancienne passe à `actif = 0`. Les livraisons déjà ouvertes gardent leur version (`livraisons.protocole_id`).
  - `motifs_bl` : 1 à 12 motifs, 1 à 40 caractères chacun, sans doublon, « Autre » forcé en dernier, « Ajouté sur place » refusé.
  - `photos_conservation_j` ∈ {30, 90, 180, 365}.
- **`chargement.enregistrer`** — instantané complet envoyé par le téléphone (dernier envoi gagne) :
  ```json
  { "id":"uuid", "tournee_id":"uuid", "protocole_id":"uuid", "debut":"2026-12-14T05:02:10",
    "statut":"en_cours"|"valide", "fin":null|"…",
    "cagettes": { "<arret_id>": 3, … },
    "medias": [ { "id":"uuid","etape":"CH","action":"photo_temp_camion","type":"photo","temperature":3.8,"pris_le":"…","lat":45.75,"lng":4.83 } ] }
  ```
  Vérifie que la tournée appartient au chauffeur connecté. Une fois `valide`, un nouvel envoi avec `en_cours` est refusé (409, motif `CHARGEMENT_VALIDE`). Les `medias` sont déclarés (INSERT IGNORE de la ligne `medias`, `chemin` NULL).
- **`livraison.enregistrer`** — instantané complet (dernier envoi gagne) :
  ```json
  { "id":"uuid", "arret_id":"uuid", "protocole_id":"uuid", "statut":"en_cours"|"echec",
    "etape_courante":"B", "etapes_validees":["A"], "ouverte_le":"…",
    "reponses": { "A": { "photo_temp_camion": {"media_id":"…","temperature":3.9} }, "B": {…} },
    "lignes": [ { "id":"uuid","type":"perime","produit_id":"…","code_barres":"…","libelle":"…","qte_initiale":null,"qte_finale":3,"motif":null,"note":null,"source":"scan","position":0 } ],
    "responsable_nom": null,
    "medias": [ … même forme que pour le chargement … ] }
  ```
  Remplace en transaction les réponses et les lignes de cette livraison. **Si la livraison est `verrouillee` en base : refus 409, motif `LIVRAISON_VERROUILLEE`, rien n'est écrit — même pour l'administrateur.** Vérifie que l'arrêt appartient à une tournée du chauffeur connecté.
- **`livraison.verrouiller`** `{ "id":"uuid", "verrouille_le":"…" }` (envoyé juste après le dernier `livraison.enregistrer`) : vérifie `peutVerrouiller`, passe `statut = 'verrouillee'`, `verrouille_le`. Déjà verrouillée → succès sans rien changer (idempotent). Obligations non remplies → 409, motif `OBLIGATIONS_MANQUANTES` avec la liste `[{etape, action}]`.
- **`livraison.fiche`** `{ "arret_id":"uuid" }` → tout ce qu'il faut pour la fiche (lot 10) : point (numéro, nom, adresse, type), tournée (nom, couleur, chauffeur), arrêt (position, arrivée, fin, statut, motif d'échec), livraison (statut, heures, responsable, version de la définition + la définition), réponses, lignes, médias (id, étape, action, type, température, `pris_le`, `recu` bool), chargement de la tournée (heures, cagettes de CET arrêt, médias du chargement), préparation de ce point (`prepare_par` nom, `prepare_le`). Droits : chauffeur = seulement ses tournées ; admin/dispatcher = leur entreprise ; préparateur = refusé (403).

### 2.6 Photos (`src/Api/Metier/Medias.php`)

- **`medias.upload`** (multipart, comme les imports de fichiers existants : suis le modèle de `src/Api/routes-fichiers.php`) : champs `id` + `fichier`. La ligne `medias` doit déjà exister (déclarée par un `enregistrer`) et appartenir à une livraison/chargement d'une tournée du chauffeur connecté. Contrôles : taille ≤ 2 Mo ; type réel vérifié avec `finfo` : `image/jpeg` (photo) ou `image/png` (signature). Fichier écrit dans `storage/medias/<entreprise_id>/<AAAA-MM>/<id>.jpg` (ou `.png`), dossiers créés en `0750`. Met `chemin`, `octets`, `recu_le`. Déjà reçu → succès sans réécrire (idempotent). **Ce téléversement est accepté même si la livraison est verrouillée**, puisque le média a été déclaré avant le verrouillage.
- **`medias.get`** (GET `?action=medias.get&id=…`) : vérifie les droits comme `livraison.fiche`, puis envoie le fichier avec `Content-Type` exact, `Cache-Control: private, max-age=86400`, `X-Content-Type-Options: nosniff`. Fichier absent → 404. Le chemin est toujours reconstruit depuis la base, jamais depuis un paramètre.
- Ajoute `storage/medias/` au `.gitignore` (`/storage/medias/`). Ne journalise jamais les coordonnées.

### 2.7 Préparation dans les données de la tournée du chauffeur

Dans la réponse existante qui fournit au téléphone ses tournées du jour (`tours.today` et/ou `planning.mine` : cherche avec `rg -n "tours.today|planning.mine" src`), ajoute pour chaque arrêt :
`"numero": "1042" | null`, `"preparation": { "lignes": [ {"produit_id","code_barres","libelle","quantite"} ], "cagettes": 4|null, "prepare_par": "Sami", "prepare_le": "…" } | null`.
Et dans `live.today` (`src/Api/Metier/Suivi.php`), pour chaque arrêt : `"numero"` et `"livraison": { "statut": "en_cours"|"verrouillee"|"echec", "etape_courante": "B" } | null`.

Commit : `feat(livraison): moteur de protocole et API`.

---

## Lot 3 — Style commun, composants et lecteur de codes-barres

### 3.1 `public/assets/css/livraison.css`

Lié dans `public/index.php` juste APRÈS la dernière feuille de style existante, avec `?v=<?= $e($assetVersion) ?>`, et ajouté à `SHELL_ASSETS`. Contenu **exact** (ce sont les styles des maquettes) :

```css
/* V1.4 Livraison & preuves — styles des maquettes validées (préfixe lv-). */
.lv-dim{position:fixed;inset:0;background:rgba(0,0,0,.18)}
.lv-glass{background:linear-gradient(160deg,rgba(248,248,250,.78),rgba(240,240,245,.66));backdrop-filter:blur(30px) saturate(200%);-webkit-backdrop-filter:blur(30px) saturate(200%);box-shadow:inset 0 1px 1px rgba(255,255,255,.9),0 24px 60px rgba(0,0,0,.2)}
.lv-sheet{position:fixed;left:10px;right:10px;top:calc(48px + env(safe-area-inset-top));bottom:calc(12px + env(safe-area-inset-bottom));border-radius:26px;display:flex;flex-direction:column;overflow:hidden;color:#1C1C1E;font-size:15px;line-height:1.3}
@media (min-width:1024px) and (min-height:600px){.lv-sheet{left:50%;right:auto;width:440px;margin-left:-220px;top:80px;bottom:80px}}
.lv-tb{height:46px;flex:none;display:flex;align-items:center;gap:8px;padding:0 12px 0 16px;border-bottom:.5px solid rgba(0,0,0,.08)}
.lv-tb h1{margin:0;font-size:17px;font-weight:700;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lv-xbtn{width:32px;height:32px;border-radius:16px;border:0;background:rgba(120,120,128,.16);display:flex;align-items:center;justify-content:center;flex:none;padding:0}
.lv-body{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:12px;display:flex;flex-direction:column;gap:12px}
.lv-foot{flex:none;padding:8px 12px 12px;display:flex;gap:8px;border-top:.5px solid rgba(0,0,0,.06)}
.lv-cap{font-size:12px;font-weight:600;color:#545458;text-transform:uppercase;letter-spacing:.02em;margin:0 4px -4px;display:flex;justify-content:space-between;gap:8px}
.lv-card{background:rgba(255,255,255,.58);border-radius:14px}
.lv-row{display:flex;align-items:center;gap:10px;padding:8px 12px;min-height:48px}
.lv-card>.lv-row+.lv-row,.lv-card>.lv-sep{border-top:.5px solid rgba(0,0,0,.1)}
.lv-grow{flex:1;min-width:0}
.lv-ttl{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lv-sub{font-size:13px;color:#545458}
.lv-mono{font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:12px;color:#545458}
.lv-pill{height:44px;border-radius:22px;border:0;font:600 15px/1 -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 16px;flex:1;white-space:nowrap;text-decoration:none;cursor:pointer}
.lv-pill.k{background:rgba(10,10,10,.9);color:#fff}
.lv-pill.w{background:rgba(255,255,255,.65);color:#1C1C1E;box-shadow:inset 0 0 0 .5px rgba(0,0,0,.1)}
.lv-pill.off,.lv-pill:disabled{background:rgba(120,120,128,.2);color:#6C6C70;cursor:default}
.lv-pill.sm{height:36px;font-size:14px;flex:none;padding:0 14px}
.lv-pill.red{color:#C2312B}
.lv-tag{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:11px;font-size:12px;font-weight:600;white-space:nowrap;flex:none}
.lv-tag.t-g{background:rgba(230,244,234,.95);color:#1E6B32}
.lv-tag.t-o{background:rgba(255,240,214,.95);color:#7A4A00}
.lv-tag.t-n{background:rgba(120,120,128,.16);color:#3A3A3C}
.lv-tag.t-r{background:rgba(255,228,228,.95);color:#A4262C}
.lv-tag.t-k{background:#1C1C1E;color:#fff}
.lv-num{min-width:44px;height:28px;border-radius:8px;background:#1C1C1E;color:#fff;font:700 14px/28px ui-monospace,"SF Mono",Menlo,monospace;text-align:center;padding:0 6px;flex:none}
.lv-num.gris{background:#6C6C70}
.lv-num.grand{height:40px;line-height:40px;font-size:18px;min-width:64px;border-radius:11px}
.lv-num.prep{height:44px;line-height:44px;font-size:20px;min-width:70px;border-radius:12px}
.lv-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.lv-steps.s3{grid-template-columns:repeat(3,minmax(0,1fr))}
.lv-st{height:50px;border-radius:14px;border:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;font:600 11px/1.2 inherit;background:rgba(255,255,255,.55);color:#3A3A3C;padding:0}
.lv-st b{font-size:15px;display:flex;align-items:center;gap:3px}
.lv-st.on{background:rgba(10,10,10,.9);color:#fff}
.lv-st.ok{background:rgba(230,244,234,.95);color:#1E6B32}
.lv-st.lock{background:rgba(255,255,255,.3);color:#6C6C70}
.lv-shots{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.lv-shots.c3{grid-template-columns:repeat(3,minmax(0,1fr))}
.lv-shot{aspect-ratio:3/4;border-radius:12px;border:0;position:relative;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;padding:7px;font-size:11px;font-weight:600;color:#fff;line-height:1.2;text-align:left;background:radial-gradient(120% 80% at 30% 20%,#7D8794,#2B3038)}
.lv-shot>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.lv-shot.has-img::before{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0) 40%,rgba(0,0,0,.55))}
.lv-shot>*:not(img){position:relative}
.lv-shot .big{position:absolute;top:28%;left:0;right:0;text-align:center;font-size:20px;font-weight:700;text-shadow:0 1px 3px rgba(0,0,0,.4)}
.lv-shot .ok{position:absolute;top:6px;right:6px;width:20px;height:20px;border-radius:10px;background:#34C759;display:flex;align-items:center;justify-content:center}
.lv-shot.empty{background:rgba(255,255,255,.45);border:1.5px dashed rgba(60,60,67,.4);color:#3A3A3C;justify-content:center;align-items:center;text-align:center;gap:6px}
.lv-shot.wait::after{content:"";position:absolute;left:7px;top:7px;width:8px;height:8px;border-radius:4px;background:#FF9F0A}
.lv-stp{display:flex;align-items:center;border-radius:10px;background:rgba(118,118,128,.14);flex:none}
.lv-stp button{width:36px;height:34px;border:0;background:none;font-size:20px;line-height:1;color:#1C1C1E;padding:0}
.lv-stp span{min-width:26px;text-align:center;font-weight:700;font-size:16px}
.lv-stp.vide span{color:#8A8A8E}
.lv-stp.alerte{box-shadow:inset 0 0 0 1.5px #C2312B}
.lv-stp.actif{box-shadow:inset 0 0 0 1.5px #1C1C1E}
.lv-field{height:44px;border-radius:12px;background:rgba(255,255,255,.7);display:flex;align-items:center;padding:0 12px;gap:8px;font-size:15px;color:#6C6C70;flex:1;min-width:0}
.lv-field input{border:0;background:none;font:inherit;color:#1C1C1E;flex:1;min-width:0;outline:none}
.lv-sq{width:44px;height:44px;border-radius:12px;border:0;background:rgba(10,10,10,.9);display:flex;align-items:center;justify-content:center;flex:none;padding:0}
.lv-strike{text-decoration:line-through;color:#8A8A8E;font-weight:600}
.lv-bar{height:6px;border-radius:3px;background:rgba(120,120,128,.18);overflow:hidden}
.lv-bar i{display:block;height:100%;border-radius:3px}
.lv-chip{height:32px;border-radius:16px;padding:0 12px;display:inline-flex;align-items:center;gap:5px;font-size:13px;font-weight:600;background:rgba(255,255,255,.65);box-shadow:inset 0 0 0 .5px rgba(0,0,0,.1);border:0;color:#1C1C1E}
.lv-chip.sel{background:#1C1C1E;color:#fff}
.lv-sw{width:44px;height:26px;border-radius:13px;border:0;padding:0;background:#34C759;position:relative;flex:none}
.lv-sw::after{content:"";position:absolute;top:2px;right:2px;width:22px;height:22px;border-radius:11px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:right .2s,left .2s}
.lv-sw.off{background:rgba(120,120,128,.3)}
.lv-sw.off::after{right:auto;left:2px}
.lv-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));background:rgba(255,255,255,.58);border-radius:14px}
.lv-stats.c2{grid-template-columns:repeat(2,minmax(0,1fr))}
.lv-stats>div{padding:9px 12px;display:flex;flex-direction:column;gap:2px;min-width:0}
.lv-stats>div+div{border-left:.5px solid rgba(0,0,0,.1)}
.lv-stats small{font-size:12px;color:#545458;white-space:nowrap}
.lv-stats b{font-size:18px;white-space:nowrap}
.lv-dot{width:10px;height:10px;border-radius:5px;flex:none}
.lv-link{font-size:14px;font-weight:600;color:#0A6CE0;background:none;border:0;padding:0}
@media (prefers-reduced-motion:reduce){.lv-sw::after{transition:none}}
```

**z-index** : cherche avec `rg -n "z-index" public/assets/css/chauffeur-lg.css public/assets/css/liquid-glass.css` celui des feuilles en verre existantes (au-dessus du Dock et de la carte, en dessous des alertes `lg-alert`). Donne la même valeur à `.lv-dim` et `.lv-dim + .lv-sheet` +1. Note les valeurs dans le compte rendu.

**Feuilles empilées** : quand une feuille de la V1.4 en ouvre une autre (ex. « Nouveau produit » depuis l'étape B), la seconde se pose au-dessus avec son propre voile `.lv-dim`.

### 3.2 Icônes (constantes SVG, réutilisées partout)

- **Caméra** (`width/height` donnés à chaque usage) : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>`
- **Coche** (badge vert des photos, 11 px, `stroke="#fff"`, 15 px sur la grande photo de l'étape A) : `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4L19 7"/></svg>`
- **Coche d'étape validée** (12 px, `stroke="#1E6B32"`, même chemin, `aria-label="validée"`).
- **Cadenas** : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`
- **Loupe** (16 px, `stroke="#6C6C70"`, largeur 2.2) : `<path d="M20 20l-4-4"/><circle cx="11" cy="11" r="7"/>`
- **Scanner** (22 px, `stroke="#fff"`, largeur 2) : `<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3"/><path d="M8 9v6M11 9v6M14 9v6M16 9v6"/>`
- **Plus** (16 px, `stroke="#0A6CE0"`, largeur 2.6 ; 14 px blanc dans les boutons noirs) : `<path d="M12 5v14M5 12h14"/>`
- **Fermer** (12 px, `stroke="#1C1C1E"`, largeur 2.8) : `<path d="M6 6l12 12M18 6L6 18"/>`
- **Chevron droit** (12 px, `stroke="#8A8A8E"`, largeur 2.6 ; 14 px blanc dans « Paramètres de livraison › ») : `<path d="M9 5l7 7-7 7"/>` · **chevron bas** : `<path d="M6 9l6 6 6-6"/>` · **chevron gauche** : `<path d="M15 5l-7 7 7 7"/>`
- **Reprendre** (16 px, `stroke="#1C1C1E"`, largeur 2.2) : `<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>`
- **Excel** (16 px, `stroke="#1E8E3E"`, largeur 2.2) : `<path d="M6 3h9l4 4v14H6z"/><path d="M12 10v7M9 14l3 3 3-3"/>`

### 3.3 Composants (`public/assets/js/livraison/ui.js`)

Fonctions exportées, qui construisent du DOM avec les classes ci-dessus :

- `enteteFeuille(titre, { tag, fermer })` → `<div class="lv-tb"><h1>titre</h1>[tag][bouton fermer .lv-xbtn aria-label="Fermer"]</div>`.
- `badgeNumero(point, taille)` → `<span class="lv-num [gris] [grand|prep]">` : texte = `point.numero` s'il existe ; sinon « B » pour une boutique et « — » pour un magasin. Classe `gris` pour une boutique (avec ou sans numéro).
- `entetePoint(point, sousTitre)` → bloc `display:flex; align-items:center; gap:12px; padding:0 4px` : `badgeNumero(point,'grand')`, puis colonne : nom (`.lv-ttl`, 18 px, 700) et sous-titre (`.lv-sub`).
- `barreEtapes(definition, etat, etapeAffichee, surClic)` → `<div class="lv-steps [s3]" role="list">` : une case `<button class="lv-st …" role="listitem">` par étape, contenu `<b>A</b>Arrivée` (code puis nom). Classe : `on` = étape affichée ; sinon `ok` = validée (ajoute la coche d'étape validée après la lettre, dans `<b>`) ; `lock` = verrouillée (bouton `disabled`) ; aucune classe = disponible. Une case `ok` affichée garde `on`. Clic sur une case non verrouillée → `surClic(code)`. `s3` si 3 étapes.
- `tuilePhoto({ libelle, media, temperature, heure, enAttente, vide })` → `<button class="lv-shot …">` : vide = classe `empty`, icône caméra 26 px (22 px dans une grille de 4) puis le libellé ; prise = image (`<img alt="">` depuis le blob local ou `medias.get`), classe `has-img`, badge `.ok` avec la coche, `<span class="big">3,9 °C</span>` si une température est saisie (virgule décimale), le libellé, et l'heure sur une 2e ligne avec `opacity:.8` ; classe `wait` si la photo n'est pas encore envoyée au serveur.
- `compteur(valeur, { min, surChange, vide })` → `<div class="lv-stp [vide] [alerte]"><button aria-label="Moins">−</button><span>3</span><button aria-label="Plus">+</button></div>`. Valeur `null` → affiche « – » avec la classe `vide` ; depuis `null`, le premier « + » donne **1** et le premier « − » donne **`min`** (0 pour les cagettes). « − » ne descend jamais sous `min`.
- `ligneProduit(...)`, `ligneBL(...)` : voir lots 7 et 8.
- `ouvrirFeuille(contenu)` / `fermerFeuille()` : ajoute `<div class="lv-dim">` + `<section class="lv-sheet lv-glass" role="dialog" aria-modal="true" aria-label="…">`, piège le focus avec `ui/focus-trap.js`, rend le focus à l'élément d'origine à la fermeture. Échap ne ferme que les feuilles qui ont un bouton Fermer.

### 3.4 Lecteur de codes-barres (`public/assets/vendor/zxing/` + `livraison/scan.js`)

1. Installe la bibliothèque **zxing-wasm** (licence MIT, moteur zxing-cpp sous Apache-2.0) : `npm install zxing-wasm@2 --save-dev`. Copie dans `public/assets/vendor/zxing/` le fichier IIFE du lecteur (`node_modules/zxing-wasm/dist/iife/reader/index.js` → `zxing-reader.js`) et le fichier `.wasm` du lecteur qui l'accompagne (cherche-le avec `Get-ChildItem node_modules/zxing-wasm/dist -Recurse -Filter *.wasm`) → `zxing_reader.wasm`, plus les fichiers `LICENSE` → `LICENSE-zxing-wasm.txt`. Si les chemins diffèrent dans la version installée, prends les équivalents et note-les. Rien n'est chargé depuis Internet.
2. `scan.js` charge `zxing-reader.js` à la demande (première ouverture du scanner seulement, balise `<script>` ajoutée dynamiquement), puis configure le chemin du `.wasm` sur `/assets/vendor/zxing/` (fonction de préparation du module de la bibliothèque, `prepareZXingModule` avec `locateFile`, ou son équivalent dans la version installée — lis seulement la section concernée de son `README.md`). Ajoute ces 2 fichiers à `SHELL_ASSETS` (le scanner marche hors ligne).
3. CSP de `public/index.php` : ajoute `'wasm-unsafe-eval'` à `script-src` (rien d'autre).
4. `ouvrirScanner(): Promise<string|null>` ouvre une feuille plein écran **noire** (exception au verre, car c'est l'appareil photo) :
   - fond `#000`, `position:fixed; inset:0`, au-dessus des autres feuilles ;
   - vidéo de la caméra arrière (`getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })`) en `object-fit: cover` plein écran, `playsinline`, `muted` ;
   - en haut (`top: calc(16px + env(safe-area-inset-top))`), centré : « Visez le code-barres » 15 px 600 blanc ;
   - au centre : cadre de visée `width: 260px; height: 160px; border-radius: 18px; box-shadow: 0 0 0 3px #fff, 0 0 0 9999px rgba(0,0,0,.45);` ;
   - en bas (`bottom: calc(24px + env(safe-area-inset-bottom))`, `left/right: 16px`, `display:flex; gap:8px`) : bouton `.lv-pill.w` « Saisir le code » et bouton `.lv-pill.w` « Fermer » ;
   - lecture : toutes les 250 ms, l'image de la vidéo est copiée dans un canvas (largeur max 960 px) et passée au lecteur, formats `EAN-13, EAN-8, UPC-A, UPC-E, Code128, Code39, ITF` ; au premier code lu : `navigator.vibrate?.(40)`, arrêt de la caméra (toutes les pistes `stop()`), fermeture, la promesse renvoie le texte du code ;
   - « Saisir le code » : remplace la vidéo par un champ `.lv-field` (`inputmode="numeric"`, libellé visible « Code-barres », placeholder « 13 chiffres ») + bouton `.lv-pill.k` « Valider » ;
   - si la caméra est refusée ou indisponible : on passe directement à « Saisir le code », avec au-dessus le texte 13 px `#fff` « Caméra indisponible : saisissez le code. » ;
   - « Fermer » → `null`.
5. Affichage d'un code-barres : `formaterCode(code)` — 13 chiffres → groupes 1-3-3-3-3 séparés par des espaces (`3 760 123 450 018`) ; autres longueurs → tel quel. Recherche par code : on compare les chiffres sans espaces.

Commit : `feat(livraison): styles, composants et lecteur de codes-barres`.

---

## Lot 4 — Configuration administrateur : « Type d'activité » et « Paramètres de livraison »

### 4.1 Accès

- Dans l'écran Réglages de l'**administrateur** (`screens/settings.js`, section propre au rôle admin ; cherche avec `rg -n "role === 'admin'|estAdmin" public/assets/js/screens/settings.js`), ajoute un groupe **« LIVRAISON »** (même style de groupe et de ligne que les groupes existants de cet écran) avec 2 lignes : « Type d'activité » (valeur à droite : « Produits frais en magasin » ou « À choisir ») et « Paramètres de livraison » (grisée tant que l'activité n'est pas choisie). Le dispatcher ne voit pas ce groupe.
- **Première connexion** : juste après la connexion d'un administrateur, si `livraison.config` renvoie `activite: null`, l'écran « Type d'activité » s'ouvre une fois par session (mémoire `sessionStorage['pl.activite.propose']`, try/catch).
- Sur ordinateur, ces 2 écrans s'ouvrent dans une fenêtre du bureau (même système que les autres fenêtres de `lg-windows.js`, largeur par défaut), sur mobile dans la fenêtre de verre mobile admin (même composant que les autres écrans admin mobiles). Le contenu est identique.

### 4.2 Écran « Type d'activité » (`screens/activite.js`)

Fenêtre titrée **« Type d'activité »** (barre de titre et pastilles du composant de fenêtre existant). Corps `.lv-body` de haut en bas :

1. Paragraphe `.lv-sub` `margin: 0 4px` : « Choisissez comment vos chauffeurs livrent. Le déroulé de chaque livraison s'adapte à ce choix. »
2. **Carte sélectionnée** `.lv-card`, `padding:14px; display:flex; flex-direction:column; gap:10px; box-shadow: inset 0 0 0 2px #1C1C1E` :
   - ligne flex `gap:12px` : icône 50 × 50 px `border-radius:13.5px; background: linear-gradient(160deg,#5AD07A,#1E8E3E); box-shadow: inset 0 1px 1px rgba(255,255,255,.5),0 2px 6px rgba(0,0,0,.15)` avec ce panier blanc 26 px `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h18l-1.5 10h-15z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/></svg>` ; puis colonne `.lv-grow` : « Produits frais en magasin » (`.lv-ttl`, 17 px) et « Franprix, Monoprix, G20, restauration… » (`.lv-sub`) ; puis la coche ronde 26 px `<svg viewBox="0 0 24 24" role="img" aria-label="Sélectionné"><circle cx="12" cy="12" r="11" fill="#1C1C1E"/><path d="M7 12.5l3.2 3L17 9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>` ;
   - ligne `display:flex; flex-wrap:wrap; gap:6px` de 6 étiquettes `.lv-tag.t-n` : Chargement · Périmés · Mise en rayon · BL modifiable · Signature · Préparateur ;
   - `.lv-sub` 12 px : « Magasin → protocole « Produits frais » · Boutique → protocole « Dépose » ».
3. `.lv-cap` : « BIENTÔT ».
4. Grille `repeat(2, minmax(0,1fr))`, `gap: 8px`, 6 cartes `.lv-card` `padding: 10px 12px; opacity: .55; display:flex; flex-direction:column; gap:6px`, `aria-disabled="true"`, non cliquables : étiquette `.lv-tag.t-n` « Bientôt » (alignée à gauche) puis titre `.lv-ttl` (`white-space: normal`) : « Colis · dernier kilomètre », « Restauration / CHR », « Pharmacie & santé », « Messagerie palettes », « Collecte & enlèvement », « Personnalisé ».
5. Pied `.lv-foot` : bouton `.lv-pill.k` « Paramètres de livraison » suivi du chevron droit blanc 14 px. Clic → `activite.choisir { activite: 'produits_frais' }` (si pas encore choisi), puis ouvre « Paramètres de livraison ».

### 4.3 Écran « Paramètres de livraison » (`screens/parametres-livraison.js`)

Barre de titre (remplace celle de la fenêtre pour cet écran, mêmes dimensions `.lv-tb`) : à gauche bouton `.lv-pill.w.sm` `padding: 0 10px; gap: 2px` avec chevron gauche 14 px puis « Type » (retour à l'écran Type d'activité) ; au centre `<h1 style="text-align:center">Paramètres</h1>` ; à droite l'étiquette d'état d'enregistrement : `.lv-tag.t-g` « Enregistré » / `.lv-tag.t-n` « Enregistrement… » / `.lv-tag.t-r` « Non enregistré ».

**Enregistrement automatique** : chaque changement appelle `protocoles.parametres.save` (envoi regroupé 600 ms après le dernier changement). Erreur → « Non enregistré » + notification de verre existante « Impossible d'enregistrer les paramètres. » ; le prochain changement réessaie.

Corps, de haut en bas :

1. `.lv-cap` « PROTOCOLE PAR TYPE DE POINT », puis `.lv-card` de 2 lignes `.lv-row` (lecture seule en V1.4) :
   - `.lv-tag.t-k` « Magasin » · `.lv-grow .lv-ttl` « Produits frais » · `.lv-sub` « 4 étapes »
   - `.lv-tag.t-n` « Boutique » · `.lv-grow .lv-ttl` « Dépose » · `.lv-sub` « 3 étapes »
2. Un bloc par protocole, dans cet ordre : **Chargement**, **Livraison Magasin**, **Livraison Boutique**. Pour chacun : `.lv-cap` avec à gauche « CHARGEMENT » / « LIVRAISON MAGASIN » / « LIVRAISON BOUTIQUE » et à droite « v1 » (la version active, `v` + numéro). Puis `.lv-card` en accordéon, une ligne `.lv-row` par étape :
   - `.lv-num` `min-width:28px` avec le code de l'étape (« A », « B »… ; « CH » pour le chargement) ;
   - colonne `.lv-grow` : nom (`.lv-ttl`) et sous-titre `.lv-sub` 12 px selon la règle : `ouverture` → « Toujours en premier · N action(s) » ; `groupe_libre` → « Ordre libre avec C · N actions » (avec le code de l'autre étape du groupe) ; `sequence` → « Après l'étape précédente · N actions » ; `cloture` → « Verrouille la livraison · N actions » ;
   - chevron droit 12 px (fermée) ou chevron bas (ouverte). Ligne ouverte : `background: rgba(255,255,255,.5)`. Une seule étape ouverte à la fois dans tout l'écran.
   - Contenu ouvert : bloc `padding: 0 12px 4px 50px; display:flex; flex-direction:column`, une ligne par action, `height:36px; font-size:14px; display:flex; align-items:center; gap:10px`, séparateur `border-top: .5px solid rgba(0,0,0,.08)` entre les lignes : libellé (`flex:1`) préfixé « Photo · » pour un bloc photo (« Photo · température vitrine » : préfixe + libellé avec 1re lettre en minuscule), puis à droite :
     - blocs `photo`, `compteur_par_point`, `saisie_produits`, `liste_bl_modifiable` : interrupteur `<button class="lv-sw [off]" role="switch" aria-checked="true|false" aria-label="Obligatoire : <libellé>">` ;
     - blocs `resume`, `texte`, `signature` : texte `.lv-sub` 12 px « Toujours » (libellés : « Résumé », « Nom du responsable », « Signature »).
3. `.lv-cap` « MOTIFS D'ÉCART DU BL », puis `.lv-card` `padding:10px; display:flex; flex-wrap:wrap; gap:6px` : une pastille `.lv-chip` par motif, puis bouton `.lv-chip` `color:#0A6CE0` « + Ajouter ».
   - « + Ajouter » → la pastille est remplacée par un champ `.lv-field` (hauteur 32 px, `flex: 1 1 160px`, placeholder « Nouveau motif », `maxlength=40`) + bouton `.lv-chip.sel` « Ajouter » ; Entrée ou « Ajouter » enregistre ; Échap annule.
   - Toucher un motif (sauf « Autre ») → alerte de verre existante (`ui/lg-alert.js`) « Supprimer le motif « X » ? » avec « Annuler » et « Supprimer » (rouge). « Autre » ne réagit pas.
4. `.lv-card` d'une ligne `.lv-row` : « Conservation des photos » (`.lv-grow .lv-ttl`), valeur `.lv-sub` « 90 jours », chevron droit. Toucher → feuille d'actions existante (`ui/action-sheet.js`) titre « Conservation des photos », choix « 30 jours », « 90 jours », « 180 jours », « 365 jours » ; sous-texte de la feuille : « Les photos et signatures plus anciennes sont supprimées automatiquement. »

Commit : `feat(livraison): type d'activité et paramètres de livraison`.

---

## Lot 5 — Numéro de magasin et catalogue de produits

### 5.1 Numéro de magasin

- **Modifier le point** (`ui/lg-edit-place.js`) : nouveau champ **« N° de magasin »** placé juste sous le champ « Nom », même composant et même style exacts que le champ « Nom » de cette fenêtre (copie sa structure), `maxlength=30`, placeholder « Ex. 1042 », facultatif, `autocapitalize="characters"`. Enregistré dans `lieux.numero` (vide → NULL) par `places.save` (ajoute la colonne au repository `LieuxRepository.php`).
- **Import / export des points** : colonne `numero` (en-têtes acceptés à l'import, sans tenir compte de la casse ni des accents : `numero`, `n° magasin`, `numero magasin`, `numero_magasin`, `n°`) ; à l'export, colonne `numero` juste après `nom`. Cherche l'endroit avec `rg -n "telephone" src/Services/ScheduleFileService.php public/assets/js/import-actions.js`.
- **Liste des points** (`screens/points.js`) : `badgeNumero(point)` (taille normale) devant le nom, seulement si `numero` existe. La recherche de cet écran trouve aussi par numéro.

### 5.2 API produits (`src/Api/Metier/Produits.php`)

- `produits.catalogue` `{ depuis?: "2026-12-12T18:40:00" }` → `{ produits: [ {id, code_barres, libelle, categorie, actif, cree_par_scan, maj_le} ], serveur_le }` : tous les produits (actifs ET inactifs, pour que le téléphone les retire) modifiés après `depuis`, ou tous si absent.
- `produits.save` `{ id?, code_barres, libelle, categorie? }` : `code_barres` = 6 à 32 caractères `[0-9A-Za-z-]` (espaces retirés avant contrôle) ; `libelle` 1 à 160 ; `categorie` 0 à 60. Création : `id` UUID serveur ; code déjà existant → 409 motif `CODE_EXISTANT` avec le produit existant dans la réponse. Le chauffeur ne peut que créer, avec `cree_par_scan = 1` forcé ; une modification par un autre rôle remet `cree_par_scan = 0`.
- `produits.desactiver` `{ id }` → `actif = 0`.
- `produits.modele` → fichier CSV `modele-catalogue.csv`, UTF-8 avec BOM, séparateur `;`, une ligne d'en-tête `code_barres;libelle;categorie` et une ligne d'exemple `3760123450018;Salade César poulet 250 g;Salades`.
- `produits.import.analyser` (multipart, fichier `.xlsx` ou `.csv`, ≤ 5 Mo, même lecture de fichier que l'import des points : réutilise le lecteur Excel/CSV existant de `ScheduleFileService.php`) → `{ jeton, fichier, nouveaux, mis_a_jour, erreurs: [ {ligne, message} ] }`. Colonnes reconnues : `code_barres` (aussi `code`, `ean`, `code-barres`), `libelle` (aussi `libellé`, `produit`, `designation`, `désignation`), `categorie` (aussi `catégorie`, facultative). Erreurs : « Code-barres manquant », « Code-barres invalide », « Libellé manquant », « Code-barres en double dans le fichier ». Mis à jour = code déjà en base avec un libellé ou une catégorie différents. L'analyse est gardée 15 min dans `FileCache` sous `jeton`.
- `produits.import.valider` `{ jeton }` → applique (INSERT nouveaux, UPDATE mis à jour, lignes en erreur ignorées), enregistre une ligne `produits_imports`, renvoie les compteurs.
- `produits.dernier_import` → la dernière ligne `produits_imports` ou `null`.

### 5.3 Catalogue sur le téléphone (`livraison/produits.js`)

- Copie locale dans IndexedDB (store `produits`, lot 9), synchronisée par `produits.catalogue` avec `depuis` = dernier `serveur_le` : au démarrage, toutes les 30 min si l'appli est visible, et au retour du réseau. Pour : chauffeur, préparateur, admin, dispatcher.
- `rechercherProduits(texte, max = 6)` : actifs seulement ; si le texte ne contient que des chiffres/espaces (≥ 4 chiffres) → produits dont le code contient ces chiffres ; sinon → libellés qui contiennent tous les mots tapés, sans tenir compte des accents ni des majuscules ; tri : commence par le texte, puis alphabétique.
- `trouverParCode(code)`.
- **Feuille « Nouveau produit »** (`ouvrirNouveauProduit(code)`, quand un code scanné est inconnu) : `enteteFeuille('Nouveau produit', { fermer: true })` ; corps : `.lv-sub` « Ce code-barres n'est pas encore dans le catalogue. » ; `.lv-cap` « CODE-BARRES » + `.lv-card .lv-row` avec le code formaté en `.lv-mono` 15 px ; `.lv-cap` « LIBELLÉ » + `.lv-field` (input `maxlength=160`, placeholder « Ex. Salade César poulet 250 g », focus automatique) ; `.lv-cap` « CATÉGORIE (FACULTATIF) » + `.lv-field` (`maxlength=60`). Pied : `.lv-pill.w` `flex:none; padding:0 18px` « Annuler » + `.lv-pill.k` « Enregistrer le produit » (inactif tant que le libellé est vide). Enregistrement : en ligne → `produits.save` ; hors ligne → produit créé localement avec un `id` UUID téléphone et une opération en attente dans la file (lot 9) ; dans les deux cas le produit est utilisable tout de suite.

### 5.4 Écran « Produits » (`screens/produits.js`)

Accessible : préparateur (icône Dock « Produits »), admin et dispatcher (nouvelle icône Dock **« Produits »** placée juste après « En direct » dans le Dock du bureau, ordinateur ET mobile : cherche la liste des icônes dans `liquid-glass.js` / `ui/icones-dock.js`). Icône : carré 50 px `border-radius:13.5px; background: linear-gradient(160deg,#FFB35A,#E0690C)`, glyphe blanc 26 px `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12"/></svg>`, nom « Produits ». Visible seulement si l'activité est choisie. Sur ordinateur, fenêtre du bureau (largeur par défaut des fenêtres, `aria-label="Produits"`).

Fenêtre titrée **« Produits »** + étiquette `.lv-tag.t-n` avec le nombre de produits actifs formaté en français (« 1 248 ») juste après le titre. Corps :

1. Ligne `display:flex; gap:8px` : `.lv-pill.w` icône Excel + « Importer Excel » ; `.lv-pill.k` icône plus blanche 14 px + « Ajouter ».
2. Ligne `display:flex; gap:8px` : `.lv-field` loupe + input placeholder « Libellé ou code-barres » (`aria-label="Rechercher un produit"`) ; bouton `.lv-sq` scanner (`aria-label="Scanner un code-barres"`). Scanner → si le code existe : la liste est filtrée sur ce produit ; sinon : feuille « Nouveau produit ».
3. Carte **« Dernier import »** (masquée s'il n'y a jamais eu d'import) `.lv-card` `padding:10px 12px; display:flex; flex-direction:column; gap:8px` : ligne `.lv-ttl.lv-grow` « Dernier import · 12 déc. 18:40 » + `.lv-sub` 12 px nom du fichier ; ligne d'étiquettes `gap:6px; flex-wrap:wrap` : `.lv-tag.t-g` « 1 240 nouveaux », `.lv-tag.t-n` « 8 mis à jour », `.lv-tag.t-r` « 2 erreurs › » (masquée à 0 ; toucher → feuille listant les erreurs « Ligne N : message », bouton « Fermer »).
4. `.lv-cap` « TOUS LES PRODUITS » / « A → Z ».
5. `.lv-card`, une `.lv-row` par produit actif, ordre alphabétique (sauf : produits `cree_par_scan = 1` en tête) : colonne `.lv-grow` libellé (`.lv-ttl` `font-weight:500`) + code formaté (`.lv-mono`) ; à droite `.lv-tag.t-o` « Nouveau · scan » si `cree_par_scan = 1`, sinon `.lv-tag.t-n` avec la catégorie (rien si pas de catégorie). Liste affichée par paquets de 100 (« Afficher 100 de plus » `.lv-link` centré en bas). Liste vide : `.lv-row` centrée `.lv-sub` « Aucun produit. Importez votre catalogue ou ajoutez un produit. »
6. Toucher une ligne ou « Ajouter » → **feuille « Produit »** : `enteteFeuille('Produit' | 'Nouveau produit', { fermer: true })` ; champs (même présentation que 5.3) : « CODE-BARRES » (`.lv-field` modifiable + bouton `.lv-sq` scanner à droite), « LIBELLÉ », « CATÉGORIE (FACULTATIF) » ; pour un produit existant, en bas du corps `.lv-link` `color:#C2312B` « Désactiver le produit » (alerte de confirmation « Désactiver « X » ? Il ne sera plus proposé. » Annuler / Désactiver). Pied : « Annuler » + `.lv-pill.k` « Enregistrer ». Code déjà utilisé → message rouge 12 px `#A4262C` sous le champ : « Ce code-barres existe déjà : <libellé>. »
7. **« Importer Excel »** → sélecteur de fichier (`accept=".xlsx,.csv"`) → `produits.import.analyser` → feuille **« Import du catalogue »** : `.lv-sub` nom du fichier ; 3 étiquettes (comme la carte Dernier import) ; si erreurs : `.lv-cap` « ERREURS » + `.lv-card` liste « Ligne 12 · Code-barres invalide » (`.lv-row`, 14 px) ; `.lv-link` « Télécharger le modèle » (→ `produits.modele`) ; pied : « Annuler » + `.lv-pill.k` « Importer N produits » (N = nouveaux + mis à jour ; inactif si 0). Après validation : notification de verre « Catalogue importé : N produits. » et rafraîchissement.

Commit : `feat(livraison): numéro de magasin et catalogue de produits`.

---

## Lot 6 — Rôle Préparateur

### 6.1 Application du préparateur

- Après connexion, un préparateur arrive sur l'application **au design chauffeur Liquid Glass** (même carte en fond, même fenêtre de verre, mêmes pastilles réduire / agrandir / fermer à droite de la barre de titre, même Dock en verre : réutilise `chauffeur-lg.js` / `chauffeur-lg.css`), avec un Dock de **3 icônes** :
  - **Préparation** : `linear-gradient(160deg,#5AD07A,#1E8E3E)`, glyphe `<path d="M3 8l9-4 9 4-9 4z"/><path d="M3 8v8l9 4 9-4V8"/><path d="M12 12v8"/>` (blanc, 26 px, largeur 2, extrémités et jointures arrondies) ;
  - **Produits** : l'icône du lot 5.4 ;
  - **Réglages** : l'icône Réglages existante du chauffeur.
- Réglages du préparateur : l'écran Réglages chauffeur existant, en n'affichant que ces sections : compte (nom, e-mail), changement de mot de passe, notifications, installation de l'appli, À propos, Se déconnecter. Toutes les autres (application de navigation, domicile, dépôt, durées, lieux connus, export / import, etc.) sont masquées pour ce rôle.
- La carte du préparateur affiche les points de la tournée dépliée dans la Préparation (mêmes marqueurs numérotés que le chauffeur), sinon le dépôt.
- « Voir en tant que » un préparateur (admin) : même application en lecture seule, bouton « Revenir » existant.

### 6.2 API préparation (`src/Api/Metier/Preparation.php`)

- `preparation.semaine` `{ date: "2026-12-14" }` → pour chaque jour du lundi au samedi de la semaine de `date` : `{ date, tournees: [ { cle, nom, couleur, chauffeur_nom, depart: "05:30", statut_tournee, demarree: bool, points: [ { lieu_id, numero, nom, type, statut: "a_preparer"|"prepare", prepare_par, prepare_le } ] } ] }`. Les tournées viennent du planning (`affectations` publiées du jour, tournées types et tournées libres), dans l'ordre de départ puis du nom. `cle` = identifiant de rattachement (`affectation_id`). `demarree` = la tournée réelle du jour a un `depart_reel`.
- `preparation.point` `{ cle, lieu_id, date }` → `{ point, tournee: {nom, position, total}, preparation: {statut, cagettes, prepare_par, prepare_le, lignes[]} | null, derniere: { date, lignes[] } | null, verrouillee: bool }` (`derniere` = la plus récente préparation `prepare` de ce lieu **avant** `date`).
- `preparation.point.save` `{ cle, lieu_id, date, cagettes: 3|null, lignes: [ {produit_id, code_barres, libelle, quantite} ] }` : 1 à 200 lignes, quantité 1 à 999 ; statut → `prepare`, `prepare_par` = utilisateur, `prepare_le` = maintenant (dernière écriture gagne). Refus 409 motif `TOURNEE_DEMARREE` si la tournée du jour est démarrée.
- **Ajout d'un point à une tournée** : rien à stocker — un point sans préparation est « À préparer », donc une tournée « Prête » redevient « En préparation » automatiquement.
- Statut d'une tournée (calculé) : **À préparer** (0 point préparé), **En préparation · x/y** (au moins 1 et pas tous), **Prête** (tous). Une tournée non préparée reste livrable normalement.

### 6.3 Écran « Préparation » (`screens/preparation.js`)

Fenêtre titrée **« Préparation »**. Dans la barre de titre, entre le titre et les pastilles : sélecteur de semaine `display:flex; align-items:center; gap:4px; font-size:14px; font-weight:600` = bouton `.lv-xbtn` chevron gauche (`aria-label="Semaine précédente"`), texte « Sem. 51 » (numéro de semaine ISO), bouton `.lv-xbtn` chevron droit (`aria-label="Semaine suivante"`).

Le jour sélectionné à l'ouverture est **demain** (si demain est un dimanche : le lundi suivant).

Corps :
1. **Bande des jours** : grille `repeat(6, minmax(0,1fr))`, `gap:4px`, centrée, lundi → samedi. Chaque jour = bouton colonne `gap:3px` : libellé 11 px (« LUN. », « MAR. », « MER. », « JEU. », « VEN. », « SAM. ») en `#545458` 600 ; **demain** : libellé « DEMAIN » `#C2312B` 700 ; **aujourd'hui** : « AUJ. » `#C2312B` 700 ; puis le numéro du jour dans un cercle 36 px (jour sélectionné : fond `#1C1C1E`, texte blanc 700 ; sinon 600 sans fond ; jour sans tournée : texte `#8A8A8E`) ; puis un point 6 px : `#34C759` si toutes les tournées du jour sont prêtes, `#C77700` si au moins une est en préparation, `#B9B9BE` si toutes sont à préparer, rien (espace de 6 px) si aucune tournée.
2. **Chiffres** `.lv-stats` (3 colonnes) : « Tournées » / nombre ; « Prêtes » / nombre en `#1E6B32` ; « Points préparés » / « 19 / 35 ».
3. `.lv-cap` : à gauche la date longue « LUNDI 14 DÉCEMBRE », à droite « départs dès 05:30 » (heure de départ la plus tôt du jour, 24 h).
4. Une carte par tournée `.lv-card` `padding:10px 12px; display:flex; flex-direction:column; gap:8px` :
   - ligne `gap:10px` : `.lv-dot` de la couleur de la tournée (`couleurTournee()` de `bureau-format.js`) ; colonne `.lv-grow` : nom (`.lv-ttl`) et « Karim B. · 05:30 · 12 points » (`.lv-sub` ; nom court du chauffeur comme ailleurs dans l'appli) ; étiquette d'état : `.lv-tag.t-n` « À préparer », `.lv-tag.t-o` « En préparation · 7/11 », `.lv-tag.t-g` « Prête » ;
   - barre `.lv-bar` : remplie à `préparés/total`, couleur `#34C759` si Prête, `#E89B0C` sinon (0 % si À préparer).
   - Toucher la carte la **déplie** (une seule dépliée à la fois ; la carte dépliée prend `box-shadow: inset 0 0 0 1.5px rgba(10,10,10,.85)` et son contenu passe dans un bloc `padding: 10px 12px` suivi des lignes) : une ligne `.lv-row` `min-height:44px; border-top:.5px solid rgba(0,0,0,.1)` par point, dans l'ordre de la tournée : `badgeNumero(point)`, nom (`.lv-ttl` `font-weight:500`), étiquette `.lv-tag.t-n` « À préparer » ou `.lv-tag.t-g` « ✓ Préparé ». Toucher un point → feuille « Préparer le point ».
   - Tournée démarrée : étiquette d'état remplacée par `.lv-tag.t-n` avec cadenas 11 px + « Démarrée ».
5. Aucun jour avec tournée : `.lv-card .lv-row` centrée `.lv-sub` « Aucune tournée planifiée ce jour-là. »

Bouton en haut du corps, au-dessus de la bande des jours, seulement s'il existe une préparation commencée et non validée sur ce téléphone (brouillon local) : `.lv-pill.w` `flex:none` icône Reprendre + « Reprendre la dernière préparation » → rouvre la feuille de ce point.

### 6.4 Feuille « Préparer le point »

`enteteFeuille('Préparer le point', { fermer: true })`. Corps :
1. Ligne `gap:12px; padding:0 4px` : `badgeNumero(point,'prep')` ; colonne : nom 18 px 700 ; `.lv-sub` « Tournée 2 · arrêt 3 · lun. 14 déc. » ; si déjà préparé, 2e ligne `.lv-sub` 12 px « Préparé par Sami à 21:40 ».
2. Si `derniere` existe : bouton `.lv-pill.w` `flex:none; gap:8px` icône Reprendre + « Reprendre la préparation du 9 déc. » → recopie les lignes de `derniere` (si des lignes existent déjà : alerte « Remplacer les lignes actuelles ? » Annuler / Remplacer).
3. Ligne recherche : `.lv-field` loupe + input placeholder « Produit ou code-barres » + bouton `.lv-sq` scanner. Taper ≥ 2 caractères affiche **sous le champ** une `.lv-card` de résultats (max 6 `.lv-row` : libellé `.lv-ttl` 500 + code `.lv-mono` ; 0 résultat : `.lv-row` `.lv-sub` « Aucun produit trouvé »). Toucher un résultat ou scanner un code connu → ajoute la ligne avec quantité 1 (ou +1 si déjà présente), vide le champ. Code inconnu → feuille « Nouveau produit », puis ajout.
4. `.lv-cap` « BL · 6 LIGNES » / « 47 ARTICLES ».
5. `.lv-card`, une `.lv-row` par ligne (ordre d'ajout) : colonne libellé (`.lv-ttl` 500) + code (`.lv-mono`) ; `compteur` (min 1). « − » à 1 → la ligne est retirée. BL vide : `.lv-row` centrée `.lv-sub` « Ajoutez les produits du BL. »
6. `.lv-card .lv-row` : colonne « Cagettes préparées » (`.lv-ttl`) + « Facultatif · signale un écart au chargement » (`.lv-sub` 12 px) ; `compteur` (min 0, valeur initiale « – »).
Pied : `.lv-pill.w` `flex:none; padding:0 18px` « Annuler » + `.lv-pill.k` « Valider la préparation » (inactif si 0 ligne). Validation → `preparation.point.save`, fermeture, notification « Point préparé · <nom> ». Brouillon : tant que la feuille n'est pas validée, son contenu est gardé dans IndexedDB (store `meta`, clé `brouillon_preparation`) — « Annuler » efface le brouillon après l'alerte « Abandonner cette préparation ? » (si des lignes ont été changées).
**Tournée démarrée** (`verrouillee`) : tout en lecture seule (pas de compteurs, pas de recherche, pas de « Reprendre »), carte d'information en tête `.lv-card` `padding:9px 12px; display:flex; gap:10px` avec cadenas 18 px `#545458` + `.lv-sub` « Tournée démarrée : préparation verrouillée. » ; pied : seulement `.lv-pill.w` « Fermer ».

### 6.5 Pastille de préparation dans le Planning du dispatcher

Dans `screens/planning.js`, sur chaque tournée affichée dans la grille (cherche le rendu de la tuile d'une affectation), ajoute après le nom l'étiquette d'état (`.lv-tag` `t-n` « À préparer », `t-o` « En prépa · 7/11 », `t-g` « Prête ») — uniquement si l'activité est choisie. Données : ajoute `preparation: { prepares, total }` à chaque affectation renvoyée par `planning.week`.

Commit : `feat(livraison): rôle préparateur`.

---

## Lot 7 — Chauffeur : chargement au dépôt

Seulement si `livraison.config.activite` n'est pas NULL.

1. « Démarrer la tournée » garde exactement son comportement actuel (heure, position, chrono, événement de départ). **Juste après**, la feuille **« Chargement au dépôt »** s'ouvre (`livraison/chargement.js`). Un chargement local est créé : `id` UUID, `debut` = heure du démarrage, `protocole_id` du protocole `chargement`.
2. La feuille **n'a pas de bouton Fermer** (obligatoire). Si l'application est fermée puis rouverte pendant le chargement, la feuille se rouvre telle quelle (état dans IndexedDB).
3. « Y aller » vers le 1er point : tant que le chargement n'est pas validé, le bouton est affiché avec le cadenas 14 px avant le texte et `opacity:.5` ; le toucher rouvre la feuille et affiche la notification de verre existante « Validez d'abord le chargement ».

**Contenu de la feuille** — `enteteFeuille('Chargement au dépôt', { tag: <span class="lv-tag t-r">● 05:02</span> })` (heure du démarrage). Corps :
1. `.lv-card` `padding:9px 12px; display:flex; gap:10px; align-items:center` : cadenas 18 px `stroke="#C2312B"` + `.lv-sub` `color:#1C1C1E` « Tournée 1 démarrée à 05:02. « Y aller » se débloque une fois le chargement validé. »
2. `.lv-cap` « 1 · CAGETTES TROUVÉES PAR POINT » / « 9 / 12 » (points comptés / total).
3. `.lv-card` : une `.lv-row` par arrêt (ordre de la tournée, dépôt exclu) : `badgeNumero(point)`, nom (`.lv-ttl` 500), `compteur` (min 0, initial « – »).
   - Compteur pas encore touché : classe `vide` + `alerte` (contour rouge).
   - Si le préparateur a saisi des cagettes pour ce point et que la valeur comptée est différente : la ligne prend `background: rgba(255,240,214,.6)` et, sous le nom, « Préparé : 4 · écart de 1 » en 12 px 600 `#7A4A00`.
   - Seules les **4 premières** lignes sont affichées ; dessous, `.lv-row` `justify-content:center; min-height:40px` avec `.lv-link` « Voir les 8 autres points » (nombre réel) qui affiche toutes les lignes (le lien disparaît). Si un point non compté est caché, la liste est dépliée automatiquement au toucher de « Valider le chargement » inactif.
4. `.lv-cap` « 2 · PHOTOS DU CHARGEMENT » / « 2 / 3 ».
5. `.lv-shots.c3` : 3 tuiles (`tuilePhoto`) « Température camion », « Cagettes chargées », « Plaque d'immatriculation » (vide : libellé sur 2 lignes « Plaque<br>d'immatriculation »).
6. Paragraphe `.lv-sub` 12 px `margin: 0 4px` : « Il reste : 3 points à compter · 1 photo. Les photos gardent l'heure et la position. » (parties à 0 retirées ; tout est fait : « Tout est prêt. Les photos gardent l'heure et la position. »).
Pied : `.lv-pill` « Valider le chargement » — classe `off` + `disabled` tant que tout n'est pas rempli, sinon `k`.

**Validation** : `statut = 'valide'`, `fin` = maintenant ; envoi (lot 9) ; fermeture ; notification de verre « Chargement validé · 22 min » ; « Y aller » débloqué. La durée réelle de chargement remplace, pour cette tournée, les 30 min de « Chargement au dépôt » prévues dans le recalcul en cours de tournée (cherche avec `rg -n "hargement" public/assets/js/live-actions.js public/assets/js/core/prediction.js` ; la prévision figée au départ ne change pas).

Commit : `feat(livraison): chargement au dépôt`.

---

## Lot 8 — Chauffeur : feuilles de livraison Magasin et Boutique

Seulement si l'activité est choisie. Protocole du point : `magasin` ou `boutique` selon `lieux.type`.

### 8.1 Boutons de la tournée en cours

- Pour un point avec protocole : **« Terminé » est masqué**. « Arrivé » garde son comportement actuel (heure, position, événement), puis ouvre la feuille de livraison à l'étape A (nouvelle livraison locale : `id` UUID, `protocole_id`/`version` du protocole actif, `ouverte_le`). Si une livraison est déjà ouverte pour cet arrêt, « Arrivé » (ou toucher le point) **rouvre** la feuille à `etape_courante`.
- **« Échec »** reste disponible partout (dans la tournée comme dans la feuille) : il ouvre la feuille d'échec existante (`screens/failure.js`) inchangée ; à sa confirmation, la livraison locale (si elle existe) passe `statut = 'echec'` en gardant tout ce qui a été saisi, puis est envoyée.
- **Validation de la clôture** = fin de l'arrêt : appelle exactement le même code que le bouton « Terminé » actuel (même heure = heure de validation), puis `livraison.enregistrer` + `livraison.verrouiller` (file, lot 9). Ainsi le suivi en direct, la prédiction et l'historique restent inchangés.

### 8.2 Structure commune de la feuille de livraison

`enteteFeuille('Livraison · arrêt 3 sur 12', { tag: <span class="lv-tag t-n">Arrivé 05:48</span> })` — **pas de bouton Fermer**, pas de fermeture par glissement ni par Échap. La feuille se ferme seulement par la validation de la clôture ou par un échec confirmé. Si l'application est fermée puis rouverte, la feuille se rouvre à l'étape affichée (état dans IndexedDB).

Corps, toujours dans cet ordre :
1. `entetePoint(point, '12 rue de la Charité · Magasin')` (adresse · « Magasin » ou « Boutique »).
2. `barreEtapes(...)` — c'est **la seule navigation** entre étapes. **Aucun bouton de retour en bas** (pas de « Aller à C », « Revoir B », « Corriger »).
3. Si l'étape affichée est dans `aide_etapes` : paragraphe `.lv-sub` 12 px `margin: -4px 4px 0` avec le texte `aide`.
4. Le contenu de l'étape (8.3 à 8.7).

Pied (`.lv-foot`) :
- Étapes non clôture : `.lv-pill.w.red` `flex:none; padding:0 18px` « Échec » + bouton « Valider l'étape » (`.lv-pill.k` si les obligations sont satisfaites, sinon `.lv-pill.off` `disabled`). Une étape déjà validée et ouverte : le bouton affiche « Étape validée » en `.lv-pill.off` `disabled` ; si une modification la rend non satisfaite, il redevient « Valider l'étape ».
- Après « Valider l'étape » : l'étape passe validée et la feuille affiche la **prochaine étape disponible non validée** dans l'ordre de la définition (ex. après A → B ; après B → C si C n'est pas validée, sinon D).
- Clôture, écran Résumé : un seul bouton `.lv-pill.k` « Passer à la signature » + chevron droit blanc 14 px.
- Clôture, écran Signature : un seul bouton « Valider et terminer la livraison » (`.lv-pill.k` si nom + signature présents, sinon `.off disabled`).

Chaque changement (photo, quantité, motif, étape validée, étape affichée) est enregistré immédiatement dans IndexedDB, puis envoyé (`livraison.enregistrer`, regroupé 2 s après le dernier changement).

### 8.3 Étape photo seule (A · Arrivée, Magasin et Boutique)

- `.lv-cap` « ÉTAPE A · ARRIVÉE » / « 1 / 1 » (photos obligatoires prises / photos obligatoires).
- Photo pas encore prise : `tuilePhoto` vide en grand : `aspect-ratio:auto; height:300px; border-radius:18px; font-size:14px`, icône caméra 26 px, texte « Prendre la photo · Température du camion ». Toucher → appareil photo (lot 9).
- Photo prise : même tuile pleine (300 px, rayon 18 px, `padding:14px`, `font-size:14px`) : badge `.ok` 28 px (`top:12px; right:12px`, coche 15 px), température en `.big` `font-size:44px; top:36%` si saisie, libellé « Température du camion », puis en 12 px 500 `opacity:.8` « 05:49 · 45,7578 N, 4,8320 E » (heure 24 h · latitude et longitude à 4 décimales avec virgule, « N »/« E » ; sans position : seulement l'heure).
- Pour une photo avec `temperature: true`, sous la tuile : ligne `.lv-field` `flex:none` : libellé `.lv-sub` `flex:none` « Température lue », input `inputmode="decimal"` (placeholder « facultatif », `aria-label="Température lue en degrés"`, accepte la virgule, -30 à 30), suffixe `.lv-sub` « °C ». Valeur affichée sur la tuile en `.big` (« 3,9 °C »).
- Puis `.lv-pill.w` `flex:none` icône caméra 18 px + « Reprendre la photo » (seulement si une photo existe).

### 8.4 Étape B · Périmés (Magasin)

1. `.lv-cap` « PHOTOS · ÉTAPE B » / « 3 / 4 » (photos prises / photos de l'étape).
2. `.lv-shots` (4 colonnes) : une `tuilePhoto` par action photo avec `libelle_court` (« Temp. vitrine », « Vitrine avant », « Après retrait », « Cagette de périmés ») ; tuile vide : icône 22 px, `font-size:11px`. Une photo facultative non prise n'empêche pas la validation. Toucher une tuile vide → appareil photo ; toucher une tuile pleine → visionneuse (9.3). Champ « Température lue » : il apparaît sous la grille, avec le libellé « Température vitrine lue », dès que la photo « Temp. vitrine » est prise.
3. `.lv-cap` « PRODUITS PÉRIMÉS RETIRÉS » / « 3 LIGNES · 7 ARTICLES ».
4. Ligne recherche : `.lv-field` loupe + input placeholder « Rechercher un produit » (`aria-label="Rechercher un produit périmé"`) + `.lv-sq` scanner. Mêmes résultats sous le champ que dans la préparation (6.4 point 3). Ajout → ligne `perime` quantité 1 (ou +1). Code inconnu → « Nouveau produit » puis ajout.
5. `.lv-card` des lignes : `.lv-row` : colonne libellé (`.lv-ttl` 500) + `.lv-mono` « scanné · 3 760 123 450 018 » (source scan) ou « recherche manuelle » (source recherche) ; `compteur` (min 1 ; « − » à 1 retire la ligne).
   Aucune ligne : `.lv-row` avec `.lv-sub` `flex:1` « Aucun périmé saisi » + `.lv-chip` « Aucun périmé » (sélectionnée = `.lv-chip.sel`, réponse `{aucun:true}`) ; ajouter une ligne désélectionne « Aucun périmé ».

### 8.5 Étape C · Mise en rayon (Magasin) et B · Dépose (Boutique)

1. Photo en ligne compacte : `.lv-card .lv-row` : miniature 44 × 44 px (Boutique : 64 × 64 px, rayon 12 px) `border-radius:10px` = `tuilePhoto` réduite sans texte (vide : bordure pointillée + caméra 18 px) ; colonne : libellé (`.lv-ttl`) — « Vitrine après mise en rayon » / Boutique : « Photo des cartons » — et `.lv-sub` 12 px « Prise à 06:02 » (Boutique : « Prise à 07:14 · avec position » quand la position existe) ou « À prendre » ; bouton `.lv-pill.w.sm` « Reprendre » (photo prise) ou `.lv-pill.k.sm` « Prendre » (pas de photo). (Boutique : au-dessus de la carte, `.lv-cap` « PHOTO DES CARTONS » / « 1 / 1 ».)
2. `.lv-cap` : « BL · PRÉPARÉ PAR SAMI » / « 6 LIGNES · 2 ÉCARTS » (sans préparation : « BL » / « 6 LIGNES »).
3. `.lv-card` des lignes du BL (`ligneBL`), préremplies depuis la préparation de l'arrêt (`qte_initiale` = `qte_finale` = quantité préparée, `source: 'preparation'`) :
   - **Conforme** (`qte_finale = qte_initiale`) : `.lv-row` : colonne libellé (`.lv-ttl` 500) + `.lv-sub` 12 px « Conforme » ; `compteur` (min 0).
   - **Modifiée** : `.lv-row` `align-items:flex-start; padding-top:10px; padding-bottom:10px` : colonne `gap:6px` : libellé, puis ligne `gap:6px` : `.lv-tag.t-n` `<span class="lv-strike">8</span> → <b>5</b>` et `.lv-tag.t-o` motif (« Étagère trop pleine ») ; `compteur`.
   - **Modifiée sans motif** (ligne en cours) : bloc `border-top:.5px solid rgba(0,0,0,.1); background: rgba(255,255,255,.55); padding:10px 12px; display:flex; flex-direction:column; gap:8px` : ligne libellé + étiquette `8 → 2` + `compteur` avec classe `actif` ; texte 12 px 600 `#A4262C` « Motif obligatoire » ; ligne `flex-wrap:wrap; gap:6px` de `.lv-chip` (motifs de l'entreprise ; choisi = `.sel`). Motif « Autre » choisi → en dessous `.lv-field` placeholder « Précisez le motif » (`maxlength=200`, obligatoire). Le motif choisi, la ligne reprend l'affichage « Modifiée ». Toucher l'étiquette orange du motif rouvre le choix.
   - Revenir à la quantité initiale efface le motif (ligne « Conforme »).
   - **Ligne ajoutée** (« Ajouter un produit non prévu ») : `qte_initiale` NULL, `qte_finale` 1, motif automatique « Ajouté sur place », affichage : colonne libellé + `.lv-tag.t-o` « Ajouté sur place » ; `compteur` (min 1 ; « − » à 1 retire la ligne).
   - **BL non préparé** (aucune préparation pour ce point) : les lignes ajoutées n'ont pas de motif ; sous le libellé `.lv-sub` 12 px « Saisi sur place ».
   - Dernière ligne de la carte : `.lv-row` `min-height:44px` : icône plus bleue 16 px + texte 14 px 600 `#0A6CE0` « Ajouter un produit non prévu » (BL non préparé : « Ajouter un produit ») → feuille de recherche produit : `enteteFeuille('Ajouter un produit', { fermer:true })` + ligne recherche/scan + résultats (6.4 point 3) ; choisir ferme la feuille et ajoute la ligne.

### 8.6 Clôture — écran Résumé (D Magasin, C Boutique)

1. Si le tableau `perimes` est dans `tableaux` : `.lv-cap` « PRODUITS RETIRÉS · PÉRIMÉS » / « QTÉ », puis `.lv-card` : une `.lv-row` `min-height:38px` par ligne : `.lv-grow .lv-ttl` `font-weight:500; font-size:14px` + `<b>` quantité ; ligne de total : `.lv-row` `min-height:42px; border-top:1px solid rgba(0,0,0,.25); background: rgba(255,228,228,.6); border-radius:0 0 14px 14px` : « Total retiré » (`.lv-grow .lv-ttl`) + `<b style="font-size:17px;color:#A4262C">7</b>`. Aucun périmé : une `.lv-row` `.lv-sub` « Aucun périmé » puis le total à 0.
2. `.lv-cap` « PRODUITS LIVRÉS · BL » / « QTÉ », puis `.lv-card` : une `.lv-row` `min-height:38px` par ligne du BL : libellé (14 px 500) ; si écart : `.lv-tag.t-o` `<span class="lv-strike">8</span> → 5 · Étagère` (motif court) — ligne ajoutée : `.lv-tag.t-o` « Ajouté » ; puis `<b style="min-width:18px;text-align:right">5</b>`. Ligne de total : même style que le total retiré mais `background: rgba(230,244,234,.7)` : « Total livré » + (si préparé) `.lv-sub` 12 px « prévu 47 » + `<b style="font-size:17px;color:#1E6B32">40</b>`.
3. **Jamais de somme périmés + livrés.**

### 8.7 Clôture — écran Signature

Revenir au Résumé = toucher la case de l'étape de clôture dans la barre d'étapes.
1. `.lv-cap` avec le libellé de l'action texte en majuscules (« RESPONSABLE DU MAGASIN » / « RESPONSABLE DE LA BOUTIQUE »).
2. `.lv-field` `flex:none; color:#1C1C1E` : `.lv-sub` `flex:none` « Nom » + input (`aria-label="Nom du responsable"`, `font-weight:600`, `maxlength=120`, `autocomplete="off"`). **Prérempli** avec le dernier nom de responsable enregistré pour ce même point sur ce téléphone (modifiable).
3. `.lv-cap` « SIGNATURE ».
4. Cadre `.lv-card` `flex:1; min-height:340px; position:relative; background: rgba(255,255,255,.88)` qui **occupe tout l'espace libre** de la feuille (le corps de cette étape est en colonne et ce cadre prend le reste : ~370 px sur iPhone). Dedans :
   - un `<canvas>` en `position:absolute; inset:0` à la taille réelle du cadre × `devicePixelRatio`, dessin au doigt (Pointer Events, `touch-action:none`), trait `#1C1C1E` 2,6 px, bouts et jointures arrondis, lissage par courbes quadratiques ;
   - ligne de base en pointillés `#C7C7CC` (tirets 4/4) à 78 % de la hauteur, de 20 px à largeur − 20 px ;
   - texte 12 px `#6C6C70` en bas à gauche (`left:14px; bottom:10px`) « Le responsable signe dans le cadre » (masqué dès le premier trait) ;
   - bouton `.lv-chip` `position:absolute; right:8px; top:8px; height:28px` « Effacer » ;
   - `role="img"`, `aria-label="Cadre de signature du responsable"`.
   À la validation, la signature est exportée en PNG transparent (`canvas.toBlob`, largeur max 1000 px) et enregistrée comme média `type: 'signature'`, étape = code de la clôture, action `signature`.
5. Ligne `display:flex; gap:8px; align-items:center; padding:0 4px` : cadenas 16 px `#545458` + `.lv-sub` 12 px « Après validation, la livraison est verrouillée et plus personne ne peut la modifier. »

Après « Valider et terminer la livraison » : livraison `verrouillee` localement, feuille fermée, notification de verre « Livraison terminée · Franprix Bellecour », la tournée passe à l'arrêt suivant comme après « Terminé ».

### 8.8 Boutique — différences

- `barreEtapes` à 3 cases (`s3`) : A Arrivée · B Dépose · C Signature ; `regle: sequence` → C verrouillée tant que B n'est pas validée ; A et B restent touchables jusqu'à la signature.
- Étape B : 8.5 avec photo « Photo des cartons » en miniature 64 px.
- Étape C : 8.6 avec seulement le tableau « Produits livrés · BL », puis 8.7.

Commit : `feat(livraison): feuilles de livraison magasin et boutique`.

---

## Lot 9 — Photos, stockage local et hors ligne

### 9.1 IndexedDB (`livraison/stockage.js`)

Base `prime-livraison`, version 1, stores :
| Store | Clé | Contenu |
|---|---|---|
| `config` | `'config'` | dernière réponse de `livraison.config` |
| `chargements` | `tournee_id` | instantané du chargement + `envoye: bool` |
| `livraisons` | `arret_id` | instantané de la livraison (forme de `livraison.enregistrer`) + `envoye: bool` |
| `photos` | `id` | `{ id, blob, type, etape, action, livraison_id?, chargement_id?, temperature, pris_le, lat, lng, envoye: bool }` |
| `produits` | `id` | catalogue ; index `code_barres` ; + clé `meta` séparée pour `serveur_le` |
| `meta` | texte | `catalogue_serveur_le`, `brouillon_preparation`, `responsables` (`{ lieu_id: nom }`) |
| `operations` | auto-incrément | opérations à envoyer `{ action, payload, cree_le, essais }` |

Toutes les fonctions sont `async`, avec try/catch : si IndexedDB est indisponible, la feuille fonctionne en mémoire et une notification de verre l'indique une seule fois : « Stockage du téléphone indisponible : gardez l'application ouverte jusqu'à l'envoi. »

### 9.2 Prise de photo (`livraison/photo.js`)

- `<input type="file" accept="image/*" capture="environment">` créé à la demande (fiable en PWA iPhone).
- Réduction : `createImageBitmap(fichier, { imageOrientation: 'from-image' })`, côté le plus long ≤ **1600 px**, `canvas.toBlob(…, 'image/jpeg', 0.8)` (~250 Ko).
- Heure = maintenant ; position = **dernière position connue** du suivi existant (`live-position.js`), sans nouvelle demande au GPS (`null` si aucune).
- `id` UUID (`crypto.randomUUID()`), enregistré dans le store `photos`, référencé dans la réponse de l'action (`media_id`) et dans `medias[]` de l'instantané.
- Reprendre une photo = nouveau média ; l'ancien est supprimé du store s'il n'est pas encore envoyé (sinon simplement plus référencé).

### 9.3 Visionneuse

Toucher une photo prise (feuilles et fiches) → couche plein écran `#000`, image `object-fit:contain`, en haut à droite `.lv-xbtn` blanc à 85 % (`background: rgba(255,255,255,.85)`) « Fermer », en bas un texte 13 px blanc « Temp. vitrine · 05:52 » et, dans les feuilles de livraison non verrouillées seulement, `.lv-pill.w` « Reprendre la photo ». Échap ferme.

### 9.4 Envoi (`livraison/envoi.js`)

- Une file unique (store `operations`) pour `chargement.enregistrer`, `livraison.enregistrer`, `livraison.verrouiller`, `produits.save` ; envoi dans l'ordre, une à la fois, avec `apiRequest` existant. Utilise l'état réseau de `connectivite.js` (`estEnLigne`, `surConnectivite`) : envoi au retour du réseau, au retour au premier plan, et toutes les 30 s si des opérations attendent.
- Un nouvel instantané d'une même livraison remplace l'instantané précédent non envoyé (une seule opération `livraison.enregistrer` en attente par livraison).
- Photos : après les opérations, envoi des photos `envoye: false` dont la livraison/le chargement a déjà été déclaré au serveur, **une à la fois**, par `medias.upload`. Succès → `envoye: true` et le blob est supprimé du store 24 h plus tard (la fiche les charge ensuite depuis le serveur).
- Erreurs : réseau → réessai (5 s, 15 s, 60 s puis toutes les 60 s) ; 409 `LIVRAISON_VERROUILLEE` → l'opération est retirée (le serveur a déjà la version finale) ; 409 `OBLIGATIONS_MANQUANTES` → l'opération reste et la notification « Livraison incomplète : rouvrez le point » s'affiche une fois ; autre 4xx → opération retirée et journalisée dans la console (`console.warn('[livraison]', …)`).
- **Indicateur** : dans la fenêtre de la tournée du chauffeur, à droite du titre, `.lv-tag.t-o` « 3 photos en attente » (singulier « 1 photo en attente »), masqué à 0, mis à jour à chaque changement.
- Avant la déconnexion d'un chauffeur avec des opérations ou photos en attente : alerte de verre existante « Des données ne sont pas encore envoyées. Se déconnecter quand même ? » Annuler / Se déconnecter (rouge).
- Ajoute `livraison/*.js` à `SHELL_ASSETS`.

Commit : `feat(livraison): photos, stockage local et envoi hors ligne`.

---

## Lot 10 — Fiches de consultation

### 10.1 Accès

- **Chauffeur** : toucher un point dont la livraison est verrouillée ou en échec, dans la tournée en cours ou dans le détail d'une tournée de son Historique → fiche (lecture seule). Données : `livraison.fiche` en ligne ; hors ligne, depuis IndexedDB (livraison du jour seulement), sinon « Fiche disponible une fois en ligne. ».
- **Admin / dispatcher** : dans le détail d'une tournée du Suivi en direct, du Planning (là où les arrêts d'une tournée sont listés) et de l'Historique, chaque arrêt avec livraison devient touchable → fiche. Dans la liste des arrêts du **Suivi en direct** : `badgeNumero(point)` (min-width 48 px) devant le nom et, à droite : verrouillée → `.lv-tag.t-g` heure de fin « 06:09 » ; en cours → `.lv-tag.t-o` « Étape B » (code de `etape_courante`) ; à venir → `.lv-sub` « ~06:52 » (heure prévue, comportement actuel conservé) ; échec → `.lv-tag.t-r` « Échec ». Ligne sélectionnée : `background: rgba(10,132,255,.12); box-shadow: inset 3px 0 0 #0A84FF`.
- Livraison en cours (pas encore verrouillée) : la fiche s'ouvre aussi, avec l'étiquette `.lv-tag.t-o` « En cours · étape B » à la place de « Verrouillée ».

### 10.2 Fiche mobile (chauffeur et dispatcher mobile) — `livraison/fiche.js`

Feuille `.lv-sheet` ; en-tête `.lv-tb` : `<h1>Livraison · arrêt 3</h1>`, étiquette `.lv-tag.t-g` avec cadenas 11 px `stroke="#1E6B32"` + « Verrouillée » (échec : `.lv-tag.t-r` « Échec »), bouton `.lv-xbtn` Fermer. Corps :
1. `entetePoint(point, 'Lun. 14 déc. · 05:48 → 06:09 · 21 min')` (jour court · arrivée → verrouillage · durée).
2. `.lv-stats.c2` : « Périmés retirés » / total en `#A4262C` ; « Produits livrés » / total en `#1E6B32` (Boutique : seulement « Produits livrés », une colonne, sans `c2` → `grid-template-columns: 1fr`). **Pas de total combiné.**
3. Échec : `.lv-card .lv-row` « Motif : Absent » (+ note en `.lv-sub`).
4. `.lv-cap` « PHOTOS » / « 6 · TOUCHEZ POUR AGRANDIR », puis `.lv-shots.c3` : une tuile `aspect-ratio: 4/3` par photo de la livraison, dans l'ordre des étapes puis des actions, libellé « A · Camion », « B · Vitrine », « B · Avant », « B · Après retrait », « B · Périmés », « C · Mise en rayon » (code étape + ` · ` + `libelle_fiche`), température en `.big` `font-size:15px; top:22%`. Photo pas encore reçue par le serveur : tuile sans image avec `.lv-sub` blanc « Envoi en attente ».
5. `.lv-cap` « ÉCARTS DU BL » / « 6 LIGNES », `.lv-card` : une `.lv-row` par ligne en écart : libellé (`.lv-ttl` 500), `.lv-tag.t-n` `8 → 5` (barré/gras comme en 8.5), `.lv-tag.t-o` motif court de 2.3 (« Étagère », « Manquant », « Refus », « Autre », « Ajouté ») ; puis `.lv-row` centrée `min-height:40px` `.lv-link` « Voir le BL et les 7 périmés » → déplie, sous cette carte, les deux tableaux du Résumé (8.6) en lecture seule (le lien devient « Masquer le détail »). Aucun écart : `.lv-row` `.lv-sub` « Aucun écart » + le même lien.
6. `.lv-card` `display:flex; align-items:center; gap:12px; padding:10px 12px` : image de la signature (`<img>` 120 × 56 px, `object-fit:contain`, `alt="Signature"`) ; colonne : nom (`.lv-ttl`) et `.lv-sub` 12 px « Responsable · signé à 06:09 ».
Pied : `.lv-pill.w` « Fermer ».

### 10.3 Fenêtre dispatcher sur ordinateur

Fenêtre du bureau (système `lg-windows.js`, pastilles comme les autres fenêtres), **largeur 720 px**, ouverte à droite de la fenêtre active (position par défaut `left: 392px; top: 44px`, bas comme les autres fenêtres), `aria-label="Fiche de livraison"`.
- Barre de titre (hauteur 52 px) : pastilles, `badgeNumero(point)` (`margin-left:8px`), titre « Franprix Bellecour · arrêt 3 », `.lv-tag.t-g` « Verrouillée 06:09 », bouton `.lv-pill.w.sm` « Exporter PDF ».
- Corps : grille `grid-template-columns: 300px minmax(0,1fr); gap:14px; padding:14px`, chaque colonne en `flex-direction:column; gap:12px`, défilement vertical du corps.
  - **Colonne gauche** : `.lv-cap` « CHARGEMENT · 05:02 → 05:24 » / « 3 CAGETTES » (cagettes comptées pour CE point) ; `.lv-shots.c3` des 3 photos du chargement (tuiles 4/3, libellés « Camion », « Cagettes », « Plaque », température `font-size:14px; top:20%`) ; `.lv-cap` « LIVRAISON · 05:48 → 06:09 » / « 6 PHOTOS » ; `.lv-shots.c3` des photos de livraison (libellés courts de la fiche : « A · Camion », « B · Vitrine », « B · Avant », « B · Après », « B · Périmés », « C · Rayon ») ; carte signature (image 110 × 50 px, nom, `.lv-sub` 12 px « Responsable · 06:09 »).
  - **Colonne droite** : `.lv-stats.c2` (comme 10.2) ; `.lv-cap` « BON DE LIVRAISON · PRÉPARÉ PAR SAMI 21:40 » / « 2 ÉCARTS » ; `.lv-card` `overflow:hidden` avec un tableau `width:100%; border-collapse:collapse` : en-têtes `th` 12 px 600 `#545458` alignés à gauche, `padding:6px 10px` : « Produit », « Prévu » (à droite), « Livré » (à droite), « Motif » ; cellules `td` `padding:7px 10px; font-size:13px; border-top:.5px solid rgba(0,0,0,.08)` ; ligne en écart : `background: rgba(255,240,214,.5)`, Prévu barré (`.lv-strike`), Livré en 700, Motif = `.lv-tag.t-o` motif **complet** ; ligne conforme : Livré en 600, Motif vide ; 5 lignes au maximum puis une ligne `td colspan=4` `color:#0A6CE0; font-weight:600` « + 1 autre ligne conforme » (déplie tout). Puis `.lv-cap` « PÉRIMÉS RETIRÉS » / « 7 ARTICLES » et `.lv-card` : `.lv-row` `min-height:38px` : libellé 13 px (`.lv-grow`), `.lv-mono` « scanné » / « recherche », `<b style="width:24px;text-align:right">3</b>`.
- **Exporter PDF** : ouvre l'impression du navigateur (`window.print()`) sur une mise en page dédiée : ajoute dans `livraison.css` un bloc `@media print` qui, quand `body.lv-impression` est présent, masque tout sauf un conteneur `#lv-impression` construit à la volée (fond blanc, A4 portrait, marges 12 mm, texte 11 pt noir) contenant : titre « Fiche de livraison », point (numéro, nom, adresse), date, tournée, chauffeur, heures, chiffres, tableau du BL complet, tableau des périmés, photos en grille de 3 (largeur 100 %, `break-inside: avoid`), signature et nom. `body.lv-impression` est retiré à l'événement `afterprint`. Le choix « Enregistrer en PDF » est celui du navigateur.

Sur mobile admin/dispatcher : la fiche mobile 10.2.

Commit : `feat(livraison): fiches de livraison chauffeur et dispatcher`.

---

## Lot 11 — Purge des photos

- `scripts/purge-medias.php` (CLI uniquement, même garde que `scripts/purge.php`) : pour chaque entreprise, supprime les fichiers et les lignes `medias` dont `pris_le` est plus ancien que `photos_conservation_j` jours. Ne touche jamais aux livraisons, lignes ni réponses (la fiche affiche alors « Photo supprimée (conservation 90 jours) » à la place de la tuile : tuile grise `.lv-shot` `background: rgba(120,120,128,.25); color:#545458` avec ce texte en 11 px). Affiche en sortie le nombre de fichiers et d'octets supprimés. Option `--essai` : n'efface rien, affiche seulement.
- Appelle aussi cette purge à la fin de `scripts/purge.php`.

Commit : `feat(livraison): purge automatique des photos`.

---

## Lot 12 — Vérification et compte rendu (sans aucun test)

1. `php -l` sur chaque fichier PHP créé ou modifié, `node --check` sur chaque fichier JS créé ou modifié. Tout doit passer.
2. Relecture par `pl-reviewer` de l'ensemble de la branche (`git diff v1.3.3...v1.4`).
3. Contrôle rapide, base de TEST, migration 020 appliquée deux fois de suite sans erreur (idempotence). **Aucun test automatisé n'est écrit, modifié ni lancé.**
4. `CHANGELOG.md` section `[1.4.0]` complétée (une puce par lot, fichiers principaux, migration 020). Paragraphe daté ajouté à `docs/JOURNAL.md` avec `Add-Content` (sans le lire).
5. Compte rendu final (`/pl-rapport`), court :
   - résultat de l'étape 0 (commit fait ou non, branches poussées, `v1.4` créée) ;
   - les valeurs de z-index choisies (lot 3) ;
   - les chemins exacts des fichiers ZXing copiés et leur version ;
   - le nom de la colonne de rattachement de `preparations` (lot 1) ;
   - les endroits où « Terminé », « Arrivé », « Démarrer », « Y aller » ont été branchés (fichier + fonction) ;
   - liste des fichiers créés et modifiés ;
   - **à faire par Hamdi en production** : appliquer `database/migrations/020_livraison_preuves.sql` ; créer le dossier `storage/medias/` (droits d'écriture PHP, hors du dossier public) ; programmer `php scripts/purge-medias.php` une fois par jour (ou laisser `scripts/purge.php` le faire) ; puis, avec un compte administrateur, choisir le type d'activité (sans cela, rien ne change pour les chauffeurs) ;
   - liste des fichiers à déposer sur IONOS avec FileZilla ;
   - tout écart par rapport à ce document, avec la raison.

Ne pousse rien après l'étape 0. Hamdi poussera la branche `v1.4` lui-même.
