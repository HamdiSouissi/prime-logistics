# V1.7.0.1 : adapter le design des écrans Colis aux maquettes validées

Maquettes validées par Hamdi le 24/12/2026. Branche `v1.7.1`, après le commit `23f39d3` (assets `v262`).

**Référence des valeurs :** `docs/maquettes/v1.7.0.1-colis/`. Un fichier `.html` par écran (texte lisible, avec toutes les tailles, couleurs et textes) et deux images d’ensemble : `planche-chauffeur.webp` (C1 à C12) et `planche-bureau.webp` (B1 à B8, puis B10). Si tu ne lis pas les images, le `.html` suffit. Le numéro de l'écran (C1, B1…) est au début du nom du fichier.

## 0. Règles

1. **C'est un travail d'habillage.** Le moteur de protocole, les statuts, l'API, la file d'envoi, le mode hors ligne et le verrouillage ne changent pas. Seules données ajoutées côté serveur : celles de la section « Données à ajouter côté serveur » (lot 3).
2. **Rien ne disparaît.** Si un écran affiche aujourd'hui une information absente de la maquette (colis d'un autre camion, colis manquant barré, aide, commentaire, signature, état hors ligne, erreur, liste vide), garde-la dans le même style, sous les éléments dessinés.
3. **Uniquement l'activité Colis.** Produits frais et Dépose gardent exactement leurs écrans. Pour une fonction partagée (`chargement.js`, `feuille-livraison.js`, `fiche.js`, `summary.js`, `live-direct.js`, `importreview.js`, `scan.js`), conditionne le nouvel affichage à la présence de colis (`avecColis`, `estColis`, `review.avecColis`, `utilise('unites')`). Exceptions voulues : l'écran « Type d'activité » (B5) et ses deux alertes (B8, B10).
4. Noms, adresses, dates et chiffres des maquettes sont fictifs. Ne les copie pas dans le code. La carte, la barre de menus et le reste du Dock ne sont là que pour le décor : ne les modifie pas, sauf ce qui est demandé ici.
5. Garde les polices de l'application. Pas de bibliothèque nouvelle, pas d'émoji, icônes SVG en ligne.
6. Styles dans `livraison.css` (téléphone et feuilles) et `liquid-glass.css` (bureau), avec des classes `co-…`. Évite les styles écrits dans le JS. Ne change pas les règles `.lv-…` partagées : ajoute une classe.
7. Zones tactiles : 44 px au moins sur téléphone. Garde focus visible, `aria-label`, `aria-expanded`, `role="status"` et `prefers-reduced-motion`.
8. **N'écris, ne modifie et ne lance aucun test.** La phase de tests viendra à la version 1.7.1.
9. Aucun `git push`, aucune fusion. Ne lis, n'affiche et ne modifie jamais `config/config.php`. Base de test uniquement.
10. Garde les corrections du commit `23f39d3` : `unitesDeLArret()` pour les colis d'un arrêt à la livraison, `colisConcerne()` pour ceux qui comptent, `unitesDuPoint()` au chargement.
11. Un commit par lot. Si une maquette contredit le fonctionnement réel, garde le fonctionnement et signale-le dans le compte rendu.

## 1. Éléments communs

| Élément | Valeurs |
|---|---|
| Carte | fond `rgba(255,255,255,.62)`, rayon 14 px |
| Ligne | hauteur min. 48 px (56 px avec sous-titre, 62 px au bureau), marge intérieure 6 × 12 px, séparateur 0,5 px `rgba(0,0,0,.1)` |
| Titre de ligne | 15 px, graisse 600 ; sous-titre 13 px `#545458` |
| Code de colis | police à chasse fixe, 13 à 14 px, graisse 600 |
| Titre de section | 12 px, graisse 600, `#545458`, à gauche ; précision à droite (« Obligatoire », « 1 remis sur 3 ») |
| Étiquette | 22 px de haut, rayon 11 px, 12 px, graisse 600 |
| Bouton principal | téléphone 48 px, bureau 40 px, fond `rgba(10,10,10,.9)`, texte blanc |
| Bouton secondaire | même taille, fond blanc à 75 %, contour intérieur 0,5 px |
| Bouton inactif | fond `rgba(120,120,128,.22)`, texte `#545458` |
| Encadré d'attention | fond `#FFF3DC`, rayon 14 px, titre noir, sous-titre `#5C3A00` |
| Choix sélectionné | rond noir 24 px avec coche blanche ; sinon rond vide, contour 1,5 px |
| Bascule à deux ou trois choix | fond `rgba(120,120,128,.18)`, marge 3 px ; choix actif blanc avec légère ombre |

