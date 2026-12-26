# Prime Logistics V1.7.0.2 : « Restauration / CHR », développement et design

> Adaptée le 24/12/2026 à l'architecture de la 1.7.0.1 (commit `803fa83`, assets v267). Elle s'appuie sur `docs/AJOUTER-UNE-ACTIVITE.md` : en cas de doute sur l'endroit où écrire, suis ce document.

Dossier : `C:\laragon\www\prime-logistics-v1.1`, branche `v1.7.1`. Plan d'ensemble : `docs/PLAN-V1.7.1-Types-activite.md`, sections 1 à 3, 5, et le déroulé 1.7.0.2.
Maquettes validées par Hamdi : `docs/maquettes/v1.7.0.2-restauration/`, un `.html` par écran (R1 à R10 pour le chauffeur, RB1 à RB6 pour le bureau) et deux planches `.webp`. Les tailles, les couleurs et les textes se lisent dans le `.html`.
Fais tous les lots d'une traite, un commit par lot, puis un seul compte rendu. **N'implémente aucune autre activité.**

## 0. Règles

1. Lis `AGENTS.md`. Ne lis, n'affiche et ne modifie jamais `config/config.php`.
2. **Aucun test écrit, modifié ou lancé.** Contrôles permis : `php -l`, `node --check`, la migration 028 lancée deux fois sur `prime_logistics_test`, et l'ouverture des écrans dans le navigateur sur la base de test.
3. **Aucun `git push`, aucune fusion dans `master`.**
4. « Produits frais », « Dépose » et « Colis » ne changent ni d'écran ni de comportement. Un nouvel affichage dépend d'un bloc ou d'un module, jamais du code `chr` testé dans un écran. Aucun écran ne compare un nom de forfait : il lit `etatModule()`.
5. Tout calcul du moteur est identique en PHP (`MoteurProtocole.php` et `Services/Livraison/Blocs/`) et en JavaScript (`livraison/moteur.js` et `livraison/blocs/`).
6. Une preuve de terrain n'est jamais refusée : une valeur douteuse est ignorée et journalisée, sans réponse 4xx.
7. `textContent` pour toute donnée saisie. Requêtes préparées, filtre `entreprise_id` partout. Textes en français, heures sur 24 h, virgule décimale à l'affichage.
8. Les noms, adresses, dates et chiffres des maquettes sont fictifs. Carte, barre de menus et Dock ne sont dessinés que pour le décor, sauf ce qui est demandé ici.
9. Reprends les classes `lv-*` et `co-*` existantes. Nouvelles classes : `ch-…`, dans `livraison.css` (téléphone et feuilles) et `liquid-glass.css` (bureau). Pas de bibliothèque nouvelle.
10. Si une maquette contredit cette consigne, la consigne gagne. Si une maquette contredit le fonctionnement réel, garde le fonctionnement et signale-le. Doute métier : option la plus prudente, continue, note ton choix.

## Lot 0 : départ

1. `git status`. S'il y a des modifications non commitées autres que ce fichier, `docs/maquettes/` et les autres documents de `docs/`, arrête-toi et demande.
2. Vérifie que `803fa83` est dans l'historique de la branche et que les assets sont en `v267` ou plus. Sinon, arrête-toi.
3. L'envoi de cette consigne vaut validation de la 1.7.0.1 : pose l'étiquette locale `v1.7.0.1` sur le dernier commit, si elle n'existe pas.
4. `VERSION_APPLI = '1.7.0.2'`, nouvelle entrée `[1.7.0.2]` dans `CHANGELOG.md`.

## Lot 1 : registre, protocoles, moteur

### Registre (`Activites.php`)
Remplace la ligne `aVenir('chr', …)` par une définition complète :

