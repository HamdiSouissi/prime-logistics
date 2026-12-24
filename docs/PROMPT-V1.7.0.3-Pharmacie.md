# Prime Logistics V1.7.0.3 : « Pharmacie & santé », développement et design

Dossier : `C:\laragon\www\prime-logistics-v1.1`, branche `v1.7.1`. Écrit d'après le code du commit `7975f66` (assets v271). Marche à suivre générale : `docs/AJOUTER-UNE-ACTIVITE.md`. Plan : `docs/PLAN-V1.7.1-Types-activite.md`, si le fichier est présent.
Maquettes validées par Hamdi : `docs/maquettes/v1.7.0.3-pharmacie/`, un `.html` par écran (P1 à P10 pour le chauffeur, PB1 à PB7 pour le bureau) et deux planches `.webp`. Les tailles, les couleurs et les textes se lisent dans le `.html`.
Fais tous les lots d'une traite, un commit par lot, puis un seul compte rendu. **N'implémente aucune autre activité.**

## 0. Règles

1. Lis `AGENTS.md`. Ne lis, n'affiche et ne modifie jamais `config/config.php`.
2. **Aucun test écrit, modifié ou lancé.** Contrôles permis : `php -l`, `node --check`, la migration 029 lancée deux fois sur `prime_logistics_test`, et l'ouverture des écrans dans le navigateur sur la base de test.
3. **Aucun `git push`, aucune fusion dans `master`.**
4. « Produits frais », « Dépose », « Colis » et « Restauration » ne changent ni d'écran ni de comportement. Un affichage dépend d'un bloc, d'un module ou d'une donnée de la définition, jamais du code `pharmacie` testé dans un écran. Aucun écran ne compare un nom de forfait : il lit `etatModule()`.
5. Tout calcul du moteur est identique en PHP (`Services/Livraison/Blocs/`) et en JavaScript (`livraison/blocs/`).
6. Une preuve de terrain n'est jamais refusée : une valeur douteuse est ignorée et journalisée, sans réponse 4xx.
7. `textContent` pour toute donnée saisie. Requêtes préparées, filtre `entreprise_id` partout. Textes en français, heures sur 24 h, virgule décimale à l'affichage.
8. Noms, adresses, dates et chiffres des maquettes sont fictifs. Carte, barre de menus et Dock ne sont dessinés que pour le décor.
9. Reprends les classes `lv-*`, `co-*` et `ch-*`. Nouvelles classes : `ph-…`, dans `livraison.css` (téléphone et feuilles) et `liquid-glass.css` (bureau). Pas de bibliothèque nouvelle.
10. **Jamais de nom de médicament ni de patient demandé ou suggéré.** L'application n'affirme nulle part qu'une livraison est conforme aux règles du secteur.
11. Si une maquette contredit cette consigne, la consigne gagne. Si une maquette contredit le fonctionnement réel, garde le fonctionnement et signale-le. Doute métier : option la plus prudente, continue, note ton choix.

## Lot 0 : départ

1. `git status`. S'il y a des modifications non commitées autres que ce fichier, `docs/maquettes/` et les autres documents de `docs/`, arrête-toi et demande.
2. Vérifie que `7975f66` est dans l'historique et que les assets sont en `v271` ou plus. Sinon, arrête-toi.
3. Pose l'étiquette locale `v1.7.0.2` sur le dernier commit, si elle n'existe pas. Les contrôles de la 1.7.0.2 sont reportés à la phase de tests de la 1.7.1 : ne note nulle part qu'elle est testée.
4. `VERSION_APPLI = '1.7.0.3'`, nouvelle entrée `[1.7.0.3]` dans `CHANGELOG.md`.

## Lot 1 : données, registre, blocs

### Migration `029_pharmacie.sql` (idempotente, MySQL 8 et MariaDB 11, tests `information_schema`)

`unites`, colonnes ajoutées :

