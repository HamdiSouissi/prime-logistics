# Audit complet — Prime Logistics `v1.3.1`

- **Date de l’audit** : 2026-12-06
- **Branche / commit audité** : `v1.3.1` (`f7e1ddc`) — cible hébergement mutualisé IONOS (PHP 8.3 natif, MySQL/PDO, JS ES modules, Leaflet)
- **Périmètre** : audit en lecture seule (`php -l` sur 69 fichiers PHP : 0 erreur ; `npm audit` : 0 vulnérabilité ; scan Git sur motifs de secrets : propre ; aucune modification du code applicatif, aucun test intrusif externe).

---

## 1. Résumé, notes et top 10 des risques

Prime Logistics repose sur une base saine côté requêtes SQL (PDO préparé sans émulation, zéro injection SQL détectée), rendu DOM (`textContent` systématique, zéro XSS exploitable) et séparation multi-entreprise (filtrage `entreprise_id` et garde « Voir en tant que » rigoureux). En revanche, **trois faiblesses bloquantes** exposent le déploiement IONOS : un **fail-open d’authentification** si MySQL devient temporairement injoignable (transformant 15 actions IA/routage/géocodage en proxy ouvert), l’absence de garde contre les **bombes zip `.xlsx`**, et l’absence du flag **`Secure`** sur le cookie de session `pl_session` derrière un reverse proxy/tunnel HTTPS. S’ajoutent un `Roles::permis()` permissif par défaut sur toute action non listée, une quasi-absence de transactions SQL sur les écritures multi-tables, zéro test sur `RepartitionService` (1 486 lignes) et « Voir en tant que », ainsi qu’un bandeau PWA masqué côté bureau et 459 Ko de CSS chargés sans condition.

### Notes par axe

| Axe | Note | Justification |
|---|---:|---|
| **Sécurité** | **6,5 / 10** | Socle SQL/XSS/CSP/RBAC solide, mais affaibli par le fail-open BDD, `Roles::permis()` permissif par défaut, la bombe zip `.xlsx` et le cookie `Secure` absent derrière proxy/tunnel. |
| **Architecture & Organisation** | **5,5 / 10** | Couche `src/` claire sans framework, mais contrôleurs monolithiques (`business.php` 1 692 L, `index.php` 1 127 L), `liquid-glass.css` de 10 376 L, 5 cycles JS, 1 seule transaction SQL dans `src/` et docs cœur figées en V0/V1.2. |
| **Qualité & Maintenabilité** | **6,0 / 10** | 44 fichiers de tests couvrant le socle V1.2/V1.3, mais 0 test sur `RepartitionService` et « Voir en tant que », bug minuit dans `TimeWindowPlanner`, perte silencieuse des événements `refuse` et bug TDZ dans `backup.js`. |
| **Performance, PWA & Exploitation** | **6,0 / 10** | Quotas TomTom verrouillés (`flock` + repli OSRM) et `check-server.php` utile, mais 123 fichiers / ~2 Mo préchargés, loader bloquant de 2,3 s, N+1 SQL, bandeau PWA masqué en bureau et aucune sauvegarde MySQL automatisée. |

### Top 10 des risques

1. **`SEC-01` [CRITIQUE]** Fail-open d’authentification si MySQL est injoignable : 15 actions IA/TomTom/OSRM/Import-Export deviennent accessibles sans compte (`public/api/index.php:148-152, 1074-1076`).
2. **`SEC-02` [ÉLEVÉE]** Bombe zip `.xlsx` : `ZipArchive::getFromName()` décompresse sans contrôle de taille réelle (`src/Services/ScheduleFileService.php:156, 198`).
3. **`SEC-03` [ÉLEVÉE]** Cookie `pl_session` posé sans `Secure` derrière reverse proxy/tunnel HTTPS et `retirerCookie()` figé à `secure => false` (`src/Services/AuthService.php:264-265, 290`).
4. **`SEC-04` [ÉLEVÉE]** `Roles::permis()` retourne `true` par défaut pour toute action absente de `Roles::ACTIONS` (`src/Security/Roles.php:82-90`).
5. **`QUA-01` [ÉLEVÉE]** Zéro test automatisé sur `RepartitionService.php` (1 486 L), `repartition.*`, « Voir en tant que » et la file hors ligne `sync-queue.js`.
6. **`ARC-01` [ÉLEVÉE]** Transactions SQL absentes sur la quasi-totalité des écritures multi-tables (`SyncService::process`, `tourtypes.save`, `replaceLieux`, `copySemaine`).
7. **`SEC-05` [MOYENNE]** Injection de formules CSV (`=`, `+`, `-`, `@`, `\t`, `\r`) dans `ScheduleFileService::buildCsv()` (`src/Services/ScheduleFileService.php:431-444`).
8. **`SEC-06` [MOYENNE]** Données personnelles (`localStorage` dont domicile chauffeur, `IndexedDB` places/historique/file `prime-sync`) conservées après déconnexion sur appareil partagé (`public/assets/js/auth.js:148-158`).
9. **`SEC-07` [MOYENNE]** Conflit `Permissions-Policy: camera=()` vs `camera=(self)` entre `public/.htaccess:24` et `Response.php:18`, et blocage `.htaccess` incomplet (`.git/`, `docs/`, `vendor/`, `database/`, `.user.ini`).
10. **`PERF-01` [MOYENNE]** `#island-root` et `#offline-banner` en `display: none !important` en mode bureau (`liquid-glass.css:37-49`), rendant invisibles les alertes de mise à jour PWA et le mode hors ligne.

---

## 2. Cartographie (Partie 1)

### Arborescence commentée

| Dossier / fichier | Rôle |
|---|---|
| `.agents/` | Règles, compétences (`pl-*`) et sous-agents (`pl-scout`, `pl-reviewer`) |
| `config/` | Modèle `config.example.php`, `abbreviations.php`, `landmarks.php` (`config.php` non lu, hors dépôt ; note : un `config.example.php` existe aussi à la racine) |
| `database/migrations/` | 5 migrations SQL séquentielles (`001_init.sql` à `005_voir_en_tant_que.sql`) |
| `docs/` | Spécifications, maquettes HTML/PNG, guides IONOS/tests, `JOURNAL.md` (185 Ko), `audit/` |
| `public/` | Racine web : `index.php` (coquille SPA + CSP), `sw.js`, `manifest.json`, `offline.html`, `.htaccess`, `.user.ini` |
| `public/api/` | `index.php` (routeur, garde, auth, géo/IA/routage/import-export) et `business.php` (29 actions métier) |
| `public/assets/` | CSS (10 feuilles), JS natif ES (`screens/`, `ui/`, `core/`, actions racine), polices Geist, icônes/SVG, `vendor/` (`leaflet`, `qrcode`) |
| `scripts/` | 8 scripts CLI (`migrate.php`, `create-admin.php`, `purge.php`, `check-server.php`, etc.) |
| `src/` | Cœur PHP 8.3 : `Http/` (3), `Repositories/` (11), `Security/` (5), `Services/` (32 dont `Prediction/`), `Support/` (11), `Config.php`, `bootstrap.php` |
| `storage/` | Cache fichier, rate-limit, compteurs TomTom, journaux applicatifs (non lu, exclu du web) |
| `tests/` | 44 fichiers de tests (17 PHP + 27 `.mjs` Playwright) + `support/` |
| `tools/` | Utilitaire local (`tunnel.bat`) |

### Top 15 des plus gros fichiers (code et tests, hors `vendor/`, `node_modules/`, `storage/`)

| # | Fichier | Lignes | Taille (KiB) |
|---:|---|---:|---:|
| 1 | `public/assets/css/liquid-glass.css` | 10 376 | 230,1 |
| 2 | `public/assets/js/screens/tourtype.js` | 2 323 | 81,0 |
| 3 | `public/assets/css/screens.css` | 2 195 | 45,6 |
| 4 | `public/assets/js/screens/settings.js` | 1 860 | 72,5 |
| 5 | `public/assets/css/clarte.css` | 1 817 | 68,3 |
| 6 | `public/assets/js/screens/repartition.js` | 1 792 | 62,0 |
| 7 | `public/assets/css/components.css` | 1 761 | 37,8 |
| 8 | `public/api/business.php` | 1 692 | 77,4 |
| 9 | `src/Services/RepartitionService.php` | 1 486 | 56,3 |
| 10 | `public/assets/css/chauffeur-lg.css` | 1 479 | 37,8 |
| 11 | `public/assets/js/ui/lg-edit-place.js` | 1 198 | 41,1 |
| 12 | `public/api/index.php` | 1 127 | 44,8 |
| 13 | `tests/PwaTest.php` | 1 072 | 56,5 |
| 14 | `public/assets/js/map.js` | 1 060 | 43,4 |
| 15 | `public/assets/js/screens/add.js` | 953 | 33,8 |

