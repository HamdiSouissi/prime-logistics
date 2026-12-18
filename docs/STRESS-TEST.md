# Stress test — limites de l'application (branche `v1.5-stress`, depuis `v1.5-perf`)

Mesure uniquement : aucun fichier de `public/`, `src/`, `database/` n'est modifié. Résultats bruts : `scripts/stress/resultats/*.json`.

## Avancement (à lire en premier pour reprendre)

- Phase 1 (étapes 0 à 2) : voir la fin de ce fichier pour l'état exact.
- Reprise : `node scripts/stress/serveurs.mjs demarrer --profil=libre|mutualise` lance Apache (:8090) + MySQL (:3399) ISOLÉS ; `... arreter` les stoppe ; `... isolement` vérifie qu'aucune connexion ne sort de la machine.
- Restauration : `powershell -File scripts/stress/restaurer-laragon.ps1 [-Nettoyer]`.

## Étape 0 — Environnement

| Élément | Valeur |
|---|---|
| Processeur | Intel Core i7-7700HQ 2,8 GHz — 4 cœurs / 8 threads |
| RAM | 12 Go (11,9 Gio) |
| Système | Windows 10 Home 10.0.19045 |
| PHP | 8.3.36 (mod_php, Win32 VS16 x64), **opcache désactivé** (réglage Laragon d'origine, conservé dans les deux profils) |
| Apache | 2.4.69 Win64 (MPM winnt) |
| Base | **MySQL 8.4.3** (Laragon n'installe pas MariaDB ; comportement proche mais pas identique à IONOS) |
| Node | v24 (fetch intégré) ; Playwright du dépôt pour l'étape 7 |

**Choix prudent (noté pour la revue)** : plutôt que de modifier Laragon, le stress test lance SES PROPRES instances (httpd + mysqld) à partir des mêmes binaires, sur des ports dédiés : Apache `127.0.0.1:8090`, MySQL `127.0.0.1:3399` (données dans `scripts/stress/runtime/mysql-data`, ignoré par git). Les processus Laragon de l'utilisateur (Apache :80, MySQL :3306) ne sont ni arrêtés ni reconfigurés. Les 7 fichiers de configuration Laragon pertinents sont quand même sauvegardés (SHA-256) dans `scripts/stress/runtime/sauvegarde-laragon/` et `restaurer-laragon.ps1` les vérifie/restaure. Le dépôt est servi avec `RequestHeader set X-Forwarded-Proto https early` (équivalent du frontal HTTPS d'IONOS, évite la redirection 301 de `.htaccess`) et `app.trust_proxy_headers = true` dans la configuration de test.

Deux profils serveur (même code, mêmes données) :

| Réglage | (a) « Local libre » (défaut Laragon) | (b) « Mutualisé IONOS » (HYPOTHÈSES à remplacer) |
|---|---|---|
| Requêtes PHP simultanées | 64 threads Apache (défaut winnt) | **8** (`ThreadsPerChild 8`, KeepAlive Off : sinon les connexions inactives occuperaient les 8 threads) |
| memory_limit | 512M | **256M** |
| max_execution_time | 36000 s | **60 s** |
| MySQL max_connections | 151 | **20** |

Configuration applicative de test : `scripts/stress/runtime/config-stress.php`, générée par `serveurs.mjs` (aucune clé réelle ; `config/config.php` n'est ni lu ni copié). Tous les services externes (Nominatim, Photon, OSRM, IGN) pointent vers un bouchon local `127.0.0.1:8099` (à lancer en phase 3) ; TomTom `provider = none`, IA / météo / Web Push désactivés faute de clé : aucune requête ne peut sortir. Contrôle : `serveurs.mjs isolement` (netstat sur l'arbre de processus lancé).

Particularités à connaître : `storage/` (cache, rate-limit, logs `lent.log`, médias) est celui du dépôt (chemins codés en dur) ; le stress test n'y ajoute que des fichiers identifiables (médias sous les entreprises de test, caches/rate-limit éphémères).
