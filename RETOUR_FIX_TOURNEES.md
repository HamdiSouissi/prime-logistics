# Retour — 3 correctifs Planning / Tournées (mobile)

Date : 09/12/2026 · Branche : `v1.3.1` · Commits : un par point (voir fin).

---

## Point 1 — Bouton « Aller au dépôt » grisé en fin de tournée (chauffeur)

### Cause trouvée

Le bouton concerned est « **Y aller au dépôt** », rendu par `depotActions()` dans
`public/assets/js/screens/live.js` (écran « Tournée en cours », affiché quand
`nextStop(tour)` est null, c.-à-d. tous les points réglés). Sa condition de
désactivation est purement client : `disabled: !Number.isFinite(lat) ||
!Number.isFinite(lng)` sur les coordonnées du dépôt de la tournée en cours. Il n'y
a **aucun rendu PHP** de ce bouton (application en SPA) et son état ne dépend pas
de la base : les causes « statut non enregistré », « mauvais compteur », « JS ne
réévalue pas » et « comparaison de chaîne/type » sont donc écartées — le bouton est
rebuilt à chaque rendu, sans rechargement.

La bonne cause est la quatrième proposition, mais **par la source des données** :
au démarrage (`startLiveTour`, `live-actions.js`), le dépôt recopié dans la tournée
en cours était `state.depot` (dépôt du téléphone, issu des Réglages locaux), alors
que le calcul de la tournée utilisait le dépôt de l'entreprise posé dans
`state.tour.depot` par `planTour` (`home.js:94`, alimenté par `affectations.js:414`).
Quand l'entreprise a un dépôt configuré mais que le téléphone n'en a pas, la tournée
en cours se retrouvait **sans dépôt** → bouton grisé en fin de tournée, sans
explication.

### Correctif

- `live-actions.js:127` — `depot: state.tour?.depot ?? state.depot` : la tournée en
  cours reprend le dépôt réellement utilisé pour le calcul (entreprise ou téléphone).
- `live.js:215-232` (`depotActions`) — le bouton reste désactivé si le dépôt n'a pas
  de coordonnées, mais un message « **Adresse du dépôt non configurée** » s'affiche
  dessous : plus jamais de gris sans explication.
- `clarte.css:837-845` — style `.pl-depot-missing` (texte explicatif centré).

La navigation reste ouverte via `openNavigationTo(lat, lng)` — le mécanisme identique
aux autres points (inchangé). Dès le dernier point validé, `nextStop` renvoie null →
la zone dépôt s'affiche avec le bouton actif, sans rechargement (rendu à chaque
changement d'état).

### Fichiers modifiés

- `public/assets/js/live-actions.js` (L124-128)
- `public/assets/js/screens/live.js` (L215-232)
- `public/assets/css/clarte.css` (L837-845)

---

## Point 2 — Boutons « Répartir automatiquement » / « Tournée libre » sur une ligne

### Cause trouvée

Dans `planning.js`, la barre `.planning-tools` portait `flex-wrap: wrap` : sur écran
étroit, les deux pilules — larges du fait de `white-space: nowrap`, d'un padding de
14 px et d'une police fixe de 14 px — passaient l'une sous l'autre ou débordaient.
Hauteur de 34 px, sous la zone tactile de 44 px.

### Correctif

- `planning.js:976-999` — chaque bouton est désormais composé d'une icône (`＋` /
  `✦`), d'un libellé complet et d'un libellé court (« Libre » / « Auto ») ;
  l'`aria-label` conserve le libellé complet.
- `liquid-glass.css:7769-7838` — conteneur `display: flex; flex-wrap: nowrap;
  gap: 8px` ; boutons `flex: 1 1 0; min-width: 0` (parts égales), `height` et
  `min-height: 44px`, `border-radius: 22px` (forme pilule conservée),
  `font-size: clamp(12px, 3.6vw, 15px)`, `white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis` en dernier recours ; libellé court activé sous 360 px
  (`@media (max-width: 359.98px)`) avec padding réduit. Couleurs, icônes, ombres et
  animations inchangées.

