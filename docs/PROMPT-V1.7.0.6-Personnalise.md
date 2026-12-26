# Prime Logistics V1.7.0.6 : « Personnalisé », développement et design

Dossier : `C:\laragon\www\prime-logistics-v1.1`, branche `v1.7.1`. Écrit d'après le code du commit `c8c294b` (assets v282).
Maquettes validées par Hamdi : `docs/maquettes/v1.7.0.6-personnalise/`, un `.html` par écran (S1 à S9 pour le bureau, S10 à S13 pour le chauffeur) et deux planches `.webp`. Les tailles, les couleurs et les textes se lisent dans le `.html`.

But : l'administrateur fabrique son propre déroulé de livraison avec des blocs, le vérifie, puis le publie à ses chauffeurs.
Fais tous les lots d'une traite, un commit par lot, puis un seul compte rendu. **Ne commence pas la 1.7.1.**

## 0. Règles

1. Lis `AGENTS.md` et `docs/AJOUTER-UNE-ACTIVITE.md`. Ne lis, n'affiche et ne modifie jamais `config/config.php`.
2. **Aucun test écrit, modifié ou lancé.** Contrôles permis : `php -l`, `node --check`, la migration 032 lancée deux fois sur `prime_logistics_test`, l'ouverture des écrans sur `prime_logistics_maquette`.
3. **Aucun `git push`, aucune fusion dans `master`.** Aucune purge exécutée. Aucun e-mail à une vraie adresse.
4. Les sept activités existantes ne changent ni d'écran, ni de texte, ni de comportement. Un affichage dépend d'un bloc, d'un module ou d'une donnée de la définition, jamais du code `personnalise` testé dans un écran.
5. Tout calcul du moteur est identique en PHP et en JavaScript : conditions, obligations, vérification.
6. Une preuve de terrain n'est jamais refusée : une valeur douteuse est ignorée et journalisée, sans réponse 4xx.
7. **Tout ce que l'administrateur écrit est du texte** : `textContent` à l'écran, échappé dans le PDF. Requêtes préparées, filtre `entreprise_id` partout.
8. Chaque nouvelle route entre dans `Security/Roles.php` (rôles, et liste des écritures) et, si elle écrit, dans la liste des écritures de `api.js`.
9. Reprends les classes `lv-*`, `co-*`, `ch-*`, `ph-*`, `pa-*` et `en-*`. Nouvelles classes : `pe-…`. Aucune bibliothèque nouvelle.
10. Noms et chiffres des maquettes sont fictifs. Carte, barre de menus et Dock n'y sont que le décor.
11. Si une maquette contredit cette consigne, la consigne gagne. Doute métier : option la plus prudente, continue, note ton choix.
12. **Toute fenêtre de dialogue s'ouvre avec `ouvrirFeuille` et `enteteFeuille`** : fond, voile, croix. Une icône s'appelle par un nom qui existe dans `iconeLv` ; ajoute au `switch` celles qui manquent.

## Lot 0 : départ

1. `git status`. Les fichiers déjà modifiés ou non suivis dans `docs/`, `Claude outputs/` et `storage/` sont connus : ne les touche pas. Toute autre modification : arrête-toi et demande.
2. Vérifie que `c8c294b` est dans l'historique et que les assets sont en `v282` ou plus. Sinon, arrête-toi.
3. Étiquette locale `v1.7.0.5` sur `c8c294b`, si elle n'existe pas. Ne note nulle part que la 1.7.0.5 est testée : la recette de Hamdi reste à faire.
4. `VERSION_APPLI = '1.7.0.6'`, entrée `[1.7.0.6]` dans `CHANGELOG.md`. Ajoute au commit ce prompt et les maquettes, rien d'autre de `docs/`.

## Lot 1 : données et registre

### Trois objets à ne pas confondre

| Objet | Où | Qui le lit |
|---|---|---|
| **Brouillon** : un seul par entreprise | `deroules_brouillons` | L'éditeur seulement. Jamais envoyé à un chauffeur |
| **Version publiée** : le contenu complet de l'éditeur, figé | `deroules_versions` | L'éditeur : versions, comparaison, reprise |
| **Protocoles** : les deux définitions prêtes pour le moteur | `protocoles`, codes `personnalise_magasin` et `personnalise_boutique` | Téléphone, serveur, fiches, comme les autres activités |

