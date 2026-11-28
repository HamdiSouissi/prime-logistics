# Plan de développement — Prime Logistics V0

Chaque phase se termine par un compte rendu et une attente de feu vert.

- [x] **Phase 1 — Fondations** : arborescence, `bootstrap.php`, `Config`, API `ping`, réponses JSON, erreurs centralisées, en-têtes de sécurité, `.gitignore`, README.
  - Test : `php -S localhost:8000 -t public`, `/api/?action=ping`, action inconnue.
- [x] **Phase 2 — Design system et coquille** : `tokens.css`, `base.css`, `components.css`, `screens.css`, `index.php`, navigation factice, Leaflet local, fond CARTO ou repli OSM, états vide/chargement/erreur/hors ligne.
- [x] **Phase 3 — Géocodage et adresses** : `NominatimClient`, `GlobalThrottle`, action `geocode` (cache 30 jours + 1 req/s global), recherche réelle et choisie, collage séquentiel, dépôt biaisé, ajout/suppression avec annulation, marqueurs, `localStorage`, démo isolée en `dev`.
- [x] **Phase 4 — Moteur d'optimisation** : `RoutingProvider`, `OsrmClient` (throttle global), `TspSolver` (exact ≤ 12, heuristique au-delà), `OptimizationService`, action `optimize`, `tests/TspSolverTest.php`, bouton branché en console seulement.
- [x] **Phase 5 — Écran de tournée** : Or-opt et multi-départs, exact ≤ 14, tronçons dans la réponse, tracé halo + orange, renumérotation, totaux, étapes, mention sans trafic, ajustement de vue, chargement/erreurs, invalidation et confirmation.
- [x] **Phase 6 — IA** : nettoyage local et serveur, `AiService`, Groq → Gemini → local, contrôle anti-invention, actions protégées `parse-addresses` et `summary`, source affichée, résumé non bloquant après la tournée.
- [x] **Phase 7 — PWA** : manifest, icônes GD, service worker (version `prime-v1`), `offline.html`, installation Android/iOS, mise à jour proposée, dernière tournée hors ligne, zones sûres iOS.
- [x] **Phase 7 bis — Marque et partage** : six SVG officiels, PNG régénérés, loader 2 s minimum, animations sobres, actualisation/effacement contrôlés, QR local et guide d'installation, service worker `prime-v2`, commit `Phase 7 bis` (marque ensuite remplacée en Phase 8).
- [x] **Phase 8 — Finitions** : nouveaux logos et rouge `#FC1723`, chargeur noir, `prime-v3`, relecture du code, accessibilité des dialogues, budget < 500 Ko, configuration et `.htaccess` de production, README final.
- [x] **Recette n°1 — point 1** : panneaux pleins largeur sans centrage par `transform`, animations verticales seulement, `prime-v4`, contrôle des 360 / 393 / 430 px.
- [x] **Recette n°1 — point 2** : logo complet dans la pastille d'accueil (52 px, logo 38 px, marges 8 × 14 px), sans texte doublé, boutons centrés.
- [x] **Recette n°1 — point 3** : micro-animations de toutes les interactions, haptique facultatif, mouvement réduit sans transformation.
- [x] **Recette n°2 — point 1** : défilement mobile et clavier sans mouvement de page, champs à 16 px, `100dvh` avec repli, `prime-v4`.
- [x] **Recette n°2 — point 2** : géolocalisation au premier affichage, marqueur bleu et cercle de précision, recentrage à deux appuis, dépôt par position et `reverse-geocode`, biais `viewbox`, `prime-v5`.
- [x] **Recette n°2 — point 3** : panneau bas à trois crans (25 / 50 / 90 %), glissement au doigt et aimantation, bouton principal toujours ancré, carte recadrée, clavier et mouvement réduit, accueil et tournée, `prime-v6`.
- [x] **Recette finale V1** (2026-11-28) : HTTPS par tunnel, parcours historique complet au navigateur, bouton d'accueil rendu cliquable sous le pied ancré, marge basse des panneaux, `prime-v12`, Lighthouse 100/100/100 (accessibilité, bonnes pratiques, SEO), 0 erreur console. Validation physique iPhone PWA / Android Chrome à confirmer par le client.

