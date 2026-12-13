# V1.3.3 — Compte rendu de la phase de tests (T3, T4)

Réalisé le 13/12/2026 par Claude, hors de l'agent Antigravity, sur une copie du dossier
`prime-logistics-v1.1` : PHP 8.3, MariaDB 10.11, Playwright 1.65.1 (Chromium + WebKit),
`TZ=Europe/Paris`. Base de TEST uniquement ; `config/config.php` n'a été ni lu ni modifié
(configuration de test tirée de `config.example.php`, sans clé).

## Pourquoi l'agent était bloqué en T3
L'agent n'était pas lent : il était bloqué. Dernière activité dans `storage/` à 00:43, puis plus rien
pendant plus de 50 min. Les suites JS n'ont aucun délai maximum, et `v12-home.test.mjs` et
`v13-animations.test.mjs` ne se terminent jamais. Elles se bloquent aussi sur le code d'avant la
1.3.3. Ici, chaque suite a été lancée avec un délai maximum de 4 min.

## T1, T2
Déjà validés par Hamdi, non refaits. (T1 : `map.js` et `chauffeur-lg.js`, accès au DOM protégés hors
navigateur.)

## T3 — Suites complètes

### PHP : 39 suites, 1 088 contrôles, 0 échec
AddressRecognition 32 · AiService 18 · ApiIntegration 22 · AuditSecurite 37 · Auth 31 ·
Autocomplete 15 · Conflits 17 · Domicile 11 · Ecart 11 · HistoriqueEncadrement 37 ·
HistoriqueSuppression 37 · ImportExport 22 · Meteo 19 · Migrate 19 · NotificationPush 6 ·
OptimizationReliability 11 · PerformanceRateLimit 10 · Permissions 180 · PlacesArchiveDelete 26 ·
PlanningExclusions 11 · PlanningModifier 7 · Purge 13 · Pwa 118 · ReglagesEntreprise 18 ·
Repartition 21 · RouteGeometry 13 · SearchScan 34 · Sync 19 · TimeWindow 46 ·
TourOptimizationQuality 6 · TourTypeGetOptimize 10 · TourneeLibreSansColonne 5 · TourneeLibre 17 ·
Traffic 29 · TrafficTiles 21 · TspSolver 19 · V12Serveur 59 · V13Serveur 42 · WebPush 19.

### JS : 44 suites
**29 vertes, dont les 18 de `npm test`** : backup, button-contrast (51), connectivite, dock-badges,
domicile, ecart (20), explicit-geocode (6), heure-24h (12), historique-chauffeur,
historique-suppression, history, live-tour (19), menubar (32), navigation-links, phase10, place-book,
push-resubscribe, pwa-update (4, après correction), render-stable, reorder-persist,
road-routes-arrows, route-style, stop-name-display, sync-queue (33), tournee-libre,
tournee-libre-feuille-mobile (60), tournees-correctifs (48), v11-import (11), v11-model (41).

**planning-modifier** : échoue seulement le dimanche. Un dimanche, le test choisit lundi comme
« jour de la même semaine », mais lundi est déjà la semaine suivante. Relancé avec une date de mardi :
6 contrôles, 0 échec. C'est un défaut du test lié à la date, pas du code.

**14 suites en échec, toutes déjà en échec avant la 1.3.3.** Chacune a été relancée sur le commit
`137bb3e` (origin/v1.3.1, « travaux V1.3.x en cours avant la 1.3.3 ») dans le même environnement.
Le nombre d'échecs est identique, au contrôle près : full-journey 11, install-capsule 1,
layout-responsive 11, reorder-island (arrêt brutal), route-map (arrêt brutal), v11-journey 4,
v112-lot-d 8, v12-auth 6, v12-equipe (arrêt brutal), v12-home (blocage, 10–11),
v12-planning 2, v13-animations (blocage), v13-maquette 11, webkit-sheet 1.
Ces suites vérifient l'ancien design (V1.1/V1.2, avant les refontes V1.3 et V1.3.2) : par exemple,
titre de fiche 22 px au lieu de 20 px, cran 70 % de l'ancienne feuille, maquettes `.ic`. **Aucune
régression due à la 1.3.3.** Les mettre à jour ou les retirer est une décision à prendre (voir
« Écarts »).

### Défauts trouvés et corrigés
1. `public/assets/js/screens/settings.js` : la fenêtre « À propos » du mobile et de Réglages
   affichait encore « Version 1.3.2 », écrit en dur, alors que la barre de menus affiche 1.3.3.
   Correction : la version vient maintenant de `version.js` (`VERSION_APPLI`), comme dans la barre.
   Pas de changement de `v133` : la 1.3.3 n'est pas encore déployée.
2. `tests/pwa-update.test.mjs` : le faux serveur remplaçait le texte `v117` en dur. Depuis le passage
   en v118+, il ne remplaçait plus rien, d'où 2 échecs. Il lit maintenant la version réelle de la
   page (`data-asset-version`). Les 4 contrôles et leurs valeurs attendues ne changent pas.
   Résultat : 4 contrôles, 0 échec.