### Points d’entrée et routes API

- **Coquille HTML** : `public/index.php` (en-têtes de sécurité via `Response::applySecurityHeaders()`, 10 CSS + Leaflet + `assets/js/app.js`, `$assetVersion = 'v102'`).
- **Service Worker** : `public/sw.js` (`VERSION = 'prime-v102'`, `ASSET_VERSION = 'v102'`, précache de 123 ressources dont `/`, API toujours en réseau direct, tuiles plafonnées à 200).
- **API JSON** : `public/api/index.php?action=...` dispatchant 52 actions (23 dans `index.php`, 29 dans `business.php`). L’inventaire exhaustif figure en **Annexe A**.
- **Scripts CLI** : `scripts/migrate.php`, `scripts/create-admin.php`, `scripts/purge.php`, `scripts/check-server.php`, `scripts/relocaliser-points-idf.php`, `scripts/verify-search-live.php`, `scripts/generate-abbreviations.php`, `scripts/generate-icons.php`.

### Schéma des données et migrations

Moteur InnoDB `utf8mb4_unicode_ci`, identifiants UUID `CHAR(36)` (hors `tentatives_connexion` en `BIGINT AUTO_INCREMENT`). Ordre d’application via `scripts/migrate.php` (table `schema_migrations`) :

1. `001_init.sql` : crée les 12 tables métier/système :
   - `entreprises` (PK `id`, paramètres dépôt, durées par défaut, heure départ)
   - `utilisateurs` (PK `id`, FK `entreprise_id` CASCADE, `UNIQUE(entreprise_id, email)`, `role ENUM`, `doit_changer_mdp`)
   - `sessions` (PK `id`, `UNIQUE(token_hash)`, FK `utilisateur_id` CASCADE, `idx_session_expiration`)
   - `tentatives_connexion` (PK `id` BIGINT, `idx_tentative_email(email, cree_le)`, `idx_tentative_ip(ip, cree_le)`)
   - `lieux` (PK `id`, FK `entreprise_id` CASCADE, `idx_lieu_proximite(entreprise_id, lat, lng)`, `creneau_debut/fin`, `duree_apprise_min`)
   - `tournees_types` (PK `id`, FK `entreprise_id` CASCADE)
   - `tournees_types_lieux` (`PRIMARY KEY(tournee_type_id, position)`, `UNIQUE(tournee_type_id, lieu_id)`, FKs CASCADE)
   - `affectations` (PK `id`, FKs `entreprise_id`/`tournee_type_id`/`chauffeur_id` CASCADE, `idx_affectation_date`, `idx_affectation_chauffeur`)
   - `tournees` (PK `id`, FK `entreprise_id` CASCADE, FKs `chauffeur_id`/`affectation_id`/`tournee_type_id` SET NULL, `idx_tournee_entreprise`, `idx_tournee_chauffeur`)
   - `arrets` (PK `id`, FKs `entreprise_id`/`tournee_id` CASCADE, FK `lieu_id` **RESTRICT**, `idx_arret_tournee`, `idx_arret_entreprise`)
   - `pauses` (PK `id`, FKs `entreprise_id`/`tournee_id` CASCADE, `idx_pause_tournee`)
   - `evenements` (PK `id` fourni par le téléphone, FKs `entreprise_id` CASCADE, `tournee_id` SET NULL, `idx_evenement_entreprise(entreprise_id, recu_le)`, `idx_evenement_tournee`)
2. `002_lieux_contact.sql` : tronque `lieux.nom` à `VARCHAR(60) NOT NULL`, ajoute `telephone`, `email`, `informations`.
3. `003_suivi_direct.sql` : ajoute `duree_prevue_s`, `distance_prevue_m`, `fin_prevue`, `derniere_lat`, `derniere_lng`, `derniere_position_le` sur `tournees`, et `telephone` sur `utilisateurs`.
4. `004_repartition_ponctuelle.sql` : ajoute `ponctuelle TINYINT(1) DEFAULT 0` sur `tournees_types`.
5. `005_voir_en_tant_que.sql` : ajoute `apercu_utilisateur_id` sur `sessions` (FK `utilisateurs(id)` SET NULL).

### Flux principaux

1. **Connexion** : `screens/login.js` envoie e-mail/mot de passe à `auth.login`. `LoginThrottle` vérifie le quota IP/e-mail (5 échecs / 15 min). `AuthService::login` vérifie `password_verify` (bcrypt) sur au plus 5 comptes actifs correspondants, insère une session `SHA-256(token)` valable 30 jours, pose le cookie HttpOnly `pl_session` et retourne le profil + jeton CSRF dérivé `SHA-256('pl-csrf|' . $token)`. Si `doit_changer_mdp = 1`, toute autre action hors `auth.me`/`auth.password`/`auth.logout` renvoie `403`.
2. **Chargement d’une tournée chauffeur** : à l’ouverture, `tours.today` renvoie les affectations du jour avec leurs lieux (`findAvecLieux`) et l’ID éventuel de `tournees` en cours. Le front met le lot du jour en cache dans IndexedDB (`prime-sync` / `cache`), permet au chauffeur d’optimiser l’ordre (`optimize` → OSRM/TomTom + `TspSolver` + `TimeWindowPlanner`) puis pousse chaque événement terrain (`depart`, `arrivee`, `termine`, `echec`, `pause`, `fin_tournee`) dans `sync-queue.js` vers `tours.sync`.
3. **Suivi en direct** : pendant la tournée, `live-position.js` envoie la géolocalisation toutes les ~60 s sur `tours.position` (contrôle que `tournees.chauffeur_id === session.id`). Le serveur ne conserve que `derniere_lat/lng/position_le` sur `tournees` et les efface à `fin_tournee` (`SyncService.php:225-227`). Côté bureau, `live.today` agrège affectations, arrêts, pauses, ETA et dernières positions pour la carte `live-direct.js`.
4. **Répartition automatique** : le bureau charge les lieux/chauffeurs disponibles via `repartition.disponibles`, lance le découpage multi-tournées (`repartition.calculer` → `RepartitionService` avec matrice OSRM/TomTom + recherche locale sur 1..99 points et 1..10 chauffeurs), peut réévaluer un ajustement manuel (`repartition.evaluer`), puis valide via `repartition.affecter` qui crée en transaction des `tournees_types` avec `ponctuelle = 1` et les `affectations` du jour.
5. **Import Excel/CSV** : le fichier `.xlsx`/`.csv` est envoyé à `import` (`ScheduleFileService::parse` via `ZipArchive` + `simplexml_load_string` ou parseur CSV). Le front affiche l’aperçu dans `screens/importreview.js`, résout les adresses via `resolve_address` / `search_addresses`, puis persiste en base via `tourtypes.save` / `places.save`.
6. **Scan d’adresse (photo → IA)** : `ui/scan.js` compresse/envoie l’image en base64 sur `scan_address`. `AddressScanService` vérifie taille (`≤ 2 Mo`) et MIME réel (`finfo`) sans écrire sur disque, appelle `GeminiVisionClient`, nettoie noms/téléphones/e-mails via `TextSanitizer` et renvoie `address`/`pointName`/`alternatives`, insérés par `.value`/`textContent` dans `screens/add.js`.
7. **Sauvegarde / import JSON** : `backup.js` sérialise `localStorage` et les bases IndexedDB locales en fichier JSON téléchargeable. L’import relit le fichier JSON côté navigateur et tente `applyBackup()` pour restaurer tournées/réglages/lieux (actuellement cassé par une collision de nom `const environment = environment()` en ligne 162).
8. **« Voir en tant que »** : un admin (tous rôles) ou dispatcher (chauffeurs uniquement) appelle `auth.apercu.start`, qui enregistre `sessions.apercu_utilisateur_id` après vérification `entreprise_id` et `actif = 1`. À chaque requête suivante, `AuthService::resoudre()` remplace le profil actif tout en conservant `reel` ; `public/api/index.php:1091-1097` rejette en `403 APERCU_LECTURE_SEULE` toute action de `Roles::ECRITURE` sauf `auth.apercu.stop`.