## Extension V1 — cadrage validé et implémentée

Numérotation retenue : Phase 9 = Autocomplétion, Phase 10 = Mode tournée, Phase 11 = Historique et calendrier. Le cahier des charges détaillé est dans `docs/CAHIER_DES_CHARGES.md`, section « Extension V1 ».

- [x] **Phase 9 — Autocomplétion Photon** (2026-11-28) : action `autocomplete` derrière le proxy PHP, User-Agent identifié, cache fichier normalisé + zone, throttle, `OriginGuard`, limite 5 résultats, biais `lat`/`lon` du dépôt. Côté JS : 3 caractères, debounce 300 ms, `AbortController`, `listbox` flèches/Entrée/Échap, états recherche / aucun résultat / indisponible. Choix d'une suggestion sans second géocodage ; saisie libre conservée avec Nominatim final.
  - Fichiers : `src/Services/PhotonClient.php`, `public/api/index.php`, `src/Security/*`, `public/assets/js/autocomplete.js`, `public/assets/js/screens/add.js`, `public/assets/css/*`, `tests/AutocompleteTest.php`, `public/sw.js`.
  - Test : cache et throttle sans réseau, 400/403/429, annulation de requête, accessibilité clavier, états vides et erreur, 0 erreur console.
  - Validation : 5 suggestions max, bon libellé + code postal/ville, biais dépôt, pas de géocodage après choix.
- [x] **Phase 10.0 — Modèle `Tour` et persistance** (2026-11-28) : format complet `Tour` / `Pos`, horodatages ISO, durées recalculées depuis les horodatages, sauvegarde après chaque action, reprise d'une tournée `in_progress` au lancement.
  - Fichiers : `public/assets/js/tour-execution.js`, `public/assets/js/tour-store.js`, `public/assets/js/state.js`, `public/assets/js/app.js`, `tests/TourStoreTest.php`.
  - Test : sérialisation/désérialisation, reprise après rechargement, aucune durée issue d'un `setInterval`, migration de l'ancienne dernière tournée sans suppression.
  - Validation : tournée interrompue puis reprise au bon stop, données intactes.
- [x] **Phase 10.1 — Écran « Tournée en cours »** (2026-11-28) : en-tête progression `x / n` et temps écoulé, carte « Prochaine livraison », gros boutons au pouce, liste compacte des suivantes, livrées repliées, retour dépôt en dernière étape.
  - Fichiers : `public/assets/js/screens/live.js`, `public/assets/js/{app,map,state}.js`, `public/index.php`, `public/assets/css/screens.css`, `tests/PwaTest.php`.
  - Test : écran présent, panneau `live-sheet`, ordre des étapes, cibles ≥ 44 px, 0 erreur console ; rendu à 360 / 393 / 430 px à valider en recette mobile.
  - Validation : parcours lisible d'une seule main, page immobile, fonctionne avec le panneau à trois crans.
- [x] **Phase 10.2 — Actions terrain et navigation** (2026-11-28) : réglage Waze / Plans / Google Maps mémorisé, liens par coordonnées, `en_route` + `navLaunchedAt` sauvegardés avant ouverture, capture `arrivedAt`/`arrivedPos` avec alerte douce > 300 m, `doneAt` et `serviceS`, `failed` + note, annulation 5 s, Wake Lock facultatif.
  - Fichiers : `public/assets/js/live-actions.js`, `public/assets/js/geo.js`, `public/assets/js/storage.js`, `public/assets/js/ui/{action-sheet,toast}.js`, `tests/live-tour.test.mjs`, `tests/PwaTest.php`.
  - Test : URL des trois fournisseurs, ordre sauvegarde → ouverture, horodatages cohérents, annulation, refus GPS non bloquant, reduced motion.
  - Validation : « Arrivé » puis « Terminé » donne un `serviceS` exact ; « Échec » conserve la note ; annulation restaure l'état précédent.
