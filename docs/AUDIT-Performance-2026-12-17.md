# Prime Logistics — Audit performance et fluidité (17/12/2026)

*Fait sur le dossier C:\laragon\www\prime-logistics-v1.1 (v212, après la passe de tests 74/74).*

## Constats mesurés
- JS : ≈ 2,5 Mo brut. `app.js` importe en statique 33 écrans (≈ 1 Mo), quel que soit le rôle. Un chauffeur charge et compile settings.js (96 Ko), tourtype.js (94 Ko), repartition.js (69 Ko), planning.js, statistiques.js… qu'il n'ouvre jamais.
- CSS : 14 feuilles bloquantes chargées pour tous les rôles, ≈ 640 Ko brut / ≈ 100 Ko gzip. liquid-glass.css = 308 Ko brut, 1 954 règles. Feuilles héritées encore chargées : clarte.css (74 Ko), screens.css, phase7bis.css (design « D · Clarté iOS » remplacé).
- Verre : 66 `backdrop-filter` dans liquid-glass.css, 24 dans chauffeur-lg.css, flous de 20 à 40 px, souvent empilés (fenêtre + cartes + Dock) : coût GPU élevé sur Android moyen de gamme.
- Photos : 1 600 px JPEG qualité 0,8, servies en taille réelle par Medias.php (pas de miniature). Une fiche de livraison (~20 photos) ≈ 5 Mo.
- Service worker : précharge ZXing (wasm 940 Ko) et qrcode.js pour tous les rôles, y compris admin sur ordinateur.
- `live.today` : appelé toutes les 20 s (En direct) / 30 s (barre de menus), renvoie tous les arrêts de toutes les tournées, sans ETag ni 304.
- Statistiques : aucun cache des agrégats ; jointure des préparations avec `OR` (Apercu.php, JOINTURE_PREPARES) qui empêche l'usage des index ; aucune suite de tests.
- Points positifs : requêtes de Suivi groupées (pas de N+1), minuteries coupées quand la page est cachée, position envoyée au plus toutes les 60 s, compression gzip/brotli et cache immuable des assets versionnés, index de perf en place (006, 009).
