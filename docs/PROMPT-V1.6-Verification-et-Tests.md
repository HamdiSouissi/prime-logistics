# Prime Logistics V1.6 — Vérification du travail, corrections, puis phase de tests

Destinataire : un nouvel agent, qui n'a pas écrit ce code. Dossier : `C:\laragon\www\prime-logistics-v1.1`, branche `v1.6`.
Rédigé le 22/12/2026 après relecture de la branche au commit `a7e6c2d`.

**Mission, d'une seule traite** : 1) vérifier la V1.6 contre sa consigne, 2) corriger les défauts confirmés, 3) écrire et lancer les tests, 4) rendre un seul compte rendu.

Consigne d'origine : `docs/PROMPT-V1.6-Points-Lettre-de-voiture.md`. Lis-la en entier : c'est la référence. Ne te fie pas au `CHANGELOG` ni aux messages de commit pour savoir ce qui est fait : vérifie dans le code.

---

## 0. Règles

1. Lis `AGENTS.md`. Ne lis, n'affiche et ne modifie jamais `config/config.php`.
2. `git status` d'abord. S'il y a des modifications non commitées, arrête-toi et demande (les fichiers `docs/PROMPT-V1.6-*.md` non suivis sont normaux : ajoute-les à ton premier commit). Reste sur `v1.6`. **Aucun `git push`, aucune fusion dans `master`** (elle lance un déploiement).
3. Le développement est terminé : c'est la phase où les tests sont autorisés. Base `prime_logistics_test` **uniquement**, jamais la base de travail ni la production.
4. N'affaiblis jamais un test pour le faire passer. Ne touche pas à `tests/archive/`.
5. Corrections ciblées : pas de réécriture, pas de nouvelle fonction hors consigne.
6. **Choix de Hamdi faits après la consigne, à garder** : présentation du PDF en liasse bleue à cases numérotées, produits de chaque point affichés dans la lettre de tournée, champs véhicule vides masqués. Ne change pas leur style.
7. En cas de doute métier : option la plus prudente, continue, note ton choix. Arrête-toi seulement si tu es bloqué ou si des données risquent d'être perdues.
8. Tout CSS/JS servi qui change : version +1 dans `public/index.php` et `public/sw.js` (`VERSION` et `ASSET_VERSION`), une seule fois à la fin des corrections.

---

## 1. Vérification

### 1.1 Méthode
Compare la branche avec son point de départ (parent du commit `9c919ec`). Pour **chaque ligne** des lots 1, 2 et 3 de la consigne, y compris « Terminé quand », note : Fait / Partiel / Absent / Faux, avec fichier et fonction.

La liste ci-dessous vient d'une relecture du code, **sans exécution**. Pour chaque point : reproduis ou confirme, puis corrige. S'il est faux, dis pourquoi. Elle n'est pas complète : cherche aussi le reste.

### 1.2 Défauts bloquants relevés

| N° | Où | Problème |
|---|---|---|
| B1 | `DeplacementPointService::deplacer()` | Une tournée d'origine doit être `prevue` ou `en_cours`. « Replanifier » depuis l'Historique vise des tournées **terminées** : toujours refusé (`TOURNEE_SOURCE_INVALIDE`). De plus `demarree` est faux pour une tournée terminée, donc l'arrêt en échec n'est jamais lu. Une source terminée ou non faite doit être acceptée pour un point en échec ou non visité seulement. |
| B2 | `DeplacementPointService::deplacerPreparation()` | La copie dans `preparation_lignes` n'insère pas la colonne `id`, obligatoire et sans valeur par défaut. Déplacer un point en échec déjà préparé échoue. |
| B3 | `SyncService::rejouer()` + `terrainGagne()` | Chaque `arrivee` rejoue les anciens `echec` et `fin_sur_place` de la tournée. Un point en échec replanifié de A vers B est donc **annulé et retiré de B** dès que le chauffeur A arrive à son arrêt suivant. « Le terrain gagne » ne doit jouer que pour un événement nouveau, sur un point qui était à venir au moment du déplacement. |
| B4 | `SyncService`, événement `depart` | Tout arrêt absent de `lieuxEffectifs()` est ignoré. Un point ajouté par le chauffeur lui-même avant le départ est donc perdu, puis effacé du téléphone au premier contrôle. N'écarte que les points ayant une ligne `retire` pour cette affectation. |
| B5 | `live-points.js › fusionnerArrets()` | Tout arrêt absent de la réponse est retiré du téléphone, et la première lecture se fait toujours avec `revision = -1`. Si le serveur n'a pas encore ces arrêts, la tournée du chauffeur est vidée. Ne retire que les arrêts que le bureau a réellement déplacés : le serveur doit les renvoyer explicitement (`retires`). |
| B6 | `live-points.js › interfaceOccupee()` | Trois des quatre sélecteurs n'existent nulle part dans le code (`data-reorganiser`, `.sheet-livraison`, `.fiche-livraison--ouverte`). La fusion peut donc se faire pendant « Réorganiser » ou une livraison. Utilise l'état réel de l'application. |
| B7 | `lettre-voiture.js › charger()` | Les cagettes saisies à la main ne sont pas relues : à la réouverture, la lettre valide est cachée et les quantités sont redemandées. Reprends celles de la dernière lettre valide, puis compare. |
| B8 | `lettre-voiture.js › empreinte()` | Compare deux `JSON.stringify`. MySQL réordonne les clés d'une colonne `JSON` : « Des informations ont changé » peut s'afficher à chaque ouverture. Fais la comparaison côté serveur, avec l'empreinte déjà enregistrée. |
| B9 | `lettre-voiture.js › cleCache()` | La clé utilise l'affectation avant le départ, puis la tournée après. La lettre créée avant de partir est **introuvable hors ligne** sur la route, là où un contrôle peut avoir lieu. Utilise une clé stable (affectation). |