| Colonne | Type | Rôle |
|---|---|---|
| `zone` | `VARCHAR(40) NULL` | code de la zone de température |
| `surveille` | `TINYINT(1) NOT NULL DEFAULT 0` | bac surveillé |
| `scelle_depart`, `scelle_arrivee` | `ENUM('intact','rompu','absent') NULL` | état du scellé aux deux moments |
| `rendu_le` | `DATETIME NULL` | rendu au dépôt en fin de tournée |

`entreprises.fiches_conservation_ans TINYINT UNSIGNED NOT NULL DEFAULT 5`.

Table `signalements` : `id` (créé par le téléphone), `entreprise_id`, `type ENUM('temperature','scelle')`, `moment ENUM('chargement','livraison')`, `tournee_id`, `arret_id`, `lieu_id`, `chauffeur_id` (tous NULL, `ON DELETE SET NULL`), `livraison_id` et `chargement_id` (NULL, **sans clé étrangère** : le signalement peut arriver avant la livraison), `media_id` (NULL, sans clé étrangère), `lieu_nom`, `tournee_nom`, `chauffeur_nom`, `arret_position` (copies, pour rester lisible après une suppression), `zone`, `zone_libelle`, `seuil_min`, `seuil_max`, `valeur` (DECIMAL(4,1) NULL), `bacs` (JSON, liste des codes), `decision ENUM('refuse','accepte','laisse') NULL`, `note VARCHAR(200)`, `releve_le`, `statut ENUM('nouveau','en_cours','clos')`, `suite VARCHAR(500) NULL`, `clos_le`, `clos_par_nom`, `cree_le`. Index `(entreprise_id, statut, releve_le)`.

Table `signalements_suivi` : `id`, `signalement_id` (CASCADE), `entreprise_id`, `genre ENUM('signale','prevenu','ouvert','corrige','clos')`, `auteur_nom`, `detail VARCHAR(200) NULL`, `fait_le`. On ajoute des lignes, on n'en modifie et n'en supprime aucune.

### Registre (`Activites.php`)
Remplace la ligne `aVenir('pharmacie', …)` :

| Champ | Valeur |
|---|---|
| nom, sous | inchangés ; `nom_court` « Pharmacie » |
| types | `magasin` « Officine » 6 min ; `boutique` « Établissement de soins » 10 min |
| enseigne, type_defaut | `false`, `magasin` |
| protocoles | `chargement_pharmacie`, `pharmacie_officine`, `pharmacie_etablissement` |
| variantes, motifs_proteges | `[]` |
| motifs_bl | Température hors plage, Scellé rompu ou absent, Erreur de commande, Bac abîmé, Autre |
| motifs_echec | `closed` Officine fermée · `no_receiver` Pas de réceptionnaire · `refused` Livraison refusée · `address` Adresse introuvable · `other` Autre |
| modules | `unites` et `signalements` à `true`, le reste à `false` |
| unite | nature `bac`, « bac », « bacs », colonne « Bacs » |
| inclus | Bacs scannés au chargement et à la remise · Températures par zone, avec plages réglables · Scellés vérifiés et signalements suivis · Bacs surveillés, avec signature séparée · Nom, qualité et signature du réceptionnaire |
| inclus_fonctions | `preuves` cinq fois |

`signalements` est un module nouveau, relié à `preuves` dans `ConfigurationLivraison::MODULES` ; il vaut `false` pour toutes les autres activités. Ajoute aussi au registre un champ facultatif `echec` : `{ titre: "Livraison impossible", encadre: "Aucun dépôt sans réceptionnaire", photo: "Photo de la devanture" }`, absent ailleurs. Pour le type « Établissement de soins », le premier motif s'affiche « Établissement fermé » : même identifiant, libellé porté par un champ `label_boutique` facultatif.

### Zones de température
Elles vivent à la racine de chaque définition de protocole, donc une livraison ouverte garde les siennes, même hors ligne :
`"zones": [{ "code": "froid", "libelle": "Froid", "min": 2, "max": 8, "actif": true }, { "code": "ambiant", "libelle": "Ambiant", "min": 15, "max": 25, "actif": true }]`.

