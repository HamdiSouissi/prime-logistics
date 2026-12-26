# Prime Logistics V1.7.0.4 : « Messagerie palettes », développement et design

Dossier : `C:\laragon\www\prime-logistics-v1.1`, branche `v1.7.1`. Écrit d'après le code du commit `ac8eed5` (assets v274). Marche à suivre générale : `docs/AJOUTER-UNE-ACTIVITE.md`.
Maquettes validées par Hamdi : `docs/maquettes/v1.7.0.4-palettes/`, un `.html` par écran (M1 à M11 pour le chauffeur, MB1 à MB8 pour le bureau) et deux planches `.webp`. Les tailles, les couleurs et les textes se lisent dans le `.html`.
Fais tous les lots d'une traite, un commit par lot, puis un seul compte rendu. **N'implémente aucune autre activité.**

## 0. Règles

1. Lis `AGENTS.md`. Ne lis, n'affiche et ne modifie jamais `config/config.php`.
2. **Aucun test écrit, modifié ou lancé.** Contrôles permis : `php -l`, `node --check`, la migration 030 lancée deux fois sur `prime_logistics_test`, et l'ouverture des écrans sur `prime_logistics_maquette`.
3. **Aucun `git push`, aucune fusion dans `master`.** Aucune purge exécutée.
4. Produits frais, Dépose, Colis, Restauration et Pharmacie ne changent ni d'écran ni de comportement. Un affichage dépend d'un bloc, d'un module ou d'une donnée du registre, jamais du code `palettes` testé dans un écran.
5. Tout calcul du moteur est identique en PHP et en JavaScript, sauf l'exception écrite au bloc `reserves`.
6. Une preuve de terrain n'est jamais refusée : une valeur douteuse est ignorée et journalisée, sans réponse 4xx.
7. `textContent` pour toute donnée saisie. Requêtes préparées, filtre `entreprise_id` partout. Textes en français, heures sur 24 h, virgule décimale.
8. Noms, adresses, dates et chiffres des maquettes sont fictifs. Carte, barre de menus et Dock n'y sont que le décor.
9. Reprends les classes `lv-*`, `co-*`, `ch-*` et `ph-*`. Nouvelles classes : `pa-…`, dans `livraison.css` et `liquid-glass.css`. Pas de bibliothèque nouvelle.
10. Si une maquette contredit cette consigne, la consigne gagne. Si une maquette contredit le fonctionnement réel, garde le fonctionnement et signale-le. Doute métier : option la plus prudente, continue, note ton choix.

## Lot 0 : départ

1. `git status`. S'il y a des modifications non commitées autres que `docs/`, arrête-toi et demande.
2. Vérifie que `ac8eed5` est dans l'historique et que les assets sont en `v274` ou plus. Sinon, arrête-toi.
3. Pose l'étiquette locale `v1.7.0.3` sur `ac8eed5`, si elle n'existe pas. Ne note nulle part que la 1.7.0.3 est testée.
4. `VERSION_APPLI = '1.7.0.4'`, nouvelle entrée `[1.7.0.4]` dans `CHANGELOG.md`.

## Lot 1 : données, registre, blocs

### Migration `030_palettes.sql` (idempotente, MySQL 8 et MariaDB 11, tests `information_schema`)

Les réserves suivent le même chemin que les signalements (nouveau, en cours, clos, suite, suivi, export). Elles utilisent **la même table**, avec un type de plus :

- `signalements.type` : ajoute `'reserve'` à l'ENUM. Nouvelle colonne `motif VARCHAR(40) NULL` : le libellé du type de réserve (« Mouillée »).
- `signalements_suivi.genre` : ajoute `'signe'` et `'lettre'`.
- `arrets.attente_prevenue_le DATETIME NULL` : évite de prévenir deux fois.

Aucune colonne pour le poids maximal du camion : `profils_transport.charge_utile_kg` existe déjà et se saisit dans le profil de transport.

**Séparation :** `SignalementsRepository` (`liste`, `compteurs`, `tous`, `duJour`, `pourFiche`) filtre par famille, `reserve` ou le reste, choisie par le serveur d'après le module de l'activité. Une entreprise qui change d'activité ne doit jamais voir des réserves dans « Signalements », ni l'inverse.

### Registre (`Activites.php`)
Remplace la ligne `aVenir('palettes', …)` :

