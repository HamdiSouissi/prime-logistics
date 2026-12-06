---
trigger: glob
globs: "public/assets/js/**/*.js, public/assets/css/**/*.css, public/index.php, public/sw.js"
description: "Conventions front mobile (JS natif, CSS, PWA) de Prime Logistics."
---

# Front mobile
- Modules ES natifs, pas de dépendance npm côté application. Leaflet est déjà dans `assets/vendor/` (ne pas le lire).
- Chauffeur : couleurs, rayons, espacements via les variables de `tokens.css`. Bureau (Liquid Glass) : valeurs copiées telles quelles depuis la maquette, dans `liquid-glass.css`.
- Cibles tactiles ≥ 44 × 44 px ; testé à 360 et 390 px de large ; aucun texte sous 12 px.
- Animations : `transform` et `opacity` seulement, 150–250 ms, respecter `prefers-reduced-motion`.
- Notifications : toujours via `ui/island.js` (capsule Dynamic Island), jamais `alert()`.
- Panneau du bas : via `ui/sheet.js`, hauteurs en pixels depuis `visualViewport.height` (pas de `dvh`).
- Nouveau fichier JS/CSS : l'ajouter à la liste de précache de `sw.js` et incrémenter la version (`index.php` + `sw.js`).
- Vérifier chaque JS modifié avec `node --check <fichier>`.