---

## 3. Constats par axe

### Axe 1 — Sécurité (`SEC`)

| ID | Gravité | Titre | Preuve (fichier:ligne) | Confirmé / Déduit | Impact concret | Correction proposée | Effort |
|---|---|---|---|---|---|---|---|
| `SEC-01` | CRITIQUE | Fail-open d’authentification si MySQL est injoignable (proxy tiers ouvert) | `public/api/index.php:148-152, 1074-1076` | Déduit | En cas de panne/saturation MySQL, `$buildAuth()` retourne `null` et la garde saute : 15 actions (`scan_address`, `optimize`, `parse-addresses`, `summary`, `geocode`, etc.) deviennent utilisables sans session. | Si `db.name !== ''`, toute exception `Database::get()` doit répondre HTTP `503 SERVICE_UNAVAILABLE` et ne jamais passer en mode sans compte. | S |
| `SEC-02` | ÉLEVÉE | Bombe zip `.xlsx` sans borne de taille décompressée | `src/Services/ScheduleFileService.php:156, 198` | Déduit | Un `.xlsx` < 2 Mo peut décompresser des centaines de Mo dans `$zip->getFromName()` et provoquer un OOM PHP (DoS serveur mutualisé). | Vérifier `$zip->statName(...)['size'] <= 10485760` avant extraction et borner la boucle XML à `MAX_ROWS + 5`. | S |
| `SEC-03` | ÉLEVÉE | Cookie `pl_session` sans flag `Secure` derrière proxy/tunnel HTTPS | `src/Services/AuthService.php:264-265, 290` | Déduit | Derrière Cloudflare Tunnel ou reverse proxy terminant TLS, `$_SERVER['HTTPS']` est vide : `pl_session` part sans `Secure` ; `retirerCookie()` hardcode `secure => false`. | Détecter HTTPS via `X-Forwarded-Proto` / `CF-Visitor` lorsque `REMOTE_ADDR` est proxy local (aligné sur `Request::ip()`), et partager `optionsCookie()` avec `retirerCookie()`. | S |
| `SEC-04` | ÉLEVÉE | Défaut permissif (fail-open) dans `Roles::permis()` | `src/Security/Roles.php:82-90` | Déduit | Toute action absente de `Roles::ACTIONS` retourne `true` pour tous les rôles (22 actions de `index.php` manquent aujourd’hui ; tout oubli futur dans `business.php` expose l’action aux chauffeurs). | Inverser en fail-closed (`return false` si action absente) et déclarer explicitement les 22 actions manquantes (y compris publiques/auth). | S |
| `SEC-05` | MOYENNE | Injection de formules CSV dans `ScheduleFileService::buildCsv()` | `src/Services/ScheduleFileService.php:431-444`, `public/api/index.php:997-1017` | Déduit | Des cellules commençant par `=`, `+`, `-`, `@`, `\t` ou `\r` exportées en CSV peuvent exécuter des formules à l’ouverture dans Excel/Calc. | Préfixer par `'` toute cellule correspondant à `/^\s*[=+\-@\t\r]/` avant mise entre guillemets et inclure `\r` dans la détection. | S |
| `SEC-06` | MOYENNE | Données sensibles conservées dans le navigateur après déconnexion | `public/assets/js/auth.js:148-158`, `public/assets/js/sync-queue.js:151-153` | Déduit | Sur téléphone ou poste partagé, l’utilisateur suivant retrouve `localStorage` (adresse domicile chauffeur), `IndexedDB` (`places` avec tél/e-mail, historique, file `prime-sync`) et `apercu` non réinitialisé. | Dans `apresDeconnexion()`, réinitialiser `apercu = null`, purger les clés métier `localStorage` et les stores IndexedDB (`prime-sync` dont `file`, historique, lieux). | M |
| `SEC-07` | MOYENNE | Conflit `Permissions-Policy`/`Referrer-Policy` et blocages `.htaccess` incomplets | `public/.htaccess:23-24, 29-32`, `.htaccess:5`, `src/Http/Response.php:16-18` | Déduit | `public/.htaccess` envoie `Header always set Permissions-Policy "camera=()"` qui peut bloquer le scan d’étiquette malgré `Response.php` (`camera=(self)`). `.htaccess` racine omet `.git/`, `docs/`, `vendor/` ; `public/.htaccess` omet `database/`, `.git/`, `.user.ini`. | Aligner `public/.htaccess` sur `camera=(self)` et `same-origin` ; ajouter `\.git`, `database`, `docs`, `vendor`, `\.user\.ini` aux règles de blocage. | S |
| `SEC-08` | MOYENNE | Absence de contrôle de méthode HTTP sur les routes API | `src/Http/Router.php:28-37`, `public/api/index.php:1058-1127` | Déduit | Toutes les mutations acceptent `GET` (même si `OriginGuard` + `X-CSRF-Token` limitent l’exploitation navigateur). | Enregistrer la méthode attendue (`GET` vs `POST`) dans `Router::register()` et renvoyer `405 Method Not Allowed`. | S |
| `SEC-09` | MOYENNE | CSRF absent sur `auth.logout` et mutations implicites sur routes de lecture | `public/api/index.php:191-199, 1074`, `public/api/business.php:596-603, 733` | Déduit | `auth.logout` ne vérifie pas le CSRF (et laisse le cookie si la session est expirée). `planning.week` et `tours.today` exécutent `UPDATE affectations SET statut = 'non_faite'` sans CSRF, sur `GET`, et même en mode aperçu. | Ajouter `auth.logout` à `ECRITURE` (avec retrait du cookie même sur 401) ; déplacer `$marquerNonFaites` dans un cron CLI ou l’interdire en mode aperçu. | S |
| `SEC-10` | MOYENNE | Confiance large dans `CF-Connecting-IP` et DoS par verrouillage d’e-mail | `src/Http/Request.php:52-63`, `src/Security/LoginThrottle.php:28-39` | Déduit | Derrière un proxy local non Cloudflare sur `127.0.0.1`, un client forge `CF-Connecting-IP` pour contourner `RateLimiter`/`LoginThrottle`. Par ailleurs, 5 échecs sur un e-mail bloquent le compte pour toutes les IPs pendant 15 min. | Ne lire `CF-Connecting-IP` que si un secret/en-tête proxy ou `app.trust_cf_header` est activé ; privilégier le couple `(ip, email)` + délai progressif avant blocage global. | M |
| `SEC-11` | MOYENNE | Session persistante glissante sans expiration absolue ni rotation | `src/Services/AuthService.php:67-73, 100-106, 230-245` | Déduit | Un jeton `pl_session` renouvelé au moins 1×/mois reste valide indéfiniment ; `auth.password` ne fait pas tourner le jeton courant et un nouveau login ne révoque pas l’ancien cookie du navigateur. | Ajouter une durée absolue (ex. 90 j via `cree_le`), faire tourner le jeton sur `auth.password` et révoquer l’éventuel ancien cookie lors d’un nouveau `auth.login`. | M |
| `SEC-12` | MOYENNE | Purge RGPD incomplète sur tournées abandonnées > 12 mois | `scripts/purge.php:58-76` | Déduit | `tournees.derniere_lat`, `derniere_lng`, `derniere_position_le` et les géométries dans `evenements.contenu` (`depart`) persistent au-delà de 12 mois si `fin_tournee` n’a jamais été reçu. | Ajouter `UPDATE tournees SET derniere_lat=NULL, derniere_lng=NULL, derniere_position_le=NULL WHERE COALESCE(fin_reelle, depart_reel, TIMESTAMP(date)) < :cutoff` et purger `$.legs` dans `evenements`. | S |
| `SEC-13` | MOYENNE | Défense en profondeur multi-tenant partielle et oracles d’UUID inter-tenants | `src/Repositories/TourneesTypesRepository.php:31-39, 60-76`, `AffectationsRepository.php:88-91`, `LieuxRepository.php:23-48`, `EvenementsRepository.php:16-32` | Déduit | `replaceLieux`/`findAvecLieux`/`upsert` omettent `entreprise_id` dans certains `JOIN`/`WHERE`. Les UUID fournis par le client permettent de sonder l’existence d’un UUID d’une autre entreprise (erreur 500 PK ou statut `doublon`). | Ajouter `entreprise_id` dans tous les `JOIN`/`WHERE` des dépôts et préfixer/valider les clés ou scoper les insertions sans exposer l’existence inter-tenants. | M |
| `SEC-14` | FAIBLE | `OriginGuard::isSameHost()` ignore le schéma et HSTS absent derrière tunnel | `src/Security/OriginGuard.php:55-78`, `src/Http/Response.php:57-61`, `public/.htaccess:25`, `config/config.example.php:29` | Déduit | `Origin: http://...` est accepté même en HTTPS ; `allow_test_tunnels` vaut `true` dans `config.example.php` ; HSTS n’est pas émis par l’origine quand TLS s’arrête au proxy. | Vérifier le schéma dans `isSameHost()`, passer `allow_test_tunnels => false` par défaut et détecter `X-Forwarded-Proto: https` pour HSTS. | S |
| `SEC-15` | FAIBLE | Durcissements divers (XML, validation `export`, `business.php` dans `public/`, bcrypt 72 o, timing login) | `ScheduleFileService.php:160, 202`, `public/api/index.php:1001`, `public/api/business.php`, `AuthService.php:42-59, 232` | Déduit | `simplexml_load_string` sans `LIBXML_NONET \| LIBXML_NOERROR \| LIBXML_NOWARNING` ; `$row` non typé dans `export` (`TypeError` 500) ; `business.php` appelable directement ; mot de passe sans max 72 octets ; absence de `password_verify` factice sur e-mail inconnu. | Ajouter flags `LIBXML_*`, valider `is_array($row)`, déplacer `business.php` sous `src/`, borner les mots de passe à 72 octets et exécuter un `password_verify` factice. | M |

