# État du projet — Prime Logistics (mis à jour : 2026-12-03, V1.2.0)

## En bref

PWA mobile de planification de tournées, PHP 8.1+ natif / JS natif / Leaflet. Une seule page, API JSON sans état dans `public/api/`. V1.2 ajoute la base MySQL (comptes, sessions, CSRF, limitation) et, en M4, les écrans connectés : accueil chauffeur, planning, affectation, équipe, réglages enrichis et RGPD.

## Tâche en cours — Suppression depuis l'Historique (2026-12-12, V1.3.x, v130 → v131)

Branche `v1.3.1`. Consigne complète : `docs/TACHE-SUPPRESSION-HISTORIQUE.md`.
Trois lots, un commit local par lot, aucun push : [x] Lot 1 serveur (`historique.supprimer`, service de suppression — commit `7e69b11`) · [x] Lot 2 interface (sélection multiple, barre d'action, détail — commit `ac2b46e`) · [x] Lot 3 chauffeur (tournée supprimée pendant la tournée). Contrôles de fin et compte rendu faits.

Correctif v131 → v132 (2026-12-12) : une tournée supprimée n'est plus recréée par la synchronisation du chauffeur. Migration `019_tournees_supprimees.sql` (table `elements_supprimes`, à appliquer AVANT le dépôt des fichiers) ; `SuppressionHistoriqueService` y inscrit chaque tournée/affectation supprimée ; `SyncService` refuse alors l'événement avec le motif `TOUR_NOT_FOUND`, sans rien écrire ; `sync-queue.js` ne prend plus un 404 sans code pour une suppression. Tests : `sync-queue.test.mjs` (33 contrôles) et section 9 de `HistoriqueSuppressionTest.php`.

## Avancement

### V1.2.0 — Fin de version (2026-12-03) — branche `v1.2`, aucun push

Les 9 lots de la V1.2 sont livrés : M1 base MySQL (migrations, dépôts, `create-admin.php`), M2 sessions cookie + CSRF + limitation, M3 API métier, M4 écrans connectés, M5 file hors ligne et `tours.sync` idempotent (capsules « Hors ligne » / « Synchronisé »), M6 reprise des données du téléphone (lieux, tournées types, historique ; jamais le domicile), M7 import Excel/CSV en base et export d'historique filtré (chauffeur, période), M8 IONOS (`check-server.php`, `purge.php`, guide), M9 finition (version 1.2.0, cache `prime-v39`, documentation). Lot R : contact des lieux en base.

Derniers commits : `a6317ff` (M6, reprise des tournées types et de l'historique), `3d0a054` (M7, export de l'historique filtré), puis M9 (CHANGELOG 1.2.0 et documentation). Reste hors développement : tests PHP / Node / Playwright et captures (à lancer par Claude), déploiement IONOS (Hamdi avec Claude), validation iPhone réel.

### V1.2 M4 — Écrans (2026-12-02) — branche `v1.2`, aucun push

Quatre lots développés puis corrigés en recette, un commit par lot : M4a `2eea361` (connexion + mot de passe, CSRF, expiration de session), M4b `54edd5f` + correctifs `f50ae8f` (accueil chauffeur « AUJOURD'HUI », affectations du jour, tournée prête avec contrat optimize réel), M4c `aed8a12` + correctifs `ab04a11` (planning 7 jours, feuille affectation avec bandeaux de conflit, jours passés en lecture seule côté client et serveur, carte centrée sur le dépôt), M4d `f664b48` + correctifs de recette `e967313` (équipe : création de comptes avec mot de passe temporaire affiché une fois, réinitialisation, désactivation ; réglages admin/chauffeur ; écran « Données et géolocalisation » ; purge serveur des positions > 12 mois via `scripts/purge.php`).

Bug de créneaux corrigé en recette : l'attente avant une fenêtre horaire était placée au départ au lieu de l'arrêt concerné (fenêtres passées à `predict()` dans l'ordre du plan, attente affichée « attente 1 h 27 » sur l'arrêt). Scénario réel `v12-home` exécuté avec OSRM public (repli stub local :5059) : le TSP reste le solveur PHP réel, OSRM sert aux trajets.

Suites : PHP toutes vertes (PwaTest 110, TimeWindow 46, Purge 8, ImportExport 19, AddressRecognition 32, SearchScan 34, AiService 18, Autocomplete 15, TspSolver, Traffic 29, Auth 25, Permissions 113, Sync 19, Migrate 16, ApiIntegration 22) ; Node v12-auth 70, v12-home 112, v12-planning 53, v12-equipe 69, v11-journey, v11-import — toutes vertes. Captures 390 × 844 et 360 × 780 dans `docs/preuves/v1.2/` (capsule d'installation masquée).

Écarts notés à Hamdi (décisions) : titre « Nouveau mot de passe » au lieu de « Choisissez votre mot de passe » (spec) ; « Importer les données de ce téléphone » masquée jusqu'à M6 ; journées passées sans affectation sans groupe vide (légende + « Aucune tournée »).

Restent : M5 (file d'actions en attente / capsule hors ligne), M6 (rapprochement serveur des données locales), M7/M8 (sauvegardes, purge planifiée), validation iPhone réelle.

### V1.2 M4f — Dépôt unique sur la carte (2026-12-03) — branche `v1.2`, aucun push

Correctif de recette ciblé, un commit « V1.2 M4f — dépôt unique sur la carte, spec alignée » :
- **Spec** : la mention du sous-titre « Nouveautés V1.2 : compte, équipe, planning » est retirée de `docs/SPEC-V1.2.md` (il n'existe plus depuis M4e).
- **Carte « Tournée prête » / « Tournée en cours »** : `renderMap` ne dessine que le dépôt réel de la tournée chargée (`archiveTour.depot`, `liveTour.depot`, `tour.depot`) ; le dépôt du téléphone n'apparaît que sans tournée chargée (Accueil). Cadrage inchangé : dépôt de la tournée + tous les arrêts, marge basse = panneau visible (70 %) + bord du marqueur.
- **Test** : nouveau scénario `depot-unique-tournee` dans `v12-home` (dépôt téléphone ≠ dépôt entreprise) : 1 seul marqueur dépôt, 12 arrêts, coordonnées du dépôt d'entreprise ; capture `tournee-prete-depot-unique-390x844.png` (tuiles réelles).

Tests : V12-HOME 118 ✓ (tuiles réelles pour la capture).

### V1.2 M4e — Retouches de recette (2026-12-03) — branche `v1.2`, aucun push

Quatre retouches de recette M4c/M4d, un commit « V1.2 M4e — retouches de recette » :
- **Réglages** (tous rôles) : sous-titre « Nouveautés V1.2… » supprimé (le mode sans compte garde le sous-titre V1.1) ; « Exporter l'historique · CSV / Excel » devient une ligne du groupe DONNÉES sous « Données et géolocalisation » (icône téléchargement à gauche, chevron à droite) — plus de pied fixe qui recouvre la section DÉPÔT.
- **Carte Tournée prête / en cours** : le dépôt réellement utilisé par le calcul (entreprise ou téléphone) est attaché à la tournée, dessiné et cadré avec tous les arrêts, même s'il diffère du dépôt des Réglages ; `fitBounds` avec marge basse = panneau visible (70 %) + bord du marqueur, bornée à la carte ; le marqueur dépôt (maison noire) reste visible.
- **Fin de tournée** : heure de fin + pastille d'écart regroupées dans une carte blanche ; ligne grise 13 px « dont 1 h 13 d'attente (créneau) » sous l'heure quand des créneaux créent de l'attente (aucune ligne sinon).
- **RGPD / déploiement** : texte de l'écran marqué « Texte en attente de validation » ; note de déploiement cron `scripts/purge.php` quotidien (effacement des positions > 12 mois, obligatoire) ; doublon de titre V1.1.1 C retiré.

Tests : PHP — PwaTest 110 ✓, TimeWindow 46 ✓, Purge 8 ✓, ImportExport 19 ✓, AddressRecognition 32 ✓, SearchScan 34 ✓, AiService 18 ✓, Autocomplete 15 ✓, TspSolver ✓, Traffic 29 ✓, Auth 25 ✓, Permissions 113 ✓, Sync 19 ✓, Migrate 16 ✓, ApiIntegration 22 ✓. Node — V12-HOME 112 ✓, V12-PLANNING 53 ✓, V12-EQUIPE 69 ✓ (v12-auth 70 inchangée). Captures refaites 390 × 844 : `reglages-admin-390x844.png`, `tournee-prete-reel-optimize-390x844.png`, `planning-reel-390x844.png` — tuiles réelles (CARTO/OSM) pour les cartes, capsule masquée, `#app-loader` disparu ; les captures d'accueil ont été régénérées de la même façon.

Au déploiement : planifier `php scripts/purge.php` (tâche cron IONOS, 1 fois par jour) — obligatoire, l'écran Données et géolocalisation promet l'effacement des positions après 12 mois.

### V1.1.2 D — Route réelle, position en direct, fiche du point (2026-12-03) — branche `v1.1`, aucun push

- D1 : tracé réel par tronçon (OSRM `steps=true`, sinon `legs[].points` TomTom), stocké dans le plan ; dernier recours en pointillés gris + capsule « Tracé approximatif, réseau indisponible ».
- D2 : `watchPosition` du « Démarrer » à « Terminer la tournée » (repris à la réouverture, suspendu en arrière-plan) ; bouton localisation avec mode « Suivi » ; capsule unique « Position indisponible · Activez la localisation pour Safari dans Réglages ».
- D3 : « Nom du point » obligatoire et contact facultatif (téléphone, e-mail, informations) dans la popup, le carnet, les tournées types, l'import/export et le scan ; migration `schemaVersion` 3 ; listes nom puis adresse ; fiche du point (marqueur ou ligne) avec Appeler, Écrire et « Y aller ».

Version **1.1.2**, cache `prime-v38` / `v38`. Tests : voir `docs/TESTS.md` (nouveaux `RouteGeometryTest.php` et `tests/v112-lot-d.test.mjs`). Captures 390 × 844 et 360 × 780 dans `docs/preuves/v1.1.2/`.

### V1.1.1 C — Correctifs de recette (2026-12-02) — branche `v1.1`, aucun push

Lot C de la recette V1.1, huit correctifs C1 → C8 :
- C1 : récapitulatif sans carte « Retour au dépôt » ; `tour.plan.returnToDepot` relu par le récap, l'historique et l'export ; carte Domicile visible sans défiler en 390 × 844 ; notes exactes « Départ du dernier arrêt (pas de retour au dépôt) · trajet non compté ».
- C2 : créneau des points conservé au chargement d'une tournée type (`loadTourType`) ; ligne d'arrêt nom 16 px / sous-ligne 13 px sous le nom ; `windowLabel()` partagé (« avant 7h », « 7h–10h »).
- C3 : cause racine des pastilles d'enseigne trouvée (`el()` ignorait `style`) et corrigée ; champ de recherche blanc.
- C4 : titre du détail d'une tournée type à 22 px / 700, chevron 22 px `#AEAEB2`.
- C5 : Dynamic Island « MM:SS · fin prévue décalée » ; plus de point vert pendant la pause ; « APRÈS LA PAUSE » au-dessus d'une ligne pleine largeur avec « ~09:31 » et la durée du tronçon.
- C6 : `LegTimer` convertit les `RuntimeException` réseau de TomTom en repli OSRM — `optimize` et `predict` répondent 200, `traffic.source` = `tomtom` / `osrm`.
- C7 : la migration recopie le dépôt même si `schemaVersion` vaut déjà 2 ; T8 de `layout-responsive` indépendant de l'ordre des suites ; captures à refaire après disparition de `#app-loader`.
- C8 : `tmp-smoke-l3` et les six suites V1.0 périmées supprimées, tableau de reprise dans `TESTS.md`, `git worktree prune` exécuté.

Version **1.1.1**, cache `prime-v37` / `v37`. Suites exécutées dans la session de développement : PHP PwaTest 110, TimeWindow 41, ImportExport 19, AddressRecognition 32, SearchScan 34, Traffic 28, AiService 18, ApiIntegration 22, TspSolver 19, Autocomplete 15 ; Node v11-model 41, live-tour 14, phase10 9, place-book 8, route-style 8, history 7, backup 4 — toutes vertes. Suites Playwright et captures relancées par le relecteur (le bac à sable de développement bloque le lancement du navigateur).

### V1.1 (2026-11-30 → 2026-12-02) — LIVRÉE en local, branche `v1.1`, aucun push

Neuf lots développés puis relus, un commit par lot : L1 `80d6b40` (modèle de données + Réglages), L2 `274fed1` (moteur : créneaux, durées par type, fin ouverte), L3 `29d24d0` (Accueil + tournées types), L4 `13f6952` (popup « Ajouter un point »), L5 `fc513ec` (écran Tournée prête avec créneaux), L6 `bae2fe7` (import/export Excel et CSV), L7 `403fa5d` (pause : écran, motif, Dynamic Island, pauses exclues des calculs), L8 `e898f56` (fin de tournée : récap avec Pauses, trajet domicile, export), L9 (finition : ce lot).

Finition L9 : version `1.1` dans Réglages › À propos ; cache `prime-v36` / `v36` aligné dans `public/index.php` et `public/sw.js` (`screens/failure.js`, `backup.js`, `state-demo.js` ajoutés au précache) ; correctif réel `loadTourType` qui transportait le créneau (`window`) ; feuille Navigation en lignes pleine largeur (`result-choice`, l'ancien `row-button` écrasait le texte en pastilles 44 px) ; nouveau test de parcours complet `tests/v11-journey.test.mjs` (48 contrôles verts) et test d'import CSV/XLSX `tests/v11-import.test.mjs` (fixtures dans `tests/fixtures/`) ; `tests/layout-responsive.test.mjs` réécrit pour le design Clarté V1.1 (170 assertions, 0 échec) ; `tests/v11-model.test.mjs` 40 contrôles verts ; suites PHP toutes vertes (PwaTest 110, TimeWindow 41, ImportExport 19) ; 22 captures 390 × 844 et 360 × 780 dans `docs/preuves/v1.1/` ; docs mises à jour (`SPEC-V1.1.md` copie du brief, `TESTS.md`, `JOURNAL.md`, `CHANGELOG.md`). Échecs restants : six suites V1.0 périmées (design et flux remplacés en V1.1), comportement vérifié **identique** sur le worktree base `1ba90ab` — détail dans `docs/TESTS.md`. Restent hors vérification locale : iPhone réel (recouvrements, safe-area), TomTom avec vraie clé, mise en ligne IONOS (décision client).

Étape précédente : reprise tour 2 — suivi

### Reprise tour 2 — suivi
- [x] T1 — Libellé « Échec » rouge lisible, test de contraste fidèle au DOM, version `prime-v26` / `v26` alignée (QA VALIDÉ).
- [x] T2 — Bloc « Prochain arrêt » unique et conforme §5.3 (QA VALIDÉ).
- [x] T3 — Titre « Tournée en cours » sur une ligne, panneau remonté après action (QA VALIDÉ).
- [x] T4 — Carte cadrée à l'entrée, marqueur visible (QA VALIDÉ).
- [x] T5 — Inset haut calculé depuis la capsule et la barre (QA VALIDÉ).
- [x] T6 — Historique du jour visible sous le calendrier, au-dessus du pied (QA VALIDÉ).
- [x] T7 — Tournée terminée : contenu au-dessus du pied (QA VALIDÉ).
- [x] T8 — Accueil : ligne Dépôt et bouton « Modifier » sans chevauchement (QA VALIDÉ).
- [x] T9 — Réglages et Tournée prête (titre, marge, « Sur place 1 h » dynamique) (QA VALIDÉ).
- [x] T10 — Test de parcours renforcé, capsule 3 jours et preuves (QA VALIDÉ).
- [x] T11 — Correctif iPhone PWA : pied réservé, CTA dépôt prioritaire/grisage, focus et « Annuler », sorties visibles, test WebKit de repro 390×844 / 375×667 (28 assertions, 0 échec), lot `prime-v28` / `v28` (QA VALIDÉ).
- [x] T12 — Urgent v29 : pied d'accueil espacé, feuille Ajouter sans focus auto ni décalage de page, `releaseSheet()`, clavier piloté par `visualViewport`, rendus protégés et diagnostic en capsule, URL Cloudflare renouvelée ; `prime-v29` / `v29` (appliqué, aucun test ni commit ; validation iPhone client en attente).

Étape actuelle : V1.0 livrée le 29/11/2026 sur `bigpickle/reprise` (lot constaté `prime-v35` / `v35` ; la consigne annonçait v34, écart signalé). Réorganisation avant le départ depuis l'écran Tournée optimisée : bouton « ⇅ Réorganiser », mode édition sur le même écran, glisser par la poignée ⠿, dépôts fixes, numéros mis à jour dans la liste et sur la carte, recalcul local des heures et distance via la matrice OSRM (`tour-reorder.js`), pastille « +X min · +Y km », Annuler / Enregistrer l'ordre, appel `optimize` avec `fixed_order` (`method: manual`), badge « Ordre personnalisé » et lien « Revenir à l'ordre optimisé ». Réorganisation pendant la tournée : arrêts faits/échecs/non visités et arrêt « Arrivé » verrouillés, seuls les arrêts restants sont déplaçables, départ depuis la position actuelle, retour au dépôt fixe, « En avance / En retard » toujours comparé à la prévision figée au départ. Notifications Dynamic Island en file rapide : 4 s seules, 1,4 s quand une autre attend, morphing dans la même capsule, pastille « +N », barre de progression, glisser vers le haut pour fermer, `prefers-reduced-motion` respecté. Version 1.0 dans Réglages › À propos ; cache `sw.js` + `index.php` en v35 (en-tête de `sw.js` encore annoté v32, périmé).

Étape précédente : reprise Arena sur `bigpickle/reprise`, créée depuis `origin/arena/dcf6da55-prime-logistics`. Lots 1 à 3 livrés : régressions de l'accueil corrigées (champ « Rechercher une adresse » avec caméra intégrée, pastille logo et barre verre, « Tout effacer » en bas de liste), dépendances d'environnement retirées, carte recadrée par `fitBounds` avec insets égaux à la hauteur visible du panneau, case « Départ » 24 h lisible, cartes A13 complètes, écrans Tournée en cours / Tournée prête / Ajouter / Fin / Historique alignés sur `docs/DESIGN-D-Clarte-iOS.md` (§5.1 à §5.9) et capsule d'installation masquée 3 jours. Tour 2 terminé : dix correctifs T1–T10 validés, lot aligné `prime-v27` / `v27`. Parcours Playwright durci (vrais `tap()`, aucun repli de page) : `196 assertion(s), 0 échec(s)`, test de capsule `14 assertion(s), 0 échec(s)`, 21 captures 390 × 844 et 360 × 780 dans `docs/preuves/bigpickle/` ; 26 suites (8 PHP + 18 Node) à 0 échec, API `20 assertion(s), 0 échec(s)`, `PwaTest` `109 assertions, 0 échec(s)`. Commit local effectué, aucun push ; restent la relecture visuelle des captures et la validation iPhone par le client (aucun outil de lecture d'image dans cet environnement), le trafic TomTom avec vraie clé et la mise en ligne sur accord. Aucune fusion dans `master`, aucun tag.

Historique : la branche `arena/dcf6da55-prime-logistics` (partagée de `master` en `56ba4ac`) avait poussé quatre commits — « Arena P0 — correctifs bloquants », « Arena P1 — conformité design Clarté iOS », « Arena P2 — Phase 11 » et « Arena — documentation et passation » — corrigeant les bloquants P0 (actions API `$buildRouting`, prévision figée au démarrage, carte en tournée, boutons d'action, Historique, fin de tournée, Réglages). Étape précédente : `recette-v0` a été fusionnée dans `master` (commit `56ba4ac`, fusion de la PR n°1) : Phase 10 « Tournée, trafic, prédiction, domicile » livrée, avec Phase 9 « Nominatim conforme ». Réglages actifs, départ pré-rempli, prédiction étape par étape, trafic TomTom avec repli OSRM et motifs de bascule, écrans Tournée prête / en cours / Échec / Fin, domicile et recalcul local sans réseau. Étape précédente : Phase 8 bis « D · Clarté iOS » terminée (commits `a15633e` puis `0f0e4cb` pour le correctif de cadrage Leaflet) — refonte visuelle sans phase 9 à 11, 423 assertions et 21 tests Node verts, preuves dans `docs/preuves/phase8bis/`. Étape précédente : V1.0.0 livrée (`073c80d`, tag annoté `v1.0.0`, `master` et `origin/master` poussés, suivi dans `b8c0202`) ; `recette-v0` conservée. Recette n°4 terminée (panneau bloqué corrigé en `prime-v16`) ; recette n°5 terminée sur `recette-v0` : six points signalés sur iPhone 14 Pro corrigés et documentés (commits `cc12d28`, `141a27b`, `271d157`, `d445cc7`, `092ac23`, `798b120`, `10bf996` + documentation). Causes retenues : recouvrement du bandeau visible par le pied/toast et `pointerup` WebKit sans `click` synthétique pour le panneau ; géométries `legs[].geometry` ignorées, statuts absents et `<path>` recréés pour le tracé. Correctifs : tracé par tronçon avec fondu 300 ms, panneau réduit réprojetable, boutons rouges blancs conformes, page sans défilement parasite, adresses en deux lignes et grille, service worker `prime-v17` / `v17`. 386 assertions vertes pour cette recette, détaillées dans `docs/TESTS.md`.
Terminé : fondations, design « Épure », trois écrans, géocodage Nominatim réel avec normalisation des arrondissements et secours simplifié, collage séquentiel, démo isolée en `dev`, optimisation OSRM + TSP, écran de tournée réel, nettoyage local des listes collées, IA Groq → Gemini → local avec contrôle anti-invention, actions `parse-addresses` et `summary` protégées, résumé non bloquant, PWA installable (manifest, icônes GD, service worker `prime-v15`, hors ligne, mise à jour proposée), marque Prime Logistics en quatre SVG avec rouge `#E5202E` et arrêts `#D11F2B`, chargeur noir 2 s minimum, animations sobres, actualisation/effacement contrôlés, QR local et guide d'installation multi-plateformes, relecture de code, accessibilité des dialogues, allègement de la première visite, configuration de production et `.htaccess`. Recette n°1 : centrage des panneaux corrigé sans `translateX(-50 %)`, logo complet dans l'en-tête, micro-animations et retour haptique avec respect de `prefers-reduced-motion`. Recette n°2 : page immobile et clavier isolé, géolocalisation sans persistance, panneau à trois crans. Extension V1 : cahier des charges et plan écrits ; Phase 9 livrée (autocomplétion Photon) ; Phase 10 livrée (modèle `Tour` immuable, écran terrain, navigation Waze/Plans/Google mémorisée, GPS au Démarrer, captures ponctuelles, annulation 5 s, Wake Lock, clôture archivée en IndexedDB et récapitulatif horodaté). Phase 11 livrée (calendrier lundi → dimanche, pastilles d’intensité, liste du jour, détail carte + chronologie + totaux, suppression confirmée, export/import JSON, migration unique non destructive, état vide). Recette n°5 : outils de preuve WebKit ajoutés en `devDependency` justifiée (`playwright` 1.65.1, WebKit 27.2), scripts `test:touch`, `test:webkit`, tests dédiés au panneau, aux contrastes, à la mise en page responsive et aux adresses.
Recette finale V1 navigateur : HTTPS par tunnel, import/calendrier/liste/détail/suppression de l'historique vérifiés, Lighthouse 100/100/100 (accessibilité, bonnes pratiques, SEO), 0 erreur console. Correctif livré : marge basse de 48 px dans les panneaux pour que le dernier bouton ne soit plus masqué par le pied ancré.
Action finale : commit unique « Phase 10 — Tournée, trafic, prédiction, domicile » sur `recette-v0`, puis arrêt immédiat. La validation physique sur téléphone reste réservée au client ; aucune nouvelle fusion ni nouveau tag ne doivent être faits pour cette recette. Décisions validées : GPS au Démarrer, import IndexedDB sans suppression, motif d'échec explicite et note facultative, navigation Waze si choisi sinon OS, aucune clé TomTom ni domicile dans les journaux. Remote `origin` = dépôt privé GitHub ; pour une nouvelle recette, relancer `tools\tunnel.bat` puis remettre la nouvelle URL dans `app.allowed_origins` **et** `app.public_url` de `config/config.php` (ignoré par Git, jamais affiché ni commité). Le tunnel est actuellement public sur `https://sight-tubes-dosage-archives.trycloudflare.com` (renouvelé le 2026-11-29) ; `app.env` reste `prod`, ce qui désactive le mode debug en recette publique (basculer temporairement en `dev` pour l'encart).

## Prochaine action

V1.1.2 livrée en local (branche `v1.1`). Restent : relancer les suites Playwright sous WebKit sur le poste (reprise faite sous Chromium), validation iPhone, puis report du lot D dans `v1.2` (commit séparé, cache `v39`, colonnes `lieux.nom`/`telephone`/`email`/`informations`, API et sync, `docs/RGPD.md`, contrôle M4f V12-HOME relancé).

Historique : V1.1 livrée en local (branche `v1.1`, commits L1 → L9, aucun push). Restent, sur accord de Hamdi : validation iPhone réelle, clés TomTom réelles, mise en ligne IONOS, nettoyage ou réécriture des six suites V1.0 périmées, puis V1.2 (MySQL, selon `docs/SCHEMA-MySQL.sql`).

## Décisions clés (ne pas remettre en cause sans raison)

- Racine du projet = `C:\laragon\www\prime-logistics` (document root Apache : `public/`).
- Environnement de référence : Apache/Laragon, hôte `prime-logistics.test` (config dans `C:\laragon\etc\apache2\sites-enabled\auto.prime-logistics.test.conf`). `php -S localhost:8000` reste un dépannage monofil.
- Clé CARTO acceptée côté navigateur (exception documentée) : elle doit être restreinte au domaine de l'appli dans l'espace CARTO.
- Aucune dépendance sauf Leaflet, hébergée localement en Phase 2 ; Geist auto-hébergée.
- `gemini-3.5-flash-lite` remplace `gemini-2.5-flash` (déprécié).
- `map.api_key` ajouté : sans clé, le front utilisera `tile.openstreetmap.org`.
- Limite 1 req/s **globale** pour Nominatim et OSRM, en plus du rate limit par IP ; `flock` dans `GlobalThrottle`, espacement front de 1 100 ms pour le collage.
- Nominatim : `countrycodes=fr,it`, `accept-language=fr`, `limit=3`, `addressdetails=1`, `bounded=0`, `viewbox` ~50 km autour du dépôt, cache 30 jours. Jamais d'autocomplétion.
- Photon : suggestions uniquement pendant la frappe, via le proxy `autocomplete`, cache 24 h, verrou `photon` distinct, quota 30/min/IP ; jamais appelé directement par le navigateur (CSP) et jamais mis en cache par le service worker.
- `ping` exempté du contrôle d'origine (health-check) ; toutes les autres actions protégées (`geocode` : 30 requêtes/min/IP en dev, `optimize` : 10/min/IP).
- Données factices uniquement en `dev` (`state-demo.js` importé dynamiquement) ; stockage séparé `:dev` / `:prod` ; CSP `script-src 'self'` sans `unsafe-inline`/`unsafe-eval`.
- Test mobile Wi-Fi : `php -S 0.0.0.0:8000 -t public`, URL `http://192.168.0.33:8000`, origines dev correspondantes autorisées.
- Durées toujours présentées « sans trafic en temps réel » ; ordre calculé par le TSP, jamais par l'IA.
- `optimizer.exact_max = 14` après mesure temps et mémoire : 229,82 ms et 8 Mo à 14 arrêts, sous 500 ms et 128 Mo ; au-delà, 10 départs plus proche voisin avec 2-opt / Or-opt alternés. Voir `docs/DECISIONS.md`.
- Deux appels OSRM espacés par le throttle global (table puis route) ; cellule `null` de la matrice → 422 `UNREACHABLE_ADDRESS` avec `details.stop_id` et `details.stop_label` pour surligner l'adresse.
- Contrat `optimize` : `order` = indices d'entrée, `sequence` = identifiants avec dépôt aux deux extrémités, `geometry` = tableau `[lng, lat]`, `legs` = un tronçon par déplacement avec `duration_s` et `distance_m`. Format exact dans `docs/ARCHITECTURE.md`.
- Toute modification du dépôt ou des adresses invalide immédiatement `state.tour` ; « Nouvelle tournée » efface la tournée après confirmation et conserve les adresses ; « Tout effacer » demande une confirmation distincte.
- Phase 6 : nettoyage **sur le téléphone puis côté serveur** avant tout appel IA ; aucun téléphone, e-mail, code d'accès ou nom ne quitte le téléphone. Journal `storage/logs/ai-outgoing.log` en `dev` uniquement, sans clé. Voir ADR-005.
- Phase 6 : Groq (`openai/gpt-oss-120b`, `json_object`, 0,1, `reasoning_effort: low`, 800 jetons) → Gemini (`responseMimeType: application/json`) → découpage local ; `AddressGuard` refuse tout nombre ou mot absent de la source nettoyée. L'IA ne décide jamais de l'ordre de passage, toujours calculé par le TSP.
- Phase 6 : `ai.enabled = false` supprime tout appel externe ; résumé demandé après l'affichage de la tournée, emplacement laissé masqué sans message en cas d'échec ; quota `rate_limit.ai = 10/min/IP` et OriginGuard sur les deux actions IA.
- Reconnaissance d'adresses : `Lyon 1…9`, `Paris 1…20` et `Marseille 1…16` sont convertis localement en code postal avant géocodage ; le code dérivé est accepté par `AddressGuard`. Un seul essai de secours avec requête simplifiée, espacé par le verrou global ; cache sous la requête normalisée. Voir ADR-006.
- Filtre de noms : seules les formes explicites `Mme/M./Mlle/Monsieur/Madame/chez X` sont retirées ; « Saint-Martin » et « Martin Luther King » passent intactes, côté téléphone et côté serveur.
- Phase 7 : service worker (désormais `prime-v6`), coquille précachée, `/api` jamais en cache, tuiles réseau d'abord plafonnées à 200, `offline.html` en secours ; toast « Nouvelle version disponible · Recharger », jamais de rechargement forcé pendant une tournée. Voir ADR-007.
- Phase 7 : dernière tournée persistée avec `depot`/`stops` dans `localStorage` (clés `:dev`/`:prod`) ; boutons Rechercher / Analyser / Planifier désactivés hors ligne avec explication.
- Marque définitive : quatre fichiers SVG dans `public/assets/brand/` (`prime-logo.svg` et `prime-logo-white.svg` avec « Logistics » intégré, `prime-icon.svg` et `prime-icon-maskable.svg`) ; anciens lockups supprimés et non référencés ; rouge `#E5202E` réservé au logo, arrêts `#D11F2B`, actions noires et plus aucun orange `#FF4F00` ; icônes PNG 16/32/180/192/512 et masquable régénérées. Aucun service d'images externe.
- Chargeur définitif : HTML/CSS immédiat (fond `#0A0A0A`, logo blanc 260 px max 80 % écran, ligne de même largeur, camionnette blanche dans les bords, pourcentage fixe centré en Geist 13 px tabulaire, crédit `#8A8A8A`), 2 s minimum, progression réelle, fondu de sortie 300 ms ; `prefers-reduced-motion` laisse la camionnette immobile au départ, seule la ligne avance et le pourcentage s'actualise ; `theme-color` noir pendant le chargeur puis blanc. Animations 150–350 ms en `transform`/`opacity`.
- Phase 7 bis : bouton « Actualiser l'application » : recharge conservant les données ou effacement total après confirmation, avec retours en capsule haute « Application à jour » / « Données effacées » ; `/api` reste hors cache et la mise à jour reste non forcée.
- Phase 7 bis : partage QR généré localement par `qrcode-generator` (MIT, licence fournie), `app.public_url` vide en dev avec avertissement de lien local, ouverture `?src=qr` affichant le guide ; capsule d'installation « Plus tard » 3 jours, masquage définitif en standalone, sans notifications push.
- Exception de dépendance unique `qrcode-generator` (un fichier, licence MIT, aucun appel réseau externe) ; `manifest.json` (fond noir) et `sw.js` `prime-v6` référencent la nouvelle marque et tous les modules, y compris `focus-trap.js` ; la démo n'est plus précachée.
- Phase 8 : piège de focus partagé pour les feuilles d'actions et les confirmations (Tab maintenu dans le dialogue, Échap, focus restitué), `:focus-visible` global et `aria-live="polite"` des toasts ; Lighthouse accessibilité / bonnes pratiques / SEO à 100.
- Phase 8 : première visite allégée (bibliothèque QR chargée à la demande), budget mesuré à environ 378 Ko hors tuiles et sous 500 Ko ; relecture du code mort, des doublons et des messages utilisateur (français utiles, codes techniques jamais affichés) ; Correction de l'effacement « Tout effacer » qui utilisait la clé `dev` en production.
- Phase 8 : production documentée (`config/config.example.php` commenté, `display_errors = Off`, origines exactes, `app.public_url`, User-Agent Nominatim avec contact réel, clé CARTO restreinte au domaine) et `public/.htaccess` (HTTPS, en-têtes, cache long, assets versionnés, `/api` en `no-store`, aucun accès aux dossiers internes).
- Recette n°1 : panneaux, feuilles, toasts, bandeaux et guide en `left: 0 / right: 0` avec animations verticales ou opacité seulement ; plus aucun `translateX(-50 %)` concurrent ; service worker `prime-v4`. Vérifié à 360, 393 et 430 px, après ouverture, fermeture et glissement.
- Recette n°1 : en-tête d'accueil réduit au logo complet `prime-logo.svg` dans une pastille blanche de 52 px (logo 38 px, marges 8 × 14 px, ombre conservée), `alt="Prime Logistics"`, sans texte doublé ; les trois boutons restent centrés sur la pastille.
- Recette n°1 : micro-animations centralisées dans `motion.js` (haptique 10 ms tolérant, ripple, classes d'appui), retours sur Actualiser (720° / 600 ms, fond rouge, feuille à la fin), Partager (rebond 4 px, fond noir), Recentrer (pulsation + glissement de carte), boutons (appui 0,96), `+` et croix (rotation 90°), Planifier (étincelle puis chargement), champs (bordure orange et libellé décalé), Rechercher (fondu), erreur (3 oscillations / 300 ms, bordure `#C2312B`), succès (coche + ligne) et onglets (indicateur glissant). `prefers-reduced-motion` ne garde que couleurs et opacités.
- Phase 7 : `app.allow_test_tunnels` n'autorise en dev que `https://*.trycloudflare.com` ; Android peut utiliser `chrome://flags/#unsafely-treat-insecure-origin-as-secure` avec `http://192.168.0.33:8000`. Outils de test uniquement, jamais dépendance de l'appli.
- Recette sur tunnel : `cloudflared` installé hors projet via winget ; `tools\tunnel.bat` relance le tunnel vers Apache avec `--http-host-header prime-logistics.test` (argument `fallback` pour `php -S`). L'URL `*.trycloudflare.com` change à chaque lancement : remettre la nouvelle valeur dans `app.allowed_origins` **et** `app.public_url` de `config/config.php` (fichier ignoré par Git) avant de rendre le lien au client. `app.env = 'prod'`, `allow_test_tunnels = false`, `display_errors = Off` (`public/.user.ini` et gestionnaire d'erreurs). Le tunnel est public : l'arrêter après la recette.
- Recette n°2 point 1 : `html`/`body` en `overflow: hidden` et `overscroll-behavior: none`, hauteurs `100dvh` avec repli `100vh`, champs à 16 px minimum sans `user-scalable=no`, `interactive-widget=resizes-content`. Le module `ui/keyboard.js` fait défiler le panneau qui contient le champ actif, jamais la page.
- Recette n°2 point 2 : géolocalisation demandée une seule fois après le chargeur, uniquement en HTTPS ; `enableHighAccuracy`, `timeout` 10 s, `maximumAge` 60 s. Position gardée en mémoire, jamais enregistrée ni envoyée seule au serveur ; `watchPosition` arrêté sur `visibilitychange → hidden` et repris au retour ; refus mémorisé et toast discret une seule fois.
- Recette n°2 point 2 : marqueur bleu `#2563EB` cerclé de blanc avec pulsation douce et cercle de précision transparent sur un calque Leaflet dédié ; bouton « Recentrer » : 1er appui sur la position (zoom 14), 2e appui rapide sur dépôt + adresses.
- Recette n°2 point 2 : bouton « Utiliser ma position » dans le dépôt, géocodage inverse via action `reverse-geocode` (même cache, même verrou global 1 req/s, OriginGuard + RateLimiter 20/min/IP). Sans dépôt, la position sert de biais `viewbox` à Nominatim. `Permissions-Policy` autorise `geolocation=(self)` ; service worker `prime-v6`. Voir ADR-013.
- Recette n°2 point 3 : le panneau bas reste à hauteur fixe 90 % et se déplace uniquement par `translateY` (`--sheet-offset` avec repli `vh`) ; trois crans 25 / 50 / 90 %, défaut 50 % au lancement et à chaque retour accueil. Aucun état applicatif n'est modifié par le geste, pour éviter une reconstruction du DOM.
- Recette n°2 point 3 : `ui/sheet.js` gère Pointer Events depuis la poignée et l'en-tête, aimantation au cran le plus proche, geste rapide, flèches haut/bas, `aria-expanded` et `prefers-reduced-motion`. La capture de pointeur n'est posée qu'après 6 px de mouvement pour ne pas voler le `click` de la poignée.
- Recette n°2 point 3 : le pied du panneau est ancré au viewport par une transform compensée, donc « Planifier ma tournée » reste visible dans les trois crans ; la liste défile seule, sauf si elle est déjà en haut et qu'on tire vers le bas.
- Recette n°2 point 3 : `mapInsets()` mesure le chevauchement réel carte/panneau et `refreshMapInsets()` recadre à chaque changement de cran. Le focus dans un champ agrandit le panneau puis restaure le cran précédent. Service worker `prime-v6`.
- Extension V1 : numérotation corrigée, Phase 9 = Autocomplétion, Phase 10 = Mode tournée, Phase 11 = Historique et calendrier ; la Phase 8 « Finitions » reste livrée sous `ad530c6`.
- Extension V1 : Photon pendant la frappe derrière un proxy PHP avec cache et throttle, Nominatim conservé pour le géocodage final ; Geoapify écarté, pas de clé supplémentaire.
- Extension V1 : historique en IndexedDB avec `navigator.storage.persist()`, `localStorage` réservé aux réglages et à la saisie en cours ; export/import JSON comme seule sauvegarde hors téléphone.
- Extension V1 (validé) : la permission GPS est demandée au premier « Démarrer », pas au chargement ; aucun `watchPosition` n'est activé, la capture au clic reste non bloquante si refus.
- Extension V1 (validé) : migration unique de la dernière tournée `localStorage` vers IndexedDB sans supprimer la clé source ; marqueur d'import pour éviter les doublons.
- Extension V1 (validé) : « Échec / Absent » fait partie du MVP Phase 10, avec cinq motifs explicites (note facultative) et annulation possible dans la feuille puis dans le toast 5 s.
- Extension V1 (validé) : navigation par défaut Waze si choisi explicitement, sinon Plans sur iPhone et Google Maps sur Android ; réglage mémorisé localement.
- Recette n°3 point 7 : le premier « Y aller » ouvre toujours la feuille de choix ; `launchNavigation(stop.id)` est appelé sans `chooserShown: true`, et `tests/PwaTest.php` interdit le drapeau. En cas de position refusée, l'action est enregistrée avec `arrivedPos: null` et un toast l'indique, sans bloquer la tournée.
- Recette n°4 : `canonicalKey()` doit construire `new URL(raw, self.location.href)` ; sans base, le précache du service worker échoue et l'activation qui purge les anciens caches n'a jamais lieu. L'hypothèse retenue reste le mélange de versions par le service worker, pas un simple calcul `dvh` ni un blocage tactile isolé. Le panneau ne dépend plus de `dvh` : `ui/sheet.js` écrit `--sheet-height` et `--sheet-hidden-offset` en pixels depuis `visualViewport.height` (repli `innerHeight`), avec un seul recalcul par image et une garde-fou sur les resize sans changement de hauteur. Le geste est relâché sur `pointerup`, `pointercancel` et `lostpointercapture` ; `touch-action: none` reste limité à la poignée et à l'en-tête. `?debug=1` est chargé seulement si `data-env="dev"`.
- Recette n°5 : le tracé réutilise `legs[].geometry` tel que produit par `OptimizationService.php` (tableau `[lng, lat]`) avec repli GeoJSON pour les anciennes sauvegardes et la démo ; les polylignes Leaflet sont conservées et modifiées par `setStyle()` pour un fondu réel de 300 ms, sans nouvel appel OSRM (ADR-018). Le cran réduit ne masque pas seulement la liste : pied compact, toast non interactif et agrandissement au `pointerup` de l'en-tête ou au glissement vers le haut. Page fixe en `position: fixed`, `scrollIntoView` remplacé par `scrollWithin()` borné au conteneur, dégradé uniquement sur la liste. Les libellés d'adresse sont plafonnés à deux lignes avec `title` complet. Toute modification du lot CSS/JS doit aligner ensemble `public/index.php`, `public/sw.js`, `README.md`, `tests/PwaTest.php`, le repli de `app.js` et la sonde `touch-sheet.test.mjs` ; la version courante est `prime-v26` / `v26` depuis la reprise tour 2.
- Phase 8 bis : la direction « D · Clarté iOS » remplace les décisions purement visuelles des recettes précédentes, avec les arbitrages A1–A14 pour arbitrage : actions noires, arrêts rouges `#D11F2B`, logo `#E5202E`, position GPS bleu iOS `#007AFF` ; panneau 70 % par défaut et cran réduit 200–236 px avec aimantation 420 ms ; notifications exclusivement dans la capsule haute, plus aucun toast bas ; chiffres sur une ligne avec `ui/stats.js` (valeur 13–20 px, libellé 12 px) ; carte noir/blanc avec halos, tracés 5/7 px et reste pointillé ; meta iOS `black-translucent`, `display: standalone`. L'ancienne « Phase 9 » (autocomplétion Photon) est le socle de la Phase 9 actuelle ; aucune phase 10/11.
- Phase 9 (arbitrages du message client) : IGN interrogé sans clé, avec clé facultative en configuration et repli propre sur Photon ; la recherche combine IGN `address,poi` et Photon en un seul lot `curl_multi`, déduplication à moins de 50 m et cache par zone. Le carnet IndexedDB (`places`, `tours`, `learning`) garde 500 lieux maximum hors favoris, avec repli mémoire et `navigator.storage.persist()`. L'écran Ajouter montre 3 lieux connus puis 5 résultats réseau (A3), garde le texte tapé en gras, calcule la distance au dépôt, accepte le collage de coordonnées ou de lien Google Maps et un appui long sur la carte, sans second géocodage au choix. Le scan Gemini reste côté serveur, image maximale 2 Mo réduite à 1600 px / JPEG 0,8, quota 10/min/IP, aucune photo stockée ni journalisée ; sans clé, la réponse est `found: false` sans appel externe. Les notifications de lecture et d'erreur passent par la capsule haute A2 ; le bouton caméra mesure 44 px.
- Correctifs Phase 9 (acceptation) : abréviations multi-mots, alias de villes italiennes/françaises et 21 lieux de référence vérifiés ; deux variantes maximum par lot, classement par pertinence avec pénalité des mots distinctifs manquants, POI IGN sans `label`, cache `search:v3:`. Le glisser gauche supprime (annulation 5 s), le glisser droite épingle/désépingle, avec menu `⋯` et appui long en alternative accessible. Nominatim n'est appelé qu'en dernier recours pour une adresse italienne explicite avec numéro, jamais pour une frappe partielle. Un seul commit local `Phase 9 — correctifs recherche`, sans Phase 10, fusion, tag ni push.
- Correctif Nominatim conforme : Photon était disponible, mais `AddressSearchService` construisait la racine du site au lieu de `/api/` ; URL centralisée et corrigée, bbox Parma ajoutée. Nominatim est retiré de la frappe et déplacé dans `ExplicitAddressResolver`, appelé uniquement par `resolve_address` après Entrée ou « Utiliser », Photon d'abord, throttle 1 req/s, UA identifié, cache 30 jours, quota 20/min/IP. Le lot passe à `prime-v21` / `v21` ; commit séparé `Phase 9 — Nominatim conforme` avant la Phase 10.
- Phase 10 : `traffic.provider` vaut `tomtom` ou `none`, la clé reste dans `config/config.php` (jamais lue dans les compte rendus ni envoyée au navigateur) et `monthly_quota = 18000`. `TrafficQuota` bascule à 90 % d'usage ; au-delà de 70 % ou de 20 arrêts, les trois ordres sont évalués avec OSRM × coefficients et TomTom n'est appelé que pour l'ordre retenu. `traffic.reason` vaut `disabled`, `quota` ou `error` ; sans trafic, l'interface affiche « Estimation sans trafic en direct ». Le cache est indexé par trajet, tranche de 15 minutes et jour de semaine.
- Phase 10 : la fin prévue est calculée étape par étape à l'heure réelle de chaque tronçon, avec durée d'arrêt apprise du lieu (≥ 3 passages) puis du livreur (≥ 10 arrêts) puis le réglage à 20 min. La fourchette affichée vaut au plus ±10 % de la durée prévue, plancher 10 minutes. Le recalcul après action est entièrement local ; « Recalculer avec le trafic » ne réordonne que les arrêts non livrés et seulement si une position est disponible. À la clôture, les arrêts non livrés deviennent `skipped` et le retour au domicile est calculé par l'action `route` côté serveur, sans journaliser le domicile.

## Conventions du projet

- PHP : `declare(strict_types=1)`, espace de noms `PrimeLogistics\`, autoload maison, types partout, commentaires en français.
- JS : modules ES, noms en anglais, `textContent` uniquement pour les données externes.
- Un fichier écrit à la fois, vérifié par `php -l` ou exécution.
- Documentation et journal dans `docs/`.

## Carte des fichiers importants

- `src/bootstrap.php` — autoload, config, gestion d'erreurs.
- `src/Config.php` — accès dot-notation à `config/config.php` (ignoré par Git).
- `public/api/index.php` — routeur JSON unique ; actions `geocode`, `reverse-geocode`, `optimize`, `predict`, `route`, `parse-addresses`, `summary`, `search_addresses`, `resolve_address` et `scan_address` protégées.
- `src/Http/Response.php` — format JSON + CSP.
- `src/Security/` — OriginGuard, RateLimiter, Validator.
- `src/Support/` — FileCache, HttpClient, HttpMultiClient, Abbreviations, Logger, ErrorHandler, GlobalThrottle.
- `src/Services/AddressSearchService.php` — deux variantes IGN + Photon fusionnées, score de pertinence, déduplication < 50 m, cache `search:v3:` et URL Photon `/api/` partagée.
- `src/Services/ExplicitAddressResolver.php` — validation explicite : Photon puis Nominatim en secours seulement, throttle 1 req/s, UA identifié et cache.
- `src/Services/{GeminiVisionClient,AddressScanService}.php` — lecture d'étiquette en mémoire, validation JSON stricte et filtre de données personnelles.
- `config/abbreviations.php`, `scripts/generate-abbreviations.php`, `public/assets/js/abbreviations.js` — table partagée PHP/JS des abréviations et alias de villes.
- `config/landmarks.php`, `src/Support/Landmarks.php` — 21 lieux de référence vérifiés (CDG, Orly, gares) servis en tête avec icône POI.
- `scripts/verify-search-live.php` — contrôle en direct des huit cas d'acceptation sur l'API locale.
- `public/assets/js/storage.js` — carnet IndexedDB (`places`, `tours`, `learning`), repli mémoire, favoris, collage de coordonnées/lien Maps et persistance.
- `public/assets/js/autocomplete.js` — combobox carnet local puis réseau, A3, clavier, annulation des requêtes et gestes sur les lieux connus (supprimer/épingler, menu, appui long).
- `public/assets/js/ui/scan.js`, `public/assets/js/screens/add.js` — capture caméra réduite et écran Ajouter avec carte vérifiable.
- `public/assets/js/screens/settings.js` — gestion active du carnet « Lieux connus ».
- `src/Services/NominatimClient.php` — géocodage réel, normalisation arrondissements, secours simplifié unique, biais dépôt/position, géocodage inverse, cache.
- `public/assets/js/geo.js` — cycle de vie GPS, visibilité, refus mémorisé, position en mémoire et biais de recherche.
- `src/Services/ArrondissementNormalizer.php` — conversion certaine Lyon/Paris/Marseille et codes postaux dérivés.
- `src/Services/AddressQuerySimplifier.php` — requête de secours rue + code postal ou rue + ville.
- `src/Support/HttpClientInterface.php` — transport HTTP injectable pour tester le géocodage sans réseau.
- `src/Services/OsrmClient.php` — matrice et tracé, throttle global, validation des réponses.
- `src/Services/TspSolver.php` — Held-Karp (≤ 14) et heuristique multi-départs avec 2-opt / Or-opt.
- `src/Services/OptimizationService.php` — orchestration, séquence dépôt en premier/dernier, tronçons, arbitrage des trois ordres sur `endAt` et renvoi de `eta`, `traffic`, `prediction`.
- `src/Services/{TrafficQuota,TomTomClient,TrafficUnavailableException}.php` — quota mensuel, bascule et client trafic côté serveur uniquement.
- `src/Services/Prediction/{LegTimer,PredictionService}.php` — durées trafic puis OSRM × coefficients, cache et prédiction étape par étape.
- `public/assets/js/core/{prediction,learning}.js` — recalcul local sans réseau et apprentissage des durées sur le téléphone.
- `src/Services/{TextSanitizer,LocalAddressSplitter,AddressGuard,AiProvider,GroqClient,GeminiClient,AiService,AiServiceFactory}.php` — IA facultative, confidentialité et anti-invention.
- `src/Support/AiRequestJournal.php` — trace du texte sortant en `dev`, sans clé.
- `public/assets/js/ai-sanitize.js` — nettoyage sur le téléphone avant l'appel à notre API.
- `tests/TspSolverTest.php` — cas limites, matrice nulle, mesures temps/mémoire et écart qualité.
- `tests/AiServiceTest.php` — 18 assertions : confidentialité, secours Groq/Gemini/local, anti-invention, résumé.
- `tests/AddressRecognitionTest.php` — 32 assertions : arrondissements, secours, filtre de noms, garde anti-invention, géocodage inverse.
- `tests/PwaTest.php` — 109 assertions : manifest, icônes, marque, chargeur noir, logo d'en-tête, modules précachés, QR différé, service worker `prime-v21`, recherche, carnet, scan, absence de centrage par `transform`, panneaux pleine largeur, haptique, animations, mouvement réduit, origines tunnel, autocomplétion, géolocalisation au Démarrer, reverse-geocode, panneau à deux crans, tournée en cours, récapitulatif, historique, calendrier, recadrage, boutons contrastés, tracé, mise en page des adresses, capsule, stats, Réglages, jetons et meta Clarté iOS.
- `tests/SearchScanTest.php` — 34 assertions : scénarios en fixtures Orly/CDG/Parme/Lyon, deux variantes par lot, cache, repli, aucune Nominatim pendant la frappe, résolution explicite avec UA et cache, abréviations, scan sans fuite de photo.
- `tests/explicit-geocode.test.mjs` — 6 assertions WebKit : aucune requête finale pendant la frappe, une seule après Entrée et une après « Utiliser ».
- `tests/place-book.test.mjs`, `tests/add-phase9.test.mjs`, `tests/known-place-swipe.test.mjs` — 8 tests du carnet, 13 contrôles WebKit 360/390 px de l'écran Ajouter et 15 assertions sur les gestes du carnet.
- `tests/live-tour.test.mjs` — 8 tests Node natifs : contrat `Tour`, transitions, note obligatoire, totaux sans compteur, restauration et distance.
- `tests/history.test.mjs` — 6 tests Node natifs : export/import JSON, jour local, grille lundi → dimanche, libellé français, tri des tournées et migration non destructive.
- `public/assets/js/ui/sheet.js` — contrôleur du panneau bas : deux crans (70 % / 200–236 px), Pointer Events, aimantation, clavier, accessibilité et retour du clavier.
- `public/assets/js/tour-model.js` — adaptation du contrat API au modèle de l'écran de tournée.
- `public/assets/js/screens/tour.js` — résumé, étapes, formats français, confirmation et états.
- `public/index.php` — coquille des trois écrans, chargeur immédiat, marque, apple-touch-icon, manifest, `data-public-url`, config du fond de carte injectée par `data-*`, démo conditionnelle.
- `public/manifest.json`, `public/offline.html`, `public/sw.js`, `public/assets/js/pwa.js` — installation, secours hors ligne, cache `prime-v35` (modules `abbreviations.js`, `ui/scan.js`, `core/learning.js` et `core/prediction.js` précachés), mises à jour et nettoyage contrôlés.
- `public/assets/brand/` — quatre fichiers SVG de marque officielle ; `scripts/generate-icons.php` — déclinaisons PNG versionnées (GD).
- `public/assets/js/ui/focus-trap.js` — piège de focus et restitution pour `action-sheet.js` et `dialog.js`.
- `public/.htaccess`, `config/config.example.php` — durcissement et configuration de production.
- `public/assets/js/app.js` — orchestration, carte et import conditionnel de la démo.
- `public/assets/js/state-demo.js` — jeux de données factices, chargés uniquement en `dev`.
- `public/assets/js/screens/add.js` — recherche réelle, choix des résultats, collage séquentiel.
- `public/assets/css/tokens.css` — jetons « Clarté iOS » (source de vérité visuelle).
- `public/assets/js/tour-reorder.js`, `public/assets/js/ui/reorder-list.js` — réorganisation manuelle : ordre figé, poignée ⠿, dépôts fixes, recalcul local heures/distance via la matrice OSRM et pastille « +X min · +Y km ».
- `public/assets/css/clarte.css`, `public/assets/js/ui/clarte.js` — habilillage Clarté / file rapide des notifications Dynamic Island.
- `tests/reorder-island.test.mjs` — 34 vérifications de la réorganisation et de la file de notifications.
- `docs/CAHIER_DES_CHARGES.md`, `docs/DESIGN.md`, `docs/PLAN.md`, `docs/JOURNAL.md`, `docs/TESTS.md`, `docs/REORGANISER-Tournee-et-Notifications.md`.

## Points d'attention / bugs connus

- Serveur PHP intégré Windows monofil : un appel IA long bloque les autres requêtes en dev.
- CARTO raster exige une clé depuis le 25/09/2026 ; sans clé, `map.api_key` vide active automatiquement les tuiles OSM, sans filigrane.
- Nominatim : interdiction du suivi de véhicules et des données personnelles ; rester sur de la planification.
- `storage/cache/` doit rester accessible en écriture (cache géocode, quota, verrou global) ; les fichiers générés sont ignorés par Git.
- Depuis la recette n°4, le HTML est servi en `network-first` et les CSS/JS sont chargés avec un `?v=` unique aligné sur `ASSET_VERSION` dans `public/sw.js` : toute modification doit faire passer ensemble la constante HTML, `VERSION`/`ASSET_VERSION` du service worker, `README.md` et `tests/PwaTest.php`. Les anciens caches sont supprimés à l'activation ; en production, la capsule propose la mise à jour sans rechargement forcé.

## Limites assumées de la V0

- PHP natif et JS natif, aucune base de données, aucune session serveur ni tournée côté serveur : tout vit dans le `localStorage` du téléphone. Une tournée n'est donc ni partageable entre appareils ni restaurable après effacement du stockage local.
- Géocodage et routage dépendent de services publics (Nominatim, OSRM) à 1 req/s global ; CARTO nécessite une clé publique restreinte au domaine, sinon repli OSM. Le trafic en temps réel reste facultatif : sans clé TomTom, avec quota épuisé ou en cas d'erreur, les durées annoncées sont des estimations OSRM × coefficients horaires.
- Le solveur est exact jusqu'à 14 arrêts, heuristique au-delà : la longueur maximale de 25 arrêts est un choix de V0, pas une garantie d'optimalité.
- L'IA est facultative et non bloquante ; elle ne décide jamais de l'ordre de passage et ses réponses sont filtrées contre l'invention. Sans clé, le découpage local reste fonctionnel.
- Le partage par QR code diffuse l'URL installable : en l'absence de `app.public_url`, un avertissement signale un lien utilisable uniquement sur le réseau local. Aucune donnée de tournée n'est incluse dans le QR code.
- L'installation PWA nécessite HTTPS (sauf `localhost` en dev). Le score de performance mobile n'a pas pu être mesuré avec Lighthouse dans cet environnement : seul le budget de transfert (≈ 378 Ko hors tuiles, sous 500 Ko) et les temps de chargement ont été relevés.

## Idées pour la V1 (non implémentées)

- Comptes et synchronisation serveur des tournées, avec base de données et authentification, pour retrouver une tournée sur un autre téléphone.
- Fournisseur de routage dédié ou autohébergé avec créneaux et trafic en temps réel.
- Gestion de flotte, suivi de véhicules et affectation de tournées à plusieurs livreurs (hors périmètre de la politique Nominatim actuelle).
- Modèles réutilisables et export PDF/CSV (l'historique JSON local est cadré en extension V1, pas encore implémenté).
- Traduction et second pays, avec géocodage et fuseaux horaires adaptés.

## En attente (client ou utilisateur)

- Restreindre la clé CARTO au domaine de production dans l'espace CARTO (jamais affichée dans le code) ; sans clé, fond OSM de repli vérifié.
- Renseigner `app.public_url` en production pour que le QR code donne une URL HTTPS installable.
- Renseigner un User-Agent Nominatim avec une adresse de contact réelle et remplacer l'instance OSRM publique pour un usage soutenu.
- Validation client sur téléphone réel (iOS 27.2.1, application installée) de la Phase 8 bis : panneau 70 % / réduit, capsule, chiffres sur une ligne, carte, Réglages et contrastes ; puis mise en ligne décidée par le client. Commit unique « Phase 8 bis — Design Clarté iOS » sur `recette-v0`, sans fusion ni tag.
- Correctifs Phase 9 : validation sur iPhone des huit cas du tableau `docs/TESTS.md` et du glisser supprimer/épingler avec annulation (commit `abbf8e3` livré).
- Phase 10 : validation sur iPhone des écrans Tournée prête / en cours / Échec / Fin, de la prédiction, du trafic et du retour domicile, puis mise en ligne décidée par le client. Aucune phase 11, fusion ni tag avant cet accord.