- L'étiquette affichée se calcule : « 2–8 °C ». `livraison.config` renvoie aussi `zones`, lues dans le protocole actif, pour le bureau.
- Les trois protocoles ont toujours les mêmes zones. Une seule fonction, `Definitions\Pharmacie::avecZones($def, $zones)`, fabrique les actions `mesure` (`temp_<code>`) d'après cette liste. Elle sert au modèle, au réglage et à la mise à jour du modèle.
- `Protocoles::reporterObligatoires` reporte les zones réglées par l'entreprise, y compris celles qu'elle a ajoutées, puis rappelle `avecZones`. Sans clé `zones`, rien ne change.
- Une zone déjà utilisée se désactive, ne se supprime pas, et garde son code quand on la renomme.

**« Surveillé » n'est pas une zone.** Un bac surveillé garde sa zone, donc sa température est contrôlée ; l'écran montre l'étiquette noire « Surveillé » à la place de celle de la zone. Dans les compteurs, un bac surveillé compte dans « Surveillé », pas une deuxième fois dans sa zone.

### Protocoles (`Definitions/Pharmacie.php`)
Chaque étape porte `presentation: "blocs"`, son `aide` et son `libelle_validation`. Les définitions portent `presentation: "cartes"`.

`chargement_pharmacie`, étape `CH` : `bacs` (`scan_unites`, mode `chargement`, obligatoire) · une `mesure` par zone (obligatoire, photo obligatoire) · `coffre` (`case`, « Coffre des bacs surveillés fermé », obligatoire, `si_surveille: true`).

`pharmacie_officine` et `pharmacie_etablissement` :

| Étape | Règle | Actions |
|---|---|---|
| A · Contrôle | ouverture | une `mesure` par zone (obligatoire, photo obligatoire, décision) · `scelles` (bloc `scelles`, obligatoire) |
| B · Bacs | sequence | `bacs` (`scan_unites`, mode `remise`, obligatoire) · `surveilles` (bloc `remise_surveillee`, obligatoire, `confirmation: true`, `signature: true`) · `reprises` (bloc `reprises`, facultatif) |
| C · Remise | cloture | `receptionnaire` (texte « Nom du réceptionnaire ») · `qualite` (choix) · `qualite_precision` (texte, si « Autre ») · `resume` (`tableaux: ["unites", "temperatures", "reprises"]`) · `signature`, tous obligatoires |

Options de `qualite` : Officine « Pharmacien », « Préparateur », « Autre » ; Établissement « Pharmacien », « Infirmier », « Autre ». Aucune fin sans signature : **il n'existe pas de dépôt sans réceptionnaire.**

### Bloc `mesure`, étendu
Nouveaux champs facultatifs : `seuil_min`, `zone`, et `media_id` au chargement. Sans eux, comportement actuel identique (Restauration).
- Avec `zone`, l'action n'est exigée et affichée que si l'arrêt (ou le chargement) contient au moins un bac de cette zone, bacs « manquant » exclus. Bacs surveillés compris.
- Hors plage : `valeur < seuil_min` ou `valeur > seuil_max`. Une valeur égale à une borne est acceptée. Comparaison sur une décimale.
- Hors plage à la livraison : note **et** décision obligatoires dans les deux cas. Au chargement : note seulement.
- Étiquettes « Dans la plage » et « Hors plage », « Plage : 2 à 8 °C ».
- `chargement.enregistrer` garde aujourd'hui `valeur`, `absent`, `note` et `pris_le` : ajoute `media_id`.

### Quatre blocs nouveaux
Un fichier dans `livraison/blocs/` (enregistré dans `blocs/index.js` et `SHELL_ASSETS`) et une classe PHP (ajoutée à `Registre.php`, `CLASSES` et `TYPES`). Chacun porte `satisfait`, `rendre`, `resumer`, `fiche` (téléphone, bureau, PDF) et, si besoin, `vueChargement` et `libelleRestant`. Pas de `if` sur ces blocs dans la feuille, le chargement ou la fiche.

