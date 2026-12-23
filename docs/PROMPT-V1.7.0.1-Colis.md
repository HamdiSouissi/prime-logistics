# Prime Logistics V1.7.0.1 — Socle des activités + « Colis · dernier kilomètre »

Dossier : `C:\laragon\www\prime-logistics-v1.1`. Plan d'ensemble : `docs/PLAN-V1.7.1-Types-activite.md` (lis les sections 1 à 3 et 5).
Fais tous les lots d'une traite, un commit par lot, puis un seul compte rendu. **N'implémente aucune autre activité.**

## 0. Règles

1. Lis `AGENTS.md`. Ne lis, n'affiche et ne modifie jamais `config/config.php`.
2. **Aucun test écrit, modifié ou lancé.** Contrôles permis : `php -l`, `node --check`, et la migration 026 lancée deux fois sur `prime_logistics_test`.
3. **Aucun `git push`, aucune fusion dans `master`** (elle lance un déploiement).
4. Une entreprise en « Produits frais » ne doit voir aucune différence, sauf l'écran « Type d'activité ».
5. Côté chauffeur, réutilise les classes `lv-*` de `livraison.css` et les composants de `livraison/ui.js`. Côté bureau, reprends la structure de `screens/produits.js`. N'invente pas de nouveau style.
6. `textContent` pour toute donnée externe (nom, code scanné, note). Requêtes préparées. Textes en français, heures sur 24 h.
7. Doute métier : prends l'option la plus prudente, continue, note ton choix. Arrête-toi seulement si des données risquent d'être perdues.

## Lot 0 — Branche et version

1. `git status`. S'il y a des modifications non commitées autres que `docs/PLAN-V1.7.1-Types-activite.md` et ce fichier, arrête-toi et demande.
2. `git fetch origin`. Si `git merge-base --is-ancestor c1b4d68 origin/master` réussit, crée la branche `v1.7.1` depuis `origin/master` (`git switch --no-track -c v1.7.1 origin/master`). Sinon, crée-la depuis `ci-dossier-serveur`. Indique le cas rencontré.
3. `public/assets/js/version.js` : `VERSION_APPLI = '1.7.0.1'`.
4. `CHANGELOG.md` : l'entrée `[1.7.1]` (icône F2) devient `[1.7.0 · v259]` ; ajoute au-dessus `[1.7.0.1]`.
5. `AGENTS.md` : branche de travail `v1.7.1`.

## Lot 1 — Registre des activités

### Serveur
Crée `src/Services/Livraison/Activites.php` (`final class Activites`) :

```php
public const DEFAUT = 'produits_frais';
/** @return list<array<string,mixed>> toutes les activités, dans l'ordre de l'écran */
public static function toutes(): array;
/** @return array<string,mixed> définition ; code inconnu ou null => produits_frais */
public static function definition(?string $code): array;
public static function disponible(string $code): bool;
/** @return list<string> codes de protocoles de l'activité, chargement compris */
public static function codesProtocoles(string $code): array;
public static function estProtocoleChargement(string $codeProtocole): bool;
```

Champs d'une définition : `code, nom, sous, disponible, fonction, types{magasin{nom,duree},boutique{nom,duree}}, enseigne(bool), protocoles{chargement,magasin,boutique}, motifs_bl, motifs_echec[{id,label}], modules{produits,perimes,preparation,unites}, unite{nature,singulier,pluriel}|null, inclus[]`.

- `produits_frais` : valeurs actuelles exactes (durées 20 et 5, enseigne, motifs, textes de `INCLUS`), `fonction = magasin`, `modules.unites = false`, les trois autres modules à `true`.
- `colis` : nom « Colis · dernier kilomètre », sous-titre actuel, `disponible = true`, `fonction = preuves`, types « Professionnel » 4 min et « Particulier » 3 min, `enseigne = false`, `modules.unites = true`, les autres à `false`, unité `colis` / « colis » / « colis ».
- Motifs d'échec `colis` : `absent` Absent · `address` Adresse introuvable · `access` Accès impossible · `refused` Refusé · `damaged` Colis endommagé · `other` Autre.
- `chr`, `pharmacie`, `palettes`, `collecte`, `personnalise` : nom et sous-titre de l'écran actuel, `disponible = false`.

