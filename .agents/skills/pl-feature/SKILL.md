---
name: pl-feature
description: Implémenter une fonctionnalité ou un lot de Prime Logistics (V1.x) de façon économe. À utiliser quand Hamdi demande de développer, ajouter ou modifier une fonctionnalité, ou colle un prompt de lot.
---

# Implémenter un lot

1. **Cadrer (court)** : reformuler la demande en 3 à 6 tâches numérotées, chacune avec les fichiers visés. Si une règle métier manque ou se contredit → UNE question, puis attendre.
2. **Localiser** : `rg -n` sur les noms de fonctions / classes / libellés concernés. Si plus de 5 fichiers sont à parcourir, déléguer à `pl-scout` avec la question précise.
3. **Lire juste ce qu'il faut** : seulement les plages de lignes autour des points de modification (± 40 lignes).
4. **Modifier** tâche par tâche, par remplacements ciblés. Réutiliser les modules existants (`ui/island.js`, `ui/sheet.js`, `storage.js`, `HttpClient`…) au lieu d'en créer.
5. **Après chaque fichier** : `php -l` ou `node --check` sur ce fichier seulement.
6. **CSS/JS précaché modifié** : incrémenter `$assetVersion` (`public/index.php`) et `ASSET_VERSION` (`public/sw.js`) une seule fois par lot.
7. **Fin** : lancer `/pl-verify`, puis écrire le compte rendu avec `/pl-rapport`. Pas de push.

Interdits : refactoriser hors périmètre, renommer des fichiers non demandés, changer le design, ajouter une dépendance ou un service payant.