*(Note INFO : l’exposition de la clé CARTO dans `data-tiles-url` de `public/index.php:14-18, 77` est normale pour un affichage direct des tuiles côté navigateur, sous réserve de la restreindre par domaine dans l’espace CARTO comme indiqué dans `config/config.example.php:12`.)*

---

### Axe 2 — Architecture et organisation (`ARC`)

| ID | Gravité | Titre | Preuve (fichier:ligne) | Confirmé / Déduit | Impact concret | Correction proposée | Effort |
|---|---|---|---|---|---|---|---|
| `ARC-01` | ÉLEVÉE | Transactions SQL quasi absentes sur écritures multi-tables | `public/api/business.php:455-513, 229`, `TourneesTypesRepository.php:60-77`, `SyncService.php:40-239`, `AffectationsRepository.php:115-153` | Déduit | Une seule transaction dans tout `src/` (`movePlaces` `:149-215`). Une erreur à mi-parcours dans `tours.sync` enregistre l’événement tout en laissant tournée/arrêts/pauses incohérents ; `replaceLieux` peut vider une tournée type. | Encapsuler `SyncService::process()`, `tourtypes.save`, `replaceLieux()`, `copySemaine()` et l’import des lieux dans `migration.import_device` avec `beginTransaction()`/`commit()`/`rollBack()`. | M |
| `ARC-02` | MOYENNE | Contrôleurs procéduraux monolithiques et SQL brut hors dépôts | `public/api/business.php:1-1692`, `public/api/index.php:1-1127`, `business.php:683, 745, 774, 876-1156` | Déduit | `index.php` (23 routes + middleware) et `business.php` (29 routes + SQL brut + libellés UI `:537-554`) mélangent routage, sécurité, requêtes SQL et logique métier. | Découper sans framework : `src/Http/Middleware/` (Origin, Auth, Role, Csrf, RateLimit) + contrôleurs par domaine (`Auth`, `Geo`, `Routing`, `Places`, `TourTypes`, `Planning`, `Live`, `Users`, `Repartition`) et déplacer tout SQL en dépôts. | L |
| `ARC-03` | MOYENNE | CSS monolithique (456 Ko sur 10 fichiers chargés pour tous les rôles) | `public/assets/css/liquid-glass.css:1-10376`, `public/index.php:60-72`, `phase7bis.css:1-561` | Déduit | 4 générations empilées (18 712 lignes, 62 `!important`, 86 `#id`), `liquid-glass.css` pèse 230,1 KiB à lui seul, `debug.css` est chargé en prod si `?debug=1` (protégé par `$environment === 'dev'`, mais préchargé en SW), 10 classes mortes dans `phase7bis.css`. | Scinder `liquid-glass.css` par écran + variables communes, fusionner `phase7bis.css` en supprimant les 10 classes mortes, et charger bureau vs chauffeur selon le rôle. | L |
| `ARC-04` | MOYENNE | 5 dépendances circulaires JS et 3 écrans « dieux » | `public/assets/js/screens/tourtype.js`, `settings.js`, `repartition.js`, `affectations.js`, `map.js` | Déduit | Cycles ES (`affectations ↔ home`, `home ↔ tourtype-actions`, `history-actions ↔ backup`, `liquid-glass ↔ planning-actions`, et un cycle à 8 fichiers) rendant l’initialisation fragile ; 3 écrans dépassent 1 790 lignes chacun. | Extraire un bus d’événements / registre d’actions léger pour casser les cycles et découper `tourtype.js`, `settings.js` et `repartition.js` en sous-modules vue/contrôleur. | L |
| `ARC-05` | MOYENNE | Duplication front (6 modales/alertes, formatters, marqueurs Leaflet) et store plat | `public/assets/js/state.js:47-184`, `ui/sheet.js`, `lg-panel.js`, `lg-alert.js`, `dialog.js`, `action-sheet.js`, `overlay.js` | Déduit | `state.js` mélange 67 clés (domaine + formulaires + UI) avec `JSON.stringify` à chaque `setState` ; 6 primitives modales, 4 formatters de durée/heure et 6 fabriques `L.divIcon`/`L.tileLayer` dupliqués. | Unifier les modales sur 2 primitives (feuille mobile + dialogue/panneau LG), centraliser formatters et icônes carte (`map-icons.js`), et séparer l’état de session de l’état brouillon d’écran. | L |
| `ARC-06` | FAIBLE | Documentation cœur obsolète et duplication `config.example.php` | `README.md:1-3`, `docs/ARCHITECTURE.md:5`, `CHANGELOG.md:3`, `docs/ETAT_PROJET.md:1`, `AGENTS.md`, `config.example.php` | Déduit | `README.md` et `docs/ARCHITECTURE.md` décrivent encore une V0 sans BDD ; `CHANGELOG.md` et `ETAT_PROJET.md` s’arrêtent à `1.2.0` ; `docs/JOURNAL.md` comporte des caractères tronqués par PowerShell ; `config.example.php` existe en double. | Mettre à jour `README.md`, `CHANGELOG.md` et `docs/ARCHITECTURE.md` pour V1.3.1, archiver les notes de passation V0/V1.2 et supprimer le `config.example.php` racine redondant. | S |
| `ARC-07` | INFO | Branches distantes expérimentales obsolètes | `git branch -a` (`origin/arena/...`, `origin/bigpickle/reprise`, `origin/recette-v0`) | Confirmé | L’historique `v1.3.1` est propre et linéaire (`0` commit d’avance côté `v1.3`/`v1.2`/`v1.1`/`master`), mais d’anciennes branches de travail restent sur `origin`. | Archiver ou supprimer les branches distantes obsolètes après vérification avec l’équipe. | S |

---

### Axe 3 — Qualité, fiabilité et tests (`QUA`)