| Champ | Valeur |
|---|---|
| nom, sous | inchangés ; `nom_court` « Palettes » |
| types | `magasin` « Quai » 30 min ; `boutique` « Sans quai (hayon) » 20 min |
| enseigne, type_defaut | `false`, `magasin` |
| protocoles | `chargement_palettes`, `palettes_quai`, `palettes_sans_quai` |
| variantes, motifs_proteges | `[]` |
| motifs_bl (refus) | Abîmée, Erreur de commande, Manque de place, Refusée par le client, Autre |
| motifs_echec | `closed` Site fermé · `no_dock` Quai indisponible · `refused` Livraison refusée · `address` Adresse introuvable · `other` Autre |
| modules | `unites`, `consignes` et `reserves` à `true`, le reste à `false` |
| unite | nature `palette`, « palette », « palettes », colonne « Pal. », `genre: "f"`, `statuts` (voir plus bas) |
| inclus | Palettes scannées au chargement et au déchargement · Attente à quai mesurée, avec alerte · Réserves précises avec photo, suivies jusqu'à leur clôture · Palettes Europe et rolls : livrés, rendus et dus par client · Réserves reportées sur la lettre de voiture |
| inclus_fonctions | `preuves` quatre fois, puis `lettre_voiture` |

- `reserves` est un module nouveau, relié à `preuves` dans `ConfigurationLivraison::MODULES`, à `false` pour toutes les autres activités.
- Champ facultatif `consignes_dans_unites: true` : les supports s'affichent dans la fenêtre des palettes. La fenêtre, l'icône et le menu « Consignes » restent alors cachés. Absent ailleurs.
- **Féminin.** « Chargé », « Remis », « Aucun », « un » sont écrits au masculin dans `LIBELLES_STATUT`, `scan_unites.js`, `colis.js`, `live-direct.js` et `summary.js`. `unite.statuts` remplace les libellés : À charger, Chargée, Manquante, Livrée, Refusée, À ramener. Les phrases s'accordent avec `unite.genre`, par une seule fonction de `activite-config.js`. Pour Colis et Pharmacie, chaque texte reste mot pour mot le même.

### Code des palettes (SSCC)
Une seule règle, en JavaScript et en PHP, appliquée au scan, à la saisie, à l'ajout et à l'import, seulement pour la nature `palette` :

- Retire les espaces, le préfixe `]C1` et les parenthèses de `(00)`. Vingt chiffres qui commencent par `00` : garde les 18 derniers. Tout autre code reste tel quel.
- Affichage court : les 8 derniers chiffres, « 0018 4531 ». Si deux palettes de la liste affichée ont les mêmes, montre le code entier. Fiche du bureau, PDF et exports : code entier.
- « Saisir le code » accepte les 8 derniers chiffres s'ils désignent une seule palette de la tournée.
- **Import Excel :** un nombre de plus de 15 chiffres a déjà perdu ses derniers chiffres dans Excel. Une cellule numérique de cette longueur met la ligne en erreur : « Code illisible : mettez la colonne au format Texte ». Le modèle à télécharger a sa colonne « Code » au format Texte. Colonne « Poids (kg) » acceptée, virgule ou point.

### Protocoles (`Definitions/Palettes.php`)
`presentation: "cartes"`, étapes en `presentation: "blocs"`, avec `aide` et `libelle_validation`. Relie le fichier à `Protocoles::defaut()`.

`chargement_palettes`, étape `CH` : `palettes` (`scan_unites`, mode `chargement`, obligatoire) · `photo_arrimage` (`photo`, obligatoire).

`palettes_quai` et `palettes_sans_quai` :

| Étape | Règle | Actions |
|---|---|---|
| A · « À quai » ou « Accès » | ouverture | voir ci-dessous ; validation « Commencer le déchargement » |
| B · Palettes | sequence | `palettes` (`scan_unites`, mode `remise`, obligatoire) · `reserves` (bloc `reserves`) |
| C · Supports | sequence | `supports` (`compteur_liste`, obligatoire) |
| D · Fin | cloture | `reception` (`texte`, « Nom et fonction », obligatoire) · `resume` (`tableaux: ["unites", "reserves", "consignes"]`, noms déjà lus par `resume.js`, plus `reserves`) · `signature`, obligatoire |

