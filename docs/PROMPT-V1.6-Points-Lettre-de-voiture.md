# Prime Logistics V1.6 — Fenêtre des points, déplacement de points, lettre de voiture

Destinataire : agent de développement (Claude Code ou Antigravity). Dossier : `C:\laragon\www\prime-logistics-v1.1`.
Rédigé le 22/12/2026 après lecture du code. Les numéros de ligne sont indicatifs : cherche le nom de la fonction.

**Objectif** : 3 lots à faire dans l'ordre, **d'une seule traite**, un commit par lot. Ne t'arrête pas entre les lots et n'attends pas de validation : Hamdi vérifie tout à la fin.

| Lot | Contenu | Migration |
|---|---|---|
| 1 | Bouton « Ajouter » invisible sur écran 15 pouces (tournée libre) | aucune |
| 2 | Déplacer un point non livré vers n'importe quelle tournée, à tout moment | `023_deplacement_points.sql` |
| 3 | Lettre de voiture (réglages chauffeur, aperçu, PDF, tournée ou point seul) | `024_lettre_de_voiture.sql` |

---

## 0. Règles communes

1. Lis `AGENTS.md` et respecte-le. Ne lis, n'affiche et ne modifie jamais `config/config.php`.
2. Git : `git status` d'abord. S'il y a des modifications non commitées, arrête-toi et demande. Sinon crée `v1.6` depuis le HEAD actuel (`ci-deploiement`, qui contient l'audit v1.5) ; si `origin/master` contient déjà ce travail, pars de `origin/master`. **Jamais de `git push`**, jamais de fusion dans `master` : une fusion lance le déploiement en production.
3. **Aucun test pendant le développement** (ni écrit, ni modifié, ni lancé). Contrôles autorisés : `php -l`, `node --check`, vérification visuelle. La section 4 sert à la phase de tests, lancée plus tard par Hamdi.
4. PHP 8.3 natif sans Composer, JS natif en modules ES. SQL préparé, toujours filtré par `entreprise_id`. `textContent` pour toute donnée.
5. Toute nouvelle action API est déclarée dans `Roles::ACTIONS` ; si elle écrit, aussi dans `Roles::ECRITURE` **et** dans la liste d'écriture en tête de `public/assets/js/api.js`. « Voir en tant que » reste en lecture seule.
6. Migrations idempotentes (`information_schema`, comme 020 et 022). Applique-les en local seulement.
7. À chaque lot : version +1 dans `public/index.php` (`$assetVersion`) et dans `public/sw.js` (`VERSION` et `ASSET_VERSION`). Tout nouveau JS/CSS va dans `SHELL_ASSETS`. À la fin : `VERSION_APPLI = '1.6.0'` et `CHANGELOG.md`.
8. Design : réutilise les composants Liquid Glass existants (`lg-panel.js`, `lg-alert.js`, `fenetre-libre.js`, `ile-bureau.js`, `island.js`). N'invente ni couleur ni style. Tout en français, heures au format 24 h.
9. Si une migration n'est pas encore appliquée, l'application existante doit continuer à fonctionner (même précaution que `tableSupprimesExiste()`).

---

## LOT 1 — Le pied des fenêtres passe sous le Dock

### Cause (trouvée dans le code)
- `lg-windows.js › borner()` autorise une hauteur de `innerHeight − 60` et un `y` jusqu'à `innerHeight − 60`. La taille mémorisée dans `localStorage` (`pl.bureau.fenetre.v1`) peut donc descendre sous le Dock. Seule la taille par défaut réserve sa place (`BAS_RESERVE = 100`).
- `tournee-libre-points.js › positionnerPanneau()` copie la hauteur de la fenêtre « Tournée libre ». Le pied (compteur, « Tout effacer », « Ajouter (N) ») se retrouve sous le Dock, dont le `z-index` (40) dépasse celui du panneau (6).
- `ui/fenetre-libre.js › borner()` a le même défaut (fiche de livraison).

### À faire
1. Crée `public/assets/js/ui/zone-bureau.js` et utilise-le dans les 3 fichiers ci-dessus, à la place des calculs locaux :
   - `basUtile(): number` → haut du Dock visible (`#lg-dock`, `getBoundingClientRect().top`) − 12 px ; `innerHeight − 16` si le Dock est masqué ou absent.
   - `bornerFenetre({x, y, w, h}, {largeurMin, hauteurMin, hautMin = 40}) → {x, y, w, h}` : garantit `y + h ≤ basUtile()`. Réduis d'abord la hauteur jusqu'à `hauteurMin`, puis remonte `y` jusqu'à `hautMin`. Si l'écran est trop petit pour `hauteurMin`, la hauteur devient l'espace disponible.
2. Applique ce bornage à l'ouverture, à la lecture de la taille mémorisée, au redimensionnement du navigateur, pendant et après un déplacement ou un étirement. Une ancienne taille trop grande se corrige seule, sans vider le `localStorage`.
3. Panneau « Ajouter des points » : hauteur calculée avec `basUtile()`, repositionné quand la fenêtre parente bouge ou change de taille.
4. En-tête, recherche, filtre Tous/Magasins/Boutiques et pied sont fixes ; **seule la liste des points défile**. Aujourd'hui la recherche défile avec la liste.
5. Écran peu haut (`max-height: 760px`, ordinateur) : lignes de points à 48 px, pied à 52 px, marges réduites. Le texte reste à 13 px minimum.
6. La pastille rouge du panneau est décalée vers la gauche : aligne-la à 16 px du bord droit.

### Terminé quand
- À 1366×625, 1366×768, 1440×780, 1536×730 et 1920×950 : « Ajouter (N) » et « Affecter » sont entièrement visibles et cliquables, au-dessus du Dock.
- Avec `pl.bureau.fenetre.v1 = {"x":16,"y":44,"w":392,"h":1000}` enregistré avant l'ouverture, le résultat est le même.
- Aucun changement sur mobile. Planning, Répartition, Réglages et fiche de livraison gardent leur pied visible.

---

## LOT 2 — Déplacer un point vers une autre tournée

### 2.1 Règles métier

| État du point dans la tournée d'origine | Déplacement |
|---|---|
| À venir ou en route, pas encore arrivé | Oui : quitte la tournée A, entre dans la tournée B |
| Échec ou non visité | Oui : **nouveau passage** dans B ; la trace reste dans A |
| Chauffeur sur place (`arrivee_reelle` renseignée ou livraison ouverte) | Non : « Le chauffeur est déjà sur place » (409 `POINT_EN_COURS`) |
| Livré | Non (409 `POINT_LIVRE`) |

- Qui : admin et dispatcher. Le chauffeur est informé, il ne déplace pas lui-même.
- Tournée d'arrivée : toute tournée non terminée d'aujourd'hui ou d'une date future, prévue ou en cours, de n'importe quel chauffeur.
- Refus si B contient déjà ce point à faire : 409 `POINT_DEJA_PRESENT`.
- Par défaut, le changement vaut **uniquement pour cette journée**. Les points d'une affectation viennent aujourd'hui de `tournees_types_lieux`, partagée par toutes les semaines : **ne modifie jamais cette table pour un déplacement du jour**.
- Si A et B viennent de tournées types permanentes et ne sont pas démarrées, propose « Seulement ce jour » (défaut) ou « Toutes les semaines ». Ce second choix réutilise `tourtypes.move_places`.

### 2.2 Base — `023_deplacement_points.sql`
- `affectations_points` : `affectation_id`, `lieu_id`, `action ENUM('ajoute','retire')`, `position SMALLINT UNSIGNED NULL`, `cree_le`, `cree_par`. Clé primaire `(affectation_id, lieu_id)`, clés étrangères en `ON DELETE CASCADE`.
- `points_deplacements` (journal) : `id` (= `operation_id` du client, rend l'appel rejouable sans doublon), `entreprise_id`, `lieu_id`, affectation / tournée / arrêt d'origine et d'arrivée (nullables), `cagettes` NULL, `statut ENUM('applique','annule_terrain')`, `cree_par`, `cree_le`. Index sur `(entreprise_id, arret_source_id)`.
- `tournees.points_revision INT UNSIGNED NOT NULL DEFAULT 0` : +1 à chaque changement fait par le bureau.

### 2.3 Points réels d'une affectation
Crée `src/Repositories/PointsAffectationRepository.php` :
- `lieuxEffectifs(array $affectations): array<string, list<array>>` : points de la tournée type, moins `retire`, plus `ajoute` (à sa `position`, sinon à la fin), puis `AffectationsRepository::appliquerOrdreChauffeur()`. Même forme de sortie que `lieuxParTournees()`, un nombre fixe de requêtes quel que soit le nombre d'affectations.
- Un retour A → B → A supprime la ligne `retire` de A au lieu d'en ajouter une.

Remplace `lieuxParTournees()` par `lieuxEffectifs()` **partout où l'on parle d'une affectation** : `tours.today`, `planning.mine`, `affectations.reorder`, `planning.week`, `preparation.semaine`, `preparation.point`. Tiens compte aussi des points réels dans `ConflitHoraireService` (`points_actifs`, durées), dans la durée estimée du planning, dans `tourneelibre.reutiliser` et dans le détail Historique d'une affectation non faite. Les écrans de tournées types gardent `lieuxParTournees()`.

### 2.4 API — `src/Api/Metier/DeplacementPoints.php`, `src/Services/DeplacementPointService.php`
- `points.tournees_cibles` (lecture, encadrement) — entrée `{date}` ; sortie : par tournée `affectation_id`, `tournee_id`, `nom`, `chauffeur_nom`, `statut`, `depart_prevu`, `points_restants`, `fin_estimee`, `lieu_ids`.
- `points.deplacer` (écriture, encadrement) — entrée `{operation_id, lieu_ids: 1 à 50, source: {affectation_id | tournee_id}, cible: {affectation_id | tournee_id}, portee: 'jour' | 'toujours'}`. `source` vaut `null` pour un ajout simple. Sortie : `{deplaces, position_estimee, avertissements: []}`.
- `tours.points` (lecture, chauffeur, sa propre tournée) — entrée `{tour_id, revision}` ; sortie `{inchange: true}` ou `{revision, arrets: [...]}` : même forme que `tournee_arrets` de `tours.today`, avec en plus le lieu complet, `position` et `preparation`.

Dans **une transaction** :
1. Verrouille affectations et tournées avec `FOR UPDATE`, triées par identifiant (pas d'interblocage entre deux dispatchers). Relis les états après le verrou.
2. Contrôle tous les points, puis tout ou rien.
3. A non démarrée : ligne `retire`. A démarrée : lis les cagettes chargées pour cet arrêt, garde-les dans le journal, puis supprime l'arrêt `prevu` et recale les positions. Point en échec ou non visité : ne touche pas à l'arrêt.
4. B non démarrée : ligne `ajoute`. B démarrée : nouvel arrêt `prevu` avec un UUID du serveur.
5. Position dans B : crée `InsertionPointService`, insertion la moins coûteuse avec la matrice OSRM existante, parmi les seuls arrêts restants, départ = dernière position ou dernier arrêt fait. OSRM indisponible : à la fin, `position_estimee: false`. **Appelle OSRM avant d'ouvrir la transaction.**
6. Préparation : si le point est préparé, rattache `preparations` à B (`affectation_id`, `tournee_id`, `date`). Un point en échec garde sa préparation dans A et la copie dans B.
7. `points_revision + 1` sur les tournées démarrées, invalidation du cache statistiques.

Après le commit : notifie les deux chauffeurs avec `NotificationService` (type `modifiee`, déjà dans l'ENUM). Textes : « Point retiré : {point} » et « Point ajouté : {point} ». Si plusieurs points : « N points ajoutés ».

### 2.5 Téléphone du chauffeur pendant la tournée
La tournée en cours vit sur le téléphone (`liveTour`) : changer la base ne suffit pas.
- Nouveau module `public/assets/js/live-points.js` : appelle `tours.points` toutes les 60 s pendant une tournée en cours, au retour au premier plan, au retour du réseau et à la réception d'un push (le service worker envoie `postMessage({type: 'pl-points-maj'})` aux fenêtres ouvertes). Indépendant du GPS : ne le branche pas sur `tours.position`.
- Envoie d'abord la file d'événements. S'il en reste en attente, n'applique rien et réessaie au passage suivant.
- Fusion par identifiant d'arrêt : retire les arrêts absents du serveur s'ils sont `pending` ou `en_route` ; ajoute les nouveaux à leur position ; **ne touche jamais** à un arrêt `arrived`, `done`, `failed` ou `skipped`. Puis recalcule tracé, heures et fin prévue avec les fonctions existantes. Si « Réorganiser » ou une feuille de livraison est ouverte, attends sa fermeture.
- Informe le chauffeur avec l'île existante : « Point ajouté · {nom} » ou « Point retiré · {nom} ».
- Tournée pas encore démarrée mais déjà préparée sur le téléphone : si les points de `tours.today` ont changé, l'écran « Tournée prête » se recalcule.

### 2.6 Conflits hors ligne (`SyncService`) : le terrain gagne
- `depart` avec une vieille liste : n'enregistre pas les arrêts retirés avant le départ ; crée les points ajoutés que le téléphone ignorait et augmente `points_revision`.
- `arrivee`, `fin_sur_place` ou `echec` pour un arrêt déplacé : le chauffeur A y est vraiment allé. Accepte, recrée l'arrêt dans A avec son identifiant d'origine, passe le déplacement à `annule_terrain`, retire le point de B si B n'y est pas arrivé et préviens B. Si B y est déjà arrivé, garde les deux passages.
- `chargement.enregistrer` et `livraison.enregistrer` doivent suivre la même règle, sans rejet définitif d'une preuve ou d'une photo.
- Une fin de tournée envoyée par un téléphone qui n'a pas reçu un point ajouté laisse ce point non visité : il reste déplaçable.
- **Défaut existant à corriger ici** : `SyncService::affectationId()` choisit une affectation du chauffeur par la date seule. Avec deux tournées le même jour, elle peut lier la mauvaise. Utilise `data.affectationId`, déjà envoyé par `depart`, après contrôle de l'entreprise, du chauffeur et de la date ; garde l'ancien calcul en secours. Même correction dans `tourneeVerrouillee()`.

### 2.7 Interface : un seul composant, accessible partout
Crée `public/assets/js/ui/deplacer-points.js › ouvrirDeplacementPoints({lieux, source, date, onFini})`, basé sur `ouvrirPanneau` :
- titre « Déplacer {point} » (ou « Déplacer N points »), sous-titre « Actuellement : ● Tournée 1 · Karim » ;
- date, par défaut celle de la tournée d'origine ;
- recherche si plus de 6 tournées, puis une ligne par tournée : pastille de couleur, nom, chauffeur, état (« Prévue 05:30 » / « En cours »), « 8 points restants · fin ~11:20 ». Tournée actuelle et tournées contenant déjà le point : grisées, avec la raison ;
- « Seulement ce jour / Toutes les semaines » si la règle 2.1 le permet ;
- si A est démarrée, encadré orange : « La marchandise est déjà dans le camion de {chauffeur A}. Prévoyez la remise à {chauffeur B}. » ;
- boutons « Annuler » et « Déplacer vers Tournée 6 ». Succès : île « Déplacé vers Tournée 6 » avec « Annuler » pendant 5 s (déplacement inverse). Échec : message précis, liste rechargée, rien de modifié à l'écran.

Bouton « ⇄ Déplacer » (icône seule sur les lignes, infobulle et `aria-label`, cible de 44 px sur mobile), sur ordinateur et sur mobile encadrement :

| Écran | Emplacement |
|---|---|
| En direct › détail d'une tournée (`bureau.js`) | chaque arrêt à venir, en échec ou non visité ; le clic ne doit pas ouvrir la fiche |
| Planning (`planning.js`) | menu d'une tournée affectée : « Voir et déplacer les points » → liste des points réels du jour, sélection multiple |
| Tournée type (`tourtype.js`) | menu d'un point : « Déplacer vers une autre tournée » |
| Historique (`historique.js`) | arrêt en échec ou non visité : « Replanifier » |
| Points (`points.js`) | fiche d'un point : « Déplacer », avec choix de la tournée d'origine s'il y en a plusieurs |
| Fiche de livraison (`fiche.js`) | si l'arrêt est en échec |

`live.today` renvoie `arrets: []` pour une tournée pas encore partie : renvoie ses points réels (`statut: 'a_venir'`, `id: null`, `lieu_id`) et ajoute `lieu_id` à tous les arrêts, pour pouvoir les déplacer.

**Répartition automatique, étape Résultat.** Le déplacement existe déjà mais il est caché : le menu « Déplacer vers » (`rep.menuArret`) est ajouté tout en bas de la fenêtre, hors de l'écran.
- Ajoute « ⇄ » sur chaque ligne d'arrêt et ouvre le menu **juste sous la ligne touchée**, visible sans défiler.
- Sur ordinateur, permets aussi de glisser un arrêt d'une carte de tournée à une autre. Le menu reste l'accès clavier et mobile.
- Garde `reevaluerTournees()` pour recalculer. Tant que rien n'est affecté, on déplace entre les tournées calculées ; après « Affecter », le composant commun prend le relais.

### Terminé quand
- Tournée 1 en cours sur un téléphone, tournée 6 en cours sur un autre : un point déplacé disparaît du premier et apparaît sur le second en moins de 60 s, sans relancer l'application.
- La même tournée type, la semaine suivante, garde ses points d'origine.
- Deux dispatchers déplacent le même point en même temps : un seul réussit, le point n'existe jamais en double.
- Téléphone A hors ligne qui livre un point déplacé : la livraison est conservée et le point est retiré de B.
- La préparation (produits, cagettes) suit le point.

---

## LOT 3 — Lettre de voiture

### 3.1 Cadre (transport intérieur, compte d'autrui)
Référence : arrêté du 9 novembre 1999 modifié, articles 4, 5 et 10. La forme est libre. Exigences à respecter :
- Mentions : date d'établissement ; nom, adresse et SIREN (ou n° de TVA intracommunautaire) du transporteur ; date de prise en charge ; nature et quantité, poids ou volume ; nom de l'expéditeur et adresse complète de chargement ; nom du destinataire et adresse complète de déchargement.
- Tournée avec plusieurs destinataires : **une lettre de voiture par véhicule** avec l'heure de la première prise en charge, **plus un état récapitulatif** détaillant chaque lot.
- Établie avant le transport. Support électronique admis s'il est à bord et transmissible aussitôt au contrôleur : **le document doit donc s'ouvrir hors ligne**.
- Conservation : 2 ans.

N'écris nulle part « certifié », « conforme » ou « agréé ». Hors périmètre : CMR internationale, cabotage, déménagement, matières dangereuses.

### 3.2 Base — `024_lettre_de_voiture.sql`
- `profils_transport` (un par utilisateur, `ON DELETE CASCADE`) :
  - chauffeur : `conducteur_nom`, `conducteur_prenom`, `conducteur_telephone` ;
  - camion : `immatriculation`, `marque_modele`, `type_vehicule`, `remorque_immatriculation`, `ptac_kg`, `charge_utile_kg`, `temperature_consigne` ;
  - transporteur : `societe_nom`, `societe_adresse`, `societe_cp`, `societe_ville`, `societe_siren`, `societe_tva`, `societe_licence`, `societe_telephone`, `societe_email` ;
  - expéditeur : `expediteur_nom`, `chargement_adresse`, `marchandise_nature`.
- `entreprises.transport_defaut JSON NULL` : valeurs communes (transporteur, expéditeur, lieu de chargement, nature) réglées par le bureau. Valeur utilisée : champ du chauffeur s'il est rempli, sinon valeur commune, sinon dépôt pour l'adresse de chargement.
- `lettres_voiture` : `id`, `entreprise_id`, `numero` (unique par entreprise), `type ENUM('tournee','point')`, `tournee_id`, `affectation_id`, `arret_id`, `lieu_id`, `chauffeur_id` (tous en `ON DELETE SET NULL`), `date_transport`, `donnees JSON` (copie figée complète), `statut ENUM('valide','remplacee')`, `remplacee_par`, `etabli_le`, `etabli_par`.
- Numéro `LV-2026-000001` : suite par entreprise et par année, attribuée sous verrou, sans doublon.
- Ni `purge.php` ni la suppression d'une tournée dans l'Historique n'effacent une lettre de moins de 2 ans.
- Ne demande pas le numéro de permis : il n'est pas requis. Complète `docs/RGPD.md`.

### 3.3 API — `src/Api/Metier/LettreVoiture.php`, `src/Services/LettreVoitureService.php`
- `transport.profil` / `transport.profil.save` : le chauffeur pour lui-même, l'encadrement pour un chauffeur de son entreprise (`chauffeur_id`). `transport.defaut` / `transport.defaut.save` : encadrement.
- `lettrevoiture.apercu` (lecture) — `{type, tournee_id | affectation_id, lieu_id?}` ; sortie `{donnees, manquants: [{champ, libelle, ou: 'profil' | 'quantite' | 'point', lieu_id?}]}`.
- `lettrevoiture.generer` (écriture) — mêmes entrées plus `quantites: {lieu_id: {cagettes, poids_kg}}`. Refus 422 `LV_INCOMPLETE` avec `manquants` s'il manque une mention obligatoire : jamais de valeur inventée. Données identiques à la lettre valide : renvoie la même. Données différentes : nouvelle lettre, l'ancienne passe à `remplacee`.
- `lettrevoiture.liste` (`tournee_id` ou `affectation_id`) et `lettrevoiture.pdf` (`GET ?id=`, même contrôle d'origine que `medias.get`, `Cache-Control: private, no-store`, nom `Lettre-de-voiture_LV-2026-000001.pdf`).
- Le chauffeur n'accède qu'à ses tournées, le préparateur à rien. Contrôle toujours côté serveur.
- Validation : SIREN à 9 chiffres avec clé de Luhn ; TVA `FR` + 11 caractères ; immatriculation en majuscules, `AB-123-CD` ou ancien format accepté. SIREN **ou** TVA suffit.

**Contenu calculé**
- Points : ceux du lot 2 (`lieuxEffectifs()` avant le départ, `arrets` ensuite), dans l'ordre de passage.
- Quantité par point, première source disponible : quantité saisie dans la demande, cagettes du chargement, cagettes gardées dans `points_deplacements`, cagettes de la préparation. Aucune : `manquants`.
- Nature : réglage « Nature de la marchandise ». Détail des produits du BL dans la lettre d'un point seulement.
- Prise en charge : fin du chargement validé, sinon départ réel, sinon date et heure prévues avec la mention « prévue ».
- Après livraison : heure, nom du responsable et signature lus dans `livraisons` et `medias` au moment de l'affichage, sans modifier `donnees`.

### 3.4 PDF — vrai fichier fait par le serveur
`window.print()` ne donne pas un téléchargement fiable dans une PWA iPhone : ne l'utilise pas ici.
- FPDF 1.86 (`https://github.com/Setasign/FPDF`, tag `1.8.6`), dans `src/Vendor/fpdf/` avec sa licence, chargé seulement par `src/Services/LettreVoiturePdf.php`. Aucune autre dépendance. Convertis les textes en Windows-1252 avec translittération : aucun caractère ne doit faire échouer le PDF.
- A4 portrait, noir et blanc lisible, marges 12 mm, texte 9 pt minimum. Page 1 :
  1. « LETTRE DE VOITURE », « Transport routier intérieur de marchandises », numéro, date d'établissement, prise en charge ;
  2. deux cadres : Transporteur (nom, adresse, SIREN ou TVA, licence, téléphone) | Expéditeur (nom, adresse de chargement) ;
  3. deux cadres : Conducteur (nom, téléphone) | Véhicule (immatriculation, modèle, type, remorque, PTAC, charge utile, température) ;
  4. Destinataire et adresse de déchargement (point seul), ou « Voir l'état récapitulatif : N destinataires » (tournée) ;
  5. Marchandise : nature, nombre de cagettes, poids si connu, total ;
  6. Réserves à la livraison (zone vide) ;
  7. trois cadres de signature : Expéditeur, Transporteur, Destinataire (signature électronique et heure si le point est livré).
- Tournée, pages suivantes, « ÉTAT RÉCAPITULATIF » : n°, destinataire et n° de magasin, adresse complète, nature, quantité, poids, heure de livraison, réserves. En-tête répété, une ligne n'est jamais coupée, total à la fin.
- Pied : numéro, page X/Y, « Généré avec Prime Logistics ». Filigrane « REMPLACÉE » sur une ancienne version.

### 3.5 Écrans
**Réglages chauffeur** (`settings.js › renderSettings`) : nouvelle section « Lettre de voiture » après « Tournée », 4 lignes avec un résumé ou « À compléter » en orange : « Mes informations », « Mon camion », « Société de transport », « Expéditeur et marchandise ». Chaque ligne ouvre un panneau avec libellés visibles, erreurs sous les champs et « Enregistrer ». Une valeur commune du bureau s'affiche avec la mention « Réglé par votre responsable » et reste modifiable.

**Réglages bureau** : ligne « Lettre de voiture · valeurs communes ». Dans Équipe, fiche d'un chauffeur : « Camion et transport ».

**Aperçu en ligne** : `public/assets/js/lettre-voiture.js › ouvrirLettreVoiture({type, tourneeId, affectationId, lieuId})`, panneau de verre sur ordinateur, plein écran sur mobile.
- S'il manque des informations : liste claire avec un bouton par élément (« Compléter mon camion », quantité saisie directement sur la ligne du point). « Générer » reste désactivé tant que la liste n'est pas vide.
- Sinon : la lettre affichée en HTML, mêmes rubriques et mêmes données que le PDF, puis « Télécharger le PDF » et « Partager ». Si les données ont changé depuis la dernière lettre : « Des informations ont changé » et « Mettre à jour la lettre ».
- Charge le PDF en mémoire dès l'ouverture : sur iPhone, le partage doit partir directement du toucher. Utilise `navigator.share({files})` si `navigator.canShare` l'accepte, sinon un lien `download`.
- Après génération, garde données et PDF dans le cache hors ligne (`ecrireCache`, clé `lv:{tournee}:{lieu ou tournee}`) ; efface les entrées de plus de 7 jours. Hors ligne, la dernière lettre s'ouvre avec la mention « Version du {date} {heure} ». À la déconnexion, vide-les.

**Où trouver le bouton « Lettre de voiture »**

| Qui | Tournée entière | Un seul point |
|---|---|---|
| Chauffeur | « Tournée prête » et « Tournée en cours », sous les chiffres ; détail de l'Historique | fiche du point (`point-sheet.js`), sous « Contact » |
| Admin, dispatcher | détail En direct, menu du Planning, détail de l'Historique | ligne d'arrêt En direct, fiche de livraison à côté de « Exporter PDF » |

Tournée préparée sans compte ou sans affectation : bouton masqué.

### Terminé quand
- Un chauffeur au profil vide est guidé jusqu'à une lettre complète sans quitter la tournée.
- Tournée de 12 points : page 1 et état récapitulatif lisibles, total exact. Point seul : un seul destinataire, jamais les autres clients.
- Le PDF se télécharge sur Chrome ordinateur et Android, et se partage ou s'enregistre dans Fichiers depuis la PWA iPhone.
- Mode avion après génération : la lettre s'ouvre toujours.
- Un point déplacé (lot 2) après génération : « Mettre à jour la lettre » est proposé et l'ancienne passe à « remplacée ».
- Un chauffeur ne peut pas ouvrir la lettre d'un autre, même en changeant l'identifiant dans l'adresse.

---

## 4. Cas à couvrir dans la phase de tests (plus tard, sur demande)
- Lot 1 : bornage avec Dock visible ou masqué, taille mémorisée trop grande, 5 tailles d'écran.
- Lot 2 : chaque ligne du tableau 2.1 ; appel rejoué avec le même `operation_id` ; A → B → A ; tournée type inchangée ; OSRM en panne ; deux déplacements simultanés ; `depart`, `arrivee` et livraison tardifs ; deux affectations le même jour pour un chauffeur ; autre entreprise → 404.
- Lot 3 : chaque mention manquante ; Luhn ; numéros sous appels simultanés ; accents et caractères rares dans le PDF ; 50 points ; droits par rôle ; suppression d'une tournée sans perte de la lettre.

## 5. Compte rendu attendu
**Un seul compte rendu, une fois les 3 lots terminés.** Pour chaque lot : commit, fichiers touchés, vérifications faites (dont tailles d'écran), écarts par rapport à ce document avec leur raison, points à valider par Hamdi. Liste à la fin les migrations à appliquer en production et les fichiers à déployer.
En cas de doute sur une règle métier : prends l'option la plus prudente, continue, et note ton choix dans « points à valider ». Arrête-toi seulement si tu es bloqué ou si l'action risque de perdre des données.

Termine par une liste de vérification pour Hamdi : pour chaque lot, les écrans à ouvrir, les gestes à faire et le résultat attendu, sur ordinateur et sur téléphone.
