# Tests — Prime Logistics (état après V1.1, 2026-12-02)

## Comment lancer

- Serveur de test : `php -S 127.0.0.1:8011 -t public` (Laragon ; document root `public/`).
- Suites Node (Playwright WebKit, tactile) : `PRIME_APP_URL=http://127.0.0.1:8011/ node tests/<suite>.test.mjs`.
- Suites PHP : `php tests/<Suite>Test.php` (style PHPUnit maison du dépôt).

## Suites V1.1 (nouvelles)

| Suite | Contenu | Résultat |
|---|---|---|
| `tests/v11-model.test.mjs` | Modèle de données V1.1 (tourTypes, créneaux, durées par type, fin ouverte, pauses) | 40 contrôles, 0 échec |
| `tests/v11-journey.test.mjs` | Parcours complet 390 × 844 tactile : accueil vide → réglages (retour/dépôt/domicile) → création « Tournée test » → 2 points (magasin « Avant 7h », boutique) → tournée prête (retour domicile, pas de tronçon dépôt) → démarrage → pause 61 s → reprise → fin → récap domicile → export CSV → « Tournée test » au bord noir sur l'accueil | 48 contrôles, 0 échec |
| `tests/v11-import.test.mjs` | Import CSV et XLSX (fixtures `tests/fixtures/import-modele.csv` / `.xlsx`), écran « Vérifier l'import » | 11 contrôles, 0 échec |
| `tests/layout-responsive.test.mjs` | Adapté au design Clarté V1.1 (10 gabarits × 390 × 844 et 360 × 780) | 170 assertions, 0 échec |

## Suites Node maintenues au vert sur V1.1

`full-journey` 212 ✓ · `route-map` 69 ✓ · `webkit-sheet` 45 ✓ · `button-contrast` 51 ✓ · `reorder-island` 36 ✓ · `install-capsule` 14 ✓ · `explicit-geocode` 6 ✓ · `live-tour` 14 ✓ · `history`, `route-style`, `place-book`, `backup` ✓ (aucun échec).

## Suites PHP

PwaTest 110 ✓ · TimeWindow 41 ✓ · ImportExport 19 ✓ · AddressRecognition 32 ✓ · SearchScan 34 ✓ · Traffic 24 ✓ · AiService 18 ✓ · ApiIntegration ✓ — toutes vertes ; `php -l` OK sur tous les fichiers touchés.

## Échecs restants (pré-existants, vérifiés identiques sur la base `1ba90ab`)

Comparaison base vs `v1.1` exécutée le 02/12/2026 avec le même moteur (WebKit headless de cette machine) :

| Suite | Base `1ba90ab` | V1.1 | Lecture |
|---|---|---|---|
| `add-phase9` | crash (`#addpoint-input` jamais visible) | crash identique | l'écran Ajouter V1.0 attend un flux que l'environnement headless actuel n'affiche pas ; le flux V1.1 est couvert par `v11-journey` (popup « Ajouter un point ») |
| `depot-touch` | 3 OK / 9 échecs | 3 OK / 9 échecs | pied réserve `safe-bottom` : dérive du gabarit, identique des deux côtés |
| `known-place-swipe` | 0 OK / 1 échec (timeout) | identique | timeout d'environnement |
| `address-layout` | 4 OK / 4 échecs | identique | gabarits V1.0 périmés par rapport au design Clarté |
| `visual-phase8bis` | 7 OK / 2 échecs | identique | idem |
| `touch-sheet` | crash « Application non prête » | identique | condition d'attente V1.0 (`.sheet` visible) incompatible avec le boot actuel ; couvert par `v11-journey` |

Ces suites datent des phases V1.0 et testent des écrans que V1.1 a remplacés (design Clarté, nouveau flux d'ajout). Elles ne sont plus représentatives ; les contrôles équivalents sont repris dans les suites V1.1. À nettoyer ou réécrire pour V1.2 — décision à valider par Hamdi.

## Pièges connus (mémo mainteneur)

- `apiRequest` parle en **POST JSON** : `api/?<action>` avec `X-Requested-With: PrimeLogistics` ; en mock de géocodage Playwright, lire `route.request().postDataJSON().query`, pas l'URL.
- Le champ « Ajouter un point » n'agit qu'à la **touche Entrée** (déclenchement de `resolve_address`) ; la saisie seule ne suffit pas.
- Vider le store IndexedDB `tours` entre deux runs (les tournées types persistent) : `indexedDB.open('prime-logistics-places')` + `transaction('tours').clear()`.
- L'overlay `#app-loader` intercepte les pointeurs : le retirer APRÈS le rechargement, avant le premier tap.
- WebKit headless peut figer les captures d'écran sur les écrans animés (feuille `position:fixed` + animation) : dans le doute, vérifier par le DOM (`getBoundingClientRect`, `getComputedStyle`).
- `switch` `.pl-switch` jugée « unstable » par `tap()` Playwright quand la feuille s'anime : cliquer par `page.evaluate(click())`.
