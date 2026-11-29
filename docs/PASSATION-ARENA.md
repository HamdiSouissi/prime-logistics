# Passation Arena — reprise Prime Logistics (2026-11-28)

Document destiné au prochain agent (« Big Pickle ») qui reprend le travail. Il résume
l'état, les décisions prises seules, et ce qui reste à vérifier. **Lire entièrement
avant de toucher au code.**

## Branches et commits

- Branche de session : `arena/dcf6da55-prime-logistics`, partagée de `master` en
  `56ba4ac`. Elle porte quatre commits poussés (`git push -u origin <branche>` après
  chacun) :
  1. `25e5cfc` **Arena P0 — correctifs bloquants**
  2. `f8c9cdc` **Arena P1 — conformité design Clarté iOS**
  3. `b210160` **Arena P2 — Phase 11**
  4. `arena/doc` **Arena — documentation et passation** (ce lot)
- **Jamais** : pousser `master`, créer un tag, fusionner. Travailler uniquement sur
  `arena/dcf6da55-prime-logistics`.

## Contexte

L'application est une PWA mobile de planification de tournées : PHP 8.1+ natif
(pas de framework, pas de base de données), JS ES modules natif, Leaflet,
IndexedDB + localStorage. Toutes les données vivent sur le téléphone ; l'API JSON
sans état est dans `public/api/index.php`. Les spécifications sont dans `docs/` :
`MESSAGE-Phases-8bis-11-Big-Pickle.md` (arbitrages A1–A14, **authoritative en cas de
conflit**) et `DESIGN-D-Clarte-iOS.md` (**spécification visuelle**, §4 marqueurs/tracés,
§5.1 à §5.9 écrans).

## Ce qui a été fait (résumé)

**P0 (bloquants) :** `use ($buildRouting)` ajouté aux closures `optimize`/`predict`/
`route` de `public/api/index.php` + test d'intégration API
(`tests/ApiIntegrationTest.php` + faux OSRM `tests/support/fake-osrm.php`) ; prévision
figée au démarrage (`freezePrediction` dans `live-tour.js`) et écart affiché par
rapport à cette référence figée ; carte en tournée reprenant le plan actif ; écran
Tournée en cours réécrit (4 actions sur une ligne à 64 px, « Échec » possible depuis
« En route ») ; Historique avec bouton fermer et calendrier toujours visible ; fin de
tournée (« Voir l'historique » direct, écart vs prévision figée, chronologie
« Non visités », marqueur distinct) ; bouton fermer des réglages protégé des gestes
du panneau.

**P1 (conformité DESIGN) :** Tournée prête (carte 4 chiffres `ui/stats.js`, Départ
modifiable souligné, boutons verre « ‹ Modifier »/« Recalculer » sur la carte) ;
Tournée en cours (pastille progression) ; **Échec = écran dédié** (`screens/failure.js`,
radiogroup motifs §5.4) ; Fin de tournée (bouton fermer) ; Historique (§5.8 :
calendrier lundi → dimanche, aujourd'hui rouge, jour sélectionné noir, écart
rouge/vert) ; Réglages (contrôle segmenté Waze | Plans | Google Maps) ; Accueil
(§5.1/A14 : carte Arrêts · Départ · Distance · Fin prévue) ; Ajouter (bouton effacer
à droite du bouton caméra 40 px).

**P2 (Phase 11) :** « Prévu · Réel » par arrêt dans la chronologie du détail ;
export/import JSON **complets** (historique + carnet + apprentissage + réglages) avec
**fusion par id** et **résumé de pré-validation** avant confirmation
(`public/assets/js/backup.js`) ; lignes « Prévisions » (nombre de tournées apprises)
et « Réinitialiser l'apprentissage » (confirmation) dans les Réglages ; légende
« Durées apprises » dès 5 tournées dans Tournée prête ; test des 50 tournées fictives
(calendrier fluide).

**Version :** `prime-v25` / `v25`, alignée ensemble dans `public/index.php`,
`public/sw.js`, `README.md`, `tests/PwaTest.php`, le repli de `app.js` et la sonde
`tests/touch-sheet.test.mjs`. Toute modification CSS/JS doit faire passer la version
**ensemble**.

## Fichiers clés

- `public/api/index.php` — routeur JSON (actions `optimize`, `predict`, `route`,
  `geocode`, `resolve_address`, `search_addresses`, `parse-addresses`, `summary`,
  `ping`).
- `public/assets/js/app.js` — orchestration, rendu des 8 écrans + Échec, bandeau,
  boutons verre, état.
