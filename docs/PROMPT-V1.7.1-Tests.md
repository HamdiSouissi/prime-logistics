# Prime Logistics V1.7.1 : phase de tests des huit types de livraison

Dossier `C:\laragon\www\prime-logistics-v1.1`, branche `v1.7.1`, point de départ : commit `90534d5` (assets v287). Le développement des types est terminé, la phase de tests est donc ouverte.

**Mission** : corriger deux défauts connus, tester chaque type du début à la fin, corriger ce que les tests trouvent, puis obtenir une passe complète verte.

Les huit types : Produits frais, Dépose avec bon de livraison, Colis, Restauration / CHR, Pharmacie, Palettes, Collecte, Personnalisé.

## 0. Règles

1. Lis `AGENTS.md`, puis les 10 premières lignes de `docs/TESTS.md`. Fais `git status` : seul `docs/PROMPT-V1.7.1-Tests.md` peut être nouveau, ajoute-le à ton premier commit. S'il y a autre chose, arrête-toi et liste-le.
2. Ne lis, n'affiche et ne modifie jamais `config/config.php`. Utilise `PRIME_LOGISTICS_CONFIG` avec une configuration de test.
3. Bases de test seulement : `prime_logistics_test` pour les suites, `prime_logistics_maquette` pour les captures. Jamais la base principale.
4. Aucun vrai appel à Stripe, TomTom, Gemini ou au serveur push, et aucun vrai e-mail : faux services locaux.
5. Aucun `git push`, aucune fusion dans `master` : elle déploie en production.
6. N'affaiblis jamais un test pour le faire passer. Ne touche pas à `tests/archive/`.
7. Un défaut trouvé : écris le test qui échoue, corrige le code au plus court, vérifie qu'il passe. Aucune nouvelle fonction, aucun changement de design. Si la règle métier n'est pas claire, note la question et continue.
8. **Les données passent par les vraies routes et les vrais écrans.** N'injecte pas de fausse réponse dans `livraison.fiche` ou une autre route pour prouver un parcours. Une fausse réponse reste permise pour simuler une panne.
9. Un commit par lot. Après chaque lot, mets à jour `docs/RAPPORT-V1.7.1-Tests.md` : cas, résultat, suite qui le couvre, défaut corrigé. Si ta session s'arrête, reprends à partir de ce fichier.
10. Trois résultats possibles : **exécuté OK**, **exécuté en échec**, **non exécuté**. Une relecture du code n'est pas un test.

Les suites suivent le modèle de `tests/LivraisonPreuvesTest.php` et des `*.test.mjs`. `scripts/tests-complets.mjs` les lance automatiquement et arrête chaque suite après 4 minutes : une suite par type, coupée en deux si elle est trop longue.

## Lot 1 : deux corrections et point de départ

Dans `etatUniteCollecte()` (`public/assets/js/livraison/code-collecte.js`) :

1. **Unité abîmée, puis introuvable ou remise à un tiers.** Aujourd'hui, « Réserve » cache l'état au dépôt. Attendu : statut « Introuvable » ou « Remise à un tiers », et la réserve en description (colonne Motif du PDF).
2. **Code touché sans texte après** (« EN-AAAAA : »). Aujourd'hui, l'unité reste « Enlevée ». Attendu : statut « Réserve », description « Sans précision ». Même résultat sur le bordereau du téléphone (`collecte-bordereau.js`) et du serveur (`BordereauService.php`).

Lance ensuite `node scripts/tests-complets.mjs` une première fois et note le résultat. La dernière passe connue, avant les nouveaux types, était de 107 suites OK sur 107. Pour chaque suite en échec, dis si le comportement a changé exprès (adapte le test, avec la raison) ou si c'est une régression (corrige le code).

## Lot 2 : socle commun (`ActivitesTest.php`, `activites.test.mjs`)

- Migrations 001 à 032 sur une base vide, puis une deuxième fois. Migrations 026 à 032 sur une base arrêtée à la 025 et déjà remplie : aucune donnée changée.
- Les huit types sont disponibles. Le forfait exigé par chaque type est contrôlé par le serveur, pas seulement caché à l'écran.
- Changement de type refusé pendant une tournée en cours. Aller-retour entre deux types : protocoles et réglages personnalisés intacts.
- Une livraison ouverte garde sa définition jusqu'à la fin, même si les paramètres changent.
- Une ancienne fiche garde les mots de son type après un changement d'activité.
- Mêmes cas donnés au moteur PHP et au moteur JavaScript (conditions, seuils, étapes obligatoires, extraction des défauts) : mêmes réponses.
- Téléphone hors ligne avec une ancienne configuration en cache : aucun écran vide.

## Lot 3 : le parcours complet, pour chacun des huit types

