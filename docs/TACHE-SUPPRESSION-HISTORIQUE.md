# Tâche V1.3.x — Suppression de tournées depuis l'Historique (v130 → v131)

Branche : `v1.3.1` · Aucun push GitHub · Un commit local par lot · Heures en 24 h ·
Valable sur ordinateur et mobile (admin / dispatcher).

## Consigne d'origine (référence absolue)

FONCTION V1.3.x (v130 → v131) — Supprimer des tournées depuis l'Historique (une ou plusieurs, quel que soit leur statut)

Dossier : C:\laragon\www\prime-logistics-v1.1 (branche v1.3.1). Un commit local par lot, ne rien pousser sur GitHub. N'invente aucun élément de design ni aucun texte : tout est décrit ci-dessous. Heures en 24 h. Valable sur ordinateur ET sur mobile (admin / dispatcher).

CONTEXTE (état actuel du code)
- Écran : public/assets/js/screens/historique.js. Les lignes viennent de `historique.tournees` (src/Api/Metier/HistoriqueEncadrement.php) et sont de deux types :
  • `type: 'tournee'` → une ligne de la table `tournees` (statuts affichés : terminee, incomplete, en_cours, pas_partie) ;
  • `type: 'affectation'` → une affectation `statut = 'non_faite'` sans tournée (statut affiché « Non faite »).
- Aujourd'hui, seule une tournée LIBRE (tournée type ponctuelle) TERMINÉE peut être supprimée : bouton « Supprimer » dans `hi-libre-actions` du détail → `confirmerSuppressionTourneeLibre()` → action `tourneelibre.supprimer` (src/Api/Metier/TourneeLibre.php l.456) qui refuse tout le reste (409 CANNOT_DELETE).
- Base (001_init.sql) : `arrets` et `pauses` → ON DELETE CASCADE sur tournees ; `evenements.tournee_id` → ON DELETE SET NULL ; `tournees.affectation_id` → affectations ON DELETE SET NULL ; `notifications.affectation_id` sans clé étrangère.
- PIÈGE À ÉVITER : si on supprime seulement la ligne `tournees`, l'affectation liée reste ; `StatutTourneeService::cloturerPassees` peut la passer en `non_faite` et la tournée RÉAPPARAÎT dans l'Historique en « Non faite » (requête `HistoriqueRepository::nonFaites`). Pour une tournée du jour, l'appli chauffeur pourrait aussi la recréer depuis l'affectation. Il faut donc supprimer la tournée ET son affectation.

OBJECTIF
1. Dans la liste de l'Historique : mode sélection pour choisir une ou plusieurs tournées et les supprimer, avec confirmation « Voulez-vous supprimer les N tournées sélectionnées ? » + boutons « Annuler » / « Confirmer ».
2. Dans le détail d'une tournée : bouton « Supprimer » avec la même confirmation.
3. Toutes les lignes sont supprimables : terminées, incomplètes, en cours, pas parties, non faites, tournées types ET tournées libres.

═══════════════════════════════════════════════
LOT 1 — Serveur
═══════════════════════════════════════════════
1. Nouveau service src/Services/SuppressionHistoriqueService.php (constructeur `(PDO $pdo, string $entrepriseId)`), méthode
   `supprimer(array $elements): array` où `$elements = [['type' => 'tournee'|'affectation', 'id' => string], …]`.
   Dans UNE transaction (rollback complet si une erreur SQL survient) :
   a. type 'tournee' : lire la tournée (entreprise_id + id) avec affectation_id, tournee_type_id, chauffeur_id, date, statut, fin_reelle, et tt.ponctuelle.
      Supprimer dans cet ordre : evenements (tournee_id), pauses, arrets, la ligne tournees, puis l'affectation liée (affectation_id non nul) et les notifications de cette affectation (`notifications.affectation_id`).
   b. type 'affectation' : supprimer l'affectation (entreprise_id + id) seulement s'il n'existe AUCUNE tournée avec `affectation_id = id` (sinon la traiter comme la tournée correspondante, cas a), puis ses notifications.
   c. Pour chaque tournee_type_id touché dont la tournée type est ponctuelle : la supprimer si plus aucune affectation ni tournée ne la référence (même règle que tourneelibre.supprimer, `AND ponctuelle = 1`). Ne jamais supprimer une tournée type normale ni ses points.
   d. Vérifier dans database/migrations TOUTES les autres colonnes `tournee_id` / `affectation_id` (suivi direct, positions, conflits…) et les nettoyer de la même façon si elles existent.
   e. Un id introuvable (déjà supprimé, autre entreprise) est ignoré et compté dans `introuvables`, sans faire échouer le lot.
   Retour : `['supprimees' => int, 'introuvables' => int, 'chauffeurs_prevenus' => int]`.