| ID | Gravité | Titre | Preuve (fichier:ligne) | Confirmé / Déduit | Impact concret | Correction proposée | Effort |
|---|---|---|---|---|---|---|---|
| `QUA-01` | ÉLEVÉE | Couverture de tests absente sur des fonctionnalités critiques V1.3.1 | `tests/*.php`, `tests/*.mjs`, `src/Services/RepartitionService.php` | Déduit | Aucun test sur `RepartitionService` (1 486 L) et `repartition.*`, 0 test sur « Voir en tant que » (`apercu`), aucun test unitaire dédié à `sync-queue.js` ni au passage de minuit/DST. | Ajouter des tests PHPunit/maison pour `RepartitionService` (bornes, contraintes, `repartition.affecter`), l’isolation/lecture seule de `apercu`, `TimeWindowPlanner` minuit/DST et un test `.mjs` sur `sync-queue.js`. | M |
| `QUA-02` | MOYENNE | Bug de traversée de minuit et calcul de dates insensible au DST (`Europe/Paris`) | `src/Services/TimeWindowPlanner.php:25, 48, 154-172, 286-291`, `public/api/business.php:723, 772` | Déduit | Après minuit, `fmod($departDaySec + $elapsed, 86400)` ramène `$secOfDay` à `00:xx`, transformant un retard sur un créneau `08:00-12:00` en « avance » avec attente jusqu’au lendemain et `windowOk = true`. `strtotime ± N*86400` dérive au changement d’heure. | Conserver le temps écoulé absolu depuis `departDaySec` sans modulo journalier pour les comparaisons de créneaux ; utiliser `DateTimeImmutable` + `DateTimeZone('Europe/Paris')` pour les jours. | S |
| `QUA-03` | MOYENNE | Perte silencieuse des événements `refuse` et absence de backoff dans `sync-queue.js` | `public/assets/js/sync-queue.js:14, 178-190, 197` | Déduit | Tout événement dans `reponse.results` (même `status === 'refuse'`) est supprimé d’IndexedDB sans notification ; `.catch(() => {})` avale silencieusement 401/500 et boucle toutes les 60 s sans backoff. | Journaliser/notifier les événements `refuse` (ou les isoler dans un store d’erreurs) et appliquer un backoff exponentiel plafonné sur échec réseau/5xx. | S |
| `QUA-04` | MOYENNE | Bug TDZ (`ReferenceError`) dans l’import de sauvegarde JSON | `public/assets/js/backup.js:162, 405` | Déduit | `const environment = environment();` masque la fonction globale `environment()` et lève systématiquement `ReferenceError` lors d’un import JSON ; aucune borne de taille avant `file.text()`. | Renommer la variable locale (ex. `const env = environment();`) et borner la taille du fichier JSON importé (ex. `≤ 5 Mo`). | S |
| `QUA-05` | FAIBLE | Incohérence `max_stops`, appel `matrix()` inutile pour 1 arrêt et archivage ambigu | `config/config.example.php:30`, `public/api/index.php:585`, `OptimizationService.php:46, 73-81`, `LieuxRepository.php:10, 74-77` | Déduit | `app.max_stops` (25) diverge de `optimizer.max_stops` (50) ; `OptimizationService` appelle le fournisseur externe `matrix()` même pour 1 seul arrêt ; `places.archive` met `favori = 0` sans exclure de `LieuxRepository::list()`. | Aligner la configuration `max_stops`, court-circuiter `matrix()` si `count($stops) === 1`, et clarifier le statut archivé des lieux. | S |
| `QUA-06` | FAIBLE | Contraintes SQL vs contrôles PHP (`affectations.tournee_type_id`, index `evenements`) | `database/migrations/001_init.sql:137-138, 228-230` | Déduit | L’interdiction de supprimer une tournée type affectée repose uniquement sur PHP (`ON DELETE CASCADE` en base) ; `evenements.arret_id` n’est pas indexé. | Ajouter un index sur `evenements(arret_id)` et envisager `ON DELETE RESTRICT` pour les tournées types non ponctuelles. | S |
| `QUA-07` | FAIBLE | Accessibilité : contraste sur verre, `outline: none` et piège de focus | `public/assets/css/liquid-glass.css:15, 30, 1549, 2761, 3401, 3554, 4363, 5555`, `public/assets/js/install.js:146-215`, `ui/keyboard.js:3` | Déduit | `--lg-vert` (`4,35:1` sur blanc, encore moins sur carte/verre) et `--lg-ink-soft` passent sous WCAG AA ; 6 règles retirent `outline` sans `:focus-visible` ; le guide d’installation omet `trapFocus()`. | Renforcer le contraste du texte sur verre, rétablir `:focus-visible`, appeler `trapFocus()` dans `install.js` et ajouter les conteneurs bureau à `ui/keyboard.js`. | M |

---

### Axe 4 — Performance, PWA et exploitation (`PERF`)

| ID | Gravité | Titre | Preuve (fichier:ligne) | Confirmé / Déduit | Impact concret | Correction proposée | Effort |
|---|---|---|---|---|---|---|---|
| `PERF-01` | MOYENNE | Alertes de mise à jour PWA et bandeau hors ligne masqués côté bureau | `public/assets/css/liquid-glass.css:37-49`, `public/assets/js/pwa.js:107-116` | Déduit | `#island-root` et `#offline-banner` sont en `display: none !important` sous `body.role-bureau` et `body.lg-auth` : les admins/dispatchers ne reçoivent jamais la bannière de mise à jour PWA ni l’indicateur hors ligne. | Afficher un bandeau/toast dédié dans le shell bureau (`lg-panel` ou `lg-toast`) lorsque `pwa.js` signale une mise à jour ou un passage hors ligne. | S |
| `PERF-02` | MOYENNE | Poids du premier chargement (~1,97 Mo / 123 fichiers) et loader bloquant de 2,3 s | `public/sw.js:15-136`, `public/index.php:60-72`, `public/assets/js/loader.js:4-5, 93-96` | Déduit | Chaque utilisateur télécharge ~1,44 Mo de JS + 459 Ko de CSS non minifiés (un chauffeur mobile charge 230 KiB de `liquid-glass.css` inutiles) et subit un délai fixe minimum de 2,3 s (`MIN_DURATION` 2 000 ms + `EXIT_DURATION` 300 ms). | Réduire/supprimer `MIN_DURATION` dès que l’app est prête, charger les CSS/écrans bureau vs chauffeur à la demande et activer `mod_deflate`/Brotli sur IONOS. | M |
| `PERF-03` | MOYENNE | Requêtes SQL N+1 et index manquants pour la purge | `public/api/business.php:438-445, 742-760, 776-777`, `scripts/purge.php:62, 72, 84`, `001_init.sql:64-65, 236` | Déduit | `tourtypes.list` exécute `1+2N` requêtes et `tours.today` `1+3N` ; `purge.php` déclenche des full scans sur `arrets/tournees` (`COALESCE`), `evenements(recu_le)` et `tentatives_connexion(cree_le)`. | Charger les lieux en 1 requête `IN (...)` batchée comme dans `live.today`, et ajouter des index sur `evenements(recu_le)` et `tentatives_connexion(cree_le)`. | M |
| `PERF-04` | MOYENNE | Accumulation potentielle de fichiers `FileCache` et journaux sur IONOS | `src/Support/FileCache.php:31-34`, `scripts/purge.php` | Déduit | `FileCache` ne supprime les fichiers expirés qu’à la lecture et `scripts/purge.php` ne nettoie ni `storage/cache/`, ni `storage/ratelimit/`, ni `storage/logs/`. Risque d’atteindre la limite d’inodes IONOS mutualisé. | Étendre `scripts/purge.php` pour purger les caches expirés, fichiers `rate-limit` obsolètes et logs > 30 jours. | S |
| `PERF-05` | MOYENNE | Fiabilité des mises à jour PWA sur iOS Safari | `public/assets/js/pwa.js:48-87, 148-151` | Déduit | `setTimeout(reloadOnce, 250)` peut recharger avant la fin du `SKIP_WAITING` sur iOS ; aucun `registration.update()` sur `visibilitychange` ; `clearAllAndReload()` oublie de supprimer les bases IndexedDB. | Attendre `navigator.serviceWorker.controllerchange` (avec repli > 1 s), déclencher `registration.update()` au retour au premier plan et nettoyer IndexedDB sur réinitialisation explicite. | M |
| `PERF-06` | MOYENNE | Exploitation IONOS : pas de sauvegarde MySQL automatisée, rollback SQL et OSRM démo | `docs/DEPLOIEMENT-IONOS.md:64-86`, `src/Services/OsrmClient.php:112`, `002_lieux_contact.sql:22` | Déduit | Sauvegarde uniquement manuelle ; aucune procédure de rollback documentée pour les migrations destructives (`002` tronque `nom`) ; routage de secours dépendant du serveur de démo public `router.project-osrm.org` (sans SLA). | Ajouter un script/cron de dump MySQL chiffré/compressé hors `public/`, documenter un plan de reprise et prévoir une instance OSRM dédiée ou un second fournisseur en production. | M |
| `PERF-07` | FAIBLE | Ressources `debug.css` et `ui/debug.js` préchargées en production par le Service Worker | `public/sw.js:36, 118` | Déduit | Précache systématique de fichiers réservés à `app.env === 'dev'`. | Exclure `debug.css` et `ui/debug.js` de `SHELL_ASSETS` en production (ou ne pas les précharger dans le SW). | S |

---

## 4. Analyse détaillée des constats CRITIQUES et ÉLEVÉS

### `SEC-01` [CRITIQUE] — Fail-open d’authentification si MySQL est injoignable