Pour chaque type, et pour ses deux types de points quand le déroulé est différent :

1. Au bureau : choisir le type, créer ou importer les données du jour, créer la tournée, l'affecter.
2. Sur le téléphone : charger si le type a un chargement, démarrer, livrer ou collecter jusqu'au verrouillage, terminer la tournée. La Collecte finit par le déchargement au dépôt.
3. Un arrêt en échec avec motif et note, puis l'annulation de l'échec.
4. Lire la base : statuts, quantités, motifs, photos et signature sont exacts.
5. Ouvrir la fiche sur le téléphone, au bureau et en PDF : les trois disent la même chose que la base. Ouvrir aussi En direct, Historique, Statistiques, et la lettre de voiture pour les types qui en ont une.
6. **Refaire la tournée entière sans réseau**, fermer et rouvrir l'application au milieu, puis se reconnecter : rien n'est perdu ni en double, photos et signature comprises.
7. Envoyer deux fois la même livraison, puis les envois dans le désordre : même état final, une seule notification.
8. Un autre chauffeur, une autre entreprise, un préparateur et le mode « Voir en tant que » : aucune lecture ni écriture interdite n'est acceptée.

À chaque écran, en 390 × 844 et 1440 × 900 : aucune erreur dans la console, aucun `undefined`, `null`, `NaN`, `[object Object]` ou « 0/0 », aucun mot d'un autre type, aucun bouton coupé ou caché.

## Lot 4 : les cas propres à chaque type

Exécute **tous** les cas écrits à la fin de chaque consigne. Donne-leur un numéro dans le rapport.

| Type | Suite | Cas à exécuter |
|---|---|---|
| Produits frais | `LivraisonPreuvesTest.php`, `produits-frais.test.mjs` | Chargement, périmés, bon de livraison modifié avec motif, signature, préparateur : même comportement qu'en 1.7.0 |
| Dépose | `DeposeTest.php` | Dépose avec un bon de livraison, avec et sans écart |
| Colis | `ColisTest.php`, `colis.test.mjs` | Les 5 cas de `PROMPT-V1.7.0.1-Colis.md` (lot 6) ; les six modes de remise ; fin sans signature |
| Restauration | `RestaurationTest.php`, `restauration.test.mjs` | Les 10 cas de `PROMPT-V1.7.0.2-Restauration.md` (lot 5) |
| Pharmacie | `PharmacieTest.php`, `pharmacie.test.mjs` | Les 12 cas de `PROMPT-V1.7.0.3-Pharmacie.md` (lot 5) |
| Palettes | `PalettesTest.php`, `palettes.test.mjs` | Les 13 cas de `PROMPT-V1.7.0.4-Palettes.md` (lot 5) |
| Collecte | `CollecteTest.php`, `collecte.test.mjs` | Les 16 cas de `PROMPT-V1.7.0.5-Collecte.md` (lot 5) ; les deux corrections du lot 1 |
| Personnalisé | `PersonnaliseTest.php`, `personnalise.test.mjs` | Les 15 cas de `PROMPT-V1.7.0.6-Personnalise.md` (lot 6) ; les 9 contrôles de `PROMPT-V1.7.0.6-Correctifs-2.md` |

Exécute aussi tous les cas de l'annexe, à la fin de ce fichier : ils n'ont jamais été vérifiés jusqu'au bout pendant le développement.

## Lot 5 : purges

`scripts/purge.php` et `scripts/purge-medias.php` changent de base avec `--name=`, mais effacent toujours les fichiers du dossier `storage` du projet où ils se trouvent. Ne les lance donc jamais à la main dans le dossier de travail. `tests/PurgeTest.php` peut tourner dans la passe complète : sa base ne contient aucune photo, elle ne nettoie que des caches et de vieux journaux.

Copie le projet hors du dossier de travail, **sans copier** `config/config.php`. Ces scripts lisent toujours `config/config.php` : crée dans la copie un nouveau fichier qui pointe vers une base réservée à cet essai. Donne à la copie son propre `storage`, avec de fausses photos. Affiche le chemin complet avant chaque lancement et vérifie que c'est celui de la copie. Teste ensuite :
- chaque type garde ses données et ses photos pendant la durée prévue, Pharmacie comprise ;
- une suppression ne touche jamais une autre entreprise ;
- un bordereau disparaît avec sa livraison.

## Lot 6 : contrôle visuel

Avec de vraies livraisons créées par les parcours du lot 3, fais une capture par type de la feuille du chauffeur, de la fiche au téléphone, de la fiche au bureau et de l'écran du bureau propre au type. Convertis en image un PDF de fiche par type, un bordereau et une lettre de voiture avec trois réserves longues. **Ouvre et regarde chaque image** : texte coupé, chevauchement, colonne vide, accent cassé. Range-les dans `tests/output/v1.7.1/`.

