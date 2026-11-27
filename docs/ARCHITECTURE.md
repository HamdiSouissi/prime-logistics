# Architecture — Prime Logistics V0

## Principe

API JSON sans état côté serveur ; tout l'état utilisateur reste dans `localStorage`. Le serveur ne conserve ni tournée ni donnée personnelle. Les dépendances vont toujours du handler HTTP vers les services, jamais l'inverse.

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
  I -->|non| K[Plus proche voisin + 2-opt]
  E -->|tracé| F
  F -->|GlobalThrottle osrm| L[(OSRM route)]
  E --> M[Réponse JSON : ordre, distance, durée, géométrie]
```

## Modules

| Module | Responsabilité | Ne dépend pas de |
|---|---|---|
| `public/api/index.php` | Validation des entrées, codes d'erreur HTTP, protections | Logique de routage |
| `OptimizationService` | Orchestration, contrôle des cellules nulles, séquence dépôt en premier/dernier | HTTP et configuration |
| `RoutingProvider` | Interface `matrix()` / `route()` | Implémentation concrète |
| `OsrmClient` | Appels OSRM, throttle global, validation des réponses | TSP |
| `TspSolver` | Held-Karp et heuristique, mesure du temps | Réseau et HTTP |
| `GlobalThrottle` | Verrou fichier partagé, 1 requête/seconde par service | Fournisseur de routage |
| `home.js` | Appel API et journal console en Phase 4 | Écran de tournée (Phase 5) |

## Cas de panne

- OSRM absent ou réponse invalide → 503 `ROUTING_UNAVAILABLE`, message français sans trace.
- Cellule nulle dans la matrice → 422 `UNREACHABLE_ADDRESS` avec le libellé de l'arrêt.
- Entrées invalides → 400 `INVALID_TOUR`.
- Origine refusée → 403 ; quota dépassé → 429 ; ces contrôles s'appliquent avant tout appel sortant.

## Points d'extension prévus

- Phase 5 : consommer `sequence`, `geometry`, `distance` et `duration` dans l'écran de tournée.
- Phase 6 : éventuel résumé IA sans influence sur l'ordre de passage.
- Montée en charge : remplacer OSRM public par une instance dédiée via `osrm.base_url`, sans toucher au solveur.
