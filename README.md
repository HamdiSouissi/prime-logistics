# Prime Logistics — V1.3.1

PWA de planification et d'optimisation de tournées de livraison : application chauffeur (mobile,
Liquid Glass) et console admin / dispatcher (ordinateur et mobile). PHP 8.3 natif, MySQL (PDO),
JavaScript natif (modules ES), Leaflet. Aucun framework ni Composer ; npm sert seulement aux tests
navigateur (Playwright).

- **Comptes et rôles** : administrateur, dispatcher, chauffeur (`pl_session` HttpOnly + CSRF), « Voir en tant que » en lecture seule.
- **Planning, tournées types, répartition automatique**, suivi en direct, synchronisation hors ligne (`sync-queue.js`).
- **Sans bloc `db`** dans `config/config.php` : mode V1.1 sans compte (téléphone seul).
- **Architecture** : `docs/ARCHITECTURE.md` · **Déploiement IONOS** : `docs/DEPLOIEMENT-IONOS.md` · **Tests** : `docs/TESTS.md` · **Audit** : `docs/audit/`.

> Les sections ci-dessous datent de la V0 (services externes et confidentialité) et restent valables.

## Conditions d'usage des services externes (à lire avant déploiement)

Cette application utilise l'API publique **Nominatim** du OpenStreetMap Foundation. Sa [politique d'utilisation](https://operations.osmfoundation.org/policies/nominatim/) impose : **au maximum 1 requête par seconde pour l'application entière**, un User-Agent identifiant l'application, une attribution visible, la mise en cache des résultats, et **l'interdiction de l'autocomplétion via Nominatim** (les suggestions sont fournies par Photon, voir Phase 9). Les données personnelles ou confidentielles ne doivent pas être envoyées à ce service. La politique interdit également les services dont la fonction principale est le géocodage ou le suivi de véhicules : Prime Logistics doit rester un outil de planification. Le serveur peut changer ; son URL est configurable dans `config/config.php` (`nominatim.base_url`). En cas d'usage commercial ou de montée en charge, prévoir une instance Nominatim propre ou un fournisseur payant.

Le serveur de démonstration **OSRM** est réservé à un usage non commercial modéré (≤ 1 req/s, aucune garantie de disponibilité). Remplacer `osrm.base_url` par un serveur auto-hébergé en production.

Les fonds **CARTO** raster exigent depuis le 25/09/2026 une clé API gratuite (https://carto.com/basemaps/apikey/). Sans clé, l'application utilise automatiquement les tuiles OpenStreetMap, sans erreur ni filigrane. L'attribution « © OpenStreetMap contributors © CARTO » doit rester visible si CARTO est utilisé. Aucune mise en cache serveur des tuiles ; cache navigateur limité à 30 jours.

**Exception assumée à la règle « clés côté serveur » :** la clé CARTO est nécessaire dans l'URL des tuiles chargées par le navigateur. Elle est donc publique par conception. Dans l'espace CARTO, **restreignez cette clé au domaine de l'application** (`prime-logistics.test` en local, puis le domaine de production) et à l'usage « basemaps ». Ne réutilisez jamais une clé serveur (Groq, Gemini, Nominatim) côté navigateur.

## Confidentialité — quelles données partent vers quel service

Le nettoyage d'une liste collée est fait **deux fois** : sur le téléphone (`public/assets/js/ai-sanitize.js`) avant même l'appel à notre API, puis côté serveur (`TextSanitizer.php`) avant tout appel à un fournisseur d'IA. Seul le texte nettoyé est transmis.

| Donnée | Traitement | Service externe | Ce qui est envoyé |
|---|---|---|---|
| Liste d'adresses collée | Nettoyage local puis serveur | Groq puis Gemini (secours) | **Uniquement les lignes d'adresses nettoyées** : numéros de téléphone, e-mails, codes d'accès/digicodes/interphones, noms de personnes et lignes sans adresse sont retirés avant l'envoi. |
| Résumé de tournée | Nettoyage des libellés côté serveur | Groq puis Gemini (secours) | **Uniquement les libellés d'adresses (rue, ville) et les totaux** (distance en km, durée en min/h). Aucun autre champ de la tournée. |
| Recherche d'une adresse | Aucun nettoyage IA | Nominatim | La requête saisie et un éventuel point de dépôt pour biaiser la recherche. |
| Calcul d'itinéraire | Aucune donnée personnelle | OSRM | Coordonnées du dépôt et des arrêts uniquement. |
| État de l'application | Aucun envoi | Aucun | `localStorage` du téléphone uniquement. |

- `ai.enabled = false` : aucun appel externe, ni vers Groq/Gemini ni vers les actions IA ; le découpage local est utilisé directement.
- Les clés Groq et Gemini restent dans `config/config.php`, côté serveur, et ne figurent jamais dans une réponse ni dans un journal.
- En `dev` uniquement, `storage/logs/ai-outgoing.log` trace le **contenu nettoyé effectivement envoyé** (fournisseur, modèle, nombre de caractères, texte), sans clé ni en-tête d'autorisation. Ce journal n'est pas créé en `prod`.
- Contrôle anti-invention côté serveur : chaque adresse renvoyée par l'IA doit avoir ses nombres et ses mots présents dans le texte source nettoyé ; sinon la ligne locale correspondante est reprise et l'analyse est signalée comme « Analyse simple ».

## 1. Prérequis (Windows 10)

- PHP 8.1 ou supérieur (testé en 8.3), extensions `curl`, `mbstring`, `json`.
- Aucun Composer, npm ou Node requis.
- Navigateur Chrome ou Safari sur mobile pour la PWA.

## 2. Installation locale (environnement de référence : Apache/Laragon)

1. Le projet se trouve dans `C:\laragon\www\prime-logistics`.
2. Copier la configuration : `Copy-Item config\config.example.php config\config.php`.
3. Un hôte virtuel est fourni dans `C:\laragon\etc\apache2\sites-enabled\auto.prime-logistics.test.conf` :
   `ServerName prime-logistics.test`, `DocumentRoot C:/laragon/www/prime-logistics/public`.
4. Ajouter une entrée DNS locale (droits administrateur requis) dans `C:\Windows\System32\drivers\etc\hosts` :

   ```
   127.0.0.1      prime-logistics.test #laragon magic!
   ```

   Équivalent Laravel Laragon : redémarrer Laragon en administrateur pour qu'il régénère ses entrées `.test`. Sans cette étape, le domaine ne se résout pas.
5. Redémarrer Apache depuis Laragon (Menu → Apache → Restart) ou lancer `httpd.exe -f "C:\laragon\bin\apache\<version>\conf\httpd.conf"`.
6. Ouvrir http://prime-logistics.test . La racine web est bien `public/` : `src/`, `config/` et `storage/` ne sont pas exposés.

Vérification rapide du hôte virtuel sans DNS :

```powershell
curl.exe -s -i -H "Host: prime-logistics.test" "http://127.0.0.1/api/?action=ping"
```

**Dépannage uniquement** (serveur monofil, bloque pendant les appels IA) :

```powershell
cd "C:\laragon\www\prime-logistics"
php -S localhost:8000 -t public scripts/serveur-local.php
```

Le routeur `scripts/serveur-local.php` est nécessaire : `php -S` ignore `.htaccess`, et sans lui `/inscription` et `/nouveau-mot-de-passe` affichent la connexion.

`localhost` est considéré comme sécurisé par les navigateurs : le service worker fonctionne sans HTTPS en développement.

**Test depuis le téléphone sur le même Wi-Fi :** écouter sur toutes les interfaces, puis ouvrir l'IP locale de la machine depuis le téléphone.

```powershell
php -S 0.0.0.0:8000 -t public scripts/serveur-local.php
```

Exemple ici : `http://192.168.0.33:8000` (IP obtenue via `Get-NetIPAddress -AddressFamily IPv4`). Si le réseau change, remplacer l'IP dans `app.allowed_origins` des deux fichiers de configuration. Les origines dev autorisées sont `http://prime-logistics.test`, `http://localhost:8000`, `http://127.0.0.1:8000`, `http://0.0.0.0:8000` et l'IP locale. Le pare-feu Windows peut demander une autorisation pour PHP. `0.0.0.0` est l'adresse d'écoute du serveur ; le navigateur utilise l'IP locale.

### HTTPS sur téléphone (nécessaire pour installer la PWA)

Deux méthodes de **test uniquement** ; aucune n'est une dépendance de l'application.

- **Android** : dans Chrome, ouvrir `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, ajouter `http://192.168.0.33:8000` puis redémarrer le navigateur. Le service worker et l'installation deviennent disponibles sur ce domaine. À désactiver après les tests.
- **iPhone et Android** : `tools\tunnel.bat` lance `cloudflared tunnel --url http://localhost:80 --http-host-header prime-logistics.test` vers Apache (argument `fallback` pour `php -S localhost:8000`). Ouvrir sur le téléphone l'URL `https://<nom-aléatoire>.trycloudflare.com` affichée dans le terminal. **L'URL change à chaque lancement** : remettre la nouvelle valeur dans `app.allowed_origins` **et** `app.public_url` de `config/config.php` avant de partager le lien. Pendant la recette, `app.env = prod`, `app.allow_test_tunnels = false`, `display_errors = Off` ; le tunnel est public, l'arrêter avec `Ctrl+C` après les tests.

### Diagnostic sur appareil réel

- **Mode debug** : passer temporairement `app.env = 'dev'` dans `config/config.php`, puis ouvrir l'URL avec `?debug=1` (par exemple `https://<tunnel>.trycloudflare.com/?debug=1`). Un petit encart non bloquant affiche les erreurs JavaScript (`window.onerror` et `unhandledrejection`), la version du service worker, les versions `?v=` des fichiers chargés, les noms de caches, `innerHeight`, `visualViewport.height`, la hauteur et le `translateY` calculés du panneau, et `CSS.supports('height', '100dvh')`. Le module n'est **jamais chargé en production**, même si le paramètre est présent.
- **Android, débogage à distance (USB)** : sur le téléphone, activer « Options pour développeurs » (7 appuis sur le numéro de build) puis « Débogage USB ». Brancher le câble et accepter l'invite « Autoriser le débogage USB ». Sur le poste, ouvrir Chrome sur `chrome://inspect/#devices`, cocher « Discover USB devices », puis cliquer sur **inspect** à côté de l'onglet ou de la PWA. La console, les éléments et le réseau de l'appareil apparaissent dans le DevTools ; ajouter `?debug=1` à l'URL de cet onglet pour confronter l'encart aux valeurs réelles. Garder le téléphone déverrouillé pendant la mesure.
- **iPhone** : Safari → Réglages → Avancé → Inspecteur Web, puis ouvrir l'onglet depuis le menu « Développement » du Safari du poste (même démarche de lecture de la console).

## 3. Configuration

Éditer `config/config.php` (fichier ignoré par Git, jamais de clé dans le dépôt) :

| Clé | Rôle | Obligatoire |
|---|---|---|
| `app.env` | `dev` ou `prod` | oui |
| `app.allowed_origins` | Origines autorisées à appeler l'API | oui |
| `app.allow_test_tunnels` | Dev uniquement : accepte `https://*.trycloudflare.com` pour les tests HTTPS sur téléphone ; `false` en prod | non |
| `nominatim.user_agent` | Nom de l'application + contact | oui |
| `nominatim.base_url` | Serveur de géocodage, remplaçable | oui |
| `nominatim.global_min_interval_s` | Espacement global minimal des requêtes (1 s) | oui |
| `nominatim.countrycodes` | Pays autorisés, défaut `fr,it` | non |
| `nominatim.limit` | Résultats max par recherche, défaut 3 | non |
| `nominatim.cache_ttl` | Durée du cache en secondes, défaut 2 592 000 (30 jours) | non |
| `photon.base_url` | Serveur de suggestions, défaut `https://photon.komoot.io` | non |
| `photon.user_agent` | Nom de l'application + contact pour Photon | non |
| `photon.global_min_interval_s` | Espacement global des suggestions, défaut 0,2 s | non |
| `photon.cache_ttl` | Durée du cache des suggestions, défaut 86 400 (24 h) | non |
| `osrm.base_url` | Serveur de routage | oui |
| `osrm.profile` | Profil OSRM, défaut `driving` | non |
| `osrm.global_min_interval_s` | Espacement global minimal des requêtes (1 s) | oui |
| `osrm.timeout` | Délai d'attente d'un appel OSRM en secondes | non |
| `optimizer.exact_max` | Nombre maximal d'arrêts traités par Held-Karp (14) | non |
| `optimizer.max_stops` | Nombre maximal d'arrêts acceptés par l'API (50) | non |
| `optimizer.two_opt_passes` | Passes maximales de l'alternance 2-opt / Or-opt (12) | non |
| `optimizer.multi_starts` | Départs plus proche voisin essayés, dépôt inclus (10) | non |
| `rate_limit.optimize` | Requêtes d'optimisation par minute et par IP (10) | non |
| `map.api_key` | Clé gratuite CARTO ; vide = fond OSM | non |
| `rate_limit.ai` | Requêtes IA par minute et par IP (10) | non |
| `ai.enabled` | `false` = découpage local direct, aucun appel externe | non |
| `ai.providers` | Ordre d'essai des fournisseurs, `['groq', 'gemini']` | non |
| `ai.timeout` | Délai d'attente d'un appel IA en secondes (15) | non |
| `ai.temperature` | Température bornée entre 0 et 0,2 (0,1) | non |
| `ai.max_tokens` | Borne des jetons de sortie (800) | non |
| `ai.reasoning_effort` | `low` si le modèle le supporte (Groq) | non |
| `ai.groq.api_key` | Clé Groq, serveur uniquement | non |
| `ai.groq.model` | `openai/gpt-oss-120b` | non |
| `ai.gemini.api_key` | Clé Gemini, serveur uniquement | non |
| `ai.gemini.model` | `gemini-3.5-flash-lite` (2.5 Flash déprécié) | oui |

Si le fichier `config/config.php` est absent, l'exemple sans clé est utilisé automatiquement.

## 4. API interne

Toutes les réponses suivent `{"ok": true, "data": ...}` ou `{"ok": false, "error": {"code": "...", "message": "..."}}`.

- `GET /api/?action=ping` → health-check, aucune donnée sensible.
- `POST /api/?action=geocode` — géocodage réel (Phase 3). Corps : `{"query": "12 rue de la République 69002 Lyon", "depot": {"lat": 45.76, "lng": 4.83}}` ; `depot` est facultatif et biaise la recherche d'environ 50 km (`bounded=0`). Réponse : `data.results` (3 max : `label`, `lat`, `lng`, `type`, `place_id`), `data.cached`, `data.count`. Erreurs : `INVALID_QUERY`, `INVALID_DEPOT`, `ADDRESS_NOT_FOUND`, `GEOCODE_UNAVAILABLE`, `FORBIDDEN`, `RATE_LIMITED`. Aucune autocomplétion via Nominatim : cette recherche n'est lancée que sur action explicite.
- `POST /api/?action=autocomplete` — Phase 9. Corps : `{"query": "12 rue de la République", "depot": {"lat": 45.76, "lng": 4.83}}` ; `depot` est facultatif et biaise les suggestions. Réponse : `data.results` (5 max : `label`, `secondary`, `full_label`, `lat`, `lng`, `type`, `place_id`), `data.cached`, `data.count`. Erreurs : `INVALID_QUERY` (moins de 3 caractères), `INVALID_DEPOT`, `AUTOCOMPLETE_UNAVAILABLE` (503), `FORBIDDEN`, `RATE_LIMITED`. Le navigateur n'appelle jamais Photon directement ; le service worker ne met pas cette réponse en cache.
- `POST /api/?action=optimize` — Corps : `{"depot": {"lat": 45.76, "lng": 4.83}, "stops": [{"id": "s1", "label": "Adresse", "lat": 45.75, "lng": 4.84}]}`. Réponse : `data.order` (indices d'entrée), `data.sequence` (identifiants, dépôt en premier et en dernier), `data.stops` (arrêts ordonnés), `data.legs` (un tronçon par déplacement avec `from`, `to`, `duration_s`, `distance_m`), `data.distance`, `data.duration`, `data.geometry` (tableau `[lng, lat]`), `data.method`, `data.computation_ms`, `data.osrm_calls` (2 : table puis route). Format exact et exemple dans `docs/ARCHITECTURE.md`. Les durées sont calculées sans trafic en temps réel. Erreurs : `INVALID_TOUR`, `UNREACHABLE_ADDRESS` (422, avec `details.stop_id` et `details.stop_label`), `ROUTING_UNAVAILABLE`, `FORBIDDEN`, `RATE_LIMITED`. Le bouton d'accueil ouvre l'écran de tournée ; voir `docs/TESTS.md` pour les preuves de la Phase 5.
- `POST /api/?action=parse-addresses` — Corps : `{"text": "..."}`. Le texte est nettoyé sur le téléphone puis à nouveau côté serveur avant tout appel IA. Réponse : `data.addresses` (liste de chaînes), `data.source` (`ai` ou `local`), `data.provider` (`groq`, `gemini` ou `local`). Chaîne : Groq → Gemini → découpage local, sans erreur bloquante pour l'utilisateur. Erreurs : `INVALID_TEXT`, `FORBIDDEN`, `RATE_LIMITED`.
- `POST /api/?action=summary` — Corps : `{"labels": ["12 rue …", "20 place …"], "distance_m": 12300, "duration_s": 1500}`. Seuls les libellés et les totaux sont envoyés à l'IA. Réponse : `data.summary` (une phrase), `data.source`, `data.provider`. Échec : 503 `SUMMARY_UNAVAILABLE`, emplacement laissé masqué sans message. Appelé **après** l'affichage de la tournée, jamais avant.

Les actions métier exigent `Content-Type: application/json`, `X-Requested-With: PrimeLogistics` et une origine autorisée. Limitation par IP et par minute.

Test rapide en Phase 1 :

```powershell
Invoke-RestMethod "http://prime-logistics.test/api/?action=ping"
Invoke-RestMethod "http://prime-logistics.test/api/?action=inconnu"
```

Test du géocodage (Phase 3) :

```powershell
$body = @{ query = '12 rue de la République 69002 Lyon' } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri 'http://localhost:8000/api/?action=geocode' -Method Post -ContentType 'application/json' -Headers @{ 'X-Requested-With' = 'PrimeLogistics' } -Body $body
```

## 5. Tests et vérifications

```powershell
Get-ChildItem -Recurse -Filter *.php | ForEach-Object { php -l $_.FullName }
Get-ChildItem -Recurse -Filter *.js -File public\assets\js | ForEach-Object { node --check $_.FullName }  # si Node est présent
php tests/TspSolverTest.php   # 19 assertions + tableau de mesures 8/10/12/13/14/15/25 arrêts
php tests/AiServiceTest.php   # 18 assertions : confidentialité, secours, anti-invention, résumé
php tests/AddressRecognitionTest.php  # 32 assertions : arrondissements, secours simplifié, filtre de noms, géocodage inverse
php tests/AutocompleteTest.php # 15 assertions : URL Photon, biais, cache, zone, réponses vides et erreurs
node --test tests/live-tour.test.mjs  # 8 tests Node : modèle Tour, horodatages, reprise et totaux
node --test tests/history.test.mjs    # 6 tests Node : export/import, calendrier lundi → dimanche, tri et migration non destructive
node tests/touch-sheet.test.mjs # 40 assertions : 3 largeurs, vrais touchers CDP, CPU x4, mise à jour et dvh désactivé
php tests/PwaTest.php         # assertions : manifest, marque, chargeur, QR différé, prime-v29, panneaux en pixels, geste relâché, versionnage, tunnel, clavier mobile, GPS au Démarrer, recherche, carnet, scan, tournée en cours, récapitulatif, historique et calendrier
php tests/SearchScanTest.php  # 24 assertions : fusion IGN/Photon, repli, déduplication < 50 m, OCR sans donnée personnelle
node --test tests/place-book.test.mjs  # 8 tests : carnet IndexedDB, favoris, repli mémoire, collage GPS et liens Maps
npm run test:phase9           # 13 contrôles WebKit 360 / 390 px de l'écran Ajouter (serveur local requis)
```

Le rapport détaillé est dans `docs/TESTS.md`. Le panneau bas de l'accueil et de la tournée s'ouvre à 60 % et s'aimante sur deux crans (60 / 20 %) au doigt, à la poignée ou au clavier ; sa hauteur et son décalage sont écrits en pixels depuis `visualViewport.height`, sans `dvh`. « Planifier ma tournée » reste visible dans tous les crans et la carte se recadre sur la zone dégagée. Le panneau « Démo » n'existe qu'en environnement `dev` : les données factices sont chargées depuis `state-demo.js` uniquement dans ce cas, et le stockage local est séparé par environnement. En `prod`, aucun scénario, aucun marqueur factice et aucun chargement du module de démo. La recherche d'adresse est réelle même en `dev`.

## 6. PWA et fonctionnement hors ligne

Le manifest `public/manifest.json` rend l'application installable (fond noir `#0A0A0A` au lancement, thème blanc ensuite, sans flash blanc Android). Quatre fichiers de marque sont dans `public/assets/brand/` : `prime-logo.svg` et `prime-logo-white.svg` (mot « Logistics » intégré), `prime-icon.svg` et `prime-icon-maskable.svg`. `php scripts/generate-icons.php` régénère les PNG 16, 32, 180, 192, 512 et masquable 512 (extension GD requise). Les PNG sont versionnés dans le dépôt. Le rouge `#E5202E` est réservé au logo et à l'icône ; la direction « D · Clarté iOS » remplace l'ancien orange par le noir pour les actions et par `#D11F2B` pour les arrêts.

Le chargeur s'affiche avant tout module JS : fond noir, logo blanc de 260 px (80 % de l'écran au maximum), ligne alignée sur le logo, camionnette blanche qui ne franchit jamais les bords et pourcentage fixe centré. Il dure au moins 2 s, progresse selon les ressources réelles, s'efface en fondu et respecte `prefers-reduced-motion` (camionnette immobile, ligne et pourcentage actifs). L'en-tête de l'accueil montre l'icône et le nom « Prime Logistics » dans une pastille verre ; le logo complet reste dans le guide d'installation, la feuille de partage, À propos et `offline.html`. Les interactions disposent d'un retour immédiat : rotation d'actualisation, rebond de partage, pulsation de recentrage, appui des boutons, rotation du `+` et de la croix, étincelle de planification, champs orange au focus, erreur oscillée, coche tracée et onglets glissants. Sous `prefers-reduced-motion`, seules les couleurs et opacités changent, sans transformation ni déplacement.

Le service worker `prime-v29` précache la coquille (HTML, CSS, JS, Geist, Leaflet, marque, icônes et `offline.html`), ne met **jamais** `/api/` en cache, et sert les tuiles réseau d'abord avec un cache plafonné à 200 entrées. Le HTML est toujours réseau d'abord ; tous les CSS/JS du lot portent le même `?v=v29` et sont rangés dans le seul cache `prime-v29-shell` sous une clé canonique sans paramètre : aucun fichier d'une ancienne version ne peut être mélangé au nouveau, et les caches obsolètes sont supprimés à l'activation. La bibliothèque QR n'est chargée qu'à l'ouverture de la feuille de partage. Les nouvelles versions ne sont pas imposées : une capsule haute « Nouvelle version disponible » avec « Mettre à jour » apparaît, sans rechargement automatique pendant une tournée. Toutes les notifications passent par cette capsule (`ui/island.js`), y compris l'annulation à 5 secondes et l'invitation à installer. « Lieux connus », « Actualiser l'application » et « À propos » se trouvent dans l'écran Réglages : le carnet local peut être consulté, trié par favori, vidé ou effacé entièrement. À l'ouverture de « Rechercher une adresse », les lieux déjà utilisés sont proposés avant le réseau (IGN et Photon fusionnés, classés par pertinence, dédupliqués) ; un glisser à gauche supprime un lieu connu avec annulation 5 s dans la capsule, un glisser à droite l'épingle ou le désépingle, et le menu `⋯` ou l'appui long offrent les mêmes actions. Nominatim n'intervient jamais pendant la frappe : il n'est appelé qu'après Entrée ou « Utiliser « … » », et seulement si Photon a échoué. Un appui long sur la carte ou le collage d'un lien Google Maps / de coordonnées remplit le champ, et la caméra lit une étiquette sans conserver la photo.

Hors ligne, un bandeau discret s'affiche ; la dernière tournée et les adresses enregistrées restent consultables ; « Rechercher », « Analyser » et « Planifier ma tournée » sont désactivés avec une explication. Sur Android, le bouton discret « Installer l'application » apparaît sur `beforeinstallprompt`. Sur iPhone/Safari, un guide « Partager → Sur l'écran d'accueil → Ajouter » est proposé ; le bandeau peut être reporté de 3 jours et disparaît définitivement une fois l'application installée. Les zones sûres iOS sont prises en compte (`env(safe-area-inset-*)`). Aucune notification push n'est utilisée.

Le partage affiche un QR code généré localement par `qrcode-generator` (MIT, licence fournie) : aucune URL n'est envoyée à un service tiers. Renseigner `app.public_url` en production pour une URL HTTPS installable ; en dev, l'origine courante est utilisée avec un avertissement « Lien local : ne fonctionne que sur ce réseau ». L'ouverture via `?src=qr` présente directement le guide d'installation.

## 7. État d'avancement

Phases 1 à 9 terminées (Phase 9 « Recherche, carnet, scan » en attente de validation physique sur iPhone). **Reprise Arena** : lots P0 (correctifs bloquants), P1 (conformité design Clarté iOS, DESIGN §5.1 à §5.9) et P2 (Phase 11 : historique, apprentissage, sauvegarde) livrés sur la branche `arena/dcf6da55-prime-logistics` (4 commits, lot `prime-v28`). Voir `docs/PLAN.md`, `docs/ETAT_PROJET.md`, `docs/JOURNAL.md`, `docs/TESTS.md`, `docs/PASSATION-ARENA.md`, `docs/ARCHITECTURE.md` et `docs/DECISIONS.md`. Le développement avance phase par phase, avec arrêt et compte rendu entre chaque phase.

## 8. Production

### Prérequis serveur

- PHP 8.1+ avec `curl`, `mbstring`, `json` et `gd` (uniquement pour régénérer les icônes) ; `display_errors = Off`, erreurs journalisées dans `storage/logs/`.
- Apache avec `mod_rewrite`, `mod_headers` et `mod_expires` ; **document root = `public/`**. HTTPS obligatoire (certificat valide, pas de tunnel de test).
- Droits d'écriture sur `storage/cache/` et `storage/logs/` ; `src/`, `config/`, `docs/`, `scripts/`, `tests/` et `vendor/` restent hors de la racine web et refusés par `public/.htaccess`.

### Déploiement

1. Copier le projet, puis `Copy-Item config\config.example.php config\config.php` et renseigner les valeurs de production (jamais de clé dans le dépôt).
2. `app.env = 'prod'`, `app.allowed_origins = ['https://votre-domaine.example']`, `app.allow_test_tunnels = false`, `app.public_url = 'https://votre-domaine.example'`.
3. Vérifier `nominatim.user_agent` avec une adresse de contact réelle ; restreindre la clé CARTO au domaine dans l'espace CARTO (ou laisser `map.api_key` vide pour le fond OSM).
4. Remplacer `osrm.base_url` par une instance dédiée ou un fournisseur acceptable pour l'usage prévu ; revoir les quotas Nominatim/OSRM pour la montée en charge.
5. Vérifier que `public/.htaccess` est actif (`AllowOverride All`) : HTTPS forcé, en-têtes de sécurité, cache long des assets versionnés, `no-cache` pour `index.php`, `sw.js` et `offline.html`, `no-store` pour `/api/`.
6. Jouer la checklist : `php -l` sur tous les `.php`, `node --check` sur les `.js`, les quatre suites de tests, puis Lighthouse (accessibilité / bonnes pratiques / SEO à 100) sur `https://votre-domaine.example/` et une installation sur téléphone réel (logo, chargeur noir, hors ligne, partage QR, géolocalisation). La `Permissions-Policy` autorise `geolocation=(self)` : la position n'est demandée qu'en HTTPS, au premier « Démarrer » ou à un geste explicite, gardée en mémoire et jamais envoyée sans geste explicite ; aucun suivi GPS continu n'est activé.
7. Après chaque modification de la coquille, changer la version du service worker pour renouveler le précache ; la mise à jour reste proposée à l'utilisateur, jamais imposée pendant une tournée.

Aucune donnée de tournée n'est envoyée ni conservée côté serveur : seul le téléphone stocke le dépôt, les adresses et la dernière tournée dans `localStorage`.