## Lot 7 : passe finale

1. ESLint `no-undef` sur tout `public/assets/js` : zéro erreur. `php -l` et `node --check` sur les fichiers modifiés.
2. Si un fichier servi a changé : assets +1, une seule fois (`index.php` et `sw.js`).
3. `node scripts/tests-complets.mjs` en entier, **après la dernière correction**. Seul ce résultat compte. Une suite ignorée ou bloquée n'est pas réussie.
4. `CHANGELOG.md` (entrée 1.7.1), en-tête de `docs/TESTS.md`, rapport à jour, commit local.

## Compte rendu

1. Verdict en une phrase : prêt ou non pour les essais de Hamdi sur téléphone.
2. Un tableau par type : cas prévus, exécutés OK, en échec, non exécutés.
3. Défauts trouvés : gravité, cause, commit, test qui les couvre.
4. Anciens tests adaptés, avec la raison.
5. Première et dernière passe complète : nombre de suites, OK, en échec, bloquées.
6. Tout ce qui n'a pas été exécuté, et pourquoi.
7. Questions métier en attente.
8. Essais à la main pour Hamdi, 15 étapes au plus : scan avec la vraie caméra (code-barres, DataMatrix, étiquette SSCC), tournée en mode avion, notifications, bordereau reçu dans une vraie boîte mail, PDF imprimés.

Attends ensuite l'accord de Hamdi. La mise en production se prépare après.

## Annexe : cas restés en attente pendant le développement

**Restauration**
- « Écarts BL » donne le même nombre dans les statistiques, En direct, le résumé du chauffeur et le PDF. Produit seulement ajouté sur place : 0. Une quantité modifiée et un produit ajouté : 1. Aucun écart : 0.
- Le lien « Voir ses consignes » de la fiche point ouvre le bon client.

**Pharmacie**
- Appui long sur un scellé, photo d'un échec, lettre de voiture, libellé « Retours » en fin de tournée.
- Scellé rompu au scan et à l'étape A ; ses boutons redeviennent actifs après une erreur d'enregistrement.
- Bac refusé à l'étape A, puis scanné, choisi « Remis » ou signé à l'étape B : il reste refusé. Même résultat pour un bac refusé à la main avec un motif de température ou de scellé.
- Bac ajouté dans une zone refusée : il n'est pas remis.
- Bac d'une autre tournée ajouté hors ligne : la livraison se verrouille. S'il est refusé puis rendu, `rendu_le` est écrit.
- Double appui sur « Laisser au dépôt » ou « Charger avec signalement » : un seul signalement. Bac laissé puis chargé : le signalement suit la nouvelle décision.
- « Température à chaque arrêt » coupée, puis 9,4 °C saisi : signalement exigé et envoyé.
- Bac surveillé signé, puis refusé pour température : sa signature disparaît de la fiche.
- « Rendre les bacs » depuis la fin de tournée. Bacs rendus hors ligne, écran rouvert : toujours rendus. Bac rendu puis rechargé le même jour : de nouveau « à rendre ».
- Scellé « Rompu » à l'arrivée, feuille fermée puis rouverte, bac scanné, livraison signée : « Rompu » dans la fiche et le PDF.
- Export des signalements et « Traiter » depuis En direct.

**Palettes**
- Plus de 30 réserves à traiter : les chiffres du jour affiché restent justes, y compris pour un jour passé.
- Tournée planifiée : son vrai nom partout. Une tournée libre garde le sien.
- Support nommé « Perdues », ou 12 supports visibles : message clair, rien n'est perdu.
- Seuil d'attente changé pendant qu'En direct est ouvert : pris en compte.
- Code SSCC précédé d'un caractère invisible : reconnu.
- Palette « Livrée », envoyée, puis « Manquante » avant la signature : « Manquante » en base.
- Modèle Excel, export des réserves, bouton « Appeler », dépassement de la charge utile, fiche du chauffeur.
- Lettre de voiture avec 0, 3 et 20 réserves, dont la page « Réserves (suite) ».

**Collecte**
- Échec déclaré par le chauffeur : le motif s'affiche dans Collectes, juste après la fin de tournée.
- Poids 12,75 kg et 400 g exacts sur la fiche, le PDF et le bordereau.
- Renvoi du bordereau ; écart ouvert puis unité retrouvée ; série modifiée à partir de la 1re ou de la 2e semaine ; reprogrammation ; import CSV.

**Colis**
- Un seul arrêt, en échec : la fin de tournée affiche « Colis remis 0 sur 1 » et « Livrées 0 ».

**Personnalisé**
- Livraison ouverte avant une publication, terminée hors ligne avec l'ancienne version.
