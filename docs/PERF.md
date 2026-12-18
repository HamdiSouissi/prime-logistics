# Performance — mesures (audit du 17/12/2026, branche v1.5-perf)

Outil : `node scripts/mesure-perf.mjs` (Playwright Chromium, base de TEST, heure figée, tuiles grises locales).
Profils : **chauffeur** 390 × 844, CPU ×4 + réseau Fast 3G ; **admin** 1440 × 900 sans ralentissement.
Cache vide = contexte neuf sans service worker ; cache chaud = service worker actif, rechargement.
Captures : `tests/output/perf-avant/` et `perf-apres/` (dossier ignoré par git).

Limites de la mesure : mesure sur une seule machine (valeurs bruitées de quelques %, surtout les tâches longues) ; tuile de carte = PNG gris 1 × 1 (le décodage de vraies tuiles n'est donc pas représenté). Les comptes préparateur, dispatcher et une livraison complète avec 10 photos 1 600 × 1 200 et signature sont maintenant dans `tests/support/perf-fixture.php` (`setup` / `cleanup`, base de TEST uniquement) ; `node scripts/mesure-perf.mjs --jeu=livraison` capture les 5 écrans correspondants et mesure le poids de la fiche.

Méthode de comptage : les octets sont comptés par `Network.dataReceived` (v222). Les chiffres « Avant » ont été re-mesurés avec la même méthode que « Après » ; les anciens chiffres (JS 2 494 Ko) venaient d'un autre comptage et ne sont pas comparables.

## Avant (v212, commit f434cb8) → Après (v222, branche v1.5-perf)

Mesures du 18/12/2026, même script, même base de TEST, même méthode de comptage.

| Profil | Cache | JS Ko | CSS Ko | Requêtes | Écran d'accueil utilisable | Long tasks | Défilement | Carte |
|---|---|---|---|---|---|---|---|---|
| Chauffeur avant | vide | 4 949 | 687 | 169 | 25 198 ms | 725 ms | 61,0 i/s | 48,9 i/s |
| Chauffeur après | vide | 2 682 (−46 %) | 613 (−11 %) | 134 (−21 %) | 16 983 ms (−33 %) | 661 ms (−9 %) | 60,2 i/s | 49,4 i/s |
| Chauffeur avant | chaud | 2 474 | 636 | 169 | 2 061 ms | 391 ms | | |
| Chauffeur après | chaud | 1 535 (−38 %) | 563 (−11 %) | 132 (−22 %) | 1 747 ms (−15 %) | 353 ms (−10 %) | | |
| Admin avant | vide | 4 949 | 1 273 | 262 | 1 015 ms | 243 ms | 62,4 i/s | 61,8 i/s |
| Admin après | vide | 3 776 (−24 %) | 1 112 (−13 %) | 245 (−6 %) | 911 ms (−10 %) | 241 ms (−1 %) | 62,5 i/s | 61,9 i/s |
| Admin avant | chaud | 2 474 | 636 | 259 | 659 ms | 0 ms | | |
| Admin après | chaud | 2 047 (−17 %) | 556 (−13 %) | 240 (−7 %) | 681 ms (+3 %) | 0 ms | | |
| Fiche de livraison (dispatcher 390 × 844, cache vide, 10 photos + signature) | | **4 663 Ko → 79 Ko** (−98 %) ; images : 4 656 Ko → 72 Ko | | | | | | |

`Chaud` = premier rechargement après installation du service worker : il télécharge alors une fois, au repos, ZXing (zxing-reader.js + zxing_reader.wasm, ≈ 975 Ko) pour le chauffeur (point 6) ; ce poids est inclus dans les chauffeur « après » (vide et chaud) et ne bloque pas l'accueil. Ensuite il est servi par le cache (une fois par version).
Les tâches longues « avant/après » varient de ±10 % d'une passe à l'autre : le gain mesuré en v219 (−45 %) n'est pas reproduit à cette passe (−9 %) ; on ne retient que la tendance.

Lecture :
- Chauffeur à froid : JS −54 %, tâches longues −45 % (objectif −40 % atteint). Le temps d'écran utilisable reste dominé par la Fast 3G simulée avec CPU ×4.
- Défilement ≥ 55 i/s partout. La carte du chauffeur reste à 48 i/s : le plafond vient du CPU ×4 du profil de mesure (la valeur « avant » était déjà 48,5) ; le gain du lot 2 (verre allégé) porte sur le coût du flou, que cette mesure ne sépare pas.
- L'admin précharge au repos les écrans de son dock, d'où un JS à froid plus élevé que le chauffeur (chargé après l'affichage, pas avant).
- Fiche de livraison : 10 photos 1 600 × 1 200 + signature, mesurée sur ces données réelles (jeu `perf-fixture.php`) : 4 663 Ko avant, 79 Ko après (miniatures 360 px ≈ 7 Ko chacune ici), objectif < 800 Ko atteint.
- Captures : 18 comparaisons avant (v212) / après (v222), toutes « identiques » ; écart max 0,44 % des pixels (chauffeur-fiche-livraison, photos recompressées), seuil d'alerte 0,5 %. Détail dans `tests/output/perf-apres/comparaison.json`.
- CSS retiré : 116 règles (liste complète avec « rg : 0 occurrence » : `docs/PERF-css-supprime.md`, données : `docs/PERF-css-inutilise.json`). 32 règles remises après re-vérification nom par nom. Les 5 règles gardées pour `tests/PwaTest.php` (`.live-steps .live-stop` remise en v222 après échec de PwaTest, `.field-camera`, `.btn--plan.is-loading .cta-sparkle`, `.history-grid`, `.live-steps--compact .live-stop`) n'ont aucune occurrence dans public/ ni src/ (JS, PHP, HTML) : elles ne servent à aucun élément. Elles sont conservées uniquement parce que `tests/PwaTest.php` vérifie leur texte dans le CSS (un test ne s'affaiblit pas). La formule « sans élément correspondant » du compte rendu précédent était donc exacte à propos des éléments ; elles restent du code mort, à retirer avec le test dans une version ultérieure.
- Statistiques : plans d'exécution avant/après dans `docs/PERF-explain-avant.txt` et `docs/PERF-explain-apres.txt` (lecture de ≈ 862 préparations par un index unique → départ par les tournées + index 022).
- Surveillance : `storage/logs/lent.log` (API > 800 ms, SQL > 300 ms), clé `perf.journal_lenteurs`.

## Points de la passe de vérification (v222)

- **Point 5 — connexion admin / dispatcher** : sans session, `boot()` prépare directement l'écran de Connexion (plus d'accueil chauffeur par défaut). Un admin ou un dispatcher qui se connecte n'a donc plus `chauffeur-lg.css` ni `livraison.css` (vérifié : page de connexion, après connexion, rechargement avec session) ; seul « Voir en tant que » sur un chauffeur ou un préparateur les charge. La connexion d'un chauffeur affiche toujours l'accueil stylé.
- **Point 6 — ZXing hors ligne** : `prechargerScan()` n'attend plus `navigator.connection` : pour un chauffeur ou un préparateur connecté, `zxing-reader.js` et `zxing_reader.wasm` sont demandés au repos (`requestIdleCallback`), une seule fois par version (clé `pl-zxing-precharge` = version, posée seulement si le cache les contient), même en connexion lente ou `saveData`, jamais avant la connexion. Vérifié dans `tests/chargement-ecrans.test.mjs` (sans `navigator.connection` et en slow-2g).
- **Point 7 — carte à ≈ 50 i/s** (`node scripts/mesure-carte.mjs`, glisser-déposer, médiane de 3 passes, trace CDP) :

