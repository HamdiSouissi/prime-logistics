# Test de charge local — branche v1.5-perf (18/12/2026)

Aucun code applicatif modifié. Base de TEST uniquement (`prime_logistics_home_test`, supprimée après le test), rien lancé contre IONOS ni Cloudflare. Outils ajoutés : `tests/support/charge-fixture.php`, `tests/support/charge-controles.php` (lecture seule), `scripts/test-charge.mjs`.

## 1. Environnement

| Élément | Valeur |
|---|---|
| Serveur | **Apache 2.4.69 (Laragon) + mod_fcgid**, instance dédiée sur `127.0.0.1:8021` (le vhost de Laragon pointe sur la base principale : il n'a pas été touché), `FcgidMaxProcesses 16` |
| PHP | 8.3.36 (`php-cgi`, build ZTS vs16), `php.ini` de Laragon |
| MySQL | celui de Laragon, base `prime_logistics_home_test` |
| Machine | Intel i7-7700HQ, 4 cœurs / 8 threads, Windows 10, client Node (v24) sur la même machine (il consomme du CPU) |
| Jeu de données | 30 chauffeurs, 5 comptes bureau (2 admin, 3 dispatcher), 150 lieux, 12 tournées types de 11 lieux, 280 tournées terminées sur 30 jours (3 025 arrêts livrés, ~2 % d'échecs), 20 tournées « en cours » aujourd'hui (30 arrêts livrés) + 10 affectations non démarrées, 120 livraisons, 360 photos (3,8 Mo) |

`php -S` n'a pas servi : il traite une requête à la fois et fausserait le débit.
Mémoire PHP mesurée par un `auto_prepend_file` du harnais (hors dépôt) ; connexions MySQL échantillonnées toutes les 2 s.

Déroulé (`node scripts/test-charge.mjs --duree=120`) : connexion des 35 comptes, puis 3 paliers de 40 s (10, 20, 30 chauffeurs avec 2, 4, 5 comptes bureau), puis une courbe de saturation (10, 20, 30, 45 clients simultanés, 6 s chacun), puis le pic de 60 clients simultanés pendant 10 s (boucle fermée, sans temps de réflexion). Les chauffeurs rejouent un événement toutes les ~4 s (soit environ 60× plus vite que la réalité), une position toutes les 15 s ; le bureau interroge `live.today` (ETag) toutes les 5 s, l'historique toutes les 20 s, les 4 statistiques toutes les 30 s et ouvre une fiche avec 3 miniatures + 1 photo toutes les 12 s. Limites de débit de l'application laissées par défaut.

## 2. Mesures par route (3 paliers cumulés, 120 s)

Médiane pondérée ; p95 et p99 = pire des trois paliers. Aucune erreur 4xx/5xx, aucun 429.

| Route | Requêtes | Médiane (ms) | p95 (ms) | p99 (ms) | Erreurs | Débit (req/s) |
|---|---:|---:|---:|---:|---:|---:|
| live.today | 88 | 92 | 223 | 231 | 0 | 0,73 |
| stats.apercu | 15 | 140 | 212 | 212 | 0 | 0,13 |
| historique.tournees | 22 | 108 | 202 | 202 | 0 | 0,18 |
| tours.today | 120 | 67 | 196 | 374 | 0 | 1,00 |
| stats.magasins | 15 | 131 | 189 | 189 | 0 | 0,13 |
| medias.get (photo) | 37 | 61 | 185 | 185 | 0 | 0,31 |
| **tours.sync** | 494 | 94 | **181** | 346 | 0 | 4,12 |
| stats.tournees | 15 | 100 | 174 | 174 | 0 | 0,13 |
| tours.position | 164 | 72 | 166 | 223 | 0 | 1,37 |
| medias.get (miniature) | 111 | 93 | 148 | 201 | 0 | 0,93 |
| stats.chauffeurs | 15 | 97 | 115 | 115 | 0 | 0,13 |
| livraison.fiche | 37 | 66 | 97 | 97 | 0 | 0,31 |

Connexion (35 comptes, séquentielle) : médiane 156 ms, p95 228 ms, 0 erreur.

### Montée en charge et saturation

| Phase | Charge | Débit total | Médiane | p95 | p99 | Erreurs |
|---|---|---:|---:|---:|---:|---:|
| Palier 10 | 10 chauffeurs + 2 bureau | 5,7 req/s | 90 (sync) | 137 (sync) | 197 | 0 |
| Palier 20 | 20 + 4 | 10,3 req/s | 92 | 152 | 234 | 0 |
| Palier 30 | 30 + 5 | 12,2 req/s | 99 | 181 | 346 | 0 |
| Courbe 10 clients simultanés | boucle fermée | 58,6 req/s | 141 | 319 | 403 | 0 |
| Courbe 20 | idem | 58,1 req/s | 143 | 558 | 6 172 | 1 |
| Courbe 30 | idem | 58,7 req/s | 191 | 2 116 | 6 784 | 1 |
| Courbe 45 | idem | 55,5 req/s | 200 | 6 294 | 6 956 | 0 |
| **Pic 60** (10 s) | idem | 61,3 req/s | — | 5 399 | > 11 000 | 2 (429 sur `tours.position`, limite 10/min) |

Pour `live.today` : p95 223 / 156 / 138 ms aux trois paliers, 297 ms à 10 clients simultanés, 6 777 ms à 45. Pour `tours.sync` : p95 137 / 152 / 181 ms aux paliers, 6 799 ms à 45 clients simultanés.

### Serveur

- Mémoire PHP maximale par requête : **6 Mo** (toutes routes confondues ; `auth.login` 4 Mo). Aucun risque de `memory_limit`.
- Connexions MySQL : maximum **17** ouvertes au total (`Max_used_connections`), 11 échantillonnées simultanées, 7 requêtes en cours au plus. `Aborted_connects` 0, `Slow_queries` 0.
- Journal des lenteurs (`JournalLenteurs`) : 12 lignes pendant ce test, toutes pendant les phases de saturation. SQL > 300 ms : 9 fois `UPDATE tournees SET derniere_lat…` (`tours.position`, 300 à 460 ms) et 1 fois `UPDATE evenements SET tournee_id` (`tours.sync`, 556 ms). API > 800 ms : `tours.today` 1 161 ms (premier appel à froid), `historique.tournees` 837 ms, `tours.sync` 860 ms, `live.today` 900 et 1 093 ms.

## 3. Les 5 points les plus lents (cause probable)

1. **Saturation globale à ~58 req/s** (le débit n'augmente plus dès 10 clients simultanés, la file d'attente fait ensuite exploser les p95 à 6–12 s alors que PHP ne journalise que ≤ 1,1 s par requête). Le temps perdu est de l'attente de processus `php-cgi` (16 au plus) sur 4 cœurs partagés avec le client de test : c'est surtout un plafond de ce poste, pas un défaut de code, mais il fixe l'ordre de grandeur à surveiller sur IONOS (nombre de processus PHP du mutualisé).
2. **`stats.apercu` et les autres statistiques** (p95 212 ms aux paliers, 67 ms de base en moyenne, 11 s sous le pic) : le cache de 5 minutes est invalidé par **chaque** `tours.sync` (`ACTIONS_INVALIDANTES` dans `src/Services/Statistiques/CacheStatistiques.php:19`, appelé par `public/api/index.php:291`), même pour un lot sans effet sur les chiffres (`y_aller`, refus, doublon). Dès que des chauffeurs sont en route, le cache est quasi toujours froid et les agrégats sur 30 jours sont recalculés.
3. **`live.today`** : 94 à 124 Ko par réponse (tous les arrêts de toutes les tournées du jour) et 8 requêtes SQL ; l'ETag ne sert pas tant que quelqu'un livre, car la position et les compteurs changent le contenu (`src/Api/Metier/Suivi.php:80-290`, `TourneesRepository::duJour` fait un `SELECT t.*`).
4. **`tours.today`** (p95 196 ms, premier appel 1,1 s) : chaque appel exécute `cloturerPassees` (transaction + `SELECT` des tournées passées, `src/Services/StatutTourneeService.php:142`) et `marquerNonFaites` (`src/Api/Metier/Planning.php:62`) avant de lire ; deux écritures potentielles à chaque ouverture de l'écran.
5. **`tours.position`** : l'`UPDATE tournees` de la position bloque 300 à 460 ms dès que la ligne de la tournée est aussi touchée par une transaction `tours.sync` ou par `cloturerPassees` (verrou de ligne InnoDB, `src/Api/Metier/Suivi.php:36-78`). Même cause pour `UPDATE evenements SET tournee_id` (`src/Repositories/EvenementsRepository.php:133`) : une transaction par événement, avec insertion puis rattachement en deux écritures.

(`historique.tournees` : 27 Ko, p95 202 ms ; même `cloturerPassees` à chaque appel. Les photos, miniatures comprises, restent sous 200 ms.)

## 4. Contrôles de cohérence (SQL en lecture seule)

| Contrôle | Résultat |
|---|---|
| Doublon d'arrêt par couple (`tournee_id`, `lieu_id`) | **0** sur toute la base (3 300+ arrêts) |
| Événements perdus (accusés « recu » mais absents de `evenements`) | **0** sur 571 événements envoyés (tous « recu ») |
| Événements appliqués deux fois (arrivée, fin sur place, départ, fin de tournée pour le même arrêt) | **0** |
| Rejeu du même lot (571 événements renvoyés) | 571 « doublon », 0 erreur ; empreinte SQL des arrêts et tournées du jour **identique** avant et après |
| Lot neuf envoyé deux fois | « recu » puis « doublon » |
| Arrêts livrés | fixture 30 + 238 fins sur place reçues = **268** attendus ; SQL **268** ; suivi en direct (`compteurs.livres`) **268** |
| Arrêts sans tournée, chauffeur avec plusieurs tournées le même jour | 0 |

## 5. Défauts et points d'attention (listés, non corrigés)

1. **Aucune contrainte d'unicité `arrets (tournee_id, lieu_id)`** : l'absence de doublon observée repose seulement sur la logique de `ArretsRepository::upsert` ; rien en base n'empêche un doublon (deux « arrivée » avec des identifiants d'arrêt différents pour le même lieu en créeraient un).
2. **Connexion limitée à 20 par minute et par adresse IP** (`auth.login`, `public/api/index.php:260`) : mes 35 connexions de départ ont été refusées en 429 à partir de la 21e. Au dépôt, 30 chauffeurs qui ouvrent l'appli en même temps derrière la même box seront bloqués une minute pour les 10 derniers.
3. **Le réglage `'rate_limit' => ['auth.login' => 50]` de `tests/support/home-fixture.php` est sans effet** : `Config::get('rate_limit.auth.login')` lit une clé imbriquée, jamais la clé littérale. Je l'ai contourné dans la configuration temporaire (clé imbriquée) pour ce test seulement.
4. Un événement **refusé** (par exemple `TOUR_TERMINEE`) laisse tout de même sa ligne dans `evenements` : la transaction se valide malgré le refus. Utile comme journal, mais la table grossit des refus rejoués par un téléphone en boucle.
5. Le pic de 60 clients simultanés montre des attentes de plus de 11 s sans qu'aucune erreur ne soit renvoyée (pas de 503 ni de délai dépassé) : l'utilisateur voit un écran qui tourne, pas un message.
6. `tours.position` limité à 10 par minute : les 2 refus 429 du pic en sont la conséquence (attendu, 4 par minute en usage normal).

## 6. Seuil de dégradation

- **Usage réaliste simulé (jusqu'à 30 chauffeurs + 5 comptes bureau, soit ~12 req/s, 60× plus actifs qu'en vrai)** : aucune dégradation, p95 `tours.sync` 181 ms, p95 `live.today` 138 à 223 ms, 0 erreur.
- **La dégradation commence vers 20 clients qui interrogent le serveur sans pause** (p95 > 500 ms, queue visible dès la courbe à 20) et devient franche à 30 (p95 2,1 s) ; le plafond de débit mesuré est de **~58 requêtes/s** sur ce poste (mélange de requêtes du test). À 45 et 60 clients simultanés, le p95 dépasse 5 s.
- À l'échelle réelle (30 chauffeurs, un événement toutes les 2 à 5 minutes, bureau qui interroge toutes les 5 s), la charge est inférieure à 2 req/s : plus de 25 fois sous le plafond. Le risque réel sera le nombre de processus PHP du mutualisé et la limite de connexion par IP, pas la base.

## 7. Limites de cette mesure

Client et serveur sur la même machine ; Apache + mod_fcgid avec 16 processus, pas la configuration IONOS ; `public/.htaccess` non appliqué (`AllowOverride None`, sans effet sur les routes API, qui posent elles-mêmes leurs en-têtes) ; données générées (photos de 640×480, ~10 Ko) ; les chauffeurs rejouent leurs événements 60× plus vite que la réalité, donc les chiffres de paliers sont une charge forte, pas la charge normale.

## 8. Après corrections (même protocole, même instance Apache + fcgid sur 127.0.0.1:8021, base de test)

Corrections : défaut 1 (rattachement à l'arrêt ouvert du même lieu, `SyncService`), défaut 2 (le cache des statistiques n'est effacé que par `fin_sur_place`, `echec`, `annulation`, `fin_tournee` reçus ; la réouverture passe par `tours.reopen`), défaut 3 (connexion : 20/min par couple IP + e-mail, 120/min par IP, mêmes messages et même code 429), défaut 4 (`home-fixture.php` : clés imbriquées, désormais lues), défaut 5 (l'événement refusé garde sa ligne, marquée `refus` + motif dans `contenu` : c'est la clé d'idempotence, le rejeu répond « doublon »). Les défauts 1 et 5 touchent la même méthode et sont dans le même commit. Aucun JS/CSS servi modifié : version des assets inchangée (v224).

| Mesure | Avant | Après |
|---|---:|---:|
| p95 `tours.sync`, palier 30 chauffeurs | 181 ms | **135 ms** (paliers 10/20/30 : 137/152/181 → 126/133/135) |
| p95 `live.today`, palier 30 | 138 ms | **111 ms** (palier 20 : 156 → 166 ; palier 10 : 223 → 1 413, un seul premier appel à froid sur 16) |
| p95 `stats.apercu`, paliers 10/20/30 | 150 / 212 / 168 ms | 145 / 152 / 168 ms |
| Débit maximal (courbe 10 à 45 clients) | ~58 req/s | **~64 à 69 req/s** |
| Point de dégradation (boucle fermée, sans pause) | p95 558 ms à 20 clients, 2,1 s à 30 | p95 311 ms à 20 clients, 2,2 s à 30, 5,3 s à 45 : **même seuil, entre 20 et 30 clients** |
| Pic 60 clients simultanés, p95 global | 5,4 s | du même ordre (attente de processus `php-cgi`, pas de 503) |
| Erreurs 4xx/5xx | 2 (429 de `tours.position`) | 1 à 2 (même 429 attendu, limite 10/min) |
| Doublons d'arrêt (tournée, lieu) | 0 | 0 |
| Événements perdus / appliqués deux fois | 0 / 0 | 0 / 0 |
| Rejeu du même lot | 571 « doublon », empreinte identique | 553 « doublon », empreinte identique ; lot neuf envoyé deux fois : « recu » puis « doublon » |
| Arrêts livrés SQL / suivi en direct / attendu | 268 / 268 / 268 | 267 / 267 / 267 |
| Requêtes lentes journalisées, mémoire PHP max, connexions MySQL max | 12, 6 Mo, 17 | 0, 6 Mo, 17 |

Les paliers du test sont peu bruités (16 à 200 requêtes par route) : l'écart sur `stats.apercu` à 20 clients (1,7 s → 2,5 s) est dans le bruit de la saturation ; le gain visible est sur `tours.sync` et sur le débit.

Vérifications ciblées (instance de test) :
- Deux arrivées avec deux identifiants d'arrêt pour le même lieu, puis une fin sur place sur le second : **un seul** arrêt, terminé. Une arrivée suivante au même lieu crée un second passage (le premier est terminé).
- Événement refusé : réponse « refuse », ligne gardée avec `"refus": "REFUSE"` ; renvoyé, il répond « doublon ».
- Connexion : 22 essais du même compte et de la même IP → 20 réponses 200 puis 2 réponses 429 (même message) ; un autre compte depuis la même IP reste accepté ; 25 comptes différents depuis la même IP : 25 connexions acceptées.

À faire pendant la phase de tests de la version (non touché ici, règle du dépôt) : `tests/StatistiquesTest.php:220` affirme que `tours.sync` est une action invalidante ; ce n'est plus vrai par conception (l'invalidation se décide par type d'événement). L'expiration reste à 5 minutes (`DUREE_S = 300`), plus courte que les 10 minutes de sécurité demandées.