### 1.3 Parties de la consigne absentes ou incomplètes

| N° | Attendu | Constat |
|---|---|---|
| M1 | Planning : « Voir et déplacer les points » et bouton Lettre de voiture | `planning.js` non modifié |
| M2 | Tournée type : « Déplacer vers une autre tournée » | `tourtype.js` non modifié |
| M3 | Points : « Déplacer » depuis la fiche | `points.js` non modifié |
| M4 | Fiche de livraison : déplacer si échec | absent de `fiche.js` |
| M5 | Équipe : « Camion et transport » d'un chauffeur | `equipe.js` non modifié |
| M6 | Réglages bureau : valeurs communes de la lettre | l'option `commun` existe dans `profil-transport.js`, mais aucun écran ne l'ouvre |
| M7 | Lettre dans l'Historique (bureau et chauffeur) et par arrêt dans En direct | absent |
| M8 | Points réels dans les conflits, les durées estimées et « Réutiliser » | `ConflitHoraireService`, `TourTypeStatsService` et `TourneeLibre.php` non modifiés ; à vérifier aussi pour l'affectation non faite de l'Historique |
| M9 | « Tournée prête » recalculée si ses points changent | `affectations.js` non modifié |
| M10 | `tours.points` renvoie la préparation | toujours `null` : le BL d'un point ajouté est vide |
| M11 | Après un ajout ou un retrait : tracé, heures et fin prévue recalculés | seulement `recomputeTotals()` |
| M12 | Choix de la date d'arrivée dans le panneau « Déplacer » | absent ; la date par défaut utilise `toISOString()` (mauvais jour vers minuit) au lieu de `dateLocaleIso()` |
| M13 | Répartition : glisser un arrêt vers une autre carte | absent (le menu sous la ligne est fait) |
| M14 | Poids par point dans la lettre | accepté par le serveur, aucun champ à l'écran |
| M15 | Heure, responsable et signature après livraison dans l'aperçu | seulement dans le PDF |

### 1.4 Autres points à contrôler
- En direct, après un déplacement : la liste ne se recharge pas tout de suite (`onFini` et `date` non transmis par `bureau.js`). `ponctuelle` n'est pas transmis non plus : « Toutes les semaines » est proposé à tort pour une tournée libre.
- Panneau « Déplacer » : couleurs attribuées selon le rang dans la liste, au lieu de la couleur de la tournée.
- « Annuler » après avoir replanifié un échec : ne doit pas ajouter un passage de trop dans la tournée d'origine.
- `points.deplacer` et les routes de la lettre transforment **toute** erreur SQL en « migration requise », sans journal. N'utilise ce message que si la table ou la colonne manque ; journalise le reste.
- Tournée sans affectation : le déplacement est refusé alors que la consigne accepte `tournee_id`.
- Lettre demandée quand le départ n'est pas encore synchronisé : utilise `affectation_id` si `tournee_id` est inconnu, après contrôle du chauffeur.
- `purgerCopiesLettres()` ne fait rien : les copies de plus de 7 jours doivent être effacées.
- Fenêtres : bornage pendant un déplacement et un étirement, et quand le Dock apparaît ou disparaît.
- PDF : texte à 9 pt minimum, aucune ligne coupée, aucun texte qui déborde, filigrane « REMPLACÉE », 1 à 50 points.
- Droits : autre chauffeur, autre entreprise, préparateur, « Voir en tant que ».
- `CHANGELOG` : il annonce les assets en `v228`.

---

## 2. Corrections
Corrige dans l'ordre : B1 à B9, puis M1 à M15, puis 1.4 et tes propres découvertes. Un commit par groupe.
- Pour chaque défaut B : écris d'abord le test qui échoue, puis corrige, puis vérifie qu'il passe.
- Si une migration doit changer : ne modifie pas 023 ni 024, crée `025_…sql`, idempotente.

---

## 3. Phase de tests

### 3.1 Nouvelles suites
Suis la structure de `tests/AuditV15Test.php` (base de test, serveur HTTP sur un port libre) et des suites `*.test.mjs`. Les nouvelles suites sont prises automatiquement par `scripts/tests-complets.mjs`.

