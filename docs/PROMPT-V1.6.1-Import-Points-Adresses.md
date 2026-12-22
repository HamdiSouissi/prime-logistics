# Prime Logistics V1.6.1 — Import des points : adresses « douteuses » à tort et bouton « Ajouter quand même »

Dossier : `C:\laragon\www\prime-logistics-v1.1`, branche `v1.6`. Rédigé le 22/12/2026 après lecture du code (assets en `v237`).

**Mission, d'une seule traite** : lots 1 à 5, puis tests (lot 6), puis un seul compte rendu.

## 0. Règles
1. Lis `AGENTS.md`. Ne lis, n'affiche et ne modifie jamais `config/config.php`.
2. `git status` d'abord. Modifications non commitées : arrête-toi et demande (ce fichier non suivi est normal : ajoute-le au premier commit). Un commit par lot, **aucun `git push`, aucune fusion dans `master`** (elle déploie en production).
3. Tests : seulement au lot 6, base `prime_logistics_test` uniquement.
4. Corrections ciblées. Ne change ni `matchPlaces()` ni l'autocomplétion : elles sont correctes pour la frappe.
5. CSS/JS servi modifié : version +1 dans `public/index.php` (`$assetVersion`) et `public/sw.js` (`VERSION` et `ASSET_VERSION`), une seule fois à la fin.
6. Tout nouveau contrôle d'accès, action d'écriture et limite se déclare aussi dans `Roles.php`, `WRITE_ACTIONS` / `COUNTER_DIRTY_ACTIONS` / `INVALIDATION_RULES` de `api.js` et `$strictLimits` de `public/api/index.php`.

## 1. Le problème constaté
53 points exportés de la production, puis importés en local : 0 trouvée, 53 douteuses. « Choisir › » propose des lieux sans rapport. Exemple : pour une adresse parisienne du fichier, il propose « Franprix · Confluence », « 17 Rue de Monttessuy, 75007 Paris » et « Boulangerie du Parc ». Impossible de garder l'adresse du fichier.

| N° | Où | Cause |
|---|---|---|
| C1 (principale) | `import-actions.js › locateRow()` | Appelle `matchPlaces()`, prévue pour la saisie : **un seul mot commun suffit** (« rue », « paris »). Dès que le carnet contient quelques lieux, 2 ou 3 lieux sans rapport reviennent, la ligne passe « douteuse » et la fonction s'arrête : **l'adresse n'est jamais cherchée sur Internet**. |
| C2 | `locateRow()` + `ExplicitAddressResolver` | La recherche réseau utilise Photon puis Nominatim, jamais l'IGN. Toute réponse à plusieurs résultats éloignés est « douteuse », même si le premier est exact. |
| C3 | `$strictLimits['resolve_address'] = 20` | 20 appels par minute, alors que l'import en envoie un par ligne. C1 corrigé seul, les lignes au-delà de la 20e risquent d'être refusées (429) puis affichées « Introuvable » à tort. |
| C4 | `importreview.js › exporterDonnees()` | L'export n'écrit ni latitude, ni longitude, ni numéro, ni téléphone, e-mail, informations. Les positions exactes sont perdues. Il exporte aussi les points archivés (`places.list` les renvoie). |
| C5 | `confirmImport()`, compte connecté | Envoie `nom: place.label` : le point prend **l'adresse comme nom**. Type, enseigne, créneau, contact et numéro ne sont pas envoyés. |
| C6 | `confirmImport()` | Aucune ligne n'a de tournée : les points vont dans la tournée du jour du navigateur, **pas en base**. Une seule ligne en a une : tous les points sans tournée sont ajoutés à cette tournée (`?? review.tourName`). |
| C7 | `tourtypes.save` | Un lieu sans `id` est toujours créé : réimporter le même fichier double les points. |
| C8 | `ScheduleFileService › formatNumeric()` | `rtrim('0')` sur un entier : `1040` devient `104`. Un nombre entre 0 et 1 devient une heure (longitude 0,68 → `16:19`). |