2. Prévenir le chauffeur : pour chaque élément supprimé dont la date est aujourd'hui ou plus tard ET qui n'est pas terminé (en_cours, pas_partie, affectation à venir), envoyer au chauffeur la même notification « supprimée » que `planning.unassign` (réutiliser exactement le code existant : notification en base + push). Rien pour une tournée passée ou terminée.
3. Nouvelle action `historique.supprimer` (src/Api/Metier/HistoriqueEncadrement.php) :
   - `$sessionOuRefusee(['admin', 'dispatcher'])` ;
   - entrée `{ elements: [{ type, id }] }` ; 422 si vide, si plus de 200 éléments, ou si un type n'est ni 'tournee' ni 'affectation' ;
   - appelle le service, renvoie son résultat avec Response::success.
4. `tourneelibre.supprimer` : garder l'action (compatibilité) mais la faire passer par le service, et retirer la restriction « terminée seulement ».
5. Tests PHP : nouveau tests/HistoriqueSuppressionTest.php (partie MySQL sautée proprement si la base est absente, comme les autres tests) :
   - supprimer une tournée terminée → absente de `historique.tournees`, ses arrets/pauses supprimés, evenements supprimés, affectation supprimée ;
   - supprimer une tournée EN COURS du jour → supprimée + notification « supprimée » créée pour le chauffeur ;
   - supprimer une affectation non faite → absente de l'historique ;
   - après suppression d'une tournée passée, appeler `cloturerPassees` puis `historique.tournees` → elle NE réapparaît PAS en « Non faite » ;
   - tournée libre : la tournée type ponctuelle est supprimée quand plus rien ne la référence ; tournée type normale : jamais supprimée ;
   - lot mixte de 3 éléments dont 1 id inconnu → supprimees = 2, introuvables = 1 ;
   - tests/PermissionsTest.php : `historique.supprimer` en chauffeur → 403.

═══════════════════════════════════════════════
LOT 2 — Interface Historique (historique.js + CSS existante du module hi-)
═══════════════════════════════════════════════
État du module : ajouter `selection: { active: false, ids: new Map() }` (clé `${type}:${id}` → ligne).

