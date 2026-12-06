---
trigger: glob
globs: "src/**/*.php, public/api/**/*.php, tests/*.php, scripts/*.php"
description: "Conventions PHP et API de Prime Logistics."
---

# PHP / API
- `declare(strict_types=1);` en tête, espace de noms `PrimeLogistics\...`, types de paramètres et de retour partout.
- Les dépendances vont du handler HTTP (`public/api/index.php`) vers les services, jamais l'inverse.
- Chaque action API passe par `OriginGuard` + `RateLimiter` avant tout appel sortant.
- Erreurs : réponse JSON `{ "error": { "code": "CODE_MAJUSCULE", "message": "texte français" } }` via `Response`, sans trace ni chemin de fichier.
- Appels externes : via `HttpClient` / `HttpMultiClient`, avec timeout, cache (`FileCache`) et repli (TomTom → OSRM, IGN → Photon → Nominatim).
- Aucune donnée personnelle (position, domicile, photo) dans les journaux.
- SQL (V1.2+) : requêtes préparées PDO uniquement, jamais de concaténation.
- Vérifier chaque fichier modifié avec `php -l <fichier>`.