Contrôle fait sur l'IGN : « 198 Rue de Crimée 75019 Paris » → `housenumber`, score 0,98 ; « 16 Rue Étienne Marcel 75002 Paris » → `housenumber`, score 0,96. Ces adresses sont donc bien trouvables.

## 2. Lot 1 — Bien chercher chaque adresse

### 2.1 Action serveur `import.localiser`
Entrée : `{ lignes: [{ cle, adresse, lat?, lng? }] }`, 10 lignes maximum. Mêmes rôles que `import`. Limite 60/min. Service dédié `src/Services/LocalisationImportService.php`.

Ordre pour chaque ligne :
1. **IGN** `https://data.geopf.fr/geocodage/search` (`index=address`, `limit=5`), les 10 en parallèle avec `HttpMultiClient::getMany()`. Garde `score`, `type`, `housenumber`, `street`, `postcode`, `city`. **N'envoie pas la position du dépôt** : elle ne doit pas influencer le résultat.
2. **Photon**, seulement si l'IGN ne donne pas de résultat exact.
3. **Nominatim**, seulement pour une recherche unitaire (`approfondie: true`, une seule ligne, utilisée par la fenêtre du lot 2), avec la limite existante d'un appel par seconde.

Cache serveur : seulement les réponses réussies, jamais une panne.

Classement :

| Statut | Condition |
|---|---|
| `trouvee` | `type = housenumber`, même numéro (bis/ter compris), même code postal, même rue, et score IGN ≥ 0,80. **Un résultat exact suffit, même si d'autres résultats existent.** Sans code postal dans le fichier : même ville. |
| `douteuse` | Rue trouvée sans le numéro, code postal différent, score plus faible, ou adresse sans numéro. Renvoie les options et une `precision` : `numero`, `rue` ou `ville`. |
| `introuvable` | Les services ont répondu, aucun résultat utile. |
| `erreur` | Service en panne, délai dépassé ou 429. **Jamais présenté comme « introuvable ».** |

Comparaison sans accents, casse ni ponctuation, avec les abréviations de `Abbreviations`. Traite 75016 et 75116 comme équivalents. Une option d'une autre ville ou d'un autre département n'est jamais proposée si le fichier donne un code postal.

### 2.2 Coordonnées présentes dans le fichier
- Latitude et longitude valides (lat 35 à 52, lng −6 à 19) : cherche quand même l'adresse pour contrôler.
- Adresse exacte à 300 m ou moins, ou service en panne : `trouvee`, avec **les coordonnées du fichier** (elles peuvent viser un quai de livraison).
- Adresse exacte à plus de 300 m : `douteuse`, raison « La position du fichier est à X km de l'adresse », deux options : « Position du fichier » et « Adresse trouvée ».
- Adresse non exacte : `trouvee` avec les coordonnées du fichier.
- Coordonnées absentes ou invalides : recherche normale.

### 2.3 Côté navigateur
- `locateRow()` n'appelle plus `matchPlaces()`. Le carnet ne sert que si l'adresse complète est **identique** après normalisation (numéro, rue et code postal), dans `label`, `secondary` ou les deux réunis, et si le lieu n'est pas archivé. On n'en reprend que les coordonnées : nom, type et contact viennent du fichier.
- Envoi par lots de 10, progression inchangée. Sur 429 : attendre `Retry-After`, réessayer 3 fois au plus.
- Ligne sans nom : l'adresse est cherchée aussi ; le nom proposé reste à valider.
- Statut `erreur` : pastille grise « Non vérifiée », et bouton « Relancer la recherche » au-dessus de la liste, qui ne relance que ces lignes.

## 3. Lot 2 — Fenêtre « Vérifier l'adresse » avec « Ajouter quand même »
Remplace la feuille « Choisir l'adresse » pour les lignes douteuses, introuvables et non vérifiées, sur ordinateur et sur mobile. Le bouton de la ligne devient « Vérifier › ».

**Présentation** : même verre, mêmes champs et mêmes boutons que « Modifier le point » (`ui/lg-edit-place.js`). Réutilise sa carte d'aperçu, ses tuiles et « Ajuster l'épingle » : extrais-les dans un module commun, sans changer « Modifier le point ». Ordinateur : fenêtre centrée de 520 px. Mobile : feuille du bas, boutons toujours visibles. Fermeture par la croix, Échap ou le fond, sans rien ajouter. Côté chauffeur (mobile « Clarté »), garde les composants de cet écran.

