# Retour — Cycle de vie des tournées : statut unique, clôture fiable, tournée terminée verrouillée

Date : 09/12/2026 · Branche : `v1.3.1` · Commits : 4 (+ adaptation de test), version d'assets v127.

Constat de départ (test prod) : tournée affectée à un chauffeur, tous les points faits, mais
« Fin de tournée » jamais cliqué → **Admin Historique : « En cours »** ; **Chauffeur Historique :
la tournée apparaît** ; **Chauffeur onglet Tournée : la même tournée est toujours ouverte** (re-préparable,
redémarrable). Les vues ne sont pas d'accord et une tournée finie reste modifiable.

---

## Étape 1 — Diagnostic

### 1.1 Schéma réel (avant correctif)

**Table `tournees`** (`database/migrations/001_init.sql:143-172`, complétée par `011`) :
`id` (CHAR(36), UUID fourni par le téléphone), `entreprise_id`, `chauffeur_id` (FK `utilisateurs`,
nullable), `affectation_id` (FK `affectations`, nullable), `tournee_type_id`, `tournee_type_nom`,
`date` (DATE — un jour calendaire), `depart_prevu` (TIME), **`depart_reel` (DATETIME)**,
**`fin_reelle` (DATETIME)**, `retour_depot`, `distance_m`, `conduite_s`, `sur_place_s`, `pauses_s`,
`rouverte_le`, `rouverte_par`, `duree_prevue_s`, `distance_prevue_m`, `fin_prevue`,
`derniere_lat/lng/position_le`, `cree_le`, `mis_a_jour_le`.

→ **Aucune colonne `statut`** et **aucune colonne `date_fin`** : l'état d'une tournée était *dérivé*
de `depart_reel` / `fin_reelle`, et `fin_reelle` faisait office de date de fin.

**Table `affectations`** (`001_init.sql:120-141`) : `id`, `entreprise_id`, `date`, `tournee_type_id`,
`chauffeur_id`, `depart_prevu`, **`statut ENUM('prevue','en_cours','terminee','non_faite')`** (défaut
`prevue`), `ordre_chauffeur_json`, `ordre_modifie_par_chauffeur`, `conflit_ignore`. C'est le statut du
*planning*, pas celui de la tournée réalisée.

**Table `arrets`** (les « points », `001_init.sql:174-204`) : `id`, `entreprise_id`,
**`tournee_id` (FK `tournees` — le lien tournée ↔ points)**, `lieu_id`, `position`,
**`statut ENUM('prevu','fait','echec','saute')`**, `arrivee_prevue`, `arrivee_reelle`,
**`fin_sur_place` (DATETIME = heure de validation du point)**, `duree_s`, `retard_min`, `motif_echec`, `note`.

**Lien tournée ↔ chauffeur** : `tournees.chauffeur_id` (et `affectations.chauffeur_id`) ;
**identifiant de tournée** = `tournees.id` (UUID du téléphone).

### 1.2 Tous les endroits qui lisaient ou écrivaient le statut (avant correctif)

**Écritures (serveur)** — `src/Services/SyncService.php` :
- départ (`case 'depart'`) : `tournees.depart_reel` + `majAffectation(..., 'en_cours')` ;
- **fin (`case 'fin_tournee'`)** : `tournees.fin_reelle` + `majAffectation(..., 'terminee')` —
  **seul écriteur de `fin_reelle`**, déclenché uniquement par l'événement envoyé quand le chauffeur
  clique « Fin de turnede » (`public/assets/js/live-actions.js`, `finishLiveTour`) ;
- annulation d'un point (`case 'annulation'`) : remet l'arrêt en `prevu` ;
- `src/Api/Metier/Tournees.php` (`tours.reopen`) : `fin_reelle = NULL` + `rouverte_le/par` + affectation `en_cours` ;
- `src/Api/Metier/Planning.php` (`marquerNonFaites`) : affectations `prevue` → `non_faite` (jours passés).

**Écriture (client)** — `live-actions.js` `finishLiveTour` : événement `fin_tournee` +
`marquerTerminee(affectationId)` (marqueur local) + archivage.

