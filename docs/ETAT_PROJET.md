# État du projet — Prime Logistics (mis à jour : 2026-11-27)

## En bref

PWA mobile de planification de tournées, PHP 8.1+ natif / JS natif / Leaflet, sans base de données ni framework. Une seule page, API JSON sans état dans `public/api/`.

## Avancement

Étape actuelle : 7 bis — marque officielle, chargeur, animations, actualisation, partage QR et guide d'installation (100 %, commit créé).
Terminé : fondations, design « Épure », trois écrans, géocodage Nominatim réel avec normalisation des arrondissements et secours simplifié, collage séquentiel, démo isolée en `dev`, optimisation OSRM + TSP, écran de tournée réel, nettoyage local des listes collées, IA Groq → Gemini → local avec contrôle anti-invention, actions `parse-addresses` et `summary` protégées, résumé non bloquant, PWA installable (manifest, icônes GD, service worker `prime-v2`, hors ligne, mise à jour proposée), puis marque Prime Logistics six SVG, loader 2 s minimum, animations sobres, actualisation/effacement contrôlés, QR local et guide d'installation multi-plateformes.
Prochaine action : feu vert client pour la Phase 8 (finitions) ; commit `Phase 7 bis` créé, sans push ni remote.

## Décisions clés (ne pas remettre en cause sans raison)

