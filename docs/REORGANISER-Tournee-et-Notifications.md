# Prime Logistics — « Réorganiser la tournée » + notifications rapides (V1.0)

*Validé le 29/11/2026. Complète `DESIGN-D-Clarte-iOS.md` (§3 notifications, §5.2 Tournée prête, §5.3 Tournée en cours). Maquettes : canevas, rangée « D · Réorganiser la tournée » (R1–R4). Implémenté par Claude dans le dossier local (`C:\laragon\www\prime-logistics`). **Application en version 1.0** (Réglages › À propos), fichiers v34 à l'origine, **v35 après correctifs** (publié en `v1.0.1` le 30/11/2026).*

## 1. Réorganiser avant le départ (« Tournée optimisée »)

- Pas de switch « mode libre / mode guidé ». Bouton **« ⇅ Réorganiser »** à droite du titre « ORDRE OPTIMISÉ » (caché avec un seul arrêt).
- **Mode édition, sur le même écran** : titre « Réorganiser » + « Maintenez ⠿ et glissez pour changer l'ordre » ; boutons de carte « Modifier »/« Recalculer » remplacés par la pastille « ⇅ Mode réorganisation ».
  - Poignée ⠿ (44 px) à droite de chaque arrêt : on ne glisse **que** par la poignée. Flèches ↑/↓ du clavier sur la poignée = déplacer d'une place.
  - Départ et retour au dépôt fixes, cadenas gris, heure de départ sans « ~ ».
  - L'arrêt soulevé a une ombre ; les autres s'écartent ; défilement automatique près des bords.
  - **Au lâcher** : numéros recalculés dans la liste ET sur la carte (un seul tableau d'ordre), lignes droites en pointillés, halo rouge sur les marqueurs déplacés, fond rose bref sur les lignes déplacées.
  - Chiffres recalculés **sur le téléphone, sans réseau** (`tour-reorder.js`, matrice OSRM `matrix` renvoyée par `optimize`). Carte « Fin prévue » : « optimisé : ~HH:MM » + pastille « +8 min · +2,8 km » (vert si meilleur, « Meilleur ordre » si identique).
  - Bas : **Annuler** / **Enregistrer l'ordre** (désactivé tant que rien n'a changé).
- **Enregistrer** : un seul appel `optimize` avec `fixed_order` → ordre gardé (`method: manual`), prévision + trafic + tracé recalculés. Hors ligne : estimation locale (« Ordre enregistré hors ligne »).
- **Après** : titre « Votre tournée », badge « ⇅ Ordre personnalisé », lien **« Revenir à l'ordre optimisé »** (instantané), pastille « +X min par rapport à l'optimisé », notification « Ordre enregistré » + « Annuler ».

## 2. Réorganiser pendant la tournée (« Tournée en cours »)

- **Pas de bouton pause** pour réorganiser (le chrono continue). Bouton **« ⇅ Réorganiser »** à droite de « TOUS LES ARRÊTS · x/n » (si au moins 2 arrêts restants).
- **Verrouillés** (cadenas) : livrés, échecs, non visités, et l'arrêt où l'on est « Arrivé ». Ligne « Votre position · maintenant » (point bleu) si l'on n'est pas sur un arrêt. Retour au dépôt fixe.
- **Déplaçables** : tous les arrêts restants, y compris celui vers lequel on roule (son statut « En route » repasse à « à venir » s'il n'est plus le premier).
- Titre « Réorganiser », sous-titre « Arrêts restants · départ de votre position » (ou « après l'arrêt en cours »). Carte « Fin prévue ~HH:MM » + « actuel : ~HH:MM » + pastille « +6 min · +1,3 km ». Chiffres : Restants · Distance · Conduite.
- **Enregistrer** : un appel `optimize` (`fixed_order`, départ = position GPS, ou l'arrêt en cours, ou le dernier livré), trafic actuel. Le prochain arrêt et « Y aller » suivent le nouvel ordre. **La référence « En avance / En retard » reste la prévision figée au départ.** Hors ligne : estimation locale. Notification « Ordre enregistré » + « Annuler ».
- Carte pendant l'édition : tronçons faits en gris, reste en pointillés, halo sur les arrêts déplacés.
- **Bouton Pause** (coupure déjeuner/essence, temps exclu, fin décalée) : prévu pour une version suivante.

## 3. Notifications Dynamic Island (file rapide)

- Seule : 4 s (5 s si elle porte « Annuler »).
- **Dès qu'une autre attend**, celle affichée raccourcit à **1,4 s** (2,6 s si « Annuler », jamais moins de 0,9 s), puis la suivante **remplace le contenu dans la même capsule** (morphing, 240 ms).
- Pastille **« +N »** = messages en attente ; fine barre de progression en bas de la capsule.
- Message d'information resté plus de 10 s dans la file : abandonné. Message identique : pas répété.
- Message en attente d'action (installer, lecture en cours…) : cède la place en 0,25 s et revient ensuite.
- Glisser la capsule vers le haut = fermer.
- Animations : ouverture avec léger ressort (320 ms), icône qui rebondit, coche qui se dessine, texte qui monte ; fermeture vers le haut (170 ms). `prefers-reduced-motion` : aucune animation.

## 4. Fichiers modifiés

`ui/island.js`, `ui/toast.js`, `ui/dom.js`, **`ui/reorder-list.js` (nouveau, glisser-déposer partagé)**, **`tour-reorder.js` (nouveau)**, `screens/tour.js`, `screens/live.js`, `screens/home.js` (`planTour({ fixedOrder, optimal })`), `screens/settings.js` (Version 1.0), `live-actions.js` (`liveSplit`, `openLiveEditor`, `saveLiveOrder`, recalcul commun), `live-tour.js` (matrice gardée), `state.js` (`tourEdit`, `optimizedTour`, `liveEdit`), `tour-model.js`, `map.js`, `route-style.js`, `app.js`, `css/clarte.css`, `sw.js` + `index.php` (v34, puis v35), `api/index.php` (`fixed_order`), `OptimizationService.php`. Test : `tests/reorder-island.test.mjs` (API simulée, 34 vérifications).
