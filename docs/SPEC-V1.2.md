# Spécification V1.2 — Prime Logistics (référence pour DeepAI Code)

*Copie du prompt « DeepAI Code : correctifs V1.1, puis développement de la V1.2 », rédigé par Claude le 02/12/2026 pour Hamdi. Fichier de référence du dépôt : à relire avant chaque lot. La partie 2 (lot C) et M1 → M3 sont faits ; reste M4 → M9.*

---

# PARTIE 1 — Contexte et règles

## 1.1 Où on en est
- Prime Logistics : PWA **mobile uniquement** d'optimisation de tournées (PHP natif, JS natif en modules ES, Leaflet, sans framework). Design « D · Clarté iOS ».
- La **V1.1 est faite** (branche locale `v1.1`, 9 commits L1 → L9, rien de poussé). Claude l'a vérifiée : arbre propre, toutes les suites PHP vertes, parcours V1.1 et import verts. Il reste **les écarts listés en partie 2**, à corriger **avant** la V1.2.
- Spécification et système de design V1.1 : `docs/SPEC-V1.1.md` (couleurs, panneau, composants). **Tout écran V1.2 utilise ce système**, sans rien inventer de plus.
- Planning : `V1.2` = plateforme MySQL sur l'hébergement IONOS (comptes, rôles, planning de la semaine, hors ligne). La version ordinateur (console du dispatcher) est la V1.3 : **pas d'écran ordinateur en V1.2**.

## 1.2 Règles de la session (inchangées)
- **Aucun `git push`, merge, rebase ni tag.** Un commit local par lot. Je pousse moi-même après vérification.
- `config/config.php` : ne l'affiche jamais, n'écris aucune clé dans le code, les logs ou les docs. **Seule modification autorisée** : ajouter le bloc `db` décrit en M1 (identifiants MySQL locaux de Laragon).
- Directeur + agents : pour chaque lot, un agent « développeur » puis un agent « testeur » différent qui relit le lot contre ce document et lance les tests. Commit seulement après validation du testeur. Lots dans l'ordre.
- Lecture ciblée (`rg -n` avant de lire un fichier entier).
- **Aucune nouvelle bibliothèque** (ni Composer, ni ORM, ni framework). PDO natif.
- Accessibilité : cibles ≥ 44 px, contraste ≥ 4,5:1, ARIA, `prefers-reduced-motion`. Référence 390 × 844, vérifier aussi 360 × 780.
- Textes de l'interface **exactement** ceux de ce document (entre « »).
- Ne casse rien de la V1.0/V1.1 (recherche IGN/Photon, carnet, scan, trafic TomTom avec repli OSRM, prédiction, domicile, Réorganiser, notifications, historique, tournées types, créneaux, pause, import/export).
- Décision non couverte : la plus simple, notée dans `docs/JOURNAL.md` sous « À valider par Hamdi ».
- Serveur de test : `php -S 127.0.0.1:8011 -t public`. MySQL : celui de Laragon (`127.0.0.1:3306`, utilisateur `root`, sans mot de passe par défaut).

---

# PARTIE 2 — Lot C : correctifs V1.1 (sur la branche `v1.1`) — FAIT

```
cd C:\laragon\www\prime-logistics-v1.1
git status --short      # doit être vide
git branch --show-current   # v1.1
git log -1 --oneline    # 74bdf5d V1.1 L9 — Finition…
```

**C1 — Fin de tournée** (`screens/summary.js`)
- La carte « Retour au dépôt » avec « Y aller » n'est **pas** dans la spécification : supprime-la. Quand la tournée finit au dépôt, on y est déjà.
- Le choix « Retour au dépôt » fait sur « Tournée prête » (switch « Pour cette tournée seulement ») doit être **enregistré dans la tournée** (`tour.plan.returnToDepot`) et relu par le récapitulatif, l'historique et l'export. Aujourd'hui, avec le switch désactivé, le récapitulatif se comporte comme s'il était activé.
- La carte « RENTRER À LA MAISON » doit être visible **sans défiler** en 390 × 844 (sous la ligne « Fin réelle »).
- Notes exactes, sans rien ajouter après : « Départ du dernier arrêt (pas de retour au dépôt) · trajet non compté », « Départ du dépôt · trajet non compté », « Départ de votre position · trajet non compté ». La variante « dernier arrêt » manque aujourd'hui, et le code ajoute « dans la tournée » : retire-le.
- Test : tournée sans retour au dépôt → pas de carte dépôt, carte domicile au départ du dernier arrêt.

