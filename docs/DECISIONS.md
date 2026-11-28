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

## ADR-006 : Reconnaissance des arrondissements et secours de requête

Statut : accepté (2026-11-27)

**Contexte.** Le texte de test de la Phase 6 ne géocodait que 2 lignes sur 5 : `Lyon 2` et `Lyon 7` étaient introuvables, et une recherche renvoyait plusieurs résultats. Le filtre de noms supprimait par ailleurs « Martin » dans « 30 rue Saint-Martin ».

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Laisser Nominatim interpréter « Lyon 2 » | Aucun code ajouté | Résultats vides ou ambigus, critère non atteint |
| Demander à l'IA de corriger les arrondissements | Simple en apparence | L'IA deviendrait source de données ; risque d'invention |
| Convertir localement les arrondissements connus | Code postal certain, aucune invention | Liste limitée à Lyon (9), Paris (20), Marseille (16) |
| Relancer automatiquement toutes les recherches | Peut aider | Double le trafic, contraire à la limite 1 req/s et à la politique Nominatim |

**Décision.** `ArrondissementNormalizer` Convertit `Lyon 1…9`, `Paris 1…20` et `Marseille 1…16` (formes `2`, `2e`, `2ème`, `lyon2`) en `69002 Lyon`, `75004 Paris`, `13016 Marseille`. Le code postal dérivé est une donnée certaine : `AddressGuard` l'ajoute aux nombres autorisés. `AddressQuerySimplifier` ne sert qu'en secours, une seule fois, si la recherche normalisée ne donne rien : rue + code postal, sinon rue + ville, sans mots parasites (`Livraison chez Mme X …` → `14 rue Martin Luther King 69003`). Chaque appel passe par `GlobalThrottle` (1 req/s) et le cache est rangé sous la requête normalisée. Le filtre de noms ne retire plus que les formes explicites `Mme/M./Mlle/Monsieur/Madame/chez X`, côté téléphone et côté serveur.

**Conséquences.** `tests/AddressRecognitionTest.php` : 25 assertions vertes. En réel, les 5 lignes du texte Phase 6 donnent maintenant 5 adresses trouvées ou à choisir, aucune introuvable. Aucun appel IA supplémentaire, aucune donnée personnelle ajoutée au géocodage.

## ADR-007 : Service worker `prime-v1` et mises à jour non forcées

Statut : accepté (2026-11-27)

**Contexte.** La PWA doit rester utilisable sans réseau pour la coquille et la dernière tournée, sans exposer les réponses API au cache, sans imposer un rechargement pendant une tournée, et sans dépendance à un outil de tunnel en production.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Cache réseau d'abord pour toute l'application | Toujours à jour | API et données personnelles risquent d'être stockées indéfiniment |
| Précache de la coquille + API jamais en cache | Hors ligne fiable, aucune donnée API stockée | La mise à jour doit être proposée explicitement |
| `skipWaiting()` automatique à l'installation | Mise à jour immédiate | Coupe une tournée en cours, inacceptable |
| HTTPS via un tunnel permanent | Installation sur téléphone sans flag | Dépendance externe contraire au cahier des charges |

**Décision.** `public/sw.js` précache la coquille dans `prime-v1-shell`, exclut explicitement `/api` du cache, sert les tuiles réseau d'abord avec `prime-v1-tiles` plafonné à 200 entrées, et secourt la navigation par `offline.html`. `skipWaiting()` n'est envoyé que quand l'utilisateur clique sur « Recharger » du toast exact « Nouvelle version disponible · Recharger ». La dernière tournée est persistée dans `localStorage` avec `depot` et `stops`, clé séparée `:dev`/`:prod`. Sur téléphone, `chrome://flags/#unsafely-treat-insecure-origin-as-secure` avec `http://192.168.0.33:8000` (Android) ou `cloudflared tunnel --url http://localhost:8000` (iPhone/Android) sont des méthodes de test documentées ; `app.allow_test_tunnels = true` n'accepte en dev que `https://*.trycloudflare.com`, jamais en prod.