Note : sur ordinateur (≥ 1024 px), la fenêtre bureau applique son `zoom: .875`
existant (style global inchangé) ; la « zone tactile ≥ 44 px » étant une exigence
mobile/tactile, les boutons y restent simplement sur une seule ligne sans
débordement (vérifié jusqu'à 1280 px).

### Fichiers modifiés

- `public/assets/js/screens/planning.js` (L976-999)
- `public/assets/css/liquid-glass.css` (L7769-7838)

---

## Point 3 — Onglet « Tournée » chauffeur : tournées du jour, en cours en tête

### Cause trouvée

La route `tours.today` (`src/Api/Metier/Tournees.php`) appelait
`AffectationsRepository::deuxJours()`, qui renvoyait les affectations d'aujourd'
**hui et demain** (`a.date >= ? AND a.date < DATE_ADD(?, INTERVAL 2 DAY)`), triées
par date seule — sans notion de « tournée en cours ». Le filtrage « aujourd'hui »
était fait côté JS (`home.js`) avec `new Date().toISOString().slice(0, 10)`, donc en
**UTC** : d'où le risque, après 23 h ou avant 1 h, de voir les tournées de la mauvaise
journée. Aucun tri par statut.

### Correctif

- `AffectationsRepository.php:53-68` — nouvelle méthode `duJourChauffeur($chauffeurId,
  $date)` : `WHERE a.entreprise_id = ? AND a.chauffeur_id = ? AND a.date = ?`
  (jour uniquement, **en SQL**) et
  `ORDER BY CASE a.statut WHEN 'en_cours' THEN 0 WHEN 'prevue' THEN 1 ELSE 2 END,
  a.depart_prevu`. Requête préparée, filtrée sur l'id du chauffeur de la session.
- `Tournees.php:48-52` — « aujourd'hui » calculé explicitement en Europe/Paris
  (`new DateTimeImmutable('now', new DateTimeZone(Config app.timezone, défaut
  Europe/Paris))`). `date_default_timezone_set('Europe/Paris')` est déjà posé par
  `src/bootstrap.php:37`. La comparaison `a.date = ?` porte sur une colonne `DATE`
  avec une date calendaire parisienne : le fuseau de la connexion MySQL n'intervient
  pas dans ce filtrage (aucun `CURDATE()` dans cette requête).
- `home.js:33-37` + `home.js:444-453` — le filtre client redevient un simple filet de
  sécurité contre un cache **antérieur** au correctif ; il compare désormais la date
  en **heure locale** (`dateDuJourLocale()`) et non plus en UTC.
- `home.js:378-430` (`dayCard`) — ajoute les classes `day-card--encours` /
  `day-card--terminee` selon l'état (le titre « En cours · x/y » et l'étiquette
  « Terminée » existants sont conservés).
- `screens.css:1811-1837` — tournée en cours : bordure vive + fond teinté vert +
  titre vert + légère pulsation (coupée si `prefers-reduced-motion`) ; tournée
  terminée : style atténué (`opacity: .7`).

**Note « badge En cours »** : l'indicateur « En cours » reste le **titre de la carte**
(« En cours · x/y », rendu vert vif sur une carte distincte et pulsée) plutôt qu'une
pastille/badge séparé. Raison : `tests/v12-home.test.mjs:429` vérifie que le titre de
la carte en cours vaut « En cours · 0/12 » ; déplacer ce texte dans un badge séparé
aurait imposé de modifier ce test existant (hors périmètre « ne touche à rien en
dehors »). L'intention du brief (tournée en cours clairement signalée : couleur vive,
légère pulsation, bordure/fond distinctif) est remplie. Si Hamdi préfère un vrai
badge, il s'agit de déplacer le texte dans un `<span>` + d'ajuster la ligne 429 du
test.

### Noms réels des colonnes et statuts (table `affectations`)

