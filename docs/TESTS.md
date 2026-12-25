# Tests — Prime Logistics (passe complète du 25/12/2026 à 17 h 35, branche v1.7.1, v288 : 123 suites, 123 OK, 0 échec, 0 bloquée ; nouvelles suites V1.7.1 : `ActivitesTest.php`, `DeposeTest.php`, `ColisTest.php`, `RestaurationTest.php`, `PharmacieTest.php`, `PalettesTest.php`, `CollecteTest.php`, `PersonnaliseTest.php`, `activites.test.mjs`, `produits-frais.test.mjs`, `colis.test.mjs`, `restauration.test.mjs`, `pharmacie.test.mjs`, `palettes.test.mjs`, `collecte.test.mjs`, `personnalise.test.mjs`)

## Comment lancer

- **Passe complète (phase de tests uniquement)** : `node scripts/tests-complets.mjs` — toutes les suites PHP puis JS, 4 min max par suite (`--delai=`), résumé dans `tests/output/tests-complets.txt`. Options : `--php`, `--js`, un nom de suite. `tests/archive/` (14 anciennes suites V1.1–V1.3, design dépassé) n'est jamais lancé.
- Serveur de test : `$env:PRIME_LOGISTICS_CONFIG = (Resolve-Path 'tests/support/config-sans-db.php').Path; php -S 127.0.0.1:8011 -t public` (PowerShell/Laragon ; `PRIME_LOGISTICS_CONFIG` doit être un chemin absolu avec `php -S -t public` ; config sans base → mode V1.1 ou écrans M4 moqués).
- Suites Node (Playwright WebKit, tactile) : `PRIME_APP_URL=http://127.0.0.1:8011/ node tests/<suite>.test.mjs`.
- Suites PHP : `php tests/<Suite>Test.php` (style PHPUnit maison du dépôt).
- Scénario réel avec base : `php tests/support/home-fixture.php setup` (comptes `admin@test.fr` / `karim@test.fr`, dépôt Gerland, base dédiée) puis relancer la suite ; nettoyer avec `cleanup`.
- Purge : `php scripts/purge.php` (CLI uniquement ; `--name=` pour une autre base, `--mois=` pour la limite).

## Suites V1.4 (13/12/2026 — passe complète : 74 suites, 74 OK, 0 échec)

| Suite | Commande | Résultat |
|---|---|---|
| `tests/LivraisonPreuvesTest.php` | `php tests/LivraisonPreuvesTest.php` (base test dédiée) | 63 assertions, 0 échec — migration 020 idempotente, chargement, protocoles Magasin/Boutique + verrouillage, médias, Préparateur, catalogue produits, droits & isolation UUID |
| `tests/ile-bureau.test.mjs` | `node tests/ile-bureau.test.mjs` (1440×900, 390×844, reduced-motion) | 17 contrôles, 0 échec — `#ile-bureau-root .ile`, file `+2`/`+1`, `ouvrirAlerte`, `menuIle`, `confirmDialog`, `afficherCapsuleActivite`, repli mobile |
| `tests/tournees-accueil.test.mjs` | `node tests/tournees-accueil.test.mjs` | 5 contrôles, 0 échec — accueil admin/préparateur/chauffeur, tracés colorés et bascule « Afficher les tracés des tournées » |
| `tests/tournees-selection.test.mjs` | `node tests/tournees-selection.test.mjs` | 7 contrôles, 0 échec — sélection multiple, recherche + Tout sélectionner, Échap, suppression partielle avec `TOURTYPE_PLANNED` |
| `tests/menubar.test.mjs` | `node tests/menubar.test.mjs` | 36 contrôles, 0 échec — fonctions pures, notifications + animations `pl-anim-entree` / `pl-menu__item--choisi` et `prefers-reduced-motion` |
| `tests/en-direct-terminees.test.mjs` | `node tests/en-direct-terminees.test.mjs` | 3 contrôles, 0 échec — tournées terminées masquées de la liste, comptées dans « Livrées », message de fin de journée |

## Suites de l'audit V1.3.1 (06/12/2026)