| Champ | Valeur |
|---|---|
| nom, sous | inchangés ; `nom_court` « Restauration » |
| disponible | `true` |
| types | `magasin` « Établissement ouvert » 10 min ; `boutique` « Dépose sans présence » 6 min |
| enseigne | `false` |
| type_defaut | `magasin` |
| protocoles | `chargement` : `chargement_chr` ; `magasin` : `chr_ouvert` ; `boutique` : `chr_sans_presence` |
| variantes | `[]` : le déroulé est le même en Pro et en Frais & Magasins |
| motifs_bl | Manquant, Abîmé, DLC trop courte, Température, Refusé, Autre |
| motifs_echec | `absent` Absent, `closed` Fermé, `address` Adresse introuvable, `access` Accès impossible, `refused` Refusé, `other` Autre |
| modules | `produits`, `preparation` et `consignes` à `true` ; `perimes` et `unites` à `false` |
| unite | `self::CAGETTE` |
| inclus | Températures froid et surgelé, avec seuils réglables · Bon de livraison modifiable avec motif · Consignes livrées, reprises et solde par client · Dépose sans présence, avec deux photos · Signature, livraison verrouillée |
| inclus_fonctions | `preuves` pour chaque ligne, sauf la deuxième : `produits_saisie` |

Le module `consignes` existe déjà, à `false` partout ailleurs, et la table `MODULES` le relie à `preuves` : n'y touche pas. Vérifie que le nouveau motif d'échec `closed` est accepté partout où une liste est filtrée.

**Forfaits.** L'activité se choisit avec tous les forfaits. Rien n'est à écrire dans `ConfigurationLivraison::derouleEffectif` : en Essentiel, « Livré » ou « Échec » seulement ; en Pro et en Frais & Magasins, les trois protocoles CHR. La préparation demande Frais & Magasins : en Pro, elle s'affiche avec le cadenas et le chauffeur ajoute les produits à la main. C'est voulu.

### Protocoles (`Definitions/Restauration.php`, renvoyés par `Protocoles::defaut()`)

Chaque étape porte sa `presentation`, son `aide` et, si besoin, son `libelle_validation` ; chaque photo son `titre_photo`. Étape B : `presentation: "bl"`. Les autres : `"blocs"`. Ne mets pas `presentation: "cartes"` sur la définition : ce style choisit aujourd'hui la fiche des Colis (`estFicheColis`). Si les maquettes CHR demandent ces cartes, sépare d'abord ces deux rôles.

`chargement_chr`, une étape `CH` : `cagettes` (`compteur_par_point`, obligatoire, min 0) · `temp_froid` et `temp_surgele` (`mesure`, obligatoires, sans photo) · `photo_thermometre` (photo, obligatoire) · `photo_plaque` (photo, facultative).

`chr_ouvert` et `chr_sans_presence` :

| Étape | Règle | Actions |
|---|---|---|
| A · Contrôle | ouverture | `temp_froid` : `mesure`, « Froid positif », seuil 4, obligatoire, photo · `temp_surgele` : `mesure`, « Surgelé », seuil −18, obligatoire, photo |
| B · Dépose | sequence | `bl` : `liste_bl_modifiable`, obligatoire |
| C · Consignes | sequence | `consignes` : `compteur_liste`, facultatif |
| D · Fin | cloture | `resume` (`tableaux: ["temperatures", "bl", "consignes"]`), puis selon le type |

- `chr_ouvert`, étape D : `responsable` (texte « Nom et fonction ») et `signature`, obligatoires.
- `chr_sans_presence`, étape D : `photo_rangee` « Marchandise rangée » et `photo_local` « Local refermé », photos obligatoires. Ni nom ni signature.

### Deux blocs nouveaux
Un bloc = un fichier dans `public/assets/js/livraison/blocs/` enregistré dans `blocs/index.js`, une classe dans `src/Services/Livraison/Blocs/` ajoutée à `Registre.php`, et le fichier dans `SHELL_ASSETS`. Il porte lui-même `satisfait`, `rendre`, `resumer`, `fiche` (téléphone, bureau, PDF) et, si besoin, `charger`, `vueChargement`, `libelleRestant`. N'ajoute pas de `if` sur ces blocs dans la feuille, le chargement ou la fiche.

### Bloc `mesure`
Action : `{ code, bloc: "mesure", libelle, seuil_max, photo_obligatoire, decision: true|false, peut_absent: true }`. `decision` vaut `false` au chargement.
Réponse : `{ "valeur": 3.2, "media_id": "…", "absent": false, "decision": "reserve"|"refuse", "note": "…", "pris_le": "…" }`.