- **Comment ça pourrait être exploité** :
  1. Lors d’un redémarrage MySQL, d’un dépassement de connexions simultanées sur l’hébergement mutualisé IONOS ou d’une erreur passagère de configuration, `Database::get()` lève une `RuntimeException`.
  2. `$buildAuth()` (`public/api/index.php:148-152`) intercepte l’exception et retourne `null`, comme si l’application tournait en mode V1.1 sans base de données.
  3. Le bloc de garde (`public/api/index.php:1074-1076`) teste `if ($auth !== null)` et ignore alors toute vérification de session, de rôle et de CSRF.
  4. Un script externe qui forge `Origin: https://domaine`, `Content-Type: application/json` et `X-Requested-With: PrimeLogistics` passe `OriginGuard` et peut consommer gratuitement les API payantes ou limitées côté serveur (`scan_address` → Gemini Vision, `parse-addresses`/`summary` → Gemini/Groq, `optimize`/`predict`/`route` → TomTom/OSRM) ou utiliser `import`/`export`.
- **Correction** (`public/api/index.php:144-159`) : ne retourner `null` que si `db.name` est explicitement vide ; sur toute panne MySQL quand `db.name !== ''`, journaliser l’erreur et répondre HTTP `503`.

```php
$buildAuth = static function (): ?AuthService {
    if ((string) Config::get('db.name', '') === '') {
        return null; // Mode V1.1 sans compte uniquement si aucune base n'est configurée.
    }
    try {
        $pdo = Database::get(Config::all());
    } catch (RuntimeException $e) {
        Logger::error('Connexion MySQL indisponible pour auth', ['error' => $e->getMessage()]);
        Response::error('DATABASE_UNAVAILABLE', 'Service temporairement indisponible.', 503);
    }
    return new AuthService($pdo, new LoginThrottle($pdo), (string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
};
```

### `SEC-02` [ÉLEVÉE] — Bombe zip `.xlsx` sans borne de taille décompressée

- **Comment ça pourrait être exploité** :
  1. Un utilisateur authentifié (ou non authentifié en cas de `SEC-01`) prépare un fichier `.xlsx` légitime en apparence de moins de 2 Mo (sous `ScheduleFileService::MAX_BYTES`).
  2. À l’intérieur de l’archive ZIP, `xl/sharedStrings.xml` ou `xl/worksheets/sheet1.xml` contient des données hautement répétitives compressées (ex. 500 Mo décompressés).
  3. `ScheduleFileService::readXlsx()` (`src/Services/ScheduleFileService.php:156`) et `readSharedStrings()` (`:198`) appellent `$zip->getFromName()` sans contrôler la taille décompressée, et ne vérifient `MAX_ROWS` qu’après construction complète du XML en mémoire.
  4. Quelques requêtes parallèles sur `import` saturent la `memory_limit` PHP du mutualisé IONOS et provoquent un déni de service.
- **Correction** (`src/Services/ScheduleFileService.php`) : contrôler `$stat = $zip->statName($entry)` avant toute lecture, rejeter si `$stat['size'] > 10 * 1024 * 1024`, et interrompre l’itération des lignes dès `count($rows) > self::MAX_ROWS + 5`.

```php
private function readZipEntryBounded(ZipArchive $zip, string $name, int $maxBytes = 10485760): ?string
{
    $stat = $zip->statName($name);
    if (!is_array($stat)) {
        return null;
    }
    if ((int) ($stat['size'] ?? 0) > $maxBytes) {
        throw new \RuntimeException('Contenu Excel trop volumineux après décompression.');
    }
    $content = $zip->getFromName($name);
    return is_string($content) && strlen($content) <= $maxBytes ? $content : null;
}
```

### `SEC-03` [ÉLEVÉE] — Cookie `pl_session` sans flag `Secure` derrière proxy/tunnel HTTPS

- **Comment ça pourrait être exploité** :
  1. Comme documenté dans `public/.htaccess:6-11`, derrière Cloudflare (ou un reverse proxy mutualisé IONOS), la connexion entre Apache et le proxy peut être en HTTP interne (`$_SERVER['HTTPS']` vide).
  2. `AuthService::optionsCookie()` (`src/Services/AuthService.php:264-265`) ne teste que `$_SERVER['HTTPS']` : `$secure` vaut donc `false`.
  3. Le cookie longue durée `pl_session` (30 jours) est posé sans attribut `Secure` dans le navigateur du chauffeur ou du bureau.
  4. Si un utilisateur ouvre un lien HTTP non chiffré sur le même domaine (réseau Wi-Fi public avant redirection, hotspot), le cookie `pl_session` est transmis en clair sur le réseau et peut être intercepté. Par ailleurs, `retirerCookie()` (`:290`) force `secure => false`, ce qui empêche la suppression propre si le cookie était `Secure`.
- **Correction** (`src/Services/AuthService.php:259-294`) : détecter `HTTPS`, `HTTP_X_FORWARDED_PROTO === 'https'` ou `HTTP_CF_VISITOR` (quand `REMOTE_ADDR` est proxy local/Cloudflare ou en `app.env === 'prod'`), et réutiliser `optionsCookie()` dans `retirerCookie()`.

```php
$isLocal = in_array($_SERVER['HTTP_HOST'] ?? '', ['127.0.0.1', 'localhost'], true);
$forwardedHttps = strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https'
    || str_contains((string) ($_SERVER['HTTP_CF_VISITOR'] ?? ''), '"https"');
$secure = !$isLocal && ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || $forwardedHttps);
```

### `SEC-04` [ÉLEVÉE] — Défaut permissif (fail-open) dans `Roles::permis()`

- **Comment ça pourrait être exploité** :
  1. `Roles::permis()` (`src/Security/Roles.php:84-87`) retourne `true` lorsque l’action n’est pas trouvée dans `Roles::ACTIONS`.
  2. Lors d’une prochaine évolution (ajout d’une nouvelle route sensible d’administration ou de gestion dans `business.php` ou `index.php`), un simple oubli d’inscription dans `Roles::ACTIONS` n’entraîne ni erreur ni refus en test.
  3. N’importe quel utilisateur authentifié avec le rôle minimal (`chauffeur`) peut immédiatement appeler cette nouvelle route d’administration ou d’encadrement.
- **Correction** (`src/Security/Roles.php:17-90`) : lister explicitement les actions de `public/api/index.php` dans `Roles::ACTIONS` et retourner `false` par défaut.

```php
public static function permis(string $action, string $role): bool
{
    $roles = self::ACTIONS[$action] ?? null;
    if ($roles === null) {
        return false; // Fail-closed : toute action non déclarée est refusée.
    }
    return in_array($role, $roles, true);
}
```

### `ARC-01` [ÉLEVÉE] — Absence de transactions SQL sur les écritures multi-tables

- **Comment ça pourrait être exploité / déclenché** :
  1. Un téléphone chauffeur synchronise un lot d’événements (`tours.sync` → `SyncService::process()`).
  2. `evenements->insert()` (`SyncService.php:61`) réussit et enregistre l’UUID de l’événement en base, marquant définitivement l’événement comme traité (idempotence).
  3. L’étape suivante dans `appliquer()` (création/mise à jour de `tournees`, `arrets`, `pauses` ou `lieux`) échoue (perte de connexion MySQL, verrou ou contrainte).
  4. Comme aucune transaction PDO n’englobe `process()`, la base reste incohérente (`evenements` présent, `arrets`/`tournees` non mis à jour) et les rejeux ultérieurs du téléphone seront ignorés comme `'doublon'`. Le même risque touche `tourtypes.save` (`business.php:455-513`), `replaceLieux()` (`TourneesTypesRepository.php:60-77`) et `copySemaine()` (`AffectationsRepository.php:115-153`).
- **Correction** : envelopper chaque opération multi-tables dans une transaction PDO (`beginTransaction()` / `commit()` / `rollBack()` sur `\Throwable`).

### `QUA-01` [ÉLEVÉE] — Absence totale de tests sur `RepartitionService`, « Voir en tant que » et `sync-queue.js`

- **Comment ça pourrait être exploité / déclenché** :
  1. `RepartitionService.php` (1 486 L) et les 4 routes `repartition.*` ne figurent dans aucun fichier de `tests/`.
  2. La moindre régression sur la répartition (ex. affectation erronée d’un point hors contrainte horaire, erreur sur 1 chauffeur / 99 points, échec de `repartition.affecter`) passe inaperçue jusqu’à la mise en production.
  3. De même, aucun test ne vérifie la garde lecture seule de « Voir en tant que » (`apercu_utilisateur_id`) ni le comportement de `sync-queue.js` en reprise réseau ou changement de chauffeur : une régression silencieuse (comme les événements `refuse` supprimés sans alerte) n’est jamais détectée.