**Couleurs des étiquettes de statut**, partout les mêmes : Chargé au téléphone et Remis en vert (`#E6F4EA` / `#1E6B32`) ; À charger, À remettre et, au bureau, Chargé en gris ; À ramener en orange (`#FFF0D6` / `#7A4A00`) ; Refusé, Abîmé et Manquant en rouge (`#FFE4E4` / `#A4262C`). « Manquant » passe donc d'orange à rouge dans `LIBELLES_STATUT`.

**Icône Colis du Dock** (`.ic--colis`) : dégradé carton `#E0B07A` vers `#A86B2D` à la place du bleu, qui se confond avec Planning. Même dessin de boîte.

## 2. Lot 1 : téléphone du chauffeur, chargement et scan

### C1 · Chargement (`livraison/chargement.js`)
Pour Colis, remplace l'accordéon « Colis à charger » / « Photos » par une seule vue :
1. Carte de progression : nombre chargé en 30 px gras, puis « sur 30 colis chargés » en 17 px gris ; barre de 8 px, fond gris, remplie en vert `#248A3D` selon la part chargée ; dessous, deux boutons côte à côte : « Scanner les colis » (noir, prend la place libre) et « Photo » (blanc, icône appareil photo).
2. « Photo » ouvre une feuille avec les deux tuiles de photos facultatives actuelles (Colis chargés, Plaque d'immatriculation). Quand des photos sont prises, le bouton affiche leur nombre : « Photo · 1 ». Si une photo est rendue obligatoire dans les Paramètres de livraison, elle compte dans le blocage de la validation, comme aujourd'hui.
3. Titre « COLIS PAR ARRÊT », et à droite « Dernier arrêt au fond du camion ».
4. Une carte avec les arrêts, du dernier au premier. Rond de 28 px avec le numéro, noir, ou vert `#248A3D` si l'arrêt est complet. À droite, l'étiquette « 2 sur 3 » : verte si complet, orange si commencé, grise si rien n'est chargé. Un appui déplie les colis en retrait de 50 px : code, contenu et poids, statut.
5. Pied : lien « Marquer les 12 restants manquants », puis le bouton. Tant qu'il reste des colis : « Valider · 12 colis à pointer », inactif. Ensuite : « Valider le chargement », noir.
6. Le bandeau au cadenas devient une ligne de texte de 13 px sous la carte de progression : « Validez le chargement pour débloquer la navigation. »

### C2 à C5 · Scanner (`ouvrirScannerSerie` dans `scan.js`)
- Titre à gauche, compteur noir de 28 px à droite, croix.
- Ordre : caméra, résultat, bouton, liens « Saisir le code » et « Photo du code » tout en bas.
- Résultat : pastille de 36 px, puis trois lignes : état (16 px gras, coloré, **sans majuscules forcées**), détail (15 px, graisse 600), code.
- Contour de la caméra et du viseur : vert `#34C759` si accepté, orange `#FF9500` si alerte, rouge `#FF3B30` si refusé. Aujourd'hui l'alerte est entourée de rouge : ajoute `is-warn` à la caméra.
- Pastille : coche, « ! » pour déjà chargé ou déjà remis, « ? » pour colis inconnu, croix pour un refus.

| Cas | État | Détail | Boutons |
|---|---|---|---|
| C2 accepté | Chargé (ou Remis) | Arrêt 12 · nom | Terminé |
| C3 déjà lu | Déjà chargé (ou Déjà remis) | Arrêt 12 · nom | Terminé |
| Chargement, colis d'une autre tournée | Pas dans votre tournée | aucun | Scanner un autre colis |
| C4 remise, autre arrêt | Pas pour cet arrêt | Arrêt 9 · nom | Scanner un autre colis |
| C5 remise, inconnu | Colis inconnu | Absent de votre liste du jour | Rescanner, Ajouter à cet arrêt |

Titre « Scanner les colis » au chargement, « Remettre les colis » à la livraison. Quand un résultat a ses propres boutons, « Terminé » est masqué ; la croix ferme toujours.

## 3. Lot 2 : téléphone du chauffeur, livraison

### En-tête et étapes (C6 à C10)
Numéro d'arrêt dans un rond noir de 40 px, nom en 20 px gras, adresse en 13 px, pastille bleue « 3 colis » (30 px, fond `#DCEBFF`, texte `#0A4A9E`, icône boîte). En B, la pastille compte les colis remis ; en A et C, tous les colis de l'arrêt. Trois cases A Colis, B Remise, C Fin de 50 px : noire si active, verte avec coche si validée, pâle si verrouillée.

### C6 · A Colis (`blocColis`)
Bouton « Scanner un colis », section « COLIS DE L'ARRÊT » avec « 1 remis sur 3 », lignes avec code, contenu et poids, étiquette et chevron. Dessous, si le champ `informations` du point n'est pas vide : encadré `#FFF6E5` avec icône d'attention, le texte en gras et « Consigne du destinataire ». Pied : « Échec » (blanc, texte rouge) et « 2 colis à traiter », inactif ; puis « Valider l'étape », noir. Garde « Aucun colis remis · déclarer un échec ».

### C7 · Statut d'un colis (`ouvrirFeuilleColis`)
Feuille qui part du bas, haute selon son contenu. Quatre choix avec rond : Remis, Refusé (« Par le destinataire »), Abîmé, À ramener (« Pas remis aujourd'hui »). Pour Refusé et Abîmé : « MOTIF DU REFUS » ou « MOTIF », mention « Obligatoire », pastilles de 44 px. Champ « NOTE · FACULTATIF », obligatoire seulement pour le motif « Autre ».
**Changement de comportement :** un appui sélectionne sans enregistrer. « Enregistrer », en pied, applique le choix ; il reste inactif sans statut, sans motif requis, ou sans note pour « Autre ». La croix ferme sans rien changer.

### C8 et C9 · B Remise (`construireEtapeBlocs`)
- Titre « À QUI REMETTEZ-VOUS ? », puis les modes en lignes de 49 px avec rond à droite. La liste vient toujours du protocole : trois modes pour un Professionnel, six pour un Particulier.
- Le mode choisi passe en gras. S'il demande une signature, ajoute « Nom et signature demandés ».
- Champ de précision, selon le mode : « NOM DU VOISIN ET ÉTAGE », « NOM DU POINT RELAIS » ou « ENDROIT EXACT », avec « Obligatoire » à droite. Sinon, le libellé du protocole.
- Photo obligatoire : section « PHOTO DU DÉPÔT », « Obligatoire ». Photo prise : 150 px de haut, « Prise à 08:14 » en bas à gauche, « Reprendre » en bas à droite. Pas encore prise : même zone, contour en pointillés, « Prendre la photo ».
- Photo facultative : bouton de 48 px en pointillés, « Ajouter une photo · facultatif ».
- Pied : « Échec » et « Valider la remise ».

### C10 · C Fin
Carte du mode choisi : icône dans un carré noir de 44 px, nom du mode en 17 px gras, « Photo à 08:14 · sans signature » ou la précision saisie, et « Modifier », qui ramène à l'étape B. Puis le tableau des colis, avec une ligne verte « Total remis · 2 sur 3 ». Commentaire facultatif actuel. Ligne avec cadenas : « Une fois terminée, la livraison ne peut plus être modifiée. » Bouton « Terminer la livraison », ou « Passer à la signature » si le mode l'exige. L'écran de signature ne change pas.

### C11 · Fin de tournée (`summary.js`)
En haut : Colis remis « 25 sur 30 », Arrêts faits « 12 sur 14 », Temps total. Puis un encadré `#FFF3DC` : icône boîte, « 5 colis à ramener », « Déposez-les au dépôt en rentrant », et une ligne par destinataire et par statut : nom, codes et motif, étiquette (« 2 à ramener », « Refusé », « Abîmé »). Sur ce fond, l'étiquette orange devient `#FFDFA6` / `#6B3F00`. Sans colis à ramener, pas d'encadré. La carte « Rentrer à la maison » garde son fonctionnement et ses boutons.

### C12 · Fiche de livraison (`fiche.js`)
En-tête comme C6, avec la date et les heures à la place de l'adresse. Deux chiffres : Colis remis « 2 sur 3 » et À ramener. Section REMISE : photo, mode, « Déposé sans signature » ou nom et signature, « position enregistrée » seulement si la photo a des coordonnées. Section COLIS avec le motif sous le code.

## 4. Lot 3 : bureau, écran Colis et import

### Données à ajouter côté serveur
`unites.liste` renvoie aussi `lat` et `lng` du point (table `lieux`, même jointure, même filtre d'entreprise). Aucune migration.

### B1 · Colis du jour (`screens/colis.js`)
1. Barre de titre : « Colis », nombre du jour dans une étiquette grise, pastilles de fenêtre. **Rien d'autre.**
2. Bascule « Aujourd'hui · 42 » / « À replanifier · 5 ». Pour un autre jour, le premier choix affiche la date courte, par exemple « 26 déc. · 42 ».
3. Une ligne : date avec flèches jour précédent et suivant (un appui sur la date ouvre le calendrier du système), « Importer », « Ajouter ».
4. Une carte à quatre chiffres séparés par un trait : Attendus, Remis (vert), À ramener (`#8A4B00`), Manquants (rouge). 18 px gras.
5. S'il reste des points sans tournée, aujourd'hui ou plus tard : encadré « 4 points sans tournée », « 6 colis à répartir, cerclés sur la carte », bouton « Créer les tournées ».
6. Recherche, puis six filtres sur une seule ligne : Tous, À charger, Chargés, Remis, Retours, Manquants. « Retours » garde le filtre actuel « À ramener ».
7. Ligne : nom en gras ; dessous, code et adresse ; à droite, statut puis pastille de couleur et nom de la tournée, ou « Sans tournée » en `#8A4B00`. Le nom du chauffeur passe dans l'infobulle.
8. Carte : cercle blanc de 22 px, contour orange `#B25E00` de 4 px, sur chaque point sans tournée. Utilise la couche de carte existante du bureau et retire les cercles en quittant l'écran.

### B2 · À replanifier (deuxième choix de la bascule)
Phrase « Colis non remis les jours passés. Choisissez-les, puis une nouvelle date. » Groupes par date, du plus récent au plus ancien. Case de 22 px, nom, code et motif, statut. Toute la ligne est cliquable. En bas : « Les colis refusés ou abîmés ne sont pas proposés ici. » Pied fixe : « Livrer le » avec la date, et « Replanifier 3 colis », inactif sans sélection. Liste vide : « Aucun colis à replanifier. »

### B3 · Ajouter un colis (`ouvrirFeuilleAjout`)
Au bureau, fenêtre centrée de 460 px. Libellés visibles au-dessus de chaque champ :
- Code du colis : champ, bouton noir de scan, « Générer ».
- Destinataire : bascule « Point existant » / « Nouveau point ». Point existant : champ de recherche avec résultats (nom et adresse) à la place du menu déroulant, 8 résultats au plus, utilisable au clavier. Nouveau point : Nom, Adresse, « Adresse trouvée » en vert après vérification, bascule Particulier / Professionnel.
- Contenu (facultatif) et Poids en kg, côte à côte.
- Pied : « Annuler » et « Ajouter pour jeudi 24 déc. ». En modification : titre « Modifier le colis », boutons « Supprimer » et « Enregistrer ».
- Les erreurs s'affichent sous le champ concerné.

### B4 · Import des colis (`importreview.js`, seulement si `review.avecColis`)
Une seule vue après l'analyse : fichier (« 42 colis · 35 destinataires », « Changer »), **date de livraison** en évidence avec contour noir, bascule Tous / Trouvés / À vérifier, puis la liste, lignes à vérifier en premier sur fond `#FFF7E8` avec leur problème en brun. Un appui sur une ligne à vérifier ouvre la correction actuelle. Nombre de colis à droite, étiquette bleue. Pied : « Annuler » et « Ajouter 39 colis », qui compte seulement les colis dont l'adresse est trouvée et lance l'ajout actuel. S'il reste des lignes à vérifier, demande d'abord : « 3 colis ne seront pas ajoutés. Continuer ? ». Garde « Télécharger le modèle Excel » et la relance des adresses. L'import de points sans colis ne change pas.

### B9 · Colis sur le téléphone du bureau
Même contenu que B1 et B2. « Importer » et « Ajouter » deviennent deux boutons ronds de 44 px avec `aria-label`. « Créer les tournées » passe sous le texte, sur toute la largeur. Les filtres défilent horizontalement, sans barre visible.

## 5. Lot 4 : bureau, suivi, fiche et activité

### B7 · En direct (`live-direct.js`)
Avec l'activité Colis : trois chiffres (Colis remis « 18/36 », À ramener, En cours). Carte par tournée : pastille de couleur, chauffeur, état (« À l'heure » vert, « Retard 12 min » orange), arrêt en cours (« Chez … » s'il est arrivé, « Vers … » sinon), barre de 7 px à la couleur de la tournée selon les colis remis, « 8/13 colis » et « 6 sur 12 arrêts ». Garde l'état en pause, terminée, hors ligne et l'envoi des photos. Section « DERNIERS ÉVÉNEMENTS » : cinq arrêts finis au plus, du plus récent au plus ancien (heure, chauffeur, point, résultat), **calculés avec la réponse `live.today` déjà reçue**, sans appel ni table en plus.

### B6 · Fiche de livraison
Pour les colis : fenêtre de 760 px. En-tête : numéro à la couleur de la tournée, nom, adresse et type, puis tournée, chauffeur, date et heures à droite. À gauche (300 px) : photo et mode de remise. À droite : Colis remis, À ramener, Sur place, puis un tableau Colis / Contenu / Statut avec le motif sous le statut. Pied : « Lettre de voiture » et « Exporter en PDF ». S'il y a une signature ou d'autres photos, place-les sous la photo principale. Le PDF ne change pas.

### B5 · Type d'activité (`screens/activite.js`)
Lignes de 56 px, icône de 34 px, rond noir coché pour l'activité choisie. « Dépose avec bon de livraison » reste un **choix à part entière**, en dernière ligne, visible seulement si `depose_disponible` vaut vrai (la maquette montre ce cas). « INCLUS AVEC COLIS » reprend la liste du serveur, en entier. La section « PROTOCOLE PAR TYPE DE POINT » disparaît : son contenu passe en sous-titre de « Paramètres de livraison », par exemple « Professionnel et Particulier · 3 étapes chacun ». Garde le cadenas et le nom du forfait pour une activité non autorisée.
Quand « Dépose » est cochée (`deposeActive`) : « INCLUS AVEC DÉPOSE » reprend `INCLUS_DEPOSE`, et la ligne « Paramètres de livraison » reste masquée. À sa place, une ligne non cliquable « Déroulé », avec le nom et le nombre d'étapes du protocole reçu, par exemple « Dépose · 3 étapes ».

### B8 et B10 · Alertes
B8, avant tout changement : texte et boutons actuels, dans une fenêtre de 420 px. B10, si le serveur répond `TOURNEES_EN_COURS` : à la place de la notification, une alerte « Des tournées sont en cours », « L'activité pourra être changée une fois toutes les tournées terminées. », boutons « Fermer » et « Voir En direct ». Le refus du serveur ne change pas.

## 6. Fin

- Version des assets : `v263` dans `public/index.php` et `public/sw.js`. Tout nouveau fichier entre dans la liste hors ligne de `sw.js`.
- `CHANGELOG.md`, entrée 1.7.0.1 : ajoute « Design Colis ».
- Ouvre chaque écran modifié en 390 × 844 et 1440 × 900 avec l'activité Colis, et compare-le à sa maquette. Ouvre ensuite le chargement, la livraison et l'import avec Produits frais : rien ne doit avoir changé.
- Compte rendu court : un tableau C1 à C12 et B1 à B10 (fait, partiel ou non fait, fichier, écart avec la maquette), les commits, tes choix, et ce que tu n'as pas pu vérifier.
- Arrête-toi ensuite. Ne commence pas la version 1.7.0.2.