- Satisfaite si `absent` est vrai (« Pas de surgelé dans cette livraison »), ou si `valeur` est un nombre entre −60 et 60 et que la photo existe quand `photo_obligatoire` est vrai (même contrôle de média que le bloc `photo`).
- `valeur > seuil_max` : à la livraison, `decision` est exigée, et `note` aussi pour `reserve`. Au chargement, seule une note est exigée (« Ce que vous avez fait »). Valeur égale au seuil : acceptée.
- La comparaison se fait sur une décimale. La saisie accepte virgule et point, `-` et `−`.
- Repasser sous le seuil efface la décision et la note. Cocher « absent » efface la valeur et la photo.
- Si toutes les mesures d'une étape sont « absentes », l'étape reste valide et le résumé affiche « Aucune température relevée ».

### Bloc `compteur_liste`
Action : `{ code, bloc: "compteur_liste", libelle, colonnes: ["livre", "repris"], articles: [{ code, libelle, actif }] }`. Articles de départ : `fut_30` Fût 30 L, `casier_verres` Casier de verres, `bac_plastique` Bac plastique, actifs ; `bouteille_gaz` Bouteille de gaz, inactif.
Réponse : `{ "lignes": { "fut_30": { "livre": 2, "repris": 3 } }, "aucun": false }`, entiers de 0 à 999.
Facultatif : toujours satisfait. Obligatoire : au moins une quantité supérieure à 0, ou `aucun` vrai. « Aucune consigne » n'est proposé que si le bloc est obligatoire.

### Produits refusés pour température
Si une `mesure` de l'étape A a la décision `refuse`, le bloc `bl` n'est satisfait que si au moins une ligne porte le motif « Température ». Déclare-le dans l'action : `"refus": { "etape": "A", "motif": "Température" }`, et applique-le des deux côtés, dans le bloc `liste_bl_modifiable`. Il lui faut les réponses des autres étapes : ajoute un paramètre facultatif `reponses` à `Contexte.php`, et son équivalent côté application. Sans `refus` dans l'action, rien ne change. L'application ne sait pas quels produits sont froids : c'est le chauffeur qui les choisit (lot 3). Le motif « Température » ne peut donc pas être supprimé, comme « Autre » : déclare `motifs_proteges: ["Température"]` dans l'activité (liste vide ailleurs), contrôlé par `protocoles.parametres.save` et lu par l'écran des paramètres.

### Réglages communs, gardés dans la définition
Seuils, photo obligatoire et contenants vivent dans la définition du protocole. Ainsi une livraison ouverte garde ses réglages, même hors ligne.
- **Motifs du bon de livraison** : rien de nouveau. Ils restent dans `entreprises.motifs_bl`, que `ChangementActivite` range et rend à chaque changement d'activité.
- **Mise à jour d'un modèle** : `Protocoles::reporterObligatoires` ne reporte que les choix « obligatoire ». Étends-la : les seuils, `photo_obligatoire` et les contenants réglés par l'entreprise doivent aussi passer dans la nouvelle version.
- `protocoles.parametres.save` accepte en plus `seuils {temp_froid, temp_surgele}`, `photo_thermometre` et `contenants [{code?, libelle, actif}]`. Garde l'ordre des verrous actuel (`verrouillerEntreprise()`, puis `protocolesActifs(true)`) et la même transaction ; une nouvelle version pour chaque protocole réellement modifié, aucun si rien ne change.
- Contrôles : seuil entre −40 et 25 ; libellé de contenant de 1 à 40 caractères, sans doublon, 12 contenants au plus. Le serveur crée le `code`. Un contenant déjà utilisé se désactive, il ne se supprime pas, et le renommer garde son code.

`BLOCS_MODIFIABLES_OBLIGATOIRE` et sa copie dans `parametres-livraison.js` reçoivent `compteur_liste`. La méthode `valider()` de chaque classe contrôle la forme de son action, seuils et contenants compris.

## Lot 2 : consignes et API

### Migration `028_consignes.sql` (idempotente, MySQL 8 et MariaDB 11)

