# Spécification V1.1 — Prime Logistics

> Copie conforme des parties 2 et 3 du brief V1.1 (document d'origine de Hamdi), à titre de référence de développement.

# PARTIE 2 — Vocabulaire et système de design

## Vocabulaire métier
- **Magasin** : Carrefour City, Franprix, Auchan, Monoprix, Intermarché, G20, Autre. Livraison avec mise en rayon : **20 min** par défaut.
- **Boutique** (restaurants, cafétérias…) : simple dépose, **5 min** par défaut. Ne jamais écrire « vente ferme » dans l'interface.
- **Tournée type** : liste fixe de points avec un nom (« Tournée 1 »). Le chauffeur en fait plusieurs dans la semaine, les jours varient. L'ordre est **recalculé à chaque chargement** (trafic, heure de départ, créneaux).

## D — Système de design (à appliquer à tous les écrans V1.1)

**Couleurs**
| Usage | Valeur |
|---|---|
| Texte principal | `#1C1C1E` |
| Texte secondaire | `#6C6C70` |
| Texte tertiaire / chevron › | `#AEAEB2` |
| Icône de recherche | `#8E8E93` |
| Noir des boutons | `#0A0A0A` |
| Fond du panneau | `#F2F2F7` |
| Fond des groupes | `#FFFFFF` |
| Séparateurs, bordure des puces | `#E5E5EA` |
| Fond des boutons gris, segmentés, steppers | `#E3E3E8` |
| Poignée du panneau, pointillés neutres | `#C7C7CC` |
| Vert (succès, switch actif) | `#248A3D` ; fond clair `#E6F4EA`, texte sur fond clair `#1E6B32` |
| Rouge (danger) | `#C2312B` |
| Rouge du logo (arrêts sur la carte) | `#D11F2B` ; fond rose de la ligne en cours `#FFF4F4` |
| Orange (alerte, retard, pause) | pastille `#F5A623`, fond `#FFF6E5`, texte `#7A4A00` |
| Gris des arrêts faits / sautés | `#B9B9BE` ; texte barré `#8E8E93` |

**Couleurs des enseignes** (pastilles, marqueurs des tournées types) : Carrefour City `#1F5FAD`, Franprix `#E46B12`, Monoprix `#6B3FA0`, Intermarché `#00796B`, G20 `#8A6D00`, Auchan `#3A6EA5`, Autre `#8E8E93`, Boutique `#3A3A3C`.

**Typographie** : `-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif`. Tous les chiffres et heures en `font-variant-numeric: tabular-nums`. Textes longs sur une ligne : `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`.

**Panneau du bas** (tous les écrans) : hauteur 70 % de l'écran (591 px sur 844), coins haut 22 px, ombre `0 -8px 30px rgba(0,0,0,.12)`, fond `#F2F2F7`, colonne : poignée → en-tête → contenu qui défile → pied fixe.
- **Poignée** : 36 × 5 px, rayon 3, `#C7C7CC`, marge haute 7 px, centrée.
- **En-tête** : marge 12 px 16 px 0 ; à gauche le titre 22 px gras 700, interlettrage −0,4 px, et dessous le sous-titre 15 px `#6C6C70` (marge haute 3 px) ; à droite, soit le bouton fermer (zone 44 × 44, rond 30 px `#E3E3E8` avec une croix 12 px `#6C6C70` trait 2 px), soit une pastille.
- **Contenu** : marges latérales 16 px.
- **Pied** : marge 10 px 16 px 34 px ; 1 ou 2 boutons de 50 px de haut côte à côte, écart 10 px, chacun `flex: 1`.

**Composants**
- **Légende de section** : 13 px, `#6C6C70`, MAJUSCULES, interlettrage 0,2 px, marge 14 px 2 px 6 px.
- **Groupe** : fond blanc, rayon 12 px, `overflow: hidden`.
- **Ligne de groupe** : hauteur min 44 px, marge interne 9 px 14 px, écart 12 px, séparateur bas 1 px `#E5E5EA` (sauf la dernière). Titre 16 px, sous-ligne 13 px `#6C6C70`.
- **Carré d'icône** (Réglages, lignes de réglage) : 30 × 30 px, rayon 7, fond de couleur, icône blanche 16 px trait 2,2 px.
- **Bouton principal** : 50 px, rayon 14, fond `#0A0A0A`, texte blanc 17 px gras 600. **Secondaire** : idem fond blanc, texte `#1C1C1E`. **Désactivé** : opacité 30 %.
- **Petit bouton pilule** : 44 px de haut, rayon 22, marge 0 14–16 px, 15 px gras 600 ; noir (texte blanc) ou gris `#E3E3E8`.
- **Contrôle segmenté** : 40 px, fond `#E3E3E8`, rayon 9, marge interne 2 px ; options égales, 14 px `#3A3A3C` ; option choisie : fond blanc, rayon 7, gras 600 `#1C1C1E`, ombre `0 1px 3px rgba(0,0,0,.12)`.
- **Puce** : 32 px, rayon 16, marge 0 11 px, 14 px, écart 6 px ; non choisie : fond blanc, bordure 1 px `#E5E5EA` ; choisie : fond et bordure `#0A0A0A`, texte blanc gras 600. Puces d'enseigne : pastille ronde 9 px, bordure blanche 1,5 px, de la couleur de l'enseigne, avant le texte.
- **Switch** : 51 × 31 px, rayon 16 ; actif vert `#248A3D`, bouton blanc 27 px à droite avec ombre `0 2px 4px rgba(0,0,0,.2)` ; inactif `#E3E3E8`, bouton à gauche. `role="switch"`.
- **Stepper** : fond `#E3E3E8`, rayon 9 ; deux boutons « − » et « + » de 36 × 32 px, 18 px, séparés par un trait vertical 1 px `#C7C7CC` (marges 6 px) ; la valeur « 20 min » est à gauche du stepper, 16 px `#6C6C70`.
- **Étiquette** : 12 px gras 600, rayon 999, marge 3 px 8 px (ex. « Avant 7h » fond `#F2F2F7` texte `#3A3A3C`).
- **Grille de chiffres** : groupe blanc en grille de 3 ou 4 colonnes égales ; chaque case marge 8 px, libellé 12 px `#6C6C70`, valeur 18 px (4 colonnes) ou 20 px (3 colonnes) gras 700, sur une ligne (`fitText()` existant).
- **Numéro d'arrêt** : rond 26 px (28 px dans les tournées types), texte blanc 13 px gras 700.
- **Bandeau d'alerte** : fond `#FFF6E5`, rayon 12, marge interne 10 px 12 px, texte 14 px `#7A4A00` interligne 1,35, pastille ronde 22 px `#F5A623` avec « ! » noir gras à gauche.
- **Champ de recherche** : 48 px, fond blanc, rayon 12, marge interne 0 6 px 0 12 px, écart 8 px : loupe 18 px `#8E8E93` (trait 2,2 px), texte 17 px, et à droite le bouton caméra 40 × 40 px, rayon 10, fond `#F2F2F7`, appareil photo noir 20 px. Actif (dans « Ajouter un point ») : bordure 2 px `#0A0A0A`.
- **Verre** (éléments flottants sur la carte) : fond `rgba(255,255,255,.86)` + `backdrop-filter: blur(20px) saturate(180%)`, ombre `0 1px 3px rgba(0,0,0,.08), 0 6px 16px rgba(0,0,0,.08)`.
- **Capsule de carte** : 44 px, rayon 22, en verre, 15 px gras 600 ; capsule retour en haut à gauche (gauche 12 px, haut 52 px) avec un chevron « ‹ » 18 px trait 2,2 px.
- **Dynamic Island** : composant existant (`public/assets/js/ui/island.js`), inchangé.

---

---

# PARTIE 3 — Les lots à développer (L1 à L9)

## L1 — Modèle de données et Réglages
**Données (localStorage / IndexedDB, même structure que le futur MySQL)** :
- Identifiants uniques (`crypto.randomUUID()`). Distinguer **lieu** (stable : nom, adresse, coordonnées, type `magasin|boutique`, enseigne, créneau par défaut, durée apprise) et **arrêt** (un lieu dans une tournée donnée, avec statut et heures).
- `tourTypes[]` : `{ id, name, placeIds[], archivedPlaceIds[], skippedToday[], lastLoadedAt, createdAt, updatedAt }`.
- Chaque tournée de l'historique garde `tourTypeId` et `tourTypeName` (nullable).
- Champ `entrepriseId: null` sur lieux, tournées types et tournées.
- **Migration automatique** au premier lancement V1.1 (`schemaVersion: 2`) : lieux sans type → `magasin`, enseigne vide ; dépôt actuel → Réglages ; rien n'est perdu. Test de migration obligatoire.
- `docs/SCHEMA-MySQL.sql` (non branché) : tables `entreprises`, `utilisateurs`, `lieux`, `tournees_types`, `tournees_types_lieux` (ordre, archivé), `tournees`, `arrets`, `pauses`, clés étrangères, `entreprise_id`.

**Durée d'arrêt d'un point** = apprise du lieu (≥ 3 passages) > durée de son type (Réglages). L'apprentissage existant est conservé.

**Écran « Réglages »** — sous-titre « Nouveautés V1.1 : dépôt, retour, durées » pendant cette version. Trois nouvelles sections **en tête**, avant les sections existantes :
1. Légende « DÉPÔT », puis un groupe de 2 lignes :
   - Ligne 1 : carré d'icône fond `#1C1C1E` avec un bâtiment ; titre « Dépôt » 16 px ; sous-ligne = adresse (13 px gris, ellipse) ; chevron « › » 22 px `#AEAEB2` à droite. Toucher = même recherche d'adresse que les points.
   - Ligne 2 : carré d'icône fond `#D11F2B` avec une flèche vers une barre ; « Retour au dépôt » 16 px ; switch à droite (**activé par défaut**).
   - Sous le groupe, texte 13 px gris, marge 6 px 4 px 0 : « Désactivé : la tournée finit au dernier arrêt choisi par l'optimiseur. »
2. Légende « DOMICILE », groupe d'une ligne : carré d'icône fond `#0A0A0A` avec une maison ; titre = rue (16 px) ; sous-ligne « <ville> · affiché, jamais compté » ; chevron ›.
3. Légende « DURÉE D'ARRÊT PAR TYPE », groupe de 2 lignes :
   - carré d'icône `#1F5FAD` avec un panier, « Magasin », « 20 min », stepper ;
   - carré d'icône `#3A3A3C` avec une boîte, « Boutique », « 5 min », stepper.
   - Pas de 1 min, de 1 à 90. Sous le groupe : « Affinées ensuite lieu par lieu avec vos tournées. »
   - Elles remplacent l'ancien réglage « Durée moyenne d'un arrêt ».
- Pied du panneau : un bouton secondaire « Exporter l'historique · CSV / Excel » (branché au lot L6).
- Le dépôt **disparaît de la liste de l'Accueil** (voir L3).

## L2 — Moteur d'optimisation : créneaux, durée par type, fin ouverte
**API `optimize` / `predict`** (`public/api/index.php`, `src/Services/OptimizationService.php`) — nouveaux paramètres, rétrocompatibles :
- `return_to_depot` (bool, défaut `true`). `false` = départ du dépôt, fin au dernier arrêt, **l'optimiseur choisit le dernier arrêt**.
- Pour chaque arrêt : `service_min` (int) et `window` facultatif `{ start: "HH:MM"|null, end: "HH:MM"|null }`.
- `start_time` (existant) = départ de la simulation.

**Règles des créneaux** :
- Arrivée avant `start` → **attente** jusqu'à `start` (comptée dans la durée, affichée).
- Arrivée après `end` → **retard** = arrivée − `end`.
- « Avant 7h » = `{start: null, end: "07:00"}` ; « 7h–10h » = `{start: "07:00", end: "10:00"}`.
- Coût d'un ordre = `retard total × 10 + durée totale` (attentes comprises). L'ordre retenu a le coût minimal : **jamais de refus de calculer**.

**Algorithme** (PHP natif, ≤ 25 arrêts en < 2 s) : simulation chronologique sur la matrice OSRM (durées × coefficients horaires existants) ; construction par insertion la moins coûteuse en partant des créneaux les plus serrés, puis 2-opt et or-opt avec ce coût. Garder les **3 meilleurs ordres** pour l'évaluation TomTom existante (inchangée) et retenir celui qui a le moins de retard, puis qui finit le plus tôt.

**Réponse** : par arrêt `arrival`, `wait_min`, `late_min`, `window_ok` ; au global `late_total_min`, `late_stops[]`, `end_time` (= retour au dépôt ou dernier arrêt).

**Retour domicile** : toujours calculé à part depuis la fin de tournée (dépôt si `return_to_depot`, sinon dernier arrêt), renvoyé dans `home_leg { duration_min, distance_km, arrival }` ; **hors optimisation et hors totaux** ; domicile ni enregistré ni journalisé côté serveur.

**Tests PHP** (`tests/TimeWindowTest.php`) : créneau respecté, attente avant ouverture, créneau impossible → retard minimal et calcul rendu, chemin ouvert (le dernier arrêt change), `service_min` selon le type, rétrocompatibilité sans les nouveaux champs, 25 arrêts en moins de 2 s.

## L3 — Accueil et tournées types
**Principe** : tous les jours, le chauffeur choisit une de ses tournées. Ce choix se fait **en un toucher depuis l'Accueil**, sans écran intermédiaire. La gestion (créer, modifier, importer) est rangée un niveau plus bas, derrière « Gérer › ».

### Accueil — cas normal (au moins une tournée type)
**Sur la carte** (inchangé V1.0) : en haut à gauche (gauche 12 px, haut 52 px) la pastille en verre 44 px rayon 22, marge interne 0 14 px 0 7 px, écart 8 px : icône de l'appli 30 px (rayon 8) + « Prime Logistics » 16 px gras 600 ; en haut à droite la barre en verre 44 px rayon 22 avec 3 boutons de 44 × 44 px (icônes noires 20 px trait 2 px) : Historique (horloge), Réglages (engrenage), Partager l'application (flèche vers le haut sortant d'une boîte) ; le bouton rond « Recentrer » 44 px en verre, à droite, 12 px au-dessus du panneau. Le dépôt est visible sur la carte (rond noir 32 px, maison blanche, bordure blanche 3 px).

**Panneau**, de haut en bas :
1. Poignée.
2. En-tête : titre « Ma tournée », sous-titre « Lundi 30 nov. · aucun arrêt » (sinon « … · N arrêts ») ; à droite le bouton réduire (zone 44 px, rond 30 px `#E3E3E8`, chevron vers le bas 12 px `#6C6C70`).
3. Grille de 4 chiffres (marge haute 12 px) : « Arrêts » · « Départ » (valeur soulignée, décalage 3 px, modifiable) · « Distance » · « Fin prévue » ; « — » tant que rien n'est calculé.
4. **Section « TOURNÉES TYPES »** :
   - Ligne de titre de 44 px (marge haute 10 px, marges latérales 2 px) : à gauche la légende « TOURNÉES TYPES » (sans marge) ; à droite le lien « Gérer › » 15 px gras 600 `#0A0A0A`, zone de toucher 44 px de haut. « Gérer › » ouvre l'écran « Tournées types ».
   - Rangée de cartes qui défile horizontalement : elle déborde jusqu'aux bords du panneau (`margin: 0 -16px; padding: 0 16px`), écart 10 px, `scroll-snap-type: x mandatory`, pas de barre de défilement visible. La 3e carte est coupée par le bord droit pour montrer qu'on peut faire défiler.
   - **Carte de tournée** : 132 × 76 px, fond blanc, rayon 12, marge interne 12 px, colonne avec `justify-content: space-between` :
     - en haut, le nom 16 px gras 600 (ellipse) et juste dessous (marge 1 px) « 12 points » 13 px gris ;
     - en bas, jusqu'à 4 pastilles rondes de 8 px, écart 4 px, aux couleurs des enseignes de la tournée (une par enseigne différente, Boutique comprise, dans l'ordre de la tournée).
   - La tournée **chargée en dernier** a un bord 2 px `#0A0A0A` (marge interne ramenée à 10 px pour garder 132 × 76).
   - **Dernière carte « + Créer »** : même taille, fond transparent, bord pointillé 1,5 px `#C7C7CC`, texte « + Créer » 15 px `#6C6C70` centré. Ouvre la feuille de création (même que « Créer une tournée type »).
   - Sous la rangée, texte 13 px gris (marge 6 px 2 px 0) : « Touchez une tournée pour la charger et la calculer. »
5. Espace de 16 px, puis le **champ de recherche** (section D, sans bordure), texte indicatif « Rechercher une adresse ». Le toucher ouvre « Ajouter un point » (L4).
6. **Liste vide** : sous le champ, texte 13 px gris (marge 6 px 2 px 0) : « ou ajoutez un point pour une tournée ponctuelle ». **Liste non vide** : la liste des adresses V1.0 (sans la ligne du dépôt) et « Tout effacer » en bas de la liste.
7. Pied : bouton principal « Planifier ma tournée », **désactivé** (opacité 30 %) tant qu'il n'y a aucun point.

**Toucher une carte de tournée = charger** :
- liste du jour vide : chargement direct des points non sautés, puis calcul → écran « Tournée prête » ;
- liste non vide : feuille de confirmation (panneau de dialogue existant) : titre « Charger Tournée 2 ? », texte 15 px gris « La liste actuelle (5 points) sera remplacée. », boutons « Charger » (principal) et « Annuler » (secondaire).

### Accueil — première utilisation (aucune tournée type)
Même écran, avec ces différences :
- Pas de dépôt sur la carte s'il n'est pas réglé.
- **Si aucun dépôt n'est réglé** : juste sous la grille de chiffres (marge haute 12 px), un groupe d'une ligne de 56 px de haut minimum : carré d'icône `#1C1C1E` avec un bâtiment ; « Régler le dépôt » 16 px et dessous « Point de départ de toutes vos tournées » 13 px gris ; chevron « › » 22 px `#AEAEB2`. Ouvre les Réglages. (Cette ligne s'affiche aussi dans le cas normal tant que le dépôt manque.)
- Légende « TOURNÉES TYPES » (marge 18 px 2 px 6 px), **sans** « Gérer › ».
- À la place de la rangée : une **grande carte** pleine largeur, groupe blanc, hauteur min 76 px, marge interne 12 px 14 px, écart 12 px : rond 40 px fond `#F2F2F7` avec un « + » noir 18 px (trait 2,4 px) ; « Créez votre première tournée type » 16 px gras 600 et dessous (marge 2 px) « ou importez un fichier Excel / CSV » 13 px gris ; chevron « › » 22 px `#AEAEB2`. Ouvre l'écran « Tournées types ».
- Pas de texte d'aide sous la carte ; le champ de recherche suit après 16 px, avec « ou ajoutez un point pour une tournée ponctuelle » dessous.

