# Liste de dépôt v1.5-perf

Base : dernier commit de `v1.4` (`f434cb8`) → HEAD de `v1.5-perf` (`ede611f`). Périmètre : `public/`, `src/`, `scripts/purge.php`, `scripts/purge-medias.php`, `database/migrations/`.

A = nouveau · M = modifié · D = supprimé (à effacer sur le serveur)

```
A	database/migrations/022_index_statistiques.sql
M	public/api/index.php
M	public/assets/css/chauffeur-lg.css
M	public/assets/css/clarte.css
M	public/assets/css/components.css
M	public/assets/css/liquid-glass.css
M	public/assets/css/livraison.css
M	public/assets/css/phase7bis.css
M	public/assets/css/screens.css
M	public/assets/css/tokens.css
M	public/assets/js/api.js
M	public/assets/js/app.js
M	public/assets/js/auth.js
A	public/assets/js/feuilles.js
M	public/assets/js/liquid-glass.js
M	public/assets/js/live-direct.js
M	public/assets/js/livraison/ui.js
M	public/assets/js/map.js
M	public/assets/js/notifications.js
M	public/assets/js/planning-actions.js
M	public/assets/js/pwa.js
M	public/assets/js/screens/home.js
M	public/assets/js/version.js
M	public/index.php
M	public/sw.js
M	scripts/purge-medias.php
M	scripts/purge.php
M	src/Api/Metier/Medias.php
M	src/Api/Metier/StatistiquesV15.php
M	src/Api/Metier/Suivi.php
M	src/Http/Response.php
A	src/Services/Livraison/MiniatureMedia.php
M	src/Services/Statistiques/Apercu.php
M	src/Services/Statistiques/Base.php
A	src/Services/Statistiques/CacheStatistiques.php
M	src/Services/Statistiques/Magasins.php
M	src/Services/Statistiques/Produits.php
A	src/Support/JournalLenteurs.php
M	src/Support/TimedPdo.php
```

Total : 39 fichiers.

## Rappels

- Migration `022_index_statistiques.sql` à appliquer (après les migrations V1.4 si elles ne sont pas encore en prod ; la 021 doit être passée avant).
- Créer, accessibles en écriture par le serveur web : `storage/logs/` et `storage/cache/statistiques/`.
- Version des assets : `$assetVersion` (`public/index.php`) et `ASSET_VERSION` (`public/sw.js`) sont à jour dans ce lot.