**C2 — Tournée prête, lignes d'arrêt** (`screens/tour.js`)
- Le créneau d'un point chargé depuis une tournée type est perdu : la capture montre « 12 Rue Garibaldi · Magasin · 20 min » sans « avant 7h ✓ » alors que le point a le créneau « Avant 7h ». Trouve où `window` se perd (chargement de la tournée type → arrêts du jour → requête `optimize` → réponse) et corrige ; ajoute un test.
- Mise en page selon la spec : **nom 16 px sur la première ligne, sous-ligne 13 px grise dessous** (aujourd'hui le type est à droite du nom, sur la même ligne). Sous-ligne : « Magasin » ou « Boutique », puis selon le cas « · avant 7h ✓ », « · attente 6 min (ouvre 06:00) », « · créneau 7h–10h dépassé de 25 min » (en `#7A4A00`). Pas de durée « · 20 min » dans cette sous-ligne (elle est dans la légende).
- Heures des créneaux au format court partout : « avant 7h », « 7h–10h », « 7h30–10h » (jamais « 07:00 »).

**C3 — Accueil** (`screens/home.js`) : les cartes de tournée type n'ont pas les **pastilles d'enseigne** (jusqu'à 4 ronds de 8 px en bas de la carte, Boutique et Autre comprises). Le champ « Rechercher une adresse » a un fond **blanc** (`#FFFFFF`), pas gris.

**C4 — Détail d'une tournée type** (`screens/tourtype.js`) : le titre (nom de la tournée) est en **22 px gras 700** comme tous les en-têtes, pas 16 px. Le « › » après le nom reste, 22 px `#AEAEB2`.

**C5 — En pause** (`screens/live.js`)
- Dynamic Island : sous-texte « 12:34 · fin prévue décalée » (chrono de la pause en cours devant), pas seulement « fin prévue décalée ».
- Capsule de carte : « Départ 05:02 | ❚❚ 0:12 | 6/11 », **sans** le point vert ajouté.
- « APRÈS LA PAUSE » est une légende de section **au-dessus** de la ligne, et la ligne prend toute la largeur ; à droite de la ligne : « ~09:31 » et dessous le trajet « 8 min ».

**C6 — Repli OSRM quand TomTom est injoignable** (défaut présent depuis la V1.0)
- Constaté : si l'appel TomTom échoue au niveau réseau (`HttpClient` lève `RuntimeException « Appel sortant impossible »`, délai dépassé, DNS), l'exception n'est pas convertie et **tout `optimize` répond 503** « Le service de calcul d'itinéraire est momentanément indisponible ». Sur IONOS, une simple panne TomTom bloquerait toute la planification.
- Corrige dans `TomTomClient::route()` (ou `LegTimer`) : toute erreur réseau ou réponse illisible → `TrafficUnavailableException` → repli OSRM, réponse 200 avec la mention existante « Estimation sans trafic en direct ».
- Test PHP : client HTTP qui lève une `RuntimeException` sur l'URL TomTom → `optimize` et `predict` répondent 200 avec `traffic.source = "osrm"`.

**C7 — Captures et tests**
- `docs/preuves/v1.1/06-accueil-tournees-360.png` montre l'**écran de chargement** (86 %), pas l'Accueil. Avant chaque capture, attends que `#app-loader` ait disparu et que l'écran visé soit affiché ; refais toutes les captures V1.1.
- `layout-responsive` T8 dépend de l'ordre d'exécution : un état V1.0 contenant `depot` doit **toujours** remplir `settings.depot` s'il est vide, même si `schemaVersion` vaut déjà 2. Corrige la migration et ajoute ce cas au test de migration.

**C8 — Ménage**
- Supprime `tests/tmp-smoke-l3.mjs` (fichier temporaire commité en L3).
- `git worktree prune` (worktree `pl-base` laissé dans `%TEMP%`).
- Supprime les 6 suites V1.0 périmées (`add-phase9`, `depot-touch`, `known-place-swipe`, `address-layout`, `visual-phase8bis`, `touch-sheet`) ; dans `docs/TESTS.md`, un tableau « suite supprimée → contrôle repris dans » (suite V1.1 + nom du contrôle).

**Fin du lot C** : version **1.1.1** (Réglages › À propos), cache `prime-v37` / `v37`, `CHANGELOG.md` `## [1.1.1]`, toutes les suites vertes, captures refaites. Commit `V1.1.1 C — Correctifs de recette V1.1`. Puis :
```
git checkout -b v1.2
```

---

# PARTIE 3 — V1.2 : plateforme (branche `v1.2`)

## Décisions déjà prises (ne pas rediscuter)
- **Compte obligatoire** dès que le serveur a une base : écran de connexion au lancement. Pas d'inscription publique : l'administrateur crée les comptes.
- **Rôles** : `admin` (gère tout, y compris les comptes), `dispatcher` (lieux, tournées types, planning, imports ; peut aussi faire des tournées), `chauffeur` (sa tournée du jour, son historique, son domicile, peut ajouter des points pour une tournée ponctuelle).
- **Une entreprise** en V1.2, mais `entreprise_id` partout et **chaque requête filtrée par l'entreprise de la session** (prêt pour plusieurs clients).
- **Mot de passe oublié** : pas d'e-mail en V1.2 ; l'administrateur réinitialise et communique un mot de passe temporaire, à changer à la connexion suivante.
- **Domicile** : reste **uniquement sur le téléphone** (jamais en base), comme aujourd'hui.
- **Dépôt, durées par type (Magasin / Boutique), heure de départ habituelle** : réglages **de l'entreprise** en base, modifiables par admin et dispatcher ; le chauffeur les voit sans pouvoir les modifier.
- **Durées apprises par lieu** : calculées **sur le serveur** à partir des arrêts réels (médiane des 10 derniers passages, à partir de 3), renvoyées avec le lieu. L'apprentissage local reste pour les points d'une tournée ponctuelle.
- **Positions GPS** : conservées **12 mois** puis effacées (les arrêts gardent l'heure et le statut).
- API : on garde le style existant `api/?action=…` en **POST JSON**, en-tête `X-Requested-With: PrimeLogistics`.

## M1 — Base MySQL et accès aux données — FAIT
- `database/migrations/001_init.sql`, `002_….sql`… (versionnées, rejouables dans l'ordre) ; table `schema_migrations`. Script `php scripts/migrate.php` (applique les migrations manquantes, affiche lesquelles).
- Tables (InnoDB, `utf8mb4_unicode_ci`, identifiants `CHAR(36)` UUID, `created_at` / `updated_at`) : `entreprises` (+ réglages : dépôt libellé/lat/lng, retour au dépôt par défaut, durées magasin/boutique, heure de départ habituelle), `utilisateurs` (nom, email unique par entreprise, `password_hash`, rôle, actif, `doit_changer_mdp`, dernière connexion), `sessions` (hash du jeton, utilisateur, expiration, user-agent court, dernière activité), `tentatives_connexion` (IP, email, date), `lieux`, `tournees_types`, `tournees_types_lieux` (ordre, archivé), `affectations` (date, tournée type, chauffeur, départ prévu, statut `prevue|en_cours|terminee|non_faite`), `tournees`, `arrets`, `pauses`, `evenements` (UUID fourni par le téléphone = clé primaire, type, contenu JSON, heure du téléphone, heure de réception). Pars de `docs/SCHEMA-MySQL.sql` (V1.1) et complète-le ; clés étrangères et index sur `entreprise_id` + dates.
- `src/Support/Database.php` : connexion PDO unique (`ERRMODE_EXCEPTION`, `EMULATE_PREPARES` false, `utf8mb4`), **requêtes préparées uniquement**. Un dépôt (repository) par agrégat dans `src/Repositories/`, chacun reçoit l'`entreprise_id` et l'impose dans chaque requête.
- `config.example.php` : bloc `db` (`host`, `port`, `name`, `user`, `password`). Dans `config.php`, ajoute **seulement** ce bloc avec `127.0.0.1`, `3306`, `prime_logistics`, `root`, mot de passe vide.
- `php scripts/create-admin.php` (ligne de commande seulement, refusé par le web) : crée l'entreprise si absente puis un administrateur ; demande nom, e-mail, mot de passe (masqué).
- Si le bloc `db` est absent : l'application garde le **fonctionnement V1.1 sans compte** (aucun écran de connexion). Cela permet de tester sans base.

## M2 — Connexion, sessions, sécurité — FAIT
- Mots de passe : `password_hash(PASSWORD_DEFAULT)`, `password_verify`, `password_needs_rehash`. Minimum 10 caractères.
- Session : jeton aléatoire 32 octets dans un cookie `pl_session` (`HttpOnly`, `Secure` hors localhost, `SameSite=Lax`, `Path=/`), seul son **hash SHA-256** est en base ; durée **30 jours glissants** (le chauffeur part à 5 h, souvent sans réseau) ; nouveau jeton à chaque connexion ; déconnexion = suppression en base.
- CSRF : jeton par session, renvoyé par `auth.me`, exigé dans l'en-tête `X-CSRF-Token` pour toute action qui écrit.
- Limitation : 5 échecs par e-mail ou par IP en 15 min → message « Trop de tentatives. Réessayez dans 15 minutes. » ; journaliser sans le mot de passe.
- Contrôle des droits **côté serveur** sur chaque action (table action → rôles) ; un chauffeur ne lit que ses affectations, ses tournées et les lieux de ses tournées.
- Actions : `auth.login`, `auth.logout`, `auth.me` (utilisateur, rôle, entreprise, réglages, jeton CSRF), `auth.password`.
- En-têtes : `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`. `.htaccess` : accès web refusé à `src/`, `config/`, `database/`, `storage/`, `scripts/`, `tests/` (vérifie que seul `public/` est servi).

## M3 — API métier — FAIT (commit 4378ce1)
- `places.list|save|archive`, `tourtypes.list|save|delete` (avec ses lieux et leur ordre), `planning.week` (lundi → dimanche), `planning.assign` (créer / modifier), `planning.unassign`, `planning.copy_previous_week`, `tours.today` (affectations du chauffeur pour aujourd'hui et demain, avec lieux, créneaux, durées apprises), `tours.sync` (lot d'événements, voir M5), `history.list` (le chauffeur : les siennes ; dispatcher/admin : toutes, filtre par chauffeur et période), `users.list|create|update|reset_password|deactivate` (admin), `settings.company.save` (admin, dispatcher).
- Les actions V1.0/V1.1 (`optimize`, `predict`, `route`, recherche, scan, import) restent ; quand une session existe, elles l'exigent.
- Règles : impossible de désactiver son propre compte ou le dernier administrateur actif ; supprimer une tournée type affectée dans le futur → refus avec « Cette tournée est prévue au planning. Retirez-la d'abord du planning. »
- Décisions validées par Claude le 02/12/2026 : `places.list` et `tourtypes.list` réservés à admin et dispatcher (le chauffeur reçoit ses lieux par `tours.today`) ; `tours.today` = aujourd'hui et demain ; `tours.sync` refuse les événements visant la tournée d'un autre chauffeur.

## M4 — Écrans — FAIT (lots M4a → M4f)

### Connexion (plein écran, sans carte)
Fond `#F2F2F7`, colonne centrée, marges latérales 24 px.
- Logo `prime-logo.svg` 180 px de large, marge haute 96 px.
- « Connexion » 28 px gras 700, interlettrage −0,4 px, marge haute 32 px ; dessous « Utilisez le compte créé par votre responsable. » 15 px `#6C6C70`, marge haute 4 px.
- Groupe blanc (marge haute 20 px) de 2 lignes de 50 px : « E-mail » (`type=email`, `autocomplete=username`) et « Mot de passe » (`type=password`, `autocomplete=current-password`) avec à droite le lien « Afficher » / « Masquer » 15 px gras 600. Libellé 13 px gris au-dessus de chaque champ dans la ligne, texte 17 px.
- Erreur : bandeau d'alerte (spec V1.1) sous le groupe, marge haute 10 px : « E-mail ou mot de passe incorrect. » ou « Trop de tentatives. Réessayez dans 15 minutes. » ou « Pas de réseau. La connexion demande Internet. »
- Bouton principal « Se connecter » pleine largeur, marge haute 20 px, désactivé tant qu'un champ est vide ; pendant l'envoi : « Connexion… ».
- Texte 13 px gris centré, marge haute 16 px : « Mot de passe oublié ? Demandez à votre administrateur. »
- En bas (marge basse 34 px) : « Développé par Prime Vision Solutions · 2026 » 12 px `#AEAEB2`.

### Choisir son mot de passe (première connexion ou après réinitialisation)
Même gabarit : titre « Choisissez votre mot de passe », sous-titre « Au moins 10 caractères. », champs « Nouveau mot de passe » et « Confirmer », bouton « Enregistrer ». Erreurs : « Au moins 10 caractères. », « Les deux mots de passe sont différents. »

### Accueil du chauffeur
Accueil V1.1, avec ces différences :
- La section « TOURNÉES TYPES » est remplacée par la légende « AUJOURD'HUI » puis une carte (groupe blanc, hauteur min 76 px, marge interne 12 px 14 px, écart 12 px) : à gauche le nom « Tournée 2 » 17 px gras 600 et dessous « 12 points · départ 05:00 » 13 px gris, puis les pastilles d'enseigne (8 px, écart 4 px, marge haute 6 px) ; à droite le petit bouton pilule noir « Préparer ». Toucher = charger et calculer → « Tournée prête ». Plusieurs affectations le même jour : une carte par affectation.
- Tournée en cours : la carte affiche à la place « En cours · 6/11 » et le bouton « Reprendre ». Tournée terminée : étiquette verte « Terminée » à droite, plus de bouton.
- Sans affectation : texte 15 px gris « Aucune tournée prévue aujourd'hui. »
- Dessous, ligne 13 px gris (marge 8 px 2px 0) : « Demain : Tournée 1 · 11 points » (rien s'il n'y a rien demain).
- Pas de « Gérer › » pour le chauffeur. Le champ « Rechercher une adresse » reste (tournée ponctuelle).

### Accueil du dispatcher et de l'administrateur
Accueil V1.1 inchangé (tournées types + « Gérer › »), plus la section « AUJOURD'HUI » ci-dessus **au-dessus** des tournées types quand le dispatcher a lui-même une affectation. Barre du haut : **4 boutons** de 44 × 44 px : Planning (calendrier), Historique (horloge), Réglages (engrenage), Partager.

### Planning de la semaine (dispatcher, admin)
- Capsule « ‹ Ma tournée ». Carte : dépôt seul.
- En-tête : titre « Planning », sous-titre « Semaine du 7 déc. », bouton fermer.
- Rangée (marge haute 12 px) : petit bouton pilule gris « ‹ Préc. », au centre « 7 – 13 déc. » 15 px gras 600, petit bouton pilule gris « Suiv. › ».
- Pour chaque jour, légende « LUNDI 7 DÉC. » (« AUJOURD'HUI · MERCREDI 9 DÉC. » pour le jour même) puis un groupe :
  - une ligne par affectation : titre « Tournée 2 » 16 px gras 600, sous-ligne « Karim B. · départ 05:00 » ; à droite une étiquette : « Prévue » (fond `#F2F2F7`, texte `#3A3A3C`), « En cours » (`#FFF6E5` / `#7A4A00`), « Terminée » (`#E6F4EA` / `#1E6B32`), « Non faite » (`#FDECEC` / `#C2312B`) ;
  - dernière ligne : « + Affecter » 15 px gras 600 `#0A0A0A`.
- Toucher une ligne ou « + Affecter » : feuille « Affectation » : légende « TOURNÉE TYPE » puis puces des tournées types ; légende « CHAUFFEUR » puis puces des comptes actifs (chauffeurs et dispatchers) ; légende « DÉPART » puis champ heure pré-rempli avec l'heure habituelle de l'entreprise. Pied : « Retirer » (secondaire, texte `#C2312B`, seulement si l'affectation existe) et « Enregistrer » (principal). Si le chauffeur a déjà une affectation ce jour-là : bandeau d'alerte « Karim B. a déjà Tournée 1 ce jour-là. » (l'enregistrement reste possible).
- Pied de l'écran : bouton secondaire « Copier la semaine précédente » (n'écrase rien : ajoute seulement les affectations absentes ; notification « 5 affectations copiées »).
- Une affectation passée et jamais démarrée passe automatiquement à « Non faite » le lendemain.

### Équipe (admin) — Réglages › « Utilisateurs »
- En-tête : titre « Équipe », sous-titre « 4 comptes », bouton fermer.
- Groupe, une ligne par compte : rond 30 px fond `#E3E3E8` avec les initiales 13 px gras 700 `#1C1C1E` ; nom 16 px, sous-ligne « Chauffeur · karim@exemple.fr » ; à droite étiquette « Désactivé » (`#F2F2F7` / `#6C6C70`) si besoin, sinon chevron ›.
- Pied : bouton principal « Ajouter un compte ».
- Feuille d'un compte : champs « Nom » et « E-mail » ; légende « RÔLE » puis segmenté « Chauffeur » | « Dispatcher » | « Administrateur ». À la création : groupe « Mot de passe temporaire » avec le mot de passe généré (12 caractères, 20 px, `font-family: ui-monospace, Menlo, monospace`) et un petit bouton pilule gris « Copier » ; texte 13 px gris « Affiché une seule fois. À changer à la première connexion. » Pour un compte existant : lignes « Réinitialiser le mot de passe » et « Désactiver le compte » (texte `#C2312B`, confirmation). Pied : « Enregistrer ».

### Réglages
Nouvelles sections **en tête** :
1. « COMPTE » : ligne rond d'initiales + nom 16 px + « Chauffeur · Prime Transport » 13 px gris ; ligne « Synchronisation » avec sous-ligne « À jour · 04:12 » ou « 3 actions en attente » ou « Hors ligne · 3 actions en attente » ; ligne « Se déconnecter » (titre `#C2312B`, confirmation « Se déconnecter ? Les actions en attente seront envoyées avant. » — si des actions ne peuvent pas partir : « 3 actions ne sont pas encore envoyées. Reconnectez-vous au réseau avant de vous déconnecter. » et la déconnexion est refusée).
2. « ÉQUIPE » (admin) : « Utilisateurs › ».
3. « DONNÉES » : « Importer les données de ce téléphone › » (admin, dispatcher ; voir M6) et « Données et géolocalisation › » (tous).
- Sections « DÉPÔT » et « DURÉE D'ARRÊT PAR TYPE » : valeurs de l'entreprise ; pour le chauffeur, sans chevron ni stepper, avec la note 13 px grise « Réglé par votre responsable. »

### Indicateur hors ligne
Capsule en verre sous la pastille « Prime Logistics » (gauche 12 px, haut 104 px), 32 px de haut, rayon 16, marge interne 0 12 px, 13 px gras 600, point rond 8 px `#F5A623` à gauche : « Hors ligne » ou « Hors ligne · 3 actions en attente ». Cachée quand le réseau est là et que la file est vide. Au retour du réseau, notification Dynamic Island « Synchronisé », dessous « 3 actions envoyées ».

### Données et géolocalisation (tous)
Écran texte, groupe blanc, 15 px, interligne 1,4 : ce qui est enregistré (heures d'arrivée et de fin, statut, position au moment de « Arrivé » et « Terminé »), qui le voit (votre responsable et l'administrateur de l'entreprise), durée (positions effacées après 12 mois), ce qui n'est jamais envoyé (domicile, photos de scan), contact : l'administrateur. Texte proposé dans `docs/RGPD.md`, à valider par Hamdi.

## M5 — Hors ligne et synchronisation — FAIT
- Au lancement et toutes les 15 min avec réseau : `tours.today` → affectations d'aujourd'hui et de demain mises en cache (IndexedDB) avec lieux, créneaux et durées.
- « Préparer » demande le réseau (optimisation serveur). Hors ligne : si un calcul de cette affectation existe déjà (fait plus tôt), il est réutilisé ; sinon l'ordre enregistré de la tournée type est utilisé, sans heures, avec le bandeau « Hors ligne : ordre de la tournée type, sans calcul. Recalculez dès que le réseau revient. »
- Chaque action terrain (Démarrer, Y aller, Arrivé, Terminé, Échec, Pause, Reprendre, Réorganiser, Terminer la tournée, point ajouté) crée un **événement** `{ id: UUID, type, tourId, stopId, at (heure du téléphone), lat, lng, data }` ajouté à une **file d'envoi** IndexedDB **avant** de mettre l'écran à jour. L'application marche entièrement hors ligne pendant la tournée.
- Envoi : au retour du réseau (`online`), à l'ouverture, toutes les 60 s avec réseau ; `tours.sync` par lots de 50, dans l'ordre. Le serveur est **idempotent** (UUID déjà reçu = ignoré mais accusé), accepte les événements en retard, reconstruit `tournees` / `arrets` / `pauses`, met à jour le statut de l'affectation et les durées apprises.
- Conflits : le terrain l'emporte pour ce qui s'est passé (heures, statuts) ; le planning l'emporte pour ce qui est prévu. Une affectation modifiée par le dispatcher pendant que la tournée est en cours ne change pas la tournée en cours (notification « Planning modifié pour demain » si cela concerne une date future).
- Service worker : l'écran de l'application et ses fichiers restent disponibles hors ligne (déjà le cas) ; **jamais** de mise en cache des réponses de l'API qui contiennent des données personnelles dans le Cache API (IndexedDB seulement).

## M6 — Reprise des données du téléphone — FAIT (lieux, tournées types et historique ; commit `a6317ff`)
« Importer les données de ce téléphone » (admin, dispatcher) : envoie l'export JSON V1.1 (lieux, tournées types, historique ; **jamais** le domicile) à `migration.import_device`. Le serveur rapproche les lieux à moins de 50 m (même nom ou même adresse) au lieu de les dupliquer, garde les UUID, rattache l'historique à l'utilisateur connecté. Écran de résultat : grille de 3 chiffres « Lieux » · « Tournées types » · « Tournées » (créés), et texte « 4 lieux déjà présents, rapprochés ». Rejouer l'import ne crée pas de doublon.

## M7 — Import / export côté serveur — FAIT (import Excel/CSV en base ; export filtré chauffeur et période, commit `3d0a054`)
- L'import Excel/CSV V1.1 écrit désormais en base (tournées types et lieux de l'entreprise) ; même écran « Vérifier l'import ». Réservé à admin et dispatcher.
- Export de l'historique : filtre « Chauffeur » (puces, « Tous » par défaut) et période (« Cette semaine », « Ce mois », « Mois dernier ») ; mêmes colonnes qu'en V1.1, plus « Chauffeur ».

## M8 — Préparation de l'hébergement IONOS (sans mise en ligne) — FAIT (rien déployé)
- `php scripts/check-server.php` (à lancer sur IONOS) : version PHP ≥ 8.2, extensions `pdo_mysql`, `curl`, `zip`, `mbstring`, `openssl`, connexion MySQL, HTTPS actif, appels sortants vers OSRM, IGN, Photon, TomTom, Groq, Gemini (code HTTP seulement, aucune clé affichée), droits d'écriture sur `storage/`. Sortie OK/ÉCHEC par ligne.
- `php scripts/purge.php` : efface les positions de plus de 12 mois, les sessions expirées, les tentatives de connexion de plus de 30 jours ; prévu pour une tâche planifiée IONOS (quotidienne).
- `docs/DEPLOIEMENT-IONOS.md` : étapes pas à pas (création de la base dans l'espace client, envoi des fichiers, document root sur `public/`, `config.php`, `migrate.php`, `create-admin.php`, tâche planifiée, vérification), et retour arrière.
- **Ne déploie rien.** Je le ferai avec Claude après validation.

## M9 — Finition — PARTIEL (version 1.2.0, CHANGELOG [1.2.0] et documentation faits ; tests, captures et `docs/TESTS.md` à faire par Claude)
- Version **1.2.0**, cache `prime-v38` / `v38`, nouveaux fichiers dans le cache.
- Tests PHP (base de test `prime_logistics_test` créée et vidée par les tests ; si MySQL est absent, la suite s'arrête avec « MySQL indisponible : suite ignorée » et le dit dans le compte rendu) :
  - `AuthTest` : connexion, mauvais mot de passe, limitation, expiration, déconnexion, changement obligatoire, CSRF manquant → 403.
  - `PermissionsTest` : chaque action × chaque rôle ; un chauffeur ne voit pas la tournée d'un autre ; isolation entre deux entreprises.
  - `SyncTest` : idempotence (même lot envoyé deux fois), événements dans le désordre, tournée faite entièrement hors ligne puis envoyée, statut d'affectation, durée apprise mise à jour.
  - `DeviceImportTest` : rapprochement à 50 m, rejeu sans doublon.
  - `MigrateTest` : base vide → toutes les migrations ; rejeu sans erreur.
- Playwright `tests/v12-journey.test.mjs` (390 × 844 tactile) : l'admin se connecte (compte créé par le script), crée un dispatcher et un chauffeur ; le dispatcher se connecte, importe le CSV d'exemple, affecte « Tournée 1 » au chauffeur pour aujourd'hui ; le chauffeur se connecte, change son mot de passe, voit « AUJOURD'HUI · Tournée 1 », prépare, démarre, **passe hors ligne** (`context.setOffline(true)`), fait Arrivé / Terminé / Pause / Reprendre / Échec / Terminer la tournée (capsule « Hors ligne · N actions en attente »), repasse en ligne → « Synchronisé » ; le dispatcher voit « Terminée » dans le planning et la tournée dans l'historique. À chaque écran : boutons visibles et non recouverts, aucune erreur console (hors tuiles de carte si le réseau est coupé volontairement).
- Le parcours V1.1 (`v11-journey`) reste vert **sans** bloc `db` (mode sans compte).
- Captures 390 × 844 et 360 × 780 dans `docs/preuves/v1.2/` (attendre la fin du chargement avant chaque capture) : Connexion, Choisir son mot de passe, Accueil chauffeur (avec et sans affectation), Planning, feuille Affectation, Équipe, feuille compte (mot de passe temporaire), Réglages (chauffeur et admin), capsule hors ligne, Données et géolocalisation, résultat de l'import du téléphone.
- Mets à jour `docs/ETAT_PROJET.md`, `docs/JOURNAL.md` (une entrée par lot), `docs/TESTS.md`, `docs/ARCHITECTURE.md` (base, sessions, synchronisation), `CHANGELOG.md` `## [1.2.0]`. Ce document est `docs/SPEC-V1.2.md`.
- Un commit par lot : `V1.2 M1 — …` à `V1.2 M9 — …`.

---

# PARTIE 4 — Compte rendu final (court)
1. Commits locaux (hash + message) sur `v1.1` (lot C) et `v1.2` (M1 → M9), **aucun push**.
2. Tableau C1–C8 et M1–M9 : Fait / Partiel / Non fait + fichier principal.
3. Résultats bruts des tests (PHP, Node, Playwright), avec la liste des suites ignorées et pourquoi.
4. Chemin des captures et écarts restants avec ce document.
5. Décisions « À valider par Hamdi ».
6. Ce que tu n'as pas pu vérifier (iPhone réel, TomTom avec vraie clé, IONOS) et pourquoi.
