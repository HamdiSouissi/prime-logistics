# Architecture — Prime Logistics V0

## Principe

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
| `AddressGuard` | Refus des nombres et mots absents du texte source | Réseau et HTTP |
| `AiRequestJournal` | Trace du texte sortant en `dev`, sans clé | Réponse HTTP |
| `ai-sanitize.js` | Nettoyage sur le téléphone avant l'appel à notre API | Réseau |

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

## Points d'extension prévus

- Phase 5 : consommer `sequence`, `geometry`, `distance` et `duration` dans l'écran de tournée.
- Phase 6 : éventuel résumé IA sans influence sur l'ordre de passage.
- Montée en charge : remplacer OSRM public par une instance dédiée via `osrm.base_url`, sans toucher au solveur.
