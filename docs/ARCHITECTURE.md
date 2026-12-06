# Architecture — Prime Logistics V1.3.1

## Principe (V1.3.1)

- **Serveur** : PHP 8.3 natif, MySQL via PDO (requêtes préparées, `src/Repositories/` imposent `entreprise_id`).
  Mode sans base (bloc `db` absent) = fonctionnement V1.1 sur le téléphone seul.
- **Point d'entrée API** : `public/api/index.php` — en-têtes de sécurité, routeur, garde unique
  (OriginGuard → méthode POST → action déclarée → session → mot de passe temporaire → lecture seule
  « Voir en tant que » → rôle `Roles::ACTIONS` (fail-closed) → CSRF `Roles::ECRITURE` → RateLimiter).
- **Routes par domaine** (audit ARC-02), hors de la racine web :
  `src/Api/routes-compte.php`, `routes-geo.php`, `routes-routage.php`, `routes-ia.php`, `routes-fichiers.php`
  et l'API métier `src/Api/Metier/` (Lieux, Migration, TourneesTypes, Planning, Tournees, Suivi,
  Historique, Comptes, Reglages, Repartition ; aides partagées dans `Commun.php`).
- **Écritures multi-tables** en transaction (`Repository::enTransaction`, réentrant) : synchronisation,
  tournées types, copie de semaine, reprise du téléphone.
- **Base injoignable** : réponse `503 DATABASE_UNAVAILABLE` (plus de bascule en mode sans compte).
- **Tâches planifiées** : `scripts/backup-db.php` (sauvegarde chiffrable) et `scripts/purge.php` (RGPD + fichiers).
- **Client** : modules ES natifs, état en mémoire + `localStorage`/IndexedDB, purgés à la déconnexion.

Les sections suivantes décrivent les flux historiques (V0 → V1.1), toujours en place.

## Principe (V0, historique)

API JSON sans état côté serveur ; tout l'état utilisateur reste dans `localStorage`. Le serveur ne conserve ni tournée ni donnée personnelle. Les dépendances vont toujours du handler HTTP vers les services, jamais l'inverse.

## Flux IA (Phase 6)

```mermaid
flowchart LR
  A[Texte collé] --> B[ai-sanitize.js sur le téléphone]
  B -->| texte nettoyé | C[POST parse-addresses]
  C --> D[OriginGuard + RateLimiter ai]
  D --> E[TextSanitizer côté serveur]
  E --> F{AiService.enabled ?}
  F -->|non| L[local]
  F -->|oui| G[Groq]
  G -->|échec| H[Gemini]
  H -->|échec| L
  G -->|réponse| I[AddressGuard : nombres et mots présents dans la source]
  H -->|réponse| I
  I -->|invention| L
  I -->|valide| J[Adresses normalisées + source]
  L --> K[Réponse : addresses, source, provider]
  J --> K
```

Le résumé suit un chemin séparé, déclenché **après** l'affichage de la tournée : `screens/tour.js` → `POST summary` → `AiService::summary()` → Groq → Gemini → `null` si indisponible. En cas d'échec, le slot `data-ai-slot` reste masqué et aucun message n'est affiché. L'ordre de passage est toujours calculé par le TSP ; l'IA ne participe jamais à la décision.

### Contrat `parse-addresses`

| Champ | Type | Description |
|---|---|---|
| `data.addresses` | `string[]` | Adresses propres, une par ligne. |
| `data.source` | `string` | `ai` si tout vient du fournisseur, `local` si le découpage local a pris le relais. |
| `data.provider` | `string` | `groq`, `gemini` ou `local`. |

### Contrat `summary`

| Champ | Type | Description |
|---|---|---|
| `data.summary` | `string` | Une phrase courte en français, au maximum 200 caractères. |
| `data.source` | `string` | Toujours `ai` quand la réponse existe. |
| `data.provider` | `string` | `groq` ou `gemini`. |

Échec : `503 SUMMARY_UNAVAILABLE`. Les entrées sont validées serveur (`text` ≤ 4 000 caractères ; 1 à 25 libellés de ≤ 200 caractères). Les actions sont protégées par `OriginGuard` et par le quota `rate_limit.ai` (10/min/IP), comme les autres actions métier.

