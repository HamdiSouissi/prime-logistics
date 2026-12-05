---
name: pl-release
description: Clôturer un lot ou une version de Prime Logistics (version, cache, CHANGELOG, état du projet, commit local). À utiliser quand Hamdi dit que le lot est terminé ou demande de passer en version X.
---

# Clôturer un lot

1. `/pl-verify` doit être vert.
2. Incrémenter la version des assets si ce n'est pas déjà fait dans le lot (`public/index.php` + `public/sw.js`, même valeur).
3. Version visible (Réglages › À propos) : la mettre à jour si Hamdi a donné un numéro (ex. 1.1.3).
4. `CHANGELOG.md` : ajouter en haut une section `## [x.y.z] — AAAA-MM-JJ` avec 3 à 8 puces courtes.
5. `docs/ETAT_PROJET.md` : mettre à jour seulement « En bref » et « Prochaine action » (remplacements ciblés).
6. `docs/JOURNAL.md` : ajouter une entrée de 5 lignes maximum à la fin avec `Add-Content` (sans lire le fichier).
7. Commit local : `git add -A` puis `git commit -m "<version> : <résumé>"`. **Pas de `git push`** sauf demande explicite.