Étape A de `palettes_quai` :
- `acces` (`choix`, obligatoire, `emplacement: "lien"`), options `quai` et `sans_quai`. La réponse `quai` est écrite à l'ouverture de l'étape, sinon les conditions `si` ne s'appliquent pas. Le lien « Pas de quai ici » passe à `sans_quai`, « Il y a un quai » revient, avec la confirmation déjà présente dans `choisirOption`. Cette fonction n'efface aujourd'hui que les photos et les textes : elle doit aussi effacer le numéro de quai et le moyen de déchargement devenus sans objet.
- `attente` (bloc `attente`).
- `quai` (bloc `quai`, obligatoire), si `acces = quai`.
- `dechargement` (`choix` obligatoire : Hayon du camion, Transpalette du client, Chariot élévateur du client), `photo_depose` (`photo` obligatoire, « Emplacement de dépose »), `precision` (`texte` facultatif), si `acces = sans_quai`.

Étape A de `palettes_sans_quai` : `attente` (`affiche: false`), `dechargement`, `photo_depose`, `precision`, sans condition.

**Attention :** `carteModeRemise` et `fiche` du bloc `choix` prennent le premier `choix` trouvé pour un mode de remise. `acces` et `dechargement` ne doivent pas y passer : écarte-les par un champ de l'action, pas par leur code.

### Trois blocs nouveaux
Un fichier dans `livraison/blocs/` (enregistré dans `blocs/index.js` et `SHELL_ASSETS`) et une classe PHP (`Registre.php`, `CLASSES` et `TYPES`).

| Bloc | Réponse | Satisfait quand |
|---|---|---|
| `attente` | `{ debut_le }` | toujours |
| `quai` | `{ numero, le }` | `numero` rempli, 1 à 10 caractères, lettres permises (« 14B ») |
| `reserves` | `{ palettes: { <id>: { id, code, type, libelle, description, media_id, le } } }` | chaque réserve a un type, une description, et sa photo si `photo_obligatoire` |

**`attente`** : action avec `alerte_min: 45` et `sur_fiche: true`.
- Attente = début du déchargement moins arrivée sur le site (`arrets.arrivee_reelle`, sinon `ouverte_le`). Elle comprend le temps passé à quai avant le déchargement : arrivé 09:12, début 09:44, attente 32 min.
- `debut_le` s'écrit à la première validation de l'étape A et ne change plus, même si l'étape est corrigée ensuite.
- Le compteur de M3 avance chaque minute, se recale au retour au premier plan, et s'arrête à la fermeture de la feuille.

**`quai`** : `le` est l'heure de la première saisie du numéro ; corriger le numéro ne la change pas.

**`reserves`** : action avec `photo_obligatoire`, `description_precise` et `types` (`[{ code, libelle, actif }]` : manquant, abimee, mouillee, film_ouvert, autre).
- Une réserve par palette, retrouvée par identifiant **puis par code**, comme `bacSaisi` : l'identifiant du téléphone peut différer de celui du serveur.
- La palette garde le statut `livre` ; « Avec réserve » est un affichage. La refuser, ou la remettre sans réserve, supprime la réserve et sa photo locale.
- **Palette entière absente :** « Manquante » dans la feuille de la palette. Statut `manquant`, réserve de type Manquant, description obligatoire, photo non demandée. Elle ne compte pas comme livrée. **`UnitesRepository::appliquerTerrain` ignore aujourd'hui le passage de `livre` à `manquant`** (un statut final ne recule pas) : accepte-le seulement pour une livraison encore en cours, au même arrêt, comme `$retabli`. Sinon, une palette corrigée de « Livrée » à « Manquante » resterait livrée sur le serveur.
- **Réserve trop vague (M7), sur le téléphone, si `description_precise` :** en minuscules et sans accents, retire « sous reserve(s) », « de deballage », « de controle », « de verification », « d'usage ». Il doit rester au moins 3 mots et 12 caractères. « Sous réserve de déballage » est refusé, « 2 cartons mouillés, sous réserve de déballage » est accepté.
- **Exception à la règle 5 :** le serveur exige seulement une description non vide et journalise une formule vague. Un écart de calcul ne doit jamais bloquer une livraison déjà signée.

