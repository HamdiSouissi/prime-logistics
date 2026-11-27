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

## ADR-004 : Seuil exact porté à 14 arrêts et heuristique améliorée

Statut : accepté (2026-11-27)

**Contexte.** L'utilisateur a demandé de mesurer Held-Karp à 13 et 14 arrêts en temps **et** mémoire, et d'améliorer l'heuristique avec Or-opt et plusieurs départs, avec un objectif d'écart moyen inférieur à 1 % sur 20 instances de 12 arrêts.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Rester à 12 | Déjà validé en Phase 4 | Optimalité perdue dès 13 arrêts |
| Passer à 14 | Optimalité jusqu'à 14, temps et mémoire mesurés | Croissance exponentielle, à re mesurer au-delà |
| Passer à 16 | Optimalité plus large | Risque de dépasser 500 ms et 128 Mo |

**Décision.** Mesures dans `tests/TspSolverTest.php` : 112,24 ms / 4 Mo à 13 arrêts, 229,82 ms / 8 Mo à 14 arrêts. Les deux seuils (500 ms, 128 Mo) sont respectés : `optimizer.exact_max = 14`. Au-delà, l'heuristique essaie 10 départs et alterne 2-opt et Or-opt (segments de 1 à 3 arrêts), en conservant la meilleure tournée ; 25 arrêts sont résolus en 234,77 ms.

**Conséquences.** Sur 20 instances aléatoires de 12 arrêts, écart moyen **0,072 %** et écart maximal **1,434 %** par rapport à Held-Karp. Le solveur borne la configuration à 16 arrêts ; le budget de 2 s est respecté avec large marge. Le contrat `optimize` expose désormais `legs` avec `duration_s` et `distance_m` par tronçon, sans appel réseau supplémentaire depuis l'interface.

## ADR-005 : IA facultative, nettoyage local et anti-invention

Statut : accepté (2026-11-27)

**Contexte.** La Phase 6 ajoute une analyse de liste collée et un résumé de tournée. Les listes contiennent souvent téléphones, e-mails, digicodes et noms de clients. L'IA est facultative et ne doit jamais décider de l'ordre de passage.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Envoyer la liste brute au fournisseur | Prompt plus riche | Données personnelles externes, contraire à la confidentialité demandée |
| Nettoyer côté serveur uniquement | Une seule implémentation | Les données quittent déjà le téléphone avant nettoyage |
| Nettoyer sur le téléphone **et** côté serveur | Aucune donnée personnelle ne quitte le téléphone ; double garde-fou serveur | Deux implémentations à maintenir |
| IA seule, sans contrôle de sortie | Réponses plus « propres » | Risque d'adresses ou de numéros inventés |

**Décision.** Nettoyage dans `ai-sanitize.js` avant l'appel à notre API, puis dans `TextSanitizer.php` avant tout appel externe. Chaîne Groq (`openai/gpt-oss-120b`, `json_object`, température 0,1, `reasoning_effort: low`, 800 jetons) → Gemini (`responseMimeType: application/json`) → découpage local. `AddressGuard` refuse toute adresse dont les nombres ou les mots (après normalisation des abréviations) sont absents du texte source ; la ligne locale prend le relais. Le résumé ne reçoit que les libellés et les totaux formatés, et reste silencieux en cas d'échec. `ai.enabled = false` court-circuite tous les appels.

**Conséquences.** Journal `storage/logs/ai-outgoing.log` en `dev` uniquement, sans clé ni en-tête d'autorisation ; clés exclusivement dans `config/config.php`. L'ordre de passage reste calculé par le TSP. Source affichée discrètement : « Analysé par IA » ou « Analyse simple ». Tests : `tests/AiServiceTest.php` (18 assertions) et preuves réseau dans `docs/TESTS.md`.
