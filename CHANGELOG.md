# Changelog — Prime Logistics

## [1.0.0] — 2026-11-29

- Réorganisation de la tournée avant le départ : mode édition sur l'écran Tournée optimisée, glisser par la poignée ⠿, dépôts fixes, numéros et carte mis à jour, recalcul local des heures et distances via la matrice OSRM, pastille « +X min · +Y km », enregistrement avec `fixed_order` (`method: manual`), badge « Ordre personnalisé » et retour à l'ordre optimisé.
- Réorganisation pendant la tournée : arrêts faits/échecs/non visités et arrêt « Arrivé » verrouillés, arrêts restants déplaçables, départ depuis la position actuelle, retour au dépôt fixe, comparaison maintenue à la prévision figée au départ.
- Notifications Dynamic Island en file rapide : 4 s seules, 1,4 s quand une autre attend, morphing dans la même capsule, pastille « +N », barre de progression, glisser vers le haut pour fermer, `prefers-reduced-motion` respecté.
- Version 1.0 dans Réglages › À propos ; lot `prime-v35` / `v35` dans `public/index.php` et `public/sw.js` (en-tête de `sw.js` aligné sur v35).

### Correctifs inclus

Correctifs antérieurs jamais commités, livrés avec cette V1.0 : `README.md`, `docs/ETAT_PROJET.md`, `public/assets/css/screens.css`, `public/assets/js/{autocomplete,geo,pwa}.js`, `public/assets/js/ui/sheet.js`, `public/assets/js/screens/{add,failure,history,summary}.js`, `src/Security/OriginGuard.php`, `src/Services/TomTomClient.php`, `src/Support/{ErrorHandler,HttpClient,HttpMultiClient}.php`. Soit 16 fichiers modifiés hors de la liste initiale (le compte rendu précédent annonçait 17 par erreur) ; `public/assets/js/ui/clarte.js` est un fichier nouveau chargé par le code et précaché.