**Conséquences.** `tests/PwaTest.php` (17 assertions), `Page.getInstallabilityErrors` vide, Lighthouse sans erreur de manifest, Cache Storage sans aucune entrée `/api/`, tournée consultable hors ligne et actions réseau désactivées. Le service worker n'est pas une dépendance de l'application : sans lui (HTTP non sécurisé), l'application reste utilisable en ligne.

## ADR-008 : Marque officielle, service worker `prime-v3` et QR local

Statut : accepté (2026-11-27)

**Contexte.** Les appareils ayant installé la Phase 7 conservent les anciennes icônes et le ancien code ; la Phase 7 bis change la marque, ajoute un chargeur et plusieurs modules, et doit permettre le partage de l’application sans service externe ni nouvelle dépendance côté serveur.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Garder `prime-v1` et espérer le rafraîchissement navigateur | Aucun changement | Icônes et modules restent périmés sur les téléphones installés |
| Générer le QR code via une API tierce | Aucun fichier local | Fuite de l’URL, dépendance réseau, contraire au cahier des charges |
| Emballer une bibliothèque QR complète | API riche | Plusieurs fichiers et poids inutile |
| `qrcode-generator` de Kazuhiko Arase (MIT), un seul fichier, rendu SVG sur le téléphone | Local, léger, licence claire | API minimale, rendu à cadrer manuellement |

**Décision.** Le service worker passe en `prime-v3` avec un nouveau précache : les quatre SVG officiels, les PNG 16/32/180/192/512, le chargeur, `phase7bis.css`, les modules `loader`, `refresh`, `share`, `install`, `motion`, `action-sheet`, `dialog`, `focus-trap` et `offline.html` ; la démo et la bibliothèque QR ne sont plus précachées, `/api` reste exclu, la mise à jour reste proposée sans rechargement forcé. Le rouge `#FC1723` est réservé au logo, l'orange `#FF4F00` aux actions ; le logo complet intègre « Logistics » et remplace les anciens lockups supprimés. Le partage utilise `qrcode-generator` (fichier unique + licence MIT fournie), chargé à la demande, avec `app.public_url` vide en dev et avertissement « Lien local : ne fonctionne que sur ce réseau ». Le lien contient `?src=qr` et ouvre le guide d'installation ; le bandeau est reporté à 3 jours avec « Plus tard » et retiré définitivement en mode standalone, sans notifications push.

**Conséquences.** 25 assertions PWA, 87 assertions au total, Lighthouse 100/100/100, loader ≥ 2 s mesuré, CARTO et repli OSM vérifiés, toasts d’actualisation constatés. Le QR code ne transmet aucune donnée de tournée et ne dépend d’aucun service tiers. Le rafraîchissement conserve `localStorage` ; l’effacement total demande une seconde confirmation, vide `localStorage`, Cache Storage et le service worker.

## ADR-009 : Finitions, chargeur noir et préparation à la production

Statut : accepté (2026-11-27)

**Contexte.** L'utilisateur a validé la Phase 7 bis puis demandé un nouveau logo (mot « Logistics » intégré), un rouge `#FC1723`, un chargeur noir sans duplication du mot, puis la Phase 8 : relecture de code, accessibilité, robustesse, budget de première visite et configuration de production. Les téléphones installés doivent récupérer la nouvelle marque.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Conserver `prime-v2` et le logo existant | Aucun changement de version | Anciens SVG et ancien rouge restent visibles sur les appareils installés |
| Garder la bibliothèque QR dans le HTML initial | Code plus simple | ~55 Ko transférés à chaque première visite pour une feuille rarement ouverte |
| Laisser chaque dialogue gérer son propre clavier | Aucun module partagé | Piège de focus et restitution du focus dupliqués, comportements divergents |
| Serveur Apache sans `.htaccess` de production | Configuration minimale | HTTPS, en-têtes et cache laissés à l'appréciation de l'hébergeur |