### Bloc `compteur_liste`, étendu
Articles de départ : `europe` « Europe 80 × 120 » actif, `perdue` « Perdues » actif avec `sans_retour: true`, `roll` « Rolls » actif, `demi` « Demi-palettes » inactif.

- `sans_retour` : une seule colonne « Livrées », « Sans retour », aucune ligne dans `consignes_mouvements`, donc jamais due. Dans les tableaux, rendues et dues affichent « – ».
- **`CompteurListe::fusionner` reconstruit chaque article avec trois champs et perdrait `sans_retour`.** Garde ce champ. Un article `sans_retour` n'apparaît pas dans les réglages et n'est jamais retiré par un enregistrement.
- Libellés par des champs de l'action (« Livrées », « Rendues », « Dues par le client »). Sans eux, la Restauration reste mot pour mot identique.
- « Bon d'échange » (M8) : « 4 livrées, 3 rendues, 1 due de plus », calculé sur les articles avec retour. Solde inconnu hors ligne : n'affiche pas les « dues », jamais 0.
- L'option « Aucun » déjà présente satisfait l'étape.

### Unités
- `unites.tournee` renvoie aussi `charge_utile_kg` du chauffeur (ou `null`), gardé avec la copie locale des palettes.
- `livraison.fiche` renvoie `poids_g` pour chaque unité.

## Lot 2 : réserves, attente, lettre de voiture

### Création des réserves
Pas de file d'envoi à part. Une réserve peut changer jusqu'à la signature, donc `livraison.verrouiller` la crée dans sa transaction, comme les consignes, à partir de la réponse du bloc :

- une ligne `signalements` par réserve : `id` = celui du téléphone, `type = 'reserve'`, `moment = 'livraison'`, `motif` = libellé, `note` = description, `bacs` = code de la palette, `media_id`, `releve_le` = heure de la réserve, noms copiés comme aujourd'hui ;
- suivi : « signale » à l'heure de la réserve, puis « signe » à l'heure de la signature ;
- second envoi : rien n'est créé en double ; identifiant pris par une autre entreprise : ignoré et journalisé.

Notification aux admins et dispatchers, avec la fonction des signalements : « Réserve · mouillée », client, chauffeur. Une seule par livraison, avec le nombre s'il y en a plusieurs. Après la signature, aucune réserve ne s'ajoute.

`signalements.liste`, `ouvrir`, `clore` et `export` servent aussi aux réserves. L'export a ses propres colonnes : date, type, palette, client, tournée, chauffeur, description, signée par, statut, suite, clos le, clos par.

### Attente : prévenir le bureau
- `live.today` renvoie par arrêt `quai` et `debut_dechargement`, et une fois `attente_alerte_min`, en requête groupée.
- **Son ETag ne change pas pendant que le chauffeur attend : le serveur répond 304.** L'écran calcule donc les minutes lui-même et se met à jour chaque minute sans nouvelle réponse.
- Un arrêt attend s'il est arrivé, sans début de déchargement, ni fini ni en échec, dans une tournée en cours.
- Notification : aucune tâche planifiée n'existe à la minute. Vérifie le seuil à la réception de `tours.position`, `livraison.enregistrer` et `live.today`. `UPDATE arrets SET attente_prevenue_le = NOW() WHERE … AND attente_prevenue_le IS NULL` : n'envoie que si une ligne a changé. Cette vérification ne fait jamais échouer l'appel qui la porte.

### Lettre de voiture
- Pour la nature `palette` : « 6 palettes » au lieu de « 6 colis », colonne « Pal. » au récapitulatif, nature « Palettes » si elle est vide. Aujourd'hui `$avecColis` écrit toujours « colis ». Les autres activités gardent leur texte.
- **Case 7, « Réserves à la livraison »** : type, code et description de chaque réserve signée. Dans l'état récapitulatif, la colonne « Rés. » montre leur nombre.
- Les réserves se lisent au moment du PDF, par `livraisonsDe`, comme la signature. Elles n'entrent ni dans `donnees`, ni dans l'empreinte : le numéro de la lettre ne change pas.
- Aucune réserve n'est coupée. La case de 24 mm s'agrandit ; si la page ne suffit pas, page « Réserves (suite) ». Sans réserve, la case garde ses deux lignes vides.
- Suivi « Ajoutée à la lettre de voiture » : écrit à la signature si une lettre valide existe, sinon à la création de la lettre. Une seule fois.