- **Correction** : ajouter un fichier `tests/RepartitionTest.php`, compléter `tests/PermissionsTest.php` avec des scénarios complets sur `auth.apercu.start/stop` et les mutations interdites en aperçu, et créer un test Playwright dédié à `sync-queue.js`.

---

## 5. Points forts

- **Requêtes SQL préparées** : `PDO::ATTR_EMULATE_PREPARES => false` (`src/Support/Database.php:36-40`), 100 % des requêtes paramétrées et listes blanches strictes sur les champs dynamiques (`ArretsRepository.php:67-84`, `TourneesRepository.php:58-75`, `UtilisateursRepository.php:67-82`).
- **Protection XSS et CSP** : création DOM par `textContent` (`public/assets/js/ui/dom.js:88-94`), 0 `eval`/`document.write`/`insertAdjacentHTML`, les 12 usages `innerHTML`/`outerHTML` ne portent que sur des SVG statiques ou des nœuds construits via `el()`, CSP sans `unsafe-inline` dans `script-src` (`src/Http/Response.php:42-55`).
- **Isolation multi-entreprise & horizontale chauffeurs** : `entreprise_id` vérifié dans les requêtes de données et `AuthService::compteVisible()` (`src/Services/AuthService.php:158-173`) ; un chauffeur ne peut ni lire ni écrire la position ou les arrêts d’un autre chauffeur (`SyncService.php:52-57`, `public/api/business.php:856-859`).
- **Gestion des médias IA et vie privée** : photos de scan contrôlées par taille et `finfo` en mémoire uniquement sans écriture disque (`src/Services/AddressScanService.php:11-48`) ; domicile chauffeur strictement local (jamais stocké en MySQL ni journalisé) ; masquage des clés sensibles dans `src/Support/Logger.php:44-56`.
- **Maîtrise des coûts tiers et outillage serveur** : compteur mensuel TomTom verrouillé par `flock` avec arrêt dur à 90 % et bascule OSRM (`src/Services/TrafficQuota.php:31-63`), plus script de pré-vol IONOS complet (`scripts/check-server.php`).
- **Qualité de syntaxe** : `php -l` passe sans erreur sur les 69 fichiers PHP de `src/` et `public/`, et `npm audit` remonte 0 vulnérabilité.

---

## 6. Plan d’action en 3 vagues

### Vague 1 — Avant la mise en production (bloquant)

| Action | Constats | Effort | Fichiers concernés |
|---|---|---|---|
| Refuser l’API en `503` si `db.name !== ''` et MySQL est indisponible | `SEC-01` | S | `public/api/index.php` |
| Borner la taille décompressée des entrées `.xlsx` + flags `LIBXML_*` | `SEC-02`, `SEC-15` | S | `src/Services/ScheduleFileService.php` |
| Poser/retirer `Secure` sur `pl_session` derrière proxy HTTPS | `SEC-03` | S | `src/Services/AuthService.php` |
| Passer `Roles::permis()` en fail-closed + déclarer les 22 actions | `SEC-04` | S | `src/Security/Roles.php` |
| Neutraliser les formules CSV (`= + - @ \t \r`) + valider `$row` dans `export` | `SEC-05`, `SEC-15` | S | `src/Services/ScheduleFileService.php`, `public/api/index.php` |
| Aligner `Permissions-Policy: camera=(self)` et compléter les blocages `.htaccess` | `SEC-07` | S | `.htaccess`, `public/.htaccess` |
| Encapsuler `SyncService::process`, `tourtypes.save`, `replaceLieux`, `copySemaine` en transaction PDO | `ARC-01` | M | `src/Services/SyncService.php`, `public/api/business.php`, `src/Repositories/TourneesTypesRepository.php`, `AffectationsRepository.php` |
| Corriger le bug TDZ `const environment = environment()` dans l’import JSON | `QUA-04` | S | `public/assets/js/backup.js` |
| Rétablir les notifications de mise à jour PWA et hors ligne en mode bureau | `PERF-01` | S | `public/assets/css/liquid-glass.css`, `public/assets/js/pwa.js` |

### Vague 2 — Dans le mois

| Action | Constats | Effort | Fichiers concernés |
|---|---|---|---|
| Purger `localStorage` et `IndexedDB` (dont file `prime-sync`) + `apercu` au `logout` | `SEC-06` | M | `public/assets/js/auth.js`, `public/assets/js/sync-queue.js`, `public/assets/js/storage.js` |
| Imposer la méthode HTTP (`GET`/`POST`), ajouter CSRF sur `auth.logout` et sortir `$marquerNonFaites` des routes `GET`/aperçu | `SEC-08`, `SEC-09` | S | `src/Http/Router.php`, `public/api/index.php`, `public/api/business.php`, `src/Security/Roles.php` |
| Durcir `CF-Connecting-IP`, `LoginThrottle`, rotation/durée absolue des sessions et profondeur multi-tenant | `SEC-10`, `SEC-11`, `SEC-13` | M | `src/Http/Request.php`, `src/Security/LoginThrottle.php`, `src/Services/AuthService.php`, `src/Repositories/*.php` |
| Compléter `scripts/purge.php` (`tournees.derniere_*`, `evenements`, `storage/cache/`, `logs/`) + index SQL | `SEC-12`, `PERF-03`, `PERF-04` | M | `scripts/purge.php`, nouvelle migration `006_*.sql` |
| Ajouter les tests critiques (`RepartitionService`, `apercu`, `sync-queue.js`, minuit) | `QUA-01` | M | `tests/RepartitionTest.php`, `tests/PermissionsTest.php`, `tests/` |
| Corriger traversée de minuit / DST et alerte/backoff sur événements `refuse` | `QUA-02`, `QUA-03` | S | `src/Services/TimeWindowPlanner.php`, `public/api/business.php`, `public/assets/js/sync-queue.js` |
| Corriger les N+1 SQL (`tourtypes.list`, `tours.today`), mise à jour PWA iOS et sauvegarde MySQL IONOS | `PERF-03`, `PERF-05`, `PERF-06` | M | `public/api/business.php`, `public/assets/js/pwa.js`, `scripts/`, `docs/DEPLOIEMENT-IONOS.md` |

### Vague 3 — Plus tard

| Action | Constats | Effort | Fichiers concernés |
|---|---|---|---|
| Découper `public/api/index.php` et `business.php` en middlewares + contrôleurs par domaine | `ARC-02` | L | `public/api/*.php`, `src/Http/`, `src/Controllers/` |
| Scinder `liquid-glass.css` par écran, nettoyer `phase7bis.css` et charger le CSS par rôle | `ARC-03`, `PERF-02`, `PERF-07` | L | `public/assets/css/`, `public/index.php`, `public/sw.js` |
| Supprimer les 5 cycles JS, décomposer `tourtype.js`/`settings.js`/`repartition.js`, unifier modales/formatters | `ARC-04`, `ARC-05` | L | `public/assets/js/` |
| Réduire la durée forcée du loader (`loader.js`) | `PERF-02` | S | `public/assets/js/loader.js` |
| Améliorer l’accessibilité (contraste verre, `:focus-visible`, `trapFocus` dans `install.js`) | `QUA-07` | M | `public/assets/css/liquid-glass.css`, `public/assets/js/install.js`, `ui/keyboard.js` |
| Aligner `max_stops` / `matrix()` 1 arrêt / contraintes DB et actualiser docs (`README`, `CHANGELOG`, `ARCHITECTURE`) | `ARC-06`, `ARC-07`, `QUA-05`, `QUA-06` | M | `config/`, `OptimizationService.php`, `README.md`, `CHANGELOG.md`, `docs/` |

---

## 7. Annexes

### Annexe A — Inventaire complet des 52 actions de l’API

*Note globale : aucune route ne vérifie la méthode HTTP (`Router.php:28-37`). Hors `ping`, toutes passent par `OriginGuard` (`public/api/index.php:1063-1070`) et `RateLimiter` (`index.php:1109-1124`, défaut `10/min`).*

#### A.1 `public/api/index.php` (23 routes)