- Racine du projet = `C:\laragon\www\prime-logistics` (document root Apache : `public/`).
- Environnement de référence : Apache/Laragon, hôte `prime-logistics.test` (config dans `C:\laragon\etc\apache2\sites-enabled\auto.prime-logistics.test.conf`). `php -S localhost:8000` reste un dépannage monofil.
- Clé CARTO acceptée côté navigateur (exception documentée) : elle doit être restreinte au domaine de l'appli dans l'espace CARTO.
- Aucune dépendance sauf Leaflet, hébergée localement en Phase 2 ; Geist auto-hébergée.
- `gemini-3.5-flash-lite` remplace `gemini-2.5-flash` (déprécié).
- `map.api_key` ajouté : sans clé, le front utilisera `tile.openstreetmap.org`.
- Limite 1 req/s **globale** pour Nominatim et OSRM, en plus du rate limit par IP ; `flock` dans `GlobalThrottle`, espacement front de 1 100 ms pour le collage.
- Nominatim : `countrycodes=fr,it`, `accept-language=fr`, `limit=3`, `addressdetails=1`, `bounded=0`, `viewbox` ~50 km autour du dépôt, cache 30 jours. Jamais d'autocomplétion.
- `ping` exempté du contrôle d'origine (health-check) ; toutes les autres actions protégées (`geocode` : 30 requêtes/min/IP en dev, `optimize` : 10/min/IP).
- Données factices uniquement en `dev` (`state-demo.js` importé dynamiquement) ; stockage séparé `:dev` / `:prod` ; CSP `script-src 'self'` sans `unsafe-inline`/`unsafe-eval`.
- Test mobile Wi-Fi : `php -S 0.0.0.0:8000 -t public`, URL `http://192.168.0.33:8000`, origines dev correspondantes autorisées.
- Durées toujours présentées « sans trafic en temps réel » ; ordre calculé par le TSP, jamais par l'IA.
- `optimizer.exact_max = 14` après mesure temps et mémoire : 229,82 ms et 8 Mo à 14 arrêts, sous 500 ms et 128 Mo ; au-delà, 10 départs plus proche voisin avec 2-opt / Or-opt alternés. Voir `docs/DECISIONS.md`.
- Deux appels OSRM espacés par le throttle global (table puis route) ; cellule `null` de la matrice → 422 `UNREACHABLE_ADDRESS` avec `details.stop_id` et `details.stop_label` pour surligner l'adresse.
- Contrat `optimize` : `order` = indices d'entrée, `sequence` = identifiants avec dépôt aux deux extrémités, `geometry` = tableau `[lng, lat]`, `legs` = un tronçon par déplacement avec `duration_s` et `distance_m`. Format exact dans `docs/ARCHITECTURE.md`.
- Toute modification du dépôt ou des adresses invalide immédiatement `state.tour` ; « Nouvelle tournée » efface la tournée après confirmation et conserve les adresses ; « Tout effacer » demande une confirmation distincte.
- Phase 6 : nettoyage **sur le téléphone puis côté serveur** avant tout appel IA ; aucun téléphone, e-mail, code d'accès ou nom ne quitte le téléphone. Journal `storage/logs/ai-outgoing.log` en `dev` uniquement, sans clé. Voir ADR-005.
- Phase 6 : Groq (`openai/gpt-oss-120b`, `json_object`, 0,1, `reasoning_effort: low`, 800 jetons) → Gemini (`responseMimeType: application/json`) → découpage local ; `AddressGuard` refuse tout nombre ou mot absent de la source nettoyée. L'IA ne décide jamais de l'ordre de passage, toujours calculé par le TSP.
- Phase 6 : `ai.enabled = false` supprime tout appel externe ; résumé demandé après l'affichage de la tournée, emplacement laissé masqué sans message en cas d'échec ; quota `rate_limit.ai = 10/min/IP` et OriginGuard sur les deux actions IA.
- Reconnaissance d'adresses : `Lyon 1…9`, `Paris 1…20` et `Marseille 1…16` sont convertis localement en code postal avant géocodage ; le code dérivé est accepté par `AddressGuard`. Un seul essai de secours avec requête simplifiée, espacé par le verrou global ; cache sous la requête normalisée. Voir ADR-006.
- Filtre de noms : seules les formes explicites `Mme/M./Mlle/Monsieur/Madame/chez X` sont retirées ; « Saint-Martin » et « Martin Luther King » passent intactes, côté téléphone et côté serveur.
- Phase 7 : service worker `prime-v2`, coquille précachée, `/api` jamais en cache, tuiles réseau d'abord plafonnées à 200, `offline.html` en secours ; toast « Nouvelle version disponible · Recharger », jamais de rechargement forcé pendant une tournée. Voir ADR-007.
- Phase 7 : dernière tournée persistée avec `depot`/`stops` dans `localStorage` (clés `:dev`/`:prod`) ; boutons Rechercher / Analyser / Planifier désactivés hors ligne avec explication.
- Phase 7 bis : six fichiers SVG dans `public/assets/brand/`； rouge `#E5202E` réservé au logo, orange `#FF4F00` aux actions ; icônes PNG 16/32/180/192/512 et masquable régénérées. Aucun service d'images externe.
- Phase 7 bis : chargeur html/css immédiat (fond blanc, lockup 220 px, camionnette A→B 2 s minimum, progression réelle plafonnée au temps écoulé, sortie fondu/zoom 300 ms, respect de `prefers-reduced-motion`) ; animations 150–350 ms en `transform`/`opacity`.
- Phase 7 bis : bouton « Actualiser l'application » : recharge conservant les données ou effacement total après confirmation, avec toasts « Application à jour » / « Données effacées » ; `/api` reste hors cache et la mise à jour reste non forcée.
- Phase 7 bis : partage QR généré localement par `qrcode-generator` (MIT, licence fournie), `app.public_url` vide en dev avec avertissement de lien local, ouverture `?src=qr` affichant le guide ; bandeau d'installation « Plus tard » 3 jours, masquage définitif en standalone, sans notifications push.
- Phase 7 bis : exception de dépendance unique `qrcode-generator` (un fichier, aucun appel réseau externe) ; `manifest.json` et `sw.js` `prime-v2` référencent la nouvelle marque et les nouveaux modules.
- Phase 7 : `app.allow_test_tunnels` n'autorise en dev que `https://*.trycloudflare.com` ; Android peut utiliser `chrome://flags/#unsafely-treat-insecure-origin-as-secure` avec `http://192.168.0.33:8000`. Outils de test uniquement, jamais dépendance de l'appli.

## Conventions du projet