### Conservation
Pas de `conservation_longue`. Les réserves closes suivent la règle actuelle des signalements. La photo d'une réserve pas encore close n'est jamais effacée : `purge-medias.php` le fait déjà par `media_id`, vérifie-le à la lecture.

## Lot 3 : téléphone du chauffeur

Tout fonctionne sans réseau.

| Écran | À faire |
|---|---|
| **M1** Chargement | Nombre et poids chargés, « sur 12 500 kg » si la charge utile est connue. Palettes sans poids : « 2 palettes sans poids ». Au-dessus du maximum : poids en rouge et confirmation avant de valider, sans bloquer. « PALETTES PAR ARRÊT », du dernier au premier. « ARRIMAGE » : photo dans la page. « Valider · 6 palettes, 1 photo » |
| **M2** Scan | Feuille de scan en série actuelle : « Chargée · 610 kg », arrêt, code court |
| **M3** Mise à quai | Attente, numéro de quai, « Arrivé sur le site », « À quai », lien « Pas de quai ici » |
| **M4** Sans quai | Trois moyens, photo de l'emplacement, précision. Même contenu après « Pas de quai ici » |
| **M5** Déchargement | Scan = « Livrée ». Poids déchargé en tête. Un appui ouvre : Livrée, Livrée avec réserve, Refusée, Manquante, À ramener. « Avec réserve » en orange, avec le type et le début de la description. « 1 palette à traiter » |
| **M6, M7** Réserve | Type, description, photo. Le message rouge apparaît à la sortie du champ et disparaît dès que le texte convient. Croix : rien n'est enregistré, la photo prise est supprimée |
| **M8** Supports | Bloc `compteur_liste` avec les soldes avant et après |
| **M9** Résumé | Palettes, poids, attente, réserves avec leur nombre de photos, supports, commentaire. « Aucune réserve ne peut être ajoutée après la signature. » |
| **M10** Fin de tournée | Palettes, Réserves, Attente à quai. « À décharger au dépôt » : supports rendus (sans les perdues), palettes refusées, à ramener ou d'un arrêt en échec. `afficherRetours` et `afficherDecharge` concernent toutes deux cette activité : un seul encadré, sans doublon |
| **M11** Fiche | Quai, attente si `sur_fiche`, réserves avec photo, « Voir les 6 palettes », supports, signature. D'après la définition enregistrée avec la livraison |

Tous les refus : échec proposé, comme pour les colis. Un point « Sans quai » n'affiche jamais de numéro de quai.

## Lot 4 : bureau

- **MB1 · Palettes** : c'est l'écran `colis.js`, pas une copie. Onglets « Aujourd'hui », « Réserves », « Supports ». Chiffres : Attendues, Livrées, Réserves, Refusées. Encadré orange de l'attente la plus longue au-dessus du seuil, « Appeler » (`tel:`, caché sans numéro) ; à plusieurs : « 3 chauffeurs attendent ». Recherche par code entier, code court ou client.
- **« À replanifier » n'a plus d'onglet dans la maquette mais ne doit pas disparaître** : ligne « 2 palettes à replanifier · Voir » sous les chiffres, seulement s'il y en a.
- **MB2 · Réserves** : « À TRAITER », « TRAITÉES », « Exporter les réserves ». Statuts « Nouvelle », « En cours », « Close ». Vide : « Aucune réserve. »
- **MB3 · Traiter** : photo, client et quai, type, description, chauffeur, « Signée par », suivi, « SUITE DONNÉE » obligatoire pour clore, « Lettre de voiture » (cachée sans lettre). Texte d'information de la maquette, mot pour mot. Une réserve close s'ouvre en lecture seule, avec sa suite et son auteur.
- **MB4 · Supports** : données de `consignes.soldes`, relance après 30 jours, détail et correction existants, export Excel. « Voir » filtre les clients à relancer.
- **MB5 · Paramètres** : seuil d'attente (15 à 180 min, pas de 5), attente sur la fiche et le PDF, supports suivis, types de réserve (1 à 12, « Autre » toujours présent), quatre contrôles obligatoires. Un type déjà utilisé garde son code. `protocoles.parametres.save` garde l'ordre des verrous et sa transaction ; nouvelle version seulement pour un protocole modifié. **`Protocoles::reporterObligatoires` doit reporter ces réglages** (`alerte_min`, `sur_fiche`, `types`, `photo_obligatoire`, `description_precise`), sinon la prochaine mise à jour du modèle les efface.
- « Description précise » coupée : la description reste obligatoire, sans contrôle de formule vague.
- **MB6 · Fiche et PDF** : réserve et photo, heures (arrivé, à quai, début, signature), palettes avec code entier, poids et statut, supports, « Lettre de voiture », « Exporter en PDF ». La ligne « À quai » manque pour un arrêt sans quai.
- **MB7 · En direct** : Palettes livrées, Réserves, Attente du jour (attentes finies et en cours), encadré d'attente, « En attente » sur la tournée. Événements : arrivées et livraisons avec leur nombre de réserves. `contenuFenetreColis` montre « Signalements » : garde ce cas pour la Pharmacie.
- **MB8 · Téléphone du bureau** : même contenu, cinq icônes au plus dans le Dock.
- **Statistiques** : aucun nouveau graphique. Ouvre chaque onglet : « Produits », périmés et « Écarts BL » sont absents.
- **Profil de transport** : la charge utile se saisit déjà dans `ui/profil-transport.js`. Vérifie seulement que le bureau peut la remplir pour chaque chauffeur.