- [x] **Phase 10.3 — Clôture et récapitulatif** (2026-11-28) : « Terminer la tournée » disponible à tout moment avec confirmation si des points restent `pending`, capture `endedAt`/`endPos`, totaux réel / sur place / conduite / livrées / échecs / réel vs OSRM, archivage IndexedDB puis écran récapitulatif avec `status = 'completed'`.
  - Fichiers : `public/assets/js/screens/summary.js`, `public/assets/js/history-store.js`, `public/assets/js/live-actions.js`, `public/index.php`, `public/assets/css/screens.css`, `tests/history.test.mjs`, `tests/PwaTest.php`.
  - Test : confirmation, calculs à partir des horodatages, comparaison avec `plan.durationS`, écran vide et écran rempli, import JSON valide/invalide, grille lundi → dimanche.
  - Validation : récapitulatif archivé et tournée retirée de « en cours ».
- [x] **Phase 11 — Historique et calendrier** (2026-11-28) : module IndexedDB natif, `navigator.storage.persist()`, vue mois lundi → dimanche en français, pastilles d'intensité, liste du jour, détail carte ordonnée + chronologie + totaux, suppression confirmée, export/import JSON, état vide et migration unique depuis `localStorage` sans supprimer la clé source.
  - Fichiers : `public/assets/js/history-actions.js`, `public/assets/js/screens/history.js`, `public/assets/js/history-store.js`, `public/assets/js/map.js`, `public/assets/js/app.js`, `public/index.php`, `public/assets/css/screens.css`, `public/sw.js`, `tests/history.test.mjs`, `tests/PwaTest.php`.
  - Test : grille 42 cases lundi en premier, pastilles 1/2/3+, détail avec carte et chronologie, suppression confirmée, export/import JSON, migration marquée non destructive, service worker `prime-v12`.
  - Validation : accès depuis l'accueil et le récapitulatif, aucune donnée envoyée au serveur.
  - Fichiers : `public/assets/js/history-store.js`, `public/assets/js/screens/history.js`, `public/index.php`, `public/assets/css/screens.css`, `tests/HistoryTest.php`, `public/sw.js`.
  - Test : CRUD IndexedDB sans réseau, import d'un JSON valide et invalide, suppression confirmée, calendrier français, détail d'une tournée, 0 erreur console.
  - Validation : tournée clôturée retrouvée dans le mois, détail correct, export puis import sur un stockage vierge.

**Estimation chef de projet :** Phase 9 : 2–3 j ; Phase 10 : 4–6 j ; Phase 11 : 3–4 j. Total probable 10 j, avec marge 25 % ≈ 12,5 j. Chemin critique : Phase 10.0, car le format `Tour` conditionne la reprise et l'historique. Risques principaux : disponibilité Photon, suspension iOS par la navigation, quota IndexedDB, demande de permission GPS à repositionner.

**Feu vert donné le 2026-11-28 sur les quatre décisions de `docs/CAHIER_DES_CHARGES.md`.**

## Cahier des charges — Recette n°2, point 3

