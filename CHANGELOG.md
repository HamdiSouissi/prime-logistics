# Changelog — Prime Logistics

## [1.1.1] — 2026-12-02

Lot C : correctifs de recette de la V1.1, sur la branche `v1.1`. Aucun push, aucune fusion, aucun tag.

### Fin de tournée (C1)
- La carte « Retour au dépôt » du récapitulatif est supprimée : quand la tournée finit au dépôt, on y est déjà.
- Le switch « Retour au dépôt » de « Tournée prête · Pour cette tournée seulement » est enregistré dans `tour.plan.returnToDepot` (persisté par `live-tour.js`) et relu par le récapitulatif, l'historique et l'export.
- La carte « Rentrer à la maison » est visible sans défiler en 390 × 844 ; notes exactes « Départ du dernier arrêt (pas de retour au dépôt) · trajet non compté », « Départ du dépôt · trajet non compté », « Départ de votre position · trajet non compté ».

### Tournée prête (C2)
- Le créneau d'un point chargé depuis une tournée type n'est plus perdu (`loadTourType` recopie `place.window`) : « · avant 7h ✓ » s'affiche de nouveau.
- Ligne d'arrêt : nom 16 px, sous-ligne 13 px grise **sous** le nom (type seul, sans durée) ; heures de créneau au format court partout (`windowLabel` : « avant 7h », « 7h–10h », « 7h30–10h »).

### Accueil (C3)
- Cause racine des pastilles d'enseigne invisibles : `el()` (`ui/dom.js`) ignorait la clé `style` ; elle est désormais appliquée. Pastilles limitées à 4, Boutique et Autre comprises.
- Le champ « Rechercher une adresse » a un fond blanc `#FFFFFF` et un liseré de séparation.

### Détail d'une tournée type (C4)
- Titre de la tournée à 22 px / 700 (interlettrage −0,4 px), chevron « › » 22 px `#AEAEB2`.

### En pause (C5)
- Dynamic Island : sous-texte « 12:34 · fin prévue décalée » (chrono de la pause en cours devant), mis à jour chaque seconde.
- Capsule de carte : plus de point vert devant le chrono pendant la pause ; la pilule « ❚❚ Pause » de l'en-tête n'a plus de barres décoratives.
- « APRÈS LA PAUSE » est une légende de section **au-dessus** de la ligne ; la ligne prend toute la largeur, avec à droite « ~09:31 » puis la durée du tronçon (« 8 min »).

### Repli OSRM quand TomTom est injoignable (C6)
- `LegTimer::leg()` convertit toute `RuntimeException` réseau (délai, DNS, « Appel sortant impossible ») en `TrafficUnavailableException` et passe sur OSRM : `optimize` et `predict` répondent 200 avec la mention « Estimation sans trafic en direct » au lieu d'un 503.
- Contrat public `traffic.source` normalisé en `tomtom` / `osrm` dans `optimize` et `predict` (le détail fournisseur reste dans `traffic.provider` / `prediction.source`).

### Captures et tests (C7)
- La migration recopie le dépôt V1.0 dans les Réglages **même quand `schemaVersion` vaut déjà 2** et que `settings.depot` est vide : `layout-responsive` T8 ne dépend plus de l'ordre des suites. Nouveau cas dans `v11-model` (41 contrôles).
- Avant chaque capture, attendre la disparition de `#app-loader` ; captures V1.1 refaites.

### Ménage (C8)
- Suppression de `tests/tmp-smoke-l3.mjs` et des six suites V1.0 périmées (`add-phase9`, `depot-touch`, `known-place-swipe`, `address-layout`, `visual-phase8bis`, `touch-sheet`) ; tableau « suite supprimée → contrôle repris dans » dans `docs/TESTS.md`.
- Worktree de comparaison `%TEMP%\pl-base` retiré de Git (`git worktree prune`).

### Version
- Version **1.1.1** dans Réglages › À propos ; cache `prime-v37` / `v37` (`public/sw.js` + `public/index.php`).

## [1.1.0] — 2026-12-02

Branche `v1.1`, neuf lots (L1 → L9), base `1ba90ab`. Aucun push, aucune fusion, aucun tag.

### Modèle de données et Réglages (L1)
- Nouveau modèle « tournées types » : `tourTypes` (nom, couleur, `durationsByKind` {magasin, boutique, autre}, `placeKinds`, `returnToDepot`, `returnHome`), `place-window` (créneau récurrent), persistés dans IndexedDB (`places`, `tourTypes` via `storage.js`).
- Réglages élargis : dépôt, domicile, retour/dépôt/domicile (interrupteurs), horaires, tournées types ; les réglages restent dans `localStorage` (`prime-logistics-v0:settings:{env}`).

