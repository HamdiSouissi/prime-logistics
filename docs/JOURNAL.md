# Journal de bord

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