**Décision.** Nouveaux `prime-logo.svg` / `prime-logo-white.svg`, suppression des lockups et de toutes leurs références, rouge `#FC1723` dans les icônes et tokens, PNG régénérés. Le chargeur passe en fond `#0A0A0A` avec `theme-color` noir puis blanc, logo blanc 260 px, ligne de même largeur, camionnette maintenue dans les bords, pourcentage fixe centré, crédit bas et respect de `prefers-reduced-motion`. Le service worker passe en `prime-v3`, le QR est chargé à la demande, `focus-trap.js` est partagé par les deux dialogues, et `public/.htaccess` durcit la production. L'effacement « Tout effacer » utilise désormais l'environnement courant, y compris en `prod`.

**Conséquences.** 87 assertions PHP vertes, 0 erreur de lint, Lighthouse 100/100/100 (accessibilité, bonnes pratiques, SEO), première visite ≈ 378 Ko hors tuiles, 0 erreur console, dialogues navigables au clavier avec Échap et focus restitué. Le score de performance Lighthouse n'est pas mesurable avec les outils disponibles ici ; le budget de transfert et les timings sont documentés à la place.

## ADR-010 : Centrage des panneaux sans `transform` (recette n°1)

Statut : accepté (2026-11-27)

**Contexte.** En 393 × 852, le panneau bas commençait à 50 % de la largeur : `left: 50 %` plus `translateX(-50 %)` était remplacé par le `translateY` des animations, lesquelles écrasaient le centrage. Le même motif existait sur les autres panneaux, toasts et bandeaux.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Ajouter `translateX(-50 %)` à chaque image clé | Correction ponctuelle rapide | Fragile : toute nouvelle animation casse le centrage à nouveau |
| Laisser le centrage par `transform` et animer un enfant | Préserve le `translateX` | Double enveloppe inutile et comportements divergents selon les panneaux |
| Supprimer le centrage par `transform` | Géométrie indépendante des animations | Aucun, les panneaux mobiles sont déjà pleine largeur |

**Décision.** Les panneaux utilisent `left: 0 / right: 0 / width: 100 %` ; les éléments étroits utilisent `margin-inline: auto` ; toutes les animations concernées passent en `translateY` ou opacité. Le service worker passe en `prime-v4` pour que les téléphones installés récupèrent le CSS corrigé.

**Conséquences.** 27 assertions PWA vertes, 0 erreur console, mesures conformes à 360, 393 et 430 px après ouverture, fermeture et glissement, sans débordement horizontal.

## ADR-011 : Logo complet dans l'en-tête (recette n°1)

Statut : accepté (2026-11-27)

**Contexte.** Le client a signalé que la pastille « P + Prime Logistics » n'était pas le logo validé. Le logo officiel complet existe déjà en SVG pour le chargeur, le guide et le partage, mais pas dans l'en-tête de l'accueil.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Agrandir l'icône P et conserver le texte séparé | Réutilise les styles existants | Double représentation de la marque et rendu non conforme au logo validé |
| Insérer le logo complet en `img` | Fidèle à la charte, un seul élément, `alt` accessible | Hauteur à ajuster pour ne pas écraser les boutons |
| Dessiner le logo en SVG inline | Aucune requête supplémentaire | Duplique un SVG long et complexe dans le DOM |

**Décision.** L'en-tête insère `prime-logo.svg` dans une pastille blanche de 52 px, avec 8 × 14 px de marges internes et l'ombre existante ; l'image mesure 38 px de haut (110 px de large environ) et porte `alt="Prime Logistics"`. Les styles de l'ancienne pastille à pastille noire sont supprimés.

**Conséquences.** 29 assertions PWA vertes, 0 erreur console, image chargée, aucun texte parasite, trois boutons de 44 px centrés sur la pastille en 393 × 852.

## ADR-012 : Micro-animations centralisées et mouvement réduit (recette n°1)

Statut : accepté (2026-11-27)

