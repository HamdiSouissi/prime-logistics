# V1.3.3 — Phase de tests (barre de menus + correctifs C1 à C8)

Branche `v1.3.3`. Lis `AGENTS.md` et respecte-le : base de TEST uniquement (jamais la base principale), `config/config.php` interdit, un commit par lot, jamais de `git push`. Le développement est terminé : **tu ne changes aucune fonctionnalité**. Tu ne modifies du code applicatif QUE pour corriger un défaut trouvé par un test, et tu le signales.

Règle absolue : **un test existant n'est jamais affaibli** (pas d'assertion retirée, de valeur attendue changée pour coller au résultat ni de test sauté). Si un test échoue, tu cherches la cause dans le code. Si la correction demande une décision métier, tu t'arrêtes et tu poses UNE question courte.

## T1 — Défaut déjà connu : `dock-badges.test.mjs`
Erreur : `TypeError: document.body.classList.contains is not a function`, levée depuis `map.js`, importé par `menubar.js`. Le test s'exécute sous Node avec un faux `document`.
Correction dans le CODE (pas dans le test) : dans `map.js`, tout accès à `document.body.classList.contains(...)` exécuté au chargement du module, ou par une fonction que la barre appelle, devient prudent : `typeof document !== 'undefined' && typeof document.body?.classList?.contains === 'function' && document.body.classList.contains(...)`. Même règle pour les autres accès au DOM exécutés au chargement de `menubar.js`, `menubar-donnees.js` et `menubar-notifs.js` (`rg -n "document\.|window\." <fichier>`, seulement le code de premier niveau). Aucun changement de comportement dans le navigateur.
Commit : `fix(barre-menus): modules chargeables hors navigateur (dock-badges)`.

## T2 — Tests manquants à écrire
Sur le modèle des tests existants (même style d'assertions, aucun appel réseau) :
1. `tests/MeteoTest.php` : un contrôle par `raison` (C8) : `sans_cle`, `sans_depot`, `cle_refusee` (401), `quota` (429), `http_500`, `reseau` (exception levée par le client HTTP simulé), `reponse_invalide` (JSON sans `main.temp`). Ajoute aussi : la raison est conservée dans le cache ; le message journalisé pour `reseau` ne contient jamais la clé (exception dont le message contient `appid=SECRET123` → le journal ne contient pas `SECRET123`).
2. `tests/menubar.test.mjs` : vérifie que les cas C3 sont présents (`HH:MM:SS` → « Départ 05:30 », date-heure complète → heure, valeur vide → « Pas partie ») et ajoute-les s'il en manque. Ajoute `traficMin = 9` pour `plan.trafficDelayS = 540` (C4) s'il n'y est pas.
3. `tests/TrafficTilesTest.php` existe déjà (C6) : relis-le, et ajoute seulement ce qui manque parmi : sans session → refus ; rôle chauffeur → refus ; zoom 9 et zoom 19 → 400 ; x hors limite → 400 ; 2 appels identiques → 1 seul appel TomTom ; plafond atteint → 204 ; sans clé → 204 ; la clé n'apparaît jamais dans une réponse.
4. `tests/OriginGuard` (dans `AuditSecuriteTest.php` ou `PermissionsTest.php`, là où l'origine est déjà testée) : `passesImage()` accepte `Sec-Fetch-Site: same-origin`, refuse `cross-site`, refuse une origine étrangère, et `passes()` (appels JSON) garde exactement son comportement.
5. Un test serveur pour C4 existe-t-il déjà dans `V13ServeurTest.php` (événement `depart` avec `trafic_retard_s: 540` → `live.today` renvoie `plan.trafficDelayS = 540`, et `plan.legs = []` sans `legs`) ? Sinon, ajoute-le.
Commit : `test(barre-menus): couverture météo, trafic, origine et données de la barre`.

## T3 — Suites complètes
Commandes : 10 premières lignes de `docs/TESTS.md`.
1. Toute la suite PHP (`tests/*Test.php`) puis toute la suite JS (`tests/*.test.mjs`, avec le serveur local si les suites le demandent).
2. Objectif : **0 échec**. Pour chaque échec : cause, correction du code, nouvelle exécution de la suite concernée. Note chaque correction dans le compte rendu.
3. Lance `php scripts/verifier-meteo.php` en local et copie sa sortie COMPLÈTE dans le compte rendu (elle n'affiche jamais la clé). S'il n'y a pas de clé en local, le résultat attendu est « absente » : c'est normal, ne crée pas de clé.

## T4 — Contrôle visuel (une seule passe, Playwright, base de TEST)
Reprends ton script `verify-menubar.mjs` (base `prime_logistics_maquette`, admin), en 1440 × 900 sauf mention contraire. Captures dans `tests/output/menubar-v133-*.png` (remplace les anciennes) :
| Capture | Ce qui doit se voir |
|---|---|
| `fermee` | Barre complète, aucune fenêtre ni bouton sous la barre |
| `fichier` | Menu Fichier ouvert : **aucun texte de la fenêtre Planning lisible à travers le menu**, seulement un flou ; entrées grisées en gris clair |
| `direct` | Panneau Suivi en direct : **une barre de progression de 4 px sous chaque ligne**, pastilles « Départ 05:30 » (heure réelle, plus jamais « Départ — ») ou « Pas partie », aucune épingle lisible à travers le panneau |
| `notifs` | Panneau Notifications |
| `hors-ligne` | Nuage orange barré + « Hors ligne » |
| `1100` | Largeur 1100 px : Météo et Trafic masqués, rien sur deux lignes |
| `affichage` | Menu Affichage ouvert : Plan / Trafic actifs (✓ sur Plan), « Afficher tous les points » et « Afficher les tracés » actifs et cochés |
| `trafic` | Trafic choisi : calque trafic visible ; sans clé TomTom en local, entrée « Trafic (indisponible) » grisée et notification « Trafic indisponible pour le moment » (dis lequel des deux cas tu montres) |
| `sans-traces` | Points et tracés décochés : plus d'épingles de points ni de lignes ; dépôt et camions toujours visibles |
| `apropos` | Fenêtre « À propos » : « Version 1.3.3 (v133) » |
Vérifie aussi, sans capture : rien de la barre sur mobile (390 px), en chauffeur, ni en « Voir en tant que » ; Échap ferme les menus ; flèches ↑ ↓ ← → dans les menus ; Ctrl+K ouvre la recherche des Points.
Commit (script de vérification seulement, pas les captures si `tests/output` est ignoré par git) : `test(barre-menus): contrôle visuel v133`.

## Compte rendu final (`/pl-rapport`), court
- T1 : fichier(s) corrigé(s) ;
- T2 : nombre de contrôles ajoutés par fichier ;
- T3 : résultat de chaque suite PHP et JS (nombre de contrôles / échecs), et chaque défaut trouvé avec sa correction ;
- sortie complète de `verifier-meteo.php` ;
- T4 : la liste des captures et, pour chacune, « conforme » ou l'écart constaté ;
- liste COMPLÈTE et à jour des fichiers à déposer sur IONOS (celle du compte rendu C8, plus les fichiers corrigés pendant les tests) ;
- tout écart par rapport à ce document.

Ne pousse rien. Hamdi poussera `v1.3.3` lui-même.