| Action | Ligne | Auth | Dans `Roles::ACTIONS` ? | Rôle exigé | CSRF | Limite / min |
|---|---:|---|---|---|---|---:|
| `ping` | 139 | Non | Non | Public | Non | Aucune |
| `auth.login` | 165 | Non | Non | Public | Non | 20 (+ LoginThrottle 5/15m) |
| `auth.logout` | 191 | Oui (handler `:193`) | Non | Tous | **Non** (manquant) | 10 |
| `auth.me` | 202 | Oui (ou mode sans BDD) | Non | Tous | Non | 60 |
| `auth.apercu.comptes` | 217 | Oui | Non | `admin, dispatcher` (`:224`) | Non | 10 |
| `auth.apercu.start` | 231 | Oui | Non | `admin, dispatcher` (`AuthService:148`) | Oui | 10 |
| `auth.apercu.stop` | 254 | Oui | Non | Tous (`défaut true`) | Oui | 10 |
| `auth.password` | 272 | Oui | Non | Tous (`défaut true`) | Oui | 10 |
| `geocode` | 298 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |
| `reverse-geocode` | 352 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |
| `autocomplete` | 387 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 30 |
| `search_addresses` | 433 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 30 |
| `resolve_address` | 483 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 20 |
| `scan_address` | 534 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |
| `optimize` | 567 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |
| `predict` | 736 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |
| `route` | 804 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 20 |
| `route.legs` | 885 | Oui* (fail-open BDD) | Oui (`Roles:38`) | `TOUS` | Non | 60 |
| `parse-addresses` | 937 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |
| `import` | 952 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |
| `model` | 982 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |
| `export` | 997 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |
| `summary` | 1030 | Oui* (fail-open BDD) | Non | Tous (`défaut true`) | Non | 10 |

*\*Auth sautée si `db.name === ''` OU si `Database::get()` échoue (`SEC-01`).*

#### A.2 `public/api/business.php` (29 routes — toutes dans `Roles::ACTIONS` + `$sessionOuRefusee`)

| Action | Ligne | Rôle (`Roles.php` + handler) | CSRF (`ECRITURE`) | Limite / min |
|---|---:|---|---|---:|
| `places.list` | 109 | `ENCADREMENT` | Non | 10 |
| `places.save` | 115 | `ENCADREMENT` | Oui | 10 |
| `places.archive` | 148 | `ENCADREMENT` | Oui | 10 |
| `migration.import_device` | 168 | `ENCADREMENT` | Oui | 10 |
| `tourtypes.list` | 434 | `ENCADREMENT` | Non | 10 |
| `tourtypes.stats` | 449 | `ENCADREMENT` | Non | 60 |
| `tourtypes.save` | 455 | `ENCADREMENT` | Oui | 10 |
| `tourtypes.move_places` | 515 | `ENCADREMENT` | Oui | 10 |
| `tourtypes.delete` | 567 | `ENCADREMENT` | Oui | 10 |
| `planning.week` | 601 | `ENCADREMENT` | **Non** (mute via `$marquerNonFaites` `:603`) | 10 |
| `planning.assign` | 636 | `ENCADREMENT` | Oui | 10 |
| `planning.unassign` | 672 | `ENCADREMENT` | Oui | 10 |
| `planning.copy_previous_week` | 718 | `ENCADREMENT` | Oui | 10 |
| `tours.today` | 731 | `TOUS` | **Non** (mute via `$marquerNonFaites` `:733`) | 10 |
| `planning.mine` | 765 | `['chauffeur']` | Non | 10 |
| `tours.sync` | 798 | `TOUS` | Oui | 10 |
| `tours.position` | 832 | `TOUS` | Oui | 10 |
| `live.today` | 876 | `ENCADREMENT` | Non | 30 |
| `history.list` | 1069 | `TOUS` | Non | 10 |
| `users.list` | 1157 | `['admin']` | Non | 10 |
| `users.create` | 1173 | `['admin']` | Oui | 10 |
| `users.update` | 1201 | `['admin']` | Oui | 10 |
| `users.reset_password` | 1245 | `['admin']` | Oui | 10 |
| `users.deactivate` | 1264 | `['admin']` | Oui | 10 |
| `settings.company.save` | 1287 | `ENCADREMENT` | Oui | 10 |
| `repartition.disponibles` | 1333 | `ENCADREMENT` | Oui | 10 |
| `repartition.calculer` | 1372 | `ENCADREMENT` | Oui | 10 |
| `repartition.evaluer` | 1463 | `ENCADREMENT` | Oui | 10 |
| `repartition.affecter` | 1536 | `ENCADREMENT` | Oui | 5 |

### Annexe B — Inventaire complet des `innerHTML` / `outerHTML` dans `public/assets/js/`

*(0 occurrence de `insertAdjacentHTML`, `document.write`, `eval(`, `new Function`)*

| Fichier:ligne | Usage | Source des données & sûreté |
|---|---|---|
| `public/assets/js/chauffeur-lg.js:61` | `span.innerHTML = html;` | Helper `svgNode()`, constantes SVG statiques uniquement (sûr) |
| `public/assets/js/chauffeur-lg.js:530` | `ic.innerHTML = ICONES[cle].svg;` | Dictionnaire d’icônes SVG statiques (sûr) |
| `public/assets/js/liquid-glass.js:202` | `ic.innerHTML = GLYPHES[destination.cle];` | Dictionnaire d’icônes SVG statiques (sûr) |
| `public/assets/js/voir-en-tant-que.js:22` | `span.innerHTML = svg;` | Constantes SVG statiques lignes 16-18 (sûr) |
| `public/assets/js/screens/equipe.js:22` | `gabarit.innerHTML = markup.trim();` | Helper `svgDe()`, constantes SVG statiques lignes 26-29 (sûr) |
| `public/assets/js/screens/repartition.js:576` | `pastille.innerHTML = ICONE_COCHE_ETAPE;` | Constante SVG statique (sûr) |
| `public/assets/js/screens/repartition.js:632` | `span.innerHTML = svg;` | Constantes SVG statiques lignes 619-622 (sûr) |
| `public/assets/js/screens/repartition.js:1365` | `ic.innerHTML = svg;` | Constante SVG statique (sûr) |
| `public/assets/js/screens/repartition.js:1451` | `chev.innerHTML = ICONE_CHEVRON;` | Constante SVG statique (sûr) |
| `public/assets/js/screens/settings.js:1443` | `gabarit.innerHTML = markup.trim();` | Helper `svgReglage()`, constantes SVG statiques lignes 1447-1455 (sûr) |
| `public/assets/js/live-direct.js:363` | `html: wrap.outerHTML` | Nœud `wrap` construit par `el()` via `textContent` puis passé à `L.divIcon` (sûr) |
| `public/assets/js/map.js:319, 329, 334, 344, 377, 399, 522, 936` | `html: node.outerHTML` / `preview.outerHTML` | Nœuds construits par `el()` via `textContent` puis passés à `L.divIcon` (sûr) |

### Annexe C — Versions des dépendances

- **PHP** : 8.3 natif, **aucun** `composer.json` / `composer.lock` / dépendance `vendor/` PHP.
- **Leaflet** (`public/assets/vendor/leaflet/leaflet.js:2`) : **1.9.4** (dernière branche 1.x stable, sans CVE critique connue).
- **QR Code Generator** (`public/assets/vendor/qrcode/qrcode.js:1-15`) : bibliothèque autonome Kazuhiko Arase (`qrcode-generator`, licence MIT 2009, pur JS client sans appel réseau).
- **Outillage de test uniquement (`package.json`)** : `"playwright": "1.65.1"` en `devDependencies` (non embarqué dans `public/`). `npm audit` : **0 vulnérabilité**.

### Annexe D — Commandes lancées pendant l’audit

- `git status`, `git log --oneline -15`, `git branch -a`, `git rev-list --left-right --count ...`
- `git log --all --stat -- config/config.php .env ...` et recherche de motifs de secrets (`AIza...`, `gsk_...`, clés privées, `Bearer ...`) dans l’historique Git
- `php -l` sur l’ensemble des fichiers `*.php` de `src/` et `public/` (`69` fichiers vérifiés, `0` erreur)
- `npm audit --omit=dev` et `npm audit` (`0` vulnérabilité)
- Comptage exact des lignes et tailles via PowerShell (`[System.IO.File]::ReadAllLines`) sur les fichiers source hors `vendor/`, `node_modules/`, `storage/`, `tests/output/`, `.git/`
