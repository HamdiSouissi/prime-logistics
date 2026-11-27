# État du projet — Prime Logistics (mis à jour : 2026-11-27)

## En bref

PWA mobile de planification de tournées, PHP 8.1+ natif / JS natif / Leaflet, sans base de données ni framework. Une seule page, API JSON sans état dans `public/api/`.

## Avancement

Étape actuelle : 3 — Géocodage et adresses réelles (100 %, en attente du feu vert client).
Terminé : fondations, vhost Apache, design « Épure », trois écrans, Leaflet/Geist locaux, repli OSM, états obligatoires, géocodage Nominatim réel avec cache et 1 req/s global, collage séquentiel, dépôt biaisé, suppression annulable, démo isolée en `dev`.
Prochaine action : Phase 4 — moteur d'optimisation (OSRM + TSP).

## Décisions clés (ne pas remettre en cause sans raison)

- Racine du projet = `C:\laragon\www\prime-logistics` (document root Apache : `public/`).
- Environnement de référence : Apache/Laragon, hôte `prime-logistics.test` (config dans `C:\laragon\etc\apache2\sites-enabled\auto.prime-logistics.test.conf`). `php -S localhost:8000` reste un dépannage monofil.
- Clé CARTO acceptée côté navigateur (exception documentée) : elle doit être restreinte au domaine de l'appli dans l'espace CARTO.
- Aucune dépendance sauf Leaflet, hébergée localement en Phase 2 ; Geist auto-hébergée.
- `gemini-3.5-flash-lite` remplace `gemini-2.5-flash` (déprécié).
- `map.api_key` ajouté : sans clé, le front utilisera `tile.openstreetmap.org`.
- Limite 1 req/s **globale** pour Nominatim et OSRM, en plus du rate limit par IP ; `flock` dans `GlobalThrottle`, espacement front de 1 100 ms pour le collage.
- Nominatim : `countrycodes=fr,it`, `accept-language=fr`, `limit=3`, `addressdetails=1`, `bounded=0`, `viewbox` ~50 km autour du dépôt, cache 30 jours. Jamais d'autocomplétion.
- `ping` exempté du contrôle d'origine (health-check) ; toutes les autres actions protégées (`geocode` : 30 requêtes/min/IP en dev).
- Données factices uniquement en `dev` (`state-demo.js` importé dynamiquement) ; stockage séparé `:dev` / `:prod` ; CSP `script-src 'self'` sans `unsafe-inline`/`unsafe-eval`.
- Test mobile Wi-Fi : `php -S 0.0.0.0:8000 -t public`, URL `http://192.168.0.33:8000`, origines dev correspondantes autorisées.
- Durées toujours présentées « sans trafic en temps réel » ; ordre calculé par le TSP, jamais par l'IA.

## Conventions du projet

- PHP : `declare(strict_types=1)`, espace de noms `PrimeLogistics\`, autoload maison, types partout, commentaires en français.
- JS : modules ES, noms en anglais, `textContent` uniquement pour les données externes.
- Un fichier écrit à la fois, vérifié par `php -l` ou exécution.
- Documentation et journal dans `docs/`.

## Carte des fichiers importants

- `src/bootstrap.php` — autoload, config, gestion d'erreurs.
- `src/Config.php` — accès dot-notation à `config/config.php` (ignoré par Git).
- `public/api/index.php` — routeur JSON unique ; action `geocode` protégée.
- `src/Http/Response.php` — format JSON + CSP.
- `src/Security/` — OriginGuard, RateLimiter, Validator.
- `src/Support/` — FileCache, HttpClient, Logger, ErrorHandler, GlobalThrottle.
- `src/Services/NominatimClient.php` — géocodage réel, libellé propre, biais dépôt, cache.
- `public/index.php` — coquille des trois écrans, config du fond de carte injectée par `data-*`, démo conditionnelle.
- `public/assets/js/app.js` — orchestration, carte et import conditionnel de la démo.
- `public/assets/js/state-demo.js` — jeux de données factices, chargés uniquement en `dev`.
- `public/assets/js/screens/add.js` — recherche réelle, choix des résultats, collage séquentiel.
- `public/assets/css/tokens.css` — jetons « Épure » (source de vérité visuelle).
- `docs/CAHIER_DES_CHARGES.md`, `docs/DESIGN.md`, `docs/PLAN.md`, `docs/JOURNAL.md`, `docs/TESTS.md`.

## Points d'attention / bugs connus

- Serveur PHP intégré Windows monofil : un appel IA long bloque les autres requêtes en dev.
- CARTO raster exige une clé depuis le 25/09/2026 ; sans clé, filigrane « API KEY REQUIRED ».
- Nominatim : interdiction du suivi de véhicules et des données personnelles ; rester sur de la planification.
- `storage/cache/` doit rester accessible en écriture (cache géocode, quota, verrou global) ; les fichiers générés sont ignorés par Git.

## En attente (client ou utilisateur)

- Clé CARTO (gratuite) si le fond Positron est souhaité ; sinon fond OSM de repli.
- Clés Groq/Gemini pour tester l'IA en Phase 6 (facultatif).
- Feu vert pour la Phase 4 (moteur d'optimisation).