## Lot 5 : fin de version

1. Assets +1, une seule fois, dans `public/index.php` et `public/sw.js`. Nouveaux fichiers dans `SHELL_ASSETS`.
2. `CHANGELOG.md` (1.7.0.4, migration 030), `docs/FORFAITS.md`, `docs/RGPD.md` (photos de réserves, nom et fonction du signataire).
3. `php -l` et `node --check` sur chaque fichier modifié. Migration 030 deux fois sur `prime_logistics_test`.
4. Ouvre chaque écran modifié en 390 × 844 et 1440 × 900 et compare-le à sa maquette. Mène une livraison Colis, une Restauration et une Pharmacie jusqu'à la signature.
5. Relis le code contre ces treize cas :
   - étiquette `(00)` + 18 chiffres au scan, 18 chiffres à l'import : la même palette ;
   - code Excel numérique de 18 chiffres : ligne en erreur, jamais importé faux ;
   - arrivé 09:12, quai 09:38, début 09:44 : attente 32 min, inchangée après une correction de l'étape A ;
   - attente de 45 min, bureau ouvert et réponse 304 : l'encadré apparaît quand même, une seule notification ;
   - « Pas de quai ici », puis retour au quai : aucune réponse ni photo de l'autre choix ne reste ;
   - « Sous réserve de déballage » : refusé au téléphone ; reçu quand même par le serveur : livraison verrouillée ;
   - réserve notée, puis palette refusée : la réserve et sa photo disparaissent, une seule trace du refus ;
   - palette « Livrée », envoyée, puis corrigée « Manquante » avant la signature : manquante aussi sur le serveur ;
   - livraison avec deux réserves envoyée deux fois : deux réserves, une notification ;
   - 4 Europe livrées, 3 rendues, 2 perdues, solde 12 : 13 dues, aucune perdue due ;
   - réserve signée après l'édition de la lettre : elle apparaît dans la case 7, même numéro ;
   - paramètres enregistrés : « Perdues » est toujours là ; modèle modifié dans le code : les réglages restent ;
   - activité changée de Palettes à Pharmacie : aucune réserve dans « Signalements » ; autre entreprise : rien de lisible.

## Compte rendu

1. Commits par lot.
2. Tableau écran par écran (M1 à M11, MB1 à MB8) : Fait, Partiel ou Absent, avec fichier et fonction, et l'écart avec la maquette.
3. Choix que tu as faits seul.
4. Ce qui n'a pas été vérifié. N'écris jamais « OK » pour une chose non exécutée.
5. Recette pour Hamdi, 12 étapes au plus : choisir Palettes, saisir la charge utile, importer des palettes, charger avec la photo d'arrimage, livrer à quai avec une réserve, livrer sans quai, refuser une palette, compter les supports, terminer, ouvrir la lettre de voiture, clore la réserve au bureau, puis revenir à l'activité précédente.

**Arrête-toi ici.** La version 1.7.0.5 (Collecte & enlèvement) commence seulement après l'accord de Hamdi.