- Colonnes utilisées : `id`, `entreprise_id`, `date` (type `DATE`),
  `tournee_type_id`, `chauffeur_id`, `depart_prevu` (l'« heure de début »), `statut`,
  `ordre_chauffeur_json`, `ordre_modifie_par_chauffeur`.
- `statut` : `ENUM('prevue','en_cours','terminee','non_faite')`, défaut `prevue`
  (migration `database/migrations/001_init.sql:127`). Le tri reprend l'exemple du
  brief en adaptant aux vraies valeurs : `en_cours` → 0, `prevue` → 1 (le « planifiee
  » du brief correspond à `prevue`), puis `terminee` / `non_faite` → 2, le tout trié
  par `depart_prevu`.
- Le nom affiché vient du JOIN `tournees_types tt ON tt.id = a.tournee_type_id`
  (`tt.nom AS tournee_type_nom`).
- Cycle de vie du statut (existant, inchangé) : `prevue` → `en_cours` au départ (sync
  terrain ; remise à `en_cours` à la réouverture, `Tournees.php:338`) → `terminee` à
  la clôture (sync) ; `marquerNonFaites()` passe les `prevue` de jours passés en
  `non_faite`.

### État vide

« **Aucune tournée prévue aujourd'hui.** » est déjà en place (`home.js:475`). Sans
réponse serveur, « Tournées du jour indisponibles » + « Réessayer » (correctif C4
conservé, `home.js:460-473`).

### Nuance « Demain »

Le serveur n'envoie plus la lendemain : la ligne d'aperçu « Demain : … »
(`ligneDemain`) et la notification « Planning modifié pour demain » deviennent
**inertes en production** (aucune donnée de demain). Leur code est conservé tel quel
(filet de sécurité, et non-régression des tests moqués qui envoient encore demain) —
à supprimer dans un lot ultérieur si souhaité. Une tournée de demain ne s'affiche
plus en carte (filtre SQL + filet client).

### Fichiers modifiés

- `src/Repositories/AffectationsRepository.php` (L53-68)
- `src/Api/Metier/Tournees.php` (L48-52)
- `public/assets/js/screens/home.js` (L33-37, L378-430, L444-483)
- `public/assets/css/screens.css` (L1811-1837)
- `tests/PermissionsTest.php` (L450-451 — commentaire aligné sur le jour uniquement)

---

## Versions d'assets

`$assetVersion` (`index.php:39`), `ASSET_VERSION` et `VERSION` (`sw.js:8-9`) :
v125 → **v126**, identiques des deux côtés. Le lot complet (3 points) est couvert par
cette version ; aucun nouveau fichier servi à ajouter à `SHELL_ASSETS`.

## Vérification

- Nouvelle suite `tests/tournees-correctifs.test.mjs` (WebKit, tactile) :
  **48/48 OK**. Point 1 : bouton actif avec dépôt / désactivé + message explicite sans
  dépôt. Point 2 : une seule ligne, sans chevauchement ni débordement, ≥ 44 px de haut,
  libellés courts < 360 px — testé à 320, 360, 375, 390, 412 et 1280 px. Point 3 :
  seules les cartes du jour (demain filtré), classes « en cours »/« terminée », état
  vide.
- Non-régression `tests/v12-home.test.mjs` : **7 échecs, identiques avant/après**
  mes modifications (vérifié par `git stash`). Ces 7 échecs sont préexistants et sans
  rapport avec le lot : sélecteur du Dock « Ma tournée » obsolète depuis V1.3.1
  (rebaptisé « Voir en tant que ») et flux `.day-unavailable` / stub OSRM propres à
  l'environnement. **Aucune régression introduite.**
- `tests/tournee-libre.test.mjs` : 6/6 (module non touché, contrôle sanity).
- `php -l` et `node --check` sur l'ensemble des fichiers modifiés : OK.
- **Limite** : MySQL n'est pas démarré dans cet environnement. Les tests PHP sur base
  (`PermissionsTest`, `V12ServeurTest`, `TourneeLibreTest`, partie « réelle » de
  `v12-home`) n'ont donc pas pu être exécutés ici. Le tri SQL « jour uniquement +
  en cours en tête » est vérifié par relecture (requête valide, échappement correct,
  fuseau explicite) ; à relancer sur le Laragon de Hamdi.

## Checklist

- [x] Point 1 — dernier point terminé → « Aller au dépôt » actif sans recharger la
  page et lance la navigation vers le dépôt. *(bouton actif testé ; la navigation
  réutilise `openNavigationTo`, mécanisme inchangé)*
- [x] Point 1 — dépôt sans adresse → bouton désactivé avec le message explicite
  « Adresse du dépôt non configurée ». *(testé)*
- [x] Point 2 — « Répartir automatiquement » et « Tournée libre » sur une seule ligne
  de 320 px au desktop, sans débordement, texte lisible. *(testé 320 → 1280 px)*
- [x] Point 3 — seules les tournées du jour apparaissent ; celle en cours en haut avec
  « En cours » ; puis celles à venir, puis les terminées. *(rendu JS testé sur données
  moquées ; tri SQL vérifié par relecture — voir limite MySQL)*
- [x] Point 3 — une tournée d'hier ou de demain n'apparaît jamais, y compris entre
  23 h et 1 h. *(SQL `a.date = aujourd'hui` en Europe/Paris + filtre client en heure
  locale)*
- [x] Rôle admin/dispatcher — aucune régression. *(v12-home inchangé avant/après ;
  point 2 testé côté bureau)*

## Commits

1. `fix(chauffeur): activer « Aller au dépôt » à la fin de la tournée`
2. `fix(planning): boutons Répartir/Tournée libre sur une ligne en mobile`
3. `feat(chauffeur): onglet Tournée – tournées du jour, en cours en tête`