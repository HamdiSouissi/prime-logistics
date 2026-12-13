# Prime Logistics — V1.4 · Phase de tests complète

Branche `v1.4`, dossier `C:\laragon\www\prime-logistics-v1.1`. Lis `AGENTS.md` et respecte-le : **base de TEST uniquement** (jamais la base principale), `config/config.php` interdit (ni lu, ni affiché, ni modifié), un commit par lot, **jamais de `git push`**.

Le développement de la V1.4 est terminé. **Tu ne changes aucune fonctionnalité.** Tu ne modifies du code applicatif QUE pour corriger un défaut révélé par un test, et chaque correction est signalée dans le compte rendu.

## Règles absolues
1. **Un test n'est jamais affaibli** : pas d'assertion retirée, pas de valeur attendue changée pour coller au résultat, pas de test sauté ou commenté. Si un test échoue, la cause se cherche dans le code.
2. **Seule exception : un comportement changé volontairement en V1.4** (liste en section 0). Si un test ancien vérifie l'ancien comportement, tu mets à jour son attente vers le **nouveau comportement décrit ici**, et tu le notes dans le compte rendu (fichier, ligne, ancienne attente → nouvelle attente, numéro du point de la section 0). Rien d'autre ne justifie de modifier une attente.
3. Si une correction demande une décision métier, tu t'arrêtes et tu poses UNE question courte.
4. `tests/archive/` : jamais lancé, jamais corrigé.
5. Avant de commencer : `git status` doit être propre (derniers commits : le correctif « Supprimer » du mode sélection et les menus « ⋯ » dans l'île). Sinon, arrête-toi et dis ce qui n'est pas commité.

---

## 0. Comportements changés volontairement en V1.4 (référence pour la règle 2)
- **0.1 Île de notifications (ordinateur, admin/dispatcher, fenêtre ≥ 1024 × 600)** : `notifierBureau()`, `showToast()`/`show()` vers le bureau, `afficherCapsuleActivite()`, `confirmDialog()`, `ouvrirAlerte()` **sans `corps`** (quel que soit le nombre de boutons ; 3 boutons ou `actionsAlign: 'stack'` → boutons empilés) et les menus « ⋯ » du Planning (`menuIle`) s'affichent dans une capsule unique `#ile-bureau-root .ile` centrée en haut. Plus de `.lg-notification` en haut à droite, plus de `.lg-act-overlay`, plus de `.lg-alert-backdrop` pour ces alertes simples sur ordinateur. Sur mobile admin/dispatcher et chez le chauffeur : comportement d'avant, inchangé. (Spécification : `docs/PROMPT-Antigravity-V1.4-Ile-Notifications-Bureau.md`.)
- **0.2 Page d'accueil admin/dispatcher** : l'onglet **Tournées** (`SCREENS.TOURTYPES`) au lieu du Planning (connexion, démarrage, « Revenir » après « Voir en tant que »). Préparateur → Préparation, chauffeur → inchangé.
- **0.3 Carte de l'onglet Tournées (bureau)** : un tracé routier par tournée type, à la couleur de la tournée (`couleurTournee`), du dépôt au dépôt, dans le calque `tracesTourTypesLayer` de `map.js`, masqué par « Afficher les tracés des tournées ».
- **0.4 En direct** : une tournée `terminee` n'a plus de carte dans la liste ; les chiffres « Livrées » / « Échecs » du jour les comptent toujours ; message « Toutes les tournées du jour sont terminées. » quand il n'en reste aucune autre.
- **0.5 Menus de la barre du haut** : classes `pl-anim-entree` à l'ouverture (y compris au passage d'un menu à l'autre au survol), `pl-menu__item--choisi` puis `pl-anim-sortie` à la fermeture ; curseur `pointer` sur les éléments cliquables.
- **0.6 Onglet Tournées** : mode « Sélectionner » + suppression groupée (`docs/PROMPT-Antigravity-V1.4-Tournees-Selection-Suppression.md`).
- **0.7 Alertes de Préparation, Produits, Paramètres de livraison** : elles passent maintenant `boutons` (avant : `actions`, ce qui donnait une alerte sans bouton).
- **0.8 Toute la V1.4 « Livraison & preuves »** est nouvelle : sa référence est `docs/PROMPT-Antigravity-V1.4-Livraison-Preuves.md` (et `docs/SPEC-V1.4-Livraison-Preuves.md` s'il existe). Ne les lis pas en entier : cherche avec `rg -n` uniquement les sections utiles pour écrire un test.

---

## T1 — Passe complète initiale (état des lieux)
Commandes : 10 premières lignes de `docs/TESTS.md`. Lance :
```
node scripts/tests-complets.mjs
```
Copie le résumé `tests/output/tests-complets.txt` dans ton compte rendu **tel quel** (avant toute correction). Ne corrige rien pendant cette étape.

## T2 — Corriger les échecs
Pour chaque suite en ÉCHEC ou BLOQUÉE (lis seulement son journal `tests/output/tests-complets-<suite>.log`) :
1. Trouve la cause.
2. Code fautif → corrige le CODE. Ancienne attente contredite par un point de la section 0 → applique la règle 2. Test qui dépend d'un service externe absent en local (OSRM, TomTom, Gemini, OpenWeatherMap) alors qu'un simulacre existe déjà dans `tests/support/` → utilise le simulacre, ne crée pas de clé.
3. Relance uniquement la suite concernée : `node scripts/tests-complets.mjs <NomDeLaSuite>`.
4. Les 2 échecs anciens connus de `PwaTest.php` (règles de style sur `loader.css` et `chauffeur-lg.css`, cf. `docs/TESTS.md`) : corrige-les dans le CSS si c'est possible **sans changement visuel** ; sinon, laisse-les et explique pourquoi.
Commits : un par groupe logique, par ex. `fix(v1.4): <ce qui est corrigé>` et `test(v1.4): attentes mises à jour pour <point 0.x>`.

## T3 — Nouveaux tests V1.4 (sur le modèle des suites existantes, sans réseau réel)
Écris ces suites. Base de TEST uniquement (fixtures existantes : `tests/support/home-fixture.php`, base dédiée). Une suite PHP s'écrit comme `tests/V13ServeurTest.php` ; une suite JS comme `tests/historique-suppression.test.mjs` (Node pur) ou `tests/v12-planning.test.mjs` (Playwright).

1. **`tests/LivraisonPreuvesTest.php`** (serveur, `src/Api/Metier/Livraison.php`, `Preparation.php`, `Produits.php`, `Medias.php`, migration `020_livraison_preuves.sql`) — un contrôle par règle, au minimum :
   - la migration 020 s'applique sur une base vide puis une seconde fois sans erreur ;
   - protocole Magasin : les étapes doivent être validées dans l'ordre (chargement → A → B ⇄ C → D) ; une étape hors ordre est refusée ; **après validation de D, toute modification est refusée par le serveur** ;
   - protocole Boutique : A → B → C (signature) ;
   - une photo ou une signature trop lourde ou d'un type non image est refusée ; un fichier d'une autre entreprise n'est jamais lisible ;
   - Préparateur : peut préparer une tournée planifiée non démarrée (y compris aujourd'hui), **ne peut plus modifier** une préparation dès que la tournée est démarrée ; n'a accès à aucune route admin ;
   - catalogue produits : import `code_barres;libelle` (lignes valides / invalides comptées), doublon de code-barres refusé, produit désactivé non proposé ;
   - droits : chauffeur ne voit que ses tournées ; dispatcher et admin voient le résumé de livraison ; une autre entreprise ne voit rien (UUID inter-entreprises).
   Si une règle ci-dessus ne correspond pas au code, **ne change pas le code tout de suite** : décris l'écart et pose UNE question.
2. **`tests/ile-bureau.test.mjs`** (Playwright, 1440 × 900, admin connecté sur base de test ou écrans moqués comme les autres suites bureau) :
   - un `notifierBureau()` → une seule `.ile` visible, centrée horizontalement (± 2 px), `top` ≈ 5 px, aucune `.lg-notification` ;
   - 3 messages d'affilée → jamais plus d'une `.ile` ; pastille `.ile-plus` « +2 » puis « +1 » ;
   - `ouvrirAlerte({ titre, boutons: [cancel, destructive] })` → `.ile--confirmation`, focus sur le bouton gris, Échap déclenche `cancel` ; `ouvrirAlerte` avec `corps` → toujours `.lg-alert-backdrop` ; `ouvrirAlerte` avec 3 boutons → `.ile__conf-actions--pile` ; `menuIle({ actions })` → une `.ile__menu-item` par action, Échap = Annuler ;
   - `confirmDialog()` résout `true` / `false` selon le bouton ;
   - `afficherCapsuleActivite()` → variante chargement puis `succes()` → variante succès dans la même capsule ;
   - à 390 × 844 (même compte) : aucune `.ile`, ancien comportement ;
   - `prefers-reduced-motion: reduce` : l'île s'ouvre et se ferme sans erreur.
3. **`tests/tournees-accueil.test.mjs`** (Playwright) : après connexion admin → écran Tournées ; préparateur → Préparation ; chauffeur → inchangé ; sur l'onglet Tournées, la carte contient au moins une polyligne par tournée type ayant des points connus (tronçons simulés) avec la couleur de `couleurTournee` ; décocher « Afficher les tracés » les masque.
4. **`tests/tournees-selection.test.mjs`** (Playwright) : « Sélectionner » → ronds, « Tout sélectionner » coche les lignes visibles de la recherche, compteur exact, Échap sort ; suppression de 2 tournées dont une `TOURTYPE_PLANNED` (réponse simulée) → 1 supprimée, l'autre reste cochée, message « 1 tournée supprimée » avec « Prévue au planning : … ».
5. **`tests/menubar.test.mjs`** (existant) : ajoute — ouverture → `pl-anim-entree` ; passage au survol vers un autre menu → le nouveau a `pl-anim-entree`, l'ancien est caché immédiatement ; clic sur un élément → `pl-menu__item--choisi` puis panneau caché après ~400 ms ; `prefers-reduced-motion` → aucune de ces classes.
6. **`tests/en-direct-terminees.test.mjs`** (Node pur ou Playwright, données `live.today` simulées) : une tournée `terminee` n'a pas de carte ; « Livrées » compte ses livraisons ; toutes terminées → « Toutes les tournées du jour sont terminées. ».
Commit : `test(v1.4): livraison & preuves, île de notifications, accueil Tournées, sélection, menus, En direct`.

## T4 — Passe complète finale
```
node scripts/tests-complets.mjs
```
Objectif : **toutes les suites OK**. Copie le nouveau `tests/output/tests-complets.txt` tel quel dans le compte rendu. Mets à jour le haut de `docs/TESTS.md` (date, état V1.4, nouvelles suites et leur résultat) en remplacements ciblés.
Commit : `docs(tests): état V1.4`.

## T5 — Contrôle visuel (une seule passe, Playwright, base de TEST)
Captures dans `tests/output/v14-*.png` (remplace les anciennes), 1440 × 900 sauf mention :
| Capture | Ce qui doit se voir |
|---|---|
| `accueil-tournees` | Arrivée admin sur Tournées, tracés colorés de chaque tournée sur la carte |
| `ile-info` | Île de verre clair au centre de la barre de menus, carte visible à travers |
| `ile-confirmation` | Confirmation dans l'île, 2 boutons pleine largeur, voile léger |
| `ile-file` | Pastille « +2 » à droite de l'île |
| `menu-fichier` | Menu Fichier ouvert (fin d'animation) |
| `tournees-selection` | Mode sélection : ronds, barre du bas « 2 tournées sélectionnées » |
| `en-direct` | Liste sans tournée terminée |
| `chauffeur-livraison-b` | Chauffeur 390 × 844 : étape B de la feuille de livraison (Magasin) |
| `chauffeur-signature` | Chauffeur 390 × 844 : écran de signature |
| `preparateur` | Préparateur 390 × 844 : calendrier avec tournées « À préparer » |
| `mobile-admin` | Admin 390 × 844 : aucune île, notifications d'avant |
Pour chaque capture : « conforme » ou l'écart constaté (sans corriger le design : signale seulement).

## Compte rendu final (`/pl-rapport`), court
- T1 : résumé initial tel quel ;
- T2 : chaque défaut trouvé → cause → correction (fichier) ; chaque attente mise à jour (règle 2, point 0.x) ;
- T3 : nombre de contrôles par nouvelle suite ; écarts trouvés entre la spécification et le code (avec la question posée s'il y en a une) ;
- T4 : résumé final tel quel ;
- T5 : liste des captures, « conforme » ou écart ;
- **liste complète des fichiers à déposer sur IONOS** pour passer la production de la V1.3.x à la V1.4 (tout fichier servi ou PHP modifié depuis le dernier déploiement : `git diff --name-only v1.3.3..HEAD -- public src config/config.example.php database` en excluant `tests/`, `docs/`, `scripts/` de test) et **les migrations SQL à appliquer en production, dans l'ordre** (au minimum `020_livraison_preuves.sql` ; vérifie s'il y en a d'autres non encore appliquées depuis la V1.3.3) ;
- tout écart par rapport à ce document.

Ne pousse rien. Hamdi poussera `v1.4` lui-même.