**Contenu, de haut en bas**
1. Titre « Vérifier l'adresse », sous-titre = nom du point.
2. « ADRESSE DU FICHIER » : champ modifiable rempli avec l'adresse du fichier, et bouton « Rechercher ».
3. État de la recherche, sur une ligne.
4. « RÉSULTATS » : 5 au plus. Adresse complète, code postal et ville, étiquette « Numéro exact », « Rue seulement » ou « Ville seulement ». Jamais seulement un nom de magasin.
5. Carte de 180 px avec l'épingle du résultat sélectionné et « Ajuster l'épingle ».
6. Boutons : « Annuler », « Ajouter quand même » (secondaire), « Utiliser cette adresse » (noir).

**Déroulé obligatoire**
1. À l'ouverture, une **nouvelle recherche approfondie part toute seule**. Les deux boutons d'ajout sont désactivés, avec « Recherche de l'adresse… ».
2. **Résultat exact** : présélectionné, message vert « Adresse trouvée ». « Utiliser cette adresse » est actif, « Ajouter quand même » est masqué car inutile.
3. **Résultat approché** : message orange « Numéro introuvable, position approximative ». « Utiliser cette adresse » prend l'adresse du résultat. « Ajouter quand même » garde **l'adresse écrite dans le fichier** avec la position de l'épingle.
4. **Ville seulement** : « Ajouter quand même » reste désactivé tant que l'épingle n'a pas été déplacée. Aide : « Placez l'épingle au bon endroit pour ajouter ce point ».
5. **Aucun résultat** : carte centrée sur la ville du code postal si elle est connue, sinon sur le dépôt, **sans épingle**. L'utilisateur touche la carte pour la poser, puis « Ajouter quand même » devient actif.
6. **Service en panne** : « Recherche indisponible, l'adresse n'a pas pu être vérifiée » et « Réessayer ». Ajout possible seulement avec une épingle posée à la main.
7. Clic sur « Ajouter quand même » : confirmation « Ajouter ce point sans adresse vérifiée ? » / « Le chauffeur sera guidé vers l'épingle de la carte. Vérifiez qu'elle est au bon endroit. » Boutons « Revoir la position » et « Ajouter quand même ».
8. Modifier le champ d'adresse désactive l'ajout jusqu'à la fin de la nouvelle recherche. Une réponse d'une ancienne recherche est ignorée.

Un point n'est **jamais** ajouté sans coordonnées ni avec la position du dépôt par défaut. Pas de bouton « tout ajouter quand même ».

Après validation, la ligne passe dans « Trouvées ». Ajoutée quand même, elle porte l'étiquette orange « Position manuelle », et l'étape Ajout affiche « N points avec position placée à la main ».

## 4. Lot 3 — Enregistrer correctement
Nouvelle action `places.import` (admin et dispatcher, écriture, CSRF, 500 lignes maximum, **une seule transaction**). Entrée : lignes avec `tournee` (ou `null`), `nom`, `numero`, `adresse`, `lat`, `lng`, `type`, `enseigne`, `creneau_debut`, `creneau_fin`, `telephone`, `email`, `informations`.

- Mêmes validations que `places.save`. Une ligne invalide annule tout, avec son numéro et la raison.
- **Nom = nom du fichier.** Adresse = adresse complète avec code postal et ville.
- Lieu déjà présent (même nom normalisé, à moins de 100 m) : réutilisé, jamais dupliqué ni écrasé. Deux magasins différents au même endroit restent deux points. Même règle entre les lignes du fichier.
- Lieu archivé : non réactivé, compté à part.
- Ligne avec tournée : ajoutée à la fin de la tournée type de ce nom, créée si besoin, sans doublon et sans toucher à ses autres points. Un même point peut être dans plusieurs tournées. Notifie les chauffeurs comme `tourtypes.save` si une tournée affectée change.
- Ligne sans tournée : point enregistré dans Points, **dans aucune tournée**.
- Réponse : `{ crees, reutilises, archives_ignores, tournees }`.