### Écran « Tournées types » (ouvert par « Gérer › » ou la grande carte)
- Capsule de carte en haut à gauche : « ‹ Ma tournée » (retour à l'Accueil). Carte : tracé de la dernière tournée chargée (dépôt noir, arrêts aux couleurs des enseignes).
- En-tête : titre « Tournées types », sous-titre « 3 tournées · touchez « Charger » pour préparer », bouton fermer.
- Légende « MES TOURNÉES TYPES » (marge 20 px 16 px 6 px) puis une carte par tournée, écart 10 px. Chaque carte : groupe blanc, marge interne 14 px, ligne avec écart 10 px ; à gauche le nom (17 px gras 600) et dessous (marge 2 px), sur 2 lignes 13 px gris : « 12 points · 8 magasins · 4 boutiques » puis « ~4 h 10 · faite lun. 23 nov. » (durée moyenne et dernière date tirées de l'historique ; « jamais faite » sinon) ; à droite deux petits boutons pilule « Modifier » (gris, marge 0 14 px) et « Charger » (noir, marge 0 16 px). Bord 2 px noir sur la dernière chargée.
- Légende « FICHIERS » puis une rangée, écart 10 px : bouton blanc rayon 12, 44 px, `flex: 1`, icône flèche vers le bas 16 px + « Importer Excel / CSV » 15 px gras ; bouton blanc 120 px « Modèle ».
- Pied : bouton principal « Créer une tournée type » → feuille avec le champ « Nom de la tournée » (pré-rempli « Tournée N ») et « Créer » → ouvre le détail vide.
- Sans tournée type : seule la section « FICHIERS » et le pied s'affichent, avec au-dessus le texte 15 px gris « Aucune tournée type pour l'instant. »

### Écran détail « Tournée 1 » (« Modifier »)
- Capsule « ‹ Tournées types ». Carte : les points de la tournée, marqueurs ronds numérotés aux couleurs des enseignes ; point sauté en gris `#B9B9BE`.
- Titre = nom de la tournée (toucher le titre ouvre une feuille « Renommer » / « Exporter » / « Supprimer la tournée type » en rouge, suppression confirmée ; l'historique garde le nom). Sous-titre « Tournée type · 12 points · 1 sauté aujourd'hui ».
- Aide 13 px gris, marge 12 px 2 px 8 px : « Glissez un point vers la gauche pour le sauter aujourd'hui ou le retirer de la tournée type. »
- Un groupe avec une ligne par point :
  - à gauche, numéro rond 28 px à la couleur de l'enseigne ;
  - au centre, nom 16 px gras 600, adresse 13 px gris, puis (marge 1 px) « Magasin · 20 min » (ajouter « · appris : 24 min » si appris) ou « Boutique · 5 min » ;
  - à droite, l'étiquette du créneau s'il existe (« Avant 7h », « Avant 10h »…).
- **Glisser à gauche** une ligne fait apparaître deux boutons de 86 px pleine hauteur, texte blanc 13 px gras sur 2 lignes :
  - « Pas aujourd'hui » fond `#8E8E93` ;
  - « Retirer de la tournée » fond `#C2312B`, avec confirmation « Retirer <nom> de <tournée> ? » (« Retirer » / « Annuler »).
- Un bouton « Actions » invisible mais accessible au clavier et au lecteur d'écran sur chaque ligne donne les deux mêmes choix.
- **Point sauté** : fond de ligne `#FAFAFA`, numéro gris `#B9B9BE`, nom 16 px `#8E8E93` barré, sous-ligne « Pas aujourd'hui · revient à la prochaine tournée », lien à droite « Rétablir » (15 px gras souligné). Remis à zéro au chargement suivant.
- **Point retiré** : archivé (garde son historique), notification « <Nom> retiré » avec « Annuler ».
- Pied : « Ajouter un point » (secondaire) et « Charger · 11 » (principal ; 11 = points non sautés).
- **Charger** remplace la liste du jour par les points non sautés et lance le calcul → « Tournée prête ».

## L4 — Popup « Ajouter un point »
S'ouvre depuis le champ de recherche de l'Accueil, « Ajouter un point » du détail d'une tournée type et « Corriger › » de l'import.
- Carte : assombrie par un voile noir à 18 % ; le point proposé est une épingle rouge `#D11F2B` (contour blanc 2,5 px, rond blanc au centre) avec un halo rouge à 16 % ; au-dessus, une bulle blanche rayon 10, marge 6 px 10 px, 13 px gras, ombre `0 4px 12px rgba(0,0,0,.15)`, avec le nom.
- En-tête : titre « Ajouter un point », sous-titre « Tournée 1 · chargée pour lundi 30 nov. » (dans une tournée type) ou « Tournée du jour », bouton fermer.
- Contenu, de haut en bas (après un espace de 6 px) :
  1. Libellé 13 px gris « Adresse ou lieu » (marge 0 2 px 6 px).
  2. Champ de recherche **actif** (bordure 2 px `#0A0A0A`).
  3. Sous le champ (13 px gris, une ligne, marge 6 px 2 px 0) : adresse trouvée en gras `#1C1C1E` + « · 3,1 km du dépôt ». Les suggestions de recherche (carnet → IGN → Photon, V1.0) s'affichent pendant la frappe entre le champ et cette ligne.
  4. Légende « TYPE » (marge 12 px 2 px 6 px) puis segmenté « Magasin · 20 min » | « Boutique · 5 min » (durées lues dans les Réglages).
  5. Seulement si Magasin : légende « ENSEIGNE » puis puces à pastille de couleur, retour à la ligne, écart 6 px : « Carrefour City », « Franprix », « Monoprix », « Intermarché », « G20 », « Auchan », « Autre ».
  6. Légende « CRÉNEAU (FACULTATIF) » puis puces « Aucun », « Avant 7h », « Avant 10h », « 7h–10h », « Personnalisé ». « Personnalisé » affiche dessous deux champs heure côte à côte, « Début » et « Fin » (fin obligatoire, début facultatif).
- Pré-remplissage avec le type, l'enseigne et le créneau déjà connus du lieu (carnet).
- Le bouton caméra (scan d'adresse V1.0) reste fonctionnel dans ce champ.
- Pied, depuis une tournée type : « Juste aujourd'hui » (secondaire) et « À la tournée type » (principal). Ailleurs : un seul bouton « Ajouter à la tournée ».

## L5 — Écran « Tournée prête » avec créneaux
- Capsules de carte : « ‹ Modifier » à gauche, « Recalculer » à droite.
- En-tête : titre = nom de la tournée type (sinon « Votre tournée »), sous-titre « Lundi 30 nov. · 11 arrêts » ; à droite l'étiquette « ✓ Optimisée » (fond `#E6F4EA`, texte `#1E6B32`, marge haute 4 px). Le badge « Ordre personnalisé » V1.0 la remplace après Réorganiser.
- **Carte du haut** (groupe blanc, marge haute 12 px, marge interne 12 px 14 px 0) :
  - ligne 1 : « Fin de tournée » 15 px gris à gauche, « ~09:42 » 26 px gras à droite (alignés sur la ligne de base) ;
  - ligne 2 (marge haute 4 px, 14 px gris, écart 8 px) : maison 16 px + « Retour domicile +24 min · arrivée ~10:06 » (sans domicile : lien « Ajouter mon domicile ») ;
  - séparateur 1 px (marge haute 10 px), puis une ligne de 52 px : « Retour au dépôt » 16 px et dessous « Pour cette tournée seulement » 13 px gris, switch à droite (valeur initiale = Réglages ; le changer relance le calcul).
- **Bandeau d'alerte** (si un créneau est dépassé, marge haute 8 px) : « **Franprix · Jean Macé** : arrivée ~10:25, créneau 7h–10h dépassé de 25 min. Ordre retenu : le moins de retard au total. » Plusieurs : le premier, puis « et N autres ».
- **Grille de 4 chiffres** (marge haute 8 px) : « Départ » (valeur soulignée, décalage 3 px, modifiable) · « Distance » · « Conduite » · « Arrêts ».
- Légende « ORDRE OPTIMISÉ · magasin 20 min · boutique 5 min » (valeurs des Réglages), puis le groupe des arrêts. Chaque ligne :
  - à gauche, numéro rond 26 px rouge `#D11F2B` ;
  - au centre, nom 16 px et sous-ligne 13 px gris : « Magasin » ou « Boutique », suivi selon le cas de « · avant 7h ✓ », « · attente 6 min (ouvre 06:00) » ou « · créneau 7h–10h dépassé de 25 min » (cette dernière en `#7A4A00`) ;
  - à droite, l'heure d'arrivée « ~05:18 » (16 px gras 600) et dessous le trajet « 18 min » (13 px gris).
- Carte : arrêts en rouge, **arrêt en retard en orange `#F5A623` avec chiffre noir**. Sans retour au dépôt : aucun tronçon vers le dépôt.
- Pied : un seul bouton principal « ▶ Démarrer la tournée ».
- Réorganiser (V1.0) marche avec les créneaux : le recalcul local affiche aussi attentes et retards.

## L6 — Import / export Excel et CSV
**Modèle** (bouton « Modèle ») : `.xlsx` et `.csv`, colonnes `Tournée ; Nom ; Adresse ; Type ; Enseigne ; Créneau début ; Créneau fin`, 2 lignes d'exemple.

**Import** (`POST api/import`, ≤ 2 Mo, ≤ 500 lignes) :
- CSV : séparateur `;` ou `,` détecté, UTF-8 avec ou sans BOM, ou Windows-1252 converti. `.xlsx` lu en PHP natif (`ZipArchive` + `SimpleXML`, `sharedStrings`, première feuille, heures en fraction de jour converties). Vérifie que `ZipArchive` est actif, sinon message « Lecture Excel indisponible sur ce serveur, utilisez le CSV ».
- Type « Magasin » / « Boutique » insensible à la casse (vide → Magasin) ; enseigne inconnue → « Autre ».
- Géocodage ligne par ligne : carnet, puis IGN/Photon (cache existant, petite pause entre les appels). Statuts **Trouvé** (un résultat fiable), **Douteux** (plusieurs résultats proches ou numéro manquant), **Introuvable**.
- Pendant le traitement : notification « Lecture du fichier… » puis « Localisation x/n ».

**Écran « Vérifier l'import »** :
- Carte voilée à 12 % ; points trouvés = ronds verts `#248A3D` de 8 px contour blanc 3 px ; douteux = ronds orange 11 px avec « ! » noir.
- En-tête : titre « Vérifier l'import », sous-titre « tournees-decembre.xlsx · 14 lignes », bouton fermer.
- Grille de 3 chiffres centrés (marge haute 12 px) : « Trouvés » (valeur 20 px vert), « Douteux » (`#7A4A00`), « Introuvable » (`#C2312B`).
- Texte 13 px gris (marge 8 px 2 px 0) : « Colonne « Tournée » : **Tournée 3** · type et créneaux lus pour 13 lignes ».
- Légende « À VÉRIFIER », groupe de lignes :
  - douteux : rond 26 px `#F5A623` avec « ! » noir, nom 15 px gras, raison 13 px gris (« 12 rue d'Austerlitz — 2 résultats possibles », « rue Garibaldi — numéro manquant »), lien « Choisir › » qui ouvre la liste des résultats possibles ;
  - introuvable : rond 26 px `#C2312B` avec une croix blanche, nom, « 300 av. de Saxe, 69099 — introuvable », lien « Corriger › » en rouge, qui ouvre « Ajouter un point » pré-rempli.
- Légende « TROUVÉS », groupe d'une ligne : rond 26 px fond `#E6F4EA` avec une coche verte, « 11 points localisés » 15 px gras, lien « Voir la liste › ».
- Pied : « Annuler » (secondaire) et « Ajouter 11 points » (principal ; le nombre suit les lignes validées).
- Chaque nom de la colonne « Tournée » crée ou complète une tournée type (sans doublon de lieu : rapprochement à moins de 50 m). Sans colonne « Tournée » : ajout à la tournée du jour.

**Export** : tournée terminée (bouton « Exporter »), historique (Réglages), une tournée type (feuille du titre, même format que le modèle pour pouvoir la réimporter). Une feuille demande « CSV » ou « Excel ». CSV `;` UTF-8 avec BOM, dates `JJ/MM/AAAA`, heures `HH:MM` ; `.xlsx` écrit en PHP natif. Colonnes de l'historique : Date, Tournée, Ordre, Nom, Adresse, Type, Enseigne, Créneau, Arrivée prévue, Arrivée réelle, Fin sur place, Statut, Motif d'échec, Retard (min).

## L7 — Pause
- Sur « Tournée en cours » : petit bouton pilule gris « ❚❚ Pause » à droite du titre (à la place du bouton fermer).
- Pendant la pause, la tournée en cours devient l'écran « En pause » :
  - **Dynamic Island persistante** (gauche et droite 12 px, haut 11 px, hauteur min 62 px, rayon 31, fond noir, ombre `0 10px 30px rgba(0,0,0,.25)` ; reste affichée tant que la pause dure, au-dessus de la file des notifications) : rond 38 px fond `#3A2A00` avec deux barres de pause orange `#F5A623` ; texte « Pause · Déjeuner » 15 px gras blanc et dessous « 12:34 · fin prévue décalée » 13 px `#AEAEB2` ; à droite un bouton pilule blanc 44 px « Reprendre » (texte noir).
  - **Capsule de carte** en verre en haut à droite (droite 12 px, haut 86 px) : « Départ 05:02 | ❚❚ 0:12 | 6/11 » (14 px gras ; séparateurs « | » `#C7C7CC` ; le temps de pause total en `#7A4A00`).
  - Carte : tronçons faits gris `#B9B9BE`, reste en pointillés noirs, arrêts faits gris avec une coche, prochain arrêt rouge 15 px, position actuelle en point bleu `#007AFF`.
  - En-tête : titre « En pause », sous-titre « depuis 09:10 · 6 arrêts sur 11 faits ».
  - Groupe blanc centré (marge haute 12 px), marge interne 18 px 14 px : chrono « 12:34 » 48 px gras, interlettrage −1 px ; dessous « Temps de pause, exclu de la tournée » 15 px gris.
  - Légende « MOTIF » puis segmenté « Déjeuner » | « Essence » | « Autre » (modifiable pendant la pause).
  - Grille de 3 chiffres (marge haute 12 px) : « Fin prévue » « ~10:04 » · « Décalage » « +12 min » (en `#7A4A00`) · « Pauses » « 2 · 21 min ».
  - Légende « APRÈS LA PAUSE » puis une ligne : fond `#FFF4F4`, numéro rouge, nom 16 px gras, « Magasin · créneau 7h–10h », à droite « ~09:31 » et « 8 min ».
  - Pied : bouton principal « ▶ Reprendre la tournée ».
- Le temps de pause est exclu de Conduite et Sur place, décale la fin prévue et les arrivées, et **ne compte pas comme retard** dans « En avance / En retard » (la référence figée au départ est décalée du total des pauses). La pause survit à la fermeture de l'appli (heure de début enregistrée). Historique : motif, début, durée.

## L8 — Fin de tournée
- Notification : « Tournée enregistrée », dessous « Tournée 1 · disponible dans l'historique » (icône coche verte `#30D158` sur rond `#1E3A24`).
- Carte : tronçons faits gris `#B9B9BE`, dernier arrêt en rond noir 14 px avec son numéro blanc, trajet vers le domicile en pointillés noirs sur halo blanc, maison en rond blanc 15 px cerclé de noir 3 px.
- En-tête : titre « Tournée terminée », sous-titre « Tournée 1 · lun. 30 nov. · 05:02 → 09:48 », bouton fermer.
- Grille de 3 chiffres (marge haute 12 px) : « Temps total » · « Conduite » · « Sur place ».
- Grille de 3 chiffres (marge haute 8 px) : « Livrées » (valeur `#248A3D`) · « Échecs » (valeur `#C2312B`) · « Pauses » (« 21 min »).
- Ligne 15 px (marge 10 px 2 px 0) : « Fin réelle **09:48** · prévue 09:42 » à gauche, étiquette « +6 min » à droite (orange `#FFF6E5` / `#7A4A00` si en retard, verte `#E6F4EA` / `#1E6B32` si en avance).
- Légende « RENTRER À LA MAISON », groupe blanc marge interne 14 px :
  - ligne : carré d'icône noir avec une maison, « Domicile » 16 px gras, adresse 13 px gris ;
  - ligne (marge haute 10 px) : « 31 min » 24 px gras + « 22,6 km · arrivée ~10:19 » 15 px gris ;
  - deux boutons 44 px rayon 12, écart 8 px, marge haute 10 px : « Y aller » (noir) et « Plus tard » (gris) ;
  - note 13 px gris (marge haute 8 px) : « Départ du dernier arrêt (pas de retour au dépôt) · trajet non compté » ou « Départ du dépôt · trajet non compté ».
  - Règle existante prioritaire : à plus de 1 km de ce point de départ, départ de la position actuelle (« Départ de votre position · trajet non compté »).
- Pied : « Exporter » (secondaire, icône flèche vers le haut) et « Fermer » (principal).

## L9 — Finition
- Version **1.1** dans Réglages › À propos ; cache `public/sw.js` + `public/index.php` incrémentés (`prime-v36` / `v36`), nouveaux fichiers dans le cache.
- Tests : toutes les suites PHP et Node vertes, `php -l`, `node --check`, `git diff --check`.
- Nouveau test Playwright `tests/v11-journey.test.mjs` en 390 × 844 tactile, dans cet ordre :
  1. Accueil vide : la ligne « Régler le dépôt › » et la grande carte « Créez votre première tournée type » sont visibles ; « Planifier ma tournée » est désactivé.
  2. Réglages : dépôt, retour désactivé, durées.
  3. Création de « Tournée test » ; ajout d'un magasin avec le créneau « Avant 7h » et d'une boutique (« À la tournée type »).
  4. Retour à l'Accueil : la rangée affiche « Tournée test · 2 points » et « + Créer » ; toucher la carte → Tournée prête (fin de tournée, retour domicile, pas de tronçon vers le dépôt).
  5. Démarrer → Pause 1 min → Reprendre → terminer.
  6. Récapitulatif (trajet domicile depuis le dernier arrêt) → Exporter.
  7. Retour à l'Accueil : « Tournée test » a le bord noir.
- Un test d'import avec un `.csv` et un `.xlsx` d'exemple dans `tests/fixtures/`.
- À chaque écran : les boutons touchés sont visibles et non recouverts (`elementFromPoint`), aucune erreur console ni `pageerror`.
- Captures en 390 × 844 et 360 × 780 de chaque nouvel écran dans `docs/preuves/v1.1/` : Accueil première utilisation, Accueil avec tournées types, Tournées types, détail (avec une ligne glissée et un point sauté), Ajouter un point (Magasin et Boutique), Tournée prête avec un retard, En pause, Tournée terminée sans retour au dépôt, Vérifier l'import, Réglages. Si tu peux lire les images, compare chacune, point par point, à la section correspondante de ce document et note les écarts restants ; sinon, vérifie les mesures et textes par le DOM (`getComputedStyle`, `getBoundingClientRect`) et dis-le.
- Mets à jour `docs/ETAT_PROJET.md`, `docs/JOURNAL.md` (une entrée par lot), `docs/TESTS.md` et `CHANGELOG.md` (`## [1.1.0]`). Copie la partie 2 et la partie 3 de ce document dans `docs/SPEC-V1.1.md`.