### Migration `032_personnalise.sql` (idempotente, MySQL 8 et MariaDB 11, tests `information_schema`)

- `deroules_brouillons` : `entreprise_id` (clé primaire, `ON DELETE CASCADE`), `contenu JSON`, `revision INT UNSIGNED`, `base_version SMALLINT UNSIGNED NULL`, `maj_le`, `maj_par CHAR(36) NULL`.
- `deroules_versions` : `id`, `entreprise_id`, `numero SMALLINT UNSIGNED`, `contenu JSON`, `note VARCHAR(120) NULL`, `publie_le`, `publie_par CHAR(36) NULL`, `publie_par_nom VARCHAR(120) NULL`. Clé unique (`entreprise_id`, `numero`).

### Contenu d'un brouillon

- `mots` : pour `magasin` et `boutique`, `nom` et `duree` ; pour l'unité scannée, `singulier`, `pluriel`, `genre`.
- `motifs_echec` : liste `{id, label}`.
- `deroules.magasin` et `deroules.boutique` : étapes `{id, nom, blocs: [{id, type, libelle, obligatoire, visible_fiche, si, réglages}]}`.
- **Chaque étape et chaque bloc portent un identifiant stable**, créé une fois. Les lettres A à F ne sont que leur position : elles se recalculent. Conditions et comparaison de versions utilisent les identifiants, jamais les lettres ni les libellés.

### Du contenu au protocole : `Definitions/Personnalise.php`

Une fonction `compiler(contenu, type)` produit la définition du moteur :

- étape : `code` A à F selon la position ; `regle` `ouverture` pour la première, `cloture` pour la dernière, `sequence` entre les deux ; `presentation: "blocs"`. Définition : `presentation: "cartes"`, `fiche: "etapes"` et `mots`, figés avec la version.
- action : `code` tiré de l'identifiant du bloc, conforme à `/^[a-z0-9_]{1,40}$/`, unique dans tout le déroulé, identique d'une version à l'autre.
- **Codes des options d'un choix : générés (`o1`, `o2`…), jamais tirés du libellé.** `texte.js` change le titre d'un champ quand une option vaut `voisin`, `relais` ou `lieu_sur`.
- `Protocoles::valider()` passe sur les deux définitions avant toute écriture.

### Registre (`Activites.php`)

Remplace `aVenir('personnalise', …)` par une vraie entrée : disponible, `protocoles` `chargement: null`, `personnalise_magasin`, `personnalise_boutique` ; `motifs_bl` par défaut ; forfait `preuves` (Pro), comme les autres.

**Le registre est aujourd'hui statique, mais les noms, durées, motifs, unité et modules de « Personnalisé » dépendent de l'entreprise.** Ajoute une seule fonction, `Activites::pourEntreprise($pdo, $entrepriseId, $code)`, qui complète la définition statique avec la version publiée. Branche-la partout où `Activites::definition()`, `Activites::sens()` ou `ConfigurationLivraison::definition()` sont appelés pour une entreprise : `Livraison.php`, `Unites.php`, `routes-fichiers.php`, `ScheduleFileService`, `LettreVoitureService`, `AttenteBureau`, `ChangementActivite`, `Protocoles::motifsPourEntreprise`, `LivraisonsRepository`, `UnitesRepository`, `SignalementsRepository`. Une lecture en base par requête au plus. Donne la liste dans le compte rendu.

Modules, déduits de la version publiée, types réunis : `unites` si un bloc Scan existe, `produits` si un Bon de livraison existe, `reserves` si une Réserve existe, le reste à `false`.

### Ce que le code actuel ferait de faux

- `initialiserProtocoles` crée les protocoles manquants depuis `Protocoles::defaut()` et **remplace une définition quand le modèle change**. Les deux codes `personnalise_*` en sont exclus : rien ne les crée ni ne les modifie, sauf la publication.
- `creerNouvelleVersion` et `protocolesAReprendre` appellent `Protocoles::defaut($code)`, qui lève une exception pour un code inconnu. Leur `modele_empreinte` reste à `NULL`.
- `activite.choisir` avec « Personnalisé » sans version publiée : 409 `DEROULE_NON_PUBLIE`, « Publiez d'abord votre déroulé. »
- `protocoles.parametres` et sa sauvegarde ne modifient jamais un protocole `personnalise_*`. Conservation des photos et motifs d'écart restent réglables. L'écran « Paramètres » renvoie à « Mon déroulé » pour le reste.
- `livraison.verrouiller` écrit un mouvement de consignes pour **tout** bloc `compteur_liste`. Le compteur libre est donc un bloc nouveau (lot 2).

