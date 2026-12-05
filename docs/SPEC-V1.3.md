# Spécification V1.3 — Suivi en direct (mobile)

Mission du jour, appliquée par DeepAI Code. Le design (Liquid Glass, admin/dispatcher)
est déjà validé : `docs/DESIGN-Mobile-Dispatcher-LiquidGlass.md`, sections « Suivi en
direct » et « Détail d'une tournée en cours ». Le chauffeur garde le design « Clarté ».

## Règles
- Développement uniquement, aucun fichier de test.
- Aucune bibliothèque ajoutée, PDO requêtes préparées, `entreprise_id` sur chaque requête.
- Jamais de valeur inventée : final inconnue = affichée « — » ou masquée.
- **RGPD** : la position n'est envoyée que pendant une tournée démarrée et non terminée ;
  le serveur ne garde **que la dernière position** (aucun historique) et l'efface à la fin
  de la tournée (événement `fin_tournee`, SyncService).
- Cache PWA v43 en fin de mission (sw.js + index.php).

## Migration `database/migrations/003_suivi_direct.sql`
- `tournees` : `duree_prevue_s`, `distance_prevue_m`, `fin_prevue`, `derniere_lat`,
  `derniere_lng`, `derniere_position_le`.
- `utilisateurs` : `telephone VARCHAR(40) NULL`.
- `php scripts/migrate.php` applique la migration sur une base déjà en 002.

## Actions API (`public/api/business.php`)

### `tours.position` — POST, tout rôle (rate_limit 10/min, CSRF) (V1.3)
Corps : `{ tourId, lat, lng, at (ISO, facultatif), fin_prevue (ISO, facultatif),
en_pause (bool, facultatif) }`.
- Refusée (403) si la tournée n'existe pas ou n'appartient pas à l'appelant ;
  409 `TOUR_NOT_STARTED` si elle n'est pas démarrée ; 409 `TOUR_FINISHED` si elle est
  déjà terminée. RGPD : le serveur stocke la position uniquement dans ces trois cas.
- Pas de rejeu : si `at` est plus ancien que `derniere_position_le`, la position est
  ignorée (réponse `{ kept: true, at }` sans écriture).
- Effet : `derniere_lat`, `derniere_lng`, `derniere_position_le` (+ `fin_prevue` si fournie).
- `en_pause` est accepté mais non stocké : l'état de pause vient des événements
  `pause` / `reprise` de `tours.sync` (table `pauses`).

### `live.today` — GET, admin et dispatcher uniquement (30/min)
Tournées du jour de l'entreprise (fuseau `Europe/Paris`) et affectations du jour pas
encore démarrées. Pour chaque tournée :
- `id`, `statut` (`pas_partie` | `en_cours` | `terminee`) ;
- `chauffeur` `{ id, nom, initiales, telephone }` ;
- `tournee_type` `{ id, nom }` ;
- `depart_prevu`, `depart_reel`, `fin_reelle` ;
- `en_pause` + `pause_depuis` (pause sans fin dans `pauses`) ;
- `compteurs` `{ total, livres, echecs, sautes }` ;
- `fin_prevue` (envoyée par `tours.position`, sinon nulle) ;
- `fin_planifiee` = `depart_reel + duree_prevue_s + pauses terminées` (nulle si la durée
  prévue est inconnue) ;
- `ecart_min` = `fin_prevue − fin_planifiee` arrondi en minutes (null si inconnue) ;
- `position` `{ lat, lng, le, age_s }` ou null si absente ou datée de plus de 10 min ;
- `arrets` ordonnés `{ id, position, nom, adresse, lat, lng, statut, arrivee_prevue,
  arrivee_reelle, fin_sur_place, motif_echec }` avec `statut` en `a_venir` / `livre` /
  `echec` / `saute`.
Pour une affectation non démarrée : entrée `affectation-<id>`, statut `pas_partie`,
compteurs à zéro, arrets vides, `depart_prevu` pris dans l'affectation.

### `users.create` / `users.update` — champ `telephone`
Facultatif, 40 caractères max, vide = retiré. `users.list` renvoie `telephone`.

### `auth.login` — option `rester_connecte` (Lot C)
- Paramètre booléen facultatif `rester_connecte` (défaut `true`).
- `true` : cookie persistant 30 jours et session glissante 30 jours.
- `false` : cookie de session sans durée (`expires = 0`) et session serveur limitée à 12 heures (sans glissement).

### `tourtypes.stats` — GET, admin et dispatcher uniquement (60/min) (Lot C)
Lecture seule (chauffeur → 403). Renvoie `{ stats: [...] }` trié par nom de tournée type :
- `id`, `nom`, `points_actifs`, `points_sautes` ;
- `jours_habituels` (jours ISO affectés ≥ 2 fois sur les 4 dernières semaines) et `jours_habituels_texte` (`Lun → Ven` si ≥ 3 jours consécutifs, sinon `Lun · Mer · Ven`) ;
- `chauffeurs_habituels` (`[{ id, nom }]`, 2 max sur les 4 dernières semaines) ;
- `duree_estimee_s` et `source` (`historique` : moyenne des 4 dernières tournées réelles terminées ; sinon `calcul` : durées sur place entreprise + trajets dépôt → points → dépôt × 1,3 à 25 km/h).

## Limitation (config.example.php)
```php
'tours.position' => 10,
'live.today'     => 30,
```