### `php scripts/verifier-meteo.php` (sortie complète, environnement de test)
```
Clé OpenWeatherMap : absente
Base inaccessible : SQLSTATE[42S02]: Base table or view not found: 1146 Table 'prime_logistics.entreprises' doesn't exist
Cache météo vidé (0 fichier(s) supprimé(s)).
```
« absente » est le résultat attendu sans clé. La ligne « Base inaccessible » vient de mon
environnement, où la base principale est vide. **À relancer sur ton PC** pour avoir la sortie
avec ta vraie configuration.

## T4 — Contrôle visuel (`tests/verify-menubar.mjs`, 1440 × 900, base `prime_logistics_maquette`, admin)
24 contrôles automatiques, 0 échec, et revue visuelle de chaque capture :

| Capture | Résultat |
|---|---|
| `fermee` | Conforme : barre complète sur 32 px, aucun menu ni panneau ouvert |
| `fichier` | Conforme : flou `blur(30px)`, aucun texte de la fenêtre Planning lisible à travers le menu ; entrées grisées en `rgba(0,0,0,.28)` |
| `direct` | Conforme : barre de 4 px sous chacune des 3 lignes, pastilles « Départ 23:05 / 23:25 / 23:55 » (jamais « Départ — »), panneau flouté |
| `notifs` | Conforme : « Échec de livraison · T2 », « Tout effacer » |
| `hors-ligne` | Conforme : nuage orange barré + « Hors ligne » et bandeau « Hors ligne — les données affichées peuvent ne plus être à jour » |
| `1100` | Conforme : Météo et Trafic masqués, barre sur une seule ligne (32 px) |
| `affichage` | Conforme : ✓ sur Plan, Trafic actif, « Afficher tous les points » et « Afficher les tracés » actifs et cochés |
| `trafic` | Cas montré : **sans clé TomTom**. « Trafic (indisponible) » grisé. Écart : la notification « Trafic indisponible pour le moment » n'était plus à l'écran au moment de la capture (2,5 s après le choix) |
| `sans-traces` | Conforme pour les épingles : 49 → 1 (le dépôt reste). Les tracés n'ont pas pu être vérifiés : la base de maquette n'en dessine aucun le dimanche (tournées sans chauffeur), et aucun camion n'est en cours |
| `apropos` | Conforme : « Version 1.3.3 (v133) » |

Sans capture : aucune barre sur mobile (390 px), ni pour un chauffeur (Karim, 1440 px), ni en
« Voir en tant que » (Karim). Échap ferme les menus. ↓ ↑ déplacent le focus, → ouvre le menu voisin,
← revient au précédent. Ctrl+K ouvre la recherche des Points (« Nom, enseigne, adresse »).
Aucune erreur JavaScript.

## Fichiers à déposer sur IONOS
Ce sont les fichiers modifiés depuis `137bb3e`, `settings.js` compris. Liste établie par comparaison
avec ce commit, car je n'ai pas le compte rendu C8 sous les yeux : vérifie qu'elle couvre bien la
même base que ton dernier dépôt.
- `public/index.php`, `public/sw.js`, `public/api/index.php`
- `public/assets/css/liquid-glass.css`, `public/assets/css/menubar.css` (nouveau)
- `public/assets/js/` : `chauffeur-lg.js`, `connectivite.js`, `lg-windows.js`, `liquid-glass.js`,
  `live-actions.js`, `live-direct.js`, `map.js`, `menubar.js` (nouveau), `menubar-donnees.js`
  (nouveau), `menubar-notifs.js` (nouveau), `version.js` (nouveau), `screens/importreview.js`,
  `screens/planning.js`, `screens/settings.js`
- `src/Api/metier.php`, `src/Api/Metier/Meteo.php` (nouveau), `src/Api/Metier/TraficTuiles.php` (nouveau)
- `src/Repositories/EvenementsRepository.php`, `src/Security/OriginGuard.php`, `src/Security/Roles.php`
- `src/Services/MeteoService.php` (nouveau), `src/Services/TrafficTileService.php` (nouveau)
- `scripts/verifier-meteo.php` (nouveau)
- `config/config.php` **sur le serveur** : ajouter à la main les nouveaux blocs de `config.example.php`,
  à savoir `traffic.tiles_daily_limit` et le bloc `meteo` (`openweathermap_key`, `cache_ttl_s`),
  ainsi que la limite `meteo` dans les limites de requêtes. Aucune migration SQL.

## Écarts par rapport au document de tests
- T3 et T4 ont été faits hors de l'agent, dans un environnement Linux, et non sous Laragon.
  `verifier-meteo.php` est donc à relancer chez toi.
- **Aucun commit n'a été fait** : je n'ai pas accès à git sur ton PC. Les fichiers sont déposés dans
  le dossier. À committer : `fix(reglages): version À propos lue dans version.js` (`settings.js`),
  `test(pwa): version de la page lue dynamiquement` (`pwa-update.test.mjs`) et
  `test(barre-menus): contrôle visuel v133` (`verify-menubar.mjs`).
- `verify-menubar.mjs` n'existait pas dans le dépôt (le script de l'agent était hors du projet) :
  il a été réécrit, avec un délai maximum par étape.
- 14 suites JS anciennes : **archivées** dans `tests/archive/` (décision de Hamdi, 13/12). Passe complète désormais avec `node scripts/tests-complets.mjs` (4 min max par suite) : 69 suites, 68 OK ; seul `planning-modifier` échoue, et seulement le dimanche (choix de date du test, à corriger en phase de tests).
