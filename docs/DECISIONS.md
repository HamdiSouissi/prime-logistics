# Décisions techniques — Prime Logistics

## ADR-001 : Seuil du solveur exact porté à 12 arrêts

Statut : accepté (2026-11-27)

**Contexte.** Le plan initial prévoyait Held-Karp jusqu'à 10 arrêts puis une heuristique. L'utilisateur a demandé une mesure avant de conserver ou relever ce seuil.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Garder 10 | Mémoire et temps minimes | Dégrade la qualité pour 11-12 arrêts, fréquents en livraison urbaine |
| Passer à 12 | Optimalité garantie jusqu'à 12 | 2¹² × 12 états, temps à mesurer |
| Passer à 16 | Optimalité plus large | Croissance exponentielle, risque de dépasser 500 ms |

**Décision.** Mesures faites avec `tests/TspSolverTest.php` : 0,90 ms à 8, 5,08 ms à 10 et 26,20 ms à 12 arrêts, très sous le seuil de 500 ms. `optimizer.exact_max = 12`, configurable dans les deux fichiers de configuration.

**Conséquences.** Qualité optimale jusqu'à 12 arrêts ; au-delà, heuristique plus proche voisin + 2-opt (5,56 ms à 25 arrêts). Le solveur borne le seuil à 16 pour éviter une configuration dangereuse.

## ADR-002 : Erreur ciblée sur les points OSRM inaccessibles

Statut : accepté (2026-11-27)

**Contexte.** La matrice OSRM renvoie `null` pour un point inaccessible en voiture. Un échec global ne permet pas à l'utilisateur de savoir quelle adresse corriger.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Erreur générique 503 | Simple | Aucune indication actionnable |
| Ignorer les valeurs nulles | Tournée calculée malgré tout | Tracé impossible ou itinéraire faux |
| Exception nommant l'adresse | Message actionnable, testable | Nécessite de propager le libellé jusqu'au handler HTTP |

**Décision.** `UnreachableStopException` transporte l'index et le libellé de l'arrêt ; l'API répond 422 `UNREACHABLE_ADDRESS` avec « Adresse injoignable en voiture : « … » (arrêt N) ».

**Conséquences.** Tests de non-régression dans `tests/TspSolverTest.php` ; l'erreur ne divulgue aucune information technique ni URL OSRM.

## ADR-003 : Throttle global après le cache

Statut : accepté (2026-11-27)

**Contexte.** Une recherche déjà en cache semblait prendre 238 ms, alors que l'objectif est inférieur à 50 ms.

**Décision.** Confirmation par le code et par mesure que `GlobalThrottle::wait()` est appelé uniquement après un échec de `FileCache::get()`, pour Nominatim comme pour OSRM. Aucune modification fonctionnelle nécessaire.

**Conséquences.** 0,17 ms en lecture directe, 13,8 ms de bout en bout dans le navigateur. Les 238 ms venaient du démarrage de `curl.exe` sous Windows (215 ms mesurés aussi sur `ping`).