- `public/assets/js/state.js` — état et `SCREENS` (`HOME, ADD, TOUR, LIVE, SUMMARY,
  HISTORY, SETTINGS, FAILURE`).
- `public/assets/js/screens/` — un fichier par écran : `home.js`, `add.js`,
  `tour.js`, `live.js`, `summary.js`, `history.js`, `settings.js`, `failure.js`.
- `public/assets/js/live-tour.js` — modèle Tour immuable, `freezePrediction`,
  `recomputeTotals`, `applyStopAction`.
- `public/assets/js/live-actions.js` — actions terrain (`startLiveTour`,
  `markArrived`, `markDone`, `markFailed`, `finishLiveTour`, `recalculateTraffic`).
- `public/assets/js/map.js` — rendu Leaflet (marqueurs, tracé des segments,
  repli géométrie).
- `public/assets/js/backup.js` — sauvegarde complète (export/import, fusion par id,
  résumé).
- `public/assets/js/core/learning.js` — apprentissage local des durées.
- `public/assets/js/core/prediction.js` — recalcul local de la prévision.
- `public/assets/css/tokens.css` — jetons « Clarté iOS » (source de vérité visuelle).
- `tests/` — suites PHP (`php -l` + lancement) et Node (`node --test`).

## Comment vérifier (à faire sur un environnement avec PHP)

1. `php -l` sur tous les `.php` ; `node --check` sur tous les `.js` modifiés.
2. `node --test tests/live-tour.test.mjs tests/history.test.mjs tests/place-book.test.mjs tests/backup.test.mjs tests/route-style.test.mjs tests/phase10.test.mjs` — 45 tests attendus, 0 échec.
3. `php tests/ApiIntegrationTest.php` — **écrit mais jamais exécuté** (pas de PHP dans
   le sandbox Arena). Il lance un faux OSRM local (`tests/support/fake-osrm.php`) et
   `php -S -t public`, puis asserter `ok:true` et la forme des réponses de `ping`,
   `optimize`, `predict`, `route`.
4. Les suites WebKit/PHP existantes (`add-phase9`, `address-layout`,
   `button-contrast`, `explicit-geocode`, `known-place-swipe`, `layout-responsive`,
   `route-map`, `touch-sheet`, `visual-phase8bis`, `webkit-sheet`) lancent
   `php -S` ou un navigateur : elles doivent être lancées sur l'environnement de
   développement du client.
5. `git diff --check` — doit être vide.
6. Preuves visuelles : capturer chaque écran à **390 × 844 et 360 × 780** dans
   `docs/preuves/arena/`. **Impossible dans le sandbox Arena** (Playwright non
   installable) : à faire par le client ou sur un environnement avec navigateur.

## Points non vérifiés (à valider par le client)

- **Test d'intégration PHP P0-1** : écrit, non exécuté (pas de PHP dans le sandbox).
- **Captures d'écran** : non produites (pas de navigateur).
- **iPhone réel** : comportement WebKit, panneau, gestes, installation PWA — non
  testé dans le sandbox.
- **TomTom avec vraie clé**, **Gemini**, **réseau réel** (IGN, Photon, OSRM) : non
  testés dans le sandbox.
- Les 10 suites WebKit/PHP échouent dans le sandbox pour cause environnementale
  (`spawn php ENOENT` / `ECONNRESET`), pas pour une régression de code.

## Décisions prises seules (à valider)

- L'écart de fin de tournée se calcule par rapport à `endAtPredicted` **figée au
  démarrage** (A5) et s'affiche en minutes, rouge en retard, vert en avance.
- « Échec » est possible dès « En route », avec un **écran dédié** (pas une feuille
  d'action) : radiogroup 5 motifs, note facultative, annulation par le bouton fermer
  ou le bouton « Retour ».
- Les actions terrain sont **4 boutons sur une seule ligne** à 64 px (DESIGN §5.3).
- Le calendrier historique affiche l'écart « prévu HH:MM · ±X min » (rouge/vert) sur
  chaque ligne de tournée du jour.
- L'export/import est **complet** (historique + carnet + apprentissage + réglages)
  et l'import **fusionne par id** : un doublon remplace l'existant, jamais de
  doublon ; un résumé s'affiche avant la confirmation.
- L'apprentissage expose un compteur (« Prévisions » dans Réglages) et une
  réinitialisation confirmée.
- L'icône « Non visité » sur la carte est un tiret gris dans un cercle pointillé,
  distincte de la livraison (DESIGN §4).