### Moteur d'optimisation (L2)
- Créneaux répétitifs par point (« Avant 7h », « Avant midi », « Après 18h », fenêtre personnalisée) pris en compte au calcul (`TimeWindowPlanner.php`).
- Durée d'arrêt par type de point venant de la tournée type (`durationsByKind`), plus une valeur unique globale.
- Fin de tournée ouverte : retour au dépôt et/ou retour domicile optionnels (`returnToDepot` / `returnHome`), trajet domicile calculé depuis le dernier arrêt.

### Accueil et tournées types (L3)
- Nouvel écran « Tournées types » et son écran de détail (points, types, créneaux, durées, options de fin) ; rangée d'accueil par tournée type (« nom · n points · + Créer ») ; grande carte « Créez votre première tournée type » au premier lancement.
- L'import CSV / Excel peut alimenter une tournée type.

### Popup « Ajouter un point » (L4)
- Popup d'ajout rapide depuis la carte : adresse, type (magasin/boutique/autre), créneau, enregistrement dans le répertoire et la tournée type en cours ; correction d'un bug pré-existant (`withPlacesStore` fermait IndexedDB, blocant toute écriture après lecture).

### Écran « Tournée prête » avec créneaux (L5)
- Écran Tournée prête réécrit « Clarté iOS » : en-tête tournée type, ordre optimisé avec arrivées prévues par arrêt, créneau de chaque point, tronçons (dépôt → … → domicile), retards éventuels, pied Démarrer.

### Import / export Excel et CSV (L6)
- Import `.xlsx` et `.csv` (propre, sans dépendance nouvelle : lecteur PHP natif `ScheduleFileService.php`), écran « Vérifier l'import » (revue ligne par ligne, choix tournée type), export CSV des arrêts.
- Fixtures de test : `tests/fixtures/import-modele.csv` et `.xlsx`.

### Pause (L7)
- « Mettre en pause » (motif Déjeuner / Essence / Autre, modifiable pendant la pause), écran « En pause » avec chrono, chiffres Fin prévue / Décalage / Pauses et pied « Reprendre la tournée » ; pilule « ❚❚ Pause » dans l'en-tête live ; Dynamic Island persistante (brun/orange) au-dessus de la file ; capsule de carte « ❚❚ m:ss ».
- Données `pauses {count, totalS, history, current}` persistées (survit à un rechargement) ; `recomputeTotals` ajoute `pauseS` et exclut les pauses de Conduite / Sur place ; la prévision décale fin prévue et arrivées futures de la pause en cours ; le décalage affiché mesure le glissement total (pauses + retard).

### Fin de tournée (L8)
- Récapitulatif enrichi : sous-titre « nom · jour · 05:02 → 09:48 », deuxième grille Livrées / Échecs / **Pauses**, ligne « Fin réelle · prévue » avec étiquette colorée (retard réduit du temps de pause) ; carte : tournée + trajet domicile en pointillés, dernier arrêt en rond noir (`marker-last`), carte « Retour au dépôt » seulement si prévu ; pied **Exporter + Fermer** ; Island « Tournée enregistrée ».

### Finition (L9)
- Version `1.1` dans Réglages › À propos (`settings.js VERSION`) ; cache `prime-v36` / `v36` (`public/sw.js` + `public/index.php`), `screens/failure.js`, `backup.js`, `state-demo.js` ajoutés au précache.
- Nouveaux tests : `tests/v11-journey.test.mjs` (parcours complet 390 × 844 : accueil vide → réglages → tournée type → points → tournée prête → pause → reprise → fin → récap domicile → export → bord noir accueil) et `tests/v11-import.test.mjs` (CSV + XLSX) ; `tests/v11-model.test.mjs` (modèle, 40 contrôles) ; `tests/layout-responsive.test.mjs` adapté au design Clarté V1.1 (170 assertions, 0 échec).
- Correctif réel : `tourtype-actions.js` `loadTourType` transportait le créneau `window` ; feuille Navigation : lignes pleine largeur (`result-choice` au lieu du bouton rond `row-button` qui écrasait le texte).
- Captures 390 × 844 et 360 × 780 dans `docs/preuves/v1.1/` (22 fichiers).
- Documentation : `docs/SPEC-V1.1.md` (copie du brief), `docs/ETAT_PROJET.md`, `docs/TESTS.md`, `docs/JOURNAL.md`, ce fichier.