## Lot 2 : blocs

### Bibliothèque : onze blocs

| Bloc affiché | Type | Réglages |
|---|---|---|
| Photo | `photo` | nombre demandé, 1 à 4 |
| Case à cocher | `case` | libellé |
| Choix | `choix` | 2 à 8 réponses de 1 à 40 caractères, sans doublon |
| Texte | `texte` | exemple dans le champ |
| Température | `mesure`, sans zone | seuil maximal de −40 à 25 °C, photo obligatoire ou non |
| Compteur | `compteur` (**nouveau**) | 1 à 12 lignes, une ou deux colonnes nommées, maximum de 1 à 999 |
| Bon de livraison | `liste_bl_modifiable` | aucun |
| Scan d'unités | `scan_unites`, mode `remise` | nom de l'unité au singulier et au pluriel, masculin ou féminin |
| Réserve | `reserves` | types (1 à 12), photo obligatoire, description précise |
| Résumé | `resume` | aucun ; toujours présent dans la dernière étape, ni déplaçable ni supprimable |
| Signature | `texte` et `signature` | libellé du nom ; un seul bloc dans l'éditeur, deux actions liées |

Un seul Bon de livraison, un seul Scan, une seule Réserve et une seule Signature par type de point.

### Corrections nécessaires dans les blocs

Un déroulé libre mélange les blocs comme aucune activité ne le fait :

- **Choix.** Un choix **sans `emplacement`** est pris partout pour un mode de remise : `carteModeRemise`, `enRemise`, `remiseColis`, la signature, le résumé. Tous les choix personnalisés portent `emplacement: "question"`, et aucun de ces endroits ne les prend. Leur titre est la question saisie. « La raison est demandée » s'affiche sous une réponse qui ouvre un autre bloc obligatoire.
- **Changement de réponse.** `choisirOption` n'efface que les réponses avec `media_id`, `texte`, `numero` ou `valeur`. Une case, un compteur ou une réserve devenus hors sujet restent dans la livraison. Efface toute réponse d'une action devenue inapplicable, avec toutes ses photos.
- **Texte.** `signature.js` prend le premier texte de la clôture pour le nom du signataire. Avec un texte libre placé avant, le nom serait faux. Marque l'action du nom (`role: "nom"`) et lis cette marque d'abord ; l'ancien repérage reste pour les autres définitions. Même chose côté serveur et PDF.
- **Case.** Les cases qui se suivent forment une seule carte, sous un titre commun (S10). Le bouton dit « 1 case à cocher » tant qu'il en manque. `case.js` n'appelle pas `invaliderSiModifiee` : décocher après validation doit invalider l'étape.
- **Photo.** Une action garde une seule photo. « Nombre 3 » se compile en trois actions, codes suffixés `_2` et `_3`, avec la même condition. L'éditeur, la fiche et la comparaison n'en montrent qu'un bloc.
- **Température.** Sans zone : hors seuil, la note est obligatoire. Rien d'autre à choisir.
- **Compteur** : nouveau bloc PHP et JavaScript (`valider`, `satisfait`, `nettoyer`, `rendre`, `fiche`). Il ne touche ni aux consignes ni aux soldes. Obligatoire : au moins une valeur au-dessus de zéro, ou « Aucun ». Entre dans `Registre`, `blocs/index.js` et `SHELL_ASSETS`.
- **Réserve.** Le bloc actuel ne s'affiche que depuis une palette. Ajoute le mode « ensemble » : bouton « Ajouter une réserve », 20 au plus, unité facultative s'il y a un scan. Le stockage reste celui d'aujourd'hui. Vérifie que `ReservesLivraison::creer`, la notification, la fiche et l'écran Signalements acceptent une réserve sans code d'unité.
- **Scan.** Pas de chargement au départ : une unité `attendu` passe directement à « Livré ». Vérifie ce passage sur le serveur, en Échec et en fin de tournée. Import et écran des unités reprennent ceux de Colis, avec le nom choisi.
- **Bon de livraison sans préparation :** même comportement que Dépose.
- **Résumé.** Nouveau tableau `reponses` : une ligne par réponse visible, dans l'ordre du déroulé, puis « Photos ». Les cases cochées d'une même étape tiennent sur une ligne. Les blocs hors condition n'apparaissent pas.
- **Ordre de la dernière étape.** La feuille affiche les autres blocs avant le résumé, sauf si `def.code === 'collecte_enlevement'`. Remplace ce test par une propriété de la définition, posée pour Collecte et pour Personnalisé, sans changer Collecte.