| Bloc | Réponse | Satisfait quand |
|---|---|---|
| `case` | `{ coche: true, le }` | cochée ; avec `si_surveille`, inutile sans bac surveillé |
| `scelles` | `{ bacs: { <id bac>: { etat, note?, decision? } } }` | chaque bac de l'arrêt a un état ; « rompu » ou « absent » exige note et décision |
| `remise_surveillee` | `{ bacs: { <id bac>: { scelle, main_propre, nom, qualite, media_id, signe_le } } }` | chaque bac surveillé **remis** a ses deux cases (si `confirmation`), nom, qualité, et sa signature (si `signature`) |
| `reprises` | `{ vides: 0-999, retours: [codes] }` | toujours |

Les retours de l'officine restent dans la réponse. Ne crée pas d'`unites` pour eux : la clé (entreprise, date, code) serait en conflit avec un bac livré le même jour.

`Contexte.php` reçoit déjà les unités : vérifie que `zone`, `surveille` et les scellés y arrivent, côté serveur et côté application.

### Bloc `scan_unites` et unités
- `UnitesRepository::creer` et `appliquerTerrain` : une unité créée prend la nature de l'activité de la tournée (`tournees.activite`), et non `colis` par défaut. Même chose dans `unites.save` et l'import.
- Le téléphone envoie `zone`, `surveille`, `scelle_depart` et `scelle_arrivee`, par `unitesPourEnvoi`. À l'arrivée, le serveur garde la zone utilisée par le téléphone et journalise la différence. Sinon, une correction faite au bureau pendant que le téléphone est hors ligne bloquerait le verrouillage.
- Un bac inconnu scanné à un arrêt demande sa zone et « Bac surveillé : oui / non » avant d'être ajouté. S'il ouvre une zone pas encore mesurée, ou si son scellé n'est pas vérifié, l'étape A redevient à compléter, sans rien effacer.
- Tous les textes « colis » de `scan_unites.js`, `unites.js`, `scan.js`, `summary.js`, `colis.js` et des messages d'API de `unites.*` qui s'affichent pour une autre nature passent par `uniteActivite()` et `motUnite()`. Pour Colis, chaque texte reste mot pour mot le même.
- Les codes GS1 des DataMatrix se comparent bruts, après retrait des caractères de contrôle, au scan comme à l'import. N'interprète pas leur contenu.

## Lot 2 : signalements et conservation

### Création
Un signalement naît sur le téléphone, avec son propre identifiant, dans quatre cas : température hors plage ou scellé rompu ou absent, au chargement ou à la livraison. Un par zone hors plage, un par bac au scellé défectueux.

- Bacs concernés d'une température : tous les bacs de la zone à cet arrêt (ou dans le camion au chargement), surveillés compris, manquants exclus.
- **« Bacs refusés »** : ces bacs passent `refuse`, motif « Température hors plage » ou « Scellé rompu ou absent ». Ils ne se remettent plus et comptent dans « à rendre ». Si aucun bac n'est remis, le bouton de B devient « Aucun bac remis · déclarer un échec », comme pour les colis.
- **« Bacs acceptés avec signalement »** : la livraison continue normalement.
- **Scellé défectueux au chargement** : « Laisser au dépôt » (`laisse`, bac `manquant`) ou « Charger avec signalement » (`accepte`), avec note.
- Le chauffeur corrige une valeur après l'envoi : même identifiant renvoyé, ligne « corrige » ajoutée au suivi avec l'ancienne et la nouvelle valeur. Une valeur revenue dans la plage n'efface pas le signalement et rend leur statut aux bacs refusés. Un signalement clos ne change plus : la correction s'ajoute seulement au suivi.

### Envoi
Action `signalements.envoyer` (chauffeur), dans la même file d'envoi que les livraisons, à part de la livraison : elle part dès « Envoyer le signalement », sans attendre la signature. Ajoute-la à `GardeForfait::TERRAIN`. Idempotente. Le serveur contrôle que la tournée appartient au chauffeur et relit lui-même les noms à copier.