- PHP : `declare(strict_types=1)`, espace de noms `PrimeLogistics\`, autoload maison, types partout, commentaires en français.
- JS : modules ES, noms en anglais, `textContent` uniquement pour les données externes.
- Un fichier écrit à la fois, vérifié par `php -l` ou exécution.
- Documentation et journal dans `docs/`.

## Carte des fichiers importants

- `src/bootstrap.php` — autoload, config, gestion d'erreurs.
- `src/Config.php` — accès dot-notation à `config/config.php` (ignoré par Git).
- `public/api/index.php` — routeur JSON unique ; actions `geocode`, `optimize`, `parse-addresses` et `summary` protégées.
- `src/Http/Response.php` — format JSON + CSP.
- `src/Security/` — OriginGuard, RateLimiter, Validator.
- `src/Support/` — FileCache, HttpClient, Logger, ErrorHandler, GlobalThrottle.
- `src/Services/NominatimClient.php` — géocodage réel, normalisation arrondissements, secours simplifié unique, biais dépôt, cache.
- `src/Services/ArrondissementNormalizer.php` — conversion certaine Lyon/Paris/Marseille et codes postaux dérivés.
- `src/Services/AddressQuerySimplifier.php` — requête de secours rue + code postal ou rue + ville.
- `src/Support/HttpClientInterface.php` — transport HTTP injectable pour tester le géocodage sans réseau.
- `src/Services/OsrmClient.php` — matrice et tracé, throttle global, validation des réponses.
- `src/Services/TspSolver.php` — Held-Karp (≤ 14) et heuristique multi-départs avec 2-opt / Or-opt.
- `src/Services/OptimizationService.php` — orchestration, séquence dépôt en premier/dernier et tronçons.
- `src/Services/{TextSanitizer,LocalAddressSplitter,AddressGuard,AiProvider,GroqClient,GeminiClient,AiService,AiServiceFactory}.php` — IA facultative, confidentialité et anti-invention.
- `src/Support/AiRequestJournal.php` — trace du texte sortant en `dev`, sans clé.
- `public/assets/js/ai-sanitize.js` — nettoyage sur le téléphone avant l'appel à notre API.
- `tests/TspSolverTest.php` — cas limites, matrice nulle, mesures temps/mémoire et écart qualité.
- `tests/AiServiceTest.php` — 18 assertions : confidentialité, secours Groq/Gemini/local, anti-invention, résumé.
- `tests/AddressRecognitionTest.php` — 25 assertions : arrondissements, secours, filtre de noms, garde anti-invention.
- `tests/PwaTest.php` — 23 assertions : manifest, icônes, marque, chargeur, modules précachés, QR local, service worker `prime-v2`, origines tunnel.
- `public/assets/js/tour-model.js` — adaptation du contrat API au modèle de l'écran de tournée.
- `public/assets/js/screens/tour.js` — résumé, étapes, formats français, confirmation et états.
- `public/index.php` — coquille des trois écrans, chargeur immédiat, marque, apple-touch-icon, manifest, `data-public-url`, config du fond de carte injectée par `data-*`, démo conditionnelle.
- `public/manifest.json`, `public/offline.html`, `public/sw.js`, `public/assets/js/pwa.js` — installation, secours hors ligne, cache `prime-v2`, mises à jour et nettoyage contrôlés.
- `public/assets/brand/` — six fichiers SVG de marque officielle ; `scripts/generate-icons.php` — déclinaisons PNG versionnées (GD).
- `public/assets/js/app.js` — orchestration, carte et import conditionnel de la démo.
- `public/assets/js/state-demo.js` — jeux de données factices, chargés uniquement en `dev`.
- `public/assets/js/screens/add.js` — recherche réelle, choix des résultats, collage séquentiel.
- `public/assets/css/tokens.css` — jetons « Épure » (source de vérité visuelle).
- `docs/CAHIER_DES_CHARGES.md`, `docs/DESIGN.md`, `docs/PLAN.md`, `docs/JOURNAL.md`, `docs/TESTS.md`.

## Points d'attention / bugs connus

- Serveur PHP intégré Windows monofil : un appel IA long bloque les autres requêtes en dev.
- CARTO raster exige une clé depuis le 25/09/2026 ; sans clé, `map.api_key` vide active automatiquement les tuiles OSM, sans filigrane.
- Nominatim : interdiction du suivi de véhicules et des données personnelles ; rester sur de la planification.
- `storage/cache/` doit rester accessible en écriture (cache géocode, quota, verrou global) ; les fichiers générés sont ignorés par Git.
- La coquille est servie en `cache-first` : toute modification de CSS/JS doit être accompagnée d'une modification de `public/sw.js` pour renouveler le précache ; en production, le toast propose alors la mise à jour.

## En attente (client ou utilisateur)

- Restreindre la clé CARTO au domaine de production dans l'espace CARTO (jamais affichée dans le code) ; sans clé, fond OSM de repli vérifié.
- Renseigner `app.public_url` en production pour que le QR code donne une URL HTTPS installable.
- Feu vert pour la Phase 8 (finitions) après le commit `Phase 7 bis`.