| Suite | Commande | Résultat (MariaDB 10.11, PHP 8.3) |
|---|---|---|
| `tests/AuditSecuriteTest.php` | `php tests/AuditSecuriteTest.php` (sans MySQL, port 8019) | 32 assertions, 0 échec — base injoignable → 503, bombe zip, formules CSV, HTTPS derrière proxy, `CF-Connecting-IP`, fail-closed, 405, minuit / changement d'heure |
| `tests/RepartitionTest.php` | `php tests/RepartitionTest.php` (faux OSRM, sans réseau) | 21 assertions, 0 échec — affectation unique, zones compactes, chargement, dépassement, créneaux, bornes, `evaluer` |
| `tests/sync-queue.test.mjs` | `node tests/sync-queue.test.mjs` (Node pur, sans navigateur) | 12 contrôles, 0 échec — ordre, accusés, refus signalés, erreurs rejouées, backoff, aperçu |
| `tests/PermissionsTest.php` | + « Voir en tant que », 405, CSRF déconnexion, UUID inter-entreprises | 158 assertions, 0 échec |
| `tests/PurgeTest.php` | + dernières positions, tracés, affectations non faites, caches | 13 assertions, 0 échec |
| `tests/AuthTest.php` | + rotation du jeton, limitation par couple (IP, e-mail) | 31 assertions, 0 échec |

`tests/PwaTest.php` garde 2 échecs antérieurs à l'audit (règles de style sur `loader.css` et
`chauffeur-lg.css` : centrage par `transform` et couleurs hors des feuilles de jetons).

## Suites V1.3 (refonte design et suivi en direct)

| Suite / Outil | Commande | Résultat |
|---|---|---|
| `tests/capture-maquette.mjs` | `node tests/capture-maquette.mjs [--webkit] [--desktop] [ecran…]` | Captures `docs/captures/refonte/` (390×844 WebKit/Chromium, `compare-*.png`, 1440×900 desktop) sur base dédiée `prime_logistics_maquette` |
| `tests/v13-maquette.test.mjs` | `node tests/v13-maquette.test.mjs [--webkit] [ecran…]` | Chromium : 11/11 écrans, 0 écart · WebKit : 11/11 écrans, 0 écart |
| `tests/v13-animations.test.mjs` | `node tests/v13-animations.test.mjs` | OK (B1→B10 : WAAPI, Génie/Échelle, survol Dock, reduced-motion, états finaux identiques) |
| `tests/V13ServeurTest.php` | `php tests/V13ServeurTest.php` | 39 assertions, 0 échec (migration 003, `tours.position`, `live.today`, `users.*` téléphone) |

## Suites V1.2 M4 (nouvelles)

| Suite | Contenu | Résultat |
|---|---|---|
| `tests/v12-auth.test.mjs` | Connexion (erreur, CSRF, session), mot de passe, expiration 401 sur un dispatcher | 70 contrôles, 0 échec |
| `tests/v12-home.test.mjs` | Accueil chauffeur moqué + scénario réel optimize (OSRM public ou stub local 5059) : contrat optimize, départs, attente sur l'arrêt à créneau, « trajet X min », fin affichée = fin calculée ; M4f : dépôt unique de la tournée (téléphone ≠ entreprise) | 118 contrôles, 0 échec |
| `tests/v12-planning.test.mjs` | Planning 7 jours, affectation (création, conflits, retrait), copie de semaine, jours passés lecture seule, carte centrée sur le dépôt | 53 contrôles, 0 échec |
| `tests/v12-equipe.test.mjs` | Équipe (création, rôles, mot de passe temporaire, désactivation), réglages admin/chauffeur (pas de sous-titre « Nouveautés », export dans DONNÉES, pas de pied fixe), RGPD 390/360 + scénario réel (création Nina P. → première connexion → nouveau mot de passe) | 69 contrôles, 0 échec |
| `tests/TimeWindowTest.php` | + cas 13 « créneau déplacé » (dépôt Gerland, fenêtre 07:00–10:00, attente 89 min sur le bon arrêt, fin 07:24) | 46 assertions, 0 échec |
| `tests/PurgeTest.php` | `scripts/purge.php` : positions > 12 mois à NULL, position retirée des événements anciens, sessions expirées et tentatives > 30 jours supprimées | 8 assertions, 0 échec |