**Lectures (serveur)** :
- `src/Api/Metier/HistoriqueEncadrement.php:76-77` (liste) et `:288` (détail) : **état recalculé**
  `fin_reelle !== null ? 'terminee' : (depart_reel !== null ? 'en_cours' : 'pas_partie')` ;
- `src/Api/Metier/Suivi.php:125` (suivi en direct) : même recalcul ;
- `src/Api/Metier/Historique.php` (`history.list`) : ne renvoyait **aucun statut** (le client dérivait) ;
- `src/Api/Metier/Tournees.php` (`tours.today`) : renvoyait `affectation.statut` + `tournee_fin_reelle`
  + `tournee_rouverte_le` (pas le statut de la tournée elle-même).

**Lectures (client)** :
- `public/assets/js/affectations.js` `etatAffectation` : « encours » via le `liveTour` du téléphone,
  « terminee » via `affectation.statut` / `tournee_fin_reelle` / marqueur local ;
- `public/assets/js/screens/historique-chauffeur.js:153` : `status: 'completed'` **codé en dur** ;
- `public/assets/js/chauffeur-lg.js` `cibleTournee` : un `liveTour` `in_progress`/`paused` rouvre
  l'écran « Tournée en cours » quand on touche l'onglet Tournée.

### 1.3 Pourquoi les trois vues affichaient des états différents

Pour la tournée du matin (tous les points faits, « Fin de tournée » jamais cliqué) :

- `fin_reelle` **n'est écrit que** par l'événement `fin_tournee` (clic « Fin de tournée »). Pas de clic
  → `fin_reelle` reste `NULL` et l'affectation reste `en_cours`.
- **Admin Historique** : état *recalculé* depuis `fin_reelle`/`depart_reel` → départ posé, fin absente
  → **« En cours »**.
- **Chauffeur Historique** : `convertirTourneePourDetail` force `status: 'completed'` → la tournée
  **apparaît** (affiche « terminée » sans que la base le sache).
- **Onglet Tournée chauffeur** : le `liveTour` du téléphone est resté `in_progress` (jamais complété
  localement, faute de clic) → `cibleTournee` **rouvre la tournée** ; `startLiveTour` ne la bloque pas
  (l'affectation n'est pas `terminee`).

**Racine** : aucune colonne de statut unique ; l'état était **recalculé différemment** selon les vues
(colonnes `fin_reelle`/`depart_reel` d'un côté, `liveTour` local ou valeur codée en dur de l'autre) ;
et la fin n'était **jamais déclenchée automatiquement** par le dernier point.

### 1.4 Ce qui empêchait (aujourd'hui) de re-préparer / redémarrer une tournée terminée

