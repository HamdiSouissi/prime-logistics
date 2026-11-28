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