`confirmImport()` l'utilise pour tout compte admin ou dispatcher. Sans compte, le comportement local reste, mais sans mettre une ligne sans tournée dans la tournée d'une autre. Désactive le bouton pendant l'envoi. En cas d'échec, l'écran de contrôle reste ouvert et rien n'est perdu.

Ensuite : recharge les points, puis ouvre Tournées si une tournée est concernée, sinon Points. Message : « 53 points importés », avec « N déjà présents » si besoin. L'étape Ajout affiche « Sans tournée » pour ces lignes, et non « Tournée du jour ».

## 5. Lot 4 — Export et réimport sans perte
- Export et modèle, mêmes colonnes et même ordre : `Tournée, Nom, numero, Adresse, Type, Enseigne, Créneau début, Créneau fin, Téléphone, E-mail, Informations, Latitude, Longitude`. Coordonnées avec un point décimal et 6 décimales. Latitude et Longitude restent vides dans le modèle.
- N'exporte pas les points archivés.
- L'import accepte `latitude`/`lat` et `longitude`/`lng`/`lon`, avec point ou virgule. Un fichier sans ces colonnes, comme celui de Hamdi, reste accepté.
- Corrige C8 : ne retire les zéros de fin que s'il y a une partie décimale, et ne convertis en heure que les colonnes de créneau. Vérifie que le catalogue produits, qui utilise aussi `parseTable()`, garde ses codes-barres intacts.
- Une longitude négative neutralisée (`'-0.57`) doit être relue correctement.

## 6. Lot 5 — Finitions
`CHANGELOG.md` en 1.6.1, `version.js`, version des assets. Aucune migration n'est attendue : si tu penses qu'il en faut une, arrête-toi et demande.

## 7. Lot 6 — Tests
Géocodage simulé : les tests n'appellent pas les vrais services.
1. Carnet contenant les 3 lieux de l'exemple, import de « 198 Rue de Crimée 75019 Paris » : trouvée, et aucun de ces lieux proposé.
2. 53 lignes : toutes traitées, aucune « Introuvable » à cause d'un 429.
3. Classement : exact parmi plusieurs résultats, rue seule, mauvais code postal, ville seule, vide, panne.
4. Coordonnées du fichier : proches, éloignées de plus de 300 m, invalides, service en panne.
5. « Ajouter quand même » : inactif pendant la recherche, inactif sans épingle, ajout avec l'adresse du fichier et la position de l'épingle, réponse tardive ignorée.
6. `places.import` : nom, type, enseigne, créneau, contact et numéro conservés ; sans tournée ; deux tournées ; réimport sans doublon ; ligne invalide = rien d'enregistré ; chauffeur, préparateur et sans CSRF refusés ; autre entreprise isolée.
7. Export puis import CSV et XLSX : mêmes données ; numéro `1040` et longitude `0.68` intacts.

Adapte `tests/v11-import.test.mjs`, qui simule `resolve_address`, à la nouvelle action. Puis lance `node scripts/tests-complets.mjs`.

Contrôle réel, une seule fois, sans enregistrer : cherche avec les vrais services « 198 Rue de Crimée 75019 Paris », « 16 Rue Alexandre Parodi 75010 Paris », « 22 Rue Louis Blanc 75010 Paris », « 13 Rue du 8 Mai 1945 75010 Paris », « 3 Rue de Marseille 75010 Paris », « 16 Rue Étienne Marcel 75002 Paris », « 3 Rue des Haudriettes 75003 Paris ». Donne le statut obtenu pour chacune. Captures de la fenêtre en 1366×768 et 390×844.

## 8. Compte rendu
1. Verdict en une phrase.
2. Tableau C1 à C8 : corrigé ou non, fichier, commit, test.
3. Résultat des 7 adresses réelles.
4. Dernière passe complète : OK, échecs, ignorées. Une suite ignorée n'est pas une suite réussie.
5. Ce qui n'a pas pu être vérifié, et tes choix.
6. Fichiers à déployer.
