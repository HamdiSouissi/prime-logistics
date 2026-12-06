---
name: pl-rapport
description: Écrire le compte rendu final d'une tâche de Prime Logistics, court et vérifiable par Hamdi ou par Claude. À utiliser à la fin de chaque lot, correction ou tâche de développement.
---

# Compte rendu (30 lignes maximum, en français)

```
## Compte rendu — <titre du lot>
Branche : <git branch --show-current> · Commit : <hash court ou « non commité »> · Version assets : vXX

### Fait
- <tâche> — `fichier:ligne`

### Vérifications
- <commande> → OK / échec (1 ligne)

### Écarts / choix faits sans spec
- <ou « aucun »>

### Reste à faire / à tester sur iPhone
- <points précis>
```

Règles : aucune recopie de code, aucun paragraphe d'explication, chaque affirmation « fait » doit correspondre à un fichier réellement modifié (`git diff --stat`).
