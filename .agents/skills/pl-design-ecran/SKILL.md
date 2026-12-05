---
name: pl-design-ecran
description: Reproduire à l'identique un écran admin/dispatcher depuis sa maquette HTML (docs/maquettes/mobile-dispatcher). À utiliser pour tout lot de la refonte design V1.3 ou dès qu'un écran du bureau ne ressemble pas à la maquette.
---

# Reproduire un écran de la maquette

Pour CHAQUE écran, dans cet ordre :

1. **Lire la maquette** `docs/maquettes/mobile-dispatcher/<Ecran>.html` en entier (une seule fois par conversation) et regarder `png/<Ecran>.png`.
2. **CSS** : copier le bloc `<helmet><style>` de ce fichier dans `public/assets/css/liquid-glass.css`, dans une section `/* === <Ecran> === */`, chaque sélecteur préfixé : `body.role-bureau [data-ecran="<ecran>"] .row{…}`. Le CSS commun n'est PAS identique d'un écran à l'autre (ex. `.row` 56 px dans Planning, 58 px dans Équipe) : ne pas factoriser.
3. **Styles en ligne** de la maquette → classes de cette section, avec exactement les mêmes valeurs.
4. **HTML** : même structure et mêmes noms de classes que la maquette (`.win .tb .gc .row .cap .sub .num .ell .dot .pill .pk .pg .av .day .dock .di .ic .lg`). SVG des icônes copiés tels quels. Vrais `<button>`, `<input>` + `<label>`, `aria-label` sur les boutons d'icône.
5. **Données** : brancher les vraies données à la place des exemples (seul écart de contenu autorisé), avec un état de chargement en lignes `.row` grisées (jamais un texte « Chargement » flottant).
6. **Contrôle** : lancer `node tests/capture-maquette.mjs <ecran>` (capture 390 × 844 + image côte à côte `docs/captures/refonte/compare-<ecran>.png`), puis REGARDER l'image côte à côte et lister les différences visibles ; lancer `node tests/v13-maquette.test.mjs <ecran>` (comparaison des styles calculés, tolérance 1 px). Corriger jusqu'à ce qu'il ne reste que les écarts autorisés (§1 de `docs/REFONTE-DESIGN-V1.3.md`). Maximum 3 boucles de correction par écran ; au-delà, noter les différences restantes dans le rapport.

Interdits : réinterpréter, « moderniser », arrondir une valeur, changer un texte, toucher au design chauffeur, ajouter une bibliothèque à l'appli.
