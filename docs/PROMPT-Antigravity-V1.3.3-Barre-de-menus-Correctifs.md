# V1.3.3 — Correctifs de la barre de menus : fin du développement (sans tests)

Branche `v1.3.3`, mêmes règles que `docs/PROMPT-Antigravity-V1.3.3-Barre-de-menus.md` (AGENTS.md, rien inventé, jamais de `git push`).

**Changement de méthode, décidé par Hamdi : on termine d'abord tout le développement ; les tests seront faits ensuite, séparément.**
- Arrête la suite de tests en cours s'il y en a une (seulement le processus que TU as lancé).
- Ne lance **aucun** test (PHP, JS, Playwright), aucune capture, aucun script de vérification.
- N'écris **aucun** nouveau test et ne modifie aucun test.
- Seul contrôle autorisé : la vérification de syntaxe des fichiers modifiés (`php -l` pour le PHP, `node --check` pour le JS).
- Le défaut vu sur `dock-badges.test.mjs` est laissé de côté : il sera traité pendant la phase de tests.

## Déjà fait (ne rien refaire)
C1 flou des panneaux · C2 barres de progression · C3 heure de départ · C4 retard trafic transmis au départ · C5 correction des tests PwaTest et DomicileTest · C6 calque Plan / Trafic · C7 Afficher tous les points / tracés. Tout est commité. Ne relis pas ces parties.

## C8 — Météo : rendre la panne visible
Hamdi ne voit aucune météo dans la barre. Le code est correct, mais tout échec masque la météo sans dire pourquoi. Correction :
1. `MeteoService::pourDepot()` et `Meteo.php` : chaque réponse `disponible: false` porte aussi `raison`, parmi :
   `sans_cle` (clé vide) · `sans_depot` (dépôt de l'entreprise sans coordonnées) · `cle_refusee` (HTTP 401 : clé invalide ou pas encore activée) · `quota` (HTTP 429) · `http_<code>` (autre statut) · `reseau` (exception : DNS, SSL, délai) · `reponse_invalide` (JSON inattendu).
   Les réponses mises en cache gardent leur `raison`.
2. À chaque échec qui interroge vraiment OpenWeatherMap (pas une réponse lue dans le cache), écris dans le journal du serveur avec le Logger existant : `log('warning', 'meteo indisponible', ['raison' => …, 'statut' => …])`. Pour `reseau`, ajoute le message de l'exception, après avoir retiré tout ce qui suit `appid=`. Jamais la clé, jamais les coordonnées.
3. `menubar.js` : la météo reste masquée en cas d'échec (aucun changement visuel). En environnement de développement (trouve l'attribut d'environnement avec `rg -n "environment|data-env" public/index.php`), écris en plus `console.info('[Barre] météo indisponible :', data.raison)`.
4. Crée `scripts/verifier-meteo.php` (outil de diagnostic pour Hamdi, **tu ne le lances pas**), en ligne de commande uniquement, avec la même garde que `scripts/verify-search-live.php`. Il affiche, sans jamais afficher la clé :
   - « Clé OpenWeatherMap : présente (N caractères) » ou « absente » ;
   - pour chaque entreprise de la base : son nom, et le dépôt « réglé » ou « non réglé » ;
   - pour le premier dépôt réglé : un appel DIRECT à `/data/2.5/weather`, sans le cache, avec le statut HTTP, la raison (même liste qu'au point 1), puis la température et la description si tout va bien ;
   - si la raison est `cle_refusee` : « Une clé neuve peut prendre jusqu'à 2 h à être activée par OpenWeatherMap. » ;
   - si la raison est `reseau` : le message d'erreur (sans la clé), puis « Vérifiez les certificats SSL de PHP (curl.cainfo / openssl.cafile dans php.ini). » ;
   - à la fin, il vide le cache météo (`storage/cache/meteo`) pour que la barre réessaie tout de suite.
5. `php -l` sur les fichiers PHP modifiés, `node --check` sur `menubar.js`. Commit : `fix(meteo): raison de l'indisponibilité et script de diagnostic`.

## Fin
- Garde le cache `v133` dans `public/index.php` et `public/sw.js`.
- `CHANGELOG.md` [1.3.3] : ajoute une ligne « Correctifs : flou des panneaux, barres de progression, heure de départ, retard trafic transmis au départ, calque Plan / Trafic, affichage des points et des tracés, diagnostic de la météo ». Commit.
- Compte rendu court (`/pl-rapport`), SANS résultats de tests :
  - la liste des commits de C1 à C8 ;
  - la liste COMPLÈTE et à jour des fichiers à déposer sur IONOS pour toute la V1.3.3 (barre de menus + correctifs, y compris `src/Repositories/EvenementsRepository.php`, `public/assets/js/live-actions.js`, `src/Security/OriginGuard.php` et les fichiers de C6 et C8) ;
  - les clés à ajouter dans `config/config.php` en production : section `meteo`, `rate_limit.meteo.depot`, `traffic.tiles_daily_limit` ;
  - la commande exacte pour lancer `scripts/verifier-meteo.php` en production (SSH IONOS, dossier `~/clickandbuilds/prime-logistics`) ;
  - tout écart par rapport à ce document, avec la raison.

Ne pousse rien. Hamdi poussera la branche `v1.3.3` lui-même.