- Au lancement et à chaque retour sur l'accueil, le panneau s'ouvre à 50 % avec dépôt, début de liste et bouton « Planifier ma tournée » visibles.
- Trois positions aimantées : réduit ≈ 25 % (poignée, « Livraisons · N », bouton Planifier), moyen 50 % (défaut), agrandi ≈ 90 % (bande de carte visible en haut).
- Glissement au doigt par Pointer Events depuis la poignée **et** l'en-tête ; `transform: translateY` pendant le geste, jamais de changement de `height` ; aimantation à la position la plus proche avec léger ressort, geste rapide vers la position suivante.
- « Planifier ma tournée » reste visible et fixé en bas dans les trois positions ; la liste défile à l'intérieur du panneau ; si elle est en haut, un glissement vers le bas descend le panneau, sinon la liste défile.
- Ouverture du clavier → position agrandie, fermeture → position précédente ; la carte est recadrée sur la zone visible au-dessus du panneau.
- Poignée = vrai bouton `aria-label="Agrandir ou réduire le panneau"` avec `aria-expanded`, appui → position suivante, flèches haut/bas au clavier ; `prefers-reduced-motion` supprime le ressort ; même comportement sur Tournée.
- Critères : 50 % au lancement à 360, 393 et 430 px, bouton visible dans les trois positions, glissement fluide sans défilement de page ni conflit avec la liste.

## Détail des tests par phase

| Phase | Vérification |
|---|---|
| 1 | `php -l` sur tous les fichiers, `ping` en JSON, 400 propre sur action inconnue, 403 sur en-têtes absents (à brancher en phase 3). |
| 2 | Vue mobile 390 × 844 : 3 écrans et 3 états obligatoires. |
| 3 | Dépôt + 5 adresses réelles, persistance après rechargement, cache, 1 req/s, 403/429/503, annulation 5 s, démo absente en `prod`. |
| 4 | `php tests/TspSolverTest.php` vert ; mesures 8/10/12 exact et 15/25 heuristique ; tournée réelle de 8 arrêts < 5 s ; 403/429/503 ; commit Git. |
| 5 | Parcours complet de 8 adresses réelles ; 19 assertions vertes ; temps/mémoire à 13/14 arrêts ; écart heuristique sur 20 instances ; vue 390 × 844 console vide ; commit `Phase 5`. |
| 6 | 5 adresses propres sans donnée personnelle ; clé Groq invalide → Gemini ; deux clés invalides → local ; aucune invention ; résumé après tournée puis masqué si IA coupée ; temps mesurés ; 18 assertions ; commit `Phase 6`. Complément : 25 assertions de reconnaissance d'adresses, 5 lignes du texte de test toutes trouvées ou à choisir. |
| 7 | 17 assertions PWA ; `Page.getInstallabilityErrors` vide ; Lighthouse sans erreur de manifest ; Cache Storage sans `/api/` ; coquille + dernière tournée hors ligne et actions réseau désactivées ; toast exact « Nouvelle version disponible · Recharger » sans rechargement forcé ; 390 × 844 sans débordement ; commit `Phase 7`. |
| 7 bis | 23 assertions PWA, 85 au total ; SVG valides et six PNG dimensions exactes ; loader ≥ 2 s et sortie 300 ms ; reduced motion sans déplacement ; CARTO 36 tuiles 200 puis OSM avec clé vide ; QR 220 px et `?src=qr` ; toasts exacts ; Lighthouse 100/100/100 ; commit `Phase 7 bis`. |
| 8 | 87 assertions PHP vertes, 0 erreur de lint, Lighthouse 100/100/100, piège de focus et Échap vérifiés, QR différé, chargeur noir géométriquement aligné, reduced motion, budget ≈ 378 Ko hors tuiles, `.htaccess` et config prod documentés ; commit `Phase 8`. |
| Recette 1.1 | 89 assertions PHP vertes, 0 erreur de lint, panneaux à `left: 0` et pleine largeur à 360 / 393 / 430 px après ouverture, fermeture et glissement, `scrollWidth = innerWidth`, 0 erreur console, `prime-v4`. |
| Recette 1.2 | 91 assertions PHP vertes, logo chargé et sans texte doublé, pastille 52 px / logo 38 px, trois boutons centrés en 393 × 852, 0 erreur console. |
| Recette 1.3 | 99 assertions PHP vertes, animations et couleurs vérifiées au navigateur, mouvement réduit sans transformation, 0 erreur console. |
| Recette tunnel | 104 assertions PHP vertes, 0 erreur de lint, HTTPS sans boucle, quota par IP client derrière le proxy, service worker actif sur l'URL HTTPS, géocodage/tournée/IA/QR/guide vérifiés, 0 erreur console. |
| Recette 2.1 | 47 assertions PHP vertes, 0 erreur de lint, page immobile à 360 / 393 / 430 px avec clavier simulé, champs à 16 px, `100dvh` avec repli, focus maintenu dans le panneau seulement, 0 erreur console. |
| Recette 2.2 | 129 assertions PHP vertes, 0 erreur de lint, options GPS exactes et permission HTTPS, marqueur centré et cercle de précision, visibilité et refus mémorisé, `reverse-geocode` 200/400/403, biais position sans dépôt, recentrage à deux appuis, Lighthouse 100/100/100, 0 erreur console. |
| Recette 2.3 | 139 assertions PHP vertes, 0 erreur de lint, 50 % au lancement à 360 / 393 / 430 px, crans 25 / 50 / 90 mesurés, bouton Planifier visible dans les trois positions, geste lent et rapide, liste sans conflit, clavier et mouvement réduit, retour accueil à 50 %, Lighthouse 100/100/100, 0 erreur console, `prime-v6`. |
| 9 | `AutocompleteTest.php` : requête normalisée, cache, throttle, 400/403/429, 5 résultats max, biais zone, aucun géocodage secondaire ; navigateur : debounce 300 ms, annulation, flèches/Entrée/Échap, trois états. |
| 10.0–10.2 | `TourStoreTest.php` et `TourExecutionTest.php` : schéma `Tour`, ISO, durées recalculées, reprise après rechargement, URL Waze/Plans/Google, sauvegarde avant ouverture, `serviceS`, échec + note, annulation 5 s, GPS refusé non bloquant. |
| 10.3 | Récapitulatif : confirmation si `pending`, totaux cohérents avec les horodatages, réel vs OSRM, statut `completed`, 0 erreur console. |
| 11 | `HistoryTest.php` : IndexedDB sans réseau, persistance demandée, mois lundi → dimanche, pastilles, détail ordonné, suppression confirmée, export/import JSON valide et invalide, état vide. |