**`tests/DeplacementPointsTest.php`**
1. Chaque ligne du tableau 2.1 de la consigne, avec le code d'erreur attendu.
2. Même `operation_id` envoyé deux fois : un seul déplacement.
3. A → B → A : points d'origine retrouvés, aucune ligne restante dans `affectations_points`.
4. Déplacement « jour » : `tournees_types_lieux` identique avant et après, semaine suivante inchangée. « Toujours » : accepté seulement entre deux tournées permanentes non démarrées.
5. Lot de 3 points dont 1 livré : rien n'est modifié.
6. **Deux requêtes vraiment simultanées** sur le même point vers deux tournées : une seule réussit, le point n'existe qu'une fois.
7. OSRM en panne : point à la fin, `position_estimee: false`.
8. La préparation et ses lignes suivent le point ; pour un échec, elles sont copiées.
9. Source terminée : échec accepté, point livré refusé.
10. `depart` tardif : point retiré non recréé, point ajouté créé, point ajouté par le chauffeur conservé.
11. `arrivee`, livraison et chargement tardifs sur un point déplacé : preuve conservée, point retiré de B ; si B y est déjà arrivé, les deux passages restent.
12. Échec replanifié vers B, puis nouvelle arrivée dans A : le point reste dans B (B3).
13. Deux affectations le même jour : chaque tournée est liée à la bonne.
14. `tours.points` : `inchange`, nouvelle révision, retraits explicites, préparation, tournée d'un autre chauffeur refusée.
15. Chauffeur, préparateur, sans CSRF, « Voir en tant que », autre entreprise : refusés.

**`tests/LettreVoitureTest.php`**
1. Chaque mention obligatoire retirée une par une : 422 `LV_INCOMPLETE` et la bonne entrée dans `manquants`.
2. SIREN (clé de Luhn), TVA, immatriculations nouvelle et ancienne.
3. Priorité des valeurs : chauffeur, bureau, dépôt. Priorité des quantités : saisie, chargement, déplacement, préparation.
4. Mêmes données : même lettre. Données changées : nouveau numéro, ancienne `remplacee`.
5. Générations simultanées : numéros uniques et qui se suivent.
6. Lettre d'un point : aucun autre client dans `donnees` ni dans le PDF.
7. PDF : commence par `%PDF-`, bon type et bon nom de fichier, 1, 12 et 50 points, accents, « œ », « € » et caractères hors Windows-1252 sans erreur.
8. Suppression de la tournée : la lettre reste.
9. Droits : lettre d'un autre chauffeur, autre entreprise, préparateur, sans session.
10. Signature et heure de livraison affichées sans changer `donnees`.

**`tests/zone-bureau.test.mjs`** : tailles 1366×625, 1366×768, 1440×780, 1536×730 et 1920×950, avec et sans grande taille mémorisée. Boutons « Ajouter (N) » et « Affecter » entièrement visibles et réellement cliquables, seule la liste défile. Vérifie aussi un écran mobile.

**`tests/deplacement-points.test.mjs`** : `fusionnerArrets()` (ajout à la bonne position, retrait explicite, arrêts faits intacts, réponse vide sans effet), fusion suspendue pendant « Réorganiser » et une livraison, panneau (raisons grisées, encadré camion, portée, annulation), présence du bouton dans chaque écran prévu.

**`tests/lettre-voiture.test.mjs`** : parcours d'un profil vide à la lettre, quantités conservées à la réouverture, pas de fausse alerte de changement, ouverture hors ligne d'une lettre créée avant le départ, copies vidées à la déconnexion.

**Migrations** : 023 et 024 (et 025 s'il y en a une) lancées deux fois sans erreur ; application utilisable sans elles.

### 3.2 Passe complète
1. Lance `node scripts/tests-complets.mjs`.
2. Une ancienne suite échoue : si le comportement a changé volontairement en V1.6, adapte le test et note la raison. Sinon c'est une régression : corrige le code.
3. Relance la passe complète après la dernière correction. **Seul ce dernier résultat compte.**

### 3.3 Contrôle visuel
Captures (ordinateur 1366×768 et mobile 390×844) : Ajouter des points, Déplacer, résultat de la Répartition, En direct, Réglages chauffeur, aperçu de la lettre. Convertis aussi en images un PDF de 12 points et un PDF d'un seul point, et regarde-les.

---

## 4. Compte rendu unique
1. Verdict en une phrase : prêt ou non pour la recette de Hamdi.
2. Tableau de B1 à B9 et M1 à M15 : confirmé ou non, corrigé ou non, commit, test qui le couvre.
3. Autres défauts trouvés.
4. Dernière passe complète : suites OK, en échec, bloquées, ignorées. Une suite ignorée (MySQL arrêté, par exemple) **n'est pas une suite réussie**.
5. Tests adaptés, avec la raison.
6. Ce qui n'a pas pu être vérifié. Ne marque jamais « OK » une chose non exécutée.
7. Liste de contrôle pour Hamdi sur ses vrais téléphones : partage du PDF sur iPhone et Samsung, mode avion, point déplacé entre deux téléphones en moins de 60 s, notification reçue.
8. Migrations à appliquer et fichiers à déployer.

Mets à jour `CHANGELOG.md` et l'en-tête de `docs/TESTS.md`, puis fais le commit final.
