# Rapport de tests — Prime Logistics V0

## Phase 1 — Fondations (2026-11-27)

| Cas testé | Type | Résultat | Remarque |
|---|---|---|---|
| Syntaxe PHP des 16 fichiers | Unitaire | OK | `php -l` |
| `GET /api/?action=ping` | Intégration | OK | 200, `{"ok":true,"data":{"pong":true}}` |
| Action inconnue | Sécurité | OK | 400 `UNKNOWN_ACTION`, aucune trace PHP |
| En-têtes absents / `Content-Type` invalide | Sécurité | OK | Refus contrôlé, format JSON conservé |
| Validation, cache TTL, quota IP, origines | Unitaire | OK | 13 contrôles verts |
| Journaux après tests | Qualité | OK | Aucune erreur résiduelle |

## Phase 2 — Design system et coquille (2026-11-27)

| Cas testé | Type | Résultat | Remarque |
|---|---|---|---|
| Syntaxe PHP (16 fichiers) et JS (13 modules) | Unitaire | OK | `php -l`, `node --check` |
| Hôte virtuel Apache `prime-logistics.test` | Intégration | OK | 200 via en-tête `Host`, DocumentRoot `public/` |
| Repli fond OSM sans clé CARTO | Fonctionnel | OK | `data-tiles-url=tile.openstreetmap.org`, attribution OSM, 12 à 18 tuiles chargées, aucun filigrane |
| Ressources locales (Leaflet, Geist, CSS, modules) | Fonctionnel | OK | 200 pour `.css`, `.js`, `.woff2` |
| Jetons « Épure » | Visuel | OK | `--color-accent #FF4F00`, `--radius-sheet 28px`, CTA noir `rgb(10,10,10)`, Geist active |
| Vue mobile 390 × 844 | Responsive | OK | Via CDP `Emulation.setDeviceMetricsOverride` : `scrollWidth = 390`, aucun débordement horizontal |
| Feuille d'accueil et CTA | Visuel | OK | Feuille 390 × 284 px ancrée en bas, bouton 350 × 58 px, poignée 40 × 4 px |
| Marqueurs et tracé | Visuel | OK | 3 marqueurs arrêt 30 × 30 px, 1 dépôt 40 × 40 px, 2 chemins de tracé en écran tournée |
| Écran tournée | Fonctionnel | OK | 14,7 km, 39 min, 3 arrêts, mention « sans trafic en temps réel », ordre cohérent |
| Ajout d'une adresse | Fonctionnel | OK | Recherche « Lyon » → 4 résultats, sélection et ajout |
| Collage d'une liste | Fonctionnel | OK | 3 lignes analysées : Trouvée / Plusieurs résultats / Introuvable |
| État vide | Fonctionnel | OK | « Votre tournée commence ici », 0 marqueur |
| État chargement | Fonctionnel | OK | Overlay et bouton « Calcul en cours… », action désactivée |
| État erreur | Fonctionnel | OK | Notice « Le service de calcul est momentanément indisponible. » + « Réessayer » |
| État hors ligne | Fonctionnel | OK | Bandeau visible, planification désactivée, liste consultable |
| Console navigateur | Qualité | OK | Aucune erreur ni avertissement après correction de la CSP |
| Journaux serveur | Qualité | OK | `storage/` ne contient que les `.gitkeep` |

**Bugs détectés et corrigés pendant la phase :** en-tête CSP mal formé (directives non séparées), styles en ligne bloqués par `style-src`, référence d'état obsolète lors de la saisie silencieuse, double basculement de la poignée après glissement, animation de tracé sans `stroke-dasharray`, recadrage perdu après réinitialisation de l'état.

**Couverture :** écrans, états obligatoires et parcours de démonstration validés manuellement dans Chrome (in-app et headless CDP). Aucun test automatisé persistant n'est introduit dans cette phase (contrainte : aucun framework ni npm).

**Bugs ouverts :** 0.

**Non couvert volontairement en Phase 2 :** géocodage réel, OSRM, IA, service worker — prévus aux phases 3, 4, 6 et 7.

## Préchecks demandés avant la Phase 3 (2026-11-27)

| Vérification | Résultat | Preuve |
|---|---|---|
| Démo et données factices uniquement en `dev` | OK | `state-demo.js` importé dynamiquement seulement si `data-env="dev"` ; `public/index.php` n'affiche `#demo-root` qu'en dev |
| Bascule effective en `prod` | OK | Reload en `prod` : aucun texte « Démo », aucun `#demo-root`, aucun chargement de `state-demo.js` dans `performance.getEntriesByType('resource')`, 0 marqueur, `localStorage['prime-logistics-v0:prod'] = null` |
| CSP sans `unsafe-inline` / `unsafe-eval` pour les scripts | OK | `Content-Security-Policy: … script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline' …` — `'unsafe-inline'` ne concerne que les styles positionnels imposés par Leaflet |
| Test Wi-Fi depuis le téléphone documenté | OK | `app.allowed_origins` inclut `http://0.0.0.0:8000`, `http://127.0.0.1:8000` et l'IP locale ; procédure `php -S 0.0.0.0:8000 -t public` + `http://192.168.0.33:8000` dans le README |