## Flux de l'optimisation (Phase 4)

```mermaid
flowchart LR
  A[Home JS] -->|POST optimize| B[public/api/index.php]
  B --> C[OriginGuard + RateLimiter]
  C --> D[Validation dépôt + arrêts]
  D --> E[OptimizationService]
  E -->|matrice| F[OsrmClient]
  F -->|GlobalThrottle osrm| G[(OSRM table)]
  E -->|résolution| H[TspSolver]
  H --> I{arrêts <= exact_max}
  I -->|oui| J[Held-Karp]
  I -->|non| K[Plus proche voisin multi-départs + 2-opt / Or-opt]
  E -->|tracé| F
  F -->|GlobalThrottle osrm| L[(OSRM route)]
  E --> M[Réponse JSON : ordre, séquence, tronçons, distance, durée, géométrie]
```

## Modules

| Module | Responsabilité | Ne dépend pas de |
|---|---|---|
| `public/api/index.php` | Validation des entrées, codes d'erreur HTTP, protections | Logique de routage |
| `OptimizationService` | Orchestration, contrôle des cellules nulles, séquence dépôt en premier/dernier | HTTP et configuration |
| `RoutingProvider` | Interface `matrix()` / `route()` | Implémentation concrète |
| `OsrmClient` | Appels OSRM, throttle global, validation des réponses | TSP |
| `TspSolver` | Held-Karp (≤ 14), heuristique multi-départs avec 2-opt / Or-opt, mesure du temps | Réseau et HTTP |
| `GlobalThrottle` | Verrou fichier partagé, 1 requête/seconde par service | Fournisseur de routage |
| `home.js` | Appel API et transformation en modèle d'écran | Logique de calcul |
| `TextSanitizer` | Retrait local des données personnelles avant tout appel IA | Fournisseurs externes |
| `AiService` | Chaîne Groq → Gemini → local, contrôle anti-invention, résumé | Ordre de passage (TSP) |
| `AddressGuard` | Refus des nombres et mots absents du texte source, codes postaux dérivés autorisés | Réseau et HTTP |
| `ArrondissementNormalizer` | Conversion certaine des arrondissements connus avant géocodage | Fournisseurs externes |
| `AddressQuerySimplifier` | Requête de secours unique (rue + code postal ou rue + ville) | Réseau |
| `NominatimClient` | Normalisation, secours, throttle global, cache 30 jours, biais dépôt | Interface HTTP |
| `PhotonClient` | Suggestions pendant la frappe, cache 24 h, verrou distinct, 5 résultats maximum | Interface HTTP, configuration |
| `autocomplete.js` | Debounce 300 ms, annulation réseau, `listbox`, coordonnées directes à la sélection | `api.js`, `geo.js`, écran Ajouter |
| `pwa.js` / `sw.js` | Installation, mise à jour proposée, coquille hors ligne, API et autocomplétion exclues du cache | Données de tournée (localStorage) |
| `AiRequestJournal` | Trace du texte sortant en `dev`, sans clé | Réponse HTTP |
| `ai-sanitize.js` | Nettoyage sur le téléphone avant l'appel à notre API | Réseau |
| `geo.js` | Position en mémoire, visibilité, refus mémorisé, biais de recherche | État applicatif et serveur |
| `ui/keyboard.js` | Maintien du champ actif dans son panneau, page immobile | Carte et géolocalisation |
| `ui/sheet.js` | Panneau bas à trois crans, Pointer Events, aimantation, clavier | État applicatif (position locale au module) |
| `map.js` | Marqueurs, tracé, marges de cadrage mesurées sur la zone visible | Crans du panneau (abonnement via `onSheetPositionChange`) |

## Cas de panne

