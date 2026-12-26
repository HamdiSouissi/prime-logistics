# Prime Logistics V1.7.0.5 : « Collecte & enlèvement », développement et design

Dossier : `C:\laragon\www\prime-logistics-v1.1`, branche `v1.7.1`. Écrit d'après le code du commit `c312ebc` (assets v278). Marche à suivre générale : `docs/AJOUTER-UNE-ACTIVITE.md`.
Maquettes validées par Hamdi : `docs/maquettes/v1.7.0.5-collecte/`, un `.html` par écran (E1 à E11 pour le chauffeur, EB1 à EB8 pour le bureau) et deux planches `.webp`. Les tailles, les couleurs et les textes se lisent dans le `.html`.
Fais tous les lots d'une traite, un commit par lot, puis un seul compte rendu. **N'implémente pas l'activité « Personnalisé ».**

## 0. Règles

1. Lis `AGENTS.md`. Ne lis, n'affiche et ne modifie jamais `config/config.php`.
2. **Aucun test écrit, modifié ou lancé.** Contrôles permis : `php -l`, `node --check`, la migration 031 lancée deux fois sur `prime_logistics_test`, l'ouverture des écrans sur `prime_logistics_maquette`.
3. **Aucun `git push`, aucune fusion dans `master`.** Aucune purge exécutée. Aucun e-mail envoyé à une vraie adresse : sans SMTP, `Mailer` écrit un `.eml` dans `storage/logs/mails`.
4. Produits frais, Dépose, Colis, Restauration, Pharmacie et Palettes ne changent ni d'écran, ni de texte, ni de comportement. Un affichage dépend d'un bloc, d'un module ou d'une donnée du registre, jamais du code `collecte` testé dans un écran.
5. Tout calcul du moteur est identique en PHP et en JavaScript.
6. Une preuve de terrain n'est jamais refusée : une valeur douteuse est ignorée et journalisée, sans réponse 4xx.
7. `textContent` pour toute donnée saisie. Requêtes préparées, filtre `entreprise_id` partout. Textes en français, heures sur 24 h, virgule décimale.
8. Chaque nouvelle route entre dans `Security/Roles.php` (rôles, et liste des écritures) et suit les mêmes contrôles de forfait que `unites.*`.
9. Noms, codes, dates et chiffres des maquettes sont fictifs. Carte, barre de menus et Dock n'y sont que le décor.
10. Reprends les classes `lv-*`, `co-*`, `ch-*`, `ph-*` et `pa-*`. Nouvelles classes : `en-…`. Pas de bibliothèque nouvelle.
11. Si une maquette contredit cette consigne, la consigne gagne. Si elle contredit le fonctionnement réel, garde le fonctionnement et signale-le. Doute métier : option la plus prudente, continue, note ton choix.

## Lot 0 : départ

1. `git status`. Les fichiers déjà modifiés ou non suivis dans `docs/`, `Claude outputs/` et `storage/` sont connus : ne les touche pas. Toute autre modification : arrête-toi et demande.
2. Vérifie que `c312ebc` est dans l'historique et que les assets sont en `v278` ou plus. Sinon, arrête-toi.
3. Étiquette locale `v1.7.0.4` sur `c312ebc`, si elle n'existe pas. Ne note nulle part que la 1.7.0.4 est testée.
4. `VERSION_APPLI = '1.7.0.5'`, entrée `[1.7.0.5]` dans `CHANGELOG.md`. Ajoute au commit ce prompt et les maquettes, rien d'autre de `docs/`.

## Lot 1 : données, registre, protocoles

### Vie d'une unité

| Moment | `statut` | `depot_etat` |
|---|---|---|
| Demandée | `attendu` | vide |
| Enlevée chez l'expéditeur | `collecte` | vide |
| Pas prête, ou arrêt en échec | `manquant`, avec motif | vide |
| Déchargée au dépôt | `collecte` | `decharge` |
| Remise à un tiers, ou introuvable | `collecte` | `remis_tiers` ou `introuvable` |

