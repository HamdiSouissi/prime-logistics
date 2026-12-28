# Journal de bord

## V1.2 M4f — dépôt unique sur la carte (2026-12-03)

**Objectif :** correctif de recette ciblé — le dépôt du téléphone ne doit plus apparaître sur « Tournée prête » / « Tournée en cours » quand le calcul a utilisé un autre dépôt ; spec alignée. Commit « V1.2 M4f — dépôt unique sur la carte, spec alignée », aucun push.

**Réalisé :**
- `docs/SPEC-V1.2.md` : bullet du sous-titre « Nouveautés V1.2 : compte, équipe, planning » retiré (déjà supprimé à l'écran en M4e).
- `map.js` : le dépôt dessiné vient uniquement de la tournée chargée (`archiveTour.depot`, `liveTour.depot`, `tour.depot`) ; `state.depot` (téléphone) ne sert que sans tournée, sur l'Accueil. `lastDepotPoint` expose le point réel à `cartePourTest()` ; cadrage inchangé (dépôt + tous les arrêts, marge basse 70 % + bord du marqueur).
- `tests/v12-home.test.mjs` : scénario `depot-unique-tournee` — dépôt téléphone (Perrache) ≠ dépôt entreprise (Terreaux), 1 marqueur dépôt, 12 arrêts, coordonnées du dépôt d'entreprise ; capture `tournee-prete-depot-unique-390x844.png` avec tuiles réelles.

**Tests exécutés :** V12-HOME 118 ✓ (0 échec), tuiles réelles pour la capture ; les autres suites ne touchent pas ce code.

## V1.2 M4e — retouches de recette (2026-12-03)

## V1.2 M4e — retouches de recette (2026-12-03)

**Objectif :** quatre retouches de recette M4c/M4d (réglages, carte, fin de tournée, docs) — commit « V1.2 M4e — retouches de recette », aucun push.

**Réalisé :**
- **Réglages** (tous rôles) : sous-titre « Nouveautés V1.2 : compte, équipe, planning » supprimé (le mode sans compte garde le sous-titre V1.1) ; « Exporter l'historique · CSV / Excel » n'est plus un bouton fixe en bas du panneau mais une ligne du groupe DONNÉES, sous « Données et géolocalisation » (icône téléchargement à gauche, chevron à droite) — plus de pied fixe qui recouvre la section DÉPÔT.
- **Carte « Tournée prête » / « Tournée en cours »** : `planTour` attache à la tournée le dépôt réellement utilisé par le calcul (entreprise ou téléphone) ; `renderMap` le dessine et l'inclut dans `lastBounds` avec tous les arrêts, même s'il diffère du dépôt des Réglages. `fitBounds` avec marge basse = panneau visible (70 %) + bord du marqueur, bornée à la carte, marqueur dépôt (maison noire) visible.
- **Fin de tournée** : la ligne « Fin réelle … · prévue … » et la pastille d'écart sont regroupées dans une carte blanche ; quand des créneaux créent de l'attente, une ligne grise 13 px « dont 1 h 13 d'attente (créneau) » s'affiche sous l'heure (total des `wait_min` des arrivées, aucune ligne si zéro).
- **RGPD / déploiement / docs** : texte de l'écran marqué « Texte en attente de validation » ; note de déploiement ajoutée (cron `scripts/purge.php` quotidien, effacement des positions > 12 mois) ; doublon de titre V1.1.1 C retiré ; ETAT/TESTS mis à jour.
- **Suites** : `v12-home` mocke `planning.week` dans le scénario d'encadrement (sans session, 401 → Connexion) et réduit les animations pour des captures stables ; `v12-equipe` vérifie l'absence de sous-titre, la ligne d'export dans DONNÉES et l'absence de pied fixe (69 contrôles).
- **Captures refaites** : `reglages-admin-390x844.png`, `tournee-prete-reel-optimize-390x844.png`, `planning-reel-390x844.png` (390 × 844, capsule masquée, `#app-loader` disparu) ; les autres captures d'accueil ont été régénérées par `v12-home`. Pour les cartes, tuiles réelles CARTO/OSM : `installerTuilesLocales` laisse passer les requêtes avec `PRIME_TILES_REELS=1`, le stub gris restant le défaut des suites.

**Tests exécutés :** PHP — PwaTest 110 ✓, TimeWindow 46 ✓, Purge 8 ✓, ImportExport 19 ✓, AddressRecognition 32 ✓, SearchScan 34 ✓, AiService 18 ✓, Autocomplete 15 ✓, TspSolver ✓, Traffic 29 ✓, Auth 25 ✓, Permissions 113 ✓, Sync 19 ✓, Migrate 16 ✓, ApiIntegration 22 ✓. Node — V12-HOME 112 ✓, V12-PLANNING 53 ✓, V12-EQUIPE 69 ✓ (v12-auth 70 inchangée).

## V1.2 M4d — Correctifs de recette (2026-12-02)

**Objectif :** recette M4c-correctifs + M4d par Hamdi (8 points), commit « V1.2 M4d — correctifs de recette » (`e967313`).

**Réalisé :**
- **Créneaux** (bug prioritaire) : `predictCandidate` (OptimizationService) réordonnait arrêts et durées mais pas les créneaux — PredictionService les relisait par position et l'attente du créneau finissait au départ sans être affichée. Les fenêtres sont maintenant passées à `predict()` dans l'ordre du plan, et `arrivalDetail` récupère `wait_min`/`late_min`/`window_ok` depuis la prévision (plus de recalcul local qui perdait l'attente). Écran : l'attente s'affiche sur l'arrêt à créneau (« Magasin · attente 1 h 13 », gris 13 px), les tronçons sont préfixés « trajet X min », le choix de l'ordre conserve la fin la plus tôt.
- **TimeWindowTest** : `TimeWindowFakeHttp` (OSRM haversine/47 km/h déterministe, TomTom en échec) et cas 13 « créneau déplacé » avec dépôt Gerland et coordonnées réelles (Bellecour/Bouchut/Garibaldi, créneau 07:00–10:00) — 46 assertions, fin 07:24, attente 89 min sur le bon arrêt.
- **Honnêteté OSRM** : le scénario réel de `v12-home` utilise OSRM public (`router.project-osrm.org`, joignable, avec repli stub local sur le port 5059) — capture refaite `tournee-prete-reel-optimize-390x844.png` (départ 05:00, premier arrêt ~05:09 = départ + trajet 10 min, attente 1 h 13 sur Garibaldi, fin ~07:32, tracé routier réel).
- **Base de test** : `home-fixture.php` déplace le dépôt à Gerland (45.7350, 4.8420) ; la carte du planning réel est centrée sur le dépôt.
- **RGPD** : `docs/RGPD.md` réécrit avec les moments exacts d'enregistrement de la position (d'après `SyncService` : départ, arrivée, fin sur place, échec, pause, reprise, réorganiser, point ajouté, fin de tournée) ; purge serveur réelle via `scripts/purge.php` (CLI : positions > 12 mois mises à NULL, position retirée du JSON des événements anciens, sessions expirées et tentatives > 30 jours supprimées) + `tests/PurgeTest.php` (8 assertions, base dédiée). Écran RGPD restructuré (« Ce qui est enregistré / Qui le voit / Combien de temps / Ce qui n'est jamais conservé »).
- **Feuille « Nouveau compte »** : étiquettes visibles « Nom » / « E-mail » (style écran Connexion), mot de passe temporaire en police monospace système sans caractères ambigus (0 O o 1 l I déjà exclus), pied « Terminé » (noir, actif) après création qui ferme la feuille et recharge la liste.
- **Réglages** : ligne « Importer les données de ce téléphone » masquée jusqu'à M6 (plus de ligne inactive avec chevron).
- **Planning** : journée passée sans affectation → « Aucune tournée » (gris 13 px) sous la légende, sans groupe cliquable.
- Ajustements de suites aux nouveaux comportements : `v12-planning` (index du groupe du jour recalculé — les jours passés vides n'ont plus de groupe), `v12-equipe` (sélecteurs `auth-field__input`, attentes RGPD mot à mot, contrôles « Terminé »).

**Tests exécutés dans la session de développement :** PHP — PwaTest 110 ✓, TimeWindow 46 ✓, Purge 8 ✓, ImportExport 19 ✓, AddressRecognition 32 ✓, SearchScan 34 ✓, AiService 18 ✓, Autocomplete 15 ✓, TspSolver ✓, Traffic 29 ✓, Auth 25 ✓, Permissions 113 ✓, Sync 19 ✓, Migrate 16 ✓, ApiIntegration 22 ✓. Node — v12-home 112 ✓, v12-auth 70 ✓, v12-planning 53 ✓, v12-equipe 66 ✓, v11-journey ✓, v11-import ✓.

## V1.2 M4 — Écrans (2026-12-02)

**Objectif :** M4a→M4d de la spec (« M4 — Écrans ») : écrans de connexion, accueil chauffeur, planning/affectation, équipe, réglages et RGPD.

**Réalisé (un commit par lot, aucun push) :**
- **M4a** (`2eea361`) : écrans Connexion (CSRF, message « E-mail ou mot de passe incorrect. », limitation) et mot de passe (« Nouveau mot de passe », champs `#password-new`/`#password-confirm`, minimum 10 caractères, confirmation), expiration de session 401 → retour à la connexion ; `tests/v12-auth.test.mjs`, serveur sans base `tests/support/config-sans-db.php`.
- **M4b** (`54edd5f`, correctifs `f50ae8f`) : accueil chauffeur « AUJOURD'HUI », `affectations.js`, `chargerTourtypesEntreprise()`, contrat optimize réel vérifié dans `v12-home` ; corrections A1–A4, B5–B6, C2–C4.
- **M4c** (`aed8a12`, correctifs `ab04a11`) : écrans Planning et Affectation (`planning-actions.js`, `screens/planning.js`, `screens/affectation.js`) ; tournée prête réelle (heures calculées depuis les durées + géométrie, exécution avec vrai optimize), carte « dépôt seul » centrée sur le dépôt, capsule d'installation masquée dans les captures, jours passés en lecture seule (client + serveur PAST_DATE 400) ; bandeaux de conflit exacts, copie de semaine « 3 affectations copiées · 2 déjà affectées » ; `tests/v12-planning.test.mjs`. Tuiles de fond de carte remplacées par un PNG gris local dans toutes les suites Playwright (`tests/support/tiles.mjs`) — le CDN CARTO était instable et bloquait le chargement.
- **M4d** (`f664b48`) : écran Équipe (liste avec initiales, badge « Désactivé », feuille compte : rôle segmenté, création avec mot de passe temporaire affiché une fois, réinitialisation, désactivation avec confirmation, copie du mot de passe) ; Réglages enrichis (Compte, Synchronisation « À jour · HH:MM », Équipe admin, Données, durées magasin/boutique enregistrées) ; écran « Données et géolocalisation » (`docs/RGPD.md`) ; `tests/v12-equipe.test.mjs` dont scénario réel : admin crée Nina P. → première connexion → changement de mot de passe → accueil → re-déconnexion → reconnexion → visible côté admin.

**Décisions « À valider par Hamdi » (M4) :** titre « Nouveau mot de passe » (différent de « Choisissez votre mot de passe » dans la spec) ; captures avec fond de carte uni (tuiles grises locales, pas le CDN CARTO) ; les journées passées sans affectation n'affichent plus de groupe vide ; « Importer les données de ce téléphone » masquée jusqu'à M6.

## V1.2 M2b — Durcissement des sessions (2026-12-02)

**Objectif :** corrections demandées par le testeur (Claude) avant M3.

**Réalisé :**
- Cookie persistant : échéance navigateur = 30 jours (plus un cookie de session navigateur) — la PWA iPhone ne perd plus la session à la fermeture ; le cookie est re-datiné à chaque session valide résolue, au maximum une fois par heure (le déclencheur est l'ancienneté de `derniere_activite`, la base reste l'autorité avec l'expiration).
- Mot de passe temporaire bloquant : avec `doit_changer_mdp = 1`, la garde refuse toute action sauf `auth.me`, `auth.password` et `auth.logout` avec 403 `PASSWORD_CHANGE_REQUIRED` « Choisissez votre mot de passe pour continuer. »
- Changement de mot de passe : toutes les autres sessions de l'utilisateur sont supprimées, la session courante survit ; `SessionsRepository::deleteAllForUser(utilisateurId, ?exceptHash)` servira aussi à `users.reset_password` et `users.deactivate` (là, sans exception).
- Hygiène des commits : plus de captures `docs/preuves/` dans un commit de lot, sauf si le lot modifie un écran ; les captures V1.2 se font en M9.

**Tests exécutés dans la session de développement :** `AuthTest.php` **25 ✓** (dont : cookie ≈ 30,0 jours, optimize avec mot de passe temporaire 403 PASSWORD_CHANGE_REQUIRED, auth.me 200, CSRF manquant 403, changement avec CSRF 200, session courante valide, autre session 401) ; `MigrateTest` 16 ✓, `PwaTest` 110 ✓, `TrafficTest` 29 ✓, `ApiIntegrationTest` 22 ✓.

## V1.2 M2 — Connexion, sessions, sécurité (2026-12-02)

## V1.2 M2 — Connexion, sessions, sécurité (2026-12-02)

**Objectif :** comptes obligatoires dès que la base est configurée, sessions glissantes, CSRF, limitation des tentatives, droits côté serveur.

**Réalisé :**
- `src/Services/AuthService.php` : connexion (`password_hash`/`password_verify`/`password_needs_rehash`, minimum 10 caractères), sessions (jeton aléatoire 32 octets dans le cookie `pl_session` — `HttpOnly`, `Secure` hors localhost, `SameSite=Lax`, `Path=/` —, seul son hash SHA-256 en base, 30 jours glissants à chaque requête, nouveau jeton à chaque connexion), déconnexion = suppression en base, changement de mot de passe (vérifie l'actuel, met `doit_changer_mdp` à 0).
- CSRF : jeton dérivé du jeton de session (seul le serveur peut le recalculer), renvoyé par `auth.me`, exigé dans l'en-tête `X-CSRF-Token` pour toute action qui écrit (`auth.password`, actions M3 à venir) — `hash_equals` + 403 sinon.
- `src/Security/LoginThrottle.php` : 5 échecs par e-mail OU par IP en 15 minutes → « Trop de tentatives. Réessayez dans 15 minutes. » ; chaque tentative journalisée dans `tentatives_connexion` (jamais le mot de passe).
- Actions API : `auth.login`, `auth.logout`, `auth.me` (utilisateur, rôle, entreprise, réglages, jeton CSRF), `auth.password`. Garde globale : dès que le bloc `db` existe, toute action sauf `ping` et `auth.login` exige une session valide (401 sinon) — sans bloc `db`, l'application reste en mode V1.1 sans compte. Table action → rôles posée pour M3.
- `.htaccess` racine : accès web refusé à `src/`, `config/`, `database/`, `storage/`, `scripts/`, `tests/` (et aux fichiers `.sql`/`.log`/`.lock`) ; `public/` reste seul servi.
- Correctif : `RateLimiter` refusait tout nom d'action contenant un point (`auth.login` → 429 systématique) ; motif élargi aux lettres, chiffres, points, tirets et underscores.

**Tests exécutés dans la session de développement :** `AuthTest.php` **19 ✓** (connexion, mauvais mot de passe, session expirée, déconnexion, changement obligatoire, minimum 10 caractères, limitation, serveur HTTP réel : optimize sans session 401, auth.login refusé/accepté, auth.me, CSRF manquant 403, auth.password avec CSRF 200, déconnexion puis 401) ; `MigrateTest` 16 ✓, `PwaTest` 110 ✓, `TrafficTest` 29 ✓, `TimeWindowTest` 41 ✓, `AutocompleteTest` 15 ✓.

**Décisions « À valider par Hamdi » :**
- Le jeton CSRF est dérivé du jeton de session (`sha256('pl-csrf|' . jeton)`) plutôt que stocké dans une colonne : impossible à recalculer sans le cookie, aucune migration supplémentaire.
- La recherche de connexion regarde l'e-mail dans toutes les entreprises (5 candidats max, premier mot de passe correct) : en V1.2 mono-entreprise cela revient à la bonne entreprise, et plusieurs entreprises avec le même e-mail resteront gérables plus tard.
- Le cookie n'est pas `Secure` en HTTP local (Laragon) : la bascule automatique se fait sur `HTTPS` et un hôte non-localhost.

## V1.2 M1b — Corrections de schéma (2026-12-02)

**Objectif :** corrections demandées par le testeur (Claude) avant M2.

**Réalisé :**
- `affectations` : la clé unique `(entreprise_id, date, chauffeur_id)` devient l'index simple `idx_affectation_chauffeur (entreprise_id, chauffeur_id, date)` — un chauffeur peut avoir plusieurs affectations le même jour ; l'interface affichera seulement l'avertissement « Karim B. a déjà Tournée 1 ce jour-là. » et l'enregistrement restera possible.
- `affectations.date` et `tournees.date` passent de `DATETIME` à `DATE` (décision antérieure refusée) ; les dépôts et la copie de semaine restent compatibles.
- `arrets` : ajout de `arrivee_lat`, `arrivee_lng`, `fin_lat`, `fin_lng` (position au moment de « Arrivé » et « Terminé »).
- La purge à 12 mois (M8) mettra ces 4 colonnes de position à `NULL` et supprimera les `evenements` de plus de 12 mois (les heures et statuts des arrêts restent).
- Bloc `db` ajouté dans `config/config.example.php` (valeurs d'exemple uniquement).
- `scripts/create-admin.php` : mot de passe masqué (PowerShell `Read-Host -AsSecureString` sous Windows en terminal interactif, `stty -echo` ailleurs), demandé deux fois et vérifié identique.
- Base locale `prime_logistics` supprimée et recréée, `migrate.php` puis `create-admin.php` relancés.

**Décision validée par Hamdi :** l'`entreprise_id` reste passé explicitement à chaque requête des dépôts.

## V1.2 M1 — Base MySQL et accès aux données (2026-12-02)

**Objectif :** base MySQL de l'entreprise, migrations versionnées, accès PDO préparé uniquement, dépôts cloisonnés par entreprise, scripts d'exploitation.

**Réalisé :**
- `database/migrations/001_init.sql` : `entreprises` (avec réglages : dépôt, retour au dépôt par défaut, durées magasin/boutique, heure de départ habituelle), `utilisateurs` (e-mail unique par entreprise, rôle, actif, `doit_changer_mdp`), `sessions` (hash du jeton uniquement), `tentatives_connexion`, `lieux`, `tournees_types` / `tournees_types_lieux`, `affectations` (statut `prevue|en_cours|terminee|non_faite`), `tournees`, `arrets`, `pauses`, `evenements` (UUID du téléphone = clé primaire, contenu JSON). `schema_migrations` est créée par le script de migration. InnoDB, `utf8mb4_unicode_ci`, `CHAR(36)`, clés étrangères et index sur `entreprise_id` + dates.
- `scripts/migrate.php` : applique les migrations manquantes dans l'ordre, rejouable (`--name=` pour la base de test) ; refuse l'exécution web.
- `src/Support/Database.php` : PDO unique (`ERRMODE_EXCEPTION`, `EMULATE_PREPARES=false`, `utf8mb4`) ; `Database::available()` dit si le bloc `db` existe — absent, l'application garde le fonctionnement V1.1 sans compte.
- `src/Repositories/` : un dépôt par agrégat (Entreprises, Utilisateurs, Sessions, Lieux, TourneesTypes, Affectations, Tournees, Arrets, Pauses, Evenements), chacun construit avec l'`entreprise_id` de la session et l'impose dans chaque requête ; UUID v4 côté serveur.
- `config.example.php` : bloc `db` (`host`, `port`, `name`, `user`, `password`). `config/config.php` : seul ajout = bloc `db` local Laragon (`127.0.0.1`, `3306`, `prime_logistics`, `root`, mot de passe vide).
- `scripts/create-admin.php` : crée l'entreprise si absente puis l'administrateur (nom, e-mail, mot de passe masqué, minimum 10 caractères) ; refuse l'exécution web.

**Tests exécutés dans la session de développement :** `MigrateTest.php` **12 ✓** (base vide → toutes les migrations, tables et `entreprise_id` partout, `utf8mb4`, rejeu sans erreur) ; fumée des dépôts (création compte/lieu/tournée type/affectation/tournée/arrêt/pause, rapprochement 50 m, idempotence des événements) **✓** ; `PwaTest` **110 ✓** et `TrafficTest` **29 ✓** (aucune régression, le mode sans compte reste intact).

**Décisions « À valider par Hamdi » :**
- Les dépôts n'injectent pas l'`entreprise_id` automatiquement : chaque requête l'écrit explicitement en premier paramètre (`WHERE entreprise_id = ?`), pour que l'ordre des paramètres reste lisible et vérifiable.
- Le rapprochement 50 m de M6 compare lat/lng ± 0,0005° et le nom ou l'adresse.

## Phase 1 — Fondations (2026-11-27)

**Objectif :** poser les bases exécutables sans framework : configuration, autoload, API JSON, sécurité, documentation.

**Réalisé :** arborescence complète, configuration d'exemple et configuration locale, autoload `PrimeLogistics\`, gestion centralisée des erreurs avec journalisation, en-têtes de sécurité et CSP, routeur d'action avec `ping`, validation et limitation de débit, README d'installation.

**Fichiers créés :** `.gitignore`, `README.md`, `config/config.example.php`, `config/config.php`, `src/bootstrap.php`, `src/Config.php`, `src/Http/{Request,Response,Router}.php`, `src/Security/{OriginGuard,RateLimiter,Validator}.php`, `src/Support/{FileCache,HttpClient,Logger,ErrorHandler}.php`, `public/index.php`, `public/api/index.php`, `docs/{CAHIER_DES_CHARGES,PLAN,ETAT_PROJET,JOURNAL}.md`.

**Tests :** `php -l` vert sur 16 fichiers PHP. Serveur intégré démarré ; `GET /api/?action=ping` → 200 `{"ok":true,"data":{"pong":true}}` ; action inconnue → 400 `UNKNOWN_ACTION` sans trace PHP ; `GET /` → 200. Contrôles unitaires : validation, cache TTL, quota par IP, origine autorisée/refusée, Content-Type refusé — tous verts. Journaux PHP vides après les tests.

**Problèmes rencontrés et solutions :** `gemini-2.5-flash` déprécié → `gemini-3.5-flash-lite` ; tuiles CARTO désormais soumises à clé → `map.api_key` et repli OSM ; limite Nominatim de 1 req/s globale → verrou fichier prévu dans `NominatimClient`.

**Reste à faire :** Phase 2 (design system et coquille), feu vert client attendu.

## Corrections demandées après validation (2026-11-27)

**Objectif :** renommer le dossier, passer à Apache comme environnement de référence, documenter la clé CARTO restreinte au domaine.

**Réalisé :** dossier renommé en `prime-logistics`, références mises à jour, `auto.prime-logistics.test.conf` créé (DocumentRoot `public/`), Apache redémarré et vhost vérifié par en-tête `Host`, origines `prime-logistics.test` et `localhost:8000` autorisées, README complété.

**Problème rencontré :** l'entrée DNS `hosts` nécessite des droits administrateur ; la procédure manuelle est documentée dans le README. Le serveur PHP intégré reste disponible en dépannage.

## Phase 2 — Design system et coquille (2026-11-27)

**Objectif :** livrer les trois écrans factices avec la direction « Épure », les jetons exacts, Leaflet et Geist en local, le repli OSM sans clé et les quatre états obligatoires.

**Réalisé :** design system complet, coquille HTML unique, modules JS natifs, carte Leaflet avec marqueurs dépôt/arrêts et tracé animé, données factices lyonnaises, panneau de démonstration des scénarios, persistance `localStorage` tolérante aux pannes, origine Apache validée.

**Fichiers créés :** `docs/DESIGN.md`, `docs/TESTS.md`, `public/assets/css/{tokens,base,components,screens}.css`, `public/assets/js/{app,state,storage,api,map}.js`, `public/assets/js/ui/{dom,dialog,toast,sheet,format}.js`, `public/assets/js/screens/{home,add,tour}.js`, `public/assets/fonts/{geist-latin-400-800.woff2,geist-latin-ext-400-800.woff2,OFL.txt}`, `public/assets/vendor/leaflet/*`.

**Fichiers modifiés :** `public/index.php`, `src/Http/Response.php`, `README.md`, `config/config.example.php`, `config/config.php`, `docs/{ETAT_PROJET,PLAN,JOURNAL}.md`, plus `C:\laragon\etc\apache2\sites-enabled\auto.prime-logistics.test.conf`.

**Tests :** 16 fichiers PHP et 13 modules JS valides, vhost Apache 200, ressources locales 200, console navigateur vide, rendu vérifié en 390 × 844 via CDP (aucun débordement), trois écrans et cinq scénarios validés. Détail dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** CSP mal formée corrigée par séparation des directives ; `style-src 'unsafe-inline'` ajouté uniquement pour Leaflet ; styles en ligne de l'interface remplacés par des classes ; `updateQuietly()` muté en place pour éviter la lecture d'un état obsolète ; glissement de poignée sans double basculement ; `stroke-dasharray` ajouté à l'animation du tracé ; jeton de recadrage conservé après réinitialisation.

**Reste à faire :** Phase 3 (géocodage et adresses), feu vert client attendu.

## Préchecks avant la Phase 3 (2026-11-27)

**Objectif :** isoler la démo en développement, confirmer la CSP et permettre le test depuis le téléphone en Wi-Fi.

**Réalisé :** données factices déplacées dans `state-demo.js`, importé dynamiquement uniquement si `data-env="dev"` ; clés `localStorage` séparées `prime-logistics-v0:dev` / `:prod` ; `#demo-root` rendu conditionnellement ; CSP vérifiée (`script-src 'self'`, aucun `unsafe-inline`/`unsafe-eval` pour les scripts) ; origines dev enrichies (`0.0.0.0:8000`, `127.0.0.1:8000`, IP locale `192.168.0.33`) et procédure téléphone documentée dans le README.

**Tests :** bascule temporaire en `prod` : aucun « Démo », aucun module `state-demo.js` chargé, aucun marqueur factice, stockage prod vide. Configuration restaurée en `dev` après vérification.

**Problème rencontré :** le fichier `hosts` de Windows n'est pas modifiable sans droits administrateur ; la procédure manuelle reste documentée et le test par en-tête `Host` fonctionne.

## Phase 3 — Géocodage et adresses réelles (2026-11-27)

**Objectif :** remplacer les adresses factices par un géocodage réel conforme à la politique Nominatim, sans autocomplétion ni serveur d'État.

**Réalisé :** `GlobalThrottle` (verrou `flock` global 1 req/s), `NominatimClient` (cache 30 jours, `countrycodes=fr,it`, `accept-language=fr`, `limit=3`, `viewbox` ~50 km avec `bounded=0`, libellé numéro/rue/code postal/ville), action `geocode` protégée par `OriginGuard` et `RateLimiter`, messages d'erreur français. Écran d'ajout réécrit : recherche explicite avec choix parmi 3 résultats, collage découpé localement puis géocodé séquentiellement avec progression ligne par ligne. Dépôt réel persistant, suppression avec toast « Annuler » 5 s, invalidation de la tournée à chaque modification.

**Fichiers créés :** `src/Support/GlobalThrottle.php`, `src/Services/NominatimClient.php`, `public/assets/js/state-demo.js`.

**Fichiers modifiés :** `public/api/index.php`, `public/assets/js/{api,state,storage,app}.js`, `public/assets/js/screens/{add,home}.js`, `public/assets/js/ui/toast.js`, `public/assets/css/components.css`, `public/index.php`, `config/config.php`, `config/config.example.php`, `README.md`, `docs/{PLAN,TESTS,ETAT_PROJET,JOURNAL}.md`.

**Tests :** dépôt réel + 5 adresses réelles persistantes après rechargement, ambiguïté avec choix, adresse inexistante avec conseil, 2ᵉ recherche servie depuis le cache, 5 requêtes espacées d'environ 1 s, 403 sur mauvaise origine, 429 au-delà du quota, 503 propre si Nominatim est injoignable, suppression restaurée par « Annuler ». Détail et preuves dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** la saisie après un résultat redessinait le champ et perdait le focus → `updateQuietly()` et suppression ciblée des anciens résultats ; la tournée restait affichée après suppression → `tour: null` ; quota saturé par les tests curl → assoupli temporairement puis restauré à 30/min ; corps JSON avec BOM rejeté par le serveur de test → fichiers de requête réécrits sans BOM (aucun impact applicatif).

**Reste à faire :** Phase 4 (moteur d'optimisation), feu vert client attendu.

## Versionnage et cache (2026-11-27)

**Objectif :** mettre le projet sous Git sans exposer les clés, puis vérifier le chemin cache du géocodage.

**Réalisé :** `git init` à la racine, identité locale générique, contrôle de l'index (aucune clé, aucun cache ni journal), commit `Phases 1 à 3`. Vérification que `GlobalThrottle::wait()` est appelé après `FileCache::get()` : l'horodatage du verrou reste inchangé sur cinq recherches en cache.

**Problème rencontré et solution :** les 238 ms relevés en Phase 3 venaient du démarrage de `curl.exe` sous Windows (215 ms également sur `ping`). La lecture directe du cache prend 0,17 ms et l'appel navigateur 13,8 ms ; aucun changement de code n'était nécessaire.

**Reste à faire :** Phase 4, puis un commit à chaque fin de phase.

## Phase 4 — Moteur d'optimisation (2026-11-27)

**Objectif :** calculer une tournée optimale côté serveur avec OSRM et TSP, sans écran de tournée pour l'instant.

**Réalisé :** `RoutingProvider`, `OsrmClient` (table puis route, throttle global), `TspSolver` (Held-Karp et NN + 2-opt avec chronomètre), `OptimizationService` (dépôt aux deux extrémités, erreur ciblée sur les cellules nulles), action `optimize` protégée, branchement du bouton d'accueil vers la console. `optimizer.exact_max = 12` après mesure (26,20 ms à 12 arrêts).

**Fichiers créés :** `src/Services/{RoutingProvider,OsrmClient,TspSolver,OptimizationService,UnreachableStopException}.php`, `tests/TspSolverTest.php`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`.

**Fichiers modifiés :** `public/api/index.php`, `public/assets/js/screens/home.js`, `config/config.php`, `config/config.example.php`, `README.md`, `docs/{PLAN,JOURNAL,TESTS,ETAT_PROJET}.md`.

**Tests :** 15 assertions vertes dans `tests/TspSolverTest.php` ; tournée lyonnaise réelle de 8 adresses en 1,508 s (21 227,1 m, 2 666,2 s, 916 points de géométrie, dépôt premier et dernier) ; 403, 429 et 503 vérifiés. Détail dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** décalage d'indice dans la fonction de référence du test brute-force corrigé ; quota saturé par les tests volontaires, restauré à 10/min en configuration.

**Reste à faire :** Phase 5 (écran de tournée), feu vert client attendu et commit `Phase 4`.

## Phase 5 — Écran de tournée (2026-11-27)

**Objectif :** consommer réellement l'optimisation dans l'interface mobile, avec tracé lisible, formats français, états de calcul et d'erreur, et invalidation de la tournée.

**Réalisé :** solveur multi-départs (10 départs) et Or-opt 1 à 3 arrêts alterné avec 2-opt ; seuil exact porté à 14 après mesure temps/mémoire à 13 et 14 arrêts ; tronçons `duration_s`/`distance_m` ajoutés au contrat `optimize` et documentés ; adaptation front via `tour-model.js` (indices → identifiants, géométrie GeoJSON) ; marqueurs renumérotés dans l'ordre de passage ; halo blanc 11 px et ligne orange 5 px ; cadrage tenant compte de la hauteur de la feuille ; animation désactivée en mouvement réduit ; formats français et mention trafic permanente ; emplacement IA masqué ; overlay de calcul et anti-double-envoi ; erreur 422 ciblée avec retour à l'accueil et surlignage de l'adresse ; invalidation automatique de la tournée ; confirmation « Nouvelle tournée ».

**Fichiers créés :** `public/assets/js/tour-model.js`, `docs/DECISIONS.md` (ADR-004).

**Fichiers modifiés :** `src/Services/{TspSolver,OptimizationService}.php`, `src/Http/Response.php`, `public/api/index.php`, `config/config.{example,}.php`, `public/index.php`, `public/assets/css/components.css`, `public/assets/js/{api,state,map}.js`, `public/assets/js/screens/{home,tour}.js`, `tests/TspSolverTest.php`, `README.md`, `docs/{ARCHITECTURE,PLAN,TESTS,ETAT_PROJET,JOURNAL,DECISIONS}.md`.

**Tests :** 19 assertions vertes, écart heuristique moyen 0,072 % / maximal 1,434 % sur 20 instances de 12 arrêts, 14 arrêts en 229,82 ms et 8 Mo, 25 arrêts en 234,77 ms ; parcours réel de 8 adresses (21,2 km / 44 min) ; vue 390 × 844 sans coupure ni débordement, tracé au-dessus de la feuille, console vide ; cas d'erreur, invalidation et confirmation vérifiés. Détail dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** l'iframe de test était bloquée par `frame-ancestors 'none'` → vérification responsive par Chrome headless piloté via CDP avec `Emulation.setDeviceMetricsOverride` ; 404 `favicon.ico` en console → icône SVG en ligne dans `index.php` ; identifiants d'arrêts dupliqués → suffixe `_2`, `_3` côté API.

**Reste à faire :** Phase 6 (IA facultative), feu vert client attendu et commit `Phase 5`.

## Phase 6 — IA facultative (2026-11-27)

**Objectif :** analyser une liste collée et produire un résumé de tournée, avec confidentialité prioritaire, sans jamais laisser l'IA décider de l'ordre de passage.

**Réalisé :** nettoyage local sur le téléphone puis côté serveur (téléphones FR/IT, e-mails, codes d'accès, noms, lignes sans adresse) ; chaîne Groq → Gemini → découpage local avec prompt strict JSON et garde-fou anti-invention ; `ai.enabled = false` court-circuitant tout appel ; actions `parse-addresses` et `summary` protégées par OriginGuard et quota `ai` ; source affichée « Analysé par IA » / « Analyse simple » ; résumé demandé après l'affichage de la tournée, silencieux et masqué en cas d'échec ; journal du texte sortant en `dev` sans clé ; réglages IA documentés.

**Fichiers créés :** `src/Services/{TextSanitizer,LocalAddressSplitter,AddressGuard,AiProvider,GroqClient,GeminiClient,AiService,AiServiceFactory}.php`, `src/Support/AiRequestJournal.php`, `public/assets/js/ai-sanitize.js`, `tests/AiServiceTest.php`, ADR-005.

**Fichiers modifiés :** `config/config.example.php`, `config/config.php`, `public/api/index.php`, `public/index.php`, `public/assets/css/components.css`, `public/assets/js/{state.js,screens/add.js,screens/tour.js}`, `README.md`, `docs/{ARCHITECTURE,DECISIONS,JOURNAL,PLAN,TESTS,ETAT_PROJET}.md`.

**Tests :** 18 assertions vertes ; 5 adresses propres sans donnée personnelle (preuve sur le corps de requête réseau et le journal sortant) ; clé Groq invalide → Gemini en 1 488 ms ; deux clés invalides → local en 935 ms ; invention d'une ville refusée ; résumé visible après la tournée puis masqué sans alerte quand l'IA est coupée ; 403 et 429 vérifiés ; vue 390 × 844 sans débordement, console vide. Temps détaillés dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** faites readonly sur le tableau de réponses du fournisseur factice dans le test → propriété rendue mutable ; l'IA ajoutait une ville absente de la source → `AddressGuard` vérifie désormais les mots après normalisation des abréviations ; résumé affichant des mètres → totaux formatés en français dans le prompt.

**Reste à faire :** Phase 7 (PWA) après feu vert client et commit `Phase 6`.

## Complément — Reconnaissance d'adresses (2026-11-27)

**Objectif :** faire passer le texte de test de la Phase 6 de 2 adresses géocodées à 5 adresses trouvées ou à choisir, sans supprimer les noms de voie.

**Réalisé :** conversion locale des arrondissements de Lyon, Paris et Marseille en codes postaux certains avant géocodage ; un seul essai de secours avec requête simplifiée (rue + code postal ou rue + ville), toujours sous `GlobalThrottle` et cache sous requête normalisée ; `AddressGuard` accepte les codes dérivés ; filtre de noms limité aux formes explicites « Mme/M./Madame/Monsieur/chez X » côté téléphone et côté serveur.

**Fichiers créés :** `src/Services/ArrondissementNormalizer.php`, `src/Services/AddressQuerySimplifier.php`, `src/Support/HttpClientInterface.php`, `tests/AddressRecognitionTest.php`.

**Fichiers modifiés :** `src/Services/{NominatimClient,AddressGuard,TextSanitizer}.php`, `src/Support/HttpClient.php`, `public/assets/js/ai-sanitize.js`, `docs/{PLAN,TESTS,ETAT_PROJET,JOURNAL,DECISIONS}.md`.

**Tests :** 25 assertions vertes ; en réel, les 5 lignes du texte Phase 6 donnent 5 géocodages aboutis et 0 introuvable. Détail dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** le premier test de filtre cherchait « Martin » isolé, présent légitimement dans « Saint-Martin » et « Martin Luther King » ; le test vérifie désormais la disparition des formes explicites et la conservation des noms de voie.

**Reste à faire :** Phase 7 (PWA).

## Phase 7 — PWA (2026-11-27)

**Objectif :** rendre l'application installable et utilisable hors ligne pour la coquille et la dernière tournée, sans jamais mettre l'API en cache ni imposer une mise à jour pendant une tournée.

**Réalisé :** manifest installable et icône maître SVG déclinée en PNG par script GD ; service worker `prime-v1` (coquille précachée, API exclue, tuiles réseau d'abord plafonnées à 200, `offline.html` en secours) ; toast « Nouvelle version disponible · Recharger » non forcé ; bandeau hors ligne, dernière tournée persistée dans `localStorage`, actions réseau désactivées avec explication ; bouton d'installation Android et aide iPhone unique ; zones sûres iOS ; origines tunnel Cloudflare autorisées uniquement en dev.

**Fichiers créés :** `public/manifest.json`, `public/offline.html`, `public/sw.js`, `public/assets/js/pwa.js`, `public/assets/icons/{prime-logistics.svg,icon-192.png,icon-512.png,icon-maskable-512.png,apple-touch-icon.png}`, `scripts/generate-icons.php`, `tests/PwaTest.php`, ADR-006 et ADR-007.

**Fichiers modifiés :** `public/index.php`, `public/api/index.php`, `src/Security/OriginGuard.php`, `config/config.{example,}.php`, `public/assets/js/{app,storage}.js`, `public/assets/js/screens/{add,home}.js`, `public/assets/js/ui/{dom,toast}.js`, `public/assets/css/{base,components}.css`, `README.md`, `docs/{PLAN,TESTS,ETAT_PROJET,JOURNAL,DECISIONS}.md`.

**Tests :** 17 assertions PWA vertes, `Page.getInstallabilityErrors` vide, Lighthouse 100/100/100 sans erreur de manifest, Cache Storage sans `/api/`, coquille et dernière tournée hors ligne vérifiées en CDP, toast exact sans rechargement forcé, vue 390 × 844 sans débordement. Détail dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** l'icône GD dessinait d'abord un carré plein avant d'arrondir les coins → `roundedSquare()` dessine directement les deux bandes et les quatre quarts de cercle ; le toast collait « ·Recharger » → séparateur dédié dans `showToast()` ; Lighthouse signalait un nom accessible qui n'incluait pas le texte visible → `.sr-only` « Centrer sur » à la place de `aria-label` ; la coquille en cache SERVait l'ancien JS pendant les essais → modification du script SW pour renouveler le précache.

**Reste à faire :** Phase 8 (finitions) après feu vert client ; commit `Phase 7` créé, sans push ni remote.

## Phase 7 bis — Marque, chargeur et partage (2026-11-27)

**Objectif :** officialiser la marque Prime Logistics, ajouter un chargeur immédiat, animer sobrement l’interface, permettre l’actualisation contrôlée et le partage par QR code, avec un guide d’installation multi-plateformes.

**Réalisé :** six SVG de marque livrés à l’identique ; nouveaux « P » blanc et point rouge `#E5202E` régénérés en PNG 16/32/180/192/512 et masquable ; pastille et favicons SVG/PNG mis à jour ; chargeur HTML/CSS visible avant tout module JS (lockup 220 px, A→B, pourcentage, mention Prime Vision Solutions · 2026, 2 s minimum, progression réelle plafonnée, sortie 300 ms) ; animations transform/opacity 150–350 ms, feuille ressort, cascade et suppression de lignes, marqueurs, tracé 1 s, compteurs 600 ms, étincelle du CTA, squelettes, coche tracée ; feuille « Actualiser l’application » avec recharge conservant les données ou effacement total après confirmation ; partage QR local avec `qrcode-generator` (MIT), URL publique configurable et avertissement de lien local ; guide Android/iOS-Safari/autre navigateur iOS/ordinateur, bandeau « Plus tard » 3 jours et masquage définitif en standalone ; service worker `prime-v2` et précache renouvelé.

**Fichiers créés :** `public/assets/brand/*.svg` (6), `public/assets/css/{loader,phase7bis}.css`, `public/assets/js/{loader,refresh,share,install}.js`, `public/assets/js/ui/{motion,action-sheet}.js`, `public/assets/vendor/qrcode/{qrcode.js,LICENSE}`, `public/assets/icons/{favicon-32,favicon-16}.png`.

**Fichiers modifiés :** `public/index.php`, `public/manifest.json`, `public/sw.js`, `scripts/generate-icons.php`, `config/config{.example,}.php`, `public/assets/js/{app,pwa,map}.js`, `public/assets/js/screens/{home,add,tour}.js`, `public/assets/js/ui/{dom,sheet}.js`, `public/assets/css/tokens.css`, `tests/PwaTest.php`, `docs/{PLAN,TESTS,ETAT_PROJET,JOURNAL,DECISIONS,ARCHITECTURE}.md`, `README.md`.

**Tests :** 85 assertions PHP vertes (dont 23 PWA), 0 erreur de lint PHP/JS, Lighthouse 100/100/100 sans échec, loader mesuré à 4,17 s sans erreur console, CARTO Positron 36 tuiles 200 sans filigrane puis repli OSM 6 tuiles 200 avec clé vidée temporairement, QR 220 px et `?src=qr` affichant le guide, feuille d’actualisation et double confirmation vérifiées, toasts « Application à jour » / « Données effacées » constatés, reduced motion sans déplacement de camionnette ni transformation de feuille. Détail dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** le chargeur pouvaitTerminer avant l’affichage du premier cadre ; la boucle `requestAnimationFrame` et la capture CDP immédiate ont permis de mesurer la progression réelle ; la licence MIT n’existe pas au chemin CDN du paquet ; elle a été récupérée depuis le dépôt officiel ; l’émulation de média du navigateur intégré n’accepte pas les identifiants CDP longs ; l’outil `browse.emulate` dédié a servi au contrôle reduced motion.

**Reste à faire :** Phase 8 (finitions) après feu vert client ; marque remplacée depuis par la Phase 8, voir section suivante.

## Phase 8 — Finitions et préparation mise en ligne (2026-11-27)

**Objectif :** remplacer la marque par les logos validés, adopter le rouge `#FC1723`, refaire le chargeur en noir, puis finaliser accessibilité, robustesse, performance, configuration de production et documentation avant livraison.

**Réalisé :** nouveaux `prime-logo.svg` et `prime-logo-white.svg` (mot « Logistics » intégré), anciens lockups supprimés et non référencés, rouge `#FC1723` dans les icônes SVG, les tokens et le générateur GD, six PNG régénérés ; chargeur noir `#0A0A0A` avec logo blanc 260 px, ligne alignée, camionnette dans les bords, pourcentage fixe tabulaire, crédit `#8A8A8A`, `theme-color` noir puis blanc, fondu de sortie et `prefers-reduced-motion` ; manifest au fond noir, logo complet dans guide, partage et `offline.html`, service worker `prime-v3`. Relecture du code : ancienne icône supprimée, commentaires périmés corrigés, effacement en production réparé, démo retirée du précache, `focus-trap.js` ajouté au précache, duplication de la copie de lien et de l'attente supprimée. Accessibilité : piège de focus et restitution sur les feuilles et confirmations, Échap, `:focus-visible`, toasts `aria-live`. Performance : QR chargé à la demande, première visite ≈ 378 Ko hors tuiles. Production : `.htaccess` (HTTPS, en-têtes, cache long, `/api` en `no-store`), modèle de config commenté, README avec prérequis, déploiement et checklist.

**Fichiers créés :** `public/.htaccess`, `public/assets/js/ui/focus-trap.js`.

**Fichiers modifiés :** marque et icônes, `public/index.php`, `public/assets/css/{loader,phase7bis,tokens}.css`, `public/assets/js/{loader,pwa,share,install,storage}.js`, `public/assets/js/screens/{add,tour}.js`, `public/assets/js/ui/{action-sheet,dialog,toast}.js`, `public/manifest.json`, `public/offline.html`, `public/sw.js`, `scripts/generate-icons.php`, `public/api/index.php`, `src/Http/Router.php`, `src/Security/Validator.php`, `config/config.example.php`, `tests/PwaTest.php`, `README.md` et tous les `docs/*.md`.

**Tests :** 87 assertions PHP vertes (PWA 25, Adresse 25, IA 18, TSP 19), 0 erreur de lint PHP/JS ; Lighthouse accessibilité / bonnes pratiques / SEO à 100 sans échec ; géométrie du chargeur mesurée dans le navigateur (rail 260 px, logo 260 px, véhicule toujours dans les bords, animation 1–2 px), reduced motion vérifié (animation nulle, ligne et pourcentage actifs), piège de focus et Échap vérifiés, QR différé vérifié (absent au chargement, présent après ouverture de la feuille), logo présent dans guide, partage et hors ligne, thème noir puis blanc, 0 erreur console.

**Problèmes rencontrés et solutions :** la translation initiale du véhicule le faisait déborder à gauche du rail → course calculée en `left: calc((100% - 32px) * progression / 100)` sans `transform` ; le test PWA attendait encore la balise QR dans le HTML → assertion mise à jour pour le chargement différé ; l'outil d'émulation de média n'accepte que des identifiants de tab courts → onglet dédié `reduce-check` utilisé ; l'effacement depuis l'écran tournée ciblait la clé `dev` en production → environnement transmis explicitement.

**Reste à faire :** commit `Phase 8`, recette client sur téléphone réel et mise en ligne ; aucun push ni remote Git.

## Recette n°1 — point 1 : panneau décalé (2026-11-27, branche `recette-v0`)

**Objectif :** corriger le panneau qui commençait à 50 % de l'écran en 393 × 852 (iPhone 16), le centrage par `translateX(-50 %)` étant écrasé par les animations `transform`, puis vérifier tous les éléments combinant centrage et animation.

**Réalisé :** `.sheet`, `.add-sheet` et `.action-sheet` passent en `left: 0 / right: 0 / width: 100 %` ; `.toast`, `.offline-banner` et `.install-root` sont centrés par `margin-inline: auto` ; les animations `sheet-spring`, `sheet-in`, `action-in`, `toast-in` et `screen-in` n'utilisent plus que `translateY` ou l'opacité, sans `translate(-50 %, …)` ; service worker `prime-v4` pour renouveler le précache sur les téléphones installés.

**Fichiers modifiés :** `public/assets/css/components.css`, `public/assets/css/screens.css`, `public/assets/css/phase7bis.css`, `public/sw.js`, `tests/PwaTest.php` et les documents de suivi.

**Tests :** 27 assertions PWA vertes (2 nouvelles : absence de centrage par `transform`, panneaux pleine largeur), lint PHP sans erreur ; navigateur à 360, 393 et 430 px : panneau d'accueil, panneau d'ajout, feuille d'actions et toast tous à `left: 0` et largeur égale à `innerWidth`, avant et après ouverture, fermeture et glissement, avec `scrollWidth = innerWidth` et 0 erreur console.

**Problème rencontré et solution :** le premier contrôle navigateur lisait l'ancien CSS depuis le cache du service worker `prime-v3` ; purge du cache de test puis rechargement sans cache avant mesure.

**Reste à faire :** points 2 et 3 de la recette, puis compte rendu final.

## Recette n°1 — point 2 : logo de l'accueil (2026-11-27, branche `recette-v0`)

**Objectif :** remplacer la pastille « icône P + texte Prime Logistics » par le logo complet `prime-logo.svg`, sans autre texte, avec les dimensions demandées et les boutons ronds alignés sur le centre.

**Réalisé :** `renderHeader()` insère uniquement une image `prime-logo.svg` avec `alt="Prime Logistics"` ; la pastille mesure 52 px de haut, avec des marges internes de 8 × 14 px et l'ombre existante ; l'image mesure 38 px de haut et 110,48 px de large ; l'ancienne pastille à pastille noire et ses styles morts sont supprimés.

**Fichiers modifiés :** `public/assets/js/app.js`, `public/assets/css/components.css`, `public/assets/css/phase7bis.css`, `tests/PwaTest.php` et les documents de suivi.

**Tests :** 29 assertions PWA vertes (2 nouvelles : logo complet sans texte doublé, dimensions de la pastille), lint JS sans erreur ; contrôle navigateur en 393 × 852 : image chargée, `alt` correct, `textContent` vide, pastille 52 px / image 38 px, trois boutons à 44 px centrés à 42 px comme la pastille, `scrollWidth = innerWidth`, 0 erreur console.

**Reste à faire :** point 3 de la recette, puis compte rendu final.

## Recette n°1 — point 3 : micro-animations (2026-11-27, branche `recette-v0`)

**Objectif :** retour visuel immédiat sur toutes les interactions signalées, avec mouvement réduit respecté et vibration facultative sur quatre actions.

**Réalisé :** `motion.js` centralise `haptic()`, `playIconFeedback()` et `installButtonFeedback()` ; `app.js` anime Actualiser (rotation 720° / 600 ms, fond `#FC1723`, icône blanche, feuille à la fin), Partager (rebond 4 px, fond noir, icône blanche) et Recentrer (pulsation + `fitCurrentBounds()` avec `duration: 0.6`, sans `prefers-reduced-motion`) ; `map.js` glisse doucement la carte ; les boutons passent à `scale(.96)` au appui avec ressort et ripple discret sur les primaires ; `home.js` fait pivoter le `+` à 90°, pivote la croix avant le glissement de la ligne et garde l'étincelle du CTA pendant l'appui puis le chargement sans saut ; `add.js` colore la bordure au focus en 200 ms, décale le libellé de 1 px, active Rechercher en fondu, retient l'index d'onglet pour l'indicateur glissant, secoue l'erreur en 3 oscillations / 300 ms avec bordure `#C2312B` et trace la coche verte avec une ligne glissante.

**Fichiers modifiés :** `public/assets/js/ui/motion.js`, `public/assets/js/app.js`, `public/assets/js/map.js`, `public/assets/js/screens/home.js`, `public/assets/js/screens/add.js`, `public/assets/css/components.css`, `public/assets/css/phase7bis.css`, `tests/PwaTest.php` et les documents de suivi.

**Tests :** 99 assertions PHP vertes (37 PWA, 8 nouvelles sur le point 3), 0 erreur de lint PHP et JS ; navigateur en 393 × 852 : animations `icon-spin-720` / `icon-share-bounce` / `icon-recenter-pulse` avec couleurs conformes après transition, feuilles ouvertes à la fin des animations, ripple actif puis retiré, indicateur d'onglets à 0 puis 1, focus orange `rgb(255, 79, 0)` et libellé décalé de 1 px, erreur `field-shake` 0,3 s en `rgb(194, 49, 43)`, succès `check-draw` + `success-line`, 0 erreur console. Sous `prefers-reduced-motion: reduce` : transitions sans `transform`, animations `none`, pas de ripple, indicateur masqué, erreur sans oscillation, seules des opacités `fade-only` restent actives.

**Reste à faire :** vérification finale complète et compte rendu.

## Recette n°1 — validation, fusion et tag (2026-11-27)

**Objectif :** intégrer les trois correctifs validés par le client sur téléphone à la branche principale, sans écraser l'historique de la recette, et repérer la version livrable.

**Réalisé :** merge de `recette-v0` dans `master` avec `--no-ff` et le message « Recette n°1 » (commit `c399db3`) ; création du tag `v0.1.1` sur ce commit de fusion ; conservation de la branche `recette-v0` pour les prochains retours. Aucun push ni remote créé.

**Contrôles avant fusion :** 99 assertions PHP vertes (dont 37 PWA), 0 erreur de lint PHP et JS, Lighthouse accessibilité / bonnes pratiques / SEO à 100 sans audit en échec, 0 erreur console, largeurs 360 / 393 / 430 px conformes, mouvement réduit sans transformation.

**Reste à faire :** mise en ligne de `v0.1.1` ou nouvelle itération depuis `recette-v0` selon le client.

## Recette sur iPhone/Android via tunnel Cloudflare (2026-11-27, branche `recette-v0`)

**Objectif :** rendre l'application installable sur de vrais téléphones sans déploiement, avec un lien HTTPS public temporaire, tout en conservant le mode production et la sécurité des API.

**Réalisé :** `cloudflared` installé avec winget hors du projet ; script `tools\tunnel.bat` créé pour relancer `cloudflared tunnel --url http://localhost:80 --http-host-header prime-logistics.test` (mode `fallback` vers `php -S localhost:8000`). `.htaccess` ne redirige plus vers HTTPS quand `X-Forwarded-Proto: https` **ou** `CF-Visitor` annonce HTTPS : aucune boucle derrière le tunnel. `Request::ip()` n'utilise `CF-Connecting-IP` que lorsque `REMOTE_ADDR` vaut `127.0.0.1` ou `::1`, avec validation IP et rejet des valeurs composées. `config/config.php` (ignoré par Git) passe en `app.env = prod`, `allow_test_tunnels = false`, ajoute l'URL du tunnel à `allowed_origins` et la reporte dans `app.public_url` pour le QR code. `public/.user.ini` désactive `display_errors` avant même le chargement de la configuration.

**URL de cette session :** `https://plugin-employees-sean-blocked.trycloudflare.com`. Elle change à chaque lancement du tunnel : les deux réglages ci-dessus doivent être remis à jour à chaque relance.

**Tests :** 104 assertions PHP vertes (42 PWA, dont 5 nouvelles sur l'IP derrière proxy), 0 erreur de lint PHP et JS. Via l'URL du tunnel en 393 × 852 : chargeur effacé, `data-env="prod"`, pas de panneau Démo, géocodage réel (3 résultats pour une adresse lyonnaise), trois livraisons ajoutées, tournée optimisée (7,0 km / 19 min) avec résumé IA, QR code et guide d'installation pointant sur l'URL du tunnel, service worker actif sur l'origine HTTPS, `/api/?action=ping` et `/api/?action=geocode` en 200, 0 échec réseau et 0 erreur console. Aucune boucle de redirection (`200` direct sur `/`).

**Reste à faire :** tests client sur téléphones, puis arrêt du tunnel (public tant qu'il tourne).

## Recette n°2 — point 1 : défilement mobile et clavier (2026-11-28, branche `recette-v0`)

**Objectif :** supprimer tout mouvement de page sur téléphone, y compris au focus d'un champ et à l'ouverture du clavier, sans sacrifer le zoom natif ni l'accessibilité.

**Réalisé :** `html` et `body` en `height: 100%`, `overflow: hidden` et `overscroll-behavior: none` ; carte, écrans, feuilles, formulaire et feuilles d'action en `100dvh` avec repli `100vh` ; champs à 16 px minimum via `max(16px, …)` et `interactive-widget=resizes-content` dans le viewport. Nouveau module `public/assets/js/ui/keyboard.js` : au focus et au redimensionnement de `visualViewport`, le champ actif est ramené dans son panneau (`scrollFieldIntoPanel`) sans toucher au document. Aucun `user-scalable=no`.

**Tests :** 47 assertions PHP vertes (dont 5 nouvelles), 0 erreur de lint PHP et JS. Via le tunnel en 360, 393 et 430 px, chargeur terminé puis formulaire ouvert : `scrollHeight = innerHeight`, `scrollWidth` égal à la largeur, `scrollX = scrollY = 0`, `overscroll-behavior: none`, police des champs à 16 px. Hauteur réduite à 520 px pour simuler le clavier : page toujours immobile. Test complémentaire avec un champ placé en bas d'un panneau de 1381 px : le panneau défile de 834 px, le champ devient visible et `document.scrollingElement.scrollTop` reste à 0. 0 erreur console.

**Commit :** `03bec9e` — « Recette 2 point 1 - defilement mobile et clavier ».

## Recette n°2 — point 2 : géolocalisation et géocodage inverse (2026-11-28, branche `recette-v0`)

**Objectif :** centrer la carte sur l'utilisateur au premier affichage, lui proposer un marqueur distinct et permettre de définir le dépôt depuis sa position, sans suivi permanent ni enregistrement automatique.

**Réalisé :** `public/assets/js/geo.js` demande la position après le chargeur uniquement en HTTPS, avec `enableHighAccuracy`, `timeout: 10s`, `maximumAge: 60s`. La position reste en mémoire ; seuls deux drapeaux (`denied`, `noticeShown`) sont persistés dans une clé `localStorage` dédiée. `watchPosition` démarre après la première position, s'arrête sur `visibilitychange → hidden` et reprend au retour. Refus, indisponibilité et timeout laissent la carte sur le dépôt ou la France, avec un toast discret affiché une seule fois ; un refus est mémorisé pour ne plus redemander. `map.js` affiche un marqueur bleu `#2563EB` cerclé de blanc avec pulsation douce et un cercle de précision transparent sur un calque séparé, non vidé par les redessins d'adresses. Le bouton « Recentrer » centre d'abord sur la position (zoom 14), puis, au second appui dans les 1,5 s, cadre dépôt + adresses. Le bouton « Utiliser ma position » du dépôt appelle la nouvelle action API `reverse-geocode`, protégée par `OriginGuard` et `RateLimiter` (20/min/IP) ; `NominatimClient::reverse()` réutilise le cache et le verrou global 1 req/s. Sans dépôt, la position fournit le `viewbox` Nominatim. `Permissions-Policy` passe à `geolocation=(self)` dans `Response.php` et `public/.htaccess` ; le service worker passe en `prime-v5` et précache `geo.js` et `ui/keyboard.js`.

**Tests :** 129 assertions PHP vertes au total (19 TSP, 18 IA, 32 reconnaissance d'adresses, 60 PWA), 0 erreur de lint PHP et JS. Via le tunnel HTTPS : options GPS exactes, marqueur centré (décalage 0 px), cercle bleu `fill-opacity: 0.12`, `clearWatch` sur onglet caché puis reprise, refus mémorisé sans nouvelle demande au lancement suivant, `reverse-geocode` en 200 avec libellé réel, coordonnées invalides en 400 et appel sans origine en 403, bouton de dépôt opérationnel, biais position sans dépôt puis biais dépôt prioritaire, premier appui sur la position et second sur les adresses. Lighthouse : accessibilité / bonnes pratiques / SEO à 100, 0 erreur console.

**Reste à faire :** point 3 du panneau à trois positions, puis compte rendu final ; aucun push ni remote.

## Recette n°2 — point 3 : panneau à trois positions (2026-11-28, branche `recette-v0`)

**Objectif :** rendre le panneau bas aimanté sur trois crans, utilisable au doigt et au clavier, avec le bouton principal toujours accessible et la carte recadrée sur la zone réellement visible.

**Réalisé :** `ui/sheet.js` devient un contrôleur à trois positions (`reduced`, `medium`, `expanded`) avec `translateY` pendant le geste, aimantation au cran le plus proche, ressort, geste rapide, flèches haut/bas, `aria-expanded` et retour du clavier. `home.js` et `tour.js` passent au nouveau contrôleur avec un en-tête saisissable ; l'ancien état booléen `sheetExpanded` disparaît de `state.js`, des écrans et de `map.js`. `screens.css` fixe la hauteur du panneau à 90 % et ancre le pied au bas du viewport par une transform compensée ; `components.css` agrandit la cible tactile de la poignée et laisse la liste défileable seule. `mapInsets()` mesure le chevauchement réel entre carte et panneau ; `refreshMapInsets()` recadre à chaque changement de cran. Le service worker passe en `prime-v6`.

**Fichiers modifiés :** `public/assets/js/ui/sheet.js`, `public/assets/js/screens/home.js`, `public/assets/js/screens/tour.js`, `public/assets/js/state.js`, `public/assets/js/map.js`, `public/assets/js/app.js`, `public/assets/css/components.css`, `public/assets/css/screens.css`, `public/assets/css/phase7bis.css`, `public/sw.js`, `tests/PwaTest.php` et les documents de suivi.

**Tests :** 139 assertions PHP vertes au total (19 TSP, 18 IA, 32 reconnaissance, 70 PWA), 0 erreur de lint PHP et JS. Via le tunnel HTTPS à 360 × 640, 393 × 852 et 430 × 932 : 50 % au lancement, `scrollHeight = innerHeight`, `scrollX = scrollY = 0`. À 430 × 932, crans mesurés à 25 / 50 / 90 %, bande de carte de 93 px au cran agrandi, bouton « Planifier ma tournée » visible dans les trois crans ; glissement lent depuis l'en-tête, geste rapide vers le cran suivant, liste défilée sans déplacement du panneau puis liste en haut qui descend le panneau, focus clavier → 90 % puis retour à 50 %, mouvement réduit sans transition, mêmes crans sur Tournée et retour accueil à 50 %. Lighthouse accessibilité / bonnes pratiques / SEO à 100, 0 erreur console.

**Problèmes rencontrés et solutions :** la capture de pointeur posée dès `pointerdown` sur l'en-tête empêchait le `click` de la poignée ; capture désormais posée seulement après 6 px de déplacement. Les transitions lues dans un onglet de fond paraissaient décalées d'un cran → vérification sur onglet visible avec attente des frames. Un toast de mise à jour masquait brièvement le CTA pendant l'automatisation → activation forcée pour le test, sans impact utilisateur.

**Commit :** cf. historique de `recette-v0` (un commit dédié, aucun push).

**Reste à faire :** compte rendu final fait, tunnel arrêté ; aucun push ni remote.

## Extension V1 — cadrage des phases 9 à 11 (2026-11-28, branche `recette-v0`)

**Objectif :** préparer l'autocomplétion, le suivi d'exécution d'une tournée et l'historique local, sans base de données ni framework, en respectant la numérotation corrigée du client.

**Réalisé :** demande traitée comme un cadrage, aucune ligne de code écrite. La numérotation est fixée : Phase 9 = Autocomplétion, Phase 10 = Mode tournée, Phase 11 = Historique et calendrier. Le choix retenu est Photon pendant la frappe avec Nominatim pour le géocodage final, Geoapify écarté. Le cahier des charges est étendu avec personas, user stories Must/Should/Could, arborescence ≤ 3 clics, modèle `Tour`, contraintes de sécurité, accessibilité et résilience iOS, critères d'acceptation et quatre décisions à valider. Le plan est découpé en six jalons testables avec fichiers, tests et critères ; estimation probable 10 j, marge 25 %, chemin critique sur le format `Tour`.

**Fichiers modifiés :** `docs/CAHIER_DES_CHARGES.md`, `docs/PLAN.md`, `docs/ETAT_PROJET.md`, `docs/JOURNAL.md`.

**Tests :** aucun test d'exécution, aucun code produit ; les tests prévus sont détaillés dans `docs/PLAN.md`.

**Problèmes rencontrés et solutions :** deux contradictions sont identifiées et explicitement soumises à validation : la demande de permission GPS déplacée du chargement vers le premier « Démarrer », et l'ancienne règle « aucune autocomplétion » qui devient « aucune autocomplétion via Nominatim, Photon autorisé ». L'ancienne tournée en `localStorage` doit être importée une seule fois dans IndexedDB sans suppression de la source.

**Commit :** cf. historique de `recette-v0` (cadrage documentaire, aucun push).

**Reste à faire :** Phase 9 validée à implémenter, puis Phase 10 et Phase 11.

## Phase 9 — Autocomplétion Photon (2026-11-28, branche `recette-v0`)

**Objectif :** accélérer la saisie d'une adresse sans violer la politique Nominatim ni exposer Photon au navigateur.

**Réalisé :** quatre décisions validées et consignées (GPS au Démarrer, import IndexedDB sans suppression, échec avec note, navigation Waze si choisi sinon OS). Nouveau `PhotonClient` avec cache fichier 24 h, clé normalisée + zone, verrou `photon` distinct et limite serveur à 5 résultats. Nouvelle action `autocomplete` protégée par `OriginGuard` et `RateLimiter` (30/min/IP), biais `lat`/`lon` du dépôt, User-Agent identifié et erreurs 400/503 explicites. Côté client, module `autocomplete.js` : 3 caractères, debounce 300 ms, `AbortController`, `listbox` avec flèches/Entrée/Échap, états « Recherche… », « Aucun résultat », « Service indisponible — saisie libre possible ». La sélection injecte directement les coordonnées dans la confirmation ; la saisie libre garde Nominatim. `api.js` accepte désormais un signal d'annulation. Service worker bumpé en `prime-v7`, avec le nouveau module précaché et toujours aucun `/api` en cache.

**Fichiers créés ou modifiés :** `src/Services/PhotonClient.php`, `public/api/index.php`, `config/config.example.php`, `config/config.php` (local, non commité), `public/assets/js/autocomplete.js`, `public/assets/js/api.js`, `public/assets/js/screens/add.js`, `public/assets/css/components.css`, `public/sw.js`, `tests/AutocompleteTest.php`, `tests/PwaTest.php`, `docs/CAHIER_DES_CHARGES.md`, `docs/DECISIONS.md`, `docs/ETAT_PROJET.md`, `docs/JOURNAL.md`, `docs/PLAN.md`.

**Tests :** `php tests/AutocompleteTest.php` : 15 assertions vertes (URL, biais, langue, limite, cache, zone, réponses vides et erreurs). `php tests/PwaTest.php` : 71 assertions vertes. Suite complète : 19 TSP, 18 IA, 32 reconnaissance, 15 autocomplétion, 71 PWA, 0 échec. `php -l` et `node --check` sans erreur. Appel réel au serveur de développement : 5 suggestions avec libellé court, code postal/ville et coordonnées, 200 OK. Détail dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** le premier essai `curl` avec corps échappé dans PowerShell envoyait un JSON invalide (400) ; le corps est passé par un fichier temporaire, sans modifier le code. Le test de normalisation attendait `+` alors que `http_build_query` en RFC 3986 encode les espaces en `%20` ; assertion corrigée.

**Reste à faire :** Phase 10.0 (modèle `Tour` et persistance), puis écran terrain, actions et clôture.

## Phase 10.0 — Modèle `Tour` et persistance (2026-11-28, branche `recette-v0`)

**Objectif :** poser le contrat de données avant l'interface, pour que la reprise iOS et l'historique ne dépendent pas d'un compteur temps réel.

**Réalisé :** module `live-tour.js` avec `Tour`, `Pos`, statuts `planned / in_progress / completed` et statuts d'arrêt `pending / en_route / arrived / done / failed`. Les transitions sont immuables et horodatées ; `failed` exige une note courte ; `serviceS` est déduit de `arrivedAt` → `doneAt` ; les totaux réel, sur place, conduite, écart vs OSRM, livrées et échecs sont recalculés à chaque lecture. Une tournée commencée est restaurée au lancement avec `restoreTour()` avec validation du contrat et plafond à 25 arrêts. Clé `localStorage` dédiée, distincte de la saisie en cours ; aucune coordonnée GPS n'est ajoutée aux préférences. L'invalidation de l'état efface aussi la tournée en cours quand dépôt ou arrêts changent. Service worker bumpé en `prime-v8`.

**Fichiers créés ou modifiés :** `public/assets/js/live-tour.js`, `public/assets/js/storage.js`, `public/assets/js/state.js`, `public/assets/js/app.js`, `public/sw.js`, `tests/live-tour.test.mjs`, `tests/PwaTest.php`, `docs/PLAN.md`, `docs/ETAT_PROJET.md`, `docs/JOURNAL.md`.

**Tests :** `node --test tests/live-tour.test.mjs` : 8 tests verts (contrat, ISO, démarrage, transitions, note obligatoire, totaux, clôture, restauration, distance). `php tests/PwaTest.php` : 72 assertions vertes. `node --check` sans erreur. Aucun `setInterval` dans le modèle.

**Reste à faire :** Phase 10.1 (écran « Tournée en cours ») et Phase 10.2 (actions terrain et navigation).

## Phases 10.1 et 10.2 — Écran terrain et actions (2026-11-28, branche `recette-v0`)

**Objectif :** exécuter la tournée d'une seule main, même après suspension par une application de navigation, sans suivi GPS continu.

**Réalisé :** nouvel écran `#live-screen` avec panneau à trois crans, carte de la prochaine livraison, compteur « livrées / total », durée écoulée recalculée à chaque rendu et liste compacte des étapes. Boutons « Y aller », « Arrivé », « Terminé » et « Échec / Absent » avec annulation 5 s. Navigation par coordonnées vers Waze, Plans ou Google Maps, réglage mémorisé dans `localStorage` (`auto` = Plans sur iPhone, Google Maps ailleurs) ; `navLaunchedAt` est sauvegardé avant `window.location.assign`. Captures GPS ponctuelles au clic uniquement, non bloquantes en cas de refus, avec alerte douce au-delà de 300 m ; Wake Lock facultatif et repris au retour d'onglet. La permission GPS n'est plus demandée au chargement : `geo.js` ne contient aucun `watchPosition` et la capture est déclenchée par le premier « Démarrer » ou un geste explicite. Reprise automatique d'une tournée `in_progress` au lancement, sans redémarrage du chronomètre. Service worker bumpé en `prime-v9`.

**Fichiers créés ou modifiés :** `public/assets/js/live-actions.js`, `public/assets/js/screens/live.js`, `public/assets/js/{app,geo,map,storage}.js`, `public/assets/js/screens/tour.js`, `public/index.php`, `public/assets/css/screens.css`, `public/sw.js`, `tests/PwaTest.php`, `README.md`, `docs/{PLAN,ETAT_PROJET,JOURNAL}.md`.

**Tests :** `php tests/PwaTest.php` : 74 assertions vertes, dont la permission au Démarrer, l'absence de `watchPosition`, l'écran terrain et les trois URL de navigation. `node --test tests/live-tour.test.mjs` : 8/8 ; suites PHP 19 + 18 + 32 + 15 + 74 assertions, 0 échec ; `php -l` et `node --check` sans erreur.

**Problèmes rencontrés et solutions :** le test de non-régression de la recette n°2 point 2 attendait encore le suivi continu ; il a été remplacé par une assertion sur l'absence de `watchPosition` et sur la demande au Démarrer, conformément à la décision validée.

**Reste à faire :** Phase 10.3 (clôture et récapitulatif), puis Phase 11 (historique et calendrier).

## Phase 10.3 — Clôture et récapitulatif (2026-11-28, branche `recette-v0`)

**Objectif :** clôturer à tout moment, archiver la tournée et afficher un récapitulatif cohérent avec les horodatages, sans compteur temps réel.

**Réalisé :** module `history-store.js` avec IndexedDB natif (création du magasin `tours`, index `startedAt`, `saveTour` / `listTours` / `getTour` / `deleteTour`, `navigator.storage.persist()` non bloquant). La clôture confirme si des arrêts restent `pending`, capture `endedAt` / `endPos`, valide le contrat via `restoreTour()` puis archive dans IndexedDB avant d'ouvrir le nouvel écran `#summary-screen`. Si l'archivage échoue (quota, navigation privée), le récapitulatif reste conservé dans `localStorage` et un bouton permet de réessayer ; la tournée n'est jamais perdue. Le récapitulatif affiche réel, sur place, conduite, livrées, échecs, estimation OSRM et écart signé, plus une chronologie horodatée avec les notes d'échec. Service worker bumpé en `prime-v10`.

**Fichiers créés ou modifiés :** `public/assets/js/history-store.js`, `public/assets/js/screens/summary.js`, `public/assets/js/live-actions.js`, `public/assets/js/{app,map,state}.js`, `public/index.php`, `public/assets/css/screens.css`, `public/sw.js`, `tests/history.test.mjs`, `tests/PwaTest.php`, `README.md`, `docs/{PLAN,ETAT_PROJET,JOURNAL}.md`.

**Tests :** `node --test tests/history.test.mjs` : 5 tests verts (export/import, jour local, grille du lundi au dimanche, libellé français, tri). `php tests/PwaTest.php` : 76 assertions vertes, dont l'archivage avant récapitulatif et les appels IndexedDB. Suites Node 13/13, suites PHP sans échec, `php -l` et `node --check` sans erreur.

**Problèmes rencontrés et solutions :** deux assertions statiques étaient trop littérales (`indexedDB.open` alors que le code passe par `globalThis.indexedDB`, et `export function` pour une fonction `async`) ; elles ont été alignées sur le code réel, sans modifier le comportement. Le tri de l'historique utilise désormais `endedAt` pour départager deux tournées commencées le même jour.

**Reste à faire :** Phase 11 (historique et calendrier), puis recette finale V1.

## Phase 11 — Historique et calendrier (2026-11-28, branche `recette-v0`)

**Objectif :** retrouver les tournées terminées sur le téléphone, sans serveur ni suivi GPS, avec un parcours lisible et des données exportables.

**Réalisé :** nouvel écran `#history-screen` accessible depuis l'accueil et le récapitulatif. Le calendrier affiche six semaines commençant un lundi, un libellé de mois en français, des pastilles d'intensité (1, 2, 3+ tournées), la sélection d'un jour et la liste des tournées de ce jour. Le détail montre la carte ordonnée (dépôt et arrêts repris du modèle `Tour`, y compris après rechargement), la chronologie horodatée, les totaux réel / sur place / conduite / livrées / échecs / écart OSRM et une suppression définitive confirmée. L'export JSON télécharge ou copie une charge utile versionnée ; l'import valide le contrat et insère en une seule transaction sans rien supprimer. Une migration unique reprend la dernière tournée `completed` de `localStorage` vers IndexedDB avec un marqueur, sans effacer la clé source. `navigator.storage.persist()` est demandé une fois au lancement, sans blocage. Service worker bumpé en `prime-v11`.

**Fichiers créés ou modifiés :** `public/assets/js/history-actions.js`, `public/assets/js/screens/history.js`, `public/assets/js/{history-store,app,map,state}.js`, `public/assets/js/screens/{home,summary}.js`, `public/index.php`, `public/assets/css/screens.css`, `public/sw.js`, `tests/history.test.mjs`, `tests/PwaTest.php`, `README.md`, `docs/{PLAN,ETAT_PROJET,JOURNAL,TESTS}.md`.

**Tests :** `node --test tests/history.test.mjs` : 6 tests verts, dont la migration sans suppression de la clé source. `php tests/PwaTest.php` : 78 assertions vertes (calendrier, export/import, suppression confirmée, migration, modules précachés). Suites Node 14/14, suites PHP sans échec, `php -l` et `node --check` sans erreur.

**Problèmes rencontrés et solutions :** deux assertions statiques devaient suivre l'évolution du code : la migration lit volontairement `localStorage` (le test vérifie désormais l'absence de `removeItem`) et le conteneur `.history-grid` n'avait pas de règle CSS dédiée. La carte ignorait `lon` sur les dépôts et arrêts archivés : les coordonnées sont maintenant normalisées, avec repli sur les arrêts de la tournée pour un écran non vide après rechargement.

**Reste à faire :** recette finale V1 sur HTTPS (iPhone PWA et Android Chrome), Lighthouse 100/100/100 et 0 erreur console.

## Recette finale V1 — navigateur et correctif de panneau (2026-11-28, branche `recette-v0`)

**Objectif :** valider l'extension V1 sur une origine HTTPS, corriger les défauts visibles et figer la version.

**Réalisé :** tunnel Cloudflare relancé, `allowed_origins` et `app.public_url` alignés sur la nouvelle URL, HTTPS confirmé (HTTP 200). Parcours complet dans le navigateur intégré : ouverture de l'historique, import d'un JSON de tournée, calendrier de novembre 2026, liste du 28, détail avec 3 marqueurs (dépôt + 2 arrêts), chronologie, totaux et note d'échec, suppression confirmée puis état vide. Lighthouse renvoie 100 en accessibilité, bonnes pratiques et SEO ; la console ne contient aucune erreur. Une trace de chargement ne montre qu'une tâche longue de 160 ms. Défaut trouvé et corrigé : le bouton « Historique des tournées » était masqué par le pied ancré du panneau à 25 % ; une marge basse de 48 px a été ajoutée à la zone défilante et le clic physique a été revérifié après correction. Service worker bumpé en `prime-v12`.

**Fichiers modifiés :** `public/assets/css/screens.css`, `public/sw.js`, `tests/PwaTest.php`, `README.md`, `docs/{ETAT_PROJET,JOURNAL,PLAN,TESTS}.md`.

**Tests :** suites PHP et Node inchangées et vertes (19 + 18 + 32 + 15 + 78 assertions PHP, 14 tests Node), `php -l` et `node --check` sans erreur.

**Problèmes rencontrés et solutions :** le tunnel lancé avec un délai de 120 s a expiré pendant l'analyse ; il a été relancé avec une durée suffisante, puis arrêté après la recette. Le navigateur refusait les origines HTTP locales (HTTPS-first) : toute la vérification a donc été faite sur l'URL HTTPS du tunnel. Le score de performance Lighthouse n'est pas produit par l'outil de navigateur disponible ; seule une trace de chargement a été analysée.

**Reste à faire :** validation physique sur iPhone (PWA installée) et Android Chrome avec une nouvelle URL de tunnel, puis signature de la recette client. Aucun push effectué, aucun remote configuré.

## Recette n°3 — point 1 : sauvegarde GitHub (2026-11-28)

**Objectif :** figer l'état validé sur téléphone avant les corrections.

**Réalisé :** tag annoté `v1.0.0-rc1` sur `02a6b06` sans réécriture d'historique, remote `origin` ajouté vers le dépôt privé `HamdiSouissi/prime-logistics`, branches `master` et `recette-v0` ainsi que les tags `v0.1.1` et `v1.0.0-rc1` poussés. Vérification avant push : `config/config.php` ignoré, `storage/` ne contient que des `.gitkeep`, les exemples de configuration ont des clés vides, aucun secret détecté dans les fichiers suivis.

**Tests :** `git status` propre, `git ls-remote` conforme.

**Reste à faire :** points 2 à 9 de la recette n°3.

## Recette n°3 — point 2 : panneau bas à deux crans 60/20 (2026-11-28)

**Objectif :** position par défaut à 60 % de la hauteur visible, position réduite à 20 %, geste et poignée, clavier au-dessus, même comportement sur tous les écrans.

**Cause du défaut précédent :** la demande « 50 % » avait été codée uniquement comme une valeur de décalage JavaScript (`medium: 0.4` dans un panneau haut de 90dvh) ; le CSS continuait à imposer `height: 90dvh` et `transform: translateY(40dvh)`. Le résultat visible dépendait donc de la hauteur du panneau, pas du pourcentage demandé, et le cran n'était jamais recalculé en hauteur réelle. La nouvelle implémentation supprime les trois crans et pilote directement `--sheet-height` / `--sheet-height-dvh`.

**Réalisé :** deux crans seulement (`full` 60 %, `reduced` 20 %), 60 % au lancement, bascule par poignée, suivi du doigt en `translateY`, aimantation ressort 300 ms, geste rapide vers le haut pour passer à 60 %, geste vers le bas pour réduire, contenu qui défile à l'intérieur et panneau qui descend seulement quand la liste est en haut, calage au-dessus du clavier via `visualViewport` puis retour au cran précédent. La carte recalcule ses marges via `onSheetPositionChange`. Le service worker passe en `prime-v13`.

**Fichiers modifiés :** `public/assets/js/ui/sheet.js`, `public/assets/css/screens.css`, `public/sw.js`, `tests/PwaTest.php`, `README.md`, `docs/ETAT_PROJET.md`.

**Tests :** 78 assertions PHP vertes, `node --check` sans erreur. Vérification navigateur HTTPS à 320 px de large : hauteur initiale 60 % (407/678 px), réduction à 20 % (136/678 px), retour à 60 %, pied ancré à l'intérieur de la zone visible, 0 erreur console.

**Reste à faire :** points 3 à 9 de la recette n°3.

## Recette n°3 — point 3 : liste complète et statuts du mode tournée (2026-11-28)

**Objectif :** afficher départ, tous les arrêts et retour dans l'ordre, avec un cercle d'état et les heures locales.

**Réalisé :** l'écran « Tournée en cours » ne masque plus les points traités. La liste complète contient le dépôt au départ, les arrêts numérotés et le dépôt au retour. Chaque ligne porte un marqueur : bleu pulsant pour le point en cours avec fond `#EFF4FF`, vert avec coche et adresse barrée pour « Livré à hh:mm », rouge avec croix, adresse barrée, heure et note pour l'échec, orange numéroté pour les points à venir. Le point suivant est mis en avant et la liste défile en douceur pour le garder visible. Les boutons d'action sont intégrés à la ligne active. Les durées restent dérivées des horodatages, sans compteur temps réel.

**Fichiers modifiés :** `public/assets/js/screens/live.js`, `public/assets/css/screens.css`, `tests/PwaTest.php`.

**Tests :** 78 assertions PHP vertes, 14 tests Node verts, `node --check` sans erreur, rechargement HTTPS sans erreur console.

**Reste à faire :** points 4 à 9 de la recette n°3.

## Recette n°3 — point 4 : enchaînement des boutons terrain (2026-11-28)

**Objectif :** rendre les actions cohérentes avec l'état d'arrivée et préserver une annulation exacte.

**Réalisé :** avant « Arrivé », « Y aller » et « Arrivé » sont actifs, tandis que « Terminé » et « Échec / Absent » restent visibles, grisés, `aria-disabled="true"` avec l'aide « Disponible après Arrivé ». Après arrivée, « Terminé » devient vert et « Échec / Absent » rouge avec une animation courte d'activation, « Arrivé » affiche « Arrivé à hh:mm » et « Y aller » se grippe. Les boutons désactivés ne déclenchent aucune action. L'annulation du toast restaure toujours l'objet `liveTour` exact d'avant l'action, donc les statuts et les boutons reviennent à leur état précédent.

**Fichiers modifiés :** `public/assets/js/screens/live.js`, `tests/PwaTest.php`.

**Tests :** 78 assertions PHP vertes, `node --check` sans erreur.

**Reste à faire :** points 5 à 9 de la recette n°3.

## Recette n°3 — point 5 : feuille de choix de navigation (2026-11-28)

**Objectif :** au premier « Y aller », proposer Waze, Plans et Google Maps dans une feuille Épure, puis mémoriser le choix.

**Réalisé :** la feuille « Ouvrir l’itinéraire avec » affiche trois lignes de 64 px avec pastille d'initiale aux couleurs des marques, nom et description demandée, sélection entourée avec coche et case « Mémoriser mon choix » cochée par défaut. Plans n'apparaît que sur iPhone/iPad. Le bouton « Y aller » ouvre directement l'application retenue ; les appuis suivants utilisent le choix mémorisé et un lien « Changer d’application » sous le bouton rouvre la feuille. Le réglage reste accessible depuis « Navigation ». Aucun logo tiers n'a été introduit : les pastilles d'initiale servent de solution de repli conforme à la demande.

**Fichiers modifiés :** `public/assets/js/live-actions.js`, `public/assets/js/screens/live.js`, `public/assets/css/phase7bis.css`, `tests/PwaTest.php`.

**Tests :** 78 assertions PHP vertes, `node --check` sans erreur, rechargement HTTPS sans erreur console.

**Reste à faire :** points 6 à 9 de la recette n°3.

## Recette n°3 — point 6 : couleurs de la carte selon la progression (2026-11-28)

**Objectif :** faire correspondre marqueurs et tracés aux statuts de la liste, y compris après rechargement et hors ligne.

**Réalisé :** les marqueurs reprennent les couleurs de la liste : vert + coche, rouge + croix, bleu agrandi avec pulsation, orange numéroté, dépôt noir. Le tracé est découpé par tronçon : vert fin et translucide pour le parcouru, bleu épais pour le tronçon en cours, orange pour le restant, retour au dépôt inclus. La couleur des segments a une transition de 300 ms et la carte effectue un `panTo` animé vers le point actif. Chaque `plan.legs[].geometry` est enregistrée à la planification et conservée dans le modèle `Tour`, donc les couleurs survivent à la reprise et au mode hors ligne. Le service worker passe en `prime-v14`.

**Fichiers modifiés :** `src/Services/OptimizationService.php`, `public/assets/js/map.js`, `public/assets/css/components.css`, `public/sw.js`, `tests/{PwaTest,TspSolverTest}.php`, `docs/DECISIONS.md`, `README.md`, `docs/ETAT_PROJET.md`.

**Tests :** 78 assertions PHP et 19 assertions TspSolver vertes, `node --check` et `php -l` sans erreur. ADR-018 documente le choix de géométrie sans appel OSRM supplémentaire (deux appels conservés).

**Reste à faire :** points 7 à 9 de la recette n°3.

## Recette n°3 — point 7 : preuves de recette terrain (2026-11-28, branche `recette-v0`)

**Objectif :** parcourir une tournée de quatre adresses dans Chrome en vue mobile avec position simulée, horodater chaque action et produire les captures demandées, du démarrage au récapitulatif et à l'historique.

**Réalisé :** dix-neuf événements horodatés et quatorze captures sont archivés dans `docs/preuves/recette3-point7/`. Le parcours couvre le démarrage au dépôt, la feuille de navigation, l'ouverture de Google Maps, l'arrivée et la livraison du premier arrêt, l'annulation depuis le toast puis la reprise, l'échec avec note « Client absent sur place », le rechargement sans cache en pleine tournée, le refus de position (action conservée sans coordonnée), la clôture, le récapitulatif 10:37 → 10:40 et le détail dans le calendrier du 28 novembre. La timeline conserve les couleurs vert, rouge, orange et bleu pulsé demandées.

**Anomalie corrigée :** le premier « Y aller » court-circuitait la feuille de choix du point 5 via `chooserShown: true`. L'appel dans `public/assets/js/screens/live.js` est simplifié et une assertion anti-régression est ajoutée à `tests/PwaTest.php`.

**Fichiers modifiés :** `public/assets/js/screens/live.js`, `tests/PwaTest.php`, `docs/TESTS.md`, `docs/ETAT_PROJET.md`, `docs/preuves/recette3-point7/*`.

**Tests :** 78 assertions PHP et 19 assertions TSP vertes, `node --check`, `php -l`, `git diff --check` sans erreur ; parcours réel conduit sans erreur console.

**Reste à faire :** points 8 et 9 de la recette n°3, puis validation physique avant fusion et tag `v1.0.0`.

## Recette n°3 — point 2 : preuves du panneau 60/20 à trois largeurs (2026-11-28, branche `recette-v0`)

**Objectif :** confirmer sur téléphone le remplacement du faux cran 50 % par deux hauteurs réelles 60 % / 20 %, sur accueil, ajout d'adresses, tournée planifiée, tournée en cours et historique, avec capture du clavier.

**Réalisé :** 33 captures JPEG archivées dans `docs/preuves/recette3-point2/` : 360 / 393 / 430 px, cinq écrans en deux crans plus une capture clavier par largeur. La hauteur du panneau passe bien de 468 px (60 % de 780 px) à 156 px (20 %) dans les écrans à feuille basse ; l'écran d'ajout est une feuille modale sans poignée et conserve l'état sous-jacent du panneau d'accueil. Le relevé DOM confirme `scrollHeight = innerHeight` dans les 33 cas (780 px, ou 500 px avec le clavier simulé) et `scrollWidth = largeur émulée`.

**Cause du défaut initial rappelée :** le « 50 % » n'était qu'un décalage JavaScript (`medium: 0.4`) appliqué à une feuille CSS figée à `90dvh` et translateY(40dvh) ; la hauteur visible n'était jamais recalculée. Le contrôleur pilote désormais directement `--sheet-height` / `--sheet-height-dvh`.

**Fichiers modifiés :** `docs/TESTS.md`, `docs/ETAT_PROJET.md`, `docs/preuves/recette3-point2/*`.

**Tests :** relevé navigateur HTTPS en vue mobile, DPR 2, 33 captures ; aucune erreur console, aucun défilement vertical ou horizontal de la page.

**Reste à faire :** points 8 et 9 de la recette n°3, puis validation physique avant fusion et tag `v1.0.0`.

## Recette n°3 — point 8 : Lighthouse Mobile Performance (2026-11-28, branche `recette-v0`)

**Objectif :** mesurer Performance en mode Mobile et, si le score est inférieur à 90, identifier trois causes et appliquer le correctif simple.

**Réalisé :** score 86/100 avant correction (LCP 3,73 s, TBT 70 ms, CLS 0, Speed Index 4,5 s), 87/100 après (LCP 3,66 s, TBT 40 ms, CLS 0, Speed Index 4,3 s). Les trois causes relevées sont la tuile de carte `@2x` découverte tardivement, les sept feuilles CSS bloquantes et l'absence d'en-tête de cache sur le serveur PHP du tunnel. Le relevé est archivé dans `docs/preuves/recette3-point8/lighthouse-mobile.md`.

**Correctif appliqué :** préconnexion aux hôtes de tuiles dans `public/index.php`, calculée depuis la configuration sans exposer la clé. Le score reste sous 90 : les deux autres causes sont structurelles ou propres au serveur de recette, et sont documentées plutôt que appliquées pendant la validation.

**Tests :** `php -l public/index.php` OK, 78 assertions PHP vertes, `git diff --check` sans erreur de contenu.

**Reste à faire :** point 9 de la recette n°3, puis validation physique avant fusion et tag `v1.0.0`.

## Recette n°3 — point 9 : service worker prime-v15 (2026-11-28, branche `recette-v0`)

**Objectif :** renouveler le précache après la modification de la coquille faite au point 8 et garder la documentation et les tests synchronisés.

**Réalisé :** `public/sw.js` passe en `prime-v15` (constante `VERSION` et commentaire), `tests/PwaTest.php` vérifie la nouvelle version dans ses deux assertions dédiées, `README.md` annonce `prime-v15` dans la commande de test et la description du précache, `docs/ETAT_PROJET.md` est aligné. L'historique du journal conserve la mention `prime-v14` au point 6 car c'était la version en vigueur à ce moment-là.

**Tests :** 78 assertions PHP vertes, `node --check public/sw.js` OK, `git diff --check` sans erreur de contenu.

**Reste à faire :** validation physique par le client avant fusion de `recette-v0` dans `master` et création du tag `v1.0.0`.

## Recette n°3 — compte rendu final (2026-11-28, branche `recette-v0`)

**Objectif :** livrer les neuf points de la recette, pousser les commits et tags, puis s'arrêter avant toute fusion ou tag définitif.

**Réalisé :** points 1 à 9 terminés. Le tableau détaillé (état, commit ou tag, preuve) est archivé dans `docs/TESTS.md`, section « Recette n°3 — compte rendu final des points 1 à 9 ». Les preuves matérielles sont rangées dans `docs/preuves/recette3-point2/` (33 captures), `docs/preuves/recette3-point7/` (14 captures et trace) et `docs/preuves/recette3-point8/` (relevé Lighthouse). Les commits locaux sont poussés sur `origin` après ce compte rendu.

**Tests :** 78 assertions PHP vertes, `node --check public/sw.js` OK, `git diff --check` sans erreur de contenu.

**Reste à faire :** uniquement au client — validation physique sur iPhone et Android Chrome, puis fusion de `recette-v0` dans `master` et création du tag `v1.0.0`. Aucune action supplémentaire côté développement.

## V1.0.0 — validation physique, fusion et livraison (2026-11-28)

**Objectif :** clore la recette n°3 après la validation physique sur téléphone, intégrer `recette-v0` dans `master` et repérer la version livrée.

**Réalisé :** validation physique confirmée par le client. Fusion de `recette-v0` dans `master` avec `--no-ff` et le message « V1.0.0 » (commit `073c80d`, parents `ae0cf3e` et `745a4c9`). Deux conflits de documentation (`docs/ETAT_PROJET.md`, `docs/JOURNAL.md`) résolus en conservant l'historique des deux branches. Tag annoté `v1.0.0` créé sur le commit de fusion. `master` et le tag poussés sur `origin`. La branche `recette-v0` est conservée.

**Contrôles avant fusion :** 78 assertions PHP vertes, `git diff --check` sans erreur, aucun marqueur de conflit résiduel, arbre de travail propre.

**Fichiers modifiés après livraison :** `docs/ETAT_PROJET.md` (statut « V1.0.0 livrée ») et `docs/JOURNAL.md` (présente entrée).

**Reste à faire :** mise en ligne de `v1.0.0` selon le calendrier du client ; aucune action de développement en attente.

## Livraison V1.0.0 (2026-11-28)

**Objectif :** fusionner la recette n°3 validée dans `master`, créer le tag définitif et pousser le dépôt privé.

**Réalisé :** fusion `--no-ff` de `recette-v0` dans `master` (`073c80d`, message `V1.0.0`), tag annoté `v1.0.0`, pushes de `master` et des tags. Suivi de livraison dans `b8c0202`. Branche `recette-v0` conservée pour la recette suivante.

**Reste à faire :** aucune sur V1.0.0 ; la recette n°4 repart de `recette-v0` sans nouveau tag.

## Recette n°4 — diagnostic et correctif du panneau bloqué (2026-11-28, branche `recette-v0`)

**Objectif :** trouver la cause du panneau à ~10 % sur téléphone réel et de l'application figée au toucher avant toute correction, puis produire des preuves et s'arrêter pour validation client.

**Diagnostic :** `caches.keys()` montre `prime-v4-shell` et `prime-v15-shell` ; `caches.match()` renvoie les fichiers v4 en priorité. Le cache v4 contient `sheet--collapsed`, `max-height: min(58dvh, 560px)`, `.sheet--collapsed .sheet-scroll { max-height: 132px; }` et un `setPointerCapture()` sans `lostpointercapture`. Mesure avec ces caches : panneau 284,2 px pour `innerHeight = 700`, aucune erreur console, `dvh` supporté. Hypothèse (a) retenue comme cause racine ; (b) et (c) aggravants confirmés par la mesure sans service worker (420 px de hauteur mais 140 px visibles à cause du `translateY`).

**Correctif appliqué :** `public/sw.js` passe en `prime-v16` : HTML réseau d'abord, tous les CSS/JS appelés avec `?v=v16`, clé canonique par chemin construite avec `new URL(raw, self.location.href)`, aucun `caches.match(request)`, purge des anciens caches à l'activation et réponse `VERSION` pour le diagnostic. `public/index.php` porte la même constante et n'active `?debug=1` qu'en `dev` ; `ui/debug.js` affiche erreurs JS, versions SW/fichiers, noms de caches, hauteurs et support `dvh` dans un encart `pointer-events: none`. `ui/sheet.js` calcule hauteur et décalage en pixels depuis `visualViewport.height`, recalcule par un seul `requestAnimationFrame` avec garde-fou, relâche la capture sur `pointerup`/`pointercancel`/`lostpointercapture` et limite `touch-action: none` à la poignée et à l'en-tête. `ui/overlay.js` rend les superpositions inertes à la fermeture avec délai de secours ; `ui/dialog.js`, `ui/action-sheet.js` et `ui/focus-trap.js` l'utilisent. Procédure Android `chrome://inspect` documentée dans le README.

**Fichiers créés :** `public/assets/css/debug.css`, `public/assets/js/ui/debug.js`, `public/assets/js/ui/overlay.js`, `tests/touch-sheet.test.mjs`.

**Fichiers modifiés :** `public/index.php`, `public/sw.js`, `public/assets/js/app.js`, `public/assets/js/ui/{sheet,dialog,action-sheet,focus-trap}.js`, `public/assets/css/{screens,components}.css`, `tests/PwaTest.php`, `README.md`, `docs/{TESTS,ETAT_PROJET,JOURNAL}.md`.

**Deuxième cause trouvée pendant les tests :** `canonicalKey()` appelait `new URL()` sur un chemin relatif sans base, ce qui faisait échouer `event.waitUntil(precache())` et empêchait l'`activate` de purger `prime-v4-shell`. La base `self.location.href` est ajoutée et verrouillée par une assertion PHP ; la sonde CDP confirme alors `active: "activated"` et la disparition de l'ancien cache. Un autre défaut de harnais CDP (identifiants de commande dérivés de `Date.now()`) et un défaut de geste (`lostpointercapture` de la capture implicite du toucher remontant à l'en-tête) ont aussi été corrigés et documentés.

**Tests :** 91 assertions PHP vertes, 40 assertions tactiles CDP vertes (vrais `Input.dispatchTouchEvent`, CPU x4, 360/393/430 px, 60 % au lancement, appui poignée, glissement 20 % et retour 60 %, bouton applicatif cliquable après chaque geste, mise à jour v4 → v16, `dvh` simulé absent, aucune erreur JavaScript). `node --check` et `git diff --check` verts. Preuves dans `docs/preuves/recette4/`.

**Reste à faire :** committer et pousser sur `recette-v0`, puis s'arrêter pour validation physique par le client.

## Recette n°5 — six points signalés sur iPhone (2026-11-28, branche `recette-v0`)

**Objectif :** diagnostiquer puis corriger six points remontés sur iPhone 14 Pro / iOS 27.2.1, avec un commit par point, des preuves WebKit et un compte rendu ; s'arrêter ensuite sans fusion ni tag.

**Diagnostic :** le panneau réduit était bloqué par trois causes cumulées — pied absolu `z-index: 2` recouvrant la bande visible de 170 px, toast interactif masquant le titre, et `pointerup` WebKit sur texte en `touch-action: none` ne synthétisant pas toujours de `click`. Le tracé ne changeait que les marqueurs car `pointsOf()` ignorait `legs[].geometry` (tableau plat au lieu de GeoJSON), `drawSegments()` recevait des arrêts sans statut et `clearLayers()` recréait les `<path>` à chaque rendu, annulant la transition. Les boutons rouges affichaient `#C2312B` sur `#C2312B` (1,00:1) à cause de `.btn--danger:not(:disabled)` en spécificité 0,2,0 écrasant le blanc. Les défilements venaient de `scrollIntoView()` non bornés et de `100dvh`, et les adresses n'étaient ni plafonnées ni en grille.

**Réalisé :** point 3 (`cc12d28`) tracé par tronçon vert / bleu / orange avec fondu 300 ms et six captures d'une tournée de 4 points ; point 1 (`141a27b`) panneau réduit réprojetable par appui ou glissement, 10 cycles de chaque ; point 2 (`271d157`, complété par `10bf996`) boutons rouges blancs, inventaire WCAG de 50 états et bouton « Supprimer » de confirmation rouge ; point 4 (`d445cc7`) page fixe, seul le scroller défile avec dégradé, contenu masqué en 20 %, vérifié à 360 / 393 / 430 px avec 3 et 15 adresses ; point 5 (`092ac23`) adresses en deux lignes plus ellipse, grille et actions pleine largeur ; point 6 (`798b120`) service worker aligné sur `prime-v17` / `v17`, y compris le repli `app.js` et la sonde CDP.

**Tests :** 94 assertions PHP, 7 tests unitaires Node, 25 + 44 + 50 + 108 + 18 assertions WebKit, 40 assertions tactiles CDP, soit 386 assertions, 0 échec. `node --check` sur tous les `.js`/`.mjs` et `git diff --check` verts. Détail, causes exactes, tableau des contrastes et liste des preuves dans `docs/TESTS.md` ; captures et JSON dans `docs/preuves/recette5/`.

**Fichiers créés :** `public/assets/js/route-style.js`, `tests/route-style.test.mjs`, `tests/route-map.test.mjs`, `tests/webkit-sheet.test.mjs`, `tests/button-contrast.test.mjs`, `tests/layout-responsive.test.mjs`, `tests/address-layout.test.mjs` et les preuves associées.

**Reste à faire :** pousser `recette-v0`, puis s'arrêter. Aucune fusion vers `master`, aucun nouveau tag ; la validation physique sur le téléphone du client reste seule décision finale.

## Phase 8 bis — D · Clarté iOS (2026-11-28, branche `recette-v0`)

**Objectif :** appliquer uniquement la refonte visuelle décrite dans `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md` (arbitrages A1–A14), sans toucher aux fonctionnalités des phases 9 à 11, puis livrer un seul commit.

**Réalisé :** `tokens.css` réécrit avec tous les jetons du DESIGN §4 et aucune couleur littérale dans les autres feuilles ; `grep '#FF4F00'` vide dans `public`. Panneau à 70 % par défaut, cran réduit 200–236 px, aimantation 420 ms `cubic-bezier(.32,.72,0,1)`, poignée cliquable/glissable, contenu seul défilant, pied ancré avec safe-area, carte assombrie de 15 % à la saisie et insets Leaflet égaux à la hauteur visible. Capsule haute unique `ui/island.js` avec file d'attente, germe central, actions, rôles et spinner ; tous les anciens toasts y passent, y compris installation, nouvelle version, annulation 5 s et erreurs. Composant `ui/stats.js` (container queries, `--n`, `clamp(13px…20px)`, repli `fitText()`) utilisé sur l'accueil Arrêts · Départ · Distance · Fin prévue. Marqueurs dépôt noir, domicile blanc bordé noir, arrêts rouges, à vérifier jaune, livrés gris avec coche, prochain agrandi avec halo ; tracé noir 5 px sur halo blanc 10 px, en cours noir 7 px sur halo 11 px, reste pointillé à 60 %, aperçu en épingle rouge. Écran Réglages avec deux actions actives (« Actualiser l'application », « À propos ») et sept lignes désactivées « Bientôt » ; barre verre Historique · Réglages · Partager, meta iOS `black-translucent`, manifest `standalone`, icônes SVG 30 px et PNG régénérés. Lot CSS/JS aligné sur `prime-v18` / `v18` partout, y compris service worker, README, tests et sondes.

**Fichiers créés :** `public/assets/js/screens/settings.js`, `public/assets/js/ui/island.js`, `public/assets/js/ui/stats.js`, `tests/visual-phase8bis.test.mjs`, `docs/preuves/phase8bis/{accueil,capsule,reglages}-{360,390}.png` et `resultats.json`.

**Tests :** 102 assertions PHP, 21 tests Node, 37 assertions WebKit du tracé, 45 du panneau, 108 de mise en page, 18 des adresses, 50 des contrastes, 40 tactiles CDP et 23 du nouveau test visuel 360 / 390 px, soit 423 assertions et 21 tests, 0 échec. `node --check`, `php -l`, `git diff --check` et `git grep '#FF4F00'` verts. Détail dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** attentes d'anciennes versions (60/20 %, temporisations 360 ms, rouge/orange, `prime-v17`) alignées sur la refonte ; ordre des halos Leaflet non garanti, comparé après tri ; horodatage du test `toPos()` rendu déterministe ; libellé de chiffre maintenu à 12 px comme prévu par le DESIGN (seule la valeur est dans `clamp(13px…20px)`) ; sonde visuelle replacée sur un seul contexte WebKit pour éviter une seconde installation du service worker ; rouge de marque `#FC1723` aligné sur `#E5202E` puis PNG régénérés. Le léger débordement de 4 px observé avant la correction de marge a disparu à 360 et 390 px.

**Correctif après validation (commit séparé « Phase 8 bis — correctifs ») :** `mapInsets()` utilisait `covered + 24` comme marge de sécurité ; `paddingBottomRight` est désormais exactement la hauteur visible du panneau, comme exigé par le DESIGN §2, avec verrou dans `tests/PwaTest.php`. Les trois autres points annoncés étaient conformes : capsule d'installation haute sans bandeau, point B du chargeur `#D11F2B` = `--color-stop`, lignes futures des Réglages visibles et désactivées « Bientôt ».

**Dernière action du lot :** commit unique « Phase 8 bis — Design Clarté iOS », puis arrêt immédiat ; validation physique sur iPhone laissée au client. Aucune fusion vers `master`, aucun nouveau tag, aucune phase 9 à 11.

## Phase 9 — Recherche, carnet de lieux connus et scan caméra (2026-11-28, branche `recette-v0`)

**Objectif :** appliquer le périmètre « Recherche + carnet + scan (Recommandé) » de `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md`, avec l'autocomplétion Photon existante comme socle, sans phase 10/11, en un seul commit `Phase 9 — Recherche, carnet, scan`.

**Décisions reprises :** IGN sans clé (client avec clé optionnelle et repli Photon), Gemini déjà configuré (lecture vision réelle et chemin sans clé testé), aucune clé ni secret ajouté au dépôt, lot CSS/JS aligné sur `prime-v19` / `v19`, aucune fusion ni tag.

**Réalisé :** table d'abréviations partagée PHP/JS (`config/abbreviations.php`, module généré) ; proxy `search_addresses` interrogeant IGN `index=address,poi` et Photon en parallèle via `curl_multi`, avec cache fichier, throttle, User-Agent identifié, fusion, déduplication à moins de 50 m et priorité IGN en France ; Nominatim reste réservé à la saisie libre. Carnet IndexedDB (`places`, `tours`, `learning`) avec repli mémoire, `navigator.storage.persist()` au premier ajout, classement favoris > score, mise à jour à moins de 50 m et limite 500 sans toucher aux favoris. Écran Ajouter : 3 lieux connus puis 5 résultats réseau, badges A3, partie tapée en gras, distance au dépôt, choix sans second géocodage, collage de coordonnées ou de lien Google Maps, appui long sur la carte, bouton caméra 44 px et carte « ✦ Corrigé par l'IA ». Réglages : « Lieux connus » actif avec nombre, gestion, favoris, suppression unitaire et « Tout effacer ». Scan : `ui/scan.js` (1600 px, JPEG 0,8), action `scan_address` (2 Mo max, 10/min/IP), lecture Gemini en mémoire avec validation JSON stricte, sans photo stockée ni journalisée, permission caméra limitée à cette origine. Toutes les notifications de lecture et d'erreur passent par la capsule haute A2.

**Fichiers créés :** `config/abbreviations.php`, `scripts/generate-abbreviations.php`, `public/assets/js/abbreviations.js`, `src/Support/{Abbreviations,HttpMultiClient,HttpMultiClientInterface}.php`, `src/Services/{AddressSearchService,GeminiVisionClient,AddressScanService}.php`, `public/assets/js/ui/scan.js`, `tests/{SearchScanTest.php,place-book.test.mjs,add-phase9.test.mjs}` et `docs/preuves/phase9/`.

**Tests :** 106 assertions PHP, 33 tests unitaires Node, 40 assertions tactiles CDP, 45 du panneau WebKit, 23 de la visuelle 360/390 px (attente des trois actions actives alignée sur la Phase 9) et 13 contrôles WebKit du nouvel écran Ajouter, 0 échec. Appels réels vérifiés : `search_addresses` renvoie bien un résultat IGN sans clé ; `scan_address` renvoie `found: false` sur une image 1×1 sans journaliser la photo. `node --check`, `php -l` et `git diff --check` verts. Détail dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** le client Gemini typait `HttpClient` concret, bloquant le transport factice des tests ; il accepte désormais `HttpClientInterface`. Le filtre de données personnelles laissait passer « Appeler Jean » ; une règle explicite sur les verbes d'appel a été ajoutée. Le quota par défaut de l'API était 10/min pour toutes les actions inconnues ; les valeurs `search_addresses` 30 et `scan_address` 10 sont maintenant des valeurs par défaut alignées sur `config.example.php`. `Permissions-Policy` interdisait la caméra ; elle est passée à `camera=(self)`. Les sondes WebKit ne pouvaient pas intercepter `/api` à cause du service worker : la nouvelle sonde le bloque pour tester l'UI avec des réponses contrôlées. Les captures `recette4`/`recette5` régénérées par les suites ont été remises à leur version commitée.

**Dernière action du lot :** commit unique `Phase 9 — Recherche, carnet, scan` sur `recette-v0`, puis arrêt immédiat. Validation physique sur iPhone (recherche « orly terminal 3 », « cdg terminal 1 », « CDG », Parme ; carnet en mode avion ; scan d'étiquette) laissée au client. Aucune fusion vers `master`, aucun nouveau tag, aucune phase 10/11.

## Correctifs recherche Phase 9 — acceptation (2026-11-28, branche `recette-v0`)

**Objectif :** corriger les cas de recherche signalés après la livraison (`Orly`, `CDG`, `Parme`) et ajouter le geste de suppression/épinglage manquant, sans entamer la Phase 10 ni toucher à l'historique Git.

**Réalisé :** `config/abbreviations.php` passe à 54 entrées (`cdg`/`roissy`, `orly t1`…`t4`, `orly terminal 1`…`4`, `t1`…`t3`, `t2a`…`t2g`) et ajoute les alias de villes italiennes/françaises ; `Abbreviations::expand()` développe les variantes multi-mots et `normalize()` supprime les accents de façon déterministe. `config/landmarks.php` recense 21 lieux vérifiés (terminaux CDG, Orly 1-4, gares parisiennes) avec source en commentaire, servis en tête par `src/Support/Landmarks.php` avec icône POI. `AddressSearchService` envoie maximum deux variantes par lot (requête d'origine puis requête développée, IGN et Photon en parallèle), accepte les POI IGN sans `label`, classe par pertinence avec bonus de proximité dépôt, départage IGN à score égal, pénalise les résultats manquant un mot distinctif, déduplique à moins de 50 m et utilise un cache `search:v3:`. Un dernier recours Nominatim, limité aux adresses explicites contenant un numéro et une ville italienne, compense l'indisponibilité de Photon sans transformer l'autocomplétion. Le badge distingue IGN, Photon, OSM et les lieux de référence. Côté interface, une suggestion « lieu connu » se glisse à gauche pour Supprimer (fond rouge), à droite pour Épingler/Désépingler ; la suppression est annulable 5 s dans la capsule haute, avec menu `⋯` et appui long 500 ms comme alternative accessible. Le carnet est rafraîchi après chaque action. Le lot CSS/JS passe à `prime-v20` / `v20` pour que les appareils déjà en `v19` reçoivent le correctif.

**Fichiers créés :** `config/landmarks.php`, `src/Support/Landmarks.php`, `scripts/verify-search-live.php`, `tests/fixtures/search-responses.json`, `tests/known-place-swipe.test.mjs`, `docs/preuves/phase9/swipe-resultats.json`. **Fichiers modifiés :** `config/abbreviations.php`, `src/Support/Abbreviations.php`, `src/Services/AddressSearchService.php`, `public/assets/js/{abbreviations,autocomplete}.js`, `public/assets/js/screens/add.js`, `public/assets/css/components.css`, `public/index.php`, `public/sw.js`, `public/assets/js/app.js`, `tests/{SearchScanTest.php,place-book.test.mjs,PwaTest.php,touch-sheet.test.mjs}`, `README.md` et les docs d'état/test.

**Tests :** 220 assertions PHP réparties sur six suites, 38 tests Node natifs dont 15 assertions WebKit dédiées au geste, et 8 cas réels via `scripts/verify-search-live.php`, tous à 0 échec. `php -l`, `node --check` et `git diff --check` verts. Détail et tableau d'acceptation dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** l'ancienne suite de recherche attendait « IGN d'abord » et un seul lot : elle a été réécrite en scénarios de fixtures avec réponses IGN/Photon enregistrées. `iconv` produisait `r epublique` sous Windows : la normalisation utilise désormais une table de translittération explicite. Le rendu des suggestions construisait le `<li>` avant les gestionnaires de geste, ce qui levait `option is null` : l'élément est créé d'abord, puis les écouteurs `pointer*` y sont attachés. La capsule d'installation pouvait masquer la notification de suppression pendant la sonde WebKit : le test se déclare autonome et vide la capsule. Photon reste indisponible depuis l'environnement de recette ; le recours Nominatim est documenté et borné aux adresses italiennes explicites. Les captures de preuves régénérées par les suites ont été remises à leur version commitée.

**Dernière action du lot :** commit unique `Phase 9 — correctifs recherche` sur `recette-v0`, puis arrêt immédiat. Aucune Phase 10, aucune fusion vers `master`, aucun nouveau tag et aucun push.

## Correctif Nominatim conforme — Phase 9 (2026-11-28, branche `recette-v0`)

**Objectif :** expliquer l'indisponibilité supposée de Photon et garantir que Nominatim n'est jamais appelé pendant la frappe, seulement après validation explicite et échec Photon.

**Cause trouvée :** `AddressSearchService::photonUrl()` concaténait `base_url . '/?'` alors que la configuration contient l'hôte nu `https://photon.komoot.io`. La racine du service renvoie du HTML avec un statut 200, donc le parseur ne trouvait aucun `features` et concluait à une indisponibilité. Un test direct depuis le serveur avec `curl` puis avec le client PHP donne : racine `http=200`, `features=n/a` ; `https://photon.komoot.io/api/?q=12%20via%20garibaldi%20parma&limit=5` → `http=200`, 19 features en 0,54 s avec User-Agent identifié, sans délai anormal. Le paramètre `lang=it` est invalide (400), `lang=fr` est accepté. Appel réel réussi avec un bbox centré sur Parma : premier résultat `Via Giuseppe Garibaldi`, Parma, 44,807744 / 10,329534.

**Réalisé :** construction de l'URL Photon centralisée et corrigée (`/api/` ajouté seulement si absent), bbox Parma appliquée à la résolution explicite pour écarter les homonymes. Le recours Nominatim est retiré de la recherche pendant la frappe et déplacé dans `src/Services/ExplicitAddressResolver.php` : Photon d'abord, Nominatim seulement si Photon échoue ou renvoie zéro résultat, avec verrou global 1 req/s plancher, User-Agent identifié, cache distinct et limite 20/min/IP sur l'action `resolve_address`. Le front n'appelle cette action que sur Entrée ou sur « Utiliser « … » » ; cliquer une suggestion issue du réseau ne déclenche aucun géocodage. Le lot CSS/JS passe à `prime-v21` / `v21`. L'action `geocode` reste réservée au collage de listes, qui est lui aussi une validation explicite.

**Fichiers créés :** `src/Services/ExplicitAddressResolver.php`, `tests/explicit-geocode.test.mjs`, `docs/preuves/phase9/explicit-resultats.json`. **Fichiers modifiés :** `src/Services/AddressSearchService.php`, `public/api/index.php`, `config/config.example.php`, `public/assets/js/{autocomplete,screens/add,app}.js`, `public/index.php`, `public/sw.js`, `tests/{SearchScanTest,PwaTest}.php`, `tests/touch-sheet.test.mjs`, `README.md` et les docs d'état/test.

**Tests :** 34 assertions `SearchScanTest`, 109 assertions `PwaTest`, 32 + 18 + 15 + 19 assertions sur les autres suites PHP, 39 tests Node séquentiels dont 6 assertions WebKit dédiées à l'absence de Nominatim pendant la frappe, et 8 cas réels à 0 échec avec le cas italien servi par Photon. `php -l`, `node --check` et `git diff --check` verts.

**Dernière action du lot :** commit séparé `Phase 9 - Nominatim conforme` sur `recette-v0`, puis arrêt ; la Phase 10 n'est entamée qu'après ce commit.

## Phase 10 — Tournée, trafic, prédiction, domicile (2026-11-28, branche `recette-v0`)

**Objectif :** appliquer le périmètre A5–A14 de `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md` : réglages actifs, heure de départ pré-remplie, fin de tournée prédite étape par étape, trafic TomTom avec repli OSRM, écrans « Tournée prête », « Tournée en cours », « Échec » et « Fin », retour au domicile, et recalcul local sans réseau. Un seul commit local, sans push, fusion ni tag.

**Décisions retenues :** la clé TomTom reste côté serveur dans la section `traffic` de `config/config.php` (ignoré par Git) ; `config.example.php` ne contient que `provider`, `tomtom_key` vide et `monthly_quota = 18000`. `TomTomClient` et `TrafficQuota` basculent à 90 % du quota consommé ; `LegTimer` demande TomTom puis retombe sur OSRM × coefficients horaires, avec un cache par trajet, tranche de 15 minutes et jour de semaine. Au-delà de 20 arrêts ou à plus de 70 % du quota, les trois ordres candidats sont évalués avec OSRM × coefficients et TomTom n'est appliqué qu'à l'ordre retenu. `TspSolver::topOrders()` fournit les trois meilleurs ordres ; `OptimizationService` arbitre sur `endAt` et renvoie `eta`, `traffic`, `prediction`. La raison de bascule est portée par `traffic.reason` (`disabled`, `quota` ou `error`). Le motif d'échec est explicite (cinq valeurs) avec note facultative, et les arrêts non visités à la clôture deviennent `skipped`. L'apprentissage des durées reste local, avec plancher de 3 passages par lieu et 10 arrêts par livreur. Le lot CSS/JS passe à `prime-v22` / `v22`.

**Fichiers créés :** `src/Services/TrafficQuota.php`, `src/Services/TrafficUnavailableException.php`, `src/Services/TomTomClient.php`, `src/Services/Prediction/LegTimer.php`, `src/Services/Prediction/PredictionService.php`, `public/assets/js/core/prediction.js`, `public/assets/js/core/learning.js`. **Fichiers modifiés :** `config/config.example.php`, `public/api/index.php`, `src/Services/{OptimizationService,TspSolver}.php`, `public/assets/js/{app,state,live-actions,live-tour,storage,tour-model}.js`, `public/assets/js/screens/{home,tour,live,summary,settings}.js`, `public/assets/css/screens.css`, `public/index.php`, `public/sw.js`, `README.md`, `tests/PwaTest.php`, `tests/touch-sheet.test.mjs` et les docs d'état/test.

**Tests :** détaillés dans `docs/TESTS.md` ; la suite PHP, la suite Node séquentielle et les contrôles de syntaxe sont verts avant le commit.

**Dernière action du lot :** commit unique `Phase 10 — Tournée, trafic, prédiction, domicile` sur `recette-v0`, puis arrêt ; la validation physique sur iPhone et la mise en ligne restent réservées au client. Aucune fusion vers `master`, aucun tag et aucun push.

## Reprise Arena — P0/P1/P2 (2026-11-28, branche `arena/dcf6da55-prime-logistics`)

**Objectif :** reprendre l'application après la fusion de `recette-v0` dans `master` (`56ba4ac`), corriger les bloquants P0 listés dans la consigne, aligner chaque écran sur `docs/DESIGN-D-Clarte-iOS.md` (§5.1 à §5.9) et compléter la Phase 11 (historique, apprentissage, sauvegarde). Quatre commits, un par lot, chacun poussé immédiatement sur la branche de session. Aucune fusion, aucun tag, `master` jamais poussé.

**Décisions retenues :** la prévision est figée au démarrage de la tournée (`freezePrediction`) et sert de référence pour l'écart (arbitrage A5 / PREDICTION §1) ; l'écart s'affiche en minutes, rouge en retard, vert en avance. La carte en tournée reprend le plan actif (arrêts live, géométrie en repli). Les quatre actions de terrain sont sur une seule ligne à 64 px, et « Échec » est possible dès « En route ». L'échec devient un écran dédié (radiogroup motif + note facultative + annulation), pas une feuille d'action. Le calendrier de l'historique commence le lundi, l'aujourd'hui est rouge, le jour sélectionné est noir avec numéro blanc. Les réglages gagnent un contrôle segmenté pour l'application de navigation. La carte 4 chiffres regroupe « Départ » modifiable et souligné (A14) ; la carte de chiffres est construite par `ui/stats.js` (A13). L'export/import JSON est complet (historique + carnet + apprentissage + réglages) avec fusion par id et résumé de pré-validation avant confirmation. L'apprentissage expose un compteur dans les réglages (« Prévisions ») et un bouton « Réinitialiser l'apprentissage » avec confirmation. Le lot CSS/JS passe à `prime-v25` / `v25`, aligné ensemble dans `public/index.php`, `public/sw.js`, `README.md`, `tests/PwaTest.php`, le repli de `app.js` et la sonde `touch-sheet.test.mjs`.

**Lot P0 — correctifs bloquants :** (1) `use ($buildRouting)` ajouté aux closures `optimize`/`predict`/`route` de `public/api/index.php` (`Undefined variable $buildRouting` → `INTERNAL_ERROR`), avec un test d'intégration API (`tests/ApiIntegrationTest.php` + faux OSRM `tests/support/fake-osrm.php`) ; (2) `freezePrediction` relancé à l'heure réelle au démarrage ; (3) rendu carte robuste en tournée ; (4) écran Tournée en cours réécrit ; (5) Historique : bouton fermer, calendrier toujours visible, état vide en dessous ; (6) fin de tournée : « Voir l'historique » direct, écart vs prévision figée, chronologie « Non visités », marqueur « Non visité » distinct ; (7) bouton fermer des réglages protégé des gestes du panneau.

**Lot P1 — conformité design Clarté iOS :** Tournée prête (carte 4 chiffres A13, Départ modifiable, boutons verre « ‹ Modifier »/« Recalculer » sur la carte), Tournée en cours (pastille progression), Échec (écran dédié §5.4), Fin de tournée (bouton fermer), Historique (§5.8 complet), Réglages (segmenté §5.9), Accueil (§5.1/A14), Ajouter (bouton effacer A9).

**Lot P2 — Phase 11 :** « Prévu · Réel » par arrêt dans la chronologie ; export/import complets avec fusion par id et résumé de pré-validation (`public/assets/js/backup.js`) ; lignes « Prévisions » et « Réinitialiser l'apprentissage » dans les réglages ; légende « Durées apprises » dès 5 tournées ; test des 50 tournées fictives (calendrier fluide, < 50 ms).

**Fichiers créés :** `public/assets/js/screens/failure.js`, `public/assets/js/backup.js`, `tests/backup.test.mjs`, `tests/ApiIntegrationTest.php`, `tests/support/fake-osrm.php`, `docs/preuves/arena/` (vide — voir limitations). **Fichiers modifiés :** `public/api/index.php`, `public/index.php`, `public/sw.js`, `README.md`, `public/assets/js/{app,state,storage,live-tour,live-actions,map,ui/stats,ui/sheet,backup}.js`, `public/assets/js/screens/{home,add,tour,live,summary,history,settings,failure}.js`, `public/assets/js/history-actions.js`, `public/assets/css/{components,screens}.css`, `tests/{PwaTest.php,touch-sheet.test.mjs,history.test.mjs}` et les docs d'état/test.

**Tests :** 45 tests Node sans serveur à 0 échec (dont 7 historique + 4 sauvegarde + 9 tournée + 8 carnet + route-style + phase10), `node --check` verts sur tous les JS modifiés, `git diff --check` vert. Le test d'intégration PHP P0-1 est écrit mais **non exécuté** : le sandbox ne dispose pas de PHP (`php` absent), de même que des navigateurs Playwright (download refusé, `ECONNRESET`) — les 10 suites WebKit/PHP existantes échouent pour cette raison préexistante. Détail dans `docs/TESTS.md`.

**Limitations :** aucune capture d'écran `docs/preuves/arena/` possible dans ce sandbox ; validation sur iPhone réel, TomTom avec vraie clé, Gemini et réseau réel restent à faire par le client.

## Reprise Arena — correction des régressions et fin des écrans (2026-11-29, branche `bigpickle/reprise`)

**Objectif :** reprendre `origin/arena/dcf6da55-prime-logistics`, corriger les régressions signalées (§3) et achever les écrans (§4) conformément aux références faisant foi `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md` (A1–A14) et `docs/DESIGN-D-Clarte-iOS.md` (§4, §5.1–§5.9), puis livrer trois commits poussés sur `bigpickle/reprise`. Aucune fusion dans `master`, aucun tag.

**Lot 1 — régressions :** champ « Rechercher une adresse » restauré en tête d'accueil avec caméra 40–44 px dans le champ, seul accès à Ajouter ; rangée `.home-footer-row` supprimée et « Tout effacer » replacé en bas de liste avec sa confirmation distincte ; pastille logo `prime-icon.svg` 30 px + « Prime Logistics » 16 px/600 rétablie à gauche de la barre verre Historique · Réglages · Partager, sans texte doublé ni `translateX(-50 %)`. Dépendances d'environnement `@php-wasm/node` et `@sparticuz/chromium` retirées de `package.json` et du lock ; `docs/preuves/recette4/progression.log` conservé car référencé par `tests/touch-sheet.test.mjs` et `docs/TESTS.md`.

**Lot 2 — carte et écrans :** `map.js` calcule `mapInsets()` depuis la hauteur visible réelle du panneau (`--sheet-visible-height`) et recadre via `fitBounds` à l'entrée de chaque écran, après changement de cran et après chaque action modifiant les points. Case « Départ » : `05:00` en 24 h lisible et souligné, `input type="time"` invisible superposé, aucune icône native. Cartes A13 construites par `createStats()` avec `fitText()` à chaque rendu, libellés « En retard de » / « En avance de » et valeur en minutes ; plus de « Prochain arrêt ~— » après terminaison. Tournée en cours : titre une ligne, rangée « Arrivée estimée… » supprimée, bloc « Prochain arrêt · x/n » rouge avec adresse 24 px et temps/distance à droite, ligne unique « Waze · Changer » + pastille « ↻ +X min trafic · Recalculer », « Échec » actif dès le prochain arrêt. Tournée prête : liste complète défilante avec arrêts, retour dépôt et heures ~HH:MM, pied fixe limité à « Démarrer la tournée », actions secondaires en bas de liste. Ajouter : panneau 70 %, titre non recouvert, Recentrer masqué, recherche pendant la frappe et Entrée validante, aucun bouton gris « Rechercher ». Fin et Historique : fermer à droite du titre, liste du jour sous le calendrier, état vide non coupé par le pied. Capsule d'installation masquée 3 jours via `localStorage` après « Plus tard » ou croix, y compris après rechargement et changement d'écran. Règle `.field-clear` cassée dans `components.css` réparée.

**Lot 3 — tests et preuves :** version alignée `prime-v25` / `v25` dans `public/index.php`, `public/sw.js`, `README.md`, `tests/PwaTest.php`, repli `app.js` et sonde `touch-sheet.test.mjs`. `tests/full-journey.test.mjs` réécrit en Playwright local, contexte mobile 390 × 844 et 360 × 780, **vrais `tap()`** : démo → Ajouter → Planifier → Démarrer → Y aller → Arrivé → Terminé → Échec (Absent) → Fin → Récapitulatif → Historique → détail → Réglages. À chaque étape : cible visible et non recouverte, marqueur au-dessus du panneau, zéro `pageerror` et zéro erreur console hors tuiles et `summary` 503. Mesures DOM ajoutées pour compenser l'absence de lecture d'image : titres sur une ligne, texte non tronqué, pied non superposé. 18 captures dans `docs/preuves/bigpickle/` et compte rendu `full-journey-resultats.txt`.

**Tests :** 109 assertions `PwaTest`, 20 `ApiIntegrationTest`, 19 `TspSolverTest`, 24 `TrafficTest`, 34 `SearchScanTest`, 15 `AutocompleteTest`, 18 `AiServiceTest`, 32 `AddressRecognitionTest` ; suite Node complète `tests 56 / pass 56 / fail 0`; parcours `110 assertion(s), 0 échec(s)` ; contraste `fail 0`. `php -l`, `node --check`, `git diff --check` verts, `npm ls --depth=0` réduit à `playwright@1.65.1`. Détail, dernières lignes et attentes modifiées dans `docs/TESTS.md`.

**Problèmes rencontrés et solutions :** le binaire Chromium 1255 attendu par Playwright 1.65.1 manquait (seul 1243 présent) : installé via `npx playwright install chromium`, sans changer `package.json`. Trois runs simultanés de `ApiIntegrationTest.php` se disputaient les ports 5057/8011 et réécrivaient temporairement `config/config.php` : runs pendentifs arrêtés, run isolé terminé à 20/0 et configuration locale restaurée sans lecture des clés. Le pied du récapitulatif recouvrait les boutons sur 360 × 780 : ancré sur `--sheet-visible-height` comme les autres feuilles. Les contraste ARIA disabled danger/success étaient sous 4,5:1 : corrigés en CSS sans neutraliser le test. Les captures annoncées une première fois n'existaient pas sur le disque : régénérées puis vérifiées une par une. Le verdict QA initial était À CORRIGER sur deux points de documentation seulement : `docs/TESTS.md` et le compte rendu de preuves corrigés, puis revalidation demandée.

**Limites :** la revue visuelle par lecture d'image n'est pas possible dans cet environnement (ni le directeur ni le `dev` ne reçoivent d'entrée image) ; elle est remplacée par les mesures DOM du parcours et laissée au client sur iPhone. La validation physique, le trafic TomTom avec vraie clé et le réseau réel restent à faire par le client.

## Reprise tour 2 — écrans et test de parcours (2026-11-29, branche `bigpickle/reprise`)

**Objectif :** corriger les dix points T1–T10 de la consigne, puis livrer un seul commit local, sans push, fusion ni tag.

**Correctifs :** libellé « Échec » rouge lisible avec preuve de contraste fidèle au DOM (T1) ; bloc « Prochain arrêt » unique (T2) ; titre « Tournée en cours » sur une ligne et retour en haut du panneau après chaque action (T3) ; carte recadrée à l'entrée du mode tournée après l'animation (T4) ; inset haut calculé depuis le bas réel de la capsule et de la barre verre (T5) ; liste d'historique du jour visible sous le calendrier (T6) ; marge basse du récapitulatif égale au pied (T7) ; ligne Dépôt et bouton « Modifier » sans chevauchement (T8) ; doublon de titre Réglages supprimé, « Google Maps » dans le panneau, « Sur place 1 h » dérivé de `serviceS` (T9) ; parcours Playwright durci, marqueur non recouvert mesuré avant capture, historique vérifié à l'écran, capsule 3 jours à horloge simulée (T10).

**Preuves :** version alignée `prime-v27` / `v27` dans les six fichiers habituels ; parcours `196 assertion(s), 0 échec(s)`, capsule `14 assertion(s), 0 échec(s)`, `PwaTest` `109 assertions, 0 échec(s)`, 26 suites (8 PHP + 18 Node) à 0 échec ; 21 captures 390 × 844 et 360 × 780 dans `docs/preuves/bigpickle/`, avec mesures DOM par écran faute de lecture d'image.

**Environnement :** `spawn php ENOENT` documenté puis corrigé par résolution absolue du binaire PHP ; port 8000 occupé par un autre service, origine loopback sûre `http://127.0.0.1:8123/` utilisée via `PRIME_APP_URL` pour la suite tactile (Cache API). `config/config.php` est resté intact (aucune origine `8123`) ; les artifacts de preuves hors `bigpickle` ont été restaurés à l'état commité.

**Limites :** revue visuelle des captures et validation sur iPhone laissées au client ; trafic TomTom avec vraie clé non vérifié.

## 2026-11-29 — V1.0 (Claude)

**Objectif :** réorganiser la tournée avant le départ et pendant la tournée, mettre les notifications Dynamic Island en file rapide, afficher la version 1.0 dans Réglages › À propos.

**Fichiers :** `ui/island.js`, `ui/toast.js`, `ui/dom.js`, `ui/reorder-list.js` (nouveau), `tour-reorder.js` (nouveau), `screens/{tour,live,home,settings}.js`, `live-actions.js`, `live-tour.js`, `state.js`, `tour-model.js`, `map.js`, `route-style.js`, `app.js`, `css/clarte.css`, `sw.js`, `index.php`, `api/index.php`, `OptimizationService.php`, `tests/reorder-island.test.mjs` (nouveau).

**Correctifs inclus :** 16 fichiers modifiés hors de la liste initiale (le compte rendu précédent annonçait 17 par erreur) : `README.md`, `docs/ETAT_PROJET.md`, `public/assets/css/screens.css`, `public/assets/js/{autocomplete,geo,pwa}.js`, `public/assets/js/ui/sheet.js`, `public/assets/js/screens/{add,failure,history,summary}.js`, `src/Security/OriginGuard.php`, `src/Services/TomTomClient.php`, `src/Support/{ErrorHandler,HttpClient,HttpMultiClient}.php`. `public/assets/js/ui/clarte.js`, initialement non suivi, est chargé par huit écrans et précaché par `sw.js` : il est inclus. `docs/app-2026-11-29.log` est exclu et ignoré via `docs/*.log`.

**Tests (30/11/2026) :** `php -l` 8/8 sans erreur ; `node --check` 26 JS à 0 erreur ; 8 suites PHP vertes (19, 24, 34, 15, 110, 20, 18, 32 assertions, 0 échec) ; `reorder-island.test.mjs` `pass 1, fail 0` ; `full-journey.test.mjs` `212 assertions, 0 échec(s)`. Les attentes figées `v28` de `PwaTest` ont été remplacées par une lecture de la version dans `sw.js` (v35) ; les deux suites Node ont été alignées sur la V1.0 et exécutées avec un serveur sur `127.0.0.1:8123`. Verdict QA : VALIDÉ. Détails dans `docs/TESTS.md`.

## V1.1 L1 — Modèle de données et Réglages (2026-12-01)

**Objectif :** lieux vs arrêts, tournées types, migration schemaVersion 2, écran Réglages avec dépôt, retour, domicile et durées par type.

**Réalisé :** nouveau module `public/assets/js/v11.js` (types magasin/boutique, enseignes avec couleurs, créneau facultatif, `entrepriseId: null`, `normalizeTourType`, durées apprise ≥ 3 passages > durée du type, migration idempotente `migrateIfNeeded` au démarrage dans `app.js`) ; réglages étendus dans `storage.js` (`depot`, `returnToDepot` activé par défaut, `durationMagasin` 20, `durationBoutique` 5, bornes 1–90) ; Réglages : trois nouvelles sections en tête (Dépôt + retour au dépôt avec switch, Domicile, Durée d'arrêt par type avec steppers), sous-titre « Nouveautés V1.1 : dépôt, retour, durées », pied « Exporter l'historique · CSV / Excel » (intermédiaire : toast « Disponible à la prochaine mise à jour. » jusqu'au lot L6), suppression de « Durée moyenne d'un arrêt » ; le dépôt enregistré passe désormais par les Réglages (`add.js`) et revient à l'écran appelant ; `docs/SCHEMA-MySQL.sql` (référence V1.2, non branchée) ; CSS `clarte.css` : lignes `pl-vrow`, switch `pl-switch` 51 × 31, stepper `pl-stepper`, icônes building/arrowToBar/basket/box ; `v11.js` ajouté au précache `sw.js` (version inchangée, incrément complet au lot L9).

**Tests :** nouveau `tests/v11-model.test.mjs` — 40 assertions, 0 échec (migration complète, idempotence, durées, bornes, tournées types). Régression : PwaTest 110 ✓ (garde-fou « réglages » mis à jour pour la V1.1 : ligne retirée, switch et steppers vérifiés), SearchScan 34 ✓, Traffic 24 ✓, TspSolver 19 ✓, AddressRecognition 32 ✓, AiService 18 ✓, suites Node unitaires vertes. `node --check` vert sur tous les fichiers modifiés.

**Décisions « À valider par Hamdi » :**
- pied des Réglages : le bouton d'export affiche un toast intermédiaire jusqu'au lot L6 ;
- ligne Domicile non renseignée : « Ajouter mon domicile » sans sous-ligne (non couvert par la spécification) ;
- la sous-ligne « … · affiché, jamais compté » utilise la ville reconnue du libellé, sinon « Ville ».

**Blocs environnement (signalés) :** sous-agents désactivés dans DeepAI Code (rôles développeur/testeur joués par la même session) ; `npm install` refusé par le sandbox (réseau) → suites Playwright et `ApiIntegrationTest` non exécutables ; serveur local borné à des exécutions de test.

**Serveur local de test :** `php -S 127.0.0.1:8011 -t public` (origine ajoutée à `app.allowed_origins` du `config/config.php` copié, seule modification autorisée).

**Relance des suites Playwright et ApiIntegrationTest après installation par Hamdi (2026-12-01)** — comparaison systématique avec la base `1ba90ab` (worktree temporaire) : verts — button-contrast 51 ✓, explicit-geocode 6 ✓, webkit-sheet 45 ✓, touch-sheet CDP 390 18 ✓, full-journey 1/0 ✓, install-capsule 1/0 ✓, reorder-island 36 ✓, ApiIntegrationTest 20 ✓ ; échecs **pré-existants identiques sur la base** (donc non causés par L1, environnement/suite) — add-phase9 6/13 (caméra 44 px non mesurée en WebKit, réseau fusionné, scan IA), address-layout 4, depot-touch 8 (bouton « Annuler » absent, double CTA dépôt), known-place-swipe (timeout clic), layout-responsive (TypeError), route-map (timeout « Voir la dernière tournée »), visual-phase8bis (timeout waitForFunction). Ces 7 suites seront revues au lot L9. ApiIntegrationTest est suspendu sur sortie pipe dans ce sandbox, vert en sortie fichier.

## V1.1 L2 — Moteur d'optimisation : créneaux, durée par type, fin ouverte (2026-12-01)

**Objectif :** créneaux horaires par arrêt, service_min par type, retour au dépôt désactivable, trajet domicile hors totaux.

**Réalisé :** nouveau `src/Services/TimeWindowPlanner.php` (simulation chronologique en secondes purs — sans objet date par tronçon —, coût = retard total × 10 + durée totale, construction par insertion la moins coûteuse en partant des créneaux les plus serrés, 2-opt/Or-opt, plafond de 5 départs alternatifs, 3 candidats) ; `OptimizationService::optimize()` étendu sans casser l'existant (`windows`, `return_to_depot`, `home`, ordre = retard minimal puis fin la plus tôt, chemin ouvert sans retour au dépôt, `home_leg` depuis la fin de tournée, hors optimisation et hors totaux, `osrm_calls` 2→3 avec domicile) ; `PredictionService::predict()` accepte `windows` et `finalService` (service du dernier arrêt compté après son arrivée en chemin ouvert) et renvoie `arrivals`/`lateS` ; API `optimize` : `return_to_depot`, `service_min` (min) par arrêt, `window` {start,end} validée « HH:MM » ou null, `home` transient, alias `start_time` ; API `predict` : `windows` et `return_to_depot` ; réponse enrichie `arrivals`, `late_total_min`, `late_stops`, `end_time`, `return_to_depot`, `home_leg`.

**Tests :** nouveau `tests/TimeWindowTest.php` (fournisseur factice, aucun réseau) — 41 assertions, 0 échec : créneau respecté, attente 58 min comptée, créneau impossible → retard minimal 42 min et calcul rendu, chemin ouvert (dernier arrêt change s2→s1), service 5 vs 20 min, rétrocompatibilité (method exact, ordre imposé), domicile hors totaux, 25 arrêts en 0,46 s, « Avant 7h », facteurs horaires, cellule nulle. Régression : ApiIntegrationTest 20 ✓ (sans les nouveaux champs), PwaTest 110 ✓, TrafficTest 24 ✓, TspSolver 19 ✓, SearchScan 34 ✓, AddressRecognition 32 ✓, AiService 18 ✓, v11-model 40 ✓.

**Décisions « À valider par Hamdi » :**
- départs alternatifs du planificateur plafonnés à 5 (la spec ne fixe pas ce nombre ; 25 arrêts restent sous la seconde) ;
- `end_time` en chemin ouvert inclut le service du dernier arrêt (fin = travail terminé) ;
- `arrivals` est renvoyé aussi sans créneau (attente/retard à 0) plutôt qu'absent — le front L5 l'utilise tel quel.

## V1.1 L3 — Accueil et tournées types (2026-12-01)

**Objectif :** le chauffeur choisit sa tournée en un toucher depuis l'accueil ; gestion rangée derrière « Gérer › ».

**Réalisé :** module `tourtype-actions.js` (charger avec confirmation si la liste du jour n'est pas vide, créer, sauter aujourd'hui/rétablir, retirer avec annulation, renommer, supprimer, aperçu de carte, statistiques d'historique) ; accueil réécrit (maquette D1 V1.1) : sous-titre « … · aucun arrêt / N arrêts », ligne « Régler le dépôt » (ouvre les Réglages) tant que le dépôt manque, section TOURNÉES TYPES avec « Gérer › », rangée de cartes 132 × 76 à défilement horizontal avec pastilles d'enseignes et bord noir sur la dernière chargée, carte « + Créer » en pointillés, texte « Touchez une tournée pour la charger et la calculer. », liste du jour sans dépôt avec « Tout effacer », champ de recherche, pied « Planifier ma tournée » désactivé sans point ; écran « Tournées types » (T1) : cartes avec « N points · 8 magasins · 4 boutiques », durée moyenne et dernière date de l'historique (« jamais faite » sinon), « Modifier » / « Charger », section FICHIERS (import et Modèle : intermédiaire « à la prochaine mise à jour » jusqu'au lot L6), pied « Créer une tournée type » avec champ pré-rempli « Tournée N » ; écran détail (T2) : titre touchable (Renommer / Supprimer), aide au glissement, lignes avec numéro à la couleur d'enseigne, « Magasin · 20 min » (+ « appris : X min ») ou « Boutique · 5 min », étiquette de créneau, glisser à gauche → « Pas aujourd'hui » (#8E8E93) et « Retirer de la tournée » (#C2312B, confirmé), point sauté grisé barré avec « Rétablir », bouton « Actions » accessible au clavier/lecteur d'écran, pied « Ajouter un point » + « Charger · N » ; carte : marqueurs numérotés à la couleur d'enseigne, dépôt noir, point sauté grisé ; l'historique conserve désormais `tourTypeId`/`tourTypeName` (`live-tour.js`, `live-actions.js`) ; CSS `clarte.css` (pl-tt-*, pl-tp-*, pl-label-chip, pl-vrow dépôt 56 px) ; nouveaux modules ajoutés au précache `sw.js`.

**Tests :** smoke Playwright WebKit 390 × 844 (17 contrôles verts : accueil première utilisation, création « Tournée 1 », détail, ajout de point via l'écran Ajout vers la tournée type, rangée de cartes, chargement) ; `full-journey` 1/0 ✓ ; `button-contrast` 51 ✓ ; `webkit-sheet` 45 ✓ ; `explicit-geocode` 6 ✓ ; suites Node unitaires vertes ; `depot-touch` réécrit pour le nouveau parcours (dépôt via Réglages) : 28 assertions, 2 échecs **pré-existants** (feuille à 34 px sous la safe-bottom simulée, déjà en échec sur `1ba90ab`) ; PwaTest 110 ✓ ; correction en cours de lot : la mise à jour de `tourTypeDetail` se fait sur identifiant et non plus sur écran courant (le détail restait périmé après un ajout depuis l'écran Ajout).

**Décisions « À valider par Hamdi » :**
- le bouton secondaire « Voir la tournée optimisée » reste dans le pied de l'accueil quand une tournée est calculée (comportement V1.0 conservé ; la spec ne le mentionne pas) ;
- « Importer Excel / CSV » et « Modèle » affichent un toast intermédiaire jusqu'au lot L6 ;
- « Ajouter un point » du détail passe encore par l'écran Ajout V1.0 (la popup L4 prendra le relais) ;
- `loadTourType` sans dépôt réglé charge la liste mais ne lance pas le calcul (comportement de `planTour`).

## V1.1 L4 — Popup « Ajouter un point » (2026-12-01)

**Objectif :** un seul formulaire pour saisir un point, où qu'on soit : type, enseigne, créneau facultatif.

**Réalisé :** nouveau module `screens/addpoint.js` et écran `ADDPOINT` (section `#addpoint-screen`, carte assombrie à 18 %) ; champ de recherche actif (bordure 2 px noir, bouton caméra conservé → écran Ajout en mode scan) avec la combobox V1.0 ; ligne « adresse trouvée · N km/m du dépôt » sous les suggestions ; segmenté « Magasin · 20 min / Boutique · 5 min » (durées venues des Réglages) ; puces d'enseigne avec pastille à la couleur (Carrefour City, Franprix, Monoprix, Intermarché, G20, Auchan, Autre), masquées si Boutique ; puces de créneau (Aucun, Avant 7h, Avant 10h, 7h–10h, Personnalisé → champs Début/Fin, fin requise, début facultatif) ; pré-remplissage type/enseigne/créneau du lieu connu choisi dans les suggestions ; épingle rouge #D11F2B (contour blanc 2,5 px, rond blanc, halo 16 %) avec bulle blanche du nom sur la carte, le dépôt reste en noir ; pied à deux boutons depuis une tournée type (« Juste aujourd'hui » → liste du jour, « À la tournée type » → carnet + `placeIds`), un seul bouton « Ajouter à la tournée » ailleurs ; sous-titre « Tournée 1 · lundi 1 déc. » en tournée type, « Tournée du jour » sinon ; le lieu enregistré porte type/enseigne/créneau pour l'apprentissage. Entrées : champ de recherche de l'accueil, « Ajouter un point » du détail, (L6 : « Corriger › »). Saisies 100 % via `updateQuietly` : aucune re-rendu ne casse le focus pendant la frappe. Précaché `sw.js`.

**Bug pré-existant corrigé (storage.js) :** `withPlacesStore` fermait la connexion IndexedDB à la fin de CHAQUE transaction ; les appels parallèles du démarrage tombaient sur « database connection is closing » et le carnet basculait silencieusement en mémoire (tours/places jamais persistées dans le navigateur). La connexion reste ouverte désormais ; vérifié : la tournée type et les lieux s'écrivent bien dans IndexedDB après correction.

**Tests :** smoke L4 WebKit (390 × 844, 375 × 667) et Chromium : 9 contrôles verts (ouverture depuis l'accueil, enseigne choisie, focus conservé pendant les puces, boutique masque l'enseigne, champs Début/Fin personnalisés, adresse géocodée, garde-fou sans adresse) ; smoke L4 bis : épingle + bulle visibles, point ajouté au jour, caméra → écran Ajout, popup depuis le détail (sous-titre « Tournée 1 »), pied à deux boutons, lieu ajouté à la tournée type (IndexedDB vérifié) ; `full-journey` 212 assertions 0 échec (parcours mis à jour : la recherche ouvre la popup, la caméra mène à l'écran Ajout) ; `explicit-geocode` 6 ✓, `add-phase9` 6/13 (échecs identiques à la base, à revoir en L9), `known-place-swipe` timeout (comme la base) ; `depot-touch` 28 assertions / 2 échecs pré-existants (safe-bottom) ; Node unitaires vertes ; PwaTest 110 ✓ ; TimeWindowTest 41 ✓.

**Décisions « À valider par Hamdi » :**
- pas d'auto-focus du champ à l'ouverture : le clavier virtuel relevait le panneau et masquait l'épingle sous les barres du haut ; l'utilisateur touche le champ pour taper (carte et épingle lisibles dès l'ouverture) ;
- l'épingle se place au centre de la carte (les insets de recadrage la gardent dans la bande visible) et suit l'adresse choisie quand elle existe ;
- saisie libre validée (Entrée ou « Utiliser ») : géocodage direct de la saisie via `resolve_address`, sans passer par la liste du jour.

## V1.1 L5 — Écran « Tournée prête » avec créneaux (2026-12-01)

**Objectif :** l'écran « Tournée prête » affiche les arrivées, les attentes et les retards de créneaux, et laisse choisir le retour au dépôt pour la tournée.

**Réalisé :** en-tête : titre = nom de la tournée type chargée (sinon « Votre tournée »), sous-titre « Lundi 1 déc. · N arrêts », étiquette « ✓ Optimisée » / « Ordre personnalisé » ; carte « Fin de tournée » (heure 26 px à droite, ligne domicile : « Retour domicile +24 min · arrivée ~10:06 » via `home_leg`, lien « Ajouter mon domicile » si absent) ; ligne « Retour au dépôt / Pour cette tournée seulement » avec switch (valeur initiale = Réglages, le changement relance le calcul) ; bandeau d'alerte orange quand un créneau est dépassé (premier retard nommé, « et N autres ») ; grille de 4 chiffres inchangée ; légende « Ordre optimisé · magasin 20 min · boutique 5 min » (durées des Réglages) ; lignes d'arrêts : numéro rond rouge, nom, sous-ligne type « Magasin · 20 min / Boutique · 5 min » + « · avant 7h ✓ », « · attente 6 min (ouvre 06:00) » ou « · créneau 7h–10h dépassé de 25 min » (en #7A4A00), à droite l'arrivée en gras et le trajet en dessous ; carte : arrêts en retard en orange #F5A623 avec chiffre noir ; sans retour au dépôt : aucune ligne ni tronçon vers le dépôt ; pied : un seul bouton « ▶ Démarrer la tournée » ; Réorganiser : la simulation locale (`tour-reorder.js`) évalue désormais attentes et retards (`evaluateOrder` renvoie `detail` + `lateTotalMin`) et les affiche dans les lignes de l'éditeur. `planTour` envoie `service_min` (apprentissage puis durées des Réglages), `window`, `return_to_depot`, `home` ; `tour-model.js` transporte `arrivals`, `late_stops`, `late_total_min`, `end_time`, `return_to_depot`, `home_leg`.

**Tests :** smoke L5 (WebKit 390 × 844, tactile) : titre/badge, carte Fin de tournée, lien domicile, ligne retour au dépôt + switch, bannière de retard, légende des durées, numéros 1..3, sous-lignes type, pied à un bouton, switch → recalcul sans ligne « Retour au dépôt » — tout vert ; `full-journey` 212 assertions 0 échec ; `depot-touch` 2 échecs pré-existants ; PwaTest 110 ✓ ; TimeWindowTest 41 ✓ ; AddressRecognition 32 ✓ ; TspSolver vert ; SearchScan 34 ✓ ; Traffic 24 ✓ ; AiService 18 ✓ ; Node unitaires toutes vertes ; correction en cours de lot : la switch remettait `tourReturnToDepot` à zéro au recalcul (le retour repart des Réglages uniquement pour une NOUVELLE tournée : bouton « Planifier » et chargement d'une tournée type).

**Décisions « À valider par Hamdi » :**
- la carte de prévision « Fin prévue · fourchette · trafic » (D5) est remplacée par la carte « Fin de tournée » de la spec L5 ; l'information trafic n'apparaît plus sur cet écran (les données restent calculées) ;
- la fin affichée est `end_time` du serveur (inclut le service du dernier arrêt) ;
- `window_ok: false` peut s'afficher avec « dépassé de 0 min » quand l'arrivée dépasse la fin de moins de 30 s (arrondi minute) ;
- la simulation locale du Réorganiser utilise les durées apprises (`serviceById`) comme V1.0 ; l'écart éventuel avec le calcul serveur (durées par type) est signalé si l'enregistrement passe par le réseau.

## V1.1 L6 — Import / export Excel et CSV (2026-12-01)

**Objectif :** lire un fichier Excel/CSV de tournées, vérifier les points localisés, exporter l'historique, une tournée terminée ou une tournée type.

**Réalisé :**
- serveur (`ScheduleFileService.php` + actions `import`, `model`, `export`) : CSV `;` ou `,` détecté, UTF-8 avec/sans BOM, Windows-1252 converti ; XLSX natif ZipArchive + SimpleXML (sharedStrings, première feuille, heures en fraction de jour → HH:MM) ; bornes 2 Mo / 500 lignes ; type Magasin/Boutique insensible à la casse (vide → Magasin), enseigne inconnue → Autre, créneaux « 7h », « 7h30 », « 07:30 » ; modèle téléchargeable avec 2 lignes d'exemple (CSV toujours, XLSX si ZipArchive) ; export CSV `;` UTF-8 avec BOM (dates JJ/MM/AAAA, heures HH:MM) ou XLSX natif, en téléchargement direct ;
- téléphone : « Importer Excel / CSV » ouvre le sélecteur de fichier ; « Lecture du fichier… » puis « Localisation x/n » ; localisation ligne par ligne — carnet d'abord (`matchPlaces`, correspondances proches < 50 m), puis `resolve_address` (cache serveur existant), 250 ms entre les appels ; statuts Trouvé (1 résultat fiable), Douteux (plusieurs résultats non regroupés ou numéro manquant), Introuvable (0 résultat ou réseau indisponible) ; aucune ligne n'est enregistrée avant la confirmation ;
- écran « Vérifier l'import » (carte voilée 12 %) : grille Trouvés (vert 20 px) / Douteux (#7A4A00) / Introuvable (#C2312B), texte « Colonne « Tournée » : Tournée 9 · type et créneaux lus pour N lignes », groupe À VÉRIFIER (rond orange 26 px « ! » + raison + « Choisir › » qui liste les résultats possibles ; rond rouge à croix blanche + « Corriger › » en rouge qui ouvre « Ajouter un point » pré-rempli — adresse, type, enseigne, créneau — et ramène la ligne en « trouvé »), groupe TROUVÉS (rond vert à coche, « N points localisés », « Voir la liste › »), pied « Annuler » + « Ajouter N points » ; chaque nom de la colonne « Tournée » crée ou complète une tournée type sans doublon de lieu (< 50 m) ; sans colonne « Tournée » → ajout à la tournée du jour ;
- exports : Réglages → « Exporter l'historique · CSV / Excel » (feuille CSV/Excel, une ligne par arrêt : Date, Tournée, Ordre, Nom, Adresse, Type, Enseigne, Créneau, Arrivée prévue/réelle, Fin sur place, Statut, Motif d'échec, Retard (min) ; type/enseigne/créneau enrichis depuis le carnet via `placeId`) ; récapitulatif → « Exporter » (secondaire) au pied ; tournée type → feuille du titre « Exporter » (format du modèle, réimportable) ;
- `tests/ImportExportTest.php` : 19 assertions 0 échec (séparateur, BOM, Windows-1252, normalisation, bornes, BOM d'export, guillemets, modèle, XLSX écrit/relu, fraction de jour → 07:00).

**Tests :** smoke L6 (WebKit, SW bloqué, réseau simulé) : revue 1/1/1 → colonne Tournée « Tournée 9 », douteux « Choisir › », introuvable « Corriger › », pied « Annuler | Ajouter 1 point », choix → 2/0/1, confirmation → tournée type « Tournée 9 » complétée avec 2 lieux (doublon < 50 m évité) ; smoke L6 bis : « Corriger › » ouvre la popup pré-remplie (adresse, Magasin, Franprix, 7h–10h), confirmation → revue 1/0/0 ; export CSV vérifié par curl (BOM + guillemets + en-têtes) ; régressions : full-journey 0 échec, explicit-geocode 6 ✓, depot-touch 2 échecs pré-existants, Node unitaires vertes, PwaTest 110 ✓, TimeWindowTest 41 ✓.

**Décisions « À valider par Hamdi » :**
- la localisation se fait depuis le téléphone (carnet puis `resolve_address`) : le serveur ne géocode jamais les lignes lui-même (les données restent locales, la petite pause est côté client) ;
- « Modèle » télécharge le CSV par défaut ; l'XLSX du modèle dépend de ZipArchive (actif sur ce serveur de test ; sur un serveur sans Zip, message dédié) ;
- « Corriger › » enregistre le lieu corrigé dans le carnet puis marque la ligne « trouvé » ; la ligne reste modifiable jusqu'à « Ajouter N points » ;
- l'export XLSX écrit toutes les cellules en texte (heures « HH:MM », créneaux « 07:00–10:00 ») : Excel les lit telles quelles ;
- l'export de l'historique n'a pas d'Arrivée prévue par arrêt quand la prévision n'a pas été persistée avec la tournée (colonne vide).

## V1.1 L7 — Pause (2026-12-01)

**Objectif :** mettre la tournée en pause (déjeuner, essence, autre), exclure ce temps de la tournée, reprendre sans perdre la file.

**Réalisé :** pilule « ❚❚ Pause » à droite de l'en-tête live (pause immédiate, motif « Déjeuner » par défaut) ; écran « En pause » (carte de chrono 48 px qui tourne chaque seconde, « Temps de pause, exclu de la tournée », segmenté Motif Déjeuner / Essence / Autre modifiable pendant la pause, chiffres Fin prévue ~ / Décalage +N min (brun #7A4A00) / Pauses « n · m min », ligne « Après la pause » avec le prochain arrêt et son arrivée repoussée, pied « ▶ Reprendre la tournée ») ; l'arrêt sur lequel on vient d'arriver n'est pas interrompu — la pause part de l'heure du clic ; Dynamic Island persistante (fond #3A2A00, barres orange #F5A623, « Pause · Motif / fin prévue décalée », bouton « Reprendre » à droite) qui reste au-dessus de la file des notifications jusqu'à la reprise ; Island « Tournée reprise » 3 s après reprise ; capsule de carte : le chrono affiche « ❚❚ m:ss » en brun pendant la pause ; données : `pauses { count, totalS, history[{ reason, startedAt, endedAt, durationS }], current }` dans la tournée, persistées (la pause survit à la fermeture de l'appli ; au boot, l'écran LIVE s'ouvre aussi quand la tournée est `paused`) ; motifs limités à la liste PAUSE_REASONS (tout motif inconnu → « Autre ») ; historique plafonné à 50 pauses ; calculs : `recomputeTotals` ajoute `pauseS` et exclut le temps de pause de Conduite et Sur place (effectif = réel − pauses), le « delta » fin prévue est recalé sur le temps effectif ; `recalculateLive` décale la fin prévue ET les arrivées futures de la pause en cours (les échéances glissent pendant la pause, « Pour cette tournée seulement » respecté) ; reprise : la pause finie devient une entrée d'historique et les prévisions repartent de l'heure réelle de reprise.

**Tests :** smoke L7 (WebKit 390 × 844, tactile, SW bloqué) : 18 contrôles verts — pilule visible, titre « En pause » + sous-titre « depuis … · 1 arrêt sur 3 fait », chrono qui tourne, note, motif présélectionné, grille des 3 chiffres avec décalage +N min, ligne « Après la pause », pied « Reprendre la tournée », Island « Pause · Déjeuner / fin prévue décalée / Reprendre », capsule « ❚❚ » brun, motif modifiable pendant la pause (Essence), pause survit au rechargement, reprise → statut `in_progress` + historique (motif, durée ≥ 1 s) + Island « Tournée reprise », aucun échec JS. `full-journey` 212 assertions 0 échec ; `live-tour` 14 tests (4 nouveaux : motifs, pause idempotente, reprise → historique, `recomputeTotals` exclut les pauses) ; `history`, `phase10`, `reorder-island`, `route-style`, `touch-sheet`, `webkit-sheet`, `place-book`, `backup`, `install-capsule`, `button-contrast`, `explicit-geocode` vertes ; suites PHP toutes vertes (PwaTest 110, TimeWindow 41, ImportExport 19, AddressRecognition 32, SearchScan 34, Traffic 24, AiService 18, ApiIntegration ✓) ; échecs pré-existants inchangés (route-map, layout-responsive, address-layout, visual-phase8bis, add-phase9, known-place-swipe — re-vérifiés sur le worktree base `1ba90ab`) ; `v11-model` : même sortie que la base (déjà faux avant, repris au L9).

**Adaptation de test :** PwaTest interdisait tout `setInterval` dans `live.js` (règle « aucun compteur » de V1.0, valable pour la tournée en cours). Le chrono de l'écran « En pause » (spec L7) est un compteur légitime : la règle interdit désormais tout `setInterval` AVANT la section marquée « V1.1 L7 » du fichier (le chrono de pause est le seul compteur autorisé).

**Décisions « À valider par Hamdi » :**
- « Mettre en pause » démarre sur le motif « Déjeuner » (le plus fréquent), modifiable d'un geste pendant la pause ; aucune boîte de motif à l'entrée (plus rapide sur le terrain) ;
- le décalage affiché (« Décalage +N min ») mesure le glissement total de la fin prévue (pauses + retard accumulé), cohérent avec la carte « Fin de tournée » ;
- la fenêtre de la Dynamic Island se ferme au glissement horizontal comme une notification courte, mais revient après la notification en cours ; elle disparaît définitivement à la reprise ;
- les pauses restent dans l'historique exporté au L6 ? Non : l'export d'arrêts n'inclut pas les pauses (une ligne par arrêt). À décider pour V1.2 si utile.

## V1.1 L8 — Fin de tournée (2026-12-01)

**Objectif :** récapitulatif « Tournée terminée » conforme à la maquette L8, avec le temps de pause et le trajet domicile.

**Réalisé :** Island « Tournée enregistrée » à coche verte (#30D158 sur rond #1E3A24) avec le sous-titre « Tournée du jour (ou nom de la tournée type) · disponible dans l'historique » au moment de la clôture (l'archivage reste non bloquant) ; sous-titre de l'écran : « Tournée 1 · lun. 30 nov. · 05:02 → 09:48 » (nom de la tournée type si connu, sinon « Tournée du jour ») ; deuxième grille de chiffres : Livrées (vert) / Échecs (rouge) / **Pauses** (« 21 min », remplace « Non visités ») ; ligne « Fin réelle **09:48** · prévue 09:42 » avec étiquette « +6 min » colorée : orange #FFF6E5/#7A4A00 si en retard, vert #E6F4EA/#1E6B32 si en avance ; la référence « prévue » est décalée du total des pauses (règle L7 : le temps de pause ne compte pas comme retard) ; carte : la tournée reste visible (tronçons faits gris, reste en pointillés) PLUS le trajet domicile en pointillés noirs sur halo blanc, dernier arrêt visité en **rond noir 14 px à numéro blanc** (nouveau marqueur `.marker-last`), maison en rond blanc cerclé de noir ; carte « Retour au dépôt » affichée seulement si la tournée prévoyait le retour au dépôt (`plan.returnToDepot`) ; carte « Rentrer à la maison » : « Domicile », durée 24 px + « 22,6 km · arrivée ~10:19 », boutons « Y aller » / « Plus tard », note « Départ du dépôt (ou de votre position à plus de 1 km) · trajet non compté » ; pied « Exporter » (secondaire, flèche vers le haut) + « Fermer » (principal) — le pied manquait dans la branche normale de `renderSummary` (seule la branche « aucun récapitulatif » en avait un).

**Tests :** smoke L8 (WebKit 390 × 844, tactile, SW bloqué) : 15 contrôles verts — Island titre + détail nom, titre/sous-titre, grille Temps total/Conduite/Sur place, grille Livrées/Échecs/Pauses (valeur « 21 min » injectée, pause réelle de 1 s conservée dans l'historique), ligne Fin réelle, étiquette colorée, cartes Domicile, mention « trajet non compté », pied Exporter/Fermer, dernier arrêt rond noir sur la carte, trajet domicile en pointillés, aucun échec JS. `full-journey` 212 assertions 0 échec ; `live-tour`, `history`, `phase10`, `route-style`, `reorder-island` vertes ; PwaTest 110 ✓, TimeWindow 41 ✓, ImportExport 19 ✓, `v11-model` 40 ✓.

**Décisions « À valider par Hamdi » :**
- « Non visités » disparaît de la deuxième grille au profit de « Pauses » (maquette L8) ; le décompte des arrêts non visités reste visible dans la timeline et le toast de confirmation de fin ;
- une tournée sans tournée type nommée s'affiche « Tournée du jour » dans l'Island et le sous-titre (la maquette suppose une tournée type nommée « Tournée 1 ») ;
- la carte de la fin de tournée montre maintenant la tournée ET le trajet domicile (V1.0 ne montrait que le retour domicile) — conforme à la maquette L8.

## V1.1 L9 — Finition (2026-12-02)

**Objectif :** version, cache, tests de parcours complets, captures, documentation.

**Réalisé :**
- Version **1.1** (`settings.js VERSION`) affichée dans Réglages › À propos ; cache `prime-v36` / `ASSET_VERSION v36` alignés dans `public/sw.js` et `public/index.php` ; `screens/failure.js`, `backup.js`, `state-demo.js` ajoutés au précache (précache vérifié par script : tous les fichiers existent).
- Correctif réel : `tourtype-actions.js` `loadTourType` perdait le créneau du point (`window ?? null` manquant) — le créneau sautait à chaque chargement d'une tournée type.
- Correctif réel (découvert par le T9 de `layout-responsive`) : la feuille **Navigation** écrasait ses libellés en pastilles de 44 px (`row-button` est un bouton rond d'icône) ; remplacé par des lignes pleine largeur `result-choice` avec label tronqué et détail grisé. Vérifié à 390 × 844 : rangées pleine largeur, sélection surlignée, aucun débordement.
- Nouveau test de parcours complet **`tests/v11-journey.test.mjs`** (390 × 844 tactile, SW bloqué, `elementFromPoint` sur chaque bouton touché, aucune erreur console/pageerror) : accueil vide (ligne « Régler le dépôt › », grande carte « Créez votre première tournée type », « Planifier ma tournée » désactivé) → Réglages (dépôt, retour dépôt désactivé, domicile, durées) → création « Tournée test » → popup Ajouter un point ×2 (magasin « Avant 7h » via Entrée, boutique) → tournée prête (retour domicile, pas de tronçon dépôt) → Démarrer → pause 61 s (chrono, motif) → Reprendre → terminer → récap avec carte domicile → Exporter CSV → accueil : « Tournée test » au bord noir. **48 contrôles verts.**
- Nouveau test d'import **`tests/v11-import.test.mjs`** avec fixtures `tests/fixtures/import-modele.csv` (242 o) et `.xlsx` (2 107 o, générées par `ScheduleFileService`) ; mock de géocodage lisant le **POST body** (`postDataJSON().query`) ; écran « Vérifier l'import ». **11 contrôles verts.**
- **`tests/layout-responsive.test.mjs` réécrit pour le design Clarté V1.1** (les anciens sélecteurs V1.0 ne décrivaient plus l'interface) : barre de stats dans la barre fixe, radio d'échec `.pl-radio__item`, titre live tronqué, calendrier `.pl-cal__days`, pied T6 `sheet-footer`, T7 (chrono d'accueil) et T8 (ligne Dépôt dans Réglages via `.pl-vrow`, retrait `app-loader` après rechargement) réécrits, T9 (feuille Navigation sans débordement + légende des durées « magasin 20 min · boutique 5 min » qui remplace l'ancienne carte « Sur place 1 h »). **170 assertions, 0 échec.**
- **`tests/route-map.test.mjs` réparé** (69 contrôles verts) : sélecteur « Voir la tournée optimisée » et cadrage sans marge de 20 px.
- 22 captures 390 × 844 et 360 × 780 dans `docs/preuves/v1.1/` (accueil première utilisation, tournées types, détail, ajout de point, tournée prête, en pause, terminée, import, réglages).
- Documentation : `docs/SPEC-V1.1.md` (copie des parties 2 et 3 du brief), `docs/TESTS.md` (état des suites et pièges), `docs/ETAT_PROJET.md`, ce journal, `CHANGELOG.md` (`## [1.1.0]`).

**Tests :** `v11-journey` 48 ✓, `v11-import` 11 ✓, `v11-model` 40 ✓, `layout-responsive` 170 ✓, `route-map` 69 ✓, `full-journey` 212 ✓, `reorder-island` 36 ✓, `webkit-sheet` 45 ✓, `button-contrast` 51 ✓, `install-capsule` 14 ✓, `explicit-geocode` 6 ✓, `live-tour` 14 ✓ ; PHP PwaTest 110 ✓, TimeWindow 41 ✓, ImportExport 19 ✓ ; `php -l`, `node --check`, `git diff --check` OK.

**Échecs restants (pré-existants, identiques sur la base `1ba90ab`) :** `add-phase9` (crash, écran Ajouter V1.0), `depot-touch` (3 OK / 9 échecs des deux côtés), `known-place-swipe` (timeout identique), `address-layout` (4/4 identique), `visual-phase8bis` (7/2 identique), `touch-sheet` (crash « Application non prête » identique) — suites V1.0 périmées par le design Clarté V1.1, équivalents couverts par les suites V1.1 ; nettoyage à décider pour V1.2. Détails dans `docs/TESTS.md`.

**Pièges de test documentés :** `apiRequest` en POST JSON (mock via `postDataJSON().query`) ; champ « Ajouter un point » n'agit qu'à l'Entrée ; vider le store `tours` d'IndexedDB entre deux runs ; retirer `#app-loader` après rechargement avant le premier tap ; WebKit headless peut figer les captures sur les feuilles animées (vérifier par le DOM) ; `.pl-switch` instable au `tap()` pendant l'animation (cliquer via `evaluate`).

**Décisions « À valider par Hamdi » :**
- les six suites V1.0 périmées restent en échec dans le dépôt (à supprimer ou réécrire en V1.2) ;
- les fixtures d'import sont commitées dans `tests/fixtures/` ;
- « Sur place 1 h » (V1.0) n'existe plus : les durées d'arrêt sont dans la légende de l'ordre optimisé.

## V1.1.1 C — Correctifs de recette V1.1 (2026-12-02)

**Objectif :** corriger les écarts constatés à la recette de la V1.1 (partie 2 du brief V1.2), sans changer le design ni les flux.

**Réalisé :**
- **C1 — Fin de tournée** (`screens/summary.js`) : carte « Retour au dépôt » supprimée ; `returnToDepot` lu depuis `tour.plan.returnToDepot` (ou `return_to_depot`) et transporté par `planSnapshot()` de `live-tour.js` ; une seule carte « Rentrer à la maison », visible sans défiler en 390 × 844 ; notes exactes « Départ du dernier arrêt (pas de retour au dépôt) · trajet non compté », « Départ du dépôt · trajet non compté », « Départ de votre position · trajet non compté » (le « dans la tournée » est retiré).
- **C2 — Tournée prête** : cause racine du créneau perdu trouvée dans `tourtype-actions.js` (`loadTourType` ne recopiait pas `place.window`) — corrigée ; nouvelle fonction partagée `windowLabel()` (`ui/format.js`) qui produit « avant 7h », « 7h–10h », « 7h30–10h » et sert à `tour.js`, `tourtype.js` et `live.js` ; ligne d'arrêt restructurée (`pl-order__main`) : nom 16 px, sous-ligne 13 px grise **sous** le nom (type seul, durée retirée).
- **C3 — Accueil** : cause racine des pastilles invisibles = `el()` (`ui/dom.js`) ignorait la clé `style` ; la boucle ajoutée, les pastilles d'enseigne réapparaissent (4 au maximum, Boutique et Autre comprises) ; champ « Rechercher une adresse » sur fond blanc `#FFFFFF` avec liseré `--color-separator`.
- **C4 — Détail d'une tournée type** : `.pl-title-button` à 22 px / 700 / −0,4 px / 28 px et chevron 22 px `#AEAEB2` (`tourtype.js` passe l'icône de 14 à 22 px).
- **C5 — En pause** : Dynamic Island « MM:SS · fin prévue décalée » rafraîchie chaque seconde (`updateIslandDetail` dans `ui/island.js`, minuteur stoppé à la reprise) ; plus de point vert devant le chrono de la capsule pendant la pause (`app.js`) ; pilule « ❚❚ Pause » sans barres décoratives ; « APRÈS LA PAUSE » en légende au-dessus d'une ligne pleine largeur, avec à droite « ~09:31 » et la durée du tronçon dessous.
- **C6 — Repli OSRM** (`src/Services/Prediction/LegTimer.php`) : toute `RuntimeException` réseau des clients convertie en `TrafficUnavailableException` → repli OSRM `osrm-coef` avec motif `error` ; `OptimizationService` et `public/api/index.php?action=predict` exposent `traffic.source` normalisé `tomtom`/`osrm`.
- **C7 — Captures et tests** : `migrateIfNeeded()` (`v11.js`) recopie désormais le dépôt V1.0 dans les Réglages **même si `schemaVersion` vaut déjà 2`, puis retourne `{ migrated: false, depotMigrated }` ; `layout-responsive` T8 repart d'un état V1.0 propre ; attente obligatoire de la disparition de `#app-loader` avant chaque capture.
- **C8 — Ménage** : `tests/tmp-smoke-l3.mjs` et les six suites V1.0 périmées supprimés ; `git worktree prune` exécuté ; tableau de reprise dans `docs/TESTS.md`.
- **Version** : **1.1.1** (Réglages › À propos), cache `prime-v37` / `v37`.

**C6 complété dans `TomTomClient`** (l'action `route` répondait 500 sans TomTom), séparateur « · » de la sous-ligne, attente du chargement pour les captures 360, sélecteur T7 ; suites Playwright lancées par Claude sous Chrome : v11-journey 53/53, layout-responsive 170/170, v11-import 11/11, route-map 69/69, reorder-island 34/34, full-journey 211/212 (tuiles de carte uniquement).

**Tests exécutés dans la session de développement :** `TrafficTest.php` **29 ✓** (nouvelles assertions : « TomTomClient lève TrafficUnavailableException quand le client HTTP lève RuntimeException », « TomTom injoignable => repli OSRM sans trafic en direct », « optimize expose traffic.source = osrm en repli », « optimize reste calculé quand TomTom est injoignable », « optimize expose traffic.source = tomtom quand le direct fonctionne ») (nouvelles assertions : « TomTom injoignable => repli OSRM sans trafic en direct », « optimize expose traffic.source = osrm en repli », « optimize reste calculé quand TomTom est injoignable », « optimize expose traffic.source = tomtom quand le direct fonctionne ») ; `v11-model.test.mjs` **41 ✓** (« dépôt recopié même si le schéma est déjà en 2 », « reprise du dépôt sans effet une fois le dépôt en place ») ; `PwaTest.php` **110 ✓**.

**Non exécuté ici :** les suites Playwright (WebKit et Chromium échouent au lancement avec `spawn EPERM` : le bac à sable de la session bloque la création du sous-processus) et donc les captures de `docs/preuves/v1.1/`. Elles sont lancées et les captures refaites par le relecteur, hors de la session de développement. Assertions ajoutées en attente de cette exécution : récap 360 « Départ du dernier arrêt (pas de retour au dépôt) · trajet non compté », carte Domicile entière visible à 390 × 844, absence de carte « Retour au dépôt », ligne d'arrêt 16 px / 13 px empilée avec créneau « avant 7h ».

**Décisions « À valider par Hamdi » :**
- `traffic.source` est normalisé en `tomtom` / `osrm` dans les réponses publiques, alors que `LegTimer` garde en interne `osrm-coef` (détail du coefficient horaire) : contrat stable pour le téléphone sans changer le moteur.
- `returnToDepot` est transmis au téléphone par `planSnapshot()` et accepté sous les deux graphies (`returnToDepot` / `return_to_depot`) pour ne pas casser les tournées déjà enregistrées.
- Le dossier du worktree `%TEMP%\pl-base` est retiré de Git mais n'a pas pu être effacé (droits Windows hors espace de travail) : `git worktree list` ne le référence plus, le dossier peut être supprimé à la main.

## V1.1.2 — Lot D : route réelle, position en direct, fiche du point (2026-12-03)

**Objectif :** terminer le Lot D commencé par DeepAI (arrêté avant le commit) : D1 tracé routier réel par tronçon, D2 position en temps réel, D3 nom obligatoire, contact et fiche du point.

**Réalisé :** reprise du travail non commité laissé sur `v1.1` (fichiers modifiés après le commit M4f), revue et nettoyage (indentation, traces de débogage `console.error` qui faisaient échouer `reorder-island`, essai non demandé sur le glisser de Réorganiser annulé, styles déplacés dans `clarte.css` avec les jetons de couleur). Compléments : tracé TomTom en secours d'OSRM dans `optimize`, trajet domicile approximatif signalé, capsule « Tracé approximatif » (au lieu d'une pastille sur la carte), suivi GPS repris à la réouverture d'une tournée et point bleu affiché dès le lancement, perte de signal passagère tolérée 10 s, nom/contact recopiés dans les arrêts des tournées types et de la liste du jour, type/enseigne/créneau conservés dans la tournée en cours, modification du nom et du contact depuis une tournée type, export des colonnes de contact, enregistrement du nom à l'import, lignes « nom puis adresse » sur deux lignes, fiche du point réécrite (heures HH:MM, enseigne lisible, carnet de lieux en complément, glisser pour fermer), bogue `getState` absent dans `map.js` corrigé.

**Tests :** PHP toutes vertes (PwaTest 110, RouteGeometry 13, ImportExport 22, TimeWindow 41, Traffic 29, ApiIntegration 22, AddressRecognition 32, SearchScan 34, AiService 18, Autocomplete 15, TspSolver) ; Node et navigateur vertes (v112-lot-d 91, full-journey 212, layout-responsive 170, route-map 69, webkit-sheet 45, button-contrast 51, v11-model 41, v11-journey, v11-import, install-capsule 14, explicit-geocode 6, live-tour, history, phase10, place-book, route-style, backup). Exécutées sous Chromium mobile (WebKit indisponible dans l'environnement de reprise) avec le faux OSRM local : `reorder-island` garde 2 contrôles de glisser propres à Chromium (même résultat sur la base `2053b0e`), à relancer sous WebKit.

**Reste à faire :** relancer les suites Playwright sous WebKit sur le poste, validation iPhone, report du lot dans `v1.2` (colonnes `lieux.nom`, `telephone`, `email`, `informations`, API, sync, RGPD, cache v39) en gardant le contrôle M4f V12-HOME.


## V1.2 — lots R, M5, M8 (en cours)

- **Fusion v1.1 → v1.2** (`Merge v1.1 dans v1.2`) : titres de `ETAT_PROJET.md` et `TESTS.md` pris dans la version v1.2 ; sections des deux côtés conservées. Fichiers de tests en conflit éventuels à lister à la relecture.
- **Lot R** (`database/migrations/002_lieux_contact.sql`) : nom des lieux obligatoire (60 car.) ; téléphone (40), e-mail (120, validé), informations (500). Les noms vides existants reçoivent enseigne + adresse, sinon « Point ». Mention RGPD ajoutée.
- **Lot M5** (`public/assets/js/sync-queue.js`) : file IndexedDB, envoi par lots de 50, retrait après accusé (`recu`, `doublon`, `refuse`). Les `refuse` sont retirés pour ne pas bloquer la file. Non fait : cache des affectations (`tours.today`), émission de `reorganiser` et `point_ajoute`, cache de l'écran hors ligne, notification de planning modifié.
- **Lot M8** : `scripts/check-server.php` (OK/ÉCHEC, sans clé affichée), `docs/DEPLOIEMENT-IONOS.md`. `scripts/purge.php` était déjà présent et conforme.

**Décisions « À valider par Hamdi » (V1.2) :** migration 002 et repli de nom « Point » ; compte rendu de la fiche de lieu enregistré via `places.save` en mode compte ; `refuse` retiré de la file ; `check-server.php` exige PHP 8.2 (la spec), alors que le projet annonce 8.1+ ; `docs/ETAT_PROJET.md` garde la mention historique « cache v38 » de la v1.1.2.

**Reste à faire :** M6 (import des données du téléphone, `migration.import_device`), M7 (import/export serveur, filtre chauffeur), M9 (version 1.2.0, CHANGELOG, tests et captures, décisions finales), M5 compléments listés ci-dessus.

## V1.2 — lots M6, M7 et M9 (partiels)

- **M6** : `migration.import_device` (admin, dispatcher) reprend les lieux de l'export local, sans domicile. Rapprochement par `findProche` (boîte d'environ 50 m, même nom ou adresse) ; rejeu sans doublon. Bouton « Importer les données de ce téléphone » dans Réglages. Tournées types et historique non repris.
- **M7** : sur compte, l'import Excel/CSV écrit les tournées types et les lieux via `tourtypes.save` (réservé à admin et dispatcher). Non fait : filtre « Chauffeur » et période dans l'export d'historique.
- **M9** : version 1.2.0 dans Réglages › À propos. CHANGELOG `[1.2.0]` non rédigé tant que M7 n'est pas complet.

**À valider par Hamdi (M6, M7)** : rapprochement des lieux par nom et boîte de 0,0005° (au lieu d'un rayon strict de 50 m) ; import Excel sur compte sans colonne « Tournée » : le point reste ajouté à la tournée du jour en local ; `tourtypes.save` crée les lieux nouveaux sans id (rapprochement côté serveur).

**Reste à faire :** M7 (filtre chauffeur et période à l'export), M6 (tournées types et historique), M9 (CHANGELOG 1.2.0, documentation finale).

## V1.2 — tests serveur et correctifs (Claude)

Bugs trouvés par les tests serveur, corrigés :

- **`places.save` en HTTP 500** pour admin et dispatcher : `$contactDe` manquait dans les variables importées par la fonction.
- **Contrat de synchronisation** : l'arrivée, la fin sur place et l'échec étaient refusés par le serveur (aucun lieu envoyé), puis retirés de la file : les arrêts étaient perdus. Le téléphone envoie maintenant le lieu de l'arrêt (`arretPourSync`) ; le départ porte tous les arrêts prévus et le serveur les crée dès le départ (un arrêt jamais visité reste « prevu ») ; l'échec et la fin sur place créent l'arrêt s'il manque. La fin de tournée envoie ses totaux.
- **Contact absent de `tours.today` et `tourtypes.list`** : `findAvecLieux` ne lisait ni téléphone, ni e-mail, ni informations.
- **Reprise de l'historique** : les points inconnus du carnet gardent leur nom et leur adresse (avant : nom = adresse, adresse vide).
- **Migration 002** : un lieu d'enseigne « Autre » sans nom ne reçoit plus le préfixe « Autre ».
- Cache PWA `v40`.

Nouvelle suite `tests/V12ServeurTest.php` (59 assertions, voir `docs/TESTS.md`). Restent : refonte du design dispatcher/admin, puis tests d'interface et captures en une seule passe.


## V1.2 — Design Liquid Glass (admin/dispatcher)

Application du design « Liquid Glass » (docs/DESIGN-Mobile-Dispatcher-LiquidGlass.md) aux écrans admin et dispatcher en 4 lots, un commit par lot. Le chauffeur garde exactement le design « Clarté » ; le mode sans compte n'est pas touché ; aucune action de l'API, de `src/` ni de la base n'a changé.

- **Lot 1 — socle** (`8c5aa58`) : `public/assets/css/liquid-glass.css` (variables, `.win` fenêtre, `.lg` verre, cartes et listes, boutons pilules, lentille, notification, Dock ; repli opaque sans `backdrop-filter`, `prefers-reduced-motion` respecté) ; `public/assets/js/liquid-glass.js` (classes `role-bureau` / `lg-auth`, Dock des 9 icônes avec noms, point actif et défilé vers l'icône active) ; carte Leaflet en fond derrière la fenêtre ; Connexion en Liquid Glass (les trois rôles) ; cache `prime-v41` / `v41`.
- **Lot 2 — Planning · jour** (`c76951a`) : « Planning » + « ‹ Semaine 49 › », bande des jours Lun.–Sam. (aujourd'hui en rouge, choisi en rond noir, points des tournées, point rouge de conflit), chiffres Tournées · Affectées · À régler, liste du jour (pastille couleur, « 12 points · 05:00 », initiales + nom), lignes rosées « Karim B. a déjà la Tournée 1 », « Affecter », « Dupliquer la semaine ». Feuille « Affecter une tournée » sur la fenêtre assombrie : TOURNÉE TYPE en lentille, CHAUFFEUR avec état réel, « Annuler » / « Affecter à Mehdi R. », phrase « Mehdi trouvera sa tournée prête vendredi matin. ». Aucun bouton « Publier le planning ».
- **Lot 3 — Tournées types, détail, Points, Importer** (`6a10e41`) : recherche « Tournée, magasin, adresse », « Nouvelle », « POINTS DE LIVRAISON » (« Tous les points », « Importer une liste ») ; détail avec chiffres Départ · Durée · Distance · Fin, ligne de point enrichie (enseigne) et sautés estompés, « Optimiser l'ordre » (`optimize` puis `tourtypes.save`) et « Ajouter un point » ; écran « Points » = carnet des lieux (nom, téléphone, e-mail, informations) ; « Vérifier l'import » restylé.
- **Lot 4 — Équipe, fiche, Réglages** (`f867148`) : filtre « Tous · Chauffeurs · Bureau », lecture seule pour le dispatcher, « Inviter » (création de compte avec mot de passe temporaire, aucune « invitation en attente »), fiche utilisateur « Ce que … peut faire » + rappel géolocalisation ; Réglages : profil avec e-mail, rappel du Dock ; « Ma tournée » ouvre les écrans chauffeur (Clarté), « En direct » et « Statistiques » = écrans vides annonçant V1.3 / V1.4, sans chiffres.
- **Lot 5 — corrections** : `liquid-glass.js` et `screens/bureau.js` ajoutés au précache du service worker (aujourd'hui indispensables au démarrage hors ligne) ; ligne « Mot de passe » dans les Réglages (admin, dispatcher) avec champ « Mot de passe actuel » et bouton « Annuler » ; case « Distance » masquée quand elle est inconnue (affichée en km après « Optimiser l'ordre ») ; cache `v42`.

**À valider par Hamdi** : l'accueil de l'encadrement démarre sur le Planning ; case « Rester connecté » non ajoutée (session déjà de 30 jours, aucun champ côté serveur) ; « Dupliquer la semaine » garde l'action actuelle (copie de la semaine précédente) ; l'heure de fin estimée, la distance et les « chauffeurs et jours habituels » ne sont pas affichés (aucune donnée fiable côté client) ; « À régler » compte les conflits du jour ; réglages sans « Notifications » (aucun réglage existant) — le « Mot de passe » est ajouté dès le Lot 5 ; hauteur de fenêtre tenue compte de l'encoche (`safe-top` + 54 px plutôt que 54 px).

## V1.3 — Suivi en direct (mobile)

Suivi des tournées du jour sur le téléphone de l'admin / dispatcher (design Liquid Glass déjà validé ; chauffeur inchangé, design « Clarté »). 4 lots, un commit par lot. `docs/SPEC-V1.3.md` détaille les actions ; `docs/RGPD.md` précise le traitement de la position.

- **Lot 1 — serveur** (`6dd0eb1`) : migration `003_suivi_direct.sql` (`tournees.duree_prevue_s`, `distance_prevue_m`, `fin_prevue`, `derniere_lat`, `derniere_lng`, `derniere_position_le`, `utilisateurs.telephone`) ; `SyncService` enregistre le plan du départ (`data.plan`, ETA `etaAt` → `arrets.arrivee_prevue`) et efface la dernière position en `fin_tournee` ; `tours.position` (dernière position de SA tournée démarrée non terminée, 10/min, sans rejeu) ; `live.today` (admin + dispatcher : tournées, affectations non démarrées, compteurs, pause, fin prévue / planifiée, écart, position ≤ 10 min, arrêts détaillés) ; `users.*` téléphone (40 caractères) ; limites dans `config/config.example.php` ; `docs/SPEC-V1.3.md`.
- **Lot 2 — téléphone du chauffeur** (`57f0d27`) : départ envoyé avec `data.plan = { duree_s, distance_m }` et `etaAt` par arrêt ; `live-position.js` envoie la position (60 s ou 150 m, min 20 s) avec `fin_prevue` et `en_pause`, en ligne seulement, sans file d'attente, arrêt immédiat fin / abandon ; ligne discrète sur « Tournée prête » : « Votre position est partagée avec le bureau pendant la tournée, et seulement pendant la tournée. » ; champ « Téléphone » dans la fiche utilisateur (admin).
- **Lot 3 — écran « En direct »** (`d66e947`) : carte Leaflet en fond (tracé par tournée en cours — partie faite en trait plein, reste en pointillés — via `route`, cache par tournée + liste d'arrêts, repli en ligne droite), camion rond + initiales (gris en pause, absent si position inconnue) ; fenêtre basse : En cours · Livrées · Échecs · Retards (écart > 5 min), carte par tournée (« Tournée N · Karim B. », barre de progression, « 8/12 livrés · fin prévue ~10:52 », pastille « En retard de X min » / « En avance de X min » / « À l'heure » / « En pause · X min »), tournées pas parties en bas (`Départ prévu 05:00`), terminées repliées (`Terminée à 09:48`) ; rafraîchissement 20 s selon `document.visibilityState`, bandeau « Hors ligne · données de HH:MM » ; sans bascule « Plan | Trafic » (aucune couche trafic sur la carte).
- **Lot 4 — détail + notification + docs** (à suivre — hash rappelé dans le compte rendu) : détail « ‹ En direct », carte centrée, « Tournée 1 · Karim B. » + pastille, Livrés · Fin prévue · Écart, « Appeler Karim » (`tel:`, seulement si téléphone connu) et « Centrer », « TOUS LES ARRÊTS » (livrés barrés + heure verte, échec rouge + motif, suivant « En route » rosé, à venir `~HH:MM`) ; notification « Livraison échouée · Tournée 1 » (nouvel échec entre deux rafraîchissements seulement, « Voir » → détail, disparaît après 8 s) ; `docs/RGPD.md` ; cache `prime-v43` / `v43` (+ précache `live-direct.js`, `live-position.js`).

**À valider par Hamdi** : `tours.position` accepte mais n'enregistre pas `en_pause` (la pause vient des événements `pause` / `reprise` de `tours.sync`) ; tournées sans tournée type affichées « Tournée · Nom » ; pas de bascule « Plan | Trafic » (aucune couche trafic disponible sur la carte) ; la notification d'échec mentionne le dernier échec connu (le serveur ne remonte pas l'arrêt fautif précis, seuls les compteurs et la liste des arrêts sont servis) ; la distance « parcourue » de 150 m est mesurée à vol d'oiseau depuis la dernière position envoyée (indicateur simple de déplacement).

## V1.3 — Refonte du design selon la maquette
- Lots A à G achevés sur 1.3 : socle Liquid Glass isolé dans #bureau-root, masquage strict du DOM chauffeur côté bureau/connexion et colonne centrée 430 px sur fond #DCD8CF.
- Écrans refondus selon docs/maquettes/mobile-dispatcher/*.html : Connexion, Planning, Affecter (Lot C), Tournées types, Tournée type · détail, Points, Importer (Lot D), Suivi en direct, Détail d'une tournée et cartes Leaflet CARTO Voyager (Lots E, E-bis), Équipe, Fiche utilisateur, Réglages, Statistiques (Lot F).
- Animations façon macOS en Web Animations API dans public/assets/js/lg-animations.js (Lot B : Échelle, Génie, feuilles, glissements, grossissement Dock, prefers-reduced-motion).
- Contrôle final Lot G (51) : 11/11 écrans à 0 écart sur 13-maquette.test.mjs en Chromium et WebKit, compare-*.png (WebKit 390×844) et *-desktop.png (1440×900) conformes, 13-animations OK, 18 suites PHP vertes.

## V1.3.1 — Répartition automatique

Planificateur automatique multi-chauffeurs pour l'admin et le dispatcher (sur la branche 1.3.1, 4 lots). docs/SPEC-V1.3.md décrit les 4 actions API.

- **Lot 1 — moteur & API** ( 634c09) : RepartitionService (matrice OSRM unique, 1–99 points, 1–10 chauffeurs, durée max 120–720 min, 12 secteurs angulaires de charge équilibrée, recherche locale sur 8 plus proches voisins + 2-opt, ordonnancement final TimeWindowPlanner / TspSolver, fin prévue via TomTomClient ou coefficients horaires OSRM), actions epartition.disponibles, epartition.calculer, epartition.evaluer (admin/dispatcher, CSRF, 10/min), limites dans config/config.example.php.
- **Lot 2 — fenêtre « Répartition automatique »** (d6c01c) : écran screens/repartition.js en 4 étapes (Points + lasso ray-casting + pastilles tournées types + recherche sans accents, Chauffeurs disponibles + estimation locale, Date/charge, Résultat avec tracés oute.legs, alertes, jauge, dépliage, menu arrêt epartition.evaluer, échange/ajout de chauffeur, recalcul et affectation), accès depuis le Planning et le Dock (« Répartir »), garde d'abandon à la fermeture.
- **Lot 3 — affectation au planning & migration** (7da3a33) : migration  04_repartition_ponctuelle.sql (	ournees_types.ponctuelle), filtrage ponctuelle = 0 dans TourneesTypesRepository::list() et TourTypeStatsService, action epartition.affecter (5/min, transaction PDO unique, revérification disponibilité -> 409), version appli 1.3.1.
- **Lot 4 — correctifs et finitions** : import surTracesRoutiers corrigé dans epartition.js, calque carte dédié getRepartitionLayer / clearRepartitionLayer dans map.js, blocage hors ligne (« La répartition nécessite une connexion »), budget temps équitable par angle (4 s / 12) dans RepartitionService::calculer, suppression automatique des tournées ponctuelles orphelines dans planning.unassign, cache PWA prime-v75 / 75.

**Choix faits seul** : utilisation d'une colonne 	ournees_types.ponctuelle plutôt que de rendre ffectations.tournee_type_id nullable (compatibilité immédiate avec Planning, Suivi en direct et tournée chauffeur sans modification des jointures existantes) ; échange de chauffeur à l'étape 4 parmi les chauffeurs libres de la date en affichage seul ; pas de bouton ni d'écran modifié côté chauffeur.

**Limites** : aucune suite de tests exécutée ou ajoutée dans cette mission (contrôle limité à php -l, 
ode --check et vérification des imports ES) ; la migration database/migrations/004_repartition_ponctuelle.sql doit être appliquée avant la recette.

## 2026-12-12 — Correctif Optimisation des tournées (V1.3.x)

- **Causes corrigées** : tournées libres enregistrées dans l'ordre alphabétique des cases cochées ; « Optimiser l'ordre » d'une tournée type envoyé avec eturn_to_depot: false ; solveur basé sur les seules durées OSRM (favorisant des rocades en zigzag) ; emoveCrossings() sans contrôle géométrique ; arbitrage TomTom acceptant un alternatif dès 300 s de gain sans plafond de distance ni de croisements ; heuristique > 14 arrêts limitée à 12 passes ; RepartitionService basé sur les durées seules.
- **Décisions appliquées** : routes réelles d'abord (matrice OSRM durée + 30 s/km dans RouteCostMatrix, utilisé uniquement pour ordonner) ; suppression géométrique des croisements (TourLegibility) dans la tolérance de coût routier (max 1,5 % ou 60 s) ; arbitrage TomTom encadré (lt_max_cost_ratio = 1.03, croisements <= référence, gain >= max(300 s, 3 %)) ; heuristique renforcée par recherche locale itérée double-bridge + Or-opt inversé (	ime_budget_ms = 1500, arrêt à 40 stagnations) ; optimisation automatique des tournées libres à la création et réutilisation avec point_ids (OrdreTourneeService, sans TomTom, repli non bloquant) ; retour au dépôt forcé côté tournées types et coût commun dans RepartitionService.
- **Fichiers créés / modifiés** : src/Services/RouteCostMatrix.php, src/Services/TourLegibility.php, src/Services/OrdreTourneeService.php, src/Services/OptimizationService.php, src/Services/TspSolver.php, src/Services/RepartitionService.php, src/Api/routes-routage.php, src/Api/Metier/Repartition.php, src/Api/Metier/TourneeLibre.php, public/assets/js/tourtype-actions.js, public/index.php, public/sw.js, config/config.example.php, 	ests/TourOptimizationQualityTest.php, scripts/comparer-ordres.php.

## 2026-12-12 — V1.3.3 : Barre de menus macOS du bureau

Branche `v1.3.3` ouverte depuis `v1.3.1` (après push de `v1.3.1`). Ajout de la barre de menus fixe 32 px en haut du bureau ordinateur (admin / dispatcher uniquement) : 8 menus macOS reliés aux actions existantes, raccourcis clavier Mac/Windows, fenêtres À propos / Raccourcis / Nouveautés, indicateurs Direct (avec panneau et coupure alertes 1 h), Livrés, Échecs, Trafic, Météo du dépôt OpenWeatherMap (`meteo.depot`, cache serveur 30 min), Synchro, centre de notifications local (`menubar-notifs.js`), Recherche, Pastille utilisateur et Date/heure 24 h. Décalages `HAUT_MIN = 40` et `.lg-notification { top: 40px }`. Tests : `tests/menubar.test.mjs` (27/27) et `tests/MeteoTest.php` (13/13), contrôle visuel Playwright multi-largeurs OK. Cache `prime-v133` / `v133`. Aucune migration.


## 2026-12-13 — V1.4.0 Livraison & preuves (Lots 1 à 11)
- Branche `v1.4` : migration `020_livraison_preuves.sql` (idempotente), rôles `preparateur`, protocoles configurables Magasin/Boutique/Chargement, catalogue produits avec scan hors ligne `zxing-wasm@2`, préparation commande, chargement dépôt, feuilles terrain + signature, stockage IndexedDB `prime-livraison`, fiches mobile & bureau 720 px + export PDF, purge médias `scripts/purge-medias.php`.

## V1.5 — Page Statistiques (v207)
- Nouvelle page Statistiques (fenêtre 1360 × 768, barre latérale, 6 sections, version mobile) ; API stats.apercu / tournees / chauffeurs / magasins / produits / recommandations / reco.ignorer ; migration 021 (stats_recos_ignorees, stats_recos_cache) ; recommandations rédigées par l'IA sur chiffres agrégés (nombres contrôlés). Ancienne API stats.bureau retirée. Non testé sur base réelle (phase de tests de la version).

- 2026-12-18 · test: test de charge local v1.5-perf (Apache+fcgid, 30 chauffeurs + 5 bureau, pic 60) : p95 tours.sync 181 ms, p95 live.today 223 ms, plafond ~58 req/s ; cohérence OK ; rapport docs/CHARGE-v1.5-perf.md

- 2026-12-18 · fix: 5 défauts du test de charge corrigés (arrêt dupliqué, cache stats, limite de connexion IP+e-mail, home-fixture, événements refusés) ; rapport docs/CHARGE-v1.5-perf.md § 8 : p95 tours.sync 181→135 ms, p95 live.today 138→111 ms, seuil de dégradation inchangé (20–30 clients simultanés)

## 2026-12-24 — 1.7.0.2 Restauration

- Lots 1 à 5 livrés (migration 028_consignes), puis correctifs d’affichage de la fiche : assets v270.
- Vérifié au navigateur sur la base de test : livraisons CHR (réserve, refus, dépose sans présence), consignes, fiche, PDF (contenu), En direct, statistiques, une livraison Produits frais. Aucun test écrit ni lancé.
- Non vérifié : livraison Colis, hors ligne, lien « Voir ses consignes » de la fiche point, mise en page imprimée du PDF.
- Constat antérieur à la version : la colonne « Écarts BL » des statistiques compte toutes les lignes du bon.

- 2026-12-24 : « Écarts BL » des statistiques corrigé (mêmes écarts qu’En direct). Syntaxe contrôlée, écran non revu.

- 2026-12-24 : PDF de la fiche, chiffre « Écarts BL » aligné sur totauxLivraison (produits ajoutés non comptés), assets v271. Syntaxe contrôlée, PDF non revu.

## 2026-12-28 — V1.7.2 (couleurs/points des tournées bureau, annulation d'arrivée chauffeur, v290)
- Lot 1 : migration `033_couleur_tournee.sql`, palette 24 couleurs + angle d'or (`CouleursTournees.php`, `bureau-format.js`), registre persistant hors ligne, `couleur` dans les API et tous les appels `couleurTournee` alignés.
- Lot 2 : fabricant unique `map-stop-marker.js` (cercle coloré + numéro blanc, badges fait/échec, anneau prochain) appliqué sur les 4 cartes bureau (accueil Tournées, détail En direct, vue d'ensemble En direct, répartition étape 4).
- Lot 3 : route groupée `map.infos_jour` (1 requête par date) et popup Liquid Glass unique `map-stop-popup.js` (nom, adresse, tournée/position, chauffeur, quantité/unité) sur les 4 cartes (et dans `rep.menuArret`).
- Lot 4 : chauffeur « Annuler l'arrivée » (feuille de livraison + carte/ligne d'arrêt, confirmation si données saisies, nettoyage local/photos/envois/unités, refus serveur si `fait`/`echec`/`verrouillee`, suppression livraison `en_cours`). Assets v289 → v290.

