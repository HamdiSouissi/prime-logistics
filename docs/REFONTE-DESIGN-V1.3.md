# Refonte du design admin / dispatcher — V1.3 (plan de travail de l'agent)

Projet : C:\laragon\www\prime-logistics-v1.1, branche `v1.3`. Ce document est la référence de la refonte. **Ne lire que la section du lot en cours** (+ §0 à §2 au premier lot de chaque conversation).

MISSION : l'interface admin/dispatcher ne ressemble pas à la maquette validée (Hamdi l'a testée en admin : « design catastrophique »). Elle doit devenir IDENTIQUE à la maquette, écran par écran, au pixel près à 390 × 844, avec des animations façon macOS. Le chauffeur garde son design « Clarté » (aucun changement visuel côté chauffeur).

ORDRE DES LOTS (une conversation Antigravity par lot) : A → C → D → E → F → B → G.

========================================================================
0. CE QUI A ÉTÉ CONSTATÉ (captures dans docs/captures/avant-refonte/, ne pas les ouvrir)
========================================================================
- L'interface du chauffeur reste affichée SOUS les fenêtres du bureau : feuille « Ma tournée », adresses de démonstration (34 cours Lafayette…), puce « Démo ▾ » qui recouvre le titre des fenêtres, bandeau noir « Installer Prime Logistics » par-dessus tout, bouton noir coupé sous le Dock.
- Planning vide : `planning.week` n'est jamais appelé à l'ouverture (après connexion, seuls auth.login et tourtypes.list partent). Le titre affiche « Semaine » sans numéro.
- En direct : carte grise, anciennes pastilles numérotées 1/2/3, chiffres coupés, bouton « × ».
- Tournées : ancienne liste V1.1 (« Modifier » / « Charger ») au lieu de la maquette.
- Équipe : « Chargement » bloqué, superposé au filtre ; filtre mal placé.
- Points et Importer affichent le même écran (le carnet des points).
- Réglages : ancienne liste chauffeur (Synchronisation, Données et géolocalisation, Retour au dépôt…) au lieu de la maquette.
- Carte : tuiles BLOQUÉES par la CSP : live-direct.js charge https://{s}.tile.openstreetmap.org (a/b/c), alors que la CSP n'autorise que tile.openstreetmap.org et *.basemaps.cartocdn.com.
- Sur ordinateur (1440 × 900) : la fenêtre s'étire sur toute la largeur, le Dock est collé à gauche, rien n'est centré.

