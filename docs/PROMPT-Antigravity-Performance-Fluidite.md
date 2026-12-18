# Prime Logistics — Optimisation performance et fluidité (audit du 17/12/2026)

Dossier : C:\laragon\www\prime-logistics-v1.1. Lis AGENTS.md et docs/AUDIT-Performance-2026-12-17.md (constats mesurés).

OBJECTIF : application plus rapide au démarrage et plus fluide (défilement, carte, fenêtres), SANS AUCUN CHANGEMENT VISUEL ni fonctionnel. L'utilisateur ne doit voir aucune différence, sauf la vitesse.

MODE DE TRAVAIL : autonome. Tu ne t'arrêtes pas pour demander ma validation. Si un choix se présente, prends l'option la plus prudente (celle qui ne change ni le rendu ni le comportement), applique-la et note-la dans le compte rendu.

RÈGLES ABSOLUES
1. Avant de commencer : `git status`. S'il reste des fichiers non commités, commit « wip: état avant optimisation ». Puis crée la branche `v1.5-perf` depuis la branche actuelle.
2. Base de TEST uniquement. config/config.php : ni lu, ni affiché, ni modifié. Jamais de `git push`.
3. Aucun changement de design : mêmes couleurs, tailles, espacements, textes, animations. Si une optimisation change le rendu de façon visible, tu l'annules.
4. Aucun changement de fonctionnalité ni de format de réponse de l'API (les champs JSON restent identiques).
5. Tests : tu n'écris, ne modifies et ne lances AUCUN test pendant le développement. Tout se fait à l'étape finale (lot T). tests/archive/ : jamais lancé.
6. Un commit par lot : `perf(<lot>): <résumé>`. Après chaque lot qui touche public/, incrémente la version (ASSET_VERSION / VERSION du service worker et version.js), comme d'habitude.
7. Compatibilité obligatoire : Safari iPhone (PWA installée), Chrome Android, Samsung Internet, Chrome/Safari/Firefox sur ordinateur. Jamais de solution propre à un seul appareil.

========================================================================
LOT 0 — Mesure de départ (avant toute modification)
========================================================================
Avec Playwright (Chromium), serveur de test local, base de TEST :
- Profils : chauffeur 390 × 844 avec ralentissement CPU ×4 (CDP Emulation.setCPUThrottlingRate) + réseau « Fast 3G » ; admin 1440 × 900 sans ralentissement.
- Mesure pour chaque profil, cache vide puis cache chaud (service worker actif) :
  a. octets JS et CSS téléchargés, nombre de requêtes ;
  b. temps jusqu'à l'écran d'accueil du rôle utilisable (loader terminé) ;
  c. durée totale des « long tasks » (PerformanceObserver longtask) pendant le démarrage ;
  d. images par seconde pendant 3 s de défilement de la fenêtre principale et 3 s de glisser de la carte (requestAnimationFrame) ;
  e. poids téléchargé à l'ouverture d'une fiche de livraison avec photos (dispatcher 390 × 844).
- Captures de référence « avant » dans tests/output/perf-avant/ : chauffeur (Tournée prête, Tournée en cours, feuille de livraison étape B, Calendrier, Réglages), préparateur (Préparation), admin ordinateur (Tournées, Planning, En direct, Statistiques, Réglages, fiche de livraison), admin mobile (Planning, Statistiques).
- Écris le script dans scripts/mesure-perf.mjs (réutilisé au lot T) et les résultats dans docs/PERF.md (tableau « Avant »).
Ce script est un outil de mesure, pas un test : il est autorisé à ce stade.