### Bornes, vérifiées par le serveur

- **2 à 6 étapes** par type de point (le moteur exige une ouverture et une fin distinctes), 1 à 8 blocs par étape. Nom et signature comptent pour un, une photo multiple aussi.
- Nom d'étape : 1 à 20 caractères. Libellé : 1 à 80. Type de point et unité : 1 à 30. Exemple : 60. Note de version : 120. Contenu complet : 64 Ko.
- Durée : 1 à 240 min. Motifs d'échec : 1 à 10, « Autre » toujours présent ; un motif existant garde son `id`.
- **Condition :** une seule par bloc, sur un choix placé avant, dans la même étape ou une étape précédente. Ce choix ne doit pas lui-même dépendre d'une condition. Au moins une réponse, jamais toutes.

## Lot 3 : routes

Toutes réservées à l'administrateur, avec la fonction de forfait `preuves`.

| Route | Effet |
|---|---|
| `deroule.lire` | Brouillon, `revision`, liste des versions (sans leur contenu), version utilisée |
| `deroule.creer` | Crée le brouillon depuis un modèle ou de zéro. Un brouillon existe déjà : 409, sauf `remplacer: true` |
| `deroule.enregistrer` | Remplace le brouillon si `revision` est la bonne, sinon 409 `BROUILLON_MODIFIE` avec la version du serveur |
| `deroule.publier` | Vérifie, puis publie |
| `deroule.reprendre` | Copie une version dans le brouillon |
| `deroule.version` | Contenu d'une version, en lecture |

- `deroule.enregistrer` accepte un brouillon **incomplet** (étape vide, signature manquante), mais refuse une forme invalide : type de bloc inconnu, clé inconnue, borne dépassée. Le serveur reconstruit le contenu champ par champ ; il ne garde jamais l'objet reçu tel quel.
- **Une seule fonction de vérification**, en PHP et en JavaScript, avec la même liste d'erreurs : code, type de point, étape, bloc, texte, action proposée. Le serveur la relance à la publication ; le navigateur ne décide jamais seul.

### Publication, dans une seule transaction

1. `verrouillerEntreprise()`, puis lecture du brouillon et contrôle de `revision`.
2. Vérification complète. Erreur : 422 avec la liste, rien n'est écrit. Aucun changement depuis la version utilisée : 409, « Rien à publier ».
3. `numero` = dernier numéro + 1. Ligne dans `deroules_versions`.
4. **Les deux protocoles reçoivent ce même numéro**, même si un seul type de point a changé.
5. Durées dans `entreprises` si « Personnalisé » est l'activité en cours, sinon dans `activites_reglages`. Motifs dans `activites_reglages.motifs_echec`.

Les noms, durées et motifs changés dans l'éditeur n'ont **aucun effet avant la publication**. Double appui sur « Publier » : une seule version.

**Publier ne change pas l'activité de l'entreprise.** Si une autre activité est utilisée, propose ensuite « Utiliser ce déroulé », qui appelle `activite.choisir` avec ses contrôles habituels.

### Livraisons déjà ouvertes

Une livraison garde son `protocole_id`. Vérifie sur le téléphone aussi : feuille fermée puis rouverte après réception de la nouvelle configuration, téléphone resté hors ligne, envoi différé. L'ancienne version sert jusqu'à la signature, et le serveur accepte un protocole qui n'est plus actif.

## Lot 4 : éditeur, bureau

Nouveaux fichiers `screens/deroule.js` et `screens/deroule-blocs.js`, chargés à la demande. Entrée : Réglages, « Type d'activité », carte « Personnalisé », puis « Mon déroulé ».