## Cahier des charges — Recette n°5 (branche `recette-v0`, un commit par point)

1. **Panneau réduit** : trouver la cause du blocage à 20 % sur iOS installé ; tout appui sur la zone visible (poignée + en-tête) agrandit, le glissement vers le haut aussi ; 10 cycles par appui et par glissement en WebKit Playwright 393 × 852 en mode standalone, sans échec.
2. **Boutons rouges** : fond `#C2312B`, texte et icônes blancs ; inventaire de tous les boutons et états (normal, appui, désactivé, chargement) avec contraste ≥ 4,5:1, tableau dans le compte rendu.
3. **Tracé de tournée** : expliquer pourquoi seuls les marqueurs changent ; une polyligne par tronçon, vert `#12805C` parcouru, bleu `#2563EB` en cours, orange `#FF4F00` restant dont le retour au dépôt, fondu 300 ms à chaque action et après rechargement ; captures à chaque étape d'une tournée de 4 points.
4. **Défilement** : page et panneau immobiles à 360 / 393 / 430 px en 60 % et 20 %, avec 3 et 15 adresses ; seule la liste défile quand elle déborde, avec dégradé bas ; en 20 %, seuls poignée, titre et bouton principal visibles, `overflow: hidden`.
5. **Adresses longues** : deux lignes maximum puis ellipse, grille cercle d'état | adresse flexible | heure fixe, aucun chevauchement ; actions du point en cours sous l'adresse, pleine largeur.
6. **Service worker** : nouvelle version du cache, alignée sur HTML, README et `tests/PwaTest.php`.

Critère d'arrêt : compte rendu avec causes des bugs 1 et 3, tableau des contrastes et preuves WebKit, puis pause pour validation client. Aucune fusion ni tag.

## Cahier des charges — Phase 8 bis « D · Clarté iOS »