========================================================================
LOT 1 — Écrans chargés à la demande (gain principal)
========================================================================
Constat : public/assets/js/app.js importe en statique 33 écrans (screens/*.js ≈ 1 Mo) pour tous les rôles.
1. Dans app.js, remplace les `import { renderX } from './screens/x.js'` des écrans par un registre :
   const ECRANS = { [SCREENS.PLANNING]: () => import('./screens/planning.js').then(m => m.renderPlanning), … }
   et une fonction `chargerEcran(nom)` qui met en cache la promesse (un seul import par écran).
2. Garde en statique uniquement ce qui sert au premier affichage du rôle : login.js, et l'écran d'accueil du rôle connecté (chauffeur : home.js / tour.js / live.js selon l'état restauré ; admin/dispatcher : tourtypes.js ; préparateur : preparation.js). Tout le reste passe par import().
3. Fais pareil pour les modules d'actions lourds qui ne servent qu'à certains rôles (planning-actions.js, affectations.js, import-actions.js, equipe-actions.js, tourtype-actions.js, menubar.js et menubar-*.js réservés au bureau, repartition, statistiques-graphiques.js, lg-edit-place.js, conflit-horaire.js). Vérifie chaque import croisé : un module chauffeur ne doit plus tirer un module bureau.
4. Pendant le chargement d'un écran (rare, < 200 ms en général) : aucun écran blanc. Garde l'écran courant affiché jusqu'à ce que le nouveau soit prêt ; au-delà de 300 ms seulement, affiche l'indicateur de chargement déjà existant de la fenêtre (pas de nouveau composant).
5. Préchargement intelligent : une fois l'accueil affiché et le navigateur au repos (requestIdleCallback, avec repli setTimeout 2 s), précharge en arrière-plan les écrans du Dock du rôle connecté (`import()` sans affichage). Ne précharge jamais les écrans d'un autre rôle.
6. Erreur d'import (hors ligne et module absent du cache) : notification existante « Écran indisponible hors connexion » et retour à l'écran précédent ; jamais d'écran cassé.
7. Service worker (public/sw.js) : la liste SHELL_ASSETS garde tous les modules (le hors-ligne doit continuer à marcher), mais le préchargement à l'installation ne doit plus bloquer le premier affichage. Les modules d'un rôle sont mis en cache au premier passage (stratégie actuelle : cache d'abord avec clé canonique).
8. « Voir en tant que » et « Revenir » doivent fonctionner (changement de rôle sans recharger la page : charge à la demande les écrans du nouveau rôle).

========================================================================
LOT 2 — Verre allégé (fluidité Android), sans différence visible
========================================================================
Constat : 66 backdrop-filter dans liquid-glass.css, 24 dans chauffeur-lg.css, flous de 20 à 40 px souvent empilés.
1. Inventaire : liste chaque élément qui a un backdrop-filter ET se trouve à l'intérieur d'un autre élément qui en a déjà un (carte dans une fenêtre, ligne dans une liste de verre, pastille dans le Dock…). Pour ces éléments imbriqués uniquement : supprime le backdrop-filter et remplace-le par un fond semi-opaque calculé pour donner la même teinte (compare les captures ; écart toléré invisible à l'œil).
2. Sur mobile (`@media (max-width: 1023px)`) : flou maximal 20 px pour les fenêtres, feuilles et le Dock (ex. blur(30px) saturate(200%) → blur(20px) saturate(190%)). Le rendu doit rester identique à l'œil sur les captures.
3. Pendant le glisser ou le zoom de la carte (événements Leaflet movestart/zoomstart → moveend/zoomend) : ajoute la classe `carte-en-mouvement` sur <html> ; dans ce cas, les fenêtres posées sur la carte gardent leur apparence mais avec `will-change: transform` retiré et `backdrop-filter` figé (pas de changement de valeur pendant le mouvement). Ne supprime pas le flou visible.
4. `will-change` : seulement pendant une animation (ajouté au début, retiré à la fin). Aucun will-change permanent.
5. Animations : uniquement transform et opacity. Repère et convertis les animations de width/height/top/left/box-shadow/filter dans liquid-glass.css, chauffeur-lg.css, lg-animations.js, lg-windows.js (même rendu, mêmes durées et courbes).
6. Listes longues (Points, Produits, Historique, tableaux de Statistiques) : `content-visibility: auto` + `contain-intrinsic-size` adaptée sur les lignes, si le rendu est identique.
7. prefers-reduced-motion : comportement actuel inchangé.

========================================================================
LOT 3 — Miniatures des photos
========================================================================
Constat : photos servies en 1600 px (~250 Ko) ; une fiche ≈ 5 Mo.
1. Serveur (src/Api/Metier/Medias.php + MediasRepository) : à l'enregistrement d'une photo, génère avec GD une miniature JPEG 360 px de côté maximal, qualité 0,75, stockée à côté de l'original (même dossier protégé, suffixe `-mini.jpg`). Respecte l'orientation déjà appliquée côté téléphone. Signature : miniature aussi (PNG réduit ou JPEG fond blanc).
2. Endpoint de lecture : paramètre `taille=mini` qui sert la miniature ; mêmes contrôles de droits que l'original ; si la miniature n'existe pas (photos anciennes), la générer à la volée une fois puis la garder. En-têtes : `Cache-Control: private, max-age=604800, immutable` (le contenu d'un média ne change jamais) + ETag.
3. Purge (scripts/purge.php et la purge automatique des photos) : supprime aussi les miniatures.
4. Client (livraison/fiche.js et toute galerie : fiche chauffeur, fiche dispatcher mobile et ordinateur, Envois) : vignettes en `taille=mini` avec `loading="lazy"` et `decoding="async"`, largeur/hauteur fixées (aucun saut de mise en page) ; photo entière chargée seulement à l'ouverture de la visionneuse. Même rendu des vignettes qu'aujourd'hui.
5. Export PDF de la fiche : continue d'utiliser les photos entières (qualité du document).

========================================================================
LOT 4 — CSS : retirer le mort, séparer bureau et chauffeur
========================================================================
Constat : 14 feuilles bloquantes, ≈ 640 Ko brut, pour tous les rôles ; clarte.css, screens.css, phase7bis.css viennent de l'ancien design.
1. Couverture CSS (Playwright + CDP CSS.startRuleUsageTracking) en parcourant TOUS les écrans de tous les rôles, à 390 × 844 et 1440 × 900, y compris états : feuilles, alertes, île, menus, échec, livraison A/B/C/D, signature, chargement, préparation, hors ligne, mode réduit des fenêtres, prefers-reduced-motion. Garde la liste des règles jamais utilisées dans docs/PERF.md.
2. Supprime seulement les règles jamais utilisées ET dont le sélecteur n'apparaît dans aucun fichier JS ou PHP (recherche `rg` du nom de classe, y compris classes construites dynamiquement : cherche aussi les préfixes). En cas de doute : on garde.
3. Sépare les feuilles chargées selon le rôle : commun (tokens, base, components, loader, leaflet) toujours ; bureau (menubar, ile-bureau, statistiques, partie bureau de liquid-glass) seulement pour admin/dispatcher ; chauffeur (chauffeur-lg, livraison) seulement pour chauffeur/préparateur (et quand l'admin utilise « Voir en tant que »). Ajoute les feuilles du rôle dynamiquement (<link> inséré avant l'affichage de l'écran, attente de son `load`) ; aucun flash sans style.
4. Le service worker garde toutes les feuilles en cache.
5. Captures après le lot comparées aux captures « avant » : aucune différence visible.

========================================================================
LOT 5 — Réseau : ZXing, QR, Suivi en direct
========================================================================
1. sw.js : retire de SHELL_ASSETS zxing_reader.wasm, zxing-reader.js et qrcode.js. Ils sont mis en cache au premier usage (même stratégie que les tuiles mais sans limite de nombre, cache du shell). Pour le chauffeur et le préparateur seulement : après l'accueil, au repos et en Wi-Fi ou connexion rapide (navigator.connection si disponible, sinon au repos simplement), précharge ZXing pour que le scan marche hors ligne. Le scan hors ligne doit rester possible dès la deuxième ouverture.
2. `live.today` (src/Api/Metier/Suivi.php) : calcule un ETag (sha1 du JSON de la réponse) ; si la requête envoie If-None-Match identique → 304 sans corps. Côté client (api.js / live-direct.js / menubar-donnees.js) : garde la dernière réponse et son ETag, envoie If-None-Match, et sur 304 réutilise la réponse gardée sans redessiner. Vérifie que la limite 30 requêtes/min et la file hors ligne ne sont pas affectées.
3. Barre de menus et En direct ouverts en même temps : un seul appel `live.today` partagé (vérifie le bus existant signalerEnDirectActif ; s'il reste deux appels, mutualise).

========================================================================
LOT 6 — Statistiques côté serveur
========================================================================
1. src/Services/Statistiques/Apercu.php, JOINTURE_PREPARES : remplace la jointure avec `OR` par deux requêtes réunies par UNION ALL (une par `p.tournee_id = t.id`, une par `p.tournee_id IS NULL AND t.affectation_id = p.affectation_id`) ou par une sous-requête équivalente qui utilise les index. Résultats strictement identiques (vérifie sur la base de test avant/après, chiffres égaux).
2. Même vérification pour Magasins.php et Produits.php (jointures sur preparations).
3. Cache des agrégats : avec src/Support/FileCache.php, clé = entreprise + section + période + filtres + date du jour, durée 5 minutes. Invalidation : toute fin de tournée, validation de livraison ou import de produits de l'entreprise efface son cache statistiques. Les recommandations gardent leur cache existant (stats_recos_cache).
4. Index manquants : avec EXPLAIN sur chaque requête des services Statistiques (base de test remplie par la fixture), ajoute seulement les index réellement utilisés, dans une migration idempotente database/migrations/022_index_statistiques.sql (ADD INDEX IF NOT EXISTS / vérification préalable comme les migrations 006 et 009). Note chaque EXPLAIN avant/après dans docs/PERF.md.

========================================================================
LOT 7 — Surveillance en production
========================================================================
1. Avec src/Support/RequestTiming.php et TimedPdo existants : journalise dans storage/logs/lent.log (hors dossier public, rotation à 1 Mo, 3 fichiers) toute requête API de plus de 800 ms et toute requête SQL de plus de 300 ms (action, durée, requête SQL sans valeurs des paramètres, jamais de donnée personnelle).
2. Activé par défaut, désactivable par une clé de config (ajoute-la dans config/config.example.php seulement).
3. scripts/purge.php nettoie les journaux de plus de 30 jours.

========================================================================
LOT T — Tests et mesure finale (seulement après les lots 1 à 7)
========================================================================
1. Relance scripts/mesure-perf.mjs : tableau « Après » dans docs/PERF.md à côté de « Avant », avec le gain pour chaque mesure.
   Objectifs indicatifs : chauffeur cache vide −40 % de JS téléchargé au démarrage ; long tasks de démarrage −40 % ; défilement et carte ≥ 55 images/s en profil chauffeur ; fiche de livraison < 800 Ko.
2. Captures « après » dans tests/output/perf-apres/ (mêmes écrans que le lot 0) et comparaison pixel à pixel (pixelmatch) avec les « avant » : écart signalé au-delà de 0,5 % des pixels par capture. Tout écart visible = corrige le code jusqu'à disparition.
3. Écris les nouvelles suites (modèle des suites existantes, sans réseau réel) :
   - tests/chargement-ecrans.test.mjs : au démarrage chauffeur, aucun module de screens/ bureau n'est demandé ; chaque écran du Dock de chaque rôle s'ouvre ; import refusé hors ligne → message et retour arrière ; « Voir en tant que » puis « Revenir ».
   - tests/MediasMiniatureTest.php : miniature créée à l'envoi, ≤ 360 px, droits identiques à l'original, génération à la volée pour une photo ancienne, purge des deux fichiers.
   - tests/live-etag.test.mjs + contrôles dans un test PHP existant du Suivi : 200 + ETag, puis 304 sans corps, puis 200 quand une donnée change.
   - tests/StatistiquesTest.php : chiffres identiques avant/après la réécriture des jointures sur une base de test connue, droits (admin et dispatcher oui, chauffeur et préparateur 403, autre entreprise rien), filtres période/tournée/chauffeur, état vide, pas de recommandations avant 4 semaines, cache invalidé après une fin de tournée.
4. Passe complète : `node scripts/tests-complets.mjs`. Toutes les suites OK. Si une suite casse : corrige le CODE (jamais affaiblir un test). Seule exception : un test qui vérifie la liste exacte du précache du service worker ou des <link> de index.php → mets l'attente à jour vers le nouveau comportement décrit ici et note-le.
5. Mets à jour le haut de docs/TESTS.md. Commit `test(v1.5-perf): …` et `docs: mesures de performance`.

========================================================================
COMPTE RENDU FINAL (court)
========================================================================
- Tableau Avant / Après / Gain de docs/PERF.md.
- Par lot : ce qui a été fait, fichiers modifiés, décisions prises seul et pourquoi, ce qui a été écarté (et pourquoi).
- Comparaison des captures : liste, « identique » ou écart.
- Résumé de tests-complets.txt tel quel.
- Fichiers à déposer sur IONOS (public/, src/, scripts/purge.php, database/) et migrations à appliquer dans l'ordre (au moins 022_index_statistiques.sql). Rappel : le dossier storage/logs/ doit exister et être accessible en écriture sur le serveur.
Ne pousse rien.