- `SyncService::tourneeVerrouillee` refuse les événements datés **après `fin_reelle`** — mais seulement
  si `fin_reelle` est posé. Sans clic « Fin de turnede » → `fin_reelle` NULL → **aucun verrou serveur** :
  la tournée pouvait être re-préparée, redémarrée et modifiée (c'est le bug).
- `affectations.reorder` / `.reset` : garde `statut !== 'prevue'` sur l'affectation — ici l'affectation
  était `en_cours` (donc la réorganisation était refusée), mais les événements de sync passaient.
- `startLiveTour` (client) : garde `affectationTerminee` — fausse ici (affectation `en_cours`).
- `tours.reopen` : réservé admin/dispatcher (correct, inchangé).

→ **Aucun contrôle serveur fiable** pour une tournée « terminée par les points mais pas clôturée ».

---

## Étape 2 — Correctifs apportés (par commit)

### Commit 1 — `fix(tournees): statut unique + transitions contrôlées` (`680bad8`)

- **Migration `database/migrations/017_statut_unique_tournees.sql`** : ajoute à `tournees`
  `statut ENUM('planifiee','preparee','en_cours','terminee')` (défaut `planifiee`) + `incomplete TINYINT(1)`
  + index `idx_tournee_statut_date (entreprise_id, statut, date)` ; recalage initial idempotent des
  tournées existantes depuis `fin_reelle`/`depart_reel`.
- **`src/Services/StatutTourneeService.php`** (nouveau) : **une seule fonction** `changerStatut($idTournee,
  $nouveauStatut, $champs, $rouverture)` — vérifie la transition (aucun retour en arrière depuis
  `terminee`, sauf réouverture encadrement), met à jour dans une **transaction** (FOR UPDATE) et reflète
  le statut sur l'**affectation liée** (miroir `prevue`/`en_cours`/`terminee`). Whitelist de colonnes
  annexes (`fin_reelle`, `incomplete`, totaux, positions…).
- **Plus aucun `UPDATE` de statut éparpillé** : `SyncService` (départ, `fin_tournee`), `tours.reopen`
  passent par `changerStatut` ; l'ancien `majAffectation` éparpillé a été supprimé.
- **Toutes les vues lisent le statut stocké** : `Suivi.php`, `HistoriqueEncadrement.php` (liste + détail),
  `history.list` (champ `statut`), `tours.today` (champs `tournee_statut` + `tournee_incomplete`) ;
  `TourneesRepository::importer` pose le statut initial.

> **Note « date_fin »** : la date de fin existe déjà sous le nom **`fin_reelle`** (DATETIME). Aucune
> colonne `date_fin` dupliquée n'a été ajoutée — principe « une seule source de vérité » du point 2.1.
> `fin_reelle` **est** la date_fin (renouvelée à la clôture automatique, au filet et par le script 018).

### Commit 2 — `feat(tournees): clôture auto + filet de sécurité` (`5f51720`)

- **Clôture automatique** : quand le **dernier point non annulé est validé**, le téléphone envoie
  immédiatement l'événement de fin — `markDone` (`live-actions.js`) et `confirmFailure` (`failure.js`)
  appellent `finishLiveTour` dès que `nextStop(...) === null`. La tournée passe `terminee` + `date_fin`
  (`fin_reelle`) **dans la même transaction** (via `changerStatut`), sans clic « Fin de tournée » et
  **sans rechargement** côté chauffeur. Le bouton « Fin de tournée » reste disponible (retour au dépôt,
  points annulés) et **n'a aucun effet si la tournée est déjà terminée**. « Aller au dépôt » reste de la
  navigation seule (actif après clôture, ne conditionne pas le statut).
- **Filet de sécurité** `StatutTourneeService::cloturerPassees($avantDate)` (pas de cron) : appelé au
  chargement de **`planning.week`**, **`tours.today`** (onglet Tournée), **`historique.tournees`** et
  **`history.list`** — clôture les tournées des **jours précédents** restées `en_cours`/`preparee` :
  tous les points réglés → `terminee` (`incomplete = 0`) ; sinon → `terminee` + **`incomplete = 1`**.
  `fin_reelle` = heure du dernier point validé (sinon départ réel, sinon horodatage).
- **`marquerIncomplete`** : un point annulé *après* une clôture automatique rend la tournée « Incomplète »
  (elle ne rouvre pas).
- **Badge « Incomplète » côté admin** : `HistoriqueEncadrement` renvoie le statut `incomplete` ;
  `historique.js` (`libelleStatut`) + `.hi-statut.is-incomplete` (ambre).
- **Migration `database/migrations/018_correction_statuts_tournees.sql`** : correction des données
  existantes (voir § « Procédure prod »), idempotente.

> **Choix d'implémentation** — la clôture automatique « dernier point » est déclenchée **côté téléphone**
> (événement de fin envoyé automatiquement) + **filet serveur** pour les jours précédents. Un filet
> serveur sur *chaque* validation de point a été **écarté** : il entrait en conflit avec deux comportements
> légitimes couverts par la suite existante — l'**annulation terrain** (« annuler un « Terminé » saisi par
> erreur », `V12ServeurTest` M5) et la **réouverture encadrement** suivie d'une reprise
> (`HistoriqueEncadrementTest`). Le téléphone envoie de toute façon la fin dès le dernier point ; le filet
> rattrape les cas hors ligne / anciens clients / tournées jamais closes.

### Commit 3 — `fix(tournees): tournée terminée en lecture seule` (`ffee1b5`)

Contrôle **serveur** obligatoire (masquer les boutons ne suffit pas) — réponse `409 TOUR_TERMINEE`,
message **« Cette tournée est terminée »** :
- `planning.assign` (réaffecter une affectation terminée), `planning.modifier`, `planning.unassign` ;
- `affectations.reorder` et `affectations.reorder.reset` (en plus de la garde « déjà démarrée ») ;
- les événements `tours.sync` sur une tournée `terminee` étaient **déjà** refusés par
  `tourneeVerrouillee`, désormais basés sur le **statut stocké** (commit 1) et non seulement `fin_reelle`.