**Notification** : push aux admins et dispatchers actifs, sur le modèle de `envoyerEncadrementEchec`, sans dépendre du réglage `echecs`. La ligne « prevenu » n'est écrite que si au moins un envoi a réussi. Sans push, l'alerte dans l'application suffit et le suivi ne dit pas « Bureau prévenu ».

### API (`src/Api/Metier/Signalements.php`, `SignalementsRepository.php`)

| Action | Rôles | Effet |
|---|---|---|
| `signalements.envoyer` | chauffeur | voir ci-dessus |
| `signalements.liste` | admin, dispatcher | à traiter d'abord, puis clos, 30 par page |
| `signalements.ouvrir` | admin, dispatcher | détail et suivi ; la première ouverture écrit « ouvert » et passe `nouveau` à `en_cours` |
| `signalements.clore` | admin, dispatcher | `suite` obligatoire, 3 à 500 caractères ; refus si déjà clos |
| `signalements.export` | admin, dispatcher | `.xlsx`, avec le service d'export déjà utilisé |
| `unites.rendre` | chauffeur | `{tournee_id, ids}` : pose `rendu_le` sur les bacs non remis de **sa** tournée ; action de terrain, file d'envoi |

Déclare-les dans `Roles`, `Api/metier.php` et `CatalogueForfaits::ACTIONS` (`'signalements.' => 'preuves'`). « Voir en tant que » : lecture seule, et ouvrir un signalement n'écrit rien.

### Conservation
- `fiches_conservation_ans` : 5, 6, 8 ou 10. Concerne les livraisons et les tournées dont `tournees.activite = 'pharmacie'`, lue par une propriété du registre `conservation_longue: true`, pas par le code.
- `scripts/purge.php` efface aujourd'hui **toutes** les `unites` de plus de 12 mois : les bacs de ces tournées suivent la durée des fiches.
- `scripts/purge-medias.php` efface aussi les **signatures** avec les photos : pour ces livraisons, les signatures suivent la durée des fiches, les photos restent à `photos_conservation_j`. La photo d'un signalement pas encore clos n'est jamais effacée.
- Les signalements clos s'effacent après la durée des fiches ; un signalement ouvert, jamais.
- `SuppressionHistoriqueService::estProtegee` protège déjà une livraison verrouillée et un chargement validé : ajoute une tournée qui porte un signalement.

## Lot 3 : téléphone du chauffeur

Tout fonctionne sans réseau.

| Écran | À faire |
|---|---|
| **P1** Chargement | Progression, une tuile par zone active plus « Surveillé », avec le nombre chargé et la température relevée. « CAMION » : « Températures relevées », qui ouvre la saisie des zones, et la case du coffre. « BACS PAR ARRÊT », du dernier au premier. « Valider · 9 bacs à pointer » |
| **P2** Scan | Feuille de scan en série actuelle. Résultat « Chargé · 2–8 °C », arrêt et code. « Scellé rompu ou absent » concerne le dernier bac scanné. Sans ce bouton, `scelle_depart` vaut `intact` |
| **P3** Contrôle | Une carte par zone présente à l'arrêt, puis « SCELLÉS » : un appui sur la ligne = « Intact » ; appui long ou menu de la ligne = rompu ou absent, avec un bouton accessible au lecteur d'écran. Bouton inactif « 1 scellé à vérifier », « 1 température à relever » |
| **P4** Signalement | Dans l'étape A : heure du relevé, bacs concernés, « QUE S'EST-IL PASSÉ ? », décision. Pour « Établissement de soins », titre « DÉCISION DE L'ÉTABLISSEMENT ». « Envoyer le signalement » envoie, puis le bouton redevient « Valider le contrôle ». Hors ligne : « Le bureau sera prévenu au retour du réseau. » |
| **P5** Bacs | « Scanner un bac », liste avec statut, « REPRIS À L'OFFICINE » : compteur des bacs vides et scan des retours. Un bac surveillé ne passe pas « Remis » au scan : il ouvre P6 |
| **P6** Bac surveillé | Deux cases, nom, qualité, puis la feuille de signature existante. Croix : rien n'est enregistré |
| **P7** Remise | Nom, qualité, bacs, températures, reprises, « Passer à la signature ». Le nom et la qualité se saisissent ici, pas dans la vue de signature. Propose le nom saisi en P6 |
| **P8** Échec | Écran `failure.js` enrichi par le champ `echec` : encadré rouge avec le nombre réel de bacs, photo facultative, « Déclarer l'échec ». La photo se rattache à la livraison en échec ; si aucune n'est ouverte, `marquerLivraisonEchec` en crée une. L'annulation pendant 5 secondes reste, et retire aussi la photo |
| **P9** Fin de tournée | Bacs remis, Signalements, Temps total. « 4 bacs non remis à rendre » par officine et par zone, avec la raison. « Rendre les bacs » ouvre la liste : un scan ou un appui par bac, puis « Confirmer ». « Rentrer à la maison » reste possible avant. Reprises en bas |
| **P10** Fiche | Températures avec photo, bacs, scellés, signature du réceptionnaire, une signature par bac surveillé. D'après la définition enregistrée avec la livraison |

