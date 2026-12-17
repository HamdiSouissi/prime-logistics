# Performance — mesures (audit du 17/12/2026, branche v1.5-perf)

Outil : `node scripts/mesure-perf.mjs` (Playwright Chromium, base de TEST, heure figée, tuiles grises locales).
Profils : **chauffeur** 390 × 844, CPU ×4 + réseau Fast 3G ; **admin** 1440 × 900 sans ralentissement.
Cache vide = contexte neuf sans service worker ; cache chaud = service worker actif, rechargement.
Captures : `tests/output/perf-avant/` et `perf-apres/` (dossier ignoré par git).

Limites de la mesure : pas de compte préparateur dans la base de test (profil non mesuré) ; pas de photo de livraison en base de test (poids de fiche mesuré séparément au lot 3) ; feuille de livraison étape B non capturable sans scan.

## Avant (v212, commit f434cb8)

| Profil | Cache | JS Ko | CSS Ko | Requêtes | Écran d'accueil utilisable | Long tasks | Défilement | Carte |
|---|---|---|---|---|---|---|---|---|
| Chauffeur | vide | 2 494 | 638 | 169 | 25 716 ms | 1 056 ms | 61,1 i/s | 48,5 i/s |
| Chauffeur | chaud | 0 | 0 | 169 | 2 023 ms | 380 ms | | |
| Admin | vide | 2 494 | 638 | 262 | 979 ms | 229 ms | 62,3 i/s | 62,4 i/s |
| Admin | chaud | 0 | 0 | 258 | 716 ms | 0 ms | | |

## Après (v218 → v219 après les tests, branche v1.5-perf) et gain

| Profil | Cache | JS Ko | CSS Ko | Requêtes | Écran d'accueil utilisable | Long tasks | Défilement | Carte |
|---|---|---|---|---|---|---|---|---|
| Chauffeur | vide | 1 157 (−54 %) | 482 (−24 %) | 132 (−22 %) | 16 520 ms (−36 %) | 581 ms (−45 %) | 61,8 i/s | 48,2 i/s |
| Chauffeur | chaud | 0 | 0 | 132 | 1 852 ms (−8 %) | 305 ms (−20 %) | | |
| Admin | vide | 1 736 (−30 %) | 558 (−13 %) | 245 (−6 %) | 866 ms (−12 %) | 147 ms (−36 %) | 62,5 i/s | 62,0 i/s |
| Admin | chaud | 0 | 0 | 240 | 635 ms (−11 %) | 0 ms | | |

Lecture :
- Chauffeur à froid : JS −54 %, tâches longues −45 % (objectif −40 % atteint). Le temps d'écran utilisable reste dominé par la Fast 3G simulée avec CPU ×4.
- Défilement ≥ 55 i/s partout. La carte du chauffeur reste à 48 i/s : le plafond vient du CPU ×4 du profil de mesure (la valeur « avant » était déjà 48,5) ; le gain du lot 2 (verre allégé) porte sur le coût du flou, que cette mesure ne sépare pas.
- L'admin précharge au repos les écrans de son dock, d'où un JS à froid plus élevé que le chauffeur (chargé après l'affichage, pas avant).
- Fiche de livraison : miniatures 360 px (1 600 × 1 200 : 444 Ko → 41 Ko par vignette) ; pas de photo en base de test, donc mesure faite sur fichier.
- Captures : 13 comparaisons avant/après, toutes « identiques » (écart max 0,113 % des pixels, seuil d'alerte 0,5 %).
- CSS mort retiré : voir `docs/PERF-css-inutilise.json` (≈ 20 Ko).
- Statistiques : plans d'exécution avant/après dans `docs/PERF-explain-avant.txt` et `docs/PERF-explain-apres.txt` (lecture de ≈ 862 préparations par un index unique → départ par les tournées + index 022).
- Surveillance : `storage/logs/lent.log` (API > 800 ms, SQL > 300 ms), clé `perf.journal_lenteurs`.