| Écran | À faire |
|---|---|
| **S1** Modèle | Sept activités et « Partir de zéro ». Le bouton nomme le modèle choisi. Sous la grille, ce qui ne sera pas repris (table ci-dessous). S'ouvre seulement sans brouillon ni version |
| **S2** Éditeur | Étapes à gauche, blocs au centre, aperçu à droite. Glisser-déposer pour les étapes et les blocs, **et** « Monter », « Descendre », « Dupliquer », « Supprimer » dans le menu « … », utilisables au clavier. La première et la dernière étape se renomment ; toute étape ajoutée se place avant la dernière |
| **S3** Bibliothèque | Blocs groupés comme sur la maquette. Un bloc impossible ici est grisé, avec la raison |
| **S4** Réglage | Une fenêtre par type de bloc, mêmes sections : question, réglages propres, Obligatoire, Visible sur la fiche et le PDF, Quand afficher ce bloc. « Selon une réponse » ne propose que les questions permises. Aucune question avant : l'option est grisée, avec la raison |
| **S5** Types de points | Noms, durées par pas de 5 min, résumé de chaque déroulé. « Enregistrer » enregistre le brouillon : écris-le sous le bouton |
| Motifs d'échec | Même fenêtre que celle des paramètres de collecte |
| **S6** Vérification | Erreurs d'abord, chacune avec « Ajouter » ou « Ouvrir », qui mène au bon endroit. Puis « Déjà bon », seulement les points réellement vrais. « Publier » reste gris tant qu'il reste une erreur |
| **S7** Publier | « Ce qui change » : Ajouté, Retiré, Modifié, Déplacé, calculé avec les identifiants, sur les deux types de points, noms, durées et motifs compris. Première version : pas de comparaison, texte adapté |
| **S8** Versions | Brouillon avec son nombre de changements, version utilisée, anciennes versions avec date et auteur. « Reprendre » demande confirmation si le brouillon a des changements non publiés |
| **S9** Téléphone du bureau | Lecture seule de la version utilisée. « Essayer comme un chauffeur ». Aucune version : texte et renvoi vers l'ordinateur |

- **Enregistrement automatique** 800 ms après la dernière modification, un seul envoi à la fois. États vrais : « Enregistrement… », « Brouillon enregistré », « Non enregistré · Réessayer ». Fermer la fenêtre attend la fin de l'envoi. Conflit entre deux administrateurs : « Modifié par Henri S. à 10:51 », puis « Reprendre sa version » ou « Garder la mienne ». Rien n'est écrasé en silence.
- **Supprimer** une question dont dépendent d'autres blocs : la confirmation les nomme ; ils passent à « Toujours ».
- **Déplacer** une question après un bloc qui en dépend : permis, signalé par la vérification.
- **Aperçu et essai utilisent les mêmes `rendreEtape` et blocs que le chauffeur**, avec un contexte d'essai en mémoire : pas d'IndexedDB, pas de file d'envoi, pas d'appel serveur, pas de caméra. Une photo y est une image grise « Exemple ». N'écris pas une deuxième version des écrans du chauffeur. Le bloc choisi dans l'éditeur est amené à l'écran dans l'aperçu.
- Fenêtre étroite : l'aperçu passe derrière un bouton « Aperçu ». Rien ne se superpose à 1280 px.

### Reprise d'un modèle

Les étapes et les blocs de la bibliothèque sont copiés avec leurs réglages. `groupe_libre` devient l'ordre des étapes. Une étape vidée disparaît. Le résultat passe toujours la vérification.

| Modèle | Converti | Non repris, annoncé dans S1 |
|---|---|---|
| Produits frais | Photo avec température → Température avec photo | Relevé des périmés, chargement |
| Colis | Mode de remise → Choix | Chargement |
| Restauration | Consignes → Compteur à deux colonnes | Solde des consignes, chargement |
| Pharmacie | Scellés → Cases | Zones de température, bacs surveillés, reprises, chargement |
| Palettes | Supports → Compteur à deux colonnes | Attente à quai, solde des supports, chargement |
| Collecte | Emballage → Choix | Demandes, scan d'enlèvement, bordereau, déchargement |
| Dépose | Tout | Rien |

## Lot 5 : chauffeur, fiche, bureau