Source validée : `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md` (arbitrages A1–A14, fait foi en cas de contradiction) et `docs/DESIGN-D-Clarte-iOS.md` §2–§4, §5.1, §5.9. Les autres documents de référence décrivent les phases 9 à 11 : ils sont lus mais **aucune fonctionnalité de ces phases n'est implémentée maintenant**.

**État : terminé le 28/11/2026** — points 1 à 9 livrés sur `recette-v0` dans un commit unique ; 423 assertions et 21 tests verts, preuves dans `docs/preuves/phase8bis/`, détail dans `docs/TESTS.md`. Aucune fusion ni tag ; validation physique sur iPhone réservée au client.

1. **Périmètre** : refonte visuelle de l'existant uniquement. Aucun nouvelle fonctionnalité métier, aucune bibliothèque, aucun service payant, aucune base de données. Seul écran nouveau : Réglages (`DESIGN` §5.9) avec les seules actions déjà disponibles — « Actualiser l'application », « À propos » ; toutes les autres lignes présentes mais désactivées avec la mention « Bientôt ».
2. **Jetons** : `tokens.css` réécrit avec la totalité des variables du `DESIGN` §4, y compris `--color-success-soft`, `--color-traffic-*`, `--color-stop-soft`, `--color-map-land` et la pile typographique système Apple. Aucune couleur codée en dur dans les autres CSS ; la couleur d'action orange `#FF4F00` disparaît intégralement (grep).
3. **Panneau** : 70 % par défaut, cran réduit ~200–236 px, poignée cliquable et glissable avec aimantation, transition `0.42s cubic-bezier(.32,.72,0,1)`, contenu défilant, bouton principal ancré avec safe-area, carte assombrie de 12–18 % sur les écrans de saisie, cadrage Leaflet avec `paddingBottomRight` égal à la hauteur du panneau. Aucune régression du parcours dépôt + adresses → planifier → tournée.
4. **Capsule** : nouveau composant `ui/island.js` (API `show({icon,title,detail,action,duration,role,spinner})`), file d'attente, animation depuis la pastille centrale, boutons flottants déplacés sous la capsule quand elle est visible. Remplace **tous** les toasts (A2) : plus aucun toast en bas, y compris pour l'installation, les erreurs, l'annulation 5 s et les mises à jour.
5. **Cartes de chiffres** : composant unique `ui/stats.js` + CSS conforme à A13 (libellé et valeur chacun sur une ligne, valeur `clamp(13px…20px)` via container queries et `--n`, repli `fitText()`), utilisé sur l'accueil (Arrêts · Départ · Distance · Fin prévue) et réutilisable par les phases suivantes.
6. **Carte** : marqueurs et tracés du `DESIGN` §4 avec les jetons — dépôt noir, domicile blanc bordé noir (réservé aux phases suivantes), arrêts rouges, à vérifier jaune, livrés gris avec coche, prochain arrêt agrandi avec halo, tracé noir sur halo blanc ; fond de carte inchangé si aucun fournisseur gratuit proche de Plans n'est disponible.
7. **Accueil, icônes, meta** : écran Planifier conforme §5.1 et A14 ; barre verre Historique · Réglages · Partager, « Actualiser » déplacé dans Réglages ; `Fin prévue` reste « — » ou estimation actuelle ; icônes SVG inline traits 1,9–2,2 px et pastilles carrées 30 px dans Réglages ; meta iOS `black-translucent`, manifest `standalone`, `theme-color` cohérent. Logo, chargeur (orange du point B remplacé par `--color-stop`), animations, QR et guide conservés.
8. **Versionnage et tests** : bump coordonné du lot CSS/JS vers `prime-v18` / `v18` dans `public/sw.js`, `public/index.php`, `README.md`, `tests/PwaTest.php`, `app.js` et sonde CDP. Tests : `php tests/PwaTest.php`, suites WebKit/CDP existantes, nouveau test visuel WebKit à 360 et 390 px (panneau 70 %/réduit, capsule, cartes de chiffres sans retour à la ligne avec « 142,8 km » et « ~11:40 », absence d'orange, contrastes, `prefers-reduced-motion`), `node --check`, `git diff --check`.
9. **Critères d'acceptation** : `grep '#FF4F00'` vide dans les sources ; panneau 70 %/réduit au toucher et au glisser ; toutes les notifications en capsule haute ; cartes de chiffres sur une ligne à 360 et 390 px ; points non masqués par le panneau ; contrastes ≥ 4,5:1 ; mouvement réduit sans déplacement ; parcours actuel intact ; commit unique « Phase 8 bis — Design Clarté iOS » ; arrêt immédiat, sans phase 9 ni fusion ni tag.

Critère d'arrêt : compte rendu listant fichiers créés/modifiés, tests et résultats, écarts éventuels justifiés, points à valider sur iPhone ; puis pause. Aucune fusion ni tag.

## Cahier des charges — Phase 9 « Recherche, carnet, scan »

Source faisant foi : `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md` §Phase 9 et arbitrages A3, A9, A10, A12 ; `docs/ROADMAP-Phases-8-10.md` §8/8.1 ; `docs/SCAN-Adresse-Camera.md` ; `docs/DESIGN-D-Clarte-iOS.md` §5.5/5.6. L'autocomplétion Photon déjà livrée devient le socle de cette phase ; la numérotation plus ancienne de `PLAN.md` et `CAHIER_DES_CHARGES.md` est historique.

1. **Stockage** : ajouter à `storage.js` une couche IndexedDB avec les stores `places`, `tours` et `learning`, un repli mémoire propre et `navigator.storage.persist()` au premier ajout. Le `Place` contient `serviceSamples: []` dès maintenant ; `localStorage` garde les réglages et la saisie en cours.
2. **Recherche** : table d'abréviations partagée (`config/abbreviations.php` + module JS généré), proxy `search_addresses` interrogeant IGN Géoplateforme (`index=address,poi`) et Photon en parallèle via `curl_multi`, fusion, dédoublonnage < 50 m, priorité IGN en France, cache fichier, User-Agent identifié, limite de débit, Nominatim réservé à la saisie libre.
3. **Écran Ajouter** : combobox accessible (3 lieux connus puis 5 résultats réseau, A3), recherche locale instantanée dès 2 caractères, réseau dès 3 caractères avec debounce 300 ms et `AbortController`, partie tapée en gras, distance au dépôt, aperçu sur carte assombrie, segmenté « Une adresse / Coller une liste », bouton caméra 40 px (A9), choix sans second géocodage.
4. **Secours** : appui long sur la carte avec libellé modifiable, collage de coordonnées GPS ou de lien Google Maps.
5. **Carnet** : enregistrement automatique de chaque point, mise à jour à moins de 50 m, classement favoris > score, limite 500 sans toucher aux favoris, glisser pour supprimer/épingler, ligne « Lieux connus » active dans Réglages avec nombre, gestion et « Tout effacer ».
6. **Scan** : `ui/scan.js`, action `scan_address`, `GeminiProvider::readAddressFromImage()` (1600 px, JPEG 0,8, adresse du destinataire, jamais d'invention, pas de nom ni téléphone, JSON validé, 15 s, photo jamais stockée ni journalisée, 10 scans/min/IP), capsules de lecture/erreur et carte « ✦ Corrigé par l'IA », choix si plusieurs adresses, ajout manuel confirmé.
7. **Versionnage et tests** : bump coordonné vers `prime-v19` / `v19` partout ; tests PHP de fusion/validation/quotas, tests Node du carnet et des formats de scan, suites WebKit/CDP existantes et captures 360/390 px du nouvel écran Ajouter, `node --check`, `php -l`, `git diff --check`.
8. **Livraison** : un seul commit « Phase 9 — Recherche, carnet, scan », puis compte rendu ; aucune phase 10/11, aucune fusion ni tag.

Le correctif « Phase 9 — Nominatim conforme » (`abbf8e3`) est livré séparément avant toute Phase 10 : URL Photon `/api/`, `resolve_address` explicite, aucun appel Nominatim pendant la frappe.

## Cahier des charges — Phase 10 « Tournée, trafic, prédiction, domicile »

Source faisant foi : `docs/MESSAGE-Phases-8bis-11-Big-Pickle.md` §Phase 10 et arbitrages A5–A8, A11, A14 ; `docs/TRAFIC-Temps-reel-TomTom.md`, `docs/PREDICTION-Fin-de-tournee.md` §1–3/§5/§6, `docs/DOMICILE-Retour-maison.md`, `docs/ROADMAP-Phases-8-10.md` §9.0–9.7, `docs/DESIGN-D-Clarte-iOS.md` §5.2/5.3/5.4/5.7/5.9. Le correctif Phase 9 est déjà commité ; aucun code de cette phase n'existait avant ce point.

1. **Configuration et modèle** : section `traffic` dans `config.example.php` avec les seuls noms `provider`, `tomtom_key` (vide), `monthly_quota` (18000) ; coefficient horaires de repli externalisés. Enrichissement `Tour` : statuts par arrêt `pending | en_route | arrived | done | failed | skipped`, `failedAt`, `failReason`, `failNote`, `plan.trafficUsed`, `plan.trafficDelayS`, `etaAt`, `serviceSPredicted`, bloc `prediction`. Horodatages ISO, durées toujours dérivées des horodatages, sauvegarde IndexedDB à chaque action et reprise automatique d'une tournée en cours.
2. **Réglages et accueil** : navigation (Waze / Plans / Google Maps), domicile, heure de départ habituelle 05:00, durée moyenne d'un arrêt 20 min ; champ « Départ » pré-rempli selon A5 ; « Fin prévue » renseignée après planification (A14).
3. **Serveur trafic / prédiction** : `LegTimer` (TomTom `departAt` puis OSRM × coefficients), `TrafficQuota` mensuel avec seuil 90 %, cache par trajet/tranche/jour, 3 ordres candidats évalués sur l'heure de fin, bascule propre avec mention « Estimation sans trafic en direct ». Actions API `predict` (étape par étape) et `route` (2 points, domicile). Aucune clé TomTom côté navigateur, ni dans les logs, ni dans les tests.
4. **Écrans** : « Tournée prête » (Fin prévue + fourchette + pastille trafic, 4 chiffres, ordre détaillé), « Tournée en cours » (progression, 3 chiffres, 4 actions 64 px, navigation, recalcul trafic, liste de tous les arrêts), « Échec de livraison » (motifs + note + annulation 5 s), « Tournée terminée » (totaux, écart prévu/réel, carte retour domicile).
5. **Recalcul local** : après chaque action, fin prévue et écarts recalculés sans requête réseau ; « Recalculer » avec trafic ne réordonne que les arrêts `pending` depuis la position actuelle. Fin anticipée → arrêts restants `skipped`.
6. **Versionnage et tests** : bump coordonné du lot CSS/JS vers `prime-v22` / `v22` partout ; tests PHP des services trafic/prédiction/quota/cache et de l'API, tests Node/WebKit des écrans et de la reprise après navigation externe, vérification qu'aucune clé ni domicile n'est journalisé, `php -l`, `node --check`, `git diff --check`.
7. **Livraison** : un seul commit local « Phase 10 — Tournée, trafic, prédiction, domicile », puis compte rendu et arrêt ; aucune phase 11, fusion, ni tag.

Critère d'arrêt : tournée simulée complète sans perte de données ni dépendance à une position GPS refusée ; totaux vérifiés à la main ; prédiction étape par étape cohérente ; domicile absent des logs ; écrans conformes au DESIGN ; validation physique iPhone réservée au client.