## Suites PHP V1.2 (exécutées dans la session M4)

PwaTest 110 ✓ · TimeWindow 46 ✓ · Purge 8 ✓ · ImportExport 19 ✓ · AddressRecognition 32 ✓ · SearchScan 34 ✓ · AiService 18 ✓ · Autocomplete 15 ✓ · TspSolver ✓ · Traffic 29 ✓ · Auth 25 ✓ · Permissions 113 ✓ · Sync 19 ✓ · Migrate 16 ✓ · ApiIntegration 22 ✓.

## V1.2 — tests serveur (après la fin du développement)

`php tests/V12ServeurTest.php` (MySQL requis, base `prime_logistics_v12_test`, port 8015) — 59 assertions :

- **R** : migration 002 sur des lieux existants (nom vide → enseigne + rue, enseigne « Autre » → adresse seule, nom tronqué à 60) ; `places.save` (nom obligatoire, 60 caractères, e-mail valide, informations ≤ 500, contact effacé, refus au chauffeur) ; contact renvoyé par `places.list`, `tourtypes.list` et `tours.today`.
- **M5** : `tours.sync` rejoue exactement les événements construits par le téléphone (`live-actions.js`, `failure.js`, `arretPourSync`) : départ avec les arrêts prévus, Y aller, arrivée, fin sur place, pause/reprise, échec sans arrivée, point ajouté, Réorganiser, fin de tournée — envoyés dans le désordre. Contrôles : 4 arrêts en base (dont le non visité), statuts, motif, durée, totaux, affectation « terminee », rejeu entièrement « doublon », annulation de « Terminé », refus sur la tournée d'un autre chauffeur.
- **M6** : `migration.import_device` (lieux, tournées types dans l'ordre, historique avec arrêts et pauses), rapprochement d'un lieu voisin de même nom, domicile jamais enregistré, rejeu sans doublon, refus au chauffeur.
- **M7** : `history.list` par chauffeur et par période (`semaine`, `mois`, `mois_dernier`, fuseau Europe/Paris) ; un chauffeur ne voit que ses tournées même s'il demande celles d'un autre.

Résultat sur `v1.2` (MariaDB 10.11) : toutes les suites PHP vertes — Permissions 113, Pwa 110, Sync 19, V12Serveur 59, Auth 25, ImportExport 22, Migrate 16, Purge 8, etc.

## Pièges connus M4 (mémo mainteneur)

- `installerTuilesLocales(page)` (`tests/support/tiles.mjs`) remplace basemaps.cartocdn.com et tile.openstreetmap.org par un PNG gris généré en Node : à appeler dans toute suite Playwright qui charge la carte, sinon le chargeur dépasse 45 s quand le CDN CARTO est instable. Les captures de la M4e ont été refaites avec les tuiles réelles (`PRIME_TILES_REELS=1`, CARTO/OSM joignables) ; le stub gris reste le défaut des suites pour éviter tout blocage du chargeur.
- Les journées passées sans affectation n'ont plus de groupe dans le planning : l'index `.planning-group` du jour dépend du mock (nombre de jours passés avec affectation).
- Feuille « Nouveau compte » : les champs sont `auth-field__input` (style Connexion), pas `.equipe-champ`.
- Origin guard : `Origin: http://127.0.0.1:8011` + `X-Requested-With: PrimeLogistics` sur toute requête d'action.
- `netstat -ano | findstr :8011` + `taskkill //F //PID <pid>` avant ApiIntegrationTest (sinon « Port 8011 déjà occupé »).
- Les captures sont prises après disparition de `#app-loader`, avec la capsule d'installation masquée par `page.addStyleTag` sur `#island-root`.

- Sans réseau : `php -S 127.0.0.1:5005 tests/support/fake-osrm.php` et `osrm.base_url` = `http://127.0.0.1:5005` dans `config/config.php` (le faux OSRM renvoie des étapes par tronçon).

## Suites V1.1.2 (lot D, 03/12/2026)

| Suite | Contenu | Résultat |
|---|---|---|
| `tests/RouteGeometryTest.php` | D1 : étapes OSRM concaténées par tronçon, `legs[].points` TomTom, relais TomTom quand OSRM n'a pas d'étapes, dernier recours `approximate` | 13 contrôles, 0 échec |
| `tests/v112-lot-d.test.mjs` | D1 tournée réelle Lyon (Gerland + 3 points) : > 10 points par tronçon, aucune jambe à 2 points, route réaffichée sans appel au rechargement, pointillés gris + capsule si le routage tombe ; D2 point bleu déplacé (géolocalisation simulée), mode Suivi et sortie au glisser, suspension en arrière-plan, refus = capsule unique ; D3 popup (ordre des champs, nom obligatoire, « Franprix Garibaldi », numéro inhabituel, enregistrement lieu + arrêt), fiche du point (titre 22 px / 700, Livraison/Contact, tel:/mailto:, Y aller, fermeture croix/glisser), listes nom puis adresse ; 390 × 844 et 360 × 780 | 91 contrôles, 0 échec |
| `tests/ImportExportTest.php` | + colonnes Téléphone, E-mail, Informations ; nom absent laissé vide | 22 contrôles, 0 échec |

Reprise du 03/12/2026 exécutée sous **Chromium mobile** avec `tests/support/fake-osrm.php` comme serveur OSRM (le poste de reprise n'avait ni WebKit ni accès réseau sortant). À relancer sous WebKit sur le poste. `reorder-island` y garde 2 contrôles de glisser à la souris (« Ordre changé », « Halo sur marqueurs déplacés ») qui échouent aussi sous Chromium sur la base `2053b0e` : propres au moteur, pas des régressions.

## Suites V1.1 (nouvelles)

| Suite | Contenu | Résultat |
|---|---|---|
| `tests/v11-model.test.mjs` | Modèle de données V1.1 (tourTypes, créneaux, durées par type, fin ouverte, pauses) | 41 contrôles, 0 échec |
| `tests/v11-journey.test.mjs` | Parcours complet 390 × 844 tactile : accueil vide → réglages (retour/dépôt/domicile) → création « Tournée test » → 2 points (magasin « Avant 7h », boutique) → tournée prête (retour domicile, pas de tronçon dépôt) → démarrage → pause 61 s → reprise → fin → récap domicile → export CSV → « Tournée test » au bord noir sur l'accueil | 48 contrôles, 0 échec |
| `tests/v11-import.test.mjs` | Import CSV et XLSX (fixtures `tests/fixtures/import-modele.csv` / `.xlsx`), écran « Vérifier l'import » | 11 contrôles, 0 échec |
| `tests/layout-responsive.test.mjs` | Adapté au design Clarté V1.1 (10 gabarits × 390 × 844 et 360 × 780) | 170 assertions, 0 échec |

## Suites Node maintenues au vert sur V1.1

`full-journey` 212 ✓ · `route-map` 69 ✓ · `webkit-sheet` 45 ✓ · `button-contrast` 51 ✓ · `reorder-island` 36 ✓ · `install-capsule` 14 ✓ · `explicit-geocode` 6 ✓ · `live-tour` 14 ✓ · `history`, `route-style`, `place-book`, `backup` ✓ (aucun échec).

## Suites PHP

PwaTest 110 ✓ · TimeWindow 41 ✓ · ImportExport 19 ✓ · AddressRecognition 32 ✓ · SearchScan 34 ✓ · Traffic **28** ✓ · AiService 18 ✓ · ApiIntegration ✓ — toutes vertes ; `php -l` OK sur tous les fichiers touchés.

Après le lot C (02/12/2026) : `PwaTest` 110 ✓, `TrafficTest` 28 ✓ (dont « TomTom injoignable => repli OSRM » et `traffic.source` = `osrm`/`tomtom`), `v11-model` 41 ✓ (dont « dépôt recopié même si le schéma est déjà en 2 »). Les suites Playwright (`v11-journey`, `v11-import`, `layout-responsive`, `full-journey`, `route-map`, `reorder-island`, `button-contrast`, `webkit-sheet`) et les captures de `docs/preuves/v1.1/` sont lancées et refaites par le relecteur (Chrome), hors de la session de développement.

## Suites V1.0 supprimées (correctif C8, 02/12/2026)

Ces six suites testaient des écrans remplacés par le design Clarté V1.1 ; elles échouaient identiquement sur la base `1ba90ab` (suites périmées, pas régressions). Chaque contrôle utile est repris par une suite maintenue :

| Suite supprimée | Contrôle repris dans | Contrôle |
|---|---|---|
| `tests/add-phase9.test.mjs` | `tests/v11-journey.test.mjs` | « popup Ajouter un point » : ouverture, recherche, Entrée, ajout magasin puis boutique |
| `tests/depot-touch.test.mjs` | `tests/layout-responsive.test.mjs` (T8) + `tests/v11-journey.test.mjs` | « Dépôt des Réglages » modifiable et visible sans recouvrement ; dépôt choisi par recherche |
| `tests/known-place-swipe.test.mjs` | `tests/full-journey.test.mjs` + `tests/place-book.test.mjs` | sélection d'un lieu connu du carnet, glissement d'une ligne |
| `tests/address-layout.test.mjs` | `tests/layout-responsive.test.mjs` | gabarits 390 × 844 et 360 × 780 : champ d'adresse, suggestions, pied de feuille |
| `tests/visual-phase8bis.test.mjs` | `tests/layout-responsive.test.mjs` + `tests/button-contrast.test.mjs` | mesures de gabarit et contraste ≥ 4,5:1 des boutons |
| `tests/touch-sheet.test.mjs` | `tests/v11-journey.test.mjs` | ouverture/fermeture des feuilles (réglages, tournée type, récapitulatif) |

`tests/tmp-smoke-l3.mjs` (fichier temporaire commité par erreur en L3) est également supprimé.

Le worktree de comparaison `%TEMP%\pl-base` est retiré de Git (`git worktree prune`) : Git ne le référence plus, mais son dossier n'a pas pu être effacé par la session (droits Windows hors espace de travail). À supprimer à la main si besoin :
`Remove-Item -Recurse -Force $env:TEMP\pl-base`.

## Pièges connus (mémo mainteneur)

- `apiRequest` parle en **POST JSON** : `api/?<action>` avec `X-Requested-With: PrimeLogistics` ; en mock de géocodage Playwright, lire `route.request().postDataJSON().query`, pas l'URL.
- Le champ « Ajouter un point » n'agit qu'à la **touche Entrée** (déclenchement de `resolve_address`) ; la saisie seule ne suffit pas.
- Vider le store IndexedDB `tours` entre deux runs (les tournées types persistent) : `indexedDB.open('prime-logistics-places')` + `transaction('tours').clear()`.
- L'overlay `#app-loader` intercepte les pointeurs : le retirer APRÈS le rechargement, avant le premier tap.
- WebKit headless peut figer les captures d'écran sur les écrans animés (feuille `position:fixed` + animation) : dans le doute, vérifier par le DOM (`getBoundingClientRect`, `getComputedStyle`).
- `switch` `.pl-switch` jugée « unstable » par `tap()` Playwright quand la feuille s'anime : cliquer par `page.evaluate(click())`.

## Suites archivées (13/12/2026)

`tests/archive/` : full-journey, install-capsule, layout-responsive, reorder-island, route-map, v11-journey, v112-lot-d, v12-auth, v12-equipe, v12-home, v12-planning, v13-animations, v13-maquette, webkit-sheet. Elles vérifient le design d'avant les refontes V1.3 / V1.3.2 et échouaient déjà avant la 1.3.3 (même nombre d'échecs sur le commit 137bb3e) ; v12-home et v13-animations se bloquaient sans fin. Ne pas les lancer ni les corriger. Quand un écran est retravaillé, son test est réécrit pour le design actuel, en phase de tests. Pour en relancer une : la remettre dans `tests/` (ses imports `./support/` supposent ce dossier).