Le statut dit ce qui s'est passé chez le client, `depot_etat` ce qui s'est passé au retour. Les deux ne se mélangent jamais. `charge`, `livre` et `retour` ne servent pas à cette activité.

### Migration `031_collecte.sql` (idempotente, MySQL 8 et MariaDB 11, tests `information_schema`)

- `unites` : `demande_id CHAR(36) NULL` (indexée, clé étrangère `ON DELETE SET NULL`), `depot_etat ENUM('decharge','remis_tiers','introuvable') NULL`, `depot_le DATETIME NULL`, `depot_note VARCHAR(200) NULL`. La colonne `sens` existe déjà.
- `demandes_enlevement` : `id`, `entreprise_id`, `lieu_id`, `date`, `creneau_debut`, `creneau_fin`, `email`, `consigne` (200), `serie_id` NULL, `statut` (`active`, `annulee`), dates de création et de modification. Clé unique (`entreprise_id`, `lieu_id`, `date`) : un expéditeur a **une** demande par jour.
- `demandes_series` : `id`, `entreprise_id`, `lieu_id`, `jour_semaine`, créneau, e-mail, consigne, `unites JSON` (contenu, nombre, poids), `debut`, `arretee_le` NULL.
- `bordereaux` : `id`, `entreprise_id`, `livraison_id` (unique), `numero` (unique par entreprise), `email`, `envoye_le`, `tentatives`, `derniere_tentative_le`, `cree_le`.
- `signalements` : `type` reçoit `'ecart'`, `moment` reçoit `'depot'` ; `signalements_suivi.genre` reçoit `'retrouve'`.
- `activites_reglages.motifs_echec JSON NULL`.
- `chargements.type` (`depart`, `retour`) et sa clé unique existent depuis la migration 027 : rien à créer.

### Registre (`Activites.php`)
Remplace la ligne `aVenir('collecte', …)` :

| Champ | Valeur |
|---|---|
| nom, sous | inchangés ; `nom_court` « Collectes » |
| types | `magasin` « Professionnel » 15 min ; `boutique` « Particulier » 10 min |
| enseigne, type_defaut | `false`, `magasin` |
| protocoles | `chargement: null`, `magasin` et `boutique` : `collecte_enlevement`, nouvelle clé `retour` : `collecte_depot` |
| variantes, motifs_bl, motifs_proteges | `[]` |
| motifs_echec | `nothing` Rien à enlever · `not_ready` Pas prêt · `closed` Fermé · `packaging` Emballage non conforme · `absent` Absent · `other` Autre |
| modules | `unites` et `demandes` à `true`, le reste à `false` |
| unite | nature `colis`, « unité », « unités », colonne « Un. », `genre: "f"`, `poids: true`, `sens: "collecte"`, `statut_fait: "collecte"`, `statuts` : À enlever, Enlevée (`collecte`), Pas prête (`manquant`) |
| echec | titre « Enlèvement impossible », photo facultative, sans l'encadré « restent dans le camion » |
| inclus | Demandes avec créneau, répétées chaque semaine · Unités scannées ou pointées à l'enlèvement · Photo, état de l'emballage et signature · Bordereau PDF envoyé à l'expéditeur · Déchargement contrôlé au dépôt, écarts suivis |
| inclus_fonctions | `preuves` cinq fois |

- `demandes` est un module nouveau, relié à `preuves` dans `ConfigurationLivraison::MODULES`, à `false` ailleurs.
- **La clé `retour`** doit être prise en compte dans `codesProtocoles`, `estProtocoleChargement`, `derouleEffectif`, la configuration envoyée au téléphone (boucle `['chargement','magasin','boutique']`), la création des protocoles d'une entreprise existante, `protocoles.parametres` et sa sauvegarde. Absente ailleurs.
- **`statut_fait`** (`livre` par défaut) : partout où le code compte les unités faites avec `statut === 'livre'` (`live-direct.js`, `colis.js`, `summary.js`, `resume.js`, `fiche.js`, `scan_unites.js`, `feuille-livraison.js`, `failure.js`), passe par une seule fonction de `activite-config.js`. Une fiche ancienne prend la valeur de `tournees.activite`.