**À vérifier dans le code :**
- `fiche.js`, bloc « Validation » du PDF : `sigMedia` prend la **première** signature trouvée. Avec un bac surveillé, ce serait la mauvaise. Cherche par le code de l'action `signature`. Même contrôle dans la lettre de voiture.
- `feuille-livraison.js`, clôture : `actTexte` prend le premier bloc `texte` et écrase sa réponse avec le nom de la vue de signature. Le nom vient ici de l'étape C : garde le parcours actuel pour les autres activités.
- Les actions `texte` sont écartées de l'affichage de l'étape de clôture. Choisis l'emplacement par un champ de l'action (`emplacement: "resume"`), pas par l'activité.
- Plusieurs signatures dans une même livraison : chacune a son `media_id` et passe par la file d'envoi actuelle.

## Lot 4 : bureau

- **PB1 · Bacs** : c'est l'écran `colis.js`, pas une copie. Titre et textes viennent de l'unité. Avec le module `signalements`, un troisième onglet « Signalements » ; avec des zones, les filtres par zone, « Surveillés » et « Non remis ». Encadré rouge du signalement `nouveau` le plus récent, « Traiter » ouvre PB3 ; à plusieurs, « 3 signalements à traiter ». « Ajouter un bac » demande la zone (obligatoire) et « Bac surveillé ».
- **Import** : colonnes « Zone » et « Surveillé » en plus, seulement si l'activité a des zones, et dans le modèle à télécharger. « Zone » accepte le libellé (« Froid ») ou la plage (« 2-8 », « 2–8 °C »). Zone inconnue ou vide : la ligne est montrée en erreur, jamais rangée au hasard.
- **« À ramener »** compte les bacs non remis et pas encore rendus (`rendu_le` vide). « À replanifier » ne change pas.
- **PB2 · Signalements** : « À TRAITER », puis « TRAITÉS », « Exporter les signalements ». Vide : « Aucun signalement. »
- **PB3 · Traiter** : photo, plage, détail, suivi, « SUITE DONNÉE » obligatoire pour clore, « Appeler le chauffeur » (`tel:`, caché sans numéro). Un signalement clos s'ouvre en lecture seule, avec sa suite et son auteur. Pour un scellé, pas de photo ni de plage.
- **PB4 · Paramètres** : zones (pas de 1 °C, « Ajouter une zone »), contrôles obligatoires, bacs surveillés, conservation. Contrôles serveur : bornes entre −40 et 40, `min < max`, libellé de 1 à 40 caractères sans doublon, 6 zones au plus, au moins une active. Garde l'ordre des verrous et la transaction de `protocoles.parametres.save` ; une nouvelle version seulement pour un protocole modifié. Texte du bas, mot pour mot : « Fixez ces durées avec votre pharmacien responsable. »
  - Les bornes de `Mesure::SEUIL_MIN` et `SEUIL_MAX` (−40 à 25) restent celles de la Restauration.
  - Couper « Température à chaque arrêt » ou « Scellé de chaque bac » rend l'action facultative, sans la cacher. Une valeur hors plage saisie crée toujours un signalement.