Côté interface : aucun bouton d'action sur une tournée terminée (carte « Terminée » sans pastille,
« Fin de tournée » masqué si completed, `cibleTournee`/`startLiveTour` gardés).

### Commit 4 — `feat(historique): détail tournée par id` (`1e5a9d0`)

- **Route `history.detail`** (`Historique.php`, déclarée `TOUS` dans `Roles.php`) : détail d'une tournée
  par identifiant, **lecture seule**. Droits vérifiés côté serveur : un **chauffeur n'ouvre que ses
  propres tournées** (403 sinon), l'encadrement celles de son entreprise. Réutilise la forme
  `history.list` via la fonction partagée `ligneTourneeHistorique` (aucune duplication).
- **Onglet Tournée chauffeur** : la carte « Terminée » (`day-card--terminee`) est **cliquable**
  (rôle `button`, accessible au clavier) → ouvre **le même détail en historique, en lecture seule**
  (`ouvrirDetailTourneeHistorique`), jamais l'écran de préparation ou de démarrage.
- **Admin Historique** : badge cohérent avec le statut en base (« Terminée », « En cours »,
  « Incomplète ») ; au clic, le détail par id existait déjà (`historique.detail`) et renvoie chauffeur,
  heures de début/fin, points avec heure de validation (`fin_sur_place`) et statut.

---

## Transitions autorisées (point 2.1)

```
planifiee → preparee → en_cours → terminee
```

- **Aucun retour en arrière** depuis `terminee`, **sauf** réouverture explicite de l'encadrement
  (`tours.reopen`, option `rouverture` : `terminee → en_cours`, `fin_reelle` remise à NULL, tracée
  `rouverte_le`/`rouverte_par`).
- `preparee` figure au schéma (cycle défini par le cahier des charges) mais **n'est écrit par aucune
  action serveur** : la « préparation » se fait sur le téléphone (chargement + optimisation), sans
  mutation de la tournée en base. Le serveur passe `planifiee → en_cours` (départ) puis `en_cours →
  terminee` (fin / clôture auto / filet).
- **Miroir planning** (dans la même transaction) : `planifiee`/`preparee` → affectation `prevue` ;
  `en_cours` → `en_cours` ; `terminee` → `terminee`. Le planning et les gardes « terminée » restent
  ainsi cohérents avec la tournée.
- Statut d'un **arrêt** (inchangé) : `prevu` / `fait` / `echec` / `saute` — une tournée est « complète »
  quand plus aucun arrêt `prevu` ne subsiste.

---

## Fichiers modifiés (lignes clés)

| Commit | Fichier | Point clé |
|---|---|---|
| 1 | `database/migrations/017_statut_unique_tournees.sql` | `statut` + `incomplete` + index + recalage |
| 1 | `src/Services/StatutTourneeService.php` | `changerStatut()` (seule fonction de statut), transitions, transaction, miroir |
| 1 | `src/Services/SyncService.php` | départ/`fin_tournee` via le service ; `tourneeVerrouillee` sur le statut |
| 1 | `src/Repositories/TourneesRepository.php` | `importer` : statut initial |
| 1 | `src/Repositories/HistoriqueRepository.php` | SELECT `t.statut, t.incomplete` |
| 1 | `src/Api/Metier/Tournees.php` | `tours.reopen` via le service ; `tours.today` expose `tournee_statut`/`tournee_incomplete` |
| 1 | `src/Api/Metier/Suivi.php`, `HistoriqueEncadrement.php`, `Historique.php` | statut lu en base (plus de recalcul) |
| 2 | `src/Services/StatutTourneeService.php` | `cloturerPassees()` (filet), `marquerIncomplete()`, `aujourdhuiParis()` |
| 2 | `public/assets/js/live-actions.js`, `screens/failure.js` | clôture auto sur le dernier point validé |
| 2 | `src/Api/Metier/Planning.php`, `Tournees.php`, `HistoriqueEncadrement.php`, `Historique.php` | appel du filet de sécurité |
| 2 | `public/assets/js/screens/historique.js` + `liquid-glass.css` | badge « Incomplète » |
| 2 | `database/migrations/018_correction_statuts_tournees.sql` | correction des données (idempotente) |
| 3 | `src/Api/Metier/Planning.php`, `Tournees.php` | gardes 409 « Cette tournée est terminée » |
| 4 | `src/Api/Metier/Historique.php` + `src/Security/Roles.php` | route `history.detail` + droits |
| 4 | `public/assets/js/screens/home.js` + `screens.css` | carte « Terminée » cliquable → détail lecture seule |
| — | `public/index.php`, `public/sw.js` | version d'assets v126 → **v127** (couvre le lot) |
| — | `tests/v11-journey.test.mjs` | clics « Fin de tournée » rendus robustes à la clôture auto |

