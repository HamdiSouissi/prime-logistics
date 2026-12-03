# Tests — Prime Logistics (état après V1.1.2, 03/12/2026)

## Comment lancer

- Serveur de test : `php -S 127.0.0.1:8011 -t public` (Laragon ; document root `public/`).
- Suites Node (Playwright WebKit, tactile) : `PRIME_APP_URL=http://127.0.0.1:8011/ node tests/<suite>.test.mjs`.
- Suites PHP : `php tests/<Suite>Test.php` (style PHPUnit maison du dépôt).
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
