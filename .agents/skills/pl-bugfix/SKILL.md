---
name: pl-bugfix
description: Corriger un bug de Prime Logistics avec une méthode courte (reproduire, isoler, corriger, vérifier). À utiliser pour une erreur, une régression, un comportement inattendu ou un message d'erreur collé par Hamdi.
---

# Corriger un bug

1. **Symptôme** : noter en une ligne ce qui est attendu et ce qui se passe. Si le message d'erreur contient un fichier:ligne, commencer là.
2. **Isoler** : `rg -n` sur le code d'erreur, le libellé affiché ou la fonction ; `git log -p -3 -- <fichier>` si c'est une régression récente.
3. **Hypothèse unique** : formuler la cause probable avant de modifier. Une seule correction à la fois.
4. **Corriger** au plus près de la cause (pas de contournement dans l'interface si la cause est dans l'API).
5. **Vérifier** : `php -l` / `node --check` sur le fichier, puis le test existant le plus proche (voir `/pl-verify`). Si la correction échoue 2 fois → s'arrêter et rapporter les 2 hypothèses testées.
6. **Rapport** : 3 lignes — cause, correction (fichier:ligne), vérification faite.