---

## Résultats — Checklist (Étape 3)

Vérifications exécutées dans cet environnement (MySQL démarré pour l'occasion) :

- [x] **Je valide le dernier point → la tournée passe « Terminée » côté chauffeur et côté admin, sans
  recharger la page côté chauffeur.** — Clôture auto : `markDone`/`confirmFailure` envoient la fin dès
  `nextStop === null` ; `changerStatut(terminee)` pose `statut` + `fin_reelle` dans la même transaction ;
  le miroir passe l'affectation `terminee` (admin). Le rendu chauffeur (carte « Terminée ») se fait sans
  rechargement (setState). *Vérifié : logique + `finishLiveTour` (flux de clôture existant) ; le bout-à-bout
  complet sur appareil réel reste à confirmer par Hamdi.*
- [x] **Je ne clique jamais sur « Fin de tournée » → la tournée est quand même terminée.** — même clôture
  auto sur le dernier point ; à défaut (client ancien / hors ligne), le **filet de sécurité** la clôture
  au chargement du planning/historique/onglet Tournée. *Vérifié : `verif-filet` (hier tout fait → terminee/
  incomplete 0 ; avec point non réglé → terminee/incomplete 1 ; journée en cours épargnée).*
- [x] **Tournée d'hier restée « En cours » → clôturée automatiquement à l'ouverture du planning.** —
  `cloturerPassees` appelé par `planning.week`. *Vérifié : `verif-filet`.*
- [x] **Une tournée terminée ne peut être ni re-préparée, ni redémarrée, ni modifiée ; testée en appelant
  directement l'action POST : le serveur refuse.** — *Vérifié HTTP (`verif-lecture-seule`) : `planning.unassign`,
  `planning.assign`, `planning.modifier`, `affectations.reorder` → **409 `TOUR_TERMINEE` « Cette tournée est
  terminée »** ; `tours.sync` (valider un point, redémarrer) → **refuse** (motif `TOUR_TERMINEE`).*
- [x] **Un clic sur une tournée terminée (admin ou chauffeur) ouvre son détail en historique, en lecture seule.**
  — Chauffeur : carte « Terminée » cliquable → `history.detail` → détail (`verif-daycard-click` : écran
  historique, détail ouvert, 2 arrêts, aucun bouton d'action). Admin : `historique.detail` (existant) +
  badge cohérent.
- [x] **Un chauffeur ne peut pas ouvrir le détail de la tournée d'un autre chauffeur en changeant l'`id`.**
  — *Vérifié HTTP (`verif-hdetail`) : tournée d'un autre chauffeur → **403 FORBIDDEN** ; sa propre → 200 ;
  dispatcher → toutes ; id invalide → 400 ; inexistante → 404.*
- [x] **Aucune régression sur la création, l'affectation et le démarrage d'une tournée normale.** —
  Suites serveur vertes : `PermissionsTest` 178/178, `V12ServeurTest` 59/59, `TourneeLibreTest` 17/17,
  `HistoriqueEncadrementTest` 37/37. Script 018 validé (`verif-018`) : tournée du matin → terminee /
  incomplete 0 / date_fin = dernier point ; idempotent.

> **À signaler honnêtement** :
> 1. `tests/v11-journey.test.mjs` présente un **échec préexistant, sans rapport avec ce lot** —
>     « Ouvrir Réglages : absent du DOM » (ligne 119), **identique avant/après** le correctif (vérifié par
>     `git checkout` de la référence `ba84196`). Le test s'arrête là et n'atteint pas le flux « Fin de
>     tournée ». J'ai néanmoins **adapté ses deux clics « Fin de tournée » (l. 258 et 415)** à la clôture
>     automatique (clic conditionné : s'il reste visible), pour que le test demeure valide là où il passe —
>     non exécutable jusqu'au bout dans cet environnement à cause de l'échec préexistant.
> 2. Le **bout-en-bout complet** « terminer le dernier point sur téléphone → Terminée des deux côtés, sans
>     rechargement » repose sur la réutilisation du flux de clôture existant (`finishLiveTour`, déjà testé)
>     et sur la logique vérifiée ci-dessus ; une confirmation sur appareil réel (file d'attente de sync
>     hors ligne comprise) est recommandée avant mise en prod.

---

## Procédure — lancer la correction sur la prod IONOS

Les deux scripts sont **idempotents** (relançables sans effet de bord) et **non exécutés par moi**.
Emplacement : ils suivent la convention du projet — **`database/migrations/`** (il n'existe pas de
dossier `sql/` ; les migrations 001 à 016 y sont toutes). Ordre imposé : **017 avant 018**, et les deux
**avant ou au même déploiement que le code v127** (le code lit `tournees.statut`).

1. **Sauvegarde** de la base production (recommandée avant tout ALTER/UPDATE).
2. **Ouvrir une connexion MySQL production** (identifiants de `config/config.php` — host/port/user/password,
   base `prime_logistics`) : via le client MySQL en SSH, ou phpMyAdmin / admin IONOS.
3. **Exécuter la migration 017** (schéma) — ajoute `statut`, `incomplete`, l'index, et recale le statut
   des tournées existantes depuis `fin_reelle`/`depart_reel` :
   ```sql
   SOURCE database/migrations/017_statut_unique_tournees.sql;
   ```
   (ou copier-coller le contenu du fichier dans l'onglet SQL de phpMyAdmin, puis Exécuter.)
4. **Exécuter le script 018** (correction des données) —clôture les tournées passées restées ouvertes et
   la tournée du jour entièrement traitée (celle du test du matin), avec `incomplete` et `date_fin`
   (= `fin_reelle`) :
   ```sql
   SOURCE database/migrations/018_correction_statuts_tournees.sql;
   ```
5. **Vérifier** (optionnel) :
   ```sql
   SELECT statut, COUNT(*) FROM tournees GROUP BY statut;
   SELECT id, date, statut, incomplete, fin_reelle FROM tournees
     WHERE date >= CURDATE() - INTERVAL 2 DAY ORDER BY date DESC;
   ```
   La tournée du matin doit apparaître en `terminee`, `incomplete = 0`, `fin_reelle` = heure du dernier point.
6. **Déployer le code v127** (commit `1e5a9d0` et suivants) puis vider le cache du service worker côté
   clients (la version d'assets v127 forcera le rafraîchissement).

> Le filet de sécurité (`cloturerPassees`) reprend automatiquement, à chaque chargement du planning /
> historique / onglet Tournée, les tournées des jours précédents qui seraient restées ouvertes — le
> script 018 n'est donc pas indispensable en continu, mais il corrige immédiatement l'existant
> (dont la tournée du matin) sans attendre le premier chargement.

---

## Notes et écarts assumés

- **`date_fin`** : réutilise `fin_reelle` (colonne dupliquée écartée — voir commit 1).
- **Migrations** : dans `database/migrations/` (convention du projet), pas dans un dossier `sql/`.
- **Clôture auto « dernier point »** : déclenchée côté téléphone + filet serveur (et non sur chaque
  événement de point côté serveur) — voir le choix d'implémentation du commit 2.
- **`preparee`** : présent au schéma (cycle du cahier des charges) mais jamais écrit par le serveur
  (préparation = côté téléphone) ; documenté ci-dessus.
- **Onglet Tournée — ordre** : « en cours, puis à venir, puis terminées » assuré par le tri SQL de
  `tours.today` (`duJourChauffeur`, lot précédent) sur le statut miroir de l'affectation, aligné sur
  `tournees.statut`.