```sql
CREATE TABLE IF NOT EXISTS consignes_mouvements (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NULL,
  livraison_id CHAR(36) NULL,
  article_code VARCHAR(40) NOT NULL,
  article_libelle VARCHAR(40) NOT NULL,
  livre SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  repris SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  correction SMALLINT NOT NULL DEFAULT 0,
  source ENUM('livraison','correction') NOT NULL,
  note VARCHAR(200) NULL,
  tournee_nom VARCHAR(120) NULL,
  auteur_nom VARCHAR(120) NULL,
  fait_le DATETIME NOT NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_consigne_livraison (livraison_id, article_code),
  KEY idx_consigne_lieu (entreprise_id, lieu_id, fait_le),
  CONSTRAINT fk_consigne_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_consigne_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE SET NULL,
  CONSTRAINT fk_consigne_livraison FOREIGN KEY (livraison_id) REFERENCES livraisons (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

La colonne `chargements.reponses` existe déjà (migration 027), mais rien ne l'écrit. `chargement.enregistrer` accepte `reponses` limité aux actions `mesure` du protocole ; `livraison.fiche` les renvoie. Dans l'application, elles se gardent avec le chargement local et partent par la même file d'envoi.

### Règles du solde
- Solde d'un client = somme de `livre − repris + correction`, par contenant.
- Les mouvements s'écrivent au **verrouillage** de la livraison, dans la même transaction, depuis les réponses `compteur_liste`. `fait_le` = heure du verrouillage. Une ligne à 0 et 0 n'est pas écrite. Un second envoi ne crée rien.
- Supprimer ou purger une tournée ne change pas le solde : les contenants sont bien chez le client.
- Une reprise supérieure au solde est acceptée. Un solde négatif s'affiche en orange avec « À vérifier ».
- Un échec de livraison n'écrit aucun mouvement.

### API (`src/Api/Metier/Consignes.php`, `src/Repositories/ConsignesRepository.php`)

| Action | Rôles | Effet |
|---|---|---|
| `consignes.soldes` | admin, dispatcher | Totaux par contenant et clients dont un solde n'est pas nul : détail, dernière reprise, `a_relancer` |
| `consignes.client` | admin, dispatcher | `{lieu_id, avant?}` : soldes et 30 mouvements par page |
| `consignes.corriger` | admin, dispatcher | `{lieu_id, article_code, solde, note}` : écrit la différence avec le solde calculé, note obligatoire, verrou sur le lieu pendant le calcul |
| `consignes.export` | admin, dispatcher | Fichier `.xlsx`, avec le service d'export déjà utilisé : une ligne par client et par contenant |
| `consignes.tournee` | chauffeur | Soldes des points de **sa** tournée, sur le modèle de `unites.tournee` |

`a_relancer` : solde positif et aucune reprise depuis plus de 30 jours, ou premier mouvement de plus de 30 jours sans aucune reprise. Déclare les actions dans `Roles`, `Api/metier.php`, `CatalogueForfaits::ACTIONS` (`'consignes.' => 'preuves'`) et `consignes.tournee` dans `GardeForfait::LECTURES_TOURNEE`. « Voir en tant que » : lecture seule.

### Suivi
`live.today` renvoie, pour la CHR, par arrêt : `ecarts` (lignes `bl` dont la quantité finale diffère de la quantité prévue) et `alertes_temperature` (`libelle`, `valeur`, `decision`), et par tournée leurs totaux. Une seule requête groupée pour toute la journée, pas une par arrêt.

## Lot 3 : téléphone du chauffeur

Tout fonctionne sans réseau. Les soldes se gardent dans `meta`, clé `consignes:<affectation ou tournée>`, comme les unités. Sans solde connu, « Chez le client » n'apparaît pas.

| Écran | À faire |
|---|---|
| **R1** Chargement | Carte « Température du camion » avec Froid et Surgelé, étiquette d'état, bouton photo. Puis « CAGETTES PAR ARRÊT », du dernier arrêt au premier, avec − et +. Un tiret signale un arrêt pas encore compté : il n'est pas égal à 0. Bouton inactif « Valider · 2 arrêts à compter », puis « Valider le chargement » |
| **R2** Contrôle | Une carte par `mesure` : nom, seuil, étiquette verte ou rouge, saisie en grand, vignette du thermomètre. Clavier décimal, avec un bouton « ± » car certains claviers de téléphone n'ont pas le signe moins. Case « Pas de surgelé dans cette livraison », et la même pour le froid positif |
| **R3** Trop chaud | Carte à contour rouge, « QUE DÉCIDE LE CLIENT ? » avec les deux choix, puis la note. Pour « Dépose sans présence », titre « QUE FAITES-VOUS ? » et choix « Déposé avec réserve » ou « Non déposé » (mêmes codes) |
| **R4** Dépose | Bon de livraison en lignes, écart « 4 → 3 » et motif, total dans le titre, « Ajouter un produit ». Après un refus en A : encadré en haut « Produits refusés pour la température », bouton « Choisir les produits » |
| **R5** Quantité | Feuille du bas : quantité, motif obligatoire si elle diffère du prévu, note (obligatoire pour « Autre »), photo facultative. « Enregistrer » applique, la croix ferme sans rien changer |
| **R6** Consignes | Une carte par contenant actif : « Chez le client : 5 → 4 », Livrés, Repris. « Ajouter un autre contenant » propose les contenants inactifs de l'entreprise, sans création libre |
| **R7** Résumé | Températures, seulement les produits avec un écart, total livré, tableau des consignes avec le solde. « Passer à la signature » |
| **R8** Sans présence | Les deux photos dans l'étape D, commentaire, « Terminer la livraison » sans écran de signature |
| **R9** Fin de tournée | Arrêts faits, Écarts, Temps total. Encadré « À décharger au dépôt » : contenants repris, puis produits non livrés avec leur client. Rien à décharger : pas d'encadré |
| **R10** Fiche | Températures avec photo, écarts, consignes, signature ou photos. D'après la définition enregistrée avec la livraison |

**« Choisir les produits »** : feuille avec tous les produits du bon et une case par ligne. « Refuser 2 produits » met leur quantité à 0 avec le motif « Température ». Si tous les produits sont à 0, le bouton du bas devient « Rien n'a été livré · déclarer un échec », comme pour les colis.

**À vérifier dans `feuille-livraison.js` :**
- A et C passent par `rendreEtape` sans rien changer à la feuille. L'étape de clôture, elle, n'affiche que `resume` et `signature` : une photo obligatoire en D serait invisible et bloquerait la livraison. Fais afficher par leurs blocs les autres actions de cette étape, vérifie que le bouton du bas les attend, et que la clôture sans signature marche pour `chr_sans_presence`. Le parcours des autres activités ne change pas.
- `invaliderSiModifiee` : modifier une température après coup redemande la validation de A, sans effacer B ni C.
- La photo du thermomètre passe par le flux photo actuel (compression, file d'envoi, reprise après fermeture), sans redemander la température dans une deuxième fenêtre.

**Chargement (R1)** : la carte « Température du camion » vient de `vueChargement` du bloc `mesure`, comme les cagettes viennent de celle de `compteur_par_point`.

Les aides de chaque étape s'écrivent dans la définition (champ `aide`), pas dans `aides-etapes.js`, sur le ton des textes existants.

## Lot 4 : bureau

- **Dock et barre de menus** : avec la CHR, « Produits » garde sa place et « Consignes » s'ajoute juste après, selon `etatModule('consignes')` : `absent` caché, `verrouille` avec le cadenas, `ouvert` normal, comme « Colis ». Icône : fût blanc sur dégradé `#7FC8A9` vers `#2B7A5B`. Écran `screens/consignes.js`, `SCREENS.CONSIGNES`, hors ligne dans `sw.js`.
- **RB1 · Consignes par client** : total et un chiffre par contenant (les trois plus nombreux, puis « Autres »), encadré « 2 clients à relancer » dont « Voir » filtre la liste, recherche, clients triés du plus grand solde au plus petit, « Exporter en Excel ». Un appui sur un client ouvre RB2. Vide : « Aucun contenant chez vos clients. Les consignes apparaîtront après la première livraison. »
- **RB2 · Consignes d'un client** : retour, soldes, mouvements du plus récent au plus ancien, « Afficher plus ». « Corriger le solde » ouvre une feuille : contenant, nouveau solde, note obligatoire. Lien « Voir ses consignes » depuis la fiche du point.
- **RB3 · Paramètres de livraison** : seuils (pas de 1 °C), contenants, motifs, photo du thermomètre, consignes obligatoires. Garde en dessous le détail des protocoles et la conservation des photos. Texte sous les seuils, mot pour mot : « Réglez les seuils selon vos produits et vos contrats. Au-delà, le chauffeur choisit la décision du client et écrit une note. » L'application n'affirme nulle part que la livraison est conforme à la loi.
- **RB4 · Fiche** : températures avec photo et seuil appliqué, tableau Produit / Prévu / Livré / Motif, consignes, signature ou les deux photos. Un dépassement montre la valeur en rouge, la décision et la note. Même contenu dans le PDF et l'historique, par `fiche()` de chaque bloc. Les mots viennent de `tournees.activite`, jamais de l'activité actuelle.
- **RB5 · En direct** : Arrêts livrés, Écarts, Alertes température. Encadré rouge pour chaque alerte du jour, « Voir » ouvre la fiche. L'encadré disparaît une fois la fiche ouverte, pour cet utilisateur seulement. Tournées et derniers événements comme pour les Colis.
- **RB6 · Téléphone du bureau** : même contenu que RB1 et RB2. Consignes prend la place de l'icône dont le module n'est pas utilisé ; cinq icônes au plus.
- **Statistiques** : aucun nouveau graphique dans cette version. Ouvre chaque onglet avec la CHR : « Produits » et les périmés sont absents, les écarts du bon de livraison sont là.