- **PB5 · Fiche** : tableau Bac / Zone / Scellé / Statut, températures, reprises, deux blocs de signature au besoin. Signalement : encadré rouge avec valeur, décision, note et suite. Même contenu dans le PDF et l'historique, par `fiche()` de chaque bloc. Les mots viennent de `tournees.activite`.
- **PB6 · En direct** : Bacs remis, Signalements, En cours, encadré « Traiter », bacs par tournée, derniers événements. `live.today` renvoie les signalements du jour en une requête groupée. Contrairement à la Restauration, l'encadré reste tant que le signalement est `nouveau`, pour tous.
- **PB7 · Téléphone du bureau** : même contenu que PB1 à PB3, cinq icônes au plus dans le Dock.
- **Statistiques** : aucun nouveau graphique. Ouvre chaque onglet : « Produits », périmés et « Écarts BL » sont absents.

## Lot 5 : fin de version

1. Retire dans `fiche.js` la variable `bl` inutilisée de la fonction d'impression (ligne 885 environ).
2. Version des assets +1, une seule fois, dans `public/index.php` et `public/sw.js`. Nouveaux fichiers dans `SHELL_ASSETS`.
3. `CHANGELOG.md` (1.7.0.3, migration 029), `docs/FORFAITS.md`, et `docs/RGPD.md` : durées, noms et signatures des réceptionnaires. Note dans `FORFAITS.md` que la durée d'affichage de l'historique dépend toujours du forfait, même si les fiches sont gardées 5 ans.
4. `php -l` et `node --check` sur chaque fichier modifié. Migration 029 deux fois sur la base de test.
5. Ouvre chaque écran modifié en 390 × 844 et 1440 × 900 et compare-le à sa maquette. Ouvre aussi une livraison Produits frais, une Colis et une Restauration.
6. Relis le code contre ces douze cas :
   - 2,0 °C et 8,0 °C passent ; 1,9 °C et 8,1 °C créent un signalement ;
   - arrêt avec des bacs froids seulement : aucune température ambiante demandée ;
   - arrêt avec un seul bac, surveillé et froid : la température du froid est demandée ;
   - signalement envoyé deux fois, ou reçu avant la livraison : un seul enregistrement ;
   - valeur corrigée de 19,4 à 9,4 puis à 5,4 : un signalement, deux corrections au suivi, bacs de nouveau à remettre ;
   - tous les bacs refusés : échec proposé, bacs « à rendre », livraison jamais signée ;
   - bac surveillé : la bonne signature au bon endroit dans la fiche et le PDF ;
   - tournée entière en mode avion, puis envoi : photos, signalements, signatures et bacs complets ;
   - plage changée ou zone renommée pendant une livraison ouverte : l'ancienne définition s'applique jusqu'à la fin ;
   - zone ajoutée par l'entreprise, puis modèle modifié dans le code : la zone reste ;
   - purge à 13 mois : bacs, fiche et signatures présents, photos effacées ; pour les Colis, purge inchangée ;
   - autre chauffeur ou autre entreprise : aucun signalement lisible, ouvert ou clos.

## Compte rendu

1. Commits par lot.
2. Tableau écran par écran (P1 à P10, PB1 à PB7) : Fait, Partiel ou Absent, avec fichier et fonction, et l'écart avec la maquette.
3. Choix que tu as faits seul.
4. Ce qui n'a pas été vérifié. N'écris jamais « OK » pour une chose non exécutée.
5. Recette pour Hamdi, 12 étapes au plus : choisir Pharmacie, importer des bacs de deux zones dont un surveillé, charger avec un scellé rompu, livrer une officine sans problème, une autre avec un bac surveillé, une troisième à 9,4 °C avec refus, déclarer un échec, terminer, rendre les bacs, clore le signalement au bureau, puis revenir à l'activité précédente.

**Arrête-toi ici.** La version 1.7.0.4 (Messagerie palettes) commence seulement après l'accord de Hamdi.