**Contexte.** Le client demande un retour visuel immédiat sur douze interactions, entre 150 et 600 ms, en n'animant que `transform`, `opacity` ou la couleur de fond, avec un comportement spécifique sous `prefers-reduced-motion` et une vibration de 10 ms sur quatre actions seulement.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Une animation par écran, au fil du code | Correction rapide | Règles divergentes, mouvement réduit impossible à garantir |
| Helpers partagés dans `motion.js` + classes CSS dédiées | Durées et garde-fous centralisés, testable | Léger fichier supplémentaire déjà précaché |
| Bibliothèque d'animation externe | Effets nombreux | Dépendance inutile, budget et V0 native écartés |

**Décision.** `motion.js` expose le haptique tolérant, le retour d'appui et le ripple ; les écrans ajoutent des classes courtes pilotées par CSS. Les animations ne touchent que `transform`, `opacity` et couleurs ; le recentrage utilise `fitBounds` avec `duration: 0.6`. Sous `prefers-reduced-motion`, les transitions perdent `transform`, les animations sont remplacées par de simples fondus d'opacité ou désactivées, l'indicateur d'onglets et le ripple disparaissent.

**Conséquences.** 99 assertions PHP vertes (37 PWA), 0 erreur de lint et 0 erreur console, durées comprises entre 150 et 600 ms, affichage conforme en 393 × 852 et aucun déplacement sous mouvement réduit.

## ADR-013 : Géolocalisation locale et géocodage inverse (recette n°2)

Statut : accepté (2026-11-28)

**Contexte.** Le client veut que la carte s'ouvre sur la position du livreur, avec un repère visuellement distinct du dépôt noir et des arrêts orange, et la possibilité de définir le dépôt depuis sa position. Aucune position ne doit être suivie en arrière-plan ni enregistrée automatiquement.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Suivi continu avec envoi périodique au serveur | Position toujours à jour | Vie privée, batterie et données personnelles hors du téléphone : refusé |
| `getCurrentPosition` unique au lancement, puis `watchPosition` seulement à l'écran | Position fraîche sans suivi caché | Gestion de la visibilité et du refus à écrire |
| Aucune géolocalisation, saisie manuelle seule | Zéro permission | Ne répond pas à la demande |

**Décision.** `geo.js` demande la permission après le chargeur, uniquement en HTTPS, avec `enableHighAccuracy`, `timeout: 10s` et `maximumAge: 60s`. La position reste en mémoire ; seuls `denied` et `noticeShown` sont persistés dans une clé dédiée. `watchPosition` s'arrête sur `visibilitychange → hidden` et reprend au retour ; un refus est mémorisé. Le marqueur bleu cerclé de blanc vit sur un calque Leaflet séparé. Le geste explicite « Utiliser ma position » appelle `reverse-geocode`, action protégée et limitée à 20 requêtes/min/IP, avec le cache et le verrou global de Nominatim. Sans dépôt, la position sert de `viewbox` à la recherche. `Permissions-Policy` passe à `geolocation=(self)` ; le service worker passe en `prime-v5`.

**Conséquences.** 129 assertions PHP vertes (60 PWA), 0 erreur de lint et 0 erreur console, Lighthouse 100/100/100, permission refusée sans nouvelle demande au relancement, aucune coordonnée dans `localStorage`, API 200/400/403 selon les cas.

## ADR-014 : Panneau bas à trois crans par translation (recette n°2, point 3)

Statut : accepté (2026-11-28)

**Contexte.** Le client veut trois positions aimantées (25 / 50 / 90 %), un glissement au doigt depuis la poignée et l'en-tête, un bouton principal toujours visible, une liste qui défile sans conflit, un recadrage de carte sur la zone dégagée et le même comportement sur l'écran Tournée. Le panneau existant n'avait qu'un booléen `sheetExpanded` et changeait de `max-height`.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Animer `height` entre les crans | Lecture simple du DOM | Reflow à chaque frame, saccades et footer qui saute |
| Hauteur fixe 90 % + `translateY` | Geste fluide, une seule propriété animée | Pied à compenser par une transform inverse |
| Bibliothèque de bottom sheet | Gestes et inertie prêts | Dépendance lourde, styles hors design system, budget V0 dépassé |