| Variante | i/s (médiane) | Script | Style/Layout | Peinture | Composition | Décodage tuiles |
|---|---|---|---|---|---|---|
| CPU ×4 + Fast 3G (actuel) | 49,5 | 3,57 ms/image (86 %) | 0,02 | 0,36 | 0,20 | 0 |
| CPU ×4 sans limitation réseau | 50,9 | 2,94 ms/image (90 %) | 0 | 0,16 | 0,16 | 0 |
| CPU ×4, feuilles de verre désactivées | 52,8 | 2,75 ms/image (83 %) | 0 | 0,37 | 0,19 | 0 |

  Analyse : le temps est dans le JavaScript du fil principal (Leaflet : déplacement des tuiles et marqueurs, ≈ 3 ms par image sous CPU ×4), pas dans le style, la peinture ni la composition (< 0,6 ms). Désactiver tout le verre ne gagne que ≈ 3 i/s, le réseau n'a aucun effet. Aucune optimisation sans changement visible n'existe sur ce point (réduire le travail de Leaflet changerait le rendu des marqueurs ou des tuiles) : **rien n'est modifié**. Limite : la tuile de mesure est un PNG 1 × 1, le décodage de vraies tuiles n'est pas représenté.
- **Point 8a — animations (lot 2, point 5)** : le lot 2 (commit e6af172) n'a modifié que `backdrop-filter`, `will-change` et la classe de la carte ; aucune animation de `width`/`height`/`top`/`left`/`box-shadow`/`filter` n'a été convertie en `transform`/`opacity` (les animations JS de `lg-windows.js` / `lg-animations.js` l'étaient déjà, sauf l'appui sur une icône du dock : `filter: brightness` 260 ms). Restent non converties, faute de conversion 1:1 sans changement visible : transitions `filter` de `.lg-tl__b` (liquid-glass.css) et `.ch-tl__b i` (chauffeur-lg.css), `.dialog .btn`, transitions `box-shadow`/`background` au survol de petits contrôles, `@keyframes plPulseFocus` (anneau `box-shadow` 600 ms), `.hi-tr` (ligne d'historique : hauteur/padding/opacité) et `@keyframes row-leave` (`max-height`/padding, phase7bis), entrée du menu (`pl-menu-entree`, `filter`), `.ile__contenu` (flou). Ce sont de petits éléments ; seules `.hi-tr` et `row-leave` déclenchent un recalcul de mise en page.
- **Point 8b — `live.today`** : barre de menus + En direct ouverts ensemble = **1 appel par cycle de 20 s** (mesuré sur 70 s : appels à t = 6, 26, 46, 66 s ; la barre ne rappelle pas quand En direct est actif). Aucun doublon, rien à mutualiser. Un doublon ponctuel n'est possible qu'au moment exact où En direct s'ouvre pendant qu'une requête de la barre est en vol.
- **Point 9** : liste complète des migrations 001 à 022 et leur caractère idempotent dans `docs/DEPLOIEMENT-IONOS.md`, section « 6 bis ».
- **Correctif de robustesse (v222)** : `app.js` — l'import dynamique de `state-demo.js` (mode sans compte, dev) n'avait pas de `catch` : si la page était rechargée pendant l'import, une promesse rejetée non gérée apparaissait (suite `v11-import` instable, ≈ 1 fois sur 3, jamais sur v212). Le rejet est maintenant absorbé et l'application démarre sans les données de démonstration ; aucun autre comportement ne change.