Configuration locale restaurée après les tests : `app.env = dev`, `rate_limit.geocode = 30`, `nominatim.base_url = https://nominatim.openstreetmap.org`.

## Phase 3 — Géocodage et adresses réelles (2026-11-27)

| Cas testé | Type | Résultat | Remarque |
|---|---|---|---|
| Syntaxe | Unitaire | OK | `php -l` sur `GlobalThrottle.php`, `NominatimClient.php`, `public/api/index.php`, configurations ; `node --check` sur `add.js` et `toast.js` |
| Adresse réelle, libellé propre | Fonctionnel | OK | `12 rue de la République 69002 Lyon` → `12 Rue de la République, 69002 Lyon` (45.7651097, 4.835769), 3 résultats, 1,0 s |
| Paramètres Nominatim | Sécurité | OK | `format=jsonv2`, `addressdetails=1`, `limit=3`, `countrycodes=fr,it`, `accept-language=fr`, `bounded=0`, User-Agent fourni ; aucune autocomplétion |
| Biais par le dépôt | Fonctionnel | OK | `Avenue Berthelot Lyon` avec dépôt lyonnais → `viewbox` ~50 km autour du dépôt, résultats 69007/69008 ; le dépôt lui-même n'est pas biaisé |
| 2ᵉ recherche identique depuis le cache | Fonctionnel | OK | `cached=false` puis `cached=true`, 0,999 s → 0,238 s, mêmes 3 résultats |
| Adresse ambiguë | Fonctionnel | OK | Interface : « 3 résultats : choisissez », bouton d'ajout désactivé tant qu'un choix n'est pas fait ; sélection possible |
| Adresse inexistante | Fonctionnel | OK | Interface et API : « Adresse introuvable. Ajoutez le code postal ou la ville, puis réessayez. », 404 `ADDRESS_NOT_FOUND`, 0 résultat |
| Collage de 5 adresses | Fonctionnel | OK | Découpage local (`\\n` ou `;`) ; progression ligne par ligne observée : `Recherche…`, `En attente`, `Trouvée`, `Plusieurs résultats : choisissez` ; `Ajouter 5 adresses` actif après les choix |
| Rythme d'une requête par seconde | Conformité | OK | Cinq adresses distinctes : 0,777 s / 0,982 s / 0,985 s / 0,969 s / 1,004 s ; verrou `flock` global et espacement front de 1 100 ms entre lignes |
| Persistance | Fonctionnel | OK | Dépôt réel + 5 arrêts : 5 marqueurs, 1 marqueur dépôt après rechargement, libellés identiques, 5 objets dans `localStorage['prime-logistics-v0:dev']` |
| Suppression avec annulation | Fonctionnel | OK | Toast « Adresse supprimée · Annuler » (durée 5 000 ms), liste réduite à 4 puis restaurée à 5 après clic sur « Annuler », ordre identique |
| Mauvaise `Origin` | Sécurité | OK | 403 `FORBIDDEN`, corps JSON « Requête refusée. » |
| Quota dépassé | Sécurité | OK | 429 `RATE_LIMITED`, « Trop de requêtes. Veuillez patienter une minute avant de réessayer. » |
| Nominatim injoignable | Sécurité | OK | URL remplacée par `http://127.0.0.1:9` : 503 `GEOCODE_UNAVAILABLE`, message français, aucune trace PHP |
| Hors ligne | Fonctionnel | OK | Message « Vous êtes hors ligne. Vérifiez votre connexion puis réessayez. », recherche non tentée, adresses enregistrées consultables |
| Journaux serveur | Qualité | OK | Aucune erreur ni trace sensible dans `storage/logs/` après les scénarios de panne |

**Bugs détectés et corrigés pendant la phase :** la saisie dans le champ d'adresse après un résultat redessinait la feuille et perdait le focus/la valeur → écouteur `input` passé en `updateQuietly()` avec retrait ciblé des anciens résultats ; la suppression d'un arrêt laissait une tournée obsolète affichée → `tour: null` sur suppression ; progression du collage sans icône de recherche → `statusIcon('search')` et style dédié. Un 404 attendu apparaît dans la console lors du test volontaire d'adresse inexistante.

**Couverture :** six critères d'acceptation de la Phase 3 validés en API (curl) et dans le navigateur (Chrome in-app), plus les trois préchecks. Aucun test automatisé persistant ajouté (contrainte : aucun framework ni npm).

**Bugs ouverts :** 0.

**Non couvert volontairement en Phase 3 :** routage OSRM, optimisation TSP, IA, service worker — prévus aux phases 4, 5, 6 et 7.