**Décision.** `ui/sheet.js` maintient le panneau à 90 % de la hauteur et déplace uniquement `translateY` via `--sheet-offset` (avec `--sheet-offset-dvh` et repli `vh`). Les crans sont 65 / 40 / 0 ; l'état reste local au module pour ne pas déclencher `render()` pendant le geste. Pointer Events gèrent seuil 6 px, capture après le seuil, vitesse sur 120 ms, aimantation au plus proche et ressort ; la poignée est un bouton avec `aria-label` et `aria-expanded`, les flèches haut/bas changent de cran et `prefers-reduced-motion` supprime la transition. Le pied est `position: absolute` avec une translation inverse de celle du panneau. La liste ne cède le geste au panneau que si elle est déjà en haut et qu'on tire vers le bas. `mapInsets()` mesure l'intersection réelle carte/panneau et `refreshMapInsets()` recadre après chaque cran. Le service worker passe en `prime-v6`.

**Conséquences.** 139 assertions PHP vertes (70 PWA), 0 erreur de lint et 0 erreur console, Lighthouse 100/100/100. À 430 × 932, crans mesurés à 25 / 50 / 90 %, bouton visible dans les trois, bande de carte de 93 px en haut au cran agrandi, page immobile, geste lent et rapide vérifiés, clavier puis retour au cran précédent, mouvement réduit immédiat, retour accueil à 50 %.

## ADR-015 : Autocomplétion Photon derrière le proxy PHP (Phase 9)

Statut : accepté (2026-11-28)

**Contexte.** La saisie d'adresse est lente. Nominatim interdit l'autocomplétion côté client ; la CSP `connect-src 'self'` interdit de toute façon un appel direct du navigateur vers un tiers. Le client a retenu Photon pendant la frappe et Nominatim pour le géocodage final.

| Option | Avantage | Inconvénient |
|---|---|---|
| Appel navigateur → Photon | Zéro code serveur | CSP, User-Agent absent, quotas impossibles à maîtriser |
| Proxy PHP vers Photon avec cache et throttle | UA identifié, quota, cache, erreurs contrôlées | Une action API et un client de plus |
| Geoapify Autocomplete | Qualité et SLA | Clé à gérer, dépendance payante au-delà du quota gratuit |

**Décision.** Nouveau `PhotonClient` et nouvelle action `autocomplete` protégée par `OriginGuard` et `RateLimiter`. Requête minimale `q`, `lat`, `lon`, `limit`, `lang=fr` ; clé de cache sur texte normalisé + zone + limite, TTL court, verrou `photon` distinct de `nominatim`. Le front démarre à 3 caractères, applique un debounce de 300 ms et annule la requête précédente avec `AbortController`. Le choix d'une suggestion fournit directement les coordonnées ; aucun second géocodage. La saisie libre conserve Nominatim et sa confirmation sur carte.

**Conséquences.** Pas de clé supplémentaire, pas de cache côté service worker, respect de la politique Nominatim. Le client doit gérer trois états explicites et le clavier `listbox`. Le quota par IP est fixé dans `rate_limit.autocomplete`.

## ADR-016 : Tournée exécutable avec reprise et durées issues des horodatages (Phase 10)

Statut : accepté (2026-11-28)

**Contexte.** Ouvrir Waze ou Plans peut suspendre ou fermer la PWA sur iOS. Un compteur `setInterval` perd le temps réel et ne survit pas à la reprise. Le client veut « Y aller », « Arrivé », « Terminé », « Échec / Absent », une annulation et un récapitulatif réel vs estimé.

| Option | Avantage | Inconvénient |
|---|---|---|
| État en mémoire, sauvegarde à la clôture | Simple | Perte totale si iOS ferme l'application |
| Compteur temps réel + sauvegarde périodique | Progression visible continue | Durées fausses après suspension, écriture excessive |
| Sauvegarde à chaque action, durées recalculées | Reprise exacte, historique fiable | Plus d'écritures, modèle à versionner |