- OSRM absent ou réponse invalide → 503 `ROUTING_UNAVAILABLE`, message français sans trace.
- Cellule nulle dans la matrice → 422 `UNREACHABLE_ADDRESS` avec le libellé de l'arrêt.
- Entrées invalides → 400 `INVALID_TOUR`.
- Origine refusée → 403 ; quota dépassé → 429 ; ces contrôles s'appliquent avant tout appel sortant.
- Adresse inaccessible → 422 `UNREACHABLE_ADDRESS` avec `error.details.stop_id` et `error.details.stop_label` pour la mise en évidence dans l'interface.

## Contrat de réponse `optimize`

Succès (`200`) : `{"ok": true, "data": {...}}`. Les champs sont exactement :

| Champ | Type | Description |
|---|---|---|
| `order` | `number[]` | Indices des arrêts dans l'ordre de passage, relatifs au tableau `stops` envoyé. |
| `sequence` | `string[]` | Identifiants ordonnés ; commence et finit toujours par `"depot"`. |
| `stops` | `object[]` | Arrêts réordonnés : `id`, `label`, `lat`, `lng`. |
| `legs` | `object[]` | Un tronçon par déplacement, y compris le retour au dépôt. **Chaque tronçon contient `duration_s` et `distance_m`**, ainsi que `from` et `to`. |
| `distance` | `number` | Distance totale du tracé OSRM, en mètres. |
| `duration` | `number` | Durée totale du tracé OSRM, en secondes, sans trafic en temps réel. |
| `geometry` | `number[][]` | Points du tracé `[lng, lat]`, dépôt inclus aux deux extrémités. |
| `method` | `string` | `single`, `exact` ou `heuristic`. |
| `computation_ms` | `number` | Temps de résolution TSP côté serveur. |
| `estimated_duration` | `number` | Durée totale calculée depuis la matrice, en secondes. |
| `estimated_distance` | `number` | Distance totale calculée depuis la matrice, en mètres. |
| `osrm_calls` | `number` | Toujours 2 : `table` puis `route`. |

Exemple minimal pour un arrêt :

```json
{
  "ok": true,
  "data": {
    "order": [0],
    "sequence": ["depot", "s1", "depot"],
    "stops": [{"id": "s1", "label": "Place Bellecour", "lat": 45.7577, "lng": 4.8324}],
    "legs": [
      {"from": "depot", "to": "s1", "duration_s": 540, "distance_m": 3100},
      {"from": "s1", "to": "depot", "duration_s": 552, "distance_m": 3100}
    ],
    "distance": 6200,
    "duration": 1092,
    "geometry": [[4.8358, 45.7651], [4.8324, 45.7577], [4.8358, 45.7651]],
    "method": "single",
    "computation_ms": 0,
    "estimated_duration": 1092,
    "estimated_distance": 6200,
    "osrm_calls": 2
  }
}
```

Les tronçons sont donc fournis pour chaque déplacement : l'écran de tournée peut afficher `+ 9 min` par arrêt sans second appel réseau. `duration_s` et `distance_m` proviennent de la matrice OSRM utilisée pour l'optimisation ; `duration` et `distance` proviennent du tracé OSRM retourné.

## Flux PWA (Phase 7)

```
index.php → manifest.json + icônes versionnées
          → app.js → pwa.js → register('/sw.js')
                           ├─ updatefound → toast « Nouvelle version disponible · Recharger »
                           ├─ beforeinstallprompt → bouton discret (Android)
                           ├─ iPhone/Safari → guide « Partager → Sur l’écran d’accueil → Ajouter »
                           └─ QR local (`qrcode-generator`) → `?src=qr` → guide d'installation

index.php (avant modules)
  └─ #app-loader → fond #0A0A0A, logo blanc 260 px, rail aligné, camionnette dans les bords, pourcentage fixe, 2 s min → fondu 300 ms
       └─ loader.js → tâches fonts/map/state/worker, progression réelle plafonnée au temps écoulé, theme-color noir puis blanc

sw.js prime-v5
  ├─ install  → cache `prime-v5-shell` (HTML, CSS, JS dont geo.js et keyboard.js, polices, Leaflet, marque, icônes, offline.html)
  ├─ activate → suppression des anciens caches `prime-*`, `clients.claim()`
  ├─ /api/*   → `fetch(request)` direct, jamais de cache
  ├─ tuiles   → réseau d'abord, cache `prime-v5-tiles` plafonné à 200
  └─ navigation → réseau d'abord, secours coquille puis offline.html
```