========================================================================
1. LA RÉFÉRENCE ET LES SEULS ÉCARTS AUTORISÉS
========================================================================
- docs/maquettes/mobile-dispatcher/*.html : les 11 écrans validés (lire le README du dossier). Attention : le README dit que le CSS commun est identique d'un écran à l'autre ; c'est FAUX (ex. `.row` 56 px dans Planning, 58 px dans Équipe ; `.cap` 12 px de marge haute dans Planning, 14 px dans Équipe). Ce document prime.
- docs/maquettes/mobile-dispatcher/png/*.png : rendu de référence de chaque écran à 390 × 844.
- tests/support/seed-maquette.php : remplit une base de TEST avec des données proches de la maquette (7 comptes dont hamdi@prime-logistics.fr / Demo2026!, 48 points, Tournées 1 à 5 avec 12/10/11/8/9 points, planning avec un conflit et une tournée sans chauffeur, 3 tournées en cours dont une en pause). Usage : `php tests/support/seed-maquette.php <base_de_test>` (base créée et migrée avant ; jamais la base principale).
- docs/DESIGN-Mobile-Dispatcher-LiquidGlass.md : la spécification écrite.

RÈGLE D'OR : on ne réinterprète rien. Méthode écran par écran : skill `/pl-design-ecran` (un bloc CSS PAR ÉCRAN dans liquid-glass.css copié depuis le `<helmet><style>` du .html, sélecteurs préfixés `body.role-bureau [data-ecran="planning"] …` ; styles en ligne → classes aux mêmes valeurs ; mêmes noms de classes que la maquette).

SEULS ÉCARTS AUTORISÉS :
1. Fond de carte : vraie carte Leaflet à la place du dessin SVG, tuiles CARTO Voyager sans libellés (`https://{s}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}{r}.png`, sous-domaines a–d, attribution « © OpenStreetMap © CARTO » en 10 px discret). Tracés, pastilles de camion et maison du dépôt : exactement ceux de la maquette.
2. Les données réelles à la place des exemples (noms, nombres, dates, heures).
3. Pas de bascule « Plan | Trafic » sur En direct (la clé TomTom ne va pas dans le navigateur).
4. Statistiques : mise en page identique (titre, période, 4 cases de chiffres, section RECOMMANDATIONS), chiffres « — » et carte « Les statistiques arrivent en V1.4 · 4 semaines d'historique minimum » à la place des recommandations. Aucun faux chiffre.
5. Équipe : « INVITATION EN ATTENTE » = comptes dont le mot de passe temporaire n'a jamais été changé (doit_changer_mdp = 1 et jamais connecté) ; sous-texte « Chauffeur · mot de passe temporaire · créé il y a 2 j » ; « Renvoyer » = nouveau mot de passe temporaire (action existante de réinitialisation), affiché pour le transmettre.
6. Réglages : ligne « Exporter l'historique » (CSV / Excel, fonction V1.2 existante) en dernière ligne du 2e groupe, style de « À propos ». Le bouton « Installer sur l'écran d'accueil » va DANS « À propos » (jamais en bandeau sur le bureau).
7. Points et Importer : pas de maquette ; construits avec les composants de la maquette (lot D).
8. Écran > 500 px de large : colonne centrée de 430 px max, toute la hauteur ; la carte remplit la colonne ; hors colonne, fond uni #DCD8CF ; le Dock reste dans la colonne.
9. Contenu plus long que l'écran : il défile À L'INTÉRIEUR de la fenêtre (entre la barre de titre et les boutons du bas), jamais la page entière.

========================================================================
2. RÈGLES DE TRAVAIL
========================================================================
- Un commit par lot : « V1.3 Design — Lot X : … ». Pas de push. Ne jamais lire ni afficher config/config.php.
- Après chaque lot : `/pl-verify` (au minimum PwaTest, PermissionsTest si une action change, v13-maquette sur les écrans du lot, v11-journey + v112-lot-d si la séparation chauffeur/bureau est touchée). Ne jamais affaiblir un test.
- Aucune bibliothèque ajoutée à l'appli (animations : Web Animations API native). Dépendance de développement pour les tests acceptée (ex. pixelmatch, en devDependencies).
- Chaque nouveau fichier JS/CSS va dans SHELL_ASSETS de public/sw.js ; cache v43 → v44 au lot A, puis +1 à chaque lot qui change un fichier servi.
- Police : `-apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif`, couleur #1C1C1E.
- Accessibilité : vrais <button>, <a>, <input> + <label>, aria-label sur les boutons d'icône, aria-current sur l'écran ouvert du Dock et le jour choisi, cibles ≥ 44 px (sauf là où la maquette dessine plus petit ET qu'un parent cliquable fait ≥ 44 px).

========================================================================
3. LOT A — SOCLE, BANC DE COMPARAISON ET CORRECTIONS DE FOND
========================================================================
A0. Banc de contrôle EN PREMIER (il sert à tous les lots) :
   - tests/capture-maquette.mjs [ecran…] : (1) crée et migre une base de test `prime_logistics_maquette` (config temporaire via testConfigFile, comme les suites serveur, jamais la base principale), (2) lance seed-maquette.php, (3) démarre le serveur de test, (4) se connecte en hamdi@prime-logistics.fr, (5) ouvre chaque écran demandé (tous si aucun argument) en Chromium à 390 × 844, deviceScaleFactor 1, reduced-motion, tuiles bouchonnées (`installerTuilesLocales`), (6) enregistre docs/captures/refonte/<ecran>.png et docs/captures/refonte/compare-<ecran>.png (maquette à gauche | appli à droite). Option `--webkit` et `--desktop` (1440 × 900) pour le lot G.
   - tests/v13-maquette.test.mjs [ecran…] : ouvre le fichier de maquette et l'écran de l'appli, compare pour les éléments communs (.win, .tb, titre de .tb, .gc, première .row, .cap, .pill.pk, .pill.pg, .dock, .di, .ic, .av, .dot, .day) : position et taille (tolérance 1 px), font-size, font-weight, line-height, color, background, border-radius, padding, box-shadow, backdrop-filter. Échec = écart hors des 9 écarts autorisés.
A1. Deux interfaces séparées. Admin ou dispatcher hors « Ma tournée » :
   - le bureau vit dans un conteneur à part `#bureau-root` (au-dessus de la carte) ;
   - TOUT le DOM chauffeur est masqué (`hidden` / display:none, pas seulement recouvert) : feuille « Ma tournée », île, boutons de carte, puce « Démo », bandeau d'installation, toasts chauffeur ;
   - aucune adresse de démonstration n'est chargée quand un compte est connecté (le mode Démo n'existe que sans compte) ;
   - « Ma tournée » (Dock) : masque #bureau-root et le Dock, affiche l'appli chauffeur normale avec un bouton verre « ‹ Bureau » en haut à gauche (style de « ‹ En direct » de SuiviDetail.html). Le retour remet l'écran du bureau tel qu'il était.
A2. Fenêtre `.win` comme la maquette : left/right 8 px, top `max(54px, calc(env(safe-area-inset-top) + 8px))`, bottom 109 px (+ env(safe-area-inset-bottom)), rayon 24 px, fond, flou, ombres copiés. Écrans à carte : top 338 px (En direct), 262 px (Détail d'une tournée), 236 px (Tournée type · détail). Connexion : top 96 px, padding 28px 22px 22px.
A3. Barre de titre `.tb` : 46 px, titre 17 px 700 à gauche, action à droite, filet .5px rgba(0,0,0,.08). SUPPRIMER tous les boutons « × » des fenêtres du bureau : navigation par le Dock et « ‹ Retour ».
A4. Dock : copie exacte du `<nav class="lg dock">` de Planning.html (padding 8px 10px 5px, gap 4px, rayon 30 px, left/right/bottom 10 px, dégradé .34/.08/.2, masque 14 px, défilement horizontal sans barre, scroll-snap proximity), 9 éléments : Planning · En direct · Tournées · Équipe · Statistiques · Points · Importer · Ma tournée · Réglages, SVG copiés tels quels. Case 66 px, icône 50 px rayon 13,5, nom 12 px 500, point noir 4 px sous l'écran ouvert (case vide de 4 px sinon). À l'ouverture d'un écran, si son icône est hors de vue, le Dock défile pour la montrer (sans animation au premier affichage).
A5. Carte : un seul fond Leaflet plein écran pour tout le bureau (tuiles de l'écart n°1), centré sur le dépôt, zoom 13, interactions coupées sauf sur En direct / Détail / Tournée type. Corriger live-direct.js (plus d'URL {s}.tile.openstreetmap.org) et la CSP de public/index.php : zéro erreur CSP dans la console.
A6. Planning : appeler `planning.week` à l'ouverture, au changement de semaine et après chaque affectation ; pendant le chargement, 5 lignes `.row` grisées.
A7. Colonne de 430 px max sur grand écran (écart n°8).
A8. Commiter aussi docs/maquettes/, docs/captures/avant-refonte/, tests/support/seed-maquette.php et ce document.

========================================================================
4. LOTS C à F — ÉCRAN PAR ÉCRAN (structure = fichier .html ; ci-dessous : données et comportements)
========================================================================
Couleur d'une tournée type : rang de son nom dans la liste triée (Tournée 1 → #D11F2B, 2 → #0A84FF, 3 → #248A3D, 4 → #C77700, 5 → #8E5CF5, puis on recommence). La même partout.

Estimation de durée d'une tournée type (« ~5 h 40 », « fin ~09:10 », « → ~10:40 ») : moyenne des 4 dernières tournées réelles terminées de ce type ; sinon durées sur place (Magasin / Boutique, réglages de l'entreprise) + trajets dépôt → points → dépôt en ligne droite × 1,3 à 25 km/h. Toujours précédée de « ~ ». Calculée côté serveur dans une nouvelle action en lecture `tourtypes.stats` (admin et dispatcher ; chauffeur 403) qui renvoie pour chaque tournée type : points actifs, points sautés cette semaine, jours habituels (jours affectés au moins 2 fois sur les 4 dernières semaines ; 3 jours consécutifs ou plus → « Lun → Ven »), chauffeurs habituels (2 max), durée estimée en secondes, source (historique / calcul). L'ajouter à PermissionsTest et à docs/SPEC-V1.3.md. (À faire au lot C.)

LOT C — Connexion, Planning, Affecter
- Connexion.html (3 rôles) : carte floutée en fond, fenêtre top 96 px, icône 76 px (SVG camion sur carré noir de la maquette, pas le logo PNG), « Prime Logistics », « Connectez-vous à votre espace », champs E-mail / Mot de passe (pilules 46 px, libellés visibles), case « Rester connecté » cochée par défaut, lien « Mot de passe oublié ? », bouton noir « Se connecter », encadré « Un seul compte, trois rôles », pastille « Développé par Prime Vision Solutions · 2026 ». Pas de Dock, pas d'écran de chargement devant.
  · « Rester connecté » : auth.login accepte `rester_connecte` (bool, défaut true). true = session actuelle (30 jours). false = cookie de session sans durée et session serveur limitée à 12 h. Tester dans AuthTest.
  · « Mot de passe oublié ? » : petite feuille `.lg` « Demandez à votre administrateur de réinitialiser votre mot de passe depuis Équipe. » + « OK ».
- Planning.html : titre « Planning », « ‹ Semaine N › » (numéro ISO, boutons verre 36 px) ; bande Lun.–Sam. (aujourd'hui en rouge #C2312B 700, jour choisi en rond noir 30 px, un point 5 px par affectation, rouge #D11F2B s'il y a un conflit ce jour-là) ; chiffres : Tournées = nombre de tournées types, Affectées = avec chauffeur ce jour-là, À régler (rouge) = conflits + sans chauffeur ; légende « VENDREDI 4 DÉCEMBRE » ; une ligne par tournée type : pastille, « Tournée N », « 12 points · 05:00 → ~10:40 », initiales + nom ; conflit = ligne rosée rgba(255,228,228,.55), texte rouge « Karim B. a déjà la Tournée 1 », anneau rouge sur l'avatar ; sans chauffeur = « 9 points · sans chauffeur » + bouton noir « Affecter » 36 px. Bas : « Dupliquer la semaine » (verre, copie la semaine précédente) et « Publier le planning » (noir) : s'il reste des « À régler », défiler jusqu'au premier et afficher « Réglez 2 points avant de publier » ; sinon « Planning de la semaine 49 publié · les chauffeurs voient leurs tournées » (contrôle final, ne crée rien de faux). Toucher une ligne ouvre « Affecter » sur cette tournée.
- Affecter.html : feuille `.lg` left/right 14 px, top 96 px, rayon 24, padding 16px 14px 14px, sur le Planning assombri rgba(0,0,0,.16) ; « Affecter une tournée » + date ; TOURNÉE TYPE (choix unique, raison grisée : « À régler · conflit de chauffeur », « Déjà affectée à Yanis L. ») ; CHAUFFEUR : « Libre · connaît déjà la Tournée 5 », « Libre · ne connaît pas cette tournée », « Déjà sur la Tournée 1 » (brun), « Hamdi S. (vous) — Peut faire la tournée » ; « Heure de départ » avec « fin ~09:10 » et heure soulignée modifiable ; « Annuler » / « Affecter à Mehdi R. » ; « Mehdi trouvera sa tournée prête vendredi matin. »

LOT D — Tournées types, Tournée type · détail, Points, Importer
- TourneesTypes.html : « Tournées types » + bouton noir « + Nouvelle » ; recherche « Tournée, magasin, adresse » (filtre aussi sur les points contenus) ; « 5 TOURNÉES TYPES » ; ligne : pastille, nom, « 12 points · Lun · Mer · Ven · Karim B. », « ~5 h 40 », chevron ; « POINTS DE LIVRAISON » : « Tous les points » (nombre) → Points ; « Importer une liste · Excel, CSV » → Importer.
- TourneeType.html : tracé sur la carte (fenêtre top 236 px), boutons verre « ‹ Tournées types » et « Modifier » ; chiffres Départ · Durée · Distance · Fin (Distance via l'action `route` à l'ouverture, en cache ; « — » si échec) ; chauffeurs et jours habituels ; points dans l'ordre (enseigne, type, adresse, créneau ; point sauté estompé « Pas cette semaine ») ; « Optimiser l'ordre » / « Ajouter un point ».
- Points (sans maquette) : fenêtre « Points de livraison » + « + Ajouter » ; recherche ; « 48 POINTS » ; lignes `.row` 58 px comme TourneeType.html (pastille d'enseigne, nom 16/600, « Magasin · 12 rue … · Avant 10h », chevron) ; toucher = fiche du point (gabarit d'Utilisateur.html : groupes `.gc`, « Enregistrer » noir / « Archiver » rouge).
- Importer (sans maquette) : fenêtre « Importer », étapes Fichier → Contrôle → Ajout en capsule `.lg` (étape en cours en lentille), contrôle existant restylé en lignes `.row` (Trouvée / Douteuse / Introuvable en pastilles), boutons « Annuler » verre / « Ajouter 35 points » noir, lien « Télécharger le modèle Excel ».

LOT E — En direct, Détail d'une tournée
- SuiviDirect.html : carte au-dessus (fenêtre top 338 px) avec tracés (fait plein, reste pointillé), camions (rond couleur + initiales, gris en pause), maison du dépôt ; notification `.lg` en haut (left/right 10, top 12, rayon 24, padding 12) « PRIME LOGISTICS · maintenant », « Échec · Tournée 2 · Sofiane M. », « Monoprix Bellecour · Absent · 07:38 », « Voir » ; fenêtre : « Suivi en direct » + date en rouge ; chiffres En cours · Livrées · Échecs · Retards ; cartes de tournée (pastille, « Tournée 1 · Karim B. », état « En retard de 12 min » / « À l'heure » / « En pause · 14 min » / « En avance de 6 min », barre de progression à la couleur, « 8/12 livrés · fin prévue ~10:52 »). Pas de Plan | Trafic.
- SuiviDetail.html : fenêtre top 262 px, bouton verre « ‹ En direct » ; « Tournée 1 · Karim B. » + « En retard de 12 min » ; chiffres Livrés · Fin prévue · Écart ; « Appeler Karim » / « Centrer » ; « TOUS LES ARRÊTS · DÉPART 05:02 » (livré barré + coche + « Livrée 07:52 » vert ; en cours rosé, numéro rouge, « En route » ; à venir numéro cerclé + « ~08:47 »).

LOT F — Équipe, Fiche utilisateur, Réglages, Statistiques
- Equipe.html : « Équipe » + « Inviter » (admin seulement) ; filtre « Tous · 7 | Chauffeurs · 5 | Bureau · 2 » (capsule, choix en lentille) ; MEMBRES : avatar, nom (« (vous) »), « Cette semaine : T1, T3 · vu il y a 5 min » pour un chauffeur (via planning.week et derniere_connexion : « Connecté maintenant » < 2 min, « il y a X min », « il y a X h », « hier », date), « Planning et imports · vue hier » pour un dispatcher ; pastille de rôle ; INVITATION EN ATTENTE (écart n°5). Plus jamais de « Chargement » sur le filtre.
- Utilisateur.html : rôle en choix Administrateur / Dispatcher / Chauffeur, « Ce que Karim peut faire » (coches), téléphone, tournées habituelles en pastilles + « Modifier » (ouvre le Planning), information géolocalisation, « Réinitialiser le mot de passe », « Désactiver le compte » rouge.
- Reglages.html : profil (initiales, nom, « Administrateur · e-mail ») ; groupe 1 : Dépôt (ville ; ouvre le réglage du dépôt avec « Retour au dépôt »), Notifications (« Échecs, retards » : deux interrupteurs sur l'appareil, qui activent ou non les notifications d'En direct), Heure de départ habituelle (entreprise.heure_depart_habituelle, settings.company.save) ; groupe 2 : Mot de passe, À propos (« Version 1.3 » réelle, bouton d'installation dedans), Exporter l'historique (écart n°6) ; encadré « Faites glisser le Dock vers la gauche pour voir Statistiques, Points, Importer et Ma tournée. » ; « Se déconnecter » rouge ; pastille « Développé par Prime Vision Solutions · 2026 ». Les anciennes lignes chauffeur n'apparaissent plus pour le bureau (elles restent pour le chauffeur).
- Statistiques.html : écart n°4.

========================================================================
5. LOT B — ANIMATIONS FAÇON macOS (module public/assets/js/lg-animations.js)
========================================================================
Web Animations API uniquement ; on n'anime que transform, opacity, filter et clip-path ; will-change seulement pendant l'animation ; une navigation qui en interrompt une autre annule la précédente (animation.finish()) ; 60 images/s visées.
B1. Appui sur une icône du Dock : scale(.88) en 90 ms ease-out ; au relâché, retour à 1 en 240 ms cubic-bezier(.34,1.56,.64,1).
B2. Ouverture d'un écran depuis le Dock (« effet Échelle ») : la fenêtre part du centre de l'icône : de translate(dx,dy) scale(.12), opacity .3, border-radius 40px vers l'état normal en 380 ms cubic-bezier(.2,.9,.25,1) ; contenu en fondu de 120 ms à 300 ms. Pendant le chargement des données, l'icône rebondit : translateY 0 → −14px → 0 → −7px → 0 en 700 ms (une fois si les données arrivent avant).
B3. Quitter un écran (« effet Génie ») : l'ancienne fenêtre est aspirée vers SA propre icône : 0 % none ; 45 % translate vers l'icône à 40 %, scale(.7,.55), skewX ±6° selon le côté, opacity .9 ; 100 % translate(dx,dy) scale(.06,.03), opacity 0 ; 320 ms cubic-bezier(.4,0,.6,1). La nouvelle fenêtre démarre son effet Échelle 120 ms après.
B4. Feuille (Affecter, Mot de passe oublié) : translateY(−24px) scaleY(.96) opacity 0 → normal en 260 ms cubic-bezier(.2,.9,.3,1) ; voile rgba(0,0,0,.16) en 200 ms ; fermeture inverse en 180 ms.
B5. Notification : translateY(−120 %) → 0 en 420 ms cubic-bezier(.2,1.2,.4,1) ; sortie translateY(−120 %) + opacity 0 en 220 ms ; glisser vers le haut la ferme.
B6. Navigation dans une fenêtre (Équipe → Fiche, Tournées → Détail, Points → fiche, « ‹ Retour ») : nouveau contenu depuis translateX(28px) opacity 0 en 240 ms ease-out ; retour depuis −28px.
B7. Connexion → bureau : connexion recule (scale .96, opacity 0, 200 ms), Dock monte (translateY(110 %) → 0, 420 ms cubic-bezier(.2,1.1,.4,1)), puis Planning s'ouvre avec l'effet Échelle depuis son icône.
B8. Grossissement du Dock au survol (@media (hover:hover) and (pointer:fine)) : icône survolée scale(1.35) translateY(−10px), voisines scale(1.15) translateY(−4px), transition 120 ms.
B9. `.pill:active` scale(.97) en 80 ms.
B10. prefers-reduced-motion : simple fondu de 120 ms ; ni rebond, ni génie, ni grossissement.

========================================================================
6. LOT G — CONTRÔLE FINAL
========================================================================
- `node tests/capture-maquette.mjs --webkit --desktop` sur tous les écrans ; regarder chaque compare-*.png et corriger jusqu'à ce qu'il ne reste que les écarts autorisés.
- `node tests/v13-maquette.test.mjs` (Chromium et WebKit) au vert.
- Relancer toutes les suites (PHP, Playwright, visuelle), mettre à jour docs/TESTS.md (remplacements ciblés) et ajouter « V1.3 — Refonte du design selon la maquette » à la fin de docs/JOURNAL.md (Add-Content).
- COMPTE RENDU FINAL : hash de chaque commit ; pour chaque écran « identique » ou la liste exacte des différences restantes (avec la raison) ; résultat de v13-maquette (Chromium et WebKit) ; liste des compare-*.png ; suites relancées et résultats ; commande pour Hamdi : `git push origin v1.3`.