### Protocoles (`Definitions/Collecte.php`)
`presentation: "cartes"`, étapes en `presentation: "blocs"`, avec `aide` et `libelle_validation`.

`collecte_enlevement` :

| Étape | Règle | Actions |
|---|---|---|
| A · Enlèvement | ouverture | `unites` (`scan_unites`, mode `enlevement`, obligatoire, `scan_unites_attendues: true`, `imprevues: true`) |
| B · État | sequence | `photo_ensemble` (`photo`, obligatoire) · `emballage` (`choix`, obligatoire : `bon` Bon état, `insuffisant` Emballage insuffisant, `abime` Déjà abîmé) · `defaut` (`texte`, obligatoire) et `photo_defaut` (`photo`, obligatoire), si `emballage = abime` |
| C · Remise | cloture | `resume` · `expediteur` (`texte`, « Nom de l'expéditeur », obligatoire) · `email` (`texte`, `format: "email"`, facultatif) · `signature`, obligatoire · `bordereau` (bloc nouveau, sans saisie : `envoi_email: true`, `photos_pdf: false`) |

`collecte_depot`, une étape `RD` : `depot` (`scan_unites`, mode `depot`, `obligatoire`, `prevenir_bureau: true`).

- `emballage` ne doit pas être pris pour un mode de remise par le bloc `choix` : écarte-le comme `acces` et `dechargement`.
- **`Protocoles::reporterObligatoires`** reporte les réglages de ces actions, sinon la prochaine mise à jour du modèle les efface.
- **Défaut rattaché à une unité.** Au-dessus du champ « Qu'est-ce qui est abîmé ? », une puce par unité enlevée ; un appui écrit « EN-3303 : » dans le texte. Une seule fonction, en PHP et en JavaScript, retrouve les codes de l'arrêt cités dans le texte et donne à chacun sa description. Elle sert au résumé (« Réserve · EN-3303 »), à la fiche et au bordereau. Aucun code cité : « Réserve » pour l'ensemble.

### Codes « EN- »
- L'expéditeur n'a pas d'étiquette. Une unité saisie au bureau ou imprévue reçoit un code court : `EN-` et 5 caractères pris dans `23456789ABCDEFGHJKMNPQRSTUVWXYZ`. Même alphabet en PHP et en JavaScript, tirage aléatoire sûr, nouveau tirage si le code existe déjà. **Il se crée donc sans réseau.** Le format « EN-3301 » des maquettes est un exemple.
- Une unité importée garde le code de son étiquette.
- « Saisir le code » accepte les minuscules et le code sans « EN- ».
- Deux téléphones sans réseau peuvent créer le même code. `appliquerTerrain` retrouve aujourd'hui l'unité par son code si l'identifiant est inconnu, et écraserait celle de l'autre arrêt. Pour la collecte : code déjà pris par une unité d'un autre arrêt, crée la nouvelle avec le suffixe « -2 » et journalise.

### Serveur : ce que le code actuel ferait de faux
- `UnitesRepository::creer` n'écrit pas `sens` : ajoute-le, ainsi que `demande_id`.
- `appliquerTerrain` refuse le statut `collecte` : accepte-le seulement si l'activité de la tournée est de sens collecte, à un arrêt. `collecte` et `manquant` se corrigent l'un en l'autre tant que la livraison est `en_cours`, au même arrêt. Après la signature, rien ne change.
- Une unité créée sur le téléphone part aujourd'hui **sans contenu ni poids**. `unitesPourEnvoi` les ajoute pour les unités créées sur place ; le serveur ne les lit qu'à la création.
- **Échec :** `retournerArret` (serveur) et `marquerLivraisonEchec` (téléphone) passent les unités à `retour`. En collecte, les unités `attendu` deviennent `manquant` avec le motif de l'échec ; l'annulation les rend à `attendu`. Une unité déjà enlevée ne bouge pas.
- Fin de tournée, réouverture, `unites.rendre` : aucun effet sur une unité de sens collecte.
- `autre_camion` repose sur `charge`. En collecte : unité `collecte` d'une autre tournée.
- `unites.replanifier` recopie `sens`, crée ou complète la demande de la nouvelle date avec le créneau, l'e-mail et la consigne, et refuse une unité déjà recopiée.

### Téléphone : `unites.js`
Le commit `c312ebc` protège les saisies pendant la relecture du serveur. **Étends-le, ne le réécris pas :**
- `STATUTS_FINAUX` reçoit `collecte`.
- `memeSaisie` compare aussi `depot_etat` et `depot_note`, sinon un pointage au dépôt se perd à la relecture, comme les scellés avant ce commit.
- `unites.tournee` renvoie les trois champs `depot_*`.

## Lot 2 : demandes, bordereau, retour au dépôt

### Demandes
Routes `demandes.liste`, `demandes.save`, `demandes.supprimer`, `demandes.reprogrammer`.

- Seconde demande pour le même expéditeur et le même jour : les unités s'ajoutent à la première, avec le message « Ajouté à la demande du même jour ». Créneaux différents : demande lequel garder.
- « Nombre 2 · 20 kg » : le poids est celui de la ligne. Répartis-le au gramme entre les unités, le reste sur la dernière. Même règle pour les imprévues.
- Modifier ou supprimer : seulement les unités encore `attendu`. Un expéditeur nouveau se crée avec la recherche d'adresse actuelle.
- **Créneau de la demande.** Il remplace celui du point pour cette date, dans tous les calculs : ordre de tournée, répartition, prévisions, téléphone. Une seule fonction serveur donne le créneau effectif (point, date) ; branche-la dans `PointsAffectationRepository::lieuxEffectifs`, `ArretsRepository`, `RepartitionService` et la réponse des tournées du jour. Cherche les autres lectures de `creneau_debut` et donne la liste. Le point n'est jamais modifié.
- **« Répéter chaque semaine ».** Aucune tâche planifiée n'est garantie : à l'enregistrement et à chaque `demandes.liste`, crée les demandes manquantes des quatre semaines suivantes. L'opération peut être rejouée sans doublon. Une date supprimée reste `annulee` et ne revient pas. Modifier demande : « Cette date » ou « Toutes les suivantes » ; arrêter la répétition retire les demandes futures non commencées.
- Import Excel : une ligne par unité, colonnes Expéditeur, Adresse, Contenu, Poids (kg), Code (facultatif), Créneau début, Créneau fin, E-mail, Consigne. Modèle à télécharger adapté. L'import crée les demandes.

### Bordereau
- `livraison.verrouiller` crée la ligne `bordereaux` dans sa transaction : `BE-AAMMJJ-001`, numéro suivant du jour dans l'entreprise, sans doublon si deux chauffeurs signent en même temps. Second envoi : même numéro. Aucune unité enlevée : pas de bordereau.
- PDF avec FPDF, sur le modèle de `LettreVoiturePdf` : expéditeur, transporteur, chauffeur, heures, unités enlevées seulement, réserves, total, signature. Les imprévues ajoutées ensemble tiennent sur une ligne. Un long tableau continue page suivante, rien n'est coupé.
- **La signature arrive après le verrouillage**, par `medias.upload`. L'e-mail part quand le bordereau existe et que la signature est reçue ; avec « Photos jointes », quand toutes les photos déclarées le sont aussi. Vérifie donc les deux événements : verrouillage et réception d'un média.
- L'envoi se fait hors transaction. Son échec ne fait jamais échouer le verrouillage ni `medias.upload`. Réserve l'envoi par un `UPDATE` conditionnel : un seul e-mail, même avec deux requêtes en même temps. Échec : nouvel essai aux appels suivants de `demandes.liste`, cinq au plus, espacés de 15 min.
- `Courriels::envoyer` ajoute un bouton « Ouvrir Prime Logistics », sans intérêt pour un expéditeur : rends-le facultatif. L'e-mail nomme le transporteur, le numéro, le nombre d'unités et porte le PDF en pièce jointe.
- Routes `bordereaux.pdf` (bureau, et chauffeur pour ses arrêts) et `bordereaux.envoyer` (« Renvoyer », « Envoyer à une autre adresse »), limitée à 5 envois par bordereau et par heure.
- L'adresse saisie par le chauffeur sert à ce bordereau. Elle ne remplace pas l'e-mail du point.

### Déchargement au dépôt
- `chargement.enregistrer` reçoit `type` (`depart` par défaut). `trouverParTournee` a déjà ce paramètre, mais la route ne le passe pas et `enregistrerInstantane` ne l'écrit pas. Le protocole doit correspondre au type.
- Lis `type = 'depart'` explicitement dans `LettreVoitureService`, `SuppressionHistoriqueService` et la fiche, sauf quand les deux types sont voulus.
- **Sur le téléphone, le stockage et la file d'envoi rangent un chargement par `tournee_id` seul** (`lireChargement`, `sauverChargement`, fusion des opérations dans `enregistrerOperation`). Distingue le type, sans perdre les chargements déjà enregistrés.
- Un pointage s'applique par une méthode à part, pas par `appliquerTerrain` : seulement `depot_etat`, `depot_le` et `depot_note`, sur une unité `collecte` de cette tournée. Reçu avant la livraison (envois dans le désordre), il n'est pas perdu : la réponse du chargement le garde et il est réappliqué au verrouillage.
- Accepté aussi après la fin de la tournée.
- Le compteur du retour porte sur les unités enlevées, imprévues comprises, jamais sur les attendues.

### Écarts
- Une unité `introuvable` ou `remis_tiers`, à la validation du déchargement, crée un signalement `ecart`, `moment = 'depot'`, dans la même transaction. Son identifiant vient du téléphone : un second envoi ne crée rien.
- Notification « Unité introuvable · EN-… », expéditeur, chauffeur, avec `AlerteBureau`, seulement si `prevenir_bureau` et pour `introuvable`. Une seule par déchargement, avec le nombre.
- `SignalementsRepository` sépare deux familles avec un booléen. Passe à une famille nommée (`signalements`, `reserves`, `ecarts`), choisie par le serveur. Réserves, écarts et signalements ne se mélangent jamais après un changement d'activité.
- « Unité retrouvée » : `depot_etat = 'decharge'`, suivi `retrouve`, écart clos avec la suite « Unité retrouvée ». « Clore l'écart » : suite obligatoire.

## Lot 3 : téléphone du chauffeur

Tout fonctionne sans réseau.

| Écran | À faire |
|---|---|
| **E1** Départ | Unités, poids annoncé, retour prévu, « Rien à charger au dépôt », créneau et nombre par arrêt. « Démarrer la tournée » n'ouvre aucun chargement. Tous les arrêts défilent, sans la phrase « plus bas » |
| **E2** Enlèvement | Scan en série, ou appui sur la ligne : Enlevée, Pas prête, À enlever. Unité au code créé par l'application : « Écrivez EN-… sur l'unité ». « 1 unité à traiter » tant qu'il en reste. Un code d'un autre arrêt est signalé avec son numéro. Consigne du client affichée en haut. Arrêt sans demande : liste vide, imprévues possibles |
| **E3** Imprévue | Contenu obligatoire, nombre (1 à 50), poids et photo facultatifs. Les codes affichés sont ceux qui sont enregistrés : ils ne changent pas entre l'écran et l'ajout. Une imprévue peut être retirée avant la signature |
| **E4** État | Photo, emballage, puis description et photo du défaut. Revenir à « Bon état » efface la description et la photo du défaut |
| **E5** Remise | Enlevées, poids (« 2 sans poids » s'il en manque), pas prêtes, attendues, imprévues, réserves. E-mail prérempli : demande, sinon point. Adresse invalide : message sous le champ, sans bloquer si le champ est vidé |
| **E6** Bordereau | Trois états vrais : « Bordereau envoyé », « Bordereau en attente · il partira dès qu'il y a du réseau », « Sans e-mail · bordereau disponible dans la fiche ». N'affiche jamais « envoyé » avant la réponse du serveur. Sans réseau : numéro « attribué à l'envoi » |
| **E7** Impossible | Motifs de l'entreprise, note, photo. Toutes les unités pas prêtes à l'étape A : l'échec est proposé, comme pour les colis |
| **E8** Dépôt | S'ouvre à « Terminer la tournée », avant `finishLiveTour`, s'il y a au moins une unité enlevée. Groupes par expéditeur, les complets repliés. Scan, saisie ou appui. Fermeture de l'application : le pointage reprend où il en était. Facultatif si le réglage est coupé : « Terminer sans décharger » |
| **E9** Manquante | Ouvert par la ligne. « Marquer les 4 restantes manquantes » : une note commune, chacune Introuvable. « Retrouvée dans le camion » la compte déchargée, sans note |
| **E10** Fin | Enlevées, au dépôt, temps. Encadré rouge seulement s'il y a un écart ; « bureau prévenu » seulement après l'envoi. Arrêts : Échec, Partiel, puis « 6 autres arrêts » |
| **E11** Fiche | Unités à signaler d'abord, puis « Voir les 7 unités ». « Bordereau » ouvre le PDF ; sans réseau, le contenu local. « Au dépôt » apparaît après le déchargement |

« Scan de chaque unité attendue » coupé : bouton « Tout est enlevé ». Le pointage ligne par ligne reste possible.

## Lot 4 : bureau

- **EB1 · Collectes** : c'est l'écran `colis.js`, pas une copie. Une ligne par demande, son détail s'ouvre avec les unités. Onglets « Aujourd'hui », « À reprogrammer », « Écarts ». État calculé : À venir, Enlevée, Partielle, ou le motif de l'échec. « Demandes sans tournée » et « Créer les tournées » reprennent la fonction actuelle. Recherche par expéditeur ou code. « Unités » : enlevées sur attendues ; les imprévues s'ajoutent aux deux nombres.
- **EB2 · Demande** : créneau facultatif, fin après début, 1 à 200 unités. Le bouton rappelle la date.
- **EB3 · À reprogrammer** : échecs et unités pas prêtes, du jour et des jours passés, par expéditeur. « Rien à enlever » et « Emballage non conforme » sont listés mais jamais cochés d'avance. Une demande passée jamais visitée y figure aussi. Date de demain ou plus.
- **EB4 · Écart** : photo de l'ensemble, expéditeur, contenu, chauffeur, situation, note, parcours de l'unité lu dans les vraies données (« Scannée » ou « Pointée »). Un écart clos s'ouvre en lecture seule.
- L'onglet « Écarts » montre aussi, pour une tournée terminée, « 6 unités pas encore pointées au dépôt · Tournée 1 » : ce n'est pas un écart, et aucune notification ne part.
- **EB5 · Paramètres** : les réglages de la maquette. Motifs d'échec : 1 à 10, « Autre » toujours présent, un motif déjà utilisé garde son code. Ils sont rangés dans `activites_reglages`, pour cette activité seulement, et envoyés au téléphone. `protocoles.parametres.save` garde l'ordre des verrous et sa transaction.
- **EB6 · Bordereau** : aperçu, état de l'envoi (« Envoyé à 09:58 », « En attente de la signature », « Échec de l'envoi »), « Renvoyer » avec l'adresse modifiable, « Télécharger le PDF ».
- **EB7 · En direct** : unités enlevées, échecs, tournées en cours. **« Créneau en danger »** : arrêt à venir dont l'arrivée prévue, retard compris, dépasse la fin du créneau. Le serveur envoie le créneau effectif ; l'écran calcule et se met à jour chaque minute, car une réponse 304 ne contient rien. Plusieurs arrêts : le plus proche, puis « et 2 autres ». « Prévenir » appelle l'expéditeur (`tel:`, caché sans numéro). Le créneau entre dans l'ETag.
- **EB8 · Téléphone du bureau** : même contenu, cinq icônes au plus dans le Dock.
- Barre de menus « Collectes » et « 29/74 unités enlevées », par les libellés du registre.
- **Statistiques, lettre de voiture, Préparation, Produits** : aucun nouvel écran. Ouvre chaque onglet : aucun texte de livraison faux, aucune page vide.

## Lot 5 : fin de version

1. Assets +1, une seule fois, dans `public/index.php` et `public/sw.js`. Nouveaux fichiers dans `SHELL_ASSETS`.
2. `CHANGELOG.md` (1.7.0.5, migration 031), `docs/FORFAITS.md`, `docs/RGPD.md` (nom, signature et e-mail de l'expéditeur, durée de conservation des bordereaux). Un bordereau est supprimé avec sa livraison : vérifie `purge.php` et la suppression d'historique à la lecture.
3. `php -l` et `node --check` sur chaque fichier modifié. Migration 031 deux fois sur `prime_logistics_test`.
4. Ouvre chaque écran modifié en 390 × 844 et 1440 × 900 et compare-le à sa maquette. Mène une livraison Colis, une Pharmacie et une Palettes jusqu'à la signature.
5. Relis le code contre ces seize cas :
   - deux téléphones sans réseau créent le même code à deux arrêts : deux unités sur le serveur ;
   - 2 imprévues à 18 kg ajoutées sans réseau : contenu et 9 kg chacune sur le serveur ;
   - unité pointée au dépôt, relecture du serveur avant l'envoi : le pointage reste ;
   - unité Enlevée, envoyée, puis corrigée « Pas prête » avant la signature : corrigée aussi sur le serveur ;
   - échec, puis annulation : les unités redeviennent « À enlever » ;
   - déchargement reçu avant la livraison, puis livraison verrouillée : l'état au dépôt est là ;
   - livraison envoyée deux fois : un bordereau, un numéro, un e-mail ;
   - signature reçue après le verrouillage : l'e-mail part à ce moment, avec la signature dans le PDF ;
   - SMTP en panne : livraison verrouillée, envoi repris plus tard ;
   - demande 9 h – 11 h, point 8 h – 18 h : tournée calculée avec 9 h – 11 h, point inchangé ;
   - répétition ouverte deux fois le même jour : aucune demande en double ; date supprimée : elle ne revient pas ;
   - une introuvable et une remise à un tiers : deux écarts, une notification ;
   - En direct ouvert, réponse 304, arrivée prévue qui dépasse le créneau : l'alerte apparaît quand même ;
   - tournée Colis avec chargement au départ : même envoi, même stockage, même fiche qu'avant ;
   - motif d'échec retiré après usage : l'historique garde son nom ;
   - activité changée de Collecte à Palettes : aucun écart dans « Réserves » ; autre entreprise : rien de lisible, bordereau compris.

## Compte rendu

1. Commits par lot.
2. Tableau écran par écran (E1 à E11, EB1 à EB8) : Fait, Partiel ou Absent, avec fichier et fonction, et l'écart avec la maquette.
3. Choix que tu as faits seul.
4. Ce qui n'a pas été vérifié. N'écris jamais « OK » pour une chose non exécutée.
5. Recette pour Hamdi, 12 étapes au plus : choisir Collecte, créer une demande avec créneau, la répéter, créer la tournée, enlever avec une unité pas prête et une imprévue, noter un défaut, signer, lire le bordereau, déclarer un échec, décharger avec une introuvable, clore l'écart, reprogrammer, puis revenir à l'activité précédente.

**Arrête-toi ici.** La version 1.7.0.6 (Personnalisé) commence seulement après l'accord de Hamdi.