## Lot 5 : fin de version

1. Version des assets +1, une seule fois, dans `public/index.php` et `public/sw.js`. Nouveaux fichiers dans `SHELL_ASSETS`.
2. `CHANGELOG.md` (1.7.0.2, migration 028), `docs/FORFAITS.md`, et `docs/RGPD.md` pour les consignes.
3. `php -l` et `node --check` sur chaque fichier modifié. Migration 028 deux fois sur la base de test.
4. Ouvre chaque écran modifié en 390 × 844 et 1440 × 900 et compare-le à sa maquette. Ouvre aussi une livraison Produits frais et une livraison Colis.
5. Relis le code contre ces dix cas :
   - forfait Pro et activité CHR : les trois protocoles CHR sont servis, pas la dépose ;
   - Produits frais avec des motifs personnalisés, passage en CHR, changement des motifs, retour : anciens motifs intacts ;
   - seuil et contenants personnalisés, puis modèle CHR modifié dans le code : la nouvelle version garde ces réglages ;
   - fiche d'une livraison CHR ouverte après un retour à Produits frais : mots et contenu de la CHR ;
   - seuil changé pendant une livraison ouverte : l'ancien seuil s'applique jusqu'à la fin ;
   - seuil −18 : −18,0 °C passe, −17,9 °C demande une décision, saisie « 3,2 » et « 3.2 » identiques ;
   - verrouillage envoyé deux fois : un seul mouvement par contenant ;
   - tournée entière en mode avion, puis envoi : températures, photos, écarts et consignes complets ;
   - tournée supprimée après livraison : solde inchangé ;
   - chauffeur d'une autre tournée ou autre entreprise : aucun solde lisible.

## Compte rendu

1. Commits par lot.
2. Tableau lot par lot et écran par écran (R1 à R10, RB1 à RB6) : Fait, Partiel ou Absent, avec fichier et fonction, et l'écart avec la maquette.
3. Choix que tu as faits seul.
4. Ce qui n'a pas été vérifié. N'écris jamais « OK » pour une chose non exécutée.
5. Recette pour Hamdi, 12 étapes au plus : choisir Restauration, régler un seuil, charger, livrer un établissement ouvert avec un écart et des consignes, un autre avec une température trop haute acceptée avec réserve, un troisième avec des produits refusés, une dépose sans présence, terminer, vérifier le solde, le corriger, puis revenir à l'activité précédente.

**Arrête-toi ici.** La version 1.7.0.3 (Pharmacie & santé) commence seulement après la validation de Hamdi.
