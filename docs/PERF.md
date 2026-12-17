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