Définitions des protocoles colis dans `src/Services/Livraison/Definitions/Colis.php`, `public static function protocoles(): array` indexé par code ; `Protocoles::defaut()` les renvoie.

### Règles à changer
- `LivraisonsRepository::initialiserProtocoles(string $activite): void` : pour chaque code de l'activité, insère la version 1 **seulement si aucune ligne n'existe** pour (entreprise, code). Une version personnalisée n'est jamais écrasée. `initialiserProtocolesDefaut()` appelle cette fonction avec `produits_frais`, sans toucher aux rattachements existants.
- `activite.choisir` (transaction) : activité connue et disponible, sinon 400 `INVALID_ACTIVITY` ; fonction de forfait contrôlée dans la route, avec le même code `FORFAIT_FONCTION` et les mêmes `details` que `GardeForfait` ; 409 `TOURNEES_EN_COURS` si une tournée de l'entreprise est `en_cours` et que l'activité change. Puis `definirActivite`, `initialiserProtocoles`, et mise à jour de `protocoles_types_points`. Réponse construite avec le vrai forfait de la session (aujourd'hui il est oublié).
- `CatalogueForfaits::ACTIONS['activite.choisir']` passe à `preuves` ; ajoute `'unites.' => 'preuves'`.
- `livraisonConstruireConfig` :

  | Forfait | Activité enregistrée | Résultat |
  |---|---|---|
  | sans `preuves` | toutes | `simple`, comme aujourd'hui |
  | `preuves` sans `magasin` | nulle ou `produits_frais` | `preuves` + dépose, comme aujourd'hui |
  | `preuves` sans `magasin` | `colis` | `preuves` + protocoles colis |
  | `magasin` | nulle | activité nulle, comme aujourd'hui |
  | `magasin` | une activité | `complet` + ses protocoles |

  Ajoute `activite_def` (définition) à toutes les réponses, et `activites` (liste avec `autorisee` et `forfait_requis`) pour un administrateur.
- `protocoles.parametres` et `.save` : protocoles de l'activité courante, dans l'ordre chargement, magasin, boutique, avec `titre`.
- Durées d'arrêt : au changement d'activité, remplace une durée par celle de la nouvelle activité **seulement** si elle vaut encore la valeur par défaut de l'ancienne.
- `ScheduleFileService` et l'export : le type s'écrit et se lit avec les libellés de l'activité ; « Magasin » et « Boutique » restent toujours compris.

### Client
Crée `public/assets/js/activite-config.js` : `activiteCourante()`, `libelleTypePoint(type)`, `aEnseigne()`, `motifsEchec()`, `utilise(module)`. Sans `activite_def` (ancien cache), valeurs « Produits frais ».

- Remplace tous les « Magasin » / « Boutique » affichés comme **type de point** : `point-sheet.js`, `ui/lg-edit-place.js`, `import-actions.js`, `livraison/fiche.js`, `livraison/feuille-livraison.js`, `screens/repartition.js`, `settings.js`, `points.js`, `addpoint.js`, `live.js`. Cherche les autres. Les valeurs `magasin` / `boutique` envoyées et stockées ne changent pas.
- Champ enseigne masqué si `aEnseigne()` est faux.
- `failure.js` et `live-actions.js` : une seule source, `motifsEchec()`.
- `settings.js` : le nom de l'activité vient du registre ; « Paramètres de livraison » actif pour toute activité choisie.
- Dock, barre de menus, Dock préparateur, Statistiques : « Produits » et « Produits & périmés » visibles seulement si le module est utilisé. Écran Préparation sans module : « La préparation n'est pas utilisée avec cette activité. »
- `Recommandations::produitsPerimes()` ignorée sans module `perimes`.

### Écran « Type d'activité » (`screens/activite.js`)
Même mise en page. Les lignes viennent de `activites`.
- Disponible : carré vert si choisie, noir sinon ; rond vide, ou coche noire si choisie. Non disponible : grisée avec « Bientôt ». Forfait insuffisant : cadenas et nom du forfait requis ; le toucher ouvre « Mon forfait ».
- Changer d'activité ouvre `ouvrirAlerte` : titre « Passer à « Colis · dernier kilomètre » ? », texte « Les prochaines livraisons suivront ce déroulé. Vos points, vos tournées et votre historique sont conservés. », boutons « Annuler » et « Changer d'activité ».
- Refus `TOURNEES_EN_COURS` : « Une tournée est en cours. Changez d'activité une fois toutes les tournées terminées. »
- « Inclus » et « Protocole par type de point » suivent l'activité choisie ; le nombre d'étapes est compté dans la définition.

### Une livraison garde sa définition
À la création d'une livraison ou d'un chargement local, enregistre `definition` dans l'objet. `ouvrirFeuilleLivraison()`, `ouvrirFeuilleChargement()` et leurs réouvertures utilisent `liv.definition ?? proto.definition` (idem `ch`) et l'ouvrent même si la configuration a changé. Une livraison locale plus ancienne, sans `definition`, garde le comportement actuel.

## Lot 2 — Moteur

À faire à l'identique dans `MoteurProtocole.php` et `livraison/moteur.js`.

**Condition `si` sur une action** : `{ "etape": "B", "action": "mode", "valeurs": ["voisin", "gardien"] }`. L'action s'applique si `reponses[etape][action].valeur` est dans `valeurs`. Sinon elle est masquée et jamais obligatoire. Fonctions : `actionApplicable(array $action, array $reponses): bool` et `actionApplicable(action, reponses)`. `Protocoles::valider()` refuse un `si` qui vise une action absente, placée après, ou qui n'est pas un `choix`.

**Bloc `choix`** : `options [{code, libelle, detail?}]`. Réponse `{ "valeur": "voisin" }`. Satisfait si la valeur est une des options. Changer de choix efface les réponses et photos des actions devenues inapplicables ; s'il en existe, demande confirmation : « Changer de mode efface la photo ou le nom déjà saisi. »

**Bloc `scan_unites`** : `mode` = `chargement` ou `remise`.
- `chargement` satisfait : chaque unité attendue est `charge` ou `manquant` ; aucune unité attendue = satisfait.
- `remise` satisfait : au moins une unité `livre`, et chaque unité non `manquant` a un statut final (`livre`, `refuse`, `avarie`, `retour`). `refuse` et `avarie` exigent un motif ou une note.
- Les fonctions du moteur reçoivent les unités dans un dernier paramètre facultatif (`array $unites = []`, `unites = []`) ; les appels existants restent valables.

**Bloc `texte`** : utilisable hors clôture, réponse `{ "texte": "…" }`, 120 caractères.

**Fin sans signature** : dans la clôture, si l'action `signature` est absente ou inapplicable, le résumé affiche « Terminer la livraison » et termine sans ouvrir l'écran de signature. `responsable_nom` reste nul. Le serveur accepte ce verrouillage, car l'action inapplicable n'est pas manquante.

`Protocoles::BLOCS_CONNUS` reçoit `choix` et `scan_unites` ; `valider()` accepte tout protocole pour lequel `Activites::estProtocoleChargement()` est vrai comme chargement.

### Protocoles colis

`chargement_colis` — une étape `CH` : `colis` (`scan_unites`, chargement, obligatoire) · `photo_chargement` (photo « Colis chargés », facultative) · `photo_plaque` (photo, facultative).

`colis_particulier` :

| Étape | Règle | Actions |
|---|---|---|
| A · Colis | ouverture | `colis` : `scan_unites`, remise, obligatoire |
| B · Remise | sequence | `mode` : `choix` obligatoire · `precision` : texte, obligatoire si `voisin`, `relais`, `lieu_sur` · `photo_depot` : photo, obligatoire si `boite`, `lieu_sur` · `photo_libre` : photo facultative si `main_propre`, `voisin`, `gardien`, `relais` |
| C · Fin | cloture | `resume` (`tableaux: ["unites"]`) · `destinataire` : texte, et `signature`, obligatoires si `main_propre`, `voisin`, `gardien`, `relais` |

Options de `mode` : `main_propre` En main propre · `voisin` Voisin · `gardien` Gardien · `boite` Boîte aux lettres · `lieu_sur` Lieu sûr · `relais` Point relais. Libellé de `precision` : « Nom du voisin, du relais ou endroit exact ».

`colis_professionnel` : mêmes étapes, options `accueil` Accueil ou réception · `main_propre` En main propre · `lieu_sur` Lieu sûr convenu ; `precision` et `photo_depot` si `lieu_sur` ; nom et signature sinon.

Ajoute les textes d'aide de chaque étape dans `aides-etapes.js`, sur le ton des textes existants.

## Lot 3 — Unités, API et import

### Migration `026_activites_unites.sql` (idempotente, MySQL 8 et MariaDB 11)

```sql
CREATE TABLE IF NOT EXISTS unites (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NULL,
  tournee_id CHAR(36) NULL,
  arret_id CHAR(36) NULL,
  date DATE NOT NULL,
  sens ENUM('livraison','collecte') NOT NULL DEFAULT 'livraison',
  nature ENUM('colis','bac','palette','contenant') NOT NULL DEFAULT 'colis',
  code VARCHAR(64) NOT NULL,
  libelle VARCHAR(160) NULL,
  poids_g INT UNSIGNED NULL,
  statut ENUM('attendu','charge','manquant','livre','refuse','avarie','retour','collecte') NOT NULL DEFAULT 'attendu',
  motif VARCHAR(60) NULL,
  note VARCHAR(200) NULL,
  source ENUM('import','saisie','scan') NOT NULL,
  statut_le DATETIME NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  maj_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_unite_jour (entreprise_id, date, code),
  KEY idx_unite_lieu (entreprise_id, date, lieu_id),
  KEY idx_unite_tournee (entreprise_id, tournee_id),
  CONSTRAINT fk_unite_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_unite_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE SET NULL,
  CONSTRAINT fk_unite_tournee FOREIGN KEY (tournee_id) REFERENCES tournees (id) ON DELETE SET NULL,
  CONSTRAINT fk_unite_arret FOREIGN KEY (arret_id) REFERENCES arrets (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

Une unité attendue appartient à un point et à une date. Les unités d'une tournée sont celles de sa date dont le lieu est dans `PointsAffectationRepository::lieuxEffectifs()`. `tournee_id` est posé au chargement.

### API — `src/Api/Metier/Unites.php`, `src/Repositories/UnitesRepository.php`

| Action | Rôles | Effet |
|---|---|---|
| `unites.liste` | admin, dispatcher | `{date, statut?, recherche?}` → unités avec point, tournée, chauffeur, et totaux par statut |
| `unites.save` | admin, dispatcher | Ajoute ou corrige une unité `attendu` ; 409 `UNITE_EN_DOUBLE` si le code existe ce jour-là |
| `unites.supprimer` | admin, dispatcher | Jusqu'à 200 identifiants, seulement au statut `attendu` ; renvoie les refus |
| `unites.replanifier` | admin, dispatcher | `{ids, date}` : unités `retour` ou `manquant` ; crée une unité `attendu` à la nouvelle date, l'ancienne reste |
| `unites.tournee` | chauffeur | `{affectation_id?, tournee_id?}` : unités de **sa** tournée ; `autre_camion: true` si l'unité est `charge` dans une autre tournée |

Déclare-les dans `Roles` (lecture ou écriture) et `Api/metier.php`. Ajoute `unites.tournee` à `GardeForfait::LECTURES_TOURNEE`. « Voir en tant que » : lecture seule, comme ailleurs.

### Envois du chauffeur
`chargement.enregistrer` et `livraison.enregistrer` acceptent `unites: [{id, code, statut, motif, note, source, statut_le}]`, traité dans la même transaction que l'instantané.
- Unité connue de l'entreprise : mise à jour. Unité scannée inconnue : créée avec `source = scan`, le lieu de l'arrêt et la date de la tournée. Même date et même code qu'une unité existante : met à jour l'existante.
- Unité rattachée à un autre lieu, statut inconnu ou donnée invalide : ligne ignorée et journalisée, **jamais une réponse 4xx**.
- Le chargement ne modifie que `attendu`, `charge`, `manquant`. Il ne fait jamais reculer un statut final.
- `livraison.verrouiller` relit les unités en base pour le moteur. Une livraison verrouillée ne modifie plus rien.
- Événement `echec` d'un arrêt (`SyncService`) : ses unités `attendu` ou `charge` passent à `retour`. `annulation` de cet échec : elles reviennent à `charge` si elles ont un `tournee_id`, sinon à `attendu`. Un rejeu donne le même résultat.

### Import
- `ScheduleFileService` : nouvelles colonnes « Code colis », « Contenu », « Poids (kg) », avec leurs variantes (`code_colis`, `colis`, `n° colis`, `numero colis`, `tracking`). Attention : « numero » reste le numéro du point. Une ligne = un colis. Les entiers longs lus dans un XLSX ne doivent ni perdre de chiffres ni passer en notation scientifique.
- `places.import` : `date_colis` (AAAA-MM-JJ) au niveau de la requête et `colis: [{code, libelle, poids_g}]` par ligne. Les unités sont créées dans la même transaction que les points. La réponse ajoute `colis_crees`, `colis_doublons[]`, `colis_sans_point[]` (point archivé). Limites : 500 points et 1 500 colis.
- Le client regroupe les lignes de même nom et même adresse avant l'envoi. Une adresse douteuse ou introuvable suit le contrôle existant ; ses colis attendent avec elle.
- Modèle Excel : pour cette activité, colonnes colis et exemples Professionnel / Particulier fictifs.

## Lot 4 — Téléphone du chauffeur

### Données
Charge `unites.tournee` à l'ouverture d'une tournée prête, au démarrage, au retour du réseau et avec le rafraîchissement des points. Garde la réponse dans le magasin `meta` d'IndexedDB, clé `unites:<affectation ou tournée>` : pas de changement de version de base locale. Les unités modifiées sur place ne sont jamais écrasées par une lecture serveur tant que leur envoi n'est pas confirmé. Tout fonctionne sans réseau après la première lecture.

### Scanner
`ouvrirScanner()` garde son comportement. Ajoute à `livraison/scan.js` :

```js
/** Scan en continu. surCode(code) renvoie {ton:'ok'|'alerte'|'erreur', titre, detail?, actions?} */
export function ouvrirScannerSerie({ titre, compteur, surCode, codesLargis = true });
```

Même popup, caméra ouverte entre deux codes. `codesLargis` ajoute QR Code et DataMatrix aux formats natifs et ZXing. Un même code n'est relu qu'après 2 s. Compteur en haut (« 12 sur 30 »), bouton « Terminé », saisie manuelle et « Photo du code » conservées.

### Chargement
Rends `chargement.js` dépendant des blocs : sections « cagettes » et « photos » actuelles si leurs blocs existent, section « Colis » pour `scan_unites`. Le bandeau, l'accordéon et « Valider le chargement » restent.
- Section « Colis à charger » : compteur « 12 sur 30 », bouton noir pleine largeur « Scanner les colis », puis la liste par arrêt, **du dernier au premier** (ordre de chargement du camion) : numéro d'arrêt, nom, « 2 sur 3 ». Toucher un arrêt déplie ses colis : code, contenu, étiquette « À charger » grise, « Chargé » verte ou « Manquant » orange ; toucher un colis permet de changer son statut à la main.
- Retour du scan : vert « Chargé · arrêt 7 · Mme Martin » ; orange « Déjà chargé » ; rouge « Ce colis n'est pas dans votre tournée » avec « Rescanner ».
- S'il reste des colis : lien « Marquer les 4 restants manquants », avec confirmation.
- Aucun colis attendu : « Aucun colis annoncé. Vous pourrez les scanner à chaque arrêt. » La validation est possible.

### Livraison
Construis une étape en affichant **ses blocs dans l'ordre**, au lieu de choisir un écran selon le premier bloc trouvé. Les étapes « Produits frais » gardent leurs fonctions actuelles.

- **A · Colis** : bouton « Scanner un colis », liste des colis de l'arrêt avec étiquette de statut. Le scan passe le colis à « Remis ». Toucher une ligne ouvre une feuille : Remis · Refusé · Abîmé · À ramener ; Refusé et Abîmé demandent un motif (Refusé par le destinataire, Emballage abîmé, Erreur de commande, Autre + note).
  - Colis d'un autre arrêt, en rouge : « Ce colis est pour l'arrêt 7 · Mme Martin ». Il n'est pas ajouté.
  - Code inconnu, en orange : « Colis inconnu » avec « Ajouter à cet arrêt » et « Rescanner ».
  - Colis marqué manquant au chargement : barré, non exigé ; s'il est scanné, il redevient « Remis ».
  - Aucun colis « Remis » et tous traités : le bouton du bas devient « Aucun colis remis · déclarer un échec » et ouvre l'écran Échec.
- **B · Remise** : les options du choix en lignes de 52 px avec coche à droite, puis les champs qui s'appliquent.
- **C · Fin** : tableau « COLIS » (code, statut, total remis), commentaire et photos libres existants, puis « Passer à la signature » ou « Terminer la livraison ».
- En-tête : pastille « 3 colis » à la place des cagettes.

### Fin de tournée
Dans l'écran récapitulatif, si des unités sont `retour`, `refuse` ou `avarie` : carte « Colis à ramener au dépôt · 4 » avec la liste. Information seulement, sans blocage.

## Lot 5 — Bureau

### Écran « Colis » (`screens/colis.js`, `SCREENS.COLIS`)
Même gabarit que Produits. Il prend la place de « Produits » dans le Dock et la barre de menus quand le module `unites` est utilisé ; icône : glyphe `colis` d'`activite.js`, fond bleu.
- Barre de titre « Colis », sélecteur de jour, boutons « Importer » et « + Ajouter ».
- Chiffres : Attendus · Remis · À ramener · Manquants. Recherche « Code, destinataire, adresse ». Filtres par statut.
- Ligne : code en chasse fixe, destinataire, adresse, tournée et chauffeur (« Non affecté » en orange), étiquette de statut. La toucher ouvre la fiche de livraison si elle existe, sinon la modification du colis.
- Vide : « Aucun colis ce jour-là. Importez votre fichier ou ajoutez un colis. »
- « Créer les tournées » : visible s'il reste des points non affectés ; ouvre la Répartition avec cette date et ces points déjà cochés.
- « À replanifier » : colis `retour` ou `manquant` des jours passés, sélection multiple, choix de la date.
- Ajout manuel : code (saisie, scan, ou « Générer » au format `PL-AAMMJJ-0001`), point existant ou nouveau, contenu, poids.

### Autres écrans
- **Import** : si le fichier a une colonne colis, la dernière étape demande « Date de livraison » (demain par défaut, date locale) et affiche « 42 colis · 35 points ». Après l'ajout, un bouton ouvre l'écran Colis.
- **Fiche de livraison et PDF** (bureau, chauffeur, historique) : tableau des colis avec statut et motif, mode de remise, précision. La fiche s'affiche d'après la définition enregistrée avec la livraison, jamais d'après l'activité actuelle. Sans signature : « Déposé sans signature · Boîte aux lettres ».
- **En direct** : « 18/30 colis » dans le détail d'une tournée ; statuts des colis par arrêt.
- **Lettre de voiture** : si le point a des unités, la quantité par défaut est leur nombre, avec la nature « colis » et le poids total si tous les poids sont connus. La saisie à la main reste prioritaire.
- **Purge** : `scripts/purge.php` supprime les unités de plus de 12 mois (option `--mois` existante).
- **RGPD** : ajoute à `docs/RGPD.md` les données des destinataires, sans effacement automatique des points.

## Lot 6 — Fin de version

1. Nouveaux fichiers dans `SHELL_ASSETS` ; version des assets +1 une seule fois, dans `public/index.php` et `public/sw.js`.
2. `CHANGELOG.md` (1.7.0.1, migration 026), `docs/FORFAITS.md`.
3. `php -l` sur chaque fichier PHP modifié, `node --check` sur chaque module modifié, migration 026 deux fois sur la base de test.
4. Relis ton travail contre chaque ligne de cette consigne, puis ces cinq cas dans le code :
   - entreprise « Produits frais » avec un protocole personnalisé en version 3 : passage à Colis puis retour, version 3 intacte ;
   - livraison commencée, configuration changée, application relancée : même déroulé jusqu'à la fin ;
   - avion pendant toute la tournée, puis envoi dans le désordre, puis second envoi identique ;
   - colis scanné chez un autre destinataire, et code contenant `<script>` ;
   - même immeuble, deux destinataires différents.

## Compte rendu
1. Point de départ de la branche, commits par lot.
2. Tableau lot par lot : Fait, Partiel ou Absent, avec fichier et fonction.
3. Choix que tu as faits seul.
4. Ce qui n'a pas été vérifié. N'écris jamais « OK » pour une chose non exécutée.
5. Migration à appliquer et fichiers nouveaux.
6. Recette pour Hamdi, au plus 12 étapes : choisir Colis, importer 10 colis dont 2 au même destinataire, créer les tournées, charger, livrer un colis en main propre, un en boîte aux lettres, un refusé, un échec, terminer, replanifier, puis revenir à Produits frais.

**Arrête-toi ici.** La version 1.7.0.2 (Restauration / CHR) commence seulement après la validation de Hamdi.