- **S10 à S12** : c'est la feuille actuelle, en style cartes. Pastille en haut à droite : nombre d'unités s'il y a un scan, nombre de produits s'il y a un bon de livraison, sinon rien. Aucune aide automatique qui parle de signature quand il n'y en a pas (`PAR_REGLE.cloture`).
- Sans signature, le bouton est « Terminer la livraison ». Avec signature, « Passer à la signature ».
- **S13 · Fiche** : quand la définition porte `fiche: "etapes"`, une section par étape, dans l'ordre : photos, réponses, puis signature. Mêmes sections dans la fiche du bureau et dans le PDF. `visible_fiche: false` : la réponse reste enregistrée, sans être montrée. Un bloc hors condition n'apparaît pas. `estFicheColis` et `estFicheControle` ne captent pas ces fiches. Garde le bouton PDF actuel.
- Une ancienne fiche prend les noms de types et d'unité **de sa version** (`definition.mots`), jamais ceux d'aujourd'hui.
- **En direct, statistiques, historique, lettre de voiture, exports, import des points** : ouvre chaque écran avec un déroulé sans scan ni bon de livraison, puis avec les deux. Aucun « 0/0 », aucun mot d'une autre activité, aucune page vide.
- « Type d'activité » affiche pour Personnalisé le nombre d'étapes de chaque type, ou « À créer ».

## Lot 6 : fin de version

1. Assets +1, une seule fois, dans `public/index.php` et `public/sw.js`. Nouveaux fichiers dans `SHELL_ASSETS`.
2. `CHANGELOG.md` (1.7.0.6, migration 032), `docs/FORFAITS.md`, `docs/AJOUTER-UNE-ACTIVITE.md` (« ajouter un bloc à la bibliothèque »), `docs/RGPD.md` : l'administrateur choisit ses questions, il répond des données qu'il demande. Les deux tables disparaissent avec l'entreprise.
3. `php -l` et `node --check` sur chaque fichier modifié. Migration 032 deux fois sur `prime_logistics_test`.
4. Ouvre chaque écran en 390 × 844 et 1440 × 900, animations finies, et **compare-le à sa maquette**. Mène une livraison Produits frais, une Colis, une Palettes et une Collecte jusqu'à la signature.
5. Rejoue ces quinze cas sur `prime_logistics_maquette`. Pour chacun, écris « exécuté » ou « relu seulement » :
   - déroulé de l'exemple (S2) créé, publié, livré avec « Non » : raison demandée, présente dans le résumé, la fiche et le PDF ;
   - même livraison, « Non » puis « Oui » : la raison disparaît du téléphone et du serveur ;
   - case, compteur et réserve sous condition, réponse changée : leurs données et leurs photos disparaissent ;
   - texte libre avant le nom dans la dernière étape : le signataire est le bon ;
   - réponse nommée « Voisin » : aucun titre ne change ;
   - version 2 ouverte chez le chauffeur, version 3 publiée, téléphone hors ligne puis reconnecté : terminée et verrouillée en version 2, la suivante s'ouvre en version 3 ;
   - deux administrateurs modifient en même temps : conflit annoncé, rien de perdu ;
   - double appui sur « Publier » : une seule version, deux protocoles au même numéro ;
   - condition sur une question placée après, ou elle-même conditionnelle : publication refusée par le serveur, même avec un appel direct ;
   - étape renommée, déplacée, version 1 reprise : la comparaison reste juste ;
   - chacun des sept modèles, puis « de zéro » : brouillon valide, publication possible ;
   - compteur « Anciens appareils repris » : aucun mouvement dans les consignes ;
   - passage à Colis puis retour à Personnalisé : noms, durées, motifs et types de points retrouvés ;
   - libellé `<b>x</b>` et 80 caractères : affiché tel quel à l'écran et dans le PDF, sans débordement ;
   - chauffeur, préparateur ou autre entreprise : aucun accès au brouillon ni aux versions.

## Compte rendu

1. Commits par lot.
2. Tableau écran par écran (S1 à S13) : Fait, Partiel ou Absent, avec fichier et fonction, et l'écart avec la maquette.
3. Les quinze cas, avec « exécuté » ou « relu seulement ».
4. Choix que tu as faits seul.
5. Ce qui n'a pas été vérifié. N'écris jamais « OK » pour une chose non exécutée.
6. Recette pour Hamdi, 12 étapes au plus : créer un déroulé depuis Dépose, ajouter une question et une raison sous condition, régler les deux types de points, vérifier, corriger, publier, utiliser, livrer en répondant « Non », lire la fiche, publier une version 2, reprendre la version 1, puis revenir à l'activité précédente.

**Arrête-toi ici.** La 1.7.1 (clôture et tests) commence seulement après l'accord de Hamdi.