`app.js` persiste `depot`, `stops` et `tour` dans `localStorage` (`prime-logistics-v0:dev` ou `:prod`). Au démarrage hors ligne, `state.offline = true` : la dernière tournée reste accessible depuis le bouton d'en-tête « Voir la dernière tournée », et les actions qui appellent l'API sont désactivées dans l'interface. Le service worker n'est pas nécessaire au fonctionnement en ligne : sans HTTPS ou sur un navigateur qui ne le supporte pas, l'application reste utilisable.

## Points d'extension prévus

- Recette client sur téléphone réel et mise en ligne (Phase 8 prête, configuration de production à renseigner).
- Montée en charge : remplacer OSRM public par une instance dédiée via `osrm.base_url`, sans toucher au solveur.
- Remplacer le résumé IA par un modèle local embarqué sans changer le contrat `summary`.

## V1.2 : base, sessions, synchronisation

**MySQL et migrations.** Le bloc `db` de `config/config.php` active le mode compte ; absent, l'application reste en V1.1 sans compte. Connexion PDO unique (`src/Support/Database.php` : exceptions, `EMULATE_PREPARES` false, `utf8mb4`), requêtes préparées uniquement. Schéma dans `database/migrations/*.sql`, rejouables dans l'ordre et tracées dans `schema_migrations` (`php scripts/migrate.php`) : `entreprises`, `utilisateurs`, `sessions`, `tentatives_connexion`, `lieux`, `tournees_types`, `tournees_types_lieux`, `affectations`, `tournees`, `arrets`, `pauses`, `evenements`. Un dépôt par agrégat dans `src/Repositories/` reçoit l'`entreprise_id` de la session et l'impose dans chaque requête (isolation par entreprise, jamais déduite d'une entrée du client).

**Sessions par cookie et CSRF.** `auth.login` pose le cookie `pl_session` (jeton aléatoire 32 octets, `HttpOnly`, `Secure` hors localhost, `SameSite=Lax`) ; seul son hash SHA-256 est stocké, expiration 30 jours glissants avec rafraîchissement d'activité. Toute écriture exige l'en-tête `X-CSRF-Token` (jeton de session renvoyé par `auth.me`). Limitation : 5 échecs par e-mail ou par IP en 15 minutes. `.htaccess` refuse le web hors `public/`.

**Rôles.** `admin`, `dispatcher`, `chauffeur`, vérifiés côté serveur sur chaque action (table action → rôles dans `business.php`) : le chauffeur ne voit que ses affectations, ses tournées et les lieux de ses tournées ; `users.*` est réservé à l'admin (qui ne peut ni se désactiver lui-même ni désactiver le dernier admin actif).

**File d'envoi hors ligne et `tours.sync` idempotent.** Chaque action terrain écrit un événement `{ id: UUID, type, tourId, stopId, at, lat, lng, data }` dans une file IndexedDB **avant** la mise à jour de l'écran. Envoi par `tours.sync` (lots de 50, dans l'ordre) au retour du réseau, à l'ouverture et toutes les 60 s ; le serveur ignore les UUID déjà reçus mais les accuse, accepte les événements en retard et reconstruit `tournees` / `arrets` / `pauses`, le statut de l'affectation et les durées apprises. Conflit : le terrain l'emporte sur ce qui s'est passé, le planning sur ce qui est prévu. Aucune donnée personnelle n'est mise en cache par le service worker (IndexedDB seulement).

**Import des données du téléphone.** « Importer les données de ce téléphone » (admin, dispatcher) envoie l'export JSON V1.1 (`places`, `tourTypes`, `tours` — jamais le domicile) à `migration.import_device` : rapprochement des lieux à 50 m (même nom ou adresse), UUID du téléphone conservés ou dérivés de façon stable, tournées rattachées à l'utilisateur connecté, arrêts et pauses reconstruits ; un rejeu ne crée aucun doublon.