2.1 Entrer / sortir du mode sélection
- Barre de titre (liste, pas en détail) : à gauche de « Exporter », bouton texte « Sélectionner », même style que « Exporter ».
- En mode sélection, la barre de titre affiche à droite : « Tout sélectionner » (devient « Tout désélectionner » quand toutes les lignes CHARGÉES sont cochées) puis « Terminé » (graisse 600, #0A84FF). « Exporter » et « Sélectionner » sont masqués.
- « Terminé », Échap, ouverture d'un détail ou changement de filtre → sortie du mode, sélection vidée.

2.2 Lignes en mode sélection
- Chaque ligne affiche à gauche un rond de sélection 22 px : vide = contour 1,5 px #C7C7CC ; coché = rond plein #0A84FF avec coche blanche (trait 2 px). Animation de la coche : échelle .6 → 1 en 160 ms (respecter prefers-reduced-motion).
- Toucher la ligne coche/décoche au lieu d'ouvrir le détail. Ligne cochée : fond rgba(10,132,255,.08).
- Accessibilité : la ligne (bouton) reçoit `role="checkbox"` et `aria-checked="true|false"` en mode sélection (pas de case à cocher imbriquée dans le bouton). Espace / Entrée basculent.
- En mode « Regrouper » (par jour / chauffeur…), même comportement dans chaque groupe.
- Zone tactile ≥ 44 px de haut sur mobile ; le contenu de la ligne se décale de 32 px sans débordement (vérifier 390 px de large).

2.3 Barre d'action (en bas de la fenêtre Historique, mode sélection seulement)
- Barre de verre collée en bas (même matière que les autres barres Liquid Glass, rayon 18 px, marge 12 px, au-dessus du Dock et de la zone sûre iPhone : `padding-bottom: max(12px, env(safe-area-inset-bottom))`).
- À gauche : « Aucune tournée sélectionnée » / « 1 tournée sélectionnée » / « N tournées sélectionnées » (15 px, chiffres tabulaires).
- À droite : bouton pilule rouge « Supprimer » (#FF3B30, texte blanc 600), désactivé (opacité .4) tant que rien n'est coché.
- Entrée / sortie : glissement vertical 220 ms (transitions existantes de lg-animations.js si disponibles).

2.4 Confirmation de suppression multiple (composant `ouvrirAlerte`, icône 'trash')
- Titre : « Voulez-vous supprimer les N tournées sélectionnées ? » (singulier : « Voulez-vous supprimer la tournée sélectionnée ? »).
- Message : « Elles seront définitivement retirées de l'historique. » (singulier : « Elle sera définitivement retirée de l'historique. »)
  Si la sélection contient des tournées en cours, pas parties ou à venir, ajouter une 2e phrase : « N en cours ou à venir : les chauffeurs seront prévenus. » (singulier : « 1 en cours ou à venir : le chauffeur sera prévenu. »).
- Boutons : « Annuler » (role 'cancel') · « Confirmer » (role 'destructive', rouge 600).
- « Confirmer » : bouton désactivé + indicateur d'activité + « Suppression… » ; appel `historique.supprimer` avec `elements` = la sélection ; puis fermer l'alerte.
  • Succès : notifierBureau « N tournées supprimées » (singulier « Tournée supprimée ») ; si `introuvables > 0`, detail « N déjà supprimée(s) ». Animation de sortie des lignes supprimées (hauteur → 0 + fondu, 200 ms), sortie du mode sélection, `charger()`, puis `window.dispatchEvent(new Event('pl:compteurs-dirty'))`.
  • Échec : rien n'est supprimé (transaction) ; notifierBureau « Suppression impossible » ton 'danger', detail = formaterErreurApi(error, 'Réessayez.'), durée 4000 ; la sélection est conservée.

2.5 Suppression d'une tournée depuis son détail
- Dans `blocDetail()`, pour TOUS les statuts (terminée, incomplète, en cours, pas partie, non faite ; tournée type ou libre), ajouter en bas du détail un bouton pleine largeur « Supprimer la tournée » : classe `hi-btn hi-btn--supprimer`, texte #FF3B30, fond verre, sous « Rouvrir la tournée » quand celui-ci est présent.
- Retirer l'ancien bouton « Supprimer » de `hi-libre-actions` (garder « Renommer » et « Réutiliser ») pour ne pas avoir deux boutons Supprimer.
- Remplacer `confirmerSuppressionTourneeLibre` par `confirmerSuppressionDetail(ligne)` :
  titre « Voulez-vous supprimer cette tournée ? » ; message « <Nom de la tournée> · <date courte> sera définitivement retirée de l'historique. » + « <Prénom du chauffeur> sera prévenu. » si elle est en cours, pas partie ou à venir ; boutons « Annuler » · « Confirmer » (rouge 600).
  Appel `historique.supprimer` avec `[{ type: ligne.type, id: ligne.id }]`, puis : fermer l'alerte, `fermerDetail()`, notifierBureau « Tournée supprimée », `charger()`, 'pl:compteurs-dirty'. Échec : même notification d'erreur qu'en 2.4.

═══════════════════════════════════════════════
LOT 3 — Appli chauffeur : tournée supprimée pendant qu'elle est ouverte
═══════════════════════════════════════════════
1. Quand le chauffeur reçoit la notification « supprimée » pour la tournée affichée, OU quand la synchronisation (sync-queue.js) reçoit 404 / NOT_FOUND pour une tournée : retirer la tournée du stockage local, vider de la file d'attente les opérations de cette tournée (ne pas les rejouer en boucle), revenir à l'accueil et afficher la notification de verre existante « Cette tournée a été supprimée par le bureau. ».
2. Suivi en direct : la tournée supprimée disparaît de la carte et de la liste au rafraîchissement suivant (pas d'erreur console).

═══════════════════════════════════════════════
CONTRÔLES DE FIN (à faire toi-même, puis compte rendu)
═══════════════════════════════════════════════
1. npm test + toutes les suites PHP (dont HistoriqueSuppressionTest, PermissionsTest, HistoriqueEncadrementTest, TourneeLibreTest) : 0 échec. Ajouter un test JS (tests/history.test.mjs ou nouveau fichier) pour les textes singulier/pluriel de la confirmation et le libellé du compteur.
2. Sélectionner 3 tournées (1 terminée, 1 non faite, 1 libre) → popup « Voulez-vous supprimer les 3 tournées sélectionnées ? » ; « Annuler » ne supprime rien ; « Confirmer » les retire, notification « 3 tournées supprimées ».
3. Supprimer depuis le détail une tournée EN COURS → disparaît de l'Historique et du Suivi en direct ; sur le téléphone chauffeur connecté, retour à l'accueil avec le message.
4. Recharger l'Historique le lendemain (ou appeler cloturerPassees) → aucune tournée supprimée ne revient en « Non faite ».
5. Mesures à 390×844, 412×915 et 1440×900 : ronds de sélection et barre d'action entièrement visibles, barre au-dessus du Dock, aucun débordement horizontal.
6. Version du cache incrémentée (v131) dans public/sw.js (VERSION et ASSET_VERSION) et public/index.php.
7. Compte rendu : fichiers modifiés/ajoutés (pour le dépôt FileZilla), aucune migration à appliquer (sauf si le point 1.d en révèle une), résultats des tests, captures du mode sélection, de la popup multiple et de la popup du détail.

## Contexte de code vérifié (ne pas relire tout le dépôt)

- `src/Security/Roles.php` : toute action doit être déclarée dans `Roles::ACTIONS` (fail-closed) ; `historique.supprimer` doit aussi figurer dans `Roles::ECRITURE` (CSRF). Rôles : `ENCADREMENT`.
- Notification : `NotificationService::notifier($userId, 'supprimee', $affectationId, $date, $tourneeNom)` ; modèle existant dans `src/Api/Metier/Planning.php` action `planning.unassign` (l.418-485) : écriture en transaction, notification **après** le commit, erreurs de notification journalisées sans annuler.
- Colonnes liées existantes (vérifiées dans `database/migrations/`) : `arrets.tournee_id`, `pauses.tournee_id`, `evenements.tournee_id`, `notifications.affectation_id`, `tournees.affectation_id`, `affectations.id`. Aucune autre colonne `tournee_id` / `affectation_id` (pas de table positions/suivi). Donc aucune migration attendue.
- `tourneelibre.supprimer` (l.456-519) contient déjà la suppression et la règle de nettoyage des tournées types ponctuelles : la déplacer dans le service et retirer le refus `CANNOT_DELETE`.
- UI : `public/assets/js/screens/historique.js` — `etat` (l.50), `changerFiltre` (l.192), `ouvrirDetail` (l.199), `fermerDetail` (l.213), `confirmerSuppressionTourneeLibre` (l.288), `ligneResultat` (l.495), `groupes` (l.523), `blocResultats` (l.546), `blocDetail` (l.661), `renderHistorique` (l.768), `ouvrirHistorique` (l.825), `quitterHistorique` (l.833). La barre de titre accepte un seul nœud `droite` (`barreTitre({ titre, droite })`).
- `ouvrirAlerte` (`public/assets/js/ui/lg-alert.js`) : options `icone: 'trash'`, `titre`, `message`, `boutons` (rôles `cancel` / `destructive`), `onClick({ fermer, bouton })` ; bouton désactivable + `creerIndicateurActivite`.
- `notifierBureau` dans `liquid-glass.js` ; `pl:compteurs-dirty` déjà écouté.
- Textes singulier/pluriel : les placer dans des fonctions pures exportées de `public/assets/js/bureau-format.js` (déjà précaché) pour être testables par Node sans DOM.
- Lot 3 : `notifications.js` (`afficherNotification`, l.81), `sync-queue.js` (gestion des erreurs `tours.sync`, l.267-410), `storage.js` (`saveLiveTour` / `clearLiveTour`), `live-actions.js` (`startLiveTour`, retour accueil), `ui/island.js` (`show`). La chaîne exacte à afficher est « Cette tournée a été supprimée par le bureau. ».
- Cache : `public/sw.js` `VERSION = 'prime-v130'`, `ASSET_VERSION = 'v130'` ; `public/index.php` `$assetVersion = 'v130'`. Passer à `v131` au premier lot qui modifie un fichier servi (Lot 2), puis garder v131 pour le Lot 3.
- Tests : `php tests/<Suite>Test.php`, `npm test`. Config de test sans base : `$env:PRIME_LOGISTICS_CONFIG = (Resolve-Path 'tests/support/config-sans-db.php').Path` ; suite avec base : voir `docs/TESTS.md`.
- Commits locaux : `V1.3.x — Suppression historique : serveur`, `... : interface`, `... : chauffeur`. Jamais de push.

## Suivi

- [ ] Lot 1 — serveur
- [ ] Lot 2 — interface Historique
- [ ] Lot 3 — chauffeur
- [ ] Contrôles de fin et compte rendu
