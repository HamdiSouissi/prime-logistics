# Changelog — Prime Logistics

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