**Décision.** Le format `Tour` est posé avant l'interface. Chaque transition (`pending` → `en_route` → `arrived` → `done` ou `failed`) est horodatée en ISO et sauvegardée immédiatement ; `serviceS` et les totaux sont calculés à partir des horodatages. « Y aller » sauvegarde avant d'ouvrir un lien par coordonnées ; le fournisseur est mémorisé (Waze si choisi, sinon Plans sur iPhone et Google Maps sur Android). La permission GPS est demandée au premier « Démarrer », validé comme changement de la recette n°2, avec échec non bloquant. Wake Lock est demandé quand supporté. « Échec / Absent » avec note courte et annulation 5 s font partie du MVP.

**Conséquences.** Reprise exacte après rechargement ou suspension. Aucun suivi GPS continu : seules les captures aux clics sont conservées. La clôture calcule conduite = total − temps sur place et compare avec la durée OSRM.

## ADR-017 : Historique en IndexedDB et sauvegarde JSON (Phase 11)

Statut : accepté (2026-11-28)

**Contexte.** `localStorage` plafonne vers 5 Mo et bloque l'interface ; il contient déjà la saisie en cours et la dernière tournée. L'historique doit survivre au temps sans serveur et être exportable lors d'un changement de téléphone.

| Option | Avantage | Inconvénient |
|---|---|---|
| `localStorage` pour l'historique | Aucun nouveau module | Quota, blocage, pas de requêtes indexées |
| IndexedDB natif | Quota élevé, transactions, recherche par date | API asynchrone plus verbeuse |
| Cache API du service worker | Déjà présent | Stockage de réponse HTTP, pas de modèle métier, nettoyage imprévisible |

**Décision.** Un module maison `history-store.js` isole IndexedDB ; `navigator.storage.persist()` est demandé sans être bloquant. Les réglages et la saisie en cours restent dans `localStorage`. La dernière tournée existante est importée une seule fois, sans suppression de la clé source, avec un marqueur d'import. Export/import JSON dans les réglages constitue la seule sauvegarde hors téléphone. Le calendrier natif affiche les mois en français avec semaine commençant le lundi.

**Conséquences.** Aucune dépendance ni serveur. Migration non destructive, mais deux emplacements temporaires coexistent pour la dernière tournée. L'import JSON doit être validé avant écriture pour ne pas corrompre l'historique.

## ADR-018 : Géométrie des tronçons pour la carte de progression

Statut : accepté (2026-11-28)

**Contexte.** La carte devait colorer chaque tronçon selon la progression (parcouru, en cours, restant), y compris hors ligne et après rechargement. La réponse OSRM globale ne fournit qu'une géométrie continue.

**Options envisagées.**

| Option | Avantage | Inconvénient |
|---|---|---|
| Appel OSRM par tronçon avec `steps=true` | Géométrie fidèle aux rues | Jusqu'à 25 appels supplémentaires, quota du service public, délai de planification |
| Découper la géométrie globale aux points de passage | Un seul appel OSRM | Découpage approximatif, les sommets ne tombent pas exactement sur les arrêts |
| Segment droites entre points (`plan.legs[].geometry`) | Zéro appel supplémentaire, reproductible hors ligne et après reprise | Tracé moins détaillé que les rues, mais les couleurs restent correctes |

**Décision.** Chaque `plan.legs[].geometry` est stockée avec les deux extrémités du tronçon lors de la planification ; le solveur reste à deux appels OSRM. La carte utilise ces géométries pour appliquer vert, bleu et orange sans dépendre du réseau.

**Conséquences.** Aucun quota supplémentaire consommé et reprise fiable. Le tracé suit des droites entre arrêts plutôt que les rues ; une amélioration future pourra remplacer ces segments par une géométrie détaillée sans changer le modèle ni les couleurs.
